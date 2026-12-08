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
test("ordinary application controls keep original download/result custody and one guarded registration", async t => {
  const f = await fixture(t), id = (await f.start()).activity.requestId;
  assert.equal(f.tasks.status.pending, 1);
  const value = await f.read(id);
  assert.equal(value.activity.model, undefined); assert.equal(f.facts().writes, 0);
  assert.equal((await f.owner.complete({workspaceId, requestId: id}, actor())).activity.model?.modelRecordId, "model.1");
  assert.equal((await f.owner.list({workspaceId, includeCompleted: true}, actor())).activities[0].requestId, id);
  assert.equal((await f.owner.cancel({workspaceId, requestId: id}, actor())).cancelled, false);
  assert.equal(f.facts().generic, 0); assert.equal(f.facts().starts, 1); assert.equal(f.facts().writes, 1);
  assert.equal("localPath" in (await f.read(id)).activity.model!, false);
  await f.tasks.settleAfterRuntimeStop(["python"]); assert.equal(f.tasks.status.pending, 1);
  f.finish(); await f.tasks.reconcileNow(); assert.equal(f.tasks.status.pending, 0);
});

test("normal completion preserves the write requirement and cannot report a running download as completed", async t => {
  const f = await fixture(t); f.status("running"); const id = (await f.start()).activity.requestId;
  await assert.rejects(f.owner.complete({workspaceId, requestId: id}, {...actor(), modelWriteAuthorized: false}));
  await assert.rejects(f.owner.complete({workspaceId, requestId: id}, actor()));
  assert.equal(f.facts().writes, 0); assert.equal(f.facts().generic, 0);
});

test("polling and lifecycle observation do not fetch or save results, even after original native completion", async t => {
  const f = await fixture(t), id = (await f.start()).activity.requestId;
  await f.read(id); await f.owner.list({workspaceId, includeCompleted: true}, actor()); await f.tasks.reconcileNow();
  assert.equal(f.facts().completions, 0); assert.equal(f.facts().writes, 0);
  f.finish(); await f.tasks.reconcileNow(); assert.equal(f.tasks.status.pending, 0);
  assert.equal((await f.owner.complete({workspaceId, requestId: id}, actor())).activity.model?.modelId, "synthetic/model");
  assert.equal(f.facts().writes, 1); assert.equal(f.facts().completions, 1);
});

test("an explicit completion waits for an in-flight status read and saves the original result once", async t => {
  const f = await fixture(t), id = (await f.start()).activity.requestId, held = deferred(), entered = deferred();
  f.hook(async kind => {if (kind === "read") {entered.release(); await held.promise;}});
  const reading = f.read(id); await entered.promise;
  const completing = f.owner.complete({workspaceId, requestId: id}, actor());
  assert.equal(f.facts().writes, 0); held.release();
  await reading; assert.equal((await completing).activity.model?.modelRecordId, "model.1");
  assert.equal(f.facts().reads, 1); assert.equal(f.facts().completions, 1); assert.equal(f.facts().writes, 1);
});

test("ordinary lists combine original and legacy owners without generic lookup of original tasks", async t => {
  const f = await fixture(t), originalId = (await f.start()).activity.requestId, counts = legacy(f);
  const legacyId = (await f.start()).activity.requestId;
  const result = await f.owner.list({workspaceId, includeCompleted: true, limit: 2}, actor());
  assert.deepEqual(result.activities.map(a => a.requestId), [originalId, legacyId]);
  assert.equal(f.facts().writes, 0); assert.equal(f.facts().completions, 0); assert.equal(counts().reads, 0);
});

test("changed authority denies ordinary controls without generic discovery or repeated registration", async t => {
  const f = await fixture(t), id = (await f.start()).activity.requestId;
  await f.owner.complete({workspaceId, requestId: id}, actor()); f.deny();
  await assert.rejects(f.read(id)); await assert.rejects(f.owner.list({workspaceId}, actor()));
  await assert.rejects(f.owner.complete({workspaceId, requestId: id}, actor()));
  await assert.rejects(f.owner.cancel({workspaceId, requestId: id}, actor()));
  f.allow(); assert.equal((await f.read(id)).activity.model?.modelId, "synthetic/model");
  assert.equal(f.facts().writes, 1); assert.equal(f.facts().generic, 0);
});

test("foreign application callers cannot acquire original tasks by matching their IDs", async t => {
  const f = await fixture(t), id = (await f.start()).activity.requestId, foreign = {...actor(), principalId: "principal.other"};
  for (const method of ["read", "complete", "cancel"] as const)
    await assert.rejects(f.owner[method]({workspaceId, requestId: id}, foreign));
  assert.deepEqual((await f.owner.list({workspaceId}, foreign)).activities, []);
  await assert.rejects(f.owner.read({workspaceId: createWorkspaceId("workspace.other"), requestId: id}, actor()));
  assert.equal(f.facts().generic, 0); assert.equal(f.facts().writes, 0);
});

test("active-mode application inputs are captured before dispatch and do not execute accessors", async t => {
  const f = await fixture(t), input = command(), held = deferred(), entered = deferred();
  f.hook(async kind => {if (kind === "admission") {entered.release(); await held.promise;}});
  const starting = f.owner.start(input, actor()); await entered.promise; input.modelId = "synthetic/changed";
  held.release(); const id = (await starting).activity.requestId; assert.equal(f.captured().payload.modelId, "synthetic/model");
  let calls = 0;
  const request = {workspaceId, get requestId() {calls++; return id;}};
  for (const method of ["read", "complete", "cancel"] as const) await assert.rejects(f.owner[method](request, actor()));
  const identity = new Proxy(actor(), {getOwnPropertyDescriptor() {calls++; throw new Error("No trap.");}});
  await assert.rejects(f.owner.list({workspaceId}, identity)); assert.equal(calls, 0);
});

test("lost original acknowledgment stays retained and cannot fall through to generic controls", async t => {
  const f = await fixture(t); f.mode("wrong-ack"); await assert.rejects(f.start());
  const requestId = "original.download.1";
  assert.equal((await f.read(requestId)).activity.status, "unknown");
  await assert.rejects(f.owner.complete({workspaceId, requestId}, actor()));
  await f.owner.cancel({workspaceId, requestId}, actor());
  await f.tasks.settleAfterRuntimeStop(["python"]); assert.equal(f.tasks.status.pending, 1);
  assert.equal(f.facts().reads, 0); assert.equal(f.facts().writes, 0); assert.equal(f.facts().generic, 0);
});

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

test("known legacy fallback keeps status read-only and completion on its guarded one-write path", async t => {
  const f = await fixture(t), counts = legacy(f), id = (await f.start()).activity.requestId;
  assert.equal(id, "legacy.download"); assert.equal((await f.read(id)).activity.model, undefined);
  assert.equal(f.facts().writes, 0);
  assert.equal((await f.owner.complete({workspaceId, requestId: id}, actor())).activity.model?.modelId, "synthetic/model");
  await f.owner.complete({workspaceId, requestId: id}, actor()); assert.equal(f.facts().writes, 1);
  assert.equal(f.facts().starts, 0); assert.equal(counts().starts, 1);
  const before = counts().reads; f.deny(); await assert.rejects(f.read(id)); assert.equal(counts().reads, before);
});

test("a lost guarded legacy write reply remains unknown and explicit completion cannot repeat it", async t => {
  const f = await fixture(t); legacy(f); const id = (await f.start()).activity.requestId;
  f.hook(kind => {if (kind === "after-write") throw new Error("Synthetic lost write reply.");});
  await assert.rejects(f.owner.complete({workspaceId, requestId: id}, actor()));
  await assert.rejects(f.owner.complete({workspaceId, requestId: id}, actor()));
  assert.equal(f.facts().writes, 1); const activity = (await f.read(id)).activity;
  assert.equal(activity.model, undefined); assert.equal(activity.error?.code, "model_registration_unconfirmed");
  assert.equal(activity.error?.retryable, false);
});

test("a legacy acknowledgment cannot replace or cancel an original application owner", async t => {
  const f = await fixture(t), id = (await f.start()).activity.requestId, counts = legacy(f, id);
  await assert.rejects(f.start()); assert.equal(counts().cancels, 0);
  assert.equal((await f.read(id)).activity.modelId, "synthetic/model");
  assert.equal(counts().reads, 0); assert.equal(counts().completions, 0); assert.equal(f.tasks.status.pending, 2);
});

test("an existing legacy owner denies a colliding original identity before preparation", async t => {
  const f = await fixture(t); const counts = legacy(f, "original.download.2");
  await f.start(); f.mode("normal"); await assert.rejects(f.start());
  assert.equal(f.facts().prepared, 1); assert.equal(f.facts().starts, 0); assert.equal(counts().starts, 1);
});

test("configuration cannot split original downloads from their actual reconciler", async t => {
  const f = await fixture(t), other = new OwnedTaskReconcilerService(); t.after(() => other.stopObservation());
  assert.throws(() => f.makeUseCase({taskReconciler: other}));
  assert.equal(f.facts().prepared, 0); assert.equal(f.tasks.status.pending, 0);
});

test("approved-source and ordinary original owners cannot reserve each other's exact task identity", async t => {
  const taskId = "11111111-1111-4111-8111-111111111111";
  const source = readModelDownloadSource({provider: "huggingface", modelId: "synthetic/model", revision: "a".repeat(40),
    format: "transformers-safetensors", license: {kind: "unknown"},
    files: ["config.json", "model.safetensors", "tokenizer.json"].map(path => ({path, sizeBytes: 2,
      integrity: path.endsWith("safetensors") ? {algorithm: "sha256", digest: "b".repeat(64)} : {algorithm: "git-blob-sha1", digest: "c".repeat(40)}})),
    totalBytes: 6, excludedFileCount: 0, sourceVerification: "provider-metadata", bytesVerification: "not-checked", runtimeReadiness: "not-checked"},
    {provider: "huggingface", modelId: "synthetic/model", revision: "a".repeat(40)});
  const sourceInput = {requestId: taskId, workspaceId, maximumDurationSeconds: 10, allowedOrigins: ["https://huggingface.co"],
    sourceManifest: {source, manifestDigest: "sha256:" + createHash("sha256").update(JSON.stringify(source)).digest("hex")}};
  for (const sourceFirst of [false, true]) {
    const f = await fixture(t), held = deferred(), entered = deferred(); let sourceStarts = 0;
    const useCase = f.makeUseCase({createId: () => taskId}, {async startApprovedModelSource() {sourceStarts++; return {kind: "unavailable"};}});
    const admission = {source: sourceInput, control: {isCurrent: () => true, stillAllowed: async () => true},
      async acknowledgeIssued() {entered.release(); if (sourceFirst) await held.promise; return true;}};
    if (!sourceFirst) {
      await useCase.start(command(), actor());
      assert.equal((await useCase.startApprovedSource(command(), admission, actor())).kind, "unavailable");
      assert.equal(sourceStarts, 0); assert.equal(f.facts().starts, 1);
    } else {
      const starting = useCase.startApprovedSource(command(), admission, actor()); await entered.promise;
      await assert.rejects(useCase.start(command(), actor())); assert.equal(f.facts().prepared, 0);
      held.release(); assert.equal((await starting).kind, "unavailable"); assert.equal(sourceStarts, 1);
    }
  }
});

test("ordinary history pressure cannot evict a configured legacy fallback with an unknown entered registration", async t => {
  const f = await fixture(t); legacy(f); let serial = 0;
  f.runtime.startTask = async () => ({requestId: "legacy.retained." + (++serial), status: "running"});
  const requestId = (await f.start()).activity.requestId;
  f.hook(kind => {if (kind === "after-write") throw new Error("Synthetic lost metadata commit reply.");});
  await assert.rejects(f.owner.complete({workspaceId, requestId}, actor()));
  assert.equal((await f.read(requestId)).activity.error?.code, "model_registration_unconfirmed");
  assert.equal(f.facts().writes, 1);
  f.hook(undefined);
  try {
    for (let count = 0; count < 100; count++) {
      try {await f.start();} catch {break;} // Refusing admission is safer than evicting unknown custody.
    }
    const retained = (await f.read(requestId)).activity;
    assert.equal(retained.error?.code, "model_registration_unconfirmed");
    assert.equal(retained.error?.retryable, false);
    assert.equal(retained.model, undefined);
    await assert.rejects(f.owner.complete({workspaceId, requestId}, actor()));
    assert.equal(f.facts().writes, 1, "The unknown registration may not be repeated");
  } finally {await f.tasks.reconcileNow();}
});

test("unknown legacy start replies consume the same bounded custody without ID discovery", async t => {
  const f = await fixture(t); legacy(f); let starts = 0;
  f.runtime.startTask = async () => {starts++; throw new Error("Synthetic lost Start reply.");};
  for (let count = 0; count < 100; count++) await assert.rejects(f.start());
  await assert.rejects(f.start()); assert.equal(starts, 100); assert.equal(f.facts().prepared, 100);
  await f.tasks.settleAfterRuntimeStop(["python"]); assert.equal(f.tasks.status.pending, 100);
  assert.equal(f.facts().writes, 0); assert.equal(f.facts().generic, 0);
});

test("delivered guarded legacy completions release result capacity without repeating writes", async t => {
  const f = await fixture(t); legacy(f); let serial = 0, first = "";
  f.runtime.startTask = async () => ({requestId: "legacy.delivered." + (++serial), status: "running"});
  for (let count = 0; count < 101; count++) {
    const id = (await f.start()).activity.requestId; first ||= id;
    await f.owner.complete({workspaceId, requestId: id}, actor());
  }
  assert.equal(serial, 101); assert.equal(f.facts().writes, 101);
  await assert.rejects(f.read(first)); // Only previously delivered history was pruned.
});

test("delivered native failures release legacy result capacity through read and list", async t => {
  const f = await fixture(t); legacy(f); let serial = 0, latest = "";
  f.runtime.startTask = async () => ({requestId: latest = "legacy.failed." + (++serial), status: "running"});
  const record = (requestId: string) => ({requestId, workspaceId, taskType: TaskType.MODEL_DOWNLOAD,
    status: "failed" as const, concurrencyClass: "io" as const});
  f.runtime.getTaskStatus = async id => record(id);
  f.runtime.listTasks = async () => ({tasks: [record(latest)]});
  for (let count = 0; count < 101; count++) {
    const id = (await f.start()).activity.requestId;
    if (count % 2) assert.equal((await f.owner.list({workspaceId, includeCompleted: true}, actor())).activities[0].status, "failed");
    else assert.equal((await f.read(id)).activity.status, "failed");
  }
  assert.equal(serial, 101); assert.equal(f.facts().writes, 0);
});

test("an in-flight legacy save retains capacity until its acknowledged result is delivered", async t => {
  const f = await fixture(t); legacy(f); let serial = 0;
  f.runtime.startTask = async () => ({requestId: "legacy.pending." + (++serial), status: "running"});
  let first = "";
  for (let count = 0; count < 100; count++) {const id = (await f.start()).activity.requestId; first ||= id;}
  const held = deferred(), entered = deferred();
  f.hook(async kind => {if (kind === "before-write") {entered.release(); await held.promise;}});
  const completing = f.owner.complete({workspaceId, requestId: first}, actor()); await entered.promise;
  await assert.rejects(f.start()); assert.equal(serial, 100);
  held.release(); await completing; await f.start(); assert.equal(serial, 101);
});
