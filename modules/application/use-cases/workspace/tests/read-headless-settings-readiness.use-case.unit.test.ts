import assert from "node:assert/strict";
import {test} from "node:test";

import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {ReadHeadlessSettingsReadinessUseCase} from "../read-headless-settings-readiness.use-case";

const hostIncarnationId = "41155d53-5771-4870-b31d-574bb19dfb02";
assert.ok(isHeadlessHostIncarnationId(hostIncarnationId));
const target = {hostIncarnationId, workspaceId: createWorkspaceId("settings-fixture-workspace")};
const keys = ["runtime.python.defaultDevice", "runtime.python.defaultTorchDtype", "runtime.imageGeneration.gpuType"];
const stored = [{key: keys[0]!, configured: false}, {key: keys[1]!, configured: true, value: "bfloat16"},
  {key: keys[2]!, configured: true, value: "cpu"}];
const denied = {ok: false, code: "headless.forbidden"};
const unavailable = {ok: false, code: "headless.unavailable"};

test("the Settings projection resolves defaults and reads only allowed preferences", async () => {
  let applied = 0;
  const owner = new ReadHeadlessSettingsReadinessUseCase({settings: {async readValues(input) {
    assert.deepEqual(input, {keys});
    applied++;
    return stored;
  }}});
  assert.deepEqual(await owner.execute(target, () => false), denied);
  assert.equal(applied, 0);
  assert.deepEqual(await owner.execute(target, () => true), {ok: true, value: {...target, pythonDevice: "auto",
    pythonDtype: "bfloat16", imageGpuType: "cpu", pythonRuntimeStatus: "not-checked"}});
  assert.equal(applied, 1);
});

test("the original Settings read cannot disclose a result after authorization ends", async () => {
  let live = true;
  const owner = new ReadHeadlessSettingsReadinessUseCase({settings: {async readValues() {live = false; return stored;}},
    readPythonStatus() {assert.fail("No lifecycle read after authority loss.");}});
  assert.deepEqual(await owner.execute(target, () => live), denied);
  live = true;
  const later = new ReadHeadlessSettingsReadinessUseCase({settings: {async readValues() {return stored;}}, readPythonStatus() {
    live = false;
    return "ready";
  }});
  assert.deepEqual(await later.execute(target, () => live), denied);
});

test("invalid source values and incomplete settings fail closed", async () => {
  for (const values of [[stored[0]!, stored[2]!], [stored[0]!, stored[0]!, stored[2]!],
    [stored[0]!, {...stored[1]!, value: "C:/local-runtime"}, stored[2]!],
    [stored[0]!, {...stored[1]!, maskedValue: "private"}, stored[2]!],
    [stored[0]!, {...stored[1]!, key: "huggingface.token"}, stored[2]!]]) {
    const owner = new ReadHeadlessSettingsReadinessUseCase({settings: {async readValues() {return values;}}});
    assert.deepEqual(await owner.execute(target, () => true), unavailable);
  }
  const owner = new ReadHeadlessSettingsReadinessUseCase({settings: {async readValues() {return stored;}},
    readPythonStatus: () => "internal failure at C:/fixture"});
  assert.deepEqual(await owner.execute(target, () => true), unavailable);
});
