import assert from "node:assert/strict";
import test from "node:test";
import {resolve} from "node:path";
import {ValidateModelUseCase} from "../validate-model.use-case";
import {OwnedTaskReconcilerService} from "../../../services/runtime/owned-task-reconciler.service";
import {TaskType, createRuntimeCapabilityStatus} from "../../../../contracts/runtime";
import {createWorkspaceId, type WorkspaceRecord} from "../../../../contracts/workspace";
import type {RuntimeTaskRegistryPort, PreparedRuntimeValidationTask} from "../../../ports/runtime";
import type {OriginalModelValidationOptions} from "../original-model-validation";
import type {ModelValidationPolicyContext} from "../../../ports/model";
import {createLocalModelRegistryAdapter} from "../../../../adapters/persistence/model/createLocalModelRegistryAdapter";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {OriginalModelSettlementGroupService} from "../../../services/headless-automation/original-model-settlement-group.service";
import type {OriginalModelSettlementWitness} from "../../../ports/headless-automation";

const workspaceId = createWorkspaceId("workspace.validation");
const command = () => ({workspaceId, modelRecordId: "model.1", validationStrictness: "publish" as const});
const deferred = () => {let release!: () => void; const promise = new Promise<void>(r => {release = r;}); return {promise, release};};
async function fixture(policyReads = false, retainSettlement?: OriginalModelValidationOptions["retainSettlement"]) {
  let allowed = true, physical = false, starts = 0, reads = 0, cancels = 0, refreshes = 0, writes = 0, prepared = 0, generic = 0, serial = 0;
  let captured: any, hook: ((kind: string) => void | Promise<void>) | undefined;
  let currentHook: (() => void) | undefined;
  let selectionMode: "normal" | "legacy" | "malformed" | "unknown" = "normal";
  const documents = createInMemoryStructuredDocumentStore();
  const workspace: WorkspaceRecord = {workspaceId, displayName: "Synthetic workspace", status: "active",
    createdAt: "2026-12-07T00:00:00.000Z", updatedAt: "2026-12-07T00:00:00.000Z"};
  await documents.writeDocument("validation-policy", "workspace", workspace);
  await documents.writeDocument("validation-policy", "write", {allowed: true});
  let retainedContext: ModelValidationPolicyContext | undefined;
  const models = createLocalModelRegistryAdapter({filePath: resolve('.local-codex/t/synthetic-original-validation/models.json'),
    documents, discovery: {enabled: false}, now: () => "2026-12-07T00:00:00.000Z",
    ...(policyReads ? {validationPolicyContext(reader, target) {return {
      workspaces: {async readWorkspace(id) {assert.equal(id, target.workspaceId);
        return (await reader.readDocument<WorkspaceRecord>("validation-policy", "workspace"))?.value;}},
      authorization: {async authorizeWorkspaceOperation(request) {
        assert.equal(request.workspace.workspaceId, target.workspaceId); assert.deepEqual(request.requiredScopes, ["model:write"]);
        if (!(await reader.readDocument<{allowed: boolean}>("validation-policy", "write"))?.value.allowed) throw new Error("Original stored permission denied");
      }}
    };}} satisfies Partial<Parameters<typeof createLocalModelRegistryAdapter>[0]> : {})});
  await models.registerDownloadedModel({workspaceId, modelRecordId: "model.1", displayName: "Synthetic", source: "local",
    provider: "huggingface", artifactForm: "full-model", localPath: "/synthetic/registered-model"});
  const apply = models.applyValidationResultIfCurrent!;
  models.applyValidationResultIfCurrent = async request => {writes++; await hook?.("before-write");
    const result = await apply.call(models, request); await hook?.("after-write"); return result;};
  const tasks = new OwnedTaskReconcilerService({setTimeout: (() => ({unref() {}})) as any, clearTimeout: (() => {}) as any});
  const denied = async (): Promise<never> => {generic++; throw new Error("No generic task operation");};
  const runtime: RuntimeTaskRegistryPort = {startTask: denied, getTaskStatus: denied, cancelTask: denied, listTasks: denied,
    async prepareValidationTask(request) {
      assert.equal(this, runtime); prepared++; const original = structuredClone(request); captured = original; await hook?.("prepare");
      if (selectionMode === "legacy") return undefined;
      if (selectionMode === "malformed") return null as never;
      if (selectionMode === "unknown") throw new Error("Original lower preparation reply lost");
      const cap: PreparedRuntimeValidationTask = {
        async start() {assert.equal(this, cap); starts++; await hook?.("start"); return {requestId: original.requestId!, status: "running"};},
        async read() {assert.equal(this, cap); reads++; await hook?.("read"); return {requestId: original.requestId!, workspaceId,
          taskType: TaskType.MODEL_VALIDATION, concurrencyClass: "cpu-light", status: "succeeded",
          data: {modelRecordId: "model.1", status: "valid", validationReportPath: "validation-report:" + "a".repeat(64),
            serializationFormat: "safetensors", validationStrictness: "publish", tensorChecksCompleted: true}};},
        async cancel() {assert.equal(this, cap); cancels++; await hook?.("cancel"); return {requestId: original.requestId!, status: "running", cancelled: false};},
        isSettled() {assert.equal(this, cap); return physical;},
        async refreshSettlement() {assert.equal(this, cap); refreshes++; await hook?.("refresh"); return physical;},
        releaseUnused() {assert.equal(this, cap); return starts === 0;},
      }; return cap;
    }};
  const admission = {assertCurrent() {currentHook?.(); if (!allowed) throw new Error("Original actor denied");},
    async assertAllowed(context?: ModelValidationPolicyContext) {
      await hook?.("authority"); if (!allowed) throw new Error("Original business policy denied");
      if (policyReads) {
        if (context) {
          retainedContext = context; const selected = await context.workspaces.readWorkspace(workspaceId); assert.ok(selected);
          await context.authorization.authorizeWorkspaceOperation({workspace: selected, operation: "model.validation-write", requiredScopes: ["model:write"]});
        } else if (!(await documents.readDocument<{allowed: boolean}>("validation-policy", "write"))?.value.allowed) throw new Error("Original stored permission denied");
      }
    }};
  const options: OriginalModelValidationOptions = {taskReconciler: tasks,
    ...(retainSettlement ? {retainSettlement} : {}),
    async resolveTasks() {assert.equal(this, options); await hook?.("resolve"); return runtime;},
    async prepareAdmission() {assert.equal(this, options); return admission;}, createId() {return "validation." + ++serial;}};
  const useCase = new ValidateModelUseCase({runtimeTaskRegistry: runtime, modelRegistry: models, originalValidation: options,
    runtimeCapabilityGuard: {async requireCapabilityReady(capabilityId) {await hook?.("capability"); return createRuntimeCapabilityStatus({capabilityId, status: "ready"});}}});
  return {useCase, models, tasks, runtime, options, admission, documents, captured: () => captured,
    retainedContext: () => retainedContext,
    currentHook(value: typeof currentHook) {currentHook = value;},
    hook(value: typeof hook) {hook = value;}, mode(value: typeof selectionMode) {selectionMode = value;},
    deny() {allowed = false;}, allow() {allowed = true;}, finish() {physical = true;},
    facts: () => ({starts, reads, cancels, refreshes, writes, prepared, generic})};
}

test("validation registers its exact pure original cache before awaited preparation", async () => {
  const group = new OriginalModelSettlementGroupService(); let registrations = 0, witness!: OriginalModelSettlementWitness;
  const f = await fixture(false, original => {
    registrations++; witness = original; assert.equal(original.isSettled(), false);
    const retained = group.registerOriginal(original); group.seal(); return retained;
  });
  const entered = deferred(), held = deferred();
  f.hook(async kind => {if (kind === "resolve") {entered.release(); await held.promise;}});
  const starting = f.useCase.execute(command()); await entered.promise;
  try {assert.equal(registrations, 1); assert.equal(group.isSettled(), false); assert.equal(f.facts().prepared, 0);}
  finally {held.release(); await starting;}
  const before = f.facts(); assert.equal(witness.isSettled(), false); assert.equal(group.isSettled(), false);
  assert.deepEqual(f.facts(), before, "Cache observation cannot perform task, policy or report I/O");
  f.finish(); await f.tasks.reconcileNow(); assert.equal(group.isSettled(), true); assert.equal(f.facts().starts, 1);
});

test("validation terminal data and Stop ACK do not supply original physical completion", async () => {
  const group = new OriginalModelSettlementGroupService();
  const f = await fixture(false, witness => {const ok = group.registerOriginal(witness); group.seal(); return ok;});
  const started = await f.useCase.execute(command()); await f.useCase.read(started.requestId!);
  await f.tasks.cancelAndReconcile(); assert.equal(f.facts().cancels, 1); assert.equal(group.isSettled(), false);
  f.deny(); f.finish(); await f.tasks.reconcileNow();
  const before = f.facts(); assert.equal(group.isSettled(), true); assert.deepEqual(f.facts(), before);
  await assert.rejects(f.useCase.read(started.requestId!));
});

test("held original validation control cannot publish a first completion fact", async () => {
  const group = new OriginalModelSettlementGroupService();
  const f = await fixture(false, witness => {const ok = group.registerOriginal(witness); group.seal(); return ok;});
  await f.useCase.execute(command()); const entered = deferred(), held = deferred(); f.finish();
  f.hook(async kind => {if (kind === "read") {entered.release(); await held.promise;}});
  const observation = f.tasks.reconcileNow(); await entered.promise;
  try {assert.equal(group.isSettled(), false);}
  finally {held.release(); await observation;}
  assert.equal(group.isSettled(), true);
});

test("validation registration refusal and malformed returns prevent native preparation", async () => {
  for (const produce of [() => false, () => undefined, () => "true", () => Promise.resolve(true),
    () => Promise.reject(new Error("Synthetic invalid registration"))]) {
    let value: unknown;
    let original!: OriginalModelSettlementWitness;
    const f = await fixture(false, witness => {original = witness; value = produce(); return value as never;});
    await assert.rejects(f.useCase.execute(command()));
    assert.equal(f.facts().prepared + f.facts().starts + f.facts().generic, 0);
    assert.equal(original.isSettled(), value === false, "Only an explicit local refusal proves unused registration");
  }
});

test("throwing validation registration keeps its retained source uncertain without issuing work", async () => {
  const group = new OriginalModelSettlementGroupService();
  const f = await fixture(false, witness => {group.registerOriginal(witness); group.seal(); throw new Error("Synthetic lost registration reply");});
  await assert.rejects(f.useCase.execute(command())); assert.equal(group.isSettled(), false);
  assert.equal(f.facts().prepared + f.facts().starts + f.facts().generic, 0);
});

test("changed validation registration method is not invoked or adopted", async () => {
  let calls = 0; const f = await fixture(false, () => true);
  f.options.retainSettlement = () => {calls++; return true;};
  await assert.rejects(f.useCase.execute(command()));
  assert.equal(calls + f.facts().prepared + f.facts().starts + f.facts().generic, 0);
});

test("registered validation cannot fall back to an unbound generic task", async () => {
  for (const missing of [false, true]) {
    const group = new OriginalModelSettlementGroupService();
    const f = await fixture(false, witness => {const ok = group.registerOriginal(witness); group.seal(); return ok;});
    if (missing) f.runtime.prepareValidationTask = undefined; else f.mode("legacy");
    await assert.rejects(f.useCase.execute(command()));
    assert.equal(f.facts().starts + f.facts().generic, 0); assert.equal(group.isSettled(), true);
  }
});

test("original application validation finalizes in the background but terminal status cannot release its physical lease", async () => {
  const f = await fixture(), started = await f.useCase.execute(command());
  assert.equal(started.status, "unknown"); assert.equal(f.tasks.status.pending, 1);
  assert.equal(f.captured().payload.modelPath, "/synthetic/registered-model");
  await f.tasks.reconcileNow(); assert.equal(f.tasks.status.pending, 1);
  assert.equal((await f.models.readRecordedModel!(workspaceId, "model.1"))!.validationStatus, "valid");
  const result = await f.useCase.read(started.requestId!); assert.equal(result.status, "valid"); assert.ok(Object.isFrozen(result));
  f.finish(); await f.tasks.reconcileNow(); assert.equal(f.tasks.status.pending, 0);
  assert.equal(f.facts().starts, 1); assert.equal(f.facts().writes, 1); assert.equal(f.facts().generic, 0);
});

test("original application snapshots inputs before awaited admission and cannot adopt a substituted Model selection", async () => {
  const f = await fixture(), held = deferred(), entered = deferred(), raw: any = command();
  f.hook(async kind => {if (kind === "resolve") {entered.release(); await held.promise;}});
  const starting = f.useCase.execute(raw); await entered.promise; raw.workspaceId = "workspace.foreign"; raw.modelRecordId = "different";
  held.release(); const result = await starting;
  assert.equal(f.captured().workspaceId, workspaceId); assert.equal(f.captured().payload.modelRecordId, "model.1");
  assert.equal(result.modelRecordId, "model.1"); f.finish(); await f.tasks.reconcileNow();
  const g = await fixture();
  g.hook(async kind => {if (kind === "resolve") await g.models.updateModelRecord({workspaceId, modelRecordId: "model.1", patch: {displayName: "Changed selection"}});});
  await assert.rejects(g.useCase.execute(command())); assert.equal(g.facts().prepared + g.facts().starts, 0); assert.equal(g.tasks.status.pending, 0);
});

test("denied terminal publication retains original data after physical completion and needs no second model read", async () => {
  const f = await fixture(), started = await f.useCase.execute(command());
  f.hook(kind => {if (kind === "read") {if (f.facts().reads > 1) throw new Error("Original lower result retired"); f.deny();}});
  await assert.rejects(f.useCase.read(started.requestId!)); f.finish(); await f.tasks.reconcileNow(); assert.equal(f.tasks.status.pending, 0);
  f.allow(); const result = await f.useCase.read(started.requestId!); assert.equal(result.status, "valid");
  assert.equal(f.facts().reads, 1); assert.equal(f.facts().writes, 1); assert.equal(f.facts().starts, 1);
});

test("a completed result write survives denied publication and is not entered again after permission returns", async () => {
  const f = await fixture(), started = await f.useCase.execute(command());
  f.hook(kind => {if (kind === "after-write") f.deny();});
  await assert.rejects(f.useCase.read(started.requestId!)); assert.equal(f.facts().writes, 1);
  f.allow(); assert.equal((await f.useCase.read(started.requestId!)).status, "valid"); assert.equal(f.facts().writes, 1);
  f.finish(); await f.tasks.reconcileNow();
});

test("unknown result-write completion is retained without replay and changed Model records reject stale validation", async () => {
  const f = await fixture(), started = await f.useCase.execute(command());
  f.hook(kind => {if (kind === "after-write") throw new Error("Commit acknowledgement lost");});
  await assert.rejects(f.useCase.read(started.requestId!)); await assert.rejects(f.useCase.read(started.requestId!));
  assert.equal(f.facts().writes, 1); assert.equal((await f.models.readRecordedModel!(workspaceId, "model.1"))!.validationStatus, "valid");
  f.finish(); await f.tasks.reconcileNow(); assert.equal(f.tasks.status.pending, 0);
  const g = await fixture(), pending = await g.useCase.execute(command());
  await g.models.updateModelRecord({workspaceId, modelRecordId: "model.1", patch: {displayName: "Current edited record"}});
  await assert.rejects(g.useCase.read(pending.requestId!)); await assert.rejects(g.useCase.read(pending.requestId!));
  assert.equal(g.facts().writes, 1); const current = await g.models.readRecordedModel!(workspaceId, "model.1");
  assert.equal(current!.displayName, "Current edited record"); assert.equal(current!.validationStatus, undefined);
  g.finish(); await g.tasks.reconcileNow();
});

test("lost model ACK retains original observation and cancellation; host stop and denial cannot manufacture physical credit", async () => {
  const f = await fixture(); f.hook(kind => {if (kind === "start") throw new Error("Start acknowledgement lost");});
  await assert.rejects(f.useCase.execute(command())); assert.equal(f.tasks.status.pending, 1); f.deny();
  await f.tasks.cancelAndReconcile(); assert.equal(f.facts().cancels, 1); assert.equal(f.tasks.status.pending, 1);
  await f.tasks.settleAfterRuntimeStop(["python"]); assert.equal(f.tasks.status.pending, 1);
  f.finish(); await f.tasks.reconcileNow(); assert.equal(f.tasks.status.pending, 0); assert.equal(f.facts().generic, 0);
});

test("pending application read keeps its original lease until the continuation finishes", async () => {
  const f = await fixture(), started = await f.useCase.execute(command()), held = deferred(), entered = deferred();
  f.hook(async kind => {if (kind === "read") {entered.release(); await held.promise;}});
  const reading = f.useCase.read(started.requestId!); await entered.promise; f.finish();
  const reconciling = f.tasks.reconcileNow(); assert.equal(f.tasks.status.pending, 1);
  held.release(); await reading; await reconciling; assert.equal(f.tasks.status.pending, 0);
  assert.equal(f.facts().writes, 1); assert.equal(f.facts().reads, 1);
});

test("unknown or malformed entered preparation cannot downgrade to generic history or disappear on worker stop", async () => {
  for (const mode of ["unknown", "malformed"] as const) {
    const f = await fixture(); f.mode(mode); await assert.rejects(f.useCase.execute(command()));
    assert.equal(f.tasks.status.pending, 1); await assert.rejects(f.useCase.read("validation.1"));
    await f.tasks.settleAfterRuntimeStop(["python"]); assert.equal(f.tasks.status.pending, 1);
    assert.equal(f.facts().generic + f.facts().starts, 0); f.tasks.stopObservation();
  }
});

test("confirmed original absence preserves one legacy dispatch, while unknown IDs and changed admission refuse", async () => {
  const f = await fixture(); f.mode("legacy"); let starts = 0;
  f.runtime.startTask = async () => {starts++; return {requestId: "legacy.validation", status: "queued"};};
  assert.equal((await f.useCase.execute(command())).requestId, "legacy.validation"); assert.equal(starts, 1);
  assert.equal(f.tasks.status.pending, 0); assert.equal(f.facts().starts, 0);
  await assert.rejects(f.useCase.read("unowned.generic.id")); assert.equal(f.facts().generic, 0);
  const g = await fixture();
  g.hook(kind => {if (kind === "resolve") g.admission.assertAllowed = async () => {};});
  await assert.rejects(g.useCase.execute(command())); assert.equal(g.facts().prepared, 0); assert.equal(g.tasks.status.pending, 0);
});

test("synchronous admission and fixed model payload reject active or ungranted inputs before model entry", async () => {
  const f = await fixture(); f.admission.assertCurrent = (async () => {}) as any;
  await assert.rejects(f.useCase.execute(command())); assert.equal(f.facts().prepared, 0); assert.equal(f.tasks.status.pending, 0);
  const g = await fixture(); let getters = 0;
  const raw = {...command(), get expectedLoRA() {getters++; return true;}};
  await assert.rejects(g.useCase.execute(raw)); assert.equal(getters, 0);
  await assert.rejects(g.useCase.execute({...command(), modelPath: "/ungranted"}));
  assert.equal(g.facts().starts + g.facts().prepared, 0);
});

test("legacy fallback keeps the original business admission across its own Model read", async () => {
  const f = await fixture(); f.mode("legacy"); let starts = 0;
  const read = f.models.getModelRecord;
  f.models.getModelRecord = async (...args) => {const result = await read.apply(f.models, args); f.deny(); return result;};
  f.runtime.startTask = async () => {starts++; return {requestId: "legacy.denied", status: "queued"};};
  await assert.rejects(f.useCase.execute(command()));
  assert.equal(starts, 0); assert.equal(f.tasks.status.pending, 0);
});

test("shutdown during preparation closes only the unissued original Model lease and cannot start a model afterwards", async () => {
  const f = await fixture(), held = deferred(), entered = deferred();
  f.hook(async kind => {if (kind === "prepare") {entered.release(); await held.promise;}});
  const starting = f.useCase.execute(command()); await entered.promise;
  f.tasks.stopAccepting(); held.release(); await assert.rejects(starting);
  assert.equal(f.facts().starts, 0); assert.equal(f.tasks.status.pending, 0); assert.equal(f.facts().generic, 0);
});

test("queued original validation writes recheck authority before changing the actual Model row", async () => {
  const f = await fixture(), started = await f.useCase.execute(command());
  const held = deferred(), entered = deferred(), writing = deferred();
  const blocker = f.documents.runInTransaction(async () => {entered.release(); await held.promise;}); await entered.promise;
  f.hook(kind => {if (kind === "before-write") writing.release();});
  const reading = f.useCase.read(started.requestId!); await writing.promise;
  f.deny(); held.release(); await blocker; await assert.rejects(reading);
  assert.equal((await f.models.readRecordedModel!(workspaceId, "model.1"))!.validationStatus, undefined);
  f.finish(); await f.tasks.reconcileNow(); assert.equal(f.tasks.status.pending, 0);
});

test("legacy model dispatch has a synchronous fence in its own post-admission continuation", async () => {
  const f = await fixture(); f.mode("legacy"); let capabilities = 0, armed = false, seen = false, scheduled = false, starts = 0;
  f.hook(kind => {if (kind === "capability" && ++capabilities === 2) armed = true; if (kind === "authority" && armed) seen = true;});
  f.currentHook(() => {if (armed && seen && !scheduled) {scheduled = true; queueMicrotask(() => queueMicrotask(() => f.deny()));}});
  f.runtime.startTask = async () => {starts++; return {requestId: "legacy.late-withdrawal", status: "queued"};};
  await assert.rejects(f.useCase.execute(command())); assert.equal(starts, 0);
});

test("modern and configured-legacy result authorization use original typed policy readers inside the actual transaction", async () => {
  for (const legacy of [false, true]) {
    const f = await fixture(true);
    if (legacy) {
      f.mode("legacy"); f.runtime.startTask = async () => ({requestId: "legacy.policy", status: "queued"});
      f.runtime.getTaskStatus = async requestId => ({requestId, workspaceId, taskType: TaskType.MODEL_VALIDATION,
        concurrencyClass: "cpu-light", status: "succeeded", data: {modelRecordId: "model.1", status: "valid"}});
    }
    const started = await f.useCase.execute(command()); assert.equal((await f.useCase.read(started.requestId!)).status, "valid");
    assert.equal((await f.models.readRecordedModel!(workspaceId, "model.1"))!.validationStatus, "valid");
    const context = f.retainedContext(); assert.ok(context);
    assert.deepEqual(Object.keys(context).sort(), ["authorization", "workspaces"]);
    assert.deepEqual(Object.keys(context.workspaces), ["readWorkspace"]);
    await assert.rejects(async () => context.workspaces.readWorkspace(workspaceId));
    f.finish(); await f.tasks.reconcileNow();
  }
});

test("a stored policy change queued ahead of the original result write denies the actual Model mutation", async () => {
  const f = await fixture(true), started = await f.useCase.execute(command()), held = deferred(), entered = deferred();
  let blocker: Promise<void> | undefined;
  f.hook(async kind => {if (kind === "before-write") {
    blocker = f.documents.runInTransaction(async transaction => {
      entered.release(); await held.promise; await transaction.writeDocument("validation-policy", "write", {allowed: false});
    }); await entered.promise;
  }});
  const reading = f.useCase.read(started.requestId!); await entered.promise; held.release(); await blocker; await assert.rejects(reading);
  assert.equal((await f.models.readRecordedModel!(workspaceId, "model.1"))!.validationStatus, undefined);
  f.finish(); await f.tasks.reconcileNow(); assert.equal(f.tasks.status.pending, 0);
});
