import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import {resolve as resolvePath, parse as parsePath} from "node:path";
import test, {type TestContext} from "node:test";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {readModelDownloadSource} from "../../../../contracts/model";
import {TaskType, type RuntimeTaskRecord, type StartRuntimeTaskResult} from "../../../../contracts/runtime";
import type {ApprovedModelSourceDownloadRequest, ApprovedModelSourceDownloadControl} from "../../../ports/model";
import {OwnedTaskReconcilerService} from "../../../services/runtime/owned-task-reconciler.service";
import {ModelDownloadTasksUseCase, type ApprovedModelDownloadAdmission} from "../model-download-tasks.use-case";

const workspaceId = createWorkspaceId("workspace.source-app"), revision = "a".repeat(40), modelId = "fixture/model";
const taskId = "11111111-1111-4111-8111-111111111111";
function fixture(t: TestContext) {
  const source = readModelDownloadSource({provider: "huggingface", modelId, revision, format: "transformers-safetensors", license: {kind: "unknown"},
    files: ["config.json", "model.safetensors", "tokenizer.json"].map(name => ({path: name, sizeBytes: 2,
      integrity: name.endsWith("safetensors") ? {algorithm: "sha256", digest: "b".repeat(64)} : {algorithm: "git-blob-sha1", digest: "c".repeat(40)}})),
    totalBytes: 6, excludedFileCount: 0, sourceVerification: "provider-metadata", bytesVerification: "not-checked", runtimeReadiness: "not-checked"},
    {provider: "huggingface", modelId, revision});
  const request = {workspaceId, provider: "huggingface" as const, modelId, revision, displayName: "Synthetic model"};
  const sourceRequest: ApprovedModelSourceDownloadRequest = {requestId: taskId, workspaceId,
    sourceManifest: {source, manifestDigest: "sha256:" + createHash("sha256").update(JSON.stringify(source)).digest("hex")},
    maximumDurationSeconds: 10, allowedOrigins: ["https://huggingface.co"]};
  const authority = {organizationId: createOrganizationId("org.source-app"), principalId: "principal.source-app", modelWriteAuthorized: true};
  const reconciler = new OwnedTaskReconcilerService(); t.after(() => reconciler.stopObservation());
  let current = true, allowed = true, acks = 0, starts = 0, reads = 0, cancels = 0, registered = 0, ordinary = 0, lists = 0;
  const events: string[] = [], records = new Map<string, RuntimeTaskRecord>();
  let acknowledge: (() => Promise<boolean>) | undefined;
  let dispatch: ((r: ApprovedModelSourceDownloadRequest, c: ApprovedModelSourceDownloadControl) => Promise<any>) | undefined;
  let completed: unknown, completionReads = 0, completionReader: (() => Promise<unknown>) | undefined;
  const admission: ApprovedModelDownloadAdmission = {source: sourceRequest, control: {isCurrent: () => current, stillAllowed: async () => allowed},
    async acknowledgeIssued() {acks++; events.push("ack"); return acknowledge ? acknowledge() : true;}};
  const dependencies = {
    taskReconciler: reconciler,
    approvedModelSourceDownload: {async startApprovedModelSource(r: ApprovedModelSourceDownloadRequest, c: ApprovedModelSourceDownloadControl) {
      starts++; events.push("source");
      const original: RuntimeTaskRecord = {requestId: r.requestId, workspaceId: r.workspaceId, taskType: TaskType.MODEL_DOWNLOAD,
        status: "running", concurrencyClass: "io", updatedAt: "2026-11-19T00:00:00Z"};
      records.set(r.requestId, original);
      const task = Object.freeze({requestId: r.requestId, workspaceId: r.workspaceId, modelId: r.sourceManifest.source.modelId,
        revision: r.sourceManifest.source.revision, manifestDigest: r.sourceManifest.manifestDigest,
        read: async () => {reads++; return {...original};},
        cancel: async () => {cancels++; return {requestId: r.requestId, status: original.status, cancelled: false};},
        readCompleted: async () => {completionReads++; return (completionReader ? await completionReader() : completed) as never;}});
      const result = dispatch ? await dispatch(r, c) : {kind: "accepted" as const, value: {requestId: r.requestId, status: "running" as const}};
      return result.kind === "accepted" ? {task, ...result} : result;
    }},
    runtimeTaskRegistry: {
      async startTask(): Promise<StartRuntimeTaskResult> {ordinary++; return {requestId: "ordinary", status: "running"};},
      async getTaskStatus(id: string) {reads++; if (!records.has(id)) throw new Error("No owned record."); return {...records.get(id)!};},
      async cancelTask(id: string) {cancels++; return {requestId: id, status: records.get(id)!.status, cancelled: false};},
      async listTasks() {lists++; return {tasks: [...records.values()]};},
    },
    modelDownloadCompletion: {async readCompletedModelDownload() {return undefined;}},
    modelRegistry: {async registerDownloadedModel() {registered++; assert.fail("A transfer cannot register a Model.");}} as never,
  };
  const useCase = new ModelDownloadTasksUseCase(dependencies);
  return {request, sourceRequest, admission, authority, reconciler, useCase, records, dependencies, events,
    counts: () => ({acks, starts, reads, cancels, registered, ordinary, lists}),
    acknowledge(value: typeof acknowledge) {acknowledge = value;}, dispatch(value: typeof dispatch) {dispatch = value;},
    completed(value: unknown) {completed = value;}, readCompletion(value: typeof completionReader) {completionReader = value;},
    completionReads: () => completionReads,
    deny() {allowed = false;}, retire() {current = false;}};
}

function originalSource(f: ReturnType<typeof fixture>, cache?: () => unknown) {
  let physical = false, reads = 0, cancelled = 0, completed = 0, observed = 0;
  const original = {requestId: taskId, workspaceId, modelId, revision, manifestDigest: f.sourceRequest.sourceManifest.manifestDigest,
    async read() {reads++; return {...f.records.get(taskId)!};},
    async cancel() {cancelled++; return {requestId: taskId, status: "running" as const, cancelled: false};},
    async readCompleted() {completed++; return undefined;},
    async refreshSettlement() {return physical;},
    isSettled() {assert.equal(this, original); observed++; return cache ? cache() : Promise.resolve(physical);}};
  f.dispatch(async () => ({kind: "accepted", value: {requestId: taskId, status: "running"}, task: original}));
  return {original, close() {physical = true;}, counts: () => ({reads, cancelled, completed, observed})};
}
function prepare(f: ReturnType<typeof fixture>) {
  const invocation = f.useCase.prepareOriginalApprovedSourceInvocation(f.request, f.admission, f.authority);
  assert.ok(invocation, "An original approved-source invocation must exist without starting work."); return invocation;
}

test("approved-source preparation is inert and only original cache closure can settle its one-use invocation", async t => {
  const f = fixture(t), native = originalSource(f), invocation = prepare(f);
  assert.equal(f.counts().starts + f.counts().acks, 0); assert.equal(await invocation.isSettled(), false);
  assert.equal((await invocation.invoke()).kind, "accepted");
  assert.equal(await invocation.isSettled(), false); f.records.get(taskId)!.status = "succeeded";
  assert.equal(await invocation.isSettled(), false, "Terminal status cannot replace the original cache.");
  assert.equal(native.counts().reads + native.counts().cancelled + native.counts().completed, 0);
  f.deny(); f.retire(); native.close(); assert.equal(await invocation.isSettled(), true);
  await assert.rejects(invocation.invoke()); assert.equal(f.counts().starts, 1);
});

test("local refusal before possible native entry has unused proof; an entered unknown source remains held", async t => {
  const f = fixture(t), unused = prepare(f); f.deny();
  assert.equal((await unused.invoke()).kind, "unavailable"); assert.equal(await unused.isSettled(), true);
  assert.equal(f.counts().starts, 0);
  const g = fixture(t); g.dispatch(async () => {throw new Error("Synthetic unknown original issue.");});
  const unknown = prepare(g); assert.equal((await unknown.invoke()).kind, "unconfirmed");
  assert.equal(await unknown.isSettled(), false); assert.equal(g.counts().starts, 1);
});

test("legacy source replies and missing native cache cannot fabricate physical completion", async t => {
  const f = fixture(t), invocation = prepare(f); assert.equal((await invocation.invoke()).kind, "accepted");
  f.records.get(taskId)!.status = "succeeded"; await f.reconciler.reconcileNow();
  assert.equal(await invocation.isSettled(), false);
});

for (const value of [true, {then(done: (v: boolean) => void) {done(true);}}, Promise.resolve("true"),
  Object.assign(Promise.resolve(true), {then() {assert.fail("Do not call an own then hook.");}})])
test("unsupported original cache results remain uncertain", async t => {
  const f = fixture(t); originalSource(f, () => value); const invocation = prepare(f);
  assert.equal((await invocation.invoke()).kind, "accepted"); assert.equal(await invocation.isSettled(), false);
});

test("preparation detaches manifest/actor data and preserves the original native receiver", async t => {
  const f = fixture(t), native = originalSource(f), invocation = prepare(f);
  f.request.modelId = "changed/model"; f.authority.principalId = "principal.changed";
  assert.equal((await invocation.invoke()).kind, "accepted"); assert.equal(f.counts().starts, 1);
  native.close(); assert.equal(await invocation.isSettled(), true);
});

test("changed original source dispatch during an acknowledgement wait refuses before effects", async t => {
  const f = fixture(t), invocation = prepare(f);
  f.acknowledge(async () => {f.dependencies.approvedModelSourceDownload.startApprovedModelSource = async () => {assert.fail("Do not dispatch a replacement source.");}; return true;});
  assert.equal((await invocation.invoke()).kind, "unavailable"); assert.equal(f.counts().starts, 0);
  assert.equal(await invocation.isSettled(), true);
});

test("an original returned handle remains observed after host withdrawal during Start", async t => {
  const f = fixture(t), native = originalSource(f); let release!: () => void, started!: () => void;
  const originalDispatch = f.dependencies.approvedModelSourceDownload.startApprovedModelSource;
  const waiting = new Promise<void>(done => {release = done;}), entered = new Promise<void>(done => {started = done;});
  f.dependencies.approvedModelSourceDownload.startApprovedModelSource = async (request, control) => {
    const result = await originalDispatch(request, control); started(); await waiting; return result;
  };
  const invocation = prepare(f), result = invocation.invoke();
  assert.equal(await Promise.race([entered.then(() => "entered"), result.then(() => "returned")]), "entered");
  assert.equal(await invocation.isSettled(), false); f.retire(); native.close(); release();
  assert.equal((await result).kind, "unconfirmed"); assert.equal(await invocation.isSettled(), true);
});


test("original admission callbacks keep their receivers and unsupported callback results cannot earn unused proof", async t => {
  const f = fixture(t), native = originalSource(f), control = f.admission.control;
  Object.assign(control, {isCurrent: function(this: typeof control) {assert.equal(this, control); return true;},
    stillAllowed: async function(this: typeof control) {assert.equal(this, control); return true;}});
  Object.assign(f.admission, {acknowledgeIssued: async function(this: typeof f.admission) {assert.equal(this, f.admission); return true;}});
  const invocation = prepare(f); assert.equal((await invocation.invoke()).kind, "accepted");
  native.close(); assert.equal(await invocation.isSettled(), true);
  const g = fixture(t); Object.assign(g.admission.control, {stillAllowed: () => ({then() {assert.fail("Never invoke an unknown callback then hook.");}})});
  const unknown = prepare(g); assert.equal((await unknown.invoke()).kind, "unavailable");
  assert.equal(g.counts().starts, 0); assert.equal(await unknown.isSettled(), false);
});

test("concurrent original cache observers join one held observation without advancing task controls", async t => {
  const f = fixture(t); let release!: (value: boolean) => void;
  const pending = new Promise<boolean>(done => {release = done;}), native = originalSource(f, () => pending);
  const invocation = prepare(f); assert.equal((await invocation.invoke()).kind, "accepted");
  const first = invocation.isSettled(), second = invocation.isSettled();
  await new Promise(done => setImmediate(done)); assert.equal(native.counts().observed, 1);
  f.deny(); f.retire(); release(true); assert.deepEqual(await Promise.all([first, second]), [true, true]);
  assert.equal(native.counts().reads + native.counts().cancelled + native.counts().completed, 0);
});
