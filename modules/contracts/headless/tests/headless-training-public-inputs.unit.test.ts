import assert from "node:assert/strict";
import test from "node:test";
import {HEADLESS_CONTRACT_VERSION as version, isHeadlessHostIncarnationId, parseHeadlessReadRequest,
  readHeadlessModelTrainingInputsRequest, readHeadlessModelTrainingInputsResult} from "..";

const host = "11111111-1111-4111-8111-111111111111";
assert.ok(isHeadlessHostIncarnationId(host));
const request = () => ({version, operation: "models.preview-training-inputs", input: {hostIncarnationId: host, workspaceId: "workspace.synthetic",
  model: {modelRecordId: "model.synthetic", updatedAt: "2026-11-28T00:00:00.000Z"},
  dataset: {datasetId: "dataset.synthetic", versionId: "version.synthetic", versionDigest: "sha256:" + "a".repeat(64)}}});

test("public training-input read delegates the same closed detached metadata selection", () => {
  const raw = request(), parsed = readHeadlessModelTrainingInputsRequest(raw, host); assert.ok(parsed.ok);
  assert.deepEqual(parseHeadlessReadRequest(raw, host), parsed);
  raw.input.model.modelRecordId = "model.other"; assert.equal(parsed.request.input.model.modelRecordId, "model.synthetic");
  for (const change of [{path: "private"}, {approved: true}, {resourcePolicy: {}}, {training: {}}, {model: {modelRecordId: "model.synthetic"}}])
    assert.equal(parseHeadlessReadRequest({...request(), input: {...request().input, ...change}}, host).ok, false);
  let reads = 0;
  const active = {get version() {reads++; return version;}, operation: request().operation, input: request().input};
  assert.equal(parseHeadlessReadRequest(active, host).ok, false); assert.equal(reads, 0);
});

test("training-input reply failures are bounded and never leak supplier details", () => {
  const parsed = readHeadlessModelTrainingInputsRequest(request(), host); assert.ok(parsed.ok);
  for (const code of ["headless.forbidden", "headless.unavailable", "headless.stale", "headless.not-found"])
    assert.deepEqual(readHeadlessModelTrainingInputsResult({ok: false, code}, parsed.request.input), {ok: false, code});
  for (const raw of [{ok: false, code: "private"}, {ok: false, code: "headless.forbidden", error: "private"},
    {ok: true, operation: "models.training-task", value: {}}, {ok: true, operation: request().operation, value: {approved: true}}])
    assert.deepEqual(readHeadlessModelTrainingInputsResult(raw, parsed.request.input), {ok: false, code: "headless.unavailable"});
});
