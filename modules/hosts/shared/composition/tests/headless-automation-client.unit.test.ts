import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test} from "node:test";
import {composeHeadlessHostAutomation, type HeadlessHostAutomationOptions} from "../composeHeadlessHostAutomation";
import {hostAutomationFixture} from "./headless-host-automation.fixture";
import {composeDesktopHeadlessReads, type DesktopHeadlessReadHandler} from "../../../desktop/composition/composeDesktopHeadlessReads";
import {HEADLESS_READ_OPERATIONS} from "../../../../contracts/headless";
import {composeAssistantCredentialOwner} from "../composeAssistantCredentialOwner";
import {composeHeadlessAutomationClient} from "../composeHeadlessAutomationClient";
import type {DurableAutomationAdmissionPort, DurableAutomationLease} from "../../../../application/ports/headless-automation";
import {OrdinaryTrainingAutomation} from "../ordinaryTrainingAutomation";
import {captureOriginalHeadlessHostAssembly} from "../originalModelInvocationScope";
import {composeOriginalHeadlessReadLifetime} from "../composeOriginalHeadlessReadLifetime";

const control = () => ({signal: new AbortController().signal, isCurrent: () => true});
const request = {name: "aisb_host_describe", argumentsJson: "{}"};
const refused = {kind: "not-dispatched", code: "headless.unavailable"};
const busy = {kind: "not-dispatched", code: "headless.busy"};

test("only an acknowledged current busy admission gives the external client a safe busy result", async () => {
  for (const mode of ["busy", "unavailable", "unknown", "malformed", "withdrawn"] as const) {
    const f = fixture(); let current = true, acquisitions = 0;
    const owner = {...f.f.owner, isCurrent: () => current};
    const admission: DurableAutomationAdmissionPort = {async acquire() {
      acquisitions++;
      if (mode === "withdrawn") current = false;
      return (mode === "unavailable" ? {kind: "unavailable"} : mode === "unknown" ? {kind: "unconfirmed"} :
        mode === "malformed" ? {kind: "busy", unexpected: true} : {kind: "busy"}) as Awaited<ReturnType<DurableAutomationAdmissionPort["acquire"]>>;
    }};
    const client = composeHeadlessAutomationClient({owner, broker: f.assembly.broker, tools: f.assembly.tools, admission, isCurrent: () => true});
    const result = await client.call(request, control());
    assert.deepEqual(result, mode === "busy" ? {kind: "not-dispatched", code: "headless.busy"} :
      mode === "unknown" || mode === "malformed" ? {kind: "unconfirmed", code: "headless.unavailable"} : refused, mode);
    assert.equal(acquisitions, 1); assert.equal(f.state.calls, 0); assert.equal(f.state.credentials, 0);
  }
});

function taskControlFixture() {
  const f = hostAutomationFixture(), state = {starts: 0, controls: 0, done: false, current: true, beforeRead: async () => {}};
  const owner = {...f.owner, isCurrent: () => state.current};
  const input = {hostIncarnationId: owner.hostIncarnationId, workspaceId: owner.workspaceId,
    fingerprint: "a".repeat(64), approvalRevision: 2, step: 1}, taskId = randomUUID();
  let assembly!: ReturnType<typeof composeHeadlessHostAutomation>;
  const read = () => composeOriginalHeadlessReadLifetime({originalModelInvocationCapture: assembly.originals}, async () => {
    await state.beforeRead();
    return {ok: true as const, operation: "models.task" as const, value: {workspaceId: owner.workspaceId, taskId,
      plan: {fingerprint: input.fingerprint, step: input.step}, state: state.done ? "succeeded" as const : "running" as const,
      percent: state.done ? 100 : 25, registration: "requires-separate-approval" as const, runtimeReadiness: "not-checked" as const}};
  })();
  assembly = composeHeadlessHostAutomation({...f.options, catalog: {enablePlanReview: true, async forward(request) {
    if (request.operation === "plan.run-step") {
      state.starts++; assert.equal(assembly.originals.retainOriginalModel({isSettled: () => state.done}), true);
      return {ok: false as const, code: "headless.forbidden" as const};
    }
    state.controls++; return read();
  }}});
  const client = assembly.createExternalClient(owner); assert.ok(client);
  return {f, owner, state, assembly, client,
    start: {name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify(input)},
    query: {name: "aisb_model_workflow", argumentsJson: JSON.stringify({hostIncarnationId: input.hostIncarnationId,
      workspaceId: input.workspaceId, selection: {kind: "plan-step", fingerprint: input.fingerprint, step: input.step}})}};
}

test("the original external owner can inspect its running task without a new reservation or model call", async () => {
  const f = taskControlFixture();
  assert.equal((await f.client.call(f.start, control())).kind, "unconfirmed");
  const before = await f.assembly.inspect(), status = await f.client.call(f.query, control());
  assert.equal(status.kind, "reply"); if (status.kind !== "reply") assert.fail();
  const result = JSON.parse(status.resultJson); assert.equal(result.ok, true); assert.equal(result.value.state, "running");
  assert.deepEqual(await f.assembly.inspect(), before); assert.equal(f.state.starts, 1); assert.equal(f.state.controls, 1);
  f.client.stop(); assert.equal((await f.client.call(f.query, control())).kind, "reply", "Stopping starts does not erase current owned controls.");
  await f.client.call(f.start, control()); assert.equal(f.state.starts, 1); assert.equal(f.state.controls, 2);
  const other = f.assembly.createExternalClient({...f.owner, registeredClientId: randomUUID(), automationId: randomUUID()}); assert.ok(other);
  assert.deepEqual(await other.call(f.query, control()), busy); assert.equal(f.state.controls, 2);
  f.state.done = true; assert.equal(await f.client.observeOriginalSettlement(), true);
  assert.deepEqual(await f.client.call(f.start, control()), refused, "A retired uncertain protocol never reopens its old start path.");
  assert.equal(f.f.state.reads, 0);
});

test("original external task controls retain whole-call custody and suppress output after withdrawal", {timeout: 5000}, async () => {
  const f = taskControlFixture(); await f.client.call(f.start, control());
  let entered!: () => void, release!: () => void;
  const started = new Promise<void>(resolve => {entered = resolve;}), held = new Promise<void>(resolve => {release = resolve;});
  f.state.beforeRead = async () => {entered(); await held;};
  const pending = f.client.call(f.query, control()); await started;
  assert.deepEqual(await f.client.call(f.query, control()), refused); assert.equal(await f.client.observeOriginalSettlement(), false);
  assert.equal(f.state.controls, 1); f.state.current = false; release();
  assert.equal((await pending).kind, "unconfirmed");
  assert.deepEqual(await f.client.call(f.query, control()), refused); assert.equal(f.state.controls, 1);
  f.state.done = true; assert.equal(await f.client.observeOriginalSettlement(), true, "Physical retirement does not renew business permission.");
});

function fixture() {
  const f = hostAutomationFixture();
  const state = {calls: 0, native: false, settled: false, credentials: 0, noRead: false,
    beforeRead: async () => {}};
  let read: DesktopHeadlessReadHandler;
  const credentials = composeAssistantCredentialOwner({async getSecret() {state.credentials++; return "synthetic-openai-key";},
    async setSecret() {assert.fail();}, async clearSecret() {assert.fail();}, async hasSecret() {return true;}}, {currentScope: () => "desktop"});
  const options: HeadlessHostAutomationOptions = {...f.options, assistant: {...f.options.assistant, credentials,
    fetch: async () => {assert.fail("No provider call is allowed in these ownership fixtures.");}},
    catalog: {async forward(value) {
      state.calls++;
      if (state.native) assert.equal(assembly.originals.retainOriginalModel({isSettled: () => state.settled}), true);
      if (state.noRead) return {ok: false, code: "headless.forbidden"};
      await state.beforeRead();
      return read(value, async () => ({...f.owner, workspaceIds: [], operations: HEADLESS_READ_OPERATIONS}));
    }}};
  const assembly = composeHeadlessHostAutomation(options);
  read = composeDesktopHeadlessReads({originalModelInvocationCapture: assembly.originals, hostIncarnationId: f.owner.hostIncarnationId,
    identity: f.owner, workspaceRepository: {async readWorkspace() {assert.fail();}},
    authorization: {async authorizeWorkspaceOperation() {}}, getUseCases() {assert.fail();}, isOpen: () => true});
  return {f, state, assembly, create(owner = f.owner) {const client = assembly.createExternalClient(owner); assert.ok(client); return client;}};
}

test("private external owner constructs without source/provider effects and retires an actual original read", async () => {
  const f = fixture(), client = f.create();
  assert.equal(f.state.calls + f.state.credentials, 0);
  assert.ok(client.listTools()?.some(tool => tool.name === request.name));
  assert.equal((await client.call(request, control())).kind, "reply");
  assert.equal(f.state.calls, 1);
  assert.equal(await client.observeOriginalSettlement(), true);
  assert.equal((await f.assembly.inspect()).phase, "idle");
  assert.equal((await client.call(request, control())).kind, "reply");
  assert.equal(f.state.calls, 2);
});

test("the same host rejects a competing external owner until the original read closes", async () => {
  const f = fixture(), first = f.create(), second = f.create({...f.f.owner, automationId: randomUUID(), registeredClientId: randomUUID()});
  let release!: () => void, entered!: () => void;
  const wait = new Promise<void>(resolve => {release = resolve;}), start = new Promise<void>(resolve => {entered = resolve;});
  f.state.beforeRead = async () => {entered(); await wait;};
  const pending = first.call(request, control()); await start;
  assert.equal(await first.observeOriginalSettlement(), false);
  assert.deepEqual(await second.call(request, control()), busy);
  assert.equal(f.state.calls, 1);
  release(); assert.equal((await pending).kind, "reply");
  f.state.beforeRead = async () => {};
  assert.equal((await second.call(request, control())).kind, "reply");
  assert.equal(f.state.calls, 2);
});

test("native work retains the exact original lease after its early read reply and stop", async () => {
  const f = fixture(), client = f.create(); f.state.native = true;
  assert.equal((await client.call(request, control())).kind, "unconfirmed");
  client.stop();
  assert.deepEqual(await client.call(request, control()), refused);
  assert.equal(await client.observeOriginalSettlement(), false);
  assert.equal((await f.assembly.admission.acquire({...f.f.owner, automationId: randomUUID()})).kind, "busy");
  f.state.settled = true;
  assert.equal(await client.observeOriginalSettlement(), true);
  assert.equal((await f.assembly.inspect()).phase, "idle");
  assert.equal(f.state.calls, 1);
});

test("the actual in-app controller cannot start a provider while the external owner holds native work", async () => {
  const f = fixture(), external = f.create(); f.state.native = true;
  assert.equal((await external.call(request, control())).kind, "unconfirmed");
  const owner = {...f.f.owner, registeredClientId: randomUUID(), automationId: randomUUID()};
  const prepared = await f.assembly.controller.prepare({owner, selection: {provider: "openai", modelId: "fixture-model"},
    definition: {modelId: "fixture-model", instructions: "Use the public app tools.", tools: f.assembly.broker.listTools()!, maxOutputTokens: 64, timeoutMs: 1000},
    limits: {maximumProviderCalls: 4, maximumToolSteps: 3, maximumAllocatedOutputTokens: 256, maximumTurnDurationMs: 1000}}, control());
  assert.ok(prepared);
  assert.deepEqual(await prepared.session.submit("Describe the host.", control()), {kind: "not-dispatched", code: "assistant.busy"});
  assert.equal(f.state.calls, 1);
  f.state.settled = true; assert.equal(await external.observeOriginalSettlement(), true);
  prepared.session.close();
});

test("owner and caller replacement cannot borrow the original client's lineage", async () => {
  const f = fixture(), client = f.create();
  Object.defineProperty(f.f.owner, "principalId", {value: "replaced-person", writable: true, configurable: true, enumerable: true});
  assert.deepEqual(await client.call(request, control()), refused); assert.equal(f.state.calls, 0);
  const g = fixture(), original = g.create();
  let release!: () => void, entered!: () => void;
  const wait = new Promise<void>(resolve => {release = resolve;}), start = new Promise<void>(resolve => {entered = resolve;});
  g.state.beforeRead = async () => {entered(); await wait;};
  const active = control(), pending = original.call(request, active); await start;
  active.isCurrent = () => {assert.fail("Do not adopt a replacement callback.");};
  release(); assert.equal((await pending).kind, "unconfirmed");
  assert.equal(await original.observeOriginalSettlement(), true);
  assert.equal(g.state.calls, 1);
});

test("malformed and asynchronous caller controls do not reach original admission or source I/O", async () => {
  const f = fixture(), client = f.create(); let hooks = 0;
  const bad = Object.defineProperty({isCurrent: () => true}, "signal", {enumerable: true, get() {hooks++; throw Error();}});
  assert.deepEqual(await client.call(request, bad as never), refused);
  assert.deepEqual(await client.call(request, {signal: new AbortController().signal, isCurrent: (() => Promise.reject(Error())) as never}), refused);
  assert.deepEqual(await client.call(Object.defineProperty({}, "name", {get() {hooks++; throw Error();}}) as never, control()), refused);
  assert.equal(hooks, 0); assert.equal(f.state.calls, 0); assert.equal((await f.assembly.inspect()).phase, "empty");
});

test("owner predicate reentry is excluded through final original retirement and reply checks", async () => {
  const f = fixture();
  let client: ReturnType<typeof f.create>, calls = 0;
  const reentered: Promise<unknown>[] = [];
  Object.defineProperty(f.f.owner, "isCurrent", {value: () => {
    calls++;
    if (client) reentered.push(client.call(request, control()));
    return true;
  }, writable: true, configurable: true, enumerable: true});
  client = f.create();
  assert.equal((await client.call(request, control())).kind, "reply");
  assert.ok(calls > 0);
  for (const result of await Promise.all(reentered)) assert.deepEqual(result, refused);
  assert.equal(f.state.calls, 1);
});

test("unknown admission never adopts a saved status or retries the original acquisition", async () => {
  const f = fixture(); let acquires = 0;
  const client = composeHeadlessAutomationClient({owner: f.f.owner, broker: f.assembly.broker, tools: f.assembly.tools,
    admission: {async acquire() {acquires++; return {kind: "unconfirmed"};}}, isCurrent: () => true});
  assert.equal((await client.call(request, control())).kind, "unconfirmed");
  assert.equal(await client.observeOriginalSettlement(), false);
  assert.deepEqual(await client.call(request, control()), refused);
  assert.equal(acquires, 1); assert.equal(f.state.calls, 0);
});

test("unsupported original call promises cannot be laundered into an unused reservation", async () => {
  const f = fixture(); let hooks = 0, retirements = 0;
  const lease: DurableAutomationLease = {call() {
    return Object.defineProperty(Promise.resolve({kind: "not-dispatched" as const}), "then", {
      get() {hooks++; throw Error("Never read this hook.");},
    });
  }, async retire() {retirements++; return "retired";}};
  const client = composeHeadlessAutomationClient({owner: f.f.owner, broker: f.assembly.broker, tools: f.assembly.tools,
    admission: {async acquire() {return {kind: "admitted", lease};}}, isCurrent: () => true});
  assert.equal((await client.call(request, control())).kind, "unconfirmed");
  assert.equal(await client.observeOriginalSettlement(), false);
  assert.equal(hooks + retirements + f.state.calls, 0);
});

test("one original retirement attempt is preserved across asynchronous observer reentry", async () => {
  const f = fixture(); let retirements = 0, client: ReturnType<typeof composeHeadlessAutomationClient>;
  const lease: DurableAutomationLease = {async call() {return {kind: "unconfirmed"};}, async retire() {
    retirements++; await Promise.resolve();
    assert.equal(await client.observeOriginalSettlement(), false);
    return "retired";
  }};
  client = composeHeadlessAutomationClient({owner: f.f.owner, broker: f.assembly.broker, tools: f.assembly.tools,
    admission: {async acquire() {return {kind: "admitted", lease};}}, isCurrent: () => true});
  assert.equal((await client.call(request, control())).kind, "unconfirmed");
  assert.equal(await client.observeOriginalSettlement(), true);
  assert.equal(retirements, 1); assert.equal(await client.observeOriginalSettlement(), true);
});

test("passive malformed admission records never execute accessors or claim settlement", async () => {
  const f = fixture(); let hooks = 0;
  const result = Object.defineProperty({}, "kind", {enumerable: true, get() {hooks++; throw Error();}});
  const admission = {async acquire() {return result;}} as unknown as DurableAutomationAdmissionPort;
  const client = composeHeadlessAutomationClient({owner: f.f.owner, broker: f.assembly.broker, tools: f.assembly.tools,
    admission, isCurrent: () => true});
  assert.equal((await client.call(request, control())).kind, "unconfirmed");
  assert.equal(await client.observeOriginalSettlement(), false);
  assert.equal(hooks + f.state.calls, 0);
});

test("foreign hosts and invalid owners cannot construct an original client", async () => {
  const f = fixture(); let hooks = 0;
  assert.equal(f.assembly.createExternalClient({...f.f.owner, hostIncarnationId: randomUUID() as never}), undefined);
  assert.equal(f.assembly.createExternalClient(Object.defineProperty({}, "hostIncarnationId", {
    enumerable: true, get() {hooks++; throw Error();},
  }) as never), undefined);
  assert.equal(f.assembly.createExternalClient({...f.f.owner, principalId: ""}), undefined);
  assert.equal(hooks + f.state.calls, 0);
});

test("a selected-port change after admission retires only the acknowledged unused original lease", async () => {
  const f = fixture(); let release!: () => void, entered!: () => void;
  const wait = new Promise<void>(resolve => {release = resolve;}), start = new Promise<void>(resolve => {entered = resolve;});
  const options = {owner: f.f.owner, broker: f.assembly.broker, tools: f.assembly.tools,
    admission: {async acquire(owner: Parameters<DurableAutomationAdmissionPort["acquire"]>[0]) {
      const result = await f.assembly.admission.acquire(owner); entered(); await wait; return result;
    }}, isCurrent: () => true};
  const client = composeHeadlessAutomationClient(options), pending = client.call(request, control()); await start;
  options.tools = {prepare() {assert.fail("Never adopt the replacement source port.");}};
  release(); assert.deepEqual(await pending, refused);
  assert.equal(f.state.calls, 0); assert.equal(await client.observeOriginalSettlement(), true);
  assert.equal((await f.assembly.inspect()).phase, "idle");
});

test("lost original retirement acknowledgement cannot enable another source call", async () => {
  const f = fixture(); let calls = 0, retirements = 0;
  const lease: DurableAutomationLease = {async call() {calls++; return {kind: "not-dispatched"};},
    async retire() {retirements++; return "unconfirmed";}};
  const client = composeHeadlessAutomationClient({owner: f.f.owner, broker: f.assembly.broker, tools: f.assembly.tools,
    admission: {async acquire() {return {kind: "admitted", lease};}}, isCurrent: () => true});
  assert.equal((await client.call(request, control())).kind, "unconfirmed");
  assert.deepEqual(await client.call(request, control()), refused);
  assert.equal(calls, 1); assert.equal(retirements, 1); assert.equal(f.state.calls, 0);
});

test("fixed finite-adapter nonentry closes validation failures without trusting a public reply", async () => {
  const f = fixture(), client = f.create();
  assert.deepEqual(await client.call({...request, argumentsJson: '{"extra":true}'}, control()),
    {kind: "not-dispatched", code: "headless.invalid-request"});
  assert.equal(f.state.calls, 0); assert.equal((await f.assembly.inspect()).phase, "idle");
  assert.equal((await client.call(request, control())).kind, "reply");
  const g = fixture(), other = g.create(); g.state.noRead = true;
  assert.equal((await other.call(request, control())).kind, "unconfirmed");
  assert.equal(await other.observeOriginalSettlement(), false, "An entered source with no original witness stays unknown.");
  assert.equal(g.state.calls, 1);
});

test("explicit host and workspace routing cannot escape the trusted owner", async () => {
  const f = fixture(), client = f.create();
  for (const input of [{workspaceId: "another-workspace"}, {hostIncarnationId: randomUUID()}])
    assert.deepEqual(await client.call({...request, argumentsJson: JSON.stringify(input)}, control()), refused);
  assert.equal(f.state.calls, 0); assert.equal((await f.assembly.inspect()).phase, "empty");
});

test("nested finite validation cannot fence out an outer original native source", async () => {
  const f = hostAutomationFixture(); let settled = false;
  let assembly: ReturnType<typeof composeHeadlessHostAutomation>;
  const options: HeadlessHostAutomationOptions = {...f.options, catalog: {async forward() {
    assert.equal((await assembly.broker.call({...request, argumentsJson: '{"extra":true}'}, control())).kind, "not-dispatched");
    assert.equal(assembly.originals.retainOriginalModel({isSettled: () => settled}), true);
    return {ok: false, code: "headless.forbidden"};
  }}};
  assembly = composeHeadlessHostAutomation(options);
  const source = assembly.tools.prepare(request, control()); assert.ok(source);
  assert.equal((await source.invoke()).kind, "reply");
  assert.equal(await source.isSettled(), false);
  settled = true; assert.equal(await source.isSettled(), true);
});

test("caller predicates cannot substitute the copied tool request", async () => {
  const f = fixture(), client = f.create(), input = {...request};
  const active = {signal: new AbortController().signal, isCurrent() {input.argumentsJson = '{"extra":true}'; return true;}};
  assert.equal((await client.call(input, active)).kind, "reply");
  assert.equal(f.state.calls, 1);
});

test("caller predicate replacement or abort refuses before admission is entered", async () => {
  for (const mode of ["method", "abort"] as const) {
    const f = fixture(); let acquires = 0;
    const client = composeHeadlessAutomationClient({owner: f.f.owner, broker: f.assembly.broker, tools: f.assembly.tools,
      admission: {async acquire() {acquires++; return {kind: "unavailable"};}}, isCurrent: () => true});
    const controller = new AbortController();
    const active = {signal: controller.signal, isCurrent() {
      if (mode === "method") active.isCurrent = () => {assert.fail("Never call a replacement predicate.");};
      else controller.abort();
      return true;
    }};
    assert.deepEqual(await client.call(request, active), refused);
    assert.equal(acquires + f.state.calls, 0);
  }
});

test("liveness reentry before or during finite validation cannot hide an open nested source", async () => {
  for (const reenterAt of [2, 3]) {
    const f = hostAutomationFixture();
    let assembly: ReturnType<typeof composeHeadlessHostAutomation>;
    let checks = 0, forwards = 0, entered!: () => void, finish!: () => void;
    const sourceEntered = new Promise<void>(resolve => {entered = resolve;}),
      sourceOpen = new Promise<void>(resolve => {finish = resolve;});
    let nested: Promise<unknown> | undefined;
    f.options.catalog.forward = async () => {
      forwards++; entered(); await sourceOpen;
      return {ok: false as const, code: "headless.forbidden" as const};
    };
    assembly = composeHeadlessHostAutomation(f.options);
    const active = {signal: new AbortController().signal, isCurrent() {
      if (++checks === reenterAt) nested = assembly.broker.call(request, control());
      return true;
    }};
    const original = assembly.tools.prepare({...request, argumentsJson: '{"extra":true}'}, active);
    assert.ok(original);
    try {
      assert.equal((await original.invoke()).kind, "not-dispatched");
      await sourceEntered; assert.equal(forwards, 1);
      assert.equal(await original.isSettled(), false, `Callback ${reenterAt} entered an original source with no closure.`);
    } finally {finish(); await nested;}
    assert.equal(await original.isSettled(), false, "A public nested reply still supplies no original witness.");
  }
});

for (const stage of ["admission", "call", "retirement"] as const)
test(`fulfilled ${stage} data is rejected without executing its late then getter`, async () => {
  const f = fixture(); let hooks = 0, calls = 0, retirements = 0;
  function malformed(result: object) {
    const pending = Promise.resolve(result);
    Object.defineProperty(result, "then", {enumerable: true, get() {hooks++; return undefined;}});
    return pending;
  }
  const lease = Object.freeze({call() {
    calls++; return stage === "call" ? malformed({kind: "not-dispatched"}) : Promise.resolve(Object.freeze({kind: "not-dispatched"}));
  }, retire() {
    retirements++; return stage === "retirement" ? malformed({invalid: true}) : Promise.resolve("retired");
  }});
  const client = composeHeadlessAutomationClient({owner: f.f.owner, broker: f.assembly.broker, tools: f.assembly.tools,
    admission: {acquire() {return stage === "admission" ? malformed({kind: "busy"}) : Promise.resolve(Object.freeze({kind: "admitted", lease}));}} as never,
    isCurrent: () => true});
  assert.equal((await client.call(request, control())).kind, "unconfirmed");
  assert.deepEqual(await client.call(request, control()), refused);
  assert.equal(hooks + f.state.calls, 0);
  assert.equal(calls, stage === "admission" ? 0 : 1);
  assert.equal(retirements, stage === "retirement" ? 1 : 0);
  if (stage === "retirement") {
    assert.equal(await client.observeOriginalSettlement(), false);
    assert.equal(retirements, 1, "An invalid original retirement acknowledgement is not retried.");
  }
});

test("later chat retires the exact completed original without polling from the stopped chat", async () => {
  const f = fixture(), first = f.create(), second = f.create({...f.f.owner, automationId: randomUUID(), registeredClientId: randomUUID()});
  f.state.native = true;
  assert.equal((await first.call(request, control())).kind, "unconfirmed"); first.stop();
  assert.deepEqual(await second.call(request, control()), busy);
  assert.equal(f.state.calls, 1);
  f.state.settled = true;
  assert.equal((await second.call(request, control())).kind, "reply");
  assert.equal(f.state.calls, 2); assert.equal((await f.assembly.inspect()).phase, "idle");
  assert.equal(await first.observeOriginalSettlement(), true, "The original client retains its own cached retirement.");
});

test("closed chat handoff preserves the normal owner's complete outer delivery frame", async () => {
  const f = fixture(), normal = new OrdinaryTrainingAutomation(f.assembly.admission);
  const selected = captureOriginalHeadlessHostAssembly({headlessHostAutomation: {assembly: f.assembly, registeredClientId: "normal-root"}}, f.f.documents);
  assert.ok(selected); selected.bindOriginalOwners({observeOriginalSettlement: () => normal.observeOriginalSettlement(), isCurrent: () => true});
  const first = f.create(), second = f.create({...f.f.owner, automationId: randomUUID(), registeredClientId: randomUUID()});
  f.state.native = true;
  assert.equal((await first.call(request, control())).kind, "unconfirmed"); first.stop(); f.state.settled = true;
  let finish!: () => void, enter!: () => void, starts = 0;
  const wait = new Promise<void>(resolve => {finish = resolve;}), entered = new Promise<void>(resolve => {enter = resolve;});
  const running = normal.start({...f.f.owner, automationId: randomUUID(), registeredClientId: "normal-root"},
    {async invoke() {starts++; return {runId: "synthetic-run", status: "queued" as const};}, async isSettled() {return true;}},
    async outcome => {if (outcome.kind !== "started") assert.fail(); enter(); await wait; return outcome.acknowledgement;});
  try {
    await Promise.race([entered, running.then(() => assert.fail("Delivery should still be open."))]);
    assert.deepEqual(await second.call(request, control()), busy);
    assert.equal(starts, 1); assert.equal(f.state.calls, 1);
  } finally {finish(); await running;}
  assert.equal((await second.call(request, control())).kind, "reply");
  assert.equal(starts, 1); assert.equal(f.state.calls, 2);
});

test("the closed-client handoff remains fenced through its synchronous notification", async () => {
  const f = fixture(); let notifications = 0, retirements = 0, reentry: Promise<boolean> | undefined;
  const client = composeHeadlessAutomationClient({owner: f.f.owner, broker: f.assembly.broker, tools: f.assembly.tools,
    admission: {async acquire() {return {kind: "admitted", lease: {async call() {return {kind: "unconfirmed"};},
      async retire() {retirements++; return "unconfirmed";}}};}}, isCurrent: () => true,
    retainClosedOriginal(original) {
      notifications++; assert.equal(original, client); reentry = original.observeOriginalSettlement(); return true;
    }});
  assert.equal((await client.call(request, control())).kind, "unconfirmed");
  assert.equal(await reentry, false); assert.equal(notifications, 1); assert.equal(retirements, 0);
  assert.deepEqual(await client.call(request, control()), refused); assert.equal(notifications, 1);
});

test("a changed or asynchronous handoff cannot substitute a new retirement observer", async () => {
  for (const mode of ["changed", "async", "declined"] as const) {
    const f = fixture(); let substitutes = 0, retirements = 0;
    const options = {owner: f.f.owner, broker: f.assembly.broker, tools: f.assembly.tools, isCurrent: () => true,
      retainClosedOriginal: () => mode === "async" ? Promise.reject(new Error("Synthetic unsupported handoff.")) as never : false,
      admission: {async acquire() {return {kind: "admitted" as const, lease: {async call() {
        if (mode === "changed") options.retainClosedOriginal = () => {substitutes++; return true;};
        return {kind: "unconfirmed" as const};
      }, async retire() {retirements++; return "retired" as const;}}};}}};
    const client = composeHeadlessAutomationClient(options);
    assert.equal((await client.call(request, control())).kind, "unconfirmed");
    assert.equal(await client.observeOriginalSettlement(), false);
    assert.equal(substitutes + retirements + f.state.calls, 0);
  }
  const f = fixture(); let hooks = 0;
  assert.throws(() => composeHeadlessAutomationClient(Object.defineProperty({owner: f.f.owner, broker: f.assembly.broker,
    tools: f.assembly.tools, admission: f.assembly.admission, isCurrent: () => true}, "retainClosedOriginal", {
      enumerable: true, get() {hooks++; return () => true;},
    }) as never));
  assert.equal(hooks, 0);
});
