import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test} from "node:test";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_CONTRACT_VERSION} from "../../../../contracts/headless";
import {captureOriginalHeadlessTaskStep, matchesOriginalHeadlessTaskControl} from "../originalHeadlessTaskControlSelection";

const version = HEADLESS_CONTRACT_VERSION;
const input = {hostIncarnationId: randomUUID(), workspaceId: createWorkspaceId("original-task-controls"),
  fingerprint: "a".repeat(64), approvalRevision: 3, step: 2};
const original = {version, operation: "plan.run-step", input};
const selection = {kind: "plan-step", fingerprint: input.fingerprint, step: input.step};
const taskInput = {hostIncarnationId: input.hostIncarnationId, workspaceId: input.workspaceId, selection};
const operations = ["models.task", "models.cancel-download", "models.review-download", "models.training-task",
  "models.cancel-training", "models.review-training", "context.task", "data.dataset-task-status", "data.dataset-task-review", "systems.test-task"];

test("capture retains only the canonical original step, never a transient query or reply task ID", () => {
  const value = captureOriginalHeadlessTaskStep({...original, transient: {contextQuery: "Synthetic question"}});
  assert.deepEqual(value, input); assert.ok(Object.isFrozen(value)); assert.notEqual(value, input);
  for (const raw of [{...original, operation: "models.task"}, {...original, extra: true},
    {...original, version: "unknown"}, {...original, input: {...input, step: 0}}])
    assert.equal(captureOriginalHeadlessTaskStep(raw), undefined);
});

for (const operation of operations) test(`${operation}: exact original plan aliases only`, () => {
  const binding = captureOriginalHeadlessTaskStep(original); assert.ok(binding);
  const request = {version, operation, input: taskInput};
  assert.equal(matchesOriginalHeadlessTaskControl(binding, request), true);
  for (const changed of [{...taskInput, hostIncarnationId: randomUUID()},
    {...taskInput, workspaceId: createWorkspaceId("another-task-workspace")},
    {...taskInput, selection: {...selection, fingerprint: "b".repeat(64)}},
    {...taskInput, selection: {...selection, step: input.step + 1}},
    {...taskInput, selection: {kind: "task", taskId: randomUUID()}}, {...taskInput, extra: true}])
    assert.equal(matchesOriginalHeadlessTaskControl(binding, {...request, input: changed}), false);
  assert.equal(matchesOriginalHeadlessTaskControl(binding, {...request, version: "unknown"}), false);
});

for (const operation of ["systems.cancel-test", "systems.cancel-build"]) test(`${operation}: preserve exact original approval revision`, () => {
  const binding = captureOriginalHeadlessTaskStep(original); assert.ok(binding);
  const control = {version, operation, input: {...input, [operation === "systems.cancel-test" ? "taskId" : "buildId"]: randomUUID()}};
  assert.equal(matchesOriginalHeadlessTaskControl(binding, control), true);
  for (const change of [{step: input.step + 1}, {approvalRevision: input.approvalRevision + 1},
    {fingerprint: "b".repeat(64)}, {hostIncarnationId: randomUUID()}, {extra: true}])
    assert.equal(matchesOriginalHeadlessTaskControl(binding, {...control, input: {...control.input, ...change}}), false);
});

test("source previews, new starts, saves and claimed read-only annotations never become task controls", () => {
  const binding = captureOriginalHeadlessTaskStep(original); assert.ok(binding);
  for (const operation of ["plan.run-step", "models.preview-source", "models.preview-training-inputs", "models.download", "models.train",
    "models.save-training", "context.query", "context.generate-rag", "context.save-result", "systems.test-build",
    "systems.prepare-build", "data.prepare-local-dataset", "host.describe", "window.request", "plan.approve", "unknown"])
    assert.equal(matchesOriginalHeadlessTaskControl(binding, {version, operation, input}), false, operation);
  assert.equal(matchesOriginalHeadlessTaskControl(binding, {version, operation: "models.task", input: taskInput,
    annotations: {readOnlyHint: true}}), false);
  assert.equal(matchesOriginalHeadlessTaskControl(binding, {version, operation: "models.review-training", input: {...taskInput, mode: "current-files"}}), true);
});

test("passive boundary refuses active records and malformed original bindings without invoking hooks", () => {
  const binding = captureOriginalHeadlessTaskStep(original); assert.ok(binding); let hooks = 0;
  const getter = {version, input: taskInput, get operation() {hooks++; return "models.task";}};
  const proxy = new Proxy({}, {getOwnPropertyDescriptor() {hooks++; return undefined;}});
  for (const raw of [getter, proxy, null, [], "models.task", {...original, input: proxy}])
    assert.equal(matchesOriginalHeadlessTaskControl(binding, raw), false);
  assert.equal(captureOriginalHeadlessTaskStep({...original, input: proxy}), undefined);
  assert.equal(matchesOriginalHeadlessTaskControl(proxy as never, {version, operation: "models.task", input: taskInput}), false);
  assert.equal(hooks, 0);
});
