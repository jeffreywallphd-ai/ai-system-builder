import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test} from "node:test";
import {composeOriginalModelInvocationScope, type OriginalModelInvocationCapture} from "../originalModelInvocationScope";
import {composeDesktopHeadlessReads} from "../../../desktop/composition/composeDesktopHeadlessReads";
import {composeManagedAgentReads} from "../../../server/composition/composeManagedAgentReads";
import {createHeadlessToolBroker} from "../../../../adapters/transport/headless-mcp/createHeadlessToolBroker";
import {HEADLESS_CONTRACT_VERSION, HEADLESS_READ_OPERATIONS, isHeadlessHostIncarnationId,
  type HeadlessReadResult} from "../../../../contracts/headless";
import {createOrganizationId} from "../../../../contracts/organization";
import {composeOriginalHeadlessReadLifetime} from "../composeOriginalHeadlessReadLifetime";
import type {HeadlessAutomationInvocation} from "../../../../application/ports/headless-automation";

function fixture(managed: boolean, capture?: object) {
  const host = randomUUID(); assert.ok(isHeadlessHostIncarnationId(host));
  const identity = {organizationId: createOrganizationId("original-read-test"), principalId: "synthetic-person"};
  let calls = 0, nativeDone = false, addNative = false;
  let dispatch!: (request: unknown) => Promise<HeadlessReadResult>;
  const broker = createHeadlessToolBroker({managed, async forward(request) {
    if (addNative) assert.equal(originals.retainOriginalModel({isSettled: () => nativeDone}), true);
    return dispatch(request);
  }});
  const originals = composeOriginalModelInvocationScope(broker);
  const base = {hostIncarnationId: host, originalModelInvocationCapture: (capture ?? originals) as OriginalModelInvocationCapture,
    authorization: {async authorizeWorkspaceOperation() {}},
    isOpen: () => true};
  if (managed) {
    const options = {...base, contexts: {getCurrentOrganizationContext() {calls++; return identity;}},
      workspaces: {async readWorkspace() {assert.fail("No workspace read for host metadata.");}},
      systems: {read: {async execute() {assert.fail();}}, listTemplates: {async execute() {assert.fail();}}}};
    const read = composeManagedAgentReads(options);
    dispatch = request => read(request as never, identity, () => true);
  } else {
    const options = {...base, identity, workspaceRepository: {async readWorkspace() {assert.fail();}},
      getUseCases() {assert.fail("No System source for host metadata.");}};
    const read = composeDesktopHeadlessReads(options);
    dispatch = request => read(request, async () => {calls++; return {...identity, registeredClientId: "synthetic-client",
      workspaceIds: [], operations: HEADLESS_READ_OPERATIONS};});
  }
  return {originals, dispatch, get calls() {return calls;}, set nativeDone(value: boolean) {nativeDone = value;},
    set addNative(value: boolean) {addNative = value;}, prepare() {
      const invocation = originals.tools.prepare({name: "aisb_host_describe", argumentsJson: "{}"},
        {signal: new AbortController().signal, isCurrent: () => true}); assert.ok(invocation); return invocation;
    }, hostRequest: {version: HEADLESS_CONTRACT_VERSION, operation: "host.describe", input: {}}};
}

const unavailable = {ok: false, code: "headless.unavailable"} as const;
function ownedRead(source: () => Promise<HeadlessReadResult>) {
  let original: HeadlessAutomationInvocation<unknown> | undefined;
  const options = {originalModelInvocationCapture: {retainOriginalInvocation(value: HeadlessAutomationInvocation<unknown>) {
    original = value; return true;
  }}};
  const read = composeOriginalHeadlessReadLifetime(options, source);
  return {read, options, get original() {assert.ok(original); return original;}};
}

test("absent read selection retains its exact original source and result", async () => {
  let calls = 0;
  const reply = {ok: false, code: "headless.forbidden"} as const;
  const source = async () => {calls++; return reply;};
  const read = composeOriginalHeadlessReadLifetime({}, source);
  assert.equal(read, source); assert.equal(await read(), reply); assert.equal(calls, 1);
});

test("open original read I/O stays unsettled until its own Promise closes", async () => {
  let release!: (value: HeadlessReadResult) => void;
  const pending = new Promise<HeadlessReadResult>(resolve => {release = resolve;});
  const f = ownedRead(() => pending), result = f.read();
  assert.equal(await f.original.isSettled(), false);
  release(unavailable); assert.deepEqual(await result, unavailable);
  assert.equal(await f.original.isSettled(), true);
  assert.deepEqual(await f.original.invoke(), unavailable, "An original read cannot be replayed.");
});

test("genuine source rejection closes only its original read and returns fixed diagnostics", async () => {
  const f = ownedRead(() => Promise.reject(new Error("Synthetic private diagnostic.")));
  assert.deepEqual(await f.read(), unavailable);
  assert.equal(await f.original.isSettled(), true);
});

test("unsupported source returns, own then hooks and synchronous throws stay unknown", async () => {
  for (const kind of ["thenable", "own-then", "throw", "plain"] as const) {
    let hooks = 0;
    const f = ownedRead(() => {
      if (kind === "throw") throw new Error("Synthetic private diagnostic.");
      if (kind === "plain") return unavailable as never;
      const value = kind === "own-then" ? Promise.resolve(unavailable) : {};
      Object.defineProperty(value, "then", {get() {hooks++; throw new Error("Never call this hook.");}});
      return value as Promise<HeadlessReadResult>;
    });
    assert.deepEqual(await f.read(), unavailable);
    assert.equal(await f.original.isSettled(), false);
    assert.equal(hooks, 0);
  }
});

test("malformed, replaced and asynchronous registrations cannot start a read", async () => {
  let calls = 0, hooks = 0;
  const source = async () => {calls++; return unavailable;};
  const getter = Object.defineProperty({}, "originalModelInvocationCapture", {get() {hooks++; throw Error();}});
  const badMethod = {originalModelInvocationCapture: Object.defineProperty({}, "retainOriginalInvocation", {get() {hooks++; throw Error();}})};
  for (const options of [getter, badMethod, {originalModelInvocationCapture: {}},
    {originalModelInvocationCapture: {async retainOriginalInvocation() {throw Error("Synthetic refusal.");}}},
    {originalModelInvocationCapture: {retainOriginalInvocation() {return false;}}}]) {
    assert.deepEqual(await composeOriginalHeadlessReadLifetime(options, source)(), unavailable);
  }
  const options = {originalModelInvocationCapture: {retainOriginalInvocation() {return true;}}};
  const read = composeOriginalHeadlessReadLifetime(options, source);
  options.originalModelInvocationCapture.retainOriginalInvocation = () => {hooks++; return true;};
  assert.deepEqual(await read(), unavailable);
  assert.equal(hooks, 0); assert.equal(calls, 0);
});

test("registration reentry cannot execute an original before registration finishes", async () => {
  let calls = 0, early: Promise<unknown> | undefined;
  const read = composeOriginalHeadlessReadLifetime({originalModelInvocationCapture: {
    retainOriginalInvocation(original: HeadlessAutomationInvocation<unknown>) {early = original.invoke(); return true;},
  }}, async () => {calls++; return unavailable;});
  assert.deepEqual(await read(), unavailable);
  assert.deepEqual(await early, unavailable);
  assert.equal(calls, 0);
});

for (const managed of [false, true]) {
  const host = managed ? "Managed" : "Desktop";
  test(`${host}: actual finite broker and original read close their own I/O`, async () => {
    const f = fixture(managed), original = f.prepare();
    assert.equal(await original.isSettled(), false);
    const reply = await original.invoke(); assert.equal(reply.kind, "reply");
    if (reply.kind !== "reply") assert.fail();
    assert.equal(JSON.parse(reply.resultJson).ok, true);
    assert.ok(f.calls > 0);
    assert.equal(await original.isSettled(), true, "Completed original metadata must not keep the lane occupied.");
  });
  test(`${host}: closed metadata cannot retire a separately retained native owner`, async () => {
    const f = fixture(managed); f.addNative = true;
    const original = f.prepare(); assert.equal((await original.invoke()).kind, "reply");
    assert.equal(await original.isSettled(), false);
    f.nativeDone = true;
    assert.equal(await original.isSettled(), true);
  });
  test(`${host}: a declined original registration denies before read I/O`, async () => {
    const f = fixture(managed, {retainOriginalInvocation() {return false;}});
    const reply = await f.dispatch(f.hostRequest);
    assert.deepEqual(reply, {ok: false, code: "headless.unavailable"});
    assert.equal(f.calls, 0);
  });
}
