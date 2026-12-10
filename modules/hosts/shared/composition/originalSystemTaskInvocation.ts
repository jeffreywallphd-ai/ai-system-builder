/** Original System continuations only. This accounting grants no authority. */
import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import type {HeadlessAutomationInvocation} from "../../../application/ports/headless-automation";
import type {SystemDeploymentRuntimePort} from "../../../application/ports/system-deployment";
import {originalModelMethod, originalModelServiceMethod} from "../../../application/use-cases/model/original-model-task-support";
import {captureHeadlessAssetPlanningMethod} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {observeOriginalHeadlessPromise} from "./originalHeadlessPromise";

export interface OriginalSystemTaskCapture {
  /** Attach the actual original background continuation inside its owner. */
  track(pending: unknown): boolean;
  /** Register an inert original capability before invoking its effects. */
  retain(invocation: HeadlessAutomationInvocation<unknown>): boolean;
  /** Original owner could not prove cleanup or a native contract. Sticky. */
  uncertain(): void;
}
export interface OriginalSystemTaskSource<T> {
  invoke(capture: OriginalSystemTaskCapture): Promise<T>;
  /** Pure original source/method fence. Never a storage-backed permission read. */
  isCurrent(): boolean;
}
const maximumOriginals = 256; // Same original settlement-group ceiling.
const unavailable = () => new Error("Original System task ownership is unavailable.");
export type RetainOriginalSystemTask = (invocation: HeadlessAutomationInvocation<unknown>) => boolean;

/** The selected path cannot fall back to an unregistered operation. */
export async function invokeOriginalSystemTask<T>(retain: RetainOriginalSystemTask | undefined,
  source: {invoke(capture?: OriginalSystemTaskCapture): Promise<T>; isCurrent(): boolean}): Promise<T> {
  if (!retain) return source.invoke();
  const invocation = prepareOriginalSystemTaskInvocation(source);
  if (!invocation || types.isProxy(retain)) throw unavailable();
  const accepted: unknown = retain(invocation);
  if (accepted !== true) {
    observeOriginalHeadlessPromise(accepted, () => undefined, () => undefined);
    throw unavailable();
  }
  return invocation.invoke();
}

/** Preserve original methods and the optional private factory through internal
 * wrappers. Capture runs no factory; selected entry rechecks original identity. */
export function captureOriginalSystemRuntime(raw: unknown): SystemDeploymentRuntimePort {
  if (!raw || typeof raw !== "object" || types.isProxy(raw)) throw unavailable();
  const original = raw as SystemDeploymentRuntimePort;
  const keys = ["inspect", "activate", "deactivate", "health", "start", "cancel", "supportsRuntimeProfile"] as const;
  const methods = keys.map(key => ({key, method: captureHeadlessAssetPlanningMethod(original, key)}));
  if (methods.some(value => !value.method)) throw unavailable();
  const runtime = Object.fromEntries(methods.map(({key,method}) => [key,
    (...args: unknown[]) => Reflect.apply(method!, raw, args)])) as unknown as SystemDeploymentRuntimePort;
  const factory = originalModelMethod(original, "prepareOriginalSystemRuntimeInvocation", unavailable);
  const identities = factory ? keys.map(key => ({key, method: originalModelServiceMethod(original, key, unavailable)})) : [];
  if (factory) Object.defineProperty(runtime, "prepareOriginalSystemRuntimeInvocation", {value:
    (...args: unknown[]) => {
      if (originalModelMethod(original, "prepareOriginalSystemRuntimeInvocation", unavailable) !== factory ||
          identities.some(({key,method}) => originalModelServiceMethod(original, key, unavailable) !== method)) return;
      const result: unknown = Reflect.apply(factory, raw, args);
      if (types.isPromise(result)) {observeOriginalHeadlessPromise(result, () => undefined, () => undefined); return;}
      return result;
    }});
  return Object.freeze(runtime);
}
type Child = {receiver: HeadlessAutomationInvocation<unknown>; invoke: Function; cache: Function};
type Observed = {ok: true; value: unknown} | {ok: false};
function observe(pending: unknown): Promise<Observed> | undefined {
  const result = observeOriginalHeadlessPromise(pending, value => ({ok: true, value}), () => ({ok: false}));
  if (!result || Object.getOwnPropertyDescriptor(pending, "then")) return;
  return result as Promise<Observed>;
}
function originalResult<T>(value: unknown): T {
  if (typeof value === "function" || value && typeof value === "object" && types.isProxy(value)) throw unavailable();
  if (value && typeof value === "object") {
    // Private replies may contain their original publication method. Validate
    // passive own fields, without cloning away that method's original receiver.
    const keys = Object.keys(value);
    if (keys.length > 128 || "then" in value) throw unavailable();
    readStrictPassiveRecord(value, keys);
  }
  return value as T;
}

/** Invoke only the same trusted source. Cache observation starts no work, makes
 * no status/policy calls and never borrows another task's completion. */
export function prepareOriginalSystemTaskInvocation<T>(source: OriginalSystemTaskSource<T>): HeadlessAutomationInvocation<T> | undefined {
  try {
    const fields = readStrictPassiveRecord(source, ["invoke", "isCurrent"]);
    const invoke = originalModelMethod(source, "invoke", unavailable), current = originalModelMethod(source, "isCurrent", unavailable);
    if (Object.keys(fields).length !== 2 || !invoke || !current || types.isAsyncFunction(current)) return;
    const same = () => originalModelMethod(source, "invoke", unavailable) === invoke &&
      originalModelMethod(source, "isCurrent", unavailable) === current;
    let used = false, closed = false, fault = false, unused = false, confirmed = false, observing = false;
    const backgrounds = new Set<object>(), children = new Map<object, Child>();
    const accepting = () => used && !confirmed && !fault && (!closed || backgrounds.size > 0 || children.size > 0);
    const capture: OriginalSystemTaskCapture = Object.freeze({
      track(pending: unknown) {
        if (!accepting()) {if (!confirmed) fault = true; return false;}
        if (backgrounds.has(pending as object)) return true;
        if (backgrounds.size + children.size >= maximumOriginals) {fault = true; return false;}
        backgrounds.add(pending as object);
        const observed = observeOriginalHeadlessPromise(pending,
          () => {backgrounds.delete(pending as object);}, () => {fault = true; backgrounds.delete(pending as object);});
        if (!observed || Object.getOwnPropertyDescriptor(pending, "then")) {
          backgrounds.delete(pending as object); fault = true; return false;
        }
        return true;
      },
      retain(raw: HeadlessAutomationInvocation<unknown>) {
        if (!accepting()) {if (!confirmed) fault = true; return false;}
        try {
          if (raw === result || !raw || types.isProxy(raw)) throw unavailable();
          const fields = readStrictPassiveRecord(raw, ["invoke", "isSettled"]);
          const invoke = originalModelMethod(raw, "invoke", unavailable), cache = originalModelMethod(raw, "isSettled", unavailable);
          if (Object.keys(fields).length !== 2 || !invoke || !cache) throw unavailable();
          const prior = children.get(raw);
          if (prior) {if (prior.invoke !== invoke || prior.cache !== cache) throw unavailable(); return true;}
          if (backgrounds.size + children.size >= maximumOriginals) throw unavailable();
          children.set(raw, {receiver: raw, invoke, cache}); return true;
        } catch {fault = true; return false;}
      },
      uncertain() {if (!confirmed) fault = true;},
    });
    const result: HeadlessAutomationInvocation<T> = Object.freeze({async invoke() {
      if (used) throw unavailable(); used = true;
      try {
        if (!same()) {unused = true; throw unavailable();}
        const valid: unknown = Reflect.apply(current, source, []);
        if (typeof valid !== "boolean") {observeOriginalHeadlessPromise(valid, () => undefined, () => undefined); fault = true; throw unavailable();}
        if (!valid || !same()) {unused = true; throw unavailable();}
        const pending = observe(Reflect.apply(invoke, source, [capture]));
        if (!pending) throw unavailable();
        const observed = await pending;
        if (!observed.ok) throw unavailable();
        return originalResult<T>(observed.value);
      } catch (error) {if (!unused) fault = true; throw error;}
      finally {closed = true;}
    }, async isSettled() {
      if (confirmed) return true;
      if (!used || !closed || fault || backgrounds.size > 0 || observing) return false;
      if (unused) {confirmed = true; return true;}
      observing = true;
      try {
        for (const child of children.values()) {
          const same = () => originalModelMethod(child.receiver, "invoke", unavailable) === child.invoke &&
            originalModelMethod(child.receiver, "isSettled", unavailable) === child.cache;
          if (!same()) throw unavailable();
          const observed = observe(Reflect.apply(child.cache, child.receiver, []));
          if (!observed) throw unavailable();
          const fact = await observed;
          if (!fact.ok || typeof fact.value !== "boolean" || !same()) throw unavailable();
          if (!fact.value || fault || backgrounds.size > 0) return false;
        }
        if (!fault && backgrounds.size === 0) {confirmed = true; children.clear();}
        return confirmed;
      } catch {fault = true; return false;}
      finally {observing = false;}
    }});
    return result;
  } catch {return;}
}
