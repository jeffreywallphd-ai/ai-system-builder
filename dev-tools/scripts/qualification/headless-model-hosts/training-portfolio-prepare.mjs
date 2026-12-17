import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {mkdir, realpath} from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {hash, ordinary, writeFresh} from "../../../helpers/native-qualification/provided-data/package-tree.mjs";
import {assertAssetSystemSourceIdentity, readAssetSystemSourceIdentity} from "../asset-system-source-identity.mjs";
import {fixedManagedBrowserDigest, fixedTrainingPackageDigest} from "./training-portfolio-admission.mjs";

export function preparationReceiptLine(record) {
  const canonical = Object.fromEntries(Object.entries(record).sort(([left], [right]) => left < right ? -1 : 1));
  // Match control_plane.storage.canonical_bytes for this fixed, flat ASCII record.
  return hash(Buffer.from(JSON.stringify(canonical, null, 2) + "\n")) + "\n";
}

/** Builds only the usual Desktop package and static Managed client. The
 * reviewed preparation receipt is required by the separate attempt guard. */
async function prepare() {
  assert.equal(process.platform, "win32");
  assert.deepEqual(process.argv.slice(2), []);
  const root = await realpath(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../.."));
  assert.equal(root, await realpath(process.cwd()));
  const digest = process.env.AISB_TRAINING_PORTFOLIO_PREPARE_SOURCE;
  const id = process.env.AISB_TRAINING_PORTFOLIO_PREPARE_ID;
  assert.match(digest, /^[a-f0-9]{64}$/);
  assert.match(id, /^[a-f0-9]{32}$/);
  const source = await readAssetSystemSourceIdentity(root);
  const base = path.join(root, ".local-codex", "headless-training-portfolio-trials");
  await ordinary(base, true);
  const preparation = path.join(base, "prepared-" + id);
  await mkdir(preparation);
  const node = await realpath(process.execPath);
  const npm = path.join(path.dirname(node), "node_modules", "npm", "bin", "npm-cli.js");
  await ordinary(npm);
  const allowed = new Set(["SYSTEMROOT", "WINDIR", "COMSPEC", "PATH", "PATHEXT", "USERPROFILE", "LOCALAPPDATA",
    "APPDATA", "PROGRAMDATA", "PROGRAMFILES", "PROGRAMFILES(X86)", "PROCESSOR_ARCHITECTURE", "PROCESSOR_ARCHITEW6432", "TEMP", "TMP"]);
  const environment = Object.fromEntries(Object.entries(process.env).filter(([name]) => allowed.has(name.toUpperCase())));
  Object.assign(environment, {npm_config_offline: "true", ELECTRON_SKIP_BINARY_DOWNLOAD: "1",
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: "1", TSX_DISABLE_CACHE: "1"});
  for (const [script, timeout] of [["package", 300_000], ["build:thin-client", 180_000]]) {
    const build = spawnSync(node, [npm, "run", script], {cwd: root, env: environment, windowsHide: true,
      encoding: "utf8", timeout, maxBuffer: 2 * 1024 ** 2});
    if (build.error || build.status !== 0) throw new Error("The fixed production build failed.", {cause: script});
    await assertAssetSystemSourceIdentity(root, source);
  }
  const [pkg, browser] = await Promise.all([fixedTrainingPackageDigest(root), fixedManagedBrowserDigest(root)]);
  await assertAssetSystemSourceIdentity(root, source);
  const record = {
    schema_version: "headless-training-portfolio-preparation-v1", source_digest: digest, source_revision: source,
    preparation_id: id, package_digest: pkg, managed_browser_digest: browser,
  };
  await writeFresh(path.join(preparation, "prepared.json"), record, 4096);
  process.stdout.write(preparationReceiptLine(record));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void prepare().catch(error => {
    const stages = ["package", "build:thin-client"];
    const stage = stages.includes(error?.cause) ? error.cause : "preparation";
    process.stderr.write(JSON.stringify({status: "unconfirmed", stage}) + "\n");
    process.exitCode = 1;
  });
}
