import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { lstatSync, realpathSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { acquireDatabase, stopDatabase } from "./managed-reference-database.mjs";
import { resolveManagedContinuityNpm } from "./managed-system-continuity-journey.ts";
import { readContextModelAcquisition } from "./headless-context-fixture.ts";
import { runManagedContextJourney } from "./managed-headless-context.ts";
import { checkPythonRuntimeInstallationAsync } from "../../../../modules/adapters/runtime/python/checkPythonRuntimeInstallation.ts";

const root = realpathSync(fileURLToPath(new URL("../../../..", import.meta.url)));
const folder = "dev-tools/scripts/qualification/visual-composer/";
class ContextPortfolioPreflightError extends Error {
  constructor(readonly readiness: "missing" | "unsupported" | "incomplete") { super("The existing Context runtime is unavailable."); }
}

function run(args: string[], timeout: number, env: NodeJS.ProcessEnv, stdio: "inherit" | "ignore" = "inherit") {
  const result = spawnSync(process.execPath, args, {cwd: root, env, windowsHide: true, timeout, stdio});
  return !result.error && result.status === 0;
}

/** Run one feature at a time. A repetition requires the preceding run to pass. */
async function main() {
  assert.equal(process.platform, "win32");
  assert.equal(realpathSync(process.cwd()), root);
  const [host, repetitions, ...extra] = process.argv.slice(2);
  assert(repetitions === undefined || repetitions === "--repeat");
  assert.equal(extra.length, 0);
  assert(host === "desktop" || host === "managed");
  const runs = repetitions === "--repeat" ? 2 : 1;
  await readContextModelAcquisition(root, process.env.VISUAL_COMPOSER_CONTEXT_MODEL_ACQUISITION);
  const npm = resolveManagedContinuityNpm();
  const env: NodeJS.ProcessEnv = {...process.env, npm_execpath: npm, NODE_OPTIONS: "--preserve-symlinks --preserve-symlinks-main", TSX_DISABLE_CACHE: "1",
    HF_HUB_OFFLINE: "1", HF_DATASETS_OFFLINE: "1", TRANSFORMERS_OFFLINE: "1", PIP_NO_INDEX: "1"};
  const python = env.PYTHON;
  if (!python || !isAbsolute(python) || python.startsWith("\\\\") || !/[\\/]python\.exe$/i.test(python) ||
      !lstatSync(python, {throwIfNoEntry: false})?.isFile() || realpathSync(python) !== resolve(python))
    throw new ContextPortfolioPreflightError("missing");
  const readiness = await checkPythonRuntimeInstallationAsync({command: python,
    cwd: join(root, "modules/adapters/runtime/python/worker"), env});
  if (readiness !== "ready") throw new ContextPortfolioPreflightError(readiness);
  if (host === "desktop") {
    for (let iteration = 0; iteration < runs; iteration++)
      assert(run([folder + "headless-context-default-port.mjs"], 720_000, env), "Desktop Context run requires review.");
    return;
  }
  assert(run([npm, "run", "build:thin-client"], 180_000, env, "ignore"), "Managed Context client build failed.");
  for (let iteration = 0; iteration < runs; iteration++) {
    const database = await acquireDatabase(root);
    let passed = false;
    try {
      passed = await runManagedContextJourney(database.database_reference);
    } finally {
      stopDatabase(root, database.database_reference);
    }
    assert(passed, "Managed Context run requires review.");
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main().then(() => process.stdout.write('{"status":"host-run-finished","portfolio":"review-required"}\n'), error => {
    const code = error instanceof ContextPortfolioPreflightError ? `context-portfolio.runtime-${error.readiness}` : "context-portfolio.host-run-unqualified";
    process.stderr.write(JSON.stringify({status: "failed", code}) + "\n");
    process.exitCode = 1;
  });
}
