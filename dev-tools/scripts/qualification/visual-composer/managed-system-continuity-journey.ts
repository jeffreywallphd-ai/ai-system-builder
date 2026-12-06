/** Fixed actual UI/backend continuity case; imported seams run no application. */
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {spawnSync} from "node:child_process";
import {lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync} from "node:fs";
import path from "node:path";
import {qualifyManagedBrowserConsent, ManagedBrowserConsentQualificationError} from "./managed-headless-browser-consent";
import {readAssetSystemSourceIdentity, assertAssetSystemSourceIdentity} from "../asset-system-source-identity.mjs";

export interface ManagedContinuitySteps<T> {
  build(): void | Promise<void>;
  acquire(): Promise<{database_reference: string}>;
  run(reference: string): Promise<T>;
  stop(reference: string): void | Promise<void>;
}

/** Only the acquisition result supplies ownership. An acquisition failure never
 * permits adoption of an old reference. Cleanup must settle before success. */
export async function runManagedContinuityLifecycle<T>(steps: ManagedContinuitySteps<T>) {
  await steps.build();
  const database = await steps.acquire();
  assert.match(database.database_reference, /^\.local-codex\/managed-reference\/[a-f0-9]{16}\/private-state\.json$/);
  try {return await steps.run(database.database_reference);}
  finally {await steps.stop(database.database_reference);}
}

/** Private single-process test configuration, restored after the awaited case.
 * It cannot enable another ambient extended browser scenario. */
export async function withManagedContinuityCase<T>(reference: string, run: () => Promise<T>, environment: NodeJS.ProcessEnv = process.env) {
  assert.match(reference, /^\.local-codex\/managed-reference\/[a-f0-9]{16}\/private-state\.json$/);
  const controlled = (key: string) => key.startsWith("MANAGED_HEADLESS_") || key === "MANAGED_REFERENCE_DATABASE";
  const saved = new Map(Object.keys(environment).filter(controlled).map(key => [key, environment[key]]));
  const clear = () => {for (const key of Object.keys(environment).filter(controlled)) delete environment[key];};
  clear(); environment.MANAGED_REFERENCE_DATABASE = reference;
  environment.MANAGED_HEADLESS_PRESENTATION_TEST = "1";
  environment.MANAGED_HEADLESS_BROWSER_IN_FLIGHT_EDIT = "1";
  try {return await run();}
  finally {clear(); for (const [key, value] of saved) {if (value !== undefined) environment[key] = value;}}
}

/** Same checked installed locations as the existing Managed/Desktop runners.
 * Parameters are a filesystem-unit seam, never CLI command arguments. */
export function resolveManagedContinuityNpm(environment: NodeJS.ProcessEnv = process.env, executable = process.execPath) {
  assert.ok(path.isAbsolute(executable));
  const candidates = [environment.npm_execpath,
    path.join(path.dirname(executable), "node_modules/npm/bin/npm-cli.js"),
    environment.ProgramFiles && path.join(environment.ProgramFiles, "nodejs/node_modules/npm/bin/npm-cli.js")];
  const selected = candidates.find(value => {
    if (!value || !path.isAbsolute(value) || path.basename(value) !== "npm-cli.js") return false;
    try {return lstatSync(value).isFile() && realpathSync(value) === path.resolve(value);} catch {return false;}
  });
  assert.ok(selected, "The existing installed npm CLI is unavailable."); return selected;
}

function physicalDirectory(value: string) {
  const info = lstatSync(value);
  assert.ok(info.isDirectory() && !info.isSymbolicLink() && realpathSync(value) === value);
}
function outputProfile(root: string) {
  physicalDirectory(root); let current = root;
  for (const segment of ["artifacts", "qualification", "visual-composer", "d"]) {
    current = path.join(current, segment);
    if (!lstatSync(current, {throwIfNoEntry: false})) mkdirSync(current);
    physicalDirectory(current);
  }
  const result = path.join(current, `continuity-${randomUUID().replaceAll("-", "")}`);
  mkdirSync(result); physicalDirectory(result); return result;
}
function readEvidence(file: string) {
  const before = lstatSync(file);
  assert.ok(before.isFile() && !before.isSymbolicLink() && before.nlink === 1 && before.size > 0 && before.size <= 1024 ** 2);
  assert.equal(realpathSync(file), file);
  const bytes = readFileSync(file), after = lstatSync(file);
  assert.deepEqual([after.dev, after.ino, after.size, after.mtimeMs], [before.dev, before.ino, before.size, before.mtimeMs]);
  assert.equal(bytes.length, before.size); return JSON.parse(bytes.toString("utf8"));
}

async function main() {
  assert.equal(process.platform, "win32"); assert.equal(process.argv.length, 2);
  const root = realpathSync(path.resolve(__dirname, "../../../.."));
  assert.equal(realpathSync(process.cwd()), root);
  const output = outputProfile(root), source = await readAssetSystemSourceIdentity(root);
  let stage = "build", failureStage: string | undefined, passed = false, databaseAcquired = false, databaseStopped = false;
  let originalProfile: string | undefined;
  let journeyPhase: string | undefined;
  let databaseOperator: typeof import("./managed-reference-database.mjs") | undefined;
  const evidence: Record<string, boolean> = {};
  try {
    for (const key of ["DOCKER_CONTEXT", "DOCKER_TLS_VERIFY", "DOCKER_CERT_PATH"]) delete process.env[key];
    process.env.DOCKER_HOST = "npipe:////./pipe/dockerDesktopLinuxEngine";
    await runManagedContinuityLifecycle({
      build() {
        const npm = resolveManagedContinuityNpm();
        const result = spawnSync(process.execPath, [npm, "run", "build:thin-client"], {
          cwd: root, env: process.env, windowsHide: true, stdio: "ignore", timeout: 180_000});
        assert.ok(!result.error && result.status === 0);
      },
      async acquire() {
        stage = "database"; databaseOperator = await import("./managed-reference-database.mjs");
        const database = await databaseOperator.acquireDatabase(root); databaseAcquired = true; return database;
      },
      async run(reference) {
        stage = "journey";
        try {
          const result = await withManagedContinuityCase(reference, qualifyManagedBrowserConsent);
          assert.equal(result.sourceRevision, source);
          const profile = path.relative(path.join(root, "artifacts/qualification/visual-composer/d"), result.runRoot);
          assert.match(profile, /^managed-[a-f0-9]{32}$/); physicalDirectory(result.runRoot); originalProfile = profile;
          for (const flag of ["in_flight_edit_authorized_before_revoke", "revoke_disables_retry",
            "in_flight_edit_switch_precedes_journal_commit", "in_flight_edit_one_durable_save_without_presentation"]) {
            assert.equal(result.evidence[flag], true); evidence[flag] = true;
          }
          const host = readEvidence(path.join(result.runRoot, "managed-host-evidence.json"));
          assert.equal(host.source_revision, source); assert.equal(host.status, "completed");
          assert.equal(host.checks.graceful_exit, true); assert.equal(host.checks.cleanup_error_count, 0);
          assert.equal(host.checks.physical_workers_alive_after_shutdown, 0);
          evidence.original_owned_host_cleanup_confirmed = true;
        } catch(error) {
          if (error instanceof ManagedBrowserConsentQualificationError && error.sourceRevision === source) {
            originalProfile = error.profile ?? undefined; journeyPhase = error.phase;
          }
          failureStage = "journey"; throw error;
        }
      },
      async stop(reference) {
        stage = "database-stop";
        try {assert.ok(databaseOperator); databaseOperator.stopDatabase(root, reference); databaseStopped = true;}
        catch(error) {failureStage ??= "database-stop"; throw error;}
      },
    });
    passed = true; stage = "complete";
  } catch {failureStage ??= stage;}
  finally {
    try {await assertAssetSystemSourceIdentity(root, source);} catch {passed = false; failureStage ??= "source-integrity";}
    physicalDirectory(output);
    const report = {schema_version: "managed-system-continuity-journey-v1", source_revision: source,
      status: passed && databaseStopped ? "passed" : "failed", stage, failure_stage: failureStage ?? null,
      original_profile: originalProfile ?? null, journey_phase: journeyPhase ?? null,
      database_acquired: databaseAcquired, database_stopped: databaseStopped, evidence,
      parent_qualification: "not-asserted", model_execution: "not-run"};
    const bytes = JSON.stringify(report, null, 2) + "\n"; assert.ok(Buffer.byteLength(bytes) <= 32 * 1024);
    writeFileSync(path.join(output, "managed-system-continuity-evidence.json"), bytes, {flag: "wx"});
  }
  assert.ok(passed && databaseStopped);
}
if (require.main === module) void main().then(() => {
  process.stdout.write('{"status":"passed","feature":"managed-system-continuity"}\n');
}).catch(() => {
  process.stderr.write('{"status":"failed","code":"managed-system-continuity.unqualified"}\n'); process.exitCode = 1;
});
