import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {DurableAutomationAdmissionService} from "../../../../application/services/headless-automation/durable-automation-admission.service";
import {createStructuredAutomationAdmissionStateAdapter} from "../../../../adapters/persistence/headless-automation";
import {createSqliteStructuredDocumentStore, migrateLocalSqliteDatabase} from "../../../../adapters/persistence/sqlite/sqlite-database";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import type {HeadlessAutomationOwner} from "../../../../application/ports/headless-automation";
import type {RuntimeTaskRegistryPort, PreparedRuntimeValidationTask} from "../../../../application/ports/runtime";
import test from "node:test";
import {readFileSync} from "node:fs";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {initializeLocalIdentityProfile} from "../../../../adapters/security/local-identity";
import {createLocalWorkspaceRepository} from "../../../../adapters/persistence/workspace";
import {createStructuredOrganizationRepositories} from "../../../../adapters/persistence/organization";
import {OwnedTaskReconcilerService} from "../../../../application/services/runtime/owned-task-reconciler.service";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {TaskType, createRuntimeCapabilityStatus} from "../../../../contracts/runtime";
import {composeDesktopModelFeature} from "../composeDesktopModelFeature";
import {composeDesktopWorkspaceAuthorization} from "../composeDesktopWorkspaceAuthorization";
import {composeDesktopModelValidation} from "../composeDesktopModelValidation";
import {OriginalModelSettlementGroupService} from "../../../../application/services/headless-automation/original-model-settlement-group.service";
import type {OriginalModelValidationOptions} from "../../../../application/use-cases/model/original-model-validation";

const workspaceId = createWorkspaceId("workspace.validation"), at = "2026-12-07T00:00:00.000Z";
async function fixture(legacy = false, db?: DatabaseSync, retainSettlement?: OriginalModelValidationOptions["retainSettlement"]) {
  const platform = createInMemoryStructuredDocumentStore(); let ids = 0, starts = 0, reads = 0, generic = 0, cancelled = 0, resolutions = 0, physical = false;
  const identity = await initializeLocalIdentityProfile({documents: platform, organizationDisplayName: "Synthetic", principalDisplayName: "Synthetic", now: () => at, createId: () => "synthetic." + ++ids});
  const documents = platform.forOrganization(identity.organizationId), rootDirectory = "/synthetic/desktop-validation";
  const workspaces = createLocalWorkspaceRepository({rootDirectory, documents});
  await workspaces.saveWorkspace({workspaceId, organizationId: identity.organizationId, displayName: "Synthetic", status: "active", createdAt: at, updatedAt: at});
  const authorization = composeDesktopWorkspaceAuthorization({documents: platform, localIdentity: identity});
  const host = randomUUID(); assert(isHeadlessHostIncarnationId(host));
  if (db) migrateLocalSqliteDatabase(db);
  const state = createStructuredAutomationAdmissionStateAdapter({documents: db ? createSqliteStructuredDocumentStore(db) : platform, hostIncarnationId: host, isHostCurrent: () => true});
  const admission = new DurableAutomationAdmissionService({hostIncarnationId: host, state, isAdmissionReady: () => true});
  const ordinaryValidationAdmission = {admission, hostIncarnationId: host, registeredClientId: "normal-validation-client"};
  let prepareHook: (() => void | Promise<void>) | undefined, startHook: (() => void | Promise<void>) | undefined;
  const taskReconciler = new OwnedTaskReconcilerService({setTimeout: (() => ({unref() {}})) as never, clearTimeout: (() => {}) as never});
  const runtimeTaskRegistry: RuntimeTaskRegistryPort = {async startTask() {generic++; return {requestId: "legacy.1", status: "running"};},
    async getTaskStatus() {throw new Error("No generic read");}, async cancelTask() {throw new Error("No generic cancel");}, async listTasks() {return {tasks: []};},
    ...(!legacy ? {async prepareValidationTask(request: any): Promise<PreparedRuntimeValidationTask> {
      await prepareHook?.();
      return {async start() {starts++; await startHook?.(); return {requestId: request.requestId, status: "running"};},
        async read() {reads++; return {requestId: request.requestId, workspaceId, taskType: TaskType.MODEL_VALIDATION,
          concurrencyClass: "cpu-light", status: "succeeded", data: {modelRecordId: "model.1", status: "valid",
            validationReportPath: "validation-report:" + "a".repeat(64), serializationFormat: "safetensors", tensorChecksCompleted: true, validationStrictness: "normal"}};},
        async cancel() {cancelled++; return {requestId: request.requestId, status: "running", cancelled: false};},
        isSettled() {return physical;}, async refreshSettlement() {return physical;}, releaseUnused() {return starts === 0;}};
    }} : {})};
  const options = {ordinaryValidationAdmission, storageRootDirectory: rootDirectory, now: () => at, documents, tokenProvider: () => undefined, taskReconciler,
    validation: {identity, platform, workspaces, authorization,
      ...(retainSettlement ? {retainOriginalValidationSettlement: retainSettlement} : {})}, async getArtifacts() {throw new Error("No Artifact initialization");},
    async getRuntimeTaskFeatures() {resolutions++; return {runtimeTaskRegistry, runtimeCapabilityGuard: {
      async requireCapabilityReady(capabilityId: any) {return createRuntimeCapabilityStatus({capabilityId, status: "ready"});}}};},
    async getPythonRuntimeFoundation() {throw new Error("No Python startup");}};
  const feature = composeDesktopModelFeature(options);
  await feature.modelRegistry.registerDownloadedModel({workspaceId, modelRecordId: "model.1", displayName: "Synthetic", provider: "huggingface", source: "local", artifactForm: "full-model", localPath: "/synthetic/registered"});
  return {feature, options, platform, documents, identity, taskReconciler, workspaces, host, admission,
    prepareHook(value: typeof prepareHook) {prepareHook = value;}, startHook(value: typeof startHook) {startHook = value;},
    finish() {physical = true;}, facts: () => ({starts, reads, generic, cancelled, resolutions}),
    async revoke() {const repositories = createStructuredOrganizationRepositories(platform);
      const membership = await repositories.memberships.readMembership(identity); assert.ok(membership);
      await repositories.memberships.saveMembership({...membership, status: "suspended"});}};
}

function otherOwner(f: Awaited<ReturnType<typeof fixture>>): HeadlessAutomationOwner {return {hostIncarnationId: f.host, organizationId: f.identity.organizationId, principalId: f.identity.principalId, registeredClientId: "external-client", workspaceId, automationId: randomUUID(), isCurrent: () => true};}

for (const backend of ["memory", "sqlite"] as const) test(`${backend}: actual Desktop validation queues once and retains shared model capacity through original completion`, async () => {
  const db = backend === "sqlite" ? new DatabaseSync(":memory:") : undefined;
  try {
    const f = await fixture(false, db); assert.equal(f.facts().resolutions, 0);
    const start = await f.feature.validateModelUseCase.execute({workspaceId, modelRecordId: "model.1"});
    assert.equal(start.status, "unknown"); assert.equal(start.modelRecordId, "model.1"); assert.equal(typeof start.requestId, "string");
    assert.equal((await f.admission.acquire(otherOwner(f))).kind, "busy");
    assert.equal((await f.feature.validateModelUseCase.read(start.requestId)).status, "valid");
    assert.equal(await f.feature.observeOriginalOrdinaryValidationSettlement(), false); assert.equal(f.facts().starts, 1);
    f.finish(); await f.taskReconciler.reconcileNow(); assert.equal(await f.feature.observeOriginalOrdinaryValidationSettlement(), true);
    const next = await f.admission.acquire(otherOwner(f)); assert.equal(next.kind, "admitted");
    if (next.kind === "admitted") assert.equal(await next.lease.retire(), "retired");
    assert.equal(f.facts().starts, 1); assert.equal(f.facts().generic, 0);
  } finally {db?.close();}
});

test("an already active external automation prevents any normal validation runtime lookup", async () => {
  const f = await fixture(), active = await f.admission.acquire(otherOwner(f)); assert.equal(active.kind, "admitted");
  await assert.rejects(f.feature.validateModelUseCase.execute({workspaceId, modelRecordId: "model.1"}));
  assert.equal(f.facts().starts + f.facts().generic + f.facts().resolutions, 0);
  if (active.kind === "admitted") assert.equal(await active.lease.retire(), "retired");
});

test("revoked queued disclosure retains the actual original job until it physically finishes", async () => {
  const f = await fixture(); f.startHook(() => f.revoke());
  await assert.rejects(f.feature.validateModelUseCase.execute({workspaceId, modelRecordId: "model.1"}));
  assert.equal(f.facts().starts, 1); assert.equal((await f.admission.acquire(otherOwner(f))).kind, "busy");
  assert.equal(await f.feature.observeOriginalOrdinaryValidationSettlement(), false);
  f.finish(); await f.taskReconciler.reconcileNow(); assert.equal(await f.feature.observeOriginalOrdinaryValidationSettlement(), true);
  assert.equal(f.facts().generic, 0); assert.equal(f.facts().starts, 1);
});

test("a private client change during native preparation prevents actual model start", async () => {
  const f = await fixture(); f.prepareHook(() => {f.options.ordinaryValidationAdmission.registeredClientId = "changed-client";});
  await assert.rejects(f.feature.validateModelUseCase.execute({workspaceId, modelRecordId: "model.1"}));
  assert.equal(f.facts().starts + f.facts().generic, 0);
  assert.equal(await f.feature.observeOriginalOrdinaryValidationSettlement(), true);
});

test("configured unsupported native validation cannot fall back to the legacy task runner", async () => {
  const f = await fixture(true);
  await assert.rejects(f.feature.validateModelUseCase.execute({workspaceId, modelRecordId: "model.1"}));
  assert.equal(f.facts().starts + f.facts().generic, 0);
  assert.equal(await f.feature.observeOriginalOrdinaryValidationSettlement(), true);
});

test("foreign workspace policy denies before shared admission or runtime work", async () => {
  const f = await fixture();
  await assert.rejects(f.feature.validateModelUseCase.execute({workspaceId: createWorkspaceId("workspace.missing"), modelRecordId: "model.1"}));
  assert.equal(f.facts().starts + f.facts().generic + f.facts().resolutions, 0);
  const next = await f.admission.acquire(otherOwner(f)); assert.equal(next.kind, "admitted");
  if (next.kind === "admitted") assert.equal(await next.lease.retire(), "retired");
});

test("a changed or asynchronous private native fence denies without an unhandled rejection", async () => {
  const f = await fixture(); let hooks = 0;
  const input = {configuration: f.options.validation, documents: f.documents, rootDirectory: f.options.storageRootDirectory,
    taskReconciler: f.taskReconciler, resolveTasks: async () => (await f.options.getRuntimeTaskFeatures()).runtimeTaskRegistry,
    assertValidationCurrent() {hooks++;}};
  const composed = composeDesktopModelValidation(input);
  input.assertValidationCurrent = () => {hooks++;};
  const changed = await composed.originalValidation.prepareAdmission({workspaceId, modelRecordId: "model.1"});
  await assert.rejects(changed.assertAllowed()); assert.equal(hooks, 0);
  const asynchronous = composeDesktopModelValidation({...input, assertValidationCurrent: () => Promise.reject(new Error("Synthetic bad fence.")) as never});
  const denied = await asynchronous.originalValidation.prepareAdmission({workspaceId, modelRecordId: "model.1"});
  await assert.rejects(denied.assertAllowed()); await new Promise<void>(done => setImmediate(done));
  assert.equal(f.facts().starts + f.facts().generic + f.facts().resolutions, 0);
});
