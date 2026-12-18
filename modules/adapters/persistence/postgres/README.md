> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

# PostgreSQL Persistence

PostgreSQL is the structured persistence target for campus, corporate, and cloud
server deployment shapes. This family owns the bounded `pg` pool, TLS and timeout
configuration, startup validation, advisory-locked migrations, transactional
JSONB document implementation, schema-v2 organization keys, forced row-level
security with transaction-local tenant binding, optimistic revisions, Serializable transaction
retry, transactionally consistent portable export, sanitized health/readiness data, and graceful drain behind existing
application ports.

An owned transaction pins authorization reads and writes to one Serializable
client through a synchronous check immediately before commit. It orders each
organization binding with its query and fences old transaction views at exit or
retry. A missing commit acknowledgment or unconfirmed rollback discards the
client. Headless authoring can reconcile an uncertain reply with the same
operation identity and key.

Ordinary guarded owners keep a private queue-local memo of existing document
rows, keyed by exact organization/platform partition, namespace and key. Every
lookup, fill and write/delete invalidation stays in the original pending-operation
queue. Callers receive detached copies; policies, clocks and audit decisions still
run on every invocation. The memo holds at most 64 entries and 2 MiB of conservatively
charged data. Deep, large or active values skip it; capacity evicts entries rather
than denying a read. Queued errors and owner exit disable/clear it, and retries create
fresh maps. Unowned, unguarded and protected publication reads remain uncached.
Query-count tests establish fewer duplicate reads; actual lifecycle latency must
be measured separately on the owning environment.

Trusted built-in asset readiness can read up to 32 exact document keys per
query through the existing transaction and organization scope. The result
preserves request order and rejects unexpected rows. Each readiness check
reads current records. Publication transactions still expose only individual
point reads.

PostgreSQL can also hold the exact permission and approval rows used to send
an already committed plan result. The publication transaction uses point reads
with shared row locks, refuses a conflicting row immediately, and never repeats
the send. The publication view cannot write or list records.
Known point-read contention before sending is reported as temporary publication
unavailability only after confirmed rollback. Swallowed read errors still abort
publication. Callback errors, unknown failures, and post-send commit or cleanup
uncertainty do not acquire that classification. No stable transaction is retried.

Schema version 3 adds a partial index over active System Builder records by
organization and workspace key range. The managed snapshot query projects only
saved identifiers, revision and status, returning at most 129 summaries. The
extra row identifies an over-limit snapshot without loading remaining records.

The pool installs an idle-client error listener so an EventEmitter `error` does
not become an unhandled process failure. Only a counter and timestamp enter
health; raw driver error content remains private.

Explicit managed deployment shapes select this adapter before API registration
and run the rollback-preserving legacy import. A selected PostgreSQL target never
falls back to JSON. The live integration test requires `TEST_POSTGRES_URL`. CI
runs it continuously against a health-checked disposable PostgreSQL 18 service,
including concurrent migration startup, transactional rollback, revision,
multi-pool atomic mutation, isolation, and health behavior. Operator qualification must still repeat it
against the owning environment's PostgreSQL service and TLS boundary.
Connection strings, credentials, SQL, pools, transactions, and driver errors must
remain within composition and adapter boundaries.

The default managed placement is pooled. Premium dedicated placement rejects
every organization except its configured id before persistence. The runtime
database role must not own the organization table, be a superuser, or have
`BYPASSRLS`; deployment qualification must use separately controlled migration,
runtime, and backup roles. Existing platform/legacy records are never assigned
by startup.

Published-system data uses the sibling `system-runtime` provisioner. It derives
non-semantic database and role names from an opaque instance id, creates one
physical database and login role per instance, revokes public connect, and gives
the runtime role only the schema/data privileges needed by runtime repositories.
Runtime roles never migrate schema and have no superuser, database, role,
replication, bypass-RLS, ownership, or foreign-database authority. The live
PostgreSQL 18 command qualifies physical separation, migration persistence, and
the denial of foreign connect plus database/role/schema DDL.
