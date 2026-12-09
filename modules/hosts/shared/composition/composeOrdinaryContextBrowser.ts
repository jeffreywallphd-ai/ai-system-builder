import {AsyncLocalStorage, AsyncResource} from "node:async_hooks";
import {randomUUID} from "node:crypto";
import {types} from "node:util";
import {CONTEXT_GENERATION_LIMITS, type ContextBrowserDetail, type ContextConversionReadiness,
  type ContextRetrievalResult} from "../../../contracts/context-management";
import {isHeadlessHostIncarnationId} from "../../../contracts/headless";
import {isOrganizationId} from "../../../contracts/organization";
import {isWorkspaceId} from "../../../contracts/workspace";
import {TaskType} from "../../../contracts/runtime";
import {createContractError, createFailureResult, readStrictPassiveRecord, type ContractResult} from "../../../contracts/shared";
import type {ApplicationRequestContext} from "../../../application/ports";
import type {HeadlessAutomationOwner} from "../../../application/ports/headless-automation";
import type {RuntimeContextTaskAdmission, RuntimeTaskRegistryPort} from "../../../application/ports/runtime";
import {ContextBrowserUseCases, createContextRebuildCommand, type ContextBrowserUseCasesDependencies} from "../../../application/use-cases/context-management/context-browser.use-cases";
import {OriginalContextBrowserInvocations} from "../../../application/use-cases/context-management/original-context-browser-invocation";
import {captureOriginalContextRequest} from "../../../application/use-cases/context-management/original-context-generation-input";
import {originalModelMethod, originalModelPositive, originalModelServiceMethod} from "../../../application/use-cases/model/original-model-task-support";
import {createPythonContextArtifactRuntimeAdapter} from "../../../adapters/runtime/python";
import type {OwnedTaskReconcilerService} from "../../../application/services/runtime/owned-task-reconciler.service";
import type {OrdinaryContextGenerationAdmission} from "./composeOrdinaryContextGeneration";
import {OrdinaryContextOperationAutomation} from "./ordinaryTrainingAutomation";

const unavailable = () => new Error("Original Context operation admission is unavailable.");
type Value = ContextConversionReadiness | ContextBrowserDetail | ContextRetrievalResult;
type Operation = "inspect-source" | "inspect-artifact" | "query";
const policyOperation = {"inspect-source": "context.source.inspect", "inspect-artifact": "context.browser.detail", query: "context.browser.query"} as const;
type Frame = {readonly operation: Operation; readonly context: ApplicationRequestContext; readonly actor: ApplicationRequestContext};

/** Context replies can contain 32 existing 64,000-character topic summaries.
 * Detach passive data within that profile, without generic Model's 2 KiB cap.
 * The original browser/runtime still validates the actual result semantics. */
function captureResponse(raw: unknown): ContractResult<Value> {
  let nodes = 0, characters = 0;
  const ancestors = new Set<object>();
  const copy = (value: unknown, depth: number): any => {
    if (++nodes > 8192 || depth > 12) throw unavailable();
    if (value === undefined || value === null || typeof value === "boolean") return value;
    if (typeof value === "number") {if (!Number.isFinite(value)) throw unavailable(); return value;}
    if (typeof value === "string") {
      characters += value.length;
      if (value.length > CONTEXT_GENERATION_LIMITS.maximumModelOutputCharacters || characters >
          CONTEXT_GENERATION_LIMITS.maximumTopicCount * CONTEXT_GENERATION_LIMITS.maximumModelOutputCharacters * 2) throw unavailable();
      return value;
    }
    if (!value || typeof value !== "object" || types.isProxy(value) || ancestors.has(value)) throw unavailable();
    const array = Array.isArray(value), prototype = Object.getPrototypeOf(value), keys = Reflect.ownKeys(value);
    if (array ? prototype !== Array.prototype || value.length > 1024 || keys.length !== value.length + 1
      : prototype !== Object.prototype && prototype !== null || keys.length > 128) throw unavailable();
    ancestors.add(value);
    try {
      const result: any = array ? [] : {};
      for (const key of array ? Array.from({length: value.length}, (_, index) => String(index)) : keys) {
        if (typeof key !== "string" || key.length > 80 || ["__proto__", "constructor", "prototype"].includes(key)) throw unavailable();
        const property = Object.getOwnPropertyDescriptor(value, key);
        if (!property || !("value" in property) || !property.enumerable) throw unavailable();
        result[key] = copy(property.value, depth + 1);
      }
      return Object.freeze(result);
    } finally {ancestors.delete(value);}
  };
  const captured = copy(raw, 0);
  const row = readStrictPassiveRecord(captured, ["ok", "value", "error", "requestId", "correlationId"]);
  for (const key of ["requestId", "correlationId"]) if (row[key] !== undefined &&
      (typeof row[key] !== "string" || !(row[key] as string).trim())) throw unavailable();
  if (row.ok === true && !("error" in row)) {
    if (!row.value || typeof row.value !== "object" || Array.isArray(row.value)) throw unavailable();
  } else if (row.ok === false && !("value" in row)) {
    const error = readStrictPassiveRecord(row.error, ["code", "message", "details", "requestId", "correlationId"]);
    if (typeof error.code !== "string" || typeof error.message !== "string" || !error.message.trim()) throw unavailable();
  } else throw unavailable();
  return captured;
}

/** Optional private normal command binding. The raw browser keeps the original
 * installed-only query state; no transport can select or supply this capability. */
export function composeOrdinaryContextBrowser(input: {
  readonly dependencies: ContextBrowserUseCasesDependencies;
  readonly runtime: RuntimeTaskRegistryPort;
  readonly reconciler: OwnedTaskReconcilerService;
  readonly readOrdinaryOperationAdmission?: () => OrdinaryContextGenerationAdmission | undefined;
  /** Actual selection captured by the generation composer, never a late option. */
  readonly generationAdmission?: OrdinaryContextGenerationAdmission;
  readonly readOrdinaryGenerationAdmission?: () => OrdinaryContextGenerationAdmission | undefined;
}) {
  const dependencies = input.dependencies, runtime = input.runtime, reconciler = input.reconciler;
  const browser = new ContextBrowserUseCases(dependencies);
  const readConfiguration = input.readOrdinaryOperationAdmission, configuration = readConfiguration?.();
  if (!configuration) return {browser, normalBrowser: browser, observeOriginalContextOperationSettlement: undefined};
  const generationAdmission = input.generationAdmission, readGenerationAdmission = input.readOrdinaryGenerationAdmission;
  const workspaceRepository = dependencies.workspaceRepository, authorization = dependencies.workspaceAuthorization;
  const host = configuration.hostIncarnationId, client = configuration.registeredClientId, admission = configuration.admission;
  const getContext = originalModelMethod(configuration, "getAuthoritativeContext", unavailable),
    isHostCurrent = originalModelMethod(configuration, "isHostCurrent", unavailable),
    prepare = originalModelMethod(runtime, "prepareContextTask", unavailable);
  if (!workspaceRepository || !authorization || !getContext || !isHostCurrent || !isHeadlessHostIncarnationId(host) ||
      typeof client !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(client)) throw unavailable();
  const readWorkspace = originalModelServiceMethod(workspaceRepository, "readWorkspace", unavailable),
    authorize = originalModelServiceMethod(authorization, "authorizeWorkspaceOperation", unavailable);
  const current = () => {
    if (input.dependencies !== dependencies || input.runtime !== runtime || input.reconciler !== reconciler ||
        input.readOrdinaryOperationAdmission !== readConfiguration || readConfiguration!() !== configuration ||
        configuration.admission !== admission || configuration.hostIncarnationId !== host || configuration.registeredClientId !== client ||
        dependencies.workspaceRepository !== workspaceRepository || dependencies.workspaceAuthorization !== authorization ||
        originalModelMethod(configuration, "getAuthoritativeContext", unavailable) !== getContext ||
        originalModelMethod(configuration, "isHostCurrent", unavailable) !== isHostCurrent ||
        !originalModelPositive(() => Reflect.apply(isHostCurrent, configuration, [])) ||
        originalModelMethod(runtime, "prepareContextTask", unavailable) !== prepare ||
        originalModelServiceMethod(workspaceRepository, "readWorkspace", unavailable) !== readWorkspace ||
        originalModelServiceMethod(authorization, "authorizeWorkspaceOperation", unavailable) !== authorize) throw unavailable();
    reconciler.assertAccepting();
  };
  const actor = () => {
    current(); const context = captureOriginalContextRequest(Reflect.apply(getContext, configuration, []));
    if (!context || !isOrganizationId(context.organizationId) || typeof context.principalId !== "string" || !context.principalId.trim()) throw unavailable();
    return context;
  };
  const sameActor = (expected: ApplicationRequestContext) => {
    const actual = actor();
    for (const key of ["organizationId", "principalId", "workspaceId"] as const) if (actual[key] !== expected[key]) throw unavailable();
  };
  const publication = (expected: ApplicationRequestContext) => {
    sameActor(expected); const actual = actor();
    for (const key of ["requestId", "correlationId"] as const) if (actual[key] !== expected[key]) throw unavailable();
  };
  const allowed = async (frame: Frame) => {
    sameActor(frame.actor);
    const workspace = await Reflect.apply(readWorkspace, workspaceRepository, [frame.context.workspaceId]);
    sameActor(frame.actor);
    if (!workspace || workspace.workspaceId !== frame.context.workspaceId || workspace.organizationId !== frame.context.organizationId ||
        workspace.status !== "active") throw unavailable();
    await Reflect.apply(authorize, authorization, [{workspace, operation: policyOperation[frame.operation], requiredScopes: ["artifact:read"]}]);
    sameActor(frame.actor);
  };
  const frames = new AsyncLocalStorage<Frame>();
  const bind = <K extends keyof RuntimeTaskRegistryPort>(key: K) =>
    originalModelServiceMethod(runtime, key, unavailable).bind(runtime) as RuntimeTaskRegistryPort[K];
  const tasks: RuntimeTaskRegistryPort = {startTask: bind("startTask"), getTaskStatus: bind("getTaskStatus"),
    cancelTask: bind("cancelTask"), listTasks: bind("listTasks"), async prepareContextTask(request, business) {
      const frame = frames.getStore();
      // These local refusals precede the original preparer. Literal undefined
      // is known non-entry; an original throw/unknown return is never converted.
      try {
        const payload = readStrictPassiveRecord(request.payload, ["workspaceId", "operation", "artifactId", "localPath", "mediaType", "digest",
          "sizeBytes", "originalName", "chunking", "sourceInformation", "sourceChecks", "query", "maximumResults", "embeddingDevice", "runtime"]);
        if (!frame || !prepare || request.taskType !== TaskType.CONTEXT_RETRIEVAL || request.workspaceId !== frame.context.workspaceId ||
            payload.operation !== frame.operation || payload.workspaceId !== frame.context.workspaceId) return;
        await allowed(frame);
      } catch {return;}
      const assertCurrent = originalModelServiceMethod(business, "assertCurrent", unavailable),
        assertAllowed = originalModelServiceMethod(business, "assertAllowed", unavailable);
      const fence: RuntimeContextTaskAdmission = Object.freeze({assertCurrent() {
        sameActor(frame.actor); Reflect.apply(assertCurrent, business, []); sameActor(frame.actor);
      }, async assertAllowed() {
        sameActor(frame.actor); await Reflect.apply(assertAllowed, business, []); await allowed(frame); sameActor(frame.actor);
      }});
      // Never discard a returned native handle after withdrawal. Original Start
      // denies through this fence; its owner still needs unused/cleanup proof.
      return Reflect.apply(prepare, runtime, [request, fence]);
    }};
  const original = new OriginalContextBrowserInvocations({...dependencies,
    runtime: createPythonContextArtifactRuntimeAdapter(tasks, reconciler)});
  const source = originalModelServiceMethod(original, "prepareSourceInspection", unavailable),
    detail = originalModelServiceMethod(original, "prepareArtifactDetail", unavailable),
    query = originalModelServiceMethod(original, "prepareQuery", unavailable);
  const automation = new OrdinaryContextOperationAutomation<Value>(admission, captureResponse);
  const hasOriginalGenerationBinding = () => {
    try {
      return !!generationAdmission && input.generationAdmission === generationAdmission &&
        input.readOrdinaryGenerationAdmission === readGenerationAdmission && readGenerationAdmission?.() === generationAdmission &&
        generationAdmission.admission === admission && generationAdmission.hostIncarnationId === host;
    } catch {return false;}
  };
  const execute = async <T extends Value>(operation: Operation, prepareCall: Function, method: string, command: unknown,
    raw?: ApplicationRequestContext): Promise<ContractResult<T>> => {
    let context: ApplicationRequestContext | undefined;
    try {
      const request = captureOriginalContextRequest(raw), authoritative = actor();
      for (const key of ["organizationId", "principalId", "workspaceId"] as const)
        if (authoritative[key] !== undefined && request?.[key] !== undefined && request[key] !== authoritative[key]) throw unavailable();
      context = Object.freeze({...request, ...authoritative});
      if (!isWorkspaceId(context.workspaceId) || !prepare || originalModelServiceMethod(original, method, unavailable) !== prepareCall) throw unavailable();
      const invocation = Reflect.apply(prepareCall, original, [command, context]) as ReturnType<OriginalContextBrowserInvocations["prepareQuery"]>;
      if (!invocation) throw unavailable();
      const frame = Object.freeze({operation, context, actor: authoritative}), invoke = invocation.invoke;
      const sourceInvocation = Object.freeze({invoke: AsyncResource.bind(() => frames.run(frame, () => Reflect.apply(invoke, invocation, []))),
        isSettled: invocation.isSettled.bind(invocation)});
      await allowed(frame); publication(authoritative);
      const owner: HeadlessAutomationOwner = Object.freeze({hostIncarnationId: host, registeredClientId: client,
        organizationId: context.organizationId!, principalId: context.principalId!, workspaceId: context.workspaceId,
        automationId: randomUUID(), isCurrent: () => {try {sameActor(authoritative); return true;} catch {return false;}}});
      return await automation.start(owner, sourceInvocation, async outcome => {
        await allowed(frame); publication(authoritative);
        if (outcome.kind === "failed") throw unavailable();
        return outcome.acknowledgement;
      }) as ContractResult<T>;
    } catch {return createFailureResult(createContractError("unavailable", "This Context operation could not be admitted safely."), context);}
  };
  const normalBrowser = Object.freeze({
    inspectSource: (command: Parameters<ContextBrowserUseCases["inspectSource"]>[0], context?: ApplicationRequestContext) =>
      execute<ContextConversionReadiness>("inspect-source", source, "prepareSourceInspection", command, context),
    detail: (id: string, context?: ApplicationRequestContext) => execute<ContextBrowserDetail>("inspect-artifact", detail, "prepareArtifactDetail", id, context),
    query: (command: Parameters<ContextBrowserUseCases["query"]>[0], context?: ApplicationRequestContext) =>
      execute<ContextRetrievalResult>("query", query, "prepareQuery", command, context),
    list: browser.list.bind(browser), delete: browser.delete.bind(browser),
    async rebuild(id: string, context?: ApplicationRequestContext) {
      // Selection must have created the admitted generation owner originally.
      // A late matching option cannot upgrade an already raw owner. Generation
      // still performs its own current-authority check and fresh shared acquire.
      if (!hasOriginalGenerationBinding()) return createFailureResult(createContractError("unavailable",
        "Context rebuild requires the same admitted generation binding."), context);
      const detail = await normalBrowser.detail(id, context);
      if (!detail.ok) return detail;
      const command = createContextRebuildCommand(detail.value, context);
      if (!command.ok) return command;
      if (!await automation.observeOriginalSettlement()) return createFailureResult(createContractError("unavailable",
        "Context inspection cleanup must finish before rebuilding."), context);
      return dependencies.generation.start(command.value, context);
    },
  });
  return {browser, normalBrowser, observeOriginalContextOperationSettlement: automation.observeOriginalSettlement.bind(automation)};
}
