# Headless System Builder threat model

## Selected workspace status

The request selects one workspace on the current host. Require an active
workspace in the current organization and current workspace read permission.
Desktop also checks the paired grant. The Managed connector checks its
configured workspace, and the host checks the current principal. Deny missing,
inactive, foreign, stale, and revoked targets without disclosing workspace
details. Check the exact host and workspace again when decoding a success reply.
Release only those two IDs and active status. Discovery keeps its existing
scope and confirms no edit or execution permission.

### Workspace action preparation

Bind the request to the current host and selected workspace. Get the
organization and actor from the authenticated owner. Apply workspace read and
write policy to the proposed action. Screen active JavaScript wrappers at the
application entry. Recheck exact authority after awaits.
Deny inactive or foreign targets and missing authority. Use the current
System Foundation reference from the original workspace owner. Keep the
proposal separate from approved execution, membership, credentials, and
selection changes.

The private workspace store checks the approved step and prepares the exact
action again using the transaction's workspace records. A failed Foundation
write or withdrawn authority rolls back the whole action. A receipt proves an
owned committed result. It keeps the existing shared count limit and expiry.
Its binding prevents a different action from using the same idempotency key.

Use the original preparation to reproduce the stored draft before execution.
Allow only its explicit Foundation reference or selection. Verify that a
create result identifies the new workspace and that a selection result
matches the approved existing workspace. Do not accept a path, private
result field, or alternate target in that reference.

Only the configured Workspace review owner can propose and approve this
single-action plan. It must reproduce the action with current records inside
the original approval transaction. Match the stored preview fingerprint to
the exact action and recheck the permitted approval revision. Reject a
changed action, retired target, or withdrawn grant. A user can still deny or
revoke a saved request with the original review authority. Generic System
execution cannot prepare or apply it.

On Desktop, the approval popup checks the published preview fingerprint. The
step owner checks the original actor, registration and approval before saving
the Workspace result and receipt. It rechecks authority at publication. An
unavailable session, changed grant, stale approval, or withdrawn role cannot
release a result. The Workspace metadata has a separate approval classification.
If authority ends after a write may have committed, withhold the workspace
reference and report an unconfirmed outcome. A later current request can check
only the original receipt under the same approval.

The shared tool schemas do not expand the client's registration. Desktop only
includes Workspace capability metadata for an explicit read in the current
paired scope after checking Workspace permissions. A preview, version or tool
definition grants no action. Current policy and approval are required to save
the Workspace change or recover and release the original result.
Require an explicit Workspace execution marker and the stored Workspace action.
The ordinary step or image owner cannot run a Workspace effect. The marker
identifies the requested action family and grants no authority.

The private Managed owner requires the original organization context, current
Workspace read/write policy, and a live registered review request. Proposal,
browser or chat decision, effect, and receipt checks use the existing tenant
partition. The owner refuses selection of a different workspace, including one
in the same organization. The browser Workspace chooser owns scope changes.
Managed checks current approval and policy under the stable-read publisher
before a synchronous response. Lost delivery authority withholds the workspace
reference. If a write may have committed, the response remains unconfirmed and
an exact authorized retry can recover the original receipt.

For the Managed in-app assistant, bind Workspace capability reads and effect
requests to the original app caller. The authenticated browser document keeps
its existing origin, proof, workspace and decision-channel checks. Require the
stable-read publisher for Workspace approval views and effects. A preview for a
different workspace points the user to the existing Workspace chooser. Retire
the earlier scope when the browser document changes and require a new approval
before another workspace can receive an effect.

Release preparation on either in-app host uses the connected app workspace.
The private broker refuses a valid request for a different workspace before it
marks release owner entry. The original invocation guard can settle this
refusal only when no participant owns work. Requests that reached an owner still
require the owner to confirm settlement. Keep the existing denial response and
check current read and approval authority for requests in the active workspace.

An independent Managed connector requires explicit opt-in at both the server
and the tool catalog. The server requires its separate verified plan client and
current organization role. The connector keeps the configured HTTPS origin,
organization and workspace. The existing review route approves only the exact
workspace and fingerprint through the authenticated browser document. The
marked execution path uses only the original Workspace owner and the ordinary
request deadline. If the reply cannot be published after a possible save, return
an unconfirmed result without a workspace reference. Exact retry remains gated
by current policy and receipt proof.

Settings readiness binds one original current host and workspace. Check
Workspace, Settings and Runtime read authority before and after reading. Request
only the registered Python device, precision and image processor preferences.
Project their allowed enum values and the retained Python lifecycle state.
Reject other source values, foreign workspace results, stale grants and
permission loss. The owner reads the existing state without starting a runtime
or opening provider credentials. The decoder drops raw errors and refuses
additional result fields.
On Managed, only the private assistant's plan reader receives the Settings
owner. It rechecks the tenant, principal, exact active workspace, and original
read policy after Settings access and at delivery.
The built-in tool accepts only a fixed Settings intent. Bind the host and
workspace from the original live chat. Check the explicit read grant after
waiting for the owner. Release only the four finite Settings facts and deny
scope changes, missing grants and ended delivery.

Task status and controls use the original task's authority. A task check or
Stop reply must not republish another task's cached progress, result facts or
control availability. A failed read and a chat reply without a task read show
only the existing card reference and explicit Stop uncertainty. The task owner
retains its original settlement and retry safeguards.

Setup guidance can name the original human controls. The built-in assistant
Settings button needs a human click and the existing app navigation check. It
focuses only the Settings section that the app already makes available. Sign-in,
membership, runtime administration and credential changes keep their original
authority and require the appropriate user or administrator.
After a delayed Settings load, recheck the original client, workspace and
takeover state before moving focus. Preserve consent and modal focus and
consume a refused focus request.

## Authenticated Desktop image connection

Security-relevant: a paired external assistant can request approved image work.
Protect against stale/mixed credentials, cross-workspace or cross-client task
selection, arbitrary file selection, private text disclosure, implicit import,
ordinary-executor fallback and request-disconnect-as-native-completion errors.

Use original Root sources, broker/entry, scoped approvals, current role checks,
safe checkpoint/output readers, durable lane and native retention. Keep image
metadata separate from generic read permissions. Source consent and Model read
are required for checkpoint disclosure; import retains its own Artifact scopes
without borrowing unrelated Model read. Only a known ordinary saved step may
delegate. All failed/unknown image selections stay closed. Capture nested Node
data and original callbacks before reflection/awaits. Preserve transient text,
encoded-byte limits, target correlation and current post-wait publication.

Bound authority IO with the same original eight-request transport ceiling before
any refresh callback. Hold unknown work through shutdown. Read-only checkpoint
inspection uses local metadata and the existing inspector, not runtime setup;
file identity, safe header, digest and confirmed close remain required. Route
metadata, saved UUIDs and Stop acknowledgements prove no worker settlement.
Only the original observer can release accepted work. No new provider, engine,
credential, storage/security policy, external relay or cleanup authority is added.
Controlled tests leave actual installed/native/host and final evidence pending.

## Private in-app image-source forwarding

Security-relevant: add one optional private image source to the existing in-app
forwarder. Capture its own passive host/callback without effects. Refuse proxy,
inherited, active, incomplete or changed configuration. Read captured original
callbacks, not a late getter. Require the complete image-plan configuration;
absent sources preserve existing non-image traffic and public image denial.

The original current grant and per-request caller snapshot bind person, client,
organization, workspace and host. Recheck after permission and source waits and
after the last currentness callback. JSON supplies no actor, callback, permission
or model lease. The original image family owns task/IO/native admission; this
adapter adds no executor or route to another runtime.

Observe only original native-Promise returns. Never assimilate a foreign thenable
or own `then` hook. Only an explicit known `undefined` decline permits ordinary
non-image plan execution, and never when a transient image prompt is present.
Refusals, faults, source replacement and unknown outcomes cannot trigger that
fallback. After an awaited decline, a final synchronous source/caller fence precedes
ordinary business entry; queued withdrawal cannot select that fallback. The
ordinary owner's own fresh authorization and publication checks remain required.
Copy passive results and validate the exact operation, task and scope with the
existing closed contracts. Private paths, prompts and debug fields cannot be
published through this adapter. A reply or Stop result proves no native exit.

Controlled original Core/SQLite fixtures cover shared admission, generation,
progress, output review, separate import approval and Stop, plus ordinary app
compatibility. They grant no public Root/transport activation, installed-engine
or real model, native custody, host workflow or parent qualification.

## Private Root image-tool context and foreground delivery

The registered original Root can create a passive private forward/current entry.
Reject missing, inherited, active, proxy or changed callbacks and synchronous
reentry. The same original broker and invocation scope select Root context;
no request can supply a function, source, role or approval. Context routing creates
no second executor or model lane. It cannot request approval or enable the
credentialless external controller. Catalog image support is a separate trusted
opt-in; immutable catalogs that omit it keep their original closed behavior and
fast identity checks. Mutable replacement still refuses execution.

Keep original returned Promises and their actual observations. The entry owns no
native closure or publication permission; original callers must retain real IO,
authorize the current actor and exact operation, decode the result and recheck
before disclosure. The fixed ordinary image-tool acknowledgment consumer validates
only a bounded passive tool envelope. Actual image-result validation remains with
the original producer and Root caller. Reuse existing foreground delivery without
loosening retirement: the acknowledgment and pending native lease are independent.
Progress and Stop use the exact retained original invocation and fresh context,
with no new capacity reservation or adoption from a saved task ID. Unknown outcomes
stay held and cannot authorize cleanup or a fresh model call.

The private context keeps an entry fact for each run and sets it immediately
before invoking the original Root callback, including callbacks that throw or
return unsupported data. A refusal before that point can select only the
existing empty-frame fence; it cannot clear another participant or a fault.
Overlapping async runs retain separate facts. No reply, error or task status
establishes this no-entry fact or native completion.

Controlled original Core/SQLite tests cover generation, same-task controls,
review and separately approved artifact/image import. They do not qualify public
Root/transport activation, actual installed engine/model, process custody or final
roadmap acceptance. Roll back by omitting the private entry and image catalog
configuration; keep saved records, ordinary controls and unknown ownership.

## Original host image-plan decisions

Private Desktop and Managed proposal/read/decision composition accepts only
complete passive source capabilities for its exact image family. Capture original
callbacks, preserve their receiver and transaction, and observe only supported
original Promises. Missing, active, substituted, rejected or unsupported replies
cannot grant approval. Recheck source configuration after waits and retain
unknown failures without native cleanup or retry claims. Repeat a pure source
identity check after callback-containing currentness checks. Read the clock before
the final current/source fence; a late clock or authority callback cannot replace
the source or withdraw a document and still publish or acknowledge the result.

Authorize the current actor, organization, workspace, client and host plus exact
fingerprint, revision and deadline through the original metadata owner. Desktop
also requires the original read grant. Managed proposals require original host
currentness; browser approval publication rechecks policy and document/context
under the original stable-read owner. Generation requires ModelRead; import
requires ArtifactRead/Write. Mixed Context plans retain their original scopes.
Keep eligibility refusal separate from authorized denial/cancel/revoke.

Validators compare current source metadata only. Actual file observations belong
outside the transaction and are not established by a callback's Boolean reply.
Generation and import stay separate plans. Generic System dispatch still refuses
images; optional configuration grants no public Root/tool, model, installer,
provider, resource, cleanup or storage authority. Core/SQLite composition checks
use declared controlled sources and policy denial, not actual file/engine/native,
PostgreSQL/browser or final qualification. Roll back by omitting the optional
private source configuration; preserve records and default denial.

## Private image-plan permission facts

The original saved-plan permission reader can project image requirements only
when trusted composition supplies a complete stored-source configuration for
that exact family. Generation and import opt-ins are separate. Capture passive
own fields and an original validator, then recheck identity after the original
metadata read. Inherited, accessor, proxy, missing and changed configurations
remain denied. Do not execute a validator or inspect image/checkpoint files in
this projection.

Generation requires ModelRead. Import requires ArtifactRead and ArtifactWrite;
generation cannot substitute for import approval. Supported ordinary steps keep
their requirements. The parser still refuses a combined generation/import plan
so that import retains its separate decision. These finite facts are not grants
or runtime/source proof.
The original host must authorize the current actor and exact target before use,
and the original approval transaction must still validate current sources.
Existing public callers supply no image configuration and remain disabled.
Actual Desktop/Managed tool wiring, engine/model/native and final qualification
remain pending. This adds no download, retry, cleanup or storage authority.

## Normal Desktop activation

The trusted main process selects the shared assembly over the original platform
store and local identity. The app Root remains the only source of protected
provider keys, stored workspace permission and approved actions. Reject missing
or inconsistent stores and competing admission selections before constructing
the host. Keep the otherwise unused external controller credentialless and
denied. No environment switch, fixture transport, model text or renderer value
can enable it. Construction issues no provider, model or tool request. Preserve
the existing one-at-a-time lane, durable unknown occupancy, document lifetime
and original physical shutdown proof. Test missing-key/permission and stale
document refusal, blur continuity, original shared contention and cleanup.
Installed-host, real-provider and final roadmap evidence remain separate.

Keep public verified-grant reads independent of a private app frame. Private
app reads must register actual original IO before authorization or source access;
missing/changed registration still refuses. Only the private Root forwarder sets
the async-local app-entry marker. It selects original-capture plan composition,
not permission or a new executor. Public plans use ordinary entry over the same
native services and shared admission. Share the exact original training registry
to preserve its existing aggregate 256-task bound. Refuse copied, forged, proxy,
inherited or explicitly missing registry selections without a replacement book.
Reviewing/saving cannot adopt a task from another original client. Trusted
saved-plan callbacks select an existing current source and still apply original
stored policy. Tests must cover public positive/withdrawn reads interleaved with
a framed app tool call, key non-disclosure and original read-lifetime denial.

Repeated structural copying can amplify document-currentness work until a turn
expires. Skip only field-identity checks proven by frozen own data properties
with exact captured values. This is not an origin, full-shape, deep-immutability
or authority proof. Keep every live source, permission, credential and callback
check fresh across waits. Mutable/incomplete sources retain existing checks.
Test active/proxy/inherited input denial, live callback changes, actual original
Root protocol completion and shared training capacity. No deadline is relaxed.

Private queued/direct download invocation preparation starts no transfer, wait
timer or policy callback. Detach bounded request, separate trusted authority and
pure wait data, then pin original runner/configuration identities. Attach only
the original start-attempt cache before its startup metadata/policy callbacks.
That fixed runner can prove refusal before owner/native creation; missing public
task rows or statuses cannot. Unknown entered preparation remains retained.
First positive completion requires closed original frames, original native/unused
facts and closed direct-result pins. Refuse private legacy fallback inside the
original owner so unused pins close without a replacement executor. Sanitize
private startup callback errors. Default behavior and actor/result policy remain;
Root/global/all-producer/native/restart and parent qualification remain pending.

Normal Desktop validation can opt into the same original queued-start admission
engine as training. Its fixed private configuration binds host, client, actor
and workspace; renderer data cannot grant that authority. Check configuration
inside original native admission before and after policy/preparation waits and
recheck business access before queued disclosure. Typed passive acknowledgement
contains only request/model identity and unknown status, never report content.
Retain original capacity through delivery and until actual original settlement;
observe and retire only that original lease. Unknown acquire/call/retire replies
cannot be replayed, reset or adopted from status. Default behavior remains;
production Root/global/all-producer/native/restart and parent qualification remain
pending. Controlled Core/SQLite/Desktop tests use inert model/runtime fixtures.

Normal validation's private prepared invocation protects original model capacity
across admission waits. Preparation is passive and starts no Model lookup,
reconciler, policy callback or native work. Pin the detached request and original
runner/configuration identities. The same runner attaches only its actual
original owner cache before admission awaits. First completion requires the
outer invocation closed and its exact original physical fact. Missing, duplicate,
malformed or replaced sources and unknown entered execution stay pending.
Private invocation cannot enter generic legacy validation. Physical history
grants no result access or other business authority. Defaults remain unchanged;
normal-host/Root/global/native/restart and parent qualification remain separate.

Context-operation lifetime retention protects model capacity and temporary input
custody. A result can precede native termination and owned file cleanup. Register
the exact original operation before staging; require a fixed synchronous callback
and literal true. Its pure cache witness cannot poll or perform I/O. Original
control/reconcile frames and required input cleanup must finish before the first
positive fact. Unknown native preparation, staging creation or cleanup cannot
become unused work; malformed Boolean facts remain uncertain. Configured paths
deny generic fallback, and Stop/status do not replace original native proof.
Keep default behavior and result/actor policy intact. Fresh inert fixtures do
not qualify Root/global/all-producer/native/restart or the parent task.

Local conversation lifetime retention is security-relevant: a reply can precede
physical completion, and overlapping controls can outlive that reply. Capture the
original synchronous retention method and receiver before waits. Register only a
frozen private cache witness. Refuse active/malformed registration and changed
callbacks, and never fall back to generic task dispatch when configured. Native
completion must come from the captured original task; terminal status, Stop and
another task cannot replace it. First positive confirmation waits for original
foreground and control frames to close. The observer performs no I/O or policy
lookup; physical history never grants result publication or other business rights.
Controlled inert-runtime tests do not qualify actual native execution, all-producer
Root admission, durable restart recovery or the parent task.

## Original normal-training invocation custody

Security impact: original normal job completion must not be inferred from a start
reply, terminal/cancel state, missing task or saved ID. Prepare without active
input/configuration getters or callbacks. Snapshot data and original execution,
registry, reconciler and option methods; changed bindings refuse before entry.
Run only the original existing path once, and capture its actual session before
admission waits. Close actual execution frames as well as the outward invocation
before accepting exact original cache/unused proof. Malformed, replaced, missing
or reentrant sources cannot qualify. Historical completion survives role loss
but grants no result, Save, cleanup or new execution. Preserve original defaults,
worker recipe and owned staging. Controlled inert-runtime tests do not qualify
actual host/global selection, native/restart, Task5 or parent acceptance.

## Original assistant lifetime retirement

Security impact: an uncertain assistant must not lose its original reservation
or infer completion from its response. Retain the exact original private lease.
Clear previous-turn custody before the next acquisition callback or await.
An earlier retired reservation cannot qualify a new unknown reservation or lost
acknowledgement. Bind every historical completion fact to its own turn.
Wait for closed run frames and validate raw original provider completion before
retirement. Guard both original custody and generation across every await; share
outside observations and fault direct reentry. Acknowledged retirement is cached,
but uncertain/closed business state never resumes and old results stay private.
Illegal asynchronous/throwing preparation has no complete original ownership
proof and cannot retire. A thrown retirement acknowledgement is never retried;
other unknown metadata remains protected by the original durable owner. Missing,
unbound or malformed facts stay pending. Controlled inert-provider tests grant
no Root/global/all-producer/native/restart, Task5 or parent qualification.

## Original durable completion and retirement

Security impact: original completion can release the shared saved reservation.
Require acknowledged issuance, its retained original call, a closed coordinator
frame and strict original local completion before saved confirmation. Keep each
original observer return unchanged through composition: do not assimilate a
scalar, thenable or active Promise hook in an async wrapper before validation.
Only the same private local owner's validated outcome can supply metadata proof.
Hold one
retiring phase through proof and metadata awaits. Passive unchanged identity and
current host custody guard the original state capability; a withdrawn business
permission cannot erase physical history or authorize a new issue. Never return
the old result or resume the uncertain lease. Consume confirmation and retirement
attempts before writes: unknown acknowledgements cannot be retried, reset or
adopted from stored identifiers. Missing or restarted originals, pending/failed
proof and metadata conflicts keep custody. Memory/native SQLite and original
finite-broker fixtures use inert background facts only. Actual Root/assistant/
all-producer enforcement, native/restart and Task5/parent evidence remain pending.

## Original local retirement observation

Security impact: retirement can admit the next model call, so only the original
lease's closed invocation and retained original completion observer can prove it.
No status row, reply, abort or elapsed time is proof. Preserve method receiver,
validate native Promise constructor/species without active hooks and require a
literal true result. Coalesce outside observations and reject direct self-wait.
Pending or failed observation keeps the slot occupied. Confirmed retirement may
finish after business revocation, but cannot resume business calls, redeliver
results, cancel or clean up runtime work. A later lease is inaccessible to the
old capability. This private component grants no durable recovery, Root selection,
native/restart, Task5 or parent qualification. Use inert original callbacks only;
model downloads and accepted accuracy checks are outside this work.

## Original tool-invocation completion frame

The host-private frame retains only original completion capabilities. It never
discovers task IDs, selects another executor or grants business/resource access.
Capture broker/control and async-source methods/receivers before effects; keep
primitive request snapshots and native cancellation. Registration must precede
producer entry and obey the existing combined 256-owner bound without eviction.
Close it before observing completion. Known pending facts may be observed again;
malformed/replaced/unknown original facts cannot become completion credit.
Observe original native promises without constructor/then hooks, require literal
Boolean outcomes and recheck async identities after native callbacks and before
publishing/caching a positive result. Singleflight must distinguish original
reentrancy and concurrent outside observation. Retain immutable ancestry plus
bounded active wait edges to reject transitive cycles, even when observations
begin independently or cross composed scopes. Clear edges after each wait;
acyclic shared observers still coalesce. A timer never supplies completion proof.
Physical history is independent
of later role withdrawal and never grants result delivery, Save or new effects.

The background-work fence is a private prohibition for fixed metadata-only code.
It cannot be selected by model text, read-only hints, response data or a public
flag. All possible background producers must be bound and refuse failed
registration before Root can use it; otherwise empty completion stays unknown.
Reject model/invocation registration under that fence and after frame closure.
Source facts alone cannot retire global/durable admission or infer worker exit.
The optional Desktop/Managed training capture keeps exact original task custody;
bad or changed configuration cannot fall back to direct execution. Defaults are
unchanged. Controlled local evidence supplies no all-producer, Root, native,
restart, Task5 or parent pass. Preserve prior failures and pending obligations.

## Original normal-training completion retention

The optional private normal-training retention callback is host configuration,
never model/request data. Capture its original receiver/method before waits and
expose only a frozen synchronous cached fact. Register before original native
task preparation; only literal true permits issue, after fresh authorization.
False/changed registration prevents preparation without an alternate executor.
Malformed or throwing registration remains uncertain and cannot earn physical
completion credit. Replace a private callback exception with the fixed safe
training error; never return its detail or attach it as a cause. Terminal rows,
Cancel acknowledgements, permission changes
and callback registration itself are no evidence of worker completion. Preserve
the original native/task/result/Save owners and independently counted frames.

The Desktop seam keeps original callback identity across input staging and does
not register legacy multimodal jobs as original text work. Default unconfigured
paths stay intact. Controlled application/Desktop and original-group fixtures
prove these local boundaries only. Actual Root/global admission, original
invocation/transport lifetime, native/restart and parent qualification remain
pending. Rollback omits this optional registration configuration while retaining
original job custody and existing data; it never clears uncertain work.

## Managed assistant Settings integration

The original Settings use cases capture one host-provided current request before
their first asynchronous operation and check it after permissions, definitions,
storage and secret masking. This guard is not authorization. The application
service separately reuses current organization settings permissions and the
original credential service's read/write/use permissions. Missing or changed
organization, principal, request or correlation refuses outward data and new
storage dispatch; a late committed original write is never automatically retried.

Assistant defaults are a closed provider/model pair in an explicit organization
partition. The existing root-owned transaction checks the original context
synchronously before commit. Invalid records, extra fields, foreign/unassigned
partitions and unavailable ownership support refuse. Old host-global assistant
values remain unchanged and cannot become another organization's default.
Keys and unknown assistant entries cannot pass through ordinary metadata writes.

The host enables the new Settings definitions only with its qualified Windows
protection profile and explicit organization authority/persistence. Unsupported
hosts retain unrelated legacy Settings. The helper selects only the approved
assistant credential providers and preserves original HF/replay-key routes.
The thin client reuses secured Settings APIs, password controls, constant masks,
exact default selection and safe notifications. Configuration grants no egress,
spending, automation, approval or publication authority.

Focused tests cover native protected Save/Clear/restart, original Root/API wiring,
organization isolation, denied policy, stale async continuations, original
transaction rollback, detached inputs, malformed metadata and shared UI. This
does not qualify complete authenticated host journeys or live providers. The
registry links completed component checks as limited historical support only.

## Organization assistant credential component

Security-relevant assets are the API key, exact provider/organization binding and
original request authority. Settings input, stored files and late replies are
untrusted. The original credential service captures all current request identity
fields before authorization and rechecks them before store access and outward
replies. Foreign record owners/providers are refused. Assistant status is constant
masked metadata; raw key use stays behind the existing internal permission.

The protected organization store reuses the fixed hidden Windows CurrentUser
helper, bounded canonical records, regular-file identity and atomic publication.
It binds a distinct purpose, validated organization, provider and canonical UTC
timestamp inside protection. Desktop records retain their original format.
Unsupported protection refuses without plaintext or memory-only fallback. The
Windows account and root ancestors remain trusted; no hostile same-account
isolation or new storage service is claimed.

Broadening provider vocabulary must not broaden compatibility storage. The legacy
file adapter and default Settings secret facade stay Hugging Face-only. Explicit
assistant composition must select a protected backend and finite provider set.
Synthetic native and service tests cover substitution, malformed timestamps,
context drift, denied authority, masks, restart, replacement, clear and cleanup.
Late mutation replies can be denied after an original authorized write commits;
there is no compensating cross-organization write or automatic retry.

This component does not activate server Settings, create organization preferences
or authorize provider calls, transfers or spending. Those integration and final
qualification obligations remain pending under Increment 10.

## Desktop assistant settings boundary

The approved assistant extension first adds configuration, not provider or app
execution. Renderer input reaches the original Settings IPC and application
owners. New provider keys use a separate protected adapter behind the existing
secret port. Their namespace cannot fall through to the legacy volatile/HF
compatibility path. New definitions are installed by the prepared Desktop Root;
server organization credentials require their own later composition.

Protected assets are key confidentiality, correct provider selection and saved
configuration integrity. Controls include constant masked responses, no saved
key in UI drafts or ordinary settings JSON, finite key/model IDs, one atomic
provider/model record, fixed hidden protection-helper pipes, bounded canonical
ciphertext records, provider/scope/purpose binding, regular-file identity and
link denial, flushed atomic replacement and exact temporary-file cleanup.
Malformed, oversized, substituted and unsupported records fail closed. Reading
a damaged key does not repair it. The Windows account and host-selected root
ancestors remain trusted; no hostile same-account or native service fence is
claimed. Other platforms need a qualified protected adapter before admission.

Synthetic native storage and Desktop-port tests cover Save, replacement, restart,
masking, Clear, malformed data, linked roots/files and unsupported protection.
Shared UI tests cover explicit selection, invalid input and password nonprefill.
Key configuration grants no data transfer, provider spending, tool execution or
window control. Those permissions, original background custody and actual
Desktop/Managed/provider journeys remain later roadmap requirements.

## Ordinary owned transaction read memo

Disposition: `security-relevant`. Only an ordinary guarded Serializable owner
can memoize existing exact partition/namespace/key rows inside its original queue
and pending fence. Authorization decisions, currentness, clocks and audit callbacks
are never memoized. Writes/deletes invalidate in queue order; errors and exit
disable all entries, and each retry gets a fresh map. Detached passive copies
preserve values without invoking getters, proxies or serialization hooks. A
64-entry/2 MiB charged-retention budget evicts or skips, never denies operations.

Protected `FOR SHARE NOWAIT` publication stays entirely uncached, with its original
physical reads, one attempt and failed-read latch. Root/unowned and unguarded
transactions also keep their original queries. Current tenant bindings, RLS,
isolation, credential lifetimes, response budgets and qualification limits are
unchanged. Query-count/equivalence tests do not establish end-to-end speed or close
a native task. The r42 timeout and unconfirmed original graceful cleanup remain.

## Bounded Managed System progress

Disposition: `security-relevant`. The isolated System qualifier keeps two
exclusively created, identity-checked regular files in its exact fresh Managed
profile. Each fsynced slot is at most 32 KiB. Alternating slots retain the preceding
complete frame if the current write is interrupted. A complete-frame checksum
detects mixed writes that are still valid JSON; it grants no authentication.
Only the latest 64 fixed-source
phase labels, 64 original numeric response timings and a closed Boolean evidence
projection are stored. Private payloads, credentials, paths, SQL and error text
never enter these files. Existing files are not adopted or replaced.

At 720 seconds the runner stops admitting another dispatch, leaving 180 seconds
before its unchanged 900-second outer limit for an existing response and original
cleanup. It neither cancels nor repeats an admitted operation. Cleanup recording
and descriptor close remain possible after admission stops. Unknown or incomplete
historical cleanup remains unconfirmed; physical process absence is not graceful
cleanup proof. A partial progress frame grants no task or parent qualification.

## Contended System task status

Disposition: `security-relevant`. Concurrent task progress can conflict with a
Serializable `FOR SHARE NOWAIT` status read. Preserve the first failed-read latch,
all tenant and permission locks, currentness, and one check/send attempt. Only
known point-read contention before admission, after acknowledged rollback, gets
a sanitized internal publication-unavailable error. Unknown errors, callback
failures, unfinished reads, and post-send commit/cleanup uncertainty keep their
existing failure behavior. Raw SQL, driver detail and task data stay private.

Only fresh task-read publication propagates this classification to existing
Managed `503/headless.unavailable`. Cancellation and operation publication do not.
The fixed journey can issue a new independently authorized exact-task status
request within its existing observation limit after an exact explicit unavailable
reply. It never repeats a stable check/send, denial, malformed response or mutation.
Focused tests exercise swallowed conflicts, confirmed/uncertain rollback, one-shot
publication, HTTP classification and denial without restoring withdrawn authority.
Native task and parent roadmap qualification remain separate.
The control-plane cohort reuses the original database, task publication, HTTP and
both-host journey checks. Exact production digests, required support files and
scope limits select it; unknown edits, missing support or an explicit broad-check
request retain broad checks. The full support lists for all reused suites remain
required, including consumers beyond automatic selection limits. Existing source
guards remain unchanged.

## Trusted guided-profile stability

Disposition: `security-relevant`. The private no-effects lifecycle composition
captures its original guided profile before metadata stores and permission waits.
Only an own enumerable passive value is accepted. Existing bounded passive copy
and original deployment/trust enums prevent executable, inherited, getter/Proxy
and malformed policy data. Copied arrays and the profile are frozen, leaving the
caller object mutable without changing the captured owner. Fixed failures do not
echo configuration. Original dynamic actor/resource permission checks remain.

Focused tests mutate the caller after real owner construction and observe the
profile passed to unmodified original guided preparation. Both host read paths,
metadata-only behavior and denial before dependency reads remain covered. This
prerequisite enables no execution, installation, artifact write or public command;
one-attempt build ownership, status/Cancel and actual host qualification remain.

## Approved Form design

Disposition: `security-relevant`. Three closed passive edits express native
routes, mappings and original nonvisual dependencies. Generic metadata,
resource-reference, hidden and credential-like configuration remain closed.
The separate Form capability is captured from an own enumerable strict-true
data property, never request data, inheritance, accessors or a Proxy. Only the
observed-resource host composition enables it. Both legacy owners deny before
dependency access. Exact registry/workspace permissions, approval, revocation,
source revision and atomic idempotent Save remain unchanged.

The final graph reuses native route validation and mapping policy: same-form
fields, reachable acyclic routes, one exact Create Record operation, unique
record fields and compatible types/choice subsets. Later edits cannot bypass
that check. No arbitrary unplaced visual or executable definition is admitted.
Focused tests cover both metadata hosts/stores, approval modes/channels,
denial without writes, passive decoding, UI disclosure and official SDK schema
isolation. They do not qualify released submission, record creation, installed
host journeys or parent/runtime/model behavior.

## Saved Asset native activation

Disposition: `security-relevant`. Both Roots explicitly enable the dedicated
original saved-view reader; reusable owners stay strict-true/default-off. Desktop
retains organization definition placement; Managed retains platform definitions
with original scoped saved data. Managed captures the original principal,
context, lease and policy methods, checks ambient actor identity synchronously
around waits, and reuses the original policy and saved owner's Workspace/Asset
checks. It does not multiply authorization by introducing another policy owner.
Conditional original ModelRead remains on recorded-model preview reads.

The existing MCP presentation tool advertises seven strict saved selectors,
without another tool or source/edit/run fields. The existing popup explicitly
lists readonly Asset views. Fixed metadata and context identifiers go to the
agent; complete contents remain on private original interactive paths. Original
command, delivery, actor, document, data, time and read limits remain. Root tests
exercise actual original composition with synthetic saved definitions/plans,
scope/revision denial and actor loss during a private read. Controlled Root and
SDK checks do not qualify installed Desktop/Managed journeys or Task 8/parent
closure. No model, provider, source execution, authoring or publication is enabled.

## Manual Asset handoff and portal retirement

Disposition: `security-relevant`. Both hosts aggregate mounted manual editor
guards for initial consent, context and final reveal. A nested editor cannot
replace or unregister its parent's guard. Busy, invalid or throwing reads deny.
Explicit Save uses the original editor owner, captured workspace/revision and
edit epoch. Failure, stale acknowledgments, newer edits, registration changes or
concurrent Save prevent a clean handoff. Presentation-only editors never register
or Save; a readonly view cannot mask manual dirty work. Missing Systems draft
registration stays busy. No chat editing authority is introduced.

Editor handoff callbacks become current only at React layout commit. A changed
edit epoch before that commit reports busy. Concurrent-render regression tests
retain the visible editor's original Save owner while an unrelated replacement
is suspended, without treating already committed input as unavailable.

The manual surface propagates suspension to its portals only during active
native display. Dialog DOM and field state remain; visibility, interaction,
scroll lock and focus trap are suspended. Retirement restores the same manual
dialog and focus. Dedicated window consent and native views remain outside
manual suspension. Whole original editor/modal/controller and both-host renderer
tests cover this change; production Root/SDK activation, consent wording, actual
host journeys and Task 8/parent closure still require separate qualification.

## Private Managed Asset contents

Disposition: `security-relevant`. The authenticated same-origin browser receives
complete saved contents through a private fixed POST, never through the agent
broker, context snapshots, receipts or logs. Central WorkspaceRead/AssetRead,
document proof and ready interactive lease remain mandatory. The original queue
selects the saved target from the exact delivered command; supplied Asset
selectors, cross-document positions and undelivered commands deny. The owner
captures principal/workspace and original saved-read authorization around waits.
Preparation and private reads both require strict-true activation. Roots connect
the dedicated original reader, explicit consent and qualified manual-editor
components; installed-host journeys remain pending. SDK omission alone is not
an authorization boundary.

Private reads share the existing 16 policy-read slots and per-position exclusion
with pulls. A timed-out or retired held read keeps its slot until it settles.
The route retains 32 calls and five seconds, bounds the complete serialized reply
to 8 MiB, and rechecks current publication after serialization. The client keeps
four seconds, strict MIME/UTF-8, bounded streams, same-origin credentials and no
redirects/cache; other response limits stay unchanged. Oversized replies deny,
never truncate saved content. Seven original readonly views, late permission loss,
dirty/busy drafts and document/bearer/page/workspace retirement have focused
automated coverage. Real hosts, remaining manual integration and parent closure
remain separate evidence. This path executes no saved source or model runtime.

## Private native Asset staging

The Desktop owner's native Asset option is strict-true and default-off. Both
Asset preparation and private contents access deny before original reads when
it is absent or false. Root explicitly supplies its original saved reader and
activation with the matching consent and native components. SDK discovery omission alone
is not a security gate: raw `window.present` also parses Asset intents.

The Desktop preload accepts only the existing exact lease/sequence/command
request. The renderer compares the private reply with that captured delivery;
wrong/missing replies and late results cannot reveal or acknowledge an Asset.
Preparation reads the original saved owner under the original actor and current
workspace policy. It publishes fixed metadata, never saved source. The queue
freezes its detached delivery before asynchronous preparation. The manual page
remains mounted and becomes hidden/inert only on active native reveal. Focus is
restored only within the OS-focused document; no window activation is requested.
These component checks retain separate real-host and Managed qualification.

Saved Asset contents are private UI data, not connector context or a grant.
The renderer matches workspace, target kind, exact ID/revision or saved plan
time before native readiness. Original Studio and customization codecs retain
their source limits and readonly behavior. Presentation-only clients deny all
reads and mutations; no preview executes source. React renders source and
diagnostics as inert text. Preparation bounds one active and one pending view.
Pending views are hidden/inert and must report an exact connected descendant
in the owning document. Synchronous reveal rechecks visibility, lease and the
host navigation fence. Replacement, failed reveal and cancellation retire the
pending view. Active content follows the lease rather than a terminal command.
The host must clear it on revocation and retire a handle if post-commit
visibility fails. Manual editor trees stay mounted. This component evidence
does not qualify transport activation, host journeys or parent completion.

## Private Desktop Asset contents

The original interactive document and its exact delivered command, rather than
an agent-selected Asset, authorize private contents. Requests contain only the
lease target, sequence and command ID. The original desktop authority validates
the window/frame/token and current organization, principal and workspace.
Current workspace/Asset policy, selected methods, command and document are
checked across awaits and at private reply publication. Peeks, terminal or
expired commands, foreign documents and retired leases deny without disclosure.
The endpoint shares the existing eight-operation and per-lease exclusion with
pulls, retaining occupied slots while reads are pending and releasing on failure.

The lazy composer uses original saved read owners and immutable verified source.
It invokes no Foundation installer, authoring bootstrap, write workflow, Model
discovery, provider or runtime. Recorded Model resolution requires original
ModelRead before and after the read; unrelated views require no Model access.
Complete semantic/source data stays in the app-only result and is absent from
connector context, acknowledgements and metadata. This component alone enables
no public Asset presentation; native staging/reveal and host journeys are pending.

## Asset presentation lease identity

The closed Asset presentation intent names only an exact saved definition,
draft revision or plan timestamp. It grants no edit, installation, validation
write, publication or code execution. Private resolver callbacks capture the
original full window lease and its synchronous current predicate. Submission,
interactive pull/context and publication retain the original principal and
read permissions and reject identity drift or revocation across awaits. The
binding is internal, never an external registration or synthetic approval.

Queue deliveries detach nested targets and references so an interactive reader
cannot rewrite the stored command or change duplicate detection. A generic
summary cannot establish native Asset readiness. Production hosts and renderers
refuse Asset delivery until the separate native owner is connected. Actual
native staging, source separation and real-host qualification remain pending.

## Interactive saved customization contents

Disposition: `security-relevant`. Saved source, semantic patches and defaults
belong to the authenticated interactive app, not connector output. The exact
saved-view reader has only original readonly ports. It captures passive canonical
identity and original methods before waits, detaches replies before later policy
calls, reauthorizes throughout, and rechecks the saved revision and eligible
pinned base before output. Verified overlay bytes retain original source limits
and protected-file rules. Invalid, stale, revoked, foreign or active data and
private errors produce no view. No review/snapshot/publication/installation or
execution owner is called. Actual record lifecycle is separate from the semantic
projection; pure publication-candidate labels cannot become display truth.
This reader alone provides no native UI, lease or parent qualification.
Private descriptor inspection rejects active data without introducing connector
metadata limits or a new preallocation guarantee. Original per-field derived
semantic bounds and source-file limits remain; Studio's separate whole-definition
cap does not restrict this saved derived view.

## Private exact Asset view preparation

Disposition: `security-relevant`. The internal Asset window helper accepts
seven closed saved targets, not navigation strings, source, code or permission
grants. Capture the original scoped read broker and host/client/actor/workspace
identity before waits. Check current permission before the read and before
returning a view. Detach replies before post-read policy waits; validate them
with the existing bounded metadata codecs and exact saved version. User Library
views require an original linked or copied source. Refuse active values, foreign
or stale replies and unsupported data. No writer, legacy conversion, artifact
reader or executable owner is available. This preparation does not display a
screen or acknowledge UI readiness. The later UI integration must preserve the
separate revocable lease, original command bounds and synchronous visible-effect
fence; a summary panel alone cannot prove that an exact Asset screen opened.

## Private original-command draft saves

Disposition: `security-relevant`. Protect original draft/base metadata, private
source and overlays, exact actor/client/workspace/host authority, immutable
integrity and original shared receipt capacity. Connected-agent intent cannot
supply actor, provenance, trust, status, source files, storage locators or an
approval. The internal store still requires the original approved-step engine's
current authorization and approval fence; it installs no new approval ledger or
public capability.

Only the supplied owned transaction creates metadata repositories. Exact source
preparation runs again before the original AI-origin create/update commands.
Original workspace access and current policy guard reads, artifact calls and
final confirmation. Existing verified Studio files and derived overlays remain
unchanged. Definition placement is the existing trusted host choice, never a
request-selected tenant/platform fallback. Original target metadata resolves
legitimate Foundation backing in its source workspace.

Owned metadata, finite receipt and shared count commit together. Expired or
malformed history refuses replacement, and exact causal replay performs no
fresh write. New immutable bytes are read back and compared before success.
External immutable writes cannot be rolled back physically with metadata;
failed acknowledgement preserves uncertain content and grants no deletion.
Tests cover all four commands, exact retry/reopen, stale source/base, policy and
approval withdrawal, workspace isolation, corrupt artifacts, metadata failures
and quota/receipt denial. Configured public Roots connect original consent,
source-bound Save and finite transports. Real application journeys and parent
qualification remain separate. No source execution, publication,
model, provider, native trial or new protected storage service is enabled.

## Private declarative draft preparation

Disposition: `security-relevant`. Connected agents can forge draft data, submit
active local values, reuse stale source tags or observe an ended delegation.
Protected data includes original draft configuration, source/overlays, immutable
base lineage and review/trust state. Original Workspace Asset access plus current
host policy must cover Workspace read and Asset read/write. Preparation captures
passive input and original methods before waits, rechecks actor/tenant/client/
workspace/host and permission around reads, and compares repeated normalized
observations including exact source descriptors and base definition body. Replies
contain caller content and finite references/tags, never saved private content.
Unselected backing-resource fields are not evaluated. Selected active/Proxy data,
forged protected fields, missing/closed/stale originals and malformed replies fail
closed. Original resources and overlays are not changed. No write/artifact,
approval, executable, provider or runtime capability exists in this component.
Source comparison is not approval or an atomic write guarantee: a future original
approved-step transaction must reprepare and validate the same exact change.
Original review retains complete semantic validation. Focused tests cover actual
persisted original drafts/catalog and denial/drift/privacy paths; public actions,
real-app journeys and parent qualification remain pending.

## Passive saved-plan change preparation

Disposition: `security-relevant`. Lower-trust chat intents select exact original
plan operations; saved plan names, projection provenance and projected fields
are protected data. Original WorkspaceAssetAccessPort and the live host policy
must authorize Asset read/write under the exact organization, principal, client,
workspace and host. Closed per-operation fields deny forged approvals, arbitrary
status/provenance changes and whole-record replacement. Original roles, IDs and
relationship rules remain authoritative.

Preparation captures original readonly methods, rejects active Node objects,
freezes detached requests and captures stored replies before later policy waits.
Original read/write policy and strict current checks surround metadata reads,
rereads and output. Source hashes bind whole current records without exposing
private values; canonical object ordering is stable and timestamps alone are
insufficient. Public references omit private labels and metadata. Original
selection and relationship guards reject unavailable or contradictory choices.
Missing validation projections remain explicit, without a readiness claim.

There is no effect or transaction port. The result requires approval and cannot
write, install, publish, call a provider or run a model. The later original ledger
and owned-step store must independently bind and recompile these inputs and
prove approval, replay, cancellation and commit before public execution is
enabled. Those duties and actual host/app qualification remain pending.
Focused tests use original readonly structured repositories and preserve their
records. They cover identity/permission loss, asynchronous replacement, active
objects, foreign records, same-timestamp changes and finite private output.
Rollback removes only additive preparation; the shared Node helper must retain
its original preview consumer and guards.

## Read-only asset composition preview

The additive preview component consumes a bounded version-pinned candidate or
a current workspace plan and original effective projections. Both original host
read dispatchers expose it as `assets.preview-composition`, and plan-review MCP
connections use one selector on the existing read-only Asset tool. Original workspace access and current principal,
organization, workspace, host and request fences guard reads and async
handoffs. Original registry, plan, projection and access methods retain their
receivers. The headed installer, global fallback and write-capable saved-plan
validator are outside this boundary.

Lower-trust candidates and stored records can contain active objects, unsafe
values, malformed edges, stale references or hostile text. Node ingress rejects
proxies/accessors before portable reflection. Passive bounds, exact versions,
repeated original reads, original revision/slot/form/port and pure planning
validators, strict context checks and finite output prevent stale release and
overread. Defaults stay internal. Original validation fields are explicitly
requested on both read passes; private context/resource options stay disabled.
The preview does not project author context or examples. Output contains codes
and safe field IDs, never raw messages,
configuration values, provenance/source payloads, locators or exceptions.

No persistence, installation, activation, provider, worker, task or runtime
capability is accepted. Substitutions are checked only; saved status/provenance
stay intact. Planning validity grants no execution, trust, release or publication
authority. Original Model authority remains necessary in the shared validator.
Its exact resolver and receiver are captured before awaits behind a frozen
resolve-only facade. Scope policy guards every actual metadata call and reply;
the host must retain original Model read authority for requested bindings.
Invalid or mismatched records fail closed. Substitution replies preserve only
bounded, deduplicated known diagnostic codes for the exact proposed reference.
The original host operation authorizer adds Model read permission for composer
defaults, proposed replacement composers or explicit Model bindings before opening the owner and around every
metadata check. Root assembly pins the organization partition, disables Model
discovery and uses only original recorded metadata. Exact factories/methods are
captured; closed correlated replies are detached before final policy awaits.
The forwarder checks cancellation after real HTTPS response settlement. The
8 KiB body and all existing TLS, framing and catalog bounds remain unchanged.
Application presentation and whole-roadmap qualification remain pending.
Focused tests cover multi-asset planning, real Foundation form containment,
queued withdrawal, changed records, foreign context, unsafe input/replies and
zero writes. Official SDK tests exercise paired Desktop and verified-TLS Managed
reads through the original readonly composition and preserve saved-plan bytes.
Synthetic published metadata is setup, not publication or executable-trust evidence.
Rollback removes the additive public selector/operation and component together;
it never substitutes a global, headed or less protected reader.

## Paused controller diagnostic

Disposition: `security-relevant`. The developer-only entry uses the exact pinned
Python and original Windows controller with shared 2 GiB process/Job, four-process,
60-second and 5000 ms limits. It captures only original prepare, currentness and
retirement methods; resume is never exposed or called. No worker Python entry,
model source, dataset/task/registry API, supplier, inference or installer runs.
An explicit scoped effect review is separate from inert Source checks. Bounded
create-only audit records and an exclusive marker preserve failed/unknown runs.
Only positive original retirement and identity-checked empty-root removal close
the current marker. Changed marker identities, malformed/orphan/oversized history,
raw fields and false success deny. Earlier model/runtime trees and the spent
model grant remain untouched. This supplies no hostile same-account fence,
protected aggregate capacity, historical cleanup or parent qualification.

Direct diagnostic preparation bypasses the supervisor's boot assembly. Generate
independent private random startup proof and authentication fields after the
existing environment allowlist; do not inherit, print or persist these fields.
The Python consumer's exact boot validation remains unchanged. A focused
cross-language test captures the real Node boot with an inert controller and
passes it through the shipped decoder in a bounded isolated standard-library
interpreter. Missing private fields must still reject. No native owner, WinAPI,
worker entry, network or model runs in that parser check. The prior physical
diagnostic failure, active marker and unknown original closure remain intact;
the correction grants neither a repeat nor physical qualification.

Preserve only the existing `PROCESSOR_ARCHITECTURE` and `PROCESSOR_ARCHITEW6432`
fields in the qualification environment. They support Python's architecture
fallback when WMI is unavailable; do not invent values or inherit broader machine
metadata. The original platform, pointer-size, structure-size and boot checks
remain unchanged. The fixed Windows compatibility check disables WMI and forbids
native invocation/owner creation while constructing the finite system API table.
It records only constructor acceptance, without paths, machine identifiers or
native errors. DLL binding is not launch, shutdown, storage or model qualification;
earlier failed evidence and unknown ownership remain unchanged.

The user authorized one corrected paused-launcher check while the exact original
failure remains unconfirmed. The additional explicit-only path requires all three
known prior audit files with their original bounded raw digests before consuming
a permanent fresh start record. Retain the old active marker, failure and new
consumed record on every outcome. Recheck prior bytes and the original new marker
identity before one create-only terminal result. Changed, missing, extra, linked,
aliased, orphan, duplicate, concurrent or interrupted state cannot supply another
admission. These cooperative records implement a finite developer permission,
not a hostile-account fence or aggregate physical quota. Do not inspect or adopt
old runtime roots or PIDs. Current Source/effect review, original pause/retirement
owners and unchanged limits remain required. The approval supplies no model run,
accuracy test, historical cleanup or parent pass.

## Original training acknowledgement deadline

Disposition: `security-relevant`. The shared production resource mapper uses
the native validator's existing 5000 ms acknowledgement ceiling, replacing a
50 ms value that treated cold controller/Windows setup as a polling interval.
The same original nonce/profile/frame identity and retirement checks remain.
No memory, Job, process, task-duration, storage or authorization limit changes.
Inert real-owner regressions cover delayed startup/resume/retirement, refusal
under the former deadline and bounded missing-response denial. They create no
Python process, load no model and grant no retry, past closure, old-tree cleanup,
protected quota or parent pass. Actual model/host qualification remains pending.

## Final conditional qualification admission

Disposition: `security-relevant`. The existing user grant has one unused final
conditional retry. Its exact admission profile retains both failed renewed
ledgers, every false shutdown/removal fact and every conservative reservation.
It requires pinned canonical failed receipts, both completed independently
reviewed causal fixes, unchanged fix files and fresh current guard/regression
proofs. Only its fixed Desktop slot may run, after separate effect review and
create-only authorization. Modified or missing evidence, foreign reviews, other
slots/grants and changed fix code deny. Ten retained 32 MiB charges, one fresh
32 MiB charge and 128 MiB reserve require 480 MiB logical headroom. Original
native/process/time/file controls remain. Old owners may coexist; this supplies
neither protected aggregate quota nor old retirement/cleanup credit. No old tree
is queried, adopted or deleted. No fourth attempt, automatic retry, download,
accuracy scoring, actual effect or parent qualification follows from Source tests.

## Public qualification launch entry

Disposition: `security-relevant`. The protected boundary is the original Windows
worker launcher. The public Desktop and Managed test drivers supply only the
single `main.py` entry. The controller retains its fixed isolation flags; the
supervisor continues to reject extra caller arguments. A focused no-process test
crosses those real components with an inert spawn sentinel and verifies both
acceptance of the entry and denial of the earlier argument shape. It executes no
Python, model, supplier transfer or installer. Earlier failed attempts, unknown
original shutdown and retained file charges remain unchanged. This fixture fix
does not authorize another run or qualify the parent Model task.

## Managed message replay key impact

Disposition: `security-relevant`. Protected assets are the private keyed-message
fingerprint, durable original-turn reservations and organization authority.
The server generates an independent random default per organization; only a
currently authorized owner/admin can replace or disable it through masked
Settings. Provider tokens, access-token refreshes and development secrets are
not key sources. Raw keys have no Settings/headless getter and are never logged.

The versioned record binds purpose and organization. Windows account protection
uses fixed bounded DPAPI code over pipes, without secret command arguments or a
plaintext fallback. POSIX uses owner-only directory/files and rejects wrong
owners or insecure permissions. Both refuse symlinks, malformed/oversized or
foreign records. Complete exclusive publication handles competing initializers;
replacement is atomic. Cleanup removes only a positively owned fresh temporary
file. A disabled record prevents read-time default regeneration. Current-record
leases retire permanently on replacement, clearing or failed reads. Each saved
record has a fresh generation independent of fingerprint key bytes, including
same-value replacement and A-to-B-to-A replacement. Existing message history
is never removed or adopted. The conversation owner must still enforce exact
durable reservation, current identity/session/approval and original task custody.

Residual boundary: the host account and deployment-owned parent path are trusted;
DPAPI does not isolate another process of the same account. POSIX owner-only
storage is not encryption at rest. Host crashes can leave an owned temporary
record; this adapter does not discover/delete historical files. Missing key
protection or uncertain publication refuses admission. Synthetic focused tests
cover local restart/concurrent default, rotation/clear, masking, organization and
record substitution, bounds and mutation refusal. Other supported-platform
branches, production transport/Root and real host execution remain pending.
Rollback leaves keys/history intact and keeps unwired conversation admission off.

## Desktop approved-training integration impact

Security impact: **security-relevant**. Protected assets are saved Model/Dataset
content, training resource capacity, candidate files and registry records. Lower
trust entry points are tool/read/plan/control JSON; trusted boundaries remain the
original registered client, actor/workspace policy, host settings, original
Foundation lifecycle and retained task/file owners. Threats include changed
limits, stale input versions, method/reply replacement during policy waits,
cross-client task adoption, unapproved Save, ordinary-worker fallback, resource
exhaustion and cleanup inferred from an acknowledgement.

Controls: capture trusted methods with their original receivers; detach and
decode replies immediately on settlement; preserve every read-grant fence; use
finite64-grant metadata-preview and existing16-grant progress/history budgets;
compare every independently active policy field in metadata/consent rechecks;
bind the original host lifecycle before cold training reservation; configure only
bounded-local execution and original contained storage. Separate approval governs
atomic Save. Cancellation acknowledgements retain unconfirmed shutdown. New
Root/TLS/SDK, mutation/withdrawal, policy and real filesystem regressions exercise
these controls with synthetic runtime replies. No actual model scoring is done.

Residual limits: ADR49 trusts the local signed-in user and installed dependencies.
This is no hostile same-account security boundary, protected global quota, Native
custody or service qualification. Physical worker/resource/retirement and Managed
activation remain pending. Missing proof or unsupported resources still refuse;
historical files and unknown owners are never adopted or removed.

## Original installed-only startup admission

The optional bounded-local worker limits are captured as trusted boot data before
observer or admission callbacks. They apply only to original installed training
admission and require the original owned-ready and Job proof even when ordinary
startup does not require one. Strict Native and bounded-only configurations
cannot be combined. Bounded-only configuration cannot grant strict Native/source
mode, adopt an active worker or choose a fallback owner after unknown retirement.
Ordinary startup keeps its existing installer and attachment policy. Inert
supervisor and synthetic local-byte session tests are component evidence; actual
product Root, resource and host cleanup qualification remain pending.

Preserve the originating request's exact admission when both hosts wrap the
original installed-only supervisor method. Dropping it can omit the original
permission checks and required private training configuration. Capture the bound
method once and retain the current host's admission checks before and after its
await. Forward the original argument tuple; do not copy, synthesize or replace
its authority. The supervisor retains strict permission, profile and installed
runtime validation. Missing installed-only support, original rejection and
retirement fail closed without an ordinary-start or installer fallback. Existing
headed no-argument behavior remains. Focused inert tests cover forwarding,
revocation before runtime effects, delayed host retirement, method absence and
recomposition. Actual training connection, worker/resource/cleanup qualification
and separate Save remain pending; no model-quality result follows from this fix.

## Public model-download plan connection

The public Roots now compose the original source-only Model download and
separately approved reference Save chain. Treat source manifests as untrusted
metadata. The official MCP preview compares the exact current source or original
completion; it grants no approval, file proof or authority. HTTP parsing admits
only host-configured operations. Incomplete configuration cannot fall back to an
ordinary model start or registry write. Source/key-use consent remains separate
from transfer approval, task control and Save.

Desktop supplies request-scoped read/operation fences to initial and fresh plan
grants. A closed outward request cannot authorize later proposal work or fresh
dispatch. Accepted original work retains its independent business lifetime.
Managed rechecks a supplied host lifetime during Model proposal/status as well as
execution. Source readers resolve the current organization partition; no tenant
source preview is cached globally. Retained original Model owners alone provide
status, cancellation and current registration proof. UI codecs can display those
admitted Model previews but cannot create a permission or use the agent channel
as a trusted popup/chat reviewer. Keep registry reference-only storage semantics,
installed-only starts, transfer origin/hash/byte/deadline controls and conservative
unknown/cleanup states unchanged. Rollback disables the additive connections and
retains saved approvals and accepted task custody.

Registration proof means current original-task/source lineage and save authority.
Downloaded-Model Save is a shared-cache metadata reference, as defined by ADR0047.
It retains historical `verified-at-completion` and unchecked-readiness labels;
it does not inspect current bytes or grant file ownership or loading authority.
Public feature checks reject a valid but changed source manifest for the original
task and permission loss before a separately approved Save. Keep download-time
hash checks and later runtime/use-time controls unchanged.

Focused Root/SDK/codec tests use synthetic source metadata. Actual provider bytes,
worker outcomes, PostgreSQL/RLS and paired-app qualification remain separate.

### Exact saved Model presentation

`show-model` is an additive finite read/display intent, not execution. Capture
the passive record ID and canonical update timestamp before awaits. Both original
window owners require current workspace/asset/Model read and the independent
exact user-approved lease. The shared reader pins original organization, actor
and workspace, rechecks access before/after the original recorded-only Model read,
and denies a changed saved timestamp. Missing, wrong-context, private/extra fields
and withdrawn authority refuse disclosure. Do not run discovery, provider, model,
download, file or Save paths. Display contains fixed status/type and ID/time;
readiness and supply stay not checked. Only opaque selectors reach window context.
Existing dirty navigation, renewal, delivery and revoke rules still apply.
Focused software/UI/SDK fixtures are not actual paired-model qualification.
Rollback removes this additive selector/binding without changing stored Models,
other presentation families or execution permission.

### Managed workflow metadata and status reads

The production Root reuses original workflow/status services and the exact active
membership role. Organization, principal, registered agent, workspace and
workspace/asset/runtime read policy stay current across asynchronous work. Host
retirement denies disclosure. The HTTP boundary is default-off until configured;
it owns an independent frozen request before calling a handler. HTTP and MCP use
the shared bounded passive decoder to bind profiles, source revisions/digests and
session/turn IDs. Reject unknown fields, private content, active properties and
separate approved-session handles. The Desktop trusted projection can retain its
existing authorized-session list; remote reply data cannot enable that option.
Managed plan-review clients gain neither agent reads nor conversation permission.
No model/provider invocation or window grant is added. Local synthetic TLS/MCP,
HTTP and Root evidence qualifies this integration only. Actual paired execution,
result reveal/revoke, resource/cleanup and parent qualification remain pending.
Rollback removes these additive read bindings without changing execution policy
or stored user data.

### One approved prospective Tiny qualification

The developer-only fresh-trial driver requires the exact user authorization,
current source, completed independently reviewed guard Work and active exact
task-outcome Work before its fixed Node command. It checks the original failed
receipt integrity, retains their unknown declarations and requires fresh disk
headroom without old cleanup credit. A durable exclusive consumed record precedes
effects and is never overwritten or removed after failure, partial write or
interruption. Closed records and new diagnostic facts are bounded; commands,
arbitrary paths, raw errors and private payloads cannot enter them. Existing
offline safe inputs, Native memory/process/time limits and original new-run
cleanup proof remain mandatory. No old tree is inspected or modified. Process
absence is corroboration only. This uses ADR49 local-user/dependency trust and
logical accounting, with no OS physical quota or protected anti-rollback claim.

### Original image task scope

The image use case owns original primitive workspace/organization facts before
authority/model/readiness awaits. Subsequent caller-context mutation cannot
change model resolution, runtime metadata, status validation or lifecycle scope.
Callbacks poll and cancel the minted original request ID, not a mutable runtime
acceptance object. Terminal reconciliation requires the same request, workspace
and image task type. Current original workspace authorization remains mandatory.
Tests use the real image authority and lifecycle owner with controlled runtime
records; they supply no actual image generation, import or public-host proof.

### Private image-generation intent

Treat the standalone image intent as untrusted data. Strict passive decoding
owns and freezes exact host/workspace/key, current Model-selection metadata,
prompt digests and explicit numeric settings. The existing image validator owns
numeric syntax ceilings. Unknown fields, accessors/cycles, raw text/paths,
credentials, actor/approval claims and engine hints deny. No public plan or read
catalog recognizes this operation yet. No decoder grants authority, current
Model/file proof, resource admission, runtime readiness, result import or Save.
Prompt SHA-256 values correlate exact text; they do not anonymize low-entropy
prompts and must not enter ordinary diagnostics. Future execution must match the
original transient text and recheck exact current ownership, approval and limits.
Referenced face/latent inputs remain unavailable in this initial Headless schema.
Rollback removes the additive codec without changing existing headed generation.

Training bindings must survive JSON object-member reordering without weakening
integrity or changing an accepted task identity. Decode the complete bounded
passive inputs first. New proposals use a fixed complete Model-summary layout.
The private reader recognizes only the unchanged raw, canonical and two known
original producer layouts, each with the full exact request-plus-inputs SHA-256.
The defaulted-tag layout is valid only for empty tags. Keep the matched input
representation for task replay. Unknown hashes, changed facts, unknown fields and
array reordering still deny; never search arbitrary permutations or omit fields.
Earlier raw records remain readable unchanged. Unknown legacy member orders lost
by a store stay refused. Synthetic Core/SQLite serialization tests are not live
PostgreSQL, runtime, native-resource, model-output or parent qualification.

### Accepted Model task observation
The `models.task` read protects original host, organization, actor, client,
workspace and accepted source identity. Passive exact selectors are copied before
awaits; current ModelRead and plan-review purpose gate each read and publication.
The retained-owner callback uses the accepted ledger and loaded source owner,
never shared-ID discovery, ordinary completion or lazy runtime initialization.
Only fixed state, task/workspace IDs, bounded percentage and not-checked readiness
cross the boundary. SDK/API independently validate the original copied target;
private fields and foreign task/workspace replies fail closed. Captured callback
identity prevents replacing a retired request fence. Reads do not cancel, retry,
start or save; a succeeded transfer still needs separately approved saving.
Local protocol and owned application fixtures are not real provider, native
resource, actual-host or parent qualification. Rollback omits the optional reader
without releasing accepted custody or deleting history.


## Host Model execution and independent business lifetime

Protect exact stored Model approval/source, original actor/client/workspace/host,
one-use effects and retained task custody. Both private step composers identify
the Model operation from the authoritative approved record before enabling its
strict request fence at owned reservation, issue and application source dispatch.
Desktop uses a distinct trusted operation-admission callback; short metadata read
deadlines are not download startup limits. Missing proof denies Model admission.
Capture the original operation and metadata-read callback identities before any
await; replacement of the caller's grant property cannot revive a retired request.
Managed requires a separate synchronous actual host-current callback, not a
request or client lifetime. Ordinary step fences and default public refusal stay.

Accepted source work reconstructs current original-actor ModelRead/ModelWrite and
active workspace/organization/membership policy in an owned transaction using a
fixed original organization context. Do not read ended request AsyncLocalStorage,
token/window state or approval expiry as business permission. Source transfer is
public and receives no saved provider credential. Host or actor policy withdrawal
denies continuing authorized work without granting another start or discarding
unknown custody. Accepted outcomes persist after outward withdrawal; fresh policy
still gates replies. Known non-start is terminal and unknown issue/start remains
unconfirmed without enumeration, adoption or retries. Reuse the original source
owner/reconciler and source-only task controls, with no ordinary fallback or
registry write. Root/transport/save activation and actual provider/native/host
qualification remain pending. Rollback disables private start support while
preserving accepted ownership and history.

## Prepared Model proposal and interactive review

Protect provider credentials, exact source facts and approval provenance against
inline claims, request substitution across awaits, stale/withdrawn source consent,
actor/client/tenant changes and approval without current ModelWrite. Both private
host options require current source-read/read-lifetime controls plus ModelRead,
ModelWrite and credential-use policy before lazy provider metadata. The shared
preparer copies passive inputs and revalidates the pinned source through the
existing application owner outside transactions. Its frozen facts bind the entire
request list and original target/step/digest inside the current owned proposal
transaction. The host still owns policy and the before-commit fence; a metadata
binder alone grants no permission or transfer. Changed source facts, unknown
provider outcomes and retired authority create no approvable review.

The separate stored-only factory exposes read/decide, defaults Model support off
and cannot create a Model proposal without independently prepared bindings. Trusted
Desktop/Managed popup/chat review and decision recheck current ModelRead/ModelWrite.
An agent proposal or model text cannot invoke that trusted channel. Model status
needs current consent/policy and performs no provider call. Keep ordinary plans
compatible and actual roots/transports/Model execution disabled until the complete
workflow qualifies. Local SQLite/provider fixtures are not real app, PostgreSQL,
provider-transfer or native qualification. Safe rollback leaves options disabled
and retains original records and accepted business custody.

## Original Model task observation and cancellation

Protect original organization, actor, client, workspace, host, accepted task and
manifest ownership from guessed identifiers, cross-client access, shared-task
adoption and stale reader authorization. Host policy runs in the same owned
metadata transaction as accepted ledger/index/source proof before any task call,
and again before disclosure. Read requires ModelRead; Stop requires ModelWrite.
Only an already loaded original Model owner may run outside the transaction.
Its source-only methods reject ordinary, unaccepted or changed-manifest tasks;
unknown dispatches never become observable IDs, restarts or discovery authority.
Return fixed task state, bounded numeric percentage and cancellation acceptance;
omit provider/runtime messages, paths, errors, source payloads and model records.
Do not interpret cancellation acceptance as native/receiver settlement or release
accepted custody. Preserve independent business lifetime after reader withdrawal.
Focused fixtures exercise original ledger and application owners, not provider,
physical/native or public host qualification. Those remain pending until composed
and exercised. Removing the unadvertised helper is the safe rollback.

## Approved Model execution boundary

Use the original actor/client/host/workspace/plan/step and private exact source
binding to select an approved effect. Enforce approved order, current policy and
before-commit lifetime at atomic reservation/issuance; provider/runtime work is
outside the retriable transaction. A final async true is insufficient: retain a
distinct captured synchronous admission-only fence at application source-port
entry. Retiring only the caller during final post-ACK policy must dispatch
nothing. Accepted source custody separately uses original host and current
business ModelWrite; outward HTTP/token/window/deadline retirement cannot erase
admitted ownership. Original-call accepted/non-start recording and current result
publication are distinct. Unknown ACK/start/reply never grants another start,
guessed-ID discovery or registration. Current policy/approval and accepted identity
guard final publication. Results reconstruct finite exact task references only.
Legacy hosts remain disabled; this internal composition supplies no real provider,
native cleanup, private/gated transfer, Model save or parent qualification.

## Cached Model completion review

Historical source review must use the original accepted successful terminal
descriptor and captured cached completion, not reusable shared task history.
Check exact actor/workspace and literal original host lifetime before/after
awaits; thrown/async/retired currentness denies. Copy strict passive completion
data and match provider/model/pin/manifest/download confirmation. Active, missing,
extra, mismatched, unknown or unsuccessful data yields no verified review.
Return only frozen finite historical metadata: no local path, raw error or result,
current file authority, runtime readiness, license rights or registration grant.
This read cannot refresh a task, discover/initialize dependencies, inspect files,
write the registry or retire custody. Original write permission is separate from
current read authorization. The eventual headless host must prove exact original
ledger client/plan and current ModelRead before publication. Public source task,
save and real host/native/model qualification remain pending.

## Private Model task identity and uncertain starts

Bind one exact Model attempt to original actor/client/host/workspace/plan/step,
full canonical request (including its request key) and independently checked
source digest. Copy passive data before waits and reject active objects without
hooks. Both private point indexes must match the same immutable owner and record
revision. No unindexed/history/foreign-domain or cross-client adoption is allowed.
Root-owned transactions keep reservation/index/count writes atomic; the eventual
host must enforce current exact admission approval/policy and its before-commit
lifetime fence for reservation and issuance. First acceptance or known-non-start
recording uses the exact trusted original call/identity and can retain an already
admitted outcome after outward access ends. The ledger grants no dispatch authority.
An interrupted reservation or issuance stays unconfirmed, without another UUID,
accepted task ID or guessed-ID read/cancel. Only the original trusted owning call
may record known non-start; neither absence nor timeout/history proves it.
Accepted outcome recording is separate from current outward authorization.
Current policy must precede publication/status and actual Model work must use the
existing application/reconciler/captured handle. The unchanged bounded metadata
history supplies no provider, physical cleanup, native restart or parent proof.

## Exact Model transfer proposal data

An agent's inline source selection or digest is untrusted data. Resolve and
compare normalized provider metadata under the original source-read scope before
entering the proposal transaction, and bind it there. Do not infer transfer or
ModelWrite from metadata consent, a provider card, license label or prepared
object. Reject active input and changed actor/client/workspace/host/policy at
Node preparation boundaries. Preserve copied targets and original callbacks.
Review views must reconstruct exact sites, selected bytes/files, duration and
separate effects; forged/missing limits cannot become approval. Escape labels
and show unknown/non-open licenses without granting rights. Public HTTPS origin
data is a proposed allowlist, not supplier authority or a bypass of runtime DNS,
redirect, integrity and resource controls. Disk estimates grant no reservation
or hard quota. Current unsupported hosts and step/saved-source paths deny these
operations, rather than falling through to generic system writes.
Bind public-without-credentials transfer explicitly. Saved metadata access must
not imply file authentication; private/gated transfer has no qualified secure
seam. Do not turn byte/time limits into a promise of physical termination or
cleanup when the native outcome is uncertain.

Version-3 private review records require explicit trusted source binding plus
fresh owned policy/source validation. The binder must compare pre-transaction
provider preparation to detached exact actor/client/host/workspace/plan/request
data. Inline digests cannot self-attest verification. Independently recompute
source SHA-256, require complete ordered Model step coverage, reject active/extra
facts and preserve optional RAG witnesses. Current liveness/deadline fences must
discard all writes together. Decisions/replay preserve facts without another
provider call or replacement. Version downgrade, missing/changed bindings and
cross-target reads deny; snapshots omit private binding rows. Existing hosts stay
unconfigured and step execution refuses the whole Model plan. A stored proof is
historical metadata, never new approval, acquisition, registration or native proof.

Legacy Model JSON publication uses the existing exclusive temporary document
writer and bounded Windows sharing-conflict retry. Retry only the same source/
destination rename; never delete the target, copy over it or reinterpret another
error as success. Persistent denial preserves old bytes and cleans only the exact
new temporary file. The original serial queue and structured-store path remain
intact; this compatibility repair grants no source or native ownership proof.

## Model application admission and reusable task IDs

An old or unknown download must not adopt a later job that reuses its ID. Before
effects, require original organization/principal, ModelWrite, immutable exact
source scope, issuance acknowledgement and an existing reconciler reservation.
Keep unknown starts protected without status/list/cancel discovery. Accepted
results bind exact task/workspace/repository/pin/digest and captured original
controller methods. Shared-history eviction cannot replace that authority or
update another job. Reject active/mismatched result handles without invoking
hooks. Runtime exit cannot release unknown Node custody. Internal transfer
success cannot bypass separately scoped Model registration or grant public
plan permission. Both hosts reuse captured cache/session configuration; paths
and callbacks stay private. No native/restart or real-model claim follows.
The ordinary ID-only completion port must refuse source results even when its
caller retains an older ordinary descriptor. Recheck new-task reconciler
acceptance after approval waits, without retiring accepted cleanup authority.
Canonical child cache configuration prevents Node/Worker alias divergence.
Generic ID read/cancel and list refresh must not enter a source controller.
Exclude source/preparing rows before enumeration effects and output. Reject
generic Worker cancellation before touching any source Future: a delayed request
from an older ID owner cannot cancel a later queued source. Original bound
source cancellation, known-empty cleanup and unknown custody remain separate.

## Source acquisition Task and storage lifetime

Protect the original source/workspace/limits, worker/host owner, temporary files
and persisted selected model bytes. Copy passive input and capture trusted
controls before awaits. The internal application port is not public JSON or user
approval. Missing installed-only readiness/session/storage support grants no
installer, SDK fallback or source effect. The existing Model Task entry and
foundation tracker own custody before effects; one unsettled acquisition matches
the worker stage slot. Capacity denial precedes preparation. History rotation,
sibling cancellation/timeouts and worker exit cannot remove uncertain ownership.
Reserve ordinary starts before POST; late publication must still match that
original tracker after terminal-cache rotation. Require direct fresh business
checks at storage invocation and final completion, not an earlier helper return.
Late denial withholds completion while preserving positively known cleanup.

Require actual receipt/hash and sender unlink proof before one-use import through
the existing storage port. Derive the exact trusted repository/pin destination;
reject existing targets, foreign returns, extra/missing data, links, changed
identity or bytes and active serialization. Recheck complete inventory and file
baselines after bounded closed hashing, under original host/business fences.
Only known receiver retirement plus exact original worker settlement can publish
private completion. Repeated captured reads/ACKs may resolve a lost reply, never
repeat source issue, import or unlink. Only the actual job's positively bound
cancelled/failed empty phase authorizes known-empty retirement. Unknown effects
retain actual owners/resources; no adoption, recursive unknown cleanup or credit.

Focused tests include lost replies, held policy/host withdrawal, concurrent polls
and cancellation, protected capacity/history, source-worker exit and corruption
or foreign storage returns. A mandatory actual owned Python producer-to-Node
Task/storage journey uses synthetic bytes. Existing storage remains cooperative;
no native hostile-writer fence, atomic no-replace or crash/restart durability is
claimed. Original actor/plan approval, Model registration, public/actual-host and
model qualification remain separate. Accepted accuracy tests remain closed.

## Captured private Model source jobs

Protect exact source selection, workspace, original worker and retained receiver
custody across submission and asynchronous replies. Require five capabilities on
an already-owned healthy worker and the receiver's original probe functions.
Private class branding and frozen passive request derivation exclude JSON,
getter/proxy/prototype and serialization grants. Fresh business/host fences and
one-use issue exclude held/concurrent replay. An issued reservation repeats
business admission after the inner preparation handoff and carries synchronous
receiver/current-phase guards through credential selection to actual fetch/body
IO. A live worker alone cannot authorize a retired receiver. Unknown issue yields no job handle,
discovery, adoption or resubmission permission.

Only exact accepted task/type/workspace/runtime metadata mints the private handle.
Every private status binds original task/acquisition/handoff/model/pin/manifest;
actual response reads are capped at 64 KiB and fenced across body awaits.
Advisory byte counters cannot certify model completion or cleanup. ACK derives
only from the matched receiver phase. Strict bound cancellation uses a 4 KiB
duplicate-free body, selects only the captured queued Future outside locks and
rechecks the original row/owner before publication and disclosure. Stale replies
and callbacks cannot alter or expose a replacement record. Running cancellation
remains unsupported. Local tests cover malformed/foreign replies, lost starts,
held permission/body reads, cancellation callback races and the actual controlled
producer. Actor/plan permission, product storage and public/host qualification
remain separate; no new provider, installer or native authority is granted.

## Private Node and worker identity binding

Protect the host-prepared roles, original file witnesses and proof secret.
Node bigint facts and full five-field Python facts are different evidence;
never truncate, coerce or adopt a worker identity as local ownership. The private
client captures one already-owned launch and rechecks it around HTTP/body
awaits. Missing worker/capability never starts or installs one. Initial roles
are empty; snapshot reads require the original Task state/selection/phase.
Strict requests contain no path/file list and are stream-bounded to 4 KiB;
responses are stream-bounded to 64 KiB. No registry lock spans file IO.

Capture the custodian before creating the exclusive no-follow 32-byte proof.
Require plain single-link identity, exact bounded bytes, fsync/close and stable
per-API before/after facts. Preserve ctime separately for path/descriptor APIs.
Unknown close retains resource custody and the worker's sole probe slot.
The secret never enters HTTP, arguments, logs, records or provider credentials.
A closed domain-separated sorted-ASCII HMAC binds version, phase, fresh challenge,
task/acquisition/handoff, actual worker incarnation, full role/file facts and
manifest. Node validates schema and timing-safe MAC before metadata observation,
then rechecks its local root/proof identities. Old/wrong challenges, worker
changes, altered roles/proof bytes and unexpected fields deny.

Keep both original file witnesses across receipt, sender cleanup, consumption
and retirement. Same approved bytes at a different inode cannot be adopted.
Allow only the explicit paired link-count/ctime transition. A held probe or
consumer excludes retirement; positively known inventories alone permit removal.
Unknown close/unlink/callback never authorizes retries, adoption or disk credit.
HMAC proves shared secret-file reachability, not native custody or physical
locality. This private protocol grants no original actor/plan authority,
persistent import/registration, durable restart or public/host/parent pass.

## Private Model task custody and acknowledgement

Protect exact source selection, prepared roots, original task ownership and
retained files. Freeze strict transfer input before queueing. Accept opaque UUIDs
and decimal identities, not paths; bind plain canonical namespace ancestors
again when staging captures custody. Trusted Windows long-path spelling must
not relax those checks. Deny malformed/null transfer input, synchronous fallback
and generic Node transfer self-grants before effects. Detach all Model payloads
into bounded passive frozen data before property reads or serialization. Deny
toJSON/accessor/proxy hooks without invoking them; always dispatch the copy.

Require the existing runtime launch token and bound streamed ACK bodies to 4 KiB
with duplicate/unknown-field denial. Return finite safe phases and diagnostics;
exclude paths, callbacks and private owner objects from generic output/logs.
This host authentication is not original actor, plan or provider authority.

The exact original Task owns context and immutable status after worker success.
One receiver observation binds the acquisition, handoff, receipt and witness.
Source cleanup precedes acknowledgement; separate receiver settlement retires
only metadata after the host confirms its own work. Lost replies and concurrent
ACKs read saved/in-progress state, never repeat unlink. Unknown syscall or
cleanup retains custody and capacity. Pruning, task reuse and model unload use
the same predicate. Recheck original record identity after waits and before
publication/disclosure; old generic continuations cannot mutate a private row.
No registry lock spans file IO, and no control lock invokes registry callbacks.

Residual limits: receiver settlement trusts the authenticated host. This protocol
does not qualify a Node consumer, cross-language filesystem locality, persistent
import/registration, hostile native immutability or durable restart. No external
model, app-host, public-tool or parent pass follows from controlled task tests.

## Private paired-link storage handoff

Protect temporary model bytes, recipient namespace and one-use ownership.
Require a trusted host-captured empty canonical same-volume root, stable
ancestors and exact task/nonce/manifest. A private capture marker separates this
authority object from decoded data; it is not authenticated cross-process proof.
Reserve the source handoff before external callbacks/metadata and ACK observation
once, so competing attempts cannot create two recipient inventories.
Scope closure during a held preparation callback must retain original custody;
the final post-callback lifetime check denies new recipient effects.

Exclusive hardlinks refuse occupied names/EXDEV without copy/overwrite fallback.
Only the exact recorded source/receiver pair may change from one to two links;
changed bytes, extra links, foreign entries, altered parents and stale host
custody deny. Close and complete manifest/inode/size/mtime/hash evidence precedes
the minimized receipt. Use lossless decimal identity strings in its root witness.
Receipt/authority mutation, truthy or async observations grant no ACK.

A trusted receiver observation must be copied/bound to the original complete
receipt. Recheck its host and all bytes/identities after callbacks and immediately
before source unlink. Prove the paired two-to-one transition; never remove the
recipient. Unknown or partial native effects retain remaining names and lease
without automatic retry, inferred adoption or quota credit. A stalled observation
retains custody. Cleanup ownership is separate from expired source egress and
does not permit model import/registration or a new transfer.

Residual limits: paired links share mutable bytes. Read-only cooperative custody
is not native immutability, a hostile-writer fence, directory-fsync or restart
proof. This local callback is composed by the private task owner above, not yet
by a Node owner. No external provider/model/native/host/public or parent pass follows.

## Private temporary Model staging

Protect prepared host roots, retained data and task/resource custody. Capture
the manifest/finite limits, reserve a sole staging lease before work and require
plain canonical ancestor identities. Exclusive single-link files and bounded
immutable bytes prevent path takeover, overwrite and unchecked sink growth.
Short writes require exact positive acknowledgement; fsync/confirmed close and
closed manifest/index/EOF/hash verification precede a read-only temporary yield.
Explicit root injection cannot change global cache authority.

Slow metadata must not admit new effects after expiry: currentness brackets
containment and is checked immediately before creation, writes, fsync and yield.
Already-entered filesystem calls retain custody until settlement. Unknown close
is not retried with a reused fd. Cleanup independently proves the complete fixed
owned tree before removing any bytes; foreign/replaced/linked entries, changed
parents and uncertain socket/file settlement retain bytes and the staging lease.
The consumer has no persistent path, publication, registration or recovery grant.

Residual scope: these cooperative-local identity checks are not a native
hostile-writer fence, durable crash/restart ledger or hard filesystem completion
deadline. No existing cache/retained offload tree is adopted, moved or removed.
Private controlled file/transport tests grant no actual external TLS/provider,
model load/quality, host, public effect or parent qualification.

## Private selected-file stream

Capture immutable manifest and finite deadline/request/payload bounds. Reject
non-HTTPS, userinfo, fragments, non443 ports, unapproved exact origins, mixed or
private DNS and redirect loops. Pin TCP to the checked public address while
validating canonical TLS/Host. A redirect grants no authority; no authentication,
cookies, proxy settings or global client state crosses this unauthenticated port.

Check strict currentness, failure/cancel and deadline after callbacks and before
each sink call. Bound reads before writes; exact EOF/hash precedes a receipt.
Keep an independent socket after stdlib response detachment so timers can abort
stalled reads. DNS cannot enqueue after a timed-out unresolved lookup; a stalled
writer and unconfirmed close retain custody. Unknown close grants no recovery.
No path is created/deleted/published here. Staging and current effect/resource
authority remain caller responsibilities, and default SDK behavior is unchanged.
Controlled fixtures prove no actual provider/TLS/model/native outcome or hard
wire-overhead/uninterruptible-completion guarantee.

## Private exact-file Model downloads

Strict manifest presence cannot fall back to an ordinary download when null,
malformed, unpinned, substituted or unsupported. Capture/freeze task data before
readiness; retain the exact manifest with the existing bounded accepted owner.
Require its model/commit/digest/canonical cache handle before local resolution.
An echoed verification marker without the accepted expectation grants nothing.

Bind the SDK cache explicitly and disable implicit provider credentials. Reuse
same-repository snapshot/blob confinement; deny extra files, index escapes or
duplicates and changed size/hash/EOF/path/descriptor facts without deletion,
retry or alias change. Compare Windows path/handle ctime against each API's own
baseline. Ordinary omission and existing format guards remain authoritative.

Residual limits: unauthenticated transfer does not prove public rights.
Declared free space and bounded hashing are not hard transfer quotas or native
custody. Public effect/resource authority, private credentials, later loading
and physical/model outcomes remain pending. Controlled fixtures cannot close
these gaps.

## Paired provider-source preview

An upgrade must not grant old clients new credential-bearing provider access.
Require the persisted `modelSourceRead:true` permission from a newly consented
Desktop plan pairing, or the default-off Managed operator switch and exact
verified plan registration. Malformed values and self-asserted wire/token fields
deny access. Capture trusted capability values; configuration mutation cannot
upgrade an already pending pairing. Keep previous client operations available.
Use a separate live HTTP read fence on Desktop. Recheck it synchronously after
each policy await, immediately before owner/SDK/key/request access and egress.
Nested microtasks and held authorization must not admit late provider work after
withdrawal or disconnect. Accepted business work keeps its original lifecycle.

`models.preview-source` adds a credential-bearing provider-read and outward
metadata boundary. Only a current plan-review client with current workspace,
model-read and provider-credential-use permission may enter it. Capture and
freeze exact request/actor/client/organization/workspace/host references before
awaits; replacement or retirement denies before provider work or disclosure.
The source adapter receives trusted copied currentness/policy callbacks, checks
before SDK/credential access and every provider request/page, and refuses late
or changed ownership. Its one-active-attempt guard remains through real settlement.
The public4second budget stays below retained5second Desktop/SDK and12second
Managed route guards; no existing deadline is increased. Separate lazy provider
composition cannot initialize active Model/runtime/file/task owners. Fixed safe
errors replace adapter failures, and credential/card/config/raw/private fields
are excluded. Finite host/API/SDK decoders verify target and recompute the hash
of normalized metadata; a digest mismatch or false readiness/approval claim
refuses. Source hashes and licensing remain declared, not verified local bytes,
rights, complete/loadable formats or model quality. Native pairing copy lists
source/key-use permission and retains separate approval for downloads and runs.
Rollback removes the source operation/tool while preserving ordinary metadata,
saved credentials, histories and all effect/resource guards. Controlled SDK,
reader and transport fixtures do not grant live provider/model/host or parent
qualification; those genuine I7 obligations remain pending.

## Private Model source inspection

Protect saved provider credentials, private card/config/error text and host
resources. The configured provider and secure credential owner remain trusted;
repository metadata, links, file names, hashes and license claims are untrusted.
Validate/copy the repository and optional exact pin before dependency/credential
awaits. Reuse the existing official SDK; no arbitrary host, supplier, URL or
runtime initializer is introduced. Restrict every credential-bearing fetch to
the captured HTTPS Hugging Face info/tree endpoint and current confirmed commit.
Deny redirects, foreign or changed-target pagination, duplicate/unsafe paths,
substituted identity/revision, oversized/incomplete manifests and digest confusion.
Bound one active attempt, five requests,256 rows,512KiB per response,2MiB total,20seconds and64 selected
files under the existing20GiB default. Abort/discard late I/O; late dependency or
credential completion cannot begin another request. Unsettled timed-out dependencies
retain their slot, preventing overlapping replacement work. Fixed errors and import
diagnostics omit private failure text. Licensing stays provider-declared/unknown,
including non-open declarations; this grants no rights or automatic term consent.
Controlled installed-SDK fixtures cover the boundary without real provider or
model calls. No downloaded-byte integrity, live provider, runtime, host, Headless
effect or parent qualification is supplied. Rollback removes the optional port
without weakening ordinary downloads or erasing saved metadata/history.

## Exact Model acquisition source prerequisite

The existing download lifecycle accepts an optional exact repository commit.
Both paths require the same current worker's versioned exact-revision capability
before task dispatch. Capture the target across that await; deny absent support
or replaced ownership before acquisition, rather than waiting for completion.
Reject floating/malformed pins and copy pinned targets before awaited dispatch.
Pass the same revision to cache lookup and network acquisition; confirm the
exact host-owned repository snapshot and require the matching model/revision
at completion before registration. An older worker that omits confirmation must
fail. Substituted cache/transfer results preserve retained data, deny without
hidden retries or deletion and cannot alter ordinary unpinned aliases. Keep
existing byte/file/format/resource, worker authentication and ownership guards.
This component grants no new Headless effect, provider authority, immutable
weight proof, license rights, model readiness or quality. Exact approved supply
inspection, task approval/status and actual-host/model qualification remain.

## Paired recorded-model reads

`models.inventory` and `models.record` add an outward metadata boundary through
the existing paired plan-review connection and one finite MCP domain tool.
Protect credentials/private model fields, tenant/workspace/actor identity and
runtime resources. Deny ordinary client purposes, missing ModelRead, retargeted
requests/actors, revoked or asynchronous currentness, false readiness, private
reply fields, foreign records and oversized/duplicate pages. Capture targets
before awaits and recheck current permission at lazy composition, storage and
egress. Pin the organization facade to a concrete document partition, disable
discovery and supply no feature/runtime/provider/task ports. Independently
decode exact bounded replies in the host, Managed API and SDK. Existing TLS,
credential, transport-byte and tool-count limits remain. Controlled fixtures
prove these local paths; actual-app, model execution, supplier/license and
parent qualification require separate evidence. Rollback removes public reads
without weakening the private owner or changing records/history.

## Private recorded-model metadata preparation

Security-relevant metadata preparation protects model paths, cards, arbitrary
metadata, credentials, workspace/actor identity and runtime resources. The private
owner has only organization-scoped recorded metadata ports. Requests are copied
and decoded against finite selector schemas; results independently validate exact
workspace/record identity, timestamps, enums, counts and numeric fields. Unknown
or private result fields, accessors, duplicate records, invalid cursors and false
readiness/supply assertions deny. Current principal/organization/workspace and
policy are checked around asynchronous reads and before return. A captured
synchronous liveness/actor fence is checked at each read/return handoff after an
awaited gate, including nested-microtask retirement. Later caller or callback
mutation cannot retarget a request. Adapter Proxies, including list containers,
rows, arrays and selected nested tags, are rejected before owner reflection.
Trusted producer Promise resolution remains outside that reflection boundary.
Selected data descriptors are copied
without reading private path/card/metadata fields. Inventory disables discovery
and shared storage; absent recorded-only point support has no legacy fallback.
Malformed/foreign adapter data and failures expose no partial record or raw error.
No runtime, provider, task, filesystem or write port exists in this component.
It cannot verify model supply or compatibility from a saved label or timestamp.
Public host/MCP binding, pinned acquisition, training/generation, physical profile
qualification and parent/final review remain separate. Reverting this unused
helper grants no new permission and preserves saved data and existing controls.

## Recorded model inventory continuation

Registry pagination captures the existing normalized workspace, filters, tags,
cursor, page bounds and discovery flags before document or discovery awaits.
Caller mutation after a read starts cannot change that scope or enable discovery.
The first omitted record is included in the next page, in the current filtered
inventory. Missing, removed, foreign and ambiguous cursor membership denies with
a fixed message that contains no cursor or private record value. Reads preserve
saved bytes. Default and maximum page bounds remain the existing contract values.
Each call reads a fresh inventory; this is not a snapshot across page requests.
Ordinary supported discovery behavior remains separate from recorded-only reads.
The exact Model check covers actual disposable registries, request mutation,
filtered traversal, denial, bounds and related legacy metadata flows. New fixtures
remove only their own verified temporary directory. These observations cannot
qualify a public Model tool, supplier, download, runtime or parent increment.
Rollback must retain cursor refusal and captured-query isolation.

## Local runtime startup ownership

The host must not infer runtime ownership from healthy HTTP or possession of a
client bearer. Managed foundations skip all pre-spawn HTTP. The trusted worker
binds one non-reusable loopback socket itself, verifies Windows exclusive
ownership, and emits a fresh nonce-correlated bounded private stdout proof only
after Uvicorn listens on the exact endpoint. The exact current child and startup
must supply proof before any runtime HTTP. Stop/failure/exit retire the launch;
fetch, body parsing and asynchronous download continuation retain the same launch.
No caller option may downgrade the managed foundation to generic attachment.

A foreign healthy listener winning the port handoff causes owned startup to
fail before HTTP. Wrong/stale/oversized/incomplete or stderr frames do not grant
authority. Raw frames, nonces, tokens and environment values stay out of public
diagnostics. This is startup ownership under trusted-worker and exclusive-bind
assumptions, not ongoing mutual authentication after unobserved worker exit.
Native retirement and unknown task/process custody remain independent controls.

## Passive Context question preparation

The existing Context Browser also has a private admitted query owner. Trusted
host composition must bind original saved/source/model facts and current client/
plan/artifact/model authority; the interface itself grants no public permission.
It uses a strict primary-local saved-byte reader and installed model resolver,
reserving bounded state before either. Runtime ACK and durable accept are distinct
from outward disclosure. Only original-source-checked numeric citation summaries
remain in application history. Raw question/excerpt/path/model data cannot enter
plans, status or window context through this component. Existing runtime custody
retirement is separately observed, never inferred from task completion. This private
component alone grants no public plan or SDK authority. The separate public query
boundary below applies; window display and physical/parent qualification remain pending.

One fixed plan-review read accepts transient question text and a saved RAG
reference under current actor/client/workspace/artifact/model policy. Synchronous
hashing removes question text from the application's async metadata frame and
persistence dependency. Recorded input compilation checks original saved lineage,
source freshness and model identity, including same-ID/timestamp substitutions.
Fixed bounds preserve existing request/shared guards. API and SDK validate the
exact local question hash and reject private/unknown output fields. No question
record, runtime initialization, source-byte read, new task or egress grant follows.
Metadata fixtures and schema/catalog updates remain separate from query execution,
physical resources, actual app-host journeys and parent qualification.

## Context window presentation

The fixed saved-Context/task selectors reuse existing separate window consent,
artifact-read, document and lease/publication fences in both hosts. A full saved
reference must match committed Context lineage. A task must have exact accepted
same-host/actor point and plan indexes before any cached owner observation.
Display cannot construct a lazy Context feature or grant a new business task or
save. Accepted-task observation retains owned output validation and existing
worker recovery under its original lifecycle. Fixed bounded summaries exclude source/query text, vectors,
paths and untrusted names. Selector/actor copies survive caller mutation.
Revocation retires fresh display/context and preserves independent Context work.
Synthetic structured-owner, delivery and DOM checks remain distinct from public
queries, actual app-host, physical retrieval/resources and parent qualification.

## Data window presentation

The Data instruction-isolation regressions run adversarial CSV text through the
actual provided-row worker and the approved input compiler. Selected text stays
data; unselected action/destination/system fields cannot change the recipe or
output root. Generation, model readiness, network connection and process launch
are denied by test spies and must have zero calls. Extra request authority fails
before source lookup. These deterministic feature checks use no model inference
and do not grant comprehensive roadmap qualification.

Security impact: security-relevant. Protected assets are saved source/version
metadata, transient task identity and current window consent. The fixed Data
intents accept exact opaque references, not paths, provider coordinates, data
rows or execution callbacks. Workspace and artifact-read authorization apply
before and after resource reads and at the existing display/context egress.

A task point-index must agree with its durable accepted owner and plan index,
organization, workspace, principal and host before any lazy processor access.
Reserved, issued, unknown and foreign tasks have no presentation authority.
Only display may cross the original client boundary under separate consent;
execution/status/review/save routes still require the original plan client.
Interactive details contain fixed text, finite state and bounded counts. The
connector context contains only view and exact identifiers. Revocation retires
delivery and context while preserving independently authorized Data work.

Focused tests cover strict schemas, stale or foreign lineage/version selection,
permission withdrawal, accepted-task proof before lazy access, review arrival
during a status read, replay and lease retirement. Packaged Desktop and managed
browser journeys cover the actual separately consented handoff. These checks do
not establish provider transfer, model quality or native worker/offload cleanup.

Authority: [ADR-0047](../adr/ADR-0047-headless-system-builder-delegation.md).
Scope: the approved desktop connector, shared authoring and receipt boundaries,
revocable window presentation, managed parity, and passive plan discovery. This is a design
review; the first contract alone does not qualify any live host.

## Approved provider source registration

The result-review query first proves the exact durable accepted task/actor/client/
host association and current artifact read permission. It exposes finite counts,
reasons and report/policy fingerprints, never rows, samples or paths. Strict host
and transport decoders reject foreign tasks, extra fields, getters and impossible
counts. Discovery cannot warm the processor or approve a result.

The opt-in v5 result-save step grants only the exact accepted task, quality report
and safe output name. Both app channels disclose immutable local saving with no
model calls or outside publication. Current plan revision/order, actor/client,
workspace role, artifact write permission and deadline are checked at reserve,
issue and final metadata commit. A private source/report/name digest excludes
only the owner's transient save-availability flag. A task-unique issue record
prevents competing plans from saving the same prepared result.

Artifact materialization stays outside retrying transactions. Version metadata
and the private causal receipt commit together. Unknown issue or commit retains
evidence and cannot admit another attempt. Lost commit acknowledgement allows one
read of the exact private save identity and source digest, never publication retry
or ordinary-version adoption. An already committed business result survives reply
loss; current authority independently gates disclosure. The ordinary approval
performer rechecks issued/unconfirmed ownership inside its task queue. Native
cleanup and stop proof remain separate; a metadata receipt cannot retire staging.

Explicit provided-column mapping is separate from legacy task `inputField`.
TS and Python require two distinct bounded columns, provided mode and omitted
context. Missing selected text cannot fall back to canonical aliases or unrelated
context. The mapping is retained in the admitted recipe/digest and immutable
lineage. It adds no generation, source format, destination or lifecycle authority.

The finite Data status read is restricted to plan-review registrations and the
current workspace artifact read policy. Desktop and Managed hosts recheck the
exact principal, organization, workspace and grant around the owning task read.
Foreign task records, revoked authority and missing access do not return task
metadata. Discovery does not enumerate tasks or initialize the Data feature.
Transport egress validates the exact task and finite state and count fields.
Extra source metadata, counter overflow, mismatched IDs and private diagnostics
fail closed. SDK tools are available only in plan-review mode. Synthetic host,
route and SDK checks do not qualify the complete live two-host Data journey.

Dataset metadata and comparison share this purpose-specific Data read boundary.
The application uses at most 16 exact sequential version point reads under the
existing workspace authorization. It verifies organization, workspace, version
and dataset ownership around each read. Duplicate or oversized requests fail
before storage. Missing or foreign records cannot become a partial reply.
The query never lists the organization or dataset history. Replies contain
bounded numeric facts and exact digests, with no source keys, private recipes or
documentation. Comparison uses the existing two-point, same-dataset owner.
Current authority is checked after each read and
before transport egress. Shared passive decoders reject extra fields, incorrect
targets, invalid ordering and inconsistent known split subtotals. These reads authorize
neither data generation, content export nor dataset publication.

The preliminary dataset input compiler accepts only passive local source
references and a provided-row recipe. Current trusted host, principal,
organization, workspace and artifact authority surround the exact point reads.
Completed task outputs must match their immutable snapshot identity, digest,
media type, size and private storage key. Duplicate sources, stale revisions,
unsupported formats and oversized inputs deny before a command is returned.
The preview exposes no filename, path, storage key or content, and describes
local file licensing as unknown. The private command preserves workspace
quality policy and requires output review. No model, runtime, provider,
publication is admitted by this helper. The plan-review-only
`data.preview-dataset-preparation` read exposes only the strictly reconstructed
matching preview. Both hosts check current artifact authority around the compiler
and before reply. Transport decoders reject private commands and extra fields,
changed source order, recipe, split, quality and effect limits. Discovery does not
initialize the compiler or runtime. A source-not-ready failure carries no private
diagnostics. This is metadata admission only; execution must still verify current
source bytes and approval.

The private local provided-row processing entry receives trusted admission
callbacks outside serialized request data. Its issuer must atomically bind the
exact plan, actor, sources and host-issued task ID; the method supplies no issuer
or public dispatch. Current authority surrounds exact source reads. Bounded owned
bytes, format, media, digest and local binding checks precede acknowledged issue.
General readiness may activate a runtime, so this path delays readiness until
that issuance. Final lifecycle fences prevent dispatch after host shutdown.
Local output and required quality review preserve existing policy. External
fallback, document parsing and model generation cannot enter this profile.
Unknown starts never authorize task lookup/cancellation or automatic retry.
Retained staging stays counted, including cleanup failures, until owned runtime
stop proof and confirmed retirement. Lost authority alone proves no worker exit.

Plan-review clients can propose one immutable Hugging Face source selected for
that client in the app. The version 3 preview declares required provider reads.
Both human decision channels display use of the saved provider access. The
proposal carries opaque task and file references, with no credential or private
provider path. The host reads the stored selection to resolve the source.

The plan owner checks current workspace permission, principal, organization,
client registration, approval revision, step order, selection and deadline.
Provider verification runs before publication. The commit transaction includes
the artifact catalog and backing, source snapshot, finalized task and this
plan step's private effect receipt. The synchronous commit fence also checks
source expiry and connection authority. The provider effect has a separate
namespace and key family. Replays verify this exact stored effect and source
with current permission and approval. An ordinary app import supplies no plan
receipt. Interrupted commits roll back all rows. An uncertain reply requires
an exact retry under current authority. No recovery adopts another plan's save.

The existing read, frame, queue, route and context bounds still apply. The effect
registers a remote source and its license declaration. Dataset localization,
preparation, publication and full native/browser Data journeys retain their
separate authority and qualification requirements.


The build-plan capability request uses the existing authenticated read
transport for one exact workspace. The desktop checks the current paired
editing grant and the application policy. The managed host checks the same
workspace permissions used by its existing editing operations. A reply lists
only eligible operations from the fixed saved-system catalog. Both hosts
check the shared edit scope again just before returning any action. The
reply leaves plan approval separate. Preview only reads scoped templates and
revisions. The audit log excludes proposed content.

The [presentation authority decision](../adr/ADR-0048-revocable-window-presentation-authority.md)
defines the new in-memory reservation, exact retry, and runtime bounds. Reject
agent self-acceptance, another interactive document, replaced workspaces,
incomplete revoke targets, expired leases and changed retry input. Recheck
current policy and document ownership after a held asynchronous check. The
reservation service owns only presentation state. It stores finite identifiers
and starts no runtime or provider. Actual renderer, transport, and native
window evidence still need their own checks.

| Protected asset | Failure to prevent | Owning control and required evidence |
| --- | --- | --- |
| Workspace identity and saved systems | A tool claims a foreign principal, client or workspace; membership changes after pairing. | Host-derived identity and current application checks on every operation, including reads and replay. Test missing, expired, revoked and wrong-scope grants with synthetic records. |
| Credentials and host boundary | A web page or unrelated client reaches the loopback listener. | Desktop owns binding to a literal loopback address and rejects other Host and Origin values. Explicit trusted pairing, one-use codes, bounded attempts and request sizes, authenticate each request and store credentials through the existing secure boundary. Test admission, expiry, shutdown and sanitized failures. |
| Immutable revisions and human drafts | A stale edit commits or a background refresh advances the draft's save base. | Application owns revision checks, preview has no side effect, drafts have immutable bases and refetch is scoped and fenced. Test stale writes, delayed replies, rollback and retention of local edits. |
| Retry receipts and committed events | A retry repeats a write or replays data after access is lost. | Current authorization precedes result lookup; business writes, receipts and event metadata share a transaction where supported. Cap retention, replay and polling; test commit, rollback, reconnect, restart and permission loss. |
| Window and live context | An agent grants itself control or a delayed update takes effect after revoke. | Loopback holds a host-verified paired registration. Only the owned interactive main frame can activate the lease. Fixed commands use saved IDs and application permission checks. Close the local fence before IPC and recheck the exact lease before sending context. Test explicit accept, revoke, wrong window, late delivery and disconnect. |
| Diagnostic and user content | Tool output supplies instructions, credentials or private drafts. | Treat all returned content as data. Do not expose secrets or raw internal diagnostics. Require fixed failure codes, bounded projections and content-free evidence. |
| Audit saturation or disclosure | A paired client submits private data or generates enough actions to slow local revoke. | The desktop sends fixed event labels and exact opaque window, request, and presentation identifiers to the existing security audit port. The event excludes display text, request keys, lease IDs, credentials, intent payloads and raw errors. At most 128 events wait behind one write. Up to 4,096 events per organization persist with a 2 KiB limit per record and an atomic count. The capped store preserves earlier entries and stops admitting new ones. Audit is best effort and its failure cannot affect window control or business outcomes. |
| Native window admission | A background or runtime client tries to open a second main document or use its controls. A minimized native window may still report a visible renderer. | The File menu opens one additional main window from an owned current window. Newly loaded frames get separate exact window and document identities. Native hide and minimize retire the affected authority and prevent hidden IPC admission. Restore requires a fresh document registration and consent. Test isolation from other windows and continued backend access. |
| Desktop takeover rollback | A revoked or queued grant creates a new attachment after the owner turns off window takeover, or shutting down presentation cancels unrelated work. | A fixed native File action requires a focused owned main window. The host retires exact document attempts, ends delivery and context work, and closes present-only admission for that process. Existing read, edit and approved conversation authority stays under its separate current checks. Test pending pairing, active grants and persisted work. |

The initial decoder accepts only known versioned read operations, a canonical
host incarnation and explicit resource targets. It rejects extra fields and
uses fixed failure codes. It operates on already bounded decoded data; a future
transport must enforce frame size, duplicate-field policy, identity and rate
limits before it dispatches any request. A well-formed request is never a
grant. The internal desktop dispatcher requires a grant returned by its
trusted caller and checks local identity, exact scope, current policy and
host shutdown state. It returns selected workspace, template and saved-system
metadata only. The internal credential adapter stores an organization-scoped
registry with at most 32 registrations. A pairing code has 256 random bits,
expires after two minutes, and is consumed after one completion or five
attempts. Bearer credentials have 256 random bits and expire after seven
days. Only domain-separated digests persist. The client ID is independent of
the digest, and remains stable while the same credential reconnects after a
desktop restart. Revoke removes the exact registration; it does not remove
any retry records. Unexpected persistence content or unavailable storage
denies admission. The test uses an isolated local SQLite database and no
actual user credential.

The authoring grant requires a new pairing with a separate native editing
confirmation. Older records and the original workspace-only request grant
read access only. The trusted pairing flow checks current workspace read and
write authority before issuing and exchanging an editing code. A pending
revoke fences in-flight grants immediately; an uncertain registry update
keeps that client denied until the host rereads saved state after restart.
The grant excludes all window control and privileged operations. The authoring
transport and its Settings entry point are wired separately.

The separately tested transport binds an OS-assigned port to literal
`127.0.0.1` and accepts only exact Host, no Origin or forwarding headers,
and POST to its two fixed paths. It accepts up to 8 KiB of compact UTF-8 JSON
and rejects non-round-tripping framing, including duplicate fields. Read
requires a verified bearer. Pairing completion can consume only a code
already issued by the interactive authority; it cannot begin pairing.
The caps are 16 connections, eight concurrent admitted requests, 128
admissions per one-second window, 8 KiB of headers, 128 KiB of response,
and a five-second I/O and shutdown wait. Shutdown fences new calls, closes
owned sockets and waits for admitted work; timeout is not proof of cleanup.
Desktop Settings starts the listener only after native confirmation from an
owned foreground window. Pairing validates the exact workspace and confirms
its current label and ID; the native dialog alone shows the code. The app
rechecks the exact foreground window and main frame during interactive
admission. Both start prompts tell the user that existing authorized clients
can reconnect once the shared listener starts. The preload
returns fixed outcomes and projects only the connector address and bounded
client metadata. Restart leaves the listener off; existing authorized clients
can reconnect after an explicit start with no new pairing. Closing the desktop
retires the listener before persistence. This does not grant write or window
control, or qualify packaged-host MCP delivery.

The internal edit decoder admits only exact add, configure, connect, move and
remove operations on a batch of 1–24 edits. It captures passive input before
parsing and binds the host incarnation, workspace, system, record revision and
composition revision. Apply additionally requires a preview digest and an
idempotency key. This shape check grants no permission; workspace access,
asset/configuration/placement policy and atomic writes remain application
responsibilities. No connector write operation is enabled by the decoder.
Asset versions are literal identifier values, including prerelease or build
metadata. Floating aliases, ranges and path forms are unavailable. The
application still has to resolve the exact version in the granted workspace.
The desktop admits up to four concurrent management operations. It fences and
drains them along with socket work before releasing persistence; a timed-out
drain remains pending for an explicit retry.

The stdio MCP adapter accepts a literal loopback HTTPS address, its current
certificate fingerprint, and a credential only from its trusted launcher.
The desktop makes a new in-memory certificate at listener startup. Native
pairing and Settings display the fingerprint. The adapter releases no HTTP
bytes until the same TLS socket proves possession of the pinned key. A stale
port or untrusted replacement listener receives no credential. It exposes
five strict read tools and cannot
receive a URL, credential, or arbitrary command through them. It uses no HTTP
proxy or redirect, limits four active forwards, limits each to five seconds
and 128 KiB of result, and validates fixed result fields before returning
them. The SDK bounds its stdio read buffer to 16 KiB; the adapter caps eight
unanswered requests, four pending writes and 256 KiB per response. It closes
on overflow. Incoming responses and unused notifications are discarded. An
initialization notification is admitted once and cancellation is bounded by
outstanding request IDs and actual response progress. The desktop tracks raw
sockets through TLS negotiation and destroys them on listener shutdown.
The in-memory pin protects against a different local listener,
not compromise of the app, trusted launcher or OS account. Client secret
enrollment, packaged host and managed delivery need separate qualification.

Managed parity must recheck existing OIDC, membership and row-security
authority, including for streams, receipts and worker replay. Neither synthetic
tests nor localhost timing qualify production deployment. Compromise of the OS
account or trusted host remains outside the protection claim. Revocation cannot
recall context already delivered. Rollback disables the connector and
presentation routes, invalidates their grants and preserves committed data,
ordinary UI access and evidence.
The read-only plan preview uses the shared proposal parser to validate the
ordered steps and exact host and workspace scope. The parser derives the
effects from the allowed operations and rejects additional authority data.
The preview fingerprint supports comparison. The application decision policy
requires the exact proposal, current revision, unexpired deadline and
host-verified human identity for the proposal's organization and workspace.
Whole-plan approval covers the bounded list. Individual approval can add only
the next step. A closed or revoked decision cannot be reopened. The host
must bind each channel to the same owned transaction and recheck the actor
and deadline before commit. This policy has no execution entry point.
The structured review repository uses the platform transaction owner and verifies
the stored proposal on every use. The organization, workspace, principal, agent
registration, host session and plan fingerprint select one record. Competing
decisions update the exact current revision. A proposal can receive decisions for
15 minutes. An exact retry preserves its first deadline. Each registered client
and workspace uses the existing maximum count for retained headless records.
The repository requires the host to authorize the operation in the transaction
and checks that the request remains current at commit. Desktop and managed hosts
must still bind this repository to verified approval channels.
The step execution adapter rechecks the exact decision revision and reads the
operation from the saved proposal. It requires an approved step and matching
operation receipts for all earlier steps. The receipt key binds the host,
proposal and step number. An ordinary save cannot satisfy that check. A new
effect and a change to the approval both update the same private fence under
their owned transaction. A fence conflict or an expired actor rolls back the
effect. Saved changes and their receipts still commit together. The pinned
desktop connector uses this adapter. The request selects a proposal and step
by reference. Only the verified plan record supplies the operation and input.
The connector sends a successful result while the desktop transaction owner
still holds the exact current approval. A decision withdrawn before the reply
withholds the result. The already committed effect remains in the journal.
The portable desktop client forwards only the step reference. It validates
the exact receipt and reports an uncertain reply without issuing a second
request. Managed execution uses its own current approval and delivery checks.
The approval list contains at most 32 live proposal references for one
app user, workspace and host session. Listing requires current access to
that exact scope. The index and review record share the owned transaction.
The list omits expired requests and removes cancelled, denied and revoked
requests. The durable review record keeps the outcome and original deadline.
The desktop approval service takes the human channel and current caller from
the trusted host adapter. It derives organization and principal from the
local profile. Opening or deciding a proposal checks the matching live
plan-review registration and workspace membership under the transaction.
The service uses the same live registry as the connector. Its requester
check detects revocation or expiry before commit and when returning results.
The desktop approval bridge accepts fixed messages from a trusted current
window. Popup and chat use separate open, dismiss and decision messages.
The native handler fixes the approval channel. The request body and chat
text cannot choose it. A decision requires the exact view issued to that
window and channel. The view binds workspace, requester, plan fingerprint
and displayed revision. The bridge checks the canonical fingerprint before
sending the view. Only a successful reply issues a one-use view ID.
Reopening retires the previous ID for that channel. Closing a view retires
its exact ID. A decision from either channel advances the same durable
revision, so a stale view in the other channel cannot overwrite it.

Desktop attaches the bridge in its focused, visible, owned main window.
Settings offers a popup and an approval conversation for the selected
workspace. Both show the exact saved-system effects and require an explicit
choice. Closing a view or switching workspaces discards late replies and
asks the native handler to retire that view. When main processes retirement,
an uncommitted decision loses its view authority. A committed decision
remains in the saved plan. Preload exposes only the fixed operations and
bounded results.
Desktop plan-review credentials use a distinct pairing mode. A current
registration can request plan review only when the host provides that
capability. It carries no direct editing, conversation or window-control
grant. The desktop host keeps the mode unavailable until it wires the plan
route and its policy.
The optional desktop plan-review route accepts only proposal submission and
status reads with the dedicated grant. It rechecks the registered client and
workspace before dispatch and checks both current authority and the plan
deadline before sending a successful result. It bounds the body and validates
the exact status result. Agent requests cannot carry a decision or use the
existing edit routes with this grant. The desktop composition binds the
route to the current app policy and platform transaction. New proposals
resolve exact immutable saved sources inside the owned write. An authorized
retry can read its original proposal even after a source changes. Later
execution still needs a current revision check. Desktop startup connects the
route and app approval service only when it has the platform transaction owner.
The Desktop MCP plan-review mode uses the pinned connector to submit and
check plans and run the next approved step. Direct editing, conversation
sending, and window control require a separate grant. The Desktop host
checks the dedicated registration, exact proposal and current workspace
policy. Its SQLite owner serializes the successful reply with current
approval and workspace access.

The managed host optionally accepts proposals and reads their status through
a third exact issuer-verified OIDC client registration. Startup rejects
duplicate identifiers. The server recognizes the configured client from
the verified token's signed client ID or authorized party before applying
organization policy. That client is confined to exact headless read,
plan-review and plan-step routes even when the signed token omits the
access-token type. Plan requests still require an unambiguous typed access
token.
Ordinary edit, approval, and window routes do not
accept this credential even when its user has a writer role. The authoring and
browser registrations cannot stage a proposal for the plan client.
The managed plan-review route accepts only a bounded passive proposal or
fingerprint. The owning transaction rechecks
organization membership, the active workspace and exact saved revisions
before inserting a proposal. The result contains only the exact fingerprint,
approval progress and expiration. Proposal submission cannot record a human
decision or execute a change.

The managed plan-step route accepts the exact plan fingerprint, approval
revision and next step number. It uses only the saved operation. The
owning transaction saves the change and its retry receipt together. Before
sending a successful reply, PostgreSQL holds point-read locks on the
permission and approval records. The server sends at most one reply for
that request. A failed or withdrawn reply does not authorize a new key.

The managed browser has separate fixed approval routes for its popup and
signed-in approval chat. Both require the configured HTTPS origin, a
verified browser registration, and a live proof tied to the exact browser
document and credential. The route fixes the channel internally. Text from
the chat client or model has no approval authority. The plan transaction
checks the organization, signed-in principal, active workspace, and
current membership.

Each browser document can hold one open approval view per channel. The
global limit of 32 views covers both channels. A view binds the exact
channel, requesting client, plan fingerprint and displayed revision. A
decision consumes its view once. Reopening or closing that view, losing
document access, expiry, or a change to the saved revision denies a late
decision. Both routes use the same saved approval and its revision. A
decision in one channel can retire a stale choice in the other. The
browser routes carry no operation payload to execute.
The internal operation store partitions receipts by verified organization and
hashes the complete principal, client, workspace, operation and key scope.
Receipts hold a fingerprint and the minimum saved revision reference; change
entries hold only workspace-scoped system and revision identifiers and a
sequence. The store checks the host's synchronous authorization fence
around its transaction and replays. The application must separately check
current resource authority before lookup and before any response leaves the
host. After result expiry the retained key stops another write; capacity
exhaustion and unknown outcomes require reconciliation.
The optional authoring route uses the same pinned literal loopback listener
and frame limits. It accepts only the finite authoring contract and requires
an explicit writer grant for the exact workspace. Before the response, it
rechecks current registration and its synchronous grant fence. The response
admits only fixed errors, bounded preview consequences, and saved revision
references. This adapter does not activate the authoring route by itself.
Desktop authoring rechecks the existing organization policy and saved
workspace status inside the owning SQLite transaction, using the same
platform and organization views as the application. This prevents an earlier
authorization result from surviving a workspace or membership change that
commits first. The outer admission and response still check live policy.

The read-only saved-system feed authenticates opaque cursor tags with a private
host-incarnation key. Tags bind the organization, workspace, registered client
and sequence. A cursor is never authority: snapshot and replay recheck the
current paired grant and workspace policy before returning data. Cross-scope,
old-host or retired cursors require a new snapshot. Results are bounded saved
references and status; the feed never carries draft data, secrets or UI state.

The managed saved-state polling routes require the current OIDC bearer and
verified organization context. They use existing workspace authorization before
and after reading saved data, check token lifetime again before the response,
and bind signed cursors to the current principal, organization, workspace and
worker. The exact routes accept up to 1 KiB of compact JSON and at most 16
active requests per worker after authentication. Request-body reads have a
five-second limit. Responses are at most 128 KiB
and must not be cached. The transport has no authority to request window
context or send presentation actions. The stream uses the same authorized replay
read for each page, one read at a time. It closes after 15 seconds, any loss of
authority, disconnect, shutdown, or backpressure. Up to eight streams share the
16-request cap. Events are bounded to 32 KiB and sent at most every 500 ms.
An out-of-scope cursor returns a fixed resynchronization event and ends the stream.
Browser and cross-worker delivery qualification remain separate.
The snapshot reads only indexed active summaries scoped to one workspace and
applies a 129-row SQL cap. Passive route and workspace checks retain the same
policy. Success adds no audit row. Failed authorization uses one content-free
count sample per minute per worker, with one pending log write at most.

The managed OIDC verifier supplies the optional access-token client identifier
only after verifying the signed issuer, audience and typed access token. It
checks the credential's exact lifetime and accepts a bounded claim. A caller's
headers, payload and scope names cannot supply this identity. The identifier
stays in server authorization context. It grants no feature permission by
itself, and browser document ownership requires separate evidence.

The thin client treats saved-state checkpoints as bounded passive data and
keeps credentials and cursors out of URLs. The same tab and connection
ownership guards both the notification and the data reads it starts.
Late results after hide, detachment, resync or replacement do not update
the view. An authoritative list that omits an open system preserves the
existing on-screen copy and does not enable saves or builds against it.

The managed headless client policy requires distinct configured registrations
for agent and interactive browser requests. It refuses caller-declared
roles, missing or ambiguous organization selection, mismatched principals
and expired bindings. Client classification only identifies the credential's
purpose. Operations still require current application policy, and the
target document must hold separate user consent before it can show agent work.

The managed stdio adapter uses the configured exact HTTPS origin, organization
and workspace. A tool cannot choose its own destination or credentials.
The adapter verifies the server certificate, uses fixed paths, refuses
redirects and retains the request and result bounds. It treats a missing
reply from a write as unconfirmed. Desktop certificate pinning still applies
when the adapter runs in desktop mode.

The browser document registry binds the exact host, workspace, authenticated
principal, verified browser bearer and random document proof. The verifier
compares per-verifier keyed digests in constant time. It keeps the comparison
private to the server and excludes the digest from the authentication context
that downstream code can serialize. A second valid bearer from the same client
cannot renew or retire the document. The registry bounds document slots and
policy reads. Expiry, loss of workspace access and explicit retirement end the
document's authority. A replacement worker requires a fresh registration and
consent.

Managed consent uses the same exact-window request and lease rules as desktop.
An admitted agent request can target only the same principal and organization
in an authorized workspace. The browser must prove ownership of its own
document to observe, grant, activate or revoke. A request-scoped fence stops
held authorization from creating a prompt or changing a lease after the
request retires. The admitted attempt uses the registration lifetime across
individual calls. This composition does not consume or send presentation
content.

The browser consent route is disabled until a managed operator supplies an
exact HTTPS frontend origin. Browser same-origin fetch metadata and exact
origin are additional transport checks. OIDC, organization membership,
workspace permissions and document proof establish caller authority.
Document proof travels by header after registration, and the route applies
strict JSON, request size, deadline and concurrency limits. An expired
request cannot return a consent response. Results must match the exact host,
requested workspace or browser document, and requested attempt or lease.
Desktop context challenges are excluded from this consent-only path. The server retires the route and
its document authority before draining its persistence.

The thin client keeps the short-lived document proof in one page instance.
It sends the proof only to the fixed same-origin consent route and keeps it
out of durable storage and the URL. The local controller retires consent
before waiting for a revoke response. Credential changes, page exit, tab
visibility and workspace selection fence late responses. The UI sends a
best-effort retirement using the original credential when it remains current.
Temporary registration capacity is reported separately from access denial.
The browser retries transient responses with one outstanding registration and
capped backoff. A dormant document remains detached until the page returns.
Passive observations go through a separate exact route and the same membership
and workspace policies. Only that read-only route uses the bounded denial
sampler and omits successful audit records. Consent changes keep standard audit.

The managed stdio consent tools use a distinct opt-in and a fixed agent route
with the same OIDC and current workspace policy. Each connector process sends
one random session reference. The server derives the prompt's public session
ID from a private, process-local key so the prompt cannot disclose the request
reference. Browser credentials cannot initiate requests. The agent cannot
accept consent. Each successful reply must match the exact requested host,
workspace and window or attempt. The host checks the current public session,
task and exact lease. The connector suppresses any response that echoes its
private session reference. Listing and requesting grant no right to
deliver content.

Optional managed presentation discovery also requires a separate local connector
setting. The server must enable delivery for the verified agent route. Renew
responses must match the submitted lease, presentation receipts must match
the command ID, and fresh context has a final current-lease check on the server.

Managed presentation uses the existing 32-command, 256-receipt lease queue.
The command lane verifies the live lease and current resource authorization
before returning display metadata. It bounds concurrent policy and resource
reads and allows one pending lookup per queue position. Command receipts cover
presentation outcomes. A separate one-use context challenge lasts up to 750
milliseconds and shares the exact lease generation and original request
lifetime. It carries only saved-resource identifiers and view state. Closing a
lease discards queued work and pending context.

The server presentation composition rechecks workspace policy for each saved
resource and requires runtime or artifact read access where applicable. It
compares the revision against the currently saved system before returning
display metadata. The qualification harness checks the closed response and exact
active lease for every renewal. It records at most six elapsed times and fixed
failure codes without retaining a response body, lease ID or error text. A failed
renewal ends the journey. The harness neither repeats that call nor extends its test deadline.
The lease gates separate command, acknowledgment and context
operations. The browser can never return fresh context for a retired lease.

The browser delivery and context routes use separate fixed request schemas.
They require the same verified browser identity and proof as consent plus an
exact lease and generation. Delivery responses must match the requested lease
and sequence. Context uses an opaque challenge and a bounded passive snapshot.
The HTTPS adapter rechecks the live lease and unconsumed command or challenge
immediately before returning metadata. Separate passive polling routes retain
current access checks with bounded audit. Acknowledgment and publication use
their own audited routes and cannot be submitted through the passive paths.

The controlled delivery test uses two independent loopback HTTPS servers
with the same disposable PostgreSQL database and a nonowner role without
`BYPASSRLS`. It sends synthetic changes through the ordinary authenticated
API, interrupts only its owned subscriber process, and verifies that new
workers require a fresh scoped snapshot. Test evidence keeps timings and
outcomes without storing credentials, cursors or record content. This
check covers committed saved-state recovery, with production topology
and full browser takeover qualified separately.

The live managed authoring fixture issues short-lived synthetic access
tokens for separate browser and agent clients. It verifies the browser
cannot call the agent endpoint, then uses the official stdio client to
commit once, replay a receipt and reject a different payload on the same
key. The authorized saved-state feed observes one change. The evidence
contains no tokens, system names or saved identifiers.

Managed authoring checks the exact workspace and the existing organization's
capability policy. It repeats these reads from the same owned transaction
before returning a retry receipt or writing a system, receipt and change
entry. The pre-commit fence checks the bound request lifetime. Before
returning a successful result, the service rechecks current workspace access
and returns a bounded result with no policy details or raw errors.

The managed agent transport declares only the exact read and author POST
routes. Authentication and organization policy run before route admission.
Configured host handlers verify agent identity and current authorization.
Every request has a bounded body, fixed operation parser, request deadline
and response projection. A browser registration cannot dispatch agent work.
Disabled or retired routing denies new work, and abandoned requests cannot
publish a late response.

Managed agent routing stays unavailable without the opt-in client bindings,
managed PostgreSQL provider and authenticated saved-state feed. The host
reuses the existing membership and resource checks for each read and save.
It stops admitting requests before persistence closes. Rollback removes the
client bindings and restarts the server. Existing workspace data and
receipts remain in the application database.

Headless workflow metadata rechecks the same exact workspace before and after
the existing use cases run. A fixed profile and action allowlist omits
deployment, mutation and execution. The projection does not relay private
labels, defaults, transcripts, record values, artifact previews or errors.
Fields marked sensitive or referring to secrets remove the entire action
from the projection.
Preparation of a reviewed conversation can also return a bounded list of
approved session identifiers to a current conversation grant. It includes
only sessions the existing read model marks ready for a new message. It does
not return labels, transcripts or approval records. The list is advisory. The exact
plan, session, approval and runtime are checked again before dispatch.

The internal conversation dispatch reservation separates current permission
to observe from permission to start a new turn. Observation leaves an
absent key and its capacity unchanged. The owning transaction rechecks
dispatch policy before reserving a new key. The caller checks the grant
before passing the detached prepared target and fence to trusted submission,
and checks observation again before returning the result. The future
invocation owner must enforce the same exact target and live fence. A
pending reservation cannot dispatch again after a crash or uncertain reply.
The host-keyed receipt stores no prompt or reply text. A confirmed receipt
stores only the turn and run identifiers with the fingerprint and expiry.

Approved conversation execution uses a separate native desktop consent. The
dialog discloses saved-system read access and sending turns to approved sessions.
Existing read and edit registrations do not gain execution permission. The
host shows the option only when it supplies the application access callback.
Issuing, exchanging and verifying conversation credentials requires current
workspace policy. A missing or unavailable callback denies the credential, and
revocation during verification invalidates the pending grant. Actual dispatch
also rechecks the current workspace, client and session approval.

The optional approved-turn route is absent unless the host provides a handler.
The pinned loopback transport requires a current conversation grant for the
exact workspace and host. Its strict request excludes approvals, privileges,
providers and runtime controls. A credential-derived, domain-separated HMAC
binds the receipt to the same verified registration; neither the credential nor
message text enters the receipt. The response contains only turn/run IDs or a
fixed error and is suppressed after grant loss. The stdio launcher advertises
the tool only by opt-in, grants no additional permission, and does not
automatically resend an uncertain request.
The authenticated request is admitted only while its connection is open.
Once admitted to the trusted handler, registration and workspace policy,
not the HTTP socket, govern the host-owned conversation task. Disconnects
cannot disclose a result and do not themselves cancel a saved task.

Delegated turn admission carries an in-process policy callback and the
exact saved target. The callback is never sent to the worker. The SQLite
owner compares the saved session and approval and reserves the operation ID
in the same transaction as the initial transcript and lifecycle records. A
failed commit fence rolls those writes back. After asynchronous runtime policy
checks, the owning store compares the same session and approval snapshots in
one no-write transaction. The adapter checks the live grant before task start.
For desktop, the platform transaction also verifies current workspace and
membership authority and exact plan revision. The final read transaction
orders later stored changes after admission; the adapter separately checks
the live registration before submitting. These checks do not cancel a
task already accepted by the runtime. The desktop owns its detached work
and waits for retirement before releasing persistence.

## Delegated ingestion task status

A delegated Data request names one exact app-owned task in the current
host and workspace. The status contract admits opaque task IDs and uses
the existing ingestion owner for the read. The host must supply the
verified organization, workspace, principal, and permission for that task.
The use case rechecks that permission after the read and suppresses its
result if the grant has ended. Missing and denied tasks have the same
response. Transport composition must apply its own live reply fence.

The response contains the task ID, revision, source kind, state, and
bounded progress counts. Canonical ingestion validation derives the counts
from the saved files and requires every file to finish before reporting
success. File names, storage paths, provider coordinates,
and diagnostic text stay in the owning Data interface. Test fixtures cover
foreign scope, extra request fields, revoked permission, out-of-range
progress, and missing tasks. Host wiring, import effects and presentation
have separate verification before a registration can use those capabilities.

The local import preview binds the current task revision and one selected
file ID. It requires an active local task whose saved record reports a
complete transfer and an unexpired checkpoint. Active uploads can retain
checkpoints for later cleanup. Cancelled, paused, or already finalizing
tasks, provider sources, and incomplete bytes deny admission. The agent
sees only the ID, type, size, expiry, and proposed local effect. The owning
publication path still needs exact approval, current access, and its byte
and receipt verification.

The ingestion owner has a separate application entry for an approved local
effect. The host must bind its current human approval and live registration
to the exact app-selected preview before calling this entry. The owner
compares the preview and organization against its current task and claims
the accepted revision through the existing compare-and-save. It checks
permission and checkpoint expiry again before entering verified publication.
The publication owner rechecks permission after content verification and
before each new reservation or issue. The last check uses the live grant
and checkpoint deadline immediately before issue. An acknowledged byte
issue admits one byte write. An acknowledged origin issue admits the
binding and catalog work for that origin. A grant can end during an
admitted effect. In that case the owner still settles the effect under its
ordinary completion and recovery rules. The agent's retired grant cannot
start another effect or receive a success reply. Host composition still
needs to bind the persisted plan revision to this admission guard.
The ordinary byte verification, canonical source snapshot, and cleanup
still run through the ingestion owner. If task admission cannot be
confirmed or permission is withdrawn before publication starts, the saved
checkpoint stays available to the ordinary app. Later withdrawals can
leave partial publication recorded for safe recovery. A repeated approved
request cannot claim that revision again. A result must identify an actual
finalized file, and it returns only task, file, and revision IDs.

Hosts must record a selection from a verified app action and use a
separate agent entry for preview. An ordinary upload or knowledge of its
task and file IDs grants no delegated preview. The organization store
checks the exact app user, host, workspace, connection, file and recorded
task version. A different user cannot replace the selection. The same
user can explicitly choose a new connection with the current selection
revision. An exact retry cannot overwrite a later selection. The write
reads the exact upload again in its owned transaction. The same transaction
checks caller liveness and the checkpoint deadline before commit. The
last owned read checks the saved selection and staged file together. It
follows the last awaited policy check and orders the preview after an
earlier replacement or upload change. The application checks the grant
and deadline again before returning. Each host must also fence its outward
reply. The selection grants no save or provider transfer.

The Desktop entry for recording a selection uses the current focused and
trusted main frame. The host looks up the selected plan-review client
under the signed-in Desktop user and requires current Data permissions
for that workspace. Ingestion loads only after those checks. The frame
and client must still be current when Desktop releases the app receipt.
The owned selection transaction checks workspace access and the same
registration again before saving. The app receives a receipt for that
specific selection action. Finding a current offer requires a new preview.
The agent cannot invoke this app entry.

The pinned Desktop connector offers a read-only preview to the exact
plan-review registration selected for the upload. It checks workspace
Data read access and uses an owned read to hold the selection and task
observation through response release. Success and source-specific stale
or readiness results need that final observation. The connector rejects
unknown request and response fields and returns only bounded file
metadata. The official Desktop MCP client exposes this one preview.
Desktop users explicitly choose a plan-review client in Add Data. The app
stages one file through the ordinary verified chunk transfer, then records
the exact task and file revision for that client. The app shows a copyable
reference with workspace, task and file identifiers and the task revision.
Reject a late receipt when its app view or task has ended. A retry confirms
the same choice without sending the file a second time. Cancelling the task
invalidates its staged preview.

The Managed browser uses the current signed-in app document and same-origin
request for file preparation. Only the app-popup channel accepts this
selection. It stages one file through the existing chunk upload path. The
selection transaction checks the configured plan client and current
workspace artifact-read and artifact-write permissions. The scoped HTTPS
preview route accepts the issuer-verified plan registration, checks artifact
read access and holds the selected task and active permission records through
response release. It discloses the same bounded metadata as the Desktop
preview. Cancellation and replacement invalidate the exact previous
reference.

Desktop and a configured Managed host accept one exact local-file save for
each staged upload in a plan. The app’s approval channels show the file and upload references
and the permission to save in Data. The plan, workspace permissions,
selected client, selected upload and source expiry are checked before
each new byte or origin write. The owner records the approval fence and
the issue together. A repeat returns only the bound reference for a
verified committed source. An interrupted run that entered finalizing
without a committed source stays unconfirmed for Data task recovery.
Managed requires both plan and artifact permissions inside the owning effect
transaction. Overlapping transactions take effect in their serial order.
The approval app holds current workspace and artifact permissions through
the release of a mixed-file approval view or decision receipt. The step
response also holds the exact approval and saved-source observations
through its PostgreSQL response fence. The ordinary upload and existing
saved-system plans use their original paths.

Desktop can stage one queued Hugging Face Parquet file for the selected
plan-review client. This separate app operation uses the same owned selection
transaction, with a separate storage namespace from local uploads. It checks
Data write permission and the exact current workspace and client before
recording the selection. The pinned connector requires Data read permission
and holds the selection and task through response release. It checks the
host, task revision, expiry, and a full immutable provider commit. Its fixed
reply exposes the opaque reference, format, revision and approval requirement.
It never sends the repository name, provider path, credentials or contents.
The preview makes no provider calls or writes. The provider import stays
queued. Cancellation, replacement, expiry, and lost access prevent preview.

Managed browser preparation uses its verified app document and the same
workspace read and artifact read and write permissions. The authenticated
chat approval channel cannot register a selected source. The separate
provider preview route accepts only the issuer-verified plan registration
for the tenant and workspace. The PostgreSQL owner checks current
workspace access and the exact task and selection through reply release.
The Managed reply has the same bounded fields as the Desktop reply.

## Approved local dataset task boundary

Plan v4 is an explicit host capability. Strict DTOs reject source paths, raw rows, chosen runtime IDs, generation settings and extra destinations. A source-save step cannot be combined with preparation of the same upload at an invented future revision. The UI reconstructs and verifies the fixed processing limits for both approval channels; it distinguishes starting work from approving or saving results.

Durable reserved/issued/accepted records bind the exact organization partition, actor, registered client, host incarnation, plan fingerprint, approval revision, step and source/command digests. Random task IDs remain private until accepted. Current plan/source authorization and the approval execution fence compose in the owning issue transaction. Dispatch is outside transaction retries. Acknowledgement loss, incomplete records and races cannot provide a second issuance. Accepted business receipts survive later outward revocation; final publication still requires current authority. Status uses exact accepted indexes and current artifact-read permission, with no enumeration, unknown-task adoption, result materialization or output payloads. Host-exit recovery is not claimed.

### Context input metadata

Internal query support uses a separate optional installed-only runtime port,
with exact private artifact/query/model data and current one-use callbacks. It
does not advertise a Headless command or persist raw queries in plans. The owning
application still must prove current source/model/client scope and citation/egress
policy before public composition. Unknown effects and cleanup failures retain
the existing owner. Manifest-injected paths cannot select query models. Ordinary
queries and native/offload controls are unchanged; actual retrieval/resources,
revocable display and parent qualification remain separate evidence.

Version-9 Context generation proposals can bind `rebuildOf` to one exact saved
reference. This is a new approval for the existing generation effect, not old
task or parent mutation authority. Current artifact/model/source and plan policy
is checked before lazy owner resolution, at reservation and again at issue after
staging. Parent and original source/settings/model substitution deny. The parent
is in the full input and plan fingerprint without changing the established source
digest. Both approval channels/modes disclose it. Accepted replay performs no new
dispatch; the new result needs review and separate save. Original previews and
ordinary Context behavior remain. A rebuilt result's metadata read proves its own
producing definition without adopting or recursively requiring an ancestor.
Synthetic Core/host/SDK fixtures do not supply query, display, physical retrieval,
resource/native, real-app or parent qualification.

`context.preview-rebuild` is available only in plan-review mode with current
workspace/artifact/model read permission. Its saved Context reference must agree
with the indexed committed origin. Accepted task indexes bind the original
proposal and request/source digests; current metadata and full model witness must
still match. No historic approval becomes authority, even after revocation. Both
hosts fence output on current permission/liveness. Strict API/MCP codecs reject
changed references and private extras. Output is bounded public settings/source
references with byte/runtime readiness not checked. The read has no source-byte,
runtime, task-adoption, new rebuild or window effect. Physical qualification and
parent completion require their own evidence.

The dedicated plan-review client can read bounded recorded model metadata and
preview exact saved Context inputs. Ordinary read/edit/conversation/window
registrations cannot use these reads. Both hosts recheck current artifact/model
permission and organization/workspace identity before publishing the response.
The finite decoder removes no errors silently: extra fields, private paths,
source contents and a claimed ready runtime make the complete reply unavailable.
The private Context command is never a transport result. A metadata preview
grants no execution, model install, save, publication or presentation authority.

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

## Query-specific window authority

Backend query approval grants no window control. A separately consented
`show-context-query` UUID selection adds artifact/model read at Desktop and
Managed display, passive observation and final output fences. Accepted lineage
must match host, actor and workspace before the cached Browser is read. Metadata
recompilation preserves the original saved/source/model witnesses; it performs
no source extraction or runtime initialization. External root policy surrounds
the owned snapshot without recursively entering it.

The card contains fixed bounded status/count/settings/hash/cleanup text; window
context contains only opaque selector/view IDs. Query DTOs cannot cross the
artifact-only generation selector. Queues, document/lease currentness, replay,
expiry, revoke, draft protection and independent backend tasks retain existing
semantics. Controlled fixtures and source guards do not grant physical/native,
actual-app, resource, parent or chunk qualification. Rollback disables this
selector, retaining execution history and all remaining fences.

Model task replies now include workspace and plan fingerprint/step read from the
accepted dual-index ledger lineage. The owning helper checks the same lineage and
source again after observation. Hosts, API and SDK validate these owner-supplied
fields against the captured selector; they never stamp expected request fields
over a mismatching reply. Desktop task observation also requires the captured
HTTP read-current fence through the final awaited policy return and owner entry,
separate from registration and accepted business-task lifetimes. Held-policy and
same-workspace displaced-plan regressions preserve these boundaries.

### Private Model cancellation control

Cancellation uses a separate closed mutation contract and the original accepted
task/plan lookup. Both host controls require current ModelRead/ModelWrite and
purpose-specific client/actor/workspace identity. Capture callback identities,
selectors and scope before awaits; strict registration, operation and independent
host fences remain live through the last policy return and source entry.
A cached source owner is required. No shared-ID lookup, ordinary cancellation,
lazy feature initialization, new transfer or registry save is permitted.
Reauthorize before the source call outside metadata transactions and before
disclosure. Once that call may have happened, a lost, malformed or withdrawn
reply is unconfirmed; retain original custody and observe before any further
action. A true or false acknowledgement is not native terminal or cleanup proof.
Only finite owner-derived task/workspace/plan metadata and the acknowledgement
leave the helper. Actual public/host/native/provider and parent proof stay
pending. Rollback leaves the private handler unconfigured and preserves history.

### Cancellation transport boundaries

The original-download control uses fixed separate POST paths, never a metadata
read. Desktop preserves exact pin, origin, framing and purpose-specific pairing;
Managed declares current workspace/Model read/write scopes under OIDC and
organization middleware. Missing handlers stay unavailable before dispatch.
The optional client tool requires plan-review plus explicit Model-control opt-in,
keeps defaults unchanged and stays within the existing32-tool bound. It grants
no application authority or arbitrary worker/network control.
Copy exact targets before awaits and validate actual owner-derived lineage at
both HTTP and SDK edges. Attach a separate strict operation-request fence;
callbacks must return immediate true, and rejected native promises are observed.
Managed captures the original callback before body parsing; replacing it cannot
revive a retired request. Validation, configuration and host errors are definitive
only before handler entry. The same codes returned after entry are unconfirmed.
After possible effects, malformed, lost, withdrawn or thrown replies remain
unconfirmed with no automatic retry. Preserve original business/native custody;
ACK does not prove terminal cleanup. Protocol fixtures cannot qualify actual
source/save activation, physical/native/provider execution or parent completion.
## Private reference-only Model registration inputs

Cached registration preparation requires the exact retained successful source,
task, actor/workspace, manifest digest and trusted ModelWrite admission. Capture
original task/control identities before waits and retain their strict synchronous
liveness check. Replacing caller callbacks cannot revive a retired source.
Return detached frozen source/review facts and a private canonical host-local
cache reference. Structural path validation does not prove existence, containment,
immutable bytes or ownership. Shared cache content stays reference-only. No file,
provider, worker or registry effect occurs, and no private path/callback enters
the historical public review. Preparation is not a separate save approval or
continuing writer permission. The eventual atomic registry owner must reauthorize
the exact write. Keep save activation, physical/native/provider and parent gaps.

## Completed Model review protocol

Only configured plan-review reader bindings disclose the finite historical review.
Both hosts require current original client/workspace ModelRead and captured request
authority. Desktop separately retains HTTP and registration proof. Managed retains
the original request identity and policy across waits. Adapters and SDKs copy the
exact task/plan selector and independently decode replies; private, malformed,
wrong-operation and displaced-target replies fail closed. No source, worker or
registry effect follows. MCP uses one new selector in its existing Model tool,
preserving discovery bounds and default permissions. Keep product roots disabled
until separate save/actual-host proof; no physical/native/provider/parent pass is
granted by controlled protocol fixtures.

## Private completed Model result review

Retain exact original actor/client/workspace/task/approved-plan/source lineage.
Copy passive selectors and original request callbacks before policy waits. Check
current ModelRead before and after cached observation with owned transactions;
never run runtime/provider/file work in those transactions. Missing ownership,
unavailable cached owners, malformed/private completion or withdrawn authority
deny disclosure. Review does not poll a task, inspect paths, invoke a provider,
start or cancel work, register a model or grant a retry. Closed summaries retain
provider-declared or unknown license facts without granting rights. Historical
selected-byte verification is not current file/save/readiness authority. Preserve
accepted results after approval ends; all current original-client read checks
still apply. Public roots, safe save and real host/native/provider evidence remain
pending. Controlled Core/SQLite fixtures cannot qualify those boundaries.

Private downloaded-Model saving protects workspace metadata integrity and cache
reference privacy. A new exact save approval and current ModelRead/Write must
pass inside the same owned transaction as the registry row and insert-only
receipt/source index. Download approval is insufficient. Original accepted
actor/client/workspace/task/source and captured host/source lifetime prevent
cross-client adoption and stale publication. Rollback removes partial writes;
exact read-only lost-reply reconciliation cannot issue a new effect. Replay
requires the unchanged original library row and both causal records. Edited,
deleted, duplicate or conflicting records deny without overwrite or re-creation.
The public result contains finite IDs/digest/reference-only and unchecked-readiness
facts, never the private path, source callbacks or principal. Synthetic Core and
SQLite checks cover these boundaries. Public save-plan/host activation, actual
provider/native execution and parent qualification remain pending; this metadata
association grants no file ownership, reveal, deletion or load authority.

The new private models.save-download plan never derives saving power from source
metadata or prior download consent. Its v12 preview shows the exact original
task/source/name and reference-only metadata scope in the existing app/chat
approval dialog; no model, provider, file or runtime-readiness effect is approved.
Cached original-owner preparation is outside retriable database transactions.
The proposal validator proves accepted original actor/client/workspace/task and
exact source before using the loaded owner, then compares frozen facts inside
the proposal owner. A new exact save approval and current ModelRead/Write fence
the atomic metadata save, replay and causal publication. Actual Core/SQLite host
fixtures test both approval modes/channels, missing/stale/foreign completion,
real membership withdrawal during preparation, changed registry rows, expiry and
legacy default-off behavior. Public roots stay unconfigured; these checks do not
qualify actual provider/native/physical execution or the parent roadmap.

## Saved fine-tuning input metadata

Protect private model paths, Dataset rows and workspace authority when an agent
selects training inputs. The private preview captures bounded passive selectors
and original actor/client/host/callbacks before waits. Existing authorized Model
and Dataset metadata readers make only exact point reads; no discovery, file or
artifact-byte capability is supplied. Recheck current authority after every read,
compare the final Model summary and selected immutable version digest, and deny
stale, foreign, active or malformed replies without partial disclosure. Capture
reader methods before policy waits so a replacement cannot change the owner.
An immediate synchronous lifetime check after each awaited admission fences the
caller continuation itself, before entering the next captured metadata reader.

Return frozen minimized summaries and fixed errors without raw owner exceptions,
private paths, rows, prompts or credentials. Retired/replaced callbacks, async
synchronous fences and withdrawn policy fail closed. Metadata does not establish
file integrity, training compatibility, model/resource readiness, license rights
or fresh quality. Training still requires separate exact approval and safe
installed-only execution. Core/SQLite tests exercise these privacy and denial
paths; no public capability, native execution or parent qualification follows.

The private training proposal rejects unknown fields and all caller-supplied
paths, runtime metadata, provider controls and output destinations. Supported
task/method names and finite canonical settings are descriptive intent, never
runtime compatibility or resource admission. Preserve explicit zero/false values
so normalization cannot silently replace requested limits or validation settings.
Bound module/tag lists and reject active, hidden, cyclic and malformed data.

The compiler captures the complete request and original input-reader method
before waits. Original actor/client/host/callback identity and strict currentness
surround metadata preparation and its separate final policy/return handoffs.
Withdrawn authority yields no prepared result. Frozen minimized summaries and
their digest carry no path, source row, prompt, raw owner error or delegated
installation/publication authority. A new training approval and separate result
save are still required. Metadata-only Core/SQLite checks do not qualify runtime
effects, file integrity, hardware or model quality, and public roots remain off.

The separate private training Model reader uses the existing authorized Model
metadata owner before persisted-only private reference reads. ModelWrite cannot
substitute for current ModelRead. Capture actor/client/host/callback identity and
the original read methods before waits; repeat strict current and policy fences
after each await, including return. Reject active replies before reflection and
selected accessors without evaluating them. Unselected metadata is not traversed.
Compare the final public summary and private reference; a changed path with the
same timestamp remains stale. Missing, malformed, foreign, unsupported or
withdrawn selections produce finite errors without paths or owner exceptions.

The detached frozen path-bearing selection is private data only. It is not a
public tool response or proof of installed/immutable safe bytes, source custody,
compatibility, resources, rights or approval. There are no file, discovering
record lookup, runtime, provider or write ports. Core/SQLite selection tests and
their real controller command cover this boundary; actual training, private
file/worker ownership, approved execution and host qualification remain pending.

## Training staging and uncertain acknowledgements

An unconfirmed training start may still have a worker reading its input files.
Preserve original input/output directory identity and the existing host lease
after a lost, malformed or repeated reply. Do not discover, cancel or retry a
guessed task. Actual host-owned Python stop proof is distinct from client
revocation, a task error or a cancellation acknowledgement. Only that proof may
trigger cleanup of known original stages; replaced/unverified roots or failed
cleanup retain the existing bounded capacity. No historical staging is adopted.

Recheck host admission before output allocation and synchronously after output
identity awaits, before the runtime start call. An old stop flag cannot authorize
cleanup for work issued afterward. Runtime ports retain responsibility for their
own internal admission and original host lifetime across awaits.

Shutdown fences new reads/cancellation and suppresses late runtime replies.
In-flight result reads or review actions defer cleanup; successful pending
reviews and committed Model records must not be downgraded or destroyed. Use
the actual saved storage outcome when retiring temporary output, including a
saved reference at the same path. Cache successful known input cleanup to avoid
deleting a later replacement during a repeated call. Preserve original internal
start failures without expanding public diagnostics or permission.
Terminal or pending cancellation uses the already-owned cached read, including
after its lease has retired, and cannot reopen a worker for historical status.

Feature tests use actual disposable byte staging and synthetic runtime/stop
signals. Directory checks alone do not establish durable native protection,
physical worker shutdown or crash ownership. These genuine gaps and the full
Headless execution/approval qualification remain pending.

### Private fine-tuning dataset preparation

The protected assets are exact saved tenant Dataset bytes, private recipe/rows and
held-out test separation. A stale/mutated planner selector, retired actor/client,
foreign version or malformed storage reply must not change the read or expose
partial contents. Capture original selectors, authority and methods before waits;
use authorized exact metadata and scoped recorded artifact keys only. Bound reads
before retrieval, copy intrinsic bytes before policy waits, reject active/shared
values, verify exact sizes/SHA-256 and final version metadata, and return finite
failures. Split metadata forbids aggregate/test/source fallback.

Only trusted application execution code may receive these detached private byte
copies. They are not public tool data or a durable file fence; later staging and
Model, compatibility, resource, installed-runtime, rights/quality and approval
checks remain required. Focused synthetic storage/tenant tests qualify this read
boundary only. No model/task/runtime/write/publication authority is introduced.

The private training reader refuses selected keys that also name excluded
artifact roles or source lineage. Selected train/validation SHA-256 digests must
also differ from recorded held-out test digests, including under alternate keys.
This check reads no test bytes and proves neither row-level separation nor fresh
test-content or model quality. A different versioned source or aggregate key
can legitimately contain the same bytes as a training shard.

Text worker selection preflight prevents a held-out test role from falling through
to training. Ignore test selections before path/format inspection; reject unknown
roles and require train files before importing the optional dataset supplier.
Controlled import/path spies and existing ordinary worker regressions qualify
these denial paths without model loading or installation. This does not attest
row-level separation, actual training quality, resources, native or host behavior.

Image-manifest content cannot promote a selected held-out Dataset into training.
Validate selected roles, ignore test paths and test source maps before inspection,
and keep validation rows held out even if row metadata says train. Reserved
unknown row roles fail with fixed errors; supported empty/normalized labels
retain existing routing. Real disposable manifests and path/map spies qualify
these controls, without engines or raw data in tool responses. This is not source
file authority, near-duplicate quality, actual training or native/resource proof.

One training source ID must have one exact declared path string across selected
train/validation files and both supported map fields. Conflicting bindings fail
instead of picking a later path; repeated identical bindings remain valid. This
metadata check does not inspect or reconcile file identities, bytes or aliases.

Training image staging cannot adopt a changed binding or substituted private
source copy on reuse. A run-local source table follows real workspace binding
reads, fresh wx writes and regular single-link canonical identity capture; later
references compare device/inode/size/timestamps/mode and reject drift. Unique
source ordinals avoid basename collisions without overwrites. Per-run isolation,
physical-byte accounting and original stage/task custody remain. Real disposable
staging and mutation cases prove these controls without models; no hostile-native
fence, original-source ownership or actual model/resource/host proof is claimed.

### Private local-only training load policy

Untrusted model IDs, configuration and task payloads cannot grant a hidden
download, credential use, custom remote code or pickle-weight fallback. A trusted
private Python entry selects fixed local-only tokenizer/model flags, denies
remote code and implicit token use, and requires safetensors/restricted weights.
Capture the existing absolute directory before progress callbacks. Missing,
relative, file, link/reparse-root and unsupported task selections refuse before
output allocation or engine imports. No loader error retries a weaker policy.

The ordinary entry and Task schema are unchanged; no new route, advertised
capability or public activation is provided. Synthetic loader calls prove fixed
flags and failure behavior, not a sandbox, verified model contents, ancestor
containment, immutable/native custody, installed readiness, actor/approval or
resource admission. Those proofs remain necessary before actual Headless use.
Private multimodal training has no qualified loader and remains unavailable.
Rollback must keep private execution unavailable rather than use ordinary loading.

Pinned Transformers can discover `adapter_config.json`, substitute its base
locator and invoke a separate PEFT adapter-weight loader. That path can choose
`.bin` weights under its own options; this is not a claim of unrestricted
unpickling or code execution. The private profile refuses any such root entry or
unknown presence without parsing it, before effects/imports and again at later
supplier handoffs. Tests create inert config/weight-named files and assert no
engine/model entry, including config creation during progress/tokenizer work.
Ordinary adapter loading and LoRA training from a full local base remain intact.
Native mutation after a read-time check and exact content/custody proof remain
outside this helper; an actual execution owner must establish those separately.

### Delayed async worker start and result publication

A reusable task ID cannot authorize an old queue continuation to publish into a
new row. Executor submission can return after the old task finishes and another
start legitimately reuses the terminal ID. Capture the original record and
runtime incarnation; compare under the registry lock before dispatch, terminal
or error publication, cancellation observation, Future assignment and reply
selection. Missing/replaced/retired records deny without touching successor state
or disclosing its metadata. Keep the dedicated source owner/error path intact.

Controlled executors reproduce terminal-ID reuse and retired callbacks without
threads, engines or model/provider effects. They qualify queue publication only.
Legacy generic progress/cancel interfaces remain ID based and cannot supply a
private Headless task's original actor/approval or ownership proof. Resource,
file/native custody, installed-only training and actual-host checks stay pending.
Rollback must preserve original-row refusal, never restore shared-row adoption.

### Private loader qualification binding

The generated-Tiny test must not claim private loading after silently using the
ordinary entry. Require its exact validated profile, exact ModuleType namespaces,
the original shared ordinary FunctionType identity and a distinct private function
from that training module before test-only assignment. Reject module subclasses,
active labels and missing/aliased/changed functions without evaluating supplier
hooks or invoking training. Legacy qualification and product roots are unchanged.

These structural checks are not module authenticity or runtime authority. The
existing source/runtime/package witnesses, fresh native ownership, limits and
actual UI/model evidence remain mandatory. Inert source tests and a callback
selection do not qualify physical training, cleanup or Headless controls. Preserve
old evidence/stop markers; rollback disables Tiny private qualification rather
than restoring an ordinary fallback.

The fixed Tiny workflow composition explicitly disables validation comparison.
Capture the original private function in a closure; do not resolve it
again from mutable module properties during dispatch. Admit only private support
with the explicit comparison keyword, and do not expose that keyword to the
dispatch caller. Preserve the original progress callback, exception and
cancellation without copying their text. Binding invokes no supplier. Existing
source/package witnesses still establish the trusted code; signature and function
identity checks do not create authenticity, resource or runtime authority.

The workflow profile must not run model accuracy checks, score real outputs or
measure before/after validation loss. Dispatch callers cannot enable those tests.
Keep the optional product comparison capability separate. Controlled software
fixtures do not claim a real model-quality result. The Tiny workflow test does
not complete model/data/recipe/hardware provenance. Inert routing tests leave
actual UI/model/cleanup qualification pending and preserve failed histories,
consumed stops and all existing limits. They grant no retry or public capability.

### Current Model policy during saved-reference approval

Creating a library reference with `models.save-download` is a Model write even
when no bytes are transferred. Managed approval must classify it with downloads
for current `model:read` and `model:write` requirements. Enforce those scopes for
the review view, the approval transaction and both stable-read response
publication boundaries under the original actor/document/plan. Do not rely on a
later execution check or earlier permission to disclose or approve the plan.
Refused decisions leave approval pending; withdrawal after an acknowledged
decision withholds its reply without rewriting already committed history.

Focused fixtures use the real SQLite accepted-task/plan ledger and Managed
approval composition with denial at the existing authorization-service seam.
They check declared Model scopes, zero publication after denial, unchanged saved
records and existing permitted approval behavior. These source checks start no
provider or model, enable no public route and qualify no physical host.

### Original actor policy in Model task reader bindings

The shared read composition must not turn an accepted task ID, earlier write
permission or ambient request actor into ModelRead authority. Capture passive
scope/selection and the original request/host callbacks before asynchronous work.
Reject active or proxy query values. Reconstruct current workspace and membership
policy for the original actor in the platform transaction owner, then reuse the
accepted client/host/task ledger and retained application owner. Recheck policy
after the owned read. Read permission alone must suffice; cancellation and saving
remain separately authorized effects.

An unloaded owner stays unavailable instead of initializing a feature, scanning
files or discovering a shared-history task. Historical completion uses cached
original facts without worker refresh. Both read handlers retain independent
target/reply checks. Withdrawal during a read suppresses metadata; callback
replacement cannot restore the original withdrawn authority or erase accepted
cleanup ownership. Local SQLite composition fixtures supply no public activation,
PostgreSQL, physical model/provider/native or parent qualification. Rollback
disconnects these bindings and preserves current-policy denial.

Product read roots bind the shared readers to the original platform store and
host incarnation. Desktop retains the already-created lazy Model owner; peeking
cannot load it. Managed uses the exact original application owner and refuses
after reconciler admission closes. Current policy and accepted task lineage are
still reconstructed inside the shared read composition, independently of the
transport's actor checks. No Model creation, cancellation or save approval/effect
flag is enabled here. Wiring assertions are not proof of a live app/provider or
native run. Rollback removes only these outward read bindings and preserves
accepted task/result custody, ordinary behavior and current-policy denial.

The separate one-attempt loader-fix qualification exception cannot derive retry
authority from a clean later exit alone. Its closed profile revalidates the
latest Native/app retirement and independent review, original claim/used records,
and the complete earlier proof chain. Changed, incomplete or uncertain proof
denies before a new reservation. New exclusive permanent records and an opaque
one-use permit preserve old failures/stops and forbid replay or reset. The fixed
Tiny input and existing memory/process/deadline limits remain. Source tests mock
Native/process boundaries; only separate current-source effect review may admit
the actual UI attempt. No public retry, model accuracy rerun or parent pass follows.

The required package rebuild has a distinct fixed one-use permit with independent
records/run and the same transitive retirement chain. It admits only the existing
offline package consumer at its unchanged 420-second/2 GiB-process/4 GiB-Job bounds.
Package and UI permits reject each other's roles. The ordinary package factory
remains family-fenced, and a new package-phase stop denies final admission.
Actual metadata/build authority and its outcome/retirement need separate review
before the later UI invocation. These trusted local operator guards do not assert
system-wide scheduling or authorization against hostile same-user code.

### Private fine-tuning preview boundary

Protect exact Model/Dataset versions, training settings and approval meaning from
substitution or hidden permission widening. Admit `models.train` only through an
explicit trusted capability; untrusted JSON cannot enable it. Use bounded passive
copying and the existing closed selector/settings decoder. Reconstruct version-13
steps through the shared parser in both approval channels and reject changed,
missing or additional effect/limit fields. Keep legacy preview versions unchanged.

The shared popup/chat view renders text through React, lists all explicit settings,
and discloses local training, private result review, separate Save and unconfirmed
runtime/resource checks. No provider transfer, installation, publication or window
control follows. Default storage and execution refuse training. Focused cases cover
active/malformed input, effect tampering, exact input changes, escaped display,
both channels/modes, real unconfigured storage/host denial and related legacy
regressions. Residual file/native/resource/task/actual-host qualification remains
pending; software preview checks supply no current-source model execution pass.

### Private version-4 training approval storage

The new boundary is trusted original metadata preparation into an owned approval
transaction. Protect organization, actor, client, host, workspace, plan, ordered
step, exact Model timestamp, Dataset version/digest and training settings. Capture
and copy callbacks/data before awaits; use the original compiler outside the
transaction. Compare the original target/request list and independently re-decode
minimized recorded metadata and its request-plus-inputs digest. Reject missing,
extra, active, foreign, stale or substituted bindings. Mixed witness families
cannot replace each other. Never persist model paths, prompts or source data.

New training proposals require a trusted binder plus owned policy/validation.
Stored-only read/decide is separately explicit and denied by default. Existing
actor, expiry, revision, quota and commit fences remain; snapshots omit bindings.
Legacy versions reject training, and rollback cannot downgrade new records.
Public permission queries, saved-source validation and step execution still deny
training, including an earlier ordinary step in the same plan. Tests use Core and
SQLite metadata, controlled callbacks and actual approval logic. Model quality,
file/native/resource/runtime proof and actual host/task integration remain outside
this component; no consumed app/Native allowance or historical stop is changed.

The factory-to-policy handoff is also a substitution boundary for both download
source and saved training-input review. Share the private bounded capture helper;
retain the original reader's value method and receiver immediately after factory
resolution, before another await can replace it. Keep the same captured method
across provider waits and multiple distinct selected sources. Bounded descriptor
lookup refuses active owners/methods and proxies; reflective invocation avoids
function name/length getter hooks. An unavailable reader is disclosed only after
the post-factory policy check. Actual synthetic metadata/Core/SQLite fixtures
replace methods at both handoffs, refuse active readers and preserve class
receivers. Duplicate-source and current policy rules remain. No model, provider
network, task start or runtime is invoked; host qualification remains separate.

### Private training task identity and uncertainty

Protect the original organization, actor, client, host, workspace, plan, step,
request and saved-input proposal digest. Copy and decode the complete effect
before awaits. Refuse active/unknown fields, changed selectors/settings/bindings,
foreign partitions and mismatched point indices. A valid metadata hash alone
supplies no approval or execution authority. The owning composition must prove
current exact policy before its root-owned transaction; this adapter cannot
replace that check.

Use training-only task/index/count namespaces and the existing 2,048-record
per-client/workspace family ceiling. Reserve the task and both indices atomically,
acknowledge issuance once and preserve unconfirmed reservations/starts. A trusted
new invocation can record a proven non-start, never reinterpret old uncertainty.
Accepted receipts retain their original actor/input identity across newer
approval revisions without authorizing a repeated effect. Check both exact
indices on point reads; never enumerate shared runtime history or adopt IDs from
download, Data or Context work.

Store only identity and hashes, never prompts, files, model/dataset bytes or
provider payloads. Focused Core/SQLite cases cover commit refusal, rollback,
concurrency, lost replies, corrupt records/indices/counts, original-owner and
active-value refusal, unchanged download behavior and real reopen. These are
metadata software checks. Native custody, current model/source rights, runtime
readiness/resources, task dispatch/cancellation/result saving and actual hosts
still need separate implementation/qualification. No model-quality tests run.

### Private training application execution boundary

Protect original actor/client/host/workspace/task identity, exact admitted
settings, copied Dataset/recipe bytes, private stage/output ownership and retained
capacity. Capture passive bounded metadata, intrinsic byte copies and original
methods/receivers before waits. Refuse proxies, accessors, sparse malformed arrays,
changed identity, unsupported loaders and outward destinations. Reflective method
invocation avoids function name, length and call getter hooks. Rehash every copy
against its exact manifest. This does not prove local Model bytes or native fences.

Require a configured trusted installed-only session and reconciler before staging.
Its preparation must establish actual bytes, native custody and existing host
limits. Never convert missing support into install/provider/ordinary loader or
mutable Artifact lookup. Bind the original task before awaits; acknowledge issue
once. Lost, throwing or foreign replies retain uncertainty without retry or shared
task discovery. Original host/business permission governs accepted work after the
outward request ends; every private caller also needs fresh read/cancel policy.
Ordinary read/cancel/Save/discard cannot adopt queued, cached or pending private IDs.

Require the captured original session's permanent settled-I/O proof before data
cleanup or lease release, including after generic Python stop. Unknown settlement,
held reads and changed stage identity retain ownership. Cancel acknowledgement or
terminal status is not a close proof. A pending candidate stays private and
retained with no Save grant. Tests cover copied real temporary files, original
receivers, changed policy, missing replies, cleanup races and ordinary compatibility
using controlled runtime responses. Actual adapter/root/task-route, result Save,
native/resource and host qualification remain pending; no physical/model-quality
test allowance is used or reset.

Close the awaited-policy and promise-to-caller shutdown handoffs with both a
post-wait admission check and an immediate synchronous caller fence. Supply the
original separate fence to the adapter for its own awaited work and final physical
dispatch; do not replace retained business policy with request lifetime. Check
original business and fresh caller permissions before private action and result
disclosure, including in-flight withdrawal. Charge recipe bytes to the existing
256 MiB total before session creation. Six retained causal regressions cover
these omissions; controlled adapter-wait cases test the callback handoff without
claiming a native dispatch or shutdown proof.

### Private approved training step admission

Protect exact original scope, approval, step, settings and complete Model/Dataset
metadata, plus one original training task and its unknown outcomes. A separate
internal wrapper requires a trusted pure metadata compiler. Legacy wrappers clear
it and refuse all training-containing plans before earlier ordinary mutations.
No public data flag, host route or runtime capability activates this component.

For new reserve/issue admission, compile only through supplied transaction metadata
reads, then recheck current exact request authorization and the approval fence.
Passively copy complete compiler results; refuse active/extra/readiness/installation
claims and changed valid requests or facts. Preserve all semantic fields and array
order, and retain the original matched stored digest through canonical/legacy
representation differences. Use the training-only ledger, original scoped step-key
and existing quota/indices. Historical accepted replay never resolves another
compiler/runtime; previous training steps require original accepted receipts.

Only the acknowledged new reservation owns issuance and trusted outcome recording.
Unknown reservation/issue/accept replies cannot grant a repeat or conflicting
non-start record. Preserve admitted outcomes after outward admission ends while
refusing stale publication. These requester/approval controls cannot replace
original business policy for retained application work. Core/SQLite cases cover
actual approval/commit/reopen, loss, races, metadata substitution and legacy denial;
related Model/Data/Context regressions remain. Actual bytes/native/resources,
dispatch, private controls, result Save, public hosts and parent qualification are
still pending. No model quality test, physical effect or prior allowance is used.

Reserve the in-flight issuance state before awaiting its transaction/reply. Deny
conflicting terminal continuation until it settles, and recheck terminal state
before returning the original acknowledgement. Core/SQLite after-commit held-reply
regressions cover this handoff. A separate private synchronous start fence closes
on local terminal/denied/unknown outcomes while historical requester reads remain
available. It is not an issue ACK or async policy/source/native proof. The new
wrapper must not implicitly enable unrelated optional gates such as downloads.

### Approved training step to private task

The shared internal runner composes original owners, not a caller-supplied
execution flag. Capture original callbacks/receivers, request, scope, step and
binding before waits. Require current request/approval and separate original-actor
Model/Data business permission before resolving private input readers. Read only
outside owned metadata transactions. Compare the complete saved minimized Model,
Dataset version and recipe with the original binding, retaining its stored digest.

Private reader results remain untrusted at this handoff. Reject active or changed
facts, malformed/dense-array substitutions, wrong source roles, duplicate/source
aliases and held-out content. Intrinsically copy and hash selected typed-array
bytes, with existing per-source limits, a 512 KiB recipe limit and 256 MiB combined
limit, before subsequent awaits. Do not pass original storage keys to the runtime.
The private application owner copies and verifies its own inputs again.

Supply the original synchronous start fence in addition to the issue ACK and
fresh permission. Accepted business authority cannot depend on an ended outward
request, approval deadline or window. Retain the exact private task synchronously
before an awaited accept/policy call. Unknown start/retention/acceptance replies
retain custody and issued history; never mark them not-started, discover another
task or retry. Record a known non-start only before application entry or after its
original owner explicitly proves non-start. Reauthorize finite response publication.

Training result decoding requires explicit training support. Download support
does not enable training, and training support enables no Save, installer, external
provider or other operation. Public roots and the native producer remain
unconfigured. Inert Core/SQLite/application sessions qualify only this software
composition; real native/source/resource/readiness/rights, host, task transport,
Save and parent gaps remain pending. No model output quality is measured here.

Retained business control must not await caller admission even while the outward
start Promise is unresolved: the application may already have accepted and
started observation before finishing a post-ACK power hook. Keep startup guards
in the separate admission/issue callbacks. Wrap the returned publication method
with the captured caller policy and existing prepared approval fence. Current
query authority permits historical references after business-write withdrawal;
it does not permit another task start or private task action.

The private training runtime seam protects original actor/task/worker identity,
source bytes, exclusive resource custody and retained candidate accounting.
Threats include generic-ID adoption, startup/recovery replacing uncertain IO,
enqueue-then-throw/lost replies, callback replacement and cancellation reported as
retirement. The foundation reserves before any await; private bindings include
original worker incarnation/profile/session; generic routes refuse private IDs.
Capture original loader/method receivers before callbacks. Preserve the original
record/Future, count all effect flights, never repeat unknown effects, and serve
only cached metadata after permanent retirement. Requests and replies are bounded;
errors do not echo input paths or prompts.

No caller flag or wire profile establishes native safety. The native producer is
absent by default, so private capability and preparation are unavailable. Concrete
source/input/output protection, resource/accounting reservation, final native
dispatch and IO retirement still require a qualified producer and measured Root
configuration. Inert denial/race/protocol checks do not grant actual execution,
Save, external publication or host/parent qualification. Model-quality tests stay
outside this increment's workflow evidence.

### Original private training task retention and control

Protected assets are private task identity, original actor/client/workspace/host
authority, training data and candidate metadata, and uncertain resource custody.
Threats include capacity races before resolver waits, accepted-ID adoption,
proposal or callback replacement, cross-user observation, repeated cancellation
after a lost reply, policy withdrawal during reads, and private output in errors.

Reserve bounded host retention synchronously before resolving the existing start
owner. Capture the exact private task before acceptance waits. Unknown start or
acceptance cannot discard its slot; only unused or positively proven original
non-start can release metadata capacity. Read accepted training-ledger lineage
and immutable proposal digest under fresh owned-transaction authority. Invoke
only captured original task methods outside that transaction, with repeated
caller/host and business policy. Capture method receivers before awaits. Do not
adopt generic IDs, download tasks, issued-only records or historical replays.

Request cancellation at most once even if its reply is unknown. Strict summaries
allow only finite workflow progress and review availability, with no paths, raw
inputs, candidate payloads, logs, errors or model scores. Cancellation does not
prove permanent I/O retirement, and observation does not approve result Save.
Controlled Core/SQLite and application denial/race fixtures cover these controls.
Public root activation, native production/protection/accounting, measured limits,
result Save and actual host/parent qualification remain pending. No model-quality
evaluation or new physical test allowance follows from these software checks.

### Saved training metadata through existing host approvals

Protect original actor/client/workspace/host authority, private saved metadata and
approval revisions. Threats include stale recipes/model facts between preview and
commit, callback/context replacement, foreign scope, unknown private reads becoming
ordinary approvals, inherited excessive write/key permissions and leaked paths.

Use explicit default-off components. Capture passive requests, target/context and
original method receivers before waits. Prepare outside transactions, then recompile
complete facts through the actual proposal transaction owner with recorded-only
Model and authorized Dataset readers. No outer factory, nested transaction, runtime,
provider or byte IO runs there. Preserve recognized original binding hashes; reject
semantic/array changes and unknown encodings. A separate private pending reader
requires current exact-owner authorization; the older Model reader refuses training.

Both approval channels/modes require current workspace/asset plan scopes plus
ArtifactRead and ModelRead/Write. Pure local training gains neither ArtifactWrite
nor provider-key use. Mixed plans retain their original requirements. Metadata
checks fence open, positive decisions and publication; failed private lookups deny.
Current authorized deny/cancel/revoke survives metadata drift without revision
repair. Controlled Core/SQLite and ordinary-download compatibility tests are local
software evidence only. Public activation, native production/resources/retirement,
actual execution, result Save and real hosts remain pending; model accuracy is not
tested or requalified by this work.

### Private training step execution and progress in host components

Protect exact approval/client/host scope, private Model/Dataset bytes, original
accepted task identity and uncertain effects. Threats include partial configuration
falling back to ordinary training, new books on replay, replaced callbacks, byte IO
inside retryable transactions, request lifetime becoming business authority, foreign
task adoption, repeated cancellation after lost replies and private progress output.

Require complete captured default-off configuration and one original host book.
Use the existing training step/ledger with explicit other-family gates. Recompile
current metadata in the supplied owner; perform byte reads and original application
start outside transactions. Preserve original issuance/acceptance and publication
fences. Current client/request admission is separate from accepted original actor/
workspace/host business policy. Unknown replies retain original custody; replay
does not resolve another start or reader. Never invent a plan fingerprint to check
task-ID workspace policy; exact accepted lineage is a separate book requirement.

Progress/Stop handlers require current original registration/request and workspace
policy before/after original task calls. Polling returns finite state/epoch/batch/
percentage, with no raw data, paths, logs, error text or quality metrics. One Stop
request is not native retirement. Core/SQLite host transactions, actual metadata/
Dataset readers and controlled private task fixtures cover these software controls.
They load no model or worker and grant no native/profile, Root/public transport,
result Save, actual-host or parent pass. Accepted model-quality tests stay closed.

Desktop retains the original registration and operation/read callbacks of each
observed fresh grant in the request's synchronous current fence. Check them through
later policy/transaction/task/publication awaits and latch withdrawal. Replacing
a grant cannot revive that request. The 256-object denial-only bound cannot clear
old fences or grant business capacity. Independent causal fixtures exposed a
before-policy-only check; durable Core/SQLite regressions require denial before
publication or cancellation and at later transaction/read handoffs. Accepted
business-only controls remain independent from this request map.

### Original training worker closure

Do not confuse remote session settlement, successful signal delivery or process
exit with local process/stdio closure. The foundation captures a separate private
retirement capability for the exact bound-ready owned child before HTTP waits.
The supervisor retains a strong claim after exit; a replacement child, attached
HTTP service or serialized PID cannot satisfy it. Capture original methods and
receivers. One termination attempt is shared with Stop. Failed or timed-out
observation retains ownership; late original close may settle without another
signal or authority over a replacement.

Only a positive original no-effect preparation response can disarm unused local
custody without termination. Require synchronous unused-release acknowledgement;
throwing, Promise or value-returning callbacks leave the reservation uncertain.
Handle rejected JavaScript Promises without exposing their error. Disable the
capability so reuse of the
same worker cannot revive it. After acknowledged remote retirement, publish
cache-only authorized metadata before the local await. Never send another remote
read/cancel/settle. Deny model unload while custody remains uncertain. Inert
positive/denial tests establish software lifecycle behavior, not descendant Job
closure, native file protection, resource enforcement, output accounting or host
qualification. No production native producer or public capability is enabled.

### Resource-bound original-worker launch

Trusted boot configuration may select a fixed controller for the same original
installed Python worker. No request supplies commands, flags, native handles,
PIDs, callbacks or limits. Native API readback, original process/Job ownership and
private pipe provenance supply the resource evidence. A profile string or wire
ready flag supplies none. Use creation-time Job assignment, suspend before app
execution, explicitly inherit only stdio and never inherit the owning Job handle.
Do not allow breakaway or weaken enclosing Job limits.

Suppress controller startup site hooks with `-I -S -B -u`; isolated mode alone
still loads site packages and can execute `.pth`/customization code outside the
worker Job. The separate app child keeps `-I -B -u`, preserving installed SDKs
inside that Job. Do not propagate the controller's uppercase `-S` to the app.

Keep the launch owner alive after an unused training claim is disarmed. Every
managed Stop uses that original owner, not ordinary controller kill. Controller
loss invalidates admission without claiming worker retirement. Continue draining
valid authenticated final packets after exit; malformed/foreign/duplicate facts
lose integrity. Fence pending preflight before a supplier call. Positive zero
construction requires settled original reads and no launch attempt, or no boot
dispatch plus actual original controller closure. Unknown effects remain retained.

Both controller and native owners capture original functions/receivers before
effects. Retain returned native values before error-reader callbacks, partial
process outputs, in-flight buffers and every attempted close. Reader failures
cannot be cleared by a concurrent retirement observation. Require original
process/Job quiescence, returned reader calls and acknowledged native handles;
never retry an unknown create, resume, termination or close.

Match the native created image to the exact selected installed executable, not
the controller's base image when a Windows venv redirector is involved. Keep the
redirector and descendants in the original Job. Reject foreign images. Record
Stop receipt monotonically before considering queued Resume, then recheck that
fence and the deadline after native reads. Return a fixed startup failure for
prelaunch refusal and never leave a settled refused launch labelled starting.
Drain the stable final worker-output queue before publishing retirement.

Recheck current host authority after waits and before resume. Reserve direct
downloads before callbacks/provider IO. Keep worker admission monotonic after
producer handoff and remote settlement; only a positive original no-effect
capture can disarm it. Generic tasks, another training session, download and
unload cannot borrow that worker while retirement is pending.

Controller configuration and environment stay private. Bound frames, queued
output, bytes, commands, observations and diagnostics. Worker bytes remain data;
they cannot become control messages. Job commit limits do not prove total RAM,
controller overhead, GPU, disk or retained-output limits. Native file custody,
full producer, measured settings and actual enforcement/host qualification remain
pending. No native test grants, qualification actors or model-quality results are
reused or changed by this component.

### Approved training semantics across native sealing

Keep a separate original definition and capture expected owned schema data before
the native callback. Validate the real host staging additions exactly: dataset
paths and media-derived format, matching private output aliases and exact recipe
digest/size. Other model/settings/destination/input order and roles remain fixed.
Reject unknown fields before schema parsing can silently discard them; booleans
cannot stand in for integers and opaque dictionaries retain null/false/array data.

An exact typed object is not an approval proof. Read its closed raw fields,
revalidate an owned copy and compare through original captured schema operations.
Do not trust instance dump overrides, callback-mutated comparison inputs or an
unvalidated constructed model. Allow only documented optional schema defaults
and original native dataset/output aliases; retain the selected Model path.
Cancellation/currentness loss during sealing cannot publish ready. Unknown or
failed sealing retains custody and never repeats its native effect or starts
the loader. Actual native bytes, path identity, protection, limits and retained
output accounting still require their own producer and qualification.

A shared synthetic path-slot fixture binds the actual application producer and
Python consumer without adding an ML runtime to standard Node tests. Explicit
fixed-loader stubs protect positive fixtures independently of invalid input.
Controlled semantic tests grant no Native/model/quality/public/parent authority.
### Private cached training completion review

- **Assets and boundary:** approved training provenance and private candidate
  history cross the original application-task to trusted host-book read boundary.
  No public transport, runtime, file, provider or registry operation is added.
- **Authority:** exact original accepted task/workspace/proposal and original
  actor/client/host lineage, with fresh read and business checks before/after
  disclosure. Ending start approval does not grant adoption or erase custody.
- **Abuse cases:** foreign task/proposal replies; absent original capability;
  changed callback/receiver or permission; mutable replies during policy waits;
  getters/proxies; leaked paths/raw metadata; forged quality/readiness claims;
  malformed stored comparison reports; ordinary runtime/Save fallback.
- **Controls:** original optional method captured before acceptance waits; only
  already-settled private cache/definition read; existing proxy-safe passive-copy
  helper before policy waits; exact closed shape and lineage validation; fresh
  policy before publication; finite format/count/size/report fields. A missing
  method, malformed reply or incomplete history grants no fallback or release.
- **Evidence:** actual application and Core/SQLite host fixtures check cached
  history, receivers, copied replies, missing capabilities, policy/lineage loss,
  active/foreign data denial and compatibility with progress/Stop. Controlled
  stored numbers test report handling without model/loss/accuracy measurements.
- **Residual limits:** metadata is historical, not current byte/native/resource
  proof or a quality pass. Hardware is explicitly unrecorded. Complete producer,
  protected output/accounting, separate Save, public integration, real hosts and
  parent qualification remain pending. Earlier failed evidence stays preserved.
### Private host access to cached training completion

- **Boundary and assets:** original cached training history moves from the
  original task book through the existing private Desktop/Managed composition.
  Public transports, runtime/files/providers and registry mutation stay absent.
- **Authority and controls:** the same read policy and original accepted task,
  actor/client/tenant/workspace/host lineage as progress. Desktop uses captured
  `isReadCurrent` and fresh-grant fences; Managed captures original registration
  and host/document lifetime. Recheck current authority after the book returns.
- **Denials and evidence:** Core/SQLite fixtures cover ready/not-ready metadata,
  missing original capability without fallback, lost read lifetime, wrong
  task/client/workspace/host, missing ModelRead and default-off configuration.
  Existing progress/Stop checks remain part of the relevant feature groups.
- **Limits:** internal historical DTO only. No public codec/Root, Native producer,
  protected output/accounting, Save or real-host/quality proof is granted. There
  are no model calls, scoring runs or changed resource/retention policies.


### Private native training source-copy component

The protected asset is the exact approved Model source and its separate reserved
copy bytes. Only trusted original composition can bind the private controller
owner; production roots and v1 BOOT do not enable it. Require the complete safe
manifest, fresh current business authority and an existing exclusive measured
reservation before file construction. Refuse unsafe names, extra graph entries,
links, reparse points, streams, hash changes and occupied fresh destinations.
Retain native output slots before dispatch, bound streaming writes, verify the
copied bytes and read back private DACL/OWNER_RIGHTS protection. Deny DAC, owner,
metadata and delete mutations at atomic creation and suppress implicit owner
DAC. Only positively attested original creators may finish the seal; no later
mutable-control pathname opens are used. Exclusive sharing is not a directory
namespace fence: complete post-seal enumeration remains mandatory. Missing
creator access denies preparation. Keep original creator controls noninherited
and separate from read-data guards and read-only creation-time duplicates.
Stop/EOF/deadline must prevent later writes or app dispatch.

Join original worker/Job/readers and source IO before closing source handles.
Unknown write, seal, close or accounting acknowledgements remain retained and
cannot authorize another attempt. Copies stay charged after close; source
retirement grants no candidate-output credit or deletion/recovery authority.
The Node authority/reservation handoff, worker bootstrap/live lease, full native
producer, hard storage enforcement and actual Windows/runtime qualification are
separate pending controls. In-memory ABI fixtures do not qualify those controls
or any parent criterion. The existing safe loader and model-quality policy stay
unchanged.

The optional public training-progress read uses the original accepted task only.
Threats include changed selectors, callback replacement, stale client/host/read
authority, reply mutation during permission checks and private fields in numeric
status. Capture the original callback and receiver, freeze copied requests,
copy/close replies before later waits, latch observed read loss and reauthorize
before disclosure. Each host, transport and SDK checks operation, workspace and
exact task/plan correlation. Exclude samples, prompts, paths, logs, raw errors,
loss and quality claims. Cancellation stays private. Missing support cannot
resolve another runtime or task. The original reader's existing observation and
owned retirement/cleanup remain under accepted business control; caller read
permission supplies no new acquisition/start/Save/native or Root authority.

### Correlated cached training completion seam

The original task book can map its existing private cached completion to a
closed training-review DTO. Preserve original actor/client/workspace/host and
accepted ledger task/plan/proposal lineage. Capture the optional original
callback and receiver, detach its bounded passive reply before later policy
waits, and recheck read authority before disclosure. Missing cache or capability
must not invoke progress, runtime, file reads, task discovery or Save.

The contract independently copies and validates exact task or plan selection,
workspace, bounded provenance and candidate fields, and finite historical
measurement-only comparison. Reject unknown/private fields, executable getters,
credential-like identifiers and unsafe candidate text. Keep readiness, file,
hardware and quality sentinels explicitly unqualified; no measurement implies
quality acceptance or permission to register. This codec/book seam enables no
public operation, Root wiring, native/model effect, new grant or parent pass.

### Configured training completion transport boundary

`models.review-training` now has an explicit, configured-only read path through
both original host compositions and transports. The existing MCP workflow tool
uses `completed-training`. The original task book remains the sole cache owner;
no new task, provider, runtime or file fallback is resolved. Preserve the old
private completion API and require original plan-review client/workspace/host,
current Model read and the owning host's fresh authorization.

Treat callback results as untrusted metadata. Capture the original callback and
receiver, detach selectors and replies before asynchronous policy waits, retain
observed registration/read-lifetime loss, and reauthorize before disclosure.
Each transport and SDK independently checks operation, workspace and exact task
or plan-step. Deny extra/private fields, mismatched replies and forged readiness,
quality or Save claims. Missing cache is a closed source-not-ready failure.
Only an existing fixed comparison can be reported, marked measurement-only;
this read performs no scoring. No Native/model effects, Root activation,
resource grant, candidate Save or real-host/parent qualification is granted.

### Original training startup admission

An approved task can lose permission while installed-runtime or filesystem
checks await. Host admission alone cannot authorize the next construction or
resume. Bind the private original request/control capture to its exact foundation
reservation. Recheck captured business permission after relevant waits, including
the low-level Node filesystem preflight, then apply a synchronous currentness
fence before dispatch. Do not serialize a callback, ready flag or request ID as
that authority. Keep async permission outside void currentness callbacks.

Publish original flight identity before callbacks run. Reject foreign/unguarded
coalescing, getters, replaced methods and asynchronous currentness. Preserve each
observed denial on its original capture. Revoke ready startup state if the final
admission check fails. A successful handoff ends the startup-specific check; it
does not replace continuing task policy or the host's worker ownership. Original
Stop/retirement stays available without renewing task permission.

Lost or denied preparation retains original reservation and worker uncertainty.
Neither worker close alone nor a missing app/task can establish source/input/
output settlement. No new cleanup, retry, physical grant or capacity credit is
provided. Protected source/bootstrap, full native resources and actual host
qualification remain separate. Causal tests use inert process/API suppliers and
do not execute a model or score output quality.

### Preparation-only observed Model graph

Retain the actual original ModelRead owner and complete selected binding through
the private application/runtime path. Capture methods and receivers before
waits. ModelWrite or serialized metadata cannot grant this read. Close the
source callback when preparation ends; late replies cannot revive it or change
accepted-task business lifetime. Bind actual IO to the exact module-owned
capture and original reservation before any file await.

Use explicit finite roots/graph bytes/time/buffer policy, without defaults or
capacity credit. Inventory every flat entry; reject unknown names, directories,
links, hardlinks, case aliases and unsupported formats. Check original opened
objects, root/path facts, complete inventory and EOF. Hash in two bounded
passes, with at most twice the graph byte limit read. This catches tested
same-size content changes when filesystem timestamps do not reveal them.
Keep approved logical Model fields unchanged. Reread the current saved Model
after both hash passes and every original file close. Reject revision, selected
path or ModelRead loss during those waits. No source-file IO follows the final
authorized full-binding Model read.
Paths, objects and raw errors stay private.

Retain opening/read/directory/close flights and returned objects before further
callbacks. Timeout is a failed observation, not completed IO. Close uncertainty
keeps its original owner and never authorizes another close, global release,
worker fallback or retry. Require own IO retirement before observation success.
Repeated stat/hash checks still do not establish simultaneous immutable native
custody against adversarial writers. The subsequent original controller must
acquire/copy/rehash under actual protection and measured reservation, then bind
the real inherited worker borrower. Full producer, output accounting, Save,
public Roots and actual hosts remain pending. Synthetic-file tests establish
software behavior only; no actual model, Native controller or quality run occurs.

### Protected original worker training inputs

The actual original bootstrap validates the protected Model graph before issuing
its private lease. An input copy binds only that registered lease, the exact
original definition and correlated staged payload. A copied record, arbitrary
path or ready field cannot substitute. Retain the input owner before supplier
callbacks and deny another binding after possible acquisition. This source path
still supplies no default complete producer or public activation.

The finite input manifest preserves all approved settings and exact roles,
formats, digests and byte counts. Accept only the existing supported media,
16 datasets plus their approved recipe, one complete flat directory and existing
dataset/recipe byte caps. Recheck actual Model custody and captured business
admission; denial stays sticky. Explicit capacity/reservation configuration is
mandatory. Reuse the actual Model copy protections: allocation before writes,
parent-relative local Native handles, complete inventory/hash/readback, denied
links/reparse/alternate streams, exact identities/access and private sealed
ACL/OWNER_RIGHTS. Neither directory sharing nor a successful status alone proves
protection.

Every Native call retains its original slots, buffers and handles. Unknown
returns or closes remain owned and cannot repeat. Copy-IO closure retains the
disk charge; it does not authorize deletion, capacity release, reader/worker
settlement or output Save. Full producer, output protection,
concrete durable reservation, crash recovery and actual-host qualification remain
pending. In-memory API tests do not grant physical effects or score model quality.

Serialize input operations and original Model inspection through the genuine
lease lock. Transfer only the exact known idle Native ledger to a request thread;
retain its original thread/flight on any unknown return. Recheck lease identity,
pre-borrow state and currentness after callbacks. Refuse held/unknown or reentrant
operations without waiting or new effects. A bound input owner fences Model-only
borrowing, including after its copy-IO closure. Only the joint live view below
admits protected input loading; copy status cannot bypass that admission.

### Joint protected Model and input loading

Only an actual registered completed input graph and original Model lease can
issue the joint view. Capture the already-loaded fixed worker schema and exact
staged request before callbacks. Add only declared defaults and omit the
separately bound workspace field from the training DTO. Refuse any normalization
that drops/coerces supplied settings or nested data. No standalone-controller
context, raw field, callback, ready flag or copied record grants a worker view.

Serialize one actual borrower-thread handoff of known idle Model/input Native
ledgers. Require the exact sealed request and repeat actual Model/input graph,
read-only access, protection and currentness checks. Partial, closed, forged,
changed, reentrant, wrong-thread, unknown or expired inputs fail before SDK work.
Keep unknown slots/buffers/thread ownership and deny another effect or fallback.
The fixed loader passes captured references privately to the existing data reader;
approved logical fields and dataset history are unchanged. Public tasks cannot
supply a private alias/view or choose a loader.

Borrow exit retains native guards and byte charges. It is not reader/worker/Job
retirement, output ownership, deletion or storage credit. Full native producer,
protected outputs, concrete durable reservations, Root/host composition and actual
physical qualification remain pending. Component tests use in-memory Native
replies, controlled suppliers and synthetic local data, without model scoring.

A path tuple is not continuing authority. The fixed loader captures a private
use object with the genuine view, same typed request and original resolver/
serializer, then rechecks after progress/import/supplier callbacks and before
owned SDK/output dispatch. No caller-supplied guard/provider is accepted. Latch
actual Native/currentness loss permanently for that view; restoring protection
cannot revive it. Preserve nonpoisoning foreign-thread/wrong-request denials.
Retain guards, Native uncertainty and byte charges on failure. Cooperative
dispatch checks do not prove supplier-internal instant revocation, protected
output/cache custody or SDK/lazy-reader/worker retirement; those stay pending.

### Original streamed training output custody

Protect generated byte containers with one actual joint-view-bound Native owner.
Retain that owner before reservation/admission callbacks. Refuse model-only,
forged, wrong-thread, changed, expired, reentrant and uncertain bindings; no raw
output path, descriptor or ready flag grants custody or candidate readiness.
The finite profile accepts only declared positive sizes and flat supported
safetensors/configuration/tokenizer filenames matching the approved method.
Reject pickle, executables, path components, duplicates and unsupported shards.

Charge the explicit exclusive capacity before effects and verify allocation
rounding before creating the fresh namespace. The shared Model/input/output
planner also compares all rounded file units with the original volume handle's
available units before creation. Invalid or insufficient facts deny with charges
retained. This observation cannot guarantee future space, reserve directory or
metadata overhead, establish a quota, or justify retry/release after a later
allocation failure. Reuse atomic private creation,
then precreate and allocate the entire empty inventory and seal every file and
the directory before source reads, iterator callbacks or private writes. This
keeps payload bytes out of an incompletely sealed namespace. Write only through
original creator handles and preserve each copy checkpoint at data transfer;
never reopen a path for mutable control. Source fixtures prove the sequence and
empty failure retention, not actual Windows write-after-seal or crash custody.
Preserve the existing
DACL/OWNER_RIGHTS, exclusive writers, bounded chunks, hash/flush/readback, sealing,
complete inventory and retained read-only identity guards. Check actual joint
custody and currentness after reservation and iterator callbacks and before
owned writes. Short/extra/wrong-type bytes, supplier failure, foreign inventory,
link/identity/protection changes and unknown Native returns cannot publish a
sealed result. Latch failure and retain slots, files, guards and charges.

There is no output deletion, adoption, retry or quota credit. Borrow exit does
not retire SDK/cache readers or the original worker. Synchronous supplier calls
still need the full producer's actual Job/deadline enforcement; cooperative
checks alone cannot preempt them. The fixed serializer, model-format validation,
durable reservation, Save, full producer/Root and actual-host qualification remain
pending. Synthetic byte-container ABI tests prove no model score, physical
Windows enforcement, complete runtime or parent qualification.

Reservation checks are callbacks as well. After all captured business and
reservation callbacks, the output guard repeats the fixed original joint-view,
request and Native custody proof before charge/create/write/seal effects. Keep
one recursion latch across that complete check. An eventual rejection after a
write is insufficient. The causal regression preserves the original failure
and requires zero effects after callback-induced joint-authority loss.

Safetensors framing has a separate finite metadata/header/byte boundary. Capture
known dtypes, bounded names/shapes/counts and byte-supplier references before
iteration. Include exact contiguous offsets and header bytes in the reserved
file size; do not collect the complete tensor data. One consumer thread may
advance a stream once. Malformed, oversized, short, extra, foreign-thread and
reentrant input fails permanently with fixed diagnostics. Keep original supplier
references; do not infer SDK-reader shutdown or close foreign suppliers. The
codec imports no SDK and grants no Native custody, model validity, Save or
runtime readiness. Actual fixed SDK extraction/reader compatibility, full
producer, protected durable quota and physical/host qualification stay pending.

Validate checked dtype-bit times nonzero-dimension products even for empty
tensors. Otherwise a zero can hide consumer-stride overflow in an apparently
empty, bounded file. Keep that arithmetic check separate from the actual stored
byte budget; valid empty shapes remain supported. The original red/green
reproduction and independent checked-arithmetic probe remain inspectable.

The dense tensor byte adapter binds the genuine live joint view and exact
request before touching already-selected SDK tensors. Capture fixed loaded
class operations and exact tensor references; refuse unknown types, dtype,
layout, device, negative/conjugate/noncontiguous views or unbounded metadata.
No arbitrary reader, guard, imported engine or path supplies authority. Check
the finite byte plan before transfer and use only bounded blocking CPU copies
and byte views. Recheck original currentness and tensor identity/version around
owned SDK calls and final completion. This is cooperative checking, not atomic
freezing of all tensors or instant cancellation inside a supplier.

Retain one SDK call slot before entry and any returned object before post-call
checks. Unknown/lost replies and observed mutation/lifetime loss cannot retry,
seal output or release custody. Successful calls clear the slot rather than
retaining a model-sized sequence of copied buffers. The Native output owner
independently checks every effect. Inert SDK/Native tests qualify no installed
binary, real CPU/GPU, model/PEFT selection, configuration export, full producer,
durable quota, Save, SDK/worker retirement or actual-host/parent outcome.

Recheck the stream's own failure latch and thread after original-view callbacks.
A caught reentry cannot yield bytes or reach a Native write. Validate actual
returned flatten/slice dtype, device, length, stride, width, offset, pointer and version
before CPU transfer; a requested bounded slice is not proof of a bounded reply.
The causal regressions retain failed after-latch emission and oversized-copy
evidence alongside corrected zero-effect denials and unchanged positive cases.

A previously read version is not a coherent snapshot. Reread fixed readonly
metadata after SDK calls and final original-view observers; reject any visible
shape, dtype, device, layout, quantization or version change. Bind CPU dispatch
to a private registered-source/start/length record and recheck fixed readonly
shape/dtype/device/version after the last observer. The record is data, not a
caller-selected guard or permission. No retry/stabilization loop or atomic
freeze is claimed. Preserve the visible-mutation oversized-copy reproduction
and corrected zero-copy evidence; real SDK/resource/host proof stays pending.

### Fixed trained-weight selection boundary

Bind private embedding observations to the actual loaded model and carry them
only through the fixed PEFT wrapper handoff. Require a genuine live joint view,
exact request and one retained selection slot before supplier access. Capture
the original model state receiver and fixed loaded PEFT getter; refuse another
model, foreign/free state callback or unknown SDK/configuration. Preserve resized
or explicitly targeted embeddings through a Boolean option. Never choose PEFT
automatic provider/config discovery, install, arbitrary getter or ordinary retry.

Invalidate embedding observations before suppliers run. A partial resize or
lost result keeps that use unavailable, including after a later no-op. Check
private model/observation, configuration targets and request after supplier
callbacks. Keep the fixed LoRA/no-bias/no-DoRA policy and no auxiliary saving or
trainable-token overrides; read plain configuration fields after the final
live-view callback. Bound mapping counts and retain references rather than copying weights.
Malformed/empty/broad states, unknown observations, revoked lifetime, settings
drift and unknown replies cannot reach a tensor transfer or supply Save/readiness.
Retain original methods/results and a fixed failure-stage label privately; do not
serialize SDK objects, paths, provider data or errors into public diagnostics.
The dense stream and Native output owner retain independent checks. Controlled
fixtures qualify no installed SDK/model, provider effect, quality, complete
producer, durable quota, Save, SDK retirement, physical/host or parent outcome.

### Protected training metadata capture

Bind model configuration and fast-tokenizer export to the original private use
and its actual weight selection. Keep one attempt and original SDK operations,
arguments and returned objects privately, including unknown failures. Do not
expose those objects, input locators or raw errors through diagnostics. Recheck
the current request and original model/tokenizer/configuration binding around
suppliers. Caller JSON cannot select a metadata callback or confer Save authority.
Read actual backend/configuration references after the final authority callbacks;
retained earlier receivers and equal exported bytes alone do not prove currentness.
Keep the independently reproduced replacement failures and original receipt with
the fixed candidate's regression and separate review evidence.

Use only the loaded local SDK metadata methods. Refuse custom-code exports,
unknown types, cyclic or oversized metadata, nonfinite numbers, malformed or
duplicate-key tokenizer JSON and changed captures. Preserve added-token behavior,
special tokens and templates; replace private adapter base locators with the
approved logical ID. Produce immutable bytes, never invoke SDK path writers or
provider/config discovery. The Native output owner still enforces its own guards.
Controlled fixtures do not qualify atomic SDK state, installed readers, physical
effects, durable quota, complete producer, Save, retirement or actual hosts.

### Private protected output driver

Bind one output attempt to the genuine original use, its actual selected stream
and immutable metadata package. Retained closure identities refuse replacement
streams or packages, including before writer construction. Keep constructor and
graph state on failure; neither an error nor a lost reply authorizes retry,
deletion, credit release, fallback, Save or public activation.

The fixed task-owned graph specialization preserves the original Native guards.
Run SDK observer callbacks first, then the complete original Native/resource
proof, then only passive typed-request and SDK-binding comparisons. Never append
another callback-bearing proof after the original resource check. Preserve the
independent post-withdrawal write failure and failed receipt with corrected evidence.
Final SDK readers use captured built-in field descriptors and static-definition
witnesses, not virtual property getters. Only direct fields and the fixed loaded
fast-tokenizer/PEFT layouts are supported; changed definitions or field paths deny
without executing the new getter. Real SDK qualification remains separate.
The PEFT profile binds `_is_prompt_learning` to literal false and rechecks its
static definition. A prompt branch, unknown branch or altered dispatch field
cannot reuse the nonprompt base-configuration witness.
Latch reentry failure even if a callback catches it. Exact captured files, bounded
chunks and tensor-size-based shard admission precede output effects. Unsupported
multi-shard output is refused; ordinary serialization is unchanged. Captured
types and fixed functions cannot be selected by request JSON. The reservation
interface is not a durable quota implementation or a measured hardware budget.

Controlled SDK/in-memory ABI cases verify software composition and denials only.
Actual training/checkpoint integration, full Native producer, durable accounting,
installed SDK/reader, retirement, separate Save and physical/host acceptance remain.
Test teardown removes only explicitly owned in-memory fixture registry roots after
retirement assertions. It releases no real file, resource credit or retained stage.

### Original trainer history in the protected output

Retain one original private trainer attempt before SDK operations. Capture the
fixed driver and run identity before callbacks, recheck original view/settings
and binding snapshots at owned boundaries, and latch caught reentry. Foreign
threads cannot poison the original owner. Keep failed and cancelled attempts;
never retry to replace uncertain effects. Retained trainer/collator/result
references are not SDK or worker retirement proof.

Accept only bounded plain finite numeric metrics and step/loss observations.
Reject oversized, malformed, nonfinite and changed data; do not export raw SDK
errors. Immutable record bytes cannot be rewritten through returned mutable
containers. The original metadata package limit and exact Native inventory,
allocation, ACL, hash/readback and live-resource checks still apply. The only new
filename is the fixed flat `training-run.json`; path variants confer no authority.
The manifest's unknown validation and false checkpoint-file verification prevent
these records from granting model readiness, resumability, Save or parent passes.
Controlled tests establish no real model score, physical producer/accounting,
complete orchestration/checkpoint ownership, retirement or host qualification.

Private trainer dispatch captures the loaded class operations before SDK and
progress callbacks, then binds their original receiver. Later instance/class
method replacement cannot fabricate completion. Ordinary no-view dispatch stays
unchanged. This is an owned call-boundary check, not an SDK-internals sandbox.

### Finite checkpoint and candidate namespace ownership

Keep one original output-family owner, not repeated standalone output admission.
Require the genuine borrowed joint view/request, at most 16 fixed distinct fresh
sibling configurations and an explicit summed byte cap. Bind before external
method access and capture original receivers/methods. JSON, copied IDs, another
view/request, changed controls/configuration or a forged family cannot mint a
member. Ordinary standalone output keeps its one-owner guard.

Retain each graph before suppliers. Actual Native sealing, not an asserted ready
flag, permits the next namespace. Original exact inventory, allocation, private
ACL/OWNER_RIGHTS, bytes, hashes/readback, time, thread and live-view/resource
checks remain authoritative. One per-member charge and the finite aggregate
ledger cannot release attempted capacity. Unknown writes/charges, lost authority
or caught reentry freeze further acquisition and preserve custody. Wrong-thread
preconditions do not poison the original owner. One-use retention acknowledgement
after business withdrawal is accounting only: it does not refund, revive, delete
or transfer ownership. External measured exclusive capacity and durable accounting
still require their own implementation and evidence. Inert ABI tests grant no
physical effects, SDK checkpoint/optimizer behavior, complete producer, retirement,
Save, host or parent qualification.

### Fixed serializer and finite family composition

Pin the Native family type and passive snapshot/failure helpers before SDK
callbacks. Bind one serializer attempt to the genuine original family, same view
and request, exact declared next namespace and original controls. The fixed
repository-owned graph constructor still performs actual Native member admission
and all existing file/resource guards. Passive family map checks add no supplier
callback after final resource proof. Reject changed helper/binding references.

On any serializer preflight, write or postflight failure, freeze the original
family using the fixed Native invalidator. Retain its bytes, graph and attempted
charges without retry, fallback, deletion, adoption, refund or Save. An unregistered
forged object cannot select a real family's state. Source-only composition proves
no physical effects, actual SDK checkpoint policy, complete producer/quota,
installed reader, retirement, Save, host or parent qualification.

Installed safe-format readers independently check copied synthetic fixed-writer
output: exact F32 weights, SDK-generated tokenizer backend and truncated-weight
refusal. Fixtures restore SDK module tables before the real consumer runs and
write only their disposable test copy. No pickle, remote code, provider discovery,
SDK path-writer fallback or model-quality score is used. Format compatibility
does not grant model reload, Native custody, checkpoint execution, producer,
retirement, Save, public activation, host or parent qualification.

Limit integer-key conversion to full-model root `id2label` and `pruned_heads`.
Accept only exact nonnegative integers within the JSON safe-integer bound and
existing strings; refuse converted-key collisions, bool/float/custom keys and
unknown integer maps. Never call arbitrary key stringifiers. Preserve original
byte/node/depth/cycle, path stripping, code refusal and currentness checks.
Controlled local configuration/tokenizer reload is no model execution or broader
reader/producer/host qualification; tuple-keyed generation bias remains denied.

Failure authority binds only after the fixed Native snapshot proves the family
belongs to this original view/request. A different genuine family cannot be
frozen by a mismatched serializer invocation.

### Original checkpoint schedule and SDK argument boundary

Resolve only the family on the genuine original joint model/data view. Retain one
opaque task/binding/snapshot identity before SDK setup; Native code never executes
that snapshot. Failure authority begins only after successful original ownership,
so duplicate or foreign owners cannot poison another task. Preserve thread,
request, helper, copied inventory and finite byte/count checks. Admit exact
positive integer steps/cadence/retention, at most 15 model snapshots plus final
output, and no rotation or implicit epoch schedule. No unbounded tuple allocation.

Guard original output permissions/reservation around SDK arguments and recheck
passive proof after each supplier. Caught reentry freezes this family before
another supplier. Disable ordinary SDK disk saving for bound private arguments;
model-only snapshots cannot claim optimizer/RNG resume. The fixed private Trainer
save override uses the original protected writer; missing arguments or original
binding cannot restore SDK path saving. Keep ordinary unbound behavior and the
default-off Root. No actual installed-SDK/model/quality/native process, complete
producer/quota, final candidate, retirement, Save or host/parent qualification
follows from these controlled source checks.
Do not infer absence of checkpoint authority from a missing local slot. Resolve
the actual Native family/owner before any SDK argument path. The retained owned
binding must handle failures during imports, device checks and construction,
freezing only the proven original family without a later member, refund or retry.
Validate passive original proof before accepting an already-ready duplicate as a
no-effect precondition; a forged record or changed property cannot escape cleanup
of authority. Failure handling retains data and is not filesystem deletion.
Do not mark an opaque shared binding failed unless the retained Native marker
proves both this use and that exact binding. A foreign denial or reentry must not
change the genuine owner's state. The original-thread read-only marker remains
inspectable after failure, but grants no IO, retry, refund or lifetime renewal.

Bind the loaded training entry, owned save/refusal methods, original receiver,
model, tokenizer, arguments and exact next step before a save can acquire a fresh
output sibling. Each child export retains original view/request and active-save
proof across SDK callbacks. A missing/duplicate/reordered save, wrong receiver,
revocation, changed dispatch, lost binding, caught failure or reentry must stop
the original attempt. A foreign receiver supplies no failure authority over it.
Only an exact sealed Native family member can count as a saved checkpoint.
Checkpoint run metadata identifies running training and pending validation;
it grants no completed-candidate or model-quality claim. Preserve attempted
capacity and the final candidate slot without rotation, deletion, refund or retry.
Refuse ordinary SDK path saving/resume/Hub operations. SDK internals are trusted;
this component does not supply native physical or arbitrary-code isolation proof.
Only a registered immutable child proof can reuse the same original parent's
live view/resource check. A caller-set guard cannot replace that authority.
Check fixed passive parent/save/step and child identity after the final Native
callback and before the next write, with no intervening observer. Preserve the
causal late-write failure and corrected zero-write denial. Registry values remain
weak so the proof lookup cannot keep an otherwise retired run alive.

The final trained result may consume the reserved last sibling only after the
original driver and all required snapshots complete. Freeze original Native seal
facts and bounded run history before suppliers; bind the final attempt and child
proof to their exact identities. Never adopt mutable facts first encountered
after SDK metrics callbacks.
The fixed writer captures facts before another callback and validates that same
state through original seal readback and final passive checks. Checkpoint saving
retains immutable originals before returning to SDK code; the fixed internal
driver hands them back before any post-driver observer. Capture and check the
original finalizer before SDK execution so replacement cannot skip final sealing.
Capture all three completion helpers from one fixed module tuple when the original
Use is created, before any SDK loading. Request snapshots must check both tuple
and function identities. An earlier callback must not select a forged seal reader
for a fresh child or standalone writer; Native readback alone cannot attest facts
invented by a substituted display reader.
Reject early, foreign and wrong-thread callers
without failing another owner. A completed duplicate grants no further effects;
caught reentry during an active owned export invalidates that attempt. Recheck
parent/child/history and checkpoint facts passively after the last Native callback
and before every write. Preserve failed files and capacity without fallback,
deletion, refund or retry. Hash/size facts describe written checkpoint bytes and
must not be presented as reader validation, quality, custody or Save authority.
Keep actual producer/data-cache, durable quota, protected reader/custody, owned
retirement, Save and real-host qualification pending; no public Root is enabled.

### Original training task identity

Keep private run identity tied to the original verified bootstrap task UUID.
Capture it from integrity-checked bytes before later Native observers, and never
first-adopt a later edited definition ID. Metadata lookup requires the exact
active view, request, thread and original source record; it grants no IO, approval,
task issuance or Save. Reject missing/malformed/foreign/spent identities without
poisoning another owner. Capture fixed source/task resolvers before callbacks and
check their identities and original task before and after live observations.
Never invoke a replacement during the recheck or fall back to ordinary naming.
Keep ordinary training compatible and all producer/resource/custody/retirement/
Save/actual-host qualification separate.

### Approved text-training settings and SDK seed boundary

Do not silently drop selected seed, scheduler or evaluation cadence. Reject
malformed/oversized scalar choices and interval evaluation without a validation
split before output/model setup. Apply an explicit bounded integer seed through
the existing pinned SDK, never a request-selected callable/provider. It precedes
model/embedding/adapter initialization and matches the Trainer seed. The private
loader compares the exact original request and checks authority on both sides of
the seed callback; a loss cannot continue to tokenizer or model loading.

Preserve all local-only/safe-format flags, defaults and resource/actor controls.
A seed supplies no hardware determinism, quality, admission or additional model
execution authority. Focused inert settings/callback tests supply no actual model
score, producer, native resource, checkpoint, retirement, Save or host pass.

### Protected training data caches and callback serialization

The general Datasets mapper can fingerprint a closure and write cache files.
The private path instead requires exact plain in-memory train/validation splits
and explicit opaque fingerprints. It captures the SDK mapper before callbacks,
disables cache reuse/files and multiprocessing, and maps fresh private views of
captured Arrow values after removing schema feature metadata from the private
copy. Image/audio paths stay literal data and cannot activate SDK file/URL
decoding. Keep original input metadata intact. Recheck permission and wrapper/Arrow identity on both
sides of every row callback. Deny foreign, custom, disk-backed, empty or held-out shapes
and callback loss without publishing a partial result or falling back to paths.
Installed-SDK synthetic tests deny writes, network and capability fingerprinting.
This is a data-preparation component, not proof of input byte custody, hard total
RAM/disk enforcement, complete training, cleanup, Save, quality or host operation.

### Original training dataset handle consumption

Do not treat paths or mutable copy metadata as dataset-read authority. Retain
original inventory, handles, identity, native numbers and principal before later
callbacks. Require the exact registered view, request, thread and original owner.
Reserve one read before seek/read effects. Recheck current source/permission and
pure bindings around bounded reads, including EOF and the final callback.
Return nothing until every dataset size/SHA verifies; exclude the recipe.
The final original admission check follows the last Native observation. Only
fixed passive bindings may follow it before the effect; passive checks cannot
dispatch a replaceable Native number method or virtual scalar equality.

Foreign requests do not poison another owner. Owned reentry, revocation,
corruption, early/trailing EOF and changed bindings stay failed without partial
results, path fallback, refund or retry. Unknown Native outcomes retain call
buffers, handles and the read marker; they do not authorize closing resources
or proving worker/Job retirement. Synthetic ABI tests supply no physical Native,
parser, complete resource/producer/custody, Save, model-quality or host pass.

### Protected dataset parser inputs and decoder activation

Only the captured original held-handle reader supplies private training bytes.
Validate the original Use before captured-loader dispatch; a replaced module
helper cannot bypass it. Reject foreign threads before changing the owner's load.
Reserve one load before imports; guard original permission/view/request/helpers
around observers and never use paths, Dataset builders, caches or remote readers.
Do not publish partial splits or raw parser exceptions. Owned reentry, helper
replacement and lost authority permanently refuse that attempt. Ordinary loaders
are unchanged and are never a fallback. Remove feature metadata before Dataset
construction so image/audio references remain literal data.

Parquet's public metadata API can invoke registered extension deserializers even
when Arrow extension conversion is disabled. Use the exact pinned 25.0.0 fixed
footer reconstructor on validated PAR1 bytes, never pickle or `read_schema`.
Reject ambiguous raw schema-key occurrences before relying on a collapsed metadata
dictionary. Strictly decode and validate the IPC envelope, refuse extension tags
before the data reader, and reject external column paths. Conservative reserved
text refusal is explicit; no unsupported decoder or supplier fallback follows.
Synchronous memory-buffer/chunked parsing preserves current encoded byte limits,
but compressed/decoded expansion still needs the pending original resource owner.
Synthetic installed-SDK denial tests grant no hard RAM/disk bound, complete
producer/custody/retirement, Save, model accuracy, Native or host qualification.

### Protected result structure validation

The private fixed consumer must bind these data checks to its original completed
Use, pipeline, view/request/thread, training history, finite family, graphs,
configuration and inventories. Capture the original reader/parser and pure
summary helpers before observers. Reserve one owner attempt, exhaust all original
streams, recheck bindings, and compare run ID, start time, method, checkpoint steps
and final task. Require final history/manifest file hashes to match the retained
producer bytes. Keep only immutable bounded summaries, not every checkpoint's
metadata or weight body. Capture the exact resource/business methods already held
by the Native family and their reservation/admission owners before SDK callbacks.
Bind them in the
checkpoint's passive snapshot. After final resource observations, call that
original permission method last, then only passive same-attempt/binding checks
before publication. Require exact string states before comparisons, without
calling substituted equality hooks. Deny helper replacement, substituted lineage/graphs,
reentry, incomplete batches, repeated attempts and lost original permission.
Wrong-thread attempts do not poison the owner; owned failure retains graphs,
handles, charges and failed history. This private composition does not retire
workers or IO, refund resources, Save files, publish task success or enable a
default producer. Actual Native/resource/retirement/host proof remains separate.

Treat result chunks, descriptors and declared history as untrusted data. Require
exact primitive types, finite current filenames/methods, explicit original byte
bounds, ordered offsets and every size/hash/EOF. Exhaust the source even after the
last marker; later original authority loss must prevent a report. Refuse duplicate
or nonfinite JSON, unsafe code declarations, malformed/oversized safetensors headers,
unsupported dtypes, invalid shapes/checked strides, gaps/overlap/trailing tensor
bytes and inconsistent full/adapter or final-record links. Require the existing
single running checkpoint record or the complete final pair; verify the declared
manifest filename and matching task. Never downgrade an incomplete final record.
Apply the existing nonempty `auto_mapping` restriction to configuration data,
without reclassifying vocabulary tokens as executable declarations. Accumulate only the
existing bounded metadata/header profile; discard weight bodies. Decoded JSON RAM
still requires the original measured resource owner and process limits.

Never open a result path, select executable objects/code/providers, run a model/SDK
or write a validation report from this pure helper. Structural facts are mutable
internal data. They grant no Native identity, actor permission, checkpoint proof,
task completion, resource credit, retirement or Save. The future fixed producer
must compose original custody and exact task lineage before publishing a candidate.
Real native/resource/producer/retirement, training, Save and host gaps remain open.

Use a fixed check that executes the exact model-validation file, including a
synthetic fixed-producer/original-reader integration. Declare those fixture inputs
and retain their existing checks when they change. Test missing or
nonregular coverage inputs, unknown/explicit broader paths and real fixed-command
execution. Do not accept caller-selected commands or suppress other coverage.
Synthetic parser tests and tiny installed-format serialization supply no model
quality or physical Native proof. Preserve an unavailable ordinary symlink test
as a platform gap; do not manufacture its pass.
For the known parser/routing scope, reuse the existing closed-scope controller
selection. Bind the actual related-suite argv to the receipt and retain complete
model/Native command execution with unchanged limits. Require every supporting
file to be regular and present. Unknown, mixed or incomplete scope and explicitly
requested generic coverage must retain broad discovery. Do not present a focused
feature receipt as final comprehensive qualification.

### Original sealed-output byte consumption

Freeze output inventory/configuration and original live Native dispatch before
supplier callbacks. Bind each sealed file's original hash, identity and held
handle number, then the sealed root, before later observers can replace graph
metadata. The reader must not adopt mutable records as its source of authority.
Validate static graph class namespaces before registry lookup or passive field
reads. Refuse virtual field descriptors and custom attribute/hash/equality hooks;
ordinary protected SDK subclasses remain supported while this property holds.
Reserve a single registered stream on the original view/request/thread before IO.
Wrong callers do not poison the owner; caught owned reentry fails permanently.

Use fixed Native inspections and call-ledger mechanics. Check file/root identity,
sealed ACLs and finite inventory; recheck original Model/input custody and resource
authority. Original business admission is the last callback before seek/read or
publication, followed only by passive bindings. Never call an old producer tensor
snapshot or copy-preparation guard to validate sealed checkpoint reads. Original
task/resource lifetime and permission still apply. Bounded chunks are provisional:
verify each file's original size/hash and actual EOF before its empty marker, and
every file/root/authority again before stream completion. Abandonment is no pass.

On unknown Native outcomes retain the attempted stream, pending buffers, original
handles and accounting. Do not retry, reopen paths, close IO, delete, return credit
or infer Save/format validity. Fake ABI/content denial tests cover this component;
real native ownership, structural validation, producer/resource handoff, permanent
retirement, actual fine-tuning, Save and host qualification remain pending.

### Original protected training pipeline composition

Joining private stages must not restore the ordinary directory/cache/serializer
path. Capture the original helpers, reserve one attempt and bind a genuine finite
output family before input/model effects. A weak, privately retained passive proof
binds the original task/view/thread, dataset wrapper/Arrow identities, model,
tokenizer, arguments and exact Trainer splits through callbacks and progress.
Checkpoint/final export closures capture the original proof and resolver before
callbacks. Check its fixed passive snapshot after the last Native/resource
observer; no new observer may follow it before the write.
Foreign callers cannot poison the owner; caught owned reentry or changed helpers,
data, permission or progress fail the attempt. Do not publish raw exceptions,
partial results, synthetic success or an automatic Save. Keep original output and
accounting retained; cancellation/failure does not prove stopped workers or IO.

Only a genuine sealed internal final graph can leave this pipeline. It remains
unvalidated staging, not a model-use, publication, custody-transfer or release
grant. Default product roots and normal training remain unchanged. Original
resource/producer ownership, protected file validation/custody, permanent
retirement, separately approved Save and real-host qualification remain pending.
Synthetic SDK/Native feature tests supply no actual model or accuracy result.

### Original saved-output IO retirement

Security-relevant assets are original native handles, retained staging and its
disk charge. Supplier callbacks and mutable result metadata must not select a
close target or manufacture completion. Before those callbacks, retain the
original native owner/dispatch, each actual-created handle/slot/acknowledged
number, positive close result and original accounting method. Keep original
charge-attempt/acknowledgement facts separate from mutable graph flags.
Tie the acknowledged number to the successful original `NtCreateFile` or
`OpenProcessToken` call and its destination slot captured before the error reader.
Bookkeeping, inherited observation and post-preparation additions confer no close
authority. For family members, bind the genuine original accounting record,
methods and owners. Reject changed wrapper fields before closure and compare
passive bindings after each captured accounting callback, including its last ACK.
Validate exact boolean flags against original private charge/retain facts and
exact integer capacity against the captured maximum before closure and after
callbacks. Virtual metadata must never execute truth/equality hooks. A prior
positive original retain ACK may be reused without repeating accounting.

Only the genuine graph and original thread can retire this copy. Serialize with
writing/reading, latch the retirement before effects and permanently deny further
stream advancement. Close only original known IO; skip only a ledger-proven
positive close. Check passive bindings after each close and the retained-charge
reply. Reject virtual owner/handle access before invoking it. Do not depend on
expired business or SDK observers to clean up already-owned IO.

Wrong graphs/threads or busy IO do not consume the attempt. Unknown native calls,
changed bindings, partial close, owned reentry or lost accounting replies retain
all recovery custody and prevent another attempt. Do not reopen, adopt, move,
delete, change ACLs or refund bytes. In-memory ABI denial tests cover this local
barrier only. No public producer, Save, SDK/model/input/worker/Job/global
settlement or actual-host qualification is granted; those gaps remain pending.

### Original private training task completion

The protected original-view loader must branch before ordinary mkdir, temporary
allocation, SDK serializers or cancellation deletion. Run only its fixed
pipeline and original result checks. Bind the genuine task/view/thread, fixed
helpers and the complete original Use/checkpoint-slot/snapshot claim before SDK
callbacks. Failed or foreign claims cannot select another owner's cleanup.

Retirement captures the finite family's original members separately from mutable
member metadata. Refuse busy IO before consuming the attempt. Once entered,
permanently deny new members, close only original registered copies through their
fixed barriers and keep all byte accounting. Unknown, partial or reentrant
outcomes cannot retry, delete or return credit. Cleanup does not call stale
SDK/business guards or trust a mutable status field as its effect latch.

Prepare a bounded candidate/result before output IO closes. Preserve the old
live proof semantics; use a separate passive closed-family proof afterward.
Original Model/input currentness precedes captured resource and business checks.
Business is the final observer. Compare only passive original claim, helper,
schema and closed result data before disclosure. Refuse changed/virtual values,
lost permission and repeated attempts without a success response.

The schema snapshot includes every descriptor the passive result reader uses:
the instance dictionary and both Pydantic extra/private slots. Check the original
definition in each base class before any field access. Bypassing an overridden
`__getattribute__` alone does not prevent a replacement property from running.
Tests replace each Pydantic slot in the final business callback and require
refusal without invoking its getter, after the original output closes.

Synthetic SDK/Native/task-session fixtures score no real model and grant no
default producer, Save or readiness. Durable quota, complete producer,
SDK/model/input/worker/Job/global settlement, actual resources/model execution
and host/parent qualification remain pending.

The private original file owner now composes the actual input graph and output
family around one genuine Model/input borrow and the fixed training loader.
It captures original lease/definition/configuration/method bindings before
callbacks, rejects foreign or spent leases and virtual metadata, and checks
resource then business admission before effects. Reentry or cancellation bars
new work. Partial IO or lost accounting replies preserve known custody and byte
charges without retry, deletion, adoption or credit. Local output closure never
releases Model/input guards or proves SDK/all-reader/worker/Job retirement.
Synthetic tests cover all three methods and failure paths; no real model score
or physical Native result is asserted. The caller must supply actual input/
output reservation independently of the source-v1 Model ACK. Complete producer,
durable quota, global settlement, Save and real-host qualification remain pending.

The private training-result byte publisher derives keys from a captured bounded
publication, workspace/organization and numeric file index. It accepts only exact
size/SHA and finite container media types, copies chunks before hashing/writing
and requires EOF verification before exclusive publication. Request accessors,
malformed streams, foreign scope, duplicate/concurrent or over-budget declarations
deny before source consumption. Provider/request mutation cannot redirect writes.
An accepted uncertain outcome fences later attempts and retains all declarations;
no existing target is adopted or overwritten and no published target is deleted.
Errors disclose no filesystem, producer or payload details.

No metadata is registered and no Save/read/delete/recovery capability is supplied.
Numeric declaration accounting is not real reserved capacity. The existing
contained writer's pre-publication temporary handling remains. Complete source
guard/transfer, parent destination integrity/lifecycle, actual capacity for both
copies, Native race/crash, producer, process and host qualification remain pending;
this component cannot enable a public Root or qualify final settlement.

The optional private `OriginalTrainingOutputDelivery` streams original Native
events during the existing structural checks. `OriginalTrainingFiles` binds the
receiver before SDK callbacks. A global indexed manifest, 8 KiB byte segments,
one outstanding frame, exact acknowledgement and a fixed deadline bound local
delivery. The parser receives each original event once, including final iterator
exhaustion after the last file EOF. Receivers get provisional bytes;
`streams-complete` is not training success, parent custody, Save or retirement.
Default hosts remain unconfigured. Actual parent transport, protected destination
custody, measured capacity for both copies, original worker/Job exit, resource
settlement, separate Save approval and real host journeys remain pending. Finite
Native/inert SDK tests cover software behavior, never model accuracy.

The private original-session `output-read` and `output-ack` actions use the
existing bearer authentication, runtime incarnation and exact session binding.
Trusted resources may supply one registered unbound task queue before preparation;
request JSON cannot configure it. After binding, the genuine Native lease/source
identity and complete original definition (workspace, owner, proposal, data and model
revision) must match the captured session scope, as must the sealed request.
Terminal recorded lineage is distinct from a live Native view or IO guard. Read/ACK stay on the existing HTTP threadpool,
so they cannot wait behind training on the sole task executor. Complete response
envelopes retain the existing 128 KiB bound. Default resources provide no queue.
Cancellation fences the queue even if Native cancellation fails; configured but
undelivered streams cannot report training success. ACKs remain provisional.
Actual parent receiving/storage custody, measured capacity, the real Native
producer, all-reader/worker/Job retirement, Save and real host proof remain pending.
This source connection grants none of those capabilities or model-quality results.

### Private original-training parent receiver

- Threats: forged or rebound output, escaped names, unbounded manifests/segments,
  duplicate or reordered data, premature EOF ACK, async reentry, lost accepted
  publication and false retirement after cancellation or timeout.
- Controls: capture trusted storage methods and matching immutable actor/workspace
  context before startup; retain the original owner/channel/binding; allow only
  private output read/ACK actions. Closed bounded schemas enforce exact task,
  sequence, files/groups/roles, names, offsets, canonical base64, hashes and totals.
  The publisher verifies actual streamed bytes and publishes exclusively before
  file EOF ACK. One flight and one iterator prevent duplicate advancing consumers.
- Cancellation locally fences before permission/remote waits. Pending or unknown
  IO/ACK outcomes retain reservation and published data; no retry, reset, reopen,
  compensating delete or capacity credit. A deadline is not IO retirement proof.
- Evidence: actual small filesystem publication and whole original session/HTTP
  feature tests, including the real 8 KiB segment boundary and failure paths.
  No real model, quality scoring or physical Native execution is claimed.
- Residual scope: no configured default factory, actual measured/exclusive
  capacity, protected Native destination/crash lifecycle, complete producer,
  all-reader/SDK/worker/Job retirement, Model Save or real host qualification.

### Original local file exit witness

- Threats: a mutable closed/ready flag or callback impersonates original local
  closure; replaced source/payload/Native records, active IO, held locks, reentry,
  wrong thread, revived uncertainty or copied/replayed tokens admit early exit.
- Controls: capture actual prepared identities before SDK calls; resolve fixed
  genuine registries under original nonblocking locks; verify retained Model/input
  guards and actual closed output IO/handles/accounting. Permanently fence local
  work before minting an opaque same-owner one-use witness. Revalidate on consume;
  terminal uncertainty is sticky. Do not invoke expired live guards or request a
  new business grant for this already-owned cleanup path.
- Evidence uses finite genuine Native/file software objects with inert OS/SDK
  edges. No physical Native, actual model, quality scoring or host pass is claimed.
- Limits: no Native/file effect, guard close, disk credit, deletion, Save, wire
  activation or settled-v1 reinterpretation. Model/input guards remain retained;
  output guards were already locally closed. Real parent IO, worker/SDK/Job exit,
  destination/crash custody, capacity, complete producer and host proof stay pending.

### Original parent IO lifetime evidence

- Threats: a timeout, rejected observer, iterator return, copied status or mutable
  flag hides still-running IO; a lost close reply becomes false cleanup proof;
  changed context or methods redirect publication; per-frame history grows.
- Controls: genuine one-use lifetime inside the same contained writer, captured
  handle/methods/scope before callbacks, close latched once, bounded active sets
  and counters. Capture one exact publication/context capability before writes.
  Permanently fence new work on abort/failure; inspect without fresh business
  permission. Original read/ACK/publish/permission/iterator promises remain pending
  until their actual returns. Sync dispatch without a retained promise and unknown
  accepted open/close acknowledgements stay uncertain. A finished drain alone
  cannot establish closure. Capture/fence/inspection must be synchronous; async
  results deny proof, native rejection is consumed and arbitrary thenables are
  not assimilated. Legacy ports provide no failure-path proof.
- Evidence: real small contained files, original pending write/close, late read,
  ACK/publish/permission/iterator returns, scope/getter/forgery denial and whole
  related storage/session/HTTP tests. No model or physical Native execution.
- Limits: local IO closure is not publication success or storage credit. Preserve
  bytes/declarations, unknown outcomes, default hosts and settled-v1. No new
  close/write/ACK, compensating delete, retry, Save, worker/Job release, capacity,
  protected destination, producer or host pass is granted.

### Original session local readiness and executor binding

- Threats: HTTP pool threads violate original file ownership; queued stage
  retries create duplicate IO; callback/DTO readiness bypasses actual files;
  replaced scope, lock, resource, executor or methods redirect work; local proof
  is misrepresented as worker/SDK/Job settlement or storage credit.
- Controls: explicit trusted separate protocol; original captured single
  executor; closed fixed stage methods and one dispatch latch per stage; original
  Futures retained across timeout with no registry lock held while waiting.
  Capture genuine session/resource/file, exact prepared payload and original
  lock before SDK use. Keep raw transfer and semantic digests distinct. Validate
  fixed types/methods before virtual or weak-key access. Fixed file proof is
  consumed once on its original thread. Pending/unknown outcome denies proof;
  accepted readiness permanently fences new work and cannot grant a retry.
- Protocol: separately advertised capability and authenticated exact-session
  route; closed local-readiness schema with no settled field or Native token.
  Old peers/defaults remain v1, and a new-mode client cannot dispatch old settle.
  Cleanup uses already-retained ownership without a new business grant.
- Evidence: inert-kernel genuine file/session cases, real local TestClient
  authorization and scope denials, original executor replacement/lost-reply
  cases, legacy compatibility, client/type and focused routing tests. No model,
  accuracy, physical Native or whole-host qualification is claimed.
- Residual scope: actual original SDK/process/Job exit qualification,
  capacity and protected destination/crash custody, complete producer,
  Save/generation and actual host qualification. All bytes/guards/accounting
  remain retained; local readiness grants no resource release or parent pass.

### Parent coordination of local IO and original worker exit

- Threats: a completed stream or timed-out observer hides live file/ACK work;
  cleanup obtains a new business grant; worker readiness is treated as process
  exit; lost ready replies retry consuming work; callbacks redirect retirement;
  early execution release enables overlapping work or grants disk credit.
- Controls: explicit trusted mode/factory and matching capability; retain exact
  original channel, worker owner, task/result binding and captured methods. Cache
  final metadata before permanent parent fencing. Success requires delivered
  output; failures retain the original IO promises until actual closure. Local
  inspection requires no new business permission. No ordinary HTTP after fencing.
  Only a closed nonconsuming pending ready reply can be observed again. Unknown
  or malformed replies retain custody and cannot terminate the worker. The actual
  supervisor's original process/Job/readers/controller proof remains mandatory.
  Recheck parent closure around retirement; release only the execution slot.
  Latch release before its original callback; unknown acknowledgement cannot retry.
- Evidence: focused real disposable-file/stream fixtures, held actual ACK/publish
  promises, pending/lost/malformed readiness, unchanged v1 behavior, original
  Foundation/controller ownership, replacement/getter denial and strict types.
  These are synthetic software fixtures, not physical Native or model evidence.
- Residual scope: all disk/result/source accounting and provisional bytes stay
  retained. Pre-start custody without barrier proof stays pending. Complete
  producer, exclusive both-copy capacity, protected destination/crash lifecycle,
  actual bounded training, Native/host qualification, separate Save and
  evaluation/generation remain pending. No default Root or new authority is added.

### Cancelled training before loader entry

- Threats: a never-started task holds the execution slot forever; public cancelled
  flags hide an unknown submit or an earlier SDK borrow; a cancelled Future is
  treated as Native process exit or as permission to free storage.
- Controls: private pre-effect dispatch and cancellation latches; exact original
  cancelled Future or known no-dispatch history; independently latched file-borrow
  history; fully sealed original input ownership; same original executor and
  quiet, known Native owners. Permanent fencing precedes one-use proof admission.
  No file handle or charge is released by this proof. The returned-run branch,
  parent IO checks and actual original worker/empty-Job/controller proof remain.
- Evidence: causal cancelled-before-start and queued-cancelled cases; actual closed
  API route; original-thread, lost-submit/cancel, forged-status, prior-borrow and
  sticky unknown-IO denials. These are inert-kernel/model-free software checks.
- Residual scope: failed/unsealed preparation remains pending, along with complete
  producer/capacity/destination/Save and actual model/Native/host qualification.
- Thread proof: the unstarted passive check compares exact captured Native thread
  IDs under original file/lease/Native locks. It keeps the file executor check,
  never changes a Native thread and rejects thread substitution. Returned work
  still requires its actual current executor thread after borrow.

### Original training storage-purpose delegation

- Threats: the Model-only reservation funds unrelated input/output copies; a
  copied adapter charges another task; mutable policy or callback replacement
  expands limits; timeout or lost acknowledgement retries or frees storage.
- Controls: genuine original request and completed observation, one captured
  per-session reservation owner, immutable closed purpose bounds and checked
  aggregate arithmetic. Parent output covers worker output. Precharge non-Model
  purposes; the actual Model launch supplies its private asynchronous context.
  Charge repeats source/business admission; owned retention grants no new copy.
  Capture original methods and require void Promise acknowledgements once per
  purpose. Hold pending callbacks after outward timeout; uncertainty stays fenced.
- Evidence: actual synthetic source-file/launch integration and focused malformed,
  accessor/proxy, foreign/copied adapter, mutation, drift, reentry, deadline and
  invalid acknowledgement cases, with existing source/runtime regressions.
- Residual scope: the owner must independently supply measured exclusive global
  storage reservation and Native protection. This binder creates neither. Worker
  resource transport, concrete producer, destination/crash integrity, actual
  training, Save and host qualification remain pending; defaults are unchanged.

The actual foundation consumes the genuine adapter through the unchanged source
factory. Only exact private source-definition/source-charge contexts admit initial
metadata. Later allocation/copy/create/dispatch contexts require known precharges.
One existing charge flight prepares non-Model purposes and the Model before ACK;
legacy Model-only owners and wire semantics stay unchanged. Reentry, revocation,
drift, late completion and partial charge failure cannot issue that ACK, retry,
credit or classify the reservation as unused. Hold the entire original budget
and actual pending operation even if the Model itself never charged. Foundation
fixtures use small real source files and an inert controller; actual global quota,
Native/controller execution, full training and host qualification remain pending.


### Private original-file/session adapter

- Protected assets: the original Model, Dataset/recipe, candidate/checkpoint
  bytes, Native guards, retained accounting and exact task/output identity.
- Authority: only trusted composition can bind the genuine registered file owner
  once. An independently qualified outer producer still owns measured capacity,
  profile and business admission. No request record or local ready flag creates it.
- Controls: capture the exact file record/binding/lock/thread/queue and fixed
  operations; reject substitutes, duplicates, changed helpers and foreign owners.
  Passive prepare invokes no observer. Actual file preparation latches before
  resource/business callbacks and Native effects. One seal/borrow attempt remains
  retained through failure; direct resource cancellation can still use the original
  owner after permission withdrawal and cannot retry an unknown acknowledgement.
- Proof limits: local output closure or cancellation never proves SDK/worker/Job
  exit, capacity credit or Save. Resource settle stays false. Default producer
  absence and actual capacity, resource transport, protected parent custody,
  bounded training and host qualification remain pending.
- Verification: actual finite file/session/exit components with inert Native and
  loader fixtures cover admission denial, owner/thread/helper substitution, unknown
  copy, same output queue, one-use borrowing and retained cancellation/local exit.
  They do not load or score a model or qualify physical effects.

Validate the original resource API/MRO before any weak-key lookup, including
constructor admission. Validate exact primitive state types and closed phases
before equality or truth tests; run the genuine passive file snapshot before
comparing its record fields. Replaced hash/equality/truth hooks must not execute
or turn malformed state into local readiness.


The shared image checkpoint resolver's exclusive copy prevents a concurrent
cache entry from being overwritten after a lookup. Only EEXIST can advance its
existing bounded suffix sequence; other errors stop. Synthetic real-file cases
cover collision preservation, exhaustion, ordinary failure and cache-hit
compatibility, with exact test-owned fixture cleanup. Existing cache-hit semantics
remain cooperative and do not establish selected-byte immutability, Native
identity/custody, resource reservation or Headless execution/Save authority.


### Local original file-producer binding

Protected assets are original Model/input/output/task identity, one-use file
ownership and retained charges. The fixed private producer accepts only the
registered file-resource component and an explicit copied profile. It checks
complete original scope, executor and retained bindings before supplying the
same resource once. Wrong scope/thread cannot consume the legitimate attempt;
a changed or consumed binding cannot be healed by restoring a visible phase.
Passive API checks cover profile construction and refuse replaced getters or
hash functions before invoking them. Capture performs no file IO or admission.

Trusted boot composition must independently qualify installed readiness, real
shared/durable capacity, original controller/worker purpose/configuration
transport and protected parent/crash custody. No default configuration uses this
local producer. Descriptive profile values and local fixture success cannot
supply those missing proofs, permanent process/Job retirement or Save authority.
Synthetic focused cases use inert Native replies and loader only. All physical,
actual-host and complete training qualifications remain pending; no model
accuracy, byte credit, new policy limit or public activation is inferred.


### Correlated original worker configuration

The new optional layout is data, not authority. Only the genuine all-role copy
record may bind it, once and before charge/Model claim; only its exact registered
adapter can attach it. An internal context check refuses execution through a
copied wrapper that loses the original configuration. Preserve existing caller,
Model revision, source observation and all-role charge-before-ACK controls.

The private v2 envelope bounds decoded original UTF-8 JSON at 16 KiB and verifies
its bytes/digest, exact keys, duplicate-free parsing, original definition and Job
profile, all-role totals and disjoint Windows layout. Preflight complete boot and
bootstrap-header bounds before file effects; keep actual 64 KiB wire limits.
The genuine worker source/lease association returns copied metadata without IO,
getters, admission or file preparation. Foreign/used leases and changed original
bindings cannot supply that view. Keep v1 and default producer absence unchanged.

These local controlled cases grant no real exclusive capacity, stable Native
fence, resource token, readiness, producer activation, protected parent/crash
custody, permanent retirement, Save or host qualification. Those remain pending;
no model accuracy, physical Native effects or full-system tests are performed.

The private fixed composer uses only that original v2 lease's layout to construct
the existing file/resource/producer chain. It pins original APIs and initializers,
uses direct allocation and rejects foreign, legacy, consumed or competing leases
and mismatched profiles before effects. Bound duration by the existing original
Job. Keep its nonblocking lock through final quiet-binding validation; retain the
existing Files latch after partial construction. Preserve the allowed initial
executor handoff and later exact-thread/one-use controls. Invoke no reservation,
admission, IO, SDK or executor callback during construction. The actual externally
owned reservation and separately qualified profile remain mandatory: no data
correlation, local binding or inert fixture constitutes physical readiness or
capacity, and no default producer is activated.

### Retained configured-store training budget

The private Model budget port's structured adapter uses a true platform
root-owned transaction with exact organization partitioning. It never accepts a
request-context store or JSON fallback. Require one already provisioned pool,
immutable explicit policy and current exact actor/request/profile binding. Atomic
bounded aggregate/organization/principal counters reserve the full declared
five-role ceiling. A final synchronous currentness fence precedes commit and
another check precedes the caller's grant. Retry callbacks remain pure and local.

Missing/changed/malformed accounting, invalid role arithmetic, conflicting owners,
counter-only resets, exhausted limits and stale control refuse new grants. Existing
reservations and lost commit/rollback acknowledgements retain uncertainty; no
timeout, process exit, ID, status or callback supplies release/adoption authority.
Records contain only exact digests, limits and opaque owner keys, never model/data
contents, paths or credentials. No runtime or filesystem effect occurs here.

This is configured-store accounting, not Native quota/custody or measured physical
readiness. A valid restored database may still be stale; actual host anti-rollback,
protected pool provenance, single-store/all-producer composition and original
cleanup/credit require separate qualification before activation. Default hosts
remain unconfigured, and this component cannot complete the storage task or parent.

### Original budget preparation ordering

The private original-session option `prepareStorageBudget` is trusted host
composition, never public task data. Capture it without getters or proxy calls.
The original synchronous reservation and operations latch own its actual pending
operation before invocation. Current permission precedes it; only a genuine plain
Promise with void completion and fresh permission/currentness may precede output
setup or channel/startup capture. Refuse thenables, substituted promise hooks,
invalid acknowledgements and second attempts without invoking their getters.

Pending/rejected/malformed preparation cannot release the original slot through
either retirement protocol. Stop fences pre-channel preparation before permission
renewal; late completion grants no new effect. This is a sequencing/lifetime
control only. It creates no Native capacity, identity, ownership, readiness,
default producer, cleanup credit or task/parent qualification. The actual outer
storage/producer, protected crash/custody and permanent-retirement proofs remain.

The optional original copy-budget binding captures one private async reserve
method and derives the debit from the genuine token, original identity/definition,
purpose digest, five role limits and bound worker profile. When selected, role
preparation and Model-adapter claim require its acknowledged debit. Pending,
negative, malformed, late or lost replies and withdrawn permission keep the
original operation/accounting and grant no retry, pool reset, adoption or byte
credit. Callback replacement, reentry, foreign tokens and passive-record hooks
cannot redirect or duplicate admission. Synthetic configured-store/SQLite tests
cover exact scope, competition, persistence and denial; they do not attest trusted
pool provisioning, anti-rollback or actual exclusive Native storage. Production
roots, parent/crash custody, producer/worker/Job retirement and hosts remain
unqualified. Existing unconfigured callers still require their already-reserved
original owner; selecting this option does not create such physical authority.

The private foundation can await an original async source-reservation factory
before installed startup. It owns preparation before invocation and keeps the
actual Promise, observer and late returned owner in the original slot. Require
the current-realm native async profile and captured observation deadline, then
renew original permission/currentness and Model selection, and bind the exact source before startup.
Rejected, malformed, late or unknown replies cannot be retried, adopted or used
to release the slot; thenables are never assimilated. A pre-channel Stop now
permanently fences the session's original admission, with or without a pre-output
budget hook. Late setup cannot heal that fence. The independent passive/qualified
output factory and pre-output accounting are not waived. Controlled foundation
tests prove budget-before-start and Stop/withdrawal/deadline/rejection denials;
they supply no Native protection, pool provenance, producer, parent/crash,
worker/Job or real-host pass. No parent-folder policy is changed here.

Only an ordinary unbound current-realm native async function is supported for this
new unused option. Refuse unsupported/foreign suppliers before they can create an
unowned rejection. Keep original async/Promise intrinsics and validate the safe
original constructor path. Install an internal await-observer before refusing an
own-then property, consuming rejection without invoking that getter, species or
a global process error handler. Retain the actual operation/observer under the
original session; a refused result remains unconfirmed and never becomes a void
acknowledgement. An isolated ordinary-Node failure-policy fixture verifies no
private rejection escapes and no startup/release follows.

The optional Node-parent native result custodian uses the user-approved single
protected container format. See the fixed codec and limits in
`docs/architecture/training-result-container.md`. It is private and default-off.
Fresh result World denial0xD0157 adds FILE_READ_DATA denial without changing
original creator0x13019f, OWNER_RIGHTS or existing write/delete/control rules.
Both least-right secondary read and control probes must fail access denied before
private metadata. The prior live fixture allowed a secondary path read; its
sharing-branch cause is not inferred. Original-capability reads must still pass
actual qualification. The complete copied bounded group/role/name inventory, safe derived offsets and
metadata/rounding charge pass before effects. Exact final file permissions apply
at creation; actual original grant0x13019f, identity, single link/default stream,
empty EOF and complete allocation precede private metadata. No directory child
insertion, ACL transition, new identity, privilege or service is used. Final row,
header/index/padding/prefix/footer readback precedes logical readers; the footer
is an integrity field, never authorization or original ownership.

One original operation/buffer and reader lease remain owned through actual
retirement. No timeout/GC/marker releases unknown custody or accounting. Known
cleanup uses only same-episode creator handles with no pathname delete or credit.
Four earlier directory failures and their trees stay untouched. The explicit
synthetic-file profile still requires completed reviewed exact source, binary and
Node identity, clean loaders, original regular locks, child/job closure and final
source verification. It emits finite diagnostics only and never retries itself.

The container does not protect the caller parent by itself. Parent DELETE_CHILD,
ADS/injection/substitution and post-host-exit retention, actual global capacity,
protected durable ownership/accounting, original SDK/controller/worker/Job exit,
receiver metadata binding, review/Save and both hosts still need evidence before
enablement. No parent ACL/provisioning change, old-data adoption, recovery or
weaker live-only fallback is authorized. No-file checks and a live component
pass cannot replace these proofs. Host compromise remains outside this bounded
controlled-environment component; see ADR0043/0047 and the runtime architecture.

The private result receiver accepts an optional trusted full-inventory preparation
method. It captures the passive method before startup, validates the worker's
entire manifest, copies and freezes only bounded metadata, and awaits the original
operation before the manifest ACK permits data. The prepared inventory preserves
each validated group, checkpoint/candidate role, allowlisted name, index, media
type, size and hash. Names are labels, not paths or registration authority. A rejection, invalid result,
unknown operation, timeout or stale permission cannot issue that ACK. Pending
preparation survives local abort in IO accounting; only its actual settlement
retires the operation. No worker frame selects a backend or supplies permission.
This closes an ordering gap, not the separate native protection/capacity gap.

The filesystem adapter's private inventory codec independently checks the complete
passive metadata against the accepted native input format before bounded Buffer
allocation. It refuses accessors/proxies without executing them, rejects unknown
fields/labels, verifies grouping/roles/media/sizes/hashes/totals and emits fixed
errors without input detail. Its metadata is not permission or a physical storage
proof. It starts no file, native module or worker; native allocation/custody,
shared reservations, crash protection and host composition remain separate.

The private native byte adapter accepts only an explicitly trusted preloaded ABI
dependency, captures frozen data method descriptors without invoking getters,
and creates one exact original store under captured tenant/actor/context/limits.
No module path, loader or public binding request is introduced. Its factory does
not attest that a dependency is native: installation provenance remains mandatory
in the still-uncomposed qualifying host. Logical mock tests supply no such proof.
Complete metadata precedes data, chunks are intrinsically bounded before copies,
and native promises settle through their original observations. Fencing cannot
erase a pending producer flight; unknown replies stay retained. Private original
readers and one-use discard preserve same-owner/read/IO guards without exposing
result paths. They grant no application/cleanup permission or global capacity
credit; actual worker/SDK/controller/Job and crash/reservation proof remain the
coordinator's separate obligations. No default host can invoke this bridge yet.

Finalized-file inventory observations are private to that original owner and
exact actor/workspace. They require its permanent fence, every file ACK and a
fresh native inspection with no IO, reader, uncertainty or closed store. Only
detached frozen bounded labels/roles/sizes/hashes and logical references leave
the method; encoded buffers and physical paths do not. File acknowledgements
cannot stand in for the original receiver's final delivery ACK, task success,
worker retirement or fresh application authorization. A qualifying coordinator
must check those independently before review; this observation grants no Save,
cleanup or capacity credit. Actual receiver/adapter tests with inert native
bindings cover complete multi-group delivery and corrupt candidate rejection,
without asserting native protection, runtime readiness or model quality.

The explicit container fixture distinguishes each filesystem denial assertion
with a fixed numeric step and finite failure/OS categories. Unexpected success
and an unexpected error remain distinct failures. The child emits no raw error
message, path or private payload. Strict parsing rejects unknown/duplicate keys,
nonfinite values, boolean/range errors and contradictory pass combinations. A
failed mutation stops without reversing, inspecting or cleaning retained files.
The unchanged parent independently checks actual original process/job closure
and current reviewed source. Diagnostic success is never authority or custody.

## Original completed-delivery evidence boundary

A trusted original receiver can retain historical delivery metadata only after
the exact final output ACK and currentness check. Its private passive inspector
requires finished original drain, zero pending/unknown operations and confirmed
fenced/closed storage IO. It returns detached frozen allowlisted file metadata
with the captured task, workspace and publication identity, never payloads or
paths. Lost ACKs, withdrawal and missing/failed retirement cannot become proof.
This closes a file-ACK versus final-delivery ambiguity; it grants no current
permission, file read, Native custody, capacity credit, retry, task success or
Model/Save authority. The owning application must authorize later user-visible
review or effects separately. Full physical parent/crash/worker/SDK/Job and host
composition still needs independent qualification.

## Explicit bounded-local training storage

ADR-0049 records the user-approved trusted-local alternative while stronger
storage custody moves to the separate service roadmap. Treat the OS user and
installed app/runtime dependencies as trusted for this profile. Preserve exact
scope/approval, safe weights, offline/no-remote-code loading, containment, expected
sizes/hashes, finite application limits and original IO/process ownership.
The private filesystem Model-copy owner captures passive source declarations,
checks actual headroom and source identity, and creates one fresh copy through
the existing contained writer. Unknown operations stay retained through a
bounded outward deadline; late returns cannot resume copy admission.
A locator is never Model registration, Save or worker readiness. Cleanup requires
captured original authority after worker/SDK/Job use and start admission have
permanently ended. It denies unexpected entries or changed copied-file identities.
Do not assert cross-process custody, protected physical quota, antirollback or
protected crash recovery. Keep strict Native mode unqualified/default-off, with
no downgrade fallback, historical-data adoption or service installation.

The bounded-local worker profile trusts the signed-in OS user, installed app and
pinned training dependencies. Its separate boot configuration requires the exact
private copied-Model manifest and original selection identifiers. It bounds passive
metadata, requires safe format names and hashes, rejects links, verifies Dataset
and recipe bytes, and keeps source/output paths off public failure replies.
File identity, links, size and mtime accompany SHA256 validation; Windows change
time is not a cross-process custody assertion. Directory enumeration is bounded
and owned. An unconfirmed handle close prevents local settlement. The fixed loader
keeps remote code, online fallback and real quality comparison disabled.
SDK output limits are checked after its return, not an OS-enforced physical quota.
No worker, SDK, Job, cleanup, candidate or Save authority follows from local
settlement alone. No service or Native protection is activated by this component.

The local-profile startup packet crosses only the existing private host-to-worker
launch boundary. The host captures passive policy before permission callbacks,
removes inherited/callback-only selectors, requires the original installed-only
Windows Job guard and binds the finite packet to its rotated ownership nonce.
The worker refuses malformed, duplicate, unknown, stale or mixed Native/local
data and configures only the fixed deployed producer before serving. A live or
attached worker cannot adopt a new local profile. Existing authentication and
original worker retirement remain mandatory. Environment transport is not a
permission grant, hostile-user isolation or protected storage proof. Synthetic
controller/import tests supply no real Job, model, service or host qualification.

The local foundation binds genuine current Model observation to one typed copy
owner and original actor/workspace/request before preparation. It validates safe
file metadata and explicitly translates digest encoding without changing source
authority. Passive configuration cannot select async suppliers or metadata hooks.
Bounded original-Promise observers retain native operations and reject misleading
constructor/then surfaces; timeouts and late Model rereads cannot launch work.
The private copy manifest is not included in model-tool responses. Known copy
discard follows actual captured worker/Job retirement and separate Node IO
closure; positive no-loader refusal does not leave a reusable live local worker.
Earlier unknown setup remains retained, with no adoption by ID or retry credit.
Original cleanup survives business-permission withdrawal but grants no new read,
result registration or Save authority. Inert transport tests are not physical
Job, SDK, model, service, host or parent qualification.

Bounded-local result publication treats output manifests and streams as untrusted data. The host supplies the original actor/workspace/request, fixed allowlisted metadata, captured permission controls and finite file/byte/time/disk-headroom limits. Each ordered file must match its captured size/hash/media before contained exclusive publication. Cross-actor, malformed, duplicate, changed, unauthorized and uncertain operations fence the publication and retain accounting without retry or cleanup credit. Unknown or late original operations cannot produce a finalized inventory. Delivered inventory remains private historical evidence; current file integrity, final receiver completion, original process retirement and separate Save are independent requirements. ADR-0049 trusts the signed-in OS user and installed dependencies; hostile same-account isolation and protected shared quota/restart remain in the storage-service roadmap.

The explicit local result transport cannot reuse strict Native family or Model-view authority. Original local session/resource/request binding is captured before the fixed SDK loader; only the exact local private prepare selector enables the queue. It bounds inventory, safe names, file and total bytes, frame size, sequence and duration, with one pending acknowledged frame. Actual regular single-link source identity and SHA-256 are checked through original descriptors, which close before file EOF. Cancellation, replaced scope, unsafe or changed output, delayed acknowledgement and unknown file closure cannot produce successful complete delivery, restart or cleanup credit. SDK optimizer/trainer auxiliary state is never imported as safe model weights. Node authorization/current-file checks and actual parent process retirement remain separate, as do approved Save and host qualification. The accepted trusted-user/dependency boundary and stronger deferred service obligations remain unchanged. Full training exports the full-model safe weight/configuration pair; LoRA and QLoRA export their adapter pair, including checkpoints. Wrong or mixed weight pairs are refused. The fixed validator reports `model_validation_diff.json` and `model_validation_report.md` remain bounded auxiliary task files; they are not imported as model weights or supplied as quality evidence.

The optional local Node output factory is trusted in-process composition, not client-selectable IO authority. Capture its function/receiver before work, refuse declared async/generator/proxy callbacks, retain its original returned object before validation, and observe safe malformed native promises without own-then hooks. Exact original actor/workspace/request and finite output bytes/duration must match the captured startup profile before Model copy or worker effects. The local selector cannot activate strict Native fallback. Do not expose SDK success or candidate data before final receiver acknowledgement. Stop permanently fences further remote calls/byte effects; only genuine original worker/Job retirement and known original Node IO closure permit execution release. Retain unknown setup, writes and publication owners without retry, candidate readiness, deletion or storage-capacity credit. Current candidate integrity, approved Save and supported hosts remain pending.

Known IO closure is distinct from successful local publication. A failed or
corrupt result keeps its declarations and retained bytes. After a permanent
fence, only actual original operation returns and acknowledged handle closes
can establish IO quiescence; invalid callback or Promise contracts stay unknown.
The original worker/Job and receiver barriers still own execution release. No
timeout, late result or closed-IO value authorizes retry, result deletion,
storage credit, finalized candidate data or Save. This failure-path correction
changes no local trust boundary or deferred protected-service requirement.

Retained-file verification treats current local content as untrusted. Only the
original finalized publication and exact actor/task/workspace select the known
files; callers cannot provide paths or substitute inventory. Fresh original read
permission, finite time/bytes/files, contained regular single-link checks,
streamed hashes and before/after file identities guard observations. Original
operations and handles remain retained through an outward deadline; unknown
close or callback contracts refuse another attempt. Fixed safe failures disclose
no path, bytes or private exception. Verification performs no mutation, model
load, provider access or Save, and cannot qualify task retirement or output
quality. The trusted-user boundary and stronger storage-service work remain.

The original local session captures an optional retained-file verifier only from
its trusted synchronous output factory. It strips that capability before the
unchanged receiver configuration and exposes no wire-selected callback. Current
review needs successful final delivery, actual original worker/IO retirement and
fresh original/caller read authority. Compare every returned scope/file/size/hash
and canonical inventory digest with original receiver facts. Retain pending
original review calls through deadlines; unknown operation contracts prevent a
new review. Fixed failures disclose no raw paths, bytes or private exceptions.
No review can restart training, repeat transfer, use a generic runtime lookup,
register a candidate, authorize Save or qualify the stronger storage service.

Application current-candidate reads retain the original session and task. Capture
required retirement methods before optional verifier reflection and capture fresh
read controls once. Only settled successful cached history can join freshly
verified exact workspace/publication/file metadata. Reject wrong groups, roles,
keys, sizes, hashes, missing safe files and incompatible method pairs. Own returned
metadata before policy waits and bind a candidate digest to original scope,
history and content. Unknown original verifier operations retain their references
and prevent retry or cleanup. Shared dispatch/book custody accepts only captured
original methods; it adds no public activation, runtime lookup, transfer replay,
provider call, model execution, registration or Save authority.

Current candidate review preserves the original training ledger, actor/client/workspace and host identity. Reauthorize before and after the captured original read; never use caller inventory, generic task lookup or a replacement callback. Copy bounded passive data before policy waits and validate exact task/proposal/history, workspace publication keys, file roles/layout/sizes/digests and the original-owner candidate digest. A pending or unknown original read retains the private slot. File locators never enter public transport, and review grants no Save, cleanup, readiness or model-quality authority. Controlled fixtures cover substitution, malformed data, authority loss and overlapping/unknown reads; actual host execution and full Task70 qualification remain separate.

The Model execution-history decoder copies bounded passive input and admits only the closed versioned report. It rejects unknown fields, accessors, private-path/version forms, known credentials, malformed/noncanonical times, excessive intervals/durations, nonfinite counts and duplicate/unbounded device or precision lists. Optional expected original run identity narrows the descriptive record. Hosts remain responsible for proxy-safe capture and original actor/task/workspace/source authorization. The immutable detached report never promotes descriptive facts to hardware/resource, model-quality, readiness or Save authority.

Execution-history production inspects at most8192 parameter descriptors from the model already used by the local-file training pipeline. It does not read tensors, import another runtime/provider, enumerate hosts or collect identifiers, prompts, paths or errors. Device/precision values use fixed labels; CPU counts and distribution versions have finite bounds, and unknown/private version forms stay null. Timing starts before model work and records separate monotonic duration. Unavailable observations supply no report and change no training or security policy. This diagnostic path grants no resource/native/worker-retirement, readiness, quality, Save or actual-host qualification.

Execution-history consumption keeps the original task UUID as the ownership and routing identity. Only private candidate normalization preserves its separate original pipeline ID; a present report with missing or different source identity is denied before current-file IO. Copies precede policy waits and the candidate digest includes the optional closed report. Host review repeats passive decoding and digest correlation under existing original actor/client/workspace/host policy. Missing old reports do not manufacture hardware facts, and recorded runtime facts grant no attestation, physical quota, readiness, quality, Save or public activation authority. Controlled tests use synthetic reports and perform no model accuracy run.

Current training review is explicit in both request and response. A current-files request cannot accept cached history without its verified summary, and a default cached request rejects unsolicited current data. The original candidate reader, policy and pending/unknown read ownership remain authoritative; there is no ordinary runtime or cache fallback. Public summaries exclude publication IDs, inventory keys, file locators and raw output. Counts, byte totals, digests and optional reports are closed and bounded; recorded execution/validation facts grant no resource, readiness, output-quality or Save authority. HTTP and MCP independently preserve the original copied request target and mode through transport waits. Synthetic tests cover downgrade, private-field injection and policy loss without model accuracy runs.

Training Save intent is untrusted data, not permission. Accept only the current host/workspace, a task UUID, canonical candidate digest, bounded nonsecret name and idempotency key. Copy before later policy waits and freeze the decoded primitive record. Refuse private paths/provider controls, actor/tenant overrides, approval booleans, unknown fields, active properties and malformed identities. The operation is create-only intent; actual saving must independently bind the original reviewed candidate and current actor/client/workspace, require separate exact user consent and validate the expected saved record at publication/replay. The standalone schema performs no IO and changes no default execution, Native or local-storage controls.

The opt-in reviewed generated-model copy is a private filesystem boundary, not
the Save approval or registry boundary. Validate passive descriptors and capture
original request/context/control methods before IO. Require an exact safe flat
inventory, expected size/hash, source/root identity, nonlink single-link regular
files, fresh exclusive destination, finite bounds and observed free disk. Check
fresh original write permission through copying and verification. No wire path,
callback selector, provider or executable model format is admitted.

Capture original operations and handles before checking late results. Fence new
writes after withdrawal/deadline; pending or unknown IO cannot become successful
copying or cleanup credit. Safe discard needs actual original IO closure and
independent application proof that no committed or uncertain registry reference
can use the copy. It checks all known unchanged entries before deleting individual
files and the empty owned leaf. Keep foreign/replaced content and uncertain
outcomes. This bounded-local profile trusts the signed-in user and installed
dependencies; it supplies no hostile same-account isolation, exclusive physical
quota, durable recovery or Native custody. Exact approval, actor/source binding,
registry commit/replay and product-host activation remain application work.

The original private training task may expose an internal Save binder only with
its captured current-file reader and explicit reviewed-copy adapter. Capture the
original binder/receiver through execution and task retention; never recover one
from generic task history or a replacement runtime. Its closed request has only
the new Save identity, approved candidate digest and bounded name. Caller paths,
actor/workspace overrides, active properties and permission booleans are refused.

One bound session rechecks original task/business authority, successful settled
candidate identity and original app-owned staging before invoking the private
copy. Separate exact Save controls remain required through the final handoff.
Keep original review/copy Promises and unknown outcomes rather than treating
timeout, status or cancellation as retirement. Only known closure and separately
captured no-reference authority permit private-copy discard; original output
staging is untouched. The immutable result contains private storage facts and
retained candidate lineage, never approval or registry authority. Ordinary Save
still refuses private tasks. Exact consent and transactional create-only Model
registration/replay remain pending; no product Root, Native/service boundary,
physical quota or real-model quality qualification follows.

The Save owner observes safely observable malformed native Promise returns
before denying their contracts. Synchronous factories, current checks, fences
and inspection cannot acknowledge through a Promise. Intrinsic observation
checks the ordinary constructor/species path without calling supplied then,
constructor or species hooks. Unsupported active contracts remain unknown;
original settlement grants no retirement or cleanup credit. There is no global
rejection handler or Promise mutation. Isolated failure fixtures exercise native
rejections, own hooks and contradictory IO state without a model or provider.

The trained-Model registry save is a separate private metadata boundary. Its
effect has no path or approval boolean. Reject active or unknown properties;
capture the complete passive preparation before metadata waits. Require the
original accepted actor/client/workspace/host task and proposal, canonical
history/inventory/content digest, safe method-appropriate weight pair and exact
copied candidate count/size/profile. Point-read the original base Model version
without discovery. Base/runtime paths and artifact locators remain private.

The root-owned transaction must create the generated Model and causal receipt/
source index together, with new document revisions and no existing target row.
Whole-row canonical hashes prevent replay of changed Model metadata. Missing,
edited, duplicate or conflicting receipts/indexes deny; original-task indexing
prevents a second Save key from duplicating a Model. Lost replies allow only
read-only reconciliation. Rollback cannot grant file cleanup or retry authority.

The owning caller must enforce fresh exact separate Save consent, ModelRead and
ModelWrite and the original app copy/source lifetime before mutation and at final
transaction commit. A private preparation is not wire authority or independent
proof of current files, closed IO, runtime readiness, license rights or quality.
No provider, filesystem, Native/service or deletion operation is introduced.
Original retained bytes remain owned until the true publication/cleanup outcome
is known; this component supplies no parent or real-host qualification.

Training display-label review distinguishes ordinary model vocabulary from
credential and private-content formats. A narrow producer-compatible label
allowance preserves safe legacy labels and real credential, assignment,
bearer, path/URL, control, private-key, oversized opaque-token and structured
payload denials. Labels stay literal untrusted text; no text grants permission,
executes instructions, selects a path or proves current candidate integrity.
Cached/current completion and Core/SQLite registry fixtures check this boundary
without running a model or changing original-task and separate Save authority.

The separate trained Save build-plan capability is trusted configuration only.
Its v14 canonical preview binds original task, candidate digest, exact name/key
and bounded-local-copy/Models effects. Reject untrusted capability flags, widened
or missing limits, readiness/service claims, duplicate task Saves and private
locators. Preserve older canonical previews. Popup/chat and both approval modes
use existing decision revision/expiry checks and inert text; viewing a request
cannot grant it. Saved replies remain closed and path-free. Generic unconfigured
storage/source paths deny this family. Proposal and UI support do not establish
current files, original task ownership, consent, registry commit or cleanup proof.
Original-owner orchestration and real-host qualification remain separate work;
ADR-0049 signed-in account/dependency trust and no reserved quota remain explicit.

Private task-book Save binding requires accepted original actor, client,
workspace, host, task and proposal lineage under current policy, plus distinct
exact Save controls. Capture data and original callback receivers before waits.
One synchronous original App binding attempt is retained per task, including
missing or malformed outcomes; concurrent lookup cannot create another writer.
Unknown returned owners grant no cleanup/closure credit. Observe safely supported
ordinary native Promise rejections without supplied hooks. Safe constructor data values use the verified
intrinsic species path; active/custom constructor/species and thenable hooks are
refused without invocation. Observation grants no retry or cleanup credit. Session methods remain
bound to the original owner, and independent no-reference cleanup authority does
not expire with write consent. This private bridge does not read/copy files,
register a Model, start a runtime or establish Native/service or parent proof.

Private trained-Model publication reuses an exclusive original task-book session;
no caller may reconstruct a task or share that session with another publisher.
Require exact separate Save/ModelRead/Write and accepted original lineage, retain
native operations and capture preparation before metadata waits. File IO stays
outside retriable transactions. Atomic Model/receipt/source publication rechecks
authority and uses a final synchronous original source/lifetime fence. Lost
replies reconcile read-only; failures never repeat copies or mutations.

Only a never-issued publication, settled known bind/write operations and absent
causal/source metadata can grant independent cleanup of that original fresh copy.
The App must still prove actual IO closure and unchanged owned entries. Cleanup
can outlive write consent but never grants deletion of source staging, registered
Models or historical data. Issued/uncertain publication and unknown IO deny it.
This composes ADR-0049 account/dependency trust, not protected-service isolation
or reserved quota. Product activation and actual-host qualification remain pending.

Trained Save stored reviews use a separate strict version 5. Require explicit
trusted new/stored/execution gates; training/download flags cannot activate it.
Require the Save operation and all exact mixed-plan bindings; reject downgraded,
missing, extra or mismatched records. Old formats and wrappers retain refusal.
The private permission reader returns finite requirements under current exact
target authority, never independent grants or source file lists.

Original candidate observation is outside retriable metadata work. Capture the
original callback and passive reply before further permission waits; supplied
owner validation rechecks accepted actor/client/workspace/host/task/proposal
lineage and the selected candidate digest. Current App rehash/copy still owns
actual content proof. Separate pure authorization from the mutation fence;
publication writes the existing approval fence in its owning transaction, while
inspection/reconciliation does no fence mutation. Match the detached run-step
frame to the prepared exact effect and refuse unrelated transient payloads.
Private protocol tests supply no public activation, physical-model or parent pass.

Private Desktop/Managed trained Save integration is security-relevant: protected
assets are original candidate bytes, Model records and approval/task lineage.
The requester is the same accepted client/actor/workspace/host; an independently
authorized popup/chat user grants exact Save. Explicit host configuration and an
original in-process review callback are required. JSON cannot enable the family
or supply the original task, storage, candidate proof or a permission grant.

Current-file review occurs outside metadata transactions. Positive approval and
publication recheck accepted lineage and current Model/reader policy through
the supplied owner. Existing authorized views may revoke without fresh byte
proof. Preserve original methods, source and host/request lifetimes through waits;
another client, missing owner, changed candidate or retired membership cannot
start a copy. Approval revocation during a copy prevents Model publication.
Lost replies cannot repeat the copy or registration. Independent cleanup remains
limited to the exclusive known fresh copy and the original App closure guard.
Core/SQLite host fixtures cover both channels/modes, these denials and original
training compatibility. Disable the private gate/callback to roll back; retain
saved definitions, receipts and uncertain bytes. Actual Root/transport, runtime
and physical-file qualification remain pending. This adds no protected service,
hostile same-account guarantee, reserved quota, provider or model-quality claim.

The complete local Save task is checked with both host compositions, the actual
application Save owner and real filesystem copying. Only fresh, small synthetic
fixtures are used. Protect original bytes, exact candidate/actor/approval lineage
and Model records; check drift, declined/withdrawn authority, copy limits, stale
base versions and lost replies. Revocation after destination bytes are written
must prevent publication and clean only known fresh owned entries after actual
IO closure. Issued or uncertain publication keeps its closed copy retained.
Fixture cleanup verifies the original temporary-root identity and all real copy
owners' closed IO before removing that exclusive test data. No historical data,
ACL, service or product limit changes. The controlled original training task and
synthetic safetensors-named bytes grant no real training, model-quality, hardware,
public-host or parent qualification. Use the
[versioned feature matrix](../operations/headless-training-save-task-qualification.json)
with current receipts/review; declarations alone never qualify the task.

The private deferred training resolver is security-relevant: protect original
host dependencies, configured execution capabilities and separate approval.
Capture trusted configuration and port/storage methods without evaluating
accessors or Proxies. Configuration receives no task data. Cache unavailable or
rejected initialization; never select ordinary training, install dependencies or
retry uncertain initialization as a fallback. The application still validates
admission after configuration resolves. Tests cover withheld configuration,
concurrent resolution and permission withdrawal during the wait. This is an
in-process composition boundary under ADR49's trusted-account assumption, not
isolation from installed code. Worker, storage and public-host qualification are
not supplied by these controlled tests.

The explicit real-worker feature test protects original model bytes, synthetic
training data, actor/plan lineage and original worker/IO ownership. Hash-check the
existing safe-format Tiny files and installed interpreter before effects; use
only current fixed worker entry points, offline settings and a child environment
without provider secrets. Its bounded-local test profile retains the approved
2 GiB process/4 GiB Job ceilings and finite process/time/byte/disk limits.
The runner is outside ordinary test discovery and source edits select only types
or controlled fixtures. Refuse missing prerequisites and unknown retirement.
Clean only its fresh unchanged root after actual original worker and all copy,
publication and verification IO have closed. Keep failures and historical input
untouched. Trusted-account assumptions, TOCTOU and cooperative logical disk bounds
remain ADR49 limits; this is no protected-service, physical-quota or public-host
claim. Pipeline/task IDs, quality scoring and separate Save stay distinct.

Retain the existing containment guard when a test stages files outside its
approved root. Correct the fixture's ownership and ordering instead. Original
controller input now borrows one captured stdin descriptor and reads bounded
raw bytes for both boot and commands. It does not discover, reopen or close a
descriptor, relax frame validation or end source reads prematurely after Stop.
This avoids a daemon BufferedReader lock at interpreter exit. Tests exercise
real stdio with an inert owner and the parent writer still open, plus fragmented,
coalesced, oversized, invalid and EOF frames. Existing native retirement,
controller-close and stderr-integrity requirements remain intact. A source
correction does not retroactively prove the failed real run's retirement.

Recorded comparison disclosure requires original task/actor/client/workspace/host
correlation and current ModelRead authority. Do not accept report metrics in the
wire request, trust arbitrary report protocols or turn numeric loss into a quality
pass. Controlled Core/SQLite software tests check arithmetic/metric mismatch,
invalid samples, hidden quality claims, private metadata stripping, late policy
withdrawal and snapshots before awaited policy callbacks. Original approved
provenance stays authoritative. Missing current-file or hardware evidence remains
missing. These tests never evaluate a real model or authorize another training run.

The exact image approval contract is inert proposal data. Its closed bounded
reader binds the saved Model revision to a safe checkpoint basename, byte count,
SHA256, exact prompt digests and original explicit settings. It rejects unknown,
active, malformed and foreign data without returning private values. The private
Node preparation retains its proxy/passive-data fence before neutral reflection.
The detached frozen preview states actual local model effects, separate approval
and import, and unchecked file/supplier/resource/runtime facts. No file observation,
approval owner, public plan activation or executor is added. A caller-supplied
digest cannot prove bytes or supplier trust. Original live authorization, current
Model/file inspection, runtime admission, native ownership and output-import gates
remain required. Existing cooperative same-account trust is unchanged. Focused
codec, private-preparation, compatibility, denial and routing/type tests qualify
only these producers. Shared approval is a separate opt-in boundary below;
actual paired-host execution stays pending.
Rollback removes the unused producers without touching models or retained data.

Private current-proposal preparation now composes the original authorized Model
reader and retained checkpoint inspector. It snapshots transient private inputs
before awaits, captures original actor/client/workspace/host/context and methods,
and refuses replacements or lost authority before publication. Native Promise
observation rejects foreign then/constructor hooks; finite result capture occurs
before further policy waits. Returned private generation fields are checked
by descriptor-safe primitive equality against the original request. Only those
known values bypass generic metadata copying; the existing 10000-character image
text bounds and 2048-character metadata ceiling both remain. Unexpected fields,
active values, changed text and unrelated oversized metadata are refused.
Exact Model revision and checkpoint name/size/hash
must match the original candidate. The inspector retains its own read/close fence;
this composer cannot release or reset uncertain custody. Its final file/Model
observation is followed only by synchronous original-current checks, not another
asynchronous policy wait. No observation freezes source bytes. Later approval and
execution must independently revalidate them. Prompts remain private generation
input, absent from descriptive proposal/preview and fixed errors. Tests cover
original Model integration, identity/method substitution, denied reads, stale
references, malformed observations, private errors and uncertain returns. No
generation, public plan activation, supplier, runtime, import or parent pass is
granted. Rollback removes this private composer and preserves existing read owners.

### Exact image plan approval boundary

Security-relevant assets are workspace/tenant/client identity, exact Model/file
references, prompt digests and original approval records. An own trusted data
flag enables version-24 image plan syntax; getters, inherited flags, JSON fields
and decoded previews cannot enable it. Existing plans retain the original parser,
eight-step/cross-step bounds and separate publication/lifecycle decision rules.
Both app channels reconstruct exact effects and refuse widened readiness/import
claims. Prompt text never enters these plans, records, previews or fixed errors.

The original governed repository and transaction policy own decisions. A separate
captured image validator is mandatory for new or stored image support. File IO
must finish outside the transaction; current original metadata comparisons bind
the exact request within it. Revalidate proposal/replay and advancing grants;
authority, expiry, revision and commit fences remain. Source failure cannot block
authorized denial, cancellation or revocation. Reading a stored preview supplies
no current-file or runtime proof. Exact JSON encoding preserves fingerprint inputs
through JSONB-style reordering without rewriting legacy records.

Existing generic permission readers and step executors refuse image intent;
approval cannot fall through to a System mutation. Native single-model ownership,
current file/source/resource/readiness checks, actual dispatch and separate image
import remain later original-owner duties. Source callbacks and storage adapters
remain trusted app dependencies under the existing cooperative-account boundary.
Controlled contract/Core/SQLite/UI and conservative-routing tests provide component
evidence only. No native, real-host, provider, model-quality or parent pass follows.
Rollback disables new opt-in while preserving every stored decision and old plan.

Private image-model preparation adds no execution authority. It reuses the
authorized persisted Model point reader, exact record/timestamp and two matching
metadata snapshots, with current actor/workspace/host/callback identity and
permission checks around awaits. Unsupported lifecycle, task or safe format,
changed/missing records, active data and exceptions deny without raw text/paths.
Only private transient input contains prompts; stored plans remain digest-only.
This component cannot prove checkpoint bytes or current runtime admission. Do not
feed its prepared request to a generic resolver as an exact execution grant: the
original approval/file/runtime owners must still bind the selected model before
dispatch. Separate approval remains mandatory for output import.

An image approval checked only outside the ordinary use case can become stale
during checkpoint or readiness waits. The internal approved-start method checks
a captured trusted admission at each original handoff and supplies it to the
exact resolver for nested effects. Callback replacement, non-boolean current
results, policy failure and malformed checkpoint replies deny before later
dispatch. Request/scope are detached before policy waits; errors are fixed. The
new method cannot use the ordinary search/filename resolver as a fallback.
The port is trusted host/application data, never JSON authority. Accepted runtime
custody stays original after withdrawal; separate current disclosure and import
authority remain necessary. No public execution is enabled by this source seam.

The private approved-image invocation reuses that same captured admission and
the original ordinary prepared-task owner. Preparing it invokes no policy,
resolver or runtime. It captures detached bounded request/context, original
dependency methods and the exact resolver; later substitution or withdrawal
denies at the original handoffs. No ordinary resolver or generic Start fallback
is available. The one-use invocation retains its original runtime handle through
acceptance failure, cancellation and delayed cleanup. Public status, successful
Stop and later permission withdrawal cannot fabricate physical settlement.
Missing original preparation refuses; unknown original preparation stays
unconfirmed. Focused synthetic lifetime/refusal tests and existing ordinary
regressions do not qualify an installed model, native runtime, host workflow,
output review/import or the parent roadmap.
The original prepare, Start and cleanup returns are observed as known native
promises before an await can assimilate foreign hooks. Fulfillment is boxed
before task/acknowledgement consumption. Unknown or modified returns and
non-boolean synchronous cleanup evidence stay unconfirmed. The actual final
currentness check rechecks original dependency methods after its callback; a
callback cannot replace the next reservation or readiness owner. Focused tests
sweep those last-check replacements and unknown returns without invoking hooks.

The delegated prepared entry now reserves review-required output custody in the
original task authority. Only this trusted application path chooses the mode;
transport fields, engine hints, worker data, task IDs and existing artifact IDs
cannot override it. Automatic finalization requires a literal positive original
custody result under current write policy before reading any output or using
cached receipts. Delegated requests return a fixed pending-import result with
no output persistence or image registration. Pending/foreign/revoked access
still denies through the original owner, and accepted custody cannot be replaced
by a second ordinary reservation. Original runtime outputs and read/Stop/cleanup
remain under their existing owners. Ordinary headed and direct approved-start
behavior remain unchanged; delegated host execution must select the prepared
entry. This adds no exact-output approval or import grant. Later review/import
and actual host/runtime qualification remain required; no physical storage or
hostile same-account protection is claimed.

Queued revocation can occur after an async fence checks current state but before
its caller resumes. Each approved image effect therefore performs a synchronous
current assertion after awaiting authorization, in the actual effect-owning
continuation. A scheduling sweep withdraws authority at every observed policy
await and checks for zero late reservation/resolver/readiness/dispatch effects.
Shutdown during the final policy wait must also prevent dispatch through the
original reconciler acceptance check.

Checkpoint filename equality does not prove selected-model identity. Ordinary
cache hits now require streamed byte equality. Private delegated resolution
additionally requires exact Model point identity/timestamp and a predeclared
safe-file size/SHA256; it never computes approval from discovered bytes. The
trusted caller must bind that reference through exact plan approval. Alias, source
substitution, byte/disk bounds, corrupt target and current-policy failure refuse
with a fixed error. Registered private fields are selected without evaluating
unrelated accessors. Publication is exclusive and never overwrites existing data.
Only original new staging is removed after IO closure and root/file identity
checks. Published verified cache bytes remain retained, including when later
authority is withdrawn; no unconfirmed cache ownership is released. ADR49 trusts
the signed-in account and installed dependencies. These checks do not supply a
hostile same-account fence, global physical quota or runtime/parent qualification.

A failed verification-read close is not proof of retirement. The private resolver
retains staging after any unconfirmed original copy/read/write close or staging
identity failure and fences later invocations. Tests inject real held original
verification-reader, copy-reader and copy-writer close failures and prove no
staging unlink or new attempt; only test-owned handles are later closed by the
test. This supplies bounded software evidence, not historical cleanup authority.

### Controlled public download feature boundary

The explicit public download feature uses production Desktop/Managed Roots and
public route adapters with a test-only source worker and synthetic provider
bytes. It preserves original installed dependency verification, owned worker
socket/pipe proof, ASGI tasks, file identity/MAC, handoff, receiver settlement and
cache validation. Trusted test registrations and a local serialized stable-read
fixture supply controlled identity/persistence evidence, not deployed OIDC/RLS.
The original executor receives each callback once; a five-second test-only hold
keeps a second task queued for real cancellation. A bounded local submission
count is observation only and supplies no task or cleanup authority.

No production entry selects this fixture mode. It accepts only a valid explicit
loopback launch with current startup nonce and credential. Public proposals still
need original source consent and exact approval; registration needs separate Save
and current access. Host shutdown and actual task/receiver IO settlement precede
cleanup of fresh test storage. Unknown effects remain retained. These checks
claim no provider/model execution, quality score, hostile same-account isolation,
physical global quota or final paired-host qualification.

## Original saved training input composition

Private App staging may use an explicit root supplied by the captured original
runtime configuration. Constructor data must be passive, normalized, absolute,
local and below a filesystem root. Under current original admission the owner
checks an existing nonsymlink directory before creating a session, and retains
its device/inode for checks before fresh input/output stages. Missing, file,
aliased or changed roots are refused without ambient fallback or parent creation.
Process temporary settings are untouched. Original stage identities, session
retirement and uncertain-effect retention still govern cleanup. These local
checks do not establish a hostile-process parent fence or protected global quota;
that separate service work remains deferred.

The execution bridge passes its detached frozen original operation scope to the
captured trusted reader factory. Preserve original organization, actor, workspace
and registered-client identity across caller and composition waits. A later
ambient request or mutable prepared-input alias cannot retarget that selector.
Invalid caller context fails before factory resolution; permission loss during
resolution prevents private byte reads and start. Scope selects an owner but
grants no new authority. Accepted replay does not resolve readers again.

The shared reader factory requires an explicit organization partition; it refuses
ambient organization getters, changed partitions and active or missing trusted
methods. It captures the original Workspace read, authorization and artifact
retrieval receivers. Later method replacement cannot retarget the private byte
reader. Model selection uses recorded metadata with discovery disabled. Dataset
versions and bytes retain the existing workspace policy, digest and role checks.
Private paths and content are never public tool results. Construction starts no
runtime, provider, file inspection or mutation. Controlled Core/SQLite Desktop
and Managed fixtures verify this assembly. Product training activation, resource
admission and actual host execution/cleanup remain separate pending duties.

## Bounded local training configuration assembly

The shared configuration captures passive explicit host roots and limits before
invoking the original foundation factory. Reject accessors, proxies, tampered
profile fingerprints, invalid local roots and limits above the selected profile
before composition. Private Model observation/copy and result publication use
the same duration, aggregate payload and free-space bounds. Each result uses a
fresh opaque publication ID and captures original current and permission methods
with their receiver. Current retained-file verification stays separate from
publication acknowledgement, worker retirement and Save approval. The App staging
root matches the runtime profile without global environment changes. This
assembly starts no task and chooses no production resource policy. ADR49's
trusted-user/dependency assumption remains; no hostile-process fence, physical
shared quota, historical tree cleanup or strict Native fallback follows.

## Adjustable training resource settings

Training resource preferences are non-secret application metadata under the
existing settings mutation authority. Accept only known keys and bounded whole
numbers; zero requests conservative automatic limits, never a guard bypass. The
pure resolver refuses duplicate/unknown entries, active/proxy/sparse input,
nonfinite observations and malformed saved values without permissive fallback.
RAM defaults use at most half observed effective memory, capped at8GiB; disk
defaults retain bounded free-space headroom and duration defaults to60minutes.
RAM overrides cannot exceed observed system memory. A failed disk observation
supplies no capacity; low disk returns a finite additional-byte requirement.

Freeze detached resolved limits and their content digest. The host must use real
resource observations, retain its active policy and bind/display exact limits
before approval and every effect. Edited preferences cannot replace an accepted
task's policy. Actual resource admission, current authorization, native ownership,
retained IO and cleanup remain separate obligations. These settings choose no
model, grant no task/Save permission, change no old guard and qualify no worker.
ADR49's trusted-local limits and pending protected-service scope remain unchanged.

## Training resource consent integrity

Protect the original host's resource limits and the user's exact training consent
across untrusted agent requests and popup/chat replies. The closed passive policy
decoder refuses active, hidden, unknown, malformed, nonfinite or excessive data.
The metadata owner captures a detached trusted policy before asynchronous reads;
the compiler compares all fields rather than trusting a supplied digest. Original
workspace, actor, lifetime and permission fences retain precedence on withdrawal.
Version 15 distinguishes resource-bearing plans without changing old fingerprints.
The shared approval renderer lists every limit; viewing never grants permission.
Browser codecs validate closed structure and correlation, while the owning host
must authenticate its original proposal/fingerprint and independently active policy.
No runtime, storage or model effect is enabled here. Actual admission, policy
wiring, current-files Save and host/worker cleanup remain pending technical work;
ADR49's trusted-local assumption and deferred protected-service boundary remain.

## Managed training production admission

Disposition: security-relevant. Protected assets are organization-owned Model and
Dataset bytes, approval records, original worker custody and bounded result files.
Untrusted plan/read/control payloads cross authenticated API/MCP and browser/chat
boundaries. Host retirement, actor/tenant/client substitution, resource tampering,
late method/reply replacement and stale Save publication must refuse.

Use the original explicit organization scope for saved-input factories, registry
and byte readers. Keep the trusted runtime configuration independent of request
data. Capture the active limits once per host lifetime and compare all fields at
proposal, approval and step transactions. Accepted work keeps its original task
book, Foundation, reconciler and business permissions beyond the HTTP lifetime.
Recheck ModelRead and original ownership for progress, cancellation and results.
Decode/copy public control replies before later permission waits. A lost reply
supplies no fresh key or retry. Train approval never authorizes Save/publication.

The one-use approval view expires when a decision ends. For a trained Save reply,
reprepare only the original candidate/file proof outside the stable metadata
transaction under the still-current browser document, then verify it inside the
publication fence. Keep the original approval and current task/actor/client and
workspace checks; do not revive the retired view or use an ambient tenant.

Focused denial tests accompany real Root/API/SDK synthetic journeys and existing
Core/SQLite protocols. Rollback disables the new training capability; ordinary
training is never a fallback. Cooperative local storage remains subject to ADR49;
these checks supply no protected-service, actual worker, PostgreSQL/RLS,
resource/cleanup, model-quality or parent qualification.

## Managed conversation production admission

Disposition: security-relevant. Protect organization-owned message/transcript
records, session approval, private replay keys and original worker custody.
Authenticated agent requests remain untrusted at the strict API/MCP boundary.
Threats include tenant/client substitution, replay after restart, stale snapshots,
withdrawn membership/approval/key, abandoned admission, late mutation and shutdown.

Capture original context/methods and require exact organization/principal/client,
workspace and source/session. Verify current policy around awaits and original
delegated transaction/runtime boundaries. Each startup/dispatch caller repeats a
synchronous host/request fence after awaited policy; queued withdrawal cannot
cross that effect handoff. A returned original ACK still retains its owner.
Session metadata requires its independent
synchronous capability; promises/truthy substitutes fail closed. Key material
stays in the opaque durable adapter and masked owner/admin Settings bridge.
Rotate without removing saved reservations or reviving retired leases. Retain
accepted business ownership after outward completion; keep permission and host
withdrawal effective. Stamp the explicit org/workspace on the finite installed-only
task. Close admission before shutdown waits and report unconfirmed settlement.

Tests cover actual Root/SQLite/key Settings, restart replay, authenticated local
HTTP/TLS/official SDK, original Foundation finite task/recovery behavior and
permission/approval/key/request/host withdrawal. Runtime responses are synthetic;
no model scoring or physical worker/resource/cleanup is claimed. POSIX protection,
PostgreSQL/RLS and paired-app qualification remain separate. Rollback disables
the new capability, preserves keys/reservations and retains all earlier controls;
ordinary startup, installation, new keys or another engine are not fallbacks.

## Approved-step startup response bounds

Disposition: security-relevant authenticated transport/lifetime resource change.
The existing 60-second worker startup can exceed short ordinary response limits.
Only a decoded current plan-step receives the fixed75-second response budget;
MCP adds5seconds transport grace and clients use a90-second ceiling. Desktop
shutdown closes admission/sockets and drains only already active plan steps with
that finite budget. Other requests retain their original deadlines. Managed
extends only after body parsing and strict step decoding, within the original
total clock. Slow headers/bodies cannot acquire the execution window.

Longer authenticated waits increase bounded occupancy, not authority. Existing
connection/rate/concurrency, input/output byte and exact saved-plan controls stay
in force. Original actor/client/workspace, role, approval, revocation/disconnect
and final publication checks still apply. Native memory/startup/task/resource
limits and original IO/worker custody do not change. Timeout still withholds the
result; it supplies no known non-start, repeat, shutdown or deletion permission.
Controlled no-model regressions cover delayed success, ordinary-read expiry and
original shutdown draining beyond the former deadline. Genuine failed-trial
cleanup/qualification remains unconfirmed; its files and consumed marker remain.

## Public Model qualification fixture preparation

Disposition: security-relevant developer model/process/file boundary. Preserve
existing generated input/runtime identities, exact original host/actor/approval,
safe local loading and original resource/IO ownership. Read only the six pinned
files with bounded regular-file/hash/identity checks; reject aliases, extra files,
active manifest properties and changed bytes. Descriptor contents grant no effect
or command authority. Preserve historical data and consumed attempt records.

The prospective public Desktop driver uses real original composition and official
MCP with synthetic-user approval through the existing owner. Native runtime
transport is restored after the supplier fixture; supplier IO is separately denied.
Its worker stays within the approved CPU ceilings, caches remain fresh/contained,
and model quality is never scored. Unknown operations grant no retry. Original
shutdown precedes fresh-only cleanup. The closed environment drops inherited
credentials, foreign caches and older simulated-success settings. Create-only
terminal records preserve fixed failure stage, bounded error kind/public code,
counts and original shutdown/root-removal facts without rows, paths, keys or model
output. The 64-record/2-KiB bounds refuse overflow without replacing history.
Unknown closure stays false; absent, partial or timed-out records grant no pass
or retry authority. Diagnostic writes retain ADR49 cooperative filesystem trust.

Both prospective host drivers share exact original Model/Dataset/plan-step and
current-result assertions. Save retains a separate approval. Controlled workflow
units supply no worker or model evidence. The Managed fixture binds its synthetic
OIDC credential to the exact current principal, organization header/context and
registration, uses loopback HTTPS and trusts its fresh certificate only in the
original MCP client. It composes real SQLite with a stable-read transaction
wrapper; that is not PostgreSQL isolation qualification. Its original routes,
connections, background tasks and runtime databases must close before fresh-only
cleanup can be reported. No automatic check executes this Managed fixture.

The enable switch grants no authorization. The actual fixed Desktop check is
explicit-only and requires separate reviewed current-source admission before model effects.
Inert unit/types checks do not qualify model execution, an actual approval popup,
Managed PostgreSQL/model isolation, paired results, Task79 or parent closure. ADR49
cooperative storage and the separate protected-service roadmap remain unchanged.

The initial public trial's closed authorization binds one Source, the completed
separate admission review, one active exact Task79 Work and fixed limits/retained
receipt declarations. No executable command, arbitrary profile or repeat count is
accepted. Its exclusive consumed marker survives failure and interruption.
Missing settings refuse before consumption; immutable model/Python pins are
verified before model effects. The original fixture uses a verified short local
temporary parent and contains runtime caches and temporary files. Historical
roots and consumed markers are never adopted, inspected, mutated or released.
Original native worker limits remain, with a 690-second outer command cap.
Qualification additionally requires current stable Source and one closed fresh
terminal record with original shutdown and root removal confirmed. Partial,
missing or uncertain proof cannot supply a pass or another attempt. Inert guard
and routing tests exercise these denials without a real command or model.

The explicit renewal grants one Desktop verification and at most two conditional
post-fix retries. A subsequent explicit user renewal has a separate fixed
continuation namespace. Its private validator instance cannot mutate or rearm
the historical grant. It pins all old audit records and canonical failed receipts,
retains eleven 32 MiB reservations, and accepts only Source-only current guard
proof with separate review. The protected assets are original process/file
ownership, finite effect authority and truthful retained evidence. Malformed,
stale, self-reviewed, spent, interrupted and unknown-cleanup cases deny; a
grant-only edit is not a causal retry fix. The limits and fixed Tiny/runtime
inputs are unchanged. No old runtime tree or PID is inspected or adopted.
Residual risk remains the cooperative local ledger and possible coexistence
with an unconfirmed historical owner; this is not a protected global quota.
Independent inert denial tests precede a separately reviewed actual effect.

The earlier explicit renewal grants one Desktop verification and at most two conditional
post-fix retries, not three scheduled runs or Managed execution. One create-only
three-slot grant survives restart and Source corrections. Each numbered slot
binds current Source, completed independent guard review and an active exact task
Work before exclusive consumption. A retry requires a failed predecessor with
confirmed original shutdown and fresh-only cleanup, changed Source and a
completed independently reviewed relevant implementation fix. Success denies
further slots. Earlier unknown files and reservations remain intact and charged.
No command/profile selection, automatic repeat, quality scoring or old-owner
adoption is available. Ledger integrity remains cooperative under ADR49; no
hostile-account fence, physical quota or parent qualification is asserted.

The local-output failure propagation fix remains independently qualified.
The public Desktop qualification driver also
has optional bounded wire diagnostics for its exact fresh loopback runtime.
It delegates original requests unchanged and returns the original Response;
request headers/bodies are not inspected. A bounded clone yields only fixed
status, stage, frame-kind and error-code enums. Raw responses, messages, paths,
credentials, model bytes and prompts are never persisted. Unknown/oversized or
expired observations stay unavailable telemetry. Four concurrent observations,
128 KiB bodies, a 250 ms observation deadline, 32 recent changed samples and a separate
16 KiB create-only record bound memory and history. Clone cancellation supplies
no original IO retirement, workflow pass, cleanup or retry authority. Existing
terminal evidence, native/resource controls and source binding are unchanged.
The companion file and its envelope bind the primary observation's immutable
random ID; this is correlation metadata, never authority. A missing or failed
companion cannot be replaced by an earlier diagnostic. Primary terminal JSON
keeps its existing schema. Present unknown enums remain redacted and explicitly
mark the diagnostic unavailable rather than silently looking like absent data.
An original matching fetch rejection records only its fixed operation,
`fetch-rejected` and HTTP status `0` for no response. The exact original exception
still propagates; no name/message, network-dispatch finding or closure is inferred.

A bounded-local receiver that fails now produces the fixed local-output failure
even while its original producer is queued or running. Tests reproduce the
previous stale status with corrupt bytes through the real session/filesystem
receiver and an inert original controller. This is truthful consumer failure,
not a claim that the producer finished or that a particular physical failure is
explained. Original IO and worker/Job retirement remain required before release
or cleanup. Candidate verification and Save remain unavailable after the failure.
Healthy pending output, completed delivery and original failed/cancelled results
retain their existing semantics. No authority or resource limit is widened.

Bounded-local result admission previously observed disk space on a configured
directory before the first contained writer created it. An original-session
regression with that directory absent reproduces the rejected manifest, then
delivers and verifies actual inert fixture files with the corrected admission.
An existing root uses its own volume. Only positive direct-root absence permits
its canonical existing parent's volume; no ancestor search or admission-time
creation is allowed. Links, files, aliases, permission errors, changed directory
identity, an appearing root, withdrawn authority and insufficient space refuse.
Original operation/deadline tracking, contained creation, checksum limits,
receiver acknowledgement, worker retirement and separate Save approval remain.
This is cooperative free-space observation, not a protected quota or native
race proof. The last physical trial's paired diagnostic supports this failure
hypothesis but does not prove it: no ACK response/rejection was observed. All
three authorized Tiny trials failed and remain preserved; this Source fix
executes no model and supplies no new retry or roadmap qualification authority.

The bounded training composer narrows the filesystem publication owner to the
two exact retained-file verification methods accepted by the original session.
Both methods capture the original receiver before later awaits. The private
fence/inventory capabilities remain with the filesystem owner; strict decoding
is preserved rather than widened. A real-composer/original-prepare regression
uses an inert channel sentinel to cover the boundary missed by synthetic workers.
It supplies no historical non-start, worker closure or cleanup witness.

Desktop Root withdraws admission and attempts every remaining original shutdown
owner after a connector-close rejection. Only confirmed owners are cleared;
aggregate failure preserves uncertainty. The failed actual verification and
its false shutdown/removal facts remain unchanged. No old tree is adopted or
removed, and this Source fix grants no retry or parent qualification.

The prospective Managed Model harness now uses the original PostgreSQL store
through a trusted Source-owned test factory, instead of SQLite and a publication
shim. Default shared fixtures keep SQLite. Its only external selector is a
bounded canonical reference to the existing fixed local no-pull container; no
caller connection URL or SQL is accepted. Fresh finite random database/role names
and private credentials remain inside the owner. Migration is separate from the
restricted nonowner runtime role. Role flags, forced row isolation and absence
of unbound rows must pass before app use. The original pool must retire before
current container/reference and exact fresh database/role identities plus zero
connections permit non-forced removal. Failed or uncertain acquisition does not
adopt discovered objects or infer cleanup. Known close attempts are retained and
never restarted after rejection. Each manual pool captures an idle-error listener
that ignores raw error/client data and makes invalidity sticky. It prevents new
queries or deletion after a failure while original close attempts still settle.
Fixed stages and sanitized failures expose no
credential, SQL, driver payload or path. These are cooperative test observations,
not hostile same-account custody or a physical shared quota. Inert tests start
no container or model; actual PostgreSQL/model/paired qualification stays pending.
The successful Desktop trial remains closed and cannot fund another host run.

The explicit PostgreSQL-only feature probe uses this same original restricted
database factory and fixed installed local no-pull operator. It starts no model,
worker, download or accuracy evaluation. No caller SQL, URL, image or command is
accepted. Organization-scoped metadata and native current/stale publication are
checked before original database/role/root close and exact returned-container
stop. All close facts must pass. The 300-second outer deadline is not a cleanup
witness. The returned original database close is captured before later fixture
initialization and shared with fallback cleanup. A missing outer cleanup callback
cannot skip that close or grant root removal; a rejected close is not restarted.
Missing proof stays failed. Its bounded create-only observation uses a
separate schema/namespace from model tests and cannot qualify a model workflow.
Inert source tests grant no actual SQL evidence. The existing loopback,
read-only, capability, process, CPU, memory and fresh-ownership limits remain.
Older or ambiguous ownership is never adopted. This is cooperative local test
accounting, not a hostile same-account or aggregate-quota guarantee.

The shared public training fixture registers its outer original cleanup before
inner initialization. A positively acquired inner owner is required before root
removal can pass. Its memoized promise preserves original host-before-database-
before-root close, including initialization failure; rejected close is never
restarted. A missing inner owner leaves removal unconfirmed, and no host may
attach after cleanup begins. Controlled actual-fixture failure tests exercise
these boundaries without starting a model, container or worker. This correction
does not grant a retry or claim historical or current parent qualification.

The prospective Managed model guard uses an isolated finite validator with its
own authority and namespace. Source preparation and its accepted review are not
runtime permission: the exact Managed user grant, current Source, active Task79
Work and separate effect review are still required. Desktop selection is denied;
an internal legacy execution-verifier alias names the same fixed Managed wrapper
and is never an allowed authorization host. No caller command, database reference,
URL, image, query or arbitrary profile reaches the executable command.

The wrapper checks the existing generated Tiny/Python pins before acquisition,
uses only a fresh reference returned by the fixed no-pull local operator, and
stops that exact original owner after the original Managed journey. A bounded
create-only side record binds the consumed-attempt digest to the exact original
model observation and its canonical digest. Model and database uncertainty cannot
be replaced by each other. Missing side proof leaves the consumed attempt
unconfirmed. A retry requires failed prior work, original model shutdown/root
removal, matching database stop, changed Source and a separately reviewed causal
fix. Success stops further slots. No automatic retry or old ownership adoption
occurs. The existing actual database proof, shared early-close proof, immutable
Desktop success and older audit records must validate; current original fixture
bytes are pinned before execution.

All fifteen prior 32 MiB logical charges remain reserved; one fresh charge and
the existing 128 MiB reserve require 640 MiB first-slot headroom. Original native
process/Job, time and model/result limits stay fixed. The separately bounded
768 MiB/two-CPU/128-process PostgreSQL container is not inside that Job; no shared
protected memory or disk quota is asserted. Safe observations expose finite
states, counts and digests, never private errors, SQL, credentials or model
payloads. Source-only tests start no model, container, download or accuracy test.
Preparation creates no actual user grant, historical cleanup credit or parent
qualification, and cannot spend the successful Desktop grant's fallback slots.

The Managed qualification fixture creates a fresh original browser document for
each independent approval, rather than carrying a 12-second document proof
through a longer model task. It decodes the original opened view and uses that
view's revision, preserves both original publication gates, and finally retires
only its new document. Registration establishes document identity, not plan or
model authority; the original role/credential/workspace/currentness and separate
decision checks still apply. Production expiry is unchanged, and expired proofs
are never renewed or adopted. Real document-owner fake-clock tests verify expiry
before a second approval, fresh registration, role/request withdrawal, malformed
views, failed publication/decision and retirement. Controlled plan replies start
no model, database or worker. The actual failed first Save remains failed; new
runtime evidence still requires the finite admitted retry and separate review.

The separate Tiny recheck grant preserves the spent continuation and every
older failure. Its fixed isolated validator pins all three previous audit
envelopes and canonical failed receipts, and retains fourteen 32 MiB charges.
The first new slot requires the exact completed independent missing-directory
fix proof, unchanged product bytes and fresh guard/storage/runtime checks.
One attempt is intended. Two possible later slots require a failed predecessor,
confirmed original new shutdown/removal, changed Source and a separately reviewed
causal implementation fix; success stops further attempts. Create-only records,
exact original Task79/current Source and a separate effect review still precede
execution. Native/process/time/file controls and Tiny/Python pins stay fixed.
The 608 MiB first-slot logical headroom includes all retained charges, one fresh
charge and the existing 128 MiB reserve. This is not protected global capacity.
No historical cleanup or credit, new supplier, accuracy test, old-tree action,
arbitrary caller command/profile, automatic retry or parent pass is authorized.

## Controlled transfer input boundary

The test-only valid Tiny input reader admits only the existing six fixed file
hashes and sizes under an explicit local absolute directory and original owned
test host mode. It rejects lexical/remote aliases, reparse points, hardlinks,
nonregular or unexpected files, excessive bytes and before/after identity or
content changes. Windows path and handle ctime are compared within their own
APIs; device/inode/size/mtime/link identity must agree across both. Captured bytes
are immutable values. Read handles close before use, and no original input is
written, adopted, moved or deleted. This cooperative file check does not claim
isolation from another process using the same account or grant old-tree cleanup.

Production entry points and default source fixtures are unchanged. The original
test transfer/staging/cache owners still perform their work; their provider
metadata and connection remain synthetic. Correct Tiny bytes cannot be counted
as authenticated supplier provenance, successful transfer, runtime compatibility,
model execution, accuracy or parent completion. Input refusal precedes app import
and private staging. Model/runtime/transfer execution is not a side effect of
imports or source validation, and source-only checks grant no new effect or retry.

The public controlled test selector captures six buffers and the original
verifier's canonical directory/Python result. It does not accept a new supplier,
pins, process command or model through an application request. Only trusted
inert unit tests inject a verifier. Default buffers are fresh per case; valid
buffers are copied before use. The child input flag is set only for the valid
profile, explicitly removed for the default profile and restored afterward.
Supplemental provider metadata uses the actual captured bytes, while preserving
the legacy tree. Connection/identity metadata remain synthetic. Separate approval,
current policy, lineage, replay/cancellation and original shutdown assertions are
retained; runtime readiness and authentic provider qualification are not claimed.
The argument-closed valid entry is opt-in and explicit-only. Importing entries or
source validation cannot execute it. This adds no ML training/generation/scoring,
supplier effect, retry, new process security policy or parent authority.

## Existing retained-failure qualification policy

The qualification-only retained-failure policy uses the user's explicit
conditional-retry authority for one exact slot2 case. It requires content-addressed
original failed grant/auth/consumption/result/receipt, the completed separate fix
review and unchanged production fix bytes, plus fresh current-source guard and
fix tests. It grants no historical non-start, physical retirement or cleanup
credit. All false facts and nine prior reservations remain intact and charged.
Only new positively owned state is used. Existing per-process/per-Job/time/file
bounds and new cleanup-to-pass stay in force; no automatic run, arbitrary command,
reset or slot3 exception is available. Possible old-owner coexistence is residual
risk under ADR49, not a protected aggregate quota. No old runtime tree is read,
adopted or removed. Actual execution requires separate effect review.

### Public conversation qualification bridge

The shared public conversation test is trusted developer composition, not an
application capability or permission grant. Existing contract readers reject
malformed, extra-field, wrong-source and cross-session replies before they can
qualify an outcome. The accepted turn and execution run are captured once;
later status and exact-key replays must retain those identities. A changed
request must be refused. Failed or unavailable status cannot become success.
The turn and run can settle in separate writes. A temporary same-owner completion
disagreement keeps polling within the unchanged budget; both must succeed.
Preparation and status targets are frozen before the caller sees them, so a
mutable argument cannot change the expected source, session or turn after a wait.

Only fixed synthetic input is sent. Status observers receive frozen bounded
metadata, never generated text, prompts, paths or credentials. Assertions use
fixed messages and do not stringify raw replies. Polling has time and count
limits; each real caller must retain the original bounded client requests,
runtime owner and cleanup. The test cannot cancel or restart a task, grant
window control, or reinterpret a Python task as an execution run.

Source checks use inert replies and create no client, process or external
effect. They do not prove real supplier access, public-host execution, paired
views, model quality or parent qualification. Real execution still needs its
own reviewed finite admission, original approval/resource controls, saved-output
association, revoke checks and positive new-only shutdown and cleanup evidence.

### Original-runtime public text fixture

The actual public text driver is explicit trusted test composition. Its Vitest
factory seam calls the original Foundation factory with the existing strict
native Job profile and returns the same Foundation unchanged. It removes only
the incompatible local-training profile. It does not replace host admission,
private runtime token, verification, installed-only start, runtime status, result
or retirement. No production policy, installer or fallback is enabled.

Explicit fixture setup starts only that original owner before passive metadata
discovery. Desktop uses the public host start method; Managed uses the same
captured Foundation's Root-bound installed-only method after original host
attachment and registration. The strict native profile preserves installed-only
verification and limits. Read-only discovery must not start a worker or bypass
its existing readiness refusal. This setup proves no cold-start automation by
the public metadata tools.

Only the existing pinned Python and six generated Tiny files enter a fresh
offline cache. Network observation permits the original loopback worker origin
only and returns each original response unchanged. Original response text is
hashed in private test memory and compared with saved response lineage. Neither
text nor its digest is written to diagnostics. Authentication uses local synthetic
test identities, original Desktop pairing or Managed HTTPS, organization checks,
official MCP and the original Root. Managed persistence uses the isolated
least-privilege PostgreSQL owner. Withdrawal must refuse later public task reads.

Fixed resource limits, finite request/poll/test deadlines and a create-only
per-host ledger prohibit automatic repeats. It is a cooperative test ledger,
not a hostile-process security boundary or execution authority. A failed outcome
never becomes a pass. The other host requires positive original shutdown and
fresh-only cleanup; unknown closure remains unknown. Existing training grants,
old roots and failure history are untouched. New storage retains 8 MiB per file,
32 MiB total and a 512-entry check before original deletion. The 1 GiB free-space
floor provides headroom, not a protected aggregate disk quota. Managed closure
also requires original database/role removal and owned container stop.

Source checks are inert. Actual checks need separate current Work and independent
effect review. Supplier identity/license, authentic download, paired UI, model
quality and parent qualification are not implied by a successful Tiny text check.

The private text observer normalizes the original flat generic task response;
it must not interpret the wrapped approved-training envelope as that protocol.
Passive outer fields, exact prefixed request identity, conversation task family,
known status and bounded response text are required. Wrong or malformed replies
make observation unavailable. The original Response is returned unchanged; raw
text remains in private comparison memory and cannot enter the closed diagnostic
schema. Inert regressions cover envelope/identity confusion, unknown status,
oversized or absent output and accessor refusal. The failed first Desktop
collector check remains failed and consumed, with its actual positive new-only
cleanup preserved. A Source parser fix grants no repeated effect or parent pass.

Qualification must preserve Managed identity-only discovery. Its empty workspace
list is a privacy control, not missing authority to repair. Desktop's paired
workspace-list check cannot be applied to Managed. The fixture validates the
original host identity and existing advertised read operations, then relies on
the exact scoped preparation and its original authorization. Inert producer
regression confirms Managed discovery performs no workspace enumeration or
runtime work. The failed first Managed assertion remains failed/consumed; zero
task starts does not claim that no original worker was constructed. Positive
worker/root/database/container cleanup grants no test repeat or parent pass.

### Finite post-fix public text tickets

The approved implementation/qualification scope permits one routine fresh
verification per affected host after the causal fixture fixes qualify. The
spent cooperative initial ledger is not additional human authorization and
must not be reset or ignored. A separate fixed namespace preserves both failed
initial checks and provides only one create-only correction ticket per host.
Admission checks the exact four original canonical audit hashes, matching
identities and positive original worker/root/Managed database/container closure;
the same old audit bytes are checked before writing the new outcome. No old
runtime tree is read, adopted, deleted or granted custody.

All actual configs bind their initial/correction selector explicitly. Ambient
values, unknown selectors and missing flags cannot redirect an initial check.
Missing, altered, malformed, aliased or uncertain audit evidence refuses. A
consumed ticket or unclosed corrected peer refuses; no third slot, automatic
retry, success repeat, arbitrary command/path or changed resource limit exists.
Canonical exact Work/current Source and completed causal-fix proof, pinned safe
inputs and independent pre-effect review separately bind a serial invocation.
The ledger grants no permission and supplies no hostile-user protection or
aggregate OS quota. Original host approval/privacy/ownership/cleanup remain.

Source tests use inert temporary audit replicas and imported configuration
metadata, not models or databases. The current 22-file support set uses complete
bounded 16-file batches at both admission and controller narrowing. An absent
final-batch file cannot silently retain the narrow path. All initial failures,
actual qualification gaps and parent duties remain until genuine new proof.

### Original private text lineage

Qualification traverses original turn/response/result/run/attempt/session/approval
records and compares privately observed original worker text exactly. Runtime
authority is checked on the succeeded attempt and original session; approval is
checked on that session's granted original approval and source-plan revision.
Optional generic-run copies do not replace or define those associations. No
production record is extended to make an assumed fixture shape pass.

Expected identities, byte-count/hash summary and repository methods are captured
before waits or trusted callbacks. Inert original-Core-producer regression and
wrong output/result/runtime/session/approval overlays exercise the actual record
shape without executing a model. The internal optional test hook is not a host
capability and changes no default production or fixture authority.

Finite diagnostic stages identify each read/assertion group without exposing raw
text, its digest, locators or exceptions. Positive count/comparison facts reflect
only checks actually reached; a later failed association cannot become a pass.
Old v1 outcomes and all consumed failed attempts remain intact. Source proof is
not actual saved-result evidence or a fresh ticket. Runtime, resource, privacy,
original shutdown, owned cleanup and parent qualification duties remain.

### One Desktop verification after the saved-lineage correction

The initial two failures and failed Desktop correction remain consumed; the
successful Managed correction remains closed. A separate fixed Desktop-only
saved-lineage ticket is bookkeeping for one routine post-fix verification,
never runtime authority. Admission and outcome verify all eight exact canonical
historical audit hashes, identities and positive original worker/root/database/
container closures. Only known audit files are read. No old runtime tree or PID
is discovered, adopted or cleaned. Changed, missing, linked, aliased, extra or
uncertain audit evidence refuses. The new ticket and outcome use exclusive
creation in a third fixed namespace. No reset, Managed repeat, arbitrary target
or automatic retry is introduced.

Current exact Work, accepted causal Source fixes/current candidate/input pins
and a separate independent effect review still govern actual execution. All
original native/time/storage, authentication, approval, privacy, result and
cleanup controls remain. Inert positive and denial tests use only fresh synthetic
audit files; they do not start a worker/model/database or pass parent criteria.

### Private asset plan approval and atomic execution

Threats include forged approval or source tags, cross-tenant/client/host replay,
metadata drift with unchanged timestamps, approval revocation, duplicate saves,
partial compound builds, stored-receipt corruption and private configuration
disclosure. A source digest supplies no authority. The actual ledger transaction
must validate it against original metadata before admitting a new proposal. A
fresh effect repeats that check under the actual original transaction owner.

Execution uses original plan commands and exact current approval, actor, workspace,
client, host and deadline checks. Original execution fencing serializes writes
against decisions. Business data, a closed finite causal receipt and the existing
shared quota counter commit together. Confirmed replay precedes source compilation
because a successful create changes its own source; current authority and original
approval still apply. No corrupt, expired or uncertain receipt grants a new write.

Focused metadata tests cover compound selection/connections, stale inputs, both
approval modes, revocation, default-off wrappers, concurrent replay, original quota,
SQLite reopen and rollback on business/receipt/counter/fence failures. They use
synthetic records only. Public activation, actual paired app journeys, executable
trust, publication and parent qualification remain separate. There are no model,
provider, native-storage or runtime effects in this private path.

### Public plan inputs and exact nonexecuting preparation

Protect original plan/projection records, private fields and scoped caller
identity against foreign records, cursor confusion, mutated request/reply data,
active local values, callback substitution, missing owners and revocation during
awaits. Original host/client/purpose/role/workspace checks and original workspace
asset access govern. Both hosts capture original configured factories and methods
before permission continuations; the Managed path also checks the original
captured context provider. Plan-preparation requests require Asset write scope
before opening the metadata owner. Ordinary input queries remain read-only.

Contract/application limits bound pages, nodes, edges, identifier enums, cursor
bytes and source-tag shape. Replies are detached and revalidated against exact
requests before later permission waits and egress. The checksum on an opaque
cursor grants no authority. Safe DTOs exclude configuration, source labels,
descriptions, provenance, private fields, raw diagnostics and resource bytes.
No raw repository/file fallback is available. The existing request/response
limits, TLS verification and cancellation checks remain unchanged.

Feature tests use original synthetic metadata, both public read brokers and
official SDK clients over paired local TLS and verified Managed TLS/CA, including
real settlement cancellation. They assert no asset writes, model registry reads,
provider calls or headed initialization. Public plan approval/save activation and
actual whole-app qualification stay pending; source tags grant no approval.

### Configured public asset-plan approval and save

The original Desktop and Managed plan-review owners now explicitly configure
asset-plan changes. Unconfigured library owners and ordinary connections still
deny them. The existing popup and authenticated chat accept the same exact
proposal, source fingerprint, revision and decision. Both display read/write
permissions and the proposed metadata changes. Neither submission nor display
grants permission. Whole-plan and each-change decisions reuse the original
ledger, step order, cancellation and revocation rules.

Capture request data and configured methods before waits. Repeat original
actor/client/workspace/tenant and current permission checks before publication
and inside the original write transaction. Validate asset sources separately
with the original asset validator; do not send them through a legacy system-only
validator or skip source validation. Save uses the existing atomic commands,
finite receipt, shared quota and expiry. A confirmed replay still checks current
approval and returns its original reference. Unknown results do not authorize
another write.

Public codecs require explicit capability and correlate exact operation, source,
workspace, approval and step. The actual Managed route detaches asset replies
before subsequent authority callbacks and rejects private/extra fields, active
Node values and mismatched operations. TLS verification and existing byte/time
limits remain. Connected asset removal requires prior approved disconnection;
there is no implicit cascade. A planning-valid result establishes no runtime,
publication or executable trust.

Focused tests cover all closed changes, meaningful three-type asset plans, both
decision modes and surfaces, stale source, suspended membership, revoked replay,
private replies, post-response withdrawal and default denial. Official SDK tests
use the original owners and actual transport routes with controlled metadata
storage. Real packaged-app and PostgreSQL/RLS journeys remain separate. Reverting
the additive capability wiring leaves default denial and preserves saved history.

### Truthful original Studio authorship

Before Headless custom-draft activation, the shared original Studio workflow can
capture a trusted AI authoring origin. Only its own passive constructor field
selects the origin; semantic input, caller commands, inherited fields, accessors
or later option mutation cannot replace it. The optional stored marker accepts
only human, AI or mixed authorship. All new creates and semantic edits record
the captured origin, including the existing human default. Leaving the option
absent cannot create another legacy-shaped record that hides an AI base.
Pre-existing marker absence remains read-compatible without inventing AI history.

Creation binds the original actor. Edits across origins become mixed and retain
that history. Review and publication retain the stored origin in the original
immutable definition instead of relabeling generated content human-authored.
Original workspace, revision, snapshot and separately authorized publication
controls remain. The marker is descriptive; it is no proof of identity and grants
no permission, trust, review result or license. No new public action, provider,
code execution or storage owner is enabled. Rollback disables new admission and
preserves origin and immutable history.

Derived customization uses the same captured-origin service without opening
caller-controlled provenance. The original protected patch fields and exact
base/implementation/source checks remain. The optional marker describes edits;
the immutable definition combines it with known base authorship, preserves
unknown bases and indicates known AI contributions. Review or publication cannot
relabel edits with the reviewer's origin. Marker absence on unchanged stored
legacy records retains original materialization and snapshot compatibility.
Reopen, review and publication alone insert no marker and rewrite no old bytes.
A new semantic edit records the captured origin and uses the original revision
and review-invalidation controls. Old attribution is not retroactively corrected.
Complete original permission,
revocation, overlay, revision and atomic publication tests remain required.
This component adds no public action, code admission or parent qualification.

### Public declarative asset drafts

Security-relevant assets are original Studio/derived records, exact published
bases, immutable files, consent and causal receipts. A malicious registered client
could attempt provenance injection, stale edits, cross-tenant reads, source
exfiltration, repeated writes or permission withdrawal races. Closed passive DTOs
accept only four declarative intents; finite reads exclude saved private values.
Node owners reject active objects without evaluating them and capture original
ports before waits. Both hosts check original current actor/client/workspace
policy around reads, preparation, mutations and final response publication.

The independent default-off draft capability requires original artifact ports
and explicit existing definition placement. Other Asset/Model flags grant no
draft authority. The original ledger validates exact source inside the supplied
transaction and retains both approval modes and channels. V17 adds no executable
source, arbitrary action tool or second permission ledger. Two independently
prepared writes to one target or creates of the same exact definition refuse.

The original approved step checks revision, causal predecessor, expiry and
withdrawal before effect or replay. Original draft metadata, receipt and shared
quota publish atomically. New immutable writes require exact readback; uncertain
bytes remain, with no claim of physical rollback. Studio semantic replacement
and derived patch replacement are explicit in popup/chat consent. Original files,
overlays and AI authorship are preserved. Save grants no review, publication,
code trust, license or execution readiness. Tests cover all four commands, both
hosts/modes/channels, official SDK/local TLS/routes, rollback and hostile replies.
Controlled SQLite evidence does not qualify PostgreSQL/RLS or packaged apps.
Rollback disables new admission and retains history and compatible readers.

### Passive exact draft transitions

Disposition: `security-relevant`. Protect draft semantics, source/overlay and
review snapshots, exact base/definition metadata and current scoped actor/client
permissions. Four closed Studio/derived review/publication intents accept only
saved identity/revision and finite current-host/workspace/retry fields. Source,
actor, trust, lifecycle outputs and library commands cannot enter this contract.
Node ingress refuses active/Proxy/accessor values without evaluation; original
metadata methods and authority are captured before policy waits.

The private compiler repeatedly observes normalized original records and the
full existing definition body, plus selected exact eligible-base snapshot data.
It excludes unselected backing-resource fields. A domain- and action-specific
source tag is comparison data, never authority. Review retains original editable
states and Studio collision rules; publication requires the original reviewed
record/snapshot. Missing, closed, wrong-scope, drifted or revoked metadata and
ended permissions refuse. Replies contain caller intent and finite IDs/hashes,
not saved semantic/default/source values, actor identity or artifact locators.

Preparation has no write, approval, publication, promotion or runtime capability.
Metadata checks cannot establish semantic validity, verified source bytes or
code trust. Original separately approved effect owners must reprepare in their
owned transaction and verify immutable source. Tests exercise original reviewed
and published records, zero writes after setup, stale source/review/base/body,
currentness, passive inputs, malformed scope and non-disclosure. Rollback removes
additive private admission while preserving all original records and history.

### Private original draft transition effects

Separate exact review and publication requests bind their original private source
and expected revision. The existing consent owner must supply authorization,
approval fence and current lifetime to the owned transaction. Reprepare before
fresh mutation; replay checks current authority before returning an old causal
result. Keep the original 24-hour lifetime and shared 2,048 receipt quota.

The composer uses original workspace access, Studio/derived semantic review,
immutable source verification, pinned-base checks and publication owner. Capture
artifact methods before waits, check policy around every call and confirm new
bytes and saved snapshot/definition linkage. All metadata, original publication,
causal receipt and quota use the same transaction. A late fence/count/receipt
failure rolls back metadata; preserve uncertain external immutable bytes.

Focused evidence covers all four original commands, byte corruption, source
drift, base revocation, withdrawal, nested publication rollback and SQLite reopen
and replay. Finite output exposes only exact saved references and review digest;
it grants no code trust, implementation release, runtime or library permission.
Public consent and actual host qualification are still separate.

### Public original transition capability

Draft Save, Asset-plan and Model flags cannot enable review/publication. The
independent transition gate requires original artifacts and explicit trusted
definition placement. New proposal and stored read/decision gates are separate.
Closed v18 input accepts no caller actor, trust, source file, publication result
or library command. Preparation correlates exact normalized action, saved
identity/revision, nonce, workspace and source tag; semantic validity is not checked.

Reuse the original consent ledger, both modes/channels and owned-step engine.
Preserve old fingerprints. Refuse conflicting same-draft static mutations.
Publication binds a real reviewed snapshot and separate fresh consent. Older
wrappers strip the transition owner and refuse the whole plan. Preserve original
permission/scope, approval revision/order/deadline, TTL/shared quota, source
reprepare, rollback and output fences. Strict official-tool/IPC/browser codecs
release only finite results, with no executable or library authority.

## Advanced asset trust metadata

`assets.inspect-trust` uses the original plan-review read purpose, current
workspace Asset read authorization and original host/client/principal fences.
Its closed selectors identify exact saved customization/proposal revisions,
immutable implementation/definition references and retained package digests.
There is no caller-supplied actor, scope, trust policy or executable action.

The application owner captures readonly original methods before permission
waits. It refuses active local values and non-native promise results, detaches
returned metadata before another policy continuation, checks related source/
draft/build identities and rechecks current authorization before publication.
Bounded inventories reject duplicate/cross-workspace records. Their opaque
cursors bind current reader context and the complete observed safe view.

Only finite metadata is public. Raw source, saved semantics/defaults, paths,
artifact locators, actors and diagnostic bodies remain private. Retained trust
labels or inspection eligibility cannot grant admission or readiness. No original
source reader, package inspection write, build/admission/release, activation or
runtime owner is invoked. Original executable policy and revocation still apply
when a later separately authorized action attempts to use an implementation.

Focused contract/application/original-host/official-client tests cover scope,
revision/digest/lineage substitution, active inputs, borrowed-result mutation,
revocation, missing owners and late authority withdrawal. Metadata inspection
is not fresh package-byte verification or parent/application qualification.

## Private saved-view transport boundary

Disposition: `security-relevant`. The separate saved-view app operation is a
readonly interactive IPC/HTTP seam. Canonical identity/revision capture precedes
waits. Original IPC sender admission, authenticated API `asset:read`, tenant
partitions and repeated application workspace authorization protect actual saved
semantics and source. Desktop uses a dedicated original readonly composition;
opening this read cannot initialize Asset features or install Foundation. Managed
uses the original view reader without readiness. Original verified base/overlay,
current record/revocation and saved lifecycle checks remain unchanged.

Private replies do not cross into Headless metadata, contexts, acknowledgements
or logs. Both clients require exact workspace/customization/revision and the
readonly result markers. Malformed, foreign, stale, unavailable and adapter-error
cases cannot yield a successful view or private error details. This app-read
qualification alone grants no visible UI, mutation, activation or parent pass.

## Read-only native saved editors

Disposition: `security-relevant`. The interactive app may stage the original
Studio/customization editor from an authorized exact saved view. A detached copy,
workspace/identity/revision correlation, original record/resource validators and
pinned-base checks prevent foreign or placeholder contents from declaring native
readiness. Preserve the original private semantic limits and actual lifecycle.
Private semantics and source stay out of tool metadata, context and receipts.

Readonly instances do not dispatch editor reads, searches or mutations. Disable
controls and guard mutation admission. Suppress editor notifications and dialogs;
render source as text. Mounted/current readiness is necessary but does not itself
authorize a visible effect. The later host handoff must check the same lease and
presentation generation immediately before reveal. Keep the original manual
instance mounted, with independent accessible IDs and unfinished values. Focused
whole-editor cases prove the component contract; actual window handoff and host
journeys remain pending.

## Original read-only Studio point reads

Disposition: `security-relevant`. Showing a saved Studio draft must not initialize
Foundation or mutable authoring. The dedicated application owner accepts only
original read ports. It captures canonical workspace/draft identity before
waiting, checks original AssetRead around I/O, detaches saved metadata and uses
the same verified artifact decoding/descriptor checks as original review. It
compares the full current saved record after byte I/O and denies changed owners,
foreign/stale records, revoked policy and corrupt source with fixed safe errors.
The Desktop point-read composition selects the original organization partition
and artifact adapter without invoking the mutable feature. No writer, installer,
trust, activation or execution authority follows. Focused original lifecycle,
authorization, immutable adapter and native UI cases remain required. Native
window delivery and actual host journeys are separate pending obligations.

## Exact delivered-command preparation

Disposition: `security-relevant`. Private Asset preparation may obtain its
selector only from the original queue's current delivered first unfinished
command, with the exact lease, sequence and command ID. A command-shaped metadata
peek is not delivery. The detached proof cannot mutate nested queue identity.
Expiry, acknowledgement, undeliverable status, close and lease retirement deny
pending reads. Foreign attempts cannot retire a genuine lease.

The existing scoped saved reader retains actor, host, workspace and policy
checks. Recheck the delivered command before entering that owner and after its
original permission/read checks. Caller-supplied alternative Asset selectors,
active input and private exceptions cannot yield a view. Queue/time/byte/count
limits, context and acknowledgement formats remain unchanged. This private
component enables no new transport, connector operation, visible effect or
readiness assertion. Native view delivery and actual host qualification remain
pending.

## Read-only native definition details

Disposition: `security-relevant`. Hidden Catalog/User Library preparation reuses
the original detail panel, with an optional readonly mode. Detach the actual
saved display model and correlate its definition ID/version and optional
reference to the exact existing target. Missing/loading/errored, foreign and
stale inputs cannot declare readiness. A connected actual native section and a
synchronous current check are required. Target or callback replacement during
that check denies readiness; observer exceptions disclose no private detail.
Native Promise callback rejections are observed without awaiting them or
invoking arbitrary thenables. Only an immediate boolean `true` supplies the
current fence; asynchronous completion never becomes readiness evidence.

Presentation instances never mount the Foundation preview or validation action.
Original sanitized detail rendering, manual preview/actions and accessible
advanced sections remain. The caller still owns original app-read authorization,
workspace/lease/generation fences, hidden/inert staging, immediate reveal checks
and retirement. A native component callback alone grants no lease, visible
effect, mutation, connector content, Task completion or host qualification.

## Complete private Asset contents

Disposition: `security-relevant`. The application native-view reader accepts
only the existing seven exact Asset targets and a host-provided current window
binding with its original interactive actor and policy. Original tenant/workspace
ownership, AssetRead, selected reader receivers/methods and callback identities
are captured and rechecked around waits. Recheck the separate window policy
after authorization and before each original point read. Correlate saved definition/version,
draft revision, plan timestamp and preview identity; compare two original read
snapshots and deny changed, foreign, malformed, absent or retired results.

The readonly port selects existing Definition, saved Studio/customization,
composition-plan and preview owners. It has no writer, installer, discovery or
runtime role. Original readers keep source verification, pinned-base/revocation,
saved lifecycle and applicable Model metadata authorization. Complete source and
semantics remain private UI-facing application data. Planning codecs, connector
context and acknowledgement shapes remain unchanged.

The original private saved-view capture is shared without small planning-copy
limits. Inspect passive descriptors before cloning; original record/semantic/
source codecs retain their own allowances. This is no global preallocation,
byte custody or protected-storage proof. The interactive transport must still
authenticate the exact document, derive selection from the original delivered
command, fence private reply publication and retire it on cancellation. Native
staging/reveal, actual host journeys and parent qualification remain pending.

## Passive System lifecycle reads

The exact System/revision, build and release identities, mixed Model/Artifact
resource references and private saved settings cross the original Headless
planning boundary. Threats include foreign or substituted targets, stale actor
or registration grants, replacement owner/policy methods, active getters/proxies,
mixed/private replies, fabricated readiness and passive reads starting installers.

The existing authenticated Desktop/Managed brokers require planning purpose and
current exact workspace authority. Original policy/factory/reader methods are
captured before waits; denial-only lifetime checks and repeated policy decisions
protect both factory calls and final replies. Model references require ModelRead;
opaque resource references require ArtifactRead as well as workspace/Asset read.
Application results, host replies, HTTP results and MCP replies are copied,
bounded and independently correlated. Unknown/mixed/private/error details deny.

Preparation uses only original saved metadata and its trusted host profile. It
does not initialize features, seed implementations, discover/load Models, read
artifact bytes, fetch providers or start a runtime. Missing prerequisites remain
failed readiness checks. `effects: none` and `executionReadiness: not-checked`
are enforced. MCP retains its fixed tool/byte/time/concurrency bounds and legacy
summary read; lifecycle selectors are denied outside plan-review. Focused
tests cover success, original read-only preparation, active data, scope/actor/
client changes, exact correlation, private replies and post-HTTPS cancellation.
This read evidence grants no build, publication, deployment, executable or parent
qualification. Actual complete System workflows remain separate roadmap work.

## Private original Guided build execution

Disposition: `security-relevant`. Capture trusted passive configuration before
permission waits. Reuse original Guided/Request, resolver, materializer, hasher
and artifact adapter; intercept only the original queued write. New attempts
must pass the actual transaction-scoped policy and exact metadata compilation.
Keep original build/artifact I/O outside those transactions. The normal build
composition keeps its original repository, profile behavior and output rules.

Report a start only after causal queued acceptance. Accepted backend work may
finish after caller withdrawal, but outward replies still require current
authority. Observe both completion/rejection and track owned jobs for an internal
host wait after admission closes; waiting grants no effect. Preserve original
immutable output/lock hashes, CAS status and operator Cancel. Lost acceptance
acknowledgement stays unconfirmed; replay never calls the builder again.

Only the original new live issue continuation, after its request settles, may
record a definite non-start. The transaction must prove no accepted index or
business record exists. This terminal bookkeeping can finish after outward
withdrawal, grants no restart, and cannot replace accepted/unknown business rows.
No public Root/MCP, executable runtime or release authority follows. Controlled
object backing and approval state in focused Core/SQLite tests do not qualify
installed hosts or public plan/Cancel wiring. No models or accuracy tests run.

## Private original-build attempt boundary

Disposition: `security-relevant`. Preserve exact actor/client/host/workspace/plan/
step/source integrity and one-attempt admission. Capture passive descriptors and
original policy/compiler/transaction methods before waits. Require the original
plan owner to check current approval and every existing resource scope using the
actual root transaction; decoding a plan descriptor never grants those rights.
Reproduce exact original preparation before issue and queued acceptance. Bind
causal point indexes and reuse the existing per-client/workspace receipt cap.

Only a new committed issue yields an in-memory one-use continuation. It accepts
only the exact original empty queued record, atomically with its receipt/index.
Accepted replay requires current authority, intact indexes and matching business
record; it never starts a build. Rollback cannot leave partial acceptance.
Uncertain commit acknowledgement preserves issued/accepted records; it never
permits a replacement start or adoption of an old continuation. Missing/corrupt/
foreign proof denies. No external I/O, artifact bytes, model or runtime port is
available. Public execution/status/Cancel and parent qualification remain pending.

## Private System build preparation boundary

Disposition: `security-relevant`. Protect saved revision integrity, trusted host
profile, resource policy and approval scope. Reject caller profile/capability
fields, active data, foreign/stale sources and private or wire-shaped substitutes.
Capture original methods before permission waits, detach results before later
callbacks, require strict live actor/registration authority and observe every
returned dependency. Bound concurrent observations to the existing 64-resource
limit; incomplete or failed observations cannot produce a draft. Keep the existing
16 KiB reply limit. Bind exact source/profile/resources/scopes by digest and
reread the saved source before returning. Recheck all observed resource rights.

Only original recorded metadata and guided readiness are used. No installer,
model discovery/weights, artifact bytes, writes, release or runtime is available.
These scoped checks qualify preparation only; execution must independently
reproduce the draft after user approval. Actual public build attempt ownership,
status/Cancel and host/parent qualification remain pending. Existing read/write
scopes request delegation of user rights and never create ACLs or permissions.

## Private System design preparation boundary

- **Actor or workspace drift:** Capture the original client, organization,
  principal, workspace and policy methods. Strict synchronous lifetime checks and
  deny-only policy checks surround every asynchronous continuation.
- **Unapproved or hidden resource reads:** The original metadata-only preview
  factory awaits the captured resource authorizer before Model/Artifact reads.
  Bound unique resource identities to 64. Retain denial even if the preview owner
  swallows an error; pending checks cannot certify a proposal. Proposed Model
  bindings need an observed authorized record. No discovery, installation,
  runtime or provider fallback is available.
- **Changed edits or stale preview:** Reuse original semantic parsing, validation
  and preview digest. Bind exact host, workspace, System/base revision, desired
  changes and retry key. A later approved Save must independently preview again
  and compare the pinned source through the original transaction owner.
- **Private data or active replies:** Reject Node Proxies and accessors before
  portable reflection. Capture the original private preview result synchronously
  before any later policy wait can mutate a shared reply. Rebuild closed passive request/result data within the
  existing 8 KiB request and 16 KiB reply limits. Project only original finite
  failure codes, change counts, required scope names, desired edits and digest.
  Existing settings, diagnostics, removed-ID lists and internal errors stay private.
- **Preview mistaken for permission:** Effects stay `none`, approval stays
  `required`, and execution readiness stays `not-checked`. This private adapter
  exposes no approval or effect port. Public host/tool activation, original Save
  integration and two-host lifecycle qualification remain pending separate tasks.

## Private approved System design Save boundary

- **Unapproved or broader intent:** Version 19 binds exact saved base, desired
  semantic edits, retry key, preview digest, finite requirements and removal
  summary. Separate default-off new/stored/execution gates prevent older owners
  or a caller's declaration from granting the effect. Same-System revision
  guesses after another rename/design write are refused in compound plans.
- **Stale or substituted preparation:** Recompute original metadata preparation
  through the supplied transaction owner before new Save. Capture its Node-safe
  detached reply immediately; compare original effect, required scopes and
  summary. Freeze target/request data before policy waits and capture original
  compiler method/receiver. Malformed, changed, private or active replies deny.
- **Loss of authority or approval:** Strict currentness and policy results retire
  the private step on denial. The original approval fence, exact actor/client/
  organization/workspace, deadline and prior-step receipt checks remain. Repeat
  exact captured owner/scope/request authorization after compiler/receipt awaits,
  before the mutation selection returns. An outward denial after commit is not
  sufficient protection. Denial, withdrawal after preparation, concurrent base
  changes and corrupt quotas must
  leave the saved source unchanged.
- **Duplicate effects or broken historical replay:** Reuse the original atomic
  System receipt and plan-scoped key. Exact completed replay checks current
  authority but does not demand the historical base again. Unknown, expired or
  corrupt receipts grant no replacement. No second writer or approval ledger.
- **Misleading consent or stored JSON order:** Reuse the existing encoded review
  envelope. Both approval codecs and shared popup/chat controls retain the exact
  permissions, changes and total child/binding removals. Proposed values remain
  inert text. No model call, build, runtime, transfer or publication is implied.

This task qualifies private protocol/Save and focused shared interactions only.
Public host/chat composition and actual full-System lifecycle journeys remain
separate. Full aggregate controller and product qualification remain pending;
retained earlier failed attempts are not overwritten or reclassified as passes.

### Shared original design metadata ownership

The shared design composer requires the original organization partition and
trusted definition placement. Observe and authorize Asset and recorded Model
metadata before each original read. Approved-step preparation refuses resource
scopes missing from the exact approved descriptor; the descriptor is never a
grant. Keep strict current actor/client/workspace/resource authority around waits.
Preparation has no mutation port, template materialization, discovery, installer,
artifact bytes, provider or runtime. Review validation and new-step preparation
compose all repositories from their actual supplied transaction owner. Preserve
original exact source/scopes/summary checks and atomic Save/replay. These private
owners alone cannot expose a public capability or complete its owning task.

Public System design preparation requires configured plan-review purpose, current exact actor/client/workspace authority and original AssetWrite/resource policy before metadata reads. Detach passive inputs and private replies before later awaits. Host, authenticated HTTP and MCP decoders independently bind System/base/edits/key and reject unknown fields, active objects, private envelopes and altered effects. Private failure details do not cross the boundary; original stale/invalid-edit codes map to existing finite read codes. Root metadata factories do not install, discover, load or execute. Returned proposals grant no approval or design Save capability.

Public System design approval/Save: treat prepared proposals and client capability flags as untrusted data. Only trusted Root configuration enables the distinct design effect. Validate exact base, semantic edits, digest, observed resource scopes, summary, actor/client/workspace and current approval revision before mutation. Reuse the original transaction, validator and causal receipt owner. Require ModelRead or ArtifactRead only where observed; never promote these to ModelWrite or the older Context writer scopes. Original popup/chat approval channels show child-removal counts and permissions. Current authority also fences completed replay and reply publication. Controlled Core/SQLite/HTTP/SDK/IPC evidence is distinct from actual host lifecycle and final roadmap qualification.

Typed conversation design changes are admitted only by the observed-resource design composition. Capture its own strict-true flag once; ordinary semantic/authoring owners deny before dependency or Model access. Keep direct-authoring MCP schemas on their original five kinds. Typed Model selection accepts one bounded saved record ID and the exact original composer field; it never enables generic resource references. Require the exact Model ID in the preparation observer set, including when an injected preview reports success without doing its work. Conversation linking resolves exact original composer/history definitions, unique same-System endpoints and the original persisted-only metadata; caller metadata, ports and transcript modes are excluded. Original current resource authority, preview digest, approval, transaction, causal replay and publication fences remain unchanged. Synthetic metadata tests prove software behavior only, not physical Model readiness or inference.

## Public build preparation disclosure boundary

Security impact: security-relevant. A planning client could alter a target,
substitute a profile, reuse withdrawn rights, or return private/active data.
Node boundaries copy passive own data before awaits; portable closed codecs
independently bind the original host/workspace/System/revisions/key and both
digests. Missing owner configuration omits availability. Original current
Workspace/Asset/Artifact scopes are required before reading and after reply;
ModelRead remains latched after any model observation, including final reply
validation. Host methods and receivers are captured before policy callbacks.
HTTP/MCP reject mixed selectors, foreign/private replies and cancellation.
Preparation does not initialize features, write metadata, read artifact bytes,
install implementations or invoke models/builds. Focused Core/SQLite stored
Form, both host policy, HTTP and official SDK tests cover these controls.
These tests do not qualify installed hosts or public build execution/Cancel.

## Exact build approval planning boundary

Security impact: security-relevant. A client could forge a profile or count,
reuse a stale source, omit a required resource permission, or reinterpret build
approval as another executable operation. Preview v20 and the original ledger
use a separate default-off build capability. Current original full scope policy
and exact resource allowlisting surround metadata access. The trusted profile
and methods, request, scope and whole reply are captured before continuations.
New proposals must reproduce the entire original prepared result in the actual
root owning transaction. No retained root lookup, nested transaction, feature
initializer, installer, artifact bytes or runtime is admitted. Exact encoded
proposal history remains in the original record formats; reading or deciding
stored build approval requires explicit build configuration. Generic author and
step preparation deny a build-bearing plan. The existing ModalDialog/chat shows
the exact permissions and profile with escaped text and original decision
envelopes. Focused Core/SQLite and UI tests cover these controls. Public original
dispatch, Cancel, installed-host and final qualification are separate gaps.

## Actual approval-bound private build execution

Security impact: security-relevant. A client could forge a decision or body,
skip an earlier step, change the physical profile, race expiry/revocation,
repeat an uncertain attempt or abandon backend work. Node ingress captures only
the exact query; the original ledger supplies its immutable approved request.
Current original policy, decision revision, deadline and real predecessor
receipts are checked in the actual root owner. Issue/queued acceptance writes
the original execution fence. The observed deadline remains in the commit
predicate. Exact original metadata and the actual captured execution profile
must reproduce the approved digests. Readonly original attempt/index/business
proof returns accepted/uncertain/terminal history without a new factory call or
continuation. Selected builds cannot fall through to generic authoring. A
private marker and captured metadata owner allow only original sibling steps
in mixed plans. Accepted backend jobs continue under their original owner and
are drained before storage closes; caller withdrawal is not implicit Cancel.
Focused Core/SQLite/profile tests cover original Form outputs/integrity, replay,
malformed/foreign/profile/policy/expiry denial, actual queued-commit expiry,
real decision withdrawal, predecessor ordering, uncertain/no-start history,
concurrency, explicit original Cancel and shutdown ownership. No model,
download, training, release or runtime is started. Public Root/tool dispatch,
stable multi-tenant response publication and installed-host/PostgreSQL evidence
remain genuine separate qualification gaps.

## Approved deterministic build transport controls

Threats include caller-selected profiles, forged or stale approval, reordered mixed steps, cross-client/tenant references, duplicate queue effects and disclosure after revocation or role loss. The public Roots enable only separately captured original profile/placement/ports. Original owned metadata validates exact saved resources, required scopes and the entire prepared result; original decision fences and causal attempt receipts guard acceptance. Closed results expose only exact original identities and expiry. Before publishing, reselect the original approved step and accepted business/causal proof under current full role/grant/expiry in the actual owned/stable-read transaction. Unknown issues remain unconfirmed and cannot be retried or adopted. Original accepted backend custody survives outward withdrawal and drains before storage closure. Focused actual Core/SQLite host-composer, authenticated route and official SDK journeys cover success/replay plus disabled, unapproved, stale/foreign correlation, lost permission, revocation and original sibling/shutdown boundaries. No actual model, release/runtime, external provider or installed PostgreSQL pass follows. Explicit public Cancel is governed separately by the accepted-lineage control boundary below.

## Accepted-lineage build cancellation boundary

Threats include cancelling another client/tenant/host build, adopting an unconfirmed issue, renewing a revoked approval, racing role withdrawal after a CAS write, publishing stale authority, and claiming cancellation means worker exit or artifact cleanup. Controls: original Node passive ingress before portable reflection; closed correlated target; exact original historical build input plus original accepted attempt/index/business proof; current full original scopes in the actual owning transaction; original cancellation use case and CAS; post-write policy/current checks that throw for rollback; read-only idempotent/terminal observation; original stable/serialized publication proof. Never change the execution approval reader to enable Cancel. Unknown issues remain unconfirmed and cannot be adopted. No fresh runtime, artifacts deletion or implicit cancellation on consent loss follows. Focused Core/SQLite original host and HTTP/TLS/official-SDK journeys cover positive control/revocation recovery, expiry independence, foreign/malformed/active/unknown ownership, role-loss rollback, terminal truth and independent backend drain. This local support is not installed-host or whole-roadmap qualification.

## Pure reference-data test input boundary

Threats include treating an unapproved manifest as release/runtime permission, widening field/action/masking policy during extraction, bypassing original workspace/release lookup, or presenting static parsing as functional execution. The pure parser accepts serialized JSON without reflecting active objects and preserves original finite definitions, exact Form selection and policy denials. Original release/workspace and verified-artifact checks stay in the original release owner; the parser performs no I/O and creates no approval, source grant, runtime effect or test allocation. Focused original resolver/use-case and secured data-reference runtime fixtures protect these boundaries. This is Task9 input support, not qualified bounded test execution, a sandbox, model quality or parent qualification.

## Private fixed reference-check boundary

Protected data is synthetic and remains inside a fresh memory-only allocation.
Threats include cross-run/production data confusion, active-object input, partial
record/audit writes, unbounded storage, reuse after cancellation, fabricated test
passes and raw payload disclosure. Controls are private opaque namespace keys,
no injected production repository or runtime ports, passive exact schemas, bounded
copying before storage, atomic quotas/CAS/audit correlation, detached reads,
latched currentness and permanent disposal in `finally`. One owner admits one run.
Eight shipped cases use original application behavior; no caller code executes.
Reports contain finite IDs/outcomes, the exact serialized-input digest and safe
counters. Quota loss cannot become completion. Unsupported definitions and
not-applicable checks remain explicit. Tests cover actual original data behavior,
foreign scope, active input, quota/CAS failure, time/currentness loss and cleanup.
Residual limits: JSON byte quotas are not process-RAM enforcement; the deadline
is cooperative, and Map retirement proves no native cleanup. No approved release
is created. Public exact-build/facet authority, approved dispatch, independent
accepted-backend custody and installed-host evidence remain pending. Imported
or authored code, models and providers remain unavailable through this owner.

## Exact original built-reference source boundary

Protect private artifact bytes, original source identity and truthful test reports.
Threats include forged caller manifests, cross-workspace or stale build selection,
substituted artifacts, forged trusted labels, revoked implementations, active
binary/object replies and disclosure after authority loss. Capture original read
and resolution methods; admit exact successful build/System/revision and expected
hashes. Recompute the original lock hash and compare exact existing shipped seed
identities and originally normalized facets. Use original resolution before and
after tests for current compatibility, binding and revocation. Display labels do
not define identity. Never initialize features or call executable facet entries.

Bound the unique manifest descriptor before reading, retain original read/storage
guards, and independently verify bytes, hash, size, lock and instance correlation.
Use native typed-array slots without invoking accessors; refuse shared buffers.
Original currentness surrounds awaits and latches on loss. Re-read the original
build after fixed execution; changed/revoked/withdrawn results cannot be published.
Fresh test Maps retire inside the qualified inner owner. Failure output contains
only closed stages, with no exceptions, paths, source or records. Focused actual
template/builder/seed/resolver/artifact tests cover success, mutation/corruption,
before/after revocation, currentness, concurrency, active ingress and safe output.
Residual limits: this private fixed data suite is not public execution authority,
an arbitrary-code/OS sandbox, a process-memory ceiling, all System behavior or
installed-host qualification. Approval/task/control/evidence and independent
accepted backend custody remain pending; model/provider sources remain refused.

## Data-only System-test protocol boundary

Threats are forged source/host/task selection, authority or profile-limit claims,
arbitrary caller code/paths, active fields, fabricated cases/counts/cleanup, raw
diagnostic disclosure and treating a source-verified report as qualification.
The closed portable codecs reuse original passive and identity readers, exact
known fields, canonical hashes/UUIDs and a fixed reviewed profile. Node ingress
must retain its original Proxy guard before portable reflection. Permissions
and JSON quotas are descriptive, never grants or process-RAM/OS isolation.

Correlate reports to the expected manifest; require actual fixed ordered cases
and counts, restrict not-applicable to the two eligible cases, and preserve
pre-allocation/partial failures and unavailable results. A report exposes no raw
records or exceptions. Successful task data needs confirmed retirement of owned
test Maps plus a separate bounded evidence descriptor; the descriptor alone
verifies no bytes. Task/progress/control identities stay bound to the current
host/workspace/selection and original step. Queued/running, cancelled, unknown
or cleanup-pending data cannot become success. Focused positive/negative codecs
and original plan tests guard these claims. Current public readers remain
unconfigured; original policy, approval, causal store/backend, artifact verification
and stable publication are required by later wiring and remain pending.

Preserve observed case facts after later evidence failure without promoting task
success: a failed task may retain a completed report only with an explicit closed
diagnostic. Timeout may retain a cancelled partial report under a failed task
with a deadline diagnostic. Neither creates a user cancellation request or a pass.

## Original System-test approval ledger

Threats include a build approval being reused as test permission, foreign or stale
build/manifest substitution, altered popup limits, active inputs, lost policy or
transaction custody, and a stored private test entering an older public owner.
Use separate default-off new/stored gates, captured callbacks, passive detached
inputs, exact source digests, the actual original transaction and current required
scopes before/after metadata reads. Preserve original encoded JSON identity,
decision revisions, expiry and fence checks. Fixed preview v21 effects/limits
are reconstructed by original popup/chat/Managed codecs. Existing app owners
and generic receipt fallbacks deny tests. Focused Core/SQLite fixtures build real
original Systems, then prove ledger behavior under controlled policy callbacks;
no installed-host, physical test execution, full business-policy, PostgreSQL or
parent qualification is claimed. Later execution must independently verify all
source bytes, implementation trust, current authority, task custody and cleanup.

## Private System-test task record integrity

Threats include cross-client/actor/workspace reads, task/plan index substitution,
request-key changes hidden by canonical input hashing, duplicate starts, lost
transaction fences, regressing progress/control state and false success after
evidence failure or unknown custody. Capture passive identities and original
storage methods. Bind exact request keys, scope and both immutable point indexes;
require original transaction/CAS and the unchanged receipt quota. Roll back intent,
indexes and count together when the enclosing fence retires. Do not repair
corruption, enumerate tasks or create dispatch from recorded metadata.

Terminal records retain their case/evidence/cleanup facts. Record completed cases
with an evidence-failed task without promoting success; retain no report/evidence
for unknown custody. Shape validation is not physical evidence verification or
worker-exit proof. Current original authorization, accepted backend ownership,
artifact bytes, public transport and actual hosts remain separately required.
Core/SQLite fixtures test metadata and original transaction behavior with synthetic
source/report values; they execute no test job, model, provider or artifact writer.

## Private approved System-test execution custody

Threats include substituted caller requests/ports, stale approvals, duplicate jobs,
adoption of unknown intent, lost caller replies, cross-scope status/Stop, forged
evidence and false cleanup after cancellation. Select original stored requests and
capture original policy/transaction/build/artifact methods. Recheck original source,
scope, expiry and predecessor receipts; fence new intent atomically. Execute only
the fixed trusted data profile outside storage transactions, with a single active
slot and tracked admission/accepted jobs. Caller lifetime is not backend custody.

Read/Stop recheck original full task scope and current policy. Stop stays pending
until actual owned calls retire; unknown history grants no adoption or cleanup
proof. Persist monotonic numeric progress without private data or exception text.
Independently verify bounded immutable evidence bytes, reject shared/exotic byte
inputs, and preserve observed cases under failed task status after late source or
evidence failure. Terminal predecessor metadata permits ordering only. Cooperative
case deadlines do not isolate arbitrary callbacks or prove OS worker exit. Actual
Core/SQLite built-System fixtures qualify this private composition under controlled
policy callbacks; public Roots, PostgreSQL, installed-host and parent qualification
remain separate. No model, executable facet or provider call is enabled.

The shared response bridge also guards delayed disclosure, changed grants/roles,
cross-scope task references, stale progress and weakened Stop permissions. Capture
original callback receivers, use exact opt-in reference-only result decoding and
retain one accepted execution owner across requests. Original decision/expiry
gates start responses. Status/Stop recheck full current task/action policy in the
caller's actual owned/stable-read view, without a nested transaction. Compare exact
current task facts and synchronously send only while caller/grant lifetime remains
current. Stop publication retains cancel policy, not only read permission. Caller
loss blocks disclosure but grants no backend cancellation/adoption. This shared
component does not activate public Roots/transports or qualify installed hosts.
Recheck and latch the channel grant after awaited publication reads and before
send. Pass the original view to storage-backed grant checks; never substitute an
ambient lookup or downgrade Stop authorization to read access.

## Original System-test API authority

Qualification must distinguish a queued UI withdrawal from a saved revocation.
The shared System journey reads the exact approval after the click, requires
revoked state at a later revision, then makes one denial probe. Original Root
regressions reproduce delayed decisions on both hosts. Denied status, stale
revocation metadata or a successful post-revocation replay remains a failure.
This changes only the test witness; original authority, replay rules, execution
custody and mutation policy remain unchanged. No elapsed delay grants authority.

The Managed lifecycle fixture must not infer released data access from an outer
API audit or token role. Its actual stored operator is denied by the unchanged
reference Form policy. Test-specific create/read grants must be original
exact-source design edits, separately approved, built and released only for the
fresh synthetic System. Preserve existing roles, update/list restrictions,
protected fields, masking and earlier revisions; never change membership or a
global template to force the case through. Focused tests retain default operator
denial despite forged token owner claims, owner success, revised create/read
access and unchanged masking/other denials. Normal data observations contain only
finite operation/status/ok facts and grant no native or parent qualification.

Legitimate progress can advance between initial observation and publication.
Live-read transports therefore require an explicit current-task publisher: read,
validate and freeze the exact current task inside the original owner, retain all
current task and channel checks, then synchronously send only that callback value.
Each transport revalidates its passive shape and exact selection. Missing fresh
publication, malformed/foreign values, revoked policy and failed PostgreSQL locks
disclose no task. Keep the old fixed-snapshot equality publisher unchanged for
existing callers and Stop. Never mutate frozen results, retry a forbidden read,
adopt a worker or relax locking to mask progress races. Controlled Core/SQLite
and original HTTP regressions are not current installed-host/PostgreSQL proof.

Threats include approval bypass, stale or foreign task access, permission withdrawal during disclosure, misleading Stop/cleanup replies, intent adoption and accidental dispatch through older generic wrappers. Controls use passive captured configuration, exact original ledger selection, current full test action scopes, original client/organization/workspace/host, retained channel generations and supplied-owner role checks. Capture the publication callback before later waits; decode only closed correlated task DTOs and require original serialized/stable publication proof for success. Stop retains write policy and original task lineage independently of renewed approval. Accepted backend custody outlives caller loss; shutdown drains it before storage closes. Older wrappers remove test hooks, and terminal predecessor facts prove ordering only. Focused original Core/SQLite Root, TLS/HTTP and Desktop approval tests cover these boundaries. Browser client decoding, MCP, real installed hosts/PostgreSQL and parent qualification remain pending. No model, arbitrary executable facet or provider call is enabled.

## Chat-side fixed-test requests and recorded manifest metadata

Treat recorded manifest digests as bounded metadata in the same read class as existing build lock digests, never artifact contents, physical integrity or permission. Original template revisions can retain a private description; accept that known field without projecting it, reject accessors and retain all other closed-field checks. Threats include cross-selector substitution, stale/forged source hashes, approval confusion, secret echo, late aborted disclosure and treating uncertain Stop as success. Controls use exact original metadata/plan/task correlation, original current role/client/workspace/host/organization, closed passive decoding, fixed TLS paths, unchanged quotas/deadlines and no redirects. Mutually exclude context-query/build-cancel/test-cancel selectors. Read failures stay unavailable; Stop transport ambiguity stays operation-unconfirmed. Existing original execution still verifies physical artifacts and refuses unsupported/imported code. Preserve failures and require new explicit approval for corrected intent only after confirmed cleanup. Synthetic Root/SQLite/TLS/SDK and browser-client evidence is not installed-host/PostgreSQL, model-quality or final parent qualification.

## Recorded System release candidate preparation

- Assets and boundary: the original typed build repository, immutable release
  identity, compatibility and artifact descriptors. This private application
  reader does not accept a caller's actor, permission or approval claim.
- Threats: a preview presented as approval or verified evidence; foreign or
  unsuccessful records; mutable preview data changing saved input; drift between
  preparation and actual release derivation; bypass of original artifact checks.
- Controls: exact workspace/build association; successful locked record only;
  detached metadata explicitly marked no effects, approval required, integrity
  unchecked and readiness unchecked. The reader has no artifact, writer,
  provider, runtime or lazy catalog port. Shared derivation preserves original
  content addresses and compatibility. Original approval keeps expected-lock,
  full verified-artifact, requested-address and immutable repository checks.
- Evidence and limits: focused metadata/equivalence/mutation/denial tests and
  original build/contract/Guided regressions. Typed repository data is not a
  Headless wire decoder or an authority proof. No public Headless operation,
  installed host, Task10, deployment/runtime or parent qualification follows.

## Passive Headless System release review

- Boundary and assets: exact saved build/release/test identities, private lock
  and facet bodies, actor/client/organization/workspace/host scope, resource
  permissions and future separate publication approval. Wire data cannot supply
  an actor, grant, executable profile, URL or deployment destination.
- Threats: forged or stale proposals; cross-scope or revoked reads; source change
  across awaits; unobserved Model/Asset references; getters/proxies or oversized
  replies; substitution of original methods; incomplete test cleanup; recorded
  hashes or passed tests presented as physical verification or publication consent.
- Controls: closed data-only codecs and existing planning byte/resource bounds;
  original Proxy-safe Node ingress; captured methods/receivers; current policy
  before/after I/O; observed resource authorization including conditional ModelRead;
  exact repeated build/candidate/release/test reads; detached bounded replies.
  Selected passed tests require matching source and confirmed cleanup. Unavailable
  selected readers cannot fall back. Private facet/configuration bodies do not
  enter planning DTOs. Preparation is explicitly unapproved and integrity/readiness
  unchecked, with a fixed original workspace-release destination. Comparisons
  require read rights and cannot publish. Retained callbacks expire with the read.
- Evidence and limits: focused codec, policy, source-change, malformed/active-data,
  resource, optional test-history and original comparison cases, plus original
  lifecycle/candidate/build compatibility. No physical artifact verification,
  public Root/tool activation, release write, runtime, installed-host, Task10 or
  parent qualification is supplied by this private component.

## Standalone release approval integrity

Threats include substituting a build, destination, resources or recorded test, embedding publication in routine consent, borrowing an older executor, and reusing approval after role or session changes. Private default-off release admission reproduces original preparation in the actual transaction, compares the exact normalized descriptor and rechecks current scoped business policy. Deny active configuration/input objects, mixed publication plans, stale metadata, altered effects and disabled stored decisions. Original expiry, decision revision, deny/revoke and canonical proposal text remain intact. Approval shows unchecked artifact integrity and readiness. This component performs no artifact I/O, release write, model/provider call, deployment or runtime action; actual publication and installed-host evidence remain pending.

## Causal immutable release publication

Threats include stale or corrupt build files, lost authority during verification, approving one source then saving another, adopting someone else’s earlier address, and reporting success after a split metadata/receipt commit. Private execution selects the exact original standalone approval and repeatedly checks current scope, expiry, revision and fence. Original preparation is reproduced; the original artifact verifier and immutable command perform publication. Release metadata, exact scoped causal receipt and existing quota share one actual transaction; receipt/count failure or revoked currentness rolls back the release. Replay verifies its original saved record and current disclosure rights without claiming fresh byte verification. Default and generic executors remain closed, even when release intent is stored. Unknown/conflicting publication, malformed or expired evidence, unavailable original ports and uncertain commit/disclosure remain denied or unconfirmed. No new artifact writes, external transfers, model/provider calls, worker, storage boundary, deployment or runtime authority is introduced. The private causal receipt also binds the canonical hash of the complete original release record, including actor, timestamps, lock, artifacts and compatibility. Capture that hash synchronously before later permission waits; preserve array order and ignore JSON object-key order. Hash values must be synchronous SHA256 strings. Record drift denies replay and final disclosure without claiming fresh physical-byte verification. Recheck original authorization and the approval fence after both receipt/count writes, throwing on denial to roll back all metadata. Final disclosure requires an owner-aware channel-grant check after record verification and a sticky synchronous lifetime check before sending. An omitted disclosure guard denies the send; no ambient grant lookup is permitted inside an owned/stable view.

## Public release approval and disclosure

Public release ingress rejects unknown fields, changed targets, injected actors, stale proposal metadata and readiness claims. Read-only-purpose or foreign clients cannot open the preparation owner. Test history remains bound to the original task client and actual metadata owner. Complete trusted configuration alone enables the publisher; absent support and explicit invalid overrides deny. The existing popup/chat preserves exact standalone scope, both modes and real user decisions. Managed test/release previews and decisions require the original stable-read response policy with their complete scopes; withheld permission suppresses the reply. Original artifact verification, atomic causal receipt, full immutable-record binding, post-write authorization and final owner-aware channel checks remain enforced. No artifact writes, provider/model calls, deployment/activation or executable input is added. Controlled local transport evidence does not claim installed or PostgreSQL qualification.

## Private published-system status boundary

Protected facts include workspace/release identity, runtime metadata and private
launch descriptors, diagnostic text, paths and prompts. A caller supplies only a
bounded host/workspace/release target. Actor identity comes from captured current
authority. Original source/resource queries and the original published-lifecycle
reader supply the data; no command or runtime port is accepted.

Passive capture rejects active configuration and Proxy inputs before reflection.
A sticky lifetime and immutable caller context fence every await. Workspace and
runtime-read scope are separate from resource checks; Model read is added only
for an original Model resource. Bounded observations must settle and remain
authorized, including at final disclosure. Reconcile source metadata around the
lifecycle read. Recheck exact System identity and active status through the
same original readonly repository before and after it; the release-input
projection alone omits archival status. Read only passive identity/activity
scalars, without requiring the latest draft or copying private composition.
Select public fields before copying so private or large launch
and diagnostic bodies never enter the small reply budget. Generic/default public
readers still deny the private operation.

Residual integration work is explicit: concrete Roots must use their actual
readonly owner, prepare lazy services outside owned views and retain the current
channel/publication fence. Status is metadata and grants no command consent,
worker/window authority, physical readiness or installed-host qualification.

## Private operational proposal boundary

An untrusted caller can choose only an exact release, one original action,
expected lifecycle revision and bounded idempotency key. Actor, deployment/run
identities and host policy cannot be supplied. Preparation requires existing
workspace, Asset, Artifact and runtime scopes, including runtime:admin; Model
read is derived only from original resources. Captured passive methods and a
sticky current actor/channel fence protect all awaits. Bounded observations must
settle and pass original resource authorization. Foreign source/status, inactive
System, ineligible action, revision drift or changed original host metadata deny.

The canonical intent fingerprint binds original release/resource metadata,
status, existing quota values and the complete bounded host-policy digest.
Replies omit private launch data, diagnostics, policy bodies and secret-reference
identifiers. Exact effects disclose Install activation and retained Uninstall
data. Existing limit values remain unchanged. Default public readers and global
plan parsing still deny the new private operations. No approval ledger, command,
worker, runtime, model/provider call or window port is accepted. Later concrete
integration must reproduce intent inside its original owner and retain final
current publication fencing; these metadata checks grant no execution authority.

Existing operations use the original current deployment policy and quotas; only a not-yet-installed release uses current installation defaults. The opaque operation-policy digest binds the exact scoped deployment identity, revision and saved policy without disclosing private identifiers. Install and Activate can stop and deactivate an earlier deployment; the preparation summary identifies the affected release when that effect is present. Exact related-target authorization still belongs to later original-owner approval/execution integration.

Original revision zero and the original passive host-target/deployment-profile fallback remain valid. Later operational approval/execution must also bind exact affected prior deployments and active run identity inside the original owner; an opaque lifecycle revision alone is not that authority. This private preparation component grants none.

## Exact run and affected-installation metadata

An opaque lifecycle revision is not a run identifier. The private reader binds
the original first active run identity/revision and the exact earlier
installation selected by Install/Activate, including relevant runtime-instance,
policy and active prior-run identities. Replacing a run or an earlier
installation without changing its visible revision changes the context digest.
The private reply exposes only digests and authorized affected-release source
metadata. Original resource checks cover both releases before disclosure.

Readonly port methods are safely captured. Every await rechecks sticky current
authority; metadata collections are bounded before item inspection and selected
fields use own passive descriptors. Proxy/getter, foreign scope/target, missing
required context and malformed/oversized data deny without reflecting private
bodies. Original zero revisions, lazy legacy target fallback, first-selection
order and missing/inactive prior cases stay compatible. A selected different
host denies rather than silently selecting another host or granting remote
control. No mutation, native/model/provider call, window, approval or command
port is accepted. Later original-owner approval/execution must reproduce all
bindings and retain causal recovery and current final publication safeguards.

Before disclosure, recorded installation release identity/digest must match its authorized original release-input source, for both current and affected earlier snapshots. A stable mismatch denies the automated proposal. This is metadata consistency only; physical artifact integrity remains unchecked and original operator recovery paths retain their own policy.

Operational consent threat/control review: stale or substituted run/prior
release/source/policy/quotas must not borrow an earlier approval. The separate
private standalone v23 family derives its permission/effect presentation from
the exact descriptor. Actual transaction-owner reproduction compares all
prepared metadata before recording/fresh user approval; current runtime read/
admin and selected-resource scopes remain mandatory. Inherited/active/incomplete
configuration denies. Canonical JSON preserves intent across JSONB ordering.
Opening a view or decoding a proposal is not a grant. Generic saved-source and
step/receipt fallbacks deny operations. There is no lifecycle command, model/
provider job or window effect in this consent component. Original execution,
causal recovery, public Root/channel wiring and installed qualification remain
pending and cannot be inferred from these focused software tests.

Operation-attempt threat/control review: duplicate or racing requests, forged
lookalike status and interrupted calls must not obtain another effect grant or a
false completion. The private journal uses exact canonical input/owner binding,
the original owning transaction, current policy and preparation, one-use issue,
a host-incarnation/workspace lease and immutable causal-result verification. New writes and
lease release roll back together when authority ends. Retained child metadata
callbacks expire at transaction exit. An issued grant closes when recording
begins or its caller retires. Historical snapshots are marked explicitly; replay
needs current authorization and original evidence. Unknown attempts and failed
verification remain retained without new continuations or cleanup. Existing
receipt count/TTL limits remain. No command, native effect, provider/model/window
port or public operation is enabled; actual original executor custody, physical
effects, public channels and installed/final qualification remain pending.
After a failed issue, only the same live handle can request cancellation. The
transaction must prove the exact attempt is still reserved. A committed issue,
including one whose response was lost, cannot be cancelled or issued again.

Exact audit-point threat/control review: a foreign, overwritten, malformed or
lookalike event must not become causal execution evidence. The private original
adapter requires an actual matching organization partition, exact workspace/
deployment/time/audit key, revision 1, passive finite fields and original identity
checks. Active/proxy inputs, extra bodies and unsafe labels deny without exposing
their content. The result is detached/frozen; no list or mutation path is used.
The caller still supplies current original metadata authority. This point read
alone grants no command, public disclosure or full operation/parent pass.
The exact passive partition is checked both before and after the awaited read.
Changing it to another scope or an accessor cannot return the earlier result.

Original operation execution threat/control review: prevent replayed effects,
foreign installation/run adoption, stale source/resource authority, metadata
retry side effects and forged completion from a lookalike status. Reuse original
commands, saved quotas, artifact verification, revocations and retained-data
semantics. Fence exact original metadata with retry-local state, current host
policy, active System/release and resource checks. Physical IO runs after short
owned transactions. Lost mutating replies remain unknown even if an original
catch would write a failed status; keep both attempt and logical host/workspace
lease. Unknown earlier app starts cannot be adopted or cleared. Definite
pre-issue cancellation requires the same live reserved/CAS proof. Executor-only
immutable completion binds exact original audit events and observed command
outcome. Replay requires current permission and intact original evidence; it is
historical observation, not a fresh operational or window grant. Native/installed
and public integration remain pending; no release authority is introduced.

Current resource permission is a distinct captured original authorizer, not
inferred from approved-reference membership or workspace scopes. Invoke it in the
actual metadata owner before and after policy continuations. Require it for both
new execution and historical result replay; replay does not re-run old lifecycle
preparation or reinterpret the historical completion state.

Approved operation dispatch threat/control review: reject substituted effects,
foreign actor/client/host/workspace, stale/expired/revoked decisions and forged or
changed accepted result evidence. Read the request from the original standalone
ledger, reproduce its original metadata before new issue, and keep current
approval/fences/resource policy across execution. Historical replies require
exact original accepted attempt plus immutable causal proof, not lookalike live
status. Distinct owner-aware channel permission is checked last before send.
Explicit trusted publication modes reuse existing Core/SQLite serialization or
Managed stable point reads; missing support denies. Guard callback entry before
both proof and send so a retried callback cannot publish twice. Unknown send
acknowledgement grants no automatic resend. Retire callback lifetimes and drain
in-flight publication before storage close. Original unknown execution history,
window separation, native policies and pending public/installed/final evidence
remain intact; this introduces no recovery or release authority.

Public lifecycle metadata threat/control review: reject forged/private fields,
substituted release targets, active Node input, stale identity/registration,
withdrawn roles and late replies. Original status/proposal codecs bound outputs;
current workspace, artifact, runtime, asset and conditional Model scopes surround
metadata awaits. Preparation preserves full operational permissions even while
its original readonly status owner requests its exact read scope set. Concrete
Roots use recorded-only Model metadata and original bindings with no headed
feature/runtime/artifact initializer. Missing support denies and is not advertised.
The existing MCP card gains passive selectors only, with unchanged tool/transport
bounds. Reads grant no approval, window, command or physical integrity/readiness.
Public execution and installed/final qualification remain pending.

The actual Managed Express read route now admits and discovers these exact
configured metadata operations. It keeps an independent frozen request proof,
uses the original safe reply decoder before publication and denies private or
substituted replies and late callers. Direct dispatcher tests are insufficient:
qualify the real HTTP route and route official Managed MCP TLS through Express.

Lifecycle result-wire threat/control review: reject substituted step,
decision, fingerprint or workspace, private fields, live-state/readiness/window
claims, unsupported kinds and unknown outcomes. Require an own strict-true
capability; inherited/accessor/truthy flags cannot opt in. Keep the original
request-bound decoder stronger than structural public projection, preserving
exact source/action/context checks. Known failure stays explicit; uncertainty
cannot be recast as completion or a retry grant. Old reply variants reject
`outcome` and `completed`. These contracts prove neither authority nor causal
execution and activate no transport, command or runtime.

Provided capability objects need an explicit `allowSystemOperations: false`
for a legacy-only reply type. Omitted options stay default-off. Structurally
erased or optional flags keep the full union because the runtime object can
still own a true flag. The original closed Context/data reply helpers explicitly
set false; they enable no lifecycle action or additional permission.

The shared existing-plan-step bridge selects only the original stored lifecycle
request. It validates exact host/workspace/fingerprint/approval/step before
execution and takes expiry only from that selected decision. Original permission,
source/context checks, effects, immutable custody and current one-use result
publication remain with the original owner. Known failed outcomes remain failed;
uncertain effects remain unconfirmed. Transient questions and substituted action
bodies/deadlines deny before dispatch. Shutdown drains the original owner.
Public Root/transport activation, native/database journeys and window authority
remain separate; this bridge enables none of them by itself.

With an own strict-true operation opt-in and complete original native primitives,
the Desktop/Managed plan-step owners select the original standalone approved
action. The host supplies original owner-scoped metadata and current business
permissions; native configuration cannot replace those readers or authorization.
The trusted profile/definition placement is independent of permission to build.
Preparation calls no native effect method. Execution reuses original commands,
data retention and uncertainty. Current caller/operation and resource rights are
rechecked, with a distinct owner-aware channel check last before delivery.
The host dispatch fence drains active commands and result publication before
storage shutdown, including late idle replies and concurrent callback attempts.
No idle response owner is retained globally. Missing/active/inherited/partial
configuration denies execution. Actual production Root/transport activation,
installed-host journeys, windows and final qualification remain separate.

Original operational plans and historical result projections are now connected
through configured pinned Desktop HTTPS, authenticated Managed HTTP and MCP.
Only strict-true trusted operation configuration admits the plan/reply family.
The existing original step owner still selects the saved standalone decision,
reauthorizes exact actor/client/workspace/resources and invokes the original
six commands. Browser popup/chat routes expose the original operational preview
only with the existing current publisher. SDK schema and canonical parsing both
reject unknown fields/actions; preview must exactly match fresh preparation.
Neither preview nor schema acceptance authorizes execution. Results retain the
original final owner-aware current-channel proof and one-use publication.
Controlled SQLite/TLS/SDK evidence preserves missing-consent, disabled capability,
stale/forged preview, malformed private reply and revoked/lost-current denials.
Production Root/native activation, installed Desktop/PostgreSQL journeys, saved
window reveal and final qualification remain distinct pending agent work.

## Production System lifecycle composition

Desktop and Managed Roots connect separately approved original lifecycle steps
to their existing deployment runtime, artifact reader, database lifecycle,
revocation repository, release-binding resolver and default host policy. The
headed deployment owner and headless owner share these original components;
headless execution does not borrow the headed wrapper that may open a window.
Original popup/chat readers supply exact action preparation, and the server app
passes the operation capability through its existing route handlers.
Managed composition uses a passive readiness peek: no lookup/effect occurs at
capture, an unavailable owner denies, and retirement permanently closes access.
No initializer runs during action preparation. Unknown ownership or results do
not create retry authority; original data retention, audit, source/resource and
current-channel checks remain intact. Production Root tests use canonically
installed Foundation definitions, original builders and real file artifacts and
SQLite runtime databases. Raw reserved-definition conflicts remain denied.
Managed Core/SQLite publication is controlled test evidence, not PostgreSQL/RLS
qualification. Saved-window display, installed Desktop/PostgreSQL journeys and
final roadmap qualification retain their separate owning tasks.

## Private original saved System window contents

Private transport delta (`security-relevant`): saved configuration crosses only
the original authenticated app boundary. The new System IPC/browser operation
accepts the same exact lease/sequence/command envelope as Asset reads; only an
original delivered System/component/validation command selects the source.
Main retains sender/frame ownership and shared eight-call admission. Browser
reads retain current credential/document proof, exact origin/framing, the
original shared sixteen policy slots and HTTP thirty-two-call/five-second caps.
The exact new POST keeps original non-public WorkspaceRead/AssetRead policy;
all method/case/path variants remain denied. Original resource ownership and
applicable ModelRead remain separate from window consent. Current actor,
workspace, lease, delivery and policy changes withhold delayed replies. Full
private JSON is bounded to 8 MiB, serialized once and fenced again before
publication; it never enters broker context or errors. Both production native System hooks now use this original delivered proof.
Reusable owners stay strict-true/default-off; no summary fallback can claim readiness. Focused
tests cover exact selectors, wrong document/actor/queue, shared limits, malformed
input, byte boundary/overflow, late policy/retirement and original Asset behavior.
No test receipt here qualifies a visible host journey or the parent roadmap.

Native display delta (`security-relevant`): protect saved source/evidence and
unsaved manual drafts across the private reply-to-DOM boundary. The renderer
checks data descriptors and the existing 8 MiB body bound before cloning and
correlates exact selection, workspace and current-versus-historical semantics.
Malformed or mismatched data cannot establish readiness. Escaped text and the
original bounded preview execute no saved code; optional raw details render a
bounded sample only after expansion. The generic original staging still owns
current document/lease, dirty navigation, connected DOM, hidden/inert preparation,
visibility proof and retirement. A single suspension frame prevents a nested
manual provider from reactivating hidden dialogs or focus traps. Host readers
remain the policy authority; these UI components neither authenticate transport
nor grant read/edit/run/publication rights. Focused tests cover correlation,
wrong source, malformed/oversized/accessor data, retained fields and portals,
failed mounts, dirty/revoke/hidden/detached denials and OS focus ownership.
Private transport activation, actual installed hosts and parent qualification
remain separate; no feature/roadmap pass follows from component evidence alone.

- Protected data: exact saved System configuration, selected component and recorded
  validation. Complete bodies are private app data, never connector context.
- Authority: original interactive actor/workspace, separately revocable window
  lease, original Asset-read policy and independent selected Model/resource rights.
- Controls: passive detached input/data; captured original method/receiver and
  dependency identity; current monotonic lease/actor/policy checks around awaits;
  correlated active saved records/revisions/components; repeated original snapshot
  comparison; immutable output within the existing 8 MiB private-view envelope.
- Denials: missing/foreign/archived/stale source, changed readers or actor, resource
  withdrawal, accessors/Proxies, non-immediate lease predicates and oversized bodies.
  Synthetic tests preserve original label-bearing references without broadening
  identifier-only wire codecs. No error body or source content is logged.
- Limits: this application reader has no writes, discovery, artifact bytes,
  compiler, provider or runtime capability. Exact delivered-command binding,
  private transport, native rendering and saved build/test/release views remain
  separate Task12 work; installed-host and final qualification remain pending.

## Delivered-command binding for private System contents

The existing private request shape contains only lease, sequence and command ID.
Only the original queue's current delivered entry supplies the System selector.
Metadata peeks, queued/foreign/terminal commands and additional selector fields
deny before point reads. The adapter captures original queue/read methods and
keeps actor, document, lease, command expiry and current policy stable around
awaits. Complete replies must match workspace, System, revision and component;
passive detached bodies remain private, immutable and bounded. No context or
acknowledgement is written. Original organization-partitioned System repositories
perform point reads through readonly adapters; foreign partitions and changed
placement deny instead of falling back. Core/SQLite cases preserve saved data.
No public transport, new action, native mount, model/provider/runtime or writer
is enabled. Those later Task12/installed-host/final requirements remain pending.

## Private saved System evidence readers

- Protected data: exact saved System source, build/release metadata and fixed-
  profile test reports. All complete bodies stay private to the app.
- Selectors: finite exact source, build revision/release digest or task/artifact
  metadata. They neither advertise a window action nor accept paths, bodies,
  executable profiles, caller limits or permission grants.
- Authority: current captured interactive actor/window lease and original
  workspace/Asset/resource reads. Report bytes additionally require current
  artifact-read rights before and after I/O and at final disclosure. No registered
  agent or accepted-task control credential is impersonated or manufactured.
- Bounds: the original verified artifact adapter optionally forwards existing
  `maximumBytes` to storage and denies oversize descriptors before retrieval.
  Reports retain their existing64KiB ceiling, original hash/size checks and an
  independent detached-byte check. Legacy two-argument consumers are unchanged.
- Integrity: exact saved source/build/release snapshots and original method
  identity remain stable across awaits. Saved report schema/task/profile/manifest
  and case/count/cleanup semantics must match. The full-source report decoder
  retains its complete source validation around the shared report-body codec.
- Historical source: trusted evidence composition alone enables exact old
  revisions. Ordinary views default to current-only, raw opt-in fields deny, and
  constructor-option replacement across awaits cannot acquire historical reads.
  Archived/foreign source and withdrawn resource rights remain denied.
- Limits: metadata display does not verify all build/release artifact bytes.
  Selected report verification grants no parent pass, compiler/writer/provider/
  Model/runtime authority, new UI action, native readiness or installed-host pass.

The artifact projection retains a private synchronous raw-owner fence checked by final application currentness. Core/SQLite regressions replace the raw method after successful I/O and after a later artifact permission callback; both must withhold the body without invoking the replacement. A stable readonly wrapper alone is not ownership proof.

## Integrated saved-System window disclosure

Security-relevant: malicious or stale commands could substitute source, evidence,
actor or rights, or claim readiness using a summary. Only the original delivered
position selects a body. Current source/evidence owners retain exact revision,
workspace, build/publication/report correlation and original verified storage
bounds. Model bindings require independent ModelRead; test report bytes require
ArtifactRead. Original captured method, actor, document, lease, queue and every
observed read right remain current through final private publication. Missing
resource composition denies disclosure. Private source and reports never enter
broker context or errors. No new approval, execution, publication or provider
authority is granted. Original shared quotas and response limits remain intact.

Both native hooks require complete connected current views before acknowledgment.
Revocation discards held replies and restores manual drafts/dialogs; stable native
editor identity prevents accidental retirement on reveal. Focused controlled
Core/SQLite Roots, denial cases and native UI tests qualify this feature only.
Installed-host official-MCP, Electron, PostgreSQL/RLS and final qualification
remain their owning tasks. Synthetic saved reports test verification/display,
not whether runtime cases executed.

## System design preview consistency

A supported design operation must not bypass original preparation in the plan
preview. The adapter reconstructs the original request and checks its exact
prepared digest, scopes and effect summary. Tampered or stale descriptions deny.
Preview remains read-only; original approval, current authority and execution
checks are unchanged. Official-SDK regressions check no saved revision is created
and reject stale sources, changed summaries/digests and withdrawn access.

Main, preload and browser consent readers accept the existing operation preview
without adding decision or execution authority. Integrated popup/chat tests use
an original Root-prepared operation and reject malformed previews and retired
windows. Merely reading that preview must not provision a deployment database.

The local no-weight test worker follows the existing private stdout ownership
proof after binding its listener. HTTP health never substitutes for this proof.
Malformed nonces/endpoints deny, and native workflow cleanup checks original app
and worker exit before removing its own fresh profile. Earlier failed evidence
and unconfirmed storage remain untouched. A controlled Model binding qualifies
software orchestration only, not inference, accuracy or physical-model readiness.

The separate pretrained-System case borrows only the already approved fixed Qwen
input. Original streaming pins, source identity and the exact current run's hashed,
physical profile precede
input-only registry writes. It seeds no task, generated result, permission or
approval. The actual packaged Python worker and exact original Model binding must
supply generation; no provider/runtime reply is substituted. Native popup decisions
remain separate for publication and each lifecycle action. Saved private messages
are compared in memory, never scored or copied into evidence. Borrowed model bytes
are reverified and never removed. Original app/worker exit must precede new-profile
cleanup. The reused worker wrapper admits the Model-profile cache only with an
additional exact System opt-in and every original offline/path guard. These are
developer fixture boundaries, not a hostile same-account filesystem fence. Source
preparation cannot qualify physical execution, Context, Managed or parent duties.
The real-worker environment replaces the metadata-only fixture's shorter timeout
with the original 60-second cold-start budget; it does not relax runtime admission.

Keep the original headed/headless lifecycle split during qualification. MCP
Start/Stop proves backend actions and cannot manufacture a native window or its
closure. The ordinary exact-release Publish controls separately open/stop that
window for an unscored turn and history verification under existing app authority.
DOM result observation avoids repeated private message reads. Failed audit files
remain preserved; no retention rule or cleanup size/identity guard is relaxed.
Input metadata alone does not install an offline Model. Stage only the original
eight approved files into an exclusively created HF snapshot repository, with
the fixed commit reference and streaming hash/size checks before and after use.
Bound these known input copies to one GiB and retain disk headroom; no symlinks,
hardlinks, downloads or production path-selector changes follow. Cleanup binds
the original app identity and requires its actual successful native main/worker
shutdown report before rechecking every copied file and removing only that tree.
Changed identities, bytes, unknown content or uncertain shutdown retain storage.
The old metadata/profile guard still runs unchanged after input retirement. Unit
injection seams prove file operations only, never a supplier/model/native pass.
The real System case uses one additional fixed short `desktop/p` profile to keep
ordinary Python file reads within Windows path limits. It retains exclusive
allocation, exact run identity, the original native observer and unchanged cleanup
body and limits. The legacy entry/path stays intact. Worker admission requires
the same explicit System opt-in and offline/path checks for the new fixed shape.
No path alias, arbitrary directory input, machine setting or weaker loader follows.
Known snapshots that still exceed the fixed ordinary-path limits fail before
staging. Reversible guards and focused denial tests preserve unrelated source.
Failure observation reads only the existing app status. Its bounded passive-data
reader retains allowlisted worker class/code/stage facts, health and safe numeric
memory observations. Accessors/Proxies, excess logs and unknown fields cannot
execute or enter diagnostic artifacts. No raw log or private prompt/response/path
is copied, and diagnostic text grants no execution or completion authority.
The original supervisor replaces worker JSON with a redacted colon summary.
Accept only that exact anchored grammar and matching stream, then apply the same
finite class/code/stage mappings. Its omitted task type stays unknown. A raw
conversation event can retain its verified fixed task type. Keep at most eight
unique observations; malformed suffixes, channel mismatches and private values
cannot add fields. Fixed UI error categories and a saved-message count distinguish
submission from response recording without persisting conversation content.

The Managed System workflow fixture reuses the original shared journey and
server approval/MCP boundaries. Its explicit test-only Root supplies the original
PostgreSQL runtime adapter through the existing nonproduction seam. A fixed
loopback container provisioning identity must match the fresh host id, platform
role/database and runtime root. Other modes, malformed inputs and production deny
with fixed diagnostics. The server Root captures and removes the fixture provisioning keys before
original host/preparer composition can inherit them into a worker. Credentials
stay in the private adapter closure, never worker/browser/MCP payloads or evidence. The application role retains forced RLS
and cannot create roles/databases; original per-System roles/databases remain
separate. Original Form records remain release-bound in the platform document
store; this test does not claim they use the lifecycle runtime database.
Shutdown closes original handles before the isolated container stops.
Unknown shutdown or failed assertions retain failed evidence. No inference,
accuracy, external publication or parent qualification follows from the controlled
no-weight Model path. Focused routing conserves original shared-host bytes through
reversible additions; unrelated changes restore conservative framework checks.

The System case qualifies window and membership revocation/restoration, then
reads the same saved revision through its restored client and an independent
authorized client without changing the host incarnation. Registered-client
withdrawal remains in the separate original Managed Asset journey. That case
starts no Model worker and can use its original bounded server-restart proof.
The System case never relaxes that restart guard, removes worker markers or
claims a registered-client-withdrawal result.

Managed `systems.prepare-design-change` uses the same fixed 13-second MCP
transport allowance as Managed semantic apply, around the original 12-second API
policy. This corrects full-definition preparation being cut off by the connector
while the original server was still performing current-authority checks. A real
TLS/official SDK regression delays only that preparation by 5.5 seconds and retains
its original preview, separate approval, Save, replay and withdrawal checks.
Desktop and unrelated reads remain at five seconds. Body/response bounds, four
active requests, TLS, cancellation and late-publication fences remain unchanged.
The Managed qualification caller alone chooses a fixed 14-second test envelope for
this read. Ordinary metadata fixture calls retain eight seconds. The exact approved
step uses its existing shared client timeout; unknown caller envelopes deny before
SDK dispatch. The original Asset browser test selects the current shared saved-view
wrapper and retains its exact readonly values, consent, context and replay checks.
Source regressions cannot substitute for the actual Managed feature journeys.

The qualification helper derives `HEADLESS_PLAN_STEP_CLIENT_TIMEOUT_MS` only for
`aisb_run_approved_build_step`. This is the existing 90-second client contract
around the unchanged 75-second response policy, not a new application limit.
Callers still select only fixed eight/14-second metadata envelopes. No retry or
additional grant follows. Failed System evidence retains only the existing bounded
SDK code and denial booleans; raw errors, messages and credentials stay private.
The Asset journey's System validation case uses the original shared saved view,
correlates exact System/revision and component/connection counts, and compares the
ordered saved validation rows with the original revision (first100 or exact empty
message). It preserves readonly controls, original view context and replay checks.

Managed test diagnostics preserve the original preparation codec and 8 KiB helper
assertion. Fixed stages plus bounded operation/byte/codec observations distinguish
read, decode and size failures without retaining payloads. Passive browser
observations retain at most 24 finite route/status/pull-kind entries, inspect only
known pull envelopes no larger than 64 KiB and allow at most four pending reads.
Private Asset/System contents bodies, identifiers and raw errors stay excluded.
Diagnostics cannot alter requests, authorize work or supply a passing receipt.
Each saved view renews its original lease through the original owner; no regrant,
TTL extension or sender-timeout change follows. Controlled Model publication and
lifecycle reuse exact already-built source checks and the same separately
approved original operations. No weights, inference or quality result follows;
Form retention remains separately release-bound. Native execution remains pending.

A Managed browser must not overlap a new pull with private contents preparation
for its accepted lease/sequence. Preserve the original server exclusion: the
renderer pauses command pulls until the queue produces its original receipt and
the exact acknowledgment succeeds. Independent lease observation, deadline,
abort, stale/dirty checks and revocation remain enforced. A held private read
cannot force repeated same-position pulls, and late results after revoke cannot
reveal content or acknowledge success. Existing lost-ack retry still sends only
the same receipt. No timer, capacity, authority or server guard changes. Test
diagnostics add only four already-canonical read-denial codes; unknown codes,
extra fields and raw private text remain excluded. Native proof remains separate.

Managed qualification initializes its trusted built-in library only through the
original authenticated normal feature owner for the exact fresh workspace. The
existing releases route enforces app authorization and original trusted package
initialization. Assert genuine published, unrevoked system-trusted built-ins;
never seed package records or override readiness. MCP preparation remains pure
and the cold source-not-ready evidence stays intact. This setup grants no new
endpoint, global initializer, executable supplier, transfer or parent pass.
Known source-only check narrowing retains complete support and original shared
source guards; changed catalog policy still requires the related controller.
Unknown broader edits and explicit generic checks preserve conservative fallback.

The optional trusted Managed qualification callback receives a frozen copy of
the exact saved System identity. It compares original pure metadata/readiness
with the authenticated normal preparation API, never using broader user rights
as execution fallback. Forbidden or changed-host authority stops immediately.
Only fixed lane/ok/code/ready and five finite check IDs/statuses enter its bounded
16-row diagnostic history. Validate source association, check uniqueness and
ready/status consistency; reject active or unknown fields and retain no private
labels, messages, identifiers or errors. All prerequisites must pass before a
build is requested. No original app, permission, timeout or readiness rule changes.

The Managed build-preparation connector now reuses its existing fixed 13-second
semantic/design transport envelope around the original API's unchanged 12-second
deadline. Restrict it to exact Managed `systems.prepare-build`; the fixture's
14-second choice likewise requires `aisb_read_system` with its own `buildRequest`.
Keep Desktop/ordinary reads at five seconds, four active requests, existing byte
limits, verified TLS, abort settlement and currentness/publication fences. A real
TLS/official SDK reply delayed 5.5 seconds reproduces the earlier cutoff without
changing business policy. Source checks cannot qualify native execution or turn
readiness/permission failures into success.

Managed System step timing is an internal qualification diagnostic. It records
the most recent64 integer elapsed milliseconds, each between zero and900000, using a
monotonic local clock. The observer does not inspect or serialize request, reply
or exception content; original result/error identity is preserved when the clock
is valid. A full timing tail discards its oldest entry without preventing further
dispatch or replacing the original response/error. Invalid clock observations
fail the test and grant no completion evidence. This can distinguish a short response from
one near the existing75/80/90-second response envelopes, but cannot establish why
an operation is unconfirmed. It cannot retry uncertain mutations, adopt retained
state, raise a deadline, weaken custody or qualify a native task by itself.

The isolated, explicitly selected Managed System fixture uses a fresh fixed
1200-second access credential for its already bounded900-second journey.
Ordinary fixture credentials remain600 seconds. The original local issuer,
client/purpose/subject/audience, signature, scopes and expiry retirement remain
authoritative. A newly minted test credential is not refresh or extension of an
existing one; no production lifetime or operation timeout changes. Only numeric
plan-credential issuance/expiry/lifetime enter local evidence. Actual signed-claim
and original registration tests reject exact expiry and clock rollback, and
malformed opt-in/clock inputs deny before signing. The source selector admits
only the exact reviewed fixture delta in addition to its unchanged original
guards; other edits and missing support retain conservative checks. Native System
completion and remaining parent qualification still require separate evidence.


## Bounded Form and Model qualification cohorts

Disposition: `security-relevant` test assurance. The complete original Form case
and the real-input Model case are separate sequential native journeys. Their
approved union retains every feature, authority, saved-source, replay, denial,
revocation and owned-cleanup obligation. The eight-case execution task and six
saved browser views remain Form-specific. Model checks cover exact installed
input/binding, built resources, publication and supported backend lifecycle;
they assert neither inference nor a Model functional-test task.

The original combined helper still composes the same original owners in order.
Form intent is validated before any tool call. No production policy, currentness,
isolation, publication, credential, worker, response, runtime or cleanup limit
changes. The existing 900/720-second case limits remain. Partitioning and source
checks supply no native or parent pass; earlier failed evidence remains intact.


## Private Managed HTTP diagnostic identity

Disposition: `security-relevant` diagnostic integrity. A module-private WeakMap
labels only the three original locally constructed fixed request errors: timeout,
response-text bound and invalid JSON. Classification reads no throwable property
or prototype and serializes no throwable, message, stack, URL, header, credential
or payload. Forged objects, wrappers and proxies cannot borrow a producer label.
The returned Error keeps its original identity, prototype and exact fixed message.
Unknown transport failures remain unknown. Labels grant neither authority nor
retry permission. All original request, response, runtime, dispatch and cleanup
limits remain. The unclassified r50 startup failure stays preserved; its timing
suggests a timeout but is not proof. Native qualification remains pending.


## Saved-view context failure integrity

Disposition: `security-relevant`. Exact original reply decoding and canonical
round-trip checks precede comparison. No permission denial, host change or malformed
reply can become a polling mismatch. Only explicit passive unavailability and valid
not-yet-exact context remain observable. Full selection, source, ready state and
clean draft expectations stay exact. A 32-row detached tail exposes only finite
status/view/action/evidence-kind labels and booleans; no identifiers, context
content, provider payload or raw throwable is retained. Overflow never prevents
the original read. Fixed substages and the existing exhaustion code identify the
failure boundary. The original 750ms context freshness,300ms polling, authority,
currentness and request/runtime/cleanup limits remain. The r52 cause is still
unproven; source regressions and projections supply no native or parent pass.


## Exact saved-read permission alias equivalence

Disposition: `security-relevant` authorization equivalence. The Managed host owns
a private lexical permission closure. Only its exact captured own-method alias
may share one evaluation at a read boundary. Distinct and inherited predicates
retain both ordered evaluations with the original receiver. The helper stores no
permission decision. It checks lease/source currentness and method identity before
and after asynchronous checks; exceptions, active values and late replacement
deny. Every later boundary reauthorizes. Full original saved-evidence reads,
resource rights, version comparisons and late publication checks remain intact.
The 750ms freshness policy and all native/request/cleanup limits stay unchanged.
Focused original Root/context and denial regressions support equivalence only.
The preserved native build-view unavailability still needs fresh qualification;
this source change grants no task, increment or parent pass.


## Private original saved-read cost observations

Disposition: `security-relevant` diagnostic integrity. The existing fixed System
fixture installs stable prototype wrappers before Root composition, only after
its original configuration guard accepts. They remain stable through shutdown
and end with the owned child process. Original functions receive the same receiver
and arguments; settled values and thrown objects keep their identity. Async-local
spans isolate concurrent and nested calls. No argument, private result field,
throwable content, identifier or credential is inspected or serialized. Only
closed family/outcome labels, finite bounded counts/durations and truncation flags
use existing owned IPC. Sender128 and retained-tail64 bounds never limit original
reads. The parent rejects active or malformed facts and detaches admitted rows.
Clock/report failures cannot affect original execution. No endpoint, inspector,
socket, new authority, production behavior or default fixture change is introduced.
All freshness, permission, source and owned-cleanup controls remain. Source checks
prove observer behavior only; real native timing and task qualification stay pending.


## Managed saved-read operation-preserving policy composition

Disposition: `security-relevant` authorization equivalence. Original Asset access
and caller observation have distinct operation identities. Both remain mandatory.
Only the private Managed Root supplies an adapter that first calls the captured
original Asset access with its unchanged contents/evidence operation and AssetRead
scope, then invokes the captured dynamic caller policy. Exact workspace, principal,
organization, lease and original method fences hold before, between and after
awaits. Source owners retain their unchanged allowed boundaries before and after
every protected read. Their stillAllowed callback is the synchronous currentness
fence; the access port now owns both original asynchronous policy decisions.
The redundant leading caller check is removed; the original final ordering and
operation-specific denial/audit behavior remain. No request can select this wiring.
No positive decision or source data is cached. Generic owners, source/version
comparisons, Model/resource/artifact rights and750ms freshness are unchanged.
Focused Root evidence denial proves observation cannot substitute for an independent
evidence-operation decision. Currentness loss, method replacement and late caller
denial remain fail-closed. Measured r61 reads succeeded but were too costly for
reliable context; source checks alone do not establish timing or native completion.


## Bounded original System record/revision reads

Disposition: `security-relevant` read concurrency. Both point selectors are already
captured and validated; the original owner already fetched both rows before
validating either. Each first/final snapshot now admits at most two independent
original reads together. Every branch retains its own current caller policy and
Asset operation before/after the original method, with a synchronous currentness
check immediately before dispatch. Source method/actor/lease withdrawal still
latches denial. Promise.allSettled waits for both original branches before any
failure or publication; a previously admitted sibling can settle but no later
snapshot starts after denial. No permission or source result is cached.
Complete row validation and first/final equality, historical/current restrictions,
Model/resource authorization, private body limits and existing database pool/owner
serialization remain. No writer, runtime, new port, source substitution or freshness
change is introduced. Tests distinguish complete settlement from early rejection
and prove no body publication after withdrawal. Native timing remains separately
required; the failed test-results context and earlier failures stay preserved.


## Managed pretrained System input fixture

Disposition: `security-relevant` local test-input ownership and evidence integrity.
Only the existing approved Qwen0.5 input inspector and immutable eight-file pins
enter the real native helper. Synthetic hashes are restricted to its unit seam.
The supplied root and current directory must both match the module-owned checkout
before inspection, so verified and copied input cannot come from different trees.
The exact physical managed profile, source ancestry and initially empty fresh
cache must be unredirected. Total input is at most 1 GiB; streaming blocks are 1 MiB
and a 128 MiB disk reserve is required. Exclusive copies and repeated file identity,
link count, byte/hash, directory identity and exact-child checks prevent adopting
old or unknown data. No model, provider, task result or permission is created by
this leaf. Desktop admission remains unchanged.
Retirement is one-use and requires the original bound host PID, graceful exit,
zero cleanup errors and no live workers. Actual zero-worker observations are
permitted for a no-inference workflow, not presented as inference or worker-exit
proof. Recheck source and the complete new directory before removing only those
copies. Preserve borrowed input, sibling files, worker markers and old profiles.
Any changed or unknown state fails closed and retains files. This is cooperative
owned-fixture cleanup; it does not claim a hostile same-account filesystem fence
or implement the separate protected Windows storage service. Source tests alone
qualify no native or parent outcome.

The private Managed host composes this input only through the exact pretrained
System opt-in, with the original System workflow and no Context/provided-data
mode. Its one-use seed requires an active organization-owned workspace and uses
the original scoped Model registry. It seeds only verified installed input, not
approvals, tasks, builds, releases or results. Before and after registration it
rechecks the original input; the installed-file reader keeps the original roots
bound to the same fresh cache. The source/build/release/backend workflow uses
the existing application owners and approvals, with workspace and organization
denials. Real files are not evidence of inference: the separate Managed
inference limitation remains. The original Form case is preserved.
Retirement binds to the original server PID and cannot follow a fixture restart.
It runs only after original host/worker shutdown, database-pool closure and source
integrity checks. Failed staging or unconfirmed shutdown retains the files and
fails cleanup. No new product storage service, provider or permission is added.

## Awaited Managed window/backend continuity qualification

Disposition: `security-relevant` test ownership and evidence integrity. The fixed
coordinator reuses the original isolated database operator, verified TLS/OIDC/RLS,
official MCP, browser lease and original authoring transaction. A UI lease grants
no backend authority, and revoking presentation must not cancel independently
admitted work. This harness introduces no product API, permission or storage port.
Only the acquired operator reference can select cleanup. Build/acquisition failure
cannot adopt an old database. The original journey and exact database stop must
settle before a pass; cleanup failure remains failed. Case flags are restored even
after exceptions, while unrelated configuration remains unchanged.

The actual entry uses its module-owned checkout and fixed local build command,
exclusive physical diagnostic paths and bounded JSON. It permits no arbitrary
command, query, destination or credential input. The driver uses supported SDK
arguments for its existing 14-second edit and 5-second read bounds. It remains
fail closed for unavailable context. Known profile names, source hashes and
bounded fixed phases replace raw throwable diagnostics. Original failed evidence
and unknown cleanup remain intact. Component tests are not actual revocation,
durable-commit, worker-exit or parent qualification; the native case must pass
separately. A race or unavailable proof must be diagnosed, never converted to a
delay/authority bypass or a false pass.

Continuity build setup reuses the existing runners' checked installed npm
locations. Relative, wrong-name, nonregular and redirected candidates are refused;
the current Node and fixed build arguments, hidden process and timeout remain.
Filesystem-unit candidates are not executed. Diagnostics distinguish an acquired
database from a pre-acquisition failure. Focused routing no longer requires an
unrelated routing-test file edit for a small known patch. Exact production pins,
complete source support and original test programs still gate that cohort, and
explicit broad requests, unknown changes and missing/nonregular inputs keep the
conservative checks. No dependency resolution or production build policy changes.

System consent observations use the original native saved surface rather than the
retired metadata panel. Hidden staging is excluded from successful visibility;
the current saved record name and exact System/revision must match. The existing
strict context observer retains exact intent/readiness/dirty-state checks and
propagates denials and malformed replies. Held-delivery stale-render detection
watches additions and hidden-state changes, including staging. The regression
renders the original components but grants no connected readiness, real-host
continuity or parent qualification. Product presentation, authority and timing
remain unchanged, and earlier failed profiles stay preserved.

## Managed Context qualifier SDK compatibility

Disposition: `security-relevant` test bounds and evidence integrity. The original
Context entry reuses the original shared SDK caller: supported second options,
eight-second reads and the existing 90-second approved-step client contract
around the unchanged 75-second response. It retains strict single-text, 64 KiB
UTF-8 and closed-denial validation. Only finite SDK codes enter failed evidence;
never messages, payloads or credentials.
Only constructor-normalized, frozen WeakMap facts are projected; caught fields,
getters, proxies, overwritten values and forged prototypes supply no new facts.
The UTF-8 boundary regression uses valid JSON below the character limit and
above the byte limit, so malformed JSON cannot mask a missing size guard.
An execution dispatch-intent marker cannot prove
physical worker startup or cleanup. System lifecycle reads preserve canonical
denials before applying unchanged successful-operation and DTO checks.
Current authority and all original runtime,
memory, worker and outer 600-second limits remain unchanged. No extra child
environment flags or new provider/storage policy follow from this repair.

The existing fixture suite compiles only the fixed entry with the established
strict Managed compiler settings and no emit or plugins. It does not import the
entry at runtime or execute its sources. Report at most bounded numeric type
codes and confined repository locations, never diagnostic messages, source text,
private payloads or arbitrary paths. This language check cannot qualify a real
Context workflow. The actual original host case and exact fresh database stop
must pass separately; preserve failures, prior task history and any declared
retained data. Reuse older positive evidence only after checking its actual
unchanged dependencies. A passed subset never converts a failed aggregate to a
pass or grants parent completion.

## Shared catalog and direct in-process caller

The catalog import has no credential/environment/stdio/connection effects. Both
adapters use the same finite schemas, operation parsers and mappings. Model-supplied
names, arguments and output are untrusted; mode flags, public guide text, forwarder
and authority checks come only from trusted application/host composition. A guide
selection is neither an action grant nor approval to send data to a provider.

The direct adapter accepts bounded JSON rather than executable objects, validates
before dispatch and checks captured authority/cancellation after asynchronous
validation and forward completion. Private per-invocation state prevents one
concurrent callback from changing another's dispatch status. Exceptions, unavailable
transport replies, late cancellation/currentness loss and invalid/oversized replies
after dispatch remain unconfirmed; no retry or background ownership release follows.
The factory does not start an additional privileged path. Future host composition
must supply the original validating authority boundary, including operation-specific
request limits, reply correlation, current actor/workspace and approved plan owners.
Existing source-bound approval, local provider fences and cleanup responsibilities
remain. Focused controlled fixtures prove the component, not actual provider, host,
automation-slot, task-settlement or full-roadmap qualification.

## Private exclusive automation owner and invocation

Untrusted model content cannot create the application's owner context, lease,
invocation or original settlement witness. Host composition supplies original
authenticated identity and readiness; application policy still checks each
business action. The private service captures identity and callbacks, denies
parallel/duplicate/reentrant admission before effects, and does not disclose owner
identifiers or private exceptions. Final slot checks follow every pre-dispatch
callback, without an await between comparison and reservation.

Tool/start replies, aborts, shutdown hooks, clocks and passive task rows do not
prove original model/worker cleanup. The component awaits a separately captured
trusted original completion callback. False/failed proof, post-dispatch identity
or authority loss and cancellation retain unconfirmed ownership. A stale handle
cannot retire another lease; only an already quiescent idle lease can retire
independently of later revocation. There is no public reset, automatic retry or
unknown-owner adoption. Current component tests do not qualify actual host,
provider, headed/background model or restart enforcement. The service is not
production-selected; those original owners and durable custody must qualify
before host readiness grants admission. No new storage or runtime policy is enabled.

## Durable admission intent and interrupted ownership

One fixed unassigned platform record tracks private host-wide control metadata.
It grants no tenant business permission and cannot query tenant repositories.
Original root-owned transactions and exact revisions fence reservations and call
issuance before effects. Closed state is limited to 8 KiB; exact row identity,
version, phase and actor/client/workspace/host/automation identifiers are validated.
Currentness/methods are captured before waits and checked after IO and before
commit. Corrupt/foreign/unavailable records remain unchanged and refuse admission.

Opaque reservation/call objects exist only after acknowledged commits. A lost
acknowledgement grants no fresh capability or retry. New adapters and passive
phase/revision observations cannot adopt saved work. Only the exact acknowledged
original call and its captured original completion observer can resolve its own
uncertainty; false/failed proof keeps it occupied. Observation is outside retriable
transactions and starts/cancels/closes nothing. Known reserved retirement cannot
remove an issued/uncertain call or a later owner. No row is deleted as recovery.
An empty/idle record is not native/resource/model readiness. Original task owners,
application admission and host authorization must qualify before production use.
Current native SQLite/component tests give no actual model, host, provider or
automatic unknown-history recovery qualification; earlier history remains intact.

Owner/root fences also run in each public method's own resumed continuation after
the metadata helper promise. Nested-microtask regressions require committed rows
to remain intact while stale reserve/issue/confirm/retire results withhold positive
capabilities and acknowledgements. Idle retirement keeps its separate root-only
fence; later business revocation never grants an effect or changes another owner.

## Composed durable application admission

The coordinator captures original owner and state methods, reserves the original
local slot before asynchronous persistence and saves issued intent before effects.
A private phase fence prevents concurrent/reentrant issue, call and retirement.
Original local admission repeats readiness, actor and cancellation checks at the
invocation boundary. Public capability/value continuations also guard after waits.

Only cached original physical completion can confirm a dispatched call. A known
no-dispatch confirmation requires that the exact local invocation wrapper was
never entered; it starts no observer or cleanup and cannot clear a possible effect.
Failed/unknown acknowledgements and incomplete work retain custody with no retry,
reset or history adoption. Committed idle retirement may permit a new instance
before delayed acknowledgement because the original invocation was already idle.
Old capability retirement cannot touch that later reservation.

This unselected component does not qualify production entry points, real headed
or background model witnesses, complete restart recovery or provider operations.
Focused composition/native SQLite tests use synthetic facts and remove only fresh
owned databases after original handles close. Actual runtime gaps remain pending.
The coordinator also rechecks readiness after awaited idle retirement before
publishing success. A late host/readiness change cannot receive a positive
acknowledgement; committed idle state remains intact and business revocation
does not become authority to execute a new effect.

## Private frontier provider boundary

The approved OpenAI component sends only to the fixed official HTTPS Responses
endpoint using the captured credential resolver and standard certificate checks.
Header-only keys, no redirects/cookies/cache, remote storage/background disabled,
function-only tools and serial requests limit exposure. The host must separately
authorize data disclosure, spending, current actor/workspace, shared automation
admission and every original app action. Saved keys or public tool schemas grant
none of these permissions. This component is not production-selected.

Bounded passive tool arrays reject proxies, accessors, extra properties and custom
iteration before any I/O. Model output remains untrusted. Complete stream/item/
call correlation and argument JSON must validate before a single suggestion can
reach the original schema/authorization broker. Hosted, parallel, unknown and
incomplete actions are denied. Provider reasoning continuity stays private and
bounded; only guarded explicit output text reaches the caller. Keys are refused
in request history, returned actions and split text. Errors/refusals expose fixed
codes rather than provider bodies, private reasoning, secrets or stack traces.

Timeout, abort or a late caller cannot replace original HTTP/reader/listener
settlement. The original promise remains observed after the outward deadline.
Failed reader cancellation still releases its lock but retains unknown cleanup.
Captured listener registration/removal failures are sanitized; an unconfirmed
listener cannot grant settlement or let another call start. Busy ownership lasts
through listener cleanup and the public continuation's currentness fence. There
is no automatic retry, alternate provider, passive recovery or silent truncation.
Feature tests use only synthetic credentials and in-memory protocol fixtures.
Production/background ownership, actual authorized provider service checks,
UI/approval wiring and final qualification remain separate pending work.
Explicit global Node TLS-verification disablement also refuses provider use;
there is no insecure development fallback for this external boundary.

OpenAI and Anthropic share the same original bounded request/credential/currentness
and reader/listener owner. Captured source-defined protocol functions cannot select
arbitrary destinations or header policy. Messages keeps its exact revision,
single-tool option, ordered block/terminal validation and original signed/redacted
reasoning and tool-result correlation. Only text blocks reach the public observer;
private thinking, signatures and provider errors do not. Server/programmatic tools,
parallel actions and model fallback remain refused. All original regressions stay.

Normal output-token termination is separate from ambiguous delivery. Partial JSON
or thinking may be retained privately until the original known terminal reason
and actual owned cleanup report a limit failure. It supplies no action, history,
retry or business permission. Normal completed tool/continuity validation remains
mandatory. Lost terminal proof, forbidden work and failed custody keep uncertainty.
Credential-use denial before HTTP is reported as unavailable/no-dispatch, not a
fabricated provider-response failure. Actual provider service and host/global/
background/UI qualification remain pending despite synthetic protocol passes.
Messages also requires the previous content block to stop before the next starts;
interleaving cannot publish one text order and accept a different stored order.

Gemini shares the same captured credential/currentness and original I/O owner.
Its finite Interactions endpoint uses a header-only key, disabled remote storage
and background execution, and client-owned bounded history. The event_type and
named SSE event, original interaction ID, ordered stopped steps and completed/done
frames must correlate. Only known app functions can return a single complete
suggestion. Pending call ID/name and opaque signatures remain private; neither
caller-supplied names nor provider-hosted tools can add app permissions. Media,
parallel/unknown actions and thought-summary output are refused. Keys are checked
in text, actions and private continuity. Usage numbers cannot manufacture a token
stop. Invalid completed JSON supplies no action/history; ambiguous delivery or
custody cannot release admission. Simulated protocol checks leave real provider,
production/global/background, shared turn-owner and UI qualification pending.
Documented incomplete/failed/cancelled terminals supply no action or partial
history; status updates and continuation tokens supply no completion or retry
authority. Optional final steps must agree with original streamed continuity.
Only the exact named done sentinel creates the private completion marker; JSON
surrogates, data-only markers and mismatched names are refused.

## Private assistant loop ownership and outbound projection

The application loop captures original actor/client/organization/workspace/host/
automation identity, provider/model, opaque key/grant revisions and original
methods. Passive copied definitions must match the original finite broker. Repeat
identity/method checks after authority callbacks; callback mutation cannot move
the request to another owner or reopen a closed session.

A mandatory trusted projector authorizes the complete fixed context and each
exact input for the current recipient, key and disclosure/spend scope. It must
exclude secrets, system-private and unapproved source content; neither a read nor
a successful tool result grants transfer authority. A returned projection cannot
replace call identity/error state, add tools/instructions or approve an effect.
Concrete host projector/key bindings remain pending; a fake projector in component
tests is not evidence that real disclosure policy has qualified.

Original durable admission serializes provider and original broker invocations.
Only separate original completion witnesses can establish worker/transport/I/O
settlement. Unknown acquisition, asynchronous preparation, unresolved invocation
or failed proof retains custody. No tool/start/status reply, timeout, close or UI
event supplies cleanup or retry credit. Original promises remain observed after
outward cancellation; only known idle leases retire. A previous generation's
awaited proof cannot certify another active turn. Bounds apply to calls, steps,
bytes, allocated output tokens and time, including room for result continuation
before tool effects. Fixed failures expose no exceptions or private bodies.
These component checks leave host/global/background, concrete outbound policy,
actual UI/provider and Task10/parent qualification pending.

## Assistant outbound consent records

The private structured projector uses the existing human decision use case and
owned transactions in a separate transfer-consent namespace. Captured original
context/recipient/key/actor identity and selected tool origin prevent a read or
model-produced approval from authorizing external disclosure. Private workspace
data can be deliberately authorized; public labels are not an authorization test.
Original protected-content/key filtering and high-confidence credential checks
exclude protected material. The exact production filter and actor/key lifetime
must still qualify with the Root; this private seam alone cannot prove them.
Screen raw text leaves and decoded schema/result/argument JSON with a bounded
iterative descriptor-safe scan. Rescreen fixed context and the private original
approved-input/origin references across waits and subsequent continuations.
Escaped newlines/quotes/backslashes cannot bypass the original content filter;
the bounded private references are never persisted or sent to the review UI.

Pending digests and decision/usage metadata contain no prompts, results, tool
arguments, instructions or keys. Review happens outside transactions, through
the existing trusted human channels/modes. Final original policy, exact input,
decision, scope, signal, expiry and acknowledged usage reservation gate dispatch.
The projector rescreens protected content in its own continuation after the final
allocation commit. Review acknowledgements also repeat original owner/human
liveness after their awaited helper. Committed metadata can remain while outward
input or a stale positive acknowledgement is denied; no refund/retry follows.
Observe the captured native aborted state after the last caller/owner callback
at publication; active callback cancellation cannot reuse an earlier live signal.
Counters are conservative allocations, not billing evidence. Missing permission,
foreign context/origin, concurrent projection, corrupt records, unknown commit,
expiry and retired originals deny without retries or refunds. Instance revocation
uses the original owner; another process cannot infer a live local fence from a
saved status row. Existing record/time ceilings bound retention without deletion.
Original action approvals, durable admission and background settlement remain
separate. Core/SQLite fixtures grant no actual host/provider/UI or parent pass.

## Original assistant key captures

Existing Desktop/Managed assistant settings select the same private capture
wrapper over original protected stores. It exposes no key field in metadata or
status; raw resolution stays inside the original provider-header owner. Managed
captures reread through original organization credential-use authorization.
Exact scope/provider, original methods and host/session callbacks/native signal
fence reads and results. Key replacement/removal denies reuse; it cannot switch
recipient authority to a newly saved key. Matching Settings mutations retire
captures before their wait, while unrelated organizations/providers remain intact.
The matching mutation fence lasts through every overlapping original write/clear,
including failures, with final retirement under its captured scope. Track32
markers; additional pending writes temporarily fence new captures, without
blocking Settings or unrelated existing owners. Capture rejects a replaced
Managed context owner/getter, preventing disagreement with original credential
authorization. Observe and deny rejected native scope promises without executing
thenables or leaking their exceptions.

Keep at most32 live captures and32 pending original reads. Retiring/closing a key
capability drops references but does not cancel/adopt/delete original backend
work, settle provider I/O or grant retries. Late original reads remain observed.
The original protected account/storage boundary and persisted format stay intact;
no new key store, secret-storage policy, approval or replay-key mechanism is added.
Selected-key filtering is not a general private-data classifier. Actual Root
session/resource/protected-data policy, global/background, public controller/UI/
transport/provider and parent qualification remain pending.

Shared forwarding types remain finite passive unions in an SDK-independent
adapter module. This removes a type-only ESM edge from server compilation; it
does not move transport or permission ownership. Preserve the original MTS
runtime, schemas, TLS, destinations and limits. Type-equivalence, unchanged emitted
catalog/forwarder JavaScript and existing SDK tests guard against widening or
accidental effects while the unchanged CommonJS server build must pass.

## Private composed assistant control

Security-relevant integration protects original provider keys, approved source
transfer, current tenant/actor identity, trusted review provenance and accepted
backend custody. Capture only the original selected key and an immutable bounded
configuration before waits. Fixed factories and endpoints reuse original header
credentials, decoders, request limits and reader ownership. No model text selects
a transport, executor, destination, key resolver or permission.

The required original broader content policy and selected-key predicate both
must permit each projection. Unknown/asynchronous/changed policy, native abort,
owner or method replacement, key removal/change and unsuccessful exact decisions
deny before subsequent effects. Keep constructor/preparation free of dispatch,
approval writes and admission acquisition. Serialize pending preparation and
observe original reads; never turn a late response into a fresh owner.

Use the same original review use case, finite broker, invocation witness and
durable admission. A start reply or Stop cannot settle a background model. Test
withheld completion and late HTTP so uncertain ownership stays occupied. Trusted
popup/chat approval fixtures use both modes and keep denied app actions denied.
Tool-schema copying has assistant-specific bounds; generic DTO limits remain.

Synthetic provider/completion witnesses qualify this private composition only.
Actual production Root resource/filter/actor wiring, global/background custody,
public transport/drawer and controlled host/provider qualification remain pending.
Rollback disables this composer without erasing keys, grants or accepted work.

Terminal input/consent/protocol/admission failures retire their own private key
capture automatically. Retain original unsettled custody; never release another
owner or stop the active call because a second submission reports busy. Primitive
name/description/schema byte checks precede encoding; encoded context capacity is
charged incrementally. Repeated denials cannot exhaust retired key captures.

The private session boundary repeats captured host/key/caller/method/native-abort
checks in its own final continuation, before publishing text. Suppress withdrawn
results without changing original custody. Original settlement observation stays
available after business revocation and never substitutes a currentness callback
for the original completion witness. Guard control capture and flag release on
all failure paths.

For accepted training, the private cached settlement observer reads only the
flag established by the captured original session's permanent worker/IO proof.
Terminal status, cancellation ACK, elapsed time, native abort and current policy
cannot manufacture that proof. Calling the observer starts no runtime/file IO,
cleanup or permission renewal. Descriptor-safe capture in both retention layers
preserves the original receiver without invoking accessors or proxies. Absence
grants no fallback. Revoked business permission does not hide old physical proof,
and observing it grants no data/Save rights or retained-byte release. Focused
held/false/unknown, revocation, permanence, receiver and legacy fixtures qualify
this component only; installed-host/global/restart evidence stays pending.

Source-download settlement observation is private and cache-only. The original
successful sender/receiver protocol supplies initial proof. Retiring an empty
failed/cancelled receiver does not prove original DNS/transport IO stopped;
observe false unless distinct original closure is established. A public terminal
status or cancellation ACK cannot supply that proof. Pending original read/cancel
continuations and tracked handles prevent the first positive publication. Proof
is permanent after establishment even on policy/worker withdrawal. Observation
starts no IO/cleanup or data/registration/accounting authority. Task boundaries
preserve original receivers/methods, deny active/proxy/invalid fields and retain
legacy absence. Controlled source fixtures grant no host-global/native/restart or
live-provider qualification. Every pre-existing paragraph is preserved as UTF-8.

A failed source can have cleaned files while its original DNS Future is still
running. The private transport records that exact Future before waiting and
retains it through timeout. Original completion closes only that observation;
it never retries DNS, cancels a job or releases another owner's slot. Retirement
fences future dispatch, with a final check after original policy callbacks.
Original transfer and cancellation continuations, retained connections and
uncertain close facts prevent positive publication. The permanent observer reads
only its cache under private metadata accounting. Staging additionally requires
finished consumption and confirmed original file/descriptor cleanup. Keep all
existing locks, limits, TLS/origin/integrity and historical data protections.
Controlled local thread/socket/file tests qualify this component only; native
task/protocol/Node/global/installed-host/restart and parent proof remain pending.
Reserve the original observation before DNS submission, which can enqueue before
raising. Unknown submission or callback-registration failure remains unconfirmed;
only a known pre-submit denial can return an unissued reservation. The original
completion callback releases its captured DNS slot and never a replacement.

A succeeded source status can precede actual native job completion or sender
cleanup. Bind the exact original stdlib Future after submit, before metadata or
start acknowledgement, and retain identity through original completion. No
registry/owner lock may surround callback registration. Unknown submit and
registration remain unconfirmed, including a callback appended before a throw.
Private physical proof also requires original staging IO and no active original
ACK. Preserve the pre-wait identity check and repeat it after waiting; resource
accounting grants no task authority. Cancelled status without actual captured job
cancellation and closed execute admission grants no proof. Read only physical
metadata after revocation; grant no data, receiver-file or cleanup rights. Current
protocol/pruning is unchanged; full native/Node/global/host/restart and parent
qualification remain pending.

Do not confuse a reused task ID or terminal status with original native
completion. The additive private protocol binds a pre-dispatch random token,
full immutable source binding and owned runtime incarnation under existing
launch authentication and strict request/response byte bounds. Reject unknown
fields, duplicate keys, invalid booleans and foreign bindings. The native read
uses only original physical metadata; exact registry CAS may release an extra
completion hold only from cached positive proof. Original receiver custody
remains independent, and no files, results or business permissions are granted.
Unknown issue/registration or pending job/IO keeps the opted-in record. Node
reserves observation before callbacks, performs only single-flight metadata
reads/release, and publishes its permanent cache after that continuation ends.
Lost release acknowledgement is not missing physical proof or new authority.
Default capture stays legacy until its acquisition driver qualifies; explicitly
selected mode requires the capability and cannot silently downgrade. Keep all
existing transfer, receiver, storage and uncertain-state guards.

An owner can change between an asynchronous helper return and the caller continuation. Final native read/release publication therefore rechecks exact row, owner and incarnation, and the original Node observer rechecks process ownership after its initial await and decoding before first proof credit. Reproduced native row-replacement and Node microtask-withdrawal races fail before these fences and pass afterward. This does not invalidate an already known physical fact when a later release reply is lost.

A successful sender/receiver ACK and cleaned local files do not establish
original native job/IO completion. Modern acquisition combines only captured
original cache proof with actual local closure and no active original
read/cancel/refresh/file work, then publishes a permanent passive cache.
Descriptor-safe original method/receiver capture rejects active or orphaned
refresh capabilities. Recheck pending work after cache callbacks, and reserve
operations before any original callback can reenter. Neither metadata refresh
success nor a generic terminal record is physical proof. No business permission,
result/registration or cleanup authority follows from physical observation.

Foundation must not drop its original source tracker while an original final ACK
or read still waits, even when native proof and receiver phase look closed.
Require explicit confirmed receiver settlement, zero pending original operations,
cached native proof and exact tracker CAS. Reproduced overlapping ACK/read cases
fail before that fence and pass afterward; old proof cannot touch a replacement.
Existing reconciliation drives supported paired refresh without a new model
retry or polling policy. Legacy operation remains usable while unsupported
physical evidence stays false. Preserve all original source, native, storage,
actor, auth, identity and integrity boundaries; global/host/restart remain pending.

Original local conversation admission must not release from start ACK, public
terminal status, timeout, cancelled intent or returned text. Its native original
row retains exact Future and backend evidence through unknown issue/registration
and cleanup. Capture known model/device placement before invocation, synchronize
every original CUDA device in the original frame, and deny drift or unsupported
placement rather than pretending CPU closure. Completion metadata is closed,
size-bounded, authenticated and bound to original request/workspace/token/worker
incarnation. Recheck exact row/owner after awaited observation and before release;
no stale request can cancel, reveal or retire a replacement. No prompt/output or
provider detail appears in fixed denial messages. Private client preparation and
issue are one-use, passive and receiver-preserving. Pending original operations
prevent first combined publication; a known physical fact grants no renewed
business, result, file, model or retry authority. Actual host/restart/other-model
qualification remains pending.

In the original conversation component, capture actual parameter/buffer devices
and deny unknown module execution hooks; request/model placement summaries alone
are insufficient. Preserve the original graph/tensor identities across the
invocation and synchronization. Cancellation targets only the original owner's
captured Future, never a mutable row replacement. Conversation text uses its own
existing limits without widening generic Model metadata. Independent review
findings for secondary CUDA placement, long valid chat text and foreign-Future
cancellation have dedicated negative regressions and preserved failing evidence.

### Original conversation application custody

Model acceptance/status/outcome, timeout, generic cancel and worker stop events
cannot release physical ownership. Original trackers survive unknown dispatch
and process exit; unrelated status/recovery cannot delete or kill them. Bind one
prepared capability and its receivers before issue, observe its original cache
and refresh through the existing reconciler, and require all original pending
continuations to end before first cache publication. Do not discard original
native/Node result custody merely because model work finished.

The original actor fence runs after token preparation and before fetch. Only a
trusted marker at that boundary can prove no fetch; once entered, uncertainty
stays owned with no model retry. Managed wrappers explicitly retain organization,
workspace, session, operation and installed-only admission across preparation and
start. Capture passive fields/methods and independently recheck final result
permission. Denial messages reveal no prompt or supplier detail. Close only an
exact original unused preparation after a withdrawn handoff or scoped start;
positive unused closure cannot be inferred for ambiguous fetches. Dedicated
regressions preserve all three reproduced review failures and fixes. Unknown
original worker/Job/pipe retirement remains pending, not fabricated from events.

Context model/store facts are private and fixed purpose: external inputs cannot
submit proof functions. Reserve before constructors/effects; retain uncertainty
after partial construction, unknown hooks/devices, changed graph/input identity,
reader failure or SDK close failure. Seal after original finally paths. Completed
facts retain no model/input graph; they do not unload persistent caches.

Pinned local SDK cleanup uses the original newly created handles and method
receivers, zero pending original operations, original reader close, table close,
then connection close and strict final closed observations. A false flag or a
different handle is not proof. Supported failure denies a successful archive or
query. Existing staging/citation/vector/archive limits and deletion authority are
unchanged. No global loop stop, remote store or path adoption is authorized.
Focused synthetic and small real local SDK tests do not replace native exact
Future/channel, Context host binding, global admission or crash/restart proof.

Original Context completion has a distinct purpose/version and exact task type,
suboperation, workspace, token and incarnation. Its extra record hold starts
before submit and survives unknown registration. Physical proof requires the
original Future plus the sealed original resource scope, or exact cancelled
queued no-entry work. Fixed bounded metadata cannot grant result/staging cleanup,
adopt a guessed ID or cancel a foreign Future. Recheck original row/owner/Future
after the final await. Deny generic private task reads/cancel and legacy updates;
original progress/cancellation observes only its captured current row.

A graph/device witness does not attest loader transport. Record actual initial
resident-cache return under its original lock; mark source/resolver/offload before
entry and retain uncertainty after later cache hits. Use this condition for both
Context summary and original conversation proof. Premark unqualified rich parser
and Parquet readers before existing calls. Current Context passes no OCR provider.
Fresh loads may remain physically unknown without losing their business result.
No new retry, path adoption, file deletion, supplier or worker-stop authority is
introduced. Node/application/global/retirement/restart/parent proof still follows.

Private Context client capture has fixed purpose/type/suboperation/version and
exact original token/workspace/incarnation. A nonexported shared state machine
does not expose a configurable proof/purpose API. One issue, marker-only no-effect,
sticky unknown ACKs, pending continuations and terminal-result holds conserve
ownership. Original native proof plus zero pending original work establishes only
physical cache; metadata release and business permission remain separate.

Original process, health/capability functions and receivers are captured before
awaits. A healthy owned exact worker missing capability is the only typed
pre-issue absence. Malformed/foreign/current-process/auth/modern decoding errors
must fail closed rather than downgrade. Preserve the original post-token effect
fence. Context-only passive JSON capture accounts for actual escaping/syntax/UTF8
within existing8MiB and semantic limits, and rejects proxy/accessor/cycle/hooks or
excess nodes/arrays/depth. Metadata frame remains4096bytes. Owned conversation
responses use their already reviewed256KiB ceiling for legal multibyte/escaped
text; global64KiB and generic Model/conversation content guards are not widened.
Denial/error retains original transport-reader cleanup and ownership. No source,
provider, dependency, actor/file, runtime admission or retry authority is added.
Foundation/application/global/unknown native source/parser/restart/parent proof
remains pending; private client fixtures do not grant Task5 completion.

Reject the two reserved URL dot-segment task IDs before dispatch. Ordinary IDs
that contain dots remain valid; an original issued task must keep its exact route.

### Context Foundation ownership and scope

Threats include generic-ID adoption, owner loss after worker exit or lost ACK,
permission withdrawal during dispatch, and accidental Context capability exposure
through a conversation-only runtime spread. Fixed wrappers capture bounded passive
requests and original admission methods, reserve an exact tagged owner before
awaits, and carry the original launch/actor fence through pre-fetch. Private
owners survive exit and deny generic read/cancel/recovery; status and stop are not
physical proof. Result custody outlives physical cache when the original business
caller has not read its terminal result. The Managed conversation facade omits
Context preparation and refuses its own accessor before spread. Unknown native
loading/parser/shutdown remains unconfirmed; this private component does not
select Context application consumers or qualify global admission/restart.

### Original Context registry boundary

Threats include readiness policy substitution, generic-ID adoption or history
eviction of a private owner, mutation during readiness, and terminal/timeout
status replacing actual completion. Fixed preparation entry points capture
passive Context input and original admission/runtime/readiness receivers, reserve
exact bounded associations before awaits, and use only the returned original
capability. Installed-only preparation requires existing verifier-backed support
and has no installer/ordinary fallback. Generic starts/observations deny private
owners, including stale/cross-ID replies after an await. Registry pending
continuations gate physical cache publication; original result custody remains
separate. Unissued closure requires the original positive unused result, while
unknown starts remain retained. This component grants no application/global or
shutdown/restart pass; native loading/parser ownership gaps remain unconfirmed.

Known original non-dispatch now has an idempotent `releaseUnused` result. It
requires the same closed/no-effect/settled capability and zero pending frames;
positive physical cache, lost replies and unread results do not imply no-effect.
The registry consults that explicit original proof after a refused lower start,
and rejects generic start replies naming any private Context owner before history
mutation or publication. Independent failing regressions and the unaccepted r133
review remain preserved; the corrected source has its own full qualification.

### Context operation staging retirement

Threats include retiring an input on terminal status while native work still
uses it, generic-ID adoption after lost replies, and treating host stop as native
proof. The artifact adapter captures fixed preparation/original methods and
receivers before effects, preserves admitted actor/permission/issue/accept
checks, and never downgrades modern failures. Original metadata refresh and
positive cache gate actual fresh-input cleanup; completed result custody remains
separate. Explicit unused proof handles known non-dispatch. Lost replies and
unknown preparation retain original staging and never use ID discovery. A
host-stop callback refuses cleanup while original physical completion is
unconfirmed. No old retained files, new storage authority or restart proof is
introduced; native loading/parser/shutdown gaps remain unconfirmed.

Confirmed healthy legacy absence repeats the original allowed check and a final
synchronous current check in the consumer continuation before fallback dispatch.
An independently reproduced withdrawal between preparation and fallback is
retained as failing history and covered by an executable regression.

### Original generation ownership across review and cleanup

Threats include stale dispatch permission across preparation, using read rights
to restart a model, adopting generic task IDs after a lost ACK, and deleting
input or releasing power from terminal/stop status. The consumer captures fixed
preparation and actual returned methods, retains original execution admission
through initial dispatch, and changes only accepted-result reads to current
matching actor/workspace authorization. The original start remains one-use.
Legacy absence repeats the final consumer fence; modern errors never downgrade.

Original native cache and drained pending start/read/action/power frames gate
model retirement. Fresh staging requested for cleanup remains owned until
actual removal; separate review output may remain after the model finishes.
Unknown preparation/dispatch retains its original attempt without ID discovery.
Positive original unused proof covers known non-dispatch only. Native metadata
refresh/cancellation after revocation supplies no business output/Save right.
Stop callbacks refuse unknown native completion, and power status never supplies
physical proof. Failed power callbacks and fresh-stage removal retain their
exact pending owner without reclassifying verified output or deleting saved
business bytes. Reconciliation requires actual retirement success, and handles
synchronous throws as well as rejected callbacks. Other model/global/host-routing and original shutdown/restart
gaps remain unconfirmed; no old retained data or stronger storage authority is
claimed.

### Private original Context through host routing

The shared router protects original Context tasks from producer substitution,
request aliases, changing admission callbacks, generic-ID discovery/cancellation
and asynchronous cross-ID disclosure. Fixed original methods and receivers are
captured, identities reserve before awaits, and the existing Context-only
passive budget rejects active objects and excessive data. Generic metadata and
private native protocol semantics are unchanged. Only original unused proof
or original physical completion plus drained router continuations may retire
the corresponding obligation; unread terminal output remains separate custody.
Entered unknown preparation/ACK cannot fall back or be asserted nonstarted.
These synthetic router/registry and host-build checks grant no actual model,
full-host/global, old retained-data or native restart qualification.

### Original non-dispatch handoff, distinct from unknown effects

A generic preparation throw cannot prove no model ran. Only the fixed producer
that has not exposed/invoked its start handle, after its own pending preparation
frames finish, may return its permanently closed unused Context handle. It
cannot later start/read, adopt an ID, disclose old results or mutate another
owner. Nested layers require exact lower positive unused proof, or their own
known pre-lower-entry state. Null is malformed, not healthy legacy absence.
Current permission denial cannot authorize fallback.

The application cleans only its fresh unissued staged input and corresponding
lease, preserving approval issuance history. The existing installer/readiness
and supervisor owners remain independent; model non-dispatch does not attest
that those resources stopped. Actual lost model POST/ACK and entered lower
preparation without an original unused proof still retain their exact owners.
Synthetic composed software tests grant no actual model, native shutdown,
global admission, historical-data cleanup or parent pass.

### Original structural-validation task custody

A terminal row, cancelled presentation, returned model report or finished
assistant turn cannot settle an original background validation job. The fixed
validation channel requires its original issue token, workspace, request and
worker incarnation, rechecks the original row/owner/Future after awaits, and
retains its native row until explicit completion release. Generic read, cancel,
update and duplicate start cannot adopt the private owner. Completion requests
are duplicate-free closed metadata within 4096 bytes. Wrong/unknown bindings
use fixed redacted errors. No request JSON supplies a completion callback.

Actual fixed validator entry/exit and original resources are separate from the
original Future. Reserve file obligations before effects, release metadata views
and their error frames before reader close, and retain unknown open/close or
unsupported library profiles. Empty/bypassed producers cannot provide proof.
Original queued cancellation can establish no invocation. Completion grants no
result/file/retry/permission or general process-retirement authority. Existing
ordinary validation and protected result-parser semantics remain unchanged.
Synthetic tests are component evidence only; Node/host/global/restart and
parent qualification remain pending.

### Validation client binding and denied-result custody

Use only the fixed validation factory, original owned launch, captured receiver
methods and bounded passive Model request. Reject accessors, proxies, unknown
control fields, wrong purpose and changed original identity. Check admission
after credential resolution and before dispatch; recheck original ownership
after awaits. Lost acknowledgement never permits reissue or generic-ID adoption.
Physical cache requires the original native proof and all original client frames
to finish; returned/cached data, terminal status and a worker-stop assertion are
not proof. Known unused handles cannot later issue a model task.

Native metadata release requires actual private receipt, not necessarily final
business publication. Preserve one bounded immutable terminal DTO in that
original Foundation handle before its post-await permission check. Otherwise a
withdrawn permission plus later legal native pruning can lose the result while
leaving an owned tracker. Cached reads require the same current business fence;
generic APIs receive no cache access, and error/nested payloads stay immutable.
The independent failing pruning/regrant regression is retained with its passing
correction. This fixes Foundation custody only. Registry/router handoff custody,
application/host/global/restart and parent qualification remain pending.

The reusable conversation-only facade refuses a validation accessor before
object spread and explicitly omits that active capability. Two independent
no-I/O regressions cover inherited function exposure and getter execution.
Current server Root already uses a closed original runtime; this is not a
claim of an existing public Root bypass. The earlier r146 candidate, passed
checks and changes-requested review remain history; its corrected successor
owns both affected facade paths and requires fresh whole-component checks.


Original validation registry/router controls reserve a shared private identity
before readiness or lower preparation. Fixed captured methods, receivers, payload,
workspace and current admission survive each await; active/inherited methods and
ungranted payload fields are refused. Generic starts and cross-ID observations
cannot adopt either validation or Context ownership. Lost ACK, malformed entered
preparation and unknown physical state retain ownership. Each routing handle keeps
one immutable bounded original terminal result before post-await publication may
fail, with fresh authority on every later read and no generic disclosure. Pending
original frames, physical proof and unused proof remain distinct. The pure passive
Model copier retains its previous bounds and compatibility exports. Synthetic
routing/denial/custody tests grant no actual application, host, global automation,
restart or parent qualification.


Original validation application controls reserve before lower preparation and
capture fixed methods/receivers, actor admission, workspace, request and selected
Model revision. Unknown preparation or ACK retains the owner; original metadata
and cancellation remain safe after business denial. Pending application frames
and actual physical proof govern the reconciler, not status, stop or UI return.
Private immutable terminal/write results survive denied publication. Unknown
entered commits are memoized, not replayed. Unowned generic IDs are refused.

The provisional r150 review reproduced delayed write/commit and admission-helper
continuation gaps. Its draft, advisory and two failing probes remain preserved.
The corrected owner carries original control through the queued Model mutation
and existing shared file/owned-DB publication boundaries. Controls are executable
internal capabilities, never document or client fields; methods/receivers are
captured and checked without running accessors. Fresh business checks and local
synchronous continuation fences precede effects; original owned commit or each
file rename checks currentness again. A guarded DB write cannot fall back to an
ordinary transaction. Missing provider/transaction-compatible authorization
refuses the optional route. Legacy compatibility keeps business authority but
never gains physical credit. Actual host binding, global admission, other model
families, native resources/shutdown/restart and parent qualification remain pending.

A further provisional r151 probe showed that an ambient same-store permission
reader cannot run inside the original owned transaction. Preserve its RED
advisory/probe; do not bypass isolation to make it pass. The corrected protocol
supplies an expiring readonly transaction policy reader and a captured host
factory that exposes only typed workspace read/authorization ports to the app.
Both modern and legacy controls forward that context. Fresh stored-policy denial,
returned-reader expiry, unfinished-read drain and unchanged original rollback
checks are executable regression cases. A callback that ignores this context
and reenters its outer store is explicitly unsupported, not qualified. Actual
host binding must select the original actor/organization and transaction provider.

Desktop validation activation preserves original actor/workspace and exact saved
Model revision through background result finalization. Recheck current stored
organization and membership permissions within the actual root-owned mutation
attempt, using point-read-only views; write only the configured matching
organization partition. Reject malformed partitions, configuration substitution,
missing original owned transactions and inactive/foreign workspaces. Legacy
configuration supplies no original physical proof. Shutdown closes business
admission while original private observation/cancel retain physical accounting.
No new root capability, public DTO, provider transfer or Model-quality claim is
created. Synthetic composition tests leave native/global/restart qualification
explicitly pending.

For ordinary Model downloads, an entered start may have effects even when its
reply is lost. Install the original reserved observer before dispatch and retain
unknown custody on error, malformed identity or collision. Never discover or
cancel an unrelated task to fill the missing acknowledgment. Generic status and
a host-stop callback cannot settle the unacknowledged slot. Only a proven unused
pre-entry denial releases it. A late unique reply retains a shutdown Cancel
request. The acknowledged legacy branch still lacks original native physical
proof; this correction does not qualify it or enable shared automation admission.

The ordinary-download native owner binds only its original record/Future and
validated ordinary purpose plus runtime, incarnation, workspace and private token.
A copied/replaced row, foreign Future, reused ID, wrong selector or source-transfer
crossover cannot supply authority. ID-only status/Cancel cannot enter this owner.
Capture the existing synchronous backend before queueing; its scoped frame and
expected native availability/Model identity must complete normally. Failed,
missing, substituted, foreign or pending asynchronous returns remain unknown.
Original job exit is independently required. Preserve records after ambiguous
submit and never infer cleanup from terminal status or a running Cancel reply.
The pinned trusted SDK invocation boundary grants no OS storage isolation, byte
custody, compatibility or accuracy assertion. Source/ordinary transfer policy,
credentials, dependencies, resource limits and unselected behavior are unchanged.
Synthetic checks leave actual client/host/global/restart qualification pending.

Retain every original cache-progress monitor as a distinct native obligation.
A real monitor can remain inside a file-stat continuation after its one-second
join and the download Future return. Capture the standard Thread before start,
retain uncertain issuance, and use captured native thread metadata only after
successful start and sealed original work. A stop flag or timed join grants no
physical credit. Require actual original exit and deny late starts/restarts;
observe outside owner/registry locks. The unchanged real-helper synthetic probe
and durable held-thread/late-exit regression preserve the original failure and
prove the correction without reading user cache files or transferring models.

### Original ordinary-download client boundary

The fixed download session rejects active objects, unknown fields and source
manifest/transfer crossover before awaits. It captures the original owned worker,
private token and passive request. Foundation reserves the exact task ID before
permission awaits and retains original result custody separately from native
physical completion. Generic status/cancel and lifecycle recovery cannot acquire
that owner. Unknown start acknowledgements cannot issue another operation.
Only explicit healthy capability absence permits legacy selection. Refused
preparation proves only its own non-issue, never worker or installer retirement.
The Managed conversation facade excludes the new preparation before spreading
runtime properties, so an unrelated accessor cannot run or leak that capability.
No new transfer, file, permission, cleanup or retry authority is granted. Native
host execution, application activation, global admission and parent
qualification remain pending; the focused tests use inert IO.

### Original download private completion custody

Registry/router preparation captures bounded ordinary payloads, the original
producer and receiver methods, and the exact task/workspace association before
awaits. Unknown preparation or issue cannot become generic-ID recovery. Only
positive same-owner non-issue retires unused preparation. Existing Context,
validation, legacy and approved-source paths retain their separate contracts.

Completed download local paths travel only through the original private
`readCompleted` capability. Native identity and exact requested revision are
checked before cache inspection; the captured resolver retains existing cache-root
and path checks. Returned metadata is checked, frozen and permission-fenced.
Neither terminal status nor native settlement discards an unread successful
result. Pending metadata publication retains custody. Denied final publication
retains its same result for authorized recovery, with no new model call.
Generic status/list/completion APIs disclose no private path or completion owner.
This grants no file transfer, publication, deletion, retry, global admission,
default app/host activation, actual native-host evidence or parent qualification.

## Optional original download registration metadata

The Model registry has a separate optional download registration boundary that
extends the existing original validation metadata pattern. It snapshots the
original workspace/provider/Model/record target and complete saved-record
revision, or explicit absence, without discovery or runtime initialization.
Bounded passive request capture and exact original control methods precede waits.

Guarded registration requires the existing platform-owned transaction and
attempt-local readonly domain-policy factory. It checks current permission and
compares the exact record or absence inside the same owning transaction and
organization partition. Queued revocation, changed metadata, active input,
replaced controls, duplicates and unknown state refuse without overwriting.
Unsupported guarded storage grants no fallback. Legacy registration retains its
behavior through a shared pure record builder.

This component does not activate ordinary app or host callers. Metadata revision
and local-path checks grant no Model bytes, file isolation, readiness, accuracy,
cleanup, provider transfer, publication, shared global admission or parent pass.

## Optional original download application owner

`OriginalModelDownloadTasks` connects original runtime handles and guarded Model
registration as an optional internal component. The ordinary download use case
and hosts still need a separate connection. It installs original observation
before admission waits, reserves the same task identity and snapshots passive
input, actor, current policy, metadata intent and original methods. It never
uses generic status, lookup, cancellation or completion to adopt an original job.

The fixed seven-method receiver keeps the matching private completed result.
Fresh policy and the exact selected Model record guard registration. Caller-local
currentness checks also fence effects and publication after asynchronous policy
helpers return; a helper check alone does not cover its caller continuation. A returned
result or acknowledged registration is cached before later publication checks.
An entered unknown write stays unknown and is not automatically repeated or
recovered by inspecting a shared Model record. Known legacy absence returns only
unused compatibility with the same guarded one-write metadata path, not physical
completion proof. Shutdown Cancel intent that meets a pending Start is forwarded
after that same original issue returns. Host stop, status and assistant-turn end
cannot supply native settlement. Active invocation frames and result custody
remain separate. Pending or unread results are not evicted to create admission.

Only the bounded passive data, original method selection and fixed six/seven
method wrappers are shared with existing validation; its behavior is preserved.
No default app/host activation, global admission, Model download/accuracy,
physical host or parent qualification is granted by these inert feature tests.

## Optional original downloads in normal application controls

`ModelDownloadTasksUseCase` can select the qualified original download owner
through an optional internal configuration on the same task reconciler. Normal
status reads, lists and lifecycle polling do not fetch private completed files
or save Model metadata. Explicit write-authorized completion uses the retained
original result and guarded exact-record registration once. A status read in
flight finishes before that completion starts; entered unknown writes stay
unknown across explicit retries. Acknowledged Model results remain cached before
publication can be denied.

Configured legacy fallback reserves private result/start custody before dispatch.
Unknown replies, pending saves and unread outcomes share the existing 100-outcome
budget with protected source work. History pressure refuses new admission rather
than discard those outcomes. Authorized delivered completion, or a delivered
failed/cancelled terminal state without a save obligation, releases only result
custody; native settlement stays separate.

Original task controls never fall through to generic ID lookup or cancellation.
The caller snapshots active-mode inputs and checks original currentness after
awaiting the owner. Original, legacy and approved-source identities cannot replace
each other. Known legacy absence keeps its normal status behavior with fresh
admission and guarded registration; it grants no original physical proof.
Unconfigured legacy and approved-source behavior stays available. Host activation,
global admission, other task families, actual native and parent qualification
remain pending. These feature tests use inert tasks and synthetic metadata only.

## Original Desktop Model downloads

The existing Desktop Model policy composition also supplies ordinary download
admission from its captured local identity, current active workspace and Model
read/write permissions. It resolves the actual lazy task registry and uses the
same reconciler, readonly transaction policy and root-owned Model registry.
Status/list/observation do not fetch private results or register a Model; explicit
completion uses the original completed result and guarded metadata transaction.

Before exposing the existing application instance, the host binds its five
ordinary download controls to its actual local actor. Existing IPC messages need
no actor fields or permission grants from renderer data. Explicit foreign actors
are refused; an explicit readonly flag is preserved. Original method receivers
and separate source-only methods remain intact, and current host identity and
lifecycle are checked before calls and after awaited replies. The source-only
approval path and existing validation behavior are unchanged. No runtime, model
or credential is initialized during composition. Known legacy start copies its
request, resolves the actual lazy registry and rechecks the captured local actor
and current Model workspace policy immediately before calling the original
start method. A pre-lookup facade check alone does not cover that continuation.
Trusted issue replies still reach the application owner before later publication
checks. This legacy adapter supplies no unused or native completion proof;
uncertain delegated outcomes remain retained.

Focused synthetic composition and real IPC-handler tests establish software
wiring and policy behavior, not actual native or whole-host qualification.
Direct imperative downloads, Managed activation, other task families, global
admission, shutdown/restart and parent qualification remain separate pending work.

## Current policy at Desktop legacy validation entry

The fixed Desktop legacy validation entry now uses the same private Model start
helper as downloads, with its own constant task family and validation operation.
Request data cannot select that permission or another task family. After the
actual lazy registry lookup, the helper checks original local identity, active
workspace and current Model read/write policy before invoking the captured start
method and receiver. A permission check before lazy lookup alone is insufficient.

An entered trusted reply still reaches the application before outward publication
checks, even when shutdown begins during issue. Existing prepared validation,
readonly metadata transaction policy, guarded result writes and legacy behavior
remain in place. The fallback supplies no new unused/native settlement proof.
Synthetic regression and transaction evidence do not qualify direct imperative,
Managed, other-family, global admission, actual native/restart or parent closure.

## Imperative download response and timeout custody

The optional imperative path must use the original task/result owner and guarded
metadata write. Capture request, actor and trusted wait configuration before
awaiting admission. Require a workspace and write permission; missing scope never
selects the unguarded legacy facade. Preserve the existing full authorized
response privately while ordinary task views continue to hide local paths.

Cache acknowledged Model and matching completion before later denial. Never
reconstruct them from shared metadata or replay an unknown write. An active
result pin prevents history eviction; it is not native proof. Bound the caller
wait separately, cancel only the known owner on timeout, and retain original
observation and pending effects after outward failure. Synthetic tests alone
grant no host/global/native/restart or parent qualification.

## Desktop imperative download host boundary

The trusted Desktop composition binds the imperative download method to the
original local identity and seals it before exposing the shared owner. The
existing facade cannot bypass fresh workspace/member checks or guarded metadata
registration. Foreign, readonly, missing-workspace and revoked callers are denied.
Root injects the existing wait policy; it grants neither permission nor native
settlement. Ordinary queued views stay redacted, and the existing authorized full
imperative response remains compatible. Unconfigured behavior is unchanged.
Synthetic Root/IPC evidence does not qualify actual native resources, Managed,
other task families, global/restart or roadmap closure.

## Original actor and selected Model registry

The optional internal registry factory receives only a captured immutable actor.
Its original owner already occupies the existing capacity before any callback,
so synchronous reentry cannot bypass admission bounds. Capture and fence the
factory, returned registry receiver and guarded selection/write methods. Keep
the same bindings after legacy preparation is known unused. Reject asynchronous,
missing or active services without fall-through; observe rejected promises.

Reads and retries cannot choose new services or replay unknown writes. Original
physical custody stays independent of current business permission. Default
constructor binding is unchanged. Later Managed Root activation must use fixed
organization documents, original root owned transactions and readonly fixed-actor
policy, preserving current authorization. This component grants no Managed,
global/native/restart, other-family or parent pass.

## Managed ordinary download actor and publication boundaries

Normal Managed download calls capture authenticated organization/principal and
request identity before effects. Conflicting or active actor input is denied;
readonly intent is preserved. Original actor policy and fixed Model documents
remain independent of later ambient scope. Guarded mutation checks current
workspace/member policy through readonly readers inside the original root owned
transaction. A captured host-private legacy start checks the exact original
family/payload and actor before its original runtime method. It cannot become a
client-selected callback or metadata control capability.

Outward publication requires the same request context after waits. Accepted
original task/result/unknown-effect custody persists after that check fails.
Missing configured platform/context cannot select unguarded fallback; Root
persistence selection does not depend on unrelated feature flags. Existing
wait/capacity guards and API path redaction remain. Inert fixtures do not supply
real provider, native/PG/browser, global/restart or parent qualification.

### Ordinary training lifetime identity and optional worker controls

Security impact: relevant to original-job identity and premature ownership
release. The purpose/version, task/workspace, nonce and worker incarnation are
fixed. Strict bounded parsing denies duplicate keys, caller completion flags,
foreign selectors and non-boolean release values. The owner keeps its exact
record and Future; terminal status, returned data and Future completion alone
cannot assert backend cleanup. Pre-entry queued cancellation is not running
cancellation. Controlled tests cover these denials and invalid-payload rejection before queuing.

Residual gap: the primitive is not a loader/trainer/serialization/device/IO
fence. Optional worker controls retain the original record, backend and Future, with
identity-specific read/cancel/completion and no generic-control fallback. No new
capability is advertised, no reviewed training approval is fabricated and no
normal recipe is narrowed. Started jobs remain unconfirmed even after success or
failure; original queued cancellation before entry is the only qualified release
in this component. Ambiguous submit retains the record. This can consume the
existing bounded queue until worker retirement; no caller flag reopens it. Actual pipeline resource
facts, client/application/host binding and parent acceptance remain pending.
The original ordinary-training selector also rejects the exact `.` and `..`
request IDs before queuing: URL normalization would make their controls
unreachable. Embedded dots remain valid. Legacy request behavior is unchanged.

### Ordinary training device-only fact

Security impact: relevant to early model-owner retirement and observation
identity. Reserve one exact model on the original thread after Trainer setup
and before train work. Retain its graph observation through serialization,
validation, metadata and final reporting. Complete the existing known-device
fence, then freeze the device fact on scope exit and drop probe references.
Nested, duplicate, reentered, foreign-thread, changed-model/graph, replaced
observer-method, failed and unsupported observations cannot supply the fact.
Without a scope, the instrumentation is inactive and recipes remain unchanged.

Residual gap: `device_confirmed` is not whole-job `confirmed`. The component
grants no backend retirement or caller/payload completion field. Actual loader,
SDK, optimizer/data-loader, file and final cleanup and the original Future still
need composition and qualification. Fake Torch/Trainer and synthetic output
tests prove control flow, not hardware, model accuracy, native/host or parent
qualification. No protected storage, runtime budgets or dependency policy change.

### Original ordinary Trainer lifecycle fact

Security impact: relevant to original SDK invocation identity and premature
model-owner retirement. Reserve one original class/arguments/model/callback
before constructors, then bind its actual receiver and captured method. Observe
the real return and driver extraction. Require supported single-process resource
settings, original sampler/accelerator/callback objects, unchanged lifecycle
methods and inactive progress at final scope exit. Foreign, nested, duplicate,
async, failed or changed observations stay unknown. Release probe references
without granting cleanup, storage or execution authority. No-scope and reviewed
behavior, recipes, installed suppliers and runtime limits remain unchanged.

Residual gaps: `driver_confirmed` is not whole-backend `confirmed`. Device,
loader/source/file/final cleanup and original Future proof require separate
composition and native qualification. Synthetic SDK/source-flow tests grant no
actual model, output quality, hardware, app/host/global/restart or parent pass.
No payload field, terminal status or reporting/sampler flag supplies the fact.
Class pins alone do not prove instance dispatch. Every finite callback event,
handler dispatch and sampler method must resolve to its original bound function
and receiver on the actual owned instance. Instance shadows or dynamic lookup
cannot qualify, including methods inherited by standard and custom callbacks.

### Ordinary training source-call observation

Security impact: relevant to premature retirement after a loader return. Reserve
one finite four-call sequence on the original thread before imports or supplier
effects. Bind the existing pinned SDK functions/receivers, local selections and
eager result types at actual return, and recheck SDK bindings at exit. Bind the
actual split mapper function and receiver before the original map, as the
dictionary wrapper delegates to each split. Bound inspections to two canonical
splits, 1,024 paths per split and 32,768 characters per reference. Remote model factories
can start deferred conversion; redirected adapter/custom/async/unknown profiles
receive no fact. Reentry, foreign threads, replacement, missing calls and failures
remain unconfirmed. Observations never rewrite arguments, retry a call, grant
path authority or change ordinary/reviewed recipes. Probe references are released.
Completed return facts are historical; later ordinary PEFT injection is not
redirected source loading and cannot erase valid past source facts. An adapter,
redirect or custom result present at the actual loader return stays unconfirmed.

Residual scope: `source_confirmed` covers supported source-call execution only.
It does not prove source bytes, mutation protection, device/Trainer/output/file
or final cleanup, original Future settlement, Save, native/host/global/restart
or parent qualification. Controlled SDK and helper-flow fixtures are not actual
model, transfer, hardware or quality tests. The ordinary backend remains inactive
for new completion capability use until its separate obligations are composed.

### Ordinary serialization and app-owned output IO

Security impact: relevant to early retirement while SDK or file output remains.
Reserve two original known SDK save calls and at most 64 app-owned file
obligations on the original thread before effects. Require unchanged known
method/receiver/writer bindings and synchronous supported returns. Bind actual
model/generation/adapter configuration writer objects and their original methods,
not just the outer save API. Bound this inspection to 32 configuration objects,
256 fields each and 16 adapter entries. Keep ordinary data mutations separate
from writer substitution. Known fast tokenizers must retain the exact native
Tokenizers0.21.4 backend, extension alias and save descriptor. Observe the
original Path/io opener and exact closed standard stream, buffer and raw file.
A pending, substituted, failed or uncertain close, including a metadata error
caught by the business pipeline, cannot qualify. Foreign, nested, reentered,
duplicate, unsupported or async observations remain unknown. No-scope behavior
uses the existing Path/SDK operations; no call, argument, result or recipe is
rewritten. Observation limits confer no allocation, retention or path authority.

Residual scope: `output_confirmed` covers those serialization and app-owned file
operations only. It does not supply validation-file, source/device/Trainer/final
cleanup or original Future composition, byte custody, Save, capability, worker
retirement or application/host/global/restart/parent evidence. Native supplier
and composed-runtime qualification remain separate from inert SDK fixtures and
real synthetic-file closure tests. Existing storage controls and limits remain.

### Original ordinary pipeline and Future composition

Security impact: relevant to early release of an original background model call.
Before effects, bind the canonical normal backend/module and its finite original
helper snapshot. Require one original-thread root entry/return and complete
source/device/driver/output/validation context exit. Validate exact component
types and original fact accessors; retain uncertainty on missing, changed,
nested, duplicate, foreign, failed or unsupported evidence. An original trusted
validation-skip branch reports no issued validation IO; caller flags or a
vacuously empty scope do not qualify. Worker controls accept the frozen backend
fact only alongside the existing original record/incarnation/Future checks.
Business success, progress, ACK or an ended chat cannot supply those facts.

Preserve all original normal/private recipes and distinct input/output/result,
review/Save and approval owners. Execution completion does not assert zero
model residency, source/output byte custody or staging deletion, and creates no
new cleanup authority. Private reviewed/local entries cannot be silently adopted
as normal training. The new capability remains unadvertised. Inert SDK and
actual synthetic pipeline/route evidence leave native/model/client/application/
host/global/restart and Task5/parent qualification pending.

### Original ordinary-training client transport

Security impact: relevant to early model-slot release and cross-job adoption.
Use one fixed training family over the existing captured original transport.
Copy only bounded passive input before asynchronous handoff; reject accessors,
proxies, serialization hooks, caller proof and private channel selectors. Bind
workspace, task, nonce, worker incarnation and fixed `train-model` identity.
Capture original health/capability receivers and recheck original process and
admission after credential resolution and before POST. An uncertain dispatched
start can inspect only its captured operation and cannot repeat it.

Retain custody on malformed, mismatched or missing physical completion, pending
original IO or changed process ownership. Terminal data and cancellation are not
physical completion. Do not release the native result row before the original
receiver reads terminal data. Data/result/Save and storage authority stay
separate; the approved-local training channel is not adopted. No capability,
public host activation, new permission, runtime limit or retry policy is added.
Controlled client/HTTP and worker regressions leave native/model/application/host,
global/restart and Task5/parent qualification pending.

### Original ordinary-training Foundation custody

Security impact: relevant to cross-job adoption, premature model-slot release
and unauthorized result publication. Snapshot passive input before permission
waits. Reserve the exact original launch/tracker, retain original business
methods and recheck current admission around awaited effects. Stop, recovery,
generic status/cancel and a reused ID cannot erase or adopt this ownership.
An uncertain dispatched start cannot become unused or be repeated.

Observe physical completion through the captured original handle without
renewing business permission. Keep unread and permission-withheld terminal data
private, immutable and associated until its authorized caller receives it.
Only proven non-issue may close unused; an old unused handle cannot mutate a
successor tracker. Only known healthy legacy capability absence selects fallback
without physical credit. Preserve normal/approved-local recipes and independent
storage/result/review/Save authorities. No worker capability, new limits, public
host activation or global/restart/Task5/parent qualification is added. Controlled
Foundation/HTTP/worker tests do not qualify actual native model execution.

### Original ordinary-training registry and router

Security impact: relevant to operation/result adoption and early model-slot
release. Bound passive normal training input before readiness or permission
waits. Reject private source/session/proof selectors and wrong task families
before invoking delegates. Bind original producer methods/receivers and reserve
original registry/router associations before awaited handoff. Generic status,
cancel, list, history replacement, sibling work or reused IDs cannot acquire or
discard that custody.

Keep uncertain issues and pending original IO retained. Native settlement is
independent of result permission; preserve original immutable terminal data
after denied publication or lower retirement, without repeating the model.
Only genuine non-issue closes unused. The shared payload helper preserves the
existing normal DTO policy and introduces no caller runtime/storage permission.
Normal and approved-local training remain separate. No worker capability,
ordinary application/host/global activation, limits/retry/Save authority or
Task5/parent pass is added. Controlled registry/router and composed inert tests
leave actual native/model/host/global/restart qualification pending.

### Original normal-training application cleanup and result permission

Security impact: relevant to early native/input/output retirement, generic task
adoption and unauthorized result publication. The optional private path copies
passive input before admission awaits, captures original methods/receivers and
chooses a unique original ID before dispatch. Bind one prepared normal-training
handle; do not select private approved-local sessions or trust request-supplied
purpose/proof. Missing support refuses before native issue; unknown preparation
or start retains ownership and cannot trigger a generic retry or guessed control.

Input preparation checks permission between dataset/source metadata reads,
content reads and subsequent owned staging effects. An outer helper check alone
cannot authorize the next effect after permission withdraws during an await.
New staging identity is still captured before post-await denial so positive
nonissue cleanup remains restricted to the same verified temporary directory.

Terminal status, cancellation, idle or power activity cannot authorize cleanup.
Require original execution completion, keep pending control/read/review frames
associated and preserve independent storage/result/Save rights. Recheck current
business permission around delivery, cached reads, Save/discard and subsequent
application effects; physical observation grants no business permission. Cache
an accepted storage result before a post-await denial so recovery cannot repeat
that accepted storage call. Existing storage and registration authorization
continues to own its boundary; no new transaction or external-transfer right
is inferred.

A permission denial is distinct from cleanup/IO failure: an unknown cleanup
failure keeps the existing resource monitor retrying. Positive unissued work
may clean only its existing new owned stages. The existing trusted
proved-runtime-stop continuation requires original control/read/review exit
and preserves saved references; no client boolean can invoke that continuation.

### Desktop normal-training original connection

Security impact: relevant to ordinary headed training authorization and early
resource release. Reuse the captured Desktop identity and current stored policy
for an active Workspace with Model read/write and Artifact read. Resolve one
original registry after permission checks; capture its own preparation method
and recheck its identity before delegation. The plain fixed facade grants no
generic start/read/cancel authority. Keep returned original task custody before
later business denial, including its positive nonissue fact.

The shipped worker's normal-training capability names only an implemented
protocol. Original pipeline/Future completion remains mandatory per job; terminal
data, Cancel, status, advertised capability or a synthetic test cannot replace
it. Missing/unsupported support refuses without generic retry. The unconfigured
legacy feature and separate private approved-local path are unchanged. Controlled
Desktop tests leave real native/model, global admission, restart and Task5/parent
qualification pending. No runtime limits, retry or stronger storage policy change.

Activation is limited to the five text-training families with reviewed pipeline
observations. Multimodal delegates and unknown-task diagnostics retain their
existing owner, chosen before issue using the actual normalized worker recipe.
The surviving metadata fallback must not be confused with the overwritten direct
task field. Bind each returned run to the chosen owner, Workspace and original
Desktop admission before a later permission check can deny publication. Reject
colliding IDs rather than adopting either owner's result. Fresh permission
guards every later read, Cancel, Save or discard; an uncertain original text
start can never retry through the legacy owner. Multimodal legacy completion is
not original physical proof and cannot supply a Task5 or global admission pass.
The fixed legacy Start facade rechecks stored membership/Workspace policy after
input/readiness awaits and immediately before native issue. Withdrawal during
input preparation denies dispatch. A generic refusal has no original nonissue
handle; conservative stage custody still waits for the existing trusted stop
continuation rather than manufacturing resource completion.
Controlled application/port and synthetic-file checks do not qualify actual
native stop, model/hardware behavior or host/global/restart/Task5/parent closure.

### Original background model completion aggregation

Security impact: relevant to early model-slot retirement and forged or rebound
completion facts. Accept only trusted in-process original owner methods with
captured receivers and descriptor-safe own/prototype selection. Public status,
ACK, result, permission or JSON flags are not witnesses. The group observes only
permanent synchronous cached facts; it never starts underlying observation or IO.
Registration must close and remain nonempty before all unchanged original
literal true facts can confirm it. False remains pending. Missing, throwing,
Promise, getter/Proxy, changed or reentrant facts cannot qualify a group.
After all callbacks return, recheck the entire original method set and the group
generation without another callback, so a later witness cannot replace an
earlier method before confirmation.

Retain at most 256 originals; overflow or late registration cannot evict evidence
or qualify a subset. Completed history allows no new registration or native work.
Trusted producers must enforce a refused registration before issue. This private
component has no permission, cleanup, task-discovery, native-capacity release or
restart authority. Actual producer/Root/broker binding, global admission and
native/Task5/parent qualification remain pending. Tests use inert lower tasks and
the original application session, not real models, providers or accuracy trials.

### Original Headless training invocation custody

Security impact: relevant to freeing model capacity after a start tool returns,
rebinding original jobs and mistaking saved metadata for physical proof. The
private prepared invocation snapshots passive inputs and original callbacks
before effects, checks prepared metadata/method identity before entry and runs
the original runner once. Internal attachment captures the actual original Slot
before resolver waits and acceptance; exact same-lineage replay can reuse that
retained owner. Missing in-memory custody cannot be recovered through generic
task lookup or a public task ID.

Completion observes only the original retained async cache method. Preserve its
receiver, require literal Boolean native-Promise results and use the existing
constructor/species safeguards without invoking supplied thenable hooks. Pending
invocation/observation frames and malformed, missing or uncertain facts stay
pending. A locally fenced never-entered start can establish unused work only
after its original frame exits; metadata not-started after possible entry cannot.
Historical completion survives business withdrawal but grants no data, Cancel,
Save, retry or cleanup authority. Default task-book behavior and existing Save
Promise handling stay unchanged. Actual Root/broker/global/restart/native and
Task5/parent qualification remain pending; tests use owned Core/SQLite fixtures
and inert lower training, with no model, download or accuracy test.


## Normal Desktop queued-start admission threat review

Security impact: security-relevant. Threats are interpreting queued ACK as completion, overlapping normal and assistant model work, adopting IDs/status as proof, losing route custody on denied disclosure, normalizing malformed original promises and replaying uncertain metadata. Capture original invocation methods/receiver and strict native Promise returns; publish only a passive two-field queued ACK through original business checks. Retain the exact durable lease before dispatch and the outer delivery frame through routing and disclosure. Original cleanup facts alone allow retirement. Unknown ACKs remain occupied; configured legacy workers have no unbound fallback. Default behavior and result/Save policy remain unchanged. Actual Root/global/all-producer/native/restart qualification remains pending.

The original normal-session completion cache additionally requires the entire
application start to close and positively completed application cleanup. Native
exit and a known-unused task do not bypass held or failed staged-file cleanup.
The existing terminal/result continuation, safe permission-denial cleanup or
proved runtime-stop continuation supplies that fact; intentionally retained
result output keeps its existing review/Save owner. The independent initial
queued-admission race and its failed evidence remain preserved.


## Original validation registration threat review

Security impact: security-relevant. Threats include losing the original producer across awaits, replacing registration methods, treating terminal reports or Stop ACKs as physical completion, executing policy/I/O during observation, and falling back to an unbound generic worker. Capture the original synchronous registration method and exact private owner; register before native preparation and require strict true. Malformed/throwing registration retains uncertainty. Witness reads only the original closed permanent cache, independently of later business rights. Configured unsupported native preparation denies fallback. Preserve existing current report-write/read/cancel policy and bounded ownership. Actual Root/global/all-producer/native/restart and Task5 qualification remain pending.


## Original download registration threat review

Security impact: security-relevant. Threats include producer loss across awaits, changed registration methods, status/Cancel ACK adoption, first confirmation while an imperative result pin remains open, observer I/O and generic fallback bypass. Capture the original callback and exact private owner before asynchronous preparation; require synchronous literal true. Throwing/malformed registration retains uncertainty, and replacement refuses entry. The witness reads only captured original scalar physical/closed-frame/pin state and caches the first positive fact. It performs no callback, status, task, policy or file work. Configured unsupported native preparation denies fallback. Preserve existing source verification and completion/registration/disclosure policy; actual Root/global/all-producer/native/restart and Task5 qualification remain pending.


## Original Context lifetime registration threat review

Security impact: security-relevant. Threats include false completion from status, Cancel/power events, native exit before application cleanup, unissued plans mistaken for native work, unknown preparation adopted from missing starts, callback replacement/active values and generic fallback. Capture the exact private attempt before native preparation and require a synchronous true registration. Refuse changed/throwing/malformed callbacks without native dispatch; uncertain registration remains pending. The frozen witness reads only private permanent lifecycle facts. Confirm only closed original start plus trusted original native/reconciliation/required-cleanup success, or exact locally fenced nonentry after owned cleanup. No status/ID lookup, callback, policy or I/O occurs in observation. Consumed approval metadata grants no retry. Unknown preparation/ACK/cleanup retains its original custody; accepted review output keeps its existing owner. Defaults and current business policy remain unchanged; actual Root/global/all-producer/native/restart and Task5 qualification remain pending.

## Normal Desktop queued download admission threat review

Security impact: security-relevant. Threats include parallel normal/assistant issue, changed private client or identity during native preparation, revoked result disclosure, terminal status mistaken for physical completion, unknown-issue replay and legacy fallback. Bind the exact original invocation/receiver and trusted host/client/identity/workspace. Acquire before native lookup. Recheck private lineage and stored business policy across preparation and disclosure. Capture passive bounded public activity with strict outer fields. Retain the exact lease through unknown outcome and original control/delivery/cleanup frames; no status/task-ID adoption or retry. Configured unsupported native work refuses legacy fallback. Normal controls and direct/default behavior remain. This partial private binding is not selected by Root and grants no direct/all-producer/native/restart or parent pass. Rollback disables selection while preserving retained ownership.

## Normal Managed queued download admission threat review

Security impact: security-relevant. Threats include overlapping queued and assistant model work, ambient request/organization substitution, mutable caller data, revoked disclosure or Model writes, client replacement during native preparation, early release during Start/Cancel, unknown ACK adoption and unbound fallback. Capture bounded input and authenticated actor separately. Reuse the exact original invocation/runner, fixed-organization registry and original stored-policy transaction. Acquire shared durable ownership before native preparation and keep disclosure inside its original delivery frame. Check unchanged private host/client metadata throughout original native policy checks. A changed foreground context cannot receive an ACK or redirect background Model metadata. Original pure settlement uses no ambient context, status lookup, repeated issue or business grant. Unknown preparation retains custody; configured unsupported native work denies generic fallback. Defaults, direct response and original controls remain. Production Root/global, direct admission, native-host and restart checks remain separate; disable selection on rollback and retain old work.

## Normal direct download admission threat review

Security impact: security-relevant. Threats are queued/direct overlap, mutable request/wait limits, active or malformed private results, wrong actor/Model selection, revoked or changed-context disclosure, client replacement during preparation, timeout mistaken for completion, early release during result/control frames and unbound fallback. Reuse exact original one-use invocation/runner and shared durable ownership. Capture passive request, trusted authority and pure wait limits before policy waits; retain original method/receiver and native source. Validate the bounded passive full Model/download contract with fixed refusal, preserve current original policy and guarded registration, and fence final disclosure. Original physical/cache and wait/control/result closure alone supply retirement; caller return, status and stored result do not. Unknown preparation/ACK/cleanup retains custody; configured unsupported native work refuses legacy fallback. Preserve authorized full versus redacted public data, defaults and normal controls. Disable private selection on rollback without discarding old work. No Root/global, other-family, native-host, restart or parent pass is granted.

## Original normal Context invocation threat delta

Security impact: security-relevant. Protect original actor/workspace, source/manual text, model/database/output custody and exclusive capacity against repeated or redirected invocation, active/proxy/cyclic/oversized input, changed original methods, missing preparation, lost ACK and failed cleanup. Copy fixed-schema ordinary input before any wait, with the canonical Context manual-content limits and a bounded passive envelope. Keep one-use invocation and original source/receiver identity. Attach original cached settlement before preparation; require the prepared runtime seam and refuse generic fallback. Existing scoped permission checks, read/control/reconcile frames, physical retirement and required owned staging cleanup remain authoritative. Review and Save are separate business operations. Rollback disables private selection without discarding held work. Normal host binding, Root/global selection, actual native/host execution, restart and parent qualification remain pending.

## Normal Context generation admission threat review

Security impact: security-relevant. Threats are competing model work before staging, mutable actor/request/configuration across awaits, substituted native preparers, wrong organization/workspace policy, disclosure after withdrawal, discarded prepared handles, lost native ACK, caller/status-as-completion and failed cleanup. Reuse shared durable original delivery plus the qualified original Context invocation and reconciler. Capture trusted request/actor and original source before awaits, bind original async context, require matching active workspace/organization and current existing policy, and fence native preparation and outward disclosure. A private normal-start async frame preserves the original authoritative organization/principal. The original lease and native admission recheck it across acquisition/preparation/policy waits; method identity alone does not establish current actor identity. Native checks compare actor identity, not later request IDs. Known refusal before native preparation inside this private required-original invocation closes unused staging without a generic fallback. A prepared handle remains with the original consumer after withdrawal; native admission refuses use and original unused/physical/cleanup evidence governs retirement. Normal controls and reviewed Save remain separate; unknown outcomes retain capacity and no generic fallback is selected in configured mode. Default composition is unchanged. Rollback disables selection without discarding original work. Root/global, other-family, actual native/host/provider, restart and parent qualification remain pending.

## Original Context operation invocation threat delta

Security impact: security-relevant. Protect exact private source/query inputs, model/native lifetime, staged bytes and capacity from active/mutable inputs, repeated or replaced operations, forged lifecycle arguments, metadata-as-completion, unknown ACK and cleanup failure. Private fixed typed source/archive/query capabilities copy bounded passive data and bytes before waits, preserve the 4,000-character query bound, pin original preparation and invoke the existing tracked operation once. Use native typed-array identity/length/copy functions instead of caller prototype/iterator hooks. Public operation methods never accept the private lifetime as an extra argument. Both original external witness and private cached observation wait for closed invocation/foreground/reconcile/control and known native/unused plus owned cleanup facts; unknowns remain retained. No serialized capability, scope right, generic fallback, new model or runtime policy is added. Default/admitted issue/accept/duplicate behavior remains. Rollback disables private selection without discarding held work. Application/normal host binding, complete operation family, Root/global, actual native/model/host, restart and parent qualification remain pending.

## Original Context browser application threat delta

Security impact: security-relevant. Protect actor/workspace, private source/query/results, original model/input custody and capacity from mutable commands/context, port/runner substitution, unknown factory/capability responses, active then/cache facts and premature reply completion. Prepare one-use normalized source/archive/query calls without I/O; capture only known dependency data descriptors and original native factory identity. Reuse the actual normal browser policy in a request-scoped instance with one fixed runtime facade; do not copy or replace approved-query state. Pin the exact original child invoke/cache receiver before use, allow only one native child, retain closed application plus original physical/control/cleanup evidence, and distinguish known non-entry from uncertainty. Native-Promise observations avoid caller then/constructor hooks; cached completion performs no business I/O. Keep errors fixed and private data out of logs. Existing authorization remains authoritative and no data label grants rights. Rollback disables selection without discarding held work. Normal host operation binding, complete family, Root/global, actual native/model/host, restart and parent remain pending.

## Normal Context operation admission

Security-relevant: private artifact/query data, tenant authority and original native/input lifetime are protected. Fixed private host configuration and captured original application calls acquire shared capacity before reads. Actor/configuration and active-workspace policy renew at native preparation/Start/read and response; a change cannot silently switch actor or disclose stale results. Known local refusal before the original preparer is non-entry; unknown original outcomes retain capacity. Returned original handles remain available for unused/physical cleanup. Passive Context-specific result capture rejects active data without reducing valid topic/query bounds. Raw approved-query state, default paths and existing controls remain. Focused memory/SQLite normal-host tests use synthetic native handles and owned temporary files. Root/global, actual native/retrieval/host, restart and parent qualification remain pending.

Configured normal rebuild requires the actual generation admission selected at composition, with the same host and durable admission service still selected. Missing, replaced, late-added or mismatched generation binding refuses before inspection. An option reader alone cannot upgrade a raw generation owner. After inspection retires, original generation still performs its own current-authority checks and fresh shared acquisition; there is no raw fallback. Independently selected queries and inspections remain available.

## Supported training and validation surface verification

Security-relevant verification preserves current model/dataset rights, exact original task/native/driver/result lifetime and same-work controls. Focused existing original-owner and Desktop composition cases retain shared capacity through unknown ACK, pending controls and required cleanup; original result review and separate Save do not derive authority from a task id. Managed headless original invocation registration remains separately covered. The current Managed Root has no ordinary training/validation producer; real registration regressions prevent claiming an unbound normal route. No new endpoint, credential, permission, resource guard, model run or storage policy is introduced. Root/global activation, actual native/installed training/validation, restart and parent qualification remain pending.

## Original conversation source capture

Security-relevant: private text/history, exact source/model association, dispatch permission and original native/device/model lifetime. Fixed passive bounded capture and the existing application validator reject active/proxy/extra/mismatched data without I/O. Original permission receivers and methods are pinned; unknown/active permission returns deny without then/constructor hooks. Original registration precedes lookup; false nonentry differs from unknown registration/preparation. One-use invocation requires original prepared custody, counts the outer source plus native/control/reconcile frames and releases only cached physical/unused facts. Private text is transient and not a witness, task record or diagnostic. Default behavior remains; unknown native/cached proof stays held. Normal/lazy host admission, complete family, Root/global, actual native/model/host, restart and parent qualification remain pending.


## Normal conversation entry threat review

Protected assets are transient private text/replies, current actor/workspace/session/release authority, and original native/control lifetime. Only trusted composition selects normal admission. Reserve the existing durable lane before lazy resolution, the original factory, Model lookup or native preparation. Capture passive protected data and exact method references without invoking input hooks. The required host check reuses current permissions using metadata only; intersect any original delegated fence. Renew it before native Start/read and before disclosure. Actor, configuration or source drift refuses entry/output. Published session closure cannot discard its persistent original owner.

Unknown resolver/factory/cache outcomes retain the original lease; never fall back to public invocation or infer retirement from status, task ID, ACK or a delivered reply. Only the retained original pure cache and closed outer frame retire it. Explicit original no-entry is distinct from a thrown/async/malformed factory. Reconstruct fixed outcomes before async return so a result thenable cannot run. Focused tests cover in-memory/SQLite application Submit, busy refusal, lazy capture, authority withdrawal, held replies, closed published sessions, unknown factories, active hooks and original native/control retirement. Default/headless paths remain separate. Actual native-host, Root-wide selection, restart and parent qualification remain pending; this source-level family result supplies none of those passes.

Save/replay qualification requires current authority through response recording. Separately withdraw the client before completion and require the existing refusal with no saved assistant response or second dispatch. The earlier fixture expectation of a saved reply after withdrawal is superseded as a test expectation, not by relaxing product authorization. Original custody still persists independently until its own completion proof.


## Original vision Trainer observations

Vision classification, detection and segmentation reuse the ordinary original-driver scope around their actual Trainer construction, captured train method, returned result and metrics/checkpoint extraction. The existing single-process loader and disabled memory-sampler defaults are explicit. The driver fact stays pending through the complete helper, and failures, changed SDK/lifecycle methods or unsupported workers cannot qualify it. No scope means no driver-SDK probing and unchanged result/progress behavior.

This is one component of multimodal ownership. A driver fact is not source, device, output, original Future or whole-job closure. Those independent requirements remain. The composed vision producer below supplies the optional normal binding; diffusion still has no configured fallback. The original vision producer below composes the vision observations. Diffusion, actual native/model/host, Root-wide, restart and parent qualification remain pending. Focused software tests use inert SDK objects, not real training or quality measurements.


## Original vision processor output observations

The shared serializer keeps its existing tokenizer default. Trusted vision full-model and adapter call sites explicitly select the closed image-processor profile; this is not a transport, settings or permission flag. Unknown kinds fail before file or model effects. Original output observation retains strict tokenizer tuples and a separate bounded image-processor list. The pinned ImageProcessingMixin writer and JSON delegates must stay bound; custom auto-class export and extra upload/token arguments cannot qualify. Existing safe-model writers, stream obligations, file bounds, adapter association and separate Save rights remain.

The output fact stays pending through both original save frames and owned streams. Held or failed calls, altered delegates/aliases, wrong return containers and unknown closure remain unqualified. When no scope is active, original methods/results remain unchanged and no SDK probe runs. This component alone proves no source, device, Future, whole native or parent closure; this isolated output component does not select normal admission. The vision producer below composes the vision path and its trusted optional normal admission. Diffusion, actual native-host/model execution, Root-wide and restart qualification remain pending. Tests use inert SDK objects and tiny owned files, with no training or model-quality scoring.


## Owned multimodal input closure

Classification, detection, segmentation and diffusion getters reuse one ExitStack context for each newly opened binary input, decoded image and distinct RGB/resized copy. Captured closers run after eager tensor construction on success or failure. Segmentation masks retain their original mode. A failed close propagates and does not skip remaining closes; aliased images close once. Plain single-file Parquet rows are eagerly constructed inside an owned binary stream. Dataset directories and partition-style paths retain the original SDK path reader and row/split discovery; those legacy reads supply no stronger file or native ownership fact. Reader options remain unchanged.

The helper changes no path resolution, source permissions, artifact ownership, pixel limits or runtime budgets, and deletes no source. Tiny installed Pillow/NumPy/PyArrow fixtures preserve RGB pixels, mask indices, tensor shapes, captions and rows; injected and held failures exercise actual original file closure with inert model interfaces. No models or accuracy checks run. These program-level close paths alone establish no source identity/integrity, byte custody, Model/device/Future or whole-native proof. The vision producer below supplies vision source composition and trusted optional normal binding. Diffusion driver, actual native-host/model, Root-wide, restart and parent qualification remain pending; configured unqualified routes still deny.


## Original vision training producer

The three existing vision recipes now compose one original job through their
manifest and model loading, eager image/mask reads, Trainer, safe model and image
processor output, validation, metadata writes and final device fence. The original
outer invocation and vision delegate must both return with unchanged helper and
dataset-class bindings. All three module aliases and original constructors and
methods are pinned. Each train/eval constructor is checked at its real call
boundary; restoring a foreign alias before return cannot grant completion proof.
Each component closes before its fact freezes; the exact original Future and application staging cleanup remain independently required.
Successful results, output paths, Stop acknowledgements and Trainer return alone
do not release model capacity or grant result review or Save.

The optional source profile observes the existing local synchronous factories;
it does not authorize a path or prove model bytes or cross-process custody. The
known profile requires Transformers 4.51.3, Pillow 10.4.0 and, for Parquet reads,
PyArrow 25.0.0. Owned input streams, original decoded images and distinct copies
must close. The pinned PNG decoder's deferred closed-file marker is accepted only
with its original lifecycle, closed underlying stream and destroyed image core.
Held frames, missing reads, foreign pointers, changed methods/aliases, unknown
versions and failures keep proof unknown. Legacy Parquet directory/partition
reads preserve their original SDK path semantics and supply no stronger fact.
Original unsupported or remote calls still run once with unchanged arguments;
they cannot qualify this profile. Default calls perform no observation probing.

Qualified processor batches use the existing slow CPU input path. Bounded
passive inspection checks original Tensor/device aliases and CPU placement without
copying, moving or retaining a batch. Fast processors and other input devices need
their own qualified device scope and cannot borrow the model-only fence. Unknown,
cyclic or oversized structures remain unconfirmed; original values and default
execution stay unchanged. This restriction is not a new runtime budget or a public
setting. The model device fence still covers training on its known CPU/CUDA devices.

When trusted optional shared admission is configured, normal Desktop composition
selects the original owner for classification, detection and segmentation as well
as text. Without that configuration, vision keeps its legacy loading and result
owner so an unknown installed profile cannot strand a valid default job. Admission reserves
capacity before preparation and preserves current actor, Workspace, Model and
dataset permissions at native issue and result disclosure. Unconfigured behavior
is unchanged. Optional shared diffusion selection is composed by the complete
original producer below; unconfigured diffusion retains its legacy owner.
Root-wide activation, other producers, actual
installed/native model execution, restart and parent qualification remain pending.
Focused tests use real tiny codecs/files and inert model/Trainer interfaces; no
models, downloads, accuracy scoring or whole-software suite are involved.


## Original diffusion three-model device observation

The optional device scope has a separate closed three-model profile for the
existing diffusion text encoder, VAE and UNet. It reserves the exact tuple and
ordered distinct model references before graph callbacks. Completion calls each
captured original ModelDeviceCompletion descriptor. One failed observation does
not skip other known observers. Every original device fact must pass, and the
scope must exit before its device-only Boolean freezes. Observer/model references
are released on success or failure; no model is unloaded and no caller file is
deleted. Inactive helpers perform no SDK/device probe. The single-model profile
keeps its existing behavior and cannot be mixed with a group.

Wrong-size, aliased, replaced, rebuilt or reordered groups, duplicate/mixed calls,
reentry, foreign threads, unsupported model graphs/hooks/devices, changed finish
descriptors, synchronization errors and incomplete exits remain unknown. Tests
use inert CPU/CUDA metadata and recorded synchronization callbacks; they load no
model or real GPU and measure no model accuracy. This component does not compose
the diffusion source, manual driver, output, validation, original Future or normal
entry. Those paths, actual native/installed execution, Root/global admission,
restart and task/parent qualification remain pending. A device fact alone never
grants task completion, cleanup/retry authority, result access or quota credit.


## Original diffusion manual-loop observation

The optional original-driver scope has a separate closed manual profile for the
existing diffusion loop. It captures the original PyTorch 2.6.0+cu126 DataLoader
and AdamW before construction, then observes the actual zero-worker, unpinned,
single-process iterator and the backward, step and zero-grad calls in order.
Default shuffle, batching, loss, progress, optimizer options and max-step early
exit stay unchanged. Multiple epochs use fresh original single-process iterators.
The one SDK constructor wrapper around AdamW.step is admitted only with its
original code, globals, captured function and marker; copied metadata is not proof.

Background workers, persistent workers, prefetch, pinning, foreign samplers or
fetchers, optimizer/backward hooks, changed parameters or methods, unexpected
returns, reordered/skipped calls, nested scopes, reentry and foreign threads cannot
qualify this component. A held or failed operation stays pending. Only a completed
original loop and scope exit freeze its driver Boolean. References to iterators,
datasets, optimizer, parameters and SDK receivers are then released. Nothing is
unloaded or deleted, and no quota is credited. Inactive helpers run the original
effects exactly once without probing the driver SDK. Text and vision Trainer
observations keep their independent original profile; profiles cannot be mixed.

This is trusted-SDK control-flow observation, not isolation against arbitrary
code in the same process. Inert tests exercise the actual recipe, early stopping,
multiple epochs and failure paths without loading Torch, Diffusers or model
weights. These checks do not qualify an installed SDK/model/native host or claim
an accuracy score. Source/input and output/validation composition, original Future,
normal diffusion admission, Root/global/restart and task/parent closure remain
pending. A driver fact alone grants neither result access nor a fresh operation.
The source profile follows the installed pinned Torch optimizer and DataLoader
implementations; dependency versions and training budgets are unchanged.


## Original diffusion source and input observation

The optional source scope observes the original manifest, CLIP tokenizer/text
encoder, VAE, UNet and DDPM scheduler calls in order. One selected absolute local
reference and the original fixed subfolders are required. The closed source
profile recognizes Transformers 4.51.3 and Diffusers 0.30.0 factories, original
class aliases and bound methods. Diffusers model configurations use their original
FrozenDict shape; scheduler observation does not invent model name/path metadata.
Validated loading returns are historical, so later original LoRA injection cannot
reinterpret them. All receiver references are cleared when the scope exits.

The existing owned manifest/image lifetime and bounded passive CPU-batch observers
are shared with vision. JSON, JSONL, CSV and plain-file Parquet retain eager rows;
decoded images and copies close after CPU pixel/caption tensor construction.
Legacy directory/partition reads still work but supply no stronger input fact.
Changed factories, methods or references, wrong subfolders, unknown SDKs, foreign
or duplicate calls, held/failed inputs and custom/non-CPU batches stay unknown.
Inactive calls preserve original effects and results without SDK probing.

At the source-only checkpoint, the pipeline accepted only its composed text
and vision profiles. The complete diffusion producer below adds its own original
delegate; the source component still cannot borrow text closure.
It changes no dependency, path permission, loading option, runtime budget or data
ownership and proves no source-byte/deserializer authority. Inert factories and
tiny real input files provide component evidence, not installed Diffusers/model,
device/native, output/validation/Future, normal/Root/restart or task/parent closure.
Those original composition and separately scoped late image checks remain pending.

Source assumptions were checked against tagged
[Diffusers model loading](https://github.com/huggingface/diffusers/blob/v0.30.0/src/diffusers/models/modeling_utils.py),
[configuration](https://github.com/huggingface/diffusers/blob/v0.30.0/src/diffusers/configuration_utils.py)
and the versioned [scheduler API](https://huggingface.co/docs/diffusers/v0.30.0/en/api/schedulers/overview).
The SDK profile is an observation bound, not approval to install packages or models.


## Complete original diffusion LoRA producer

The existing diffusion recipe now composes its original outer invocation and one
diffusion delegate with ordered source calls, closed eager image/caption inputs,
zero-worker manual training, original adapter extraction/conversion, safe LoRA
output, validation, metadata and three-model device observation. Each original
scope must close before its fact freezes. The original Future and application
staging cleanup remain separate requirements. Results, Stop replies or a returned
training loop alone do not release capacity or grant result access.

The original module/helper/class bindings and actual dataset constructor are
checked before entry, including persistent or restoring alias substitutions.
Output uses the original PEFT extraction and Diffusers conversion and class-level
writer, with its original static pack/write delegates and safe-weight serializer.
Output inspection reads the original bounded child registries directly. It pins
every descendant traversal and state delegate before the actual extractor runs;
it never calls an unchecked child traversal to inspect that traversal. Original
child-container identities and entries must remain stable. Shared descendants and
empty slots retain their supported behavior. Persistent, self-restoring or late
child method substitutions and replaced/malformed registries withhold closure.
The original Diffusers adapter has no base-model reference for automatic embedding
lookup. Custom state hooks, changed adapter configuration/maps/methods, unknown
SDKs, held/failed calls and mixed profiles remain unconfirmed. Existing fallback
serialization stays compatible, but a failed primary cannot qualify output
through its fallback. Adapter configuration and metadata use owned closed IO.

Trusted optional normal Desktop admission now selects this original diffusion
owner alongside text and vision, reserving before preparation. Current actor,
Workspace, Model and dataset rights and exact result routes remain required for
read, Stop, review, Save and discard. Business-access withdrawal does not erase
physical ownership. Without optional shared admission, default legacy image jobs
keep their existing behavior. Configured admission never uses a raw unbound
fallback. Ordinary Managed training remains unavailable; no server route is added.

Focused checks use real tiny codecs/files and inert model/Torch/Diffusers/PEFT
interfaces. This qualifies the software control flow, not isolation from arbitrary
same-process code, model quality, source bytes, an installed SDK/model/native host,
Root/global/restart or parent completion. Separately scoped late image/model/native
and final roadmap checks remain pending. No model is downloaded or scored.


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


## Shared ordinary image generation

Normal Desktop and Managed image Start can use the shared durable automation
owner through trusted optional host configuration. The same original image
runtime handle passes through the router and application foreground. Queue
replies, public status and Stop acknowledgements cannot release model capacity.
The original foreground and runtime work, controls and reference cleanup must
finish. Missing configured support denies; omitting selection preserves defaults.

Start and disclosure recheck the current authoritative actor and existing
workspace write policy. Public status still uses read policy, and Stop uses write
policy. Internal completion observation can finish owned cleanup after permission
withdrawal without granting result access. Early refusal before any model/runtime
preparation can retire unused work; unknown preparation stays retained.

Both hosts reuse one normal composition and the existing task authority,
checkpoint resolver, readiness, resource bounds and finalization. The change adds
no new image tool, file/credential/provider authority, model download or cleanup
policy. It qualifies software flow through inert protocol fixtures, not malicious
same-process isolation or actual installed image/native behavior. Global Root
selection, other unfinished families, restart and parent checks remain separate;
the later headless-image scope still owns new preparation/execution/output import.


## Original Dataset model resource observations

The optional private Dataset preparation resource scope wraps the unchanged
original producer. It retains the original same-thread entry and helper bindings.
The three existing example-generation paths use the exact original local factory
and generation methods. Supported resident model setup and inference reuse the
existing device completion observer. A returned row or failed business result is
separate from actual resource completion. An open inference/frame, changed method,
custom delegate, missing entry, nested scope or unknown device cannot grant a fact.

The current source/cache-availability helper, fresh model construction and offload
have no qualified source-lifetime proof in this component. Those effects stay
unknown, including when they return a resident model or valid rows. No status,
model ID or cancellation acknowledgement fills that gap. Default unselected
recipes and model limits remain unchanged; provided-row, quality, split/output,
OCR, structured decoding, review and publication controls retain their behavior.

These are cooperative same-process software observations, not isolation from
malicious code. Worker/Future ownership, source-loading profiles, runtime/client
and normal Desktop/Managed admission, host staged-input/output cleanup, global
selection, restart, native execution and parent qualification remain separate.
The component starts no model test, adds no provider or download, grants no
permission and completes no parent task. Rollback removes optional observation.


## Original Dataset worker task ownership

The unadvertised private Dataset worker channel binds its fixed selection to the
original task, workspace, nonce, worker incarnation, record and returned Future.
It captures the existing payload and actual preparation backend before dispatch.
The original producer runs under its conservative resource scope. Completion of
that scope and the exact Future are both required. A queued Future actually
cancelled before entry can supply its distinct no-entry fact. A running Stop,
valid result, terminal row or unknown submission cannot substitute for completion.

Private read, cancel and completion requests use the existing worker authentication
and bounded duplicate-key-denying metadata reader. A replacement record/Future,
wrong family/workspace/incarnation or changed original binding refuses. The release
check repeats after asynchronous observation. Generic reads, cancellation and old
ID-only continuations cannot adopt this record; original pending custody remains
counted by queue/unload/pruning controls. Normal unselected Dataset recipes and
existing task families retain their behavior.

This component advertises no new capability or normal-client selection. Source
loading, fresh construction and offload uncertainty remain unchanged. Original
worker control evidence grants no artifact/file, review/Save, publication or user
permission. Client/runtime/registry/application/normal-host integration, staged
input/output cleanup, global selection, restart, native and parent qualification
remain separate. Tests use tiny local provided rows and inert control variations;
no model is downloaded or scored. Rollback removes only this optional channel.


## Original Dataset application ownership

Normal Dataset entry composes a private one-use application invocation with the
same durable lane and authoritative actor/host/client. Capture passive data and
original dependency/callback bindings before waits. Attach the cached original
witness before admission; require current workspace artifact rights for effects
and disclosure. Acquire before warming, source bytes and native preparation.
Preserve original controls, review/Save and approved-local non-model helpers.

A legacy provided hint is not non-model proof: document adaptation can generate
examples. Only a validated explicit no-generation plan may skip model admission.
Missing, replaced or unknown support denies without generic fallback. Logical
terminal/Stop/reply data cannot free pending original work or cleanup. Capability
advertisement supplies no physical fact. Source/resource/Future proof and result
rights remain independent. Controlled memory/SQLite/IPC/API and worker fixtures
cover busy denial, non-model compatibility, legacy adaptation, pending controls,
lost replies, authority changes and cleanup. Root-wide activation,
installed/native use, restart and parent qualification remain separate.

Current result admission survives producer settlement and later Start attempts.
Never evict it while task scopes, materialized results or pending reviews remain.
The fixed owner bound remains; capacity denial cannot restore generic fallback.
Original version finalization carries current business admission into each
artifact/documentation/metadata effect and final reply. Wait for all original
parallel reads when one fails. Known precommit compensation is separate from
business permission; entered/uncertain commits and existing-version references
preserve artifacts. A postcommit reply denial supplies no rollback authority.
Regression probes preserve both the old cached-read bypass and unguarded version
entry failures. New focused tests cover nested withdrawal, pending sibling reads,
commit acknowledgement loss, referenced-byte retention and compatible saves.

- Protect source/output bytes, original workspace/principal/task identity,
  admission, review/Save policy and required fresh staging cleanup.
- Caller navigation, mutable requests, replaced methods, cross-actor controls,
  terminal rows, cancellation replies and lost acknowledgements cannot adopt or
  release the original model-backed operation. Passive bounded copies reject
  active values; original receiver/method bindings and fresh policy guard effects
  and replies. Source bytes and descriptors detach before later metadata waits.
- Original execution, closed frames and successful required owned staging cleanup
  all precede cached settlement. Retain unknown allocation/preparation/start and
  failed cleanup. Genuine unused work cleans only its own original stage. Trusted
  original runtime-stop cleanup grants no business/result permission. Quality
  review and exact separately allowed Save retain their existing controls.
- Focused fixtures use real tiny owned source/output files and inert prepared
  runtime capabilities. Cover denial, identity, pending calls, lost replies,
  logical versus physical completion, cleanup failure/retry, detached data and
  quality review/Save. No model, provider, download or accuracy test is implied.
- Normal Desktop/Managed composition, worker advertisement, Root/global lane,
  native/restart and parent qualification remain separate. Rollback removes this
  optional application selection; it cannot enable legacy fallback for an
  admitted operation or weaken existing controls.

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


## Original Dataset runtime custody

Security-relevant: staged source/output metadata and original task, workspace,
process and result lineage cross trusted in-process runtime preparation. The
optional Dataset-only method captures passive requests before permission and
readiness waits. It retains the original receiver and method, reserves identity
before awaited handoffs, and checks current business admission around effects.
The separate Dataset tracker participates in owned recovery/exit retention;
approved-local provided-row admissions retain their existing semantics.

Duplicate IDs, inconsistent workspaces, cross-family calls, active payloads and
replaced producer methods refuse before dispatch. Only explicit healthy missing
capability can select legacy behavior. Lost acknowledgements or lower preparation
replies retain original custody. Pending frames, Stop and terminal results never
substitute for original physical completion. Original result caching survives
denied publication and legal lower metadata retirement; authorization is checked
again for delivery. Generic status/cancel/history cannot adopt the private owner.

Focused inert Foundation/registry/shared/Desktop tests cover these controls and
existing defaults, related families and approved-local paths. No arbitrary
same-process malicious-code isolation is claimed. This adds no serialized
authority, capability advertisement, normal app/Root activation, source loader
change, storage or resource policy, provider transfer, model trial or permission.
Source/loading, app staging cleanup, global/restart/native and parent evidence
remain separate. Rollback removes optional Dataset preparation, never restores
an unknown-effect fallback.


## Trusted Desktop Model Root selection

Security-relevant: the private Root profile connects current Desktop identity
and workspace policy to one original Model admission port. Copy only bounded
passive host/client metadata and bind the original method/receiver before lazy
imports. Refuse active, malformed or unknown fields and missing original
identity/platform support. Later construction-input mutation cannot redirect
normal training, validation, downloads, Context, model-backed Dataset, image or
ordinary/published conversation to another port or owner. Capture original local
actor/store selection; deny new acquisition after replacement or Root closure.
That business/readiness fence does not withhold an original owner's physical
completion observations during shutdown.

Cross-family handoff must observe the same original configured owners, including
both conversation owners and reloaded normal features. A settled first family
must not strand another family.
Capture exact method/receiver identities before publication, preserve prior
owners on reload within the existing 256 bound, and recheck every method and
registration generation after asynchronous observations. Only original native
Promise/Boolean completion can retire those original leases. False or uncertain
proof retains the original shared guard. Shutdown also waits for owned Model
retirement after original task/runtime shutdown. No observer drives cancellation,
runtime cleanup, replay, status adoption or another owner's release.

The original admission still owns live physical custody and capacity. Existing
Model services retain current stored membership/workspace authority, source
guards, Stop/result/Save and required cleanup. Capturing construction values
cannot grant a renderer, setting or environment variable selection authority.
Remaining normal families derive the original local actor through captured host
callbacks. Conversation repeats current workspace and Model/runtime-read policy
around Model lookup; original application source/approval and native dispatch
fences remain. Read-only readiness cannot authorize model work. Private headless
and result owners retain their independent original controls.
The caller keeps the original service lifecycle; the Root does not infer release
from public status or clear another host's reservation. Default omission preserves
the current normal paths.

Controlled actual SQLite Root/IPC tests cover Model, Context generation and
inspection/query, Dataset and image busy entries before original model work,
exact actor/host/client values, current permission denial, cross-family unused
retirement and withheld/late completion proof. Related original ordinary and
published conversation composition tests preserve source/control/cleanup rules.
These tests grant no default global activation, broker/Managed,
installed/native/restart or parent
qualification. Remove optional selection for rollback and retain unknown work.

## Shared host admission assembly

Security-relevant: host-wide capacity, original actor/client/organization/workspace
lineage and private platform state cross the host lifecycle boundary. Reuse the
original platform-only transactional adapter and durable admission owner. Fix
store and lifecycle callback identities before waits; reject active configuration,
changed methods, foreign stores and unsupported ownership. No public request can
select a store, clear a reservation or invent readiness.

New-work readiness and physical original custody serve different purposes.
Stopping admission or withdrawing business permission denies new calls while
allowing only the same original completed lease to retire under current physical
custody. Pending work, uncertain metadata replies and a new instance cannot earn
release from saved status. An unknown reserve or retirement is not retried. The
fixed 8 KiB state format, original metadata transactions and result permissions
remain unchanged. No credentials, payloads or physical paths enter this state.

Controlled memory/native SQLite tests cover cross-consumer competition,
readiness/business/shutdown withdrawal, held and lost acknowledgements, method
changes and reentrant callbacks. They grant no installed-host, production Root,
complete-producer, hostile-writer, recovery or parent qualification. Rollback
removes optional selection and retains every uncertain record.

## Original Dataset source and constructor observations

Security-relevant: model source/configuration, SDK/constructor identity and
resource completion cross the original Dataset loading boundary. Fixed optional
observers reserve before source effects and retain original ordered synchronous
calls, helper/SDK bindings, selected local path and eager typed results. The
availability result must belong to the exact validated cache lookup. A returned
generator must belong to the observed original constructor or original cache
selection after automatic resolution. Calls and their results alone grant no
file, provider, approval, artifact, review/Save or publication authority.

The Dataset owner separately requires source closure, original setup/device and
every inference frame, then its actual backend/Future and app cleanup. A cache
key, valid rows, status, Stop or returned graph cannot replace these facts.
Initial resident-only history remains unchanged; cold loading has a separate
source fact. Held calls, constructor/source failures, changed methods/exports,
wrong references or eager result types, incomplete/foreign/nested profiles and
unsupported SDKs withhold completion. Default calls/options/errors and existing
memory, source/path and offload guards stay intact.

Focused synthetic profiles cover cache-only availability, standard and automatic
causal/chat/text2text loading, failed/held/misbound sources and real resource-scope
composition with an existing resident model. They use no weights, downloads or
accuracy tests. Source-only constructor tests stub the resource estimate; they
do not qualify real admission or native execution. The observer trusts the pinned
dependency implementation and original same-process program, not arbitrary
malicious code. It proves no source-byte isolation. Unsupported adapter/offload,
app staging, normal hosts, global/restart/native and parent checks remain separate.
No capability advertisement or loader/storage/resource policy changes are added.


## Configured normal Managed Root admission

A private construction selection now binds supported normal Managed downloads,
Context generation and operations, model-backed Dataset preparation, images and
ordinary conversation to the original host-wide model reservation. It captures
original platform/org stores, request-context provider and method, authorizer and
method, download placement and admission service before registration waits.
Request actor capture occurs only inside the authenticated request; current
workspace/Model policy and original dispatch/disclosure fences remain mandatory.
Conflicting legacy per-family selections or missing original download/authority
wiring refuse. An absent common selection preserves legacy behavior.

Retained exact original completion receivers/methods are observed before another
family acquires and after original shutdown. Native Promise/Boolean and observer
generation checks preserve uncertainty and registration changes. No public status,
returned reply, withdrawn permission or later request can prove physical closure.
Observation performs no model work, cleanup or ownership adoption and needs no
business access. Failed or unknown work stays held. Legacy image diagnostic
clientSource is not admitted actor metadata; the original request provider alone
supplies identity. Conversation rechecks current workspace and Model access.

This qualifies configured source composition through focused inert Root/API and
original producer tests. No normal Managed training/validation or published
conversation route, new permission, runtime limit, download, storage service or
provider transfer is introduced. Broker/default global activation, restart and
actual installed/native/provider and parent qualification remain separately
pending. Removing selection cannot retire another or unknown owner.


## Approved-source download original registration

Private application preparation detaches bounded request, manifest and actor data
and retains original dependency/method/control receivers before waits. Existing
stored approval, source/placement/resource and current ModelWrite checks still
govern effects. The original body records possible native entry before its only
source call. A closed local nonentry is distinct from uncertain callback/issue
behavior. Capture an original returned handle before later host withdrawal can
discard its separate physical proof; result access remains independently denied.

Only the original closed foreground plus strict original native Promise/Boolean
cache can settle the source. Missing/altered/unsupported facts stay held; status,
metadata, refresh success and a returned Start reply grant no closure or adoption.
Cache observation starts no IO, task read/cancel, cleanup or permission renewal.
Original controls and separate reference Save remain bounded and authorized.

Selected Desktop/Managed plan owners register the exact private invocation before
effects. A missing/changed factory or non-Boolean registration acknowledgement
cannot use the legacy start. Absent selection preserves defaults. This is focused
software evidence with inert capabilities, not same-process malicious isolation,
a new public capability, live transfer or installed/native/provider qualification.
Common Root/broker activation, other producers, restart and parent evidence remain
separate. Rollback cannot clear another or uncertain original owner.


## Original approved Context creation/rebuild registration

Security impact: execution ownership, actor/tenant/source/model authorization and
completion-evidence integrity. The trusted original Context factory detaches
bounded command, context and admission data before waits, pins original methods
and state, and preserves callback receivers. Callback Promise/constructor/then
hooks and unsupported results cannot grant execution or completion. Unknown issue
or callback outcomes remain held. Current source/model and permission controls
still surround waits and original installed-only dispatch.

The same original invocation must be retained before effects. A Start reply,
terminal status, result metadata, consumed plan issue or another task ID cannot
release it. Its existing original generation witness covers preparation,
foreground, native work and required control/IO closure. Exact local nonentry
uses program-defined evidence; duplicate/invalid admission supplies no adoption
proof. Observation is cache-only and grants no business access or cleanup action.
Reviewable output retains separate review/Save custody. Selected missing,
malformed, changed, asynchronous or declined registration refuses without raw
fallback; absent selection remains compatible. This source work adds no API,
model/source authority, new runtime/security policy or same-account isolation
claim. Common Root/broker activation, query/Dataset peers, actual native/host,
restart/provider evidence and parent qualification remain separate.

## Original approved query custody

The selected query path captures original application/runtime methods, callback receivers and strict Promise/Boolean contracts, retaining the capability before effects. Unknown preparation, issue/accept, physical or cleanup facts remain uncertain; duplicate admission cannot adopt another lifetime. Query bytes and text keep existing bounded transient ownership. Completion observation is cache-only and survives access withdrawal without renewing authority or disclosing content. Absent defaults and existing authorization/source/model checks remain. Global broker wiring and actual host/native/restart evidence remain pending peers.

## Original provided-row invocation custody

Capture bounded passive command/actor/source proof and original callback/dependency methods before waits. Register the one-use actual application invocation before bytes/native effects and attach its original Dataset witness before admission waits. Keep unknown issue/contracts, duplicate identity and failed cleanup conservative; cached observation performs no status, file, policy, Stop or cleanup work. Acknowledged jobs retain fresh same-actor workspace ArtifactRead/Write and exact source/recipe checks independently of request expiry, with separate current host life. Model authority is absent. Transport client metadata remains in its causal receipt, outside the strict application actor record. Review/Save remains separate; Root/private actor bridge, actual host/native/restart/provider and parent qualification are separate.

## Original delegated conversation registration boundary

Protect prompts, private replies, original Model/session/plan authority and occupied automation capacity. Only the trusted host composition can select original registration. Copy passive bounded command/delegation/reply data, preserve original callback receivers and method identities, validate Boolean/native Promise contracts, and register before application effects and original runtime entry. The owning application foreground and exact original lower native/control facts must close before cached retirement. Unknown source, malformed callbacks or changed completion facts stay held; selected refusal cannot dispatch ordinarily. Admission, accepted business custody and outward request/key/client disclosure remain independent. Observation performs no status/read/cancel/cleanup or authorization renewal. Root assembly must retain private sources through ordinary wrappers; synthetic component evidence is not a global, installed-host, native or parent pass.

The paired route selects the private conversation frame from the authenticated registration and the original workspace scope. The private broker checks the exact host, operation and captured request before the original owner can dispatch once. In-app and unrelated Root context cannot select the frame. A current, exact reservation read can return the original handle without acquiring a lane. A different request needs the same existing shared lease and still requires the original plan, approval and dispatch checks. Once the turn is linked, preserve the owning host's existing work lifetime and check current delivery authority separately. An absent reply or failed callback cannot establish that a worker stopped. Retain private request and retry text inside the closed invocation, and publish only the existing closed result.

### Original System task accounting

Threat: a queued build/test reply, withdrawn caller or runtime status releases the
automation slot while the original work or uncertain cleanup remains. Configured
producers register a one-use original invocation before effects, attach actual
background continuations, retain original runtime capabilities before invocation
and keep unknown cleanup/protocol facts sticky. Original source/method/receiver
fences and strict passive data/native Promise checks refuse replacement and
untracked selected fallback. Caches read completion facts only and never perform
permission reads, task lookup, cleanup, cancellation or historical adoption.

Existing exact approvals, actor/client/workspace policies, native custody, limits,
publication and same-owner controls remain authoritative. The current reference
runtime's awaited metadata method completion is not model/native completion from
a status label. Focused synthetic original-owner and both-host checks do not grant
Root/global admission/restart, installed-host/native/provider or parent qualification.

### Private shared host assembly

Protected assets are the original host reservation, actor/workspace context,
source bytes and native/background cleanup, approval records and provider keys.
Only trusted composition can connect the original in-memory assembly to the same
platform store and one Root. Serialized copies, foreign stores, duplicate Root
connections, conflicting selection and drift refuse before new admission. The
assembly constructor reads no credentials or policy and starts no effects.

Roots forward original source factories and registration capabilities. Dataset and
conversation preserve original actor/permission checks without recursively
acquiring a second lane. Private metadata/non-entry proof cannot come from reply
DTOs, tool annotations or model output. Early replies and presentation loss retain
original background and cleanup; deferred runtime observation never polls a source.
Stopping admission cannot manufacture physical retirement or recover old records.

Focused tests cover inert construction, same original port and store, competing
owners, malformed passive inputs, selection/actor replacement, original factory
failure, no recursive acquisition, original cleanup and shutdown. They use synthetic
provider/native services. Public activation, installed/native/provider and broad
cross-client/restart and final qualification remain pending. Rollback omits the
selection; selected missing support must never restore untracked execution.

Normal-to-chat handoff must use the Root's pinned original cache-only retirement observer on the common admission port. Missing, changed, rejected, synchronous, thenable or non-Boolean support cannot grant new admission. An early reply or false cache cannot clear an occupied original slot. The original coordinator remains authoritative, including while a normal Start is in its own pre-acquisition frame.

Capture the caller's exact passive owner fields and original current method/receiver before the Root sweep can await. A field or callback substitution refuses acquisition. Capture the connected Root selector fence and original Root current guard separately; stale selection, identity or source must deny before and after the wait. Original physical lease retirement remains independent. Focused tests cover all six owner fields, current-method replacement, Root selection changes before/during the wait, actual Desktop identity change and Managed selection change.

The two fixed headless read producers register their own original I/O lifetime
before executing the existing read pipeline. Their genuine source Promise closes
only that participant. It supplies no model/task completion, permission or result
acceptance; nested original native owners remain conjunctive. Reentry before
registration, declined or replaced capture, unsupported thenables, own Promise
hooks and synchronous source throws cannot manufacture closure. Source failures
use fixed public diagnostics. Existing actor, workspace, role, grant and result
validation stay in the original read handlers. Rollback omits private selection;
selected missing registration must not restore an untracked read path. Focused
source evidence does not qualify public two-chat admission, installed hosts,
native recovery, providers or the parent roadmap.

An external-client owner pins trusted host/client/organization/principal/workspace
lineage, original methods and caller controls before admission waits. It invokes
only the existing finite broker through the original source scope. Reentrant
callbacks cannot issue another call during acquisition, I/O, retirement or final
output checks. A known unused reservation can retire through its acknowledged
original; an unsupported call Promise cannot be treated as unused. Background
work and uncertain acknowledgements retain original custody and close new calls.
Retirement observers perform no task discovery, cancellation, replay or permission
grant, and concurrent/reentrant observation cannot join its own pending callback.
The actual in-app controller must receive busy before any provider call while an
external native owner is held. Public activation, same-owner business controls
and whole-host recovery remain separate qualification boundaries.

The bound client copies bounded tool input before liveness callbacks can change
it, and rejects explicit host/workspace values outside its trusted owner. The
fixed shared finite adapter records actual forward entry in a private async
context. Only an original call that never entered a source can use its nonentry
fence. Install that context before liveness callbacks, which can reenter the
broker. Nested calls share the marker, so neither pre-validation reentry nor a
nested validation failure can hide an original source. Entered sources without
original witnesses stay unknown.
Existing handlers still authorize opaque target records and all business effects.

Private external-client admission, call and retirement observations box fulfilled
data before another Promise resolves. Validate the original value only after that
fixed private handoff; a late own `then` accessor on already fulfilled malformed
data must not run. Unsupported results remain uncertain. These negative checks
exercise injected internal protocol records, not an externally writable result
channel in the current frozen producers.

### Closed external-client handoff

Security-relevant: a closed chat can retain the shared host lane after background
work. Its fixed private notification retains only that actual original client's
observer, with one reference for the existing single lane. Keep the call fence
through notification. Another client, changed method, active accessor, unsupported
Promise or non-Boolean result cannot replace or discard that original. Concurrent
and self-reentrant observations return false without joining their own callback.
Validate fulfilled values before returning through Promise resolution.

The registry never writes capacity, invents completion, reads task status, adopts
rows or grants permission. Only the same original client and durable owner can
retire the reservation; the prospective caller's pinned authority is checked
again after observation. Unknown work stays occupied. Normal UI outer delivery
remains with its existing Root owner, even after its inner lease call ends.
Focused stopped-chat and normal-delivery tests use the actual finite broker,
read producers and original admission with inert native witnesses. Historical
support references retain all earlier records and never qualify current source
or the parent task. This external-client evidence does not qualify in-app
closed-turn handoff or the other task/host/provider boundaries.

### Original in-app retained-custody signal

Security-relevant: in-app source lifetime and shared host capacity cross a fixed
private notification. Only the actual bounded producer can signal its acknowledged
unretired lease. Busy, completed/retired or unacknowledged turns supply no owned
reservation; an uncertain public reply cannot register one. Pin an own passive
synchronous function and receiver before waits. Reject proxy/getter/inherited,
unsupported-depth or asynchronous selection; changed, declined or unsupported
acknowledgements keep original uncertainty and cannot be retried as new work.

Keep the existing source pending fence through notification and the actual
prepared boundary submission fence through delivery. Late background return after
public interruption remains original work. The observer returns only original
settlement and never a key, provider payload or permission. Old key/business
revocation cannot erase physical custody; prospective callers still repeat their
current authority after shared observation. The registry writes no capacity or
native witness, and normal UI outer delivery remains unchanged. Focused actual
provider-protocol/approval/broker/admission fixtures are synthetic, not paid
provider or model-quality evidence. Same-owner controls, public/normal/restart,
actual host/native/provider and parent qualification remain separate.

### Original task-control scheduling boundary

The protected asset is the original single automation reservation and its exact
source/task authority. Controls use only the acknowledged dispatched original's
fixed own method, with fresh current caller authority. A public ID, reply,
cancellation ACK, different client or unknown issue cannot substitute a source.
The coordinator fences controls before callbacks and serializes them against
other controls, business calls and retirement. It writes no new issued intent.
Unsupported original returns, rejection or source substitution preserve uncertain
custody; passive result boxing avoids then-hook execution. Withdrawal suppresses
private output. A control ACK never supplies independent task/native completion.
Existing source parsers and exact resource/business checks remain mandatory;
this scheduling component does not activate their pending host/chat adapters.
Rollback disables the optional continuation while preserving occupied custody.

### Finite task-control dispatch and IO

A public tool may multiplex source previews, new starts and existing-task reads.
The constructor-bound actual forward therefore gates parsed operations, not tool
names or hints. Bind only the original dispatched approved step and require its
host/workspace/fingerprint/step (and exact cancellation revision). Task-ID-only
lookup is not admitted on this continuation. Existing Root current client/actor,
resource ownership, permission and result-disclosure checks remain authoritative.
No request/reply or forwarding wrapper grants native completion or permission.

The separate control-only frame can account for actual original read IO but
cannot register another model. Attach it before business callbacks and retain it
if IO outlives the reply. Another control and physical settlement must wait for
that original IO proof. Known pre-entry malformed input refuses without corrupting
task custody; unknown source/IO retains it. No transient query is retained in the
binding. Rollback disables controls while preserving occupied original work.
Actual client activation and source/host/provider qualification remain pending.

The restricted lineage spans the whole control continuation, including caller
preflight and pending-IO observation. Its private preparation is one-use; nested
preparation is refused before argument hooks or effects. The installed forward
gate requires the exact primary control frame and consumes its one dispatch
before Root callbacks. Direct broker reentry cannot start work, repeat a control
or create an untracked read frame. Original read IO still needs its own proof.

### Shared chat control consumers

Security-relevant: task controls can disclose job data or request cancellation.
Preserve the exact acknowledged original lease/source method and receiver through
both clients. Keep original host/actor/client/organization/workspace lineage and
fresh caller checks. In-app current task authority is independent of the old
provider credential/transfer/presentation lifetime; it cannot renew those grants.
No new preparation, acquire/issue, provider/key call, replay or task-ID adoption
is allowed. Original Root business/resource and publication checks remain in
force. Retired uncertain clients/sessions cannot reopen their start protocol.

Attach the actual Root foreground return before entry as a private original IO
participant. Only supported native-Promise closure can satisfy it, independently
of every registered control IO and original native/background task. Never treat
a status, cancellation ACK or this foreground fact as native completion. Whole
consumer/boundary/durable fences prevent reentry and retirement during control.
Use passive bounded result copies and boxed fulfilled data; refuse active or
substituted methods and suppress withdrawn output. Unsupported original control
returns remain occupied. Rollback removes optional control selection without
freeing uncertain work. Controlled two-host System fixtures prove this source
composition only; installed/public/provider/native and parent gaps stay separate.

Conversation status uses only the exact original saved turn. Its descriptive
routing restriction comes from the first canonical approved-turn request and
that exact Root's supported raw Promise/closed passive ACK, with fresh unchanged
original async registration before the ACK. Never select a turn from caller data,
a later status, replay-only response or an unrelated preexisting participant.
Compound/nested dispatch invalidates the selection permanently; a late outer ACK
cannot restore it. Unknown, active or substituted returns leave controls denied.
The ACK grants no authority or settlement: original current resource/business
checks, whole read IO and independent original physical completion still govern.

Decode that ACK before returning it to catalog serialization, including on
refusal. Only copied closed contract fields may escape; getters, proxies and
serialization hooks cannot run through the raw original result. Exact original
Dataset status and cached completion reads repeat their business fence and use
the original task reader, never generic lookup by public task ID. Permission loss
suppresses disclosure without pretending that pending IO or native work stopped.

Cross-family exclusion includes ordinary app model work and both chat clients on
the original host coordinator. A busy diagnostic requires its exact closed,
acknowledged busy record and current caller authority after the wait. It carries
no owner, organization, task or model details. Malformed, lost, uncertain and
withdrawn results cannot be relabeled busy. Known non-entry grants no task
control, permission renewal, native closure or automatic retry. Existing prepared
app sessions still close after refusal; a fresh preparation repeats all checks.
Retain unknown original Start and pending manual read IO even when another family
is ready or the original native work has closed. Restart and installed-host proof
remain separate; controlled fixtures do not supply them.

The in-app admission consumer validates the complete passive record before
interpreting non-entry. Capture required original lease methods without running
accessors or function properties, pin them across waits, and require supported
native-Promise call and retirement results. Reject extra/active fields and
unknown return kinds. Unsupported original protocol leaves custody unbound and
cannot become safe non-entry, physical closure or permission to prepare again.
Focused regressions include valid class adapters, changed methods and malformed
admission, call and retirement returns. This keeps the existing policy and limits;
it does not qualify restart, installed-host or actual provider behavior.

Restart-custody feature verification protects saved ownership and private output
against interruption, unknown acknowledgement and cross-host owner adoption.
Use the existing bounded platform record and original transaction/capability
owners. Both consumers retain physical work through Stop and trusted admission
shutdown; whole delivery closure remains independent. A fixed hidden owned test
writer exits with reserved, issued or unconfirmed state and the fresh host must
refuse repeat/adoption. Corrupt and closed stores refuse without repair or private
diagnostic disclosure. Only new test-owned profiles are removed after handles
close. No unknown process/file adoption, recovery policy, model loading or
installed-host/provider qualification is supplied by these feature tests.

In-app request components treat IDs and display state as correlation, never authority. Host-derived original frame/document, actor/organization/workspace and current stored permission must precede source entry and publication. Keys, raw provider bodies, protected source and exceptions stay private. A shared prepared source cannot serve a second caller. Conflicting turn IDs, stale decisions, unsupported outcomes and changed owners refuse without repeat effects. App approval display cannot replace the original review commit. Async-local routing keeps app and external caller paths distinct while preserving the original coordinator/broker. Production refuses test fetch overrides. Adapter closure ends delivery only; original Stop and physical/IO proof remain separate. These component checks do not qualify default Root activation or actual providers.

### Desktop app-chat document and Root binding

Protected assets include app provider keys, private workspace results, stored
approval records and accepted native work. The untrusted boundary is the
renderer/model request. Only main resolves the original owned trusted frame and
document; the private Root supplies the actor, organization, workspace policy,
protected key owner and original handlers. Public identifiers mint no authority.

Blur, hide and minimize do not cancel accepted work. Focused/visible current
window checks still fence human decisions. Navigation, destruction and renderer
loss retire document authority; a new document cannot adopt prior sessions.
Eight bounded original child ledgers retain uncertain work. Stop cannot free a
slot until its original observer confirms settlement. Shutdown reports unknown
closure rather than reopening admission.

Private forwarding rechecks authority around awaits and retains original result
publication. Missing or repeated publication callbacks, lost delivery and revoked
policy withhold output without replaying a mutation. Actual Root tests use original
SQLite and protected synthetic keys, reach the original sharing review without
approving provider transfer, and preserve legacy separate roles. Default/global
activation, installed hosts, actual providers and remaining UI qualify separately.

## Managed app assistant document and decision boundary

Protected assets include provider keys, private chat document proof, organization
data, approval records and unsettled original operations. Only original verified
browser credentials and fresh stored policy can bind a document. Reject foreign
Origin, malformed or oversized raw input, body-supplied authority, other
credentials/workspaces, stale method owners and withdrawn decision delivery.
Keep document proof out of model-visible content through the original protected
content screens. A sibling request cannot repair a withdrawn decision.
App approval discovery uses stable original callbacks and current private owners;
it never creates an external grant. Focused controlled tests cover these paths,
the original server composition and closure. Real provider and full host journeys
remain separate pending qualification; these local checks grant no publication.

## In-app drawer presentation and delivery

Protect private drafts, document proof, credentials, exact sharing/plan choices
and accepted work. Treat provider text, replies, stale views and replaced client
methods as untrusted. Keep model output as text, validate finite DTOs and exact
workspace/session/host/revision, and keep HTTP proof only in its original private
client header. Use original secure fetch/IPC and current backend permissions.
Unknown opens retain bounded reservations; unknown mutations are not replayed.

Trusted user controls display host-derived data transfers, destinations, tool
availability, resource limits and expiry. They reuse the existing modal and plan
popup/chat owners. Changed/expired requests cannot decide. Closing presentation
cannot release a native reservation; original backend custody remains intact.
Use bounded transient history, quiet scoped notifications and document-retirement
cleanup without recording private bodies or keys. Focused tests cover stale and
foreign replies, input/output bounds, spoofed text, races, both shells and local
cleanup. They do not claim live-provider, installed-host or final qualification.

## Original assistant task projection

Protect task custody, result metadata and current app caller/workspace identity.
Capture task selectors only from actual original Root acknowledgments. Reject
replayed or foreign ACKs, source/method substitution, stale revisions, nested
active objects and renderer-selected tool names. Bound the list to 32 finite
observations and expose numeric review facts without paths, prompts or payloads.
Keep provider Stop/key expiry separate from current business task authority.
Fresh Root resource authorization still gates every status, Stop and review.

A terminal state or percentage cannot release native work. Only positive
original session retirement can select a fresh exact-task metadata read. The
same original broker and read-lifetime adapter register real Root IO before
entry. Retain every additional participant and late IO through owner withdrawal;
empty or changed sources stay unqualified. Busy/unknown originals cannot use
history as a bypass. Unknown Stop is never replayed, result metadata cannot
grant Save/publication, and retry creates only a user-editable approval draft.
Focused controlled tests do not establish actual native, provider or host passes.

Retain the same bounded live app document/caller after chat Stop and native
completion so a status read does not silently replace its owner. Explicit Open
still requires original settlement before replacing a stopped chat session.
Document loss retains its original cleanup duty. A fresh Managed Open without
proof may reclaim only stopped, positively settled old slots; malformed, missing
or foreign status proof cannot trigger reclamation. A new Desktop document also
retains positive original-cleanup requirements. Current permissions remain
mandatory, and the eight-slot/source-identity limits are unchanged.

An unauthorized fresh Open must not consume stopped-live history as a side
effect of admission. Both layers require fresh original requesting workspace and
provider-use authorization after observing physical closure, then recheck source,
identity and request generation before reclamation. Denial during policy/native
waits, read reentry or a newly opened/stopped session preserves the old owner.
Actual withdrawn-owner cleanup remains independent of business authorization.

### Fixed plan foreground custody

Protected boundary: a model's plan reply must not manufacture native completion
or permit another automation while original work remains active. The trusted
plan factory wraps only its two fixed original metadata and approved-step
methods. Both receive the same registration captured for native plan producers.
Registration must return literal true before source entry. Missing selection
preserves the ordinary path; a changed, declined, asynchronous or malformed
selected registration cannot fall back to untracked execution. Unsupported
Promises and reentry do not establish closure.

The wrapper returns the original result and publication callback unchanged. Its
foreground participant is conjunctive with every separately retained native
participant. The surrounding original frame also owns pending publication. No
live permission, credential, currentness or physical-settlement result is cached.
Focused checks retain original forwarding and native-owner denial suites, held
source/publication cases and the actual default Desktop Root submit/status path.
They use controlled provider replies and grant no native execution, installed
host, real-provider or roadmap pass. Rollback must retain refusal on unknown
ownership; it cannot credit an empty frame or bypass source registration.

### System control foreground custody

A completed task record cannot supply physical closure for a new report read.
The fixed Desktop System-test read/cancel and System-build cancellation methods
register their exact current foreground source before entry, using the same
constructor-captured registrar as native producers. Refused or changed selected
registration cannot fall back to an ordinary call. Absent selection preserves
ordinary public behavior. Keep the generic primitive private and preserve the
original result and both publication hooks without cloning or substitution.

Old active-job control tracking remains with its original native owner. It
neither replaces the new request's participant nor grants authority to read a
historical task. Fresh grants, resource policy, revocation and original locked
publication remain required. Foreground completion, cancellation acknowledgement
and report contents cannot settle separate native or publication work. Focused
tests cover completed original reports through the actual app forwarder/current
broker frame, registration denial, exact hook identity and held native/publication
work. These component checks supply no installed-host, provider or roadmap pass.

### Shutdown refusal diagnostics

The private app-document owner retains an original completion before admitted
resolver or request callbacks run. Desktop closes admission and Stops sessions
before waiting for that finite set, using the existing five-second conversation
drain convention. Reentrant callbacks cannot hide a request from that wait. Closed
requests are refused, late results stay denied, and a timeout preserves original
IO custody. Rejected tracking fails the drain. There is no automatic action retry,
adoption, process termination or deletion. Normal live physical observations stay
snapshots to avoid shared-admission self-dependency. The unchanged original
physical observer must independently pass after IO drains; metadata, logs and
timeout expiry cannot supply that proof. Rollback restores conservative shutdown
refusal and preserves all prior evidence. Actual installed cleanup remains pending
until its own source-bound journey passes.

Desktop cleanup diagnostics use only fixed source-selected stage labels through
the original logging port. Original connector, System, runtime, conversation,
Model, app and audit failures remain in the same AggregateError and cannot skip
later drains. Main separately reports a returned background call and a failed
platform-store close; either failure can hold application exit. No error object,
message, cause, stack, key, identifier, path or private payload is logged.

The trusted main shutdown helper receives the existing Root logging port, with
no new request field, model-selected callback or action authority. Logging failure
cannot change original error propagation, best-effort catches or persistence
ordering. No marker proves process exit, handle closure or profile removal.
Actual installed cleanup remains separately qualified; rollback removes only
diagnostic emission and cannot weaken any original shutdown check.

## Normal Managed activation

The trusted server entry point selects the original shared assembly over its
owned platform store. Organization identity remains request-local; construction
must not resolve a tenant from ambient context. The original Root supplies the
protected organization key owner and current permission checks. Refuse proxy and competing assembly selections. Same-store and concrete
organization partitions select only the original base host. An incomplete or
unsupported protected profile retains base-host features without enabling chat.
The unused external-controller entry has no credentials and denies dispatch.
Preserve exact browser/document proofs, original policy, one-at-a-time admission
and every original physical retirement observer. Queue acceptance does not prove
that a provider turn ran: test the final busy outcome while another owner holds
the original lane. Component evidence grants no browser, provider or parent pass.

## Original model cancellation request lifetime

The original download and training cancellation entry points register their own
foreground request before parsing, current grants, authorization or task reads.
The selected shared frame refuses source entry when registration is declined or
uncertain. Without a selected profile the original source stays unchanged.
Only its original Promise proves that request closed. Cancellation acceptance,
chat Stop or caller withdrawal cannot retire a separately held native task.
Current permissions, task ownership and original physical observers remain.
Focused component evidence does not qualify a native model or parent roadmap.

## Original in-app file-preview lifetime

The private app adapters register fixed local/provider preview I/O before their
captured source callbacks. They retain the original result and publication hook.
The original forward frame also waits for publication. Caller withdrawal,
expired selection and denied permission still prevent delivery. A read or a
published preview cannot retire separately held native work. No capture keeps
the existing source behavior; declined or unsupported capture prevents entry.
Desktop threads this profile only into its app adapter. Managed threads the
same Root-owned capture into its private app forwarder. External routes retain
their original separate composition. No request field selects this capability.
Component evidence grants no import, provider transfer, native or parent pass.

## Managed assistant request owners

Normal supported Managed startup keeps the original external request facade and
ordinary model admission. Private app reads and plans use separate, fixed
Root-owned facades with original invocation capture. An app plan does not need
an external plan-client identifier. This creates no external role or permission.
Both original plan owners remain in shutdown accounting. Current organization,
workspace, approval, publication and native ownership checks stay authoritative.
External discovery still requires the original current request context; a private
app read cannot enter outside its original invocation frame.

## Original Managed plan requests and shared training book

The fixed Managed plan metadata, step and System task-control methods retain
their actual foreground I/O before source entry. Their argument tuples, closed
results and original publication hooks remain intact. Public/unselected sources
keep their original behavior. A control reply cannot retire separate native work.
Both fixed Managed facades use one constructor-owned original training book and
its existing aggregate 256-entry limit. Private reads select the matching facade.
Only factory-original books are accepted; unknown, copied or rebound proof cannot
supply ownership. Unsupported profiles keep training unavailable.

## Neutral input schema boundary

Structured question text and answers are private untrusted data. Protect the
original client/session/turn/workspace, question revision and permission boundary
against substitution, malformed objects, stale replies, oversize forms, unsafe
defaults and answers presented as approval. The pure Headless codecs require
exact original context, a current owner-supplied clock and remaining deadline,
closed field kinds, finite numeric rules, bounded choices and actual serialized
UTF8 byte limits. Descriptor-based copying refuses accessors, unknown fields,
cycles and non-passive objects. Accepted nested data is detached and frozen.
Node ingress must separately refuse proxies before pure reflection.

Required answers are explicit; defaults never silently approve or submit them.
Opaque resource choices require the original owner's authorized inventory.
Approval references contain only exact existing record coordinates and cannot
accept ordinary values as permission. Question cancellation grants no task Stop,
revocation or physical-settlement proof. Existing application authorization,
original approval channels, output projection and native ownership still apply.

Explicit credential-entry fields, obvious credential requests and known credential
representations refuse. Semantic detection of all secrets or covert instructions
is not possible here. Trusted question creation must use approved purposes and
keep secret setup in secure Settings; answers must not enter general diagnostics
or storage. Whole contract tests cover all supported controls, context changes,
expiry, field/default errors, aggregate limits and inert malformed data. This
schema alone enables no UI, A2UI execution, transport, retention or provider call.
Rollback removes unused schemas; original authority remains unchanged.

## Original question ownership

The private application owner captures exact original actor/document/turn facts,
the opaque original key and currentness method. Wire and model proposals supply
neither those facts nor expiry, revision or approval decisions. Descriptor-based
Node inspection refuses nested proxies before reflecting on their properties.
Unknown, excessive, cyclic and accessor-bearing proposals are withheld. A failed
replacement keeps the earlier valid question; accepted questions are detached
and immutable through the neutral codec.

Bound retention to eight original owners with one current question each. Recheck
captured identity, callbacks, monotonic clock observations and the original
deadline before publication or delivery. Fenced synchronous reentry cannot
overwrite a withdrawn owner or publish after shutdown. Reject aliases of an
active turn and retire old keys. Expiry or close erases presentation state only;
it cannot settle native work or release the original automation lease.

The host must authorize each entry/delivery and resolve authorized resource
choices. The private owner is not authentication or proof of a human answer.
Only its original trusted capability can submit a closed answer/cancel DTO.
Validate the full original context/revision, current fields and deadline before
recording or delivery. At most32 volatile reply records per original turn retain
immutable originals for exact decoded JSON replay. Conflicts and stale or foreign
submissions refuse. Capacity refuses new publication without discarding earlier
history. Public-style reads expose question/status only; private result reads
revalidate the complete exact target and currentness. No answer/cancellation can
approve, revoke, disclose to a provider or settle native work.

No general answer log, persistent retention, provider, timer, renderer or public
host is enabled. Withdrawal clears private replies without touching accepted
backend custody. Whole owner tests cover publication, answer/replay/conflict,
private reads, revisions, scope mutation, capacity, bad clocks/IDs, reentry,
hostile objects and withdrawal. Actual app authentication, human channel proof,
outbound consent and original broker continuation remain pending. Rollback
disables the unselected owner while preserving original permissions/custody.

## App question transport boundary

Threats include foreign document/session answers, changed callers or source
methods during IO, stale targets, replay conflicts, nested active payloads,
private answer disclosure and false completion of a still-running original task.
The app reuses the authenticated document/current-frame path and fresh current
actor, organization, workspace and publication permission. The original question
owner enforces actual fields, currentness and expiry. The app further correlates
host, workspace, client, session and turn before invoking captured paired source
methods. Unknown or replaced capabilities refuse; they cannot choose another
owner or executor. Direct private app ingress and both Node transports reject
nested active question fields before browser-neutral reflection.

Receipts expose only exact target/status. They are response-local, values-free
and not human, permission, outbound consent or native settlement evidence.
Historical replay cannot clear a newer pending question. Held source calls remain
counted across shutdown/withdrawal; Stop clears presentation without certifying
cleanup. Ordinary chat remains bounded by its original larger text ceilings.
Whole related tests include actual application/question owners behind trusted
synthetic source fixtures and normal HTTP/IPC adapters, plus denial/failure paths.

Production broker question creation and original wait/resume/deadline binding,
trusted human submission controls, drawer/A2UI and actual host workflows remain
pending in their own tasks. This seam adds no credential lookup, provider call,
storage, model download, new lease or permission policy. Rollback disables the
optional unselected source pair while retaining original guards and custody.

## Drawer question controls

Threats include untrusted labels/defaults, arbitrary UI actions, secret entry,
private answers leaking into transcripts/logs, stale displayed requests, changed
workspace/connection across waits and repeated answers after lost delivery.
The neutral presentation reader bounds the data before fixed native controls
render it as text. Data cannot select HTML, URLs, functions, approval decisions or
provider calls. Known credential representations refuse; all secret setup stays
in Settings. Semantic secret detection is not complete, so answers stay private
and the original outbound projector/consent still applies before any disclosure.

The controller keeps at most one 8 KiB volatile question draft per existing
bounded workspace slot, outside messages and browser storage. Confirmed resolution,
supersession and actual document retirement clear it. Hiding preserves input
without cancelling backend work. Exact current displayed question, app connection
and selected workspace fence explicit Submit/Cancel and delayed delivery. The
original host independently validates current actor, target, fields and expiry.
Answers and question cancellation grant neither approval nor native cleanup.

Unknown answer delivery prevents another submission until a later authoritative
status or exact acknowledgement. Earlier in-flight reads cannot clear this
marker. Response-local values-free receipts cannot alter stored comparable view
identity or erase a newer question. Current status preserves field nodes/focus;
expiry only disables controls. UI/component/controller and whole legacy
drawer tests retain the existing single live-region owner. Field errors are
associated with inputs and aggregate feedback receives explicit validation
focus; the question card creates no independent notification producer. Whole
drawer/shell/client tests cover these positive and refusal paths. Trusted
human approval-reference binding, original broker continuation and actual host
qualification remain separate. Rollback disables cards without relaxing guards
or discarding accepted original backend custody.

Resource-selection cards add fixed guidance for the existing header workspace
selector. An option label or value cannot become a switch command or destination
route. The original selected-workspace controller and exact target remain the
answer boundary. A new workspace uses its own session, without adopting the old
question, private draft, approval or native task. Late old acknowledgements cannot
replace the destination view or supply a cancellation/settlement proof. Recovery
reads the authoritative original state only after returning to that workspace.
Focused tests deny foreign workspace/session targets and unoffered source IDs,
and check delayed answer isolation and exact authorized-option submission.
These controlled UI fixtures do not establish production resource inventory or
actual installed-host qualification. Original host authorization, outbound
disclosure controls and backend custody remain unchanged.

Permission references cannot turn a known fingerprint, model label or A2UI event
into a grant. Private app composition supplies the original native UI controls;
ordinary form requests cannot receive that slot. Open only the exact selection
found in the original authorized list. Withhold a mismatched host/client/workspace,
fingerprint, revision or expiry, and strip expiry metadata from the strict open
selection. Current app/question scope and the existing view generation fence
every asynchronous read/decision. Replaced read replies are dismissed; a late
decision result cannot update another question or trigger a repeated decision.
The original backend still authenticates/authorizes every actual native action.

Both original native approval channels and modes remain available, with their
actual permission/effect/destination/limit details shown before deciding. A
decision advances the native revision; an old reference cannot silently adopt the
next change. Question cancellation/dismissal never denies a plan, grants a scope,
revokes permission or certifies accepted task shutdown. Sharing cards open the
same original outbound modal and projector, with no parallel approval owner.
Controlled component/codec/interaction tests do not establish human-action proof,
actual installed-host compatibility or physical backend custody. Keep those
owning checks independent; labels, ordinary input and renderer events remain data.

## A2UI question adapter boundary

Treat protocol documents, component properties, bindings and action frames as
untrusted data. Pin reviewed A2UI 1.0 sources and use only the bundled fixed
catalog. Validate the complete bounded static graph against the exact neutral
question and local activation. Duplicate/missing/dangling/cyclic nodes, unknown
catalogs/fields/components, executable expressions/functions, HTML/imports,
remote assets/navigation and changed original context refuse. Fixed generated
local value paths do not enable general resolution or code evaluation.
Node ingress still owns proxy denial before neutral copying; browser codecs
cannot identify an arbitrary Proxy without its traps. The private renderer port
accepts trusted installed UI code, never a callable from a model document.

Projected documents contain no actual user drafts. Empty initial values and
disabled automatic data-model transfer prevent implicit broadcasts. Events
remain local and inert; exact host/workspace/client/session/turn/request/revision/
plan, surface and source component correlation supplies no actor authentication
or human provenance. Reject userMessage/RPC/unknown-context attempts to turn text
into authority. Only fixed native handlers call original app controls; actual
host authorization, expiry, field semantics and outbound consent remain required.
No form input can approve publication/disclosure, invoke another model or prove
native cleanup. The public Headless answer limit remains unchanged.

Fallback uses the same validated neutral request and native controls; invalid
neutral data invokes neither renderer. Committed activation/current enabled
state, changed request, expiry and unmount fence retained callbacks. The original
notification/live region remains the single lifecycle producer. Tests cover the
whole graph/context, private data separation, all native/A2UI field behavior,
optional omission, fallback, injection and callback lifetime, plus original
drawer/client/shell regression groups. No SDK installation, remote fetch or new
permission/retention policy is added. Actual broker/approval/host and final
qualification remain separate. Rollback disables only the optional adapter.

## Host question template boundary

Treat a model's template selection as untrusted data. The original host supplies
only a finite copied catalog of neutral forms with bounded safe labels, choices,
defaults and field rules. Fixed purposes distinguish workspace/source selection,
license preferences, training settings and system details. Deny model-defined
fields, actors, target IDs, executors, expiry, secrets and permission flags.
Approval references require the original trusted review task, not this template
path. Neutral proposal syntax proves no actor, permission or publication.

Keep templates detached from mutable caller data. Node ingress rejects nested
proxies before reflection and shares the original question-owner limits. Pin
the original broker, question methods and current source. Copy only passive
metadata and preserve all original schemas, annotations, guides and outcomes.
One optional card raises only decorated/application count admission from 34 to 35;
256KiB discovery and all call/token/deadline/runtime limits remain unchanged.
Original external catalogs stay capped at 34 and receive no new registration.

Pending replies contain correlation metadata, never private answer values,
resource labels or permission. A pending question prevents other model tools;
an existing unrelated question cannot be adopted or superseded by a lookalike.
Retain serial calls and fence uncertain dispatch. No new reset, retry, Stop,
native-settlement claim, persistence or provider authority is added. Actual
answer disclosure still requires the original outbound consent and caller.
Keep production Roots unavailable for questions until original wait/resume
composition qualifies. Focused tests and separate review must cover malformed
input, source change, expiry, concurrency, catalog/history bounds and original
delegation; later host/final qualification stays pending.

## Original question wait boundary

The wait is a private original-source participant, not a human assertion or
generic settlement witness. Pin the original source methods, target, native
signal, monotonic clock and remaining deadline. Reject active/proxy data,
supersession, changed authority and forged resolved answers. Notifications are
data-free and deferred outside owner mutation; one observer per turn is bounded.
The waiter owns one timer/abort listener and must acknowledge its own cleanup.
A missing or unsupported registration result can follow a side effect and must
not certify cleanup. Retirement cannot replace that missing evidence.

The app-only controlled Root option is trusted composition, never request/model
input. Its metadata view preserves the original external catalog and delegates
all execution to the same assembly. Register the actual wait before publication;
never apply a zero-forward completion fence to an entered question participant.
Every independent original provider/native participant remains mandatory.
Tests retain a deliberately unfinished participant and reject overlapping calls.

App answers reach the same private owner under existing source/actor checks.
Private tool continuation contains only the actual validated original answer
target/status/values; cancellation contains no values. The original bounded loop
must apply its existing protected-content/disclosure/spend projector to that
exact result and original call before another provider request. Public app
acknowledgements still carry no values. Question submission/replay grants no
permission or native Stop proof and must not reset original counters/deadline.
Test whole-plan and each-change sharing, denied transfer, protected source/key,
changed authority, expiry, Stop, exact/conflicting replay and exhausted calls.
Production Roots remain unconfigured pending authorized host templates and actual
host qualification. Synthetic protocols prove no live-provider compatibility.
The source retires its question only after its original submit Promise returns.
This clears stale presentation on refusal/limit without settling any retained
provider/native work. Pending sharing keeps the original reply ledger for exact
retry; no new owner or successful cleanup is inferred from its withdrawal.
## External question form codec boundary

Security disposition: **security-relevant**. Protected assets are private
question/answer data, authorized opaque choices, original target/currentness and
separate action permissions. Capability metadata, schemas and returned actions
are untrusted input. Display capability is not authentication or disclosure
consent; only the future original authenticated host channel can supply those.

The pure outer codec reuses the existing Node passive-input fence before any
reflection and the unchanged bounded neutral codecs. It emits only fixed core
or explicitly advertised OpenAI modern form schemas. Unknown versions, malformed
capabilities and unsupported forms hand off entirely. Invalid originals return
fixed unavailable data. Neither outcome echoes private field values or detailed
errors. Generated keys are local field positions, not paths, expressions or
external resource locators. Choices retain only their exact authorized opaque
IDs and labels. Form request/response bytes stay within existing 8/4 KiB limits.

Answer decoding recomputes from the original question/context, rejects unknown
keys and coercion, preserves optional omission/false/zero, and validates all
neutral bounds, uniqueness, Unicode, credential exclusion and expiry. Defaults
are never auto-submitted. Reported accept/decline/cancel remain candidate data,
not independently verified human intent. Permission references always use the
original app controls. There is no decision/Stop call, outgoing provider request,
logging, persistence, URL, secret form, owner or SDK legacy execution.

Focused schema/round-trip/refusal fixtures qualify this codec only. Production
external authentication/disclosure, original-owner lifetime, continuation replay
and actual client display remain integration obligations. Rollback removes the
unregistered codec and leaves existing app forms, approvals and accepted backend
custody intact. No parent, physical cleanup or provider compatibility pass is
inferred.

## External original question boundary

Question inputs are untrusted ordinary data. The wire vocabulary is versioned,
finite and bounded; Node ingress rejects proxies, accessors and active objects
before reflection. Fixed host templates own the fields and authorized resource
choices. A request key, template name, submitted value or asserted human action
cannot construct identity, approval, Stop authority or an executor.

Both transport and actual Root retain their original authentication fences. TLS
connector grants supply credential lifetime independently of the response.
Managed agent purpose and tenant identity come from verified middleware output;
the browser uses its existing same-origin document proof. Desktop uses its
trusted current main frame without borrowing privileged focus authority. Each
request reauthorizes workspace read access. Neither app-provider credentials nor
window-takeover delivery are prerequisites for ordinary input.

One original owner/deadline covers preparation and execution. At most eight
volatile reservations/native frames are retained. Only an actual known busy
admission can permit a retry on the same reservation. Expiry withdraws the local
presentation and signal; it does not establish worker, I/O or lease cleanup.
Native template I/O and the original event wait must both settle. Another native
participant keeps the shared lane held after a local answer. Shutdown preserves
unknown ownership and reports an unconfirmed original drain instead of replacing
it with a public receipt or empty metadata collection.

Public reads and answer acknowledgements omit private values. Only the exact
original authenticated continuation can consume a validated private result after
native retirement. Exact ordinary-answer replay recovers acknowledgement loss;
a changed candidate cannot overwrite the original answer or poison replay.
The final delivery and synchronous submission fences recheck the actual current
app document/request after clocks and other callbacks. Revocation, wrong tenant,
wrong client, malformed data, expiry, conflicting answer and stale document are
covered by focused denial tests. Controlled middleware/owner fixtures do not
claim live issuer, installed product UI, actual Codex rendering or final roadmap
qualification.

Privileged Node Root/main request wrappers apply the existing passive-data fence
before a neutral reader can reflect on data. Outward question publications use
one finite application capture: reject a proxy container, own accessors, proxy
callbacks and active nested results; retain the original callback/receiver and
exact fields; detach data; require literal synchronous `true` through delivery.
Unexpected promises/thenables grant no publication. Each consumer still applies
its neutral byte/correlation reader and current service/handler fence. Browser
and sandboxed preload codecs stay Node-free. Focused direct-Proxy tests assert
zero traps and no authorization/native dispatch, and actual transport fixtures
reject active results before encoding them.

## External MCP continuation boundary

The SDK form adapter crosses untrusted protocol state and ordinary input with
the original authenticated local question channel. Protected assets are private
answers, exact original ownership, workspace isolation and the shared automation
lane. Per-request capabilities choose format only; client names and echoed
state are never identity, permission or independently verified human action.

Only a random nonsecret locator enters SDK-protected state. The ephemeral key
is never returned or persisted. Verification is necessary but insufficient:
the original private record, exact tool arguments, full target/schema, current
registration/workspace and native deadline must still match. A restart, stale
token, foreign key, altered argument, extra/wrapped response or conflicting
answer cannot create a replacement owner. Unrelated business tools reject all
question continuation data before dispatch. Candidate validation remains in
the neutral codec and original answer owner; exact replay recovers uncertain
acknowledgements without repeating an effect.

The original four-request HTTP lane, TLS pin/origin/credential checks, JSON byte
limits, bounded stdio drop/write controls and 34-tool discovery ceiling remain.
Plan-review mode excludes this optional question tool. Eight volatile records,
sixteen cumulative source calls and eight tool rounds bound retries. Expiry,
revocation, cancellation and process closure refuse publication; none proves
native retirement. The SDK legacy shim is explicitly disabled; unsupported
clients receive a complete exact app target without partial question fields.
No server-initiated elicitation, sampling, provider call or arbitrary executor
is introduced. Ordinary cancellation is not Stop authority.

The fixed question states that its answer goes to the connected assistant and
does not grant sharing permission for an app-managed provider. An external
client remains responsible for its own downstream provider controls. Focused
official-SDK, actual original native owner and production hidden stdio/pinned
TLS fixtures cover modern core/OpenAI, app recovery, tampering, replay, lost
acknowledgement, expiry and bounded concurrency. Actual Codex rendering and
installed Desktop/Managed question journeys remain separate qualification;
live provider compatibility remains unverified. No model-quality claim is made.

## Current question metadata boundary

Security-relevant assets are workspace/import names and IDs, tenant isolation,
workspace/source permissions and original question-call custody. Model-selected
template IDs cannot select a storage scope, actor, executor, limit or credential.
Only current Root-owned workspace and organization-scoped ingestion repositories
prepare choices. Use canonical workspace/asset read checks and `ingestion.task.list`
with artifact-read permission; check policy and original context again after reads.

Project only saved opaque import IDs and bounded file basenames. Do not expose
paths, output keys, provider URLs, file bytes or credentials. Reject proxies and
accessors before reflection, incompatible IDs, malformed/oversized inventories
and stale/foreign results. Keep twelve-choice, eight-field, 8 KiB question and
4 KiB answer limits. Training form values are preferences, never approval or a
runtime-limit override. All effect, outbound-transfer and Stop gates remain.

Internal metadata resolution occurs only within the original admitted tool call,
with captured callback identities, exclusivity, deadline and currentness. Do not
assimilate foreign thenables. Unknown/modified Promise returns remain pending;
closing a question cannot prove read or native cleanup. Known failures publish
no source choices. Ordinary chat performs no ingestion scan. Explicit Sources
still uses the existing adapter's organization scan before its output limit;
this is not a bounded physical-store scan or scale qualification claim.
Rollback removes optional activation without erasing owners or evidence.
Focused positive/denial/lifetime and host-build checks supply component evidence;
installed Desktop/Managed UI, actual Codex rendering and final closure stay separate.

The optional provider seam in each external Root observes the original Promise
before any await and returns only copied, validated neutral fulfillment. A
genuine async wrapper is not evidence that its underlying source was a genuine
unmodified Promise. Paired Root tests require zero then hooks, no question and
no settlement witness for unknown returns; known rejected/invalid data and
revocation remain distinct from uncertain I/O.

## Original approved-image progress and cancellation

Security-relevant assets are actor/organization/workspace/client/host authority,
original task/native lifetime, model capacity and private prompts, image data,
file paths and worker diagnostics. Saved accepted metadata grants no in-process
capability, restart adoption, new model work, import or cleanup authority.

The execution owner retains exact original approved invocations under the same
1024-task image-authority ceiling, including unknown slots. It reserves capacity
before issue and never evicts old ownership to start replacement work. Control
selection matches the complete current authenticated scope and original host,
then rereads exact accepted causal indexes through the real platform transaction.
Fresh action-specific policy is checked before/after metadata waits and at the
actual runtime continuation. Runtime IO never runs inside retriable metadata
callbacks. Missing, stale, foreign or changed original support refuses.

Only the same original application's captured read/cancel and task-authority
methods can observe the task. The fresh observation has current authority
independent of the old start caller, and must register in the existing shared
original-invocation scope before entry. Registration is followed by original
invocation without an asynchronous gap; withdrawal closes a known unused frame.
Original native lifetime remains separately owned. Unsupported async returns
cannot prove control IO closure, task completion, cleanup or retry permission.
The original pure structural assertion runs again after each fresh business
callback, so replacement of runtime or task-authority methods cannot enter even
the earlier captured IO. Helper-closure identity alone is insufficient.

Node passive-data fences precede portable reflection. Responses project exact
identity, allowlisted status and finite numeric progress only; discard raw worker
text, paths, prompts, arbitrary metadata and output bytes. Observe control IO
closure before the final current-policy publication fence. A cancellation
acknowledgement is labelled as lacking physical proof. Attempt cancellation once
per original task; replay preserves its earlier acknowledgement under fresh
policy. Weak capability-keyed annotations retain uncertainty without accumulating
independent strong ownership. Source shutdown drains only its published frames.

Controlled application, Core/SQLite and shared-admission evidence grants no
actual installed engine/model/host qualification or public tool activation.
Existing same-account cooperative trust and ordinary headed behavior remain.

## Exact approved image issue and original execution

Security-relevant assets are private prompts, actor/tenant/workspace/client/host
authority, exact saved Model/checkpoint identity, current approval, model capacity
and native task/result custody. A serialized plan, hash, ACK or stored row cannot
supply any original runtime capability. Existing same-account cooperative trust
remains; no new isolation or storage-service boundary is claimed.

The private step owner selects the original stored request, current decision
revision/deadline and predecessor receipts through the actual platform transaction.
Metadata compilation remains free of file/runtime effects. Generic steps stay
closed for images. The explicit image predecessor callback proves only original
accepted lineage. Fixed revisions, partitioned point indexes, normalized input
digests and the existing receipt ceiling prevent duplicate issue or foreign
replacement. Only the freshly committed issue returns a live continuation;
unknown or replayed rows cannot reconstruct one. Never reset or prune history
to manufacture another start.

Match transient text and negative-prompt presence to the original digests before
issue. Require the original application preparation method and existing active
original invocation registry; refuse legacy Start, active/changed source and
unknown support. Observe original async returns before awaiting and keep unknown
fulfillment boxed until projected to neutral validated data. Resource policy is
followed by current original approval authorization at actual checkpoint/runtime
fences. Recheck source/currentness after supplied callbacks, including shutdown.
Publish foreground ownership before calling those callbacks.
Evaluate the supplied clock before the final business-currentness callback, so
clock-triggered withdrawal cannot publish an approved selection or task reference.
Pass metadata fulfillments through the existing bounded Node passive copier before
portable decoding; reject top-level/nested Proxies and accessors without hooks.

Record the exact original queued acceptance even if outward permission ends;
fresh policy and causal checks still govern returned references. Neither accepted
metadata nor start-frame drain proves native completion, safe cleanup or another
model slot. The shared registry retains the original invocation independently.
No private text, paths, raw errors, worker logs or image bytes enter these task
rows or responses. Output review, separately approved import, public host wiring
and actual image workflows remain later owners/qualification. Rollback omits
activation while preserving issued/uncertain records and original lifetimes.

## Installed-only image startup

Security-relevant: an approved image task must not gain installation, repair or
ordinary activation authority. Trusted construction supplies the original
adapter's separate installed-preparation port. Request data, a ready flag and
the ordinary registry cannot substitute. Missing or replaced support refuses.

Reuse the original managed source/root/ref predicate and supervisor. Start in
the checked root. Check original admission and source/method identity before
and after waits, after supplied callbacks, and in the native effect continuation.
Physical health is required even for a reused process. Known original async
returns are observed without assimilating foreign hooks; unknown returns cannot
prove readiness or completion. The installed entry never calls setup or repair.
Ordinary headed startup keeps its existing configured behavior.

The same original task and supervisor retain process, Stop, reference cleanup
and result custody. Failed startup may stop only its newly spawned owned child;
unconfirmed termination retains that owner. No new engine, storage boundary,
same-account isolation, public route or download authority follows. Rollback
omits the private capability. Focused controlled tests and relevant host builds
qualify this component only; actual engine/model, host journeys and parent
qualification remain separate.

## Connected app question boundary

Security-relevant: untrusted external questions and late requests could cross a
workspace, tenant, document or host replacement. Answers could otherwise leak
into chat, approvals or diagnostics. Original backend authorization stays in force.

Desktop current-list discovery accepts only a bounded workspace selector through
the trusted original main frame and shared IPC counter. The actual host/service
and document are rechecked after IO. The renderer cannot choose an incarnation
or permission. Managed uses its existing same-origin authenticated registration,
tenant header and private document-proof header, never proof in the body.

Bounded passive snapshots and exact result targets are validated. Captured bridge
methods, scope, immutable definition and expiry are checked before/after waits.
Terminal state cannot revert to pending. Earlier reads cannot unlock uncertain
answers. Only an authoritative pending read permits explicit same-answer retry.
There is no automatic retry. Drafts/retry values are volatile, absent from logs,
storage, notifications and transcripts. Notifications use fixed generic text;
quiet initial discovery avoids startup noise. Explicit failures use the center
without private transport errors or answer values.

On the original current Managed document, HTTP 401/403 produces a fixed
authorization denial and clears private question drafts and unknown-answer
retry data. Its body is discarded. A replaced document cannot publish that
denial. Network and server errors remain uncertain rather than claiming a
confirmed rejection or safe resend.

Answer/cancel grants no sharing, plan, model, focus or native Stop permission.
Retiring UI delivery cannot prove native cleanup; app recording cannot prove
external receipt. Focused denial/race/privacy tests cover these boundaries.
Installed-host and final roadmap qualification remain separate; no live provider
compatibility or model quality is asserted by this change.

## Generated PNG file inspection

The private configured-root reader protects generated bytes, embedded private
text and local paths. Selection metadata is untrusted and grants no authority.
It rejects Proxy/accessor records before portable reflection, captures original
configuration/read controls and checks their identities before and after
business callbacks and asynchronous handoffs. Safe file/folder components,
canonical directory checks, regular single-link files and original descriptor
identity prevent cooperative foreign-file substitution. Same-size bytes are
rehashed after the final read-permission wait; paths and identity are checked
again before publication.

Authority returns use the existing strict original-Promise protocol, including
prototype/constructor/species descriptors and boxed fulfillment. Caller-owned
then/constructor/species hooks and later-active fulfillment thenables cannot run
through observation. Invalid asynchronous current callbacks and unknown original
returns stay unconfirmed. File close requires a known void acknowledgement and
the original descriptor's closed state; a fulfilled no-op/nonvoid close cannot
release the reader. Its known owned handle is still closed after an unrelated
authority failure. Test-only cleanup never changes the production evidence.

PNG input has the existing generated-file byte ceiling, at most 65,536 chunks,
fixed-size reads and inflation chunks, finite expected dimensions and an exact
decoded scanline budget. Critical structure/order, CRCs, one compressed stream
and filter bytes are validated. Embedded ancillary text is neither interpreted
nor returned. Unsupported pixel formats/animation and malformed/trailing data
deny. Decoder error and actual close are observed even if a rejected zlib header
does not invoke its write callback; malformed input cannot leave the read waiting
for that callback. This is structural image validation, not image quality or
complete ancillary-metadata conformance.

The adapter returns only detached safe facts after current authority and known
original IO closure. Unknown file close permanently fences the instance and
cannot authorize another attempt. It writes/deletes nothing and grants no
runtime, native-task retirement, restart adoption, task lineage, import or
cleanup authority. Tests include actual isolated files, links, malformed streams,
permission/source changes and close failure. These component facts do not
qualify hostile same-account races, immutable storage or public host journeys.
The original task review and separate exact-byte import must still compose their
own current authorization, task association and actual-copy revalidation.

## Original task-bound generated-image review

The private review owner protects original task/file association, read policy and
private prompt/path/native data. It reads the real accepted task and native ID
under current actor, organization, workspace, client and host authority in the
original transaction. Metadata is not a live capability. The original application
instance alone holds the weak start-to-output association; clones, another owner
and arbitrary replacement factories cannot provide that source.

Preparation is inert. The enclosing original invocation is registered before
entry; bounded native outputs and actual child PNG reads use pinned source and
fresh current controls. Strict original Promise observation boxes fulfillment
and refuses active/proxy/unknown contracts. Unsafe, duplicate, foreign, changed
or unsupported output data cannot become file authority. Known IO closure stays
independent from business authorization; uncertain reads remain held and no
acknowledgement proves native generation cleanup.

Safe public facts omit filenames, local paths, image bytes, prompts and arbitrary
native metadata. Private source references are checked against the same original
task source and current review digest. They confer no import or cleanup right.
Per-read observations do not freeze files or prove an atomic multi-image set;
the separately approved import must reverify exact bytes at its actual copy.
Tests join real Core/SQLite task owners, the original application/runtime adapter
and real PNG files with controlled native HTTP/health/checkpoint fixtures. They
do not qualify a real engine, model, host, supplier or stronger storage boundary.

## Original reviewed-image byte publication

Protected assets are reviewed image integrity, local source and destination
containment, tenant/workspace separation and original IO ownership. The private
producer receives configured plain roots and exact scope from trusted composition;
external selection data supplies no permission. The original import owner must
obtain separate consent and actual task/actor/client/host authority before entry.

Inert preparation captures passive selections and original read/write controls.
Foreign scope, active/accessor/proxy input, traversal, aliases, links, excess bytes,
source/configuration changes, duplicate/concurrent entry and unsupported original
returns deny. Currentness is checked after business callbacks. Fixed-size original
reads feed the existing complete size/SHA verifier before exclusive publication.
Original source/directory identity is rechecked, and source closure precedes EOF.
Tracked destination closure needs a void original acknowledgement and fd=-1;
neither a fulfilled false close nor test-only cleanup can release uncertainty.

Known IO closure and uncertain publication remain separate facts. Failures expose
fixed messages. The source is never removed, and uncertain published bytes are not
deleted, reused or adopted. Withdrawal after an issued write refuses success and
retains any copy; this does not promise atomic revocation or rollback. Results
omit physical paths and source names. No task, artifact/binding/catalog or Image
record, runtime dispatch, cleanup grant, native custody or parent qualification
is created. Tests use isolated synthetic images/files, exact-copy and mutation/
permission/close cases plus existing image/training-storage consumers; no model
quality, installed engine, hostile same-account race or crash proof is supplied.

## Separate generated-image import intent

This data-only contribution protects exact selection and separate-consent
semantics. Untrusted agents can propose task/review identifiers and image facts;
these values establish neither ownership nor permission. The strict standalone
reader copies and freezes a bounded ordered selection, refuses missing/unknown
and active fields, and excludes protected prompts, paths, native payloads,
credentials, artifact/storage keys and asserted approval. Existing PNG count,
dimension and byte ceilings remain syntax limits only.

The descriptive preview says that import creates new image records, keeps source
files and requires separate approval, with no provider/model calls. Actual bytes,
task lineage and native custody remain unchecked. The standalone reader enables
no public host/tool, read/step effect or execution path. The original owner must
later bind the exact current task/actor/client/host and selected original review,
fresh existing approval and permissions, retained byte publication and conditional
artifact/binding/image creation. Input digests and generation consent cannot
supply those checks. Contract tests cover selection ambiguity, all bounds,
mutation/detachment, active data, private fields and unchanged public denial;
they qualify no real file, runtime, image quality or host workflow.

The separate own trusted import flag enables the exact version25 plan preview
and popup/chat approval codecs only. Generation flags and validators, inherited
or active capability fields and untrusted input cannot enable it. Exact previews
refuse missing or widened effect claims. Image facts change the fingerprint;
generation/release/lifecycle mixing and overlapping task/image selections are
refused. Existing plans retain their original bytes and cross-step restrictions.
The stored approval owner captures a distinct passive import configuration and
original current metadata validator. It refuses stale sources at new/repeated
proposal and advancing grant, preserving original safe revoke/deny/cancel. The
original Promise result stays boxed, and captured configuration is checked around
validation and in the actual transaction precommit fence; only import operations
bind that additional fence. Existing actor/client/host/workspace, policy, revision,
expiry, canonical encoding and execution fences remain required. Caller and
captured-source currentness rechecks follow the final supplied clock at precommit and result
publication. A clock that withdraws the caller or substitutes import configuration
cannot let a grant commit or publish stale approval. Withdrawal after an already
confirmed commit withholds publication without claiming rollback or deleting the
grant. Actual original Core/SQLite boundary regressions cover both cases.
Generic step
execution and Model permission projection continue to refuse import. Actual
Core/SQLite metadata and shared popup/chat UI tests qualify this approval seam,
not task/file lineage, import execution or real hosts.

## Application decision clock currentness

The shared application review use case retains its original authenticated actor,
channel, authorization, transition, revision and expiry checks. Its supplied
clock is also a callback boundary: original caller currentness is rechecked after
that callback before offering an updated decision to the repository and before
publishing the final result. This closes the application residual independently
of the original repository clock fence. A conforming repository must continue to
veto inactive callers before committing. A reply withheld after an already
confirmed grant does not undo that grant or authorize compensation, deletion,
replay or recovery. The actual application class is tested with a controlled
conforming port across both modes/channels, valid transitions, withdrawal,
expiry, safe failure and revocation; current Core/SQLite and shared UI approval
consumers supply separate integration evidence. No model, runtime or file effect
is introduced, and this guard does not qualify image import execution or hosts.

## Guarded create-only image records

The new image creation role protects saved image identities and scoped metadata
against overwrite, adoption, replay and a mismatched write target. It is distinct
from the compatible ordinary upsert API. Trusted host composition must supply the
original platform document owner and an authority bound to the exact organization
and workspace; a supplied ID or callback presence grants no permission.

Only the current captured configuration and original guard/store methods may
enter the existing owned transaction. Fresh authorization uses its attempt-local
readonly policy reader; actual precommit currentness prevents a queued or revoked
request from publishing. Unsupported wrappers/raw storage and active, missing or
changed controls deny. Input records/metadata are inspected without property hooks
and copied before awaits. Permission returns use boxed original Promise checks.
The absence check and insertion share the actual scoped pure mutation. Existing
or malformed records stay unchanged; identical data never proves adoption.

Known success returns only the exact new image ID. Fixed failures omit private
policy/source diagnostics. A lost acknowledgement after commit can leave the new
record; there is no compensating deletion, implicit retry or recovery authority.
The original import owner still needs consent, current task/actor/client/host
lineage, verified bytes and artifact-first publication. Actual Core and SQLite
tests cover concurrency/collision/scope, queued withdrawal, real precommit
rollback, source substitution, malformed data and simulated lost acknowledgement.
They grant no model, runtime, public host, PostgreSQL workflow, native/durability
or parent qualification. All manual acceptance remains separate from these checks.

### Original task-bound exact image import

The private importer requires the same retained original generation/output
review, actor, registered client, organization, workspace and host, plus a
separate current exact import decision. Generation consent, copied descriptive
hashes, metadata labels and stored references alone grant no import authority.
Original preparation reproduces selected facts and accepted task lineage in the
actual supplied view. Revision, expiry, current policy and source/method identity
are checked around waits and original metadata commit boundaries.

Retain original local IO before entry. Copy through the original byte verifier;
then commit create-only catalog/binding before create-only image registration.
The image mutation's read-only guard rechecks exact original artifact records.
Never call ordinary upsert or the source-removing filesystem persistor. Hash
mismatch, collision, stale source, revoked permission or withdrawal cannot
replace saved data or disclose an accepted result. Known replay verifies current
metadata under fresh approval. Acknowledged artifact persistence can resume
image creation; an issued effect with no acknowledgement cannot be reissued,
adopted or compensated. Unsettled local IO holds its original task.

All errors are fixed. Replies omit prompts, native output and physical file
paths. Generated originals, partial successful images and uncertain data remain
untouched. The original task book bounds replay; there is no restart adoption.
Actual Core/SQLite and synthetic original PNG/publisher/catalog/binding/registry
fixtures cover these boundaries and ordinary image compatibility. They do not
qualify real engine/model execution, public Desktop/server tools, PostgreSQL
workflows, native custody, continuing file immutability or parent completion.

Independent review identified missing pending-metadata custody and a retained
but unentered byte frame on post-retention withdrawal. Original command-level
metadata tokens now precede transaction entry and remain held independently of
reply settlement. Refused modified native returns preserve actual original
Promise settlement; opaque returns remain held without executing then hooks.
Byte admission immediately enters the original producer after retention, whose
currentness gate confirms a known no-start close when the caller withdrew. These
changes add no unused-frame discard, retry, adoption or broader cleanup right.
## Shared image-action tool boundary

Security-relevant: model-selected tools cross saved Model/checkpoint reads,
approved original generation/control/review and artifact-backed image creation.
The shared family receives actor, client, organization, workspace and currentness
from the authenticated original host invocation, never JSON authority. Strict
versioned codecs correlate source/task/step and bound all metadata. Private image
ingress rejects nested Node Proxies/accessors before portable reflection; this
also covers direct private callers outside the JSON broker. Only copied primitive
private text can use the existing image length limit. Private image
text is request-lifetime only and digest-bound by the original generation owner.
Image import remains a separate exact consent and original create-only flow.

One complete trusted opt-in extends existing tools within their current byte and
count budgets. Missing or changed providers, foreign source/task identity, stale
approval, unknown IO and policy withdrawal deny. Original command frames retain
metadata and source IO before entry; the original inspector's independent close
state remains mandatory. A fresh original generation ACK can bind only its own
task controls. Routing refusals before Root entry settle only known empty child
frames, preserving all other original/native participants. No automatic retry,
adoption, deletion, installer or second model lane is introduced.

Focused evidence uses the actual broker/invocation scope, Core and SQLite,
application/task owners, safe checkpoint reader, PNG inspection/publication and
artifact-first create-only persistence. Native engine/checkpoint admission and
source validators are declared controlled boundaries. This is no real engine,
supplier, platform custody, Desktop/server provider or parent qualification.

The private Desktop Image feature exposes its same original application source
for future approved-tool composition. It receives only the original installed-only
native preparation and exact output-file reader; no missing-capability ordinary
startup fallback is permitted. The normal headed entry, shared admission,
original settlement observer and separate review/import policy remain. This
construction-only wiring grants no public tool, source authority, installed-engine
readiness, new model lane or native cleanup proof.
Unsupported private output roots omit both approved preparation and inspection.
The strict private reader is unchanged; relative/network-root ordinary image
configuration remains usable without becoming an approved-start fallback.
Late checkpoint permission withdrawal retains unknown generic preparation.
The private original-source capability can prove only its own known closure;
separate checkpoint-inspector closure cannot replace the invocation's witness.

## Refused image preparation and original source retirement

Security-relevant: retiring an original image participant can release the shared
automation lane. Only a trusted, nonserialized same-resolver/witness pair supplies
source evidence. Capture callback identity before effects and check it again at
observation. The source witness reads cached facts only; permission withdrawal
cannot require renewed policy calls or IO merely to observe original closure.

The qualified resolver observes original native Promises without invoking own
then/constructor hooks. It requires void close results and closed descriptors,
then confirms removal of only its unchanged known staging name. Opaque returns,
reentry, changed callbacks or unconfirmed cleanup remain sticky unknown. Retain
published cache bytes and all uncertain source data. The generic adapter keeps
its original behavior and gains no stronger attestation.

Record runtime preparation entry before handing off to its callback. Refused
setup can settle from source evidence only after foreground completion and only
if that runtime handoff never happened. Entered-but-missing, throwing or opaque
children stay held. Other metadata/native/cleanup participants independently
retain their original leases. Source closure does not reset an issued task,
authorize a retry or fabricate accepted execution. No installer, model lane,
privilege, storage policy or cleanup authority is added.

Focused evidence uses actual small local source/cache/staging IO, original
application ownership, Core/SQLite transactions, broker scope and shared-lane
admission. It covers pending IO, failed/nonvoid/hooked closes, uncertain removal,
source substitution, active witnesses, reentry and entered-runtime refusal.
These cooperative same-account observations provide no hostile-process custody,
immutable source, engine/model readiness, Desktop/server or parent qualification.

## Desktop installed-only image producer ownership

Security-relevant: the original Desktop wrapper now carries installed-only
authority into its same ComfyUI supervisor. Root supplies its original accepting
guard before the task adapter captures methods. Incomplete construction omits
approved preparation; ordinary image controls retain their existing entry.

Capture original settings, logging, constructor and supervisor callbacks. Bind
the original actor fence to the Root guard and startup generation. Check both
around asynchronous waits and inside the native supervisor's own admission.
Starting a second owner while startup/Stop is pending is refused. Ordinary
concurrent starts join the same original frame.
The logging port's permitted synchronous void remains supported; a logging
acknowledgement cannot substitute for original native/IO or Stop closure.

Installed-only startup delegates only to the original installed-only producer.
It cannot install, repair or fall back to normal activation. A device-mode change
cannot discard an uncertain supervisor. Observe its exact original Stop Promise,
require void completion, and join prior startup before replacement. Unknown
original startup/IO remains sticky and prevents successful Stop qualification;
a status string or later acknowledgement cannot retire it.

Trusted constructor factories permit deterministic tests without filesystem,
GPU subprocess, engine, installer, HTTP or model effects. They are no wire or
Settings extension and change no default supplier. Focused tests cover withdrawal
across settings/configuration/native waits, current host closure, overlap,
confirmed and uncertain mode changes, source mutation and missing capabilities.
Actual Root tool/source/approval connection, real Desktop/server workflows and
native/engine/model/parent qualification remain separate pending work.

### Desktop original image-source boundary

The common frontier provider guard shares the existing application port's
35-tool bound: the original 34-tool catalog plus the app's one user-input tool.
All three providers accept the complete unchanged app definition at construction
without credential/network use, and refuse 36 tools. Byte/schema, permission,
outbound approval and single-lane limits remain independent and unchanged.
Public approval names retain that same bound and all original names, without
truncation. The shared application port derives the count from the contract;
request/response bytes, correlation, expiry and permission checks remain intact.

The trusted main-process handle reuses retained original feature owners and the
original invocation/model lane. No renderer, external broker, app forwarder or
approval consumer is enabled by exposing this private handle. Passive getters
and discovery do not initialize features. Current actor/workspace policy precedes
image setup; approved non-image steps decline before setup. Unknown task controls
cannot reconstruct an owner.

Model metadata is read through the supplied owning transaction. Inspection is
bounded by a positive saved byte count; generation separately verifies the exact
approved safe-weight length/SHA and retains original checkpoint IO. Existing
output bounds inform free-disk preflight without asserting a physical quota.
Import requires current ArtifactRead/Write policy, separate consent and the same
retained original output/task lineage. Attempt-local import guards use point
reads only; no nested transaction or mutation capability is added.

Original setup and foreground IO are registered before entry, separately from
native/checkpoint/output participants. A modified native Promise is refused, but
its intrinsic settlement is still joined at shutdown. Opaque effects remain
unconfirmed. Source admission closes and setup drains before runtime shutdown,
preventing known late constructors from escaping the stop sequence. Real
engine/model/native and host qualification remain pending beyond controlled
Core/SQLite/synthetic-checkpoint/PNG component evidence.

### Desktop assistant and image approval consumers

The application bootstrap opts its existing shared catalog into image branches.
Only its private Root forwarder receives the same retained original image source
and explicit generation/import capabilities. The ordinary external plan facade
does not gain them. Model calls keep the same broker, admission lane and original
IO/native observers. Describing an image tool never grants its permissions.

Original app plans and approval views use independent generation and import
metadata validators. Trusted main/preload consumers decode only the existing
bounded image contracts, with current caller/workspace/client, exact fingerprint,
view, revision, expiry and publication fences. Generation and output import need
separate consent. Private prompt text, paths and keys are excluded from plan
views and durable metadata. Current denied, stale or unavailable views cannot
borrow another channel's opened view. Controlled provider/native fixtures qualify
these consumers only; they supply no real engine, image aesthetics, external
transport, native custody or whole-roadmap evidence.

Running images reuse the existing app task book and held original native
controls. Their public cards contain only bounded observations and exact plan
references. Reads, result summaries and cancellation acknowledgements cannot
authorize import, settle an unknown owner or invoke a provider. Once original
closure is independently confirmed, fixed fresh history reads retain their own
foreground IO. Model calls remain serialized with native image work.

The `image-plan` selector returns only the existing task UUID for one exact
retained actor/client/workspace/host plan-step, under current read policy. It
denies unknown, ambiguous or foreign lineage, never reconstructs a task from
disk and labels native custody unchecked. Its separate metadata decoder cannot
qualify an original held-job control. This allows later approved conversations
to request current output review and separate import consent without restarting
generation or using guessed native IDs.

## Private Managed image sources and original startup

The private server source receives identity only from the original request-context
provider. A tool scope cannot select another tenant or actor. Capture original
context, placement, transaction and stable-read methods; recheck their identity,
current organization/principal/request and workspace policy across waits. Pin
metadata reads to the concrete organization. Keep generation source/revision and
task ownership exact. Import requires original reviewed output, separate consent
and Artifact permissions, and uses organization-scoped destination storage.

The same original image application owns ordinary and approved work. Approved
execution uses existing installed-only preparation and bounded output inspection.
The original Managed startup frame is published before callbacks can reenter;
Stop joins pending selection/factory/native startup and retains a late original
supervisor. Nonvoid, opaque or failed Stop cannot grant restart or native closure.
Current guards and original method identities surround handoffs. Ordinary mode
selection and its configured CUDA recovery remain separate; approved work cannot
call an ordinary startup, install, repair or alternate mode fallback.

Tests cover source/context/tenant withdrawal, passive ingress, original IO/file
closure uncertainty, held setup/Stop, original installed preparation and actual
Root output review with synthetic safe files and controlled native/HTTP edges.
That source evidence alone grants no consumer activation. The private app
connection below supplies its separately tested consumer; external image
transport and real checkpoint/model/engine, PostgreSQL, native lifecycle and
actual-host evidence remain separate obligations.

## Managed assistant and browser image handoffs

Security-relevant: the private app assistant requests approved local images
through the shared broker and original Managed image family. Protect exact model/
output bytes, private prompts/keys/paths, current tenant/workspace policy, browser
documents, plan approvals and native tasks. No external registration, provider-
source permission, second lane or executor is created. Discovery is passive.

Capture a passive own image selection and finite original flags. Recheck source/
method identities and current actor/client/workspace after waits. Only an explicit
current non-image decline may enter ordinary execution. Changed, foreign, active
or opaque inputs cannot become an absent-source fallback. App/browser approvals
reuse original metadata validation and stable publication. Browser decoding
accepts image views only with that publisher; the client checks fingerprint,
revision, deadline and displayed state. Both channels and modes retain separate
output-import consent.

An HTTP response ending is not task settlement. Retain accepted work under its
original document/native owners; require fresh request policy for read/Stop.
Controlled Root/request, route/client and shared-view tests cover these handoffs
and denials without real models or frontier calls. Actual browser/PostgreSQL,
engine/model and physical native-host qualification remain separate. Rollback
omits private image selection and never selects an ordinary fallback.

Repeated descriptor validation can be skipped only for already validated frozen
own slots through the existing structural proof. That proof says nothing about
callback results or a mutable credential child. Keep fresh original child/method,
document/browser/permission/key/clock checks and every callback/wait fence.
Controlled VM tests may use one image tool per turn with original projection,
reply lineage and unchanged turn limits. Preserve instrumented multi-tool timing
failures separately; neither a smaller fixture turn nor a frozen-slot proof grants
real-host performance, native settlement or parent qualification.

### Existing image qualification inputs

The real Desktop test opts its plan-review client into the same image schemas.
Existing author/conversation/presentation/plan-review defaults stay unchanged;
an incompatible or non-boolean image switch denies before SDK process creation.
The test never seeds tasks/results/approvals or replaces image services, worker
arguments or bytes. An unrelated text-sidecar peer supplies no image proof.
Real paired UI approvals retain both modes and separate import permission.

Only an exclusive fresh allocation mints image-profile cleanup. Capture original
app methods/process identity, observe the original ComfyUI child passively, join
original app shutdown and require both native handle outcomes and closed
observers. Native sidecar termination is distinct from generation success; app
shutdown must succeed. Verify original directory identity, every regular
contained entry and unchanged ordinary cleanup bounds before removal. Missing,
changed or unconfirmed ownership, IO, process proof or observer cleanup preserves
the entire profile. Never remove borrowed runtime/model or published cache data.
The fixed loopback-port check refuses an existing/uncertain listener rather than
adopting it. Run one app with no automatic retries and preserve bounded per-run
stage/final evidence, with no raw worker output or private prompt/credential.

Definition peers, SDK fixtures and UI collection do not qualify real image
execution or native custody. Actual output must be decoded/hashed in the original
app and agree with its exact task/review/import facts. Supplier/checkout integrity,
unrelated host evidence and overall roadmap acceptance remain separate.

Qualification setup borrows only the compiled pinned checkpoint and declared
existing managed installation. Passive closed declarations cannot select a
profile, command, installer, URL or executable callback. Verify each physical
parent before creating fresh input storage; deny links/aliases and multiply
linked input files. Bound metadata, SQLite size and fixed read-only Git output.
Recheck metadata across installer/Git waits and borrowed snapshots after original
inspection. Use current organization/workspace read authority and exact saved
Model revisions, size, safe-weight header and local hash. Close database/file IO
before reporting success. Existing partial storage is never adopted or removed.
After the last installer/Git wait, repeat original checkpoint/Model/permission
inspection and compare the exact record set. Recheck binding bytes, source and
Python identities with nanosecond timestamps across bounded final metadata IO;
same-size replacement or late record/permission changes cannot reuse old hashes.

This is cooperative local qualification, not protection from a hostile process
under the same account. Git HEAD is not checkout/supplier attestation, and a
regular Python entry is not dependency or runtime health. The reported license
label grants no rights. No download, installation, repair, Python/model launch,
approval or image task occurs. Public evidence contains only bounded metadata,
safe stages and digests. Actual hosts and native cleanup remain separately
pending; preserve borrowed data and previous failures on rollback.

### External Managed image request ownership

The original plan-review registration, current tenant/principal/workspace,
exact saved plan/checkpoint and original request delivery remain separate from
accepted native task ownership. Image controls require that registration; source
preview also requires explicit Model source permission. Unknown, active, replaced
or foreign selectors/replies cannot delegate to ordinary execution or acquire a
second owner. Preserve original promises through metadata waits and shutdown.

Before one approved-step send, the original stable reader rechecks current
policy, deadline, source/method and delivery. A known send with confirmed cleanup
survives normal HTTP closure; unsupported asynchronous send callbacks and unknown
publisher cleanup stay held and unconfirmed. Neither outcome retires native work
or grants retry/import consent. Import always binds its own current reviewed set.

Managed MCP requires explicit plan and image switches, the configured verified
HTTPS origin and organization/workspace. Retain CA verification, fixed routes,
no redirects/proxying, four active requests, bounded transient text and closed
correlated replies. Default clients omit optional image discovery and cannot
dispatch it. The generated host-specific four-schema profiles add no tool or
grant. Focused synthetic Core/SQLite, Root, API and SDK denial tests are local
support; PostgreSQL, actual engine/model and native/browser-host evidence remain
pending. Rollback closes the image connection without dropping existing custody.

Desktop image qualification retains original app observation even when a read
fails before image startup. Admission, native app exit, launcher exit and observer
closure are separate facts. Bounded owner-minted error metadata can preserve those
facts on a failed run; foreign errors cannot supply them. Missing image-worker
proof still refuses profile deletion and actual feature qualification. A stage,
refusal or empty task list is never proof that native image work was unused.
An observer's rejected or unknown outcome cannot confirm physical helper closure
through a fulfilled close method. Preserve the separate app facts and retain the
profile; successful qualification still needs every original native exit proof.

The private Managed image input/profile is inert until an explicit compatible
fixture option is selected. It refuses mixed producer modes, active/hidden/foreign
fixture data and mismatched original host, source, Model and pinned checkpoint
identity. A foreign storage organization is refused before local weight IO.
Trusted prelaunch registration reuses original current input checks and original
scoped Model/workspace owners; it seeds no task, output, approval or native result.
Fixed environment overrides disable installation/acquisition and preserve the
original unpinned requested-ref metadata, OIDC/TLS/database/text-sidecar ownership
and existing deadlines/resources. A pure layout is not physical source proof;
real authority, engine, PostgreSQL/browser and native cleanup remain pending.

The private Managed image process observer preserves the exact original spawn
receiver, arguments, thrown error and returned ChildProcess. It records only the
fixed installed-venv Python/main.py/root selection. It never launches, inspects,
stops or replaces a process. Observation failure cannot alter a successful spawn;
it instead denies a later snapshot. Closed passive selection and IPC records bind
one current run/source/server/parent/image identity. Getters, proxies, hidden or
unknown fields, missing/multiple/overflowing launches, changed or exited original
children and stale host identities refuse admission. A snapshot is only an input
to later native handle admission: it proves no exit, no-entry, cleanup, output,
task or parent pass. Component tests cannot qualify complete host/native shutdown
or real model/browser/PostgreSQL outcomes. Every existing policy and failure remains.
Capture the passive matching facts before the original spawn and recheck them
after it returns. A wrapper cannot rewrite a foreign entry into an accepted image
identity or hide a matching entry by changing its script or working directory.
Pre-call observation errors still permit the exact original call and preserve
its own thrown error or returned child; they poison qualification only.

The explicit Managed image fixture clears inherited image flags and refuses
mixed producer modes before allocation. Original scoped PostgreSQL input records
are prepared before app startup; no task, approval, output or execution result is
seeded. The server requires a test IPC parent, exact current run/source and fixed
storage/runtime/offline installed-engine overrides. Only that private mode wraps
the original spawn and restores its own wrapper after original shutdown.
Nonce-bound closed IPC messages carry bounded process identities, not commands,
paths or native results. Native observers verify the original server/root and
image/server/root chains. Original shutdown acknowledgement, zero server exit,
original child pipe closure, validated image exit and successful native observer
outcomes/closure are all required. Missing-worker or failed observer proof cannot
be replaced by a stopped status or empty list; app facts may remain independently
confirmed while image cleanup stays unqualified.

Only an exclusive fixed-profile allocation mints retirement. Its captured
directory identity, current source and regular/no-link file walk are rechecked
before bounded removal (4096entries, depth24,32MiB per file,128MiB total), matching
the existing Desktop cleanup envelope. No caller DTO or status boolean can mint
the original native proof. Source mismatch, replaced roots, linked/oversized data
and unknown/failed proof retain files. Only the successful real journey retires
its fresh profile, after browser/SDK/original server and isolated database
shutdown; failed evidence and borrowed model/engine/cache data are preserved.
Model read revocation uses current original membership withdrawal on this one
server. No Managed client-registration-removal pass is inferred; that remains
the separate original Managed Asset journey. Desktop paired-client removal is
unchanged. Actual execution remains explicit after reviewed source and authority;
controlled peers and imports cannot qualify native/model/host/parent outcomes.
No read/header/body, runtime/resource/storage/retry or supplier policy changes.
Capture private snapshot envelopes without traversing nested values. Only the
existing Node-safe observation codec may inspect the opaque observation; nested
proxies, getters and unknown children cannot execute hooks before nonce/type
refusal. The owner requires its trusted source publisher before retirement.
That publisher writes an exclusive flushed host/image record (at most128KiB)
outside the profile. Publication failure keeps the profile; the final summary
follows retirement. Controlled tests also register scratch cleanup before any
setup await and recheck the captured original scratch-directory dev/ino. A
replaced or unknown scratch root is retained, never recursively removed.


Image qualification must not turn an uncertain MCP write into a proven refusal.
The connector can withhold a reply after an effect, so a plan-step 403 can remain
operation-unconfirmed. Negative host tests use one original authenticated fixed
request, exact 403/forbidden, unchanged pending or revoked approval state, and
independent original task/saved-image checks. A later refusal cannot qualify an
earlier uncertain mutation. An unchanged child-process count alone cannot prove
no new generation in a running engine. These tests grant no retry, native exit,
profile removal, broader permission or parent qualification.


The approved test-only image installation is trusted constructor data, not a
request or environment selection. Capture at both original bootstraps rejects
proxies, accessors, inherited option environments, malformed/extra fields, relative/remote roots and production
before side effects. Copy and freeze the single normalized local root. The
private entry supplies only its fixed validated profile and qualified installed
input. Original installer/status/ref, managed Python and safe checkpoint checks
remain; auto-install stays disabled in this fixture. Storage/runtime/text/cache
ownership is not borrowed. Pin the fixture's existing server port explicitly;
do not replace sources, share a process or add a producer. Original actor,
client, tenant, workspace, consent, serialized admission, resource/retry,
five-second read and native/profile retirement controls remain. Preserve old
failures, unknown profiles and borrowed data. Controlled tests qualify source
and registration only; genuine image execution and cleanup require real-host
evidence. Unavailable proof retains files and qualification remains pending.
