import assert from "node:assert/strict";
import {test} from "node:test";
import {createWorkspaceId} from "../../../contracts/workspace";
import {TaskType} from "../../../contracts/runtime";
import type {RuntimeTaskRegistryPort} from "../../../application/ports/runtime";
import {createComfyUiImageGenerationRuntimeAdapter} from "../comfyui/createComfyUiImageGenerationRuntimeAdapter";
import {createRuntimeTaskRegistryRouter} from "../createRuntimeTaskRegistryRouter";

const workspaceId = createWorkspaceId("workspace.original-image-router");
const request = {workspaceId, requestId: "original.image", taskType: TaskType.IMAGE_GENERATION,
  payload: {prompt: "synthetic", model: "synthetic.safetensors", width: 64, height: 64, steps: 1}};
const admission = {assertCurrent() {}, async assertAllowed() {}};
function fixture() {
  let terminal = false, calls = 0, pythonStarts = 0;
  const image = createComfyUiImageGenerationRuntimeAdapter({supervisor: {async start() {}}, mapperOptions: {},
    client: {async submitPrompt() {calls++;return {prompt_id: "native.image", number: 1};},
      async getQueue() {return {queue_running: terminal ? [] : [[0, "native.image"]], queue_pending: []};},
      async getHistory() {return terminal ? {"native.image": {outputs: {image: {images: [{filename: "synthetic.png"}]}}}} : {};},
      async cancelPrompt() {return {cancelled: false};}},
  });
  const python: RuntimeTaskRegistryPort = {async startTask() {pythonStarts++;throw new Error("No Python fallback");},
    async getTaskStatus(requestId) {return {recordType: "not-found", requestId, status: "unknown", concurrencyClass: "unknown", error: {code: "runtime_task_not_found", message: "Synthetic missing task", retryable: false}};},
    async cancelTask(requestId) {return {requestId, status: "unknown", cancelled: false};}, async listTasks() {return {tasks: []};}};
  const delegates = {image, python}, router = createRuntimeTaskRegistryRouter(delegates);
  return {image, python, delegates, router, terminal() {terminal = true;}, counters: () => ({calls, pythonStarts})};
}

test("router retains the original image handle while public read/Stop routing stays compatible", async () => {
  const f = fixture(), task = await f.router.prepareImageTask!(request, admission); assert.ok(task);
  assert.deepEqual(f.counters(), {calls: 0, pythonStarts: 0});
  await assert.rejects(f.router.startTask(request));
  assert.equal((await task.start()).status, "queued"); assert.equal(task.isSettled(), false);
  assert.equal((await f.router.getTaskStatus(request.requestId)).status, "running");
  assert.equal((await f.router.cancelTask(request.requestId)).cancelled, false); assert.equal(task.isSettled(), false);
  f.terminal(); assert.equal(await task.refreshSettlement(), true); assert.equal(task.isSettled(), true);
  assert.equal((await f.router.getTaskStatus(request.requestId)).status, "succeeded");
  assert.deepEqual(f.counters(), {calls: 1, pythonStarts: 0});
});

test("missing or changed preparation never falls back to another delegate", async () => {
  const f = fixture(); f.image.prepareImageTask = undefined;
  await assert.rejects(f.router.prepareImageTask!(request, admission));
  const absent = createRuntimeTaskRegistryRouter(f.delegates); assert.equal(absent.prepareImageTask, undefined);
  assert.deepEqual(f.counters(), {calls: 0, pythonStarts: 0});
});

test("invalid request data and substituted delegates refuse before preparation", async () => {
  const f = fixture();
  await assert.rejects(f.router.prepareImageTask!({...request, taskType: TaskType.MODEL_TRAINING}, admission));
  await assert.rejects(f.router.prepareImageTask!({...request, payload: {...request.payload, width: 4097}}, admission));
  f.delegates.image = {...f.image}; await assert.rejects(f.router.prepareImageTask!(request, admission));
  assert.deepEqual(f.counters(), {calls: 0, pythonStarts: 0});
});

test("preparation is bound to the exact original receiver and returns its actual capability", async () => {
  const f = fixture(), prepare = f.image.prepareImageTask!; let returned: unknown;
  f.image.prepareImageTask = async function(value, controls) {assert.equal(this, f.image); returned = await prepare.call(f.image, value, controls);return returned as Awaited<ReturnType<typeof prepare>>;};
  const router = createRuntimeTaskRegistryRouter(f.delegates), task = await router.prepareImageTask!(request, admission);
  assert.equal(task, returned); assert.equal(task!.releaseUnused(), true); assert.equal(task!.isSettled(), true);
});
