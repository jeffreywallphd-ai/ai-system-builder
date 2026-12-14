import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import test from "node:test";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_CONTRACT_VERSION as version, isHeadlessHostIncarnationId, parseHeadlessReadRequest,
  parseHeadlessBuildPlanProposal, readHeadlessModelImageApprovalRequest} from "../../../../contracts/headless";
import {prepareHeadlessImageRequest, prepareHeadlessImageCheckpointRequest, PrepareHeadlessImageModelUseCase,
  PrepareHeadlessImageProposalUseCase} from "../prepare-headless-image-request";
import type {ImageCheckpointInspectionAuthority, ImageCheckpointInspectionResult} from "../../../ports/image/approved-image-generation.port";
import {ReadHeadlessModelMetadataUseCase} from "../../model/headless-model-metadata.use-case";
import type {ModelInventoryRecord} from "../../../../contracts/model";
import {organizationId, principalId} from "../../dataset-version/tests/headless-dataset-metadata.fixture";

const digest = (text: string) => "sha256:" + createHash("sha256").update(text, "utf8").digest("hex");
function fixture(prompt = "  Synthetic café 🌿\n", negativePrompt?: string) {
  const host = randomUUID(); assert.ok(isHeadlessHostIncarnationId(host));
  const plan = {version, operation: "models.generate-image", input: {hostIncarnationId: host,
    workspaceId: createWorkspaceId("workspace.image-binding"), idempotencyKey: randomUUID(), name: "Image binding",
    model: {modelRecordId: "model.synthetic-image", updatedAt: "2026-11-27T00:00:00.000Z"},
    promptDigest: digest(prompt), ...(negativePrompt === undefined ? {} : {negativePromptDigest: digest(negativePrompt)}),
    settings: {width: 512, height: 512, steps: 20, cfg: 7, seed: 0, numImages: 1}}};
  const raw = {plan, prompt, ...(negativePrompt === undefined ? {} : {negativePrompt})};
  return {host, plan, raw};
}
function checkpoint(f: ReturnType<typeof fixture>) {
  return {workspaceId: f.plan.input.workspaceId, ...f.plan.input.model,
    fileName: "image.safetensors", byteLength: 1024, sha256: "a".repeat(64)};
}

test("private checkpoint binding detaches exact prompts, settings and reference without granting authority", () => {
  const f = fixture(undefined, ""), reference = checkpoint(f);
  const result = prepareHeadlessImageCheckpointRequest(f.raw, f.host, reference); assert.ok(result.ok);
  assert.deepEqual(result.prepared.checkpointReference, reference);
  assert.equal(result.prepared.generationRequest.prompt, f.raw.prompt);
  assert.equal(result.prepared.generationRequest.negativePrompt, "");
  assert.equal(result.prepared.plan.input.promptDigest, digest(f.raw.prompt));
  assert.equal(result.prepared.checkpointSelection, "reference-only"); assert.equal(result.prepared.checkpointBytes, "not-checked");
  assert.equal(result.prepared.modelSelection, "not-checked"); assert.equal(result.prepared.runtimeReadiness, "not-checked");
  assert.equal(result.prepared.generationApprovalRequired, true); assert.equal(result.prepared.outputImportApprovalRequired, true);
  assert.ok(Object.isFrozen(result.prepared)); assert.ok(Object.isFrozen(result.prepared.checkpointReference));
  reference.sha256 = "b".repeat(64); reference.fileName = "other.safetensors"; f.raw.prompt = "Changed"; f.plan.input.settings.width = 1024;
  assert.equal(result.prepared.checkpointReference.sha256, "a".repeat(64)); assert.equal(result.prepared.checkpointReference.fileName, "image.safetensors");
  assert.equal(result.prepared.plan.input.settings.width, 512); assert.notEqual(result.prepared.generationRequest.prompt, f.raw.prompt);
  assert.doesNotMatch(JSON.stringify({plan: result.prepared.plan, checkpoint: result.prepared.checkpointReference}), /Synthetic|café/);
  assert.equal(parseHeadlessReadRequest(result.prepared.plan, f.host).ok, false);
  assert.equal(parseHeadlessBuildPlanProposal(result.prepared.plan, f.host).ok, false);
});

test("checkpoint binding refuses foreign or changed saved Model lineage", () => {
  const f = fixture(), reference = checkpoint(f);
  for (const patch of [{workspaceId: "workspace.foreign"}, {modelRecordId: "model.foreign"}, {updatedAt: "2026-11-28T00:00:00.000Z"}])
    assert.deepEqual(prepareHeadlessImageCheckpointRequest(f.raw, f.host, {...reference, ...patch}), {ok: false, code: "headless.stale"});
});

test("private preparation and exact approval use the same detached checkpoint contract", () => {
  const f = fixture(undefined, ""), reference = checkpoint(f);
  const bound = prepareHeadlessImageCheckpointRequest(f.raw, f.host, reference); assert.ok(bound.ok);
  const decoded = readHeadlessModelImageApprovalRequest({...bound.prepared.plan,
    input: {...bound.prepared.plan.input, checkpointReference: bound.prepared.checkpointReference}}, f.host); assert.ok(decoded.ok);
  assert.deepEqual(decoded.request.input.checkpointReference, bound.prepared.checkpointReference);
  assert.equal(decoded.request.input.promptDigest, digest(bound.prepared.generationRequest.prompt));
  assert.equal(bound.prepared.checkpointBytes, "not-checked"); assert.equal(bound.prepared.generationApprovalRequired, true);
  assert.doesNotMatch(JSON.stringify(decoded.request), /Synthetic|café/);
});

test("checkpoint references cannot carry paths, permissions, inspection claims or unsafe syntax", () => {
  const f = fixture(), reference = checkpoint(f);
  for (const patch of [{path: "private"}, {approval: true}, {verification: {localBytes: "sha256-current-local"}},
    {fileName: "../image.safetensors"}, {fileName: "image.ckpt"}, {fileName: "C:\\image.safetensors"}, {fileName: "image..safetensors"},
    {fileName: "x".repeat(241)}, {sha256: "A".repeat(64)}, {sha256: "sha256:" + "a".repeat(64)},
    {byteLength: 9}, {byteLength: NaN}, {byteLength: Infinity}, {byteLength: 10.5}, {byteLength: Number.MAX_SAFE_INTEGER + 1},
    {byteLength: "1024"}, {workspaceId: undefined}, {updatedAt: null}])
    assert.deepEqual(prepareHeadlessImageCheckpointRequest(f.raw, f.host, {...reference, ...patch}), {ok: false, code: "headless.invalid-request"});
  for (const key of Object.keys(reference)) {
    const missing: Record<string, unknown> = {...reference}; delete missing[key];
    assert.deepEqual(prepareHeadlessImageCheckpointRequest(f.raw, f.host, missing), {ok: false, code: "headless.invalid-request"});
  }
});

test("checkpoint syntax remains finite data without allocating or loading declared bytes", () => {
  const f = fixture();
  for (const byteLength of [10, 4 * 1024 ** 3, Number.MAX_SAFE_INTEGER]) {
    const result = prepareHeadlessImageCheckpointRequest(f.raw, f.host, {...checkpoint(f), byteLength}); assert.ok(result.ok);
    assert.equal(result.prepared.checkpointReference.byteLength, byteLength); assert.equal(result.prepared.checkpointBytes, "not-checked");
  }
});

test("checkpoint binding preserves original stale prompt, negative presence, host and settings denial", () => {
  const f = fixture(undefined, "");
  for (const raw of [{...f.raw, prompt: "Changed"}, {plan: f.plan, prompt: f.raw.prompt}])
    assert.deepEqual(prepareHeadlessImageCheckpointRequest(raw, f.host, checkpoint(f)), {ok: false, code: "headless.stale"});
  const other = fixture(); assert.deepEqual(prepareHeadlessImageCheckpointRequest(f.raw, other.host, checkpoint(f)), {ok: false, code: "headless.host-changed"});
  f.plan.input.settings.width = 5000;
  assert.deepEqual(prepareHeadlessImageCheckpointRequest(f.raw, f.host, checkpoint(f)), {ok: false, code: "headless.invalid-request"});
});

test("active checkpoint references fail without evaluating traps or returning private errors", () => {
  const f = fixture(), reference = checkpoint(f); let invoked = 0;
  const active = {...reference}; Object.defineProperty(active, "fileName", {enumerable: true, get() {invoked++; throw Error("private checkpoint");}});
  const proxy = new Proxy(reference, {get() {invoked++; throw Error("private checkpoint");}, ownKeys() {invoked++; throw Error("private checkpoint");}});
  for (const value of [active, proxy, Object.assign(Object.create({private: true}), reference), null])
    assert.deepEqual(prepareHeadlessImageCheckpointRequest(f.raw, f.host, value), {ok: false, code: "headless.invalid-request"});
  assert.equal(invoked, 0);
});

for (const negative of [undefined, "", "Synthetic exclusions"]) {
  test("transient exact text binds with negative presence " + String(negative), () => {
    const f = fixture(undefined, negative), value = prepareHeadlessImageRequest(f.raw, f.host); assert.ok(value.ok);
    assert.equal(value.prepared.generationRequest.prompt, f.raw.prompt);
    assert.equal(value.prepared.generationRequest.negativePrompt, negative);
    assert.equal(Object.prototype.hasOwnProperty.call(value.prepared.generationRequest, "negativePrompt"), negative !== undefined);
    assert.equal(value.prepared.generationApprovalRequired, true); assert.equal(value.prepared.outputImportApprovalRequired, true);
    assert.equal(value.prepared.modelSelection, "not-checked"); assert.equal(value.prepared.runtimeReadiness, "not-checked");
    assert.ok(Object.isFrozen(value.prepared)); assert.ok(Object.isFrozen(value.prepared.generationRequest));
    f.plan.input.settings.width = 1024; f.raw.prompt = "Replaced";
    assert.equal(value.prepared.plan.input.settings.width, 512); assert.notEqual(value.prepared.generationRequest.prompt, "Replaced");
    assert.doesNotMatch(JSON.stringify(value.prepared.plan), /café|Synthetic exclusions/);
    assert.equal(parseHeadlessReadRequest(f.plan, f.host).ok, false); assert.equal(parseHeadlessBuildPlanProposal(f.plan, f.host).ok, false);
  });
}
test("UTF-8 content, whitespace and normalization changes cannot reuse a planned digest", () => {
  const f = fixture();
  for (const prompt of [f.raw.prompt.trim(), f.raw.prompt.normalize("NFD"), "Other text"])
    assert.deepEqual(prepareHeadlessImageRequest({...f.raw, prompt}, f.host), {ok: false, code: "headless.stale"});
});
test("lone surrogates cannot substitute for replacement characters or distinct malformed text", () => {
  const replacement = fixture("\ufffd", "\ufffd");
  assert.equal(prepareHeadlessImageRequest(replacement.raw, replacement.host).ok, true);
  for (const invalid of ["\ud800", "\ud801", "\udc00", "\udfff", "x\ud800y", "\ud800\ud800\udc00"]) {
    assert.equal(digest("\ud800"), digest("\ufffd"), "Demonstrate the original lossy UTF-8 collision.");
    assert.deepEqual(prepareHeadlessImageRequest({...replacement.raw, prompt: invalid}, replacement.host), {ok: false, code: "headless.invalid-request"});
    assert.deepEqual(prepareHeadlessImageRequest({...replacement.raw, negativePrompt: invalid}, replacement.host), {ok: false, code: "headless.invalid-request"});
    const exact = fixture(invalid); assert.equal(prepareHeadlessImageRequest(exact.raw, exact.host).ok, false);
  }
  const validPair = fixture("\ud800\udc00", "\udbff\udfff");
  assert.equal(prepareHeadlessImageRequest(validPair.raw, validPair.host).ok, true);
});
test("negative prompt content and absent versus empty cannot be substituted", () => {
  const f = fixture("Synthetic", "");
  for (const raw of [{plan: f.plan, prompt: f.raw.prompt}, {...f.raw, negativePrompt: "Changed"}])
    assert.deepEqual(prepareHeadlessImageRequest(raw, f.host), {ok: false, code: "headless.stale"});
  const absent = fixture(); assert.deepEqual(prepareHeadlessImageRequest({...absent.raw, negativePrompt: ""}, absent.host), {ok: false, code: "headless.stale"});
});
test("existing prompt limits admit the boundary and refuse excessive or empty content", () => {
  const f = fixture("é".repeat(10000)); assert.equal(prepareHeadlessImageRequest(f.raw, f.host).ok, true);
  for (const text of ["", "  ", "x".repeat(10001)]) {
    const g = fixture(text); assert.deepEqual(prepareHeadlessImageRequest(g.raw, g.host), {ok: false, code: "headless.invalid-request"});
  }
  const g = fixture("Synthetic", "x".repeat(10001)); assert.equal(prepareHeadlessImageRequest(g.raw, g.host).ok, false);
});
test("unknown capability fields, malformed settings and wrong host do not prepare requests", () => {
  const f = fixture();
  for (const field of ["model", "engineHints", "approval", "path", "execute", "isCurrent"])
    assert.deepEqual(prepareHeadlessImageRequest({...f.raw, [field]: true}, f.host), {ok: false, code: "headless.invalid-request"});
  f.plan.input.settings.numImages = 9; assert.equal(prepareHeadlessImageRequest(f.raw, f.host).ok, false);
  const g = fixture(); assert.deepEqual(prepareHeadlessImageRequest(g.raw, f.host), {ok: false, code: "headless.host-changed"});
});
test("accessors and proxies are rejected without invoking their traps or leaking failures", () => {
  const f = fixture(); let invoked = 0;
  const accessor = {...f.raw}; Object.defineProperty(accessor, "prompt", {enumerable: true, get() {invoked++; throw Error("synthetic private text");}});
  const traps = {get() {invoked++; throw Error("synthetic private text");}, getPrototypeOf() {invoked++; throw Error("synthetic private text");}, ownKeys() {invoked++; throw Error("synthetic private text");}};
  for (const raw of [accessor, new Proxy(f.raw, traps), {...f.raw, plan: new Proxy(f.plan, traps)},
    {...f.raw, plan: {...f.plan, input: new Proxy(f.plan.input, traps)}}, {...f.raw, negativePrompt: undefined}])
    assert.deepEqual(prepareHeadlessImageRequest(raw, f.host), {ok: false, code: "headless.invalid-request"});
  assert.equal(invoked, 0);
});

function modelFixture() {
  const f = fixture(), state = {allowed: true, current: true, reads: 0, onRead: (_count: number) => {}};
  let stored: ModelInventoryRecord | undefined = {workspaceId: f.plan.input.workspaceId,
    modelRecordId: f.plan.input.model.modelRecordId, createdAt: f.plan.input.model.updatedAt,
    updatedAt: f.plan.input.model.updatedAt, source: "local", lifecycleStatus: "downloaded", artifactForm: "checkpoint",
    displayName: "Synthetic saved image model", provider: "huggingface", serializationFormat: "safetensors",
    inferenceMode: "text-to-image", taskTags: ["text-to-image"]};
  const authority = {hostIncarnationId: f.host, context: {organizationId, principalId, workspaceId: f.plan.input.workspaceId},
    isCurrent: () => state.current, stillAllowed: async () => state.allowed};
  const metadata = new ReadHeadlessModelMetadataUseCase({organizationId, models: {
    async readRecordedModel(workspace, id) {
      assert.equal(workspace, f.plan.input.workspaceId); assert.equal(id, f.plan.input.model.modelRecordId);
      state.onRead(++state.reads); return stored;
    }, async listModels() {throw Error("Inventory discovery must not occur.");},
  }});
  return {...f, state, authority, owner: new PrepareHeadlessImageModelUseCase({metadata}),
    model: () => stored!, replace: (value: ModelInventoryRecord | undefined) => {stored = value;}};
}

test("saved image selection reuses the original point reader and keeps exact private data immutable", async () => {
  const f = modelFixture(); let privateReads = 0;
  Object.defineProperty(f.model(), "localPath", {get() {privateReads++; throw Error("private path");}});
  const result = await f.owner.execute(f.raw, f.authority); assert.ok(result.ok);
  assert.equal(f.state.reads, 2); assert.equal(privateReads, 0);
  assert.equal(result.prepared.modelSelection, "recorded-only");
  assert.equal(result.prepared.recordedModel.runtimeReadiness, "not-checked");
  assert.equal(result.prepared.recordedModel.supplyVerification, "not-checked");
  assert.equal(result.prepared.generationRequest.model, f.model().modelRecordId);
  assert.equal(result.prepared.generationRequest.prompt, f.raw.prompt);
  assert.equal(result.prepared.generationApprovalRequired, true); assert.equal(result.prepared.outputImportApprovalRequired, true);
  f.model().taskTags!.length = 0; f.raw.prompt = "Replaced text";
  assert.deepEqual(result.prepared.recordedModel.model.taskTags, ["text-to-image"]);
  assert.ok(Object.isFrozen(result.prepared.recordedModel.model.taskTags));
  assert.ok(Object.isFrozen(result.prepared.generationRequest));
  assert.doesNotMatch(JSON.stringify(result.prepared.plan), /café|private path|localPath/);
});

test("stale timestamps and changed metadata cannot select a different saved image model", async () => {
  const stale = modelFixture(); stale.model().updatedAt = "2026-11-26T00:00:00.000Z";
  assert.deepEqual(await stale.owner.execute(stale.raw, stale.authority), {ok: false, code: "headless.stale"});
  const changed = modelFixture(); changed.state.onRead = count => {if (count === 2) changed.model().sizeBytes = 42;};
  assert.deepEqual(await changed.owner.execute(changed.raw, changed.authority), {ok: false, code: "headless.stale"});
});

test("unsupported, foreign and missing saved image records do not become runtime selections", async () => {
  for (const patch of [{lifecycleStatus: "remote-reference"}, {lifecycleStatus: "saved-reference"}, {lifecycleStatus: "invalid"},
    {artifactForm: "adapter"}, {serializationFormat: "pytorch-bin"}, {taskTags: ["chat"]}, {inferenceMode: "chat"},
    {workspaceId: createWorkspaceId("workspace.foreign")}, {modelRecordId: "model.foreign"}] as Partial<ModelInventoryRecord>[]) {
    const f = modelFixture(); f.replace({...f.model(), ...patch});
    assert.deepEqual(await f.owner.execute(f.raw, f.authority), {ok: false, code: "headless.unavailable"});
  }
  const missing = modelFixture(); missing.replace(undefined);
  assert.deepEqual(await missing.owner.execute(missing.raw, missing.authority), {ok: false, code: "headless.unavailable"});
});

test("current model policy and authority identity surround both awaited reads", async () => {
  for (const count of [1, 2]) {
    for (const mutate of ["permission", "host", "actor", "context", "callback"]) {
      const f = modelFixture(); f.state.onRead = value => {
        if (value !== count) return;
        if (mutate === "permission") f.state.allowed = false;
        if (mutate === "host") f.authority.hostIncarnationId = randomUUID() as typeof f.host;
        if (mutate === "actor") f.authority.context.principalId = "foreign-principal" as typeof principalId;
        if (mutate === "context") f.authority.context = {...f.authority.context};
        if (mutate === "callback") f.authority.stillAllowed = async () => true;
      };
      assert.deepEqual(await f.owner.execute(f.raw, f.authority), {ok: false, code: "headless.forbidden"});
    }
  }
  const denied = modelFixture(); denied.state.allowed = false;
  assert.deepEqual(await denied.owner.execute(denied.raw, denied.authority), {ok: false, code: "headless.forbidden"});
  assert.equal(denied.state.reads, 0);
});

test("active authority, hostile metadata and private provider failures return only closed results", async () => {
  const f = modelFixture(); let traps = 0;
  const active = {...f.authority}; Object.defineProperty(active, "context", {get() {traps++; throw Error("private authority");}});
  assert.deepEqual(await f.owner.execute(f.raw, active), {ok: false, code: "headless.unavailable"});
  const proxy = new Proxy(f.authority, {get() {traps++; throw Error("private authority");}});
  assert.deepEqual(await f.owner.execute(f.raw, proxy), {ok: false, code: "headless.unavailable"}); assert.equal(traps, 0);
  f.state.onRead = () => {throw Error("private provider path and credential");};
  assert.deepEqual(await f.owner.execute(f.raw, f.authority), {ok: false, code: "headless.unavailable"});
  const hostile = new PrepareHeadlessImageModelUseCase({metadata: {async execute() {
    return new Proxy({}, {get() {throw Error("private metadata");}}) as never;
  }}});
  assert.deepEqual(await hostile.execute(f.raw, f.authority), {ok: false, code: "headless.unavailable"});
});

function proposalFixture() {
  const f = modelFixture(), reference = checkpoint(f), observation: ImageCheckpointInspectionResult = {...reference,
    verification: {localBytes: "sha256-current-local", header: "safetensors-header-inspected", supplier: "not-checked",
      runtimeReadiness: "not-checked", nativeCustody: "not-checked"}};
  const authority = {...f.authority, clientId: randomUUID() as string};
  const state = {inspections: 0, reads: 0, onInspect: () => {}, guard: undefined as ImageCheckpointInspectionAuthority | undefined};
  const checkpoints = {async inspectCheckpoint(target: unknown, guard: ImageCheckpointInspectionAuthority) {
    state.inspections++; state.guard = guard; state.onInspect();
    assert.deepEqual(target, {workspaceId: reference.workspaceId, ...f.plan.input.model, fileName: "image.safetensors"});
    await guard.authorizeRead(); guard.assertCurrent(); state.reads++;
    return observation;
  }};
  const dependencies = {model: f.owner as Pick<PrepareHeadlessImageModelUseCase, "execute">, checkpoints};
  return {...f, reference, observation, proposalAuthority: authority, inspectionState: state, dependencies,
    proposalOwner: new PrepareHeadlessImageProposalUseCase(dependencies)};
}

test("current image proposal composes the original authorized Model owner and guarded file observation", async () => {
  const f = proposalFixture();
  const result = await f.proposalOwner.execute(f.raw, f.reference, f.proposalAuthority); assert.ok(result.ok);
  assert.equal(f.state.reads, 2); assert.equal(f.inspectionState.inspections, 1); assert.equal(f.inspectionState.reads, 1);
  assert.deepEqual(result.prepared.plan.input.checkpointReference, f.reference);
  assert.equal(result.prepared.generationRequest.prompt, f.raw.prompt);
  assert.equal(result.prepared.generationRequest.model, f.plan.input.model.modelRecordId);
  assert.equal(result.prepared.checkpointBytes, "observed-local"); assert.equal(result.prepared.checkpointSelection, "observed-local");
  assert.equal(result.prepared.preview.checkpointBytes, "not-checked");
  assert.equal(result.prepared.preview.supplierTrust, "not-checked"); assert.equal(result.prepared.preview.runtimeReadiness, "not-checked");
  assert.equal(result.prepared.preview.generationApprovalRequired, true); assert.equal(result.prepared.preview.explicitImportRequired, true);
  assert.equal(result.prepared.checkpointObservation.verification.nativeCustody, "not-checked");
  for (const value of [result.prepared, result.prepared.preview, result.prepared.plan.input,
    result.prepared.generationRequest, result.prepared.recordedModel.model, result.prepared.checkpointObservation.verification])
    assert.ok(Object.isFrozen(value));
  assert.doesNotMatch(JSON.stringify({plan: result.prepared.plan, preview: result.prepared.preview}), /café|Synthetic|localPath|C:\\/);
  assert.equal(parseHeadlessBuildPlanProposal(result.prepared.plan, f.host).ok, false);
  assert.throws(() => f.inspectionState.guard!.assertCurrent());
  await assert.rejects(f.inspectionState.guard!.authorizeRead());
});

test("current proposal snapshots private input before original asynchronous Model reads", async () => {
  const f = proposalFixture(), originalPrompt = f.raw.prompt;
  f.state.onRead = count => {if (count === 1) {
    f.raw.prompt = "Changed private text"; f.plan.input.settings.width = 1024; f.reference.sha256 = "b".repeat(64);
  }};
  const result = await f.proposalOwner.execute(f.raw, f.reference, f.proposalAuthority); assert.ok(result.ok);
  assert.equal(result.prepared.generationRequest.prompt, originalPrompt);
  assert.equal(result.prepared.plan.input.settings.width, 512);
  assert.equal(result.prepared.plan.input.checkpointReference.sha256, "a".repeat(64));
  Object.assign(f.observation, {sha256: "c".repeat(64)});
  assert.equal(result.prepared.checkpointObservation.sha256, "a".repeat(64));
});

test("current proposal preserves the original private prompt and negative-prompt limits independently of metadata", async () => {
  for (const size of [2048, 2049, 10000]) {
    const f = proposalFixture(), prompt = "x".repeat(size), negativePrompt = "界".repeat(size);
    f.raw.prompt = prompt; f.raw.negativePrompt = negativePrompt;
    f.plan.input.promptDigest = digest(prompt); f.plan.input.negativePromptDigest = digest(negativePrompt);
    const result = await f.proposalOwner.execute(f.raw, f.reference, f.proposalAuthority); assert.ok(result.ok, `private text boundary ${size}`);
    assert.equal(result.prepared.generationRequest.prompt, prompt);
    assert.equal(result.prepared.generationRequest.negativePrompt, negativePrompt);
    assert.equal(f.inspectionState.reads, 1);
    assert.doesNotMatch(JSON.stringify({plan: result.prepared.plan, preview: result.prepared.preview}), /界|x{20}/);
  }
  for (const field of ["prompt", "negativePrompt"] as const) {
    const f = proposalFixture(); f.raw[field] = "x".repeat(10001);
    if (field === "prompt") f.plan.input.promptDigest = digest(f.raw[field]!);
    else f.plan.input.negativePromptDigest = digest(f.raw[field]!);
    assert.deepEqual(await f.proposalOwner.execute(f.raw, f.reference, f.proposalAuthority), {ok: false, code: "headless.invalid-request"});
    assert.equal(f.state.reads, 0); assert.equal(f.inspectionState.inspections, 0);
  }
});

test("private generation result matching does not widen metadata bounds or permit altered and active values", async () => {
  let invoked = 0;
  for (const kind of ["prompt", "negative", "presence", "setting", "extra", "getter", "proxy", "metadata", "metadata-getter"] as const) {
    const f = proposalFixture(), execute = f.dependencies.model.execute.bind(f.dependencies.model);
    f.dependencies.model.execute = async (...args) => {
      const result = await execute(...args); assert.ok(result.ok);
      const generation: Record<string, unknown> = {...result.prepared.generationRequest};
      const stored = {...result.prepared.recordedModel, model: {...result.prepared.recordedModel.model}};
      if (kind === "prompt") generation.prompt = "Changed private text";
      if (kind === "negative" || kind === "presence") generation.negativePrompt = kind === "negative" ? "Changed" : undefined;
      if (kind === "setting") generation.width = 1024;
      if (kind === "extra") generation.approved = true;
      if (kind === "getter") Object.defineProperty(generation, "prompt", {enumerable: true, get() {invoked++; throw Error("private getter");}});
      if (kind === "proxy") generation.prompt = new Proxy({}, {get() {invoked++; throw Error("private hook");}});
      if (kind === "metadata") stored.model.modelId = "x".repeat(2049);
      if (kind === "metadata-getter") Object.defineProperty(stored.model, "modelId", {enumerable: true, get() {invoked++; throw Error("private metadata");}});
      return {ok: true, prepared: {...result.prepared, generationRequest: generation, recordedModel: stored}} as never;
    };
    assert.deepEqual(await f.proposalOwner.execute(f.raw, f.reference, f.proposalAuthority), {ok: false, code: "headless.unavailable"}, kind);
    assert.equal(f.inspectionState.inspections, 0);
  }
  assert.equal(invoked, 0);
});

test("current proposal refuses foreign actors and initial denied access before original reads", async () => {
  for (const kind of ["workspace", "organization", "client", "principal", "permission"]) {
    const f = proposalFixture();
    if (kind === "workspace") f.proposalAuthority.context.workspaceId = createWorkspaceId("workspace.other");
    if (kind === "organization") f.proposalAuthority.context.organizationId = "invalid" as typeof organizationId;
    if (kind === "client") f.proposalAuthority.clientId = "invalid";
    if (kind === "principal") f.proposalAuthority.context.principalId = "" as typeof principalId;
    if (kind === "permission") f.state.allowed = false;
    // The original Model owner intentionally hides the reason for a foreign
    // configured organization. This composer must preserve that safe failure.
    assert.deepEqual(await f.proposalOwner.execute(f.raw, f.reference, f.proposalAuthority),
      {ok: false, code: kind === "organization" ? "headless.unavailable" : "headless.forbidden"}, kind);
    assert.equal(f.state.reads, 0); assert.equal(f.inspectionState.inspections, 0);
  }
});

test("current proposal rejects changed caller, callback and read-owner identities across original waits", async () => {
  for (const stage of [1, 2, "inspection"] as const) {
    for (const kind of ["host", "client", "actor", "context", "fence", "policy", "model-owner", "model-method", "inspector-method"] as const) {
      const f = proposalFixture();
      const mutate = () => {
        if (kind === "host") f.proposalAuthority.hostIncarnationId = randomUUID() as typeof f.host;
        if (kind === "client") f.proposalAuthority.clientId = randomUUID();
        if (kind === "actor") f.proposalAuthority.context.principalId = "principal.other" as typeof principalId;
        if (kind === "context") f.proposalAuthority.context = {...f.proposalAuthority.context};
        if (kind === "fence") f.proposalAuthority.isCurrent = () => true;
        if (kind === "policy") f.proposalAuthority.stillAllowed = async () => true;
        if (kind === "model-owner") f.dependencies.model = {async execute() {throw Error("Replacement must not run");}};
        if (kind === "model-method") f.dependencies.model.execute = async () => {throw Error("Replacement must not run");};
        if (kind === "inspector-method") f.dependencies.checkpoints.inspectCheckpoint = async () => {throw Error("Replacement must not run");};
      };
      if (stage === "inspection") f.inspectionState.onInspect = mutate;
      else f.state.onRead = count => {if (count === stage) mutate();};
      assert.deepEqual(await f.proposalOwner.execute(f.raw, f.reference, f.proposalAuthority), {ok: false, code: "headless.forbidden"});
      assert.equal(f.inspectionState.reads, 0);
    }
  }
});

test("file observation cannot substitute the approved-reference candidate or assert supplier/runtime custody", async () => {
  for (const patch of [{workspaceId: createWorkspaceId("workspace.other")}, {modelRecordId: "model.other"},
    {updatedAt: "2026-11-28T00:00:00.000Z"}, {fileName: "other.safetensors"}, {byteLength: 2048}, {sha256: "b".repeat(64)}]) {
    const f = proposalFixture(); Object.assign(f.observation, patch);
    assert.deepEqual(await f.proposalOwner.execute(f.raw, f.reference, f.proposalAuthority), {ok: false, code: "headless.stale"});
  }
  for (const patch of [{path: "private"}, {fileName: "../image.safetensors"}, {byteLength: NaN},
    {verification: {localBytes: "verified"}}, {verification: {localBytes: "sha256-current-local", header: "safetensors-header-inspected",
      supplier: "verified", runtimeReadiness: "ready", nativeCustody: "protected"}}]) {
    const f = proposalFixture(); Object.assign(f.observation, patch);
    assert.deepEqual(await f.proposalOwner.execute(f.raw, f.reference, f.proposalAuthority), {ok: false, code: "headless.unavailable"});
  }
});

test("late permission loss and original inspector failure do not publish a proposal or release read custody", async () => {
  const denied = proposalFixture(); denied.inspectionState.onInspect = () => {denied.state.allowed = false;};
  const result = await denied.proposalOwner.execute(denied.raw, denied.reference, denied.proposalAuthority);
  assert.equal(result.ok, false); assert.equal(denied.inspectionState.reads, 0);
  const failed = proposalFixture(); let calls = 0;
  failed.dependencies.checkpoints.inspectCheckpoint = async () => {calls++; throw Error("Synthetic private C:/path and bearer credential");};
  assert.deepEqual(await failed.proposalOwner.execute(failed.raw, failed.reference, failed.proposalAuthority), {ok: false, code: "headless.unavailable"});
  assert.equal(calls, 1); assert.equal(failed.inspectionState.reads, 0);
});

test("current proposal rejects active input/results and uncertain original returns without invoking hooks", async () => {
  let invoked = 0;
  const traps = {get() {invoked++; throw Error("private");}, getPrototypeOf() {invoked++; throw Error("private");},
    ownKeys() {invoked++; throw Error("private");}};
  for (const kind of ["authority", "input", "reference", "observation", "model-result", "model-return", "inspector-return", "policy-return",
    "model-return-proxy", "inspector-return-proxy"]) {
    const f = proposalFixture(); let raw: unknown = f.raw, reference: unknown = f.reference, authority = f.proposalAuthority;
    const thenable = {get then() {invoked++; throw Error("private then hook");}};
    if (kind === "authority") authority = new Proxy(authority, traps);
    if (kind === "input") raw = new Proxy(f.raw, traps);
    if (kind === "reference") reference = new Proxy(f.reference, traps);
    // Nest active data: JavaScript Promise resolution itself reads a top-level
    // then property before the consumer can validate a fulfillment value.
    if (kind === "observation") f.dependencies.checkpoints.inspectCheckpoint = async () => ({...f.observation,
      verification: new Proxy(f.observation.verification, traps)});
    if (kind === "model-result") f.dependencies.model.execute = async () => ({ok: true, prepared: new Proxy({}, traps)}) as never;
    if (kind === "model-return") f.dependencies.model.execute = (() => thenable) as never;
    if (kind === "inspector-return") f.dependencies.checkpoints.inspectCheckpoint = (() => thenable) as never;
    if (kind === "policy-return") f.proposalAuthority.stillAllowed = (() => thenable) as never;
    if (kind === "model-return-proxy") f.dependencies.model.execute = (() => new Proxy(Promise.resolve({}), traps)) as never;
    if (kind === "inspector-return-proxy") f.dependencies.checkpoints.inspectCheckpoint = (() => new Proxy(Promise.resolve({}), traps)) as never;
    const result = await f.proposalOwner.execute(raw, reference, authority);
    assert.equal(result.ok, false); assert.equal(f.inspectionState.reads, 0);
    assert.doesNotMatch(JSON.stringify(result), /private|path|credential|then hook/);
  }
  assert.equal(invoked, 0);
});
