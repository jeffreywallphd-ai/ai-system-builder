import assert from "node:assert/strict";
import test from "node:test";
import {captureOriginalValidationTaskRequest, createOriginalValidationTaskSession} from "../client/originalValidationTaskSession";
import * as factories from "../client/originalTaskSession";
const runtime = {runtimeId: "python-sidecar", workerStartedAt: "2026-12-07T00:00:00.000Z"};
const request = () => ({requestId: "validation:original", taskType: "validate-model", payload: {
  modelRecordId: "model.1", modelPath: "/synthetic/registered-model", validationStrictness: "publish"}, metadata: {workspaceId: "workspace.1"}});

test("validation has one fixed factory and captures only its bounded passive Model input", () => {
  assert.equal("createOriginalSession" in factories, false);
  assert.equal("createOriginalTaskSession" in factories, false);
  assert.equal(typeof factories.createOriginalValidationTaskSession, "function");
  const raw = request(), captured = captureOriginalValidationTaskRequest(raw);
  raw.payload.modelPath = "/synthetic/changed";
  assert.equal((captured.payload as any).modelPath, "/synthetic/registered-model");
  assert.ok(Object.isFrozen(captured)); assert.ok(Object.isFrozen(captured.payload));
  for (const bad of [ {...request(), taskType: "train-model"}, {...request(), requestId: ".."},
    {...request(), originalCompletion: {}}, {...request(), purpose: "context"},
    {...request(), payload: {...request().payload, reportOutputDirectory: "/synthetic/ungranted"}},
    {...request(), payload: {...request().payload, modelPath: "x".repeat(2049)}},
    {...request(), payload: {...request().payload, modelPath: "bad\0path"}},
    {...request(), payload: {...request().payload, expectedLoRA: "true"}},
    {...request(), payload: {...request().payload, validationStrictness: "custom"}}]) {
    assert.throws(() => captureOriginalValidationTaskRequest(bad));
  }
});

test("validation request capture executes no getter, proxy trap or serialization hook", () => {
  let effects = 0;
  const accessor = {...request(), payload: Object.defineProperty({}, "modelPath", {enumerable: true, get() {effects++; return "path";}})};
  const proxy = new Proxy(request().payload, {ownKeys() {effects++; return [];}});
  const hook = {...request().payload, toJSON() {effects++; return {};}};
  const cyclic: any = request(); cyclic.payload.self = cyclic;
  for (const raw of [accessor, {...request(), payload: proxy}, {...request(), payload: hook}, cyclic])
    assert.throws(() => captureOriginalValidationTaskRequest(raw));
  assert.equal(effects, 0);
});

test("original validation keeps one issue, exact native proof and unread-result custody separate", async () => {
  let native = false, released = false, starts = 0;
  let issue: any;
  const session = createOriginalValidationTaskSession(runtime, () => {}, async (endpoint, body: any, dispatch) => {
    if (endpoint === "/tasks/start") {
      dispatch!(); issue = body; starts++;
      return {ok: true, payload: {requestId: body.requestId, taskType: body.taskType, accepted: true, status: "running",
        metadata: {...body.metadata, runtimeId: runtime.runtimeId}}};
    }
    assert.match(endpoint, /\/validation\/(read|cancel|completion)$/);
    assert.equal(body.token, issue.originalCompletion.token);
    if (endpoint.endsWith("/read")) return {ok: true, payload: {requestId: body.requestId, taskType: "validate-model", status: "succeeded",
      data: {modelRecordId: "model.1", status: "valid"}, metadata: {workspaceId: body.workspaceId, runtimeId: runtime.runtimeId}}};
    if (endpoint.endsWith("/cancel")) return {ok: true, payload: {requestId: body.requestId, taskType: "validate-model", status: "running", cancelled: false}};
    const {release, ...binding} = body; if (release && native) released = true;
    return {ok: true, payload: {...binding, settled: native, released}};
  });
  const task = session.prepare(request());
  assert.throws(() => session.prepare(request()));
  assert.equal((await task.start()).kind, "accepted");
  assert.equal((await task.read()).status, "succeeded");
  assert.equal(task.isSettled(), false); assert.equal(await task.refreshSettlement(), false);
  native = true;
  assert.equal(await task.refreshSettlement(), true); assert.equal(task.isSettled(), true);
  assert.equal(released, true); assert.equal(starts, 1);
  await assert.rejects(task.start());
});
