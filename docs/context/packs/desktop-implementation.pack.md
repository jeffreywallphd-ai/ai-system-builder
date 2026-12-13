# Context Pack: Desktop Implementation

- Pack name: `desktop-implementation`

## Purpose

- Keep desktop implementation tasks aligned to the accepted Electron boundary model and renderer structure.

## Use When

- Adding or refactoring desktop renderer pages/features/components.
- Changing `apps/desktop/src/main`, preload, or renderer boundaries.
- Wiring desktop host composition to IPC transport adapters.

## Do Not Use When

- Server-only work with no desktop surface impact.
- Domain/application-only changes with no desktop host or renderer touch points.

## Core Guidance

- Normal Electron startup uses the trusted `composeDesktopApplicationHost`
  wrapper to select one original shared assistant assembly. Keys, policies,
  approvals, native task owners and shutdown remain in the existing Root. Do not
  add a renderer/environment activation flag or a production fixture transport.
  Public connector reads retain verified-grant entry. Original app IO capture and
  plan routing are selected only at the private Root forwarder; a missing frame
  never permits fallback. Preserve the task's original review/result owner.
  The two fixed review facades share one factory-original bounded training
  registry. Proven frozen own-data identities can skip structural copying only;
  live keys, callbacks, stored permissions and physical settlement remain fresh.

- Assistant API-key fields use the original Settings/secret port and Desktop's
  protected adapter. Install new definitions only with their host storage;
  never route the assistant namespace to legacy memory or ordinary settings.
  Provider/model selection is atomic metadata, not execution or transfer consent.

- Use Electron + the exactly pinned Electron Forge Vite plugin as the canonical desktop path (ADR-0044). Preserve independent CJS preloads and product/runtime renderer bundles, relative packaged assets, loopback-only source-confined development and actual installed-feature qualification.
- Keep responsibilities split across `main`, preload, renderer, and `modules/hosts/desktop` composition.
- `apps/desktop/src/main/` handles lifecycle/bootstrap/window creation only.
- `apps/desktop/src/preload/` exposes a narrow secure bridge; keep it transport-oriented.
- `apps/desktop/src/renderer/` is React composition only: pages compose features, features contain reusable capability UI, `components/` holds generic shared UI.
- Renderer components/hooks should call small API clients/wrappers (in `lib/` or feature `api/`) rather than direct raw preload global usage.
- Desktop transport adapters (`modules/adapters/transport/ipc-electron/`) stay thin and contract-driven; business/use-case logic stays in `modules/application/**`.

## Key Constraints

- Do not place business logic in Electron `main`.
- Do not access filesystem directly from renderer components.
- Do not leak raw IPC contract details through page/component trees.
- Do not duplicate reusable feature logic into page-specific copies.
- Keep desktop-specific composition/wiring in desktop app and host composition layers, not clean-architecture core modules.
- Desktop layer must not become an ad hoc shell/orchestration system.
- Keep the workspace-scoped Systems page focused on composed-system building; place builder-application, host, and runtime diagnostics under Settings / Software status.

## Canonical Source Docs

- `docs/adr/ADR-0006-desktop-implementation-boundaries-and-renderer-structure.md` — accepted desktop boundary and renderer-structure decision.
- `docs/architecture/host-model.md` — host responsibility model and desktop-first staging posture.
- `docs/architecture/module-dependency-rules.md` — allowed dependency direction and anti-coupling constraints.
- `docs/context/packs/desktop-host.pack.md` — desktop host and IPC boundary summary.
- `docs/standards/testing-standards.md` — required layered testing and regression discipline.

## Common Over-Inclusions to Avoid

- Pulling server-host/API details into desktop renderer-only tasks.
- Treating preload globals as a replacement for renderer API client boundaries.
- Building speculative renderer utility/state systems before concrete need.

## Prompt Assembly Notes

- Typical desktop implementation set: `index` → `desktop-host` → `desktop-implementation`.
- Add `architecture` when dependency or ownership boundaries change.
- Add `testing` for behavior-sensitive desktop refactors.
- Add `desktop-styling` when renderer CSS layering/tokens/shared style ownership are part of scope.
- Use minimum-sufficient context: include only desktop packs relevant to touched layers (`main`, preload, renderer, host composition, IPC adapter).


## Security implementation reminders

- Use shared security API utilities (`secureFetch`, security API client wrappers) for protected server calls.
- Do not duplicate `Authorization` header construction in feature components/hooks.
- Do not place bearer tokens in query strings or request bodies.
- Preserve `401`/`403` status and canonical security error codes in UI handling paths.
- `401` in `lan-https-token` mode should guide pairing/re-pairing.
- `403` should guide missing-permission remediation.
- Never render or log bearer tokens or pairing codes.


Host-neutral application-setting fields live in `modules/ui/shared/settings`.
Desktop's previous field paths are compatible reexports. Host client/query,
mutation ownership and runtime/folder APIs stay in each host feature. Follow
`modules/ui/shared/settings/README.md` and the host Settings README for the exact
field, secret-draft and accessible label/help contracts.

## In-app assistant renderer

Use the shared `assistant/AssistantDrawer` with small original IPC/API clients.
Keep the portal outside manual-editor suspension and preserve the existing
notification/Settings order. Reuse original sharing modal and plan popup/chat
controls. Model text cannot supply a decision. Keep drafts/proof transient,
validate current replies and separate hiding presentation from document
retirement. A closed chat view is not native worker settlement. Host/provider
qualification remains separate from focused renderer tests.

The drawer's finite task controls use issued original task IDs/revisions.
Capture tasks only from original Root ACKs; never parse model text into controls.
Separate chat Stop, job Stop, result history and physical settlement. After
positive original retirement, metadata reads still use fresh Root permission
and retain actual original read IO. Retry fills a draft for a new approved plan.
Reopening the drawer only reads; a new chat is an explicit backend request.

External ordinary questions use `composeDesktopHeadlessUserInput` and the
existing TLS registration/global automation owner. The trusted main frame may
list/read/answer without focus or provider credentials. Preserve original
registration/deadline and independent native drain. Task18 activates shared
current question templates through lazy original reads; Task19 provides app controls,
and Tasks20/21 retain the installed-host journey qualification.

Connected app questions now reuse the drawer's neutral form surface. The fixed
trusted-main-frame current-list operation supplies the real host incarnation;
`desktopQuestionClient` captures original preload methods and selected workspace.
No internal provider key or focus grant is needed. Exact-target retry and volatile
draft rules live in the shared controller. Installed-host journeys remain separate.
