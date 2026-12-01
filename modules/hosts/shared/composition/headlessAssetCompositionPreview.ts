import {types} from "node:util";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {createLocalAssetCompositionPlanRepositoryAdapter} from "../../../adapters/persistence/asset-composition";
import {createLocalEffectiveAssetProjectionRepositoryAdapter} from "../../../adapters/persistence/effective-asset-projections";
import {createLocalModelRegistryAdapter} from "../../../adapters/persistence/model";
import {PreviewHeadlessAssetCompositionUseCase} from "../../../application/use-cases/asset/headless-asset-composition-preview.use-case";
import {SystemBuilderModelAuthorityService} from "../../../application/services/system-builder";
import type {WorkspaceAssetAccessPort} from "../../../application/ports/asset/workspace-asset-access.port";
import {isOrganizationId} from "../../../contracts/organization";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {readHeadlessAssetCompositionPreview, type HeadlessAssetCompositionPreviewRequest} from "../../../contracts/headless";
import {copyHeadlessModelPlanData} from "./headlessModelDownloadReview";
import type {WorkspaceId} from "../../../contracts/workspace";
import {capturePrivateAssetViewData} from "../../../application/services/asset/private-asset-view-data";

/** Original metadata only. Never initialize headed features or the installer. */
export async function composeHeadlessAssetCompositionPreview(documents: StructuredDocumentStore, rootDirectory: string, workspaceAccess: WorkspaceAssetAccessPort,
  options: {readonly definitionDocuments?: StructuredDocumentStore;
    readonly authorizeRecordedModelRead?: (workspaceId: WorkspaceId) => Promise<boolean>} = {}) {
  const organizationId = documents.organizationId;
  if (!isOrganizationId(organizationId)) throw new Error("Asset preview requires an organization partition.");
  const partition = documents.forOrganization(organizationId);
  if (partition.organizationId !== organizationId) throw new Error("Asset preview partition is unavailable.");
  const {composeInternalAssetRegistry} = await import("./composeInternalAssetRegistry");
  const registry = composeInternalAssetRegistry({documents: partition, rootDirectory, definitionDocuments: options.definitionDocuments});
  const models = createLocalModelRegistryAdapter({documents: partition, rootDirectory,
    filePath: `${rootDirectory}/model-registry/models.json`, discovery: {enabled: false}});
  const recorded = models.readRecordedModel?.bind(models);
  const authorizeModel = options.authorizeRecordedModelRead;
  const modelAuthority = new SystemBuilderModelAuthorityService({
    async listModels() {throw new Error("Asset preview performs no Model discovery.");},
    async getModelRecord(workspaceId, modelRecordId) {
      if (!recorded || authorizeModel && await authorizeModel(workspaceId) !== true) throw new Error("Recorded Model metadata is unavailable.");
      const saved = await recorded(workspaceId, modelRecordId);
      const result = authorizeModel ? capturePrivateAssetViewData(saved) as typeof saved : saved;
      if (authorizeModel && await authorizeModel(workspaceId) !== true) throw new Error("Recorded Model metadata is unavailable.");
      return result;
    },
  });
  return new PreviewHeadlessAssetCompositionUseCase({organizationId, workspaceAccess, registry: registry.workspaceReadFacade,
    plans: createLocalAssetCompositionPlanRepositoryAdapter({documents: partition, rootDir: rootDirectory}),
    projections: createLocalEffectiveAssetProjectionRepositoryAdapter({documents: partition, rootDir: rootDirectory}), modelAuthority});
}

/** Detach the complete correlated result before a later permission await. */
export function readHeadlessAssetCompositionPreviewResult(raw: unknown, request: HeadlessAssetCompositionPreviewRequest) {
  const unavailable = {ok: false, code: "headless.unavailable"} as const;
  try {
    if (types.isProxy(raw)) return unavailable;
    const envelope = readStrictPassiveRecord(raw, ["ok", "operation", "value", "code"]);
    if (envelope.ok === false) {
      if (Object.keys(envelope).length !== 2) return unavailable;
      if (envelope.code === "headless.forbidden") return {ok: false, code: "headless.forbidden"} as const;
      if (envelope.code === "headless.not-found") return {ok: false, code: "headless.not-found"} as const;
      return unavailable;
    }
    if (envelope.ok !== true || Object.keys(envelope).length !== 3 || envelope.operation !== request.operation) return unavailable;
    const value = readHeadlessAssetCompositionPreview(copyHeadlessModelPlanData(envelope.value), request);
    return value ? {ok: true, operation: request.operation, value} as const : unavailable;
  } catch {return unavailable;}
}
