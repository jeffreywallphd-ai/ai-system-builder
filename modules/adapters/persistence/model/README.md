# Private Model storage-budget persistence

## Original download registration metadata

Optional `readModelDownloadRegistrationSelection` reads only recorded Model
metadata. It binds workspace, provider, Model ID, resolved record ID and the full
normalized record revision, or explicit absence. Duplicate selected records and
unknown revisions refuse. It performs no discovery or runtime initialization.

`registerDownloadedModelIfCurrent` captures bounded passive input and original
control methods before waits. It requires the existing root-owned transaction and
readonly domain-policy factory. The existing `validationPlatform` and
`validationPolicyContext` configuration also supplies this Model mutation boundary;
the field names remain compatible with existing hosts. The exact organization
partition, current domain permission and original record/absence are checked in
the same transaction. Revocation, queued changes, active objects, replaced
controls and unsupported guarded storage cannot write.

Legacy registration uses the same pure record builder and retains its existing
behavior. No caller is activated by this optional component. It grants no Model
bytes, file isolation, download, runtime, publication or parent qualification.

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

`createStructuredTrainingStorageBudget` implements the typed application Model
budget port with the existing host-selected platform transaction store. It is
unused by default. Require a genuine root `runInOwnedTransaction`, explicit pool
and profile identity, and byte/count limits for the aggregate, organization and
principal. The same pool must use one authoritative store across every producer.
There is no JSON, request-context or organization-wrapper fallback.

The adapter does not provision a pool. Missing or malformed accounting, a changed
policy, inconsistent totals or a counter-only reset refuse admission. An already
provisioned `model/training/storage-budget/pools-v1` row starts at revision one,
with schema `training-storage-budget-pool-v1`, a SHA-256 policy digest, zero
`reservedBytes`/`reservationCount` and an empty `organizations` array. The policy
digest uses UTF-8 JSON with the explicit fields in the exported policy interface
order. Only one acknowledged reservation advances both count and revision.
Fixture provisioning is synthetic; this record shape grants no physical authority.

One root-owned transaction reads current authorization, then accesses only the
exact captured organization partition for the original reservation. It reserves
the declared ceiling for all five roles, updates bounded aggregate/organization/
principal counters and inserts the private reservation atomically. Policy and
request values are detached before waits. Serializable retries use fresh local
data and no external effects. The synchronous currentness check must pass before
commit and before returning a new grant. Private records contain digests and
limits, not model/dataset bytes, paths, credentials or raw principal names.

An existing original reservation, lost commit response, unavailable rollback or
withdrawn caller never supplies a replacement grant. There is no expiry,
initialization, release-by-ID, adoption or cleanup callback. Debits stay retained.
Actual finite SQLite close/reopen is feature evidence; live managed PostgreSQL
and physical host qualification remain separate.

A valid database snapshot does not prove that it is current or that physical
content has no other owner. The adapter cannot detect a whole valid database
rollback. Trusted host provisioning must establish the authoritative pool,
protected provenance and anti-rollback/recovery boundary before activation.
Native file fences, readiness, original pending-operation custody, actual cleanup
and credit, parent/crash result protection and permanent retirement remain pending.
Do not configure the producer from this component's local tests.

The fixed catalog route runs this full feature suite and its existing Model
registry, transaction and organization-wrapper neighbors, plus types. Only the complete known source
set qualifies for that route; unsupported/mixed/missing roots keep generic
discovery. An explicit general controller request still runs the general suite.
The fixed feature test runs as a Node program so executor-added `--affected`
metadata remains program arguments. Related suites retain their own `node --test`
command. Executor-level positive and intentional-failure checks verify that tests
really execute and a failed direct `node:test` cannot produce a passing receipt.

## Original structural-validation record finalization

`readModelValidationSelection` reads persisted metadata without model discovery.
It returns the normalized record and an opaque SHA-256 revision of that complete
record. This catches edits with identical timestamps. It proves no model bytes,
file ownership, protected storage, authority or anti-rollback property.

The private `applyValidationResultIfCurrent` takes a bounded passive validation
result plus separate original executable control. It snapshots data and control
methods before waits, compares the exact workspace/Model record revision inside
the mutation, and changes validation fields only. Existing unrelated fields and
metadata remain. The same original control reaches the optional shared document
fences: JSON publication checks it after temporary-file close and before each
rename attempt; DB publication requires the original owned transaction and its
commit check. No ordinary transaction fallback is permitted for a guarded write.
A missing owned provider or authority that cannot run in the selected transaction
refuses the new private path. Host composition must supply those owners; this
component does not upgrade an organization wrapper or activate a host.

Ordinary Model persistence remains unchanged. The optional validation core retains
an entered unknown write instead of retrying it, while preserving a returned
write result before fresh publication checks. Qualification uses synthetic Model
records and both file and in-memory transaction implementations. It supplies no
actual model, accuracy, host, global automation, restart or parent qualification.

The optional captured `validationPolicyContext` factory translates that readonly
transaction reader into the existing typed `readWorkspace` and workspace
operation-authorization ports. Application callbacks receive only
`ModelValidationPolicyContext`, never a database or transaction. Both original
and configured-legacy writers forward it to the captured policy. The factory,
port methods and receivers stay fixed; returned domain capabilities expire after
the authorization attempt and unfinished domain operations are drained/refused.
A stored permission change queued ahead of the write is checked in that actual
transaction. Host factories must bind the original actor/organization and target;
the factory itself is not a permission grant. No ambient-store reentry or writable
reader is provided. Actual Desktop/Managed composition remains unqualified.

Desktop validation may supply a private `validationPlatform`: its original
platform owner and the exact organization already selected by this registry.
Only guarded validation writes use it. The whole-record comparison and update
remain in that organization; policy point reads use the same root-owned attempt.
Mismatched organization, substituted configuration and missing original owned
transaction deny. Ordinary Model writes and file compatibility retain their
existing placement. Actual Model execution and global admission remain separate.
