# Filesystem Artifact Store Adapters

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

`createFilesystemArtifactObjectStorageAdapter` is the canonical filesystem-backed
`ArtifactObjectStoragePort` implementation for host-local artifact bytes.

`createFilesystemArtifactStorageAdapter` remains as a backward-compatible alias.

`createLocalArtifactCatalogPersistenceAdapter` is the local artifact-catalog
persistence adapter that owns append/browse/read catalog-record behavior.

`createFilesystemArtifactBrowserReadAdapter` is an artifact-browser read adapter
that depends on the catalog seam for metadata reads and optional storage presence
checks for content descriptor availability.

`createFilesystemArtifactContentRetrievalAdapter` is a separate media-view
retrieval adapter for actual image bytes used by viewer rendering paths.

Current behavior:

- stores artifact bytes to disk under a configured root directory,
- appends image metadata via injected artifact catalog append port,
- serves artifact browser browse/detail/content-read from artifact catalog records,
- keeps browser contracts storage-key based and path-agnostic,
- keeps `artifact.content.read` descriptor-oriented,
- serves actual image bytes through the separate `/artifact/media/view` retrieval path.

Desktop and server inject the local binding writer for fresh generated upload
keys. A verified new buffered or streamed upload records its workspace-owned
primary local binding before catalog success. Missing workspace/catalog or failed
binding persistence denies the operation. Persisted catalog/binding identity is
checked before publication and again before binding; metadata-only collisions
deny too. Final create-if-absent operations use each owning metadata CAS and
refuse an older or unsupported conditional writer. Request key/workspace/overwrite are captured before awaits, and a fresh
binding always uses no-overwrite publication. Explicit-key writes do not adopt a
binding, and preparation still rejects missing/foreign bindings before source I/O.
Publication is not a metadata transaction: a failed or uncertain metadata write can
leave unregistered owned bytes for normal recovery; it never reports success or
deletes unrelated files. Native publication/parent-substitution qualification
remains separate from these cooperative ownership checks.

Resumable local-file tasks use `createFilesystemIngestionFileByteStorageAdapter`
through the private application publisher. It inspects bounded checkpoint content
before reservation and checks exact EOF size/SHA before exclusive target linking.
Each incoming chunk uses its intrinsic byte length for admission and a private
copy of exactly that size. Instance size accessors cannot weaken the bound;
shared growth beyond the admitted copy denies before publication. Hashing and
writing use the same private bytes.
Its opaque task-owned key cannot overwrite an existing file, and post-publication
errors never delete the target. It writes no binding/catalog itself: the publisher
conditionally records exact metadata only after durable byte acknowledgement
and its one successfully acknowledged origin-issued CAS. Retries never recreate
missing or deleted metadata; complete exact existing origin can be verified.
Desktop retains its existing object path; server captures its organization prefix.
Unknown writing stays retained and cannot be resumed as byte authority. These
cooperative file checks do not qualify hostile native races or crash recovery.

The exported ingestion byte-storage component can be tested separately from the
publisher and hosts. It checks workspace scope and finite byte limits before it
reads a stream. Inspection creates no target. Publication checks the complete
size and digest before publishing the final target, preserves existing targets and returns
sanitized failures. Its synthetic tests cover these component behaviors only;
they do not qualify the complete ingestion workflow, native file races or recovery.

`createFilesystemContextResultByteStorageAdapter` reuses the private verified
stream mechanism for generated Context bytes. It permits only the two Context
archive media types, a nonempty size up to the existing 64 MiB artifact limit,
an exact SHA-256 and a 32-character lowercase hexadecimal publication identity.
The byte key is derived as `workspaces/<workspace>/artifacts/context/<identity>`.
Server composition can supply its existing organization context provider; the
publisher captures scope before producer or writer awaits. It writes no catalog
or primary binding and never deletes a published target after an uncertain
acknowledgement. There is no existing-object adoption or overwrite mode.

The shared helper copies each intrinsically bounded chunk and verifies complete
EOF size/hash before the contained writer links its final target. Existing
ingestion normalization, bounds, namespace and result contracts remain intact.
These component checks do not qualify native races, crash recovery, the owning
Context task/review admission, metadata commit or public save/query workflows.

`createFilesystemContextResultOutputSourceAdapter` reads a private output chosen
by the existing Context task owner. It rejects traversal, links, non-regular or
multiply linked files and mismatched size/identity before streaming. It reads in
bounded 64 KiB chunks and permits at most one excess-byte observation; complete
file facts are checked again at EOF. No filesystem discovery, write, deletion or
adoption is available. The reader closes its handle when the consumer finishes,
fails or stops. The owning use case must not accept its directory or handle from
a client, and native parent-substitution/crash qualification remains separate.

`createFilesystemTrainingResultFileByteStorageAdapter` is a separate internal,
per-publication training byte publisher. Explicit file/count/total payload bounds
have no defaults and do not prove measured disk capacity. It captures its
publication identity and first valid workspace/organization scope. Files use
private `artifacts/training-results/<publication>/<index>` keys, two finite
container media types, exact nonempty size/SHA and the existing verified stream
and exclusive contained writer. Copies are serial; each accepted index is one
use. Invalid scope, malformed data, duplicate, concurrent and over-budget calls
consume no source. An accepted uncertain write fences the whole publication and
retains declarations; it cannot overwrite/adopt or compensate a published target.

This component writes no catalog, binding or Model record and offers no read,
delete, recovery or Save capability. It keeps the contained writer's existing
pre-publication temporary-file handling. Declarations and acknowledgements are
local software facts, not complete Native custody, physical allocation, hostile
race/crash proof or global settlement. The owning coordinator still needs actual
reserved capacity for both copies, original source guards and transfer lineage,
fresh permission, separate Save and final worker/host qualification. No production
producer or public Root is configured by this component.

Private `trainingResultInventory` encodes the receiver's complete metadata into
the existing `ASBTRS02` input for the protected result container. It revalidates
passive records, contiguous groups, checkpoint/candidate roles, fixed name labels,
media types, exact sizes/hashes and total limits before allocating at most12,300
metadata bytes. Golden-vector and malformed/proxy/accessor tests run with the
focused training-storage checks. It loads no native module and performs no file
operation. Encoded bytes do not prove permission, custody, capacity or Save;
actual native backend composition and worker/host qualification remain pending.

Private `createNativeTrainingResultFileByteStorageAdapter` bridges the byte port
to trusted, already-loaded original Node-API bindings. It captures the frozen
ten-method ABI, explicit limits and tenant/actor/context before creating one
original opaque store. Complete captured metadata precedes ordered verified8KiB
writes and original native finishes. No path-based result reader or loader is
added. The returned private original owner supports fenced finalized logical
readers and original-handle discard, with no unknown/pending operation or reader
retirement inferred. The qualifying coordinator must independently authorize
reads and cleanup and prove worker/SDK/Job retirement before global credit.
Neither injected function references, frozen objects nor local observations
attest native provenance or confer application permission. Inert ABI-shaped
tests exercise logical control flow only. Default hosts remain uncomposed;
installation binding, actual capacity, parent/crash protection, full pipeline,
review/Save and host evidence remain pending.

The original owner's `inspectFinalizedFiles` returns a detached frozen inventory
only after its publication fence, all file acknowledgements and current native
inspection agree, with no pending IO, reader or uncertainty. It retains group,
fixed name, role, media type, size, checksum and private logical reference for
each file; it exposes no encoded buffer or physical path. These are finalized
file facts, not task success or the receiver's final delivery acknowledgement.
The coordinator must also check original receiver/session completion and fresh
application permission before candidate review. Inert integration tests connect
the real receiver and bridge for multi-file checkpoints/candidates and reject
corrupt candidate bytes. They supply no physical or model-quality evidence.

The private bounded-local training Model-copy adapter captures an exact source
snapshot, original request/actor/workspace and finite limits. It reuses the
contained streaming writer and checksum verifier, creates one fresh task-owned
copy, and checks expected sizes/hashes, source identities and free disk headroom.
Original source operations and destination lifetimes remain retained through
cancellation or a bounded outward deadline. No historical trees are adopted.
A private loader locator requires current authority and complete known IO.
A permanent fence prevents new use. Discard requires separately captured original
cleanup authority, ended worker/SDK/Job use and start admission, known IO,
unchanged original file identities and no unexpected directory entries.
This is the explicit trusted-local profile in ADR-0049, not exclusive Native
custody, a physical shared quota, antirollback or protected crash recovery.
Those stronger requirements remain pending in the separate storage roadmap.
There is no strict-profile fallback, global quota credit or host activation.

The explicit local training result-publication factory wraps the existing contained byte writer. It captures the complete allowlisted checkpoint/candidate inventory and original actor/workspace/request, matches each ordered file index/media/size/hash, and checks current permission and actual disk headroom before writing. Finite deadlines retain late original operations; refusal permanently fences this publication without retry or cleanup credit. Only fenced, fully acknowledged, known-closed original IO exposes a detached typed inventory. That inventory records delivered bytes, not current file integrity, the final receiver ACK, original worker retirement, model readiness or Save approval. The qualifying coordinator must still compose those separate checks. Ordinary publication and the exclusive Native adapter retain their existing behavior.

Free-space admission reads the existing result directory's own volume. Before
the first contained write, an absent result directory can use only its existing,
canonical direct parent's volume. Admission creates nothing, rejects links,
non-directories, aliases, missing parents and errors other than direct-root
`ENOENT`, and rechecks directory identity and authority after observation. If the
root appears during that parent observation, admission refuses. The contained
writer still owns directory/file creation and validates its normal boundaries.
These cooperative observations are not a reservation or protection from hostile
filesystem races. An initially absent-root session regression delivers actual
fixture bytes through the original receiver and verifies retained files after
inert worker retirement; it does not qualify real model execution or Save.

The artifact-store family exports the bounded-local Model-copy factory for
trusted host assembly. Shared training composition pairs it with the existing
local result publisher under one explicit startup profile. Exposing the factory
performs no IO and grants no file, execution, cleanup or Save authority. The
original adapters still validate actual context, source bytes and known IO.

## Original generated-image inspection

`createOriginalGeneratedImageOutputReader` is a separate private, read-only
adapter for the configured Comfy output root. It captures exact selection and
current read controls before IO, rejects traversal, aliases, links, non-regular
or multiply linked files, and checks original file/directory identity before
and after reading. It uses the existing 64 MiB default and 512 MiB maximum
generated-image byte ceiling. Reads and SHA-256 use at most 64 KiB buffers;
after the final permission wait the original handle is rehashed before facts
return. This catches same-size rewrites that share a filesystem timestamp.

The internal PNG codec supports the current static 8-bit RGB/RGBA output. It
checks the signature, critical chunk order, chunk names and CRCs, expected
64–4096 pixel dimensions, a single contiguous IDAT stream, exact decompressed
scanline length, valid filter bytes and final IEND. Inflation uses 16 KiB
chunks and stops on excess decoded data. Ancillary contents are not interpreted
or returned; unknown critical chunks, animation and unsupported pixel formats
are refused. The outer reader rejects trailing file bytes. The parser is not
an image-quality or complete ancillary-metadata conformance test.

Preparation performs no file operation. A prepared invocation is one-use;
concurrent reads cannot clear another read's ownership. Actual original file
and decoder closure precede settlement. File close needs its known original
void acknowledgement and an actually closed descriptor. Authority waits use
the strict original Promise/prototype/species fence with boxed fulfillment;
caller then/constructor hooks cannot become another effect. An unknown authority
return or a failed file close permanently fences
the reader and stays unconfirmed; it is not retried or converted into cleanup
credit. Failures expose a fixed message. The adapter never writes, deletes,
starts an engine, imports an image or adopts a task after restart. These are
cooperative bounded-local observations, not immutable storage or protection
against hostile same-account races. Task-lineage review, separate exact-byte
import and actual runtime/host qualification remain separate work.

## Exact reviewed-image byte publication

`createOriginalGeneratedImageBytePublisher` is a private, inert, one-use byte
producer. Trusted composition supplies initialized plain local output/storage
roots, exact organization/workspace scope and the host's existing organization
prefix mode. The original import owner must obtain separate consent and current
task/actor/client/host authority before invoking it. Target facts confer neither.

The producer captures passive file/size/hash selection and original read/write
controls. It rejects foreign scope, traversal, aliases, links, changed source or
configuration and excess bytes. It copies with 64 KiB reads through the existing
verified stream and exclusive contained writer into a fresh generated-image key.
The complete copied size/SHA is checked before final publication; the original
source closes before stream completion. Both source and writer must have known
local IO closure before acknowledgement. The existing 64 MiB default and 512 MiB
ceiling remain. Original PNG-format review is an upstream prerequisite; copying
does not perform a new format inspection or model-quality test.

The original source is never deleted. A known failed copy can have closed IO
without a confirmed publication. Unknown original returns or close stay held;
uncertain published bytes are never compensated or adopted. Permission withdrawal
after an issued write refuses acknowledgement and retains any resulting bytes;
it is not rollback of already-issued IO. Results omit physical roots and source
names. This producer writes no artifact/binding/catalog or Image record, installs
or starts no runtime, grants no cleanup and supplies no protected/native custody
or crash-recovery proof. Separate approved import and actual host qualification
remain later work. Ordinary image persistence retains its existing behavior.

