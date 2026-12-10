# System Build and Release

- Status: current
- Implementation: deterministic builds, immutable release approval, and trusted-reference deployment handoff are implemented; imported/authored execution still requires an independently qualified sandbox adapter
- Related decisions: ADR-0020, ADR-0021, ADR-0022, ADR-0023, ADR-0024, ADR-0029, ADR-0030, ADR-0033, ADR-0034
- Verification: `docs/architecture/architecture-verification.md`

## Purpose

This architecture defines the path from a workspace-owned design to an immutable, evidence-backed release that can be previewed or deployed without conflating design, build, release, deployment, and runtime state.

## Lifecycle separation

| Family                | Responsibility                                                       | Mutable?                  |
| --------------------- | -------------------------------------------------------------------- | ------------------------- |
| `SystemBuilderRecord` | identity, name, current revision pointer, archive state              | revisioned                |
| `SystemRevision`      | exact Asset Kernel composition snapshot and design diagnostics       | immutable                 |
| `SystemBuild`         | one attempt to validate/materialize/test a frozen input set          | append-only status/events |
| `SystemRelease`       | content-addressed bundles, lock, compatibility, provenance, evidence | immutable                 |
| `SystemDeployment`    | activation target, rollout/rollback, health                          | operational               |
| execution session/run | approved interaction and runtime progress/results                    | operational               |

Design changes create revisions. Build retries create attempts. A successful changed build creates a release. No operation mutates an old revision or release.

## Deterministic build input

A build lock contains exact digests/versions for:

- system revision and composition;
- effective asset definitions;
- selected implementation releases/facets;
- selected implementation trust levels and runtime kinds;
- foundation and imported package versions;
- deployment profile and host/runtime API targets;
- configuration and schema versions;
- policy compiler and workflow interpreter versions;
- build toolchain and dependency lock;
- required migration baseline.

The lock excludes credentials, raw paths, environment secrets, provider payloads, and user-private runtime content.

For a controlled conversational release, the lock also contains one exact
workspace model-record binding and one typed composer-to-history interaction.
The model evidence includes a deterministic digest of the authority-owned model
revision, not provider credentials or local paths. Release activation and each
runtime start re-read the immutable release, re-resolve the model record in the
target workspace, and compare that digest. Missing, changed, unavailable,
cross-workspace, or incompatible bindings fail closed and require correction or
a new build; a host never substitutes a default model.

## Build pipeline

1. Freeze and normalize the requested system revision.
2. Validate asset definitions, configuration, ports, bindings, cardinality, cycles, and dependencies.
3. Compile platform and composed security policy; reject incomplete or weakening policy.
4. Resolve one compatible, permitted implementation facet per required asset.
5. Evaluate deployment, runtime, storage, model/provider, secret-reference, quota, and migration readiness.
6. Materialize deterministic UI route/shell, logic/workflow, data schema/migration, and configuration inputs.
7. Build in the qualified isolated builder.
8. Run contract, unit, integration, accessibility, security, and reference tests required by the composition.
9. Produce digests, SBOM, provenance, compatibility manifest, bounded evidence, and reproducibility result.
10. Require an authorized release approval and persist an immutable release.

Partial outputs remain quarantined and are deleted or retained as failed-build evidence according to policy. They never become active release content.

The managed host prepares its trusted implementation catalog once for each
saved-version check and again for each build execution. This avoids repeating
catalog setup for every asset or facet. Each resolution still checks the
current workspace, exact version, and permitted implementation. A locked
authority recheck remains live, and failed setup prevents output writes.

## Security and workflow compilation

Composed policy is the intersection of platform, organization, system, and asset permissions. A composition can narrow but not widen the upstream authority. Missing required authorization, isolation, masking, audit, or approval declarations block the build.

The initial workflow language is finite and typed. Its compiler proves action availability, type-compatible mappings, bounded branches, no cycles, and declared error paths. Runtime execution invokes only capability broker actions and records each step. General shell or dynamic-code workflow nodes are unsupported.

## Deployment profiles

- Local desktop: SQLite metadata, desktop artifact storage, trusted built-ins and qualified constrained local sandbox.
- Campus/corporate: PostgreSQL, institution object/filesystem storage, isolated server builders/runners, organization policy.
- Cloud: PostgreSQL, tenant-aligned object storage, ephemeral tenant-isolated builders/runners, managed secrets, quota and audit.
- Thin client: server-owned metadata/build/execution; browser receives only safe read models and sandboxed UI facets.

The same logical release may contain multiple target facets. A target activates only when every required facet and capability is compatible. Unsupported shapes fail before execution.

## UI placement

Systems owns Manage, Compose, and Publish. Compose Connections is the
system-specific relationship workflow, so Systems has no duplicate Plans
page. Build & test is a focused Compose modal for one exact saved revision.
Publish lists active systems and application-projected build versions, is the
only Systems surface that requests immutable release approval, and owns routine
published-build lifecycle controls. Install also activates; eligible actions are
derived from authoritative state; starting a visual system opens its exact
trusted declarative interface automatically; starting a service has no UI.
There is no standalone Run & Test tab and no renderer-entered deployment or run
identifier. Assets owns
Catalog and Studio. Operational deployment/runtime status remains separate from
design/build records. Desktop and thin-client render the same safe read models
and command outcomes.

## Current implementation status

The repository now implements the design/build/release boundary end to end for
both desktop and server hosts:

- `modules/contracts/system-build` separates attempts, frozen locks, artifacts,
  evidence, releases, compatibility, and comparison results from design records;
- `RequestSystemBuildUseCase` re-reads an exact immutable system revision,
  reruns canonical composition validation, resolves permitted implementation
  releases, creates a canonical lock, and materializes deterministic bundles;
- the materializer emits a system manifest, applicable UI/logic/workflow
  bundles, deny-by-default policy, configuration schema, non-destructive
  migration intent, and SPDX 2.3 SBOM;
- content-addressed storage verifies SHA-256 integrity at write and again before
  release approval; releases derive their identity from the lock and artifact
  set and are immutable;
- automatically generated in-toto/SLSA-style provenance and bounded build
  evidence distinguish same-environment `repeatable` results from a future
  independently reproduced result;
- workspace-scoped structured persistence, authenticated API routes, desktop
  IPC/preload, and shared desktop/thin-client Build & test and Publish UX use
  the same application behavior; renderer requests cannot select deployment,
  capability, trust, ABI, or toolchain policy; and
- cancelled, invalid, unresolved, incompatible, secret-bearing, policy-missing,
  and tampered builds fail without activating partial outputs.

Build outputs live under a non-active content-addressed build namespace. Failed
or interrupted output may be retained as quarantined evidence or garbage
collected by operator retention policy; it is never a release until approval
re-verifies every referenced artifact.

The guided build boundary is intentionally narrower than the low-level build
command. `PrepareGuidedSystemBuildUseCase` re-reads and evaluates the exact
saved revision and resolves every referenced implementation against the
host-owned profile before it may report `ready`, while
`RequestGuidedSystemBuildUseCase` injects that same host-owned build profile.
Current System Foundation 3.0.0 definitions have exact, separately addressable
trusted implementation releases and backing resources; historical 1.0.0 and
2.0.0 releases remain immutable and available. `ListSystemPublicationWorkspaceUseCase` supplies stable,
plain-language build-version and publication status projections. API and IPC
allowlists reject renderer-supplied technical policy fields. Publication still
uses the existing authorized approval operation with the expected lock digest;
the application layer re-verifies artifacts and derives the immutable release.

## Qualification, limits, and recovery

- `npm run test:visual-composer` qualifies the supported packaged Windows
  Electron and local Chrome targets through fresh isolated stores. Packaged
  qualification rebuilds the current worktree before launch. The browser run
  uses an ephemeral least-privilege credential with token enforcement and an
  isolated dedicated qualification organization; its credential is not retained
  in traces and the stored credential record is removed at teardown. The
  sanitized report is exact-environment evidence, not a claim for other
  browsers, operating systems, physical assistive technology, or production
  capacity.
- The shared persistence conformance scenario retains successful, failed, and
  cancelled attempts across a representative 36-build history and verifies
  workspace isolation, exact associations, optimistic conflicts, immutable and
  idempotent releases, deterministic newest-first publication projection,
  transaction rollback, and restart-safe reads. Thirty-six builds is a
  regression workload, not a product maximum or performance service level.
- SQLite runs that scenario in Electron's production database runtime together
  with health, online backup, explicit restore confirmation, and rollback
  checks. PostgreSQL parity is claimed only when the same scenario runs against
  an isolated disposable `TEST_POSTGRES_URL`; a skipped live test is not
  evidence. Managed backup/PITR and production load remain environment-owned
  qualification.
- Builds reject revisions above 5,000 instances and retain at most 200 bounded
  diagnostics in a build result. Larger supported histories and capacity
  targets require measured environment evidence rather than raising these
  safety bounds casually.
- Interrupted, failed, or cancelled attempts never become releases. On local
  recovery, stop writes and follow
  [Persistence Operations](../operations/persistence-operations.md) for health,
  verified backup, explicit restore, and post-restore release/artifact checks.
  Managed operators must restore the matching structured database and
  content-addressed artifacts, then rerun integrity verification before
  publication. Rollback does not bypass authorization, revocation, lock, or
  artifact checks.

The separate `system-deployment` family consumes an approved release,
re-verifies every artifact at install, resolves the intersection of frozen
facet compatibility, and records organization/workspace-scoped install,
activation, readiness, rollback, revocation, run, and audit state. Its retained
records are operational history; uninstall retires the one current deployment
pointer for an exact organization, workspace, release, and host target without
deleting earlier deployments, runs, or audit evidence.

Routine published-build controls use the narrower
`system-published-lifecycle` application facade. A renderer supplies only the
exact release ID, one projected action, and the opaque revision it last read.
The application resolves deployment and run identifiers, injects host policy,
capabilities, secrets, egress, profile, target, and authority, and rejects stale
or ineligible actions. The projected action states are:

| Current state                                              | Available actions                                                                    |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Not installed                                              | Install                                                                              |
| Active and stopped                                         | Start, Deactivate, Uninstall                                                         |
| Inactive and stopped                                       | Activate, Uninstall                                                                  |
| Running                                                    | Stop                                                                                 |
| Interrupted stop                                           | Stop                                                                                 |
| Interrupted uninstall                                      | Uninstall                                                                            |
| Stopped with invalid release binding or runtime allocation | Safe cleanup actions only; Start/Activate are withheld with an actionable diagnostic |
| Other transitional state                                   | No action until authoritative reconciliation completes                               |

Install atomically creates the current deployment and activates it. Start
persists a long-lived `running` session instead of reporting a completed
handoff. Stop persists `stopping` before invoking the runtime so interruption
cannot falsely project a stopped system. Uninstall is permitted only while
stopped, persists `uninstalling`, deactivates runtime authority, marks the
record `uninstalled`, and atomically removes its current pointer. Conflicting
install requests converge on the already-current exact deployment; stale
revisions and cross-workspace identities fail closed.

Desktop maps trusted exact releases to the `local-desktop` target. Server maps
campus/corporate and cloud shapes to host-owned managed targets. Both verify
that the immutable release still exists with its exact digest before activation
or start. A visual run may return a bounded launch descriptor containing only
the exact release, digest, runtime profile, and host-owned surface kind; a
service run has no UI descriptor. Thin client remains a command and safe-read
surface and never becomes execution authority.

Lifecycle projection revalidates the exact release binding and opaque runtime
instance before presenting Start or Activate. Historical immutable chatbot
releases without a selected model must be rebuilt and republished; they are not
silently mutated or assigned a default. A valid historical release whose
installation predates runtime-instance allocation may be explicitly uninstalled
and reinstalled to receive a new isolated allocation. Failed actions remain
visible after the authoritative status refresh instead of appearing to do
nothing.

Explicit Deactivate and Uninstall cleanup remains available for deployments
created before runtime-instance records existed. Those actions may close and
retain an exact associated instance when one is found, but they do not create,
guess, or attach a data allocation during cleanup.

Imported or authored UI/logic, independently qualified rebuilds, arbitrary
provider execution, and a qualified container/WASI sandbox are not implied and
remain unavailable until their explicit adapters and environment evidence
exist.

## Guided build and publication request ownership

The shared Build & test modal owns one open workspace/client/system/revision session. Publish owns one workspace/build-client session. Conditional local state keys replacements; layout cleanup retires responses at commit without changing ownership during an abandoned render. Preparation, list and action tokens admit one request before React renders busy state and only the accepting owner releases it. Retired queued reads never dispatch.

Caught transport exceptions use fixed actionable notification-center messages. Readiness and application denials retain their typed diagnostics and never grant build or publication. Failed checks have Retry checks; Publish always offers Refresh, including after an initial read failure. A requested build acknowledges its exact caller-issued build ID and saved target; cancellation acknowledges the current build and target. Retry creates another explicitly requested build attempt under the existing application contract.

Publication confirmation captures the exact system name, saved revision, build version, build ID and expected lock. Selection, refresh and close controls remain synchronously locked while approval owns them. A returned release must match that workspace, system, revision, source build and lock before the UI reports saved success. The backend remains authoritative for authorization, lock verification, artifacts, immutable release creation and runtime eligibility. A failed list refresh after saved publication reports the separate read failure, clears stale choices and permits a read retry; it does not report publication failure or repeat approval. Local rendered fixtures and exact types do not qualify physical apps, native storage, runtime or final roadmap checks.

### Published lifecycle view ownership

Each published lifecycle card owns one committed workspace/client/build/revision/release session. Layout cleanup retires that owner before passive effects; an uncommitted replacement never changes the current session. Status and action acknowledgements must match its exact release before controls or success are adopted. Application projections still own eligible actions and expected revisions; the renderer adds no lifecycle transition or runtime policy.

One physical status read may remain in flight per session. Background ticks do not add another read. An accepted action invalidates an older background result without releasing that physical slot or claiming transport cancellation. Only actual read settlement releases it. If the action is denied, its owner waits for that settlement, requests one fresh authoritative status and retains the typed denial. Retiring the action owner prevents that queued reconciliation from dispatching. Synchronous action/read admission and exact cleanup keep previous operations from unlocking newer controls.

Old sessions may have already dispatched client calls. Retirement ignores their results; it does not prove global cancellation, worker exit, process cleanup or a global request cap across replacement sessions. Unexpected read/action errors use fixed safe copy; typed policy denials stay contextual. Local component and timer tests do not qualify actual install/start/stop/uninstall, runtime windows, storage/native ownership or final roadmap checks.

### Published conversation request ownership

The existing desktop conversation window owns a private session for its committed dedicated preload API. Conditional local state keys API replacements and real layout cleanup retires request tokens. Deferred initial reads do not dispatch after retirement; obsolete reads or accepted-turn replies cannot change another session. No renderer-supplied release, workspace or runtime-instance identity is added: the dedicated host-bound preload and application retain those associations and all runtime eligibility checks.

Retry connection is an explicit read-only recovery action after a connection or turn failure. It never replays a turn, launches a runtime or changes approval. One read or user turn owns the controls synchronously; queued input is refused while that owner exists, preserving the accepted draft before disabled rendering. A successful accepted turn updates its current transcript and clears only its session draft. Failure retains the draft; unexpected API/UUID exceptions have fixed safe copy and exact finally cleanup, while typed application diagnostics remain. Returned unavailable status is visible with submission disabled by the authoritative projection.

Source-bound rendered tests use native events and actual React layout/StrictMode/Suspense with an explicit passive timing seam. One case composes the actual dedicated preload with finite IPC replies. Original preload validation/refusal tests remain separate. None proves actual sender trust, model inference, runtime-window/process cleanup, durable data-plane restart or parent/final qualification.

## Reference-data parsing before bounded testing

The reference data schema/policy parser is a pure inner application service shared independently of release lookup. The existing release-bound service still requires its original workspace release and exactly one verified manifest before delegating; ordinary runtime behavior and narrowing rules remain unchanged. Serialized JSON is data only, and parsing a definition is not source authorization or executed testing. Build evidence currently records composition validation, implementation resolution, deterministic materialization and artifact integrity, with independent rebuild false. Do not label that evidence as functional execution. Bounded test allocation, approved headless execution/control/evidence and installed-host qualification remain separate pending work. Never fabricate an approved production release to make a test input usable.

## Fixed reference execution in test-owned data

The private reference-check composer executes eight finite shipped cases through
the original data use cases and shared parser. A fresh ephemeral repository owns
only test Maps, scoped by workspace, entity and an opaque test source key. No
production release is fabricated. The source key is data routing, not authority.
Explicit limits bound serialized stored JSON, record/audit counts and each entry;
they are not process-memory or OS isolation guarantees. Atomic record/audit writes,
latched currentness, a cooperative deadline and permanent disposal protect this
fixed trusted workload. Reports expose only case outcomes, digest and counters.
Unsupported definitions remain unavailable; absent applicable fields are skipped
explicitly. Public source/facet verification, approval/task/evidence integration
and installed-host journeys remain pending. Arbitrary authored/imported execution
still requires its independently qualified sandbox and is not enabled here.

## Original built-source binding for private checks

The private built-reference owner captures original repository, verified-artifact
and implementation-resolution methods. The exact target includes saved build,
System/revision and expected lock/manifest digests. Require original success and
no cancellation, recompute the lock hash, and match every implementation to an
existing exact shipped trusted seed with original normalized facets. Original
resolution before and after checks preserves binding, compatibility and revocation
decisions; it never initializes catalogs or invokes facet entry points.

The manifest descriptor must be unique and at most 256 KiB. Original storage/read
bounds remain authoritative during I/O. Verify actual bytes, size, lock and
instance identities before fixed data execution; refuse shared mutable buffers
and Model/conversation runtime bindings. Re-read the original build and original
implementation decisions before returning the source-correlated finite report.
This proves the declared data-reference cases against a verified snapshot, not
every behavior of the System. Public approval/task/control/evidence integration,
accepted backend custody and installed-host qualification remain separate.

## Portable bounded-test protocol

`headless-system-test` defines passive messages for exact original built targets,
one fixed data-test profile, task/progress selection and explicit accepted-task
Cancel. The profile declares the reviewed eight cases, JSON/count/deadline limits,
zero Model/provider calls and original read/write scopes. It is descriptive data,
not approval or process isolation. The current plan/Root/tool readers remain
unchanged and reject the unconfigured operation.

Reports correlate the exact manifest digest, fixed ordered case identities and
counts. Only required-field/masking cases may be not applicable. Preserve actual
failure before allocation, partial failure and unavailability. Report disposal
covers only owned test Maps. Successful task data additionally requires confirmed
cleanup and separate immutable evidence metadata; artifact bytes, source, original
policy, causal ownership and current publication must still be verified by their
original owners. Queued/running, cancellation and unconfirmed evidence never
substitute for a test pass. Public execution/task/control wiring remains pending.

Case facts remain separate from task success: if saving evidence fails, retain
the completed case report under a failed task with its closed diagnostic. A
cooperative timeout can retain a cancelled partial report under a failed task
with a deadline diagnostic; do not fabricate a user cancellation request.

## Exact System-test plan approval

The original headless plan ledger supports fixed-profile `systems.test-build`
metadata behind separate default-off new/stored gates and preview v21. Validate
the original successful immutable build, workspace/System/revision and lock/manifest
digests inside the actual owning transaction with current original business scopes
before and after the read. A renamed System does not change its old immutable
build; retain existing mutable-revision conflict checks for other operations.
Approval-view codecs preserve the fixed quotas, zero model/provider calls and
`executionReadiness: not-checked`. Use original encoded JSON identity and decision
fences, never a shadow ledger. Current app Roots stay disabled. Execution still
requires separate original task ownership, verified bytes/implementations, bounded
checks, progress/Cancel, saved evidence and stable publication.

## Private System-test intent and lifecycle persistence

Use original structured storage and organization partitions for bounded test
records, exact task/plan point indexes and the existing receipt quota. Bind the
original client, actor, host, workspace, plan, step, decision and passive request;
check the idempotency key separately because canonical mutation inputs omit it.
Capture original storage methods before waits. The original short transaction and
approval fence must enclose new intent and both indexes/counts together. No new
file layout, storage service, task enumeration or automatic recovery is introduced.

Monotonic CAS updates preserve progress, requested cancellation, cleanup metadata
and immutable terminal facts. Keep completed case facts on an evidence failure
without promoting the failed task. Unknown custody retains pending cleanup and
no report/evidence. Historical reads grant no adoption, dispatch or continuation.
The repository validates metadata only; original approval/current policy, running
backend custody, physical report verification and stable publication belong to
separately qualified owners. App execution remains disabled at this boundary.

## Private approved test execution

Compose original approval selection, current policy/source checks and predecessor
receipts with a fenced task intent in the original short transaction. Execute the
fixed source-bound checks afterward under independent local custody, with one
active slot, persisted numeric progress and explicit owned Stop. Caller withdrawal
ends response disclosure, not accepted work. Close admission and drain both pending
admissions and accepted jobs before closing storage. Do not adopt recorded intent.

Read/Stop require the original actor/client/organization/workspace and current
business policy; renewed approval is not required to control an accepted test.
Only the actual live owner can confirm its cleanup. Save a bounded correlated
report through original immutable artifact ports, then verify its native byte
length and hash on readback. Retain observed cases when source rechecks or evidence
saving fail, without successful task status. A terminal predecessor outcome proves
ordering only, never release eligibility. Public Root/stable transport publication,
installed hosts and parent qualification remain pending; no model or executable
test profile is enabled. The case deadline is cooperative, not process isolation.

The shared test-step bridge keeps one original execution owner across response,
status and Stop requests. Its separate opt-in started/replayed result contains
only the exact original scoped task ID, not a test-pass claim. Recheck original
approved decision/expiry before disclosing that reference. Status/Stop use current
task scope and original action policy independently of renewed approval. Publish
only exact observed task facts through the original serialized-owner or stable-read
boundary and a synchronous send; changed progress or permissions require a fresh
read. The internal task reader uses that actual view without nesting transactions.
Caller/grant withdrawal blocks disclosure while independent accepted work drains.
Root/transport/tool activation and installed-host qualification remain separate.

## Original System-test API integration

Live test status uses a fresh task snapshot captured under the original
serialized/stable publication owner. The internal `publishCurrentTask` callback
passes that frozen, closed DTO to the transport, which decodes and correlates it
again before the synchronous protected send. The initial observation is not
mutated or reused after progress advances. Fixed snapshots and Stop retain their
exact equality publisher; neither a DTO alone nor that older publisher can
substitute for live-read publication. Current task/action authority, lineage,
PostgreSQL locks and fail-closed publication remain unchanged.

Concrete Desktop and Managed Roots connect the fixed profile to original business authorization, approval ledgers, exact saved-build ports and the retained execution/publication bridge. Existing plan-step endpoints carry scoped task reads and Stop; they do not convert reference results into release authority. Metadata preparation calls no execution factory. Old generic wrappers strip test hooks; test-aware wrappers only use original terminal metadata for ordering and never dispatch selected tests or builds. Test status can be read and stopped under current task policy after approval revocation. Recheck original channel fences after awaited facts and synchronously publish inside the actual owner/stable-read view. Fresh credential reads occur outside that view. Drain original admissions and accepted jobs before closing storage. Current evidence covers original Roots, Core/SQLite, HTTP and Desktop approval codecs; browser client decoding, MCP, installed hosts, PostgreSQL and Task9 qualification remain separate.

## Expose fixed tests through existing chat tools

Extend the existing bounded lifecycle build summary with an optional recorded manifest digest. Accept the known internal description retained by original template-created revisions without projecting its private text. Keep strict passive/unknown-field checks and legacy metadata without a digest. Recorded descriptor metadata is no physical-integrity or readiness proof. Plan preview correlates original build/System/revision/lock/manifest; original approved execution independently verifies the real bytes and supported trusted facets. Reuse existing MCP cards for exact test proposals, task status and mutually exclusive Stop. Browser consent keeps the same v21 fingerprint and original popup/chat channels. A known failed task with confirmed cleanup can be corrected only through a fresh exact plan/key and new explicit approval; preserve the failure. Unknown effects grant no retry/adoption. Fixed reference-data software checks enable no model, imported code, release or runtime permission. Actual installed hosts/PostgreSQL and finalI13 remain separate.

## Recorded release candidate preparation

The original application release family has a read-only
`PrepareSystemReleaseUseCase`. It reads the exact workspace/build, refuses a
missing, foreign, unsuccessful or unlocked record, and returns detached candidate
metadata with the recorded build revision. Candidate address and compatibility
derive from the same functions used by `ApproveSystemReleaseUseCase`.
Preparation has no artifact or release-write port. It explicitly reports that
approval is required and artifact integrity and runtime readiness are unchecked.
The original approval path still checks the expected lock before reading bytes,
verifies every original artifact, checks the requested content address and writes
the immutable release through its original repository. Metadata preparation is
partial support for Headless release work; public preparation, separately scoped
approval, original current-policy publication and installed-host qualification
remain separate. A candidate is never a deployment or execution permission.

## Private Headless release review

The passive `systems.prepare-release` grammar pins the exact host, workspace,
System revision, build revision, lock and idempotency key. The private reader
uses original lifecycle metadata and the original candidate preparation owner.
It checks current actor/client and resource rights around awaits, re-reads the
candidate and build, and produces a bounded reproducible draft for separate
`systems.approve-release` approval. Its destination is the original workspace
release; no URL, deployment target or authority override is accepted.

An optional original test-task reference must be succeeded, source-matched and
confirmed clean on both reads. Recorded evidence identity is explicit; its bytes
are not checked by preparation. Missing selected owners never borrow a fallback.
Private facet/configuration bodies are excluded from the planning projection.
The passive comparison grammar pins both original release IDs and uses the
original comparison owner under current read/resource rights, with before/after
source checks. Neither reader verifies physical artifacts or enables a public
Root/tool, approval, release write, deployment or runtime. Those boundaries and
installed-host qualification remain separate Task10/lifecycle work.

## Separate exact Headless release approvals

The original ledger can privately review one standalone `systems.approve-release` descriptor. Its source validator reproduces the original no-effects release preparation under the actual transaction owner and current original workspace/resource policy. The user sees the exact build, internal destination, permissions and unchecked integrity/readiness in the existing popup or authenticated chat. Existing whole-plan/each-change, expiration, revision, denial and withdrawal semantics are retained. Format 6 stores canonical proposal text across JSONB ordering. Default and generic execution remain closed; this approval component writes no release, verifies no artifact bytes and grants no deployment/runtime authority.

## Private exact release publication

A separately selected private approved-step preparer accepts exactly one original standalone release. It reads the existing approved ledger and fence with current actor/client/host/workspace policy, expiry and revision. The publisher reproduces the original candidate and uses the original `ApproveSystemReleaseUseCase`, artifact verifier and immutable repository under the same actual transaction as its causal receipt and shared count. Source and permissions are checked around reads and Save; commit/disclosure uncertainty never becomes a reported successful publication. Replays require their own confirmed receipt and exact original saved release. Content-address or same-actor existence alone grants no adoption. Artifact bytes are only read; publication does not deploy, activate, run, initialize a worker or call a model/provider. A receipt records historical publication, not permanent physical integrity or current runtime readiness. Public Root/tool activation and installed-host/final qualification remain separate. The private causal receipt also binds the canonical hash of the complete original release record, including actor, timestamps, lock, artifacts and compatibility. Capture that hash synchronously before later permission waits; preserve array order and ignore JSON object-key order. Hash values must be synchronous SHA256 strings. Record drift denies replay and final disclosure without claiming fresh physical-byte verification. Recheck original authorization and the approval fence after both receipt/count writes, throwing on denial to roll back all metadata. Final disclosure requires an owner-aware channel-grant check after record verification and a sticky synchronous lifetime check before sending. An omitted disclosure guard denies the send; no ambient grant lookup is permitted inside an owned/stable view.

## Public original release integration

The configured Desktop and Managed Roots now connect the previously qualified original metadata preparation/comparison and immutable publisher to the existing scoped Headless read/review/step APIs. Release approval is standalone and separate from routine build/test plans. Optional recorded test history is selected through its original actual owned task reader; it never proves current artifact integrity. Original publication verifies the selected bytes and commits release metadata, causal receipt and unchanged shared quota atomically. The resulting reference is disclosed only after current owner-aware role/channel/source checks. Ordinary artifact placement is reused through read-only owner-bound adapters; no storage boundary, worker, model, deployment or activation is added. Controlled Core/SQLite, HTTP/TLS, SDK and approval-client evidence is feature-level proof. Actual installed-host/PostgreSQL and final roadmap qualification remain separate tasks.

## Private headless published-system status

The private status adapter reads the original release-input and published
lifecycle services under current workspace, resource and runtime-read policy.
It preserves the original finite state, opaque revision and eligible action
names. It selects a bounded projection before copying; runtime launch data and
raw diagnostics stay internal. Health is recorded metadata, and execution
readiness remains unchecked. Status grants no operational permission.

The current public Headless read parser still rejects this private operation.
Command preparation, consent, execution/replay and concrete owner/channel
publication require their own integration and evidence. Only original eligible
actions are candidates: the published facade currently has no rollback action,
even though a separate lower-level rollback use case exists.

## Private operational consent proposals

Headless operation preparation uses the original release-input reader and the
current original published-lifecycle projection. Exact expected revision and
eligibility, release digests/resources, trusted host-policy fingerprint and
existing quotas form the detached proposal. Both source/status and original host
metadata are reread under current authority; drift denies. The six-action
published facade is preserved, including Install activation and retained data on
Uninstall. Lower-level rollback is not added. Preparation verifies no artifact
bytes and performs no command, provider/model call, runtime bootstrap or window
operation. Original owner-bound approval/execution/replay and public/installed
integration are separate; a displayed descriptor is never a grant.

Existing operations use the original current deployment policy and quotas; only a not-yet-installed release uses current installation defaults. The opaque operation-policy digest binds the exact scoped deployment identity, revision and saved policy without disclosing private identifiers. Install and Activate can stop and deactivate an earlier deployment; the preparation summary identifies the affected release when that effect is present. Exact related-target authorization still belongs to later original-owner approval/execution integration.

## Exact operational context before consent

The private context reader reuses original current/by-ID/list deployment and run
ports. Stop is bound to actual selected run identity, not only an opaque revision;
replacement runs can share revision numbers. Install follows the original first
active matching-profile selection. Activate follows the stored previous pointer,
including original missing/inactive no-effect cases. An affected different host
is unsupported and denied before any effect.

The proposal binds complete relevant current/prior metadata, saved policy,
runtime-instance identity and active prior-run set through an opaque context
digest. Safe affected-release source metadata is returned only after original
workspace/resource checks. Context, source, status and host-policy drift deny.
The 128-row returned-collection and existing combined resource/reply bounds remain
enforced. Physical IO/runtime qualification and actual owner-held approval,
execution/replay and public/installed integration remain separate work.

Before disclosure, recorded installation release identity/digest must match its authorized original release-input source, for both current and affected earlier snapshots. A stable mismatch denies the automated proposal. This is metadata consistency only; physical artifact integrity remains unchecked and original operator recovery paths retain their own policy.

The private operational consent layer accepts one v23 standalone lifecycle
intent through the original plan ledger. It reuses existing popup/chat decisions
and permission owners, requires exact preparation reproduction in the actual
transaction owner, and binds both current and affected-release resources. JSONB
stores retain canonical encoded intent. Current runtime scopes and fresh original
metadata are required for a new approval. Generic step execution stays denied
until the original command owner and causal/publication paths are qualified.
Public Root, MCP and installed-host operation qualification remain pending.

The private operation-attempt journal accepts no runtime or lifecycle port.
Actual owning transactions recheck policy and exact preparation before reserving
and issuing one continuation. A host-incarnation/workspace lease fences competing operations.
The same live caller can cancel before issue; unknown interrupted attempts cannot
be adopted or cleared by this seam. Only an original immutable causal witness
can settle the issue. Replay rechecks current authority and that witness, then
returns an explicitly historical bounded observation. The original executor must
still establish its own command/result custody, physical checks and final current
publication; journal tests cannot substitute for that integration.
The host-incarnation lease does not prove serialization across app restarts. The
execution layer must separately check unfinished work from earlier app starts.

The original deployment persistence adapter now exposes a private exact audit
point reader alongside its unchanged insert-only writer. Causal consumers use
the actual authorized organization partition and original event key, require an
immutable revision and validate finite detached fields. Whole audit history is
not loaded. A point observation is neither an approval nor complete operation
proof; the execution owner must still bind it to its issued command and result.

The private Headless operation executor owns the original command invocation,
guarded original metadata and immutable causal result together. Existing typed
repositories retain their CAS and pointer rules. A bounded workspace snapshot
fence detects concurrent changes while each retry uses its own shadow state.
Runtime/database calls never run in retryable metadata callbacks. Effect counts
are aggregated by finite port method, so larger releases do not grow one trace
entry per artifact. Original release artifact and runtime mapping controls stay
intact; a generic build with no qualified runtime mapping remains unavailable.
Results distinguish original success, known returned failure and uncertainty.
Unknown mutating replies cannot become failure proof through catch-written
status. Scope-bound original audit points and immutable executor-owned evidence
support replay without new effects. No automatic adoption or clearing of unknown
leases occurs. Installed hosts, public wiring and final qualification remain
separate from the controlled Core/SQLite software tests.

Private stored-operation dispatch selects only one exact original approved
request. Its metadata adapter has no command/runtime capability; the host bridge
invokes the original executor with original approval checks in each actual
owner. Current permissions and intact accepted attempt/result evidence guard
historical replies. A separate owner-aware channel guard remains mandatory after
evidence verification. Explicit existing serialized-owner/stable-reads publication
modes prevent a missing capability from choosing a weaker path. A callback can
enter proof/send only once, including under an unexpected retried wrapper. Lost
publication acknowledgement remains uncertain and grants no automatic resend.
Shutdown drains publication alongside execution. No public tool, window grant,
installed-host or full-roadmap qualification follows from these private tests.

The public lifecycle read boundary preserves the original System deployment
read use case through a narrow metadata-only dependency interface. Its concrete
host factory uses original persisted release/System/instance/run metadata,
recorded Model identity and original bindings. Current plan-review registration
and exact owner identity surround every await; operation preparation keeps its
full action permissions during nested status reads. Current conditional ModelRead
is retained. Existing MCP forwarding accepts only exact passive targets and safe
correlated replies. No read initializes runtime/catalog/artifact services or
grants execution, approval, window or physical-readiness authority.

The approved-step lifecycle result distinguishes known completion (including
a known failure), historical replay and uncertainty. Its finite shared contract
correlates step/fingerprint/decision/workspace and carries historical observation,
not live state or readiness. The original private decoder still binds exact
release, action, operation context, System and revision before any disclosure.
Public shape validation cannot substitute for that original evidence. Explicit
support is required and legacy variants reject the new fields/kind. Actual
execution/disclosure composition and installed/final evidence remain separate.

Provided capability objects need an explicit `allowSystemOperations: false`
for a legacy-only reply type. Omitted options stay default-off. Structurally
erased or optional flags keep the full union because the runtime object can
still own a true flag. The original closed Context/data reply helpers explicitly
set false; they enable no lifecycle action or additional permission.

The shared existing-plan-step bridge selects only the original stored lifecycle
request. It validates exact host/workspace/fingerprint/approval/step before
execution and takes expiry only from that selected decision. Original permission,
source/context checks, effects, immutable custody and current one-use result
publication remain with the original owner. Known failed outcomes remain failed;
uncertain effects remain unconfirmed. Transient questions and substituted action
bodies/deadlines deny before dispatch. Shutdown drains the original owner.
Public Root/transport activation, native/database journeys and window authority
remain separate; this bridge enables none of them by itself.

With an own strict-true operation opt-in and complete original native primitives,
the Desktop/Managed plan-step owners select the original standalone approved
action. The host supplies original owner-scoped metadata and current business
permissions; native configuration cannot replace those readers or authorization.
The trusted profile/definition placement is independent of permission to build.
Preparation calls no native effect method. Execution reuses original commands,
data retention and uncertainty. Current caller/operation and resource rights are
rechecked, with a distinct owner-aware channel check last before delivery.
The host dispatch fence drains active commands and result publication before
storage shutdown, including late idle replies and concurrent callback attempts.
No idle response owner is retained globally. Missing/active/inherited/partial
configuration denies execution. Actual production Root/transport activation,
installed-host journeys, windows and final qualification remain separate.

Original operational plans and historical result projections are now connected
through configured pinned Desktop HTTPS, authenticated Managed HTTP and MCP.
Only strict-true trusted operation configuration admits the plan/reply family.
The existing original step owner still selects the saved standalone decision,
reauthorizes exact actor/client/workspace/resources and invokes the original
six commands. Browser popup/chat routes expose the original operational preview
only with the existing current publisher. SDK schema and canonical parsing both
reject unknown fields/actions; preview must exactly match fresh preparation.
Neither preview nor schema acceptance authorizes execution. Results retain the
original final owner-aware current-channel proof and one-use publication.
Controlled SQLite/TLS/SDK evidence preserves missing-consent, disabled capability,
stale/forged preview, malformed private reply and revoked/lost-current denials.
Production Root/native activation, installed Desktop/PostgreSQL journeys, saved
window reveal and final qualification remain distinct pending agent work.

## Production System lifecycle composition

Desktop and Managed Roots connect separately approved original lifecycle steps
to their existing deployment runtime, artifact reader, database lifecycle,
revocation repository, release-binding resolver and default host policy. The
headed deployment owner and headless owner share these original components;
headless execution does not borrow the headed wrapper that may open a window.
Original popup/chat readers supply exact action preparation, and the server app
passes the operation capability through its existing route handlers.
Managed composition uses a passive readiness peek: no lookup/effect occurs at
capture, an unavailable owner denies, and retirement permanently closes access.
No initializer runs during action preparation. Unknown ownership or results do
not create retry authority; original data retention, audit, source/resource and
current-channel checks remain intact. Production Root tests use canonically
installed Foundation definitions, original builders and real file artifacts and
SQLite runtime databases. Raw reserved-definition conflicts remain denied.
Managed Core/SQLite publication is controlled test evidence, not PostgreSQL/RLS
qualification. Saved-window display, installed Desktop/PostgreSQL journeys and
final roadmap qualification retain their separate owning tasks.

## Private saved System window reads

The private Desktop/browser System connection uses the original three-field
delivered-position envelope. A separate IPC channel and exact same-origin POST
bind the current interactive owner/document to the original delivered queue;
the caller cannot choose another System or revision. Both content families share
existing concurrency bounds and the 8 MiB private response policy. Central
browser policy retains exact non-public WorkspaceRead/AssetRead, with original
Model/resource checks in the owning scoped reader. The Root callbacks reuse
original tenant point repositories, initialize no catalog/runtime and retain
current actor/policy around waits. Native System production activation remains
explicitly off until renderer-hook integration and focused checks. These private
connections add no public evidence selector, tool or backend effect.

The shared native saved-System components now display exact composition,
component, validation and saved build/test/publication contents. They reuse
`SystemCompositionPreview` and the original Asset staging lifecycle, generalized
only by its private contents type. One shared manual-surface frame keeps the
original workspace, dialog state and focus ownership while a connected saved
view is visible. Pending DOM stays hidden and inert. A failed mount, dirty
navigation, hidden document or revoked lease cannot establish visible readiness.
Private reply correlation keeps ordinary views current-only and matches saved
evidence to its exact historical source. Text is escaped; large optional details
are opened on demand and display a bounded sample. Report verification is
separate from overall execution readiness and unchecked build/release artifacts.
These components activate no host, private transport or public tool; those
connections and installed-host journeys remain separate Task12/13/14 work.

The application reads one exact current saved System/revision for existing
open-System, selected-component and validation intents. The original repository
point readers retain their receivers; no listing, writer, initialization, build,
artifact-byte, provider or runtime port is supplied. Captured interactive actor,
workspace, lease and independent Model/resource read rights remain current around
all awaits. Original snapshots are compared again before returning a detached,
immutable private body within the existing 8 MiB complete-view envelope.
Saved labels remain display data rather than identifier-only wire fields.
This reader is only application support: exact delivered-command binding, private
transport, native rendering and saved build/test/release views have separate owners.
Broker context remains identifiers only, and a saved view grants no edit,
approval, publication, execution or parent qualification authority.

The private delivered-System adapter uses the existing exact three-field saved
contents request envelope internally. It captures only an original delivered
queue entry, derives the System intent there, and retains command expiry,
terminal position, actor/document/lease and original method identity around
awaits. A separate original repository composer selects the explicit matching
organization partition; no ambient fallback or initialization is available.
Core and SQLite tests read nested saved compositions through readonly point
owners and preserve all stored records. No broker context or acknowledgement
is produced. This does not activate private app transport, native rendering,
new presentation actions, saved build/test/release views or installed-host tests.

## Private saved build, test and release window data

Finite private selectors bind exact System/revision IDs to a build revision,
release digest or saved test task/artifact descriptor. They add no public window
action or broker body. Original organization-scoped readonly repositories and
current interactive actor/lease/workspace/resource rights remain authoritative.
Only this trusted evidence composition enables historical saved revision reads;
ordinary System/composer/validation readers remain current-only by default, and
request data cannot enable the option. Archived and foreign records still deny.
The original verified artifact port accepts an optional `maximumBytes` and
forwards it to existing bounded storage retrieval. It rejects oversized declared
sizes before retrieval and retains hash/size checks; two-argument consumers keep
their existing behavior. Reports use the existing64KiB limit, separate current
artifact-read permission and a detached byte/hash check. The original saved
report envelope must match the selected task/profile and saved manifest digest.
A shared report-body codec retains all original count/case/cleanup controls;
the full-source Headless report decoder still validates its entire source.
Build/release views do not claim artifact integrity; only selected report bytes
are verified. Source/build/release and current rights are rechecked before the
immutable app-only body. No agent impersonation, task control, compiler, writer,
provider, Model or runtime owner is present. Public selectors/transports, native
view presentation, installed-host journeys and final qualification remain separate.

The readonly artifact projection retains a private synchronous currentness callback for its original read and authorization methods. The evidence reader captures that method and checks it through final publication currentness, including after the last policy await. This denial-only callback grants no read permission or wire capability.

## Consented native saved-System presentation

Both configured production Roots connect the existing current/evidence owners to
the original private delivered-position lane. The shared MCP presentation tool
adds only `show-system-evidence` with the original exact build, publication or
test selector. Ordinary System/component/validation views remain current-only;
historical evidence retains its exact source. Current ModelRead applies to saved
model bindings, and verified report bytes require separate current ArtifactRead.
Final private publication rechecks all observed rights and original method, actor,
document, lease and queue proof. Build/publication bytes remain unchecked.

Both app hooks stage complete captured data in the original shared native surface.
A connected current native view must reveal before acknowledgment or minimal
context publication. Summaries are not readiness. The same manual draft/dialog
tree stays mounted and returns on revoke; backend jobs and approvals remain
independent. Native Studio/customization presentation identity stays stable across
reveal. Controlled Core/SQLite Root tests do not replace installed Electron,
official-MCP, Managed PostgreSQL/RLS journeys or final roadmap qualification.

## Original System design preview through MCP

The build-plan preview tool handles `systems.apply-edits` by reconstructing the
original read-only design preparation. Before returning a preview, it reproduces
the exact desired request, required scopes and summary. A stale source or changed
digest/summary denies; preview grants no approval and saves no revision. The
original scoped approval and execution owners still independently revalidate.
The finite public preview stays flat, with its fingerprint alongside its fields.

The existing main/preload and browser review readers accept the original v23
published-System operation preview. These are passive display codecs; the trusted
current window, original decision service, exact fingerprint and operation owner
still control approval and execution. Popup and chat use the same readers.

### Original background work and runtime accounting

Configured headless producer accounting follows the same original build and fixed
reference-test owners. Queued responses retain their original background work
through artifact/evidence and cleanup completion. Private uncertainty cannot be
cleared by a stored status or task identifier. Original controls and disclosure
policies remain separate from cached completion observation.

The deployment runtime port optionally prepares one-use original method
invocations. Wrappers preserve the original capability and receiver, and selected
execution refuses untracked fallback. The current trusted reference runtime
implements awaited session metadata; a running DTO does not execute a model in
those methods. Only that concrete implementation proves its method closure.
Future native adapters must retain their actual process/control/cleanup lifetime.
Root/shared broker activation and actual-host/global qualification remain separate.
