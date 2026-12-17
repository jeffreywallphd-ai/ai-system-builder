import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {realpathSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {DESKTOP_SYSTEM_PORTFOLIO_ARGUMENTS, requireDesktopSystemFocusConsent} from "./desktop-system-workflow-profile.ts";
import {resolveManagedContinuityNpm} from "./managed-system-continuity-journey.ts";
import {qualifyManagedSystemWorkflow} from "./managed-headless-system-workflow.ts";

const root = realpathSync(fileURLToPath(new URL("../../../..", import.meta.url)));

async function main() {
  assert.equal(process.platform, "win32");
  assert.equal(realpathSync(process.cwd()), root);
  const [host, repeat, ...extra] = process.argv.slice(2);
  assert.ok((host === "desktop" || host === "managed") && repeat === "--repeat" && extra.length === 0);
  if (host === "desktop") requireDesktopSystemFocusConsent(process.env);
  for (let index = 0; index < 2; index++) {
    if (host === "managed") {
      await qualifyManagedSystemWorkflow("form", true);
      continue;
    }
    const env = {...process.env, npm_execpath: resolveManagedContinuityNpm(), VISUAL_COMPOSER_SYSTEM_PORTFOLIO: "1",
      VISUAL_COMPOSER_MODEL_WINDOW_NODE_SEED: "1", HF_HUB_OFFLINE: "1", HF_DATASETS_OFFLINE: "1", TRANSFORMERS_OFFLINE: "1", PIP_NO_INDEX: "1"};
    const result = spawnSync(process.execPath, [...DESKTOP_SYSTEM_PORTFOLIO_ARGUMENTS, "--reporter=line"], {
      cwd: root, env, windowsHide: true, stdio: "inherit", timeout: 840_000,
    });
    assert.ok(!result.error && result.status === 0, "Desktop system portfolio run requires review.");
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main().then(() => process.stdout.write('{"status":"passed","feature":"asset-system-portfolio"}\n'), () => {
    process.stderr.write('{"status":"failed","code":"asset-system-portfolio.unqualified"}\n');
    process.exitCode = 1;
  });
}
