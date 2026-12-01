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


## Saved customization view

The separate `ReadAssetDerivedCustomizationDraftViewUseCase` has only original
read ports. It binds an exact saved workspace, customization and revision, reads
the pinned eligible base and verified immutable overlay, and rechecks current
asset permission, the saved record and the base before returning app data. It
never calls review, publication, a snapshot writer, an installer or an executor.
Missing, changed, revoked, active or unverifiable data produces no view.

The interactive result keeps the actual record status. Its semantic projection
contains no inferred lifecycle, review or provenance fields. Source merging
retains the original protected-file rules. The protected definition resource is
not regenerated; the separate review workflow owns that step. Full source,
patches and defaults must stay in the authorized interactive read path, outside
connector metadata, context, acknowledgements and diagnostics. Public UI wiring,
native readiness and window qualification remain separate from this reader.

Private semantic data keeps the original derived-patch structural limits, not
connector metadata limits or the separate Studio whole-definition allowance.
Descriptor inspection rejects active data before copying; it does not add a new
preallocation guarantee. Original record, target and source validation remains.

Pure materialization is shared with the original workflow. Existing review and
publication bundle ordering, provenance and generated definition bytes remain
unchanged. A shared inert fixture lets both complete lifecycle and read-only
cases exercise the same original persistence and verified artifact adapters.
