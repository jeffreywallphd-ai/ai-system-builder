import assert from "node:assert/strict";
import test from "node:test";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {TaskType, type RuntimeTaskRecord, type StartRuntimeTaskRequest} from "../../../contracts/runtime";
import {createWorkspaceId} from "../../../contracts/workspace";
import type {RuntimeTaskRegistryPort, PreparedRuntimeDatasetTask} from "../../ports/runtime";
import {OriginalDatasetPreparationSession, type OriginalDatasetPreparationOptions,
  type OriginalDatasetSettlementWitness} from "../original-dataset-preparation";
import {captureOriginalDatasetData} from "../original-dataset-data";

const deferred = () => {let release!: () => void; const promise = new Promise<void>(r => {release = r;}); return {promise, release};};
const workspaceId = createWorkspaceId("workspace.dataset.application");
const command = () => ({sourceArtifactIds: ["source.1"], recipe: {task: {taskType: "llm-instruction" as const, textInputMode: "generate" as const},
  generation: {mode: "qa" as const, model: {provider: "transformers" as const, modelId: "synthetic/model"}, promptTemplate: "x".repeat(4000)}},
  split: {trainRatio: 0.8, testRatio: 0.2}, output: {format: "jsonl" as const, destinations: {local: {enabled: true}}}});
function fixture() {
  let current = true, allowed = true, native = false, starts = 0, reads = 0, cancels = 0, refreshes = 0, retained = 0;
  let witness: OriginalDatasetSettlementWitness | undefined, captured: StartRuntimeTaskRequest | undefined;
  let hook: ((kind: string) => Promise<void> | void) | undefined;
  const requestId = "dataset.original.application", root = join(tmpdir(), "synthetic-dataset-owned-stage");
  const cap: PreparedRuntimeDatasetTask = {
    async start() {assert.equal(this, cap); starts++; await hook?.("start"); return {requestId, status: "running"};},
    async read() {assert.equal(this, cap); reads++; await hook?.("read"); return {requestId, workspaceId,
      taskType: TaskType.DATASET_PREPARATION, status: "succeeded", concurrencyClass: "cpu-heavy",
      data: {summary: {datasetRowCount: 2}, report: "r".repeat(4000)}};},
    async cancel() {assert.equal(this, cap); cancels++; await hook?.("cancel"); return {requestId, status: "cancelled", cancelled: true};},
    isSettled() {assert.equal(this, cap); return native;},
    async refreshSettlement() {assert.equal(this, cap); refreshes++; await hook?.("refresh"); return native;},
    releaseUnused() {assert.equal(this, cap); return starts === 0;},
  };
  const unavailable = async (): Promise<never> => {throw new Error("Generic or unrelated runtime operation.");};
  const registry: RuntimeTaskRegistryPort = {startTask: unavailable, getTaskStatus: unavailable, cancelTask: unavailable,
    listTasks: async () => ({tasks: []}), async prepareDatasetTask(input) {assert.equal(this, registry);
      captured = input; await hook?.("prepare"); return cap;}};
  const options: OriginalDatasetPreparationOptions = {createId: () => requestId, async prepareAdmission() {
    await hook?.("admit"); return {assertCurrent() {if (!current) throw new Error("Original owner replaced.");},
      async assertAllowed() {await hook?.("allowed"); if (!allowed) throw new Error("Original permission withdrawn.");}};
  }, retainSettlement(value) {retained++; witness = value; return true;}};
  const raw = command(), context = {workspaceId, principalId: "principal.synthetic"};
  let session!: OriginalDatasetPreparationSession;
  session = new OriginalDatasetPreparationSession(options, registry, raw, context, () => current);
  const stage = () => {session.beginStaging(); session.stagingCreated(root); session.afterStagingFrame();};
  const request = (): StartRuntimeTaskRequest => ({requestId, workspaceId, taskType: TaskType.DATASET_PREPARATION,
    payload: {workspaceId, sourceInputs: [{artifactId: "source.1", localPath: join(root, "source.txt")}],
      recipe: raw.recipe, split: raw.split, output: raw.output, runtime: {runtimeWorkingDirectory: root}}});
  return {session, options, registry, cap, raw, context, stage, root, request, captured: () => captured!, witness: () => witness!,
    hook(value: typeof hook) {hook = value;}, deny() {allowed = false;}, allow() {allowed = true;}, retire() {current = false;}, finish() {native = true;},
    facts: () => ({starts, reads, cancels, refreshes, retained})};
}

test("Dataset session detaches command/context before admission and registers a cached-only witness", async () => {
  const f = fixture(), held = deferred(), entered = deferred();
  f.hook(async kind => {if (kind === "admit") {entered.release(); await held.promise;}});
  const admission = f.session.admit(); await entered.promise;
  f.raw.sourceArtifactIds[0] = "source.changed"; f.context.principalId = "principal.changed";
  held.release(); await admission;
  assert.deepEqual(f.session.command.sourceArtifactIds, ["source.1"]);
  assert.equal(f.session.context.principalId, "principal.synthetic"); assert.ok(Object.isFrozen(f.session.command.recipe));
  const before = f.facts(); for (let n = 0; n < 10; n++) assert.equal(f.witness().isSettled(), false);
  assert.deepEqual(f.facts(), before); assert.equal(f.session.matches(f.context), false);
  f.session.afterApplicationStart(); assert.equal(f.witness().isSettled(), true);
});

test("terminal rows and cancellation ACKs cannot release Dataset work before execution and cleanup", async () => {
  const f = fixture(); await f.session.admit(); f.stage(); await f.session.start(f.request()); f.session.afterApplicationStart();
  assert.equal((await f.session.read()).status, "succeeded"); assert.equal((await f.session.cancel()).cancelled, true);
  assert.equal(f.session.safeToClean, false); assert.throws(() => f.session.afterStagingCleanup(f.root));
  assert.equal(f.witness().isSettled(), false); f.finish(); assert.equal(await f.session.refreshExecution(), true);
  assert.equal(f.witness().isSettled(), false); f.session.afterStagingCleanup(f.root); assert.equal(f.witness().isSettled(), true);
  await assert.rejects(f.session.start(f.request())); assert.equal(f.facts().starts, 1);
});

test("every pending original control prevents cleanup and cached Dataset settlement", async () => {
  for (const kind of ["start", "read", "cancel", "refresh"] as const) {
    const f = fixture(); await f.session.admit(); f.stage();
    if (kind !== "start") await f.session.start(f.request());
    const held = deferred(), entered = deferred();
    f.hook(async operation => {if (operation === kind) {entered.release(); await held.promise;}});
    const operation = kind === "refresh" ? f.session.refreshExecution() : kind === "start" ? f.session.start(f.request()) : f.session[kind]();
    await entered.promise; f.finish();
    assert.equal(f.session.safeToClean, false); assert.equal(f.witness().isSettled(), false);
    held.release(); await operation; f.session.afterApplicationStart();
    await f.session.refreshExecution(); f.session.afterStagingCleanup(f.root); assert.equal(f.witness().isSettled(), true);
  }
});

test("a lost original start reply never retries or converts an issued Dataset operation to unused", async () => {
  const f = fixture(); await f.session.admit(); f.stage();
  f.hook(kind => {if (kind === "start") throw new Error("Synthetic lost ACK");});
  await assert.rejects(f.session.start(f.request()), /lost ACK/); f.session.afterApplicationStart();
  assert.equal(f.session.provesUnused(), false); assert.equal(f.session.safeToClean, false);
  await assert.rejects(f.session.start(f.request())); assert.equal(f.facts().starts, 1);
  f.finish(); await f.session.refreshExecution(); assert.equal(f.witness().isSettled(), false);
  f.session.afterStagingCleanup(f.root); assert.equal(f.witness().isSettled(), true);
});

test("permission withdrawal protects cached terminal results without disabling physical observation", async () => {
  const f = fixture(); await f.session.admit(); f.stage(); await f.session.start(f.request()); f.session.afterApplicationStart();
  const original = await f.session.read(); assert.ok(Object.isFrozen(original.data));
  f.deny(); await assert.rejects(f.session.read(), /current permission/);
  f.finish(); assert.equal(await f.session.refreshExecution(), true); assert.equal(f.witness().isSettled(), false);
  f.allow(); assert.strictEqual(await f.session.read(), original); assert.equal(f.facts().reads, 1);
  f.session.afterStagingCleanup(f.root); assert.equal(f.witness().isSettled(), true);
});

test("unknown or malformed lower preparation cannot supply unused cleanup authority", async () => {
  for (const unknown of [null, "throw"]) {
    const f = fixture(); f.registry.prepareDatasetTask = async () => {if (unknown === "throw") throw new Error("Synthetic lost prepare reply"); return null as never;};
    // Capture this exact test producer before constructing its session.
    const session = new OriginalDatasetPreparationSession(f.options, f.registry, f.raw, f.context, () => true);
    await session.admit(); session.beginStaging(); session.stagingCreated(f.root); session.afterStagingFrame();
    await assert.rejects(session.start({...f.request(), requestId: session.requestId})); session.afterApplicationStart();
    assert.equal(session.provesUnused(), false); assert.equal(session.safeToClean, false); assert.equal(session.isSettled(), false);
  }
});

test("known missing lower capability can close unused only after its owned stage and foreground close", async () => {
  const f = fixture(); f.registry.prepareDatasetTask = async () => undefined;
  const session = new OriginalDatasetPreparationSession(f.options, f.registry, f.raw, f.context, () => true);
  await session.admit(); session.beginStaging(); session.stagingCreated(f.root); session.afterStagingFrame();
  await assert.rejects(session.start({...f.request(), requestId: session.requestId}));
  assert.equal(session.provesUnused(), true); session.afterStagingCleanup(f.root); assert.equal(session.isSettled(), false);
  session.afterApplicationStart(); assert.equal(session.isSettled(), true); assert.equal(f.facts().starts, 0);
});

test("wrong identity cannot borrow even a positive original runtime cache", async () => {
  const f = fixture(); f.cap.read = async () => ({requestId: "other", workspaceId, taskType: TaskType.DATASET_PREPARATION,
    status: "succeeded", concurrencyClass: "cpu-heavy"} as RuntimeTaskRecord);
  await f.session.admit(); f.stage(); await f.session.start(f.request()); f.session.afterApplicationStart();
  await assert.rejects(f.session.read()); f.finish(); assert.equal(await f.session.refreshExecution(), false);
  assert.equal(f.session.safeToClean, false); assert.equal(f.witness().isSettled(), false);
});

test("Dataset passive capture preserves long prompts but refuses active shapes without invoking them", () => {
  let effects = 0;
  const proxy = new Proxy({}, {ownKeys() {effects++; return [];}});
  for (const input of [proxy, {get value() {effects++; return "private";}}, {toJSON() {effects++; return {};}}])
    assert.throws(() => captureOriginalDatasetData(input));
  const raw = command(), copied = captureOriginalDatasetData(raw); assert.deepEqual(copied, raw); assert.ok(Object.isFrozen(copied));
  assert.throws(() => captureOriginalDatasetData({text: "x".repeat(32769)})); assert.equal(effects, 0);
});
