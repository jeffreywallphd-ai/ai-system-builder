import {randomUUID} from "node:crypto";
import {types} from "node:util";
import {copyBoundedPassiveData, readStrictPassiveRecord} from "../../../contracts/shared";
import type {ValidateModelRequest, ValidateModelResult} from "../../../contracts/model";
import {isWorkspaceId} from "../../../contracts/workspace";
import {TaskType, type RuntimeTaskRecord} from "../../../contracts/runtime";
import type {ModelRegistryPort, ModelValidationPolicyContext} from "../../ports/model";
import type {RuntimeTaskRegistryPort, RuntimeValidationTaskAdmission, PreparedRuntimeValidationTask} from "../../ports/runtime";
import type {OwnedTaskLease, OwnedTaskReconcilerService} from "../../services/runtime/owned-task-reconciler.service";

/** Internal host configuration. It is never reconstructed from a request DTO. */
export interface OriginalModelValidationAdmission extends RuntimeValidationTaskAdmission {
  assertAllowed(context?: ModelValidationPolicyContext): Promise<void>;
}
export interface OriginalModelValidationOptions {
  readonly taskReconciler: OwnedTaskReconcilerService;
  resolveTasks(): Promise<RuntimeTaskRegistryPort>;
  prepareAdmission(request: Readonly<ValidateModelRequest>): Promise<OriginalModelValidationAdmission>;
  createId?(): string;
}
export interface ModelValidationCompletionControl extends RuntimeValidationTaskAdmission {
  /** Exact original Model/revision only; an entered unknown write is not retried. */
  writeResult(result: ValidateModelResult): Promise<void>;
}
export type OriginalModelValidationStart =
  | {readonly kind: "original"; readonly value: ValidateModelResult}
  | {readonly kind: "legacy"; readonly admission: RuntimeValidationTaskAdmission; readonly writeResult: (result: ValidateModelResult) => Promise<void>};
interface Owner {
  readonly requestId: string;
  readonly request: Readonly<ValidateModelRequest>;
  readonly lease: OwnedTaskLease;
  selection?: {readonly localPath: string; readonly revision: string};
  apply?: NonNullable<ModelRegistryPort["applyValidationResultIfCurrent"]>;
  admission?: OriginalModelValidationAdmission;
  task?: PreparedRuntimeValidationTask;
  frames: number;
  preparing: boolean;
  preparationEntered: boolean;
  issued: boolean;
  unused: boolean;
  physical: boolean;
  observing: boolean;
  terminal?: RuntimeTaskRecord;
  result?: Readonly<ValidateModelResult>;
  readFlight?: Promise<ValidateModelResult>;
  completion?: Promise<ValidateModelResult>;
  writeEntered?: boolean;
}
const unavailable = () => new Error("Original model validation is unavailable.");
const positive = (operation: () => unknown) => {
  try {
    const result = operation();
    if (types.isPromise(result)) void Promise.prototype.then.call(result, undefined, () => {});
    return result === true;
  } catch {return false;}
};
function capture<T>(input: T): T {
  let nodes = 0;
  const inspect = (value: unknown, depth: number) => {
    if (++nodes > 4096 || depth > 12) throw unavailable();
    if (!value || typeof value !== "object") return;
    if (types.isProxy(value)) throw unavailable();
    const prototype = Object.getPrototypeOf(value);
    if (Array.isArray(value) ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null) throw unavailable();
    const keys = Reflect.ownKeys(value);
    if (keys.length > (Array.isArray(value) ? 1025 : 128)) throw unavailable();
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !("value" in descriptor)) throw unavailable();
      inspect(descriptor.value, depth + 1);
    }
  };
  const freeze = (value: any): any => {if (value && typeof value === "object") {Object.values(value).forEach(freeze); Object.freeze(value);} return value;};
  inspect(input, 0); return freeze(copyBoundedPassiveData(input)) as T;
}
function method<T extends object, K extends keyof T>(receiver: T, key: K): T[K] | undefined {
  if (!receiver || types.isProxy(receiver)) throw unavailable();
  const property = Object.getOwnPropertyDescriptor(receiver, key);
  if (property && (!("value" in property) || property.value !== undefined && (typeof property.value !== "function" || types.isProxy(property.value))) ||
      !property && key in receiver) throw unavailable();
  return property?.value;
}
function serviceMethod(receiver: object, key: string): Function {
  let selected: object | null = receiver;
  for (let depth = 0; selected && depth < 3; depth++) {
    if (types.isProxy(selected)) throw unavailable();
    const property = Object.getOwnPropertyDescriptor(selected, key);
    if (property) {
      if (!("value" in property) || typeof property.value !== "function" || types.isProxy(property.value)) throw unavailable();
      return property.value;
    }
    selected = Object.getPrototypeOf(selected);
  }
  throw unavailable();
}
function taskCapability(raw: PreparedRuntimeValidationTask): PreparedRuntimeValidationTask {
  if (!raw || types.isProxy(raw)) throw unavailable();
  const fields = readStrictPassiveRecord(raw, ["start", "read", "cancel", "isSettled", "refreshSettlement", "releaseUnused"]);
  if (Object.keys(fields).length !== 6 || Object.values(fields).some(fn => typeof fn !== "function" || types.isProxy(fn))) throw unavailable();
  const call = (key: string) => Reflect.apply(fields[key] as Function, raw, []);
  return Object.freeze({start: async () => call("start"), read: async () => call("read"), cancel: async () => call("cancel"),
    isSettled: () => positive(() => call("isSettled")), refreshSettlement: async () => await call("refreshSettlement") === true,
    releaseUnused: () => positive(() => call("releaseUnused"))});
}

export function captureModelValidationRequest(raw: ValidateModelRequest): Readonly<ValidateModelRequest> {
  const request = capture(raw);
  readStrictPassiveRecord(request, ["workspaceId", "modelRecordId", "modelPath", "reportOutputDirectory", "expectedLoRA", "expectedRecurrentAdditions", "allowWarnings", "validationStrictness"]);
  if (!isWorkspaceId(request.workspaceId) || typeof request.modelRecordId !== "string" || !request.modelRecordId.trim() ||
      request.modelPath !== undefined || request.reportOutputDirectory !== undefined ||
      [request.expectedLoRA, request.expectedRecurrentAdditions, request.allowWarnings].some(value => value !== undefined && typeof value !== "boolean") ||
      request.validationStrictness !== undefined && !["normal", "publish"].includes(request.validationStrictness)) throw unavailable();
  return request;
}

/** Original application custody, separate from generic history and result writes. */
export class OriginalModelValidationTasks {
  private readonly owners = new Map<string, Owner>();
  private readonly resolveTasks: OriginalModelValidationOptions["resolveTasks"];
  private readonly prepareAdmission: OriginalModelValidationOptions["prepareAdmission"];
  private readonly createId: () => string;
  private readonly readSelection: ModelRegistryPort["readModelValidationSelection"];
  private readonly reconciler: OwnedTaskReconcilerService;
  private readonly reserve: Function;
  private readonly assertAccepting: Function;
  public constructor(private readonly options: OriginalModelValidationOptions, private readonly models: ModelRegistryPort,
    private readonly complete: (record: RuntimeTaskRecord, request: Readonly<ValidateModelRequest>, revision: string,
      control: ModelValidationCompletionControl) => Promise<ValidateModelResult>, private readonly requireReady?: () => Promise<unknown>,
    private readonly isReserved?: (requestId: string) => boolean) {
    this.resolveTasks = method(options, "resolveTasks")!;
    this.prepareAdmission = method(options, "prepareAdmission")!;
    const lifecycle = Object.getOwnPropertyDescriptor(options, "taskReconciler");
    if (!lifecycle || !("value" in lifecycle) || !lifecycle.value || typeof lifecycle.value !== "object" || types.isProxy(lifecycle.value)) throw unavailable();
    this.reconciler = lifecycle.value;
    this.reserve = serviceMethod(this.reconciler, "reserve");
    this.assertAccepting = serviceMethod(this.reconciler, "assertAccepting");
    const createId = method(options, "createId"); this.createId = createId ? () => Reflect.apply(createId, options, []) : randomUUID;
    this.readSelection = method(models, "readModelValidationSelection");
  }
  public has(requestId: string): boolean {return this.owners.has(requestId);}
  private current(owner: Owner): void {
    if (this.owners.get(owner.requestId) !== owner || method(this.options, "resolveTasks") !== this.resolveTasks ||
        method(this.options, "prepareAdmission") !== this.prepareAdmission ||
        method(this.models, "readModelValidationSelection") !== this.readSelection) throw unavailable();
    const lifecycle = Object.getOwnPropertyDescriptor(this.options, "taskReconciler");
    if (!lifecycle || !("value" in lifecycle) || lifecycle.value !== this.reconciler ||
        serviceMethod(this.reconciler, "reserve") !== this.reserve || serviceMethod(this.reconciler, "assertAccepting") !== this.assertAccepting) throw unavailable();
    const accepting = Reflect.apply(this.assertAccepting, this.reconciler, []);
    if (types.isPromise(accepting)) void Promise.prototype.then.call(accepting, undefined, () => {});
    if (accepting !== undefined) throw unavailable();
  }
  private async select(owner: Owner): Promise<{readonly localPath: string; readonly revision: string}> {
    this.current(owner); owner.admission!.assertCurrent();
    const raw = await Reflect.apply(this.readSelection!, this.models, [owner.request.workspaceId, owner.request.modelRecordId]);
    await this.allowed(owner);
    if (!raw || types.isProxy(raw)) throw unavailable();
    const selection = readStrictPassiveRecord(raw, ["model", "revision"]), model = selection.model;
    if (!model || typeof model !== "object" || types.isProxy(model) ||
        ![Object.prototype, null].includes(Object.getPrototypeOf(model))) throw unavailable();
    const scalar = (key: string) => {const descriptor = Object.getOwnPropertyDescriptor(model, key);
      if (descriptor && !("value" in descriptor)) throw unavailable(); return descriptor?.value;};
    const localPath = scalar("localPath");
    if (scalar("modelRecordId") !== owner.request.modelRecordId || scalar("workspaceId") !== owner.request.workspaceId ||
        typeof localPath !== "string" || !localPath.trim() || localPath.length > 2048 || /[\u0000-\u001f\u007f]/.test(localPath) ||
        typeof selection.revision !== "string" || !/^sha256:[a-f0-9]{64}$/.test(selection.revision)) throw unavailable();
    return Object.freeze({localPath, revision: selection.revision});
  }
  private publish(owner: Owner): void {
    if (owner.frames || owner.preparing) return;
    if (owner.unused || owner.task && positive(() => owner.task!.isSettled())) owner.physical = true;
  }
  private async allowed(owner: Owner, context?: ModelValidationPolicyContext): Promise<void> {
    this.current(owner);
    if (!owner.admission) throw unavailable();
    owner.admission.assertCurrent();
    if (await owner.admission.assertAllowed(context) !== undefined) throw unavailable();
    owner.admission.assertCurrent(); this.current(owner);
  }
  private async frame<T>(owner: Owner, operation: () => Promise<T>): Promise<T> {
    owner.frames++;
    try {return await operation();}
    finally {owner.frames--; this.publish(owner);}
  }
  private observe(owner: Owner): void {
    if (owner.observing) return;
    owner.observing = true;
    owner.lease.start(async () => {
      // A refused business read never blocks safe original metadata observation.
      if (owner.task && owner.issued && !owner.result) {try {await this.read(owner.requestId);} catch { /* Original result custody remains. */ }}
      if (owner.task) await this.frame(owner, async () => {await owner.task!.refreshSettlement();});
      this.publish(owner); return owner.physical;
    }, async () => {if (owner.task) await this.frame(owner, async () => {await owner.task!.cancel();});}, async () => {
      // Host stop is not original physical evidence.
      if (owner.task) await this.frame(owner, async () => {await owner.task!.refreshSettlement();});
      this.publish(owner); if (!owner.physical) throw unavailable();
    });
  }
  private legacy(owner: Owner): OriginalModelValidationStart {
    const admission = owner.admission!, request = owner.request, apply = owner.apply!, revision = owner.selection!.revision;
    let write: Promise<void> | undefined;
    // Known-unused preparation supplies business compatibility, not physical proof.
    const current = () => {
      admission.assertCurrent();
      if (method(this.models, "applyValidationResultIfCurrent") !== apply) throw unavailable();
      const accepting = Reflect.apply(this.assertAccepting, this.reconciler, []);
      if (types.isPromise(accepting)) void Promise.prototype.then.call(accepting, undefined, () => {});
      if (accepting !== undefined) throw unavailable();
    };
    const control = Object.freeze({assertCurrent: current, async assertAllowed(context?: ModelValidationPolicyContext) {
      current(); await admission.assertAllowed(context); current();
    }});
    return {kind: "legacy", admission: control, writeResult: async raw => {
      const result = capture(raw);
      if (result.modelRecordId !== request.modelRecordId) throw unavailable();
      await control.assertAllowed(); current();
      write ??= Promise.resolve().then(async () => {
        current();
        await Reflect.apply(apply, this.models, [{workspaceId: request.workspaceId, modelRecordId: request.modelRecordId,
          expectedRevision: revision, result, control}]);
      });
      await write;
    }};
  }
  public async start(raw: ValidateModelRequest): Promise<OriginalModelValidationStart> {
    const request = captureModelValidationRequest(raw);
    const apply = method(this.models, "applyValidationResultIfCurrent");
    if (!this.resolveTasks || !this.prepareAdmission || !this.readSelection || !apply ||
        method(this.models, "readModelValidationSelection") !== this.readSelection) throw unavailable();
    for (const [id, prior] of this.owners) if (prior.physical && prior.result && !prior.frames && !prior.preparing) {
      if (this.owners.size < 256) break; this.owners.delete(id);
    }
    const requestId = this.createId();
    if (typeof requestId !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(requestId) || [".", ".."].includes(requestId) ||
        this.owners.has(requestId) || this.owners.size >= 256 || this.isReserved && this.isReserved(requestId) !== false) throw unavailable();
    const lease: OwnedTaskLease = Reflect.apply(this.reserve, this.reconciler, ["python"]);
    const owner: Owner = {requestId, request, lease, frames: 0, preparing: true, preparationEntered: false,
      issued: false, unused: false, physical: false, observing: false, apply};
    this.owners.set(requestId, owner);
    try {
      this.current(owner);
      const admission = await Reflect.apply(this.prepareAdmission, this.options, [request]); this.current(owner);
      if (!admission || types.isProxy(admission)) throw unavailable();
      const fields = readStrictPassiveRecord(admission, ["assertCurrent", "assertAllowed"]);
      if (Object.keys(fields).length !== 2 || Object.values(fields).some(fn => typeof fn !== "function" || types.isProxy(fn))) throw unavailable();
      const current = () => {
        const latest = readStrictPassiveRecord(admission, ["assertCurrent", "assertAllowed"]);
        if (latest.assertCurrent !== fields.assertCurrent || latest.assertAllowed !== fields.assertAllowed) throw unavailable();
        const result = Reflect.apply(fields.assertCurrent as Function, admission, []);
        if (types.isPromise(result)) void Promise.prototype.then.call(result, undefined, () => {});
        if (result !== undefined) throw unavailable();
      };
      owner.admission = Object.freeze({assertCurrent: current, async assertAllowed(context?: ModelValidationPolicyContext) {
        current(); const result = await Reflect.apply(fields.assertAllowed as Function, admission, [context]); current();
        if (result !== undefined) throw unavailable();
      }});
      await this.allowed(owner);
      owner.selection = await this.select(owner);
      this.current(owner); owner.admission.assertCurrent();
      await this.requireReady?.(); await this.allowed(owner);
      this.current(owner); owner.admission.assertCurrent();
      const runtime = await Reflect.apply(this.resolveTasks, this.options, []); await this.allowed(owner);
      this.current(owner); owner.admission.assertCurrent();
      const prepare = method(runtime, "prepareValidationTask");
      if (!prepare) {owner.unused = true; return this.legacy(owner);}
      const scoped = Object.freeze({assertCurrent: () => {this.current(owner); owner.admission!.assertCurrent();},
        assertAllowed: () => this.allowed(owner)});
      const latest = await this.select(owner);
      this.current(owner); owner.admission.assertCurrent();
      if (latest.revision !== owner.selection.revision || latest.localPath !== owner.selection.localPath || method(runtime, "prepareValidationTask") !== prepare ||
          method(this.models, "readModelValidationSelection") !== this.readSelection || method(this.models, "applyValidationResultIfCurrent") !== apply) throw unavailable();
      owner.preparationEntered = true;
      const prepared = await Reflect.apply(prepare, runtime, [{requestId, workspaceId: request.workspaceId, taskType: TaskType.MODEL_VALIDATION,
        payload: {modelRecordId: request.modelRecordId, modelPath: owner.selection.localPath,
          expectedLoRA: request.expectedLoRA, expectedRecurrentAdditions: request.expectedRecurrentAdditions,
          validationStrictness: request.validationStrictness ?? "normal"}}, scoped]);
      if (prepared === undefined) {
        owner.unused = true; await this.allowed(owner);
        return this.legacy(owner);
      }
      owner.task = taskCapability(prepared); await this.allowed(owner);
      this.current(owner); owner.admission.assertCurrent();
      owner.issued = true;
      const started = capture(await owner.task.start());
      if (started.requestId !== requestId || !["queued", "running"].includes(started.status ?? "") ||
          started.metadata?.workspaceId !== undefined && started.metadata.workspaceId !== request.workspaceId) throw unavailable();
      await this.allowed(owner);
      return {kind: "original", value: {requestId, modelRecordId: request.modelRecordId, status: "unknown"}};
    } catch {
      if (!owner.preparationEntered || owner.task && positive(() => owner.task!.releaseUnused())) owner.unused = true;
      throw unavailable();
    } finally {
      owner.preparing = false; this.publish(owner);
      if (owner.unused) {this.owners.delete(requestId); lease.release();}
      else this.observe(owner);
    }
  }
  public async read(requestId: string): Promise<ValidateModelResult> {
    const owner = this.owners.get(requestId); if (!owner || !owner.task || !owner.issued) throw unavailable();
    await this.allowed(owner);
    if (owner.readFlight) {const result = await owner.readFlight; await this.allowed(owner); return result;}
    owner.readFlight = this.frame(owner, async () => {
      await this.allowed(owner);
      this.current(owner); owner.admission!.assertCurrent();
      if (owner.result) return owner.result;
      let record = owner.terminal;
      if (!record) {
        const observed = capture(await owner.task!.read());
        if ("recordType" in observed || observed.requestId !== requestId || observed.workspaceId !== owner.request.workspaceId ||
            observed.taskType !== TaskType.MODEL_VALIDATION || !["queued", "running", "succeeded", "failed", "cancelled"].includes(observed.status)) throw unavailable();
        if (["succeeded", "failed", "cancelled"].includes(observed.status)) owner.terminal = observed;
        record = observed;
      }
      await this.allowed(owner);
      if (!owner.terminal) return {requestId, modelRecordId: owner.request.modelRecordId, status: "unknown"};
      if (record.status !== "succeeded") {
        owner.result = capture({requestId, modelRecordId: owner.request.modelRecordId, status: "unknown", errors: ["The model validation task did not complete."]} as ValidateModelResult);
      } else {
        // Memoize an entered write, including a rejection: an unknown commit is
        // never permission to issue a second result write.
        owner.completion ??= Promise.resolve().then(() => {
          this.current(owner); owner.admission!.assertCurrent();
          return this.complete(record, owner.request, owner.selection!.revision,
          Object.freeze({assertCurrent: () => {this.current(owner); owner.admission!.assertCurrent();},
            assertAllowed: () => this.allowed(owner), writeResult: async (raw: ValidateModelResult) => {
              const result = capture(raw);
              if (result.requestId !== requestId || result.modelRecordId !== owner.request.modelRecordId) throw unavailable();
              await this.allowed(owner);
              this.current(owner); owner.admission!.assertCurrent();
              if (owner.writeEntered || method(this.models, "applyValidationResultIfCurrent") !== owner.apply) throw unavailable();
              owner.writeEntered = true;
              await Reflect.apply(owner.apply!, this.models, [{workspaceId: owner.request.workspaceId,
                modelRecordId: owner.request.modelRecordId, expectedRevision: owner.selection!.revision, result,
                control: Object.freeze({assertCurrent: () => {this.current(owner); owner.admission!.assertCurrent();},
                  assertAllowed: (context?: ModelValidationPolicyContext) => this.allowed(owner, context)})}]);
              // The original write returned. Preserve its result before fresh
              // publication checks can fail; those checks remain in read().
            }}));
        });
        let completed: ValidateModelResult;
        try {completed = await owner.completion;}
        catch (error) {if (!owner.writeEntered) owner.completion = undefined; throw error;}
        const result = capture(completed);
        if (result.requestId !== requestId || result.modelRecordId !== owner.request.modelRecordId) throw unavailable();
        owner.result = result;
      }
      await this.allowed(owner); return owner.result;
    });
    try {const result = await owner.readFlight; await this.allowed(owner); return result;}
    finally {owner.readFlight = undefined;}
  }
}
