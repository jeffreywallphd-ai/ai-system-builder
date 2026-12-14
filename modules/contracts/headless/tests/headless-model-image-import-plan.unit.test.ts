import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import test from "node:test";
import {createWorkspaceId} from "../../workspace";
import {HEADLESS_CONTRACT_VERSION as version, isHeadlessHostIncarnationId, parseHeadlessBuildPlanProposal, parseHeadlessReadRequest,
  readHeadlessPlanStepRequest, readHeadlessModelImagePlanRequest, readHeadlessModelImageImportPlanRequest,
  projectHeadlessModelImageImportPlanStep} from "..";

function fixture() {
  const host = randomUUID(); assert.ok(isHeadlessHostIncarnationId(host));
  const image = (index: number) => ({index, mediaType: "image/png", width: 64, height: 512, byteLength: 1234, sha256: "a".repeat(64)});
  const request = {version, operation: "models.import-images", input: {hostIncarnationId: host,
    workspaceId: createWorkspaceId("workspace.image-import"), idempotencyKey: randomUUID(), name: "Product images",
    taskId: randomUUID(), reviewDigest: "sha256:" + "b".repeat(64), images: [image(0), image(2)]}};
  return {host, request, image};
}
const digest = (raw: unknown) => createHash("sha256").update(JSON.stringify(raw)).digest("hex");

test("exact image import captures a detached immutable selected set and safe permission description", () => {
  const f = fixture(), decoded = readHeadlessModelImageImportPlanRequest(f.request, f.host); assert.ok(decoded.ok);
  assert.deepEqual(decoded.request, f.request);
  const step = projectHeadlessModelImageImportPlanStep(decoded.request);
  for (const value of [decoded.request, decoded.request.input, decoded.request.input.images, ...decoded.request.input.images, step, step.input]) assert.ok(Object.isFrozen(value));
  f.request.input.images[0].sha256 = "c".repeat(64); f.request.input.images.push(f.image(4)); f.request.input.name = "Changed";
  assert.equal(step.input.images[0].sha256, "a".repeat(64)); assert.equal(step.input.images.length, 2); assert.equal(step.input.name, "Product images");
  assert.deepEqual({...step, input: undefined}, {operation: "models.import-images", input: undefined, effect: "import-reviewed-local-images",
    externalProviderCalls: 0, modelCalls: 0, loadsModel: false, writesImageAssets: true, createsNewImages: true, keepsGeneratedFiles: true,
    importApprovalRequired: true, originalBytes: "not-checked", taskLineage: "not-checked", nativeCustody: "not-checked"});
  assert.equal("hostIncarnationId" in step.input, false); assert.equal("workspaceId" in step.input, false);
  assert.doesNotMatch(JSON.stringify(step), /"(?:path|fileName|prompt|negativePrompt|approved|artifactId|storageKey)"/);
});

test("generation opt-in and consent cannot admit standalone image import through public contracts", () => {
  const f = fixture(), caps = {allowLocalFileSave: false, allowModelImageGeneration: true};
  assert.equal(readHeadlessModelImagePlanRequest(f.request, f.host).ok, false);
  assert.equal(parseHeadlessReadRequest(f.request, f.host).ok, false);
  assert.equal(readHeadlessPlanStepRequest(f.request, f.host).ok, false);
  const {operation, input: {hostIncarnationId, workspaceId, ...input}} = f.request;
  assert.equal(parseHeadlessBuildPlanProposal({hostIncarnationId, workspaceId, steps: [{operation, ...input}]}, f.host, caps).ok, false);
});

test("each selected image fact and exact target participates in the later decision fingerprint", () => {
  const f = fixture(), baseline = readHeadlessModelImageImportPlanRequest(f.request, f.host); assert.ok(baseline.ok);
  const hash = digest(projectHeadlessModelImageImportPlanStep(baseline.request));
  for (const patch of [{name: "Different"}, {taskId: randomUUID()}, {idempotencyKey: randomUUID()}, {reviewDigest: "sha256:" + "c".repeat(64)},
    ...[{index: 1}, {width: 128}, {height: 256}, {byteLength: 4321}, {sha256: "c".repeat(64)}]
      .map(image => ({images: [{...f.image(0), ...image}, f.image(2)]})), {images: [f.image(0)]}]) {
    const result = readHeadlessModelImageImportPlanRequest({...f.request, input: {...f.request.input, ...patch}}, f.host); assert.ok(result.ok);
    assert.notEqual(digest(projectHeadlessModelImageImportPlanStep(result.request)), hash);
  }
});

test("import accepts exact existing format ceilings and eight ordered images without promising admission", () => {
  const f = fixture(); f.request.input.images = Array.from({length: 8}, (_, index) => ({...f.image(index), width: 4096, height: 4096, byteLength: 512 * 1024 * 1024}));
  const result = readHeadlessModelImageImportPlanRequest(f.request, f.host); assert.ok(result.ok);
  assert.equal(result.request.input.images.length, 8);
  f.request.input.images = [{...f.image(-0), byteLength: 57}];
  const zero = readHeadlessModelImageImportPlanRequest(f.request, f.host); assert.ok(zero.ok); assert.equal(Object.is(zero.request.input.images[0].index, -0), false);
});

for (const [field, values] of Object.entries({index: [-1, 8, 0.1, "0", undefined], mediaType: ["image/jpeg", "Image/PNG", null],
  width: [63, 4097, 64.1, "64"], height: [0, 4097, 64.1], byteLength: [56, 512 * 1024 * 1024 + 1, 57.1, Infinity, "1234"],
  sha256: ["a".repeat(63), "A".repeat(64), "sha256:" + "a".repeat(64), undefined]})) {
  test(`image import rejects unsafe ${field} and missing facts`, () => {
    const f = fixture();
    for (const value of values) assert.equal(readHeadlessModelImageImportPlanRequest({...f.request,
      input: {...f.request.input, images: [{...f.image(0), [field]: value}]}}, f.host).ok, false);
    const missing: any = f.image(0); delete missing[field];
    assert.equal(readHeadlessModelImageImportPlanRequest({...f.request, input: {...f.request.input, images: [missing]}}, f.host).ok, false);
  });
}

test("import refuses absent, duplicate, unordered, sparse and oversized selections", () => {
  const f = fixture(), sparse = Array(1);
  for (const images of [undefined, null, [], [f.image(0), f.image(0)], [f.image(2), f.image(0)], sparse, Array.from({length: 9}, (_, n) => f.image(n))])
    assert.equal(readHeadlessModelImageImportPlanRequest({...f.request, input: {...f.request.input, images}}, f.host).ok, false);
});

test("exact import target refuses malformed identities, digest, version, operation and names", () => {
  const f = fixture();
  for (const field of Object.keys(f.request.input)) {
    const input: any = {...f.request.input}; delete input[field];
    assert.equal(readHeadlessModelImageImportPlanRequest({...f.request, input}, f.host).ok, false, field);
  }
  for (const patch of [{hostIncarnationId: "bad"}, {workspaceId: ""}, {taskId: "task.local"}, {idempotencyKey: "key"},
    {reviewDigest: "a".repeat(64)}, {reviewDigest: "sha256:" + "A".repeat(64)}, {name: " a"}, {name: ""}, {name: "a".repeat(161)},
    {name: "C:/private"}, {name: "Bearer synthetic"}, {name: "sk-proj-" + "x".repeat(32)}, {name: "Line\nbreak"}])
    assert.equal(readHeadlessModelImageImportPlanRequest({...f.request, input: {...f.request.input, ...patch}}, f.host).ok, false);
  for (const patch of [{version: "future"}, {operation: "models.generate-image"}, {input: undefined}, {approval: true}])
    assert.equal(readHeadlessModelImageImportPlanRequest({...f.request, ...patch}, f.host).ok, false);
  const other = randomUUID(); assert.ok(isHeadlessHostIncarnationId(other));
  assert.deepEqual(readHeadlessModelImageImportPlanRequest(f.request, other), {ok: false, code: "headless.host-changed"});
  assert.deepEqual(readHeadlessModelImageImportPlanRequest(f.request, "bad" as typeof f.host), {ok: false, code: "headless.invalid-request"});
});

test("private paths, bytes, authority and native fields cannot enter import selection or target", () => {
  const f = fixture();
  for (const field of ["prompt", "negativePrompt", "fileName", "subfolder", "storageKey", "artifactId", "contentBase64", "approved", "principalId", "nativeRequestId", "permission"]) {
    for (const input of [{...f.request.input, [field]: "synthetic"}, {...f.request.input, images: [{...f.image(0), [field]: "synthetic"}]}])
      assert.equal(readHeadlessModelImageImportPlanRequest({...f.request, input}, f.host).ok, false, field);
  }
});

test("active, cyclic, inherited and extra array properties cannot run hooks or become exact import data", () => {
  const f = fixture(); let hooks = 0;
  const active = {...f.image(0)}; Object.defineProperty(active, "sha256", {enumerable: true, get() {hooks++; return "a".repeat(64);}});
  assert.equal(readHeadlessModelImageImportPlanRequest({...f.request, input: {...f.request.input, images: [active]}}, f.host).ok, false);
  const images: any = [f.image(0)]; images.toJSON = () => {hooks++; return [];};
  assert.equal(readHeadlessModelImageImportPlanRequest({...f.request, input: {...f.request.input, images}}, f.host).ok, false);
  const cyclic: any = {...f.request.input}; cyclic.images = [cyclic];
  const inherited = Object.assign(Object.create({approved: true}), f.request.input);
  const symbolic = {...f.request.input, [Symbol("hidden")]: true};
  for (const input of [cyclic, inherited, symbolic]) assert.equal(readHeadlessModelImageImportPlanRequest({...f.request, input}, f.host).ok, false);
  assert.equal(hooks, 0);
});
