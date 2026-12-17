import assert from "node:assert/strict";
import {realpath} from "node:fs/promises";
import path from "node:path";
import {emptyGpuDirectories, hash, inventory, readJson, writeFresh} from "../../../helpers/native-qualification/provided-data/package-tree.mjs";
import {assertAssetSystemSourceIdentity} from "../asset-system-source-identity.mjs";

const sha = /^[a-f0-9]{64}$/;
const source = /^source\.[a-f0-9]{64}$/;
const run = /^[a-f0-9]{32}$/;
const keys = ["schema_version", "host", "run_id", "source_revision", "control_plane_source_digest", "focus_allowed",
  "package_digest", "managed_browser_digest", "campaign_id", "approval_digest"];
const cap = 4096;
const managedAdmissions = new WeakSet();

/** The controller has already approved and consumed an exact candidate. The
 * child accepts only that host, source and package, once in the same directory. */
export function readTrainingPortfolioMarker(value, expectedHost, attemptId) {
  assert.ok(expectedHost === "desktop" || expectedHost === "managed");
  assert.match(attemptId, run);
  assert.ok(value && Object.getPrototypeOf(value) === Object.prototype && Object.keys(value).length === keys.length &&
    keys.every(key => Object.hasOwn(value, key)));
  assert.equal(value.schema_version, "headless-training-portfolio-consumed-v2");
  assert.equal(value.host, expectedHost);
  assert.equal(value.run_id, attemptId);
  assert.match(value.source_revision, source);
  assert.match(value.campaign_id, run);
  for (const key of ["control_plane_source_digest", "package_digest", "managed_browser_digest", "approval_digest"])
    assert.match(value[key], sha);
  assert.equal(value.focus_allowed, expectedHost === "desktop");
  return Object.freeze({...value});
}

export async function fixedTrainingPackageDigest(root) {
  const packageRoot = path.join(root, "out", "ai-system-builder-win32-x64");
  const tree = await inventory(packageRoot);
  for (const required of ["ai-system-builder.exe", "resources/app/.vite/build/main.cjs",
    "resources/worker/main.py", "resources/worker/native/windows_original_worker_launch.py", "resources/worker/tasks/train_model.py"])
    assert.ok(tree.files.some(file => file.path === required && file.bytes > 0), "The production package is incomplete.");
  // Preserve the existing package check's allowance for these two exact empty
  // GPU log folders. Every file and all other directories stay in the digest.
  const directories = tree.directories.filter(name => !emptyGpuDirectories.includes(name));
  return hash(Buffer.from(JSON.stringify({...tree, directories})));
}

export async function fixedManagedBrowserDigest(root) {
  const tree = await inventory(path.join(root, "apps", "thin-client", "dist"));
  assert.ok(tree.files.some(file => file.path === "index.html" && file.bytes > 0) &&
    tree.files.some(file => /^assets\/[^/]+\.js$/.test(file.path) && file.bytes > 0),
  "The built Managed app is incomplete.");
  return hash(Buffer.from(JSON.stringify(tree)));
}

export async function readAdmittedTrainingPortfolio(expectedHost, environment = process.env) {
  assert.equal(process.platform, "win32");
  const id = environment.AISB_HEADLESS_TRAINING_PORTFOLIO_ATTEMPT;
  const digest = environment.AISB_HEADLESS_TRAINING_PORTFOLIO_MARKER_SHA256;
  assert.match(id, run);
  assert.match(digest, sha);
  const root = await realpath(process.cwd());
  const directory = path.join(root, ".local-codex", "headless-training-portfolio-trials", id);
  const admitted = readTrainingPortfolioMarker(await readJson(path.join(directory, "consumed.json"), cap, digest), expectedHost, id);
  return {root, directory, digest, admitted};
}

export async function startAdmittedTrainingPortfolio(expectedHost, environment = process.env) {
  const trial = await readAdmittedTrainingPortfolio(expectedHost, environment);
  const {root, directory, digest, admitted} = trial;
  await assertAssetSystemSourceIdentity(root, admitted.source_revision);
  assert.equal(await fixedTrainingPackageDigest(root), admitted.package_digest);
  if (expectedHost === "managed") assert.equal(await fixedManagedBrowserDigest(root), admitted.managed_browser_digest);
  await writeFresh(path.join(directory, "child-started.json"), {schema_version: "headless-training-portfolio-child-v1",
    marker_sha256: digest, host: expectedHost, run_id: admitted.run_id, source_revision: admitted.source_revision}, cap);
  if (expectedHost === "managed") managedAdmissions.add(trial);
  return Object.freeze(trial);
}

export function takeManagedTrainingAdmission(trial) {
  assert.ok(managedAdmissions.delete(trial), "The Managed training fixture needs its current one-use admission.");
  return trial.admitted;
}

export async function assertAdmittedTrainingChild(trial) {
  const {directory, digest, admitted} = trial;
  assert.deepEqual(await readJson(path.join(directory, "child-started.json"), cap), {
    schema_version: "headless-training-portfolio-child-v1", marker_sha256: digest, host: admitted.host,
    run_id: admitted.run_id, source_revision: admitted.source_revision,
  });
}
