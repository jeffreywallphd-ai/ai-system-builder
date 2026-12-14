# Persistence and Storage

Exact generated-image import proposals reuse the existing platform-owned plan
review records and bounded canonical JSON encoding. They have an independent
trusted opt-in and original import-source metadata validator. Both popup and
authenticated-chat decisions retain whole-plan/each-change, actor/client/host/
workspace, revision, expiry, policy and execution-fence rules. The source validator
checks only original prepared facts within the supplied owning transaction; no
file read, hash, model or runtime effect is permitted inside retryable metadata
work. Captured import configuration remains current through actual precommit and
publication. New source failures prevent grants without blocking authorized safe
revocation. Existing generation and ordinary approval behavior is preserved.
Approval supplies no byte/task proof or image-library write. Generic execution
and Model permission readers refuse import until its separate original owner is
composed. Core/SQLite approval tests do not qualify PostgreSQL or installed hosts.

Image controls reread the exact accepted task/plan/acceptance indexes in the
existing organization-owned transaction and apply fresh action-specific policy.
No runtime call runs inside that retryable transaction. Retained original task
capabilities remain private in memory and bounded by the existing 1024-task
image-owner ceiling, including uncertain slots; no ownership is evicted for
capacity. Cancellation replay and uncertain-control annotations use weak keys
for those same original capabilities. They neither replace durable history nor
allow task adoption when a capability is missing after restart. No new storage
service, directory protection, persistent prompt or cleanup record is added.

Private Headless image attempts use the existing structured platform transaction
and organization partition. Separate bounded task, plan, acceptance and count
namespaces record only exact approved input digests and causal task identity.
Issue is atomic and returns a continuation only to that new original call.
Expected revisions and matching point indexes prevent duplicate issue, foreign
replacement and adoption of unknown attempts. The existing per-client/workspace
receipt ceiling is retained without pruning history. Accepted rows may be
replayed as history after restart; they are never native/runtime authority.
Prompt text, paths, bytes and completion/cleanup booleans are absent. Original
approval fences and current metadata policy remain in the real transaction;
file/runtime I/O stays outside retryable callbacks. No new storage service,
physical quota or native protection boundary follows from these records.

- Status: current
- Related decisions: `docs/adr/ADR-0004-persistence-and-storage-separation.md`, `docs/adr/ADR-0025-deployment-shaped-structured-persistence.md`, `docs/adr/ADR-0026-local-sqlite-runtime.md`, `docs/adr/ADR-0027-managed-postgresql-runtime.md`, `docs/adr/ADR-0028-atomic-structured-document-mutations.md`, `docs/adr/ADR-0029-organization-tenancy-identity-and-authorization.md`, `docs/adr/ADR-0039-dedicated-system-runtime-data-plane.md`, `docs/adr/ADR-0040-immutable-dataset-versions-lineage-and-publication.md`
- Verification: `docs/architecture/architecture-verification.md`

## Asset Kernel relationship

The Asset Kernel is the semantic composition model for reusable building blocks. Persistence and storage remain separate lower-level architecture concerns. Asset metadata may be persisted as structured records for asset definitions, instances, bindings, compositions, lifecycle, and provenance; binary/content payloads remain storage concerns. The current Asset Kernel persistence stack uses typed local repository adapters over the active host's structured-document seam, while retaining its schema-versioned JSON layout only for unshaped development compatibility and explicit legacy import. Descriptor-only resource-backed mapping/view helpers remain separate. View bodies and version history remain separate; the private image/output identity index described below is the narrow ADR-0043 addition.

Resource-backed assets should reference artifact/resource storage identities instead of embedding raw file paths or bytes in asset metadata. Generated outputs produced by runtime tasks become reusable only after finalization/registration as artifacts or resource-backed assets. Hugging Face repository objects remain external repository objects until registered/imported as resource-backed assets. Existing artifact, model, dataset, and image concepts should not be renamed during Asset Kernel contract baseline.

## Core distinction

Structured operations on one in-memory root or SQLite connection share FIFO
ownership across platform and organization wrappers. An async transaction holds
ownership through commit/rollback, so outside reads wait for committed state and
outside writes cannot be lost with another callback's rollback or snapshot commit.
Caller values and revision options are detached before queue waits. Callback and
derived transaction stores are valid only in their owning async context and expire
on exit; nested work uses that same supplied store. Root reentry from the callback
denies explicitly. Transaction callbacks must not perform I/O through captured root
repositories. PostgreSQL retains its separate-client Serializable transaction and
bounded retry policy. Its owned transactions keep platform policy reads and
organization document operations on a single client and require a synchronous
admission check before commit. Scoped operations pair each organization binding
with its query. Transaction views expire when the callback ends. A missing
commit acknowledgment or unconfirmed rollback retires that checked-out client.
Live managed qualification remains separate.
If SQLite rollback cannot be confirmed, all wrappers and queued operations on
that connection deny further access. The original callback error is preserved;
no automatic reset can admit work into the unfinished transaction.

`ai-system-builder` treats **persistence** and **storage** as separate architecture concerns.

- **Persistence**: structured, durable application records and relational/queryable state.
- **Storage**: a thin shared foundation plus specialized storage families for artifact content and provider/repository-backed material.

This distinction is required even when both end up on the same machine or disk.

## Storage adapters as a broad architectural category

Storage in this repository is a broad adapter category, not one flat contract shape.

- `modules/adapters/storage/` is the umbrella area for storage adapter families.
- Storage may contain multiple specialized contract families and implementation families.
- Shared storage principles still apply (explicit boundaries, adapter-owned infrastructure details, transport/path neutrality at public contracts).
- Specialization is expected when semantics differ materially.

### Specialized storage families (direction)

At minimum, storage distinguishes two contract families over a shared foundation (`StorageKind`, `StorageProviderId`, and `StorageBackingReference`):

- **artifact-object storage adapters**
  - centered on artifact keys, bytes, checksums, and artifact metadata (`ArtifactObjectStorageLocator` and store/retrieve/has/delete key-object operations),
  - represented today by key-based artifact storage contracts and filesystem-backed implementations.
- **artifact-repo storage adapters**
  - centered on provider/repo identity, revision/version semantics, remote visibility/access semantics, and provider-native publish/import behavior,
  - valid storage adapters even though they are not simple key/blob stores.

Repo-backed storage is still storage.
It must not be collapsed into persistence-record concerns and should not be flattened into the same contract shape as artifact/object key-byte operations.

## Deployment-shaped persistence targets

Structured records use a deployment-specific database target:

| Deployment shape          | Default adapter | Required access boundary |
| ------------------------- | --------------- | ------------------------ |
| Local desktop/application | SQLite          | Embedded and single-host |
| Campus server             | PostgreSQL      | Client/server            |
| Corporate server          | PostgreSQL      | Client/server            |
| Cloud                     | PostgreSQL      | Client/server            |

`modules/contracts/config` owns the finite deployment-shape vocabulary and the
default target mapping. It describes deployment intent; it does not by itself
select an active runtime adapter. Host composition remains responsible for
loading environment-specific configuration and selecting an implemented adapter.

### Local SQLite policy

The local database belongs at
`<desktop-app-data>/persistence/ai-system-builder.sqlite3`. This path is adapter
configuration, never a public contract or diagnostic. Artifact storage and
runtime roots remain separate sibling concerns.

Every local SQLite connection must enable WAL journaling, full synchronous
durability, foreign-key enforcement, and a finite busy timeout. WAL supports
concurrent readers with a single writer but requires all database access to stay
on the same host. Do not place the database or its WAL sidecars on a network
filesystem, synchronize them as ordinary live files, or use SQLite as the shared
database for campus, corporate, or cloud deployments.

Live backup must use the selected driver's online backup facility (or a
transactionally equivalent database-aware snapshot), with restore verification.
Copying only an open `.sqlite3` file is not an accepted backup procedure because
committed state may also be present in WAL sidecars.

### Shared PostgreSQL policy

Campus, corporate, and cloud hosts use PostgreSQL for structured records. The
server owns connection lifecycle, health, and adapter selection; credentials and
connection material enter only through secret/environment configuration at the
composition boundary. Application/domain modules must not receive connection
strings, pools, transactions, SQL, or driver errors.

The managed System Builder snapshot selects only saved identifiers, revision,
status and workspace from a single organization/workspace key range. Schema v3
indexes active records in that range. The SQL returns at most 129 rows so the
application can identify a result over its 128-system cap before projection.

Backup method, recovery objective, replication, failover, tenant layout, and
retention vary by managed environment and require explicit operational decisions.
Selecting PostgreSQL does not claim those capabilities are already implemented.

### Organization partitioning and placement

Managed structured persistence defaults to pooled organization tenancy. Schema
version 2 keeps platform/legacy records in `structured_documents` and stores
organization-owned records in `organization_documents`, keyed by organization,
namespace, and document key. SQLite implements the same explicit logical
partition for local mode. PostgreSQL additionally enables and forces row-level
security, with visibility and writes tied to transaction-local
`app.organization_id`. Adapters include explicit organization predicates and
bind the setting on a checked-out transaction. Missing request context never
falls back to platform records.

Premium dedicated placement accepts exactly one configured organization before
persistence or storage access. It uses the same schema, contracts, migrations,
and release as pooled placement. Existing records are never assigned during
ordinary startup; use the fingerprinted assignment procedure in the operations
runbook.

Managed filesystem artifact adapters preserve contract-level logical keys while
deriving a physical `organizations/<organization-id>/...` prefix from the
authenticated request scope. The prefix is adapter-owned and cannot be supplied
by callers. Object reads, writes, existence checks, deletes, generated-image
finalization, and unregistered-file access fail closed without organization
context. A future external object-service adapter must preserve those ownership
semantics rather than expose provider bucket/key construction to use cases.

### Dedicated published-system runtime data plane

Published-system operational data is distinct from the platform control plane.
Deployment, release, lifecycle, placement, and audit records remain in the
active platform database and contain only opaque runtime-instance and binding
identities. Conversation and system-owned repositories are created from the
exact runtime database session after organization, workspace, deployment,
release, lifecycle, binding, schema, and health validation.

Desktop stores each runtime instance in a contained host-derived SQLite file at
`<desktop-app-data>/runtime-data/instances/<opaque-id>/persistence/runtime.sqlite3`.
Managed hosts provision one non-semantic PostgreSQL database name and one
least-privilege login role per instance. The provisioner owns database/schema
creation and migration; the runtime role receives only connect plus required
schema/data privileges and cannot provision or connect to another instance.

Stop releases handles but preserves data. A compatible upgrade may reuse a
stopped instance only through explicit migration, health validation, and a new
exact deployment/release binding. A clone or separate installation receives a
new database. Uninstall retains data; deletion is separate, retained-state only,
and requires exact confirmation. Missing storage never falls back to a new blank
database. Managed backup/restore remains unavailable until a platform recovery
adapter is configured and qualified.

### Database portability and migrations

- Repository ports and record contracts define semantic behavior independent of
  a database engine.
- SQLite and PostgreSQL adapters may use engine-specific SQL and migrations; do
  not leak dialect compromises into application contracts.
- Every database maintains a monotonic migration ledger. Schema migration runs
  before repository activation, under an exclusive migration lock appropriate to
  the engine, and fails startup safely when the schema is newer than the binary.
- Each record family needs round-trip, malformed-data, constraint, workspace
  isolation, transaction, and concurrency coverage against every supported
  database adapter.
- Schema changes that remove or reinterpret data require an export/rollback plan
  and explicit approval; application startup must not perform an unbounded or
  destructive conversion silently.
- Both active database adapters expose a deterministic, transactionally
  consistent NDJSON export with a versioned manifest, document count, and digest.
  This is a portability/inspection artifact, not a replacement for engine-native
  disaster-recovery backup.

### Atomic mutation and retry policy

Database-backed repository collection changes use revision compare-and-swap,
including insert-if-absent revision `0`, so independent server processes cannot
silently replace an entire collection with a stale copy. Repository adapters
must use record-store mutation methods; a fitness test rejects direct collection
writes from repository factories. Mutation callbacks are pure computation and
may be re-evaluated after a conflict. The default conflict budget is bounded at
64 attempts.

PostgreSQL application transactions run at Serializable isolation and retry the
complete callback, up to four attempts, for serialization failure (`40001`) and
deadlock detected (`40P01`). JSON compatibility mode serializes same-file
mutations only within one Node process and is not valid shared-server
persistence. These mechanics prevent collection-wide lost updates; they do not
invent domain merge rules for two writers replacing the same logical record.

Dataset-version repositories specialize this rule with insert-only immutable
records. Dataset bytes and generated documentation remain in artifact storage;
the structured record contains bounded metadata and exact digests. Finalization
writes and validates artifacts first and inserts the version record last, so a
reader cannot observe a partial version. Publication evidence is a separate
append-only namespace and requires an existing version. These semantics do not
claim a distributed transaction across structured persistence, artifact storage,
and external providers.

### Operational boundary

The server publishes process-only liveness separately from dependency-aware
readiness. Readiness combines database schema/query/pool state with artifact-root
access/capacity and sanitizes all failures. Production server shapes require
managed OIDC over HTTPS and drain their pool on restart, SIGINT, or SIGTERM.
Shape profiles and deployment templates are under `config/environments/server`
and `deployments/server`; the compatibility, backup/restore, rollout, and
qualification rules are in `docs/operations`. ADR-0029 decides organization
tenancy and placement. The templates do not decide retention, RPO/RTO, HA, or
the external object-service provider.

### JSON adapter transition

Desktop composition now opens and migrates SQLite before IPC registration,
inventories only allowlisted legacy JSON/NDJSON structured-data families, retains
a rollback copy, imports and reconciles in one transaction, records an activation
marker, and then routes typed repositories to SQLite. Once marked, changed JSON is
treated as divergent state and startup fails; there is no automatic fallback or
dual write. Explicit campus, corporate, and cloud server shapes now select the
PostgreSQL implementation and same import seam before API registration. An
unshaped non-production server remains a named JSON compatibility mode for local
development; production requires an explicit deployment shape.

## Shared persistence contract baseline

The shared persistence contract vocabulary under `modules/contracts/persistence` is intentionally:

- record-oriented (structured durable data references and operation scope),
- result-oriented (persistence operation envelope with shared success/failure semantics),
- identity-explicit (record references by logical type plus stable record id),
- implementation-neutral (no ORM, SQL builder, or driver-specific contract leakage).

Persistence family invariants:

- persistence operations must use shared operation identity format (`lowercase.dot.segments`),
- persistence record references normalize record identity (`recordType`, `id`) at creation boundaries,
- operation identity remains transport-neutral (no API/IPC namespace leakage),
- when a persistence result/error includes a `record`, the operation must target that record type (`<recordType>.<action>[.<qualifier>...]`).
- persistence family barrels should export persistence-only surfaces so consumers get a predictable family boundary.
- application persistence ports should stay record-oriented and operation-aware (not generic CRUD bags) and should depend on persistence contracts, not adapter-native query APIs.

This permits deployment-shaped database adapters without coupling
application/domain boundaries to SQLite- or PostgreSQL-specific APIs.

### Asset Kernel local record adapter checkpoint

`modules/adapters/persistence/asset` provides the current local Asset Kernel persistence adapter. It stores JSON-compatible `AssetDefinition`, `AssetInstance`, `AssetComposition`, and `AssetBinding` records through the active host's structured-document store. Its compatibility/legacy layout remains `asset-kernel/manifest.json`, `definitions.json`, `instances.json`, `compositions.json`, and `bindings.json`; the manifest uses `schemaVersion: 1` and `storeKind: "asset-kernel-local-store"`. The adapter implements application repository ports and remains infrastructure-only: it does not own Asset Kernel validation, business rules, host composition, API/IPC/UI exposure, resource-backed mapping helpers, artifact/object storage, workflow execution, graph execution, runtime readiness, prompt assembly, embeddings, or AI-generated context.

The local adapter persists records and references only. It must not embed raw file/blob bytes, generated model/image/dataset payload bytes, secrets, environment values, local filesystem handles, or adapter-native paths in asset records or public errors. Durable view-body persistence and general persistence-to-storage linkage remain deferred; private image/output public identity indexes do not store view bodies or resource content.

### Workspace local persistence checkpoint

Workspace application repository ports and local persistence adapters store workspace records/indexes, active workspace selection, and workspace system-pack activation records through the active structured-document store. The compatibility/legacy layout remains `workspaces/index.json`, `workspaces/active-workspace.json`, `workspaces/<workspaceId>/workspace.json`, and `workspaces/<workspaceId>/activations/system-packs.json`. This adapter stores records and references only: active workspace selection is a persisted preference/read model rather than global application-service state, and system-pack activations reference packs by id/version such as `system.foundation@1.0.0` without installing, copying, embedding, or mutating pack manifests, assets, or definitions. Workspace record save and activation save are create-or-replace seams; workspace record update and activation update are existing-record-only and must not create missing records.

Workspace persistence must avoid raw local path leakage in public errors/read models. Workspace creation writes only through workspace ports, validates display names, generates safe workspace IDs, persists workspace records, may persist active workspace selection only when explicitly requested, and may create a reference-only `system.foundation@1.0.0` activation record. UI-created workspaces must be backend-resolvable workspace records, active workspace selection remains a persisted preference/read model rather than global mutable application-service state, and the System Foundation checkbox persists a reference-only activation. Workspace persistence does not add pack import/export/install UI or collaboration behavior.

## What belongs in persistence

Examples:

- primary entities and aggregate state,
- references, relationships, and lifecycle metadata,
- job/task state records,
- audit metadata designed for structured querying.

System deployment uses database-neutral structured namespaces scoped by
organization and workspace for deployments, runs, and bounded audit entries.
Optimistic revisions protect lifecycle transitions. These mutable operational
records reference immutable `SystemRelease` identities and digests; they do not
embed release artifacts, secrets, host paths, provider payloads, or runner
output. SQLite and PostgreSQL therefore share semantics while physical release
artifacts remain behind the system-build artifact storage port.

These concerns belong behind persistence ports/contracts and adapters (for example in `modules/adapters/persistence/`).

## What belongs in storage

Examples:

- uploaded files,
- generated artifacts (reports, exports, model outputs),
- images/media/binary payloads,
- temporary workspace material,
- cache-like files or staging artifacts.
- provider-backed repository artifacts and package-like content where provider/repo identity and revision/publication semantics are part of storage behavior.

These concerns belong behind storage ports/contracts and adapters (for example in `modules/adapters/storage/`) with contract families matched to semantics.

## Desktop and server physical mapping

Physical location can vary by host mode:

- Desktop local structured persistence targets a SQLite database under the
  desktop application-data persistence root.
- Desktop mode may store artifacts under OS-specific app data locations.
- Campus, corporate, and cloud server structured persistence targets PostgreSQL;
  the database is reached through a configured client/server connection rather
  than a shared SQLite file.
- Server mode may store artifacts in configured file paths, mounted volumes, or object/blob services.
- Server or hybrid compositions may also include repo-backed providers where the primary storage identity is provider/repository/revision rather than local filesystem path.
- For the current server app, the default filesystem storage root is resolved from the server app/module location so
  it is deterministic and not launch-`cwd` dependent; `SERVER_STORAGE_ROOT` remains the explicit override.

Important: physical location choice does **not** remove the architectural need for storage abstraction.

## Why this separation matters

Without this separation, teams tend to:

- bury file/blob behavior in host lifecycle code,
- hide artifact handling in runtime adapters,
- mix relational and file semantics in one unreliable abstraction,
- make migration, backup, and operational policies harder to reason about.

Separate boundaries keep policies clear and change safer.

## Boundary guidance

- Application/domain should define what must be persisted or stored, not how.
- Persistence adapters implement structured record behavior.
- Storage adapters implement storage-family behavior (artifact/object, repo-backed, and future specializations as needed).
- Hosts choose concrete adapter wiring per deployment mode.

## Shared storage contract baseline

The shared storage contract vocabulary under `modules/contracts/storage` is intentionally thin and family-neutral:

- identity primitives (`StorageKind`, `StorageProviderId`),
- thin backing references (`StorageBackingReference`),
- explicit linkage between internal artifacts and concrete backings (`ArtifactStorageBinding`).

The shared baseline does not force every storage family into one request/response shape.

Specialized storage families then define their own operation contracts:

- **artifact-object storage** keeps key/blob/object semantics (`store`/`retrieve`/`has`/`delete` with storage-key descriptors),
- **artifact-repo storage** keeps provider/repository/revision/path semantics (`store/retrieve/has artifact in repo`).

Storage family invariants:

1. Shared foundation remains thin and generic rather than object-storage-specific.
2. Artifact-object and artifact-repo are peer first-class families.
3. Object-family contracts stay key/blob oriented without repo/provider fields.
4. Repo-family contracts stay provider/repository/revision/path oriented without key/blob flattening.
5. Storage family barrels export storage-only surfaces so family boundaries remain explicit and mechanically discoverable.

This keeps storage responsibilities explicit and separate from persistence-record modeling.

## Asset Kernel local persistence and resource-backed mapping boundary

- Asset Kernel contract baseline local Asset Kernel persistence is record storage for definitions, instances, compositions, and bindings only. Its text filtering is simple deterministic substring matching over selected saved record values.
- The local store manifest validates the current schema version, store kind, and basic timestamp shape on read; no migration framework or schema upgrade behavior is implemented.
- Asset persistence is a JSON-compatible durable boundary. Non-JSON record values such as functions, symbols, undefined values, non-finite numbers, Dates, buffers/streams, class instances, and circular references are rejected before write.
- Resource-backed mapping remains a pure application-layer contract mapper. External repository `objectPath` values stay provider metadata on `AssetExternalRepositoryObjectReference` and must not be promoted into canonical asset ids. Internal backing ids and `asset-resource-backing` references are sanitized mapping identifiers, not local paths, URLs, or provider-native object paths.
- This checkpoint adds no API/IPC/UI wiring, resource-byte storage, runtime/workflow/graph execution, prompt assembly, embeddings, AI-generated context, or automatic composition behavior.

## Repo-backed storage direction (current + next)

Repo-backed providers are a valid storage class under the storage adapter category.

### Implemented first provider slice

- **Hugging Face** is now the first concrete `artifact-repo` provider adapter implementation.
- The generic family remains provider-neutral (`ArtifactRepoStoragePort` + repo request/result contracts).
- A provider-neutral composition seam dispatches by `target.provider`; Hugging Face is currently one registered provider.
- Initial operations implemented: `hasArtifactInRepo`, `storeArtifactInRepo`, `retrieveArtifactFromRepo`.
- Published/re-check verification metadata is persisted on `ArtifactStorageBinding.backing.verification` (`exists`, `verifiedAt`) for durable read-side status.

### Auth and configuration (minimal by design)

- Token can be provided explicitly at composition boundary.
- Fallback env vars: `HF_TOKEN`, then `HUGGING_FACE_TOKEN`.
- Auth handling remains isolated to the provider adapter boundary.

### Practical constraints for this first slice

- This is intentionally a narrow vertical slice, not full provider lifecycle management.
- Upload path support can vary by provider/repo configuration; behavior should be treated as adapter-level and validated per deployment environment.
- Provider-native repository browsing/viewing semantics may exist, but they do not define internal system artifact-browser contracts.

## Ingestion and staged artifact semantic layer

The repository now treats ingestion/staged-artifact as the canonical semantic layer for inbound content.

- Storage is the artifact capability for bytes + key + adapter mapping.
- Ingestion is the semantic intake layer for staged artifacts.
- Artifact is the canonical ELT-side term for stored/flowing data objects.
- Asset terminology is reserved for composable system parts and larger built systems, not ELT-side data/blob/file material.
- Ingestion contracts provide a transport-neutral staged artifact descriptor with intake metadata (source kind, media type, size/checksum, original name when applicable).

This keeps storage generic while preventing image-only/file-only semantic drift in higher-level intake contracts.

Current implementation note:

- Image upload is the active vertical slice and is treated as a specialized ingestion path.
- Upload admission requires a coherent allowlisted extension/media-type pair
  plus bounded content evidence before storage. Binary formats require their
  expected signature; JSON must parse as UTF-8; text-like formats must be valid
  UTF-8 without NUL bytes. A caller-supplied media type or filename alone never
  establishes the artifact type.
- Website HTML acquisition uses one secure-egress boundary in desktop and server
  composition. Simple HTTP and rendered-browser requests share scheme, DNS,
  redirect, byte, deadline, media-type, and concurrency controls; browser
  document/subresource traffic cannot bypass that boundary through service
  workers or WebSockets.
- This does not imply a full ingestion engine, catalog, or ELT orchestration is implemented yet.

## Artifact browser read-side direction (initial image-backed slice)

The first read-side browser/viewer slice is image-backed but artifact-shaped.

- `artifact.browse` is a metadata/query concern for catalog-style listing of existing artifacts through an explicit artifact catalog application-port seam (append/browse/read catalog records).
- Browse adapters sort and cap results before local-availability work, batch
  storage-binding reads, and bound any remaining availability probes. This
  prevents a large catalog or binding collection from causing unbounded
  per-record I/O.
- `artifact.read` is a single-artifact detail/read-model concern for selected artifact metadata from the same catalog seam.
- `artifact.content.read` is a descriptor-oriented artifact-content contract and must not be collapsed into browse/detail contracts or byte payload contracts.
- actual image/media bytes for rendering should be delivered through a separate retrieval path that still resolves by storage key at the boundary.
- Preview rendering is a bounded read-side concern over that separate retrieval path. The retrieval request may carry an application-owned maximum-byte ceiling, and object adapters must reject content above it before byte materialization; filesystem adapters stat before `readFile`. Text/JSON/CSV previews are sampled and bounded, raster images use an allowlist, SVG and Office content remain unsupported, and PDF object URLs render only in titled sandboxed frames. Full downloads remain a separate explicit operation.
- Canonical browse/read/content contracts should remain descriptor/reference-oriented at public boundaries (locator + metadata + availability/retrieval hints), not raw-byte-first payload contracts.
- Browser contracts stay storage-key based and path-agnostic; public browse/view contracts must not expose filesystem paths.
- Browser list/read models may include artifact/backing-state metadata (for example remote-only/localized/published cues) while preserving artifact-first semantics and path-agnostic contracts.
- The system artifact browser is a normalized browser over internal artifacts; it is not a filesystem browser.
- The system artifact browser is also not the same as a provider-native browser (for example a Hugging Face repository UI).
- External provider-native browsers may coexist, but normalized internal browse/read/content contracts remain the system source of truth.
- This is an early data-lake-like artifact browser/viewer surface, not a claim that full ingestion/catalog/ELT platform capabilities are complete.

This keeps persistence-storage linkage explicit (metadata/read models referencing artifact keys or `ArtifactStorageBinding` backing references) while preserving separation between structured record/query behavior and artifact byte retrieval behavior.

## Not yet finalized

The following are intentionally open:

- exact storage backend lineup per environment,
- standardized retention/lifecycle policies for all artifact classes,
- final conventions for linking persistence records to storage artifacts.

Until formalized, contributors should keep persistence and storage concerns explicitly separated and document any interim conventions in ADRs/context docs.

## Family invariant tests

Contract-family tests should protect this boundary model directly:

- persistence invariants (operation identity + record alignment + family exports),
- storage invariants (key normalization + artifact operation shapes + family exports).
- application persistence-port seam invariants in `modules/application/ports/persistence/tests/` (thin operation-aware record requests/results and no storage-key drift).

If these invariants change, update canonical docs and context packs in the same change.

### Current server-exposed artifact-repo operations

Server host composition now exposes a minimal but usable artifact-repo API slice through application use cases (not direct adapter calls):

- `POST /api/artifact-repo/has` -> `HasArtifactInRepoUseCase`
- `POST /api/artifact-repo/store` -> `StoreArtifactInRepoUseCase`
- `POST /api/artifact/publish` -> `PublishArtifactToRepoUseCase` (store + verify + published binding write)

This is intentionally partial. It does **not** claim full provider management or provider-native browser parity.

### Current desktop artifact-repo publish path

Desktop host composition also wires the shared `PublishArtifactToRepoUseCase` with filesystem artifact storage, binding persistence, and Hugging Face artifact-repo storage adapter.

- Renderer -> preload bridge -> Electron IPC -> shared publish use case.
- Publish success persists `ArtifactStorageBinding` (`role = published`) and desktop artifact detail surfaces that backing metadata.

### Hugging Face provider hardening status

The Hugging Face adapter remains one provider behind the generic artifact-repo
port. Existence checks and uploads use the official `@huggingface/hub` client;
localization constructs the validated provider resolve URL and streams it
through the shared secure-egress broker so provider redirects, response bytes,
media type, deadline, and concurrency are bounded before local persistence.

- Provider/repo/path validation is explicit and deterministic.
- Dataset browse uses the provider's logical converted-Parquet inventory rather
  than a recursive raw-file tree. It accepts only bounded same-Hub URLs for the
  exact dataset and exposes stable logical config/split paths.
- Auth is adapter-boundary-only and required for write operations.
- A missing repository is not auto-created. Creation requires an explicit
  approved request with a private/public choice; managed hosts additionally
  authorize the exact provider repository for the active organization before
  provider I/O. Private is the UI default and public is never inferred.
- Provider status mapping is explicit (`validation`, `not-found`, `unavailable`, `internal`).
- Localization drops provider authorization on cross-origin redirects, rejects
  private/reserved redirect targets, and returns no partial content when a
  transfer violates its configured bounds.
- Published-backing linkage is persisted as `ArtifactStorageBinding` (`role = published`, `kind = artifact-repo`) after successful publish verification.
- Artifact detail read flow can surface published-backing metadata from binding records so thin-client detail panels can render durable remote backing state.
- Published backing data is now hardened as a structured target + verification model:
  - `target` (`provider`, `repository`, `path`, `revision`, `locator`)
  - `verification` (`exists`, `verifiedAt`)
- Locator fallback compatibility remains supported through centralized backing-target resolution helpers for legacy rows.
- Artifact identity and backing identity are now explicitly separated:
  - internal artifact id is system-owned for new repo registrations/imports,
  - provider/repository/path/revision identify backing/source relationships.

### Repo-backing authority update (April 2026)

- New publish and register-from-repo writes must populate structured `backing.target` fields (`provider`, `repository`, `path`, `revision`) on `ArtifactStorageBinding`.
- Read and verify/update paths now treat structured target data as authoritative and only fall back to locator decoding for legacy bindings that predate structured targets; legacy verify/update flows should backfill structured targets when possible.
- Remote registration now writes `role = imported-source` bindings (not `published`) to preserve backing semantics.
- Imported artifacts can now be explicitly localized/downloaded through shared orchestration (`artifact.localize.from-repo`) while keeping artifact browser as the primary surface.
- Imported-source verification is exposed as a separate shared operation (`artifact.source.verify`) so source backing status can be refreshed distinctly from published backing status.

## Hugging Face token persistence

- Hugging Face token configuration is stored as host-side config, not browser-only state.
- Managed server paths persist a separate owner-only provider credential beneath
  the server storage root for each organization. The active authenticated
  organization is required for status, mutation, and use; status and API
  responses never contain the raw secret.
- Managed token updates through both the focused token API and generic Settings
  API converge on the same organization-aware credential service. There is no
  second global in-memory token slot.
- A legacy server token or `HF_TOKEN`/`HUGGING_FACE_TOKEN` value is never
  assigned across a pooled deployment. Migration requires an explicit target
  organization (or the one organization in dedicated placement), writes the
  target atomically, and retires the legacy file only after success.
- Desktop path persists token under desktop AppData artifact config directory and surfaces masked status to renderer via preload/IPC.
- Hugging Face artifact-repo and model adapters resolve one token dynamically
  for the active operation; managed hosts supply the organization-aware
  provider while local hosts retain their device-local provider.

## Asset Kernel local record persistence

Local Asset Kernel persistence is structured record persistence, not artifact/blob storage. `composeLocalAssetKernel` receives the host-selected document store; its root-relative Asset Kernel identities also define the explicit legacy JSON import layout. The helper returns path-safe diagnostics (`storeKind`, `schemaVersion`, and initialized state) rather than local filesystem paths, and it does not store artifact/resource bytes, generated image/model/dataset payloads, secrets, tokens, runtime installs, or provider-native file handles.

Desktop and server host registration initialize this store for internal host composition under `storageRootDirectory` only; runtime roots must not be used for Asset Kernel records or resource-backed provider reads. Built-in definition seeding and trusted system-pack installation are explicit internal application services. Host startup invokes and awaits the installer with the guarded system-definition refresh option so product-owned immutable entries can advance with the compiled manifest while user/custom conflicts still fail without overwrite; failure to establish the foundation fails host feature composition closed. Managed hosts keep global immutable definitions on the deployment store while organization-owned instances, compositions, workspaces, implementation records, and related operations retain the request-context store. Trusted implementation seeding runs inside that active organization context, validates exact immutable release/binding fields, and skips compatible existing records. These services do not write files directly, import persistence adapters, create migrations, create durable active-pack records, apply override/resolver behavior, or expose public install/import/export surfaces.

The registry read facade is an application-layer service only. It reads through repository ports and an optional computed resource-backed view provider, treats `system.foundation` records as system defaults only when trusted source metadata or an installer-managed marker proves that ownership, never scans storage, never executes seeding, and validates only when explicitly requested. Shared host-level `composeInternalAssetRegistry` wiring composes the local store, read facade, and safe resource-backed provider aggregate for private consumers while retaining path-safe diagnostics and no automatic seeding.

Read-only Asset Registry API/IPC/preload wrappers and desktop/thin-client Asset Library pages operate over persisted definitions and computed resource-backed view list/detail reads. This does not change the persistence/storage boundary: Asset Library UI and transport code must not access local persistence adapters, storage adapters, filesystem paths, resource bytes, provider clients, runtime roots, resolver result objects, or resource scans directly. Built-ins appear only when already persisted/seeded through internal seeding, and resource-backed views remain computed descriptor-only read models that do not read bytes or turn generated outputs/external repository objects into registered assets.

Resource-backed view bodies are computed from safe descriptor/read seams. Image/output public identity indexes are persisted separately under ADR-0043; other families do not gain mappings. Asset Kernel persistence continues to store records only, not resource bytes, generated outputs, source files, thumbnails, model files, dataset files, provider payloads, or durable resource-backed view mappings.

## Runtime roots are not artifact storage roots

Runtime roots are neither persistence nor artifact-object storage roots. Runtime roots contain sidecar installs, managed Python environments, dependency state, runtime caches, and temporary sidecar outputs.

Artifact storage roots contain durable artifacts and catalog-backed content. ComfyUI `output/` should be treated as runtime/temp staging until generated outputs are finalized into artifact storage.

Context RAG databases follow the artifact boundary rather than the structured
persistence boundary. Each saved database is one catalog-backed LanceDB ZIP
blob; its embedded `database/` directory is package content, not a persistence
root or shared service. The managed Python runtime may materialize a verified
package into a private temporary directory for one bounded operation, then must
remove it. Application SQLite, system-runtime SQLite, and Markdown context packs
are unaffected by the Context RAG storage engine.

Shared model storage is a configured host-local storage source for model discovery and reuse across workspaces. It is intentionally separate from workspace model inventory persistence: discovery produces read-only shared inventory entries at list/read time, while workspace downloads and generated models remain persisted workspace records. Model registry files must not persist discovered shared entries just because a workspace listed them. Desktop model file effects are currently unavailable pending a qualified native file authority. The portable path/rename prototype failed concurrency and supported-cache qualification and is not wired as an effect implementation. Identity-based ports fail before filesystem or shell access; no renderer path, mutable shared discovery root or metadata fallback is used. Registry-only removal remains supported and file removal is an explicit optional UI choice with corrective guidance. A future implementation must bind provenance atomically to the current model record, preserve supported cache links, hold authority through the actual OS operation, and pass positive plus replacement-race qualification. These requirements remain pending; existing disposable preflight denials do not establish that qualification.

Generated model storage checks the source before creating cache storage. It
reads directory entries incrementally and limits file count, byte count and
folder count. The folder count uses the same limit as the file count and is
counted separately. The walk permits at most 64 levels below the source root.
It applies these limits while staging individual entries and while checking
the staged result. The staging copy reads only the admitted bytes from each
open file and checks its identity and metadata before and after transfer. A
detected change prevents publication. Native protection against concurrent
file changes and protected ownership still need separate qualification.

Server defaults should keep `SERVER_STORAGE_ROOT` and `SERVER_RUNTIME_ROOT` distinct. Desktop local mode should use desktop-owned runtime roots and desktop-owned artifact storage roots. Server/thin-client mode should use server-owned runtime roots and server-owned artifact storage roots. Future desktop-remote mode should not assume remote artifacts are local files.

See ADR-0013 and ADR-0012.

## Storage security guidance

Storage keys are opaque identifiers, not raw paths. Filesystem storage adapters must enforce path canonicalization + containment under configured storage roots. Artifact content reads/writes should be authorization-aware. Secrets and credentials are not ordinary settings payloads. Optional encryption at rest should be introduced via a `DataProtectionPort` seam, and audit events should cover sensitive artifact operations. See ADR-0015.

## Workspace contract vocabulary and storage descriptors

workspace foundations introduces passive workspace contracts and application workspace creation foundations. `WorkspaceStorageRootDescriptor` names storage ownership by descriptor fields such as kind, storage id, and label; it is not a public raw filesystem path contract. Workspace creation may store a host-managed descriptor and may explicitly persist active workspace selection through the selection repository, but it does not create resource directories or scope artifacts/images/models/data. Workspace system-pack activation records are reference-only summaries of system pack id/version and do not install, copy, or embed system pack definitions into workspace storage; the system foundation pack baseline installer remains separate and is not used for workspace activation.

### Active workspace selection boundary

Active workspace selection is a persisted host/UI preference or request-context value used to gate workspace-scoped pages. It is not a persistence authorization boundary and is not application-service global mutable state. Workspace-scoped persistence for assets, artifacts/data, models, images, and generated outputs requires explicit workspace ids and must not be inferred from UI state alone.

## Workspace system pack activation availability

Workspace system-pack activation storage remains a reference-record store only. The application-layer activation read/list/status use cases consume `WorkspaceSystemPackActivationRepository` records, recognize only the known `system.foundation@1.0.0` reference, and return sanitized diagnostics plus a compact active-system-pack availability result. They do not write Asset Kernel definitions, copy manifests/assets into workspace directories, create resource-scoped artifact/data/model/image storage, call the system foundation pack baseline installer, or scan filesystem pack directories. Public pack import/export/install/override behavior, collaboration, and Asset Library effective-view filtering remain deferred.

## Workspace-scoped artifacts and uploads

Artifact catalog browse, artifact detail/content reads, and upload/store flows are workspace-scoped. Callers must provide an explicit workspace id; missing or invalid workspace context fails safely and must not fall back to legacy global artifact catalog records. New uploaded artifact records carry workspace ownership, and upload-generated storage keys use a workspace namespace under `workspaces/<workspaceId>/artifacts/files/` rather than display names or raw host paths. Legacy unscoped artifact records are not auto-migrated or shown in workspace-scoped artifact pages; any future import/migration must be explicit.

Desktop artifact publication is also workspace-scoped. The use case authorizes
the workspace principal before artifact/catalog/binding/credential/provider
reads, requires artifact-write and provider-credential-use capabilities, and
requires the repository-create capability plus explicit approval when a missing
repository may be created. Desktop authorization decisions use a security audit
sink distinct from diagnostics. Renderer media previews use revocable Blob
object URLs over exact bounded byte slices; data URLs and base64 copies are not
part of the desktop preview transport.

User/workspace-owned image asset records, generated-output descriptors/finalization, dataset preparation outputs, model inventory records, and runtime task outputs created from workspace actions require an explicit workspace id. Missing workspace context must fail safely and must not fall back to global records. Workspace-owned records from one workspace must not be listed or read as another workspace. Generated-output finalization validates source workspace ownership before writing finalized image assets or Asset Kernel instances, and finalized provenance/metadata carries workspace context. Legacy global image/model/dataset/generated-output records are not silently assigned to a hidden/default workspace and are not auto-migrated; any import/migration flow must be explicit. Global runtime readiness, installed-runtime/model diagnostics, and provider configuration diagnostics may remain global, but they must not be presented as workspace-owned resource records. User Library and cross-workspace reuse remain governed by their own canonical docs.

## workspace foundations workspace persistence stabilization

Workspace records, active-selection preferences, and system-pack activation records persist through workspace repositories. Save/update semantics remain distinct: update does not create missing workspace records, and activation status updates do not create missing activation records. Active workspace selection is a preference only, not authorization.

Workspace-owned resources require explicit workspace ids and must not fall back to legacy global storage. Artifacts/uploads use a workspace-scoped root/keyspace. Image assets, generated outputs, dataset outputs, model inventory records, and runtime task outputs are workspace-scoped where implemented; legacy global records are not auto-migrated or silently assigned to a hidden/default workspace. Storage descriptors exposed through contracts remain path-free, and public diagnostics must not expose raw roots or provider payloads.

workspace foundations final cleanup hardens resource reads at the storage boundary: artifact byte retrieval must first validate the workspace-owned catalog record and must not fetch bytes after missing, invalid, wrong-workspace, or unavailable catalog ownership checks. Missing catalog files represent an empty catalog, but non-`ENOENT` catalog read failures are operational failures and must not be hidden as empty lists. Storage/catalog/generated-image errors crossing application, API, IPC, preload, renderer, or thin-client boundaries must use fixed sanitized messages plus safe operation/error-code details only. Generated image persistence must validate/brand workspace ids before constructing `workspaces/<workspaceId>/generated/images/...` keys. Normal model UI/API read models omit raw `localPath`, `validationReportPath`, and equivalent filesystem diagnostics; upload clients require an active workspace id before sending API/IPC requests. Desktop Model Management may reveal a local model in the operating-system file manager only through a workspace-scoped model-record command: the application passes workspace/model identity to the private location authority, which verifies the grant and contained physical identity before the desktop shell validates the local path, and IPC/preload responses never return the path. Server Model Management never exposes or opens a host path; after an explicit **Show model files** action in the Details modal, it may return at most 500 relative file names and sizes from the workspace-owned model record. Server enumeration must remain within operator-configured model-cache roots, bound visited entries and directory depth, validate link targets, return no file contents or absolute paths, and fail closed for remote-only, missing, or out-of-root records. Missing records, remote-only records, unavailable host support, and host failures fail closed with bounded path-free messages. The server inspects at most 2,000 entries across the traversal. A one-entry directory buffer limits prefetch. The adapter uses one extra entry only to detect truncation. When a directory exceeds the remaining allowance, it reads a prefix in filesystem order and sorts that prefix for display.

## Workspace persistence boundary

workspace foundations is Workspace Foundations. Workspace-owned persistence and storage reads/mutations must receive an explicit workspace id from contracts, clients, transports, use cases, ports, providers, and adapters; UI gating alone is not sufficient. Missing workspace context must fail safely or return sanitized diagnostics rather than falling back to global records.

`system.foundation@1.0.0` remains system-owned and is activated by workspace reference only. Workspace activation persistence must not copy definitions into workspace storage, call the system foundation pack baseline installer, create workspace-scoped startup seeds, create hidden/default workspaces, or auto-migrate legacy global resources. This does not prevent the host-owned global foundation installer described above. Until deeper per-workspace Asset Kernel storage exists, adapters may use safe metadata/source ownership filtering for workspace-scoped duplicate/read paths, but must not expose raw paths, storage roots, task payloads, prompts, workflow JSON, or unsafe provider data in diagnostics.

## Approved-release system-data persistence

`createStructuredSystemDataRepository` stores release-owned records and
append-only audit evidence through the shared structured-document seam. Keys
include workspace, release, entity, and record/audit identity; organization
partitioning remains adapter-owned. Record creation/update and audit append are
one transaction, record updates require the expected application revision, and
there is no audit mutation/delete operation in the repository port.

SQLite production-runtime integration covers round-trip, audit, stale-write
rollback, backup, and restore on the Electron database implementation.
PostgreSQL live conformance covers the same repository semantics, serializable
retry, and organization RLS isolation when a disposable `TEST_POSTGRES_URL`
target is available. The reference migration-plan artifact is release evidence;
it does not execute destructive DDL or replace the monotonic database migration
ledger.


Model download task reads and lists are projections only. Registration is a separate
idempotent `download-complete` write operation, protected by `model:write` and
host-derived organization/principal context frozen at start. A later context
cannot choose another registration tenant. Desktop and thin-client writer flows
explicitly complete succeeded downloads; status polling alone cannot mutate inventory.
Public record edits allow display name, inference mode, task tags, artifact form
and metadata only. Trusted validation/publication use the internal registry seam;
registry updates always preserve workspace, local path and storage scope.

Effective projection records, snapshots, commands, references and provenance are
explicitly reconstructed with the shared bounded passive DTO schemas. Declared
labels/metadata, canonical timestamps, revision identities and finite graph-summary
counts/actual boolean flags are validated. Projected metadata retains safe nested
arrays, false/zero/null and existing field rules with bounded recursion; credential
representations, paths, accessors, cycles and unknown payload fields deny.
Diagnostic messages remain generic. Snapshot identity is required for snapshots.
The fixed local projection/snapshot collections validate on read, before writes,
and before/after mutation callbacks. Invalid stored records deny without rewriting
bytes or invoking a mutation callback. This does not grant source authority, add
transport admission, enable uncomposed runtime families or satisfy controlled
qualification. Rollback must preserve the stronger record denial.
Duplicated target workspace identities must agree across command/record source,
target and provenance. Root and target effective references agree exactly on
kind/id/version, and an optional target projection ID matches the record.
Source workspace provenance may legitimately differ for library/import sources;
intended policy may differ from the actual blocked policy. Contradictory records
deny before persistence or progression, rather than selecting a convenient identity.

Image/generated-output view identities are persisted random opaque aliases under
accepted ADR-0043. The narrow identity port stores private organization/workspace
source and public indexes; a hash appears only in the private source index key,
never in a public identifier. Active SQLite/PostgreSQL host composition supplies
the organization-context store. Organization scope is frozen before awaiting;
unassigned or missing stores deny this projection without a legacy JSON fallback.

Revision-CAS publication reserves one immutable alias per owner/source, inserts
its exact inverse, then commits the source revision. Only committed consistent
pairs are returned or resolved. A new reserved publication can resume after an
authorized descriptor read, using the same alias; committed missing or substituted
pairs deny without repair. Four conflict attempts bound admission. This avoids
adding overlapping connection transactions to the existing SQLite seam. Private
reserved records grant no source authority and are never public evidence.

Image/output/artifact aliases and source cursors use this mapping. Descriptor
capture rejects active/malformed input before projection. Detail reads use two
exact index lookups, followed by an exact workspace-scoped source reauthorization;
there is no source-ID decoding or list fallback. Revoked/mismatched sources deny.
Image cursor continuation uses the last returned source row, avoiding a skipped
next item. No image bytes, providers, runtimes, registration or finalization are
invoked by projection. Generated-output finalization remains uncomposed in hosts.

Existing source-derived view references are not migrated or silently reassigned.
Explicit owner-approved legacy-reference migration and native persistence/ACL
qualification remain pending. Preserve mapping records and stronger denials on
rollback; never restore source-derived public IDs. This component evidence does
not close parent security increments or establish protected physical-file effects.

Asset definition batch writes preserve the existing collection/manifest format.
At most250 unique exact identities and aligned expected original bodies enter one
retryable whole-collection mutation. Inputs are passively captured before awaits,
organization context is bound for the operation, and all comparisons rerun against
the current collection on conflicts. A batch is atomic for the definition
collection; manifest refresh remains a separate existing operational write.

## In-memory callback isolation

One in-memory root serializes transactions and ordinary operations across its
organization views. An outer callback commits its snapshot only on success;
failure releases ownership without replacing committed state. Nested callbacks
reuse the active owner and do not create an independent savepoint. Only the
supplied transaction store is valid within that callback. Foreign contexts,
expired handles and captured-root reentry deny. Queued writes capture nested
payloads, revision conditions and timestamps before waiting; reads and returned
write results are detached copies.

## Context reviewed-result metadata

The private structured Context result owner uses only the caller's active
organization transaction. It binds an accepted Headless task/source digest and
exact review/output facts, issues one save per task/client and creates catalog,
primary binding and its causal receipt together. The catalog/binding adapters
must receive that same transaction store; their insert-only operations refuse
ordinary records or tombstones instead of adopting them. Byte publication is
outside the transaction and cannot activate a Context by itself.

Persisted object field order is not identity. The Context result decoder compares
exact named owner facts and reconstructs canonical fields for its private index
digest. A JSONB-like reordered-read regression covers reserve, issue, commit and
replay; it is distinct from physical PostgreSQL deployment qualification.

Shared composition requires an explicit save-specific current-approval/policy
check over the supplied owner and an immediate before-commit acceptance guard.
Serializable retries contain metadata only. Lost acknowledgement reconciliation
reads the exact private save identity plus committed catalog/binding; it does not
repeat effects or grant disclosure. Unknown writes remain retained. Native/crash
and physical model qualification remain separate work.

Public approved saves write version-2 result records and an opaque Context point
index in that same metadata transaction. Reading `context.saved` verifies the
index, canonical original owner, catalog and primary binding before projecting
finite metadata. It asserts no byte readiness or task-control authority.
Version-1 private receipts remain internally replayable without a public index;
no scan or adoption backfills them. New index conflicts roll back metadata
activation without deleting or adopting previously written bytes.

### Private training result byte publication

The internal `TrainingResultFileByteStoragePort` stores private generated file
bytes before any Model or artifact metadata registration. Its filesystem adapter
reuses verified streaming and exclusive contained publication. A configured
publication has explicit finite file/count/total payload bounds, one captured
workspace/organization namespace, serial writes and one attempt per accepted
index. Unknown accepted outcomes retain declarations and fence further copies;
no overwrite, adoption or published-target compensation follows.

The adapter does not publish a catalog/binding/Model, implement Save or confer
source authority. Numeric declarations are not actual capacity reservation or
complete ownership proof. Existing temporary-file semantics remain unchanged.
The later training coordinator must own both copies' actual resource reservation,
original protected source and exact transfer/result lineage, destination
integrity/lifecycle and final retirement. Native races, crash recovery, complete
producer wiring and actual host qualification remain separate and pending.

## Private training storage-budget accounting

The typed Model `TrainingStorageBudgetPort` has one reserve operation and no
provisioning, expiry, adoption or release operation. Its structured adapter uses
the existing host-selected platform root-owned transaction. One explicitly
configured pool belongs to one authoritative store across all producers. Require
an already provisioned exact policy row; never seed a missing ledger over unknown
content. No production limit or default host is selected by this component.

Capture the exact original organization, actor, workspace, client, host, request,
definition/storage/profile digests and five-role bounds before waits. The owned
transaction authorizes that scope and uses `forOrganization` for its private
insert-only reservation. A bounded platform counter holds aggregate and hashed
organization/principal byte/count totals. Reserve the declared ceiling atomically,
with revision compare-and-swap and a synchronous currentness check before commit.
Each retry uses new local data and only its supplied transaction. No filesystem,
runtime, provider or Native effect occurs in the callback.

Policy changes, missing history, malformed/subordinate totals and counter-only
resets refuse admission. Original reservation replay is unconfirmed, never a new
grant. Lost commit responses and unclear rollback never produce credit. Debits
remain after process exit; a real finite SQLite restart test covers that logical
property. The adapter cannot prove that a whole valid database snapshot is current.
Physical pool provenance, anti-rollback, Native fencing/readiness, original pending
operation ownership and proven cleanup remain separately required. This unused
component does not activate training or qualify its parent task.

## Read-only generated-image inspection

The private application `GeneratedImageOutputInspectionPort` separates original
output inspection from task review and artifact publication. Its filesystem
adapter reads only a trusted owner's exact file selection under the configured
Comfy output root, with current read callbacks, ordinary regular-file/directory
checks, finite streamed PNG validation and byte identity. A one-use original
invocation retains file/decoder lifetime; unknown close is not settlement.
Only detached dimensions, byte count, SHA-256 and verification limits return.

This component adds no public route, database record, runtime, import or cleanup
operation. Ordinary generated-image persistence retains its current behavior.
Task/actor/client/host association belongs to the original review owner; a
later separately approved import must reverify the reviewed bytes during its
own copy. Local observations do not supply immutable storage, Native custody,
hostile same-account race protection or the separate protected storage service.

## Task-bound image review observations

The private original image review joins accepted metadata, original application
ownership and configured PNG inspection. File IO remains outside retriable
metadata transactions. Current actor/client/workspace/host policy and accepted
native lineage are checked in the actual transaction owner. Exact file selections
stay private; public review projects only bounded dimensions, bytes and hashes.

A deterministic digest binds the task/plan and observed image facts. The current
in-process reference is replaced when those facts change; old digests cannot
recover a new file reference or reconstruct task ownership after restart. These
are independently authorized per-read observations, not an immutable or atomic
multi-image snapshot. Separate import must recheck current lineage/permission,
match the approved observed bytes and verify the actual copy. This component
writes no artifact, catalog, primary binding or new task metadata.

## Original reviewed-image byte copy

The private image byte publisher uses the existing contained no-overwrite writer
and streamed EOF size/SHA verifier. Configured plain roots and exact workspace/
organization scope are captured before effects. One original invocation retains
source and destination IO independently; source closure precedes final target
publication, and both local closures precede acknowledgement. Optional tracked
writer closure requires the original Node descriptor to be closed as well as a
void close acknowledgement. Ordinary untracked writers keep their contract.

This is a bounded-local byte component, without task-lineage, import-consent or
artifact-registration authority. The original import owner must compose those
separately. Original files and uncertain published copies stay retained; there
is no overwrite, adoption, compensating target deletion or native/global cleanup
credit. Already-issued writes cannot be rolled back by a later permission change.
The component does not enable public hosts or the separate protected storage
service and does not claim immutable bytes or hostile-race/crash protection.

## Conditional image record creation

The image creation port is separate from ordinary image upsert. Trusted host
composition supplies the original platform document owner and exact organization/
workspace creation authority. It reuses guarded document mutation, readonly
attempt-local policy and actual owned transaction/precommit checks. Missing or
substituted controls, scoped wrappers and raw-file fallback cannot enable it.

An explicit stable image ID and copied passive metadata enter one pure absence
check/insertion in the selected organization record. Existing identities are
refused without replacement or adoption, including another workspace's identity.
Ordinary registration and descriptors retain their behavior. Creation returns
only its exact known acknowledgement; an uncertain commit is not compensated or
replayed. Original import consent, task lineage, exact bytes and artifact-first
metadata remain separate upstream obligations. Component Core/SQLite evidence
does not qualify public hosts, PostgreSQL workflows or crash durability.

### Original reviewed image import ordering

The private headless image importer reuses the existing artifact-first image
finalizer rather than the ordinary filesystem persistor's source deletion or
upsert compensation. A retained original task/review and current separate
decision select exact PNG size/hash/dimension facts. The original bounded byte
publisher confirms a new exclusive copy while retaining the generated source.

Commit conditional catalog and primary binding plus the original approval fence
in a short platform-owned transaction. Then use the original guarded create-only
image registry. Its attempt-local read-only guard rechecks current approval,
original source and exact artifact records; it cannot open a nested transaction
or acquire write methods. Final result/replay also rechecks saved metadata.
Known byte/artifact/image acknowledgements remain in the original process-local
book before subsequent waits. A lost acknowledgement can leave data; no lookup
can adopt it, retry an issued effect or authorize deletion. A later selected
image failure preserves earlier acknowledged images. Original metadata readers
accept only their actual point-read requirements, with unchanged stored formats.

This retains the accepted cooperative bounded-local profile. It does not prove
continuing filesystem immutability, native process exit, restart recovery, a
protected storage service or real host/model qualification. Default generic
executors and older predecessor readers remain closed to image import.

The original import command additionally retains its metadata IO before any
transaction entry, including selection, replay and final reads. Its token book
observes original native Promise settlement independently of an accepted return.
An unsupported acknowledgement cannot release still-pending metadata work. No
unknown then hook supplies completion. Byte admission enters the original
producer's own currentness/close path immediately after successful retention, so
a known no-start withdrawal cannot leave an unused original lifetime unsettled.
