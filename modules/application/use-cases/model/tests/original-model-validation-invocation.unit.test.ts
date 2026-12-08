import assert from "node:assert/strict";
import type {HeadlessAutomationInvocation} from "../../../ports/headless-automation";
import type {ValidateModelResult} from "../../../../contracts/model";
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

async function until(predicate: () => boolean) {for(let i=0;i<80&&!predicate();i++) await new Promise<void>(done=>setImmediate(done)); assert.equal(predicate(),true);}
function prepared(f: Awaited<ReturnType<typeof fixture>>) {const invocation=f.useCase.prepareOriginalValidationInvocation(command()); assert.ok(invocation); return invocation;}

test("private validation preparation is inert, detached and one-use", async () => {
  const f = await fixture(); const raw = command(); const before = f.facts();
  const invocation = f.useCase.prepareOriginalValidationInvocation(raw); assert.ok(invocation); assert.equal(Object.isFrozen(invocation), true);
  assert.deepEqual(f.facts(), before); assert.equal(f.tasks.status.pending, 0); assert.equal(await invocation.isSettled(), false);
  raw.modelRecordId = "changed.model"; const result = await invocation.invoke();
  assert.equal(result.modelRecordId, "model.1"); assert.equal(f.captured().payload.modelRecordId, "model.1");
  assert.equal(result.status, "unknown"); assert.equal(await invocation.isSettled(), false); await assert.rejects(invocation.invoke());
  assert.equal(f.facts().starts, 1); f.finish(); await f.tasks.reconcileNow(); assert.equal(await invocation.isSettled(), true);
});

test("held original startup cannot settle before the exact invocation frame closes", async () => {
  const f = await fixture(), gate = deferred(), invocation = prepared(f);
  f.hook(kind => kind === "start" ? gate.promise : undefined);
  const pending = invocation.invoke(); await until(() => f.facts().starts === 1); f.finish();
  await f.tasks.reconcileNow(); assert.equal(await invocation.isSettled(), false);
  gate.release(); await pending; assert.equal(await invocation.isSettled(), true);
});

test("terminal validation results and Stop do not replace native completion", async () => {
  const f = await fixture(), invocation = prepared(f), result = await invocation.invoke();
  assert.equal((await f.useCase.read(result.requestId!)).status, "valid"); assert.equal(await invocation.isSettled(), false);
  await f.tasks.cancelAndReconcile(); assert.equal(await invocation.isSettled(), false);
  await f.tasks.settleAfterRuntimeStop(["python"]); assert.equal(await invocation.isSettled(), false);
  f.finish(); await f.tasks.reconcileNow(); assert.equal(await invocation.isSettled(), true);
});

test("held original result read keeps its retained completion false", async () => {
  const f = await fixture(), invocation = prepared(f), result = await invocation.invoke(), gate = deferred();
  f.hook(kind => kind === "read" ? gate.promise : undefined);
  const reading = f.useCase.read(result.requestId!); await until(() => f.facts().reads === 1); f.finish();
  const observing = f.tasks.reconcileNow(); assert.equal(await invocation.isSettled(), false);
  gate.release(); await reading; await observing; assert.equal(await invocation.isSettled(), true);
});

test("held original cancel remains pending while another original refresh runs", async () => {
  const f = await fixture(), invocation = prepared(f); await invocation.invoke(); const gate = deferred();
  f.hook(kind => kind === "cancel" ? gate.promise : undefined);
  const cancellation = f.tasks.cancelAndReconcile(); await until(() => f.facts().cancels === 1); f.finish();
  await f.tasks.reconcileNow(); assert.equal(await invocation.isSettled(), false);
  gate.release(); await cancellation; assert.equal(await invocation.isSettled(), true);
});

test("later permission loss cannot erase physical history or perform another write", async () => {
  const f = await fixture(), invocation = prepared(f); await invocation.invoke(); f.deny();
  assert.equal(await invocation.isSettled(), false); f.finish(); await f.tasks.reconcileNow();
  assert.equal(await invocation.isSettled(), true); const before = f.facts();
  for (let i=0;i<4;i++) assert.equal(await invocation.isSettled(), true); assert.deepEqual(f.facts(), before);
});

test("private invocation refuses unsupported original preparation without generic fallback", async () => {
  for (const mode of ["legacy", "absent"] as const) {
    const f = await fixture(); if (mode === "legacy") f.mode("legacy"); else delete f.runtime.prepareValidationTask;
    const invocation = prepared(f); await assert.rejects(invocation.invoke());
    assert.equal(f.facts().generic, 0); assert.equal(await invocation.isSettled(), true);
  }
});

test("malformed or lost original preparation never supplies completion", async () => {
  for (const mode of ["malformed", "unknown"] as const) {
    const f = await fixture(); f.mode(mode); const invocation = prepared(f); await assert.rejects(invocation.invoke());
    f.finish(); await f.tasks.reconcileNow(); assert.equal(await invocation.isSettled(), false); assert.equal(f.facts().generic, 0);
  }
});

test("binding changes before entry prove only locally fenced nonentry", async () => {
  const f = await fixture(), invocation = prepared(f);
  f.options.prepareAdmission = async () => f.admission;
  await assert.rejects(invocation.invoke()); assert.equal(await invocation.isSettled(), true); assert.equal(f.facts().prepared, 0);
  const g = await fixture(), next = prepared(g);
  const dependencies = Object.getOwnPropertyDescriptor(g.useCase, "dependencies")!.value;
  dependencies.modelRegistry = {};
  await assert.rejects(next.invoke()); assert.equal(await next.isSettled(), true); assert.equal(g.tasks.status.pending, 0);
});

test("unsupported legacy preparation and active requests remain inert", async () => {
  const f = await fixture(); const legacy = new ValidateModelUseCase({runtimeTaskRegistry: f.runtime, modelRegistry: f.models});
  assert.equal(legacy.prepareOriginalValidationInvocation(command()), undefined);
  let hooks = 0;
  const active = {workspaceId, get modelRecordId() {hooks++; throw new Error("No getter.");}};
  assert.equal(f.useCase.prepareOriginalValidationInvocation(active as never), undefined);
  assert.equal(f.useCase.prepareOriginalValidationInvocation(new Proxy(command(), {get() {hooks++; throw new Error("No proxy.");}})), undefined);
  assert.equal(hooks, 0); assert.equal(f.facts().prepared, 0);
});

test("entered execution without an original owner cannot infer nonentry", async () => {
  const f = await fixture(); const original = Object.getOwnPropertyDescriptor(f.useCase, "original")!.value;
  original.start = async () => {throw new Error("No exact original owner.");};
  const invocation = prepared(f); await assert.rejects(invocation.invoke()); assert.equal(await invocation.isSettled(), false);
});

test("duplicate source and reentrant cached observation stay unknown", async () => {
  for (const mode of ["duplicate", "reentrant", "promise"] as const) {
    const f = await fixture(); const original = Object.getOwnPropertyDescriptor(f.useCase, "original")!.value;
    let invocation: HeadlessAutomationInvocation<ValidateModelResult>;
    original.start = async (_request: unknown, attach: (w: OriginalModelSettlementWitness) => void) => {
      attach(Object.freeze({isSettled() {
        if (mode === "reentrant") void invocation.isSettled();
        return mode === "promise" ? Promise.resolve(true) as never : true;
      }}));
      if (mode === "duplicate") attach(Object.freeze({isSettled: () => true}));
      return {kind: "original", value: {modelRecordId: "model.1", status: "unknown"}};
    };
    invocation = prepared(f);
    if (mode === "duplicate") await assert.rejects(invocation.invoke()); else await invocation.invoke();
    assert.equal(await invocation.isSettled(), false);
  }
});
