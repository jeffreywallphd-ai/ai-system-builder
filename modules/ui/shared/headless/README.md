# Shared Headless approval controls

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

`HeadlessPlanApprovalDialog` renders both popup and chat approval surfaces using
the same existing controls and original view/selection/revision identity. Opening
a request does not approve it. Per-change and whole-plan decisions preserve their
existing permission and cancellation behavior.

Exact image views use those same controls and both modes. They identify the saved
Model revision, checkpoint basename/size/SHA256, prompt checksums and explicit
image settings. Permissions describe local model work, one model task at a time,
separate output import and still-unchecked source/resource/runtime facts. Private
prompt text is absent. Opening a view grants nothing; changed input needs a new
request and the original owner validates every advancing grant. Dismissal and
denial retain their original behavior. No new modal, approval store or executor
is introduced. Controlled UI tests qualify rendering and decisions, not real hosts.

The Managed browser popup and chat use these same image views. Their route and
thin-client readers recognize the finite generation/import metadata; the original
stable-read publisher, exact fingerprint/revision/deadline and current document
remain required. Rendering or decoding cannot grant generation or import consent.

An optional `HeadlessPlanApprovalReference` is a private UI locator for one
current question. It supplies no grant or human-action proof. The dialog first
finds the exact workspace/client/fingerprint in its original authorized list,
then opens only the three-field selection. List expiry metadata is not sent as
an extra selection field. The original view must match the host and revision;
both the question deadline/currentness and native permission expiry still apply.
Unknown, changed, revoked or late references refuse without adopting a newer
record. Popup and chat retain the original decision/view/revision and both modes.
After a recorded decision, this reference shows confirmation instead of opening
the next revision. A new request must identify that revision separately.

Question cancellation and view dismissal do not deny a plan, revoke permission
or Stop accepted work. Old read replies are dismissed after replacement, and an
out-of-scope decision reply cannot update the new view or repeat its decision.
The complete focused interaction file covers these paths with controlled data;
it does not establish actual host actor authorization or physical task shutdown.

Fixed-profile System-test previews show the exact saved build/revision, lock and
manifest digests, test type, permissions, JSON quotas and report/case limits.
Explain the reference-data-only scope and unchecked readiness. Stored JSON limits
do not reserve process memory. Both surfaces retain original whole-plan/per-change
decision identity; opening a preview grants no execution authority. App Root test
execution remains disabled until its separate owner is qualified.
In mixed plans, test-only permissions apply to those test steps. Original Save,
Model and Context steps retain their own listed permissions and limits.

Training previews list all requested settings. Resource-bearing version 15 plans
also show exact RAM, model-copy, result, free-disk reserve and time limits. Explain
that ceilings do not reserve RAM at startup. To change them, the user opens
Settings, then Runtime, restarts the app and requests a new plan. Display data
grants no resource admission, model quality, Save or runtime authority. Trained
Model Save remains a separately reviewed and approved action.

The Node/JSDOM interaction tests exercise both surfaces and decision modes,
including exact policy display and original decision identity. They do not call
models, providers or a physical worker. Host composition and actual runtime
qualification remain separate.

Private System design previews list the exact saved System/revision and all
proposed add, update, connection, move and removal actions. Show total removed
assets, children and connections, original validation status and the selected
Model/Data/Context read permissions. One batch produces one saved revision.
Both existing approval surfaces and modes use the same controls and decision
identity. Render proposed values as inert text. The new view requires its
separate decoder capability; no public Root is enabled by this renderer change.

Both existing approval surfaces show an explicit saved Model selection and the exact conversation-to-history connection. The preview identifies the selected Model, composer, history and binding; transcript behavior stays saved-messages-only. Configuration and connection counts include their typed variants. The same current selection/view/revision and whole-plan/per-change controls remain authoritative. Displaying a model or link grants no approval, Model write or execution permission.

## Exact release permission presentation

The existing approval dialog renders the single release build/version, internal workspace destination, file/resource counts, optional reference-data test, plain permission list and exact digests. It states that file integrity/readiness are unchecked and consent does not deploy, run, control a window or call a model/provider. Popup and chat retain both approval modes and send only the original decision/correlation. Presentation itself grants no authority.

Operational approval reuses `HeadlessPlanApprovalDialog` and its existing
modal/chat controls. Show the exact action, release, affected earlier release,
selected-run restriction, saved/new limits and plain permission list. Installation
also activates; uninstall keeps runtime data. Describe unchecked integrity/runtime
readiness and no window/download/publication authority. Opening the view makes
no decision. Both whole-plan and each-change choices submit only the original
view, fingerprint, revision and decision; changed metadata needs a new request.

Desktop's original renderer/client mapping and main/preload bridge now decode
the existing image generation and separate import previews. The same shared
dialogs retain both surfaces and approval modes. Opening or refreshing a view
makes no decision. The bridge refuses changed previews, wrong revisions,
cross-channel view reuse and a replaced or unavailable trusted window/service.
Display support grants no host authorization or installed-runtime evidence.

The existing assistant task list also renders the image-generation family. It
uses the same status/Stop callbacks, public task ID and current revision. Current
review facts do not grant import. Physical completion stays a separate original
source observation, and retry remains a new approved plan.

The `ui-assistant-plan-review` and `ui-assistant-plan-chat` classes scope the
Redesigned appearance to the same review dialog and inline conversation,
whether opened from Settings or the assistant. Keep popup and inline chat entry points and all
client identity, permission, dismissal and decision behavior intact.
