import assert from "node:assert/strict";
import test from "node:test";
import {captureOriginalOrdinaryTrainingTaskRequest, createOriginalOrdinaryTrainingTaskSession} from "../client/originalOrdinaryTrainingTaskSession";
import * as factories from "../client/originalTaskSession";
const runtime = {runtimeId: "python-sidecar", workerStartedAt: "2026-12-08T00:00:00.000Z"};
const request = () => ({requestId: "training:original", taskType: "train-model", payload: {
  trainingTask: "llm-instruction", baseModel: {provider: "transformers", localPath: "/synthetic/model", inferenceMode: "causal"},
  datasets: [{artifactId: "dataset.1", splitRole: "train", format: "jsonl", path: "/synthetic/data.jsonl"}],
  method: "lora", commonParameters: {maxSteps: 1, seed: 7}, advancedParameters: {lora: {rank: 2}},
  output: {outputModelName: "synthetic-trained", localOutputDirectory: "/synthetic/output"},
  validation: {enabled: false}, runMetadata: {source: "synthetic-test"}}, metadata: {workspaceId: "workspace.1"}});

test("ordinary training snapshots the normal DTO without selecting the private reviewed-training channel", () => {
  assert.equal("createOriginalSession" in factories, false);
  const raw = request(), snapshot = captureOriginalOrdinaryTrainingTaskRequest(raw);
  raw.payload.commonParameters.seed = 99; raw.payload.baseModel.localPath = "/synthetic/changed";
  assert.equal((snapshot.payload as any).commonParameters.seed, 7);
  assert.equal((snapshot.payload as any).baseModel.localPath, "/synthetic/model");
  assert.ok(Object.isFrozen(snapshot)); assert.ok(Object.isFrozen((snapshot.payload as any).datasets[0]));
  for (const method of ["lora", "qlora", "full-finetune"])
    assert.equal((captureOriginalOrdinaryTrainingTaskRequest({...request(), payload: {...request().payload, method}}).payload as any).method, method);
  for (const bad of [{...request(), taskType: "ensure-model-download"}, {...request(), requestId: ".."},
    {...request(), originalCompletion: {}}, {...request(), purpose: "training"},
    ...[{sourceTransfer: {}}, {approvedLocal: {}}, {method: "other"}, {datasets: [{}]}, {baseModel: null},
      {output: []}, {commonParameters: true}, {runMetadata: "other"}, {trainingTask: 1}]
      .map(payload => ({...request(), payload: {...request().payload, ...payload}}))])
    assert.throws(() => captureOriginalOrdinaryTrainingTaskRequest(bad));
});

test("ordinary training capture never executes input getters, proxies or serialization hooks", () => {
  let calls = 0;
  const accessor = Object.defineProperty({}, "baseModel", {enumerable: true, get() {calls++; return {};}});
  const proxy = new Proxy(request().payload, {ownKeys() {calls++; return [];}});
  const cyclic: any = request(); cyclic.payload.loop = cyclic;
  for (const raw of [{...request(), payload: accessor}, {...request(), payload: proxy}, cyclic,
    {...request(), payload: {...request().payload, toJSON() {calls++; return {};}}}])
    assert.throws(() => captureOriginalOrdinaryTrainingTaskRequest(raw));
  assert.equal(calls, 0);
});

function fixture() {
  let settled = false, released = false, starts = 0, issue: any;
  let hook: ((endpoint: string, body: any) => Promise<void> | void) | undefined;
  let changes: object = {};
  const session = createOriginalOrdinaryTrainingTaskSession(runtime, () => {}, async (endpoint, body: any, dispatch) => {
    await hook?.(endpoint, body);
    if (endpoint === "/tasks/start") {
      dispatch!(); starts++; issue = body;
      assert.equal(body.originalCompletion.version, "original-training-completion-v1");
      assert.equal(body.originalCompletion.taskType, "train-model");
      assert.equal(body.payload.method, "lora"); assert.equal("profile" in body, false);
      return {ok: true, payload: {requestId: body.requestId, taskType: "train-model", accepted: true, status: "running",
        metadata: {workspaceId: body.metadata.workspaceId, runtimeId: runtime.runtimeId}}};
    }
    assert.match(endpoint, /\/training\/(read|cancel|completion)$/);
    assert.equal(body.token, issue.originalCompletion.token); assert.equal(body.taskType, "train-model");
    if (endpoint.endsWith("/read")) return {ok: true, payload: {requestId: body.requestId, taskType: "train-model", status: "succeeded",
      data: {runId: body.requestId, status: "succeeded"}, metadata: {workspaceId: body.workspaceId, runtimeId: runtime.runtimeId}}};
    if (endpoint.endsWith("/cancel")) return {ok: true, payload: {requestId: body.requestId, taskType: "train-model", status: "running",
      cancelled: false, metadata: {runtimeId: runtime.runtimeId}}};
    const {release, ...binding} = body; if (release && settled) released = true;
    return {ok: true, payload: {...binding, settled, released, ...changes}};
  });
  return {session, finish() {settled = true;}, released: () => released, starts: () => starts,
    change(value: object) {changes = value;}, hook(value: typeof hook) {hook = value;}};
}

test("terminal training data and refused running cancellation cannot settle the original model execution", async () => {
  const f = fixture(), task = f.session.prepare(request());
  assert.throws(() => f.session.prepare(request()));
  assert.equal((await task.start()).kind, "accepted");
  assert.equal((await task.cancel()).cancelled, false);
  assert.equal((await task.read()).status, "succeeded");
  assert.equal(await task.refreshSettlement(), false); assert.equal(task.isSettled(), false);
  f.finish(); assert.equal(await task.refreshSettlement(), true);
  assert.equal(task.isSettled(), true); assert.equal(f.released(), true); assert.equal(f.starts(), 1);
  await assert.rejects(task.start());
});

test("original physical training completion keeps the result row until original receiver reads terminal data", async () => {
  const f = fixture(), task = f.session.prepare(request()); await task.start(); f.finish();
  assert.equal(await task.refreshSettlement(), true); assert.equal(f.released(), false);
  await task.read(); assert.equal(f.released(), true); assert.equal(f.starts(), 1);
});

test("wrong training family, task, workspace, nonce or incarnation cannot supply native completion", async () => {
  for (const change of [{version: "original-model-download-completion-v1"}, {taskType: "validate-model"},
    {requestId: "foreign"}, {workspaceId: "workspace.2"}, {token: "foreign"}, {runtimeId: "other"},
    {workerStartedAt: "2026-01-01T00:00:00.000Z"}, {extra: true}, {settled: false, released: true}]) {
    const f = fixture(), task = f.session.prepare(request()); await task.start(); f.finish(); f.change(change);
    await assert.rejects(task.refreshSettlement()); assert.equal(task.isSettled(), false);
  }
});

test("a pending original read frame retains training custody after native completion", async () => {
  const f = fixture(), task = f.session.prepare(request()); await task.start();
  let entered!: () => void, release!: () => void;
  const ready = new Promise<void>(r => {entered = r;}), held = new Promise<void>(r => {release = r;});
  f.hook(async endpoint => {if (endpoint.endsWith("/read")) {entered(); await held;}});
  const reading = task.read(); await ready; f.finish();
  assert.equal(await task.refreshSettlement(), true); assert.equal(task.isSettled(), false);
  release(); await reading; assert.equal(task.isSettled(), true);
});

test("an uncertain dispatched training start cannot repeat or adopt another job", async () => {
  let starts = 0, selection: any;
  const task = createOriginalOrdinaryTrainingTaskSession(runtime, () => {}, async (endpoint, body: any, dispatch) => {
    if (endpoint === "/tasks/start") {dispatch!(); starts++; selection = body.originalCompletion; throw new Error("synthetic lost reply");}
    assert.equal(body.token, selection.token); assert.equal(body.taskType, "train-model");
    const {release, ...binding} = body;
    return {ok: true, payload: {...binding, settled: false, released: false}};
  }).prepare(request());
  assert.equal((await task.start()).kind, "unconfirmed"); await assert.rejects(task.start());
  assert.equal(await task.refreshSettlement(), false); assert.equal(task.isSettled(), false); assert.equal(starts, 1);
});
