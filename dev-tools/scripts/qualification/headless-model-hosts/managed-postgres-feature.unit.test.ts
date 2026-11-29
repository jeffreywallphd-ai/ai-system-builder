import assert from "node:assert/strict";
import {lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import test, {type TestContext} from "node:test";
import {createOrganizationId} from "../../../../modules/contracts/organization";
import {createInMemoryStructuredDocumentStore} from "../../../../modules/adapters/persistence/shared";
import {checkedManagedPostgresObservation as check, exerciseManagedPostgresMetadata as exercise,
  createManagedPostgresProbeCleanup as owners, prepareManagedPostgresObservation as prepare,
  requireManagedPostgresExecution as admit} from "./managed-postgres-feature";
import {trainingPublicFixture} from "../../../../modules/hosts/shared/composition/tests/headless-model-training-public-fixture";

const observation = () => ({status: "passed", stage: "complete", modelMetadata: true, organizationScoping: true,
  nativePublication: true, stalePublicationDenied: true, originalDatabaseClosed: true, freshRootRemoved: true,
  containerStopped: true, modelStarted: false, modelQualityTested: false, downloadsStarted: false, errorKind: null});

async function fixture(t: TestContext) {
  const parent = await realpath(tmpdir()), root = await realpath(await mkdtemp(path.join(parent, "managed-pg-probe-unit-")));
  const identity = await lstat(root, {bigint: true});
  t.after(async () => {
    const current = await lstat(root, {bigint: true});
    assert.ok(current.isDirectory() && !current.isSymbolicLink());
    assert.equal(current.dev, identity.dev); assert.equal(current.ino, identity.ino);
    assert.equal(await realpath(root), root); assert.equal(path.dirname(root), parent);
    await rm(root, {recursive: true});
  });
  await mkdir(path.join(root, ".local-codex")); return root;
}

async function ownSyntheticRoot(t: TestContext, folder: string) {
  const original = await lstat(folder, {bigint: true}), parent = await realpath(tmpdir());
  t.after(async () => {
    const current = await lstat(folder, {bigint: true}).catch(error => {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined; throw error;
    });
    if (!current) return;
    assert.ok(current.isDirectory() && !current.isSymbolicLink());
    assert.equal(current.dev, original.dev); assert.equal(current.ino, original.ino);
    assert.equal(await realpath(folder), folder); assert.equal(path.dirname(folder), parent);
    await rm(folder, {recursive: true});
  });
}

test("database probe requires explicit activation, Windows and no caller arguments", () => {
  const env = {ASB_RUN_MANAGED_MODEL_POSTGRES_QUALIFICATION: "1"};
  admit(env, ["node", "fixed.ts"], "win32");
  for (const [environment, args, platform] of [[{}, ["node", "fixed.ts"], "win32"],
    [env, ["node", "fixed.ts", "arbitrary"], "win32"], [env, ["node", "fixed.ts"], "linux"]] as const)
    assert.throws(() => admit(environment, args, platform));
});

test("safe database-only evidence cannot claim models, omit cleanup or contain private fields", () => {
  assert.equal(check(observation()).status, "passed");
  assert.equal(check({...observation(), status: "failed", stage: "metadata", modelMetadata: false, errorKind: "Error"}).status, "failed");
  for (const changed of [{modelStarted: true}, {modelQualityTested: true}, {downloadsStarted: true},
    {containerStopped: false}, {originalDatabaseClosed: false}, {freshRootRemoved: false}, {stage: "metadata"},
    {status: "failed"}, {errorKind: "private error"}, {privatePath: "untrusted"}])
    assert.throws(() => check({...observation(), ...changed}));
  let reads = 0; const unsafe = {...observation()};
  Object.defineProperty(unsafe, "status", {enumerable: true, get() {reads++; return "passed";}});
  assert.throws(() => check(unsafe)); assert.equal(reads, 0);
});

test("observation is bounded, create-only, separate from model evidence and one-use", async t => {
  const root = await fixture(t), record = await prepare(root);
  const result = await record(observation());
  const folder = path.join(root, ".local-codex/headless-managed-model-postgres-feature");
  const names = await readdir(folder); assert.equal(names.length, 1); assert.match(names[0]!, /^[a-f0-9]{32}\.json$/);
  const bytes = await readFile(path.join(folder, names[0]!)); assert.ok(bytes.length <= 2048);
  assert.equal(JSON.parse(bytes.toString()).schema_version, "managed-model-postgres-feature-v1");
  assert.equal(result.schema_version, "managed-model-postgres-feature-v1");
  await assert.rejects(record(observation())); assert.equal((await readdir(folder)).length, 1);
});

test("observation refuses a file in place of its directory and record-cap overflow", async t => {
  const root = await fixture(t), folder = path.join(root, ".local-codex/headless-managed-model-postgres-feature");
  await writeFile(folder, "fixture", {flag: "wx"}); await assert.rejects(prepare(root));
  // Only this new, positively owned synthetic file is removed.
  await rm(folder); await mkdir(folder);
  for (let i = 0; i < 64; i++) await writeFile(path.join(folder, i + ".json"), "{}", {flag: "wx"});
  await assert.rejects(prepare(root));
});

test("controlled document contract exercises scoping and denies stale publication without PostgreSQL", async () => {
  const store = createInMemoryStructuredDocumentStore();
  // Explicit unit-only substitute. Actual probe requires the native PG publisher.
  const controlled = {...store, publishWithStableReads: (check: Parameters<NonNullable<typeof store.publishWithStableReads>>[0], send: () => boolean) =>
    store.runInOwnedTransaction!(async reader => await check(reader) ? send() : false, () => {})};
  assert.deepEqual(await exercise(controlled, createOrganizationId("qualification.own")),
    {organizationScoping: true, nativePublication: true, stalePublicationDenied: true});
  await assert.rejects(exercise(store, createOrganizationId("qualification.own")));
});

test("shared fixture publishes known original cleanup before identity initialization can fail", async t => {
  const order: string[] = [], callbacks: (() => Promise<void>)[] = [];
  let root = "";
  const tracker = owners(async folder => {
    root = folder; await ownSyntheticRoot(t, folder);
    return {documents: {...createInMemoryStructuredDocumentStore(), async runInTransaction() {throw Error("synthetic initialization failure");}},
      async close() {order.push("close");}};
  });
  await assert.rejects(trainingPublicFixture(callback => callbacks.push(callback), false, true, tracker.open));
  assert.equal(callbacks.length, 1);
  const finished = tracker.finish(callbacks, () => {order.push("stop"); return true;});
  assert.equal(tracker.finish(callbacks, () => assert.fail("no repeated stop")), finished);
  assert.deepEqual(await finished, {freshRootRemoved: true, containerStopped: true, cleanupFailed: false});
  assert.deepEqual(order, ["close", "stop"]);
  await assert.rejects(lstat(root), {code: "ENOENT"});
});

test("opening failure with no returned inner owner leaves root removal unconfirmed", async t => {
  const callbacks: (() => Promise<void>)[] = []; let root = "";
  const tracker = owners(async folder => {root = folder; await ownSyntheticRoot(t, folder); throw Error("synthetic opening failure");});
  await assert.rejects(trainingPublicFixture(callback => callbacks.push(callback), false, true, tracker.open));
  assert.equal(callbacks.length, 1);
  assert.deepEqual(await tracker.finish(callbacks, () => true), {freshRootRemoved: false, containerStopped: true, cleanupFailed: true});
  assert.ok((await lstat(root)).isDirectory());
});

test("shared original host/database/root close is one-use, and a rejected original close is never restarted", async t => {
  for (const reject of [false, true]) {
    const callbacks: (() => Promise<void>)[] = [], order: string[] = [];
    const f = await trainingPublicFixture(callback => callbacks.push(callback), false, false, async folder => {
      await ownSyntheticRoot(t, folder);
      return {documents: createInMemoryStructuredDocumentStore(), async close() {order.push("database"); if (reject) throw Error("synthetic close failure");}};
    });
    f.attachHost({async shutdownBackgroundTasks() {order.push("host");}});
    const first = callbacks[0]!(); assert.equal(callbacks[0]!(), first);
    if (reject) {await assert.rejects(first); assert.ok((await lstat(f.folder)).isDirectory());}
    else {await first; await assert.rejects(lstat(f.folder), {code: "ENOENT"});}
    assert.deepEqual(order, ["host", "database"]);
    assert.throws(() => f.attachHost({async shutdownBackgroundTasks() {assert.fail("no late host");}}));
  }
});

test("normal and fallback cleanup share the original close; rejected close is never restarted", async () => {
  for (const reject of [false, true]) {
    const order: string[] = [], tracker = owners(async () => ({documents: createInMemoryStructuredDocumentStore(),
      async close() {order.push("close"); if (reject) throw Error("synthetic close failure");}}));
    const database = await tracker.open("synthetic");
    const result = await tracker.finish([async () => {await database.close(); order.push("root");}], () => {order.push("stop"); return true;});
    assert.deepEqual(order, reject ? ["close", "stop"] : ["close", "root", "stop"]);
    assert.equal(result.freshRootRemoved, !reject); assert.equal(result.cleanupFailed, reject);
    await assert.rejects(tracker.open("another synthetic root"));
  }
});

test("probe fallback closes a known returned owner when no outer callback is available", async () => {
  const order: string[] = [], tracker = owners(async () => ({documents: createInMemoryStructuredDocumentStore(),
    async close() {order.push("close");}}));
  await tracker.open("synthetic");
  assert.deepEqual(await tracker.finish([], () => {order.push("stop"); return true;}),
    {freshRootRemoved: false, containerStopped: true, cleanupFailed: false});
  assert.deepEqual(order, ["close", "stop"]);
});
