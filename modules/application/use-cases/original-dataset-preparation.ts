/** Optional original Dataset lifecycle; source/output and Save rights remain separate. */
import {randomUUID} from "node:crypto";
import {isAbsolute} from "node:path";
import {types} from "node:util";
import {readStrictPassiveRecord} from "../../contracts/shared";
import {TaskType, type StartRuntimeTaskRequest, type RuntimeTaskRecord} from "../../contracts/runtime";
import {isWorkspaceId} from "../../contracts/workspace";
import type {ApplicationRequestContext} from "../ports";
import type {RuntimeDatasetTaskAdmission, RuntimeTaskRegistryPort, PreparedRuntimeDatasetTask} from "../ports/runtime";
import type {PrepareTrainingDatasetFromArtifactsCommand} from "./prepare-training-dataset-from-artifacts.use-case";
import {captureOriginalDatasetData as copy, captureOriginalDatasetTask, originalDatasetMethod as method,
  originalDatasetPositive as positive, originalDatasetUnavailable as unavailable} from "./original-dataset-data";

/** Cached observation only. It performs no task, policy, file or native work. */
export interface OriginalDatasetSettlementWitness {isSettled(): boolean;}
export interface OriginalDatasetPreparationOptions {
  prepareAdmission(command: Readonly<PrepareTrainingDatasetFromArtifactsCommand>,
    context: Readonly<ApplicationRequestContext>): Promise<RuntimeDatasetTaskAdmission>;
  createId?(): string;
  retainSettlement?(witness: OriginalDatasetSettlementWitness): boolean;
}
export class OriginalDatasetPermissionUnavailable extends Error {
  public constructor() {super("The original Dataset result is not available with the current permission.");}
}

export class OriginalDatasetPreparationSession {
  public readonly requestId: string;
  public readonly command: Readonly<PrepareTrainingDatasetFromArtifactsCommand>;
  public readonly context: Readonly<ApplicationRequestContext>;
  private readonly prepareAdmission: OriginalDatasetPreparationOptions["prepareAdmission"];
  private readonly prepareTask: NonNullable<RuntimeTaskRegistryPort["prepareDatasetTask"]>;
  private readonly retainSettlement?: OriginalDatasetPreparationOptions["retainSettlement"];
  private readonly witness: OriginalDatasetSettlementWitness = Object.freeze({isSettled: () => this.settled});
  private admission?: RuntimeDatasetTaskAdmission;
  private currentMethod?: () => void;
  private allowedMethod?: () => Promise<void>;
  private task?: PreparedRuntimeDatasetTask;
  private terminal?: RuntimeTaskRecord;
  private preparing = false;
  private preparationEntered = false;
  private issueEntered = false;
  private controls = 0;
  private businessFrames = 0;
  private startClosed = false;
  private stagingEntered = false;
  private allocationEntered = false;
  private stagingFrame = false;
  private stagingRoot?: string;
  private cleanupComplete = false;
  private retentionUncertain = false;
  private unknownIdentity = false;
  private unused = false;
  private native = false;
  private stopped = false;
  private settled = false;

  public constructor(private readonly options: OriginalDatasetPreparationOptions,
    private readonly registry: RuntimeTaskRegistryPort, command: PrepareTrainingDatasetFromArtifactsCommand,
    context: ApplicationRequestContext, private readonly isOriginal: () => boolean) {
    this.command = copy(command); this.context = copy(context);
    readStrictPassiveRecord(this.command, ["sourceArtifactIds", "preparation", "recipe", "split", "output", "quality", "advanced"]);
    readStrictPassiveRecord(this.context, ["requestId", "correlationId", "organizationId", "principalId", "workspaceId"]);
    const prepare = method(options, "prepareAdmission"), create = method(options, "createId"), task = method(registry, "prepareDatasetTask");
    if (!prepare || !task || !isWorkspaceId(this.context.workspaceId)) throw unavailable();
    const id = create ? Reflect.apply(create, options, []) : randomUUID();
    if (typeof id !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(id) || [".", ".."].includes(id)) throw unavailable();
    this.requestId = id; this.prepareAdmission = prepare; this.prepareTask = task;
    this.retainSettlement = method(options, "retainSettlement");
  }

  public matches(context?: ApplicationRequestContext): boolean {
    return !!context && context.workspaceId === this.context.workspaceId && context.organizationId === this.context.organizationId &&
      context.principalId === this.context.principalId;
  }
  private current(): void {
    if (!this.isOriginal() || method(this.options, "prepareAdmission") !== this.prepareAdmission ||
        method(this.options, "retainSettlement") !== this.retainSettlement || method(this.registry, "prepareDatasetTask") !== this.prepareTask) throw unavailable();
    if (this.admission) {
      if (method(this.admission, "assertCurrent") !== this.currentMethod || method(this.admission, "assertAllowed") !== this.allowedMethod) throw unavailable();
      const result: unknown = Reflect.apply(this.currentMethod!, this.admission, []);
      if (types.isPromise(result)) void Promise.prototype.then.call(result, undefined, () => {});
      if (result !== undefined) throw unavailable();
    }
  }
  public async assertAllowed(): Promise<void> {
    try {
      this.current(); if (!this.admission || !this.allowedMethod) throw unavailable();
      if (await Reflect.apply(this.allowedMethod, this.admission, []) !== undefined) throw unavailable();
      this.current();
    } catch {throw new OriginalDatasetPermissionUnavailable();}
  }
  public async admit(): Promise<void> {
    if (this.admission || this.preparing || this.startClosed) throw unavailable();
    this.current(); this.controls++;
    try {
      const admission = await Reflect.apply(this.prepareAdmission, this.options, [this.command, this.context]); this.current();
      const current = method(admission, "assertCurrent"), allowed = method(admission, "assertAllowed");
      if (!current || !allowed) throw unavailable();
      this.admission = admission; this.currentMethod = current; this.allowedMethod = allowed;
      await this.assertAllowed();
      if (this.retainSettlement) {
        let result: unknown;
        try {result = Reflect.apply(this.retainSettlement, this.options, [this.witness]);}
        catch {this.retentionUncertain = true; throw unavailable();}
        if (result !== true) {
          if (result !== false) {this.retentionUncertain = true; positive(() => result);}
          throw unavailable();
        }
        await this.assertAllowed();
      }
    } finally {this.controls--; this.publish();}
  }
  public get busy(): boolean {return this.preparing || this.controls > 0 || this.businessFrames > 0 || this.stagingFrame;}
  private publish(): void {
    if (this.startClosed && this.cleanupComplete && !this.retentionUncertain && !this.busy &&
        (this.unused || (this.native || this.stopped) && !this.unknownIdentity)) this.settled = true;
  }
  public afterApplicationStart(): void {
    this.startClosed = true;
    if (!this.preparationEntered) this.unused = true;
    if (!this.allocationEntered) this.cleanupComplete = true;
    this.publish();
  }
  public async business<T>(operation: () => Promise<T>): Promise<T> {
    this.businessFrames++;
    try {await this.assertAllowed(); const value = await operation(); await this.assertAllowed(); return value;}
    finally {this.businessFrames--; this.publish();}
  }
  public beginStaging(): void {
    this.current(); if (this.stagingEntered || this.startClosed) throw unavailable();
    this.stagingEntered = true; this.stagingFrame = true;
  }
  public stagingCreated(root: string): void {
    if (!this.stagingFrame || this.stagingRoot || typeof root !== "string" || !isAbsolute(root) || /[\u0000-\u001f\u007f]/.test(root)) throw unavailable();
    this.allocationEntered = true; this.stagingRoot = root;
  }
  /** Actual original allocator entry only; a lost return remains uncertain. */
  public beforeStagingAllocation(): void {
    this.current(); if (!this.stagingFrame || this.allocationEntered) throw unavailable();
    this.allocationEntered = true;
  }
  public afterStagingFrame(): void {this.stagingFrame = false; this.publish();}
  /** Called only by the exact successful owned cleanup continuation. */
  public afterStagingCleanup(root: string): void {
    if (root !== this.stagingRoot || !this.safeToClean) throw unavailable();
    this.cleanupComplete = true; this.publish();
  }
  public get root(): string | undefined {return this.stagingRoot;}
  public get cleanupPending(): boolean {return this.allocationEntered && !this.cleanupComplete;}
  public provesUnused(): boolean {return !this.preparing && !this.controls && (this.unused || !this.preparationEntered);}
  public get safeToClean(): boolean {return !this.preparing && this.controls === 0 &&
    (this.native || this.stopped || this.unused || !this.preparationEntered);}

  public async start(raw: StartRuntimeTaskRequest) {
    if (this.preparationEntered || this.preparing || this.issueEntered || this.unused || this.startClosed) throw unavailable();
    const command = copy(raw);
    readStrictPassiveRecord(command, ["requestId", "workspaceId", "taskType", "payload", "metadata", "concurrencyClass"]);
    if (command.requestId !== this.requestId || command.workspaceId !== this.context.workspaceId || command.taskType !== TaskType.DATASET_PREPARATION) throw unavailable();
    this.preparing = true; this.controls++;
    try {
      await this.assertAllowed(); this.preparationEntered = true;
      const scoped = Object.freeze({assertCurrent: () => this.current(), assertAllowed: () => this.assertAllowed()});
      const task = await Reflect.apply(this.prepareTask, this.registry, [command, scoped]);
      if (task === undefined) {this.unused = true; throw unavailable();}
      this.task = captureOriginalDatasetTask(task);
      this.current(); await this.assertAllowed(); this.issueEntered = true;
      const result = copy(await this.task.start());
      if (result.requestId !== this.requestId || typeof result.status !== "string" || !["queued", "running"].includes(result.status) ||
          result.metadata?.workspaceId !== undefined && result.metadata.workspaceId !== this.context.workspaceId) {this.unknownIdentity = true; throw unavailable();}
      await this.assertAllowed(); return result;
    } catch (error) {
      if (this.task && positive(() => this.task!.releaseUnused())) this.unused = true;
      throw error;
    } finally {this.controls--; this.preparing = false; this.publish();}
  }
  public async read(): Promise<RuntimeTaskRecord> {
    if (!this.task || !this.issueEntered) throw unavailable();
    this.controls++;
    try {
      await this.assertAllowed();
      const result = this.terminal ?? copy(await this.task.read());
      if ("recordType" in result || result.requestId !== this.requestId || result.workspaceId !== this.context.workspaceId ||
          result.taskType !== TaskType.DATASET_PREPARATION || result.metadata?.workspaceId !== undefined &&
          result.metadata.workspaceId !== this.context.workspaceId) {this.unknownIdentity = true; throw unavailable();}
      if (["succeeded", "failed", "cancelled"].includes(result.status)) this.terminal ??= result;
      await this.assertAllowed(); return result;
    } finally {this.controls--; this.publish();}
  }
  public async refreshExecution(): Promise<boolean> {
    if (this.native) return true;
    if (!this.task || this.unknownIdentity) return false;
    this.controls++;
    try {
      if (await this.task.refreshSettlement() === true && positive(() => this.task!.isSettled())) this.native = true;
      return this.native;
    } finally {this.controls--; this.publish();}
  }
  /** Internal original cancellation; public callers separately require business admission. */
  public async cancel() {
    if (!this.task || !this.issueEntered) throw unavailable();
    this.controls++;
    try {
      const result = copy(await this.task.cancel());
      if (result.requestId !== this.requestId || typeof result.cancelled !== "boolean") {this.unknownIdentity = true; throw unavailable();}
      return result;
    }
    finally {this.controls--; this.publish();}
  }
  public afterRuntimeStopped(): void {
    if (!this.isOriginal() || this.busy) throw unavailable();
    this.stopped = true; this.publish();
  }
  public isSettled(): boolean {return this.settled;}
  /** Inert private handoff; contains no task, business or filesystem methods. */
  public getSettlementWitness(): OriginalDatasetSettlementWitness {return this.witness;}
}
