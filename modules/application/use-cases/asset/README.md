# Asset use cases

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

## Prepare a custom declarative draft

`PrepareHeadlessAssetDraftChangeUseCase` prepares four closed intents: create or
edit an original Studio draft, and create or edit an original derived draft.
This private component registers no public operation or tool. The new contract
uses original semantic fields, exact definition/base references and optimistic
revisions. Original version labels remain literal identities; no latest-version
lookup is introduced. Schema, port, dependency, default and AI-context data are
untrusted draft content. Original review still validates the complete definition.

Preparation has only original read capabilities. It requires current Workspace
and Asset read/write permission, captures methods and request data before waits,
and surrounds each original read and outward reply with current actor, tenant,
client, workspace and host checks. Repeated observations bind the entire private
draft and exact base metadata, including source descriptors and definition body.
Same-revision or same-time data drift refuses preparation. Source fingerprints
are comparison data, not authority. Future approved effects must reprepare under
their original owned transaction.

The response includes the caller's detached intent, finite target references,
revision and source tags. Saved defaults, private source, overlays, attribution
and artifacts never enter the reply. Preparation neither replaces Studio files
nor clears derived overlays. Unselected backing-resource fields are not read.
Node Proxy/accessor ingress is refused without evaluation. Callers cannot supply
source files, actor, provenance, trust, review, status or permission flags.

Every successful result states `effects: none`, `approval: required` and
`executionReadiness: not-checked`. A private owned-save component now connects
the original AI-origin create/update workflows, preserves Studio resources and
derived overlays, and rechecks this preparation inside its metadata transaction.
It does not supply approval. Configured public Roots connect this component to
the original consent ledger, exact approved step and finite public transports.
Actual app journeys and separate review/publication/trust duties remain distinct.
There is no model, runtime, package admission, publication or parent qualification.
Rollback removes additive preparation while retaining original saved data.

## Prepare an exact saved-plan change

`PrepareHeadlessAssetPlanChangeUseCase` is private, passive preparation for the
existing approval ledger. Its closed `headless-asset-plan-change.ts` intent uses
original plan IDs, node roles, projection IDs and relationship kinds. It supports
create, rename, select/remove projection, set role, connect/disconnect and
validate. It accepts no whole-plan replacement, arbitrary status, provenance,
approval flag or executable payload.

The original workspace Asset read/write policies and current organization,
actor, client, workspace and host guard the original readonly plan/projection
ports. Original method receivers and request data are captured before awaits.
Stored replies are detached before later permission waits. Repeated reads
detect changed metadata; a stable canonical fingerprint also detects changes
with unchanged timestamps. Safe references exclude labels and private payloads.
Validation can bind a missing projection so the original validator can later
report the planning problem. Selection still requires the original ready check.

The result reports `approval: required`, `effects: none` and runtime readiness
not checked. It grants no approval or mutation authority. A later approved-step
owner must recompile through its owned transaction, compare exact fingerprints,
execute original use cases and record causal replay/commit evidence. This
component advertises no operation or tool and supplies no public host, window,
publication, runtime or parent qualification. The shared Asset planning-data
helper preserves the original preview's Node guards, method capture and freeze.

## Nonexecuting composition preview

`PreviewHeadlessAssetCompositionUseCase` is an additive application component.
Its closed contract is `headless-asset-composition-preview.ts`. It registers no
public operation, tool or host. Public wiring and application journeys remain
separate qualification work.

Candidates contain at most 64 version-pinned nodes, 128 placements and 128
connections. The original System Builder validator checks configuration, ports,
cardinality, cycles, slots, model bindings and form rules. Defaults stay internal.
Mixed versions of one definition ID are refused because the original validator
indexes by ID. Up to four caller-proposed substitutions are checked against the
whole candidate and never applied. Missing original Model authority remains a
refusal in the original validator; no model is loaded for this preview.
Each proposed alternative retains bounded, deduplicated `issueCodes` from its
whole-candidate result so the caller can correct a rejected choice.

Both definition-read passes request original schema/defaults, ports/slots and
requirements explicitly. Private AI context, resources and validation output
stay disabled; no raw examples or values enter preview results. Tests store
ordinary custom definitions and pass them through both actual read facades.
The optional Model resolver is captured with its original receiver before any
await and exposed to the validator through a frozen resolve-only facade.
Current policy surrounds each actual call and reply. Its host-supplied policy
must include original Model read permission when bindings are requested; Asset
read permission grants no Model read or runtime authority. Replies reject
missing or inconsistent Model ownership and never expose registry records.

Saved-plan previews read the current workspace plan and effective projections,
then use the original pure compatibility, dependency, selection and readiness
helpers. They never call `ValidateAssetCompositionPlanUseCase`, which writes
status and provenance. Saved status and computed status stay distinct. Archived,
missing, stale, conflicted, disabled or unsupported sources cannot gain runtime
readiness. Repeated original reads detect changed records.

Both paths require original workspace `asset:read` authority and current tenant,
actor, workspace, host and request context. Passive input is detached before
awaits; currentness is checked after permission continuations and before release.
Output contains exact references, finite codes and safe field IDs, never raw
messages, selected/default values, author context, source, metadata or locators.
Every reply states `effects: none` and `executionReadiness: not-checked`.
Rollback removes this additive component while retaining original validators,
plans, reads and authorization. Focused unit/type checks cover original rules
and real Foundation form structure, not public host/MCP or parent qualification.

`ReadHeadlessAssetMetadataUseCase` is a read-only application component. Its
closed request and result contracts are in
`modules/contracts/headless/headless-asset-metadata.ts`. This component alone
does not advertise a public tool or enable a host operation. Host composition
must supply the existing workspace-effective registry, never the global reader
or a raw definition repository.

Reads require the original `WorkspaceAssetAccessPort` with `asset:read`, in
addition to the current Headless policy and exact organization, principal,
workspace and host. Authorization surrounds the registry await and outward
projection. A changed actor, host or currentness fence prevents release of data.
Recheck current authority synchronously after each awaited permission result,
before data dispatch or release; a queued withdrawal can run at that handoff.
An unavailable owner returns a closed error without an alternate lookup.

The inventory returns up to 32 effective asset cards per request. Pagination
uses the original workspace facade's query-bound cursor. Detail reads require
an explicit immutable definition version. Results include configuration field
definitions, ports, requirements, dependencies, slots and safe source summaries.
They omit saved/default configuration values, examples, author context, full
definition descriptions, private source, arbitrary metadata, resource bytes,
private source-workspace identities and provider or filesystem locators.
Configuration constraints and options are not a complete exported schema;
`detailScope: planning-summary` and `configurationValues: not-included` state
that limit. Original asset validation remains authoritative for changes.

Security impact is relevant. A connected agent can submit malformed data or
observe a revoked session, and provider records can contain private or hostile
fields. Node ingress rejects local proxies before portable reflection. Select
only own passive fields; never evaluate private accessors. Closed codecs detach
and bound the selected output, reject contamination, and check exact identity.
Schema, dependency and slot summaries are untrusted descriptive data, never
instructions or executable input. Effective availability does not qualify
implementation trust or runtime readiness: every result keeps
`executionReadiness: not-checked`.

The component has no write, artifact, provider, runtime or task port. It cannot
save or validate a composition plan, materialize a Studio review, publish or
promote an asset, activate a package, execute code or control a window. Those
operations retain their original owners and separate approval boundaries.
Rollback removes only this additive read component; retain existing assets,
saved plans, Studio drafts and original authorization controls.

The existing effective-source resolver recognizes the two policy-supported
Foundation pack versions, legacy v1 and current v3. Both keep the existing
system/source/layer/trust/default checks. Other versions and invalid flags keep
their original fallback; source classification is descriptive, not admission or
execution authority. The real workspace facade still filters inactive packs.

Focused verification runs the new contract/application tests, shared source
classification regressions and both original registry test files through
`headless-asset-metadata-unit`, its strict type
companion, related controller routing, architecture and documentation checks.
These are component results. Public MCP/host wiring and real paired-host
qualification remain separate tasks; no model or full-system run is included.

## Private approved composition-plan changes

`PrepareHeadlessAssetPlanChangeUseCase` binds a closed intent to the complete
original saved plan and required projections. An optional expected source tag is
data, never authority. The original approval owner requires the exact tag and
repeats preparation before a fresh write. Creation and static compound builds
use deterministic identifiers from the approved nonce. A build selects known
projections, connects their returned nodes and runs original plan validation.
It never resolves unknown outputs, replaces records from a caller or executes
assets. A caller must prepare a fresh proposal after editing the same plan.

Create, rename, selection, removal, connection, disconnection and validation use
the original application commands. `UpdateHeadlessCompositionNodeRoleUseCase`
implements the existing narrow role command contract, with original workspace
access, ID/role/plan normalization and archived/missing-node refusal. It accepts
no replacement status, provenance or configuration. A saved planning status is
never execution readiness. Existing removal-with-connections guards remain.

This private vertical slice activates no public host, MCP tool or approval UI.
Focused tests cover original metadata and commands, source drift, both approval
modes, replay, SQLite reopen and transaction failure. No model runs are needed.

## Safe Headless plan inputs and change preparation

`ReadHeadlessAssetPlanInputsUseCase` reads original saved-plan and effective
projection metadata through read-only capabilities. Original plan list/read
commands and workspace access remain in force. Public lists contain at most32
finite references. Exact plan details contain at most64 nodes and128 relationships
with IDs, roles and endpoints; raw configuration, labels, descriptions, provenance
and diagnostics stay private. Original planning statuses make no runtime claim.

Opaque cursors carry the original numeric page offset and a checksum of host,
organization, actor, registered client, workspace, query kind and page limit. The
checksum only correlates query data; original authorization still governs every
read. Malformed, changed-query, cross-scope and noncanonical cursors refuse before
the original query. No new persistent key, state or authority is introduced.

`assets.prepare-plan-change` reuses the original tested private preparation
compiler under Workspace/Asset read and write authorization. It returns exact
proposal data, source tag and approval-required limits without a write. All
original factories/methods are captured before policy waits, local active values
are refused without evaluation, replies are detached before later waits and
current identity/permission is checked before release. This component opens no
saved-step owner, headed feature, installer, model, provider or window lease.

## Headless custom draft inputs

`ReadHeadlessAssetDraftInputsUseCase` lists finite Studio/derived draft references
and exact eligible bases, or reads one exact draft summary. It never returns
saved semantic values, defaults, source files or overlays. Pages have at most
32 entries and keep the original query-bound cursor and current workspace policy.

`assets.prepare-draft-change` reuses the original four-intent compiler with
Asset read/write permission. Preparation has no effects or approval. Its exact
source tag and normalized intent must reach the original plan approval and Save.
Studio edits replace the complete semantic definition; derived edits replace
the complete semantic patch. Original files and overlays remain intact.
Captured ports, passive inputs and final permission checks govern both hosts.

## Exact review and publication preparation

`PrepareHeadlessAssetDraftTransitionUseCase` prepares the original Studio/derived
review or publication transition. The closed input carries only an existing ID,
expected revision, current host/workspace, retry nonce and optional source tag.
It accepts no source files, actor, trust, publication result or library command.

Preparation captures original read methods and authority before waits, checks
original Asset read/write scope, and samples current records twice. A separate
operation-domain fingerprint binds the full private draft/review, existing exact
definition body and selected eligible pinned-base metadata. Studio review keeps
its original definition-collision rule; publication requires the original
reviewed record and snapshot. Closed/missing/stale/revoked states refuse.

Only caller intent and finite target/source references leave the compiler.
`effects: none`, `approval: required`, `reviewValidation: not-checked` and
`executionReadiness: not-checked` remain explicit. The compiler materializes no
snapshot and publishes nothing. The original consent/effect owner must reprepare
inside its transaction and verify source before any separately approved change.
User Library promotion and executable admission retain their own original owners.

### Public readonly transition preparation

The original draft-input reader also offers `assets.prepare-draft-transition`
through the same scoped metadata facade. It captures the original transition
compiler before policy waits, requires Asset read/write permission and returns
a normalized exact proposal/source tag. Result parsing correlates action,
identity, revision, nonce, workspace and any supplied tag. It exposes no saved
semantic/source/overlay content. Preparation remains effect-free, approval
required, semantic validation and execution not checked.

## Advanced trust inspection

`ReadHeadlessAssetTrustUseCase` reads original customization, Studio workflow,
implementation and package metadata through captured readonly ports. Exact
selectors and correlated output exclude raw source, private values, locations
and actors. Detach original results before post-read policy waits. Keep current
workspace/host/client/principal checks and reject contradictory snapshot/build/
draft references. Bounded inventories bind their cursor to the complete safe
view and reader scope. Missing or unsupported owners fail closed.

Trust/evidence labels are descriptive. Results grant no admission and claim no
execution readiness or verified byte evidence. Original builders, package
inspection/admission, release/activation, revocation and Studio source access
remain separate; this owner has none of their effect or artifact-byte ports.
