> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

## Headless System lifecycle metadata

The original read broker exposes `systems.lifecycle-inputs` only when its saved
metadata owner is configured. A current paired plan-review client can select one
exact saved system/revision, build preparation, build or release. Original
workspace, Asset and applicable resource permissions apply around reads. Root
shares its unchanged trusted build profile with the passive preparation owner;
the request cannot select a profile or start the lazy Asset feature. No build,
release, deployment, Model load, installer or window action follows from a read.

Configured plan-review clients can prepare exact saved-System changes through `systems.prepare-design-change`. The Root uses the original metadata-only design composer in its organization partition. Current AssetWrite and original resource permissions are mandatory. Returned proposals are data; the separate design approval/Save capability remains disabled until its own public activation qualifies.
