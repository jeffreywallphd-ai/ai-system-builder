import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {productionOperationRootFixture} from "../../../../modules/hosts/shared/composition/tests/headless-system-operation-root.fixture";
import {isHeadlessHostIncarnationId, parseHeadlessBuildPlanProposal} from "../../../../modules/contracts/headless";
import {createWorkspaceId} from "../../../../modules/contracts/workspace";
import {preparedSystemPlanStep, readSystemLifecycle, observeSystemState, SYSTEM_WORKFLOW_CAPABILITIES,
  SYSTEM_WORKFLOW_OBSERVATION_ATTEMPTS, SYSTEM_WORKFLOW_REQUESTS, runModelSystemBuildingJourney,
  runModelSystemLifecycleJourney, managedFormOperatorPolicyEdits, runSystemBuildingJourney,
  type SystemPreparationObservation} from "../visual-composer/headless-system-workflow-journey";

test("Managed Form intent grants only exact unambiguous create/read policy edits and rejects active data", async () => {
  const policy = (action: string) => ({instanceId: `policy.${action}`, definitionRef: {id: "builtin.security.authorization-policy"},
    selectedConfiguration: {action, allowedRoles: ["owner", "editor"]}});
  const instances = [policy("create"), policy("read"), policy("update"), policy("list")], before = JSON.stringify(instances);
  assert.deepEqual(managedFormOperatorPolicyEdits(instances as never), ["create", "read"].map(action =>
    ({kind: "configure", instanceId: `policy.${action}`, values: {allowedRoles: ["owner", "editor", "operator"]}})));
  assert.equal(JSON.stringify(instances), before);
  for (const invalid of [instances.slice(1), [...instances, policy("read")],
    [{...policy("create"), selectedConfiguration: {action: "create", allowedRoles: ["owner", "owner"]}}, policy("read")],
    [{...policy("create"), selectedConfiguration: {action: "create", allowedRoles: ["operator"]}}, policy("read")]])
    assert.throws(() => managedFormOperatorPolicyEdits(invalid as never));
  let traps = 0; const active = () => {traps++; throw Error("PRIVATE");};
  assert.throws(() => managedFormOperatorPolicyEdits(new Proxy(instances, {getPrototypeOf: active, ownKeys: active}) as never));
  assert.throws(() => managedFormOperatorPolicyEdits([Object.defineProperty(policy("create"), "selectedConfiguration", {get: active}), policy("read")] as never));
  assert.equal(traps, 0);
  await assert.rejects(runSystemBuildingJourney({formDataRole: "owner", call: () => assert.fail("No tool authority for unknown test intent.")} as never));
});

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
    const observations: SystemPreparationObservation[] = [];
    const before = JSON.stringify(raw), step = preparedSystemPlanStep(raw, scope, value => observations.push(value));
    assert.deepEqual(observations, [{operation: step.operation,
      plan_bytes: Buffer.byteLength(JSON.stringify({...scope, steps: [step]}), "utf8"), codec_accepted: true}]);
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

test("Model publication refuses mismatched System, revision or resource before any effect", async () => {
  const input = {
    scope: {hostIncarnationId: randomUUID() as never, workspaceId: createWorkspaceId("workspace.synthetic")},
    modelRecordId: "model.expected", evidence: {}, stage: () => assert.fail("No dispatch stage"),
    call: async () => assert.fail("No tool dispatch"), readRevision: async () => assert.fail("No read"),
    ui: {approve: async () => assert.fail("No approval"), withdraw: async () => assert.fail("No withdrawal"), close: async () => assert.fail("No popup")},
  };
  for (const change of [{systemId: "system.foreign"}, {revisionId: "revision.foreign"},
    {resources: [{kind: "model-record", modelRecordId: "model.foreign"}]}]) {
    const model = {conversation: {systemId: "system.expected", revisionId: "revision.expected"},
      modelBuild: {systemId: "system.expected", revisionId: "revision.expected",
        resources: [{kind: "model-record", modelRecordId: "model.expected"}], ...change}};
    await assert.rejects(runModelSystemLifecycleJourney(input, model as never));
  }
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

test("the separate Model journey denies a mismatched Model before creation and never runs the Form companion", async () => {
  const calls: string[] = [], stages: string[] = [];
  await assert.rejects(runModelSystemBuildingJourney({
    scope: {hostIncarnationId: randomUUID() as never, workspaceId: createWorkspaceId("workspace.synthetic")},
    modelRecordId: "model.expected", evidence: {}, stage: value => {stages.push(value);},
    readRevision: async () => assert.fail("No saved revision may be read after the mismatched Model."),
    ui: {approve: async () => assert.fail("No approval"), withdraw: async () => assert.fail("No withdrawal"), close: async () => assert.fail("No popup")},
    call: async name => {
      calls.push(name);
      if (name === "aisb_list_templates") return {ok: true, value: Object.values(SYSTEM_WORKFLOW_REQUESTS).map(value => ({templateId: value.templateId}))};
      if (name === "aisb_model_metadata") return {ok: true, value: {model: {modelRecordId: "model.foreign"}}};
      return assert.fail("No effect may follow a mismatched Model.");
    },
  }));
  assert.deepEqual(calls, ["aisb_list_templates", "aisb_model_metadata"]);
  assert.deepEqual(stages, ["model-request"]);
});
