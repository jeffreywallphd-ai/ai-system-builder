# Thin Client App

The Assets browser uses the shared keyboard tabs for Definitions and Resource
views. The selected view still owns its existing reads and filters. Each
Customize button points to the visible asset name and version and opens the
same definition. Each filter caption labels its own select. The adjacent
help button can open and close without changing that selection. Keep the
read-only saved window independent.

Browser plan approval accepts exact local image generation and reviewed-image
import views through the existing popup or chat. The bounded same-origin reader
keeps original document proof, fingerprint, decision revision and expiry checks.
Generation does not authorize saving outputs. The app uses the shared approval
controls; decoding a known view grants no operation permission.

The private System contents client uses the original browser document proof,
same-origin transport, bounded response reader and cancellation behavior. It
accepts only a delivered queue position, keeps complete saved data inside the
app and shares the original 8 MiB private-content limit. The production Root and native hook enable exact saved System and evidence views.
A complete connected current view is required for acknowledgment; a summary is
not a fallback. Revoke restores the same manual draft and dialogs. Installed-host
qualification remains separate.

The Managed Root connects the dedicated original saved Asset reader. The existing
window-consent popup lists its seven readonly views; the shared MCP presentation
tool accepts only exact saved targets. Host reads retain the original actor,
current policy and private browser document. Installed-host journeys still need
their own evidence; this wiring does not complete a roadmap task by itself.

The browser combines all manual draft registrations for consent, context and
final reveal. Studio/customization Save remains an explicit user action through
its original owner. Busy work, failed or stale Save and newer edits prevent
takeover. Nested-editor cleanup cannot remove a parent's guard. Native display
suspends manual dialog portals while preserving fields, then restores them on
retirement. The consent popup and readonly native view stay independently usable.

Managed takeover can privately stage the seven saved Asset views with the shared
readonly native components. Reads bind the captured delivery, document proof and
current bearer/workspace. The client keeps its four-second deadline, bounded
UTF-8 streaming, same-origin credentials and no redirects/cache. Only the private
Asset response has an 8 MiB cap; ordinary response limits stay unchanged. Missing,
mismatched, retired, dirty or busy preparations keep the manual view visible.
Revocation retires the native surface and restores the mounted manual work.
Production Asset activation and installed-host qualification remain separate.

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

`apps/thin-client` is the server-backed thin-client host UI surface.

The Systems page uses the existing saved connection to observe committed updates
when its managed server provides saved-state streaming. Scoped replay recovers
after a disconnect. Updates refresh saved system lists and preserve the user's
current view and draft save base. If another client archives an open system,
the Composer keeps that view open and disables saving and building. Updates
pause while the tab is hidden, and delayed replies from a previous connection
cannot change the saved view.

When the server enables browser takeover, the shared confirmation dialog
lets you accept or decline a request. Revoke returns the tab to your control
without waiting for the server. The tab can neither keep nor reuse its
document proof after a page exit, workspace change or sign-in change.
While an accepted takeover is active, browser navigation, workspace switching
and conflicting Systems controls are unavailable. Revoke restores them locally.
On hosts with presentation enabled, an accepted chat session can show saved
system, component, validation, run or artifact information in the shared
resource panel. The tab keeps the user's route and draft. Local revoke hides
the panel and stops further delivery or context publication from that session.

Current scope:

- minimal React bootstrap (`src/main.tsx`, `src/App.tsx`)
- shared application branding for the browser favicon
- page-first composition (`src/pages/HomePage.tsx`)
- header shell with a centered compact **Current Workspace** selector between the brand area and the right-side hamburger/settings actions
- global Notifications bell/dropdown before Settings, with five-second fading
  page messages and workspace-scoped model-download progress that continues
  across page navigation
- terminal feature outcomes publish to the shared notification center rather
  than scroll-bound page banners; local validation, loading/empty states,
  diagnostics, blockers, retry guidance, and active progress controls remain
  beside the feature that the user must inspect or act on
- short secured model-download API calls at `/api/model/download/start`,
  `/read`, `/list`, and `/cancel`; the browser never receives host-local paths
- Home page workspace card with a responsive four-metric dashboard to the right
  of the heading and workspace controls
- shared mini dashboards instead of decorative page-header artwork on Systems,
  Data, Assets, Models, Image Generation, and Settings; all workspace metrics
  use existing scoped API clients and fail softly when a summary is unavailable
- no dedicated Reusable Library route or Home card; underlying cross-workspace
  reuse APIs remain available to asset workflows
- feature-local artifact upload workflow under `src/features/artifact-upload/`, including multi-file selection, independent per-file results, and cancelation for selected or queued uploads
- feature-local artifact browser workflow under `src/features/artifact-browser/`
- Artifact source reads reject incomplete successful API responses instead of showing a false empty list. Dataset Preparation shows a safe error and direct source retry; a genuine empty list still shows the add-data guidance.
- fetch-based HTTP artifact-upload client that calls the server API route (`/api/artifact/upload`)
- fetch-based HTTP website ingestion client that calls server API routes (`/api/artifact/ingest-website-page`, `/api/artifact/ingest-website-pages-batch`)
- artifact publish verification/re-check flow that calls `POST /api/artifact/publish/verify`
- imported-source verification/re-check flow that calls `POST /api/artifact/source/verify`
- artifact detail panel can render persisted published backing metadata from server-side binding records
- artifact register/import flow that browses Hugging Face namespaces, lists dataset files, calls `POST /api/huggingface/files/import` for selected repositories/files, and refreshes artifact-browser selection on success
- imported artifact localize/download flow that calls `POST /api/artifact/localize-from-repo` when remote-source artifacts do not yet have local bytes
- artifact browser list/detail now surfaces minimal artifact-first backing-state cues (`Remote only`, `Localized`, `Published`) and local object availability/localization state
- artifact-browser published-backing re-check state orchestration uses a shared cross-host hook from `modules/ui/shared`
- settings page server restart control that calls `POST /api/server/restart`
- Styles load the shared baseline first, then thin-client feature rules, then the
  shared forced-colors overrides.
- Security restart examples preserve whitespace and wrap long commands inside the panel, including at narrow widths.
- Image Generation fields use labels tied to their controls. The help buttons beside those labels remain separate controls.
- The FaceID toggle and three references share guidance when enabled. The default ComfyUI workflow uses the first face reference as the starting image only if the user leaves the latent source empty. See `modules/adapters/runtime/comfyui/comfyUiImageGenerationWorkflowMapper.ts`.
- A fetched generation preview can still fail to display. Only the affected image reports the failure. The original preview owner releases its URL on replacement or unmount. The task and artifact remain separate from preview availability.
- Data Management tab content uses the shared sectioned panel header style for Data Artifact Ingester and Artifact Browser; panel headers stay title-only, with actions such as Artifact Browser refresh placed in the body.
- Dataset Preparation colocates its optional meaningful save name with final approval; one approval saves the complete curated ready set and opens the exact saved dataset in Artifact Browser, without a post-save Saved versions section. Dataset Review persists rejections and approved edits as immutable minor versions.
- Saved versions offer **Use this setup again**. The page waits for current source
  metadata and applies all represented settings together. A success notice follows
  the form update; preparation still requires an explicit start. Unsupported saved
  settings leave the current form unchanged. File lookups use the existing scoped
  detail API, at most 100 keys, sequentially within a 15-second caller deadline.
  Navigation, later edits, source retry, workspace/client changes and task start
  retire old restores. Local-only outputs and current runtime/provider guards remain.

## Hugging Face auth behavior

- Thin-client Hugging Face register/localize/publish/verify requests are server-backed.
- The Data Management Hugging Face import card opens directly to a guided namespace workflow: enter a Hugging Face user/org namespace, select one or more datasets, optionally load and select files, then import all files from selected datasets or only selected files.
- Batch import is server-backed through `POST /api/huggingface/files/import`; the UI should not issue one register request per file.
- Configure `HF_TOKEN` or `HUGGING_FACE_TOKEN` (or server host `huggingFaceAccessToken`) in the **server** environment for private/gated Hugging Face repositories.
- Public repositories may work without a token depending on repository visibility/provider policy.
- Missing/invalid token and access-denied responses are surfaced as explicit auth-required/access-denied errors in UI messaging.

The thin-client artifact-upload path intentionally reuses the server transport + shared application use
case path rather than desktop preload wiring.

## Development wiring

- Default API base URL in thin-client code is `/api`.
- In local development, Vite proxies `/api` to the server on `127.0.0.1:3010`, which allows running
  thin-client and server on separate ports while keeping feature clients same-origin by default.
- Thin-client Vite dev server and preview default to loopback at `http://127.0.0.1:5173` (preview uses its own port).
- Nonloopback access requires `AI_SYSTEM_BUILDER_SECURITY_MODE=lan-https-token`, which also requires
  frontend HTTPS. Explicitly disabling frontend HTTPS fails before certificate access. The final resolved
  server and preview configuration is checked, including CLI `--host` overrides.
- Optional thin-client Vite HTTPS can be enabled with:
  - `AI_SYSTEM_BUILDER_THIN_CLIENT_HTTPS_ENABLED=true`
  - explicit cert/key files via `AI_SYSTEM_BUILDER_THIN_CLIENT_TLS_CERT_PATH` and
    `AI_SYSTEM_BUILDER_THIN_CLIENT_TLS_KEY_PATH`, or
  - generated/reused dev cert material via `AI_SYSTEM_BUILDER_TLS_CERT_MODE=auto-self-signed`
    or `auto-local-ca`.
- When explicit thin-client cert/key paths are set, files must be present and readable or Vite startup fails with an actionable error.
- Thin-client HTTPS env vars control the Vite UI listener (port 5173), not server API listener mode (port 3010).
  LAN mode requires both the UI and its effective API proxy target to use HTTPS.
- When `AI_SYSTEM_BUILDER_HTTPS_ENABLED=true` or `AI_SYSTEM_BUILDER_SECURITY_MODE=lan-https-token` is
  set for the thin-client dev server process, the Vite proxy targets `https://127.0.0.1:3010`.
- For dev-generated TLS (`AI_SYSTEM_BUILDER_TLS_CERT_MODE=auto-self-signed` or `auto-local-ca`), the
  Vite proxy allows development trust only for exact loopback HTTPS targets. Remote HTTPS always verifies
  certificates, including when the development certificate mode is set.
- To force a specific dev proxy origin, set `AI_SYSTEM_BUILDER_THIN_CLIENT_API_PROXY_TARGET`.
  HTTP targets in LAN mode, unsupported schemes and embedded credentials fail startup.
- Production builds do not resolve development listener certificates or proxy targets.
- To use a different server origin directly, set `VITE_API_BASE_URL` (for example
  `http://127.0.0.1:3100/api`).

## Upload transport

- Thin-client artifact upload submits browser-native `multipart/form-data`.
- The Upload data UI may select multiple files, but it sends one request per file so a validation failure for one file does not cancel the rest of the selected batch.
- Upload results are reported per file, and cancelation clears a pending selection or stops remaining queued files after the current request finishes.
- The upload form payload uses:
  - `file`: binary file body
  - `source`: upload source identifier
  - `workspaceId`: active workspace id; the server writes artifact catalog records only with explicit workspace context.
- Thin-client website scraping is server-backed and posts JSON payloads with:
  - `request`: single-page or batch website ingestion request
  - `workspaceId`: active workspace id
  - `source`: `thin-client.artifact-upload.website-scrape`
- Website acquisition happens in the server host, so server network reachability and server runtime dependencies determine whether simple or rendered scraping succeeds.

## Commands

From the repository root:

- `npm run dev:thin-client`
- `npm run dev:secure-thin-client`
- `npm run build:thin-client`
- `npm run preview:thin-client`
- `npm run test:visual-composer -- --project thin-chrome` to run the isolated
  real API System Composer workflow in the configured local Chrome channel

From this workspace directly:

- `npm run dev`
- `npm run build`
- `npm run preview`

## Thin-client Vite HTTPS development examples

### Default HTTP thin-client

```bash
npm run dev:thin-client
```

UI origin: `http://localhost:5173`

### HTTPS thin-client only

```bash
npm run dev:secure-thin-client
```

- UI origin becomes `https://localhost:5173`.
- The command enables `AI_SYSTEM_BUILDER_THIN_CLIENT_HTTPS_ENABLED=true` and defaults
  `AI_SYSTEM_BUILDER_HTTPS_ENABLED=true` and `AI_SYSTEM_BUILDER_TLS_CERT_MODE=auto-self-signed`
  when those values are not already set.
- The `/api` proxy target is `https://127.0.0.1:3010` by default for this command.

### HTTPS server API, HTTP thin-client

```bash
AI_SYSTEM_BUILDER_HTTPS_ENABLED=true \
AI_SYSTEM_BUILDER_TLS_CERT_MODE=auto-self-signed \
npm run dev:thin-client
```

- UI remains `http://localhost:5173`.
- `/api` proxy target becomes `https://127.0.0.1:3010`.

### HTTPS server API and HTTPS thin-client

```bash
AI_SYSTEM_BUILDER_THIN_CLIENT_HTTPS_ENABLED=true \
AI_SYSTEM_BUILDER_HTTPS_ENABLED=true \
AI_SYSTEM_BUILDER_TLS_CERT_MODE=auto-self-signed \
npm run dev:thin-client
```

Equivalent single-command thin-client listener command:

```bash
npm run dev:secure-thin-client
```

- UI origin becomes `https://localhost:5173`.
- `/api` proxy target is `https://127.0.0.1:3010`.
- Thin-client Vite generates or reuses dev certificate material under `apps/thin-client/.local/security/tls`
  unless `AI_SYSTEM_BUILDER_THIN_CLIENT_TLS_CERT_DIRECTORY` or `AI_SYSTEM_BUILDER_TLS_CERT_DIRECTORY` is set.

To force explicit thin-client cert/key files instead:

```bash
AI_SYSTEM_BUILDER_THIN_CLIENT_HTTPS_ENABLED=true \
AI_SYSTEM_BUILDER_THIN_CLIENT_TLS_CERT_PATH=/path/to/cert.pem \
AI_SYSTEM_BUILDER_THIN_CLIENT_TLS_KEY_PATH=/path/to/key.pem \
AI_SYSTEM_BUILDER_HTTPS_ENABLED=true \
AI_SYSTEM_BUILDER_TLS_CERT_MODE=auto-self-signed \
npm run dev:thin-client
```

Notes:

- You can reuse server-generated dev cert/key files for thin-client HTTPS when certificate SANs include `localhost`.
- Thin-client does not auto-discover server cert file paths. Set thin-client cert/key env vars explicitly
  when you want the Vite UI listener to use a specific certificate.
- Browser trust warnings may still occur for self-signed certificates.
- `auto-local-ca` requires manual CA trust installation.
- Switching thin-client Vite between HTTP/HTTPS requires restarting `npm run dev:thin-client`.
- Never commit or log private keys; this TLS mode is for development only, not public-internet hardening.

Development security mode changes use `secureFetch` and the existing paired
device token. Enforced-mode changes require `security:admin`; a denial is not
retried through public fetch. Public status reads retain their existing policy.

## Browser model action ownership

Use explicit labels for Search and Provider. Their glossary buttons have
separate names and leave the visible captions linked to their controls.

Build > Models opens Model Management for the selected workspace. The page
offers browsing, server inventory, model information and diagnostics. Each
result uses its visible model ID as the accessible description for Details,
Save reference and Download. These labels do not start requests or change
the existing action names. Training workflows elsewhere remain independent.

The server inventory associates Details and Delete record with the displayed
record ID, including when two entries share a model name. Showing model files
still requires an explicit action. Keep focus inside the current details dialog
while its file command is disabled. Restore focus to the same command only
when the user has not moved on. Record removal still uses the existing
browser prompt and cannot request local file deletion.

Model browsing and inventory reset when the workspace or API client changes. Old
replies cannot refresh the previous workspace, replace the current file dialog or
publish a completion. Reference saves, downloads and record deletion share one
synchronous pending-action owner. Downloads remain host-owned after acceptance;
leaving Models does not cancel them. Notifications retain task progress.

The server inventory lists models from all allowed providers in the current
workspace, including local image and generated models. The browsing provider
controls external search and downloads. The existing Details dialog shows the
record ID and file format without exposing local paths or reading model files.

Model file reads require an explicit current dialog action and matching record
identity. Closing or selecting another model invalidates pending file reads.
Deletion retains confirmation and always requests record-only deletion. Unexpected
exceptions use fixed notification and diagnostic copy. Focused tests use synthetic
clients; they do not qualify provider downloads, model accuracy or physical files.

## Artifact Browser request ownership

Artifact lists and previews belong to the current workspace and API client.
New reads retire earlier replies. A workspace or client change clears prior
selection and typed deletion intent. Single and bulk deletion share one
synchronous admission guard. A partial bulk failure waits for all dispatched
requests, refreshes the list and retains only failed items for explicit retry.
Leaving the workspace does not cancel an accepted host deletion. Old replies
cannot refresh or notify the new workspace. Application authorization, local
cleanup order and provider deletion policy remain unchanged.

The focused HTTP UI fixture uses actual routes, use cases, local JSON catalog
and filesystem bytes. Synthetic access and scheduling faults are test inputs.
It does not qualify a physical browser, SQLite, provider access or native races.

## Security status recovery

The Security page distinguishes a pending read, an unavailable result and a known
listener. Use **Refresh status** after a failed read. A denied or malformed reply
shows fixed guidance. It does not reveal exception text or provider details.
Authentication and authorization stay on the server; the page adds no pairing,
login or administration controls. Existing pairing and development-mode helpers
remain available behind their current client boundary.

The committed view owns status and action replies. It rejects retired replies
and checks the locally observed credential before automatic invalid-token removal.
The private browser token store provides a comparison handle without returning
its captured value. Unreadable storage cannot supply an empty-store ownership
proof. Pairing requires readable storage and immediate write readback; failed
readback never rolls back or deletes another writer's data. A successful action
also needs a matching current status before it reports success. Retiring a view
does not cancel or undo a request already accepted by the server.

These checks operate in the current JavaScript view. Separate localStorage
operations are not an atomic comparison or replacement across browser tabs.
Immediate readback proves only the locally observed write. Browser/process
durability and cross-tab coordination remain separate qualification and design
concerns; this feature does not claim either property.

The security client keeps public and authenticated requests distinct. Canonical
server security operations retain their HTTP status and safe code. Public errors
use fixed copy, and consumed status fields are checked and copied before display.
Unknown payload fields are excluded. Certificate download links use the existing
relative local-CA endpoint. This preserves the existing localStorage convenience
policy; it does not provide hostile-browser credential protection.

Use the six-file `security-status-ui` contributor profile for local feature
regressions. The tests use synthetic storage and responses. Actual TLS, server
identity, managed authorization and final host qualification remain separate.

## Review automation plans

For a managed host that enables plan review, open **Settings** and select
**Review plan requests**. Choose a request for the current workspace. The
dialog shows the requesting client, each proposed change and the expiry
time. You can approve all changes or approve them one at a time. You can
also deny, cancel, or withdraw a request. Use Escape to close the dialog.
Your decisions apply to the request and saved revisions shown in the
dialog.

Select **Open plan approval chat** in Settings to review the same requests
as a conversation. Use the controls to send a decision. The app displays
your choice and whether it recorded the decision. A decision made here
also applies in the popup. Refresh the request if another view has already
changed it.

Automation plan review also shows bounded processing of saved local training rows when offered by the server. Both the popup and approval chat list the files, mapping, split, limits and result-review requirement. Browser decoding verifies the v4 limits. Approval to start processing does not save or publish a dataset.

For source-derived Context packs, both approval views list the exact saved Data
sources, text fields, cleaning and chunk settings. The browser verifies the v6
limits: four sources, 4 MiB per source, 16 MiB total and 1,000 chunks. This
permission permits no model call or installation. Review and a separate save
request are required before the pack becomes saved content. Recorded license
information stays attached; missing terms remain unknown.

## Approve fixed System tests

The browser approval client accepts the original fixed-profile v21 test preview in popup and authenticated chat. It preserves the exact selected fingerprint, saved build/lock/manifest and five permissions. Changed previews, foreign/private fields and retired requests remain unavailable. Approval grants the declared bounded software checks only. Original server policy and task ownership still govern execution, progress and Stop. No model scoring or new provider/key access is added.

## Original System release approval

During automation takeover, the browser finishes loading the current saved view
and records its acknowledgment before asking for the next command. This prevents
a second read from colliding with the server's private-content lock. Window
observation, cancellation and expiry continue while the view loads. A failed
acknowledgment retries the same receipt; it does not repeat an app change.

The existing browser consent client decodes exact v22 standalone release previews in popup and chat modes. It preserves same-origin credentials, document proof, request correlation and closed fields. The server must publish each preview and decision through its original stable-read permission fence. User approval is distinct from build, test, deployment and runtime Start.

## Answer external assistant questions

The assistant drawer shows questions through the current signed-in browser
connection without an internal provider key or takeover focus permission.
Select the owning workspace and use Check connected questions. Answers grant no
permission and stop no jobs. Changing workspace or signing out retires the
old view without cancelling backend work.

The focused original-host test uses a disposable local database and background
Chrome with synthetic data. Run
`node --import tsx dev-tools/scripts/qualification/visual-composer/managed-question-workflow.ts`
from the repository root with the supported Node runtime and existing local
Docker test image. It builds the current client, uses the real HTTPS app and
requires original host, client and database cleanup. It downloads no model,
contacts no provider and publishes no asset. Failures remain unqualified.
