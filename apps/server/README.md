# Server App

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

`apps/server` is the Node/Express server host entry point.

## Toolchain

- Runtime: Node.js + TypeScript
- Transport adapter: Express (`modules/adapters/transport/api-express`)
- Composition root: `modules/hosts/server`
- Build output: `dist/apps/server/src/index.js`

## Commands

From the repository root:

- `npm run dev:server` - start server in watch mode (`tsx watch`) for local development.
- `npm run build:server` - compile server host and shared modules with `tsc`.
- `npm run start:server` - build then run compiled output.

From this workspace directly:

- `npm run dev`
- `npm run build`
- `npm run start`

## Managed persistence and deployment

Production requires `DEPLOYMENT_SHAPE=campus-server`, `corporate-server`, or
`cloud`; each selects PostgreSQL and requires `DATABASE_URL`. Startup validates
configuration and schema, imports only allowlisted legacy JSON before API
registration, and never falls back to JSON after a managed shape is selected.
Production also requires `AI_SYSTEM_BUILDER_SECURITY_MODE=oidc-bearer`.

Set `AI_SYSTEM_BUILDER_MANAGED_HEADLESS_BROWSER_ORIGIN` to the exact HTTPS
origin that serves the thin client and its same-origin API paths to enable
browser consent. Enable the managed agent registrations and saved-state feed
first. Leave the setting unset where browser consent is unavailable. A path,
trailing slash, plain HTTP origin or unverified client configuration prevents
startup with this setting. Use browsers that send `Sec-Fetch-Site`.
The separate agent window route accepts requests only from the verified
agent registration. Consent and revoke belong to the browser document.
Set `AI_SYSTEM_BUILDER_MANAGED_HEADLESS_BROWSER_PRESENTATION=1` on a
consent-enabled host to enable saved-resource delivery, fresh context and
lease renewal. Leave it unset for consent-only operation. Presentation
still requires the user's approval in the exact browser tab.

Use `GET /health/live` for process liveness and `GET /health/ready` for sanitized
PostgreSQL plus artifact-storage readiness. SIGINT/SIGTERM stop the listener and
drain the database pool idempotently. Deployment templates live under
`deployments/server`; operations and compatibility policy live under
`docs/operations`.

## Hugging Face token configuration

- Managed OIDC deployments store one Hugging Face credential per organization
  under the server-owned provider-credential directory. Status is masked, raw
  values remain below the application boundary, and credential read/write
  routes require an owner, administrator, or operator.
- `HF_TOKEN` and `HUGGING_FACE_TOKEN` are deployment-local compatibility inputs.
  A managed deployment will not assign either value to every organization.
  Set `HF_TOKEN_ORGANIZATION_ID` to perform an explicit one-time assignment, or
  use dedicated tenant placement, whose sole organization is an explicit
  assignment target. The legacy token file is removed only after the
  organization credential write succeeds.
- Disabled-development and other deployment-local modes retain a single
  host-owned credential. Thin-client private/gated repository workflows still
  consume the credential only through the server application boundary.

## Privileged settings and repository creation

- Managed setting mutations require an authenticated organization role. Owners,
  administrators, and operators may change ordinary shared settings; changing
  the shared model folder or PyTorch/CUDA wheel index is administrator-only.
- PyTorch wheel indexes must be credential-free HTTPS URLs on
  `download.pytorch.org` under a supported `/whl/...` channel. Arbitrary package
  hosts, ports, query strings, and fragments are rejected before persistence.
- Publishing does not create a missing Hugging Face repository implicitly. The
  request must explicitly approve creation and choose `private` or `public`;
  the UI defaults that choice to private. Managed creation also requires the
  `provider-repository:create` capability and records the allow/deny decision.

## Local runtime state

Controlled artifact tests may supply `controlledHuggingFaceArtifactTransport`
to `createServer`. It forwards the existing artifact adapter's fetch and complete
Hub client ports. Either production environment rejects the option before
initialization. Incomplete bundles, accessors and proxies are refused without
reading their fields. The constructor captures the validated functions once.
Omission preserves ordinary provider composition. No API or production
environment setting enables this constructor option.

The Functional local artifact fixture uses throwing Hub/metadata-fetch transports
with bounded, argument-free counters. Brokered retrieval is a separate path and
is outside this guarantee. Its private-source fixture retains the existing separately
authorized provider path. These test ports do not replace permission checks or
provide an OS network sandbox. See [Functional host setup](../../docs/diagnostics/functional-host-setup.md)
for observation scope and the required real-route controls.

Controlled tests may supply the typed `pythonRuntimeEnvironmentPreparer`
composition callback. Both server entry points reject it in production before
initialization. It is never read from an API or environment flag; omitting it
preserves the normal managed Python dependency checks and propagates failures.
The preparation-failure integration regression uses a fresh real in-memory
structured store per case through the existing test seam, while still running
Foundation installation, HTTP routing and the owned supervisor. It asserts the
specific sanitized preparation-failure event as well as the public denial.
Separate file-backed server and whole-host cases qualify filesystem behavior;
this narrow regression does not establish filesystem bootstrap reliability.
Each entry point captures the option once. Every defined production override
and every nonfunction nonproduction value are rejected, including falsy values.
The qualification harness validates the exact fixed worker command, arguments,
cwd, loopback endpoint and isolated cache. The host still owns worker launch,
private rotating authentication, capability checks and termination. This seam
does not qualify real Python dependencies, models or hardware.

- `SERVER_STORAGE_ROOT` overrides server artifact storage.
- `SERVER_RUNTIME_ROOT` overrides server-owned runtime state for ComfyUI, Python worker caches, and managed runtime dependencies.
- Without overrides, server runtime state lives under `apps/server/.local/server-runtime`, which keeps dev runtime installs out of the source tree and separate from artifact storage.
- The managed Python worker is loopback-only. `PYTHON_RUNTIME_BASE_URL`,
  `PYTHON_RUNTIME_HOST`, and `PYTHON_RUNTIME_PORT` may select only a consistent
  `http://127.0.0.1:<non-privileged-port>` endpoint; wildcard, LAN, public,
  credentialed, HTTPS, and path-bearing values fail startup.
- Server composition generates and rotates the worker bearer credential for
  every spawn. Operators must not set, persist, or expose
  `PYTHON_RUNTIME_AUTH_TOKEN`; it is child-only launch state.
- The packaged Python worker owns the exact Context dependency declaration in
  `requirements-context.txt`. Normal managed-runtime setup installs it, and an
  explicit RAG create or query request performs the same asynchronous,
  one-flight check before starting work.
- Context dependency installation runs outside the server event loop and
  reports fixed, sanitized task progress such as local vector-database
  installation. Passive task and runtime status reads never install packages.

## Security modes and HTTPS startup

### `disabled-dev` (insecure local development)

```bash
AI_SYSTEM_BUILDER_SECURITY_MODE=disabled-dev npm run dev:server
```

- HTTP is allowed.
- Authentication is not required for protected APIs.
- Startup logs include a loud insecure warning once at startup.
- Use this only on a trusted local machine; it is not safe for LAN/shared networks.

### `lan-https-token` (LAN pairing + bearer token)

Required environment variables:

```bash
AI_SYSTEM_BUILDER_SECURITY_MODE=lan-https-token
AI_SYSTEM_BUILDER_TLS_CERT_MODE=auto-self-signed
SERVER_TOKEN_HASH_SECRET=<strong-random-secret>
```

Optional root overrides often used in local setups:

```bash
SERVER_STORAGE_ROOT=/path/to/server-artifacts
SERVER_RUNTIME_ROOT=/path/to/server-runtime
```

Behavior:

- HTTPS is required and there is no silent fallback to HTTP.
- Certificate/key files must be readable before startup completes.
- Protected APIs require a valid bearer token from LAN pairing.

### Certificate options

- `manual` mode: user-supplied certificate/private key PEM files via `AI_SYSTEM_BUILDER_TLS_CERT_PATH` and `AI_SYSTEM_BUILDER_TLS_KEY_PATH`.
- `auto-self-signed` mode: server generates/reuses a dev certificate/key in the server security store (or `AI_SYSTEM_BUILDER_TLS_CERT_DIRECTORY`).

`auto-local-ca` mode generates/reuses a local development CA plus server certificate for local/dev/LAN testing. Trust installation is manual. Self-signed certs enable HTTPS transport but browsers/devices may still require a trust exception or manual trust step.

Not implemented in this phase: automatic ACME/web-CA certificate provisioning, external reverse-proxy TLS termination mode, mTLS, OAuth, or production public-internet hardening.

## Manual mkcert workflow (no runtime dependency)

Example:

```bash
mkcert -install
mkcert localhost 127.0.0.1 ::1 <your-lan-hostname> <your-lan-ip>
```

Then run server with generated files:

```bash
AI_SYSTEM_BUILDER_SECURITY_MODE=lan-https-token \
AI_SYSTEM_BUILDER_TLS_CERT_PATH=./certs/localhost+lan.pem \
AI_SYSTEM_BUILDER_TLS_KEY_PATH=./certs/localhost+lan-key.pem \
SERVER_TOKEN_HASH_SECRET=<strong-random-secret> \
npm run dev:server
```

If you generate certs inside this repo, keep them out of git (for example under an ignored `certs/` directory).

### Dev HTTPS in `disabled-dev` (restart required)

Default `npm run dev:server` starts in `disabled-dev` with HTTP and no auth.

To run HTTPS while staying in `disabled-dev`:

```bash
AI_SYSTEM_BUILDER_SECURITY_MODE=disabled-dev
AI_SYSTEM_BUILDER_HTTPS_ENABLED=true
AI_SYSTEM_BUILDER_TLS_CERT_MODE=auto-self-signed
AI_SYSTEM_BUILDER_DEV_SECURITY_TOGGLE_ENABLED=true
npm run dev:server
```

- Listener protocol (HTTP/HTTPS) is selected at startup and requires restart to change.
- Dev security enforcement dropdown only appears when `AI_SYSTEM_BUILDER_DEV_SECURITY_TOGGLE_ENABLED=true`.
- Dev enforcement toggles auth behavior only (`disabled-dev` vs `lan-token-enforced`), not transport mode.

## Token handling and storage

- Pairing tokens are bearer secrets; do not share them.
- Server persists token hashes only in the server security store.
- Thin-client stores the bearer token through `pairedDeviceTokenStore`.
- Current thin-client browser persistence uses localStorage for initial LAN workflow; treat this as a convenience model, not hostile-browser hardened storage.
- Clearing client token forgets local pairing for that device.

## Manual smoke checklist

Detailed checklist: `docs/security/manual-smoke-test.md`.

### `SERVER_TOKEN_HASH_SECRET`

- Used to derive stable token hashes for credential lookup; this value is sensitive.
- In `lan-https-token` mode it is required at startup.
- In `disabled-dev` mode, if unset, the server falls back to an explicitly insecure dev-only default and logs a warning.
- Never commit this value and never log it.

Generate examples:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

```powershell
$bytes = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Fill($bytes); [Convert]::ToHexString($bytes)
```

- Do not put it in docs, logs, screenshots, or shell history where avoidable.
- Prefer a secret manager or user-level environment variable for routine local use.

## Dev security enforcement toggle (development only)

- Startup security mode (`AI_SYSTEM_BUILDER_SECURITY_MODE`) still owns HTTP/HTTPS listener protocol and requires restart to change.
- Optional dev-only toggle: `AI_SYSTEM_BUILDER_DEV_SECURITY_TOGGLE_ENABLED=true` (only active when startup mode is `disabled-dev`).
- This toggle only changes request-time auth enforcement (`disabled-dev` vs `lan-token-enforced`) for local testing.
- It does **not** switch a running listener between HTTP and HTTPS.
- Do not use this toggle as production security.

- Never commit generated private keys or token hash secrets; do not print secret values in logs.

No automatic trust-store installation is performed. Trust installation is manual; browser/mobile trust limitations apply. Do not commit private keys or SERVER_TOKEN_HASH_SECRET.

The opt-in disabled-development security toggle uses the existing nonpublic
`security:admin` policy. Initial explicit `disabled-dev` bootstrap remains
unauthenticated; once `lan-token-enforced` is enabled, missing/invalid tokens
and nonadmin scopes cannot change the mode. Listener/TLS posture remains
startup-owned, and LAN/OIDC startup does not enable this development toggle.
## Managed headless system authoring

The managed server holds the System Builder and saved-state feed used by
the browser and the headless agent. To enable the agent routes on a configured
OIDC/PostgreSQL deployment, enable `AI_SYSTEM_BUILDER_MANAGED_SAVED_STATE=1`
and specify the issuer's separate client IDs with
`AI_SYSTEM_BUILDER_MANAGED_HEADLESS_AGENT_CLIENT_ID` and
`AI_SYSTEM_BUILDER_MANAGED_HEADLESS_BROWSER_CLIENT_ID`. With both client
bindings unset, the agent routes are unavailable.

Agent requests use the already configured issuer, an exact organization
selection and an explicitly chosen workspace. Discovery provides a host
identifier and available read operations without enumerating workspaces.
The existing application membership and workspace policies control reads,
edits and receipt replay. Enabling the route does not enable document takeover.

To let a managed headless client send a plan for a person to review, set
`AI_SYSTEM_BUILDER_MANAGED_HEADLESS_PLAN_REVIEW_CLIENT_ID` to a third client
ID from the same issuer. It must differ from the agent and browser client
  IDs. The plan client can read workspace information, submit or check a
  proposal, and run the next approved change. Direct authoring, approval
  decisions, and window control require separate authority.
Provider model-source inspection is an additional permission. Leave
`AI_SYSTEM_BUILDER_MANAGED_HEADLESS_MODEL_SOURCE_READ` unset or set it to `0` to
keep previous client access without provider/key use. Set it to `1` only when
the separate plan-review registration may use the configured Hugging Face key
to inspect model metadata. Other values prevent startup. Agent/browser clients,
request fields and JWT claims cannot grant this permission. Download and run
approvals remain separate.
To allow approved Workspace actions from the independent plan client, set
`AI_SYSTEM_BUILDER_MANAGED_HEADLESS_WORKSPACE_ACTIONS=1`. Leave it unset or set it
to `0` to keep the existing plan profile. The server requires the separate
plan client, the current organization role, and browser plan approval. Managed
selection stays within the current connection workspace. Use the browser
Workspace chooser before connecting to a different workspace.
Configure the issuer to identify this client in each token it issues for
the registration. The server accepts only a typed access token with an exact
signed client ID for plan review. It also uses a signed client ID or
authorized party to refuse ordinary app routes to this client.
Staging checks the saved revisions and records the exact steps. If the
client sends the same proposal again, it keeps the original expiration time.
  Execution reads the exact plan and approval revision from PostgreSQL. It
  returns a saved reference once and recovers the same reference on an exact
  retry while approval stays current.

With the exact managed browser origin configured, the browser approval
endpoint can list, open, approve, deny, cancel or withdraw the signed-in
user's requests. The endpoint requires the current browser registration
and the proof for that document. Approval applies to the exact request and
revision the user opened. It supports the whole plan and one change at a time.

When configured Headless plan review supplies the dataset owner, the API forwards the explicit local-dataset capability into strict v4 plan and task-receipt decoding. Passive dataset status remains restricted to the plan-review client and exact accepted task association. Missing host capability fails closed; it does not fall back to general runtime commands.

The dedicated Headless plan-review client can request source-derived Context
packs when the host offers that capability. The API forwards the explicit v6
capability flag and keeps accepted-task reads on the authenticated plan path.
Both browser approval channels list exact saved sources and limits. This grants
no runtime installation, model download, provider call, publication or window
control. The result requires review and a separate save request.

## Headless fixed System tests

The server entry point forwards the original plan-review test capability and task/Stop handlers only for its plan-review registration. Existing scoped plan endpoints reuse the original approval ledger, role checks and stable publication boundary. No new public path, model permission or release authority is granted. A terminal test record permits ordering only. The browser client decoder, MCP tools and installed-host/PostgreSQL journeys require separate qualification.

## In-app assistant startup

The server uses `composeManagedApplicationHost` for its normal application
composition. The supported Windows Managed profile reuses protected organization
Settings and the same automation lane as original app and Headless operations.
Existing Managed authentication, saved-state and client-policy configuration is
still required. There is no extra public assistant activation switch. Unsupported
profiles retain the existing server features with assistant use unavailable.
Startup does not read provider keys or start provider, model or installer work.
The full authenticated browser and PostgreSQL journey is qualified separately.

## External approved image actions

The original plan-review registration can use the Root's complete image
connection. Ordinary agent credentials cannot use image controls. Check
`imageOperations` on current discovery; the flags describe configured support,
not an installed model, available RAM or engine readiness. The exact image Stop
POST uses `/api/headless/agent/image-task-control` with existing Model write
policy. Approved execution remains on the plan-step route. Each new request
rechecks the original actor and workspace; an ended request does not settle a
native task. Review and output import require separate consent. Focused route
and controlled Root checks do not replace actual-host/PostgreSQL qualification.


## Isolated image test installation

The trusted `controlledImageEngineInstallation` constructor option is available
only with an explicit test environment. Both server bootstrap and the original
Root capture one plain, own-data `installRoot` before initialization. Production,
active values, inherited option environments and non-normalized or non-local roots are refused. This is not an
API, Settings or environment-variable selection. Ordinary server placement and
the ignored `COMFYUI_INSTALL_ROOT` variable retain their existing behavior.

The private image entry supplies the option only from its validated fixed profile
and previously qualified installed engine. The same captured root feeds the
original installer, managed Python, supervisor, HTTP client and source readers.
Fresh storage, runtime, text-worker and cache roots remain separate. The fixture
sets `SERVER_COMFYUI_PORT=8188`; ordinary server default 8189 is unchanged.
Installed-only startup, status/ref/safe-weight checks, five-second reads and
native shutdown remain mandatory. The configuration event reports the selected
auto-install policy accurately. No engine is installed, repaired or copied.
Source and registration tests do not qualify actual generation or cleanup.
