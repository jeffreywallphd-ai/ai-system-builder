# Asset use cases

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

`ReadHeadlessAssetMetadataUseCase` is a read-only application component. Its
closed request and result contracts are in
`modules/contracts/headless/headless-asset-metadata.ts`. This component alone
does not advertise a public tool or enable a host operation. Host composition
must supply the existing workspace-effective registry, never the global reader
or a raw definition repository.

Reads require the original `WorkspaceAssetAccessPort` with `asset:read`, in
addition to the current Headless policy and exact organization, principal,
workspace and host. Authorization surrounds the registry await and outward
projection. A changed actor, host or currentness fence prevents release of data.
Recheck current authority synchronously after each awaited permission result,
before data dispatch or release; a queued withdrawal can run at that handoff.
An unavailable owner returns a closed error without an alternate lookup.

The inventory returns up to 32 effective asset cards per request. Pagination
uses the original workspace facade's query-bound cursor. Detail reads require
an explicit immutable definition version. Results include configuration field
definitions, ports, requirements, dependencies, slots and safe source summaries.
They omit saved/default configuration values, examples, author context, full
definition descriptions, private source, arbitrary metadata, resource bytes,
private source-workspace identities and provider or filesystem locators.
Configuration constraints and options are not a complete exported schema;
`detailScope: planning-summary` and `configurationValues: not-included` state
that limit. Original asset validation remains authoritative for changes.

Security impact is relevant. A connected agent can submit malformed data or
observe a revoked session, and provider records can contain private or hostile
fields. Node ingress rejects local proxies before portable reflection. Select
only own passive fields; never evaluate private accessors. Closed codecs detach
and bound the selected output, reject contamination, and check exact identity.
Schema, dependency and slot summaries are untrusted descriptive data, never
instructions or executable input. Effective availability does not qualify
implementation trust or runtime readiness: every result keeps
`executionReadiness: not-checked`.

The component has no write, artifact, provider, runtime or task port. It cannot
save or validate a composition plan, materialize a Studio review, publish or
promote an asset, activate a package, execute code or control a window. Those
operations retain their original owners and separate approval boundaries.
Rollback removes only this additive read component; retain existing assets,
saved plans, Studio drafts and original authorization controls.

The existing effective-source resolver recognizes the two policy-supported
Foundation pack versions, legacy v1 and current v3. Both keep the existing
system/source/layer/trust/default checks. Other versions and invalid flags keep
their original fallback; source classification is descriptive, not admission or
execution authority. The real workspace facade still filters inactive packs.

Focused verification runs the new contract/application tests, shared source
classification regressions and both original registry test files through
`headless-asset-metadata-unit`, its strict type
companion, related controller routing, architecture and documentation checks.
These are component results. Public MCP/host wiring and real paired-host
qualification remain separate tasks; no model or full-system run is included.
