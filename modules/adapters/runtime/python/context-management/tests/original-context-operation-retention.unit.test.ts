import assert from "node:assert/strict";
import type {OriginalModelSettlementWitness} from "../../../../../application/ports/headless-automation";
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

function deferred() {let resolve!: () => void; const promise = new Promise<void>(done => {resolve = done;}); return {promise, resolve};}
async function until(predicate: () => boolean) {for (let i=0; i<80 && !predicate(); i++) await new Promise<void>(done => setTimeout(done, 5)); assert.equal(predicate(), true);}

function fixture(t: TestContext, mode: "normal" | "admitted" = "normal") {
  let live = true, physical = false, actualStarts = 0, generic = 0, reads = 0, cancels = 0, cleanup = 0;
  let witness: OriginalModelSettlementWitness | undefined;
  let readGate: ReturnType<typeof deferred> | undefined, cancelGate: ReturnType<typeof deferred> | undefined, refreshGate: ReturnType<typeof deferred> | undefined;
  let cleanupHook: (() => void) | undefined;
  let command: any, control: RuntimeContextTaskAdmission | undefined;
  let preparationHook: (() => void) | undefined, lostAck = false;
  const reconciler = new OwnedTaskReconcilerService(); reconciler.stopObservation();
  const cap: PreparedRuntimeContextTask = {
    async start() {assert.equal(this, cap); await control!.assertAllowed(); control!.assertCurrent(); actualStarts++;
      if (lostAck) throw new Error("Synthetic lost ACK."); return {requestId: command.requestId, status: "running"};},
    async read() {assert.equal(this, cap); reads++; await readGate?.promise;
      return {requestId: command.requestId, workspaceId, taskType: TaskType.CONTEXT_RETRIEVAL,
        status: "succeeded", concurrencyClass: "cpu-heavy", data: {operation: "query", matches: []}};},
    async cancel() {assert.equal(this, cap); cancels++; await cancelGate?.promise; return {requestId: command.requestId, status: "running", cancelled: false};},
    isSettled() {assert.equal(this, cap); return physical;},
    async refreshSettlement() {assert.equal(this, cap); await refreshGate?.promise; return physical;},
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
    cleanupRetired() {cleanup++; cleanupHook?.();}};
  const options = {retainOriginalSettlement(value: OriginalModelSettlementWitness) {assert.equal(this, options); assert.equal(Object.isFrozen(value), true); witness = value; return true;}};
  const adapter = createPythonContextArtifactRuntimeAdapter(registry, reconciler, options);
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
  return {registry, reconciler, run, admission, adapter, options, cap, input, witness: () => {assert.ok(witness); return witness;},
    holdRead() {return readGate = deferred();}, holdCancel() {return cancelGate = deferred();}, holdRefresh() {return refreshGate = deferred();},
    cleanupHook(value: () => void) {cleanupHook = value;}, command: () => command, stage: () => command.payload.localPath,
    finish() {physical = true;}, deny() {live = false;}, loseAck() {lostAck = true;},
    preparationHook(value: typeof preparationHook) {preparationHook = value;},
    facts: () => ({actualStarts, generic, reads, cancels, cleanup})};
}

test("normal and admitted operations register before staging and retain native input cleanup", async t => {
  for (const mode of ["normal", "admitted"] as const) {
    const f = fixture(t, mode); f.preparationHook(() => {assert.equal(f.witness().isSettled(), false);});
    await f.run(); await access(f.stage()); assert.equal(f.witness().isSettled(), false);
    const before = f.facts(); for (let i=0; i<5; i++) assert.equal(f.witness().isSettled(), false);
    assert.deepEqual(f.facts(), before);
    f.cleanupHook(() => assert.equal(f.witness().isSettled(), false));
    f.finish(); await f.reconciler.reconcileNow(); await assert.rejects(access(f.stage()));
    assert.equal(f.witness().isSettled(), true); assert.equal(f.reconciler.status.pending, 0); assert.equal(f.facts().generic, 0);
  }
});

test("held foreground read cannot confirm physical completion or release staged input", async t => {
  const f = fixture(t), gate = f.holdRead(); f.finish(); const pending = f.run();
  await until(() => f.facts().reads === 1); assert.equal(f.witness().isSettled(), false); await access(f.stage());
  gate.resolve(); await pending; await assert.rejects(access(f.stage())); assert.equal(f.witness().isSettled(), true);
});

test("held refresh and original cancellation keep completion pending through cleanup", async t => {
  const f = fixture(t); await f.run(); const cancelGate = f.holdCancel();
  const cancel = f.reconciler.cancelAndReconcile(); await until(() => f.facts().cancels === 1);
  const refreshGate = f.holdRefresh(); f.finish(); const reconcile = f.reconciler.reconcileNow();
  assert.equal(f.witness().isSettled(), false); refreshGate.resolve(); await reconcile;
  await assert.rejects(access(f.stage())); assert.equal(f.witness().isSettled(), false);
  cancelGate.resolve(); await cancel; assert.equal(f.witness().isSettled(), true);
});

test("terminal status and host Stop cannot replace original native proof", async t => {
  const f = fixture(t); await f.run(); await f.reconciler.settleAfterRuntimeStop(["python"]);
  await access(f.stage()); assert.equal(f.witness().isSettled(), false); assert.equal(f.reconciler.status.pending, 1);
  f.finish(); await f.reconciler.reconcileNow(); assert.equal(f.witness().isSettled(), true);
});

test("permission withdrawal retains physical history without publishing an admitted result", async t => {
  const f = fixture(t, "admitted"), gate = f.holdRead(), pending = f.run();
  await until(() => f.facts().reads === 1); f.deny(); gate.resolve();
  assert.notEqual((await pending as {kind?: string}).kind, "succeeded"); assert.equal(f.witness().isSettled(), false);
  f.finish(); await f.reconciler.reconcileNow(); assert.equal(f.witness().isSettled(), true);
});

test("configured retention refuses missing or exact undefined preparation without fallback", async t => {
  for (const explicit of [false, true]) {
    const f = fixture(t);
    if (explicit) {
      const prepare = f.registry.prepareContextTask!;
      f.registry.prepareContextTask = async function(...args) {await prepare.apply(this, args); return undefined;};
    } else delete f.registry.prepareContextTask;
    await assert.rejects(f.run()); assert.equal(f.facts().generic, 0); assert.equal(f.witness().isSettled(), true);
    if (f.command()) await assert.rejects(access(f.stage()));
  }
});

test("malformed original preparation cannot prove nonentry or clean unknown input", async t => {
  for (const malformed of [null, false, 0, "", NaN, {}]) {
    const f = fixture(t), prepare = f.registry.prepareContextTask!;
    f.registry.prepareContextTask = async function(...args) {await prepare.apply(this, args); return malformed as never;};
    await assert.rejects(f.run()); assert.equal(f.witness().isSettled(), false); await access(f.stage()); assert.equal(f.facts().generic, 0);
  }
});

test("strict registration rejects false, throws and active values before staging", async t => {
  for (const mode of ["false", "throw", "promise", "thenable"] as const) {
    const f = fixture(t), capture = f.options.retainOriginalSettlement; let hooks = 0;
    f.options.retainOriginalSettlement = function(w) {
      capture.call(f.options, w);
      if (mode === "false") return false;
      if (mode === "throw") throw new Error("Private detail.");
      if (mode === "promise") return Promise.reject(new Error("No asynchronous retention.")) as never;
      return {get then() {hooks++; throw new Error("Do not read.");}} as never;
    };
    const adapter = createPythonContextArtifactRuntimeAdapter(f.registry, f.reconciler, f.options);
    await assert.rejects(adapter.query(input()), /Original Context operation is unavailable/);
    assert.equal(f.witness().isSettled(), mode === "false"); assert.equal(f.command(), undefined); assert.equal(hooks, 0);
  }
});

test("source inspection, artifact inspection and admitted queries cannot bypass registration", async t => {
  for (const kind of ["source", "artifact", "admitted"] as const) {
    const f = fixture(t), capture = f.options.retainOriginalSettlement;
    f.options.retainOriginalSettlement = function(w) {capture.call(f.options, w); return false;};
    const adapter = createPythonContextArtifactRuntimeAdapter(f.registry, f.reconciler, f.options);
    const run = kind === "source" ? () => adapter.inspectSource(input() as never) : kind === "artifact"
      ? () => adapter.inspectArtifact(input()) : () => adapter.queryAdmitted!(input(), f.admission);
    await assert.rejects(run()); assert.equal(f.witness().isSettled(), true); assert.equal(f.command(), undefined);
  }
});

test("active registration properties are rejected without evaluating hooks", t => {
  const f = fixture(t); let hooks = 0;
  for (const options of [{get retainOriginalSettlement() {hooks++; throw new Error("No getter.");}},
      Object.create({retainOriginalSettlement: () => true}), new Proxy({}, {get() {hooks++; throw new Error("No proxy hook.");}})]) {
    assert.throws(() => createPythonContextArtifactRuntimeAdapter(f.registry, f.reconciler, options));
  }
  assert.equal(hooks, 0);
});

test("changed retention after preparation blocks native entry but allows actual unused cleanup", async t => {
  const f = fixture(t); f.preparationHook(() => {f.options.retainOriginalSettlement = () => true;});
  await assert.rejects(f.run()); assert.equal(f.facts().actualStarts, 0); await assert.rejects(access(f.stage()));
  assert.equal(f.witness().isSettled(), true); assert.equal(f.facts().generic, 0);
});

test("malformed cached completion stays uncertain without executing then hooks", async t => {
  const f = fixture(t); let hooks = 0;
  f.cap.isSettled = () => ({get then() {hooks++; throw new Error("Do not read.");}} as never);
  await f.run(); assert.equal(f.witness().isSettled(), false); f.finish(); await f.reconciler.reconcileNow();
  assert.equal(f.witness().isSettled(), false); assert.equal(hooks, 0);
});
