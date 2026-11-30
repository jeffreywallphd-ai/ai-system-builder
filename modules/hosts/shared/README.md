# Shared host helpers

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

Read the [composition guide](composition/README.md) for shared assembly and the
[host guide](../README.md) for dependency boundaries. Application and domain
rules stay in their original owners; hosts select existing adapters and policy.

## Private declarative asset saves

`composition/headlessAssetDraftChanges.ts` assembles the original Studio and
derived create/update workflows using the supplied owned metadata transaction.
Original workspace access and current host policy apply. The host must select
its existing definition placement explicitly; no organization/platform fallback
is inferred from a request. The trusted composition records AI authorship.

The private draft store needs the original approved-step authorization and
approval fence. It is not connected to public Roots or tools yet. It shares the
existing receipt lifetime and client/workspace quota, returns only a confirmed
draft reference, and replays without another save. Task 5 and parent checks
remain pending until public approval and transport integration qualify.

Existing Studio source files and derived overlays stay intact. New Studio drafts
have one generated passive declaration file because the original workflow needs
a nonempty resource bundle. Every new immutable write is read back and compared
before acknowledgement. Owned metadata, receipt and quota commit together;
immutable artifact writes are external. Failure preserves uncertain bytes and
does not claim physical rollback. No deletion, code admission, review,
publication, provider or model operation is added.
