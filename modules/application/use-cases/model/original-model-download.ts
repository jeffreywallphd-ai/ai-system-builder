/** Optional original download application custody; ordinary host wiring is separate. */
import {randomUUID} from "node:crypto";
import {isAbsolute} from "node:path";
import {types} from "node:util";
import {readStrictPassiveRecord, hasKnownPassiveCredential, isUnsafePassiveText} from "../../../contracts/shared";
import {isOrganizationId} from "../../../contracts/organization";
import {isWorkspaceId} from "../../../contracts/workspace";
import {TaskType, type RuntimeTaskRecord, type CancelRuntimeTaskResult} from "../../../contracts/runtime";
import {normalizeDownloadModelRequest, normalizeModelInventoryRecord, normalizeListModelDownloadTasksRequest,
  type DownloadModelResult, type ModelInventoryRecord, type StartModelDownloadTaskRequest, type StartModelDownloadTaskResult, type ModelDownloadTaskActivity,
  type ModelDownloadPublicModelRecord, type ReadModelDownloadTaskRequest, type ReadModelDownloadTaskResult,
  type CancelModelDownloadTaskRequest, type CancelModelDownloadTaskResult,
  type ListModelDownloadTasksRequest, type ListModelDownloadTasksResult} from "../../../contracts/model";
import type {ModelRegistryPort, ModelMutationPolicyContext, ModelDownloadRegistrationSelection, CompletedModelDownload} from "../../ports/model";
import type {RuntimeTaskRegistryPort, RuntimeModelDownloadTaskAdmission, PreparedRuntimeModelDownloadTask} from "../../ports/runtime";
import type {OwnedTaskLease, OwnedTaskReconcilerService} from "../../services/runtime/owned-task-reconciler.service";
import type {ModelDownloadAuthority} from "./model-download-tasks.use-case";
import type {OriginalModelSettlementWitness} from "../../ports/headless-automation";
import {captureOriginalModelData, originalModelPositive as positive, originalModelMethod, originalModelServiceMethod,
  captureOriginalModelDownloadTask} from "./original-model-task-support";

export interface OriginalModelDownloadAdmission extends RuntimeModelDownloadTaskAdmission {
  assertAllowed(context?: ModelMutationPolicyContext): Promise<void>;
  startLegacyDownload?: RuntimeTaskRegistryPort["startTask"];
}
export interface OriginalModelDownloadOptions {
  readonly taskReconciler: OwnedTaskReconcilerService;
  modelRegistryForOwner?(authority: Readonly<ModelDownloadAuthority>): ModelRegistryPort;
  resolveTasks(): Promise<RuntimeTaskRegistryPort>;
  prepareAdmission(request: Readonly<StartModelDownloadTaskRequest>, authority: Readonly<ModelDownloadAuthority>): Promise<OriginalModelDownloadAdmission>;
  createId?(): string;
  now?(): string;
  /** Trusted synchronous bookkeeping, never request data or permission. */
  retainSettlement?(witness: OriginalModelSettlementWitness): boolean;
}
export type OriginalModelDownloadStart = {readonly kind: "original"; readonly value: StartModelDownloadTaskResult} |
  {readonly kind: "legacy"; readonly request: Readonly<StartModelDownloadTaskRequest>; readonly authority: Readonly<ModelDownloadAuthority>;
    readonly admission: OriginalModelDownloadAdmission; readonly register: (value: CompletedModelDownload) => Promise<ModelDownloadPublicModelRecord>;
    readonly readDirectResult: () => Promise<DownloadModelResult | undefined>};
interface Owner {
  readonly requestId: string; readonly request: Readonly<ReturnType<typeof normalizeDownloadModelRequest>>;
  readonly authority: Readonly<ModelDownloadAuthority>; readonly lease: OwnedTaskLease; readonly startedAt: string;
  preparing: boolean; preparationEntered: boolean; issued: boolean; accepted: boolean; unused: boolean; physical: boolean; observing: boolean;
  retentionUncertain: boolean;
  frames: number; directClaims: number; cancelRequested: boolean; writeEntered: boolean; delivered: boolean;
  models?: ModelRegistryPort; readSelection?: ModelRegistryPort["readModelDownloadRegistrationSelection"];
  register?: ModelRegistryPort["registerDownloadedModelIfCurrent"];
  admission?: OriginalModelDownloadAdmission; task?: PreparedRuntimeModelDownloadTask; selection?: ModelDownloadRegistrationSelection;
  latest?: RuntimeTaskRecord; terminal?: RuntimeTaskRecord; completed?: CompletedModelDownload; model?: ModelDownloadPublicModelRecord; fullModel?: ModelInventoryRecord;
  readFlight?: Promise<ReadModelDownloadTaskResult>; registration?: Promise<ModelDownloadPublicModelRecord>;
  statusFlight?: Promise<ReadModelDownloadTaskResult>;
  cancellation?: CancelRuntimeTaskResult; cancelFlight?: Promise<CancelRuntimeTaskResult>;
}
const unavailable = () => new Error("The original model download could not be confirmed.");
const capture = <T>(value: T): T => captureOriginalModelData(value, unavailable);
const method = <T extends object, K extends keyof T>(value: T, key: K): T[K] | undefined => originalModelMethod(value, key, unavailable);
const serviceMethod = (value: object, key: string) => originalModelServiceMethod(value, key, unavailable);

function authority(raw: ModelDownloadAuthority): Readonly<ModelDownloadAuthority> {
  const value = readStrictPassiveRecord(capture(raw), ["organizationId", "principalId", "modelWriteAuthorized"]);
  if (!isOrganizationId(value.organizationId) || typeof value.principalId !== "string" || !value.principalId.trim() ||
      value.principalId.length > 160 || hasKnownPassiveCredential(value.principalId) || typeof value.modelWriteAuthorized !== "boolean") throw unavailable();
  return Object.freeze(value) as Readonly<ModelDownloadAuthority>;
}
export function captureOriginalModelDownloadRequest(raw: StartModelDownloadTaskRequest) {
  const value = capture(raw);
  readStrictPassiveRecord(value, ["workspaceId", "modelRecordId", "provider", "modelId", "revision", "displayName", "inferenceMode", "taskTags", "artifactForm", "metadata"]);
  const request = capture(normalizeDownloadModelRequest(value));
  if (!isWorkspaceId(request.workspaceId)) throw unavailable();
  return request;
}
function completed(raw: CompletedModelDownload, request: Owner["request"]): CompletedModelDownload {
  const value = readStrictPassiveRecord(capture(raw), ["provider", "modelId", "revision", "verifiedManifestDigest", "downloaded", "fromCache", "localPath"]);
  if (value.provider !== "transformers" || value.modelId !== request.modelId || value.verifiedManifestDigest !== undefined ||
      request.revision !== undefined && value.revision !== request.revision ||
      value.revision !== undefined && (typeof value.revision !== "string" || !/^[a-f0-9]{40}$/.test(value.revision)) ||
      typeof value.downloaded !== "boolean" || typeof value.fromCache !== "boolean" || typeof value.localPath !== "string" ||
      !value.localPath.length || !isAbsolute(value.localPath)) throw unavailable();
  return Object.freeze(value) as unknown as CompletedModelDownload;
}

/** Captured task/result custody never enters replaceable generic task history. */
export class OriginalModelDownloadTasks {
  private readonly owners = new Map<string, Owner>();
  private readonly resolveTasks: OriginalModelDownloadOptions["resolveTasks"];
  private readonly prepareAdmission: OriginalModelDownloadOptions["prepareAdmission"];
  private readonly selectModels: OriginalModelDownloadOptions["modelRegistryForOwner"];
  private readonly readSelection: ModelRegistryPort["readModelDownloadRegistrationSelection"];
  private readonly register: ModelRegistryPort["registerDownloadedModelIfCurrent"];
  private readonly reconciler: OwnedTaskReconcilerService;
  private readonly reserve: Function; private readonly assertAccepting: Function;
  private readonly createId: () => string; private readonly now: () => string;
  private readonly retainSettlement: OriginalModelDownloadOptions["retainSettlement"];
  public constructor(private readonly options: OriginalModelDownloadOptions, private readonly models: ModelRegistryPort,
    private readonly isReserved?: (id: string) => boolean, private readonly automaticRegistration = true) {
    this.selectModels = method(options, "modelRegistryForOwner");
    this.retainSettlement = method(options, "retainSettlement");
    this.resolveTasks = method(options, "resolveTasks")!; this.prepareAdmission = method(options, "prepareAdmission")!;
    const lifecycle = Object.getOwnPropertyDescriptor(options, "taskReconciler");
    if (!this.resolveTasks || !this.prepareAdmission || !lifecycle || !("value" in lifecycle) || !lifecycle.value ||
        typeof lifecycle.value !== "object" || types.isProxy(lifecycle.value)) throw unavailable();
    this.reconciler = lifecycle.value; this.reserve = serviceMethod(this.reconciler, "reserve"); this.assertAccepting = serviceMethod(this.reconciler, "assertAccepting");
    const createId = method(options, "createId"), clock = method(options, "now");
    this.createId = createId ? () => Reflect.apply(createId, options, []) : randomUUID;
    this.now = clock ? () => Reflect.apply(clock, options, []) : () => new Date().toISOString();
    this.readSelection = method(models, "readModelDownloadRegistrationSelection"); this.register = method(models, "registerDownloadedModelIfCurrent");
  }
  public has(id: string) {return this.owners.has(id);}
  /** Internal caller fence; grants no result, permission or settlement proof. */
  public assertOriginalCurrent(input: ReadModelDownloadTaskRequest, identity: ModelDownloadAuthority): void {
    this.businessCurrent(this.require(input, identity));
  }
  private current(owner: Owner): void {
    if (this.owners.get(owner.requestId) !== owner || !owner.models || method(this.options, "resolveTasks") !== this.resolveTasks ||
        method(this.options, "prepareAdmission") !== this.prepareAdmission || method(this.options, "modelRegistryForOwner") !== this.selectModels ||
        method(this.options, "retainSettlement") !== this.retainSettlement ||
        method(owner.models, "readModelDownloadRegistrationSelection") !== owner.readSelection ||
        method(owner.models, "registerDownloadedModelIfCurrent") !== owner.register) throw unavailable();
    const lifecycle = Object.getOwnPropertyDescriptor(this.options, "taskReconciler");
    if (!lifecycle || !("value" in lifecycle) || lifecycle.value !== this.reconciler || serviceMethod(this.reconciler, "reserve") !== this.reserve ||
        serviceMethod(this.reconciler, "assertAccepting") !== this.assertAccepting) throw unavailable();
    const value = Reflect.apply(this.assertAccepting, this.reconciler, []);
    if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
    if (value !== undefined) throw unavailable();
  }
  /** The reserved owner already occupies the existing capacity before any callback. */
  private bindModels(owner: Owner): void {
    if (method(this.options, "modelRegistryForOwner") !== this.selectModels) throw unavailable();
    let models = this.models, readSelection = this.readSelection, register = this.register;
    if (this.selectModels) {
      const selected: unknown = Reflect.apply(this.selectModels, this.options, [owner.authority]);
      if (types.isPromise(selected)) {void Promise.prototype.then.call(selected, undefined, () => {}); throw unavailable();}
      if (!selected || typeof selected !== "object" || types.isProxy(selected)) throw unavailable();
      models = selected as ModelRegistryPort;
      readSelection = method(models, "readModelDownloadRegistrationSelection");
      register = method(models, "registerDownloadedModelIfCurrent");
    }
    if (!readSelection || !register) throw unavailable();
    owner.models = models; owner.readSelection = readSelection; owner.register = register;
  }
  private async allowed(owner: Owner, context?: ModelMutationPolicyContext): Promise<void> {
    this.current(owner); if (!owner.admission) throw unavailable(); owner.admission.assertCurrent();
    if (await owner.admission.assertAllowed(context) !== undefined) throw unavailable();
    owner.admission.assertCurrent(); this.current(owner);
  }
  /** Fence the caller's continuation as well as the asynchronous policy helper. */
  private businessCurrent(owner: Owner): void {
    this.current(owner); if (!owner.admission) throw unavailable();
    owner.admission.assertCurrent(); this.current(owner);
  }
  private publish(owner: Owner) {
    if (!owner.retentionUncertain && !owner.frames && !owner.preparing &&
        (owner.unused || owner.task && positive(() => owner.task!.isSettled()))) owner.physical = true;
  }
  private async frame<T>(owner: Owner, operation: () => Promise<T>): Promise<T> {
    owner.frames++; try {return await operation();} finally {owner.frames--; this.publish(owner);}
  }
  private async cancelOriginal(owner: Owner): Promise<CancelRuntimeTaskResult | undefined> {
    owner.cancelRequested = true;
    if (!owner.task) return undefined;
    if (owner.cancellation) return owner.cancellation;
    if (owner.cancelFlight) return owner.cancelFlight;
    owner.cancelFlight = this.frame(owner, async () => {
      const result = capture(await owner.task!.cancel());
      if (result.requestId !== owner.requestId || typeof result.cancelled !== "boolean") throw unavailable();
      owner.cancellation = result; return result;
    });
    try {return await owner.cancelFlight;} finally {owner.cancelFlight = undefined;}
  }
  private observe(owner: Owner) {
    if (owner.observing) return; owner.observing = true;
    owner.lease.start(async () => {
      if (owner.task && owner.accepted && !owner.model && !owner.writeEntered) {try {
        const input = {workspaceId: owner.request.workspaceId!, requestId: owner.requestId};
        await (this.automaticRegistration ? this.read(input, owner.authority) : this.readStatus(input, owner.authority));
      } catch {}}
      if (owner.task) await this.frame(owner, async () => {await owner.task!.refreshSettlement();});
      this.publish(owner); return owner.physical;
    }, async () => {
      await this.cancelOriginal(owner);
    }, async () => {
      if (owner.task) await this.frame(owner, async () => {await owner.task!.refreshSettlement();});
      this.publish(owner); if (!owner.physical) throw unavailable();
    });
  }
  private async select(owner: Owner): Promise<ModelDownloadRegistrationSelection> {
    await this.allowed(owner); this.businessCurrent(owner);
    const value = capture(await Reflect.apply(owner.readSelection!, owner.models, [{workspaceId: owner.request.workspaceId,
      modelRecordId: owner.request.modelRecordId, provider: owner.request.provider, modelId: owner.request.modelId}]));
    await this.allowed(owner); this.businessCurrent(owner);
    const selected = readStrictPassiveRecord(value, ["workspaceId", "modelRecordId", "provider", "modelId", "revision"]);
    if (selected.workspaceId !== owner.request.workspaceId || selected.provider !== owner.request.provider || selected.modelId !== owner.request.modelId ||
        typeof selected.modelRecordId !== "string" || !selected.modelRecordId.trim() ||
        owner.request.modelRecordId !== undefined && selected.modelRecordId !== owner.request.modelRecordId ||
        selected.revision !== null && (typeof selected.revision !== "string" || !/^sha256:[a-f0-9]{64}$/.test(selected.revision))) throw unavailable();
    return Object.freeze(selected) as unknown as ModelDownloadRegistrationSelection;
  }
  private async save(owner: Owner, raw: CompletedModelDownload): Promise<ModelDownloadPublicModelRecord> {
    const value = completed(raw, owner.request); await this.allowed(owner);
    this.current(owner); owner.admission!.assertCurrent();
    if (owner.writeEntered) throw unavailable(); owner.writeEntered = true;
    const result = capture(await Reflect.apply(owner.register!, owner.models, [{selection: owner.selection,
      request: {workspaceId: owner.request.workspaceId, modelRecordId: owner.selection!.modelRecordId,
        provider: owner.request.provider, modelId: owner.request.modelId, source: "huggingface", displayName: owner.request.displayName ?? owner.request.modelId,
        localPath: value.localPath, artifactForm: owner.request.artifactForm ?? "full-model", inferenceMode: owner.request.inferenceMode,
        taskTags: owner.request.taskTags, metadata: {...owner.request.metadata, download: {provider: value.provider, revision: value.revision,
          downloaded: value.downloaded, fromCache: value.fromCache}}},
      control: Object.freeze({assertCurrent: () => {this.current(owner); owner.admission!.assertCurrent();},
        assertAllowed: (context?: ModelMutationPolicyContext) => this.allowed(owner, context)})}]));
    const model = normalizeModelInventoryRecord(result.model);
    if (model.workspaceId !== owner.request.workspaceId || model.modelRecordId !== owner.selection!.modelRecordId || model.modelId !== owner.request.modelId) throw unavailable();
    owner.fullModel = capture(model);
    const {localPath: _path, validationReportPath: _report, ...publicModel} = owner.fullModel;
    // Capture the acknowledged write before a later publication fence can deny.
    owner.model = Object.freeze(publicModel); return owner.model;
  }
  private legacy(owner: Owner, requireOriginal = false): OriginalModelDownloadStart {
    if (this.retainSettlement || requireOriginal) throw unavailable(); // No unbound generic fallback.
    const original = owner.admission!, selected = owner.selection!, register = owner.register!, models = owner.models!, request = owner.request,
      readSelection = owner.readSelection!;
    let write: Promise<ModelDownloadPublicModelRecord> | undefined;
    let directResult: DownloadModelResult | undefined;
    const current = () => {
      original.assertCurrent(); if (method(models, "registerDownloadedModelIfCurrent") !== register ||
          method(models, "readModelDownloadRegistrationSelection") !== readSelection ||
          method(this.options, "modelRegistryForOwner") !== this.selectModels) throw unavailable();
      const value = Reflect.apply(this.assertAccepting, this.reconciler, []);
      if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
      if (value !== undefined) throw unavailable();
    };
    const admission = Object.freeze({assertCurrent: current, async assertAllowed(context?: ModelMutationPolicyContext) {
      current(); await original.assertAllowed(context); current();
    }, ...(original.startLegacyDownload ? {startLegacyDownload: (request: Parameters<RuntimeTaskRegistryPort["startTask"]>[0]) => {
      current(); return Reflect.apply(original.startLegacyDownload!, original, [request]);
    }} : {})});
    return {kind: "legacy", request, authority: owner.authority, admission, register: async raw => {
      const value = completed(raw, request); await admission.assertAllowed(); current();
      write ??= Promise.resolve().then(async () => {
        current(); const result = capture(await Reflect.apply(register, models, [{selection: selected,
          request: {workspaceId: request.workspaceId, modelRecordId: selected.modelRecordId, provider: request.provider,
            modelId: request.modelId, source: "huggingface", displayName: request.displayName ?? request.modelId,
            localPath: value.localPath, artifactForm: request.artifactForm ?? "full-model", inferenceMode: request.inferenceMode,
            taskTags: request.taskTags, metadata: {...request.metadata, download: {provider: value.provider, revision: value.revision,
              downloaded: value.downloaded, fromCache: value.fromCache}}},
          control: Object.freeze({assertCurrent: () => admission.assertCurrent(),
            assertAllowed: (context?: ModelMutationPolicyContext) => admission.assertAllowed(context)})}]));
        const model = normalizeModelInventoryRecord(result.model);
        if (model.workspaceId !== request.workspaceId || model.modelRecordId !== selected.modelRecordId || model.modelId !== request.modelId) throw unavailable();
        directResult = capture({model, download: value});
        const {localPath: _path, validationReportPath: _report, ...publicModel} = directResult.model; return Object.freeze(publicModel);
      });
      const model = await write; await admission.assertAllowed(); current(); return model;
    }, readDirectResult: async () => {
      await admission.assertAllowed(); current(); return directResult;
    }};
  }
  public start(raw: StartModelDownloadTaskRequest, rawAuthority: ModelDownloadAuthority,
    attachOriginalAttempt?: (witness: OriginalModelSettlementWitness) => void): Promise<OriginalModelDownloadStart> {
    return this.startOwned(raw, rawAuthority, false, attachOriginalAttempt);
  }
  public startDirect(raw: StartModelDownloadTaskRequest, rawAuthority: ModelDownloadAuthority,
    attachOriginalAttempt?: (witness: OriginalModelSettlementWitness) => void): Promise<OriginalModelDownloadStart> {
    return this.startOwned(raw, rawAuthority, true, attachOriginalAttempt);
  }
  private async startOwned(raw: StartModelDownloadTaskRequest, rawAuthority: ModelDownloadAuthority, direct: boolean,
    attachOriginalAttempt?: (witness: OriginalModelSettlementWitness) => void): Promise<OriginalModelDownloadStart> {
    if (!attachOriginalAttempt) return this.startOwnedAttempt(raw, rawAuthority, direct);
    let source: {receiver: OriginalModelSettlementWitness; cache: Function} | undefined;
    let closed = false, unused = false, fault = false, confirmed = false, observing = false;
    const witness = Object.freeze({isSettled: () => {
      if (confirmed) return true;
      if (!closed || fault) return false;
      if (observing) {fault = true; return false;}
      if (unused) {confirmed = true; return true;}
      if (!source) return false;
      observing = true;
      try {
        if (method(source.receiver, "isSettled") !== source.cache) {fault = true; return false;}
        const value: unknown = Reflect.apply(source.cache, source.receiver, []);
        if (typeof value !== "boolean") {fault = true; positive(() => value); return false;}
        if (value && !fault && method(source.receiver, "isSettled") === source.cache) confirmed = true;
        return confirmed;
      } catch {fault = true; return false;}
      finally {observing = false;}
    }});
    try {
      let attached: unknown;
      try {attached = attachOriginalAttempt(witness);} catch {fault = true; throw unavailable();}
      if (attached !== undefined) {fault = true; positive(() => attached); throw unavailable();}
      try {
        return await this.startOwnedAttempt(raw, rawAuthority, direct, original => {
          if (source) {fault = true; throw unavailable();}
          const cache = method(original, "isSettled");
          if (!cache || types.isAsyncFunction(cache)) {fault = true; throw unavailable();}
          source = {receiver: original, cache};
        });
      } catch {
        // This fixed runner cannot prepare native work before creating and
        // attaching its owner. Its pre-owner refusal is an original fact,
        // never a missing task-row or status inference.
        if (!source && !fault) unused = true;
        throw unavailable();
      }
    } finally {closed = true;}
  }
  private async startOwnedAttempt(raw: StartModelDownloadTaskRequest, rawAuthority: ModelDownloadAuthority, direct: boolean,
    attachOwner?: (witness: OriginalModelSettlementWitness) => void): Promise<OriginalModelDownloadStart> {
    const request = captureOriginalModelDownloadRequest(raw), identity = authority(rawAuthority);
    if (identity.modelWriteAuthorized !== true || !this.selectModels && (!this.readSelection || !this.register)) throw unavailable();
    for (const [id, prior] of this.owners) if (prior.physical && prior.delivered && !prior.directClaims && !prior.frames && !prior.preparing) {
      if (this.owners.size < 100) break; this.owners.delete(id);
    }
    const requestId = this.createId();
    if (typeof requestId !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(requestId) || [".", ".."].includes(requestId) || this.owners.has(requestId) ||
        this.owners.size >= 100 || this.isReserved && this.isReserved(requestId) !== false) throw unavailable();
    const startedAt = this.now();
    if (typeof startedAt !== "string" || startedAt.length > 48 || !Number.isFinite(Date.parse(startedAt))) throw unavailable();
    const lease: OwnedTaskLease = Reflect.apply(this.reserve, this.reconciler, ["python"]);
    const owner: Owner = {requestId, request, authority: identity, lease, startedAt, frames: 0, directClaims: Number(direct), preparing: true,
      preparationEntered: false, issued: false, accepted: false, unused: false, physical: false, observing: false,
      retentionUncertain: false, cancelRequested: false, writeEntered: false, delivered: false};
    this.owners.set(requestId, owner);
    try {
      let confirmed = false;
      const witness: OriginalModelSettlementWitness = Object.freeze({isSettled: () => {
        if (!confirmed && !owner.retentionUncertain && owner.physical && !owner.preparing && !owner.frames && !owner.directClaims)
          confirmed = true;
        return confirmed;
      }});
      attachOwner?.(witness);
      this.observe(owner);
      this.bindModels(owner); this.current(owner);
      if (this.retainSettlement) {
        let retained: unknown;
        try {retained = Reflect.apply(this.retainSettlement, this.options, [witness]);}
        catch {owner.retentionUncertain = true; throw unavailable();}
        if (retained !== true) {
          if (retained !== false) {owner.retentionUncertain = true; positive(() => retained);}
          throw unavailable();
        }
        this.current(owner);
      }
      const rawAdmission = await Reflect.apply(this.prepareAdmission, this.options, [request, identity]); this.current(owner);
      if (!rawAdmission || types.isProxy(rawAdmission)) throw unavailable();
      const fields = readStrictPassiveRecord(rawAdmission, ["assertCurrent", "assertAllowed", "startLegacyDownload"]);
      if (Object.keys(fields).length !== 2 + Number("startLegacyDownload" in fields) || Object.values(fields).some(fn => typeof fn !== "function" || types.isProxy(fn))) throw unavailable();
      const check = () => {
        const latest = readStrictPassiveRecord(rawAdmission, ["assertCurrent", "assertAllowed", "startLegacyDownload"]);
        if (latest.assertCurrent !== fields.assertCurrent || latest.assertAllowed !== fields.assertAllowed || latest.startLegacyDownload !== fields.startLegacyDownload) throw unavailable();
        const value = Reflect.apply(fields.assertCurrent as Function, rawAdmission, []);
        if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
        if (value !== undefined) throw unavailable();
      };
      owner.admission = Object.freeze({assertCurrent: check, async assertAllowed(context?: ModelMutationPolicyContext) {
        check(); const value = await Reflect.apply(fields.assertAllowed as Function, rawAdmission, [context]); check(); if (value !== undefined) throw unavailable();
      }, ...(fields.startLegacyDownload ? {startLegacyDownload: (request: Parameters<RuntimeTaskRegistryPort["startTask"]>[0]) => {
        check(); return Reflect.apply(fields.startLegacyDownload as Function, rawAdmission, [request]);
      }} : {})});
      owner.selection = await this.select(owner);
      this.businessCurrent(owner);
      const runtime = await Reflect.apply(this.resolveTasks, this.options, []); await this.allowed(owner); this.businessCurrent(owner);
      const prepare = method(runtime, "prepareModelDownloadTask");
      if (owner.cancelRequested) throw unavailable();
      if (!prepare) {owner.unused = true; return this.legacy(owner, !!attachOwner);}
      const latest = await this.select(owner); this.businessCurrent(owner); await this.allowed(owner); this.businessCurrent(owner);
      if (JSON.stringify(latest) !== JSON.stringify(owner.selection) || method(runtime, "prepareModelDownloadTask") !== prepare) throw unavailable();
      owner.preparationEntered = true;
      const task = await Reflect.apply(prepare, runtime, [{requestId, workspaceId: request.workspaceId, taskType: TaskType.MODEL_DOWNLOAD, concurrencyClass: "io",
        payload: {provider: "transformers", modelId: request.modelId, revision: request.revision,
          inferenceMode: request.inferenceMode, taskTags: request.taskTags, artifactForm: request.artifactForm}},
      Object.freeze({assertCurrent: () => {this.current(owner); owner.admission!.assertCurrent();}, assertAllowed: () => this.allowed(owner)})]);
      if (task === undefined) {owner.unused = true; await this.allowed(owner); this.businessCurrent(owner); return this.legacy(owner, !!attachOwner);}
      owner.task = captureOriginalModelDownloadTask(task, unavailable); await this.allowed(owner);
      if (owner.cancelRequested) throw unavailable(); this.current(owner); owner.admission.assertCurrent(); owner.issued = true;
      const started = capture(await owner.task.start());
      if (started.requestId !== requestId || !["queued", "running"].includes(started.status ?? "") ||
          started.metadata?.workspaceId !== undefined && started.metadata.workspaceId !== request.workspaceId) throw unavailable();
      owner.accepted = true;
      await this.allowed(owner); this.businessCurrent(owner); return {kind: "original", value: {activity: this.activity(owner, started.status)}};
    } catch {
      if (direct) owner.directClaims = 0;
      if (!owner.preparationEntered || owner.task && positive(() => owner.task!.releaseUnused())) owner.unused = true;
      throw unavailable();
    } finally {
      // The original private transport can refuse Cancel while Start is still
      // issuing. Preserve that existing intent and forward it after the same
      // original issue frame returns, even if business permission was revoked.
      if (owner.cancelRequested && owner.task && owner.issued && !owner.cancellation) {
        try {await this.cancelOriginal(owner);} catch { /* Unknown cleanup stays retained. */ }
      }
      owner.preparing = false; this.publish(owner);
      if (owner.unused) {this.owners.delete(requestId); lease.release();}
    }
  }
  private require(input: ReadModelDownloadTaskRequest, rawAuthority: ModelDownloadAuthority): Owner {
    const request = capture(input), identity = authority(rawAuthority);
    readStrictPassiveRecord(request, ["workspaceId", "requestId"]);
    const owner = this.owners.get(request.requestId);
    if (!owner || request.workspaceId !== owner.request.workspaceId || identity.organizationId !== owner.authority.organizationId ||
        identity.principalId !== owner.authority.principalId) throw unavailable();
    return owner;
  }
  private activity(owner: Owner, status: ModelDownloadTaskActivity["status"] = "unknown"): ModelDownloadTaskActivity {
    const record = owner.terminal ?? owner.latest, progress = record?.progress;
    const safeText = (value: unknown, limit: number) => typeof value === "string" && !isUnsafePassiveText(value) ? value.slice(0, limit) : undefined;
    const number = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
    return capture({requestId: owner.requestId, workspaceId: owner.request.workspaceId!, modelId: owner.request.modelId,
      displayName: owner.request.displayName ?? owner.request.modelId, status: owner.writeEntered && !owner.model ? "failed" : record?.status ?? status,
      startedAt: owner.startedAt, updatedAt: record?.updatedAt ?? owner.startedAt, completedAt: record?.completedAt,
      ...(progress ? {progress: {message: safeText(progress.message, 240), unit: safeText(progress.unit, 20),
        current: number(progress.current), total: number(progress.total), percent: number(progress.percent) === undefined ? undefined : Math.min(100, progress.percent!)}} : {}),
      ...(owner.model ? {model: owner.model} : {}),
      ...(owner.writeEntered && !owner.model ? {error: {code: "model_registration_unconfirmed",
        message: "The downloaded model could not be saved. Its result is retained.", retryable: false}} :
        record?.status === "failed" ? {error: {code: "model_download_failed", message: "The model download could not be completed.", retryable: false}} : {})});
  }
  public read(input: ReadModelDownloadTaskRequest, identity: ModelDownloadAuthority): Promise<ReadModelDownloadTaskResult> {
    return this.readOwned(input, identity, true);
  }
  private async readOwned(input: ReadModelDownloadTaskRequest, identity: ModelDownloadAuthority, delivered: boolean): Promise<ReadModelDownloadTaskResult> {
    const owner = this.require(input, identity);
    await this.allowed(owner); this.businessCurrent(owner);
    while (owner.statusFlight) {
      const pending = owner.statusFlight; await pending;
      if (owner.statusFlight === pending) owner.statusFlight = undefined;
      await this.allowed(owner); this.businessCurrent(owner);
    }
    if (owner.readFlight) {const result = await owner.readFlight; await this.allowed(owner); this.businessCurrent(owner);
      if (delivered && owner.terminal && (owner.model || owner.terminal.status !== "succeeded")) owner.delivered = true; return result;}
    owner.readFlight = this.frame(owner, async () => {
      await this.allowed(owner); this.businessCurrent(owner);
      if (!owner.task || !owner.accepted) return {activity: this.activity(owner)};
      if (!owner.terminal) {
        const record = capture(await owner.task.read());
        if ("recordType" in record || record.requestId !== owner.requestId || record.workspaceId !== owner.request.workspaceId ||
            record.taskType !== TaskType.MODEL_DOWNLOAD || !["queued", "running", "succeeded", "failed", "cancelled"].includes(record.status)) throw unavailable();
        owner.latest = record;
        if (["succeeded", "failed", "cancelled"].includes(record.status)) owner.terminal = record;
        await this.allowed(owner); this.businessCurrent(owner);
        if (!owner.terminal) return {activity: this.activity(owner, record.status)};
      }
      if (owner.terminal.status === "succeeded" && !owner.model) {
        if (!owner.completed) {
          const result = await owner.task.readCompleted();
          if (!result) {this.businessCurrent(owner); return {activity: this.activity(owner)};}
          owner.completed = completed(result, owner.request);
        }
        await this.allowed(owner); this.businessCurrent(owner);
        owner.registration ??= Promise.resolve().then(() => this.save(owner, owner.completed!));
        try {await owner.registration;}
        catch (error) {
          if (!owner.writeEntered) {owner.registration = undefined; throw error;}
          await this.allowed(owner); this.businessCurrent(owner); return {activity: this.activity(owner)};
        }
      }
      await this.allowed(owner); this.businessCurrent(owner); return {activity: this.activity(owner)};
    });
    try {
      const result = await owner.readFlight; await this.allowed(owner); this.businessCurrent(owner);
      if (delivered && owner.terminal && (owner.model || owner.terminal.status === "failed" || owner.terminal.status === "cancelled")) owner.delivered = true;
      return result;
    }
    finally {owner.readFlight = undefined;}
  }
  /** Private existing imperative response; no shared registry lookup or public status paths. */
  public async readDirectResult(input: ReadModelDownloadTaskRequest, identity: ModelDownloadAuthority): Promise<DownloadModelResult> {
    if (authority(identity).modelWriteAuthorized !== true) throw unavailable();
    await this.readOwned(input, identity, false);
    const owner = this.require(input, identity); await this.allowed(owner); this.businessCurrent(owner);
    if (!owner.fullModel || !owner.completed) throw unavailable();
    return capture({model: owner.fullModel, download: owner.completed});
  }
  /** Closes only the bounded result pin, never original native/resource custody. */
  public finishDirectResult(input: ReadModelDownloadTaskRequest, identity: ModelDownloadAuthority, delivered: boolean): void {
    const owner = this.require(input, identity);
    try {
      if (delivered) {this.businessCurrent(owner); if (!owner.fullModel || !owner.completed) throw unavailable(); owner.delivered = true;}
    } finally {owner.directClaims = Math.max(0, owner.directClaims - 1);}
  }
  /** Ordinary status polling never starts result retrieval or Model registration. */
  public async readStatus(input: ReadModelDownloadTaskRequest, identity: ModelDownloadAuthority): Promise<ReadModelDownloadTaskResult> {
    const owner = this.require(input, identity); await this.allowed(owner); this.businessCurrent(owner);
    if (owner.readFlight) {
      const result = await owner.readFlight; await this.allowed(owner); this.businessCurrent(owner); return result;
    }
    const flight = owner.statusFlight ??= this.frame(owner, async () => {
      await this.allowed(owner); this.businessCurrent(owner);
      if (owner.task && owner.accepted && !owner.terminal) {
        const record = capture(await owner.task.read());
        if ("recordType" in record || record.requestId !== owner.requestId || record.workspaceId !== owner.request.workspaceId ||
            record.taskType !== TaskType.MODEL_DOWNLOAD || !["queued", "running", "succeeded", "failed", "cancelled"].includes(record.status)) throw unavailable();
        owner.latest = record;
        if (["succeeded", "failed", "cancelled"].includes(record.status)) owner.terminal = record;
      }
      await this.allowed(owner); this.businessCurrent(owner); return {activity: this.activity(owner)};
    });
    try {
      const result = await flight; await this.allowed(owner); this.businessCurrent(owner);
      if (owner.terminal && (owner.model || owner.terminal.status === "failed" || owner.terminal.status === "cancelled")) owner.delivered = true;
      return result;
    } finally {if (owner.statusFlight === flight) owner.statusFlight = undefined;}
  }
  public async cancel(input: CancelModelDownloadTaskRequest, rawAuthority: ModelDownloadAuthority): Promise<CancelModelDownloadTaskResult> {
    const identity = authority(rawAuthority), owner = this.require(input, identity);
    if (identity.modelWriteAuthorized !== true) throw unavailable();
    const result = await this.cancelOriginal(owner);
    await this.allowed(owner); this.businessCurrent(owner); return {activity: this.activity(owner, result?.status), cancelled: result?.cancelled === true};
  }
  public async list(raw: ListModelDownloadTasksRequest, identity: ModelDownloadAuthority): Promise<ListModelDownloadTasksResult> {
    const input = capture(raw); readStrictPassiveRecord(input, ["workspaceId", "includeCompleted", "limit"]);
    const request = normalizeListModelDownloadTasksRequest(input), actor = authority(identity), activities: ModelDownloadTaskActivity[] = [], selected: Owner[] = [];
    for (const owner of this.owners.values()) {
      if (owner.request.workspaceId !== request.workspaceId || owner.authority.organizationId !== actor.organizationId || owner.authority.principalId !== actor.principalId) continue;
      const input = {workspaceId: request.workspaceId, requestId: owner.requestId};
      const value = (await (this.automaticRegistration ? this.read(input, actor) : this.readStatus(input, actor))).activity;
      this.businessCurrent(owner);
      if (request.includeCompleted !== false || !["succeeded", "failed", "cancelled"].includes(value.status)) {activities.push(value); selected.push(owner);}
      if (activities.length >= request.limit!) break;
    }
    for (const owner of selected) this.businessCurrent(owner);
    return {activities};
  }
}
