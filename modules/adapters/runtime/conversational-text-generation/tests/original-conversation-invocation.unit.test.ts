import assert from "node:assert/strict";
import test, {type TestContext} from "node:test";
import type {ConversationTurnInvocationRequest} from "../../../../application/ports/conversational-execution";
import type {OriginalModelSettlementWitness} from "../../../../application/ports/headless-automation";
import {OwnedTaskReconcilerService} from "../../../../application/services/runtime/owned-task-reconciler.service";
import {createPythonConversationalTextGenerationInvocationAdapter} from "../python-conversational-text-generation.adapter";

const defer = () => {let release!: () => void; const promise = new Promise<void>(r => {release = r;}); return {promise, release};};
const until = async (predicate: () => boolean) => {for (let n = 0; !predicate() && n < 100; n++) await new Promise<void>(r => setImmediate(r)); assert.ok(predicate());};
function request(): ConversationTurnInvocationRequest {
  const source = {workspaceId: "workspace.source", conversationSessionId: "conversation.source", sourceExecutionPlanId: "execution.source",
    sourceCompositionPlanId: "composition.source", sourceRuntimeReadinessBindingId: "readiness.source", executionApprovalId: "approval.source", runtimeReferenceId: "runtime.source"};
  const runtime = {runtimeId: "python-sidecar", capabilityKind: "text-generation" as const,
    runtimeReferenceId: source.runtimeReferenceId, selectedModelRecordId: "model.source"};
  return {source, runtime, context: {contextKind: "protected-conversational-invocation", source, runtime, userTurnContent: "Synthetic question"}};
}

function fixture(t: TestContext, external = false) {
  const reconciler = new OwnedTaskReconcilerService(); reconciler.stopObservation();
  const state = {native: false, current: true, unused: false, gets: 0, prepares: 0, starts: 0, reads: 0, cancels: 0, refreshes: 0,
    caches: 0, generic: 0, registrations: 0, mode: "normal" as "normal" | "decline" | "null" | "throws" | "lost-ack",
    cache: undefined as (() => unknown) | undefined, hook: undefined as ((stage: string) => void | Promise<void>) | undefined};
  let witness: OriginalModelSettlementWitness | undefined, payload: any;
  const cap = {async start() {
    assert.equal(this, cap); state.starts++; await state.hook?.("start");
    if (state.mode === "lost-ack") throw new Error("Synthetic private ACK detail.");
    return {requestId: "original", taskType: "conversation-text-generation", status: "running", accepted: true};
  }, async read() {
    assert.equal(this, cap); state.reads++; await state.hook?.("read");
    return {requestId: "original", taskType: "conversation-text-generation", status: "succeeded", data: {assistantResponseText: "Synthetic reply"}};
  }, async cancel() {
    assert.equal(this, cap); state.cancels++; await state.hook?.("cancel"); return {requestId: "original", status: "running", cancelled: false};
  }, async refreshSettlement() {assert.equal(this, cap); state.refreshes++; await state.hook?.("refresh"); return state.native;},
    isSettled() {assert.equal(this, cap); state.caches++; return (state.cache ? state.cache() : state.native) as boolean;},
    releaseUnused() {assert.equal(this, cap); return state.unused || state.starts === 0;}};
  const port = {async prepareConversationTask(command: any) {
    assert.equal(this, port); state.prepares++; payload = command.payload; await state.hook?.("prepare");
    if (state.mode === "decline") return;
    if (state.mode === "null") return null;
    if (state.mode === "throws") throw new Error("Synthetic private preparation detail.");
    return cap;
  }, async startTask() {state.generic++; throw new Error("No generic dispatch.");}};
  const registry = {async listModels() {state.gets++; return {models: []};}, async getModelRecord() {
    state.gets++; await state.hook?.("lookup"); return {workspaceId: "workspace.source", modelRecordId: "model.source", displayName: "Synthetic",
      source: "local", lifecycleStatus: "validated", artifactForm: "full-model", provider: "huggingface", modelId: "fixture/model",
      taskTags: ["chat"], validationStatus: "valid", createdAt: "2026-12-08T00:00:00Z"} as never;
  }};
  const options: any = {taskReconciler: reconciler, ...(external ? {retainOriginalSettlement(value: OriginalModelSettlementWitness) {
    state.registrations++; witness = value; return true;
  }} : {})};
  const adapter = createPythonConversationalTextGenerationInvocationAdapter(port as never, registry, options);
  const prepare = (raw = request()) => adapter.prepareOriginalConversationInvocation!(raw);
  const permission = {async check() {await state.hook?.("policy"); return state.current;}, isCurrent() {return state.current;}};
  t.after(async () => {state.native = true; state.hook = undefined; await reconciler.reconcileNow(); reconciler.stopObservation();});
  const facts = () => ({gets: state.gets, prepares: state.prepares, starts: state.starts, reads: state.reads,
    cancels: state.cancels, refreshes: state.refreshes, caches: state.caches, generic: state.generic, registrations: state.registrations});
  return {adapter, state, port, cap, registry, options, reconciler, prepare, permission, facts, payload: () => payload, witness: () => witness!};
}

test("private preparation is inert and keeps full valid text/history before any lookup", async t => {
  const f = fixture(t, true), raw = request() as any;
  raw.context.userTurnContent = "Meaningful question. ".repeat(900).slice(0, 16000);
  raw.context.systemInstruction = "Helpful system instruction. ".repeat(700).slice(0, 16000);
  raw.context.history = Array.from({length: 50}, (_, n) => ({role: n % 2 ? "assistant" : "user", content: "Useful history. ".repeat(64).slice(0, 960)}));
  const invocation = f.prepare(raw); assert.ok(invocation); assert.deepEqual(f.facts(),
    {gets: 0, prepares: 0, starts: 0, reads: 0, cancels: 0, refreshes: 0, caches: 0, generic: 0, registrations: 0});
  assert.equal(invocation.isSettled(), false); assert.equal(JSON.stringify(invocation), "{}");
  raw.context.userTurnContent = "Changed"; raw.context.systemInstruction = "Changed"; raw.context.history[0].content = "Changed";
  raw.source.workspaceId = "workspace.changed"; raw.runtime.selectedModelRecordId = "model.changed";
  assert.equal((await invocation.invoke()).status, "completed");
  assert.equal(f.payload().messages.length, 52); assert.equal(f.payload().messages[0].content.length, 16000);
  assert.equal(f.payload().messages[1].content.length, 960); assert.equal(f.payload().messages[51].content.length, 16000);
  assert.equal(f.state.registrations, 1); assert.equal(f.witness().isSettled(), false); assert.equal(invocation.isSettled(), false);
  assert.equal((await invocation.invoke()).status, "unavailable"); assert.equal(f.state.starts, 1);
  f.state.native = true; await f.reconciler.reconcileNow(); assert.equal(invocation.isSettled(), true); assert.equal(f.witness().isSettled(), true);
});

test("private source owns physical completion without an external retention callback", async t => {
  const f = fixture(t), invocation = f.prepare()!;
  assert.equal((await invocation.invoke()).status, "completed"); assert.equal(invocation.isSettled(), false);
  const before = f.facts(); for (let n = 0; n < 10; n++) assert.equal(invocation.isSettled(), false);
  assert.deepEqual(f.facts(), before); f.state.native = true; await f.reconciler.reconcileNow();
  assert.equal(invocation.isSettled(), true); const closed = f.facts(); f.state.current = false;
  assert.equal(invocation.isSettled(), true); assert.deepEqual(f.facts(), closed);
});

for (const stage of ["lookup", "prepare", "start", "read"] as const) test(`private source retains held ${stage} frame after native completion`, async t => {
  const f = fixture(t, true), entered = defer(), held = defer(); let selected = false;
  f.state.native = true; f.state.hook = async point => {if (point === stage && !selected) {selected = true; entered.release(); await held.promise;}};
  const invocation = f.prepare()!, pending = invocation.invoke(); await entered.promise;
  try {await f.reconciler.reconcileNow(); assert.equal(invocation.isSettled(), false); assert.equal(f.witness().isSettled(), false);}
  finally {held.release();}
  assert.equal((await pending).status, "completed"); assert.equal(invocation.isSettled(), true);
});

for (const stage of ["cancel", "refresh"] as const) test(`private source retains original held ${stage} controls`, async t => {
  const f = fixture(t), invocation = f.prepare()!; await invocation.invoke(); const entered = defer(), held = defer();
  f.state.hook = async point => {if (point === stage) {entered.release(); await held.promise;}};
  const pending = stage === "cancel" ? f.reconciler.cancelAndReconcile() : f.reconciler.reconcileNow(); await entered.promise;
  try {f.state.native = true; assert.equal(invocation.isSettled(), false);} finally {held.release();}
  await pending; assert.equal(invocation.isSettled(), true); assert.equal(f.state.generic, 0);
});

test("current permission uses its original receiver and changed methods cannot supply a new grant", async t => {
  const f = fixture(t); let replacement = 0, checks = 0;
  const permission = {async check() {assert.equal(this, permission); checks++; return true;}, isCurrent() {assert.equal(this, permission); return true;}};
  const invocation = f.prepare({...request(), dispatchFence: permission})!; assert.ok(invocation);
  permission.check = async () => {replacement++; return true;};
  assert.equal((await invocation.invoke()).status, "blocked"); assert.equal(f.state.prepares, 0); assert.equal(replacement, 0); assert.equal(checks, 0);
  assert.equal(invocation.isSettled(), true);
  const g = fixture(t), original = g.prepare({...request(), dispatchFence: g.permission})!;
  g.state.hook = point => {if (point === "lookup") g.state.current = false;};
  assert.equal((await original.invoke()).status, "blocked"); assert.equal(g.state.starts, 0); assert.equal(original.isSettled(), true);
});

test("permission checks reject unknown Boolean promises and active thenables without hooks", async t => {
  for (const kind of ["thenable", "promise-false", "current-promise"] as const) {
    const f = fixture(t); let hooks = 0;
    const permission = {check: kind === "thenable" ? (() => ({get then() {hooks++; throw new Error("No hook.");}})) : (async () => false),
      isCurrent: kind === "current-promise" ? (() => Promise.resolve(true)) : (() => true)};
    const invocation = f.prepare({...request(), dispatchFence: permission as never}); assert.ok(invocation);
    assert.equal((await invocation.invoke()).status, "blocked"); assert.equal(f.state.starts, 0); assert.equal(hooks, 0);
    assert.equal(invocation.isSettled(), true);
  }
});

test("unknown native preparation and lost ACK remain held; exact decline proves nonentry", async t => {
  for (const mode of ["decline", "null", "throws", "lost-ack"] as const) {
    const f = fixture(t); f.state.mode = mode; const invocation = f.prepare()!;
    const result = await invocation.invoke(); assert.notEqual(result.status, "completed");
    assert.doesNotMatch(JSON.stringify(result), /private.*detail/); assert.equal(f.state.generic, 0);
    assert.equal(invocation.isSettled(), mode === "decline");
    if (mode === "lost-ack") {f.state.native = true; await f.reconciler.reconcileNow(); assert.equal(invocation.isSettled(), true);}
  }
});

test("malformed original cached completion cannot be replaced with success", async t => {
  const f = fixture(t); let hooks = 0; f.state.cache = () => ({get then() {hooks++; throw new Error("No active proof.");}});
  const invocation = f.prepare()!; assert.equal((await invocation.invoke()).status, "completed"); assert.equal(invocation.isSettled(), false);
  f.state.cache = undefined; f.state.native = true; await f.reconciler.reconcileNow(); assert.equal(invocation.isSettled(), false); assert.equal(hooks, 0);
});

test("source method or reconciler replacement before invocation refuses without lookup or getters", async t => {
  const f = fixture(t), invocation = f.prepare()!; f.port.prepareConversationTask = async () => f.cap;
  assert.equal((await invocation.invoke()).status, "unavailable"); assert.equal(f.state.gets, 0); assert.equal(invocation.isSettled(), true);
  const g = fixture(t), other = g.prepare()!; let hooks = 0;
  Object.defineProperty(g.options, "taskReconciler", {get() {hooks++; throw new Error("No option getter.");}});
  assert.equal((await other.invoke()).status, "unavailable"); assert.equal(g.state.gets, 0); assert.equal(hooks, 0); assert.equal(other.isSettled(), true);
});

test("malformed protected data, association and fences refuse at inert preparation", t => {
  const f = fixture(t); let hooks = 0;
  const getter = Object.defineProperty(request(), "context", {get() {hooks++; throw new Error("No input getter.");}});
  const oversized = request() as any; oversized.context.userTurnContent = "Question ".repeat(3000);
  const foreign = request() as any; foreign.context = {...foreign.context, source: {...foreign.source, workspaceId: "workspace.foreign"}};
  const active = {...request(), dispatchFence: {get check() {hooks++; throw new Error("No fence getter.");}, isCurrent() {return true;}}};
  const proxy = new Proxy(request(), {ownKeys() {hooks++; throw new Error("No proxy hook.");}});
  for (const input of [getter, oversized, foreign, active, proxy]) assert.equal(f.prepare(input as never), undefined);
  assert.equal(hooks, 0); assert.equal(f.state.gets, 0); assert.equal(f.state.prepares, 0);
});

test("private source requires prepared native custody and preserves ordinary default invocation", async t => {
  const f = fixture(t); delete (f.port as any).prepareConversationTask;
  const adapter = createPythonConversationalTextGenerationInvocationAdapter(f.port as never, f.registry, f.options);
  assert.equal(adapter.prepareOriginalConversationInvocation!(request()), undefined); assert.equal(f.state.gets, 0);
  const g = fixture(t); assert.equal((await g.adapter.invokeConversationTurn(request())).status, "completed");
  assert.equal(g.state.starts, 1); assert.equal(g.state.generic, 0);
});

test("private source preserves literal-false nonentry and holds malformed external registration", async t => {
  for (const mode of ["false", "throws", "thenable", "promise"] as const) {
    const f = fixture(t, true); let hooks = 0;
    f.options.retainOriginalSettlement = () => {
      if (mode === "false") return false;
      if (mode === "throws") throw new Error("Synthetic private registration.");
      if (mode === "promise") return Promise.reject(new Error("Synthetic invalid asynchronous registration."));
      return {get then() {hooks++; throw new Error("No registration then.");}};
    };
    // Select the configured original callback at adapter creation.
    const adapter = createPythonConversationalTextGenerationInvocationAdapter(f.port as never, f.registry, f.options);
    const invocation = adapter.prepareOriginalConversationInvocation!(request())!; assert.ok(invocation);
    assert.equal((await invocation.invoke()).status, "unavailable"); assert.equal(f.state.gets, 0); assert.equal(hooks, 0);
    assert.equal(invocation.isSettled(), mode === "false");
  }
});
