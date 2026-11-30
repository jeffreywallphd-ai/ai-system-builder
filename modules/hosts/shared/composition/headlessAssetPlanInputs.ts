import {types} from "node:util";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {createLocalAssetCompositionPlanRepositoryAdapter} from "../../../adapters/persistence/asset-composition";
import {createLocalEffectiveAssetProjectionRepositoryAdapter} from "../../../adapters/persistence/effective-asset-projections";
import type {WorkspaceAssetAccessPort} from "../../../application/ports/asset/workspace-asset-access.port";
import {ReadHeadlessAssetPlanInputsUseCase} from "../../../application/use-cases/asset/headless-asset-plan-inputs.use-case";
import {PrepareHeadlessAssetPlanChangeUseCase} from "../../../application/use-cases/asset/headless-asset-plan-change.use-case";
import {ListAssetCompositionPlansUseCase, ReadAssetCompositionPlanUseCase} from "../../../application/use-cases/asset-composition";
import {isOrganizationId} from "../../../contracts/organization";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {readHeadlessAssetPlanInputs, readHeadlessPreparedAssetPlanChange,
  type HeadlessAssetPlanningReadRequest} from "../../../contracts/headless";
import {copyHeadlessAssetPlanningData} from "../../../application/use-cases/asset/headless-asset-planning-data";

/** Original organization-pinned metadata repositories only. No headed feature,
 * installer, Model registry, runtime, provider or saved-step owner is opened. */
export function composeHeadlessAssetPlanInputs(documents: StructuredDocumentStore, rootDirectory: string, workspaceAccess: WorkspaceAssetAccessPort) {
  const organizationId = documents.organizationId;
  if (!isOrganizationId(organizationId)) throw new Error("Asset plan inputs require an organization partition.");
  const partition = documents.forOrganization(organizationId);
  if (partition.organizationId !== organizationId) throw new Error("Asset plan inputs organization is unavailable.");
  const plans = createLocalAssetCompositionPlanRepositoryAdapter({documents: partition, rootDir: rootDirectory}),
    projections = createLocalEffectiveAssetProjectionRepositoryAdapter({documents: partition, rootDir: rootDirectory});
  return new ReadHeadlessAssetPlanInputsUseCase({organizationId, workspaceAccess,
    listPlans: new ListAssetCompositionPlansUseCase({repository: plans, workspaceAccess}),
    readPlan: new ReadAssetCompositionPlanUseCase({repository: plans, workspaceAccess}), projections,
    prepareChange: new PrepareHeadlessAssetPlanChangeUseCase({organizationId, workspaceAccess, plans, projections})});
}

/** Capture the complete correlated result before another permission await. */
export function readHeadlessAssetPlanInputsResult(raw: unknown, request: HeadlessAssetPlanningReadRequest) {
  const unavailable = {ok: false, code: "headless.unavailable"} as const;
  try {
    if (types.isProxy(raw)) return unavailable;
    const row = readStrictPassiveRecord(copyHeadlessAssetPlanningData(raw), ["ok", "code", "operation", "value"]);
    if (row.ok === false) {
      if (Object.keys(row).length !== 2) return unavailable;
      if (row.code === "headless.forbidden" || row.code === "headless.not-found" || row.code === "headless.stale") return {ok: false, code: row.code} as const;
      return unavailable;
    }
    if (row.ok !== true || Object.keys(row).length !== 3 || row.operation !== request.operation) return unavailable;
    if (request.operation === "assets.plan-inputs") return {ok: true, operation: request.operation, value: readHeadlessAssetPlanInputs(row.value, request)} as const;
    return {ok: true, operation: request.operation, value: readHeadlessPreparedAssetPlanChange(row.value, request)} as const;
  } catch {return unavailable;}
}
