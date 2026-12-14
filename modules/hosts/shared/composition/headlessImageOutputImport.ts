import {createHash} from "node:crypto";
import {isDeepStrictEqual, types} from "node:util";
import path from "node:path";
import {isHeadlessHostIncarnationId, type HeadlessModelImageImportPlanRequest, type HeadlessImageImportSelection} from "../../../contracts/headless";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {TaskType} from "../../../contracts/runtime";
import type {ImageAsset} from "../../../contracts/image";
import type {ArtifactCatalogRecord} from "../../../application/ports/artifact-catalog";
import type {ArtifactStorageBinding} from "../../../contracts/storage";
import type {HeadlessAutomationInvocation} from "../../../application/ports/headless-automation";
import type {PersistGeneratedImageResult} from "../../../application/ports/image/generated-image-persistence.port";
import type {GeneratedImageBytePublicationResult} from "../../../application/ports/image/generated-image-byte-publication.port";
import {FinalizeImageGenerationService} from "../../../application/services/image/finalize-image-generation.service";
import {captureOriginalModelData, originalModelMethod, observeOriginalModelPromise} from "../../../application/use-cases/model/original-model-task-support";
import {createOriginalGeneratedImageBytePublisher} from "../../../adapters/storage/filesystem/artifact-store/createOriginalGeneratedImageBytePublisher";
import {createLocalArtifactCatalogPersistenceAdapter, createLocalArtifactStorageBindingAdapter} from "../../../adapters/storage/filesystem/artifact-catalog";
import {createLocalImageAssetRegistryAdapter} from "../../../adapters/persistence/image/createLocalImageAssetRegistryAdapter";
import {resolveDocumentIdentity, type StructuredDocumentStore, type DocumentMutationPolicyReader} from "../../../adapters/persistence/shared";
import {captureHeadlessImageTaskEffect, inspectStructuredHeadlessImageTask} from "../../../adapters/persistence/system-builder/createStructuredHeadlessImageTaskStore";
import {createStructuredApprovedImageImportStep, type ApprovedImageImportEffect, type ApprovedImageImportPolicy} from "../../../adapters/persistence/system-builder/headlessApprovedImageImportStep";
import type {OwnedSystemTestPlanSteps} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore";
import type {RetainedApprovedImageOutputReview, composeApprovedImageOutputReview} from "./headlessImageGenerationOutputReview";
import type {OriginalModelInvocationCapture} from "./originalModelInvocationScope";

interface ImportedImage {readonly index: number; readonly assetId: string; readonly artifactId: string; readonly mediaType: "image/png"; readonly source: "generated";}
export type ApprovedImageImportResult = {readonly kind: "imported"; readonly taskId: string; readonly reviewDigest: string;
  readonly replayed: boolean; readonly images: readonly ImportedImage[]} | {readonly kind: "denied" | "unconfirmed" | "busy" | "other" | "capacity"};
interface OriginalMetadataObservation {
  observe<T>(action: () => unknown): Promise<{value: T}>;
  isSettled(): boolean;
}
interface ImageSlot {
  readonly facts: Readonly<HeadlessImageImportSelection>; readonly publicationId: string; readonly artifactId: string; readonly assetId: string;
  readonly createdAt: string; readonly originalName: string;
  readonly publisher: ReturnType<typeof createOriginalGeneratedImageBytePublisher>;
  byteIssued: boolean; catalogIssued: boolean; imageIssued: boolean; unknown: boolean;
  bytes?: Readonly<GeneratedImageBytePublicationResult>; persisted?: PersistGeneratedImageResult; asset?: ImportedImage;
  catalog?: ArtifactCatalogRecord; binding?: ArtifactStorageBinding; expectedAsset?: ImageAsset;
}
const unavailable = () => Error("The reviewed image import could not be confirmed.");
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const json = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Private original import owner. It uses existing byte publication and
 * artifact-first finalization; public host/tool wiring is deliberately separate.
 * Known acknowledgements are process-local. Unknown writes are never adopted,
 * retried, compensated or deleted, including after a new approval. */
export function composeApprovedImageOutputImport(options: {
  readonly documents: StructuredDocumentStore; readonly rootDirectory: string; readonly artifactStorageRoot: string;
  readonly comfyUiOutputRoot: string; readonly organizationScopedStorage: boolean; readonly hostIncarnationId: string;
  readonly review: Pick<ReturnType<typeof composeApprovedImageOutputReview>, "readRetainedReview">;
  readonly authorize: ApprovedImageImportPolicy;
  readonly originals: Pick<OriginalModelInvocationCapture, "retainOriginalInvocation">;
  readonly now?: () => number; readonly systemTests?: OwnedSystemTestPlanSteps;
}) {
  if (types.isProxy(options)) throw unavailable();
  const keys = ["documents", "rootDirectory", "artifactStorageRoot", "comfyUiOutputRoot", "organizationScopedStorage", "hostIncarnationId", "review", "authorize", "originals", "now", "systemTests"];
  const values = readStrictPassiveRecord(options, keys), documents = options.documents, review = options.review, originals = options.originals;
  const transaction = originalModelMethod(documents, "runInOwnedTransaction", unavailable),
    readReview = originalModelMethod(review, "readRetainedReview", unavailable), policy = originalModelMethod(options, "authorize", unavailable),
    retain = originalModelMethod(originals, "retainOriginalInvocation", unavailable),
    clock = values.now === undefined ? Date.now : originalModelMethod(options, "now", unavailable);
  if (!transaction || documents.organizationId !== undefined || !readReview || !policy || !retain || !clock ||
      !isHeadlessHostIncarnationId(values.hostIncarnationId) || typeof values.organizationScopedStorage !== "boolean" ||
      [values.rootDirectory, values.artifactStorageRoot, values.comfyUiOutputRoot].some(p => typeof p !== "string" || !path.isAbsolute(p))) throw unavailable();
  let closed = false, taskCount = 0;
  const pending = new Set<object>(), uncertain = new WeakSet<object>(), slots = new WeakMap<object, Map<number, ImageSlot>>(), foreground = new Set<Promise<ApprovedImageImportResult>>();
  const structure = () => {
    const row = readStrictPassiveRecord(options, keys);
    if (Object.keys(row).length !== Object.keys(values).length || Object.keys(values).some(key => row[key] !== values[key]) || documents.organizationId !== undefined ||
        originalModelMethod(documents, "runInOwnedTransaction", unavailable) !== transaction || originalModelMethod(review, "readRetainedReview", unavailable) !== readReview ||
        originalModelMethod(options, "authorize", unavailable) !== policy || originalModelMethod(originals, "retainOriginalInvocation", unavailable) !== retain ||
        values.now !== undefined && originalModelMethod(options, "now", unavailable) !== clock) throw unavailable();
  };
  async function observed<T>(raw: unknown): Promise<{value: T}> {
    const wait = observeOriginalModelPromise(raw, value => ({ok: true, value}), () => ({ok: false}));
    if (!wait || Object.getOwnPropertyDescriptor(raw, "then")) throw unavailable();
    const result = await wait as {ok: boolean; value?: unknown}; if (!result.ok) throw unavailable(); return {value: result.value as T};
  }
  function readSource(request: HeadlessModelImageImportPlanRequest, scope: ApprovedImageImportEffect["target"]["scope"]) {
    structure();
    if (request.input.hostIncarnationId !== values.hostIncarnationId || request.input.workspaceId !== scope.workspaceId) throw unavailable();
    const raw: unknown = Reflect.apply(readReview!, review, [request.input.taskId, request.input.reviewDigest]);
    if (!raw || types.isProxy(raw) || types.isPromise(raw)) {observeOriginalModelPromise(raw, () => undefined, () => undefined); throw unavailable();}
    const row = readStrictPassiveRecord(raw, ["task", "review", "images"]);
    const task = readStrictPassiveRecord(row.task, ["effect", "taskId", "nativeRequestId", "original"]);
    const effect = captureHeadlessImageTaskEffect(task.effect);
    const facts = readStrictPassiveRecord(row.review, ["kind", "taskId", "reviewDigest", "replayed", "images"]);
    if (Object.keys(row).length !== 3 || Object.keys(task).length !== 4 || Object.keys(facts).length !== 5 ||
        task.taskId !== request.input.taskId || facts.kind !== "reviewed" || facts.taskId !== task.taskId || facts.reviewDigest !== request.input.reviewDigest ||
        effect.target.hostIncarnationId !== values.hostIncarnationId || !isDeepStrictEqual(effect.target.scope, scope) ||
        !task.original || typeof task.original !== "object" || types.isProxy(task.original) || typeof task.nativeRequestId !== "string" ||
        !Array.isArray(facts.images) || !Array.isArray(row.images) || facts.images.length !== row.images.length) throw unavailable();
    const reviewed = facts.images;
    if (request.input.images.some(image => !isDeepStrictEqual(captureOriginalModelData(reviewed[image.index], unavailable), image))) throw unavailable();
    const retained = raw as RetainedApprovedImageOutputReview;
    const capturedImages = captureOriginalModelData(row.images, unavailable) as RetainedApprovedImageOutputReview["images"];
    for (const selection of request.input.images) {
      const source = capturedImages[selection.index];
      if (!source || source.source.width !== selection.width || source.source.height !== selection.height ||
          source.image.byteLength !== selection.byteLength || source.image.sha256 !== selection.sha256 || source.image.mediaType !== selection.mediaType) throw unavailable();
    }
    structure(); return retained;
  }
  async function sourceMetadata(owner: DocumentMutationPolicyReader, request: HeadlessModelImageImportPlanRequest,
    scope: ApprovedImageImportEffect["target"]["scope"], check: () => boolean) {
    const source = readSource(request, scope); if (!check()) return;
    const accepted = await inspectStructuredHeadlessImageTask(owner.forOrganization(scope.organizationId), source.task.effect);
    if (accepted.kind !== "accepted" || accepted.taskId !== source.task.taskId || accepted.nativeRequestId !== source.task.nativeRequestId ||
        readSource(request, scope) !== source || !check()) return;
    return request;
  }
  async function verifyArtifacts(owner: DocumentMutationPolicyReader, effect: ApprovedImageImportEffect, slot: ImageSlot, check: () => boolean) {
    if (!slot.persisted || !slot.catalog || !slot.binding || slot.unknown || !check()) return false;
    const partition = owner.forOrganization(effect.target.scope.organizationId);
    const read = async (file: string) => {
      const identity = resolveDocumentIdentity(file), saved = await partition.readDocument(identity.namespace, identity.key);
      if (!check() || !saved) throw unavailable(); return captureOriginalModelData(saved.value, unavailable);
    };
    // Exact original records through point reads only, including inside the
    // actual image-create guard. Never upgrade that reader into a write store.
    const records = await read(".catalog/artifact-catalog.ndjson");
    if (!Array.isArray(records)) return false;
    const catalog = records.filter(record => record && typeof record === "object" && record.workspaceId === effect.target.scope.workspaceId && record.storageKey === slot.persisted!.storageKey);
    if (catalog.length !== 1 || !isDeepStrictEqual(json(catalog[0]), json(slot.catalog)) || !check()) return false;
    const bindings = await read(".catalog/artifact-storage-bindings.ndjson"); if (!Array.isArray(bindings)) return false;
    const primary = bindings.filter(binding => binding && typeof binding === "object" && binding.workspaceId === effect.target.scope.workspaceId && binding.artifactId === slot.artifactId && binding.role === "primary");
    return primary.length === 1 && isDeepStrictEqual(json(primary[0]), json(slot.binding)) && check();
  }
  async function verifySlot(owner: DocumentMutationPolicyReader, effect: ApprovedImageImportEffect, slot: ImageSlot, check: () => boolean) {
    if (!slot.asset || !slot.expectedAsset || !await verifyArtifacts(owner, effect, slot, check)) return false;
    const identity = resolveDocumentIdentity(".catalog/image-assets.json"), saved = await owner.forOrganization(effect.target.scope.organizationId).readDocument(identity.namespace, identity.key);
    if (!saved || !check()) return false;
    const row = readStrictPassiveRecord(captureOriginalModelData(saved.value, unavailable), ["assets"]);
    const assets = row.assets as Record<string, unknown> | undefined;
    return !!assets && Object.prototype.hasOwnProperty.call(assets, slot.assetId) && isDeepStrictEqual(json(assets[slot.assetId]), json(slot.expectedAsset)) && check();
  }
  const createStepOwner = (metadata: OriginalMetadataObservation) => createStructuredApprovedImageImportStep({documents, rootDirectory: values.rootDirectory as string,
    observeTransaction: action => metadata.observe(action),
    now: () => Reflect.apply(clock!, options, []) as number,
    authorize: (owner, target, request) => Reflect.apply(policy!, options, [owner, target, request]) as Promise<boolean>,
    prepare: sourceMetadata, ...(values.systemTests ? {systemTests: options.systemTests} : {}),
    async readImportOutcome(owner, effect, check) {
      const source = readSource(effect.request, effect.target.scope), images = slots.get(source.task.original);
      if (!images || !await sourceMetadata(owner, effect.request, effect.target.scope, check)) return false;
      for (const fact of effect.request.input.images) {const slot = images.get(fact.index);
        if (!slot || !isDeepStrictEqual(slot.facts, fact) || !await verifySlot(owner, effect, slot, check)) return false;}
      return readSource(effect.request, effect.target.scope) === source && check();
    }});
  async function dispatch(raw: unknown, check: () => boolean, metadata: OriginalMetadataObservation): Promise<ApprovedImageImportResult> {
    let live = true, deadline: number | undefined, taskOriginal: object | undefined, ownsPending = false;
    const current = () => {try {
      structure(); if (closed || !live || typeof check !== "function" || types.isProxy(check)) return live = false;
      if (deadline !== undefined) {const at: unknown = Reflect.apply(clock!, options, []);
        if (!Number.isSafeInteger(at) || (at as number) < 0 || (at as number) >= deadline) {observeOriginalModelPromise(at, () => undefined, () => undefined); return live = false;}}
      const yes: unknown = check(); if (yes !== true) {observeOriginalModelPromise(yes, () => undefined, () => undefined); return live = false;}
      structure(); return live = !closed && live;
    } catch {return live = false;}};
    try {
      if (!current()) return {kind: "denied"};
      const stepOwner = createStepOwner(metadata);
      const selected = await stepOwner.read(raw, current);
      if (selected.kind !== "import") return {kind: selected.kind};
      const {effect} = selected; deadline = selected.expiresAt;
      const source = readSource(effect.request, effect.target.scope); taskOriginal = source.task.original;
      const sourceImages = captureOriginalModelData(source.images, unavailable) as RetainedApprovedImageOutputReview["images"];
      const assertCurrent = () => {if (!current() || readSource(effect.request, effect.target.scope) !== source ||
          !isDeepStrictEqual(captureOriginalModelData(source.images, unavailable), sourceImages) || !current()) throw unavailable();};
      assertCurrent(); if (uncertain.has(taskOriginal)) return {kind: "unconfirmed"};
      if (pending.has(taskOriginal)) return {kind: "busy"}; pending.add(taskOriginal); ownsPending = true;
      let images = slots.get(taskOriginal);
      if (!images) {if (taskCount >= 1024) return {kind: "capacity"}; images = new Map(); slots.set(taskOriginal, images); taskCount++;}
      const authorized = async () => {
        assertCurrent(); const yes = (await metadata.observe<boolean>(() => Reflect.apply(transaction!, documents, [async (owner: StructuredDocumentStore) => {
          assertCurrent(); if (!(await stepOwner.authorize(owner, effect, current)).ok) throw unavailable(); assertCurrent(); return true;
        }, assertCurrent]))).value; assertCurrent(); if (yes !== true) throw unavailable();
      };
      const results: ImportedImage[] = []; let replayed = true;
      for (const fact of effect.request.input.images) {
        assertCurrent(); let slot = images.get(fact.index);
        if (slot && (!isDeepStrictEqual(slot.facts, fact) || slot.unknown || slot.byteIssued && !slot.bytes || slot.catalogIssued && !slot.persisted || slot.imageIssued && !slot.asset)) return {kind: "unconfirmed"};
        if (!slot) {
          const at: unknown = Reflect.apply(clock!, options, []); assertCurrent();
          if (!Number.isSafeInteger(at) || (at as number) < 0) throw unavailable();
          const identity = hash([effect.target.scope, values.hostIncarnationId, source.task.taskId, fact.index]);
          slot = {facts: fact, publicationId: identity.slice(0, 32), artifactId: `artifacts/${identity}`, assetId: `img-${identity}`,
            createdAt: new Date(at as number).toISOString(), originalName: `${effect.request.input.name}-${fact.index + 1}.png`,
            publisher: createOriginalGeneratedImageBytePublisher({comfyUiOutputRoot: values.comfyUiOutputRoot as string, artifactStorageRoot: values.artifactStorageRoot as string,
              organizationId: effect.target.scope.organizationId, workspaceId: effect.target.scope.workspaceId, organizationScopedStorage: values.organizationScopedStorage as boolean}),
            byteIssued: false, catalogIssued: false, imageIssued: false, unknown: false};
          images.set(fact.index, slot);
        }
        const progress = slot;
        if (progress.asset) {
          await authorized();
          const valid = (await metadata.observe<boolean>(() => Reflect.apply(transaction!, documents, [async (owner: StructuredDocumentStore) => {
            if (!(await stepOwner.inspect(owner, effect, current)).ok) throw unavailable();
            const valid = await verifySlot(owner, effect, progress, current); assertCurrent(); return valid;
          }, assertCurrent]))).value;
          assertCurrent(); if (valid !== true) return {kind: "unconfirmed"}; results.push(progress.asset); continue;
        }
        replayed = false;
        let admitted = false, invoked = false, finished = false;
        const children: HeadlessAutomationInvocation<unknown>[] = [];
        const operation: HeadlessAutomationInvocation<ImportedImage> = Object.freeze({
          invoke() {
            if (!admitted) return Promise.reject(unavailable());
            if (invoked) return Promise.reject(unavailable()); invoked = true;
            return Promise.resolve().then(async () => {
              try {
                assertCurrent(); await authorized(); assertCurrent();
                const finalizer = new FinalizeImageGenerationService({createAssetId: () => progress.assetId, now: () => progress.createdAt,
                  generatedImagePersistence: {async persistGeneratedImage() {
                    assertCurrent(); if (progress.persisted) return {...progress.persisted};
                    if (!progress.bytes) {
                      if (progress.byteIssued) throw unavailable(); await authorized(); assertCurrent();
                      const target = Object.freeze({source: sourceImages[fact.index]!.source, organizationId: effect.target.scope.organizationId,
                        workspaceId: effect.target.scope.workspaceId, publicationId: progress.publicationId, byteLength: fact.byteLength, sha256: fact.sha256});
                      let childAdmitted = false;
                      const childCurrent = () => {if (!childAdmitted) throw unavailable(); assertCurrent();};
                      const child = progress.publisher.preparePublication(target, Object.freeze({target, assertCurrent: childCurrent, authorizeRead: authorized, authorizeWrite: authorized}));
                      if (!child) throw unavailable();
                      const retained: unknown = Reflect.apply(retain!, originals, [child]);
                      if (retained !== true) {live = false; observeOriginalModelPromise(retained, () => undefined, () => undefined); throw unavailable();}
                      // No callback gap after retention. The original invoke's
                      // childCurrent check confirms a known no-start withdrawal.
                      children.push(child); childAdmitted = true; progress.byteIssued = true;
                      const copied = (await observed<GeneratedImageBytePublicationResult>(child.invoke())).value;
                      const captured = captureOriginalModelData(copied, unavailable) as GeneratedImageBytePublicationResult;
                      if (captured.organizationId !== target.organizationId || captured.workspaceId !== target.workspaceId || captured.publicationId !== target.publicationId ||
                          captured.sha256 !== fact.sha256 || captured.byteLength !== fact.byteLength || captured.mediaType !== "image/png") throw unavailable();
                      progress.bytes = Object.freeze(captured); assertCurrent();
                      if ((await observed<unknown>(child.isSettled())).value !== true) {progress.unknown = true; throw unavailable();} assertCurrent();
                    }
                    if (progress.catalogIssued) throw unavailable(); await authorized(); assertCurrent();
                    const persisted: PersistGeneratedImageResult = {artifactId: progress.artifactId, storageKey: progress.bytes.storageKey, mediaType: "image/png",
                      sizeBytes: fact.byteLength, checksum: {algorithm: "sha256", value: fact.sha256}, originalFileName: progress.originalName};
                    const catalog: ArtifactCatalogRecord = {workspaceId: effect.target.scope.workspaceId, storageKey: persisted.storageKey, artifactFamily: "image", mediaType: "image/png",
                      sizeBytes: fact.byteLength, sourceKind: "generated", originalName: progress.originalName, createdAt: progress.createdAt, checksum: persisted.checksum};
                    const binding: ArtifactStorageBinding = {workspaceId: effect.target.scope.workspaceId, artifactId: progress.artifactId, role: "primary", createdAt: progress.createdAt,
                      backing: {kind: "artifact-object", provider: "filesystem", locator: persisted.storageKey, verification: {exists: true, verifiedAt: progress.createdAt}}};
                    progress.catalogIssued = true;
                    const ack = (await metadata.observe<boolean>(() => Reflect.apply(transaction!, documents, [async (owner: StructuredDocumentStore) => {
                      if (!(await stepOwner.authorize(owner, effect, current)).ok) throw unavailable(); assertCurrent();
                      const context = effect.target.scope, scoped = owner.forOrganization(context.organizationId), storage = {rootDirectory: values.rootDirectory as string, documents: scoped};
                      const created = await createLocalArtifactCatalogPersistenceAdapter(storage).createArtifactCatalogRecordIfAbsent({record: catalog}, context);
                      if (!created.ok || created.value.storageKey !== persisted.storageKey) throw unavailable(); assertCurrent();
                      const bound = await createLocalArtifactStorageBindingAdapter(storage).createArtifactStorageBindingIfAbsent({binding}, context);
                      if (!bound.ok || !isDeepStrictEqual(json(bound.value.binding), json(binding))) throw unavailable(); assertCurrent();
                      if (!(await stepOwner.authorize(owner, effect, current)).ok) throw unavailable(); assertCurrent(); return true;
                    }, assertCurrent]))).value;
                    if (ack !== true) throw unavailable(); progress.catalog = catalog; progress.binding = binding; progress.persisted = persisted;
                    assertCurrent(); return {...persisted};
                  }},
                  imageAssetRegistry: {async getImageAsset() {throw unavailable();}, async registerImageAsset(input) {
                    assertCurrent(); if (!progress.persisted) throw unavailable();
                    if (progress.asset) return {assetId: progress.assetId}; if (progress.imageIssued) throw unavailable();
                    await authorized(); assertCurrent();
                    const registry = createLocalImageAssetRegistryAdapter({documents, rootDirectory: values.rootDirectory as string,
                      filePath: path.join(values.rootDirectory as string, ".catalog/image-assets.json"), now: () => progress.createdAt,
                      guardedCreation: {organizationId: effect.target.scope.organizationId, workspaceId: effect.target.scope.workspaceId,
                        authority: Object.freeze({assertCurrent, async assertAllowed(reader?: DocumentMutationPolicyReader) {
                          assertCurrent(); if (!reader || !(await stepOwner.inspect(reader, effect, current)).ok || !await verifyArtifacts(reader, effect, progress, current)) throw unavailable(); assertCurrent();
                        }})}});
                    progress.imageIssued = true;
                    const registered = (await metadata.observe<{assetId: string}>(() => registry.createImageAssetIfAbsent({...input, assetId: progress.assetId}))).value;
                    if (registered.assetId !== progress.assetId) throw unavailable();
                    progress.expectedAsset = json({...input, assetId: progress.assetId, metadata: {...input.metadata, createdAt: progress.createdAt}}) as ImageAsset;
                    progress.asset = Object.freeze({index: fact.index, assetId: progress.assetId, artifactId: progress.artifactId, mediaType: "image/png", source: "generated"});
                    assertCurrent(); return {assetId: progress.assetId};
                  }}});
                const saved = await finalizer.finalizeCompletedTask({requestId: `${source.task.nativeRequestId}:${fact.index}`, workspaceId: effect.target.scope.workspaceId,
                  taskType: TaskType.IMAGE_GENERATION, status: "succeeded", concurrencyClass: "io", data: {outputs: [{type: "image", engine: "comfyui",
                    fileName: progress.originalName, width: fact.width, height: fact.height}]},
                  metadata: {request: {width: fact.width, height: fact.height, model: source.task.effect.request.input.model.modelRecordId}}});
                if (saved.assets.length !== 1 || saved.assets[0]?.assetId !== progress.assetId || !progress.asset) throw unavailable();
                assertCurrent(); return progress.asset;
              } finally {finished = true;}
            });
          }, async isSettled() {
            if (!invoked || !finished || !metadata.isSettled()) return false;
            for (const child of children) {try {if ((await observed<unknown>(child.isSettled())).value !== true) return false;} catch {return false;}}
            return true;
          }});
        const retained: unknown = Reflect.apply(retain!, originals, [operation]);
        if (retained !== true) {live = false; observeOriginalModelPromise(retained, () => undefined, () => undefined); throw unavailable();}
        admitted = true;
        try {results.push((await observed<ImportedImage>(operation.invoke())).value);}
        finally {if ((await observed<unknown>(operation.isSettled())).value !== true) {progress.unknown = true; uncertain.add(taskOriginal);}}
        assertCurrent();
      }
      await authorized(); assertCurrent();
      const complete = (await metadata.observe<boolean>(() => Reflect.apply(transaction!, documents, [async (owner: StructuredDocumentStore) => {
        if (!(await stepOwner.inspect(owner, effect, current)).ok) throw unavailable();
        for (const fact of effect.request.input.images) {const saved = images!.get(fact.index);
          if (!saved || !await verifySlot(owner, effect, saved, current)) return false;}
        assertCurrent(); return true;
      }, assertCurrent]))).value;
      if (complete !== true) return {kind: "unconfirmed"}; assertCurrent();
      return Object.freeze({kind: "imported", taskId: effect.request.input.taskId, reviewDigest: effect.request.input.reviewDigest, replayed,
        images: Object.freeze(results.map(image => Object.freeze({...image})))});
    } catch {return {kind: "unconfirmed"};}
    finally {if (taskOriginal && ownsPending) pending.delete(taskOriginal);}
  }
  return Object.freeze({runApproved(raw: unknown, isCurrent: () => boolean) {
    if (foreground.size >= 1024) return Promise.resolve({kind: "capacity"} as const);
    // One original command frame covers metadata selection, mutation, replay
    // and disclosure. Register tokens before entering original calls. A modified
    // native Promise may be refused as an acknowledgement while its original
    // settlement is still joined. Opaque/synchronous-after-entry returns remain
    // held; no unknown then hook is executed to manufacture completion.
    const pendingMetadata = new Set<object>(); let opaque = false, admitted = false, invoked = false, finished = false;
    const metadata: OriginalMetadataObservation = {
      async observe<T>(action: () => unknown): Promise<{value: T}> {
        const token = {}; pendingMetadata.add(token); let raw: unknown;
        try {raw = action();} catch {opaque = true; throw unavailable();}
        const wait = observeOriginalModelPromise(raw, value => {pendingMetadata.delete(token); return {ok: true, value};},
          () => {pendingMetadata.delete(token); return {ok: false};});
        if (!wait) {opaque = true; throw unavailable();}
        if (Object.getOwnPropertyDescriptor(raw, "then")) throw unavailable();
        const result = await wait as {ok: boolean; value?: unknown}; if (!result.ok) throw unavailable();
        return {value: result.value as T};
      }, isSettled() {return !opaque && pendingMetadata.size === 0;},
    };
    const original: HeadlessAutomationInvocation<ApprovedImageImportResult> = Object.freeze({
      invoke() {
        if (!admitted || invoked) return Promise.reject(unavailable()); invoked = true;
        return Promise.resolve().then(() => dispatch(raw, isCurrent, metadata)).finally(() => {finished = true;});
      }, async isSettled() {return invoked && finished && metadata.isSettled();},
    });
    const operation = Promise.resolve().then(async (): Promise<ApprovedImageImportResult> => {
      try {structure();} catch {return {kind: "denied"};}
      try {
        const retained: unknown = Reflect.apply(retain!, originals, [original]);
        if (retained !== true) {observeOriginalModelPromise(retained, () => undefined, () => undefined); return {kind: "unconfirmed"};}
        admitted = true; return (await observed<ApprovedImageImportResult>(original.invoke())).value;
      } catch {return {kind: "unconfirmed"};}
    }); foreground.add(operation);
    void operation.then(() => foreground.delete(operation), () => foreground.delete(operation)); return operation;
  }, closeAdmission() {closed = true;}, async waitForOperations() {await Promise.allSettled([...foreground]);}});
}
