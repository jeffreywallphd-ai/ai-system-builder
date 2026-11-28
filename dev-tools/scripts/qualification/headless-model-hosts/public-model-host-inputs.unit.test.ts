import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { link, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { GENERATED_TINY_MODEL_INPUT_FILES, QUALIFIED_TRAINING_PYTHON_SHA256 } from "../headless-training/bounded-training-feature-profile";
import { PUBLIC_MODEL_HOST_CPU_LIMITS, checkedPublicModelHostObservation, closePublicModelHostFixture, preparePublicModelHostObservation,
  publicModelHostEnvironment, readVerifiedModelHostFiles, requirePublicModelHostExecution } from "./public-model-host-inputs";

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
