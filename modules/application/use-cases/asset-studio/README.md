# Asset Studio use cases

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

The original Studio workflow owns draft creation, revision-checked editing,
verified resource reads, immutable review snapshots and separately authorized
publication. Keep the original workspace access and publication ports.

Trusted composition can set `authoringOrigin` to `ai-generated` or
`human-authored`. The workflow captures this own data field at construction;
commands and semantic content cannot choose it. Omitted origin keeps the
existing human authoring default, recorded explicitly on new creates and edits.
Only previously stored legacy records retain an absent authorship marker.
The small capture and mixed-edit policy is shared with derived customization
through the Asset application service. Reopening, reviewing or publishing an
unchanged legacy record does not insert a marker or rewrite its reviewed source.
A new semantic edit records its current origin and uses the original revision
and review-invalidation rules. Historical attribution is not corrected in place.

AI-authored drafts retain their marker when reopened, reviewed or published.
Editing across human and AI origins records `mixed`; further edits cannot erase
that history. Immutable definitions use the existing Asset provenance values.
Review alone does not change who authored the content. Invalid stored markers
fail closed. This metadata grants no review, trust, permission or license.

The Headless custom-draft owner must explicitly compose the AI origin before
activation. This shared support adds no public tool or transport. For rollback,
disable the new authoring admission and retain stored origin and source history.
See the [authoring architecture](../../../../docs/architecture/asset-authoring-customization-and-overrides.md).

`ReadSavedStudioDraftUseCase` opens an exact saved Studio identity using only
original workspace AssetRead authorization, draft reads and verified artifact
reads. It captures a plain canonical query, detaches the saved record, uses the
shared original resource decoder and descriptor checks, then rechecks policy
and the entire saved record. A changed revision/source, foreign identity or
corrupt artifact denies the view with a fixed error. It has no installer,
publication or writer port. The mutable workflow delegates its saved point read
to this owner and reuses the same resource helper for review; its other lifecycle
operations retain their original owners. Private fields remain interactive app
data. This reader alone qualifies no window reveal or Headless parent criterion.

