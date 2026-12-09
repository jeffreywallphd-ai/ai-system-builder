# Context Management Application Use Cases

The existing Browser owns `startAdmittedContextQuery` and
`readAdmittedContextQueryTask` through `ApprovedContextQueryOwner`. These are
private composition capabilities, not ordinary Browser commands. Admission
requires exact copied actor/artifact/question/model/source proof and current
trusted policy. The owner reserves bounded pending/history state before model
or bytes, uses the original existing-model resolver and an admitted-only exact
primary-local/checksummed byte reader, then calls only `queryAdmitted`.
Runtime ACK plus durable exact accept permits an early task reply. Revocation
withholds replies without erasing genuine accepted ownership. Stored/status
matches contain only original source ordinals and bounded numeric citations.
Cleanup observation is separate from business outcome; both settled promise and
proven custody retirement are required to free pending capacity. Unknown work
is never discovered, adopted or retried through ordinary query. Existing Browser
query/detail/rebuild/delete behavior is unchanged. Public approved query wiring,
physical/host/resource and parent qualification remain separate work.

`PreviewHeadlessContextQueryUseCase` copies strict input and hashes the exact
transient question before its asynchronous application metadata frame. That frame
and its dependency receive no question text. Current actor/client/workspace and
post-await liveness fences surround recorded saved/source/model reads and final
publication. It returns only a correlated hash, original model metadata and fixed
limits/readiness. It stores nothing and starts no runtime, file read or task.

`ReadHeadlessContextPresentationUseCase` returns fixed bounded interactive
metadata for exact saved Context references and accepted tasks. It copies the
selector/actor, fences metadata reads with current permission and verifies every
saved-reference field. Task dependencies must prove accepted same-host/actor
ownership before observing an already-loaded owner. The reader cannot construct
a lazy Context feature or grant a new business task/save. Accepted-task observation
retains its owner's output validation and existing owned-worker recovery under
the original lifecycle. Fixed display output contains no source bytes. Existing
window consent owns display and revocation; query summaries use the separate selector and model-read fence below.

`ReadHeadlessContextRebuildUseCase` is a passive recorded-input projection. Current
actor/client/workspace/resource authority surrounds the indexed metadata lookup
and its strict result. An old approval supplies lineage only, never permission.
It cannot load the generation owner, read bytes or start a rebuild/model/runtime.

The public hosts separately compile a version-9 approved rebuild through the
same `startAdmittedContext` owner. Its `rebuildOf` parent and exact original
source/settings/model are checked before runtime resolution and at final issue
after staging. It creates a new review-required task/result, with exact accepted
replay and separate save authority. Ordinary generation remains unchanged; this
connection supplies no query, display or physical retrieval qualification.

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

This area owns the workspace-scoped lifecycle for generating RAG databases and
portable Markdown context packs from cataloged artifacts or bounded manual
context.

`ContextGenerationUseCase` is the authority boundary between transport hosts,
artifact storage, and the runtime task registry. It:

- requires `artifact:read` for start/read and `artifact:write` for
  save/discard/cancel;
- resolves every artifact through the authenticated workspace before staging
  exact bytes in a private temporary directory;
- validates shared source capabilities, request limits, source digests, task
  ownership, contained result paths, and result digests;
- exposes successful runtime output only as a review-required candidate;
- writes durable bytes, an artifact catalog record, and a local binding only
  after explicit save; and
- compensates partial save failures and removes staged output on discard,
cancellation, or terminal validation failure.

`ContextBrowserUseCases` owns the saved lifecycle: workspace catalog listing,
exact-byte and digest verification, safe runtime inspection, source freshness,
bounded RAG test queries, source-only rebuild, and registered-artifact deletion.
Each RAG database remains one cataloged artifact blob with media type
`application/vnd.ai-system-builder.rag-database+lancedb+zip`; its embedded
database directory is internal package structure, never a storage root or
global singleton. The pre-release SQLite RAG format is rejected and is not
migrated. Unrelated application and system-runtime SQLite persistence is outside
this feature boundary.

Status transport failures retain active task identity, staging and power for
retry. Host-owned reconciliation validates successful output into review state
without a page read; it never saves that candidate automatically. Terminal
cleanup retains its owned directory until removal succeeds.
`ContextManagementCommandUseCase` is the single typed facade used by desktop
IPC and server API clients, including bounded generation/retrieval task lists.

Renderer selection and navigation state are not authorization. Public results
and diagnostics contain only bounded metadata, counts, lineage, and safe reason
codes. Source text, prompts, embedding vectors, model output, credentials, and
runtime paths remain outside public application state.

The passive `ReadHeadlessContextSavedUseCase` accepts an exact opaque Context ID
under current registered-client and workspace read authority. It copies the
actor/request before awaits, rechecks authorization after the metadata port and
returns only bounded saved metadata. It cannot resolve a task owner, read bytes
or initialize a runtime. `byteAvailability: not-checked` preserves that limit.

See `docs/architecture/context-management.md`, ADR-0041, and
`docs/security/context-management-threat-model.md`.

## Approved existing embedding models

The internal RAG path binds a selected saved-model witness to existing local
files through `ResolveApprovedContextEmbeddingModelUseCase`. It reads only
recorded metadata, checks the exact selected facts before and after filesystem
inspection, and rechecks current actor authority. Model discovery, installation
and network model downloads are outside this operation. Unsupported formats or
layouts stay unavailable; a missing resolver denies before source staging.

Only this admitted path can add `localModelReference` to the runtime request.
Public generation rejects that field. The runtime uses the checked local
reference with safe weights and disabled remote code, then omits the reference
from portable manifests. Admitted result review binds the logical model and
source-check settings. It preserves declared licenses in inspection and follows
the selected RAG attribution setting in the manifest. These controls do not
expose a public RAG plan or qualify physical model execution and retrieval.

## Acknowledged save compensation

Saving first requires an unused catalog identity. A refused or mismatched storage
acknowledgement does not grant deletion authority. An exact successful write owns
its new key for compensation, including any record already appended by the
filesystem adapter. A later Context catalog failure removes that record before
removing the acknowledged bytes, so ordinary retry does not leave a dead entry.

If catalog or object cleanup is unavailable, retain the exact current-owner key
and reviewed output. Save, Discard and Cancel retry that cleanup before any new
write or terminal release. They report an unavailable result until it succeeds.
This recovery record is transient application state. It does not adopt old files,
recover after process restart, establish native atomic ownership or qualify
unknown retained offload data. Existing binding/storage and native qualification
limits remain separate.

Composed both-client UI tests cover late catalog refusal, storage refusal, catalog
identity denial, exact-byte correction and cleanup outage/retry in new local
fixtures. Worker and inspection results are synthetic; actual model/runtime,
physical host and final combined qualification remain pending.

Save returns only fixed application-owned public messages. Arbitrary filesystem
and port exceptions use a generic failure. Refused storage, catalog and binding
results use fixed step messages without port text or details. Existing public
catalog/binding messages remain compatible. Cleanup still runs before failure;
a retry retains the same private review until its save succeeds.

## Preparation error boundary

Generation-start exceptions and source-staging exceptions use fixed public
messages. Refused binding and source-byte results retain their contract error
codes but use application-owned corrective text. Port messages, paths and
details are not reflected through these branches. Input validation, workspace
checks, staging limits, cancellation and existing cleanup ownership are unchanged.

Both-client composed regressions inject finite failures before worker acceptance,
check the registered response and UI, preserve input/source bytes and retry.
These cases do not prove real worker exit, native cleanup or terminal-runtime
error sanitization. Those qualifications remain separate.

## Internal approved start admission

`startAdmittedContext` consumes a trusted host capability, never a transported
command. It copies a canonical private command and exact source bindings,
requires an owning reconciler and current approved plan/actor/client/source/model
scope before byte reads, and checks a synchronous live fence at the handoff to
atomic one-use issuance. Only acknowledged issuance permits one runtime call
with the reserved task ID. Later withdrawal affects replies and remaining steps,
not the already admitted task. Source-derived no-model packs and explicit
CPU/CUDA RAG settings have the finite Headless profile limits.

Staging validates the selected storage key, actual byte count/hash and resolved
media/format. Descriptor media and size are optional; defined conflicts deny.
Catalog or approved canonical media supplies omitted MIME. A bounded private
byte snapshot prevents adapter buffer changes across awaited catalog checks.
This path cannot save or publish output; ordinary review-before-save stays.

A denied attempt cleans its newly created staging. Uncertain issue/start or a
mismatched start ID/state retains that exact new directory and lease without
task discovery, guessed cancellation or a second dispatch. Four uncertain starts
bound this local retention. Only a successful owning Python stop can retire an
unknown start. An ordinary confirmed start also keeps its staging if later power
bookkeeping fails; attach its lease before that bookkeeping.

While power registration is pending, observation/cancellation cannot report
terminal cleanup. Runtime-stop cleanup waits for that registration to settle,
then releases its actual blocker. This avoids creating a late power blocker
after a fast task or host stop has already attempted release.

Status ID/type/scope and cancellation ID/acknowledgement must match before
terminal cleanup. An unknown or mismatched status is unavailable, not a queued
or terminal proof. Invalid replies leave staging and power ownership intact.
Tests use fresh owned storage and simulated runtime/stop evidence. These internal
checks alone provide no physical model/runtime qualification; public approved
generation and save composition are described separately above.

The internal approved entry now requires `startTaskWithoutInstalling` before
source access. It never calls ordinary runtime start. Only the closed unavailable
result proves no business dispatch and permits fresh staging cleanup. The issued
ID remains consumed. Lost or contradictory responses retain the exact owned
lease. This additive path does not alter ordinary Context preparation. Public
approved generation separately composes it through exact plan admission.

The separate internal `saveAdmittedContextResult` entry uses the exact accepted
task and current review fingerprint. It requires both optional result-byte and
owned-output ports and a trusted save-specific admission. It serializes review
actions, acknowledges issue before file effects, validates exact publication
size/hash/identity and delegates activation to one atomic metadata commit.
Unknown issue, byte or commit replies retain the attempt and prevent another
admitted or ordinary save/discard/cancel. Proven pre-issue denial creates no byte
effect. A confirmed save is recorded before staging cleanup or outward reply;
later failures cannot delete it or permit another write. Tests inject cleanup
refusal and lost acknowledgements in synthetic owned fixtures.

Private save compilation is metadata only. It exposes no raw output content or
path. The shared host composition requires an exact save authorizer in the same
root-owned transaction and performs one exact read-only reconciliation of a
possibly committed reply. The separate public version-8 save action uses that
owner; these internal checks grant no native restart recovery or physical
RAG/retrieval qualification.

`startAdmittedContext` can also return a private proven `not-started` outcome.
The owner sets it only after a fresh pre-dispatch denial or a closed installed-only
no-task-POST result, with no retained uncertain attempt. Duplicate/possibly started
tasks, unknown issuance and arbitrary runtime fields never supply that proof.
Ordinary generation responses are unchanged. The headless owner records the
terminal non-start separately from current permission to disclose it.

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

## Original generation completion and review custody

When the fixed original registry capability is available, generation captures it
before awaits and requires an owned reconciler lease. Ordinary and admitted
installed-only entry points remain separate. Stable original task IDs cannot
replace an existing generation scope. Modern errors never downgrade; confirmed
healthy legacy absence repeats allowed/current in the actual consumer
continuation before fallback. The earlier stop-based retirement description
applies only to legacy paths with no original physical witness.

The original one-use start retains execution admission through its final dispatch
fence. Only an exact accepted ACK changes result observation to current matching
workspace/actor read permission. Each business read supplies its own transient
request context; consumed or expired start-plan permission cannot authorize
another model call. Original cancellation and physical metadata observation
remain separate from permission to receive a result.

Valid output may enter review or be explicitly saved while native work remains
unconfirmed. Its original model, pending start/read/action/power frames and
requested fresh-stage cleanup keep their lease. Terminal, cancelled or stopped
status and power callbacks do not establish physical completion. Known unused
proof permits only original non-dispatch cleanup. Unknown preparation/ACK keeps
its exact new directory without task discovery. Native completion may release
the model while retaining separate review-output custody. A qualified stop
callback requires the original permanent cache and drained frames before
retiring non-review staging; a stop assertion alone cannot do so.

Generation and artifact-operation consumers select the capability when supplied.
Power callback rejection or a fresh staging-removal failure retains the exact
unfinished owner for bounded reconciliation. It does not invalidate verified
review output or compensate an acknowledged Save. A retry can finish only the
remaining retirement work; success is not inferred from catching the failure.
Default host routing/global admission, other model families and original native
loading/parser/shutdown/restart qualification remain separate pending work.

## Original normal Context invocation

`prepareOriginalStartInvocation` is an inert private normal-start capability. It copies the ordinary fixed-schema command and request before waits, preserving valid 200,000-character manual entries and one-million-character aggregate RAG input. It attaches to the original attempt before preparation, is one-use, and refuses missing original prepared runtime custody without legacy fallback. Only the original cached start/control/native/required-cleanup facts allow settlement; status, a queued reply and Save are not completion proof. Separate review and Save behavior remain unchanged. Normal Desktop/Managed shared admission and Root/global/native-host/restart/parent qualification remain pending.

## Original normal Context browser invocations

`OriginalContextBrowserInvocations` prepares inert one-use source-inspection, archive-detail and ordinary-query calls. It copies and normalizes command/request data before waits, including the existing 4,000-character query profile. A request-scoped normal browser runs the same actual application policy over captured ports, with one fixed private runtime facade; no existing approved-query state is copied or replaced. Unknown dependency getters are never spread into the request object. Retain the exact original native capability and cached synchronous Boolean after application return; only closed foreground/native/control/input-cleanup or known original non-entry permits completion. Unknown factories, malformed/native-Promise/cache results and changed methods remain unconfirmed. Cached observation performs no policy/storage/execution I/O and grants no permission. Defaults and approved-query behavior stay separate. Normal Desktop/Managed operation binding and complete-family/Root/native/restart/parent qualification remain pending.

## Shared rebuild command translation

Raw and admitted normal rebuild use the same application-owned command compiler. It preserves source/readiness refusal, manifest mapping and generation settings; no host duplicates that policy. The admitted normal path separately waits for original inspection retirement before the original generation start. The raw browser retains its own installed-only query state.

Configured normal rebuild requires the actual generation admission selected at composition, with the same host and durable admission service still selected. Missing, replaced, late-added or mismatched generation binding refuses before inspection. An option reader alone cannot upgrade a raw generation owner. After inspection retires, original generation still performs its own current-authority checks and fresh shared acquisition; there is no raw fallback. Independently selected queries and inspections remain available.
