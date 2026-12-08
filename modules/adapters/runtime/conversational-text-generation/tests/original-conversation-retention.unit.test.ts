import assert from "node:assert/strict";
import test from "node:test";
import type {OriginalModelSettlementWitness} from "../../../../application/ports/headless-automation";
import type {ConversationTurnInvocationRequest} from "../../../../application/ports/conversational-execution";
import {OwnedTaskReconcilerService} from "../../../../application/services/runtime/owned-task-reconciler.service";
import {createPythonConversationalTextGenerationInvocationAdapter} from "../python-conversational-text-generation.adapter";

function deferred() {let resolve!: () => void; const promise = new Promise<void>(done => {resolve = done;}); return {promise, resolve};}
const source = {workspaceId: "workspace.1", conversationSessionId: "conversation.1", sourceExecutionPlanId: "execution.1",
  sourceCompositionPlanId: "composition.1", sourceRuntimeReadinessBindingId: "readiness.1", executionApprovalId: "approval.1", runtimeReferenceId: "runtime.1"};
const runtime = {runtimeId: "python-sidecar", capabilityKind: "text-generation" as const, runtimeReferenceId: source.runtimeReferenceId,
  selectedModelRecordId: "model.chat.local"};
function request(): ConversationTurnInvocationRequest {return {source, runtime, context: {contextKind: "protected-conversational-invocation", source, runtime, userTurnContent: "Synthetic input"}};}
function fixture() {
  const reconciler = new OwnedTaskReconcilerService(); reconciler.stopObservation();
  const state = {native: false, unused: false, prepares: 0, starts: 0, reads: 0, refreshes: 0, cancels: 0, generic: 0, current: true,
    prepareGate: undefined as ReturnType<typeof deferred> | undefined, startGate: undefined as ReturnType<typeof deferred> | undefined,
    readGate: undefined as ReturnType<typeof deferred> | undefined,
    refreshGate: undefined as ReturnType<typeof deferred> | undefined, cancelGate: undefined as ReturnType<typeof deferred> | undefined};
  const original = {
    async start() {assert.equal(this, original); state.starts++; await state.startGate?.promise;},
    async read() {assert.equal(this, original); state.reads++; await state.readGate?.promise; return {status: "succeeded", data: {assistantResponseText: "Synthetic reply"}};},
    async cancel() {assert.equal(this, original); state.cancels++; await state.cancelGate?.promise;},
    async refreshSettlement() {assert.equal(this, original); state.refreshes++; await state.refreshGate?.promise; return state.native;},
    isSettled() {assert.equal(this, original); return state.native;},
    releaseUnused() {assert.equal(this, original); return state.unused;},
  };
  const port = {async prepareConversationTask() {assert.equal(this, port); state.prepares++; await state.prepareGate?.promise; return original;},
    async startTask() {state.generic++; throw new Error("No generic fallback.");}};
  let witness: OriginalModelSettlementWitness | undefined;
  const registry = {async listModels() {return {models: []};}, async getModelRecord() {return {workspaceId: source.workspaceId,
    modelRecordId: runtime.selectedModelRecordId, displayName: "Synthetic model", source: "local", lifecycleStatus: "validated",
    artifactForm: "full-model", provider: "huggingface", modelId: "fixture/model", taskTags: ["chat"], validationStatus: "valid", createdAt: "2026-12-08T00:00:00Z"} as never;}};
  const options = {taskReconciler: reconciler, retainOriginalSettlement(value: OriginalModelSettlementWitness) {
    assert.equal(this, options); assert.equal(Object.isFrozen(value), true); witness = value; return true;
  }};
  const adapter = () => createPythonConversationalTextGenerationInvocationAdapter(port as never, registry, options);
  return {state, original, port, registry, options, reconciler, adapter, witness: () => {assert.ok(witness); return witness;}};
}
async function until(predicate: () => boolean) {for (let i = 0; i < 40 && !predicate(); i++) await new Promise<void>(done => setImmediate(done)); assert.equal(predicate(), true);}

test("register original witness before model lookup and retain terminal reply until native completion", async () => {
  const f = fixture(); const get = f.registry.getModelRecord;
  f.registry.getModelRecord = async () => {assert.equal(f.witness().isSettled(), false); return get();};
  assert.equal((await f.adapter().invokeConversationTurn(request())).status, "completed");
  const w = f.witness(); assert.equal(w.isSettled(), false); assert.equal(f.state.starts, 1); assert.equal(f.reconciler.status.pending, 1);
  const before = {...f.state}; for (let i = 0; i < 5; i++) assert.equal(w.isSettled(), false);
  assert.deepEqual(f.state, before); // Pure observer never starts native observation or policy.
  f.state.native = true; await f.reconciler.reconcileNow(); assert.equal(w.isSettled(), true);
  f.state.current = false; assert.equal(w.isSettled(), true); assert.equal(f.reconciler.status.pending, 0);
});

test("held original preparation and read cannot publish completion even after another native observation", async () => {
  const f = fixture(); f.state.prepareGate = deferred(); f.state.readGate = deferred(); f.state.native = true;
  const pending = f.adapter().invokeConversationTurn(request()); await until(() => f.state.prepares === 1);
  assert.equal(f.witness().isSettled(), false); f.state.prepareGate.resolve(); await until(() => f.state.reads === 1);
  await f.reconciler.reconcileNow(); assert.equal(f.witness().isSettled(), false);
  f.state.readGate.resolve(); assert.equal((await pending).status, "completed"); assert.equal(f.witness().isSettled(), true);
});

test("held original refresh remains pending after terminal reply", async () => {
  const f = fixture(); await f.adapter().invokeConversationTurn(request()); f.state.refreshGate = deferred();
  const refresh = f.reconciler.reconcileNow(); await until(() => f.state.refreshes === 1);
  f.state.native = true; assert.equal(f.witness().isSettled(), false);
  f.state.refreshGate.resolve(); await refresh; assert.equal(f.witness().isSettled(), true);
});

test("held original start and final authorization keep the foreground lifetime open", async () => {
  const f = fixture(); f.state.startGate = deferred(); f.state.native = true;
  const permission = deferred(); let checks = 0;
  const pending = f.adapter().invokeConversationTurn({...request(), dispatchFence: {
    isCurrent: () => true, async check() {checks++; if (checks === 3) await permission.promise; return true;},
  }});
  await until(() => f.state.starts === 1); await f.reconciler.reconcileNow(); assert.equal(f.witness().isSettled(), false);
  f.state.startGate.resolve(); await until(() => checks === 3); assert.equal(f.witness().isSettled(), false);
  permission.resolve(); assert.equal((await pending).status, "completed"); assert.equal(f.witness().isSettled(), true);
});

test("failed original reconciliation retains custody and cannot adopt a replacement source", async () => {
  const f = fixture(); f.original.refreshSettlement = async () => {throw new Error("Unconfirmed original refresh.");};
  await f.adapter().invokeConversationTurn(request()); await f.reconciler.reconcileNow();
  assert.equal(f.witness().isSettled(), false); assert.equal(f.reconciler.status.pending, 1);
  // Captured original method cannot be replaced to manufacture completion.
  f.original.refreshSettlement = async () => true; f.state.native = true;
  await f.reconciler.reconcileNow(); assert.equal(f.witness().isSettled(), false);
});

test("exact unused source can settle without dispatch but malformed cached proof stays uncertain", async () => {
  const f = fixture(); f.state.unused = true; f.original.start = async () => {throw new Error("Locally fenced nonentry.");};
  assert.equal((await f.adapter().invokeConversationTurn(request())).status, "failed");
  assert.equal(f.witness().isSettled(), true); assert.equal(f.reconciler.status.pending, 0);
  const bad = fixture(); let hooks = 0;
  bad.original.isSettled = () => ({get then() {hooks++; throw new Error("No then hook.");}} as never);
  await bad.adapter().invokeConversationTurn(request()); assert.equal(bad.witness().isSettled(), false);
  bad.state.native = true; await bad.reconciler.reconcileNow(); assert.equal(bad.witness().isSettled(), false); assert.equal(hooks, 0);
});

test("held original cancellation prevents confirmation even if another refresh sees native completion", async () => {
  const f = fixture(); await f.adapter().invokeConversationTurn(request()); f.state.cancelGate = deferred();
  const cancel = f.reconciler.cancelAndReconcile(); await until(() => f.state.cancels === 1);
  f.state.native = true; await f.reconciler.reconcileNow(); assert.equal(f.witness().isSettled(), false);
  f.state.cancelGate.resolve(); await cancel; assert.equal(f.witness().isSettled(), true);
});

test("Stop and terminal status do not replace original native proof", async () => {
  const f = fixture(); await f.adapter().invokeConversationTurn(request());
  await f.reconciler.cancelAndReconcile(); assert.equal(f.witness().isSettled(), false);
  await f.reconciler.settleAfterRuntimeStop(["python"]); assert.equal(f.witness().isSettled(), false);
  assert.equal(f.reconciler.status.pending, 1); f.state.native = true;
  await f.reconciler.reconcileNow(); assert.equal(f.witness().isSettled(), true);
});

test("permission withdrawal suppresses result while physical history remains observable", async () => {
  const f = fixture(); f.state.readGate = deferred(); const r = request();
  const pending = f.adapter().invokeConversationTurn({...r, dispatchFence: {check: async () => f.state.current, isCurrent: () => f.state.current}});
  await until(() => f.state.reads === 1); f.state.current = false; f.state.readGate.resolve();
  assert.equal((await pending).status, "failed"); assert.equal(f.witness().isSettled(), false);
  f.state.native = true; await f.reconciler.reconcileNow(); assert.equal(f.witness().isSettled(), true);
});

test("unknown preparation cannot become unused from missing task or foreground failure", async () => {
  const f = fixture(); f.port.prepareConversationTask = async () => {f.state.prepares++; throw new Error("Unknown original preparation.");};
  assert.equal((await f.adapter().invokeConversationTurn(request())).status, "failed");
  assert.equal(f.witness().isSettled(), false); assert.equal(f.state.generic, 0);
  await f.reconciler.reconcileNow(); assert.equal(f.witness().isSettled(), false);
});

test("malformed falsy preparation replies remain unknown rather than proving nonentry", async () => {
  for (const malformed of [null, false, 0, "", NaN]) {
    const f = fixture(); f.port.prepareConversationTask = async () => {f.state.prepares++; return malformed as never;};
    assert.equal((await f.adapter().invokeConversationTurn(request())).status, "unavailable");
    assert.equal(f.state.prepares, 1); assert.equal(f.state.starts, 0); assert.equal(f.state.generic, 0);
    assert.equal(f.witness().isSettled(), false); await f.reconciler.reconcileNow(); assert.equal(f.witness().isSettled(), false);
  }
});

test("configured registration never downgrades missing or explicitly unsupported preparation", async () => {
  for (const explicit of [false, true]) {
    const f = fixture(); const port = {startTask: f.port.startTask, ...(explicit ? {prepareConversationTask: async () => undefined} : {})};
    const adapter = createPythonConversationalTextGenerationInvocationAdapter(port as never, f.registry, f.options);
    assert.equal((await adapter.invokeConversationTurn(request())).status, "unavailable");
    assert.equal(f.witness().isSettled(), true); assert.equal(f.state.generic, 0); assert.equal(f.reconciler.status.pending, 0);
  }
});

test("refused, throwing and active registration cannot issue work or invent completion", async () => {
  for (const mode of ["false", "throw", "promise", "thenable", "object"] as const) {
    const f = fixture(); let hooks = 0; const capture = f.options.retainOriginalSettlement;
    f.options.retainOriginalSettlement = function(w) {
      capture.call(f.options, w);
      if (mode === "throw") throw new Error("Private detail must not escape.");
      if (mode === "false") return false;
      if (mode === "promise") return Promise.reject(new Error("No asynchronous registration.")) as never;
      if (mode === "thenable") return {get then() {hooks++; throw new Error("Do not invoke.");}} as never;
      return {} as never;
    };
    const result = await f.adapter().invokeConversationTurn(request());
    assert.equal(result.status, "unavailable"); assert.equal(f.witness().isSettled(), mode === "false");
    assert.equal(f.state.prepares, 0); assert.equal(hooks, 0); assert.equal(JSON.stringify(result).includes("Private detail"), false);
  }
});

test("registration callback replacement after lookup cannot enter native preparation", async () => {
  const f = fixture(); const get = f.registry.getModelRecord;
  f.registry.getModelRecord = async () => {f.options.retainOriginalSettlement = () => true; return get();};
  assert.equal((await f.adapter().invokeConversationTurn(request())).status, "blocked");
  assert.equal(f.state.prepares, 0); assert.equal(f.witness().isSettled(), true);
});

test("registration getters, inherited methods and proxies are refused without hooks", () => {
  let hooks = 0; const f = fixture();
  for (const options of [{get retainOriginalSettlement() {hooks++; throw new Error("No getter.");}},
      Object.create({retainOriginalSettlement: () => true}), new Proxy({}, {get() {hooks++; throw new Error("No Proxy.");}})]) {
    assert.throws(() => createPythonConversationalTextGenerationInvocationAdapter(f.port as never, f.registry, options));
  }
  assert.equal(hooks, 0);
});
