import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdtempSync, mkdirSync, realpathSync, rmSync, symlinkSync} from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {modelWindowRuntimeEnvironment} from "../visual-composer/headless-model-window-profile";
import {inspectPretrainedSystemInput, pretrainedSystemAcquisition, pretrainedSystemRuntimeEnvironment, pretrainedSystemSeedEnvironment,
  PRETRAINED_SYSTEM_ACQUISITION_KEY as key, PRETRAINED_SYSTEM_MODEL_ID, requirePretrainedSystemProfile} from "../visual-composer/headless-pretrained-system-fixture";

const acquisition = ".local-codex/model-qualification/qwen-11111111-2222-3333-4444-555555555555/acquisition.json";
const verified = {modelRelativeDirectory: path.posix.dirname(acquisition), modelId: PRETRAINED_SYSTEM_MODEL_ID,
  provider: "huggingface" as const, displayName: "Qualified Qwen 0.5B input", profile: "approved-qwen05" as const};

test("pretrained selection admits only a passive already-downloaded Qwen acquisition", () => {
  assert.equal(pretrainedSystemAcquisition({[key]: acquisition}), acquisition);
  for (const input of [undefined, [], {}, Object.create({[key]: acquisition}), {[key]: "C:/arbitrary/model"},
    {[key]: acquisition.replace("qwen-", "qwen15-")}, {[key]: acquisition.replace("/acquisition", "/../acquisition")},
    {[key]: ".local-codex/training-inputs/tiny-11111111-2222-3333-4444-555555555555/input.json"}])
    assert.throws(() => pretrainedSystemAcquisition(input));
  let traps = 0;
  assert.throws(() => pretrainedSystemAcquisition(new Proxy({}, {getOwnPropertyDescriptor() {traps++; throw Error();}})));
  assert.throws(() => pretrainedSystemAcquisition(Object.defineProperty({}, key, {get() {traps++; throw Error();}})));
  assert.equal(traps, 0);
});

test("input inspection uses original fixed-profile verification without forwarding secrets or Tiny overrides", () => {
  let calls = 0;
  const input = {[key]: acquisition, SystemRoot: "C:/Windows", HF_TOKEN: "synthetic-secret",
    VISUAL_COMPOSER_TRAINING_INPUT_SHA256: "a".repeat(64)};
  const result = inspectPretrainedSystemInput(input, env => {
    calls++; assert.equal(env.VISUAL_COMPOSER_TRAINING_MODEL_ACQUISITION, acquisition);
    assert.equal(env.SystemRoot, input.SystemRoot); assert.equal(env.HF_TOKEN, undefined);
    assert.equal(env.VISUAL_COMPOSER_TRAINING_INPUT_SHA256, undefined); return verified;
  });
  assert.equal(calls, 1); assert.deepEqual(result, verified); assert.ok(Object.isFrozen(result));
  assert.equal(input.HF_TOKEN, "synthetic-secret"); assert.ok(input.VISUAL_COMPOSER_TRAINING_INPUT_SHA256);
});

test("different model, directory, supplier or generated profile cannot count as the pinned pretrained input", () => {
  for (const change of [{modelId: "different/model"}, {modelRelativeDirectory: ".local-codex/other"},
    {provider: "unknown"}, {profile: "generated-tiny-qwen2-v1"}])
    assert.throws(() => inspectPretrainedSystemInput({[key]: acquisition}, () => ({...verified, ...change}) as typeof verified));
  let called = false;
  assert.throws(() => inspectPretrainedSystemInput(Object.defineProperty({[key]: acquisition}, "PATH", {get() {throw Error();}}),
    () => {called = true; return verified;})); assert.equal(called, false);
});

test("runtime patch preserves original packaged worker and offline loading without any model-effect entry", () => {
  const root = path.resolve("Synthetic workspace with spaces");
  const env = pretrainedSystemRuntimeEnvironment(root, {[key]: acquisition});
  assert.ok(Object.isFrozen(env)); assert.equal(env.NODE_ENV, "test");
  assert.equal(env.AISB_HEADLESS_SYSTEM_QUALIFICATION, "1"); assert.equal(env.AISB_HEADLESS_DATASET_QUALIFICATION, "1");
  for (const field of ["HF_HUB_OFFLINE", "TRANSFORMERS_OFFLINE", "HF_DATASETS_OFFLINE", "PIP_NO_INDEX"]) assert.equal(env[field as keyof typeof env], "1");
  assert.equal(path.resolve(env.PYTHON_RUNTIME_WORKER_DIR, env.PYTHON_RUNTIME_ARGS.slice(3)),
    path.join(root, "dev-tools/scripts/qualification/visual-composer/headless-dataset-runtime-worker.py"));
  assert.ok(env.PYTHON_RUNTIME_COMMAND.endsWith(path.join("artifacts/tmp/lancedb-python312-ai-runtime/Scripts/python.exe")));
  for (const field of ["HF_TOKEN", "ASB_RUN_PUBLIC_MODEL_HOST_QUALIFICATION", "PYTHON_RUNTIME_LOCAL_TRAINING_BOOT", "CUDA_VISIBLE_DEVICES"])
    assert.equal((env as Record<string, unknown>)[field], undefined);
});

test("only a physical current-run Model profile can receive the input reference", () => {
  const parent = realpathSync(os.tmpdir()), root = realpathSync(mkdtempSync(path.join(parent, "pretrained-system-unit-")));
  const run = "synthetic-pretrained-system-unit-qualification";
  const runKey = createHash("sha256").update(run).digest("hex").slice(0, 16);
  try {
    const profile = path.join(root, "artifacts/qualification/visual-composer/d", runKey, "desktop/headless-model-reveal");
    mkdirSync(profile, {recursive: true}); assert.equal(requirePretrainedSystemProfile(root, profile, run), profile);
    for (const other of [root, path.dirname(profile), profile.replace(runKey, "not-a-run"),
      profile.replace("headless-model-reveal", "headless-plan-review")]) assert.throws(() => requirePretrainedSystemProfile(root, other, run));
    for (const wrongRun of [undefined, "", "short", "a-different-current-run-qualification"])
      assert.throws(() => requirePretrainedSystemProfile(root, profile, wrongRun));
    assert.throws(() => requirePretrainedSystemProfile(root, profile + path.sep + ".", run));
    const link = path.join(root, "alias"); symlinkSync(path.dirname(profile), link, "junction");
    assert.throws(() => requirePretrainedSystemProfile(root, path.join(link, "headless-model-reveal"), run));
  } finally {
    assert.equal(path.dirname(root), parent); assert.ok(path.basename(root).startsWith("pretrained-system-unit-"));
    assert.equal(realpathSync(root), root); rmSync(root, {recursive: true});
  }
});

test("real-model merge replaces all synthetic worker selections and restores the original cold startup", () => {
  const root = realpathSync(process.cwd()), original = modelWindowRuntimeEnvironment(root, process.execPath);
  assert.equal(original.PYTHON_RUNTIME_STARTUP_TIMEOUT_MS, "15000");
  const actual = {...original, ...pretrainedSystemRuntimeEnvironment(root, {[key]: acquisition})};
  assert.equal(actual.PYTHON_RUNTIME_STARTUP_TIMEOUT_MS, "60000");
  assert.notEqual(actual.PYTHON_RUNTIME_COMMAND, original.PYTHON_RUNTIME_COMMAND);
  assert.notEqual(actual.PYTHON_RUNTIME_ARGS, original.PYTHON_RUNTIME_ARGS);
  assert.notEqual(actual.PYTHON_RUNTIME_WORKER_DIR, original.PYTHON_RUNTIME_WORKER_DIR);
  assert.equal(original.PYTHON_RUNTIME_STARTUP_TIMEOUT_MS, "15000");
});

test("the actual input-seed merge forwards the exact current run while preserving the minimal runtime", () => {
  const root = realpathSync(process.cwd()), original = modelWindowRuntimeEnvironment(root, process.execPath);
  const runtime = {...original, ...pretrainedSystemRuntimeEnvironment(root, {[key]: acquisition})};
  const run = "synthetic-current-pretrained-system-qualification", workspace = "workspace_synthetic";
  assert.equal((runtime as NodeJS.ProcessEnv).VISUAL_COMPOSER_QUALIFICATION_RUN_ID, undefined);
  const seed = pretrainedSystemSeedEnvironment(runtime, run, workspace);
  assert.equal(seed.VISUAL_COMPOSER_QUALIFICATION_RUN_ID, run);
  assert.equal(seed.AISB_QUALIFICATION_WORKSPACE, workspace); assert.equal(seed.ELECTRON_RUN_AS_NODE, "1");
  assert.equal(seed[key], acquisition); assert.equal(seed.PYTHON_RUNTIME_STARTUP_TIMEOUT_MS, "60000");
  assert.equal(seed.HF_HUB_OFFLINE, "1"); assert.equal(seed.HF_TOKEN, undefined); assert.ok(Object.isFrozen(seed));
  assert.equal((runtime as NodeJS.ProcessEnv).VISUAL_COMPOSER_QUALIFICATION_RUN_ID, undefined);
  for (const bad of [undefined, "", "short", "../wrong-current-run-qualification"])
    assert.throws(() => pretrainedSystemSeedEnvironment(runtime, bad, workspace));
});
