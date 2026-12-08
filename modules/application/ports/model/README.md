# Model ports

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

Model ports carry application operations and host-private metadata. They grant no
filesystem, provider, runtime, transfer or publication authority on their own.

`ModelMutationPolicyContext` exposes attempt-local workspace reads and domain
authorization only. It never contains a native transaction or write handle.
`ModelValidationPolicyContext` preserves the existing validation contract.

The optional download registration methods select the original workspace,
provider, Model ID, resolved record ID and complete saved-record revision, or
explicit absence. Selection reads recorded metadata only. Guarded registration
compares that selection and current authorization in one host-owned transaction.
An unknown selection or changed record cannot become a new registration grant.

Inputs and original control methods are captured before waits. Private controls
are never client JSON, stored records, public API/IPC data or diagnostics. The
downloaded Model path stays host-private. A record comparison does not prove
Model bytes, compatibility, readiness, accuracy, cleanup or physical custody.
Ordinary application and host activation require separately qualified composition.
