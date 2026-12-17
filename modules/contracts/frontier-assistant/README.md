# In-app frontier assistant contracts

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

This family defines bounded app requests and display replies over the shared
transport envelope. API and IPC specialize the same operation identity. It reuses
the Headless approval decision vocabulary and the configured assistant provider
selection. No request grants permission or selects credentials, an owner, a
provider override, a source executor or a physical cleanup witness.

The host supplies current frame/document, actor, organization and workspace
authority. A session, turn, revision or pending display is correlation only.
Approval facts describe the original provider transfer and its limits; the
original approval owner still makes and enforces decisions. Hiding a drawer is
separate from the explicit Stop command. Stop and terminal text do not establish
native task settlement.

Approval displays carry at most 35 exact tool names: the original catalog of
34 tools plus the app's existing user-input tool. The application port and all
provider adapters share this contract bound. Displays retain all 35 names;
36 names, duplicates, active entries and invalid correlations still refuse.
This count grants no new operation, provider request or spending permission.

Readers reject unknown fields, accessors on ordinary records, malformed nested
values, mismatched correlations and byte overflow. Node adapters must reject
proxies before using pure contract readers; browser contracts cannot identify a
Proxy without executing its traps. Public text also needs the original host's
protected-content/publication checks. These shapes do not authorize raw keys,
provider bodies, protected source or private diagnostics.

`owned-assistant-tasks` adds at most 32 session-owned task observations. A public
task ID, exact revision and read/Stop action select only the original private
source. Family labels, progress, cancellation acknowledgment, recorded numeric
review facts and physical settlement are distinct. Retry availability prepares
a message for a new approved plan; it cannot replay a mutation. Readers reject
contradictory Stop/retry flags, unbounded lists, foreign IDs and unknown fields.

A task card can keep its stable reference while its activity is unavailable.
Only a fresh authorized observation can include progress, result facts or task
controls. A later Check status action uses the same task reference and checks
the original owner again.

Image generation uses the same bounded task observation contract. Its original
job can report progress, accept a Stop request and present current file/byte
summary facts after the model turn ends. A task card, successful status or Stop
acknowledgement grants no output import or physical cleanup proof.

`answer-question` carries one bounded Headless answer/cancel DTO through this
same operation. Normal `read` presents a question and its pending, answered or
cancelled state. Pending input uses `input-required` only for a running original
turn without an outbound approval. The complete host/workspace/session/turn and
answer target are correlated. A values-free receipt appears only in its exact
answer response; a historical replay can coexist with a newer pending question.
These codecs prove neither freshness nor a human click. Actual authorization,
expiry, field validity and original source ownership remain application checks.
An answer cannot select a tool, approve a transfer or certify native completion.
