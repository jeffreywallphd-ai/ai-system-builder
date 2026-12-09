# Runtime Port

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

Application runtime orchestration depends on this port, not concrete adapters.

- `RuntimeExecutionPort` consumes `RuntimeExecutionRequest`
- returns `RuntimeExecutionResult`
- can emit optional `RuntimeExecutionEvent` updates through handlers

Concrete Node/Python integrations belong in runtime adapters, which implement this port.

`DatasetPreparationSourceHasherPort` verifies authorized OCR input bytes independently
of optional dataset-version storage. It returns canonical `sha256:` plus 64 lowercase
hexadecimal characters. The existing storage SHA adapter satisfies this thin role;
hashing does not authorize an artifact or permit a caller-supplied runtime map.
OCR stage owners remain private to application orchestration. Unconfirmed
allocation, cleanup or start effects retain their exact attempts and prevent
another OCR admission; no port exposes an arbitrary cleanup or reset operation.

`LocalDatasetPreparationAdmission` is trusted internal wiring for the separate
local provided-row start path. It is never serialized in a command or context.
The host must bind durable plan/actor/source identity and acknowledge one exact
issuance before runtime warming or dispatch. A callback is not user authority.
The profile verifies at most four 4 MiB structured sources, requires local JSONL
and quality review, and retains at most four pending attempts. Runtime-stop proof
and confirmed cleanup release unknown staging; timeout, lost permission and a
missing task record do not. Public Headless execution is not composed by this port.

`RuntimeTaskRegistryPort.startTaskWithoutInstalling` is an optional internal
Context-only capability. Missing support must not fall back to `startTask`.
Its closed result distinguishes accepted work, a proven absence of business task
dispatch (`unavailable`), and an uncertain start (`unconfirmed`). A throw is
uncertain, not a nonstart proof. This port grants no model download, dependency
installation, physical readiness or user approval. Ordinary starts keep their
existing preparation policy.

The Python port has its own installed-only Context start. It preserves that
restriction in the owned worker's automatic recovery; the generic registry must
not substitute ordinary Python start. A foundation without an explicit verifier
or bound host admission refuses this path. Only trusted host composition binds
the one-use admission callback; it is not a serialized client permission.

## Original conversation task ownership

`prepareConversationTask` is an optional in-process capability. Preparation
starts no model. It captures the request/admission and returns one original
start/read/cancel/cache/refresh owner. An explicit healthy older worker may
return no capability; that supplies no physical credit. `releaseUnused` closes
only proven unissued preparation. Initial model dispatch repeats the original
admission after token preparation; physical observation and original cancellation
do not renew business permission. The permanent cache means original native and
Node work finished, not that a result was approved. Unknown cleanup remains
retained until separately qualified original shutdown/restart proof exists.

## Original Context foundation ownership

`PythonRuntimePort.prepareContextTask` is an optional private in-process
capability. It captures an existing owned-ready worker and trusted original
admission; preparation does not start or install a worker or a model. It returns
one original start/read/cancel/cache/refresh handle. Only confirmed healthy
legacy capability absence returns no handle. A modern failure never selects a
fallback. Registry and application consumers must separately bind this handle;
its presence alone changes no public Context path or global automation admission.

## Private original Context registry handles

`prepareContextTask` and `prepareContextTaskWithoutInstalling` carry one original
Context owner through the task registry. The latter requires the existing
verifier-backed installed-only runtime capability and its separate readiness
callback; it never falls back to ordinary startup. Both capture a caller-supplied
request ID and bounded passive Context data before admission or readiness awaits.
Missing structural support supplies no proof. Only the original Python producer's
confirmed healthy legacy absence returns no handle after preparation.

The returned in-process handle maps original results to existing task DTOs. It is
never reconstructed from generic history, listed, serialized or adopted by ID.
Physical cache, original result access and unissued closure remain separate.
Application consumers and host/global automation still require their own wiring.

Known original non-dispatch now has an idempotent `releaseUnused` result. It
requires the same closed/no-effect/settled capability and zero pending frames;
positive physical cache, lost replies and unread results do not imply no-effect.
The registry consults that explicit original proof after a refused lower start,
and rejects generic start replies naming any private Context owner before history
mutation or publication. Independent failing regressions and the unaccepted r133
review remain preserved; the corrected source has its own full qualification.

## Original structural-validation task ownership

`prepareValidationTask` is an optional fixed in-process Python capability using
the same prepared-task contract. Snapshot the bounded registered-model request
before awaits. Each handle permits one issue and only its own original control
operations; absent/unknown support supplies no physical credit. Never serialize
the admission or handle. Original physical cache, unused preparation and current
business result permission remain separate. Its Foundation receiver keeps one
bounded immutable terminal DTO before a post-await permission check. Every cached
read must pass current authority again. Retaining data cannot prove completion
or grant generic ID access. Registry/router/application/host/global/restart and
parent qualification require their own evidence.

## Original validation in the shared registry

The optional registry `prepareValidationTask` carries the same fixed six-method
original capability through Python and shared routing. It uses ordinary readiness;
Context keeps its separate ordinary and installed-only paths. One private identity
map fences both families against generic dispatch and observation. Each receiver
retains one bounded immutable terminal snapshot before its post-await authority
check. Reading that snapshot still requires fresh original authority. Result
custody, physical completion and original non-dispatch proof remain separate.
Application consumers and host/global/restart qualification are still pending.

## Fixed original ordinary-download client

Trusted in-process callers can prepare one ordinary `ensure-model-download`
operation through `prepareModelDownloadTask`. The fixed private session captures
the original owned worker incarnation, token, request and workspace before issue.
It accepts only bounded passive ordinary Model data. Source manifests, transfer
selectors and caller-supplied completion selectors cannot enter this family.

Preparation, start and result reads require current host and business admission.
The original cancellation and metadata-only settlement paths remain available
for owned cleanup after business permission changes. Both retain the same captured
process and owner. Settlement includes the original progress-monitor exit. A terminal status, cancellation reply, lost start ACK or worker shutdown
cannot supply physical completion. The original terminal result remains private
until its authorized caller receives it. Generic task-ID operations cannot adopt
the prepared operation. Only explicit healthy older capability absence returns
the legacy selection; unknown preparation failures return a permanently unissued
handle. The conversation-only Managed facade excludes this unrelated capability.

The client alone does not enable ordinary application or host consumers. Registry
integration uses a separate fixed capability. Global admission, restart recovery,
approved-source transfer and parent qualification remain separate.
Focused inert transport/native tests provide software evidence, not a real download.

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

## Original ordinary-training preparation

`prepareOrdinaryTrainingTask` captures the existing normal training request with
trusted in-process current/allowed admission. Its fixed port is separate from the
approved-local training channel. The original prepared handle offers one start,
bounded status/cancel, physical settlement observation and genuine unused closure.
These methods grant no storage, candidate acceptance, registration or Save rights.

The Foundation holds its exact original launch and tracker through uncertain
starts, pending IO and unread terminal results. Generic task IDs cannot read or
cancel that job. Worker Stop and terminal status do not grant physical completion.
Cached terminal data stays private and permission-guarded after legal native
metadata pruning. Only explicit healthy older capability absence selects legacy
behavior without completion credit. This preparation port adds no worker
capability or registry/application/host/global activation.

## Original ordinary-training registry route

The optional fixed `prepareOrdinaryTrainingTask` registry port carries one
original normal training handle through Python and shared/Desktop routing.
Readiness and business permission remain separate from physical observation.
Reserve original associations before awaited handoff. Generic task IDs and
replaceable history cannot acquire this private handle or its terminal result.

Training retains the existing normal passive DTO and separate approved-local
channel. Result delivery stays permission-guarded and preserves original
terminal data after lower metadata retirement. Missing or uncertain proof
retains custody; only actual non-issue may close unused. No worker capability,
ordinary business/host/global activation or storage/review/Save right is added.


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
