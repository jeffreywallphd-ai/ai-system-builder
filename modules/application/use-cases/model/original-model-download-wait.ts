import {setTimeout as sleep} from "node:timers/promises";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {captureOriginalModelData} from "./original-model-task-support";

/** Trusted host caller-wait policy. It supplies no native resource proof. */
export interface ModelDownloadWaitPolicy {readonly timeoutMs: number; readonly pollIntervalMs: number;}
/** Pure policy snapshot; no timer or cancellation controller is started. */
export function captureModelDownloadWaitPolicy(raw: ModelDownloadWaitPolicy): Readonly<ModelDownloadWaitPolicy> {
  const value = readStrictPassiveRecord(captureOriginalModelData(raw, () => new Error("Invalid model download wait policy.")), ["timeoutMs", "pollIntervalMs"]);
  if (!Number.isSafeInteger(value.timeoutMs) || (value.timeoutMs as number) < 1000 || (value.timeoutMs as number) > 2147483647 ||
      !Number.isSafeInteger(value.pollIntervalMs) || (value.pollIntervalMs as number) < 10 || (value.pollIntervalMs as number) > 10000)
    throw new Error("Invalid model download wait policy.");
  return Object.freeze(value as unknown as ModelDownloadWaitPolicy);
}
export class OriginalModelDownloadWait {
  private readonly policy: ModelDownloadWaitPolicy;
  private readonly abort = new AbortController();
  private timer?: ReturnType<typeof setTimeout>;
  private deadline?: Promise<never>;
  public expired = false;
  public constructor(raw: ModelDownloadWaitPolicy) {
    this.policy = captureModelDownloadWaitPolicy(raw);
  }
  public start(): void {
    if (this.deadline) throw new Error("The model download wait has already started.");
    this.deadline = new Promise<never>((_resolve, reject) => {
      this.timer = setTimeout(() => {this.expired = true; reject(new Error("Model download timed out. Its original task remains owned."));}, this.policy.timeoutMs);
    });
    void this.deadline.catch(() => undefined);
  }
  public race<T>(operation: Promise<T>): Promise<T> {
    if (!this.deadline) throw new Error("The model download wait has not started.");
    return Promise.race([operation, this.deadline]);
  }
  public pause(): Promise<void> {return this.race(sleep(this.policy.pollIntervalMs, undefined, {signal: this.abort.signal}));}
  public close(): void {if (this.timer) clearTimeout(this.timer); this.abort.abort();}
}
