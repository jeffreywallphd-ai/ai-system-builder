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
approval fence. Configured original public Roots and tools can opt into it. It shares the
existing receipt lifetime and client/workspace quota, returns only a confirmed
draft reference, and replays without another save. Actual application journeys and parent qualification remain separate from
controlled public approval and transport checks.

Existing Studio source files and derived overlays stay intact. New Studio drafts
have one generated passive declaration file because the original workflow needs
a nonempty resource bundle. Every new immutable write is read back and compared
before acknowledgement. Owned metadata, receipt and quota commit together;
immutable artifact writes are external. Failure preserves uncertain bytes and
does not claim physical rollback. No deletion, code admission, review,
publication, provider or model operation is added.

`composition/headlessAssetDraftInputs.ts` composes readonly finite original
Studio/derived/base metadata and passive four-intent preparation with explicit
tenant/definition placement and original artifact/access ports. It opens no
installer or saved-step owner. Public save remains behind the independent draft
capability, exact original consent and current source/permission fences.

The shared draft metadata facade prepares exact original review/publication
requests without effects or saved content. Its transition consent/effect adapter
retains the original plan ledger and commands. Separate capability configuration,
exact source, current permission and original lifetime checks remain mandatory;
definition publication is not executable admission or library promotion.

## Headless advanced asset metadata

The private `composeHeadlessAssetWindowPreparation` helper prepares seven exact
saved Asset views through a captured original scoped read broker. Current host,
client, actor, workspace and permission surround reads. Results detach before
later policy waits and must match saved versions. User Library targets require
an original linked or copied source. It opens no editor, migrates no legacy
draft and grants no write, publication or execution authority. Public host/tool
wiring and actual view readiness remain separate work. Preparation alone cannot
acknowledge a visible screen or qualify a window journey.

`composeHeadlessAssetTrust` opens only the original organization-partitioned
customization, Studio workflow, implementation and package readers. It does not
initialize Foundation, read artifacts, inspect a new archive or compose an
executable owner. Both public Roots capture this optional reader, retain current
read authorization and validate its exact finite result again before output.

## Private saved-customization reads

`composeAssetSavedCustomizationView` composes original organization-partitioned
repositories and verified artifacts for the interactive app. It does not load
Desktop Asset features, install Foundation, run readiness, convert legacy data,
or invoke authoring transitions. The shared mutable workflow separately exposes
its original readonly `viewReader`, which also bypasses readiness. Both use the
qualified exact saved-revision reader and current workspace asset authorization.

The new IPC/HTTP app read uses its own fixed operation and channels. It is not a
mutable-workflow loader key or a Headless broker operation. Full saved semantics,
defaults and source files stay in the authenticated interactive path. Window
readiness and the separate revocable UI lease remain independent requirements.

`composition/composeAssetSavedStudioView.ts` selects the original organization
partition, saved Studio repository and verified artifact reader. It accepts no
mutable Assets initializer, Foundation installer or publication owner. Desktop
uses it for the existing saved-draft point read; other manual authoring operations
retain original composition. Invalid or foreign partitions deny. Actual native
window readiness and revocable presentation authority remain separate.

