import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import type { QueryResult } from "pg";

import { createOrganizationId } from "../../../../contracts/organization";
import type { StructuredDocumentStore } from "../../shared";
import {createPostgresTransactionDocumentCache, postgresDocumentCacheKey} from "../transaction-document-cache";
import { MAX_STRUCTURED_DOCUMENT_READ_KEYS, StructuredDocumentPublicationUnavailableError } from "../../shared";
import {
  resolvePostgresPoolConfig,
  type PostgresPoolLike,
  type PostgresQueryable,
} from "../client/createPostgresPool";
import {
  migratePostgresDatabase,
  openPostgresDatabase,
  POSTGRES_MIGRATION_0001,
  POSTGRES_MIGRATION_0002,
  POSTGRES_MIGRATION_0003,
  POSTGRES_MIGRATION_LOCK_KEY,
  createPostgresStructuredDocumentStore,
} from "../postgres-database";

test("PostgreSQL config is fail-closed and TLS-verifying by default", () => {
  assert.throws(() => resolvePostgresPoolConfig({}), /DATABASE_URL is required/);
  const config = resolvePostgresPoolConfig({ DATABASE_URL: "postgresql://user:secret@db.example/app" });
  assert.equal(config.sslMode, "verify-full");
  assert.equal(config.maxConnections, 10);
  assert.equal(JSON.stringify({ sslMode: config.sslMode, max: config.maxConnections }).includes("secret"), false);
});

test("PostgreSQL config validates bounded pool and TLS inputs", () => {
  assert.throws(
    () => resolvePostgresPoolConfig({ DATABASE_URL: "postgresql://db/app", POSTGRES_POOL_MAX: "0" }),
    /POSTGRES_POOL_MAX/,
  );
  assert.throws(
    () => resolvePostgresPoolConfig({ DATABASE_URL: "postgresql://db/app", POSTGRES_SSL_MODE: "prefer" }),
    /POSTGRES_SSL_MODE/,
  );
  assert.equal(resolvePostgresPoolConfig({ DATABASE_URL: "postgresql://db/app", POSTGRES_SSL_MODE: "disable" }).sslMode, "disable");
});

test("migration uses one transaction and an advisory transaction lock", async () => {
  const queries: { text: string; values?: readonly unknown[] }[] = [];
  const client: PostgresQueryable = {
    async query<T extends Record<string, unknown>>(text: string, values?: readonly unknown[]) {
      queries.push({ text, values });
      const rows = text.includes("MAX(version)") ? [{ version: 0 }] : [];
      return queryResult(rows as unknown as T[]);
    },
  };
  await migratePostgresDatabase(client, () => "2026-07-16T12:00:00.000Z");
  assert.equal(queries[0]?.text, "BEGIN");
  assert.deepEqual(queries[1]?.values, [POSTGRES_MIGRATION_LOCK_KEY]);
  assert.ok(queries.some((query) => query.text.includes("CREATE TABLE IF NOT EXISTS structured_documents")));
  assert.ok(queries.some((query) => query.text.includes("FORCE ROW LEVEL SECURITY")));
  assert.equal(queries[queries.length - 1]?.text, "COMMIT");
});

test("checked-in PostgreSQL migration matches the runtime migration", async () => {
  const checkedIn = await readFile(path.resolve("migrations", "postgres", "0001-create-structured-document-store.sql"), "utf8");
  assert.equal(normalizeSql(checkedIn), normalizeSql(POSTGRES_MIGRATION_0001));
});

test("checked-in organization PostgreSQL migration matches forced-RLS runtime migration", async () => {
  const checkedIn = await readFile(path.resolve("migrations", "postgres", "0002-create-organization-document-store-with-rls.sql"), "utf8");
  assert.equal(normalizeSql(checkedIn), normalizeSql(POSTGRES_MIGRATION_0002));
  assert.match(POSTGRES_MIGRATION_0002, /current_setting\('app\.organization_id', true\)/);
});

test("checked-in workspace saved-state index matches runtime migration", async () => {
  const checkedIn = await readFile(path.resolve("migrations", "postgres", "0003-index-workspace-saved-state.sql"), "utf8");
  assert.equal(normalizeSql(checkedIn), normalizeSql(POSTGRES_MIGRATION_0003));
  assert.match(POSTGRES_MIGRATION_0003, /document_key COLLATE "C"/);
  assert.match(POSTGRES_MIGRATION_0003, /payload_json->>'status' <> 'archived'/);
});

test("startup failure releases the checked-out client before draining the pool", async () => {
  const lifecycle: string[] = [];
  const client = {
    async query(text: string) {
      if (text.includes("MAX(version)")) return queryResult([{ version: 1 }]);
      if (text.includes("SELECT 1 AS healthy")) throw new Error("connection lost: postgresql://secret");
      return queryResult([]);
    },
    release() { lifecycle.push("release"); },
  };
  const pool = {
    totalCount: 1,
    idleCount: 0,
    waitingCount: 0,
    async connect() { return client; },
    async query() { return queryResult([]); },
    async end() { lifecycle.push("end"); },
  } as unknown as PostgresPoolLike;

  await assert.rejects(
    () => openPostgresDatabase({
      config: resolvePostgresPoolConfig({ DATABASE_URL: "postgresql://user:secret@db.example/app" }),
      pool,
    }),
    (error: unknown) => error instanceof Error && error.message === "PostgreSQL startup validation failed.",
  );
  assert.deepEqual(lifecycle, ["release", "end"]);
});

test("idle pool errors are consumed and surfaced only as sanitized health counters", async () => {
  let idleErrorListener: ((error: Error) => void) | undefined;
  const client = {
    async query(text: string) {
      if (text.includes("MAX(version)")) return queryResult([{ version: 1 }]);
      return queryResult([]);
    },
    release() {},
  };
  const pool = {
    totalCount: 2,
    idleCount: 2,
    waitingCount: 0,
    on(event: string, listener: (error: Error) => void) {
      if (event === "error") idleErrorListener = listener;
    },
    async connect() { return client; },
    async query() { return queryResult([{ schema_version: 1 }]); },
    async end() {},
  } as unknown as PostgresPoolLike;
  const database = await openPostgresDatabase({
    config: resolvePostgresPoolConfig({ DATABASE_URL: "postgresql://db.example/app" }),
    pool,
    now: () => "2026-07-16T14:00:00.000Z",
  });
  idleErrorListener?.(new Error("postgresql://user:secret@db.example/app"));
  const health = await database.checkHealth();
  assert.equal(health.pool.idleClientErrorCount, 1);
  assert.equal(health.pool.lastIdleClientErrorAt, "2026-07-16T14:00:00.000Z");
  assert.equal(JSON.stringify(health).includes("secret"), false);
  await database.close();
});

test("serializable transactions retry the complete callback after serialization failure", async () => {
  let attempts = 0;
  const lifecycle: string[] = [];
  const client = {
    async query(text: string) {
      lifecycle.push(text);
      return queryResult([], text);
    },
    release() { lifecycle.push("release"); },
  };
  const pool = {
    totalCount: 1,
    idleCount: 1,
    waitingCount: 0,
    async connect() { return client; },
    async query() { return queryResult([]); },
    async end() {},
  } as unknown as PostgresPoolLike;

  const store = createPostgresStructuredDocumentStore(pool);
  const value = await store.runInTransaction(async () => {
    attempts += 1;
    if (attempts === 1) throw Object.assign(new Error("retry"), { code: "40001" });
    return "committed";
  });

  assert.equal(value, "committed");
  assert.equal(attempts, 2);
  assert.equal(lifecycle.filter((entry) => entry === "BEGIN ISOLATION LEVEL SERIALIZABLE").length, 2);
  assert.equal(lifecycle.filter((entry) => entry === "ROLLBACK").length, 1);
  assert.equal(lifecycle.filter((entry) => entry === "COMMIT").length, 1);
  assert.equal(lifecycle.filter((entry) => entry === "release").length, 2);
});

test("bounded exact-key PostgreSQL reads use the active tenant and preserve key order", async () => {
  const org = createOrganizationId("org-batch");
  const queries: { text: string; values?: readonly unknown[] }[] = [];
  let selectedOrganization = org;
  let selectedKey = "second";
  let selectedRevision = "1";
  let selectedTimestamp = "2026-07-16T12:00:00.000Z";
  const client = {
    async query(text: string, values?: readonly unknown[]) {
      queries.push({ text, values });
      if (text.includes("ANY(")) return queryResult([{
        organization_id: selectedOrganization, namespace: "assets", document_key: selectedKey,
        payload_json: { value: 2 }, revision: selectedRevision, updated_at: selectedTimestamp,
      }]);
      return queryResult([], text.split(" ", 1)[0]);
    },
    release() {},
  };
  const root = createPostgresStructuredDocumentStore({
    async connect() { return client; }, async query() { throw new Error("Unexpected root query"); },
  } as unknown as PostgresPoolLike);
  const store = root.forOrganization(org);
  const result = await store.runInTransaction(reader =>
    reader.readDocumentsByKeys!("assets", ["first", "second"]));
  assert.deepEqual(result.map(row => row?.key), [undefined, "second"]);
  assert.equal(queries.length, 5);
  assert.match(queries[3].text, /WHERE organization_id = \$1 AND namespace = \$2 AND document_key = ANY\(\$3::text\[\]\)/);
  assert.deepEqual(queries[3].values, [org, "assets", ["first", "second"]]);
  assert.equal(queries[2].text, "SELECT set_config('app.organization_id', $1, true)");
  assert.deepEqual(queries[2].values, [org]);
  const before = queries.length;
  await assert.rejects(store.readDocumentsByKeys!("assets", Array.from({length: MAX_STRUCTURED_DOCUMENT_READ_KEYS + 1}, (_, at) => `key-${at}`)));
  assert.equal(queries.length, before);
  selectedOrganization = createOrganizationId("org-foreign-batch");
  await assert.rejects(store.readDocumentsByKeys!("assets", ["second"]), /invalid structured document batch/);
  selectedOrganization = org;
  selectedKey = "unexpected";
  await assert.rejects(store.readDocumentsByKeys!("assets", ["second"]), /invalid structured document batch/);
  selectedKey = "second";
  selectedRevision = "not-a-revision";
  await assert.rejects(store.readDocumentsByKeys!("assets", ["second"]), /invalid structured document batch/);
  selectedRevision = "1";
  selectedTimestamp = "not-a-time";
  await assert.rejects(store.readDocumentsByKeys!("assets", ["second"]), /invalid structured document batch/);
  await root.runInOwnedTransaction!(async reader => {
    assert.equal(reader.forOrganization(org).readDocumentsByKeys, undefined);
  }, () => undefined);
  assert.equal(await root.publishWithStableReads!(async reader => {
    assert.equal(reader.readDocumentsByKeys, undefined);
    return false;
  }, () => { throw new Error("Unexpected publish"); }), false);
});

test("organization-scoped PostgreSQL operations bind transaction-local context and explicit predicates", async () => {
  const queries: { text: string; values?: readonly unknown[] }[] = [];
  const client = {
    async query(text: string, values?: readonly unknown[]) {
      queries.push({ text, values });
      if (text.includes("RETURNING namespace")) {
        return queryResult([{
          namespace: "settings",
          document_key: "shared",
          payload_json: { owner: "a" },
          revision: "1",
          updated_at: "2026-07-16T12:00:00.000Z",
        }]);
      }
      return queryResult([]);
    },
    release() {},
  };
  const pool = {
    totalCount: 1,
    idleCount: 1,
    waitingCount: 0,
    async connect() { return client; },
    async query() { throw new Error("scoped operations must use a checked-out transaction client"); },
    async end() {},
  } as unknown as PostgresPoolLike;
  const orgAId = createOrganizationId("org-a");
  const store = createPostgresStructuredDocumentStore(pool, () => "2026-07-16T12:00:00.000Z")
    .forOrganization(orgAId);

  const written = await store.writeDocument("settings", "shared", { owner: "a" });
  await store.readDocument("settings", "shared");
  assert.equal(written.value.owner, "a");
  assert.deepEqual(queries[0], { text: "BEGIN", values: undefined });
  assert.deepEqual(queries[1], {
    text: "SELECT set_config('app.organization_id', $1, true)",
    values: [orgAId],
  });
  assert.match(queries[2]?.text ?? "", /INSERT INTO organization_documents \(organization_id,/);
  assert.deepEqual(queries[2]?.values?.slice(0, 3), [orgAId, "settings", "shared"]);
  const scopedRead = queries.find((query) => query.text.includes("WHERE organization_id = $1"));
  assert.ok(scopedRead);
  assert.deepEqual(scopedRead.values, [orgAId, "settings", "shared"]);
  assert.equal(queries[queries.length - 1]?.text, "COMMIT");
  assert.throws(
    () => store.forOrganization(createOrganizationId("org-b")),
    /cannot change organization scope/,
  );
});

test("an owned PostgreSQL transaction fences its views and pairs each organization binding with its query", async () => {
  const a = createOrganizationId("owned-a");
  const b = createOrganizationId("owned-b");
  let bound: string | undefined;
  const { store, statements, releases } = trackedTransactions((sql, values) => {
    if (sql.startsWith("SELECT set_config")) bound = String(values?.[0]);
    if (sql.includes("FROM organization_documents")) assert.equal(bound, values?.[0]);
  });
  let retained: StructuredDocumentStore | undefined;
  let returnFromOutside = () => {};
  const outside = new Promise<void>((resolve) => { returnFromOutside = resolve; });
  let entered = () => {};
  const ready = new Promise<void>((resolve) => { entered = resolve; });
  const run = store.runInOwnedTransaction!(async (transaction) => {
    assert.equal(transaction.runInOwnedTransaction, undefined);
    const scoped = transaction.forOrganization(a);
    retained = scoped;
    entered();
    await outside;
    assert.throws(() => scoped.forOrganization(b), /cannot change organization scope/);
    await assert.rejects(store.readDocument("scope", "root"), /Use the supplied/);
    await assert.rejects(store.runInOwnedTransaction!(async () => undefined, () => {}), /Use the supplied/);
    await Promise.all([
      scoped.runInTransaction((nested) => nested.readDocument("scope", "a")),
      transaction.forOrganization(b).readDocument("scope", "b"),
    ]);
    return "saved";
  }, () => {
    statements.push("policy");
    assert.throws(() => retained!.forOrganization(a), /owner is not active/);
  });
  await ready;
  try {
    await assert.rejects(retained!.readDocument("scope", "outside"), /owner is not active/);
  } finally {
    returnFromOutside();
  }
  assert.equal(await run, "saved");
  await assert.rejects(retained!.runInTransaction(async () => undefined), /owner is not active/);
  assert.deepEqual(statements.slice(-2), ["policy", "COMMIT"]);
  assert.deepEqual(releases, [false]);
});

test("explicit commit conflicts rerun the callback and commit check with a fresh owner", async () => {
  let commits = 0;
  const { store, releases } = trackedTransactions((sql) => {
    if (sql === "COMMIT" && ++commits === 1) throw Object.assign(new Error("retry"), { code: "40001" });
  });
  let first: StructuredDocumentStore | undefined;
  let checks = 0;
  assert.equal(await store.runInOwnedTransaction!(async (transaction) => {
    if (!first) first = transaction;
    else await assert.rejects(first.listNamespaces(), /owner is not active/);
    await transaction.listNamespaces();
    return "saved";
  }, () => { checks += 1; }), "saved");
  assert.equal(checks, 2);
  assert.equal(commits, 2);
  assert.deepEqual(releases, [false, false]);
});

test("owned PostgreSQL work distinguishes a rejected policy, uncertain outcome and server rollback", async () => {
  const policyDenied = new Error("policy denied");
  const denied = trackedTransactions();
  await assert.rejects(denied.store.runInOwnedTransaction!(async () => "saved", () => { throw policyDenied; }), policyDenied);
  assert.deepEqual(denied.statements, ["BEGIN ISOLATION LEVEL SERIALIZABLE", "ROLLBACK"]);
  assert.deepEqual(denied.releases, [false]);

  const unknown = trackedTransactions((sql) => {
    if (sql === "COMMIT") throw new Error("private driver failure");
  });
  await assert.rejects(unknown.store.runInOwnedTransaction!(async () => "saved", () => {}), {
    message: "The PostgreSQL transaction commit could not be confirmed.",
  });
  assert.deepEqual(unknown.releases, [true]);
  assert.equal(unknown.statements.filter((sql) => sql === "COMMIT").length, 1);

  const unconfirmed = trackedTransactions((sql) => {
    if (sql === "ROLLBACK") throw new Error("private driver failure");
  });
  await assert.rejects(unconfirmed.store.runInOwnedTransaction!(async () => "saved", () => { throw policyDenied; }), {
    message: "The owned PostgreSQL transaction rollback could not be confirmed.",
  });
  assert.deepEqual(unconfirmed.releases, [true]);

  const rolledBack = trackedTransactions((sql) => sql === "COMMIT" ? "ROLLBACK" : undefined);
  await assert.rejects(rolledBack.store.runInOwnedTransaction!(async () => "saved", () => {}), /did not commit/);
  assert.deepEqual(rolledBack.releases, [false]);
});

test("owned PostgreSQL work rolls back with a detached query or an asynchronous commit check", async () => {
  const detached = trackedTransactions();
  let pending: Promise<unknown> | undefined;
  await assert.rejects(detached.store.runInOwnedTransaction!(async (transaction) => {
    pending = transaction.listNamespaces().catch(() => undefined);
  }, () => assert.fail("pending operations must deny commit")), /Unfinished PostgreSQL transaction operations/);
  await pending;
  assert.ok(detached.statements.includes("ROLLBACK"));
  assert.ok(!detached.statements.includes("COMMIT"));

  const asyncCheck = trackedTransactions();
  await assert.rejects(asyncCheck.store.runInOwnedTransaction!(async () => "saved", async () => {}), /must be synchronous/);
  assert.deepEqual(asyncCheck.statements, ["BEGIN ISOLATION LEVEL SERIALIZABLE", "ROLLBACK"]);
});

test("a detached nested callback with only its first write done cannot commit partial work", async () => {
  const nested = trackedTransactions();
  let signalFirstWrite = () => {};
  const firstWrite = new Promise<void>((resolve) => { signalFirstWrite = resolve; });
  let continueNested = () => {};
  const continuation = new Promise<void>((resolve) => { continueNested = resolve; });
  let late: Promise<unknown> | undefined;
  try {
    await assert.rejects(nested.store.runInOwnedTransaction!(async (transaction) => {
      late = transaction.forOrganization(createOrganizationId("nested-fixture")).runInTransaction(async (scoped) => {
        await scoped.deleteDocument("scope", "first");
        signalFirstWrite();
        await continuation;
        await scoped.deleteDocument("scope", "second");
      }).catch((error: unknown) => error);
      await Promise.race([firstWrite, late.then(() => assert.fail("the nested callback must stop after its first write"))]);
    }, () => assert.fail("unfinished nested work must deny commit")), /Unfinished PostgreSQL transaction operations/);
    assert.equal(nested.statements.filter((sql) => sql.startsWith("DELETE FROM")).length, 1);
    assert.equal(nested.statements.at(-1), "ROLLBACK");
    assert.ok(!nested.statements.includes("COMMIT"));
  } finally {
    continueNested();
    const error = await late;
    assert.ok(error instanceof Error);
    assert.match(error.message, /owner is not active/);
  }
});

test("one-shot PostgreSQL publication locks exact rows and disables transaction writes and retries", async () => {
  const org = createOrganizationId("publication-fixture");
  const { store, statements, releases } = trackedTransactions((sql, values) => {
    if (sql.includes("FROM organization_documents")) assert.deepEqual(values, [org, "plans", "active"]);
    if (sql === "COMMIT") throw Object.assign(new Error("serialization rejected"), { code: "40001" });
  });
  let retained: StructuredDocumentStore | undefined;
  assert.equal(store.forOrganization(org).publishWithStableReads, undefined);
  await assert.rejects(store.publishWithStableReads!(async (reader) => {
    retained = reader.forOrganization(org);
    assert.equal(reader.publishWithStableReads, undefined);
    await assert.rejects(reader.listNamespaces(), /point reads only/);
    await assert.rejects(retained.listDocuments("plans"), /point reads only/);
    await assert.rejects(retained.writeDocument("plans", "active", {}), /point reads only/);
    await assert.rejects(retained.deleteDocument("plans", "active"), /point reads only/);
    await assert.rejects(reader.runInTransaction(async () => undefined), /point reads only/);
    await reader.readDocument("directory", "org");
    await retained.readDocument("plans", "active");
    return true;
  }, () => {
    statements.push("sent");
    assert.throws(() => retained!.forOrganization(org), /owner is not active/);
    return true;
  }), /serialization rejected/);
  assert.equal(statements.filter(sql => sql.endsWith("FOR SHARE NOWAIT")).length, 2);
  assert.equal(statements.filter(sql => sql.startsWith("BEGIN")).length, 1);
  assert.deepEqual(statements.slice(-3), ["sent", "COMMIT", "ROLLBACK"]);
  assert.deepEqual(releases, [false]);
});

test("a disallowed, blocked or unfinished PostgreSQL publication emits no response", async () => {
  const closed = trackedTransactions((sql) => {
    if (sql.endsWith("FOR SHARE NOWAIT")) throw Object.assign(new Error("row busy"), { code: "55P03" });
  });
  const send = () => assert.fail("the result must remain private");
  assert.equal(await closed.store.publishWithStableReads!(async () => false, send), false);
  await assert.rejects(closed.store.publishWithStableReads!(async reader => {
    await reader.readDocument("plans", "busy");
    return true;
  }, send), StructuredDocumentPublicationUnavailableError);
  await assert.rejects(closed.store.publishWithStableReads!(async reader => {
    await assert.rejects(reader.readDocument("plans", "busy"), /row busy/);
    return true;
  }, send), StructuredDocumentPublicationUnavailableError);
  const unfinished = trackedTransactions();
  let abandoned: Promise<unknown> | undefined;
  await assert.rejects(unfinished.store.publishWithStableReads!(async reader => {
    abandoned = reader.readDocument("plans", "unfinished").catch(() => undefined);
    return true;
  }, send), /Unfinished PostgreSQL transaction operations/);
  await abandoned;
  assert.deepEqual(closed.statements.slice(-2).map(sql => sql.split(" ").at(-1)), ["NOWAIT", "ROLLBACK"]);
});

for (const code of ["40001", "55P03", "XX000"])
for (const swallowed of [false, true])
test(`stable point-read ${code} has one attempt and confirmed pre-send classification (swallowed=${swallowed})`, async () => {
  const original = Object.assign(new Error("Synthetic private driver detail"), {code});
  const f = trackedTransactions(sql => {if (sql.endsWith("FOR SHARE NOWAIT")) throw original;});
  let checks = 0, sends = 0;
  await assert.rejects(f.store.publishWithStableReads!(async reader => {
    checks++;
    if (swallowed) await reader.readDocument("task", "exact").catch(() => undefined);
    else await reader.readDocument("task", "exact");
    return true;
  }, () => {sends++; return true;}), error => {
    if (code === "XX000") return swallowed ? error instanceof Error && error.message === "A PostgreSQL publication read failed." : error === original;
    assert.ok(error instanceof StructuredDocumentPublicationUnavailableError);
    assert.equal(error.message, "Structured document publication is temporarily unavailable.");
    assert.equal("cause" in error, false); return true;
  });
  assert.equal(checks, 1); assert.equal(sends, 0);
  assert.equal(f.statements.filter(sql => sql.startsWith("BEGIN")).length, 1);
  assert.equal(f.statements.at(-1), "ROLLBACK"); assert.deepEqual(f.releases, [false]);
});

test("publication availability never covers callback errors or unconfirmed rollback", async () => {
  const original = Object.assign(new Error("Synthetic callback failure"), {code: "40001"});
  const callback = trackedTransactions();
  await assert.rejects(callback.store.publishWithStableReads!(async () => {throw original;}, () => assert.fail("No send")), error => error === original);
  for (const outcome of ["throws", "unacknowledged"] as const) {
    const f = trackedTransactions(sql => {
      if (sql.endsWith("FOR SHARE NOWAIT")) throw original;
      if (sql === "ROLLBACK") {if (outcome === "throws") throw Error("Synthetic rollback failure"); return "TEST";}
    });
    await assert.rejects(f.store.publishWithStableReads!(async reader => {
      await reader.readDocument("task", "exact").catch(() => undefined); return true;
    }, () => assert.fail("No send")), error => error instanceof Error &&
      !(error instanceof StructuredDocumentPublicationUnavailableError) && /rollback could not be confirmed/.test(error.message));
    assert.equal(f.statements.filter(sql => sql.startsWith("BEGIN")).length, 1);
    assert.deepEqual(f.releases, [true]);
  }
});

function trackedTransactions(onQuery?: (sql: string, values?: readonly unknown[]) => string | void) {
  const statements: string[] = [];
  const releases: boolean[] = [];
  const pool = {
    async connect() {
      return {
        async query(text: string, values?: readonly unknown[]) {
          statements.push(text);
          return queryResult([], onQuery?.(text, values) || text);
        },
        release(discard: boolean) { releases.push(discard); },
      };
    },
    async query() { throw new Error("Scoped work must use the pinned client."); },
  } as unknown as PostgresPoolLike;
  return { store: createPostgresStructuredDocumentStore(pool), statements, releases };
}

function queryResult<T extends Record<string, unknown>>(rows: T[], command = "TEST"): QueryResult<T> {
  return { command, rowCount: rows.length, oid: 0, fields: [], rows };
}

function normalizeSql(sql: string): string {
  return sql.replace(/\s+/g, " ").trim();
}


const memoRow = (value: unknown = {allowed: true}, key = "record"): import("../../shared").StructuredDocument =>
  ({namespace: "memo", key, value, revision: 1, updatedAt: "2026-12-05T12:00:00.000Z"});

test("private transaction memo copies data, isolates tuple keys, evicts and never revives after failure", () => {
  const memo = createPostgresTransactionDocumentCache(), original = memoRow({nested: {allowed: true}});
  const a = createOrganizationId("memo-a"), b = createOrganizationId("memo-b");
  const key = postgresDocumentCacheKey(a, "memo", "record")!;
  memo.remember(key, original); (original.value as any).nested.allowed = false;
  const observed = memo.get(key)!; assert.equal((observed.value as any).nested.allowed, true);
  (observed.value as any).nested.allowed = false; assert.equal((memo.get(key)!.value as any).nested.allowed, true);
  assert.equal(memo.get(postgresDocumentCacheKey(b, "memo", "record")!), undefined);
  assert.notEqual(postgresDocumentCacheKey(a, "a:b", "c"), postgresDocumentCacheKey(a, "a", "b:c"));
  for (let index = 0; index < 100; index++) memo.remember(String(index), memoRow({index}));
  assert.equal(memo.get("0"), undefined); assert.ok(memo.get("99"));
  memo.invalidate("99"); assert.equal(memo.get("99"), undefined);
  memo.disable(); memo.remember("fresh", memoRow()); assert.equal(memo.get("fresh"), undefined);
});

test("memo skip limits and active values never reject the original read or execute getters", () => {
  const memo = createPostgresTransactionDocumentCache(); let traps = 0;
  const getter = Object.defineProperty({}, "unsafe", {get() {traps++; return true;}, enumerable: true});
  const proxy = new Proxy({}, {ownKeys() {traps++; return [];}, getPrototypeOf() {traps++; return null;}});
  for (const value of [getter, proxy, {toJSON() {traps++; return {}; }}, "x".repeat(16385), Array(129).fill(null), NaN]) {
    memo.remember("skip", memoRow(value)); assert.equal(memo.get("skip"), undefined);
  }
  assert.equal(traps, 0); memo.remember("decision", {allowed: true} as any); assert.equal(memo.get("decision"), undefined);
  memo.remember("ordinary", memoRow({text: "workflow text and /local/path remain unchanged"}));
  assert.deepEqual(memo.get("ordinary")!.value, {text: "workflow text and /local/path remain unchanged"});
  for (let index = 0; index < 20; index++) memo.remember("large-" + index,
    memoRow({a: "x".repeat(16384), b: "x".repeat(16384), c: "x".repeat(16384),
      d: "x".repeat(16384), e: "x".repeat(16384), f: "x".repeat(16384)}));
  assert.equal(memo.get("large-0"), undefined); assert.ok(memo.get("large-19"), "Byte eviction works before the64-entry limit.");
  const data = JSON.parse('{"__proto__":{"polluted":true}}');
  memo.remember("prototype-data", memoRow(data)); assert.deepEqual(memo.get("prototype-data")!.value, data);
  assert.equal(({} as any).polluted, undefined);
});

function documentMemoFixture(hook?: (sql: string, values: readonly unknown[]) => Promise<void> | void) {
  const statements: string[] = [], data = new Map<string, {value: unknown; revision: number}>();
  const id = (org: unknown, ns: unknown, key: unknown) => JSON.stringify([org ?? null, ns, key]);
  const makeClient = () => {let bound: unknown; return {
    async query(sql: string, values: readonly unknown[] = []) {
      statements.push(sql); await hook?.(sql, values);
      if (sql.startsWith("SELECT set_config")) bound = values[0];
      const scoped = sql.includes("organization_documents"), offset = scoped ? 1 : 0;
      if (!sql.includes("structured_documents") && !scoped) return queryResult([], sql);
      const org = scoped ? values[0] : null, ns = values[offset], key = values[offset + 1], selected = id(org, ns, key);
      if (scoped) assert.equal(bound, org, "Each SQL miss keeps the exact tenant binding.");
      const previous = data.get(selected);
      const row = (saved: {value: unknown; revision: number}) => ({namespace: ns, document_key: key,
        payload_json: JSON.parse(JSON.stringify(saved.value)), revision: saved.revision, updated_at: "2026-12-05T12:00:00.000Z"});
      if (sql.startsWith("SELECT")) return queryResult(previous ? [row(previous)] : [], "SELECT");
      if (sql.startsWith("DELETE")) {
        if (!previous) return queryResult([], "DELETE"); data.delete(selected); return queryResult([{revision: previous.revision}], "DELETE");
      }
      const saved = {value: JSON.parse(values[offset + 2] as string), revision: (previous?.revision ?? 0) + 1};
      data.set(selected, saved); return queryResult([row(saved)], "INSERT");
    }, release() {},
  };};
  const pool = {async connect() {return makeClient();}, query: makeClient().query} as unknown as PostgresPoolLike;
  const store = createPostgresStructuredDocumentStore(pool);
  return {store, statements, seed(org: unknown, ns: string, key: string, value: unknown) {data.set(id(org, ns, key), {value, revision: 1});}};
}

test("ordinary owned reads reduce repeated SQL but keep invocation, partition, mutation and lifetime fences", async () => {
  const f = documentMemoFixture(), a = createOrganizationId("memo-a"), b = createOrganizationId("memo-b");
  f.seed(a, "memo", "record", {allowed: true}); f.seed(b, "memo", "record", {allowed: false});
  let retained: StructuredDocumentStore | undefined, policies = 0;
  await f.store.runInOwnedTransaction!(async owner => {
    retained = owner.forOrganization(a);
    for (let index = 0; index < 100; index++) {policies++; assert.equal((await retained.readDocument<any>("memo", "record"))!.value.allowed, true);}
    assert.equal((await owner.forOrganization(b).readDocument<any>("memo", "record"))!.value.allowed, false);
    await retained.writeDocument("memo", "record", {allowed: false});
    assert.equal((await retained.readDocument<any>("memo", "record"))!.value.allowed, false);
    await retained.deleteDocument("memo", "record"); assert.equal(await retained.readDocument("memo", "record"), undefined);
    assert.equal(await retained.readDocument("memo", "record"), undefined, "Absence is never memoized.");
  }, () => {});
  assert.equal(policies, 100);
  assert.equal(f.statements.filter(sql => sql.startsWith("SELECT namespace")).length, 5);
  await assert.rejects(retained!.readDocument("memo", "record"), /owner is not active/);
});

test("queued writes cannot be bypassed by an earlier memoized value", {timeout: 5000}, async () => {
  let release!: () => void, entered!: () => void;
  const held = new Promise<void>(resolve => {release = resolve;}), reached = new Promise<void>(resolve => {entered = resolve;});
  const f = documentMemoFixture(async sql => {if (sql.trimStart().startsWith("INSERT")) {entered(); await held;}});
  const org = createOrganizationId("memo-queued"); f.seed(org, "memo", "record", {version: 1});
  try {
    await f.store.runInOwnedTransaction!(async owner => {
      const view = owner.forOrganization(org); assert.equal((await view.readDocument<any>("memo", "record"))!.value.version, 1);
      const write = view.writeDocument("memo", "record", {version: 2}); await reached;
      let observed = false; const read = view.readDocument<any>("memo", "record").then(value => {observed = true; return value;});
      await new Promise(resolve => setImmediate(resolve)); assert.equal(observed, false);
      release(); await write; assert.equal((await read)!.value.version, 2);
    }, () => {});
  } finally {release();}
});

test("unguarded, unowned and protected publication reads retain actual SQL", async () => {
  const f = documentMemoFixture(); f.seed(null, "memo", "record", {allowed: true});
  await f.store.readDocument("memo", "record"); await f.store.readDocument("memo", "record");
  await f.store.runInTransaction(async owner => {await owner.readDocument("memo", "record"); await owner.readDocument("memo", "record");});
  let sends = 0;
  assert.equal(await f.store.publishWithStableReads!(async owner => {
    await owner.readDocument("memo", "record"); await owner.readDocument("memo", "record"); return true;
  }, () => {sends++; return true;}), true);
  assert.equal(f.statements.filter(sql => sql.startsWith("SELECT namespace")).length, 6);
  assert.equal(f.statements.filter(sql => sql.endsWith("FOR SHARE NOWAIT")).length, 2); assert.equal(sends, 1);
});

test("an owner error disables memoization and a Serializable retry starts a fresh map", async () => {
  let failRead = true;
  const f = documentMemoFixture((sql, values) => {
    if (sql.startsWith("SELECT") && values.includes("fault") && failRead) {failRead = false; throw Error("Synthetic read failure");}
  });
  f.seed(null, "memo", "record", {version: 1});
  await f.store.runInOwnedTransaction!(async owner => {
    await owner.readDocument("memo", "record"); await assert.rejects(owner.readDocument("memo", "fault"));
    await owner.readDocument("memo", "record"); await owner.readDocument("memo", "record");
  }, () => {});
  assert.equal(f.statements.filter(sql => sql.startsWith("SELECT namespace")).length, 4);
  let commits = 0, attempts = 0;
  const retry = documentMemoFixture(sql => {
    if (sql === "COMMIT" && ++commits === 1) {retry.seed(null, "memo", "record", {version: 2}); throw Object.assign(Error("Synthetic retry"), {code: "40001"});}
  });
  retry.seed(null, "memo", "record", {version: 1});
  await retry.store.runInOwnedTransaction!(async owner => {
    attempts++; assert.equal((await owner.readDocument<any>("memo", "record"))!.value.version, attempts);
    await owner.readDocument("memo", "record");
  }, () => {});
  assert.equal(attempts, 2); assert.equal(retry.statements.filter(sql => sql.startsWith("SELECT namespace")).length, 2);
});

test("a populated memo cannot be read outside its active owner or after owner exit", {timeout: 5000}, async () => {
  const f = documentMemoFixture(); f.seed(null, "memo", "record", {allowed: true});
  let retained!: StructuredDocumentStore, resume!: () => void, reached!: () => void;
  const ready = new Promise<void>(resolve => {reached = resolve;}), held = new Promise<void>(resolve => {resume = resolve;});
  const running = f.store.runInOwnedTransaction!(async owner => {
    retained = owner; await owner.readDocument("memo", "record"); reached(); await held;
  }, () => {});
  await ready;
  try {await assert.rejects(retained.readDocument("memo", "record"), /owner is not active/);} finally {resume();}
  await running; await assert.rejects(retained.readDocument("memo", "record"), /owner is not active/);
  assert.equal(f.statements.filter(sql => sql.startsWith("SELECT namespace")).length, 1);
});

test("oversized rows and more than64 reads remain valid operations", async () => {
  const f = documentMemoFixture(); f.seed(null, "memo", "large", {text: "x".repeat(16385)});
  for (let index = 0; index < 100; index++) f.seed(null, "memo", String(index), {index});
  await f.store.runInOwnedTransaction!(async owner => {
    for (let index = 0; index < 2; index++) assert.equal((await owner.readDocument<any>("memo", "large"))!.value.text.length, 16385);
    for (let index = 0; index < 100; index++) assert.equal((await owner.readDocument<any>("memo", String(index)))!.value.index, index);
  }, () => {});
  assert.equal(f.statements.filter(sql => sql.startsWith("SELECT namespace")).length, 102);
});
