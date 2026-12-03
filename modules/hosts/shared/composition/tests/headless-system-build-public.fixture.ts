import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import type {TestContext} from "node:test";
import {guidedBuildFixture} from "./headless-system-build-execution.fixture";
import {composeHeadlessSystemBuildPreparation, type GetHeadlessSystemBuildPreparation} from "../headlessSystemBuildPreparation";
import {composeHeadlessSystemLifecycleInputs, type GetHeadlessSystemLifecycleInputs} from "../headlessSystemLifecycleInputs";
import {WorkspaceAssetAccessService} from "../../../../application/services/asset/workspace-asset-access.service";
import {composeInternalAssetRegistry} from "../composeInternalAssetRegistry";
import {composeSystemBuilder} from "../composeSystemBuilder";
import {composeDesktopHeadlessPlanReview} from "../../../desktop/composition/composeDesktopHeadlessPlanReview";
import {composeManagedHeadlessPlanReview} from "../../../server/composition/composeManagedHeadlessPlanReview";
import {composeDesktopHeadlessPlanApprovals} from "../../../desktop/composition/composeDesktopHeadlessPlanApprovals";
import {composeManagedHeadlessPlanApprovals} from "../../../server/composition/composeManagedHeadlessPlanApprovals";
import {HEADLESS_CONTRACT_VERSION as version, headlessSystemDesignResourceScope, parseHeadlessBuildPlanProposal, readHeadlessPlanReviewAgentRequest,
  readHeadlessPlanStepResult, type HeadlessPlanStepRequest, type HeadlessPlanReviewDecisionChoice, type DesktopPlanApprovalView}
  from "../../../../contracts/headless";

export const publicSystemBuildCapabilities = {allowLocalFileSave: false, allowSystemDesignChanges: true, allowSystemBuilds: true} as const;
/** Actual original approval, business policy and Guided build. Core/SQLite and
 * controlled object backing are not installed hosts or PostgreSQL evidence. */
export async function publicSystemBuildFixture(t: TestContext, kind: "Desktop" | "Managed", storage: "Core" | "SQLite", enabled = true, priorClone = false, designOnly = false) {
  const f = await guidedBuildFixture(t, kind, storage), state = {live: true, read: true, operation: true, factories: 0, failGrant: false};
  let registeredClientId = f.registeredClientId;
  const current = () => state.live && f.current() && f.state.current;
  // The original build fixture deliberately forbids creating saved Systems.
  // Give sibling authoring its own original composer, as the real Root does.
  const registry = composeInternalAssetRegistry({documents: f.documents, definitionDocuments: kind === "Managed" ? f.platform : f.documents,
    rootDirectory: f.base.rootDirectory});
  const systems = composeSystemBuilder({documents: f.documents, assetRegistryRead: registry.workspaceReadFacade,
    definitions: {async readExactDefinition(reference) {return (await registry.workspaceReadFacade.readDefinitionDetail(reference,
      {workspaceId: f.scope.workspaceId, includeConfigurationSchema: true, includePorts: true, includeRequirements: true, includeMetadata: true}))?.definition;}},
    generateSystemId: () => `system.public-copy.${randomUUID()}`, now: () => new Date().toISOString()});
  const configuration = {...f.base, systems, allowSystemBuilds: enabled, systemBuildProfile: f.profile,
    systemBuildDefinitionScope: kind === "Desktop" ? "organization" as const : "platform" as const,
    async getSystemBuild() {state.factories++; return current() ? f.build : undefined;}};
  const desktop = composeDesktopHeadlessPlanReview({...configuration, identity: f.identity, isOpen: current});
  const managed = composeManagedHeadlessPlanReview({...configuration, contexts: f.contexts, placement: f.placement});
  const grant = {...f.grant, isCurrent: current, isReadCurrent: () => current() && state.read,
    isOperationCurrent: () => current() && state.operation};
  const registration = {...f.registration, isCurrent: current};
  const getGrant = async () => {if (state.failGrant) throw Error("PRIVATE original grant lookup failure"); return grant;};
  const popup = composeDesktopHeadlessPlanApprovals({...configuration, identity: f.identity, isOpen: current,
    capturePlanReviewClients: async () => [{registeredClientId, isCurrent: current}]});
  const browser = composeManagedHeadlessPlanApprovals({...configuration, planClientId: f.registeredClientId,
    contexts: f.contexts, placement: f.placement});
  const {hostIncarnationId: _host, workspaceId, ...input} = f.effect.request.input;
  const build = {operation: "systems.request-build" as const, ...input};
  const clone = {operation: "systems.clone" as const, systemId: f.record.systemId, baseRecordRevision: f.record.revision,
    baseRevisionId: f.saved.revisionId, name: "Equipment request copy", idempotencyKey: randomUUID()};
  const design = designOnly ? await (async () => {
    const owner = await f.getInputs(async (workspaceId, resource) => {
      assert.equal(workspaceId, f.scope.workspaceId); const workspace = await f.workspaces.readWorkspace(workspaceId); assert.ok(workspace);
      await f.authorization.authorizeWorkspaceOperation({workspace, operation: "headless.systems.prepare-design-change",
        requiredScopes: ["workspace:read", "asset:read", "asset:write", headlessSystemDesignResourceScope(resource)]});
    });
    const result = await owner!.execute({...f.desired, input: {...f.desired.input, baseRecordRevision: f.record.revision,
      baseRevisionId: f.saved.revisionId, idempotencyKey: randomUUID(),
      edits: [{kind: "configure", instanceId: "request.reason", values: {label: "Approved updated reason"}}]}},
    {hostIncarnationId: f.host, clientId: registeredClientId, context: {organizationId: f.scope.organizationId,
      principalId: f.scope.principalId, workspaceId}, isCurrent: current, stillAllowed: async () => current()});
    assert.ok(result.ok, JSON.stringify(result));
    const {hostIncarnationId: _host, workspaceId: _workspace, ...input} = result.value.proposal.request.input;
    return {operation: "systems.apply-edits" as const, ...input, requiredScopes: result.value.requiredScopes, summary: result.value.summary};
  })() : undefined;
  const proposal = {hostIncarnationId: f.host, workspaceId, steps: design ? [design] : priorClone ? [clone, build] : [build]};
  const parsed = parseHeadlessBuildPlanProposal(proposal, f.host, publicSystemBuildCapabilities); assert.ok(parsed.ok);
  const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
  const decoded = readHeadlessPlanReviewAgentRequest({version, operation: "plan.submit", input: {...proposal, fingerprint}},
    f.host, publicSystemBuildCapabilities); assert.ok(decoded.ok);
  const selection = {workspaceId, registeredClientId: f.registeredClientId, fingerprint};
  function bindTestClient(client: string) {
    assert.equal(kind, "Desktop"); f.bindTestClient(client); registeredClientId = client;
    grant.registeredClientId = client; registration.registeredClientId = client; selection.registeredClientId = client;
  }
  const workspaceAccess = new WorkspaceAssetAccessService({workspaceRepository: f.workspaces, workspaceAuthorization: f.authorization});
  const getInputs: GetHeadlessSystemBuildPreparation = async (observe, authorizeBuild) => composeHeadlessSystemBuildPreparation({documents: f.documents,
    definitionDocuments: kind === "Managed" ? f.platform : f.documents, rootDirectory: f.base.rootDirectory, profile: f.profile,
    workspaceAccess, resourceAccess: {authorize: observe}, buildAccess: {authorize: authorizeBuild}});
  const getLifecycleInputs: GetHeadlessSystemLifecycleInputs = async authorizeResource => composeHeadlessSystemLifecycleInputs({documents: f.documents,
    definitionDocuments: kind === "Managed" ? f.platform : f.documents, rootDirectory: f.base.rootDirectory, profile: f.profile, workspaceAccess, authorizeResource});
  const submit = () => kind === "Desktop" ? desktop.execute(decoded.request, grant, getGrant) : managed(decoded.request, registration, current);
  const status = () => {
    const request = {operation: "plan.status", target: {hostIncarnationId: f.host, workspaceId, fingerprint}} as const;
    return kind === "Desktop" ? desktop.execute(request, grant, getGrant) : managed(request, registration, current);
  };
  async function open(channel: "app-popup" | "authenticated-chat") {
    if (kind === "Desktop") {
      const value = await popup.open(selection, {channel, isCurrent: current});
      return value.ok ? {preview: value.snapshot.preview, state: value.snapshot.state} : undefined;
    }
    const value = await browser({operation: "open", document: f.document, selection}, f.identity, current, current, channel);
    return value.ok && value.value && typeof value.value === "object" && "viewId" in value.value ? value.value as DesktopPlanApprovalView : undefined;
  }
  async function decide(decision: HeadlessPlanReviewDecisionChoice, channel: "app-popup" | "authenticated-chat") {
    const observed = await status(); assert.ok(observed.ok, JSON.stringify(observed));
    const view = await open(channel); assert.ok(view, "Exact build approval must be visible.");
    if (kind === "Desktop") return popup.decide(selection, {fingerprint, expectedRevision: observed.value.revision, decision}, {channel, isCurrent: current});
    assert.ok("viewId" in view);
    return browser({operation: "decide", document: f.document, decision: {selection, viewId: view.viewId,
      expectedRevision: observed.value.revision, decision}}, f.identity, current, current, channel);
  }
  async function runAt(approvalRevision: number, step = 1) {
    const request: HeadlessPlanStepRequest = {version, operation: "plan.run-step",
      input: {hostIncarnationId: f.host, workspaceId, fingerprint, approvalRevision, step}};
    const reply = kind === "Desktop" ? await desktop.runStep?.(request, grant, getGrant) : await managed.runStep?.(request, registration, current);
    return reply ? {result: readHeadlessPlanStepResult(reply.result, request.input, publicSystemBuildCapabilities), publishIfCurrent: reply.publishIfCurrent} : undefined;
  }
  async function run(step = 1) {const observed = await status(); assert.ok(observed.ok, JSON.stringify(observed)); return runAt(observed.value.revision, step);}
  async function waitForIdle() {await Promise.all([desktop.waitForSystemBuildIdle(), managed.waitForSystemBuildIdle()]);}
  async function cleanup() {f.release(); desktop.closeSystemBuildAdmission(); managed.closeSystemBuildAdmission(); await waitForIdle(); await f.cleanup();}
  return {...f, publicState: state, current, configuration, desktop, managed, popup, browser, grant, registration, proposal, parsed,
    fingerprint, selection, submit, status, open, decide, run, runAt, waitForIdle, cleanup, bindTestClient, getInputs, getLifecycleInputs,
    get registeredClientId() {return registeredClientId;}};
}
