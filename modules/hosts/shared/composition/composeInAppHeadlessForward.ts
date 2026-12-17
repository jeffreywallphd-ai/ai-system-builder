import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {HEADLESS_CONTRACT_VERSION, HEADLESS_READ_OPERATIONS, parseHeadlessReadRequest, readHeadlessPlanReviewAgentRequest,
  readHeadlessPlanStepRequest, readHeadlessModelTaskCancellationRequest, readHeadlessTrainingCancellationRequest,
  readHeadlessSystemBuildCancellationRequest, readHeadlessSystemTestTaskRequest, readHeadlessSystemTestCancellationRequest,
  readHeadlessLocalFileImportRequest, readHeadlessProviderFileImportRequest,
  isHeadlessHostIncarnationId, readHeadlessImageActionRequest, readHeadlessImageReadRequest, readHeadlessImageActionResult, readHeadlessPlanStepResult, readHeadlessSettingsReadinessValue,
  type HeadlessHostIncarnationId, type HeadlessPlanStepRequest, type HeadlessImageReadRequest, type HeadlessImageCancellationRequest} from "../../../contracts/headless";
import type {InAppAssistantCaller} from "../../../application/ports/frontier-assistant";
import type {startDesktopHeadlessLoopback, DesktopHeadlessAuthoringWireGrant} from "../../../adapters/transport/headless-loopback/startDesktopHeadlessLoopback";
import type {HeadlessCatalogForward, HeadlessCatalogForwardResult} from "../../../adapters/transport/headless-mcp/headlessCatalogForwarding";
import {captureOriginalModelData, observeOriginalModelPromise, originalModelMethod} from "../../../application/use-cases/model/original-model-task-support";
import type {composeHeadlessImageToolActions} from "./headlessImageToolActions";

type OriginalPorts = Pick<Parameters<typeof startDesktopHeadlessLoopback>[0], "read" | "planReview" | "modelTaskControl" | "dataPreview">;
type Ports = Omit<OriginalPorts, "planReview"> & {readonly planReview?: NonNullable<OriginalPorts["planReview"]> & {
  readonly allowModelImageGeneration?: true; readonly allowModelImageImport?: true;
}};
const denied = Object.freeze({ok: false, code: "headless.forbidden"} as const);
const unavailable = Object.freeze({ok: false, code: "headless.unavailable"} as const);
type ImageActions = Pick<ReturnType<typeof composeHeadlessImageToolActions>, "run"> & {readonly hostIncarnationId: HeadlessHostIncarnationId};

/** Optional private source only. Invalid selection cannot become an absent-source
 * fallback, and discovery/capture invokes no provider or currentness callback. */
function captureImageActions(options: object) {
  const invalid = {source: undefined, run: undefined, host: undefined, same: () => false};
  try {
    if (types.isProxy(options)) return invalid;
    const descriptor = Object.getOwnPropertyDescriptor(options, "imageActions");
    if (!descriptor && "imageActions" in options || descriptor && (!descriptor.enumerable || !("value" in descriptor))) return invalid;
    const supplied = descriptor?.value;
    const sameSelection = () => {
      const latest = Object.getOwnPropertyDescriptor(options, "imageActions");
      return descriptor ? !!latest?.enumerable && "value" in latest && latest.value === supplied : !latest && !("imageActions" in options);
    };
    if (supplied === undefined) return {source: undefined, run: undefined, host: undefined, same: sameSelection};
    if (!supplied || typeof supplied !== "object" || types.isProxy(supplied)) return invalid;
    const prototype = Object.getPrototypeOf(supplied), keys = ["hostIncarnationId", "run"];
    if (prototype !== Object.prototype && prototype !== null) return invalid;
    const fields = readStrictPassiveRecord(supplied, keys);
    if (Object.keys(fields).length !== 2 || !isHeadlessHostIncarnationId(fields.hostIncarnationId) ||
        typeof fields.run !== "function" || types.isProxy(fields.run)) return invalid;
    return {source: supplied as ImageActions, run: fields.run as ImageActions["run"], host: fields.hostIncarnationId, same() {
      try {
        if (!sameSelection() || types.isProxy(supplied) || Object.getPrototypeOf(supplied) !== prototype) return false;
        const current = readStrictPassiveRecord(supplied, keys);
        return Object.keys(current).length === 2 && keys.every(key => current[key] === fields[key]);
      } catch {return false;}
    }};
  } catch {return invalid;}
}

/** Private Root adapter. Reuses the original authorized read/plan handlers and
 * their publication owners. It creates no external registration or executor.
 * Legacy direct-authoring, conversation and window-control roles stay separate. */
export function composeInAppHeadlessForward(options: Ports & {
  readonly resolveGrant: (caller: InAppAssistantCaller) => Promise<DesktopHeadlessAuthoringWireGrant | undefined>;
  readonly imageActions?: ImageActions;
}): (caller: InAppAssistantCaller, ...args: Parameters<HeadlessCatalogForward>) => ReturnType<HeadlessCatalogForward> {
  const images = captureImageActions(options);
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
    capture(dataPreview, "execute") === previewLocal && capture(dataPreview, "executeProvider") === previewProvider && images.same();
  const imageCapabilities = () => !!planReview && !types.isProxy(planReview) &&
    ["allowModelImageGeneration", "allowModelImageImport"].every(key => {
      const value = Object.getOwnPropertyDescriptor(planReview, key);
      return !!value && "value" in value && value.value === true;
    });
  const imageConfigured = !!images.source && imageCapabilities();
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
    // Bind this request to the original trusted caller, rather than following a
    // mutable caller to a different subject while the original work is pending.
    const callerHost = caller.hostIncarnationId;
    const callerScope = Object.freeze({organizationId: caller.organizationId, principalId: caller.principalId,
      workspaceId: caller.workspaceId, registeredClientId: caller.registeredClientId});
    const sameCallerScope = () => caller.hostIncarnationId === callerHost && caller.organizationId === callerScope.organizationId &&
      caller.principalId === callerScope.principalId && caller.workspaceId === callerScope.workspaceId &&
      caller.registeredClientId === callerScope.registeredClientId;
    const imageCurrent = () => delivery() && imageConfigured && imageCapabilities() && images.host === callerHost && sameCallerScope() && fixed();
    async function image(request: HeadlessPlanStepRequest | HeadlessImageReadRequest | HeadlessImageCancellationRequest): Promise<HeadlessCatalogForwardResult | undefined> {
      if (!images.source || !images.run || !imageCurrent() || !await fresh() || !imageCurrent()) return denied;
      // The original image family retains its IO/native participants before any
      // effect. This adapter never creates another executor or model lease.
      const raw: unknown = Reflect.apply(images.run, images.source, [request, callerScope, imageCurrent]);
      const pending = observeOriginalModelPromise(raw, value => ({ok: true as const, value}), () => ({ok: false as const}));
      if (!pending || Object.getOwnPropertyDescriptor(raw, "then")) return unavailable;
      const observed = await pending as {readonly ok: true; readonly value: unknown} | {readonly ok: false};
      if (!observed.ok || !imageCurrent() || !await fresh() || !imageCurrent()) return denied;
      if (observed.value === undefined) return request.operation === "plan.run-step" && request.transient?.prompt === undefined ? undefined : unavailable;
      const data = captureOriginalModelData(observed.value, () => Error("The original image reply is unavailable."));
      const parsed = request.operation === "plan.run-step" ? readHeadlessPlanStepResult(data, request.input,
        {allowLocalFileSave: false, allowModelImageGeneration: true, allowModelImageImport: true}) : readHeadlessImageActionResult(data, request);
      if (request.operation === "plan.run-step" && parsed.ok && (!("operation" in parsed.value) ||
          parsed.value.operation !== "models.generate-image" && parsed.value.operation !== "models.import-images")) return unavailable;
      return imageCurrent() ? parsed : denied;
    }
    // A result wrapper is not publication permission. Only the original owner
    // can publish an accepted step or re-read a current task under its lock.
    async function publish(outcome: unknown): Promise<HeadlessCatalogForwardResult> {
      if (types.isProxy(outcome)) return unavailable;
      const row = readStrictPassiveRecord(outcome, ["result", "publishIfCurrent", "publishCurrentTask", "workspaceActionMayHaveCommitted"]);
      if (types.isProxy(row.result)) return unavailable;
      const result = readStrictPassiveRecord(row.result, ["ok", "code", "value"]);
      const workspaceEffectMayHaveCommitted = planReview?.allowWorkspaceActions === true && request.operation === "plan.run-step" &&
        request.input.workspaceAction === true && (
        result.ok === false && result.code === "headless.operation-unconfirmed" && row.workspaceActionMayHaveCommitted === true ||
        result.ok === true && result.value !== null && typeof result.value === "object" && !types.isProxy(result.value) &&
        Object.getOwnPropertyDescriptor(result.value, "operation")?.value === "workspaces.apply-action");
      const withheld = workspaceEffectMayHaveCommitted ? {ok: false, code: "headless.operation-unconfirmed"} as const : denied;
      if (!await fresh()) return withheld;
      if (result.ok !== true) return row.result as HeadlessCatalogForwardResult;
      const hook = row.publishCurrentTask ?? row.publishIfCurrent;
      if (typeof hook !== "function" || types.isProxy(hook)) return unavailable;
      let published: HeadlessCatalogForwardResult | undefined, calls = 0;
      const sent = await Reflect.apply(hook, outcome, [(replacement?: HeadlessCatalogForwardResult) => {
        if (++calls !== 1 || !delivery()) return false;
        published = row.publishCurrentTask ? replacement : row.result as HeadlessCatalogForwardResult;
        return published !== undefined;
      }]);
      return sent === true && calls === 1 && delivery() && await fresh() ? published ?? unavailable : withheld;
    }
    try {
      if (types.isProxy(request) || !delivery()) return denied;
      const grant = await fresh(); if (!grant) return denied;
      const host = caller.hostIncarnationId;
      if (request.operation === "app.settings-readiness") {
        if (request.version !== HEADLESS_CONTRACT_VERSION || types.isProxy(request.input)) return denied;
        readStrictPassiveRecord(request.input, []);
        const settingsCurrent = () => delivery() && sameCallerScope();
        const settingsGrant = async () => {
          if (!settingsCurrent()) return;
          const latest = await fresh();
          return sameCallerScope() && latest?.operations.includes("settings.readiness") ? latest : undefined;
        };
        if (!grant.operations.includes("settings.readiness") || !settingsCurrent()) return denied;
        const target = Object.freeze({hostIncarnationId: callerHost, workspaceId: callerScope.workspaceId});
        const parsed = parseHeadlessReadRequest({version: request.version, operation: "settings.readiness", input: target}, callerHost);
        if (!parsed.ok || parsed.request.operation !== "settings.readiness") return denied;
        const result = await read(parsed.request, settingsGrant);
        if (!await settingsGrant() || !settingsCurrent()) return denied;
        const reply = readStrictPassiveRecord(captureOriginalModelData(result), ["ok", "operation", "value", "code"]);
        if (reply.ok === false) return reply.code === "headless.forbidden" ? denied : unavailable;
        const value = reply.ok === true && reply.operation === "settings.readiness" && Object.keys(reply).length === 3
          ? readHeadlessSettingsReadinessValue(reply.value, target) : undefined;
        if (!settingsCurrent()) return denied;
        return value ? {ok: true, operation: "settings.readiness", value} : unavailable;
      }
      if (request.operation === "models.preview-image-inputs" || request.operation === "models.image-plan" || request.operation === "models.image-task" ||
          request.operation === "models.review-images" || request.operation === "models.cancel-image") {
        const parsed = request.operation === "models.image-plan" ? readHeadlessImageReadRequest(request, host) : readHeadlessImageActionRequest(request, host);
        if (!parsed.ok || parsed.request.input.workspaceId !== callerScope.workspaceId) return denied;
        return await image(parsed.request) ?? unavailable;
      }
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
        const parsed = readHeadlessPlanStepRequest(request, host, {allowModelImageGeneration: imageConfigured,
          allowWorkspaceActions: planReview?.allowWorkspaceActions === true});
        if (!parsed.ok || parsed.request.input.workspaceId !== caller.workspaceId || !planReview || !step || planReview.hostIncarnationId !== host) return denied;
        if (images.source && parsed.request.input.workspaceAction !== true) {
          const selected = await image(parsed.request);
          if (selected !== undefined) return selected;
          // The decline crossed an await. A queued withdrawal can run after
          // the source's final check; fence exact source/caller before entry.
          if (!imageCurrent()) return denied;
        }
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
