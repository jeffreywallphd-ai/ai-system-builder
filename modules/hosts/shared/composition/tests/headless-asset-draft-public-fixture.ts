import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import type {TestContext} from "node:test";
import {mkdtemp, realpath, lstat, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {createInMemoryStructuredDocumentStore, type StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {openLocalSqliteDatabase, resolveLocalSqliteDatabasePolicy} from "../../../../adapters/persistence/sqlite";
import {initializeLocalIdentityProfile} from "../../../../adapters/security/local-identity";
import {createStructuredOrganizationRepositories} from "../../../../adapters/persistence/organization";
import {createLocalWorkspaceRepository} from "../../../../adapters/persistence/workspace";
import {createTenantPlacementConfig} from "../../../../contracts/config";
import {HEADLESS_CONTRACT_VERSION as version, isHeadlessHostIncarnationId, parseHeadlessBuildPlanProposal,
  readHeadlessPlanReviewAgentRequest, readHeadlessPlanStepResult, type HeadlessAssetDraftChange, type HeadlessAssetDraftTransition, type HeadlessPlanStepRequest,
  type HeadlessPlanReviewDecisionChoice} from "../../../../contracts/headless";
import {WorkspaceAssetAccessService} from "../../../../application/services/asset/workspace-asset-access.service";
import {composeDesktopWorkspaceAuthorization} from "../../../desktop/composition/composeDesktopWorkspaceAuthorization";
import {composeDesktopHeadlessPlanReview} from "../../../desktop/composition/composeDesktopHeadlessPlanReview";
import {composeDesktopHeadlessPlanApprovals} from "../../../desktop/composition/composeDesktopHeadlessPlanApprovals";
import {composeManagedHeadlessPlanReview} from "../../../server/composition/composeManagedHeadlessPlanReview";
import {composeManagedHeadlessPlanApprovals} from "../../../server/composition/composeManagedHeadlessPlanApprovals";
import {composeHeadlessAssetTrust} from "../headlessAssetTrust";
import {createStructuredAssetImplementationRepository} from "../../../../adapters/persistence/asset-implementation";
import {createStructuredAssetStudioWorkflowRepository} from "../../../../adapters/persistence/asset-studio";
import {createStructuredAssetPackageRepository} from "../../../../adapters/persistence/asset-package";
import {ASSET_PACKAGE_MEDIA_TYPE} from "../../../../contracts/asset-package";
import {composeHeadlessAssetDraftInputs} from "../headlessAssetDraftInputs";
import {draftFixture, workspaceId as draftWorkspaceId} from "../../../../application/use-cases/asset/tests/headless-asset-draft-fixture";
import {createStructuredAssetStudioAssetDraftRepository} from "../../../../adapters/persistence/asset-studio";
import {createStructuredAssetDerivedCustomizationRepository} from "../../../../adapters/persistence/asset-authoring";

const rawHost = "a19268c1-5938-4fb0-a61f-9c38c9824d64"; assert.ok(isHeadlessHostIncarnationId(rawHost));
export const hostIncarnationId = rawHost, workspaceId = draftWorkspaceId, at = "2026-11-30T00:00:00.000Z";
export const capabilities = {allowLocalFileSave: false, allowAssetDraftChanges: true, allowAssetDraftTransitions: true} as const;
export async function assetDraftPublicFixture(t: TestContext, kind: "Desktop" | "Managed", enabled = true, transitionsEnabled = false) {
  // Exercise original Root/business owners against SQLite, with a controlled
  // stable-publication port for unit tests. Actual Managed PostgreSQL locking
  // and host qualification remain the separate application journey.
  let database: Awaited<ReturnType<typeof openLocalSqliteDatabase>> | undefined;
  let rootDirectory = "synthetic-asset-draft-public-root";
  if (kind === "Managed") {
    const parent = await realpath(tmpdir()), directory = await realpath(await mkdtemp(path.join(parent, "asset-draft-public-")));
    const original = await lstat(directory, {bigint: true});
    rootDirectory = directory;
    database = await openLocalSqliteDatabase({policy: resolveLocalSqliteDatabasePolicy({dataRootDirectory: directory})});
    const owned = database;
    t.after(async () => {
      await owned.close();
      const observed = await lstat(directory, {bigint: true});
      assert.equal(await realpath(directory), directory); assert.equal(path.dirname(directory), parent);
      assert.ok(observed.isDirectory() && !observed.isSymbolicLink()); assert.equal(observed.dev, original.dev); assert.equal(observed.ino, original.ino);
      await rm(directory, {recursive: true});
    });
  }
  const originalStore = database?.documents ?? createInMemoryStructuredDocumentStore();
  const platform: StructuredDocumentStore = kind === "Managed" ? {...originalStore,
    async publishWithStableReads(check, publish) {
      return originalStore.runInOwnedTransaction!(async owner => await check(owner) && publish(), () => {});
    }} : originalStore;
  const identity = await initializeLocalIdentityProfile({documents: platform, organizationDisplayName: "Synthetic", principalDisplayName: "Synthetic",
    now: () => at, createId: randomUUID});
  const documents = platform.forOrganization(identity.organizationId), workspaces = createLocalWorkspaceRepository({documents, rootDirectory});
  await workspaces.saveWorkspace({workspaceId, organizationId: identity.organizationId, displayName: "Report workspace", status: "active", createdAt: at, updatedAt: at});
  const seed = await draftFixture(), definitionScope = kind === "Managed" ? "platform" as const : "organization" as const;
  const namespaces = await seed.documents.listNamespaces(); assert.ok(namespaces.length <= 16);
  for (const namespace of namespaces) for (const row of await seed.documents.listDocuments(namespace)) {
    const target = row.namespace === "asset-kernel" && row.key === "definitions.json" && definitionScope === "platform" ? platform : documents;
    await target.writeDocument(row.namespace, row.key, row.value);
  }
  const studio = createStructuredAssetStudioAssetDraftRepository(documents), customizations = createStructuredAssetDerivedCustomizationRepository(documents);
  const registeredClientId = randomUUID(), state = {live: true, grant: true, read: true, operation: true, context: identity};
  const current = () => state.live && state.grant;
  const contexts = {getCurrentOrganizationContext: () => state.context};
  const authorization = composeDesktopWorkspaceAuthorization({documents: platform, localIdentity: identity});
  const access = new WorkspaceAssetAccessService({workspaceRepository: workspaces, workspaceAuthorization: authorization});
  const inputs = composeHeadlessAssetDraftInputs({documents: platform, organizationId: identity.organizationId, definitionScope, rootDirectory, workspaceAccess: access, artifacts: seed.artifacts});
  const getTrust = () => composeHeadlessAssetTrust({documents: platform, organizationId: identity.organizationId, workspaceAccess: access});
  async function seedTrustInputs() {
    const implementations = createStructuredAssetImplementationRepository(documents), proposals = createStructuredAssetStudioWorkflowRepository(documents),
      packages = createStructuredAssetPackageRepository(documents);
    const definitionRef = {kind: "asset-definition-version" as const, id: "asset.base" as never, version: "1.0.0"};
    await implementations.createDraft({draftId: "implementation.proposal" as never, workspaceId, definitionRef, displayName: "Synthetic proposal",
      status: "draft", revision: 1, createdAt: at, updatedAt: at, createdBy: "synthetic-author"});
    const source = await seed.artifacts.putImmutable({workspaceId, kind: "source", mediaType: "application/json", content: JSON.stringify({summary: "Synthetic proposal",
      plan: ["Create a declarative fixture"], files: [{path: "other/notes.md", content: "Private synthetic source"}], dependencies: [], requestedCapabilities: []})});
    await proposals.create({workflowId: "proposal.synthetic", workspaceId, implementationDraftId: "implementation.proposal" as never, definitionRef,
      mode: "manual", status: "proposed", intentDigest: source.digest, proposalArtifact: source, proposalDigest: source.digest, planStepCount: 1,
      fileCount: 1, dependencyCount: 0, requestedCapabilities: [], diagnostics: [], revision: 1, createdBy: "synthetic-author", createdAt: at, updatedAt: at});
    const stored = await seed.artifacts.putImmutable({workspaceId, kind: "package", mediaType: ASSET_PACKAGE_MEDIA_TYPE, content: "synthetic retained package"});
    const artifact = {artifactId: String(stored.artifactId), digest: stored.digest, mediaType: ASSET_PACKAGE_MEDIA_TYPE, sizeBytes: stored.sizeBytes};
    await packages.saveInspection({inspectionId: "inspection.synthetic", workspaceId, artifact, createdBy: "synthetic-author", createdAt: at,
      summary: {inspectionId: "inspection.synthetic", workspaceId, packageDigest: artifact.digest, definitionCount: 0, implementationCount: 0, entryCount: 0,
        expandedSizeBytes: artifact.sizeBytes, requestedCapabilities: [], supportedDeploymentProfiles: ["local-desktop"], signatureStatus: "missing",
        provenanceStatus: "missing", sbomStatus: "missing", conflicts: [], issues: [], eligibleForAdmission: false, inspectedAt: at}});
    await packages.savePackage({recordId: "package.synthetic", workspaceId, packageId: "package.synthetic", version: "1.0.0", displayName: "Private synthetic label",
      packageDigest: artifact.digest, artifact, status: "quarantined", definitionCount: 0, implementationCount: 0, requestedCapabilities: [], revision: 1, createdAt: at, updatedAt: at});
    return [{kind: "derived-draft", customizationId: "customization.existing", expectedRevision: 1},
      {kind: "studio-proposal", workflowId: "proposal.synthetic", expectedRevision: 1},
      {kind: "implementation", releaseId: "implementation-release.base.1", definitionRef},
      {kind: "package-inspection", inspectionId: "inspection.synthetic", packageDigest: artifact.digest},
      {kind: "package", recordId: "package.synthetic", packageDigest: artifact.digest, expectedRevision: 1},
      {kind: "studio-proposals", limit: 1}, {kind: "packages", limit: 1}] as const;
  }
  const base = {hostIncarnationId, platform, rootDirectory, workspaces, authorization, allowAssetDraftChanges: enabled, allowAssetDraftTransitions: transitionsEnabled, assetDraftArtifacts: seed.artifacts, assetDraftDefinitionScope: definitionScope};
  const desktop = composeDesktopHeadlessPlanReview({...base, identity, isOpen: () => state.live});
  const placement = createTenantPlacementConfig({mode: "dedicated", organizationId: identity.organizationId});
  const managed = composeManagedHeadlessPlanReview({...base, contexts, placement});
  const grant = {organizationId: identity.organizationId, principalId: identity.principalId, registeredClientId,
    workspaceIds: [workspaceId] as const, operations: ["host.describe"] as const, planReview: true as const, isCurrent: current, isReadCurrent: () => state.live && state.read,
    isOperationCurrent: () => state.live && state.operation};
  const registration = {...identity, registeredClientId, purpose: "plan-review" as const, isCurrent: current};
  const popup = composeDesktopHeadlessPlanApprovals({...base, identity, isOpen: () => state.live,
    capturePlanReviewClients: async () => [{registeredClientId, isCurrent: current}]});
  const browser = composeManagedHeadlessPlanApprovals({...base, planClientId: registeredClientId, contexts, placement});
  const document = {hostIncarnationId, workspaceId, windowId: randomUUID(), uiIncarnationId: randomUUID()};

  async function propose(changes: readonly (HeadlessAssetDraftChange | HeadlessAssetDraftTransition)[]) {
    const steps = [];
    for (const change of changes) {
      const transition = change.kind === "review-studio" || change.kind === "publish-studio" || change.kind === "review-derived" || change.kind === "publish-derived";
      const prepared = await inputs.execute({version, operation: transition ? "assets.prepare-draft-transition" : "assets.prepare-draft-change", input: {hostIncarnationId, workspaceId,
        idempotencyKey: randomUUID(), change}}, {hostIncarnationId, context: {organizationId: identity.organizationId, principalId: identity.principalId, workspaceId}, clientId: registeredClientId,
        isCurrent: current, stillAllowed: async () => current()});
      assert.ok(prepared.ok && (prepared.operation === "assets.prepare-draft-change" || prepared.operation === "assets.prepare-draft-transition"), JSON.stringify(prepared)); steps.push(prepared.value.proposal);
    }
    const proposal = {hostIncarnationId, workspaceId, steps};
    const parsed = parseHeadlessBuildPlanProposal(proposal, hostIncarnationId, capabilities); assert.ok(parsed.ok);
    const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
    const decoded = readHeadlessPlanReviewAgentRequest({version, operation: "plan.submit", input: {...proposal, fingerprint}}, hostIncarnationId, capabilities); assert.ok(decoded.ok);
    const submitted = kind === "Desktop" ? await desktop.execute(decoded.request, grant, async () => grant)
      : await managed(decoded.request, registration, current);
    const selection = {workspaceId, registeredClientId, fingerprint};
    const status = async () => {
      const request = {operation: "plan.status", target: {hostIncarnationId, workspaceId, fingerprint}} as const;
      return kind === "Desktop" ? desktop.execute(request, grant, async () => grant) : managed(request, registration, current);
    };
    async function decide(decision: HeadlessPlanReviewDecisionChoice, channel: "app-popup" | "authenticated-chat") {
      const observed = await status(); assert.ok(observed.ok, JSON.stringify(observed));
      if (kind === "Desktop") {
        const view = await popup.open(selection, {channel, isCurrent: current}); assert.ok(view.ok, JSON.stringify(view));
        return popup.decide(selection, {fingerprint, expectedRevision: observed.value.revision, decision}, {channel, isCurrent: current});
      }
      const view = await browser({operation: "open", document, selection}, identity, current, current, channel);
      assert.ok(view.ok && typeof view.value === "object" && view.value && "viewId" in view.value, JSON.stringify(view));
      return browser({operation: "decide", document, decision: {selection, viewId: String(view.value.viewId), expectedRevision: observed.value.revision, decision}}, identity, current, current, channel);
    }
    async function run(step = 1, knownRevision?: number) {
      let revision = knownRevision;
      if (revision === undefined) {const observed = await status(); assert.ok(observed.ok, JSON.stringify(observed)); revision = observed.value.revision;}
      const request: HeadlessPlanStepRequest = {version, operation: "plan.run-step", input: {hostIncarnationId, workspaceId,
        fingerprint, approvalRevision: revision, step}};
      const reply = kind === "Desktop" ? await desktop.runStep?.(request, grant, async () => grant) : await managed.runStep?.(request, registration, current);
      return reply ? {result: readHeadlessPlanStepResult(reply.result, request.input, capabilities), publishIfCurrent: reply.publishIfCurrent} : undefined;
    }
    return {submitted, decide, run, status, selection};
  }
  return {platform, documents, identity, state, inputs, getTrust, seedTrustInputs, seed, studio, customizations, workspaces, authorization,
    registeredClientId, propose, desktop, managed, popup, browser, grant, registration, current, rootDirectory,
    repositories: createStructuredOrganizationRepositories(platform)};
}
