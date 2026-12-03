import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {createWorkspaceId} from "../../workspace";
import {readHeadlessPlanStepResult, type HeadlessPlanStepTarget} from "../headless-plan-step-wire";
import type {HeadlessHostIncarnationId} from "../headless-protocol";

const exact: HeadlessPlanStepTarget = {hostIncarnationId: randomUUID() as HeadlessHostIncarnationId,
  workspaceId: createWorkspaceId("workspace.build-result"), fingerprint: "a".repeat(64), approvalRevision: 2, step: 1};
const caps = {allowLocalFileSave: false, allowSystemBuilds: true};
const result = () => ({ok: true, value: {kind: "started", operation: "systems.request-build", fingerprint: exact.fingerprint,
  approvalRevision: 2, step: 1, expiresAt: 10000, reference: {workspaceId: exact.workspaceId,
    systemId: "system.equipment-form", revisionId: "revision.equipment-form.2", buildId: randomUUID()}}});

test("build start and replay expose exact original identities only with separate build support", () => {
  for (const kind of ["started", "replayed"]) {
    const value = result(); value.value.kind = kind;
    assert.deepEqual(readHeadlessPlanStepResult(value, exact, caps), value);
    for (const options of [undefined, {...caps, allowSystemBuilds: false}, {allowLocalFileSave: false, allowSystemDesignChanges: true}])
      assert.equal(readHeadlessPlanStepResult(value, exact, options).ok, false);
    for (const patch of [{step: 2}, {approvalRevision: 3}, {fingerprint: "b".repeat(64)}, {expiresAt: 0},
      {kind: "committed"}, {kind: "succeeded"}, {operation: "systems.build"}, {localPath: "private/cache"}])
      assert.equal(readHeadlessPlanStepResult({...value, value: {...value.value, ...patch}}, exact, caps).ok, false);
    for (const patch of [{workspaceId: createWorkspaceId("workspace.foreign")}, {systemId: "../foreign"},
      {revisionId: "private\\revision"}, {buildId: "C:/private"}, {localPath: "private/cache"},
      {systemId: " token_private"}, {buildId: " secret_private"}])
      assert.equal(readHeadlessPlanStepResult({...value, value: {...value.value, reference: {...value.value.reference, ...patch}}}, exact, caps).ok, false);
    for (const key of ["workspaceId", "systemId", "revisionId", "buildId"]) {
      const reference: Record<string, unknown> = {...value.value.reference}; delete reference[key];
      assert.equal(readHeadlessPlanStepResult({...value, value: {...value.value, reference}}, exact, caps).ok, false);
    }
  }
});

test("definite build non-start needs explicit build support and never claims a successful build", () => {
  const value = {ok: false, code: "headless.not-started"};
  assert.deepEqual(readHeadlessPlanStepResult(value, exact, caps), value);
  assert.notDeepEqual(readHeadlessPlanStepResult(value, exact), value);
  assert.notDeepEqual(readHeadlessPlanStepResult({...value, reference: result().value.reference}, exact, caps), value);
});
