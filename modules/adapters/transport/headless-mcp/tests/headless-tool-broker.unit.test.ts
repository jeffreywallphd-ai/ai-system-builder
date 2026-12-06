import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test} from "node:test";
import {createHeadlessToolBroker} from "../createHeadlessToolBroker";
import type {HeadlessCatalogForward} from "../registerHeadlessToolCatalog";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import {createWorkspaceId} from "../../../../contracts/workspace";

const context = () => ({signal: new AbortController().signal, isCurrent: () => true});
const request = {name: "aisb_host_describe", argumentsJson: "{}"};
const forbidden = {ok: false, code: "headless.forbidden"} as const;

test("same schema rejects malformed, extra, unknown and oversized inputs without forward dispatch", async () => {
  let calls = 0;
  const broker = createHeadlessToolBroker({forward: async () => {calls++; return forbidden;}});
  for (const bad of ["null", "[]", "{", '{"extra":true}', '{"__proto__":{}}', '"' + "x".repeat(16384) + '"']) {
    assert.equal((await broker.call({...request, argumentsJson: bad}, context())).kind, "not-dispatched");
  }
  assert.equal((await broker.call({...request, name: "aisb_create_system"}, context())).kind, "not-dispatched");
  assert.equal((await broker.call({...request, name: "arbitrary.exec"}, context())).kind, "not-dispatched");
  assert.equal(calls, 0);
  assert.deepEqual(await broker.call(request, context()), {kind: "reply", resultJson: JSON.stringify(forbidden), isError: true});
  assert.equal(calls, 1);
});

test("authoring dispatch preserves the original create parser, scope and idempotency key", async () => {
  const host = randomUUID(), workspace = createWorkspaceId("shared-catalog-fixture"), key = randomUUID();
  assert(isHeadlessHostIncarnationId(host));
  let captured: unknown;
  const broker = createHeadlessToolBroker({enableAuthoring: true, forward: async input => {captured = input; return forbidden;}});
  const args = {hostIncarnationId: host, workspaceId: workspace,
    templateId: "reference.controlled-chatbot@1.0.0", name: "Synthetic system", idempotencyKey: key};
  assert.equal((await broker.call({name: "aisb_create_system", argumentsJson: JSON.stringify(args)}, context())).kind, "reply");
  assert.deepEqual(captured, {version: HEADLESS_CONTRACT_VERSION, operation: "systems.create", input: args});
  captured = undefined;
  await broker.call({name: "aisb_create_system", argumentsJson: JSON.stringify({...args, approved: true})}, context());
  assert.equal(captured, undefined);
  const denied = await broker.call({name: "aisb_create_system", argumentsJson: JSON.stringify({...args, name: " "})}, context());
  assert.deepEqual(denied, {kind: "not-dispatched", code: "headless.invalid-request"});
  assert.equal(captured, undefined);
});

test("earlier fixed outcomes cannot contaminate later calls or another broker", async () => {
  const broker = createHeadlessToolBroker({forward: async () => ({ok: false, code: "headless.unavailable"})});
  const cases = [{name: "unknown", argumentsJson: "{}"}, request];
  for (const input of cases) {
    const previous = await broker.call(input, context()), original = {...previous};
    assert(Object.isFrozen(previous));
    assert.equal(Reflect.set(previous, "kind", "reply"), false);
    assert.equal(Reflect.set(previous, "code", "changed"), false);
    assert.deepEqual(await broker.call(input, context()), original);
    assert.deepEqual(await createHeadlessToolBroker({forward: async () => ({ok: false, code: "headless.unavailable"})})
      .call(input, context()), original);
  }
  const previous = await createHeadlessToolBroker({}).call(request, context());
  assert(Object.isFrozen(previous)); assert.equal(Reflect.set(previous, "kind", "reply"), false);
  assert.deepEqual(await createHeadlessToolBroker({}).call(request, context()), {kind: "not-dispatched", code: "headless.unavailable"});
});

test("cancelled, stale and throwing authority deny before dispatch, including the async schema wait", async () => {
  let calls = 0;
  const broker = createHeadlessToolBroker({forward: async () => {calls++; return forbidden;}});
  const abort = new AbortController(); abort.abort();
  for (const c of [{signal: abort.signal, isCurrent: () => true}, {...context(), isCurrent: () => false},
    {...context(), isCurrent: () => {throw new Error("private authority detail");}}])
    assert.equal((await broker.call(request, c)).kind, "not-dispatched");
  const changing = {...context(), isCurrent: (() => {let checks = 0; return () => ++checks === 1;})()};
  assert.equal((await broker.call(request, changing)).kind, "not-dispatched");
  assert.equal(calls, 0);
});

test("late replies, cancellation, transport errors and unavailable replies preserve uncertainty without retry", async () => {
  for (const mode of ["stale", "abort", "throw", "unavailable"] as const) {
    const abort = new AbortController(); let valid = true, calls = 0;
    const broker = createHeadlessToolBroker({forward: async () => {
      calls++; await Promise.resolve();
      if (mode === "stale") valid = false;
      if (mode === "abort") abort.abort();
      if (mode === "throw") throw new Error("private transport detail");
      return mode === "unavailable" ? {ok: false, code: "headless.unavailable"} : forbidden;
    }});
    assert.deepEqual(await broker.call(request, {signal: abort.signal, isCurrent: () => valid}),
      {kind: "unconfirmed", code: "headless.unavailable"});
    assert.equal(calls, 1);
  }
});

test("per-invocation dispatch tracking cannot contaminate a concurrent call using the same signal", async () => {
  let release!: () => void;
  const held = new Promise<void>(resolve => {release = resolve;}); let calls = 0;
  const broker = createHeadlessToolBroker({forward: async () => {if (++calls === 1) {await held; throw new Error("private");} return forbidden;}});
  const shared = context(), first = broker.call(request, shared);
  await new Promise<void>(resolve => setImmediate(resolve));
  const second = await broker.call(request, shared); release();
  assert.equal(second.kind, "reply"); assert.equal((await first).kind, "unconfirmed"); assert.equal(calls, 2);
});

test("the existing result byte limit rejects oversized or malformed forward results after dispatch", async () => {
  // Deliberately hostile adapter doubles exercise the runtime boundary, not typed production providers.
  for (const value of [{ok: false, code: "headless.forbidden", text: "x".repeat(128 * 1024)},
    {ok: "invalid"}, {ok: true, get circular() {return this;}}]) {
    const forward = (async () => value) as unknown as HeadlessCatalogForward;
    assert.equal((await createHeadlessToolBroker({forward}).call(request, context())).kind, "unconfirmed");
  }
  assert.equal((await createHeadlessToolBroker({}).call(request, context())).kind, "not-dispatched");
});

test("progressive context selects only enabled tools and fixed captured public guides within the budget", () => {
  const guides = {overview: "Public feature overview", assets: "Public Asset guide"};
  const broker = createHeadlessToolBroker({guides}); guides.assets = "changed after capture";
  const selected = broker.describe({toolNames: ["aisb_host_describe"], guideIds: ["assets"]})!;
  assert.equal(selected.tools.length, 1); assert.deepEqual(selected.guides, [{id: "assets", text: "Public Asset guide"}]);
  assert.equal(broker.describe({toolNames: ["aisb_create_system"], guideIds: []}), undefined);
  assert.equal(broker.describe({toolNames: ["aisb_host_describe", "aisb_host_describe"], guideIds: []}), undefined);
  assert.equal(broker.describe({toolNames: [], guideIds: ["models"]}), undefined);
  assert.throws(() => createHeadlessToolBroker({guides: {overview: "x".repeat(256 * 1024)}}));
  assert.throws(() => createHeadlessToolBroker({guides: {arbitrary: "not a guide"} as never}));
  assert(Object.isFrozen(broker.listTools())); assert(Object.isFrozen(broker.listTools()![0].annotations));
});
