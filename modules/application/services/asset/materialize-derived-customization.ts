import type {AssetDefinition, AssetMetadata, AssetReference} from "../../../contracts/asset";
import {normalizeAssetCustomizationSourceChanges, type AssetDerivedCustomizationDraftRecord,
  type AssetDerivedCustomizationSemanticPatch, type AssetDerivedCustomizationTargetDetail,
  type AssetCustomizationSourceFileChange} from "../../../contracts/asset-authoring";
import {normalizeAssetImplementationBackingResourceBundle, type AssetImplementationArtifactDescriptor,
  type AssetImplementationBackingResourceBundleV1, type AssetImplementationBackingResourceFile,
  type AssetImplementationReleaseId, type AssetSourceSnapshotId} from "../../../contracts/asset-implementation";

/** Pure original materialization. Publication-candidate lifecycle is never a saved-view status. */
export function isUsableTarget(
  target: AssetDerivedCustomizationTargetDetail | undefined,
): target is AssetDerivedCustomizationTargetDetail & {
  definition: AssetDefinition;
  implementationReleaseId: AssetImplementationReleaseId;
  baseSourceSnapshotId: AssetSourceSnapshotId;
  baseSourceArtifact: AssetImplementationArtifactDescriptor;
} {
  return Boolean(
    target?.eligibility.eligible &&
      target.definition &&
      target.implementationReleaseId &&
      target.baseSourceSnapshotId &&
      target.baseSourceArtifact,
  );
}

export function isPinnedBaseCurrent(
  record: AssetDerivedCustomizationDraftRecord,
  target: AssetDerivedCustomizationTargetDetail | undefined,
): target is AssetDerivedCustomizationTargetDetail & {
  definition: AssetDefinition;
  implementationReleaseId: AssetImplementationReleaseId;
  baseSourceSnapshotId: AssetSourceSnapshotId;
  baseSourceArtifact: AssetImplementationArtifactDescriptor;
} {
  return Boolean(
    isUsableTarget(target) &&
      target.baseSourceSnapshotId === record.base.sourceSnapshotId &&
      sameArtifact(target.baseSourceArtifact, record.base.sourceArtifact),
  );
}

function derivedAuthorship(
  record: AssetDerivedCustomizationDraftRecord,
  base: AssetDefinition,
): Pick<NonNullable<AssetDefinition["provenance"]>, "sourceKind" | "authorship"> {
  const changes = record.provenance.authorship;
  // Keep old reviewed snapshots publishable. Legacy absence is not a newly
  // inferred origin, and does not retrospectively rewrite their source bytes.
  if (changes === undefined) return {sourceKind: "human-authored", authorship: "human-authored"};
  const inherited = base.provenance?.authorship;
  const known = inherited === "human-authored" || inherited === "ai-generated" || inherited === "mixed";
  const authorship = !known ? "unknown" : inherited === changes ? inherited : "mixed";
  const includesAi = changes === "ai-generated" || changes === "mixed" || inherited === "ai-generated" || inherited === "mixed" || base.provenance?.sourceKind === "ai-generated";
  return {sourceKind: includesAi ? "ai-generated" : "human-authored", authorship};
}

export function materializeDerivedDefinition(
  record: AssetDerivedCustomizationDraftRecord,
  base: AssetDefinition,
): AssetDefinition {
  const patch = record.semanticPatch as AssetDerivedCustomizationSemanticPatch &
    Record<string, unknown>;
  const metadata = mergeMetadata(base.metadata, patch);
  const attribution = derivedAuthorship(record, base);
  return {
    ...base,
    definitionId: record.derivedDefinitionRef.id,
    version: record.derivedDefinitionRef.version!,
    displayName:
      typeof patch["display-name"] === "string"
        ? patch["display-name"]
        : base.displayName,
    description:
      typeof patch.description === "string" ? patch.description : base.description,
    lifecycleStatus: "published",
    reviewStatus: "reviewed",
    provenance: {
      sourceKind: attribution.sourceKind,
      sourceAssetRefs: [record.base.definitionRef],
      derivedFromRefs: [record.base.definitionRef],
      authorship: attribution.authorship,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      createdBy: record.createdBy,
      updatedBy: record.createdBy,
      metadata: {
        customizationId: record.customizationId,
        baseImplementationReleaseId: record.base.implementationReleaseId,
        baseSourceSnapshotId: record.base.sourceSnapshotId,
      },
    },
    ...(patch["configuration-schema"] === undefined
      ? {}
      : { configurationSchema: patch["configuration-schema"] }),
    ...(patch["default-configuration"] === undefined
      ? {}
      : { defaultConfiguration: patch["default-configuration"] }),
    ...(patch.ports === undefined ? {} : { ports: patch.ports }),
    ...(patch["ai-context"] === undefined
      ? {}
      : { aiContext: patch["ai-context"] }),
    ...(patch.requirements === undefined
      ? {}
      : { requirements: patch.requirements }),
    ...(patch["composition-rules"] === undefined
      ? {}
      : { compositionRules: patch["composition-rules"] }),
    ...(patch.dependencies === undefined
      ? {}
      : { dependencies: patch.dependencies }),
    ...(metadata ? { metadata } : {}),
  };
}

function mergeMetadata(
  base: AssetMetadata | undefined,
  patch: AssetDerivedCustomizationSemanticPatch,
): AssetMetadata | undefined {
  const safe = patch["safe-metadata"];
  const metadata: Record<string, unknown> = {
    ...(base ?? {}),
    ...(safe && typeof safe === "object" && !Array.isArray(safe) ? safe : {}),
  };
  if (patch.summary !== undefined) metadata.summary = patch.summary;
  if (patch.tags !== undefined) metadata.tags = patch.tags;
  if (patch.classification !== undefined) {
    metadata.classification = patch.classification;
  }
  return Object.keys(metadata).length > 0 ? (metadata as AssetMetadata) : undefined;
}

export function materializeBackingBundle(
  baseResources: readonly {
    path: string;
    role: AssetImplementationBackingResourceFile["role"];
    mediaType: string;
    content: string;
    editable: boolean;
  }[],
  changes: readonly AssetCustomizationSourceFileChange[],
  definition: AssetDefinition,
): AssetImplementationBackingResourceBundleV1 {
  const files = new Map(materializeDerivedSourceFiles(baseResources, changes)
    .map(file => [file.path.toLowerCase(), file] as const));
  files.set("other/definition.json", {
    path: "other/definition.json",
    role: "other",
    mediaType: "application/json",
    content: JSON.stringify(definition, null, 2),
  });
  return normalizeAssetImplementationBackingResourceBundle({
    formatVersion: "1.0",
    files: [...files.values()].sort((left, right) =>
      left.path.localeCompare(right.path),
    ),
  });
}

export function materializeDerivedSourceFiles(
  baseResources: readonly (AssetImplementationBackingResourceFile & {readonly editable: boolean})[],
  changes: readonly AssetCustomizationSourceFileChange[],
): AssetImplementationBackingResourceFile[] {
  const files = new Map<string, AssetImplementationBackingResourceFile>();
  for (const resource of baseResources) {
    files.set(resource.path.toLowerCase(), {
      path: resource.path,
      role: resource.role,
      mediaType: resource.mediaType,
      content: resource.content,
    });
  }
  const normalizedChanges =
    changes.length === 0 ? [] : normalizeAssetCustomizationSourceChanges(changes);
  for (const change of normalizedChanges) {
    const key = change.path.toLowerCase();
    if (key === "other/definition.json") {
      throw new Error("The generated definition resource is protected.");
    }
    const existing = baseResources.find(
      (resource) => resource.path.toLowerCase() === key,
    );
    if (existing && !existing.editable) {
      throw new Error("Read-only backing resources cannot be changed.");
    }
    if (change.operation === "delete") {
      if (!existing) {
        throw new Error("Only an existing editable resource can be deleted.");
      }
      files.delete(key);
    } else {
      files.set(key, {
        path: change.path,
        role: change.role ?? existing?.role ?? "other",
        mediaType:
          change.mediaType ?? existing?.mediaType ?? "text/typescript",
        content: change.content,
      });
    }
  }
  return [...files.values()].sort((left, right) => left.path.localeCompare(right.path));
}

export function sameReference(left: AssetReference, right: AssetReference): boolean {
  return left.id === right.id && left.version === right.version;
}

export function sameArtifact(
  left: AssetImplementationArtifactDescriptor,
  right: AssetImplementationArtifactDescriptor,
): boolean {
  return (
    left.artifactId === right.artifactId &&
    left.digest === right.digest &&
    left.kind === right.kind &&
    left.mediaType === right.mediaType &&
    left.sizeBytes === right.sizeBytes
  );
}

