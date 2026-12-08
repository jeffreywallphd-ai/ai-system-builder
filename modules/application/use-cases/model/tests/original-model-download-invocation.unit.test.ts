import assert from "node:assert/strict";
import test, {type TestContext} from "node:test";
import {OriginalModelDownloadTasks, type OriginalModelDownloadOptions} from "../original-model-download";
import {OwnedTaskReconcilerService} from "../../../services/runtime/owned-task-reconciler.service";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {createOrganizationId} from "../../../../contracts/organization";
import {TaskType} from "../../../../contracts/runtime";
import type {PreparedRuntimeModelDownloadTask, RuntimeTaskRegistryPort, PythonRuntimePort, PreparedPythonModelDownloadTask} from "../../../ports/runtime";
import {createPythonRuntimeTaskRegistryAdapter} from "../../../../adapters/runtime/python/createPythonRuntimeTaskRegistryAdapter";
import {createRuntimeTaskRegistryRouter} from "../../../../adapters/runtime/createRuntimeTaskRegistryRouter";
import {createLocalModelRegistryAdapter} from "../../../../adapters/persistence/model/createLocalModelRegistryAdapter";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";

import {captureModelDownloadWaitPolicy} from "../original-model-download-wait";
import {ModelDownloadTasksUseCase} from "../model-download-tasks.use-case";
import type {ModelDownloadCompletionPort, ApprovedModelSourceDownloadPort} from "../../../ports/model";
import {readModelDownloadSource} from "../../../../contracts/model";
import {createHash} from "node:crypto";

const workspaceId = createWorkspaceId("workspace.original-download"), organizationId = createOrganizationId("org.original-download");
const actor = () => ({organizationId, principalId: "principal.synthetic", modelWriteAuthorized: true});
const command = () => ({workspaceId, modelRecordId: "model.1", modelId: "synthetic/model", provider: "huggingface" as const,
  revision: "a".repeat(40), displayName: "Synthetic", metadata: {note: "Original"}});
const deferred = () => {let release!: () => void; const promise = new Promise<void>(r => {release = r;}); return {promise, release};};
async function fixture(t: TestContext) {
  const root = createInMemoryStructuredDocumentStore(), documents = root.forOrganization(organizationId);
  await root.writeDocument("download-policy", "allowed", {allowed: true});
  let allowed = true, physical = false, starts = 0, reads = 0, completions = 0, writes = 0, prepared = 0, generic = 0, serial = 0;
  let mode: "normal" | "legacy" | "malformed" | "unknown" | "wrong-ack" = "normal";
  let status: "running" | "succeeded" | "failed" | "cancelled" = "succeeded", cancels = 0;
  let hook: ((kind: string) => void | Promise<void>) | undefined, captured: any;
  let progress: any, selectedRuntime: RuntimeTaskRegistryPort | undefined;
  const models = createLocalModelRegistryAdapter({filePath: "/synthetic/never-used/models.json", documents, discovery: {enabled: false},
    now: () => "2026-12-07T00:00:00.000Z", validationPlatform: {documents: root, organizationId},
    validationPolicyContext(reader) {return {workspaces: {async readWorkspace() {return undefined;}},
      authorization: {async authorizeWorkspaceOperation() {
        if (!(await reader.readDocument<{allowed: boolean}>("download-policy", "allowed"))?.value.allowed) throw new Error("Synthetic stored policy denied.");
      }}};}});
  const write = models.registerDownloadedModelIfCurrent!;
  models.registerDownloadedModelIfCurrent = async function (input) {
    assert.equal(this, models); writes++; await hook?.("before-write");
    const result = await write.call(models, input); await hook?.("after-write"); return result;
  };
  const tasks = new OwnedTaskReconcilerService({setTimeout: (() => ({unref() {}})) as any, clearTimeout: (() => {}) as any});
  t.after(() => tasks.stopObservation());
  const denied = async (): Promise<never> => {generic++; throw new Error("No generic task adoption.");};
  const runtime: RuntimeTaskRegistryPort = {startTask: denied, getTaskStatus: denied, cancelTask: denied, listTasks: denied,
    async prepareModelDownloadTask(request) {
      assert.equal(this, runtime); prepared++; captured = structuredClone(request); await hook?.("prepare");
      if (mode === "legacy") return undefined;
      if (mode === "malformed") return null as never;
      if (mode === "unknown") throw new Error("Synthetic lost preparation reply.");
      let issued = false;
      const cap: PreparedRuntimeModelDownloadTask = {
        async start() {assert.equal(this, cap); issued = true; starts++; await hook?.("start");
          return {requestId: mode === "wrong-ack" ? "foreign" : request.requestId!, status: "running", metadata: {workspaceId}};},
        async read() {assert.equal(this, cap); reads++; await hook?.("read"); return {requestId: request.requestId!, workspaceId,
          taskType: TaskType.MODEL_DOWNLOAD, status, concurrencyClass: "io", progress};},
        async readCompleted() {assert.equal(this, cap); completions++; await hook?.("completed");
          return {provider: "transformers", modelId: "synthetic/model", revision: "a".repeat(40), downloaded: true,
            fromCache: false, localPath: "/synthetic/cache/model"};},
        async cancel() {assert.equal(this, cap); cancels++; await hook?.("cancel"); return {requestId: request.requestId!, status: "running", cancelled: false};},
        isSettled() {assert.equal(this, cap); return physical;}, async refreshSettlement() {assert.equal(this, cap); await hook?.("refresh"); return physical;},
        releaseUnused() {assert.equal(this, cap); return !issued;},
      }; return cap;
    }};
  const options: OriginalModelDownloadOptions = {taskReconciler: tasks, createId: () => "original.download." + (++serial),
    now: () => "2026-12-07T00:00:00.000Z", async resolveTasks() {await hook?.("resolve"); return selectedRuntime ?? runtime;},
    async prepareAdmission(_request, identity) {
      assert.equal(identity.organizationId, organizationId); assert.equal(identity.principalId, actor().principalId); await hook?.("admission");
      return {assertCurrent() {if (!allowed) throw new Error("Synthetic actor retired.");}, async assertAllowed(context) {
        await hook?.("allowed"); if (!allowed) throw new Error("Synthetic actor denied.");
        if (context) await context.authorization.authorizeWorkspaceOperation({workspace: {} as never, operation: "model.download", requiredScopes: ["model:write"]});
        else if (!(await root.readDocument<{allowed: boolean}>("download-policy", "allowed"))?.value.allowed) throw new Error("Synthetic policy denied.");
      }};
    }};
  const completion: ModelDownloadCompletionPort = {readCompletedModelDownload: denied};
  const makeUseCase = (overrides: Partial<OriginalModelDownloadOptions> = {}, source?: ApprovedModelSourceDownloadPort) => new ModelDownloadTasksUseCase({
    taskReconciler: tasks, runtimeTaskRegistry: runtime, modelRegistry: models, modelDownloadCompletion: completion,
    originalDownload: {...options, ...overrides}, approvedModelSourceDownload: source});
  const owner = makeUseCase();
  const start = () => owner.start(command(), actor());
  const read = (id: string) => owner.read({workspaceId, requestId: id}, actor());
  return {root, documents, models, tasks, runtime, options, completion, makeUseCase, owner, start, read, captured: () => captured,
    hook(value: typeof hook) {hook = value;}, mode(value: typeof mode) {mode = value;}, status(value: typeof status) {status = value;},
    useRuntime(value: RuntimeTaskRegistryPort) {selectedRuntime = value;},
    progress(value: any) {progress = value;}, deny() {allowed = false;}, allow() {allowed = true;}, finish() {physical = true;},
    facts: () => ({starts, reads, completions, writes, prepared, generic, cancels})};
}
async function until(predicate: () => boolean) {for(let i=0;i<80&&!predicate();i++) await new Promise<void>(done=>setImmediate(done)); assert.equal(predicate(),true);}
function queued(f: Awaited<ReturnType<typeof fixture>>) {const value=f.owner.prepareOriginalStartInvocation(command(),actor()); assert.ok(value); return value;}
function direct(f: Awaited<ReturnType<typeof fixture>>, policy={timeoutMs:1000,pollIntervalMs:10}) {const value=f.owner.prepareOriginalDirectInvocation(command(),actor(),policy); assert.ok(value); return value;}

test("queued preparation is inert, detached from caller data/authority and one-use", async t => {
  const f = await fixture(t), request = command(), authority = actor(), before = f.facts();
  const invocation = f.owner.prepareOriginalStartInvocation(request, authority); assert.ok(invocation); assert.equal(Object.isFrozen(invocation), true);
  assert.deepEqual(f.facts(), before); assert.equal(f.tasks.status.pending, 0); assert.equal(await invocation.isSettled(), false);
  request.modelId = "changed/model"; request.metadata.note = "Changed"; authority.principalId = "changed"; authority.modelWriteAuthorized = false;
  const start = await invocation.invoke(); assert.equal(start.activity.modelId, "synthetic/model"); assert.equal(f.facts().starts, 1);
  assert.equal(await invocation.isSettled(), false); await assert.rejects(invocation.invoke());
  f.finish(); await f.tasks.reconcileNow(); assert.equal(await invocation.isSettled(), true); assert.equal(f.facts().generic, 0);
});

test("direct preparation snapshots wait policy without starting its timer or download", async t => {
  const f = await fixture(t), policy = {timeoutMs: 1000, pollIntervalMs: 10}, before = f.facts();
  const invocation = direct(f, policy); assert.deepEqual(f.facts(), before); assert.equal(f.tasks.status.pending, 0);
  policy.timeoutMs = 0; policy.pollIntervalMs = 0;
  const result = await invocation.invoke(); assert.equal(result.model.modelRecordId, "model.1"); assert.equal(f.facts().starts, 1);
  assert.equal(await invocation.isSettled(), false); f.finish(); await f.tasks.reconcileNow(); assert.equal(await invocation.isSettled(), true);
});

test("held original startup cannot confirm either queued or direct invocation", async t => {
  for (const mode of ["queued", "direct"] as const) {
    const f = await fixture(t), gate = deferred(), invocation = mode === "queued" ? queued(f) : direct(f);
    f.hook(kind => kind === "start" ? gate.promise : undefined);
    const pending = invocation.invoke(); await until(() => f.facts().starts === 1); f.finish();
    assert.equal(await invocation.isSettled(), false); gate.release(); await pending;
    await f.tasks.reconcileNow(); assert.equal(await invocation.isSettled(), true);
  }
});

test("direct original result handoff remains pinned through its held frame", async t => {
  const f = await fixture(t), gate = deferred(), invocation = direct(f);
  f.hook(kind => kind === "completed" ? gate.promise : undefined);
  const pending = invocation.invoke(); await until(() => f.facts().completions === 1); f.finish();
  const observing = f.tasks.reconcileNow(); assert.equal(await invocation.isSettled(), false);
  gate.release(); await pending; await observing; assert.equal(await invocation.isSettled(), true);
});

test("public terminal status and Stop never replace original native completion", async t => {
  const f = await fixture(t), invocation = queued(f), started = await invocation.invoke();
  await f.owner.complete({workspaceId, requestId: started.activity.requestId}, actor());
  assert.equal(await invocation.isSettled(), false); await f.tasks.settleAfterRuntimeStop(["python"]);
  assert.equal(await invocation.isSettled(), false); f.finish(); await f.tasks.reconcileNow(); assert.equal(await invocation.isSettled(), true);
});

test("private unsupported native paths refuse legacy work and close unused direct pins", async t => {
  for (const mode of ["queued", "direct"] as const) {
    const f = await fixture(t); f.mode("legacy"); const invocation = mode === "queued" ? queued(f) : direct(f);
    await assert.rejects(invocation.invoke()); assert.equal(f.facts().starts + f.facts().generic, 0);
    assert.equal(await invocation.isSettled(), true); assert.equal(f.tasks.status.pending, 0);
  }
});

test("lost and malformed preparation remain unknown after entered execution", async t => {
  for (const mode of ["malformed", "unknown"] as const) for (const kind of ["queued", "direct"] as const) {
    const f = await fixture(t); f.mode(mode); const invocation = kind === "queued" ? queued(f) : direct(f);
    await assert.rejects(invocation.invoke()); f.finish(); await f.tasks.reconcileNow();
    assert.equal(await invocation.isSettled(), false); assert.equal(f.facts().generic, 0);
  }
});

test("actual original pre-owner startup refusal supplies a safe nonissue fact", async t => {
  for (const kind of ["queued", "direct"] as const) {
    const f = await fixture(t), owner = f.makeUseCase({createId() {throw new Error("synthetic-private-startup-detail");}});
    const invocation = kind === "queued" ? owner.prepareOriginalStartInvocation(command(), actor())
      : owner.prepareOriginalDirectInvocation(command(), actor(), {timeoutMs:1000,pollIntervalMs:10});
    assert.ok(invocation); await assert.rejects(invocation.invoke(), error => error instanceof Error && !error.message.includes("synthetic-private-startup-detail"));
    assert.equal(await invocation.isSettled(), true); assert.equal(f.facts().prepared + f.facts().starts + f.facts().generic, 0);
  }
});

test("the original attempt attaches before startup metadata callbacks", async t => {
  const f = await fixture(t); let witness: import("../../../ports/headless-automation").OriginalModelSettlementWitness | undefined;
  const source = new OriginalModelDownloadTasks({...f.options, createId() {
    assert.ok(witness); assert.equal(witness.isSettled(), false); return "original.early-source";
  }}, f.models);
  await source.start(command(), actor(), value => {witness = value;});
  assert.ok(witness); assert.equal(witness.isSettled(), false); f.finish(); await f.tasks.reconcileNow(); assert.equal(witness.isSettled(), true);
});

test("uncertain retention cannot be converted to unused work by the attempt wrapper", async t => {
  const f = await fixture(t), owner = f.makeUseCase({retainSettlement: () => Promise.resolve(true) as never});
  const invocation = owner.prepareOriginalStartInvocation(command(), actor()); assert.ok(invocation);
  await assert.rejects(invocation.invoke()); assert.equal(await invocation.isSettled(), false); assert.equal(f.facts().prepared, 0);
});

test("binding drift before invocation is fenced locally without executing another downloader", async t => {
  const f = await fixture(t), invocation = queued(f);
  const dependencies = Object.getOwnPropertyDescriptor(f.owner, "dependencies")!.value;
  dependencies.originalDownload.resolveTasks = async () => f.runtime;
  await assert.rejects(invocation.invoke()); assert.equal(await invocation.isSettled(), true); assert.equal(f.facts().starts + f.facts().prepared, 0);
});

test("later business denial cannot erase original physical history or issue new IO", async t => {
  const f = await fixture(t), invocation = queued(f); await invocation.invoke(); f.deny();
  assert.equal(await invocation.isSettled(), false); f.finish(); await f.tasks.reconcileNow();
  assert.equal(await invocation.isSettled(), true); const before = f.facts();
  assert.equal(await invocation.isSettled(), true); assert.deepEqual(f.facts(), before);
});

test("denied direct handoff releases only its original pin and preserves native ownership", async t => {
  const f = await fixture(t), invocation = direct(f); f.hook(kind => {if (kind === "completed") f.deny();});
  await assert.rejects(invocation.invoke()); assert.equal(await invocation.isSettled(), false);
  assert.ok(f.models.readRecordedModel);
  assert.equal(await f.models.readRecordedModel(workspaceId, "model.1"), undefined);
  f.finish(); await f.tasks.reconcileNow(); assert.equal(await invocation.isSettled(), true); assert.equal(f.facts().starts, 1);
});

test("inert direct policy validation is shared, frozen and rejects active or invalid values", async t => {
  const f = await fixture(t); let hooks = 0;
  const snapshot = captureModelDownloadWaitPolicy({timeoutMs:1000,pollIntervalMs:10}); assert.equal(Object.isFrozen(snapshot), true);
  for (const policy of [{timeoutMs:0,pollIntervalMs:10}, {timeoutMs:1000,pollIntervalMs:0},
      {get timeoutMs() {hooks++; return 1000;}, pollIntervalMs:10}]) {
    assert.equal(f.owner.prepareOriginalDirectInvocation(command(), actor(), policy), undefined);
  }
  assert.equal(hooks, 0); assert.equal(f.facts().starts + f.facts().prepared, 0);
});

test("direct timeout preserves its original job until native completion without restarting it", async t => {
  const f = await fixture(t); f.status("running"); const invocation = direct(f);
  await assert.rejects(invocation.invoke(), /timed out/); assert.equal(await invocation.isSettled(), false);
  f.finish(); await f.tasks.reconcileNow(); assert.equal(await invocation.isSettled(), true); assert.equal(f.facts().starts, 1);
});
