# Asset Authoring, Customization, and Override Management

- Status: current
- Implementation: semantic draft/revision/override authoring plus the bounded Asset Studio source-proposal and human-review workflow are current
- Related decisions: `docs/adr/ADR-0018-asset-authoring-customization-and-overrides.md`, `docs/adr/ADR-0035-layered-derived-asset-customization.md`
- Verification: `docs/architecture/architecture-verification.md`

## Private Headless draft preparation

The additive `PrepareHeadlessAssetDraftChangeUseCase` reuses original Studio and
derived record readers, normalizers, Workspace Asset access and exact-base target
catalog. Four closed declarative create/edit intents bind revisions and private
source observations without writes. The response returns caller-provided content
and finite target/source references; saved values and backing resources stay
private. Source tags grant no permission. Existing files and derived overlays are
preserved. Original review remains responsible for complete semantic validity.
No source/code admission, trust or publication is added. Original approved-step
transaction integration now has a private original-command save component;
configured public Roots connect it to the original approval and Save workflow.
Preparation alone grants no write authority or parent qualification. See the owning
Asset use-case README and Headless threat model for currentness and denial rules.

The private save composer uses only repositories from the supplied owning
transaction, explicit existing host definition placement and original workspace
policy. It reparses the exact source-bound intent before original AI-origin
Studio/derived create or update. Studio edits retain the original verified files;
derived edits retain overlays and exact base lineage. New Studio drafts receive
one passive generated declaration resource. Full semantic validation, review,
publication and executable admission stay with their original separate owners.

The save store shares the existing receipt lifetime and client/workspace quota.
Current authority and approval fences surround metadata commit; exact retry
replays its causal finite reference without another effect. Artifact writes are
immutable external effects, verified before acknowledgement but not physically
atomic with metadata. Failure preserves uncertain content. There is no new
storage service, cleanup authority or public tool in this component.

- Effective asset projections: `docs/architecture/effective-asset-projections.md` and ADR-0019 define how authored/customized records become workspace-scoped effective projections with explicit status/blockers.

## Purpose

Asset authoring/customization defines the architecture baseline for **asset authoring**, **safe customization**, and **explicit override management** without weakening workspace isolation or User Library reuse boundaries.

This document is the canonical architecture reference for asset authoring, customization, and override management.

## Relationship to upstream foundations

- Workspace foundations established explicit workspace scoping and isolation.
- User Library reuse established explicit promote/link/copy/import relationships and conservative provenance/effective-source semantics.
- Asset authoring/customization extends these foundations with controlled authoring/customization vocabulary.

Asset authoring/customization depends on User Library reuse status documented in `docs/architecture/user-library-and-cross-workspace-reuse.md` and ADR-0017. If transport/UI composition claims for User Library reuse regress, asset authoring/customization must treat those surfaces as prerequisites/deferrals and must not assume they are available. Promote/import UI flows and broader effective-source composition surfaces remain conservative; asset authoring/customization must not imply unavailable User Library behavior already exists.

## Vocabulary

- **Authored asset**: an asset created by a user through explicit authoring workflows, with an owning scope and revision history.
- **Workspace-authored asset**: an authored asset owned by a specific workspace.
- **User-authored asset**: an authored asset owned directly by the User Library scope (deferred unless a later canonical decision explicitly introduces direct User Library authoring).
- **Customization**: a user-initiated, explicit change to safe editable fields of an existing asset context.
- **Override**: a non-destructive customization layer applied against a base asset reference.
- **Override record**: a durable workspace-scoped record capturing override intent, changed fields, status, and provenance.
- **Customized asset**: the effective asset view produced by applying safe customizations/overrides to a base asset context.
- **Derived asset**: a workspace-owned asset produced from another source (linked, copied, imported, or system-derived) with provenance to that source.
- **Editable draft**: a mutable pre-publication authored/customization revision.
- **Published authored asset**: an immutable published authored revision unless later canonical decisions explicitly introduce controlled amendment.
- **Asset revision**: an explicit revision/version unit for authored assets or override evolution.
- **Base asset**: the source asset that customization/override targets.
- **Customization target**: the specific asset relationship being customized (linked reference, detached copy, imported copy, or system-derived source).
- **Override scope**: where an override is valid (asset authoring/customization baseline: workspace-local scope).
- **Override status**: lifecycle state of an override (draft, published/active, superseded, conflicted, archived/deprecated as later canonical decisions define).
- **Override provenance**: safe lineage metadata for override origin and transformation context.
- **Detached customization**: customization on a detached workspace-owned copy.
- **Linked customization**: customization applied against a linked reference via workspace-local override behavior.
- **Conflict**: explicit mismatch between base version assumptions and current base state.
- **Resolution**: explicit user-visible action to reconcile a conflict; never silent.
- **Promotable authored asset**: a workspace-authored or customized asset revision eligible for explicit later promotion workflows.
- **Safe editable fields**: explicitly allowlisted, validated, user-facing fields permitted in asset authoring/customization editing.
- **Non-editable source fields**: protected fields and internals that cannot be modified in asset authoring/customization baseline.
- **Layered derived customization**: a workspace-owned draft pinned to exact semantic and implementation bases that stores sparse semantic changes plus an optional bounded source-overlay descriptor.
- **Source overlay**: the changed-file portion of a customization. Raw relative paths and source text exist only inside an authorized authoring proposal/artifact boundary; durable structured records retain bounded counts and an immutable artifact descriptor.
- **Review materialization**: the fail-closed assembly of unchanged base source plus the changed-file overlay into a complete immutable source snapshot for human review, build, and release gates.

## Scope definitions

### What asset authoring means

Asset authoring means creating new assets with explicit ownership scope, safe editable fields, revision state, validation diagnostics, and provenance metadata.

### What asset customization means

Asset customization means changing allowlisted safe fields on an existing asset context while preserving ownership boundaries and source immutability constraints.

### What an override means

An override is the explicit non-destructive representation of divergence from a base asset reference. Overrides do not mutate the source record directly.

### Workspace-local authored assets

Workspace-local authored assets are owned by one workspace and require explicit workspace ID at creation/read/edit boundaries.

### Customized assets

A customized asset is an effective result combining a base asset relationship and one or more explicit safe overrides/draft revisions within allowed scope.

### Override records

Override records are durable, explicit, workspace-visible records that capture what changed, against which base version, under which scope/status/provenance.

## Ownership and scope rules

1. Workspace isolation remains default.
2. Workspace-scoped authoring requires explicit workspace ID.
3. User Library remains separate from workspace and system foundation scopes.
4. System-owned assets remain system-owned.
5. `system.foundation@1.0.0` is immutable.
6. Linked user-library customization must never silently mutate user-library source.
7. Detached copy customization edits the workspace-owned copy.
8. Imported workspace asset customization edits target workspace copy only.
9. Customizations must be explicit and user-visible.
10. Override records must be durable and safe.
11. No hidden propagation execution.
12. No live workspace-to-workspace linking.
13. No collaboration permissions/multi-user auth model in asset authoring/customization.
14. No pack import/export or marketplace behavior.
15. No hidden/default workspace behavior.
16. No startup seeding.
17. No legacy/global auto-migration.
18. Public contracts/provenance/diagnostics/UI must never expose raw paths, storage roots, provider payloads, prompt text, workflow JSON, tokens/secrets, stack traces, command lines, environment values, bytes/blobs/base64, or signed URLs.

Authorized customization-target details plus Asset Studio source and diff
responses are the narrow exceptions for an authoring session: they may expose
bounded logical relative source paths and source text after workspace
authorization. They never expose host filesystem paths. Those values remain
outside Asset Kernel metadata, list/readiness DTOs, logs, and safe diagnostics.

## Ownership model by source relationship

### Workspace-local authored assets

- Created directly into workspace scope.
- Workspace-owned by default.
- Not visible cross-workspace unless later explicit promote/copy/link/import/export workflows are performed.

### User-library authored assets

- Direct authoring into User Library is **deferred** in asset authoring/customization baseline unless later canonical decisions explicitly scope it.
- asset authoring/customization should assume workspace-first authoring and explicit later promotion patterns.

### Customizing linked user-library assets

asset authoring/customization allows only explicit safe options:

- create a workspace-local override record against the linked relationship; or
- create a detached workspace copy and customize that copy; or
- require explicit user choice between local customization and later controlled source update workflow.

Silent source mutation is forbidden.

### Customizing detached copies

- Detached copies are workspace-owned.
- Customization applies to detached workspace asset.
- Provenance must preserve source lineage.

### Customizing workspace imports

- Imported assets in target workspace are target-owned detached copies.
- Customization applies only to target copy.
- Source workspace record remains unchanged.

### Customizing system-owned assets

- System source remains immutable.
- Any customization must be represented as workspace-local override and/or derived workspace asset.
- No mutation/copy of `system.foundation@1.0.0` ownership semantics.

## Authoring model (architectural shape)

Authored assets should conceptually include:

- authored asset ID;
- workspace ID or owning scope;
- asset kind/type;
- display name;
- summary/description;
- safe editable fields;
- revision/version;
- status/lifecycle;
- provenance;
- created/updated timestamps;
- validation diagnostics;
- safe metadata.

asset authoring/customization starts with conservative editing scope and does not permit arbitrary mutation of all asset internals.

## Override model (architectural shape)

Override records should conceptually include:

- override ID;
- target workspace ID;
- base asset reference;
- base asset version;
- base source kind;
- override scope;
- editable fields changed;
- override values or safe patch summary;
- status/lifecycle;
- provenance;
- created/updated timestamps;
- actor/request context when available;
- diagnostics/safe metadata.

Override records must **not** contain:

- raw file bytes/blobs/base64;
- raw local paths or storage roots;
- provider payloads;
- prompt text (until explicitly/safely designed in later canonical decision);
- workflow JSON (until explicitly/safely designed in later canonical decision);
- tokens/secrets;
- stack traces;
- command lines;
- environment values;
- signed URLs.

## Safe editing scope baseline

### Safe editable fields (initial)

- display name;
- summary/description;
- tags/classification when existing contracts support them;
- explicitly allowlisted user-facing configuration fields;
- safe metadata keys that satisfy sanitization rules.

### Custom asset type classification

The asset authoring/customization creation UI uses the allowlisted `classification` editable field to capture the user's intended custom asset type without expanding the Asset Kernel contract surface. Supported UI classifications are:

- `workflow-asset`: reusable workflow or process building block.
- `system-asset`: reusable system or subsystem building block.
- `component-asset`: reusable interface/component building block.
- `data-asset`: reusable data or dataset-oriented building block.
- `model-asset`: reusable model-oriented building block.
- `tool-asset`: reusable tool/action building block.

These classifications are user-facing authoring metadata on workspace-local drafts and authored records. They do not grant runtime execution capability, mutate system-owned assets, or replace the canonical `AssetType`/`AssetFamily` vocabulary.

### Deferred/higher-risk fields

- raw prompt text;
- workflow JSON;
- provider payloads;
- runtime execution settings;
- storage locations;
- binary/resource content;
- credentials/tokens;
- environment variables;
- arbitrary JSON blobs.

These remain deferred pending explicit schemas, validation, diagnostics, and tests.

## Asset Studio implementation workflow

Asset Studio extends, rather than replaces, authored definitions. An author
selects an exact definition version, starts a separate implementation draft,
and submits either a manual source proposal or a provider-neutral coding-model
request. Both modes produce the same bounded plan/file/dependency/capability
proposal. Proposal content is stored as a verified immutable artifact; the
structured workflow record retains only counts, digests, safe diagnostics,
status, and provenance.

The model port has no shell, filesystem, network, persistence, secret,
activation, or publication methods. Repository content is untrusted context,
not authority. Paths, extensions, size, dependency allowlist, capability
allowlist, duplicate identities, and secret-like content are validated before
review. Human approval must exactly match dependencies and capabilities and an
optimistic revision; approval produces an immutable source snapshot. Build,
preview, release, activation, and deployment remain separate gates. A host
without a configured coding-model provider returns an explicit unavailable
result while retaining the complete manual workflow.
For from-scratch resource-backed assets, Studio also owns a workspace-scoped
structured draft that combines the complete semantic definition with an
immutable backing-resource artifact. The structured record stores safe
definition fields, lifecycle, revision, provenance, artifact descriptors,
digests, and file descriptors; actual logical paths and source text remain in
the authorized artifact boundary. Frontend structure, frontend styling,
backend logic, and other resources are actual saved files, not metadata
descriptions of hypothetical files.

The shared desktop and thin-client experience presents identity, definition,
configuration, interfaces, AI context, composition, and all backing-resource
roles in one ordered Studio surface. Saving creates or updates an unpublished
draft. The Saved surface lists only non-published, non-abandoned workspace
drafts and reopens the selected draft in Studio with its exact semantic values
and verified backing-resource content. The former Create and Drafts tabs are
therefore redundant and are not exposed.
Legacy authored drafts remain readable and are not mutated. Saved merges them
with native Studio drafts; opening one creates an idempotent resource-backed
Studio draft with explicit legacy provenance, after which the native draft
de-duplicates the legacy row.

Changing a reviewed Studio draft invalidates its prior review. Review
materializes an immutable definition-plus-resource snapshot; publication creates
the definition and implementation lineage but never installs, activates,
deploys, or executes the implementation.

## Layered derived customization model

ADR-0035 extends the conservative override baseline for an integrated
definition-and-implementation customization workflow. The extension is additive;
existing `AssetOverrideRecord` values remain safe-field-only and do not gain source
content.

A layered customization is workspace-owned and pins all of the following:

- an exact semantic `asset-definition-version` reference;
- an exact implementation release;
- the release's exact immutable source snapshot; and
- the source artifact descriptor and digest for that snapshot.

Before review, the structured draft stores only a sparse safe semantic patch,
including allowlisted display/description/metadata fields and typed configuration,
ports, AI context, requirements, composition rules, and dependencies;
lifecycle/provenance/revision data; safe diagnostics; and an optional source-overlay
descriptor. The descriptor identifies a verified
immutable `source` artifact and bounded file/character totals. It does not contain
source text or paths. Bounded relative paths and changed source text cross only the
authorized Asset Studio proposal boundary and are revalidated before artifact
persistence.

Unchanged fields and files are logically reused through the exact base identities.
Storage adapters may deduplicate content-addressed blobs, but the customization
contract neither requires nor claims physical deduplication.

Review materialization must:

1. re-read and verify the exact base source artifact and overlay artifact by digest;
2. confirm workspace ownership, release/snapshot availability, and optimistic
   revision;
3. revalidate path containment, file types, file and aggregate sizes, duplicate
   paths, secret-like content, dependencies, capabilities, and protected fields;
4. apply changed files over the exact base in an isolated authoring workspace; and
5. persist a complete immutable source snapshot for review without building,
   releasing, installing, activating, deploying, or executing it.

Publication creates a distinct workspace-owned asset definition and implementation
lineage. The base definition, package, implementation release, snapshot, and source
artifact remain immutable in success, failure, conflict, abandonment, and retry
paths.

### Protected fields

The integrated workflow may display important internals, but these categories are
read-only unless a later accepted decision and typed schema authorize a safe edit:

- source asset identity and version;
- ownership, provenance, lifecycle, trust, and admission state;
- package, implementation release, source snapshot, build, and artifact identities;
- signer, digest, revocation, evidence, compatibility, and deployment policy;
- runtime capability grants, secrets, storage locations, and host configuration.

Changing an exact base, a reviewed semantic patch, a reviewed overlay, requested
dependency, or requested capability invalidates prior review. Missing, changed,
revoked, or unavailable bases produce an explicit conflict or invalid state. There
is no automatic rebase or floating-base remap.

## Versioning and conflict baseline

1. Draft and published authored revisions are distinct.
2. Revisions/version identifiers are explicit and durable.
3. Editing authored assets creates explicit new drafts/revisions.
4. Editing overrides similarly creates explicit draft/revision transitions.
5. Base-version mismatches must surface explicit conflicts.
6. Pinned links: linked customization stays pinned; base changes surface conflict/available-update status, not silent remap.
7. Explicit-update links: updates require explicit user action; override compatibility/conflict must be surfaced.
8. Detached copies: no automatic source following; conflicts only within local revision history.
9. Workspace imports: target copy remains detached; source changes do not auto-apply.

Conservative defaults:

- published revisions immutable unless later canonical decision defines controlled amendment;
- conflicts detected/surfaced, never silently resolved;
- no hidden linked override propagation;
- detached/imported copies do not auto-follow source updates.

## Effective-source relationship extension (vocabulary only)

asset authoring/customization prepares effective-source classifications for future contracts/read-models, including:

- `workspace-authored`;
- `workspace-customized`;
- `user-library-customized`;
- `system-derived-override`;
- `linked-with-workspace-override`;
- `imported-customized`.

The architecture defines vocabulary and current boundaries. Implementation status must be checked against current code, canonical docs, and context packs when changing this area.

## Implemented in asset authoring/customization vs deferred

### Asset authoring/customization target scope

- Explicit architecture vocabulary for authoring/customization/override.
- Conservative authored/override record conceptual models.
- Application, persistence, use-case, transport, and UI surfaces are available only where the current code exposes them.

### Deferred scope

- Raw prompt/workflow editing outside the bounded Asset Studio source-overlay
  boundary, arbitrary internals editing, and runtime-execution-linked editing.
- Collaboration permissions/multi-user authorization.
- Pack import/export, marketplace, live workspace-to-workspace linking.

## Asset authoring/customization current status

- Implemented and available through API + IPC/preload + desktop/thin-client UI: workspace-authored asset listing, draft creation, draft update, draft publication, override listing, and override disabling.
- Implemented through application use cases and API/IPC transport surfaces: override create, update, and disable operations.
- Draft publication currently creates new workspace-authored assets only; publishing into an existing authored-asset revision chain is deferred.
- Authored asset revision amendment flows are deferred.
- Effective-summary support is transport-dependent and may return unavailable; UI must show an unavailable/deferred message when unavailable.
- Override creation requires a composed safe customization-target reader and a safe target-selection UX. Where those are unavailable, UI must not present create-override as supported and transport responses may truthfully return unavailable/not-found/unsupported outcomes.
- No workflow execution, no materialized effective-asset generation, no propagation execution, and no conflict rebase/resolution workflows in asset authoring/customization.
- No linked-source mutation and no `system.foundation` mutation/copy behavior.
- Layered-derived customization target discovery, workspace-isolated optimistic
  persistence, sparse semantic/source overlays, immutable review materialization,
  distinct definition plus implementation-draft publication, history, and abandon
  operations are implemented. Server API and desktop IPC/preload transports,
  desktop/thin-client clients, host composition, authenticated actor attribution,
  and workspace enforcement are implemented and covered by focused tests. Desktop
  and thin-client Assets surfaces compose one shared ordered workflow for exact
  target selection; allowlisted definition, configuration, interface, and AI
  context editing; explicit frontend structure, frontend styling, backend logic,
  and other backing-resource sections; immutable review; publication; abandon;
  and customization history. Asset Browser cards can open their exact semantic
  definition and version directly in that workflow.

### Required status checklist

1. Workspace-authored asset creation: implemented via draft -> publish path.
2. Draft creation: implemented.
3. Draft update: implemented for safe editable fields.
4. Draft publication: implemented.
5. Draft publication target: creates new authored assets only.
6. Existing authored-asset revision publishing: deferred.
7. Effective summaries: partial/deferred; unavailable is a valid final-state response.
8. Override creation: application/API/IPC operation implemented; user-facing availability is conditional on safe target selection and target-reader composition.
9. Override listing: implemented.
10. Override disabling: implemented.
11. API exposure: implemented for current asset authoring/customization operations.
12. IPC/preload exposure: implemented for current asset authoring/customization operations.
13. Desktop UI support: implemented for listing/draft actions/override disable and the shared layered-derived customization workflow.
14. Thin-client UI support: implemented for listing/draft actions/override disable and the shared layered-derived customization workflow.
15. Workflow execution from authored/customized assets: not implemented.
16. Materialization from override patches: not implemented.
17. Conflict rebase/resolution workflow: not implemented.
18. Source mutation: not implemented.
19. `system.foundation` mutation: not implemented.
20. Layered-derived customization decision and contracts: implemented.
21. Layered-derived customization target catalog, persistence, and
    create/update/review/publish/abandon application workflow: implemented and
    covered by focused restart, workspace-isolation, immutability, and
    materialization tests.
22. Layered-derived customization host transports: implemented for server and
    desktop hosts with typed clients and focused security/host tests.
23. Layered-derived customization guided UI: implemented as a shared ordered desktop/thin-client workflow with exact Asset Browser handoff, sparse semantic/source changes, explicit backing-resource sections, review/publication, abandon, and history.

## Relationship to asset composition planning

Authoring/customization records remain source-of-truth for edits. asset composition planning consumes effective projection summaries and must route users back to authoring/customization surfaces when source edits are needed.

## Studio renderer session ownership

The from-scratch Studio renderer scopes its mutable editor to workspace, client
and selected saved-draft identity. A context change creates a fresh inner
session. Old reads and writes cannot install records, notices or busy state
into the new editor. This supplements application authorization; retiring an
interface does not cancel or undo an already authorized server request.

A synchronous action token serializes save/review/publication/abandon. Replies
are admitted only for the expected identity, lifecycle state and revision.
A save keeps edits made after its captured input visibly dirty. Public review
and publication remain separate explicit actions on the exact saved revision.
Thrown failures release owned state with static safe copy; failed saved reads
have an explicit retry action. No new repository, transport, publication or
execution authority follows. Client-fixture interface evidence is distinct from
actual host, storage, provider and native qualification.

Saved-draft admission disables the native editor fieldset until the exact read
is accepted; retry remains outside the fieldset. Deferred reads check session
ownership before calling the client. This avoids dispatch after retirement and
prevents input into a placeholder that a pending saved read could overwrite.

### Customization editor save and response ownership

The shared editor owns a committed view per workspace and client. An uncommitted
replacement does not retire a visible view. Layout retirement closes the old
view before its later reads, mutation replies or control releases can apply.
Target detail must match the requested workspace, exact definition and release.
Present backing files pass the established path, role, content, per-file, count
and aggregate limits before rendering. Descriptor flags and sizes are checked.
The accepted detail is copied so a later client mutation cannot change its base.
History and mutation records pass the existing canonical record normalizer;
mutation acknowledgements also match the captured operation, identity, base,
known source identity, lifecycle and expected revision before changing the view.
Creation can return a fresh canonical customization ID. UI admission does not
replace application authorization or persistence concurrency.

Semantic and resource edits have a synchronous edit generation. Only an accepted
save for that same generation clears unsaved state. Newer edits stay visible
after an older save or review completes. Review and publication require an
explicit save of current edits. The distinct derived ID/version are fixed after
creation, matching the update contract. Publication and abandon lock editing
before dispatch; failure restores editing only for the current operation owner.
Published and abandoned forms are read only. Changing the base retains the
existing explicit keep/change confirmation. No server write is cancelled.

Focused shared-renderer journeys use synthetic typed clients and verify command
identity, semantic/source payloads, unchanged base bytes, denial, retry, pending
edits and owner replacement. They do not qualify actual app transports, storage,
source execution, native resources or the final combined roadmap suite.

## Studio authorship through review and publication

The original Studio workflow accepts an optional trusted `authoringOrigin`
composition field. It captures an own data value before policy or storage waits;
request commands and semantic data cannot override it. Existing callers retain
their human authoring default, now recorded explicitly on new creates and edits.
Legacy records without the optional provenance marker remain readable without
inventing AI origin. An absent constructor option must not create another
legacy-shaped record for a new human customization of AI-authored content.

New generated drafts can retain `ai-generated` authorship through persisted
reopen, immutable review and publication. An edit across human and AI origins
records `mixed`, which later edits retain. Reviewing or approving content does
not reattribute it to the reviewer. Published definitions use the existing Asset
provenance enums; mixed content keeps its explicit mixed authorship and an AI
source indication. Original actor, workspace, revision and publication guards
remain authoritative. Invalid marker values deny. Authorship is descriptive and
grants no trust, approval, permission or license.

This shared component does not enable public Headless custom-draft actions.
Their original owner must explicitly select the AI origin when it is composed.
Rollback disables new admission while retaining saved origin and source history.

The same captured-origin and mixed-edit service supports the original derived
customization owner. Its optional provenance marker describes the changes to an
exact base, not all inherited content. Explicit-origin review combines known
base authorship with the changes: human plus AI is mixed; unknown base authorship
remains unknown. A known AI contribution still sets the existing AI source
indication. Review does not adopt the reviewer's origin. Original base,
implementation and source references remain immutable. Legacy marker absence
retains its existing materialization and field order for unchanged stored records
so old reviewed snapshots remain publishable. Reopen, review and publication do
not insert a marker or change old reviewed bytes. A new edit of a legacy draft
records the current change origin, invalidates review and computes new combined
authorship through the original workflow. No historical attribution is corrected
in place. The marker grants no permission, trust, review or license.

## Headless declarative draft workflow

The original Studio and derived workflows own four Headless actions: create or
edit a Studio draft, and create or edit a derived customization. Closed inputs
accept semantic data and exact references/revisions, never executable source,
actor, provenance, status or trust. Studio edit replaces the complete semantic
definition; derived edit replaces the complete semantic patch. The original
source files and overlays are preserved. Trusted composition records AI origin.

Finite draft/base reads exclude saved semantic values and private source. Passive
preparation reuses original validation and source snapshots; it grants no approval.
The original scoped plan broker and consent ledger bind the exact source and
three scopes (Workspace read, Asset read/write). Both consent modes and channels
remain available. Separate default-off draft capability requires actual original
artifact and transaction owners; unrelated flags cannot activate it. V17 extends
the preview without changing older proposal fingerprints.

The original approved step owns causal order, deadlines, replay and current
permission. Metadata, receipt and shared quota commit together; immutable writes
remain outside that metadata transaction and are verified by readback. Failure
preserves uncertain bytes, without claiming a physical rollback. The finite saved
reference remains a draft requiring review. Asset publication, code admission,
execution and actual host qualification are separate duties. Rollback disables
new draft capability while retaining compatible readers and all saved history.

## Passive review and publication transition preparation

The closed `HeadlessAssetDraftTransitionRequest` describes only original Studio
or derived review/publication of an exact saved draft revision. This private
contract alone registers no public read, plan action or tool capability.
`PrepareHeadlessAssetDraftTransitionUseCase` reuses original readonly records,
workspace access and exact eligible-base services. It captures ports before
permission waits and surrounds reads/reply with current actor/client/host/
organization/workspace authorization. Repeated observations bind the complete
private draft/review, existing definition content and selected base snapshot.
The source fingerprint has a distinct transition domain and action kind.

Metadata preparation grants no semantic review result, verified source bytes,
approval, immutable publication, promotion, trust or execution. Publication needs
an original reviewed record and snapshot; the original workflow owns full source
validation, immutable materialization and publication equality. Any configured
effect path must reprepare in its supplied transaction and retain separate exact
consent, causal replay and current authorization. Existing source, overlays,
review/publication history and author origin stay intact. Rollback removes the
additive private admission and preserves original history and compatible readers.

### Original Headless review and publication effects

The private transition owner composes the existing Studio and derived commands
inside the original approved-step transaction. Review materializes the original
immutable snapshot; publication needs its own exact intent and current reviewed
source. Captured artifact methods retain the original receiver and current
Workspace/Asset policy. Confirm new bytes, saved metadata, snapshot linkage and
published definition equality before acknowledging a result. Metadata, causal
receipt and the existing shared counter commit together; nested publication
does not commit independently. Uncertain immutable bytes remain preserved.

Finite output contains exact target/revision, definition reference, saved
lifecycle and review snapshot identity/digest. It excludes source/overlay bytes,
artifact locators and actor identity. Definition publication grants no executable
implementation release, trust or activation. Public Roots compose this component
through the independent transition capability and original plan consent. Library
promotion and actual host qualification retain distinct original obligations.

### Public original transition consent

`assets.prepare-draft-transition` returns closed exact review/publication
proposals without effects or private saved content. An independent default-off
capability requires original artifacts and trusted definition placement. Existing
plan tools, ledger and popup/chat channels support whole-plan or each-change
consent. Additive v18 preserves older encodings. Static conflicting writes to
one draft refuse. Publication requires a real saved review and fresh exact approval.

Configured Roots use the original transition step owner; older wrappers discard
it and refuse the whole transition plan. Preserve current source, original policy,
actor/client/host/organization/workspace identity, order, revision, deadline,
quota, replay and output lifetime. Finite results expose saved lifecycle and
review snapshot metadata. Definition publication grants no executable release,
trust, activation or User Library promotion. Actual host journeys stay separate.


### Read an exact saved customization

A separate application reader exposes an exact saved revision to the interactive
app. Its ports are limited to current workspace asset authorization, the original
customization and target readers, and verified immutable artifact reads. It
reuses pure semantic and source merging without invoking review or publication.
It rechecks the original saved record and current pinned base after I/O. A
changed revision, revoked base, foreign identity or unverifiable overlay denies
the view. Reading grants no trust, admission, activation or execution.

The view separates actual record lifecycle from effective semantic fields. It
never presents the publication-candidate materializer's lifecycle as saved
state. It preserves the existing protected definition resource until the actual
review workflow regenerates it. Source, defaults and patches are interactive
app data. They are not Headless planning DTOs or window context. Native editor
readiness, original lease gates and a guarded visible effect are still required
before reporting a successful reveal.

Saved derived semantics retain the original per-field structural allowances.
Do not apply connector metadata limits or Studio's separate whole-definition
cap to this private view. Passive inspection and copying reject active data;
they do not create a new preallocation guarantee. Original saved-record,
eligible-base and source validation still govern the data.

### Deliver saved contents to the interactive app

Desktop and Managed app clients use the same finite
`asset-authoring.read-derived-customization-view` operation. The request contains
only a canonical workspace, saved customization ID and positive expected revision.
Capture it before host or policy waits. IPC uses the existing trusted-sender guard.
The private HTTP GET route ends in `/derived-customizations/:customizationId/view`
and requires authenticated `asset:read`; `expectedRevision` is one canonical
positive integer query value. Neither transport selects an actor or accepts edits.

Desktop composes the original readonly partitioned owner directly, avoiding full
Asset feature initialization and Foundation installation. Managed reuses the
original saved-record, eligible-base and verified-artifact owners without calling
readiness. Unsupported, stale, foreign, revoked or failed reads give fixed errors.
The app clients correlate workspace, customization and revision before accepting
a reply. Existing mutable workflow operations and loader keys remain unchanged.

This response contains private interactive data, not connector metadata, tool
results, window context or acknowledgements. It grants no edit, trust, publication
or execution authority. Native editor staging and current UI-lease gates must still
qualify before a window command can report that an exact Asset screen is ready.

### Render saved contents in the original editors

Studio and derived customization editors accept an optional private saved
presentation. Capture a detached view and validate its exact workspace, identity,
revision and original resource rules before mounting the scoped editor. Derived
presentations also correlate the original pinned base and readonly view markers.
Preserve the private semantic allowances; the public connector metadata cap does
not apply. Restore saved identity, configuration, metadata and source changes
without new-copy defaults or a synthesized lifecycle. Deleted base files remain
visible as removals. No source is executed or previewed.

The presentation owns no searches, client reads, mutations, notifications or
dialogs. Mutator admission refuses presentation mode as well as disabling controls.
A connected native root reports readiness only for the exact still-current view.
Use unique accessible instance IDs. The manual editor can stay mounted separately,
retaining unfinished edits; the host owns staging, the final revocable-lease
check, synchronous reveal and restoration. Native readiness alone is not an
applied window acknowledgement or actual-host qualification.

### Read saved Studio contents without authoring startup

The dedicated saved Studio application reader needs only original workspace
AssetRead authorization, draft point reads and verified artifact reads. Its exact
query is captured before policy waits. Detach the saved record before another
continuation, enforce original record/resource normalization and descriptor
agreement, and recheck policy plus the complete saved record after byte I/O.
Reject identity, revision, source and dependency changes with fixed errors.

A shared resource helper retains the original decoding and descriptor rules for
both read and review. The mutable workflow delegates its point read to this
readonly owner; create/edit/review/publication keep their original commands.
Desktop composes the reader directly from the original organization partition
and artifact adapter. Opening a saved draft no longer starts the entire Assets
feature or Foundation installation. Manual catalog/authoring initialization is
unchanged. This private data is not a Headless summary or acknowledgement, and
its availability does not assert an applied window command.

