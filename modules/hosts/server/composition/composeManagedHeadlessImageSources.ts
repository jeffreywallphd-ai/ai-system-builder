import {join} from "node:path";
import {isDeepStrictEqual, types} from "node:util";
import {hasKnownPassiveCredential, readStrictPassiveRecord} from "../../../contracts/shared";
import {isHeadlessHostIncarnationId, isDesktopHeadlessClientId, readHeadlessImageActionRequest, readHeadlessImageReadRequest,readHeadlessImageActionResult, readHeadlessPlanStepRequest,
  type HeadlessImageReadRequest,type HeadlessHostIncarnationId, type HeadlessModelImageApprovalRequest, type HeadlessModelImageImportPlanRequest} from "../../../contracts/headless";
import {isOrganizationId} from "../../../contracts/organization";
import {tenantPlacementAllowsOrganization, type TenantPlacementConfig} from "../../../contracts/config";
import type {OrganizationRequestContextProviderPort} from "../../../application/ports/organization";
import {createStructuredOrganizationRepositories} from "../../../adapters/persistence/organization";
import {AuthorizeWorkspaceOperationService, createOrganizationAuthorizationPolicy} from "../../../application/services/security";
import {isWorkspaceId} from "../../../contracts/workspace";
import type {ModelRegistryPort} from "../../../application/ports/model";
import type {ModelInventoryRecord} from "../../../contracts/model";
import type {HeadlessOperationScope} from "../../../application/ports/system-builder";
import {captureOriginalModelData, originalModelMethod, observeOriginalModelPromise} from "../../../application/use-cases/model/original-model-task-support";
import type {GenerateImageUseCase} from "../../../application/use-cases/image-generation/generate-image.use-case";
import type {OriginalImageCheckpointInspectionPort} from "../../../application/ports/image/approved-image-generation.port";
import type {StructuredDocumentStore, DocumentMutationPolicyReader} from "../../../adapters/persistence/shared";
import {createLocalModelRegistryAdapter} from "../../../adapters/persistence/model";
import {createLocalWorkspaceRepository} from "../../../adapters/persistence/workspace";
import {createImageCheckpointInspectionAdapter, createOriginalApprovedImageCheckpointSource} from "../../../adapters/model/local/createApprovedImageCheckpointResolverAdapter";
import {createStructuredHeadlessPlanReviewRepository, readStructuredApprovedPlan,
  type ImageGenerationReviewOptions} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import {inspectStructuredHeadlessImageTask} from "../../../adapters/persistence/system-builder/createStructuredHeadlessImageTaskStore";
import type {OriginalModelInvocationCapture} from "../../shared/composition/originalModelInvocationScope";
import {composeOriginalHeadlessImageActionLifetime} from "../../shared/composition/composeOriginalHeadlessReadLifetime";
import {composeApprovedImageGenerationExecution} from "../../shared/composition/headlessImageGenerationExecution";
import {composeApprovedImageTaskControls} from "../../shared/composition/headlessImageGenerationTaskControls";
import {composeApprovedImageOutputReview} from "../../shared/composition/headlessImageGenerationOutputReview";
import {composeApprovedImageOutputImport} from "../../shared/composition/headlessImageOutputImport";
import {composeHeadlessImageToolActions} from "../../shared/composition/headlessImageToolActions";

export interface ManagedOriginalImageSources {
  readonly generation: GenerateImageUseCase;
  readonly models: Pick<ModelRegistryPort, "readRecordedModel">;
  readonly installRoot: string;
}
const unavailable = Object.freeze({ok: false, code: "headless.unavailable"} as const);
const forbidden = Object.freeze({ok: false, code: "headless.forbidden"} as const);
const failure = () => Error("The original Managed image source is unavailable.");

// Preserve attempt-local point-read authority when existing repositories need
// their wider interface. Every listing, mutation and transaction method denies.
function readonlyStore(reader: DocumentMutationPolicyReader): StructuredDocumentStore {
  const deny = async (): Promise<never> => {throw failure();};
  return Object.freeze({organizationId: reader.organizationId, readDocument: reader.readDocument.bind(reader),
    forOrganization(id) {return readonlyStore(reader.forOrganization(id));},
    listDocuments: deny, listNamespaces: deny, writeDocument: deny, deleteDocument: deny, runInTransaction: deny,
  } satisfies StructuredDocumentStore);
}

function captureRequest(raw: unknown) {
  if (types.isProxy(raw)) throw failure();
  const {transient, ...metadata} = readStrictPassiveRecord(raw, ["version", "operation", "input", "transient"]);
  const copied = captureOriginalModelData(metadata, failure);
  if (transient === undefined) return Object.freeze(copied);
  if (types.isProxy(transient)) throw failure();
  const text = readStrictPassiveRecord(transient, ["contextQuery", "prompt", "negativePrompt"]);
  if (Object.values(text).some(value => typeof value !== "string" || value.length > 10000)) throw failure();
  return Object.freeze({...copied, transient: Object.freeze(text)});
}

function modelMetadata(raw: unknown) {
  if (!raw || typeof raw !== "object" || types.isProxy(raw) || ![Object.prototype, null].includes(Object.getPrototypeOf(raw))) throw failure();
  const selected: Record<string, unknown> = {};
  for (const key of ["workspaceId", "modelRecordId", "updatedAt", "createdAt", "localPath", "lifecycleStatus", "artifactForm", "serializationFormat", "taskTags", "sizeBytes"]) {
    const field = Object.getOwnPropertyDescriptor(raw, key);
    if (!field) continue;
    if (!field.enumerable || !("value" in field)) throw failure();
    selected[key] = field.value;
  }
  // Unrelated model documentation/manifests need not cross this boundary.
  return captureOriginalModelData(selected, failure) as Partial<ModelInventoryRecord>;
}

/** Trusted server Root composition only. No renderer/transport entry or new
 * model lane. Retained original feature getters run only for explicit image IO,
 * after original registration and current workspace policy. */
export function composeManagedHeadlessImageSources(options: {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly documents: StructuredDocumentStore;
  readonly rootDirectory: string;
  readonly contexts: OrganizationRequestContextProviderPort;
  readonly placement: TenantPlacementConfig;
  readonly originals: Pick<OriginalModelInvocationCapture, "retainOriginalInvocation">;
  readonly isCurrent: () => boolean;
  readonly getSources: () => Promise<ManagedOriginalImageSources>;
  readonly now?: () => number;
}) {
  if (types.isProxy(options)) throw failure();
  const keys = ["hostIncarnationId", "documents", "rootDirectory", "contexts", "placement", "originals", "isCurrent", "getSources", "now"];
  const initial = readStrictPassiveRecord(options, keys), documents = options.documents, host = options.hostIncarnationId;
  const placement = Object.freeze(captureOriginalModelData(options.placement, failure));
  const placementRow=readStrictPassiveRecord(placement,["mode","organizationId"]);
  if (!(placementRow.mode==="pooled"&&Object.keys(placementRow).length===1 ||
      placementRow.mode==="dedicated"&&isOrganizationId(placementRow.organizationId)&&Object.keys(placementRow).length===2)) throw failure();
  const fixedPlacement=placement as TenantPlacementConfig,contexts=options.contexts;
  const methods = [[options, "isCurrent"], [options, "getSources"], [options.originals, "retainOriginalInvocation"],
    [documents, "runInOwnedTransaction"], [contexts,"getCurrentOrganizationContext"], [documents,"publishWithStableReads"]] as const;
  const captured = methods.map(([owner, key]) => originalModelMethod(owner, key as never, failure));
  const clock = initial.now === undefined ? Date.now : originalModelMethod(options, "now", failure);
  if (!isHeadlessHostIncarnationId(host) || documents.organizationId !== undefined || captured.some(method => !method) || !clock) throw failure();
  let closed = false, unconfirmed = false;
  let sources: ManagedOriginalImageSources | undefined, family: ReturnType<typeof buildFamily> | undefined;
  let setup: Promise<ReturnType<typeof buildFamily>> | undefined;
  const operations = new Set<Promise<unknown>>();
  const originalIO = new Set<Promise<unknown>>();
  let metadataInspection:OriginalImageCheckpointInspectionPort|undefined,metadataInspectionBusy=false;
  const structure = () => {
    const row = readStrictPassiveRecord(options, keys);
    if (Object.keys(row).length !== Object.keys(initial).length || Object.keys(initial).some(key => row[key] !== initial[key]) ||
        methods.some(([owner, key], i) => originalModelMethod(owner, key as never, failure) !== captured[i]) ||
        initial.now !== undefined && originalModelMethod(options, "now", failure) !== clock ||
        !isDeepStrictEqual(captureOriginalModelData(options.placement, failure), placement)) throw failure();
  };
  const current = () => {try {
    structure(); if (closed) return false;
    const value: unknown = Reflect.apply(captured[0]!, options, []);
    if (value !== true) observeOriginalModelPromise(value, () => undefined, () => undefined);
    structure(); return value === true && !closed;
  } catch {return false;}};
  const time = () => {
    structure(); const value: unknown = Reflect.apply(clock, options, []); structure();
    if (!Number.isSafeInteger(value) || (value as number) < 0) {observeOriginalModelPromise(value, () => undefined, () => undefined); throw failure();}
    return value as number;
  };
  // Read no request identity at construction. The actual host provides the
  // original request context; it cannot be supplied by tool JSON or discovery.
  function actor() {
    structure();
    const raw:unknown=Reflect.apply(captured[4]!,contexts,[]);
    if(types.isProxy(raw))throw failure();
    const row=readStrictPassiveRecord(raw,["organizationId","principalId","requestId","correlationId"]);
    if(!isOrganizationId(row.organizationId)||!tenantPlacementAllowsOrganization(fixedPlacement,row.organizationId)||
      typeof row.principalId!=="string"||!row.principalId.trim()||row.principalId.length>160||hasKnownPassiveCredential(row.principalId)||
      [row.requestId,row.correlationId].some(value=>value!==undefined&&(typeof value!=="string"||!value||value.length>160)))throw failure();
    structure();return Object.freeze({...row}) as {organizationId:typeof row.organizationId;principalId:string;requestId?:string;correlationId?:string};
  }
  const matches=(scope:HeadlessOperationScope)=>{
    try{if(!current())return false;const value=actor();return value.organizationId===scope.organizationId&&value.principalId===scope.principalId&&
      isWorkspaceId(scope.workspaceId)&&isDesktopHeadlessClientId(scope.registeredClientId);}catch{return false;}
  };
  const native = async <T>(action: () => unknown, check: () => boolean = current, settlement?:()=>boolean): Promise<{value: T}> => {
    let registered = false, invoked = false, entered = false, ended = false, unknown = false, unused = false;
    const original = Object.freeze({async invoke(): Promise<{value: T}> {
      if (!registered || invoked) {unknown = unconfirmed = true; throw failure();} invoked = true;
      // A retainer/current callback can withdraw or replace a source. Refuse
      // before the exact handoff and close only this proven-unused child.
      let allowed = false;
      try {allowed = check() === true; structure(); allowed &&= !closed;} catch {allowed = false;}
      if (!allowed) {unused = true; throw failure();}
      entered = true;
      let raw: unknown; try {raw = action();} catch {unknown = unconfirmed = true; throw failure();}
      const wait = observeOriginalModelPromise(raw, value => {
        ended = true;
        // Keep fulfillment boxed across every async boundary. Inspecting a
        // descriptor never invokes a then hook or assimilates a foreign value.
        if (value !== null && (typeof value === "object" || typeof value === "function")) {
          let at: object | null = value, depth = 0;
          for (; at && depth < 8; at = Object.getPrototypeOf(at), depth++) {
            if (types.isProxy(at) || types.isPromise(at) || Object.getOwnPropertyDescriptor(at, "then")) {unknown = unconfirmed = true; throw failure();}
          }
          if (at) {unknown = unconfirmed = true; throw failure();}
        }
        return {ok: true, value};
      }, () => {ended = true; return {ok: false};});
      if (wait) {
        originalIO.add(wait); void wait.then(() => originalIO.delete(wait), () => originalIO.delete(wait));
      }
      if (!wait || Object.getOwnPropertyDescriptor(raw, "then")) {unknown = unconfirmed = true; throw failure();}
      const result = await wait as {ok: boolean; value?: unknown}; if (!result.ok) throw failure(); return {value: result.value as T};
    }, async isSettled() {
      if(unknown)return false;if(unused)return true;if(!entered||!ended)return false;
      if(!settlement)return true;
      try{const yes:unknown=settlement();if(yes!==true)observeOriginalModelPromise(yes,()=>undefined,()=>undefined);return yes===true;}catch{return false;}
    }});
    try {registered = originals.retainOriginalInvocation(original);} catch {unused = !entered && !unknown; throw failure();}
    if (!registered) {unused = !entered && !unknown; throw failure();}
    return original.invoke();
  };
  const originals = Object.freeze({retainOriginalInvocation(original: Parameters<OriginalModelInvocationCapture["retainOriginalInvocation"]>[0]) {
    structure(); const value: unknown = Reflect.apply(captured[2]!, options.originals, [original]);
    if (value !== true) observeOriginalModelPromise(value, () => undefined, () => undefined);
    return value === true;
  }});
  async function authorize(reader:DocumentMutationPolicyReader,scope:HeadlessOperationScope,action:"read"|"select"|"plan"|"import") {
    if(!matches(scope))return false;
    const owner=readonlyStore(reader),partition=owner.forOrganization(scope.organizationId);
    const workspace=await createLocalWorkspaceRepository({rootDirectory:options.rootDirectory,documents:partition}).readWorkspace(scope.workspaceId);
    if(!matches(scope)||workspace?.status!=="active"||workspace.workspaceId!==scope.workspaceId||workspace.organizationId!==scope.organizationId)return false;
    const policy=createOrganizationAuthorizationPolicy({...createStructuredOrganizationRepositories(owner),tenantPlacement:fixedPlacement});
    const authorization=new AuthorizeWorkspaceOperationService({organizationContext:{getCurrentOrganizationContext:actor},authorizer:{
      async execute(input){if(!(await policy.authorize(input)).allowed)throw failure();}
    }});
    await authorization.authorizeWorkspaceOperation({workspace,operation:`headless.image.${action}`,
      requiredScopes:["workspace:read",...(action==="import"?["artifact:read","artifact:write"] as const:action==="select"?[]:["model:read"] as const),
        ...(action!=="read"?["asset:read","asset:write"] as const:[])]});
    return matches(scope);
  }
  const metadataModels = (owner: Pick<StructuredDocumentStore, "forOrganization">, scope: HeadlessOperationScope) =>
    createLocalModelRegistryAdapter({filePath: join(options.rootDirectory, "model-registry", "models.json"), rootDirectory: options.rootDirectory,
      documents: owner.forOrganization(scope.organizationId), discovery: {enabled: false}});
  // A checkpoint preview needs the original Model metadata and guarded local
  // inspector, not lazy image/asset/runtime construction. Keep every policy,
  // registration, file-currentness and original IO/close check on this path.
  async function previewCheckpoint(request:Extract<HeadlessImageReadRequest,{operation:"models.preview-image-inputs"}>,scope:HeadlessOperationScope,check:()=>boolean) {
    if(metadataInspectionBusy||metadataInspection&&!metadataInspection.isInspectionSettled())return unavailable;
    metadataInspectionBusy=true;
    try {
      const allowed=async()=>{
        if(!check())throw failure();
        const yes=(await native<boolean>(()=>documents.runInOwnedTransaction!(async owner=>check()&&await authorize(owner,scope,"read")&&check(),
          ()=>{if(!check())throw failure();}),check)).value;
        if(yes!==true||!check())throw failure();
      };
      await allowed();
      const models=metadataModels(documents,scope);
      const model=(await native<Awaited<ReturnType<NonNullable<ModelRegistryPort["readRecordedModel"]>>>>(
        ()=>models.readRecordedModel!(scope.workspaceId,request.input.modelRecordId),check)).value;
      const bytes=model&&modelMetadata(model).sizeBytes;
      if(!check()||!Number.isSafeInteger(bytes)||(bytes??0)<10)throw failure();
      const inspector=metadataInspection=createImageCheckpointInspectionAdapter({models,maximumCheckpointBytes:bytes!});
      const {hostIncarnationId:_host,...target}=request.input;
      const observed=(await native<unknown>(()=>inspector.inspectCheckpoint(target,Object.freeze({target,authorizeRead:allowed,
        assertCurrent(){if(!check())throw failure();}})),check,()=>inspector.isInspectionSettled())).value;
      if(!inspector.isInspectionSettled()){unconfirmed=true;throw failure();}
      await allowed();
      const row=readStrictPassiveRecord(captureOriginalModelData(observed,failure),["workspaceId","modelRecordId","updatedAt","fileName","byteLength","sha256","verification"]);
      const {verification,...checkpointReference}=row;
      return readHeadlessImageActionResult({ok:true,operation:request.operation,value:{workspaceId:scope.workspaceId,checkpointReference,verification}},request);
    }finally{
      if(metadataInspection&&!metadataInspection.isInspectionSettled())unconfirmed=true;
      metadataInspectionBusy=false;
    }
  }
  async function generationMetadata(owner: StructuredDocumentStore, request: HeadlessModelImageApprovalRequest, scope: HeadlessOperationScope, check: () => boolean) {
    if (!current() || !check() || request.input.workspaceId !== scope.workspaceId) return;
    const model = await metadataModels(owner, scope).readRecordedModel!(scope.workspaceId, request.input.model.modelRecordId);
    if (!model || !current() || !check()) return;
    const copied = modelMetadata(model), reference = request.input.checkpointReference;
    if (copied.workspaceId !== scope.workspaceId || copied.modelRecordId !== reference.modelRecordId ||
        (copied.updatedAt ?? copied.createdAt) !== reference.updatedAt || copied.modelRecordId !== request.input.model.modelRecordId ||
        (copied.updatedAt ?? copied.createdAt) !== request.input.model.updatedAt || copied.serializationFormat !== "safetensors" ||
        !["downloaded", "generated", "validated"].includes(copied.lifecycleStatus ?? "") || !["full-model", "merged-model", "checkpoint"].includes(copied.artifactForm ?? "") ||
        !copied.taskTags?.includes("text-to-image") || typeof copied.localPath !== "string" || !copied.localPath ||
        !Number.isSafeInteger(copied.sizeBytes) || (copied.sizeBytes ?? 0) < reference.byteLength) return;
    return request;
  }
  async function importMetadata(owner: StructuredDocumentStore, request: HeadlessModelImageImportPlanRequest, scope: HeadlessOperationScope) {
    const retained = family?.review.readRetainedReview(request.input.taskId, request.input.reviewDigest);
    if (!retained || !current() || !isDeepStrictEqual(retained.task.effect.target.scope, scope) ||
        request.input.images.some(image => !isDeepStrictEqual(retained.review.images[image.index], image))) return false;
    const selected = await inspectStructuredHeadlessImageTask(owner.forOrganization(scope.organizationId), retained.task.effect);
    return current() && selected.kind === "accepted" && selected.taskId === retained.task.taskId && selected.nativeRequestId === retained.task.nativeRequestId;
  }
  const imageGenerationReview = Object.freeze<ImageGenerationReviewOptions>({allowNew: true, allowStored: true,
    async validate(_partition, target, requests, owner) {
      if (owner.organizationId !== undefined || owner.runInOwnedTransaction !== undefined) return false;
      if (target.hostIncarnationId !== host || !await authorize(owner, target.scope, "plan")) return false;
      for (const request of requests) if (request.operation === "models.generate-image" &&
        !await generationMetadata(owner, request, target.scope, () => matches(target.scope))) return false;
      return matches(target.scope);
    }});
  const imageImportReview = Object.freeze<ImageGenerationReviewOptions>({allowNew: true, allowStored: true,
    async validate(_partition, target, requests, owner) {
      if (owner.organizationId !== undefined || owner.runInOwnedTransaction !== undefined) return false;
      if (target.hostIncarnationId !== host || !await authorize(owner, target.scope, "import")) return false;
      for (const request of requests) if (request.operation === "models.import-images" && !await importMetadata(owner, request, target.scope)) return false;
      return matches(target.scope);
    }});
  function buildFamily(original: ManagedOriginalImageSources) {
    if (types.isProxy(original)) throw failure();
    const fields = readStrictPassiveRecord(original, ["generation", "models", "installRoot"]);
    if (Object.keys(fields).length !== 3 || typeof fields.installRoot !== "string") throw failure();
    sources = Object.freeze({...fields}) as unknown as ManagedOriginalImageSources;
    const selected = sources;
    const readModel = originalModelMethod(selected.models, "readRecordedModel", failure);
    if (!readModel) throw failure();
    const sourceCurrent = () => {
      const row = readStrictPassiveRecord(original, ["generation", "models", "installRoot"]);
      return Object.keys(row).length === 3 && Object.keys(fields).every(key => row[key] === fields[key]) &&
        originalModelMethod(selected.models, "readRecordedModel", failure) === readModel;
    };
    let inspector: OriginalImageCheckpointInspectionPort | undefined;
    let inspectionBusy = false;
    const checkpoints = Object.freeze<OriginalImageCheckpointInspectionPort>({
      isInspectionSettled() {return !inspectionBusy && !unconfirmed && (inspector?.isInspectionSettled() ?? true);},
      async inspectCheckpoint(target, authority) {
        if (!current() || !sourceCurrent() || inspectionBusy || inspector && !inspector.isInspectionSettled()) throw failure();
        inspectionBusy = true;
        try {
        await authority.authorizeRead(); authority.assertCurrent();
        const model = (await native<Awaited<ReturnType<NonNullable<ModelRegistryPort["readRecordedModel"]>>>>(() => {
          authority.assertCurrent(); return Reflect.apply(readModel, selected.models, [target.workspaceId, target.modelRecordId]);
        })).value;
        const bytes = model && modelMetadata(model).sizeBytes;
        if (!current() || !sourceCurrent() || !Number.isSafeInteger(bytes) || (bytes ?? 0) < 10) throw failure();
        authority.assertCurrent();
        inspector = createImageCheckpointInspectionAdapter({models: selected.models, maximumCheckpointBytes: bytes!});
        return await inspector.inspectCheckpoint(target, authority);
        } finally {inspectionBusy = false;}
      },
    });
    const execution = composeApprovedImageGenerationExecution({documents, rootDirectory: options.rootDirectory, originals,
      now: time,
      authorize: (owner, target, request) => target.hostIncarnationId === host ? authorize(owner, target.scope, request ? "plan" : "select") : Promise.resolve(false),
      prepare: generationMetadata,
      // Pure peek of already-retained original owners; no lazy getter or start.
      async getRuntime(effect, check) {
        if (!current() || !check() || !sourceCurrent() || sources !== selected) return;
        const reference = effect.request.input.checkpointReference;
        const source = createOriginalApprovedImageCheckpointSource({models: selected.models, reference,
          checkpointDirectory: join(selected.installRoot, "models", "checkpoints"), maximumCheckpointBytes: reference.byteLength,
          // Preflight space for the existing maximum eight 64 MiB output files.
          minimumFreeDiskBytes: 8 * 64 * 1024 * 1024});
        return {generation: selected.generation, admission: Object.freeze({isCurrent: () => current() && check() && sourceCurrent(),
          async authorize() {return current() && check();}, resolveCheckpoint: source.resolveCheckpoint, originalCheckpointSource: source})};
      }});
    const controls = composeApprovedImageTaskControls({documents, hostIncarnationId: host, readRetainedTask: execution.readRetainedTask, originals,
      authorize: (owner, scope) => authorize(owner, scope, "read")});
    const review = composeApprovedImageOutputReview({documents, hostIncarnationId: host, generation: selected.generation,
      readRetainedTask: execution.readRetainedTask, originals, authorize: (owner, scope) => authorize(owner, scope, "read")});
    const importer = composeApprovedImageOutputImport({documents, rootDirectory: options.rootDirectory, artifactStorageRoot: options.rootDirectory,
      comfyUiOutputRoot: join(selected.installRoot, "output"), organizationScopedStorage: true, hostIncarnationId: host, review, originals,
      now: time, authorize: (owner, target) => authorize(owner, target.scope, "import")});
    const args: Parameters<typeof createStructuredHeadlessPlanReviewRepository> = [documents, (owner, target) => authorize(owner, target.scope, "select"), time];
    args[26] = imageGenerationReview; args[27] = imageImportReview;
    const plans = createStructuredHeadlessPlanReviewRepository(...args);
    const tools = composeHeadlessImageToolActions({hostIncarnationId: host, documents, plans, checkpoints, execution, controls, review, importer, originals,
      now: time, authorizeCheckpointRead: (owner, scope) => authorize(owner, scope, "read")});
    return Object.freeze({tools, execution, controls, review, importer, isCurrent: sourceCurrent});
  }
  async function prepare(check: () => boolean) {
    if (setup) return setup;
    setup = (async () => {
      if (!current()) throw failure();
      const original = (await native<ManagedOriginalImageSources>(() => Reflect.apply(captured[1]!, options, []), check)).value;
      if (!current()) throw failure(); return family = buildFamily(original);
    })();
    return setup;
  }
  type Selection = "generation" | "import" | "other" | undefined;
  // The public plan-status reply intentionally omits saved operations. Reuse
  // this same original authorized metadata selection before external native
  // admission; only an explicit other operation permits ordinary delegation.
  function selectStep(input: {fingerprint:string;approvalRevision:number;step:number}, scope:HeadlessOperationScope, check:()=>boolean):unknown {
    return Reflect.apply(captured[3]!,documents,[async (owner:StructuredDocumentStore) => {
      if (!check() || !await authorize(owner,scope,"select")) return;
      const saved = await readStructuredApprovedPlan(owner.forOrganization(scope.organizationId),
        {hostIncarnationId:host,scope,fingerprint:input.fingerprint},input.approvalRevision,input.step);
      if (!saved || time() >= saved.expiresAt || !check()) return;
      const operation = saved.requests[input.step - 1]?.operation;
      if (typeof operation !== "string") return;
      return operation === "models.generate-image" ? "generation" : operation === "models.import-images" ? "import" : "other";
    },() => {if (!check()) throw failure();}]);
  }
  const classify = async (raw:unknown, rawScope:HeadlessOperationScope, check:()=>boolean):Promise<Selection> => {
    try {
      if (!current() || types.isProxy(raw) || typeof check !== "function" || types.isProxy(check)) return;
      const parsed = readHeadlessPlanStepRequest(captureRequest(raw),host,{allowModelImageGeneration:true});
      const scope = Object.freeze(captureOriginalModelData(rawScope,failure)) as HeadlessOperationScope, identity=actor();
      if (!parsed.ok || parsed.request.input.workspaceId !== scope.workspaceId ||
          Object.keys(readStrictPassiveRecord(scope,["organizationId","principalId","registeredClientId","workspaceId"])).length !== 4) return;
      const live = () => {try {
        if (!current()) return false;
        const yes:unknown = check();
        if (yes !== true) observeOriginalModelPromise(yes,()=>undefined,()=>undefined);
        return yes === true && matches(scope) && isDeepStrictEqual(actor(),identity) && isDeepStrictEqual(captureOriginalModelData(rawScope,failure),scope);
      } catch {return false;}};
      if (!live()) return;
      // This is Root-owned metadata IO, not another model invocation. Track
      // its original Promise through shutdown without starting image sources,
      // minting a native owner or inferring a completion witness.
      let pending:unknown;
      try {pending = selectStep(parsed.request.input,scope,live);} catch {unconfirmed = true;throw failure();}
      let supported = false;
      const observed = observeOriginalModelPromise(pending,value => {
        if (!supported || value !== undefined && value !== "generation" && value !== "import" && value !== "other") {
          unconfirmed = true;throw failure();
        }
        return {selected:live() ? value as Selection : undefined};
      },() => ({selected:undefined}));
      supported = !!observed && !Object.getOwnPropertyDescriptor(pending,"then");
      if (observed) {
        originalIO.add(observed);
        void observed.then(()=>originalIO.delete(observed),()=>originalIO.delete(observed));
      }
      if (!supported || !observed) {unconfirmed = true;return;}
      return (await observed as {selected:Selection}).selected;
    } catch {return;}
  };
  // Publication rechecks only decision/source/policy metadata. Like classify,
  // it needs no new model invocation and supplies no execution or native proof.
  // The Root connection retains and correlates the actual producer reply.
  const publishStep = async (raw:unknown, rawScope:HeadlessOperationScope,
    operation:"models.generate-image"|"models.import-images", check:()=>boolean, publish:()=>boolean):Promise<boolean> => {
    let entered=false;
    try {
      if (!current() || !family || typeof check!=="function" || types.isProxy(check) ||
          typeof publish!=="function" || types.isProxy(publish) ||
          operation!=="models.generate-image" && operation!=="models.import-images") return false;
      const parsed=readHeadlessPlanStepRequest(captureRequest(raw),host,{allowModelImageGeneration:true});
      const scope=Object.freeze(captureOriginalModelData(rawScope,failure)) as HeadlessOperationScope,identity=actor();
      if (!parsed.ok || parsed.request.input.workspaceId!==scope.workspaceId ||
          Object.keys(readStrictPassiveRecord(scope,["organizationId","principalId","registeredClientId","workspaceId"])).length!==4 ||
          operation==="models.import-images" && parsed.request.transient!==undefined) return false;
      const live=()=>{try {
        if (!current() || family?.isCurrent()!==true) return false;
        const yes:unknown=check();if(yes!==true)observeOriginalModelPromise(yes,()=>undefined,()=>undefined);
        return yes===true && matches(scope) && isDeepStrictEqual(actor(),identity) &&
          isDeepStrictEqual(captureOriginalModelData(rawScope,failure),scope) && current() && family?.isCurrent()===true;
      }catch{return false;}};
      if (!live()) return false;
      const {fingerprint,approvalRevision,step}=parsed.request.input;
      let checked=false,validated=false,invoked=false,sent=false,deadline:number|undefined;
      entered=true;
      const pending:unknown=Reflect.apply(captured[5]!,documents,[async (owner:StructuredDocumentStore)=>{
        if(checked){unconfirmed=true;return false;}checked=true;
        try {
          if (!live() || types.isProxy(owner) || owner.organizationId!==undefined || owner.runInOwnedTransaction!==undefined ||
              !await authorize(owner,scope,operation==="models.import-images"?"import":"plan") || !live()) return false;
          const saved=await readStructuredApprovedPlan(owner.forOrganization(scope.organizationId),
            {hostIncarnationId:host,scope,fingerprint},approvalRevision,step);
          const request=saved?.requests[step-1];
          if (!saved || time()>=saved.expiresAt || request?.operation!==operation || !live()) return false;
          deadline=saved.expiresAt;
          const ready=request.operation==="models.generate-image" ? await generationMetadata(owner,request,scope,live) :
            request.operation==="models.import-images" && await importMetadata(owner,request,scope);
          return validated=!!ready && live();
        }catch{return false;}
      },()=>{
        if(invoked){unconfirmed=true;return false;}invoked=true;
        // The clock can itself call host code. Check it before the last fresh
        // source/authority fence, and recheck expiry after all async metadata.
        if(!validated || deadline===undefined || time()>=deadline || !live())return false;
        const yes:unknown=publish();
        if(typeof yes!=="boolean"){
          unconfirmed=true;
          // An unsupported async send may still be active after refusal. Join
          // its actual Promise without reading a caller's then hook. Unknown
          // acknowledgement remains sticky even after original settlement.
          const joined=observeOriginalModelPromise(yes,()=>undefined,()=>undefined);
          if(joined){originalIO.add(joined);void joined.then(()=>originalIO.delete(joined),()=>originalIO.delete(joined));}
          return false;
        }
        return sent=yes;
      }]);
      let supported=false;
      const observed=observeOriginalModelPromise(pending,value=>{
        if(!supported || typeof value!=="boolean"){unconfirmed=true;throw failure();}return {value};
      },()=>{unconfirmed=true;return {value:false};});
      supported=!!observed&&!Object.getOwnPropertyDescriptor(pending,"then");
      if(observed){originalIO.add(observed);void observed.then(()=>originalIO.delete(observed),()=>originalIO.delete(observed));}
      if(!supported || !observed){unconfirmed=true;return false;}
      // The guarded send can end its HTTP request before DB release finishes.
      // A known successful publication is historical, not a new live grant.
      return (await observed as {value:boolean}).value && sent && !unconfirmed;
    }catch{if(entered)unconfirmed=true;return false;}
  };
  const runOriginal = composeOriginalHeadlessImageActionLifetime(originals.retainOriginalInvocation, async (raw: unknown, rawScope: HeadlessOperationScope, check: () => boolean) => {
    try {
      if (!current() || types.isProxy(check) || typeof check !== "function") return forbidden;
      raw = captureRequest(raw);
      const scope = Object.freeze(captureOriginalModelData(rawScope, failure)) as HeadlessOperationScope, identity=actor();
      const isCurrent = () => {try {
        if (!current()) return false;
        const value: unknown = check(); if (value !== true) observeOriginalModelPromise(value, () => undefined, () => undefined);
        const same = matches(scope) && isDeepStrictEqual(actor(),identity) && isDeepStrictEqual(captureOriginalModelData(rawScope, failure), scope);
        structure(); return value === true && same && !closed;
      } catch {return false;}};
      if (!isCurrent()) return forbidden;
      if (types.isProxy(raw)) return forbidden;
      const envelope = readStrictPassiveRecord(raw, ["version", "operation", "input", "transient"]);
      if (envelope.operation === "plan.run-step") {
        const parsed = readHeadlessPlanStepRequest(raw, host, {allowModelImageGeneration: true});
        if (!parsed.ok || parsed.request.input.workspaceId !== scope.workspaceId) return forbidden;
        const selected = (await native<Selection>(() => selectStep(parsed.request.input,scope,isCurrent),isCurrent)).value;
        if (!isCurrent() || selected !== "generation" && selected !== "import" && selected !== "other") return forbidden;
        if (selected === "other") return undefined;
        if (selected === "import" && !family) return unavailable;
      } else {
        if (typeof envelope.operation !== "string" || !["models.preview-image-inputs", "models.image-plan", "models.image-task", "models.review-images", "models.cancel-image"].includes(envelope.operation)) return undefined;
        const parsed = envelope.operation === "models.image-plan" ? readHeadlessImageReadRequest(raw, host) : readHeadlessImageActionRequest(raw, host);
        if (!parsed.ok || parsed.request.input.workspaceId !== scope.workspaceId) return forbidden;
        if(parsed.request.operation==="models.preview-image-inputs")return await previewCheckpoint(parsed.request,scope,isCurrent);
        if (!family) return unavailable;
        const allowed = (await native<boolean>(() => documents.runInOwnedTransaction!(owner => authorize(owner, scope, "read"), () => {if (!isCurrent()) throw failure();}), isCurrent)).value;
        if (allowed !== true || !isCurrent()) return forbidden;
      }
      const ready = await prepare(isCurrent);
      if (!isCurrent()) return forbidden;
      return await ready.tools.run(raw, scope, isCurrent);
    } catch {return unavailable;}
  });
  return Object.freeze({imageGenerationReview, imageImportReview,
    publishStep(raw:unknown,scope:HeadlessOperationScope,operation:"models.generate-image"|"models.import-images",check:()=>boolean,publish:()=>boolean) {
      if(closed || unconfirmed || operations.size>=1024)return Promise.resolve(false);
      const pending=publishStep(raw,scope,operation,check,publish);operations.add(pending);
      void pending.then(()=>operations.delete(pending),()=>operations.delete(pending));return pending;
    },
    classify(raw:unknown,scope:HeadlessOperationScope,check:()=>boolean) {
      if (closed || unconfirmed || operations.size >= 1024) return Promise.resolve(undefined);
      const pending = classify(raw,scope,check);operations.add(pending);
      void pending.then(()=>operations.delete(pending),()=>operations.delete(pending));return pending;
    },
    run(raw: unknown, scope: HeadlessOperationScope, check: () => boolean) {
      if (closed || unconfirmed || operations.size >= 1024) return Promise.resolve(unavailable);
      const pending = runOriginal(raw, scope, check); operations.add(pending);
      void pending.then(() => operations.delete(pending), () => operations.delete(pending)); return pending;
    },
    closeAdmission() {
      closed = true;
      family?.tools.closeAdmission(); family?.execution.closeAdmission(); family?.controls.closeAdmission(); family?.review.closeAdmission(); family?.importer.closeAdmission();
    },
    async waitForOperations() {
      await Promise.allSettled([...operations]);
      if (setup) await Promise.allSettled([setup]);
      await Promise.allSettled([...originalIO]);
      if (family) await Promise.all([family.tools.waitForOperations(), family.execution.waitForStarts(), family.controls.waitForOperations(), family.review.waitForOperations(), family.importer.waitForOperations()]);
      if (unconfirmed||metadataInspectionBusy||metadataInspection&&!metadataInspection.isInspectionSettled()) throw failure();
    },
  });
}
