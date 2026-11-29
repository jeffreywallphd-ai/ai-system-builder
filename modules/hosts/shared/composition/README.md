# Shared host composition

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

These helpers assemble existing application ports and adapters for the hosts.
Keep request identity, original lifetime and explicit capability boundaries.
See the [host guide](../../README.md) and
[runtime model](../../../../docs/architecture/runtime-model.md).

Bounded local training passes only `verifyFinalizedFiles` and
`inspectVerification` to the original session. These frozen methods retain their
original publication receiver. The broader filesystem owner stays private; its
fence and inventory methods are not part of that session capability. The strict
consumer still rejects unknown methods. A focused regression crosses the real
composer, filesystem publication and original prepare decoder with an inert
channel sentinel. It starts no worker and supplies no past cleanup proof.
