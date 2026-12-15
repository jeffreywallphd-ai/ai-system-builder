# Headless contracts

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

These portable codecs describe bounded requests and responses. They grant no
actor, workspace, provider, filesystem, model or execution authority. Hosts must
check their original owners, current policy and publication boundaries.

## Images

Image support requires explicit host composition. The generic read family does
not inherit image operations. Generation approval binds an exact saved Model,
checkpoint checksum, prompt digest and finite settings. Import requires its own
approved plan over an exact current task/output review.

`readHeadlessImageReadRequest` also decodes `models.image-plan`: a metadata lookup
by exact workspace, plan fingerprint and step. A current original host can return
its already retained task UUID, with native custody explicitly unchecked. Unknown
or foreign lineage must refuse. The host must not reconstruct or adopt a task
from stored status. The action decoder used to bind held native task controls
excludes this metadata operation.

Task status, output facts, a cancellation acknowledgement and model metadata are
independent of native completion. Replies omit private prompts, physical paths,
credentials and raw worker output. Portable codecs cannot identify JavaScript
proxies without evaluating traps; Node ingress must reject them before decoding.
