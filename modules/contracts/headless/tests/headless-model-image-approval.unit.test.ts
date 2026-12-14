import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import test from "node:test";
import {createWorkspaceId} from "../../workspace";
import {isHeadlessHostIncarnationId, parseHeadlessBuildPlanProposal, readDesktopPlanApprovalView,
  readHeadlessPlanReviewAgentRequest, readManagedBrowserPlanApprovalValue, HEADLESS_CONTRACT_VERSION} from "..";

function fixture() {
  const host = randomUUID(); assert.ok(isHeadlessHostIncarnationId(host));
  const workspaceId = createWorkspaceId("workspace.image-plan");
  const step = {operation: "models.generate-image", idempotencyKey: randomUUID(), name: "Product illustration",
    model: {modelRecordId: "model.synthetic-image", updatedAt: "2026-11-27T00:00:00.000Z"},
    checkpointReference: {workspaceId, modelRecordId: "model.synthetic-image", updatedAt: "2026-11-27T00:00:00.000Z",
      fileName: "image.safetensors", byteLength: 1024, sha256: "a".repeat(64)},
    promptDigest: "sha256:" + "b".repeat(64), negativePromptDigest: "sha256:" + "c".repeat(64),
    settings: {width: 512, height: 512, steps: 20, cfg: 7, seed: 0, numImages: 1, sampler: "euler", scheduler: "normal", denoise: 1}};
  const proposal = {hostIncarnationId: host, workspaceId, steps: [step]};
  const caps = {allowLocalFileSave: false, allowModelImageGeneration: true};
  const parsed = parseHeadlessBuildPlanProposal(proposal, host, caps); assert.ok(parsed.ok);
  const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
  const selection = {workspaceId, fingerprint, registeredClientId: randomUUID()};
  const packet = {selection, viewId: randomUUID(), preview: parsed.preview, state: {fingerprint, revision: 1,
    stepCount: 1, approvedSteps: 0, expiresAt: Date.now() + 60000, status: "pending" as const}};
  const managed = {operation: "open" as const, selection,
    document: {hostIncarnationId: host, workspaceId, windowId: randomUUID(), uiIncarnationId: randomUUID()}};
  return {host, workspaceId, step, proposal, caps, parsed, selection, packet, managed};
}
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

test("exact image plans require a trusted own opt-in and keep ordinary legacy previews byte-identical", () => {
  const f = fixture();
  assert.equal(parseHeadlessBuildPlanProposal(f.proposal, f.host).ok, false);
  assert.equal(parseHeadlessBuildPlanProposal(f.proposal, f.host, {...f.caps, allowModelImageGeneration: false}).ok, false);
  assert.equal(parseHeadlessBuildPlanProposal({...f.proposal, allowModelImageGeneration: true}, f.host, f.caps).ok, false);
  let invoked = 0;
  const accessor = Object.defineProperty({allowLocalFileSave: false}, "allowModelImageGeneration", {enumerable: true, get() {invoked++; return true;}});
  assert.equal(parseHeadlessBuildPlanProposal(f.proposal, f.host, accessor).ok, false);
  const wire = {version: HEADLESS_CONTRACT_VERSION, operation: "plan.submit", input: {...f.proposal, fingerprint: f.selection.fingerprint}};
  assert.equal(readHeadlessPlanReviewAgentRequest(wire, f.host, accessor).ok, false);
  assert.equal(readManagedBrowserPlanApprovalValue(f.managed, f.packet, accessor), undefined);
  assert.equal(parseHeadlessBuildPlanProposal(f.proposal, f.host, Object.assign(Object.create({allowModelImageGeneration: true}), {allowLocalFileSave: false})).ok, false);
  assert.equal(invoked, 0);
  const ordinary = {...f.proposal, steps: [{operation: "systems.create", idempotencyKey: randomUUID(), name: "Support System",
    templateId: "reference.secured-data-review@1.0.0"}]};
  assert.deepEqual(parseHeadlessBuildPlanProposal(ordinary, f.host, f.caps), parseHeadlessBuildPlanProposal(ordinary, f.host));
  assert.equal(JSON.stringify(parseHeadlessBuildPlanProposal(ordinary, f.host, f.caps)), JSON.stringify(parseHeadlessBuildPlanProposal(ordinary, f.host)));
});

test("exact image preview includes all reviewed data and honest unchecked effect boundaries", () => {
  const f = fixture(), step = f.parsed.preview.steps[0]; assert.equal(step.operation, "models.generate-image");
  if (step.operation !== "models.generate-image") throw Error("Missing image step");
  assert.equal(f.parsed.preview.version, "aisb-build-plan-preview-v24");
  const {operation: _operation, ...input} = f.step;
  assert.deepEqual(step.input, input);
  assert.equal(step.effect, "generate-local-images"); assert.equal(step.modelCalls, "required");
  assert.equal(step.loadsModel, true); assert.equal(step.writesImageAssets, false);
  assert.equal(step.generationApprovalRequired, true); assert.equal(step.explicitImportRequired, true);
  for (const key of ["checkpointBytes", "supplierTrust", "runtimeReadiness", "resourceAdmission"] as const) assert.equal(step[key], "not-checked");
  assert.doesNotMatch(JSON.stringify(f.parsed.preview), /"prompt"|"negativePrompt"|"path"|"approved"/);
  f.step.settings.width = 1024; f.step.checkpointReference.sha256 = "d".repeat(64);
  assert.equal(step.input.settings.width, 512); assert.equal(step.input.checkpointReference.sha256, "a".repeat(64));
});

test("both app approval channels reconstruct exact image effects and reject widened or missing claims", () => {
  const f = fixture();
  assert.equal(readDesktopPlanApprovalView(f.packet, f.selection), undefined);
  assert.equal(readManagedBrowserPlanApprovalValue(f.managed, f.packet), undefined);
  assert.deepEqual(readDesktopPlanApprovalView(f.packet, f.selection, f.caps), f.packet);
  assert.deepEqual(readManagedBrowserPlanApprovalValue(f.managed, f.packet, f.caps), f.packet);
  for (const patch of [{loadsModel: false}, {modelCalls: 0}, {writesImageAssets: true}, {explicitImportRequired: false},
    {generationApprovalRequired: false}, {checkpointBytes: "verified"}, {supplierTrust: "verified"},
    {runtimeReadiness: "ready"}, {resourceAdmission: "passed"}, {externalProviderCalls: "required"}, {approved: true}]) {
    const packet = {...f.packet, preview: {...f.packet.preview, steps: [{...f.packet.preview.steps[0], ...patch}]}};
    assert.equal(readDesktopPlanApprovalView(packet, f.selection, f.caps), undefined, JSON.stringify(patch));
    assert.equal(readManagedBrowserPlanApprovalValue(f.managed, packet, f.caps), undefined);
  }
  for (const field of ["checkpointBytes", "generationApprovalRequired", "explicitImportRequired", "modelCalls"]) {
    const step: Record<string, unknown> = {...f.packet.preview.steps[0]}; delete step[field];
    assert.equal(readDesktopPlanApprovalView({...f.packet, preview: {...f.packet.preview, steps: [step]}}, f.selection, f.caps), undefined);
  }
});

test("image plan wire retains trusted opt-in and every exact input changes the fingerprint", () => {
  const f = fixture(), wire = {version: HEADLESS_CONTRACT_VERSION, operation: "plan.submit",
    input: {...f.proposal, fingerprint: f.selection.fingerprint}};
  assert.equal(readHeadlessPlanReviewAgentRequest(wire, f.host).ok, false);
  assert.ok(readHeadlessPlanReviewAgentRequest(wire, f.host, f.caps).ok);
  for (const patch of [{name: "Another image"}, {promptDigest: "sha256:" + "d".repeat(64)},
    {negativePromptDigest: "sha256:" + "d".repeat(64)}, {settings: {...f.step.settings, numImages: 2}},
    {checkpointReference: {...f.step.checkpointReference, sha256: "d".repeat(64)}}]) {
    const changed = parseHeadlessBuildPlanProposal({...f.proposal, steps: [{...f.step, ...patch}]}, f.host, f.caps); assert.ok(changed.ok);
    assert.notEqual(hash(changed.preview), f.selection.fingerprint);
  }
});

test("mixed image plans retain order, original cross-step restrictions and separate publication decisions", () => {
  const f = fixture(), create = {operation: "systems.create", idempotencyKey: randomUUID(), name: "Support System",
    templateId: "reference.secured-data-review@1.0.0"};
  const mixed = parseHeadlessBuildPlanProposal({...f.proposal, steps: [create, f.step]}, f.host, f.caps); assert.ok(mixed.ok);
  assert.deepEqual(mixed.preview.steps.map(step => step.operation), ["systems.create", "models.generate-image"]);
  for (const steps of [[f.step, {...create, idempotencyKey: f.step.idempotencyKey}], Array(9).fill(f.step),
    [f.step, {operation: "systems.approve-release", idempotencyKey: randomUUID()}],
    [f.step, {operation: "systems.invoke-lifecycle", idempotencyKey: randomUUID()}]])
    assert.equal(parseHeadlessBuildPlanProposal({...f.proposal, steps}, f.host, f.caps).ok, false);
  const rename = {operation: "systems.rename", idempotencyKey: randomUUID(), name: "Renamed", systemId: "system.synthetic",
    baseRecordRevision: 1, baseRevisionId: "revision.1"};
  assert.equal(parseHeadlessBuildPlanProposal({...f.proposal, steps: [rename, f.step, {...rename, idempotencyKey: randomUUID()}]}, f.host, f.caps).ok, false);
});

test("image plan admission refuses foreign references, private values, active fields and stale host", () => {
  const f = fixture(), other = randomUUID(); assert.ok(isHeadlessHostIncarnationId(other));
  assert.deepEqual(parseHeadlessBuildPlanProposal(f.proposal, other, f.caps), {ok: false, code: "headless.host-changed"});
  for (const patch of [{checkpointReference: {...f.step.checkpointReference, workspaceId: "workspace.other"}},
    {checkpointReference: {...f.step.checkpointReference, updatedAt: "2026-11-28T00:00:00.000Z"}},
    {prompt: "Synthetic private input"}, {outputPath: "private"}, {approved: true}, {settings: {...f.step.settings, numImages: 9}}])
    assert.equal(parseHeadlessBuildPlanProposal({...f.proposal, steps: [{...f.step, ...patch}]}, f.host, f.caps).ok, false);
  let invoked = 0; const active = {...f.step}; Object.defineProperty(active, "promptDigest", {enumerable: true,
    get() {invoked++; throw Error("private");}});
  assert.equal(parseHeadlessBuildPlanProposal({...f.proposal, steps: [active]}, f.host, f.caps).ok, false); assert.equal(invoked, 0);
});
