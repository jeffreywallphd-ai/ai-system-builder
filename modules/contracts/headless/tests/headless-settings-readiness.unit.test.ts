import assert from "node:assert/strict";
import {test} from "node:test";

import {HEADLESS_CONTRACT_VERSION as version, isHeadlessHostIncarnationId, parseHeadlessReadRequest, readHeadlessSettingsReadinessValue} from "..";
import {createWorkspaceId} from "../../workspace";

const hostIncarnationId = "41155d53-5771-4870-b31d-574bb19dfb02";
assert.ok(isHeadlessHostIncarnationId(hostIncarnationId));
const target = {hostIncarnationId, workspaceId: createWorkspaceId("settings-fixture-workspace")};
const request = {version, operation: "settings.readiness", input: target} as const;
const invalid = {ok: false, code: "headless.invalid-request"};

test("Settings readiness only accepts the exact current host and workspace target", () => {
  assert.deepEqual(parseHeadlessReadRequest(request, hostIncarnationId), {ok: true, request});
  assert.deepEqual(parseHeadlessReadRequest({...request, input: {...target, keys: ["huggingface.token"]}}, hostIncarnationId), invalid);
  assert.deepEqual(parseHeadlessReadRequest({...request, input: {...target, role: "owner"}}, hostIncarnationId), invalid);
  assert.deepEqual(parseHeadlessReadRequest({...request, input: {...target, workspaceId: "/workspace"}}, hostIncarnationId), invalid);
  const another = "9a9ae435-263b-434f-8e3c-946218d6ff48";
  assert.ok(isHeadlessHostIncarnationId(another));
  assert.deepEqual(parseHeadlessReadRequest(request, another), {ok: false, code: "headless.host-changed"});
});

test("Settings readiness values exclude raw faults, paths and unauthorized metadata", () => {
  const value = {...target, pythonDevice: "cuda", pythonDtype: "float16", imageGpuType: "nvidia", pythonRuntimeStatus: "ready"};
  const accepted = readHeadlessSettingsReadinessValue(value, target);
  assert.deepEqual(accepted, value);
  assert.ok(Object.isFrozen(accepted));
  for (const raw of [{...value, workspaceId: "foreign-workspace"}, {...value, pythonRuntimeStatus: "runtime/provider failed"},
    {...value, pythonDtype: "automatic"}, {...value, runtimePath: "C:/fixture"}, {...value, configuredProvider: "fixture"}])
    assert.equal(readHeadlessSettingsReadinessValue(raw, target), undefined);
  let getterReads = 0;
  const active = {...value, get pythonDevice() {getterReads++; return "cuda";}};
  assert.equal(readHeadlessSettingsReadinessValue(active, target), undefined);
  assert.equal(getterReads, 0);
});
