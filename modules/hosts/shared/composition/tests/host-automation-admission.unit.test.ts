import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {test as nodeTest, type TestContext} from "node:test";
import {composeHostAutomationAdmission, type HostAutomationAdmissionOptions} from "../composeHostAutomationAdmission";
import {OrdinaryTrainingAutomation} from "../ordinaryTrainingAutomation";
import type {HeadlessAutomationOwner, DurableAutomationLease} from "../../../../application/ports/headless-automation";
import {createInMemoryStructuredDocumentStore, type StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createSqliteStructuredDocumentStore, migrateLocalSqliteDatabase} from "../../../../adapters/persistence/sqlite/sqlite-database";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";

const test = (name: string, run: (t: TestContext) => void | Promise<void>) => nodeTest(name, {timeout: 5000}, run);

function fixture(backend: "memory" | "sqlite" = "memory") {
  const database = backend === "sqlite" ? new DatabaseSync(":memory:") : undefined;
  if (database) migrateLocalSqliteDatabase(database);
  const original = database ? createSqliteStructuredDocumentStore(database) : createInMemoryStructuredDocumentStore();
  const stats = {reads: 0, transactions: 0, calls: 0};
  let beforeTransaction: (() => Promise<void>) | undefined, loseAcknowledgement = false;
  const documents: StructuredDocumentStore = {...original,
    readDocument<T>(namespace: string, key: string) {stats.reads++; return original.readDocument<T>(namespace, key);},
    async runInOwnedTransaction<T>(work: (view: StructuredDocumentStore) => Promise<T>, beforeCommit: () => void) {
      stats.transactions++; await beforeTransaction?.();
      const result = await original.runInOwnedTransaction!(work, beforeCommit);
      if (loseAcknowledgement) throw new Error("Synthetic lost transaction acknowledgement.");
      return result;
    },
  };
  const host = randomUUID(); assert(isHeadlessHostIncarnationId(host));
  let alive = true, ready = true, ownerCurrent = true, done = false;
  const options: HostAutomationAdmissionOptions = {documents, hostIncarnationId: host,
    isHostCurrent() {assert.equal(this, options); return alive;},
    isAdmissionReady() {assert.equal(this, options); return ready;},
  };
  const assembly = composeHostAutomationAdmission(options);
  const owner = (client = "synthetic-external"): HeadlessAutomationOwner => ({hostIncarnationId: host,
    organizationId: createOrganizationId("host-admission"), workspaceId: createWorkspaceId("host-admission"),
    principalId: "synthetic.operator", registeredClientId: client, automationId: randomUUID(), isCurrent() {return ownerCurrent;}});
  const invocation = {async invoke() {stats.calls++; return Object.freeze({runId: "synthetic-run", status: "queued"} as const);},
    async isSettled() {return done;}};
  return {assembly, options, documents, original, stats, owner, invocation,
    setReady(value: boolean) {ready = value;}, stopHost() {alive = false;}, revoke() {ownerCurrent = false;}, finish() {done = true;},
    hold(value: typeof beforeTransaction) {beforeTransaction = value;},
    loseNextAcknowledgements(value: boolean) {loseAcknowledgement = value;}, close() {database?.close();}};
}
function deferred() {let release!: () => void; const promise = new Promise<void>(resolve => {release = resolve;}); return {promise, release};}
async function lease(f: ReturnType<typeof fixture>, client?: string): Promise<DurableAutomationLease> {
  const result = await f.assembly.admission.acquire(f.owner(client)); assert.equal(result.kind, "admitted");
  assert(result.kind === "admitted"); return result.lease;
}

test("host construction and stopping admission perform no metadata IO or runtime work", () => {
  const f = fixture();
  try {assert(Object.isFrozen(f.assembly)); assert(Object.isFrozen(f.assembly.admission));
    f.assembly.stopAdmission(); f.assembly.stopAdmission(); assert.deepEqual(f.stats, {reads: 0, transactions: 0, calls: 0});
  } finally {f.close();}
});

for (const backend of ["memory", "sqlite"] as const) {
  test(`${backend}: normal model work and both chat clients share one original reservation`, async () => {
    const f = fixture(backend), normal = new OrdinaryTrainingAutomation(f.assembly.admission);
    try {
      assert.deepEqual(await normal.start(f.owner("synthetic-normal"), f.invocation, async result => {
        assert.equal(result.kind, "started"); assert(result.kind === "started"); return result.acknowledgement;
      }), {runId: "synthetic-run", status: "queued"});
      for (const client of ["synthetic-external", "synthetic-in-app"]) assert.deepEqual(await f.assembly.admission.acquire(f.owner(client)), {kind: "busy"});
      assert.equal(f.stats.calls, 1); assert.equal(await normal.observeOriginalSettlement(), false);
      f.finish(); assert.equal(await normal.observeOriginalSettlement(), true); assert.equal((await f.assembly.inspect()).phase, "idle");
      const next = await lease(f, "synthetic-in-app"); assert.equal(await next.retire(), "retired");
    } finally {f.close();}
  });

  for (const stop of ["readiness", "admission", "business"] as const) test(`${backend}: ${stop} withdrawal denies new calls but preserves original physical retirement`, async () => {
    const f = fixture(backend);
    try {
      const original = await lease(f); assert.deepEqual(await original.call(f.invocation, new AbortController().signal), {kind: "unconfirmed"});
      if (stop === "readiness") f.setReady(false); else if (stop === "admission") f.assembly.stopAdmission(); else f.revoke();
      assert.deepEqual(await f.assembly.admission.acquire(f.owner("synthetic-other")), {kind: "unavailable"});
      assert.equal(await original.retire(), "unconfirmed"); assert.equal(f.stats.calls, 1);
      assert.equal((await f.assembly.inspect()).phase, "unconfirmed");
      f.finish(); assert.equal(await original.retire(), "retired"); assert.equal((await f.assembly.inspect()).phase, "idle");
      assert.deepEqual(await original.call(f.invocation, new AbortController().signal), {kind: "not-dispatched"});
      assert.equal(f.stats.calls, 1);
    } finally {f.close();}
  });

  test(`${backend}: a closed new-work fence cannot issue through a previously reserved lease`, async () => {
    const f = fixture(backend);
    try {
      const original = await lease(f); f.assembly.stopAdmission();
      const transactions = f.stats.transactions;
      assert.deepEqual(await original.call(f.invocation, new AbortController().signal), {kind: "not-dispatched"});
      assert.equal(f.stats.transactions, transactions); assert.equal(f.stats.calls, 0);
      assert.equal(await original.retire(), "retired");
      f.setReady(true); assert.deepEqual(await f.assembly.admission.acquire(f.owner()), {kind: "unavailable"});
    } finally {f.close();}
  });

  test(`${backend}: a new host assembly cannot adopt or clear an earlier uncertain call`, async () => {
    const f = fixture(backend);
    try {
      const original = await lease(f); assert.deepEqual(await original.call(f.invocation, new AbortController().signal), {kind: "unconfirmed"});
      const host = randomUUID(); assert(isHeadlessHostIncarnationId(host));
      const next = composeHostAutomationAdmission({documents: f.documents, hostIncarnationId: host, isHostCurrent: () => true, isAdmissionReady: () => true});
      assert.deepEqual(Object.keys(await next.inspect()).sort(), ["phase", "revision"]);
      assert.deepEqual(await next.admission.acquire({...f.owner(), hostIncarnationId: host}), {kind: "busy"});
      assert.equal((await next.inspect()).phase, "unconfirmed");
      f.stopHost(); f.finish(); assert.equal(await original.retire(), "unconfirmed");
      assert.equal((await next.inspect()).phase, "unconfirmed"); assert.equal(f.stats.calls, 1);
    } finally {f.close();}
  });
}

test("original host and store method replacement cannot borrow the configured admission", async () => {
  for (const mode of ["ready", "host", "store-read", "store-transaction", "store", "incarnation"] as const) {
    const f = fixture();
    try {
      if (mode === "ready") f.options.isAdmissionReady = () => true;
      if (mode === "host") f.options.isHostCurrent = () => true;
      if (mode === "store-read") f.documents.readDocument = async () => undefined;
      if (mode === "store-transaction") f.documents.runInOwnedTransaction = async work => work(f.documents);
      if (mode === "store") (f.options as {documents: StructuredDocumentStore}).documents = f.original;
      if (mode === "incarnation") (f.options as {hostIncarnationId: string}).hostIncarnationId = randomUUID();
      assert.deepEqual(await f.assembly.admission.acquire(f.owner()), {kind: "unavailable"}, mode);
      assert.deepEqual(f.stats, {reads: 0, transactions: 0, calls: 0}, mode);
      await assert.rejects(f.assembly.inspect());
    } finally {f.close();}
  }
});

test("active owner fields and asynchronous readiness are refused without invoking getters or effects", async () => {
  const f = fixture(); let getters = 0, readinessCalls = 0;
  try {
    for (const key of ["principalId", "isCurrent"] as const) {
      const owner = f.owner(); Object.defineProperty(owner, key, {enumerable: true, get() {getters++; return "untrusted";}});
      assert.deepEqual(await f.assembly.admission.acquire(owner), {kind: "unavailable"});
    }
    const bad = composeHostAutomationAdmission({documents: f.documents, hostIncarnationId: f.options.hostIncarnationId,
      isHostCurrent: () => true, isAdmissionReady: (async () => {readinessCalls++; return true;}) as unknown as () => boolean});
    assert.deepEqual(await bad.admission.acquire(f.owner()), {kind: "unavailable"});
    assert.equal(getters, 0); assert.equal(readinessCalls, 1); assert.deepEqual(f.stats, {reads: 0, transactions: 0, calls: 0});
  } finally {f.close();}
});

test("owner changes during the original reservation wait never issue a call or silently retry", async t => {
  const f = fixture(), entered = deferred(), held = deferred();
  t.after(() => {held.release(); f.close();});
  f.hold(async () => {entered.release(); await held.promise;});
  const owner = f.owner(), acquiring = f.assembly.admission.acquire(owner);
  await entered.promise; (owner as {principalId: string}).principalId = "synthetic.changed"; held.release();
  assert.deepEqual(await acquiring, {kind: "unconfirmed"}); assert.equal(f.stats.transactions, 1); assert.equal(f.stats.calls, 0);
  assert.equal((await f.assembly.inspect()).phase, "empty");
  assert.deepEqual(await f.assembly.admission.acquire(f.owner("synthetic-next")), {kind: "busy"});
  assert.equal(f.stats.transactions, 1);
});

test("a lost committed reservation acknowledgement stays occupied through another assembly", async () => {
  const f = fixture("sqlite");
  try {
    f.loseNextAcknowledgements(true);
    assert.deepEqual(await f.assembly.admission.acquire(f.owner()), {kind: "unconfirmed"});
    assert.equal((await f.assembly.inspect()).phase, "reserved"); assert.equal(f.stats.calls, 0);
    f.loseNextAcknowledgements(false);
    const next = composeHostAutomationAdmission({documents: f.documents, hostIncarnationId: f.options.hostIncarnationId,
      isHostCurrent: () => true, isAdmissionReady: () => true});
    assert.deepEqual(await next.admission.acquire(f.owner("synthetic-other")), {kind: "busy"});
    assert.equal((await next.inspect()).phase, "reserved"); assert.equal(f.stats.transactions, 2);
    assert.equal(f.stats.calls, 0);
  } finally {f.close();}
});

test("reentrant trusted readiness cannot create two host reservations", async () => {
  const f = fixture(); let entered = false;
  let nested: ReturnType<typeof f.assembly.admission.acquire> | undefined;
  let assembly: ReturnType<typeof composeHostAutomationAdmission>;
  const options = {documents: f.documents, hostIncarnationId: f.options.hostIncarnationId, isHostCurrent: () => true, isAdmissionReady() {
    if (!entered) {entered = true; nested = assembly.admission.acquire(f.owner("synthetic-nested"));}
    return true;
  }};
  assembly = composeHostAutomationAdmission(options);
  try {
    const outer = await assembly.admission.acquire(f.owner("synthetic-outer")); assert(nested);
    const inner = await nested;
    assert.deepEqual(outer, {kind: "busy"}); assert.equal(inner.kind, "admitted"); assert(inner.kind === "admitted");
    assert.equal((await assembly.inspect()).phase, "reserved"); assert.equal(f.stats.calls, 0);
    assert.equal(await inner.lease.retire(), "retired");
  } finally {f.close();}
});

test("tenant stores, missing owned transactions and active configuration refuse construction", () => {
  const f = fixture(); let getters = 0;
  try {
    assert.throws(() => composeHostAutomationAdmission({...f.options, documents: f.original.forOrganization(f.owner().organizationId)}));
    assert.throws(() => composeHostAutomationAdmission({...f.options, documents: {...f.documents, runInOwnedTransaction: undefined}}));
    const options = {...f.options}; Object.defineProperty(options, "documents", {enumerable: true, get() {getters++; return f.documents;}});
    assert.throws(() => composeHostAutomationAdmission(options)); assert.equal(getters, 0);
    assert.deepEqual(f.stats, {reads: 0, transactions: 0, calls: 0});
  } finally {f.close();}
});
