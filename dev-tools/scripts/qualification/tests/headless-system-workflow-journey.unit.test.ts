import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {productionOperationRootFixture} from "../../../../modules/hosts/shared/composition/tests/headless-system-operation-root.fixture";
import {isHeadlessHostIncarnationId, parseHeadlessBuildPlanProposal} from "../../../../modules/contracts/headless";
import {createWorkspaceId} from "../../../../modules/contracts/workspace";
import {preparedSystemPlanStep, readSystemLifecycle, observeSystemState, SYSTEM_WORKFLOW_CAPABILITIES,
  SYSTEM_WORKFLOW_OBSERVATION_ATTEMPTS} from "../visual-composer/headless-system-workflow-journey";

test("System workflow consumes real original Root build/release/operation proposals without executing them", {timeout: 60_000}, async t => {
  const f = await productionOperationRootFixture(t, "Desktop", "Core");
  const status = await f.read("systems.read-lifecycle", {releaseId: f.release.releaseId}); assert.ok(status.ok);
  const operation = await f.read("systems.prepare-operation", {releaseId: f.release.releaseId, action: "install",
    expectedRevision: status.value.revision, idempotencyKey: randomUUID()}); assert.ok(operation.ok, JSON.stringify(operation));
  const hostIncarnationId = operation.value.proposal.request.input.hostIncarnationId; assert.ok(isHeadlessHostIncarnationId(hostIncarnationId));
  const scope = {hostIncarnationId, workspaceId: f.scope.workspaceId};
  const record = await f.systemBuilder.repository.readRecord(f.scope.workspaceId, f.release.systemId); assert.ok(record?.currentRevisionId);
  const build = await f.read("systems.prepare-build", {systemId: record.systemId, baseRecordRevision: record.revision,
    baseRevisionId: record.currentRevisionId, idempotencyKey: randomUUID()}); assert.ok(build.ok, JSON.stringify(build));
  const release = await f.read("systems.prepare-release", {systemId: record.systemId, revisionId: f.release.systemRevisionId,
    buildId: f.buildRecord.buildId, buildRevision: f.buildRecord.revision, lockDigest: f.buildRecord.lockDigest!, idempotencyKey: randomUUID()});
  assert.ok(release.ok, JSON.stringify(release));
  for (const raw of [operation.value, build.value, release.value]) {
    const before = JSON.stringify(raw), step = preparedSystemPlanStep(raw, scope);
    assert.ok(parseHeadlessBuildPlanProposal({...scope, steps: [step]}, hostIncarnationId, SYSTEM_WORKFLOW_CAPABILITIES).ok);
    assert.equal("hostIncarnationId" in step, false); assert.equal("workspaceId" in step, false);
    assert.equal(JSON.stringify(raw), before, "Preparation does not mutate the original returned DTO.");
    assert.throws(() => preparedSystemPlanStep(raw, {...scope, workspaceId: createWorkspaceId("workspace.foreign")}));
    assert.throws(() => preparedSystemPlanStep({...raw, effects: "executed"}, scope));
  }
  const actual = await readSystemLifecycle(async (name, input = {}) => {
    assert.equal(name, "aisb_read_system"); return f.read("systems.lifecycle-inputs", {selection: input.lifecycle});
  }, scope, {kind: "build", buildId: f.buildRecord.buildId});
  assert.ok(actual.kind === "build" && actual.buildStatus === "succeeded" && actual.manifestDigest);
  assert.equal(f.counters.databaseProvision, 0); assert.equal(f.counters.windows, 0);
  await f.cleanup(); assert.equal(f.counters.databaseClosed, true);
});

test("active preparation objects execute no accessors or Proxy traps", () => {
  const scope = {hostIncarnationId: randomUUID() as never, workspaceId: createWorkspaceId("workspace.synthetic")};
  let traps = 0;
  const proxy = new Proxy({}, {ownKeys() {traps++; throw Error("Synthetic trap");}});
  assert.throws(() => preparedSystemPlanStep(proxy, scope));
  assert.throws(() => preparedSystemPlanStep({get proposal() {traps++; throw Error("Synthetic accessor");}}, scope));
  assert.equal(traps, 0);
});
test("bounded System status observation waits for original reads and never swallows a denial", async () => {
  let reads = 0; const waits: number[] = [];
  assert.equal(await observeSystemState(async () => ++reads === 3 ? "ready" : undefined, async ms => {waits.push(ms);}), "ready");
  assert.deepEqual(waits, [250, 250]);
  const fault = Error("Synthetic original denial");
  await assert.rejects(observeSystemState(async () => {throw fault;}, async () => assert.fail("Do not retry a denied read.")), error => error === fault);
});
test("observation exhaustion has a fixed finite ceiling and a bounded diagnostic", async () => {
  let reads = 0, waits = 0;
  await assert.rejects(observeSystemState(async () => {reads++; return undefined;}, async () => {waits++;}),
    error => error instanceof Error && "code" in error && error.code === "qualification.state-not-ready");
  assert.equal(reads, SYSTEM_WORKFLOW_OBSERVATION_ATTEMPTS); assert.equal(waits, SYSTEM_WORKFLOW_OBSERVATION_ATTEMPTS - 1);
});
