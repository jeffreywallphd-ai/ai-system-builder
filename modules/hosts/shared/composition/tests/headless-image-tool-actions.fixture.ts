import assert from "node:assert/strict";
import type {TestContext} from "node:test";
import {createHash, randomUUID} from "node:crypto";
import {mkdir, mkdtemp, realpath, lstat, rm, writeFile, readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {dirname, join} from "node:path";
import {isDeepStrictEqual} from "node:util";
import {HEADLESS_CONTRACT_VERSION, parseHeadlessBuildPlanProposal, type HeadlessModelImageApprovalRequest} from "../../../../contracts/headless";
import type {ModelInventoryRecord} from "../../../../contracts/model";
import type {HeadlessAutomationInvocation, DurableAutomationAdmissionPort} from "../../../../application/ports/headless-automation";
import type {HeadlessToolCallOutcome, HeadlessToolBrokerPort} from "../../../../application/ports/headless-tools";
import {HeadlessBuildPlanReviewUseCase} from "../../../../application/use-cases/system-builder/headless-build-plan-review.use-case";
import {createStructuredHeadlessPlanReviewRepository} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import {createOriginalGeneratedImageOutputReader} from "../../../../adapters/storage/filesystem/artifact-store/createOriginalGeneratedImageOutputReader";
import {createImageCheckpointInspectionAdapter} from "../../../../adapters/model/local/createApprovedImageCheckpointResolverAdapter";
import {createHeadlessToolBroker} from "../../../../adapters/transport/headless-mcp/createHeadlessToolBroker";
import type {HeadlessCatalogForward} from "../../../../adapters/transport/headless-mcp/headlessCatalogForwarding";
import {imageExecutionFixture, imageApplicationFixture} from "./headless-image-generation-execution.fixture";
import {generatedPng} from "./headless-image-output-import.fixture";
import {composeApprovedImageGenerationExecution} from "../headlessImageGenerationExecution";
import {composeApprovedImageTaskControls} from "../headlessImageGenerationTaskControls";
import {composeApprovedImageOutputReview} from "../headlessImageGenerationOutputReview";
import {composeApprovedImageOutputImport} from "../headlessImageOutputImport";
import {composeHeadlessImageToolActions} from "../headlessImageToolActions";
import {composeOriginalModelInvocationScope, type OriginalModelInvocationScope} from "../originalModelInvocationScope";
import type {RootHeadlessToolEntry} from "../rootHeadlessToolEntry";

export type ImageToolFixtureAssembly = (input: {
  documents: Parameters<typeof composeApprovedImageGenerationExecution>[0]["documents"];
  host: HeadlessModelImageApprovalRequest["input"]["hostIncarnationId"];
  scope: Parameters<ReturnType<typeof composeHeadlessImageToolActions>["run"]>[1];
  forward: HeadlessCatalogForward;
}) => {broker: HeadlessToolBrokerPort; invocationScope: OriginalModelInvocationScope;
  rootEntry: RootHeadlessToolEntry; admission: DurableAutomationAdmissionPort};

/** Original broker/scope/Core-or-SQLite/application/checkpoint reader/PNG IO and
 * artifact-first persistence. Installation, native HTTP and generation's
 * checkpoint admission remain controlled; no real model/host is qualified. */
export async function imageToolFixture(t: TestContext, storage: "Core" | "SQLite" = "Core", privatePrompt?: string, assemble?: ImageToolFixtureAssembly) {
  const f = await imageExecutionFixture(t, storage);
  if (privatePrompt !== undefined) f.prompt = privatePrompt;
  const boundary = await realpath(tmpdir()), directory = await realpath(await mkdtemp(join(boundary, "shared-image-tools-"))), identity = await lstat(directory, {bigint: true});
  // Constructors below are inert. Install cleanup before the trusted assembly
  // seam can fail; once tasks exist, their original settlement is mandatory.
  let settle = async () => {};
  t.after(async () => {
    await settle();
    const current = await lstat(directory, {bigint: true}); assert.equal(dirname(directory), boundary); assert.equal(await realpath(directory), directory);
    assert.ok(current.isDirectory() && !current.isSymbolicLink()); assert.equal(current.dev, identity.dev); assert.equal(current.ino, identity.ino); await rm(directory, {recursive: true});
  });
  const source = join(directory, "source"), output = join(directory, "output"), artifacts = join(directory, "artifacts");
  for (const folder of [source, output, artifacts]) await mkdir(folder);
  const header = Buffer.from(JSON.stringify({weight: {dtype: "F32", shape: [1], data_offsets: [0, 4]}})), prefix = Buffer.alloc(8);
  prefix.writeBigUInt64LE(BigInt(header.length)); const checkpoint = Buffer.concat([prefix, header, Buffer.alloc(4, 7)]);
  const png = generatedPng(); await writeFile(join(source, "synthetic.safetensors"), checkpoint); await writeFile(join(output, "synthetic.png"), png);
  const checkpointReference = {...f.effect.request.input.checkpointReference, byteLength: checkpoint.length, sha256: createHash("sha256").update(checkpoint).digest("hex")};
  const request: HeadlessModelImageApprovalRequest = {...f.effect.request, input: {...f.effect.request.input, checkpointReference,
    promptDigest: "sha256:" + createHash("sha256").update(f.prompt).digest("hex")}};
  const {hostIncarnationId: _host, workspaceId: _workspace, ...fields} = request.input;
  const proposal = {hostIncarnationId: f.effect.target.hostIncarnationId, workspaceId: f.effect.target.scope.workspaceId, steps: [{operation: request.operation, ...fields}]};
  const parsed = parseHeadlessBuildPlanProposal(proposal, proposal.hostIncarnationId, {allowLocalFileSave: false, allowModelImageGeneration: true}); assert.ok(parsed.ok);
  f.effect = {...f.effect, request, target: {...f.effect.target, fingerprint: createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex")}};
  const scope = f.effect.target.scope, host = f.effect.target.hostIncarnationId;
  const state = {retains: true, checkpointReads: 0, onModel: async () => {}, onPolicy: async () => {}};
  const model: ModelInventoryRecord = {workspaceId: scope.workspaceId, modelRecordId: request.input.model.modelRecordId,
    createdAt: request.input.model.updatedAt, updatedAt: request.input.model.updatedAt, displayName: "Synthetic checkpoint", localPath: source,
    source: "local", lifecycleStatus: "downloaded", artifactForm: "checkpoint", provider: "huggingface", serializationFormat: "safetensors", taskTags: ["text-to-image"]};
  const models = {async readRecordedModel(workspace: unknown, id: unknown) {state.checkpointReads++; await state.onModel();
    assert.equal(workspace, scope.workspaceId); assert.equal(id, model.modelRecordId); return model;}};
  const checkpoints = createImageCheckpointInspectionAdapter({models, maximumCheckpointBytes: 1024 * 1024});
  const args: Parameters<typeof createStructuredHeadlessPlanReviewRepository> = [f.documents, async () => f.state.allowed, () => f.state.time];
  // Source validation is a declared controlled metadata boundary here. The
  // actual provider/Root validators remain their later integration tasks.
  args[26] = {allowNew: true, allowStored: true, async validate() {return f.state.source && f.state.allowed;}};
  args[27] = {allowNew: true, allowStored: true, async validate() {return f.state.source && f.state.allowed;}};
  const plans = createStructuredHeadlessPlanReviewRepository(...args), decisions = new HeadlessBuildPlanReviewUseCase(plans, () => f.state.time);
  assert.ok((await plans.propose({target: f.effect.target, proposal, isCurrent: () => f.state.current})).ok);
  const decide = (fingerprint: string, expectedRevision = 1, mode: "whole-plan" | "each-change" = "whole-plan", channel: "app-popup" | "authenticated-chat" = "app-popup") =>
    decisions.decide({fingerprint, expectedRevision, decision: mode === "whole-plan" ? {kind: "approve", mode} : {kind: "approve", mode, step: 1}}, host, scope,
      {organizationId: scope.organizationId, principalId: scope.principalId, channel, isCurrent: () => f.state.current, canDecide: async () => f.state.allowed});
  assert.ok((await decide(f.effect.target.fingerprint)).ok);
  const app = imageApplicationFixture(f, createOriginalGeneratedImageOutputReader({comfyUiOutputRoot: output}));
  let forward!: HeadlessCatalogForward;
  const assembled = assemble?.({documents: f.documents, host, scope, forward: (...args) => forward(...args)});
  const broker = assembled?.broker ?? createHeadlessToolBroker({enablePlanReview: true, enableModelTaskControl: true, enableImageActions: true, forward: (...args) => forward(...args)});
  const invocationScope = assembled?.invocationScope ?? composeOriginalModelInvocationScope(broker), originals: HeadlessAutomationInvocation<unknown>[] = [];
  const capture = {retainOriginalInvocation(original: HeadlessAutomationInvocation<unknown>) {
    if (!state.retains) return false;
    const accepted = invocationScope.retainOriginalInvocation(original); if (accepted) originals.push(original); return accepted;
  }};
  const execution = composeApprovedImageGenerationExecution({documents: f.documents, rootDirectory: directory, originals: capture, now: () => f.state.time,
    async authorize(_owner, target) {return f.state.allowed && isDeepStrictEqual(target.scope, scope);}, async prepare(_owner, selected) {return f.state.source ? selected : undefined;},
    async getRuntime() {return {generation: app.generation, admission: app.admission};}});
  const controls = composeApprovedImageTaskControls({documents: f.documents, hostIncarnationId: host, readRetainedTask: execution.readRetainedTask, originals: capture,
    async authorize(_owner, actual) {return f.state.allowed && isDeepStrictEqual(actual, scope);}});
  const review = composeApprovedImageOutputReview({documents: f.documents, hostIncarnationId: host, readRetainedTask: execution.readRetainedTask,
    generation: app.generation, originals: capture, async authorize(_owner, actual) {return f.state.allowed && isDeepStrictEqual(actual, scope);}});
  const importer = composeApprovedImageOutputImport({documents: f.documents, rootDirectory: directory, artifactStorageRoot: artifacts,
    comfyUiOutputRoot: output, organizationScopedStorage: false, hostIncarnationId: host, review, originals: capture, now: () => f.state.time,
    async authorize(_owner, actual) {return f.state.allowed && isDeepStrictEqual(actual.scope, scope);}});
  const options = {hostIncarnationId: host, documents: f.documents, plans, checkpoints, execution, controls, review, importer, originals: capture,
    now: () => f.state.time, async authorizeCheckpointRead(_owner: unknown, actual: typeof scope) {await state.onPolicy(); return f.state.allowed && isDeepStrictEqual(actual, scope);}};
  const family = composeHeadlessImageToolActions(options);
  const dispatch: HeadlessCatalogForward = async (request, signal) => {
    if (request.operation === "plan.submit" || request.operation === "plan.status") {
      const target = {hostIncarnationId: host, fingerprint: request.target.fingerprint, scope};
      const query = {target, isCurrent: () => f.state.current && !signal?.aborted};
      const result = request.operation === "plan.submit" ? await plans.propose({...query, proposal: {
        hostIncarnationId: host, workspaceId: scope.workspaceId, steps: request.proposal.requests.map(({operation, input}) => {
          const {hostIncarnationId: _host, workspaceId: _workspace, ...fields} = input; return {operation, ...fields};})}}) : await plans.read(query);
      return result.ok ? {ok: true, value: {fingerprint: target.fingerprint, ...result.snapshot.state}} : {ok: false, code: "headless.forbidden"};
    }
    return await family.run(request, scope, () => f.state.current && !signal?.aborted) ?? {ok: false, code: "headless.forbidden"};
  };
  forward = assembled ? dispatch : invocationScope.bindOriginalForward(dispatch);
  const invocations: HeadlessAutomationInvocation<unknown>[] = [];
  const context = () => ({signal: new AbortController().signal, isCurrent: () => f.state.current});
  const call = async (name: string, input: unknown, parent?: ReturnType<typeof invocationScope.tools.prepare>) => {
    const request = {name, argumentsJson: JSON.stringify(input)};
    if (parent) {assert.ok(parent.controlTask); const outcome = await parent.controlTask(request, context()) as HeadlessToolCallOutcome;
      return {outcome, reply: outcome.kind === "reply" ? JSON.parse(outcome.resultJson) : undefined, invocation: parent};}
    const invocation = invocationScope.tools.prepare(request, context()); assert.ok(invocation); invocations.push(invocation);
    const outcome = await invocation.invoke() as HeadlessToolCallOutcome;
    return {outcome, reply: outcome.kind === "reply" ? JSON.parse(outcome.resultJson) : undefined, invocation};
  };
  settle = async () => {
    app.native.terminal = true; await family.waitForOperations(); await execution.waitForStarts(); await controls.waitForOperations(); await review.waitForOperations(); await importer.waitForOperations();
    for (const original of originals) assert.equal(await original.isSettled(), true, "original IO must settle before fixture cleanup");
  };
  const target = {hostIncarnationId: host, workspaceId: scope.workspaceId};
  const startInput = {...target, fingerprint: f.effect.target.fingerprint, approvalRevision: 2, step: 1, imagePrompt: {prompt: f.prompt}};
  return {f, app, state, models, model, checkpoints, plans, decisions, decide, broker, family, options, originals, invocations, invocationScope, assembled,
    target, startInput, call, directory, source, output, artifacts, png, checkpoint, proposal, checkpointReference,
    async assertSource() {assert.deepEqual(await readFile(join(source, "synthetic.safetensors")), checkpoint); assert.deepEqual(await readFile(join(output, "synthetic.png")), png);},
    async imageRecords() {return (await f.scoped.readDocument<{assets: Record<string, unknown>}>(".catalog", "image-assets.json"))?.value.assets ?? {};}};
}
