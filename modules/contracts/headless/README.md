# Headless contracts

The optional `host.describe.imageOperations` field describes only the finite
configured image routes. It is separate from generic read operations and grants
no Model/file permission, installation, runtime readiness or native custody.
Image reads use exact saved versions or original task UUIDs. Stop uses its own
fixed control path and original plan/revision/step. Generation and output import
have separate exact approval contracts; transient text belongs only to generation.
Default and unconfigured consumers keep their closed image refusal.

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

These portable codecs describe bounded requests and responses. They grant no
actor, workspace, provider, filesystem, model or execution authority. Hosts must
check their original owners, current policy and publication boundaries.

An enabled Workspace step returns whether it created or selected the workspace,
the source workspace ID, and the resulting workspace ID. The decoder checks the
original fingerprint, approval revision and step. The host checks the exact
approved action and resulting reference before releasing it.
Desktop and Managed use the same `workspaceAction: true` marker. The caller
needs the exact approved step, and the owner must confirm current authority
before releasing the result. An enabled Managed connection uses its original
workspace scope throughout the request. A different workspace requires a new
browser selection and a new scoped connection.

`settings.readiness` takes one exact host incarnation and workspace. The result
contains the effective Python device and precision, the image processor
preference, and the existing Python lifecycle state if available. An absent
runtime state is `not-checked`. Decode only those finite values and verify the
original host and workspace. This read requires an explicit trusted grant.
Existing paired clients keep their current operations.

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

Desktop and Managed image connections reuse these same closed codecs. The
Managed image-control path is a fixed authenticated Stop endpoint, separate
from generic reads and approved steps. Public discovery exposes image operations
only for a configured original family and authorized planner. Client opt-in and
schema discovery grant no business, model-source, import or native authority.
