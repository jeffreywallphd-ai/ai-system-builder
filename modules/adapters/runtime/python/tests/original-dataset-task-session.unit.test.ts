import assert from "node:assert/strict";
import test from "node:test";
import {captureDatasetTaskData, DATASET_TASK_DATA_BYTES} from "../../datasetTaskData";
import {captureOriginalDatasetTaskRequest, createOriginalDatasetTaskSession} from "../client/originalDatasetTaskSession";
import * as factories from "../client/originalTaskSession";

const runtime = {runtimeId: "python-sidecar", workerStartedAt: "2026-12-09T00:00:00.000Z"};
const request = () => ({requestId: "dataset:original", taskType: "prepare-training-dataset", payload: {
  workspaceId: "workspace.1", sourceInputs: [{artifactId: "source.1", localPath: "/synthetic/input.csv", mediaType: "text/csv"}],
  recipe: {task: {taskType: "llm-instruction", textInputMode: "provided", sourceContextPolicy: "omit",
    providedRowMapping: {instructionColumn: "question", outputColumn: "answer"}}},
  split: {trainRatio: 0.8, testRatio: 0.2, seed: 7}, output: {format: "jsonl"},
  runtime: {runtimeWorkingDirectory: "/synthetic/output"}}, metadata: {workspaceId: "workspace.1"}});

test("Dataset capture detaches the staged DTO and preserves provided, generated and image-caption recipes", () => {
  assert.equal("createOriginalSession" in factories, false);
  const raw = request(), captured = captureOriginalDatasetTaskRequest(raw);
  raw.payload.sourceInputs[0].localPath = "/synthetic/changed"; raw.payload.split.seed = 9;
  assert.equal((captured.payload as any).sourceInputs[0].localPath, "/synthetic/input.csv");
  assert.equal((captured.payload as any).split.seed, 7);
  assert.ok(Object.isFrozen(captured)); assert.ok(Object.isFrozen((captured.payload as any).recipe.task));
  for (const taskType of ["llm-instruction", "llm-classification", "diffusion-lora", "vision-classification"])
    for (const format of ["jsonl", "json", "csv", "parquet"]) {
      const value = request() as any; value.payload.recipe.task = {taskType, textInputMode: "generate"};
      value.payload.recipe.generation = {mode: "qa", model: {provider: "transformers", modelId: "synthetic/local",
        inferenceMode: "causal", device: "cpu", memoryMode: "standard"}, promptTemplate: "x".repeat(4000)};
      value.payload.output.format = format;
      assert.deepEqual((captureOriginalDatasetTaskRequest(value).payload as any).recipe, value.payload.recipe);
    }
});

test("Dataset capture rejects authority selectors, foreign workspace and invalid staged shapes before dispatch", () => {
  for (const raw of [{...request(), taskType: "train-model"}, {...request(), requestId: ".."},
    {...request(), originalCompletion: {}}, {...request(), purpose: "dataset"},
    ...[{workspaceId: "workspace.foreign"}, {sourceInputs: []}, {recipe: true}, {output: {format: "other"}},
      {runtime: {runtimeWorkingDirectory: "relative"}}, {sourceInputs: [{artifactId: "source.1", localPath: "relative"}]},
      {admission: {settled: true}}].map(payload => ({...request(), payload: {...request().payload, ...payload}}))])
    assert.throws(() => captureOriginalDatasetTaskRequest(raw));
});

test("Dataset capture does not invoke accessors, proxies or serialization hooks", () => {
  let effects = 0;
  const source = Object.defineProperty({}, "localPath", {enumerable: true, get() {effects++; return "/synthetic/source";}});
  const proxy = new Proxy(request().payload, {ownKeys() {effects++; return [];}});
  const cyclic: any = request(); cyclic.payload.loop = cyclic;
  for (const raw of [{...request(), payload: proxy}, {...request(), payload: {...request().payload, sourceInputs: [source]}},
    {...request(), payload: {...request().payload, toJSON() {effects++; return {};}}}, cyclic])
    assert.throws(() => captureOriginalDatasetTaskRequest(raw));
  assert.equal(effects, 0);
});

test("Dataset wire and field budgets include JSON escaping without changing generic Model bounds", () => {
  const text = '"'.repeat(32 * 1024);
  assert.equal(captureDatasetTaskData({first: text, second: text, third: text}).third, text);
  assert.throws(() => captureDatasetTaskData({first: text, second: text, third: text, fourth: text}));
  assert.throws(() => captureDatasetTaskData({value: "x".repeat(32 * 1024 + 1)}));
  assert.equal(captureDatasetTaskData({value: "é".repeat(16 * 1024)}).value.length, 16 * 1024);
  assert.throws(() => captureDatasetTaskData({value: "é".repeat(16 * 1024 + 1)}));
  assert.throws(() => captureDatasetTaskData({values: Array(1025).fill(1)}));
  assert.equal(DATASET_TASK_DATA_BYTES, 256 * 1024);
});

function fixture() {
  let physical = false, released = false, starts = 0, issue: any;
  let hook: ((endpoint: string, body: any) => Promise<void> | void) | undefined;
  let changes: object = {};
  const session = createOriginalDatasetTaskSession(runtime, () => {}, async (endpoint, body: any, dispatch) => {
    await hook?.(endpoint, body);
    if (endpoint === "/tasks/start") {
      dispatch!(); starts++; issue = body;
      assert.equal(body.originalCompletion.version, "original-dataset-completion-v1");
      assert.equal(body.originalCompletion.taskType, "prepare-training-dataset");
      assert.equal(body.payload.recipe.task.textInputMode, "provided"); assert.equal("profile" in body, false);
      return {ok: true, payload: {requestId: body.requestId, taskType: body.taskType, accepted: true, status: "running",
        metadata: {workspaceId: body.metadata.workspaceId, runtimeId: runtime.runtimeId}}};
    }
    assert.match(endpoint, /\/dataset\/(read|cancel|completion)$/);
    assert.equal(body.token, issue.originalCompletion.token); assert.equal(body.taskType, "prepare-training-dataset");
    if (endpoint.endsWith("/read")) return {ok: true, payload: {requestId: body.requestId, taskType: body.taskType,
      status: "succeeded", data: {summary: {datasetRowCount: 2}}, metadata: {workspaceId: body.workspaceId, runtimeId: runtime.runtimeId}}};
    if (endpoint.endsWith("/cancel")) return {ok: true, payload: {requestId: body.requestId, taskType: body.taskType,
      status: "running", cancelled: false, metadata: {runtimeId: runtime.runtimeId}}};
    const {release, ...binding} = body; if (release && physical) released = true;
    return {ok: true, payload: {...binding, settled: physical, released, ...changes}};
  });
  return {session, finish() {physical = true;}, released: () => released, starts: () => starts,
    change(value: object) {changes = value;}, hook(value: typeof hook) {hook = value;}};
}

test("Dataset results and refused running Stop cannot settle original execution", async () => {
  const f = fixture(), task = f.session.prepare(request());
  assert.throws(() => f.session.prepare(request())); assert.equal((await task.start()).kind, "accepted");
  assert.equal((await task.cancel()).cancelled, false); assert.equal((await task.read()).status, "succeeded");
  assert.equal(await task.refreshSettlement(), false); assert.equal(task.isSettled(), false);
  f.finish(); assert.equal(await task.refreshSettlement(), true); assert.equal(task.isSettled(), true);
  assert.equal(f.released(), true); assert.equal(f.starts(), 1); await assert.rejects(task.start());
});

test("native Dataset completion retains terminal data until the original receiver reads it", async () => {
  const f = fixture(), task = f.session.prepare(request()); await task.start(); f.finish();
  assert.equal(await task.refreshSettlement(), true); assert.equal(f.released(), false);
  await task.read(); assert.equal(f.released(), true); assert.equal(f.starts(), 1);
});

test("wrong Dataset task, family, nonce, workspace or incarnation cannot qualify completion", async () => {
  for (const change of [{version: "original-training-completion-v1"}, {taskType: "train-model"},
    {requestId: "foreign"}, {workspaceId: "workspace.other"}, {token: "foreign"}, {runtimeId: "foreign"},
    {workerStartedAt: "2026-01-01T00:00:00.000Z"}, {extra: true}, {settled: false, released: true}]) {
    const f = fixture(), task = f.session.prepare(request()); await task.start(); f.finish(); f.change(change);
    await assert.rejects(task.refreshSettlement()); assert.equal(task.isSettled(), false);
  }
});

test("an original pending Dataset read retains custody after native completion", async () => {
  const f = fixture(), task = f.session.prepare(request()); await task.start();
  let entered!: () => void, release!: () => void;
  const ready = new Promise<void>(r => {entered = r;}), held = new Promise<void>(r => {release = r;});
  f.hook(async endpoint => {if (endpoint.endsWith("/read")) {entered(); await held;}});
  const reading = task.read(); await ready; f.finish();
  assert.equal(await task.refreshSettlement(), true); assert.equal(task.isSettled(), false);
  release(); await reading; assert.equal(task.isSettled(), true);
});

test("an uncertain dispatched Dataset request cannot repeat or adopt another job", async () => {
  let starts = 0, selection: any;
  const task = createOriginalDatasetTaskSession(runtime, () => {}, async (endpoint, body: any, dispatch) => {
    if (endpoint === "/tasks/start") {dispatch!(); starts++; selection = body.originalCompletion; throw new Error("Synthetic lost reply");}
    assert.equal(body.token, selection.token); assert.equal(body.taskType, "prepare-training-dataset");
    const {release, ...binding} = body; return {ok: true, payload: {...binding, settled: false, released: false}};
  }).prepare(request());
  assert.equal((await task.start()).kind, "unconfirmed"); await assert.rejects(task.start());
  assert.equal(await task.refreshSettlement(), false); assert.equal(task.isSettled(), false); assert.equal(starts, 1);
});
