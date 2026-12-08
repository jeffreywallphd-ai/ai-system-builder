import assert from "node:assert/strict";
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
async function fixture(legacy = false, retainSettlement?: OriginalModelValidationOptions["retainSettlement"]) {
  const platform = createInMemoryStructuredDocumentStore(); let ids = 0, starts = 0, reads = 0, generic = 0, cancelled = 0, resolutions = 0, physical = false;
  const identity = await initializeLocalIdentityProfile({documents: platform, organizationDisplayName: "Synthetic", principalDisplayName: "Synthetic", now: () => at, createId: () => "synthetic." + ++ids});
  const documents = platform.forOrganization(identity.organizationId), rootDirectory = "/synthetic/desktop-validation";
  const workspaces = createLocalWorkspaceRepository({rootDirectory, documents});
  await workspaces.saveWorkspace({workspaceId, organizationId: identity.organizationId, displayName: "Synthetic", status: "active", createdAt: at, updatedAt: at});
  const authorization = composeDesktopWorkspaceAuthorization({documents: platform, localIdentity: identity});
  const taskReconciler = new OwnedTaskReconcilerService({setTimeout: (() => ({unref() {}})) as never, clearTimeout: (() => {}) as never});
  const runtimeTaskRegistry = {async startTask() {generic++; return {requestId: "legacy.1", status: "running"};},
    async getTaskStatus() {throw new Error("No generic read");}, async cancelTask() {throw new Error("No generic cancel");}, async listTasks() {return [];},
    ...(!legacy ? {async prepareValidationTask(request: any) {
      return {async start() {starts++; return {requestId: request.requestId, status: "running"};},
        async read() {reads++; return {requestId: request.requestId, workspaceId, taskType: TaskType.MODEL_VALIDATION,
          concurrencyClass: "cpu-light", status: "succeeded", data: {modelRecordId: "model.1", status: "valid",
            validationReportPath: "validation-report:" + "a".repeat(64), serializationFormat: "safetensors", tensorChecksCompleted: true, validationStrictness: "normal"}};},
        async cancel() {cancelled++; return {requestId: request.requestId, status: "running", cancelled: false};},
        isSettled() {return physical;}, async refreshSettlement() {return physical;}, releaseUnused() {return starts === 0;}};
    }} : {})};
  const options = {storageRootDirectory: rootDirectory, now: () => at, documents, tokenProvider: () => undefined, taskReconciler,
    validation: {identity, platform, workspaces, authorization,
      ...(retainSettlement ? {retainOriginalValidationSettlement: retainSettlement} : {})}, async getArtifacts() {throw new Error("No Artifact initialization");},
    async getRuntimeTaskFeatures() {resolutions++; return {runtimeTaskRegistry, runtimeCapabilityGuard: {
      async requireCapabilityReady(capabilityId: any) {return createRuntimeCapabilityStatus({capabilityId, status: "ready"});}}};},
    async getPythonRuntimeFoundation() {throw new Error("No Python startup");}};
  const feature = composeDesktopModelFeature(options);
  await feature.modelRegistry.registerDownloadedModel({workspaceId, modelRecordId: "model.1", displayName: "Synthetic", provider: "huggingface", source: "local", artifactForm: "full-model", localPath: "/synthetic/registered"});
  return {feature, options, platform, documents, identity, taskReconciler, workspaces,
    finish() {physical = true;}, facts: () => ({starts, reads, generic, cancelled, resolutions}),
    async revoke() {const repositories = createStructuredOrganizationRepositories(platform);
      const membership = await repositories.memberships.readMembership(identity); assert.ok(membership);
      await repositories.memberships.saveMembership({...membership, status: "suspended"});}};
}

test("Desktop retains the same original validation cache without expanding business access", async () => {
  const group = new OriginalModelSettlementGroupService(); let registrations = 0;
  const f = await fixture(false, witness => {registrations++; const ok = group.registerOriginal(witness); group.seal(); return ok;});
  assert.equal(registrations, 0); assert.equal(f.facts().resolutions, 0);
  const start = await f.feature.validateModelUseCase.execute({workspaceId, modelRecordId: "model.1"});
  assert.equal(registrations, 1); assert.equal(group.isSettled(), false);
  await f.revoke(); f.finish(); await f.taskReconciler.reconcileNow();
  const facts = f.facts(); assert.equal(group.isSettled(), true); assert.deepEqual(f.facts(), facts);
  await assert.rejects(f.feature.validateModelUseCase.read(start.requestId));
  assert.equal(f.facts().generic, 0);
});

test("Desktop configured validation retention refuses unsupported native and callback replacement", async () => {
  const f = await fixture(true, () => true);
  await assert.rejects(f.feature.validateModelUseCase.execute({workspaceId, modelRecordId: "model.1"}));
  assert.equal(f.facts().generic, 0);
  let replacements = 0; f.options.validation.retainOriginalValidationSettlement = () => {replacements++; return true;};
  await assert.rejects(f.feature.validateModelUseCase.execute({workspaceId, modelRecordId: "model.1"}));
  assert.equal(replacements + f.facts().generic + f.facts().starts, 0);
});

test("Desktop composition finalizes its original validation in the background without renderer polling", async () => {
  const f = await fixture(); assert.equal(f.facts().resolutions, 0);
  await f.feature.validateModelUseCase.execute({workspaceId, modelRecordId: "model.1"});
  await f.taskReconciler.reconcileNow();
  assert.equal((await f.feature.modelRegistry.readRecordedModel(workspaceId, "model.1")).validationStatus, "valid");
  assert.equal(await f.platform.readDocument("model-registry", "models.json"), undefined);
  assert.equal(f.taskReconciler.status.pending, 1); assert.equal(f.facts().starts, 1); assert.equal(f.facts().generic, 0);
  f.finish(); await f.taskReconciler.reconcileNow(); assert.equal(f.taskReconciler.status.pending, 0);
});

test("Desktop current stored membership denies dispatch and background Model publication", async () => {
  const f = await fixture(); await f.revoke();
  await assert.rejects(f.feature.validateModelUseCase.execute({workspaceId, modelRecordId: "model.1"}));
  assert.equal(f.facts().starts + f.facts().generic, 0); assert.equal(f.taskReconciler.status.pending, 0);
  const g = await fixture(); await g.feature.validateModelUseCase.execute({workspaceId, modelRecordId: "model.1"});
  await g.revoke(); await g.taskReconciler.reconcileNow();
  assert.equal((await g.feature.modelRegistry.readRecordedModel(workspaceId, "model.1")).validationStatus, undefined);
  assert.equal(g.taskReconciler.status.pending, 1); g.finish(); await g.taskReconciler.reconcileNow(); assert.equal(g.taskReconciler.status.pending, 0);
});

test("Desktop archived workspace and shutdown deny effects without manufacturing physical completion", async () => {
  const f = await fixture(), workspace = (await f.workspaces.readWorkspace(workspaceId))!;
  await f.workspaces.saveWorkspace({...workspace, status: "archived"});
  await assert.rejects(f.feature.validateModelUseCase.execute({workspaceId, modelRecordId: "model.1"}));
  assert.equal(f.facts().starts + f.facts().generic, 0);
  const g = await fixture(); await g.feature.validateModelUseCase.execute({workspaceId, modelRecordId: "model.1"});
  await g.taskReconciler.cancelAndReconcile(); assert.equal(g.facts().cancelled, 1); assert.equal(g.taskReconciler.status.pending, 1);
  await g.taskReconciler.settleAfterRuntimeStop(["python"]); assert.equal(g.taskReconciler.status.pending, 1);
  g.finish(); await g.taskReconciler.reconcileNow(); assert.equal(g.taskReconciler.status.pending, 0);
});

test("Desktop validation checks a permission change queued before its actual Model transaction", async () => {
  const f = await fixture();
  const composition = composeDesktopModelValidation({configuration: f.options.validation, documents: f.documents,
    rootDirectory: f.options.storageRootDirectory, taskReconciler: f.taskReconciler, resolveTasks: async () => {throw new Error("No runtime");}});
  const admission = await composition.originalValidation.prepareAdmission({workspaceId, modelRecordId: "model.1"});
  await admission.assertAllowed();
  const selection = await f.feature.modelRegistry.readModelValidationSelection(workspaceId, "model.1");
  let enter!: () => void, release!: () => void;
  const entered = new Promise<void>(r => {enter = r;}), held = new Promise<void>(r => {release = r;});
  const blocker = f.platform.runInTransaction(async owner => {
    enter(); await held;
    const repositories = createStructuredOrganizationRepositories(owner), membership = await repositories.memberships.readMembership(f.identity);
    assert.ok(membership); await repositories.memberships.saveMembership({...membership, status: "suspended"});
  });
  await entered;
  const pending = f.feature.modelRegistry.applyValidationResultIfCurrent({workspaceId, modelRecordId: "model.1", expectedRevision: selection.revision,
    result: {modelRecordId: "model.1", status: "valid"}, control: admission});
  release(); await blocker; await assert.rejects(pending);
  assert.equal((await f.feature.modelRegistry.readRecordedModel(workspaceId, "model.1")).validationStatus, undefined);
});

test("Desktop healthy legacy producers retain one ordinary dispatch and configured current policy", async () => {
  const f = await fixture(true); await f.feature.validateModelUseCase.execute({workspaceId, modelRecordId: "model.1"});
  assert.equal(f.facts().generic, 1); assert.equal(f.taskReconciler.status.pending, 0);
  const g = await fixture(true); await g.revoke(); await assert.rejects(g.feature.validateModelUseCase.execute({workspaceId, modelRecordId: "model.1"}));
  assert.equal(g.facts().generic, 0);
});

test("Desktop Root supplies its actual platform, original identity and scoped workspace policy", () => {
  const source = readFileSync("modules/hosts/desktop/composition/composeDesktopHost.ts", "utf8");
  assert.match(source, /validation: options\.localIdentity && options\.persistence\?\.documents && workspaceAuthorization/);
  assert.match(source, /identity: options\.localIdentity, platform: options\.persistence\.documents/);
  assert.match(source, /workspaces: startupWorkspaceShell\.workspaceRepository, authorization: workspaceAuthorization/);
});

test("Desktop legacy validation rechecks stored permission after the actual lazy start lookup", async t => {
  const f = await fixture(true); t.after(() => f.taskReconciler.stopObservation());
  const original = f.options.getRuntimeTaskFeatures; let selections = 0, revoked = false;
  f.options.getRuntimeTaskFeatures = async function () {
    const value = await original.call(f.options);
    // Original readiness, original selection, legacy readiness, then legacy start.
    if (++selections === 4) {await f.revoke(); revoked = true;}
    return value;
  };
  await assert.rejects(f.feature.validateModelUseCase.execute({workspaceId, modelRecordId: "model.1"}));
  assert.equal(revoked, true, "The stored membership change must occur during actual lazy selection");
  assert.equal(f.facts().generic, 0, "Validation started after stored permission was withdrawn");
  assert.equal(f.facts().starts, 0);
});

test("fixed validation permission follows runtime lookup and an entered ACK survives shutdown", async t => {
  const f = await fixture(true); t.after(() => f.taskReconciler.stopObservation()); const events: string[] = [];
  const deny = async (): Promise<never> => {throw new Error("No unrelated legacy operation.");};
  const runtime = {async startTask(request: {taskType: string}) {
    assert.equal(this, runtime); assert.equal(request.taskType, TaskType.MODEL_VALIDATION); events.push("start");
    f.taskReconciler.stopAccepting(); return {requestId: "original.legacy.validation", status: "running" as const};
  }, getTaskStatus: deny, cancelTask: deny, listTasks: deny};
  const original = f.options.validation.authorization;
  const policy = composeDesktopModelValidation({configuration: {...f.options.validation, authorization: {
    async authorizeWorkspaceOperation(command) {events.push("policy:" + command.operation); return original.authorizeWorkspaceOperation(command);}}},
    documents: f.documents, rootDirectory: f.options.storageRootDirectory, taskReconciler: f.taskReconciler,
    resolveTasks: async () => {events.push("resolve"); return runtime;}});
  await assert.rejects(policy.startLegacyValidation({workspaceId, taskType: TaskType.MODEL_DOWNLOAD, payload: {}}));
  assert.deepEqual(events, []);
  const reply = await policy.startLegacyValidation({workspaceId, taskType: TaskType.MODEL_VALIDATION, payload: {}});
  assert.equal(reply.requestId, "original.legacy.validation");
  assert.deepEqual(events, ["resolve", "policy:model.validation", "start"]);
});
