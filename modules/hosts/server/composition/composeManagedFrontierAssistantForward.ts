import {types} from "node:util";
import {originalModelMethod} from "../../../application/use-cases/model/original-model-task-support";
import type {InAppAssistantCaller} from "../../../application/ports/frontier-assistant";
import type {DesktopHeadlessAuthoringWireGrant} from "../../../adapters/transport/headless-loopback/startDesktopHeadlessLoopback";
import type {ManagedPlanReviewRegistration} from "../security/resolveManagedHeadlessClientPolicy";
import type {ServerHostComposition} from "./composeServerHost";
import {composeInAppHeadlessForward} from "../../shared/composition/composeInAppHeadlessForward";
import {captureOriginalTrainingInvocationRegistration, type OriginalModelInvocationCapture} from "../../shared/composition/originalModelInvocationScope";
import {composeOriginalHeadlessLocalFilePreviewLifetime,
  composeOriginalHeadlessProviderFilePreviewLifetime} from "../../shared/composition/composeOriginalHeadlessReadLifetime";

type ForwardPorts = Parameters<typeof composeInAppHeadlessForward>[0];
type PlanPorts = NonNullable<ForwardPorts["planReview"]>;
type ModelPorts = NonNullable<ForwardPorts["modelTaskControl"]>;
type DataPorts = NonNullable<ForwardPorts["dataPreview"]>;
type Handlers = NonNullable<ReturnType<ServerHostComposition["getManagedHeadlessAgent"]>>;
const unavailable = {ok: false, code: "headless.unavailable"} as const;
const flags = ["allowLocalFileSave", "allowProviderFileSave", "allowLocalDatasetPreparation", "allowDatasetResultSave",
  "allowContextPackGeneration", "allowContextRagGeneration", "allowContextResultSave", "allowContextQuery", "allowModelDownload",
  "allowModelReferenceSave", "allowModelTraining", "allowModelTrainingSave", "allowAssetPlanChanges", "allowAssetDraftChanges",
  "allowAssetDraftTransitions", "allowSystemDesignChanges", "allowSystemBuilds", "allowSystemTests", "allowSystemReleases", "allowSystemOperations",
  "allowModelImageGeneration", "allowModelImageImport", "allowWorkspaceActions"] as const;

/** Internal app actor adaptation only. No OIDC registration/credential is forged
 * and no legacy direct-authoring/conversation/presentation role is combined.
 * Original handlers still check stored policy and exact approvals themselves. */
export function composeManagedFrontierAssistantForward(options: {
  readonly originalModelInvocationCapture?: Pick<OriginalModelInvocationCapture, "retainOriginalInvocation">;
  readonly imageActions?: ForwardPorts["imageActions"];
  readonly getHandlers: () => Handlers | undefined;
  readonly resolveGrant: (caller: InAppAssistantCaller) => Promise<DesktopHeadlessAuthoringWireGrant | undefined>;
  readonly isCurrent: () => boolean;
}) {
  if (!options || types.isProxy(options)) return;
  const imageSelection = Object.getOwnPropertyDescriptor(options, "imageActions");
  if (!imageSelection && "imageActions" in options || imageSelection && (!imageSelection.enumerable || !("value" in imageSelection))) return;
  const sameImageSelection = () => {
    const latest = Object.getOwnPropertyDescriptor(options, "imageActions");
    return imageSelection ? !!latest?.enumerable && "value" in latest && latest.value === imageSelection.value : !latest && !("imageActions" in options);
  };
  const {getHandlers, resolveGrant, isCurrent} = options, handlers = getHandlers();
  const retainPreview = captureOriginalTrainingInvocationRegistration(options);
  if (!handlers || types.isProxy(handlers)) return;
  const plan = handlers.planReview;
  const originals: {owner: object; key: string; method: unknown}[] = [];
  const capture = <T extends object, K extends keyof T>(owner: T | undefined, key: K): T[K] | undefined => {
    if (!owner) return;
    const method = originalModelMethod(owner, key); originals.push({owner, key: String(key), method}); return method;
  };
  const read = capture(handlers, "read"), execute = capture(handlers, "planReview"), runStep = capture(plan, "runStep"),
    cancelBuild = capture(plan, "cancelSystemBuild"), readTest = capture(plan, "readSystemTestTask"), cancelTest = capture(plan, "cancelSystemTest"),
    cancelDownload = capture(plan, "cancelModelDownload"), cancelTraining = capture(plan, "cancelTrainingTask"),
    previewLocal = capture(plan, "previewSelectedFile"), previewProvider = capture(plan, "previewSelectedProviderFile");
  if (!read) return;
  const capabilities = new Map<string, unknown>();
  function flag(name: string) {
    if (!plan || types.isProxy(plan)) return undefined;
    const field = Object.getOwnPropertyDescriptor(plan, name);
    if (field && (!("value" in field) || (name === "allowModelImageGeneration" || name === "allowModelImageImport" || name === "allowWorkspaceActions") && !field.enumerable) ||
        !field && name in plan) throw new Error("Original Managed capability is unavailable.");
    return field?.value;
  }
  for (const name of flags) capabilities.set(name, flag(name));
  const fixed = () => sameImageSelection() && options.getHandlers === getHandlers && options.resolveGrant === resolveGrant && options.isCurrent === isCurrent &&
    getHandlers() === handlers && handlers.planReview === plan && originals.every(({owner, key, method}) =>
      originalModelMethod(owner as Record<string, unknown>, key) === method) && flags.every(name => flag(name) === capabilities.get(name));
  const current = () => {try {return fixed() && Reflect.apply(isCurrent, options, []) === true && fixed();} catch {return false;}};
  const actor = (grant: DesktopHeadlessAuthoringWireGrant) => {
    const active = () => current() && grant.isCurrent?.() === true && grant.isOperationCurrent?.() !== false;
    const registration: ManagedPlanReviewRegistration = Object.freeze({purpose: "plan-review", organizationId: grant.organizationId,
      principalId: grant.principalId, registeredClientId: grant.registeredClientId, isCurrent: active,
      ...(grant.modelSourceRead === true ? {modelSourceRead: true as const} : {})});
    return {registration, active};
  };
  const selectedFlags = Object.fromEntries(flags.filter(name => capabilities.get(name) === true).map(name => [name, true])) as Partial<Record<typeof flags[number], true>>;
  const ports: Parameters<typeof composeInAppHeadlessForward>[0] = {
    ...(imageSelection ? {imageActions: imageSelection.value as ForwardPorts["imageActions"]} : {}),
    async resolveGrant(caller) {if (!current()) return; const result = await Reflect.apply(resolveGrant, options, [caller]); return current() ? result : undefined;},
    async read(request, fresh) {
      if (!current()) return unavailable;
      const grant = await fresh(); if (!grant || !current()) return unavailable;
      const {registration, active} = actor(grant);
      return Reflect.apply(read, handlers, [request, registration, () => active() && grant.isReadCurrent?.() !== false]);
    },
    ...(plan && execute ? {planReview: Object.freeze({hostIncarnationId: handlers.hostIncarnationId,
      ...selectedFlags,
      async execute(...[request, grant]: Parameters<PlanPorts["execute"]>) {
        const {registration, active} = actor(grant); return current() ? Reflect.apply(execute, handlers, [request, registration, active]) : unavailable;
      },
      ...(runStep ? {async runStep(...[request, grant]: Parameters<NonNullable<PlanPorts["runStep"]>>) {const {registration, active} = actor(grant);
        return current() ? Reflect.apply(runStep, plan, [request, registration, active]) : {result: unavailable};}} : {}),
      ...(cancelBuild ? {async cancelSystemBuild(...[request, grant]: Parameters<NonNullable<PlanPorts["cancelSystemBuild"]>>) {const {registration, active} = actor(grant);
        return current() ? Reflect.apply(cancelBuild, plan, [request, registration, active]) : {result: unavailable};}} : {}),
      ...(readTest ? {async readSystemTestTask(...[request, grant]: Parameters<NonNullable<PlanPorts["readSystemTestTask"]>>) {const {registration, active} = actor(grant);
        return current() ? Reflect.apply(readTest, plan, [request, registration, active]) : {result: unavailable};}} : {}),
      ...(cancelTest ? {async cancelSystemTest(...[request, grant]: Parameters<NonNullable<PlanPorts["cancelSystemTest"]>>) {const {registration, active} = actor(grant);
        return current() ? Reflect.apply(cancelTest, plan, [request, registration, active]) : {result: unavailable};}} : {}),
    })} : {}),
    ...(plan && cancelDownload ? {modelTaskControl: Object.freeze({hostIncarnationId: handlers.hostIncarnationId,
      async execute(...[request, grant]: Parameters<ModelPorts["execute"]>) {const {registration, active} = actor(grant);
        return current() ? Reflect.apply(cancelDownload, plan, [request, registration, active]) : unavailable;},
      ...(cancelTraining ? {async executeTraining(...[request, grant]: Parameters<NonNullable<ModelPorts["executeTraining"]>>) {const {registration, active} = actor(grant);
        return current() ? Reflect.apply(cancelTraining, plan, [request, registration, active]) : unavailable;}} : {}),
    })} : {}),
    ...(plan && previewLocal ? {dataPreview: Object.freeze({hostIncarnationId: handlers.hostIncarnationId,
      execute: composeOriginalHeadlessLocalFilePreviewLifetime(retainPreview,
        async (...[request, grant]: Parameters<DataPorts["execute"]>) => {const {registration, active} = actor(grant);
          return current() ? Reflect.apply(previewLocal, plan, [request, registration, active]) : {result: unavailable};}),
      ...(previewProvider ? {executeProvider: composeOriginalHeadlessProviderFilePreviewLifetime(retainPreview,
        async (...[request, grant]: Parameters<NonNullable<DataPorts["executeProvider"]>>) => {const {registration, active} = actor(grant);
          return current() ? Reflect.apply(previewProvider, plan, [request, registration, active]) : {result: unavailable};})} : {}),
    })} : {}),
  };
  return composeInAppHeadlessForward(ports);
}
