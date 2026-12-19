> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

The shared plan approval popup and chat show the exact Workspace action when
the host supplies a Workspace plan. Creating a workspace shows its name and
whether it includes the System Foundation assets. Selecting a workspace shows
its ID. Both views list the permissions before the user can approve.

`takeover/SavedWindowSurface.tsx` extends the original private Asset staging with
readonly saved System composition, component, validation, build, fixed-profile
test and publication views. The Asset-only surface keeps its original default
type and behavior. Both use one `SavedWindowSurfaceFrame` suspension owner, so
the same manual tree, dialog fields, scroll and safe focus restoration survive
switching saved views. Private replies must match the exact captured selection
and workspace; normal views require the current revision, while saved evidence
may display its correlated older source. The original bounded composition
preview runs no backend code. Pending views stay hidden and inert; readiness
requires connected current contents. Reports distinguish saved test outcomes
from unchecked execution readiness and unchecked build/release artifact bytes.
Both app hooks now reuse this surface for original saved Asset and System data.
Native editor presentation identity stays stable through reveal and parent renders.
The complete connected current view is required before acknowledgment; manual
drafts, dialogs and focus survive revoke. Installed-host checks remain separate.

Native Form action and routing controls use the pure application-level Form
configuration rules. Their existing helper exports forward to that same leaf,
preserving callers and supported mapping behavior. This keeps the reusable rules
free of React and lets later Headless design use the native policy without an
application-to-UI dependency. It grants no submission or execution authority.

The window-consent popup explicitly lists the seven readonly saved Asset views
and explains that complete source stays in the app window. Root activation uses
the dedicated original readers; the popup grants no editing, source execution,
publication or Model runtime permission. Installed-host and parent qualification
remain separate from these component checks.

`windowDraftHandoffRegistry` composes mounted manual editors. Busy or unavailable
editors deny takeover; explicit Save runs original dirty-editor saves in order
and rechecks every current result. Registration changes, failed saves and newer
edits keep takeover unavailable. Studio/customization editors register only in
manual mode. Readonly presentations never register or save. Both host hooks use
the same registry for consent, context and final reveal, including missing
Systems registration as busy. `ManualWindowSurfaceContext` suspends manual portal
visibility, interaction and focus traps during active native display while
retaining fields and restoring the same dialog focus. Window consent stays
outside suspension. This changes no production activation or editing permission.

Desktop and Managed browser hooks reuse the same private saved-view staging and
manual surface. Each passes its captured delivered command to its own private
reader and acknowledges application only after synchronous connected reveal.
Managed document, bearer, workspace and page retirement cancel held preparations;
busy or dirty Systems drafts deny reveal. These components do not enable host
activation, replace manual editor guards or qualify installed-host journeys.

`takeover/AssetWindowSurface.tsx` lazily mounts native Asset contents beside the
manual page. It keeps the manual React tree and layout, input values and scroll
position while hiding and inerting that surface during a reveal. It restores
the last manual focus target only when the document has OS focus and no other
control owns focus. Closing the surface retires its private stage. The shared
queue supplies a detached, frozen exact delivery to preparation; a private read
uses that delivery's lease, sequence and command ID rather than mutable state.

`takeover/NativeAssetWindow.tsx` renders exact saved Catalog, User Library,
Studio and customization views with the original readonly components. Saved
composition, setup and validation views display the actual plan and planning
results. They never claim execution readiness. The private staging controller
keeps at most one active and one pending subtree, requires connected native
contents, and rechecks current document, lease and navigation before reveal.
Pending trees are hidden and inert. A failed post-commit visibility check must
retire its ready handle. Hosts retain the mounted manual surface and own lease
retirement and focus restoration. These components alone enable no public tool
or host delivery; host wiring and real journeys remain separate qualification.

The original Asset Library detail panel has an optional readonly presentation
mode for exact Catalog/User Library definitions. It detaches the saved display
model, matches the requested definition/version and reports readiness only from
connected current contents. Presentation instances omit the Foundation preview
and validation action; ordinary manual instances retain both. This component
does not navigate, reveal a staged view or grant a lease. Original app read and
staging owners must still authorize and fence the full window handoff.

Manual validation keeps the current definition and version in view. If a
request disables its focused button, the dialog holds focus until the same
button is available again. A reply leaves focus on any other control
the user has selected. A retired request cannot disable validation for a
new selection.

The takeover resource card also supports exact saved Models. It shows the Model
record ID and saved update timestamp, with a fixed status/type summary from the
original reader. It offers no execution controls or private file details. Current
ModelRead and separate window consent remain host-owned; changing the card's
display cannot grant authority or qualify a runtime.

The existing takeover resource card shows exact saved Context IDs/digests or
accepted Context task IDs with fixed bounded summaries from the owning reader.
It renders no source/query/model content. Existing consent, dirty navigation,
delivery and revoke behavior remains authoritative; displaying a resource grants
no execution or save permission.

- Page summary UI lives in `modules/ui/shared/page-dashboard`. Keep metric
  derivation host-neutral and use host adapters only to compose existing scoped
  clients. Home and Systems count active systems with at least one published
  release; unpublished builds do not count. Home also counts active dataset
  groups, generated models, and active published/customized assets. Assets Used
  sums resolved asset instances from the latest published release per system.
  Artifacts Uploaded applies the same visibility and source grouping as the
  Artifact Browser, excluding its hidden internal sidecars and system builds.
  Loading and unavailable summaries show
  bounded placeholders and never surface raw transport failures.
- User-facing glossary hints live in `modules/ui/shared/glossary`; add or update entries when introducing novel form-field or detail-label terms. Expanded collapsible panels must allow hint bubbles to extend beyond the card boundary instead of clipping their definitions.
- Dataset Preparation output fields live in
  `modules/ui/shared/data-management`. Keep the editor task-aware and usable
  without raw JSON Schema knowledge: show every generated task's default model
  schema, use labeled native controls, protect required training purposes, and
  keep decoder guidance in plain language. When source attribution is selected,
  show its locked companion fields beside the example shape and explain that
  the system adds them from source records after generation; do not make them
  editable model fields.
- Global renderer notifications live in `modules/ui/shared/notifications`. Desktop
  and thin-client shells mount one provider, place the bell immediately before
  Settings, and render the fixed dropdown/toast viewport below the top bar.
  Transient messages remain visible for five seconds before a short fade;
  activity records use bounded structured progress and persist in the dropdown.
  Keep records workspace-filtered, bounded, sanitized, and free of paths,
  secrets, stacks, prompts, logs, and raw provider/runtime payloads. Contextual
  validation, blocking diagnostics, empty state, loading state, and form help
  remain inline rather than being converted into transient notifications.
  Draft edits must stay quiet: do not publish or render automatic messages that
  merely announce a local change or remind the user to save. Use a compact dirty
  state affordance instead, and show save guidance only after a save attempt or
  when another requested action is genuinely blocked by unsaved work.
  Routine successful reads must also stay quiet when the resulting content
  already confirms success, including initial loads, refreshes, searches, and
  detail selection. Keep empty results contextual and inline. Do not publish a
  separate queued message when durable task activity already represents the
  same background work.
  Existing feature state should publish terminal outcomes through
  `TransientNotificationPublisher`; authoritative long-running work should use
  the typed notification-center task API. Every producer supplies a stable,
  user-facing `source`, the owning `workspaceId` when applicable, and bounded
  safe copy. Do not render the same transient outcome locally. Add every new or
  changed alert/status surface to the classified inventory in
  `notifications/tests/notificationMigrationInventory.ts`; its guard permits
  necessary contextual feedback while preventing removed page-level patterns
  from returning.
- Context Management UI lives in `modules/ui/shared/context-management`. Keep
  RAG Databases, Context Packs, and Context Browser host-neutral. Manual and
  source-derived packs share the same safe formatted Markdown review. Context
  Browser follows Artifact Browser cards and View Details modal conventions.
  Link each card to its own detail action, keep the pack editor caption stable
  as its line count changes, and distinguish delayed and failed detail reads
  in the open dialog. Preserve current request and dismissal ownership.
  Place query, rebuild and typed-delete refusals inside the current dialog
  using the renderer's fixed safe text. Preserve the existing page fallback
  after dismissal. A successful query with no matches should say so.
  Tie a failed detail notice to its requested item. Clear it after a successful
  explicit reopen of that item, and do not show it after a different detail.
  A late failure cannot replace the active dialog's feedback.
  The shell bridge owns authoritative generation/retrieval task progress;
  save, discard, and delete publish terminal outcomes, while validation,
  blocking diagnostics, loading, empty results, and routine reads stay inline.
- Keep glossary hint buttons off broad page headings and descriptive home-area cards. Use them beside form labels, filters, and compact detail rows where users need help understanding what to enter or read.
- Shared buttons use the centralized controls stylesheet. Keep primary and
  outline buttons flat and rounded. Outline actions must include both `ui-button`
  and `ui-button--outline`; the obsolete secondary modifier must not return. No
  button may use native appearance, grey fills, gradients, inset highlights,
  raised shadows, or hover translation.
  Customization target cards also carry `ui-button`, retaining their grid layout
  while receiving the shared visible keyboard focus ring in both hosts.
- Artifact preview UI lives in `modules/ui/shared/artifact-preview`. Keep previews sampled and bounded: text-like previews should show only a small first-page-sized sample, image previews should prefer compressed/downscaled object URLs, video/PDF previews should be visually constrained, and full-fidelity viewing should remain a download action where supported. Keep download hints with the Desktop command. Managed displays the preview and any parsing issue without suggesting a command it lacks. Office document and spreadsheet previews should stay placeholder-only until a safe parser is added.
- Modal headers should stay fixed at the top of the modal, use a darker header background than the body, place the clear modal title on the left, and place the red square close button on the right. Put scrollable content inside the modal body region so only the body scrolls when needed. When one modal opens from another, use the stacked modal overlay class so the newest modal is visually on top.
- Import Assets UI lives in `modules/ui/shared/asset-package`. Keep the starter
  deterministic and contract-owned, perform its Blob download locally, keep file
  reading in the surface client, put package parsing and trust decisions behind
  application use cases, require exact capability consent, and reuse the shared
  ordered-workflow surface in desktop and thin clients. Show a valid inspected
  package ID alongside a distinct name. Keep eligibility separate from the
  capability review, and link each installed action to its own visible version.
- Functional system-default previews live in `modules/ui/shared/foundation-assets`.
  They consume the closed data-only functional catalog, remain side-effect
  free, and never accept definition-provided components or source.
- The shared System Builder editor lives in `modules/ui/shared/system-builder`.
  Keep system records and immutable revision state behind its client interface;
  both desktop and thin-client surfaces must use the workspace-scoped exact
  composer catalog and the same draft, validation, history, and save semantics.
  The shared Design surface has a collapsible Layouts bar, a Canvas, and a
  details sidebar with Properties, Styling, and Layers tabs. Classic starts
  with the full hierarchy. Redesigned focuses the current visual layer and
  its contents. The breadcrumb returns to a parent, and Show full canvas
  restores the overview. Keep the two display choices local to the mounted
  editor. In Redesigned, structural, unplaced or missing definitions fall
  back to the original overview without discarding the active focus choice.
  Keep focus and keyboard order inside the visible branch of the Canvas and
  preserve access to other branches in Layers. Configure identity, Collapse, breadcrumbs, protected-node actions,
  Connections mode, immediate local layout selection, and recursive preview are
  shared UI rather than host-specific reconstructions. Layout choices load only
  after the Layouts bar is opened. States regions start collapsed. Only the
  active Properties, Styling, or Layers body mounts, and presentation state is
  not persisted. Narrow layouts use focus-restoring panel controls. Systems
  keeps the Compose panel
  mounted while sibling tabs are active so its canonical draft and loaded catalog
  survive Manage and Build handoffs; other tab content remains lazy by default.
  Definition reads share only pending demands with live subscribers. Settled or
  inactive generations cannot poison new navigation or explicit retries; each
  physical request retains its budget slot through final cleanup.
  Every exact slot-bearing Canvas container exposes Add element. It opens the
  shared modal scoped to that container, lets the user choose an available
  region, and requests bounded searchable compatible definitions and compatible
  unassigned visual instances. Results are grouped into labeled UI categories
  with a category filter directly below search. Compatible built-in page
  layouts appear under Containers and layout. Selection maps to canonical add/place commands,
  closes the modal, selects the result, and reveals it on the Canvas. Layers
  retains explicit native move-destination and order controls. For repeated
  region captions, show the visible hierarchy and include the current parent
  and region identifiers only if the paths still match. In Redesigned,
  also show each unique destination in full beside the native control.
  Keep the native name and option value intact. Show a wrapping
  destination below the select for these choices. Distinguish otherwise
  identical compatible definitions with their existing definition ID. For
  unassigned elements with the same visible name, show the existing instance
  ID because these items do not have a branch path. Preserve the region key and pass through the exact selected definition.
  Do not restore a
  persistent Asset Palette, drag surfaces, or renderer drag state.
  The structural Composer catalog projects abstract source-ordered geometry for
  all slot-bearing assets so the Canvas never stops at an intermediate page,
  card, form, conversation, or trusted visual system facade. Do not render
  standalone catalog fixtures inside those containers: container nodes show
  their actual named regions and leaf nodes alone render their
  composition-aware semantic surface.
  If a saved historical container has canonical child placements but its exact
  catalog contract is unavailable, show those occupied edges through bounded
  read-only structural regions. Never infer compatibility or accept additions for
  that fallback, rewrite the exact instance version, or persist renderer-derived
  slots. Without exact geometry, preserve source-order auto-flow rather than
  assigning overlapping named grid areas.
  Fixed layout rows expand to show placed Canvas children without nested region
  scrollbars; the outer Canvas remains the single scrolling boundary. Never
  serialize selection, focus, disclosure, or panel state.
  Structured saves must preserve exact root references, structure, placements,
  configuration, and typed bindings. Do not infer a replacement root from visual
  order, accept arbitrary port names, or mix containment with bindings. A
  legacy-flat hierarchy may be materialized only by the application preview
  operation after an explicit layout selection or the closed-reference Minimal
  default request; the renderer must not synthesize or persist it directly.
  Foundation layout regions are fixed abstract container projections. Ordinary
  containers expose a shared Container layout summary and group schema-declared
  direction, spacing, padding, alignment, columns, wrap, and responsive controls
  under Layout. Do not add
  editable width, height, region, CSS, responsive-rule, or raw JSON controls.
  Layout selections go through the application preview client, immediately
  update the local undoable Canvas draft, and persist only through the normal
  immutable-revision save. Classify unmatched instances from exact catalog
  summaries: compatible visual instances appear only in an Add element modal;
  policies, models, workflows, contracts, unknowns, and other nonvisual assets
  remain selectable under System resources and logic in Layers.
  Structural catalog summaries include exact identity, ports, slots, geometry,
  availability, and compatibility but omit configuration schemas and defaults.
  Properties reads exact detail only for the current selection while active;
  Styling reads only the exact root detail while active. Ignore superseded
  responses. Candidate searches are exact-parent/region scoped and paged.
  Full instance configuration remains in the revision draft for preview,
  undo/redo, validation, and immutable save.
  Compose previews use the shared modal and recursively render current in-memory
  placements and configuration through registered side-effect-free System
  Foundation renderers. Keep node counts and viewport frames bounded, expose
  unsaved/unassigned/unsupported states truthfully, and never execute backend or
  unqualified implementation logic or imply release, activation, or deployment.
  Foundation v3 Properties exposes all declared content plus allowlisted
  per-asset style roles. Styling edits the system-root theme with native color
  pickers and bounded selects for typography, density, buttons, forms, and
  surfaces. Both use the canonical undoable draft and immutable-revision save
  path. Semantic style fields must not appear in Advanced JSON, and previews
  may project only stable data roles and generated CSS variables, never user
  CSS, selectors, or arbitrary dimensions.
  Foundation v1/v2-to-v3 upgrade remains an explicit preview and confirmation;
  never write during preview or discard unmapped configuration. Confirmation
  creates a new immutable revision and preserves the exact source revision.
  The Systems Manage surface must remain shared between desktop and thin client.
  Distinguish an unavailable list from a successful empty search. Keep details
  in the existing notification and let Refresh retry the same query. Each row
  action describes its system using the visible name, description and revision.
  Include the row position for assistive technology when names repeat.
  Consume its workspace-scoped application projection instead of joining system
  records and releases in renderer code. Preserve native table semantics on wide
  screens and labeled card rows on narrow screens. Preview exact revisions in
  the shared modal; route edits into Compose; use canonical clone, archive, and
  restore commands. Describe delete as recoverable archive behavior and never
  imply that immutable revision or release history was erased. Keep Duplicate,
  archive, restore, and delete in Manage rather than duplicating them in Compose.
  The Compose system picker requests and displays active records only; archived
  records remain available in Manage for preview and restoration. Successful
  Manage lifecycle actions invalidate the mounted Compose picker without
  reinitializing an unrelated active draft.
  Keep its entry surface separated into semantic fieldsets for editing an active
  system, creating a named system with the default Minimal layout, and creating
  from a template. Both creation paths require explicit independent names and
  must not share hidden form-name state.
  The existing-system picker stages a choice; Edit system loads it, and preview,
  upgrade, build, and editor controls stay hidden until its revision is ready.
  Put the loaded-system actions in one toolbar immediately below all three forms,
  never inside an option fieldset. A direct Compose visit shows only these forms
  and must not request the Composer layout catalog. Request it only when Edit
  system, Create system, successful template creation, or an active Open in
  Compose handoff needs it.
- The shared System Builder lifecycle uses a focused Build & test modal from
  Compose and a separate Publish workspace in
  `modules/ui/shared/system-builder`. The modal receives one exact saved system
  revision and never accepts renderer-selected deployment, capability, trust,
  ABI, or toolchain policy. Publish consumes the application-owned systems/build
  projection and requires explicit confirmation before calling release approval.
  Host clients may translate transport envelopes only; they must not generate
  releases or bypass lock and artifact verification in the renderer.
- Published-build lifecycle clients expose only read and invoke operations over
  exact release identity, a projected action, and an opaque expected revision.
  Shared UI must render only the application-projected next actions: Install;
  then Start, Deactivate, or Uninstall while stopped; Stop while running; and
  Activate or Uninstall while inactive. Visual starts consume only a bounded
  host launch descriptor and open the system automatically; service starts have
  no Open System control. Deployment/run IDs and host policy never belong in
  renderer state or form fields.
- Build & test preparation is authoritative only after the application re-reads
  the exact revision, validates it, and resolves every part against the same
  host-owned target profile used by the build command. Keep resolver diagnostics
  and technical policy out of routine UI results. The automated packaged
  lifecycle qualifies Windows Electron and local Chrome keyboard, semantic,
  reflow, and axe checks; physical screen-reader and other-platform evidence is
  separate controlled qualification and must not be inferred from that run.
- Message-composer properties use the shared sanitized compatible-model query
  and require one workspace model resource before a controlled chatbot can
  validate. Keep the picker lazy, accessible, and bounded. Do not expose the
  model binding through Advanced JSON, accept arbitrary provider/model/path
  text, seed reference transcript messages, or infer a default model.
- The shared `SystemRunWorkflow` remains the reusable advanced workflow
  presenter, but desktop and thin client do not mount it as a standalone
  Systems tab. It discovers bounded application-owned profiles,
  prepares only the explicitly opened exact source, renders finite field and
  result primitives, validates local input shape, masks sensitive review
  values, and requires explicit confirmation for change or execution actions.
  Renderers must not choose authority, policy, host capabilities, runtime ABI,
  sandbox qualification, paths, credentials, or raw provider/runtime output.
  Artifact previews stay inert and bounded, and image object URLs are revoked
  when results or workspace context change.
- Publish mounts the shared lifecycle cards in both hosts. Each card reads one
  exact published release, renders only application-projected eligible actions,
  disables duplicate submissions, and uses the opaque revision as a freshness
  guard. On desktop, a visual Start prepares the host runtime and opens or
  focuses the exact immutable revision in a dedicated sandboxed Electron window;
  Stop closes its conversation session and window without erasing the transcript.
  A release mismatch, unavailable source, repeated catalog cursor, or catalog
  bound fails closed. The runtime renderer can read its bounded transcript and
  submit messages, but it cannot choose workspace, release, instance, model,
  storage, approval, or runtime authority.
- Add a future workflow by registering an application handler that projects the
  existing authoritative use cases into the shared contract. Do not add a new
  reference-specific presenter, host page section, or renderer-owned policy.
  The generic host clients only translate trusted transport envelopes and
  sanitized failures.
- Automated semantic tests for these shared asset/system presenters are
  regression evidence, not a WCAG conformance claim. Each supported desktop and
  thin-client profile still requires the keyboard, focus, zoom/reflow,
  contrast, screen-reader, status, and error review in
  `docs/operations/asset-system-support-qualification.md`.
- `npm run test:visual-composer` runs the shared one-worker Composer workflow
  against a freshly packaged Windows Electron application and local Chrome with
  isolated state and sanitized ignored evidence. The packaged workflow also
  starts the controlled chatbot in a separate window, submits button and keyboard
  turns, verifies restart persistence, and checks physical runtime-database
  isolation. Its pointer, keyboard-cancel, undo/redo, axe, 320-pixel reflow,
  forced-colors, reduced-motion, and runtime checks are automated regression
  evidence; they do not replace physical touch, assistive-technology, manual
  security, real-model quality, or other-platform qualification.


Composer candidate continuations bind the normalized workspace/query and retain
Foundation and registry positions. Sparse compatible pages remain traversable;
late Load more responses and repeated cursors cannot populate a changed picker.
Workspace changes pass an explicit browse scope. Subtree removal preserves the
layout structure through undo/redo. A failed selection or clear keeps a confirmed
workspace usable, while failed authoritative reloads continue to gate access.


Workspace page dashboards consume one versioned scalar summary per page, preserve
available values when another metric group fails, and mark unavailable counts
explicitly. Settings retain their existing settings read. Shared artifact
visibility policy lives in the artifact contract and is reused by counts and the
browser; the presenter does not own an alternative visibility rule.

- Canvas draft integrity uses an explicit saved checkpoint independent of the
  bounded undo history. Creating or switching systems requires saving or
  discarding edits first. Host transactions synchronously lock editor controls
  and fence late responses by workspace, client and system. Current-revision
  loading is independent of optional history; failed revision reads offer an
  inline retry and retain only a generic diagnostic. Composition previews are
  nonexecuting: useful form/dashboard controls do not establish business data
  writes or model inference. See `docs/diagnostics/system-builder-canvas-testing.md`.

- Canvas performance uses owned immutable snapshots with unchanged-data sharing,
  indexed move targets and bounded exact in-use definition reads. Bootstrap
  stops after finding the required Minimal layout; compatible browsing remains
  paged. Record local algorithm and browser-paint observations separately from
  pending reference/manual qualification; retain failures and source identity.


Asset customization list, history and target-detail reads are fenced by request
sequence, workspace and client identity. A newer search can supersede a pending
list request; stale successes and rejections cannot replace current data or
clear its loading indicator. Rejected current reads release controls with a
static safe retry message. Mutation and publication authority remain unchanged.
A pressed customization target matches the chosen definition, version and
implementation release. Rows without a release start unselected. History
commands describe their own visible draft and revision, and both confirmation
dialogs identify the proposed target before the existing explicit action.
Page dashboard metric details belong inside their description (`dd`), preserving
valid definition-list semantics on Assets and Systems.

Notification bell controls reference the panel only while it is mounted.
Escape, the Close button, and a workspace change that closes the panel return
focus to the bell. When a mouse or touch action outside the panel closes it, an
outside control keeps focus if it has focus. If focus returns to the page
background, the bell receives it.

A changed client also clears a preferred target's old details and draft. Save,
review, publish and abandon settlements are fenced by current owner and operation;
rejections release controls with safe retry feedback. Synchronous submission
admission prevents duplicate same-turn writes; exact host commands and revisions
are preserved. Earlier history reads cannot replace a confirmed mutation revision.
The Browse-provided initial preference applies only during owner initialization;
manual searches retain the user's current target and never reapply that preference.


Dataset Preparation memory-admission errors are a notification-center outcome
without an inline duplicate, including preflight rejection. Shared memory copy
uses validated numeric RAM/VRAM shortfalls, subtracts permitted overflow and rounds
upward. Missing facts never produce an invented amount or bypass a guard.
Other contextual validation and security/readiness blockers remain unchanged.

- Saved dataset setup validation lives in `dataset-version/datasetVersionReplay.ts`.
  It produces one complete frozen value or a fixed denial before any form change.
  Supply the exact workspace/version/dataset artifact and a ready, authorized
  source-list projection; retain duplicate matches so ambiguity is rejected.
  It validates configuration only. The page must separately check async freshness,
  consume an explicit one-use handoff and acknowledge actual application. The
  application remains responsible for authorization, bytes, runtime readiness
  and publication. Do not restore provider destinations or historical approvals.
  The pure component does not yet replace either host's existing reuse handler.

- Artifact Browser details in both apps mount `DatasetVersionPanel` through the
  existing version clients. The panel resolves one exact complete-dataset key,
  exposes history/comparison retry and refresh, and binds explicit publication
  to the current version and destination. Public confirmation resets on input
  changes. Setup reuse is shown only when an applying consumer is supplied;
  navigation alone cannot acknowledge application.

The dataset-version `useDatasetVersionReplayHandoff` hook owns one ephemeral
page request and a separate consumer-session claim. It captures bounded frozen
JSON without getters, retires stale scope/navigation/edits and resolves success
only after the consumer's applied-state commit. Desktop uses this with its
complete validated settings hook. The coordinator grants no authorization,
source-byte proof, runtime readiness, provider action or parent qualification.

### Composed Context workflow checks

The focused Context journeys connect the mounted shared Studio to real desktop
preload/IPC or local HTTP, existing host composition, application lifecycle,
runtime-adapter staging and new JSON catalog/binding files and stored bytes.
They check private review, explicit Save/Discard, exact saved bytes and digest,
reopen, manual rebuild refusal, source lineage, confirmed deletion and scoped
recovery. Save failures keep reviewed output available for correction.

Worker output and archive inspection are finite synthetic fixtures. Browser
source selection uses the actual Artifact Browser client and capability rules;
its test composition supplies no installed models. Actor/sender admission is a
fixture. These tests do not qualify Python, real archive parsing, model accuracy,
OCR, providers, installed app windows, process restart, native cleanup or final
combined testing. See the comprehensive UI coverage ledger for exact cases.

Registered HTTP and IPC failure envelopes are checked before client rendering.
A missing owned staged file, thrown storage error or refused storage result must
not disclose paths or private error text. Reviewed output remains retryable.

### Context preparation failure checks

The composed Context tests also check generation-start and source-staging
failures through both registered app connections. A refused dependency must
show fixed public text, keep source bytes or manual input available, and permit
a corrected preparation. Exact public envelopes are checked before rendering.
The faults occur before worker acceptance. They do not qualify running-worker
shutdown, terminal runtime errors, installed hosts or final combined testing.

### Saved-version comparison and reuse checks

The composed Dataset qualification file also mounts the saved-version panel
after two actual preparation approvals. Both app connections use real version
comparison/reproduction, SQLite documents and recipe/object bytes. Eighteen
added cases inspect exact settings-only change text and exact saved recipe/source
lineage sent to the selected-version callback. Read failures or damaged bytes
refuse reuse and allow correction. Late replies cannot call a retired panel
after unmount or changed workspace, client or selected artifact. These are
component-boundary prop changes, not full page navigation qualification.

The callback is a finite test consumer. Acknowledging it does not qualify setup
application by the receiving page. Worker/quality/access/readiness and declared
fault/delay seams remain fixtures. Parquet row editing, actual workers, provider,
installed-host, native/process and final checks remain separate. Accepted model
accuracy and OCR checks stay closed; these fixtures supply no new qualification.

Saved source-pack Rebuild restores the saved input mode after current-session
acceptance, so a fresh renderer shows the explicit Markdown review/save controls.
Legacy packs without a mode use the existing source-materials default. Manual
packs retain the application rule that requires re-entry instead of rebuilding.
Obsolete success/error replies cannot alter the current workspace task or mode.

Manage systems owns pending reads and actions within the mounted workspace/client session. Query changes invalidate old page and newly requested preview results. Synchronous admission prevents duplicate actions, and fixed caught-error notifications retain explicit retry paths through the notification center. Exact revisions and existing archive/restore/clone authority remain in application services. Owners retire during layout cleanup at commit, before passive effects. An abandoned replacement render does not change the committed session. Confirmation changes are synchronously refused while an action owns them.

Build & test and Publish use committed workspace/client/target sessions. Retry failed checks or reads through the named control; unexpected errors use fixed notification-center copy while typed readiness and policy denials stay contextual. Synchronous admission owns build, cancel and approval commands. A confirmation captures its named system, exact saved revision, build and lock. Validate the returned build/release target before showing success; failed post-publication refresh cannot negate a saved release. Retire owners during layout cleanup and preserve committed state across abandoned renders.

Published lifecycle cards own committed workspace/client/build/revision/release sessions. Match status/action reply release identity before adopting controls or success. Keep one physical status-read slot until settlement; accepted actions invalidate an older poll result without claiming cancellation. A denied action waits for that slot, then performs one fresh authoritative reconciliation. Layout retirement prevents old replies, busy state or notices from affecting replacement controls. Eligible actions and expected revisions remain application-owned.


- Host-neutral application-setting fields live in `modules/ui/shared/settings`.
  They use public contracts and glossary UI only. Desktop field paths remain
  compatible reexports; host clients and action ownership stay outside this module.
  Labels target real controls and keep interactive help outside the label.
  See `settings/README.md` for supported values and secret-draft rules.
