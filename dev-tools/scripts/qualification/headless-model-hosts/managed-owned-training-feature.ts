/** Explicit Managed model entry. Importing starts no database or model. */
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {lstat, mkdir, open, readdir, realpath} from "node:fs/promises";
import path from "node:path";
import {readStrictPassiveRecord} from "../../../../modules/contracts/shared";
import {runManagedPublicTrainingFeature} from "./managed-public-training-feature";
import {checkedPublicModelHostObservation, readPinnedPublicModelHostInputs, requirePublicModelHostExecution} from "./public-model-host-inputs";

export const MANAGED_MODEL_DATABASE_OUTCOMES = ".local-codex/headless-managed-model-database-outcomes";
const HASH = /^[a-f0-9]{64}$/, ID = /^[a-f0-9]{32}$/;
type Primary = Awaited<ReturnType<typeof runManagedPublicTrainingFeature>>;
export interface ManagedDatabaseOutcome {
  schema_version: "managed-model-database-outcome-v1";
  attempt_digest: string; status: "passed" | "failed";
  databaseAcquired: boolean; databaseStopped: boolean; modelInvoked: boolean;
  primary_record_id: string | null; primary_digest: string | null;
  modelQualityTested: false; errorKind: "Error" | null;
}

export function managedPrimaryDigest(raw: unknown) {
  const primary = checkedPublicModelHostObservation(raw);
  // The strict flat primary schema contains only ASCII strings, booleans,
  // null and bounded integers. This matches Python's canonical JSON digest.
  const sorted = Object.fromEntries(Object.keys(primary).sort().map(key => [key, primary[key as keyof typeof primary]]));
  return createHash("sha256").update(JSON.stringify(sorted, null, 2) + "\n").digest("hex");
}

export function checkedManagedDatabaseOutcome(raw: unknown): ManagedDatabaseOutcome {
  const row = readStrictPassiveRecord(raw, ["schema_version", "attempt_digest", "status", "databaseAcquired", "databaseStopped", "modelInvoked",
    "primary_record_id", "primary_digest", "modelQualityTested", "errorKind"]);
  assert.equal(row.schema_version, "managed-model-database-outcome-v1");
  assert.ok(typeof row.attempt_digest === "string" && HASH.test(row.attempt_digest));
  assert.ok(row.status === "passed" || row.status === "failed");
  for (const key of ["databaseAcquired", "databaseStopped", "modelInvoked"]) assert.equal(typeof row[key], "boolean");
  assert.equal(row.modelQualityTested, false); assert.ok(row.errorKind === null || row.errorKind === "Error");
  assert.ok(row.primary_record_id === null || typeof row.primary_record_id === "string" && ID.test(row.primary_record_id));
  assert.ok(row.primary_digest === null || typeof row.primary_digest === "string" && HASH.test(row.primary_digest));
  assert.equal(row.primary_record_id === null, row.primary_digest === null);
  if (row.databaseStopped || row.modelInvoked) assert.equal(row.databaseAcquired, true);
  if (row.primary_record_id !== null) assert.equal(row.modelInvoked, true);
  if (row.status === "passed") assert.ok(row.databaseAcquired && row.databaseStopped && row.modelInvoked && row.primary_digest && row.errorKind === null);
  else assert.equal(row.errorKind, "Error");
  return Object.freeze({...row}) as unknown as ManagedDatabaseOutcome;
}

/** Dependencies are fixed Source-owned test seams, never CLI configuration. */
export async function exerciseOwnedManagedTraining(attemptDigest: string, dependencies: {
  acquire(): Promise<{status: "ready"; database_reference: string}>;
  train(reference: string): Promise<Primary>;
  stop(reference: string): {status: "stopped"; database_reference: string};
}) {
  assert.ok(HASH.test(attemptDigest));
  let reference: string | undefined, primary: Primary | undefined, invoked = false, stopped = false, errorKind: "Error" | null = null;
  try {
    const acquired = await dependencies.acquire();
    assert.equal(acquired.status, "ready");
    assert.match(acquired.database_reference, /^\.local-codex\/managed-reference\/[a-f0-9]{16}\/private-state\.json$/);
    reference = acquired.database_reference; invoked = true;
    const result = await dependencies.train(reference);
    assert.ok(ID.test(result.recordId));
    checkedPublicModelHostObservation(result.observation); primary = result;
    if (primary.observation.status !== "passed") errorKind = "Error";
  } catch {errorKind = "Error";}
  finally {
    if (reference) try {
      const result = dependencies.stop(reference);
      assert.equal(result.database_reference, reference); assert.equal(result.status, "stopped"); stopped = true;
    } catch {errorKind = "Error";}
  }
  return checkedManagedDatabaseOutcome({schema_version: "managed-model-database-outcome-v1", attempt_digest: attemptDigest,
    status: !errorKind && stopped && primary ? "passed" : "failed", databaseAcquired: reference !== undefined, databaseStopped: stopped,
    modelInvoked: invoked, primary_record_id: primary?.recordId ?? null,
    primary_digest: primary ? managedPrimaryDigest(primary.observation) : null, modelQualityTested: false, errorKind: errorKind ?? (!primary || !stopped ? "Error" : null)});
}

async function checkedDirectory(target: string) {
  const facts = await lstat(target, {bigint: true});
  assert.ok(facts.isDirectory() && !facts.isSymbolicLink() && await realpath(target) === target); return facts;
}

export async function prepareManagedDatabaseOutcome(root: string, marker: string) {
  assert.ok(path.isAbsolute(root) && path.resolve(root) === root && HASH.test(marker)); await checkedDirectory(root);
  await checkedDirectory(path.join(root, ".local-codex"));
  const directory = path.join(root, MANAGED_MODEL_DATABASE_OUTCOMES);
  try {await mkdir(directory);} catch (error) {if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;}
  const original = await checkedDirectory(directory); assert.ok((await readdir(directory)).length < 64);
  // Admission must not start effects for a previously used paired outcome name.
  const destination = path.join(directory, marker + ".json");
  await assert.rejects(lstat(destination), {code: "ENOENT"});
  let consumed = false;
  return async (raw: unknown) => {
    assert.equal(consumed, false); const row = checkedManagedDatabaseOutcome(raw); assert.equal(row.attempt_digest, marker);
    const bytes = Buffer.from(JSON.stringify(row) + "\n"); assert.ok(bytes.length <= 2048);
    const current = await checkedDirectory(directory);
    assert.equal(current.dev, original.dev); assert.equal(current.ino, original.ino); assert.ok((await readdir(directory)).length < 64);
    consumed = true; const handle = await open(destination, "wx", 0o600);
    try {await handle.writeFile(bytes); await handle.sync();} finally {await handle.close();}
    return row;
  };
}

async function main() {
  requirePublicModelHostExecution(process.env, process.argv); assert.equal(process.platform, "win32");
  const marker = process.env.ASB_MANAGED_MODEL_TRIAL_MARKER;
  assert.ok(marker && HASH.test(marker));
  assert.equal(process.env.ASB_HEADLESS_TRAINING_TEST_DATABASE, undefined);
  await readPinnedPublicModelHostInputs(process.env);
  const root = await realpath(path.resolve(".")), record = await prepareManagedDatabaseOutcome(root, marker);
  const {acquireDatabase, stopDatabase} = await import("../visual-composer/managed-reference-database.mjs");
  const outcome = await exerciseOwnedManagedTraining(marker, {
    acquire: () => acquireDatabase(root), stop: reference => stopDatabase(root, reference),
    async train(reference) {
      process.env.ASB_HEADLESS_TRAINING_TEST_DATABASE = reference;
      try {return await runManagedPublicTrainingFeature();}
      finally {delete process.env.ASB_HEADLESS_TRAINING_TEST_DATABASE;}
    },
  });
  await record(outcome); process.stdout.write(JSON.stringify(outcome) + "\n"); if (outcome.status !== "passed") process.exitCode = 1;
}

if (require.main === module) void main().catch(() => {
  process.stderr.write(JSON.stringify({status: "unconfirmed", code: "managed-model-trial.unavailable", modelQualityTested: false}) + "\n");
  process.exitCode = 1;
});
