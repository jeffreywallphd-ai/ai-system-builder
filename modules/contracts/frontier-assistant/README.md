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
