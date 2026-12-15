> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

The original browser plan popup/chat routes decode image generation and reviewed-
output import views only when their original owner supplies the
stable-read publisher. Current browser proof, exact origin/framing, finite body/
reply limits and final publication checks remain required. Known metadata flags
enable decoding only; external image execution is a separate connection.

The sibling private System POST is
`/api/headless/browser/delivery/system-contents`. Its exact central policy is
non-public WorkspaceRead/AssetRead; method/case/path variants remain denied.
It reuses the original document proof, origin/framing, call/deadline limits,
finite delivered-position input, one-time serialization, 8 MiB reply cap and
final publication checks. It grants no agent access or native host activation.

The private `/api/headless/browser/delivery/asset-contents` POST retains central
WorkspaceRead/AssetRead policy, exact same-origin framing, original authenticated
document proof, the 32-request cap and five-second deadline. Its finite request
contains no caller-selected Asset or source. It serializes complete app-only
contents once, denies replies above 8 MiB, and rechecks current authority before
sending. Errors expose no saved source. This route enables no agent tool or host
activation; the composed owner remains default-off.

Managed headless requests keep their 12-second body/ordinary-response deadline.
Only a decoded plan-step request with a still-current original caller can extend
response execution to the fixed 75-second total budget. The clock starts at
initial admission; parsing time does not add another window. The same timer,
current caller, eight-request cap, data limits and final publication fences remain.
The extension permits cold startup, not another permission or automatic retry.

Configured training review accepts explicit `current-files` mode under the
existing authenticated read route and original client/workspace policy. Keep
an independent copied request proof and correlate the returned mode and finite
summary. Reject cached downgrade, unsolicited current data and private file
locators. Default review remains cache-only; no new route, Save or runtime
authority is introduced.

The managed headless agent adapter declares exact POST read and author routes
under the existing organization API policy. The host must provide active
handlers before the routes accept an agent. A distinct verified client,
explicit organization, compact JSON and a current request are required.
The adapter bounds input, response size, active requests and time. The
shared application service owns write scopes and the saved-result receipt.

Trusted host composition can enable `workflows.list`, `workflows.prepare` and
`conversation-tasks.read` on the existing agent read route. Unconfigured routes
keep them unavailable. The adapter captures a detached exact request before the
handler runs, rechecks current access and validates a closed correlated reply.
Unknown/private fields are denied. Separately approved conversation-session
handles require the independently captured, synchronous conversation capability
both before and after the read. Host metadata lists only configured operations.
These reads grant no
conversation execution or window permission.

Managed browser consent uses a separate exact POST route. It requires the
configured HTTPS browser origin, same-origin fetch metadata, the verified
browser registration and current workspace access. After registration, a
private tab proof in a header identifies the exact document. Responses
are uncached and the route cannot grant access to other application data.
Separate delivery, acknowledgment, context challenge and context publication
POST routes accept only the exact active lease. Polling retains bounded audit,
while acknowledgments and publication use the standard audit path. Replies
recheck current authority, use the browser proof, and retain the origin and
request size limits.

Dataset preparation exposes authenticated asynchronous lifecycle routes:

- `POST /api/dataset-preparation/start`
- `GET /api/dataset-preparation/tasks/:requestId`
- `GET /api/dataset-preparation/tasks/:requestId/review-page`
- `POST /api/dataset-preparation/tasks/:requestId/approve`
- `POST /api/dataset-preparation/tasks/:requestId/cancel`

The central deny-by-default route policy requires artifact write for start,
approval and cancellation. Task status and the exact GET review-page route require
artifact read. Review-page handlers also require the owning workspace, principal
and current report fingerprint; the application bounds the requested page.
Other review-page methods and child paths remain denied. Handlers derive principal and organization context from
security middleware, normalize workspace context, return sanitized envelopes,
and delegate ownership and business rules to the application use case.

Context Management uses two authenticated command routes:

- `POST /api/context-management/read` for source inspection, generation start
  and status, browser list/detail/query/rebuild, and task list;
- `POST /api/context-management/write` for save, discard, cancel, and delete.

The central policy requires `artifact:read` and `artifact:write` respectively.
Each route also rejects actions belonging to the other route, reconstructs the
shared command contract, injects authenticated actor/workspace context, and
returns sanitized envelopes from the shared application facade.

Governed Add data tasks use `POST /api/ingestion/tasks/execute`. The body carries
an explicit workspace id plus one normalized acquisition command. The central
route policy requires authenticated artifact read/write scope as appropriate,
the global JSON ceiling bounds the request, and append commands are additionally
limited to the recommended 1 MiB transport chunk. Byte arrays are reconstructed
as `Uint8Array` by the shared contract. Task/source ownership, progress,
cancellation, refresh, and cleanup remain application responsibilities.


`GET /api/workspaces/summary?workspaceId=<id>&page=<finite-page-kind>` requires
workspace read scope and delegates to the application workspace/group authorizer.
Unknown request fields/pages are rejected; missing authority or service wiring
returns a sanitized unavailable envelope. Responses contain fixed scalar metrics
with independent availability, never catalogs, model paths or release locks.

Headless completed-download review uses the existing exact
`POST /api/headless/agent/read` route and `models.review-download` operation.
The optional host reader requires original plan-client/workspace ModelRead
authority. The route keeps a copied task/plan target and independently decodes
finite replies; private fields, a wrong operation or displaced lineage deny.
Current request authority gates final disclosure. A not-ready review stays
not ready. Historical verification grants no current file, save or runtime rights.

Headless Model cancellation uses only exact
`POST /api/headless/agent/model-task-control`, under workspace read and Model
read/write scopes. An explicitly configured host handler and the original
plan-review registration are required. This is separate from read routes.
Copy the selector and validate finite owner-derived lineage before publication.
Capture the original authority callback before body parsing and require immediate
boolean true at admission, dispatch and publication. Callback replacement,
promises, thenables and exceptions cannot restore authority.
Validation, missing-handler and host errors are definitive only before handler
entry. The same errors returned after entry are unconfirmed.
A thrown or malformed post-dispatch result is unconfirmed; withdrawal suppresses
disclosure. No acknowledgement proves native shutdown/cleanup or grants retry.
Default missing handlers cannot dispatch. Existing framing, concurrency,
authentication, organization and request-lifetime bounds remain intact.

## Managed approved training connection

The production server reuses the shared original host-lifetime resource snapshot.
Only configured Managed composition waits for that snapshot before registration;
`waitForAssetFoundation` covers the same original readiness owner. Shutdown immediately retires browser consent and original task admission,
then waits for pending registration before cleanup. Late observations cannot
create a new admitting host. The normal
unconfigured path keeps synchronous registration and its ordinary worker profile.

Saved-input factories receive the original frozen organization/actor/client and
workspace scope. Metadata, approval and execution compare every independently
active resource field. Runtime configuration is trusted and receives no request
payload. The scoped Model registry, byte readers, original Foundation, task book,
reconciler and bounded local storage retain accepted work after the outward HTTP
request ends. Unknown/partial support has no ordinary training fallback.

The authenticated API and existing official MCP plan-review/control modes expose
input review, approved execution, retained progress/cancellation and current-file
result review. Both browser popup and chat use the existing document proof and
consent renderer. Save requires a separate exact approval and atomic registry
publication. Its final response refreshes the original task/file proof outside
the metadata transaction under the surviving document lifetime; it cannot borrow
a retired decision view. Training consent grants no Save or publication.

Controlled tests use real Root composition, SQLite serialized stable reads,
authenticated loopback API, official MCP/TLS, original Foundation reservation and
filesystem Model Save with synthetic worker replies. This is not PostgreSQL/RLS,
physical worker, resource, cleanup, paired-UI, model-quality or parent qualification.
ADR49 cooperative storage and the separate protected-service work remain intact.

## Managed approved message route

The fixed POST `/api/headless/agent/conversation` accepts only the shared approved
turn envelope and bounded text/key/target fields. The central API policy requires
workspace/asset read-write and runtime/model read. The registered agent, current
request and original synchronous `canConverse` capability are independently
required. Missing handlers, browser/plan clients, promised authority, host changes,
extra fields or private replies fail closed. Capture methods and detach/freeze
the exact target before awaiting the original host. Repeat permission and closed
reply validation before disclosure. A successful reply contains only turn/run
IDs; it grants no new message, model download, Save or publication authority.

## Managed lifecycle read boundary

The existing authenticated Headless agent read route accepts
`systems.lifecycle-inputs` only with a configured plan-review handler. It captures
an independent exact selector before the original host callback and validates
the whole passive reply before sending it. Private/unknown fields, a substituted
system/revision/build/release, mixed success/error envelopes and current-authority
loss deny without exposing internal diagnostics. Discovery filters the new
operation unless that planning path is configured. Original inner workspace,
Asset, Model and Artifact policies still apply; route admission is not authority
to build, publish, deploy or run. No route or route-policy scope is added.

The original authenticated Headless read route independently captures and correlates `systems.prepare-design-change` against its exact host/workspace/System/base/edits/key. Only configured plan-review handlers admit it. Active, private, mixed or foreign replies become finite unavailable failures. Original current identity, framing and limits remain authoritative; this read performs no Save.

Managed System design submit and run-step reuse existing authenticated plan routes with an explicit `allowSystemDesignChanges` capability forwarded from the original Root. Original business policy and approval still govern effects. The original stable publication fence must remain current through reply dispatch. Existing routes and authentication are unchanged.

The authenticated agent read route accepts `systems.prepare-build` only with
the existing plan-review owner. It captures the exact passive target before
the handler, independently validates the whole reply, then rechecks current
authority. Mixed, foreign, private or active replies fail closed. Discovery
omits preparation outside plan-review configuration. No build starts here.

## Approved System build transport

Existing authenticated plan-review/plan-step routes project a separate trusted `allowSystemBuilds` flag. No request body or claimed identity enables it. Preserve original organization/client/workspace authorization and bounded passive framing. Decode a build reply only with explicit support and exact plan correlation; the original domain owner must publish its accepted reference under the existing stable-read boundary. Existing read routes expose truthful build lifecycle status. This transport grants no release, deployment or runtime authority.

## Explicit System build cancellation

The existing authenticated plan-step POST accepts the closed `systems.cancel-build` operation only when original captured build support and its cancellation handler are present. Header/body limits, fixed route, organization/client binding and ordinary short deadline remain unchanged. Publish only through the original owning stable-read callback. Unknown or malformed post-effect results are unconfirmed, not safe input rejections. Cancel is independent of renewed plan approval but always requires current original role and accepted ownership.

## Scoped System-test task controls

The configured plan-review registration forwards allowSystemTests and original task/Stop handlers. The existing POST /api/headless/agent/plan-step accepts systems.test-task and systems.cancel-test with closed exact-target inputs. Keep ordinary response deadlines, original authentication, organization/client/workspace policy and bounded passive framing. Task DTO validation never replaces the original stable publication proof. Missing proof, changed authority, active replies and foreign facts deny disclosure. Test acceptance, case results and confirmed cleanup remain separate facts. MCP and installed-host qualification remain pending.

## Exact internal System release routes

The existing authenticated Headless read/review/step routes accept finite release preparation/comparison and separately approved publication only through configured original owners. Decode detached replies against the original request and suppress unknown fields. The existing same-origin browser consent route requires stable-read publication of release approval previews and decisions under their complete scopes; a missing publisher cannot be replaced by an unchecked JSON response. Original tenant, credential, document, channel and current-permission checks remain in force.

The original authenticated headless read route accepts published System status
and exact operation preparation only through configured plan-review support.
Capture a detached frozen target before awaiting the handler; correlate the
strict safe reply against that original proof before publication. Discovery
includes only operations actually advertised by that configured host. Preserve
current caller checks and original HTTP/byte/time limits. No new endpoint,
command, approval, runtime or window authority follows from these reads.

Configured headless plan-review transports now accept the original standalone
`systems.invoke-lifecycle` plan and its bounded completed/replayed outcome.
Explicit operation support is required. Existing pairing/authentication,
workspace scope, original popup/chat consent, current permissions and the
one-use original publisher still govern every request. No selector, release
approval or window grant authorizes an action. Uninstall retains System data;
unsupported rollback remains denied. This transport integration uses the
original host step owners; production Root/native activation and installed-host
qualification remain separate pending work.

The exact POST routes `/api/headless/agent/user-input` and
`/api/headless/browser/user-input` retain centralized workspace/asset read policy.
The agent path requires its registered agent purpose; the browser path requires
same-origin headers and its existing authenticated document proof. Only ordinary
list/read/answer is available in the browser envelope. Both routes detach and
validate bounded results before the final original delivery fence. They enable
no provider request, window takeover, approval, arbitrary endpoint or private app
result read.

## Managed images

The complete original Root image connection enables four bounded image reads on
the existing agent read path and approved generation/import on plan-step. The
separate exact POST `/api/headless/agent/image-task-control` accepts only image
Stop, under workspace read and Model read/write policy. Production admission
requires the plan-review registration; ordinary agent/browser identities cannot
substitute. Checkpoint preview also requires original Model source consent.

Only an explicit current non-image step may delegate to ordinary execution.
Malformed, replaced or unknown image outcomes refuse. Copy and correlate all
replies before final currentness checks. Successful steps publish once through
the original stable-read boundary, with fresh clock, policy, source and request
checks before send. Normal HTTP closure after a confirmed send does not make
that send unknown; it proves no native cleanup. Retain transient text bounds and
separate import approval. These routes provide no generic upload, installer,
provider fallback, adoption or retry authority.
