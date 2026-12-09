import {AsyncResource} from "node:async_hooks";
import {randomUUID} from "node:crypto";
import {isOrganizationId} from "../../../contracts/organization";
import {isWorkspaceId} from "../../../contracts/workspace";
import {isHeadlessHostIncarnationId} from "../../../contracts/headless";
import {snapshotBoundedImageGenerationRequest, type ImageGenerationRequest} from "../../../contracts/image-generation";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import type {ApplicationRequestContext} from "../../../application/ports";
import type {DurableAutomationAdmissionPort, HeadlessAutomationOwner} from "../../../application/ports/headless-automation";
import type {RuntimeImageTaskAdmission} from "../../../application/ports/runtime";
import {GenerateImageUseCase} from "../../../application/use-cases/image-generation/generate-image.use-case";
import {captureOriginalModelData, originalModelMethod, originalModelPositive, originalModelServiceMethod} from "../../../application/use-cases/model/original-model-task-support";
import {OrdinaryImageGenerationAutomation} from "./ordinaryTrainingAutomation";

/** Trusted construction-time capabilities. Never deserialize from settings,
 * a model response or a public image request. */
export interface OrdinaryImageGenerationAdmission {
  readonly admission: DurableAutomationAdmissionPort;
  readonly hostIncarnationId: HeadlessAutomationOwner["hostIncarnationId"];
  readonly registeredClientId: string;
  getAuthoritativeContext(): ApplicationRequestContext | undefined;
  isHostCurrent(): boolean;
}
export interface ComposeOrdinaryImageGenerationOptions {
  readonly generation: ConstructorParameters<typeof GenerateImageUseCase>[0];
  readonly readOrdinaryAdmission?: () => OrdinaryImageGenerationAdmission | undefined;
}
const unavailable = () => new Error("Original image generation admission is unavailable.");

/** One shared normal Start boundary. Existing task controls keep their original
 * read/write authority; they do not acquire another model-automation lane. */
export function composeOrdinaryImageGeneration(input: ComposeOrdinaryImageGenerationOptions) {
  const dependencies = input.generation, generation = new GenerateImageUseCase(dependencies);
  const readConfiguration = input.readOrdinaryAdmission, configuration = readConfiguration?.();
  if (!configuration) return {generation, normalGeneration: generation, observeOriginalImageSettlement: undefined};
  const admission = configuration.admission, host = configuration.hostIncarnationId, client = configuration.registeredClientId;
  const getContext = originalModelMethod(configuration, "getAuthoritativeContext", unavailable),
    hostCurrent = originalModelMethod(configuration, "isHostCurrent", unavailable),
    originalStart = originalModelServiceMethod(generation, "prepareOriginalImageGenerationInvocation", unavailable),
    canStart = originalModelServiceMethod(dependencies.taskAuthority, "assertCanStart", unavailable);
  if (!getContext || !hostCurrent || !dependencies.taskReconciler || !isHeadlessHostIncarnationId(host) || typeof client !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(client)) throw unavailable();
  const current = () => {
    if (input.generation !== dependencies || input.readOrdinaryAdmission !== readConfiguration || readConfiguration!() !== configuration ||
        configuration.admission !== admission || configuration.hostIncarnationId !== host || configuration.registeredClientId !== client ||
        originalModelMethod(configuration, "getAuthoritativeContext", unavailable) !== getContext ||
        originalModelMethod(configuration, "isHostCurrent", unavailable) !== hostCurrent ||
        originalModelServiceMethod(generation, "prepareOriginalImageGenerationInvocation", unavailable) !== originalStart ||
        originalModelServiceMethod(dependencies.taskAuthority, "assertCanStart", unavailable) !== canStart ||
        !originalModelPositive(() => Reflect.apply(hostCurrent, configuration, []))) throw unavailable();
  };
  const actor = () => {
    current();
    const value = captureOriginalModelData(Reflect.apply(getContext, configuration, []), unavailable);
    const row = readStrictPassiveRecord(value, ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"]);
    if (!isOrganizationId(row.organizationId) || typeof row.principalId !== "string" || !row.principalId.trim() || row.principalId.length > 200) throw unavailable();
    return row as Readonly<ApplicationRequestContext>;
  };
  const sameActor = (expected: ApplicationRequestContext, publication = false) => {
    const actual = actor();
    for (const key of ["organizationId", "principalId", "workspaceId", ...(publication ? ["requestId", "correlationId"] as const : [])] as const)
      if (actual[key] !== expected[key]) throw unavailable();
  };
  const automation = new OrdinaryImageGenerationAutomation(admission);
  const normalGeneration = Object.freeze({
    async startImageGeneration(raw: ImageGenerationRequest, rawContext?: ApplicationRequestContext) {
      const request = snapshotBoundedImageGenerationRequest(raw), authoritative = actor();
      const supplied = rawContext === undefined ? {} : captureOriginalModelData(rawContext, unavailable);
      readStrictPassiveRecord(supplied, ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"]);
      for (const key of ["organizationId", "principalId", "workspaceId"] as const)
        if (supplied[key] !== undefined && authoritative[key] !== undefined && supplied[key] !== authoritative[key]) throw unavailable();
      const context = Object.freeze({...supplied, ...authoritative});
      if (!isWorkspaceId(context.workspaceId)) throw unavailable();
      const allowed = async () => {
        sameActor(authoritative); await Reflect.apply(canStart, dependencies.taskAuthority, [context.workspaceId]); sameActor(authoritative);
      };
      // The application supplies the authoritative workspace write check at
      // each handoff. This extra fence carries actor lineage without a second
      // identical database authorization in every native admission callback.
      const permission: RuntimeImageTaskAdmission = Object.freeze({assertCurrent() {sameActor(authoritative);}, async assertAllowed() {sameActor(authoritative);}});
      const original = Reflect.apply(originalStart, generation, [request, context, permission]) as ReturnType<GenerateImageUseCase["prepareOriginalImageGenerationInvocation"]>;
      if (!original) throw unavailable();
      const invoke = original.invoke, observe = original.isSettled;
      const invocation = Object.freeze({invoke: AsyncResource.bind(() => {
        if (originalModelMethod(original, "invoke", unavailable) !== invoke) throw unavailable();
        return Reflect.apply(invoke, original, []);
      }), async isSettled() {
        if (originalModelMethod(original, "isSettled", unavailable) !== observe) throw unavailable();
        return Reflect.apply(observe, original, []);
      }});
      await allowed(); sameActor(authoritative, true);
      const owner: HeadlessAutomationOwner = Object.freeze({hostIncarnationId: host, registeredClientId: client,
        organizationId: context.organizationId!, principalId: context.principalId!, workspaceId: context.workspaceId,
        automationId: randomUUID(), isCurrent: () => {try {sameActor(authoritative);return true;} catch {return false;}}});
      return automation.start(owner, invocation, async outcome => {
        await allowed(); sameActor(authoritative, true);
        if (outcome.kind === "failed") throw unavailable();
        if (outcome.acknowledgement.metadata?.workspaceId !== undefined && outcome.acknowledgement.metadata.workspaceId !== context.workspaceId) throw unavailable();
        return outcome.acknowledgement;
      });
    },
    readImageGeneration: generation.readImageGeneration.bind(generation),
    cancelImageGeneration: generation.cancelImageGeneration.bind(generation),
  });
  return {generation, normalGeneration, observeOriginalImageSettlement: automation.observeOriginalSettlement.bind(automation)};
}
