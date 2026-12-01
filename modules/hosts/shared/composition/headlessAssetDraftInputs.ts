import {PrepareHeadlessAssetDraftTransitionUseCase} from "../../../application/use-cases/asset/headless-asset-draft-transition.use-case";
import {types} from "node:util";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {createLocalAssetDefinitionRepositoryAdapter} from "../../../adapters/persistence/asset";
import {createStructuredAssetStudioAssetDraftRepository} from "../../../adapters/persistence/asset-studio";
import {createStructuredAssetDerivedCustomizationRepository} from "../../../adapters/persistence/asset-authoring";
import {createStructuredAssetImplementationRepository, createStructuredAssetImplementationBackingResourceRepository} from "../../../adapters/persistence/asset-implementation";
import type {WorkspaceAssetAccessPort} from "../../../application/ports/asset/workspace-asset-access.port";
import type {AssetImplementationArtifactPort} from "../../../application/ports/asset-implementation";
import {AssetDerivedCustomizationTargetCatalogService} from "../../../application/services/asset";
import {ReadHeadlessAssetDraftInputsUseCase} from "../../../application/use-cases/asset/headless-asset-draft-inputs.use-case";
import {PrepareHeadlessAssetDraftChangeUseCase} from "../../../application/use-cases/asset/headless-asset-draft-change.use-case";
import {copyHeadlessAssetPlanningData as copy} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {isOrganizationId, type OrganizationId} from "../../../contracts/organization";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {readHeadlessAssetDraftInputs, readHeadlessPreparedAssetDraftChange, readHeadlessPreparedAssetDraftTransition, type HeadlessAssetDraftReadRequest} from "../../../contracts/headless";

/** Read existing metadata and verified original bases only. No Foundation
 * installer, dependency startup, write workflow or new approval owner opens. */
export function composeHeadlessAssetDraftInputs(options: {readonly documents: StructuredDocumentStore; readonly organizationId: OrganizationId;
  readonly definitionScope: "organization" | "platform"; readonly rootDirectory: string;
  readonly workspaceAccess: WorkspaceAssetAccessPort; readonly artifacts: AssetImplementationArtifactPort}) {
  if (!isOrganizationId(options.organizationId) || options.documents.organizationId !== undefined ||
      !["organization", "platform"].includes(options.definitionScope)) throw new Error("Original asset draft metadata owner is unavailable.");
  const partition = options.documents.forOrganization(options.organizationId);
  if (partition.organizationId !== options.organizationId) throw new Error("Original asset draft organization is unavailable.");
  const definitions = createLocalAssetDefinitionRepositoryAdapter({documents: options.definitionScope === "platform" ? options.documents : partition, rootDir: options.rootDirectory}),
    studio = createStructuredAssetStudioAssetDraftRepository(partition), customizations = createStructuredAssetDerivedCustomizationRepository(partition),
    implementations = createStructuredAssetImplementationRepository(partition), backingResources = createStructuredAssetImplementationBackingResourceRepository(partition);
  const targets = new AssetDerivedCustomizationTargetCatalogService({workspaceAccess: options.workspaceAccess, definitions, implementations, backingResources, artifacts: options.artifacts});
  return new ReadHeadlessAssetDraftInputsUseCase({organizationId: options.organizationId, workspaceAccess: options.workspaceAccess, studio, customizations, targets,
    prepareTransition: new PrepareHeadlessAssetDraftTransitionUseCase({organizationId: options.organizationId, workspaceAccess: options.workspaceAccess, studio, customizations, targets, definitions}),
    prepareChange: new PrepareHeadlessAssetDraftChangeUseCase({organizationId: options.organizationId, workspaceAccess: options.workspaceAccess, studio, customizations, targets, definitions})});
}
export function readHeadlessAssetDraftInputsResult(value: unknown, request: HeadlessAssetDraftReadRequest) {
  const unavailable = {ok: false, code: "headless.unavailable"} as const;
  try {
    if (types.isProxy(value)) return unavailable;
    const row = readStrictPassiveRecord(copy(value), ["ok", "operation", "value", "code"]);
    if (row.ok === false) {
      if (Object.keys(row).length !== 2) return unavailable;
      return row.code === "headless.forbidden" || row.code === "headless.not-found" || row.code === "headless.stale" ? {ok: false, code: row.code} as const : unavailable;
    }
    if (row.ok !== true || Object.keys(row).length !== 3 || row.operation !== request.operation) return unavailable;
    return request.operation === "assets.draft-inputs"
      ? {ok: true, operation: request.operation, value: readHeadlessAssetDraftInputs(row.value, request)} as const
      : request.operation === "assets.prepare-draft-transition" ? {ok: true, operation: request.operation, value: readHeadlessPreparedAssetDraftTransition(row.value, request)} as const
      : {ok: true, operation: request.operation, value: readHeadlessPreparedAssetDraftChange(row.value, request)} as const;
  } catch {return unavailable;}
}
