import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {createHeadlessToolBroker} from "../createHeadlessToolBroker";
import {HEADLESS_TOOL_DISCOVERY_BYTES, HEADLESS_TOOL_MAX_PER_MODE} from "../headlessToolCatalogLimits";

const hostIncarnationId = randomUUID(), workspaceId = "workspace.image-tools";
const target = {hostIncarnationId, workspaceId}, step = {...target, fingerprint: "a".repeat(64), step: 1, approvalRevision: 2};
const control = () => ({signal: new AbortController().signal, isCurrent: () => true});
test("image support extends existing tools without changing tool count, other schemas or default admission", async () => {
  const base = createHeadlessToolBroker({enablePlanReview: true, enableModelTaskControl: true});
  const enabled = createHeadlessToolBroker({enablePlanReview: true, enableModelTaskControl: true, enableImageActions: true});
  assert.equal(base.listTools()!.length, enabled.listTools()!.length); assert.ok(enabled.listTools()!.length <= HEADLESS_TOOL_MAX_PER_MODE);
  assert.ok(Buffer.byteLength(JSON.stringify(enabled.listTools())) <= HEADLESS_TOOL_DISCOVERY_BYTES);
  for (const earlier of base.listTools()!) if (!["aisb_model_workflow", "aisb_preview_build_plan", "aisb_request_build_plan_approval", "aisb_run_approved_build_step"].includes(earlier.name))
    assert.deepEqual(enabled.listTools()!.find(tool => tool.name === earlier.name), earlier);
  for (const options of [{}, {enableImageActions: true}, {enablePlanReview: true}]) {
    let calls = 0; const broker = createHeadlessToolBroker({...options, forward: async () => {calls++; return {ok: false, code: "headless.forbidden"};}});
    for (const input of [{name: "aisb_model_workflow", argumentsJson: JSON.stringify({...target, selection: {kind: "image-task", taskId: randomUUID()}})},
      {name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify({...step, imagePrompt: {prompt: "private"}})}])
      assert.equal((await broker.call(input, control())).kind, "not-dispatched");
    assert.equal(calls, 0);
  }
});
test("new selections and approved input/control map through the same original forwarder", async () => {
  const seen: unknown[] = [];
  const broker = createHeadlessToolBroker({enablePlanReview: true, enableImageActions: true, forward: async request => {seen.push(request); return {ok: false, code: "headless.forbidden"};}});
  const taskId = randomUUID(), selections = [
    {kind: "image-inputs", modelRecordId: "model.image", updatedAt: "2026-12-14T00:00:00.000Z", fileName: "image.safetensors"},
    {kind: "image-plan", fingerprint: step.fingerprint, step: step.step},
    {kind: "image-task", taskId}, {kind: "image-outputs", taskId}];
  for (const selection of selections) assert.equal((await broker.call({name: "aisb_model_workflow", argumentsJson: JSON.stringify({...target, selection})}, control())).kind, "reply");
  assert.deepEqual(seen.map(raw => (raw as {operation: string}).operation), ["models.preview-image-inputs", "models.image-plan", "models.image-task", "models.review-images"]);
  const prompt = {prompt: "x".repeat(3000), negativePrompt: "private negative"};
  await broker.call({name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify({...step, imagePrompt: prompt})}, control());
  assert.deepEqual(seen.at(-1), {version: "aisb-headless-v1", operation: "plan.run-step", input: step, transient: prompt});
  await broker.call({name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify({...step, cancelImageTaskId: taskId})}, control());
  assert.deepEqual(seen.at(-1), {version: "aisb-headless-v1", operation: "models.cancel-image", input: {...step, taskId}});
});
test("mixed operations, unknown fields, unsafe files and oversized encoded text never dispatch", async () => {
  let calls = 0; const broker = createHeadlessToolBroker({enablePlanReview: true, enableImageActions: true, forward: async () => {calls++; return {ok: false, code: "headless.forbidden"};}});
  for (const patch of [{imagePrompt: {prompt: "image"}, contextQuery: "question"}, {imagePrompt: {prompt: "image"}, cancelImageTaskId: randomUUID()},
    {cancelImageTaskId: randomUUID(), cancelTestTaskId: randomUUID()}, {imagePrompt: {prompt: "image", approved: true}}, {imagePrompt: {prompt: "界".repeat(6000)}},
    {imagePrompt: {prompt: "\ud800"}}, {imagePrompt: {prompt: " "}}])
    assert.equal((await broker.call({name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify({...step, ...patch})}, control())).kind, "not-dispatched");
  for (const selection of [{kind: "image-inputs", modelRecordId: "model.image", updatedAt: "2026-12-14T00:00:00.000Z", fileName: "../secret.safetensors"},
    {kind: "image-plan", fingerprint: "bad", step: 1}, {kind: "image-plan", fingerprint: step.fingerprint, step: 0},
    {kind: "image-plan", fingerprint: step.fingerprint, step: 1, approved: true},
    {kind: "image-task", taskId: randomUUID(), path: "private"}])
    assert.equal((await broker.call({name: "aisb_model_workflow", argumentsJson: JSON.stringify({...target, selection})}, control())).kind, "not-dispatched");
  assert.equal(calls, 0);
});
