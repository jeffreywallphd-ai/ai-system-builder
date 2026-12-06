import { describe, expect, it } from "../../../testing/node-test";

import * as settingsContracts from "..";

describe("settings family invariants", () => {
  it("exports settings contract surfaces from the family barrel", () => {
    expect(Object.keys(settingsContracts).sort()).toEqual([
      "APPLICATION_SETTING_CATEGORIES",
      "APPLICATION_SETTING_VALUE_KINDS",
      "ASSISTANT_DEFAULT_MODEL_SETTING",
      "ASSISTANT_PROVIDERS",
      "ASSISTANT_PROVIDER_KEY_SETTINGS",
      "ASSISTANT_PROVIDER_LABELS",
      "ASSISTANT_SETTING_DEFINITIONS",
      "assistantProviderForSetting",
      "normalizeAssistantModelSelection",
      "GLOBAL_MODEL_DEFAULT_SETTING_KEY",
      "HEADLESS_MESSAGE_KEY_DEFINITION",
      "HEADLESS_MESSAGE_KEY_SETTING",
      "HEADLESS_TRAINING_RESOURCE_SETTINGS",
      "HEADLESS_TRAINING_RESOURCE_SETTING_KEYS",
      "IMAGE_GENERATION_GPU_TYPE_SETTING_KEY",
      "INITIAL_APPLICATION_SETTING_DEFINITIONS",
      "MODEL_DEFAULT_FEATURE_KEYS",
      "MODEL_DEFAULT_TASK_KEYS",
      "RUNTIME_TORCH_CUDA_WHEEL_INDEX_URL_SETTING_KEY",
      "SHARED_MODEL_STORAGE_DIRECTORY_SETTING_KEY",
      "createFeatureModelDefaultSettingKey",
      "createTaskModelDefaultSettingKey",
      "findApplicationSettingDefinition",
      "isApplicationSettingCategory",
      "isApplicationSettingSensitive",
      "isHeadlessTrainingResourceSettingKey",
      "isHeadlessTrainingResourceSettingValue",
      "isModelDefaultFeatureKey",
      "isModelDefaultTaskKey",
      "listApplicationSettingDefinitionsByCategory",
      "normalizeApplicationSettingKey",
      "normalizeModelDefaultConfig",
    ].sort());
  });
});
