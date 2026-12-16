# Context Pack: Server Host

- Managed assistant Settings uses the original permission services, a finite
  provider set and Windows-protected organization credentials. Defaults use an
  explicit organization partition and original owned transaction/precommit check.
  Settings use cases capture their original request before awaits; old global
  assistant defaults are ignored and retained. Unsupported protection/composition
  retains legacy Settings with no assistant plaintext/global fallback. Actual
  full assistant/provider journeys remain separate from focused wiring tests.

- Headless saved-model reads require plan-review and current workspace/model
  policy. The shared lazy factory pins the active organization document facade
  to a concrete partition before registry reads; it never creates Model/runtime
  features. Actor/currentness and exact reply checks surround awaits. Managed
  API and MCP independently minimize/correlate replies. Recorded status grants
  no runtime, supply, license or quality qualification.

- Pack name: `server-host`
- `models.preview-source` reuses the configured credential-aware provider through
  a separate lazy organization-pinned owner. It needs the default-off operator
  switch `AI_SYSTEM_BUILDER_MANAGED_HEADLESS_MODEL_SOURCE_READ=1` and exact
  verified plan registration. Existing client access does not expand. Current model/credential
  policy fences every request and egress; API/SDK recheck the metadata digest.
  Its4second profile grants no download, byte, rights or runtime qualification.

## Purpose

- Guide server host composition and HTTP transport adaptation without boundary drift.
- Keep `apps/server`, server host wiring, Express routes, and thin-client API behavior aligned to shared contracts and use cases.

## Use When

- Working in `apps/server`, `modules/hosts/server`, or Express API transport adapters.
- Adding/changing server route registration, middleware, HTTPS/security mode, server runtime ownership, storage/runtime root composition, or thin-client API behavior.
- Diagnosing server-backed thin-client failures.

## Do Not Use When

- Desktop-only IPC/preload work.
- Pure domain/application/runtime changes with no server host or HTTP transport impact.

## Core Guidance

- Server is a host responsible for process lifecycle, configuration, and composition.
- Express is a transport adapter, not the application architecture center.
- Keep route/controller code thin and delegate use-case behavior inward.
- Managed published-system runtimes use provisioner-created per-instance
  PostgreSQL databases and distinct least-privilege runtime roles. Runtime code
  never receives provisioner authority and host shutdown drains runtime pools.
- Keep API contracts as transport specializations over shared envelopes and operation identities.
- Keep HTTP request/response details out of domain/application models.
- Pass small JSON-serializable host context inward; do not pass framework/session/window objects.
- Compose provider-backed storage, runtime readiness, security, and feature use cases explicitly in host wiring.
- Controlled tests may inject the existing artifact fetch/complete Hub client pair
  through the nonproduction `createServer` constructor. Both production settings
  refuse it before initialization. No API/env option enables the seam; normal
  composition is unchanged. Local Functional tests use throwing counters, while
  separately authorized private-source tests retain their real provider path.
- Thin-client is a server-backed surface over server capabilities; it must consume API clients rather than server internals.

## Host-Owned Runtime And Storage Roots

- Server may own runtime sidecars such as ComfyUI/Python when server is execution authority.
- `SERVER_RUNTIME_ROOT` is for runtime installs/caches.
- `SERVER_STORAGE_ROOT` is for artifact/storage records and must not be reused as a runtime root by accident.
- Server and desktop runtime roots/processes are independent by default; see ADR-0013 for cross-host runtime ownership.
- Server readiness providers read bounded status only and must not start/stop/install/repair runtimes.

## Current Implementation Shape

- Server host composes artifact-object storage, artifact-repo storage, Hugging Face provider configuration, security middleware, runtime readiness, model/image-generation/dataset runtime capability providers, and Asset Registry read/mutation seams where applicable.
- Asset Registry server routes are facade-backed and read-only for list/detail/resource-backed reads unless one of the approved controlled mutation wrappers is in scope.
- Approved Asset Library mutation wrappers are narrow: register resource-backed view, finalize generated output, import external repository object, and localize external repository object.
- Workspace-aware server APIs accept explicit workspace context and must not fall back to global records for workspace-scoped resources.
- Thin-client workspace create/select/switch behavior is server-authoritative; the thin-client must not derive authoritative workspace ids from display names.
- Opt-in managed System Builder saved-state polling uses the existing OIDC,
  organization and workspace authorization checks and the bounded PostgreSQL
  journal. A cursor from a different worker requires a fresh scoped snapshot.
- The existing managed verifier may expose a typed access token's signed client
  ID internally. The identifier gives no scopes or browser document authority.

## Key Constraints

- Do not accumulate business logic in routes, controllers, or middleware.
- Do not bypass use cases by calling persistence/storage/runtime/provider adapters directly from routes.
- Do not expose host composition objects, repositories, token stores, runtime adapters, provider clients, or local paths through APIs.
- Unknown `/api/*` routes should be denied by centralized route policy.
- Public API errors must be sanitized and preserve safe status/code details.
- Do not add server routes for pack import/export/install/activate, resolver execution, provider browsing, scans, byte reads, workflow execution, collaboration, or marketplace behavior unless canonical scope changes.

## Canonical Source Docs

- `docs/architecture/host-model.md` - server host role and thin-client positioning.
- `docs/adr/ADR-0003-host-model-and-transport-separation.md` - host/transport separation.
- `docs/adr/ADR-0013-host-owned-runtime-execution-and-feature-placement.md` - server/desktop runtime ownership.
- `docs/architecture/module-dependency-rules.md` - dependency and boundary rules.
- `docs/architecture/system-overview.md` - app/host/transport placement model.
- `docs/standards/coding-standards.md` - boundary-safe route and host code.

## Companion Packs

- `security` for route policy, HTTPS/TLS, token, pairing, and sanitized API errors.
- `runtime`, `runtime-installer`, and `runtime-readiness-binding` for runtime-owned server behavior.
- `persistence-storage` for storage/runtime root separation and artifact/model/dataset/image storage.
- `asset-kernel` for Asset Registry/Library and resource-backed view server routes.
- `desktop-implementation` only when thin-client UI/client behavior is in scope.
- `testing` for route/host integration and regression coverage.

## Common Over-Inclusions To Avoid

- Desktop/Electron details for server-only work.
- Runtime adapter internals unless the server task directly invokes runtime integrations.
- Treating thin-client concerns as automatic full desktop parity.
- Keeping phase-by-phase server route history in prompt context.

## Prompt Assembly Notes

- Typical set: `index` + `server-host`.
- Add `security` for route policy/auth/TLS changes.
- Add feature/runtime/storage/asset packs only for boundaries directly touched.

The Managed public training connection shares the Desktop resource snapshot and
original bounded owners. Input factories and the Model registry pin the original
organization; trusted runtime configuration receives no request data. Current
organization/workspace permissions, exact resource fields and browser/chat
consent fence every stage. Result saving is a separate exact approved step.
Actual PostgreSQL/worker/resource/cleanup and paired-host qualification remains
pending beyond synthetic Root/API/SDK tests. See ADR47 and ADR49.

## Managed approved conversations

- `AI_SYSTEM_BUILDER_MANAGED_HEADLESS_CONVERSATION=1` is a default-off trusted
  deployment capability for verified agent clients, separate from plan-review.
- Root reuses original delegated submission/reservations and original installed-only
  runtime owners. Preparation is passive and requires a currently runnable source.
- A random private replay key persists per organization. Owners/admins can replace
  or disable it in masked Settings. Preserve saved reservations across rotation.
- Accepted business ownership outlives HTTP/token completion; original policy,
  approval and host withdrawal still apply. Shutdown retires admission first.
- See the Server composition README, ADR47 and headless threat model. Synthetic
  source/Root/SDK checks do not provide physical host or model-quality evidence.

## Managed app chat

The optional original shared automation profile connects app chat to original
Settings, policy and handlers. Consult the server composition README and the
controlled conversational execution architecture for the private document-header
and request-local decision boundary. The bootstrap registers strict assistant
parsing before general JSON parsing. Local focused evidence is not full provider
or parent-roadmap qualification.

## Normal Managed assistant activation

Normal `createServer` uses `composeManagedApplicationHost`. The supported Windows
profile selects one original shared assistant over owned platform state and
request-scoped organization persistence. Original Root settings, protected keys,
current policy, shared admission and physical shutdown remain authoritative.
Construction reads no current tenant/key and starts no provider/runtime work.
Incomplete profiles keep base-host functionality with assistant unavailable;
proxy and competing selections are refused. Same-store and concrete partitions
keep only the original base host. Focused
wiring evidence is separate from authenticated browser/provider qualification.

External ordinary questions use `composeManagedHeadlessUserInput` under original
agent purpose, tenant/workspace policy and native shared admission. Browser input
uses the existing authenticated document proof and works without takeover
delivery/provider credentials. Public acknowledgement is not private result,
permission or native retirement proof. Actual installed-host question journeys
and modern MCP continuation have separate qualification tasks.

The Root's `questionTemplateResolver` loads only the fixed requested form, within
the original question invocation. Shared template preparation rechecks current
tenant/workspace policy and projects bounded saved-import IDs/names. Ordinary
chat and training-preference questions do not scan ingestion metadata. This
activation supplies no installed-browser or parent qualification.

Connected app questions reuse the current authenticated browser registration,
tenant and private document-proof header. The hook exposes only the current
workspace's data-only question port to the shared drawer, independent of delivery
flags/provider keys. Original scope retirement and backend authorization remain.
Focused tests do not replace installed-host or final roadmap qualification.

The focused Managed question journey uses the original browser proof and
synthetic saved imports without an internal provider key. Shared passive test
readers and permission controls serve both hosts. Natural expiry, disconnected
client refusal and membership retirement keep original ownership. Original
host/worker/database and SDK process cleanup is required; no provider or model
qualification is implied.
## Private original image sources
- The supported shared Managed Root selects the private image family only with
  original transactions, stable reads, request context and installed preparation.
- Reuse original `ordinaryImages.generation`, its output inspector and runtime.
  Preserve organization-pinned metadata/imports, source/IO/native closure and separate consent.
- Installed-only startup shares the ordinary startup/Stop frame. Normal mode/CUDA recovery stays ordinary-only;
  approved starts cannot install, repair or use an ordinary fallback.
- The private app forwards images through this same source and shared broker. Browser popup/chat reuse exact stable-read approvals and separate import consent.
- The external planner reuses that Root family and shared broker. Fixed API/MCP paths preserve original registration, current delivery, stable publication and task custody; source preview needs separate consent.
- Real model/engine, PostgreSQL, native lifecycle and actual-host qualification remain separate.
The isolated Managed image fixture can select its already qualified engine through the trusted test-only constructor option. Both original bootstraps capture passive local-root data and refuse production. Fresh runtime, storage, text-worker and cache ownership remain separate. Its existing server port is explicitly 8188; ordinary placement and port defaults are unchanged. Original installed-only startup, source checks, five-second reads and native/profile retirement still apply. Configuration and source tests are not a real-host pass.
