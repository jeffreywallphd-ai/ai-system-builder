import type {ModelRegistryPort} from "../../../ports/model";
import {DownloadModelUseCase} from "../download-model.use-case";
import {OriginalModelDownloadWait} from "../original-model-download-wait";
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
function legacy(f: Awaited<ReturnType<typeof fixture>>, id = "legacy.download") {
  let starts = 0, reads = 0, completions = 0, cancels = 0;
  f.mode("legacy");
  f.runtime.startTask = async () => {starts++; return {requestId: id, status: "running"};};
  f.runtime.getTaskStatus = async requestId => {reads++; return {requestId, workspaceId, taskType: TaskType.MODEL_DOWNLOAD, status: "succeeded", concurrencyClass: "io"};};
  f.runtime.cancelTask = async requestId => {cancels++; return {requestId, status: "succeeded", cancelled: false};};
  f.runtime.listTasks = async () => ({tasks: [{requestId: id, workspaceId, taskType: TaskType.MODEL_DOWNLOAD, status: "succeeded", concurrencyClass: "io"}]});
  f.completion.readCompletedModelDownload = async () => {completions++; return {provider: "transformers", modelId: "synthetic/model", revision: "a".repeat(40),
    downloaded: true, fromCache: false, localPath: "/synthetic/cache/model"};};
  return () => ({starts, reads, completions, cancels});
}

const waitPolicy = () => ({timeoutMs: 2000, pollIntervalMs: 10});
const direct = (f: Awaited<ReturnType<typeof fixture>>, request = command()) => f.owner.downloadDirect(request, actor(), waitPolicy());


function selectedOwner(f: Awaited<ReturnType<typeof fixture>>, select: NonNullable<OriginalModelDownloadOptions["modelRegistryForOwner"]>) {
  let ambient = 0;
  const deny = async (): Promise<never> => {ambient++; throw new Error("Ambient registry must not run.");};
  const models = {...f.models, readModelDownloadRegistrationSelection: deny, registerDownloadedModelIfCurrent: deny};
  const options: OriginalModelDownloadOptions = {...f.options, modelRegistryForOwner: select};
  const owner = new ModelDownloadTasksUseCase({runtimeTaskRegistry: f.runtime, modelDownloadCompletion: f.completion,
    modelRegistry: models, taskReconciler: f.tasks, originalDownload: options});
  return {owner, options, ambient: () => ambient};
}

test("the original owner captures its selected registry and receiver instead of ambient metadata services", async t => {
  const f = await fixture(t); let selections = 0;
  const selected = selectedOwner(f, function (this: OriginalModelDownloadOptions, identity) {
    assert.equal(this, selected.options); assert.ok(Object.isFrozen(identity)); assert.deepEqual(identity, actor());
    selections++; return f.models;
  });
  const value = await selected.owner.downloadDirect(command(), actor(), waitPolicy());
  assert.equal(value.model.modelRecordId, "model.1"); assert.equal(value.model.localPath, "/synthetic/cache/model");
  assert.equal(selected.ambient(), 0); assert.equal(selections, 1); assert.equal(f.facts().writes, 1);
  const id = "original.download.1";
  await selected.owner.read({workspaceId, requestId: id}, actor());
  await selected.owner.complete({workspaceId, requestId: id}, actor());
  await selected.owner.list({workspaceId, includeCompleted: true}, actor());
  assert.equal(selections, 1); assert.equal(f.facts().writes, 1);
});

test("healthy legacy fallback retains the same selected registry after its unused preparation owner is removed", async t => {
  const f = await fixture(t), counts = legacy(f); let selections = 0;
  const selected = selectedOwner(f, () => {selections++; return f.models;});
  const value = await selected.owner.downloadDirect(command(), actor(), waitPolicy());
  assert.equal(value.model.localPath, "/synthetic/cache/model"); assert.equal(selected.ambient(), 0);
  assert.equal(selections, 1); assert.equal(f.facts().writes, 1); assert.equal(counts().starts, 1);
});

test("factory mutation while original admission is awaited denies issue without selecting replacement services", async t => {
  const f = await fixture(t); let selections = 0, replacements = 0;
  const selected = selectedOwner(f, () => {selections++; return f.models;});
  f.hook(kind => {if (kind === "admission") selected.options.modelRegistryForOwner = () => {replacements++; return f.models;};});
  await assert.rejects(selected.owner.start(command(), actor()));
  assert.equal(selections, 1); assert.equal(replacements, 0); assert.equal(f.facts().starts, 0); assert.equal(f.tasks.status.pending, 0);
});

test("selected registry method mutation denies saving and cannot block original physical observation", async t => {
  const f = await fixture(t), selected = selectedOwner(f, () => f.models);
  const id = (await selected.owner.start(command(), actor())).activity.requestId;
  f.models.registerDownloadedModelIfCurrent = async () => {throw new Error("Replacement must not run.");};
  await assert.rejects(selected.owner.complete({workspaceId, requestId: id}, actor()));
  assert.equal(f.facts().writes, 0); assert.equal(f.tasks.status.pending, 1);
  f.finish(); await f.tasks.reconcileNow(); assert.equal(f.tasks.status.pending, 0);
});

test("legacy closure also fences the selected factory and read-selection binding without re-selection", async t => {
  for (const changed of ["factory", "selection"] as const) {
    const f = await fixture(t); legacy(f); let selections = 0;
    const selected = selectedOwner(f, () => {selections++; return f.models;});
    const id = (await selected.owner.start(command(), actor())).activity.requestId;
    if (changed === "factory") selected.options.modelRegistryForOwner = () => {throw new Error("Replacement");};
    else f.models.readModelDownloadRegistrationSelection = async () => {throw new Error("Replacement");};
    await assert.rejects(selected.owner.complete({workspaceId, requestId: id}, actor()));
    assert.equal(selections, 1); assert.equal(f.facts().writes, 0);
  }
});

test("asynchronous, missing and active factory results fail before native effects without legacy downgrade", async t => {
  let getters = 0;
  const invalid = [undefined, null, {}, new Proxy({}, {}),
    {get readModelDownloadRegistrationSelection() {getters++; throw new Error("Active");}},
    Promise.resolve({}), Promise.reject(new Error("Synthetic rejected factory"))];
  // Observe this synthetic rejection until each result reaches the implementation.
  for (const value of invalid) if (value instanceof Promise) void value.catch(() => undefined);
  for (const value of invalid) {
    const f = await fixture(t), selected = selectedOwner(f, () => value as ModelRegistryPort);
    await assert.rejects(selected.owner.start(command(), actor()));
    assert.equal(f.facts().prepared + f.facts().starts + f.facts().generic + f.facts().writes, 0);
    assert.equal(f.tasks.status.pending, 0);
  }
  assert.equal(getters, 0);
});

test("the reserved original owner counts toward capacity before synchronous factory reentry", async t => {
  const f = await fixture(t), nested: Promise<unknown>[] = []; let selections = 0;
  const selected = selectedOwner(f, () => {
    selections++;
    if (selections <= 100) nested.push(selected.owner.start(command(), actor()).catch(() => undefined));
    return f.models;
  });
  await selected.owner.start(command(), actor()); await Promise.all(nested);
  assert.equal(selections, 100); assert.equal(f.facts().starts, 100); assert.equal(f.tasks.status.pending, 100);
  await assert.rejects(selected.owner.start(command(), actor())); assert.equal(selections, 100);
});

test("a selected registry unknown write remains sticky on completion retry and never calls the factory again", async t => {
  const f = await fixture(t); let selections = 0;
  const selected = selectedOwner(f, () => {selections++; return f.models;});
  const id = (await selected.owner.start(command(), actor())).activity.requestId;
  f.hook(kind => {if (kind === "after-write") throw new Error("Lost acknowledged reply");});
  await assert.rejects(selected.owner.complete({workspaceId, requestId: id}, actor())); f.hook(undefined);
  await assert.rejects(selected.owner.complete({workspaceId, requestId: id}, actor()));
  assert.equal(selections, 1); assert.equal(f.facts().writes, 1); assert.equal(selected.ambient(), 0);
});
