/** Non-secret application settings for agent-approved local training only.
 * Zero selects an automatic finite limit, never an unlimited resource grant. */
export const HEADLESS_TRAINING_RESOURCE_SETTINGS = Object.freeze({
  memoryMiB: "runtime.training.memoryMiB",
  modelCopyMiB: "runtime.training.modelCopyMiB",
  resultMiB: "runtime.training.resultMiB",
  durationMinutes: "runtime.training.durationMinutes",
} as const);
export type HeadlessTrainingResourceSettingKey = typeof HEADLESS_TRAINING_RESOURCE_SETTINGS[keyof typeof HEADLESS_TRAINING_RESOURCE_SETTINGS];
export const HEADLESS_TRAINING_RESOURCE_SETTING_KEYS: readonly HeadlessTrainingResourceSettingKey[] =
  Object.freeze(Object.values(HEADLESS_TRAINING_RESOURCE_SETTINGS));

export function isHeadlessTrainingResourceSettingKey(key: string): key is HeadlessTrainingResourceSettingKey {
  return typeof key === "string" && (HEADLESS_TRAINING_RESOURCE_SETTING_KEYS as readonly string[]).includes(key);
}
export function isHeadlessTrainingResourceSettingValue(key: HeadlessTrainingResourceSettingKey, value: unknown): value is number {
  return isHeadlessTrainingResourceSettingKey(key) && typeof value === "number" && Number.isSafeInteger(value) && value >= 0 &&
    value <= (key === HEADLESS_TRAINING_RESOURCE_SETTINGS.durationMinutes ? 1440 : 1_048_576);
}
