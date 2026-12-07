import assert from "node:assert/strict";
import test, {type TestContext} from "node:test";
import {createHash, randomUUID} from "node:crypto";
import {access, rm} from "node:fs/promises";
import {basename, dirname, resolve, sep} from "node:path";
import {tmpdir} from "node:os";
import {createPythonContextArtifactRuntimeAdapter} from "../createPythonContextArtifactRuntimeAdapter";
import {OwnedTaskReconcilerService} from "../../../../../application/services/runtime/owned-task-reconciler.service";
import type {RuntimeTaskRegistryPort, PreparedRuntimeContextTask, RuntimeContextTaskAdmission} from "../../../../../application/ports/runtime";
import type {ApprovedContextQueryAdmission} from "../../../../../application/ports/context-management";
import {TaskType} from "../../../../../contracts/runtime";
import {createWorkspaceId} from "../../../../../contracts/workspace";
import {CONTEXT_RAG_DATABASE_MEDIA_TYPE} from "../../../../../contracts/context-management";

const workspaceId = createWorkspaceId("workspace.original");
const content = new TextEncoder().encode("Synthetic bounded Context bytes");
const digest = (value: Uint8Array | string) => "sha256:" + createHash("sha256").update(value).digest("hex");
const input = () => ({workspaceId, artifactId: "artifact.original", content, mediaType: CONTEXT_RAG_DATABASE_MEDIA_TYPE,
  digest: digest(content), query: "Synthetic question", maximumResults: 2, embeddingDevice: "cpu" as const});

function fixture(t: TestContext, mode: "normal" | "admitted" = "normal") {
  let live = true, physical = false, actualStarts = 0, generic = 0, reads = 0, cancels = 0, cleanup = 0;
  let command: any, control: RuntimeContextTaskAdmission | undefined;
  let preparationHook: (() => void) | undefined, lostAck = false;
  const reconciler = new OwnedTaskReconcilerService(); reconciler.stopObservation();
  const cap: PreparedRuntimeContextTask = {
    async start() {assert.equal(this, cap); await control!.assertAllowed(); control!.assertCurrent(); actualStarts++;
      if (lostAck) throw new Error("Synthetic lost ACK."); return {requestId: command.requestId, status: "running"};},
    async read() {assert.equal(this, cap); reads++;
      return {requestId: command.requestId, workspaceId, taskType: TaskType.CONTEXT_RETRIEVAL,
        status: "succeeded", concurrencyClass: "cpu-heavy", data: {operation: "query", matches: []}};},
    async cancel() {assert.equal(this, cap); cancels++; return {requestId: command.requestId, status: "running", cancelled: false};},
    isSettled() {assert.equal(this, cap); return physical;},
    async refreshSettlement() {assert.equal(this, cap); return physical;},
    releaseUnused() {assert.equal(this, cap); if (actualStarts) return false; physical = true; return true;},
  };
  const denied = async (): Promise<never> => {generic++; assert.fail("No generic ID operation or alternate startup.");};
  const prepare = async function(this: RuntimeTaskRegistryPort, value: any, admission: RuntimeContextTaskAdmission) {
    assert.equal(this, registry); command = value; control = admission; preparationHook?.(); return cap;
  };
  const registry: RuntimeTaskRegistryPort = {startTask: denied, getTaskStatus: denied, cancelTask: denied, listTasks: denied,
    startTaskWithoutInstalling: denied,
    ...(mode === "normal" ? {prepareContextTask: prepare} : {prepareContextTaskWithoutInstalling: prepare})};
  const admission: ApprovedContextQueryAdmission = {taskId: randomUUID(), workspaceId, artifactId: "artifact.original",
    artifactDigest: digest(content), queryDigest: digest(input().query), maximumResults: 2, embeddingDevice: "cpu",
    embeddingModel: {modelId: "fixture/model", localModelReference: resolve("synthetic-local-model")},
    isCurrent: () => live, stillAllowed: async () => live, issue: async () => "issued", accept: async () => true,
    cleanupRetired() {cleanup++;}};
  const adapter = createPythonContextArtifactRuntimeAdapter(registry, reconciler);
  const run = () => mode === "normal" ? adapter.query(input()) : adapter.queryAdmitted!(input(), admission);
  t.after(async () => {
    physical = true; await reconciler.reconcileNow(); reconciler.stopObservation();
    // Teardown only our fresh synthetic fixture directory if a deliberate
    // unknown-producer test has no returned capability. This is not app proof.
    if (command) {
      const folder = resolve(command.payload.runtime.runtimeWorkingDirectory);
      assert.ok(folder.startsWith(resolve(tmpdir()) + sep));
      assert.ok(basename(folder).startsWith("ai-system-builder-context-operation-"));
      assert.equal(dirname(resolve(command.payload.localPath)), folder);
      await rm(folder, {recursive: true, force: true});
    }
  });
  return {registry, reconciler, run, admission, command: () => command, stage: () => command.payload.localPath,
    finish() {physical = true;}, deny() {live = false;}, loseAck() {lostAck = true;},
    preparationHook(value: typeof preparationHook) {preparationHook = value;},
    facts: () => ({actualStarts, generic, reads, cancels, cleanup})};
}

test("ordinary Context results stay usable while original physical work retains staged input", async t => {
  const f = fixture(t); assert.deepEqual(await f.run(), []); await access(f.stage());
  assert.equal(f.reconciler.status.pending, 1); await f.reconciler.reconcileNow(); await access(f.stage());
  f.finish(); await f.reconciler.reconcileNow(); await assert.rejects(access(f.stage()));
  assert.equal(f.reconciler.status.pending, 0); assert.equal(f.facts().generic, 0);
});

test("admitted query retains installed-only original input and reports delayed cleanup", async t => {
  const f = fixture(t, "admitted"), result = await f.run();
  assert.deepEqual(result, {kind: "succeeded", matches: [], cleanupPending: true});
  assert.equal(f.command().requestId, f.admission.taskId); assert.equal(f.facts().cleanup, 0); await access(f.stage());
  f.finish(); await f.reconciler.reconcileNow(); assert.equal(f.facts().cleanup, 1);
  await assert.rejects(access(f.stage())); assert.equal(f.facts().generic, 0);
});

test("lost original ACK never permits generic adoption or premature staged cleanup", async t => {
  const f = fixture(t); f.loseAck(); await assert.rejects(f.run());
  assert.equal(f.facts().actualStarts, 1); assert.equal(f.facts().reads, 0); await access(f.stage());
  await f.reconciler.reconcileNow(); await access(f.stage()); assert.equal(f.facts().generic, 0);
  f.finish(); await f.reconciler.reconcileNow(); await assert.rejects(access(f.stage()));
});

test("a host-stop assertion cannot replace native completion", async t => {
  const f = fixture(t); await f.run(); await f.reconciler.settleAfterRuntimeStop(["python"]);
  await access(f.stage()); assert.equal(f.reconciler.status.pending, 1); assert.equal(f.reconciler.status.retrying, 1);
  f.finish(); await f.reconciler.reconcileNow(); await assert.rejects(access(f.stage()));
});

test("known original non-dispatch closes only unissued staging after actor withdrawal", async t => {
  const f = fixture(t, "admitted"); f.preparationHook(() => f.deny());
  const result = await f.run(); assert.equal((result as {kind: string}).kind, "not-started");
  assert.equal(f.facts().actualStarts, 0); assert.equal(f.facts().generic, 0); await assert.rejects(access(f.stage()));
  assert.equal(f.reconciler.status.pending, 0);
});

test("modern preparation failure retains uncertainty without generic fallback", async t => {
  const f = fixture(t); f.preparationHook(() => {throw new Error("Synthetic unknown preparation.");});
  await assert.rejects(f.run()); assert.equal(f.facts().actualStarts + f.facts().generic, 0);
  await access(f.stage()); await f.reconciler.reconcileNow(); await access(f.stage());
  await f.reconciler.settleAfterRuntimeStop(["python"]); await access(f.stage());
});

test("original cancellation and retirement can continue after admitted business permission is withdrawn", async t => {
  const f = fixture(t, "admitted"); await f.run(); f.deny();
  await f.reconciler.cancelAndReconcile(); await access(f.stage()); assert.equal(f.facts().cancels, 1);
  f.finish(); await f.reconciler.reconcileNow(); await assert.rejects(access(f.stage())); assert.equal(f.facts().cleanup, 1);
});

test("a preparation accessor is refused before staging or evaluating its getter", async t => {
  const f = fixture(t); let getters = 0;
  Object.defineProperty(f.registry, "prepareContextTask", {enumerable: true, get() {getters++; throw new Error("Never evaluate.");}});
  await assert.rejects(f.run()); assert.equal(getters, 0); assert.equal(f.command(), undefined);
  assert.equal(f.facts().generic, 0); assert.equal(f.reconciler.status.pending, 0);
});

test("healthy legacy absence rechecks the admitted actor before fallback dispatch", async t => {
  const f = fixture(t, "admitted");
  const originalPrepare = f.registry.prepareContextTaskWithoutInstalling!;
  let enter!: () => void, finish!: (value: undefined) => void;
  const entered = new Promise<void>(r => {enter = r;}), held = new Promise<undefined>(r => {finish = r;});
  f.registry.prepareContextTaskWithoutInstalling = async function(value, admission) {
    await originalPrepare.call(this, value, admission); enter(); return held;
  };
  let legacy = 0;
  f.registry.startTaskWithoutInstalling = async () => {legacy++; return {kind: "unavailable"};};
  const operation = f.run(); await entered; finish(undefined); f.deny(); await operation;
  assert.equal(legacy, 0, "A revoked actor must not reach legacy dispatch after preparation returns.");
});

test("healthy legacy absence rechecks ordinary host acceptance before fallback dispatch", async t => {
  const f = fixture(t), originalPrepare = f.registry.prepareContextTask!;
  let enter!: () => void, finish!: (value: undefined) => void;
  const entered = new Promise<void>(r => {enter = r;}), held = new Promise<undefined>(r => {finish = r;});
  f.registry.prepareContextTask = async function(value, admission) {
    await originalPrepare.call(this, value, admission); enter(); return held;
  };
  let legacy = 0;
  f.registry.startTask = async () => {legacy++; throw new Error("No stopped-host dispatch.");};
  const operation = f.run(); await entered; finish(undefined); f.reconciler.stopAccepting();
  await assert.rejects(operation); assert.equal(legacy, 0); assert.equal(f.reconciler.status.pending, 0);
});
