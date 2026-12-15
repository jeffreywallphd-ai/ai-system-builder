# Desktop App

Normal startup selects `composeDesktopApplicationHost`. It creates one private
shared automation assembly and connects the existing Desktop Root. Opening the
assistant still requires a saved provider key/default and explicit sharing
approval. Construction runs no provider or model. The legacy host constructor
remains available to explicit isolated compositions; it does not activate chat.

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

The separate pretrained System qualification entry uses the existing pinned
Qwen0.5B files with the original packaged Python worker. Its actual-app case must
bind that saved Model, build/publish/start the exact System, send one message in
the published System window, preserve saved history across Stop/Start, and confirm
original worker/app shutdown before removing only its new profile. It scores no
answer and repeats no training. The no-weight software case remains separate.
Input/fixture/type checks alone supply no actual-model or parent qualification.
See the developer tools guide for explicit input and focus settings.

The private System contents bridge accepts only the original lease, sequence
and command ID. Main rechecks the exact live frame and delivered queue before
and after original reads. It shares the Asset operation slots, withholds retired
replies and never includes contents in broker context. The preload adds no
caller-selected System, execution or publication permission. Both native hooks now stage exact saved System composition, component, validation
and build/test/publication views. Only a connected current complete view permits
acknowledgment. Manual drafts and dialogs stay mounted and return on revoke.

## Toolchain

- Host runtime: exact original-supplier Electron 42.11.18 (Node 24), including
  the reviewed permission-origin and frame-geometry security fixes. See
  `docs/security/electron-42-patch-qualification.json` for actual qualification
  and the supplier's end-of-support limitation.
- Build/dev system: Electron Forge (exact Vite plugin), per ADR-0044
- Entry point orchestration: `apps/desktop/src/main` + `modules/hosts/desktop`

## Commands

From the repository root:

- `npm run dev:desktop`
- `npm run package`
- `npm run make`
- `npm run test:visual-composer -- --project packaged-desktop` after packaging,
  to run the isolated real preload/IPC System Composer workflow on Windows

Run `npm run dev:desktop` from the checkout with Node 24 and npm available.
The command verifies the locked npm dependencies and the approved Electron
binary, installs missing components, and checks Python and its worker packages
before starting Forge. It reuses a verified installation. If setup needs to
install worker packages, it uses a virtual environment under the checkout.
Windows x64 can provision a pinned portable Python when no supported
interpreter is available. On other platforms, install Python 3.10–3.14 with
`venv` and `pip` before launch. An explicit `PYTHON_RUNTIME_COMMAND` must point
to a usable interpreter. See the [setup guide](../../dev-tools/scripts/bootstrap/README.md).

Forge emits `.vite/build/main.cjs`, independent `main_window_preload.cjs` and
`system_runtime_preload.cjs`, and separate relative-asset renderer directories.
Both preload bundles run without Node integration; the published runtime keeps
its minimal bridge and sandbox. Dev servers bind only to loopback ports3005/3006
and serve declared source/dependency roots. The runtime keeps its CSP and uses
ordinary reload instead of React Refresh's inline development preamble.
Each renderer keeps its own dependency optimizer cache under
`node_modules/.vite/desktop/<renderer-name>`. Sharing Vite's default repository
cache can invalidate React modules in the other dev server and leave a blank
window with an `Outdated Optimize Dep` response. Restart `npm run dev:desktop`
after updating this configuration; no settings or credential reset is needed.
`tsconfig.desktop.json` defines the shared desktop type-checking boundary.
The official Hub clients use bundler-visible lazy imports so packaged provider
features require no checkout-local dependencies. The optional PostgreSQL native
peer remains guarded; the ordinary JS client does not require native installation.

Dependency resolution keeps lifecycle scripts disabled. Electron 42 no longer has
the old installation postinstall hook: CI and explicit local setup run
`node node_modules/electron/install.js` after the locked install to acquire the
official binary with bundled checksums. `npm rebuild electron` alone does not
establish that the runtime is installed. Device permissions in published-system
windows remain denied; a runtime update does not expand renderer authority.

## Packaged Python worker

Forge copies the managed Python worker into the desktop application's resources
directory. The desktop host prefers that packaged entry point when it exists,
honors an explicit `PYTHON_RUNTIME_WORKER_DIR` override, and otherwise uses the
repository path during development. The resource includes the reviewed worker
source and requirements file; dependency setup still probes exact versions and
fails startup on an unexpected or mismatched dependency state.
Packaged Desktop checks its installed runtime before opening the app shell. If
Python or worker packages are missing, use a compatible Python environment and
install the requirements from the packaged `resources/worker` directory before
closing and reopening the app. From that directory, run
`python -m pip install -r requirements.txt` using the interpreter Desktop will use.
The packaged resource also includes `requirements-context.txt`. Normal managed
Python setup installs and re-verifies the exact LanceDB dependency. Explicit RAG
create/inspect/query starts repeat the idempotent check so a missing install is
repaired without user commands, and the existing Context activity notification
shows fixed installation progress. Passive runtime and Context reads do not
install packages.

## Local structured persistence

Desktop startup opens `<userData>/persistence/ai-system-builder.sqlite3`, applies
the versioned SQLite migration, inventories and imports allowlisted legacy JSON
with a rollback copy, then composes all typed structured repositories on SQLite
before IPC registration. Changed legacy source after activation fails startup;
there is no JSON fallback or dual write. Artifact bytes remain in the separate
artifact-storage root.

Use `npm run persistence:sqlite -- ...` for health, online backup, guarded
restore, and portable export as documented in
`docs/operations/persistence-operations.md`.

## Preload Bridge Surface

The preload layer exposes a narrow desktop API at `window.desktopApi` for UI-to-host transport.

Current methods:

- `uploadArtifact(input, context?)`
  - maps UI-provided upload payload into the `artifact.upload` IPC request envelope
  - invokes only `ipc.artifact.upload.request`
  - returns the structured IPC upload response envelope
- `browseArtifacts(context?)`
- `readArtifactDetail(locator, context?)`
- `readArtifactContentDescriptor(locator, context?)`
- `readArtifactViewerMedia(locator, context?)`
- `publishArtifactToRepo(input, context?)`
  - maps UI publish payload into the `artifact.publish` IPC request envelope
  - invokes only `ipc.artifact.publish.request`
  - returns structured publish result/failure envelope
- `verifyPublishedArtifactBacking(input, context?)`
  - maps UI verification payload into the `artifact.publish.verify` IPC request envelope
  - invokes only `ipc.artifact.publish.verify.request`
  - returns structured verify result/failure envelope
- `verifyImportedArtifactSourceBacking(input, context?)`
  - maps UI imported-source verification payload into the `artifact.source.verify` IPC request envelope
  - invokes only `ipc.artifact.source.verify.request`
  - returns structured source-verify result/failure envelope
- `registerArtifactFromRepo(input, context?)`
  - maps UI register payload into the `artifact.register.from-repo` IPC request envelope
  - invokes only `ipc.artifact.register.from-repo.request`
  - returns structured register result/failure envelope
- `localizeArtifactFromRepo(input, context?)`
  - maps UI localize payload into the `artifact.localize.from-repo` IPC request envelope
  - invokes only `ipc.artifact.localize.from-repo.request`
  - returns structured localize result/failure envelope
- `ingestWebsitePage(input, context?)`
  - maps UI website-scrape payload into the `artifact.ingest-website-page` IPC request envelope
  - forwards explicit `context.workspaceId` to the desktop host use case for workspace-scoped artifact catalog writes
- `ingestWebsitePagesBatch(input, context?)`
  - maps UI batch website-scrape payload into the `artifact.ingest-website-pages-batch` IPC request envelope
  - forwards explicit `context.workspaceId` to the desktop host use case for workspace-scoped artifact catalog writes
- `startModelDownload`, `readModelDownload`, `listModelDownloads`, and
  `cancelModelDownload` expose the short model-download task lifecycle. The
  preload validates typed response envelopes and never receives a local cache
  path.

Design constraints:

- preload remains transport-oriented (no business/use-case logic)
- UI callers do not access IPC primitives or filesystem details directly

## Renderer Upload Component

`src/renderer/App.tsx` provides an Artifacts workflow with upload + artifact browser + publish:

- selects one or more files from a native file input using the accepted artifact upload policy
- reads file bytes in the renderer (`File.arrayBuffer()` -> `Uint8Array`)
- calls preload bridge methods (`window.desktopApi.*`) through feature-local clients/hooks
- uploads selected files as independent artifact-upload requests so one rejected file does not stop the rest of the batch
- reports a per-file result list, keeps successful stored keys visible, and lets users cancel queued files before or during a batch
- renders browse/detail/content preview and Hugging Face publish success/error feedback
- reads Artifact Browser download bytes with the current workspace; switching workspaces updates that context, and existing storage checks still reject missing or foreign workspace access
- supports published-backing re-check and last-verified display from durable binding metadata
- supports imported-source re-check and separate source verification status display
- supports imported-source inspection and explicit localize/download action when local bytes are missing
- supports website scraping through desktop preload/IPC with active workspace context
- opens the Data Management Hugging Face import card directly to namespace browsing and repository/path registration controls
- surfaces artifact-first backing-state cues (`Remote only`, `Localized`, `Published`) plus local object availability/localization state
- exposes Dataset Preparation training-task profiles from shared runtime contracts and submits executable first-tier dataset-preparation profiles to the local runtime, including LLM text rows and diffusion/vision image manifest rows
- lets Dataset Preparation choose provided source text or generated text fields in the Automated Data Formatting card, with editable prompts, task-scoped generation parameters, quality/compact local model presets, and an inline model download action that still records downloads through model management
- filters Dataset Preparation source artifacts by selected task family and lets users save/load changed training settings without preserving stale source-artifact selections
- colocates the optional dataset save name with the final approval actions; one explicit approval saves the complete curated ready set, then opens the exact saved dataset in Artifact Browser without rendering post-save version history in Dataset Preparation
- persists Dataset Review row rejection or approved edits as immutable minor versions and selects the resulting version
- exposes the selected training task in Train Model requests; Step 1 lists only
  active-workspace dataset artifacts and recognizes prepared Parquet outputs by
  canonical media type or file name; datasets use the same readable-name
  checkbox presentation as Dataset Preparation; the task boundary prepares
  exact reviewed text-training dependencies before dispatch, and LLM text tasks
  run through causal-LM training; diffusion image-caption manifests run through LoRA adapter
  training, and vision manifests run through LoRA adapter or full-finetune
  classification, detection, or segmentation training
- reports model-training progress to the global notification center after every
  completed batch, keeps **Stop training** available while a run is active, and
  shows **Unload model** once for each terminal training run even when the
  generation-model inventory is empty; the unload request clears cached models
  and asks the runtime to release device memory
- presents recommended Step 3 model-training parameter ranges in the existing
  help hints using the same integer, decimal, or comma-separated format accepted
  by each input
- qualifies all nine Train Model task types through the explicit
  `npm run test:model-training:e2e` suite, which uses two synthetic rows, one
  epoch, fixed tiny model revisions, and stops at the Save/Discard review state
  without saving the generated model
- holds successful training output for explicit review under the active
  workspace. **Save model** uses the configured Output model name and performs
  registration/local storage or publication; **Discard model** removes the
  staged output without registering it
- requires typed confirmation before deleting a model. Desktop deletion removes
  both the registry record and its approved local cache files, including the
  canonical runtime Hugging Face cache root; Hugging Face snapshot records
  remove the owning repository directory, including blobs, while root, linked,
  traversal, and outside-cache targets fail closed
- refreshes the workspace-scoped model inventory whenever **Manage Models** is
  opened, while retaining the explicit **Refresh Models** action
- reuses shared cross-host publish/re-check hook logic from `modules/ui/shared`

Renderer constraints for this slice:

- no direct filesystem access from UI
- no direct IPC channel usage from UI
- no styling expansion beyond the existing minimal renderer structure

## Renderer Shell And Workspace UI

Choose **File > Turn Off Window Takeover for This Session** to end automation
control in every desktop window. The desktop refuses new window-control
requests until the app restarts. Authorized editing and chat tasks can continue.
On the next launch, each window still asks for consent before accepting control.

- Shared mini dashboards replace decorative page-header artwork. Home shows the
  larger workspace summary for published systems, active datasets, trained models,
  and active custom assets. Systems, Data, Assets, Models, Image Generation,
  and Settings show their task-specific summaries from existing
  workspace-scoped read clients; unavailable summaries fail softly without
  exposing transport details.
- The dedicated Reusable Library renderer route is not part of primary
  navigation. Cross-workspace reuse contracts and host operations remain
  available to asset workflows without a standalone page.
- A dedicated published-system window is lifecycle-bound to its exact release.
  Explicit **Stop** closes the window without a duplicate lifecycle mutation;
  closing that window directly closes its conversation session and invokes
  **Stop** for the exact started revision so Publish does not retain a phantom
  running build. A lifecycle card refreshes authoritative status while running,
  so the host-side window close is reflected without a manual refresh.
- The sticky top bar places a Notifications bell immediately before Settings.
  Its fixed dropdown is available from every page; page messages display for
  five seconds and then fade, while model-download, dataset-preparation, and
  model-training activities remain in bounded workspace-scoped history and
  update from authoritative runtime task progress.
- The Context page keeps the shared sanitized Python runtime monitor visible
  beneath RAG Databases, Context Packs, and Context Browser so runtime health,
  bounded activity, and explicit recovery controls remain available wherever
  Context work is performed.
- Terminal save, create, update, delete/archive, upload/import/localize/publish,
  build/run, settings, image, model, and similar action outcomes publish to this
  center instead of rendering duplicative page-level banners. Field validation,
  loading and empty states, confirmation/build diagnostics, readiness or
  security blockers, retry context, and active task controls remain inline.
- Desktop primary navigation is exposed through a plain hamburger menu in the right side of the header, directly before the themed settings gear.
- The header centers a compact **Current Workspace** selector with an explicit **Change** action between the brand area and the right-side menu/settings actions.
- The Home page keeps the fuller workspace card with its responsive four-metric
  dashboard to the right of the heading and workspace controls.
- Workspace-required pages should rely on the header for current workspace display and should not repeat current workspace labels in each feature panel.
- Data Management tab content uses the shared sectioned panel header style for Data Artifact Ingester, Artifact Browser, and Dataset Preparation; panel headers stay title-only, body content uses grouped sections and card/list controls, and actions such as Artifact Browser refresh belong in the body.
- Artifact Browser and Dataset Preparation source lists classify uploaded/generated artifacts by storage path segments and `sourceKind`, so workspace-prefixed keys such as `workspaces/.../artifacts/files/uploads/...` still appear in the uploaded group.

## Hugging Face auth behavior

- Desktop renderer Hugging Face register/localize/publish/verify flows go through desktop preload + desktop host composition.
- Configure `HF_TOKEN` or `HUGGING_FACE_TOKEN` (or desktop host `huggingFaceAccessToken`) in the **desktop host** environment for private/gated Hugging Face repositories.
- Public repositories may work without a token depending on repository visibility/provider policy.
- Missing/invalid token and access-denied responses are surfaced with explicit auth guidance in UI messaging.

## Optional Windows text reader build

Forge's `generateAssets` hook runs the fixed OCR build before development start
and packaging on x64 Windows. It uses the existing trusted
`PYTHON_RUNTIME_COMMAND` interpreter setting, or `python`, with isolated standard
library imports. The build uses the installed .NET compiler and Windows SDK
26100; it downloads nothing. Other platforms and missing tools leave this
optional reader unavailable while Standard features can still start.

The hook compiles only the repository helper source. It checks source and binary
hashes before publishing the fixed worker resource. The existing worker
`extraResource` carries this directory into desktop packages. A valid resource
can be reused. A terminated build releases its process-owned file lock; a later
build uses a new temporary directory and does not delete earlier evidence.
The compiler is a trusted development tool, not a sandboxed content processor.
End-user runtime code does not compile, search for or download a helper.

The build does not enable OCR by itself. Dataset normalization, readiness and
actual desktop/browser journeys must qualify before the app advertises it.

## Hugging Face token configuration UI

- Desktop Artifact Browser now includes a **Hugging Face token** section with masked configured-state display.
- Use **Save token** / **Clear token** in renderer; desktop host persists the token and reuses it for register/localize/publish/verify flows.
- Public Hugging Face repos may work without token; private/gated repos may require token configuration.

## Artifact Browser action ownership

Desktop data lists and previews use fresh leases committed and retired during
layout. Workspace/client changes clear prior selection and deletion intent.
Type/storage filter changes retire old list replies. Superseded detail replies
cannot request more content or replace the current preview. Popup requests also
check their exact scope and request identity before opening or updating.

Registered and unregistered deletion share one synchronous pending owner. Exact
typed confirmation remains until deletion succeeds, so failure can be retried.
An accepted host deletion continues after navigation; its old reply cannot
clear or refresh another workspace. Application authorization, catalog-last
local deletion and remote-provider policy remain authoritative.

Focused component journeys use the real client, preload, registered handlers,
application code and new JSON/filesystem records. Sender trust, unavailable
provider/settings operations and timing are finite fixtures. These tests do
not qualify installed Electron windows, production sender/access security,
SQLite restart, live providers, image/PDF decoding or native recovery.

Deletion captures the selected target, committed lease and selection sequence
before dispatch. Completion clears only that exact selection; choosing another
artifact or choosing the same artifact again creates a new selection. A newer
preview is a retained snapshot, not proof that deleted bytes still exist. Clearing
the current selection also closes its detail popup.

After a current-workspace deletion succeeds, refresh uses the latest committed
list callback. Changing type or storage filters while deletion is pending cannot
leave the removed item in the displayed list. The callback is updated in layout,
never during an uncommitted render; the existing workspace/client lease check
still prevents refreshing another view.

### Model reference save admission

Desktop Models admits one reference save synchronously before busy rendering and
disables Save until that attempt settles. Failure releases the action for an
explicit retry. A save accepted before workspace/client replacement or unmount
retains its original backend input, but cannot refresh or notify the retired view.

Five variations extend the existing real client/preload/registered-handler/JSON
registry UI fixture. Provider results, in-process invoke and a held or failing
pre-delegate save remain explicit fixtures. Tests verify exact persisted reference
fields, safe correction and retirement without actual provider/model execution.
Cleanup drains accepted fixture requests, verifies the new root identity/link/
type/size bounds and restores the React test flag. Existing native-file refusal
and typed record-delete checks remain intact. These checks supply no physical
Electron/sender-authority, SQLite, native process or final/parent qualification.
Accepted model accuracy and OCR stay closed.

### Joined image generation tests

`desktop-image-ipc-storage.ui.test.tsx` mounts the Desktop Image feature with its
default client, actual preload API, registered IPC and application finalizer.
Fresh synthetic PNG files, catalog, bindings and JSON image registry are real.
The tests check exact settings, pixels/digest, reopened ownership, retry without
duplicate persistence, refused cancellation and foreign task denial. Preview
requests now carry the active workspace, as their media reader requires.

Invoke events, task generation, workspace access and passive inventory/settings/
media facilities are finite fixtures. The tests drain requests, restore bridge/
React/session/URL state and check owned file identities/links/counts/bytes before
cleanup. No model, physical Electron/sender boundary, native effect or final
roadmap qualification follows; accepted model accuracy/OCR stay closed.

## Headless fixed System tests

The Desktop plan-review Root forwards the fixed reference-data test profile and its original task/status/Stop owner. Native popup and chat approval previews retain the exact v21 permissions and saved-build references through main and preload codecs. Approval grants no model inference, arbitrary code, release or deployment. Status and cancellation use current scoped authority; requested Stop does not claim confirmed cleanup. Installed-host and MCP qualification are separate.

## Original System release approval

Main and preload decode the original standalone v22 release preview for both the existing popup and authenticated chat. The preview states the saved build, internal workspace destination, permissions and recorded test or its absence; integrity and runtime readiness remain unchecked at preview. Only the trusted current window and original scoped approval service may decide. Native transport grants no extra release, deployment or runtime authority.

## Headless System workflow qualification

The focused installed Desktop System case builds a secured multi-component form
System and a Model-bound assistant through the official MCP client and existing
approval popup. It checks invalid-change repair, saved history, original fixed
data tests, release comparison and lifecycle actions, manual reopening and all
six complete saved-System views. The existing Asset journey remains separate
compatibility coverage.

The Model fixture is an explicitly synthetic local transport with no weights or
inference claim. Its worker sends the original launch-bound stdout proof only
after its loopback listener binds. Production startup checks remain unchanged.
Native app exit, worker exit and owned-profile cleanup are required evidence.
This case does not replace real Context/model qualification or the final combined
roadmap test boundary.

The separate pretrained-System journey borrows verified existing Qwen weights.
It proves approved MCP Install/Start/Stop, then uses the original exact-release
Publish controls to open and stop the conversation window. Headless Start does
not open that window, and headless Stop does not replace its headed close path.
One unscored turn and saved-history reopening test software behavior, not model
accuracy. Original native/profile cleanup limits and failed evidence remain.
The Model input is staged as eight verified regular files in the original offline
Hugging Face snapshot layout. Only these owned copies are removed after confirmed
native app/worker shutdown. Borrowed weights and failed audit files are retained.
The separate Form case owns its full lifecycle and six saved-view checks; the
Model case reuses the same design/build owners without repeating that work.

## Answer external assistant questions

Open the assistant drawer to answer an existing external connection's question.
No internal provider key or window-control permission is needed. Check connected
questions refreshes the selected workspace. Answers are data, not approval.
Sharing, plan and task Stop controls stay separate. Recording does not prove
external delivery or job completion.

### Focused Desktop question test

The fixed `packaged-desktop-questions.e2e.spec.ts` journey uses the real app and
paired local connector with small synthetic imports. Native pairing uses the
existing explicit test-window focus preference. Ordinary form interactions then
run in an unfocused background window. The test checks original-client continuation and
native shutdown before removing its fresh app profile. It does not use model
inference, paid providers or live publication. Its bounded report distinguishes
UI expiry from backend expiry, and input from action permission.

From PowerShell, opt in to the separate test window and select only this test:

```powershell
$env:AISB_QUALIFICATION_ALLOW_ASSET_FOCUS = '1'
$env:VISUAL_COMPOSER_MODEL_WINDOW_NODE_SEED = '1'
npm run test:visual-composer -- --project=packaged-desktop --workers=1 --retries=0 --forbid-only packaged-desktop-questions.e2e.spec.ts
```

The filename has one fixed journey. This is feature evidence; it does not grant
an installed-Codex, live-provider, publication or full-roadmap pass.
The existing Node seed option changes metadata preparation only. It does not
create a model, change the app executable or start inference.

## Image requests in the assistant

The app assistant uses the existing shared image tools and original Desktop
image task. Review the exact saved Model, checkpoint checksum, settings and
prompt digest before approving generation. Adding a generated image to Assets
requires a separate review and approval. Both popup and authenticated-chat
controls support approving a scoped plan or each listed change. Plan views
omit private prompts, physical paths and credentials. The original caller,
workspace, view, revision and expiry checks still apply. External image client
activation and real installed-engine qualification are separate work.

For a running image, use its task card to check progress or request Stop.
Stopping chat does not cancel the image. Current result details show file and
byte counts; they do not approve saving. A later chat plan can reference that
same original image task and request separate approval to add it to Assets.
