import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { link, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {execFileSync} from "node:child_process";
import { test, type TestContext } from "node:test";
import {createPythonRuntimeSupervisor, createBoundedLocalTrainingStartupProfile} from "../../../../modules/adapters/runtime/python/supervisor/createPythonRuntimeSupervisor";
import {createPythonRuntimeHttpClient} from "../../../../modules/adapters/runtime/python/client/createPythonRuntimeHttpClient";
import {createPythonRuntimeAdapterFoundation} from "../../../../modules/adapters/runtime/python/createPythonRuntimePort";
import {composeBoundedLocalHeadlessTrainingConfiguration} from "../../../../modules/hosts/shared/composition/composeBoundedLocalHeadlessTrainingConfiguration";
import type {ApprovedLocalTrainingDefinition} from "../../../../modules/application/ports/model";
import {createWorkspaceId} from "../../../../modules/contracts/workspace";
import { GENERATED_TINY_MODEL_INPUT_FILES, QUALIFIED_TRAINING_PYTHON_SHA256 } from "../headless-training/bounded-training-feature-profile";
import { PUBLIC_MODEL_HOST_CPU_LIMITS, PUBLIC_MODEL_HOST_WORKER_ARGS, checkedPublicModelHostObservation, closePublicModelHostFixture, preparePublicModelHostObservation,
  publicModelHostEnvironment, readVerifiedModelHostFiles, requirePublicModelHostExecution } from "./public-model-host-inputs";

test("public host entry reaches the original isolated controller; caller isolation flags refuse before spawn", async t => {
  const f = await fixture(t), cwd = await realpath(path.resolve("modules/adapters/runtime/python/worker"));
  assert.ok(Object.isFrozen(PUBLIC_MODEL_HOST_WORKER_ARGS));
  for (const [args, expectedSpawns] of [[PUBLIC_MODEL_HOST_WORKER_ARGS, 1], [["-I", "-B", "main.py"], 0]] as const) {
    let spawns = 0, verifications = 0;
    const profile = createBoundedLocalTrainingStartupProfile({profileId: "bounded-local-inert-public-launch", stagingRoot: f.root,
      maximumDurationSeconds: 1, maximumModelBytes: 1024, maximumOutputBytes: 1024, minimumFreeBytes: 1024});
    const client = createPythonRuntimeHttpClient({baseUrl: "http://127.0.0.1:43111", authorizationToken: "inert-public-launch-token".padEnd(40, "x"),
      fetchImplementation: (async () => Response.json({healthy: false, status: {status: "stopped"}})) as typeof fetch});
    const supervisor = createPythonRuntimeSupervisor({command: process.execPath, args: [...args], cwd, runtimeClient: client,
      env: {PYTHON_RUNTIME_HOST: "127.0.0.1", PYTHON_RUNTIME_PORT: "43111", PYTHON_RUNTIME_AUTH_TOKEN: "inert-public-launch-token".padEnd(40, "x")},
      nativePlatform: () => ({platform: "win32", arch: "x64"}),
      boundedLocalWorkerResourceProfile: {schema: "windows-original-worker-job-v1", profileId: "inert-public-launch",
        processMemoryBytes: 64 * 1024 ** 2, jobMemoryBytes: 128 * 1024 ** 2, maximumActiveProcesses: 1,
        maximumDurationMs: 1000, observationMs: 30},
      verifyRuntimeEnvironment: async () => {verifications++; return true;},
      spawnImplementation: ((_command: string, argv: readonly string[]) => {
        spawns++;
        assert.deepEqual(argv.slice(0, -1), ["-I", "-S", "-B", "-u"]);
        assert.equal(argv[argv.length - 1], path.join(cwd, "native", "windows_original_worker_launch.py"));
        throw Error("Inert spawn sentinel. No process is created.");
      }) as never,
      startupTimeoutMs: 100, healthCheckIntervalMs: 1});
    await assert.rejects(() => supervisor.startWithoutInstalling!({assertCurrent() {}, async assertAllowed() {}, boundedLocalTraining: profile}));
    assert.equal(verifications, 1);
    assert.equal(spawns, expectedSpawns, "Exercise the actual argv guard and controller preparation, without launching Python.");
  }
  for (const [file, wiring] of [["desktop-public-training-feature.ts", "args: PUBLIC_MODEL_HOST_WORKER_ARGS"],
    ["managed-public-training-feature.ts", 'PYTHON_RUNTIME_ARGS: PUBLIC_MODEL_HOST_WORKER_ARGS.join(" ")']]) {
    const source = await readFile(path.join(__dirname, file!), "utf8");
    assert.ok(source.includes(wiring!), "Both public host compositions must use the tested entry declaration.");
  }
});

test("real original session observes and copies source before the inert isolated launch sentinel", async t => {
  const f = await fixture(t), cwd = await realpath(path.resolve("modules/adapters/runtime/python/worker"));
  const models = path.join(f.root, "models"), source = path.join(models, "base"), staging = path.join(f.root, "staging"), results = path.join(f.root, "results");
  await mkdir(source, {recursive: true}); await mkdir(staging); await mkdir(results);
  for (const name of Object.keys(GENERATED_TINY_MODEL_INPUT_FILES)) await writeFile(path.join(source, name), await readFile(path.join(f.directory, name)));
  let spawns = 0, modelReads = 0;
  const foundation = createPythonRuntimeAdapterFoundation({client: {baseUrl: "http://127.0.0.1:43111",
    fetchImplementation: (async () => Response.json({healthy: false, status: {status: "stopped"}})) as typeof fetch},
    supervisor: {command: process.execPath, args: [...PUBLIC_MODEL_HOST_WORKER_ARGS], cwd,
      nativePlatform: () => ({platform: "win32", arch: "x64"}),
      boundedLocalWorkerResourceProfile: {schema: "windows-original-worker-job-v1", profileId: "inert-public-launch",
        processMemoryBytes: 64 * 1024 ** 2, jobMemoryBytes: 128 * 1024 ** 2, maximumActiveProcesses: 1,
        maximumDurationMs: 1000, observationMs: 30},
      verifyRuntimeEnvironment: async () => true,
      spawnImplementation: (() => {spawns++; throw Error("Inert launch only; no process created.");}) as never,
      startupTimeoutMs: 100, healthCheckIntervalMs: 1}});
  foundation.bindHostAdmission(() => {});
  const configuration = composeBoundedLocalHeadlessTrainingConfiguration({foundation,
    startupProfile: createBoundedLocalTrainingStartupProfile({profileId: "bounded-local-inert-public-composition", stagingRoot: staging,
      maximumDurationSeconds: 1, maximumModelBytes: 4096, maximumOutputBytes: 4096, minimumFreeBytes: 1024}),
    model: {allowedSourceRoots: [models], maximumFiles: 8, maximumFileBytes: 4096, bufferBytes: 4096},
    output: {rootDirectory: results, maximumFiles: 8, maximumFileBytes: 4096}});
  const workspaceId = createWorkspaceId("workspace.inert-public-launch"), hash = "sha256:" + "a".repeat(64);
  const definition: ApprovedLocalTrainingDefinition = {requestId: "11111111-1111-4111-8111-111111111111", workspaceId,
    owner: {organizationId: "org.inert-public-launch", principalId: "synthetic-actor", clientId: "22222222-2222-4222-8222-222222222222", hostIncarnationId: "33333333-3333-4333-8333-333333333333"},
    request: {workspaceId, trainingTask: "llm-instruction", baseModel: {modelRecordId: "base", localPath: source},
      datasets: [{artifactId: "input-0", splitRole: "train"}], method: "lora", commonParameters: {}, output: {outputModelName: "inert", destination: {local: {enabled: false}}}},
    modelUpdatedAt: "2026-11-28T00:00:00Z", dataset: {datasetId: "dataset", versionId: "v1", versionDigest: hash, recipeDigest: hash},
    proposalDigest: hash, inputs: [{artifactId: "input-0", role: "train", mediaType: "application/jsonl", digest: hash, sizeBytes: 3}], recipeSizeBytes: 2};
  const session = configuration.approvedLocalTraining.createSession(definition, {isCurrent: () => true, stillAllowed: async () => true},
    {async read() {modelReads++; return {modelRecordId: "base", modelUpdatedAt: definition.modelUpdatedAt, localModelReference: source};}});
  assert.ok(session); assert.equal(await session.prepare(), "unconfirmed", "The inert sentinel intentionally denies process creation.");
  assert.equal(spawns, 1, "The real output setup, original source observer and copy must all pass before launch.");
  assert.ok(modelReads >= 4);
  assert.equal((await readdir(staging)).length, 1);
  assert.deepEqual(await readdir(results), []);
});

async function fixture(t: TestContext) {
  const parent = await realpath(tmpdir()), root = await realpath(await mkdtemp(path.join(parent, "public-model-inputs-")));
  const identity = await lstat(root, { bigint: true });
  let alias: string | undefined;
  t.after(async () => {
    const current = await lstat(root, { bigint: true });
    assert.equal(current.dev, identity.dev); assert.equal(current.ino, identity.ino);
    assert.equal(await realpath(root), root); assert.equal(path.dirname(root), parent);
    if (alias) { assert.equal((await lstat(alias)).isSymbolicLink(), true); assert.equal(await realpath(alias), path.join(root, "model")); await rm(alias, { recursive: true }); }
    await rm(root, { recursive: true });
  });
  const directory = path.join(root, "model"); await mkdir(directory);
  const pins: Record<string, readonly [number, string]> = {};
  for (const name of Object.keys(GENERATED_TINY_MODEL_INPUT_FILES)) {
    // Synthetic bytes exercise file verification only; these are not weights.
    const bytes = Buffer.from(`test-only:${name}`);
    pins[name] = [bytes.length, createHash("sha256").update(bytes).digest("hex")];
    await writeFile(path.join(directory, name), bytes, { flag: "wx" });
  }
  await writeFile(path.join(directory, "input.json"), "{}", { flag: "wx" });
  return { root, directory, pins, async makeAlias() { const selected = path.join(root, "model-alias"); await symlink(directory, selected, "junction"); alias = selected; return selected; } };
}

test("the shared existing pins are deeply immutable and retain all six prior identities", () => {
  assert.equal(Object.keys(GENERATED_TINY_MODEL_INPUT_FILES).length, 6);
  assert.equal(Object.isFrozen(GENERATED_TINY_MODEL_INPUT_FILES), true);
  assert.ok(Object.values(GENERATED_TINY_MODEL_INPUT_FILES).every(value => Object.isFrozen(value) && value[0] > 0 && /^[a-f0-9]{64}$/.test(value[1])));
  assert.equal(GENERATED_TINY_MODEL_INPUT_FILES["model.safetensors"]?.[1], "7456621de2dc70bc6d15842f06fb4979fdf6f69883d5c8b32b36ca417ca0a8f0");
  assert.equal(QUALIFIED_TRAINING_PYTHON_SHA256, "1c4e9fbd9259294528031a567cef76b0a45254b66d612cf58de267928d1defbb");
});

test("checked fixture reads return exactly declared bounded bytes without model imports", async t => {
  const f = await fixture(t), result = await readVerifiedModelHostFiles(f.directory, f.pins);
  assert.equal(result.files.size, 6);
  assert.equal(result.totalBytes, Object.values(f.pins).reduce((total, pair) => total + pair[0], 0));
  assert.equal(result.files.has("input.json"), false, "Descriptor contents never supply runtime authority.");
  for (const [name, bytes] of result.files) assert.equal(createHash("sha256").update(bytes).digest("hex"), f.pins[name]?.[1]);
});

test("changed same-size bytes fail their digest instead of passing a size check", async t => {
  const f = await fixture(t), size = f.pins["config.json"]![0];
  await writeFile(path.join(f.directory, "config.json"), Buffer.alloc(size, 120));
  await assert.rejects(readVerifiedModelHostFiles(f.directory, f.pins), /inputs are unavailable/);
});

test("unknown executable/weight files and hard-linked inputs are refused", async t => {
  const f = await fixture(t);
  const extra = path.join(f.directory, "pytorch_model.bin"); await writeFile(extra, "untrusted");
  await assert.rejects(readVerifiedModelHostFiles(f.directory, f.pins), /inputs are unavailable/); await rm(extra);
  await link(path.join(f.directory, "config.json"), path.join(f.root, "other-owner-link"));
  await assert.rejects(readVerifiedModelHostFiles(f.directory, f.pins), /inputs are unavailable/);
});

test("a directory alias cannot substitute for the selected original input root", async t => {
  const f = await fixture(t);
  await assert.rejects(readVerifiedModelHostFiles(await f.makeAlias(), f.pins), /inputs are unavailable/);
});

test("oversized declarations and accessor metadata refuse before filesystem effects", async () => {
  const pins = { ...GENERATED_TINY_MODEL_INPUT_FILES, "config.json": [2 * 1024 ** 2, "a".repeat(64)] as const };
  await assert.rejects(readVerifiedModelHostFiles("not-an-input-root", pins), /inputs are unavailable/);
  let called = false;
  Object.defineProperty(pins, "config.json", { get() { called = true; throw new Error("Metadata getter must not run."); } });
  await assert.rejects(readVerifiedModelHostFiles("not-an-input-root", pins), /inputs are unavailable/);
  assert.equal(called, false);
});

test("execution defaults off, accepts no arguments and preserves the approved CPU ceilings", () => {
  for (const value of [undefined, "0", "true", "yes"]) assert.throws(() => requirePublicModelHostExecution({ ASB_RUN_PUBLIC_MODEL_HOST_QUALIFICATION: value }, ["node", "fixed-driver"]));
  assert.throws(() => requirePublicModelHostExecution({ ASB_RUN_PUBLIC_MODEL_HOST_QUALIFICATION: "1" }, ["node", "fixed-driver", "another-command"]));
  requirePublicModelHostExecution({ ASB_RUN_PUBLIC_MODEL_HOST_QUALIFICATION: "1" }, ["node", "fixed-driver"]);
  assert.equal(PUBLIC_MODEL_HOST_CPU_LIMITS.processMemoryBytes, 2 * 1024 ** 3);
  assert.equal(PUBLIC_MODEL_HOST_CPU_LIMITS.jobMemoryBytes, 4 * 1024 ** 3);
  assert.ok(PUBLIC_MODEL_HOST_CPU_LIMITS.maximumDurationSeconds <= 690);
  assert.equal(PUBLIC_MODEL_HOST_CPU_LIMITS.accuracyTested, false);
});

test("runtime configuration drops credentials, foreign caches and controlled-success scenarios", () => {
  const root = path.resolve("fixed-test-root"), base = { PATH: "test-path", HF_TOKEN: "synthetic-key", OPENAI_API_KEY: "synthetic-key",
    TRANSFORMERS_CACHE: "foreign-cache", PYTHON_RUNTIME_QUALIFICATION_SCENARIO: "simulated-success", NODE_OPTIONS: "--require=foreign-code",
    ASB_HEADLESS_TRAINING_TEST_INPUT: "fixed-input", ASB_HEADLESS_TRAINING_TEST_PYTHON: "fixed-python" };
  const result = publicModelHostEnvironment(base, root, 32101);
  for (const key of ["HF_TOKEN", "OPENAI_API_KEY", "TRANSFORMERS_CACHE", "PYTHON_RUNTIME_QUALIFICATION_SCENARIO"]) assert.equal(result[key], undefined);
  assert.equal(result.NODE_OPTIONS, "--preserve-symlinks --preserve-symlinks-main");
  assert.equal(result.HF_HUB_CACHE, path.join(root, "actual-model-cache"));
  assert.equal(result.TEMP, root); assert.equal(result.TMP, root);
  assert.equal(result.HF_HUB_OFFLINE, "1"); assert.equal(result.ACCELERATE_USE_CPU, "true");
  assert.equal(result.PYTHON_RUNTIME_BASE_URL, "http://127.0.0.1:32101");
  assert.equal(base.HF_TOKEN, "synthetic-key", "The parent's environment object is not mutated.");
  assert.throws(() => publicModelHostEnvironment(base, "relative-root", 32101));
  assert.throws(() => publicModelHostEnvironment(base, root, 0));
});

test("the runtime keeps only existing Windows architecture facts without fabricating missing values", () => {
  const root = path.resolve("synthetic-architecture-root");
  const base = {PROCESSOR_ARCHITECTURE: "AMD64", PROCESSOR_ARCHITEW6432: "AMD64", PROCESSOR_IDENTIFIER: "excluded-machine-data"};
  const environment = publicModelHostEnvironment(base, root, 43111);
  assert.equal(environment.PROCESSOR_ARCHITECTURE, base.PROCESSOR_ARCHITECTURE);
  assert.equal(environment.PROCESSOR_ARCHITEW6432, base.PROCESSOR_ARCHITEW6432);
  assert.equal(environment.PROCESSOR_IDENTIFIER, undefined);
  const absent = publicModelHostEnvironment({}, root, 43111);
  assert.equal(absent.PROCESSOR_ARCHITECTURE, undefined); assert.equal(absent.PROCESSOR_ARCHITEW6432, undefined);
});

test("the real Windows controller binds its ABI with the sanitized environment when WMI is unavailable", {
  skip: process.platform !== "win32" || process.arch !== "x64", timeout: 10_000,
}, async t => {
  const python = process.env.PYTHON;
  assert.equal(typeof python === "string" && path.isAbsolute(python), true, "The test runner must provide its existing Python interpreter.");
  const f = await fixture(t), native = path.resolve("modules/adapters/runtime/python/worker/native/windows_original_worker_launch.py");
  const environment = publicModelHostEnvironment(process.env, f.root, 43111);
  // Fixed stdlib-only interpreter. No original owner, native API invocation,
  // worker, socket, model, provider or file mutation is permitted.
  const code = `import importlib.util,sys
s=importlib.util.spec_from_file_location("inert_native_abi",sys.argv[1]);n=importlib.util.module_from_spec(s);s.loader.exec_module(n)
def forbidden(*args,**kwargs): raise AssertionError("Native resource creation is forbidden")
def no_wmi(*args,**kwargs): raise OSError("WMI unavailable in the compatibility fixture")
n.OriginalWorker=forbidden;n.serve=forbidden;n.WindowsKernel.invoke=forbidden
n.platform._wmi_query=no_wmi;n.platform._uname_cache=None
try: k=n.WindowsKernel()
except n.LaunchUnavailable: sys.stdout.write("0")
else: sys.stdout.write("1")
`;
  for (const preserve of [false, true]) {
    const env = {...environment};
    if (!preserve) {delete env.PROCESSOR_ARCHITECTURE; delete env.PROCESSOR_ARCHITEW6432;}
    let result: Buffer | undefined;
    try {result = execFileSync(python!, ["-I", "-S", "-B", "-c", code, native],
      {env, windowsHide: true, timeout: 3_000, maxBuffer: 1024, stdio: ["ignore", "pipe", "pipe"]});}
    catch {assert.fail("The bounded Windows ABI compatibility check did not finish.");}
    assert.equal(result.toString("ascii"), preserve ? "1" : "0", "Only the closed constructor acceptance bit is retained.");
  }
});

const terminalFacts = { schema_version: "public-model-host-observation-v1", status: "passed", stage: "complete", observations: 2,
  progressObservations: 1, originalShutdownConfirmed: true, freshFixtureRemoved: true, errorKind: null, publicCode: null, modelQualityTested: false };

test("terminal facts reject raw/private fields, unknown stages, invalid counts and incomplete success", () => {
  assert.equal(Object.isFrozen(checkedPublicModelHostObservation(terminalFacts)), true);
  const variants = [{ ...terminalFacts, rawError: "must not be recorded" }, { ...terminalFacts, stage: "foreign-stage" },
    { ...terminalFacts, observations: 10001 }, { ...terminalFacts, observations: NaN }, { ...terminalFacts, progressObservations: 3 },
    { ...terminalFacts, originalShutdownConfirmed: false }, { ...terminalFacts, freshFixtureRemoved: false },
    { ...terminalFacts, errorKind: "raw error message" }, { ...terminalFacts, publicCode: "private value" },
    { ...terminalFacts, modelQualityTested: true }];
  for (const row of variants) assert.throws(() => checkedPublicModelHostObservation(row));
  let invoked = false;
  const active = { ...terminalFacts }; Object.defineProperty(active, "stage", { enumerable: true, get() { invoked = true; return "complete"; } });
  assert.throws(() => checkedPublicModelHostObservation(active)); assert.equal(invoked, false);
});

test("a failed operation durably records original cleanup facts once without replacing evidence", async t => {
  const f = await fixture(t); await mkdir(path.join(f.root, ".local-codex"));
  const record = await preparePublicModelHostObservation(f.root);
  const failed = { ...terminalFacts, status: "failed", stage: "candidate", errorKind: "AssertionError" };
  await record(failed);
  const directory = path.join(f.root, ".local-codex", "headless-public-model-host-feature"), files = await readdir(directory);
  assert.equal(files.length, 1); assert.match(files[0]!, /^[a-f0-9]{32}\.json$/);
  const selected = path.join(directory, files[0]!), bytes = await readFile(selected);
  assert.ok(bytes.length <= 2048); assert.equal((await lstat(selected)).nlink, 1);
  assert.deepEqual(JSON.parse(bytes.toString("utf8")), failed);
  await assert.rejects(record(terminalFacts), /inputs are unavailable/);
  assert.deepEqual(await readFile(selected), bytes);
  const second = await preparePublicModelHostObservation(f.root);
  await second({ ...failed, originalShutdownConfirmed: false, freshFixtureRemoved: false });
  assert.equal((await readdir(directory)).length, 2, "Unknown original closure stays false rather than becoming a pass.");
});

test("terminal diagnostic capacity refuses before opening another record", async t => {
  const f = await fixture(t), directory = path.join(f.root, ".local-codex", "headless-public-model-host-feature");
  await mkdir(directory, { recursive: true });
  for (let i = 0; i < 64; i++) await writeFile(path.join(directory, String(i) + ".json"), "{}", { flag: "wx" });
  await assert.rejects(preparePublicModelHostObservation(f.root), /inputs are unavailable/);
  assert.equal((await readdir(directory)).length, 64);
});

test("failure before original cleanup registration cannot claim fixture removal", async () => {
  assert.equal(await closePublicModelHostFixture([]), false);
  let originalClosed = false;
  assert.equal(await closePublicModelHostFixture([async () => { originalClosed = true; }]), true);
  assert.equal(originalClosed, true);
  let removed = false;
  await assert.rejects(async () => { removed = await closePublicModelHostFixture([async () => { throw new Error("Original cleanup is unconfirmed."); }]); });
  assert.equal(removed, false);
});
