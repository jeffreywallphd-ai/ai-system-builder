# Headless tools over MCP

## In-app Settings readiness

The built-in assistant can pass `settingsReadiness: true` to `aisb_host_describe`
to read the runtime preferences for its selected workspace. The app binds the
request to the current chat session, so the assistant does not supply a host
or workspace ID. The reply contains only the device and precision preferences,
image processor preference, and last observed Python status. The external
connectors refuse both internal readiness operations before making a request.

## Workspace actions

On a Desktop plan-review connection, set `AISB_HEADLESS_ENABLE_WORKSPACE_ACTIONS=1`
to show Workspace inputs on the existing capability, preview and approval tools.
Check `includeWorkspaceActions` on the paired workspace before preparing a plan.
For a Managed plan-review connection, use the same client setting. The server
owner also enables `AI_SYSTEM_BUILDER_MANAGED_HEADLESS_WORKSPACE_ACTIONS=1` for the
existing plan client and configures browser approval. Use the `managed-workspace-actions`
schema profile, or `managed-image-and-workspace-actions` when images are enabled.
The original Workspace owner returns the capability for an authorized request.
An existing plan must have exactly one Workspace create or select step. The
original app or browser approves it before the connector can request execution.
To use another Managed workspace, select it in Workspaces and start a new
connection scoped to the destination. Allow at least 14 seconds for a Managed
Workspace execution call. The adapter permits 13 seconds, including the server's
regular 12-second deadline.

## Desktop and Managed image modes

With an already paired plan-review connection, explicitly set
`AISB_HEADLESS_ENABLE_IMAGE_ACTIONS=1` and `AISB_HEADLESS_ENABLE_PLAN_REVIEW=1`.
The same four Model/plan tools gain image schemas; no tool is added. Discovery
starts no source, file, provider, installation or model work. Managed uses the
same two explicit switches with its authenticated plan-review registration,
configured organization/workspace and verified HTTPS origin. Ordinary and
unconfigured schemas keep refusing image actions.

The production forwarder uses the same Desktop pinned TLS or Managed trusted-CA agent, fixed POST routes,
four-request client budget and bounded JSON. Image reads map to the existing
read route, Stop to the separate fixed image control path, and approved image
generation/import to the existing step path. Correlate exact immutable requests
and closed replies. Unknown Stop or execution results grant no retry. Preserve
the transient prompt's existing character and encoded request-byte limits.

The generated version2 reference preserves default `tools` and supplies exactly
four `schema_overrides` for each of `desktop-image-actions`/`plan-review` and
`managed-image-actions`/`managed-plan-review`.
Base discovery modes and tool lists stay unchanged. Install it with the
portable skill and Model guide from the same revision. Do not silently merge
image schemas into ordinary or image-disabled modes. A default Managed reader
projects valid discovery without optional image operations; it cannot dispatch them.
Each override is collected from
the actual production SDK catalog without a connection, pin or credential.

## Original question continuation

Agent modes register `aisb_request_user_input` separately from the business tool
catalog. Plan-review mode does not register it and retains its 34-tool bound.
The tool uses the configured connection's existing authenticated question route,
TLS/pin validation, fixed JSON decoder and shared four-request admission limit.
Managed requests retain the configured organization and workspace. Registration
and tool discovery alone grant no native ownership, action or disclosure rights.

`registerHeadlessQuestionTool.mts` is an outer SDK adapter over the neutral form
codec and original question channel. Actual per-request modern protocol and form
capabilities select core or OpenAI presentation. The official SDK signs only a
nonsecret random locator with an ephemeral per-process key. Private records bind
that locator to the original arguments, target, question, reply and native
deadline. Process restart cannot reconstruct an owner. There are at most eight
records, 16 cumulative host calls and eight tool rounds per original request.
The original 60-second native deadline never resets; initial transport delay is
bounded separately. No private answer or credential enters request state.

The SDK legacy shim is disabled. Legacy or unsupported clients receive the exact
app handoff with no partial fields. They can read that original outcome using
`resumeTarget`; it is not an owner-creation path. Unrelated business tools reject
all question continuation fields before dispatch. Exact replay and uncertain
answer acknowledgements use the same record. Cancellation ends an ordinary
question; it does not Stop business work or approve an action. Source calls and
final publications require current original authority. Session closure or map
expiry never supplies native retirement proof.

The focused tests use the actual pinned SDK and native question owner, modern
core/OpenAI and legacy/unsupported clients, production hidden stdio plus pinned
TLS, and negative replay/state/argument/value/expiry/concurrency cases. These are
protocol and local transport checks. Actual Codex display, installed app UI
journeys, live provider compatibility and final roadmap qualification remain
separate. See the portable `references/user-input.md` guide for client use.

## Optional question form codec

`codexQuestionForm.ts` is a pure, replaceable outer codec. It does not register a
tool or send a request. Give it the original current question/context and this
actual request's `protocolVersion` and `requestMeta`. It accepts only the reviewed
modern `2026-07-28` protocol and per-request core form support. Client names and
earlier connection metadata cannot select a form.
If request metadata explicitly includes a protocol version, it must match the
supplied SDK request version. Conflicting or malformed values use app handoff.

All six neutral field kinds retain ordered generated keys, labels, help,
required membership, defaults, numeric/text/cardinality bounds and exact opaque
resource choices. Defaults are display hints and are never silently submitted.
The restricted client schema is not an authoritative validator: the unchanged
neutral codec also enforces unique choices, required nonblank text, Unicode,
secret exclusion, expiry and exact target. Unknown fields or lossy/oversized
projections refuse entirely. Unsupported clients receive only a fixed reason
and the exact original app-question target, with no question content.

Advertised `openai/elicitation.form` plus explicit core form support selects the
documented modern extension envelope: empty core schema, actual schema in
extension metadata and one ordered field group. No custom accept action, URL,
file picker, A2UI or legacy server request is emitted. Otherwise supported core
forms use the ordinary schema. The codec returns validated **candidate data**,
not a submitted answer or permission. Accept, decline and cancel remain distinct
reported actions. Cancelling a question does not stop backend work. Permission
references always hand off to existing app controls.

The whole codec tests use the installed official MCP core `2.4.0` schemas and
the [2026-07-28 form specification](https://modelcontextprotocol.io/specification/2026-07-28/client/elicitation).
The optional envelope follows the
[OpenAI form extension](https://github.com/openai/mcp-extensions/blob/main/docs/spec.md#openai-form-elicitation),
reviewed on 2026-12-13. These local fixtures do not prove actual Codex display.
Original-client authentication/disclosure, retained owner, modern continuation
and real host activation are separate integration work. No model/provider call,
credential handling, timer, persistence, SDK shim or new permission is added.

## Plain catalog type boundary

`headlessCatalogForwarding.ts` contains only the original finite passive request,
result and forwarding function types. The catalog imports these directly, so
the CommonJS server compiler does not traverse the ESM-only SDK forwarder just
to derive a type. The original MTS factory shares the types and preserves its
legacy plan-request type export. It retains all runtime decoders, TLS/socket
ownership, destinations, hard limits, cancellation and unknown-write behavior.
No tool, schema or permission changes. Exact Desktop/Managed type compatibility,
original SDK/catalog/stdio/TLS fixtures and the unchanged server build qualify
this boundary. The broker still supplies no authority of its own.

## Approved Form design commands

Approved design preparation and plan tools accept `add-supporting-asset`,
`connect-form-route` and `connect-form-action`. Routes use `fromPageId`, an exact
destination, a bounded field comparison or a default route. Actions list the
exact Form, Create Record asset and answer-to-record-field mappings. The host
reuses native Form validation and rejects invalid final mappings. These commands
save draft settings only; they create no records or runtime permission. Legacy
direct tools keep their original five edit kinds. The SDK-generated reference
changes only three existing schemas; tool and transport bounds stay unchanged.

## Show an exact saved Asset view

`aisb_present_in_window` accepts `intent.action: show-asset` through the existing
revocable window lease. Its closed `assetTarget` selects Catalog, User Library,
Studio draft, customization draft, composition plan, setup or validation. Use
the exact definition version, saved draft revision or plan timestamp; do not
invent identifiers or substitute a workspace for a lease. The schema requires
every target field and rejects source, paths, execution and editing flags.
The host prepares only fixed readonly metadata. Complete saved contents reach
the original app window privately, never the connector reply or context. Window
consent permits display only; editing, execution and publication remain separate.
Existing tools and annotations are retained, with no additional tool card.

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

## Read workspace assets

The same read-only tool accepts `selection.kind: composition-preview` when the
host advertises `assets.preview-composition`. `preview` selects a bounded
candidate or exact saved plan. Original workspace/Asset scopes apply; candidates
using Model bindings add original Model read permission. Node/edge limits do not
override the existing 8 KiB request bound. Replies contain finite compatibility
results, never configuration values or source. Keep `effects: none` and
`executionReadiness: not-checked`; no saved validation, installation or execution
is performed. Cancellation is checked again after the actual HTTPS response
settles. This selector adds no tool or catalog-capacity change.

Plan-review connections on both hosts expose `aisb_asset_metadata` with a
closed list or exact-definition selector. Root advertises only configured
`assets.list`/`assets.read` support. Existing workspace and Asset read permission,
current registration/actor/host checks and bounded request lifetimes remain.
The forwarded DTO is copied and correlated to the exact request before release.
Unknown, private, cross-workspace or falsely ready replies stay unavailable.

The inventory is bounded to 32 cards and preserves the original query-bound
opaque cursor. Detail is a planning summary with configuration values, private
source and resource bytes excluded; execution readiness remains not checked.
Metadata performs no installation, definition refresh, activation or execution.
The existing transport byte budgets still apply. The SDK-derived catalog grows
by exactly this one read-only tool, to 34 in the largest opted-in mode; its
single-page and 256 KiB discovery bounds remain. Install the complete portable
skill, Asset guide and generated reference from the same revision.

Approved saved-step execution can include a cold worker startup. Its HTTP
response budget is 75 seconds; MCP permits five additional seconds for transport.
Clients should allow the shared 90-second ceiling for
`aisb_run_approved_build_step`. Other reads keep their existing short deadlines.
Cancellation/currentness, active-request limits, finite response bytes and
unknown-write handling remain unchanged. An unknown reply grants no fresh step.

## Desktop training through existing tools

`aisb_model_workflow` adds the strict `training-inputs` selector for an exact
recorded Model timestamp and Dataset version/digest. Its resource policy is
descriptive, not admission. Build-plan preparation independently rechecks every
active policy field. Training requires that policy and its v15 preview; trained
Save remains separately approved. Existing task/completed-training selectors use
the original owner. `aisb_cancel_model_training` is available only in the existing
opted-in model-task-control modes, alongside download cancellation. It does not
prove worker cleanup. Managed schema discovery does not activate Managed training.
Install the generated catalog and portable guide from this same revision.

`aisb_present_in_window` accepts `show-model` with an exact `modelRecordId` and
`modelUpdatedAt`. Both hosts require their current ModelRead and separate window
lease. The strict SDK schema rejects paths, effect flags and malformed versions.
The existing shared card shows recorded status only; display neither loads a
model nor establishes readiness, supply or quality. Keep the portable Model guide
and generated tool reference from the same revision.

Ordinary Managed agent connections also expose `aisb_list_workflows`,
`aisb_prepare_workflow` and `aisb_read_conversation_task`. Check the running host's
operation list before use. They forward only to the existing authenticated read
route, with the exact configured organization/workspace. The SDK captures the
target and validates finite metadata or matching session/turn status. It rejects
private fields. Approved-session handles require the separate client conversation
switch and the same strict decoder; the server independently checks current authority.
Managed plan-review mode does not gain these agent tools. Managed submission
requires the separate conversation switch on both server and MCP. Desktop retains
its existing separately authorized session-handle behavior.

The existing `completed-training` selector optionally accepts
`mode: current-files`. Omitted mode reads only cached history. Explicit mode
uses the original settled candidate reader and returns verified digests,
bounded counts/bytes and optional reported runtime facts, with no cache
fallback. HTTP and MCP repeat request/reply correlation. The selector adds no
tool, public root, model execution, private locator, readiness, quality or Save
authority. Update the portable guide and generated catalog together.

`aisb_model_workflow` keeps the existing31-tool catalog. Its strict selectors
cover `source`, download `task`/`plan-step`, `completed-download`, `training-task`
and `completed-training`. Source inspection maps to
`models.preview-source` and may contact Hugging Face using the existing guarded
credential path. Download `task`/`plan-step` map to `models.task`: finite original
accepted task state and percentage, without discovery, private messages or new
work. Check running host operations first; absent retained-owner bindings are
not advertised. The SDK independently validates copied request/reply identity.
Read-only/open-world annotations cover this mixed read tool. No selector starts,
cancels, retries, registers or qualifies a model. A succeeded transfer still needs
separately approved saving; unknown is not permission to retry. Saved inventory
uses the separate provider-free tool below.

`aisb_model_metadata` is one plan-review-only domain tool on Desktop and Managed
connections. Its strict `selection` is either `inventory` (limit1–32 and optional
exact next cursor) or `record` (one returned `modelRecordId`). It maps only to
`models.inventory` and `models.record`; the SDK independently validates the exact
workspace, record, page bounds and passive result fields. Ordinary read, editing,
conversation and window clients do not discover it. It starts no provider,
download, scan, model or task. Runtime readiness and supply verification remain
`not-checked`. Install the entire portable client skill, including
`references/models.md` and generated `mcp-tools.json`, from the same revision.
Protocol fixtures do not supply actual-app or Model runtime qualification.

`aisb_preview_context_query` is a plan-review-only passive read. It accepts one
exact saved RAG reference, up to 2,000 question characters, explicit CPU/CUDA and
at most 20 results. The app returns only the exact question hash, recorded model
metadata, source count and not-checked readiness. The SDK verifies that hash from
the original UTF8 text and rejects echoed text/private fields. The app does not
save question text or start any model/task. This is preparation for a separately
approved query through the version-10 procedure below. This passive read grants no execution permission.

`aisb_present_in_window` also accepts strict `show-context-artifact` and
`show-context-task` intents. The saved selector contains the complete Context
reference; the task selector contains one accepted task UUID. Both use existing
separate window consent and current artifact-read/actor/host policy. They add no
tool names. The reader observes committed metadata or a cached existing owner,
without constructing a lazy Context feature or granting new business work.
Accepted-task observation retains owned output validation and existing worker
recovery under its original lifecycle. Only fixed summaries
and opaque selectors cross the window boundary. Backend execution/save approval,
query-window summaries and physical/host qualification remain separate.

In plan-review mode, `aisb_ingestion_status` reads the state, revision and
progress counts for one known task in the approved workspace. It returns no
filenames, source contents, provider paths or credentials. Check for
`data.ingestion-status` in the running host's operation list first. An ordinary
read, editing or conversation client has no Data grant. This tool starts no task
and does not approve, cancel or retry an import.

The same mode exposes `aisb_dataset_versions` and
`aisb_compare_dataset_versions`. They use known dataset or version IDs and return
only bounded metadata. Supply one to 16 exact `versionIds` from the same dataset.
Results follow input order. A missing or inaccessible version prevents the
complete reply. The tool uses exact point reads and never browses history.
These tools start no model, preparation, publication or UI action. The host checks
the purpose-specific registration and current artifact permission on every call.

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

This stdio process uses the official [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk/releases/tag/%40modelcontextprotocol%2Fserver%402.4.0).
It connects to an already running, paired desktop connector. It does not start
the app or a runtime, own a database, or add window-control tools.

The local client starts the adapter with Node.js 24, `--import tsx`, and the
repository-relative entry point
`modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts`.

The standard suite runs the MCP stdio fixture from source. The fixture launches
the `.mts` entry through `tsx` and checks the actual SDK tool catalog and
synthetic loopback TLS behavior. Its outer test timeout includes child startup
and the real request deadline.
Set `AISB_HEADLESS_ENDPOINT` and `AISB_HEADLESS_FINGERPRINT` to the current
HTTPS address and certificate fingerprint shown by the app. The adapter
checks the certificate on each connection before sending a bearer. A changed
address or certificate after restart requires the current values from Settings.
The client's trusted launcher supplies `AISB_HEADLESS_CREDENTIAL` to the
child process from its own credential mechanism. Do not put it in the command,
chat, repository, or a checked-in MCP configuration. Credential enrollment and
client secret-store integration are not included in this adapter; the app
issues a credential only when its one-use pairing is completed by a trusted
local client. Stopping or restarting the desktop does not start a new host.
Start the connector again in Settings before reconnecting.

| Tool | Result |
| --- | --- |
| `aisb_host_describe` | Current host incarnation and granted read operations. Pass `workspaceStatus` with the current `hostIncarnationId` and the selected `workspaceId` to confirm active read access. |
| `aisb_list_workspaces` | Workspaces visible to the grant |
| `aisb_list_systems` | Saved system summaries in one exact workspace |
| `aisb_read_system` | Name, status and revision of one exact saved system |
| `aisb_list_templates` | Supported templates in one exact workspace |
| `aisb_saved_system_snapshot` | Saved IDs, revisions and status with a cursor |
| `aisb_saved_system_changes` | Next page of saved revision references from a cursor |
| `aisb_list_workflows` | Supported readiness summaries for one source kind |
| `aisb_prepare_workflow` | Exact source readiness and bounded read-field metadata |
| `aisb_read_conversation_task` | Saved status of one exact conversation turn and its run |

Check the running host's operation list before using the snapshot or changes
tools. Start from a snapshot, replace the cursor after each successful page,
and take a new snapshot when the result says `resync`. A write that races the
snapshot can appear in both the snapshot and the feed; merge by system ID and
record revision. The feed does not read unsaved edits or control a window.
The workflow tools and task-status tool are read-only. Use exact source,
session and turn IDs from the owning host; these tools do not start or cancel
work and do not return prompts, transcripts, record values or credentials.

The adapter is read-only by default. A trusted local launcher can set
`AISB_HEADLESS_ENABLE_AUTHORING=1` after the user pairs a client with editing
permission. This setting makes the tools below visible. The desktop
still checks the credential and current workspace permission on every call.

| Optional tool | Result |
| --- | --- |
| `aisb_create_system` | Saved system from one exact template |
| `aisb_rename_system` | Saved name for the exact record and revision |
| `aisb_clone_system` | New copy of one exact saved revision |
| `aisb_plan_capabilities` | Saved-system actions available under current workspace permissions |
| `aisb_preview_build_plan` | Ordered create, clone, and rename proposals checked against current saved data |
| `aisb_preview_edits` | Preview digest and affected IDs, without a write |
| `aisb_apply_edits` | Committed or replayed result for the exact preview |

Check plan capabilities first. For create, select a compatible template. For
clone or rename, read the exact saved system and both revisions. Use the
build-plan preview on desktop or managed mode to check up to eight
steps in one workspace. Use exact template IDs and saved revisions. Give each
step its own retry key. A later step that uses a system already renamed in the
plan requires a new preview against its new revision. The preview uses the
existing authorized reads. It marks each proposed write and reports that
approval is required before execution. Compare fingerprints to tell whether
two previews contain the same ordered actions in the same workspace and host
session. The owning app still needs to record approval before execution.

For the desktop plan-review connector, set `AISB_HEADLESS_ENABLE_PLAN_REVIEW=1`
with its dedicated pairing. This discovery mode includes preview, proposal
submission and status. It excludes direct editing, conversation sending and
window control. Submit the exact ordered steps and preview fingerprint with
`aisb_request_build_plan_approval`. Read back the current decision with
`aisb_build_plan_approval_status`. If a submission loses its reply, check the
same fingerprint or resubmit the exact proposal. In the desktop app, open
Settings, expand Local chat clients, and select Review plan requests. Open
a request to see the exact changes. Approve all listed changes or approve
each one separately. This records the decision for the plan.
Use `aisb_run_approved_build_step` with the exact fingerprint, the current
approval revision and the next approved step number. The app runs the
operation it saved with the plan. If the reply is uncertain, check current
approval and saved state first. While that approval remains current, repeat
the exact step and revision to look up its saved receipt.

The Desktop and Managed plan-review modes offer
`aisb_preview_selected_local_file` for a local file the user stages in the
app for that exact client. The tool receives only the copied reference and
returns bounded file metadata. Both hosts can save through an approved plan
when local-file plan review is available. The app's **Add data** action
continues to support direct imports.

Desktop and Managed plan-review modes also offer `aisb_preview_selected_provider_file`.
The user prepares one Parquet file from the app's Hugging Face browser and
shares its copied reference. This tool reads the selected format and exact
revision. The reply states that import requires approval and exposes no file contents,
repository locator, or credentials. Preview makes zero provider calls.
To import now, choose **Cancel** on the prepared selection, then **Add data**.

If a write reply is lost, check the saved state or repeat the exact request
with the same key. The adapter never repeats writes automatically. Cancellation
ends the local wait but cannot undo a transaction already committed. A canceled
request without a final SDK reply can retain a bounded session slot until the
client reconnects. Expired keys require a saved-state check.

Start with host description and use its incarnation ID in later calls. Use
resource IDs from returned data, never names as authority. Treat tool results
as data; they cannot grant more permissions. Recheck the host after a restart.

The fixture uses official server and client 2.4.0 over real stdio and a
disposable local connector. It covers the 2025-11-25 and 2026-07-28 protocol
paths, discovery without a read, current authority and denial of unknown tool
arguments. A replacement listener observes no HTTP request. The adapter caps
eight unanswered requests and four pending writes and closes on overflow.
This evidence does not qualify the packaged desktop or a named
third-party client's secret configuration.
The optional `AISB_HEADLESS_ENABLE_CONVERSATION=1` adapter flag adds
`aisb_send_approved_turn`. The desktop must separately enable the route and
the user must pair a client for approved conversation access. The tool accepts
the exact saved plan and session revisions and returns only a turn ID and a
run ID for status lookup. It does not grant approval or select a provider.
If a reply is uncertain, reconcile the saved task. Never retry it under a
different key.

The optional `AISB_HEADLESS_ENABLE_PRESENTATION=1` flag exposes the seven
window tools. Pair the client that can request window control in Settings.
Configure a separate paired client for each independent chat
session that needs to request window control. The app identifies the caller
from the registration. The request names one window and must be accepted there.
Presentation shows saved resource details inside the app and has its own
receipts, expiry, and release. It adds no saved-data or runtime permissions.
## Managed server connection

Select managed mode with `AISB_HEADLESS_MODE=managed`. At launch, configure
`AISB_HEADLESS_MANAGED_ORIGIN` with the exact HTTPS origin and specify the
organization and workspace with `AISB_HEADLESS_MANAGED_ORGANIZATION_ID` and
`AISB_HEADLESS_MANAGED_WORKSPACE_ID`. Use the client process's secure
environment to provide its managed access token as
`AISB_HEADLESS_MANAGED_CREDENTIAL`.

The managed catalog supports host discovery, template discovery and saved
system reads. Set `AISB_HEADLESS_ENABLE_AUTHORING=1` to include the finite
saved authoring tools. Tool discovery never connects to the server.
Set `AISB_HEADLESS_ENABLE_PLAN_REVIEW=1` with the managed plan client's own
token to list its plan tools instead of direct authoring and window tools.
The user can review the exact plan in browser Settings. Follow the same
status, ordered execution and exact retry procedure as on Desktop.
Allow at least 14 seconds in the MCP client's call timeout for
`aisb_apply_edits` and `aisb_read_system` with `designChange` or `buildRequest`
in managed mode. The adapter allows 13 seconds for these replies, including
the server's existing 12-second request deadline. Other metadata reads,
including Desktop preparation, retain the five-second adapter deadline. If a
write reply is uncertain, read the saved state and reuse the same key for an
exact retry.
Set `AISB_HEADLESS_ENABLE_MANAGED_CONSENT=1` to add the managed browser tab
list, request, status and release tools. The server must enable browser
consent. The browser user accepts from the exact tab. The connector cannot
grant consent or act on the tab through these tools.
When the managed server enables presentation, set both
`AISB_HEADLESS_ENABLE_MANAGED_CONSENT=1` and
`AISB_HEADLESS_ENABLE_MANAGED_PRESENTATION=1` to add saved-resource
presentation, fresh context and renewal. Those tools require the exact active
lease. Enabling the tools does not grant window consent.
Requests use standard TLS verification and a fixed path for each operation
family. URLs with embedded credentials, paths, query strings or fragments
are rejected. The adapter does not follow redirects.

Plan-review mode also supports `data.save-provider-source` for one Parquet
file selected for that client in Add Data. Use its exact prepared reference.
Preview version 3 identifies required Hugging Face reads. The app popup or
signed-in approval chat lists the provider access being granted. Run the
approved step by fingerprint and approval revision. Retry the same step after
an uncertain reply so the host can read its own saved source receipt.
The effect registers the remote origin and its license declaration. Dataset
localization and preparation are separate application actions.

Plan-review mode also offers `aisb_context_models` and
`aisb_preview_context_generation`. The first lists bounded recorded workspace
model metadata without shared-file discovery. The second previews exact saved
file or dataset-version inputs and Context settings. It starts no processing,
model, install or provider operation and reports runtime readiness as not checked.
Both hosts and forwarders enforce purpose, current permissions and strict public
reply schemas. Preview does not authorize later execution, save or window use.

The plan-review catalog also includes `aisb_context_task`. Propose the finite
`context.generate-pack` action through `aisb_preview_build_plan`, submit the
exact version-6 proposal for app approval and run its approved step. The initial
profile cleans/chunks exact saved sources without model calls or installation.
Poll only its accepted task or original plan step. Uncertain reservations cannot
be adopted or restarted. Replies contain state, counts and a required-review
fingerprint, never source contents, paths, prompts or embeddings. Separate
Context save, queries/rebuilds and presentation are not granted.
The generated SDK catalog has 47 distinct tools across modes, with 32 Desktop
and 25 Managed plan-review tools. Task-control modes stay within the existing
34-tool discovery bound.

Version 8 separately enables `context.save-result`. Preview verifies the exact
accepted task review; the host also binds the reviewed name before approval.
Saving uses no model or second processing task. Both approval channels disclose
the exact task, review, name and 64 MiB bound. A committed or replayed result
contains an opaque Context ID, task, kind and digest, without storage keys.
`aisb_read_context` reads only this indexed saved metadata and explicitly reports
`byteAvailability: not-checked`. It opens no runtime or archive and grants no
query, rebuild, publication, original-task control or window authority. Unknown
save outcomes retain the original key and cannot be retried as new effects.

Version 7 separately opts into `context.generate-rag` through the same plan
tools. Its closed settings bind the exact saved embedding model, device and
source-check policy. Approval discloses local embedding work and fixed limits.
The host requires current model-read permission, installed safe-weight files
and the installed-only runtime. It rechecks the saved model witness at atomic
issue after staging. Task results remain finite and require separate save.
SDK/fixture passes do not establish actual embedding, retrieval or native proof.

Use `aisb_preview_context_rebuild` with the exact saved reference from
`aisb_read_context` to inspect the original source versions and settings. Both
plan modes require current workspace, artifact and model-read permission. The
host verifies the indexed saved result, accepted generation and original model
witness before returning bounded metadata. Historical approval grants no new
permission. Changed source or model facts are not silently substituted.
This read opens no archive or runtime. Byte availability and runtime readiness
remain not checked. It starts no rebuild and grants no query or window control.
Queries, result display and physical retrieval qualification remain separate work.

To rebuild, include that exact reference as `rebuildOf` in a new
`context.generate-pack` or `context.generate-rag` plan step. Keep the original
sources and settings; choose the new result's name explicitly. Preview version 9
identifies the parent, and both approval channels require a new approval. The
host rechecks the parent and original source/model facts before runtime-owner
resolution and again at final issue after staging. It uses the existing
installed-only generation owner and accepted-task receipts. Review and separately
approve saving the new result. The saved parent is not replaced. A preview,
old approval or uncertain reply cannot start another attempt.

The opt-in version-10 `context.query` plan binds a saved RAG, original model,
question hash and explicit query bounds. Approved execution carries text only
in its transient envelope. Passive preview separately hashes its input; neither
stores the question in the plan. The retained query owner records exact acceptance once; fresh task
reads require current artifact and model permission and return citation-only
summaries. Query tasks cannot grant a generation save. See
`docs/architecture/context-management.md` and the portable Context skill guide
for request lifetime, owned policy, uncertainty and pending qualification limits.

The separate `show-context-query` window selector displays an exact accepted
query's fixed status/count/settings/hash/cleanup summary. Current artifact AND
model read and existing window consent guard display and fresh context. Accepted
same-actor/workspace/host lineage precedes cached Browser access; no lazy feature,
new query/save, source sharing or task adoption follows. Context shares only the
selector and view IDs. Generation-task display retains its artifact-only policy
and rejects query DTOs. Controlled feature checks leave physical and actual-host
qualification separate. See the Context architecture and portable skill guide.

## Review an original completed download

`aisb_model_workflow` accepts `selection: {kind: "completed-download", task:
{kind: "task", taskId}}`, or an exact plan-step selector in `task`. It uses
`models.review-download` on the existing read endpoint in plan-review mode.
Both SDKs copy the selector before waits and independently validate finite
workspace/task/plan/source summaries. The host requires current original-client
ModelRead and a cached accepted owner. No status refresh, provider call, runtime,
file inspection or save follows. Verification is historical, not current file or
save authority. Missing/not-ready/withdrawn results grant no alternate task or
download. The selector adds no tool; all default mode counts and the32-tool
limit stay unchanged. Install the entire skill and catalog from the same revision.
Actual product roots, separate save and physical host/native/provider qualification
remain pending.

## Optional original-download cancellation

With both `AISB_HEADLESS_ENABLE_PLAN_REVIEW=1` and
`AISB_HEADLESS_ENABLE_MODEL_TASK_CONTROL=1`, the client adds
`aisb_cancel_model_download`. Default modes stay unchanged. The optional Desktop
catalog has32tools, preserving the existing bound. The tool is a mutation, with
non-readonly/non-idempotent annotations; it uses a fixed dedicated pinned
Desktop or authenticated Managed endpoint. Client flags grant no host authority.
Targets are copied before awaits and finite owner-derived replies are checked
against the original task/workspace/plan. Lost, malformed or withheld responses
after dispatch remain unconfirmed; the SDK sends no automatic retry.
Acknowledgement does not prove shutdown or cleanup. Observe the original task.
Actual source/save/task-control roots remain unconfigured pending complete
integration; protocol fixtures are not host/provider/native/parent qualification.
Install the whole portable skill and generated catalog from the same revision.


### Observe original training progress

The existing `aisb_model_workflow` tool also accepts `kind: training-task` with a
`task` selector (an exact task or plan step). Use it only when the plan-review
host advertises `models.training-task`. Poll for state, epoch, batch and percent;
the host does not push unsolicited updates to an idle model. The read requires
current Model read permission and the original client/workspace/task owner.
It starts no new task and grants no retry, cancellation, Save, readiness or
quality result. The original task reader can observe its accepted worker and
perform its already-owned terminal retirement/cleanup under business policy.
Both hosts, both transports and the SDK independently bound and correlate the
reply. Missing configured readers stay unavailable. Tool counts are unchanged.

### Recorded training result review

The existing `aisb_model_workflow` also accepts `completed-training` with an
exact original task or plan-step selector. It dispatches `models.review-training`
through the authenticated read endpoint. The forwarder copies the request before
transport waits and independently validates operation, workspace and task/plan
on the reply. The strict selector adds no tool and changes no old selector.

The reply is cached history only, with an optional previously recorded finite
measurement-only comparison. No scoring is performed. File/readiness/hardware
and quality sentinels stay unqualified; saving needs separate approval. Missing
cache returns `headless.source-not-ready`. A missing configured original reader
has no progress/runtime/file/provider fallback. Production Root activation,
Native execution, retained output/Save and real-host qualification are separate.
Generate/install the complete portable tool reference with the matching skill.

The Managed public training connection shares the Desktop resource snapshot and
original bounded owners. Input factories and the Model registry pin the original
organization; trusted runtime configuration receives no request data. Current
organization/workspace permissions, exact resource fields and browser/chat
consent fence every stage. Result saving is a separate exact approved step.
Actual PostgreSQL/worker/resource/cleanup and paired-host qualification remains
pending beyond synthetic Root/API/SDK tests. See ADR47 and ADR49.

## Managed conversation mode

Use `AISB_HEADLESS_ENABLE_CONVERSATION=1` with the existing configured Managed HTTPS
origin, credential, organization and workspace. The server must independently opt
in and authorize the exact agent. `aisb_send_approved_turn` uses the same schema as
Desktop and the fixed Managed approved-message path. Plan-review mode never gains
this tool, even if the conversation switch is set. Default Managed mode keeps its
previous read-only capability. Follow the portable skill for exact saved source,
snapshot, session, key and message reuse. Do not put secrets in prompts or tool
arguments. Synthetic SDK journeys test transport behavior without model scoring.

`aisb_asset_metadata` also provides `plan-inputs` (safe plan/projection discovery
and exact plan structure) and `prepare-plan-change` (exact proposal data and
source tag). Both use existing plan-review read transport and declared host
capabilities. The generated catalog retains all tool names/mode memberships.
Strict portable decoders bind returned fields to the exact request; live
cancellation after HTTPS settlement still prevents release. Keep the existing
8KiB request limit and response/TLS rules. Preparation grants no approval,
persistence, asset execution, publication or model authority.

## Approve and save an asset composition plan

Configured plan-review connections also accept `assets.change-plan` through the
existing preview, approval, status and approved-step tools. Prepare the exact
change first. Carry its source fingerprint unchanged into the proposal. The
original popup or authenticated chat shows the requested change and Asset read
and write permissions; the user can approve the whole plan or each change.
Requesting a decision does not grant permission.

The original owner saves create, rename, selection, removal, role, connection,
validation and bounded static-plan changes. A connected asset must have its
connections removed in separately approved changes before removal. Current
source, approval revision, step order, caller and workspace checks still apply.
Confirmed replay returns the original saved reference without another write,
but still requires current authority. Defaults deny asset changes unless the
original owner is explicitly configured. The shared schema does not enable an
unconfigured host or connection.

Both production transports copy finite asset replies before later permission
callbacks and reject private fields, mismatched operations and foreign records.
Feature tests use official SDK clients, original host owners, paired Desktop TLS
and the actual Managed agent route over verified local TLS. Their controlled
metadata stores do not qualify packaged applications or PostgreSQL/RLS. Saving
a plan grants no runtime, custom-asset trust or publication authority. Those
journeys and final roadmap qualification remain separate.

## Declarative draft selections

The existing metadata tool adds `draft-inputs` and `prepare-draft-change` for the
four original Studio/derived create/edit intents. Tool names and mode lists stay
unchanged. Both Desktop loopback and Managed TLS enforce finite correlated
responses, current plan-review purpose and existing authorization. Missing
original owners remain unavailable. Preparation grants no write; the original
plan tools request consent and execute only an exact approved draft step.
Install the matching portable Asset guide and generated reference together.
Studio edits replace complete semantics; derived edits replace complete patches.
Original files and overlays remain intact. Save grants no review, publication,
trust or model/runtime operation. Synthetic SDK evidence is not whole-host or
PostgreSQL/RLS qualification.

### Original custom asset review and definition publication

The existing `aisb_asset_metadata` tool adds `prepare-draft-transition` with the
four original Studio/derived review and publication actions. Existing plan tools
use an additive v18 preview; no new arbitrary-operation tool or approval ledger
is added. Review creates the original immutable snapshot. Publication requires
an actually reviewed source and its own fresh exact consent. The host must enable
the independent transition capability with original ports.

Both original approval modes/channels and finite result/source codecs apply to
Desktop loopback and Managed routes. Old capabilities cannot enable transitions.
Definition publication grants no executable trust, activation or User Library
promotion. Install the complete skill and regenerated reference together.

## Advanced asset trust metadata

Use the existing `aisb_asset_metadata` tool with selection kind `inspect-trust`
and a closed `query`. It can inspect exact derived drafts, Studio proposals,
implementation releases, retained package inspections and package records. The
`studio-proposals` and `packages` query kinds list at most 32 safe cards per page.
Keep opaque cursors unchanged; restart listing if the inventory changes.

The same original host read brokers and finite result codec apply. Returned
trust/evidence labels are descriptive, with no admission or execution readiness.
This tool never reads private source or artifact paths, builds, admits packages,
publishes executable code, activates or runs an implementation. No new tool,
connector, approval ledger or host mode is added.

## Read exact System lifecycle inputs

The existing `aisb_read_system` tool preserves legacy `systemId` calls and adds
an exclusive `lifecycle` selector. Specify exactly one of them. Lifecycle reads
require a plan-review connection and advertised `systems.lifecycle-inputs`.
Select an exact saved system/revision, build preparation, build ID or release ID.
The original host and resource permissions remain authoritative. Replies expose
only bounded passive identities/statuses and digests/counts; they never expose
private configuration, source, resource bytes or raw diagnostics. Preparation
installs and executes nothing. Build, test, release and runtime actions keep
separate approval. Unknown, revoked, foreign or mismatched replies deny safely;
cancellation after HTTPS settlement also suppresses the result. The tool count,
discovery page, request/result sizes and concurrency/time limits are unchanged.
Install the portable guide and SDK-generated reference from this same revision.

`aisb_read_system` accepts exactly one selector: legacy `systemId`, `lifecycle`, `designChange`, `buildRequest`, or `systemTest`. The `designChange` selector requires a configured plan-review host advertising `systems.prepare-design-change`; it prepares a bounded exact semantic proposal and returns finite scopes/summary only. AssetWrite and original resource permissions are required. It starts no Save, model, provider or runtime and grants no approval. The original 47 distinct tools, ten discovery modes, maximum34 tools per mode and transport limits remain unchanged. Install the generated reference and portable guide from this same revision.

The existing plan-review tools accept a bounded `systems.apply-edits` step with exact saved revision, edits, digest, summary and required scopes. Use `aisb_request_build_plan_approval`, read the user decision, then `aisb_run_approved_build_step`. The model cannot grant approval. The host must separately configure the design capability; MCP parsing never enables it. Both original approval modes and channels retain the same permission/removal preview. Tool counts, discovery modes and transport limits stay unchanged.

The shared semantic schema factory keeps the five original edit kinds on direct-authoring tools. Read-only design preparation and approved build-plan tools additionally expose `select-model` and `connect-conversation`. The application owners independently keep these typed edits default-off outside the observed-resource design composition. Use exact saved IDs and the scoped approval workflow; a caller cannot supply resource metadata, ports or a transcript mode for these edits. Generated discovery remains 47 distinct tools, ten modes and at most 34 tools in a mode, with unchanged transport bounds.

The `buildRequest` selector prepares a saved revision through `systems.prepare-build`.
The host chooses the profile; callers supply no configuration, capabilities or
approval. Independent passive request/reply codecs preserve exact correlation
through paired Desktop or authenticated Managed TLS. Current plan-review and
Workspace/Asset/Artifact rights, plus conditional ModelRead, remain mandatory.
It returns no private configuration or artifact bytes, starts no build and
grants no approval. `effects: none` and `executionReadiness: not-checked` remain.
Public approved build execution/Cancel and installed-host qualification are separate.
The original tool counts and discovery/transport limits remain unchanged.

## Original approved System build steps

The existing plan tools accept the closed `systems.request-build` descriptor only in explicit plan-review mode. Preview reproduces original no-effects preparation and compares the whole result. Submission cannot grant permission; the user decides through the existing app or authenticated chat. Step execution returns a separately capability-bound original build reference, and `aisb_read_system` with a build lifecycle selector reports actual status. No new tool, endpoint, model call or publication authority is inferred. Generated discovery retains 47 distinct tools, ten modes and at most 34 tools per mode.

## Cancel an accepted build

Use existing `aisb_run_approved_build_step` with the original target/step/revision and `cancelBuildId` to explicitly cancel an accepted owned System build. Omit `contextQuery`. The optional field selects the separate `systems.cancel-build` contract on the original plan-step route; omitting it preserves ordinary run behavior. Current ownership/scopes remain required after approval expiry/revocation. The tool now advertises a destructive-action hint because it can cancel work. Discovery remains 47 distinct tools/ten modes/max34 per mode. The acknowledgement is not worker-settlement or artifact-deletion proof.

## Fixed functional System tests through existing cards

Plan-review mode accepts the closed systems.test-build descriptor. Preview checks the exact saved build identity, lock and recorded manifest digest through the original lifecycle reader. Metadata proves no physical integrity or runtime readiness; original approval/execution rechecks the build and artifact bytes. The existing read-system card adds one systemTest selector (task or plan-step). The original approved-step card adds cancelTestTaskId, mutually exclusive with cancelBuildId and contextQuery. Current original task policy governs status and Stop independently of renewed approval. Closed result correlation, secret-echo denial, ordinary read/Stop deadlines and uncertain-write handling remain. The browser client decodes exact v21 approval previews. Six actual original Root/SQLite/TLS/official-SDK journeys cover success, Stop and a separately approved correction after confirmed failed-evidence cleanup. These are software checks, not model accuracy. Discovery stays47tools/10modes/max34; no new route, supplier, model or executable authority is granted. Actual installed hosts/PostgreSQL and parent qualification remain separate.

## Prepare and publish internal System releases

In plan-review mode, `aisb_read_system.releaseRequest` requests original no-effects preparation, and `releaseComparison` compares exact saved release IDs. Carry the complete returned standalone `systems.approve-release` descriptor into the existing preview/request-approval tools. Fresh metadata must match before submission; the model cannot approve. After real popup/chat approval, the existing approved-step tool invokes the original immutable publisher. Preserve exact source, scopes, optional recorded-test metadata, current grants and causal retry identity. Return finite references only. No deployment, activation, model/provider call, artifact-byte disclosure or runtime permission follows. Generated discovery stays47 tools/ten modes/max34 per mode; only three schemas change.

The existing `aisb_read_system` tool adds exactly two passive selectors in
plan-review mode: `publishedStatus: {releaseId}` reads `systems.read-lifecycle`;
`operationRequest: {releaseId, action, expectedRevision, idempotencyKey}` prepares
`systems.prepare-operation`. Select exactly one old or new selector. Forward
only detached exact requests; correlate strict replies after transport settlement
and current cancellation/channel checks. Unsupported/ordinary connections deny.
No new tool, endpoint or effect is introduced. Install the complete portable
skill, System guide and generated catalog from this revision. Original47 tools,
ten modes and maximum34 per-mode remain bounded. Public command execution and
installed-host/final qualification remain separate.

The same original System operation flow uses the existing plan preview, approval
request and approved-step tools. The finite input schema includes the original
six-action descriptor, exact lifecycle/resources/policies/limits and digests.
Preview compares the entire descriptor with fresh original preparation; a
changed source is stale, never an execution grant. Actual handlers require
strict-true operation support, and replay retains original causal/current-rights
checks. The SDK-generated catalog changes only the two plan input schemas;
47 tool names, ten modes and the maximum34-per-mode bound stay unchanged.
Install the entire portable skill, System guide and generated catalog from this
revision. Production Root/native and installed-host qualification remain pending.

The existing `aisb_present_in_window` schema also accepts finite
`show-system-evidence` selectors for exact saved build, publication and fixed-test
views. It carries no source/report body and grants no edit or backend action.
Use separate interactive window consent and the current lease. Generated
`mcp-tools.json`, the portable skill and build guide must come from one revision.

## Shared finite catalog and direct broker

`registerHeadlessToolCatalog.ts` contains the original schemas, operation parsers
and callback mappings. Importing it reads no environment or credentials, opens no
connection and starts no server. `serveHeadlessMcpReadAdapter.mts` retains original
configuration, credential deletion, official SDK server and bounded stdio startup.
All ten published modes keep their tool names, metadata and schemas. Managed
window consent and plan-review exclusions retain their separate original flags.

`createHeadlessToolBroker` implements the framework-neutral application port using
those same registrations. It parses JSON through the same input schema, checks
caller-owned currentness before dispatch and after waits, and forwards only to the
trusted host-supplied original authority boundary. It does not select a privileged
executor. New host bindings must preserve original request/reply validation,
actor/workspace/approval fences and operation-specific 8 KiB/32 KiB request limits.
This component does not enable a new host route or provider request.

Direct JSON input uses the existing 16 KiB stdio input ceiling. Discovery stays
within 256 KiB and 34 tools per mode; result JSON stays within the original 128 KiB
forwarder ceiling. Progressive context contains only explicitly selected enabled
tools and fixed host-provided public guide identifiers. The adapter neither loads
arbitrary resources nor approves data disclosure. Provider context admission is a
separate caller responsibility.

Per-invocation private tracking distinguishes rejection before dispatch from an
unconfirmed dispatched call. Late/stale, cancelled, failed and oversized replies
grant no retry; no cancellation race releases the original automation or model
owner. The broker awaits the original call's settlement and performs no automatic
retry. These component checks do not qualify provider calls, global admission,
background-task cleanup, installed host journeys or the whole assistant.
## Optional shared image tools

Only a trusted complete `enableImageActions` configuration in plan-review mode
extends the existing catalog; it adds no tools or budget. `aisb_model_workflow`
accepts `image-inputs`, `image-task` and `image-outputs`. Approved generation uses
`imagePrompt` on `aisb_run_approved_build_step`; Stop uses `cancelImageTaskId`
with the original step/revision. These inputs are mutually exclusive with older
query/build/test controls. Import needs a separate exact plan approval.

Plan preview re-inspects the exact saved checkpoint or original output review
through the forwarder before returning the preview. It cannot accept an agent's
assertion of readiness. The original broker/approval/task scope still owns every
permission and original IO lifetime. Private text retains its image limit while
the unchanged 16 KiB input, 128 KiB result, 256 KiB discovery and 34-tool ceilings
remain mandatory. Default schemas/modes remain unchanged. Desktop and Managed
network image routes require their original complete host connection and current authority;
this private family does not enable the ordinary MCP forwarder.
