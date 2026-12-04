import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import type {TestContext} from "node:test";
import {systemOperationExecutionFixture} from "./headless-system-operation-execution.fixture";
import {composeDesktopHeadlessPlanReview} from "../../../desktop/composition/composeDesktopHeadlessPlanReview";
import {composeManagedHeadlessPlanReview} from "../../../server/composition/composeManagedHeadlessPlanReview";
import {composeDesktopHeadlessPlanApprovals} from "../../../desktop/composition/composeDesktopHeadlessPlanApprovals";
import {composeManagedHeadlessPlanApprovals} from "../../../server/composition/composeManagedHeadlessPlanApprovals";
import {composeDesktopHeadlessReads} from "../../../desktop/composition/composeDesktopHeadlessReads";
import {composeManagedAgentReads} from "../../../server/composition/composeManagedAgentReads";
import {composeHeadlessSystemOperationReadMetadata} from "../headlessSystemOperationRead";
import {WorkspaceAssetAccessService} from "../../../../application/services/asset/workspace-asset-access.service";
import {HEADLESS_CONTRACT_VERSION as version, parseHeadlessBuildPlanProposal, readHeadlessPlanReviewAgentRequest,
  readHeadlessPlanStepResult, type DesktopPlanApprovalView, type HeadlessPlanReviewDecisionChoice, type HeadlessPlanStepRequest}
  from "../../../../contracts/headless";
import type {SystemPublishedLifecycleAction} from "../../../../contracts/system-deployment";
import type {HeadlessSystemOperationNativePorts} from "../headlessSystemOperationHost";

export const operationHostCapabilities = {allowLocalFileSave: false, allowSystemOperations: true} as const;

/** Real original source, approval surfaces, Core/SQLite and six-action owners.
 * Runtime/database ports remain controlled; this is not installed-host proof. */
export async function systemOperationHostFixture(t: TestContext, kind: "Desktop" | "Managed", storage: "Core" | "SQLite", enabled = true,
  configureClient?: (fixture: Awaited<ReturnType<typeof systemOperationExecutionFixture>>) => Promise<string>) {
  const f = await systemOperationExecutionFixture(t, storage, kind),
    registeredClientId = configureClient ? await configureClient(f) : f.registeredClientId,
    state = {live: true, operation: true, read: true, planReview: true},
    current = () => state.live && f.current() && f.operationState.live,
    operationCurrent = () => current() && state.operation,
    {getInputs: _inputs, resourceAccess: _access, documents: _documents, authorize: _authorize, prepare: _prepare, ...native} = f.operationOptions;
  const nativePorts: HeadlessSystemOperationNativePorts = native;
  const configuration = {...f.base, platform: f.platform, allowSystemOperations: enabled, systemOperationNativePorts: nativePorts,
    systemBuildProfile: f.profile, systemBuildDefinitionScope: kind === "Desktop" ? "organization" as const : "platform" as const};
  const desktop = composeDesktopHeadlessPlanReview({...configuration, identity: f.identity, isOpen: current});
  const managed = composeManagedHeadlessPlanReview({...configuration, contexts: f.contexts, placement: f.placement});
  const preparation = kind === "Desktop" ? desktop.getSystemOperationPreparation : managed.getSystemOperationPreparation;
  const approvals = {...configuration, getSystemOperationPreparation: preparation};
  const popup = composeDesktopHeadlessPlanApprovals({...approvals, identity: f.identity, isOpen: current,
    capturePlanReviewClients: async () => [{registeredClientId, isCurrent: current}]});
  const browser = composeManagedHeadlessPlanApprovals({...approvals, contexts: f.contexts, placement: f.placement, planClientId: registeredClientId});
  const grant = {...f.grant, registeredClientId, isCurrent: current, isReadCurrent: () => current() && state.read, isOperationCurrent: operationCurrent};
  const getGrant = async () => state.planReview ? grant : {...grant, planReview: undefined};
  const registration = {...f.registration, registeredClientId, isCurrent: current};
  const workspaceAccess = new WorkspaceAssetAccessService({workspaceRepository: f.workspaces, workspaceAuthorization: f.authorization});
  const getSystemOperationMetadata: NonNullable<Parameters<typeof composeDesktopHeadlessReads>[0]["getSystemOperationMetadata"]> =
    async (authorizeResource, authorize) => composeHeadlessSystemOperationReadMetadata({documents: f.documents,
      definitionDocuments: kind === "Managed" ? f.platform : f.documents, rootDirectory: f.base.rootDirectory,
      profile: f.profile, workspaceAccess, authorizeResource, authorize, getHostPolicy: () => f.operationHost});
  const desktopRead = composeDesktopHeadlessReads({hostIncarnationId: f.host, identity: f.identity, workspaceRepository: f.workspaces,
    authorization: f.authorization, isOpen: current, getUseCases: () => assert.fail("Operation reads cannot initialize features."), getSystemOperationMetadata});
  const managedRead = composeManagedAgentReads({...f.base, contexts: f.contexts, systems: f.build.systemBuilder.useCases, getSystemOperationMetadata});
  async function review(action: SystemPublishedLifecycleAction) {
    const original = await f.operationRequest(action), {hostIncarnationId, workspaceId, ...input} = original.request.input,
      proposal = {hostIncarnationId, workspaceId, steps: [{operation: original.request.operation, ...input}]};
    const parsed = parseHeadlessBuildPlanProposal(proposal, f.host, operationHostCapabilities); assert.ok(parsed.ok);
    const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex"),
      decoded = readHeadlessPlanReviewAgentRequest({version, operation: "plan.submit", input: {...proposal, fingerprint}}, f.host, operationHostCapabilities);
    assert.ok(decoded.ok);
    const selection = {workspaceId, registeredClientId, fingerprint};
    const submit = () => kind === "Desktop" ? desktop.execute(decoded.request, grant, getGrant) : managed(decoded.request, registration, current);
    const status = () => {
      const request = {operation: "plan.status", target: {hostIncarnationId, workspaceId, fingerprint}} as const;
      return kind === "Desktop" ? desktop.execute(request, grant, getGrant) : managed(request, registration, current);
    };
    async function open(channel: "app-popup" | "authenticated-chat") {
      if (kind === "Desktop") {
        const result = await popup.open(selection, {channel, isCurrent: current});
        return result.ok ? {state: result.snapshot.state, preview: result.snapshot.preview} : undefined;
      }
      const result = await browser({operation: "open", document: f.document, selection}, f.identity, current, current, channel);
      return result.ok && result.value && typeof result.value === "object" && "viewId" in result.value ? result.value as DesktopPlanApprovalView : undefined;
    }
    async function decide(decision: HeadlessPlanReviewDecisionChoice, channel: "app-popup" | "authenticated-chat") {
      const observed = await status(); assert.ok(observed.ok, JSON.stringify(observed));
      const view = await open(channel); assert.ok(view, "Original operational approval must be visible.");
      if (kind === "Desktop") return popup.decide(selection, {fingerprint, expectedRevision: observed.value.revision, decision}, {channel, isCurrent: current});
      assert.ok("viewId" in view);
      return browser({operation: "decide", document: f.document, decision: {selection, viewId: view.viewId,
        expectedRevision: observed.value.revision, decision}}, f.identity, current, current, channel);
    }
    const step = (approvalRevision: number): HeadlessPlanStepRequest => ({version, operation: "plan.run-step",
      input: {hostIncarnationId, workspaceId, fingerprint, approvalRevision, step: 1}});
    async function runAt(approvalRevision: number) {
      const request = step(approvalRevision), reply = kind === "Desktop" ? await desktop.runStep?.(request, grant, getGrant) :
        await managed.runStep?.(request, registration, operationCurrent);
      return reply ? {...reply, result: readHeadlessPlanStepResult(reply.result, request.input, operationHostCapabilities)} : undefined;
    }
    async function run() {const observed = await status(); assert.ok(observed.ok); return runAt(observed.value.revision);}
    const submitRequest = {version, operation: "plan.submit", input: {...proposal, fingerprint}};
    return {original, proposal, parsed, fingerprint, selection, submitRequest, decoded, submit, status, open, decide, step, runAt, run};
  }
  async function cleanup() {
    desktop.closeSystemBuildAdmission(); managed.closeSystemBuildAdmission();
    await Promise.all([desktop.waitForSystemBuildIdle(), managed.waitForSystemBuildIdle()]); await f.cleanup();
  }
  return {...f, registeredClientId, hostState: state, hostCurrent: current, operationCurrent, nativePorts, configuration, desktop, managed,
    popup, browser, desktopRead, managedRead, grant, getGrant, registration, review, cleanup};
}
