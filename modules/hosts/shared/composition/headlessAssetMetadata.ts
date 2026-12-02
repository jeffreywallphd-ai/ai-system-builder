import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {types} from "node:util";
import type {WorkspaceAssetAccessPort} from "../../../application/ports/asset/workspace-asset-access.port";
import {ReadHeadlessAssetMetadataUseCase} from "../../../application/use-cases/asset/headless-asset-metadata.use-case";
import {isOrganizationId} from "../../../contracts/organization";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {readHeadlessAssetInventory, readHeadlessAssetRecord, type HeadlessReadRequest} from "../../../contracts/headless";
import {copyHeadlessModelPlanData} from "./headlessModelDownloadReview";

/** Original metadata repositories/facade only. Never run the headed installer. */
export async function composeHeadlessAssetMetadata(documents: StructuredDocumentStore, rootDirectory: string,
  workspaceAccess: WorkspaceAssetAccessPort, options: {readonly definitionDocuments?: StructuredDocumentStore} = {}) {
  const definitionDocuments = options.definitionDocuments;
  const organizationId = documents.organizationId;
  if (!isOrganizationId(organizationId)) throw new Error("Asset metadata requires an organization partition.");
  const partition = documents.forOrganization(organizationId);
  if (partition.organizationId !== organizationId) throw new Error("Asset metadata partition is unavailable.");
  const {composeInternalAssetRegistry} = await import("./composeInternalAssetRegistry");
  const registry = composeInternalAssetRegistry({documents: partition, rootDirectory, definitionDocuments});
  return new ReadHeadlessAssetMetadataUseCase({organizationId, workspaceAccess, registry: registry.workspaceReadFacade});
}

/** Original Node passive-copy guard plus the asset codec's separately bound cursor. */
export function readHeadlessAssetMetadataResult(raw: unknown, request: HeadlessReadRequest) {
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
    if (envelope.ok !== true || Object.keys(envelope).length !== 3 || envelope.operation !== request.operation || types.isProxy(envelope.value)) return unavailable;
    if (request.operation === "assets.list") {
      const dto = readStrictPassiveRecord(envelope.value, ["workspaceId", "assets", "availability", "executionReadiness", "nextCursor"]);
      const {nextCursor, ...body} = dto;
      if (Object.prototype.hasOwnProperty.call(dto, "nextCursor") && (typeof nextCursor !== "string" || nextCursor.length > 8192)) return unavailable;
      const value = readHeadlessAssetInventory({...copyHeadlessModelPlanData(body) as object,
        ...(Object.prototype.hasOwnProperty.call(dto, "nextCursor") ? {nextCursor} : {})}, request.input);
      return value ? {ok: true, operation: request.operation, value} as const : unavailable;
    }
    if (request.operation === "assets.read") {
      const value = readHeadlessAssetRecord(copyHeadlessModelPlanData(envelope.value), request.input);
      return value ? {ok: true, operation: request.operation, value} as const : unavailable;
    }
    return unavailable;
  } catch {return unavailable;}
}
