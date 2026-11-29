/** Explicit PostgreSQL-only qualification. Importing starts no database/model. */
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {lstat, mkdir, open, readdir, realpath} from "node:fs/promises";
import path from "node:path";
import {readStrictPassiveRecord} from "../../../../modules/contracts/shared";
import {createOrganizationId, type OrganizationId} from "../../../../modules/contracts/organization";
import type {StructuredDocumentStore} from "../../../../modules/adapters/persistence/shared";
import {createLocalModelRegistryAdapter} from "../../../../modules/adapters/persistence/model";
import {trainingPublicFixture} from "../../../../modules/hosts/shared/composition/tests/headless-model-training-public-fixture";
import type {ModelQualificationDatabaseFactory} from "../../../../modules/hosts/shared/composition/tests/headless-model-download-root-fixture";
import {createManagedTrainingPostgresFactory} from "./managed-training-postgres-fixture";
import {closePublicModelHostFixture, publicModelHostTemporaryParent} from "./public-model-host-inputs";

const STAGES = ["admission", "container", "metadata", "publication", "shutdown", "complete"] as const;
const FLAGS = ["modelMetadata", "organizationScoping", "nativePublication", "stalePublicationDenied",
  "originalDatabaseClosed", "freshRootRemoved", "containerStopped"] as const;
type Stage = typeof STAGES[number];
type Observation = Record<typeof FLAGS[number], boolean> & {status: "passed" | "failed"; stage: Stage;
  modelStarted: false; modelQualityTested: false; downloadsStarted: false; errorKind: "Error" | "AssertionError" | null};

export function requireManagedPostgresExecution(env: Readonly<Record<string, string | undefined>>, argv: readonly string[], platform = process.platform) {
  assert.ok(platform === "win32" && env.ASB_RUN_MANAGED_MODEL_POSTGRES_QUALIFICATION === "1" && argv.length === 2,
    "Explicit fixed PostgreSQL qualification is required.");
}

export function checkedManagedPostgresObservation(raw: unknown): Observation {
  const value = readStrictPassiveRecord(raw, ["status", "stage", ...FLAGS, "modelStarted", "modelQualityTested", "downloadsStarted", "errorKind"]);
  assert.ok(["passed", "failed"].includes(value.status as string) && STAGES.includes(value.stage as Stage));
  assert.ok(FLAGS.every(key => typeof value[key] === "boolean"));
  assert.ok(value.modelStarted === false && value.modelQualityTested === false && value.downloadsStarted === false);
  assert.ok(value.errorKind === null || value.errorKind === "Error" || value.errorKind === "AssertionError");
  if (value.status === "passed") assert.ok(value.stage === "complete" && value.errorKind === null && FLAGS.every(key => value[key] === true));
  else assert.ok(value.errorKind !== null);
  return Object.freeze({...value}) as Observation;
}

async function directory(target: string) {
  const facts = await lstat(target, {bigint: true});
  assert.ok(facts.isDirectory() && !facts.isSymbolicLink() && await realpath(target) === target); return facts;
}

export async function prepareManagedPostgresObservation(repositoryRoot: string) {
  assert.equal(path.resolve(repositoryRoot), repositoryRoot); await directory(repositoryRoot);
  const parent = path.join(repositoryRoot, ".local-codex"); await directory(parent);
  const target = path.join(parent, "headless-managed-model-postgres-feature");
  try {await mkdir(target);} catch (error) {if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;}
  const original = await directory(target); assert.ok((await readdir(target)).length < 64);
  const id = randomUUID().replaceAll("-", ""); let consumed = false;
  return async (raw: unknown) => {
    assert.equal(consumed, false); const observation = checkedManagedPostgresObservation(raw);
    const value = {schema_version: "managed-model-postgres-feature-v1", observation_id: id, ...observation};
    const bytes = Buffer.from(JSON.stringify(value) + "\n"); assert.ok(bytes.length <= 2048);
    const current = await directory(target); assert.equal(current.dev, original.dev); assert.equal(current.ino, original.ino);
    assert.ok((await readdir(target)).length < 64); consumed = true;
    const handle = await open(path.join(target, id + ".json"), "wx", 0o600);
    try {await handle.writeFile(bytes); await handle.sync();} finally {await handle.close();}
    return Object.freeze(value);
  };
}

/** Contract checks are also run with controlled in-memory dependencies. */
export async function exerciseManagedPostgresMetadata(documents: StructuredDocumentStore, organizationId: OrganizationId) {
  assert.equal(typeof documents.publishWithStableReads, "function");
  const namespace = "qualification.model-persistence", key = randomUUID();
  const own = documents.forOrganization(organizationId);
  const foreign = documents.forOrganization(createOrganizationId("qualification.foreign." + randomUUID()));
  await own.writeDocument(namespace, key, {owner: "own", approved: true}, {expectedRevision: 0});
  await foreign.writeDocument(namespace, key, {owner: "foreign", approved: true}, {expectedRevision: 0});
  assert.equal((await own.readDocument<{owner: string}>(namespace, key))?.value.owner, "own");
  assert.equal((await foreign.readDocument<{owner: string}>(namespace, key))?.value.owner, "foreign");
  assert.equal(await documents.readDocument(namespace, key), undefined);
  let sends = 0;
  const check = async (reader: StructuredDocumentStore) =>
    (await reader.forOrganization(organizationId).readDocument<{approved: boolean}>(namespace, key))?.value.approved === true;
  const send = () => {sends++; return true;};
  assert.equal(await documents.publishWithStableReads!(check, send), true); assert.equal(sends, 1);
  await own.writeDocument(namespace, key, {owner: "own", approved: false}, {expectedRevision: 1});
  assert.equal(await documents.publishWithStableReads!(check, send), false); assert.equal(sends, 1);
  return Object.freeze({organizationScoping: true, nativePublication: true, stalePublicationDenied: true});
}

/** Capture the original close before later fixture initialization can reject. */
export function createManagedPostgresProbeCleanup(openDatabase: ModelQualificationDatabaseFactory) {
  let opened = false, originalClose: (() => Promise<void>) | undefined;
  let finishing: Promise<{freshRootRemoved: boolean; containerStopped: boolean; cleanupFailed: boolean}> | undefined;
  const open: ModelQualificationDatabaseFactory = async folder => {
    assert.equal(opened, false); opened = true;
    const database = await openDatabase(folder), close = database.close.bind(database);
    let settling: Promise<void> | undefined;
    originalClose = () => settling ??= Promise.resolve().then(close);
    return {documents: database.documents, close: originalClose};
  };
  const finish = (callbacks: readonly (() => Promise<void>)[], stop: () => boolean) => finishing ??= (async () => {
    let freshRootRemoved = false, containerStopped = false, cleanupFailed = false;
    try {freshRootRemoved = await closePublicModelHostFixture(callbacks);} catch {cleanupFailed = true;}
    // Missing outer callback means root cleanup is unknown; it does not erase
    // the already returned original database owner or authorize root adoption.
    try {await originalClose?.();} catch {cleanupFailed = true;}
    try {containerStopped = stop();} catch {cleanupFailed = true;}
    return Object.freeze({freshRootRemoved, containerStopped, cleanupFailed});
  })();
  return {open, finish};
}

async function main() {
  requireManagedPostgresExecution(process.env, process.argv);
  const root = await realpath(path.resolve(".")), record = await prepareManagedPostgresObservation(root);
  const {acquireDatabase, stopDatabase} = await import("../visual-composer/managed-reference-database.mjs");
  let stage: Stage = "admission", errorKind: Observation["errorKind"] = null, reference: string | undefined;
  let persistence: ReturnType<typeof createManagedTrainingPostgresFactory> | undefined;
  let owner: ReturnType<typeof createManagedPostgresProbeCleanup> | undefined;
  const cleanup: (() => Promise<void>)[] = [];
  const facts = {modelMetadata: false, organizationScoping: false, nativePublication: false, stalePublicationDenied: false,
    originalDatabaseClosed: false, freshRootRemoved: false, containerStopped: false};
  const previousTemp = process.env.TEMP, previousTmp = process.env.TMP;
  try {
    const parent = await publicModelHostTemporaryParent(process.env.LOCALAPPDATA); process.env.TEMP = process.env.TMP = parent;
    stage = "container"; const acquired = await acquireDatabase(root); assert.equal(acquired.status, "ready"); reference = acquired.database_reference;
    persistence = createManagedTrainingPostgresFactory(root, reference);
    owner = createManagedPostgresProbeCleanup(persistence.open);
    stage = "metadata"; const f = await trainingPublicFixture(close => cleanup.push(close), false, true, owner.open);
    const registry = createLocalModelRegistryAdapter({documents: f.organizationDocuments, rootDirectory: f.folder,
      filePath: path.join(f.folder, "unused-models.json"), discovery: {enabled: false}});
    const model = await registry.readRecordedModel!(f.workspaceId, "model.public-training"); assert.ok(model); facts.modelMetadata = true;
    stage = "publication"; Object.assign(facts, await exerciseManagedPostgresMetadata(f.documents, f.identity.organizationId));
    assert.equal(f.reads(), 0); stage = "shutdown";
  } catch (error) {errorKind = error instanceof Error && error.name === "AssertionError" ? "AssertionError" : "Error";}
  finally {
    try {
      owner ??= createManagedPostgresProbeCleanup(async () => {throw Error("No database owner was acquired.");});
      const result = await owner.finish(cleanup, () => reference !== undefined && stopDatabase(root, reference).status === "stopped");
      facts.freshRootRemoved = result.freshRootRemoved; facts.containerStopped = result.containerStopped;
      if (result.cleanupFailed) errorKind ??= "Error";
      const state = persistence?.inspect(); facts.originalDatabaseClosed = state?.phase === "closed" && state.openOwners === 0 && state.databaseRemoved && state.roleRemoved;
    } catch {errorKind ??= "Error";}
    if (previousTemp === undefined) delete process.env.TEMP; else process.env.TEMP = previousTemp;
    if (previousTmp === undefined) delete process.env.TMP; else process.env.TMP = previousTmp;
  }
  if (!FLAGS.every(key => facts[key])) errorKind ??= "Error";
  if (!errorKind) stage = "complete";
  const result = await record({...facts, status: errorKind ? "failed" : "passed", stage,
    modelStarted: false, modelQualityTested: false, downloadsStarted: false, errorKind});
  process.stdout.write(JSON.stringify(result) + "\n"); if (errorKind) process.exitCode = 1;
}

if (require.main === module) void main().catch(() => {
  process.stderr.write(JSON.stringify({status: "unconfirmed", code: "managed-model-postgres.unavailable", modelStarted: false, modelQualityTested: false}) + "\n");
  process.exitCode = 1;
});
