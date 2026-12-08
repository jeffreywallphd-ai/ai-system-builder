import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {mkdtemp, mkdir, rm} from "node:fs/promises";
import path from "node:path";
import {test} from "node:test";
import {createStructuredAutomationAdmissionStateAdapter as adapter} from "../createStructuredAutomationAdmissionStateAdapter";
import {createInMemoryStructuredDocumentStore, type StructuredDocumentStore} from "../../shared";
import {createSqliteStructuredDocumentStore, migrateLocalSqliteDatabase} from "../../sqlite/sqlite-database";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import type {HeadlessAutomationOwner, AutomationAdmissionStatePort, AutomationAdmissionStateReservation,
  AutomationAdmissionStateCall} from "../../../../application/ports/headless-automation";

const NS = "headless/automation-admission", KEY = "current";
function owner() {
  const host = randomUUID(); assert(isHeadlessHostIncarnationId(host));
  return {hostIncarnationId: host, organizationId: createOrganizationId("state-fixture"),
    workspaceId: createWorkspaceId("state-workspace"), principalId: "synthetic-operator",
    registeredClientId: "synthetic-client", automationId: randomUUID(), isCurrent: () => true};
}
function store(documents: StructuredDocumentStore, who: HeadlessAutomationOwner, current = () => true) {
  return adapter({documents, hostIncarnationId: who.hostIncarnationId, isHostCurrent: current});
}
async function reserve(port: AutomationAdmissionStatePort, who: HeadlessAutomationOwner): Promise<AutomationAdmissionStateReservation> {
  const result = await port.reserve(who); assert.equal(result.kind, "reserved"); assert("reservation" in result); return result.reservation;
}
async function issue(reservation: AutomationAdmissionStateReservation): Promise<AutomationAdmissionStateCall> {
  const result = await reservation.issue(); assert.equal(result.kind, "issued"); assert("call" in result); return result.call;
}

for (const backend of ["memory", "native SQLite"] as const) {
  function fixture() {
    if (backend === "memory") return {documents: createInMemoryStructuredDocumentStore(), close() {}};
    const database = new DatabaseSync(":memory:"); migrateLocalSqliteDatabase(database);
    return {documents: createSqliteStructuredDocumentStore(database), close() {database.close();}};
  }
  test(`${backend}: one owner, acknowledged issuance, original settlement and idle retirement`, async () => {
    const f = fixture(), who = owner(), port = store(f.documents, who);
    try {
      assert.deepEqual(await port.inspect(), {phase: "empty", revision: 0});
      const reservation = await reserve(port, who); assert(Object.isFrozen(reservation));
      assert.equal((await port.inspect()).phase, "reserved");
      assert.deepEqual(await store(f.documents, who).reserve(who), {kind: "busy"});
      const call = await issue(reservation); assert(Object.isFrozen(call));
      assert.equal((await port.inspect()).phase, "issued"); assert.equal(await reservation.retire(), "denied");
      assert.deepEqual(await reservation.issue(), {kind: "denied"});
      assert.equal(await call.confirmSettled(async () => true), "confirmed");
      assert.equal((await port.inspect()).phase, "reserved");
      assert.equal(await reservation.retire(), "retired"); assert.equal((await port.inspect()).phase, "idle");
      const next = await reserve(port, who); const fresh = await issue(next);
      assert.equal(await reservation.retire(), "denied");
      assert.equal(await call.markUnconfirmed(), "unconfirmed"); assert.equal((await port.inspect()).phase, "issued");
      assert.equal(await fresh.confirmSettled(async () => true), "confirmed"); assert.equal(await next.retire(), "retired");
    } finally {f.close();}
  });

  test(`${backend}: original completion still requires passive unchanged identity and host custody`, async () => {
    for (const mode of ["identity", "method", "getter", "host"] as const) {
      const f = fixture(), who = owner(); let hostCurrent = true, proofs = 0, getters = 0;
      const port = store(f.documents, who, () => hostCurrent);
      try {
        const reservation = await reserve(port, who), call = await issue(reservation);
        if (mode === "identity") who.principalId = "different-actor";
        if (mode === "method") who.isCurrent = () => true;
        if (mode === "getter") Object.defineProperty(who, "principalId", {get() {getters++; return "synthetic-operator";}});
        if (mode === "host") hostCurrent = false;
        assert.equal(await call.confirmSettled(async () => {proofs++; return true;}), "unconfirmed");
        assert.equal(proofs, 0); assert.equal(getters, 0);
        hostCurrent = true; assert.notEqual((await port.inspect()).phase, "idle");
      } finally {f.close();}
    }
  });

  test(`${backend}: concurrent original-store transactions never issue two reservations or calls`, async () => {
    const f = fixture(), who = owner(), first = store(f.documents, who), second = store(f.documents, who);
    try {
      const results = await Promise.all([first.reserve(who), second.reserve({...who, automationId: randomUUID()})]);
      assert.equal(results.filter(r => r.kind === "reserved").length, 1);
      assert.equal(results.filter(r => r.kind === "busy").length, 1);
      const accepted = results.find(r => r.kind === "reserved")!; assert("reservation" in accepted);
      const calls = await Promise.all([accepted.reservation.issue(), accepted.reservation.issue()]);
      assert.equal(calls.filter(r => r.kind === "issued").length, 1);
      assert.equal(calls.filter(r => r.kind === "denied").length, 1);
    } finally {f.close();}
  });

  test(`${backend}: unknown ownership survives new instances and only the original call can settle it`, async () => {
    const f = fixture(), who = owner(), port = store(f.documents, who);
    try {
      const reservation = await reserve(port, who), call = await issue(reservation); let proofs = 0;
      assert.equal(await call.confirmSettled(async () => {proofs++; return false;}), "unconfirmed");
      assert.equal((await port.inspect()).phase, "unconfirmed"); assert.equal(await reservation.retire(), "denied");
      const other = store(f.documents, who); assert.deepEqual(await other.reserve(who), {kind: "busy"});
      assert.deepEqual(Object.keys(await other.inspect()).sort(), ["phase", "revision"]);
      assert.equal(await call.confirmSettled(async () => {proofs++; return true;}), "confirmed");
      assert.equal(proofs, 2); assert.equal(await reservation.retire(), "retired");
    } finally {f.close();}
  });

  test(`${backend}: original completion after business revocation grants no new issuance`, async () => {
    const f = fixture(), base = owner(); let valid = true;
    const who = {...base, isCurrent: () => valid}, port = store(f.documents, who);
    try {
      const reservation = await reserve(port, who), call = await issue(reservation);
      assert.equal(await call.confirmSettled(async () => {throw Error("private proof detail");}), "unconfirmed");
      assert.equal((await port.inspect()).phase, "unconfirmed");
      assert.equal(await call.confirmSettled(async () => {valid = false; return true;}), "confirmed");
      assert.equal((await port.inspect()).phase, "reserved");
      assert.deepEqual(await reservation.issue(), {kind: "unconfirmed"});
      assert.equal((await port.inspect()).phase, "reserved", "Revoked business authority cannot issue another call");
      assert.equal(await reservation.retire(), "retired", "Known idle retirement grants no new business authority");
    } finally {f.close();}
  });
}

test("tenant stores, missing owned transactions, invalid identity and unavailable host refuse", async () => {
  const documents = createInMemoryStructuredDocumentStore(), who = owner();
  assert.throws(() => store(documents.forOrganization(who.organizationId), who));
  assert.throws(() => store({...documents, runInOwnedTransaction: undefined}, who));
  assert.deepEqual(await store(documents, who, () => false).reserve(who), {kind: "unavailable"});
  const foreign = owner(); assert.deepEqual(await store(documents, who).reserve(foreign), {kind: "unavailable"});
  assert.deepEqual(await store(documents, who).reserve({...who, principalId: "\ninvalid"}), {kind: "unavailable"});
  assert.deepEqual(await store(documents, who).inspect(), {phase: "empty", revision: 0});
});

test("unacknowledged reservation or issuance never returns a capability or admits a retry", async () => {
  for (const at of ["reserve", "issue"] as const) {
    const documents = createInMemoryStructuredDocumentStore(), who = owner(); let lose = at === "reserve";
    const wrapped: StructuredDocumentStore = {...documents, async runInOwnedTransaction(work, beforeCommit) {
      const result = await documents.runInOwnedTransaction!(work, beforeCommit);
      if (lose) {lose = false; throw Error("synthetic lost commit acknowledgement");} return result;
    }};
    const port = store(wrapped, who);
    if (at === "reserve") assert.deepEqual(await port.reserve(who), {kind: "unconfirmed"});
    else {
      const reservation = await reserve(port, who); lose = true;
      assert.deepEqual(await reservation.issue(), {kind: "unconfirmed"});
      assert.deepEqual(await reservation.issue(), {kind: "denied"}); assert.equal(await reservation.retire(), "denied");
    }
    assert.deepEqual(await store(documents, who).reserve(who), {kind: "busy"});
    assert.equal((await port.inspect()).phase, at === "reserve" ? "reserved" : "issued");
  }
});

test("precommit identity drift rolls back metadata and preserves unrelated records", async () => {
  const documents = createInMemoryStructuredDocumentStore(), who = owner();
  await documents.writeDocument("unrelated", "preserved", {value: "synthetic"});
  let change = true;
  const wrapped: StructuredDocumentStore = {...documents, async runInOwnedTransaction(work, beforeCommit) {
    return documents.runInOwnedTransaction!(work, () => {if (change) {who.principalId = "different-actor"; change = false;} beforeCommit();});
  }};
  const port = store(wrapped, who); assert.deepEqual(await port.reserve(who), {kind: "unconfirmed"});
  assert.deepEqual(await port.inspect(), {phase: "empty", revision: 0});
  assert.deepEqual((await documents.readDocument("unrelated", "preserved"))?.value, {value: "synthetic"});
});

test("lost completion or retirement acknowledgements cannot erase an unfinished call", async () => {
  const documents = createInMemoryStructuredDocumentStore(), who = owner(); let lose = false;
  const wrapped: StructuredDocumentStore = {...documents, async runInOwnedTransaction(work, beforeCommit) {
    const result = await documents.runInOwnedTransaction!(work, beforeCommit);
    if (lose) {lose = false; throw Error("synthetic lost acknowledgement");} return result;
  }};
  const port = store(wrapped, who), reservation = await reserve(port, who), call = await issue(reservation);
  lose = true; assert.equal(await call.confirmSettled(async () => true), "unconfirmed");
  assert.equal((await port.inspect()).phase, "reserved");
  lose = true; assert.equal(await reservation.retire(), "unconfirmed");
  assert.equal((await port.inspect()).phase, "idle", "Only already confirmed quiescent work could retire");
  assert.deepEqual(await reservation.issue(), {kind: "denied"});
  const next = await reserve(store(documents, who), who); await issue(next);
  assert.equal(await reservation.retire(), "denied"); assert.equal((await port.inspect()).phase, "issued");
});

test("original completion observation is outside a retried metadata transaction", async () => {
  const documents = createInMemoryStructuredDocumentStore(), who = owner(); let retry = false, observations = 0, callbacks = 0;
  const sentinel = new Error("synthetic confirmed metadata rollback");
  const wrapped: StructuredDocumentStore = {...documents, async runInOwnedTransaction(work, beforeCommit) {
    try {return await documents.runInOwnedTransaction!(async tx => {
      callbacks++; const result = await work(tx); if (retry) {retry = false; throw sentinel;} return result;
    }, beforeCommit);} catch (error) {
      if (error !== sentinel) throw error;
      return documents.runInOwnedTransaction!(async tx => {callbacks++; return work(tx);}, beforeCommit);
    }
  }};
  const port = store(wrapped, who), reservation = await reserve(port, who), call = await issue(reservation);
  const before = callbacks; retry = true;
  assert.equal(await call.confirmSettled(async () => {observations++; return true;}), "confirmed");
  assert.equal(observations, 1); assert.equal(callbacks - before, 2); assert.equal(await reservation.retire(), "retired");
});

test("malformed or foreign stored state refuses without repair or deletion", async () => {
  const who = owner();
  const malformed: unknown[] = [{version: 2, phase: "idle"}, {version: 1, phase: "idle", unexpected: true},
    {version: 1, phase: "issued", leaseId: randomUUID(), owner: {}, callId: randomUUID()},
    {version: 1, phase: "reserved", leaseId: randomUUID(), owner: {...who, isCurrent: false}}];
  for (const value of malformed) {
    const documents = createInMemoryStructuredDocumentStore(); await documents.writeDocument(NS, KEY, value);
    const before = await documents.readDocument(NS, KEY), port = store(documents, who);
    await assert.rejects(port.inspect(), {message: "Automation admission state is unavailable."});
    assert.deepEqual(await port.reserve(who), {kind: "unconfirmed"});
    assert.deepEqual(await documents.readDocument(NS, KEY), before);
  }
  const documents = createInMemoryStructuredDocumentStore();
  const bad: StructuredDocumentStore = {...documents, async readDocument() {
    return {namespace: "foreign", key: KEY, value: {version: 1, phase: "idle"} as never, revision: 1, updatedAt: new Date().toISOString()};
  }};
  await assert.rejects(store(bad, who).inspect(), {message: "Automation admission state is unavailable."});
});

test("native SQLite: durable occupied state survives database close and host restart", async () => {
  const parent = path.resolve(".local-codex/t"); await mkdir(parent, {recursive: true});
  const directory = await mkdtemp(path.join(parent, "automation-state-"));
  assert.equal(path.dirname(path.resolve(directory)), parent);
  const filename = path.join(directory, "state.sqlite"); let database: DatabaseSync | undefined;
  try {
    database = new DatabaseSync(filename); migrateLocalSqliteDatabase(database);
    const who = owner(), first = store(createSqliteStructuredDocumentStore(database), who);
    await issue(await reserve(first, who)); database.close(); database = undefined;
    database = new DatabaseSync(filename); migrateLocalSqliteDatabase(database);
    const restartedOwner = owner(), restarted = store(createSqliteStructuredDocumentStore(database), restartedOwner);
    assert.equal((await restarted.inspect()).phase, "issued");
    assert.deepEqual(await restarted.reserve(restartedOwner), {kind: "busy"});
  } finally {
    database?.close();
    assert.equal(path.dirname(path.resolve(directory)), parent);
    await rm(directory, {recursive: true, force: true});
  }
});

for (const stage of ["reserve", "issue", "confirm", "retire"] as const) {
  test(`post-helper ${stage}: committed state cannot publish stale positive authority`, async () => {
    const documents = createInMemoryStructuredDocumentStore(), original = owner();
    let actorCurrent = true, hostCurrent = true, transactions = 0, flipped = false;
    const who = {...original, isCurrent: () => actorCurrent};
    const target = {reserve: 1, issue: 2, confirm: 3, retire: 4}[stage];
    const wrapped: StructuredDocumentStore = {...documents, async runInOwnedTransaction(work, beforeCommit) {
      const at = ++transactions;
      const result = await documents.runInOwnedTransaction!(work, beforeCommit);
      if (at === target) queueMicrotask(() => queueMicrotask(() => {
        flipped = true; if (stage === "retire") hostCurrent = false; else actorCurrent = false;
      }));
      return result;
    }};
    const port = store(wrapped, who, () => hostCurrent);
    if (stage === "reserve") assert.deepEqual(await port.reserve(who), {kind: "unconfirmed"});
    else {
      const reservation = await reserve(port, who);
      if (stage === "issue") assert.deepEqual(await reservation.issue(), {kind: "unconfirmed"});
      else {
        const call = await issue(reservation);
        const completed = await call.confirmSettled(async () => true);
        if (stage === "confirm") {
          assert.equal(completed, "confirmed", "Original completion is independent of revoked business permission");
          assert.deepEqual(await reservation.issue(), {kind: "unconfirmed"});
        }
        else {assert.equal(completed, "confirmed"); assert.equal(await reservation.retire(), "unconfirmed");}
      }
    }
    assert.equal(flipped, true);
    const actual = await documents.readDocument<{phase: string}>(NS, KEY);
    assert.equal(actual?.revision, target, "The original transaction committed before public continuation drift");
    assert.equal(actual?.value.phase, {reserve: "reserved", issue: "issued", confirm: "reserved", retire: "idle"}[stage]);
  });
}
