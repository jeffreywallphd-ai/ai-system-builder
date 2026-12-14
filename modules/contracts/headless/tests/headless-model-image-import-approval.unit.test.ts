import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import test from "node:test";
import {createWorkspaceId} from "../../workspace";
import {HEADLESS_CONTRACT_VERSION as version, isHeadlessHostIncarnationId, parseHeadlessBuildPlanProposal,
  readDesktopPlanApprovalView, readManagedBrowserPlanApprovalValue, readHeadlessPlanReviewAgentRequest} from "..";

function fixture() {
  const host = randomUUID(); assert.ok(isHeadlessHostIncarnationId(host));
  const workspaceId = createWorkspaceId("workspace.image-import-approval");
  const image = (index: number) => ({index, mediaType: "image/png", width: 64, height: 128, byteLength: 1234, sha256: "a".repeat(64)});
  const step = {operation: "models.import-images", idempotencyKey: randomUUID(), name: "Product images", taskId: randomUUID(),
    reviewDigest: "sha256:" + "b".repeat(64), images: [image(0), image(2)]};
  const proposal = {hostIncarnationId: host, workspaceId, steps: [step]}, caps = {allowLocalFileSave: false, allowModelImageImport: true};
  const parsed = parseHeadlessBuildPlanProposal(proposal, host, caps); assert.ok(parsed.ok);
  const fingerprint = hash(parsed.preview), selection = {workspaceId, registeredClientId: randomUUID(), fingerprint};
  const packet = {selection, viewId: randomUUID(), preview: parsed.preview, state: {fingerprint, revision: 1, stepCount: 1,
    approvedSteps: 0, expiresAt: Date.now() + 60000, status: "pending" as const}};
  const managed = {operation: "open" as const, selection,
    document: {hostIncarnationId: host, workspaceId, windowId: randomUUID(), uiIncarnationId: randomUUID()}};
  return {host, workspaceId, image, step, proposal, caps, parsed, fingerprint, selection, packet, managed};
}
const hash = (raw: unknown) => createHash("sha256").update(JSON.stringify(raw)).digest("hex");

test("import plans require their own trusted capability through both approval channels and the wire", () => {
  const f = fixture(), generation = {allowLocalFileSave: false, allowModelImageGeneration: true};
  const wire = {version, operation: "plan.submit", input: {...f.proposal, fingerprint: f.fingerprint}};
  assert.equal(parseHeadlessBuildPlanProposal(f.proposal, f.host).ok, false);
  assert.equal(parseHeadlessBuildPlanProposal(f.proposal, f.host, generation).ok, false);
  assert.equal(readDesktopPlanApprovalView(f.packet, f.selection, generation), undefined);
  assert.equal(readManagedBrowserPlanApprovalValue(f.managed, f.packet, generation), undefined);
  assert.equal(readHeadlessPlanReviewAgentRequest(wire, f.host, generation).ok, false);
  assert.ok(readDesktopPlanApprovalView(f.packet, f.selection, f.caps));
  assert.ok(readManagedBrowserPlanApprovalValue(f.managed, f.packet, f.caps));
  assert.ok(readHeadlessPlanReviewAgentRequest(wire, f.host, f.caps).ok);
  let hooks = 0;
  const active = Object.defineProperty({allowLocalFileSave: false}, "allowModelImageImport", {enumerable: true, get() {hooks++; return true;}});
  const inherited = Object.assign(Object.create({allowModelImageImport: true}), {allowLocalFileSave: false});
  for (const caps of [active, inherited, {...f.caps, allowModelImageImport: false}]) {
    assert.equal(parseHeadlessBuildPlanProposal(f.proposal, f.host, caps).ok, false);
    assert.equal(readDesktopPlanApprovalView(f.packet, f.selection, caps), undefined);
    assert.equal(readManagedBrowserPlanApprovalValue(f.managed, f.packet, caps), undefined);
    assert.equal(readHeadlessPlanReviewAgentRequest(wire, f.host, caps).ok, false);
  }
  assert.equal(hooks, 0);
  assert.equal(parseHeadlessBuildPlanProposal({...f.proposal, allowModelImageImport: true}, f.host, f.caps).ok, false);
});

test("exact import preview preserves image facts and refuses widened or missing effects in both channels", () => {
  const f = fixture(); assert.equal(f.parsed.preview.version, "aisb-build-plan-preview-v25");
  const step = f.parsed.preview.steps[0]; assert.equal(step.operation, "models.import-images");
  if (step.operation !== "models.import-images") throw Error("Missing import step");
  assert.deepEqual(step.input.images, f.step.images); assert.equal(step.importApprovalRequired, true);
  for (const patch of [{modelCalls: "required"}, {externalProviderCalls: 1}, {loadsModel: true}, {writesImageAssets: false},
    {createsNewImages: false}, {keepsGeneratedFiles: false}, {importApprovalRequired: false}, {originalBytes: "verified"},
    {taskLineage: "verified"}, {nativeCustody: "verified"}, {approved: true}]) {
    const packet: unknown = {...f.packet, preview: {...f.packet.preview, steps: [{...step, ...patch}]}};
    assert.equal(readDesktopPlanApprovalView(packet, f.selection, f.caps), undefined, JSON.stringify(patch));
    assert.equal(readManagedBrowserPlanApprovalValue(f.managed, packet, f.caps), undefined);
  }
  for (const field of ["originalBytes", "createsNewImages", "keepsGeneratedFiles", "taskLineage", "nativeCustody", "importApprovalRequired"]) {
    const incomplete: any = {...step}; delete incomplete[field];
    assert.equal(readDesktopPlanApprovalView({...f.packet, preview: {...f.packet.preview, steps: [incomplete]}}, f.selection, f.caps), undefined);
  }
  f.step.images[0].sha256 = "d".repeat(64); assert.equal(step.input.images[0].sha256, "a".repeat(64));
});

test("selected image changes require a different exact decision fingerprint", () => {
  const f = fixture();
  for (const patch of [{name: "Different images"}, {taskId: randomUUID()}, {reviewDigest: "sha256:" + "c".repeat(64)},
    {images: [f.image(0)]}, ...[{width: 256}, {height: 256}, {sha256: "c".repeat(64)}, {byteLength: 4321}, {index: 1}]
      .map(image => ({images: [{...f.image(0), ...image}, f.image(2)]}))]) {
    const other = parseHeadlessBuildPlanProposal({...f.proposal, steps: [{...f.step, ...patch}]}, f.host, f.caps); assert.ok(other.ok);
    assert.notEqual(hash(other.preview), f.fingerprint);
  }
});

test("import plans reject ambiguous overlapping images, duplicate operation keys and mixed generation or publication", () => {
  const f = fixture();
  for (const next of [{...f.step}, {...f.step, idempotencyKey: randomUUID()},
    {...f.step, idempotencyKey: randomUUID(), reviewDigest: "sha256:" + "c".repeat(64)},
    {operation: "models.generate-image", idempotencyKey: randomUUID()},
    {operation: "systems.approve-release", idempotencyKey: randomUUID()}, {operation: "systems.invoke-lifecycle", idempotencyKey: randomUUID()}])
    assert.equal(parseHeadlessBuildPlanProposal({...f.proposal, steps: [f.step, next]}, f.host, {...f.caps, allowModelImageGeneration: true}).ok, false);
  const disjoint = {...f.step, idempotencyKey: randomUUID(), images: [f.image(1)]};
  assert.ok(parseHeadlessBuildPlanProposal({...f.proposal, steps: [f.step, disjoint]}, f.host, f.caps).ok);
  assert.equal(parseHeadlessBuildPlanProposal({...f.proposal, steps: Array.from({length: 9}, () => ({...f.step, idempotencyKey: randomUUID(), taskId: randomUUID()}))}, f.host, f.caps).ok, false);
});

test("import extension preserves older preview bytes, ordering and existing cross-step restrictions", () => {
  const f = fixture(), create = {operation: "systems.create", idempotencyKey: randomUUID(), name: "Support System", templateId: "reference.secured-data-review@1.0.0"};
  const ordinary = {...f.proposal, steps: [create]};
  assert.equal(JSON.stringify(parseHeadlessBuildPlanProposal(ordinary, f.host, f.caps)), JSON.stringify(parseHeadlessBuildPlanProposal(ordinary, f.host)));
  const mixed = parseHeadlessBuildPlanProposal({...f.proposal, steps: [create, f.step]}, f.host, f.caps); assert.ok(mixed.ok);
  assert.deepEqual(mixed.requests.map(row => row.operation), ["systems.create", "models.import-images"]);
  const rename = {operation: "systems.rename", idempotencyKey: randomUUID(), name: "Renamed", systemId: "system.synthetic", baseRecordRevision: 1, baseRevisionId: "revision.1"};
  assert.equal(parseHeadlessBuildPlanProposal({...f.proposal, steps: [rename, f.step, {...rename, idempotencyKey: randomUUID()}]}, f.host, f.caps).ok, false);
});

test("import plan admission refuses private, foreign, stale and active selection data", () => {
  const f = fixture(), other = randomUUID(); assert.ok(isHeadlessHostIncarnationId(other));
  assert.deepEqual(parseHeadlessBuildPlanProposal(f.proposal, other, f.caps), {ok: false, code: "headless.host-changed"});
  for (const patch of [{workspaceId: "workspace.foreign"}, {hostIncarnationId: other}, {fileName: "private"}, {prompt: "private"},
    {approved: true}, {images: [{...f.image(0), storageKey: "private"}]}])
    assert.equal(parseHeadlessBuildPlanProposal({...f.proposal, steps: [{...f.step, ...patch}]}, f.host, f.caps).ok, false);
  let calls = 0; const active = {...f.step}; Object.defineProperty(active, "images", {enumerable: true, get() {calls++; return [];} });
  assert.equal(parseHeadlessBuildPlanProposal({...f.proposal, steps: [active]}, f.host, f.caps).ok, false); assert.equal(calls, 0);
});
