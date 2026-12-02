import assert from "node:assert/strict";
import test from "node:test";
import { normalizeAssetId, type AssetConfigurationValues, type AssetInstance } from "../../../../contracts/asset";
import {
  isFormChoiceAsset, readFormChoiceOptions, readFormActionOptions, isFormActionFieldCompatible,
} from "../system-form-action-configuration.service";

function asset(id: string, definition: string, selectedConfiguration: AssetConfigurationValues = {}, version = "3.0.0"): AssetInstance {
  return { instanceId: normalizeAssetId(id), definitionRef: { kind: "asset-definition-version", id: normalizeAssetId(definition), version },
    displayName: id, lifecycleStatus: "draft", provenance: { sourceKind: "human-authored" }, selectedConfiguration };
}
const recordField = (id: string, name: string, type: string, values: AssetConfigurationValues = {}) =>
  asset(id, "builtin.data.field", { name, type, ...values });
function target(type: string, values: AssetConfigurationValues = {}) {
  const row = readFormActionOptions([recordField("record.target", "target", type, values)]).recordFields[0];
  assert.ok(row); return row;
}

test("choice rules preserve static option shapes, disabled options and unchanged input", () => {
  const source = asset("choice", "builtin.form.select-field", { staticOptions: [null, false, "ignored",
    { optionId: "a", label: "Alpha", value: "alpha" }, { optionId: "b", label: "Beta", value: "beta", disabled: true },
    { optionId: 3, label: "Wrong identity type", value: "invalid" }, { optionId: "empty", value: "missing-label" }] });
  const before = structuredClone(source);
  assert.deepEqual(readFormChoiceOptions(source), [
    { optionId: "a", label: "Alpha", value: "alpha" }, { optionId: "b", label: "Beta", value: "beta", disabled: true },
  ]);
  assert.deepEqual(source, before);
  assert.equal(isFormChoiceAsset("builtin.form.select-field"), true);
  assert.equal(isFormChoiceAsset("builtin.form.radio-group"), true);
  assert.equal(isFormChoiceAsset("builtin.form.checkbox-field"), false);
  assert.deepEqual(readFormChoiceOptions(asset("text", "builtin.form.text-field")), []);
});

test("only exact current Create Record definitions with a valid entity are selectable", () => {
  const valid = asset("create.good", "builtin.data.create-operation", { entity: "EquipmentRequest" });
  const legacy = asset("create.legacy", "builtin.data.create-operation", { entity: "EquipmentRequest" }, "2.0.0");
  const malformed = asset("create.bad", "builtin.data.create-operation", { entity: "../Other" });
  const update = asset("update", "builtin.data.update-operation", { entity: "EquipmentRequest" });
  const options = readFormActionOptions([valid, legacy, malformed, update]);
  assert.deepEqual(options.operations, [valid]);
  assert.equal(options.operationCount, 3, "The native one-operation rule also counts unusable duplicate declarations.");
  assert.deepEqual(readFormActionOptions([valid]).operations, [valid]);
  assert.equal(readFormActionOptions([valid]).operationCount, 1);
  assert.equal(readFormActionOptions([{ ...valid, definitionRef: { kind: "asset-definition", id: valid.definitionRef.id } }]).operations.length, 0);
});

test("ambiguous and unsafe record fields are excluded while exact labels and types stay available", () => {
  const fields = [recordField("reason.one", "reason", "text"), recordField("reason.two", "reason", "text"),
    recordField("quantity", "quantity", "number", { label: "Requested quantity" }), recordField("constructor", "constructor", "text"),
    recordField("bad.name", "bad.name", "text"), asset("legacy", "builtin.data.field", { name: "legacy", type: "text" }, "2.0.0")];
  const before = structuredClone(fields), options = readFormActionOptions(fields);
  assert.deepEqual(options.recordFields, [{ name: "quantity", label: "Requested quantity", type: "number", enumValues: undefined }]);
  assert.deepEqual(fields, before);
});

test("mapping compatibility preserves native number, text and date rules", () => {
  const text = asset("text", "builtin.form.text-field"), multiline = asset("multiline", "builtin.form.text-area");
  const number = asset("number", "builtin.form.number-field"), date = asset("date", "builtin.form.date-time-field");
  const time = asset("time", "builtin.form.date-time-field", { dateTimeKind: "time" });
  const checkbox = asset("checkbox", "builtin.form.checkbox-field");
  for (const field of [text, multiline]) {
    assert.equal(isFormActionFieldCompatible(field, target("text")), true);
    assert.equal(isFormActionFieldCompatible(field, target("number")), false);
  }
  assert.equal(isFormActionFieldCompatible(number, target("number")), true);
  assert.equal(isFormActionFieldCompatible(number, target("text")), false);
  assert.equal(isFormActionFieldCompatible(date, target("date")), true);
  assert.equal(isFormActionFieldCompatible(time, target("date")), false);
  assert.equal(isFormActionFieldCompatible(checkbox, target("text")), false);
  assert.equal(isFormActionFieldCompatible(checkbox, target("boolean")), false);
  assert.equal(isFormActionFieldCompatible(text, target("unsupported")), false);
});

test("enum mapping accepts only a nonempty enabled subset of the destination choices", () => {
  for (const definition of ["builtin.form.select-field", "builtin.form.radio-group"]) {
    const choices = asset("category", definition, { staticOptions: [
      { optionId: "hardware", label: "Hardware", value: "hardware" },
      { optionId: "retired", label: "Retired", value: "retired", disabled: true },
    ] });
    assert.equal(isFormActionFieldCompatible(choices, target("text")), true);
    assert.equal(isFormActionFieldCompatible(choices, target("enum", { enumValues: ["hardware", "software"] })), true);
    assert.equal(isFormActionFieldCompatible(choices, target("enum", { enumValues: ["software"] })), false);
    assert.equal(isFormActionFieldCompatible(choices, target("enum")), false);
    assert.equal(isFormActionFieldCompatible(asset("empty", definition, { staticOptions: [] }), target("enum", { enumValues: ["hardware"] })), false);
    assert.equal(isFormActionFieldCompatible(asset("disabled", definition, { staticOptions: [
      { optionId: "hardware", label: "Hardware", value: "hardware", disabled: true },
    ] }), target("enum", { enumValues: ["hardware"] })), false);
  }
});
