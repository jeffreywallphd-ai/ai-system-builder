# Image metadata persistence

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

The ordinary registry keeps its existing register, read and descriptor APIs.
Registration can update an image; its file and structured-store behavior remains
compatible. Private image-resource aliases use their separate indexed identity
adapter.

`ImageAssetCreatePort` is a separate conditional creation role. The local registry
captures optional host-private `guardedCreation` configuration: exact organization,
workspace and original `DocumentMutationAuthority`, plus the original platform
document owner. Without it, conditional creation is unavailable. A raw-file store,
scoped wrapper or missing/active/replaced owned transaction cannot supply it.

The host must bind that authority to this exact scope. Its fresh authorization
must use the supplied attempt-local readonly policy reader, including the correct
organization selection. A function reference, callback presence or caller ID is
not application permission or provider provenance. The existing
[guarded document mutation](../shared/README.md) supplies actual current checks,
original owned transaction, fixed organization partition and pre-commit fence.

Creation requires an explicit stable image ID and passive, bounded record data.
The absence check and insertion occur in one pure scoped mutation. Existing IDs,
including foreign-workspace or byte-equal records, are never replaced or adopted.
Malformed image maps are retained and refused. Inputs and creation time are copied
before awaits; current source/configuration/method checks surround callbacks.
Original permission Promise results stay boxed; active or unsupported contracts
cannot become permission. A returned acknowledgement contains the exact new ID.

Failures use a fixed message. Lost acknowledgement or withdrawal after an issued
commit can leave a record; the adapter neither deletes it nor authorizes replay
or recovery. The import owner must retain its original outcome. Ordinary updates
remain a separate API. New test fixtures clean only their verified owned temporary
directories; SQLite creation tests use the real production store in memory.

This component creates no file bytes, artifact/binding/catalog or runtime task.
The original import owner must separately establish current consent, exact task/
actor/client/host association, owned artifact-first publication and replay/failure
handling. Core/SQLite tests prove these metadata semantics only; public host,
PostgreSQL workflow, real engine/model, durability and final qualification remain
separate. No migration, deletion or protected storage service is introduced.
