/** Fixed passive Model DTO capture shared by runtime adapters; no authority. */
import {types} from "node:util";
import {copyBoundedPassiveData, readStrictPassiveRecord} from "../../contracts/shared";
const invalid = () => new Error("The selected model source manifest is invalid.");

/** Reject proxy traps before the shared passive copier inspects nested objects. */
function assertPassiveModelInput(input: unknown): void {
  let nodes = 0;
  const inspect = (value: unknown, depth: number): void => {
    if (++nodes > 4096 || depth > 12) throw invalid();
    if (value === null || typeof value !== "object") return;
    if (types.isProxy(value)) throw invalid();
    const prototype = Object.getPrototypeOf(value);
    if (Array.isArray(value) ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null) throw invalid();
    const keys = Reflect.ownKeys(value);
    if (keys.length > (Array.isArray(value) ? 1025 : 128)) throw invalid();
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !("value" in descriptor)) throw invalid();
      inspect(descriptor.value, depth + 1);
    }
  };
  inspect(input, 0);
}

/** Internal Model data only: never execute a proxy, getter or serialization hook. */
export function capturePassiveModelData<T>(input: T): T {
  try {
    assertPassiveModelInput(input);
    return freezeCapturedModelData(copyBoundedPassiveData(input)) as T;
  } catch {throw invalid();}
}
export function freezeCapturedModelData<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freezeCapturedModelData(child);
    Object.freeze(value);
  }
  return value;
}

/** Fixed structural validation payload; host-owned paths, never client policy. */
export function captureModelValidationPayload(raw: unknown): Readonly<Record<string, unknown>> {
  const payload = readStrictPassiveRecord(capturePassiveModelData(raw),
    ["modelRecordId", "modelPath", "expectedLoRA", "expectedRecurrentAdditions", "validationStrictness"]);
  const nonempty = (value: unknown): value is string => typeof value === "string" && !!value.trim() &&
    value.length <= 2048 && !/[\u0000-\u001f\u007f]/.test(value);
  if (!nonempty(payload.modelRecordId) || !nonempty(payload.modelPath) ||
      [payload.expectedLoRA, payload.expectedRecurrentAdditions].some(value => value !== undefined && typeof value !== "boolean") ||
      payload.validationStrictness !== undefined && !["normal", "publish"].includes(payload.validationStrictness as string)) throw invalid();
  return Object.freeze(payload);
}
