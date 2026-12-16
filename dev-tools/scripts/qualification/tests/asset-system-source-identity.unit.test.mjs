import assert from "node:assert/strict";
import test, { mock } from "node:test";
import childProcess, { execFileSync } from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { readAssetSystemSourceIdentity, assertAssetSystemSourceIdentity } from "../asset-system-source-identity.mjs";

test("the original fixed source inventory hides its console and preserves native failure", async () => {
  const root = path.resolve(tmpdir(), "unused-source-options-fixture"), failure = Error("synthetic Git inventory failure");
  for (const refused of [false, true]) {
    const calls = [];
    const hook = mock.method(childProcess, "execFileSync", (command, args, options) => {
      calls.push({ command, args, options });
      if (refused) throw failure;
      return "";
    }); syncBuiltinESMExports();
    try {
      if (refused) await assert.rejects(readAssetSystemSourceIdentity(root), error => error === failure);
      else assert.match(await readAssetSystemSourceIdentity(root), /^source\.[a-f0-9]{64}$/);
      assert.deepEqual(calls, [{ command: "git", args: ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "modules", "apps", "dev-tools", "package.json", "package-lock.json"],
        options: { cwd: root, encoding: "utf8", maxBuffer: 8 * 1024 * 1024, windowsHide: true } }]);
    } finally { hook.mock.restore(); syncBuiltinESMExports(); }
  }
});

test("source identity includes new source, detects drift, and excludes unrelated ignored data", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "probe-source-"));
  try {
    execFileSync("git", ["init", "--quiet", root], { windowsHide: true });
    await mkdir(path.join(root, "modules"));
    await writeFile(path.join(root, "modules", "fixture.ts"), "export const value = 1;\n");
    const initial = await readAssetSystemSourceIdentity(root);
    await assertAssetSystemSourceIdentity(root, initial);
    await writeFile(path.join(root, "unrelated.json"), "{}");
    assert.equal(await readAssetSystemSourceIdentity(root), initial);
    await writeFile(path.join(root, "modules", "fixture.ts"), "export const value = 2;\n");
    await assert.rejects(assertAssetSystemSourceIdentity(root, initial), /Source changed/);
    assert.notEqual(await readAssetSystemSourceIdentity(root), initial);
  } finally {
    assert.equal(path.dirname(root), path.resolve(tmpdir()));
    await rm(root, { recursive: true });
  }
});

test("root dependency declarations and resolution bind observations and deny drift", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "probe-dependency-source-"));
  try {
    execFileSync("git", ["init", "--quiet", root], { windowsHide: true });
    const empty = await readAssetSystemSourceIdentity(root);
    await writeFile(path.join(root, "package.json"), '{"devDependencies":{"fixture":"1.0.0"}}\n');
    const manifest = await readAssetSystemSourceIdentity(root);
    assert.notEqual(manifest, empty, "new root manifest must be bound");
    await writeFile(path.join(root, "package-lock.json"), '{"lockfileVersion":3,"packages":{}}\n');
    const locked = await readAssetSystemSourceIdentity(root);
    assert.notEqual(locked, manifest, "new authoritative lock must be bound");
    execFileSync("git", ["add", "--", "package.json", "package-lock.json"], { cwd: root, windowsHide: true });
    assert.equal(await readAssetSystemSourceIdentity(root), locked);
    for (const file of ["package.json", "package-lock.json"]) {
      const before = await readAssetSystemSourceIdentity(root);
      await writeFile(path.join(root, file), '{"changed":true}\n');
      assert.notEqual(await readAssetSystemSourceIdentity(root), before, file);
      await assert.rejects(assertAssetSystemSourceIdentity(root, before), /Source changed/);
    }
    const current = await readAssetSystemSourceIdentity(root);
    await writeFile(path.join(root, "unrelated.json"), "{}");
    assert.equal(await readAssetSystemSourceIdentity(root), current);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("visual assets and worker/native inputs bind observations without extension gaps", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "probe-visual-source-"));
  try {
    execFileSync("git", ["init", "--quiet", root], { windowsHide: true });
    await mkdir(path.join(root, "apps"));
    for (const name of ["canvas.css", "canvas.html", "icon.svg", "font.woff2", "worker.py", "native.cpp", "new-format.asset"]) {
      const file = path.join(root, "apps", name);
      const before = await readAssetSystemSourceIdentity(root);
      await writeFile(file, "synthetic version one");
      const added = await readAssetSystemSourceIdentity(root);
      assert.notEqual(added, before, `${name} must be included`);
      await writeFile(file, "synthetic version two");
      await assert.rejects(assertAssetSystemSourceIdentity(root, added), /Source changed/);
    }
    const current = await readAssetSystemSourceIdentity(root);
    await mkdir(path.join(root, "artifacts"));
    await writeFile(path.join(root, "artifacts", "unrelated.css"), "not a source input");
    assert.equal(await readAssetSystemSourceIdentity(root), current);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("tracked deletion and rename bind the working tree independently of staging", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "probe-removal-source-"));
  try {
    execFileSync("git", ["init", "--quiet", root], { windowsHide: true });
    await mkdir(path.join(root, "apps"));
    const file = path.join(root, "apps", "old.config.js");
    await writeFile(file, "export default {};\n");
    execFileSync("git", ["add", "--", "apps/old.config.js"], { cwd: root, windowsHide: true });
    const before = await readAssetSystemSourceIdentity(root);
    await rm(file);
    const removed = await readAssetSystemSourceIdentity(root);
    assert.notEqual(removed, before);
    await assert.rejects(assertAssetSystemSourceIdentity(root, before), /Source changed/);
    await writeFile(path.join(root, "apps", "new.config.mjs"), "export default {};\n");
    const renamed = await readAssetSystemSourceIdentity(root);
    assert.notEqual(renamed, removed);
    assert.notEqual(renamed, before);
    execFileSync("git", ["add", "--all"], { cwd: root, windowsHide: true });
    assert.equal(await readAssetSystemSourceIdentity(root), renamed);
    await writeFile(file, "export default {};\n");
    await assert.rejects(assertAssetSystemSourceIdentity(root, renamed), /Source changed/);
  } finally { await rm(root, { recursive: true, force: true }); }
});
