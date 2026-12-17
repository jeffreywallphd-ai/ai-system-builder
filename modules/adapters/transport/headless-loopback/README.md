# Desktop headless loopback transport

When the Desktop host provides the Workspace action owner, a paired plan-review
client can use the existing plan-review and plan-step paths for one Workspace
action. The original grant and publishing checks apply throughout the request.
The same address, connection and body limits apply.

## Configured Desktop image operations

Root may provide one original `imageActions` handler and generation/import plan
flags. Plan-review pairings can then use the existing read and approved-step
paths plus `/aisb-headless/v1/image-task-control` for exact Stop. A read cannot
cancel. Missing handlers, mixed modes, foreign host/workspace, changed grants,
unknown fields and mismatched replies refuse before disclosure. Revalidate the
original credential, current HTTP delivery and reply target after asynchronous
work. A disconnected response never stops or releases accepted image work.

The same eight-request budget also bounds Root's pre-source authority refreshes.
All existing byte, connection, admission and timeout limits remain. Checkpoint
preview remains an ordinary five-second local read with no runtime setup.
Generation and separately approved import use the original approved-step budget.
Stop acknowledgement explicitly proves no physical completion. Controlled
protocol fixtures do not qualify an installed engine/model or native cleanup.

A decoded plan-step request with a current plan-review grant can wait up to
75 seconds for its response, allowing the existing 60-second worker startup.
TLS, headers, body receipt and ordinary responses keep their five-second limits.
Shutdown drains an already admitted plan step within that same finite budget;
it closes admission and sockets first. Other shutdown drains retain five seconds.
The longer wait grants no permission, retry, worker closure or cleanup proof.

## Approved Desktop training

The original plan-review client can read `models.preview-training-inputs`,
submit an exact resource-bound `models.train` plan, run its approved step, read
original progress/current files, and propose a separate `models.save-training`.
Host, workspace, client and current business permission remain authoritative.
`models.cancel-training` uses the separate model-task-control endpoint and its
own closed request/reply codec. Acknowledgements prove no worker shutdown.
The transport copies and correlates replies before final grant waits. Read
requests cannot cancel; missing host handlers grant no fallback.

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

The transport binds an OS-selected HTTPS port on 127.0.0.1 and generates a
certificate for that listener only. The client verifies the exact SHA-256
fingerprint supplied by the desktop before the request attaches to the TLS
socket. It accepts compact UTF-8 JSON over POST at fixed routes for one-use
pairing, finite reads, and capabilities that the host has enabled. Requests
after pairing require the scoped client credential.
Each read also receives a trusted HTTP lifetime fence. Source inspection checks
it after asynchronous authorization and immediately before lazy SDK, credential
and provider access. A disconnected or finished response cannot start late
provider work. This ephemeral fence is separate from registration authority and
does not cancel independently accepted business tasks on client disconnect.
Requests with another Host, an Origin, or forwarding headers are denied.
Do not use the connector through a browser, reverse proxy, or remote relay.

The optional plan-review route accepts plan submission and status reads.
Its separate credential is scoped to one workspace. The status response shows
the exact proposal fingerprint, current decision, expiry, and approved step
count. The agent must use a verified human approval channel for any decision.

The companion `/aisb-headless/v1/plan-step` route accepts the exact host,
workspace, proposal fingerprint, approval revision and step number. It runs
only the next approved saved change. A repeat with the same approval returns
the saved receipt. A skipped step or a changed approval needs a fresh status
check. The app reads the operation details from its saved plan. Desktop
enables the two routes for paired plan-review clients when the app owns the
platform transaction. A decision withdrawn after a saved change stays
withdrawn, and the connector withholds that step's reply.

The adapter limits connection count, header and body bytes, request admission
and concurrent requests. Shutdown closes admission and sockets and waits for
admitted work before allowing persistence teardown. The desktop separately
closes its in-memory authority during app shutdown. If the wait expires,
shutdown is unconfirmed and can be retried. No request or bearer bytes enter
logs. The app starts the connector only after explicit desktop confirmation;
see ADR-0047 and the Headless System Builder threat model.

System design plans require the original configured `planReview.allowSystemDesignChanges` capability. The paired credential does not approve its own plan. Existing submit/status/run-step endpoints retain current client/grant, expiry, exact approval revision, ordered effects and original reply validation. Default-off or changed capabilities deny new design effects.

## Scoped System-test task controls

With the original explicit allowSystemTests capability, the existing plan-review and plan-step endpoints accept fixed test plans and exact started/replayed references. POST /aisb-headless/v1/plan-step also accepts systems.test-task (task or plan-step selector) and systems.cancel-test (exact task, plan, approval revision and step). Both retain ordinary response deadlines, original TLS credential/workspace checks and closed passive codecs. Publish successful task replies only through the captured original publication callback. Stop acknowledges requested cancellation; cleanup remains pending until the owner confirms it. These operations enable no models, executable facets, release or deployment.

## Separately approved System releases

The existing paired read and plan-step routes carry closed release preparation/comparison and exact standalone release decisions. The trusted host advertises release execution only with complete original publication configuration. Original pairing, channel grants, expiry and revocation still govern every response. Publication returns only a correlated immutable release reference; retry uses the original plan/key/approval and its causal receipt. No new endpoint, artifact write, runtime Start or external publication is introduced.

Configured headless plan-review transports now accept the original standalone
`systems.invoke-lifecycle` plan and its bounded completed/replayed outcome.
Explicit operation support is required. Existing pairing/authentication,
workspace scope, original popup/chat consent, current permissions and the
one-use original publisher still govern every request. No selector, release
approval or window grant authorizes an action. Uninstall retains System data;
unsupported rollback remains denied. This transport integration uses the
original host step owners; production Root/native activation and installed-host
qualification remain separate pending work.

The optional `/aisb-headless/v1/user-input` endpoint uses the existing pinned TLS
connector, credential verification, byte/concurrency/rate limits and final Root
publication fence. A credential's original lifetime owns the question; socket or
response closure only ends that delivery. No new pairing permission or generic
execution endpoint is introduced.
