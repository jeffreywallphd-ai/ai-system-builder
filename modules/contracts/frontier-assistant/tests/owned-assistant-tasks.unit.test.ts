import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test} from "node:test";
import {createWorkspaceId} from "../../workspace";
import {isHeadlessHostIncarnationId} from "../../headless";
import {readAssistantOwnedTask, readAssistantOwnedTasks, readAssistantTaskControl, withoutAssistantTaskObservation, ASSISTANT_OWNED_TASK_LIMIT,
  createFrontierAssistantRequest, createFrontierAssistantSuccess, readFrontierAssistantView,
  FRONTIER_ASSISTANT_VERSION as version, type AssistantOwnedTask} from "..";

const card = (): AssistantOwnedTask => ({id: randomUUID(), revision: 1, family: "model-training", state: "running", percent: 25,
  sourceStatus: "current", canStop: true, stopState: "not-requested", settlement: "not-confirmed", retry: "unavailable",
  review: null, plan: {fingerprint: "a".repeat(64), step: 1}});

test("observations remain detached and inert, with cleanup separate from task success", () => {
  const input = {...card(), state: "succeeded" as const, percent: 100, canStop: false,
    review: {verification: "recorded-at-completion" as const, facts: [{label: "epochs" as const, value: 2}]}};
  const result = readAssistantOwnedTask(input); assert.ok(result);
  input.review.facts[0].value = 99;
  assert.equal(result.review?.facts[0].value, 2); assert.equal(result.settlement, "not-confirmed");
  assert.equal(result.retry, "unavailable"); assert(Object.isFrozen(result)); assert(Object.isFrozen(result.plan));
  assert(Object.isFrozen(result.review?.facts)); assert(Object.isFrozen(result.review?.facts[0]));
});

test("a task placeholder keeps the exact selection and removes previous task observations", () => {
  const input = {...card(), state: "failed" as const, settlement: "confirmed" as const, canStop: false,
    retry: "new-plan-required" as const, progress: {kind: "training" as const, epoch: 1, totalEpochs: 2, batch: 3, totalBatches: 4},
    review: {verification: "recorded-at-completion" as const, facts: [{label: "epochs" as const, value: 1}]}};
  const filtered = withoutAssistantTaskObservation(input);
  assert.deepEqual(filtered, {id: input.id, revision: input.revision, family: input.family, plan: input.plan,
    state: "unavailable", percent: null, sourceStatus: "unavailable", canStop: false, stopState: "not-requested",
    settlement: "not-confirmed", retry: "unavailable", review: null});
  assert.deepEqual(readAssistantOwnedTask(filtered), filtered);
  assert.notEqual(filtered.plan, input.plan);
  const uncertain = withoutAssistantTaskObservation({...input, sourceStatus: "unconfirmed", stopState: "unconfirmed"});
  assert.equal(uncertain.sourceStatus, "unconfirmed");
  assert.equal(uncertain.stopState, "unconfirmed");
});

test("Stop and preparing a retry require coherent original-source observations", () => {
  const input = card(); assert.ok(readAssistantOwnedTask(input));
  for (const patch of [{sourceStatus: "unavailable"}, {state: "unconfirmed"}, {settlement: "confirmed"},
    {stopState: "requested"}, {family: "context"}, {retry: "new-plan-required"}]) {
    assert.equal(readAssistantOwnedTask({...input, ...patch}), undefined);
  }
  const failed = {...input, state: "failed", canStop: false, settlement: "confirmed", retry: "new-plan-required"};
  assert.ok(readAssistantOwnedTask(failed));
  for (const patch of [{settlement: "not-confirmed"}, {sourceStatus: "unconfirmed"}, {state: "running"}, {state: "succeeded"}]) {
    assert.equal(readAssistantOwnedTask({...failed, ...patch}), undefined);
  }
});

test("image task observations use existing bounded task and Stop rules", () => {
  const input = {...card(), family: "model-image"}; assert.ok(readAssistantOwnedTask(input));
  for (const patch of [{settlement: "confirmed"}, {sourceStatus: "unavailable"}, {state: "succeeded"},
    {path: "private"}, {family: "unrecognized-image"}]) assert.equal(readAssistantOwnedTask({...input, ...patch}), undefined);
  assert.ok(readAssistantOwnedTask({...input, state: "review-required", canStop: false, percent: 100,
    review: {verification: "current-observation", facts: [{label: "files", value: 1}, {label: "bytes", value: 123}]}}));
});

test("task metadata refuses unknown, private, active, oversized and nonfinite values", () => {
  const input = card(); let reads = 0;
  for (const patch of [{path: "private"}, {toolName: "aisb_run_approved_build_step"}, {percent: NaN}, {percent: 101},
    {revision: 0}, {id: "untrusted"}, {plan: {fingerprint: "a".repeat(64), step: 9}}, {review: undefined},
    {review: {verification: "recorded-at-completion", facts: [{label: "raw-error", value: 1}]}},
    {review: {verification: "recorded-at-completion", facts: [{label: "bytes", value: 1}, {label: "bytes", value: 2}]}},
    {review: {verification: "recorded-at-completion", facts: [{label: "epochs", value: -1}]}}]) {
    assert.equal(readAssistantOwnedTask({...input, ...patch}), undefined);
  }
  const active = {...input}; Object.defineProperty(active, "state", {enumerable: true, get() {reads++; return "running";}});
  assert.equal(readAssistantOwnedTask(active), undefined); assert.equal(reads, 0);
  assert.equal(readAssistantOwnedTask({...input, family: "conversation"}), undefined);
  const {plan: _plan, ...conversation} = {...input, family: "conversation", canStop: false, stopState: "not-supported"};
  assert.ok(readAssistantOwnedTask(conversation));
});

test("bounded task lists reject duplicates, sparse arrays, getters and hidden properties", () => {
  assert.deepEqual(readAssistantOwnedTasks([]), []);
  assert.equal(readAssistantOwnedTasks(Array.from({length: ASSISTANT_OWNED_TASK_LIMIT}, card))?.length, ASSISTANT_OWNED_TASK_LIMIT);
  assert.equal(readAssistantOwnedTasks(Array.from({length: ASSISTANT_OWNED_TASK_LIMIT + 1}, card)), undefined);
  const original = card(); assert.equal(readAssistantOwnedTasks([original, original]), undefined);
  assert.equal(readAssistantOwnedTasks(new Array(1)), undefined);
  const active = [original]; let reads = 0;
  Object.defineProperty(active, "0", {enumerable: true, get() {reads++; return original;}});
  assert.equal(readAssistantOwnedTasks(active), undefined); assert.equal(reads, 0);
  const decorated = [original]; Object.defineProperty(decorated, "private", {value: true});
  assert.equal(readAssistantOwnedTasks(decorated), undefined);
});

test("a finite task selection accepts no executor, tool arguments, retry or arbitrary locator", () => {
  const selection = {taskId: randomUUID(), expectedTaskRevision: 1, action: "stop"};
  assert.deepEqual(readAssistantTaskControl(selection), selection);
  for (const patch of [{action: "retry"}, {action: "review"}, {expectedTaskRevision: 0}, {taskId: "guessed"},
    {name: "aisb_model_workflow"}, {argumentsJson: "{}"}, {workspaceId: "other"}]) {
    assert.equal(readAssistantTaskControl({...selection, ...patch}), undefined);
  }
});

test("reported training and check progress stays bounded and separate from quality or cleanup", () => {
  const input = card();
  const training = {kind: "training", epoch: 1, totalEpochs: 2, batch: 3, totalBatches: 8};
  assert.deepEqual(readAssistantOwnedTask({...input, progress: training})?.progress, training);
  assert.ok(readAssistantOwnedTask({...input, progress: {...training, epoch: null, batch: null}}));
  for (const progress of [{...training, epoch: 3}, {...training, batch: 9}, {...training, totalBatches: 0},
    {...training, epoch: NaN}, {...training, accuracy: 1}]) {
    assert.equal(readAssistantOwnedTask({...input, progress}), undefined);
  }
  const checks = {...input, family: "system-test", progress: {kind: "checks", completedCases: 3, totalCases: 8}};
  assert.ok(readAssistantOwnedTask(checks));
  assert.equal(readAssistantOwnedTask({...checks, progress: {...checks.progress, completedCases: 9}}), undefined);
  assert.equal(readAssistantOwnedTask({...input, progress: checks.progress}), undefined);
  assert.equal(readAssistantOwnedTask(checks)?.settlement, "not-confirmed");
});

test("the shared API/IPC envelope correlates the exact original task and revision", () => {
  const hostIncarnationId = randomUUID(); assert(isHeadlessHostIncarnationId(hostIncarnationId));
  const workspaceId = createWorkspaceId("owned-tasks"), task = card();
  const request = createFrontierAssistantRequest({version, kind: "task", workspaceId, sessionId: randomUUID(),
    control: {taskId: task.id, expectedTaskRevision: task.revision, action: "read"}}, randomUUID());
  const value = {version, workspaceId, hostIncarnationId, sessionId: request.payload.kind === "task" ? request.payload.sessionId : "",
    provider: "openai", modelId: "synthetic", revision: 3, phase: "closed", tasks: [task]};
  assert.ok(createFrontierAssistantSuccess(request, value).ok);
  for (const tasks of [undefined, [], [{...task, id: randomUUID()}], [{...task, revision: 0}]]) {
    assert.equal(readFrontierAssistantView({...value, tasks}, request), undefined);
  }
  assert.equal(readFrontierAssistantView({...value, workspaceId: createWorkspaceId("other")}, request), undefined);
});
