import {AsyncLocalStorage, AsyncResource} from "node:async_hooks";
import {randomUUID} from "node:crypto";
import {isHeadlessHostIncarnationId} from "../../../contracts/headless";
import {isOrganizationId} from "../../../contracts/organization";
import {isWorkspaceId} from "../../../contracts/workspace";
import {createContractError, createFailureResult, readStrictPassiveRecord} from "../../../contracts/shared";
import type {ApplicationRequestContext} from "../../../application/ports";
import type {DurableAutomationAdmissionPort, HeadlessAutomationOwner} from "../../../application/ports/headless-automation";
import type {RuntimeTaskRegistryPort, RuntimeDatasetTaskAdmission} from "../../../application/ports/runtime";
import type {WorkspaceRepository} from "../../../application/ports/workspace";
import type {WorkspaceOperationAuthorizationPort} from "../../../application/ports/security";
import {PrepareTrainingDatasetFromArtifactsUseCase, type PrepareTrainingDatasetFromArtifactsUseCaseDependencies,
  type PrepareTrainingDatasetFromArtifactsCommand} from "../../../application/use-cases/prepare-training-dataset-from-artifacts.use-case";
import {captureOriginalDatasetData, originalDatasetMethod} from "../../../application/use-cases/original-dataset-data";
import {originalModelMethod, originalModelPositive, originalModelServiceMethod} from "../../../application/use-cases/model/original-model-task-support";
import {OrdinaryDatasetPreparationAutomation} from "./ordinaryTrainingAutomation";

/** Trusted composition only. No settings, public request or model can mint it. */
export interface OrdinaryDatasetPreparationAdmission {
  readonly admission: DurableAutomationAdmissionPort;
  readonly hostIncarnationId: HeadlessAutomationOwner["hostIncarnationId"];
  readonly registeredClientId: string;
  getAuthoritativeContext(): ApplicationRequestContext | undefined;
  isHostCurrent(): boolean;
}
export interface ComposeOrdinaryDatasetPreparationOptions {
  readonly preparation: PrepareTrainingDatasetFromArtifactsUseCaseDependencies;
  readonly workspaceRepository?: Pick<WorkspaceRepository, "readWorkspace">;
  readonly workspaceAuthorization?: WorkspaceOperationAuthorizationPort;
  readonly readOrdinaryAdmission?: () => OrdinaryDatasetPreparationAdmission | undefined;
}
const unavailable = () => new Error("Original Dataset preparation admission is unavailable.");

/** One shared normal producer. Original task/result/Save controls remain on the
 * application owner; only validated model-backed Start takes a model lane. */
export function composeOrdinaryDatasetPreparation(input: ComposeOrdinaryDatasetPreparationOptions) {
  const dependencies = input.preparation, readConfiguration = input.readOrdinaryAdmission, configuration = readConfiguration?.();
  if (!configuration) {
    const preparation = new PrepareTrainingDatasetFromArtifactsUseCase(dependencies);
    return {preparation, normalPreparation: preparation,
      prepareOriginalHeadlessDataset: preparation.prepareOriginalAdmittedLocalProvidedDatasetInvocation.bind(preparation),
      observeOriginalDatasetSettlement: undefined};
  }
  const runtime = dependencies.runtimeTaskRegistry, workspaces = input.workspaceRepository, authorization = input.workspaceAuthorization,
    admission = configuration.admission, host = configuration.hostIncarnationId, client = configuration.registeredClientId;
  const getContext = originalModelMethod(configuration, "getAuthoritativeContext", unavailable),
    hostCurrent = originalModelMethod(configuration, "isHostCurrent", unavailable),
    prepare = originalDatasetMethod(runtime, "prepareDatasetTask"),
    readWorkspace = workspaces && originalModelServiceMethod(workspaces, "readWorkspace", unavailable),
    authorize = authorization && originalModelServiceMethod(authorization, "authorizeWorkspaceOperation", unavailable);
  if (!getContext || !hostCurrent || !dependencies.taskReconciler || dependencies.originalDatasetPreparation || !readWorkspace || !authorize ||
      !isHeadlessHostIncarnationId(host) || typeof client !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(client)) throw unavailable();
  const current = () => {
    if (input.preparation !== dependencies || input.readOrdinaryAdmission !== readConfiguration || readConfiguration!() !== configuration ||
        dependencies.runtimeTaskRegistry !== runtime || input.workspaceRepository !== workspaces || input.workspaceAuthorization !== authorization ||
        configuration.admission !== admission || configuration.hostIncarnationId !== host || configuration.registeredClientId !== client ||
        originalModelMethod(configuration, "getAuthoritativeContext", unavailable) !== getContext ||
        originalModelMethod(configuration, "isHostCurrent", unavailable) !== hostCurrent ||
        originalDatasetMethod(runtime, "prepareDatasetTask") !== prepare ||
        originalModelServiceMethod(workspaces!, "readWorkspace", unavailable) !== readWorkspace ||
        originalModelServiceMethod(authorization!, "authorizeWorkspaceOperation", unavailable) !== authorize ||
        !originalModelPositive(() => Reflect.apply(hostCurrent, configuration, []))) throw unavailable();
    dependencies.taskReconciler!.assertAccepting();
  };
  const actor = () => {
    current(); const value = captureOriginalDatasetData(Reflect.apply(getContext, configuration, []));
    const row = readStrictPassiveRecord(value, ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"]);
    if (!isOrganizationId(row.organizationId) || typeof row.principalId !== "string" || !row.principalId.trim() || row.principalId.length > 200) throw unavailable();
    return value as Readonly<ApplicationRequestContext>;
  };
  const sameActor = (expected: ApplicationRequestContext) => {
    const actual = actor(); if (actual.organizationId !== expected.organizationId || actual.principalId !== expected.principalId) throw unavailable();
  };
  const publication = (expected: ApplicationRequestContext) => {
    const actual = actor(); for (const key of ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"] as const)
      if (actual[key] !== expected[key]) throw unavailable();
  };
  const allowed = async (context: ApplicationRequestContext) => {
    current(); if (!isWorkspaceId(context.workspaceId)) throw unavailable();
    const workspace = await Reflect.apply(readWorkspace, workspaces, [context.workspaceId]); current();
    if (!workspace || workspace.workspaceId !== context.workspaceId || workspace.organizationId !== context.organizationId || workspace.status !== "active") throw unavailable();
    await Reflect.apply(authorize, authorization, [{workspace, operation: "dataset-preparation.start", requiredScopes: ["artifact:read", "artifact:write"]}]); current();
  };
  const normalActors = new AsyncLocalStorage<Readonly<ApplicationRequestContext>>();
  const bind = <K extends keyof RuntimeTaskRegistryPort>(key: K) => {
    const method = originalModelServiceMethod(runtime, key, unavailable); if (!method) throw unavailable(); return method.bind(runtime) as RuntimeTaskRegistryPort[K];
  };
  const tasks: RuntimeTaskRegistryPort = {startTask: bind("startTask"), getTaskStatus: bind("getTaskStatus"), cancelTask: bind("cancelTask"), listTasks: bind("listTasks"),
    async prepareDatasetTask(request, business) {
      current(); const expected = normalActors.getStore(); if (!expected || !prepare) throw unavailable(); sameActor(expected);
      const assertCurrent = originalModelServiceMethod(business, "assertCurrent", unavailable), assertAllowed = originalModelServiceMethod(business, "assertAllowed", unavailable);
      if (!assertCurrent || !assertAllowed) throw unavailable();
      const fence: RuntimeDatasetTaskAdmission = Object.freeze({assertCurrent() {sameActor(expected); Reflect.apply(assertCurrent, business, []); sameActor(expected);},
        async assertAllowed() {sameActor(expected); await Reflect.apply(assertAllowed, business, []); sameActor(expected);}});
      // Retain a returned original even after withdrawal; its native fence and
      // consumer alone determine unused release or physical retirement.
      return Reflect.apply(prepare, runtime, [request, fence]);
    }};
  if (!prepare) tasks.prepareDatasetTask = undefined;
  const preparation = new PrepareTrainingDatasetFromArtifactsUseCase({...dependencies, runtimeTaskRegistry: tasks, originalDatasetPreparation: {
    async prepareAdmission(_command, context) {
      const expected = normalActors.getStore(); if (!expected) throw unavailable(); sameActor(expected);
      return Object.freeze({assertCurrent: AsyncResource.bind(() => sameActor(expected)), assertAllowed: AsyncResource.bind(async () => {
        sameActor(expected); await allowed(context); sameActor(expected);
      })});
    },
  }});
  const originalStart = originalModelServiceMethod(preparation, "prepareOriginalStartInvocation", unavailable), automation = new OrdinaryDatasetPreparationAutomation(admission);
  const normalPreparation = Object.freeze({
    async startPrepareTrainingDataset(raw: PrepareTrainingDatasetFromArtifactsCommand, rawContext?: ApplicationRequestContext) {
      let context: ApplicationRequestContext | undefined;
      try {
        const command = captureOriginalDatasetData(raw), supplied = captureOriginalDatasetData(rawContext ?? {}), authoritative = actor();
        readStrictPassiveRecord(supplied, ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"]);
        for (const key of ["organizationId", "principalId", "workspaceId"] as const)
          if (supplied[key] !== undefined && authoritative[key] !== undefined && supplied[key] !== authoritative[key]) throw unavailable();
        context = Object.freeze({...supplied, ...authoritative}); if (!isWorkspaceId(context.workspaceId)) throw unavailable();
        if (!originalStart || originalModelServiceMethod(preparation, "prepareOriginalStartInvocation", unavailable) !== originalStart) throw unavailable();
        const original = Reflect.apply(originalStart, preparation, [command, context]) as ReturnType<PrepareTrainingDatasetFromArtifactsUseCase["prepareOriginalStartInvocation"]>;
        if (!original || typeof original.usesModel !== "boolean") throw unavailable();
        await allowed(context); publication(authoritative);
        if (!original.usesModel) {
          const result = await original.invoke(); await allowed(context); publication(authoritative); return result;
        }
        const invoke = original.invoke, observe = original.isSettled;
        const invocation = Object.freeze({invoke: AsyncResource.bind(() => normalActors.run(authoritative, () => Reflect.apply(invoke, original, []))),
          isSettled: () => Reflect.apply(observe, original, [])});
        const owner: HeadlessAutomationOwner = Object.freeze({hostIncarnationId: host, registeredClientId: client, organizationId: context.organizationId!,
          principalId: context.principalId!, workspaceId: context.workspaceId, automationId: randomUUID(), isCurrent: () => {try {sameActor(authoritative); return true;} catch {return false;}}});
        const selected = context;
        return await automation.start(owner, invocation, async outcome => {
          await allowed(selected); publication(authoritative); if (outcome.kind === "failed") throw unavailable(); return outcome.acknowledgement;
        });
      } catch {return createFailureResult(createContractError("unavailable", "Dataset preparation could not be admitted safely."), context);}
    },
    readPrepareTrainingDataset: preparation.readPrepareTrainingDataset.bind(preparation),
    cancelPrepareTrainingDataset: preparation.cancelPrepareTrainingDataset.bind(preparation),
    readPreparedDatasetQualityReviewPage: preparation.readPreparedDatasetQualityReviewPage.bind(preparation),
    approvePreparedTrainingDataset: preparation.approvePreparedTrainingDataset.bind(preparation),
    startAdmittedLocalProvidedDataset: preparation.startAdmittedLocalProvidedDataset.bind(preparation),
    readAdmittedLocalDatasetStatus: preparation.readAdmittedLocalDatasetStatus.bind(preparation),
    peekAdmittedLocalDatasetReview: preparation.peekAdmittedLocalDatasetReview.bind(preparation),
    saveAdmittedLocalProvidedDataset: preparation.saveAdmittedLocalProvidedDataset.bind(preparation),
  });
  const originalHeadless = originalModelServiceMethod(preparation, "prepareOriginalAdmittedLocalProvidedDatasetInvocation", unavailable);
  const prepareOriginalHeadlessDataset: PrepareTrainingDatasetFromArtifactsUseCase["prepareOriginalAdmittedLocalProvidedDatasetInvocation"] =
    (command, context, admission) => {
      // The private admitted call reuses the original producer but does not
      // acquire a second normal lane beneath the chat owner's reservation.
      try {
        const authoritative = actor(), selected = captureOriginalDatasetData(context);
        for (const key of ["organizationId", "principalId", "workspaceId"] as const)
          if (authoritative[key] !== undefined && selected[key] !== authoritative[key]) return;
        if (originalModelServiceMethod(preparation, "prepareOriginalAdmittedLocalProvidedDatasetInvocation", unavailable) !== originalHeadless) return;
        const original = Reflect.apply(originalHeadless, preparation, [command, selected, admission]) as
          ReturnType<PrepareTrainingDatasetFromArtifactsUseCase["prepareOriginalAdmittedLocalProvidedDatasetInvocation"]>;
        if (!original) return;
        const invoke = originalModelServiceMethod(original, "invoke", unavailable), observe = originalModelServiceMethod(original, "isSettled", unavailable);
        let used = false, closed = false, entered = false;
        return Object.freeze({invoke: AsyncResource.bind(() => normalActors.run(authoritative, async () => {
          if (used) throw unavailable(); used = true;
          try {
            sameActor(authoritative);
            if (originalModelServiceMethod(original, "invoke", unavailable) !== invoke) throw unavailable();
            entered = true;
            return await Reflect.apply(invoke, original, []);
          } finally {closed = true;}
        })), async isSettled() {
          if (!used || !closed) return false;
          if (!entered) return true; // This known inert app source was never invoked.
          if (originalModelServiceMethod(original, "isSettled", unavailable) !== observe) return false;
          return await Reflect.apply(observe, original, []);
        }});
      } catch {return;}
    };
  return {preparation, normalPreparation, prepareOriginalHeadlessDataset,
    observeOriginalDatasetSettlement: automation.observeOriginalSettlement.bind(automation)};
}
