/** Private normal-training execution; file/result/Save rights remain separate. */
import {randomUUID} from "node:crypto";
import {types} from "node:util";
import {isWorkspaceId} from "../../../contracts/workspace";
import {TaskType, type StartRuntimeTaskRequest, type RuntimeTaskRecord} from "../../../contracts/runtime";
import type {ModelTrainingRequest} from "../../../contracts/model";
import type {RuntimeTaskRegistryPort, RuntimeOrdinaryTrainingTaskAdmission, PreparedRuntimeOrdinaryTrainingTask} from "../../ports/runtime";
import {captureOriginalModelData, originalModelMethod, originalModelPositive,
  captureOriginalModelOrdinaryTrainingTask} from "./original-model-task-support";

/** Private cached fact only; no task ID, control, IO or result authority. */
export interface OriginalTrainingSettlementWitness {isSettled(): boolean;}
export interface OriginalOrdinaryTrainingOptions {
  prepareAdmission(request: Readonly<ModelTrainingRequest>): Promise<RuntimeOrdinaryTrainingTaskAdmission>;
  createId?(): string;
  /** Trusted synchronous registration before native preparation. */
  retainSettlement?(witness: OriginalTrainingSettlementWitness): boolean;
}
const unavailable = () => new Error("The original training operation could not be confirmed.");
const copy = <T>(value: T): T => captureOriginalModelData(value, unavailable);
const method = <T extends object, K extends keyof T>(value: T, key: K): T[K] | undefined => originalModelMethod(value, key, unavailable);
export class OriginalOrdinaryTrainingPermissionUnavailable extends Error {
  public constructor() {super("The original training result is not available with the current permission.");}
}

export class OriginalOrdinaryTrainingSession {
  public readonly requestId: string;
  public readonly request: Readonly<ModelTrainingRequest>;
  private readonly prepareAdmission: OriginalOrdinaryTrainingOptions["prepareAdmission"];
  private readonly prepareTask: NonNullable<RuntimeTaskRegistryPort["prepareOrdinaryTrainingTask"]>;
  private readonly retainSettlement?: OriginalOrdinaryTrainingOptions["retainSettlement"];
  private readonly settlementWitness: OriginalTrainingSettlementWitness = Object.freeze({isSettled: () => this.settled});
  private retentionUncertain = false;
  private retained = false;
  private applicationStartClosed = false;
  private applicationCleanupComplete = false;
  private admission?: RuntimeOrdinaryTrainingTaskAdmission;
  private currentMethod?: () => void;
  private allowedMethod?: () => Promise<void>;
  private task?: PreparedRuntimeOrdinaryTrainingTask;
  private terminal?: RuntimeTaskRecord;
  private controls = 0;
  private businessFrames = 0;
  private preparing = false;
  private preparationEntered = false;
  private issueEntered = false;
  private unused = false;
  private native = false;
  private stopped = false;
  private settled = false;
  private unknownIdentity = false;

  public constructor(private readonly options: OriginalOrdinaryTrainingOptions,
    private readonly registry: RuntimeTaskRegistryPort, raw: ModelTrainingRequest,
    private readonly isOriginal: () => boolean) {
    this.request = copy(raw);
    const prepare = method(options, "prepareAdmission"), create = method(options, "createId");
    const task = method(registry, "prepareOrdinaryTrainingTask");
    if (!prepare || !task || !isWorkspaceId(this.request.workspaceId)) throw unavailable();
    const id = create ? Reflect.apply(create, options, []) : randomUUID();
    if (typeof id !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(id) || [".", ".."].includes(id)) throw unavailable();
    this.requestId = id; this.prepareAdmission = prepare; this.prepareTask = task;
    this.retainSettlement = method(options, "retainSettlement");
  }

  private current(): void {
    if (!this.isOriginal() || method(this.options, "prepareAdmission") !== this.prepareAdmission ||
        method(this.registry, "prepareOrdinaryTrainingTask") !== this.prepareTask ||
        method(this.options, "retainSettlement") !== this.retainSettlement) throw unavailable();
    if (this.admission) {
      if (method(this.admission, "assertCurrent") !== this.currentMethod ||
          method(this.admission, "assertAllowed") !== this.allowedMethod) throw unavailable();
      const value: unknown = Reflect.apply(this.currentMethod!, this.admission, []);
      if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
      if (value !== undefined) throw unavailable();
    }
  }
  public async admit(): Promise<void> {
    this.current();
    const raw = await Reflect.apply(this.prepareAdmission, this.options, [this.request]); this.current();
    const current = method(raw, "assertCurrent"), allowed = method(raw, "assertAllowed");
    if (!current || !allowed) throw unavailable();
    this.admission = raw; this.currentMethod = current; this.allowedMethod = allowed;
    await this.authorize();
  }
  private async authorize(): Promise<void> {
    let value: unknown;
    try {
      this.current(); if (!this.admission || !this.allowedMethod) throw unavailable();
      value = await Reflect.apply(this.allowedMethod, this.admission, []);
      this.current();
    }
    catch {throw new OriginalOrdinaryTrainingPermissionUnavailable();}
    if (value !== undefined) throw new OriginalOrdinaryTrainingPermissionUnavailable();
  }
  public async assertAllowed(): Promise<void> {await this.authorize();}
  public get busy(): boolean {return this.preparing || this.controls > 0 || this.businessFrames > 0;}
  private publish(): void {
    if (this.applicationStartClosed && this.applicationCleanupComplete &&
        !this.retentionUncertain && !this.preparing && !this.controls && !this.businessFrames &&
        (this.unused || (this.native || this.stopped) && !this.unknownIdentity)) this.settled = true;
  }
  /** Original application runner only, after its complete start frame exits. */
  public afterApplicationStart(): void {
    this.applicationStartClosed = true;
    // Closing the original runner before native preparation fences any future
    // use of this exact session; cleanup still requires its separate proof.
    if (!this.preparationEntered) this.unused = true;
    this.publish();
  }
  /** Original application cleanup continuation only, after required owned
   * staging cleanup succeeds. Native exit or a status/read ACK is insufficient.
   * Intentionally retained result output keeps its separate Save/review owner. */
  public afterApplicationCleanup(): void {this.applicationCleanupComplete = true; this.publish();}
  public async business<T>(operation: () => Promise<T>): Promise<T> {
    this.businessFrames++;
    try {await this.authorize(); const value = await operation(); await this.authorize(); return value;}
    finally {this.businessFrames--; this.publish();}
  }
  public async start(command: StartRuntimeTaskRequest) {
    if (this.preparationEntered || this.preparing || this.issueEntered || this.unused) throw unavailable();
    if (command.requestId !== this.requestId || command.workspaceId !== this.request.workspaceId ||
        command.taskType !== TaskType.MODEL_TRAINING) throw unavailable();
    const captured = copy(command); this.preparing = true; this.controls++;
    try {
      await this.authorize();
      if (this.retainSettlement) {
        let retained: unknown;
        try {retained = Reflect.apply(this.retainSettlement, this.options, [this.settlementWitness]);}
        catch {this.retentionUncertain = true; throw unavailable();}
        if (retained !== true) {
          if (retained === false) this.unused = true;
          else {this.retentionUncertain = true; originalModelPositive(() => retained);}
          throw unavailable();
        }
        this.retained = true;
        // Registration is no grant; repeat business checks before native entry.
        await this.authorize();
      }
      this.preparationEntered = true;
      const scoped = Object.freeze({assertCurrent: () => this.current(), assertAllowed: () => this.authorize()});
      const raw = await Reflect.apply(this.prepareTask, this.registry, [captured, scoped]);
      if (raw === undefined) {this.unused = true; throw unavailable();}
      this.task = captureOriginalModelOrdinaryTrainingTask(raw, unavailable);
      // Capture the original producer's pure nonissue control before current
      // business state can withdraw. Its historical return is not a grant.
      this.current();
      await this.authorize(); this.issueEntered = true;
      const value = copy(await this.task.start());
      if (value.requestId !== this.requestId) {this.unknownIdentity = true; throw unavailable();}
      await this.authorize(); return value;
    } catch (error) {
      if (this.retained && !this.preparationEntered) this.unused = true;
      if (this.task && originalModelPositive(() => this.task!.releaseUnused())) this.unused = true;
      throw error;
    } finally {this.controls--; this.preparing = false; this.publish();}
  }
  public provesUnused(): boolean {
    if (this.preparing || this.controls || this.businessFrames) return false;
    return this.unused || !this.preparationEntered;
  }
  public async read(): Promise<RuntimeTaskRecord> {
    if (!this.task || !this.issueEntered) throw unavailable();
    this.controls++;
    try {
      const value = this.terminal ?? copy(await this.task.read());
      if ("recordType" in value || value.requestId !== this.requestId || value.workspaceId !== this.request.workspaceId ||
          value.taskType !== TaskType.MODEL_TRAINING) {this.unknownIdentity = true; throw unavailable();}
      if (["succeeded", "failed", "cancelled"].includes(value.status)) this.terminal ??= value;
      return value;
    } finally {this.controls--; this.publish();}
  }
  /** Physical observation does not renew permission to receive a result. */
  public async refreshExecution(): Promise<boolean> {
    if (this.native) return true;
    if (!this.task || this.unknownIdentity) return false;
    this.controls++;
    try {
      const done = await this.task.refreshSettlement();
      if (done === true && originalModelPositive(() => this.task!.isSettled())) this.native = true;
      return this.native;
    } finally {this.controls--; this.publish();}
  }
  public async cancel() {
    if (!this.task || !this.issueEntered) throw unavailable();
    this.controls++;
    try {return copy(await this.task.cancel());}
    finally {this.controls--; this.publish();}
  }
  public get safeToClean(): boolean {return this.native || this.stopped || this.provesUnused();}
  public isSettled(): boolean {return this.settled;}
  /** Only the existing lease's trusted proved-runtime-stop continuation calls this. */
  public afterRuntimeStopped(): void {
    if (!this.isOriginal() || this.preparing || this.controls || this.businessFrames) throw unavailable();
    this.stopped = true; this.publish();
  }
}
