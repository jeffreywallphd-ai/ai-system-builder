import assert from "node:assert/strict";
import {it} from "node:test";
import {ASSISTANT_PROVIDERS, ASSISTANT_SETTING_DEFINITIONS, ASSISTANT_PROVIDER_KEY_SETTINGS,
  ASSISTANT_DEFAULT_MODEL_SETTING, INITIAL_APPLICATION_SETTING_DEFINITIONS,
  assistantProviderForSetting, normalizeAssistantModelSelection} from "..";

it("declares three masked secret fields and one atomic selection without exposing unprepared hosts", () => {
  assert.equal(ASSISTANT_SETTING_DEFINITIONS.length, 4);
  for (const provider of ASSISTANT_PROVIDERS) {
    const key = ASSISTANT_PROVIDER_KEY_SETTINGS[provider], definition = ASSISTANT_SETTING_DEFINITIONS.find(d => d.key === key)!;
    assert.equal(definition.valueKind, "secret"); assert.equal(definition.sensitive, true);
    assert.equal(assistantProviderForSetting(` ${key} `), provider);
  }
  assert.equal(ASSISTANT_SETTING_DEFINITIONS.find(d => d.key === ASSISTANT_DEFAULT_MODEL_SETTING)?.defaultValue, undefined);
  assert.equal(INITIAL_APPLICATION_SETTING_DEFINITIONS.some(d => d.key.startsWith("assistant.")), false);
  for (const key of ["huggingface.token", "assistant.other.apiKey", ASSISTANT_DEFAULT_MODEL_SETTING]) assert.equal(assistantProviderForSetting(key), undefined);
});

it("copies only an exact provider/model pair and refuses extra fields, control text and accessors", () => {
  for (const provider of ASSISTANT_PROVIDERS) assert.deepEqual(normalizeAssistantModelSelection({provider, modelId: "synthetic/model-v1"}), {provider, modelId: "synthetic/model-v1"});
  const original = {provider: "openai", modelId: "synthetic/model"}, selected = normalizeAssistantModelSelection(original);
  original.modelId = "changed"; assert.equal(selected?.modelId, "synthetic/model");
  for (const value of [null, [], {}, {provider: "other", modelId: "m"}, {provider: "openai", modelId: ""},
    ...["m\n", " m", "m ", "m\u2028", "x".repeat(201), "https://private.example?token=x"].map(modelId => ({provider: "openai", modelId})),
    {provider: "openai", modelId: "m", apiKey: "synthetic-only"}, {provider: "openai", modelId: "m", [Symbol("extra")]: true}]) {
    assert.equal(normalizeAssistantModelSelection(value), undefined);
  }
  let reads = 0;
  const accessor = {get provider() {reads++; return "openai";}, modelId: "m"};
  assert.equal(normalizeAssistantModelSelection(accessor), undefined); assert.equal(reads, 0);
});
