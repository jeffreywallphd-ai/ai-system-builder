import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { createControlPlaneTestEnvironment } from "./control-plane-test-environment.mjs";

test("controller environment removes only its inherited worker marker and owns the copy", () => {
  const before = Object.freeze({ NODE_TEST_CONTEXT: "child-v8", NODE_TEST_CONTEXT_EXTRA: "preserved",
    NODE_OPTIONS: "--preserve-symlinks", PYTHON: "synthetic-python", OTHER_SETTING: "kept", TEMP: "old", TMP: "old" });
  const actual = createControlPlaneTestEnvironment(before, "new-temp");
  assert.notEqual(actual, before);
  assert.deepEqual(actual, { NODE_TEST_CONTEXT_EXTRA: "preserved", NODE_OPTIONS: "--preserve-symlinks",
    PYTHON: "synthetic-python", OTHER_SETTING: "kept", TEMP: "new-temp", TMP: "new-temp" });
  assert.equal(before.NODE_TEST_CONTEXT, "child-v8");
  assert.equal(before.TEMP, "old");
  assert.equal(before.TMP, "old");
  assert.deepEqual(createControlPlaneTestEnvironment({ PYTHON: "kept" }, "fixed"), {
    PYTHON: "kept", TEMP: "fixed", TMP: "fixed",
  });
});

test("clean controller environment executes real nested regressions instead of silently skipping them", () => {
  const temporary = path.resolve(".local-codex/t");
  mkdirSync(temporary, { recursive: true });
  const python = process.env.PYTHON ?? (process.platform === "win32" ? "python" : "python3");
  const inherited = { ...process.env, NODE_TEST_CONTEXT: "child-v8",
    PYTHONPATH: [path.resolve("dev-tools/helpers/tests"), path.resolve("dev-tools/helpers")].join(path.delimiter) };
  const args = ["-B", "-m", "unittest",
    "test_control_plane_checkpoint_copy.CheckpointCopyRoutingTests.test_registered_command_executes_the_real_filesystem_regressions"];
  const execute = env => spawnSync(python, args, { cwd: process.cwd(), env,
    encoding: "utf8", windowsHide: true, timeout: 15000, maxBuffer: 256 * 1024 });
  const skipped = execute({ ...inherited, TEMP: temporary, TMP: temporary });
  assert.equal(skipped.error, undefined);
  assert.notEqual(skipped.status, 0);
  assert.match(skipped.stdout + skipped.stderr, /node:test run\(\) is being called recursively/);

  const executed = execute(createControlPlaneTestEnvironment(inherited, temporary));
  assert.equal(executed.error, undefined);
  assert.equal(executed.status, 0, (executed.stdout + executed.stderr).slice(-2000));
  assert.match(executed.stdout + executed.stderr, /Ran 1 test/);
  assert.match(executed.stdout + executed.stderr, /\bOK\b/);
  assert.equal(inherited.NODE_TEST_CONTEXT, "child-v8");
});
