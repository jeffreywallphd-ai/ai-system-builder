import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import test, {type TestContext} from "node:test";
import {buildAttemptFixture} from "./headless-system-build-attempt.fixture";
import {HEADLESS_CONTRACT_VERSION, HEADLESS_SYSTEM_TEST_CASES, HEADLESS_SYSTEM_TEST_EVIDENCE_MEDIA_TYPE, HEADLESS_SYSTEM_TEST_PROFILE,
  readHeadlessSystemTestPlanRequest} from "../../../../contracts/headless";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE} from "../createStructuredHeadlessOperationStore";
import {captureSystemTestTaskEffect, inspectStructuredSystemTestTask, recordQueuedStructuredSystemTestTask,
  readStructuredOwnedSystemTestTask, readStructuredSystemTestTaskByPlan, updateStructuredSystemTestTask,
  type SystemTestTaskEffect} from "../createStructuredHeadlessSystemTestTaskStore";

const TASKS = "headless/system/test-tasks", INDEX = "headless/system/test-task-index", PLAN = "headless/system/test-task-plan-index", COUNTS = "headless/system/test-task-counts";
async function fixture(t: TestContext, storage: "Core" | "SQLite") {
  const f = await buildAttemptFixture(t, storage), target = f.effect.target;
  const parsed = readHeadlessSystemTestPlanRequest({version: HEADLESS_CONTRACT_VERSION, operation: "systems.test-build", input: {
    hostIncarnationId: target.hostIncarnationId, workspaceId: target.scope.workspaceId, systemId: f.effect.request.input.systemId,
    revisionId: f.effect.request.input.baseRevisionId, buildId: "build.synthetic-record", lockDigest: "sha256:" + "a".repeat(64),
    manifestDigest: "sha256:" + "b".repeat(64), entityType: "service-request", profileId: HEADLESS_SYSTEM_TEST_PROFILE.id, idempotencyKey: randomUUID()}}, target.hostIncarnationId);
  assert.ok(parsed.ok);
  const effect: SystemTestTaskEffect = {target, approvalRevision: 2, step: 1, request: parsed.request};
  const transaction = <T>(body: (owner: typeof f.scoped) => Promise<T>, fence: () => void = () => {}) =>
    f.documents.runInOwnedTransaction!(owner => body(owner.forOrganization(target.scope.organizationId)), fence);
  const queue = () => transaction(owner => recordQueuedStructuredSystemTestTask(owner, effect, 1));
  // Controlled source/report metadata only: these tests run no build, test job,
  // model, artifact writer or approval owner and claim no physical evidence.
  const report = {scope: HEADLESS_SYSTEM_TEST_PROFILE.scope, status: "completed", sourceDigest: parsed.request.input.manifestDigest,
    cases: HEADLESS_SYSTEM_TEST_CASES.map(id => ({id, outcome: "passed"})), counts: {passed: 8, failed: 0, notApplicable: 0},
    allocation: {created: true, disposed: true, records: 0, auditEntries: 0, storedBytes: 0, limitDenials: 0}};
  const evidence = {artifactId: "artifact.synthetic-record", kind: "evidence", digest: "sha256:" + "c".repeat(64), mediaType: HEADLESS_SYSTEM_TEST_EVIDENCE_MEDIA_TYPE, sizeBytes: 1024};
  return {...f, effect, transaction, queue, report, evidence};
}
for (const storage of ["Core", "SQLite"] as const) {
  test(`${storage}: records one exact intent, preserves both indexes and replays metadata without a job`, async t => {
    const f = await fixture(t, storage), [first, second] = await Promise.all([f.queue(), f.queue()]);
    assert.equal(first.kind, "new"); assert.equal(second.kind, "recorded");
    if (!("record" in first) || !("record" in second)) assert.fail("Expected exact recorded intent.");
    assert.deepEqual(first.record, second.record); const taskId = first.record.task.taskId;
    assert.equal(first.record.task.state, "queued"); assert.equal(first.record.task.cleanup, "not-allocated");
    assert.deepEqual(await readStructuredOwnedSystemTestTask(f.scoped, f.effect.target.scope, taskId), first.record);
    assert.deepEqual(await readStructuredSystemTestTaskByPlan(f.scoped, f.effect.target, 1), first.record);
    for (const namespace of [TASKS, INDEX, PLAN, COUNTS]) assert.equal((await f.scoped.listDocuments(namespace)).length, 1);
    assert.equal((await f.scoped.listDocuments<{used: number}>(COUNTS))[0].value.used, 1);
    assert.equal((await inspectStructuredSystemTestTask(f.scoped, {...f.effect, approvalRevision: 3})).kind, "recorded");
    const conflicting = {...f.effect, request: {...f.effect.request, input: {...f.effect.request.input, buildId: "build.foreign" as never}}};
    await assert.rejects(inspectStructuredSystemTestTask(f.scoped, conflicting), /unavailable/);
    const duplicatePlan = {...f.effect, request: {...f.effect.request, input: {...f.effect.request.input, idempotencyKey: randomUUID()}}};
    await assert.rejects(f.transaction(owner => recordQueuedStructuredSystemTestTask(owner, duplicatePlan, 2)));
    for (const namespace of [TASKS, INDEX, PLAN, COUNTS]) assert.equal((await f.scoped.listDocuments(namespace)).length, 1);
  });

  test(`${storage}: progress and cancellation are monotonic CAS; terminal evidence metadata stays immutable`, async t => {
    const f = await fixture(t, storage), queued = await f.queue(); assert.ok("record" in queued);
    const taskId = queued.record.task.taskId;
    const update = (revision: number, patch: unknown, now: number) => f.transaction(owner => updateStructuredSystemTestTask(owner, f.effect, taskId, revision, patch, now));
    const checking = await update(1, {state: "running", progress: {phase: "checking-source", completedCases: 0, totalCases: 8}}, 2); assert.equal(checking?.revision, 2);
    assert.equal(await update(1, {state: "failed", diagnostic: "target", progress: {phase: "finished", completedCases: 0, totalCases: 8}}, 3), undefined);
    const running = await update(2, {cleanup: "pending", progress: {phase: "running-cases", completedCases: 4, totalCases: 8}}, 3); assert.equal(running?.revision, 3);
    assert.equal(await update(3, {progress: {phase: "running-cases", completedCases: 3, totalCases: 8}}, 4), undefined);
    assert.equal(await update(3, {cleanup: "not-allocated"}, 4), undefined);
    assert.equal(await update(3, {state: "queued", progress: {phase: "queued", completedCases: 0, totalCases: 8}}, 4), undefined);
    assert.equal(await update(3, {state: "succeeded", cleanup: "confirmed", report: f.report, progress: {phase: "finished", completedCases: 8, totalCases: 8}}, 4), undefined);
    const done = await update(3, {state: "succeeded", cleanup: "confirmed", report: f.report, evidence: f.evidence,
      progress: {phase: "finished", completedCases: 8, totalCases: 8}}, 4); assert.equal(done?.revision, 4);
    assert.equal(done?.task.state, "succeeded"); assert.equal(done?.task.report?.counts.passed, 8);
    assert.equal(await update(4, {state: "failed", diagnostic: "evidence"}, 5), undefined);
    assert.deepEqual(await update(4, {state: "succeeded"}, 5), done);
    assert.deepEqual((await readStructuredOwnedSystemTestTask(f.scoped, f.effect.target.scope, taskId))?.task, done?.task);
  });

  test(`${storage}: preserves explicit cancellation/failure facts without adopting interrupted work`, async t => {
    const f = await fixture(t, storage), queued = await f.queue(); assert.ok("record" in queued);
    const taskId = queued.record.task.taskId, change = (revision: number, patch: unknown, now: number) =>
      f.transaction(owner => updateStructuredSystemTestTask(owner, f.effect, taskId, revision, patch, now));
    const requested = await change(1, {cancellationRequested: true}, 2); assert.equal(requested?.revision, 2);
    assert.equal(await change(2, {cancellationRequested: false}, 3), undefined);
    assert.equal(await change(2, {state: "cancelled", cancellationRequested: false, progress: {phase: "finished", completedCases: 0, totalCases: 8}}, 3), undefined);
    const cancelled = await change(2, {state: "cancelled", progress: {phase: "finished", completedCases: 0, totalCases: 8}}, 3);
    assert.equal(cancelled?.task.cleanup, "not-allocated"); assert.equal(cancelled?.task.report, null);
    assert.equal(await change(3, {state: "running", progress: {phase: "checking-source", completedCases: 0, totalCases: 8}}, 4), undefined);
    const historical = await readStructuredOwnedSystemTestTask(f.scoped, f.effect.target.scope, taskId); assert.deepEqual(historical, cancelled);
    assert.equal((await inspectStructuredSystemTestTask(f.scoped, {...f.effect, approvalRevision: 4})).kind, "recorded");
    assert.equal(await f.transaction(owner => updateStructuredSystemTestTask(owner, {...f.effect, approvalRevision: 4}, taskId, 3, {diagnostic: "ownership"}, 5)), undefined);
  });

  test(`${storage}: original transaction fence rolls back task, indexes and quota together`, async t => {
    const f = await fixture(t, storage);
    await assert.rejects(f.transaction(owner => recordQueuedStructuredSystemTestTask(owner, f.effect, 1), () => {throw Error("Fence retired.");}), /Fence retired/);
    for (const namespace of [TASKS, INDEX, PLAN, COUNTS]) assert.equal((await f.scoped.listDocuments(namespace)).length, 0);
    assert.equal((await f.queue()).kind, "new");
  });

  test(`${storage}: denies foreign owners and corrupted point lineage without repairing history`, async t => {
    const f = await fixture(t, storage), queued = await f.queue(); assert.ok("record" in queued); const taskId = queued.record.task.taskId;
    for (const patch of [{principalId: "principal.foreign"}, {registeredClientId: randomUUID()}, {workspaceId: createWorkspaceId("workspace.foreign")}])
      assert.equal(await readStructuredOwnedSystemTestTask(f.scoped, {...f.effect.target.scope, ...patch}, taskId), undefined);
    assert.equal(await readStructuredOwnedSystemTestTask(f.documents.forOrganization(createOrganizationId("organization.foreign")), f.effect.target.scope, taskId), undefined);
    assert.equal(await readStructuredSystemTestTaskByPlan(f.scoped, {...f.effect.target, hostIncarnationId: randomUUID() as never}, 1), undefined);
    const index = (await f.scoped.listDocuments(INDEX))[0]; assert.ok(index);
    await f.scoped.writeDocument(INDEX, index.key, index.value, {expectedRevision: index.revision});
    assert.equal(await readStructuredOwnedSystemTestTask(f.scoped, f.effect.target.scope, taskId), undefined);
    await assert.rejects(f.queue(), /unavailable/);
    assert.equal((await f.scoped.listDocuments(TASKS)).length, 1); assert.equal((await f.scoped.listDocuments(INDEX))[0].revision, 2);
  });
}

test("passive ingress is detached, rejects active values and never interprets a record as authority", async t => {
  const f = await fixture(t, "Core"); let observed = 0;
  const raw = structuredClone(f.effect), bound = captureSystemTestTaskEffect(raw); (raw.request.input as {entityType: string}).entityType = "changed";
  assert.equal(bound.request.input.entityType, "service-request"); assert.equal(Object.isFrozen(bound.request.input), true);
  for (const active of [Object.defineProperty({}, "target", {enumerable: true, get() {observed++; throw Error("PRIVATE");}}),
    new Proxy(f.effect, {ownKeys() {observed++; throw Error("PRIVATE");}})]) assert.throws(() => captureSystemTestTaskEffect(active));
  assert.equal(observed, 0);
  await assert.rejects(recordQueuedStructuredSystemTestTask(f.documents, f.effect, 1), /unavailable/);
  const queued = await f.queue(); assert.ok("record" in queued);
  await assert.rejects(f.transaction(owner => updateStructuredSystemTestTask(owner, f.effect, queued.record.task.taskId, 1, {source: {entityType: "forged"}}, 2)), /invalid|unavailable/i);
});

test("captures original storage methods and their receiver before waits", async t => {
  const f = await fixture(t, "Core"); let writes = 0, substituted = 0;
  await f.transaction(async owner => {
    const wrapped = {...owner,
      async readDocument<T>(...args: Parameters<typeof owner.readDocument>) {
        assert.equal(this, wrapped);
        wrapped.writeDocument = async () => {substituted++; throw Error("Substituted writer.");};
        return owner.readDocument<T>(...args);
      },
      async writeDocument<T>(...args: Parameters<typeof owner.writeDocument<T>>) {
        assert.equal(this, wrapped); writes++; return owner.writeDocument<T>(...args);
      },
    };
    assert.equal((await recordQueuedStructuredSystemTestTask(wrapped, f.effect, 1)).kind, "new");
  });
  assert.equal(writes, 4); assert.equal(substituted, 0);
});

test("rejects a stored idempotency-key substitution even when the serialized effect digest is unchanged", async t => {
  const f = await fixture(t, "Core"), queued = await f.queue(); assert.ok("record" in queued);
  const document = (await f.scoped.listDocuments<{effect: SystemTestTaskEffect}>(TASKS))[0]; assert.ok(document);
  const changed = structuredClone(document.value);
  (changed.effect.request.input as {idempotencyKey: string}).idempotencyKey = randomUUID();
  await f.scoped.writeDocument(TASKS, document.key, changed, {expectedRevision: document.revision});
  await assert.rejects(inspectStructuredSystemTestTask(f.scoped, f.effect), /unavailable/);
  await assert.rejects(readStructuredOwnedSystemTestTask(f.scoped, f.effect.target.scope, queued.record.task.taskId), /unavailable/);
  await assert.rejects(f.queue(), /unavailable/);
  assert.equal((await f.scoped.listDocuments(TASKS))[0].revision, 2);
});

test("inherits the original fixed receipt quota and preserves every stored count", async t => {
  const f = await fixture(t, "Core"), actor = f.effect.target.scope,
    countKey = `${actor.workspaceId}/${createHash("sha256").update(JSON.stringify([actor.principalId, actor.registeredClientId])).digest("hex")}`;
  await f.transaction(async owner => {
    for (let used = 1; used <= HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE; used++)
      await owner.writeDocument(COUNTS, countKey, {used}, {expectedRevision: used - 1});
  });
  assert.deepEqual(await f.queue(), {kind: "capacity"}); assert.equal((await f.scoped.listDocuments(TASKS)).length, 0);
  assert.equal((await f.scoped.readDocument<{used: number}>(COUNTS, countKey))?.value.used, HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE);
});

test("retains completed case facts after evidence failure without promoting the task", async t => {
  const f = await fixture(t, "Core"), queued = await f.queue(); assert.ok("record" in queued); const taskId = queued.record.task.taskId;
  const failed = await f.transaction(owner => updateStructuredSystemTestTask(owner, f.effect, taskId, 1,
    {state: "failed", diagnostic: "evidence", cleanup: "confirmed", report: f.report, progress: {phase: "finished", completedCases: 8, totalCases: 8}}, 2));
  assert.equal(failed?.task.state, "failed"); assert.equal(failed?.task.report?.status, "completed"); assert.equal(failed?.task.evidence, null);
  assert.equal(await f.transaction(owner => updateStructuredSystemTestTask(owner, f.effect, taskId, 2,
    {state: "succeeded", diagnostic: null, evidence: f.evidence}, 3)), undefined);
});

test("unknown custody remains metadata only with pending cleanup and no task adoption", async t => {
  const f = await fixture(t, "Core"), queued = await f.queue(); assert.ok("record" in queued); const taskId = queued.record.task.taskId;
  const running = await f.transaction(owner => updateStructuredSystemTestTask(owner, f.effect, taskId, 1,
    {state: "running", cleanup: "pending", progress: {phase: "running-cases", completedCases: 2, totalCases: 8}}, 2)); assert.ok(running);
  const unknown = await f.transaction(owner => updateStructuredSystemTestTask(owner, f.effect, taskId, 2,
    {state: "unconfirmed", diagnostic: "ownership", progress: {phase: "finished", completedCases: 2, totalCases: 8}}, 3));
  assert.equal(unknown?.task.cleanup, "pending"); assert.equal(unknown?.task.report, null); assert.equal(unknown?.task.evidence, null);
  assert.equal((await f.queue()).kind, "recorded");
  const hostIncarnationId = randomUUID() as typeof f.effect.target.hostIncarnationId;
  const newHostEffect = {...f.effect, target: {...f.effect.target, hostIncarnationId}, request: {...f.effect.request, input: {...f.effect.request.input, hostIncarnationId}}};
  await assert.rejects(f.transaction(owner => updateStructuredSystemTestTask(owner, newHostEffect,
    taskId, 3, {state: "running", progress: {phase: "running-cases", completedCases: 2, totalCases: 8}}, 4)), /unavailable/);
  assert.deepEqual(await readStructuredOwnedSystemTestTask(f.scoped, f.effect.target.scope, taskId), unknown);
});
