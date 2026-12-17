import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
import {lstat, realpath} from "node:fs/promises";
import path from "node:path";
import {publicModelHostEnvironment, readPinnedPublicModelHostInputs} from "../../headless-model-hosts/public-model-host-inputs";
import {readPackagedTrainingInputEnvelope} from "../../headless-model-hosts/packaged-training-input-envelope";
import {allocatePackagedTrainingProfile} from "./packaged-training-profile-lifecycle";

/** Prepare only inputs in the admitted fresh run. No worker or model starts here. */
export async function preparePackagedTrainingProfile(environment: NodeJS.ProcessEnv, port: number) {
  const root = await realpath(process.cwd());
  const {VISUAL_COMPOSER_QUALIFICATION_RUN_ID: runId, VISUAL_COMPOSER_QUALIFICATION_SOURCE_REVISION: sourceRevision,
    VISUAL_COMPOSER_ELECTRON_NODE_EXECUTABLE: nodeExecutable} = environment;
  assert.ok(runId && /^[a-z0-9-]{20,80}$/.test(runId));
  assert.ok(sourceRevision && /^source\.[a-f0-9]{64}$/.test(sourceRevision));
  assert.ok(nodeExecutable && path.isAbsolute(nodeExecutable) && await realpath(nodeExecutable) === nodeExecutable);
  const runKey = createHash("sha256").update(runId).digest("hex").slice(0, 16);
  const base = path.join(root, "artifacts", "qualification", "visual-composer", "d", runKey, "desktop");
  assert.equal(environment.VISUAL_COMPOSER_DESKTOP_DATA_ROOT, base);

  const packageDirectory = path.join(root, "out", "ai-system-builder-win32-x64");
  const executable = path.join(packageDirectory, "ai-system-builder.exe");
  const workerRoot = path.join(packageDirectory, "resources", "worker");
  assert.equal(environment.VISUAL_COMPOSER_DESKTOP_EXECUTABLE, executable);
  const electronNode = path.join(root, "node_modules", "electron", "dist", "electron.exe");
  assert.ok(nodeExecutable === electronNode ||
    environment.VISUAL_COMPOSER_MODEL_WINDOW_NODE_SEED === "1" && nodeExecutable === process.execPath,
  "The qualification setup must supply its original seed executable.");
  for (const file of [nodeExecutable, executable, path.join(workerRoot, "main.py"),
    path.join(workerRoot, "native", "windows_original_worker_launch.py")]) {
    const entry = await lstat(file);
    assert.ok(entry.isFile() && !entry.isSymbolicLink() && entry.nlink === 1 && await realpath(file) === file);
  }
  const pinned = await readPinnedPublicModelHostInputs(environment);
  const profile = allocatePackagedTrainingProfile(base);
  const {dataRoot} = profile;
  const offlineEnvironment = publicModelHostEnvironment(environment, dataRoot, port);
  const seedEnvironment = {...offlineEnvironment, VISUAL_COMPOSER_DESKTOP_DATA_ROOT: dataRoot,
    VISUAL_COMPOSER_QUALIFICATION_RUN_ID: runId, VISUAL_COMPOSER_QUALIFICATION_SOURCE_REVISION: sourceRevision,
    ELECTRON_RUN_AS_NODE: "1"};
  const seed = (file: string, flags: readonly string[] = []) => {
    const script = path.join(root, "dev-tools", "scripts", "qualification", file);
    const result = spawnSync(nodeExecutable, ["--preserve-symlinks", "--preserve-symlinks-main", "--import", "tsx", script, ...flags],
      {cwd: root, env: seedEnvironment, windowsHide: true, encoding: "utf8", timeout: 45_000, maxBuffer: 8192});
    assert.ok(!result.error && result.status === 0, "The isolated Desktop training seed did not complete.");
    return result.stdout.trim();
  };
  seed("visual-composer/visual-composer-desktop-seed.ts");
  const output = seed("headless-model-hosts/packaged-training-inputs.ts", ["--seed-packaged-training-portfolio"]);
  const fixture = readPackagedTrainingInputEnvelope(output, {runId, sourceRevision,
    workspaceId: `workspace.training-portfolio.${runKey}`, modelRecordId: "model.actual-public-tiny"});
  const appEnvironment = {...offlineEnvironment, PYTHON_RUNTIME_COMMAND: pinned.python, PYTHON_RUNTIME_ARGS: "main.py",
    PYTHON_RUNTIME_WORKER_DIR: workerRoot};
  return {profile, executable, workerRoot, python: pinned.python, appEnvironment, fixture};
}
