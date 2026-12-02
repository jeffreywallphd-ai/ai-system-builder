import assert from "node:assert/strict";
import test from "node:test";
import {ASSET_PLACEMENT_SCHEMA_VERSION, normalizeAssetId, normalizeAssetSlotId, type AssetConfigurationValues, type AssetInstance, type AssetPlacement} from "../../../../contracts/asset";
import {createSystemFormActionBinding, createSystemFormRouteBinding} from "../../../../contracts/system-builder";
import {isHeadlessFormDesignValid, isHeadlessFormSupportingDefinition} from "../headless-form-design-validation.service";
import type {SystemFormSource} from "../system-form-rules.service";

const instance = (id: string, definitionId: string, selectedConfiguration: AssetConfigurationValues = {}): AssetInstance => ({
  instanceId: normalizeAssetId(id), definitionRef: {kind: "asset-definition-version", id: normalizeAssetId(definitionId), version: "3.0.0"},
  displayName: id, selectedConfiguration, lifecycleStatus: "draft", provenance: {sourceKind: "ai-generated"},
});
const placement = (parent: string, child: string, order: number): AssetPlacement => ({schemaVersion: ASSET_PLACEMENT_SCHEMA_VERSION, placementId: `placement.${child}`,
  parentInstanceRef: {kind: "asset-instance", id: normalizeAssetId(parent)}, childInstanceRef: {kind: "asset-instance", id: normalizeAssetId(child)}, slotId: normalizeAssetSlotId("fields"), order});
function source(): SystemFormSource {return {instances: [instance("form", "builtin.form.form"), instance("page", "builtin.form.field-group"),
  instance("choice", "builtin.form.select-field", {optionsSource: "static", staticOptions: [{optionId: "a", label: "A", value: "a"}, {optionId: "b", label: "B", value: "b", disabled: true}]}),
  instance("target", "builtin.data.field", {name: "selection", type: "enum", enumValues: ["a"]}), instance("create", "builtin.data.create-operation", {entity: "Request"})],
  placements: [placement("form", "page", 0), placement("page", "choice", 0)],
  bindings: [createSystemFormActionBinding("save", {formId: "form", operationId: "create", mappings: [{fieldId: "choice", recordField: "selection"}]})]};}

test("requires the native enabled-choice subset and final exact record-field mapping", () => {
  const good = source(); assert.equal(isHeadlessFormDesignValid(good), true);
  const configurations: readonly AssetConfigurationValues[] = [{name: "selection", type: "enum", enumValues: ["other"]},
    {name: "selection", type: "number"}, {name: "toString", type: "text"}];
  for (const config of configurations) {
    const value = source(); assert.equal(isHeadlessFormDesignValid({...value, instances: value.instances.map(row => row.instanceId === "target" ? {...row, selectedConfiguration: config} : row)}), false);
  }
  assert.equal(isHeadlessFormDesignValid({...good, instances: [...good.instances, instance("ambiguous", "builtin.data.field", {name: "selection", type: "enum", enumValues: ["a"]})]}), false);
  assert.equal(isHeadlessFormDesignValid({...good, instances: [...good.instances, instance("create.two", "builtin.data.create-operation", {entity: "Request"})]}), false);
  assert.equal(isHeadlessFormDesignValid({...good, bindings: [...good.bindings, createSystemFormRouteBinding("cycle", {fromStepId: "page", destinationId: "page", when: null, priority: 0})]}), false);
});
test("does not accept malformed action metadata or fields belonging to another form", () => {
  const good = source();
  assert.equal(isHeadlessFormDesignValid({...good, bindings: [{...good.bindings[0]!, metadata: {systemBuilderFormAction: {schemaVersion: "future", mappings: []}}}]}), false);
  assert.equal(isHeadlessFormDesignValid({...good, placements: good.placements!.filter(row => row.childInstanceRef.id !== "choice")}), false);
  assert.equal(isHeadlessFormDesignValid({...good, instances: good.instances.map(row => row.instanceId === "create" ? {...row, definitionRef: {...row.definitionRef, version: "4.0.0"}} : row)}), false);
});
test("limits unplaced support to the existing native Form/record dependencies", () => {
  for (const id of ["builtin.data.field", "builtin.data.entity", "builtin.data.create-operation", "builtin.security.authorization-policy"]) assert.equal(isHeadlessFormSupportingDefinition(id), true);
  for (const id of ["builtin.form.form", "builtin.ui.container", "conversation.message-composer", "custom.executable", "__proto__"]) assert.equal(isHeadlessFormSupportingDefinition(id), false);
});
