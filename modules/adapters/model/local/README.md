# Local model adapters

`createLocalTrainingModelFilesAdapter` reuses the same configured-root,
bounded-inventory inspection as Context. Its narrower training profile needs
nonempty `config.json`, unsharded `model.safetensors` and `tokenizer.json`.
Adapter roots and shard indexes remain unavailable. Context retains its existing
tokenizer choices and behavior. The shared helper captures roots before awaits.
Reserved adapter/shard names are refused for any occupied entry, including empty
directories or links; absence checks fail closed on IO errors.
The returned training layout reference is private and proves presence only;
weights/configuration validity, byte integrity, native custody, readiness,
resources, training compatibility and ModelRead permission are not established.
Neither factory installs, downloads, loads a model, writes or changes ownership.

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

`createLocalContextEmbeddingModelFilesAdapter` implements existing-file
inspection for a host-approved Context model. It reuses the bounded model file
lister and configured roots. It does not discover registry records, install,
download, load a model or write files. Explicit network references, outside-root
paths, truncated inventories and unsupported layouts remain unavailable.

The initial profile needs an existing directory with `config.json`, an
unsharded `model.safetensors` and tokenizer data. Presence is not proof of valid
weights or sufficient resources. The runtime still validates and loads safe
weights locally; it cannot fall back to pickle or a different cached alias.
The application rechecks the saved model witness and current actor authority.

These are cooperative file-containment checks. They do not prove native source
custody, physical volume type, immutable bytes or process memory bounds. They
grant no reveal/delete authority, change no ACLs and never adopt retained
offload data. Existing native authority and offload guards remain unchanged.


The shared ComfyUI checkpoint resolver creates synchronized cache files with
exclusive copy semantics. If a file appears after the initial cache lookup, it
preserves that file and tries the existing bounded suffix sequence. Other copy
errors are not retried. Existing cache-hit and model-selection behavior is
unchanged. This cooperative cache operation supplies no Native file identity,
immutable source, reservation or Headless execution authority.

`createImageCheckpointInspectionAdapter` reads one exact saved image Model point
through its trusted current read fence. It accepts only a safe safetensors file
name in that record's regular local directory. It refuses redirected directories,
linked files, stale records and changed authority. One shared inspector permits
one original read at a time and retains refusal after unconfirmed handle closure.
It writes no cache, registry record or runtime state.
After its final registry and policy waits, it rechecks the original directory and
file identity, length and modification/change timestamps, and streams the file
again to compare hashes before returning. Rapid same-length Windows writes can
share timestamps, so metadata equality alone is insufficient. The two reads keep
the same constant-memory bound and do not claim an immutable file snapshot.

The read reuses `checkpointFileDigest`: payload hashing streams in at most 1 MiB
chunks, with one original read outstanding. Each read is capped by the remaining
observed file length; a separate one-byte EOF probe refuses appended data before
hashing it. Current authority is checked before and immediately after each payload
read. Short reads continue until EOF; truncation, mutation and uncertain descriptor
closure refuse the result. This reduces read-operation overhead without changing
the five-second host read deadline or adding a cache. The buffer adds at most
768 KiB over the former 256 KiB implementation; live permission and identity
checks still run around every original read. Optional structural header
inspection is capped at 16 MiB and 100,000 tensors.
The immutable result contains only exact selectors, byte length, hash and explicit
limits of verification. This is a cooperative, same-account-trusted observation,
not a source freeze, supplier attestation, physical quota or model compatibility
check. Later proposal, approval, runtime execution and separate image import
must independently validate their current authority. Ordinary headed checkpoint
selection and copying retain their existing behavior.

`createOriginalApprovedImageCheckpointSource` supplies a private, one-use
resolver and its own synchronous closure witness. Use that exact pair for one
approved invocation. The witness reads cached facts only. It does not rerun
permission checks, read files, cancel work or clean up storage after withdrawal.
It confirms completed source/cache reads, actual closed read/write descriptors
and removal of this source's known staging file. The verified cache is retained.

Only this qualified path requires original native Promise observations and void
close/removal results. Pending operations, opaque returns, changed Model
callbacks, reentry and unconfirmed closure/removal keep its witness false.
Generic resolvers retain their existing behavior and supply no such witness.
This remains cooperative local evidence, not immutable storage, a physical quota
or protection against another process using the same account.

The optional `reviewedStorage` configuration adds a private reviewed-copy session
to the existing generated-model adapter. Default callers retain the ordinary
copy method. Binding captures closed request, context, limits and original
control methods synchronously, without IO. The application must supply its
original named staging directory, exact reviewed hashes and separate Save
consent; no public request can select a directory through this capability.

The session copies only its safe, flat full-model or adapter inventory into one
exclusively fresh private leaf. It checks source and copied bytes, file identity,
finite payload/time limits and observed free disk space. Copies use at most
1 MiB buffers. The private leaf is outside ordinary cache-discovery naming.
Successful copying grants no Model registration, approval or readiness.

Keep the original write Promise through any outward timeout. A fence stops new
write work; it does not close an original read/write/open/close operation. Status
exposes actual pending operations and handles. Unknown IO stays unconfirmed.
Discard requires actual original IO closure and an independent application
decision that no committed or uncertain Model reference can use the copy. It
removes only its unchanged known files and empty owned leaf, never the source,
foreign additions or substituted data. This is ADR-0049 bounded-local storage:
the signed-in user and installed dependencies remain trusted. Observed disk
headroom and declared bytes are not an OS quota, durable reservation, protected
restart or protection from another process using the same account. The separate
protected-storage proposal, exact Save/registry integration and host
qualification remain outside this component.
