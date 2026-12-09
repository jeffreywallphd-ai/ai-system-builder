import assert from "node:assert/strict";
import test from "node:test";
import type {ConversationTurnInvocationRequest, ConversationTurnInvocationPort, OriginalConversationInvocation} from "../../../../application/ports/conversational-execution";
import {composeLazyOriginalConversationPort} from "../composeLazyOriginalConversationPort";

function request(): ConversationTurnInvocationRequest {
  const source = {workspaceId: "workspace.source", conversationSessionId: "conversation.source", sourceExecutionPlanId: "execution.source",
    sourceCompositionPlanId: "composition.source", sourceRuntimeReadinessBindingId: "readiness.source", executionApprovalId: "approval.source", runtimeReferenceId: "runtime.source"};
  const runtime = {runtimeId: "python-sidecar", capabilityKind: "text-generation" as const,
    runtimeReferenceId: source.runtimeReferenceId, selectedModelRecordId: "model.source"};
  return {source, runtime, context: {contextKind: "protected-conversational-invocation", source, runtime,
    userTurnContent: "Synthetic question", systemInstruction: "Synthetic system instruction"}};
}
const defer = () => {let release!: () => void; const promise = new Promise<void>(r => {release = r;}); return {promise, release};};
function fixture() {
  let resolved = 0, invoked = 0, factories = 0, native = false, received: ConversationTurnInvocationRequest | undefined;
  const child: OriginalConversationInvocation = {async invoke() {invoked++; return {status: "completed", assistantResponseText: "Synthetic reply"};},
    isSettled() {return native;}};
  const source: ConversationTurnInvocationPort = {async invokeConversationTurn(raw) {received = raw; invoked++; return {status: "completed", assistantResponseText: "Default reply"};},
    prepareOriginalConversationInvocation(raw) {received = raw; factories++; return child;}};
  const configuration = {async resolve() {resolved++; return source;}};
  const port = composeLazyOriginalConversationPort(configuration);
  return {child, source, configuration, port, prepare: (raw = request()) => port.prepareOriginalConversationInvocation!(raw)!,
    facts: () => ({resolved, invoked, factories}), received: () => received!, native: (value: boolean) => {native = value;}};
}
test("private lazy capture is inert, preserves full input and uses one original invocation", async () => {
  const f = fixture(), initial = request(), raw = {...initial, context: {...initial.context}};
  const text = "Synthetic question. ".repeat(800);
  raw.context.userTurnContent = text;
  const original = f.prepare(raw);
  assert.deepEqual(f.facts(), {resolved: 0, invoked: 0, factories: 0});
  raw.context.userTurnContent = "Changed caller text";
  assert.equal(original.isSettled(), false);
  assert.equal((await original.invoke()).status, "completed");
  assert.equal(f.received().context.userTurnContent, text);
  assert.equal(f.received().context.systemInstruction, "Synthetic system instruction");
  assert.equal(original.isSettled(), false);
  f.native(true); assert.equal(original.isSettled(), true);
  assert.equal((await original.invoke()).status, "unavailable");
  assert.deepEqual(f.facts(), {resolved: 1, invoked: 1, factories: 1});
});
test("default lazy invocation preserves the original public behavior", async () => {
  const f = fixture(), raw = request();
  assert.deepEqual(await f.port.invokeConversationTurn(raw), {status: "completed", assistantResponseText: "Default reply"});
  assert.equal(f.received(), raw); assert.deepEqual(f.facts(), {resolved: 1, invoked: 1, factories: 0});
});
test("held resolution and reply retain the original outer frame even with a positive child cache", async () => {
  const resolved = defer(), reply = defer(), f = fixture(); f.native(true);
  f.configuration.resolve = async () => {await resolved.promise; return f.source;};
  // Capture this exact resolver, not the configuration's earlier method.
  const port = composeLazyOriginalConversationPort(f.configuration);
  f.child.invoke = async () => {await reply.promise; return {status: "completed", assistantResponseText: "Held reply"};};
  const original = port.prepareOriginalConversationInvocation!(request())!, pending = original.invoke();
  try {assert.equal(original.isSettled(), false); resolved.release(); await new Promise<void>(r => setImmediate(r)); assert.equal(original.isSettled(), false);}
  finally {resolved.release(); reply.release();}
  assert.equal((await pending).status, "completed"); assert.equal(original.isSettled(), true);
});
for (const mode of ["missing", "throws", "async", "malformed", "resolve-rejection"] as const)
  test(`${mode} original source stays unknown and never falls back to public invocation`, async () => {
    const f = fixture(); f.native(true);
    if (mode === "missing") delete f.source.prepareOriginalConversationInvocation;
    if (mode === "throws") f.source.prepareOriginalConversationInvocation = () => {throw new Error("Synthetic private factory failure");};
    if (mode === "async") f.source.prepareOriginalConversationInvocation = (() => Promise.reject(new Error("Invalid factory"))) as never;
    if (mode === "malformed") f.source.prepareOriginalConversationInvocation = (() => ({invoke: f.child.invoke})) as never;
    const configuration = {resolve: mode === "resolve-rejection" ? async () => {throw new Error("Synthetic resolver failure");} : async () => f.source};
    const original = composeLazyOriginalConversationPort(configuration).prepareOriginalConversationInvocation!(request())!;
    assert.deepEqual(await original.invoke(), {status: "unavailable"}); assert.equal(original.isSettled(), false); assert.equal(f.facts().invoked, 0);
  });
test("only an explicit original factory decline proves unused work", async () => {
  const f = fixture(); f.source.prepareOriginalConversationInvocation = () => undefined;
  const original = f.prepare(); assert.equal((await original.invoke()).status, "unavailable"); assert.equal(original.isSettled(), true);
});
test("a changed resolver before invocation is known unused without resolving", async () => {
  const f = fixture(), original = f.prepare(); f.configuration.resolve = async () => f.source;
  assert.equal((await original.invoke()).status, "unavailable"); assert.equal(original.isSettled(), true);
  assert.deepEqual(f.facts(), {resolved: 0, invoked: 0, factories: 0});
});
test("a changed original cache cannot be adopted as completion proof", async () => {
  const f = fixture(), original = f.prepare(); await original.invoke(); f.child.isSettled = () => true;
  assert.equal(original.isSettled(), false); f.native(true); assert.equal(original.isSettled(), false);
});
test("active cache and Promise hooks cannot produce physical completion", async () => {
  const f = fixture(); let hooks = 0;
  const promise = Promise.resolve(true); Object.defineProperty(promise, "then", {get() {hooks++; throw new Error("Active then");}});
  f.child.isSettled = (() => promise) as never;
  const original = f.prepare(); await original.invoke(); assert.equal(original.isSettled(), false); assert.equal(hooks, 0);
});
test("an outcome gaining a then accessor after fulfillment is never assimilated", async () => {
  const f = fixture(); let hooks = 0;
  f.child.invoke = (() => {
    const result = {status: "completed", assistantResponseText: "Synthetic reply"}, promise = Promise.resolve(result);
    Object.defineProperty(result, "then", {get() {hooks++; throw new Error("Active result");}}); return promise;
  }) as never;
  const original = f.prepare(); assert.deepEqual(await original.invoke(), {status: "unavailable"}); assert.equal(hooks, 0);
  f.native(true); assert.equal(original.isSettled(), true);
});
test("proxy input is refused without invoking its traps or the resolver", () => {
  const f = fixture(); let traps = 0;
  const raw = new Proxy(request(), {ownKeys() {traps++; throw new Error("Active input");}});
  assert.equal(f.port.prepareOriginalConversationInvocation!(raw), undefined); assert.equal(traps, 0);
  assert.deepEqual(f.facts(), {resolved: 0, invoked: 0, factories: 0});
});
