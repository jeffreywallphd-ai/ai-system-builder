import {types} from "node:util";
import type {HeadlessReadResult, HeadlessModelTaskCancellationResult, HeadlessTrainingTaskResult, HeadlessImageActionResult, HeadlessPlanStepResult} from "../../../contracts/headless";
import type {startDesktopHeadlessLoopback} from "../../../adapters/transport/headless-loopback";
import {captureOriginalTrainingInvocationRegistration} from "./originalModelInvocationScope";
import {observeOriginalHeadlessPromise} from "./originalHeadlessPromise";

const unavailable = Object.freeze({ok: false, code: "headless.unavailable"} as const);
type PlanFacade = NonNullable<Parameters<typeof startDesktopHeadlessLoopback>[0]["planReview"]>;
type DataPreviewFacade = NonNullable<Parameters<typeof startDesktopHeadlessLoopback>[0]["dataPreview"]>;
type LocalPreviewResult = Awaited<ReturnType<DataPreviewFacade["execute"]>>;
type ProviderPreviewResult = Awaited<ReturnType<NonNullable<DataPreviewFacade["executeProvider"]>>>;
type OriginalRegistration = ReturnType<typeof captureOriginalTrainingInvocationRegistration>;

/** Fixed Desktop image-source setup and foreground IO. Native/checkpoint owners
 * remain independent participants in the same original invocation. */
export function composeOriginalHeadlessImageActionLifetime<Args extends unknown[]>(register: OriginalRegistration,
  source: (...args: Args) => Promise<HeadlessImageActionResult | HeadlessPlanStepResult | undefined>) {
  if (!register) throw new Error("Original image registration is unavailable.");
  return composeOriginalForegroundLifetime(register, source, unavailable);
}

/** Private composition for the two fixed read pipelines, never a request-selected
 * executor. Their own closed I/O is one original participant. It cannot settle
 * any separately registered native/task owner or grant business permission.
 * The registration helper is shared with original task producers; its legacy
 * name does not start training or select a model. */
export function composeOriginalHeadlessReadLifetime<Args extends unknown[]>(options: object,
  source: (...args: Args) => Promise<HeadlessReadResult>): (...args: Args) => Promise<HeadlessReadResult> {
  if (typeof source !== "function" || types.isProxy(source)) throw new Error("Original read source is unavailable.");
  return composeOriginalForegroundLifetime(captureOriginalTrainingInvocationRegistration(options), source, unavailable);
}

/** Fixed factory-local submit/status closure, on the same selected plan owner.
 * Metadata completion grants no approval and cannot retire native participants. */
export function composeOriginalHeadlessPlanMetadataLifetime(register: OriginalRegistration,
  source: PlanFacade["execute"]): PlanFacade["execute"] {
  return composeOriginalForegroundLifetime(register, source, unavailable);
}

/** The original approved-step closure includes local transactions. Its native
 * families must still register before dispatch. Preserve the exact outcome and
 * publication hook; the surrounding forward frame owns publication lifetime. */
export function composeOriginalHeadlessPlanStepLifetime(register: OriginalRegistration,
  source: NonNullable<PlanFacade["runStep"]>): NonNullable<PlanFacade["runStep"]> {
  return composeOriginalForegroundLifetime(register, source, Object.freeze({result: unavailable}));
}

/** These fixed control methods own their current foreground I/O even after an
 * original job has left the active task map. Old native custody cannot stand
 * in for this new request. Preserve the original result and publication hooks;
 * cancellation acknowledgement is never proof of physical task completion. */
export function composeOriginalHeadlessSystemTestReadLifetime(register: OriginalRegistration,
  source: NonNullable<PlanFacade["readSystemTestTask"]>): NonNullable<PlanFacade["readSystemTestTask"]> {
  return composeOriginalForegroundLifetime(register, source, Object.freeze({result: unavailable}));
}

export function composeOriginalHeadlessSystemTestCancelLifetime(register: OriginalRegistration,
  source: NonNullable<PlanFacade["cancelSystemTest"]>): NonNullable<PlanFacade["cancelSystemTest"]> {
  return composeOriginalForegroundLifetime(register, source, Object.freeze({result: unavailable}));
}

export function composeOriginalHeadlessSystemBuildCancelLifetime(register: OriginalRegistration,
  source: NonNullable<PlanFacade["cancelSystemBuild"]>): NonNullable<PlanFacade["cancelSystemBuild"]> {
  return composeOriginalForegroundLifetime(register, source, Object.freeze({result: unavailable}));
}

/** Fixed original Model controls own their current request I/O. Their returned
 * acknowledgment cannot settle a separately retained native model task. */
export function composeOriginalHeadlessModelDownloadCancelLifetime<Args extends unknown[]>(register: OriginalRegistration,
  source: (...args: Args) => Promise<HeadlessModelTaskCancellationResult>): (...args: Args) => Promise<HeadlessModelTaskCancellationResult> {
  return composeOriginalForegroundLifetime(register, source, unavailable);
}

export function composeOriginalHeadlessModelTrainingCancelLifetime<Args extends unknown[]>(register: OriginalRegistration,
  source: (...args: Args) => Promise<HeadlessTrainingTaskResult>): (...args: Args) => Promise<HeadlessTrainingTaskResult> {
  return composeOriginalForegroundLifetime(register, source, unavailable);
}

/** Fixed Root preview adapters keep their original result/publication hook.
 * The original forward frame also waits for publication; a read cannot retire
 * any separately registered native owner or grant file/provider permission. */
export function composeOriginalHeadlessLocalFilePreviewLifetime<Args extends unknown[]>(register: OriginalRegistration,
  source: (...args: Args) => Promise<LocalPreviewResult>): (...args: Args) => Promise<LocalPreviewResult> {
  return composeOriginalForegroundLifetime(register, source, Object.freeze({result: unavailable}));
}

export function composeOriginalHeadlessProviderFilePreviewLifetime<Args extends unknown[]>(register: OriginalRegistration,
  source: (...args: Args) => Promise<ProviderPreviewResult>): (...args: Args) => Promise<ProviderPreviewResult> {
  return composeOriginalForegroundLifetime(register, source, Object.freeze({result: unavailable}));
}

/** Managed callers have different original grants/current callbacks. Keep the
 * existing Desktop signatures intact; only argument tuples differ. All fixed
 * result families use the same private original foreground implementation. */
export function composeOriginalManagedPlanMetadataLifetime<Args extends unknown[]>(register: OriginalRegistration,
  source: (...args: Args) => ReturnType<PlanFacade["execute"]>): (...args: Args) => ReturnType<PlanFacade["execute"]> {
  return composeOriginalForegroundLifetime(register, source, unavailable);
}

export function composeOriginalManagedPlanStepLifetime<Args extends unknown[]>(register: OriginalRegistration,
  source: (...args: Args) => ReturnType<NonNullable<PlanFacade["runStep"]>>): (...args: Args) => ReturnType<NonNullable<PlanFacade["runStep"]>> {
  return composeOriginalForegroundLifetime(register, source, Object.freeze({result: unavailable}));
}

export function composeOriginalManagedSystemTestReadLifetime<Args extends unknown[]>(register: OriginalRegistration,
  source: (...args: Args) => ReturnType<NonNullable<PlanFacade["readSystemTestTask"]>>): (...args: Args) => ReturnType<NonNullable<PlanFacade["readSystemTestTask"]>> {
  return composeOriginalForegroundLifetime(register, source, Object.freeze({result: unavailable}));
}

export function composeOriginalManagedSystemTestCancelLifetime<Args extends unknown[]>(register: OriginalRegistration,
  source: (...args: Args) => ReturnType<NonNullable<PlanFacade["cancelSystemTest"]>>): (...args: Args) => ReturnType<NonNullable<PlanFacade["cancelSystemTest"]>> {
  return composeOriginalForegroundLifetime(register, source, Object.freeze({result: unavailable}));
}

export function composeOriginalManagedSystemBuildCancelLifetime<Args extends unknown[]>(register: OriginalRegistration,
  source: (...args: Args) => ReturnType<NonNullable<PlanFacade["cancelSystemBuild"]>>): (...args: Args) => ReturnType<NonNullable<PlanFacade["cancelSystemBuild"]>> {
  return composeOriginalForegroundLifetime(register, source, Object.freeze({result: unavailable}));
}

// Trusted composition only. No request chooses this source, failure or wrapper.
function composeOriginalForegroundLifetime<Args extends unknown[], Output>(register: OriginalRegistration,
  source: (...args: Args) => Promise<Output>, failure: Output): (...args: Args) => Promise<Output> {
  if (typeof source !== "function" || types.isProxy(source)) throw new Error("Original read source is unavailable.");
  if (register === undefined) return source;
  if (typeof register !== "function" || types.isProxy(register)) throw new Error("Original registration is unavailable.");
  return async (...args) => {
    let registered = false, entered = false, closed = false, fault = false;
    const original = Object.freeze({
      async invoke(): Promise<Output> {
        if (!registered || entered || fault) {fault = true; return failure;}
        entered = true;
        try {
          const pending: unknown = Reflect.apply(source, undefined, args);
          const observed = observeOriginalHeadlessPromise(pending,
            value => {closed = true; return value;},
            () => {closed = true; return failure;});
          if (!observed || Object.getOwnPropertyDescriptor(pending, "then")) {
            fault = true;
            if (observed) void Promise.prototype.then.call(observed, undefined, () => {});
            return failure;
          }
          return await observed as Output;
        } catch {fault = true; return failure;}
      },
      async isSettled() {return entered && closed && !fault;},
    });
    // Registration must succeed before the captured owner source can run.
    // A declined capability never enters the source or falls through.
    try {
      const admitted: unknown = register(original);
      if (types.isPromise(admitted)) observeOriginalHeadlessPromise(admitted, () => undefined, () => undefined);
      if (admitted !== true) return failure;
    } catch {return failure;}
    registered = true;
    return original.invoke();
  };
}
