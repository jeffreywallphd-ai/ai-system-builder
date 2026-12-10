import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {mkdtemp, mkdir, rm} from "node:fs/promises";
import path from "node:path";
import {DatabaseSync} from "node:sqlite";
import {test} from "node:test";
import {DurableAutomationAdmissionService} from "../durable-automation-admission.service";
import {createHeadlessToolBroker} from "../../../../adapters/transport/headless-mcp/createHeadlessToolBroker";
import {composeOriginalModelInvocationScope} from "../../../../hosts/shared/composition/originalModelInvocationScope";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createStructuredAutomationAdmissionStateAdapter} from "../../../../adapters/persistence/headless-automation";
import {createSqliteStructuredDocumentStore, migrateLocalSqliteDatabase} from "../../../../adapters/persistence/sqlite/sqlite-database";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import type {HeadlessAutomationOwner, AutomationAdmissionStatePort, AutomationAdmissionStateReservation,
  AutomationAdmissionStateCall, DurableAutomationAdmissionResult} from "../../../ports/headless-automation";

const signal = () => new AbortController().signal;
function deferred<T>() {let resolve!: (value: T) => void; const promise = new Promise<T>(done => {resolve = done;}); return {promise, resolve};}
function accepted(result: DurableAutomationAdmissionResult) {
  assert.equal(result.kind, "admitted"); assert("lease" in result); assert(Object.isFrozen(result.lease)); return result.lease;
}
function fixture() {
  const host = randomUUID(); assert(isHeadlessHostIncarnationId(host)); let valid = true, ready = true;
  const owner: HeadlessAutomationOwner = {hostIncarnationId: host, organizationId: createOrganizationId("coordinator-fixture"),
    workspaceId: createWorkspaceId("coordinator-workspace"), principalId: "synthetic-operator",
    registeredClientId: "synthetic-client", automationId: randomUUID(), isCurrent: () => valid};
  const documents = createInMemoryStructuredDocumentStore();
  const state = createStructuredAutomationAdmissionStateAdapter({documents, hostIncarnationId: host, isHostCurrent: () => true});
  const compose = (source = state) => new DurableAutomationAdmissionService({state: source, hostIncarnationId: host, isAdmissionReady: () => ready});
  return {host, owner, documents, state, compose, invalidate() {valid = false;}, disable() {ready = false;}};
}
function intercept(state: AutomationAdmissionStatePort, hooks: {
  reserve?: (value: Awaited<ReturnType<AutomationAdmissionStatePort["reserve"]>>) => Promise<void>;
  issue?: (value: Awaited<ReturnType<AutomationAdmissionStateReservation["issue"]>>) => Promise<void>;
  confirm?: (value: Awaited<ReturnType<AutomationAdmissionStateCall["confirmSettled"]>>) => Promise<void>;
  retire?: (value: Awaited<ReturnType<AutomationAdmissionStateReservation["retire"]>>) => Promise<void>;
  mark?: () => Promise<void>;
}): AutomationAdmissionStatePort {
  return {...state, async reserve(owner) {
    const result = await state.reserve(owner); await hooks.reserve?.(result);
    if (result.kind !== "reserved") return result;
    const original = result.reservation;
    return {kind: "reserved", reservation: {async issue() {
      const issued = await original.issue(); await hooks.issue?.(issued);
      if (issued.kind !== "issued") return issued;
      return {kind: "issued", call: {async markUnconfirmed() {
        const value = await issued.call.markUnconfirmed(); await hooks.mark?.(); return value;
      }, async confirmSettled(observe) {
        const value = await issued.call.confirmSettled(observe); await hooks.confirm?.(value); return value;
      }}};
    }, async retire() {const value = await original.retire(); await hooks.retire?.(value); return value;}}};
  }};
}

for (const backend of ["memory", "sqlite"] as const) test(`${backend}: original task controls hold the existing reservation through their entire frame`, async () => {
  const f = fixture(), db = backend === "sqlite" ? new DatabaseSync(":memory:") : undefined;
  try {
    if (db) migrateLocalSqliteDatabase(db);
    const state = db ? createStructuredAutomationAdmissionStateAdapter({documents: createSqliteStructuredDocumentStore(db),
      hostIncarnationId: f.host, isHostCurrent: () => true}) : f.state;
    let issues = 0, starts = 0, controls = 0, done = false, controlCurrent = true;
    const service = f.compose(intercept(state, {issue: async () => {issues++;}}));
    const lease = accepted(await service.acquire(f.owner)), entered = deferred<void>(), finish = deferred<unknown>();
    const source = {async invoke() {starts++; return "accepted";}, async isSettled() {return done;},
      async controlTask(request: unknown, caller: {signal: AbortSignal; isCurrent(): boolean}) {
        controls++; assert.deepEqual(request, {operation: "status"}); assert.equal(caller.isCurrent(), true);
        entered.resolve(); return finish.promise;
      }};
    const caller = {signal: signal(), isCurrent: () => controlCurrent};
    assert.equal(typeof lease.controlTask, "function");
    assert.deepEqual(await lease.controlTask!({operation: "status"}, caller), {kind: "not-dispatched"});
    assert.deepEqual(await lease.call(source, signal()), {kind: "unconfirmed"});
    f.invalidate(); // Ended start authority cannot renew; the current task control has its own policy.
    const before = await state.inspect(), pending = lease.controlTask!({operation: "status"}, caller); await entered.promise;
    done = true;
    assert.deepEqual(await lease.controlTask!({}, caller), {kind: "busy"});
    assert.equal(await lease.retire(), "denied");
    assert.deepEqual(await service.acquire({...f.owner, isCurrent: () => true}), {kind: "busy"});
    assert.deepEqual(await lease.call(source, signal()), {kind: "unconfirmed"});
    assert.deepEqual(await state.inspect(), before); assert.equal(issues, 1);
    controlCurrent = false; finish.resolve({private: "not-for-revoked-caller"});
    assert.deepEqual(await pending, {kind: "unconfirmed"});
    assert.equal(await lease.retire(), "retired");
    assert.deepEqual(await lease.controlTask!({}, {...caller, isCurrent: () => true}), {kind: "not-dispatched"});
    assert.equal(starts, 1); assert.equal(controls, 1);
    assert.equal((await state.inspect()).phase, "idle");
  } finally {db?.close();}
});

test("original task controls refuse missing, changed or unacknowledged sources without invoking them", async () => {
  for (const mode of ["absent", "inherited", "getter", "proxy", "changed", "not-entered", "unknown-issue"] as const) {
    const f = fixture(); let effects = 0, hooks = 0;
    const service = f.compose(mode === "unknown-issue" ? intercept(f.state, {issue: async () => {throw Error("private");}}) : f.state);
    const lease = accepted(await service.acquire(f.owner));
    const source: {invoke(): Promise<string>; isSettled(): Promise<boolean>; controlTask?: (...args: any[]) => any} = {
      async invoke() {return "accepted";}, async isSettled() {return false;}};
    const method = async () => {effects++; return "controlled";};
    if (mode === "inherited") Object.setPrototypeOf(source, {controlTask: method});
    else if (mode === "getter") Object.defineProperty(source, "controlTask", {get() {hooks++; return method;}});
    else if (mode === "proxy") source.controlTask = new Proxy(method, {apply() {hooks++; return Promise.resolve("bad");}});
    else if (mode !== "absent") source.controlTask = method;
    if (mode !== "not-entered") await lease.call(source, signal());
    if (mode === "changed") source.controlTask = async () => {effects++; return "changed";};
    assert.deepEqual(await lease.controlTask!({}, {signal: signal(), isCurrent: () => true}), {kind: "not-dispatched"}, mode);
    assert.equal(effects, 0, mode); assert.equal(hooks, 0, mode);
  }
});

test("task control installs its fence before liveness callbacks and preserves original receiver and result", async () => {
  const f = fixture(), service = f.compose(), lease = accepted(await service.acquire(f.owner)); let controls = 0, done = false;
  const source = {async invoke() {return "accepted";}, async isSettled() {return done;},
    async controlTask(this: unknown, request: unknown, context: {isCurrent(): boolean}) {
      assert.equal(this, source); assert.equal(context.isCurrent(), true); controls++;
      assert.equal(await lease.retire(), "denied"); return request;
    }};
  await lease.call(source, signal());
  const nested: Promise<unknown>[] = []; let reentered = false;
  const caller = {signal: signal(), isCurrent() {
    if (!reentered) {reentered = true; nested.push(lease.controlTask!({}, caller), lease.retire());}
    return true;
  }};
  assert.deepEqual(await lease.controlTask!({safe: "status"}, caller), {kind: "settled", value: {safe: "status"}});
  assert.deepEqual(await Promise.all(nested), [{kind: "busy"}, "denied"]); assert.equal(controls, 1);
  done = true; assert.equal(await lease.retire(), "retired");
});

test("task controls validate original native returns without assimilating supplied then hooks", async () => {
  for (const mode of ["scalar", "thenable", "own-then", "reject", "mutated"] as const) {
    const f = fixture(), service = f.compose(), lease = accepted(await service.acquire(f.owner)); let done = false, hooks = 0;
    const source = {async invoke() {return "accepted";}, async isSettled() {return done;}, controlTask() {
      if (mode === "scalar") return true;
      if (mode === "thenable") return {then() {hooks++;}};
      if (mode === "reject") return Promise.reject(Error("private"));
      const pending = Promise.resolve({safe: true});
      if (mode === "own-then") Object.defineProperty(pending, "then", {get() {hooks++; return Promise.prototype.then;}});
      if (mode === "mutated") source.controlTask = () => Promise.resolve("replacement");
      return pending;
    }};
    await lease.call(source as never, signal());
    assert.deepEqual(await lease.controlTask!({}, {signal: signal(), isCurrent: () => true}), {kind: "unconfirmed"}, mode);
    done = true; assert.equal(await lease.retire(), "unconfirmed", mode); assert.equal(hooks, 0, mode);
  }
});

test("task controls refuse withdrawn, aborted and malformed current authority before original effects", async () => {
  for (const mode of ["withdrawn", "aborted", "async", "getter", "proxy", "signal", "extra"] as const) {
    const f = fixture(), lease = accepted(await f.compose().acquire(f.owner)); let effects = 0, hooks = 0;
    await lease.call({async invoke() {return "accepted";}, async isSettled() {return false;},
      async controlTask() {effects++; return true;}}, signal());
    const abort = new AbortController(); if (mode === "aborted") abort.abort();
    let caller: unknown = {signal: abort.signal, isCurrent: () => mode !== "withdrawn"};
    if (mode === "async") caller = {signal: signal(), isCurrent: async () => true};
    if (mode === "getter") caller = {signal: signal(), get isCurrent() {hooks++; return () => true;}};
    if (mode === "proxy") caller = new Proxy({}, {getOwnPropertyDescriptor() {hooks++; return undefined;}});
    if (mode === "signal") caller = {signal: {get aborted() {hooks++; return false;}}, isCurrent: () => true};
    if (mode === "extra") caller = {signal: signal(), isCurrent: () => true, other: true};
    assert.deepEqual(await lease.controlTask!({}, caller as never), {kind: "not-dispatched"}, mode);
    assert.equal(effects, 0, mode); assert.equal(hooks, 0, mode);
  }
});

test("retirement in flight refuses controls without crossing its original metadata write", async () => {
  const f = fixture(), entered = deferred<void>(), finish = deferred<void>(); let done = false, effects = 0;
  const lease = accepted(await f.compose(intercept(f.state, {retire: async () => {entered.resolve(); await finish.promise;}})).acquire(f.owner));
  await lease.call({async invoke() {return "accepted";}, async isSettled() {return done;},
    async controlTask() {effects++; return true;}}, signal());
  done = true; const retirement = lease.retire(); await entered.promise;
  assert.deepEqual(await lease.controlTask!({}, {signal: signal(), isCurrent: () => true}), {kind: "not-dispatched"});
  finish.resolve(); assert.equal(await retirement, "retired"); assert.equal(effects, 0);
});

test("original control payload stays boxed when its fulfilled value gains a then getter", async () => {
  const f = fixture(), lease = accepted(await f.compose().acquire(f.owner)); let hooks = 0, done = false;
  const data = {safe: true};
  await lease.call({async invoke() {return "accepted";}, async isSettled() {return done;}, controlTask() {
    const pending = Promise.resolve(data);
    Object.defineProperty(data, "then", {get() {hooks++; return () => {};}}); return pending;
  }}, signal());
  const result = await lease.controlTask!({}, {signal: signal(), isCurrent: () => true});
  assert.equal(result.kind, "settled"); assert("value" in result); assert.equal(result.value, data);
  assert.equal(hooks, 0); done = true; assert.equal(await lease.retire(), "retired");
});

for (const backend of ["memory", "sqlite"] as const) test(`${backend}: original finite-broker background completion can retire after role withdrawal`, async () => {
  const f = fixture(); let active = true, complete = false, starts = 0;
  const db = backend === "sqlite" ? new DatabaseSync(":memory:") : undefined;
  try {
    if (db) migrateLocalSqliteDatabase(db);
    const state = db ? createStructuredAutomationAdmissionStateAdapter({documents: createSqliteStructuredDocumentStore(db),
      hostIncarnationId: f.host, isHostCurrent: () => true}) : f.state;
    const owner = {...f.owner, isCurrent: () => active};
    const service = f.compose(state), lease = accepted(await service.acquire(owner));
    let scope!: ReturnType<typeof composeOriginalModelInvocationScope>;
    const broker = createHeadlessToolBroker({async forward() {
      assert.equal(scope.retainOriginalModel({isSettled: () => complete}), true); starts++;
      return {ok: false, code: "headless.forbidden"} as const;
    }});
    scope = composeOriginalModelInvocationScope(broker);
    const original = scope.tools.prepare({name: "aisb_host_describe", argumentsJson: "{}"},
      {signal: signal(), isCurrent: () => active}); assert.ok(original);
    assert.deepEqual(await lease.call(original, signal()), {kind: "unconfirmed"});
    assert.equal((await state.inspect()).phase, "unconfirmed"); active = false;
    assert.equal(await lease.retire(), "unconfirmed");
    assert.deepEqual(await f.compose(state).acquire({...f.owner, automationId: randomUUID(), isCurrent: () => true}), {kind: "busy"});
    complete = true; assert.equal(await lease.retire(), "retired");
    assert.equal((await state.inspect()).phase, "idle"); assert.equal(starts, 1);
    const next = accepted(await service.acquire({...f.owner, automationId: randomUUID(), isCurrent: () => true}));
    assert.equal(await lease.retire(), "denied");
    assert.deepEqual(await lease.call(original, signal()), {kind: "not-dispatched"});
    assert.equal((await state.inspect()).phase, "reserved"); assert.equal(await next.retire(), "retired");
  } finally {db?.close();}
});

test("original call frame and asynchronous completion observation stay exclusive through retirement", async () => {
  const f = fixture(), markEntered = deferred<void>(), markHeld = deferred<void>(); let complete = false, proofs = 0;
  const service = f.compose(intercept(f.state, {mark: async () => {markEntered.resolve(); await markHeld.promise;}}));
  const lease = accepted(await service.acquire(f.owner));
  const running = lease.call({async invoke() {}, async isSettled() {proofs++; return complete;}}, signal());
  await markEntered.promise; assert.equal(await lease.retire(), "unconfirmed"); assert.equal(proofs, 1);
  markHeld.resolve(); assert.deepEqual(await running, {kind: "unconfirmed"});
  complete = true; assert.equal(await lease.retire(), "retired"); assert.equal(proofs, 2);
});

test("retirement holds original proof without permitting a concurrent call or retirement", async () => {
  const f = fixture(), entered = deferred<void>(), held = deferred<void>(); let polling = false, effects = 0;
  const service = f.compose(), lease = accepted(await service.acquire(f.owner));
  await lease.call({async invoke() {effects++;}, async isSettled() {
    if (!polling) return false; entered.resolve(); await held.promise; return true;
  }}, signal());
  polling = true; const retiring = lease.retire(); await entered.promise;
  assert.deepEqual(await lease.call({async invoke() {effects++;}, async isSettled() {return true;}}, signal()), {kind: "busy"});
  assert.equal(await lease.retire(), "denied"); assert.deepEqual(await service.acquire(f.owner), {kind: "busy"});
  held.resolve(); assert.equal(await retiring, "retired"); assert.equal(effects, 1);
});

test("lost original background confirmation acknowledgement cannot be retried or adopted", async () => {
  const f = fixture(); let complete = false, confirmations = 0;
  const service = f.compose(intercept(f.state, {confirm: async () => {confirmations++; throw Error("private lost acknowledgement");}}));
  const lease = accepted(await service.acquire(f.owner));
  await lease.call({async invoke() {}, async isSettled() {return complete;}}, signal());
  complete = true; assert.equal(await lease.retire(), "unconfirmed");
  assert.equal(await lease.retire(), "unconfirmed"); assert.equal(confirmations, 1);
  assert.equal((await f.state.inspect()).phase, "reserved");
  assert.deepEqual(await f.compose().acquire(f.owner), {kind: "busy"});
});

test("durable retirement preserves raw original completion rejection without thenable assimilation", async () => {
  for (const mode of ["scalar", "thenable", "own-then", "constructor", "string", "reject", "subclass"] as const) {
    const f = fixture(), service = f.compose(), lease = accepted(await service.acquire(f.owner));
    let polling = false, hooks = 0, effects = 0;
    const observe = () => {
      if (!polling) return Promise.resolve(false);
      if (mode === "scalar") return true;
      if (mode === "thenable") return {then(resolve: (value: boolean) => void) {hooks++; resolve(true);}};
      if (mode === "string") return Promise.resolve("true");
      if (mode === "reject") return Promise.reject(Error("private-proof-detail"));
      if (mode === "subclass") {class OtherPromise extends Promise<boolean> {}; return OtherPromise.resolve(true);}
      const value = Promise.resolve(true);
      if (mode === "own-then") Object.defineProperty(value, "then", {get() {hooks++; return Promise.prototype.then;}});
      else Object.defineProperty(value, "constructor", {get() {hooks++; return Promise;}});
      return value;
    };
    assert.deepEqual(await lease.call({async invoke() {effects++; return "private-result";},
      isSettled: observe as unknown as () => Promise<boolean>}, signal()), {kind: "unconfirmed"});
    polling = true;
    assert.equal(await lease.retire(), "unconfirmed", mode); assert.equal(hooks, 0, mode);
    assert.equal(effects, 1); assert.notEqual((await f.state.inspect()).phase, "idle");
    assert.deepEqual(await service.acquire(f.owner), {kind: "busy"});
    assert.deepEqual(await f.compose().acquire(f.owner), {kind: "busy"});
  }
});

test("saved issuance precedes the original effect and independent settlement precedes release", async () => {
  const f = fixture(), service = f.compose(), lease = accepted(await service.acquire(f.owner)); const events: string[] = [];
  assert.equal((await f.state.inspect()).phase, "reserved");
  const invocation = {async invoke() {events.push("invoke"); assert.equal((await f.state.inspect()).phase, "issued"); return "synthetic-result";},
    async isSettled() {events.push("original-settlement"); assert.equal((await f.state.inspect()).phase, "issued"); return true;}};
  assert.deepEqual(await lease.call(invocation, signal()), {kind: "settled", value: "synthetic-result"});
  assert.deepEqual(events, ["invoke", "original-settlement"]); assert.equal((await f.state.inspect()).phase, "reserved");
  assert.deepEqual(await lease.call(invocation, signal()), {kind: "settled", value: "synthetic-result"});
  assert.equal(await lease.retire(), "retired"); assert.equal((await f.state.inspect()).phase, "idle");
  const next = accepted(await service.acquire({...f.owner, automationId: randomUUID()}));
  assert.equal(await lease.retire(), "denied"); assert.deepEqual(await lease.call(invocation, signal()), {kind: "not-dispatched"});
  assert.equal(await next.retire(), "retired");
});

test("one owner and one invocation remain exclusive through each asynchronous stage", async () => {
  for (const stage of ["reserve", "issue", "invoke", "proof", "confirm", "retire"] as const) {
    const f = fixture(), entered = deferred<void>(), held = deferred<void>(); let effects = 0, proves = 0;
    const pause = async () => {entered.resolve(); await held.promise;};
    const service = f.compose(intercept(f.state, {[stage]: pause})), acquisition = service.acquire(f.owner);
    if (stage === "reserve") {
      await entered.promise; assert.deepEqual(await service.acquire(f.owner), {kind: "busy"}); held.resolve();
      assert.equal(await accepted(await acquisition).retire(), "retired"); continue;
    }
    const lease = accepted(await acquisition);
    const invocation = {async invoke() {effects++; if (stage === "invoke") await pause(); return "accepted";},
      async isSettled() {proves++; if (stage === "proof") await pause(); return true;}};
    const pending = stage === "retire" ? lease.retire() : lease.call(invocation, signal());
    await entered.promise;
    assert.deepEqual(await service.acquire({...f.owner, automationId: randomUUID()}), {kind: "busy"}, stage);
    assert.deepEqual(await lease.call(invocation, signal()), {kind: "busy"}, stage);
    assert.equal(await lease.retire(), "denied", stage);
    if (stage !== "retire") assert.deepEqual(await f.compose().acquire(f.owner), {kind: "busy"}, stage);
    else assert.equal(await accepted(await f.compose().acquire(f.owner)).retire(), "retired",
      "A committed idle retirement has no active invocation, even before its delayed acknowledgement");
    held.resolve();
    if (stage === "retire") {assert.equal(await pending, "retired"); assert.equal(effects, 0);}
    else {assert.deepEqual(await pending, {kind: "settled", value: "accepted"}); assert.equal(effects, 1); assert.equal(proves, 1); assert.equal(await lease.retire(), "retired");}
  }
});

test("readiness and malformed, wrong-host or stale owner refuse without writing state", async () => {
  const f = fixture(), service = f.compose(); let effects = 0;
  for (const owner of [{...f.owner, hostIncarnationId: randomUUID() as typeof f.host}, {...f.owner, principalId: "\nbad"},
    {...f.owner, isCurrent: () => false}, {...f.owner, isCurrent: undefined} as unknown as HeadlessAutomationOwner]) {
    assert.deepEqual(await service.acquire(owner), {kind: "unavailable"});
  }
  f.disable(); assert.deepEqual(await service.acquire(f.owner), {kind: "unavailable"});
  assert.deepEqual(await f.state.inspect(), {phase: "empty", revision: 0}); assert.equal(effects, 0);
});

test("cancellation while issuance commits proves no dispatch without calling a runtime observer", async () => {
  const f = fixture(), abort = new AbortController(); let effects = 0, proofs = 0;
  const service = f.compose(intercept(f.state, {issue: async () => {abort.abort();}}));
  const lease = accepted(await service.acquire(f.owner));
  assert.deepEqual(await lease.call({invoke: async () => {effects++; return "private";}, isSettled: async () => {proofs++; return true;}}, abort.signal), {kind: "not-dispatched"});
  assert.equal(effects, 0); assert.equal(proofs, 0); assert.equal((await f.state.inspect()).phase, "reserved");
  assert.equal(await lease.retire(), "retired");
});

test("false proof, throwing invocation/proof, post-dispatch cancellation or scope drift retain custody", async () => {
  for (const mode of ["false", "invoke-throw", "proof-throw", "abort", "actor", "identity", "readiness"] as const) {
    const f = fixture(), service = f.compose(), lease = accepted(await service.acquire(f.owner)), abort = new AbortController();
    let effects = 0;
    const outcome = await lease.call({invoke: async () => {
      effects++; if (mode === "invoke-throw") throw Error("private-source-detail");
      if (mode === "abort") abort.abort(); if (mode === "actor") f.invalidate();
      if (mode === "identity") (f.owner as {principalId: string}).principalId = "another-operator";
      if (mode === "readiness") f.disable(); return "private-output";
    }, isSettled: async () => {if (mode === "proof-throw") throw Error("private-source-detail"); return mode !== "false";}}, abort.signal);
    assert.deepEqual(outcome, {kind: "unconfirmed"}, mode); assert(Object.isFrozen(outcome)); assert.equal(effects, 1);
    const retired = ["invoke-throw", "abort", "actor", "identity"].includes(mode);
    assert.equal(await lease.retire(), retired ? "retired" : "unconfirmed", mode);
    assert.deepEqual(await lease.call({invoke: async () => {effects++; return "repeat";}, isSettled: async () => true}, signal()), {kind: retired ? "not-dispatched" : "unconfirmed"});
    assert.equal(effects, 1); assert.equal((await f.state.inspect()).phase === "idle", retired);
    assert(!JSON.stringify(outcome).includes("private"));
  }
});

test("lost acknowledgement at each state boundary cannot cause repeat effects or unknown-owner adoption", async () => {
  for (const stage of ["reserve", "issue", "confirm", "retire"] as const) {
    const f = fixture(); let effects = 0;
    const service = f.compose(intercept(f.state, {[stage]: async () => {throw Error("private lost acknowledgement");}}));
    const result = await service.acquire(f.owner);
    if (stage === "reserve") {assert.deepEqual(result, {kind: "unconfirmed"});}
    else {
      const lease = accepted(result);
      if (stage === "retire") assert.equal(await lease.retire(), "unconfirmed");
      else assert.deepEqual(await lease.call({invoke: async () => {effects++; return "private";}, isSettled: async () => true}, signal()), {kind: "unconfirmed"});
      assert.equal(await lease.retire(), "unconfirmed");
    }
    assert.equal(effects, stage === "confirm" ? 1 : 0, stage);
    assert.deepEqual(await service.acquire(f.owner), {kind: "busy"});
    if (stage !== "retire") assert.deepEqual(await f.compose().acquire(f.owner), {kind: "busy"});
    // A committed idle retirement may be acknowledged late: no effect was ever active.
    else assert.equal(await accepted(await f.compose().acquire(f.owner)).retire(), "retired");
  }
});

test("actor loss across reservation and confirmation continuations withholds capabilities and values", async () => {
  for (const stage of ["reserve", "confirm"] as const) {
    const f = fixture(); let effects = 0;
    const service = f.compose(intercept(f.state, {[stage]: async () => {f.invalidate();}}));
    const result = await service.acquire(f.owner);
    if (stage === "reserve") {assert.deepEqual(result, {kind: "unavailable"}); assert.equal((await f.state.inspect()).phase, "idle");}
    else {
      const lease = accepted(result);
      const outcome = await lease.call({invoke: async () => {effects++; return "private";}, isSettled: async () => true}, signal());
      assert.deepEqual(outcome, {kind: "unconfirmed"}); assert.equal(effects, 1);
      assert.equal(await lease.retire(), "retired", "Acknowledged original idle proof can retire without redelivering the revoked result");
      assert.deepEqual(await lease.call({invoke: async () => {effects++;}, isSettled: async () => true}, signal()), {kind: "not-dispatched"});
      assert.equal(effects, 1);
    }
  }
});

test("captured invocation and state methods cannot be replaced during waits", async () => {
  const f = fixture(), held = deferred<void>(), entered = deferred<void>(); let replacement = 0, proofs = 0;
  const source = intercept(f.state, {issue: async () => {entered.resolve(); await held.promise;}});
  const service = f.compose(source); source.reserve = async () => {replacement++; return {kind: "unavailable"};};
  const lease = accepted(await service.acquire(f.owner));
  const invocation = {invoke: async () => "original", isSettled: async () => {proofs++; return true;}};
  const pending = lease.call(invocation, signal()); await entered.promise;
  invocation.invoke = async () => {replacement++; return "replacement";};
  invocation.isSettled = async () => {replacement++; return false;}; held.resolve();
  assert.deepEqual(await pending, {kind: "settled", value: "original"}); assert.equal(replacement, 0); assert.equal(proofs, 1);
  assert.equal(await lease.retire(), "retired");
});

test("reentrant currentness cannot dispatch twice or retire an issuance in progress", async () => {
  const f = fixture(); let enabled = false, effects = 0;
  let nested: Promise<unknown> | undefined, lease: ReturnType<typeof accepted>;
  const owner = {...f.owner, isCurrent: () => {
    if (enabled && !nested) {enabled = false; nested = lease.call({invoke: async () => {effects++; return "nested";}, isSettled: async () => true}, signal());}
    return true;
  }};
  lease = accepted(await f.compose().acquire(owner)); enabled = true;
  assert.deepEqual(await lease.call({invoke: async () => {effects++; return "outer";}, isSettled: async () => true}, signal()), {kind: "busy"});
  assert.deepEqual(await nested, {kind: "settled", value: "nested"}); assert.equal(effects, 1); assert.equal(await lease.retire(), "retired");
});

test("known idle retirement after business revocation grants no new effect", async () => {
  const f = fixture(), lease = accepted(await f.compose().acquire(f.owner)); f.invalidate();
  assert.equal(await lease.retire(), "retired"); assert.equal((await f.state.inspect()).phase, "idle");
  assert.deepEqual(await lease.call({invoke: async () => "forbidden", isSettled: async () => true}, signal()), {kind: "not-dispatched"});
});

test("late readiness loss withholds retirement acknowledgement without undoing committed idle state", async () => {
  const f = fixture(), service = f.compose(intercept(f.state, {retire: async () => {f.disable();}}));
  const lease = accepted(await service.acquire(f.owner));
  assert.equal(await lease.retire(), "unconfirmed"); assert.equal((await f.state.inspect()).phase, "idle");
  assert.deepEqual(await lease.call({invoke: async () => "private", isSettled: async () => true}, signal()), {kind: "unconfirmed"});
});

test("native SQLite reopen preserves interrupted custody and never reconstructs a live lease", async () => {
  const f = fixture(), parent = path.resolve(".local-codex/t"); await mkdir(parent, {recursive: true});
  const directory = await mkdtemp(path.join(parent, "automation-coordinator-"));
  assert(path.dirname(directory) === parent); const file = path.join(directory, "state.sqlite");
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(file); migrateLocalSqliteDatabase(db);
    const state = createStructuredAutomationAdmissionStateAdapter({documents: createSqliteStructuredDocumentStore(db), hostIncarnationId: f.host, isHostCurrent: () => true});
    const lease = accepted(await f.compose(state).acquire(f.owner));
    assert.deepEqual(await lease.call({invoke: async () => "accepted", isSettled: async () => false}, signal()), {kind: "unconfirmed"});
    db.close(); db = new DatabaseSync(file);
    const reopened = createStructuredAutomationAdmissionStateAdapter({documents: createSqliteStructuredDocumentStore(db), hostIncarnationId: f.host, isHostCurrent: () => true});
    assert.equal((await reopened.inspect()).phase, "unconfirmed"); assert.deepEqual(await f.compose(reopened).acquire(f.owner), {kind: "busy"});
  } finally {db?.close(); await rm(directory, {recursive: true, force: true});}
});
