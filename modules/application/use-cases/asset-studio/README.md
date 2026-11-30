# Asset Studio use cases

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

The original Studio workflow owns draft creation, revision-checked editing,
verified resource reads, immutable review snapshots and separately authorized
publication. Keep the original workspace access and publication ports.

Trusted composition can set `authoringOrigin` to `ai-generated` or
`human-authored`. The workflow captures this own data field at construction;
commands and semantic content cannot choose it. Omitted origin preserves the
existing human authoring default and legacy records without an authorship marker.
The small capture and mixed-edit policy is shared with derived customization
through the Asset application service; Studio behavior remains the same.

AI-authored drafts retain their marker when reopened, reviewed or published.
Editing across human and AI origins records `mixed`; further edits cannot erase
that history. Immutable definitions use the existing Asset provenance values.
Review alone does not change who authored the content. Invalid stored markers
fail closed. This metadata grants no review, trust, permission or license.

The Headless custom-draft owner must explicitly compose the AI origin before
activation. This shared support adds no public tool or transport. For rollback,
disable the new authoring admission and retain stored origin and source history.
See the [authoring architecture](../../../../docs/architecture/asset-authoring-customization-and-overrides.md).
