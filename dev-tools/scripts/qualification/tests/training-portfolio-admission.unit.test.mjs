import assert from "node:assert/strict";
import {mkdir, mkdtemp, realpath, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import test from "node:test";
import {fixedTrainingPackageDigest, readTrainingPortfolioMarker} from "../headless-model-hosts/training-portfolio-admission.mjs";

const runId = "a".repeat(32);
const marker = {
  schema_version: "headless-training-portfolio-consumed-v2", host: "desktop", run_id: runId,
  source_revision: "source." + "b".repeat(64), control_plane_source_digest: "c".repeat(64),
  focus_allowed: true, package_digest: "d".repeat(64), managed_browser_digest: "e".repeat(64),
  campaign_id: "f".repeat(32), approval_digest: "1".repeat(64),
};

test("admission binds the selected host, fresh attempt and exact package", () => {
  assert.deepEqual(readTrainingPortfolioMarker(marker, "desktop", runId), marker);
  const managed = {...marker, host: "managed", focus_allowed: false};
  assert.deepEqual(readTrainingPortfolioMarker(managed, "managed", runId), managed);
  assert.throws(() => readTrainingPortfolioMarker(marker, "managed", runId));
  assert.throws(() => readTrainingPortfolioMarker(marker, "desktop", "0".repeat(32)));
  for (const change of [{focus_allowed: false}, {source_revision: "bad"}, {package_digest: "bad"},
    {control_plane_source_digest: null}, {managed_browser_digest: "missing"}, {campaign_id: "other"},
    {approval_digest: "bad"}, {extra: true}]) {
    assert.throws(() => readTrainingPortfolioMarker({...marker, ...change}, "desktop", runId));
  }
});

test("package fingerprint binds all files and permits only the known empty GPU folders", async () => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), "aisb-training-package-")));
  try {
    const out = path.join(root, "out", "ai-system-builder-win32-x64");
    const files = ["ai-system-builder.exe", "resources/app/.vite/build/main.cjs", "resources/worker/main.py",
      "resources/worker/native/windows_original_worker_launch.py", "resources/worker/tasks/train_model.py"];
    for (const file of files.slice(1)) {
      const target = path.join(out, file);
      await mkdir(path.dirname(target), {recursive: true});
      await writeFile(target, "fixed test bytes");
    }
    await assert.rejects(fixedTrainingPackageDigest(root), {message: "The production package is incomplete."});
    await writeFile(path.join(out, files[0]), "executable fixture");
    const original = await fixedTrainingPackageDigest(root);
    const gpu = path.join(out, "resources", "worker", "ocr", "native", "build");
    await mkdir(gpu, {recursive: true});
    const beforeGpuFolders = await fixedTrainingPackageDigest(root);
    assert.notEqual(beforeGpuFolders, original);
    await mkdir(path.join(gpu, "NVIDIA Corporation", "umdlogs"), {recursive: true});
    assert.equal(await fixedTrainingPackageDigest(root), beforeGpuFolders);
    await writeFile(path.join(gpu, "NVIDIA Corporation", "umdlogs", "metadata.txt"), "new data");
    assert.notEqual(await fixedTrainingPackageDigest(root), beforeGpuFolders);
    await writeFile(path.join(out, files[0]), "different executable fixture");
    assert.notEqual(await fixedTrainingPackageDigest(root), original);
  } finally {await rm(root, {recursive: true});}
});
