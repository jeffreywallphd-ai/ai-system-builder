import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {systemTestExecutionFixture} from "../../../../hosts/shared/composition/tests/headless-system-test-execution.fixture";
import {createStructuredApprovedSystemTestStep} from "../headlessApprovedSystemTestStep";
import {inspectStructuredSystemTestTask, updateStructuredSystemTestTask} from "../createStructuredHeadlessSystemTestTaskStore";
import {readStructuredApprovedPlan} from "../createStructuredHeadlessPlanReviewRepository";
import {hasStructuredHeadlessPriorStepReceipts, prepareStructuredHeadlessPlanStep} from "../createStructuredHeadlessPlanStepOperationStore";

for (const [kind, storage, mode] of [["Desktop", "Core", "whole-plan"], ["Managed", "SQLite", "each-change"]] as const)
test(`${kind}/${storage}/${mode} selects actual original approval and atomically records exact intent without execution`, async t => {
  const f = await systemTestExecutionFixture(t, kind, storage);
  try {
    const pending = {target: f.testTarget, approvalRevision: 1, step: 1};
    assert.equal((await f.owner.read(pending, f.current)).kind, "denied");
    assert.equal((await f.owner.record(pending, f.current)).kind, "denied");
    const query = await f.approve(mode), writes = f.state.writes, resolves = f.counters.resolves;
    const selected = await f.owner.read(query, f.current); assert.equal(selected.kind, "test");
    if (selected.kind !== "test") assert.fail("Original selected test metadata is required.");
    assert.deepEqual(selected.effect.request, f.testRequests[0]); assert.equal(selected.state.kind, "absent");
    const recorded = await f.owner.record(query, f.current); assert.equal(recorded.kind, "new");
    if (!("record" in recorded)) assert.fail("Original intent required.");
    assert.equal(recorded.record.task.state, "queued"); assert.equal(recorded.record.task.cleanup, "not-allocated");
    const previousValidations = f.counters.validations;
    const replay = await f.owner.record(query, f.current); assert.equal(replay.kind, "recorded");
    if (!("record" in replay)) assert.fail("Original recorded intent required.");
    assert.equal(replay.record.task.taskId, recorded.record.task.taskId); assert.equal(f.counters.validations, previousValidations);
    assert.equal(f.state.writes, writes); assert.equal(f.counters.resolves, resolves);
    assert.equal(await prepareStructuredHeadlessPlanStep(f.platform, {...query, isCurrent: f.current}, async () => true, () => f.state.now), undefined);
    const visible = await f.platform.runInOwnedTransaction!(owner => f.owner.readRecorded(owner, query, recorded.record.task.taskId, f.current), () => {});
    assert.ok(visible); assert.equal(visible.record.task.taskId, recorded.record.task.taskId);
    f.state.allowed = false; assert.equal((await f.owner.read(query, f.current)).kind, "denied");
    f.state.current = false; assert.equal((await f.owner.record(query, f.current)).kind, "denied");
  } finally {await f.cleanup();}
});

test("new intent rechecks original successful source and denies stale input without task writes", async t => {
  const f = await systemTestExecutionFixture(t);
  try {
    const query = await f.approve();
    for (const patch of [{fingerprint: "b".repeat(64)}, {hostIncarnationId: randomUUID() as never}])
      assert.equal((await f.owner.record({...query, target: {...query.target, ...patch}}, f.current)).kind, "denied");
    assert.equal((await f.owner.record({...query, request: f.testRequests[0]}, f.current)).kind, "denied");
    await f.sourceRepository.updateBuild({...f.built, status: "failed", revision: f.built.revision + 1}, f.built.revision);
    assert.equal((await f.owner.record(query, f.current)).kind, "denied");
    assert.equal((await f.documents.listDocuments("headless/system/test-tasks")).length, 0);
  } finally {await f.cleanup();}
});

test("expiry/currentness loss during policy waits rolls back original intent and counters", async t => {
  const f = await systemTestExecutionFixture(t);
  try {
    const query = await f.approve();
    f.state.onPolicy = () => {f.state.now += 10000000;};
    assert.equal((await f.owner.record(query, f.current)).kind, "denied");
    for (const namespace of ["headless/system/test-tasks", "headless/system/test-task-index", "headless/system/test-task-counts"])
      assert.equal((await f.documents.listDocuments(namespace)).length, 0);
    f.state.onPolicy = () => {}; f.state.now = 1000; f.state.current = false;
    assert.equal((await f.owner.record(query, f.current)).kind, "denied");
  } finally {await f.cleanup();}
});

test("terminal test metadata orders later approved tests; pending/unknown intent and default authors do not", async t => {
  const f = await systemTestExecutionFixture(t, "Desktop", "Core", 2);
  try {
    const first = await f.approve(), second = {...first, step: 2};
    assert.equal((await f.owner.record(second, f.current)).kind, "denied");
    const recorded = await f.owner.record(first, f.current); assert.equal(recorded.kind, "new");
    if (!("record" in recorded)) assert.fail("Original intent required.");
    assert.equal((await f.owner.record(second, f.current)).kind, "denied");
    await f.platform.runInOwnedTransaction!(async owner => {
      const partition = owner.forOrganization(f.scope.organizationId);
      const changed = await updateStructuredSystemTestTask(partition, recorded.record.effect, recorded.record.task.taskId, 1,
        {state: "failed", diagnostic: "target", progress: {phase: "finished", completedCases: 0, totalCases: 8}}, 1001); assert.ok(changed);
      const approved = await readStructuredApprovedPlan(partition, f.testTarget, first.approvalRevision, 2); assert.ok(approved);
      assert.equal(await hasStructuredHeadlessPriorStepReceipts(partition, f.testTarget, approved, 2, first.approvalRevision, () => 1001, f.current), false);
    }, () => {});
    const next = await f.owner.record(second, f.current); assert.equal(next.kind, "new");
    if (!("record" in next)) assert.fail("Distinct original intent required.");
    assert.notEqual(next.record.task.taskId, recorded.record.task.taskId);
    assert.equal((await inspectStructuredSystemTestTask(f.documents, recorded.record.effect)).kind, "recorded");
  } finally {await f.cleanup();}
});

test("new owner rejects active configuration without evaluating it", async t => {
  const f = await systemTestExecutionFixture(t); let evaluated = 0;
  try {
    const active = Object.defineProperty({}, "authorize", {enumerable: true, get() {evaluated++; throw Error("PRIVATE");}});
    assert.throws(() => createStructuredApprovedSystemTestStep(active as never));
    assert.equal(evaluated, 0);
  } finally {await f.cleanup();}
});
