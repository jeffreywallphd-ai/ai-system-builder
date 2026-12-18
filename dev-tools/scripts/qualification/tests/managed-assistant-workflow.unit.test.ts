import assert from "node:assert/strict";
import test from "node:test";
import {EventEmitter} from "node:events";
import {setTimeout as delay} from "node:timers/promises";
import {startAssistantWorkflowServer} from "../visual-composer/desktop-assistant-workflow-profile";
import {readManagedAssistantFixtureSelection, receiveManagedAssistantFixtureSelection,
  composeManagedAssistantQualificationFetch, MANAGED_ASSISTANT_WORKFLOW_ARGUMENTS,
  readManagedAssistantObservation, observeManagedAssistantOperation, managedAssistantObservationDeadline,
  type ManagedAssistantBootstrapChannel} from "../visual-composer/managed-assistant-workflow-profile";

test("Managed loopback timing only measures the matching original provider continuation", async () => {
  const fixture = await startAssistantWorkflowServer({measureProviderRounds: true});
  const send = (input: unknown[]) => fetch(fixture.selection.url, {
    method: "POST",
    headers: {"content-type": "application/json", "x-aisb-qualification": fixture.selection.nonce},
    body: JSON.stringify({input}), redirect: "error", signal: AbortSignal.timeout(3000),
  });
  const pending = async () => {
    const deadline = performance.now() + 2000;
    while (!fixture.protocol.snapshot().pending && performance.now() < deadline) await delay(5);
    assert.ok(fixture.protocol.snapshot().pending);
    return fixture.protocol.snapshot().revision;
  };
  try {
    const request = send([{role: "user", content: "Read the synthetic fixture."}]);
    void request.catch(() => {});
    assert.equal(await pending(), 1);
    fixture.protocol.tool("aisb_host_describe", "{}");
    assert.match(await (await request).text(), /qualification-call-1/);
    assert.equal(fixture.readRoundTiming(2), undefined);
    await assert.rejects(send([{type: "function_call_output", call_id: "unmatched", output: "{}"}]));
    assert.equal(fixture.readRoundTiming(2), undefined);
    const next = send([{type: "function_call_output", call_id: "qualification-call-1", output: '{"ok":true}'}]);
    void next.catch(() => {});
    assert.equal(await pending(), 2);
    assert.equal(fixture.readRoundTiming(3), undefined);
    const sample = fixture.readRoundTiming(2);
    assert.ok(sample);
    assert.deepEqual(Object.keys(sample).sort(), ["continuationMs", "observerDelayMs", "responseFlushMs"]);
    assert.ok(Object.values(sample).every(value => Number.isInteger(value) && value >= 0));
    assert.equal(fixture.readRoundTiming(2), undefined);
    fixture.protocol.text();
    assert.match(await (await next).text(), /response.completed/);
  } finally {await fixture.close();}
});

test("the Managed runtime observation uses the existing original turn cutoff", () => {
  assert.equal(managedAssistantObservationDeadline(10_000), 30_000);
  assert.equal(managedAssistantObservationDeadline(20_000, 10_000), 70_000);
  assert.equal(managedAssistantObservationDeadline(65_000, 10_000), 70_000);
  assert.equal(managedAssistantObservationDeadline(73_000, 10_000), 70_000);
});

test("the Managed install observer keeps the owner Promise and fixed refusal label", async () => {
  const result = Promise.resolve({ok: false, code: "synthetic private detail"});
  const marks: string[] = [];
  const call = observeManagedAssistantOperation("install", (_command: object) => result, stage => {marks.push(stage);});
  assert.equal(call({action: "start"}), result);
  assert.equal(call({action: "install"}), result);
  await result;
  assert.deepEqual(marks, ["install-owner-entered", "install-owner-refused"]);
  const unknown = Promise.resolve({private: true});
  const unknownInstall = observeManagedAssistantOperation("install", (_command: object) => unknown, stage => {marks.push(stage);});
  assert.equal(unknownInstall({action: "install"}), unknown);
  await unknown;
  assert.deepEqual(marks, ["install-owner-entered", "install-owner-refused", "install-owner-entered"]);
});

const selection = Object.freeze({url: "http://127.0.0.1:34567/provider", nonce: "a".repeat(64)});
test("the fixed Managed assistant profile admits only copied loopback fixture data", () => {
  const parsed = readManagedAssistantFixtureSelection(selection);
  assert.deepEqual(parsed, selection); assert.notEqual(parsed, selection); assert.ok(Object.isFrozen(parsed));
  assert.deepEqual(MANAGED_ASSISTANT_WORKFLOW_ARGUMENTS,
    ["--import", "tsx", "dev-tools/scripts/qualification/visual-composer/managed-assistant-workflow.ts"]);
  let hooks = 0;
  const accessor = Object.defineProperty({nonce: selection.nonce}, "url", {get() {hooks++; return selection.url;}});
  for (const value of [null, [], new Proxy(selection, {}), Promise.resolve(selection), accessor,
    {...selection, extra: true}, {...selection, nonce: "private-value"},
    ...["https://api.openai.com/provider", "http://localhost:34567/provider", "http://127.0.0.1/provider",
      "http://user@127.0.0.1:34567/provider", "http://127.0.0.1:34567/provider?x=1",
      "http://127.0.0.1:34567/other"].map(url => ({...selection, url}))])
    assert.throws(() => readManagedAssistantFixtureSelection(value), /transport is unavailable/);
  assert.equal(hooks, 0);
});

test("assistant edit marks retain original Promise identity and carry only finite metadata", async () => {
  const message = {type: "assistant-workflow-observation", stage: "edit-entered"};
  assert.equal(readManagedAssistantObservation(message), "edit-entered");
  let getterCalls = 0, calls = 0;
  const accessor = Object.defineProperty({type: message.type}, "stage", {get() {getterCalls++; return message.stage;}});
  for (const invalid of [null, [], accessor, new Proxy(message, {}), {...message, extra: true}, {...message, stage: "private error"}])
    assert.equal(readManagedAssistantObservation(invalid), undefined);

  const marks: string[] = [], owner = Object.freeze({}), edit = Object.freeze({operation: "systems.apply-edits"});
  const context = Object.freeze({});
  const expected = Promise.resolve(Object.freeze({ok: true, value: {kind: "committed"}}));
  const observed = observeManagedAssistantOperation("edit", function(this: unknown, value: object, suppliedContext: object) {
    assert.equal(this, owner); assert.equal(suppliedContext, context); assert.ok(value); calls++; return expected;
  }, stage => {marks.push(stage); throw new Error("Advisory callback failed.");});
  assert.equal(observed.call(owner, {operation: "systems.preview-edits"}, context), expected);
  assert.equal(observed.call(owner, edit, context), expected);
  await expected;
  assert.deepEqual(marks, ["edit-entered", "edit-committed"]);
  assert.equal(calls, 2);
  const refused = Promise.resolve(Object.freeze({ok: false, code: "safely refused"}));
  const denied = observeManagedAssistantOperation("edit", (_value: object) => refused, stage => {marks.push(stage);});
  assert.equal(denied.call(owner, edit), refused);
  await refused;
  assert.deepEqual(marks.slice(-2), ["edit-entered", "edit-settled"]);

  const failure = new Error("Private original failure");
  const originalFailure = Promise.reject(failure);
  const failing = observeManagedAssistantOperation("edit", (_value: object) => originalFailure, stage => {marks.push(stage);});
  assert.equal(failing.call(owner, edit), originalFailure);
  await assert.rejects(originalFailure, error => error === failure);
  assert.deepEqual(marks.slice(-2), ["edit-entered", "edit-threw"]);
  const custom = Promise.resolve("private result");
  Object.defineProperty(custom, "constructor", {get() {getterCalls++; throw failure;}});
  const unusual = observeManagedAssistantOperation("edit", (_value: object) => custom, stage => {marks.push(stage);});
  assert.equal(unusual.call(owner, edit), custom);
  assert.equal(marks.at(-1), "edit-entered");
  assert.equal(getterCalls, 0);
});


function channel(action: (events: EventEmitter, done: (error?: Error | null) => void) => void) {
  const events = new EventEmitter();
  const owner: ManagedAssistantBootstrapChannel = {
    once(event, listener) {return events.once(event, listener);},
    removeListener(event, listener) {return events.removeListener(event, listener);},
    send(message, done) {assert.deepEqual(message, {type: "assistant-workflow-awaiting"}); action(events, done); return true;},
  };
  return {events, owner};
}
test("the original private parent message is one-use and removes both listeners", async () => {
  const f = channel(events => queueMicrotask(() => events.emit("message", {type: "assistant-workflow-selection", selection})));
  assert.deepEqual(await receiveManagedAssistantFixtureSelection(f.owner), selection);
  assert.equal(f.events.listenerCount("message") + f.events.listenerCount("disconnect"), 0);
  f.events.emit("message", {type: "assistant-workflow-selection", selection: {...selection, nonce: "b".repeat(64)}});
  assert.equal(f.events.listenerCount("message"), 0);
});
for (const mode of ["unknown", "malformed", "disconnect", "send-error", "send-throw"] as const)
test(`private Managed bootstrap refuses ${mode} without listener leaks`, async () => {
  const f = channel((events, done) => {
    if (mode === "send-throw") throw new Error("Private transport detail must not escape.");
    queueMicrotask(() => {
      if (mode === "disconnect") events.emit("disconnect");
      else if (mode === "send-error") done(new Error("Private transport detail must not escape."));
      else events.emit("message", mode === "unknown" ? {type: "shutdown"} : {type: "assistant-workflow-selection", selection: {}});
    });
  });
  await assert.rejects(receiveManagedAssistantFixtureSelection(f.owner), error =>
    error instanceof Error && error.message === "The controlled Managed assistant transport is unavailable.");
  assert.equal(f.events.listenerCount("message") + f.events.listenerCount("disconnect"), 0);
});

test("a silent private parent cannot leave Managed startup waiting indefinitely", {timeout: 12_000}, async () => {
  const f = channel(() => {});
  await assert.rejects(receiveManagedAssistantFixtureSelection(f.owner), /transport is unavailable/);
  assert.equal(f.events.listenerCount("message") + f.events.listenerCount("disconnect"), 0);
});

test("only the exact local login public-key GET uses original HTTPS; provider requests stay synthetic", async () => {
  const endpoint = "https://127.0.0.1:34568/jwks"; let originals = 0, providers = 0;
  const original: typeof fetch = async (input, init) => {
    originals++; assert.equal(input, endpoint); assert.equal(init?.redirect, "error");
    assert.equal(new Headers(init?.headers).has("authorization"), false); return Response.json({keys: []});
  };
  const provider: typeof fetch = async input => {
    if (input !== "https://api.openai.com/v1/responses") throw new Error("Fixed provider refusal.");
    providers++; return new Response("synthetic");
  };
  const selected = composeManagedAssistantQualificationFetch(endpoint, original, provider);
  const signal = new AbortController().signal;
  await selected(endpoint, {method: "GET", signal, headers: {accept: "application/json", "user-agent": "jose/synthetic"}});
  await selected("https://api.openai.com/v1/responses", {method: "POST", body: "synthetic"});
  const deniedInputs: RequestInit[] = [{method: "POST"}, {method: "GET", body: "private"},
    {method: "GET", headers: {authorization: "private"}}, {method: "GET", headers: {cookie: "private"}},
    {method: "GET", headers: {accept: "a".repeat(257)}}];
  for (const init of deniedInputs) await assert.rejects(selected(endpoint, init), /transport is unavailable/);
  await assert.rejects(selected("https://external.invalid/jwks", {method: "GET"}), /Fixed provider refusal/);
  assert.deepEqual([originals, providers], [1, 1]);
  for (const invalid of ["https://external.invalid/jwks", "https://localhost:34568/jwks", "http://127.0.0.1:34568/jwks",
    endpoint + "?query=1", "https://user@127.0.0.1:34568/jwks", undefined])
    assert.throws(() => composeManagedAssistantQualificationFetch(invalid, original, provider), /transport is unavailable/);
});
