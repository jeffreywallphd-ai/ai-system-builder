import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {mkdtemp, mkdir, rm} from "node:fs/promises";
import path from "node:path";
import {DatabaseSync} from "node:sqlite";
import {test} from "node:test";
import {DurableAutomationAdmissionService} from "../durable-automation-admission.service";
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
}): AutomationAdmissionStatePort {
  return {...state, async reserve(owner) {
    const result = await state.reserve(owner); await hooks.reserve?.(result);
    if (result.kind !== "reserved") return result;
    const original = result.reservation;
    return {kind: "reserved", reservation: {async issue() {
      const issued = await original.issue(); await hooks.issue?.(issued);
      if (issued.kind !== "issued") return issued;
      return {kind: "issued", call: {markUnconfirmed: () => issued.call.markUnconfirmed(), async confirmSettled(observe) {
        const value = await issued.call.confirmSettled(observe); await hooks.confirm?.(value); return value;
      }}};
    }, async retire() {const value = await original.retire(); await hooks.retire?.(value); return value;}}};
  }};
}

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
    assert.equal(await lease.retire(), "unconfirmed", mode);
    assert.deepEqual(await lease.call({invoke: async () => {effects++; return "repeat";}, isSettled: async () => true}, signal()), {kind: "unconfirmed"});
    assert.equal(effects, 1); assert.notEqual((await f.state.inspect()).phase, "idle");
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
      const outcome = await accepted(result).call({invoke: async () => {effects++; return "private";}, isSettled: async () => true}, signal());
      assert.deepEqual(outcome, {kind: "unconfirmed"}); assert.equal(effects, 1);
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
