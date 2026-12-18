import { AsyncLocalStorage } from "node:async_hooks";
import { types } from "node:util";

import { isOrganizationId, type OrganizationId } from "../../../contracts/organization";
import type { SystemBuilderRecord } from "../../../contracts/system-builder";
import { isWorkspaceId, type WorkspaceId } from "../../../contracts/workspace";
import { SYSTEM_BUILDER_RECORD_NAMESPACE } from "../system-builder/createStructuredSystemBuilderRepository";
import {createPostgresTransactionDocumentCache, postgresDocumentCacheKey} from "./transaction-document-cache";
import {
  MAX_STRUCTURED_DOCUMENT_READ_KEYS,
  StructuredDocumentConflictError,
  StructuredDocumentPublicationUnavailableError,
  cloneStructuredJson,
  type StructuredDocument,
  type StructuredDocumentStore,
  type StructuredDocumentWriteOptions,
} from "../shared";
import {
  createPostgresPool,
  type PostgresPoolLike,
  type PostgresQueryable,
  type ResolvedPostgresPoolConfig,
} from "./client/createPostgresPool";

export const POSTGRES_SCHEMA_VERSION = 3;
export const POSTGRES_MIGRATION_LOCK_KEY = 6_517_390_241;
export const POSTGRES_MIGRATION_0001 = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  version integer PRIMARY KEY,
  name text NOT NULL UNIQUE,
  applied_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS structured_documents (
  namespace text NOT NULL,
  document_key text NOT NULL,
  payload_json jsonb NOT NULL,
  revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (namespace, document_key)
);

CREATE INDEX IF NOT EXISTS structured_documents_updated_at_idx
  ON structured_documents (namespace, updated_at DESC);
`;

export const POSTGRES_MIGRATION_0002 = `
CREATE TABLE organization_documents (
  organization_id text NOT NULL,
  namespace text NOT NULL,
  document_key text NOT NULL,
  payload_json jsonb NOT NULL,
  revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (organization_id, namespace, document_key)
);

CREATE INDEX organization_documents_updated_at_idx
  ON organization_documents (organization_id, namespace, updated_at DESC);

ALTER TABLE organization_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_documents FORCE ROW LEVEL SECURITY;

CREATE POLICY organization_documents_isolation ON organization_documents
  USING (organization_id = current_setting('app.organization_id', true))
  WITH CHECK (organization_id = current_setting('app.organization_id', true));
`;

export const POSTGRES_MIGRATION_0003 = `
CREATE INDEX organization_documents_system_builder_workspace_idx
  ON organization_documents (organization_id, document_key COLLATE "C")
  WHERE namespace = 'system-builder/records' AND payload_json->>'status' <> 'archived';
`;

export interface PostgresHealthReport {
  readonly healthy: boolean;
  readonly schemaVersion: number;
  readonly expectedSchemaVersion: number;
  readonly queryLatencyMs: number;
  readonly pool: {
    total: number;
    idle: number;
    waiting: number;
    idleClientErrorCount: number;
    lastIdleClientErrorAt?: string;
  };
}

export interface OpenedPostgresDatabase {
  readonly documents: StructuredDocumentStore;
  readonly listActiveSystemSummaries?: (organizationId: OrganizationId, workspaceId: WorkspaceId) => Promise<readonly PostgresActiveSystemSummary[]>;
  checkHealth(): Promise<PostgresHealthReport>;
  close(): Promise<void>;
}

export type PostgresActiveSystemSummary = Pick<SystemBuilderRecord, "systemId" | "revision" | "currentRevisionId" | "status" | "targetWorkspaceId">;

export interface OpenPostgresDatabaseOptions {
  readonly config: ResolvedPostgresPoolConfig;
  readonly pool?: PostgresPoolLike;
  readonly now?: () => string;
  /** Provisioned runtime roles validate but never execute DDL migrations. */
  readonly migrate?: boolean;
}

export async function openPostgresDatabase(options: OpenPostgresDatabaseOptions): Promise<OpenedPostgresDatabase> {
  const pool = options.pool ?? createPostgresPool(options.config);
  const now = options.now ?? (() => new Date().toISOString());
  let idleClientErrorCount = 0;
  let lastIdleClientErrorAt: string | undefined;
  pool.on?.("error", () => {
    idleClientErrorCount += 1;
    lastIdleClientErrorAt = now();
  });
  try {
    const client = await pool.connect();
    try {
      if (options.migrate === false) {
        await validatePostgresDatabaseSchema(client);
      } else {
        await migratePostgresDatabase(client, now);
      }
      await client.query("SELECT 1 AS healthy");
    } finally {
      client.release();
    }
  } catch (error) {
    await pool.end();
    throw errorWithCause("PostgreSQL startup validation failed.", error);
  }

  let closed = false;
  return {
    documents: createPostgresStructuredDocumentStore(pool, now),
    listActiveSystemSummaries: (organizationId, workspaceId) => listActiveSystemSummaries(pool, organizationId, workspaceId),
    async checkHealth() {
      const startedAt = performance.now();
      const result = await pool.query<{ schema_version: number }>(
        "SELECT COALESCE(MAX(version), 0)::int AS schema_version FROM schema_migrations",
      );
      const schemaVersion = result.rows[0]?.schema_version ?? 0;
      return {
        healthy: schemaVersion === POSTGRES_SCHEMA_VERSION,
        schemaVersion,
        expectedSchemaVersion: POSTGRES_SCHEMA_VERSION,
        queryLatencyMs: Math.max(0, Math.round((performance.now() - startedAt) * 10) / 10),
        pool: {
          total: pool.totalCount,
          idle: pool.idleCount,
          waiting: pool.waitingCount,
          idleClientErrorCount,
          ...(lastIdleClientErrorAt ? { lastIdleClientErrorAt } : {}),
        },
      };
    },
    async close() {
      if (closed) return;
      closed = true;
      await pool.end();
    },
  };
}

export async function validatePostgresDatabaseSchema(
  client: PostgresQueryable,
): Promise<void> {
  const current = await client.query<{ version: number }>(
    "SELECT COALESCE(MAX(version), 0)::int AS version FROM schema_migrations",
  );
  const version = current.rows[0]?.version ?? 0;
  if (version !== POSTGRES_SCHEMA_VERSION) {
    throw new Error(
      `PostgreSQL schema version ${version} does not match supported version ${POSTGRES_SCHEMA_VERSION}.`,
    );
  }
}

export async function migratePostgresDatabase(
  client: PostgresQueryable,
  now: () => string = () => new Date().toISOString(),
): Promise<void> {
  await client.query("BEGIN");
  try {
    await client.query("SELECT pg_advisory_xact_lock($1)", [POSTGRES_MIGRATION_LOCK_KEY]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version integer PRIMARY KEY,
        name text NOT NULL UNIQUE,
        applied_at timestamptz NOT NULL
      )
    `);
    const current = await client.query<{ version: number }>(
      "SELECT COALESCE(MAX(version), 0)::int AS version FROM schema_migrations",
    );
    const version = current.rows[0]?.version ?? 0;
    if (version > POSTGRES_SCHEMA_VERSION) {
      throw new Error(`PostgreSQL schema version ${version} is newer than supported version ${POSTGRES_SCHEMA_VERSION}.`);
    }
    if (version < 1) {
      await client.query(POSTGRES_MIGRATION_0001);
      await client.query(
        "INSERT INTO schema_migrations (version, name, applied_at) VALUES ($1, $2, $3)",
        [1, "create-structured-document-store", now()],
      );
    }
    if (version < 2) {
      await client.query(POSTGRES_MIGRATION_0002);
      await client.query(
        "INSERT INTO schema_migrations (version, name, applied_at) VALUES ($1, $2, $3)",
        [2, "create-organization-document-store-with-rls", now()],
      );
    }
    if (version < 3) {
      await client.query(POSTGRES_MIGRATION_0003);
      await client.query(
        "INSERT INTO schema_migrations (version, name, applied_at) VALUES ($1, $2, $3)",
        [3, "index-workspace-saved-state", now()],
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Preserve the migration failure.
    }
    throw error;
  }
}

async function listActiveSystemSummaries(pool: PostgresPoolLike, organizationId: OrganizationId, workspaceId: WorkspaceId) {
  if (!isOrganizationId(organizationId) || !isWorkspaceId(workspaceId) || transactionContext(pool).getStore())
    throw new Error("The saved-state scope is unavailable.");
  // Workspace IDs are ASCII. '/' ends the prefix and '0' is the next byte.
  // The partial index excludes archived records before applying the row cap.
  return executeOrganizationTransaction(pool, organizationId, async (client) => {
    const result = await client.query(`
      SELECT LEFT(payload_json->>'systemId', 97) AS system_id,
        CASE WHEN jsonb_typeof(payload_json->'revision') = 'number' THEN LEFT(payload_json->>'revision', 24) END AS record_revision,
        LEFT(payload_json->>'currentRevisionId', 161) AS revision_id, LEFT(payload_json->>'status', 17) AS status,
        LEFT(payload_json->>'targetWorkspaceId', 97) AS workspace_id
      FROM organization_documents
      WHERE organization_id = $1 AND namespace = '${SYSTEM_BUILDER_RECORD_NAMESPACE}'
        AND document_key COLLATE "C" >= $2 AND document_key COLLATE "C" < $3
        AND payload_json->>'status' <> 'archived'
      ORDER BY document_key COLLATE "C" LIMIT 129
    `, [organizationId, `${workspaceId}/`, `${workspaceId}0`]);
    return result.rows.map((row) => ({
      systemId: row.system_id as PostgresActiveSystemSummary["systemId"],
      revision: typeof row.record_revision === "string" && /^\d{1,16}$/.test(row.record_revision) ? Number(row.record_revision) : NaN,
      currentRevisionId: (row.revision_id === null ? undefined : row.revision_id) as PostgresActiveSystemSummary["currentRevisionId"],
      status: row.status as PostgresActiveSystemSummary["status"],
      targetWorkspaceId: row.workspace_id as WorkspaceId,
    }));
  });
}

async function executeOrganizationTransaction<T>(pool: PostgresPoolLike, organizationId: OrganizationId,
  work: (client: PostgresQueryable) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let discardClient = false;
  try {
    await client.query("BEGIN");
    await bindPostgresOrganizationContext(client, organizationId);
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { discardClient = true; }
    throw error;
  } finally {
    client.release(discardClient);
  }
}

export function createPostgresStructuredDocumentStore(
  pool: PostgresPoolLike,
  now: () => string = () => new Date().toISOString(),
): StructuredDocumentStore {
  return createStore(pool, now);
}

interface PostgresTransactionOwner {
  readonly client: PostgresQueryable;
  readonly guarded: boolean;
  readonly stableReads: boolean;
  active: boolean;
  pointReadFailed: boolean;
  pointReadError?: unknown;
  readonly documentCache?: ReturnType<typeof createPostgresTransactionDocumentCache>;
  pending: number;
  tail: Promise<void>;
}

type PostgresTransactionPhase = "work" | "admission" | "commit" | "rolled-back";

const transactionContexts = new WeakMap<PostgresPoolLike, AsyncLocalStorage<PostgresTransactionOwner>>();

function transactionContext(pool: PostgresPoolLike): AsyncLocalStorage<PostgresTransactionOwner> {
  let context = transactionContexts.get(pool);
  if (!context) {
    context = new AsyncLocalStorage<PostgresTransactionOwner>();
    transactionContexts.set(pool, context);
  }
  return context;
}

function createStore(
  pool: PostgresPoolLike,
  now: () => string,
  owner?: PostgresTransactionOwner,
  organizationId?: OrganizationId,
): StructuredDocumentStore {
  const context = transactionContext(pool);
  function assertOwner() {
    const current = context.getStore();
    if (owner && (!owner.active || current !== owner)) {
      throw new Error("PostgreSQL transaction owner is not active in this context.");
    }
    if (!owner && current?.guarded) {
      throw new Error("Use the supplied PostgreSQL transaction store for owned operations.");
    }
  }

  function assertOrdinaryOperations() {
    if (owner?.stableReads) throw new Error("A PostgreSQL publication view supports point reads only.");
  }

  const executeScoped = async <T>(work: (active: PostgresQueryable) => Promise<T>, readKey?: string, mutationKey?: string): Promise<T> => {
    assertOwner();
    if (owner) {
      owner.pending += 1;
      // Bind and query as one unit so concurrent derived views cannot replace
      // the transaction-local organization setting between the two statements.
      const result = owner.tail.then(async () => {
        assertOwner();
        if (mutationKey !== undefined) owner.documentCache?.invalidate(mutationKey);
        if (readKey !== undefined) {
          const cached = owner.documentCache?.get(readKey);
          if (cached) return cached as T;
        }
        if (organizationId !== undefined) {
          await bindPostgresOrganizationContext(owner.client, organizationId);
          assertOwner();
        }
        const value = await work(owner.client);
        if (readKey !== undefined && value !== undefined) owner.documentCache?.remember(readKey, value as StructuredDocument);
        return value;
      }).catch((error: unknown) => {
        owner.documentCache?.disable();
        // A rejected statement can release the row locks by aborting the
        // transaction. Preserve that failure even if the policy catches it.
        if (owner.stableReads && !owner.pointReadFailed) {
          owner.pointReadFailed = true;
          owner.pointReadError = error;
        }
        throw error;
      }).finally(() => { owner.pending -= 1; });
      owner.tail = result.then(() => undefined, () => undefined);
      return result;
    }
    if (organizationId === undefined) return work(pool);

    return executeOrganizationTransaction(pool, organizationId, work);
  };

  return {
    organizationId,
    ...(!owner ? {
      runInOwnedTransaction<T>(work: (transaction: StructuredDocumentStore) => Promise<T>, beforeCommit: () => void) {
        return transact(work, beforeCommit);
      },
    } : {}),
    ...(!owner && organizationId === undefined ? {
      async publishWithStableReads(check: (reader: StructuredDocumentStore) => Promise<boolean>, publish: () => boolean) {
        let ready = false;
        let published = false;
        await transact(async reader => {
          ready = await check(reader) === true;
        }, () => {
          if (!ready) return;
          const sent: unknown = publish();
          if (typeof sent !== "boolean") {
            if (sent instanceof Promise) void sent.catch(() => undefined);
            throw new Error("PostgreSQL publication must be synchronous.");
          }
          published = sent;
        }, true);
        return published;
      },
    } : {}),
    forOrganization(requestedOrganizationId) {
      assertOwner();
      assertOrganizationScope(organizationId, requestedOrganizationId);
      return createStore(pool, now, owner, requestedOrganizationId);
    },
    async readDocument<T>(namespace: string, key: string) {
      const lock = owner?.stableReads ? " FOR SHARE NOWAIT" : "";
      const read = (active: PostgresQueryable) => organizationId === undefined
        ? active.query(
          "SELECT namespace, document_key, payload_json, revision, updated_at FROM structured_documents WHERE namespace = $1 AND document_key = $2" + lock,
          [namespace, key],
        )
        : active.query(
          "SELECT namespace, document_key, payload_json, revision, updated_at FROM organization_documents WHERE organization_id = $1 AND namespace = $2 AND document_key = $3" + lock,
          [organizationId, namespace, key],
        );
      // Only ordinary guarded owners memoize. Protected publication, root and
      // unguarded reads retain their original physical query/mapping boundary.
      if (owner?.documentCache) return executeScoped(async active => {
        const result = await read(active);
        return result.rows[0] ? mapDocument<T>(result.rows[0]) : undefined;
      }, postgresDocumentCacheKey(organizationId, namespace, key));
      const result = await executeScoped(read);
      return result.rows[0] ? mapDocument<T>(result.rows[0]) : undefined;
    },
    ...(!owner?.guarded && !owner?.stableReads ? {
      async readDocumentsByKeys<T>(namespace: string, keys: readonly string[]) {
        assertOwner();
        if (typeof namespace !== "string" || !namespace.length || namespace.length > 256 ||
            types.isProxy(keys) || !Array.isArray(keys) || keys.length > MAX_STRUCTURED_DOCUMENT_READ_KEYS) {
          throw new Error("Invalid bounded structured document lookup.");
        }
        const requested: string[] = [];
        for (let index = 0; index < keys.length; index += 1) {
          const key = Object.getOwnPropertyDescriptor(keys, String(index));
          if (!key || !("value" in key) || typeof key.value !== "string" || !key.value.length || key.value.length > 512) {
            throw new Error("Invalid bounded structured document lookup.");
          }
          requested.push(key.value);
        }
        if (!requested.length) return [];
        const rows = (await executeScoped(active => organizationId === undefined
          ? active.query("SELECT namespace, document_key, payload_json, revision, updated_at FROM structured_documents WHERE namespace = $1 AND document_key = ANY($2::text[])", [namespace, requested])
          : active.query("SELECT organization_id, namespace, document_key, payload_json, revision, updated_at FROM organization_documents WHERE organization_id = $1 AND namespace = $2 AND document_key = ANY($3::text[])", [organizationId, namespace, requested]))).rows;
        const wanted = new Set(requested);
        const found = new Map<string, StructuredDocument<T>>();
        if (rows.length > wanted.size) throw new Error("PostgreSQL returned an invalid structured document batch.");
        for (const row of rows) {
          if (row.namespace !== namespace || typeof row.document_key !== "string" ||
              !wanted.has(row.document_key) || found.has(row.document_key) ||
              (organizationId !== undefined && row.organization_id !== organizationId)) {
            throw new Error("PostgreSQL returned an invalid structured document batch.");
          }
          const document = mapDocument<T>(row);
          if ((typeof row.revision === "string" && !/^[1-9][0-9]*$/.test(row.revision)) ||
              !Number.isSafeInteger(document.revision) || document.revision < 1 ||
              !/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}/.test(document.updatedAt) ||
              !Number.isFinite(Date.parse(document.updatedAt))) {
            throw new Error("PostgreSQL returned an invalid structured document batch.");
          }
          found.set(document.key, document);
        }
        return requested.map(key => found.get(key));
      },
    } : {}),

    async listNamespaces() {
      assertOrdinaryOperations();
      const result = await executeScoped((active) => organizationId === undefined
        ? active.query<{ namespace: string }>(
          "SELECT DISTINCT namespace FROM structured_documents ORDER BY namespace",
        )
        : active.query<{ namespace: string }>(
          "SELECT DISTINCT namespace FROM organization_documents WHERE organization_id = $1 ORDER BY namespace",
          [organizationId],
        ));
      if (result.rows.some((row) => typeof row.namespace !== "string")) {
        throw new Error("PostgreSQL returned an invalid structured document namespace.");
      }
      return result.rows.map((row) => row.namespace);
    },
    async listDocuments<T>(namespace: string) {
      assertOrdinaryOperations();
      const result = await executeScoped((active) => organizationId === undefined
        ? active.query(
          "SELECT namespace, document_key, payload_json, revision, updated_at FROM structured_documents WHERE namespace = $1 ORDER BY document_key",
          [namespace],
        )
        : active.query(
          "SELECT namespace, document_key, payload_json, revision, updated_at FROM organization_documents WHERE organization_id = $1 AND namespace = $2 ORDER BY document_key",
          [organizationId, namespace],
        ));
      return result.rows.map((row) => mapDocument<T>(row));
    },
    async writeDocument<T>(namespace: string, key: string, value: T, options: StructuredDocumentWriteOptions = {}) {
      assertOrdinaryOperations();
      const { expectedRevision } = options;
      const updatedAt = options.updatedAt ?? now();
      const payload = cloneStructuredJson(value);
      const result = await executeScoped(async (active) => {
        if (organizationId !== undefined) {
          return expectedRevision === undefined
            ? active.query(`
                INSERT INTO organization_documents (organization_id, namespace, document_key, payload_json, revision, updated_at)
                VALUES ($1, $2, $3, $4::jsonb, 1, $5::timestamptz)
                ON CONFLICT (organization_id, namespace, document_key) DO UPDATE SET
                  payload_json = EXCLUDED.payload_json,
                  revision = organization_documents.revision + 1,
                  updated_at = EXCLUDED.updated_at
                RETURNING namespace, document_key, payload_json, revision, updated_at
              `, [organizationId, namespace, key, JSON.stringify(payload), updatedAt])
            : expectedRevision === 0
              ? active.query(`
                  INSERT INTO organization_documents (organization_id, namespace, document_key, payload_json, revision, updated_at)
                  VALUES ($1, $2, $3, $4::jsonb, 1, $5::timestamptz)
                  ON CONFLICT (organization_id, namespace, document_key) DO NOTHING
                  RETURNING namespace, document_key, payload_json, revision, updated_at
                `, [organizationId, namespace, key, JSON.stringify(payload), updatedAt])
              : active.query(`
                  UPDATE organization_documents
                  SET payload_json = $4::jsonb, revision = revision + 1, updated_at = $5::timestamptz
                  WHERE organization_id = $1 AND namespace = $2 AND document_key = $3 AND revision = $6
                  RETURNING namespace, document_key, payload_json, revision, updated_at
                `, [organizationId, namespace, key, JSON.stringify(payload), updatedAt, expectedRevision]);
        }
        return expectedRevision === undefined
        ? active.query(`
            INSERT INTO structured_documents (namespace, document_key, payload_json, revision, updated_at)
            VALUES ($1, $2, $3::jsonb, 1, $4::timestamptz)
            ON CONFLICT (namespace, document_key) DO UPDATE SET
              payload_json = EXCLUDED.payload_json,
              revision = structured_documents.revision + 1,
              updated_at = EXCLUDED.updated_at
            RETURNING namespace, document_key, payload_json, revision, updated_at
          `, [namespace, key, JSON.stringify(payload), updatedAt])
        : expectedRevision === 0
          ? active.query(`
              INSERT INTO structured_documents (namespace, document_key, payload_json, revision, updated_at)
              VALUES ($1, $2, $3::jsonb, 1, $4::timestamptz)
              ON CONFLICT (namespace, document_key) DO NOTHING
              RETURNING namespace, document_key, payload_json, revision, updated_at
            `, [namespace, key, JSON.stringify(payload), updatedAt])
          : active.query(`
            UPDATE structured_documents
            SET payload_json = $3::jsonb, revision = revision + 1, updated_at = $4::timestamptz
            WHERE namespace = $1 AND document_key = $2 AND revision = $5
            RETURNING namespace, document_key, payload_json, revision, updated_at
          `, [namespace, key, JSON.stringify(payload), updatedAt, expectedRevision]);
      }, undefined, postgresDocumentCacheKey(organizationId, namespace, key));
      if (!result.rows[0]) {
        throw new StructuredDocumentConflictError(namespace, key, expectedRevision ?? 0);
      }
      return mapDocument<T>(result.rows[0]);
    },
    async deleteDocument(namespace: string, key: string, expectedRevision?: number) {
      assertOrdinaryOperations();
      const result = await executeScoped((active) => organizationId === undefined
        ? expectedRevision === undefined
          ? active.query("DELETE FROM structured_documents WHERE namespace = $1 AND document_key = $2 RETURNING revision", [namespace, key])
          : active.query("DELETE FROM structured_documents WHERE namespace = $1 AND document_key = $2 AND revision = $3 RETURNING revision", [namespace, key, expectedRevision])
        : expectedRevision === undefined
          ? active.query("DELETE FROM organization_documents WHERE organization_id = $1 AND namespace = $2 AND document_key = $3 RETURNING revision", [organizationId, namespace, key])
          : active.query("DELETE FROM organization_documents WHERE organization_id = $1 AND namespace = $2 AND document_key = $3 AND revision = $4 RETURNING revision", [organizationId, namespace, key, expectedRevision]),
        undefined, postgresDocumentCacheKey(organizationId, namespace, key));
      if (expectedRevision !== undefined && result.rowCount === 0) {
        throw new StructuredDocumentConflictError(namespace, key, expectedRevision);
      }
      return (result.rowCount ?? 0) === 1;
    },
    async runInTransaction<T>(work: (transaction: StructuredDocumentStore) => Promise<T>) {
      assertOrdinaryOperations();
      assertOwner();
      if (!owner) return transact(work);
      owner.pending += 1;
      try {
        return await work(this);
      } finally {
        owner.pending -= 1;
      }
    },
  };

  async function transact<T>(work: (transaction: StructuredDocumentStore) => Promise<T>, beforeCommit?: () => void,
    stableReads = false): Promise<T> {
    assertOwner();
    if (beforeCommit && context.getStore()) throw new Error("An owned PostgreSQL transaction must start at the root.");

    const attempts = stableReads ? 1 : 4;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      const client = await pool.connect();
      const transaction: PostgresTransactionOwner = { client, guarded: beforeCommit !== undefined, stableReads,
        ...(!stableReads && beforeCommit ? {documentCache: createPostgresTransactionDocumentCache()} : {}),
        active: true, pointReadFailed: false, pending: 0, tail: Promise.resolve() };
      const publicationReadFailed = new Error("A PostgreSQL publication read failed.");
      let began = false;
      const transactionStatus: { phase: PostgresTransactionPhase } = { phase: "work" };
      let discardClient = false;
      try {
        await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
        began = true;
        if (stableReads) await client.query("SET LOCAL lock_timeout = '1000ms'");
        if (organizationId !== undefined) await bindPostgresOrganizationContext(client, organizationId);
        return await context.run(transaction, async () => {
          const result = await work(createStore(pool, now, transaction, organizationId));
          transaction.active = false;
          if (transaction.pending) throw new Error("Unfinished PostgreSQL transaction operations.");
          if (transaction.pointReadFailed) throw publicationReadFailed;
          transactionStatus.phase = "admission";
          const admission: unknown = beforeCommit?.();
          if (admission !== undefined) {
            if (admission instanceof Promise) void admission.catch(() => undefined);
            throw new Error("The PostgreSQL before-commit check must be synchronous.");
          }
          transactionStatus.phase = "commit";
          const commit = await client.query("COMMIT");
          if (commit.command !== "COMMIT") {
            if (commit.command === "ROLLBACK") transactionStatus.phase = "rolled-back";
            throw new Error("PostgreSQL did not commit the transaction.");
          }
          return result;
        });
      } catch (error) {
        transaction.active = false;
        await transaction.tail;
        const failed = transactionStatus.phase;
        const retryable = (failed === "work" || failed === "commit") && isRetryablePostgresTransactionError(error);
        discardClient = !began || (failed === "commit" && !retryable);
        if (began && failed !== "rolled-back") {
          try {
            const rollback = await client.query("ROLLBACK");
            if (rollback.command !== "ROLLBACK") throw new Error("PostgreSQL did not acknowledge rollback.");
          } catch {
            discardClient = true;
            if (beforeCommit) throw new Error("The owned PostgreSQL transaction rollback could not be confirmed.");
            throw error;
          }
        }
        if (failed === "commit" && !retryable) throw new Error("The PostgreSQL transaction commit could not be confirmed.");
        // Classify only the original point-read failure before admission/send,
        // after acknowledged rollback. Never repeat stable checks or sends.
        if (stableReads && failed === "work" && !transaction.pending && transaction.pointReadFailed &&
            (error === transaction.pointReadError || error === publicationReadFailed) && isPostgresPointReadContention(transaction.pointReadError))
          throw new StructuredDocumentPublicationUnavailableError();
        if (!retryable || attempt === attempts) throw error;
      } finally {
        transaction.active = false;
        transaction.documentCache?.disable();
        client.release(discardClient);
      }
    }
    throw new Error("PostgreSQL transaction retry loop ended unexpectedly.");
  }
}

export async function bindPostgresOrganizationContext(
  queryable: PostgresQueryable,
  organizationId: OrganizationId,
): Promise<void> {
  await queryable.query("SELECT set_config('app.organization_id', $1, true)", [organizationId]);
}

function assertOrganizationScope(
  currentOrganizationId: OrganizationId | undefined,
  requestedOrganizationId: OrganizationId,
): void {
  if (currentOrganizationId !== undefined && currentOrganizationId !== requestedOrganizationId) {
    throw new Error("An organization-scoped document store cannot change organization scope.");
  }
}

export function isRetryablePostgresTransactionError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: unknown }).code;
  return code === "40001" || code === "40P01";
}

function isPostgresPointReadContention(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as {code?: unknown}).code;
  return code === "40001" || code === "55P03";
}

function mapDocument<T>(row: Record<string, unknown>): StructuredDocument<T> {
  if (
    typeof row.namespace !== "string" ||
    typeof row.document_key !== "string" ||
    row.payload_json === undefined ||
    (typeof row.revision !== "number" && typeof row.revision !== "string") ||
    !(typeof row.updated_at === "string" || row.updated_at instanceof Date)
  ) {
    throw new Error("PostgreSQL returned an invalid structured document row.");
  }
  return {
    namespace: row.namespace,
    key: row.document_key,
    value: (typeof row.payload_json === "string" ? JSON.parse(row.payload_json) : row.payload_json) as T,
    revision: Number(row.revision),
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
  };
}

function errorWithCause(message: string, cause: unknown): Error {
  const error = new Error(message) as Error & { cause?: unknown };
  error.cause = cause;
  return error;
}
