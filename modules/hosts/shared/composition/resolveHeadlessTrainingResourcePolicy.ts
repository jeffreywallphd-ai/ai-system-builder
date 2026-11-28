import {createHash} from "node:crypto";
import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {HEADLESS_TRAINING_RESOURCE_SETTINGS as keys, HEADLESS_TRAINING_RESOURCE_SETTING_KEYS,
  isHeadlessTrainingResourceSettingKey, isHeadlessTrainingResourceSettingValue,
  type ApplicationSettingValue} from "../../../contracts/settings";

const MiB = 1024 ** 2, GiB = 1024 ** 3;
export interface HeadlessTrainingResourcePolicy {
  readonly schema: "headless-training-resource-policy-v1";
  readonly memoryBytes: number;
  readonly maximumModelBytes: number;
  readonly maximumResultBytes: number;
  readonly maximumDurationSeconds: number;
  readonly minimumFreeDiskBytes: number;
  readonly policyDigest: string;
}
export type HeadlessTrainingResourcePolicyResolution =
  {readonly kind: "ready"; readonly policy: HeadlessTrainingResourcePolicy} |
  {readonly kind: "unavailable"; readonly reason: "invalid-settings" | "invalid-observations"} |
  {readonly kind: "unavailable"; readonly reason: "memory-limit-exceeds-system"; readonly maximumMemoryMiB: number} |
  {readonly kind: "unavailable"; readonly reason: "insufficient-disk"; readonly additionalDiskBytes: number};

function record(raw: unknown, fields: readonly string[]) {
  if (!raw || typeof raw !== "object" || types.isProxy(raw)) throw Error("Invalid training policy data.");
  return readStrictPassiveRecord(raw, fields);
}
const nonnegative = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/** Pure host policy resolution, with no resource probe, file or runtime effects.
 * The owning host must retain one active snapshot, display/bind its exact limits
 * in approval, and separately enforce current permission and actual admission. */
export function resolveHeadlessTrainingResourcePolicy(options: {
  readonly settings: readonly ApplicationSettingValue[];
  readonly resources: {readonly totalMemoryBytes: number; readonly availableDiskBytes: number};
}): HeadlessTrainingResourcePolicyResolution {
  let reason: "invalid-settings" | "invalid-observations" = "invalid-settings";
  try {
    const input = record(options, ["settings", "resources"]);
    if (Object.keys(input).length !== 2) throw Error();
    const supplied = input.settings;
    if (!Array.isArray(supplied) || types.isProxy(supplied) || Object.getPrototypeOf(supplied) !== Array.prototype ||
        supplied.length > 4 || Reflect.ownKeys(supplied).length !== supplied.length + 1) throw Error();
    const values = new Map<string, number>();
    for (let index = 0; index < supplied.length; index++) {
      const item = Object.getOwnPropertyDescriptor(supplied, String(index));
      if (!item || !("value" in item) || item.enumerable !== true) throw Error();
      const row = record(item.value, ["key", "configured", "value", "masked", "maskedValue", "updatedAt"]);
      if (typeof row.key !== "string" || !isHeadlessTrainingResourceSettingKey(row.key) || values.has(row.key) ||
          typeof row.configured !== "boolean" || row.masked === true || row.maskedValue !== undefined) throw Error();
      const value = row.value === undefined && !row.configured ? 0 : row.value;
      if (!isHeadlessTrainingResourceSettingValue(row.key, value)) throw Error();
      values.set(row.key, value);
    }
    for (const key of HEADLESS_TRAINING_RESOURCE_SETTING_KEYS) if (!values.has(key)) values.set(key, 0);
    reason = "invalid-observations";
    const resources = record(input.resources, ["totalMemoryBytes", "availableDiskBytes"]);
    const {totalMemoryBytes, availableDiskBytes} = resources;
    if (Object.keys(resources).length !== 2 || !nonnegative(totalMemoryBytes) || totalMemoryBytes < 2 * MiB ||
        !nonnegative(availableDiskBytes)) throw Error();
    const reserve = Math.min(2 * GiB, Math.max(512 * MiB, Math.floor(availableDiskBytes / 10)));
    if (availableDiskBytes < reserve + 4 * MiB) return Object.freeze({kind: "unavailable", reason: "insufficient-disk",
      additionalDiskBytes: reserve + 4 * MiB - availableDiskBytes});
    reason = "invalid-settings";
    const memoryMiB = values.get(keys.memoryMiB) || Math.min(8192, Math.floor(totalMemoryBytes / MiB / 2));
    if (memoryMiB > Math.floor(totalMemoryBytes / MiB)) return Object.freeze({kind: "unavailable",
      reason: "memory-limit-exceeds-system", maximumMemoryMiB: Math.floor(totalMemoryBytes / MiB)});
    const diskMiB = Math.min(8192, Math.floor((availableDiskBytes - reserve) / MiB / 4));
    const policy = {schema: "headless-training-resource-policy-v1" as const, memoryBytes: memoryMiB * MiB,
      maximumModelBytes: (values.get(keys.modelCopyMiB) || diskMiB) * MiB,
      maximumResultBytes: (values.get(keys.resultMiB) || diskMiB) * MiB,
      maximumDurationSeconds: (values.get(keys.durationMinutes) || 60) * 60, minimumFreeDiskBytes: reserve};
    const policyDigest = "sha256:" + createHash("sha256").update(JSON.stringify(policy)).digest("hex");
    return Object.freeze({kind: "ready", policy: Object.freeze({...policy, policyDigest})});
  } catch {return Object.freeze({kind: "unavailable", reason});}
}
