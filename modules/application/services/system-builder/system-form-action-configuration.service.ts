import type { AssetInstance } from "../../../contracts/asset";
import {
  SYSTEM_FORM_ACTION_DEFINITION_ID, SYSTEM_FORM_ACTION_DEFINITION_VERSION,
} from "../../../contracts/system-builder";

/** Shared native Form configuration rules. This leaf performs no authorization,
 * mutation or runtime work. Keep saved input and exported UI behavior intact. */
export function isFormChoiceAsset(id: string): boolean {
  return id === "builtin.form.select-field" || id === "builtin.form.radio-group";
}

export function readFormChoiceOptions(field: AssetInstance) {
  const values = field.selectedConfiguration?.staticOptions;
  if (!Array.isArray(values)) return [];
  return values.filter((item): item is { optionId: string; label: string; value: string; disabled?: boolean } =>
    Boolean(item && typeof item === "object" && !Array.isArray(item) && typeof item.optionId === "string" &&
      typeof item.label === "string" && typeof item.value === "string"));
}

export const SYSTEM_FORM_RECORD_FIELD_ID = "builtin.data.field";

function exact(instance: AssetInstance, definitionId: string) {
  return instance.definitionRef.kind === "asset-definition-version" && instance.definitionRef.id === definitionId &&
    instance.definitionRef.version === SYSTEM_FORM_ACTION_DEFINITION_VERSION;
}

function availableEntity(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z][a-zA-Z0-9_.-]{0,63}$/.test(value) && !value.includes("..");
}

function availableRecordField(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(value) &&
    !Object.prototype.hasOwnProperty.call(Object.prototype, value);
}

export function readFormActionOptions(instances: readonly AssetInstance[]) {
  const operationInstances = instances.filter((instance) => instance.definitionRef.id === SYSTEM_FORM_ACTION_DEFINITION_ID);
  const operations = operationInstances.filter((instance) => exact(instance, SYSTEM_FORM_ACTION_DEFINITION_ID) &&
    availableEntity(instance.selectedConfiguration?.entity));
  const candidates = instances.flatMap((instance) => {
    const config = instance.selectedConfiguration;
    const name = config?.name;
    return exact(instance, SYSTEM_FORM_RECORD_FIELD_ID) && availableRecordField(name)
      ? [{ name, label: typeof config?.label === "string" && config.label.trim() ? config.label : name, type: config?.type, enumValues: config?.enumValues }]
      : [];
  });
  const counts = new Map<string, number>();
  for (const field of candidates) counts.set(field.name, (counts.get(field.name) ?? 0) + 1);
  const recordFields = candidates.filter((field) => counts.get(field.name) === 1);
  return { operations, operationCount: operationInstances.length, recordFields };
}

export function isFormActionFieldCompatible(source: AssetInstance, target: ReturnType<typeof readFormActionOptions>["recordFields"][number]): boolean {
  const type = source.definitionRef.id;
  if (target.type === "number") return type === "builtin.form.number-field";
  if (target.type === "date") return type === "builtin.form.date-time-field" &&
    (!source.selectedConfiguration?.dateTimeKind || source.selectedConfiguration.dateTimeKind === "date");
  if (target.type === "text") return type === "builtin.form.text-field" || type === "builtin.form.text-area" || isFormChoiceAsset(type);
  if (target.type === "enum" && isFormChoiceAsset(type) && Array.isArray(target.enumValues)) {
    const allowed = new Set(target.enumValues);
    const choices = readFormChoiceOptions(source).filter((choice) => !choice.disabled);
    return choices.length > 0 && choices.every((choice) => allowed.has(choice.value));
  }
  return false;
}

