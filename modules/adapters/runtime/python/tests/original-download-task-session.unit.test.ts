import assert from "node:assert/strict";
import test from "node:test";
import {captureOriginalModelDownloadTaskRequest, createOriginalModelDownloadTaskSession} from "../client/originalModelDownloadTaskSession";
import * as factories from "../client/originalTaskSession";
const runtime = {runtimeId: "python-sidecar", workerStartedAt: "2026-12-07T00:00:00.000Z"};
const request = () => ({requestId: "download:original", taskType: "ensure-model-download", payload: {
  provider: "transformers", modelId: "synthetic/model", revision: "a".repeat(40)}, metadata: {workspaceId: "workspace.1"}});

test("download has one fixed factory and captures only its bounded passive Model input", () => {
  assert.equal("createOriginalSession" in factories, false);
  assert.equal("createOriginalTaskSession" in factories, false);
  assert.equal(typeof factories.createOriginalModelDownloadTaskSession, "function");
  const raw = request(), captured = captureOriginalModelDownloadTaskRequest(raw);
  raw.payload.modelId = "synthetic/changed";
  assert.equal((captured.payload as any).modelId, "synthetic/model");
  assert.ok(Object.isFrozen(captured)); assert.ok(Object.isFrozen(captured.payload));
  for (const bad of [ {...request(), taskType: "train-model"}, {...request(), requestId: ".."},
    {...request(), originalCompletion: {}}, {...request(), purpose: "context"},
    ...[{provider: "other"}, {modelId: ""}, {modelId: "x".repeat(2049)}, {modelId: "bad\0id"},
      {revision: null}, {revision: "main"}, {sourceManifest: null}, {sourceTransfer: null},
      {sourceManifest: {}}, {sourceTransfer: {}}, {inferenceMode: 1}, {taskTags: [1]}, {artifactForm: false},
      {localPath: "/synthetic/ungranted"}].map(value => ({...request(), payload: {...request().payload, ...value}}))]) {
    assert.throws(() => captureOriginalModelDownloadTaskRequest(bad));
  }
});

test("download request capture executes no getter, proxy trap or serialization hook", () => {
  let effects = 0;
  const accessor = {...request(), payload: Object.defineProperty({}, "modelId", {enumerable: true, get() {effects++; return "path";}})};
  const proxy = new Proxy(request().payload, {ownKeys() {effects++; return [];}});
  const hook = {...request().payload, toJSON() {effects++; return {};}};
  const cyclic: any = request(); cyclic.payload.self = cyclic;
  for (const raw of [accessor, {...request(), payload: proxy}, {...request(), payload: hook}, cyclic])
    assert.throws(() => captureOriginalModelDownloadTaskRequest(raw));
  assert.equal(effects, 0);
});

test("original download keeps one issue, exact native proof and unread-result custody separate", async () => {
  let native = false, released = false, starts = 0;
  let issue: any;
  const session = createOriginalModelDownloadTaskSession(runtime, () => {}, async (endpoint, body: any, dispatch) => {
    if (endpoint === "/tasks/start") {
      dispatch!(); issue = body; starts++;
      return {ok: true, payload: {requestId: body.requestId, taskType: body.taskType, accepted: true, status: "running",
        metadata: {...body.metadata, runtimeId: runtime.runtimeId}}};
    }
    assert.match(endpoint, /\/download\/(read|cancel|completion)$/);
    assert.equal(body.token, issue.originalCompletion.token);
    if (endpoint.endsWith("/read")) return {ok: true, payload: {requestId: body.requestId, taskType: "ensure-model-download", status: "succeeded",
      data: {provider: "transformers", modelId: "synthetic/model", downloaded: true, fromCache: false}, metadata: {workspaceId: body.workspaceId, runtimeId: runtime.runtimeId}}};
    if (endpoint.endsWith("/cancel")) return {ok: true, payload: {requestId: body.requestId, taskType: "ensure-model-download", status: "running", cancelled: false}};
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

test("physical download completion retains the native row until its result reaches the original receiver", async () => {
  let released = false, issue: any, starts = 0;
  const task = createOriginalModelDownloadTaskSession(runtime, () => {}, async (endpoint, body: any, dispatch) => {
    if (endpoint === "/tasks/start") {
      dispatch!(); starts++; issue = body;
      assert.equal(body.originalCompletion.version, "original-model-download-completion-v1");
      return {ok: true, payload: {requestId: body.requestId, taskType: body.taskType, accepted: true, status: "running",
        metadata: {...body.metadata, runtimeId: runtime.runtimeId}}};
    }
    assert.equal(body.token, issue.originalCompletion.token);
    if (endpoint.endsWith("/read")) {
      assert.equal(released, false);
      return {ok: true, payload: {requestId: body.requestId, taskType: "ensure-model-download", status: "succeeded",
        data: {provider: "transformers", modelId: "synthetic/model", downloaded: true, fromCache: true},
        metadata: {workspaceId: body.workspaceId, runtimeId: runtime.runtimeId}}};
    }
    const {release, ...binding} = body; if (release) released = true;
    return {ok: true, payload: {...binding, settled: true, released}};
  }).prepare(request());
  await task.start(); assert.equal(await task.refreshSettlement(), true); assert.equal(released, false);
  assert.equal((await task.read()).status, "succeeded"); assert.equal(released, true); assert.equal(starts, 1);
});
