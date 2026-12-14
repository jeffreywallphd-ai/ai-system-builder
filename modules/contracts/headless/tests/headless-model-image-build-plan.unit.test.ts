import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import test from "node:test";
import {createWorkspaceId} from "../../workspace";
import {HEADLESS_CONTRACT_VERSION as version, isHeadlessHostIncarnationId, parseHeadlessBuildPlanProposal,
  parseHeadlessReadRequest, readHeadlessModelImagePlanRequest, readHeadlessModelImageApprovalRequest,
  readHeadlessImageCheckpointReference} from "..";
import {projectHeadlessModelImageBuildPlanStep} from "../headless-model-image-build-plan";

function fixture() {
  const host = randomUUID(); assert.ok(isHeadlessHostIncarnationId(host));
  const workspaceId = createWorkspaceId("workspace.image-approval");
  const model = {modelRecordId: "model.synthetic-image", updatedAt: "2026-11-27T00:00:00.000Z"};
  const checkpointReference = {workspaceId, ...model, fileName: "image.safetensors", byteLength: 1024, sha256: "a".repeat(64)};
  const request = {version, operation: "models.generate-image", input: {hostIncarnationId: host, workspaceId,
    idempotencyKey: randomUUID(), name: "Product image trial", model, checkpointReference,
    promptDigest: "sha256:" + "b".repeat(64), negativePromptDigest: "sha256:" + "c".repeat(64),
    settings: {width: 512, height: 512, steps: 20, cfg: 7, seed: 0, numImages: 1,
      denoise: 1, sampler: "dpmpp_2m", scheduler: "normal"}}};
  return {host, workspaceId, request};
}
const fingerprint = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

test("exact image approval data projects honest effects and detached immutable selectors", () => {
  const f = fixture(), decoded = readHeadlessModelImageApprovalRequest(f.request, f.host); assert.ok(decoded.ok);
  assert.deepEqual(decoded.request, f.request);
  const step = projectHeadlessModelImageBuildPlanStep(decoded.request);
  const {hostIncarnationId: _host, workspaceId: _workspace, ...input} = f.request.input;
  assert.deepEqual(step, {operation: "models.generate-image", input, effect: "generate-local-images", externalProviderCalls: 0,
    modelCalls: "required", loadsModel: true, writesImageAssets: false, explicitImportRequired: true,
    generationApprovalRequired: true, checkpointBytes: "not-checked", supplierTrust: "not-checked",
    runtimeReadiness: "not-checked", resourceAdmission: "not-checked"});
  for (const value of [decoded.request, decoded.request.input, step, step.input, step.input.model, step.input.settings, step.input.checkpointReference])
    assert.ok(Object.isFrozen(value));
  f.request.input.settings.steps = 100; f.request.input.checkpointReference.sha256 = "d".repeat(64);
  assert.equal(step.input.settings.steps, 20); assert.equal(step.input.checkpointReference.sha256, "a".repeat(64));
  assert.equal("hostIncarnationId" in step.input, false); assert.equal("workspaceId" in step.input, false);
  assert.doesNotMatch(JSON.stringify(step), /(?:prompt|negativePrompt)"|[A-Za-z]:[\\/]|https?:/);
});

test("every exact image selector and setting changes the descriptive preview fingerprint", () => {
  const f = fixture(), original = readHeadlessModelImageApprovalRequest(f.request, f.host); assert.ok(original.ok);
  const baseline = fingerprint(projectHeadlessModelImageBuildPlanStep(original.request));
  const patches = [{name: "Changed image"}, {idempotencyKey: randomUUID()},
    {promptDigest: "sha256:" + "d".repeat(64)}, {negativePromptDigest: "sha256:" + "d".repeat(64)},
    ...Object.entries({width: 1024, height: 1024, steps: 30, cfg: 8, seed: 1, numImages: 2,
      denoise: 0.5, sampler: "euler", scheduler: "simple"}).map(([key, value]) => ({settings: {...f.request.input.settings, [key]: value}})),
    ...Object.entries({fileName: "other.safetensors", byteLength: 2048, sha256: "d".repeat(64)})
      .map(([key, value]) => ({checkpointReference: {...f.request.input.checkpointReference, [key]: value}})),
    {model: {...f.request.input.model, modelRecordId: "model.other"},
      checkpointReference: {...f.request.input.checkpointReference, modelRecordId: "model.other"}},
    {model: {...f.request.input.model, updatedAt: "2026-11-28T00:00:00.000Z"},
      checkpointReference: {...f.request.input.checkpointReference, updatedAt: "2026-11-28T00:00:00.000Z"}}];
  for (const patch of patches) {
    const result = readHeadlessModelImageApprovalRequest({...f.request, input: {...f.request.input, ...patch}}, f.host); assert.ok(result.ok);
    assert.notEqual(fingerprint(projectHeadlessModelImageBuildPlanStep(result.request)), baseline);
  }
});

test("exact proposal data preserves legacy intent and public plan compatibility", () => {
  const f = fixture(), {checkpointReference: _reference, ...legacyInput} = f.request.input;
  const legacy = {...f.request, input: legacyInput};
  const result = readHeadlessModelImagePlanRequest(legacy, f.host); assert.ok(result.ok); assert.deepEqual(result.request, legacy);
  assert.equal(readHeadlessModelImagePlanRequest(f.request, f.host).ok, false);
  assert.equal(readHeadlessModelImageApprovalRequest(legacy, f.host).ok, false);
  assert.equal(parseHeadlessReadRequest(f.request, f.host).ok, false);
  const {hostIncarnationId: _host, workspaceId: _workspace, ...stepInput} = f.request.input;
  assert.equal(parseHeadlessBuildPlanProposal({hostIncarnationId: f.host, workspaceId: f.workspaceId,
    steps: [{operation: f.request.operation, ...stepInput}]}, f.host).ok, false);
  const ordinary = {hostIncarnationId: f.host, workspaceId: f.workspaceId,
    steps: [{operation: "systems.create", idempotencyKey: randomUUID(), name: "Ordinary System", templateId: "reference.secured-data-review@1.0.0"}]};
  const parsed = parseHeadlessBuildPlanProposal(ordinary, f.host); assert.ok(parsed.ok);
  assert.equal(parsed.preview.version, "aisb-build-plan-preview-v1"); assert.equal(parsed.requests.length, 1);
});

test("checkpoint data refuses changed lineage and malformed authority-bearing selectors", () => {
  const f = fixture(), reference = f.request.input.checkpointReference;
  for (const patch of [{workspaceId: "workspace.other"}, {modelRecordId: "model.other"}, {updatedAt: "2026-11-28T00:00:00.000Z"}])
    assert.deepEqual(readHeadlessModelImageApprovalRequest({...f.request, input: {...f.request.input,
      checkpointReference: {...reference, ...patch}}}, f.host), {ok: false, code: "headless.stale"});
  for (const patch of [{path: "private"}, {approved: true}, {supplierTrust: "verified"}, {runtimeReadiness: "ready"},
    {workspaceId: ""}, {modelRecordId: "C:/private"}, {updatedAt: "2026-02-30T00:00:00.000Z"},
    {fileName: "../image.safetensors"}, {fileName: "image.ckpt"}, {fileName: "image..safetensors"},
    {fileName: "https://invalid/image.safetensors"}, {fileName: "a".repeat(241)},
    {byteLength: 9}, {byteLength: 1.1}, {byteLength: Infinity}, {byteLength: NaN}, {byteLength: Number.MAX_SAFE_INTEGER + 1},
    {sha256: "A".repeat(64)}, {sha256: "sha256:" + "a".repeat(64)}, {sha256: "a".repeat(65)}]) {
    assert.equal(readHeadlessImageCheckpointReference({...reference, ...patch}), undefined);
    assert.equal(readHeadlessModelImageApprovalRequest({...f.request, input: {...f.request.input,
      checkpointReference: {...reference, ...patch}}}, f.host).ok, false);
  }
  for (const key of Object.keys(reference)) {
    const missing: Record<string, unknown> = {...reference}; delete missing[key];
    assert.equal(readHeadlessImageCheckpointReference(missing), undefined);
  }
  for (const byteLength of [10, Number.MAX_SAFE_INTEGER])
    assert.equal(readHeadlessImageCheckpointReference({...reference, byteLength})?.byteLength, byteLength);
});

test("exact image approval data retains original bounds, omission and host refusal", () => {
  const f = fixture(), other = randomUUID(); assert.ok(isHeadlessHostIncarnationId(other));
  assert.deepEqual(readHeadlessModelImageApprovalRequest(f.request, other), {ok: false, code: "headless.host-changed"});
  assert.deepEqual(readHeadlessModelImageApprovalRequest(f.request, "invalid" as typeof f.host), {ok: false, code: "headless.invalid-request"});
  for (const patch of [{prompt: "Synthetic private text"}, {outputPath: "private"}, {approved: true},
    {promptDigest: "wrong"}, {negativePromptDigest: undefined}, {settings: {...f.request.input.settings, steps: 201}}])
    assert.equal(readHeadlessModelImageApprovalRequest({...f.request, input: {...f.request.input, ...patch}}, f.host).ok, false);
  const raw: any = fixture().request; delete raw.input.negativePromptDigest; delete raw.input.settings.denoise;
  delete raw.input.settings.sampler; delete raw.input.settings.scheduler;
  const result = readHeadlessModelImageApprovalRequest(raw, raw.input.hostIncarnationId); assert.ok(result.ok);
  assert.equal("negativePromptDigest" in result.request.input, false);
  assert.equal("sampler" in result.request.input.settings, false);
});

test("exact image approval data refuses active, hidden, cyclic and oversized input without getter execution", () => {
  const f = fixture(); let invoked = 0;
  const active: any = fixture().request; Object.defineProperty(active.input.checkpointReference, "fileName",
    {enumerable: true, get() {invoked++; throw Error("Synthetic private failure");}});
  const hidden: any = fixture().request; Object.defineProperty(hidden.input.checkpointReference, "hidden", {value: true});
  const symbolic: any = fixture().request; symbolic.input.checkpointReference[Symbol("hidden")] = true;
  const cyclic: any = fixture().request; cyclic.input.checkpointReference = cyclic;
  for (const raw of [active, hidden, symbolic, cyclic, {...f.request, input: {...f.request.input, name: "a".repeat(50000)}},
    Object.assign(Object.create({private: true}), f.request)])
    assert.deepEqual(readHeadlessModelImageApprovalRequest(raw, f.host), {ok: false, code: "headless.invalid-request"});
  assert.equal(invoked, 0);
});
