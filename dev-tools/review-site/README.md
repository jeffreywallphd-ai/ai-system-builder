> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

# Dynamic Development Review

Automatic data refresh runs once every 60 seconds. The Refresh button remains
available for an immediate update. Background Git validation uses hidden Windows
startup settings, including the inherited launcher hint; it must not open terminal
windows. This changes presentation timing only, never approval or qualification.

Roadmaps includes small **Implementation time** and input/output token summaries
at roadmap, increment and story levels. Implementation contains only attributed
work before review; fixes remain separate in the details. Measured, estimated and
unknown values remain distinct. Parallel agents contribute summed agent effort,
not calendar elapsed time. Work delivery duration stays separate and is not
allocated to individual tasks. Unknown historical usage is never guessed.

The optional v3 reader joins exact canonical ancestry and folds each known leaf
once into its parents. Direct increment/roadmap observations are included subsets,
not extra values to add again. Repository-unassigned usage appears once globally;
other pages or historical scopes are not silently reassigned. Details retain
seven daily/eight weekly/eight quarterly rows and separate review fixes.
They use existing requests, polling, themes and read-only controls.

Missing or malformed optional reports show unavailable while canonical task joins
remain strict. Optional construction uses the existing 2 MiB response bound; an
oversized report is omitted before any execution trimming or canonical page
failure. A fixed notice explains omission when it fits. At the exact canonical
byte boundary, optional diagnostics are also omitted so saved rows remain intact;
absent reports still render unavailable. The v2 wire gains no scope fields.
Restart all compatible readers before an explicit shared-store v3 activation.
There is no supported live Codex active-span adapter; estimates remain estimates.
When capture has an explicit same-repository usage-only destination, reporting
reads that canonical numeric store even if the server runs in an author worktree.
The canonical roadmap and Work remain in the server's owning checkout. Reads
validate the existing config and common Git identity, never sessions or capture.
Missing/foreign/unavailable destinations show unavailable without stale fallback.

Roadmaps shows fixed **Stories** with expandable **Tasks** after explicit
ownership adoption. Counts describe implementation, while parent criteria keep
their separate qualification. Empty stories are not complete. Legacy unassigned
tasks retain compatible data. Exact task references survive paging and compact
joins; corrupt ownership/counts reject a refresh. Story panel choices survive
ordinary polling and navigation. Execution Work stays distinct from planned tasks.
The fixed `docs/operations/roadmap-user-task-descriptions.json` companion supplies
source-bound plain descriptions with the existing1MiB/1000-row and text bounds.
Missing/stale/unsafe descriptions show agent maintenance guidance. Old task
completion remains explicitly legacy; task Work links show recorded local review,
never current whole-increment qualification. No browser action adopts a roadmap.

The phase table gives **Implementation** only attributed pre-review counts.
Review fixes, other later work, mixed, unknown and legacy unknown stay separate.
The local phase filter covers daily/weekly/quarterly and bounded agent rows
without another fetch or timer. Numeric measurement and declared attribution
are independent. Old readouts remain legacy unknown; malformed phase data does
not break Work/navigation. Restart the v2 reader before any writer migrates the
authoritative v1 store.

The **Token usage** sidebar page is a dedicated read-only dashboard for reported
input/output, cached/reasoning subsets, day/week/quarter trends, coarse purposes
and observed agent relationships. Measurements, estimates and unavailable fields
stay separate. Parent links describe reported relationships, not inferred job
roles or complete child coverage. Empty/disabled/corrupt telemetry still produces
a useful dashboard with counter-supply guidance; no data is filled in.
It reuses the existing bounded Work-items first-page request and global numeric
summary, leaving the four paging contracts unchanged. It adds no endpoint,
provider feed, storage mutation or polling interval. Existing dark/light controls
and accessible keyboard-scrollable tables apply to the new page.

Capture initialization is outside the browser: `usage session-start` validates
the selected local response source or configured numeric host bridge once and distinguishes missing, baseline,
stale and recent counted events. The dashboard only displays stored observations;
adapter readiness alone never proves live capture. The current desktop tools do
not expose a public counter bridge; exact authorized local numeric records provide
partial observed capture. An explicit usage-only destination can feed this
primary dashboard from a linked worktree without changing Work ownership.
See the numeric setup guide below.

Work items includes an optional **Contributor token usage** disclosure. It shows
repository-local measured/estimated own subtotals, partial coverage, coarse
purpose and bounded daily/weekly/quarterly trends. Agent aliases distinguish own
usage from parent relationships; inclusive/unknown counters never join the own
subtotal. Invalid or missing telemetry leaves review usable. See the
[opt-in import and retention guide](../../docs/diagnostics/token-usage-tracking.md).

The browser requests server pages from `/api/review?view=roadmaps&page=1`.
Roadmaps use three records per page; Work items, Evaluations and Feedback use
25. Previous/Next controls show the current page, page count and exact matching
record count. Search filters the current page. Open roadmaps precede completed
roadmaps across page boundaries; each section retains newest-first creation
order. Page navigation preserves manual increment choices for this visit.
Linked navigation uses exact optional `roadmap` and `increment` selectors, with
a Show all action to leave that filter. A missing selection is an explicit empty
page. If records shrink, a request past the end returns the new last page.
Supporting-work links use a separate exact `work` selector, so an older execution
can be opened directly from any page. It cannot be combined with parent selectors.
Paged execution, evaluation and feedback views select from every saved record
in the bounded source store; their legacy 1,000/200 display caps do not apply.
Every page also carries a digest of global public disclosure identities/counts.
An observed identity change clears remembered panel choices, including when a
duplicate appears and disappears while viewing another page. Ordinary page or
status changes preserve those choices.

Each page is sliced from one complete bounded-source projection before final
2 MiB byte admission. Selected roadmap records retain all criteria, support,
chunks and merged history. Work-item pages carry only the exact selected chunks
under `work_item_roadmaps`, with their complete owning criteria and support.
Compact references must reconstruct exactly those chunks in the same reply.
Malformed, duplicate or foreign joins reject the refresh. An oversized page
fails closed; no page row is removed to make its advertised counts fit.
`pagination` binds the view, selectors, page, fixed size and matching counts;
`totals` reports all four unfiltered collection counts. Execution inventory in
paged responses describes the source collection, not the current page size.

The query grammar permits only the four fixed views, a canonical positive page
integer up to 1,000,000 and optional bounded exact roadmap/increment identifiers.
Increment requires Work items and a roadmap. Unknown, duplicate, escaped,
malformed, excessive or incompatible arguments are refused before projection.
The optional `work` identifier is bounded to 80 characters and Work items only.
Other routes still reject query strings. Host, Origin, fetch-site, read-only,
response-byte and inert-rendering controls remain unchanged. The no-query legacy
contract remains available with its original whole-response admission behavior.
For bounded technical data, use `review-data --compact --view roadmaps --page 1`.
`status` reads the bounded-source snapshot directly, so HTTP collection growth
cannot conceal operator recovery or work status.

The production server shows reviewed user descriptions from
`docs/operations/roadmap-user-descriptions.json`. Purpose, requirement bullets,
agent action and completion proof replace technical criterion prose. The same
format covers merged history, roadmap/increment headings and local support limits.
The technical CLI and canonical roadmap JSON keep the original definitions.
Description hashes, qualification types and heading hashes must match current
sources. Missing, stale, duplicate, foreign or unsafe copy shows an agent-owned
description update, without exposing the technical fallback or changing results.
The browser does not show a technical criterion accordion. Narrative evidence
stays internal; the browser preserves its recorded/not-recorded fact and result.
Other proposal/chunk execution detail retains its existing structured ownership.
Text limits count Unicode code points in admission and rendering; invalid Unicode
is refused. File and HTTP limits continue to count encoded bytes.

The final response uses compact JSON and the existing 2 MiB limit. For the legacy
unpaged representation, the server
checks the exact bytes it sends, after user descriptions are added. If more space
is needed, only older execution-history rows can leave this response. The page
retains every roadmap, merged history, planned work chunk, criterion and support
entry. Its inventory and single display-limit notice give the exact shown and
saved record counts. The final content digest covers those display facts.
If canonical details alone cannot fit, the server returns its fixed unavailable
response. It does not present a partial roadmap as a complete one.

The browser sends the exact `X-Review-Work-Items: roadmap-chunk-refs-v1`
header on that same fixed route. This optional representation keeps complete
chunks once under their roadmap and sends exact same-snapshot references in the
Work items list. The browser reconstructs every original work field before it
adopts a refresh. Missing, duplicate, ambiguous, foreign or altered references
reject the whole refresh; they cannot select a URL or file. Ordering, dates,
criteria, outcomes and delivery facts stay intact. The content digest covers the
actual wire representation. The 2 MiB ceiling and explicit execution-history
inventory still apply. No-header clients keep the legacy full representation.
Use `review-data --compact` for the same bounded technical representation;
`status` expands its work rows for existing operator consumers.

Control-plane tests also admit the current versioned descriptions and support map
with an empty local receipt store. This catches stale or malformed display data
without requiring ignored historical receipts on another checkout. Missing
receipts remain unavailable and cannot qualify a parent roadmap.

Start through the unified contributor entry point:

```text
python dev-tools/helpers/development_control_plane.py review-site start
```

Share the returned verified loopback URL with the user. The buildless UI polls
the selected `/api/review` page every five seconds. `development-review-v1` derives only from
versioned roadmap JSON and local controller JSON. No Markdown parsing, build,
external fonts, analytics, credentials or hosting service is required.

The first visit uses dark mode, including before JavaScript loads. The header's
Light mode / Dark mode button changes only the local display and remembers an
explicit `dark` or `light` preference under `aisb-review-theme-v1`. Invalid or
unavailable browser storage falls back safely; storage failures do not block
review refresh or navigation. Both palettes use explicit colors with tested text,
badge, error, focus and input-boundary contrast, without inverting content.

Work items include the planned chunks projected from roadmap JSON and separate
execution records. Each increment shows its ordered chunks, recorded completion,
criterion links and verification notes. Use "View these work items" to filter
the Work items tab, or "View parent increment" to navigate back. Criterion
qualification and chunk completion are tracked independently; legacy chunk
declarations do not acquire execution receipts.

Delivery times use minutes and seconds, adding hours for long durations and
retaining tenths of a second. Each exact increment shows the sum of its measured
completed execution durations, plus measured, pending and unavailable counts.
Totals use all saved execution records before the display limit; pending or
invalid durations never become zero measurements. Summed durations can overlap.
Chunk delivery time says **Not recorded** because execution records do not identify
individual chunks. Timing changes no completion or qualification result.

Increments start collapsed. Only an increment with a current, unexpired roadmap
work claim opens automatically. A saved current-increment pointer or an In progress
label is not enough. Automatic opening ends when that claim ends or expires.
Your explicit open and close choices survive polling, filtering and tab changes
for this browser page and repository. A linked parent-increment action is an
explicit open choice. A page reload starts fresh. Merged history never infers
active work; its panels retain your manual choices during the same page visit.
These display choices change no roadmap, acceptance result or execution authority.
Only unique public record identities retain choices across refreshes. Ambiguous
rows start collapsed and can be toggled in the current view, but they do not
share remembered choices or receive automatic opening or linked focus.

When contributor assertion definitions change, refresh their exact source-facts
row in `docs/operations/comprehensive-ui-automation-current-census.json`. Keep the
real committed pin at its recorded Git baseline and an explicit pending drift
until the reviewed source is committed. Then bind the actual new commit in a
separate metadata checkpoint. A definition inventory never supplies a host test
or parent qualification pass.
Historical tests use their original committed maps. New reference assertions
have a separate exact source/facts binding; they cannot inherit an older pass.

Criteria show parent qualification separately from reviewed local supporting
work. The fixed JSON map in `docs/operations/roadmap-supporting-work.json` links
actual completed receipt/review lineages without granting current qualification
or completing planned chunks. Long qualification badges wrap inside their own
column in narrow review panels. Agent-only labels distinguish automated technical
checks from archived offline human acceptance; genuine technical gaps stay pending.

Open Roadmaps appears first, followed by Completed Roadmaps. Only the roadmap's
top-level `completed` status selects the completed section; legacy `complete` and
`final-approved` records remain readable and display as `completed`. Current final
approval preserves `completed` and its separate immutable approval fact. Completed
increments never promote an open parent. Each section keeps
the API's newest-first original creation order, unaffected by later updates or
completion dates. Work items also appear newest first by creation time. Chunks
use their plan's recorded time, falling back to
increment start or roadmap creation for legacy data. Equal-time chunks retain
their increment/plan order; missing or invalid creation dates sort last.

The security plans share one execution backlog in `security-findings-refresh`.
The obsolete unapproved Run & Test proposal is separately retained beneath its
completed Publish lifecycle successor through a fixed validated retirement
manifest. It supplies no current pass and cannot hide started work. Mixed legacy
human acceptance appears offline while technical criteria remain pending.
Expand its **Merged history** to inspect the original remediation increments,
recorded criteria/chunks and exact primary/companion acceptance owners. The fixed
versioned consolidation JSON must cover every unfinished legacy criterion and
every current criterion, preserve both finding inventories, bind the frozen
legacy state and current acceptance definitions, validate current approval using
the canonical roadmap engine, reject successor cycles/chains through folded
history, and retain final qualification.
Only then is the legacy card/chunk backlog folded into history. Missing, malformed
or stale data leaves both original records visible with a diagnostic. Folding
does not change either roadmap's status, approval, evidence or completion.

`/api/status` identifies the repository and local server instance. GET/HEAD
routes are fixed; the server checks Host/Origin, has no CORS or mutation API,
and never serves repository files. Local output omits private authority notes,
raw logs and paths. Read `docs/architecture/ai-development-control-plane.md`
and the contributor threat model before changing exposure or data fields.

Focused tests live in `dev-tools/helpers/tests/test_control_plane_site.py`;
browser behavior is covered by the complete contributor Node DOM/controller file.
The policy-bound `review-site` source-owned profile selects that exact file for
UI assets and its test changes; no desktop, model or native qualification is
inferred. Uncovered sources and explicitly required generic focused checks retain
their existing gates. Use `review-site
status` for readiness and `review-site stop` for explicit, identity-checked
shutdown. A localhost isolation policy may require the host's normal approval
mechanism; keep the binding on numeric loopback.

## Readable complete proposals

Affected criteria have an always-visible **Blockers** subsection naming the actual
obstacle, the operation it prevents and the needed action. The fixed
`docs/operations/roadmap-blocker-presentation.json` map binds exact criterion
identity/current description and a fresh still-open canonical blocker digest.
Summary and action come from current roadmap JSON; the reviewed association adds
only a bounded operation explanation. Missing/stale/resolved/foreign mappings
diagnose and retain the parent **Why blocked** disclosure. Ordinary pending
verification is independent from obstacle presence and never becomes a pass.

Each increment shows bounded JSON dependencies, work packages, deliverables, verification,
rollback and exclusions in **Increment proposal details**. Planned packages are
separate from recorded implementation chunks. An unapproved proposal explains
that chunk planning follows approval; an approved pending increment explains
that its chunk plan is created when the increment starts. Neither invents work
or changes qualification.

Acceptance uses explicit nested requirement arrays from
`docs/operations/roadmap-criterion-presentation.json`. Shared conditions and
predicates remain with their requirements; alternatives stay together. Every
bullet shares its criterion's single result. **Original criterion wording**
retains the complete canonical text. The fixed presentation file is bounded,
identity/source-description SHA-256 bound and must reconstruct the exact ordered
canonical wording after whitespace normalization. Stale, malformed or altered
entries fall back to the complete sanitized original as one bullet. No runtime
punctuation heuristic or Markdown parser is used.

Roadmap display labels show Pending for canonical ready, In progress for
executing and Awaiting approval for roadmap-review. Explicit human-action requests
remain Blocked. A legacy record without a named human action displays
Status review needed; its execution guard remains unchanged until classification. The accessible
status key above Open Roadmaps explains these labels and pending
qualification without changing criteria or granting authority. Labels never change
canonical workflow state, ordering, approval or start authority.

The status key also explains Technical check pending, missing evidence,
passed/failed checks, scoped reviewed support and intermediate skill
states. Pending verification is distinct from a recorded blocker.
Execution records are sorted by original creation before the finite
1,000-record display limit and a byte admission limit below the unchanged
2 MiB response bound. The API exposes total/shown/truncated facts
and a diagnostic if either limit is exceeded; current work beyond the old
200-record cap remains visible without exposing private record fields.
Linked work resolves full requirements, evidence and blockers from its exact
roadmap/increment/criterion identity in the same response, avoiding duplicate
criterion payloads. Older rich work records remain a display fallback.

## Plain-language blocker explanations

An existing issue reference can carry reviewed `plain_language` copy. Legacy
three-field copy remains readable: `needed` (400 characters), `prevents` (800)
and `action` (800). New complete explanations also require `responsible_role`
(160), `user_action` (800) and `done_when` (800). The exact current criterion and
unresolved issue digests govern every explanation. Shared copies must agree.
Invalid, conflicting or stale copy produces a diagnostic; the page requests clear
instructions instead of displaying technical source text or inventing an action.
All text stays sanitized and inert. Presentation grants no authority or test pass.

Parent and affected-criterion views show the responsible role, the user's action,
the remaining work and its completion check. Technical summary/action text stays
in versioned JSON for agents. No technical-details accordion appears in these
issue cards. Distinguish supplied access from successful tests. Do not request
credentials again after the user supplied them.

## Responsibility and pending work

Use **Blocked** only when a person must take a specific action. Coding-agent
implementation, debugging and available automated checks are pending work. They
do not become human requests because the code or evidence is unfinished.

Canonical open issue records carry `actionOwner`, `responsibleRole`,
`requiredAction`, `actionLocation` and `completionCondition`. The governed
`blocker-reclassified` event archives the prior record without resolving its
technical requirement. Unknown legacy responsibility needs review; it cannot be
silently assigned or accepted. Only explicit human issues contribute to the
human-action count. Agent-owned issues appear in **Pending work** at roadmap and
criterion level. Their technical tests still prevent completion until satisfied.

The source-bound blocker presentation supports a complete plain explanation:
`needed`, `prevents`, `responsible_role`, `user_action`, `action` and `done_when`.
Review this explanation for the same scope as its exact canonical issue digest.
The page shows the user explanation. Technical source text stays in versioned JSON
for agents; there is no technical-details accordion for these issue cards.
Missing or stale explanations show an instruction-review message, rather than
unsupported technical instructions or an invented request for access.

Each card answers: Who will act? What must the user do? What work remains? What
result will close it? Use short active sentences and separate actions. Apply the
applicable [ASD-STE100 Issue 9](https://www.asd-ste100.org/assets/files/ASD-STE100_ISSUE9.pdf) writing principles; this is not a claim of formal
ASD-STE100 certification. Retain security controls, accurate limits and completed
model results when simplifying the wording.

Execution summaries expose only the success and problem fields used by the browser.
Other work context remains in the canonical controller records and technical CLI.
This reduces response size without increasing the existing byte or record limits.
A display-limit notice says how many recent execution records are shown and confirms
that older records remain saved. Description maintenance and genuine record failures
are explained separately, including when both occur. No user action is requested
for these agent-owned display issues.


## Focused real-browser review

Start the review server with the documented contributor command above. Then run
only the read-only review cases with the existing installed Chrome:

```text
node node_modules/@playwright/test/cli.js test --config dev-tools/config/playwright.review-site.config.ts
```

This fixed configuration selects three named cases in the existing thin Chrome
project and disables the application setup. It does not open the app, load models
or contact providers. One browser worker uses fresh contexts with recordings off.
The live case checks this repository's loopback server and shipped assets, original
roadmap order, criterion bullets, local-support limits and linked work navigation.
Separate current-copy fixtures check refresh failure/recovery and storage refusal.
Theme persistence and narrow keyboard use are checked in the isolated browser.

The helper bounds response bytes, time and request routes. Reports contain fixed
phase labels rather than page text, private errors or credentials. Failed setup,
assertions, cleanup or report publication cannot count as a pass. The ordinary
operational profile runs only oracle and routing tests; browser execution remains
an explicit feature command. It does not qualify app hosts, models, native controls
or final combined roadmap testing.

The live browser reads use a bounded read-only proxy to the verified loopback
server. Every live reply retains the server's security headers and checks its
bytes, current repository identity or exact shipped asset. This is distinct from
the controlled refresh/error copy. The canonical journey pins the existing
Comprehensive UI operational increment and compares every requirement bullet in
order, including nested bullets. Initial port failures, owned-read retirement and
report publication retain fixed primary/cleanup facts without private errors.

These three cases require the current reference representation. Their fixed
proxy adds its literal header only on `/api/review` and refuses a missing or
altered browser header. The preflight also checks the reply's format marker.
The separate [browser observation](../../docs/operations/review-site-browser-qualification.json)
records only bounded source, phase and cleanup facts. Source checks and collection
alone do not pass a browser case or the parent roadmap.
