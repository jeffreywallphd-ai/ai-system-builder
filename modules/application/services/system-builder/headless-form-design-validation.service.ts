import {readSystemFormAction, SYSTEM_FORM_ACTION_METADATA_KEY} from "../../../contracts/system-builder";
import {compileSystemFormAction} from "./system-form-action.service";
import {isFormActionFieldCompatible, readFormActionOptions} from "./system-form-action-configuration.service";
import {validateSystemFormRoutes, type SystemFormSource} from "./system-form-rules.service";

/** Closed native support definitions, never an unplaced visual-asset escape.
 * Admission still resolves exact versions through the observed workspace owner. */
const supportDefinitions = new Set([
  "builtin.data.entity", "builtin.data.field", "builtin.data.scalar-type", "builtin.data.validation-rule",
  "builtin.data.create-operation", "builtin.security.authorization-policy", "builtin.security.audit-event",
]);
export function isHeadlessFormSupportingDefinition(id: string): boolean {return supportDefinitions.has(id);}

/** Check the final draft, after all edits. A later configure/remove cannot
 * invalidate an earlier approved action or evade the native mapping policy. */
export function isHeadlessFormDesignValid(source: SystemFormSource): boolean {
  if (validateSystemFormRoutes(source).length) return false;
  const options = readFormActionOptions(source.instances);
  for (const binding of source.bindings) {
    if (!Object.prototype.hasOwnProperty.call(binding.metadata ?? {}, SYSTEM_FORM_ACTION_METADATA_KEY)) continue;
    const action = readSystemFormAction(binding), compiled = action && compileSystemFormAction(source, action.formId);
    if (!action || !compiled || options.operationCount !== 1 || options.operations.length !== 1 ||
        options.operations[0]!.instanceId !== action.operationId) return false;
    const fields = new Set(compiled.form.steps.flatMap(page => page.fields.map(field => field.id)));
    for (const mapping of action.mappings) {
      const field = source.instances.find(row => row.instanceId === mapping.fieldId),
        target = options.recordFields.find(row => row.name === mapping.recordField);
      if (!fields.has(mapping.fieldId) || !field || !target || !isFormActionFieldCompatible(field, target)) return false;
    }
  }
  return true;
}
