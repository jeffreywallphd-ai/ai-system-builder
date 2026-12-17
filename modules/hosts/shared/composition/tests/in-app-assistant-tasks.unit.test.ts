import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test} from "node:test";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_SYSTEM_TEST_PROFILE} from "../../../../contracts/headless";
import {captureInAppAssistantTask, composeInAppAssistantTasks, inAppTaskRecipe, readInAppTaskObservation} from "../composeInAppAssistantTasks";
import type {HeadlessToolCallOutcome} from "../../../../application/ports/headless-tools";
import type {HeadlessAutomationInvocation} from "../../../../application/ports/headless-automation";

function fixture(operation = "models.download") {
  const step = {hostIncarnationId: randomUUID(), workspaceId: createWorkspaceId("app-owned-task"),
    fingerprint: "a".repeat(64), approvalRevision: 3, step: 1};
  const nativeId = randomUUID();
  const request = {version, operation: "plan.run-step", input: step, transient: {contextQuery: "Do not retain this private question."}};
  const result = {ok: true, value: {kind: "started", operation, fingerprint: step.fingerprint,
    approvalRevision: step.approvalRevision, step: step.step, expiresAt: 1800000000000,
    reference: operation === "systems.request-build" ? {workspaceId: step.workspaceId, systemId: randomUUID(), revisionId: randomUUID(), buildId: nativeId} :
      {workspaceId: step.workspaceId, taskId: nativeId}}};
  const task = captureInAppAssistantTask(randomUUID(), request, result); assert.ok(task);
  return {task, request, result, step, nativeId};
}

for (const operation of ["models.download", "models.train", "models.generate-image", "data.prepare-local-dataset", "context.generate-pack",
  "context.generate-rag", "context.query", "systems.request-build", "systems.test-build"]) {
  test(`${operation}: the actual Root ACK supplies identity, not execution or completion authority`, () => {
    const f = fixture(operation);
    assert.equal(f.task.identity.nativeId, f.nativeId); assert.notEqual(f.task.initial.id, f.nativeId);
    assert.equal(f.task.initial.state, "accepted"); assert.equal(f.task.initial.settlement, "not-confirmed");
    assert.equal(f.task.initial.retry, "unavailable"); assert.equal(f.task.initial.review, null);
    assert(!JSON.stringify(f.task).includes("private question"));
    assert(Object.isFrozen(f.task)); assert(Object.isFrozen(f.task.identity)); assert(Object.isFrozen(f.task.initial));
    assert.ok(inAppTaskRecipe(f.task, "read"));
    const stop = inAppTaskRecipe(f.task, "stop");
    assert.equal(!!stop, ["models.download", "models.train", "models.generate-image", "systems.request-build", "systems.test-build"].includes(operation));
    if (stop) assert(!stop.root.operation.includes("run-step"), "A cancellation recipe cannot become a fresh approved Start.");
  });
}

test("replayed, foreign, contradictory, active and model-authored ACKs cannot select an original task", () => {
  const f = fixture(); let hooks = 0;
  for (const patch of [{kind: "replayed"}, {fingerprint: "b".repeat(64)}, {step: 2}, {approvalRevision: 4},
    {reference: {...f.result.value.reference, workspaceId: createWorkspaceId("foreign")}},
    {reference: {...f.result.value.reference, path: "private"}}]) {
    assert.equal(captureInAppAssistantTask(randomUUID(), f.request, {...f.result, value: {...f.result.value, ...patch}}), undefined);
  }
  assert.equal(captureInAppAssistantTask(randomUUID(), f.request, JSON.stringify(f.result)), undefined);
  assert.equal(captureInAppAssistantTask(randomUUID(), f.request, {...f.result, code: "headless.forbidden"}), undefined);
  const active = new Proxy(f.result, {getPrototypeOf() {hooks++; throw new Error("Private detail.");}});
  assert.equal(captureInAppAssistantTask(randomUUID(), f.request, active), undefined);
  assert.equal(hooks, 0);
});

test("image task recipes retain the exact original job, separate review and bounded Stop", () => {
  const f = fixture("models.generate-image");
  assert.equal(f.task.initial.family, "model-image"); assert.equal(f.task.initial.canStop, true);
  assert.equal(f.task.initial.settlement, "not-confirmed");
  assert.deepEqual(inAppTaskRecipe(f.task, "read")?.root, {version, operation: "models.image-task", input: {
    hostIncarnationId: f.step.hostIncarnationId, workspaceId: f.step.workspaceId, taskId: f.nativeId}});
  assert.deepEqual(JSON.parse(inAppTaskRecipe(f.task, "review")!.tool.argumentsJson), {hostIncarnationId: f.step.hostIncarnationId,
    workspaceId: f.step.workspaceId, selection: {kind: "image-outputs", taskId: f.nativeId}});
  const stop = inAppTaskRecipe(f.task, "stop"); assert.ok(stop); assert.equal(stop.root.operation, "models.cancel-image");
  assert.deepEqual(JSON.parse(stop.tool.argumentsJson), {...f.step, cancelImageTaskId: f.nativeId});
  assert.ok(!JSON.stringify(f.task).includes("private question"));
});

test("image observations correlate exact results without granting import or native cleanup", () => {
  const f = fixture("models.generate-image"), value = {workspaceId: f.step.workspaceId, taskId: f.nativeId,
    status: "running", progress: {percent: 25}};
  const outcome = (operation: string, value: unknown): HeadlessToolCallOutcome => ({kind: "reply", isError: false,
    resultJson: JSON.stringify({ok: true, operation, value})});
  assert.deepEqual(readInAppTaskObservation(f.task, outcome("models.image-task", value), "read"), {state: "running", percent: 25});
  assert.equal(readInAppTaskObservation(f.task, outcome("models.image-task", {...value, taskId: randomUUID()}), "read"), undefined);
  const reviewed = readInAppTaskObservation(f.task, outcome("models.review-images", {workspaceId: f.step.workspaceId, taskId: f.nativeId,
    reviewDigest: "sha256:" + "b".repeat(64), importApprovalRequired: true,
    images: [{index: 0, mediaType: "image/png", width: 64, height: 64, byteLength: 123, sha256: "c".repeat(64)}]}), "review");
  assert.deepEqual(reviewed, {state: "review-required", percent: 100, review: {verification: "current-observation",
    facts: [{label: "files", value: 1}, {label: "bytes", value: 123}]}});
  assert.equal(f.task.initial.settlement, "not-confirmed"); assert.equal(f.task.initial.retry, "unavailable");
});

test("finite model recipes select the captured plan step and never a guessed native task or new model", () => {
  const download = fixture(), training = fixture("models.train");
  assert.equal(inAppTaskRecipe(download.task, "read")?.tool.name, "aisb_model_workflow");
  assert.deepEqual(JSON.parse(inAppTaskRecipe(training.task, "read")!.tool.argumentsJson).selection,
    {kind: "training-task", task: {kind: "plan-step", fingerprint: training.step.fingerprint, step: 1}});
  assert.equal(inAppTaskRecipe(training.task, "stop")?.root.operation, "models.cancel-training");
  assert.equal(inAppTaskRecipe(training.task, "review")?.root.operation, "models.review-training");
  assert.equal(inAppTaskRecipe(download.task, "review")?.root.operation, "models.review-download");
});

test("download observations correlate the exact native task without claiming Save or cleanup", () => {
  const f = fixture();
  const value = {workspaceId: f.step.workspaceId, taskId: f.nativeId, plan: {fingerprint: f.step.fingerprint, step: 1},
    state: "running", percent: 55, registration: "requires-separate-approval", runtimeReadiness: "not-checked"};
  const reply = (change = {}) => ({kind: "reply" as const, isError: false,
    resultJson: JSON.stringify({ok: true, operation: "models.task", value: {...value, ...change}})});
  assert.deepEqual(readInAppTaskObservation(f.task, reply(), "read"), {state: "running", percent: 55});
  for (const change of [{workspaceId: createWorkspaceId("foreign")}, {taskId: randomUUID()}, {percent: 101},
    {plan: {fingerprint: "b".repeat(64), step: 1}}, {path: "private"}]) {
    assert.equal(readInAppTaskObservation(f.task, reply(change), "read"), undefined);
  }
  assert.equal(readInAppTaskObservation(f.task, {kind: "unconfirmed", code: "headless.unavailable"}, "read"), undefined);
  assert.equal(readInAppTaskObservation(f.task, {...reply(), resultJson: "x".repeat(256 * 1024 + 1)}, "read"), undefined);
  for (const patch of [{code: "headless.forbidden"}, {operation: "models.review-download"}, {ok: false}, {private: "not public"}]) {
    assert.equal(readInAppTaskObservation(f.task, {...reply(), resultJson: JSON.stringify({ok: true, operation: "models.task", value, ...patch})}, "read"), undefined);
  }
  assert.equal(f.task.initial.settlement, "not-confirmed");
});

test("completion review projects only recorded numeric facts, never readiness or source contents", () => {
  const f = fixture();
  const value = {workspaceId: f.step.workspaceId, taskId: f.nativeId, plan: {fingerprint: f.step.fingerprint, step: 1},
    modelId: "synthetic/model", revision: "a".repeat(40), manifestDigest: "sha256:" + "b".repeat(64), format: "transformers-safetensors",
    license: {kind: "unknown"}, selectedFileCount: 3, totalBytes: 1024, fromCache: false,
    selectedFilesVerification: "verified-at-completion", registration: "requires-separate-approval", runtimeReadiness: "not-checked"};
  const result = readInAppTaskObservation(f.task, {kind: "reply", isError: false,
    resultJson: JSON.stringify({ok: true, operation: "models.review-download", value})}, "review");
  assert.ok(result); assert.equal(result.review?.verification, "recorded-at-completion");
  assert.deepEqual(result.review?.facts, [{label: "files", value: 3}, {label: "bytes", value: 1024}]);
  assert(!JSON.stringify(result).includes("synthetic/model"));
  assert.equal(readInAppTaskObservation(f.task, {kind: "reply", isError: false,
    resultJson: JSON.stringify({ok: true, operation: "models.review-download", value: {...value, license: {status: "unknown"}}})}, "review"), undefined);
});

test("training projects real bounded epochs/batches without making an accuracy or cleanup claim", () => {
  const f = fixture("models.train"), value = {workspaceId: f.step.workspaceId, taskId: f.nativeId,
    plan: {fingerprint: f.step.fingerprint, step: 1}, state: "running", percent: 50,
    progress: {epoch: 1, totalEpochs: 2, batch: 2, totalBatches: 4}, resultReview: "not-ready",
    registration: "requires-separate-approval", runtimeReadiness: "not-checked", outputQuality: "not-evaluated"};
  const reply = {kind: "reply" as const, isError: false, resultJson: JSON.stringify({ok: true, operation: "models.training-task", value})};
  assert.deepEqual(readInAppTaskObservation(f.task, reply, "read"), {state: "running", percent: 50, progress: {kind: "training", ...value.progress}});
  assert.equal(readInAppTaskObservation(f.task, {...reply, resultJson: JSON.stringify({ok: true, operation: "models.task", value})}, "read"), undefined);
});

test("Context and Dataset review expose numeric summaries and retain explicit Save requirements", () => {
  const context = fixture("context.generate-rag"), data = fixture("data.prepare-local-dataset");
  const reply = (operation: string, value: object): HeadlessToolCallOutcome => ({kind: "reply", isError: false,
    resultJson: JSON.stringify({ok: true, operation, value})});
  assert.deepEqual(readInAppTaskObservation(context.task, reply("context.task", {taskId: context.nativeId, state: "review-required",
    review: {kind: "rag-database", reportFingerprint: "a".repeat(64), sourceCount: 2, chunkCount: 5, sizeBytes: 500, requiresExplicitSave: true}}), "read"),
    {state: "review-required", percent: null, review: {verification: "recorded-at-completion", facts: [
      {label: "sources", value: 2}, {label: "chunks", value: 5}, {label: "bytes", value: 500}]}});
  assert.deepEqual(readInAppTaskObservation(data.task, reply("data.dataset-task-status", {taskId: data.nativeId, state: "running"}), "read"),
    {state: "running", percent: null});
  assert.deepEqual(readInAppTaskObservation(data.task, reply("data.dataset-task-review", {taskId: data.nativeId, state: "review-required",
    review: {taskId: data.nativeId, reportFingerprint: "a".repeat(64), policyFingerprint: "sha256:" + "b".repeat(64), status: "needs-attention",
      counts: {inputRows: 2, acceptedRows: 1, quarantinedRows: 1}, reasonCounts: {"schema-invalid": 1},
      splits: {trainRows: 1, validationRows: 0, testRows: 0}, approvalAllowed: true, saveAvailable: true}}), "review"),
    {state: "review-required", percent: null, review: {verification: "recorded-at-completion", facts: [
      {label: "accepted-rows", value: 1}, {label: "quarantined-rows", value: 1}]}});
});

function systemTestStatus(f: ReturnType<typeof fixture>, cancellationRequested = false) {
  return {hostIncarnationId: f.step.hostIncarnationId, taskId: f.nativeId, fingerprint: f.step.fingerprint, approvalRevision: 3, step: 1,
    source: {workspaceId: f.step.workspaceId, systemId: "system.fixture", revisionId: "revision.fixture", buildId: "build.fixture",
      lockDigest: "sha256:" + "a".repeat(64), manifestDigest: "sha256:" + "b".repeat(64), entityType: "service-request"},
    profileId: HEADLESS_SYSTEM_TEST_PROFILE.id, state: "running", cancellationRequested, cleanup: "pending",
    progress: {phase: "running-cases", completedCases: 2, totalCases: 8}, report: null, evidence: null, diagnostic: null};
}

test("System test status retains its existing closed two-key envelope and exact original approval", () => {
  const f = fixture("systems.test-build"), value = systemTestStatus(f);
  const reply = (row: object): HeadlessToolCallOutcome => ({kind: "reply", isError: false, resultJson: JSON.stringify(row)});
  const observed = readInAppTaskObservation(f.task, reply({ok: true, value}), "read");
  assert.deepEqual(observed, {state: "running", percent: 25, progress: {kind: "checks", completedCases: 2, totalCases: 8}, review: null});
  assert.equal(readInAppTaskObservation(f.task, reply({ok: true, value, code: "headless.forbidden"}), "read"), undefined);
  assert.equal(readInAppTaskObservation(f.task, reply({ok: true, value, operation: "models.task"}), "read"), undefined);
  assert.equal(readInAppTaskObservation(f.task, reply({ok: true, value: {...value, approvalRevision: 4}}), "read"), undefined);
});

test("System build metadata selects the acknowledged build without granting another build or publication", () => {
  const f = fixture("systems.request-build"), value = {workspaceId: f.step.workspaceId, systemId: "system.fixture", revisionId: "revision.fixture",
    kind: "build", buildId: f.nativeId, effects: "none", executionReadiness: "not-checked", resources: [], buildStatus: "succeeded",
    buildRevision: 2, assurance: "repeatable", cancellationRequested: false, lockDigest: "sha256:" + "a".repeat(64), outputCount: 1, evidenceCount: 0};
  const reply = {kind: "reply" as const, isError: false, resultJson: JSON.stringify({ok: true, operation: "systems.lifecycle-inputs", value})};
  assert.deepEqual(readInAppTaskObservation(f.task, reply, "read"), {state: "succeeded", percent: null});
});

test("an approved conversation binds its original saved turn and run, without retaining its text", () => {
  const hostIncarnationId = randomUUID(), workspaceId = createWorkspaceId("chat.original-turn");
  const task = captureInAppAssistantTask(randomUUID(), {version, operation: "conversation.send-approved-turn", input: {hostIncarnationId, workspaceId,
    planId: "plan.one", planRevision: "revision.one", sessionId: "session.one", snapshotRevision: "snapshot.one", key: randomUUID(), text: "Synthetic private question."}},
    {ok: true, value: {turnId: "turn.one", runId: "run.one"}});
  assert.ok(task); assert.equal(task.initial.canStop, false); assert.equal(task.initial.stopState, "not-supported");
  assert(!JSON.stringify(task).includes("Synthetic private question"));
  const raw = {ok: true, operation: "conversation-tasks.read", value: {sessionId: "session.one", turnId: "turn.one",
    turnStatus: "succeeded", run: {runId: "run.one", status: "succeeded"}}};
  const reply = (row: object): HeadlessToolCallOutcome => ({kind: "reply", isError: false, resultJson: JSON.stringify(row)});
  assert.deepEqual(readInAppTaskObservation(task, reply(raw), "read"), {state: "succeeded", percent: null});
  assert.equal(readInAppTaskObservation(task, reply({...raw, value: {...raw.value, run: {runId: "run.other", status: "succeeded"}}}), "read"), undefined);
});

function tracked() {
  const f = fixture(), state = {current: true, native: false, calls: 0, preparations: 0, reads: 0, state: "running", percent: 40};
  const reply = (): HeadlessToolCallOutcome => ({kind: "reply", isError: false, resultJson: JSON.stringify({ok: true, operation: "models.task",
    value: {workspaceId: f.step.workspaceId, taskId: f.nativeId, plan: {fingerprint: f.step.fingerprint, step: 1},
      state: state.state, percent: state.percent, registration: "requires-separate-approval", runtimeReadiness: "not-checked"}})});
  let held: () => Promise<HeadlessToolCallOutcome> = async () => reply();
  let fresh: () => HeadlessAutomationInvocation<HeadlessToolCallOutcome> | undefined = () => ({
    async invoke() {state.reads++; return reply();}, async isSettled() {return true;}});
  const tracker = composeInAppAssistantTasks({isCurrent: () => state.current, async observeNative() {return state.native;},
    async invokeHeld() {state.calls++; return held();}, prepareHistory() {state.preparations++; return fresh();}});
  tracker.capture(randomUUID(), f.request, f.result);
  const active = {signal: new AbortController().signal, isCurrent: () => state.current};
  return {...f, tracker, state, active, reply,
    held: (value: typeof held) => {held = value;}, fresh: (value: typeof fresh) => {fresh = value;}};
}

test("owned task controls select issued IDs and revisions; status never proves cleanup", async () => {
  const f = tracked(), result = await f.tracker.readTasks(f.active); assert.equal(result.kind, "observed");
  if (result.kind !== "observed") return;
  const card = result.tasks[0]; assert.equal(card.percent, 40); assert.equal(card.canStop, true);
  assert.equal(card.settlement, "not-confirmed"); assert.equal(card.retry, "unavailable");
  const calls = f.state.calls;
  for (const selection of [{taskId: randomUUID(), expectedTaskRevision: card.revision, action: "stop" as const},
    {taskId: card.id, expectedTaskRevision: card.revision + 1, action: "stop" as const}])
    assert.equal((await f.tracker.controlTask(selection, f.active)).kind, "not-dispatched");
  assert.equal(f.state.calls, calls); assert.equal(f.state.preparations, 0);
  f.state.state = "succeeded"; f.state.percent = 100;
  const completed = await f.tracker.readTasks(f.active); assert.equal(completed.kind, "observed");
  if (completed.kind === "observed") {assert.equal(completed.tasks[0].settlement, "not-confirmed"); assert.equal(completed.tasks[0].retry, "unavailable");}
  assert.equal(await f.tracker.observeOriginalSettlement(), false);
});

test("checking one owned task cannot publish another task's cached progress", async () => {
  const first = fixture(), second = {...first.step, fingerprint: "b".repeat(64)};
  const secondId = randomUUID();
  let allowSecond = true;
  const originalReads: string[] = [];
  const tracker = composeInAppAssistantTasks({isCurrent: () => true, async observeNative() {return false;},
    async invokeHeld(task, recipe) {
      assert.equal(recipe.root.operation, "models.task");
      assert.equal(task.identity.kind, "plan");
      const other = task.identity.nativeId === secondId;
      originalReads.push(task.identity.nativeId);
      if (other && !allowSecond) return {kind: "reply", isError: true, resultJson: JSON.stringify({ok: false, code: "headless.forbidden"})};
      return {kind: "reply", isError: false, resultJson: JSON.stringify({ok: true, operation: "models.task", value: {
        workspaceId: first.step.workspaceId, taskId: task.identity.nativeId, state: "running", percent: other ? 76 : 25,
        plan: {fingerprint: task.identity.step.fingerprint, step: 1}, registration: "requires-separate-approval", runtimeReadiness: "not-checked",
      }})};
    },
  });
  tracker.capture(randomUUID(), first.request, first.result);
  tracker.capture(randomUUID(), {...first.request, input: second}, {...first.result,
    value: {...first.result.value, fingerprint: second.fingerprint, reference: {workspaceId: second.workspaceId, taskId: secondId}}});
  const active = {signal: new AbortController().signal, isCurrent: () => true};
  const before = await tracker.readTasks(active); assert.equal(before.kind, "observed");
  const [one, two] = before.tasks;
  assert.deepEqual([one.percent, two.percent], [25, 76]);
  allowSecond = false;
  const selected = await tracker.controlTask({taskId: one.id, expectedTaskRevision: one.revision, action: "read"}, active);
  assert.equal(selected.kind, "observed");
  assert.deepEqual(originalReads, [first.nativeId, secondId, first.nativeId]);
  assert.equal(selected.tasks[0].percent, 25);
  const placeholder = selected.tasks[1];
  assert.deepEqual([placeholder.id, placeholder.revision, placeholder.sourceStatus, placeholder.percent, placeholder.canStop],
    [two.id, two.revision, "unavailable", null, false]);
  const denied = await tracker.controlTask({taskId: two.id, expectedTaskRevision: two.revision, action: "read"}, active);
  assert.equal(denied.kind, "observed");
  assert.equal(denied.tasks[1].percent, null);
  assert.equal(denied.tasks[1].review, null);
  assert.equal(denied.tasks[1].sourceStatus, "unavailable");
  assert.equal(denied.tasks[0].percent, null);
  allowSecond = true;
  const recovered = await tracker.readTasks(active); assert.equal(recovered.kind, "observed");
  assert.deepEqual(recovered.tasks.map(row => row.percent), [25, 76]);
});

test("an unknown Stop is sticky and cannot be replayed by another click or status read", async () => {
  const f = tracked(), read = await f.tracker.readTasks(f.active); assert.equal(read.kind, "observed");
  if (read.kind !== "observed") return;
  f.held(async () => ({kind: "unconfirmed", code: "headless.unavailable"}));
  const card = read.tasks[0];
  assert.equal((await f.tracker.controlTask({taskId: card.id, expectedTaskRevision: card.revision, action: "stop"}, f.active)).kind, "unconfirmed");
  f.held(async () => f.reply());
  const next = await f.tracker.readTasks(f.active); assert.equal(next.kind, "observed");
  if (next.kind !== "observed") return;
  assert.equal(next.tasks[0].stopState, "unconfirmed"); assert.equal(next.tasks[0].canStop, false);
  const calls = f.state.calls;
  assert.equal((await f.tracker.controlTask({taskId: card.id, expectedTaskRevision: next.tasks[0].revision, action: "stop"}, f.active)).kind, "not-dispatched");
  assert.equal(f.state.calls, calls); assert.equal(f.state.preparations, 0);
});

test("a contradictory cancellation envelope is never a confirmed Stop acknowledgment", async () => {
  const f = tracked(), read = await f.tracker.readTasks(f.active); assert.equal(read.kind, "observed");
  if (read.kind !== "observed") return;
  const task = read.tasks[0];
  f.held(async () => ({kind: "reply", isError: false, resultJson: JSON.stringify({ok: true, operation: "models.cancel-download",
    code: "headless.forbidden", value: {workspaceId: f.step.workspaceId, taskId: f.nativeId, plan: {fingerprint: f.step.fingerprint, step: 1},
      state: "running", percent: 40, cancellationAccepted: true, registration: "requires-separate-approval", runtimeReadiness: "not-checked"}})}));
  assert.equal((await f.tracker.controlTask({taskId: task.id, expectedTaskRevision: task.revision, action: "stop"}, f.active)).kind, "unconfirmed");
  f.held(async () => f.reply()); const next = await f.tracker.readTasks(f.active); assert.equal(next.kind, "observed");
  if (next.kind === "observed") {assert.equal(next.tasks[0].stopState, "unconfirmed"); assert.equal(next.tasks[0].canStop, false);}
});

test("a confirmed Stop request still waits for original native completion", async () => {
  const f = tracked(), first = await f.tracker.readTasks(f.active); assert.equal(first.kind, "observed");
  if (first.kind !== "observed") return;
  const task = first.tasks[0];
  f.held(async () => ({kind: "reply", isError: false, resultJson: JSON.stringify({ok: true, operation: "models.cancel-download",
    value: {workspaceId: f.step.workspaceId, taskId: f.nativeId, plan: {fingerprint: f.step.fingerprint, step: 1},
      state: "running", percent: 40, cancellationAccepted: true, registration: "requires-separate-approval", runtimeReadiness: "not-checked"}})}));
  const result = await f.tracker.controlTask({taskId: task.id, expectedTaskRevision: task.revision, action: "stop"}, f.active);
  assert.equal(result.kind, "observed");
  if (result.kind === "observed") {assert.equal(result.tasks[0].stopState, "requested"); assert.equal(result.tasks[0].canStop, false);
    assert.equal(result.tasks[0].settlement, "not-confirmed"); assert.equal(result.tasks[0].retry, "unavailable");}
  assert.equal(await f.tracker.observeOriginalSettlement(), false); assert.equal(f.state.preparations, 0);
});

test("System Test Stop replaces earlier progress with the original acknowledgement", async () => {
  const f = fixture("systems.test-build");
  const tracker = composeInAppAssistantTasks({isCurrent: () => true, async observeNative() {return false;},
    async invokeHeld(_task, recipe) {
      const stopping = recipe.root.operation === "systems.cancel-test";
      return {kind: "reply", isError: false, resultJson: JSON.stringify({ok: true, value: systemTestStatus(f, stopping)})};
    },
  });
  tracker.capture(randomUUID(), f.request, f.result);
  const active = {signal: new AbortController().signal, isCurrent: () => true};
  const before = await tracker.readTasks(active); assert.equal(before.kind, "observed");
  const [card] = before.tasks;
  assert.deepEqual(card.progress, {kind: "checks", completedCases: 2, totalCases: 8});
  const stopped = await tracker.controlTask({taskId: card.id, expectedTaskRevision: card.revision, action: "stop"}, active);
  assert.equal(stopped.kind, "observed");
  assert.equal(stopped.tasks[0].stopState, "requested");
  assert.equal(stopped.tasks[0].percent, null);
  assert.equal(stopped.tasks[0].progress, undefined);
  assert.equal(stopped.tasks[0].settlement, "not-confirmed");
  assert.equal(stopped.tasks[0].canStop, false);
});

test("fresh history requires positive original retirement; returned metadata alone cannot release its IO", async () => {
  const f = tracked(); f.held(async () => ({kind: "not-dispatched", code: "headless.unavailable"}));
  await f.tracker.readTasks(f.active); assert.equal(f.state.preparations, 0);
  f.state.native = true; let settled = false;
  f.fresh(() => ({async invoke() {f.state.reads++; return f.reply();}, async isSettled() {return settled;}}));
  const pending = await f.tracker.readTasks(f.active); assert.equal(pending.kind, "observed");
  if (pending.kind === "observed") {assert.equal(pending.tasks[0].sourceStatus, "unconfirmed"); assert.equal(pending.tasks[0].review, null);
    assert.equal(pending.tasks[0].retry, "unavailable");}
  assert.equal(f.state.preparations, 1); assert.equal(f.state.reads, 1); assert.equal(f.tracker.hasPendingIO(), true);
  assert.equal(await f.tracker.observeOriginalSettlement(), false);
  f.state.current = false;
  assert.equal(await f.tracker.observeOriginalSettlement(), false);
  settled = true;
  assert.equal(await f.tracker.observeOriginalSettlement(), true, "Physical IO can close after business withdrawal.");
  assert.equal(f.tracker.hasPendingIO(), false);
});

test("held task reads serialize reentry and suppress results after caller withdrawal", async () => {
  const f = tracked(); let finish!: (value: HeadlessToolCallOutcome) => void;
  f.held(() => new Promise(resolve => {finish = resolve;}));
  const first = f.tracker.readTasks(f.active);
  for (let i = 0; i < 20 && !finish; i++) await new Promise(resolve => setImmediate(resolve));
  assert.ok(finish); assert.equal(f.tracker.hasPendingIO(), true);
  assert.equal((await f.tracker.readTasks(f.active)).kind, "not-dispatched");
  assert.equal(await f.tracker.observeOriginalSettlement(), false);
  f.state.current = false; finish(f.reply());
  assert.equal((await first).kind, "unconfirmed"); assert.equal(f.state.calls, 1); assert.equal(f.state.preparations, 0);
});

test("historical read methods cannot be substituted to invent settlement", async () => {
  const f = tracked(); f.state.native = true; f.held(async () => ({kind: "not-dispatched", code: "headless.unavailable"}));
  const original = {async invoke() {return f.reply();}, async isSettled() {return false;}};
  f.fresh(() => original);
  const pending = await f.tracker.readTasks(f.active); assert.equal(pending.kind, "observed");
  if (pending.kind === "observed") assert.equal(pending.tasks[0].sourceStatus, "unconfirmed");
  original.isSettled = async () => true;
  assert.equal(await f.tracker.observeOriginalSettlement(), false); assert.equal(f.tracker.hasPendingIO(), true);
});

test("confirmed failure permits only a new-plan draft; changing the original task invalidates proof", async () => {
  const f = tracked(); f.state.native = true; f.state.state = "failed"; f.state.percent = 20;
  const read = await f.tracker.readTasks(f.active); assert.equal(read.kind, "observed");
  if (read.kind !== "observed") return;
  assert.equal(read.tasks[0].retry, "new-plan-required"); assert.equal(read.tasks[0].canStop, false);
  const second = fixture(); f.tracker.capture(randomUUID(), second.request, second.result);
  // Both fixtures selected the same plan identity but disagree on native ID.
  // A fresh independent plan is handled separately; this collision is refused.
  assert.equal(await f.tracker.observeOriginalSettlement(), false);
});

test("capture capacity is checked before another Root task may start", () => {
  const f = tracked(); assert.equal(f.tracker.canCaptureTask(), true);
  for (let i = 1; i < 32; i++) {
    const fingerprint = i.toString(16).padStart(64, "0");
    f.tracker.capture(randomUUID(), {...f.request, input: {...f.step, fingerprint}},
      {...f.result, value: {...f.result.value, fingerprint, reference: {workspaceId: f.step.workspaceId, taskId: randomUUID()}}});
  }
  assert.equal(f.tracker.canCaptureTask(), false);
  f.state.current = false; assert.equal(f.tracker.canCaptureTask(), false);
});
