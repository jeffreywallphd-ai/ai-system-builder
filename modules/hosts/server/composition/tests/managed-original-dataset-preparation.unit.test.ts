import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {composeManagedDatasetPreparationFeature} from "../composeManagedDatasetPreparationFeature";
import {OwnedTaskReconcilerService} from "../../../../application/services/runtime/owned-task-reconciler.service";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import {registerDatasetPreparationApiRoutes} from "../../../../adapters/transport/api-express/dataset-preparation/registerDatasetPreparationApiRoutes";
import {setExpressAuthContext} from "../../../../adapters/transport/api-express/security/expressAuthContext";
import {setExpressOrganizationContext} from "../../../../adapters/transport/api-express/security/expressOrganizationContext";

for (const configured of [false, true]) test(`Managed Dataset API ${configured ? "honors shared busy state" : "preserves default validation"} without starting a runtime`, async () => {
  const host = randomUUID(); assert(isHeadlessHostIncarnationId(host));
  const actor = {organizationId: createOrganizationId("org.managed-dataset"), principalId: "synthetic.operator", workspaceId: createWorkspaceId("workspace.managed-dataset")};
  const reconciler = new OwnedTaskReconcilerService(); reconciler.stopObservation(); let acquire = 0, runtime = 0;
  const noRuntime = async (): Promise<never> => {runtime++; throw new Error("No runtime or generic fallback.");};
  const configuration = {admission: {async acquire() {acquire++; return {kind: "busy" as const};}}, hostIncarnationId: host,
    registeredClientId: "ordinary.managed-dataset", getAuthoritativeContext: () => actor, isHostCurrent: () => true};
  const feature = composeManagedDatasetPreparationFeature({preparation: {taskReconciler: reconciler,
    runtimeTaskRegistry: {startTask: noRuntime, getTaskStatus: noRuntime, cancelTask: noRuntime, listTasks: noRuntime, prepareDatasetTask: noRuntime},
    storageBindings: {} as never, storage: {} as never, taskPowerLifecycle: {async startTask() {}, async completeTask() {}}},
    workspaceRepository: {async readWorkspace(workspaceId) {return {workspaceId, organizationId: actor.organizationId, status: "active"} as any;}},
    workspaceAuthorization: {async authorizeWorkspaceOperation() {}},
    ...(configured ? {readOrdinaryAdmission: () => configuration} : {})});
  // Preserve one stable construction-time configuration object.
  if (!configured) assert.equal(feature.normalPreparation, feature.preparation);
  const posts = new Map<string, any>(); registerDatasetPreparationApiRoutes({app: {get() {}, post(path, handler) {posts.set(path, handler);}}, prepareTrainingDatasetUseCase: feature.normalPreparation});
  const req: any = {body: {workspaceId: actor.workspaceId, command: {sourceArtifactIds: configured ? ["source.one"] : [], recipe: {
    task: {taskType: "llm-instruction", textInputMode: "generate"}, normalization: {targetFormat: "markdown"}, chunking: {strategy: "character", chunkSize: 500, chunkOverlap: 0},
    generation: {mode: "qa", model: {provider: "transformers", modelId: "synthetic/model"}}},
    split: {trainRatio: 0.8, testRatio: 0.2}, output: {format: "jsonl"}}}};
  setExpressAuthContext(req, {authenticated: true, authMethod: "oidc-bearer", principal: {principalId: actor.principalId, kind: "user", roles: [], scopes: ["artifact:read", "artifact:write"]}});
  setExpressOrganizationContext(req, actor);
  let body: any, status = 0; const response = {status(value: number) {status = value; return response;}, json(value: unknown) {body = value;}};
  await posts.get("/api/dataset-preparation/start")(req, response);
  assert.equal(body.ok, false); assert.equal(body.error.code, configured ? "unavailable" : "validation"); assert.equal(status, configured ? 503 : 400);
  assert.equal(runtime, 0); assert.equal(reconciler.status.pending, 0);
  assert.equal(acquire, configured ? 1 : 0);
});
