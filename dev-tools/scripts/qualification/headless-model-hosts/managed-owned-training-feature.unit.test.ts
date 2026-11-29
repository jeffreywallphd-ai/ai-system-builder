import assert from "node:assert/strict";
import {lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import test, {type TestContext} from "node:test";
import {checkedManagedDatabaseOutcome as check, exerciseOwnedManagedTraining as exercise, MANAGED_MODEL_DATABASE_OUTCOMES as directory,
  managedPrimaryDigest, prepareManagedDatabaseOutcome as prepare} from "./managed-owned-training-feature";

const marker = "a".repeat(64), reference = `.local-codex/managed-reference/${"b".repeat(16)}/private-state.json`;
const primary = () => ({recordId: "c".repeat(32), observation: {schema_version: "public-model-host-observation-v1", status: "passed" as const, stage: "complete" as const,
  observations: 3, progressObservations: 1, originalShutdownConfirmed: true, freshFixtureRemoved: true,
  errorKind: null, publicCode: null, modelQualityTested: false}});
const outcome = () => ({schema_version: "managed-model-database-outcome-v1", attempt_digest: marker, status: "passed",
  databaseAcquired: true, databaseStopped: true, modelInvoked: true, primary_record_id: "c".repeat(32),
  primary_digest: managedPrimaryDigest(primary().observation), modelQualityTested: false, errorKind: null});

async function fixture(t: TestContext) {
  const parent = await realpath(tmpdir()), root = await realpath(await mkdtemp(path.join(parent, "managed-owned-unit-")));
  const original = await lstat(root, {bigint: true});
  t.after(async () => {
    const current = await lstat(root, {bigint: true}); assert.ok(current.isDirectory() && !current.isSymbolicLink());
    assert.equal(current.dev, original.dev); assert.equal(current.ino, original.ino);
    assert.equal(await realpath(root), root); assert.equal(path.dirname(root), parent); await rm(root, {recursive: true});
  });
  await mkdir(path.join(root, ".local-codex")); return root;
}

test("fixed coordinator uses only returned fresh database ownership and stops after the original model call", async () => {
  const order: string[] = [];
  const result = await exercise(marker, {
    async acquire() {order.push("acquire"); return {status: "ready", database_reference: reference};},
    async train(value) {assert.equal(value, reference); order.push("train"); return primary();},
    stop(value) {assert.equal(value, reference); order.push("stop"); return {status: "stopped", database_reference: reference};},
  });
  assert.deepEqual(order, ["acquire", "train", "stop"]); assert.equal(result.status, "passed");
  assert.equal(result.primary_digest, managedPrimaryDigest(primary().observation));
});

test("acquisition, model and stop errors retain uncertainty without retry or private error disclosure", async () => {
  for (const stage of ["acquire", "train", "stop"] as const) {
    const calls: string[] = [];
    const result = await exercise(marker, {
      async acquire() {calls.push("acquire"); if (stage === "acquire") throw Error("synthetic-private acquisition details");
        return {status: "ready", database_reference: reference};},
      async train() {calls.push("train"); if (stage === "train") throw Error("synthetic-private model details"); return primary();},
      stop() {calls.push("stop"); if (stage === "stop") throw Error("synthetic-private stop details");
        return {status: "stopped", database_reference: reference};},
    });
    assert.equal(result.status, "failed"); assert.equal(result.errorKind, "Error");
    assert.equal(JSON.stringify(result).includes("synthetic-private"), false);
    assert.deepEqual(calls, stage === "acquire" ? ["acquire"] : ["acquire", "train", "stop"]);
    assert.equal(result.databaseStopped, stage === "train");
  }
});

test("a failed original model outcome cannot pass even with confirmed database stop", async () => {
  const p = {...primary(), observation: {...primary().observation, status: "failed" as const, stage: "candidate" as const, errorKind: "Error" as const}};
  const result = await exercise(marker, {async acquire() {return {status: "ready", database_reference: reference};},
    async train() {return p;}, stop() {return {status: "stopped", database_reference: reference};}});
  assert.equal(result.status, "failed"); assert.equal(result.databaseStopped, true); assert.equal(result.primary_record_id, p.recordId);
});

test("primary digest matches the control-plane Python canonical fixture vector", () => {
  assert.equal(managedPrimaryDigest(primary().observation), "af10091b994e36bb5cd684bf6f4a9b42490a64da8a5ed06c10400addfe60446c");
  assert.equal(managedPrimaryDigest(Object.fromEntries(Object.entries(primary().observation).reverse())),
    "af10091b994e36bb5cd684bf6f4a9b42490a64da8a5ed06c10400addfe60446c");
});

test("invalid returned ownership cannot select or stop another database", async () => {
  const result = await exercise(marker, {async acquire() {return {status: "ready", database_reference: "foreign/reference"};},
    async train() {assert.fail("no model invocation");}, stop() {assert.fail("no stop without exact returned reference");}});
  assert.equal(result.status, "failed"); assert.equal(result.databaseAcquired, false); assert.equal(result.modelInvoked, false);
});

test("safe outcome decoder rejects private fields, accessors, scoring and incomplete successful cleanup", () => {
  assert.equal(check(outcome()).status, "passed");
  for (const changed of [{databaseStopped: false}, {databaseAcquired: false}, {modelInvoked: false}, {primary_record_id: null},
    {primary_digest: null}, {modelQualityTested: true}, {errorKind: "private error"}, {status: "failed"}, {credential: "untrusted"}])
    assert.throws(() => check({...outcome(), ...changed}));
  let reads = 0; const raw = {...outcome()}; Object.defineProperty(raw, "status", {enumerable: true, get() {reads++; return "passed";}});
  assert.throws(() => check(raw)); assert.equal(reads, 0);
});

test("paired outcome is create-only, one-use, marker-bound and separate from primary model observations", async t => {
  const root = await fixture(t), record = await prepare(root, marker);
  await assert.rejects(record({...outcome(), attempt_digest: "d".repeat(64)}));
  await record(outcome());
  const folder = path.join(root, directory), names = await readdir(folder);
  assert.deepEqual(names, [marker + ".json"]); const bytes = await readFile(path.join(folder, names[0]!)); assert.ok(bytes.length <= 2048);
  assert.equal(JSON.parse(bytes.toString()).primary_record_id, primary().recordId);
  await assert.rejects(record(outcome())); await assert.rejects(prepare(root, marker));
});

test("paired outcome admission refuses a file directory and the fixed record cap", async t => {
  const root = await fixture(t), folder = path.join(root, directory);
  await writeFile(folder, "synthetic", {flag: "wx"}); await assert.rejects(prepare(root, marker));
  await rm(folder); await mkdir(folder);
  for (let i = 0; i < 64; i++) await writeFile(path.join(folder, i.toString(16).padStart(64, "0") + ".json"), "{}", {flag: "wx"});
  await assert.rejects(prepare(root, marker));
});
