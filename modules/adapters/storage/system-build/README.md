# System build artifact storage

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

The original adapter stores immutable content-addressed build artifacts and
verifies their checksum and recorded size on reads. Existing two-argument reads
retain their original behavior.

A trusted reader can supply an optional `maximumBytes`. The adapter validates
that option through the original artifact retrieval contract, rejects an
oversized or invalid descriptor before retrieval, and forwards the same bound to
the existing storage implementation. Checksum and exact byte-size verification
still apply. Private saved test reports use their existing small report limit;
this option grants no read permission, integrity pass or execution authority.

Hosts must retain the original storage owner and current workspace/resource
authorization. No caller-selected storage path, backend or limit is introduced
by the private window selector contracts.
