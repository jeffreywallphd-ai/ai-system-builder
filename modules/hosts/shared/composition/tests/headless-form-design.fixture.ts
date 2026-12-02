import assert from "node:assert/strict";
import type {AssetConfigurationValues} from "../../../../contracts/asset";
import type {HeadlessSemanticEdit} from "../../../../contracts/headless";
import type {publicSystemDesignFixture} from "./headless-system-design-public-save.fixture";

/** Original Form/record definitions and passive configuration only. No form
 * submission, runtime record write, model or provider is part of this fixture. */
export async function formDesignEdits(f: Awaited<ReturnType<typeof publicSystemDesignFixture>>): Promise<readonly HeadlessSemanticEdit[]> {
  const record = await f.repository.readRecord(f.scope.workspaceId, f.record.systemId); assert.ok(record?.currentRevisionId);
  const revision = await f.repository.readRevision(f.scope.workspaceId, record.systemId, record.currentRevisionId); assert.ok(revision);
  const page = revision.instances.find(row => row.definitionRef.id === "builtin.layout.page.single"); assert.ok(page);
  const add = (instanceId: string, definitionId: string, parentInstanceId: string, order: number,
    configuration: AssetConfigurationValues = {}, slotId = "fields"): HeadlessSemanticEdit =>
    ({kind: "add", instanceId, definitionId, version: "3.0.0", parentInstanceId, slotId, order, configuration});
  const support = (instanceId: string, definitionId: string, configuration: AssetConfigurationValues): HeadlessSemanticEdit =>
    ({kind: "add-supporting-asset", instanceId, definitionId, version: "3.0.0", configuration});
  return [add("request.form", "builtin.form.form", String(page.instanceId), 0, {title: "Equipment request"}, "content"),
    add("request.intro", "builtin.form.field-group", "request.form", 0, {title: "Your request"}),
    add("request.details", "builtin.form.field-group", "request.form", 1, {title: "Details"}),
    add("request.count", "builtin.form.number-field", "request.intro", 0, {label: "Quantity", required: true, minimum: 1, maximum: 10}),
    add("request.reason", "builtin.form.text-field", "request.details", 0, {label: "Reason", required: true, minLength: 5, maxLength: 120}),
    add("request.confirm", "builtin.form.checkbox-field", "request.details", 1, {label: "Confirm request", required: true}),
    support("request.entity", "builtin.data.entity", {name: "EquipmentRequest"}),
    support("request.quantity-record", "builtin.data.field", {name: "quantity", label: "Quantity", type: "number"}),
    support("request.reason-record", "builtin.data.field", {name: "reason", label: "Reason", type: "text"}),
    support("request.create", "builtin.data.create-operation", {entity: "EquipmentRequest"}),
    {kind: "connect-form-route", bindingId: "request.small-route", fromPageId: "request.intro", destinationId: "request.form",
      when: {fieldId: "request.count", operator: "less-than", value: 2}, priority: 1},
    {kind: "connect-form-route", bindingId: "request.default-route", fromPageId: "request.intro", destinationId: "request.details", when: null, priority: 0},
    {kind: "connect-form-action", bindingId: "request.save-record", formInstanceId: "request.form", operationInstanceId: "request.create",
      mappings: [{fieldId: "request.count", recordField: "quantity"}, {fieldId: "request.reason", recordField: "reason"}]}];
}
