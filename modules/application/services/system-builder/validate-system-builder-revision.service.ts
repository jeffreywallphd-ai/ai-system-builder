import type {
  AssetBinding,
  AssetDefinition,
  AssetInstance,
  AssetPort,
  AssetReference,
  AssetValidationIssue,
} from "../../../contracts/asset";
import type {
  SystemBuilderRevision,
  SystemBuilderValidationResult,
} from "../../../contracts/system-builder";
import {
  readSystemBuilderConversationInteraction,
  readSystemBuilderModelBinding,
  SYSTEM_BUILDER_MODEL_BINDING_FIELD_ID,
} from "../../../contracts/system-builder";
import type { AssetDefinitionVersionReaderPort } from "../../ports/asset-implementation";
import {
  deriveAssetValidationStatus,
  validateAssetBinding,
  validateAssetComposition,
  validateAssetInstance,
} from "../asset";
import { validateSystemBuilderStructure } from "./validate-system-builder-structure.service";
import { validateSystemFormRoutes } from "./system-form-rules.service";
import { validateSystemFormActions } from "./system-form-action.service";
import type { SystemBuilderModelAuthorityService } from "./system-builder-model-authority.service";

const MAX_ISSUES = 200;
export const MAX_SYSTEM_BUILDER_INSTANCES = 513;
const MAX_BATCHED_DEFINITIONS = 64;
export const MAX_SYSTEM_BUILDER_BINDINGS = 1_024;
export const MAX_SYSTEM_BUILDER_PLACEMENT_REFERENCES = 512;

const CYCLE_SENSITIVE_BINDING_KINDS = new Set([
  "control",
  "dependency",
  "runtime",
  "adapter",
]);

export class ValidateSystemBuilderRevisionService {
  public constructor(
    private readonly definitionReader: AssetDefinitionVersionReaderPort,
    private readonly now: () => string = () => new Date().toISOString(),
    private readonly modelAuthority?: SystemBuilderModelAuthorityService,
  ) {}

  public async execute(
    revision: Pick<
      SystemBuilderRevision,
      "composition" | "instances" | "bindings" | "structure" | "placements"
    > &
      Partial<Pick<SystemBuilderRevision, "targetWorkspaceId">>,
  ): Promise<SystemBuilderValidationResult> {
    const boundsIssue = revisionBoundsIssue(revision);
    if (boundsIssue) {
      return {
        status: "invalid",
        issues: [boundsIssue],
        validatedAt: this.now(),
      };
    }

    const issues: AssetValidationIssue[] = [];
    const instancesById = uniqueMap(
      revision.instances,
      (item) => String(item.instanceId),
      "instance",
      issues,
    );
    const bindingsById = uniqueMap(
      revision.bindings,
      (item) => String(item.bindingId),
      "binding",
      issues,
    );
    const definitionsById = await this.loadExactDefinitions(
      revision.instances,
      issues,
    );
    const context = { definitionsById, instancesById, bindingsById };

    append(
      issues,
      validateAssetComposition(revision.composition, context).issues,
      ["composition"],
    );
    revision.instances.forEach((instance, index) =>
      append(issues, validateAssetInstance(instance, context).issues, [
        "instances",
        String(index),
      ]),
    );
    revision.bindings.forEach((binding, index) =>
      append(issues, validateAssetBinding(binding, context).issues, [
        "bindings",
        String(index),
      ]),
    );

    validateCompositionMembership(
      revision.composition.instanceRefs,
      instancesById,
      "instance",
      issues,
    );
    validateCompositionMembership(
      revision.composition.bindingRefs ?? [],
      bindingsById,
      "binding",
      issues,
    );
    validateInstanceParents(
      revision.composition.compositionId,
      revision.instances,
      issues,
    );
    validateBindingEndpoints(revision.bindings, instancesById, issues);
    validatePortCardinality(
      revision.bindings,
      instancesById,
      definitionsById,
      issues,
    );
    validateDependencyCycles(revision.bindings, instancesById, issues);
    validateSystemBuilderStructure(
      revision,
      definitionsById,
      instancesById,
      issues,
    );
    validateConversationInteractions(revision, instancesById, issues);
    const formIssues = [...validateSystemFormRoutes(revision), ...validateSystemFormActions(revision)];
    if (formIssues.length) issues.unshift(...formIssues);
    await this.validateModelBindings(revision, issues);

    const boundedIssues = issues.slice(0, MAX_ISSUES);
    if (issues.length > MAX_ISSUES) {
      const firstError = issues.find((issue) => issue.severity === "error");
      if (firstError && !boundedIssues.includes(firstError)) boundedIssues[MAX_ISSUES - 1] = firstError;
      boundedIssues.push({
        severity: "warning",
        category: "composition",
        message: `Validation diagnostics were limited to ${MAX_ISSUES} issues.`,
      });
    }
    return {
      status: deriveAssetValidationStatus(issues),
      issues: boundedIssues,
      validatedAt: this.now(),
    };
  }

  private async loadExactDefinitions(
    instances: readonly AssetInstance[],
    issues: AssetValidationIssue[],
  ): Promise<Map<string, AssetDefinition>> {
    const definitions = new Map<string, AssetDefinition>();
    const exactReferences = instances.map(({ definitionRef }) => definitionRef)
      .filter(({ kind, version }) => kind === "asset-definition-version" && version);
    const batch = exactReferences.length > 1 && exactReferences.length <= MAX_BATCHED_DEFINITIONS
      ? await this.definitionReader.readExactDefinitions?.(exactReferences)
      : undefined;
    if (batch && batch.length !== exactReferences.length) throw new Error("Asset definition read returned an incomplete batch.");
    let batchIndex = 0;
    for (const [index, instance] of instances.entries()) {
      const reference = instance.definitionRef;
      if (reference.kind !== "asset-definition-version" || !reference.version) {
        issues.push({
          severity: "error",
          category: "identity",
          message:
            "System instances must pin an exact asset-definition version.",
          assetRef: instanceReference(instance),
          path: ["instances", String(index), "definitionRef"],
        });
        continue;
      }
      const definition = batch ? batch[batchIndex++] : await this.definitionReader.readExactDefinition(reference);
      if (
        !definition ||
        definition.definitionId !== reference.id ||
        String(definition.version) !== String(reference.version)
      ) {
        issues.push({
          severity: "error",
          category: "requirement",
          message:
            "The exact asset definition version is not available in this workspace.",
          assetRef: instanceReference(instance),
          path: ["instances", String(index), "definitionRef"],
        });
        continue;
      }
      definitions.set(String(definition.definitionId), definition);
    }
    return definitions;
  }

  private async validateModelBindings(
    revision: Pick<SystemBuilderRevision, "instances"> &
      Partial<Pick<SystemBuilderRevision, "targetWorkspaceId">>,
    issues: AssetValidationIssue[],
  ): Promise<void> {
    for (const [index, instance] of revision.instances.entries()) {
      if (
        String(instance.definitionRef.id) !== "conversation.message-composer"
      ) {
        continue;
      }
      const binding = readSystemBuilderModelBinding(
        instance.selectedConfiguration?.[SYSTEM_BUILDER_MODEL_BINDING_FIELD_ID],
      );
      const resolution =
        this.modelAuthority && revision.targetWorkspaceId
          ? await this.modelAuthority.resolve(
              revision.targetWorkspaceId,
              binding,
            )
          : {
              status: "denied" as const,
              message: "Model selection authority is unavailable.",
            };
      if (resolution.status === "denied") {
        issues.push({
          severity: "error",
          category: "configuration",
          message: resolution.message,
          assetRef: instanceReference(instance),
          path: [
            "instances",
            String(index),
            "selectedConfiguration",
            SYSTEM_BUILDER_MODEL_BINDING_FIELD_ID,
          ],
        });
      }
    }
  }
}

function validateConversationInteractions(
  revision: Pick<SystemBuilderRevision, "instances" | "bindings">,
  instancesById: ReadonlyMap<string, AssetInstance>,
  issues: AssetValidationIssue[],
): void {
  const interactions = revision.bindings.flatMap((binding, index) => {
    const interaction = readSystemBuilderConversationInteraction(binding);
    if (!interaction) return [];
    const composer = instancesById.get(interaction.composerInstanceId);
    const history = instancesById.get(interaction.historyInstanceId);
    if (
      String(composer?.definitionRef.id) !== "conversation.message-composer" ||
      String(history?.definitionRef.id) !==
        "conversation.message-history-display"
    ) {
      issues.push({
        severity: "error",
        category: "binding",
        message:
          "The conversation interaction must connect a message composer to a message history display.",
        path: [
          "bindings",
          String(index),
          "metadata",
          "systemBuilderInteraction",
        ],
      });
    }
    return [interaction];
  });

  revision.instances.forEach((instance, index) => {
    if (
      String(instance.definitionRef.id) !== "conversation.message-composer" ||
      !readSystemBuilderModelBinding(
        instance.selectedConfiguration?.[SYSTEM_BUILDER_MODEL_BINDING_FIELD_ID],
      )
    ) {
      return;
    }
    const matching = interactions.filter(
      (interaction) =>
        interaction.composerInstanceId === String(instance.instanceId),
    );
    if (matching.length !== 1) {
      issues.push({
        severity: "error",
        category: "binding",
        message:
          "Each conversation model binding requires one persisted-history interaction.",
        assetRef: instanceReference(instance),
        path: ["instances", String(index), "bindings"],
      });
    }
  });
}

function validateInstanceParents(
  compositionId: string,
  instances: readonly AssetInstance[],
  issues: AssetValidationIssue[],
): void {
  instances.forEach((instance, index) => {
    const parent = instance.parentCompositionRef;
    if (
      !parent ||
      parent.kind !== "asset-composition" ||
      String(parent.id) !== String(compositionId)
    ) {
      issues.push({
        severity: "error",
        category: "composition",
        message:
          "Every system instance must belong to the saved system composition.",
        assetRef: instanceReference(instance),
        path: ["instances", String(index), "parentCompositionRef"],
      });
    }
  });
}

function uniqueMap<T>(
  values: readonly T[],
  keyOf: (value: T) => string,
  label: "instance" | "binding",
  issues: AssetValidationIssue[],
): Map<string, T> {
  const result = new Map<string, T>();
  values.forEach((value, index) => {
    const key = keyOf(value);
    if (result.has(key)) {
      issues.push({
        severity: "error",
        category: label === "instance" ? "composition" : "binding",
        message: `System ${label} IDs must be unique.`,
        path: [`${label}s`, String(index)],
      });
    } else {
      result.set(key, value);
    }
  });
  return result;
}

function validateCompositionMembership<T>(
  references: readonly AssetReference[],
  values: ReadonlyMap<string, T>,
  label: "instance" | "binding",
  issues: AssetValidationIssue[],
): void {
  for (const [index, reference] of references.entries()) {
    if (!values.has(String(reference.id))) {
      issues.push({
        severity: "error",
        category: label === "instance" ? "composition" : "binding",
        message: `Composition ${label} references must resolve inside the saved system revision.`,
        path: ["composition", `${label}Refs`, String(index)],
      });
    }
  }
  for (const key of values.keys()) {
    if (!references.some((reference) => String(reference.id) === key)) {
      issues.push({
        severity: "error",
        category: label === "instance" ? "composition" : "binding",
        message: `Every saved system ${label} must be referenced by its composition.`,
        path: [`${label}s`, key],
      });
    }
  }
}

function validateBindingEndpoints(
  bindings: readonly AssetBinding[],
  instances: ReadonlyMap<string, AssetInstance>,
  issues: AssetValidationIssue[],
): void {
  bindings.forEach((binding, index) => {
    for (const [side, reference] of [
      ["sourceRef", binding.sourceRef],
      ["targetRef", binding.targetRef],
    ] as const) {
      if (
        reference.kind !== "asset-instance" ||
        !instances.has(String(reference.id))
      ) {
        issues.push({
          severity: "error",
          category: "binding",
          message:
            "System bindings must connect asset instances in the same revision.",
          path: ["bindings", String(index), side],
        });
      }
    }
  });
}

function validatePortCardinality(
  bindings: readonly AssetBinding[],
  instances: ReadonlyMap<string, AssetInstance>,
  definitions: ReadonlyMap<string, AssetDefinition>,
  issues: AssetValidationIssue[],
): void {
  for (const instance of instances.values()) {
    const definition = definitions.get(String(instance.definitionRef.id));
    for (const port of definition?.ports ?? []) {
      const count = bindings.filter((binding) =>
        port.direction === "input"
          ? String(binding.targetRef.id) === String(instance.instanceId) &&
            String(binding.targetPortRef?.id ?? "") === port.portId
          : String(binding.sourceRef.id) === String(instance.instanceId) &&
            String(binding.sourcePortRef?.id ?? "") === port.portId,
      ).length;
      const [minimum, maximum] = portBounds(port);
      if (count < minimum || (maximum !== undefined && count > maximum)) {
        issues.push({
          severity: "error",
          category: "binding",
          message: `Port "${port.portId}" requires ${describeBounds(minimum, maximum)}; found ${count}.`,
          assetRef: instanceReference(instance),
          path: [
            "instances",
            String(instance.instanceId),
            "ports",
            port.portId,
          ],
        });
      }
    }
  }
}

function portBounds(port: AssetPort): readonly [number, number | undefined] {
  const cardinality = port.cardinality;
  let minimum = cardinality?.minConnections ?? 0;
  let maximum = cardinality?.maxConnections;
  if (
    cardinality?.required ||
    cardinality?.preset === "required" ||
    cardinality?.preset === "one-or-more" ||
    cardinality?.preset === "exactly-one"
  ) {
    minimum = Math.max(minimum, 1);
  }
  if (
    cardinality?.preset === "exactly-one" ||
    cardinality?.allowMultiple === false
  ) {
    maximum = Math.min(maximum ?? 1, 1);
  }
  return [minimum, maximum] as const;
}

function describeBounds(minimum: number, maximum: number | undefined): string {
  if (maximum === minimum) {
    return `exactly ${minimum} connection${minimum === 1 ? "" : "s"}`;
  }
  if (maximum === undefined) {
    return `at least ${minimum} connection${minimum === 1 ? "" : "s"}`;
  }
  return `${minimum} to ${maximum} connections`;
}

function validateDependencyCycles(
  bindings: readonly AssetBinding[],
  instances: ReadonlyMap<string, AssetInstance>,
  issues: AssetValidationIssue[],
): void {
  const graph = new Map<string, Set<string>>(
    [...instances.keys()].map((id) => [id, new Set<string>()]),
  );
  for (const binding of bindings) {
    if (
      CYCLE_SENSITIVE_BINDING_KINDS.has(binding.bindingKind) &&
      graph.has(String(binding.sourceRef.id)) &&
      graph.has(String(binding.targetRef.id))
    ) {
      graph
        .get(String(binding.sourceRef.id))
        ?.add(String(binding.targetRef.id));
    }
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (id: string): boolean => {
    if (visiting.has(id)) return true;
    if (visited.has(id)) return false;
    visiting.add(id);
    for (const next of graph.get(id) ?? []) {
      if (visit(next)) return true;
    }
    visiting.delete(id);
    visited.add(id);
    return false;
  };
  for (const id of graph.keys()) {
    if (visit(id)) {
      issues.push({
        severity: "error",
        category: "composition",
        message:
          "Control, dependency, runtime, and adapter bindings must not contain a cycle.",
        path: ["bindings"],
      });
      return;
    }
  }
}

function revisionBoundsIssue(
  revision: Pick<
    SystemBuilderRevision,
    "composition" | "instances" | "bindings" | "placements"
  >,
): AssetValidationIssue | undefined {
  if (
    revision.instances.length > MAX_SYSTEM_BUILDER_INSTANCES ||
    revision.composition.instanceRefs.length > MAX_SYSTEM_BUILDER_INSTANCES
  ) {
    return boundedIssue(
      `System revisions may contain at most ${MAX_SYSTEM_BUILDER_INSTANCES} instances.`,
    );
  }
  if (
    revision.bindings.length > MAX_SYSTEM_BUILDER_BINDINGS ||
    (revision.composition.bindingRefs?.length ?? 0) >
      MAX_SYSTEM_BUILDER_BINDINGS
  ) {
    return boundedIssue(
      `System revisions may contain at most ${MAX_SYSTEM_BUILDER_BINDINGS} bindings.`,
    );
  }
  if (
    (revision.composition.placementRefs?.length ?? 0) >
    MAX_SYSTEM_BUILDER_PLACEMENT_REFERENCES
  ) {
    return boundedIssue(
      `System revisions may reference at most ${MAX_SYSTEM_BUILDER_PLACEMENT_REFERENCES} placements.`,
    );
  }
  return undefined;
}

function boundedIssue(message: string): AssetValidationIssue {
  return {
    severity: "error",
    category: "composition",
    message,
  };
}

function append(
  target: AssetValidationIssue[],
  source: readonly AssetValidationIssue[],
  prefix: readonly string[],
): void {
  for (const issue of source) {
    target.push({ ...issue, path: [...prefix, ...(issue.path ?? [])] });
  }
}

function instanceReference(instance: AssetInstance): AssetReference {
  return {
    kind: "asset-instance",
    id: String(instance.instanceId),
  } as AssetReference;
}
