import { createOrganizationId } from "../../../../contracts/organization";
import { createLocalAssetDefinitionRepositoryAdapter } from "../../../../adapters/persistence/asset";
import { createStructuredAssetDefinitionPublication } from "../../../../adapters/persistence/asset-publication";
import { createHash } from "node:crypto";
import { createInMemoryStructuredDocumentStore } from "../../../../adapters/persistence/shared";
import {
  createStructuredAssetImplementationBackingResourceRepository,
  createStructuredAssetImplementationRepository,
} from "../../../../adapters/persistence/asset-implementation";
import { createStructuredAssetDerivedCustomizationRepository } from "../../../../adapters/persistence/asset-authoring";
import { createAssetImplementationArtifactAdapter } from "../../../../adapters/storage/asset-implementation";
import { AssetDerivedCustomizationTargetCatalogService } from "../../../services/asset";
import type { AssetDefinitionRepositoryPort } from "../../../ports/asset";
import {
  ASSET_IMPLEMENTATION_BACKING_RESOURCE_MEDIA_TYPE,
  describeAssetImplementationBackingResourceFiles,
  normalizeAssetImplementationRelease,
  normalizeAssetImplementationRevocation,
  normalizeAssetImplementationRevocationId,
  normalizeSha256Digest,
  type AssetImplementationBackingResourceBundleV1,
} from "../../../../contracts/asset-implementation";
import { createWorkspaceId } from "../../../../contracts/workspace";
import { AssetDerivedCustomizationWorkflowUseCase } from "..";
const workspaceAccess = {async authorize() {}};

export async function createFixture(
  origin: "admitted-package" | "system-foundation" = "admitted-package",
  authoringOrigin?: "human-authored" | "ai-generated",
  baseAuthorship?: "human-authored" | "ai-generated" | "mixed" | "unknown",
  baseSourceKind?: "ai-generated",
) {
  const documents = createInMemoryStructuredDocumentStore().forOrganization(createOrganizationId("asset-publication.fixture"));
  const implementations =
    createStructuredAssetImplementationRepository(documents);
  const backingResources =
    createStructuredAssetImplementationBackingResourceRepository(documents);
  const customizations =
    createStructuredAssetDerivedCustomizationRepository(documents);
  const artifactStorage = memoryStorage();
  const artifacts = createAssetImplementationArtifactAdapter(artifactStorage);
  const definitions = createLocalAssetDefinitionRepositoryAdapter({rootDir: ".", documents});
  const publication = createStructuredAssetDefinitionPublication({artifacts, documents, ownerDocuments: documents, definitionScope: "organization"});
  const workspaceA = createWorkspaceId("workspace-a");
  const workspaceB = createWorkspaceId("workspace-b");
  const baseRef = {
    kind: "asset-definition-version",
    id: "asset.base-tool" as never,
    version: "1.0.0" as never,
  } as const;
  const derivedRef = {
    kind: "asset-definition-version",
    id: "asset.custom-tool" as never,
    version: "1.0.0" as never,
  } as const;
  const releaseId = "implementation-release.base-tool.1" as never;
  const definition = {
    definitionId: baseRef.id,
    assetType: "tool",
    assetFamily: "behavioral",
    version: baseRef.version,
    displayName: "Base Tool",
    description: "Base tool used for derived customization tests.",
    lifecycleStatus: "published",
    reviewStatus: "approved",
    provenance: {
      ...(baseAuthorship !== undefined ? {authorship: baseAuthorship} : {}),
      sourceKind: baseSourceKind ??
        (origin === "system-foundation" ? "system-generated" : "imported"),
      createdAt: "2026-07-18T12:00:00.000Z",
      createdBy:
        origin === "system-foundation"
          ? "system-foundation-installer"
          : "package-admission",
    },
    aiContext: {
      purpose: "Exercise a bounded test behavior.",
      userFacingSummary: "A base test tool.",
      developerFacingSummary: "A deterministic test fixture.",
      capabilities: ["test-behavior"],
      limitations: ["Test-only fixture."],
    },
  } as const;
  await definitions.saveDefinition(definition as any);

  const bundle: AssetImplementationBackingResourceBundleV1 = {
    formatVersion: "1.0",
    files: [
      {
        path: "frontend/view.tsx",
        role: "frontend-structure",
        mediaType: "text/typescript-jsx",
        content: "export const View = () => 'base';",
      },
      {
        path: "frontend/styles.css",
        role: "frontend-style",
        mediaType: "text/css",
        content: ".base { color: blue; }",
      },
      {
        path: "backend/logic.ts",
        role: "backend-logic",
        mediaType: "text/typescript",
        content: "export const behavior = 'base';",
      },
      {
        path: "frontend/compiled.js",
        role: "other",
        mediaType: "text/javascript",
        content: "export default 'compiled';",
      },
      {
        path: "other/definition.json",
        role: "other",
        mediaType: "application/json",
        content: JSON.stringify(definition, null, 2),
      },
    ],
  };
  const baseArtifact = await artifacts.putImmutable({
    workspaceId: workspaceA,
    kind: "source",
    mediaType: ASSET_IMPLEMENTATION_BACKING_RESOURCE_MEDIA_TYPE,
    content: JSON.stringify(bundle),
  });
  const release = normalizeAssetImplementationRelease({
    releaseId,
    workspaceId: workspaceA,
    definitionRef: baseRef,
    version: "1.0.0",
    status: "published",
    trustLevel: "workspace-approved",
    facets: [
      {
        facetId: "facet.base-tool.logic" as never,
        kind: "logic",
        runtimeKind: "declarative-engine",
        entryKey: "backend.logic",
        requiredCapabilities: [],
        compatibility: {
          definitionVersion: "1.0.0",
          hostApiRange: ">=1.0.0 <2.0.0",
          deploymentProfiles: ["local-desktop", "campus-server"],
        },
      },
    ],
    packageDigest: `sha256:${"a".repeat(64)}`,
    evidenceArtifacts: [],
    createdAt: "2026-07-18T12:00:00.000Z",
    publishedAt: "2026-07-18T12:00:00.000Z",
    publishedBy: "package-admission",
  });
  await implementations.saveRelease(release);
  await backingResources.save({
    backingResourceId: "implementation-backing.base-tool.1",
    origin,
    releaseId,
    definitionRef: baseRef,
    scope: "workspace",
    workspaceId: workspaceA,
    artifactWorkspaceId: workspaceA,
    sourceSnapshotId: "source-snapshot.base-tool.1" as never,
    artifact: baseArtifact,
    files: describeAssetImplementationBackingResourceFiles(bundle),
    createdAt: "2026-07-18T12:00:00.000Z",
    createdBy:
      origin === "system-foundation"
        ? "system-foundation-installer"
        : "package-admission",
  });
  const targets = new AssetDerivedCustomizationTargetCatalogService({ workspaceAccess,
    definitions,
    implementations,
    backingResources,
    artifacts,
  });
  let tick = 0;
  const constructorOptions = { publication, workspaceAccess: {...workspaceAccess}, authoringOrigin,
    customizations,
    targets,
    definitions,
    implementations,
    artifacts,
    digestText: (value: string) =>
      normalizeSha256Digest(
        `sha256:${createHash("sha256").update(value).digest("hex")}`,
      ),
    nextCustomizationId: () => "customization.asset.1",
    now: () => new Date(Date.UTC(2026, 6, 18, 13, 0, tick++)).toISOString(),
  };
  const workflow = new AssetDerivedCustomizationWorkflowUseCase(constructorOptions);
  return {
    documents,
    implementations,
    artifacts,
    artifactStorage,
    definitions,
    backingResources,
    targets,
    workflow,
    constructorOptions,
    createWorkflow(origin?: "human-authored" | "ai-generated") {
      return new AssetDerivedCustomizationWorkflowUseCase({...constructorOptions, authoringOrigin: origin});
    },
    workspaceA,
    workspaceB,
    baseRef,
    derivedRef,
    releaseId,
    baseArtifactDigest: baseArtifact.digest,
  };
}

export function memoryDefinitions(): AssetDefinitionRepositoryPort {
  const values = new Map<string, any>();
  return {
    async saveDefinition(value) {
      const key = `${value.definitionId}@${value.version}`;
      const existing = values.get(key);
      if (existing && JSON.stringify(existing) !== JSON.stringify(value)) {
        throw new Error("definition conflict");
      }
      values.set(key, structuredClone(value));
      return structuredClone(value);
    },
    async getDefinition(reference) {
      return structuredClone(
        values.get(`${reference.id}@${reference.version}`),
      );
    },
    async listDefinitions() {
      return { definitions: structuredClone([...values.values()]) };
    },
  };
}

export function memoryStorage() {
  const values = new Map<string, Uint8Array>();
  return {
    async storeArtifact(request: any) {
      if (values.has(request.descriptor.key)) {
        return {
          ok: false as const,
          error: { code: "conflict", message: "exists" },
        };
      }
      values.set(request.descriptor.key, Uint8Array.from(request.content));
      return { ok: true as const, value: { descriptor: request.descriptor } };
    },
    async retrieveArtifact(request: any) {
      const value = values.get(request.key);
      return value
        ? {
            ok: true as const,
            value: {
              descriptor: {
                key: request.key,
                mediaType: "application/octet-stream",
                sizeBytes: value.byteLength,
                checksum: {
                  algorithm: "sha256",
                  value: createHash("sha256").update(value).digest("hex"),
                },
              },
              content: value,
            },
          }
        : {
            ok: false as const,
            error: { code: "not-found", message: "missing" },
          };
    },
  } as any;
}
