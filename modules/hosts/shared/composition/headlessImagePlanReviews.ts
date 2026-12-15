import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {observeOriginalModelPromise} from "../../../application/use-cases/model/original-model-task-support";
import type {ImageGenerationReviewOptions} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";

type Validator = NonNullable<ImageGenerationReviewOptions["validate"]>;
export interface HeadlessImagePlanReviewSource {
  readonly allowNew: boolean;
  readonly allowStored: boolean;
  readonly source: ImageGenerationReviewOptions;
  readonly isCurrent: () => boolean;
}

/** Trusted composition only. Capturing invokes no source or factory. Each
 * family has its own explicit flags and original metadata validator. The
 * original host still owns actor/resource policy and all file observations.
 * These callbacks may compare metadata only in the supplied owning transaction;
 * neither a reply nor this wrapper establishes native/IO completion. */
export function captureHeadlessImagePlanReviewSource(options: unknown,
  field: "imageGenerationReview" | "imageImportReview"): HeadlessImagePlanReviewSource | undefined {
  try {
    if (field !== "imageGenerationReview" && field !== "imageImportReview" ||
        !options || typeof options !== "object" || types.isProxy(options)) return;
    const prototype = Object.getPrototypeOf(options);
    if (prototype !== Object.prototype && prototype !== null) return;
    const descriptor = Object.getOwnPropertyDescriptor(options, field);
    if (!descriptor?.enumerable || !("value" in descriptor)) return;
    const original = descriptor.value;
    if (!original || typeof original !== "object" || types.isProxy(original)) return;
    const sourcePrototype = Object.getPrototypeOf(original);
    if (sourcePrototype !== Object.prototype && sourcePrototype !== null) return;
    const keys = ["allowNew", "allowStored", "validate"], initial = readStrictPassiveRecord(original, keys);
    if ([initial.allowNew, initial.allowStored].some(value => value !== undefined && typeof value !== "boolean") ||
        initial.allowNew !== true && initial.allowStored !== true || typeof initial.validate !== "function" || types.isProxy(initial.validate)) return;
    const validate = initial.validate as Validator;
    const isCurrent = () => {
      try {
        if (types.isProxy(options) || Object.getPrototypeOf(options) !== prototype || types.isProxy(original) ||
            Object.getPrototypeOf(original) !== sourcePrototype) return false;
        const selected = Object.getOwnPropertyDescriptor(options, field);
        if (!selected?.enumerable || !("value" in selected) || selected.value !== original) return false;
        const row = readStrictPassiveRecord(original, keys);
        return Object.keys(row).length === Object.keys(initial).length && Object.keys(initial).every(key => row[key] === initial[key]);
      } catch {return false;}
    };
    const source: ImageGenerationReviewOptions = Object.freeze({allowNew: initial.allowNew === true, allowStored: initial.allowStored === true,
      async validate(...args: Parameters<Validator>) {
        if (!isCurrent()) return false;
        let raw: unknown;
        try {raw = Reflect.apply(validate, original, args);} catch {return false;}
        // Observe the original Promise without evaluating a user-supplied then.
        // Unsupported contracts deny a grant; they supply no cleanup proof.
        const pending = observeOriginalModelPromise(raw, value => ({ok: true, value}), () => ({ok: false}));
        if (!pending) return false;
        if (Object.getOwnPropertyDescriptor(raw, "then")) {
          void Promise.prototype.then.call(pending, undefined, () => undefined); return false;
        }
        const result = await pending as {ok: boolean; value?: unknown};
        if (!isCurrent() || !result.ok) return false;
        return result.value === true ? true : result.value === "stale" ? "stale" : false;
      }});
    return Object.freeze({allowNew: initial.allowNew === true, allowStored: initial.allowStored === true, source, isCurrent});
  } catch {return;}
}
