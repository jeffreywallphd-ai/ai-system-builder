# Context Pack: Asset Authoring, Customization, and Overrides

- Pack name: `asset-authoring`

## Purpose

Provide minimum-sufficient routing context for asset authoring, customization,
override records, layered derived customizations, revisions/conflicts, and
ownership-safe definition/source editing workflows.

Private Headless custom-draft preparation uses four closed Studio/derived
create/edit intents and original scoped read owners. It binds exact base/source
metadata and draft revisions without effects. Caller source, actor, trust and
lifecycle fields are refused. Saved resources/defaults stay private and unchanged.
Original review supplies full semantic validation. A private original-command
save component now reparses source in the owned transaction, retains source and
overlays, verifies artifacts and shares existing receipt/quota policy. Immutable
bytes are not physically rolled back with metadata. Configured public Roots
reuse original approval and Save; this component alone grants neither authority
nor parent qualification. Read the Asset use-case README and canonical
authoring architecture before extending this component.

## Use When

Include this pack when prompts materially involve:

- authoring workspace-local assets,
- editable drafts/published authored revisions,
- customized assets and override records,
- linked/customized vs detached/customized behavior,
- customization of imported workspace copies,
- conservative safe editable field policy,
- exact semantic/implementation base selection,
- bounded Asset Studio source overlays and immutable review snapshots,
- authored/customized promotion readiness,
- revision/conflict vocabulary and resolution semantics.

## Canonical docs to inspect

- `docs/architecture/asset-authoring-customization-and-overrides.md` Exact saved customization views reuse readonly storage and keep source interactive-only.
- `docs/adr/ADR-0018-asset-authoring-customization-and-overrides.md`
- `docs/adr/ADR-0035-layered-derived-asset-customization.md`
- `docs/architecture/asset-authoring-and-execution-security.md`
- `docs/adr/ADR-0032-sandboxed-asset-authoring-and-execution.md`
- `docs/architecture/workspace-model.md`
- `docs/architecture/user-library-and-cross-workspace-reuse.md`
- `docs/adr/ADR-0017-user-library-and-cross-workspace-reuse.md`
- `docs/architecture/asset-kernel.md`

## Core constraints

- Package, Studio and authoring IPC require the owned-window main-frame sender
  policy before request or lazy feature access. Admission never establishes
  workspace resource authority or a current publication approval.
- Studio, package and derived application entries require persisted active
  workspace admission through the existing organization policy. Read and write
  scopes remain distinct; missing policy fails closed before protected I/O.

- Workspace isolation remains default; explicit workspace context is mandatory for workspace-owned operations.
- User Library scope is separate from workspace and system foundation scopes.
- `system.foundation@1.0.0` remains immutable/system-owned.
- Linked user-library customization must not silently mutate source user-library assets.
- Detached/imported copies are customized in target workspace only.
- Customizations/overrides are explicit, user-visible, durable, and safe.
- A layered customization pins an exact definition version, implementation
  release, source snapshot, and source artifact digest.
- Exact target eligibility requires readable current implementation revocation
  truth. Revoked or unavailable revocation state makes the target ineligible.

- Structured customization records contain sparse safe semantic patches and
  bounded source-overlay descriptors only. Raw changed paths/text belong only to
  an authorized Asset Studio proposal/artifact boundary.
- Review materialization revalidates workspace, exact bases, revision, digests,
  paths, content, dependencies, and capabilities before creating a complete
  immutable source snapshot.
- Publication creates a distinct workspace-owned definition and implementation
  lineage; it never mutates, activates, deploys, or executes the base.
- From-scratch Studio drafts combine a complete semantic definition with actual
  frontend structure, frontend styling, backend logic, and other backing
  resources stored through the authorized immutable artifact boundary.
- Saved assets are unpublished workspace Studio drafts. Opening one must restore
  the exact semantic values and verified resource content; it must not create a
  second editing surface or a lossy metadata-only copy.
- Publication also atomically binds the exact owning review, absent definition
  and private owner-bound commit receipt. Recheck base/revocation truth in the
  transaction; verify immutable source outside it. Lost acknowledgements permit
  exact existing read-only reconciliation, never adoption or recreation.
- Review and publication use optimistic revisions. Saving changed reviewed
  content invalidates review, and publication does not activate or execute it.
- No hidden propagation, live workspace-to-workspace links, collaboration permissions, pack import/export, marketplace behavior, hidden/default workspaces, startup seeding, or legacy/global auto-migration.
- No host filesystem paths/storage roots/provider payloads/prompt text/workflow JSON/tokens/secrets/stack traces/command lines/environment values/bytes/blobs/base64/signed URLs in Asset Kernel records, general list contracts, diagnostics, provenance, or list/readiness UI. Workspace-authorized customization-target details and bounded source proposals are the narrow logical-path/source-text exceptions.

## Anti-drift rules

- Do not introduce authoring assumptions that depend on unavailable User Library UI/composition behavior.
- Keep safe editable fields allowlisted and conservative.
- Keep protected identity, ownership, provenance, lifecycle, trust, package,
  release/snapshot, digest, revocation, capability-policy, and deployment-policy
  fields read-only.
- Treat prompt/workflow/provider/runtime/storage internals outside the authorized
  Asset Studio source boundary as deferred until explicitly scoped with safe
  schema/tests.
- Keep override behavior non-destructive and explicit.
- Automated workflow and responsive assertions alone do not establish full
  accessibility or controlled security qualification. Run the actual owning
  technical checks; human acceptance is handled offline by the user.

## Relationship to User Library Reuse

When tasks combine reuse relationships (promote/link/copy/import/effective-source) with customization/overrides, include both:

- `docs/context/packs/user-library.pack.md`
- `docs/context/packs/asset-authoring.pack.md`

User Library reuse constraints remain binding prerequisites.

## Non-goals

This pack does not authorize implementation of collaboration permissions, live
cross-workspace linking, pack import/export, marketplace behavior, broad arbitrary
editor behavior, automatic rebase, runtime execution features, or hidden/global
migration behavior.

## Current Truthfulness Notes

Use conservative wording in prompts and reviews:

- treat effective-summary listing as partial/deferred unless the current backend confirms availability;
- treat create-override flows as available only when safe target selection/validation and a real customization-target reader are composed; otherwise present them as unavailable/unsupported;
- treat layered-derived customization contracts, exact target catalog,
  workspace-isolated persistence, review materialization, distinct
  definition/implementation-draft publication, server API transport, desktop
  IPC/preload transport, typed clients, host composition, and the shared ordered
  desktop/thin-client workflow as implemented; the workflow requires exact target
  selection and separates frontend structure, frontend styling, backend logic,
  and other backing resources before review and publication;
- treat the unified from-scratch Studio draft lifecycle, workspace-isolated
  structured persistence, immutable backing-resource artifacts, server API,
  desktop IPC/preload, desktop/thin-client clients, ordered single-surface
  semantic/resource editing, and Saved-to-Studio exact draft reopening as
  implemented;
- treat the Assets tab set as Browse, Import Assets, Studio, Saved, and
  Customizations; do not reintroduce separate Create or Drafts editing tabs;
- treat draft publication as creating new authored assets only;
- do not claim executable outputs, automatic rebase/conflict resolution, source
  mutation, implicit activation/deployment, or `system.foundation` mutation.

- Legacy authoring uses seven required application write guards and an eight-method
  authorized public read facade in both hosts. Sender/membership admission alone
  does not establish a persisted active workspace. Keep raw repository and
  unscoped by-ID methods out of public legacy reads. Legacy multi-record publish
  atomicity remains separate from this authorization support.

- Saved recovers rejected Studio/legacy listing calls independently. Legacy IPC list requests map validated `targetWorkspaceId` to the exact repository `workspaceId`; no fallback or renderer override grants another workspace.

- Studio can preserve a trusted AI origin through draft, review and publication.
  Cross-origin edits become mixed; review alone does not change authorship.
  New creates/edits explicitly record the existing human default or trusted AI
  origin. Unchanged legacy reviewed bytes stay compatible. Public Headless draft
  activation is separate. Origin metadata grants no permission, trust or license.
- Derived customization shares the captured-origin policy. Its marker describes
  the changes; immutable output also accounts for the exact base. Known human
  and AI contributions are mixed, while unknown base authorship stays unknown.
  A new human edit of an AI base keeps mixed full authorship. A new edit of a
  legacy draft records its current origin; reopen/review/publication alone do
  not reattribute old content. Original base/trust/publication controls remain.

## Headless custom draft context

- Follow the canonical authoring architecture for `assets.draft-inputs`,
  `assets.prepare-draft-change` and separately approved `assets.change-draft`.
- Finite references exclude existing saved semantic/default/source values.
  Studio edits replace complete semantics; derived edits replace their patch.
  Existing files/overlays and truthful AI origin remain with original owners.
- The original plan ledger and approved step require current scopes and exact
  source/revision. Draft Save grants no review, publication, trust or execution.
  Actual application journeys and parent qualification remain separate.

## Review and publication preparation context

- `HeadlessAssetDraftTransitionRequest` is a closed private intent for original Studio/derived review or publication, with saved ID and exact revision.
- The original metadata compiler binds private draft/review/definition and pinned base observations to current permissions and an operation-specific source tag. It returns finite references, no saved content, effect or approval.
- Metadata preparation is not semantic validation or verified byte evidence. Original review/publication, consent, owned effects, library promotion and source/code trust retain their controls.
- Consult the canonical authoring architecture and Headless threat model before composition.

Private Headless review/publication reuses original Studio/derived commands and publication in one supplied owned transaction.
Separate exact intent/source, current policy and original review snapshot are required. Metadata/receipt/shared quota commit together.
Preserve uncertain immutable bytes. Finite snapshot/definition references grant no implementation release, trust, library promotion or execution.
Public consent and host evidence remain separate. See the canonical authoring architecture and Headless threat model.

Public `assets.prepare-draft-transition` returns effect-free exact review/publication proposals through original plan tools and popup/chat consent.
Additive v18 uses an independent gate requiring original artifacts and explicit placement. Publication requires actual review and fresh exact approval.
Old wrappers and default flags refuse transitions. Metadata/receipt/quota remain atomic. Finite results grant no executable or User Library authority.
Use `assets.inspect-trust` for bounded original lineage and package metadata, never admission or execution. Actual host evidence remains separate; see the canonical authoring architecture and Headless threat model.

Saved Studio point reads use `ReadSavedStudioDraftUseCase`, the original organization repository and verified artifact adapter, without mutable Assets or Foundation initialization. Shared original resource rules also serve review.
Recheck original AssetRead and the complete saved record across I/O. Saved contents remain interactive app data, not Headless metadata or a window acknowledgement. See the canonical authoring architecture and Headless threat model.
