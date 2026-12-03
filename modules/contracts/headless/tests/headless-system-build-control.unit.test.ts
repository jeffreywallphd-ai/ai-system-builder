import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {createWorkspaceId} from "../../workspace";
import {readHeadlessSystemBuildCancellationRequest, readHeadlessSystemBuildCancellationResult} from "../headless-system-build-control";
import {HEADLESS_MAX_BUILD_PLAN_STEPS} from "../headless-system-management";
import type {HeadlessHostIncarnationId} from "../headless-protocol";

const host = randomUUID() as HeadlessHostIncarnationId;
const request = () => ({version: "aisb-headless-v1", operation: "systems.cancel-build", input: {hostIncarnationId: host,
  workspaceId: createWorkspaceId("workspace.build-cancel"), fingerprint: "a".repeat(64), approvalRevision: 2, step: 1, buildId: randomUUID()}});
test("explicit build Cancel has one closed original target and no execution payload", () => {
  const raw = request(), parsed = readHeadlessSystemBuildCancellationRequest(raw, host); assert.ok(parsed.ok);
  assert.deepEqual(parsed.request, raw); assert.ok(Object.isFrozen(parsed.request.input));
  for (const patch of [{step: 0}, {step: HEADLESS_MAX_BUILD_PLAN_STEPS + 1}, {approvalRevision: 0}, {approvalRevision: 2.5}, {fingerprint: "b"},
    {buildId: "../private"}, {hostIncarnationId: "bad"}, {workspaceId: ""}, {actorId: "other"}, {profile: {}}, {contextQuery: "private"}])
    assert.equal(readHeadlessSystemBuildCancellationRequest({...raw, input: {...raw.input, ...patch}}, host).ok, false);
  assert.equal(readHeadlessSystemBuildCancellationRequest({...raw, operation: "plan.run-step"}, host).ok, false);
  assert.equal(readHeadlessSystemBuildCancellationRequest({...raw, input: {...raw.input, hostIncarnationId: randomUUID()}}, host).ok, false);
  let reads = 0;
  for (const value of [{...raw, input: Object.defineProperty({...raw.input}, "buildId", {get() {reads++; return raw.input.buildId;}, enumerable: true})}])
    assert.equal(readHeadlessSystemBuildCancellationRequest(value, host).ok, false);
  assert.equal(reads, 0);
});
test("Cancel replies correlate every original target and do not claim worker cleanup", () => {
  const parsed = readHeadlessSystemBuildCancellationRequest(request(), host); assert.ok(parsed.ok);
  const target = parsed.request.input;
  for (const state of ["cancelled", "succeeded", "failed"]) {
    const reply = {ok: true, operation: "systems.cancel-build", value: {...target, systemId: "system.form", revisionId: "revision.form.1",
      state, cancellationAccepted: state === "cancelled"}};
    const {hostIncarnationId: _host, ...value} = reply.value; const closed = {...reply, value};
    assert.deepEqual(readHeadlessSystemBuildCancellationResult(closed, target), closed);
    for (const patch of [{step: 2}, {approvalRevision: 3}, {fingerprint: "b".repeat(64)}, {buildId: randomUUID()},
      {workspaceId: "workspace.foreign"}, {systemId: "../private"}, {revisionId: "C:/private"}, {state: "running"},
      {cancellationAccepted: state !== "cancelled"}, {cleanupConfirmed: true}, {localPath: "private"}])
      assert.equal(readHeadlessSystemBuildCancellationResult({...closed, value: {...value, ...patch}}, target).ok, false);
  }
});
