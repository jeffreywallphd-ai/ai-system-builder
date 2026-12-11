# Shared in-app assistant

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

`AssistantDrawer` supplies the same nonmodal chat panel to Desktop and the thin
client. Host roots supply the original transport client and plan approval
controls. The fixed portal leaves the manual editor tree and shell layout intact.
The header button, Escape, focus return, keyboard/pointer resize and small-window
layout affect presentation only. Settings navigation retains the current draft.

The private controller owns a bounded volatile workspace conversation. The view
keeps up to eight workspace controllers and 512 KiB of displayed text per chat;
older displayed messages can be hidden. Draft input uses the contract UTF-8
limit. Neither chat, keys nor browser document proof is saved in browser storage.
Model text is inert text, never markup or an approval control. Actionable errors
use the original notification center; progress and permission states stay local.

Strict request/reply correlation, original client identity, workspace, session,
host and monotonic revisions fence delivery. Unknown mutation outcomes keep the
original turn and use status checks instead of replay. A missing initial
connection proof cannot be guessed or silently replaced. Closing the drawer
does not Stop; actual document retirement clears private presentation and retires
the local client without claiming backend cancellation. StrictMode probes do not
dispose the live document. A closed protocol view is not a worker-exit proof.

`AssistantDisclosureDialog` reuses `ModalDialog` for the exact host-derived
sharing request, data kind, provider/model, tool availability, limits and expiry.
Full-scope or per-message choices remain explicit user actions. Original
`HeadlessPlanApprovalDialog`/host controls separately review app plans in popup
or authenticated chat. Every decision still reaches the original backend owner.
Switching the workspace or original app connection retires the native approval
view, including delayed opens. It cannot relabel an earlier selection as current.
This UI slice does not yet provide the native background-task projection and
source-specific Stop/review/retry bridge required by task 34.

Focused component/client/shell tests use controlled protocol replies. They do
not establish actual installed-host journeys, live-provider access or final
roadmap qualification. Those checks remain separate.
