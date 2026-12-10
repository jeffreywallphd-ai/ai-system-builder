import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {HEADLESS_READ_OPERATIONS, parseHeadlessReadRequest, readHeadlessPlanReviewAgentRequest,
  readHeadlessPlanStepRequest, readHeadlessModelTaskCancellationRequest, readHeadlessTrainingCancellationRequest,
  readHeadlessSystemBuildCancellationRequest, readHeadlessSystemTestTaskRequest, readHeadlessSystemTestCancellationRequest,
  readHeadlessLocalFileImportRequest, readHeadlessProviderFileImportRequest} from "../../../contracts/headless";
import type {InAppAssistantCaller} from "../../../application/ports/frontier-assistant";
import type {startDesktopHeadlessLoopback, DesktopHeadlessAuthoringWireGrant} from "../../../adapters/transport/headless-loopback/startDesktopHeadlessLoopback";
import type {HeadlessCatalogForward, HeadlessCatalogForwardResult} from "../../../adapters/transport/headless-mcp/headlessCatalogForwarding";
import {originalModelMethod} from "../../../application/use-cases/model/original-model-task-support";

type Ports = Pick<Parameters<typeof startDesktopHeadlessLoopback>[0], "read" | "planReview" | "modelTaskControl" | "dataPreview">;
const denied = Object.freeze({ok: false, code: "headless.forbidden"} as const);
const unavailable = Object.freeze({ok: false, code: "headless.unavailable"} as const);

/** Private Root adapter. Reuses the original authorized read/plan handlers and
 * their publication owners. It creates no external registration or executor.
 * Legacy direct-authoring, conversation and window-control roles stay separate. */
export function composeInAppHeadlessForward(options: Ports & {
  readonly resolveGrant: (caller: InAppAssistantCaller) => Promise<DesktopHeadlessAuthoringWireGrant | undefined>;
}): (caller: InAppAssistantCaller, ...args: Parameters<HeadlessCatalogForward>) => ReturnType<HeadlessCatalogForward> {
  const {resolveGrant, read, planReview, modelTaskControl, dataPreview} = options;
  const capture = <T extends object, K extends keyof T>(owner: T | undefined, key: K): T[K] | undefined =>
    owner ? originalModelMethod(owner, key) : undefined;
  const plan = capture(planReview, "execute"), step = capture(planReview, "runStep"), cancelBuild = capture(planReview, "cancelSystemBuild"),
    readTest = capture(planReview, "readSystemTestTask"), cancelTest = capture(planReview, "cancelSystemTest"),
    cancelDownload = capture(modelTaskControl, "execute"), cancelTraining = capture(modelTaskControl, "executeTraining"),
    previewLocal = capture(dataPreview, "execute"), previewProvider = capture(dataPreview, "executeProvider");
  const fixed = () => options.resolveGrant === resolveGrant && options.read === read && options.planReview === planReview &&
    options.modelTaskControl === modelTaskControl && options.dataPreview === dataPreview &&
    capture(planReview, "execute") === plan && capture(planReview, "runStep") === step && capture(planReview, "cancelSystemBuild") === cancelBuild &&
    capture(planReview, "readSystemTestTask") === readTest && capture(planReview, "cancelSystemTest") === cancelTest &&
    capture(modelTaskControl, "execute") === cancelDownload && capture(modelTaskControl, "executeTraining") === cancelTraining &&
    capture(dataPreview, "execute") === previewLocal && capture(dataPreview, "executeProvider") === previewProvider;
  return async (caller, request, signal) => {
    const current = () => fixed() && caller.isCurrent() === true;
    const delivery = () => current() && !signal?.aborted;
    const fresh = async () => {
      if (!delivery()) return;
      const grant = await resolveGrant(caller);
      if (!delivery() || !grant || grant.registeredClientId !== caller.registeredClientId || grant.principalId !== caller.principalId ||
          grant.organizationId !== caller.organizationId || grant.workspaceIds.length !== 1 || grant.workspaceIds[0] !== caller.workspaceId ||
          grant.planReview !== true || grant.authoring?.length || grant.conversation || grant.presentation || grant.isCurrent?.() !== true) return;
      return {...grant, isReadCurrent: delivery, isOperationCurrent: delivery};
    };
    // A result wrapper is not publication permission. Only the original owner
    // can publish an accepted step or re-read a current task under its lock.
    async function publish(outcome: unknown): Promise<HeadlessCatalogForwardResult> {
      if (types.isProxy(outcome)) return unavailable;
      const row = readStrictPassiveRecord(outcome, ["result", "publishIfCurrent", "publishCurrentTask"]);
      if (!await fresh()) return denied;
      if (types.isProxy(row.result)) return unavailable;
      const result = readStrictPassiveRecord(row.result, ["ok", "code", "value"]);
      if (result.ok !== true) return row.result as HeadlessCatalogForwardResult;
      const hook = row.publishCurrentTask ?? row.publishIfCurrent;
      if (typeof hook !== "function" || types.isProxy(hook)) return unavailable;
      let published: HeadlessCatalogForwardResult | undefined, calls = 0;
      const sent = await Reflect.apply(hook, outcome, [(replacement?: HeadlessCatalogForwardResult) => {
        if (++calls !== 1 || !delivery()) return false;
        published = row.publishCurrentTask ? replacement : row.result as HeadlessCatalogForwardResult;
        return published !== undefined;
      }]);
      return sent === true && calls === 1 && delivery() && await fresh() ? published ?? unavailable : denied;
    }
    try {
      if (types.isProxy(request) || !delivery()) return denied;
      const grant = await fresh(); if (!grant) return denied;
      const host = caller.hostIncarnationId;
      if ((HEADLESS_READ_OPERATIONS as readonly string[]).includes(request.operation)) {
        const parsed = parseHeadlessReadRequest(request, host);
        if (!parsed.ok || "workspaceId" in parsed.request.input && parsed.request.input.workspaceId !== caller.workspaceId) return denied;
        const result = await read(parsed.request, fresh);
        return await fresh() ? result : denied;
      }
      if (request.operation === "plan.submit" || request.operation === "plan.status") {
        if (!planReview || !plan || planReview.hostIncarnationId !== host) return unavailable;
        // The shared broker carries a parsed proposal. Reuse the original wire
        // projection before decoding against this Root's actual capabilities.
        const input = request.operation === "plan.submit" ? {...request.target,
          steps: request.proposal.preview.steps.map(({operation, input}) => ({operation, ...input}))} : request.target;
        const parsed = readHeadlessPlanReviewAgentRequest({version: request.version, operation: request.operation, input}, host,
          {...planReview, allowLocalFileSave: planReview.allowLocalFileSave === true});
        if (!parsed.ok || parsed.request.target.workspaceId !== caller.workspaceId) return denied;
        const result = await Reflect.apply(plan, planReview, [parsed.request, grant, fresh]);
        return await fresh() ? result : denied;
      }
      if (request.operation === "plan.run-step") {
        const parsed = readHeadlessPlanStepRequest(request, host);
        if (!parsed.ok || parsed.request.input.workspaceId !== caller.workspaceId || !planReview || !step || planReview.hostIncarnationId !== host) return denied;
        return await publish(await Reflect.apply(step, planReview, [parsed.request, grant, fresh]));
      }
      if (request.operation === "models.cancel-download" || request.operation === "models.cancel-training") {
        if (!modelTaskControl || !cancelDownload || modelTaskControl.hostIncarnationId !== host) return unavailable;
        const parsed = request.operation === "models.cancel-download" ? readHeadlessModelTaskCancellationRequest(request, host) : readHeadlessTrainingCancellationRequest(request, host);
        if (!parsed.ok || parsed.request.input.workspaceId !== caller.workspaceId) return denied;
        const result = parsed.request.operation === "models.cancel-download" ? await Reflect.apply(cancelDownload, modelTaskControl, [parsed.request, grant, fresh]) :
          await (cancelTraining ? Reflect.apply(cancelTraining, modelTaskControl, [parsed.request, grant, fresh]) : undefined) ?? unavailable;
        return await fresh() ? result : denied;
      }
      if (request.operation === "systems.cancel-build") {
        const parsed = readHeadlessSystemBuildCancellationRequest(request, host);
        if (!parsed.ok || parsed.request.input.workspaceId !== caller.workspaceId || !planReview || !cancelBuild || planReview.hostIncarnationId !== host) return denied;
        return await publish(await Reflect.apply(cancelBuild, planReview, [parsed.request, grant, fresh]));
      }
      if (request.operation === "systems.test-task" || request.operation === "systems.cancel-test") {
        const parsed = request.operation === "systems.test-task" ? readHeadlessSystemTestTaskRequest(request, host) : readHeadlessSystemTestCancellationRequest(request, host);
        if (!parsed.ok || parsed.request.input.workspaceId !== caller.workspaceId || !planReview || planReview.hostIncarnationId !== host) return denied;
        const outcome = parsed.request.operation === "systems.test-task" ? await (readTest ? Reflect.apply(readTest, planReview, [parsed.request, grant, fresh]) : undefined) :
          await (cancelTest ? Reflect.apply(cancelTest, planReview, [parsed.request, grant, fresh]) : undefined);
        return outcome ? await publish(outcome) : unavailable;
      }
      if (request.operation === "data.prepare-local-file" || request.operation === "data.prepare-provider-file") {
        if (!dataPreview || !previewLocal || dataPreview.hostIncarnationId !== host) return unavailable;
        const parsed = request.operation === "data.prepare-local-file" ? readHeadlessLocalFileImportRequest(request, host) : readHeadlessProviderFileImportRequest(request, host);
        if (!parsed.ok || parsed.request.input.workspaceId !== caller.workspaceId) return denied;
        const outcome = parsed.request.operation === "data.prepare-local-file" ? await Reflect.apply(previewLocal, dataPreview, [parsed.request, grant]) :
          await (previewProvider ? Reflect.apply(previewProvider, dataPreview, [parsed.request, grant]) : undefined);
        return outcome ? await publish(outcome) : unavailable;
      }
      return unavailable;
    } catch {return unavailable;}
  };
}
