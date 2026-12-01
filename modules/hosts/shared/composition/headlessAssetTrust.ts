import {types} from "node:util";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {createStructuredAssetDerivedCustomizationRepository} from "../../../adapters/persistence/asset-authoring";
import {createStructuredAssetStudioWorkflowRepository} from "../../../adapters/persistence/asset-studio";
import {createStructuredAssetImplementationRepository} from "../../../adapters/persistence/asset-implementation";
import {createStructuredAssetPackageRepository} from "../../../adapters/persistence/asset-package";
import {ReadHeadlessAssetTrustUseCase} from "../../../application/use-cases/asset/headless-asset-trust.use-case";
import {copyHeadlessAssetPlanningData as copy} from "../../../application/use-cases/asset/headless-asset-planning-data";
import type {WorkspaceAssetAccessPort} from "../../../application/ports/asset/workspace-asset-access.port";
import {isOrganizationId, type OrganizationId} from "../../../contracts/organization";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {HEADLESS_ASSET_TRUST_OPERATION, readHeadlessAssetTrustValue, type HeadlessAssetTrustRequest} from "../../../contracts/headless";

/** Open the original organization metadata readers, never an installer,
 * proposal artifact reader, package inspector or admission/build owner. */
export function composeHeadlessAssetTrust(options: {readonly documents: StructuredDocumentStore;
  readonly organizationId: OrganizationId; readonly workspaceAccess: WorkspaceAssetAccessPort}) {
  if (!isOrganizationId(options.organizationId) || options.documents.organizationId !== undefined)
    throw new Error("Original asset trust metadata owner is unavailable.");
  const partition = options.documents.forOrganization(options.organizationId);
  if (partition.organizationId !== options.organizationId) throw new Error("Original asset trust organization is unavailable.");
  return new ReadHeadlessAssetTrustUseCase({organizationId: options.organizationId, workspaceAccess: options.workspaceAccess,
    customizations: createStructuredAssetDerivedCustomizationRepository(partition), proposals: createStructuredAssetStudioWorkflowRepository(partition),
    implementations: createStructuredAssetImplementationRepository(partition), packages: createStructuredAssetPackageRepository(partition)});
}
export function readHeadlessAssetTrustResult(raw: unknown, request: HeadlessAssetTrustRequest) {
  const unavailable = {ok: false, code: "headless.unavailable"} as const;
  try {
    if (types.isProxy(raw)) return unavailable;
    const row = readStrictPassiveRecord(copy(raw), ["ok", "operation", "value", "code"]);
    if (row.ok === false) {
      if (Object.keys(row).length !== 2) return unavailable;
      return row.code === "headless.forbidden" || row.code === "headless.not-found" || row.code === "headless.stale"
        ? {ok: false, code: row.code} as const : unavailable;
    }
    if (row.ok !== true || Object.keys(row).length !== 3 || row.operation !== HEADLESS_ASSET_TRUST_OPERATION || request.operation !== row.operation) return unavailable;
    return {ok: true, operation: HEADLESS_ASSET_TRUST_OPERATION, value: readHeadlessAssetTrustValue(row.value, request)} as const;
  } catch {return unavailable;}
}
