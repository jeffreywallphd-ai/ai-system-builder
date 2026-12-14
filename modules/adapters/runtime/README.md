> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

# Runtime adapters

Delegated image preparation exposes a separate optional
`installedImageTaskPreparation` capability from the original ComfyUI adapter.
It captures `startWithoutInstalling` from the same supervisor and retains the
original prepared task, reference cleanup, reads, Stop and settlement. Missing
or replaced support refuses without ordinary startup fallback. The supervisor
requires the existing managed source/root/ref check, launches that checked root,
and checks physical health with current admission. It never calls installation
or repair on this entry. Existing ordinary startup keeps its configured setup.
Unknown original returns do not prove completion. Controlled feature fixtures
qualify this component only; host activation, an actual installed engine/model
and image workflow qualification remain separate.

Local conversation inference optionally registers the exact original invocation
before model lookup or native preparation. This private callback must return
literal true. Its frozen witness reads cached lifetime facts only: the foreground
invocation and original control frames must close, and the original task must
prove native completion or unused preparation. A terminal reply, cancellation or
runtime-stop notification is insufficient. Unknown preparation and malformed
registration stay pending. Configuration refuses legacy fallback; omitting it
preserves ordinary behavior. This component does not activate global admission
or qualify native execution, restart recovery or the parent roadmap task.

Standard CPU memory admission has user-directed trial estimates of3GiB for the
pinned Qwen2.5-0.5B Float32 weights and3.5GiB for pinned Qwen2.5-1.5B BF16 weights.
Exact safe-weight/config SHA256, loaded-weight size, explicit CPU/chat/Standard settings
and absence of adapters gate these estimates; mismatch keeps the conservative
guard. CUDA, auto device, other precisions/models and offload are unchanged.
These are free-physical-RAM estimates, not process quotas or model qualification.
See the [offline testing guide](../../../docs/operations/model-blocker-testing.md)
for remaining-only tests, failure logs and unresolved native/offload boundaries.

Runtime repair preserves explicit host authority: both ComfyUI and Git reject
missing/false `allowUpdate` before I/O, and `forceRepair` never grants permission.
Targeted and full fallbacks retain host flags and source. Automatic no-update
repair requires operator recovery; initial installation and unmanaged provenance
remain separately governed (see `docs/architecture/runtime-model.md`).

Python and ComfyUI supervisors retain an owned child until exit/close or terminal
process properties confirm termination. The shared bounded termination helper
registers listeners before signalling; errors, refused signals and deadlines
reject without granting cleanup authority. Starts/stops are single-flight and
identity/generation guards prevent stale health/preparation callbacks from
reviving an exited worker. An unconfirmed stop keeps host task inputs and
persistence owned for retry.

An externally attached Python worker has no owned process handle. Stop therefore
reports that external termination remains required, including for an idle
attachment; host shutdown can remain pending until that coordination occurs.
Health or capability failure cannot clear that classification or authorize a
replacement; a subsequently healthy external attachment can recover readiness.
Direct-child proof does not qualify descendant/launcher-tree termination or
physical CPU/GPU behavior. Keep those supported-platform checks pending.

Python startup failure remains failed after the asynchronous child close retires
its handle. Explicit confirmed stop and subsequent valid retry remain supported;
process absence alone does not erase the startup diagnostic.

Nonempty unmanaged Git install roots are never adopted from editable origin
configuration. Managed reuse requires matching target, normalized install root
and requested canonical repository URL. ComfyUI repair checks installed/missing
status and exact target/root before fallback or targeted Python/pip effects;
unknown or failed authority denies. Explicit update approval remains necessary.
Missing/empty roots can use the separate initial installation operation.
These marker consistency checks are not proof of current tree bytes, immutable
source provenance or native filesystem identity; those qualifications remain
pending. Recovery must not relabel or overwrite an unmanaged tree in place.

Only ENOENT establishes a missing filesystem entry. Permission, I/O, invalid
directory and indeterminate read failures return unavailable/failed authority
and cannot enter initial clone, directory creation or metadata-write effects.
Repair preflight also requires the canonical repository identity returned by
the installer; absent or substituted source identity denies before execution.

Image-generation request bounds are pure shared contracts used by the application
and ComfyUI runtime/mapper. Effective selected host defaults are checked before
supervisor startup, reference preparation or prompt submission. Existing limits
remain:10000-character positive/negative text,64..4096 dimensions,16777216 pixels,
1..200 steps,1..8 images, finite CFG(0,50] and denoise[0,1], at most3 face references.
Invalid batches are rejected rather than floored. Primitive/descriptor checks reject
coercion and accessors; engine hints are bounded JSON data, and seeds are safe
integers. Workspace authority, queue/history limits, deadlines and truthful
cancellation remain intact. These caps do not prove combined workload GPU capacity,
per-actor fairness or physical model qualification; those remain pending.
Admission consumes one detached descriptor-safe request snapshot before authority,
model, runtime-start or reference-preparation awaits. Nested reference collections,
reference identities and hint data cannot change through caller-owned aliases after
validation. Prompts retain their exact allowed content; display sanitization is not
used to construct runtime input.

Python dependency setup persists `python-dependency-outcomes-v1`: operation,
finite platform/backend/stage identities, explicit overall success, safe exit
codes and grouped attempt/failure counts. Repeated retries replace the last stage
outcome and increment counters instead of retaining transcripts. Commands,
arguments, paths, index URLs, Python environment values, output and exceptions
are omitted; raw subprocess data remains local to operational parsing and retry.
Diagnostics I/O is best effort and cannot replace setup success or failure.
Shared temporary storage ownership/ACLs, link-safe publication, retention and
supported-platform qualification remain pending. Minimal content is not a claim
that the default diagnostic file is privately stored or integrity protected.

## Conversation ownership in the app

The Python conversation adapter selects original prepared tasks when the port
and the existing host reconciler are configured. Reserve the lease before
preparation and register original refresh/cache/cancel callbacks before POST.
Acceptance, logical terminal result, timeout and cancelled intent cannot release
physical ownership. Recheck business permission in the adapter's own result
continuation. Physical metadata remains observable after business withdrawal.
Positive unused preparation or original permanent cache can retire observation;
an ambiguous fetch cannot. Explicit legacy support remains functional without
physical credit; required-proof composition refuses a legacy downgrade. Global
automation admission, other model families and restart qualification are pending.

## Original Context through the shared host router

The shared router now forwards the fixed ordinary and installed-only Context
preparation methods captured from its Python delegate. Desktop composition uses
this router directly; Managed composition preserves its methods through its
existing object spread. Neither mode substitutes ordinary readiness for the
installed-only method. Structural or confirmed healthy legacy absence retains
legacy compatibility; an entered modern preparation failure cannot downgrade.

Private original handles retain their exact identity across start/read/cancel,
pending continuations, native completion and unread terminal result custody.
Generic start/read/cancel/list never adopt or disclose an active private ID,
including cross-ID replies received after an await. Outstanding generic work
fences creation of a conflicting original association. A start reply naming a
different ID cannot clear the originally requested identity fence. Delegate
objects are captured once; replacing the caller's container cannot change the
original preparation receiver after a wait. Shared Context data
capture reuses its existing fixed bounds without widening generic metadata.
These component checks do not qualify global admission, native restart or full
host UI behavior. Unknown preparation/dispatch still retains ownership.

## Context preparation that proves no task was dispatched

A fixed Context producer can return a permanently closed original handle when
its own preparation proves that no model-start handle escaped or ran. Start
and read remain refused forever; the handle's unused result concerns only
that original unissued request. Registry/router layers carry that exact lower
positive proof, or their own known pre-lower-entry state, through later denial.
They wait for their preparation frames to finish before returning it. Healthy
older-worker absence remains a separate legacy selection; a denied request
cannot fall back. An entered unknown lower preparation without a returned
original unused proof still retains ownership. Null is not legacy absence.

This permits the application to remove only its fresh unissued Context input
and release that request's lease. It does not settle installer, dependency or
worker/process ownership. Current host readiness callbacks select dependency
and startup work by task type, without consuming the staged input path; those
independent owners remain authoritative. Physical cache, status, stop or a lost
model POST/ACK never substitutes for unused proof.

## Original structural validation through shared routing

The shared router forwards only its captured Python `prepareValidationTask`
method and receiver. It uses the fixed validation payload and neutral passive
Model codec; no client field selects a completion purpose or authority. Its shared
private identity map fences Context and validation from generic start/read/cancel
and list access. Unknown preparation or lost ACK retains the original association.
Each router handle keeps one bounded immutable original terminal DTO before a
post-await authority check can refuse publication. Every later read checks current
authority. The cache does not prove physical completion or authorize cleanup.
Context ordinary/installed-only routing is preserved. Native/application/host,
global admission, other families and restart qualification remain separate.

## Original ordinary-download registry and private result

The Python registry and shared/Desktop router offer the optional fixed
`prepareModelDownloadTask` capability. They reserve the original task before
readiness and policy waits. They forward the same captured client handle, retain
unknown starts and keep physical observation separate from result publication.
Source-transfer selectors cannot enter this ordinary family. Generic task-ID
reads, cancellation, lists and completion lookups cannot acquire its custody.

The original handle has a separate `readCompleted` method for host-private local
Model metadata. It validates the original native provider, Model and exact pin
before calling the captured cache-root resolver. It checks the returned identity
and absolute path, freezes the result and rechecks current business admission
before publication. The private path stays out of status records and generic
history. Pending result reads and unread successful results retain their original
association even after physical completion. A denied final publication retains
the same captured result for a later authorized read, without repeating the
download or adopting a generic result. Concurrent result reads share one flight.

This enables an internal component, not ordinary app/host activation or shared
global admission. Actual host/native transfers, other families, restart and parent
qualification remain pending. Focused tests use inert providers and transports.

## Original ordinary-training routing

The shared and Desktop runtime routers can carry the fixed private normal
training handle from the Python registry. Capture the original delegate and
method, bound the passive request and reserve its association before awaiting
preparation. Wrong task families and private selectors refuse before delegation.
A pending or uncertain start/read/cancel/settlement cannot release that owner.
Generic ID operations cannot adopt it, including after history changes.

Physical completion and permission-guarded terminal result delivery remain
separate. Original cached results survive a denied publication without another
model issue. This adds an internal route only; worker capability, ordinary
application/host activation, global admission, restart and parent qualification
remain pending. No storage, review, Save or approved-local authority is granted.

## Original per-call conversation capability

The conversation adapter exposes a private non-enumerated prepareOriginalConversationInvocation capability. Preparation copies fixed passive protected context, keeps the existing16,000-character user/instruction and48,000-character aggregate history profile through the application validator, and performs no lookup/runtime I/O. Permission callbacks keep original receivers and current method identity; active/unknown Boolean responses cannot grant permission. The one-use capability enters the same original native operation, preserves external registration, requires prepared native custody and never falls back generically. Its cache reads closed original foreground/control/reconcile and native/unused facts only, including the private outer frame. Captured request references are dropped on invocation. Default public behavior remains. Normal/lazy Desktop/Managed/published admission, complete family, Root/global, native/restart and parent qualification remain separate.


## Original image runtime completion

The optional private `prepareImageTask` port captures one detached bounded image
request and original admission before any startup or submission. Its one-use
handle reserves identity and retains original startup, controls and reference
cleanup. Only the original ComfyUI terminal/confirmed-stop path and successful
owned cleanup can update its cached completion; public rows and cancel replies
cannot replace that fact. Lost submission replies and failed cleanup stay owned.
Permission withdrawal denies business controls while internal observation may
still finish cleanup. Changed original source methods remain uncertain.

This component adds no install, file, network, deletion or approval authority.
Legacy unconfigured operations keep their behavior. Normal application/router and
Desktop/Managed shared admission, Root selection, restart recovery, actual
installed-image/native execution and parent qualification remain separate.
The checks use inert protocol calls, not a downloaded image model. Observation
assumes trusted same-process adapters; it is not a malicious-code isolation boundary.


The separate component review found that a mutable prepared reference could
replace its original cleanup callback. Original mode now keeps a private frozen
reference with the captured cleanup receiver and method, checks the original
name/method descriptors before and after cleanup, and deduplicates repeated raw
references. Accessors, changed bindings and malformed cleanup returns stay
uncertain; a genuine original cleanup failure may still use the existing retry.
Only ordinary native Promise completion is observed, without caller-owned
then/constructor hooks. Legacy reference behavior stays unchanged. The rejected
receipt, independent probe and failed evidence remain historical.


## Fixed original Dataset client

The optional owned HTTP client has a fixed Dataset session over the shared
original task transport. It snapshots the existing staged Dataset request before
permission, health, credential or transport waits. Data stays passive: accessors,
proxies, cycles and serialization hooks refuse. The Dataset-only budget is 256 KiB
of JSON wire data, 32 KiB of UTF-8 per string, 4,096 nodes, depth 12 and 1,024 array
items. JSON syntax and escaping count. Generic Model and Context limits do not
change. Existing provided/generated and image-caption recipes remain data.

The session binds the original process, worker incarnation, workspace, nonce and
one Start. The current admission check repeats after token resolution immediately
before dispatch. A healthy missing capability has a distinct error and issues no
job. Unknown replies never retry or select a generic task. Private read, Stop and
completion preserve exact bindings. Native completion and terminal result delivery
remain separate; a pending original read keeps its frame and an unread result
keeps its worker row. A terminal result or Stop reply supplies no physical proof.

This software component advertises no worker capability or normal host selection.
Source/loading, Foundation/runtime/registry/application/normal-host integration,
staging cleanup, global selection, restart, actual native and parent qualification
remain separate. It adds no file, provider, approval or publication authority and
uses no model trial. Default and other fixed client families remain compatible.
Rollback removes the optional Dataset client capture only.


## Original Dataset runtime preparation

The optional fixed `prepareDatasetTask` port carries an original Dataset handle
through Foundation, ordinary readiness, the Python registry and shared/Desktop
routing. It captures the staged Dataset DTO before waits, using Dataset-only
bounds. Provided/generated text and image-caption recipes, long prompts and
supported output formats keep their data. Workspace disagreement and active
payloads refuse before readiness or dispatch.

The original tracker reserves identity before asynchronous preparation. Its
private controls retain uncertain starts, pending calls and unread results.
Generic task IDs cannot acquire that handle. Current permission guards result
delivery; physical observation does not renew permission. Cached terminal data
can be delivered after a later authorized read without another model issue.
Only explicit healthy capability absence selects legacy behavior; an unknown
reply remains owned. Worker Stop and terminal rows supply no completion proof.

Existing default clients and approved-local provided-row Dataset admissions stay
distinct and compatible. This component advertises no worker capability or normal
application/Root activation. Source/loading profiles, staged cleanup, host/global
selection, restart, actual native and parent qualification remain pending.
It grants no file, artifact, approval, review/Save or publication rights. Tests use
inert process/HTTP/producer fixtures. Rollback removes optional preparation only.

The trusted System deployment reference adapter exposes a private original-call
capability for its six existing awaited metadata operations. Its reference session
DTO can say `running` without executing a model in that method. Completion follows
the exact original awaited callbacks, not the DTO. Captured options/arguments and
original receiver/method fences prevent replacement from borrowing that proof.
Unknown callback/protocol failure stays unconfirmed. Other adapters must supply
their actual native and cleanup lifetime; this source-specific proof is not generic
native-runtime qualification.
