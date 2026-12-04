# System Builder

## Trusted profile capture for Headless preparation

Read-only lifecycle preparation uses a copied, frozen guided host profile captured
before metadata access and awaits. Only an own enumerable data property is
accepted; accessors, inheritance, Proxy traps and unsupported original enum values
deny with a fixed error. The snapshot preserves original valid values and optional
ABI behavior. It changes no ordinary build owner or native editor. Profile capture
is configuration integrity, not build/release/runtime authority. Actual approved
execution, status, Cancel and parent qualification remain separate Task8 work.

## Approved Headless Form design

Closed commands construct the original `SystemFormRoute` and `SystemFormAction`
bindings and validate the final batch with the original Form compilers and shared
native mapping policy. Only the observed-resource composition enables this
capability; legacy authoring stays default-off. Unplaced supporting assets are
limited to exact Foundation 3.0.0 entity, field, scalar, validation, Create Record,
authorization and audit definitions. Original registry admission and workspace
permissions remain authoritative. Draft Save never executes a record action.

- Status: current
- Related decisions: `docs/adr/ADR-0005-builder-core-platform-capabilities-and-user-composable-assets.md`, `docs/adr/ADR-0016-asset-kernel-terminology-and-architecture-baseline.md`, `docs/adr/ADR-0020-asset-composition-planning.md`, `docs/adr/ADR-0024-system-builder-area-and-software-status-placement.md`, `docs/adr/ADR-0033-system-builds-releases-security-and-workflows.md`, `docs/adr/ADR-0036-canonical-slot-composition-and-foundation-layouts.md`
- Verification: `docs/architecture/architecture-verification.md`

## Purpose

System Builder is the workspace-scoped product area where users construct systems by composing assets and larger asset compositions. It is not an application-health dashboard and must not become a second asset, planning, runtime, or execution architecture.

The repository implements the revision-safe CRUD and typed composition-editor
boundary accepted by ADR-0033 plus deterministic build attempts and immutable,
content-addressed system releases. A validated design revision is still not a
release, deployment, or running system: build and approval remain explicit
downstream actions.

## Canonical concepts

- **Composed system**: a user-buildable `system` or `system-of-subsystems` Asset Kernel composition.
- **System Builder record**: the workspace-owned design-time aggregate used to identify a composed system and track its construction lifecycle.
- **System composition**: an `AssetComposition` specialization containing system roots, asset instances, bindings, rules, dependencies, provenance, and validation summary.
- **Source composition plan**: an optional reference to the non-executing asset composition plan from which a System Builder record is derived.
- **Materialized system definition**: an optional future reference to a versioned system `AssetDefinition`; the initial contract does not materialize or publish one.
- **Asset slot definition**: an exact definition-owned, named, bounded child region with accepted child rules; slot array order is logical source order.
- **Asset placement**: the revision-owned ordered containment edge from one parent instance and named slot to one child instance. It is separate from typed data/event/control/resource/runtime/dependency bindings.
- **System profile**: an explicit interactive, service, or workflow construction policy. Interactive profiles require one Foundation-derived system root and approved shell/page structure.
- **Legacy-flat structure**: a historical revision with no structure descriptor and no placements. Reads classify it without synthesizing or persisting a hierarchy.
- **Software status**: builder-application, host, runtime, installer, and resource diagnostics. This belongs to Settings and is never part of a System Builder record.

## Contract and data-model baseline

`modules/contracts/system-builder` is the family barrel for the initial baseline:

```ts
SystemBuilderRecord {
  systemId
  targetWorkspaceId
  name
  description?
  status
  revision
  currentRevisionId?
  composition
  sourceCompositionPlanId?
  systemDefinitionRef?
  createdAt
  updatedAt
  createdBy
  updatedBy
  archivedAt?
}
```

Slot-aware revisions add a versioned `SystemBuilderStructure`, canonical
`AssetPlacement` records, and matching composition placement references. The
structure and placement schemas are bounded and transport-neutral. Unknown
schema versions, unsafe IDs, duplicate child parents or positions, self
placement, excessive counts, invalid cardinality, and invalid order fail closed.
The same revision may still contain `AssetBinding` records, whose connection
semantics remain distinct from containment.

Historical revisions omit both additions and remain immutable. A read reports
`legacy-flat`; it never invents placements or writes an upgrade.
An explicit predefined-layout selection is the migration boundary for a
legacy-flat draft: the application preview operation materializes the current
protected Foundation root, selected fixed-region shell, and required empty
layout content in memory, preserves every historical instance and binding, and
reports unmatched instances without discarding them. The shared UI uses each
instance's exact composer-catalog definition to separate unmatched visual assets
from nonvisual system resources and logic. For the three closed reference
templates, the same operation updates the required system root and applies an
explicit template-owned visual placement profile while preserving the exact
versions of other historical instances. It may add bounded current Foundation
containers and submit controls
needed for a usable visual composition, but it never reinterprets dependency
bindings as containment. The renderer does not synthesize this hierarchy, and
only the normal Save operation may persist it as a new immutable revision.
For backward compatibility, a workspace with any active trusted System
Foundation generation may discover the complete exact current built-in
Foundation definition catalog through System Builder Composer only. This
Composer-only compatibility seam supplies the slots and backing-program
availability needed to render and edit every migrated hierarchy level; it does
not activate or expose current-generation assets in the workspace Asset Library.
`SystemBuilderRevision` is an immutable snapshot containing the composition,
instances, bindings, safe validation issues, actor, and timestamp. Updating a
record requires the caller's expected record revision. Saving a composition
creates a new revision and advances the record atomically; an old revision is
never overwritten.

Foundation v1/v2-to-v3 migration is a separate explicit preview-and-confirm
operation over parity API and IPC contracts. Preview performs no writes;
confirmation requires the exact source revision, maps only declared v3 fields
and exact Foundation references, revalidates the candidate, and atomically
creates a new immutable revision while retaining the exact source history. Missing target
definitions, mixed unsupported Foundation versions, stale revisions, unknown
configuration fields, or validation errors block confirmation rather than
silently discarding data.

The composition field narrows the existing Asset Kernel `AssetComposition` to `system` or `system-of-subsystems`. It does not copy its instance, binding, rule, dependency, provenance, lifecycle, or validation vocabularies.

Design-time statuses are `draft`, `in-composition`, `blocked`, `ready-for-validation`, `validated`, and `archived`. These statuses describe construction progress only. They do not mean runtime-ready, execution-ready, healthy, installed, running, stopped, or failed software.

## Ownership and dependency boundaries

[Headless authoring](../adr/ADR-0047-headless-system-builder-delegation.md)
uses the same application authority, validation and immutable saved revisions
as UI authoring. The host authenticates a registered client and checks its
current workspace access. Saved data notifications must neither steer UI
navigation nor change a human draft's save base. The initial versioned read
contract exposes no new product entry point.

The semantic batch request describes exact add, configure, connect, move and
remove operations against an existing saved revision. The application must
resolve the exact definitions and enforce its current graph and workspace
policy before preview or commit. A preview keeps saved state unchanged and
identifies removed instances and bindings. Apply recomputes the digest,
checks both saved revision identifiers, and requires a valid result from the
same graph validator as the editor. If an old reference needs an implicit
repair, the user can first save it in Composer; a headless batch cannot add
that change without preview. This internal application path does not enable
external writes until durable receipt and change delivery are available.

The management contract names the exact installed template when creating a
system. Rename and clone include the saved record and composition revision
that the client read. All three requests require an idempotency key and explicit
workspace. When the host composes the internal authoring service, template
creation, rename, clone and apply use the existing System Builder use cases.
Rename preserves the existing description when the client omits it. All
delegated edits resolve exact definitions through the workspace asset facade.
Validation stages a single write before the owned transaction. That transaction
rechecks the saved target and the current host grant, then commits the saved
change, retry receipt and change notification together. A changed host
incarnation does not change the saved retry identity. No connector tools
are granted by the internal service alone.

The committed change reader captures its cursor before reading the saved
snapshot. A change made during that read can appear again on replay. The
consumer compares record revisions before applying it. The host binds each
cursor to its incarnation, organization, workspace, reader and sequence.
An invalid or expired cursor requires an authorized resync.

The desktop's shared System Builder repository appends committed changes in
the same transaction as the saved record. Delegated writes use that same
writer and add their retry receipt to the transaction. A change to a legacy
record without a current composition revision carries a null revision ID.
A revision stored without becoming current does not notify readers. The
journal contains only saved system and revision metadata. Managed server
wiring remains pending.

Composer saves and upgrade previews use the record revision and exact
composition revision captured when the draft was opened or saved. A newer list
response does not advance that base. The Canvas keeps dirty content and undo
state when a newer revision arrives or the saved system leaves the list.
Discard loads the current listed revision if it changed. A stale write still
fails through the application and keeps the user's edits.

A clean Composer can install a newer exact saved revision while keeping the
active route, tab and compatible asset selection. It leaves the current graph
usable until the reply arrives. Workspace, target, latest record and request
generation must still match. Editing, undoing into a dirty draft, saving and
switching workspaces fence outstanding passive replies.

Desktop chat control requests use the shared modal dialog. A pending or
dirty-draft request leaves the Canvas and its layout in place. The user can
revoke from the fixed shell controls or from an open dialog.
File > New Window opens a second desktop window. A control request and its
revoke apply to the selected window only.

- System Builder records are workspace-owned and require explicit workspace identity at every future contract, client, transport, use-case, repository, and persistence seam.
- Asset Kernel definitions, instances, bindings, compositions, and references remain canonical component vocabulary.
- Asset composition planning remains the non-executing compatibility/planning input. A system record may reference a plan but must not mutate the plan or effective asset projections implicitly.
- Runtime readiness, execution plan preparation, and controlled execution remain downstream and separate.
- Software diagnostics must not be persisted into composed-system records or used as their lifecycle status.
- Future application behavior belongs behind focused ports and use cases; UI must not write local files or invent renderer-only system records.

## Product-area placement

**Systems** is a top-level, workspace-required destination. It owns system lists, revision-safe creation/editing, validation, builds, releases, and system-level Run & Test through explicit contracts and use cases. Surfaces must remain truthful while each operation is increment-gated.

Systems does not expose a separate Plans page. System-specific structure and
typed relationships are edited directly through Compose and its Connections
surface. This removes a duplicate user workflow; it does not remove or redefine
the lower-level asset-composition planning contracts used by controlled
application behavior. System record management, publication, and system-level
Run & Test remain in Systems. Assets owns catalog, package import, authoring,
customization, and single-asset Studio workflows.

## Implemented composition boundary

- `modules/application/ports/system-builder` owns the repository seam.
- `modules/adapters/persistence/system-builder` uses structured document stores,
  so local SQLite and managed PostgreSQL receive the same semantics.
- `modules/application/use-cases/system-builder` owns revision-safe lifecycle
  commands; adapters and UI do not invent system truth.
- `ValidateSystemBuilderRevisionService` resolves exact definitions and composes
  canonical Asset Kernel validators with system endpoint, cardinality, and
  dependency-cycle checks. Slot validation additionally requires one exact or
  provenance-derived `builtin.system.system@3.0.0` root for interactive
  revisions, declared slot membership, compatible children, complete placement
  coverage, bounded depth, and acyclic containment.
- New interactive systems start with the Foundation v3 system root, one required
  selected application layout, and its required page layouts. The page content
  regions start empty. For interactive systems, the System Builder accepts zero
  visual children in the content or equal-split panel slots of exact Foundation
  v3 page layouts. This leaves published asset definitions and required
  structural placements intact. When a caller does not choose an application layout,
  the canonical default is `builtin.layout.application.minimal@3.0.0`. Service
  and workflow profiles remain explicit and are not assigned an interactive
  hierarchy.
- Structured persistence clones the complete revision, including structure and
  placements, and preserves workspace isolation plus optimistic conflicts. API,
  IPC, preload, desktop/thin clients, and the shared editor forward those fields
  without deriving a replacement root. Historical flat revisions continue to
  round-trip with both fields omitted.
- `modules/adapters/transport/api-express/system-builder` and
  `modules/adapters/transport/ipc-electron/system-builder` expose the same
  operations. API reads require `asset:read`; mutations require `asset:write`.
- The workspace-scoped composer read model resolves exact effective definitions,
  configuration schemas/defaults, declared ports and slots, preview/implementation
  availability, abstract geometry for every slot-bearing container, and server-owned slot
  compatibility for both desktop and thin client. Foundation layout geometry is
  an abstract projection of approved named regions; renderers do not reconstruct
  compatibility or accept author-defined dimensions from Asset Library summaries.
  Foundation v3 audits every frontend-backed definition so each renderer-owned
  content value is schema-declared or explicitly classified as fixed structural
  preview copy. Its system root owns bounded semantic theme tokens for colors,
  typography, density, buttons, forms, and surfaces; relevant visual assets own
  allowlisted semantic overrides. Exact v1 and v2 definitions remain unchanged.
- `modules/ui/shared/system-builder` is the shared desktop/thin-client editor.
  One canonical in-memory draft drives a two-column Design workspace: a wide
  Canvas showing the complete active hierarchy and one details sidebar with
  fitted Properties, Styling, and Layers tabs. Predefined geometry-aware layout
  choices live in a collapsible bar below Design and Connections and load only
  after that bar is opened. States regions start collapsed. Only the active
  details panel body mounts, and disclosure, selection, focus, and panel state
  are not persisted.
  Design and Connections use arrow keys, Home, and End to select and focus the
  named panels. Switching panels retains the current draft.
  Every exact slot-bearing Canvas container recursively exposes its named
  regions, placed descendants, and Add element action. Add element opens the
  shared modal scoped to that exact parent. The user chooses an available region
  when needed, searches bounded paged compatible candidates, and selects either
  a new definition or compatible unassigned visual instance. The choice maps to
  the existing canonical add/place command, closes the modal, selects the
  result, and reveals it on the Canvas. Compatible built-in page layouts
  appear under **Containers and layout**. Application layouts use the separate
  Layouts bar. Layers retain explicit native
  destination and order controls for reparenting and reorder. The selected
  removable Canvas asset and the Layers panel open the same confirmation.
  Confirming removes that asset, its descendants, and their connections from
  the draft as one undoable change. Required layout structure stays protected.
  Saving creates a new revision. There is no
  persistent Asset Palette, pointer drag behavior, or renderer drag state.
  In Systems Compose, **Create form system** saves a Minimal system with a
  section, a form, and its empty first form page in the initial revision. You
  can leave without adding fields or saving. **Open in Compose** in Manage
  opens that saved form in the Form editor. If the original form is removed,
  the system opens in Canvas. Other systems open in Canvas, including systems
  with embedded forms. **Edit Form** opens the specific form on which it appears.
  **Back to Canvas** selects that form again. More than one form can share a
  page, and opening an embedded
  form preserves its placement and neighboring assets. The two editors use
  the same workspace-visible asset definitions, draft, undo and redo history,
  and revision save path. Canvas renders the same placements in either case.
  Each form page has its own tab. **New Form Page +** adds a numbered page
  and opens its tab. Expand an element to edit its label, help text, or other
  respondent text beside that element. Only one content editor opens at a
  time. Adding a field opens its editor and brings it into view. The **Element**
  list can also open an editor. Use the **Properties** sidebar
  for styling, layout, answer rules, routes, and submission behavior. Resetting
  styling preserves text and behavior. The sidebar
  moves below the editor when space is limited. The first page cannot be
  removed in Form Composer. Removing another page or a field requires
  confirmation and removes its children and affected route or action
  references in one undoable draft edit.
  Existing fields outside a form page stay editable in a separate section.
  A form page is the group of fields respondents see together. Internally it
  remains a Foundation field group; its asset ID and route bindings are unchanged.
  Current Foundation form fields, steps, messages, and actions can only be
  placed in their matching regions inside a form. Canvas filters add and move
  choices, and revision validation checks the same placement rule and verifies
  that each form element belongs to a form reachable from the system root.
  New reference systems group the request fields and artifact filters under
  form assets. The conversation composer renders its own Send control in
  preview; the published chat runtime keeps its existing message operation.
  The rule does not rewrite earlier saved revisions. To validate an earlier
  system with loose fields, add a Form asset and move the fields into its
  Fields region or a step. In an older chatbot template, remove the separate
  Send asset to use the message composer's Send control.
  Form routes are versioned `control` bindings between exact Foundation step
  instances. A route to the enclosing form ends the form. The evaluator tries
  bounded scalar conditions in priority order, then uses an explicit fallback
  or the next saved step. Revision and build validation reject invalid field
  references, routes outside the form, cycles, and unreachable steps. The
  evaluator returns only validated answers on the selected route. Existing
  declarative forms with no route bindings keep their validation behavior.
  Form Composer configures choice options, field limits, and routes in the
  shared draft. Its preview keeps sample answers in the dialog, validates the
  current step, and drops answers after a changed route. Preview has no save or
  action transport. It reports which fields would be included without showing
  their answer values in the result.
  Radio groups use the same bounded choice values and show native radio
  buttons in the form journey. **Form and control settings** opens the existing
  asset property editor for the form, its steps, and the buttons or messages
  placed inside it. These settings do not grant execution; the separate
  submission action selects the approved effect. An embedded form can open
  from a compatible application region even when it has no page ancestor.
  A form submission binding connects the exact Foundation `submitted-values`
  port to the existing Create Record operation's `input` port. It lists the
  form fields the action may receive and their destination record fields.
  Native choice and mapping configuration rules live in the pure application
  `system-form-action-configuration.service` leaf. Both Form controls reuse its
  original definition/version, entity/name, ambiguity and type/enum checks.
  Existing UI helper exports remain compatible forwarding surfaces. This shared
  configuration policy performs no authorization, submission or runtime work.
  Revision validation rejects duplicate actions, other operations, incompatible
  ports, and fields outside the form. A saved binding by itself has no effect.
  A successful build pins each supported form action in its lock. Runtime
  admission requires this stamp, an approved release with a verified
  manifest, the exact saved revision, and non-revoked system implementations.
  An older lock without a form action stamp grants no submission authority.
  The submission use case validates the exact form again and sends only mapped
  answers on the final route to the record action. Before creating a record or
  checking a retry, it refreshes the release and actor authority. The existing
  record and audit transaction uses a stable ID for the submission. A lost
  response can be recovered with that ID. Receipts contain status and identity
  only, and the audit lists field names without their answer values. A private
  creation marker lets a retry report that the original submission was already
  recorded even after the record's values have changed.
  The focused recovery test uses the production local SQLite adapter. A
  test-owned writer exits after the record and audit commit, before returning
  its receipt. A fresh process retries and must find the same receipt, one
  record, and one audit entry. The receipt and audit contain no answer text.
  In the Form view, After submission lists the existing Create Record
  operation and compatible destination fields. Setting or removing an action
  changes only the shared draft. Preview describes the configured action
  without dispatching it.
  The published form projection checks the same approved release and its
  current record-create policy. It returns form steps and field descriptions
  for the admitted respondent. Action mappings and stored answers stay on the
  host. The projection does not create a form submission.
  When the host supplies a form client, **Open forms** on a published build
  opens the shared respondent dialog for that exact release. Unpublished
  builds have no form entry point. The dialog uses
  the same answer and route checks as Preview. If the host does not confirm
  submission, Retry submission sends the same answers and submission ID.
  If the answers exceed the host's total text limit, the dialog keeps them
  available for editing. Closing the dialog does not cancel a request already sent.
  Closing the dialog or changing release clears the local form session.
  The host retains responsibility for permission checks and duplicate detection.
  The API and Desktop IPC expose dedicated list and submit operations only
  when the host composes the form runtime. The API uses the existing asset
  read and write scopes and its authenticated actor. Desktop takes identity
  from its host. The operations accept bounded form data and no caller roles
  or actor identities.
  Both hosts use the same gateway to check the active workspace and current
  organization membership. The server also checks that the authenticated
  request actor matches the organization context. Each host uses its existing
  approved release artifacts, revocation records, and release-bound record
  store. If a host lacks its authorization dependencies, it does not register
  the form operations.
  Managed record routes also use the current stored organization role when
  applying release policies. If the authenticated request cannot be matched to
  an active membership, the routes deny access. Desktop record access continues
  to use the local host identity.
  Desktop Publish passes the selected release through the dedicated form
  bridge. The preload selects the allowed request fields and checks the
  response channel before returning a result to the renderer.
  The browser uses the existing authenticated fetch path. It sends the
  workspace and release in the list query and puts form answers only in the
  submission request body.
  Trusted Foundation system/subsystem facades with a qualified declarative
  preview participate as visual containers; ordinary policies, models,
  workflows, and backend resources do not. Canvas container nodes render only
  structural identity and actual named child regions; leaf nodes alone render
  their composition-aware semantic surface. Canonical placements remain visible
  when a historical container's exact catalog contract is unavailable: the
  Canvas derives occupied region labels as read-only traversal surfaces. It does
  not infer compatibility, accept additions, rewrite exact versions, or persist
  synthesized slot definitions. Without exact geometry, those regions remain in
  source-order auto-flow. Fixed rows preserve abstract proportions as minimums
  but expand for descendants, leaving the Canvas as the sole scroll boundary.
- An already-current closed legacy-flat UI reference system may invoke the same
  application layout-preview operation with the Minimal default and present the
  result as an unsaved draft. A reference containing v1 or v2 Foundation assets
  must use the explicit upgrade first; layout selection cannot materialize a
  mixed invalid hierarchy. The renderer does not synthesize or persist structure
  on its own; historical storage changes only through validated save or upgrade.
- Properties generates Design, Data, and Events sections from exact schemas, applies
  defaults and field constraints, offers approved asset/reference choices, and
  retains a bounded Advanced JSON fallback for ordinary non-style fields.
  Semantic style fields are excluded from that fallback. Foundation v3
  conversation titles, labels, sample content, placeholders, descriptions, and
  accessibility text are ordinary declared Properties. The adjacent Styling
  tab always edits the canonical system-root instance rather than the current
  child selection. It renders colors as native color pickers and typography,
  density, button, form, and surface choices as allowlisted selects. Relevant
  per-asset overrides remain bounded selects in Properties. Both paths commit
  through the same local draft history and immutable-revision save. Slot-bearing
  containers expose a common Container layout summary, and their declared
  direction, spacing, padding, alignment, columns, wrapping, and responsive
  fields are grouped under Layout. System Foundation
  layout containers expose only their declared semantic fields: width, height,
  regions, responsive rules, raw JSON, arbitrary CSS, and grid coordinates remain
  locked. Connections accepts only declared,
  contract-compatible source and target ports; typed bindings remain separate
  from containment.
- Changing an existing application layout calls the workspace-scoped
  `PreviewSystemBuilderLayoutChangeUseCase` through parity HTTP and IPC paths.
  The operation checks the expected record revision, maps direct shell children in
  canonical source order, returns preserved/moved/unassigned dispositions and
  bounded validation issues, and does not persist. A successful selection
  immediately commits the returned structure, instances, bindings, and placements
  to the local draft history, where undo/redo includes the layout descriptor.
  Unassigned visual assets remain off the Canvas and appear only as compatible
  choices in an occupied container's Add element modal. Nonvisual policies,
  models, workflows, data contracts, and other system resources appear
  separately in the Layers view under System resources and logic. Missing exact
  catalog metadata fails closed into that nonvisual group. Save remains a
  separate optimistic command that creates a new immutable revision.
- Composer resolves the exact structural definitions used by the current revision
  through bounded ID searches and exact version checks, preserving ADR-0037.
  One reader budget covers at most eight physical structural/detail reads across
  catalog, inspector, save and navigation generations, with512distinct draft
  definitions and a bounded inactive-pruned queue. Settled results cannot accept
  new subscribers, nor can generations without live subscribers; the physical
  slot remains reserved until final cleanup, so
  an explicit retry or new navigation cannot inherit a cancelled failure.
  A new system first resolves the required Minimal
  layout using its bounded search and stops once found; it does not await the
  unrelated catalog continuation. Structural queries and candidate browsing omit
  configuration schemas/defaults; editable detail stays selected-context lazy. Opening Layouts performs its bounded layout query on demand.
  Opening Add element performs a region-scoped compatibility query and presents
  bounded searchable pages. Properties and Styling retain their selected/root
  exact-detail behavior. Every response is scoped to the initiating workspace,
  system or selection; exact reference substitution fails closed. Legacy test
  clients without detail support retain bounded catalog loading.
- Unsaved drafts use privately owned immutable snapshots. Unchanged owned data
  is shared; mutable or shallow-frozen caller objects are copied, never trusted
  as immutable. Accessors, executable values and cycles are rejected without
  invoking them. The saved checkpoint is independent of the50entry Undo limit.
  Host transactions synchronously lock mutations and fence late responses by
  scope/system. The editor exposes structural readiness and a failed-definition
  retry instead of allowing edits against incomplete metadata. Optional history never gates the current Canvas and merges by
  immutable revision identity so a late snapshot cannot erase a local save.
  Failed current reads provide an inline retry; raw transport exceptions are
  not presented. Move targets use indexed definitions and child counts, and
  same-slot absolute positions refer to the final sequence after removal.
- Compose provides a design-time UI preview of the current unsaved hierarchy and
  configuration. The shared modal recursively follows canonical placement and
  canonical region order, reports unplaced visual, nonvisual resource, and
  unsupported asset states truthfully, and offers
  bounded desktop/tablet/mobile frames. Exact-version backing programs select
  side-effect-free semantic renderers for layouts, structural containers, forms,
  display surfaces, states, conversations, and bounded artifact previews.
  Container slots render their actual nested children; alternative error/loading
  states and preview variants do not all appear simultaneously when primary
  content is available. Backend or unqualified imported/authored implementation
  logic remains unexecuted. The v3 root preview projects validated colors into
  inherited CSS custom properties and bounded choices into stable semantic data
  roles. Descendants may override only their declared surface, text, typography,
  spacing, border, button, form, and control-size roles. No arbitrary CSS source,
  selector, or numeric layout value crosses this boundary. Preview grants no
  build, release, activation, or
  deployment authority. Hand-authored semantic HTML mockups for all three closed
  reference systems are permanent test oracles: normalization ignores runtime
  trace IDs and styling attributes but preserves meaningful elements, nesting,
  labels, controls, states, and text.
- The one-worker visual Composer qualification harness drives the same shared
  workflow through a freshly packaged Windows Electron preload/IPC boundary and
  a local Chrome thin-client/API boundary. Every run uses isolated desktop data,
  server storage, and runtime roots and emits bounded sanitized evidence under
  ignored `artifacts/qualification/visual-composer`. Automated input,
  accessibility, reflow, and recovery checks remain scoped regression evidence;
  they do not qualify another operating system, browser, physical touch device,
  screen reader, manual security review, or production performance profile.
- Compose exposes a shared Build & test handoff in both hosts. The handoff is
  disabled for dirty or archived systems and opens a focused modal for the exact
  selected saved revision. An application preparation use case re-reads that
  revision, checks current/active/validation state, verifies that every part has
  a supported implementation at the host-owned target, and supplies that target
  policy. The renderer cannot choose deployment profile, capability,
  trust, ABI, or toolchain policy. The modal reports plain-language readiness and
  bounded results; it does not build from renderer state, publish, install,
  activate, or combine design validation with runtime authority.
- Compose presents three explicit semantic entry groups: edit an active existing
  system, create a named blank system with the required default Minimal layout,
  or create from a validated template. The two creation groups keep independent
  required name state. Selecting an existing record only stages it; the Edit
  system action loads its revision, after which preview, upgrade, build, and
  editor controls appear. Loaded-system actions share one toolbar below all three
  entry forms rather than appearing inside an option fieldset. A direct Compose
  visit does not select the first record, request the Composer layout catalog, or
  mount the editor. The catalog is requested only by Edit system, Create system,
  successful template creation, or an active-system Open in Compose handoff. The
  editor appears only after the selected revision is loaded or a creation
  succeeds.
- Systems Manage is the workspace-scoped operational index for draft, published,
  and archived system records. Its application-owned projection supplies search,
  lifecycle filters, deterministic ordering, bounded pagination, latest-revision
  summaries, and exact published-release identity through API and IPC parity.
  Both hosts share the same responsive list and actions: preview an exact
  revision, hand off to Compose, duplicate through the canonical clone command,
  archive through the existing archive-backed delete command, and restore.
  Archive is disclosed as recoverable; immutable revisions and releases are
  retained rather than destructively removed. Compose requests and displays only
  active systems; archived records remain available through Manage for preview
  and restoration. Successful Manage lifecycle changes refresh the mounted
  Compose active-system index without reinitializing unrelated active editor
  state. Compose does not duplicate, archive, restore, or delete systems; those
  record-management actions remain in Manage.
- `modules/contracts/system-build`, `modules/application/use-cases/system-build`,
  and the matching persistence/storage/transport adapters own deterministic
  attempts and immutable releases without adding runtime state to system
  records.
- Systems / Publish uses an application-owned workspace projection of active
  systems and their build versions. It defaults to a ready build where one
  exists, distinguishes unavailable and already-published builds, and requires
  an explicit confirmation naming the system and build. The existing release
  use case re-verifies the expected lock digest and every artifact before an
  immutable release exists. Publish does not install, activate, deploy, or run a
  system, and transport errors remain bounded rather than exposing storage,
  provider, command, environment, or stack details.
- Controlled support evidence for this lifecycle is intentionally
  environment-specific. Packaged Windows Electron and local Chrome exercise the
  real host boundaries; Electron SQLite exercises representative 36-build
  history, conflicts, immutable releases, rollback, restart, backup, and
  restore. Live PostgreSQL parity remains unqualified whenever
  `TEST_POSTGRES_URL` is absent or its test is skipped. See
  [System Build and Release](system-build-and-release.md#qualification-limits-and-recovery)
  and [Persistence Operations](../operations/persistence-operations.md).

**Settings / Software status** owns:

- desktop host and feature-lifecycle diagnostics;
- Python runtime status and explicit controls;
- ComfyUI install status and repair controls;
- builder-application resource and readiness diagnostics.

Opening Systems must never trigger these operational reads. Opening Settings or Software status must not create, mutate, validate, or execute a composed system.

## Secured data-entry reference execution

Increment 7 adds one closed, versioned reference template,
`reference.secured-data-entry@1.0.0`. Template creation atomically persists the
system record and its first immutable revision; it does not bypass Asset Kernel
validation or create runtime state.

The corresponding `system-data` application family runs only from one
integrity-verified manifest belonging to an approved release. It fails closed
when the release, manifest, authentication declaration, audit declaration,
field mask, entity, operation, workflow, form, or narrowing role policy is
missing, duplicated, malformed, or bound to another entity. The trusted
application layer allowlists fields and values, enforces action policy, masks
protected fields, bounds reads, and atomically commits optimistic record writes
with append-only redacted audit entries.

Desktop and thin-client Systems pages share the application-owned Run & Test
workflow boundary in `docs/architecture/system-run-workflows.md`. API identity
comes from authenticated request context, desktop IPC uses its explicit local
trusted principal, and neither renderer can select or broaden the effective
principal. Finite handlers adapt the existing release-bound data, review,
conversation, and deployment use cases; this is not authorization for arbitrary
release code or a second data/policy architecture.

## Controlled chatbot reference system

Increment 8 adds the closed `reference.controlled-chatbot@1.0.0` template. It
atomically creates an Asset Kernel composition using
exact-version shell, conversation, model/context, protected instruction,
bounded generation, narrowing policy, audit, controlled inference, fallback,
and complete-state assets. The template deliberately contains no default model
record and no example transcript. Its first revision therefore remains blocked
until the user selects one compatible workspace model through the required
message-composer resource picker. The template does not create a provider
client, runtime session, execution plan, deployment, or activation.

One typed `conversation-turn` control binding connects the message composer to
the message-history display with `persisted-only` transcript semantics. The
binding is composition data rather than executable asset code. Composer model
options are a sanitized application projection; Advanced JSON cannot replace
the selected model resource and renderers cannot submit a provider, path, or
free-form model identifier.

An explicit Foundation 1.x/2.x-to-3.x upgrade may persist the structurally
mapped revision when missing model selection is its only validation blocker,
but the resulting system remains `blocked` until the user selects and saves an
authorized model. Other mapping or validation failures still prevent upgrade.

The existing deterministic build and approval families produce its immutable
release. Systems Run & Test remains a distinct downstream workflow: desktop and
thin client use the same shared presenter, list actual execution plans, and
create an approval-gated conversation session through the existing controlled
conversation clients. Protected instruction values remain behind application
configuration/context boundaries and are absent from public build summaries,
approval results, operational diagnostics, and session summaries. Tools,
retrieval, memory, multimodal IO, streaming, cancel, and retry are not implied.

## Secured data-review reference system

Increment 9 adds the closed `reference.secured-data-review@1.0.0` template and
the release-bound `system-review` application family. The template composes
exact-version shell, artifact browser/filter/detail, masking, audit,
authentication, finite workflow, and explicit text/table/raster-image/PDF/
unsupported preview assets without embedding stored files in Asset Kernel
definitions.

Runtime policy is derived only from one integrity-verified approved release.
The trusted application layer enforces workspace ownership, authenticated
narrowing roles, opaque artifact references, metadata masking, bounded list and
preview quotas, conservative content classification, and redacted audit. The
shared desktop/thin-client Run & Test presenter consumes those safe read models;
it cannot choose a principal, reveal host paths/provider payloads, or turn a
successful build into deployment authority. SVG and Office content remain
unsupported, and malformed, oversized, unavailable, or unauthorized reads fail
closed with safe states.

## Remaining increment-gated gaps

- independent qualified rebuild and higher assurance claims;
- qualified imported/authored execution sandboxes and portable standalone packaging;
- collaboration, permissions, import/export, marketplace, and deployment synchronization.

## Multi-shape deployment handoff

`modules/contracts/system-deployment` and its application, persistence,
runtime, transport, and shared UI families keep operational state separate from
System Builder designs and immutable releases. Install re-verifies release
artifacts and manifest classification, checks the frozen deployment profile,
host API/runtime ABI, implementation trust/runtime facts, required host
capabilities, and sandbox qualification before calling a runtime adapter.

Desktop owns `local-desktop`; server maps campus/corporate to `campus-server`
and cloud to `cloud-server`. The trusted adapter recognizes only the three
closed reference-system kinds and returns a bounded release-bound handoff. Thin
client can install, activate, inspect health/history, roll back, revoke, and
request a server run through authenticated HTTP, but it never receives local
runtime, filesystem, secret, capability, sandbox, organization, or principal
authority. The shared `SystemRunWorkflow` presents deployment together with
other supported application-owned profiles through the same bounded, ordered
Run & Test experience in both hosts.

Policy is deny-by-default and can only narrow platform ceilings. Capability,
opaque secret-reference, HTTPS-origin egress, duration, memory, output, and
concurrency checks run before runtime invocation. Activation/readiness failure,
interruption, cancellation, rollback, and revocation preserve explicit safe
state and bounded redacted audit. Imported/authored execution returns
`deployment.sandbox-unavailable` unless a separately qualified adapter is
injected; the managed runner template is operator evidence, not sandbox proof.

Build/release support must not be inferred from design validation, and a release
must not be treated as deployed or running. See
`docs/architecture/system-build-and-release.md`.

## Manage request ownership and recovery

The Manage view starts a fresh UI session when its workspace or client changes. Late replies cannot populate a former list/dialog, publish a notification or invoke a former active-systems callback. Initial reads and paging recover from transport rejections. Paging and requested preview results belong to the accepting query sequence. Accepted mutations remain owner-scoped across search/filter changes; a view refresh is not mutation cancellation. Synchronous operation tokens precede awaits and only their owner releases busy state. Notifications distinguish failed requests and saved results; raw thrown transport details are not displayed. These UI controls supplement existing exact revision and server/workspace authority. Local rendered fixtures do not qualify physical app/runtime/native or final combined behavior. Owners retire during layout cleanup at commit, before passive effects. An abandoned replacement render does not change the committed session. Confirmation changes are synchronously refused while an action owns them.
The desktop takeover shell keeps authorization and local presentation state
separate. Before accepting with a dirty Composer, the user chooses whether to
save the existing draft. A denied, invalid or conflicting save returns manual
control and keeps the draft available. The shell and active modal both offer
immediate revoke while activation is pending or active. Revoke closes the
window's local gate before IPC. The Composer stays mounted across Systems tabs
so the handoff sees any pending draft. During attachment, modal body controls are
inert and keyboard users can still revoke or close the dialog.
The paired client can request a saved system, component, validation summary,
artifact, or run. The window shows the authorized resource in a dedicated
view while the current draft remains in place. Command delivery and saved
business results have separate receipts. Native end-to-end qualification is
tracked in the Headless roadmap.

Private Headless build preparation binds a passive approval draft to the current
saved record/revision, referenced resources and trusted guided profile. It reads
the original lifecycle metadata and guided checks, then rereads the saved source
and rechecks current actor/resource permissions. Digests bind the full captured
profile without publishing capabilities, trust lists or toolchain configuration.
Existing build scopes are descriptive requirements, not new permission grants.
No execution, installation, artifact-byte access or release authority follows.
Public execution uses the separately wired original owner described below;
preparation itself grants no execution, status/Cancel or release authority.

The private attempt owner records one issue for an exact approved-plan target.
Only its newly returned one-use continuation can accept the original queued build;
the build row and causal receipt/index commit in one root-owned transaction.
Current authorization applies to accepted replay without rerunning historical
preparation. Interrupted issued work stays unconfirmed. Metadata admission never
holds a transaction over artifact writes or build execution. This storage seam
starts no build and enables no public capability.

The private execution composition reuses the original Guided/Request owners,
resolver, materializer, hasher and artifact adapter. A trusted repository seam
intercepts only the original queued write for exact causal acceptance. The
ordinary composition keeps its original repository. Build/artifact work runs
after the short admission transaction; accepted independent work can finish
after outward consent ends. An internal owned-job wait supports host shutdown
after admission closes. It grants no start, cancellation or release permission.
Definite non-start bookkeeping requires the newly issued owning continuation,
the settled original request and confirmed absence of accepted/business rows.
Unknown outcomes grant no retry. Public plan/status/Cancel activation and actual
installed-host qualification remain separate from this private owner.

Public `systems.prepare-build` reuses the original metadata-only preparation
owner through optional captured Desktop/Managed read factories. Roots select
the trusted profile and definition partition. The existing read-system MCP
tool uses an exclusive `buildRequest` selector, without caller configuration.
Exact current actor/client/host/workspace and original build/resource scopes
remain required through final reply. ModelRead remains latched after observing
a selected model. Detached closed codecs preserve correlation through HTTP/MCP.
This read starts no effects or feature initialization. Approved execution,
status, Cancel and installed-host qualification remain separate Task8 work.

Private approved build planning reuses the original scoped plan ledger and
decision use case. Preview v20 carries the exact saved base, trusted descriptive
profile, original digests, resources, scopes and counts. The separate default-off
build option cannot be enabled by design Save or Model capabilities. New proposal
validation reproduces the entire original no-effects preparation in the actual
root transaction, against the captured host profile and current resource policy.
Stored read/decide and finite permission facts also require explicit opt-in.
The existing popup/chat renders this exact projection and original decisions.
Generic authors/step preparation deny selected builds. Public build/status
use the separately wired original owner below; explicit public Cancel and
installed-host qualification remain pending.

Actual private build dispatch selects the original saved approval instead of
accepting caller-declared build contents. Current actor/client/host/workspace,
decision revision, expiry and original predecessor receipts are checked in the
root owner. Exact metadata preparation is reproduced before new effects; the
actual captured Guided profile must match the approved profile digest. The
original approval execution fence serializes issue/queued acceptance against
decisions. Existing original attempt indexes and business rows prove replay or
uncertainty; no historical issue gains a new continuation. Original materializer,
artifact integrity, status and explicit Cancel behavior remain in use. Accepted
jobs outlive outward consent but stay tracked for admission-close/drain before
storage shutdown. A separate explicit metadata wrapper lets original sibling
steps run in a build-bearing plan, while selected builds remain unavailable to
generic authors. Public Root/transport publication and installed hosts are not
qualified by this private component.

## Public original build integration

Both trusted Roots now connect exact prepared build proposals, existing approval surfaces and original Guided execution through `composeHeadlessSystemBuildSteps`. The separate build configuration captures the app-selected full profile and definition placement; the actual execution ports must match the approved profile digest. Existing scoped records, owned prior-step receipts, execution fences and queued business rows remain authoritative. The public result names the exact original build, saved System and revision, and existing lifecycle reads report actual outcome. Final publication rechecks original accepted proof and current policy in the real owned/stable-read boundary. Original headed composition remains unchanged. Original accepted backend jobs survive caller withdrawal and drain before storage closure. Explicit public Cancel uses original accepted lineage and current control authority; installed-host journeys remain pending and this feature does not qualify the parent roadmap.

## Accepted headless build control

Public `systems.cancel-build` is an explicit control of an already accepted original attempt. The closed target carries the original host/workspace/plan/decision revision/step/build ID. Original trusted identity is never caller-supplied. A bounded historical build-input reader grants no approval; the original accepted attempt indexes and actual business row must match that exact client, principal, organization, workspace and host. Current full build scopes (including conditional ModelRead) are checked inside the original owned transaction before control. The original Cancel use case performs the CAS write; loss of authority aborts the transaction. Repeated cancellation and settled success/failure are read-only. Actual owned/stable publication rechecks accepted lineage and terminal value. Approval expiry/revocation, consent withdrawal and socket closure do not implicitly cancel independent backend custody. No artifact deletion or worker-exit proof follows. The existing MCP run-step tool gains only optional `cancelBuildId`; original calls and 47/10/34 discovery bounds remain unchanged.

## Headless internal System releases

Configured plan-review clients can prepare and compare original System releases through finite metadata reads, obtain separate exact user approval and publish through the original immutable command. Public read projections, approval UI, current permissions and causal replay use shared original contracts. Public integration supersedes earlier component notes that described release access as private-only. Original preview integrity/readiness disclaimers and generic/default denial still apply. No built-System retrieval, deployment, runtime execution or provider/model authority is added.
