# Original question port

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

This private port binds the original host-derived actor, workspace, client,
session, turn and opaque turn key. The host must authorize each entry and outward
delivery. Currentness is a captured private assertion, never a model or renderer
claim. The question owner injects request IDs, revisions and the remaining
original deadline. A proposal cannot replace that context or grant permission.

The turn binding publishes, reads and withdraws pending presentation data only.
Answers, trusted human provenance, replay, app transports, UI and broker waits
remain separate implementation tasks. Withdrawal supplies no native Stop,
approval revocation, lease release or physical-settlement proof. No provider,
renderer, A2UI, database or SDK types cross this port.
