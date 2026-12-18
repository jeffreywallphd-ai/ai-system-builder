> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

## Existing headless image inputs

The server image journey uses the existing Server model inventory list and
Model details dialog. It checks the exact record ID and file format, then keeps
the original broker metadata/size check. The mounted and real loopback-HTTP Model
regressions cover local-provider records, workspace isolation and private-path
redaction without opening files, downloading or loading a model. Desktop-only
Manage Models tabs and card selectors are not used for the server app.

### Real Desktop image workflow

Qualification source snapshots keep the original fixed Git inventory command
hidden on Windows. Its source roots, arguments, working directory, byte limit
and native failure behavior remain unchanged. This prevents a background source
check from requesting a console window while an app test runs.

The fixed `headless-image-host-profile.ts --run-desktop` developer check builds
the current package and runs one image journey through production stdio MCP and
the paired app. It requires the authorized existing checkpoint/managed engine
and the existing Desktop test-window focus preference. It calls no installer,
download, paid provider or model-quality scorer. Run one host at a time:

```text
node --import tsx dev-tools/scripts/qualification/visual-composer/headless-image-host-profile.ts --run-desktop
```

The ordinary Desktop profile seeds its local identity without loading the
bulk reference fixture. The reference fixture still loads when selected by
its existing test setting. The server image test reuses Settings when it is
already open and records the last approval step if the browser check fails.
The synthetic server assistant check allows 450 seconds for its seven turns,
approvals, and cleanup, with the existing 55-second observation limit per turn.

The case uses one 256 by 256 image with two sampling steps, whole-plan generation
approval, and a separate each-change import approval. It checks original task
lineage/progress, out-of-bounds refusal, current PNG facts, exact import replay,
withdrawn access and the saved image after reload. The actual app decodes/hashes
its artifact preview; a controlled output cannot qualify real generation.
Withdrawing a plan stops new changes. The accepted task still has current read
permission. Removing the client stops its status and image-output reads.

The image profile has its own exclusive allocation/cleanup closure. Existing
Model profiles and all four original pairing modes retain their behavior.
Images require an explicit image switch on a plan-review client. The original
ComfyUI child is observed without replacing arguments, results or services.
Cleanup joins original app shutdown and native handle observations for app and
image process before removing only the fresh profile. The sidecar can have a
finite termination code under original Windows Stop; this is physical exit,
not model success or a claim of graceful worker shutdown. The app must exit
successfully. Unknown outcomes preserve the profile and earlier evidence.

Borrowed installation/checkpoint files and published runtime caches remain under
their original owners. This helper cannot remove them. The existing ordinary
cleanup bounds remain 32 MiB per file, 128 MiB total, 4,096 entries and depth 24.
An unrelated controlled text sidecar cannot produce image evidence. Helper
windows stay hidden; the paired test app uses its existing focus consent.

Each fresh run preserves at most 64 small stage records and one bounded final
summary under `.local-codex/headless-image-qualification/host-runs/`. Final status
includes cleanup and the actual failure stage. It contains only source/opaque
image facts, finite codes and boolean checks. Definition/unit/type/collection
passes remain partial support; actual Desktop execution needs its explicit
`desktop-headless-image-actual` check, and supplies no parent roadmap pass.

`scripts/qualification/visual-composer/headless-image-inputs.ts` verifies the
already authorized, pinned SD1.5 checkpoint and existing managed ComfyUI. It
never downloads, installs, repairs, launches Python, loads weights, or creates
image tasks, results or approvals. It borrows the original files without copying
them. The small input registry is separate from ordinary app data.

Prepare a reviewed, ignored declaration at
`.local-codex/headless-image-qualification/inputs.json` with schema version
`headless-image-input-declaration-v1`, a fresh `runId`, the original
`acquisitionRun`, repo-relative `comfyRelative`, exact `comfyCommitSha`, and the
current candidate's `sourceRevision`. The compiled profile pins the model
repository, revision, filename, byte count and hash; JSON cannot replace it.
Run through the repository Node runtime:

```text
node --import tsx dev-tools/scripts/qualification/visual-composer/headless-image-inputs.ts --prepare-inputs
node --import tsx dev-tools/scripts/qualification/visual-composer/headless-image-inputs.ts --verify-existing-inputs
```

Preparation requires a new directory and creates only identity, workspace and
saved Model inputs for both hosts, including the inspected byte count.
Verification checks the existing binding and Model revisions; it never reseeds
or adopts partial data. Both modes use the original SQLite, authorization,
installer-status and safe checkpoint inspector. Metadata is bounded; links,
aliases, wrong hashes, changed source records and missing managed Python deny.
The Git probe reads only HEAD, with no diff/filter, fetch or checkout.
After the installer/Git waits, repeat original checkpoint/Model authorization
inspection and compare the same record set, binding bytes and file identities.
Metadata-only checks cannot substitute for that final inspection.

Keep the acquisition record and borrowed installation unchanged. Output reports
current local hash/header and recorded-source observations, without paths or raw
errors. The license is a reported label, not a rights assessment. HEAD equality
does not verify checkout contents, supplier integrity, dependencies or native
custody. Actual Desktop/Managed execution, cleanup and roadmap qualification
remain separate. Missing inputs make the real verification check fail; synthetic
fixture passes cannot substitute for them.

The focused helper selects exact whole files when every affected path is a
current source-owned, recognized non-AI executable test. Mixed source, helper,
configuration, documentation or unknown inputs retain owner expansion. Runner,
failure, AI-exclusion and resource limits stay in place, as do registered feature
checks and final roadmap suites. See
`docs/diagnostics/contributor-helper-loops.md` for collection rules.

The fixed `collector-support` controller profile verifies this collector and its
complete packing, runner, Work, receipt, review and regression consumers. It is a
feature checkpoint, not full controller or roadmap qualification. Its exact scope
requires an explicit feature opt-in and fresh regular support files; partial,
mixed, unknown or explicit generic work keeps the original full gate.

The existing `host-setup-policy` profile owns the qualification reporter and its
whole unit file alongside the original lifecycle and Settings tests. It also
names the exact assistant service README used by startup documentation changes.
The collector profile accepts an exact six-file metadata checkpoint only with
both named checks, fresh regular supports, the intended profile extension and
unchanged legacy catalog code. All other profiles, original tests, runner limits,
explicit full/generic requests and unknown-scope fallback remain intact.

The fixed `assistant-read-drain-*` cohort checks first-call original Desktop
shutdown with a real held authorization, whole shared document/service behavior,
bounded timeout and late IO, callback reentry, post-close denial and independently
pending physical cleanup. It retains original owned-shutdown failures and strict
affected types. Only the complete current guarded scope narrows controller routing;
unknown or partial work keeps normal selection. No UI, model, provider request or
parent qualification is supplied by these component tests.

The fixed `desktop-shutdown-diagnostics-*` component cohort checks original Root
failure propagation, fixed stage logging, log-sink failure isolation and main
resource ordering. It uses the existing focused Root Vitest and main Node files,
strict affected types and controller/documentation/architecture gates. Exact
whole-source guards and regular support are required; partial or unknown scope
keeps conservative routing. It runs no installed app, model or provider and
supplies no Task35 or native cleanup qualification.

Assistant recovery keeps the whole original drawer Node/UI/type/thin-client
checks. Its fixed seven-file scope and four-file correction each validate all
14 whole-source guards and all original regular support, including adopted UI
files. Unknown, partial, duplicate or explicit generic requests retain normal
selection. Updating an exact tested baseline changes no command or time limit.

The fixed Desktop assistant journey uses one fresh packaged app and an owned,
bounded local HTTP provider fixture. The fixture emits declared tool requests
and reads actual original Root outputs. It executes no app action and contacts
no real provider. The normal protected Settings, sharing and plan decisions,
finite broker, resource limits and native cleanup remain authoritative. Logs
contain bounded stage/failure facts. Per-run failure observations survive later
Playwright output cleanup; a pre-cleanup record is explicitly not qualified.
Only actual original process exit and fresh-profile removal can complete cleanup.
Preserve older profiles whose cleanup remains unqualified.

The current source guard adopts the separately tested and committed original
request-drain fix and its whole document regression. It retains every earlier
guard, original check program and limit. The installed journey must still prove
its own original app/native/profile cleanup; component evidence grants no pass.
The exact four-file baseline adoption keeps those same eight checks. Inspect the
owning Work's actual check plan; its declared write scope alone does not describe
the changed paths used for correction routing.

The journey starts each bounded phase through the actual Stop and Start a new
chat controls. Chat-wide provider/output/tool limits stay unchanged. Confirm the
original background task's settlement before retiring its chat. Per-message
sharing uses a new chat source rather than reusing an earlier whole-plan grant.

Run the registered `desktop-assistant-journey-*` feature checks with the existing
authorized Desktop decision-focus preference. Run from npm, or supply the
installed absolute `npm_execpath` for the existing package preflight. A missing
path fails before packaging and produces fixed startup guidance in qualification
evidence, without copying the raw error. Use the existing installed launcher;
this does not require a dependency or Node version change. These
checks retain whole original chat/admission and System-task custody regressions,
strict changed-dependency types and one exact UI case, with one worker and no
automatic retries. Real provider accounts and final roadmap qualification stay
separate; synthetic protocol results are not model-quality evidence.

The Desktop journey also retains the original plan and System-control IO
regressions. Its current source guards cover those separately committed fixes
and all adopted test sources. The full ten-file scope or exact seven-file
catalog/routing/documentation/journey correction must pass the same whole-file owner tests,
strict types and real packaged case. Keep the original command flags and caps.
The journey checkpoint names each cleanup stage before it awaits the original
owner. A complete feature log is not shutdown or profile-removal proof.
The one original cleanup call has a 45-second diagnostic wait, above its native
observer's existing 35-second bound. An expired wait records failure and leaves
profile custody with the original cleanup, which can still finish later. The
deadline cannot stop a process, assert closure or authorize deletion or a retry.

Each original native output stream has its own bounded shutdown-log reader.
It accepts chunks of at most 16 KiB at this boundary and lines of at most 4,096
characters. Oversized or malformed lines are discarded through the next real
line boundary. It retains only the 13 fixed Root/main stage labels, with no raw
process text. Returned-background labels are distinct from cleanup proof.

The single Desktop assistant UI case has a 450-second overall test deadline.
This reserves room for observed feature work and the existing cleanup report.
The packaged command remains capped at 900 seconds; original owner tests keep
360 seconds. Product provider/tool/output limits, the 60-second provider turn,
35-second native observer and 45-second cleanup-report deadline are unchanged.
Extra reporting time supplies no execution permission or cleanup pass.

The Desktop assistant activation checks cover the normal startup selection,
original Root/IPC, protected synthetic Settings, shared admission and cleanup.
They run no provider or model and cannot complete the actual Desktop workflow.
The fixed complete source scope uses related feature tests and strict types;
missing support, unrelated changes and explicit generic checks keep normal routing.
The bounded-startup correction keeps whole structural and original training-owner
regressions. Only its exact declared adopted delta or full scope can narrow,
with all production guards and regular support present. Live permissions and
physical settlement remain fresh; the aggregate training retention limit stays
unchanged. Actual installed Desktop evidence remains separate.

## Bounded roadmap companion records

The roadmap engine, control-plane state reader and Node qualification reader
support the same `roadmap-record-parts-v1` index and digest-named JSON parts.
Use the canonical state readers; raw JSON parsing reads only the index. Install
all readers and restart the review server before publishing this format. Each
file remains within one MiB and the complete record/publication set within eight
MiB. Preserve every referenced part and interrupted-publication evidence. Missing,
changed or linked files refuse the read. See
[ADR-0050](../docs/adr/ADR-0050-bounded-roadmap-record-parts.md).

The exact storage cohort runs the complete portable roadmap engine tests,
Python adapter and packing-routing tests, Node storage/qualification reader tests,
and documentation/agent checks. It narrows only with its complete known scope,
regular support and pinned readers. Partial or unknown edits and explicit generic
requests retain conservative coverage. Storage evidence cannot qualify a product
feature or parent roadmap.

The exact `NORMAL_DOWNLOAD_INVOCATION_SCOPE` runs new queued/direct invocation
cases and existing ordinary/imperative/default application and Desktop download
fixtures. Strict changed/original/Desktop related types accompany runtime
coverage. Complete regular support is required; partial/mixed scope, missing
support and explicit broad requests retain ordinary checks. Inert transfer and
in-memory Model/policy fixtures grant no host/Root/global/native/restart or parent
qualification and perform no actual downloads or model-accuracy checks.

The complete `DESKTOP_VALIDATION_ADMISSION_SCOPE` runs the new original validation
admission/Desktop/Core/SQLite cases and existing training, validation and default
application regressions, with strict changed/related types. Every registered
support file must be regular. Incomplete/mixed scope, missing support and explicit
broad requests retain ordinary checks. Inert fixtures qualify local wiring only,
not production Root/global/all-producer/native/restart or the parent task.

The exact `NORMAL_VALIDATION_INVOCATION_SCOPE` runs original private invocation,
ordinary/default validation, actual Desktop composition and cached completion
group fixtures with strict changed/related types. Complete regular support is
required. Partial/mixed scope, missing support and explicit broad gates retain
ordinary checks. Inert native tasks and in-memory Model/store tests grant no
normal-host/Root/global/native/restart or parent qualification.

The exact `CONTEXT_OPERATION_RETENTION_SCOPE` selects original normal/admitted
Context-operation lifetime, ordinary adapter, native registry and owned cleanup
fixtures. Strict changed/related types and focused controller checks accompany
them. Every registered support file must be regular; incomplete/mixed scope,
missing support and explicit broad requests retain ordinary checks. These inert
tasks and fresh synthetic files grant no Root/global/native/restart or parent pass.

The exact `CONVERSATION_RETENTION_SCOPE` selects original conversation retention,
ordinary adapter behavior, native conversation-session and Foundation fixtures.
Strict changed/related types and focused controller checks accompany them. All
registered support must be regular; partial/mixed scope, missing support and
explicit broad gates retain ordinary checks. Tests use inert native capabilities;
this proof does not qualify Root/global/native/restart or the parent roadmap task.

The exact eight-path normal-training invocation delta runs actual normal/default,
Desktop, original training-book/broker/group and durable-owner regressions plus
strict changed/imported types. Complete original training support sources are
required. Partial, mixed, missing-file and broad requests retain normal controller
discovery. It runs no real model, download, accuracy or whole-system suite and
grants no host/global/native/restart or parent qualification.

The unchanged generic training test remains mandatory Node execution coverage.
Its independently reproduced baseline-only mock/import typing errors are not
included in this new feature type root set. Both changed TypeScript files and
their typed production/Desktop imports remain under strict checks. No compiler
flag or existing gate is relaxed, and the older fixture typing debt is not passed.

The exact nine-path assistant retirement delta reuses the full focused loop,
three provider, finite broker, admission/state/transaction regressions and strict
types. Original async scope/Promise/group dependencies are required for loop and
coordinator cohorts. Partial, mixed, missing-file and broad requests retain the
normal controller. No model, live provider, accuracy or whole-system run occurs.

The exact original durable-retirement delta reuses coordinator, local admission,
state-adapter, transaction-ownership and native SQLite checks plus strict types.
All thirteen changed paths and complete support sources are required. Partial,
mixed, missing-file and broad changes retain the normal controller. The older
coordinator's historical barrel guard stays unchanged; its recognized-shape tests
use isolated fixtures, and the current unmatched barrel still falls back.
No model, accuracy, whole-system or parent qualification is asserted.

The exact original-local retirement delta reuses admission lifecycle tests and
strict types. Its related checks include the durable coordinator and state
adapter. The complete required support set remains mandatory; partial, mixed,
missing-file and explicitly broad changes retain the normal controller. These
checks do not qualify durable retirement, native work, Root selection or a parent.

The exact original-model invocation cohort runs original Promise/registration
and scoped broker tests, actual Core/SQLite training-book/private-host flows,
related original training/control/Save and admission/assistant regressions,
focused strict types and both host builds. Its closed required-source guard
keeps partial, mixed, broad or missing-support changes on the normal controller.
It performs no model download, accuracy or full-system run and grants no Root,
global retirement/restart, native, Task5 or parent qualification.

Referenced control-plane archives and immutable receipts share a user-approved
128 MiB history allowance. Individual files and journals remain capped at 8 MiB;
at most 2,048 combined objects are admitted. The exact byte-only maintenance
profile runs lossless history above the former 64 MiB limit, combined
boundary/overflow, integrity, recovery, delivery and evidence-projection tests.
Unknown, partial, mixed or explicitly broad changes retain the normal controller.
This allowance changes no model, process, permission or roadmap qualification.

The exact original-training invocation cohort runs actual Core/SQLite task-book
fixtures and related training control/retention/Save, completion-group and
admission/assistant checks, focused strict types and both host builds. Partial,
mixed, broad or missing-support work retains the normal controller. These checks
use inert runtime ports and grant no native model, global admission or parent
qualification; no accuracy, download or full-system test runs.

The original model-settlement group cohort runs fixed cache-fact, original
training/retention, exclusive/durable admission and bounded assistant regressions,
plus focused strict types and the server build. Its exact source/support guards
preserve ordinary controller fallback for partial, mixed or explicit broad work.
It runs no model, download, accuracy or full-system test and grants no host-wide
admission or roadmap pass.
The older durable-admission profile also recognizes this exact type-only port
export and requires its source. Its original barrel baseline hash and unknown
change/broad-request fallback remain unchanged.

The exact Desktop ordinary-training cohort adds current-policy, original runtime
preparation, owned staging and shipped worker protocol checks to the existing
application/client/Foundation/routing regressions. It includes focused strict
types and host builds. Partial, mixed, explicitly broad or missing-support
requests retain the normal controller; the cohort grants no real model, global
admission or roadmap qualification and runs no accuracy tests.

## Managed assistant Settings checks

The `assistant-managed-settings-*` checks run the changed request guards,
organization service/preferences, actual synthetic Windows helper/Root Settings
API fixtures and original related Settings regressions. Separate fixed checks
cover shared/thin UI, strict changed types, the existing server TypeScript build
and both thin-client build stages. The complete source cohort requires exact
Root/support append reversals and all original dependencies. It runs related
controller, registry and focused-executor tests; explicit broad or mixed source
keeps ordinary conservative coverage. No model, paid/provider call or full
software suite is part of these feature checks.

## Organization assistant credential checks

`assistant-organization-credential-unit` runs actual synthetic Windows protection,
request-lineage and authorization checks plus original Desktop, IPC and server
credential compatibility tests. `assistant-organization-credential-types` strictly
compiles every changed TypeScript file and the direct typed host fixtures.
Older transpiler-driven host/IPC fixtures remain in the unit command; their
existing strict-test typing debt is separate from this component's source types.
These checks activate no server feature, start no model and call no provider.

## Desktop assistant settings checks

`assistant-desktop-settings-unit` runs fixed contract, settings, actual Windows
key-storage and original Desktop/IPC tests with synthetic inputs in fresh owned
directories. `assistant-desktop-settings-types` compiles the changed contracts,
adapter, original Root and shared/desktop controls strictly. The existing
`settings-ui` check supplies interaction coverage. These are feature checks;
they make no provider call, download no model and supply no parent roadmap or
actual provider qualification. Use the exact source-bound controller plan.

## Existing pretrained Model System qualification

The explicit `headless-desktop-pretrained-system-workflow-journey` check uses the
already approved, pinned Qwen0.5B input. Set
`VISUAL_COMPOSER_PRETRAINED_SYSTEM_MODEL_ACQUISITION` to its existing repository-relative
acquisition record and retain the separate Desktop focus preference. The entry
verifies original input hashes before packaging. It registers only input metadata
in the exact current run's new workspace; it never seeds a result or approval. Borrowed weights remain
outside test cleanup. The original offline Python worker, MCP approvals, published
System window and saved history supply the actual execution boundary. The merged
environment restores the original real worker's 60-second cold-start budget.
No download,
new training or answer scoring is included. Source preparation and unit checks do
not qualify this physical journey, the separate Context case or the parent task.

The worker's additional Model-profile path needs its own exact System opt-in and
all original offline/path guards. `headless-desktop-system-worker-unit` checks
that admission without starting a worker. Both native System entries remain
explicit-only; ordinary collection does not load a real model.

## Trusted build profile checks

The closed `headless-build-profile-*` cohort runs passive capture/mutation tests,
original lifecycle contract/application/both-host metadata regressions, strict
relevant types and the server build. Exact owned work plus its controller permits
focused controller tests. Unknown broader work, missing/nonregular support and
explicit generic requests keep original fallback. No build/model execution or
parent/global-controller qualification is implied.

## Approved typed Form checks

The maintained complete-system scenarios also require the original separate
Context result-creation/Save/query software test. Its fixed
`headless-system-design-context-unit` check uses controlled collaborators and
does not load a model, rerun accuracy or qualify built-system retrieval.
It is selected for the complete-design scenario source; ordinary Form edits do
not acquire unrelated RAG execution tests. Original per-check limits remain.
Complete-design scenarios also require `managed-saved-state-browser-ui`, which
exercises the original editor's unsaved-input and saved-revision refresh rules.

The closed `headless-form-design-*` cohort covers original contract/application
and native Form regressions, approved saves on both metadata hosts/stores,
approval UI, official SDK discovery, strict relevant types and server/thin-client
builds. The exact owned inventory plus its controller permits focused controller
tests. Missing/nonregular support, unknown broader work and explicit generic
requests retain original fallback. These checks grant no installed-host, model,
submission-runtime, parent or global-controller pass.

## Shared Form configuration checks

`form-action-configuration-unit` checks the shared choice/mapping policy and its
native forwarding exports with original Form action, route and draft regressions.
Its companions run the related Vitest Form control case and strict types. The
known complete source/controller scope uses its related controller tests; missing
or nonregular support, broader changes and explicit generic requests retain
normal coverage. These checks run no model, host, publication or whole-system
qualification. Later Headless form bindings remain separate implementation work.

## Read-only Headless System lifecycle inputs

`headless-system-lifecycle-inputs-unit` runs the new passive contract/application
tests and original guided build, immutable release, authoring and passive-data
regressions. Its strict-type companion checks the complete new source/tests.
The complete known Source scope may use related controller checks only when
both family-barrel exports reverse exactly to their original source. Missing,
nonregular, unknown or broader changes retain normal coverage. No app, worker,
model or public lifecycle activation follows from these component checks.

## Desktop Asset workflow qualification

The related `headless-owned-asset-artifacts-unit` cohort includes real SQLite
regressions for Desktop transaction-bound artifact storage. Its strict-type
companion includes the original Desktop Root and review owner. Exact reversible
Root/option changes can use the known related controller cohort; unknown edits
or missing support retain conservative coverage. Neither component check starts
an app or qualifies an installed Desktop workflow.

`headless-desktop-asset-workflow-profile-unit` checks the fixed launcher, explicit
focus preference, bounded SDK timeouts and original fresh metadata-profile cleanup.
Its strict-type companion includes the complete native case. These checks do not
launch an app and do not qualify the Desktop task.

The separate `headless-desktop-asset-workflow-journey` case is explicitly selected.
It requires `AISB_QUALIFICATION_ALLOW_ASSET_FOCUS=1` before package/setup or app
launch. Set this only after the user permits the isolated native test window to
take focus. Background test preparation never sets it. Preserve the original
focused-window pairing and approval checks; do not override `isFocused`.

The case reuses the original packaged-app builder and metadata-only window fixture
(historically named Model reveal) for source-bound seeding, original native process
ownership and fresh-profile cleanup. It creates no Model. Official MCP clients,
separate original approvals, a meaningful saved System, readonly leased Asset views,
workspace isolation, stale/replay/revoke denials and client removal use the actual
app. The original full-System semantic preview/Save/readback remains distinct from
the bounded placement candidate. Only the exact approved-step tool gets the existing
90-second startup ceiling; reads retain eight seconds. No accuracy, provider,
download, training or broad system test runs in this case. Preserve failed evidence
and require confirmed original app/SDK shutdown before removing fresh test storage.

The known complete developer scope may use related routing checks. Missing support,
unknown changes and explicit generic requests retain their existing fallback. A
fixture or type-check pass never grants actual Desktop or parent qualification.

## Authored Node fixtures in the combined suite

The source-tree guard allows only exact reviewed authored JavaScript fixtures.
The two training-result-store `.mjs` tests use the original-source runner lane
because they read the original native source beside the repository root.
Neighboring generated `.js`, `.cjs` and unlisted `.mjs` files still fail admission.
Ordinary collection runs their source assertions; native ABI and file effects
retain their separate explicit flags and bounded qualification commands. Adding
an authored fixture to collection does not authorize those effects.
The finite `authored-fixture-collection` control-plane check runs the complete
guard, runner core and both original fixture files. Only its known source closure
uses related routing checks instead of automatic folder-wide coverage. Unknown
or mixed changes, missing support and explicit generic checks keep conservative
coverage. The final combined suite remains required for roadmap qualification.

`contract-family-surface-unit` runs the complete public-import discipline and
Settings/Storage family inventories for the fixed compatibility-repair scope.
Existing Asset, Context and Dataset feature/type checks stay selected. Every
bounded support batch must be present before automatic generic owner coverage
can narrow. Missing support, unknown changes and explicit generic requests keep
their fallback. This check changes no contract rule, operation or runtime limit.

Source-dependent tests use one fixed private path classifier in the Node runner
core. The original 18 cases remain; seventeen regressions that need CommonJS globals
or original fixtures use the same source lane. This includes the public Asset-plan
inputs SDK test, which imports the original forwarder. Unknown neighbors keep the normal
lane. `original-source-fixture-unit` runs every affected full file, core boundaries
and Context fixture assertions with the real lane's Node options. Native effects
retain their existing explicit opt-in. Full-suite and controller limits stay the
same; unavailable or unknown impact retains generic verification.

The Node control-plane wrapper removes the internal `NODE_TEST_CONTEXT` marker
before it starts Python. Otherwise, Python's nested Node regression commands can
skip their tests. Its pure environment helper preserves other fields and the
existing temporary directory. `controller-environment-unit` proves real nested
test execution with the original filesystem-copy regressions and checks the
environment copy. Related DOM and routing checks remain. The whole controller,
all original cases remain required in final testing.
Only this exact helper scope uses the full existing DOM check without its
duplicate whole-controller wrapper during feature work. An explicit `review-site`
check, unknown impact or missing support retains the original wrapper.

Automatic feature checks do not own an entire shared host, contract barrel,
transport or multi-feature journey. The catalog's `automatic_coverage_sources`
limits that credit. Explicit profiles keep their full registered sources, and
existing complete-scope guards can still remove duplicate generic checks. Shared
Headless support files get this conservative default; a feature can declare an
even narrower list. Related feature tests can still run automatically.
Shared controller-only changes retain the complete controller. A sole catalog,
candidate, Work or storage helper change cannot borrow an unrelated feature's
narrowed controller program. Production-only changes may use their actual
complete feature unit/type checks without selecting a Python controller.

Support-file checks are deferred until their existing guarded branch needs them.
Each truth test runs the same confinement and non-reparse checks in the same
16-file batches. No filesystem facts are cached. The whole controller keeps its
fixed 1,500-second limit only for the exact complete developer-QA command.
Its internal total/work limits are 1,470/1,440 seconds, preserving the existing
cleanup reserve. Filtered controller commands stay at 1,200 seconds; the finite
repair profile stays at 1,170/1,200 and metrics at 270/300. The fixed standard-and-E2E
completion command allows 2,100 seconds; the all-suite command retains 1,800.
The exact fixed review-site Node vector uses 1,530/1,560-second
helper/catalog envelopes. Direct DOM-only catalog wrappers retain 1,260 seconds;
noncanonical helper vectors use the generic 270-second bound. Other profiles
keep their original limits.
`controller-qa-boundaries-unit` checks those boundaries and their actual routing,
storage-clock and inert-runtime consumers with nine complete focused modules.
`scoped-roadmaps-view` runs the actual DOM budget proof and the other roadmap
display tests, excluding only the full-controller callback. The final configured
suite still runs that callback in full. These focused checks never execute a
second full controller or claim automatic ownership of shared sources.
`python -B dev-tools/helpers/run_control_plane_tests.py`
discovers every original controller case. On Windows, each module runs once in
its own interpreter, with at most two modules together. POSIX retains the
original sequential full/metrics commands and 600/300-second inner limits.
One memory-heavy fixture may overlap one ordinary module. Shared-output writers
wait until both lanes finish, and two memory-heavy fixtures never overlap.
After synchronous codec-buffer retirement, the complete 19-case presentation
fixture measured 87.93 MiB peak working set and 78.36 MiB peak committed memory.
Its named overlap regression keeps it in the ordinary lane, preserving all
heavy/exclusive/shared-writer guards and bounds. Its existing priority entry
starts this long ordinary fixture early, rather than leaving it at the tail.
The unchanged
90-second inert runtime profile runs alone after both lanes finish. Local token
selection releases its short mutation lock before independently bounded polling;
fresh one-byte lock initialization occurs only after exclusion is acquired.
The complete lifecycle self-test module also runs after both lanes. Its tight
synthetic startup clocks do not compete with a heavy fixture. Its interrupt hook
replaces only the imported runner's clock binding, leaving the enclosing worker
watchdog intact. The timeout fixture always joins its original background runner
before cleanup; unconfirmed trees are retained. Production/model/native limits
remain unchanged; only the exact complete developer-QA envelopes are calibrated.
Work results stop at the earlier execution deadline. The orphan watchdog uses
the absolute end of the same total allowance, so the original owner can use its
existing cleanup reserve before that fuse retires a worker. The reserve cannot
admit late test results or extend the total limit.
The in-memory native ABI fixtures snapshot eleven fixed registries per case.
After every assertion and unittest cleanup callback, they discard only that
case's new keys and preserve prior keys and module/registry identities. They
then collect unreachable fake ctypes buffers. This is test-memory cleanup, not
production Native retirement, file deletion or accounting credit. The registered
two-module inert worker check retains its original 90-second bound.
Routing-selection unit matrices can isolate only the unrelated policy-digest
dependency. They retain real support-file admission and original commands.
Malformed policy-source cases use the real hasher; source-mutation/restoration
and Work/receipt integrity tests remain unmocked.
Fresh private temporary folders
and UTF-8 decoding prevent interpreter and locale state from leaking between
modules. The fixed `--profile scoped-metrics` retains all eight metrics modules
within 300 seconds. Both deadlines reserve shutdown time inside the same limit.
The Windows worker totals are 1,170/270 seconds, including cleanup, leaving
another 30 seconds for interpreter startup and result draining inside the
1,200/300-second enclosing checks.

The optional `--profile controller-repair` is a fixed whole-module feature
checkpoint. Its source-owned cohort covers the harness, all routing modules
changed by this repair, and their immediate lifecycle and telemetry consumers.
It omits the unchanged model-worker module and proves no whole-roadmap pass.
The explicit `controller-repair-unit` catalog check replaces generic duplicates
only for its complete known support scope. Partial, unknown, mixed and explicit
generic requests retain whole generic coverage. Full final qualification still
uses the default complete collection, including the model-worker tests.

The runner checks the original module hash and exact collected/executed case
identities. Failure, omitted or duplicate cases, excess output, timeout or
unconfirmed process shutdown cannot pass. It logs each module's outcome and
bounded failure details. Failed runs retain an atomic, no-clobber JSON summary
under ignored `.local-codex/controller-tests/`: fixed module/case identifiers,
counts, status, elapsed time, collection hash, cleanup facts and allowlisted
error codes. The summary is at most 256 KiB and contains no worker payloads or
raw error text. Its path, byte count and hash appear in the result. Workers stay alive until their owner stops their exact
process trees; collection uses the same ownership/watchdog protocol before
importing tests. An owner-exit watchdog also bounds orphan lifetime. A crashed
owner grants no cleanup proof. Only fresh, positively owned temporary folders
are removed after confirmed shutdown; earlier evidence is retained.

The server-build writer runs after both lanes finish. Identified memory-heavy
fixtures share one lane; ordinary modules use the other. Do not run another build
in the same checkout at the same time. New shared-output writers or memory-heavy
fixtures must join their fixed scheduling registries.
The exact full review wrapper has 1,530 seconds and its enclosing check 1,560;
direct DOM wrappers retain 1,260. Standard-and-E2E completion allows 2,100 seconds,
and all-suite completion retains 1,800. All worker/model/native and other
focused limits stay unchanged. An explicit `control-plane` request retains the
whole controller. Ordinary explicit `focused-tests` requests keep their existing
fallback guards. The established closed budget/passive-storage scopes map that
identity to their original fixed contract program, including `--affected`
metadata; this mapping does not request the whole Python controller or grant
native effects. Feature Work should name its registered feature checks or let
changed paths select them automatically.
This cooperative
test runner accepts no arbitrary command/path and grants no model, native-test,
production or parent-roadmap authority.

## Training package input bytes

The generated-Tiny training fixture captures the original private local training
entry and explicitly disables its validation comparison. This workflow profile
does not score model outputs or measure before/after validation loss. Caller
arguments cannot enable comparison or replace its captured function. Missing
explicit comparison control stops
binding before dispatch. The legacy fixture and product loading defaults stay the
same.

The source check exercises the real private entry with an inert training core,
plus override, replacement, failure, cancellation and owned-startup cases. It loads
no model. The Tiny profile checks training, task, review and save mechanics; it
does not assess model quality or complete model/data/recipe/hardware provenance.
The optional product comparison implementation remains available separately.
Earlier failed runs and consumed stop records remain. A fresh physical run still
needs its own reviewed plan and expressly authorized recovery allowance.

One separately approved private Desktop training repeat can use the repaired
startup fixture. Its exclusive reservation, unchanged stop records, proof checks,
one-use dispatch and original resource limits are documented in
[native-qualification/README.md](helpers/native-qualification/README.md).
The native-host-policy profile tests those controls using disposable evidence
and inert process objects. Source tests do not start the repeat or qualify it.

The fixed training test now accepts the empty output folder created by the real
application. It checks the canonical test parent, direct-child name, empty contents
and stable directory identity. It rejects missing, linked, nonempty, changed or
foreign folders. These read-time checks do not prove native custody or stop a
hostile concurrent writer. The authenticated isolated test composition owns the
parent; product storage and cleanup guards stay in force.

The `training-local-loader-fixture-unit` check runs a source-only Node probe through
the actual `TrainModelUseCase` and Python task-registry adapter, then checks its
captured request with the real fixed-worker admission. Storage and runtime ports
use synthetic bytes and an inert accepted-task reply. No model or worker starts.
The Python test owns and removes its temporary files. This catches producer fields
that copied request dictionaries can miss.

One admission or delegate exception can produce a fixed, exclusive local diagnostic
with only its stage and a known exception type. It contains no message, path or
payload. A refused admission consumes the test's single dispatch. Diagnostic
failure cannot replace the original exception or permit a retry. Both failed
Desktop attempts and their consumed stop records remain; a source pass supplies
no new Native authority or successful training/review/save qualification.

The fixed Desktop training test worker starts the shipped worker through its
existing `_run_runtime` function. This keeps the exclusive listening socket and
private startup proof that the managed host requires. A missing or failed
bootstrap stops the test; it cannot fall back to a plain Uvicorn server. The
`training-local-loader-fixture-unit` check runs the actual fixture entry point
with inert modules and temporary files to test that delegation and failure
behavior. It starts no socket, worker process or model. A source-test pass does
not close the retained failed Desktop journey or authorize another native run.

The startup tests use short disposable folder labels so that the existing
controller can nest its isolated temporary directory on Windows. The required
repository and qualification path anchors and every startup assertion stay
unchanged. This test-path correction does not qualify long product paths.

The adjacent private `training_operator.py` renders four fixed current-source
training operator templates. The existing `native-host-policy` check executes
their renderer, syntax and refusal cases with the portable role/fence fixtures.
The original operator stays intact. The fixed successor path adds no caller
commands, runtime installation or quota controls. Source tests do not deploy the
operator or execute training; actual effects still need separate current review.

The private [training byte helper](helpers/native-qualification/training_package_inputs.py)
reuses bounded source-copy and offline Electron ZIP preparation. Its exact
`training-package-inputs-unit` check runs disposable file/ZIP tests through the
existing focused helper. The mandatory controller harness also executes those
assertions; command selection alone is not evidence. Exact paired sources can
borrow this profile. Unknown files and explicit generic checks keep their coverage.
No build, operator deployment, model load or native launch happens in these tests.
Use the [native qualification guide](helpers/native-qualification/README.md) for
trusted-caller obligations, unchanged limits and pending actual qualification.

## Unused Windows cache-binding check

The fixed `scripts/qualification/qualify_windows_offload_read_binding.py` entry
prints a plan by default. Its separate native mode checks only a timer control
and unused read-chain retirement, using the existing isolated Job harness.
Source checks do not run Windows effects. Run native mode only after a separate
review of the committed source and exact effect plan. It uses a fresh empty
cache, retains its fixture and reports, and cannot prove preservation of existing
file contents. It does not start a model or rerun accuracy or OCR checks.
Production execution, accounting, fencing and recovery remain pending.

# Developer tools

The exact `headless-external-client` control-plane cohort covers both original
chat task-control consumers, the finite broker/scope and actual Desktop/Managed
System task fixtures. It includes relevant producer-registration and Root peers,
strict checking of every affected TypeScript source/test, and focused routing
denial tests. Exact normalized source guards and regular support files are
mandatory; partial/mixed/drifting or explicitly generic selections retain the
generic controller. It is feature evidence, not installed/native/provider,
model-quality or whole-roadmap qualification.

The existing `scripts/qualification/run_trained_context_qualification.py` has a
separate `--approved-query --chunks 1000 --samples 8` profile. It reuses the
verified pinned MiniLM acquisition and fixed corpus to exercise the production
approved-model query worker with CPU/repeat/constrained and CUDA/repeat runs.
The no-option comparison matrix stays unchanged. This profile starts no model
download, uses the existing native supervisor and resource limits, and preserves
failed observations. Read the [Headless Context procedure](../docs/diagnostics/headless-client-skill.md)
before running it. A worker result does not qualify Headless runtime-adapter,
app, MCP, UI or parent roadmap behavior.

Saved-version full-app test support is described in
[Provided-data version journeys](scripts/qualification/visual-composer/provided-dataset-qualification.md).
It uses the real packaged processor with synthetic supplied rows and a durable
test-only server composition. Source verification and actual bounded native
execution are separate; neither may be inferred from the other.

Restore an absent disposable PostgreSQL qualification fixture with the bounded
`scripts/qualification/visual-composer/managed-reference-database.mjs` operator.
It uses only the pinned cached image and a local engine, with private synthetic
credentials and no host mounts. See [managed reference qualification](../docs/operations/managed-reference-qualification.md)
for acquisition, exact owned shutdown and evidence limits.

To run cached model tests after closing the coding agent, use
`scripts/qualification/run-model-tests.cmd` from Command Prompt, or
`scripts/qualification/run-model-tests.ps1` from PowerShell. Both preserve incremental JSON
evidence for later review without changing roadmap qualification. See
[standalone model testing](../docs/operations/standalone-model-testing.md) for
commands, runtime requirements, safety controls and evidence locations.

The legacy `--all-blocked` option requires a reviewed remaining-only plan.
Completed Standard model accuracy is closed under the accepted 30%/80%
requirements; do not repeat those checks. The inventory keeps every registered
incomplete qualification owner, even when it has no open human-action issue.
It rejects changed registry inputs, missing targets, owners whose declared targets
are all complete, and unknown open-issue owners. The issue-only security entry requires its
unresolved issue. Pending native/offload/provider/OCR/host work stays separate.
See [model evidence testing](../docs/operations/model-blocker-testing.md) for
the retained protocol and its limits. Planning grants no execution authority.
After termination, add `--restart` (`-Restart` in PowerShell) to start one fresh
same-source/protocol trial from that reviewed template. Old evidence remains;
OS-owned Standard coordinator/worker slots prevent overlapping supported tests.
This does not resume an interrupted cohort or qualify its missing cleanup.

The review site's `review-site` source-owned check profile runs the complete fixed
Node DOM/controller test file for exact HTML/JavaScript/CSS/test ownership. It
preserves all UI assertions while avoiding unrelated directory-owned desktop
typechecks. Catalog and profile data are policy-bound; uncovered impact and an
explicit `focused-tests` requirement retain the generic gate. This scoped UI
result grants no whole-application, native, model or parent roadmap qualification.

The focused helper uses one full source snapshot within each profile planning
call. Every later planning call takes a fresh snapshot. The review-site profile
also passes the helper's selected Python to its nested controller test. It does
not use an ambient PYTHON value for that profile. Commands, test membership and
time limits stay unchanged. These checks start no app or model.

Repository-owned scripts live under `dev-tools/scripts`. Portable contributor
helpers for recurring Codex and verification loops live under
`dev-tools/helpers`; see its README for configuration and safety boundaries.

Actual managed reference qualification uses the separate PostgreSQL/OIDC/TLS
launcher in `scripts/qualification/visual-composer/managed-reference-host.ts` and
`config/playwright.managed-reference.config.ts`. Setup is isolated, credentials
stay private, failures are retained and forced cleanup never counts as graceful
shutdown. See `docs/operations/functionality-outcome-qualification.md` for exact
profiles, finite worker scenarios, existing budgets and qualification limits.

Optional generation qualification uses an early native identity/observer
acknowledgement before semantic preflight, followed by exact-worker ready/run.
Startup remains bounded across both phases. Private failed-run evidence retains
finite supervisor reasons, actual exits and reader/termination observations;
termination is never model cleanup. Context's default protocol stays compatible.
See `docs/operations/optional-low-memory-inference.md` for bounds and limits.

Owned task visibility timing captures the fixture's fixed initial 10-percent
progress and timestamp before navigation. Reload/recovery time stays in the
sample; a later authoritative update cannot retimestamp older rendered progress.
Missing initial milestones and invalid/negative progress or terminal delays fail
qualification. Focused counterexamples live in `scripts/qualification/tests/`.

Installed generation comparisons admit only the two explicitly pinned Qwen
profiles documented in the outcome qualification procedure. Native precision is
fixed per profile for both variants and devices, and propagated to every fresh
child; changing a profile cannot overwrite another model's failed evidence.

For Standard-only comparisons independent of native/offload recovery, use
`scripts/qualification/run_standard_generation_qualification.py`. Plan and review
its exact source/digest before execution; preserve current guards, numerical
targets and failed history. See the [protocol](../docs/operations/standard-generation-qualification.md).

User-invoked cross-agent workflows are different: their canonical definitions
live under `skills/`. The implementation-roadmap skill may describe when to
use a bounded helper, but its workflow state engine remains with the skill and
generic checks and patch transport remain here.

## Test orchestration

`npm test` runs the standard unit and interaction loop. `npm run test:e2e`
runs integration, end-to-end, and legacy explicitly marked long-duration files.
`npm run test:ai` runs only explicitly marked or enumerated tests that load or
run AI components. Use `npm run test:standardande2e` for combined non-AI
coverage. Use `npm run test:all` for standard, end-to-end, and AI coverage only
for AI-related changes or an explicit request. The Node and Vitest runners discover
their owned files independently and write duration-ranked JSON reports under
`artifacts/test-reports/`.

Qualification identities hash the present candidate, including dirty and
untracked inputs. Tracked unstaged deletions change the identity without making
it depend on index staging; unsafe files, other read errors, empty candidates
and missing explicitly referenced evidence still deny qualification. Tests of
repository HTTP exposure load the actual source server configuration when the
aggregate runner stages executable tests, retaining the production filesystem
allowlist and private-file/origin denial assertions.

`npm run test:dataset-preparation:e2e` is the opt-in dataset creation matrix.
Run it only when Dataset Preparation changes or when explicitly requested. It
reports 27 top-level training-goal/material-division cases (nine goals by an
existing dataset, combined datasets, and source material) plus the 39 detailed
preparation-method combinations. Every case uses one or two bounded sources,
writes real Parquet output, reopens it with PyArrow, and verifies non-empty task
columns plus source association. It uses
deterministic valid generation at the model boundary so it qualifies dataset
creation without repeating large-model inference for every combination. It is
intentionally outside `test:e2e` and `test:all`.

The named command `npm run test:model-training:e2e` is the opt-in physical
model-training matrix. Run it only when Model Training changes or when
explicitly requested. It trains every supported task with two synthetic rows,
one epoch, and fixed tiny Hugging Face snapshots at immutable revisions. Each
case must reach the staged generated-model candidate used by Save/Discard; the
suite never invokes model save or registration. It is intentionally outside
`test:e2e`, `test:ai`, and `test:all`.

## Private Windows file-identity build and fixtures

`python -B dev-tools/scripts/native/build_windows_model_file_identity.py --plan`
checks the fixed installed `windows-x64-msvc1442-sdk26100-v1` profile without
building. Omit `--plan` to build the repository C++ source in an exclusive ignored
UUID output directory. The helper accepts no compiler, source, destination or flag
override and performs no fetch. It inventories the selected compiler files,
headers, explicit libraries and source before/after building and records real
source/binary hashes and compiler/native exit in its manifest/result.
Existing output ancestors are admitted before directory creation, missing
components are created exclusively beneath admitted parents, and observed
redirects fail before a target write. Hostile check/use races remain unqualified.

The disposable worker runs compilation in a private unnamed job (2-GiB process/
job commit, eight processes, kill on last handle close), checks limits back, and
bounds compiler time/logs. MSVC may leave a telemetry child; teardown checks exact
opened-handle membership in this job before stopping it and observing its native
exit. It never stops a preexisting app or infers ownership from an image name.
Failed builds remain diagnostic failures. Ignored compiler diagnostics contain
local tool/include paths; do not publish them as portable evidence.

With the repository qualification Python explicitly selected through `PYTHON`,
the source-owned `security-authority` profile builds and exercises only disposable
Windows/NTFS fixture directories, including junction ancestors, hard links,
substitution, writer conflicts, invalid framing and normal/timeout release. The
native integration test is `modules/adapters/model/local/tests/windows-model-file-identity.native.integration.test.ts`;
portable protocol/lifecycle and builder failure tests accompany it. Unsupported
native hosts are explicit skips, not qualifications. Build artifacts are retained
under `artifacts/tmp/native-model-identity/`; no model/cache/user data is inspected.

This mechanism is read-only and uncomposed. Production ownership, protected
packaging, stable tree-size accounting, crash recovery, deletion/reveal and other
platforms/filesystems remain pending. The security boundary is documented in
`docs/security/data-management-threat-model.md`. Native API references:
[NtCreateFile](https://learn.microsoft.com/en-us/windows/win32/api/winternl/nf-winternl-ntcreatefile)
and [CRT binary translation mode](https://learn.microsoft.com/en-us/cpp/c-runtime-library/reference/setmode).

`python -B dev-tools/scripts/qualification/offload_guarded_restart.py --plan`
prints current guarded-restart readiness with no stage/model/process effect.
Current real admission is pending because the read-only native mechanism does not
provide stable tree/security protection. Unknown retained usage reserves the full
existing 12 GiB ceiling. Its bounded immutable ledger/JSON are arithmetic only;
they cannot grant capacity, ownership or native authority. The source-owned
`functionality-outcomes` profile covers accounting/denial and the actual native
fixture showing that directory identity alone does not prevent new child bytes.
See `docs/operations/optional-low-memory-inference.md` for remaining guard/journal/
job/model implementation and qualification. No old-slot recovery has occurred.

The model-free owned-job fixture is separate from real offload admission:
`python -B dev-tools/helpers/control_plane/qualification_job.py --self-test`.
On supported x64 Windows it checks an unnamed noninheritable job, atomic
creation-time job assignment, normal descendant shutdown and forced guardian
exit before and after resume. It starts only fixed copies of its own Python
fixture, with two-process and 256/512 MiB process/job commit limits. It accepts
no command, PID, directory, retained-slot or quota option. The JSON is evidence
for independent review, never a restart lease or parent qualification. Portable
failure tests run with the fixed control-plane suite; actual native tests require
`AISB_RUN_OWNED_JOB_NATIVE=1` and are not qualified by a skipped test.
The supervisor pulls read-only handles from its exact retained guardian handle
into its own process. Partial handoffs stay locally owned. A fixed natural-expiry
negative control must be rejected by the same strict shutdown oracle; ordinary
fixture expiry and errors cannot count as successful job shutdown.

The ordinary ingestion host journeys use real Add data controls and IPC/HTTP
publication. Run
`npm run test:visual-composer -- --project thin-chrome --project packaged-desktop --grep "imports distinct multi-chunk"`.
They use three synthetic CSV/JSON/JSONL files, one larger than 8 MiB, and observe
bounded renderer reads, progress, completion and source discovery after renderer
reload. Ambiguous same-name/same-size inputs must stop before task creation with
a correction action. Profiles and temporary data are isolated; traces, video and
screenshots are off for these credential-bearing host journeys. The browser uses
only a generated local qualification credential. No saved user credential,
provider publication, model or retained offload slot is used. Slice-size
observations do not measure whole-process RSS or qualify the full
provider/website/scale/native matrix. The `ingestion-publication` profile also
runs focused shared-panel interaction tests; real host journeys remain opt-in.

The `ocr-provider-contract` profile runs only the portable managed-runtime OCR
contract, private framing, resource identity, process failure and build-hook tests. Fixed source patterns select it automatically
for the provider package, fixed builder/hook and exact portable test files. Complete explicit source coverage can replace generic
focused selection only for those declared changes; unknown or explicitly
required generic impact remains. This profile starts no OCR engine or model
and establishes no actual Windows or parent-roadmap qualification. The explicit
model-free Windows operator in the native OCR README tests new synthetic owned
processes separately. It downloads nothing, leaves historical runs intact and
does not enable product OCR or qualify model accuracy.

The fixed `ocr-provider-contract` profile now includes the portable provider
orchestration tests. `qualification_ocr_documents.py --native` is an explicit
Windows-only synthetic image/scanned-PDF operator, excluded from ordinary
discovery and profile execution. It uses installed SDK/Pillow/Arial without
downloads and only fresh ignored bundles. Actual local document evidence does
not qualify product packaging, normalization, host delivery or model accuracy.

The same fixed profile includes portable tests for
`scripts/native/build_windows_ocr.py`, its Node hook and Forge wiring. The builder
is development-only: `python -I -S -B dev-tools/scripts/native/build_windows_ocr.py --build`.
Forge calls it before x64 Windows start/package. It uses only installed fixed
compiler/SDK inputs, native input leases, bounded time/output and a fresh UUID
source copy. It publishes a validated source/binary manifest last, supports
interruption retry without deleting prior evidence and preserves Standard startup
when optional tools are absent. The compiler is trusted; no compiler descendant
containment is claimed. Portable tests never compile or launch OCR. Actual build,
fixed product resource and copied-resource evidence stay separate from
normalization, host UI and parent qualification. Build changes also select the
dependency gate even though this component adds no dependency.

The `ocr-provider-contract` profile also runs complete-PDF recognition, optional
scanned-PDF normalization and the existing Standard normalization regressions.
It contains nine Python modules and one Node file. The normalization tests use
the existing installed worker dependencies (including Pydantic, pypdf,
python-docx and markdownify); they do not install anything or run an OCR engine.
Actual fixed-resource scanned-PDF normalization remains in the separate explicit
native document operator and grants no public capability or parent completion.

## Controlled OCR app journeys

[OCR qualification](scripts/qualification/visual-composer/ocr-qualification.md)
uses the actual packaged worker, source capture and Windows reader in desktop and
browser. The fixed fixture substitutes only synthetic generation and retains
normal dependency preparation, authentication, review and approval. Actual
package/resource identity and native retirement are required separately. The
portable OCR profile covers fixture/launch regression tests without launching
OCR or a model; real app qualification stays pending until its controlled run.

The existing `functionality-tasks` contributor profile includes the Thin Models
renderer, hook and API-client tests. Its explicit source mapping replaces coarse
app-wide ownership only for declared paths. Unknown impact and explicitly required
focused checks remain selected. These synthetic tests do not download or run
models. Workflow authority, runner commands and full-suite policy are unchanged.

The existing `functionality-tasks` profile also covers the actual Desktop Train
Model form and its hook. Focused cases use synthetic task/model/source clients;
the separately mocked provider-default panel is not qualified by those cases.
No model accuracy, OCR or physical training is rerun.

The `functionality-tasks` profile includes cross-host image request ownership
regressions and the actual image notification consumers. These finite UI/client
fixtures do not run image models or replace host/native qualification. Full-suite
qualification remains separate from component checkpoints.

The fixed owned-task UI journey uses only five declared IPC/HTTP operations. Its
HTTP reader refuses redirects, missing pairing, non-JSON/non-success responses,
invalid UTF-8 and responses over 256 KiB, with a 30-second network deadline.
It cancels and releases response streams and uses fixed failure categories.
The same value bound applies to Desktop replies. Its focused transport fixtures
do not launch either app or qualify host delivery, inference or native cleanup.

The provided-data app cases now include one fixed manual Context pack across
complete restart. Local admission/oracle/module-collection checks are separate
from actual app execution. See the private provided-data qualification guide;
no model, native quota or parent qualification follows from those local checks.

The provided-data two-host tests also create a separate workspace for fixed
Parquet row review. They upload/prepare/approve through visible controls, edit
and reject into immutable successors, and compare exact saved data and history
after restart. The `dataset-version-browser` profile includes focused fixture
and oracle checks. Those checks do not execute the app cases or qualify native
shutdown; use the existing reviewed source-bound operator for that later step.
Accepted model accuracy and OCR results remain separate.

The existing two-host `context-ui-transports-storage.ui.test.tsx` now has 18
additional RAG/query/rebuild cases. They use actual mounted ContextStudio, clients,
preload/registered IPC or owned HTTP, application staging and fresh saved files,
catalog and bindings. A closed finite worker produces synthetic package/chunk/
query results; it does not qualify a LanceDB engine or embedding model. Tests
check explicit review/save, exact source lineage and visible cited answers,
original-preserving rebuild, unavailable-source/device correction and malformed/
foreign/oversized reply refusal. Accepted model accuracy and OCR are not rerun.
Source-pack/RAG whole-app helper wiring and physical/final qualification remain
separate; the joined tests do not turn those implementation/execution gaps into
a pass. Existing manual/source-pack cases and owned cleanup remain included.

The fixed provided-data app-test worker now supports one declared Markdown source
pack and RAG package. Focused tests invoke real Context generation, package
inspection and LanceDB query with a closed finite embedding callback. They check
exact stored source lineage and a relevant cited match without loading a model,
running OCR, downloading dependencies or contacting a provider. Local processor
tests do not qualify app restart, native cleanup, real embedding quality or the
parent roadmap. Source-pack/RAG app helper wiring remains a following chunk.

The existing Desktop/browser dataset restart cases now include source Context and
RAG flows through a shared fixed-source helper. It checks visible preparation,
review/save, cited retrieval/source navigation, immutable rebuilds, discard and
selected deletion against actual public byte/manifest/catalog reads. Desktop
uses its existing download control. New strict oracle tests preserve identity
and reject substitutions or unsafe metadata. The source helper extends no native
launcher or model/resource policy. Actual apps/restart/physical cleanup and the
identified fresh-session pack-rebuild regression remain pending; local collection
and oracle passes are not whole-app qualification. No accuracy or OCR rerun.

## Assets desktop read checks

The `asset-authoring-ui` profile keeps the eight existing Assets interface test
files and adds the desktop authoring client and IPC test files. Its source list
adds only those two production files. Run it through the documented
[control-plane feature checks](../docs/diagnostics/ai-development-control-plane.md#assets-interface-feature-checks).
Unknown changed paths still need their own checks. Component fixtures do not prove
actual app, authorization, storage, native or whole-roadmap qualification.


### Shared Assets authoring journey

The two ordinary browse Playwright drivers also call the shared
`asset-authoring-journey.ts` core after their existing Systems journey. It uses
only public controls and inert synthetic package/resources. It checks imported
and Foundation copies, a three-resource Studio asset reopened through Saved,
explicit review/publication, published rediscovery and unchanged original bases.
The model-free `asset-authoring-journey-oracles.unit.test.ts` checks exact
observations and counterexamples through the fixed `asset-authoring-ui` profile,
which now contains eleven test files. Run the focused file while iterating;
collection and types do not run an app.

Each Assets phase has a 60-second ceiling; the five phases add at most 300 seconds
to the existing browse case budget. Desktop and browser remain serial. Four
replays are explicitly document reloads. They do not prove desktop/server
process restart, durable storage or authorization/native controls. The controlled
restart wiring and execution, and final combined qualification, remain pending.
No model accuracy, OCR, provider or full-suite execution is part of this slice.

Published rediscovery includes a separate existing exact-version public definition
read for exact identity and semantic metadata in the captured workspace. It uses
the public desktop bridge or paired same-origin browser GET. The probes have a
10-second deadline, a 256 KiB response bound and fixed safe errors. Node tests
exercise finite preload/fetch environments without real network or app reads.
This does not prove hidden Browse selection, persisted overlay bytes, a released
implementation or a new customization target. Those checks remain separate.

### Legacy Assets workspace-access checks

The fixed `asset-authoring-ui` profile also covers the connected legacy
application, read facade, API/IPC and finite desktop/server composition tests.
The seven write entries and eight public reads use the existing current
workspace policy. All earlier rendered, transport and profile-safety tests
remain selected. Host fixtures use in-memory documents and owned temporary
roots; they do not open apps, listen on ports, run models or qualify physical
Electron, native storage, provider or parent outcomes. Publication transactions
and Studio/package/derived policy changes remain separate.

The asset-authoring-ui profile also selects finite package workspace-authority, input snapshot/default-limit, lifecycle and two-host composition fixtures. These tests preserve the previous profile, avoid model/OCR/provider or app-process runs, and keep configured direct-inspector limits distinct from the existing32MiB production upload snapshot budget.

The asset-authoring-ui profile includes fixed finite Studio lifecycle, workspace admission, request-capture and two-host composition tests. It does not launch Electron, contact a model/provider or qualify durable restart. Unknown source impact and explicit focused checks retain the generic gate.

The asset-authoring-ui profile includes fixed finite derived lifecycle, direct workflow/catalog/service authority and request-capture tests, both host compositions and all-nine IPC resolver compatibility cases. It starts no app or provider/model. Unknown paths and explicit generic focused requirements retain fallback coverage.

The asset-authoring-ui profile includes the fixed reviewed-definition publication matrix for memory and Node SQLite in both existing definition partitions. It tests Studio and derived races, atomic rollback, original-command lost-response retries, current-revision retries, owner and input capture, and missing or foreign receipts/definitions. It starts no app, model or provider. Actual Electron, native storage, live PostgreSQL and full qualification remain separate.

The existing asset-authoring-ui profile covers the 343-definition target-catalog cohort, sequential compatibility, malformed batch/access denial and held later-batch summary mutation. These finite Node cases preserve original lifecycle/publication checks and use the current exact workspace policy. No new test profile, app launch, model/provider access or full-suite qualification is introduced.

The asset-authoring-ui profile includes the fixed workspace publication facade and shared-composition tests. These finite Node cases cover exact published ownership, recomposition and static denial without launching an app, provider or model. Physical-host and final combined qualification remain separate.

The system-management-ui profile owns the single exact Manage systems rendered test file through the existing fixed single-worker Vitest adapter. Catalog selection covers only its declared UI/config/README sources. Unknown impact, an explicit generic requirement and unsafe/missing/AI-controlled tests retain the existing rejection or fallback. It starts no app, provider, model or native process.

The system-build-publication-ui profile runs two exact shared Build/Publish and published lifecycle interaction files with the fixed one-worker Vitest adapter. Its selection guards retain unknown and explicit generic coverage, unsafe-path and controlled-test refusal. It starts no host, provider, model or native worker and grants no parent qualification.

The `system-runtime-conversation-ui` profile runs only the published desktop conversation interaction file and its existing dedicated preload unit file. It uses the fixed Vitest and Node/tsx runners, retains whitespace/size/unavailable and malformed-envelope refusal coverage, and automatically owns only the exact runtime renderer/preload source and test paths. Unknown app impact retains generic focused checks. The profile loads no model or app and grants no runtime/native or parent qualification.

The `system-canvas-authoring-ui` check profile runs the exact saved-system
comparison, existing protocol/draft unit files and four related rendered Canvas
files. It collects no whole-host or model cases. See
`docs/diagnostics/system-builder-canvas-testing.md` for observation scope.

The packaged Assets and three-useful-systems UI cases now define a complete
owned app restart. They retain one application profile, use separate bounded
worker-record folders per session, and require the existing owned shutdown proof
before replacement. Original saved observations are compared on the new page;
asset metadata readers use that page. Local oracle tests and discovery do not
prove physical restart, native cleanup, server restart or final qualification.

## Operational host UI definitions

The `operational-ui` profile runs the fixed component/task/shell regressions and
the new observation/desktop-slot unit tests. The named desktop and thin-client
operational cases use current public navigation, deferred Settings runtime
controls, Security refresh with an explicit synthetic read failure, and quiet
notifications with keyboard focus return. They use a distinct fixed desktop
slot and the existing setup/owned-cleanup path. It rejects an existing entry or
a lookalike root outside this repository. It does not prove atomic filesystem
ownership or hostile-filesystem safety. Captures are off; attachments
contain only bounded source/run/host IDs and ordered fixed phase facts.

These unit/definition checks do not launch an app, worker or model. Run the named
Playwright cases only through the authorized qualification setup at the final
combined-testing boundary. The browser fault is an injected read-only503, not a
real authorization/TLS failure. Restart/readiness and Stop observations concern
the UI projection; actual process/native/model/provider results remain separate.
Completed model accuracy is not rerun for these definitions.
Refresh observes the settled stopped display. Exact new read dispatch is covered
by the focused footer tests, not inferred from an unchanged host status. Restart
requires a new stopped/spawned log sequence; Clear log retains its canonical
confirmation and removes preceding lifecycle entries. The observation oracle
rejects sparse arrays, accessors and custom iteration before copying fixed facts.
Proxy values are refused before reflection so their traps cannot execute.

## Safe accessibility observations

The fixed Operational profile includes the accessibility observation and
browser-callback unit tests. The callback uses synthetic DOM fixtures here; it
does not qualify real contrast, native zoom, focus or paint performance.

The actual System Builder helper retains the existing named host/profile,
1440px/320px reflow, computed motion/contrast, status and keyboard/modal/focus
checks. Its v2 report retains only fixed stages, trusted installed Axe rule IDs,
finite counts and contrast retry outcomes. Selectors and audit messages stay in
the browser during retry. Unknown, malformed, duplicate or unresolved evidence
cannot become a pass. The report omits the arbitrary user-agent string.
Retry targets require a positive finite bounding box. Setup and finalization
errors use fixed stages. Browser scale is validated before report assignment.
Media restoration precedes publication; failed attachment/storage finalization
rewrites failed evidence when storage permits. A failed test receipt remains
authoritative when the evidence file cannot be updated.

Run actual named host observations at the separately authorized combined-testing
boundary. These local checks grant no host/native/provider/model or roadmap pass.

## Critical operational accessibility definitions

Settings, thin Security and Notifications use the fixed document audit after
existing mounted-state assertions. Closed source/run/host/surface/test identities
and both ordered 1440 px/320 px audits are required. Unknown desktop Security and
arbitrary selectors are refused. Computed motion, reflow, contrast retries and
private-free rule/count evidence reuse the Canvas controls. Canvas retains its
original audit interface and behavior.

The report path uses a bounded hashed test context. Initial creation is exclusive;
an existing report is retained and the new attempt fails. Later writes belong to
that invocation, with best-effort failed finalization. This does not qualify a
hostile filesystem/native ownership race. Each audit returns to the declared
1440 px/no-preference base; it does not restore an unknown prior OS window state.

The fixed set of 40 Operational files includes synthetic callback, strict-context,
width-order, collision and failure tests. Actual host/zoom/paint/full qualification
remains pending. Other critical forms/dialogs and startup observations still need
separate implementation before the original roadmap chunk can be recorded.

## Data and Context accessibility definitions

The reviewed critical audit also covers file selection, dataset preparation,
version comparison, row review/editing, output structure, source RAG/Context pack
review and manual Context review/detail. Audits use existing stable assertions.
They run before timed import or approved review actions and only once at each
initial surface. Later rebuild/replay retains its existing behavior.

Both initial dataset-version host callers provide the current test identity.
No source bytes, workspace/version fences, approval actions, saved settings,
restart guards or memory choices are changed. The same fixed 40-file Operational
profile and 19 automatic paths remain; borrowed consumers have explicit coverage
and do not activate Operational checks for unrelated feature work.

These are definitions with ordinary focused evidence. Actual Data/Context host,
model/OCR/native/zoom/paint/full qualification remains separate. Other critical
views and response-time definitions still precede original roadmap chunk closure.

## Assets and System authoring accessibility definitions

The shared critical audit now has fixed points in Assets import, customization,
Studio, Saved assets and asset details. The System browse journey also checks the
compatible element picker, selected Properties, UI preview and Layers tree.
Audits run after existing content assertions and before the original actions.
First-only guards prevent duplicate records during loops and document reloads.

The original package install, asset review/publication, exact base/history checks,
Undo/Redo, save/reopen, keyboard focus, 320px control boxes and Canvas audit remain.
The shared audit returns to the declared 1440px base before later explicit reflow
checks. It adds no provider, dependency, runtime or approval authority.

The Operational profile keeps the original 40 component files plus one routing unittest and 22 automatic paths. Two
borrowed consumers receive explicit coverage without becoming automatic triggers.
Focused checks and case collection cover source definitions only. Actual host,
zoom, accessibility, startup/paint and full qualification remain pending. Other
critical workflows still precede the original roadmap chunk's completion.

## Workspace and System lifecycle accessibility definitions

The primary lifecycle cases audit the workspace form, saved System row in Manage,
checked build dialog, ready publication form and initial publish confirmation.
They use the same closed context and fixed private-free document audit. Every
lifecycle caller now declares an initial or repeat audit mode. Missing or invalid
mode is refused before Page access. Primary callers supply the current TestInfo;
the secondary desktop workspace repeats its original lifecycle without replacing
initial audit records or using private System/workspace names in report paths.

Existing checked revision/build/release identities, explicit Build/Publish actions,
cancel/focus return, installation/runtime lifecycle and workspace isolation remain.
The Operational profile keeps the original 40 component files plus one routing unittest and 22 automatic paths; three
borrowed consumers receive coverage without becoming automatic triggers.

These are source definitions with related feature evidence. Actual host,
accessibility, native zoom, runtime/model, startup/paint and full qualification
remain pending. Standalone runtime mounting, original host diagnostic capture and
other critical consumers remain separate work before original chunk closure.

## Review-site controller check budgets

The existing full controller keeps its 600-second budget. The review-site Node
wrapper now permits that same budget. Only the review-site focused profile uses
630 seconds for each command, and its outer catalogue limit is 660 seconds. The
extra time lets the nested check report failure and exit within its outer limit.
Other focused commands keep their 270-second limit.

The regression test evaluates the actual source callback with simulated elapsed
time. It covers progress after 203 seconds, the full unchanged controller command,
and refusal after 600 seconds. It reads the actual focused and catalogue limits
to detect a shorter outer wrapper. Qualification runs every existing controller
and review UI test. The simulation alone does not qualify that full run.

These limits govern repository checks. Application timers, model and memory
limits, native controls and UI performance requirements retain their existing
requirements. Source-bound support descriptions remain required for every new
review-site evidence label; a description update never supplies parent approval
or technical qualification.

## Published conversation accessibility definitions

The primary desktop lifecycle audits the published conversation window after
ownership and empty-transcript checks. The closed runtime-conversation context
admits only the desktop host. Both initial admission and browser collection require
one fixed runtime main element. Builder checks still require their builder shell.
Callers cannot supply a selector or turn this check into a generic browser audit.

The audit checks the full document at 1440px and 320px. It retains the same reduced
motion, reflow, contrast retry, count-only reporting and failure-aware finalization
rules. It runs only on the first conversation, before input is entered. Existing
input limits, conversation turns, release identity, restart, stop and workspace
isolation assertions remain. Operational and runtime feature profiles are unchanged.

Focused synthetic tests check the definition and its refusal paths. They do not
qualify the real desktop window. Actual host, native zoom, startup/paint, model,
accessibility and full qualification remain pending. No accepted model accuracy
check is rerun, and this source checkpoint does not complete the parent increment.

## Critical display accessibility definitions

The critical audit checks individual visible controls at 1440px and 320px. It
scrolls each control into view before checking finite, positive horizontal
geometry against the viewport. Hidden and inert controls are excluded. Empty or
excessive collections cannot pass. The report contains counts and fixed statuses;
control labels, selectors, text and raw errors stay outside the evidence.

The same audit then enables forced-color mode and verifies that the browser
reports it as active. Reduced motion remains enabled. Both declared widths repeat
the unchanged computed contrast/semantic audit and control geometry check. The
original baseline audit pair remains separate. Media and the base viewport are
restored through the existing failure-aware finalizer; a failed high-contrast or
restoration step cannot leave a passed report.

These checks define bounded test behavior. They do not prove every clipping or
visual layout case, native browser zoom, actual OS display behavior, model quality
or successful execution on a real host. Those checks remain separate and pending
until executed. This source work does not qualify a parent criterion or complete
the original roadmap chunk. Operational profile membership and resource limits
are unchanged; no actual apps, models, OCR engines or full suite are run here.

## Models and Image configuration accessibility definitions

The two local operational journeys now visit Model Management and Image
Generation after the original notification focus-return check. Discovery and
inventory use their current host-specific forms. The desktop also opens its
training configuration; the thin client must not expose a training tab. Closed
context IDs and ordered operational phases require each supported audit point.

These visits edit local form fields only. They do not submit a provider search,
save/download a model, train a model, start image generation, repair an install
or change runtime settings. The existing Settings, Security, runtime controls,
notifications and Home assertions retain their relative order. The fixed
private-free critical audit covers normal and forced-color display at both
declared widths. Phase limits, host timeouts and profile membership are unchanged.

Source builds, focused fixtures and case collection check these definitions.
They do not supply actual host, model output, native zoom, performance or full
qualification. Model results and task outcomes retain their owning tests and
qualification. Other missing critical workflows still precede completion of the
original roadmap chunk; accepted model accuracy is not rerun for this work.

## OCR form accessibility definitions

The existing local OCR journeys audit the initial configured form and the first
ready output-review dialog. Closed context IDs admit the desktop and local thin
client only. A mismatched transport and test project is refused before file or
Page effects. The common audit checks normal and forced-color display at 1440px
and 320px with private-free counts and failure-aware evidence.

After each audit, the OCR journey returns to its original 1280px by 900px viewport
and reduced-motion setting. The original 640px check, unavailable-language retry,
five-row review, source/page lineage, explicit approval, reload, cancellation and
workspace assertions remain. No engine, provider, native/resource guard, timeout
or model-quality requirement changes. The existing end-to-end elapsed field now
also includes these UI observations; it is not an isolated OCR speed measurement.

Portable mock/contract/UI checks and case collection check definitions only.
Actual engine, native, host, zoom, performance and full qualification remain
pending. Accepted model accuracy is not rerun. These audit definitions do not
complete the parent roadmap criterion or original implementation chunk.


The fixed native browser-zoom helper retires its returned browser even when
post-launch inspection fails. Its focused tests cover failed setup, session
detachment, concurrent or repeated cleanup, uncertain process exit and changed
profile ownership. Only a verified fresh test profile can be removed. A failed
launch or unproven exit retains the files; it never authorizes stopping an unknown
process. Original setup and cleanup failures remain available for diagnosis.
These synthetic fixtures start no browser and qualify no real native zoom,
hostile filesystem protection, model offload or parent roadmap. The fixed Chrome
launch options and three-second exit-observation limit remain unchanged.

The operational profile now contains its original 40 Node/Vitest files and one
existing routing unittest. Three exact menu hook/shell sources extend its
automatic paths from 19 to 22. Borrowed barrel/README/controller coverage does
not activate this profile by itself. Unknown, incomplete and explicit generic
impact keeps its existing checks and bounds. No test-selection policy changes.

## Native critical accessibility test definitions

The explicit native400 mode measures the actual CSS viewport after browser zoom.
It checks control fit, horizontal reflow, reduced motion and computed accessibility
under normal and forced-color display. Separate schemas retain the observed width;
they never label it as a standard 320px audit. Standard mode keeps its original
DPR1 admission and 1440px/320px checks. Unknown modes and unsupported hosts are
refused before test effects.

The first consumer is a separately named local Chrome operational journey. It uses
the existing fixed fresh browser profile, factor4 preferences, capture-off settings
and verified retirement. It does not resize the native viewport. The original
operational phases, credentials, host checks, timeouts and resource limits remain.
The type declaration is borrowed source coverage only; all 41 fixed test files
and 22 automatic paths are unchanged. Unknown or explicitly requested generic
impact still keeps its checks.

Focused DOM/reader tests and case collection validate these definitions only.
Actual host/native execution, desktop and other-surface native definitions, and
final qualification remain pending. No models or OCR engines are run; accepted
model-quality results remain closed. This checkpoint grants no parent criterion
pass or original chunk completion.

## Desktop operational native zoom definitions

The separate desktop operational zoom case uses a fresh operational-native400
slot. The standard case keeps its original assertions and default mode. Both
use the existing isolated seed, runtime scenario, capture restrictions, launch
and phase bounds, and owned app/worker retirement. Existing or dangling native
slots are refused before seeding. This is cooperative test isolation, not
protection against a hostile filesystem owner.

The zoom helper obtains only app.browserWindow(page). It checks that window and
its web contents, applies fixed 1440px by 1000px bounds and factor4, then reads
the factor back. It disposes the obtained handle once. Setup and disposal errors
use fixed messages, including combined failures and empty rejection reasons.
The common native audit still checks actual frame, reflow, control fit and media;
it never substitutes a Playwright viewport for browser zoom.

The Operational profile retains all 41 test files and 22 automatic paths. The
new helper is borrowed coverage only. Unknown, incomplete and explicit generic
impact retains its checks. Foreign Assets slot additions and unrelated settings
are preserved and excluded from this checkpoint.

An isolated real Chrome fixture confirmed factor4 geometry and successful owned
browser/profile/server retirement. That fixture loaded no app or model. Focused
desktop port fixtures and source checks define the desktop case only. Actual
desktop execution, other native consumers and parent/full qualification remain
pending. Accepted model accuracy stays closed; retained offload files are not
inspected, adopted, moved, removed or given a new lease.

## Data and Context native zoom definitions

Six additional local browser/desktop variations reuse file ingestion, provided
dataset versions and row review, source RAG/Context packs, manual Context and
structured output controls. Six public helpers accept only explicit standard or
native400 mode; standard is the unchanged default. Unknown modes and unsupported
native transport/project pairs are refused before Page or file effects. All ten
existing critical state IDs use the common native audit when selected.

The six original host cases retain their assertions, scenarios and limits. Their
full service/app restart checks remain standard qualification. The focused native
provided-data variation completes creation/review in one session, so it cannot
reuse a second-owner marker or restart the shared service twice. Structured
output retains its renderer reload and explicit saved choices; desktop zoom is
reapplied to the exact owned Page window after reload. Native browser cases use
the fixed fresh Chrome profile and verified retirement, with capture disabled.

Three closed desktop native slots inherit the existing fresh-run fence, refusal
of existing/dangling entries and hidden 30-second seed limit. Native ingestion
shutdown and output-control results have separate file names. Standard names and
exclusive creation remain. The affected desktop import/provided-data wrappers
reuse the existing owned-phase helper so empty primary or shutdown failures
cannot disappear. Main/worker shutdown evidence retains its original scope.

The Operational profile retains its previous 41 files and 22 automatic paths.
It adds only the finite native admission file and existing phase-oracle file,
for 43 exact files. Borrowed source coverage stays explicit. Unknown, incomplete
and explicitly requested generic impact still keeps its checks. Foreign Assets
aliases and unrelated configuration/README edits remain outside this checkpoint.

Local fixtures, source builds/types and case collection define these tests.
Actual app/native workflows, model/provider results, original chunk completion
and full qualification remain pending. Accepted model accuracy is not rerun.
Original chunk4 still owns broader report-finalization repairs; this source work
does not assert every earlier result writer is fully qualified.

The native process-exit observer now has an additive TypeScript declaration for
its existing outcome fields and asynchronous close method. Its JavaScript,
Python/native behavior, checks, deadlines and authority remain unchanged. This
repairs the pre-existing missing-declaration diagnostic without suppressing it.

The app-free provided-data collector checks the exact four standard/native cases
that the existing wrong-profile guard skips, plus one real resolver pass. It
retains its offline environment, 256MiB heap ceiling, fixed process/test deadlines,
output cap and verified owned temporary-tree cleanup. It starts no app or model
and grants no actual host qualification.


The Assets and System editing definitions add two separately named local
native-zoom cases. They reuse all nine critical form audits and the existing
creation, preview, editing and document-reload assertions. The standard cases
keep their viewport, reflow and full desktop replacement checks. Native cases
use the fixed owned Chrome context or exact Electron Page window; they do not
resize the viewport to claim zoom. Final native control/dialog checks use the
measured layout width and require a passing frame. A fresh `browse-native400`
slot keeps earlier profiles intact, and owned cleanup retains primary and
retirement failures. The fixed operational profile gains one admission file
for44files; its22automatic triggers stay unchanged. Borrowed Assets test sources
do not activate another profile on their own. Focused fixtures, source checks and
case collection do not qualify real hosts, restart, model quality or the parent
roadmap. Broader report finalization remains the later reporting work chunk.

The Assets wiring guard checks each exact standard/native case separately. It
retains one awaited browse step before one awaited Assets core, the declared
host, default or explicit native mode, bounded public reads, document reload
restrictions and the original per-case deadline. Earlier failed guard evidence
is retained; no actual host or parent pass follows from this source check.


The lifecycle/OCR definitions add four named native-zoom variations for the
remaining eight critical contexts. Standard authorization, summary-unavailable,
runtime release/transcript isolation, stop/restart/uninstall and OCR source,
review, cancellation and persistence checks remain. Repeat lifecycle preparation
requires local host metadata in native mode and does not repeat initial audit
files. The main and each standalone runtime Page use exact owned-window zoom;
the browser variant acquires no unused default Page. OCR keeps its real fixed
scenario and existing resource envelope. Native reports use separate filenames
and measured fit; they do not claim the standard640px emulated viewport check.
Two fresh native slots retain existing seeding/root guards. The fixed operational
profile has46files and the same22automatic paths, with unchanged literal runners,
Windows argument bounds and unknown/explicit fallback. Focused fixtures, syntax,
builds/types and case collection do not qualify actual apps, native OCR, model
accuracy or the parent roadmap. Full testing stays at the approved later boundary.


## Reliable UI test reports and workspace setup

The reference browse, cold Canvas and structured-output journeys preserve the
first test failure and later reporting failures, including empty thrown values.
They attach current facts before final storage. Attachment or storage failure
changes the result to failed and permits at most one failed-write retry. No raw
exception enters the JSON. Structured output recalculates both serialized copies
and replaces a stale passed stage when finalization fails. Its exclusive-create
rule stays in force: an existing unknown file is never overwritten for recovery.
If storage refuses the failed report, the failed test receipt remains decisive.
Cold attempts also preserve a journey failure when owned app shutdown fails.

The standard browser authoring case opens the Home creation form and waits for a
new, distinct selected workspace before opening Systems. All existing browse,
Assets, reload, timing and native-case assertions remain.

The existing operational profile retains its 46 earlier files and adds two fixed
reporting tests and one routing test, for 49 files. Its 22 automatic source
patterns, fixed runners and argument bounds remain. Report consumers have exact
borrowed coverage; unknown, incomplete or explicitly requested generic impact
keeps generic checks. These checks start no app, model or provider. Other report
writers, actual app/native qualification and final combined testing remain pending.


The same report finalizer now protects the seven tracked ingestion, OCR, version,
saved-row, source/manual Context and low-memory UI result writers. Each callback
serializes current status again. Attachment failure is stored as failed; refused
storage remains a failed test. Existing exclusive-create rules and byte limits
stay in force. All workflow checks before publication and all later operations
are preserved, including source bytes/lineage, OCR approval/cancellation, standard
and native output identities, restart and explicit low-memory notification choices.
The fixed operational membership stays at 49 files with 22 automatic patterns.
Adjacent OCR and dataset profiles still run when their source rules apply; missing
or explicit generic coverage retains its gate. Model accuracy remains separately
closed. Task diagnostics, native cleanup, other report recovery, final HTTP byte
budgeting and actual host/full qualification remain pending.


## Owned-run diagnostic and cleanup reporting

Task runs capture one immutable profile before UI effects: one sample remains a
diagnostic, while 30 samples retain the existing qualification flag and timing
thresholds. The finalizer admits the diagnostic success label only explicitly;
ordinary callers still require passed. Unknown profiles and mutable/accessor or
proxy inputs cannot broaden work or turn a diagnostic into qualification.

Worker and file-import cleanup preserve primary, observer-disposal, attachment
and storage failures, including empty thrown values. Public JSON uses only fixed
type and bounded stage labels. Exception names, messages and supplied getters or
proxy traps are not read. Native identities, acknowledgments, phase hashes,
worker bounds, exclusive reports and actual retirement requirements remain.
File-import cleanup is a local testable adapter with closed host/mode/stage
admission; the two existing app journeys keep their launch, zoom and deadlines.

Meaningful system construction protects listener/observer setup and final
recording; failed cleanup cannot hide earlier UI failures. The original successful
clock and observer/setup sequence, multi-component purpose, replay and build
assertions remain. Managed tasks explicitly create and bind a fresh workspace
without resetting reference data. The operational profile retains its 49 earlier
members and adds seven fixed new/related test files, for 56. Its 22 automatic
patterns, literal runners, twelve-file Node groups and generic/adjacent-profile
guards remain. Focused fake ports do not qualify actual apps, native processes,
model accuracy or final roadmap closure. Final qualification
remains pending.


## Repeatable Assets UI test definitions

The Assets test profile has 41 fixed test files. It retains the earlier 39 and
adds evidence-oracle tests and the existing desktop-slot tests. Five exact source
rules select the profile. Missing coverage and explicit generic requests retain
their additional checks. The profile does not launch an app or load a model.

Four host cases cover import, Foundation and imported copies, Studio resources,
save and reopen, review and publication. The cases capture their test identity
before effects, create a distinct workspace, and check that workspace after each
restart. Desktop cases refuse an existing test slot and retire each owned app
before another launch. Native zoom targets the app's owned window.

Evidence uses the bounded `asset-accessibility-v2` format. Browser text, selectors
and private error messages stay out of JSON. Reports use fixed stages, finite
facts and exclusive initial creation. Cleanup, restoration, attachment and save
failures remain failures. Deliberate PNG captures retain their original hashes,
device-coordinate mapping and focus/text contrast assertions. Each PNG is capped
at 16 MiB; the capture set is capped at 64 MiB. Native cases do not replace the
physical viewport with an emulated one.

Local fake-port tests and test discovery verify these definitions. They do not
qualify real app behavior, native process isolation, storage protection, model
quality or final roadmap completion. Those checks keep their separate evidence.


## Current functional UI definition census

Run `node dev-tools/helpers/ui_coverage_census.mjs` to check the current JSON map
against the original 39 scenario families and their 131 behavior statements.
The map records exact source hashes, named cases, assertion locations/digests,
29 host test files and 16 route, tab and dataset capability inventories. Source
analysis does not execute the inspected code. The fixed controller test runs
the census and its focused invalid-input and file-admission checks.

The checker reads bounded regular repository files only. It reports changed
source, test modifiers, missing host mappings and pending feature checks. It
always reports zero executed product tests and grants no host or parent pass.
Current missing mappings are visible work for the agent; they do not require
human intervention. Thin-client Settings still needs focused mutation/recovery
tests. Existing accepted model accuracy stays closed. Full testing remains
deferred by the user until feature work across open roadmaps is worked through.

The detailed map is `docs/operations/comprehensive-ui-automation-current-census.json`.
The historical coverage ledger keeps every approved requirement and earlier
feature-evidence entry. Its small current-census pointer does not replace that
history or qualify newer source from an older test result.


The fixed Settings profile has nine test files: four existing Desktop files,
three new thin-client/shared-field files and two related dashboard/use-case files.
One uses literal Node arguments and eight use Vitest. Its 23 exact source rules do
not hide unknown, incomplete or explicitly requested generic impact. Synthetic
fixtures cover HTTP denial, consumed/masked data, labels, readback and current-view
recovery. They do not start an app/model/provider or qualify physical restart,
reconnection or final full testing. See the host/shared Settings READMEs.


The operational UI profile now retains its original 56 ordinary files and adds
`review-site-oracles.unit.test.ts`. Its 26 exact automatic rules include the four
review-browser helper/oracle/test/config paths; existing borrowed host coverage
and unknown, incomplete or explicit generic fallbacks remain. It runs no browser
by itself. Use the focused review-site Playwright config documented in the
review-site README for the three named real-browser cases without app bootstrap.
The existing final browser matrix also includes those cases. Live canonical
observations and controlled refresh/storage variations have separate reports;
none grants app/model/native/full or parent roadmap qualification.

The live browser reads use a bounded read-only proxy to the verified loopback
server. Every live reply retains the server's security headers and checks its
bytes, current repository identity or exact shipped asset. This is distinct from
the controlled refresh/error copy. The canonical journey pins the existing
Comprehensive UI operational increment and compares every requirement bullet in
order, including nested bullets. Initial port failures, owned-read retirement and
report publication retain fixed primary/cleanup facts without private errors.


## Website acquisition host definition

The existing thin ingestion Playwright entry also defines a real website import
journey. It uses Add data, one page and the existing production capture controls.
It checks separate HTML and readable-text records, their exact workspace/source/
snapshot identity after reload, their preview text and workspace separation.
Existing file-import cases and focused pages/sitemap/retry/cancel tests remain.
Refresh is an application/API operation; this test does not invent a Refresh UI.

Before actual execution, separately authorize one public synthetic HTTPS page
and its use policy, robots policy and expected short text. Supply only that
page in `VISUAL_COMPOSER_WEBSITE_FIXTURE`, as JSON with exactly these fields:
`schemaVersion` (`authorized-website-host-fixture-v1`), `pageUrl`, `expectedText`
and `authorizationRef` (the reference to the prior authorization). The declaration
records prerequisites. It does not grant network authority. Do not use private
content, credentials, query strings or a local/private test server. The existing
capture adapter still verifies DNS, redirects, robots and resource limits.
The expected text must be a short, harmless ASCII marker present in both the
HTML source and extracted text. A missing declaration skips this case and keeps
acquisition qualification pending. An invalid declaration fails before page work.

Focused construction checks run the bounded declaration/key/report oracle and
collect the named browser entry without starting the app or requesting a page.
The operational profile preserves its prior 57 files and appends this one oracle
file, with three exact automatic source rules. It retains adjacent ingestion
coverage and generic fallback checks. Actual host execution, native recovery,
provider qualification and the later combined test run remain separate.

### Offline Desktop training journey

The dedicated `dev-tools/config/playwright.training-host.config.ts` profile covers a
small local LoRA training run, private review, explicit Save, and the same saved
model after a reload. The ordinary Desktop qualification profile is unchanged.

Set `VISUAL_COMPOSER_TRAINING_MODEL_ACQUISITION` to the repository-relative
`acquisition.json` for the already authorized, pinned Qwen 0.5B input. The fixed
preflight verifies its hashes and the installed Python 3.12 dependencies. It
denies installation and download. Missing inputs leave the case pending before
packaging or app launch. It does not rerun accepted model accuracy tests.

Use `npx playwright test --config dev-tools/config/playwright.training-host.config.ts`
only at the scheduled host qualification boundary. `--list --reporter list`
collects the definition without running a model or opening the app. A collected
case is not a successful host test. Outputs and caches use a fresh training slot;
existing slots and original model files are retained.

The training profile keeps `.mjs` helpers in their native Node module format.
A small regression uses a real Playwright setup and worker with synthetic inputs.
It opens no app and loads no model. It catches import failures that `--list`
alone cannot detect.

Failed training journeys attach a separate fixed phase/action/error-type report.
For example, `base-model-select` identifies the attempted control without
recording its value or raw error. The eight workflow phases and physical worker
shutdown checks still need actual success. A clean outer Job exit alone is
not a successful training or worker-cleanup result.

A failed training check also attaches a bounded runtime-failure summary from the
existing safe Desktop feature events. It keeps only known event, feature, stage,
error-type and error-code labels. It reads at most 256 KiB across both child
streams, limits each chunk to 64 KiB and each line to 4096 UTF-16 units, and keeps
at most eight facts. Raw messages, paths, prompts and dataset values are excluded.
Listener failures still run the original journey and owned-worker shutdown once.
Successful checks keep the original success report and shutdown requirements.
The latest real run completed form configuration but failed before an accepted
training task was observed. Its cause remains unknown. These diagnostics do not
close that real-host check or qualify model quality, offloading or crash recovery.

The fixed offline training worker also records a failure-only local summary. It
classifies a bounded file-error message in memory and writes only known error
numbers, path length and cache-file categories to one exclusive file in the fresh
test cache. It does not save the message or path, read the reported file, retry
training, or change the original task result. Missing or malformed facts stay
unavailable. A long-path reproduction is a diagnostic clue, not proof that it
caused a real training failure. Actual training, private review, Save and reopen
still require a successful focused host journey.

For the fixed Tiny input and fresh-package test only, the worker creates one new
dataset-cache folder in that same run's short root. It binds the package, input
manifest and test case to the same run. It passes the supplier a fixed relative
path from the unchanged worker directory, so the supplier does not duplicate a
long absolute path in its lock filename. Existing folders, foreign identities
and aliased parents are refused. Other caches and legacy profiles retain their
original behavior. This is test isolation, not native custody or offload proof;
the real training journey still needs a passing result.

The same fixed Tiny mode can observe an exception from the app-owned dataset
loader. The delegate receives the same arguments and keeps its original result
or exception. Diagnostic failure cannot change that outcome. The local summary
contains only fixed exception labels, at most three causes, and at most sixteen
source-code identities and numeric line locations per cause. It does not read
exception text, arguments, filenames, code names or frame locals. Unknown types
and source functions stay unknown; truncation is explicit. The fixed exclusive
output is capped at 8 KiB. No supplier module or default profile is patched.

The fresh Tiny test child keeps its initial worker-directory admission. Before
loading the app or providers, it activates the same run's shorter working
directory and uses the dataset-cache name `d`. This avoids the supplier's
absolute lock-name duplication and unresolved parent-relative writer paths.
Exact run, package, input, cache and before/after directory checks are required.
A failed check or directory change stops before training, without retry or
fallback. Other profiles and the production worker keep their existing working
directories. These local checks do not establish native custody or race proof.

The LoRA training journey checks each model's declared format: `safetensors`
for its full-model input and `adapter-safetensors` for the saved adapter. Missing,
unsafe or swapped formats fail. The original workspace, task, private review,
explicit Save, reopen and cleanup checks remain. A coverage definition or a
partial successful run cannot replace a passing eight-step UI journey.

Coverage tests reuse historical Git bytes only within one test invocation. The
cache requires a full immutable commit ID and exact source path, bounds entries
and total bytes, and returns defensive copies. Working files are read freshly.
This removes repeated Git launches without changing the 45-second wrapper or
any source-integrity and negative checks.

### Launcher-aware shutdown checks

The Windows test observer can bind a known worker to its known test root through
at most two parent links. It holds read-only process handles, checks creation
order and liveness, and waits for the worker and intermediate launcher to exit.
The root remains an ancestry anchor and is observed separately when needed.
After native exit, a recycled process number is not treated as the old worker.
Numeric PID absence is checked only for the weaker legacy fixture path.
Unsupported APIs, layouts, rights, mismatched parents and incomplete frames deny
admission. The existing PID-only mode remains available to existing callers.

Desktop cleanup captures live worker handles before it closes the owned test
app. It preserves the actual immediate parent, including a Windows Python
launcher. An already-exited direct controlled fixture retains only the older
PID-absence check. That limited check is not a native ownership or security pass.
A missing live admission cannot fall back to that limited check. The public
report identifies `worker-admission` separately and retains at most 32 fixed
failure labels for the bounded four-worker cleanup; private errors stay private.

Focused tests use portable protocol/denial fixtures and fresh inert Windows
children. They do not load PyTorch, models, ComfyUI or the product app. These
checks establish the helper behavior only. Actual app and complete job-tree
shutdown, native offload protection and parent-roadmap qualification remain
separate. Full cross-roadmap testing remains deferred by the current user request.


### Image generation host journeys

The dedicated `playwright.image-host-desktop.config.ts` and
`playwright.image-host-thin.config.ts` collect two real-image cases each. Run one
host at a time. Execution requires `VISUAL_COMPOSER_IMAGE_HOST=1` and an explicit
qualification run ID. Prepare only already authorized local inputs under that
run's fixed `thin-runtime/runtime-installs/comfyui` root; the setup never installs,
repairs or downloads them. The fixed `thin-runtime/image-host-inputs.json` has
exactly `schemaVersion: image-host-input-manifest-v1`, `runId`,
`checkpointFileName`, `checkpointSha256`, `checkpointBytes` and `comfyCommitSha`.
The checkpoint basename ends in `.safetensors` and identifies a file under
`models/checkpoints`. The existing managed installation and its metadata must
match the official source and exact commit. A declaration or hash grants no
supplier trust, runtime readiness or launch authority. Missing inputs leave the
cases pending before packaging or app startup.

Each case requests one 256-by-256 image with one sampling step through the public
UI, observes the real task, decodes the PNG and reopens the unique saved artifact.
The recovery case also checks navigation and task identity after reload. Its
renderer clock control supplies no timing evidence. The fixed Server child
accepts one stdin shutdown command and acknowledges the canonical task drain and
persistence close before generic owned cleanup. Desktop reports only its observed
main-process exit; ComfyUI/model workers and full native job retirement remain
unqualified by that report. Neither definition construction nor synthetic helper
tests qualify an actual image, model quality, native security or parent roadmap.
Accepted model-accuracy results stay closed. Full host execution stays deferred
until the user-directed combined qualification campaign.


### Later named UI qualification campaign

The user has deferred this campaign until feature implementation is worked
through across the open roadmaps. The current definitions and focused tests do
not supply a full app pass. Five families still need four functional host-journey
groups: Settings public/secret/default changes, provider acquisition, model
search/save, and artifact backing/publication/local deletion. Their focused
variation tests stay useful; the missing functional host bodies stay pending.

Choose the matching host, case and trusted fixture composition below. The files
are under `dev-tools/scripts/qualification/visual-composer/e2e/`; each listed stem
ends in `.e2e.spec.ts`. Visual Composer means
`dev-tools/config/playwright.visual-composer.config.ts`; Managed Reference means
`dev-tools/config/playwright.managed-reference.config.ts` with its separately
owned database reference. The generic setup supplies a controlled Node runtime.
Provided-dataset, real OCR, training and image cases require their own declared
composition or dedicated setup; a generic selection does not supply those inputs.
The fixed native/operator admission and resource rules still govern each case.

| Current host files | Entry or selector | Required setup | Evidence after an actual pass |
| --- | --- | --- | --- |
| `packaged-desktop-visual-composer`; `thin-client-visual-composer` | Visual Composer; one declared project | Fresh isolated profile; controlled Foundation runtime | Canvas smoke, UI state and storage only |
| `packaged-desktop-browse`; `thin-client-browse` | Visual Composer; matching host | Fresh workspace and declared asset fixtures | Typed browse/authoring/publication and restart UI |
| `packaged-desktop-meaningful-systems`; `thin-client-meaningful-systems` | Visual Composer; matching host | Fresh workspace; meaningful multi-component system fixtures | Build, connect, save and reopen supported systems |
| `packaged-desktop-reference-performance`; `managed-reference-performance` | Visual Composer / Managed Reference respectively | Declared 1000/2500/10000 fixtures and named environment | Exact counts and declared UI observations; separate from inference |
| `managed-reference-browse` | Managed Reference | Separately owned authorized database reference | Managed browse/authoring boundary |
| `packaged-desktop-asset-experience`; `managed-reference-asset-experience` | Visual Composer / Managed Reference respectively | Owned asset fixtures and matching host/database | Layered asset experience and persistence |
| `packaged-desktop-owned-tasks`; `managed-reference-tasks` | Visual Composer / Managed Reference respectively | Declared task-family fixture and cache | Mounted task notices/actions; controlled fixture tier |
| `packaged-desktop-worker-recovery`; `managed-reference-owned-failure` | Matching host; explicit worker-failure-download case | Owned worker/cache/fault gate and confirmed cleanup | Actual owned failure/recovery; no unrelated native security pass |
| `packaged-desktop-cold-canvas` | Visual Composer; packaged Desktop | Fresh cold profiles; frozen named observation workload | Startup/render observations only |
| `packaged-desktop-pdf-preview` | Visual Composer; packaged Desktop | Fixed synthetic PDF and isolated storage | Rasterized PDF preview and saved bytes |
| `packaged-desktop-ingestion`; `thin-client-ingestion` | Visual Composer; matching host | Isolated file fixtures; website case also needs its declared authorized public HTTPS page | File/source lineage and preview; website is not provider import |
| `packaged-desktop-dataset-versions`; `thin-client-dataset-versions` | Explicit provided-dataset host composition | Existing approved Python and provided-dataset-host-launch-plan.mjs preflight | Dataset versions, saved rows and manual/source/RAG Context UI |
| `packaged-desktop-low-memory`; `thin-client-low-memory` | Controlled Node runtime; fixed `dataset-profile` scenario | Desktop sets the scenario in its launch; Thin requires `PYTHON_RUNTIME_QUALIFICATION_SCENARIO=dataset-profile` before its controlled Server starts | Synthetic denial/cancellation and UI persistence only; no real model, offload or native ownership qualification |
| `packaged-desktop-structured-output`; `thin-client-structured-output` | Declared structured-output-controls composition | Matching fixed capability and dataset fixture | Output controls and constrained-structure UI contract |
| `packaged-desktop-ocr`; `thin-client-ocr` | Declared real OCR composition | Approved installed Python/package/Windows OCR and bounded native/OCR preflight | Actual OCR and document UI; synthetic adapters alone cannot qualify OCR |
| `packaged-desktop-operational-ui`; `thin-client-operational-ui` | Visual Composer for ordinary operational cases; dedicated selectors below for extra cases | Fresh profile; explicit standard/native400 mode and required per-case inputs | Shell/runtime/Security/Notifications plus critical accessibility definitions; opening Settings is not save/readback coverage |

Four dedicated selectors reuse the operational files. They add no host-file
inventory entry:

| Selector | Cases | Required input and scope |
| --- | --- | --- |
| `playwright.review-site.config.ts` | Three `review site real browser` cases in the thin operational file | A verified running local review server. No app global setup, model or provider pass. |
| `playwright.training-host.config.ts` | The Desktop local adapter training/review/save/reopen case | Explicit opt-in, existing pinned approved offline model and installed dependencies. Missing readiness is pending; no installation or fresh accuracy trial. |
| `playwright.image-host-desktop.config.ts` | Desktop image create/register and task recovery | Explicit image opt-in and the fixed verified managed inputs described above. Main-only shutdown does not qualify image workers. |
| `playwright.image-host-thin.config.ts` | Thin image create/register and task recovery | The same fixed inputs, one host at a time, scoped test credentials and acknowledged owned Server shutdown. Full native job proof remains separate. |

Before actual execution, freeze current source, the exact expected case set,
profile, fixture/input identities and evidence tier. Collect only the intended
cases first. Missing inputs or conditional skips remain pending; they cannot
close a required row. Declarations grant no database, credential, provider,
publication, model-download or native-process authority. Use only already
approved inputs and destinations. Preserve failed and interrupted attempts.

Run one Playwright worker with no competing app, model, build or performance
workload. Keep the existing per-case deadlines, capture restrictions and owned
cleanup checks. Sensitive traces/capture stay disabled. UI status alone does not
prove process exit or native ownership; retain each declared physical check.
Read source and runtime setup together before choosing standard versus native400,
controlled versus real Python, or worker-failure variants. Current unsupported
combinations remain pending instead of gaining a new permission or bypass.

The named packaged/managed/dedicated tests remain explicit outside `test:all`.
After all implementation is worked through and the final campaign is due, run
the declared named cases and the roadmap's once-only `npm run test:all` boundary
plus affected documentation/architecture/build/package checks. Keep accepted
model-accuracy matrices closed. Actual host, provider, accessibility, performance,
native and final current-candidate qualification remain pending until their own
required evidence passes and is independently reviewed. See
`docs/diagnostics/ai-development-control-plane.md` for source support limits.

### Functional Settings host journeys

The two dedicated Settings selectors each collect two cases from the existing
Operational host specs. They test a public value and a synthetic token plus a
passive model default. The checks save, confirm readback, reload and clear the
values. A fresh or cleared model setting has an empty model ID and leaves device
and dtype at Runtime default. Save model default stays disabled until a model ID
is supplied. Runtime fallback selection is separate from the saved setting; this
test does not load a model. The Thin Client
case also fails one read after a real save, checks that further writes are disabled,
then uses Refresh settings to read the actual saved value.

For the later qualification campaign, set `VISUAL_COMPOSER_SETTINGS_HOST=1` and
use either `dev-tools/config/playwright.settings-host-desktop.config.ts` or
`dev-tools/config/playwright.settings-host-thin.config.ts`. Run one host at a time.
Use a new run ID. The setup refuses an existing run/profile, strips ambient
provider tokens and migration settings, and uses only synthetic credentials in
the isolated profile. No new model, provider publication or dependency download
is part of these cases. Screenshots, traces and video stay off.

The fixed Settings test credential adds Settings read/write and provider-credential
read/write scopes to the existing qualification scopes. It has no credential-use
or runtime-administration scope. The production route and organization policies
remain authoritative. A successful Settings check grants no provider authority.

The Server uses a fixed Settings-only stdin stop message and acknowledges only
after canonical task/listener/persistence draining. The shared finite shutdown
core preserves the image protocol. Desktop reports main-process exit separately;
background/model workers and complete job-tree retirement stay unqualified.
Missing opt-in is a pending test, not a pass. Focused fixtures and collection
do not qualify actual host execution; the full campaign remains deferred.


### Model reference host journeys

The `functional-host-ui` profile checks the isolated model-reference definitions
and borrows the existing model preload/HTTP and ownership regressions. It keeps
the Operational profile and its limits unchanged. Unknown, incomplete and
explicit generic test impact retains its checks.

The browser evidence reporter uses fixed descriptions when Playwright reports a
launch failure. It distinguishes a missing executable, denied access, an
unavailable profile directory, a timeout, an early close and an unknown cause.
The report keeps only those fixed descriptions for a startup failure. Other
errors in the same result can contain raw launcher text. A startup failure does
not prove an app defect or confirm that the browser and its profile retired.

The two named actual-host cases search the already approved small Qwen model,
save its reference, inspect details, reload and check a second workspace. They
never download weights or run inference/accuracy. Dedicated functional Desktop
and Thin configs use one worker, no retries and no capture. Setup requires both
`VISUAL_COMPOSER_FUNCTIONAL_HOST=1` and `VISUAL_COMPOSER_FUNCTIONAL_METADATA=1`;
these declarations do not grant new provider authority. Profiles are fresh and
strip ambient credentials. The managed credential adds only credential-use for
metadata lookup; it cannot write secrets or create repositories. Functional
Server shutdown drains background tasks before persistence. Desktop evidence
qualifies only its owned main process. Actual hosts, provider behavior, full
worker retirement and final combined qualification remain pending.


### Local artifact host journeys

The two dedicated `playwright.functional-artifact-*` configs select one Desktop
and two Thin Client cases. Future actual execution requires both
`VISUAL_COMPOSER_FUNCTIONAL_HOST=1` and
`VISUAL_COMPOSER_FUNCTIONAL_LOCAL_ARTIFACT=1`. Collection does not start a host.
The existing model cases still require their separate metadata opt-in.

These journeys upload a tiny useful inventory, check exact local bytes and
backing state, reload, cancel deletion, require the exact confirmation and
preserve another workspace's artifact. Desktop alone uses its Download control.
Its actual Electron launch enables downloads only for that fixed export case;
the functional model launch explicitly refuses them. Export reads are bounded
and checked against the known bytes, without retaining an extra saved file.

Logical keys may repeat across workspaces. The isolation read runs while the
second workspace is empty, before its own upload. Later deletion must preserve
its separately scoped content. This proves logical workspace behavior, not
hostile native races or physical shared-object ownership.

The controlled loopback Server keeps its original primary identity. A separate
fresh identity has only `artifact:read` and `workspace:read`. It first completes
an authenticated read, then receives the actual route refusal for missing
`artifact:write`. This is the existing development LAN-token enforcement path;
it grants no managed provider-use or LAN-TLS qualification. No provider secret,
publication or model is used. Identity setup checks only its newly created
synthetic store and uses bounded cooperative file guards, not native ownership
proof. Canonical owned shutdown and truthful main-only cleanup remain in force.

The finite `functional-host-ui` group adds the real HMAC/HTTP denial, byte-bound
and fixture tests and borrows existing artifact UI/storage regressions. Its
unknown and incomplete impact fallbacks and the Operational bounds are retained.
Provider import, real private publication, actual-host execution, full worker
retirement and the final combined campaign remain pending. Accepted model
accuracy stays closed.


### Provider source and private artifact UI journeys

The dedicated `playwright.functional-provider-*` configs define two Desktop
journeys and one Thin Client journey. They use actual app controls. No test
injects a provider success or enters a provider credential in a browser.
Collection and inactive setup read no credential and make no provider request.
The executing MJS loader uses the installed public `tsx/esm/api` entry. Its
synthetic proof also verifies the production token-file format and retirement.

Actual execution requires `VISUAL_COMPOSER_FUNCTIONAL_HOST=1`, the relevant
`VISUAL_COMPOSER_FUNCTIONAL_PROVIDER_SOURCE=1` or
`VISUAL_COMPOSER_FUNCTIONAL_PROVIDER_PUBLICATION=1`, and
`VISUAL_COMPOSER_FUNCTIONAL_PROVIDER_CONFIG` naming an explicit ignored test
manifest. Private cases reject mixed model/local-artifact flags. Thin Client
has a source journey; its product has no publication or export control.
The manifest records inputs; it grants no credential or publication authority.

The manifest has this structure. Replace every placeholder with a separately
prepared, authorized synthetic fixture before execution:

```json
{
  "schema_version": "functional-private-provider-v1",
  "repository": "OpenFinAL/ai-system-builder-test",
  "credential_file": ".local-codex/provider-test-inputs/credential.json",
  "source_file": {
    "path": "data/train-00000-of-00001.parquet",
    "revision": "<full immutable converted-Parquet commit>",
    "size_bytes": 1024,
    "sha256": "<exact 64-character content hash>",
    "localize": false
  }
}
```

The credential reference must identify an explicit test-only input with the
existing production `{ "token": "..." }` shape. The helper does not discover
or copy saved profiles, read ambient provider variables, migrate credentials,
or print the token, its suffix or its hash. Public planning omits the reference.
The source file must already exist in the supported converted-Parquet listing.
These tests do not create a dataset, request conversion or substitute a source.
The source declaration can be omitted for a publication-only run.

The source journey registers the exact selected immutable reference, checks
unavailable local content, reloads and checks workspace isolation. Registration
does not download bytes or create a raw/readable pair. `localize: true` adds a
separately authorized download capped at 4 KiB with exact-byte checks. Localized
catalog size can remain absent; a separate media-only read measures actual
bytes. Existing strict local-upload checks remain intact.

Publication uses only the existing authorized private repository, an absent
unique run path and tiny owned inventory. Repository creation stays unchecked.
A bounded Node-only read checks privacy before the UI action and again after it.
The local published backing records its actual `main` branch. A separate
authenticated immutable-commit read verifies the exact remote bytes. No remote
deletion, public visibility, blind write retry or new repository is permitted.
Reads refuse redirects, uncertain/private metadata, malformed UTF8 and response
overflow; request, stream and cleanup waits share the finite deadline.

Only a fresh opaque admission created before identity seeding can install the
test credential in the exact run/case production store. Desktop cleanup binds
the known launcher to the separately observed main PID, fresh canonical stop
report and acknowledgement. Server cleanup uses the actual owned shutdown
protocol. Uncertain stop or changed file identity retains the file and fails;
independent cleanup still runs. The operator input remains untouched. This is
cooperative test isolation, not secure erasure, Windows ACL/DPAPI protection,
hostile-race resistance, complete worker shutdown or managed OIDC qualification.

The finite `functional-host-ui` group includes the new contract, loader, file,
bounded-reader and actual source-oracle checks plus related existing provider
UI/use-case tests. The Operational bounds and generic unknown/incomplete
fallbacks are unchanged. Source construction, selected builds/types and named
collection do not qualify actual provider/app execution or the full campaign.
Accepted model accuracy remains closed. Final coverage linking is separate.

### Pure offload restart readiness checks

The `offload-restart-readiness` profile runs only the eleven pure Python
readiness and budget tests. It starts no model, native helper or provider.
Use `python dev-tools/helpers/run_focused_checks.py --profile offload-restart-readiness`
for this component. Its CLI plan is
`python dev-tools/scripts/qualification/offload_guarded_restart.py --plan`.
Unknown retained content keeps the full existing 12 GiB charge. Arithmetic and
serialized state grant no protection, journal authority or fresh lease. Actual
native protection, worker recovery and optional model qualification stay pending.
The existing outcome profiles and all unknown-impact checks remain unchanged.


### Qualification observation windows

The private Python `observe` API in
`dev-tools/scripts/qualification/observe_windows_process_exit.py` supports the
existing qualification controllers' exact execution windows. It accepts
630000, 690000, 930000, 990000, 1200000, 1230000, 1290000, 2430000 or 2490000 milliseconds,
in addition to short waits up to 30000 milliseconds. The separate 1200000-millisecond installed-generation wait has no added grace. The other windows combine the existing
600/900/1200/2400-second work limit with 30 seconds for retirement, or with
60 seconds for startup and 30 seconds for retirement. Other longer waits fail
before Windows process access. Boolean and non-integer values also fail.

The command-line interface has no timeout option and retains its 30-second
limit. The `observe_with_root` API also retains that limit. Both modes use only
held read-only process handles. The longer compatibility wait does not extend
the controller's execution, process, memory, disk or cleanup limits. An unknown
exit still fails. PID-only exit evidence does not prove a protected job tree,
staging protection or permission to restart offload work.

Run the focused observer test file for fake boundary checks and inert owned
Windows children. The native file-identity integration test additionally uses
the fixed installed compiler profile and new disposable synthetic fixtures.
Neither test runs model accuracy checks or qualifies a stable staging fence.


### Model-free Windows identity checks

The fixed `windows-file-identity` profile runs exactly the TypeScript protocol/
adapter unit file and Python native-builder denial unit file:

```text
python -B dev-tools/helpers/run_focused_checks.py --profile windows-file-identity
```

These tests use mocks and newly owned synthetic files. They do not compile or
run native code, load a model or qualify a file effect. The separate
`windows-model-file-identity.native.integration.test.ts` fixture builds only the
fixed installed MSVC14.42/SDK26100 profile, with no fetch or arbitrary compiler,
source or destination. Select the qualification Python through `PYTHON` before
that explicit controlled test. It uses new disposable roots, actual native exit
and source/tool/binary observations. Missing tooling remains unavailable.

Read-only identity cannot fence new child bytes or establish protected ownership,
production binary protection, stable storage accounting or offload recovery.
Existing broader profiles and generic fallback remain unchanged. Accepted model
accuracy and the deferred combined software campaign are outside this profile.


### Direct Windows dependency audits

The dependency checker preserves npm's inherited `npm_execpath` and the existing
Unix invocation. When started directly on Windows, it searches only a bounded
set of configured local absolute PATH entries. Native npm executable shims stay
supported. For a standard `npm.cmd` installation, it runs the adjacent installed
npm JavaScript CLI with the current Node executable, fixed arguments and
`shell: false`. It does not install tools or change package versions.

This follows [Node's documented Windows command-script behavior](https://nodejs.org/download/release/v24.21.0/docs/api/child_process.html#spawning-bat-and-cmd-files-on-windows).
Missing or incomplete tools still fail the check. The checker does not use a
shell or search relative or UNC PATH entries. The configured local toolchain remains trusted;
this lookup does not verify its supplier signature or provide a sandbox. Audit
JSON validation, accepted command exits, SBOM checks and the zero-advisory policy
are unchanged. Focused tests cover inherited CLI, spaces, native shims, Unix,
bounded lookup and denied paths. Direct invocation needs no manual npm-path edit:

```text
node dev-tools/scripts/security/check-dependency-security.mjs
```


### Native identity builder impact checks

A change to the fixed Windows identity builder now selects both its model-free
unit profile and the existing dependency audit in the control-plane check plan.
The unit profile does not replace the build-script audit required by `AGENTS.md`.
The impact rule adds only this exact source path; existing profile tests,
dependency paths and generic fallback stay unchanged. This selection does not
compile native code, start a model or qualify production file protection.


## Windows staging protection diagnostic

`python -B dev-tools/scripts/native/probe_windows_staging_protection.py --plan`
prints an effect-free plan. `--self-test` explicitly runs four model-free
controls on new, exclusively handle-created empty directories under the fixed
`artifacts/tmp` namespace: advisory directory notifications, permission-based
write denial, and a preopened security handle's permission change with both
mechanisms, plus refusal of a preopened folder writer. It accepts no caller
root, command, PID, ACL or privilege override.

The fixed `windows-staging-protection-probe` contributor profile runs only pure
unit tests. The native diagnostic is a separate explicit check, with fixed stage
codes and no paths, ACLs or private data in output. It restores exact original
permissions and removes only known empty created objects through their handles.
Unknown completion or unexpected content prevents cleanup and further cases.
This is cooperative disposable-fixture evidence, not hostile same-user isolation,
retained-tree protection, durable accounting, worker crash safety or offload
admission. See the [owning guide](../docs/operations/optional-low-memory-inference.md).


## Windows file and mapping protection diagnostic

`python -B dev-tools/scripts/native/probe_windows_file_protection.py --plan`
prints a plan without native effects. The explicit `--self-test` runs five
model-free checks on new private regular files of 4096 bytes. They test refusal
with an existing writer, writable section and writable view, then read-only
access with a waiting security change, plus refusal of a named data stream.
Anonymous mappings are not executable. A stream has at most 4096 bytes; a
synthetic fixture has at most 8192 data bytes in total.
The companion reuses the directory diagnostic's native identity, private
creation, exact permission restoration and bounded process lifetime.

The `windows-file-protection-probe` profile runs only pure unit tests. This shared-code change
runs both the file and existing directory pure profiles. Native checks
remain separate explicit actions; there is no path, PID, command or size input.
Unconfirmed mapping, thread, IO or cleanup stops the test. Only newly created
objects can be removed, through held handles and without recursion. Reports
contain fixed phases and numeric codes, with no paths or permission contents.

This diagnostic does not qualify retained or inherited files, alternate streams,
full trees, durable accounting, worker crashes or production offload. It does
not grant restart admission or roadmap acceptance. See the
[owning guide](../docs/operations/optional-low-memory-inference.md).


### Stream and folder-writer admission

The existing pure file and directory profiles also test bounded stream metadata,
preopened folder-writer refusal and post-grant checks. The fixed stream control
creates `probe.bin:probe-stream:$DATA` only on its new private seed. Its held
creator denies delete sharing, so the seed cannot be replaced while that stream
is created. No caller can supply a stream name or path. Named streams are refusal
controls; positive protection is limited to unnamed data.

Native stream metadata uses a fixed aligned 64 KiB buffer and at most 16 records.
Malformed offsets, duplicate names, oversized or invalid entries fail closed.
Actual names are never reported and payloads are never read. Unknown streams or
sizes prevent cleanup. A live guard remains held after a failed post-grant check
until its caller confirms retirement. Default and plan modes remain effect-free.


## Windows owned-job diagnostic

`python -B dev-tools/scripts/native/probe_windows_owned_job.py --plan` prints an
effect-free plan. An explicit `--self-test` starts one new inert Python process
at a time, with no model or Torch import. The two cases test a stop event and
closing the last job handle. Each requires actual readiness, native process exit
and confirmed cleanup. A stop request alone cannot pass. A worker that exits
by itself with a success, timeout or error code cannot qualify the job-close
case. Its fallback timeout is outside the diagnostic watchdog window.

The fixed job has a 512 MiB process/job commit ceiling and one active process.
This ceiling is not an upfront allocation or a change to model memory admission.
The helper reuses ABI shapes from the existing qualification memory helper but
does not call or change its 2 GiB policy. It uses the actual current runtime image
reported by Windows, avoiding a virtual-environment launcher's extra process.
The child has a fixed isolated-stdlib program, two explicitly inherited unnamed
events, and a minimal OS-derived environment with no provider credentials.

Creation uses a suspended process and atomic JOB_LIST plus HANDLE_LIST. The job
handle is not inherited, and there is no AssignProcess fallback. Membership,
limits and counts are read back before resume. Failure cleanup can stop only
the new process acknowledged by that creation. Unknown ownership or native
lifetime stops cleanup and retains references until the diagnostic exits.
The `windows-owned-job-probe` profile runs pure mocked unit tests only.

No caller can supply a command, executable, path, PID or memory ceiling. Closing
a job handle is not an actual guardian-process crash or proof of file-fence
ordering. Existing/inherited staging, protected accounting, production worker
integration, actual offload and parent qualification remain pending.

Failed process-count checks keep the observed total, active and limit-terminated
counts for each fixed phase. These numeric diagnostics do not relax the one-worker
requirement or qualify an unconfirmed shutdown or cleanup.

The fixed event-only worker uses `DETACHED_PROCESS`. It does not inherit or
allocate a console. There is no hidden-console or larger-process-limit fallback.
The memory, ownership, native-exit and cleanup requirements remain the same.


## Guarded folder inventory diagnostic

`python -B dev-tools/scripts/native/probe_windows_guarded_inventory.py --plan`
prints an effect-free plan. Explicit `--self-test` uses only new private flat
folders, one 4096-byte file and an optional additional empty file. It never
reads retained staging or starts a model or worker. There are no path, PID,
command or limit overrides.

The reader parses aligned 64 KiB directory metadata pages. A scan can read at
most four pages and 32 records. Classes 20 and 19 restart and continue the scan.
Only an explicit clean `ERROR_NO_MORE_FILES` completes it. Partial pages,
duplicate names or identities, unsupported metadata and ambiguous completion
fail. Names and native IDs stay internal; reports contain scalar counts only.

Two equal complete scans must match the known created identities and sizes
while root and file guards stay unbroken. The extra-file case must refuse the
one-file expected inventory even though both fixture objects are known owned.
Unknown content or lifetime denies cleanup. Known cleanup retires child guards
and then the parent guard before child deletion, with the private DACL retained
until its existing exact-handle cleanup. No recursive path cleanup is used.

The `windows-guarded-inventory-probe` profile runs mocked pure tests only. Native
controls require separate source safety review and explicit execution. This is
flat fixture metadata, not recursive tree protection, whole physical disk usage,
a protected journal, crash ordering, real offload or a staging capability.
The 12 GiB unknown charge, model guards and application denials stay unchanged.


## Nested guarded-folder composition diagnostic

`python -B dev-tools/scripts/native/probe_windows_guarded_tree.py --plan` prints
an effect-free plan. Explicit `--self-test` uses only one new two-level fixture
per case: two folders, three files and 4096 data bytes. Two empty files have the
same leaf name in different folders. No path, PID, command or limit override
exists; no model or worker starts.

The nested-directory control borrows its parent handle and never closes it.
Creation must acknowledge a new object; unknown returns, alias handles or
lifetimes prevent cleanup. All permission changes precede all guards. Shared
close failures mark the native adapter uncertain, and failed setup prevents
cleanup or retries.

Both directory listings must complete twice under every root, nested and file
guard. Final guard checks follow all metadata reads. IDs, volume, sizes and
parent membership must match the known created tree; unknown entries are not
opened or followed. The refusal case swaps expected same-name file identities
and must fail the parent-specific comparison. This is a software comparison
refusal after native observation, not a foreign filesystem operation.

Cleanup retires file guards, then nested and root guards, before child deletion.
It removes only exact known objects and confirms that the borrowed parent is
still open before root cleanup. There is no recursive path deletion.
The `windows-guarded-tree-probe` profile runs mocked pure tests only; native
effects need separate source preflight and explicit execution.

This fixed two-level composition is not arbitrary recursive/existing/inherited
tree protection, physical disk accounting, a protected journal, guardian crash
ordering, actual offload or parent qualification. Original guards and the
unknown retained 12 GiB charge remain unchanged.

Failures report only a fixed guard role and setup/inventory checkpoint. Each
already acquired guard is checked after the next setup operation; any break
stops immediately and preserves the failed fixture. The initial failed run
remains historical evidence, without an inferred cause or cleanup pass.


## Uncertain native handle closure

The shared Windows diagnostic close operation retains its native adapter and
exact handle before the operating-system call. A failed or interrupted result
marks the adapter uncertain. Later close attempts stop before native dispatch.
Only acknowledged success retires the temporary reference. No stale handle is
retried after an unknown outcome.

File creator closure also retains its fixture before calling the adapter. An
unknown return or interruption marks both local and shared lifetime uncertain.
It preserves the primary error and prevents cleanup or retry. A known successful
close clears the creator and remains idempotent. Finalization interruptions keep
the stronger denial.

The focused regressions use mocks for failures and successful close paths, then
reuse the existing file, folder, inventory and nested-tree checks. They inject no
real failed handle, start no worker/model and inspect no failed or retained tree.
These helper guarantees do not qualify production protection, durable accounting,
guardian ordering, guarded restart or another roadmap.


## Current model-quality scheduling

The existing `run-model-tests.cmd --all-blocked --plan-only` path reports the
accepted 30% small-model and 80% larger-model quality references. It schedules no
quality cohorts, creates no evidence directory and acquires no model lock. Old
run/restart forms cannot reopen that accepted work. Completed declared roadmap
owners remain visible as history, while real resource/native/provider/host work
stays pending. Unknown owners, missing criteria or contradictory records refuse
effects with fixed messages. No accepted quality is rescored.

The current public dispatcher never invokes the private historical quality entry.
Its old 22/23 arithmetic and protocol functions remain for archived compatibility
checks. The `model-qualification-scheduling` profile runs the fixed model-free
Python test file and preserves unknown, explicit and incomplete coverage fallback.
It grants no native capability, new resource/quality result or parent closure.
Unrelated explicit standalone diagnostics and the launcher forwarding stay intact.


## Guarded offload resource entry

`python -B dev-tools/scripts/qualification/run_offload_resource_qualification.py
--plan` identifies the separate quality record and the pending private lifecycle
gate. Keep the command on one line. It starts no model/process, reads no archived
outputs or retained staging, writes no evidence directory and grants no native
or parent qualification. Without `--plan` it reports pending and exits3. Unsupported
arguments or unexpected gate failures refuse with fixed safe copy. Accepted accuracy
is never rescheduled.

The fixed `offload-resource-lifecycle` profile runs eleven model-free files for the
real guarded lease/loader/cache, ordinary compatibility and resource entry. Native
backend, protected journal, owned-worker retirement and actual resource delivery
remain pending. Unknown or explicitly generic impact keeps normal test fallback.


## Fresh Windows staging feature checks

`offload-resource-lifecycle` includes eleven fixed model-free files. The new Core
and concrete backend tests use synthetic native, journal and standalone-worker
facts through the real guarded lease. They do not start a model or native worker.
Unknown, incomplete and explicit generic impact keeps its fallback checks.

`python -B dev-tools/scripts/qualification/qualify_windows_offload_core.py --plan`
prints remaining native checks. Default exits3 with pending status. Imported
calls cannot execute native fixtures. The explicit isolated standalone native
mode requires separate reviewed execution and accepts no root, command, budget,
PID or proof. Existing/inherited
tree, protected journal, owned-worker/crash, model resources and the final combined
campaign remain separate. Accepted accuracy stays closed.


The declaration includes the still-missing finite native execution owner.
Preparation and dispatch refuse its absence. Source tests qualify canonical
owner/callback admission and the late-break cancellation refusal, not a native
deadline or physical cleanup. Microsoft documents the distinct cancellation
outcomes in [CancelIoEx](https://learn.microsoft.com/en-us/windows/win32/api/ioapiset/nf-ioapiset-cancelioex)
and the pending operation in [FSCTL_REQUEST_OPLOCK](https://learn.microsoft.com/en-us/windows/win32/api/winioctl/ni-winioctl-fsctl_request_oplock).
The output-slot event API is [NtCreateEvent](https://learn.microsoft.com/en-us/windows-hardware/drivers/ddi/ntifs/nf-ntifs-zwcreateevent).


## Isolated fresh staging component qualification

`windows_offload_core_fixture.py` supports four fixed standalone cases: an actual
timer-delivery/exit control, empty stage, one two-byte index and fresh namespace
collision refusal. No model or existing fixture is read. The eleven-file portable
profile executes synthetic controller/ABI tests only. `--plan`, default and
imported entry calls cannot start this runner. Actual execution requires separate
review of the exact source and effect plan, then direct base Python with
`-I -S -B` from the repository root and `--native` on the qualification entry.

The parent creates one suspended child at a time, with atomic Job membership,
512 MiB process/Job commit ceilings and an active-process limit of one. These are
inert component-test limits, not allocations or model policy. Only ready/dispatch
events and its preopened bounded report handle are inherited; the Job is not.
Actual native exit, active-zero, limit/membership readback, strict source-bound
report and parent handle retirement precede acceptance. Failure stops later
cases. Tiny evidence and uncertain failed fixtures are retained; there is no
recursive cleanup or model staging credit.

A one-shot native timer covers the fixed 120-second diagnostic budget, including
final output. The separate short control must observe actual timer-caused child
exit. Timer configuration alone is insufficient. The Python callback requires the
GIL and host scheduling; this does not qualify suspend or indefinitely stuck
kernel I/O. The timer and all callbacks/output slots remain strongly held until
this exact diagnostic process exits. No thread-start/join watchdog, undrained
pipe or caller-selected process target is used. The source result does not supply
a production finite owner, durable journal, worker/crash proof or parent pass.


The standalone entry and child bootstrap compile the exact bounded source
buffer rather than reading a bytecode cache. The real Core loader checks that
buffer's hash before execution and checks source identity afterward. The local
Job ABI definitions reuse the fixed native probe design without importing its
transitive loaders. Installed runtime bindings include the base image, DLL,
selected standard-library source and any existing caches for those modules;
they are cooperative installation bindings, not hostile same-user isolation.


### Correct per-child timer reporting

Native report version 2 requires acknowledged timer configuration in every
successful child case. The producer writes that fact only after `arm_deadline`
returns with the exact confirmed state. False or unknown configuration stops
before Core operations and cannot satisfy the strict report oracle. The new
fixed diagnostic output namespace is `windows-offload-core-native-v2`.

Version 1 incorrectly left this field false for Core cases despite arming their
timers. Preserve those original reports. Their separately reviewed timer-control
exit, empty/index cleanup and collision-refusal observations remain limited
history; the erroneous Core-case timer field is excluded from qualification.
Do not read version 1 as version 2 or infer missing Core-case timers from that
old field. The source correction alone is not a new native run. Configured
timers never replace actual callback delivery, exit or cleanup observations.


## Protected journal feature checks

The existing `offload-resource-lifecycle` profile retains its eight earlier
files and adds `test_windows_offload_journal.py`. Its exact new source/test
rules retain unknown, incomplete and explicitly requested generic coverage.
The real journal, Core binding and backend/lease are exercised with explicit
synthetic domain/fence/IO/finite/worker facts. No Windows fixture, provider, model
or old cache is started/read by this portable profile.

The journal has real typed file creation, write/completion/flush/readback and
retirement code with independent native custody. It requires actual shared
accounting, mutable protection and finite execution producers; none is supplied
by numeric fixtures or parsed records. Default runtime admission stays denied.
Five fixed frames and the128KiB journal reservation stay within unchanged12GiB;
unknown old usage still prevents even bootstrap. Actual native protection,
worker/crash and offload resources remain pending. Earlier schema2 Core evidence
is stored in `docs/operations/windows-offload-component-qualification.json` and
does not qualify this later source. Accepted accuracy/OCR stay closed.

The relevant controller/HTTP checks need the host's permitted loopback execution
environment on a restricted workstation. Preserve any failed sandbox receipt;
use a narrow same-source HTTP diagnostic to establish the environment problem,
then rerun the unchanged source-bound checks through the documented host route.
Do not weaken network/host security controls or relabel the failed receipt.
The combined software/system campaign remains deferred until feature catch-up.


### Small Windows journal API diagnostic

The dedicated `qualify_windows_offload_journal.py --plan` entry is effect-free.
Default execution reports pending and exits3. Imported native calls and arbitrary
paths, commands, profiles, limits or proof flags are refused. Actual execution
requires a separate review of the exact committed source and effect plan.

The diagnostic reuses the Core runner's Job, source-buffer loader, timer and
parent/child handshake through a separate immutable code-owned profile. The old
four-case Core entry and schema2 reports retain their meaning. Journal reports
have their own schema and namespace. Source checks append two files to the
eleven-file lifecycle profile; they start no actual native case or model.

The new cases are a three-second timer control, five 512-byte native frame writes
with flush and exact readback plus eight repeated reads, and a final collision
with a namespace created by that same case. Keep the one-child 512 MiB committed
memory ceiling,120-second total and4,096 API-call bound. These are ceilings for
inert tests, not upfront allocations or a model hard-cap policy. Timer delivery
still has the existing GIL, scheduler, suspend and stuck-kernel limitations.

A retained fixture owner drives the real journal API and base read-handle path.
It creates no production domain or journal lease. Post-call predicates and
bookkeeping failures keep the exact owner; uncertain API state permits no retry
or cleanup. API IO/guard/handle retirement is separate from child exit and parent
retirement. Successful handle closure intentionally leaves the small journal
history; it grants no disk credit. Actual shared accounting, stable mutation
protection, production execution, worker/retained recovery and model-resource
qualification remain pending. Accepted model accuracy and OCR stay closed.

Report IRP counts cover data reads and writes. Guard retirement is recorded
separately. API-call counts cover dispatched adapter calls; the retained
controller has its own unchanged call bound.


### Persistent read-session source tests

The fixed `offload-resource-lifecycle` profile now contains fifteen model-free
test files. Its two execution files exercise the concrete CRT/controller,
child-local Core/port, timer and strict protocol with synthetic ABI replies.
The four exact source/test routes preserve generic checks for unknown or
incomplete coverage. No native case, model, OCR or accuracy run is implicit.

The private runtime source exposes no ordinary CLI or production factory. Native
execution needs a later exact committed-source effect review and result review.
The one-process 512 MiB Job applies only to the model-free child. Its per-operation
120-second budget is not an idle lifetime or a model runtime expectation. Parent
normal/terminal native records have separate preallocated bounds. Production
shared accounting, stable mutation protection, model-worker/retained recovery and
resource checks stay pending. Keep full suites for the later shared campaign.

## Historical fixed journal mutation-test definition (v2)

The version 2 declaration describes the earlier fixed journal test definition.
It retains the earlier timer, journal read/write and namespace-collision cases,
and adds `journal-mutation-denied`. Version 1 results remain historical evidence;
they do not satisfy this added case. The Core and unused-read profiles are unchanged.

The added case closes the original writer and its guards before opening fresh
read-only handles with all sharing allowed. It checks the original object IDs,
owner, permissions, bytes, size and sole data stream. Fourteen fixed access
requests separately test file writes, deletion, permission changes, new children,
an extra stream and the parent folder's delete-child right. Only exact native
access denied qualifies. Sharing conflicts and unexpected grants fail the check.
The resize attempt is a separate read-only-handle control. It requires return 0
and Windows error 5, and supplies no independent permission proof. The parent
check runs last; an unexpected grant retains its handle slot and stops the case.
No delete, rename or parent-permission change is attempted.

Original API, probe API and controller custody stay separate. Failure output
includes bounded probe labels, return codes, resize error and retained-handle
counts. The limits remain 120 seconds overall, a three-second timer control,
one inert child capped at 512 MiB, 4,096 API call records per owner and 16,384
controller call records. The child cap does not change model admission or memory
policy. Source tests do not execute this Native case. A committed source review
and a separate one-shot effect review are required before an actual run.

## Current owned-parent journal definition (v3)

`qualify_windows_offload_journal.py --plan` now declares version 3. The four fixed
cases are deadline control, journal roundtrip, fresh-parent collision and competing
mutation denial. Version 1 and 2 results retain their original meaning. Version 2's
namespace-delete grant remains a genuine failed finding, not a new pass.

The actual Journal producer creates a private immediate parent and fixed children,
then seals all three before writing. Original creator handles retire before the
fresh share7 competitor opens parent, namespace and ledger. Readback binds all
three original identities and owner/security values. Parent delete-child probes
now target that actual immediate parent. Namespace inventory uses its new parent
identity. Exact C0000022/null-output denial and the separate resize0/error5 control
remain required; a sharing conflict or unexpected grant still stops the case.

Two creation records and three protection records are fixed source bounds, not
caller options. The one-child 512 MiB inert ceiling, 120-second owner, three-second
timer control, 4,096 API and 16,384 controller call-record limits stay unchanged.
No model or accuracy check runs from this source definition. A separate committed
source and one-shot effect review must precede Windows execution. Ancestor/anchor,
guardian/crash, shared accounting and actual offload qualification remain pending.

## Owned read-session failure qualification

`qualification/qualify_windows_offload_read_session.py --plan` is effect-free.
The separately reviewed isolated `--native` entry creates only a new empty test
cache and the real model-free reader. It checks a stalled IPC response and an
owned child exit. Fault controls target only original newly owned handles; there
are no caller paths, PIDs, commands, limits or runtime fault controls. The real
reader remains the sole child under its unchanged 512 MiB Job. A fixed 120-second
wrapper timer retains callback custody through self-exit; delivery still needs
the Python GIL and host scheduling. The parent has no hard memory ceiling.

Cancellation requires an actual nonzero request and settled original ReadFile
error 995, followed by real caller/controller/reaper/child exit, an empty Job and
every original close. Error 109 is a separate child-exit result. Not-found, normal
completion, a timed wait or cancellation acknowledgement alone cannot pass the
cancellation check. No model, accuracy, OCR, old staging or full-system test runs.
Global accounting, retained restart, model workers, indefinitely hung kernel calls
and actual model resources remain separate qualification.

## Safe-weight supplier boundary tests

The `offload-resource-lifecycle` profile contains twenty fixed model-free files,
including `qualification/tests/test_offload_supplier_boundary.py`. This suite
reuses only the fake loader harness. It checks the omitted supplier folder, strict
in-memory index validation, positive owned staging and guarded-readiness denial.

The profile also includes the inert original-inventory binding tests. They
check structure, original-object/immutable-fact drift and safe denial without
opening files, loading models or issuing native/budget authority. Actual held
source bytes and native/source-owner qualification remain separate.

`test_bounded_model_loader_native.py` is an explicit controlled fixture. Default,
exact and profile focused selection refuse to execute it. Source changes to the
fixture select the ordinary lifecycle checks without importing model libraries.
A separately reviewed fixed offline run may check its tiny CPU supplier fixture;
it does not repeat model accuracy or qualify production resources or recovery.

## Explicit native model tests

Ordinary profiles must not collect either the dedicated native loader fixture or
the older mixed loader module. Both filenames are controlled. The fake supplier
suite retains all nineteen legacy pure cases: five generation limits, nine fake
loader boundaries and five alias/shape denials. It selects the pure methods
explicitly and cannot inherit the two native/Accelerate methods.

The functionality-outcomes profile uses this fake suite and keeps both original
modules as source/evidence triggers. Registry and command-planning tests enforce
this split without running generated commands. Actual native compatibility still
requires its separately reviewed bounded execution. Existing accepted accuracy
results and pending production/resource qualification are unchanged.

### Diagnose a training task after it starts

A failed training UI journey can read its already-accepted task through the
existing Desktop status bridge before owned shutdown. The observer keeps the
exact task and workspace context. A fixed two-second controller deadline covers
the optional read and report write. The renderer also bounds its IPC wait. Both
timers retire, and a late read cannot publish after the controller retires.
The read keeps its normal application bookkeeping. The observer records only a
closed status, stage, error code and error type. It copies no task ID, message, prompt, path, log or model metadata.
A running task, a failed task and a completed task remain distinct observations.
None of these observations changes the failed UI phase into a pass.

The observer runs only after a failed journey with a consumed task ID. Successful
journeys retain their eight phases and two original success attachments. A read
failure records unavailable evidence. A report failure keeps the safe original
phase failure and a fixed secondary error; owned shutdown still runs.

The Operational profile borrows the existing fake-only worker training test.
It now has 83 fixed test files and 193 source references. Its 76 automatic source
triggers, limits and unknown, incomplete or explicit generic fallbacks stay intact.
Worker-only changes retain generic selection. No ordinary check imports a real
model for this addition. The actual training cause remains pending a separately
reviewed current package and Desktop journey. Accepted accuracy and OCR remain closed.

### Training dataset fixture storage

The input-only training fixture writes dataset files in the `artifacts` folder
below its owned Desktop data root. This matches the real Desktop main composition.
The catalog and primary bindings use the same storage root and organization store.
No task, result or trained adapter is seeded.

The training launch-plan suite reads both exact JSONL inputs and their primary
bindings through the actual filesystem and shared document adapters. It checks
byte limits and that training refuses another workspace before reading bytes or
dispatching a task. The old root reproduced visible records with missing files.
This model-free setup regression does not qualify the actual Desktop journey.
Completed accuracy and OCR checks stay closed. Full-system testing stays deferred.

### Tiny generated input for the Desktop training test

The training profile also accepts a separate `generated-tiny-qwen2-v1` input.
It uses a locally generated, seeded Qwen2 model and a WordLevel tokenizer. This
input has its own test identity and the `unknown` provider. It is not the
authorized Qwen 0.5B model and does not measure answer quality.

The trusted test plan must declare a fresh
`.local-codex/training-inputs/tiny-<UUID>/input.json` and its SHA-256 through
`VISUAL_COMPOSER_TRAINING_INPUT_SHA256`. The fixed prerequisite helper inspects
exactly six bounded input files and checks their hashes, configuration and
generator identity. Inspection imports no model library. It rejects old, partial,
changed or extra files. Input creation never overwrites or removes an old slot.
A real creation or app run still needs its own reviewed, owned native test plan.
The ordinary source checks do not create a model or start an application.

The generated profile fixes CUDA visibility to device 0 and hides HIP devices;
it retains the production backend probes and makes no CPU portability claim.
It uses the unchanged real training task, one optimizer step and the public
private-review, explicit Save and reopen journey. It seeds only inputs, not task
results or a trained adapter. Reports identify the input profile. A successful
tiny journey proves software behavior only. Native ownership, real model
resource limits, accuracy and parent-roadmap qualification remain separate.
The original approved-model admission and device behavior are unchanged.

### Completed contributor-work storage

The control plane can archive exact completed local work objects through
`archive-completed --from .local-codex/<request>.json`. The request names work IDs,
the expected revision and full logical-state digest, and a bounded authority
reference. It accepts no execution path, command, quota or bootstrap override.
Active, pending, claimed, changed or missing records are refused.

Archival preserves every work ID, event, receipt, review and completion value.
Content-addressed objects publish before journaled references. The logical
`Records.load()` API stays unchanged; a physical envelope has its own integrity
digest. Individual JSON documents and journals retain their 8 MiB limit. Archive
input and immutable receipt input share a 128 MiB total and 2,048-object limit;
full loading reads at most 8 MiB of hot input plus 128 MiB of history input.
This is an input-size bound,
not a claim about measured process memory. No model or runtime limit changes.

A full store cannot register its own repair. Such recovery needs an explicit
owned bootstrap plan, original source/store/index backups, an exclusive marker,
isolated tests and independent source review before a separately reviewed
one-use migration. It must then register genuine normal work with the original
before-source provenance and run current checks and separate review. A bootstrap
marker coordinates cooperative work; it is not a normal claim or approval.

## Fixed original-source Windows qualification

The ordinary `offload-resource-lifecycle` profile contains twenty fixed model-free
test files. It adds `test_windows_offload_sources_fixture.py`; the new entry and
fixture are source triggers, never ordinary Native test commands. Default and
`--plan` only print declarations:

```sh
python -B dev-tools/scripts/qualification/qualify_windows_offload_sources.py --plan
```

Actual `--native` requires separate committed-source and effect review, the exact
base interpreter under `-I -S -B`, the repository working directory and the fixed
entry. It creates only new synthetic inputs. The fixed cases prove deadline
exit, completed held-file hashes and unused close, or exact changed-hash denial.
An access/setup/read failure cannot count as the changed-hash result. No model,
accuracy, OCR, old staging or whole-system suite runs.

SOURCE uses one physical table of 16,384 original dispatch rows, with 64 terminal
rows inside that total. Before SourceAPI construction, engine work reserves 256
normal rows and 16 terminal rows; source prepare, one live check and unused close
reserve disjoint rows from the same table. For A ancestors and four files with
five reads, source normal debt is 6A+126 and close debt is A+21; A must fit the
shared terminal tail. The existing 120-second deadline and 512 MiB child ceiling
remain. This is a ceiling, not upfront RAM allocation or a model policy.

Original DLL/scalar replies, errors, buffers, IOSBs and guard requests are retained
separately from mutable observations. Pure per-call checks issue no hidden file
or Job queries. An exit intent or cancel request supplies no retirement ACK; the
original parent must observe process exit and an empty Job. Existing profiles
and runtime IPC stay unchanged. Source tests grant no production, shared-disk,
worker/restart, model-resource or parent-roadmap qualification.

### Original reader and private mapping diagnostic

The SOURCE v2 definition adds one fixed reader case in a new run namespace;
existing v1 evidence keeps its original scope. Before SourceAPI construction,
the reader graph reserves 16 normal rows and binds the engine's existing four
safety rows. Its 12 actual normal calls debit that reader reservation. Exactly
three terminal calls debit the original safety reservation; no second terminal
pool, refund or reset exists.

The case opens only the fresh `model.safetensors` for read access. It checks
noninheritance, disk type, file attributes, original volume/file identity and
size. A write-open probe must return the exact sharing error 32. It never writes
to the source file. The fixed unnamed, nonexecutable `PAGE_WRITECOPY` section
uses a 64 KiB `FILE_MAP_COPY` view. Its entire view counts as commit, even though
only one private byte changes. Each byte access checks the original returned
pointer, slot, generation, live state and range. Unmap, section close and reader
close must finish in that order before Source unused retirement. The four exact
fresh files must retain their original identities and hashes.

These definitions and synthetic tests do not claim an actual Windows v2 pass,
supplier compatibility, production source borrowing or safe optional-file
discovery. Those results need their own current evidence. Existing guards,
other profiles, limits and accepted model accuracy/OCR remain unchanged.

### Windows timestamps in source verification

SOURCE v2 compares five facts across named and opened observations: device,
file ID, size, modification time and explicit `st_birthtime_ns`. Creation time
must be available and valid. CPython 3.12 Windows `stat`/`lstat` put creation time
in deprecated `ctime`; `fstat` can report metadata-change time there. Comparing
those `ctime` values can reject an unchanged file. The pinned implementation is
documented in [CPython stat conversion](https://github.com/python/cpython/blob/v3.12.8/Modules/posixmodule.c)
and [file information conversion](https://github.com/python/cpython/blob/v3.12.8/Python/fileutils.c).

Keep ordinary-file, single-link, reparse, original-guard, before/open/after
identity and hash checks. Completed source preparation and reader operations
are reported before subsequent verification; unchanged bytes and Source unused
retirement require their own success. Closed failure-stage codes identify root,
identity, content and after-read failures without paths or raw error text.
The first v2 trial remains failed. A corrected source checkpoint does not grant
a new Native attempt, production borrowing or parent qualification.


### Discovery-free model input checks

The `offload-resource-lifecycle` profile now contains twenty-one model-free test
files. Its explicit new input test covers admitted single/sharded checkpoint
maps, token metadata precedence, generation defaults and integrated fake loads
with outer model resolution, network and temporary supplier writes denied.
The routing covers both the private input adapter and its test. Generic fallback
for unknown source paths remains enabled. The native-capable loader test files
remain excluded from ordinary discovery; tiny actual-supplier compatibility is
a separate controlled check. Do not rerun accepted model accuracy or OCR.

The shared worker README no longer selects unrelated semantic-curation feature
tests by itself. Documentation and ordinary fallback coverage remain. Both the
actual semantic-curation source and its test still select their original profile;
a focused routing regression checks this distinction.

### Runtime-owned shared Source rows

The closed Source diagnostic consumes the pure runtime-owned physical row
mechanism in `modules/adapters/runtime/python/worker/tasks/windows_offload_source_ledger.py`.
The fixed source manifest includes that exact module; hash-checked source-buffer
loading still avoids stale bytecode. The diagnostic retains its concrete actor
and native Job/timer/thread/source/ABI/retirement checks. Other fixture profiles
retain their cases and behavior; their fixed source graph now includes the pure
shared module. The original v1 runtime wire and model-free budgets are unchanged.

The 21-file lifecycle profile remains model-free. Its Source tests exercise the
real diagnostic consumer and the shared base denial/redaction paths. Routing
checks cover the new source and missing-declaration fallback. Source refactoring
is not current Native, model, restart or parent qualification. Keep physical
execution behind a separately reviewed committed-source effect plan. Do not
rerun accepted model accuracy/OCR or the deferred shared full-software campaign.

### Fixed Source runtime session check

`qualify_windows_offload_source_session.py --plan` is inert. Its separate native
entry requires the base Windows interpreter with `-I -S -B`; imported calls and
arbitrary paths, limits or commands are refused. The fixed collector loads checked
source buffers, creates four tiny synthetic input files and launches only the
private source-only runtime. An original-handle watchdog is active before the
inherited dispatch event is signaled. It retains partial setup and output-reader
state. Evidence includes bounded stream hashes and byte counts, safe failure
stages and exact cleanup progress; raw stream text is not persisted.

Ordinary `offload-resource-lifecycle` checks now contain 25 model-free files.
They do not run this native entry, import model frameworks or repeat accepted
model accuracy/OCR. Source/fixture/routing tests cover the closed manifests,
source-buffer loading, sequencing, finite shared rows, timer ownership, watchdog
failures, ready-file publication and cleanup reporting. Native execution requires
a separately reviewed effect plan for the committed source. Collected evidence
still needs review and never completes its parent roadmap automatically.

### Source launch-count correction

The first owned Windows Source trial retired its whole Job and completed its
inner file-checking sequence, but the outer total was four rather than the
required three. The trial remains failed; the extra process is unidentified.
The [partial evidence](../docs/operations/windows-offload-source-runtime-session-qualification.json)
retains actual source, runtime, tool and audit hashes without granting Native or
parent completion.

Only the Source qualifier's parent Popen now uses DETACHED_PROCESS. It retains
the fixed image, isolated arguments, explicit event/stdio inheritance and all
original ownership checks. It enables no breakaway and changes neither legacy IO
nor the inner-child form. A fake-process regression reaches the real collector
launch and confirms these arguments before any process exists. A fresh separately
reviewed Source trial is still required; the expected total stays three. No model
accuracy, OCR or full-software suite is rerun for this source correction.

### Settings qualifier loopback listener

The dedicated Settings test Server listens only on `127.0.0.1`, including
its initial bootstrap before token enforcement. An occupied port or failed
listen rejects startup; there is no alternate address. Existing token enforcement
and canonical task, listener and persistence shutdown remain required.

The Functional UI test Server uses the same listener and accepts connections
only on `127.0.0.1`. If the chosen port is occupied, startup stops.

The thin-client Settings and Functional fixtures also use a dedicated Vite
configuration. It skips the operator's dotenv files and puts Vite's cache in
that test run's directory. The fixtures keep the local API proxy. Normal app
startup still uses the app's own Vite configuration.

The `host-setup-policy` profile includes disposable local HTTP, occupied-port
and synchronous-failure fixtures. They close their own sockets and test startup
handler cleanup. They do not launch an application, browser, model or provider,
and they do not qualify the actual Settings UI or the parent roadmap.

## Operational host navigation and audit inputs

The operational journey opens Settings through the unique shell-header button.
Both shells also have a sidebar button with the same name. Focused regressions
exercise the real journey with that duplicate-button condition and retain its
safe failed-phase report on both hosts.

Accessibility qualification reads its fixed reference profile and locked axe
script from the test source checkout. The process working folder can be a fresh
isolated test folder. It cannot supply either input. Standard, native and shared
technical audits use the same argument-free engine reader. Report output remains
under the original case-owned working folder; its exclusive creation, audit,
reference, viewport, motion, failure and restoration controls remain intact.

Source tests cover unrelated working folders and missing-engine denial. They
grant no actual browser, native zoom, model, provider or parent qualification.
The source correction must be followed by a fresh source-bound host observation.
Keep accepted model accuracy and OCR closed and defer whole-software tests until
the open implementation work is ready.


## Responsive operational UI checks

The standard operational journey opens the narrow menu at 320 CSS pixels,
checks sidebar controls at 1440 pixels and restores the caller's viewport.
Native 400% keeps the measured window unchanged and uses the responsive menu
for page changes. Its responsive observations cannot substitute for the
standard sidebar actions. Both paths retain the applicable accessibility gates.

Home must match the selected fixture workspace. Notification checks verify
initial focus, mark unread records when needed, clear completed records and
require an empty panel before checking Escape focus return. Active records
prevent an empty-state pass. Names, IDs and raw errors stay out of phase reports.

Run the focused `operational-ui` profile. These source tests grant no real-host,
native, model or parent qualification. See
[`system-builder-canvas-testing.md`](../docs/diagnostics/system-builder-canvas-testing.md#responsive-operational-journeys)
for the layout, report-mode and pending source-pin requirements.

Standard callers must provide an explicit valid viewport. An absent restore
target is refused before UI effects. The owning desktop launchers initialize
each relevant standard Page before invoking the audit helper.

The fixed preparation awaits successful setup at 1440 by 1000 pixels, then
checks the exact reported dimensions. A failed setter cannot pass from cached
dimensions. Native mode performs no Page access and keeps actual zoom/frame
qualification separate. Unknown modes and all setup failures refuse safely.

All seven affected launchers use their actual mode, including provided-data
restart sessions, output-shape reload and both captured lifecycle runtime
windows. Existing browse setup is unchanged. The focused native Data/Context
admission test inspects those actual definitions and rejects missing, late,
unawaited, wrong-Page, wrong-mode and dead-branch preparation. Helper tests
cover failures and zero native Page calls. These are source checks, not real
host, OCR, model quality or parent qualification.

The existing wiring test is already registered in the Operational profile.
Its redundant source-only declaration is replaced by the exact low-memory
desktop launcher. All executable tests and previous covered paths remain;
the coverage union gains only that launcher. Missing or unknown impact still
keeps generic coverage. Related Data/OCR contract checks remain required, and
this component adds no real OCR or model-accuracy qualification.

### Current provider-source file selection

The provider-source journeys accept an exact Parquet file returned by the current
dataset-file selector. This includes the converted ref and original Parquet on
`main` when the converted ref is absent or its complete valid listing is empty.
This current rule supersedes the older converted-only fixture restriction above.
The source declaration still needs the exact full commit, path, byte count and
hash; localization remains explicit and capped at 4 KiB in this fixture. A
manifest authorizes no credential access, conversion, upload, new repository or
external execution. Preserve the existing separate effect/credential authority.

The `ingestion-publication` focused group includes the actual storage adapter and
the bounded metadata-session tests. They exercise the installed Hub client's
pagination through synthetic fetch without provider requests or credentials.
The 15-second deadline includes token and SDK waits. Origin/repository/commit
checks, streamed metadata limits and shared pagination budgets are independent
of the later secure-egress dataset download. Source tests grant no provider, UI,
native, model or roadmap pass; completed model accuracy tests stay closed.

## Private-provider UI test diagnostics

The two dedicated `playwright.functional-provider-*` profiles use the three
existing private source/publication cases with `privateProviderTest`. Its
Playwright 1.61.1 fixture keeps test timeouts and device/download options, but
does not create diagnostic recordings or failure-context files. The standard
browser, context and request fixtures still close their own resources. Review
and requalify the fixture seam before changing the installed test supplier.

These profiles use one fixed-field reporter. It reports real executed, skipped
and failed cases without reading error messages, output chunks or attachments.
It declares its console output so Playwright cannot add a raw fallback reporter.
Use the reviewed fixed launch arguments and closed environment for runs with
private inputs; do not add reporter or recording overrides. Listing definitions
and skipping an inactive purpose never supply a technical qualification pass.

The focused privacy regression uses only synthetic failures. It requires a test-body
entry marker and the exact fake error before crediting failure coverage. A deliberate
setup failure must not supply that proof. A separate worker tripwire refuses the
supplier's first error-context write; the protected fixture must make no attempt.
The one-case probe keeps a finite timeout, one worker and no retries. It uses no
maximum-failure stop notice, which would add a runner error for its intended failure.
Only its gated synthetic reporter compares fake error text; the live reporter still
ignores errors. An optional inert setup loads the actual MJS/TypeScript definitions
before the test worker, without opening an executing provider fixture. The original
standalone loader-proof modes remain available. These checks start no browser,
provider or model and grant no private UI, native, model or parent qualification.

The fixed generated-Tiny Desktop training test selects the actual private
`train_model_from_local_files` entry in its test-only worker composition. It
compares the original application/training-module function identities and denies
missing, aliased, foreign or active support without ordinary fallback. The
legacy qualification profile and product roots stay unchanged. Inert fixture
checks run no engine/model; a real result still needs current reviewed source,
runtime/package witnesses, fresh owned native admission and the actual UI run.
Keep all prior evidence and native limits. Do not adopt old temporary trees or
reuse a consumed retry. This feature check does not repeat accepted accuracy.

The private Windows training-result custodian uses the fixed offline builder
`python -B dev-tools/scripts/native/build_windows_training_result_store.py --plan`.
It reuses installed MSVC/SDK, the existing 2 GiB/8-process compiler job and pinned
cached official Node SDK inputs. No runtime or dependency version changes.
Run compiled no-file ABI checks with
`node modules/adapters/runtime/python/tests/windows-training-result-store.unit.test.mjs --native-abi`.
Prepare actual synthetic-file checks with
`python -B dev-tools/scripts/native/qualify_windows_training_result_store.py --plan`.
Only explicit `--run` performs the small file fixture, after current completed and
separately reviewed source. The driver binds source/binary/Node image, sanitizes
child loaders, validates original single-link locks and serializes admission.
Final source/review, original child exit and job closure are checked. Eight named
capability checks cover one final-permission container, complete inventory,
secondary control/path/ADS denial, ordered writes, logical readers and cleanup.
The fixed input is `ASBTRS02`; see the versioned physical layout in
`docs/architecture/training-result-container.md`. Numeric diagnostics contain no
path, SID or payload and grant no authority. All four directory failures remain
retained. The container still requires actual Windows qualification; parent,
crash, shared capacity, original worker, receiver/Save and host proof stay separate.
No model, full-app or parent pass follows from this component.

The shared Asset workflow driver lives in
`scripts/qualification/visual-composer/headless-asset-workflow-journey.ts`.
Its focused helper checks use the official MCP SDK and test independent approvals,
exact replay, withdrawn approval and uncertain-write handling. They are test
infrastructure evidence, not an actual application journey.
The explicit `headless-managed-asset-workflow-journey` control-plane check runs
the real server, its existing owned PostgreSQL fixture and a background browser.
It uses synthetic declarative content and the original approval popup. No model,
provider, download, executable activation or accuracy check is requested.
It preserves fixed stage evidence and uses the original host/database cleanup.
The 900-second check deadline includes the current thin-client build and cleanup.
Actual host execution, discovered feature defects and parent qualification must
remain pending until this separate registered case passes on the final source.
The original saved System composition is the actual-use proof: create from the
advertised secured data-review template, preview the custom component and its
placement, save the exact semantic edit, and read back the persisted revision.
Do not seed legacy effective projections or treat a candidate preview as a save.
The separate `headless-asset-workflow-runner-types` check compiles the full runner,
shared driver, tests and original Managed fixture. Its two former strict-type
errors are corrected with the same environment and hidden fork options.
The Asset-only fixture can withdraw its one synthetic plan-client registration
once through the existing owned graceful-restart path. Old credentials must fail
while the other original client and saved System remain available. This is not
an administrative feature or authority over another server. Desktop approval
retains its focus requirement.

The related `headless-asset-review-order-unit` case runs the private Asset review
codec and original approval, mixed Model-binding, draft and transport regressions.
Its strict-type companion covers the store and whole workflow runner. Only the
complete known storage/harness scope with the original unrelated gates intact
can narrow controller coverage. Missing support, other source changes and
explicit generic checks keep conservative coverage. These tests start no model
and cannot replace the explicitly selected actual Managed journey.
An explicit `headless-asset-workflow-control-unit` check runs the three fixed
related controller suites. It never replaces an explicitly requested generic
controller check or grants coverage for unrelated source.

Each actual journey allocates an isolated diagnostic directory before startup.
The `headless-owned-asset-artifacts-unit` case covers captured factories, original
draft/transition owners, actual filesystem bytes/catalog writes, failed metadata
and exact definition-store placement. Its strict-type companion includes the
Managed Root and actual journey. Reversible Root integration checks permit only
the known ownership/definition wiring to use the related cohorts; unknown or
missing support retains conservative coverage. Actual host proof stays explicit.
The metadata-tool compatibility preview uses the saved System's complete visual
ancestor chain: System, application layout, page layout, page and custom notice.
A local contract and byte preflight preserves the existing 8 KiB request limit;
the full secured-review template exceeds that limit and must not be sent there.
The original semantic-edit preview and Save still validate and persist the full
System, with all original components, placements and bindings retained. These are
separate checks; a bounded candidate is not proof of full-System validation.
Exact tool selectors omit labels and metadata. Separate close/read stages prevent popup cleanup from hiding the next
operation's failure. Closing an already closed popup is valid; a still-open
popup after a failed close remains a test failure.
The one deliberate unsupported executable-action probe checks the official SDK's
input-schema rejection before the application handler. Ordinary domain replies
still require their strict JSON envelope. A generic tool error, timeout or closed
connection cannot pass this denial check; no error body is retained in evidence.
Its bounded summary records the failing stage, finite error code, request
category/status and cleanup booleans. It never records tokens, response bodies,
raw error messages or screenshots. A failed approval opens no substitute path;
diagnose the original saved request and preserve the failed evidence.

### Public System lifecycle input cohort

The control plane registers focused contract, original read-only preparation,
Desktop/Managed broker, HTTP and official MCP cases for System lifecycle inputs.
Host and MCP strict types plus the affected server build accompany those tests.
Known bridge edits retain exact original-code reversals; unknown or broader
changes keep normal coverage. This metadata cohort starts no models, training,
downloads, external providers or full-system journeys. Original scope, output,
timeout, concurrent-request and separate effect-approval limits remain.

The private System design-preparation cohort uses
`headless-system-design-preparation-unit` and
`headless-system-design-preparation-types`. It exercises the new passive boundary,
real original semantic previews, related authoring regressions and strict types.
Its exact guarded source cohort narrows controller checks only when all support
files exist; unknown/broader changes or explicit generic checks retain normal
coverage. It never runs models, actual hosts or whole-system suites.

Private System design approval/Save uses
`headless-system-design-execution-unit` and
`headless-system-design-execution-types`. The fixed cohort covers new contract,
Core/SQLite original Save/replay/denial and shared approval interactions, plus
related semantic, authoring, stable review and approval compatibility cases.
Finite exact-source reversals permit focused controller routing only with all
regular support files. Related earlier System selectors run in the same cohort;
unknown/broader changes and explicit generic requests retain normal coverage.
No physical model, actual host, provider or whole-system test is implied.

The System design metadata-owner check profile runs shared Core/SQLite original
preparation/approval/Save tests, related private design regressions, strict types
and bounded controller routing checks. Its exact scope requires regular source,
fixtures and tests. Broader, explicit generic or unsupported changes keep normal
coverage. Public app/chat activation and final host qualification stay separate.

Public System design preparation checks cover original host and local HTTP/MCP boundaries, exact passive request/reply correlation, permission withdrawal, old selector compatibility, strict types, server build and closed routing. New Source profiles retain normal fallback for unrelated changes or missing/nonregular support. Actual full-host lifecycle and aggregate qualification stay separate.

Legacy design-owner, design-preparation and lifecycle profiles retain the public
design family checks for colocated Source. Reviewed shared lifecycle guards are
pinned to the exact replacement Source; any other change restores fallback.

The `headless-system-design-public-save-*` check family validates exact public approval/Save wiring and related original permission, replay and publication behavior. Its bounded controller requires complete regular support and exact guarded Source; unrelated or explicitly generic changes keep normal coverage. Legacy colocated profiles retain the new family checks. It runs no model accuracy, training or whole-software qualification.

The `headless-conversation-design-*` check family covers the explicit saved Model and conversation-history design task. It retains exact Model observation, default-off legacy admission, original semantic/approval/Save compatibility and generated SDK/UI contracts. Fixed Source guards and support validation prevent unrelated changes from borrowing its bounded cohort. No model runtime, download, training, accuracy or full-software suite is included.

The `headless-build-preparation-*` checks cover the passive exact build draft,
current actor/resource/revision fences and original recorded readiness on both
Core and SQLite stores. They retain original lifecycle, trusted-profile and guided
build regressions, family-surface checks, strict types and affected host builds.
Only a complete regular known scope with its own controller and the exact
reversible family-barrel export can select the bounded controller cohort.
Explicit generic requests and missing/nonregular/broader work
keep conservative checks. These checks perform no model, training, public build
execution or full-software qualification.

The `headless-build-attempt-*` checks cover closed passive plan descriptors and
private original queued-build acceptance on real Core/SQLite transactions. They
test current authority/source, one-use/concurrent admission, causal replay,
rollback, lost acknowledgement, corrupted/missing indexes and the existing receipt
capacity. Controlled metadata compilers do not qualify actual Guided execution.
Strict types, host builds and original related persistence/contract regressions
remain included. The original operation-store regression file runs with its
existing executable runner; its pre-existing fixture type errors are not included
in the new strict-type cohort. All new files and other selected tests are typed.
Exact reversible barrel guards and regular known support allow
only this cohort; broader, missing, nonregular and explicit generic requests keep
normal coverage. No models, training, downloads or full-software tests run.

The `headless-guided-build-execution-*` profiles run the original Guided builder
on saved functional forms in Core/SQLite with Desktop/Managed deployment profiles.
They verify original immutable outputs and lock hashes, ordinary composition,
causal replay, operator Cancel, caller withdrawal, definite non-start and unknown
acknowledgement. Approval state and object backing are controlled; this does not
qualify public plan/tool wiring or installed hosts. Original build, preparation
and attempt regressions remain included. Types cover new/related Source/tests;
whole legacy operation-store runtime tests retain their existing runner.
Exact reversible original-composer changes and regular known support permit the
bounded controller only. Broader/unknown/missing/nonregular/explicit generic
changes retain normal checks. No model, provider or full-software suite runs.

The `headless-system-build-public-*` profiles validate exact no-effects public
build preparation, its original host/metadata owners and HTTP/MCP selectors.
They run related legacy read/design and private preparation tests, strict
source/MCP types and affected app builds. The bounded controller requires
exact reversible shared-source changes and regular support; broader edits and
explicit generic checks retain fallback. Local HTTP/MCP tests require loopback
access. They do not build a runtime, run models or qualify installed hosts.

The `headless-build-plan-owner-*` checks cover private System build proposal
projection, original Core/SQLite ledger and owned metadata revalidation, both
approval modes/channels, default-off/generic-execution denials and original
approval UI. Related original plan/design/ledger regressions, strict relevant
types and affected app builds remain included. Exact bounded Source guards and
regular support are needed for a focused controller; unknown/broader changes
and explicit generic checks retain fallback. No physical model, training,
accuracy, provider, installed-host or full-software suite is run.

The unchanged original operation-store unit file is still executed in full.
Its eleven pre-existing fixture type errors are excluded only from this new
strict type command. All new/modified sources and owned tests are strictly
checked; the earlier errors remain a separate qualification gap.

The `headless-approved-build-execution-*` cohort validates actual original
approval-to-Guided dispatch with Core/SQLite and Desktop/Managed profiles.
It covers original Form outputs/integrity, real predecessor and decision
proof, expiry at queued commit, uncertainty/replay, profile/policy denial,
concurrency, original Cancel and owned shutdown. Earlier attempt, builder,
approval and generic-step unit files remain fully executed. Strict new and
modified sources/tests, affected app builds and exact Source/regular-support
guards are retained. The unchanged legacy operation-store fixture still has
the previously recorded type debt; only that file is excluded from strict
argv, never from executed unit coverage. Public host/transport/installed-host
and full-software qualification remain separate. No actual models or accuracy
checks run in this feature cohort.

## Public approved build feature checks

The `headless-public-approved-build-*` cohorts cover closed build result contracts, actual original Desktop/Managed approval and Form build journeys, original design compatibility, authenticated HTTP and official SDK loopback/TLS, strict source/MCP types and affected app builds. Retain exact guarded Source scope, all required regular support and generic fallback for broader or unknown changes. Controlled fixtures are not installed hosts, Task8 or parent qualification. Do not run whole-software or accuracy suites for this feature slice.

## Accepted build Cancel feature checks

The three `headless-owned-build-cancel-*` cohorts execute original-owner/closed-contract cancellation tests and strict source/MCP types. Reuse the existing six public approved-build programs for original success/replay, HTTP/TLS/official-SDK control and affected app builds. Narrow controller routing requires the exact 34-path scope, reversible original Source guards and all 46 regular support files checked in batches of at most 16. Broader, unknown or unsupported edits and explicit generic requests retain generic coverage. No model, accuracy, download, installed-host or whole-software pass is inferred.

## Original reference-data input feature checks

The `headless-reference-data-inputs-*` cohorts run original definition/data use-case and secured reference-runtime fixtures, plus strict changed-source/test and original consumer types. Exact reversible scope, complete regular support and generic fallback protect focused controller routing. The parser shares original decisions without moving release authority. These checks support Task9 inputs only; bounded test allocation, headless functional execution/control/evidence, installed hosts and final qualification remain pending. No model, provider, download or whole-software suite is selected.

## Private reference-check feature cohort

`headless-bounded-reference-checks-*` covers the fresh ephemeral adapter and fixed
original reference-check owner, plus original data/resolver/secured-reference and
published-form regressions. Strict types and exact owned controller routing keep
the complete regular support set; broader edits, missing/nonregular support and
explicit generic requests retain generic checks. These are private data-isolated
checks, not public test admission or an arbitrary-code sandbox. No model, provider,
download, native qualification or full-software command is selected.

## Exact built-reference source feature cohort

`headless-reference-build-source-*` runs actual original template/build/trusted
seed/resolver/artifact journeys and the retained private/reference/build/form
regressions. It checks source and artifact correlation, current revocation,
safe finite failure stages and cleanup, plus strict source/test types. Exact
owned scope and all regular support are required for narrow controller routing;
broader edits and explicit generic requests retain generic coverage. Private
fixed data behavior grants no public test, model, executable or installed-host
qualification. No accuracy or whole-software suite belongs to this cohort.

## Bounded System-test protocol checks

`headless-system-test-protocol-*` covers closed test-plan/source/task/Cancel and
report codecs, current disabled-plan compatibility and strict changed/consumer
types. Retain exact reversible scope, every regular support file and generic
fallback for broader or unsupported edits. These fixtures qualify data shapes
and honest evidence rules; they grant no original approval, task ownership,
public dispatch, physical artifact verification or installed-host pass. No model,
provider, native or whole-software program is selected for this protocol slice.

`headless-system-test-plans-*` runs original approval/ledger codecs, actual saved
build metadata and ownership/failure-path fixtures, plus strict affected/consumer
types. The complete known Source/controller scope and reversible guards retain
focused coverage; missing/nonregular support, broader edits or explicit generic
requests keep conservative fallback. This private approval slice enables no app
execution and runs no model, provider, native or whole-software program.

`headless-system-test-tasks-*` runs focused private task-record metadata and actual
Core/SQLite transaction/CAS fixtures, original Context/Model task regressions and
closed System-test codecs, plus strict changed/test/consumer types. Exact known
source/controller scope and regular support retain narrow coverage; broader or
explicit generic requests retain conservative fallback. This cohort grants no
approval, execution, worker cleanup, physical evidence or parent qualification.
No model, provider, native or whole-software program is selected.

`headless-system-test-execution-*` covers private original approval-to-fixed-test
ownership, actual original built-System Core/SQLite journeys, progress/Stop,
independent custody/drain and verified immutable evidence. Retain task-record,
reference and original approval/build/Context regressions plus strict consumers.
Exact reversible scope and all regular support are required for focused controller
routing; unknown/mixed edits and explicit generic requests retain fallback. This
cohort grants no public endpoint, installed-host, Task9 or parent pass. It runs no
model accuracy, provider, native or whole-software suite.

`headless-system-test-publication-*` covers the opt-in test-reference result codec,
original shared execution-to-response bridge, actual Core/SQLite serialized/stable
publication, current status/Stop policy and preserved independent custody. Retain
original execution, approval and build-result regressions and strict consumers.
Exact reversible source/controller scope and regular supporting files are required
for focused routing; broader changes and explicit generic requests keep fallback.
This shared component activates no app Root/tool and grants no host/parent pass.

## Original System-test API checks

The headless-system-test-api cohort covers original Root/approval/HTTP task and Stop wiring, default-off ordering, strict consumers and Desktop approval codecs. Retain original build execution/transport/MCP type and affected build companions. Exact reversible source/controller guards and complete regular support are required; broader edits and explicit generic requests retain fallback. No model scoring, download, native attempt or whole-software suite is included. Installed-host, MCP activation and Task9 remain pending.

## Fixed System-test chat workflow checks

The headless-system-test-tools cohort runs exact metadata/contract tests, original approval/execution regressions, official SDK success/Stop/corrected-intent journeys, closed forwarder/late-abort tests, portable skill examples and browser approval codecs. Split strict CommonJS consumer/test checks from NodeNext MCP checks. Keep original build/MCP and affected build companions. Reversible guarded scope and complete regular support are required for focused controller routing; unknown/mixed paths and explicit generic requests keep fallback. No model accuracy/download/provider/native attempt or whole-software suite is selected.

## Recorded release candidate feature checks

The closed `system-release-candidate-*` cohort runs the new read-only preparation
tests plus original build, Guided build and build-contract regressions, with
strict affected types. Exact source/dependency guards and regular support files
bound routing; broader, changed, missing or explicitly generic work keeps the
conservative fallback. Related controller tests preserve both companions.
The cohort runs no model, native-host or whole-software program.

## Private Headless release preparation checks

The closed `headless-system-release-preparation-*` cohort runs the passive
codecs/application reader and original lifecycle, candidate and build-preparation
regressions, with strict affected consumers and the original server/thin-client
project profiles. Global compiler targets and libraries stay unchanged. Exact original source/dependency
guards and regular support files bound routing. Broader, unknown, changed,
missing and explicit generic work retain fallback. Local controller cases keep
all four feature programs. No native host, model, provider or full software suite runs.

## Private release approval feature checks

The closed `headless-system-release-plans-*` cohort runs passive contract, original owned ledger/Core/SQLite and private Desktop/Managed composer tests, existing approval/build/test compatibility, popup/chat interaction, strict affected consumers and the original server/thin production TypeScript profiles. The narrow controller requires the exact declared scope, regular required files and pinned read-only original owners/fixtures/configs. Changed support, broader work or explicit generic checks retain fallback. No model scoring, native attempts or full-system qualification is run. Exact reversible guards also pin every modified shared TypeScript consumer to its pre-change source. An unrelated edit in the same file or removal of an older export restores the generic controller.

## Private release publication feature checks

The closed `headless-system-release-publication-*` cohort runs reference/result denials, owned receipt/rollback/quota tests and actual original Form-system build publication in Core and SQLite host compositions. It covers corrupt bytes, stale source, lost permission, causal replay/withdrawal and unknown earlier publication. Strict affected consumers and original server/thin profiles remain included. Exact reversible guards cover modified shared code and the historical support append; unchanged original owners, fixtures and profiles are pinned. The focused controller also runs existing support-registry consumers. Broad changes and explicit generic requests retain full routing. Existing public-build companions remain retained; no native/model/scoring or whole-system suite runs. Focused regressions include channel-only withdrawal before or during final verification in both publication modes; Core/SQLite policy loss after the final quota write; changed saved and replayed record bodies; and JSONB-only reordering. The original canonical serializer and its barrel remain pinned.

## Public System release feature checks

The closed `headless-public-system-release-*` cohort checks original controlled Desktop/Managed release reads, separate native/chat approval, immutable publication/replay, authenticated HTTP, pinned TLS, official SDK, main/preload and browser client projections. It includes current-permission, source, configuration and response-publication denials plus original build/test/Asset/plan consumers. Strict CommonJS/NodeNext and actual server/thin production profiles remain included. Exact reversible shared-source/support appends retain generic fallback for any unmatched or broader change. These are focused feature checks; installed hosts and the combined roadmap gate remain separate.

Public release qualification also retains the exact original public-build, plan-owner and approved-build test/consumer sets. Two bounded compatibility companions deduplicate identical test paths; shared production and NodeNext programs run once in this cohort. Controller regressions compare these unions to the original unchanged program definitions. This preserves feature coverage when a successor adopts an inherited candidate and changes only its protocol fixture or support metadata.

## Private published-system status checks

The closed `headless-published-system-lifecycle-read-*` cohort checks the private status codec, current workspace/resource authorization and original lifecycle/source readers. It retains existing lifecycle, source-selection and public read-protocol regressions, strict CommonJS/NodeNext consumers and the actual server/thin production profiles. Its routing controller requires the exact scope and regular support files, and pins unchanged original authority and command contracts. An unrelated edit, missing prerequisite or explicit generic request keeps conservative fallback. Passing this cohort grants no public operation, approval, runtime effect or parent qualification.

## Private System operation preparation checks

The closed `headless-system-operation-preparation-*` cohort tests exact passive
operational proposals, original status/source compatibility, current authority,
resource checks, stale/ineligible and active-data denials. It retains the original
lifecycle/source, existing release-plan and default read-protocol tests, strict
CommonJS/NodeNext consumers and actual production project profiles. Exact scope,
regular support and pinned original owners/command/plan contracts are required
for the local controller. Broader changes, changed support or explicit generic
requests retain conservative routing. No model/native or full-system suite runs;
private intent qualification grants no operational or parent pass.

## Exact private System operation-context checks

The closed `headless-system-operation-context-*` cohort checks the original
readonly context reader, proposal/codec integration, exact run and prior-target
replacement, resource/currentness/legacy and malformed-data denial. It preserves
original status/lifecycle/source, release-plan and default read compatibility,
strict CommonJS/NodeNext consumers and unchanged actual production profiles.
Exact source scope, regular support and pinned original owners/commands/profiles
permit the narrow controller; changed, missing, broader or explicitly generic
requests retain conservative checks. No model/native/full-software qualification
or task/parent completion follows from this private metadata component.

The exact `headless-system-operation-approval-*` cohort checks the private
standalone consent codecs, actual Core/SQLite ledger, original owner validation,
Desktop/Managed popup/chat modes, UI interaction, strict CommonJS/NodeNext and
production compiler profiles. It preserves original release/status/preparation/
context regressions and fixed controller/docs/agent/architecture checks. Only
its complete known scope with regular original support and unchanged authority
guards can omit unrelated generic batches; missing or broader input retains
fallback. It performs no models, provider transfers, native jobs or full suite.

The exact `headless-system-operation-attempts-*` cohort covers the private
historical result codec and actual Core/SQLite operation journal: concurrent
issue, original witness, replay, retirement, cancellation before issue, expiry,
corrupted indexes, forged results and transaction rollback. Original operation
consent/preparation/context/build-attempt/lifecycle cases and strict production
consumers remain. Only complete known scope with unchanged original guards and
regular support can narrow generic checks. No command, model, provider, native
attempt or whole-system suite runs; this does not complete operational Task11.

The exact `headless-system-operation-audit-*` cohort qualifies the private
original immutable audit point reader with real Core/SQLite writer/read cases,
point-only IO and scope/identity/time/revision/passive-data denial. Original
persistence, lifecycle, operation context/preparation/journal cases and strict
consumers/production profiles remain. Specialization requires complete known
scope, regular support and unchanged original authority guards; broader,
missing/nonregular or explicit generic input keeps fallback. No runtime, model,
provider, native or whole-system suite is executed.

The exact `headless-system-operation-execution-*` cohort runs actual original
multi-component secured-intake build/release/lifecycle software cases on Core
and SQLite with controlled runtime/database ports. It retains original lifecycle,
runtime-instance, persistence, context/preparation, attempt and audit regressions,
strict consumers and actual production compiler profiles. The focused controller
checks complete scope, support files and unchanged original authority guards.
Broader, missing/nonregular or explicit generic requests keep fallback checks.
No model, provider, native qualification or full-system suite is selected.

The exact `approved-system-operation-owner-*` cohort checks original stored
approval-to-execution and owner-aware disclosure on controlled Core/SQLite. It
retains original operation execution, metadata custody, consent, preparation,
lifecycle and audit regressions, plus strict consumers and production compiler
profiles. The bounded unit group includes both stored approval modes/channels,
point-only stable-read fixtures, withdrawal, stale/substituted input, retry/send
and shutdown cases. Explicit complete scope/support/unchanged-authority guards
are required; broader or missing/nonregular support keeps conservative fallback.
Controlled stable fixtures do not qualify PostgreSQL or installed/native hosts.
No model/provider/native/full-suite checks are selected.

The exact `system-operation-public-read-*` cohort covers original public status
and no-effects action proposals on controlled Core/SQLite Desktop/Managed owners,
official MCP SDK/TLS forwarding, strict contracts, original lifecycle/preparation/
execution regressions and portable skill/catalog consistency. It includes strict
CommonJS and NodeNext consumers, actual server/thin compiler profiles and focused
docs/agent/architecture/controller checks. Complete known scope, regular bounded
support and unchanged original authorities are required; broader/missing support
retains conservative fallback. No native/model/provider or full-suite run is
selected; installed PostgreSQL and final qualification remain separate.

The exact `system-operation-step-wire-*` cohort checks the portable lifecycle
result protocol and every existing finite step-reply contract branch directly.
It retains strict CommonJS host consumers, actual ESM MCP consumers and server/
thin production profiles. Complete known scope/support and unchanged original
host, consent, executor and transport hashes allow skipping repeated full build
journeys for this contract-only closure. Changed/broader/missing original owners
retain conservative whole/generic fallback; explicit generic requests stay whole.
No model, native, provider or full-system test is selected, and no command or
parent qualification follows from a wire pass.

Related negative contract fixtures keep intentionally invalid payloads typed as
unknown; fixture host/workspace identities use original validated brands. Strict
legacy-case coverage must not widen production input types to admit test data.

The exact lifecycle-reply cohort also covers the six explicitly disabled
Context/data reply calls and their original feature tests. Optional or erased
flags cannot narrow a declared result type. Changed host/executor authority,
broader scopes and missing support retain the conservative fallback.

The additional Context/data behavioral scenarios run through their existing TSX
programs. Strict types cover all original finite contract branches and changed
helpers plus actual production consumers; this does not impose a new strict
compilation requirement on unrelated historical scenario fixtures.

The exact `system-operation-step-bridge-*` cohort runs the original stored-approval,
six-action execution, causal custody, current reply and new bridge regressions on
controlled Core/SQLite ports. Strict production and CommonJS/NodeNext consumers
remain required. Only complete regular support and unchanged original public/
native authorities permit focused routing; unknown/broader scopes retain fallback.
No model, provider, installed/native or full-suite qualification is selected.

The bridge unit cohort retains the original software lifecycle cases and uses
a 420-second check deadline. The prior original-owner cohort measured 236 seconds
on this host and the new seven-case bridge measured 56 seconds. This is a test
command allowance; model/native execution guards and product limits are unchanged.

The exact `system-operation-host-step-*` cohort covers controlled Core/SQLite
Desktop and Managed original lifecycle actions/approvals, current permission loss,
replay, passive native configuration and active/late result-publication drain.
It retains original step/plan contracts and the existing Desktop connection
regressions, strict actual CommonJS/NodeNext and production consumers. The complete
bounded scope and unchanged original/public authority guards are required;
unknown/missing/broader scopes retain conservative fallback. A 480-second software
unit allowance does not change any product/model/native execution limit. No model,
download, accuracy, provider, installed-host or full-suite test is selected.

The exact `system-operation-public-transport-*` cohort covers real pinned Desktop
HTTPS, Managed Express agent and popup/chat routes, and official MCP SDK journeys
with original controlled SQLite lifecycle owners. It retains existing release,
step-contract, Desktop connection and portable-guide regressions, strict actual
CommonJS/NodeNext consumers, both production build checks and supporting-work
parser tests. All 27 owned paths, 56 regular prerequisites and 23 unchanged original
source guards are required for narrow routing; unknown/broader/missing scopes or
explicit generic requests retain fallback. The 15-file automatic subset remains
within its existing bound. The 480-second software allowance changes no product,
model or native limit. No accuracy, model, provider, download or full suite runs.

The exact `system-operation-production-roots-*` cohort qualifies feature-level
production Root composition, original readiness forwarding and six-action
lifecycle journeys across Core/SQLite metadata. The fixture uses the production
Foundation installer, original builder/publication and real filesystem artifacts
and SQLite runtime databases. It does not erase protected-definition conflicts
from the earlier raw-fixture failures. Actual HTTP/MCP protocol, current-consent,
reply/connection and supporting-work regressions remain included, with strict
actual CommonJS/NodeNext consumers and both production build checks. Narrow
routing requires the 22-path scope, 58 regular prerequisites and 30 original source
guards, including the unchanged Foundation conflict and native database owners.
The 14-file automatic prerequisite subset remains bounded. Unknown/missing/broader
scopes and explicit generic requests retain fallback. The 480-second software unit
allowance changes no product/model/native limit. Installed Electron/PostgreSQL,
window reveal and final qualification remain separate. No model, accuracy,
provider, download, guarded Tiny qualification or full suite is selected.

The exact `system-window-contents` cohort covers the private original System
reader, existing saved metadata/Asset-view regressions and strict types. Controller
checks validate focused scope, regular prerequisites and unchanged original
authority/data guards. Broader, missing or changed support retains conservative
coverage. It performs no model, native, installed-host or full-roadmap qualification.

The exact `system-window-delivery` cohort covers original queue-bound private
System reads and tenant-scoped Core/SQLite composition. It retains original
System-reader, Asset-window and queue regressions, strict types, support-registry
and routing controls. Unknown scope, missing regular support or changed original
authority/data owners keeps conservative checks. No model or full suite runs.

The exact `system-window-evidence` cohort covers finite private saved evidence
selectors, historical-source and bounded artifact reads with original regressions.
It runs CommonJS production consumers and actual NodeNext clients, plus focused
routing/support and documentation/architecture checks. Broader changes, missing
support or altered original guards preserve conservative coverage. Public window
actions, native rendering, model tests and whole-roadmap qualification stay separate.

`system-window-native` focuses readonly System/evidence components and original
Asset staging/manual-frame regressions. Strict UI types and scoped routing/support
checks accompany component tests. Known regular prerequisites and unchanged
original policy/preview owners are required; broad/unknown changes retain the
conservative catalog. No host activation, Model test or full suite is implied.

`system-window-transport` covers private System delivery connections, exact
contract/owner/IPC/preload/HTTP boundaries, the exact-file browser-client test and
strict affected types/builds. It retains original System/Asset regressions and
guarded Root, preload and central-policy surroundings. Missing regular prerequisites, broader edits or changed
original owners retain conservative routing. It runs no Model or whole-system
qualification and grants no native activation or roadmap completion.

The exact `system-window-integration-*` cohort checks saved-System native hooks,
original Core/SQLite Roots, consent/delivery/private boundaries, MCP schemas and
portable guidance, strict production/test types and affected server/thin builds.
Use source-owned exact-file Vitest collection. Guard original grant, storage and
manual staging primitives and unchanged Root surroundings. Missing prerequisites,
unknown scope, changed original policy or explicit broader requests retain
conservative routing. Installed-host and final qualification remain separate;
this cohort runs no model scoring or whole-software suite.

The integration type checks use the original browser declarations with Bundler
module resolution and strict NodeNext for the production MCP adapter. The legacy
large MCP stdio test is executed as a runtime/SDK regression; unrelated preexisting
static fixture diagnostics are not reported as a strict-test type pass.

### Desktop System workflow checks

The `headless-desktop-system-workflow-*` cohort covers the shared System journey,
original SDK design preview/approval, worker ownership proof and original native
profile guards. Source, support-file and unchanged-policy guards keep framework
checks focused only for the exact known scope. Missing prerequisites, broader
changes and explicit framework requests retain conservative routing.

The installed case is an explicit opt-in:
`node --import tsx dev-tools/scripts/qualification/visual-composer/desktop-headless-system-workflow.ts`.
It requires the original `AISB_QUALIFICATION_ALLOW_ASSET_FOCUS=1` operator choice,
uses the current-source package, one worker and no retries, and retains the app's
pairing, plan approval and separate window consent. Run the existing Desktop
Asset journey separately for related compatibility coverage. The controlled
Model fixture writes a synthetic marker, never model weights. This is software
orchestration coverage; accepted model quality tests are not repeated.

This controlled case is partial Task13 support. It does not satisfy the original
trained-Model System or separate real Context journey. Keep those requirements
pending until their own original current evidence passes; do not substitute the
synthetic marker, historical receipts or this software checkpoint for them.

The explicit pretrained case preserves ADR0047's owner split: MCP lifecycle
actions use the original backend, while the exact published build's normal UI
Start/Stop owns its native conversation window. Verify both against the same
release and Model; do not expect a window from MCP Start or close it with MCP
Stop. Observe the assistant result in the rendered history, then compare saved
messages without scoring them. Retain original cleanup caps and failed profiles.
An input-only registry entry is insufficient: full-model invocation uses the
original offline Hugging Face cache. Stage the fixed eight verified files and
exact `refs/main` commit there. The original native shutdown report must confirm
the captured app and every worker before revalidating/removing only these new
copies. Metadata/profile limits remain unchanged. The three required cases share
coverage: complete Form/native views, actual Model execution and real Context.


### Separate Managed Form and Model qualification

The Managed System workflow entry runs the complete original Form case: approved
design edits, the eight-case execution test, builds, releases, retained records,
supported lifecycle/reinstall, six saved browser views and security/cleanup paths.
It requires no Model identity and does not register or download a Model. The
existing combined helper remains compatible with Desktop callers.

The separate real-input Model task owns saved Model binding, built resources,
publication and backend lifecycle checks. Those checks do not claim a Model
functional-test task or Managed inference. Both cases retain the existing
900-second outer limit and 720-second dispatch cutoff. Source tests do not close
either native task; fresh source-bound native evidence is still required.


### Managed request failure diagnostics

The private qualification fixture labels only its own fixed timeout, response-text
bound and invalid-JSON errors. The System evidence records a finite failure code
by original object identity. It never reads or records a throwable message, stack,
URL, header, credential or response content. Unknown, forged, wrapped and active
objects remain unclassified. Error messages, request behavior, the 10-second
request timeout and the 900/720-second case limits stay unchanged. A diagnostic
label supplies no retry permission or native task pass.


### Exact saved-view context observations

The Managed System journey records fixed renew, presentation, visibility, source,
read-only, context and replay substages. Its context observer validates the original
closed reply before comparison. Denials and malformed data stop immediately; only
explicit passive unavailability, valid empty context or valid not-yet-exact context
can wait within the original bound. Exact full selection, readiness and clean draft
state are still required. A 32-row detached diagnostic tail contains only view
indexes, finite result/action/view/evidence-kind labels and match booleans. It is
not a read quota. The original observation-exhaustion code remains visible.
Each of the six saved views also validates its original renewal. The reply must
confirm the same active lease. The report shows the elapsed time of each renewal
in order and distinguishes a closed failure code, an ended or missing lease, a different
lease and a malformed response. The journey stops on the first failed renewal.
The saved-build hook regression exercises actual context publication after mount,
delivery and acknowledgment. Native evidence remains separate.


### Exact Managed saved-view permission aliases

The Managed saved-System reader executes its private permission closure once at
each boundary when the delegated own method is that exact same closure. Every
boundary checks currentness and the captured method again. No permission result
is cached. Distinct or inherited delegated methods keep both checks and their
original receiver. Invalid values, exceptions and late replacement deny the read.
Original Root regressions exercise all six saved views and fresh context round
trips with the original 750ms challenge. Full evidence/source reads and resource
checks remain. Source checks do not qualify PostgreSQL timing or the native task.


### Passive saved-read cost observations

Only the original guarded System qualification child wraps its original saved
System/evidence readers and workspace authorization methods before Root creation.
It preserves their receivers, arguments and settled result/error identities.
Async-local spans report fixed family/outcome labels and numeric complete-read
and authorization duration/count facts. They inspect no private argument or result
field. At most128 messages are sent; the original parent validates and keeps a
64-row tail in host evidence. Bounds limit diagnostics, never original operations.
Clock/report failure cannot change execution. Ordinary hosts and fixtures keep
their existing composition. The original deadlines, rights and cleanup remain.
Observations explain cost only; they are neither permissions nor qualification.


### Original saved-read policy boundaries

The Managed Root supplies the unchanged saved-source owners with a private access
adapter. Each original data boundary still runs the original Asset admission with
its exact contents/evidence operation, followed by the original caller policy.
Synchronous actor/lease/method fences surround those waits and remain the source
owner's currentness predicate. This removes only the redundant leading caller
check: three policy decisions become two. No decision or source data is cached.
All source/version/resource reads, operation-specific denials/audits,750ms context
freshness and native limits remain. The Root regression permits observation and
ordinary saved views while independently denying evidence access. Timing and native
qualification require fresh evidence; the earlier successful-but-slow reads remain.


### Bounded original saved-System point-read pairs

The original saved-System owner reads its captured record and exact revision as a
fixed pair for each first/final source snapshot. Each original method retains its
own before/after current policy and Asset admission. Synchronous currentness is
checked again immediately before dispatch. Both branches settle before failure or
publication. An already admitted sibling can finish after policy withdrawal; no
later snapshot starts and no body is published. Complete row validation, source
equality, historical/current rules, resource checks and output bounds remain.
Existing database pool/owner limits still apply. This changes no authority, policy
operation, cache or750ms freshness. Focused source tests are not native timing proof.


### Verified Managed System model inputs

The Managed-only pretrained input helper reuses the approved Qwen0.5 input
inspector and its eight immutable file pins. It copies only those local files to
a fresh physical test cache, with exclusive creation, bounded streaming, disk
reserve and repeated identity/content checks. The ordinary installed-file reader
can list this flat model directory without changing production roots or Desktop
profile guards. The fixture never loads, trains, downloads or scores a model.
One-use cleanup requires the original owned host's confirmed graceful shutdown
and no live workers; zero observed workers is valid for a no-inference case. It
removes only the exact verified new model directory. Borrowed input, worker
markers, cache siblings and all historical evidence remain. Unknown contents,
changed identities or incomplete cleanup retain the files. Focused source checks
supply no native lifecycle, task or parent qualification.

The separate `managed-headless-pretrained-system-workflow.ts` entry reuses the
original authenticated server, PostgreSQL, official MCP and background Chrome.
Its exact opt-in cannot combine with Context or provided-data fixtures. It adds
only the verified installed input to the active workspace's original registry,
once. The ordinary installed-file reader uses that same fresh cache. Original
design and approval owners then bind the model, build its resources, publish and
exercise the supported backend lifecycle. The default Form case retains all of
its assertions. Input copies retire only after the original bound host and all
observed workers have stopped. Saved profiles, borrowed input and failed history
remain. This case tests software orchestration; it does not run model inference,
training, downloads or answer scoring. Select its native check explicitly after
source checks and independent review; unit preparation alone supplies no pass.

### Actual Managed window/backend continuity

`managed-system-continuity-journey.ts` coordinates one original in-flight edit
scenario. It builds the current thin client, acquires a fresh original isolated
database, awaits the existing authenticated server/MCP/background-Chrome journey,
and stops that exact database before reporting success. Importing its helpers or
the original driver starts no app. The default driver CLI remains available.
Its intended 14-second edit and 5-second read limits use the current SDK's second
argument. Missing context is still a failed readiness check.

The fixed case suppresses other ambient browser scenarios and restores the prior
test configuration after settlement. Component tests cover awaited execution,
one-use owned cleanup, failed acquisition and failed cleanup; they grant no native
pass. The explicit native check must prove actual UI revocation/workspace changes,
one durable edit, replay/isolation and original process/database cleanup. Failed
journeys retain their original profile and bounded phase facts without raw errors
or private payloads. Do not relax authority or timing to manufacture success.

Build setup uses the same checked npm locations as the other native runners:
the configured npm CLI, npm beside Node, then the installed Windows npm. A cached
Node executable does not require its own npm copy. Candidates must be absolute,
physical regular `npm-cli.js` files; no shell lookup is used. Failure evidence
states whether a database was acquired. Small known fixes can reuse the focused
cohort without editing unrelated routing tests; all source pins, full support,
original tests and broad/unknown fallback checks remain.

The consent driver selects the current native saved System surface. Hidden
staging cannot satisfy visibility. It checks the current saved record name and
exact System/revision, then uses the existing strict context observer before
renewal. The render regression uses the original saved-view components; static
rendering proves selectors only, never connected readiness. Held-delivery checks
watch both new saved surfaces and hidden-state changes. These checks do not
qualify the actual edit/revoke/workspace continuity case.

### Managed Context request deadlines

The original Context qualifier reuses the shared bounded SDK caller. Ordinary
reads keep eight seconds; approved run steps use the existing 90-second client
contract around the 75-second execution response. It preserves single-text,
64 KiB UTF-8 reply validation and closed denial codes. Finite SDK failure codes
are diagnostic facts, never a retry or permission to accept a failed operation.
Failure projection reads only frozen facts saved by the diagnostic constructor;
it does not inspect caught properties, proxies or forged error objects.
The System lifecycle reader propagates canonical denials before checking success
metadata; wrong operations and malformed successful DTOs still fail.
Its existing fixture suite also compiles
the fixed entry with strict Managed compiler options and no emit. This catches
obsolete SDK signatures without importing the app-starting entry or running a
model. Diagnostics contain only numeric codes and confined source locations.

The actual Context workflow remains a separate 600-second check. Acquire its
fresh database through the original local operator, supply that exact reference,
and stop it after the original host and workers exit. Keep failed evidence and
any declared retained profile data. A compiler pass cannot qualify the actual
workflow, database cleanup or parent criteria. Model accuracy checks stay separate.
Use the case's qualified worker runtime and verified acquisition configuration;
the controller's test interpreter is separate from the app's model runtime.
Set `PYTHON` to that worker runtime and
`VISUAL_COMPOSER_CONTEXT_MODEL_ACQUISITION` to the verified acquisition reference.
Verify the installed input and packaged worker before allocating the database.

## Shared tool catalog verification

Use the fixed `headless-shared-catalog-unit` and companion strict-type checks for
the original MCP registration extraction and direct broker. The complete original
MCP fixture set remains included, with bounded ten-mode SDK discovery and direct
denial/currentness/uncertainty checks. This is feature-level component evidence;
the fixed compatibility companion splits the same coverage into two sequential
groups without raising their existing per-command time limit.
no models, external providers or complete app hosts are started. Exact source and
support guards keep broad/unknown changes on their normal checks.

## Private single-automation component

The fixed automation-admission unit/type checks test one trusted owner and one
call, original completion proof, reentrant/parallel denial and retained uncertainty.
Original task lifecycle fixtures remain included. Production host selection,
background/headed owner binding, durable restart and assistant qualification are
separate; these source-only checks start no host, provider or model.

## Durable automation intent checks

Use the fixed durable-admission unit/type checks for the private typed state port
and original platform transaction adapter. Native SQLite and in-memory cases
prove contention, persistence, denial and failed-acknowledgement handling. Fresh
test databases are removed only after closing handles and verifying their exact
workspace-contained directory. Original transaction and admission fixtures remain;
no host, provider, model, training or accuracy work is performed. Application/host,
original background ownership and whole-roadmap qualification stay separate.

## Durable admission coordinator checks

The fixed coordinator checks compose the existing local owner and durable state
with original component/transaction coverage. Held-boundary and native SQLite
tests prove ordering, exclusivity and retained uncertainty without running an
app host, provider, model, training or accuracy trial. They remove only fresh
owned database fixtures after handles close. Production integration and final
qualification remain separate. Exact source/support guards preserve broader
coverage for mixed, missing or explicitly broad verification requests.

## OpenAI frontier adapter feature checks

The fixed OpenAI unit/type cohort tests its private provider seam and bounded
stream decoder with in-memory HTTP and synthetic credentials. Original shared
broker, credential-use policy and provider settings fixtures remain included.
No app host, external provider, model, training or accuracy run is performed.
Unknown request/reader/listener cleanup stays unconfirmed. Actual provider service,
production/global/background admission, UI/approval and roadmap checks are separate.

## Anthropic and shared provider feature checks

The fixed Anthropic cohort tests Messages streams and the shared original lifecycle
with synthetic HTTP, retaining all original OpenAI/SSE, broker, credential and
settings cases. Strict NodeNext and complete source/support checks remain.
Normal token stops cannot return partial actions or falsely become lost replies;
actual missing terminal/cleanup truth stays unconfirmed. No live provider, app
host, model, training or accuracy check runs. Production/global/background, UI,
provider-service and parent qualification remain separate.

## Gemini and shared provider feature checks

The fixed Gemini cohort adds stateless Interactions streams, private signature and
named function-result continuity, keeping all original provider/broker/credential/
settings fixtures and strict NodeNext entries. It tests malformed/parallel/hosted
actions, framing, identity, key filtering and shared original lifecycle. Exact
source/support guards retain broader routing when scope differs. No actual provider,
app host, model, training or accuracy run occurs. Production/global/background,
shared turn owner, UI and real-provider qualification remain pending.

## Bounded assistant-loop feature checks

The fixed assistant-loop cohort combines new application ownership/projection
fixtures with every provider/broker/credential/settings regression and original
durable admission/state checks. It retains strict NodeNext and complete support
guards. Tests use synthetic provider/projector/completion owners with the real
broker and durable state; no app host, actual provider, model, training or accuracy
run occurs. Concrete host disclosure/key policy, original global/background
integration, UI and parent qualification remain separate pending work.

## Assistant outbound approval feature checks

The exact outbound-approval cohort exercises both existing human approval modes
and channels, original Core/SQLite transactions, copied disclosure scope, denied
content and usage reservation. It retains all loop/provider/admission fixtures,
strict NodeNext roots and support guards. No app host, provider request, model,
accuracy or whole-product run occurs. Production key/filter/policy, approval UI,
global/background integration and parent qualification remain pending.

## Assistant credential-owner feature checks

The exact credential-owner cohort combines focused key-capture/race tests with
original protected Settings, outbound approval, provider and admission fixtures,
strict types and the server build. Fresh native test directories are verified and
cleaned after original handles close. These checks add no provider calls, models
or accuracy reruns; controller/UI/global/background and parent qualification stay
pending until their actual host bindings qualify.

An exact broker type-compatibility delta can qualify the inherited credential
candidate with every original credential gate and all original SDK fixtures
and NodeNext roots. The new type proof extends, rather than replaces, coverage. The added finite type proof cannot replace
the server build. Full inherited-source review and explicit owned-path checkpoint
remain necessary; the failed predecessor and actual parent gaps stay visible.

## Composed assistant controller feature verification

The scoped controller program runs original key/settings, provider, consent,
loop/broker and durable-admission regressions with bounded synthetic integration.
It retains strict host/provider compilation and the actual server build. Exact
source scope and complete support guard narrowing; broad or incomplete requests
keep normal controller coverage. The unchanged original authority/settlement
owners must qualify before public host selection. No real provider transfer,
model run, accuracy rerun or whole-product test is included.

Training settlement feature checks preserve original private task and Save
regressions across the accepted owner and both retention layers. They require
strict type checking and the actual server build. Exact scope/support controls
focused selection; incomplete or broader requests keep normal coverage. These
synthetic worker/IO witnesses do not qualify installed-host/global/background
activation or restart recovery and run no model or accuracy test.

Download settlement feature checks exercise original sender/receiver custody,
pending operations, revocation, permanent proof, legacy handles and original
method receivers. Keep ordinary download behavior, strict affected compilation
and the actual server build covered. Exact source/support conditions guard
focused selection; incomplete/broader requests retain normal coverage. These
synthetic local bytes supply component evidence only, with global/host/restart
and parent qualification pending. No model or accuracy test is repeated.

Source IO-retirement feature checks exercise actual owned local test threads,
held DNS completion, original callback fences, pending cancellation, uncertain
close and independent staging cleanup. Complete original native source fixtures
and related Node source clients remain covered. Keep loopback permissions and
bounded diagnostics explicit, preserve failures and remove only fresh owned
fixtures after original test shutdown. Component evidence grants no public
protocol, native whole-job, global host or roadmap qualification.

Source-job completion feature tests distinguish original worker Future,
original staging IO and original ACK lifetime from status reports. Preserve
earlier failures; verify the identity fence before and after waits. Use controlled
small owned local files/threads only, with hidden consoles. This component grants
no public protocol, retention, receiver, global-host or parent qualification.

Original source-completion feature checks include native and Node protocol
boundaries, actual original job/ACK lifetimes and loss of a release reply. Keep
the native physical fact separate from original receiver custody and shared
worker-process exit. Default client capture remains legacy until the acquisition
driver is composed and qualified. Focused protocol/type/build/gate evidence
grants no global/host/restart or parent completion. Tests use small owned local
fixtures, clean up after original test shutdown and preserve prior failures.

Combined source-settlement feature checks keep original native proof,
confirmed local cleanup and pending original continuations separate. Preserve
all earlier failures, including the foundation overlap reproducers, and verify
their corrected paths. Use existing reconciliation cadence and hidden consoles.
Clean only newly owned isolated fixtures after test shutdown. Focused source,
type, server-build and gate evidence grants no actual global/host/restart or
parent completion.

Original-conversation feature evidence separates native Future completion,
known CPU/CUDA backend closure, exact retained metadata custody and pending Node
continuations. Preserve prior failures and use hidden consoles. Unknown setup,
devices or cleanup remain unknown, without model retry. Feature tests grant no
global/host/restart/parent or whole-product qualification. Clean only fresh owned
test fixtures after shutdown.

## Original conversation feature evidence

Use focused original lifetime fixtures while this increment is implemented.
Preserve unknown dispatch and all earlier failures; positively unissued cleanup
does not permit model retry. Test current actor/receiver and original result
boundaries as well as native/Node completion. Hidden consoles and existing
reconciliation cadence remain in use. These focused fixtures and source builds
grant no installed-app, global admission, restart or parent/full qualification.

## Context resource feature evidence

Use the focused original Context model/store fixtures while implementing this
increment. Reserve original obligations before effects, qualify failure paths
and close the actual original local store before packaging or materialization
cleanup. Preserve unsupported and platform gaps. This evidence grants no native
Context job/channel, application/global admission, restart or parent pass. No
model download, accepted accuracy rerun or whole-product suite is part of it.

## Original Context job feature evidence

Validate exact original task/Future identity together with resource facts and
failure paths. Include each Context artifact suboperation and legacy behavior.
Keep unknown loading/parser ownership, earlier evidence and existing source/file
limits intact. These focused synthetic and small local SDK fixtures grant no
Context client/app/global admission, restart or parent qualification. No model
download or accepted accuracy rerun belongs to this component check.

## Original Context private client feature evidence

Keep fixed-purpose private ownership and conversation compatibility in the same
focused client check. Exercise existing large Context/manual and chat text limits
with Unicode and JSON escapes, original process/method/effect fences, pending
continuations and uncertain replies. Preserve actual native source/parser gaps.
The existing bounded Context business envelope does not widen native metadata or
generic Model/default limits. App/global/restart and parent qualification still
follow separately; no model/provider/accuracy or whole-product run belongs here.

Original Context Foundation checks use fixed-purpose synthetic tasks and whole
related ownership fixtures. They cover generic adoption denial, pending original
continuations, separate result custody, worker-exit uncertainty and the Managed
conversation scope guard. No model, download or accuracy trial is included.

Original Context registry checks cover both readiness policies, original
receivers, large passive inputs, capacity, generic adoption denial, pending
continuations, result custody and permission withdrawal. Existing registry and
model-source fixtures remain whole. Actual model quality is not part of them.

Known original non-dispatch now has an idempotent `releaseUnused` result. It
requires the same closed/no-effect/settled capability and zero pending frames;
positive physical cache, lost replies and unread results do not imply no-effect.
The registry consults that explicit original proof after a refused lower start,
and rejects generic start replies naming any private Context owner before history
mutation or publication. Independent failing regressions and the unaccepted r133
review remain preserved; the corrected source has its own full qualification.

Original Context operation checks distinguish valid result delivery from actual
model completion and staged-input cleanup. Legacy artifact behavior and original
protocol/registry regressions remain whole; no model accuracy run is included.

Confirmed healthy legacy absence repeats the original allowed check and a final
synchronous current check in the consumer continuation before fallback dispatch.
An independently reproduced withdrawal between preparation and fallback is
retained as failing history and covered by an executable regression.

Original Context generation checks separate review/Save from native completion,
track pending consumer/power/cleanup frames and preserve legacy behavior. They
exercise fixed synthetic artifacts and require no model download or accuracy run.

Original Context router checks exercise actual shared/Desktop composition and
the Python registry with synthetic original capabilities. They preserve full
legacy routing and previous Context consumer/native feature checks. No models,
downloads, provider calls, accuracy reruns or whole-product tests are included.

Original Context unused-handoff checks exercise actual application staging
through shared routing and the private native client with synthetic HTTP/process
fixtures. They distinguish proved non-dispatch from unknown handoffs and lost
actual task POSTs. Existing native/client/consumer and legacy regressions stay
selected; no model, accuracy, provider or whole-product test is included.

The exact original-validation-native cohort runs whole validation, Conversation
and Context native suites plus the complete structural/protected-result parser
file. Complete confined regular support is required for focused controller
selection. Missing, partial, mixed or explicitly broad requests keep ordinary
coverage. Generated synthetic file/ASGI tests run without model accuracy,
download, inference, training, provider calls or a whole-product suite.

The exact fixed validation-client cohort retains whole shared original
Conversation/Context/client/legacy tests and adds fixed validation capture, HTTP,
Foundation, original pending-frame and denied-result/native-pruning cases. It
runs all three native families, strict related types and both affected host
checks. Complete confined regular support is required for focused selection;
missing/partial/mixed/explicitly broad scopes keep normal coverage. These are
synthetic component checks, with no actual model, download, inference, training,
accuracy, provider or whole-product run.

The corrected validation-client cohort includes the full existing Managed
conversation fixture, its validation-function/accessor exclusions and strict
facade types. It preserves earlier rejected candidates and both independent
RED/GREEN custody/purpose probes. No earlier passed receipt qualifies the
corrected source without fresh verification and independent review.


The exact original-validation routing cohort preserves all validation-client,
original Conversation/Context/native and legacy tests, and adds whole registry,
shared-router and passive Model-manifest coverage. Strict related types and both
host build/type checks remain included. A focused controller requires the exact
16-path scope and complete confined regular support. Partial, mixed, missing or
explicitly broad requests retain normal coverage. These focused component checks
use synthetic data, with no actual model, provider, download, accuracy or full
product suite.


The exact original-validation application cohort retains whole prior original
routing/client/native and passive Model coverage and adds complete application,
Model registry, document mutation and organization-isolation suites. It includes
strict affected roots, shared publication/commit types and both host compile
checks. Focused selection requires all17 declared paths and complete regular
support. Partial/mixed/missing or explicitly broad requests retain normal
coverage. Earlier r150 draft/review regressions remain preserved. Synthetic
checks include currentness after queued writes, actual rollback and denied file
publication; no model, provider, download, accuracy or full-product suite runs.

The application cohort also retains typed transaction-policy reader positives,
permission changes queued ahead of Model mutation, expired/unfinished-reader
refusal and original rollback cases. Preserve the old ambient-reader diagnostic
as unsupported history; qualify the explicit readonly context protocol rather
than moving authorization outside its owned transaction or weakening its fences.

The fixed Desktop original-validation cohort preserves the complete preceding
application/native/client/routing tests and adds actual Desktop composition,
partitioned Root policy, denial and compatibility checks. Exact scope and regular
support are required. Partial/mixed/explicit broad requests keep normal coverage.
No model weights, accuracy, downloads or live provider calls are selected.

The exact ordinary-download native cohort adds the complete new job/channel
file and existing source-download, revision and manifest tests to all three
earlier original native families. It keeps the whole related Model parser and
training-result checks and prior controller guards. Exact scope and regular
support are required; partial, mixed, missing-support and explicit broad requests
retain normal coverage. No actual transfer, model weights or accuracy run follows.

That ordinary-download cohort also retains six existing focused progress, byte
budget and redaction checks when the monitor helper changes. Its regular support
includes the original complete test module; no full Model-quality or product
suite is selected. The native resource tests exercise real owned monitor threads,
held file-stat continuations and later exit; all synthetic threads are joined.

The exact `DOWNLOAD_CLIENT_SCOPE` cohort adds whole ordinary-download
session/HTTP/Foundation files to existing original/legacy/source runtime and
Managed conversation regressions, native original download/monitor/progress tests,
strict types and related host builds. Existing guard cohorts remain unchanged.
Only the complete exact source set with regular support files can narrow the
controller. Partial, mixed, unsupported or explicit broad requests retain normal
coverage. These checks neither download a Model nor establish host qualification.

The exact `DOWNLOAD_ROUTING_SCOPE` cohort retains whole ordinary-download
client/native/progress, existing Context/validation/source and shared/Desktop
router regression files. It adds whole original-download registry/router private
result tests, strict types and host build checks. Original guard cohorts stay
unchanged. Complete regular support is required for the exact narrowed controller;
partial/mixed, missing or explicit broad requests keep normal coverage. No Model
download, model accuracy, provider call or whole-product suite is selected.

The exact `DOWNLOAD_REGISTRATION_SCOPE` cohort runs twelve whole Model registry,
original validation, download application and shared transaction regression files.
It adds strict roots and the related host builds. It performs no Model download,
model accuracy, training, provider, UI or whole-product test. The complete exact
source set and regular support files are required to narrow the controller;
partial/mixed, missing or explicit broad requests retain normal coverage. Existing
original-validation and download-routing controllers remain in that fixed check.

The exact `DOWNLOAD_APPLICATION_SCOPE` cohort retains fifteen whole related
Model registration, validation, runtime-registry/router and transactional files,
including the composed original download application journey. It adds strict
roots and related host builds. Existing guard definitions stay unchanged. Full
regular support and an exact source set are required for the narrowed controller;
partial/mixed, missing or explicit broad requests retain normal coverage. No
Model download, accuracy, provider, UI or whole-product suite is selected.

### Ordinary original-download application checks

The exact original-download use-case cohort retains whole original owner,
legacy/source admission, Model metadata transaction and runtime routing tests,
related strict types and host builds. Its controller cohort requires every
known regular support file. Partial, mixed, missing-support and explicit broad
requests retain normal checks. It performs no download, accuracy or full-host
qualification and grants no parent completion.

### Original Desktop download checks

The exact Desktop original-download cohort includes whole current Model
application, registry, routing, Desktop validation, IPC and source-host regression
files, related strict roots and host builds. Every known support file must be
regular before its controller cohort is selected. Partial, mixed, unsupported
and explicit broad requests retain normal checks. Inert feature fixtures supply
no actual native transfer, shared automation or roadmap completion proof.

### Desktop legacy validation admission checks

The exact validation-admission cohort reuses the whole Desktop download,
validation, IPC/source-host and related Model regression files and strict roots.
Its fixed controller cohort requires all known regular support; partial, mixed,
missing-support and explicit broad work retain normal checks. It executes inert
feature fixtures, supplies no native proof and grants no parent completion.

### Exact imperative download component checks

The exact eleven-file imperative Model-download component selects whole related
Model, metadata, runtime and Desktop feature files, strict roots, both host
compilation checks, documentation, architecture, agent support and its controller
regressions. The route requires the complete regular-file support set. Partial,
mixed or explicitly broader work retains the normal controller. Inert fixtures
exercise full private results, redacted views, sticky writes, caller timeouts and
result pins without models, downloads or accuracy checks. This route does not
qualify host activation, actual native resources or roadmap completion.

### Exact Desktop imperative download checks

The complete nine-file Desktop imperative activation selects whole related
download, validation, Model metadata, runtime and transport feature files plus
strict roots, both host compilation checks and the ordinary documentation, agent,
architecture and controller checks. Every required support file must be regular,
including the existing timeout policy. Partial/mixed or explicitly broader work
keeps the normal controller. The inert tests cover actual composition, IPC, local
permission withdrawal, response compatibility and the unchanged caller deadline.
They do not run models, downloads, accuracy or full-product qualification.

### Exact original download registry-owner checks

The complete eight-file optional registry-owner seam selects whole related
Model/download/validation/runtime/Desktop feature files, strict roots, both host
compilation checks and ordinary docs/agent/architecture/controller checks. All
regular support files are required; partial/mixed or explicitly broader scopes
keep the normal controller. Inert regressions cover captured registry receivers,
legacy lifetime, mutation, rejected asynchronous results, sticky writes and
callback reentry at the unchanged owner bound. No actual model, download,
accuracy, host activation or full-product qualification is run or granted.

### Exact Managed original download checks

The full fourteen-file Managed download activation selects whole related
Model/download/validation/runtime/Desktop and new Managed helper files, one
separately executed actual Root/API Vitest file, strict roots, both host
compilation checks and docs/agent/architecture/controller checks. The complete
regular support set includes the exact Vitest runner and guarded fixture.
Partial/mixed or explicitly broader scopes retain the normal controller.
Inert Model services and an in-memory store test modern/legacy/direct controls,
actor/organization isolation, policy inside owned mutation and cleanup. No real
model process, download, accuracy, provider or full-product suite is included.

### Exact ordinary training lifetime checks

The complete eight-file unactivated lifetime seam runs five whole original
owner test files, including existing conversation/context/validation/download
ASGI fixtures, plus focused controller, docs, agent and architecture checks.
All regular support files are required. Partial/mixed or explicitly broader
scopes keep the normal controller. Controlled Futures and inert fixtures prove
identity/retirement rules only; no model, training, quality, provider, UI or
full-product suite runs, and actual training backend qualification stays open.

### Exact ordinary training worker checks

The complete nine-file optional worker seam runs eight whole related original
owner/worker files or the existing reviewed-training route class, plus focused
controller, docs, agent and architecture checks. Complete regular support is
required; partial/mixed or explicitly broader requests keep the normal controller.
Inert training returns test original backend/Future/record identity, cancellation,
replacement, bounds and redaction. No real model, loading, training, accuracy,
provider, UI or full-product suite runs. Started backend cleanup remains unknown;
the optional path is not advertised or activated by application/hosts.

### Exact ordinary training device checks

The complete ten-file device seam reuses the existing whole training-engine
regression command and its 600-second ceiling. A focused unit batch includes
the new device scope, existing model-device tests and related original worker
files/routes. Focused controller, docs, agent and architecture gates remain.
All regular support files are required; partial/mixed or explicitly broader
scopes keep normal controller coverage. No model, training, accuracy, provider,
UI or full-product qualification is run by the synthetic tests. Device-only
facts do not qualify whole-pipeline cleanup or parent acceptance.

### Exact original ordinary Trainer checks

The complete ten-file driver seam reuses the existing whole synthetic training
engine regression with its unchanged 600-second limit, plus eleven related
driver/device/original worker test entries. Focused controller, docs, agent and
architecture checks remain. Every regular support file is required; partial,
mixed and explicitly broader scopes preserve normal controller coverage.
Controlled SDK fixtures test exact receivers/calls/returns, background profiles,
replacement, failure and reference release. No actual model, training, accuracy,
provider, UI or full-product qualification is run or granted.

### Exact ordinary training source-call checks

The complete ten-file source-call seam preserves the existing synthetic training
engine regression and 600-second limit. Twelve related worker test entries and
nine focused controller modules retain earlier original/device/driver coverage.
Every regular support file is required; partial, mixed or explicitly broader
scopes keep normal controller coverage. Tests use inert SDK/source fixtures and
actual helper flow, with no downloads, models, accuracy or full-product run.
They qualify only the optional source-call component, not its parent task.

### Exact ordinary training output checks

The complete twelve-file serialization/output seam retains the existing
600-second synthetic training-engine command. Fourteen related worker test
entries include the source/device/driver/original families and existing
serialization tests; ten focused controller modules preserve prior routing
guards. Every regular support file is required. Partial, mixed and explicitly
broader scopes keep normal controller coverage. Tests cover original writers,
actual synthetic files, standard closed IO layers, observation limits and caught
metadata failure. Delegated model/generation/adapter and native-tokenizer writer
substitution is checked separately from ordinary configuration data updates.
No model/accuracy/download or full-product run is performed;
output-only support grants no whole-backend or parent qualification.

### Exact ordinary training pipeline checks

The complete twelve-file pipeline/worker seam retains the unchanged 600-second
synthetic engine regression, fifteen related worker test entries and eleven
focused controller modules. All regular support files are required; partial,
mixed and explicitly broader scopes preserve normal controller coverage.
Tests exercise the actual original normal pipeline and identity-specific routes
with inert SDKs, synthetic file IO and the original Future. Empty or missing
components, changed helpers, final-progress failure, private-entry substitution,
nested/foreign calls and validation-skip versus actual-reader closure are
covered. Default behavior remains checked. No real model, accuracy, download,
provider, UI or full-product run is performed; native/host and parent evidence
remain separate.

### Original ordinary-training client checks

The exact ordinary-training client cohort runs the whole original worker
composition and prior original transport regression files, the new fixed-family
session/HTTP tests, focused TypeScript checks and both host type/build checks.
Related control-plane controllers, docs, agent-support and architecture checks
remain required. Partial or mixed source changes, explicit broad requests and
missing/nonregular support retain normal selection or refusal. No test result
from this cohort grants worker capability, host activation, physical model or
parent qualification. These are feature-focused software checks; no model
download or accuracy test is included.

### Original ordinary-training Foundation checks

The exact Foundation cohort preserves the complete original worker/client
regressions, adds original-owner Foundation tests, and checks focused TypeScript
plus both host type/build configurations. Related controllers, docs, agent
support and architecture remain required. Missing/nonregular support, partial
or mixed changes and explicit broad requests keep normal selection or refusal.
This is feature-focused software evidence with inert processes/transports; no
model download, accuracy test, public activation or parent pass is included.

### Original ordinary-training routing checks

The exact routing cohort preserves whole original worker/client/Foundation and
existing registry/router regressions. It adds the fixed normal-training
registry, shared/Desktop/composed routing and shared passive DTO cases, related
port checks, focused TypeScript and both host type/build checks. Related
controllers, docs, agent support and architecture remain required. Missing or
nonregular support, partial/mixed sources and explicit broad requests retain
normal selection or refusal. No download, model accuracy, full-system run,
public activation or parent qualification is included.

### Original normal-training application checks

The exact application cohort adds the real normal use-case lifecycle tests with
inert runtime/storage ports and exclusive synthetic staging. It preserves the
whole existing standard/private training, original Model validation/download,
worker/client/Foundation/registry/router and port regressions. Focused types,
both host type/build configurations, related controllers, docs, agent support
and architecture remain required. Partial/mixed changes, missing/nonregular
support and explicit broad requests retain normal selection or refusal.
No model download, accuracy check, full-system run, default host activation or
parent qualification is included. Windows junction-denial fixtures require the
normal Windows environment; preserve sandbox failures instead of weakening them.


## Normal training admission checks

The exact `ORDINARY_TRAINING_ADMISSION_SCOPE` selects the normal admission, actual Desktop normal use-case/session/reconciler and related durable/SQLite regressions plus strict changed/production types. The unchanged generic TrainModel fixture remains mandatory Node coverage, with its independently reproduced baseline strict mock-typing debt preserved. Every required source must be regular and available; partial/mixed scopes or explicitly broad checks retain the normal controller. This focused component profile is not full host or parent qualification.

The original normal-session completion cache additionally requires the entire
application start to close and positively completed application cleanup. Native
exit and a known-unused task do not bypass held or failed staged-file cleanup.
The existing terminal/result continuation, safe permission-denial cleanup or
proved runtime-stop continuation supplies that fact; intentionally retained
result output keeps its existing review/Save owner. The independent initial
queued-admission race and its failed evidence remain preserved.

Direct-session group fixtures explicitly simulate original application-start
closure and successful no-files cleanup. They assert that native completion
and known nonissue alone cannot close a group without that cleanup fact.


## Original validation registration checks

The complete fixed `VALIDATION_RETENTION_SCOPE` selects actual original validation application/Desktop, settlement-group and normal-training regression files plus strict changed/related types. All registered support sources must remain regular. Partial/mixed scope, missing support or explicitly broad checks retains the ordinary controller. This focused registration profile does not qualify Root activation, native/restart or the parent task.


## Original download registration checks

The complete fixed `DOWNLOAD_RETENTION_SCOPE` selects original download application/Desktop, normal and imperative result paths and related validation/training regressions, plus strict changed/related types. Every registered support file must remain regular. Partial/mixed scope, missing support or explicit broad checks retains the ordinary controller. This focused source-registration profile is not parent or actual host/native/restart qualification.


## Original Context lifetime checks

The complete fixed `CONTEXT_RETENTION_SCOPE` selects the actual normal/admitted Context application lifetime, default generation, original unused handoff and headless execution/result fixtures with strict changed/related types. All registered support must be regular; partial/mixed scope, missing support or explicit broad checks retains the ordinary controller. Controlled tests use inert native ports and fresh synthetic staging. This focused proof does not qualify actual Root/global/native/restart or the parent task.

The new Context lifetime type cohort keeps strict checking for changed and
compatible related roots. Two unchanged headless Context execution/result test
fixtures remain mandatory executable Node coverage with all regular-support
guards. An exact committed-production AST comparison reproduced their same
59 pre-existing mock/literal typing errors. This baseline debt remains recorded;
no compiler flags, existing type profile or broader gates are relaxed.

## Normal Desktop queued download admission checks

The exact `DESKTOP_QUEUED_DOWNLOAD_ADMISSION_SCOPE` selects shared original admission, actual Desktop queued downloads, existing training/validation and default/direct download regressions, plus strict changed/related types. Every required support file must be regular. Partial/mixed scope, missing support and explicit broad requests keep ordinary controller coverage. Memory/SQLite and inert native tasks exercise original policy, owner and reconciler. No downloads, accuracy or full suites run; no Root/global/native/restart or parent pass follows.

## Managed queued download family checks

The exact `MANAGED_QUEUED_DOWNLOAD_ADMISSION_SCOPE` runs real Managed/Desktop composition, original owner/reconciler/policy and shared admission regressions, strict changed/related types and the existing server TypeScript build program. Fixtures use inert native tasks and memory/SQLite stores; no downloads, model accuracy or full suites run. Complete regular support is required; partial/mixed changes, missing support and explicit broad requests retain ordinary controller checks. Fresh exact-target Work can qualify the queued family; it grants no Root/global, direct, native-host, restart or parent pass.

## Direct download family checks

The exact `DIRECT_DOWNLOAD_ADMISSION_SCOPE` combines shared direct/queued delivery, actual Desktop/Managed admission, original imperative wait/result-history/ownership and related training/validation regressions. The public Root/API fixture keeps its original Vitest runner. Strict changed/related roots and the existing server TypeScript build program remain. All known support must be regular; partial/mixed scope, missing support and explicit broad requests keep ordinary controller coverage. Only inert runtime handles and synthetic memory/SQLite/filesystem fixtures run; no transfers, models, accuracy or full suites. Fresh exact-target Work qualifies only this direct family, with Root/global/native-host/restart and parent duties separate.

## Original Context normal-start checks

The exact `CONTEXT_START_INVOCATION_SCOPE` reuses original Context native/control/cleanup and default/admitted regression cases, with strict changed and supported related roots. The two unchanged legacy headless fixtures retain mandatory executable coverage and their previously documented baseline typing debt. Regular support sources are required; partial/mixed scope, missing support and explicit broad requests retain the normal controller. Only inert native handles and fresh synthetic bytes/files are used. No model, download, accuracy or full-suite run is included; normal host/Root/restart/native-host and parent qualification remain separate.

## Normal Context generation family checks

The exact `CONTEXT_GENERATION_ADMISSION_SCOPE` includes shared delivery, original Context input/native/control/cleanup and browser regressions, actual Desktop/Managed reusable composition, strict changed/related roots, the existing server build and actual Root/API Vitest fixture. Keep the two unchanged Context legacy fixtures as mandatory Node coverage with their documented pre-existing typing debt. Missing/nonregular support, partial/mixed paths and explicit broad checks retain conservative controller coverage. Fixtures use synthetic bytes, inert native tasks and memory/SQLite state; rebuild substitutes only its independently tested metadata-detail boundary. No model/download/accuracy/full-suite or installed-host qualification is included.

## Original Context operation invocation checks

The exact `CONTEXT_OPERATION_INVOCATION_SCOPE` adds the optional private port and per-operation source capabilities to the existing complete four-file original/default/admitted Context operation and registry cohort. Strict changed/source roots preserve the previous supported type set; all original executable coverage remains mandatory. Complete regular support is required; partial/mixed scope, missing support and explicit broad requests retain the ordinary controller. Fixtures use inert prepared tasks and fresh synthetic local files only. No actual model/download/accuracy/full-suite or installed-host check is included; application/normal host binding and complete-family/Root/restart/native-host/parent qualification remain separate.

## Original Context browser invocation checks

The exact `CONTEXT_BROWSER_INVOCATION_SCOPE` executes the new application original-call cases, existing normal browser and approved-query cases, and the four-file original runtime/default/admitted/registry cohort. Strict new and supported related roots retain original coverage. The actual browser/query owner and input/runtime support must be regular files; partial/mixed changes, missing support and explicit broad requests retain the normal controller. Application tests use synthetic ports and original policy; runtime tests use inert tasks and fresh local files. No model/download/accuracy/full-suite or actual-host test. Normal host and complete-family/Root/restart/native-host/parent qualification remain separate.

## Normal Context operation feature checks

The exact normal-context-operation-admission cohort retains original browser/runtime/admitted-query, normal generation/shared ownership and existing Root API regressions, strict affected types and server build. Focused controller selection requires the complete 15-path scope and regular supporting sources. Mixed/partial/missing/nonregular support or explicit broad requests keep conservative coverage. These are feature checks with synthetic native handles/files, not model accuracy, installed-host or whole-software qualification.

## Supported training and validation feature qualification

The exact supported-training-validation cohort checks the current original training/validation sources, Desktop normal shared-admission composition, existing Core/SQLite broker/task-book custody and actual Managed Root/public-training regressions. Strict affected roots and server build remain included. Exact scope and complete regular supporting sources are required; unknown/partial/broad/missing/nonregular cases retain conservative controller coverage. No guarded Tiny attempt, download, accuracy rerun, whole-software suite or installed-host pass is selected.

## Original conversation invocation checks

The exact original-conversation-invocation cohort checks private source capture, original/default adapter retention, native session/foundation, Desktop/Managed original settlement, published conversation and application context validation. Strict changed/related supported roots and controller/docs/agent/architecture remain. Complete10-path scope and regular prerequisites are required for focused selection; partial/mixed/explicit broad or missing/nonregular support retains conservative coverage. No model/download/accuracy/full-suite or installed-host qualification is selected.


## Normal conversation family checks

The exact 19-path normal-conversation-admission cohort runs original/default conversation, lazy capture, shared ordinary Submit in memory/SQLite, published session/release authority, Desktop/Managed headless and original settlement regressions. It adds strict supported affected roots, Desktop type compatibility and server build, plus controller/docs/agent/architecture. All regular prerequisites are required for focused selection. Partial/mixed scopes, explicit broad checks or missing/nonregular support keep conservative coverage. It runs synthetic tasks only: no downloads, accuracy tests, guarded Tiny attempts, installed-host journeys or full suites. Root-wide and parent qualification remain separate.


## Original vision training driver checks

The exact nine-path vision-training-driver cohort runs the complete ordinary driver, existing multimodal, device and pipeline Python modules with inert SDK objects and small synthetic files. Exact controller/docs/agent/architecture checks remain. Every regular source/support file is required for focused narrowing; partial/mixed/explicit broad and missing/nonregular support retain conservative coverage. This source component grants no original source/output/device/native closure, normal admission activation, real training/accuracy, installed-host or parent pass.


## Original vision output checks

The exact twelve-path vision-training-output cohort runs five complete focused Python modules: output scope, shared serialization, existing multimodal, driver and pipeline. It uses inert SDK objects and tiny owned files. Exact controller/docs/agent/architecture checks remain; every regular prerequisite is required for narrowing. Partial/mixed/explicit broad or missing/nonregular support retains conservative coverage. This component supplies no complete source/device/Future/native custody, normal activation, real training/accuracy, installed-host or parent qualification.


## Multimodal input lifetime checks

The exact eight-path multimodal-input-lifetime cohort runs five focused worker modules: input lifetime, existing multimodal, driver, output and pipeline. Tiny installed image/array/Parquet fixtures use inert model interfaces. Exact controller/docs/agent/architecture remain. Complete regular prerequisites are required; partial/mixed/explicit broad or missing/nonregular support retains conservative coverage. No models, training/accuracy, installed-host, whole-software or parent qualification is selected.


## Original vision producer checks

The exact fifteen-path producer cohort runs ten complete related Python modules, original normal/shared/Desktop Model ownership and IPC Node modules, strict affected roots and Desktop type compatibility, plus controller/docs/agent/architecture. Complete regular support and the exact scope are required; partial, mixed, missing/nonregular or explicit generic requests retain conservative coverage. Synthetic files and inert SDKs qualify software ownership; actual native/model/installed/Root/restart and parent checks remain separate. No model quality or whole-software suite is selected.


## Original diffusion device-group checks

The exact eight-path device-group cohort runs five complete related Python modules: group, existing single-device/device completion and original text/vision pipelines. Controller/docs/agent/architecture remain mandatory. Every regular support file is required for narrowing; partial, mixed, missing/nonregular or explicit broad requests retain normal coverage. Inert device metadata supplies no whole diffusion, native/installed, normal/Root/restart, model accuracy or parent qualification.


## Original diffusion manual-loop checks

The exact ten-path manual-driver cohort runs six whole related Python modules: manual loop, existing Trainer, three-model device group, multimodal recipes and original text/vision pipelines. The original recipe uses inert SDKs; no model, accuracy or native/host test runs. All regular support is required for narrowing. Partial, mixed, missing/nonregular and explicit broad requests retain normal controller coverage. Documentation, agent-support and architecture gates remain. Component checks grant no whole diffusion, normal/Root/restart, task or parent pass.


## Original diffusion source/input checks

The exact twelve-path source cohort runs eight complete related worker modules: diffusion, text and vision source, image lifetime, manual recipe, multimodal compatibility and both original pipeline families. Only tiny input files and inert model SDKs run. Documentation, agent-support and architecture remain required. Every regular support file is required for narrowing; partial/mixed, missing/nonregular and explicit broad requests keep normal controller coverage. These checks provide no installed model/native, complete diffusion, normal/Root/restart, task or parent pass.


## Complete original diffusion producer checks

The exact fifteen-path producer cohort runs fifteen whole related worker modules, original normal/shared/Desktop Model and IPC Node tests, strict affected roots and Desktop types, plus controller/docs/agent/architecture. Every regular support file is required for narrowing; partial, mixed, missing/nonregular and explicit broad requests retain conservative coverage. Inert SDKs and tiny files qualify the software flow and its denial paths. No installed-model/native/host, accuracy, Root/restart or parent pass follows, and no whole-software suite runs.


## Original image runtime checks

The exact ten-path cohort runs eight related ComfyUI/protocol/router/application Node modules, strict affected types, and controller/docs/agent/architecture. Complete regular support is required for narrowing; partial, mixed, missing/nonregular or explicitly broad requests keep conservative coverage. These inert feature checks supply no installed-model/native, normal-host/global/restart or parent qualification.


## Normal image-generation checks

The exact twenty-three-path cohort runs the original image runtime, router/application/shared/Desktop ownership, related normal automation and API/IPC modules, strict affected roots, Desktop compatibility and server build. Controller coverage includes complete bounded support registry/lineage/site tests for the changed metadata. Automatic probing stays within16files per batch; exact narrowing requires every regular support file. Partial, mixed, missing/nonregular or explicit broad requests retain conservative coverage. No actual image model, native/installed UI, accuracy or full-software suite is selected.


## Original Dataset model resource checks

The exact ten-path cohort runs eight complete related Python modules for the original Dataset producer, example generation, OCR, model/device guards, local generation, data quality and similarity checks, plus controller/docs/agent/architecture. Complete regular support is required; partial, mixed, missing/nonregular and explicitly broader requests keep conservative coverage. Inert software tests do not qualify original source loading, offload, worker/Future, normal hosts, cleanup, restart or parent work.


## Original Dataset worker checks

The exact ten-path cohort runs eleven focused worker targets: the original Dataset protocol/resource checks, existing conversation/Context/validation/download/training protocols, worker dispatcher, model-source controls, Dataset producer and original approved-training route regressions. The last target is the existing route-only test class; no native training or model qualification is selected. Controller/docs/agent/architecture accompany them. Complete regular support is mandatory for narrowing; partial/mixed/missing/nonregular or explicitly broader requests keep conservative coverage. Local loopback permission is needed by the in-process Windows TestClient. No source/loading, normal-host, cleanup, global/restart/native or parent pass follows from these software checks.


## Original Dataset client checks

The exact thirteen-path cohort runs thirteen complete related Node modules for the Dataset session/owned HTTP boundary, every existing original family and generic HTTP/protocol compatibility, plus strict affected types and controller/docs/agent/architecture. Complete regular support is required for narrowing; partial/mixed/missing/nonregular or explicitly broader requests keep conservative coverage. Fetches and process/credential observations are inert. No real provider, model, source/loading, normal-host, native/restart or parent qualification is implied.


The fixed original Dataset runtime cohort selects complete related Foundation,
registry/router and client modules plus strict affected types for the exact
16-file scope. Its controller route requires every support file, preserves
broad explicit requests and refuses partial, mixed, missing or nonregular
support. This is feature-level software evidence with inert producers, not a
normal application, model, native, parent or whole-suite pass.

The fixed original Dataset application cohort runs eleven complete application,
source-isolation, quality, OCR, versioning, approved-local and reconciler modules
plus strict affected types. It requires the exact fourteen-path scope and complete
regular support. Partial, mixed, missing, nonregular or explicit broader requests
retain conservative checks. Tiny filesystem fixtures use inert runtime handles;
they qualify no actual model, host, worker advertisement, native execution,
global lane, restart or parent. Keep separate review/Save and physical cleanup.
The same cohort includes complete version finalization/documentation modules.
It covers current nested permission, pending parallel reads and preservation of
referenced bytes after an uncertain commit or withdrawn result reply.


The fixed `dataset-generation-source-python` cohort runs nine complete related
Dataset/source/device/generation modules. Its exact 13-path controller route
requires regular support files and preserves broad explicit, mixed or partial
requests. Source SDK fixtures are inert; no model accuracy, installed host,
native or parent qualification is implied. Windows junction and ASGI loopback
fixtures require their normal platform permissions, never guard relaxation.

The fixed `desktop-normal-host-admission-node` cohort includes actual Root/IPC
Model, Context, Dataset and image admission, cross-family retirement and held
proof, plus complete related normal producer, ordinary/published conversation,
startup, admission and transport modules. Changed Root/test strict types and
whole Desktop types accompany it. Only the complete nine-path source scope,
every regular support file and exact reversible Root additions permit related
controller routing. Unknown, broader, missing or nonregular input keeps broad
checks; explicit generic checks remain. The old Model-only cohort cannot qualify
this broader Root. No model, download, accuracy, native or full-system run is
included. Actual installed-host conversation/readiness remains separate evidence.

The earlier `desktop-model-root-admission-node` cohort includes actual Root/IPC
selection, whole existing Root/startup, original Model producers, shared admission
and IPC/contract tests. Strict changed Root/test types and whole Desktop type
compatibility accompany it. Only the exact eight-path scope, every regular
support file and reversal of the exact optional Root additions can narrow the
controller. Unrelated Root edits, missing/nonregular support, partial/mixed work
and explicit generic requests retain broad coverage. These controlled software
fixtures use no model, transfer, accuracy run, native job or full-system suite.
The actual Root tests include original known-unused cross-family handoff and
shutdown, plus an unknown original fact that must stay busy until its own proof.

The fixed `host-automation-assembly-node` cohort retains the whole shared host
factory, admission services, platform state, original completion group/scope,
assistant and every supported normal producer-family test module. Its strict
type companion checks the changed factory and tests. Only the exact eight-path
scope with all 33 regular support files may narrow the controller. Partial,
mixed, missing, nonregular and explicitly generic requests keep standard checks.
These are memory/SQLite software fixtures with no runtime, model, provider,
installed-host or parent qualification. Root selection stays separate.

The fixed normal Dataset cohort combines complete application, worker/source,
resource, normal automation-family, Desktop/Managed, IPC/API and compatibility
modules. It adds strict affected/host types and the server build. Only the exact
26-path scope and regular support can narrow the controller. Existing reversible
source checks protect unrelated Managed Root, worker and shared delivery code;
exact metadata guards preserve earlier support and plain descriptions. Partial,
mixed, unknown, changed or explicitly broader work retains conservative checks.
Worker modules need normal local ASGI permissions. Fixtures use tiny owned files,
memory/SQLite and inert model interfaces. No model/provider/download/accuracy,
installed/native or full-suite pass is implied. Portable component support names
exact completed Work/receipt/review references and limitations; it cannot change
task, increment or roadmap qualification.


The fixed `managed-normal-host-admission-node` cohort runs the complete Managed
Root/lifecycle, original supported producers, shared admission and affected API
modules. Its API companion uses the existing exact-collection Vitest adapter for
actual Root routes and original download compatibility; strict changed types and
the real server build also run. Only the exact ten-path scope, all regular support
and reversible optional Root changes may narrow controller checks. Partial,
mixed, unrelated Root changes, missing/nonregular support and explicit generic
checks remain broad. Native Promise/Boolean and current request-authority refusal
tests use inert capabilities, with no model, download, accuracy or native job.
Normal Managed training/validation routes remain absent; global/broker/restart
and final installed-host qualification are separate.


The fixed `headless-original-download-node` cohort runs the complete approved-source
application, shared plan execution, both host-plan owners, original source/normal
compatibility, training-registration, original scope and shared admission modules.
Strict changed types, Desktop types and the real server build accompany it.
Only the exact seventeen-path scope, all 49 regular support files and reversal
of the exact five guarded application/shared/host edits can narrow controller
coverage. Partial, mixed, unrelated, missing/nonregular and explicitly generic
work remains broad. Tests use inert source capabilities and owned metadata
fixtures. No actual download, model quality, native job, paid provider or full
product suite is included; common Root/broker and final qualification are separate.


## Original approved Context registration checks

The exact15-path Context generation/rebuild cohort runs all22 related Node test
modules and the existing Vitest bootstrap module, strict affected source/test types, Desktop types, server build,
documentation, agent support, architecture and both full selected controller
modules. It requires all50 confined regular support files and four reversible
source guards. Presence is not a test pass. The original16-file availability bound
is unchanged; larger support is checked in every bounded batch. Missing or
nonregular support, partial/mixed scope, unrelated edits and explicitly generic
checks retain broad fallback. The cohort starts no model, download, accuracy,
installed-native, provider or full-system run and grants no parent completion.

Actual byte-publication fixtures need the supported Windows atomic hard-link
primitive. A sandbox denial remains a failed receipt; it does not justify changing
publication controls. Run the unchanged bounded fixture in an authorized process
that supports that primitive, preserving earlier failure and baseline evidence.

## Original Context-query focused checks

The fixed `headless-original-context-query` cohort covers original runtime/application lifetime and selected shared/Desktop/Managed query producers. It runs whole relevant Node modules, the Context bootstrap with the existing Vitest runner, strict touched types, Desktop types, server build and repository documentation/agent/dependency-direction gates. Exact scope, reversible source guards and every confined support batch are required; partial/mixed work, unrelated edits, missing/nonregular support and explicitly generic checks retain broad fallback. It does not run models, accuracy checks, installed-native workers, paid providers or full-system qualification.

## Existing-format roadmap record packing

When the original v2 packing exceeds its physical budget, the encoder may try one bounded alternative: use the eligible leaf-count ceiling and give frequent text values shorter reference indices. If both existing candidates still exceed the bound, one dependency-respecting reorder of the smaller candidate gives frequently referenced ready nodes shorter indices. This includes shared containers as well as text leaves. It performs no iterative search. Existing successful v1/v2 bytes, decoder rules, complete history and every size/graph/expansion limit remain unchanged. Exact byte admission, full preflight and independent roundtrip remain mandatory. The focused packing cohort includes codec and canonical engine tests, Python control-plane and Node consumers, and negative routing/support checks; it grants no roadmap completion or capacity-policy change.

## Original provided-row focused checks

The fixed original-provided-Dataset cohort covers the actual retained application and both selected plan owners with synthetic local sources, inert native capabilities and real metadata fixtures. Include default local admission, original Dataset lifecycle/normal-host, source/quality/version, shared broker and related host regressions, strict affected types, Desktop types/server build and repository gates. Exact scope, original source guards and every confined support file are required; unrelated/mixed/partial or explicitly generic work retains broad fallback. No model, accuracy, installed worker, external provider or full-system qualification is inferred.

## Original headless conversation feature checks

The fixed `headless-original-conversation-*` cohort keeps whole related application, original/lazy/ordinary adapter, reservation, both host and public transport modules. The Managed public module runs through the proper Vitest helper; strict changed roots, Desktop types, server build, docs/agent/controller/architecture accompany it. Narrow routing requires the complete known scope, every regular bounded support file and exact reversible original source guards. Partial, missing, nonregular, unknown or explicit generic work retains conservative checks. No model, accuracy, installed-host or full-software qualification follows from these feature checks.

The focused original System-task cohort checks actual original build/reference-test
owners, both configured host producers, concrete reference-runtime capabilities and
related controls. It uses synthetic systems and inert native contracts, without
model/accuracy/download or full-system jobs. Its complete guarded scope is needed
to narrow controller routing; explicit generic checks and missing, nonregular,
unknown or broader source retain ordinary coverage. Parent and actual-host
qualification remain separate.


The private shared-host assistant cohort covers inert original assembly, actual
configured Desktop/Managed Roots, original Dataset/conversation and deferred System
bridges, and the existing broker/controller/normal admission regressions. Strict
changed source/tests, Desktop types and server build accompany it. Only a complete
known source scope with exact reversible changes and all regular support files
may narrow the controller plan. Explicit generic checks, partial/mixed scope,
source drift or missing/nonregular support retain the broad plan. This cohort
starts no models, downloads, installed host, paid provider or full-system suite;
its receipts do not qualify public activation or parent outcomes.

The original headless read lifetime cohort runs actual Desktop/Managed read
handlers through the finite broker, plus source, Root and current-scope
regressions. It tests closed read I/O independently from held native ownership,
strict registration failures, unsupported Promise hooks and reentry. Changed
source/tests and both Root builds receive type checks. This is component evidence
for shared chat admission; it starts no model and grants no integrated task pass.

The private external-client cohort uses the actual finite broker, original read
handler and in-app controller with synthetic credentials and inert native owners.
It checks shared admission, late owner/control/port changes, original retirement,
unknown acknowledgements, passive malformed records and reentry through final
reply checks. No provider request, model or installed host is started. Component
receipts do not qualify shared business controls or public/global/restart work.

This cohort also checks explicit routing scope, original finite-adapter nonentry,
schema refusal without a stuck reservation, and nested validation that cannot
conceal native ownership. Actual forward entry still requires original witnesses.

The focused external-chat ownership cohort also covers the private retained-client
observer and closed-chat handoff. Keep original finite broker/controller, normal
outer-delivery and both-host Root checks plus strict changed types. Its complete
known scope includes exact historical support references and plain copy, with the
related registry/projection tests. Original source guards and every regular support
file remain required; mixed, missing, changed or explicit generic requests retain
conservative coverage. These component checks run no model or full-system suite
and grant no task or parent pass.

The same focused chat-ownership cohort covers the original bounded in-app
unretired-custody signal and actual prepared boundary handoff. Include its whole
application service tests, controller/finite/external/retained owner files, strict
changed types and both-host Root/build checks. Historical support retains exact
completed earlier Work references with source-bound plain copy. Controller checks
use defining-module discovery selectors so fixture imports and every intended
related case are collected. Local HTTP fixtures need loopback access; sandbox
denial is not a product result. Preserve failed traces, every original guard and
generic fallback. These focused components grant no task, host or parent pass.

This exact chat cohort uses the existing full normalized-file hash guard for
each changed TypeScript file. It rejects any unexpected byte change and retains
bounded regular-file/no-alias checks and generic fallback. Independent review
still assesses the actual diff against Git; no source-text reversal copies are
needed in the catalog for this cohort.

### Original task-control component checks

The existing durable-coordinator cohort also covers the exact original task
control slice. It runs whole coordinator/local/durable-state and transaction
modules with strict affected types. Focused controller selection requires the
complete known scope, all regular support files and exact normalized source
hashes. Partial, mixed, changed-source and explicit generic requests retain
normal coverage. These checks start no model/provider or installed host and do
not qualify source-family activation, a complete task or the parent roadmap.

### Original finite task-control checks

The existing external-client cohort covers canonical original task-control
selection, whole original scope/shared assembly and existing broker/controller,
read-lifetime/admission tests, plus actual both-host Root peers. Strict types cover
all six changed TypeScript files. Complete regular support and exact normalized
source hashes are required before focused controller selection. Only its routing
and core focused controllers run for this source-only slice; unchanged supporting
record parsers are not rerun. No support metadata is edited. Unknown/mixed/missing
source, drift or explicit generic requests keep their normal coverage. These are
component checks, with no model/provider/native or parent qualification credit.

The shared-chat source-integration cohort also covers actual original producer
transitions through both chat consumers and the original Dataset status fix.
Its successor Work can carry explicitly owned unfinished source in its baseline.
Keep all twelve affected TypeScript files under current source guards and strict
checks, and rerun the complete producer/controller/Root cohort. Exact baseline
delta routing must not omit carried source from verification or independent
review. Preserve earlier failed receipts and advisory findings. Synthetic
provider/runtime ports and approved saved-Context test bytes do not qualify
installed models, provider access, public activation or the parent roadmap.

Integrated host-exclusion checks also cover the complete normal-entry producer
cohort and the new cross-family normal/approved-training journeys. Keep current
source guards and strict types for the tool outcome, both consumers and their
original source tests, plus the existing both-host Root/build peers. Busy is
known non-entry, never a substitute for unknown cleanup or current authority.
These feature checks use inert native/provider ports and do not repeat accuracy,
download, installed-host, provider or whole-system qualification.

The restart-custody cohort combines both chat consumers, the original durable
and retained coordinators, actual SQLite reopen and a fixed hidden writer that
exits before cleanup. Keep whole related unit modules, strict source types and
both-host composition peers. Exact source guards and required-file checks may
narrow the controller; partial scope, unexpected bytes or an explicit generic
request retains its normal checks. No model, accuracy or full-system test runs.


The source-bound `frontier-app-request-node` and `frontier-app-request-types`
cohort checks bounded app requests, the private ledger, actual original shared
controller and IPC/HTTP delivery. It runs 16 complete feature/ownership test
modules, strict checks for 37 pinned TypeScript sources and four existing Root
peers. The exact controller tests cover this profile and both affected prior
routing profiles. Explicit complete checks can cover adopted predecessor source;
unknown paths, missing/nonregular support, source drift or explicit generic
checks retain generic coverage. Commands and existing time limits remain fixed.
This cohort grants no default app activation, task/parent completion, actual
provider, installed-host, model or whole-roadmap qualification.

The `desktop-frontier-owner-node` and `desktop-frontier-owner-types` cohort adds
Desktop current-document ownership, actual Root Settings/protected synthetic-key
and stored-sharing-policy proof, main/preload wiring and original-handler result
publication checks. It retains complete related app/controller/admission suites,
original Root peers and the unchanged whole preload regression file. No provider
request, model process, accuracy check or full-system run is included. Only the
complete known scope and pinned regular sources permit focused controller routing;
unknown/partial work, missing support, source drift and explicit generic checks
keep conservative coverage. Existing time limits remain unchanged. This is
partial Desktop support, not task, parent or actual-host/provider qualification.

### Managed assistant feature cohort

The source-bound Managed assistant cohort includes the complete original app,
admission, restart, Desktop and Root checks plus authenticated browser document,
request-local decision, original action/approval owner, bootstrap parser and
shutdown tests. It covers adopted unqualified shared source explicitly. Strict
types include the same source. Existing Root peer commands and time limits stay
in place. Unknown, partial, missing, nonregular, drifting or explicitly generic
requests retain ordinary coverage. This routing supplies no permission, model
quality result, real-provider qualification or parent-roadmap completion.

## Assistant drawer feature checks

The `frontier-tasks-*` successor cohort covers finite task contracts, same-owner
application controls, original Root ACK/continuation and read IO, drawer recovery,
task UI and original approval/notification regressions. It includes strict types
and the existing server/thin builds. Controlled fixtures run no real provider,
model download, training or accuracy test. Exact scope, required regular files
and code guards constrain narrowing; drift or a broader/partial scope preserves
conservative routing. Parent and actual-host qualification remain separate.

The exact drawer cohort runs new controller/host-client tests, actual shell and
drawer interactions, original modal/plan/notification regressions, strict changed
UI/client/root types and the thin build. Browser ES-module clients use the
existing exact-file Vite test adapter. Complete known scope, regular support and
pinned source are required for focused controller routing. Missing support,
unknown or broader edits and explicit generic checks retain conservative
coverage. These checks run no real provider, model, accuracy or aggregate suite.

The fixed original-plan foreground check cohort keeps the complete existing
Desktop assistant owner suite and adds original plan, background-lifetime and
default Root submit/status regressions. It checks strict types for the changed
sources and their tests. Only the exact component scope with all regular support
files and reviewed original-source fingerprints selects this cohort. Partial,
duplicate, unknown, missing or drifted inputs retain conservative routing. This
cohort does not run or qualify installed apps, models or paid providers.
The complete owner program, original native-producer regressions and remaining
plan regressions run as three checks with the same five-minute per-program
limit. Every test file runs exactly once across those checks.
The fixed correction scope retains checks for all adopted sources and the same
complete source guards. It grants no shortcut to another partial scope.

The Desktop assistant journey also adopts the existing native-control fixture.
Its initial proposals use the same real ordinary metadata policy and store; all
execution, task controls and settlement stay on the captured owner. The fixed
ledger-only status fixture keeps its no-background fence. The exact full or
correction scope checks every original source and adopted transport fingerprint.
Partial, missing, changed and unknown source scopes retain conservative routing.
The complete existing owner program and the single real Desktop case remain;
controlled replies grant no actual provider, model or parent qualification.
An unrelated shared README, diagnostics or catalog edit cannot select this
packaged journey. Its connection assertion selects the owning status paragraph,
so the nested progress indicator cannot make the locator ambiguous.
An accepted native build or test can end its model turn as unconfirmed while
the original task continues. Require its newly captured task card and confirmed
original settlement before retiring the chat. A fresh chat may read only the
same stored approval and replay that exact accepted step. Require a replayed
result; never create a replacement plan or retry an unknown start.

The `system-control-foreground-*` component cohort covers the three fixed
Desktop System report/cancellation foreground sources. Only its complete
eleven-file scope, all current source guards and every regular support file
select eight whole relevant feature test files and four strict type roots.
The files run once across three programs; each keeps its six-minute limit.
Partial, duplicate, foreign, drifted or explicitly generic scopes keep normal
coverage. Shared documentation or catalog edits alone cannot select the cohort.
It runs no packaged UI, provider, model or aggregate suite. Actual host closure
and the separately audited Model/Data foreground paths remain pending.

## Managed assistant bootstrap checks

The exact `managed-application-*` component cohort retains whole related Managed
Settings, assistant ownership, shared assembly, document and admission tests.
Strict affected types and the server build accompany focused runtime tests.
Whole-source guards and regular support files constrain the shortcut; partial,
unknown, duplicate or explicitly generic scopes keep conservative routing.
This cohort makes no installed-host, real-provider or parent qualification claim.

## Model cancellation lifetime checks

The exact `model-cancellation-*` component cohort retains the whole original
download/training ownership, fixed foreground lifetime, shared invocation and
app forwarding test files. Strict affected host types and server build remain.
Current whole-source guards and regular support constrain the exact scope.
Partial, duplicate, unknown or explicitly generic requests keep normal routing.
The corrected original-factory differential must fail before the fix and pass
afterward. A source callback or cancellation acknowledgment is not native
shutdown evidence. These checks run no real model, download or accuracy trial
and supply no installed-host or parent qualification.

The reviewed owner-fixture correction adopts the same complete component and
all whole-file checks through its exact five-path baseline delta. It retains
all source guards and regular support. Ordinary authorized metadata setup uses
the same original state before selected broker execution. The selected native
owner and refusal assertions remain; foreground registration is counted before
native-factory selection. This changes fixture setup only, never product policy.

## Original file-preview component checks

The exact `data-preview-*` cohort keeps original selection/publication, app
forwarding, original invocation and Root shutdown tests. The new actual Desktop
Root case uses its original store and shared assembly without a provider/model.
Whole-source guards and regular support constrain the complete15-path change
or the declared16-path scope with its optional related selection-test update.
Unknown, partial, duplicate and explicitly generic requests retain normal checks.
Strict affected types and server build remain. The original hook and current
permission decide publication; source I/O is not native cleanup proof. These
checks grant no installed UI, provider-transfer or parent qualification.

## Managed assistant workflow checks

The fixed `managed-assistant-journey-*` cohort checks the declared complete
feature scope against current whole-source guards and regular support. It keeps
whole original host, forwarding, ordinary admission and ownership regressions,
strict affected types, server build and repository gates. The actual bounded
server/Chrome/PostgreSQL journey uses original protected Settings, the drawer,
sharing and plan approvals, multi-component System build/test owners and cleanup.
Its private parent bootstrap installs the existing local provider fixture before
app construction. Unknown messages, disconnect, send failure and timeout refuse
startup. No key is sent to the fixture; no real provider fallback exists. The
fixture frames protocol only and cannot execute a tool or invent its result.
No model, accuracy, real-provider or parent qualification follows from a fixture
or component pass. Partial, unknown and explicit generic scopes keep normal checks.

The Managed fixture preserves the original login public-key GET only for its
exact constructor-owned HTTPS loopback `/jwks` endpoint. Authorization, cookies,
bodies, redirects and unrelated endpoints are not admitted through that path.
All model-provider requests still use the existing closed synthetic transport.
The app's actual issuer verification and tenant policy remain in place.

The journey performs the existing authenticated asset-library setup before pure
headless build preparation and verifies original published trusted built-ins.
It records that prerequisite separately. It does not qualify a zero-setup build
on a fresh host or permit read-only headless requests to install implementations.
The complete scope and exact eight-path correction after source adoption both keep
all whole-source guards, regular support and the same ten checks. Inspect the
actual Work's plan; its adopted baseline can differ from its write scope.
The exact four-path source-adoption update (catalog, routing test and these two
helper guides) also requires every original source guard, regular support file
and all ten checks. It supports fresh qualification after a separate reviewed
checkpoint. Metadata alone supplies no feature pass; individual files and
partial, duplicate, mixed or explicit generic requests keep conservative routing.
The related download and training fixture suites keep ordinary authorized plan
setup separate from captured execution and require both foreground and native
closure. The browser journey observes one original native dispatch for up to
35 seconds, within its unchanged 60-second chat limit. It rechecks the stored
approval in a fresh execution chat; no original work is retried or assumed closed.
Only this fixture's authenticated built-in-library GET has a 30-second setup
bound; other fixture HTTP requests keep 10 seconds. Original finite HTTP failure
codes are recorded without inspecting thrown messages or exposing response text.

If the original Managed assistant stops waiting for an Asset edit, the private
host report can show whether the authoring owner entered, committed, settled
or threw. The exact child also reports close stages. The parent records the
original close acknowledgement, disconnect and exit separately. A missing
stage leaves the outcome unknown. These fixed stage labels and timings do not
include request data and do not qualify an edit, tool reply or shutdown.

The in-app Asset portfolio gives the exact approved release action a fresh
chat. It rereads the saved approval before dispatching the action once. Later
actions carry the revision returned by the prior successful action. The
existing preparation owner still reads the live revision and checks action
eligibility before any approval or effect. If the measured journey completes
over its duration target, the report keeps the measurement and fails after
the existing terminal checks. The Managed fixture also records time spent
waiting for the local provider boundary and sharing controls. The original
time targets and per-chat limits apply. The Managed fixture observes the
exact approved form edit and release runtime action through the end of
their original chats. Ordinary provider waits retain the twenty-second
limit. A timed-out action supplies no confirmation and is never retried.
The private report also marks the original install owner's entry and return.
These marks add no proof of delivery or cleanup.
The private Managed assistant report also measures time to flush a local tool
response, receive its original app continuation, and observe it in the test.
The continuation interval includes local transfer and scheduling.
Only decoded continuations that match the original tool call contribute to the
numeric totals. The report identifies a stopped dispatch budget explicitly.
The timed workload, original deadlines, and approval checks still apply.

The Desktop image test observes its original app before it requires an image
worker. An early refusal can retain bounded app-shutdown facts without claiming
that an image worker ran or exited. Missing worker, source or cleanup proof keeps
the fresh profile and the failed qualification open. Only owner-minted failure
facts are reported; lookalike errors cannot grant shutdown or deletion evidence.
An observer with a rejected native outcome stays unconfirmed even if its close
method returns. This does not erase separately confirmed app shutdown facts.

The Managed image input profile is an explicit private qualification option.
It binds the existing pinned checkpoint and original Managed run layout, verifies
current original inputs, and can seed only original scoped Model/workspace input
records. Foreign storage is refused before weight IO. It does not create tasks,
results or approvals. Actual host qualification, browser/MCP generation and native
cleanup remain separate pending work; pure profile tests cannot qualify them.

The private Managed image process observer preserves the original spawn receiver,
arguments, returned child and thrown error. It captures one exact current
run/source/server/parent/image identity. Active inputs, changed or exited children,
multiple launches and overflow refuse a snapshot without changing a successful
spawn. This data-only component performs no process IO. The complete fixture below
composes it; genuine native exit and physical cleanup need actual-host qualification.

The explicit server image journey is
`node --import tsx dev-tools/scripts/qualification/visual-composer/headless-managed-image-workflow.ts --run-managed`.
Run it only as source-bound qualification after a reviewed definition and required
authority. It reuses the original verified-TLS/OIDC/PostgreSQL fixture, installed
offline engine/checkpoint, MCP tools and browser approval/artifact views. It
generates one256px image, reviews its real bytes and saves it under separate
approval. It measures workflow behavior, with no accuracy or aesthetic scoring.
Both host tests wait for the saved withdrawal before probing the previous
approval once. The host must refuse that request and leave the saved withdrawal
unchanged. If the app does not save the withdrawal, the test fails at confirmation.
One unavailable status sample may be followed by the next scheduled read of the
same accepted task. A second missed sample, denied read or invalid result fails
the test. Generation and import are never repeated to obtain status. The server
test writes fixed phase names so an outer timeout leaves a diagnostic record.
The background browser withdraws current membership to test Model read denial.
Managed registered-client removal remains the separate original Asset journey;
this image test does not claim to repeat it. Desktop still removes its paired
client through the original UI. Both use the shared read-withdrawal callback.

Only the explicit image fixture installs passive original spawn observation.
Private nonce-bound IPC supplies a current process identity before shutdown.
The original native observer must confirm server/image exit and helper closure;
the original server must acknowledge shutdown and close its pipes. Only then can
the exclusive fresh-profile owner retire bounded files after a current source
check. Failures retain their profile and report bounded independent facts/stages.
Borrowed model/engine/cache data and earlier evidence are preserved. A successful
test writes a bounded immutable safe host/image report to a separate evidence
folder and flushes it before retiring the profile. Publication failure retains
the profile. The final summary follows retirement. All current read,
resource, storage and retry controls stay in place; no90second read is enabled.

The shared `headless-model-download-journey.ts` defines the assistant download,
completion review and separately approved Save flow for paired host tests. It
checks the pinned source metadata digest, original task/plan lineage, reviewed
file counts/bytes and exact saved reference. It exercises both approval modes,
Save replay, withdrawal and current read denial. Original task observations are
finite; unknown, lost or failed responses grant no automatic download retry,
settlement or cleanup credit. The SDK reply is captured as bounded passive data
before decoding. The definition changes no app permissions or resource limits.

The separate `runHeadlessModelDownloadCancellationJourney` reuses that same
source, approval and start preparation. It sends one cancellation for the exact
task or plan-step, checks its typed acknowledgement, then reads the original
task until its state is cancelled. It shows the original task before and after
that observation, checks plan withdrawal and read revocation, and requests no
Save. Refused, foreign, malformed or lost replies stop the test without a second
cancellation. Unknown, failed, completed, stuck or late observations cannot pass.
The existing clock/count bounds apply before and after each read. Cancelled task
metadata does not prove worker, IO or native shutdown; the result explicitly
keeps physical cleanup unqualified for the owning real-host test.

Its whole Node test program uses the original Desktop/Managed tool broker and
schemas with controlled application/UI peers. Each negative test must reach its
intended stage, so an unrelated earlier error cannot count as its refusal pass.
These tests qualify the shared definition only. Actual browser/app, source bytes,
worker/native execution and profile cleanup remain the owning host tests' work.
Run only the focused definition and original Model compatibility checks while
preparing those hosts; no model acquisition, accuracy scoring or aggregate suite
is part of source maintenance.

Shared image journeys likewise require a definite permission refusal before a
denied action can continue. An uncertain generation, import or withdrawal reply
stops the test. The stored approval mode must match the requested mode, and a
successful task read must return before the existing 120-second observation
deadline. Every negative component case must reach its intended stage; controls
cover uncertainty, both approval modes and reads just before, at and after the
deadline. These checks change no product timeout or retry permission and qualify
no actual image, engine, app, native shutdown or cleanup outcome.

The `headless-image-artifact-review-*` checks cover saved-image review definitions.
They run complete public artifact-read, image-preview, shared image-journey and
host-definition programs, strict Desktop/server consumers and mounted original
server artifact UI tests. The source cohort requires every support file and
keeps duplicate, foreign, missing or explicitly broader intent conservative.
It never starts an app, model, engine, actual host or aggregate suite.

The image-only public-read mode verifies original stored PNG bytes within the
existing 1 MiB image-oracle ceiling. Other artifact modes retain 4 KiB.
The visible thumbnail may be compressed: verify its decoding and dimensions
separately from the saved PNG hash and length. Both real headless journeys
select the exact current-workspace artifact, check its selected key and repeat
the original readback after reload. Source checks grant no actual-host, native
shutdown, profile-cleanup, task or roadmap qualification.

Desktop image qualification records separate Electron-launch, original binding,
process-observation, first-window and workspace-readiness stages. Binding refuses
with source-owned finite codes for unavailable identity reads, root mismatch
(including not-ready/case diagnostics) and launcher lineage mismatch. Codes are
read from private error ownership, never raw error properties or profile paths.

The exclusive image allocator exposes `closeBoundApp` only through its existing
original binding. An unbound app is not asked to quit through a remote handle.
Each original identity operation has a 60-second wait; captured original graceful
close has a 45-second wait. Pending operations remain retained and uncertain.
Late fulfillment cannot reopen a one-use allocator or upgrade frozen failure
facts. Native outcomes, helper closure and all profile-retirement checks still
apply. A deadline or close return grants no physical shutdown, deletion, retry
or roadmap pass. There is no new forced-stop, discovery or retained-profile
adoption path. Source checks run inert peers; actual launch needs separate
explicitly governed feature scope. The five-second checkpoint read is unchanged.


Image host feature tests keep positive generation, separate import and reads on
the original MCP client. Negative unapproved or withdrawn steps make one request
to the original authenticated host route. Require exact HTTP 403/forbidden and
unchanged saved approval state; verify the same accepted task and unique saved
image afterward. A later refusal or unchanged process count cannot prove that an
earlier uncertain write had no effect. The production MCP forwarder still
reports uncertain plan writes as operation-unconfirmed. Source checks never
start a real app, model or engine implicitly.


Desktop image binding waits for the original app.whenReady() inside the existing
sixty-second identity operation. It then checks the same original launcher, main
process, profile root and lineage. Fixed entry/rejected/unsupported/value codes
separate failures without inspecting raw errors. Held or late readiness grants
no binding, native exit, retry, cleanup or profile-removal authority.


The explicitly selected Managed image-test profile declares the existing
AI_SYSTEM_BUILDER_MANAGED_HEADLESS_MODEL_SOURCE_READ switch as 1. This prevents
workstation settings from deciding its required checkpoint-read permission.
The original verified plan client, source/scope checks, file guards and separate
effect approvals still apply. Standard server configurations keep their existing
absent/0 denial. The fixture setting proves no real image or native outcome.

Desktop image approval navigation reopens Local chat clients after every
Settings remount and selects the request inside its original review dialog.
Fixed pre-action phases distinguish navigation, mode, submission and status
failures without logging UI content or errors. Opening a request grants no
permission. Keep the original separate approvals, journal limits and cleanup
requirements; controlled navigation tests do not qualify a real host.

If an image start fails, the shared journey records fixed call/fault/reply
phases, then makes one original acceptance lookup and at most one exact task
status read in the same live fixture. It keeps the original failure and sends
no second generation request. Missing metadata does not mean no work occurred;
accepted metadata does not prove native completion. No error, payload or task
identifier is logged. Existing read deadlines and retirement checks still apply.
Capture Node replies before portable decoding so active objects run no hooks.
Malformed faults and unexpected success variants remain reply failures.

For a confirmed start, use its original task ID for progress and output review.
Check plan-to-task metadata after those observations and before import. The
original held owner still refuses that metadata until its own settlement
predicate passes; a succeeded status alone supplies no native-settlement proof.

The Desktop image test selects the Data page from the canonical Desktop menu
definition for its existing artifacts key; the Thin host keeps its own label.
Fixed saved-image navigation/readback markers preserve the journal bound and
all original catalog, PNG, preview, reload and current-authority assertions.


The approved Managed image test-engine change has one exact source cohort. It
runs complete passive-selection, original Root/bootstrap registration, profile,
installer/startup/source, MCP and model UI programs, affected strict types and
the original server build. Both broad-root deltas must reverse to pinned source;
all 19 distinct changed paths and every regular confined support file are
required. Missing, duplicate, mixed, partial or explicitly broader intent keeps
conservative checks. No test-name filter, actual model/host, download, repair,
accuracy test or full-system suite is selected. Real-host execution and native
cleanup remain separate. Ordinary defaults and five-second reads are unchanged.

Artifact readback tests carry the existing browser credential unchanged. The
callback accepts bounded opaque LAN tokens and three-segment OIDC token shapes;
only the original server verifies authority. Malformed and active values fail
before a request. Synthetic token fixtures prove transport, not authentication.
Managed image failures use fixed navigation/list/selection/bytes/preview/reload
stage labels, with no credential, private content or raw error logging. These
source checks do not qualify a real image, native cleanup or a roadmap criterion.

The visible-image check runs in the browser as a self-contained callback. Its
serialized regression has no module helpers; it still requires a complete
decoded 256 by 256 blob image before and after decoding. Original authenticated
PNG bytes are verified separately. A preview fixture is not an app-host pass.

The private image fixture also serves the original built app at `/artifacts`.
The journey requires that exact same-origin HTML document before generation and
on reload, then checks the current workspace and the saved image again. Other
fixture paths, ordinary product routes and original API permissions are intact.
