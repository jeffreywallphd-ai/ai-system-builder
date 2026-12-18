# Headless client skill

## Help the user finish setup

Ask the user to select the workspace in the app header. The built-in assistant
setup button opens **Settings** at **AI assistant**. The authorized user can set
the provider key and default model there. Keep the key in the Settings field.

On Desktop, **Settings** contains **Software status** for inspecting runtime
readiness, **Runtime settings** for preferences, **Hugging Face** for its token,
and **Local chat clients** for pairing and revocation. In the server-based app,
**Security** shows connection status. The server administrator can verify the
user's organization membership and workspace role. Tell the user which person
can perform the action and which original control to open. The portable Models
guide ships the same host-specific setup instructions with the installed skill.

## Prepare a build approval request

The private `systems.prepare-build` owner prepares an approval draft for one
current saved system revision. It uses the app's build settings and existing
permissions. The draft identifies the saved version, resources and requested
permissions. It starts no build and grants no approval. Public build execution,
status and Cancel remain separate work until their original owners are wired.
Existing RAG creation and query do not imply retrieval inside a built system.

Private build-attempt storage ties one queued build to its approved request. A
repeated accepted request returns the same build reference. An interrupted issue
stays unconfirmed and does not start again. This component cannot start a build;
public execution, progress and Cancel are still separate implementation work.

The private execution adapter now calls the original Guided builder. It reports
a start after the queued build and tracking record are saved together. Status and
Cancel retain their original owners. If a request ends before a build starts, the
app can record that outcome without retrying. If acceptance is uncertain, the app
keeps it unconfirmed. Repeating a request does not start another build. Public
chat/tool activation and installed-host checks remain separate work.

## Design a native Form

Complete-design regression scenarios compare immutable saved revisions and
recover competing approved edits without changing the caller draft. Recorded
trained-model metadata checks do not load or evaluate a model. Existing RAG
creation, result Save and query are tested separately from built systems;
retrieval inside built systems remains future work.
The original editor-refresh tests also check that a newer saved revision cannot
overwrite unsaved fields in the open editor.

Use the approved System design workflow. Add a Form, page groups and fields
with original placements. Use `connect-form-route` for page rules and
`connect-form-action` for explicit answer mappings to one Create Record asset.
`add-supporting-asset` adds only an exact existing native data/action/security
dependency without a canvas position. Inspect the returned preview and request
approval before Save. This saves settings; it does not submit answers, create
records or run a released system. Legacy direct edit tools do not support these
commands. See the portable build-plan guide for examples.

## Show saved Asset views

Install the complete portable skill, including its Asset guide and generated
catalog from one revision. Follow the guide's seven `show-asset` intent examples
through the existing presentation tool, current saved references and a separate
interactive window lease. Metadata and plan approvals grant no window authority.
The original read-only views preserve manual tabs, drafts and dialogs. Complete
contents stay in the app; the connector receives identifiers and status only.
Missing, stale or revoked selections deny without a substitute. Display grants
no editing, publication, executable trust or runtime readiness. Component checks
remain separate from the actual Desktop/Managed whole Asset workflows.

## Read workspace assets

For an asset compatibility preview, the same tool accepts `composition-preview`
and the host must advertise `assets.preview-composition`. It checks a bounded
candidate or reads an existing saved plan without changing it. Original rules
cover configuration, connections and form placement. Model-bound candidates also
need Model read permission. Saved-plan status and preview status are separate.
Limits, safe issue codes and next steps are in the portable Asset guide. No
configuration/source/model values, installation or execution leave this path.

Install the complete portable skill, including
`skills/control-ai-system-builder/references/assets.md` and its generated
`mcp-tools.json`, from the same repository revision. Keep that guide with both
Desktop and Managed installations. A plan-review connection offers
`aisb_asset_metadata`; the current host must separately advertise `assets.list`
or `assets.read`. Existing workspace and `asset:read` permissions still apply.

Use the exact current host, workspace and immutable definition reference. List
up to 32 cards and reuse the original opaque `nextCursor` with the same query.
Definition results are `planning-summary` data with stored configuration values
excluded. They establish no implementation trust or execution readiness.
The narrow Root assembly uses original organization repositories and the
workspace-effective facade without the ordinary headed install/refresh path.
It starts no provider, model, discovery, runtime or write operation.

Each discovery mode has at most 34 entries: the prior 33 control-mode tools plus
this one read-only tool. Single-page discovery, 256 KiB capture, exact names and
closed schemas remain. Other modes keep their existing tool set. Model control
adds no Asset permission; read discovery grants no action or approval.

## Run approved Desktop training

Use the portable Model guide and generated catalog from the same revision. Read
the saved Model and Dataset version, then select `training-inputs` through
`aisb_model_workflow`. Review the active RAM, copy, result, disk-reserve and time
limits. The app snapshots Settings → Runtime limits until restart. Plan preview
rechecks those limits but starts no worker. A separately recorded popup/chat
approval is required before the exact training step. Poll the original task;
unknown outcomes grant no retry. Current-file review and a new trained-Save
approval are required to add the result to Models. Cancellation is a separate
opted-in control and its reply proves no cleanup. Physical host qualification
remains separate from controlled software checks; no model scoring is implied.

## Request a model download

Install the complete skill directory and generated catalog from the same
revision. The portable Model guide explains the exact `models.download` plan,
source manifest and duration/origin bounds. Source preview can use the saved
provider key; the public transfer profile supports public models without a key.
A separate popup or authenticated-chat decision approves transfer. Poll only the
returned original task. Stop uses the separately opted-in model-task-control mode;
unknown outcomes do not authorize retries. Saving a completed download needs a
new `models.save-download` approval and current original task/source authority.
It creates a reference-only library record with completion-time verification;
current cache files and runtime readiness are not checked. Ordinary
registry Save is a different path. Both production Roots are connected; actual
paired provider/worker qualification is still tracked separately.

## Inspect a model source

On Desktop, pair again through the updated native consent if the existing
client lacks model-source access. This consent lists provider and saved-key
use. On Managed hosts, the operator must enable
`AI_SYSTEM_BUILDER_MANAGED_HEADLESS_MODEL_SOURCE_READ=1` for the separate
plan-review registration. Existing connections keep their old permissions;
the agent cannot grant this access to itself. No model is downloaded by this
metadata check. Disconnecting a Desktop read ends its provider-work authority.

A plan-review connection with `models.preview-source` can use
`aisb_model_workflow`, selecting `kind:source`, a qualified `owner/model` and an
optional exact40-lowercase-hex commit. This can use the app's configured Hugging
Face credential for bounded metadata requests. Current model and credential-use
permission are required; the key stays in the app. The tool returns selected
file/hash/size information and declared or unknown licensing, including non-open
declarations. `manifestDigest` covers metadata only. Local bytes, license rights,
loadability and runtime readiness remain unverified, and download approval is
still required. Public provider work fits4seconds within existing route limits;
an unavailable source must not trigger an alternate HTTP/file tool or guard
change. Install the whole skill and generated catalog from the same revision.

## Inspect saved model metadata

Use the portable [Model guide](../../skills/control-ai-system-builder/references/models.md)
and generated tool catalog from the same repository revision. A plan-review
connection can use `aisb_model_metadata` when the host advertises the requested
`models.inventory` or `models.record` read. Keep the exact workspace and current
host incarnation. A page has at most32records; its next cursor names the first
record on the next page. A stale cursor needs a fresh first page. A provider
`modelId` does not replace a saved `modelRecordId`.

The host checks current model read permission before loading the passive reader
and before returning data. Saved status proves no current file availability,
memory capacity, runtime compatibility, license rights or output quality.
Both verification fields remain `not-checked`. These reads grant no download,
training, generation, publication or window control. Controlled composition,
HTTP/TLS and SDK fixtures remain separate from actual-app/model qualification.

The [Context qualification record](../operations/headless-context-increment-qualification.json)
keeps actual two-host workflow observations separate from the measured local
MiniLM worker profile. The fixed evidence check requires the current product
source and recalculates the recorded grades. It does not run a model, grant a
capability, or turn a dated component report into a parent pass. The final
whole-roadmap suite follows implementation of the remaining increments.

A failed Context task has no review and cannot be saved. Replay its original
approved step only to observe the same accepted task; never issue a new task
through a hidden retry. A separately consented `show-context-task` may show its
bounded failed status. The saved RAG remains a separate exact reference and can
still be searched when its current source/model policy allows it. Real-host
failure checks require actual worker acceptance, not a refusal before dispatch.

Context citation locations include the source, chunk, row, span and page when
available. A chunk index can restart in each structured row. Keep those location
fields together; different rows with chunk zero are distinct results. Exact
duplicate locations remain invalid. Query status and the consented query card
must agree on the result count and independent cleanup state.

The [packaged Desktop feature observations](../operations/headless-context-desktop-qualification.json)
cover real pack/RAG generation, review/save, two-row local-model queries,
recorded rebuild and separately consented presentation/revocation through MCP.
They retain earlier failures. This component does not complete Managed browser,
physical failure/recovery or final roadmap qualification.

The [Managed Context observations](../operations/headless-context-managed-qualification.json)
cover the actual browser, OIDC, PostgreSQL, TLS, MCP and production-worker path.
Both app callers now use one shared workflow. Each asks two different questions
and checks the expected source row first, with exact source hashes and citation
coordinates. A display client has separate credentials and window consent.
For Managed revocation, wait for the server to confirm that the lease ended.
An unavailable or forbidden status is not that confirmation.
Then require a bounded denial and no further display. Local UI fencing remains
immediate. These small feature cases do not replace the declared corpus/resource,
physical failure or final roadmap checks. Earlier failed attempts stay recorded.

Earlier Desktop pack starts returned “not started” before task dispatch.
Later direct checks confirmed that Windows denies both failed ports selected
from the app process ID. The qualification fixture now retains its established
test endpoint instead of using that product default. The product default-port
repair now uses one OS-selected loopback endpoint for client and worker. The
separate [default-port feature observation](../operations/headless-context-default-port-qualification.json)
retains an actual Desktop run with no explicit endpoint and native worker exit.
Current component review and parent qualification remain distinct. No old exception was retained, so the
port finding does not prove a sole cause for every historical refusal.
A separate cleanup defect rejected the verified Windows Python launcher
relationship. The corrected test distinguishes native exit from process absence
and requires native-backed workers for a successful Desktop journey. Older
failed reports remain unchanged. Bounded error classes, OS codes and passive
runtime diagnostic enums can help diagnose future failures without raw logs.

## Prepare a Context question

Use `aisb_preview_context_query` on a plan-review connection. Supply the exact
saved RAG reference, the question, CPU or CUDA, and a result limit from 1 to 20.
The question can contain up to 2,000 characters. The app returns its exact
fingerprint and original model metadata. It does not save or return the question,
read source files, load a model or start a query. Keep all readiness marked as
not checked. Execution requires the separate version-10 query approval below.

## Show Context in the app

Use this only when the user requests a window handoff. Obtain a current window
lease through the existing consent workflow. For a saved item, read its exact
Context reference and send `show-context-artifact` with that reference. For an
accepted task, send `show-context-task` with its exact task ID. The existing
`aisb_present_in_window` tool supports both selectors; no new tool is needed.

The agent must keep the workspace, saved digest, kind and producer unchanged.
The host checks current read permission and window consent. It shows fixed
status/counts, not source or query text. Display cannot create the Context feature
or approve a new task. Checking an accepted task can validate its output and
recover its existing worker under the original task controls. A saved file's
availability is not checked by this metadata read.
Query summaries use the separate `show-context-query` selector below. Stop display after
revoke or expiry; independent Context work remains intact. Report window display
separately from backend completion and save approval.

## Show a Data result in the app

Use a separate client with window-control permission. The plan-review connection
does not gain that permission by importing or saving data. Ask for the exact
current window, wait for the user's consent and active lease, then call
`aisb_present_in_window` with one of these exact selections:

- `show-data-source`: the saved ingestion `taskId`, `fileId` and `taskRevision`.
- `show-dataset-version`: the returned `datasetId`, `versionId` and `versionDigest`.
- `show-dataset-task`: the accepted preparation `taskId` owned by this user on
  this host. Unknown, unaccepted or other-user tasks are unavailable.

Keep the same command ID to read a prior delivery outcome. The app shows bounded
status and counts; the client receives only current view and resource identifiers.
Do not add source contents, paths, names or provider coordinates. The consent
dialog lists display permissions and allows revocation. After revocation, do not
issue another command or reuse the ended lease. Saved data and independently
authorized tasks remain available through their original plan connection.

A plan-review client can use `aisb_ingestion_status` to check one known Data
task in its approved workspace. The result contains the state, revision and
progress counts. It contains no filenames, paths, source contents or diagnostic
messages. The current host must advertise `data.ingestion-status`. An ordinary
read, editing or conversation registration does not grant access to Data.

Use `aisb_dataset_versions` to inspect one to 16 known version IDs from the
same dataset. The result follows the order of the requested IDs. A missing or
inaccessible version prevents the complete reply. The tool reads only those
versions and does not browse history. `aisb_compare_dataset_versions` compares
two known versions from the same dataset. Both tools return counts and digests,
without private recipes or source contents. They start no model or preparation
task. They require a plan-review client and current Data read permission.

Use `aisb_preview_dataset_preparation` to preview a dataset from up to four
completed local file imports. Supply each exact task, file and revision, the
input and output columns, split ratios, split seed and quality preset. Each
structured file can be at most 4 MiB; the total limit is 16 MiB. The preview
requires a held-out validation or test split. It describes local JSONL output,
required result review and a limit of 1,000 rows per source. Local source
licenses show as unknown. The preview reads no source contents and starts no
processing, model or provider request. It does not prove that the columns exist
in the files. A `headless.source-not-ready` reply means the agent must check
the exact source status and revision before trying again. The tool needs a
current plan-review client with Data read permission.

Before this preview, read `aisb_ingestion_status` and use its current task
revision. A save receipt keeps the revision of its saved effect. Transfer
checkpoint cleanup can advance the task revision after that effect was saved.
An exact receipt replay does not supply the later task revision.

Use [Control AI System Builder](../../skills/control-ai-system-builder/SKILL.md)
to inspect or edit saved systems, check task status, or send one requested turn
to an approved conversation through a paired desktop app. Copy the entire skill
folder into the client's supported skills location, or reference its repository
location if the client supports project skills. Keep its
[generated tool reference](../../skills/control-ai-system-builder/references/mcp-tools.json)
with the skill.

Use the [Headless capability map](../operations/headless-capability-map.md)
to check whether an action is available on Desktop or in the server-based app.
It gives each action's mode, access requirements and original app controls.
When a person needs to enter a key, grant access, or use a specific app panel,
follow the setup instructions for that action.

Start the connector in desktop Settings. Follow the
[local MCP adapter instructions](../../modules/adapters/transport/headless-mcp/README.md)
to use the current address and certificate fingerprint. Configure the trusted
client launcher to supply its paired credential from secure storage. Keep
the credential out of chat, source control, and command arguments.

To confirm setup, ask the agent to list visible workspaces. For saved edits,
pair a client with editing permission and enable authoring in the launcher.
If the desktop offers conversation access, pair a client for that access and
enable conversation in the launcher. The flags control tool discovery.
The desktop checks pairing, workspace permission and the existing exact
conversation approval when it receives a request. Presentation tools can ask to
attach an exact app window. The user accepts or declines in that window and can
revoke from the shell or an open dialog. While control is starting or active,
open dialogs pause their body actions, including form submissions. The dialog
header keeps Revoke available. If the desktop does not
offer conversation access, leave that feature unavailable. Installing the skill
grants none of these permissions.

For a client paired to request plan approval, open **Settings** and expand
**Local chat clients**. Select **Review plan requests** for the popup or
**Open plan approval chat** for the conversation. Both show the same saved
request. Use the controls to approve the whole plan or one change at a
time, or to deny, cancel, or withdraw approval. A paired client can read
the result. The app records the decision from the current user.

If the app restarts, open Settings and use the current connection address and
certificate fingerprint. If a write or turn reply is lost, check saved state
or task status before replaying the exact request with the original key.
A missing window does not establish whether work was saved or canceled.

The tool reference is generated from the official SDK's `listTools` for
read, authoring, conversation, presentation, and combined modes. The generator starts no
connector and calls no tools. It emits names and input schemas without
workspace data, credentials or message content. For a repository update,
run this from the repository root with the existing dependencies installed.

```text
node --import tsx modules/adapters/transport/headless-mcp/generateHeadlessMcpToolReference.mts
```

Save the output as `skills/control-ai-system-builder/references/mcp-tools.json`.
The existing pinned MCP check compares the saved file with real SDK discovery.
Discovery checks the adapter catalog. Access to a particular host remains
subject to that host's current permissions.

The Windows qualification fixture
`packaged-desktop-headless.e2e.spec.ts` uses the repository's packaged
Playwright profile and a separate official MCP client process. It uses
synthetic data, drives the native pairing response only in the test process,
and retains no trace, screenshot, video, pairing code, or credential.

When a Headless Data change also edits the packaged test, the control plane
runs the specific Desktop plan-review case. That case verifies tool discovery
and refusal of an unselected provider file.

The same packaged check runs `packaged-desktop-ui-takeover.e2e.spec.ts`.
It measures the shell before and after opening consent, checks focus over
an open Composer preview, and tests ordered presentation and explicit revoke.
It writes a bounded observation with Windows version, sample counts and
latency distributions. The approved conversation fixture checks that an
already running operation continues after window revoke and that its owned
worker exits. The fixture uses a deterministic local runtime.

Request `headless-packaged-desktop-saved-view` explicitly to run the saved
System reveal and revoke scenario in the packaged Desktop fixture. Use the
verified offline launcher and confirm permission for its test window to take
foreground focus. The check retains the existing 720-second limit. The
separate `headless-packaged-desktop-journey` check runs both original packaged
test files. A saved-view run supplies evidence for its own scenario.

For a source-only check, request `headless-packaged-desktop-takeover-fixture-types`.
It checks the complete takeover fixture with strict TypeScript and opens no app.

## Managed server

The same stdio adapter supports an explicitly configured HTTPS managed
host. Select the managed mode and provide its access token, organization
and workspace at launch through the supported private configuration. The
tool schemas still require the exact host and workspace identifiers. See
[managed connector configuration](../../modules/adapters/transport/headless-mcp/README.md#managed-server-connection).

## Plan from a written request

Install the full skill folder so the agent can open
[Build from a written request](../../skills/control-ai-system-builder/references/build-plans.md).
Use the dedicated plan-review connection on Desktop or managed HTTPS.
The reference describes the exact setup, supported effects, and app approval
choices. Leave the ordinary authoring and window controls outside that
connection's allowed scope.

The standard test suite grades deterministic examples with synthetic
responses. It checks decision quality, result recovery and small-plan
limits without running a model or sending a provider request.
The official stdio client and the built app approval journeys are separate
controlled checks. To evaluate another model or client, establish the exact
client build, approved test workspace, synthetic request, tool and resource
limits, user decision surface, and saved-result checks before running it.
Record that result for the tested configuration.

### Preview a local file

In **Artifact Ingestion**, choose a local file and select the plan-review
client. Choose **Prepare for chat**, then **Copy file reference**. Give the
reference to that client. It can preview the file type, size and planned save
action using `aisb_preview_selected_local_file`. The preview leaves the
file staged. Desktop and a Managed browser with plan review configured offer
this preview. Managed browser preparation requires permission to add data in
the workspace.

If the browser chat connection changes during preparation, the app hides
the old file reference. Cancel that staged upload before preparing it again.
Ordinary uploads in the same workspace continue when the chat connection
changes.

### Preview a repository file

In Desktop or a configured Managed browser, open **Artifact Ingestion**
and browse a Hugging Face dataset. Select one Parquet file, select the
plan-review client and choose **Prepare for chat**.
Copy the file reference to that client. The tool
`aisb_preview_selected_provider_file` reads the file type and exact saved
revision. It leaves the import waiting. To request a plan save, include one
`data.save-provider-source` step with the copied task, file and revision, plus
a new idempotency key. The version 3 preview lists required provider reads.
The user approves the plan or that individual change through the app popup
or signed-in approval chat. The client then runs that exact approved step.
An exact retry reads the same saved source receipt with current permissions.
The effect registers the remote source and records its declared license.
For a direct import, choose
**Cancel** on the prepared selection, then **Add data**.

On Desktop or a configured Managed host, review the exact file in the
approval popup or approval chat to let the client run the approved save.
The saved file appears in **Artifact Browser**. Before saving, **Cancel**
discards the staged transfer. Use **Add data** for a direct import.

For the opt-in frontier client check, start the isolated managed reference
database and run `managed-headless-browser-plan-approval.ts` with
`AISB_QUALIFY_FRONTIER_PLAN=1`. Use only the generated synthetic workspace.
The runner prints its finite tool catalog and numbered choice directory.
Give a separate agent the skill, synthetic request, and current tool replies.
Write each returned `tool` and `arguments` object to the requested numbered
choice file. The runner accepts one exact saved-system creation and requires
the app popup's decision before it runs the approved change. It checks the
saved record and collects the elapsed time, number of calls, and sanitized
synthetic replies. Keep the numbered choice files local and use synthetic
input only. The report records message validation results without copying the
agent's prose. Model token counts need a separately measured source.

For saved local training rows, first read the completed ingestion task's current revision. Preview the files, columns, data split and quality settings with `aisb_preview_dataset_preparation`. Include the exact inputs as a `data.prepare-local-dataset` step in a plan. The approval dialog lists the processing limits and the requirement to review results before saving. A `started` receipt means a background task was accepted. Check `aisb_dataset_task_status` with its task ID or the original plan fingerprint and step. This tool cannot approve, save or publish a dataset. Keep the same request on retry; an unconfirmed attempt must not be restarted with a new key. This local provided-row profile does not run a model.

Read `aisb_dataset_task_review` when that task requires review. It returns quality,
reason and split counts with the report identity, without private rows or samples.
If saving is available, propose a separate `data.save-prepared-dataset` step with
the exact task, report fingerprint and output name. The version 5 preview lists
the permission to save one immutable local dataset version. Either approval mode
and app channel can approve it. Processing approval alone cannot save the result.
Read the exact returned version with `aisb_dataset_versions`. An uncertain save
cannot be restarted with a new key or confirmed from a name match. Publication
and Data-window control retain their separate permissions.

The controlled Managed provided-data journey uses the built thin client and
packaged worker. Run `npm run build:thin-client` after browser changes and
`npm run build:server` after server wiring changes. Rebuild
the current Desktop package before running it after worker changes. Its fixed
entry/mapper hash check refuses stale copies before worker use. This is a build
freshness check, not a complete package inventory or a native filesystem fence.

## Preview a Context or RAG input

Use a plan-review connection and check the host's current operation list.
`aisb_context_models` lists up to 32 recorded model choices without scanning
shared folders. `aisb_preview_context_generation` previews up to four saved
sources of 4 MiB each, with an output name and Context settings. Use exact
current file task/revision IDs or an exact saved dataset/version/digest/data
role. A RAG preview also needs the recorded embedding model ID and timestamp.
The reply contains no source text or private file paths. It starts no model,
extraction, index, save or provider request. Runtime readiness is not checked.
See the portable skill's Context input reference for the complete workflow.

When installing or refreshing the portable skill, copy its `SKILL.md` and all
references, including `context-inputs.md` and the generated `mcp-tools.json`.
Use only tools offered by the actual connection. Older hosts can lack these
reads; do not substitute an active Context operation as a passive preview.

### Approved local Context queries

The separately opted-in `context.query` step uses build-plan preview version 10.
Its durable definition binds the exact saved RAG reference, original model record
and timestamp, question hash, explicit CPU/CUDA and 1–20 result limit. Versions
1–9 retain their fingerprints. For approved execution, only `plan.run-step` can
carry a copied transient question (maximum 2,000 characters) within the existing
8 KiB envelope. Passive query preview separately receives text only to hash it. The SDK
maps optional `contextQuery` to that envelope; other steps reject it before effects.
Plans, task/effect records, receipts, audit and returned summaries retain no text.

Metadata-only original-lineage compilation runs at proposal, reservation and
atomic one-use issue after staging. Exact runtime ACK and acknowledged durable
acceptance precede the owned phase. Original caller, client and approval gates
protect preparation, new issue and the outward start reply. Recording a genuine
already-issued ACK remains independent of caller closure or revocation. Only
acknowledged durable acceptance enables owned background policy. Then the retained Browser/reconciler and
captured verified actor reread current membership, role, workspace, saved/source
and original model facts. Closed HTTP requests, old JWTs, ambient context and old
approval lifetime cannot become background authority. Original request fences
still control the start reply. Lost acceptance proof grants no phase switch,
adoption, discovery, rerun or recovery authority.

Fresh status proves the accepted client/host/actor and current artifact AND model
read permission before cached query owner access and at final host publication.
An unknown definition denies before either query or generation owner. Generation
reads retain their original artifact-only policy. Results are closed numeric
rank/score/citation coordinates with original public source references/digests,
question hash, settings and separate cleanup state. They contain no question,
excerpt, vector, private path, worker ID or instruction, and grant no save.

Both approval modes/channels reuse the existing modal. No new engine, scheduler,
retention, provider, model download or native/cleanup policy is introduced.
Controlled Core/SQLite, API, SDK, policy and UI tests are feature evidence only.
Consented query-window display, physical retrieval/resources, actual app hosts and
parent/chunk qualification remain separate. Rollback disables query/v10 admission
and retains consumed history; it never restores a weaker execution path.

### Show an existing Context search

Use `aisb_context_task` to identify the exact accepted query, then obtain separate
window consent. `aisb_present_in_window` accepts `show-context-query` with that
UUID; it starts no query or model. Current artifact/model permission and original
saved/source/model lineage are checked. The existing card shows counts, settings,
question hash and cleanup state; window context exposes only selector/view IDs.
The window connection may differ from the plan connection for the same actor,
workspace and host. Revoke or expiry stops fresh display/context, preserving the
accepted backend task. Read the portable Context guide for exact steps and limits.

### Context worker observations

For the separate approved-model worker profile, use the already installed,
verified MiniLM acquisition. Run from the repository root with the existing
qualified Python environment:

```text
python dev-tools/scripts/qualification/run_trained_context_qualification.py --approved-query --chunks 1000 --samples 8 --model-manifest .local-codex/model-qualification/minilm-<UUID>/acquisition.json
```

This mode preserves the ordinary comparison matrix. It runs only the current
approved-model query branch with the original production embedding callable,
an explicit local model reference and no ordinary model alias. It uses the fixed
corpus and CPU/repeat/constrained and CUDA/repeat profiles. Wrong original-model
and artifact-digest probes must deny before inference and clean materialization.
The recorded ordinary baseline is pinned and reused without rerunning it.
Existing child ownership, unknown-exit refusal, deadlines and memory bounds stay.
No model or dependency is downloaded. Keep every failure and review the generated
`approved-query-report.json` before updating qualification. This worker-only
profile does not exercise the Headless runtime adapter, task approval, saved
ownership, MCP transport or app UI. Those checks remain separate.

The [approved-model worker record](../operations/headless-context-admitted-query-evidence.json)
contains the observed CPU/repeat/constrained and CUDA/repeat results. All five
query cohorts reached recall 1.0, the three exact comparisons passed, and ten
negative probes denied with zero embedding forward calls. All six owned workers
exited normally. The verified temporary model copy and generated source/archive
were removed; the original cache remains unchanged. This is a bounded worker
observation. It does not complete the remaining runtime-adapter, app or roadmap
qualification. No ordinary or Qwen accuracy cohort was rerun.

The [bounded retrieval record](../operations/headless-context-query-runtime-evidence.json)
uses the existing offline, hash-pinned MiniLM model and the fixed 1,000-row,
eight-topic corpus. CPU reference, repeat and enforced 2 GiB profiles and CUDA
reference queries met the recorded recall, citation, sampled-memory and cleanup
targets. Matched baseline/candidate results were exact within each device.
The CUDA baseline uses the current shared embedding runtime; it does not assert
that the historical release supported CUDA. Eight samples are bounded observations,
not a statistical latency claim.

The record measures the ordinary worker/common-embedding path. It does not
physically exercise Headless `queryAdmitted`/`approvedEmbedding` admission, task
approval, app storage, MCP transport or Context UI. Query RSS sampling begins
after shared imports; it does not measure their lifetime peak. Keep actual-app
journeys, failed/interrupted physical builds, exact receipt replay and final
parent qualification pending. Reused native supervision is observed here, not
independently requalified. No model, dependency, guard or runtime default changed.

### Review an original completed Model download

Refresh the entire portable skill directory, including its Model guide and
generated tool catalog, from the same repository revision. In plan-review mode,
check for `models.review-download` in host discovery. The existing
`aisb_model_workflow` tool accepts a `completed-download` selection with an exact
original task or plan-step selector in `task`. It adds no tool or permission.
The reply contains bounded historical revision/license/count/byte verification
facts. Current original-client ModelRead still gates access after approval ends.
This does not refresh a task, initialize a runtime, inspect files or save a Model.
`headless.source-not-ready` is a pending review, not permission to start another
download. Product roots stay unconfigured until separate save and actual host
qualification; protocol fixtures alone cannot pass those boundaries.

### Optional original Model download cancellation

Install or refresh the entire skill directory, including `references/models.md`
and the generated `references/mcp-tools.json`, from one repository revision.
Set `AISB_HEADLESS_ENABLE_PLAN_REVIEW=1` and the separate default-off
`AISB_HEADLESS_ENABLE_MODEL_TASK_CONTROL=1` only for a supported plan-review
connection. Default discovery stays unchanged; the optional Desktop mode remains
within32tools. The flag supplies no credentials, permissions or task ownership.
Follow the Model guide for `aisb_cancel_model_download`. Select only the
original accepted task or plan step with the same client and workspace.
Current Model read/write permission and a configured host control are required.
An acknowledgement is not worker shutdown or cleanup. Check `models.task`.
After dispatch, treat lost, malformed or withheld replies as unconfirmed and
never retry automatically. Do not substitute generic HTTP, shell or task tools.
Actual source/save/task-control root activation and physical/provider
qualification remain separate from these protocol fixtures.


## Read original training progress

Install the complete portable skill folder, including the updated Model guide
and generated `mcp-tools.json`, from the same revision. The existing
`aisb_model_workflow` training-task selector uses `models.training-task` on a
plan-review connection. Check the host's advertised operations first. Missing
configured support is unavailable; no alternate runtime or file lookup is allowed.
Current original-client, workspace, host and Model read authority apply on each
poll. Replies contain numeric workflow status only, not samples, logs or loss.
This read can invoke the original task's observation and owned retirement/cleanup;
it starts no new task. Root activation, native training, candidate Save and
actual-host qualification remain separate.

### Cached training result selector

For a host that advertises `models.review-training`, the existing model-workflow
tool accepts `completed-training` and an exact original task or plan-step. Both
configured host readers, Desktop/Managed read transports and the MCP forwarder
independently copy and correlate the result. They retain current registration,
workspace, host, read lifetime and Model read checks. An observed lost Desktop
read grant cannot be replaced to revive the request.

The original task book reads only its captured settled-result cache. Absent
cache returns `headless.source-not-ready`; absent capability is unsupported.
There is no task observation, factory, runtime, file, discovery or provider
fallback. Historical fixed comparisons are measurement-only and not recomputed;
readiness, files, hardware and output quality remain unchecked or unrecorded.
Separate Save approval and actual Native/host qualification remain required.
The generated portable reference adds one selector to the existing tool, keeping
the same tool count. Focused synthetic host/transport/stdio checks do not grant
physical execution or parent-roadmap qualification.

### Controlled public Model download checks

The `headless-public-model-download-journeys` feature profile exercises both
production Roots and public adapters with small synthetic files. It checks
approved start, progress, current completion, exact replay, a separately approved
Save, cancellation of a different queued task, and current-permission denial.
A selected installed Python runs the existing test-only source producer. Original
worker startup/socket proof, ASGI tasks, file identity, handoff, receiver and cache
validation remain in use; only provider bytes and the bounded second-task queue
are controlled. No model is loaded or scored, and no provider network is used.

Set `ASB_HEADLESS_MODEL_DOWNLOAD_TEST_PYTHON` to an existing installed worker
Python for this explicit profile. Hosts run one at a time. The default stdin
fixture stays unchanged; host mode is selected only in test code. These checks
provide software feature evidence. Real provider transfers, deployed PostgreSQL
and OIDC, paired app display, resource refusal and final roadmap qualification
retain their separate requirements.

The Managed public training connection shares the Desktop resource snapshot and
original bounded owners. Input factories and the Model registry pin the original
organization; trusted runtime configuration receives no request data. Current
organization/workspace permissions, exact resource fields and browser/chat
consent fence every stage. Result saving is a separate exact approved step.
Actual PostgreSQL/worker/resource/cleanup and paired-host qualification remains
pending beyond synthetic Root/API/SDK tests. See ADR47 and ADR49.

## Send an approved Managed message

The server owner must enable `AI_SYSTEM_BUILDER_MANAGED_HEADLESS_CONVERSATION=1`.
The MCP connection must enable `AISB_HEADLESS_ENABLE_CONVERSATION=1` using its
existing verified agent registration. Plan-review connections cannot send chat.
Prepare the exact approved, runnable source and use its returned session ID and
snapshot. The shared send tool returns only the original turn/run IDs. Use the
same key, message and target when reconciling; do not start another turn after an
uncertain reply. The app keeps accepted work after the HTTP request ends.

The app creates its private replay key automatically. An owner/admin can replace
or disable it in Settings. It is masked and is not a frontier-provider key. Key
replacement can invalidate an old retry; preserve that conflict and reconcile the
saved turn. No user action is needed for the default key. A stopped runtime may
make preparation unavailable; passive reads do not start it. No download or model
quality qualification is implied.

## Find plan inputs and prepare asset changes

Install the guide and generated tool catalog from the same repository revision.
The existing plan-review connection and `aisb_asset_metadata` tool supply the
additive `plan-inputs` and `prepare-plan-change` selections; no new installation,
credential or connector flag is needed. Check `aisb_host_describe` for each exact
operation before use. Preserve opaque cursor query settings and returned source
tags. Preparation also needs original Asset write permission, writes nothing
and grants no approval. See the portable Asset guide for closed change fields,
original limits and the separate original approval/save workflow. Use the exact
prepared proposal and preview fingerprint with the existing plan tools. The user
approves through the app popup or authenticated chat, for the whole plan or each
change. Read current approval status before running a saved step. Source changes
need new preparation and approval; an uncertain response retains its exact retry
identity. A tool schema grants no permission. Actual app journeys and final
roadmap qualification remain separate from controlled Root/API/SDK tests.

## Custom asset drafts from chat

Install the matching Asset guide and generated MCP reference. The existing
plan-review connection can use `draft-inputs` and `prepare-draft-change` through
`aisb_asset_metadata` when the host advertises those operations. No new connector
flag or secret is required. Inspect finite original references, prepare one exact
change, and request original popup/chat approval before Save. A Studio edit
replaces complete semantics, while a derived edit replaces its patch. Files and
overlays stay intact. Save does not review, publish, trust or execute an asset.
Actual application journeys and parent qualification remain separate.

### Review and publish saved custom assets

Use the Asset guide's `prepare-draft-transition` only when its exact operation
is advertised. Reuse original preview/approval/status/step tools for review and
then separately approved definition publication. The independent transition
gate, exact current source/revision and original workspace policy are mandatory.
A v18 preview changes no old plan fingerprint. Finite review/publication results
grant no source or executable admission. Install the entire skill and generated
catalog from one revision.

## Inspect advanced custom asset lineage

The existing metadata tool supports `inspect-trust` on configured Desktop and
Managed hosts. Choose exact saved customization/proposal revisions, an immutable
implementation plus definition reference, or a retained package identity/digest.
List proposal/package references through its bounded inventory queries.

Use the safe source/review/build/package references to plan the next supported
action. Read labels as metadata, not permission or execution readiness. Source
text stays in Studio. Original review, build, admission, executable release,
activation, execution and revocation controls remain authoritative.

Refresh copied skill and reference files through the existing documented installer.
This capability needs no new connector, service or installation method. Keep the
configured plan-review purpose and original workspace Asset read permission.

## Fixed functional System tests

Refresh the entire portable skill and generated catalog from this revision. The existing plan-review setup now supports fixed System tests through the original plan tools. Read a successful saved build with the lifecycle selector and retain its optional recorded manifest digest; do not invent missing metadata. The System guide explains exact approval, scoped status with systemTest, Stop with cancelTestTaskId and a fresh explicitly approved correction after confirmed cleanup. Eight bounded reference-data cases call no model/provider or imported code. Recorded digests, started references, case facts, verified evidence and cleanup remain distinct. This reuses47tools/10modes/max34 with existing TLS, byte and response limits; no installation or connector policy changes. Installed-host/PostgreSQL and final roadmap qualification remain separate.

## Install original System release support

Copy the entire portable skill and regenerated catalog from the same revision. In plan-review mode use `aisb_read_system.releaseRequest` or `.releaseComparison`, then the existing exact standalone preview/request-approval/approved-step tools. Both app popup and authenticated chat use the original approval service. Read metadata and tool discovery grant no publication permission. Keep causal retry identity and report uncertain effects without inventing a fresh key. No new tool or provider/model connection is introduced.

## Use the assistant inside the app

In Settings, save a provider key and choose the default provider and model.
Use the assistant button near the top-right notification bell to open the chat.
Describe the system or change you want. Review the sharing request before data
is sent, then use the existing plan popup or plan chat to approve exact app work.
Choose one scoped plan or approval for each change. Keep window and Save
permissions separate. Never put a provider key in a chat message.

The drawer can close while original work continues. Reopen it to check status or
use Stop; the app's original task controls retain background work. A missing key
links back to Settings and the written draft remains in memory. An unconfirmed
connection or result stays unconfirmed; it is not automatically repeated.
Controlled component tests are separate from real Desktop/browser journeys and
separately authorized live-provider checks.

Tasks from this chat appear below the messages. Each task shows its latest
progress, whether Stop was requested, and whether the app confirmed that its
background work finished. Use Stop task to cancel an available task. Stop this
chat only stops the assistant conversation. Closing the drawer stops neither.
Result details contain a bounded summary; recorded facts do not recheck files.
Prepare retry message fills an editable draft. Review it and approve a new plan
before it runs. If a status or Stop is not confirmed, check status instead of
repeating the action. Start a new chat asks the app to check whether it is safe.

## Install external question forms

Refresh the whole portable skill and generated catalog from this revision.
Use the ordinary agent connection for `aisb_request_user_input`; the separate
plan-review connection does not expose it. No internal provider key or app
window-control permission is required. Existing registration and workspace
access are still required. The host supplies workspace confirmation, data-license
and system-description forms, training preferences and current saved-import
choices when available. Sources lists up to twelve recent completed imports.
An import selection uses its saved ID; use existing ingestion-status tools to
inspect its files before proposing processing. Missing permission, no completed
imports or incompatible saved IDs leave that template unavailable. Other chat
turns do not load the source list. Training preferences do not change app limits.

The modern client must advertise core form support on the actual request.
Explicit OpenAI form support selects that format. A legacy or unsupported client
receives an exact app handoff. Answer that question in the app, then use the
same tool and arguments with the complete returned `resumeTarget`. Do not start
another question to recover an uncertain result. Do not alter protected state
or send a structured payload manually. The portable question guide explains
accept, decline, cancel and same-request continuation limits.

The adapter uses the existing connector/HTTPS setup. No new service, secret
setting, model download or paid request is needed. Protocol tests do not prove
that Codex Desktop displays forms; verify actual client capability separately.
Answers remain ordinary untrusted data and do not approve work or Stop it.

## Answer an app handoff

Open the assistant drawer in the question's workspace. Use Check connected questions
if needed. Fill in the form and choose Submit answers, or cancel the question.
No internal provider key or window-control grant is needed. An answer does not
approve changes or Stop a job.

For uncertain delivery, check the same question. Use Resend the same answer
only when offered; do not create a replacement question. App recording does not
prove the external client received the result. Resume the original external
request with its unchanged target. Actual Codex display and installed-host
journeys need separate evidence.

### Test the app handoff on Desktop

The focused Desktop question test pairs the original connector and uses the
same request target to retrieve answers from the app drawer. It exercises saved
imports, license preferences, training preferences and system descriptions with
synthetic data. It runs no model inference or paid API request. See the
[Desktop test command](../../apps/desktop/README.md#focused-desktop-question-test).
Native pairing retains its focus check; ordinary answers need no window-control
grant. A renderer-clock expiry case proves the UI lock only. Backend expiry and
action permissions keep their original owners and independent checks.
The test restores the renderer clock and uses normal workspace selection to
rediscover the same live host question. It does not treat a clock rollback as
permission to reactivate an expired presentation. A pending client disconnect
preserves the question; a new MCP process cannot take over its continuation.
Separate popup and chat reviews exercise whole-plan and per-change publication
permissions. The fixture withdraws those permissions without publishing.

### Test the app handoff in the server-based app

Use the [focused browser command](../../apps/thin-client/README.md#answer-external-assistant-questions).
It reuses the existing local HTTPS/OIDC/PostgreSQL fixture and original browser
registration. The fixture never extracts the private document proof. Bounded
response observations retain only correlation, expiry and status facts. It
checks the five original templates, both renderers, real expiry, replacement
client refusal, revoked membership and separate popup/chat permissions. Original
native client, host/worker, browser and database cleanup remain required. These
software checks grant no model, provider or parent roadmap qualification.

The membership-loss case captures one original question poll first, then one
original document-observation poll through bounded test-only browser gates. It forwards
both requests unchanged and reads no private headers or bodies. The actual
question request must receive HTTP 401 or 403, and its original form must leave
the page. Every held read is released and joined, including on failure. Correct
retirement can remove the refresh button; the test must not require that revoked
control to remain enabled. Only its actual HTTP response can prove denial.
An identity-matched browser `requestfinished` or `requestfailed` event closes the
transport observation; cancellation supplies no backend or native proof. All
original host/process cleanup is checked separately. Missing terminal evidence
within the bound fails. See the [Playwright request lifecycle](https://playwright.dev/docs/api/class-request).
The order preserves the original four-second app request timeout. A bounded
diagnostic records only each read's fixed kind, status, timing and completion
flags; it includes no private request data.
