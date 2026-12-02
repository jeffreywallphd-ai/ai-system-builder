import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import type {TestContext} from "node:test";
import {systemDesignPlanFixture} from "../../../../adapters/persistence/system-builder/tests/headless-system-design-plan.fixture";
import type {StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createStructuredOrganizationRepositories} from "../../../../adapters/persistence/organization";
import {createLocalWorkspaceRepository, createLocalWorkspaceSystemPackActivationRepository} from "../../../../adapters/persistence/workspace";
import {createLocalAssetDefinitionRepositoryAdapter} from "../../../../adapters/persistence/asset";
import {createTenantPlacementConfig} from "../../../../contracts/config";
import {HEADLESS_CONTRACT_VERSION as version, parseHeadlessBuildPlanProposal, readHeadlessPlanReviewAgentRequest,
  readHeadlessPlanStepResult, type HeadlessSemanticEdit, type HeadlessPlanReviewDecisionChoice,
  isDesktopHeadlessClientId, type HeadlessPlanStepRequest, type DesktopPlanApprovalView} from "../../../../contracts/headless";
import {SYSTEM_FOUNDATION_PACK_V3_MANIFEST} from "../../../../application/services/asset-packs/system-packs";
import {createSystemFoundationWorkspaceActivation} from "../../../../application/use-cases/workspace/workspace-system-pack-activation-policy";
import {WorkspaceAssetAccessService} from "../../../../application/services/asset/workspace-asset-access.service";
import {composeDesktopWorkspaceAuthorization} from "../../../desktop/composition/composeDesktopWorkspaceAuthorization";
import {composeDesktopHeadlessPlanReview} from "../../../desktop/composition/composeDesktopHeadlessPlanReview";
import {composeDesktopHeadlessPlanApprovals} from "../../../desktop/composition/composeDesktopHeadlessPlanApprovals";
import {composeManagedHeadlessPlanReview} from "../../../server/composition/composeManagedHeadlessPlanReview";
import {composeManagedHeadlessPlanApprovals} from "../../../server/composition/composeManagedHeadlessPlanApprovals";
import {composeHeadlessSystemDesignPreparation, type GetHeadlessSystemDesignPreparation} from "../headlessSystemDesignChanges";

export const systemDesignCapabilities = {allowLocalFileSave: false, allowSystemDesignChanges: true} as const;
export async function publicSystemDesignFixture(t: TestContext, kind: "Desktop" | "Managed", storage: "Core" | "SQLite" = "Core", enabled = true, children = false) {
  const f = await systemDesignPlanFixture(t, storage, children), at = "2026-12-02T16:00:00.000Z";
  // Real Core/SQLite owners and original business policy. The controlled stable
  // publication port does not qualify actual Managed PostgreSQL/host locking.
  const platform: StructuredDocumentStore = kind === "Managed" ? {...f.platform,
    async publishWithStableReads(check, publish) {
      return f.platform.runInOwnedTransaction!(async owner => await check(owner) && publish(), () => {});
    }} : f.platform;
  const identity = {organizationId: f.scope.organizationId, principalId: f.scope.principalId,
    principalDisplayName: "Synthetic design owner", createdAt: at, updatedAt: at};
  const repositories = createStructuredOrganizationRepositories(platform);
  await repositories.organizations.saveOrganization({organizationId: identity.organizationId, displayName: "Synthetic", status: "active", createdAt: at, updatedAt: at});
  await repositories.memberships.saveMembership({organizationId: identity.organizationId, principalId: identity.principalId,
    role: "owner", status: "active", createdAt: at, updatedAt: at});
  const documents = platform.forOrganization(identity.organizationId), rootDirectory = "synthetic-public-design-save";
  const workspaces = createLocalWorkspaceRepository({documents, rootDirectory}), workspaceId = f.scope.workspaceId;
  await workspaces.saveWorkspace({workspaceId, organizationId: identity.organizationId, displayName: "Design workspace", status: "active", createdAt: at, updatedAt: at});
  await createLocalWorkspaceSystemPackActivationRepository({documents, rootDirectory}).saveWorkspaceSystemPackActivation(
    createSystemFoundationWorkspaceActivation(workspaceId, at, undefined, "3.0.0"));
  const definitionScope: "platform" | "organization" = kind === "Managed" ? "platform" : "organization";
  const definitions = createLocalAssetDefinitionRepositoryAdapter({documents: definitionScope === "platform" ? platform : documents, rootDir: rootDirectory});
  for (const row of SYSTEM_FOUNDATION_PACK_V3_MANIFEST.assets) await definitions.saveDefinition(row.definition);
  const state = {live: true, grant: true, read: true, operation: true, context: identity};
  const current = () => state.live && state.grant;
  const contexts = {getCurrentOrganizationContext: () => state.context};
  const authorization = composeDesktopWorkspaceAuthorization({documents: platform, localIdentity: identity});
  const access = new WorkspaceAssetAccessService({workspaceRepository: workspaces, workspaceAuthorization: authorization});
  const inputs = composeHeadlessSystemDesignPreparation({documents, rootDirectory,
    definitionDocuments: definitionScope === "platform" ? platform : documents, workspaceAccess: access,
    async authorizeResource(requested, resource) {
      assert.equal(requested, workspaceId);
      const workspace = await workspaces.readWorkspace(workspaceId); assert.ok(workspace);
      await authorization.authorizeWorkspaceOperation({workspace, operation: "headless.systems.prepare-design-change",
        requiredScopes: ["workspace:read", "asset:read", "asset:write", ...(resource.kind === "model-record" ? ["model:read"] as const : [])]});
    }});
  const base = {hostIncarnationId: f.host, platform, rootDirectory, workspaces, authorization,
    allowSystemDesignChanges: enabled, systemDesignDefinitionScope: definitionScope};
  // No general System-builder composition or feature initializer is supplied.
  const desktop = composeDesktopHeadlessPlanReview({...base, identity, isOpen: () => state.live});
  const placement = createTenantPlacementConfig({mode: "dedicated", organizationId: identity.organizationId});
  const managed = composeManagedHeadlessPlanReview({...base, contexts, placement});
  let registeredClientId = f.scope.registeredClientId, clientBound = false;
  const grant = {organizationId: identity.organizationId, principalId: identity.principalId, registeredClientId,
    workspaceIds: [workspaceId] as const, operations: ["host.describe"] as const, planReview: true as const,
    isCurrent: current, isReadCurrent: () => state.live && state.read, isOperationCurrent: () => state.live && state.operation};
  const registration = {...identity, registeredClientId, purpose: "plan-review" as const, isCurrent: current};
  const popup = composeDesktopHeadlessPlanApprovals({...base, identity, isOpen: () => state.live,
    capturePlanReviewClients: async () => [{registeredClientId, isCurrent: current}]});
  const browser = composeManagedHeadlessPlanApprovals({...base, planClientId: registeredClientId, contexts, placement});
  const document = {hostIncarnationId: f.host, workspaceId, windowId: randomUUID(), uiIncarnationId: randomUUID()};
  const getInputs: GetHeadlessSystemDesignPreparation = async authorizeResource => composeHeadlessSystemDesignPreparation({documents, rootDirectory,
    definitionDocuments: definitionScope === "platform" ? platform : documents, workspaceAccess: access, authorizeResource});
  function bindTestClient(client: string) {
    assert.ok(!clientBound && isDesktopHeadlessClientId(client)); clientBound = true;
    registeredClientId = client; grant.registeredClientId = client; registration.registeredClientId = client;
  }
  async function propose(edits: readonly HeadlessSemanticEdit[] = f.desired.input.edits) {
    const record = await f.repository.readRecord(workspaceId, f.record.systemId); assert.ok(record?.currentRevisionId);
    const prepared = await inputs.execute({...f.desired, input: {...f.desired.input, baseRecordRevision: record.revision,
      baseRevisionId: record.currentRevisionId, edits, idempotencyKey: randomUUID()}}, {hostIncarnationId: f.host, clientId: registeredClientId,
      context: {organizationId: identity.organizationId, principalId: identity.principalId, workspaceId}, isCurrent: current, stillAllowed: async () => current()});
    assert.ok(prepared.ok, JSON.stringify(prepared));
    const {hostIncarnationId: _host, workspaceId: _workspace, ...input} = prepared.value.proposal.request.input;
    const proposal = {hostIncarnationId: f.host, workspaceId, steps: [{operation: "systems.apply-edits" as const, ...input,
      requiredScopes: prepared.value.requiredScopes, summary: prepared.value.summary}]};
    const parsed = parseHeadlessBuildPlanProposal(proposal, f.host, systemDesignCapabilities); assert.ok(parsed.ok);
    const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
    const decoded = readHeadlessPlanReviewAgentRequest({version, operation: "plan.submit", input: {...proposal, fingerprint}}, f.host, systemDesignCapabilities); assert.ok(decoded.ok);
    const submit = () => kind === "Desktop" ? desktop.execute(decoded.request, grant, async () => grant) : managed(decoded.request, registration, current);
    const submitted = await submit(), selection = {workspaceId, registeredClientId, fingerprint};
    const status = () => {
      const request = {operation: "plan.status", target: {hostIncarnationId: f.host, workspaceId, fingerprint}} as const;
      return kind === "Desktop" ? desktop.execute(request, grant, async () => grant) : managed(request, registration, current);
    };
    async function open(channel: "app-popup" | "authenticated-chat") {
      if (kind === "Desktop") {
        const result = await popup.open(selection, {channel, isCurrent: current});
        return result.ok ? {preview: result.snapshot.preview, state: result.snapshot.state} : undefined;
      }
      const result = await browser({operation: "open", document, selection}, identity, current, current, channel);
      return result.ok && result.value && typeof result.value === "object" && "viewId" in result.value ? result.value as DesktopPlanApprovalView : undefined;
    }
    async function decide(decision: HeadlessPlanReviewDecisionChoice, channel: "app-popup" | "authenticated-chat") {
      const observed = await status(); assert.ok(observed.ok, JSON.stringify(observed));
      if (kind === "Desktop") {
        assert.ok(await open(channel));
        return popup.decide(selection, {fingerprint, expectedRevision: observed.value.revision, decision}, {channel, isCurrent: current});
      }
      const view = await open(channel); assert.ok(view && "viewId" in view);
      return browser({operation: "decide", document, decision: {selection, viewId: view.viewId, expectedRevision: observed.value.revision, decision}}, identity, current, current, channel);
    }
    async function runAt(approvalRevision: number) {
      const request: HeadlessPlanStepRequest = {version, operation: "plan.run-step", input: {hostIncarnationId: f.host, workspaceId, fingerprint, approvalRevision, step: 1}};
      const reply = kind === "Desktop" ? await desktop.runStep?.(request, grant, async () => grant) : await managed.runStep?.(request, registration, current);
      return reply ? {result: readHeadlessPlanStepResult(reply.result, request.input, systemDesignCapabilities), publishIfCurrent: reply.publishIfCurrent} : undefined;
    }
    async function run() {const observed = await status(); assert.ok(observed.ok, JSON.stringify(observed)); return runAt(observed.value.revision);}
    return {submitted, submit, prepared: prepared.value, proposal, parsed, selection, status, open, decide, run, runAt};
  }
  return {...f, platform, identity, documents, state, current, repositories, workspaces, authorization, inputs, base, contexts, placement,
    desktop, managed, popup, browser, grant, registration, get registeredClientId() {return registeredClientId;}, bindTestClient, getInputs, document, propose};
}
