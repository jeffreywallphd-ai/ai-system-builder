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
import {OriginalModelSettlementGroupService} from "../../../services/headless-automation/original-model-settlement-group.service";
import type {OriginalModelSettlementWitness} from "../../../ports/headless-automation";

const workspaceId = createWorkspaceId("workspace.original-download"), organizationId = createOrganizationId("org.original-download");
const actor = () => ({organizationId, principalId: "principal.synthetic", modelWriteAuthorized: true});
const command = () => ({workspaceId, modelRecordId: "model.1", modelId: "synthetic/model", provider: "huggingface" as const,
  revision: "a".repeat(40), displayName: "Synthetic", metadata: {note: "Original"}});
const deferred = () => {let release!: () => void; const promise = new Promise<void>(r => {release = r;}); return {promise, release};};
async function fixture(t: TestContext, retainSettlement?: OriginalModelDownloadOptions["retainSettlement"]) {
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
    ...(retainSettlement ? {retainSettlement} : {}),
    now: () => "2026-12-07T00:00:00.000Z", async resolveTasks() {await hook?.("resolve"); return selectedRuntime ?? runtime;},
    async prepareAdmission(_request, identity) {
      assert.equal(identity.organizationId, organizationId); assert.equal(identity.principalId, actor().principalId); await hook?.("admission");
      return {assertCurrent() {if (!allowed) throw new Error("Synthetic actor retired.");}, async assertAllowed(context) {
        await hook?.("allowed"); if (!allowed) throw new Error("Synthetic actor denied.");
        if (context) await context.authorization.authorizeWorkspaceOperation({workspace: {} as never, operation: "model.download", requiredScopes: ["model:write"]});
        else if (!(await root.readDocument<{allowed: boolean}>("download-policy", "allowed"))?.value.allowed) throw new Error("Synthetic policy denied.");
      }};
    }};
  const owner = new OriginalModelDownloadTasks(options, models);
  const start = () => owner.start(command(), actor());
  const read = (id: string) => owner.read({workspaceId, requestId: id}, actor());
  return {root, documents, models, tasks, runtime, options, owner, start, read, captured: () => captured,
    hook(value: typeof hook) {hook = value;}, mode(value: typeof mode) {mode = value;}, status(value: typeof status) {status = value;},
    useRuntime(value: RuntimeTaskRegistryPort) {selectedRuntime = value;},
    progress(value: any) {progress = value;}, deny() {allowed = false;}, allow() {allowed = true;}, finish() {physical = true;},
    facts: () => ({starts, reads, completions, writes, prepared, generic, cancels})};
}
async function started(f: Awaited<ReturnType<typeof fixture>>) {
  const result = await f.start(); assert.equal(result.kind, "original");
  if (result.kind !== "original") throw new Error("Expected original fixture."); return result.value.activity.requestId;
}

test("download registers its original pure completion cache before asynchronous admission", async t => {
  const group = new OriginalModelSettlementGroupService(); let registrations = 0, witness!: OriginalModelSettlementWitness;
  const f = await fixture(t, original => {registrations++; witness = original; assert.equal(original.isSettled(), false);
    const ok = group.registerOriginal(original); group.seal(); return ok;});
  const entered = deferred(), held = deferred(); f.hook(async kind => {if (kind === "admission") {entered.release(); await held.promise;}});
  const starting = f.start(); await entered.promise;
  try {assert.equal(registrations, 1); assert.equal(group.isSettled(), false); assert.equal(f.facts().prepared, 0);}
  finally {held.release(); await starting;}
  const before = f.facts(); assert.equal(witness.isSettled(), false); assert.equal(group.isSettled(), false); assert.deepEqual(f.facts(), before);
  f.finish(); await f.tasks.reconcileNow(); assert.equal(group.isSettled(), true); assert.equal(f.facts().starts, 1);
});

test("download terminal and Cancel ACKs do not settle retained original ownership", async t => {
  const group = new OriginalModelSettlementGroupService();
  const f = await fixture(t, witness => {const ok = group.registerOriginal(witness); group.seal(); return ok;}), id = await started(f);
  await f.read(id); await f.owner.cancel({workspaceId, requestId: id}, actor()); assert.equal(group.isSettled(), false);
  f.deny(); f.finish(); await f.tasks.reconcileNow(); const before = f.facts();
  assert.equal(group.isSettled(), true); assert.deepEqual(f.facts(), before); await assert.rejects(f.read(id));
});

test("first download completion stays pending through the original held read frame", async t => {
  const group = new OriginalModelSettlementGroupService();
  const f = await fixture(t, witness => {const ok = group.registerOriginal(witness); group.seal(); return ok;}), id = await started(f);
  const entered = deferred(), held = deferred(); f.finish();
  f.hook(async kind => {if (kind === "read") {entered.release(); await held.promise;}});
  const reading = f.read(id); await entered.promise;
  try {assert.equal(group.isSettled(), false);}
  finally {held.release(); await reading;}
  assert.equal(group.isSettled(), true);
});

test("imperative download result pin must close before first original witness confirmation", async t => {
  const group = new OriginalModelSettlementGroupService();
  const f = await fixture(t, witness => {const ok = group.registerOriginal(witness); group.seal(); return ok;});
  const start = await f.owner.startDirect(command(), actor()); assert.equal(start.kind, "original");
  if (start.kind !== "original") throw new Error("Expected original download");
  f.finish(); await f.tasks.reconcileNow(); assert.equal(group.isSettled(), false);
  f.owner.finishDirectResult({workspaceId, requestId: start.value.activity.requestId}, actor(), false);
  const before = f.facts(); assert.equal(group.isSettled(), true); assert.deepEqual(f.facts(), before);
});

test("download refuses invalid registration without native preparation or generic fallback", async t => {
  for (const produce of [() => false, () => undefined, () => "true", () => Promise.resolve(true), () => Promise.reject(new Error("Synthetic invalid registration"))]) {
    let witness!: OriginalModelSettlementWitness, value: unknown;
    const f = await fixture(t, original => {witness = original; value = produce(); return value as never;});
    await assert.rejects(f.start()); assert.equal(f.facts().starts + f.facts().prepared + f.facts().generic, 0);
    assert.equal(witness.isSettled(), value === false);
  }
});

test("throwing or changed original download registration cannot issue native work", async t => {
  const group = new OriginalModelSettlementGroupService();
  const failed = await fixture(t, witness => {group.registerOriginal(witness); group.seal(); throw new Error("Synthetic unknown registration");});
  await assert.rejects(failed.start()); assert.equal(group.isSettled(), false);
  assert.equal(failed.facts().starts + failed.facts().prepared + failed.facts().generic, 0);
  let replacements = 0; const changed = await fixture(t, () => true);
  changed.options.retainSettlement = () => {replacements++; return true;}; await assert.rejects(changed.start());
  assert.equal(replacements + changed.facts().starts + changed.facts().prepared + changed.facts().generic, 0);
});

test("configured original download registration cannot authorize unsupported native fallback", async t => {
  for (const missing of [false, true]) {
    const group = new OriginalModelSettlementGroupService();
    const f = await fixture(t, witness => {const ok = group.registerOriginal(witness); group.seal(); return ok;});
    if (missing) f.runtime.prepareModelDownloadTask = undefined; else f.mode("legacy");
    await assert.rejects(f.start()); assert.equal(f.facts().starts + f.facts().generic, 0); assert.equal(group.isSettled(), true);
  }
});

test("an original application download saves exact metadata once and keeps physical completion separate", async t => {
  const f = await fixture(t), id = await started(f);
  assert.equal(f.tasks.status.pending, 1); const result = await f.read(id);
  assert.equal(result.activity.status, "succeeded"); assert.equal(result.activity.model?.modelId, "synthetic/model");
  assert.equal("localPath" in result.activity.model!, false); assert.equal(f.facts().writes, 1);
  await f.tasks.reconcileNow(); assert.equal(f.tasks.status.pending, 1);
  f.finish(); await f.tasks.reconcileNow(); assert.equal(f.tasks.status.pending, 0);
  await f.read(id); assert.equal(f.facts().starts, 1); assert.equal(f.facts().writes, 1); assert.equal(f.facts().generic, 0);
});

test("original observation is installed before admission waits and early shutdown cannot start a Model", async t => {
  const f = await fixture(t), held = deferred(), entered = deferred();
  f.hook(async kind => {if (kind === "admission") {entered.release(); await held.promise;}});
  const starting = f.start(); await entered.promise; assert.equal(f.tasks.status.pending, 1);
  await f.tasks.cancelAndReconcile(); held.release(); await assert.rejects(starting);
  assert.equal(f.tasks.status.pending, 0); assert.equal(f.facts().prepared, 0); assert.equal(f.facts().starts, 0);
});

test("unknown or malformed preparation stays retained without generic discovery or host-stop credit", async t => {
  for (const mode of ["unknown", "malformed"] as const) {
    const f = await fixture(t); f.mode(mode); await assert.rejects(f.start());
    await f.tasks.reconcileNow(); await f.tasks.settleAfterRuntimeStop(["python"]);
    assert.equal(f.tasks.status.pending, 1); assert.equal(f.facts().starts, 0); assert.equal(f.facts().generic, 0);
  }
});

test("lost or wrong start ACK permits only captured cancellation and physical observation", async t => {
  for (const wrong of [false, true]) {
    const f = await fixture(t);
    if (wrong) f.mode("wrong-ack"); else f.hook(kind => {if (kind === "start") throw new Error("Synthetic lost ACK.");});
    await assert.rejects(f.start()); f.deny(); await f.tasks.cancelAndReconcile();
    await f.tasks.settleAfterRuntimeStop(["python"]); assert.equal(f.tasks.status.pending, 1);
    f.finish(); await f.tasks.reconcileNow(); assert.equal(f.tasks.status.pending, 0);
    assert.equal(f.facts().reads, 0); assert.equal(f.facts().writes, 0); assert.equal(f.facts().cancels, 1);
    assert.equal(f.facts().starts, 1); assert.equal(f.facts().generic, 0);
  }
});

test("a returned private completion survives denied publication without repeating its receiver", async t => {
  const f = await fixture(t), id = await started(f);
  f.hook(kind => {if (kind === "completed") {if (f.facts().completions > 1) throw new Error("Retired lower result."); f.deny();}});
  await assert.rejects(f.read(id)); f.finish(); await f.tasks.reconcileNow(); assert.equal(f.tasks.status.pending, 0);
  f.allow(); const result = await f.read(id); assert.equal(result.activity.model?.modelId, "synthetic/model");
  assert.equal(f.facts().completions, 1); assert.equal(f.facts().writes, 1);
});

test("an acknowledged registration is cached before later actor withdrawal and never written twice", async t => {
  const f = await fixture(t), id = await started(f); f.hook(kind => {if (kind === "after-write") f.deny();});
  await assert.rejects(f.read(id)); f.allow(); assert.equal((await f.read(id)).activity.model?.modelId, "synthetic/model");
  assert.equal(f.facts().writes, 1); assert.equal(f.facts().completions, 1);
});

test("an unknown entered registration cannot retry or adopt a later shared Model record", async t => {
  const f = await fixture(t), id = await started(f);
  f.hook(kind => {if (kind === "after-write") throw new Error("Synthetic lost commit reply.");});
  const first = await f.read(id), again = await f.read(id);
  assert.equal(first.activity.error?.code, "model_registration_unconfirmed"); assert.equal(again.activity.model, undefined);
  assert.equal((await f.models.readRecordedModel!(workspaceId, "model.1"))?.modelId, "synthetic/model");
  assert.equal(f.facts().writes, 1); assert.equal(f.facts().starts, 1); assert.equal(f.facts().generic, 0);
});

test("pending result reads retain the original lease even after native completion", async t => {
  const f = await fixture(t), id = await started(f), held = deferred(), entered = deferred();
  f.hook(async kind => {if (kind === "completed") {entered.release(); await held.promise;}});
  const reading = f.read(id); await entered.promise; f.finish(); const reconciling = f.tasks.reconcileNow();
  assert.equal(f.tasks.status.pending, 1); held.release(); await reading; await reconciling;
  assert.equal(f.tasks.status.pending, 0); assert.equal(f.facts().writes, 1);
});

test("known legacy absence grants only unused compatibility and guarded one-write registration", async t => {
  const f = await fixture(t); f.mode("legacy"); const result = await f.start(); assert.equal(result.kind, "legacy");
  if (result.kind !== "legacy") throw new Error("Expected legacy fixture.");
  assert.equal(f.tasks.status.pending, 0); assert.equal(f.owner.has("original.download.1"), false);
  const value = {provider: "transformers" as const, modelId: "synthetic/model", revision: "a".repeat(40), downloaded: true, fromCache: false, localPath: "/synthetic/cache/model"};
  assert.equal((await result.register(value)).modelId, "synthetic/model"); await result.register(value);
  assert.equal(f.facts().writes, 1); assert.equal(f.facts().starts, 0); assert.equal(f.facts().generic, 0);
});

test("a record changed during runtime selection denies before original preparation", async t => {
  const f = await fixture(t); f.hook(async kind => {if (kind === "resolve") await f.models.registerDownloadedModel({
    ...command(), source: "huggingface", artifactForm: "full-model", localPath: "/synthetic/other"});});
  await assert.rejects(f.start()); assert.equal(f.tasks.status.pending, 0); assert.equal(f.facts().prepared, 0);
});

test("passive request capture precedes waits and rejects active inputs and source crossover", async t => {
  const f = await fixture(t), held = deferred(), entered = deferred(), input = command();
  f.hook(async kind => {if (kind === "admission") {entered.release(); await held.promise;}});
  const starting = f.owner.start(input, actor()); await entered.promise; input.modelId = "synthetic/changed"; input.metadata.note = "Changed";
  held.release(); await starting; assert.equal(f.captured().payload.modelId, "synthetic/model");
  const g = await fixture(t); let active = 0;
  const proxy = new Proxy({}, {getPrototypeOf() {active++; throw new Error("No trap.");}});
  for (const value of [{...command(), metadata: proxy}, {...command(), sourceManifest: null}]) await assert.rejects(g.owner.start(value, actor()));
  assert.equal(active, 0); assert.equal(g.tasks.status.pending, 0); assert.equal(g.facts().prepared, 0);
});

test("another workspace or principal cannot read, cancel, list or register the original result", async t => {
  const f = await fixture(t), id = await started(f), foreign = {...actor(), principalId: "principal.other"};
  await assert.rejects(f.owner.read({workspaceId, requestId: id}, foreign)); await assert.rejects(f.owner.cancel({workspaceId, requestId: id}, foreign));
  assert.deepEqual((await f.owner.list({workspaceId}, foreign)).activities, []);
  await assert.rejects(f.owner.read({workspaceId: createWorkspaceId("workspace.other"), requestId: id}, actor()));
  assert.equal(f.facts().reads, 0); assert.equal(f.facts().writes, 0);
});

test("progress is useful while running and cannot expose private supplier text", async t => {
  const f = await fixture(t); f.status("running"); f.progress({message: "Downloading model files", current: 2, total: 4, percent: 50, unit: "files"});
  const id = await started(f), value = await f.read(id); assert.equal(value.activity.progress?.percent, 50);
  assert.equal(value.activity.progress?.message, "Downloading model files"); assert.equal(f.facts().writes, 0);
  f.progress({message: "C:\\private\\cache", current: Infinity, percent: 200, unit: "files"});
  await assert.rejects(f.read(id)); // Non-finite DTO data is refused at the passive boundary.
  f.progress({message: "C:\\private\\cache", current: -1, percent: 200, unit: "files"});
  const safe = await f.read(id); assert.equal(safe.activity.progress?.message, undefined); assert.equal(safe.activity.progress?.current, undefined);
  assert.equal(safe.activity.progress?.percent, 100);
});

test("a failed terminal row is not physical proof and cannot write a Model record", async t => {
  const f = await fixture(t); f.status("failed"); const id = await started(f);
  assert.equal((await f.read(id)).activity.status, "failed"); await f.tasks.reconcileNow();
  assert.equal(f.tasks.status.pending, 1); assert.equal(f.facts().writes, 0);
  f.finish(); await f.tasks.reconcileNow(); assert.equal(f.tasks.status.pending, 0);
});

test("the application composes real original registry/router custody and guarded metadata with one inert native invocation", async t => {
  const f = await fixture(t); let physical = false, nativeStarts = 0, captured: any;
  const deny = async (): Promise<never> => {throw new Error("No generic or unrelated native operation.");};
  const native: PythonRuntimePort = {startTask: deny, readTaskStatus: deny, cancelTask: deny, getHealthStatus: deny,
    getCapabilities: deny, getModelStatus: deny, unloadModels: deny, ensureModelDownloaded: deny,
    async resolveModelDownloadTaskResult(value) {assert.equal(this, native); assert.equal((value as any).modelId, "synthetic/model");
      return {provider: "transformers", modelId: "synthetic/model", revision: "a".repeat(40), downloaded: true, fromCache: false, localPath: "/synthetic/cache/model"};},
    async prepareModelDownloadTask(request) {
      assert.equal(this, native); captured = request; let issued = false;
      const cap: PreparedPythonModelDownloadTask = {
        async start() {assert.equal(this, cap); issued = true; nativeStarts++; return {requestId: request.requestId,
          taskType: request.taskType, accepted: true, status: "running", metadata: request.metadata};},
        async read() {assert.equal(this, cap); return {requestId: request.requestId, taskType: request.taskType, status: "succeeded",
          metadata: request.metadata, data: {provider: "transformers", modelId: "synthetic/model", revision: "a".repeat(40),
            downloaded: true, fromCache: false, modelHandle: "synthetic-cache/model"}};},
        cancel: deny, isSettled: () => physical, refreshSettlement: async () => physical, releaseUnused: () => !issued,
      }; return cap;
    }};
  const registry = createPythonRuntimeTaskRegistryAdapter(native, {ensureRuntimeReady: async () => {}});
  const image: RuntimeTaskRegistryPort = {startTask: deny, getTaskStatus: deny, cancelTask: deny, listTasks: deny};
  f.useRuntime(createRuntimeTaskRegistryRouter({python: registry, image}));
  const id = await started(f); assert.equal(captured.taskType, "ensure-model-download"); assert.equal(captured.metadata.workspaceId, workspaceId);
  const result = await f.read(id); assert.equal(result.activity.model?.modelRecordId, "model.1");
  assert.equal("localPath" in result.activity.model!, false); assert.equal(await registry.readCompletedModelDownload(id), undefined);
  assert.equal(f.tasks.status.pending, 1); physical = true; await f.tasks.reconcileNow();
  assert.equal(f.tasks.status.pending, 0); assert.equal(nativeStarts, 1); assert.equal(f.facts().writes, 1);
});

test("invalid pure startup metadata cannot leave an unobserved reservation", async t => {
  const f = await fixture(t), owner = new OriginalModelDownloadTasks({...f.options, now() {throw new Error("Synthetic clock failure.");}}, f.models);
  await assert.rejects(owner.start(command(), actor())); assert.equal(f.tasks.status.pending, 0); assert.equal(f.facts().prepared, 0);
});

test("shutdown Cancel intent that cannot enter a pending Start is forwarded after the original reply", async t => {
  const f = await fixture(t), held = deferred(), entered = deferred(); let issuing = true;
  f.hook(async kind => {
    if (kind === "start") {entered.release(); await held.promise;}
    if (kind === "cancel" && issuing) throw new Error("Synthetic original transport is still issuing.");
  });
  const starting = f.start(); await entered.promise; await f.tasks.cancelAndReconcile();
  assert.equal(f.facts().cancels, 1); issuing = false; held.release(); await assert.rejects(starting);
  assert.equal(f.facts().cancels, 2); assert.equal(f.facts().starts, 1); assert.equal(f.tasks.status.pending, 1);
  f.finish(); await f.tasks.reconcileNow(); assert.equal(f.tasks.status.pending, 0);
});

test("the existing retention bound cannot evict unread original results to admit another task", async t => {
  const f = await fixture(t); f.finish(); const ids: string[] = [];
  f.hook(kind => {if (kind === "after-write") f.deny();});
  for (let count = 0; count < 100; count++) {
    f.allow(); const id = await started(f); ids.push(id); await assert.rejects(f.read(id));
  }
  await f.tasks.reconcileNow(); assert.equal(f.tasks.status.pending, 0);
  f.allow(); await assert.rejects(f.start()); assert.equal(f.facts().starts, 100);
  assert.equal((await f.read(ids[0])).activity.model?.modelId, "synthetic/model");
  await started(f); assert.equal(f.facts().starts, 101); assert.equal(f.owner.has(ids[0]), false);
  assert.equal(f.facts().generic, 0);
});

for (const [operation, turns] of [["read", 1], ["list", 2]] as const) {
  test(`the public ${operation} continuation cannot publish cached Model metadata after original authority withdraws`, async t => {
    const f = await fixture(t);
    let armed = false, checks = 0, allowedCalls = 0, scheduled = false, withdrawn = false;
    const options: OriginalModelDownloadOptions = {...f.options,
      async prepareAdmission(request, identity) {
        const base = await f.options.prepareAdmission(request, identity);
        return {assertCurrent() {
          base.assertCurrent();
          // This is the final captured actor callback in allowed(), after its
          // own admission await. Withdrawal runs at the actual Promise handoff.
          if (armed && allowedCalls === 4 && ++checks === 2 && !scheduled) {
            scheduled = true;
            const defer = (left: number): void => {queueMicrotask(() => {
              if (left > 1) defer(left - 1); else {withdrawn = true; f.deny();}
            });};
            defer(turns);
          }
        }, async assertAllowed(context) {
          const value = await base.assertAllowed(context);
          if (armed) {allowedCalls++; checks = 0;}
          return value;
        }};
      }};
    const owner = new OriginalModelDownloadTasks(options, f.models);
    const start = await owner.start(command(), actor()); assert.equal(start.kind, "original");
    if (start.kind !== "original") throw new Error("Expected original preparation.");
    const id = start.value.activity.requestId;
    await owner.read({workspaceId, requestId: id}, actor()); // Cache the acknowledged result.
    armed = true;
    try {
      let rejected = false;
      try {
        await (operation === "read" ? owner.read({workspaceId, requestId: id}, actor()) : owner.list({workspaceId}, actor()));
      } catch {rejected = true;}
      assert.equal(withdrawn, true, "Probe must observe actual actor withdrawal at the handoff");
      assert.equal(rejected, true, "Published Model metadata after the original actor withdrew");
    } finally {
      armed = false; f.allow(); f.finish(); await f.tasks.reconcileNow();
    }
  });
}


test("the actual Model selection read cannot begin after the original admission helper handoff loses authority", async t => {
  const f = await fixture(t); let checks = 0, armed = false, withdrawn = false, reads = 0, staleReads = 0;
  const readSelection = f.models.readModelDownloadRegistrationSelection!;
  f.models.readModelDownloadRegistrationSelection = async function (target) {
    reads++; if (withdrawn) staleReads++;
    return Reflect.apply(readSelection, f.models, [target]);
  };
  const options: OriginalModelDownloadOptions = {...f.options, async prepareAdmission(request, identity) {
    const base = await f.options.prepareAdmission(request, identity);
    return {assertCurrent() {
      base.assertCurrent();
      if (armed && ++checks === 2) queueMicrotask(() => {withdrawn = true; f.deny();});
    }, async assertAllowed(context) {
      const result = await base.assertAllowed(context); checks = 0; armed = true; return result;
    }};
  }};
  const owner = new OriginalModelDownloadTasks(options, f.models);
  try {
    await assert.rejects(owner.start(command(), actor()));
    assert.equal(withdrawn, true);
    assert.equal(staleReads, 0, "A new actual Model repository read began after original authority withdrew");
    assert.equal(reads, 0);
  } finally {armed = false; f.allow(); f.finish(); await f.tasks.reconcileNow();}
});

