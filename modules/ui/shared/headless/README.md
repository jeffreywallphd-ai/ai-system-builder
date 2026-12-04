# Shared Headless approval controls

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

`HeadlessPlanApprovalDialog` renders both popup and chat approval surfaces using
the same existing controls and original view/selection/revision identity. Opening
a request does not approve it. Per-change and whole-plan decisions preserve their
existing permission and cancellation behavior.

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
