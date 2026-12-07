# Shared document persistence

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

`readDocumentRecord`, `writeDocumentRecord` and `mutateDocumentRecord` preserve
existing JSON compatibility and selected structured-store behavior. Ordinary
calls keep their established queue, optimistic-conflict and Windows publication
retry policies. This seam is adapter-internal; application code uses typed ports.

A mutation can opt into an original `DocumentMutationAuthority`. It is an
in-process capability, never parsed from JSON, a stored document or a client
request. The helper captures its two original methods and receiver, checks
currentness around fresh readonly authorization, and rejects changed methods,
accessors and proxies. `assertCurrent` must be synchronous and return undefined.
Authorization must be valid in the chosen transaction; it may not issue external
business effects. Serializable owned-store retries keep the store's existing
bounded policy and repeat only the pure mutation and checks.

For JSON, guarded mutations keep the existing per-target queue. Check authority
after awaited reads and before transformation, temporary-file entry and every
publication attempt, including a Windows retry. Close the original temporary
file before publication. On denial or failure remove only that newly created
temporary file; preserve the previous target. Currentness before an already
issued filesystem effect is not a promise that the OS operation can be revoked.
The optional fourth `writeDocumentRecord` argument is a file-publication check;
it refuses use with an ordinary DB writer.

For DB mutation, guarded calls require the selected original provider's own
`runInOwnedTransaction` and synchronous pre-commit check. Checks surround awaits
and the original actual commit. A missing, changed or active provider is refused;
there is no ordinary-transaction downgrade or organization-wrapper upgrade.
The transaction owner preserves unknown commit/rollback outcomes. A caller must
not replay an uncertain external write based on a rejected publication.

These guards add no ACL, storage service, file-byte custody, anti-rollback or
public authority. Host composition must provide the original correctly scoped
transaction and compatible policy. Feature tests cover queued revocation,
rollback after a private transaction write, changed checks, no downgrade and
post-close file-publication denial. Full host/global/native qualification remains
separate from this helper's local synthetic evidence.

DB authorization receives an attempt-local `DocumentMutationPolicyReader`:
point reads and scoped organization selection only, with detached returned JSON.
Organization selectors must pass the existing identifier contract before the
original store is called; missing or malformed selectors cannot choose a view.
It has no writes, deletion, listing, transaction or root-owner operations. Reader
methods retain their original receivers and expire after the policy callback.
Unfinished reads are fenced, drained and rejected before mutation/commit, rather
than freeing an owner with I/O still pending. A policy must use this supplied
reader for same-store reads; an old closure that ignores it and uses its outer
store remains safely unsupported. Its rejected diagnostic evidence is retained.

An original platform-owned guarded mutation may select a fixed internal
`documentOrganizationId`. The record read and write use that exact organization
view; fresh readonly policy uses the original platform transaction. Invalid
selectors, file-only storage, a scoped provider or absent authority deny this
mode. Ordinary mutations retain their selected store. This capability is not
parsed from client input and grants no root/write access to application policy.
