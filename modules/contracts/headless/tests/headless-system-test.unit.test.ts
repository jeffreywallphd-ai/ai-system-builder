import assert from "node:assert/strict";
import {test} from "node:test";
import {createWorkspaceId} from "../../workspace";
import {HEADLESS_CONTRACT_VERSION, type HeadlessHostIncarnationId} from "../headless-protocol";
import {parseHeadlessBuildPlanProposal} from "../headless-system-management";
import {HEADLESS_SYSTEM_TEST_CASES as cases, HEADLESS_SYSTEM_TEST_PROFILE as profile, HEADLESS_SYSTEM_TEST_EVIDENCE_MEDIA_TYPE as mediaType,
  readHeadlessSystemTestSource, readHeadlessSystemTestPlanRequest, projectHeadlessSystemTestPlanStep, readHeadlessSystemTestTaskRequest,
  readHeadlessSystemTestCancellationRequest, readHeadlessSystemTestReport, readHeadlessSystemTestReportForManifest,
  readHeadlessSystemTestTaskValue, readHeadlessSystemTestTaskResult} from "../headless-system-test";

const host = "5a44e1c8-e27c-4f59-99a6-0216ff4ca97e" as HeadlessHostIncarnationId, foreign = "5a44e1c8-e27c-4f59-89a6-0216ff4ca97e" as HeadlessHostIncarnationId,
  taskId = "edcd1745-8142-463f-a71a-958f263f7718", workspaceId = createWorkspaceId("workspace.reference-protocol"), fp = "a".repeat(64);
const rawSource = () => ({workspaceId, systemId: "system.reference", revisionId: "revision.reference.1", buildId: "build.reference.1",
  lockDigest: "sha256:" + "a".repeat(64), manifestDigest: "sha256:" + "b".repeat(64), entityType: "service-request"});
const source = readHeadlessSystemTestSource(rawSource()); assert.ok(source);
const plan = () => ({version: HEADLESS_CONTRACT_VERSION, operation: "systems.test-build", input: {...rawSource(), hostIncarnationId: host, idempotencyKey: taskId, profileId: profile.id}});
const query = () => ({version: HEADLESS_CONTRACT_VERSION, operation: "systems.test-task", input: {hostIncarnationId: host, workspaceId, selection: {kind: "task", taskId}}});
const parsedQuery = readHeadlessSystemTestTaskRequest(query(), host); assert.ok(parsedQuery.ok);
const report = () => ({scope: profile.scope, status: "completed", sourceDigest: source.manifestDigest,
  cases: cases.map(id => ({id, outcome: "passed"})), counts: {passed: 8, failed: 0, notApplicable: 0},
  allocation: {created: true, disposed: true, records: 0, auditEntries: 0, storedBytes: 0, limitDenials: 0}});
const value = () => ({hostIncarnationId: host, taskId, fingerprint: fp, approvalRevision: 2, step: 1, source: rawSource(), profileId: profile.id,
  state: "succeeded", cancellationRequested: false, cleanup: "confirmed", progress: {phase: "finished", completedCases: 8, totalCases: 8}, report: report(),
  evidence: {artifactId: "artifact.reference-evidence", kind: "evidence", digest: "sha256:" + "c".repeat(64), mediaType, sizeBytes: 2000}, diagnostic: null});

test("private manifest-bound report data reuses all report controls without weakening the original full-source decoder", () => {
  assert.deepEqual(readHeadlessSystemTestReportForManifest(report(), source.manifestDigest), readHeadlessSystemTestReport(report(), source));
  for (const raw of [{...report(), sourceDigest: rawSource().lockDigest}, {...report(), counts: {passed: 0, failed: 0, notApplicable: 0}},
    {...report(), allocation: {...report().allocation, disposed: false}}, {...report(), cases: []}, {...report(), extra: "Synthetic private text"}]) {
    assert.equal(readHeadlessSystemTestReportForManifest(raw, source.manifestDigest), undefined);
    assert.equal(readHeadlessSystemTestReport(raw, source), undefined);
  }
  assert.equal(readHeadlessSystemTestReportForManifest(report(), "loose"), undefined);
  assert.equal(readHeadlessSystemTestReport(report(), {...source, entityType: "../foreign"}), undefined);
});

test("closed task replies bind read selections and the complete original Stop target", () => {
  const raw = {ok: true, value: value()}; assert.deepEqual(readHeadlessSystemTestTaskResult(raw, parsedQuery.request), raw);
  const cancel = readHeadlessSystemTestCancellationRequest({version: HEADLESS_CONTRACT_VERSION, operation: "systems.cancel-test", input: {
    hostIncarnationId: host, workspaceId, fingerprint: fp, approvalRevision: 2, step: 1, taskId}}, host); assert.ok(cancel.ok);
  assert.deepEqual(readHeadlessSystemTestTaskResult(raw, cancel.request), raw);
  for (const patch of [{fingerprint: "b".repeat(64)}, {approvalRevision: 3}, {step: 2}])
    assert.equal(readHeadlessSystemTestTaskResult(raw, {...cancel.request, input: {...cancel.request.input, ...patch}}).ok, false);
  for (const changed of [{...raw, localPath: "private"}, {...raw, code: "headless.forbidden"}, {ok: false, code: "PRIVATE exception"},
    {ok: false, code: "headless.forbidden", message: "PRIVATE"}, {...raw, value: {...raw.value, taskId: foreign}},
    {...raw, value: {...raw.value, source: {...raw.value.source, workspaceId: createWorkspaceId("workspace.foreign")}}}])
    assert.equal(readHeadlessSystemTestTaskResult(changed, parsedQuery.request).ok, false);
  for (const code of ["headless.forbidden", "headless.operation-unconfirmed", "headless.unsupported-operation"])
    assert.deepEqual(readHeadlessSystemTestTaskResult({ok: false, code}, parsedQuery.request), {ok: false, code});
});

test("exact test planning is detached and describes fixed JSON limits and scopes without enabling original public plans", () => {
  const raw = plan(), parsed = readHeadlessSystemTestPlanRequest(raw, host); assert.ok(parsed.ok); assert.deepEqual(parsed.request, raw);
  raw.input.entityType = "changed"; assert.equal(parsed.request.input.entityType, "service-request");
  const projected = projectHeadlessSystemTestPlanStep(parsed.request);
  assert.equal(projected.effect, "bounded-system-test"); assert.equal(projected.modelCalls, 0); assert.equal(projected.externalProviderCalls, 0);
  assert.equal(projected.executionReadiness, "not-checked"); assert.deepEqual(projected.requiredScopes, profile.requiredScopes);
  assert.equal(profile.limits.maxStoredBytes, 4 * 1024 * 1024); assert.equal(Object.isFrozen(profile.limits), true);
  assert.equal("hostIncarnationId" in projected.input, false); assert.equal("workspaceId" in projected.input, false);
  const scope = {hostIncarnationId: host, workspaceId}, original = {operation: "systems.create", name: "Example system", templateId: "reference.secured-data-review@1.0.0", idempotencyKey: taskId};
  assert.equal(parseHeadlessBuildPlanProposal({...scope, steps: [original]}, host).ok, true);
  assert.equal(parseHeadlessBuildPlanProposal({...scope, steps: [{operation: projected.operation, ...projected.input}]}, host, {allowLocalFileSave: true, allowSystemBuilds: true}).ok, false);
});

test("rejects extra authority, source text, paths, configurable limits, loose identities and active fields", () => {
  for (const patch of [{systemId: "../private"}, {buildId: "secret_private"}, {revisionId: " revision.one"}, {manifestDigest: "sha256:" + "B".repeat(64)},
    {lockDigest: "loose"}, {entityType: "../data"}, {profileId: "arbitrary-code"}, {maxStoredBytes: 99999999}, {permissions: ["security:admin"]},
    {serializedManifest: "unapproved"}, {path: "private/file"}, {idempotencyKey: "loose"}])
    assert.equal(readHeadlessSystemTestPlanRequest({...plan(), input: {...plan().input, ...patch}}, host).ok, false);
  assert.deepEqual(readHeadlessSystemTestPlanRequest(plan(), foreign), {ok: false, code: "headless.host-changed"});
  let calls = 0; const getter = {...plan(), get input(): never {calls++; throw Error("PRIVATE");}};
  assert.equal(readHeadlessSystemTestPlanRequest(getter, host).ok, false); assert.equal(calls, 0);
  // Entity names follow the original data schema, not display-label guesses.
  assert.equal(readHeadlessSystemTestPlanRequest({...plan(), input: {...plan().input, entityType: "token_records"}}, host).ok, true);
});

test("task selection and explicit Cancel retain exact host, workspace, step and task identities", () => {
  assert.deepEqual(parsedQuery.request, query());
  const byStep = {...query(), input: {...query().input, selection: {kind: "plan-step", fingerprint: fp, step: 1}}};
  assert.equal(readHeadlessSystemTestTaskRequest(byStep, host).ok, true);
  for (const selection of [{kind: "task", taskId, step: 1}, {kind: "task", taskId: "loose"}, {kind: "plan-step", fingerprint: fp, step: 0},
    {kind: "plan-step", fingerprint: fp, step: 9}, {kind: "plan-step", fingerprint: "bad", step: 1}])
    assert.equal(readHeadlessSystemTestTaskRequest({...query(), input: {...query().input, selection}}, host).ok, false);
  const cancel = {version: HEADLESS_CONTRACT_VERSION, operation: "systems.cancel-test", input: {hostIncarnationId: host, workspaceId,
    fingerprint: fp, approvalRevision: 2, step: 1, taskId}};
  assert.deepEqual(readHeadlessSystemTestCancellationRequest(cancel, host), {ok: true, request: cancel});
  for (const patch of [{taskId: "loose"}, {step: 0}, {approvalRevision: 0}, {buildId: "foreign"}])
    assert.equal(readHeadlessSystemTestCancellationRequest({...cancel, input: {...cancel.input, ...patch}}, host).ok, false);
});

test("accepts exact executed reports and only the two eligible not-applicable cases", () => {
  const full = report(); assert.deepEqual(readHeadlessSystemTestReport(full, source), full);
  full.cases[0].outcome = "failed"; assert.equal(readHeadlessSystemTestReport(full, source), undefined);
  const optional = report(); optional.cases[4].outcome = "not-applicable"; optional.cases[6].outcome = "not-applicable";
  optional.counts = {passed: 6, failed: 0, notApplicable: 2}; assert.deepEqual(readHeadlessSystemTestReport(optional, source), optional);
  optional.cases[0].outcome = "not-applicable"; optional.counts = {passed: 5, failed: 0, notApplicable: 3};
  assert.equal(readHeadlessSystemTestReport(optional, source), undefined);
});

test("preserves actual failure before allocation and finite partial failure without inventing a pass", () => {
  const beforeAllocation = {...report(), status: "failed", cases: [{id: "data-round-trip", outcome: "failed"}], counts: {passed: 0, failed: 1, notApplicable: 0},
    allocation: {...report().allocation, created: false}};
  assert.deepEqual(readHeadlessSystemTestReport(beforeAllocation, source), beforeAllocation);
  const partial = {...report(), status: "failed", cases: report().cases.slice(0, 2), counts: {passed: 2, failed: 0, notApplicable: 0}};
  assert.deepEqual(readHeadlessSystemTestReport(partial, source), partial);
  const unavailable = {...report(), status: "unavailable", cases: [], counts: {passed: 0, failed: 0, notApplicable: 0}, allocation: {...report().allocation, created: false}};
  assert.deepEqual(readHeadlessSystemTestReport(unavailable, source), unavailable);
});

test("refuses forged source, counts, case identity, completion and cleanup evidence", () => {
  const r = report();
  for (const patch of [{sourceDigest: "sha256:" + "d".repeat(64)}, {counts: {...r.counts, passed: 7}}, {cases: [...r.cases, r.cases[0]]},
    {cases: [r.cases[1], r.cases[0], ...r.cases.slice(2)]}, {cases: []}, {rawRecords: []}, {scope: "all-system-behavior"},
    {allocation: {...r.allocation, created: false}}, {allocation: {...r.allocation, disposed: false}}, {allocation: {...r.allocation, records: 1}},
    {allocation: {...r.allocation, storedBytes: 100}}, {allocation: {...r.allocation, limitDenials: 1}}, {allocation: {...r.allocation, limitDenials: Infinity}}])
    assert.equal(readHeadlessSystemTestReport({...r, ...patch}, source), undefined);
  let calls = 0; assert.equal(readHeadlessSystemTestReport({...r, get counts(): never {calls++; throw Error("PRIVATE");}}, source), undefined); assert.equal(calls, 0);
});

test("a successful task needs correlated report, cleanup and separate saved evidence metadata", () => {
  const raw = value(), parsed = readHeadlessSystemTestTaskValue(raw, parsedQuery.request); assert.deepEqual(parsed, raw); assert.ok(parsed);
  assert.notEqual(parsed.report, raw.report); raw.report.cases[0].outcome = "failed"; assert.equal(parsed.report?.cases[0].outcome, "passed");
  for (const patch of [{hostIncarnationId: foreign}, {taskId: foreign}, {source: {...rawSource(), workspaceId: createWorkspaceId("foreign")}},
    {report: null}, {evidence: null}, {cleanup: "pending"}, {cancellationRequested: true}, {progress: {phase: "finished", completedCases: 7, totalCases: 8}},
    {evidence: {...value().evidence, kind: "manifest"}}, {evidence: {...value().evidence, sizeBytes: 65537}}, {evidence: {...value().evidence, localPath: "private"}}])
    assert.equal(readHeadlessSystemTestTaskValue({...value(), ...patch}, parsedQuery.request), undefined);
});

test("pending, unavailable, cancellation and uncertain states remain distinct from successful qualification", () => {
  const queued = {...value(), state: "queued", cleanup: "not-allocated", progress: {phase: "queued", completedCases: 0, totalCases: 8}, report: null, evidence: null};
  assert.deepEqual(readHeadlessSystemTestTaskValue(queued, parsedQuery.request), queued);
  const running = {...queued, state: "running", cleanup: "pending", progress: {...queued.progress, phase: "checking-source"}};
  assert.deepEqual(readHeadlessSystemTestTaskValue(running, parsedQuery.request), running);
  const unknown = {...queued, state: "unconfirmed", cleanup: "pending", diagnostic: "ownership", progress: {...queued.progress, phase: "finished"}};
  assert.deepEqual(readHeadlessSystemTestTaskValue(unknown, parsedQuery.request), unknown);
  const cancelled = {...unknown, state: "cancelled", cleanup: "confirmed", cancellationRequested: true, diagnostic: null};
  assert.deepEqual(readHeadlessSystemTestTaskValue(cancelled, parsedQuery.request), cancelled);
  assert.equal(readHeadlessSystemTestTaskValue({...cancelled, report: report(), evidence: value().evidence, progress: value().progress}, parsedQuery.request), undefined);
  const unavailable = {...unknown, state: "unavailable", cleanup: "not-allocated", diagnostic: "build"};
  assert.deepEqual(readHeadlessSystemTestTaskValue(unavailable, parsedQuery.request), unavailable);
  assert.equal(readHeadlessSystemTestTaskValue({...unavailable, diagnostic: "PRIVATE exception details"}, parsedQuery.request), undefined);
  let calls = 0; const malicious = {...parsedQuery.request, get input(): never {calls++; throw Error("PRIVATE");}};
  assert.equal(readHeadlessSystemTestTaskValue(value(), malicious), undefined); assert.equal(calls, 0);
});

test("retains completed cases after evidence failure and distinguishes timeout from a user cancellation", () => {
  const evidenceFailure = {...value(), state: "failed", evidence: null, diagnostic: "evidence"};
  const observed = readHeadlessSystemTestTaskValue(evidenceFailure, parsedQuery.request);
  assert.deepEqual(observed, evidenceFailure); assert.equal(observed?.report?.status, "completed"); assert.equal(observed?.state, "failed");
  assert.equal(readHeadlessSystemTestTaskValue({...evidenceFailure, diagnostic: null}, parsedQuery.request), undefined);
  const timeout = {...value(), state: "failed", evidence: null, diagnostic: "deadline", report: {...report(), status: "cancelled",
    cases: report().cases.slice(0, 2), counts: {passed: 2, failed: 0, notApplicable: 0}}, progress: {phase: "finished", completedCases: 2, totalCases: 8}};
  assert.deepEqual(readHeadlessSystemTestTaskValue(timeout, parsedQuery.request), timeout);
  assert.equal(timeout.cancellationRequested, false);
  assert.equal(readHeadlessSystemTestTaskValue({...timeout, state: "succeeded"}, parsedQuery.request), undefined);
});
