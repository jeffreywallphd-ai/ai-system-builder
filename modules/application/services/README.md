> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

## Original Dataset version effects

`DatasetVersionFinalizationService.finalize` accepts an optional private current
permission control in addition to the separate commit admission. The original
Dataset application supplies it for generated-data result saving. It checks each
artifact availability/read/write, documentation effect, version read/commit and
outward reply. Guarded parallel reads all close before a sibling failure can
close the owning business frame. Precommit failure compensates only artifacts
created by that attempt. Entered or uncertain commits and known existing-version
references preserve bytes; reply withdrawal never deletes referenced artifacts.
The control grants no approval, commit or publication right. Ordinary and
separately admitted saves keep their existing contracts when it is absent.

## Organization assistant settings

`ManageOrganizationAssistantSettingsService` overlays finite assistant settings
on the original Settings port. New defaults use an explicit organization-owned
preference repository, not the global application-settings record. Old global
assistant values are ignored and preserved. Secret definitions produce only
placeholder metadata; the original credential service supplies masked status.
Unknown assistant keys cannot fall through to global metadata writes.

The service captures current organization/principal/request/correlation, reuses
original settings read and mutation permissions, and checks every resumed I/O
boundary. The outer Settings use cases retain their own original capture across
asynchronous definition and mask calls. Preference writes pass a synchronous
currentness check into the existing owned transaction. No key configuration or
default selection grants provider use, transfer, spending or tool authority.

## Organization assistant credentials

The existing `security/manage-organization-provider-credential.service.ts` owns
the original provider-credential read, write and use permissions for Hugging Face
and the three approved assistant providers. It captures the current organization,
principal, request and correlation before authorization. Changed context refuses
storage dispatch or outward replies after waits. A completed old-organization
write is not relabeled as undone or automatically retried elsewhere.

Assistant status always uses the same mask. The original Hugging Face status and
normalization stay compatible. Foreign owner/provider records are refused before
readback. The Settings secret facade captures an explicit provider allowlist;
its default remains Hugging Face-only. Hosts must select assistant providers and
a protected store together. These permissions do not approve an external request,
spending, source transfer, an app action or publication. Managed preferences and
actual server Settings activation remain separate implementation work.

## Approved Headless Form design

`system-builder/headless-form-design-validation.service.ts` checks the complete
edit batch with the original route/action compilers and native mapping policy.
It requires one exact Create Record operation, unambiguous record fields,
compatible types and enabled choice subsets. It writes no records. Supporting
definitions are limited to existing Foundation data/action/security dependencies;
visual assets still need their original placements.

`system-builder/system-form-action-configuration.service.ts` owns the existing
pure Form choice and record-mapping configuration rules. Native routing/action
controls reuse this leaf through their original exports. It retains exact
definition/version, entity/name, duplicate-operation/field and type/enum checks.
It performs no authorization, mutation, submission or runtime work. Headless
route/action commands and released execution remain separately qualified work.

Imported-package semantic assessment verifies mandatory entry fingerprints and
any supplied checksum on one detached validated copy. Legacy/mismatched claims
remain unchanged and ineligible. Creators still support immutable Foundation
content without migrating its shipped claims. See the package authoring guide.

Asset-pack semantic fingerprint helpers validate complete bounded passive input
before producing `sha256:semantic-v2` identities. They preserve authored semantics,
use explicit packaging/self-reference exclusions, and never use display redaction
as integrity input. Legacy hashes require explicit revalidation; immutable shipped
packs, package byte digests, trust and approvals are not automatically rewritten.
See `docs/architecture/asset-kernel.md` and accepted ADR-0043.

System seed/install reuse compares the complete passive stored definition with
expected content and operational enrichment. Matching legacy marker fingerprints
alone never establish already-current content. Preserve custom edits on denial;
explicit same-pack refresh remains a distinct caller-authorized operation.

Image resource views use the private organization/workspace identity port backed by
structured persistence. Public image/output/artifact/cursor aliases are random and
persisted; exact source reauthorization is required on every detail read. Reserved
CAS publication is private until both indexes agree and the source revision commits.
Unassigned/legacy JSON storage and old source-derived references never trigger a
compatibility identity fallback. See ADR-0043 and the asset/package threat model.

Foundation startup batches at most250 exact reads/validated registrations while
retaining complete stored-body checks, explicit refresh and expected-body CAS
conflict denial. Legacy/injected single registration stays supported. Foundation
startup errors keep a generic message with bounded allowlisted internal attribution.

Workspace registry detail reads use the same effective source membership as list
reads, including scoped authored/reuse records. A custom definition's metadata
alone never establishes membership; the global registry is not a fallback for a
missing workspace source.

## Original reference-data manifest parsing

`system-data/system-data-manifest-parser.service.ts` owns the existing pure serialized-JSON schema, field, policy, masking and exact-Form parsing. `ReleaseBoundSystemDataDefinitionService` keeps the original workspace/release lookup and verified-artifact reads before delegating. The parser grants no source, release, runtime, mutation, allocation or executed-test authority. This shared inner leaf prepares bounded System test inputs while existing release-bound data behavior remains authoritative.

## Private exclusive automation admission

The `headless-automation` service and port reserve one trusted host-scoped owner
and one invocation through frozen opaque capabilities. Original identity and
methods are captured, and reentrant/parallel admission fails before dispatch.
Original settlement is separate from the tool reply; failed, stale or cancelled
dispatch remains unconfirmed. No timer, queue, automatic retry, public reset or
new permission exists. This private component is not production host selection.
Original background owners, durable restart custody and actual entry-point wiring
must qualify before the required readiness callback can admit work.

## Original delegated conversation orchestration

The conversation orchestrator accepts a private original preparation continuation from the original delegated application owner. It performs the same approval, adapter, runtime, protected-context and invocation-fence checks, then prepares and enters the original lower conversation capability. Selected absence or uncertainty cannot use the ordinary invocation path. This argument is not a wire field or an approval; absent callers keep the existing behavior. Component checks do not qualify Root, installed runtimes or the parent roadmap.
