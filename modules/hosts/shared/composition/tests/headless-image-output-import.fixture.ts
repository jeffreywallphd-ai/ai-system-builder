import assert from "node:assert/strict";
import type {TestContext} from "node:test";
import {createHash, randomUUID} from "node:crypto";
import {mkdir, mkdtemp, realpath, lstat, rm, writeFile, readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {dirname, join} from "node:path";
import {crc32, deflateSync} from "node:zlib";
import {isDeepStrictEqual} from "node:util";
import {parseHeadlessBuildPlanProposal, type HeadlessModelImageImportPlanRequest} from "../../../../contracts/headless";
import type {HeadlessAutomationInvocation} from "../../../../application/ports/headless-automation";
import {HeadlessBuildPlanReviewUseCase} from "../../../../application/use-cases/system-builder/headless-build-plan-review.use-case";
import {createStructuredHeadlessPlanReviewRepository} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import type {StructuredDocumentStore, DocumentMutationPolicyReader} from "../../../../adapters/persistence/shared";
import {createOriginalGeneratedImageOutputReader} from "../../../../adapters/storage/filesystem/artifact-store/createOriginalGeneratedImageOutputReader";
import {createLocalImageAssetRegistryAdapter} from "../../../../adapters/persistence/image/createLocalImageAssetRegistryAdapter";
import {imageExecutionFixture, imageApplicationFixture} from "./headless-image-generation-execution.fixture";
import {composeApprovedImageGenerationExecution} from "../headlessImageGenerationExecution";
import {composeApprovedImageOutputReview} from "../headlessImageGenerationOutputReview";
import {composeApprovedImageOutputImport} from "../headlessImageOutputImport";

export function generatedPng(fill = 0) {
  const chunk = (name: string, bytes: Buffer) => {const head = Buffer.alloc(8), sum = Buffer.alloc(4); head.writeUInt32BE(bytes.length); head.write(name, 4);
    sum.writeUInt32BE(crc32(bytes, crc32(head.subarray(4)))); return Buffer.concat([head, bytes, sum]);};
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", Buffer.from("00000040000000400802000000", "hex")),
    chunk("IDAT", deflateSync(Buffer.alloc(193 * 64, fill))), chunk("IEND", Buffer.alloc(0))]);
}

/** Actual original Core/SQLite, app, approval, review, local PNG publisher and
 * persistence owners. Managed native HTTP/installation/checkpoint inputs are
 * controlled; this fixture never qualifies a real engine or model. */
export async function imageImportFixture(t: TestContext, storage: "Core" | "SQLite" = "Core", count = 1, split = false) {
  const f = await imageExecutionFixture(t, storage), retained: HeadlessAutomationInvocation<unknown>[] = [];
  const boundary = await realpath(tmpdir()), directory = await realpath(await mkdtemp(join(boundary, "exact-image-import-"))), identity = await lstat(directory, {bigint: true});
  const output = join(directory, "output"), artifacts = join(directory, "artifacts"); await mkdir(output); await mkdir(artifacts);
  const bytes = [generatedPng(), generatedPng(1)];
  for (let index = 0; index < count; index++) await writeFile(join(output, `synthetic-${index}.png`), bytes[index]!);
  const cleanup = async () => {const current = await lstat(directory, {bigint: true});
    assert.equal(dirname(directory), boundary); assert.equal(await realpath(directory), directory);
    assert.ok(current.isDirectory() && !current.isSymbolicLink()); assert.equal(current.dev, identity.dev); assert.equal(current.ino, identity.ino);
    await rm(directory, {recursive: true});
  };
  if (count !== 1) {
    const request = {...f.effect.request, input: {...f.effect.request.input, idempotencyKey: randomUUID(), settings: {...f.effect.request.input.settings, numImages: count}}};
    const {hostIncarnationId: _host, workspaceId: _workspace, ...input} = request.input;
    const proposal = {hostIncarnationId: f.effect.target.hostIncarnationId, workspaceId: f.effect.target.scope.workspaceId, steps: [{operation: request.operation, ...input}]};
    const parsed = parseHeadlessBuildPlanProposal(proposal, f.effect.target.hostIncarnationId, {allowLocalFileSave: false, allowModelImageGeneration: true}); assert.ok(parsed.ok);
    f.effect = {...f.effect, request, target: {...f.effect.target, fingerprint: createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex")}};
    const args: Parameters<typeof createStructuredHeadlessPlanReviewRepository> = [f.documents, async () => true, () => f.state.time];
    args[26] = {allowNew: true, allowStored: true, async validate() {return true;}};
    const repository = createStructuredHeadlessPlanReviewRepository(...args);
    assert.ok((await repository.propose({target: f.effect.target, proposal, isCurrent: () => true})).ok);
    assert.ok((await new HeadlessBuildPlanReviewUseCase(repository, () => f.state.time).decide({fingerprint: f.effect.target.fingerprint, expectedRevision: 1,
      decision: {kind: "approve", mode: "whole-plan"}}, f.effect.target.hostIncarnationId, f.effect.target.scope,
      {organizationId: f.effect.target.scope.organizationId, principalId: f.effect.target.scope.principalId, channel: "authenticated-chat", isCurrent: () => true, canDecide: async () => true})).ok);
  }
  const app = imageApplicationFixture(f, createOriginalGeneratedImageOutputReader({comfyUiOutputRoot: output}));
  const originalHistory = app.client.getHistory;
  app.client.getHistory = async () => {
    const result = await originalHistory();
    if (f.state.current && app.native.terminal) return {"synthetic.prompt": {outputs: {image: {images: Array.from({length: count}, (_, index) => ({filename: `synthetic-${index}.png`}))}}}};
    return result;
  };
  const state = {allowed: true, retains: true, onPolicy: async (_owner: DocumentMutationPolicyReader) => {}, policies: 0};
  const originals = {retainOriginalInvocation(invocation: HeadlessAutomationInvocation<unknown>) {
    if (!state.retains) return false; retained.push(invocation); return true;
  }};
  const execution = composeApprovedImageGenerationExecution({documents: f.documents, rootDirectory: directory, now: () => f.state.time, originals,
    async authorize(_owner, target) {return f.state.allowed && isDeepStrictEqual(target.scope, f.effect.target.scope);},
    async prepare(_owner, request) {return request;}, async getRuntime() {return {generation: app.generation, admission: app.admission};}});
  const started = await execution.runApproved({target: f.effect.target, approvalRevision: f.effect.approvalRevision, step: 1}, {prompt: f.prompt}, () => f.state.current);
  assert.equal(started.kind, "started"); if (started.kind !== "started") throw Error("fixture failed to start"); app.native.terminal = true;
  const review = composeApprovedImageOutputReview({documents: f.documents, hostIncarnationId: f.effect.target.hostIncarnationId, readRetainedTask: execution.readRetainedTask,
    generation: app.generation, originals, async authorize(_owner, scope) {return state.allowed && isDeepStrictEqual(scope, f.effect.target.scope);}});
  const reviewed = await review.run({hostIncarnationId: f.effect.target.hostIncarnationId, workspaceId: f.effect.target.scope.workspaceId, taskId: started.taskId}, f.effect.target.scope, () => f.state.current);
  assert.equal(reviewed.kind, "reviewed"); if (reviewed.kind !== "reviewed") throw Error("fixture failed to review");
  const step = {operation: "models.import-images" as const, idempotencyKey: randomUUID(), name: "Synthetic images", taskId: reviewed.taskId,
    reviewDigest: reviewed.reviewDigest, images: reviewed.images};
  const steps = split ? reviewed.images.map(image => ({...step, idempotencyKey: randomUUID(), images: [image]})) : [step];
  const proposal = {hostIncarnationId: f.effect.target.hostIncarnationId, workspaceId: f.effect.target.scope.workspaceId, steps};
  const parsed = parseHeadlessBuildPlanProposal(proposal, f.effect.target.hostIncarnationId, {allowLocalFileSave: false, allowModelImageImport: true}); assert.ok(parsed.ok);
  const target = {...f.effect.target, fingerprint: createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex")};
  const args: Parameters<typeof createStructuredHeadlessPlanReviewRepository> = [f.documents, async () => state.allowed, () => f.state.time];
  args[27] = {allowNew: true, allowStored: true, async validate() {return true;}};
  const repository = createStructuredHeadlessPlanReviewRepository(...args), decisions = new HeadlessBuildPlanReviewUseCase(repository, () => f.state.time);
  assert.ok((await repository.propose({target, proposal, isCurrent: () => f.state.current})).ok);
  const decide = (decision: {kind: "approve"; mode: "whole-plan"} | {kind: "revoke"}, expectedRevision: number) => decisions.decide({fingerprint: target.fingerprint,
    expectedRevision, decision}, target.hostIncarnationId, target.scope, {organizationId: target.scope.organizationId, principalId: target.scope.principalId,
    channel: "app-popup", isCurrent: () => f.state.current, canDecide: async () => state.allowed});
  assert.ok((await decide({kind: "approve", mode: "whole-plan"}, 1)).ok);
  const options = {documents: f.documents, rootDirectory: directory, artifactStorageRoot: artifacts, comfyUiOutputRoot: output, organizationScopedStorage: false,
    hostIncarnationId: target.hostIncarnationId, review, originals, now: () => f.state.time,
    async authorize(owner: DocumentMutationPolicyReader, actual: typeof target, _request?: HeadlessModelImageImportPlanRequest) {
      assert.equal(owner.organizationId, undefined); state.policies++; await state.onPolicy(owner);
      return state.allowed && f.state.allowed && isDeepStrictEqual(actual.scope, target.scope) && actual.hostIncarnationId === target.hostIncarnationId;
    }};
  const importer = composeApprovedImageOutputImport(options), query = {target, approvalRevision: 2, step: 1};
  t.after(async () => {await importer.waitForOperations(); await review.waitForOperations(); await execution.waitForStarts();
    for (const invocation of retained) assert.equal(await invocation.isSettled(), true, "all original local IO must settle before owned fixture cleanup"); await cleanup();});
  const registry = createLocalImageAssetRegistryAdapter({documents: f.scoped, rootDirectory: directory, filePath: join(directory, ".catalog/image-assets.json")});
  return {f, app, state, options, importer, query, reviewed, review, started, retained, directory, output, artifacts, bytes, registry, decide, repository,
    run: () => importer.runApproved(query, () => f.state.current),
    async assertOriginals() {for (let index = 0; index < count; index++) assert.deepEqual(await readFile(join(output, `synthetic-${index}.png`)), bytes[index]);},
    async records(owner: StructuredDocumentStore = f.scoped) {return {
      catalog: (await owner.readDocument<unknown[]>(".catalog", "artifact-catalog.ndjson"))?.value ?? [],
      bindings: (await owner.readDocument<unknown[]>(".catalog", "artifact-storage-bindings.ndjson"))?.value ?? [],
      assets: (await owner.readDocument<{assets: Record<string, ImageAssetLike>}>(".catalog", "image-assets.json"))?.value.assets ?? {}};}};
}
type ImageAssetLike = {assetId: string; artifactId: string; metadata: Record<string, unknown>};

/** Instruments the actual platform-owned transaction and bound production
 * methods. Hooks observe only synthetic fixture namespaces and run within the
 * existing commit/rollback protocol; they are not replacement persistence. */
export function instrumentImageImportStore(documents: StructuredDocumentStore, hooks: {
  write?: (namespace: string, key: string) => void | Promise<void>;
  beforeCommit?: (writes: readonly string[]) => void;
  afterCommit?: (writes: readonly string[]) => void | Promise<void>;
}) {
  const owned = documents.runInOwnedTransaction!.bind(documents);
  return {...documents, async runInOwnedTransaction<T>(visit: (owner: StructuredDocumentStore) => Promise<T>, beforeCommit: () => void) {
    let committed: string[] = [];
    const result = await owned(async owner => {
      const writes: string[] = []; committed = writes;
      const wrap = (store: StructuredDocumentStore): StructuredDocumentStore => {
        const write = store.writeDocument.bind(store), partition = store.forOrganization.bind(store);
        return {...store, forOrganization: organization => wrap(partition(organization)), async writeDocument(namespace, key, value, options) {
          const result = await write(namespace, key, value, options); writes.push(`${namespace}/${key}`); await hooks.write?.(namespace, key); return result;
        }};
      };
      return visit(wrap(owner));
    }, () => {hooks.beforeCommit?.(committed); beforeCommit();});
    await hooks.afterCommit?.(committed); return result;
  }} satisfies StructuredDocumentStore;
}
