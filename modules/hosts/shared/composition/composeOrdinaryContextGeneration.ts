import {AsyncLocalStorage, AsyncResource} from "node:async_hooks";
import {randomUUID} from "node:crypto";
import {isHeadlessHostIncarnationId} from "../../../contracts/headless";
import {isOrganizationId} from "../../../contracts/organization";
import {isWorkspaceId} from "../../../contracts/workspace";
import {createContractError, createFailureResult} from "../../../contracts/shared";
import type {ApplicationRequestContext} from "../../../application/ports";
import type {DurableAutomationAdmissionPort, HeadlessAutomationOwner} from "../../../application/ports/headless-automation";
import type {RuntimeTaskRegistryPort, RuntimeContextTaskAdmission} from "../../../application/ports/runtime";
import {ContextGenerationUseCase, type ContextGenerationUseCaseDependencies} from "../../../application/use-cases/context-management/context-generation.use-case";
import type {RegisteredArtifactDeletePort} from "../../../application/use-cases/context-management/context-browser.use-cases";
import {ContextManagementCommandUseCase} from "../../../application/use-cases/context-management/context-management-command.use-case";
import {captureOriginalContextRequest} from "../../../application/use-cases/context-management/original-context-generation-input";
import {originalModelMethod, originalModelPositive, originalModelServiceMethod} from "../../../application/use-cases/model/original-model-task-support";
import {createPythonContextArtifactRuntimeAdapter} from "../../../adapters/runtime/python";
import {OrdinaryContextGenerationAutomation} from "./ordinaryTrainingAutomation";
import {composeOrdinaryContextBrowser} from "./composeOrdinaryContextBrowser";

/** Trusted host capabilities, never settings, transport or model-supplied data. */
export interface OrdinaryContextGenerationAdmission {
  readonly admission: DurableAutomationAdmissionPort;
  readonly hostIncarnationId: HeadlessAutomationOwner["hostIncarnationId"];
  readonly registeredClientId: string;
  getAuthoritativeContext(): ApplicationRequestContext | undefined;
  isHostCurrent(): boolean;
}
export interface ComposeOrdinaryContextGenerationOptions {
  readonly generation: ContextGenerationUseCaseDependencies & {
    readonly taskReconciler: NonNullable<ContextGenerationUseCaseDependencies["taskReconciler"]>;
  };
  readonly deleteArtifact: RegisteredArtifactDeletePort;
  readonly readOrdinaryAdmission?: () => OrdinaryContextGenerationAdmission | undefined;
  readonly readOrdinaryOperationAdmission?: () => OrdinaryContextGenerationAdmission | undefined;
}
const unavailable = () => new Error("Original Context admission is unavailable.");

/** Shared normal composition. Raw generation remains the private headless/result
 * owner; normal commands and rebuild use the same admitted start binding. */
export function composeOrdinaryContextGeneration(input: ComposeOrdinaryContextGenerationOptions) {
  const dependencies = input.generation, runtime = dependencies.runtimeTaskRegistry;
  const readConfiguration = input.readOrdinaryAdmission;
  const configuration = readConfiguration?.();
  const workspaces = dependencies.workspaceRepository, authorization = dependencies.workspaceAuthorization;
  const host = configuration?.hostIncarnationId, client = configuration?.registeredClientId, admission = configuration?.admission;
  const getContext = configuration && originalModelMethod(configuration, "getAuthoritativeContext", unavailable);
  const isHostCurrent = configuration && originalModelMethod(configuration, "isHostCurrent", unavailable);
  const prepare = configuration && originalModelMethod(runtime, "prepareContextTask", unavailable);
  const readWorkspace = configuration && workspaces && originalModelServiceMethod(workspaces, "readWorkspace", unavailable);
  const authorize = configuration && authorization && originalModelServiceMethod(authorization, "authorizeWorkspaceOperation", unavailable);
  if (configuration && (!readConfiguration || !getContext || !isHostCurrent || !workspaces || !authorization ||
      !isHeadlessHostIncarnationId(host) || typeof client !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(client))) throw unavailable();
  const current = () => {
    if (!configuration || input.generation !== dependencies || dependencies.runtimeTaskRegistry !== runtime ||
        dependencies.workspaceRepository !== workspaces || dependencies.workspaceAuthorization !== authorization ||
        input.readOrdinaryAdmission !== readConfiguration || readConfiguration!() !== configuration ||
        configuration.admission !== admission || configuration.hostIncarnationId !== host || configuration.registeredClientId !== client ||
        originalModelMethod(configuration, "getAuthoritativeContext", unavailable) !== getContext ||
        originalModelMethod(configuration, "isHostCurrent", unavailable) !== isHostCurrent ||
        !originalModelPositive(() => Reflect.apply(isHostCurrent!, configuration, [])) ||
        originalModelMethod(runtime, "prepareContextTask", unavailable) !== prepare ||
        originalModelServiceMethod(workspaces!, "readWorkspace", unavailable) !== readWorkspace ||
        originalModelServiceMethod(authorization!, "authorizeWorkspaceOperation", unavailable) !== authorize) throw unavailable();
    dependencies.taskReconciler?.assertAccepting();
  };
  const actor = () => {
    current();
    const context = captureOriginalContextRequest(Reflect.apply(getContext!, configuration, []));
    if (!context || !isOrganizationId(context.organizationId) || typeof context.principalId !== "string" || !context.principalId.trim())
      throw unavailable();
    return context;
  };
  const normalActors = new AsyncLocalStorage<Readonly<ApplicationRequestContext>>();
  const sameActor = (expected: ApplicationRequestContext) => {
    const actual = actor();
    return actual.organizationId === expected.organizationId && actual.principalId === expected.principalId;
  };
  const publication = (expected: ApplicationRequestContext) => {
    const actual = actor();
    for (const key of ["organizationId", "principalId", "requestId", "correlationId", "workspaceId"] as const)
      if (actual[key] !== expected[key]) throw unavailable();
  };
  const allowed = async (context: ApplicationRequestContext) => {
    current();
    const workspace = await Reflect.apply(readWorkspace!, workspaces, [context.workspaceId]);
    current();
    if (!workspace || workspace.workspaceId !== context.workspaceId || workspace.organizationId !== context.organizationId ||
        workspace.status !== "active") throw unavailable();
    await Reflect.apply(authorize!, authorization, [{workspace, operation: "context.generate", requiredScopes: ["artifact:read"]}]);
    current();
  };
  const automation = configuration ? new OrdinaryContextGenerationAutomation(admission!) : undefined;
  let tasks = runtime;
  if (configuration) {
    // Keep exact original receivers for every fixed port. Only normal Context
    // preparation gains the additional private host/configuration fence.
    const bind = <K extends keyof RuntimeTaskRegistryPort>(key: K) => {
      const method = originalModelServiceMethod(runtime, key, unavailable); return method.bind(runtime) as RuntimeTaskRegistryPort[K];
    };
    tasks = {startTask: bind("startTask"), getTaskStatus: bind("getTaskStatus"), cancelTask: bind("cancelTask"), listTasks: bind("listTasks"),
      async prepareContextTask(request, business) {
        current(); if (!prepare) return undefined;
        const originalActor = normalActors.getStore();
        if (!originalActor) throw unavailable();
        // Only this private original-start frame can take known non-entry.
        // Its one-use application invocation requires native preparation, so
        // undefined closes unused staging instead of allowing legacy fallback.
        if (!sameActor(originalActor)) return undefined;
        const nativeCurrent = () => {if (!sameActor(originalActor)) throw unavailable();};
        const assertCurrent = originalModelServiceMethod(business, "assertCurrent", unavailable),
          assertAllowed = originalModelServiceMethod(business, "assertAllowed", unavailable);
        const fence: RuntimeContextTaskAdmission = Object.freeze({assertCurrent() {
          nativeCurrent(); Reflect.apply(assertCurrent, business, []); nativeCurrent();
        }, async assertAllowed() {
          nativeCurrent(); await Reflect.apply(assertAllowed, business, []); nativeCurrent();
        }});
        // Return the original handle even after a concurrent withdrawal. Its
        // native Start fence refuses entry; the owning consumer must retain
        // the handle to prove unused release or physical cleanup.
        return Reflect.apply(prepare, runtime, [request, fence]);
      }};
    for (const key of ["prepareContextTaskWithoutInstalling", "startTaskWithoutInstalling"] as const) {
      const method = originalModelMethod(runtime, key, unavailable);
      if (method) Object.defineProperty(tasks, key, {value: method.bind(runtime), enumerable: true});
    }
  }
  const generation = new ContextGenerationUseCase({...dependencies, runtimeTaskRegistry: tasks});
  const startOriginal = originalModelServiceMethod(generation, "prepareOriginalStartInvocation", unavailable);
  const normalGeneration = automation ? Object.freeze({
    async start(command: Parameters<ContextGenerationUseCase["start"]>[0], raw?: ApplicationRequestContext) {
      let context: ApplicationRequestContext | undefined;
      try {
        const request = captureOriginalContextRequest(raw), authoritative = actor();
        for (const key of ["organizationId", "principalId", "workspaceId"] as const)
          if (authoritative[key] !== undefined && request?.[key] !== undefined && request[key] !== authoritative[key]) throw unavailable();
        context = Object.freeze({...request, ...authoritative});
        if (!isWorkspaceId(context.workspaceId) || !prepare ||
            originalModelServiceMethod(generation, "prepareOriginalStartInvocation", unavailable) !== startOriginal) throw unavailable();
        const invocation = Reflect.apply(startOriginal, generation, [command, context]) as ReturnType<ContextGenerationUseCase["prepareOriginalStartInvocation"]>;
        if (!invocation) throw unavailable();
        // Preserve the actual accepted async request context through admission,
        // original dispatch and outward authorization. Observation is cache-only.
        const invoke = invocation.invoke;
        const original = Object.freeze({invoke: AsyncResource.bind(() => normalActors.run(authoritative,
          () => Reflect.apply(invoke, invocation, []))),
          isSettled: invocation.isSettled.bind(invocation)});
        await allowed(context); publication(authoritative);
        const owner: HeadlessAutomationOwner = Object.freeze({hostIncarnationId: host!, registeredClientId: client!,
          organizationId: context.organizationId!, principalId: context.principalId!, workspaceId: context.workspaceId,
          automationId: randomUUID(), isCurrent: () => {try {return sameActor(authoritative);} catch {return false;}}});
        const selected = context;
        return await automation.start(owner, original, async outcome => {
          await allowed(selected); publication(authoritative);
          if (outcome.kind === "failed") throw unavailable();
          return outcome.acknowledgement;
        });
      } catch {return createFailureResult(createContractError("unavailable", "Context generation could not be admitted safely."), context);}
    }, read: generation.read.bind(generation), save: generation.save.bind(generation),
    discard: generation.discard.bind(generation), cancel: generation.cancel.bind(generation),
  }) : generation;
  const {browser, normalBrowser, observeOriginalContextOperationSettlement} = composeOrdinaryContextBrowser({dependencies: {embeddingModels: dependencies.embeddingModels,
    isAcceptingQueries: () => {dependencies.taskReconciler.assertAccepting(); return true;},
    catalog: dependencies.artifactCatalog, storageBindings: dependencies.storageBindings, storage: dependencies.storage,
    runtime: createPythonContextArtifactRuntimeAdapter(runtime, dependencies.taskReconciler), generation: normalGeneration,
    deleteArtifact: input.deleteArtifact, workspaceRepository: workspaces, workspaceAuthorization: authorization},
    runtime, reconciler: dependencies.taskReconciler, readOrdinaryOperationAdmission: input.readOrdinaryOperationAdmission,
    generationAdmission: configuration, readOrdinaryGenerationAdmission: readConfiguration});
  const contextManagement = new ContextManagementCommandUseCase({generation: normalGeneration, browser: normalBrowser,
    runtimeTaskRegistry: runtime, workspaceRepository: workspaces, workspaceAuthorization: authorization});
  return {generation, browser, contextManagement, observeOriginalContextSettlement: automation?.observeOriginalSettlement.bind(automation),
    observeOriginalContextOperationSettlement};
}
