import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import type {TestContext} from "node:test";
import {lstat, mkdtemp, realpath, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {dirname, join} from "node:path";
import {createInMemoryStructuredDocumentStore, type StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {openLocalSqliteDatabase, resolveLocalSqliteDatabasePolicy} from "../../../../adapters/persistence/sqlite";
import {createStructuredHeadlessImageTaskStore, type HeadlessImageTaskEffect} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessImageTaskStore";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_CONTRACT_VERSION, readHeadlessModelImageApprovalRequest, parseHeadlessBuildPlanProposal, type HeadlessModelImageApprovalRequest} from "../../../../contracts/headless";
import {createStructuredHeadlessPlanReviewRepository} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import {HeadlessBuildPlanReviewUseCase} from "../../../../application/use-cases/system-builder/headless-build-plan-review.use-case";
import {GenerateImageUseCase} from "../../../../application/use-cases/image-generation/generate-image.use-case";
import {ImageGenerationTaskAuthorityService} from "../../../../application/services/image/image-generation-task-authority.service";
import type {ApprovedImageGenerationAdmission} from "../../../../application/ports/image/approved-image-generation.port";
import type {GeneratedImageOutputInspectionPort} from "../../../../application/ports/image/approved-generated-image-output-read.port";
import {createComfyUiImageGenerationRuntimeAdapter} from "../../../../adapters/runtime/comfyui/createComfyUiImageGenerationRuntimeAdapter";

/** Real platform transaction variants and synthetic metadata only. No image
 * runtime, checkpoint byte inspection, model loading or host is qualified. */
export async function imageExecutionFixture(t: TestContext, storage: "Core" | "SQLite") {
  let database: Awaited<ReturnType<typeof openLocalSqliteDatabase>> | undefined;
  if (storage === "SQLite") {
    const boundary = await realpath(tmpdir()), directory = await realpath(await mkdtemp(join(boundary, "approved-image-task-")));
    const identity = await lstat(directory, {bigint: true});
    database = await openLocalSqliteDatabase({policy: resolveLocalSqliteDatabasePolicy({dataRootDirectory: directory})});
    t.after(async () => {await database?.close(); const current = await lstat(directory, {bigint: true});
      assert.equal(dirname(directory), boundary); assert.equal(await realpath(directory), directory);
      assert.ok(current.isDirectory() && !current.isSymbolicLink()); assert.equal(current.dev, identity.dev); assert.equal(current.ino, identity.ino);
      await rm(directory, {recursive: true});});
  }
  const documents = database?.documents ?? createInMemoryStructuredDocumentStore();
  const organizationId = createOrganizationId("organization.image-task"), workspaceId = createWorkspaceId("workspace.image-task");
  const host = "9b94fcd9-b4b8-4984-b51e-eb8a8570947e" as never;
  const prompt = "Synthetic image request";
  const parsed = readHeadlessModelImageApprovalRequest({version: HEADLESS_CONTRACT_VERSION, operation: "models.generate-image", input: {
    hostIncarnationId: host, workspaceId, idempotencyKey: randomUUID(), name: "Synthetic image task",
    model: {modelRecordId: "model.image-task", updatedAt: "2026-12-14T00:00:00.000Z"}, promptDigest: "sha256:" + createHash("sha256").update(prompt).digest("hex"),
    settings: {width: 64, height: 64, steps: 1, cfg: 1, seed: 0, numImages: 1},
    checkpointReference: {workspaceId, modelRecordId: "model.image-task", updatedAt: "2026-12-14T00:00:00.000Z",
      fileName: "synthetic.safetensors", byteLength: 1000, sha256: "b".repeat(64)}}}, host);
  assert.ok(parsed.ok);
  const {hostIncarnationId: _host, workspaceId: _workspace, ...step} = parsed.request.input;
  const proposal = {hostIncarnationId: host, workspaceId, steps: [{operation: "models.generate-image", ...step}]};
  const plan = parseHeadlessBuildPlanProposal(proposal, host, {allowLocalFileSave: false, allowModelImageGeneration: true}); assert.ok(plan.ok);
  const effect: HeadlessImageTaskEffect = {target: {hostIncarnationId: host, fingerprint: createHash("sha256").update(JSON.stringify(plan.preview)).digest("hex"),
    scope: {organizationId, workspaceId, principalId: "principal.image-task", registeredClientId: randomUUID()}},
    approvalRevision: 2, step: 1, request: parsed.request};
  const state = {current: true, allowed: true, source: true, time: 1000, policies: 0, prepares: 0,
    onPolicy: (() => {}) as (owner: StructuredDocumentStore) => void | Promise<void>,
    transform: ((value: HeadlessModelImageApprovalRequest) => value) as (value: HeadlessModelImageApprovalRequest) => unknown};
  const options = {documents, async authorize(owner: StructuredDocumentStore, actual: HeadlessImageTaskEffect) {
    assert.equal(this, options); assert.equal(owner.organizationId, undefined); assert.equal(owner.runInOwnedTransaction, undefined);
    assert.equal(actual.target.scope.organizationId, organizationId); state.policies++; await state.onPolicy(owner); return state.allowed;
  }, async prepare(owner: StructuredDocumentStore, actual: HeadlessImageTaskEffect) {
    assert.equal(this, options); assert.equal(owner.organizationId, undefined); assert.equal(owner.runInOwnedTransaction, undefined);
    state.prepares++; if (!state.source) return;
    return state.transform(actual.request) as HeadlessModelImageApprovalRequest;
  }, now() {assert.equal(this, options); return state.time;}};
  const store = createStructuredHeadlessImageTaskStore(options), scoped = documents.forOrganization(organizationId);
  const reviewArgs: Parameters<typeof createStructuredHeadlessPlanReviewRepository> = [documents, async () => state.allowed, () => state.time];
  reviewArgs[26] = {allowNew: true, allowStored: true, async validate() {return state.source;}};
  const reviews = createStructuredHeadlessPlanReviewRepository(...reviewArgs);
  assert.ok((await reviews.propose({target: effect.target, proposal, isCurrent: () => state.current})).ok);
  const review = new HeadlessBuildPlanReviewUseCase(reviews, () => state.time);
  assert.ok((await review.decide({fingerprint: effect.target.fingerprint,
    expectedRevision: 1, decision: {kind: "approve", mode: "whole-plan"}}, host, effect.target.scope,
    {organizationId, principalId: effect.target.scope.principalId, channel: "authenticated-chat", isCurrent: () => state.current, canDecide: async () => state.allowed})).ok);
  return {documents, scoped, options, state, effect, store, prompt, review, begin: (actual: unknown = effect) => store.begin(actual, () => state.current)};
}

/** Original application, task authority and Comfy task adapter. Only managed
 * installation/health, native HTTP and checkpoint byte IO are controlled here;
 * those physical boundaries keep their separate qualification. */
export function imageApplicationFixture(f: Awaited<ReturnType<typeof imageExecutionFixture>>, generatedImageOutputInspection?: GeneratedImageOutputInspectionPort) {
  const native = {installedStarts: 0, ordinaryStarts: 0, submissions: 0, terminal: false, historyReads: 0,
    cancellations: 0, cancelConfirmed: true, onCancel: async () => {},
    onHistory: async () => {}, beforeResolve: async () => {}, inputs: [] as unknown[]};
  const supervisor = {async start() {native.ordinaryStarts++; throw Error("Ordinary startup is forbidden");},
    async startWithoutInstalling(admission: {assertCurrent(): void; assertAllowed(): Promise<void>}) {
      await admission.assertAllowed(); admission.assertCurrent(); native.installedStarts++;
    }};
  const client = {async submitPrompt(input?: unknown) {native.submissions++; native.inputs.push(input); return {prompt_id: "synthetic.prompt", number: 1};},
    async getQueue() {return {queue_running: native.terminal ? [] : [[0, "synthetic.prompt"]], queue_pending: []};},
    async getHistory() {native.historyReads++; await native.onHistory(); return native.terminal
      ? {"synthetic.prompt": {outputs: {image: {images: [{filename: "synthetic.png"}]}}}} : {};},
    async cancelPrompt() {native.cancellations++; await native.onCancel(); if (native.cancelConfirmed) native.terminal = true; return {cancelled: native.cancelConfirmed};}};
  const runtime = createComfyUiImageGenerationRuntimeAdapter({supervisor, client, mapperOptions: {defaultCheckpoint: "synthetic.safetensors"}, maximumActiveTasks: 1});
  const context = f.effect.target.scope, at = "2026-12-14T00:00:00.000Z";
  const authority = new ImageGenerationTaskAuthorityService({workspaceRepository: {async readWorkspace(workspaceId) {
    return {workspaceId, organizationId: context.organizationId, displayName: "Synthetic image workspace", status: "active", createdAt: at, updatedAt: at};
  }}, organizationContextProvider: {getCurrentOrganizationContext: () => ({organizationId: context.organizationId, principalId: context.principalId})},
    workspaceAuthorization: {async authorizeWorkspaceOperation(input) {if (!f.state.allowed || input.workspace.workspaceId !== context.workspaceId) throw Error("Synthetic permission denial");}}});
  const generation = new GenerateImageUseCase({runtimeTaskRegistry: runtime, installedImageTaskPreparation: runtime.installedImageTaskPreparation,
    ...(generatedImageOutputInspection ? {generatedImageOutputInspection} : {}),
    taskAuthority: authority, createRequestId: () => randomUUID(), runtimeCapabilityGuard: {async requireCapabilityReady() {throw Error("Ordinary activation is forbidden");}}});
  const admission: {-readonly [K in keyof ApprovedImageGenerationAdmission]: ApprovedImageGenerationAdmission[K]} = {
    isCurrent: () => f.state.current,
    authorize: async () => f.state.current && f.state.allowed,
    async resolveCheckpoint(request, control) {
      await control.authorize(); control.assertCurrent(); await native.beforeResolve();
      assert.equal(request.workspaceId, context.workspaceId); assert.equal(request.selectedModel, f.effect.request.input.model.modelRecordId);
      await control.authorize(); control.assertCurrent(); return {checkpoint: "synthetic.safetensors"};
    }};
  return {native, runtime, generation, admission, authority, client};
}
