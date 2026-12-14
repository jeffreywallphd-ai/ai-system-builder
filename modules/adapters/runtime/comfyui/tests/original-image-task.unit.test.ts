import assert from "node:assert/strict";
import {test} from "node:test";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {TaskType} from "../../../../contracts/runtime";
import {createComfyUiImageGenerationRuntimeAdapter} from "../createComfyUiImageGenerationRuntimeAdapter";

const workspaceId = createWorkspaceId("workspace.original-image");
const request = {workspaceId, requestId: "original.image", taskType: TaskType.IMAGE_GENERATION,
  payload: {prompt: "synthetic image", width: 64, height: 64, steps: 1, latentSource: {kind: "artifact", artifactId: "synthetic.reference"}}};
const tick = () => new Promise<void>(resolve => setImmediate(resolve));
function deferred<T>() {let resolve!: (value: T) => void; const promise = new Promise<T>(done => {resolve = done;}); return {promise, resolve};}
function fixture() {
  let allowed = true, terminal = false, cleaned = 0, starts = 0, submissions = 0;
  const submittedPayloads: unknown[] = [];
  let cleanup: () => Promise<void> = async () => {cleaned++;};
  const reference = {imageName: "prepared.png", cleanup: () => cleanup()};
  const client = {async submitPrompt(payload?: unknown) {submissions++; submittedPayloads.push(payload); return {prompt_id: "native.prompt", number: 1};},
    async getQueue() {return {queue_running: terminal ? [] : [[0, "native.prompt"]], queue_pending: []};},
    async getHistory() {return terminal ? {"native.prompt": {outputs: {image: {images: [{filename: "synthetic.png"}]}}}} : {};},
    async cancelPrompt() {return {cancelled: false};}};
  const supervisor = {async start() {starts++;}};
  const admission = {assertCurrent() {if (!allowed) throw new Error("withdrawn");}, async assertAllowed() {admission.assertCurrent();}};
  const adapter = createComfyUiImageGenerationRuntimeAdapter({client, supervisor, mapperOptions: {defaultCheckpoint: "synthetic.safetensors"},
    maximumActiveTasks: 1, async prepareLatentReferenceImage() {return reference;}});
  const prepare = async (value: Parameters<NonNullable<typeof adapter.prepareImageTask>>[0] = request) => {
    const method = adapter.prepareImageTask;
    assert.equal(typeof method, "function", "Original image runtime preparation is missing");
    const prepared = await method!.call(adapter, value, admission); assert.ok(prepared); return prepared;
  };
  return {adapter, client, supervisor, admission, reference, submittedPayloads, prepare, deny() {allowed = false;}, terminal() {terminal = true;},
    cleanup(call: () => Promise<void>) {cleanup = call;}, counters: () => ({cleaned, starts, submissions})};
}

test("preparation is inert, reserves identity and supports one unused release", async () => {
  const f = fixture(), task = await f.prepare();
  assert.deepEqual(f.counters(), {cleaned: 0, starts: 0, submissions: 0}); assert.equal(task.isSettled(), false);
  await assert.rejects(f.adapter.startTask(request));
  await assert.rejects(f.prepare({...request, requestId: "competing.image"}));
  assert.equal(task.releaseUnused(), true); assert.equal(task.isSettled(), true); assert.equal(task.releaseUnused(), true);
  await assert.rejects(task.start());
  const next = await f.prepare({...request, requestId: "next.image"}); assert.equal(next.releaseUnused(), true);
});

test("queued, mutated public status and unconfirmed cancellation cannot supply original completion", async () => {
  const f = fixture(), task = await f.prepare();
  assert.equal((await task.start()).status, "queued"); assert.equal(task.isSettled(), false);
  const publicRow = await f.adapter.getTaskStatus(request.requestId); publicRow.status = "succeeded";
  assert.equal(task.isSettled(), false); assert.equal((await task.cancel()).cancelled, false);
  assert.equal(task.isSettled(), false); assert.equal(await task.refreshSettlement(), false);
  await f.adapter.settleAfterRuntimeStop(); assert.equal(task.isSettled(), true); assert.equal(f.counters().cleaned, 1);
});

test("terminal native work retains custody until its original held cleanup and read frame close", async () => {
  const f = fixture(), task = await f.prepare(), held = deferred<void>();
  f.cleanup(async () => {await held.promise;}); await task.start(); f.terminal();
  const read = task.read(); await tick(); assert.equal(task.isSettled(), false); assert.equal(task.releaseUnused(), false);
  await assert.rejects(f.adapter.startTask({...request, requestId: "competing.image"}));
  held.resolve(); assert.equal((await read).status, "succeeded"); assert.equal(task.isSettled(), true);
  assert.equal(await task.refreshSettlement(), true);
});

test("withdrawal denies business reads while internal original refresh still settles cleanup", async () => {
  const f = fixture(), task = await f.prepare(); await task.start(); f.deny(); f.terminal();
  await assert.rejects(task.read()); await assert.rejects(task.cancel()); assert.equal(task.isSettled(), false);
  assert.equal(await task.refreshSettlement(), true); assert.equal(task.isSettled(), true);
  await assert.rejects(task.read()); assert.deepEqual(f.counters(), {cleaned: 1, starts: 1, submissions: 1});
});

test("ambiguous submission stays owned through lost reply until confirmed runtime stop", async () => {
  const f = fixture(); f.client.submitPrompt = async () => {throw new Error("synthetic lost reply");};
  const task = await f.prepare(); await assert.rejects(task.start());
  assert.equal(task.isSettled(), false); assert.equal(task.releaseUnused(), false); assert.equal(f.counters().cleaned, 0);
  assert.equal(await task.refreshSettlement(), false);
  await f.adapter.settleAfterRuntimeStop(); assert.equal(task.isSettled(), true); assert.equal(f.counters().cleaned, 1);
});

test("failed cleanup remains pending and the same original refresh can finish it", async () => {
  const f = fixture(), task = await f.prepare(); let attempts = 0;
  f.cleanup(async () => {if (++attempts === 1) throw new Error("synthetic cleanup failure");});
  await task.start(); f.terminal(); assert.equal(await task.refreshSettlement(), false); assert.equal(task.isSettled(), false);
  assert.equal(await task.refreshSettlement(), true); assert.equal(task.isSettled(), true); assert.equal(attempts, 2);
});

test("withdrawn admission proves no submission without runtime startup", async () => {
  const f = fixture(), task = await f.prepare(); f.deny(); await assert.rejects(task.start());
  assert.deepEqual(f.counters(), {cleaned: 0, starts: 0, submissions: 0}); assert.equal(task.isSettled(), true);
});

test("changed original source refuses before calling the replacement", async () => {
  const f = fixture(), task = await f.prepare(); let foreign = 0;
  f.client.submitPrompt = async () => {foreign++; return {prompt_id: "foreign", number: 1};};
  await assert.rejects(task.start()); assert.equal(foreign, 0); assert.equal(f.counters().starts, 0); assert.equal(task.isSettled(), true);
});

test("held startup and late acceptance remain owned until the actual stop drain finishes", async () => {
  const f = fixture(), submitted = deferred<{prompt_id: string; number: number}>();
  f.client.submitPrompt = () => submitted.promise;
  const task = await f.prepare(), start = task.start(); await tick();
  assert.equal(task.isSettled(), false); f.adapter.closeAdmission(); const stop = f.adapter.settleAfterRuntimeStop();
  assert.equal(task.isSettled(), false); submitted.resolve({prompt_id: "native.prompt", number: 1});
  await assert.rejects(start); await stop; assert.equal(task.isSettled(), true); assert.equal(f.counters().cleaned, 1);
});

test("post-start source substitution cannot enter a foreign status reader or retire original work", async () => {
  const f = fixture(), task = await f.prepare(); await task.start(); let foreign = 0;
  const original = f.client.getHistory;
  f.client.getHistory = async () => {foreign++; return {"native.prompt": {outputs: {image: {images: [{filename: "foreign.png"}]}}}};};
  await assert.rejects(f.adapter.getTaskStatus(request.requestId));
  assert.equal(await task.refreshSettlement(), false); assert.equal(foreign, 0); assert.equal(task.isSettled(), false);
  f.client.getHistory = original; await f.adapter.settleAfterRuntimeStop();
  assert.equal(task.isSettled(), false, "A later restoration cannot erase observed source uncertainty");
  assert.equal(f.counters().cleaned, 1);
});

test("a pending private business-control frame keeps custody after a concurrent public read finishes", async () => {
  const f = fixture(), wait = deferred<void>(); let held = false;
  f.admission.assertAllowed = async () => {if (held) await wait.promise;};
  const task = await f.prepare(); await task.start(); f.terminal(); held = true;
  const read = task.read(); await tick();
  assert.equal((await f.adapter.getTaskStatus(request.requestId)).status, "succeeded");
  assert.equal(task.isSettled(), false); wait.resolve(); await read; assert.equal(task.isSettled(), true);
});

test("request aliases detach before waits and malformed admission never invokes getters", async () => {
  const f = fixture(), mutable = {...request, payload: {...request.payload}};
  const task = await f.prepare(mutable); mutable.payload.prompt = "changed after preparation";
  await task.start();
  assert.equal((f.submittedPayloads[0] as {prompt: Record<string, {inputs: {text: string}}>}).prompt["2"].inputs.text, "synthetic image");
  f.terminal(); assert.equal(await task.refreshSettlement(), true);
  let getters = 0;
  const bad = {assertAllowed: async () => {}};
  Object.defineProperty(bad, "assertCurrent", {enumerable: true, get() {getters++; return () => {};}});
  await assert.rejects(f.adapter.prepareImageTask!({...request, requestId: "malformed.image"}, bad as any));
  assert.equal(getters, 0);
});

test("changed cleanup or reference identity cannot replace original cleanup or later erase observed drift", async () => {
  for (const change of ["cleanup", "imageName", "accessor"] as const) {
    const f = fixture(), task = await f.prepare(), original = f.reference.cleanup; let foreign = 0;
    await task.start(); f.terminal();
    if (change === "cleanup") f.reference.cleanup = async () => {foreign++;};
    else if (change === "imageName") f.reference.imageName = "foreign.png";
    else Object.defineProperty(f.reference, "cleanup", {configurable: true, get() {foreign++; return original;}});
    assert.equal(await task.refreshSettlement(), false, change); assert.equal(task.isSettled(), false);
    assert.equal(foreign, 0); assert.equal(f.counters().cleaned, 0);
    Object.defineProperty(f.reference, "cleanup", {configurable: true, writable: true, enumerable: true, value: original});
    f.reference.imageName = "prepared.png";
    await f.adapter.settleAfterRuntimeStop(); assert.equal(f.counters().cleaned, 1);
    assert.equal(task.isSettled(), false, "Observed reference drift stays uncertain");
  }
});

test("one original reference reused by latent and face inputs cleans once with its original receiver", async () => {
  const f = fixture(); let calls = 0;
  f.reference.cleanup = async function() {assert.equal(this, f.reference); calls++;};
  const task = await f.prepare({...request, payload: {...request.payload, faceId: {enabled: true, references: [{artifactId: "same.reference"}]}}});
  await task.start(); f.terminal(); assert.equal(await task.refreshSettlement(), true);
  assert.equal(calls, 1); assert.equal(task.isSettled(), true);
});

test("cleanup return hooks never execute and cannot claim completion", async () => {
  for (const property of ["then", "constructor"]) {
    const f = fixture(); let hooks = 0;
    f.reference.cleanup = () => {
      const result = Promise.resolve();
      Object.defineProperty(result, property, {get() {hooks++; return () => {};}});
      return result;
    };
    const task = await f.prepare(); await task.start(); f.terminal();
    assert.equal(await task.refreshSettlement(), false); assert.equal(hooks, 0); assert.equal(task.isSettled(), false);
  }
});

test("binding changes inside the original cleanup keep its completion unconfirmed", async () => {
  const f = fixture(); let calls = 0;
  f.reference.cleanup = async () => {calls++; f.reference.imageName = "changed-inside-cleanup.png";};
  const task = await f.prepare(); await task.start(); f.terminal();
  assert.equal(await task.refreshSettlement(), false); assert.equal(calls, 1); assert.equal(task.isSettled(), false);
});

test("a supplied current callback cannot replace admission at the last original submission handoff", async () => {
  const baseline = fixture(); let baselineCalls = 0, lastSubmissionCall = 0;
  baseline.admission.assertCurrent = () => {baselineCalls++;};
  const submit = baseline.client.submitPrompt;
  baseline.client.submitPrompt = payload => {lastSubmissionCall = baselineCalls; return submit(payload);};
  const first = await baseline.prepare(); await first.start(); baseline.terminal(); await first.refreshSettlement();
  assert.ok(lastSubmissionCall > 0);
  const f = fixture(); let calls = 0, foreign = 0;
  f.admission.assertCurrent = () => {if (++calls === lastSubmissionCall) f.admission.assertAllowed = async () => {foreign++;};};
  const task = await f.prepare(); await assert.rejects(task.start());
  assert.equal(f.counters().submissions, 0); assert.equal(foreign, 0);
});
