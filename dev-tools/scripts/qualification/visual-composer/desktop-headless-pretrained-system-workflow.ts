/** Explicit real-model feature entry. No downloads, training or answer scoring. */
import assert from "node:assert/strict";
import {lstatSync, realpathSync} from "node:fs";
import path from "node:path";
import {spawnSync} from "node:child_process";
import {PRETRAINED_DESKTOP_SYSTEM_WORKFLOW_ARGUMENTS, requireDesktopSystemFocusConsent} from "./desktop-system-workflow-profile";
import {inspectPretrainedSystemInput, pretrainedSystemProcessEnvironment, pretrainedSystemRuntimeEnvironment} from "./headless-pretrained-system-fixture";
import {inspectTrainingDependencies} from "./training-host-fixture";

let stage = "focus-preflight";
async function main() {
  requireDesktopSystemFocusConsent(process.env); assert.equal(process.argv.length, 2); assert.equal(process.platform, "win32");
  stage = "existing-inputs";
  inspectPretrainedSystemInput(process.env); // Fail before packaging/launch when existing inputs do not verify.
  stage = "installed-dependencies";
  await inspectTrainingDependencies({...pretrainedSystemProcessEnvironment(process.env),
    ...pretrainedSystemRuntimeEnvironment(process.cwd(), process.env)}); // Read-only probes refuse installation.
  const candidates = [process.env.npm_execpath, path.join(path.dirname(process.execPath), "node_modules/npm/bin/npm-cli.js"),
    process.env.ProgramFiles ? path.join(process.env.ProgramFiles, "nodejs/node_modules/npm/bin/npm-cli.js") : undefined];
  const npm = candidates.find(value => {
    if (!value || !path.isAbsolute(value) || path.basename(value) !== "npm-cli.js") return false;
    try {return lstatSync(value).isFile() && realpathSync(value) === path.resolve(value);} catch {return false;}
  });
  assert.ok(npm);
  stage = "packaged-system-journey";
  const result = spawnSync(process.execPath, [...PRETRAINED_DESKTOP_SYSTEM_WORKFLOW_ARGUMENTS], {cwd: process.cwd(),
    env: {...process.env, npm_execpath: npm, VISUAL_COMPOSER_MODEL_WINDOW_NODE_SEED: "1"}, windowsHide: true, stdio: "inherit", timeout: 840_000});
  assert.ok(!result.error && result.status === 0);
  process.stdout.write('{"status":"passed","feature":"pretrained-desktop-system","model_quality_tested":false}\n');
}
if (require.main === module) void main().catch(() => {
  process.stderr.write(JSON.stringify({status: "not-qualified", feature: "pretrained-desktop-system", stage, model_quality_tested: false}) + "\n");
  process.exitCode = 1;
});
