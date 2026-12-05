import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {existsSync, linkSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync} from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {modelWindowRuntimeEnvironment} from "../visual-composer/headless-model-window-profile";
import {inspectPretrainedSystemInput, pretrainedSystemAcquisition, pretrainedSystemRuntimeEnvironment, pretrainedSystemSeedEnvironment,
  PRETRAINED_SYSTEM_ACQUISITION_KEY as key, PRETRAINED_SYSTEM_MODEL_ID, PRETRAINED_SYSTEM_FILES, PRETRAINED_SYSTEM_REVISION,
  pretrainedSystemSnapshot, requirePretrainedSystemProfile, stageVerifiedPretrainedCache, readPretrainedRuntimeDiagnostics} from "../visual-composer/headless-pretrained-system-fixture";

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

function cacheFixture() {
  const parent = realpathSync(os.tmpdir()), root = realpathSync(mkdtempSync(path.join(parent, "pretrained-cache-unit-")));
  const run = "synthetic-pretrained-cache-unit-qualification";
  const key = createHash("sha256").update(run).digest("hex").slice(0, 16);
  const profile = path.join(root, "artifacts/qualification/visual-composer/d", key, "desktop/headless-model-reveal");
  const source = path.join(root, "borrowed"), cache = path.join(profile, "unused-model-cache");
  mkdirSync(cache, {recursive: true}); mkdirSync(source);
  const files: Record<string, readonly [number, string]> = {};
  for (const name of Object.keys(PRETRAINED_SYSTEM_FILES)) {
    const bytes = Buffer.from(`synthetic-${name}`); writeFileSync(path.join(source, name), bytes);
    files[name] = [bytes.length, createHash("sha256").update(bytes).digest("hex")];
  }
  let sourceChecks = 0;
  const verifySource = () => {
    sourceChecks++;
    for (const [name, [bytes, sha]] of Object.entries(files)) {
      const body = readFileSync(path.join(source, name)); assert.equal(body.length, bytes);
      assert.equal(createHash("sha256").update(body).digest("hex"), sha);
    }
  };
  const app = {process: () => ({pid: 10001}), async evaluate<R>(): Promise<R> {
    return {pid: 10002, parentPid: 10001, profile} as R;
  }};
  const proof = {status: "passed", mainPid: 10002, launchedPid: 10001, mainExitCode: 0, willQuitAcknowledged: true,
    physicalWorkersObserved: 1, physicalWorkersNativeObserved: 1, physicalWorkersPidAbsenceObserved: 0, physicalWorkersAlive: 0, failures: 0};
  return {root, profile, source, cache, run, files, verifySource, app, proof, checks: () => sourceChecks,
    async stage() {return stageVerifiedPretrainedCache(root, profile, run, source, files, verifySource);},
    teardown() {assert.equal(path.dirname(root), parent); assert.ok(path.basename(root).startsWith("pretrained-cache-unit-"));
      assert.equal(realpathSync(root), root); rmSync(root, {recursive: true});}};
}

test("the real cache pins are bounded and immutable; synthetic files qualify only file operations", () => {
  assert.equal(Object.keys(PRETRAINED_SYSTEM_FILES).length, 8);
  assert.ok(Object.values(PRETRAINED_SYSTEM_FILES).reduce((sum, [bytes]) => sum + bytes, 0) <= 1024 ** 3);
  for (const value of Object.values(PRETRAINED_SYSTEM_FILES)) assert.ok(Object.isFrozen(value));
  assert.equal(PRETRAINED_SYSTEM_REVISION.length, 40);
});

test("cache staging uses the original HF layout and retires only its copies after exact native shutdown proof", async () => {
  const f = cacheFixture();
  try {
    writeFileSync(path.join(f.cache, "keep-marker.json"), "{}");
    const staged = await f.stage(); assert.equal(staged.snapshot, pretrainedSystemSnapshot(f.profile));
    const repository = path.dirname(path.dirname(staged.snapshot));
    assert.equal(readFileSync(path.join(repository, "refs/main"), "utf8"), PRETRAINED_SYSTEM_REVISION);
    await staged.verify(); const retire = await staged.bindOriginalApp(f.app);
    await assert.rejects(staged.bindOriginalApp(f.app));
    await retire(f.proof); assert.equal(existsSync(repository), false);
    assert.equal(existsSync(path.join(f.cache, "keep-marker.json")), true);
    f.verifySource(); assert.ok(f.checks() >= 4); await assert.rejects(retire(f.proof));
  } finally {f.teardown();}
});

test("wrong or incomplete shutdown cannot remove the staged input or acquire another cleanup attempt", async () => {
  for (const change of [{status: "failed"}, {mainPid: 90000}, {launchedPid: 90001}, {mainExitCode: 1},
    {willQuitAcknowledged: false}, {physicalWorkersNativeObserved: 0}, {physicalWorkersPidAbsenceObserved: 1},
    {physicalWorkersAlive: 1}, {failures: 1}]) {
    const f = cacheFixture();
    try {
      const staged = await f.stage(), retire = await staged.bindOriginalApp(f.app);
      await assert.rejects(retire({...f.proof, ...change})); assert.ok(existsSync(staged.snapshot));
      await assert.rejects(retire(f.proof)); f.verifySource();
    } finally {f.teardown();}
  }
});

test("changed staged bytes, links, unknown files and source drift retain all staged storage", async () => {
  for (const change of ["bytes", "link", "unknown", "source"] as const) {
    const f = cacheFixture();
    try {
      const staged = await f.stage(), retire = await staged.bindOriginalApp(f.app);
      const file = path.join(staged.snapshot, "config.json");
      if (change === "bytes") writeFileSync(file, "changed");
      if (change === "link") linkSync(file, path.join(f.cache, "extra-link"));
      if (change === "unknown") writeFileSync(path.join(staged.snapshot, "unknown.py"), "synthetic");
      if (change === "source") writeFileSync(path.join(f.source, "config.json"), "changed");
      await assert.rejects(staged.verify()); await assert.rejects(retire(f.proof)); assert.ok(existsSync(staged.snapshot));
    } finally {f.teardown();}
  }
});

test("a foreign run, unknown source file set, oversized input and existing repository refuse staging", async () => {
  const f = cacheFixture();
  try {
    await assert.rejects(stageVerifiedPretrainedCache(f.root, f.profile, "another-current-pretrained-qualification", f.source, f.files, f.verifySource));
    await assert.rejects(stageVerifiedPretrainedCache(f.root, f.profile, f.run, f.source, {...f.files, "unknown.py": [1, "a".repeat(64)]}, f.verifySource));
    await assert.rejects(stageVerifiedPretrainedCache(f.root, f.profile, f.run, f.source,
      {...f.files, "model.safetensors": [1024 ** 3, "a".repeat(64)]}, f.verifySource));
    const staged = await f.stage(); await assert.rejects(f.stage()); await staged.verify(); f.verifySource();
  } finally {f.teardown();}
});

test("runtime failure diagnostics retain original fixed codes and numbers without private log content", () => {
  const secret = "synthetic-private-value-and-path";
  const event = {event: "runtime.task.failed", taskType: "conversation-text-generation", diagnosticClass: "GenerationInsufficientResourcesError",
    errorCode: "task_failed", stage: "generation", privateDetails: secret};
  const input = {ok: true, value: {healthy: true, supervisorStatus: "ready", generationCapacity: {availableSystemMemoryBytes: 123456},
    logs: [{message: "Python runtime stdout: " + JSON.stringify(event)}, {message: secret}]}};
  const before = JSON.stringify(input), value = readPretrainedRuntimeDiagnostics(input);
  assert.deepEqual(value.failures, [{error_code: "task_failed", error_class: "GenerationInsufficientResourcesError", stage: "generation"}]);
  assert.equal(value.available_memory_bytes, 123456); assert.equal(value.observed_log_entries, 1);
  assert.equal(JSON.stringify(value).includes(secret), false); assert.ok(Buffer.byteLength(JSON.stringify(value)) < 4096);
  assert.equal(JSON.stringify(input), before);
});

test("diagnostics reject active, malformed, excessive and unknown log fields without leaking them", () => {
  let traps = 0;
  const active = Object.defineProperty({}, "value", {get() {traps++; throw Error();}});
  const proxy = new Proxy({}, {getOwnPropertyDescriptor() {traps++; throw Error();}});
  for (const raw of [active, proxy, undefined, {ok: true, value: {logs: Array(201).fill({message: "ignored"})}},
    {ok: true, value: {logs: [{message: "x".repeat(8193)}]}}]) assert.deepEqual(readPretrainedRuntimeDiagnostics(raw).failures, []);
  assert.equal(traps, 0);
  const privateValue = "untrusted-private-code";
  const result = readPretrainedRuntimeDiagnostics({ok: true, value: {supervisorStatus: privateValue,
    generationCapacity: {availableSystemMemoryBytes: Infinity}, logs: [{message: "Python runtime stdout: " + JSON.stringify({
      event: "runtime.task.failed", taskType: "conversation-text-generation", errorCode: privateValue,
      diagnosticClass: privateValue, stage: privateValue})}]}});
  assert.deepEqual(result.failures, [{error_code: "other", error_class: "other", stage: "unknown"}]);
  assert.equal(result.available_memory_bytes, null); assert.equal(result.supervisor_status, "unknown");
  assert.equal(JSON.stringify(result).includes(privateValue), false);
});
