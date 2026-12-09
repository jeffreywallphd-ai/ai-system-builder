import assert from "node:assert/strict";
import test from "node:test";
import {createPythonRuntimeHttpClient, OriginalDatasetCapabilityUnavailable} from "../client/createPythonRuntimeHttpClient";
import {ORIGINAL_DATASET_CAPABILITY} from "../client/originalDatasetTaskSession";
const runtime = {runtimeId: "python-sidecar", workerStartedAt: "2026-12-07T00:00:00.000Z"};
const request = () => ({requestId: "dataset.http", taskType: "prepare-training-dataset", payload: {
  workspaceId: "workspace.1", sourceInputs: [{artifactId: "source.1", localPath: "/synthetic/source.csv", mediaType: "text/csv"}],
  recipe: {task: {taskType: "llm-instruction", textInputMode: "provided"}},
  split: {trainRatio: 0.8, testRatio: 0.2}, output: {format: "jsonl"},
  runtime: {runtimeWorkingDirectory: "/synthetic/output"}}, metadata: {workspaceId: "workspace.1"}});
const deferred = () => {let release!: () => void; const promise = new Promise<void>(r => {release = r;}); return {promise, release};};
function fixture(options: {owned?: boolean; healthy?: boolean; capability?: boolean; foreign?: boolean} = {}) {
  let active = true, physical = false;
  let hook: ((path: string, body: any) => Response | undefined | Promise<Response | undefined>) | undefined;
  let credentialHook: (() => void) | undefined;
  const calls: {path: string; body: any}[] = [];
  const token = "synthetic-original-ordinary-training-auth-32bytes";
  const client = createPythonRuntimeHttpClient({baseUrl: "http://127.0.0.1:43113", authorizationToken: token,
    authorizationTokenProvider: () => {credentialHook?.(); return token;},
    ...(options.owned === false ? {} : {captureProcessOwnership: () => () => {if (!active) throw new Error("Synthetic closed launch");}}),
    fetchImplementation: (async (url: unknown, init?: RequestInit) => {
      const path = new URL(String(url)).pathname, body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({path, body}); assert.equal((init?.headers as Record<string, string>).authorization, "Bearer " + token);
      const overridden = await hook?.(path, body); if (overridden) return overridden;
      if (path === "/health") return Response.json({healthy: options.healthy !== false, status: {status: "ready", ...runtime}});
      if (path === "/capabilities") return Response.json({runtimeId: options.foreign ? "foreign-runtime" : runtime.runtimeId,
        capabilities: options.capability === false ? [] : [ORIGINAL_DATASET_CAPABILITY]});
      if (path === "/tasks/start") return Response.json({requestId: body.requestId, taskType: body.taskType,
        accepted: true, status: "running", metadata: {workspaceId: body.metadata.workspaceId, runtimeId: runtime.runtimeId}});
      assert.match(path, /^\/tasks\/dataset.http\/dataset\/(read|cancel|completion)$/);
      assert.equal(body.token, calls.find(c => c.path === "/tasks/start")?.body.originalCompletion.token);
      if (path.endsWith("/read")) return Response.json({requestId: body.requestId, taskType: "prepare-training-dataset", status: "succeeded",
        data: {summary: {datasetRowCount: 2}}, metadata: {workspaceId: body.workspaceId, runtimeId: runtime.runtimeId}});
      if (path.endsWith("/cancel")) return Response.json({requestId: body.requestId, taskType: "prepare-training-dataset", status: "running", cancelled: false,
        metadata: {workspaceId: body.workspaceId, runtimeId: runtime.runtimeId}});
      const {release, ...binding} = body;
      return Response.json({...binding, settled: physical, released: release && physical});
    }) as never});
  return {client, calls, hook(value: typeof hook) {hook = value;}, credentialHook(value: typeof credentialHook) {credentialHook = value;},
    retire() {active = false;}, finish() {physical = true;}, async prepare() {return (await client.captureOriginalDatasetTaskSession!()).prepare(request());}};
}

test("Dataset capture requires original ownership, healthy matching incarnation and fixed capability", async () => {
  for (const options of [{owned: false}, {healthy: false}, {foreign: true}])
    await assert.rejects(fixture(options).prepare());
  const legacy = fixture({capability: false});
  await assert.rejects(legacy.prepare(), OriginalDatasetCapabilityUnavailable);
  assert.equal(legacy.calls.some(c => c.path === "/tasks/start"), false);
});

test("Dataset HTTP capture retains original receiver methods across metadata awaits", async () => {
  const f = fixture(); let foreignCalls = 0;
  f.hook(path => {if (path === "/health") f.client.getCapabilities = async () => {foreignCalls++; throw new Error("foreign");}; return undefined;});
  const task = await f.prepare(); assert.equal((await task.start()).kind, "accepted");
  assert.equal(foreignCalls, 0); assert.equal(f.calls.filter(c => c.path === "/tasks/start").length, 1);
});

test("pre-dispatch Dataset admission is checked after token resolution and supplies only original non-issue", async () => {
  const f = fixture(); let allowed = true;
  const session = await f.client.captureOriginalDatasetTaskSession!(() => {if (!allowed) throw new Error("denied");});
  const task = session.prepare(request()); f.credentialHook(() => {allowed = false;});
  assert.equal((await task.start()).kind, "not-dispatched"); assert.equal(task.isSettled(), true);
  assert.equal(f.calls.some(c => c.path === "/tasks/start"), false);
});

test("wrong Dataset completion bindings cannot become a physical cache", async () => {
  // A valid reply is the positive control; each negative changes only its field.
  const valid = fixture(), original = await valid.prepare();
  await original.start(); valid.finish();
  assert.equal(await original.refreshSettlement(), true);
  for (const changes of [{token: "foreign"}, {workspaceId: "workspace.2"}, {runtimeId: "foreign"},
    {version: "original-conversation-completion-v1"}, {version: "original-validation-completion-v1"},
    {version: "original-context-completion-v1"}, {version: "original-model-source-completion-v1"}, {taskType: "validate-model"},
    {workerStartedAt: "2026-01-01T00:00:00.000Z"},
    {settled: false, released: true}, {extra: true}]) {
    const f = fixture(), task = await f.prepare(); await task.start(); f.finish();
    f.hook((path, body) => {
      if (!path.endsWith("/completion")) return undefined;
      const {release, ...binding} = body;
      return Response.json({...binding, settled: true, released: false, ...changes});
    });
    await assert.rejects(task.refreshSettlement()); assert.equal(task.isSettled(), false);
  }
});

test("Dataset keeps its field budget without borrowing Context or widening generic Model metadata", async () => {
  const f = fixture(), task = await f.prepare(); await task.start();
  f.hook((path, body) => path.endsWith("/read") ? Response.json({requestId: body.requestId, taskType: "prepare-training-dataset", status: "succeeded",
    data: {errors: ["x".repeat(32 * 1024 + 1)]}, metadata: {workspaceId: body.workspaceId, runtimeId: runtime.runtimeId}}) : undefined);
  await assert.rejects(task.read()); assert.equal(task.isSettled(), false);
});

test("Dataset native proof cannot publish through a still-pending original read frame", async () => {
  const f = fixture(), task = await f.prepare(); await task.start();
  const held = deferred(), entered = deferred();
  f.hook(async path => {if (path.endsWith("/read")) {entered.release(); await held.promise;} return undefined;});
  const reading = task.read(); await entered.promise; f.finish();
  await task.refreshSettlement(); assert.equal(task.isSettled(), false);
  held.release(); await reading; assert.equal(task.isSettled(), true);
});

test("retired original launch cannot publish Dataset data or completion", async () => {
  const f = fixture(), task = await f.prepare(); await task.start(); f.finish();
  f.hook(path => {if (path.endsWith("/completion")) f.retire(); return undefined;});
  await assert.rejects(task.refreshSettlement()); assert.equal(task.isSettled(), false);
  await assert.rejects(task.read()); await assert.rejects(task.cancel());
});
