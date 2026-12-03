import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import type {TestContext} from "node:test";
import {systemTestExecutionFixture} from "./headless-system-test-execution.fixture";
import {composeDesktopHeadlessPlanReview} from "../../../desktop/composition/composeDesktopHeadlessPlanReview";
import {composeManagedHeadlessPlanReview} from "../../../server/composition/composeManagedHeadlessPlanReview";
import {composeDesktopHeadlessPlanApprovals} from "../../../desktop/composition/composeDesktopHeadlessPlanApprovals";
import {composeManagedHeadlessPlanApprovals} from "../../../server/composition/composeManagedHeadlessPlanApprovals";
import {HEADLESS_CONTRACT_VERSION as version, parseHeadlessBuildPlanProposal, readHeadlessPlanReviewAgentRequest, readHeadlessPlanStepResult,
  type HeadlessPlanStepRequest, type HeadlessPlanReviewDecisionChoice, type DesktopPlanApprovalView, type HeadlessSystemTestTaskRequest,
  type HeadlessSystemTestCancellationRequest} from "../../../../contracts/headless";

export const publicSystemTestCapabilities = {allowLocalFileSave: false, allowSystemTests: true} as const;
/** Actual original roots, authorization, approval channels, saved secured build,
 * execution and artifact ports. Core/SQLite are not installed/PostgreSQL proof. */
export async function publicSystemTestFixture(t: TestContext, kind: "Desktop" | "Managed", storage: "Core" | "SQLite", enabled = true) {
  const f = await systemTestExecutionFixture(t, kind, storage), publicState = {live: true, read: true, operation: true, factories: 0, failGrant: false, source: true,
    holdManifest: false, context: f.identity};
  const contexts = {getCurrentOrganizationContext: () => publicState.context};
  const reachedManifest = Promise.withResolvers<void>(), releasedManifest = Promise.withResolvers<void>();
  const build = {...f.build, artifacts: {...f.build.artifacts,
    async readVerified<T>(...args: Parameters<typeof f.build.artifacts.readVerified<T>>) {
      if (publicState.holdManifest && args[1].kind === "manifest") {reachedManifest.resolve(); await releasedManifest.promise;}
      return f.build.artifacts.readVerified<T>(...args);
    }}};
  const current = () => publicState.live && f.current();
  const configuration = {...f.base, allowSystemTests: enabled, async getSystemTestBuild(effect: Parameters<typeof f.ownerOptions.validate>[1], check: () => boolean) {
    publicState.factories++; return current() && check() && publicState.source && effect.target.scope.organizationId === f.scope.organizationId ? build : undefined;
  }};
  const desktop = composeDesktopHeadlessPlanReview({...configuration, identity: f.identity, isOpen: current});
  const managed = composeManagedHeadlessPlanReview({...configuration, contexts, placement: f.placement});
  const grant = {...f.grant, isCurrent: current, isReadCurrent: () => current() && publicState.read,
    isOperationCurrent: () => current() && publicState.operation};
  const registration = {...f.registration, isCurrent: current};
  const getGrant = async () => {if (publicState.failGrant) throw Error("Synthetic grant lookup failure."); return grant;};
  let clientId = f.registeredClientId;
  const popup = composeDesktopHeadlessPlanApprovals({...configuration, identity: f.identity, isOpen: current,
    capturePlanReviewClients: async () => [{registeredClientId: clientId, isCurrent: current}]});
  const browser = composeManagedHeadlessPlanApprovals({...configuration, planClientId: clientId, contexts, placement: f.placement});
  const proposal = f.proposal, parsed = parseHeadlessBuildPlanProposal(proposal, f.host, publicSystemTestCapabilities); assert.ok(parsed.ok);
  const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex"),
    decoded = readHeadlessPlanReviewAgentRequest({version, operation: "plan.submit", input: {...proposal, fingerprint}}, f.host, publicSystemTestCapabilities); assert.ok(decoded.ok);
  const selection = {workspaceId: f.scope.workspaceId, registeredClientId: clientId, fingerprint};
  let clientBound = false;
  function bindTestClient(client: string) {
    assert.equal(kind, "Desktop"); assert.equal(clientBound, false); clientBound = true;
    clientId = client; grant.registeredClientId = client; registration.registeredClientId = client; selection.registeredClientId = client;
  }
  const submit = () => kind === "Desktop" ? desktop.execute(decoded.request, grant, getGrant) : managed(decoded.request, registration, current);
  const status = () => {
    const request = {operation: "plan.status", target: {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId, fingerprint}} as const;
    return kind === "Desktop" ? desktop.execute(request, grant, getGrant) : managed(request, registration, current);
  };
  async function open(channel: "app-popup" | "authenticated-chat") {
    if (kind === "Desktop") {const result = await popup.open(selection, {channel, isCurrent: current});
      return result.ok ? {preview: result.snapshot.preview, state: result.snapshot.state} : undefined;}
    const result = await browser({operation: "open", document: f.document, selection}, f.identity, current, current, channel);
    return result.ok && result.value && typeof result.value === "object" && "viewId" in result.value ? result.value as DesktopPlanApprovalView : undefined;
  }
  async function decide(decision: HeadlessPlanReviewDecisionChoice, channel: "app-popup" | "authenticated-chat") {
    const observed = await status(); assert.ok(observed.ok, JSON.stringify(observed)); const view = await open(channel); assert.ok(view, "Original test approval must be visible.");
    if (kind === "Desktop") return popup.decide(selection, {fingerprint, expectedRevision: observed.value.revision, decision}, {channel, isCurrent: current});
    assert.ok("viewId" in view); return browser({operation: "decide", document: f.document, decision: {selection, viewId: view.viewId,
      expectedRevision: observed.value.revision, decision}}, f.identity, current, current, channel);
  }
  async function runAt(approvalRevision: number) {
    const request: HeadlessPlanStepRequest = {version, operation: "plan.run-step", input: {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId,
      fingerprint, approvalRevision, step: 1}};
    const result = kind === "Desktop" ? await desktop.runStep?.(request, grant, getGrant) : await managed.runStep?.(request, registration, current);
    return result ? {...result, result: readHeadlessPlanStepResult(result.result, request.input, publicSystemTestCapabilities)} : undefined;
  }
  async function run() {const observed = await status(); assert.ok(observed.ok); return runAt(observed.value.revision);}
  function readTask(taskId: string) {
    const request: HeadlessSystemTestTaskRequest = {version, operation: "systems.test-task", input: {hostIncarnationId: f.host,
      workspaceId: f.scope.workspaceId, selection: {kind: "task", taskId}}};
    return kind === "Desktop" ? desktop.readSystemTestTask?.(request, grant, getGrant) : managed.readSystemTestTask?.(request, registration, current);
  }
  function cancelTask(taskId: string, approvalRevision: number) {
    const request: HeadlessSystemTestCancellationRequest = {version, operation: "systems.cancel-test", input: {hostIncarnationId: f.host,
      workspaceId: f.scope.workspaceId, fingerprint, approvalRevision, step: 1, taskId}};
    return kind === "Desktop" ? desktop.cancelSystemTest?.(request, grant, getGrant) : managed.cancelSystemTest?.(request, registration, current);
  }
  async function waitForIdle() {await Promise.all([desktop.waitForSystemBuildIdle(), managed.waitForSystemBuildIdle()]);}
  async function cleanup() {releasedManifest.resolve(); desktop.closeSystemBuildAdmission(); managed.closeSystemBuildAdmission(); await waitForIdle(); await f.cleanup();}
  return {...f, publicState, current, configuration, desktop, managed, grant, registration, getGrant, popup, browser, fingerprint, proposal, parsed, contexts,
    bindTestClient, atManifest: reachedManifest.promise, releaseManifest: releasedManifest.resolve,
    submit, status, open, decide, runAt, run, readTask, cancelTask, waitForIdle, cleanup};
}
