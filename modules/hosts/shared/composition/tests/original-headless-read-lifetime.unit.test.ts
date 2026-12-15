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
import {composeOriginalHeadlessReadLifetime, composeOriginalHeadlessPlanMetadataLifetime,
  composeOriginalHeadlessPlanStepLifetime, composeOriginalHeadlessSystemTestReadLifetime,
  composeOriginalHeadlessSystemTestCancelLifetime, composeOriginalHeadlessSystemBuildCancelLifetime} from "../composeOriginalHeadlessReadLifetime";
import {composeOriginalHeadlessImageActionLifetime} from "../composeOriginalHeadlessReadLifetime";
import {captureOriginalTrainingInvocationRegistration} from "../originalModelInvocationScope";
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

test("fixed image lifetime requires an original and owns setup independently of native participants", async () => {
  assert.throws(() => composeOriginalHeadlessImageActionLifetime(undefined, async () => unavailable));
  let original!: HeadlessAutomationInvocation<unknown>, release!: () => void;
  const pending = new Promise<void>(resolve => {release = resolve;});
  const run = composeOriginalHeadlessImageActionLifetime(value => {original = value; return true;}, async () => {await pending; return unavailable;});
  const result = run(); assert.equal(await original.isSettled(), false);
  release(); assert.deepEqual(await result, unavailable); assert.equal(await original.isSettled(), true);
});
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

type MetadataCall = ReturnType<typeof composeOriginalHeadlessPlanMetadataLifetime>;
type StepCall = ReturnType<typeof composeOriginalHeadlessPlanStepLifetime>;
// Inert source markers test exact argument custody only. The real Root cases
// exercise actual contracts/authorization; these markers grant no permission.
const metadataArgs: Parameters<MetadataCall> = [Object.freeze({}) as never, Object.freeze({}) as never, async () => undefined];
const stepArgs: Parameters<StepCall> = [metadataArgs[0] as never, metadataArgs[1], metadataArgs[2]];
function capturePlanOriginal() {
  let original: HeadlessAutomationInvocation<unknown> | undefined;
  const options = {originalModelInvocationCapture: {retainOriginalInvocation(value: HeadlessAutomationInvocation<unknown>) {
    original = value; return true;
  }}};
  return {options, register: captureOriginalTrainingInvocationRegistration(options), get original() {assert.ok(original); return original;}};
}

test("original plan metadata retains its exact arguments/result and stays open until its Promise closes", async () => {
  const f = capturePlanOriginal(); let release!: (value: Awaited<ReturnType<MetadataCall>>) => void;
  const pending = new Promise<Awaited<ReturnType<MetadataCall>>>(done => {release = done;});
  let calls = 0;
  const source: MetadataCall = async (...args) => {calls++; args.forEach((arg, index) => assert.equal(arg, metadataArgs[index])); return pending;};
  const wrapped = composeOriginalHeadlessPlanMetadataLifetime(f.register, source);
  const result = wrapped(...metadataArgs); assert.equal(await f.original.isSettled(), false);
  const reply = Object.freeze({ok: false, code: "headless.forbidden"} as const);
  release(reply); assert.equal(await result, reply); assert.equal(await f.original.isSettled(), true);
  assert.deepEqual(await f.original.invoke(), unavailable); assert.equal(calls, 1);
});

test("original plan step preserves its exact outcome and publication hook", async () => {
  const f = capturePlanOriginal(); let release!: (value: Awaited<ReturnType<StepCall>>) => void;
  const pending = new Promise<Awaited<ReturnType<StepCall>>>(done => {release = done;});
  const publishIfCurrent = async (publish: () => boolean) => publish();
  const reply = Object.freeze({result: unavailable, publishIfCurrent});
  const wrapped = composeOriginalHeadlessPlanStepLifetime(f.register, async (...args) => {
    args.forEach((arg, index) => assert.equal(arg, stepArgs[index])); return pending;
  });
  const result = wrapped(...stepArgs); assert.equal(await f.original.isSettled(), false);
  release(reply); const observed = await result;
  assert.equal(observed, reply); assert.equal(observed.publishIfCurrent, publishIfCurrent);
  assert.equal(await f.original.isSettled(), true);
});

for (const [label, factory] of [
  ["System test read", composeOriginalHeadlessSystemTestReadLifetime],
  ["System test cancel", composeOriginalHeadlessSystemTestCancelLifetime],
  ["System build cancel", composeOriginalHeadlessSystemBuildCancelLifetime],
] as const) {
  test(label + " retains its own Promise, exact arguments and original publication hooks", async () => {
    const f = capturePlanOriginal(), args = [Object.freeze({}), Object.freeze({}), Object.freeze({})];
    const publishIfCurrent = async (publish: () => boolean) => publish();
    const publishCurrentTask = async (publish: (value: typeof unavailable) => boolean) => publish(unavailable);
    const reply = Object.freeze({result: unavailable, publishIfCurrent, publishCurrentTask});
    const pending = Promise.withResolvers<typeof reply>(); let calls = 0;
    const source = async (...actual: unknown[]) => {
      calls++; actual.forEach((arg, index) => assert.equal(arg, args[index])); return pending.promise;
    };
    assert.equal(factory(undefined, source), source, "Ordinary composition retains its exact source.");
    const wrapped = factory(f.register, source), result = Reflect.apply(wrapped, undefined, args);
    assert.equal(await f.original.isSettled(), false);
    pending.resolve(reply); const observed = await result;
    assert.equal(observed, reply); assert.equal(observed.publishIfCurrent, publishIfCurrent);
    assert.equal(observed.publishCurrentTask, publishCurrentTask);
    assert.equal(await f.original.isSettled(), true); assert.equal(calls, 1);
  });

  test(label + " refuses unsupported or changed registration before original source entry", async () => {
    for (const mode of ["false", "promise", "thenable", "throw", "reentry", "changed"] as const) {
      let calls = 0, hooks = 0;
      const options = {originalModelInvocationCapture: {retainOriginalInvocation(value: HeadlessAutomationInvocation<unknown>): boolean {
        if (mode === "throw") throw Error("Synthetic registration denial.");
        if (mode === "promise") return Promise.reject(Error("Synthetic registration denial.")) as never;
        if (mode === "thenable") return Object.defineProperty({}, "then", {get() {hooks++; assert.fail();}}) as never;
        if (mode === "reentry") {void value.invoke(); return true;}
        return false;
      }}};
      const register = captureOriginalTrainingInvocationRegistration(options);
      if (mode === "changed") options.originalModelInvocationCapture = {retainOriginalInvocation() {assert.fail("Replacement cannot run.");}};
      const wrapped = factory(register, async () => {calls++; return {result: unavailable};});
      assert.deepEqual(await Reflect.apply(wrapped, undefined, [{}, {}, {}]), {result: unavailable});
      assert.equal(calls, 0); assert.equal(hooks, 0);
    }
  });
}

test("ordinary plan sources stay exact and captured absence cannot become a later registration", () => {
  const options: {originalModelInvocationCapture?: {retainOriginalInvocation(): boolean}} = {};
  const absent = captureOriginalTrainingInvocationRegistration(options); assert.equal(absent, undefined);
  let late = 0;
  options.originalModelInvocationCapture = {retainOriginalInvocation() {late++; return true;}};
  const metadata: MetadataCall = async () => unavailable;
  const step: StepCall = async () => ({result: unavailable});
  assert.equal(composeOriginalHeadlessPlanMetadataLifetime(absent, metadata), metadata);
  assert.equal(composeOriginalHeadlessPlanStepLifetime(absent, step), step);
  assert.equal(late, 0);
});

test("plan lifetime shares native selection and refuses a changed selected registration before entry", async () => {
  let calls = 0;
  const options = {originalModelInvocationCapture: {retainOriginalInvocation() {assert.fail("Changed capture must not execute."); return true;}}};
  const original = captureOriginalTrainingInvocationRegistration(options);
  options.originalModelInvocationCapture = {retainOriginalInvocation() {assert.fail("Replacement must not execute."); return true;}};
  assert.deepEqual(await composeOriginalHeadlessPlanMetadataLifetime(original, async () => {calls++; return unavailable;})(...metadataArgs), unavailable);
  assert.deepEqual(await composeOriginalHeadlessPlanStepLifetime(original, async () => {calls++; return {result: unavailable};})(...stepArgs), {result: unavailable});
  assert.equal(calls, 0);
});

test("plan registration requires literal true and cannot enter through async witnesses or reentry", async () => {
  for (const mode of ["false", "promise", "thenable", "throw", "reentry"] as const) {
    let calls = 0, hooks = 0, original: HeadlessAutomationInvocation<unknown> | undefined;
    const register = ((value: HeadlessAutomationInvocation<unknown>) => {
      original = value;
      if (mode === "throw") throw Error("Synthetic registration refusal.");
      if (mode === "promise") return Promise.reject(Error("Synthetic registration refusal."));
      if (mode === "thenable") return Object.defineProperty({}, "then", {get() {hooks++; assert.fail();}});
      if (mode === "reentry") {void value.invoke(); return true;}
      return false;
    }) as NonNullable<ReturnType<typeof captureOriginalTrainingInvocationRegistration>>;
    const result = await composeOriginalHeadlessPlanStepLifetime(register, async () => {calls++; return {result: unavailable};})(...stepArgs);
    assert.deepEqual(result, {result: unavailable}); assert.equal(calls, 0); assert.equal(hooks, 0);
    if (mode === "reentry") {assert.ok(original); assert.equal(await original.isSettled(), false);}
  }
});

function publicationFixture(native: boolean, hold: boolean, systemRead = false) {
  let step!: StepCall, nativeDone = false, release!: () => void, entered!: () => void;
  const held = new Promise<void>(done => {release = done;}), publishing = new Promise<void>(done => {entered = done;});
  const broker = createHeadlessToolBroker({async forward() {
    if (native) assert.equal(originals.retainOriginalModel({isSettled: () => nativeDone}), true);
    const result = await step(...stepArgs); assert.ok(result.publishIfCurrent);
    // Probe outer lifetime, not business publication permission. The original
    // forwarding suite separately validates that hook's authority and delivery.
    await result.publishIfCurrent(() => true); return result.result;
  }});
  const originals = composeOriginalModelInvocationScope(broker);
  const register = captureOriginalTrainingInvocationRegistration({originalModelInvocationCapture: originals});
  const source = async () => ({result: {ok: false, code: "headless.forbidden"} as const,
    async publishIfCurrent(publish: () => boolean) {entered(); if (hold) await held; return publish();}});
  const wrapped = systemRead ? composeOriginalHeadlessSystemTestReadLifetime(register, source)
    : composeOriginalHeadlessPlanStepLifetime(register, source);
  step = (...args) => Reflect.apply(wrapped, undefined, args);
  const original = originals.tools.prepare({name: "aisb_host_describe", argumentsJson: "{}"},
    {signal: new AbortController().signal, isCurrent: () => true}); assert.ok(original);
  return {original, publishing, release, finishNative() {nativeDone = true;}};
}

test("closed plan foreground cannot retire a separately retained native participant", async () => {
  const f = publicationFixture(true, false);
  assert.equal((await f.original.invoke()).kind, "reply");
  assert.equal(await f.original.isSettled(), false);
  f.finishNative(); assert.equal(await f.original.isSettled(), true);
});

test("plan publication work keeps the original outer invocation open after foreground completion", async () => {
  const f = publicationFixture(false, true), pending = f.original.invoke();
  await f.publishing; assert.equal(await f.original.isSettled(), false);
  f.release(); assert.equal((await pending).kind, "reply");
  assert.equal(await f.original.isSettled(), true);
});

test("System report foreground cannot retire a separately retained original native owner", async () => {
  const f = publicationFixture(true, false, true);
  assert.equal((await f.original.invoke()).kind, "reply");
  assert.equal(await f.original.isSettled(), false);
  f.finishNative(); assert.equal(await f.original.isSettled(), true);
});

test("System report publication remains part of the original outer request", async () => {
  const f = publicationFixture(false, true, true), pending = f.original.invoke();
  await f.publishing; assert.equal(await f.original.isSettled(), false);
  f.release(); assert.equal((await pending).kind, "reply");
  assert.equal(await f.original.isSettled(), true);
});
