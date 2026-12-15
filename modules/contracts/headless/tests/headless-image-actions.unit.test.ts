import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {HEADLESS_CONTRACT_VERSION, HEADLESS_MAX_BUILD_PLAN_STEPS, readHeadlessImageActionRequest, readHeadlessImageReadRequest,
  readHeadlessImageActionResult, readHeadlessImportedImageReference, readHeadlessPlanStepRequest, readHeadlessPlanStepResult,
  parseHeadlessReadRequest, type HeadlessImageReadRequest} from "..";
import {isHeadlessHostIncarnationId, HEADLESS_READ_OPERATIONS, HEADLESS_IMAGE_READ_OPERATIONS} from "..";
import {createWorkspaceId} from "../../workspace";

const rawHost = randomUUID(); assert.ok(isHeadlessHostIncarnationId(rawHost));
const host = rawHost, workspaceId = createWorkspaceId("workspace.image-wire"), taskId = randomUUID();
const version = HEADLESS_CONTRACT_VERSION;
const query: HeadlessImageReadRequest = {version, operation: "models.preview-image-inputs", input: {hostIncarnationId: host, workspaceId,
  modelRecordId: "model.image-wire", updatedAt: "2026-12-14T00:00:00.000Z", fileName: "image.safetensors"}};
const step = {hostIncarnationId: host, workspaceId, fingerprint: "a".repeat(64), approvalRevision: 2, step: 1};
const task = {hostIncarnationId: host, workspaceId, taskId};
const reference = {workspaceId, modelRecordId: "model.image-wire", updatedAt: "2026-12-14T00:00:00.000Z", fileName: "image.safetensors", byteLength: 100, sha256: "b".repeat(64)};
const verification = {localBytes: "sha256-current-local", header: "safetensors-header-inspected", supplier: "not-checked", runtimeReadiness: "not-checked", nativeCustody: "not-checked"};
const image = {index: 0, mediaType: "image/png", width: 64, height: 64, byteLength: 100, sha256: "c".repeat(64)};

test("image plan lookup is exact metadata and never a native held-job control", () => {
  const expected = {version, operation: "models.image-plan", input: {hostIncarnationId: host, workspaceId, fingerprint: "a".repeat(64), step: 1}} as const;
  assert.ok(readHeadlessImageReadRequest(expected, host).ok);
  assert.equal(readHeadlessImageActionRequest(expected, host).ok, false);
  assert.equal(parseHeadlessReadRequest(expected, host).ok, false);
  const value = {workspaceId, fingerprint: expected.input.fingerprint, step: 1, taskId, nativeCustody: "not-checked"};
  assert.ok(readHeadlessImageActionResult({ok: true, operation: expected.operation, value}, expected).ok);
  for (const patch of [{fingerprint: "b".repeat(64)}, {step: 2}, {workspaceId: "foreign"}, {nativeCustody: "proven"},
    {taskId: "guessed"}, {path: "private"}]) assert.equal(readHeadlessImageActionResult({ok: true, operation: expected.operation,
      value: {...value, ...patch}}, expected).ok, false);
  for (const patch of [{fingerprint: "bad"}, {step: 0}, {step: HEADLESS_MAX_BUILD_PLAN_STEPS + 1}, {taskId}, {approval: true}])
    assert.equal(readHeadlessImageReadRequest({...expected, input: {...expected.input, ...patch}}, host).ok, false);
});

test("the explicit image family decodes image reads while the unwired generic read family stays closed", () => {
  for (const operation of HEADLESS_IMAGE_READ_OPERATIONS) assert.equal((HEADLESS_READ_OPERATIONS as readonly string[]).includes(operation), false,
    "Unwired hosts must not inherit new advertised image operations.");
  for (const raw of [query, {version, operation: "models.image-task", input: task}, {version, operation: "models.review-images", input: task}]) {
    assert.ok(readHeadlessImageReadRequest(raw, host).ok); assert.equal(parseHeadlessReadRequest(raw, host).ok, false);
  }
  const cancel = {version, operation: "models.cancel-image", input: {...step, taskId}};
  assert.ok(readHeadlessImageActionRequest(cancel, host).ok); assert.equal(readHeadlessImageReadRequest(cancel, host).ok, false);
  assert.equal(parseHeadlessReadRequest(cancel, host).ok, false);
  assert.equal(readHeadlessImageActionRequest({...cancel, input: {...cancel.input, step: HEADLESS_MAX_BUILD_PLAN_STEPS + 1}}, host).ok, false);
});
test("source selection rejects extras, missing fields, unsafe names, timestamps and foreign hosts", () => {
  for (const patch of [{fileName: "../image.safetensors"}, {fileName: "image.ckpt"}, {fileName: "x..safetensors"}, {updatedAt: "yesterday"},
    {modelRecordId: "../model"}, {path: "private"}, {approved: true}, {workspaceId: ""}, {hostIncarnationId: randomUUID()}])
    assert.equal(readHeadlessImageActionRequest({...query, input: {...query.input, ...patch}}, host).ok, false);
  for (const field of Object.keys(query.input)) {const input = {...query.input} as Record<string, unknown>; delete input[field];
    assert.equal(readHeadlessImageActionRequest({...query, input}, host).ok, false);}
});
test("passive codecs never execute source getters and reject unknown operation/version", () => {
  let hooks = 0; const input = {...query.input}; Object.defineProperty(input, "fileName", {enumerable: true, get() {hooks++; return "image.safetensors";}});
  assert.equal(readHeadlessImageActionRequest({...query, input}, host).ok, false); assert.equal(hooks, 0);
  for (const patch of [{operation: "models.install-image"}, {version: "future"}, {approval: true}])
    assert.equal(readHeadlessImageActionRequest({...query, ...patch}, host).ok, false);
});
test("checkpoint replies correlate the exact model point and retain all explicit qualification limits", () => {
  const raw = {ok: true, operation: query.operation, value: {workspaceId, checkpointReference: reference, verification}};
  assert.ok(readHeadlessImageActionResult(raw, query).ok);
  for (const patch of [{fileName: "other.safetensors"}, {modelRecordId: "other"}, {workspaceId: "foreign"}, {updatedAt: "2026-12-13T00:00:00.000Z"},
    {sha256: "bad"}, {byteLength: -1}, {localPath: "private"}])
    assert.equal(readHeadlessImageActionResult({...raw, value: {...raw.value, checkpointReference: {...reference, ...patch}}}, query).ok, false);
  for (const patch of [{nativeCustody: "proven"}, {supplier: "trusted"}, {runtimeReadiness: "ready"}, {path: "private"}])
    assert.equal(readHeadlessImageActionResult({...raw, value: {...raw.value, verification: {...verification, ...patch}}}, query).ok, false);
});
test("status replies bound finite progress and refuse native data or foreign task identity", () => {
  const expected = {version, operation: "models.image-task", input: task} as const;
  const value = {workspaceId, taskId, status: "running", progress: {current: 1, total: 2, percent: 50}};
  assert.ok(readHeadlessImageActionResult({ok: true, operation: expected.operation, value}, expected).ok);
  for (const patch of [{taskId: randomUUID()}, {workspaceId: "foreign"}, {nativeRequestId: "private"}, {status: "ready"}, {progress: {}},
    {progress: {percent: NaN}}, {progress: {percent: 101}}, {progress: {current: 3, total: 2}}, {progress: {current: 1, path: "private"}}])
    assert.equal(readHeadlessImageActionResult({ok: true, operation: expected.operation, value: {...value, ...patch}}, expected).ok, false);
});
test("review replies retain ordered exact images and demand separate import approval", () => {
  const expected = {version, operation: "models.review-images", input: task} as const;
  const value = {workspaceId, taskId, reviewDigest: "sha256:" + "d".repeat(64), images: [image], importApprovalRequired: true};
  assert.ok(readHeadlessImageActionResult({ok: true, operation: expected.operation, value}, expected).ok);
  for (const patch of [{images: []}, {images: [image, image]}, {images: [{...image, index: 8}]}, {images: [{...image, path: "private"}]},
    {importApprovalRequired: false}, {reviewDigest: "bad"}, {prompt: "private"}])
    assert.equal(readHeadlessImageActionResult({ok: true, operation: expected.operation, value: {...value, ...patch}}, expected).ok, false);
});
test("cancellation is a bounded acknowledgement and never physical completion proof", () => {
  const expected = {version, operation: "models.cancel-image", input: {...step, taskId}} as const;
  const value = {workspaceId, taskId, status: "cancelled", cancelled: true, replayed: false, physicalCompletion: "not-proven"};
  assert.ok(readHeadlessImageActionResult({ok: true, operation: expected.operation, value}, expected).ok);
  for (const patch of [{physicalCompletion: "proven"}, {cancelled: "true"}, {replayed: 1}, {cleanup: true}])
    assert.equal(readHeadlessImageActionResult({ok: true, operation: expected.operation, value: {...value, ...patch}}, expected).ok, false);
});
test("private image text requires explicit support, is copied outside metadata bounds and excludes query/control mixtures", () => {
  const make = (transient: unknown) => ({version, operation: "plan.run-step", input: step, transient});
  assert.equal(readHeadlessPlanStepRequest(make({prompt: "private"}), host).ok, false);
  for (const transient of [{prompt: "x".repeat(10000)}, {prompt: "image", negativePrompt: ""}, {prompt: "image\nscene"}])
    assert.ok(readHeadlessPlanStepRequest(make(transient), host, {allowModelImageGeneration: true}).ok);
  for (const transient of [{prompt: " "}, {prompt: "x".repeat(10001)}, {prompt: "\ud800"}, {prompt: "image", contextQuery: "question"},
    {prompt: "image", extra: true}, {negativePrompt: "alone"}, {prompt: "image\u0000"}])
    assert.equal(readHeadlessPlanStepRequest(make(transient), host, {allowModelImageGeneration: true}).ok, false);
  assert.ok(readHeadlessPlanStepRequest(make({contextQuery: "question"}), host).ok);
});
test("generated/imported step replies require separate capability and safe exact references", () => {
  const generated = {ok: true, value: {...step, hostIncarnationId: undefined, workspaceId: undefined, kind: "started", operation: "models.generate-image", expiresAt: 2000, reference: {workspaceId, taskId}}};
  const base = {fingerprint: step.fingerprint, approvalRevision: 2, step: 1, expiresAt: 2000};
  const raw = {...generated, value: {...base, kind: "started", operation: "models.generate-image", reference: {workspaceId, taskId}}};
  assert.equal(readHeadlessPlanStepResult(raw, step).ok, false);
  assert.ok(readHeadlessPlanStepResult(raw, step, {allowLocalFileSave: false, allowModelImageGeneration: true}).ok);
  const saved = {workspaceId, taskId, reviewDigest: "sha256:" + "d".repeat(64), images: [{index: 0, assetId: "img-" + "e".repeat(64), artifactId: "artifacts/" + "e".repeat(64), mediaType: "image/png", source: "generated"}]};
  const imported = {ok: true, value: {...base, kind: "committed", operation: "models.import-images", reference: saved}};
  assert.equal(readHeadlessPlanStepResult(imported, step, {allowLocalFileSave: false, allowModelImageGeneration: true}).ok, false);
  assert.ok(readHeadlessPlanStepResult(imported, step, {allowLocalFileSave: false, allowModelImageImport: true}).ok);
  assert.equal(readHeadlessImportedImageReference({...saved, images: [saved.images[0], {...saved.images[0], index: 1}]}, workspaceId), undefined);
  assert.equal(readHeadlessImportedImageReference({...saved, path: "private"}, workspaceId), undefined);
});
