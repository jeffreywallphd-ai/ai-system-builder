import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  findApplicationSettingDefinition,
  RUNTIME_TORCH_CUDA_WHEEL_INDEX_URL_SETTING_KEY,
  HEADLESS_TRAINING_RESOURCE_SETTING_KEYS,
  ASSISTANT_SETTING_DEFINITIONS, ASSISTANT_DEFAULT_MODEL_SETTING,
} from "../../../contracts/settings";
import { validateSettingUpdate } from "./validate-setting-update";

const cudaDefinition = findApplicationSettingDefinition(
  RUNTIME_TORCH_CUDA_WHEEL_INDEX_URL_SETTING_KEY,
)!;

describe("validateSettingUpdate", () => {
  it("validates one atomic assistant provider/model selection without accepting a credential", () => {
    const definition = ASSISTANT_SETTING_DEFINITIONS.find(d => d.key === ASSISTANT_DEFAULT_MODEL_SETTING)!;
    assert.doesNotThrow(() => validateSettingUpdate(definition, {provider: "openai", modelId: "synthetic/model"}));
    for (const value of [{provider: "other", modelId: "m"}, {provider: "openai", modelId: "m\n"},
      {provider: "openai", modelId: "m", apiKey: "synthetic-only"}]) assert.throws(() => validateSettingUpdate(definition, value));
  });
  it("validates every training limit while retaining ordinary numeric setting behavior", () => {
    for (const key of HEADLESS_TRAINING_RESOURCE_SETTING_KEYS) {
      const definition = findApplicationSettingDefinition(key)!;
      for (const value of [0, 1, 1440]) assert.doesNotThrow(() => validateSettingUpdate(definition, value));
      for (const value of [-1, 0.5, Infinity, NaN, "1", 1_048_577])
        assert.throws(() => validateSettingUpdate(definition, value));
    }
    assert.doesNotThrow(() => validateSettingUpdate({key: "other.number", category: "runtime", label: "Other", valueKind: "number"}, 0.5));
  });
  it("accepts supported HTTPS PyTorch wheel channels", () => {
    assert.doesNotThrow(() => validateSettingUpdate(
      cudaDefinition,
      "https://download.pytorch.org/whl/cu130",
    ));
    assert.doesNotThrow(() => validateSettingUpdate(
      cudaDefinition,
      "https://download.pytorch.org/whl/cpu/",
    ));
  });

  it("rejects alternate origins, credentials, ports, queries, and unsupported paths", () => {
    for (const value of [
      "http://download.pytorch.org/whl/cu130",
      "https://evil.example/whl/cu130",
      "https://user:secret@download.pytorch.org/whl/cu130",
      "https://download.pytorch.org:444/whl/cu130",
      "https://download.pytorch.org/whl/cu130?index=evil",
      "https://download.pytorch.org/redirect/cu130",
    ]) {
      assert.throws(() => validateSettingUpdate(cudaDefinition, value));
    }
  });

  it("validates selectable settings against their declared options", () => {
    const definition = findApplicationSettingDefinition("runtime.python.defaultDevice")!;
    assert.doesNotThrow(() => validateSettingUpdate(definition, "cuda"));
    assert.throws(() => validateSettingUpdate(definition, "remote-shell"));
  });
});

