# Shared Data Management UI

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

The shared `useDatasetPreparationConstrainedJson` hook records the first fresh,
ready recommendation for a model/device/task/workspace selection. Later free-RAM
polls do not change that initial checkbox choice. Explicit true or false always
wins. Changing the selection starts a new recommendation; unavailable startup
facts do not freeze a false default before the decoder becomes ready.

Readiness and the intended mode are separate. A selected checked mode stays
checked when readiness disappears, and each host refuses submission before
dispatch. The user can explicitly uncheck it when the shape remains valid.
Invalid shapes still disable the control and refuse generation. A stable
recommendation never replaces the live memory guard, worker capability check or
schema validation. No model accuracy or offload capability follows from these
renderer tests.

`GuidedIngestionTaskPanel` presents the shared three-step Add data workflow for
desktop and thin client: choose Files, Website pages, or Hugging Face dataset;
select the bounded source; then add it. Safe limits are automatic and technical
scope controls remain under Advanced settings.

Redesigned Light and Dark retain the same active source and mounted file
input. The name list shows the selected names as plain text. Its icons are
decorative. Keep the native picker, task progress and chat preparation in
the existing steps. A version or theme change cannot submit the selection.

The source and scope choices use the shared primary choice controls, and local
file selection uses the shared styled multi-file input and confirms the
selected file names before import. Hugging Face Step 2 includes
a token-only settings card backed by the same persisted Hugging Face setting
used elsewhere; public datasets do not require a token, while private or gated
datasets may. Selection asks for a user or organization, lists bounded
datasets, and then lists importable files with checkboxes. Dataset rows show
the provider's declared license. All data includes non-open and unknown
licenses. Choose Open Creative Commons or Other open licenses to narrow the list.
Changing filters clears the previous selection.

Provider credential status, saving, clearing and both browse operations use
fixed failure text. Keep the selected namespace or repository available for
a deliberate retry where the original owner allows it. Check the current
credential in Settings after an unconfirmed change. Never display arbitrary
exception content from these reads and writes. Website scope keeps the
original page limit and the provider rules next to Advanced settings.

Run
`python dev-tools/helpers/run_focused_checks.py --profile headless-data-license-discovery`
to check the provider adapter, host transports, and shared picker. The provider browser
returns the immutable revision for every file; the guided task imports only
checked files and records those exact revisions without asking users to type
repository paths or commit identifiers. Desktop and thin client mount only this
guided workflow; the retired Other import tools are not part of the page.

Desktop functional UI coverage follows all three sources through Data
Management into Artifact Browser detail: two selected local files, two website
pages, and one checked file from a representative public Hugging Face dataset.
The website and provider boundaries use deterministic host fixtures so the
suite remains CI-safe and does not scrape live sites or depend on provider
availability.

Artifact Browser presents uploaded and generated artifacts with the same card
layout. JSON and JSON Lines use a formatted preview capped at 100 lines;
Markdown is converted to inert React elements without raw HTML, scriptable URL
schemes, or remote image loading; Parquet shows at most its first 10 rows
through the workspace-scoped review reader; and PDF shows a bounded raster of
its first page rather than active embedded PDF content. Internal system-build
artifacts stay in storage for traceability and do not appear in registered or
unregistered browser lists. Artifact names and media types ending in `+json`
are likewise internal; only ordinary `.json` and `.jsonl` JSON-family files
and the equivalent `.ndjson` line format appear in the browser.

The renderer slices local files into 1 MiB chunks and never builds a whole-file
buffer. Inputs are locked while a task runs. Persisted host progress feeds the
inline status and notification-center activity; users can leave the page,
cancel, or retry a retryable task. Public errors are bounded and redact paths,
credentials, cookies, and tokens.

After an acquisition succeeds, the shared workflow clears all source-specific
form selections, returns to the default Files source, opens the completed task
in the global notification dropdown, and scrolls the page viewport to the top.
Failed and cancelled attempts keep their form state so the user can correct or
retry them. The reset does not clear the host-owned Hugging Face credential.

Desktop names its task picker Training task. Managed uses Training goal.
Keep these names independent of the changing task help. Connect the current
explanation with the original select in both hosts.

Dataset preparation uses the same four ordered steps in desktop and thin
client. Shared presenter copy translates the contract-owned adaptive plan into
plain-language input intents, methods, tasks, inspected surfaces, and honest
limitations. Hosts must not recreate method compatibility or descriptions.
They show a method selector only when more than one meaningful option exists,
and Advanced settings contain only controls used by the selected method.
Desktop keeps saved workflow settings in an unnumbered section before Step 1,
omits Task settings when the selected task has no additional choices, and
places the optional dataset save name beside the final approval and discard
actions in Review and create. One explicit approval saves the complete curated
ready set. After success, both hosts switch to Artifact Browser, select the
exact saved dataset, and open its detail view. Dataset Preparation does not
render a post-save Saved versions section.

Review and create turns each actionable quality-report line into a link to the
actual ready, set-aside, or reason-matched records behind that count. The
focused modal shows 10 records at a time, keeps its decision controls fixed
while row content scrolls, and records local Approve or Reject decisions. The
aggregate report sections are not the review items.

The same large, fixed-control modal powers Dataset Review. Workspace Parquet
datasets are shown once per logical dataset, their newest version is selected
by default, and older versions remain available from a version selector.
Repository-only files do not appear until they are localized. Review rows opens
the modal; View table opens the 10-row paginated table below the cards. On wide
screens, that table includes Approve, Reject, and Edit
actions in its rightmost column.

Existing dataset rows are already approved, so Approve is locked. Reject verifies
the exact row fingerprint, removes that row, preserves the selected version, and
creates the next immutable minor version. Edit changes the read-only row into a
bounded editor; Approve changes performs the same exact-row verification, writes
the revised Parquet artifact, and creates the next immutable minor version.
Reject remains available while editing so the reviewer can reject the row
instead of saving an edit. Cancel exits without persistence. An original
workspace Parquet artifact is displayed as 1.0; its first immutable rejection or
approved edit is 1.1.

Dataset Preparation presents one selectable artifact list. Its All, Uploaded,
and Generated filter controls that list; generated or runtime-produced results
are mutually exclusive from Uploaded even when legacy metadata or a path looks
upload-like.

Text tasks accept CSV, JSON, JSON Lines, Parquet, TXT, Markdown, HTML, PDF, and
DOCX sources when the original filename extension or media type identifies the
format. JSON may be one object, an array of objects, or an object whose
`rows`, `data`, `items`, `examples`, or `annotations` property contains the
records. JSON Lines accepts one object per nonempty line. Fields must still
match the selected training task. The UI directs users to convert legacy DOC to
DOCX and Excel XLS/XLSX to CSV. TSV, RTF, and ODT are not currently accepted.

The explicit model-download control appears in the main body of Step 3, outside
Advanced settings. Starting it opens the global notification dropdown so
authoritative progress is visible while the user stays on the page or navigates
elsewhere. The activity remains owned by the shared model-download task; the page
must not publish a duplicate queued or progress message. A transient transfer or
late snapshot-validation failure is retried and retains the bounded partial cache
for a later resume. Running preparation only validates the local snapshot and never
starts or resumes a download. An incomplete snapshot clears the stale ready
selection and directs the user to resume the explicit Step 3 download.

Accepted dataset-preparation work also opens the global notification dropdown.
An app-shell bridge continues reading the workspace-scoped task after the page
unmounts, showing bounded section progress and a truthful terminal or
review-required outcome. Inline validation and corrective guidance remain on
the preparation page. Before any section completes, the notification explicitly
shows that the selected model and first batch are loading; subsequent updates
show completed sections. Topic-aware preparation groups small low-overlap
sentences into bounded semantic sections instead of creating one model request
per sentence.

Built-in generation model selection is capacity-aware without exposing hardware
identity. Desktop considers both total and currently available system memory: an
untouched Quality (7B) selection steps down to Compact (3B), or to Lightweight
(1.5B) when current memory pressure makes 3B unsafe. A user-selected or saved model
is never replaced automatically; known oversized choices are stopped before task
start, and every choice receives the worker's live-memory preflight. Resource
guidance never recommends the preset that is already selected. Desktop generation
defaults to allowing at most 1 GB of system-managed disk/swap overflow. Advanced
settings can require memory-only loading or explicitly allow at most 4 GB. When
the worker actually needs an allowed overflow, authoritative task progress opens
a warning notification explaining that the model is using disk/swap and may run
more slowly.

The structured-JSON checkbox is enabled only after authoritative runtime
capability confirms that the decoder is ready for the selected generation
shape. Desktop startup prefers an installed decoder-compatible Python version
when no operator command is configured. Desktop and thin client keep the
control disabled when capability is unavailable, so a saved or stale checked
preference cannot send a known-unsupported constrained request.

## Memory admission notifications

Dataset Preparation memory-admission failures use the workspace notification
center in desktop and thin client, without a duplicate inline memory error.
Desktop preflight denial publishes before dispatch; post-start desktop failures
remain in the existing background task activity. Thin-client observed task
failures publish to notification history. Contextual form validation and other
security/readiness blockers keep their existing presentation and enforcement.

The worker projects only the known memory-failure code and a bounded numeric
shortfall: resource kind (RAM, VRAM or combined), required bytes, currently
available bytes and explicitly permitted overflow. API/IPC and UI normalize
these facts again. Guidance rounds the remaining shortfall upward to MiB after
subtracting already permitted overflow. It describes a point-in-time observation,
not a guarantee that a later retry will fit. Unknown or malformed measurements
use safe smaller-model/retry guidance without inventing an amount. No exception
text, model/source details, filesystem paths, prompts or raw logs enter the new
public field. Existing guards, limits, admission, cleanup and offload opt-in
controls remain unchanged; notifications never authorize a denied model load.

## Distinct selected files

Use the existing command normalizer before matching files. It trims names. Check
duplicate normalized name/size pairs before creating or resuming a file task,
and use the same pairs to select the original bytes. Leading/trailing spaces
cannot distinguish two otherwise identical pairs. Reject ambiguous saved task
entries before byte transfer. A unique normalized name still supports transfer.

File transfer and resume bind each task entry to a selected file name and size.
Two distinct files can have both values in common, even with different dates.
Reject that ambiguous selection before creating a task. Keep the selection and
ask the user to rename one file and select again. Equal names with different
sizes remain supported. Selection rows have independent keys even for identical
metadata. Existing chunk limits, task ownership, checksum and publication guards
remain authoritative. Real host journeys exercise multi-file import and source
discovery; observing bounded file slices does not establish process RSS.

## Scanned PDFs

Desktop and thin client use `DatasetPreparationOcrSettings` for the same optional
scanned-PDF choice. It starts off and requires only PDFs, Document-structure
sections and an exact installed Windows language tag. No language is preselected.
The task checks the installed reader and language. This control performs no
supplier probe, installation or download. Each PDF is limited to 16 MiB by the
existing authoritative host/native checks.

Keep a checked choice visible when sources become incompatible, allowing it to be
turned off; refuse submission until corrected. Explicit method or goal changes
clear the opt-in. Lock the fieldset while a task runs, including requested but
unconfirmed cancellation. Desktop named settings preserve a valid explicit choice;
older records start off and malformed flags cannot activate recognition. Browser
page loads start off. Public requests contain no host source maps or staging data.

`DatasetPreparationTextReadingChecks` shows completed document/page/line counts
and the language, without raw provider/version values. Explain that the
text-character percentage checks replacement and control characters; it is not
an OCR accuracy score. Form tests use synthetic clients and do not qualify the
complete installed host, packaged product or generation-model accuracy.

Scanned-PDF recognition accepts at most 16 pages per PDF. Split a longer PDF
into smaller source files before using recognition. A version replay must retain
the exact structure-aware/layout/Markdown settings and a compatible training goal;
an explicit saved plan cannot bypass those checks.

## Scanned-PDF source selection

The Add data file chooser includes PDF sources alongside the existing structured
formats. If the browser supplies no MIME type, a PDF extension supplies the
existing `application/pdf` metadata. This does not authorize a source or validate
its contents; the existing task, upload policy, source digest and actual reader
checks remain authoritative. PDF bytes use the same bounded slice, checksum,
workspace and acknowledged-finalization path. A regression covers a PDF with no
browser MIME without whole-file allocation. The controlled OCR journeys also
check the chooser before importing a real synthetic scanned PDF.

Preparation method captions and the recognition-language caption have stable,
short accessible names. Associate changing instructions as descriptions rather
than including them in the control name. Use component-generated IDs so multiple
forms do not share label or help targets. Real OCR journeys use the exact captions.

Desktop and Thin Artifact Browser now offer Use this setup again for an exact saved
version. The page owns one request; Preparation waits for its current source
list and applies only complete validated settings. Success is announced from
the surviving page after the resulting form commit. Input, navigation, workspace
changes, source failure or replacement requests retire older delivery. The action
never runs preparation or publishes a dataset. Thin checks the complete actual
command before changing any fields. A setting outside its smaller form's support
denies the whole restore, preserving the current form instead of approximating it.

Saved-source matching uses `projectDatasetVersionReplaySources` from the shared
dataset-version module. Keep all observed matching rows, including conflicting
or incompatible duplicates. A partial browse page cannot prove completeness.
Both apps capture saved meaning before I/O, then resolve at most 100 exact source
keys through the existing workspace-authorized metadata read, sequentially within
a 15-second caller deadline. Derive source identity from each exact returned key;
do not invent an ID for a missing legacy source. Reject observed conflicts, run
the complete replay/request roundtrip, and only then merge validated options with
the form. The async consumer acknowledges the resulting current form commit.
The ordinary 250 browse and 256 matching-row bounds remain unchanged. This grants
no byte integrity, transport cancellation, provider, scale-runtime or parent pass.
`readDatasetVersionReplaySources` supplies the shared bounded metadata lookup;
each host supplies its existing workspace-authorized detail operation. Retain all
observed rows before capability filtering, so incompatible duplicates cannot be hidden.

## Acquisition session ownership

Add data keeps one synchronous start or retry owner before React renders the busy
state. Changing workspace or either client replaces the form session. Late task
responses cannot change the new form, publish notifications, call completion or
send another chunk or poll. Leaving a page does not claim that the host task has
been cancelled; accepted work remains host-owned and observable.

Cancel remains pending until a matching terminal task response confirms its
outcome. A failed request or a still-running response keeps new starts disabled
and offers **Check task status**. A cancel requested during creation waits for the
task identity before sending the request. Duplicate cancel/status requests are
refused. A later old run response cannot replace a confirmed terminal outcome.
Matching workspace/task identities are checked before progress or notifications.
File transfer still slices at the existing 1 MiB bound and uses authoritative
chunk offsets, digests and finalization; whole-file reads are unnecessary.
If the current host response confirms that a file task has ended, the form stops
reading file slices and sending transfer or finalization requests. The host
still owns checkpoint cleanup.

The focused interaction tests drive this real shared renderer with bounded client
and file fixtures. They cover both host consumers' shared behavior, not actual
packaged-app, browser transport, provider or native qualification. The comprehensive
UI coverage ledger is `docs/operations/comprehensive-ui-automation-coverage.json`.

Session retirement runs in the layout cleanup of the committed tree, before
passive effects. This closes the commit-to-passive interval for late completion
and notification effects without changing accepted host task ownership.

## Provider browse and selection intent

Hugging Face namespace and file browsing share one synchronous request owner.
Repeated clicks before the busy render issue one browse; retired sessions do not
apply late replies. Changing the namespace clears its datasets and files. Changing
the dataset selection clears loaded files and their selection. A new file browse
also invalidates old selection before awaiting the provider. Add data refuses a
stale provider selection synchronously, including before the next render.

Current provider ingestion verifies and registers exact imported-source references.
It preserves provider, repository, path and immutable revision in scoped bindings
and source snapshots; it does not download provider bytes. A retry skips completed
files and retries only unfinished items. Localization remains a separate existing
application action. UI selection never grants provider or workspace authority.
After a provider import finishes, Add Data shows the reported license for each
saved file. The task and source snapshot retain the same exact-revision codes.
Add Data shows an unknown license if the provider supplied no usable declaration.

Composed desktop and browser scenarios use actual clients, preload/registered IPC
or owned local HTTP, application browse/registration/task code, new JSON catalog
and binding files, and an in-memory task repository. Provider metadata/existence,
sender/access and unavailable credential operations are finite offline fixtures.
No real credential, provider network/publication/download, Parquet-byte parsing,
physical host, database restart, native recovery or model qualification follows.

## Dataset configuration variation coverage

The focused Dataset UI matrix mounts both current app components and checks all
65 registry-supported training-goal/source-format pairs in each. It also checks
merging, all eight method choices across their applicable workflows, task fields,
incompatible source refusal, corrected split settings and omission of inactive
model or division settings. Open the actual panels before using their controls.
Desktop exposes Parquet, JSONL, JSON and CSV; the browser currently exposes
Parquet and JSONL. Changing the browser training goal intentionally clears source
selection and requires a new selection. Do not invent missing host controls.

These are configuration checks with finite metadata/settings/inventory/client
fixtures. A fixed refusal captures the command without accepting a task. They do
not decode input, generate or save data, run model accuracy or OCR, use provider
credentials, or qualify installed apps, native ownership or final combined tests.
See `dev-tools/scripts/qualification/tests/dataset-capability-variants.ui.test.tsx`
and the comprehensive UI coverage ledger. Existing accepted model accuracy remains
with its owning roadmap and must not be rerun for these interface checks.

### Composed preparation approval checks

The Dataset qualification file mounts both existing preparation forms and uses
actual clients, registered IPC or local HTTP, application review/materialization,
SQLite version documents and filesystem bytes. The finite fixture supplies CSV
classification input and declared worker JSONL outputs. It does not execute a
worker, model, OCR engine or provider. Tests inspect ready and set-aside rows,
explicit Save/Discard, exact saved split bytes and version digests/lineage.
Same-process database reopen is not an installed-host restart. Row editing,
successor versions, compare, reproduction and publication remain separate.
