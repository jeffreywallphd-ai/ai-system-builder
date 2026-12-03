import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {createWorkspaceId} from "../../workspace";
import {readHeadlessPlanStepResult, type HeadlessPlanStepTarget} from "../headless-plan-step-wire";
import type {HeadlessHostIncarnationId} from "../headless-protocol";

const exact: HeadlessPlanStepTarget = {hostIncarnationId: randomUUID() as HeadlessHostIncarnationId,
  workspaceId: createWorkspaceId("workspace.test-result"), fingerprint: "a".repeat(64), approvalRevision: 2, step: 1};
const caps = {allowLocalFileSave: false, allowSystemTests: true};
const result = () => ({ok: true, value: {kind: "started", operation: "systems.test-build", fingerprint: exact.fingerprint,
  approvalRevision: 2, step: 1, expiresAt: 10000, reference: {workspaceId: exact.workspaceId, taskId: randomUUID()}}});

test("test admission and replay expose only a scoped original task reference behind the separate capability", () => {
  for (const kind of ["started", "replayed"]) {
    const value = result(); value.value.kind = kind;
    assert.deepEqual(readHeadlessPlanStepResult(value, exact, caps), value);
    for (const options of [undefined, {...caps, allowSystemTests: false}, {allowLocalFileSave: false, allowSystemBuilds: true}])
      assert.equal(readHeadlessPlanStepResult(value, exact, options).ok, false);
    for (const patch of [{step: 2}, {approvalRevision: 3}, {fingerprint: "b".repeat(64)}, {expiresAt: 0},
      {kind: "committed"}, {kind: "succeeded"}, {operation: "systems.test"}, {report: {passed: true}}])
      assert.equal(readHeadlessPlanStepResult({...value, value: {...value.value, ...patch}}, exact, caps).ok, false);
    for (const patch of [{workspaceId: createWorkspaceId("workspace.foreign")}, {taskId: "../private"},
      {taskId: "C:/private"}, {taskId: " secret_private"}, {evidence: "private/cache"}])
      assert.equal(readHeadlessPlanStepResult({...value, value: {...value.value, reference: {...value.value.reference, ...patch}}}, exact, caps).ok, false);
    for (const key of ["workspaceId", "taskId"]) {
      const reference: Record<string, unknown> = {...value.value.reference}; delete reference[key];
      assert.equal(readHeadlessPlanStepResult({...value, value: {...value.value, reference}}, exact, caps).ok, false);
    }
    (value.value.reference as {taskId: string}).taskId = randomUUID();
    assert.equal(readHeadlessPlanStepResult(value, {...exact, step: 2}, caps).ok, false);
  }
});
