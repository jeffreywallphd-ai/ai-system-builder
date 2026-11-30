# Asset authoring use cases

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

Derived customization uses the original exact target catalog, sparse semantic
patches, bounded source overlays, immutable review snapshots and separate
publication owner. Identity, provenance, trust and base lineage are protected.
Keep original workspace, revision, revocation and publication guards.

A trusted composition can select an own passive `authoringOrigin` value. The
shared origin service captures it before waits. Commands and semantic patches
cannot select it. Draft provenance records the origin of customization changes;
edits across human and AI origins become mixed and stay mixed. Review alone does
not reattribute content to the reviewer.

The existing human default is explicit on every new create and semantic edit.
Leaving the constructor option absent cannot create another legacy-shaped draft
that hides an AI-authored base. A new human change to a known AI base therefore
retains mixed full authorship and the AI source indication. Editing a legacy
draft also records the current change origin and invalidates review normally.

For explicitly recorded origins, the immutable definition combines change and
pinned-base authorship. A human base with AI changes is mixed. An unknown base
stays unknown; a known AI contribution is still indicated. Exact base and source
references stay intact. Legacy absence retains the original materialization so
existing unchanged reviewed snapshots remain publishable. Reopen, review and
publication alone do not add a marker or retrospectively change their authorship.

Origin is descriptive metadata. It grants no permission, review, trust or
license. No Headless route or executable admission is enabled by this support.
Rollback disables new admission and preserves saved markers and source history.
See the [authoring architecture](../../../../docs/architecture/asset-authoring-customization-and-overrides.md).
