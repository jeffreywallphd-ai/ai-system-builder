import assert from "node:assert/strict";
import {lstat, mkdtemp, readdir, realpath, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {dirname, join} from "node:path";
import test, {type TestContext} from "node:test";
import {randomUUID} from "node:crypto";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import {DurableAutomationAdmissionService} from "../../../../application/services/headless-automation/durable-automation-admission.service";
import {createStructuredAutomationAdmissionStateAdapter} from "../../../../adapters/persistence/headless-automation";
import type {HeadlessAutomationOwner} from "../../../../application/ports/headless-automation";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {initializeLocalIdentityProfile} from "../../../../adapters/security/local-identity";
import {createLocalWorkspaceRepository} from "../../../../adapters/persistence/workspace";
import {createStructuredOrganizationRepositories} from "../../../../adapters/persistence/organization";
import {OwnedTaskReconcilerService} from "../../../../application/services/runtime/owned-task-reconciler.service";
import type {PreparedRuntimeOrdinaryTrainingTask, RuntimeTaskRegistryPort} from "../../../../application/ports/runtime";
import type {ModelTrainingRequest} from "../../../../contracts/model";
import {TaskType, createRuntimeCapabilityStatus, type RuntimeTaskRecord, type StartRuntimeTaskRequest} from "../../../../contracts/runtime";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {composeDesktopModelFeature} from "../composeDesktopModelFeature";
import {composeDesktopWorkspaceAuthorization} from "../composeDesktopWorkspaceAuthorization";
import type {OriginalOrdinaryTrainingOptions} from "../../../../application/use-cases/model/original-ordinary-training";
import {OriginalModelSettlementGroupService} from "../../../../application/services/headless-automation/original-model-settlement-group.service";

const exists = async (path?: string) => !!path && !!await lstat(path).catch(() => undefined);
async function fixture(t: TestContext, settings: {missing?: boolean; unsupported?: boolean; configured?: boolean;
  automation?: boolean;
  retainSettlement?: OriginalOrdinaryTrainingOptions["retainSettlement"]} = {}) {
  const parent = await realpath(tmpdir()), root = await realpath(await mkdtemp(join(parent, "desktop-original-training-")));
  const identityAtCreation = await lstat(root, {bigint: true});
  const previous = {TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR};
  process.env.TEMP = root; process.env.TMP = root; process.env.TMPDIR = root;
  const reconciler = new OwnedTaskReconcilerService({setTimeout: (() => ({unref() {}})) as never, clearTimeout: (() => {}) as never});
  t.after(async () => {
    reconciler.stopObservation();
    const stats = await lstat(root, {bigint: true});
    assert.ok(stats.isDirectory() && !stats.isSymbolicLink()); assert.equal(stats.dev, identityAtCreation.dev);
    assert.equal(stats.ino, identityAtCreation.ino); assert.equal(await realpath(root), root); assert.equal(dirname(root), parent);
    // Only this fixture's synthetic files; no real worker/model or historical data.
    await rm(root, {recursive: true});
    for (const key of ["TEMP", "TMP", "TMPDIR"] as const) {
      if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key];
    }
  });
  const platform = createInMemoryStructuredDocumentStore(); let ids = 0;
  const at = "2026-12-08T00:00:00.000Z";
  const identity = await initializeLocalIdentityProfile({documents: platform, organizationDisplayName: "Synthetic",
    principalDisplayName: "Synthetic", now: () => at, createId: () => "synthetic.training." + ++ids});
  const documents = platform.forOrganization(identity.organizationId), workspaceId = createWorkspaceId("workspace.desktop-training");
  const workspaces = createLocalWorkspaceRepository({rootDirectory: root, documents});
  await workspaces.saveWorkspace({workspaceId, organizationId: identity.organizationId, displayName: "Synthetic",
    status: "active", createdAt: at, updatedAt: at});
  const authorization = composeDesktopWorkspaceAuthorization({documents: platform, localIdentity: identity});
  const host = randomUUID(); assert(isHeadlessHostIncarnationId(host));
  const admission = new DurableAutomationAdmissionService({hostIncarnationId: host, isAdmissionReady: () => true,
    state: createStructuredAutomationAdmissionStateAdapter({documents: platform, hostIncarnationId: host, isHostCurrent: () => true})});
  const competingOwner: HeadlessAutomationOwner = {hostIncarnationId: host, organizationId: identity.organizationId, workspaceId,
    principalId: identity.principalId, registeredClientId: "synthetic-client", automationId: randomUUID(), isCurrent: () => true};
  const state = {resolutions: 0, artifacts: 0, prepares: 0, starts: 0, generic: 0, cancels: 0, reads: 0,
    contentReads: 0, powers: 0, native: false, status: "failed" as RuntimeTaskRecord["status"],
    legacyIdOverride: undefined as string | undefined,
    onPrepare: undefined as (() => Promise<void>) | undefined, onStart: undefined as (() => Promise<void>) | undefined,
    onContent: undefined as (() => Promise<void>) | undefined};
  let command: StartRuntimeTaskRequest | undefined;
  const output = () => (command?.payload as any)?.output.outputDirectory as string | undefined;
  const input = () => (command?.payload as any)?.datasets[0]?.path as string | undefined;
  const taskRecord = (): RuntimeTaskRecord => ({requestId: command?.requestId ?? "legacy.training", workspaceId,
    taskType: TaskType.MODEL_TRAINING, concurrencyClass: "cpu-heavy", status: state.status,
    ...(state.status === "succeeded" ? {data: {runId: command!.requestId, status: "succeeded", outputDirectory: output(),
      generatedModelCandidate: {displayName: "Synthetic trained model", localPath: output(), provider: "huggingface", artifactForm: "full-model"}}} : {})});
  const runtime: RuntimeTaskRegistryPort = {
    async startTask(value) {state.generic++; command = {...value, requestId: value.requestId ?? state.legacyIdOverride ?? "legacy.training"};
      return {requestId: command.requestId!, status: "running"};},
    async getTaskStatus() {state.generic++; return taskRecord();}, async cancelTask() {state.generic++;
      return {requestId: command!.requestId!, status: "running", cancelled: false};}, async listTasks() {return {tasks: []};},
    ...(!settings.missing ? {async prepareOrdinaryTrainingTask(value: StartRuntimeTaskRequest) {
      assert.equal(this, runtime); state.prepares++; command = value; await state.onPrepare?.();
      if (settings.unsupported) return undefined;
      return {async start() {state.starts++; await state.onStart?.(); return {requestId: value.requestId!, status: "running"};},
        async read() {state.reads++; return taskRecord();},
        async cancel() {state.cancels++; return {requestId: value.requestId!, status: "cancelled", cancelled: true};},
        isSettled() {return state.native;}, async refreshSettlement() {return state.native;},
        releaseUnused() {return state.starts === 0;}} satisfies PreparedRuntimeOrdinaryTrainingTask;
    }} : {}),
  };
  const options = {storageRootDirectory: root, now: () => at, documents, taskReconciler: reconciler, tokenProvider: () => undefined,
    ...(settings.automation ? {ordinaryTrainingAdmission: {admission, hostIncarnationId: host, registeredClientId: "synthetic-client"}} : {}),
    ...(settings.configured === false ? {} : {validation: {identity, platform, workspaces, authorization,
      ...(settings.retainSettlement ? {retainOriginalTrainingSettlement: settings.retainSettlement} : {})}}),
    async getRuntimeTaskFeatures() {state.resolutions++; return {runtimeTaskRegistry: runtime,
      runtimeCapabilityGuard: {async requireCapabilityReady(capabilityId: any) {return createRuntimeCapabilityStatus({capabilityId, status: "ready"});}},
      taskPowerLifecycle: {async startTask() {}, async completeTask() {state.powers++;}}};},
    async getArtifacts() {state.artifacts++; return {
      artifactBindings: {async readArtifactStorageBindings() {return {ok: true, value: {bindings: [{artifactId: "dataset", workspaceId,
        role: "primary", backing: {kind: "artifact-object", provider: "local-filesystem", locator: "datasets/input.parquet"}}]}};}},
      storage: {async retrieveArtifact<TContent = Uint8Array>() {state.contentReads++; await state.onContent?.(); return {ok: true, value: {
        descriptor: {key: "datasets/input.parquet", mediaType: "application/x-parquet"},
        content: new TextEncoder().encode("Synthetic dataset") as TContent}};}},
    };}, async getPythonRuntimeFoundation() {throw new Error("No real runtime startup.");}};
  const feature = composeDesktopModelFeature(options);
  const request: ModelTrainingRequest = {workspaceId, trainingTask: "llm-classification", baseModel: {provider: "huggingface", modelId: "synthetic/base"},
    datasets: [{artifactId: "dataset", splitRole: "train"}], method: "full-finetune", commonParameters: {maxSteps: 1},
    output: {outputModelName: "Synthetic trained model", destination: {local: {enabled: true}}}};
  const revoke = async () => {const memberships = createStructuredOrganizationRepositories(platform).memberships;
    const membership = await memberships.readMembership(identity); assert.ok(membership);
    await memberships.saveMembership({...membership, status: "suspended"});};
  return {feature, state, request, workspaceId, root, runtime, options, workspaces, reconciler, revoke, input, output,
    admission, competingOwner, command: () => command!};
}

test("Optional normal Desktop admission returns queued ACK but holds capacity through native cleanup", async t => {
  const f = await fixture(t, {automation: true});
  const result = await f.feature.trainModelUseCase.execute(f.request);
  assert.deepEqual(Object.keys(result).sort(), ["runId", "status"]); assert.equal(result.status, "queued");
  assert.equal(f.state.starts, 1); assert.equal(f.state.generic, 0);
  assert.equal((await f.admission.acquire(f.competingOwner)).kind, "busy");
  await f.feature.trainModelUseCase.read(result.runId, f.workspaceId);
  await f.feature.trainModelUseCase.cancel(result.runId, f.workspaceId);
  assert.equal(await f.feature.observeOriginalOrdinaryTrainingSettlement(), false);
  assert.equal((await f.admission.acquire(f.competingOwner)).kind, "busy");
  f.state.native = true; await f.reconciler.reconcileNow();
  assert.equal(await exists(f.input()), false); assert.equal(await exists(f.output()), false);
  assert.equal(await f.feature.observeOriginalOrdinaryTrainingSettlement(), true);
  const next = await f.admission.acquire(f.competingOwner); assert.equal(next.kind, "admitted");
  if (next.kind === "admitted") assert.equal(await next.lease.retire(), "retired");
});

test("Optional normal Desktop owner survives role withdrawal without granting result or Save", async t => {
  const f = await fixture(t, {automation: true});
  const result = await f.feature.trainModelUseCase.execute(f.request); await f.revoke();
  await assert.rejects(f.feature.trainModelUseCase.read(result.runId, f.workspaceId));
  await assert.rejects(f.feature.trainModelUseCase.save(result.runId, f.workspaceId));
  assert.equal(await f.feature.observeOriginalOrdinaryTrainingSettlement(), false);
  f.state.native = true; await f.reconciler.reconcileNow();
  assert.equal(await f.feature.observeOriginalOrdinaryTrainingSettlement(), true);
  await assert.rejects(f.feature.trainModelUseCase.read(result.runId, f.workspaceId));
  assert.ok(await exists(f.output())); // Existing result retention policy survives.
  assert.equal(f.state.generic, 0);
});

test("Optional normal Desktop admission denies overlapping starts before another worker or staging", async t => {
  const f = await fixture(t, {automation: true}); let release!: () => void, entered!: () => void;
  const held = new Promise<void>(resolve => {release = resolve;});
  const started = new Promise<void>(resolve => {entered = resolve;});
  f.state.onStart = async () => {entered(); await held;};
  const first = f.feature.trainModelUseCase.execute(f.request); await started;
  await assert.rejects(f.feature.trainModelUseCase.execute(f.request));
  assert.equal(f.state.starts, 1); assert.equal(f.state.contentReads, 1);
  assert.equal(await f.feature.observeOriginalOrdinaryTrainingSettlement(), false);
  release(); await first;
  f.state.native = true; await f.reconciler.reconcileNow();
  assert.equal(await f.feature.observeOriginalOrdinaryTrainingSettlement(), true);
});

test("Optional shared normal admission never falls back to an unbound image or legacy worker", async t => {
  const f = await fixture(t, {automation: true});
  await assert.rejects(f.feature.trainModelUseCase.execute({...f.request, trainingTask: "image-classification"}));
  assert.equal(f.state.starts + f.state.generic + f.state.contentReads, 0);
  assert.equal(await f.feature.observeOriginalOrdinaryTrainingSettlement(), true);
});

test("Desktop composition stays lazy and normal training keeps its original job through terminal cleanup", async t => {
  const f = await fixture(t); assert.equal(f.state.resolutions, 0); assert.equal(f.state.artifacts, 0);
  const result = await f.feature.trainModelUseCase.execute(f.request);
  assert.equal(f.state.starts, 1); assert.equal(f.state.generic, 0);
  assert.equal((f.command().payload as any).workspaceId, undefined); assert.equal((f.command().payload as any).method, "full-finetune");
  assert.equal((await f.feature.trainModelUseCase.read(result.runId, f.workspaceId)).status, "failed");
  assert.ok(await exists(f.input())); assert.ok(await exists(f.output())); assert.equal(f.state.powers, 0);
  await f.reconciler.reconcileNow(); assert.equal(f.reconciler.status.pending, 1);
  f.state.native = true; await f.feature.trainModelUseCase.read(result.runId, f.workspaceId);
  assert.equal(await exists(f.input()), false); assert.equal(await exists(f.output()), false);
  await f.reconciler.reconcileNow(); assert.equal(f.reconciler.status.pending, 0);
});

test("Desktop membership and archived Workspace deny staging and native issue", async t => {
  for (const mode of ["membership", "archived"] as const) await t.test(mode, async t => {
    const f = await fixture(t);
    if (mode === "membership") await f.revoke();
    else {const workspace = (await f.workspaces.readWorkspace(f.workspaceId))!;
      await f.workspaces.saveWorkspace({...workspace, status: "archived"});}
    await assert.rejects(f.feature.trainModelUseCase.execute(f.request));
    assert.equal(f.state.resolutions, 0); assert.equal(f.state.contentReads, 0); assert.equal(f.state.starts + f.state.generic, 0);
    assert.equal(f.reconciler.status.pending, 0);
  });
});

test("Desktop permission withdrawal prevents result delivery and Save while original execution is observed", async t => {
  const f = await fixture(t); const result = await f.feature.trainModelUseCase.execute(f.request); await f.revoke();
  await assert.rejects(f.feature.trainModelUseCase.read(result.runId, f.workspaceId));
  await assert.rejects(f.feature.trainModelUseCase.save(result.runId, f.workspaceId));
  await assert.rejects(f.feature.trainModelUseCase.discard(result.runId, f.workspaceId));
  f.state.native = true; await f.reconciler.reconcileNow();
  assert.equal(f.reconciler.status.pending, 0); assert.equal(await exists(f.input()), false);
  assert.ok(await exists(f.output())); assert.equal(f.state.generic, 0);
});

test("Desktop cancellation acknowledgment cannot retire the model lease or owned files", async t => {
  const f = await fixture(t); f.state.status = "running"; const result = await f.feature.trainModelUseCase.execute(f.request);
  assert.equal((await f.feature.trainModelUseCase.cancel(result.runId, f.workspaceId)).status, "running");
  assert.equal(f.state.cancels, 1); assert.ok(await exists(f.input())); assert.ok(await exists(f.output()));
  await f.reconciler.reconcileNow(); assert.equal(f.reconciler.status.pending, 1); assert.equal(f.state.generic, 0);
});

test("Desktop missing or positively unsupported preparation refuses without a generic retry", async t => {
  for (const settings of [{missing: true}, {unsupported: true}]) await t.test(JSON.stringify(settings), async t => {
    const f = await fixture(t, settings); await assert.rejects(f.feature.trainModelUseCase.execute(f.request));
    assert.equal(f.state.starts + f.state.generic, 0); assert.equal(f.reconciler.status.pending, 0);
    assert.equal((await readdir(f.root)).some(name => name.startsWith("ai-system-builder-training-")), false);
  });
});

test("Desktop original preparation keeps a proof of nonissue after membership withdraws", async t => {
  const f = await fixture(t); f.state.onPrepare = f.revoke;
  await assert.rejects(f.feature.trainModelUseCase.execute(f.request));
  assert.equal(f.state.starts + f.state.generic, 0); assert.equal(f.reconciler.status.pending, 0);
  assert.equal((await readdir(f.root)).some(name => name.startsWith("ai-system-builder-training-")), false);
});

test("Desktop an uncertain original start retains its files without generic adoption", async t => {
  const f = await fixture(t); f.state.onStart = async () => {throw new Error("Synthetic lost reply.");};
  await assert.rejects(f.feature.trainModelUseCase.execute(f.request));
  assert.equal(f.state.starts, 1); assert.equal(f.state.generic, 0); assert.equal(f.reconciler.status.pending, 1);
  assert.ok(await exists(f.input())); assert.ok(await exists(f.output()));
});

test("unconfigured Desktop composition preserves the existing ordinary training path", async t => {
  const f = await fixture(t, {configured: false, missing: true});
  const result = await f.feature.trainModelUseCase.execute(f.request);
  assert.equal(result.runId, "legacy.training"); assert.equal(f.state.generic, 1); assert.equal(f.state.prepares, 0);
  await f.feature.trainModelUseCase.read(result.runId, f.workspaceId);
  assert.equal(await exists(f.input()), false); assert.equal(await exists(f.output()), false);
});

test("configured Desktop preserves multimodal results and binds qualified vision to its original job", async t => {
  for (const task of ["diffusion-lora", "vision-classification", "vision-detection", "vision-segmentation"])
    await t.test(task, async t => {
      const f = await fixture(t, {automation: task.startsWith("vision-")}); f.request.trainingTask = task; f.state.status = "succeeded";
      const result = await f.feature.trainModelUseCase.execute(f.request);
      const vision = task.startsWith("vision-");
      assert.equal(f.state.generic, vision ? 0 : 1); assert.equal(f.state.prepares, vision ? 1 : 0); assert.equal(f.state.starts, vision ? 1 : 0);
      assert.equal((f.command().payload as any).trainingTask, task);
      if (vision) {
        // A terminal worker result is not yet qualified native/input completion.
        assert.equal((await f.feature.trainModelUseCase.read(result.runId, f.workspaceId)).status, "running");
        assert.ok(await exists(f.input())); f.state.native = true;
      }
      const completed = await f.feature.trainModelUseCase.read(result.runId, f.workspaceId);
      assert.equal(completed.status, "succeeded"); assert.equal(await exists(f.input()), false);
      assert.ok(await exists(f.output())); // Existing separate result-review/Save, not native completion proof.
    });
});

test("Desktop recipe selection matches normalized direct/default/metadata worker semantics", async t => {
  const cases = [
    {direct: " VISION-CLASSIFICATION ", metadata: {}, original: true},
    {direct: undefined, metadata: {trainingTaskType: " VISION-DETECTION "}, original: true},
    {direct: " LLM-EXTRACTION ", metadata: {trainingTaskType: "vision-detection"}, original: true},
    {direct: undefined, metadata: {trainingTask: "vision-detection"}, original: true},
    {direct: undefined, metadata: {trainingTaskType: "   "}, original: true},
    {direct: "unknown-existing-diagnostic", metadata: {}, original: false},
  ];
  for (const [at, row] of cases.entries()) await t.test(String(at), async t => {
    const f = await fixture(t, {automation: row.direct === " VISION-CLASSIFICATION " || row.metadata.trainingTaskType === " VISION-DETECTION "});
    f.request.trainingTask = row.direct; f.request.runtimeMetadata = row.metadata;
    await f.feature.trainModelUseCase.execute(f.request);
    assert.equal(f.state.starts, row.original ? 1 : 0); assert.equal(f.state.generic, row.original ? 0 : 1);
  });
});

test("Desktop legacy recipe results keep their captured Workspace and current original permission", async t => {
  const f = await fixture(t); f.request.trainingTask = "diffusion-lora";
  const result = await f.feature.trainModelUseCase.execute(f.request); assert.equal(f.state.generic, 1);
  await assert.rejects(f.feature.trainModelUseCase.read(result.runId, "workspace.foreign")); assert.equal(f.state.generic, 1);
  await f.revoke();
  await assert.rejects(f.feature.trainModelUseCase.read(result.runId, f.workspaceId));
  await assert.rejects(f.feature.trainModelUseCase.cancel(result.runId, f.workspaceId));
  await assert.rejects(f.feature.trainModelUseCase.save(result.runId, f.workspaceId));
  await assert.rejects(f.feature.trainModelUseCase.discard(result.runId, f.workspaceId));
  assert.equal(f.state.generic, 1); assert.equal(f.state.starts, 0);
});

test("Desktop legacy native issue is denied if membership withdraws during input preparation", async t => {
  const f = await fixture(t); f.request.trainingTask = "diffusion-lora"; f.state.onContent = f.revoke;
  await assert.rejects(f.feature.trainModelUseCase.execute(f.request));
  assert.equal(f.state.contentReads, 1); assert.equal(f.state.starts + f.state.generic, 0); assert.equal(f.state.prepares, 0);
  // Generic refusal has no original pure nonissue handle. Keep its conservative
  // stage owner until the existing trusted host-stop continuation can run.
  assert.equal(f.reconciler.status.pending, 1);
  await f.reconciler.settleAfterRuntimeStop(["python"]);
  assert.equal(f.reconciler.status.pending, 0);
  assert.equal((await readdir(f.root)).some(name => name.startsWith("ai-system-builder-training-")), false);
});

test("Desktop does not adopt a task ID returned by different original and legacy producers", async t => {
  const f = await fixture(t);
  const result = await f.feature.trainModelUseCase.execute(f.request);
  f.state.legacyIdOverride = result.runId; f.request.trainingTask = "diffusion-lora";
  await assert.rejects(f.feature.trainModelUseCase.execute(f.request)); assert.equal(f.state.generic, 1);
  await assert.rejects(f.feature.trainModelUseCase.read(result.runId, f.workspaceId));
  await assert.rejects(f.feature.trainModelUseCase.cancel(result.runId, f.workspaceId));
  assert.equal(f.state.generic, 1); assert.equal(f.state.starts, 1);
});

test("Desktop retains the original normal job before native preparation and after revoke", async t => {
  const group = new OriginalModelSettlementGroupService(); let registrations = 0;
  const f = await fixture(t, {retainSettlement(witness): boolean {
    assert.equal(this, f.options.validation); registrations++;
    assert.equal(f.state.prepares + f.state.starts, 0); assert.equal(witness.isSettled(), false);
    const retained = group.registerOriginal(witness); group.seal(); return retained;
  }});
  const started = await f.feature.trainModelUseCase.execute(f.request);
  assert.equal(registrations, 1); assert.equal(group.isSettled(), false);
  await f.feature.trainModelUseCase.read(started.runId, f.workspaceId); assert.equal(group.isSettled(), false);
  await f.revoke(); assert.equal(group.isSettled(), false);
  f.state.native = true; await f.reconciler.reconcileNow(); assert.equal(group.isSettled(), true);
  await assert.rejects(f.feature.trainModelUseCase.save(started.runId, f.workspaceId));
  assert.equal(f.state.generic, 0);
});

test("Desktop retention denial prevents native issue without a legacy fallback", async t => {
  const f = await fixture(t, {retainSettlement: () => false});
  await assert.rejects(f.feature.trainModelUseCase.execute(f.request));
  assert.equal(f.state.prepares + f.state.starts + f.state.generic, 0);
  assert.deepEqual(await readdir(f.root), []);
});

test("Desktop cannot redirect a captured retention callback during input staging", async t => {
  let original = 0, replacement = 0;
  const f = await fixture(t, {retainSettlement: () => {original++; return true;}});
  f.state.onContent = async () => {Object.defineProperty(f.options.validation!, "retainOriginalTrainingSettlement", {
    value: () => {replacement++; return true;}});};
  await assert.rejects(f.feature.trainModelUseCase.execute(f.request));
  assert.equal(original + replacement, 0); assert.equal(f.state.prepares + f.state.starts + f.state.generic, 0);
  assert.deepEqual(await readdir(f.root), []);
});

test("Desktop legacy diffusion does not register original text or vision completion", async t => {
  const f = await fixture(t, {retainSettlement() {assert.fail("Text completion must not claim a legacy image job.");}});
  f.request.trainingTask = "diffusion-lora";
  await f.feature.trainModelUseCase.execute(f.request);
  assert.equal(f.state.generic, 1); assert.equal(f.state.starts, 0);
});

test("normal vision and diffusion recipes share original admission and retain capacity after Stop until cleanup", async t => {
  for (const trainingTask of ["vision-classification", "vision-detection", "vision-segmentation", "diffusion-lora"])
    await t.test(trainingTask, async t => {
      const f = await fixture(t, {automation: true}); f.request.trainingTask = trainingTask;
      const result = await f.feature.trainModelUseCase.execute(f.request);
      assert.equal(result.status, "queued"); assert.equal(f.state.starts, 1); assert.equal(f.state.generic, 0);
      await assert.rejects(f.feature.trainModelUseCase.execute(f.request)); assert.equal(f.state.contentReads, 1);
      await f.feature.trainModelUseCase.cancel(result.runId, f.workspaceId);
      assert.equal(await f.feature.observeOriginalOrdinaryTrainingSettlement(), false);
      assert.equal((await f.admission.acquire(f.competingOwner)).kind, "busy");
      await f.feature.trainModelUseCase.read(result.runId, f.workspaceId);
      assert.equal(await f.feature.observeOriginalOrdinaryTrainingSettlement(), false);
      f.state.native = true; await f.reconciler.reconcileNow();
      assert.equal(await f.feature.observeOriginalOrdinaryTrainingSettlement(), true);
      assert.equal(await exists(f.input()), false); assert.equal(await exists(f.output()), false);
      const next = await f.admission.acquire(f.competingOwner); assert.equal(next.kind, "admitted");
      if (next.kind === "admitted") assert.equal(await next.lease.retire(), "retired");
    });
});

test("normal vision keeps current permission and native proof separate after role withdrawal", async t => {
  const f = await fixture(t, {automation: true}); f.request.trainingTask = "vision-classification";
  const result = await f.feature.trainModelUseCase.execute(f.request); await f.revoke();
  for (const action of ["read", "cancel", "save", "discard"] as const)
    await assert.rejects(f.feature.trainModelUseCase[action](result.runId, f.workspaceId));
  assert.equal(await f.feature.observeOriginalOrdinaryTrainingSettlement(), false);
  f.state.native = true; await f.reconciler.reconcileNow();
  assert.equal(await f.feature.observeOriginalOrdinaryTrainingSettlement(), true);
  await assert.rejects(f.feature.trainModelUseCase.save(result.runId, f.workspaceId));
  assert.equal(f.state.generic, 0); assert.ok(await exists(f.output()));
});

test("normal diffusion keeps revoked business access separate from physical settlement", async t => {
  const f = await fixture(t, {automation: true}); f.request.trainingTask = "diffusion-lora";
  const result = await f.feature.trainModelUseCase.execute(f.request); await f.revoke();
  for (const action of ["read", "cancel", "save", "discard"] as const)
    await assert.rejects(f.feature.trainModelUseCase[action](result.runId, f.workspaceId));
  assert.equal(await f.feature.observeOriginalOrdinaryTrainingSettlement(), false);
  f.state.native = true; await f.reconciler.reconcileNow();
  assert.equal(await f.feature.observeOriginalOrdinaryTrainingSettlement(), true);
  await assert.rejects(f.feature.trainModelUseCase.save(result.runId, f.workspaceId));
  assert.equal(f.state.generic, 0); assert.ok(await exists(f.output()));
});

test("normal image recipes refuse missing original preparation and unknown tasks remain unbound", async t => {
  for (const trainingTask of ["vision-detection", "diffusion-lora"])
  for (const settings of [{missing: true}, {unsupported: true}]) await t.test(trainingTask + JSON.stringify(settings), async t => {
    const f = await fixture(t, {...settings, automation: true}); f.request.trainingTask = trainingTask;
    await assert.rejects(f.feature.trainModelUseCase.execute(f.request));
    assert.equal(f.state.starts + f.state.generic, 0);
    assert.equal(await f.feature.observeOriginalOrdinaryTrainingSettlement(), true);
  });
  const f = await fixture(t, {automation: true}); f.request.trainingTask = undefined;
  f.request.runtimeMetadata = {trainingTaskType: "unqualified-image"};
  await assert.rejects(f.feature.trainModelUseCase.execute(f.request));
  assert.equal(f.state.starts + f.state.generic + f.state.contentReads, 0);
});

test("without optional shared admission normal vision preserves legacy loading and successful result access", async t => {
  for (const trainingTask of ["vision-classification", "vision-detection", "vision-segmentation"])
    await t.test(trainingTask, async t => {
      const f = await fixture(t, {missing: true}); f.request.trainingTask = trainingTask; f.state.status = "succeeded";
      const result = await f.feature.trainModelUseCase.execute(f.request);
      assert.equal(f.state.generic, 1); assert.equal(f.state.prepares + f.state.starts, 0);
      assert.equal((await f.feature.trainModelUseCase.read(result.runId, f.workspaceId)).status, "succeeded");
      assert.equal(await exists(f.input()), false); assert.ok(await exists(f.output()));
    });
});

test("Desktop does not return private retention callback errors", async t => {
  const privateError = new Error("SYNTHETIC_PRIVATE_DESKTOP_RETENTION_DETAIL");
  const f = await fixture(t, {retainSettlement() {throw privateError;}});
  await assert.rejects(f.feature.trainModelUseCase.execute(f.request), (error: unknown) => {
    assert.ok(error instanceof Error); assert.notEqual(error, privateError);
    assert.equal(error.message, "The original training operation could not be confirmed.");
    assert.equal(Object.hasOwn(error, "cause"), false); return true;
  });
  assert.equal(f.state.prepares + f.state.starts + f.state.generic, 0);
  assert.deepEqual(await readdir(f.root), []);
});
