import {captureOriginalConversationRequest} from "./original-conversation-input";
import { randomUUID } from "node:crypto";
import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import type {PreparedPythonConversationTask, PythonConversationTaskAdmission} from "../../../application/ports/runtime";
import type {OwnedTaskReconcilerService} from "../../../application/services/runtime/owned-task-reconciler.service";
import type {
  ConversationTurnInvocationOutcome,
  ConversationTurnInvocationPort,
  ConversationTurnInvocationRequest,
  ConversationalRuntimeAdapterCatalogPort,
  ConversationalRuntimeGuardPort,
} from "../../../application/ports/conversational-execution";
import type { PythonRuntimePort } from "../../../application/ports/runtime";
import type { ModelRegistryPort } from "../../../application/ports/model";
import { SystemBuilderModelAuthorityService } from "../../../application/services/system-builder";
import type { ModelInventoryRecord } from "../../../contracts/model";
import { createSystemBuilderModelBinding } from "../../../contracts/system-builder";
import {
  createWorkspaceId,
  type WorkspaceId,
} from "../../../contracts/workspace";
import { PYTHON_RUNTIME_TASK_TIMEOUTS } from "../python/pythonRuntimeTaskTimeoutPolicy";
import type {OriginalModelSettlementWitness} from "../../../application/ports/headless-automation";

interface OriginalConversationLifetime {
  closed: boolean; completion: boolean; preparationEntered: boolean;
  uncertain: boolean; confirmed: boolean; frames: number;
}
async function inOriginalConversationFrame<T>(fact: OriginalConversationLifetime | undefined, operation: () => Promise<T>): Promise<T> {
  if (fact) fact.frames++;
  try {return await operation();} finally {if (fact) fact.frames--;}
}
const ConversationPromise = Promise, conversationThen = Promise.prototype.then;
const conversationSpecies = Object.getOwnPropertyDescriptor(ConversationPromise, Symbol.species);
/** Consume ordinary native rejection only, without caller then/constructor hooks. */
function observeInvalidConversationRegistration(value: unknown): void {
  try {
    if (!value || types.isProxy(value) || !types.isPromise(value) || Object.getPrototypeOf(value) !== ConversationPromise.prototype) return;
    const own = Object.getOwnPropertyDescriptor(value, "constructor"), inherited = Object.getOwnPropertyDescriptor(ConversationPromise.prototype, "constructor"),
      species = Object.getOwnPropertyDescriptor(ConversationPromise, Symbol.species);
    if (own && (!("value" in own) || own.value !== undefined && own.value !== ConversationPromise) ||
        !inherited || !("value" in inherited) || inherited.value !== ConversationPromise || !species ||
        species.get !== conversationSpecies?.get || species.set !== conversationSpecies?.set || species.value !== conversationSpecies?.value) return;
    Reflect.apply(conversationThen, value, [() => {}, () => {}]);
  } catch { /* Registration remains uncertain. */ }
}

export const PYTHON_CONVERSATIONAL_ADAPTER_ID =
  "python-runtime.conversation-text-generation.v1";
const PYTHON_RUNTIME_CAPABILITY_CONVERSATION_TEXT_GENERATION =
  "conversation-text-generation";

function toMessages(
  request: ConversationTurnInvocationRequest,
): Array<{ role: "system" | "user" | "assistant"; content: string }> {
  const out: Array<{ role: "system" | "user" | "assistant"; content: string }> =
    [];
  if (request.context.systemInstruction)
    out.push({ role: "system", content: request.context.systemInstruction });
  for (const h of request.context.history ?? [])
    out.push({ role: h.role, content: h.content });
  out.push({ role: "user", content: request.context.userTurnContent });
  return out;
}

/** Original task capability only. Never accept data/status as settlement. */
function capturePreparedConversation(raw: PreparedPythonConversationTask, fact?: OriginalConversationLifetime): PreparedPythonConversationTask {
  if (!raw || typeof raw !== "object" || types.isProxy(raw)) throw new Error("Original conversation task is unavailable.");
  const fields = readStrictPassiveRecord(raw, ["start", "read", "cancel", "isSettled", "refreshSettlement", "releaseUnused"]);
  if (Object.keys(fields).length !== 6 || Object.values(fields).some(value => typeof value !== "function" || types.isProxy(value)))
    throw new Error("Original conversation task is unavailable.");
  const bind = (name: string) => (...args: unknown[]) => Reflect.apply(fields[name] as Function, raw, args);
  const start = bind("start"), read = bind("read"), cancel = bind("cancel"), refresh = bind("refreshSettlement"),
    cache = bind("isSettled"), unused = bind("releaseUnused");
  const boolean = (operation: () => unknown) => {
    const result = operation();
    if (result !== true && result !== false) {
      if (fact) fact.uncertain = true;
      observeInvalidConversationRegistration(result);
    }
    if (fact && result === true) fact.completion = true;
    return result === true;
  };
  return Object.freeze({start: () => inOriginalConversationFrame(fact, async () => start()),
    read: () => inOriginalConversationFrame(fact, async () => read()),
    cancel: () => inOriginalConversationFrame(fact, async () => cancel()),
    refreshSettlement: () => inOriginalConversationFrame(fact, async () => await refresh() === true),
    isSettled: () => boolean(cache), releaseUnused: () => boolean(unused)});
}

export function createPythonConversationalTextGenerationInvocationAdapter(
  runtimePort: PythonRuntimePort,
  modelRegistry: Pick<ModelRegistryPort, "getModelRecord" | "listModels">,
  options: {readonly taskReconciler?: OwnedTaskReconcilerService; readonly requirePhysicalSettlement?: boolean;
    readonly retainOriginalSettlement?: (witness: OriginalModelSettlementWitness) => boolean} = {},
): ConversationTurnInvocationPort {
  const retentionMethod = () => {
    if (types.isProxy(options)) throw new Error("Original conversation registration is unavailable.");
    const field = Object.getOwnPropertyDescriptor(options, "retainOriginalSettlement");
    if (field && (!("value" in field) || field.value !== undefined && (typeof field.value !== "function" || types.isProxy(field.value))) ||
        !field && "retainOriginalSettlement" in options) throw new Error("Original conversation registration is unavailable.");
    return field?.value as typeof options.retainOriginalSettlement;
  };
  const retain = retentionMethod();
  const modelAuthority = new SystemBuilderModelAuthorityService(modelRegistry);
  const property = types.isProxy(runtimePort) ? undefined : Object.getOwnPropertyDescriptor(runtimePort, "prepareConversationTask");
  const invalidPreparation = types.isProxy(runtimePort) || !!property && (!("value" in property) ||
    property.value !== undefined && (typeof property.value !== "function" || types.isProxy(property.value))) ||
    !property && "prepareConversationTask" in runtimePort;
  const originalPrepare = !invalidPreparation ? property?.value as PythonRuntimePort["prepareConversationTask"] : undefined;
  const prepare = originalPrepare?.bind(runtimePort);
  const reconciler = options.taskReconciler, requirePhysical = options.requirePhysicalSettlement === true || !!retain;
  const invoke = async (request: ConversationTurnInvocationRequest, fact?: OriginalConversationLifetime): Promise<ConversationTurnInvocationOutcome> => {
      if (request.runtime.runtimeId !== "python-sidecar" || request.runtime.capabilityKind !== "text-generation") return {status: "unsupported"};
      if (invalidPreparation || (requirePhysical || fact) && (!prepare || !reconciler)) return {status: "unavailable"};
      let modelBinding;
      try {modelBinding = createSystemBuilderModelBinding(request.runtime.selectedModelRecordId);}
      catch {return {status: "blocked"};}
      const requestId = `conversation-text-generation-${randomUUID()}`;
      let lease: ReturnType<OwnedTaskReconcilerService["reserve"]> | undefined;
      let task: PreparedPythonConversationTask | undefined, observing = false;
      try {
        const fence = request.dispatchFence;
        let check: (() => Promise<boolean>) | undefined, current: (() => boolean) | undefined;
        let originalCheck: Function | undefined, originalCurrent: Function | undefined;
        if (fence) {
          if (types.isProxy(fence)) return {status: "blocked"};
          const fields = readStrictPassiveRecord(fence, ["check", "isCurrent"]);
          if (Object.keys(fields).length !== 2 || typeof fields.check !== "function" || typeof fields.isCurrent !== "function" ||
              types.isProxy(fields.check) || types.isProxy(fields.isCurrent)) return {status: "blocked"};
          originalCheck = fields.check; originalCurrent = fields.isCurrent;
          check = fields.check.bind(fence); current = fields.isCurrent.bind(fence);
        }
        const admission: PythonConversationTaskAdmission = Object.freeze({
          assertCurrent() {
            if (retentionMethod() !== retain) throw new Error("Original conversation registration changed.");
            reconciler?.assertAccepting();
            if (prepare) {
              const latest = Object.getOwnPropertyDescriptor(runtimePort, "prepareConversationTask");
              if (!latest || !("value" in latest) || latest.value !== originalPrepare) throw new Error("Original conversation admission changed.");
            }
            if (fence) {
              const latest = readStrictPassiveRecord(fence, ["check", "isCurrent"]);
              if (latest.check !== originalCheck || latest.isCurrent !== originalCurrent) throw new Error("Original conversation admission changed.");
              const result: unknown = current!();
              if (types.isPromise(result)) void Promise.prototype.then.call(result, undefined, () => {});
              if (result !== true) throw new Error("Original conversation admission changed.");
              const after = readStrictPassiveRecord(fence, ["check", "isCurrent"]);
              if (after.check !== originalCheck || after.isCurrent !== originalCurrent) throw new Error("Original conversation admission changed.");
            }
          },
          async assertAllowed() {
            admission.assertCurrent();
            if (check && await check() !== true) throw new Error("Original conversation permission was withdrawn.");
            admission.assertCurrent();
          },
        });
        const resolution = await modelAuthority.resolve(createWorkspaceId(request.source.workspaceId), modelBinding);
        if (resolution.status !== "ready") return {status: "blocked"};
        const runtimeModel = await resolveRuntimeModel(modelAuthority, modelRegistry, createWorkspaceId(request.source.workspaceId), resolution.record);
        if (!runtimeModel) return {status: "blocked"};
        try {await admission.assertAllowed(); admission.assertCurrent();} catch {return {status: "blocked"};}
        const command = {requestId, taskType: "conversation-text-generation", timeoutMs: PYTHON_RUNTIME_TASK_TIMEOUTS.short,
          payload: {messages: toMessages(request), generation: request.context.generation, selectedModelId: runtimeModel.selectedModelId,
            ...(runtimeModel.baseModelId ? {baseModelId: runtimeModel.baseModelId} : {}),
            ...(runtimeModel.adapterRevision ? {adapterRevision: runtimeModel.adapterRevision} : {})},
          metadata: {operation: "conversation.turn.invoke", workspaceId: request.source.workspaceId, conversationSessionId: request.source.conversationSessionId}};
        if (prepare && reconciler) {
          lease = reconciler.reserve();
          admission.assertCurrent();
          if (fact) fact.preparationEntered = true;
          const original = await prepare(command, admission);
          if (original) {
            task = capturePreparedConversation(original, fact);
            const captured = task;
            lease.start(() => inOriginalConversationFrame(fact, async () => {await captured.refreshSettlement(); return captured.isSettled() === true;}),
              () => inOriginalConversationFrame(fact, () => captured.cancel()),
              () => inOriginalConversationFrame(fact, async () => {if (captured.isSettled() !== true) throw new Error("Original conversation physical completion remains pending.");}));
            observing = true;
          } else {
            if (fact && original !== undefined) return {status: "unavailable"};
            if (fact) fact.completion = true; // Exact original preparer explicitly declined; no task was issued.
            lease.release(); lease = undefined;
            if (requirePhysical || fact) return {status: "unavailable"};
          }
        }
        try {await admission.assertAllowed(); admission.assertCurrent();} catch {return {status: "blocked"};}
        if (task) await task.start(); else await runtimePort.startTask(command);
        const deadline = Date.now() + PYTHON_RUNTIME_TASK_TIMEOUTS.short;
        while (Date.now() < deadline) {
          const status = task ? await task.read() : await runtimePort.readTaskStatus(requestId);
          // Recheck in this caller continuation; the callee's last check was
          // before the awaited handoff and cannot authorize publication here.
          admission.assertCurrent();
          if (status.status === "succeeded") {
            await admission.assertAllowed(); admission.assertCurrent();
            const text = typeof (status.data as any)?.assistantResponseText === "string" ? (status.data as any).assistantResponseText.trim() : "";
            if (!text || text.length > 8_000) return {status: "failed", code: "validation"};
            admission.assertCurrent(); return {status: "completed", assistantResponseText: text};
          }
          if (status.status === "failed") return {status: "failed", code: "runtime-error"};
          if (status.status === "cancelled") return {status: "cancelled"};
          await new Promise(resolve => setTimeout(resolve, 50));
        }
        return {status: "timed-out"};
      } catch {return {status: "failed", code: "internal"};}
      finally {
        try {
          if (lease && !observing) lease.release(); // Preparation starts no model.
          else if (lease && task && (task.releaseUnused() === true || task.isSettled() === true)) lease.release();
        } catch { /* Failed cleanup retains the original lease; no release claim. */ }
      }
  };
  const createLife = (): OriginalConversationLifetime => ({closed: false, completion: false, preparationEntered: false,
    uncertain: false, confirmed: false, frames: 0});
  const settled = (fact: OriginalConversationLifetime) => {
    if (fact.closed && fact.completion && fact.frames === 0 && !fact.uncertain) fact.confirmed = true;
    return fact.confirmed;
  };
  const owned = async (request: ConversationTurnInvocationRequest, fact: OriginalConversationLifetime): Promise<ConversationTurnInvocationOutcome> => {
    const witness = Object.freeze({isSettled: () => settled(fact)});
    try {
      if (retentionMethod() !== retain) return {status: "unavailable"};
      if (retain) {
        let accepted: unknown;
        try {accepted = Reflect.apply(retain, options, [witness]);}
        catch {fact.uncertain = true; return {status: "unavailable"};}
        if (accepted !== true) {
          if (accepted !== false) {fact.uncertain = true; observeInvalidConversationRegistration(accepted);}
          return {status: "unavailable"};
        }
      }
      if (retentionMethod() !== retain) return {status: "unavailable"};
      return await invoke(request, fact);
    } catch {return {status: "failed", code: "internal"};}
    finally {
      if (!fact.preparationEntered && !fact.uncertain) fact.completion = true;
      fact.closed = true;
    }
  };
  const adapter: ConversationTurnInvocationPort = {async invokeConversationTurn(request) {
    return retain ? owned(request, createLife()) : invoke(request);
  }};
  const reconcilerCurrent = () => {
    const field = Object.getOwnPropertyDescriptor(options, "taskReconciler");
    return !!field && "value" in field && field.value === reconciler;
  };
  Object.defineProperty(adapter, "prepareOriginalConversationInvocation", {value(raw: ConversationTurnInvocationRequest) {
    try {
      if (invalidPreparation || !prepare || !reconciler || !reconcilerCurrent() || retentionMethod() !== retain) return;
      let input: ConversationTurnInvocationRequest | undefined = captureOriginalConversationRequest(raw);
      const fact = createLife(); let invoked = false;
      const current = () => {
        const latest = Object.getOwnPropertyDescriptor(runtimePort, "prepareConversationTask");
        return reconcilerCurrent() && retentionMethod() === retain && latest && "value" in latest && latest.value === originalPrepare;
      };
      return Object.freeze({async invoke(): Promise<ConversationTurnInvocationOutcome> {
        if (invoked) return {status: "unavailable"}; invoked = true;
        const request = input!; input = undefined;
        fact.frames++;
        try {
          if (!current()) {fact.completion = true; fact.closed = true; return {status: "unavailable"};}
          const result = await owned(request, fact);
          return current() ? result : {status: "unavailable"};
        } catch {
          // No original owned call was entered when the initial source check
          // failed. Later owned uncertainty keeps its own physical facts.
          if (!fact.preparationEntered && !fact.uncertain) fact.completion = true;
          fact.closed = true; return {status: "unavailable"};
        } finally {fact.frames--;}
      }, isSettled: () => invoked && settled(fact)});
    } catch {return;}
  }});
  return adapter;
}

interface ResolvedRuntimeModel {
  readonly selectedModelId: string;
  readonly baseModelId?: string;
  readonly adapterRevision?: string;
}

async function resolveRuntimeModel(
  authority: SystemBuilderModelAuthorityService,
  registry: Pick<ModelRegistryPort, "getModelRecord" | "listModels">,
  workspaceId: WorkspaceId,
  selected: ModelInventoryRecord,
): Promise<ResolvedRuntimeModel | undefined> {
  if (!selected.modelId) return undefined;
  if (selected.artifactForm !== "adapter") {
    return { selectedModelId: selected.modelId };
  }

  const associatedBaseModelId = (
    selected.adapterOfModelId ?? selected.baseModelId
  )?.trim();
  if (!associatedBaseModelId) return undefined;

  const metadataBaseRecordId =
    typeof selected.metadata?.["baseModelRecordId"] === "string"
      ? selected.metadata["baseModelRecordId"].trim()
      : undefined;
  let baseRecordId: string | undefined;
  if (metadataBaseRecordId) {
    baseRecordId = metadataBaseRecordId;
  } else {
    const listed = await registry.listModels({
      workspaceId,
      limit: 500,
      includeDiscovered: true,
      includeSharedStorage: true,
    });
    const matches = listed.models.filter(
      (candidate) =>
        candidate.workspaceId === workspaceId &&
        candidate.modelId === associatedBaseModelId &&
        candidate.artifactForm !== "adapter",
    );
    if (matches.length !== 1) return undefined;
    baseRecordId = matches[0]?.modelRecordId;
  }

  if (!baseRecordId) return undefined;
  let binding;
  try {
    binding = createSystemBuilderModelBinding(baseRecordId);
  } catch {
    return undefined;
  }
  const baseResolution = await authority.resolve(workspaceId, binding);
  if (
    baseResolution.status !== "ready" ||
    baseResolution.record.artifactForm === "adapter" ||
    baseResolution.record.modelId !== associatedBaseModelId
  ) {
    return undefined;
  }

  return {
    selectedModelId: selected.modelId,
    baseModelId: baseResolution.record.modelId,
    ...(selected.localPath && selected.generatedFromRunId
      ? { adapterRevision: selected.generatedFromRunId }
      : {}),
  };
}

export function createPythonConversationalRuntimeAdapterCatalog(): ConversationalRuntimeAdapterCatalogPort {
  return {
    async resolveForRuntime(request) {
      if (
        request.runtime.runtimeId !== "python-sidecar" ||
        request.runtime.capabilityKind !== "text-generation"
      )
        return { status: "unsupported" } as const;
      return {
        status: "supported",
        adapterId: PYTHON_CONVERSATIONAL_ADAPTER_ID,
        capabilityKind: "text-generation",
        capabilities: { progress: false, cancellation: false },
      } as const;
    },
  };
}

export function createPythonConversationalRuntimeGuard(
  runtimePort: PythonRuntimePort,
): ConversationalRuntimeGuardPort {
  return {
    async getRuntimeStatus(request) {
      if (request.adapterId !== PYTHON_CONVERSATIONAL_ADAPTER_ID)
        return "unsupported";
      try {
        const health = await runtimePort.getHealthStatus();
        const caps = await runtimePort.getCapabilities();
        if (!health.healthy) return "unhealthy";
        if (
          !caps.capabilities.includes(
            PYTHON_RUNTIME_CAPABILITY_CONVERSATION_TEXT_GENERATION,
          )
        )
          return "unsupported";
        return health.status.status === "ready" ? "ready" : "starting";
      } catch {
        return "unavailable";
      }
    },
  };
}
