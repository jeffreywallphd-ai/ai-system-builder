import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import type {TestContext} from "node:test";
import {publicSystemTestFixture} from "./headless-system-test-public.fixture";
import {composeDesktopHeadlessPlanReview} from "../../../desktop/composition/composeDesktopHeadlessPlanReview";
import {composeManagedHeadlessPlanReview} from "../../../server/composition/composeManagedHeadlessPlanReview";
import {composeDesktopHeadlessPlanApprovals} from "../../../desktop/composition/composeDesktopHeadlessPlanApprovals";
import {composeManagedHeadlessPlanApprovals} from "../../../server/composition/composeManagedHeadlessPlanApprovals";
import {composeDesktopHeadlessReads} from "../../../desktop/composition/composeDesktopHeadlessReads";
import {composeManagedAgentReads} from "../../../server/composition/composeManagedAgentReads";
import {composeHeadlessSystemReleasePreparation, composeOwnedHeadlessSystemReleasePreparation, composeHeadlessSystemReleaseTestRead,
  type GetHeadlessSystemReleasePreparation} from "../headlessSystemReleasePreparation";
import {WorkspaceAssetAccessService} from "../../../../application/services/asset/workspace-asset-access.service";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_READ_OPERATIONS, readHeadlessPlanReviewAgentRequest, parseHeadlessBuildPlanProposal,
  readHeadlessPlanStepResult, type HeadlessReadRequest, type HeadlessPlanStepRequest, type HeadlessSystemReleasePreparationRequest,
  type HeadlessPlanReviewDecisionChoice, type DesktopPlanApprovalView} from "../../../../contracts/headless";

export const publicSystemReleaseCapabilities = {allowLocalFileSave: false, allowSystemReleases: true} as const;
/** Real original multi-component secured intake System, build and test first.
 * Controlled Core/SQLite is not installed-host or PostgreSQL qualification. */
export async function publicSystemReleaseFixture(t: TestContext, kind: "Desktop" | "Managed", storage: "Core" | "SQLite", enabled = true,
  configureClient?: (fixture: Awaited<ReturnType<typeof publicSystemTestFixture>>) => Promise<void>) {
  const f = await publicSystemTestFixture(t, kind, storage);
  await configureClient?.(f);
  assert.ok((await f.submit()).ok); assert.ok((await f.decide({kind: "approve", mode: "whole-plan"}, "app-popup")).ok);
  const tested = await f.run(); assert.ok(tested?.result.ok); assert.ok("operation" in tested.result.value && tested.result.value.operation === "systems.test-build");
  await f.waitForIdle(); const testTaskId = tested.result.value.reference.taskId;
  const report = await f.readTask(testTaskId); assert.ok(report?.result.ok); assert.equal(report.result.value.state, "succeeded"); assert.equal(report.result.value.report?.counts.passed, 8);
  const registeredClientId = f.grant.registeredClientId;
  const current = f.current, state = {planning: true, reads: 0, artifactReads: 0}, scope = {...f.scope, registeredClientId};
  const ownedTest = kind === "Desktop" ? f.desktop.readOwnedSystemTestTask : f.managed.readOwnedSystemTestTask; assert.ok(ownedTest);
  const getSystemReleasePreparation = composeOwnedHeadlessSystemReleasePreparation(f.base.rootDirectory, f.profile,
    kind === "Desktop" ? "organization" : "platform", async (owner, _request, selected, scopes) => {
      if (!current() || selected.organizationId !== scope.organizationId || selected.principalId !== scope.principalId ||
          selected.workspaceId !== scope.workspaceId || selected.registeredClientId !== f.grant.registeredClientId) return false;
      const documents = owner.forOrganization(scope.organizationId);
      const {createLocalWorkspaceRepository} = await import("../../../../adapters/persistence/workspace");
      const {composeDesktopWorkspaceAuthorization} = await import("../../../desktop/composition/composeDesktopWorkspaceAuthorization");
      const workspace = await createLocalWorkspaceRepository({documents, rootDirectory: f.base.rootDirectory}).readWorkspace(scope.workspaceId);
      if (!workspace || !current()) return false;
      await composeDesktopWorkspaceAuthorization({documents: owner, localIdentity: f.identity}).authorizeWorkspaceOperation({workspace,
        operation: "headless.systems.approve-release", requiredScopes: scopes}); return current();
    }, ownedTest);
  const configuration = {...f.configuration, allowSystemReleases: enabled, getSystemReleasePreparation,
    systemReleaseArtifactsForOwner(owner: Parameters<typeof ownedTest>[0]) {
      assert.equal(owner.runInOwnedTransaction, undefined);
      return {async readVerified<T>(...args: Parameters<typeof f.artifacts.readVerified<T>>) {state.artifactReads++; return f.artifacts.readVerified<T>(...args);}};
    }};
  const desktop = composeDesktopHeadlessPlanReview({...configuration, identity: f.identity, isOpen: current});
  const managed = composeManagedHeadlessPlanReview({...configuration, contexts: f.contexts, placement: f.placement});
  const popup = composeDesktopHeadlessPlanApprovals({...configuration, identity: f.identity, isOpen: current,
    capturePlanReviewClients: async () => [{registeredClientId: f.grant.registeredClientId, isCurrent: current}]});
  const browser = composeManagedHeadlessPlanApprovals({...configuration, planClientId: registeredClientId, contexts: f.contexts, placement: f.placement});
  const workspaceAccess = new WorkspaceAssetAccessService({workspaceRepository: f.workspaces, workspaceAuthorization: f.authorization});
  const getPreparation: GetHeadlessSystemReleasePreparation = async (authorizeResource, authorizeRelease) => {
    state.reads++; return composeHeadlessSystemReleasePreparation({documents: f.documents, definitionDocuments: kind === "Managed" ? f.platform : f.documents,
      rootDirectory: f.base.rootDirectory, profile: f.profile, workspaceAccess, authorizeResource, authorizeRelease,
      getTestTask: composeHeadlessSystemReleaseTestRead(f.platform, async () => ownedTest)});
  };
  const desktopRead = composeDesktopHeadlessReads({hostIncarnationId: f.host, identity: f.identity, workspaceRepository: f.workspaces,
    authorization: f.authorization, isOpen: current, getUseCases: () => assert.fail("Release reads cannot initialize features."),
    ...(enabled ? {getSystemReleasePreparation: getPreparation} : {})});
  const managedRead = composeManagedAgentReads({...f.base, contexts: f.contexts, systems: f.build.systemBuilder.useCases,
    ...(enabled ? {getSystemReleasePreparation: getPreparation} : {})});
  const grant = {...f.grant, operations: HEADLESS_READ_OPERATIONS}, getGrant = async () => ({...grant, ...(state.planning ? {planReview: true as const} : {planReview: undefined})});
  const read = (request: HeadlessReadRequest) => kind === "Desktop" ? desktopRead(request, getGrant) : managedRead(request,
    {...f.identity, registeredClientId, purpose: state.planning ? "plan-review" : "agent"}, current);
  const query: HeadlessSystemReleasePreparationRequest = {version, operation: "systems.prepare-release", input: {hostIncarnationId: f.host,
    workspaceId: scope.workspaceId, systemId: f.built.systemId, revisionId: f.built.systemRevisionId, buildId: f.built.buildId,
    buildRevision: f.built.revision, lockDigest: f.built.lockDigest!, testTaskId, idempotencyKey: randomUUID()}};
  async function review(queryToUse = query) {
    const prepared = await read(queryToUse); assert.ok(prepared.ok && prepared.operation === "systems.prepare-release", JSON.stringify(prepared));
    const v = prepared.value, {hostIncarnationId, workspaceId, ...target} = v.proposal.request.input;
    const proposal = {hostIncarnationId, workspaceId, steps: [{operation: "systems.approve-release", ...target, destination: v.destination,
      compatibility: v.compatibility, requiredScopes: v.requiredScopes, summary: v.summary, recordedTest: v.recordedTest}]};
    const parsed = parseHeadlessBuildPlanProposal(proposal, f.host, publicSystemReleaseCapabilities); assert.ok(parsed.ok);
    const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex"),
      submitRequest = {version, operation: "plan.submit", input: {...proposal, fingerprint}},
      decoded = readHeadlessPlanReviewAgentRequest(submitRequest, f.host, publicSystemReleaseCapabilities); assert.ok(decoded.ok);
    const selection = {workspaceId, registeredClientId, fingerprint};
    const submit = () => kind === "Desktop" ? desktop.execute(decoded.request, grant, getGrant) : managed(decoded.request, f.registration, current);
    const status = () => {const request = {operation: "plan.status", target: {hostIncarnationId, workspaceId, fingerprint}} as const;
      return kind === "Desktop" ? desktop.execute(request, grant, getGrant) : managed(request, f.registration, current);};
    async function open(channel: "app-popup" | "authenticated-chat") {
      if (kind === "Desktop") {const result = await popup.open(selection, {channel, isCurrent: current}); return result.ok ? {preview: result.snapshot.preview, state: result.snapshot.state} : undefined;}
      const result = await browser({operation: "open", document: f.document, selection}, f.identity, current, current, channel);
      return result.ok && result.value && typeof result.value === "object" && "viewId" in result.value ? result.value as DesktopPlanApprovalView : undefined;
    }
    async function decide(decision: HeadlessPlanReviewDecisionChoice, channel: "app-popup" | "authenticated-chat") {
      const observed = await status(); assert.ok(observed.ok, JSON.stringify(observed)); const view = await open(channel); assert.ok(view, "Original release approval must be visible.");
      if (kind === "Desktop") return popup.decide(selection, {fingerprint, expectedRevision: observed.value.revision, decision}, {channel, isCurrent: current});
      assert.ok("viewId" in view); return browser({operation: "decide", document: f.document, decision: {selection, viewId: view.viewId,
        expectedRevision: observed.value.revision, decision}}, f.identity, current, current, channel);
    }
    function step(approvalRevision: number): HeadlessPlanStepRequest {return {version, operation: "plan.run-step", input: {hostIncarnationId, workspaceId, fingerprint, approvalRevision, step: 1}};}
    async function runAt(approvalRevision: number) {
      const request = step(approvalRevision), result = kind === "Desktop" ? await desktop.runStep?.(request, grant, getGrant) : await managed.runStep?.(request, f.registration, current);
      return result ? {...result, result: readHeadlessPlanStepResult(result.result, request.input, publicSystemReleaseCapabilities)} : undefined;
    }
    async function run() {const observed = await status(); assert.ok(observed.ok); return runAt(observed.value.revision);}
    return {prepared, proposal, parsed, fingerprint, selection, submitRequest, decoded, submit, status, open, decide, step, run, runAt};
  }
  async function cleanup() {desktop.closeSystemBuildAdmission(); managed.closeSystemBuildAdmission(); await Promise.all([desktop.waitForSystemBuildIdle(), managed.waitForSystemBuildIdle()]); await f.cleanup();}
  return {...f, scope, registeredClientId, releaseState: state, desktop, managed, popup, browser, desktopRead, managedRead, read, query, review, configuration, grant, getGrant, cleanup};
}
