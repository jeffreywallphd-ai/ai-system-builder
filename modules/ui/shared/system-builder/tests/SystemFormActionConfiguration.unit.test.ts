import assert from "node:assert/strict";
import test from "node:test";
import * as rules from "../../../../application/services/system-builder/system-form-action-configuration.service";
import * as actions from "../SystemFormActionEditor";
import * as routes from "../SystemFormRoutingEditor";

test("both native Form controls retain their original public exports and share the application rules", () => {
  assert.equal(actions.SYSTEM_FORM_RECORD_FIELD_ID, "builtin.data.field");
  assert.equal(actions.SYSTEM_FORM_RECORD_FIELD_ID, rules.SYSTEM_FORM_RECORD_FIELD_ID);
  assert.equal(actions.readFormActionOptions, rules.readFormActionOptions);
  assert.equal(actions.isFormActionFieldCompatible, rules.isFormActionFieldCompatible);
  assert.equal(routes.isFormChoiceAsset, rules.isFormChoiceAsset);
  assert.equal(routes.readFormChoiceOptions, rules.readFormChoiceOptions);
  assert.deepEqual(actions.readFormActionOptions([]), { operations: [], operationCount: 0, recordFields: [] });
  assert.equal(routes.isFormChoiceAsset("builtin.form.radio-group"), true);
});
