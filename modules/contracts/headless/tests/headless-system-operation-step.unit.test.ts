import assert from "node:assert/strict";
import test from "node:test";
import {createWorkspaceId} from "../../workspace";
import {normalizeSystemReleaseId} from "../../system-build";
import {normalizeSystemBuilderSystemId, normalizeSystemBuilderRevisionId} from "../../system-builder";
import {HEADLESS_SYSTEM_OPERATION_ACTIONS, readHeadlessPlanStepResult, type HeadlessBuildPlanCapabilities,
  type HeadlessPlanStepTarget, type HeadlessSystemOperationReference} from "..";

const exact: HeadlessPlanStepTarget = {hostIncarnationId: "14ac2fc6-adf1-4479-b2f1-e220f76455c1" as HeadlessPlanStepTarget["hostIncarnationId"],
  workspaceId: createWorkspaceId("workspace.operation-result"), fingerprint: "a".repeat(64), approvalRevision: 2, step: 1};
const caps = Object.freeze({allowLocalFileSave: false, allowSystemOperations: true});
function result(action: HeadlessSystemOperationReference["action"] = "install", outcome: "succeeded" | "failed" = "succeeded",
  kind: "completed" | "replayed" = "completed") {
  const releaseId = normalizeSystemReleaseId("release.service-intake"), reference: HeadlessSystemOperationReference = {
    workspaceId: exact.workspaceId, releaseId, action, operationContextDigest: "b".repeat(64), observation: "at-operation-completion", windowAuthority: "not-granted",
    lifecycle: {workspaceId: exact.workspaceId, releaseId, systemId: normalizeSystemBuilderSystemId("system.service-intake"),
      revisionId: normalizeSystemBuilderRevisionId("revision.service-intake.2"), effects: "none", executionReadiness: "not-checked", operationalAuthority: "not-granted",
      state: "active-stopped", revision: "deployment:0:session:none", eligibleActions: ["start", "deactivate", "uninstall"],
      health: outcome === "succeeded" ? "ready" : "not-ready"}};
  return {ok: true, value: {kind, operation: "systems.invoke-lifecycle", outcome, reference, fingerprint: exact.fingerprint,
    approvalRevision: exact.approvalRevision, step: exact.step, expiresAt: 10000}} as const;
}

test("all original lifecycle actions retain known outcome and exact historical metadata with explicit support", () => {
  for (const action of HEADLESS_SYSTEM_OPERATION_ACTIONS) for (const outcome of ["succeeded", "failed"] as const) for (const kind of ["completed", "replayed"] as const) {
    const raw = result(action, outcome, kind), parsed = readHeadlessPlanStepResult(raw, exact, caps);
    assert.deepEqual(parsed, raw);
    assert.ok(parsed.ok && parsed.value.operation === "systems.invoke-lifecycle");
    assert.equal(parsed.value.outcome, outcome); assert.equal(parsed.value.reference.observation, "at-operation-completion");
    assert.equal(parsed.value.reference.windowAuthority, "not-granted"); assert.equal(parsed.value.reference.lifecycle.executionReadiness, "not-checked");
    assert.notEqual(parsed.value.reference, raw.value.reference); assert.notEqual(parsed.value.reference.lifecycle, raw.value.reference.lifecycle);
  }
});

test("missing, false, inherited and active support flags cannot enable lifecycle replies", () => {
  let reads = 0;
  const active = Object.defineProperty({allowLocalFileSave: false}, "allowSystemOperations", {get() {reads++; return true;}}), raw = result();
  for (const configured of [undefined, {allowLocalFileSave: false}, {...caps, allowSystemOperations: false},
    Object.create(caps), active, {...caps, allowSystemOperations: "true"}, {...caps, allowSystemOperations: 1}])
    assert.equal(readHeadlessPlanStepResult(raw, exact, configured as HeadlessBuildPlanCapabilities).ok, false);
  assert.equal(reads, 0);
});

test("unknown execution, authority claims and mismatched step identity never become completed replies", () => {
  const raw = result();
  for (const patch of [{outcome: "unconfirmed"}, {outcome: "pending"}, {outcome: true}, {kind: "started"}, {kind: "committed"},
    {step: 2}, {approvalRevision: 3}, {fingerprint: "c".repeat(64)}, {expiresAt: 0}, {expiresAt: Infinity},
    {operator: "foreign"}, {policy: {}}, {localPath: "PRIVATE fixture"}])
    assert.equal(readHeadlessPlanStepResult({...raw, value: {...raw.value, ...patch}}, exact, caps).ok, false);
  for (const key of ["kind", "outcome", "reference", "fingerprint", "step", "approvalRevision", "expiresAt"]) {
    const value: Record<string, unknown> = {...raw.value}; delete value[key];
    assert.equal(readHeadlessPlanStepResult({...raw, value}, exact, caps).ok, false);
  }
});

test("safe response projection rejects foreign scope, live-state claims and private runtime extensions", () => {
  const raw = result();
  for (const patch of [{workspaceId: createWorkspaceId("workspace.foreign")}, {releaseId: "../private"}, {action: "rollback"},
    {operationContextDigest: "wrong"}, {observation: "live-current-state"}, {windowAuthority: "granted"},
    {runId: "private.run"}, {launchDescriptor: {private: "fixture"}}, {recordDigest: "a".repeat(64)},
    {lifecycle: {...raw.value.reference.lifecycle, operationalAuthority: "granted"}},
    {lifecycle: {...raw.value.reference.lifecycle, releaseId: "release.foreign"}},
    {lifecycle: {...raw.value.reference.lifecycle, executionReadiness: "ready"}}])
    assert.equal(readHeadlessPlanStepResult({...raw, value: {...raw.value, reference: {...raw.value.reference, ...patch}}}, exact, caps).ok, false);
  let getters = 0;
  const reference = Object.defineProperty({...raw.value.reference}, "lifecycle", {enumerable: true, get() {getters++; throw Error("PRIVATE");}});
  assert.equal(readHeadlessPlanStepResult({...raw, value: {...raw.value, reference}}, exact, caps).ok, false); assert.equal(getters, 0);
});

test("outcome and completed cannot extend an old result branch", () => {
  const reference = {workspaceId: exact.workspaceId, systemId: "system.intake", revisionId: "revision.1", buildId: "build.intake"},
    old = {ok: true, value: {...result().value, kind: "started", operation: "systems.request-build", reference}};
  for (const kind of ["started", "completed", "replayed"]) {
    assert.equal(readHeadlessPlanStepResult({...old, value: {...old.value, kind}}, exact, {...caps, allowSystemBuilds: true}).ok, false);
  }
  const {outcome: _outcome, ...value} = old.value;
  assert.deepEqual(readHeadlessPlanStepResult({...old, value}, exact, {...caps, allowSystemBuilds: true}), {...old, value});
  const legacy = readHeadlessPlanStepResult({...old, value}, exact, {allowLocalFileSave: false, allowSystemOperations: false, allowSystemBuilds: true});
  if (legacy.ok) {
    // Compile-time compatibility: existing audit/consumer owners are not given
    // a lifecycle kind when their capability configuration cannot decode it.
    const originalKind: "started" | "committed" | "replayed" = legacy.value.kind;
    assert.equal(originalKind, "started");
  } else assert.fail("Original build reply must remain supported.");
});

test("confirmed non-start and uncertain execution remain distinct without introducing a retry grant", () => {
  const notStarted = {ok: false, code: "headless.not-started"}, unconfirmed = {ok: false, code: "headless.operation-unconfirmed"};
  assert.deepEqual(readHeadlessPlanStepResult(notStarted, exact, caps), notStarted);
  assert.notDeepEqual(readHeadlessPlanStepResult(notStarted, exact), notStarted);
  assert.deepEqual(readHeadlessPlanStepResult(unconfirmed, exact, caps), unconfirmed);
  assert.equal(readHeadlessPlanStepResult({...notStarted, reference: result().value.reference}, exact, caps).ok, false);
});

test("structurally erased flags keep the full result union while explicit false and omission stay closed", () => {
  const raw = result(), enabled = {allowLocalFileSave: false, allowSystemOperations: true};
  const erased: Pick<HeadlessBuildPlanCapabilities, "allowLocalFileSave"> = enabled;
  const optionalFalse: Pick<HeadlessBuildPlanCapabilities, "allowLocalFileSave"> & {allowSystemOperations?: false} = erased;
  for (const options of [erased, optionalFalse]) {
    const parsed = readHeadlessPlanStepResult(raw, exact, options);
    assert.ok(parsed.ok);
    // This assignment fails if an absent/erased optional flag incorrectly
    // narrows the declared result union to its old three kinds.
    const completed: typeof parsed.value.kind = "completed";
    assert.equal(parsed.value.kind, completed);
    assert.deepEqual(parsed, raw);
  }
  const denied = readHeadlessPlanStepResult(raw, exact, {...enabled, allowSystemOperations: false});
  assert.equal(denied.ok, false);
  for (const parsed of [readHeadlessPlanStepResult(raw, exact), readHeadlessPlanStepResult(raw, exact, undefined), denied]) {
    assert.equal(parsed.ok, false);
  }
});
