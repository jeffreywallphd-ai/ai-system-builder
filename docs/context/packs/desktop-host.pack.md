# Context Pack: Desktop Host

- Desktop image plan-review clients use the original private Root image factory,
  broker, lane and source. Registration owns accepted tasks; HTTP fences govern
  delivery only. The existing eight-request limit also bounds early authority
  refreshes. Only known ordinary saved steps may fall through. Image generation
  and Artifact import need separate approvals. Checkpoint previews use local
  metadata and the guarded inspector without loading Asset/image/runtime
  services. `imageOperations` advertises routes, never readiness or permission.
  See ADR-0047 and the Headless threat model; installed/native/final proof stays
  separate from controlled Root/TLS/MCP fixtures.

- Public approved training uses the original Root lifecycle and task book.
  Read `models.preview-training-inputs` for exact saved versions and active
  Settings → Runtime policy. Capture methods/replies before policy waits and
  retain all original read grants. Compose runtime-task admission before the
  first bounded reservation. Training, current-file review and separate atomic
  Save remain distinct. Controlled Root/SDK tests do not qualify physical
  workers/resources/cleanup or Managed production activation.

- Headless saved-model reads use `composeHeadlessModelMetadata` lazily, never the
  Model feature/runtime. Plan-review, workspace/model policy and immediate
  current-grant fences surround ownership/read/egress. The shared factory pins
  the organization store; the host revalidates passive exact-target replies.
  Metadata is not runtime, supply, license or model-output qualification.

- Pack name: `desktop-host`
- `models.preview-source` has a separate cached lazy provider owner. It requires
  newly consented `modelSourceRead` permission, a live HTTP read fence, current
  plan-review/model/credential-use policy and exact target/metadata-digest checks.
  Legacy clients keep prior access; re-pair through native consent for source/key use.
  Its4second provider profile preserves the5second route. This read starts no
  model/task and grants no download, byte, rights or runtime qualification.

## Purpose

- Guide desktop host composition and Electron boundary discipline.
- Keep `apps/desktop`, main/preload/IPC, and desktop bootstrap wiring aligned to shared contracts and use cases.

## Use When

- Working in `apps/desktop`, `modules/hosts/desktop`, Electron main/preload/IPC, window lifecycle, desktop runtime composition, or desktop workspace shell behavior.
- Diagnosing desktop IPC/preload/runtime-readiness failures.

## Do Not Use When

- Server-only API/host tasks.
- Pure application/domain/runtime work with no desktop host or IPC impact.

## Core Guidance

- Desktop is a host model, not the whole architecture.
- Electron and Electron Forge are desktop host/build tooling.
- Preload and IPC are transport/boundary mechanics, not business logic layers.
- Keep business policy and use-case orchestration in application/domain, not main/preload/IPC glue.
- IPC contracts specialize shared transport envelopes and use operation-derived channels.
- Desktop host composes adapters, runtime/readiness providers, credential stores, storage roots, and lifecycle behavior, then delegates inward.
- Desktop main verifies the required local Python installation before creating the shell, persistence, or application IPC. Startup failure shows fixed guidance on a loading-only window. See the Desktop setup guide for checkout-owned development provisioning.
- A hidden Desktop prerequisite owner can finish its setup after interruption
  of the foreground launcher. Its checkout lock prevents competing writes until
  it finishes. The [Desktop setup guide](../../../dev-tools/scripts/bootstrap/README.md)
  covers the durable installer fence and recovery.
- Host context passed inward should be small, JSON-serializable, and free of Electron/request/session/window objects.
- Desktop renderer should keep using preload/IPC even when a feature later delegates to a remote server.

## Host-Owned Runtime Guidance

- The managed Python adapter requires private current-child bound-ready proof
  before HTTP and never adopts a healthy pre-spawn responder. Keep worker socket
  exclusivity and captured launch/body fences; passive status must not launch.

- Explicit lazy Python foundation composition captures one endpoint for client
  and worker. With no port/base URL setting, use the bounded OS-selected loopback
  port adapter. Passive reads select no port. The temporary listener closes
  before launch; availability selection is not an atomic reservation or process
  authority. Retain authentication and uncertain worker/task lifecycle guards.

- Desktop local runtime roots are desktop-owned and separate from server runtime roots by default.
- Published systems use one host-derived contained SQLite database per opaque
  runtime instance. IPC/renderers never receive paths or database handles, and
  desktop shutdown drains all open runtime sessions.
- Published visual systems use a bounded dedicated-window registry and a
  separate minimal preload. Main derives release/session authority from the
  exact live main frame, denies navigation/popups/permissions/foreign IPC, and
  closes windows and conversation sessions before runtime and platform stores.
- Runtime readiness IPC depends on application `RuntimeReadinessPort` and shared runtime readiness contracts.
- Readiness providers must read non-starting supervisor/installer signals only.
- Runtime-backed start use cases may receive readiness guards; read/cancel/finalize paths should not be guarded unless the contract requires it.
- Typecheck the desktop composition closure when touching host wiring; `ts-loader` failures can surface as vague no-output errors.
- When wrapping ports for logging/lifecycle, spread the full existing port first and override adapted methods only.

## Asset And Workspace Notes

- Include `asset-kernel` when desktop work exposes Asset Registry/Library, resource-backed views, generated outputs, or asset mutations.
- Desktop Asset Library reads and approved mutations must flow through preload-backed clients, not direct imports of application services, host composition, repositories, providers, or persistence adapters.
- Public Asset Registry reads are workspace-aware and must carry `workspaceId` without global fallback.
- Approved Asset Library mutations are narrow: register resource-backed view, finalize generated output, import external repository object, and localize external repository object.
- Desktop workspace UI uses real preload/IPC workspace operations for list/create/read/save/clear active selection.
- Renderer code must not synthesize authoritative workspace ids, derive ids from display names, create hidden/default workspaces, auto-seed startup workspaces, expose pack installer UI, or treat active selection as authorization.

## Key Constraints

- Headless access follows ADR-0047. Reuse the running host's lazy providers and
  keep explicit interactive window authority separate from delegated requests.
  The versioned request decoder is not a listener, identity check, or readiness
  signal. Load the security pack and headless threat model before wiring it.
- The optional connector is dormant until native confirmation from the owned
  app window. Keep read, edit, and approved conversation registration distinct.
  Never expose pairing codes to preload or renderer. The existing desktop
  runtime owns admitted conversation tasks; drain the connector and retire
  those tasks before closing persistence.

- Do not turn IPC handlers into a miscellaneous service layer.
- Keep desktop transport translation thin, contract-driven, and sanitized.
- Do not leak Electron objects, raw paths, storage roots, env values, tokens, stack traces, process internals, or raw adapter payloads through IPC/preload.
- Do not put configured-server runtime calls directly in renderer components.
- Do not add pack import/export/install/activation UI, resolver execution, provider browsing, scans, byte reads, workflow execution, collaboration, or marketplace behavior unless canonical scope changes.

## Canonical Source Docs

- `docs/architecture/host-model.md` - desktop host responsibilities.
- `docs/adr/ADR-0003-host-model-and-transport-separation.md` - host/transport separation.
- `docs/adr/ADR-0013-host-owned-runtime-execution-and-feature-placement.md` - local/remote runtime ownership.
- `docs/architecture/module-dependency-rules.md` - host/adapter dependency boundaries.
- `docs/standards/coding-standards.md` - host/transport anti-patterns.
- `docs/standards/logging-standards.md` - startup and boundary diagnostics.

## Companion Packs

- `ipc-electron` for channels, handlers, and preload contracts.
- `desktop-implementation` for renderer/page/client work.
- `desktop-styling` for renderer CSS/style changes.
- `runtime`, `runtime-task-registry`, or `runtime-installer` for runtime ownership.
- `asset-kernel`, `persistence-storage`, `security`, and `testing` when those boundaries are touched.

## Common Over-Inclusions To Avoid

- Loading server/API guidance for desktop-only work.
- Treating Electron API details as shared architecture rules.
- Pulling persistence/storage details unless desktop work changes those boundaries.
- Keeping prompt-history notes in desktop host context.

## Prompt Assembly Notes

- Typical set: `index` + `desktop-host`.
- Add `ipc-electron` for IPC/preload work.
- Add `desktop-implementation` for renderer work.
- Add `logging` and `testing` for diagnostics and regression-sensitive changes.

- Image, dataset and Context host controllers are lazy retained: terminal tasks
  can still own reviews and finalization receipts. Generic cleanup never derives
  host-wide authority from workspace-required public task listing. Disposable
  provider reuse waits for cleanup; uncertain cleanup retains the same owner.

The Managed public training connection shares the Desktop resource snapshot and
original bounded owners. Input factories and the Model registry pin the original
organization; trusted runtime configuration receives no request data. Current
organization/workspace permissions, exact resource fields and browser/chat
consent fence every stage. Result saving is a separate exact approved step.
Actual PostgreSQL/worker/resource/cleanup and paired-host qualification remains
pending beyond synthetic Root/API/SDK tests. See ADR47 and ADR49.

## In-app assistant ownership

- `composeDesktopFrontierAssistant` binds only an explicitly selected original
  shared Root. Main resolves the actual trusted document. Background lifetime
  ignores focus/visibility; human decisions require the active visible window.
- Root uses original protected app keys/default Settings, stored workspace policy,
  shared broker/admission and authorized handlers. Wrapped successes retain the
  original publication hook. No renderer/source ID or fake external credential
  provides authority. Eight current/retained owners preserve native uncertainty.
- Main/preload feature checks include actual Root SQLite/protected synthetic-key
  proof. These checks do not qualify default activation, Managed chat, drawer UX,
  installed hosts, providers or final roadmap completion. See ADR-0047 and the
  Headless threat model before changing these boundaries.

Desktop image-source composition is a private main-process handle over retained
original feature owners. Construction/discovery is inert; ordinary steps and
unknown controls do not load image features. Shutdown joins setup IO before
stopping runtimes. The application bootstrap connects this same source to its
existing assistant forwarder and original image-generation/import approval
owners. Main/preload decode the existing exact image views for popup and chat;
viewing grants no permission and generation does not grant import. External
image execution and actual native workflows remain separate. See the Desktop
composition README and headless threat model.

Image jobs use existing assistant task cards for original progress/review/Stop
without provider calls. A later approved conversation can resolve only its exact
retained image plan-step, review output and separately request import. Metadata
lookup is not native custody or a native task-control capability.
