import assert from "node:assert/strict";
import {lstatSync, realpathSync} from "node:fs";
import path from "node:path";
import {spawnSync} from "node:child_process";
import {DesktopAssetFocusRequiredError} from "./desktop-asset-workflow-profile";
import {DESKTOP_SYSTEM_WORKFLOW_ARGUMENTS, requireDesktopSystemFocusConsent} from "./desktop-system-workflow-profile";

// Select one feature case through the original guarded source/package setup.
// Refuse before package/app launch when native focus was not authorized.
try {
  requireDesktopSystemFocusConsent(process.env);
  assert.equal(process.argv.length, 2); assert.equal(process.platform, "win32");
  const candidates = [process.env.npm_execpath, path.join(path.dirname(process.execPath), "node_modules/npm/bin/npm-cli.js"),
    process.env.ProgramFiles ? path.join(process.env.ProgramFiles, "nodejs/node_modules/npm/bin/npm-cli.js") : undefined];
  const npm = candidates.find(value => {
    if (!value || !path.isAbsolute(value) || path.basename(value) !== "npm-cli.js") return false;
    try {return lstatSync(value).isFile() && realpathSync(value) === path.resolve(value);} catch {return false;}
  });
  assert.ok(npm);
  const result = spawnSync(process.execPath, [...DESKTOP_SYSTEM_WORKFLOW_ARGUMENTS], {cwd: process.cwd(),
    env: {...process.env, npm_execpath: npm, VISUAL_COMPOSER_MODEL_WINDOW_NODE_SEED: "1"}, windowsHide: true, stdio: "inherit", timeout: 840_000});
  assert.ok(!result.error && result.status === 0);
  process.stdout.write('{"status":"passed","feature":"desktop-system-workflow"}\n');
} catch (error) {
  process.stderr.write(JSON.stringify({status: "not-qualified", feature: "desktop-system-workflow",
    code: error instanceof DesktopAssetFocusRequiredError ? "qualification.foreground-preference-required" : "qualification.feature-failed"}) + "\n");
  process.exitCode = 1;
}
