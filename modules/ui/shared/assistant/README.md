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
`AssistantTaskList` displays bounded tasks captured by that original chat. Its
progress, Stop request, recorded result facts and confirmed physical completion
remain separate. Stop task targets the displayed original ID/revision. An
uncertain Stop is not repeated. A retry prepares an editable message only after
a current terminal result and confirmed settlement; a new plan still needs
approval. Existing drafts are preserved. Failed actions use notifications.

A lost Stop reply disables that task's Stop immediately. Only a successful
current task status requested after that Stop can restore its availability.
Earlier in-flight reads cannot clear this delivery marker. Status reads stay
available even when the provider conversation is uncertain.

Reopening the drawer only reads the existing conversation, including a stopped
or uncertain one. Starting a new chat is explicit and delegates eligibility to
the original backend observers. A late old-session response cannot replace a
confirmed new session. Closing presentation never retires a task.

An asynchronous failed turn can arrive in a successful status response. Its
validated public reason reaches the notification center once per session, turn
and failure; repeated or stale reads do not repeat it. User Stop is separate.
An explicit new-chat request first sends Stop for the exact displayed session,
then asks the unchanged backend to prove original settlement. An unchanged old
session is not a successful restart. Unknown Stop delivery cannot open a chat.

Focused component/client/shell tests use controlled protocol replies. They do
not establish actual installed-host journeys, live-provider access or final
roadmap qualification. Those checks remain separate.

`AssistantQuestionCard` shows a current structured question in the transcript
area using fixed native app controls. Choice, multiple choice, Boolean, bounded
text, number and authorized saved-resource options have labels, required/default
information and limits. Local field errors identify missing or invalid values.
The host still validates the actual answer and original deadline independently.
The already registered drawer live region announces question lifecycle changes.
The card uses contextual text and input-associated errors, with explicit focus
on the first invalid input or aggregate summary. It adds no competing alert or
status producer. Existing API failure notifications stay in the notification center.
Labels are text, not HTML, routes or commands. Obvious credential values refuse;
secret setup stays in Settings. Approval references cannot submit approval values.
App-owned native permission controls can accompany a plan reference. They are
private UI composition, outside A2UI documents, labels and ordinary form fields.
The exact authorized native record is opened before any original decision.
Desktop supplies these controls through its existing private UI slot; Managed
uses its existing native plan clients. Both retain popup/chat and whole-plan or
each-change decisions. Closing the question does not change a plan's permission.

Question drafts are private volatile controller state, bounded to 8 KiB for the
one current request per workspace. They are separate from message drafts and the
transcript. Hiding/reopening preserves safe input; actual document retirement,
supersession or confirmed resolution retires it. A current status refresh retains
the field nodes and focus. New questions follow the existing near-bottom scroll
preference without stealing focus. Expiry disables actions and starts no request.

Submit/Cancel captures the exact current displayed question and selected
workspace/app connection before delivery and checks them after waits. Ordinary
answers grant no approval, model call, native Stop or physical settlement. A lost
answer reply disables repeated action until a later authoritative status or exact
acknowledgement recovers it; an older in-flight read cannot unlock resubmission.
Receipts remain response-local, outside stored comparable views, so a later
equal-revision read is valid. Earlier receipts cannot replace a newer question.
API errors use the notification center; neither messages nor errors echo answers.

Resource-selection questions identify their owning workspace and give fixed
instructions to use the existing workspace selector in the app header. A field
label, selected resource or form answer cannot switch the app or move its owner.
After a trusted workspace change, the destination uses its own current assistant
session. The original question, private draft, approvals and accepted work stay
with the original workspace. Switching does not Stop them. A delayed old answer
cannot replace the destination view; return to the original workspace and check
status to recover its authoritative result. Resource options are exactly those
in the current immutable form; the host still authorizes the original resource.
Controlled drawer/controller regressions establish this presentation boundary,
not actual installed-host journeys or production resource-catalog completeness.

The focused component/controller and original shell/client regression tests use
controlled protocol replies. Shared host composition selects the production
question templates; separate installed-host programs test the actual workflows.
These frontend tests alone do not establish original broker continuation,
backend actor authorization or physical task custody, which keep their own owners.
No provider spend or model quality is qualified by these frontend tests.

An outbound-sharing request appears in the transcript and opens the existing
sharing modal for its original host/session/fingerprint/revision. The modal shows
the exact provider/model, data kind/size, tools, limits and expiry before a decision.
It creates no second approval owner. New cards follow the existing near-bottom
scroll preference, without moving focus or replacing the manual editor.

`AssistantQuestionSurface` uses the private versioned renderer port to select the
fixed [A2UI 1.0 adapter](a2ui/README.md) or the same native card. Invalid or
unsupported optional rendering falls back with the same original question,
draft and focused field. Invalid neutral data reaches neither renderer. The
complete original surface/request/component graph and local event context are
checked; no model data selects code, functions, catalogs or navigation.
Private drafts are not projected into a data model or sent outside the app.
Retained callbacks are fenced by the committed activation and current pending,
enabled presentation. Busy/resolved/expired state and unmount cannot reactivate
an old action. Source links/hashes document the reviewed specification; no
executable SDK, remote schema loader or general agent UI engine is installed.

Optional single-choice and Boolean fields offer No preference. An unanswered
optional multiple selection can be omitted when its minimum applies only to
provided values; required fields and supplied selections retain all constraints.
Permitted explicit empty selections keep their original meaning. Longer or
multiline text uses a textarea so its shown value matches the submitted value.
Native and A2UI parity tests cover these cases alongside fallback/privacy and
existing drawer, client, shell, notification and approval behavior.

## Answer a connected assistant

`ConnectedQuestionPanel` reuses `AssistantQuestionSurface` in the drawer's
scrollable message area. Open the drawer and answer the shown form, or choose
Check connected questions. No internal API key or focus permission is needed.
Background discovery is quiet when the connection is unavailable. Notifications
contain generic text, never question labels or answers.

`connectedQuestionController` pins the original scope, host, target and definition.
Refresh preserves field nodes and private drafts. Scope retirement clears this
presentation without backend Stop. An uncertain submission stays locked until
an authoritative read. Resend the same answer appears only when the original
question is confirmed pending; no resend is automatic. Receipt copy describes
app recording only. Ordinary cancel leaves other work unchanged.

A known pending question prevents opening an internal model connection and
disables Send message. Otherwise existing setup/chat behavior remains. Closing
preserves safe drafts and disables retained callbacks. StrictMode and workspace
changes cannot dispose a live shared client. Focused controller, field, drawer
and connection tests are separate from installed-host journeys.

Apply the current shell appearance to the existing drawer and sharing review
portal. Keep one live conversation and one original client while changing
appearance. Preserve resize, focus return and independent plan controls.
Short windows can scroll the drawer to reach all transcript and input actions.
