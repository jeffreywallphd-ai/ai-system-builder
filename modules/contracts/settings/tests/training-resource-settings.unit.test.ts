import assert from "node:assert/strict";
import test from "node:test";
import {findApplicationSettingDefinition, HEADLESS_TRAINING_RESOURCE_SETTINGS as keys,
  HEADLESS_TRAINING_RESOURCE_SETTING_KEYS, isHeadlessTrainingResourceSettingKey,
  isHeadlessTrainingResourceSettingValue} from "..";

test("agent training exposes four ordinary numeric settings, with automatic finite defaults", () => {
  assert.equal(HEADLESS_TRAINING_RESOURCE_SETTING_KEYS.length, 4);
  assert.equal(new Set(HEADLESS_TRAINING_RESOURCE_SETTING_KEYS).size, 4);
  for (const key of HEADLESS_TRAINING_RESOURCE_SETTING_KEYS) {
    const definition = findApplicationSettingDefinition(key); assert.ok(definition);
    assert.equal(definition.category, "runtime"); assert.equal(definition.scope, "application");
    assert.equal(definition.valueKind, "number"); assert.equal(definition.defaultValue, 0);
    assert.notEqual(definition.sensitive, true); assert.match(definition.instructions!, /Restart the app/);
  }
  assert.ok(Object.isFrozen(HEADLESS_TRAINING_RESOURCE_SETTING_KEYS));
});
test("setting guards accept zero and finite integer ceilings without coercion", () => {
  for (const key of HEADLESS_TRAINING_RESOURCE_SETTING_KEYS) {
    assert.equal(isHeadlessTrainingResourceSettingKey(key), true);
    for (const value of [0, 1, 1440]) assert.equal(isHeadlessTrainingResourceSettingValue(key, value), true);
    for (const value of [-1, 0.5, NaN, Infinity, "1", null, undefined, {valueOf() {assert.fail("No coercion.");}}])
      assert.equal(isHeadlessTrainingResourceSettingValue(key, value), false);
  }
  assert.equal(isHeadlessTrainingResourceSettingValue(keys.durationMinutes, 1441), false);
  assert.equal(isHeadlessTrainingResourceSettingValue(keys.memoryMiB, 1_048_576), true);
  assert.equal(isHeadlessTrainingResourceSettingValue(keys.memoryMiB, 1_048_577), false);
  assert.equal(isHeadlessTrainingResourceSettingValue("unknown" as never, 1), false);
});
