import assert from "node:assert/strict";
import {lstat, mkdir, mkdtemp, realpath, rm, writeFile, link} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {EventEmitter} from "node:events";
import test, {type TestContext} from "node:test";
import {createManagedTrainingPostgresFactory as create} from "./managed-training-postgres-fixture";
import {trainingPublicFixture} from "../../../../modules/hosts/shared/composition/tests/headless-model-training-public-fixture";
import {openLocalSqliteDatabase, resolveLocalSqliteDatabasePolicy} from "../../../../modules/adapters/persistence/sqlite";

const id = "a".repeat(16), container = "b".repeat(64);
const image = "postgres@sha256:9a8afca54e7861fd90fab5fdf4c42477a6b1cb7d293595148e674e0a3181de15";
const reference = `.local-codex/managed-reference/${id}/private-state.json`;
const message = "Managed model test persistence is unavailable.";
const flags = () => ({rolsuper: false, rolcreatedb: false, rolcreaterole: false, rolreplication: false, rolbypassrls: false});
const deferred = () => {let resolve!: () => void; const promise = new Promise<void>(done => {resolve = done;}); return {promise, resolve};};

async function fixture(t: TestContext) {
  const parent = await realpath(tmpdir()), root = await realpath(await mkdtemp(path.join(parent, "managed-model-pg-unit-")));
  const original = await lstat(root, {bigint: true});
  t.after(async () => {
    const current = await lstat(root, {bigint: true});
    assert.ok(current.isDirectory() && !current.isSymbolicLink());
    assert.equal(current.dev, original.dev); assert.equal(current.ino, original.ino);
    assert.equal(await realpath(root), root); assert.equal(path.dirname(root), parent); await rm(root, {recursive: true});
  });
  await mkdir(path.dirname(path.join(root, reference)), {recursive: true}); const folder = path.join(root, "model-root"); await mkdir(folder);
  const record = {schema_version: "managed-reference-database-v1", id, name: `aisb-qualification-${id}`, image,
    container, port: 55432, phase: "ready", readiness: "tcp-authenticated-select-1"};
  await writeFile(path.join(root, reference), JSON.stringify(record), {flag: "wx"});
  await writeFile(path.join(root, path.dirname(reference), "postgres.env"), `POSTGRES_PASSWORD=${"c".repeat(64)}\n`, {flag: "wx"});
  const inspection: any = {Id: container, Name: "/" + record.name, Config: {Image: image, User: "999:999",
    Labels: {"ai-system-builder.qualification": "true", "ai-system-builder.run": id}}, State: {Running: true},
    NetworkSettings: {Ports: {"5432/tcp": [{HostIp: "127.0.0.1", HostPort: "55432"}]}}, Mounts: [],
    HostConfig: {Privileged: false, ReadonlyRootfs: true, CapDrop: ["ALL"], SecurityOpt: ["no-new-privileges"],
      Memory: 768 * 1024 ** 2, NanoCpus: 2_000_000_000, PidsLimit: 128, NetworkMode: "bridge", RestartPolicy: {Name: "no"}, Tmpfs: {}}};
  for (const name of ["/tmp", "/var/lib/postgresql", "/var/run/postgresql"])
    inspection.HostConfig.Tmpfs[name] = `rw,noexec,nosuid,uid=999,gid=999,mode=0700,size=${name === "/var/lib/postgresql" ? "512m" : "16m"}`;
  const queries: string[] = [], pools: {ended: number; emitter: EventEmitter}[] = [], stores: {migrate: boolean; closed: number}[] = [];
  const state = {roleOid: "102", databaseOid: "103", databaseOwner: "10", database: true, role: true,
    flags: flags(), table: {relrowsecurity: true, relforcerowsecurity: true, owns_table: false}, unbound: 0,
    connections: 0, inspections: 0, runtimeClosed: 0, runtimeCloseError: false, queryError: false,
    holdClose: undefined as Promise<void> | undefined, holdMigration: undefined as Promise<void> | undefined,
    migrationEntered: deferred()};
  const documents = {publishWithStableReads() {}};
  const dependencies = {
    execute(args: string[]) {assert.deepEqual(args, ["inspect", container]); state.inspections++; return JSON.stringify([inspection]);},
    createPool(config: {connectionString?: string; max?: number}) {
      assert.equal(config.max, 1); assert.equal(new URL(config.connectionString!).hostname, "127.0.0.1");
      const pool = {ended: 0, emitter: new EventEmitter()}; pools.push(pool);
      return Object.assign(pool.emitter, {async end() {pool.ended++;}, async query(sql: string) {
        queries.push(sql);
        if (state.queryError) throw Error("private-synthetic database credential and driver detail");
        if (sql.startsWith("SELECT oid::text AS oid FROM pg_roles")) return {rows: state.role ? [{oid: state.roleOid}] : []};
        if (sql.startsWith("SELECT oid::text AS oid, datdba")) return {rows: state.database ? [{oid: state.databaseOid, owner: state.databaseOwner}] : []};
        if (sql.startsWith("SELECT rolsuper")) return {rows: [state.flags]};
        if (sql.startsWith("SELECT c.relrowsecurity")) return {rows: [state.table]};
        if (sql.includes("FROM organization_documents")) return {rows: [{count: state.unbound}]};
        if (sql.includes("FROM pg_stat_activity")) return {rows: [{count: state.connections}]};
        if (sql.startsWith("DROP DATABASE")) state.database = false;
        if (sql.startsWith("DROP ROLE")) state.role = false;
        return {rows: []};
      }}) as any;
    },
    async openStore(options: {migrate?: boolean}) {
      const store = {migrate: options.migrate !== false, closed: 0}; stores.push(store);
      if (store.migrate) {state.migrationEntered.resolve(); await state.holdMigration;}
      return {documents, async close() {
        store.closed++;
        if (!store.migrate) {state.runtimeClosed++; await state.holdClose;
          if (state.runtimeCloseError) throw Error("private-synthetic original close failed");}
      }} as any;
    },
  };
  const factory = create(root, reference, dependencies);
  return {root, folder, record, inspection, state, queries, pools, stores, documents, dependencies, factory};
}

test("Managed fixture uses original PostgreSQL publication and closes only its fresh database and role", async t => {
  const f = await fixture(t); assert.equal(f.factory.inspect().phase, "new"); assert.equal(f.queries.length, 0);
  const operator = await import("../visual-composer/managed-reference-database.mjs");
  operator.assertRestrictedDatabase(f.inspection, f.record);
  const database = await f.factory.open(f.folder).catch(() => {
    assert.fail(JSON.stringify({state: f.factory.inspect(), inspections: f.state.inspections,
      pools: f.pools.length, stores: f.stores.map(store => store.migrate), operations: f.queries.map(sql => sql.split(" ").slice(0, 2).join(" "))}));
  }); assert.equal(database.documents, f.documents);
  assert.deepEqual(f.stores.map(store => store.migrate), [true, false]); assert.equal(f.stores[0]!.closed, 1);
  const creates = f.queries.filter(sql => /^CREATE (ROLE|DATABASE)/.test(sql)); assert.equal(creates.length, 2);
  assert.match(creates[0]!, /^CREATE ROLE aisb_model_runtime_[a-f0-9]{16} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '[a-f0-9]{64}'$/);
  assert.match(creates[1]!, /^CREATE DATABASE aisb_model_[a-f0-9]{16} OWNER postgres$/);
  assert.equal(f.queries.some(sql => sql.startsWith("DROP")), false);
  const closing = database.close(); assert.equal(database.close(), closing); await closing;
  assert.deepEqual(f.factory.inspect(), {phase: "closed", stage: "closed", openOwners: 0, databaseRemoved: true, roleRemoved: true});
  assert.equal(f.state.runtimeClosed, 1); assert.ok(f.pools.every(pool => pool.ended === 1));
  assert.deepEqual(f.queries.filter(sql => sql.startsWith("DROP")).map(sql => sql.split(" ").slice(0, 2).join(" ")), ["DROP DATABASE", "DROP ROLE"]);
  assert.equal(f.queries.some(sql => /IF EXISTS|FORCE|pg_terminate_backend/.test(sql)), false);
  await assert.rejects(f.factory.open(f.folder), {message});
});

test("original PostgreSQL close must return before identity checks and deletion", async t => {
  const f = await fixture(t), held = deferred(); f.state.holdClose = held.promise;
  const database = await f.factory.open(f.folder), closing = database.close();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.factory.inspect().phase, "closing"); assert.equal(f.queries.some(sql => sql.startsWith("DROP")), false);
  held.resolve(); await closing; assert.equal(f.factory.inspect().phase, "closed");
});

test("an idle administrative pool error is consumed and permanently fences a ready fixture", async t => {
  const f = await fixture(t), database = await f.factory.open(f.folder), before = f.queries.length;
  assert.ok(f.pools.every(pool => pool.emitter.listenerCount("error") === 1));
  assert.doesNotThrow(() => f.pools[0]!.emitter.emit("error", Error("private-synthetic credential"), {private: "private-synthetic client"}));
  assert.equal(f.factory.inspect().phase, "unconfirmed");
  assert.doesNotMatch(JSON.stringify(f.factory.inspect()), /private-synthetic/);
  await assert.rejects(Promise.resolve(database.close()), {message});
  assert.equal(f.queries.length, before); assert.equal(f.queries.some(sql => sql.startsWith("DROP")), false);
  assert.ok(f.pools.every(pool => pool.ended === 1)); assert.equal(f.state.runtimeClosed, 1);
});

test("an idle error while migration is pending retires its original returned owner and denies runtime admission", {timeout: 5000}, async t => {
  const f = await fixture(t), held = deferred(); f.state.holdMigration = held.promise;
  const opening = f.factory.open(f.folder); void opening.catch(() => {});
  try {
    await f.state.migrationEntered.promise;
    assert.doesNotThrow(() => f.pools[0]!.emitter.emit("error", Error("private-synthetic idle migration error")));
    held.resolve(); await assert.rejects(opening, {message});
    assert.equal(f.stores.length, 1); assert.equal(f.stores[0]!.closed, 1);
    assert.equal(f.pools.length, 1); assert.equal(f.pools[0]!.ended, 1);
    assert.equal(f.queries.some(sql => sql.startsWith("DROP")), false);
  } finally {held.resolve(); await opening.catch(() => {});}
});

test("an idle pool error during original runtime close still awaits close and forbids deletion", async t => {
  const f = await fixture(t), held = deferred(), database = await f.factory.open(f.folder); f.state.holdClose = held.promise;
  const closing = Promise.resolve(database.close()); void closing.catch(() => {});
  try {
    await new Promise(resolve => setImmediate(resolve)); const before = f.queries.length;
    assert.doesNotThrow(() => f.pools[0]!.emitter.emit("error", Error("private-synthetic idle close error")));
    held.resolve(); await assert.rejects(closing, {message});
    assert.equal(f.queries.length, before); assert.equal(f.queries.some(sql => sql.startsWith("DROP")), false);
    assert.equal(f.state.runtimeClosed, 1); assert.equal(f.factory.inspect().phase, "unconfirmed");
  } finally {held.resolve(); await closing.catch(() => {});}
});

for (const mode of ["close-failed", "database-changed", "owner-changed", "role-changed", "connections-active", "reference-changed"] as const) {
  test(`PostgreSQL cleanup preserves uncertain or substituted resources: ${mode}`, async t => {
    const f = await fixture(t), database = await f.factory.open(f.folder);
    if (mode === "close-failed") f.state.runtimeCloseError = true;
    if (mode === "database-changed") f.state.databaseOid = "999";
    if (mode === "owner-changed") f.state.databaseOwner = "999";
    if (mode === "role-changed") f.state.roleOid = "999";
    if (mode === "connections-active") f.state.connections = 1;
    if (mode === "reference-changed") await writeFile(path.join(f.root, reference), JSON.stringify({...f.record, phase: "stopped"}));
    const closing = Promise.resolve(database.close()); await assert.rejects(closing, {message});
    assert.equal(database.close(), closing); await assert.rejects(Promise.resolve(database.close()), {message});
    assert.equal(f.queries.some(sql => sql.startsWith("DROP")), false); assert.equal(f.factory.inspect().phase, "unconfirmed");
    assert.equal(f.state.runtimeClosed, 1);
  });
}

for (const mode of ["unsafe-role", "table-owner", "no-forced-rls", "unbound-rows", "query-error"] as const) {
  test(`PostgreSQL admission refuses ${mode} without a runtime or cleanup claim`, async t => {
    const f = await fixture(t);
    if (mode === "unsafe-role") f.state.flags.rolsuper = true;
    if (mode === "table-owner") f.state.table.owns_table = true;
    if (mode === "no-forced-rls") f.state.table.relforcerowsecurity = false;
    if (mode === "unbound-rows") f.state.unbound = 1;
    if (mode === "query-error") f.state.queryError = true;
    await assert.rejects(f.factory.open(f.folder), error => {assert.equal((error as Error).message, message); return true;});
    assert.equal(f.stores.some(store => !store.migrate), false); assert.ok(f.pools.every(pool => pool.ended === 1));
    assert.equal(f.queries.some(sql => sql.startsWith("DROP")), false); assert.equal(f.factory.inspect().phase, "unconfirmed");
    await assert.rejects(f.factory.open(f.folder), {message});
  });
}

for (const mode of ["extra-field", "wrong-image", "not-ready", "oversized", "hardlink", "foreign-container", "nonlocal-binding"] as const) {
  test(`owned PostgreSQL reference refuses ${mode} before any SQL`, async t => {
    const f = await fixture(t), target = path.join(f.root, reference);
    if (mode === "extra-field") await writeFile(target, JSON.stringify({...f.record, password: "private-synthetic"}));
    if (mode === "wrong-image") await writeFile(target, JSON.stringify({...f.record, image: "untrusted:latest"}));
    if (mode === "not-ready") await writeFile(target, JSON.stringify({...f.record, phase: "stopped"}));
    if (mode === "oversized") await writeFile(target, "x".repeat(4097));
    if (mode === "hardlink") await link(target, path.join(f.root, "linked-state.json"));
    if (mode === "foreign-container") f.inspection.Id = "d".repeat(64);
    if (mode === "nonlocal-binding") f.inspection.NetworkSettings.Ports["5432/tcp"][0].HostIp = "0.0.0.0";
    await assert.rejects(f.factory.open(f.folder), {message}); assert.equal(f.queries.length, 0); assert.equal(f.pools.length, 0);
  });
}

test("database references accept neither connection URLs nor arbitrary paths", () => {
  for (const reference of ["postgresql://private-synthetic", "../private-state.json", ".local-codex/other/private-state.json", ""])
    assert.throws(() => create(path.resolve("."), reference), {message});
});

test("shared training fixture uses its provided database and waits for host shutdown before database close", async t => {
  const cleanup: (() => Promise<void>)[] = [], held = deferred(), entered = deferred(); let databaseClosed = 0, observed: unknown;
  const f = await trainingPublicFixture(close => cleanup.push(close), false, false, async folder => {
    const database = await openLocalSqliteDatabase({policy: resolveLocalSqliteDatabasePolicy({dataRootDirectory: path.join(folder, "injected")} )});
    observed = database.documents;
    return {documents: database.documents, async close() {databaseClosed++; await database.close();}};
  });
  assert.equal(f.documents, observed); assert.ok(f.dataset); assert.equal(cleanup.length, 1);
  f.attachHost({async shutdownBackgroundTasks() {entered.resolve(); await held.promise;}});
  const closing = cleanup[0]!(); t.after(async () => {held.resolve(); await closing;});
  await entered.promise; assert.equal(databaseClosed, 0); assert.ok((await lstat(f.folder)).isDirectory());
  held.resolve(); await closing; assert.equal(databaseClosed, 1); await assert.rejects(lstat(f.folder), {code: "ENOENT"});
});
