import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {productionOperationRootFixture} from "../../../../modules/hosts/shared/composition/tests/headless-system-operation-root.fixture";
import {publicSystemTestFixture} from "../../../../modules/hosts/shared/composition/tests/headless-system-test-public.fixture";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, parseHeadlessBuildPlanProposal} from "../../../../modules/contracts/headless";
import {createWorkspaceId} from "../../../../modules/contracts/workspace";
import {AssetWorkflowDiagnosticError} from "../visual-composer/headless-asset-workflow-journey";
import {preparedSystemPlanStep, readSystemLifecycle, observeSystemState, SYSTEM_WORKFLOW_CAPABILITIES,
  SYSTEM_WORKFLOW_OBSERVATION_ATTEMPTS, SYSTEM_WORKFLOW_REQUESTS, runModelSystemBuildingJourney,
  runModelSystemLifecycleJourney, managedFormOperatorPolicyEdits, runSystemBuildingJourney, runFormSystemBuildingJourney,
  runApprovedSystemStep, readSystemTaskObservation, createAssistantAssetObservation,
  verifyAssistantAssetRuntime, type SystemPreparationObservation} from "../visual-composer/headless-system-workflow-journey";

for (const [kind, storage, fault] of [["Desktop", "Core", "none"], ["Managed", "SQLite", "none"],
  ["Managed", "SQLite", "denied-status"], ["Managed", "SQLite", "stale-revision"], ["Managed", "SQLite", "allowed-replay"]] as const)
test(`${kind} System journey observes saved withdrawal before probing denial (${fault})`, {timeout: 90_000}, async t => {
  const f = await publicSystemTestFixture(t, kind, storage);
  try {
    const scope = {workspaceId: f.scope.workspaceId, hostIncarnationId: f.host}, step = {...f.proposal.steps[0]};
    const review = {fingerprint: f.fingerprint, submit: f.submit, status: f.status,
      async decide(...args: Parameters<typeof f.decide>) {assert.ok((await f.decide(...args)).ok);},
      async run(revision: number) {
        const outcome = await f.runAt(revision); assert.ok(outcome);
        if (outcome.result.ok) assert.equal(await outcome.publishIfCurrent?.(() => true), true);
        return outcome.result;
      }};
    let queued = false, statusReads = 0, witnessed = false, afterClickAccepted = 0, closes = 0, denialProbes = 0, approvedRevision = 0;
    let lastReplay: Record<string, unknown> | undefined;
    const executing = runApprovedSystemStep({scope, step, prefix: "withdrawal-regression", stage: () => {},
      call: async (name, input = {}) => {
        if (name === "aisb_preview_build_plan") {
          const parsed = parseHeadlessBuildPlanProposal(input, scope.hostIncarnationId, SYSTEM_WORKFLOW_CAPABILITIES); assert.ok(parsed.ok);
          return {ok: true, value: {...parsed.preview, fingerprint: review.fingerprint}};
        }
        if (name === "aisb_request_build_plan_approval") {assert.equal(input.fingerprint, review.fingerprint); return review.submit();}
        if (name === "aisb_build_plan_approval_status") {
          assert.equal(input.fingerprint, review.fingerprint);
          // A click queues a decision; only the original owner commits it. No
          // task/review row is seeded, patched or given synthetic authority.
          if (queued) {
            statusReads++;
            if (fault === "denied-status") return {ok: false, code: "headless.forbidden"};
            if (statusReads === 3) await review.decide({kind: "revoke"}, "app-popup");
          }
          const observed = await review.status();
          if (queued && observed.ok && observed.value.status === "revoked") witnessed = true;
          if (queued && fault === "stale-revision" && observed.ok) return {...observed, value: {...observed.value, revision: approvedRevision}};
          return observed;
        }
        if (name === "aisb_run_approved_build_step") {
          let observed: Record<string, unknown> = await review.run(input.approvalRevision as number);
          if (!queued && observed.ok) {approvedRevision = input.approvalRevision as number; lastReplay = observed;}
          if (queued) {
            denialProbes++;
            assert.equal(witnessed, true, "No mutation/replay probe may precede the saved withdrawal witness.");
            if (fault === "allowed-replay") {assert.equal(observed.ok, false); assert.ok(lastReplay); observed = lastReplay;}
          }
          if (queued && observed.ok) afterClickAccepted++;
          return observed;
        }
        return assert.fail("Unexpected test tool.");
      }, ui: {
        async approve(fingerprint) {assert.equal(fingerprint, review.fingerprint); await review.decide({kind: "approve", mode: "whole-plan"}, "app-popup");},
        async withdraw() {queued = true;}, async close() {closes++;},
      }});
    if (fault === "none") {
      const result = await executing; assert.ok("operation" in result.value && result.value.operation === "systems.test-build");
      assert.equal(statusReads, 3); assert.equal(witnessed, true); assert.equal(afterClickAccepted, 0); assert.equal(closes, 1);
      assert.equal(denialProbes, 1);
    } else {
      await assert.rejects(executing, error => fault === "stale-revision" ? error instanceof assert.AssertionError :
        error instanceof Error && "code" in error && error.code === (fault === "denied-status" ? "headless.forbidden" : "unexpected-reply"));
      assert.equal(statusReads, fault === "denied-status" ? 1 : 3); assert.equal(closes, 0);
      assert.equal(denialProbes, fault === "allowed-replay" ? 1 : 0);
    }
    await f.waitForIdle();
    assert.equal(f.publicState.factories, 1, "The observed withdrawal does not repeat the original accepted test.");
  } finally {await f.cleanup();}
});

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
  const selection = {kind: "build" as const, buildId: f.buildRecord.buildId};
  for (const code of ["headless.forbidden", "headless.unavailable", "headless.stale", "headless.host-changed"]) {
    await assert.rejects(readSystemLifecycle(async () => ({ok: false, code}), scope, selection),
      error => error instanceof AssetWorkflowDiagnosticError && error.code === code);
  }
  const successful = await f.read("systems.lifecycle-inputs", {selection}); assert.ok(successful.ok);
  await assert.rejects(readSystemLifecycle(async () => ({...successful, operation: "wrong.operation"}), scope, selection), {name: "AssertionError"});
  await assert.rejects(readSystemLifecycle(async () => ({...successful, value: {...successful.value, unexpected: true}}), scope, selection));
  assert.equal(f.counters.databaseProvision, 0); assert.equal(f.counters.windows, 0);
  await f.cleanup(); assert.equal(f.counters.databaseClosed, true);
});

test("assistant runtime forwards the last confirmed revision, and a stale preparation or failed effect stops it", {timeout: 60_000}, async t => {
  const fixture = await productionOperationRootFixture(t, "Desktop", "Core");
  const releaseId = fixture.release.releaseId;
  try {
    const initial = await fixture.read("systems.read-lifecycle", {releaseId});
    assert.ok(initial.ok);
    const planned = await fixture.read("systems.prepare-operation", {releaseId, action: "install",
      expectedRevision: initial.value.revision, idempotencyKey: randomUUID()});
    assert.ok(planned.ok);
    const scope = {workspaceId: fixture.scope.workspaceId,
      hostIncarnationId: planned.value.proposal.request.input.hostIncarnationId};
    const installed = {...initial.value, state: "active-stopped", revision: "fixture-after-install", eligibleActions: ["start"]} as const;
    for (const effect of ["succeeded", "failed"] as const) {
      let statusReads = 0, approvals = 0, ended = 0;
      const started: string[] = [], proposed: unknown[] = [];
      const run = verifyAssistantAssetRuntime({
        scope, releaseId,
        async startTurn(action) {started.push(action);},
        async endTurn() {ended++;},
        async call(name, input = {}) {
          assert.equal(name, "aisb_read_system");
          if (input.publishedStatus) {statusReads++; return initial;}
          const request = input.operationRequest as {action: unknown; expectedRevision: unknown; releaseId: unknown};
          assert.equal(request.releaseId, releaseId);
          proposed.push([request.action, request.expectedRevision]);
          return fixture.read("systems.prepare-operation", request);
        },
        async approveAndRun(step) {
          approvals++;
          assert.equal(step.operation, "systems.invoke-lifecycle"); assert.equal(step.action, "install");
          return {kind: "completed", operation: "systems.invoke-lifecycle", outcome: effect,
            reference: {workspaceId: scope.workspaceId, releaseId, action: "install",
              operationContextDigest: String(step.operationContextDigest), observation: "at-operation-completion",
              lifecycle: installed, windowAuthority: "not-granted"},
            fingerprint: "a".repeat(64), approvalRevision: 2, step: 1, expiresAt: 1000};
        },
      });
      if (effect === "succeeded") {
        await assert.rejects(run, error => error instanceof AssetWorkflowDiagnosticError && error.code === "headless.stale");
        assert.deepEqual(started, ["install", "start"]);
        assert.deepEqual(proposed, [["install", initial.value.revision], ["start", installed.revision]]);
        assert.equal(ended, 1);
      } else {
        await assert.rejects(run, {name: "AssertionError"});
        assert.deepEqual(started, ["install"]);
        assert.deepEqual(proposed, [["install", initial.value.revision]]);
        assert.equal(ended, 0);
      }
      assert.equal(statusReads, 1);
      assert.equal(approvals, 1);
    }
    assert.equal(fixture.counters.databaseProvision, 0);
    assert.equal(fixture.counters.windows, 0);
  } finally {await fixture.cleanup();}
});

test("assistant portfolio retains the measured duration when the existing target fails", async () => {
  let now = 0;
  const observation = createAssistantAssetObservation("managed", () => now);
  const call = observation.countCall(async () => ({ok: true}));
  await call("aisb_host_describe");
  now = 420_001;
  const measurements: unknown[] = [];
  assert.equal(observation.finish(value => measurements.push(value)), false);
  assert.deepEqual(measurements, [{elapsedMs: 420_001, actionCalls: 1, statusPolls: 0, clarificationCount: 0}]);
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
test("only exact explicit task unavailability allows another bounded read", async t => {
  const f = await publicSystemTestFixture(t, "Managed", "SQLite");
  try {
    const submitted = await f.submit(); assert.ok(submitted.ok);
    assert.ok((await f.decide({kind: "approve", mode: "whole-plan"}, "app-popup")).ok);
    const approved = await f.status(); assert.ok(approved.ok);
    const started = await f.runAt(approved.value.revision); assert.ok(started?.result.ok);
    if (!started?.result.ok || !("operation" in started.result.value) || started.result.value.operation !== "systems.test-build") assert.fail("Original task required.");
    await f.waitForIdle();
    const request = {version: HEADLESS_CONTRACT_VERSION, operation: "systems.test-task" as const,
      input: {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId,
        selection: {kind: "task" as const, taskId: started.result.value.reference.taskId}}} as const;
    const observed = await f.managed.readSystemTestTask!(request, f.registration, f.current); assert.ok(observed.result.ok);
    let reads = 0, waits = 0;
    const final = await observeSystemState(async () => readSystemTaskObservation(++reads < 3 ?
      {ok: false, code: "headless.unavailable"} : observed.result, request), async () => {waits++;});
    assert.equal(final.state, "succeeded"); assert.equal(reads, 3); assert.equal(waits, 2);
    for (const payload of [{ok: false, code: "headless.forbidden"}, {ok: false, code: "headless.host-changed"},
      {ok: false, code: "headless.operation-unconfirmed"}, {ok: false, code: "headless.unavailable", extra: true},
      {ok: false}, {ok: true}, {ok: false, code: "headless.unsupported-operation"}]) {
      let attempts = 0;
      await assert.rejects(observeSystemState(async () => {attempts++; return readSystemTaskObservation(payload, request);},
        async () => assert.fail("Do not observe another denied or malformed status.")));
      assert.equal(attempts, 1);
    }
  } finally {await f.cleanup();}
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


test("Form-only and combined entries refuse unknown Form intent before any tool call", async () => {
  for (const run of [runFormSystemBuildingJourney, runSystemBuildingJourney]) {
    let calls = 0;
    await assert.rejects(run({formDataRole: "owner", call: async () => {calls++; throw Error("Unexpected tool authority.");}} as never));
    assert.equal(calls, 0);
  }
});

test("the Form-only entry starts without a Model identity or Model metadata access", async () => {
  const calls: string[] = [], stopped = Error("Stop before the first Form effect.");
  await assert.rejects(runFormSystemBuildingJourney({
    scope: {hostIncarnationId: randomUUID() as never, workspaceId: createWorkspaceId("workspace.synthetic")},
    evidence: {}, stage: value => {assert.equal(value, "form-request"); throw stopped;},
    readRevision: async () => assert.fail("No saved revision before Form creation."),
    exerciseRetainedData: async () => assert.fail("No data effect before Form creation."),
    ui: {approve: async () => assert.fail("No approval"), withdraw: async () => assert.fail("No withdrawal"), close: async () => assert.fail("No popup")},
    call: async name => {
      calls.push(name); assert.equal(name, "aisb_list_templates");
      return {ok: true, value: Object.values(SYSTEM_WORKFLOW_REQUESTS).map(value => ({templateId: value.templateId}))};
    },
  }), error => error === stopped);
  assert.deepEqual(calls, ["aisb_list_templates"]);
});
