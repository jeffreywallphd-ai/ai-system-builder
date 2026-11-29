import assert from "node:assert/strict";
import test, {type TestContext} from "node:test";
import {lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {checkedNativeAckObservation, NATIVE_ACK_DIAGNOSTIC_LIMITS, observePausedController,
  prepareNativeAckRecords, requireNativeAckDiagnostic} from "./native-controller-ack-diagnostic";

const passed = () => ({schema_version: "native-controller-ack-observation-v1", status: "passed", stage: "complete",
  suspendedObserved: true, originalRetirementConfirmed: true, freshRootRemoved: true,
  applicationResumed: false, modelLoaded: false, errorKind: null});
async function fixture(t: TestContext) {
  const parent = await realpath(tmpdir()), root = await realpath(await mkdtemp(path.join(parent, "native-ack-unit-")));
  const identity = await lstat(root, {bigint: true}); await mkdir(path.join(root, ".local-codex"));
  t.after(async () => {
    const current = await lstat(root, {bigint: true}); assert.equal(current.dev, identity.dev); assert.equal(current.ino, identity.ino);
    assert.equal(await realpath(root), root); assert.equal(path.dirname(root), parent);
    // Only these tests' awaited synthetic files exist; no native process runs.
    await rm(root, {recursive: true});
  });
  return {root, directory: path.join(root, ".local-codex", "headless-native-controller-ack")};
}

test("native admission is default off, argument-free and keeps conservative existing ceilings", () => {
  for (const value of [undefined, "0", "true", "yes"]) assert.throws(() => requireNativeAckDiagnostic({ASB_RUN_NATIVE_CONTROLLER_ACK_DIAGNOSTIC: value}, ["node", "fixed"]));
  assert.throws(() => requireNativeAckDiagnostic({ASB_RUN_NATIVE_CONTROLLER_ACK_DIAGNOSTIC: "1"}, ["node", "fixed", "another-command"]));
  requireNativeAckDiagnostic({ASB_RUN_NATIVE_CONTROLLER_ACK_DIAGNOSTIC: "1"}, ["node", "fixed"]);
  assert.ok(Object.isFrozen(NATIVE_ACK_DIAGNOSTIC_LIMITS));
  assert.deepEqual(NATIVE_ACK_DIAGNOSTIC_LIMITS, {processMemoryBytes: 2 * 1024 ** 3, jobMemoryBytes: 2 * 1024 ** 3,
    maximumActiveProcesses: 4, maximumDurationMs: 60_000, observationMs: 5_000});
});

test("only the three captured original methods run, retaining their receiver across waits", async () => {
  const calls: string[] = []; let release!: () => void;
  const gate = new Promise<void>(resolve => {release = resolve;});
  const owner = {async prepare() {assert.equal(this, owner); calls.push("prepare"); await gate;},
    assertCurrent() {assert.equal(this, owner); calls.push("current");},
    async retireOriginal() {assert.equal(this, owner); calls.push("retire"); return true;}};
  const pending = observePausedController(owner);
  owner.assertCurrent = () => assert.fail("Replacement is not the captured owner.");
  owner.retireOriginal = async () => assert.fail("Replacement is not the captured owner.");
  release(); const result = await pending;
  assert.deepEqual(calls, ["prepare", "current", "retire"]);
  assert.deepEqual(result, {stage: "complete", suspendedObserved: true, originalRetirementConfirmed: true, errorKind: null});
  assert.ok(Object.isFrozen(result));
});

test("prepare failure still attempts original retirement and cannot become suspended evidence", async () => {
  for (const retirement of [true, false]) {
    let stops = 0;
    const result = await observePausedController({async prepare() {throw Error("Private path and native error must not be exposed.");},
      assertCurrent() {assert.fail("Failed prepare cannot claim currentness.");}, async retireOriginal() {stops++; return retirement;}});
    assert.equal(stops, 1); assert.equal(result.stage, "preparation"); assert.equal(result.suspendedObserved, false);
    assert.equal(result.originalRetirementConfirmed, retirement); assert.equal(result.errorKind, "Error");
    assert.ok(!JSON.stringify(result).includes("Private"));
  }
});

test("unknown or failed retirement remains unconfirmed and retains the first failure", async () => {
  for (const failedPrepare of [true, false]) {
    const result = await observePausedController({async prepare() {if (failedPrepare) throw new RangeError("private");},
      assertCurrent() {}, async retireOriginal() {throw new TypeError("private");}});
    assert.equal(result.originalRetirementConfirmed, false);
    assert.equal(result.stage, failedPrepare ? "preparation" : "retirement");
    assert.equal(result.errorKind, failedPrepare ? "RangeError" : "TypeError");
  }
});

test("active or overbroad facades refuse before running any method", async () => {
  let hooks = 0;
  const owner = {async prepare() {hooks++;}, assertCurrent() {hooks++;}, async retireOriginal() {hooks++; return true;}};
  await assert.rejects(() => observePausedController({...owner, resume() {hooks++;}} as never));
  const getter = {...owner}; Object.defineProperty(getter, "prepare", {get() {hooks++; return owner.prepare;}});
  await assert.rejects(() => observePausedController(getter));
  await assert.rejects(() => observePausedController(new Proxy(owner, {ownKeys() {hooks++; return [];}})));
  assert.equal(hooks, 0);
});

test("closed records reject false success, model/resume claims, raw fields and active data", () => {
  assert.ok(Object.isFrozen(checkedNativeAckObservation(passed())));
  for (const change of [{modelLoaded: true}, {applicationResumed: true}, {originalRetirementConfirmed: false},
    {freshRootRemoved: false}, {stage: "preparation"}, {errorKind: "PrivateError"}, {rawError: "private"},
    {status: "failed"}, {suspendedObserved: false}]) assert.throws(() => checkedNativeAckObservation({...passed(), ...change}));
  let hooks = 0; const getter = passed(); Object.defineProperty(getter, "stage", {get() {hooks++; return "complete";}});
  assert.throws(() => checkedNativeAckObservation(getter)); assert.equal(hooks, 0);
});

test("closed original runs append bounded records and release only their current marker", async t => {
  const f = await fixture(t), records = await prepareNativeAckRecords(f.root);
  assert.equal((await readdir(f.directory)).length, 2);
  const result = await records.finish(passed()); assert.equal(result.status, "passed");
  assert.ok(!(await readdir(f.directory)).includes("active.json"));
  await assert.rejects(() => records.finish(passed()));
  const next = await prepareNativeAckRecords(f.root);
  await next.finish({...passed(), status: "failed", stage: "preparation", suspendedObserved: false, errorKind: "Error"});
  assert.equal((await readdir(f.directory)).length, 4);
});

test("unknown retirement keeps exclusive admission and all failed evidence", async t => {
  const f = await fixture(t), records = await prepareNativeAckRecords(f.root);
  await records.finish({...passed(), status: "failed", stage: "retirement", originalRetirementConfirmed: false,
    freshRootRemoved: false, errorKind: "Error"});
  const files = (await readdir(f.directory)).sort(), before = await Promise.all(files.map(name => readFile(path.join(f.directory, name))));
  assert.ok(files.includes("active.json")); await assert.rejects(() => prepareNativeAckRecords(f.root));
  for (let index = 0; index < files.length; index++) assert.ok((await readFile(path.join(f.directory, files[index]!))).equals(before[index]!));
});

test("replacement current marker cannot be deleted or admit another run", async t => {
  const f = await fixture(t), records = await prepareNativeAckRecords(f.root), active = path.join(f.directory, "active.json");
  const marker = await readFile(active); await rename(active, path.join(f.directory, "fixture-retained-marker"));
  await writeFile(active, marker, {flag: "wx"});
  await assert.rejects(() => records.finish(passed()));
  assert.ok((await readdir(f.directory)).includes("active.json"));
  await assert.rejects(() => prepareNativeAckRecords(f.root));
});

test("orphan, malformed and excessive history refuse without changing existing records", async t => {
  for (const variant of ["orphan", "malformed", "capacity"] as const) {
    const f = await fixture(t); await mkdir(f.directory);
    if (variant === "capacity") {
      for (let n = 0; n < 61; n++) await writeFile(path.join(f.directory, n.toString(16).padStart(32, "0") + ".result.json"), "{}");
    } else {
      await writeFile(path.join(f.directory, "a".repeat(32) + ".started.json"), "{}");
      if (variant === "malformed") await writeFile(path.join(f.directory, "a".repeat(32) + ".result.json"), JSON.stringify(passed()));
    }
    const names = (await readdir(f.directory)).sort();
    await assert.rejects(() => prepareNativeAckRecords(f.root));
    assert.deepEqual((await readdir(f.directory)).sort(), names);
    assert.ok(!names.includes("active.json"));
  }
});
