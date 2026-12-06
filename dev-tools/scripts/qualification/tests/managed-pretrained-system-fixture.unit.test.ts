import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync} from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {createLocalModelFileListerAdapter} from "../../../../modules/adapters/model/local/createLocalModelFileListerAdapter";
import {PRETRAINED_SYSTEM_FILES} from "../visual-composer/headless-pretrained-system-fixture";
import {installManagedPretrainedSystemInput, managedPretrainedSystemDestination, stageManagedPretrainedSystemInput} from "../visual-composer/managed-pretrained-system-fixture";

function fixture() {
  const parent = realpathSync(os.tmpdir()), root = realpathSync(mkdtempSync(path.join(parent, "managed-model-unit-")));
  const runRoot = path.join(root, "artifacts/qualification/visual-composer/d/managed-" + "a".repeat(32));
  const cache = path.join(runRoot, "runtime/controlled-model-cache"), source = path.join(root, "borrowed");
  mkdirSync(cache, {recursive: true}); mkdirSync(source);
  const files: Record<string, readonly [number, string]> = {};
  for (const name of Object.keys(PRETRAINED_SYSTEM_FILES)) {
    const body = Buffer.from(`synthetic-${name}`); writeFileSync(path.join(source, name), body);
    files[name] = [body.length, createHash("sha256").update(body).digest("hex")];
  }
  let checked = 0;
  const verifySource = () => {
    checked++;
    for (const [name, [size, sha]] of Object.entries(files)) {
      const body = readFileSync(path.join(source, name));
      assert.equal(body.length, size); assert.equal(createHash("sha256").update(body).digest("hex"), sha);
    }
  };
  const proof = {ownedHostPid: 10001, gracefulExit: true, cleanupErrors: 0, observedWorkers: 0, workersAlive: 0};
  return {root, runRoot, cache, source, files, verifySource, proof, checked: () => checked,
    stage() {return stageManagedPretrainedSystemInput(root, runRoot, source, files, verifySource);},
    teardown() {
      assert.equal(path.dirname(root), parent); assert.ok(path.basename(root).startsWith("managed-model-unit-"));
      assert.equal(realpathSync(root), root); rmSync(root, {recursive: true});
    }};
}

test("Managed inputs use only an exact physical profile and leave Desktop profile guards separate", () => {
  const f = fixture();
  try {
    assert.equal(managedPretrainedSystemDestination(f.root, f.runRoot), path.join(f.cache, "preinstalled-qwen05"));
    for (const bad of [f.runRoot + "x", path.dirname(f.runRoot), path.join(f.runRoot, "../managed-" + "b".repeat(32)),
      path.join(f.root, "desktop/p"), path.relative(f.root, f.runRoot)])
      assert.throws(() => managedPretrainedSystemDestination(f.root, bad));
    const moved = f.runRoot + "-retained"; renameSync(f.runRoot, moved); symlinkSync(moved, f.runRoot, "junction");
    assert.throws(() => managedPretrainedSystemDestination(f.root, f.runRoot));
  } finally {f.teardown();}
});

test("the real entry rejects a different checkout before inspecting or copying model input", async () => {
  const f = fixture();
  try {
    await assert.rejects(installManagedPretrainedSystemInput(f.root, f.runRoot, {}));
    assert.equal(existsSync(path.join(f.cache, "preinstalled-qwen05")), false);
  } finally {f.teardown();}
});

test("the real entry requires its module-owned checkout even when root and cwd both change", async () => {
  const f = fixture(), original = process.cwd();
  try {
    process.chdir(f.root);
    await assert.rejects(installManagedPretrainedSystemInput(f.root, f.runRoot, {}), /module-owned checkout/);
    assert.equal(existsSync(path.join(f.cache, "preinstalled-qwen05")), false);
  } finally {process.chdir(original); f.teardown();}
});

test("verified copies retire only once after original shutdown, including zero actual workers", async () => {
  const f = fixture();
  try {
    const input = await f.stage(); await input.verify();
    const installed = await createLocalModelFileListerAdapter({allowedRootDirectories: [input.cache]}).listFiles(input.directory);
    assert.equal(installed.truncated, false);
    assert.deepEqual(installed.files.map(file => file.relativePath).sort(), Object.keys(PRETRAINED_SYSTEM_FILES).sort());
    assert.equal(installed.files.reduce((sum, file) => sum + file.sizeBytes, 0), input.bytes);
    assert.ok(input.bytes > 0 && input.bytes < 1024); assert.ok(f.checked() >= 3);
    assert.throws(() => input.bindOriginalHost(0));
    const retire = input.bindOriginalHost(f.proof.ownedHostPid); assert.throws(() => input.bindOriginalHost(f.proof.ownedHostPid));
    writeFileSync(path.join(f.cache, "qualification-worker-identity-10002.json"), "{}");
    await retire(f.proof);
    assert.equal(existsSync(input.directory), false);
    assert.equal(existsSync(path.join(f.cache, "qualification-worker-identity-10002.json")), true);
    f.verifySource(); await assert.rejects(retire(f.proof));
  } finally {f.teardown();}
});

test("missing, excessive or changed shutdown proof retains all new files and consumes retirement", async () => {
  for (const change of [{ownedHostPid: 10002}, {gracefulExit: false}, {cleanupErrors: 1}, {workersAlive: 1},
    {observedWorkers: -1}, {observedWorkers: 5}, {observedWorkers: NaN}]) {
    const f = fixture();
    try {
      const input = await f.stage(), retire = input.bindOriginalHost(f.proof.ownedHostPid);
      await assert.rejects(retire({...f.proof, ...change})); assert.ok(existsSync(input.directory));
      await assert.rejects(retire(f.proof)); f.verifySource();
    } finally {f.teardown();}
  }
});

test("old cache contents, invalid names, bounds, hashes and linked input are refused before staging", async () => {
  for (const change of ["old", "names", "size", "hash", "link", "outside"] as const) {
    const f = fixture();
    try {
      if (change === "old") writeFileSync(path.join(f.cache, "keep.json"), "{}");
      if (change === "names") f.files["../escape"] = f.files["config.json"]!;
      if (change === "size") f.files["config.json"] = [1024 ** 3 + 1, "a".repeat(64)];
      if (change === "hash") f.files["config.json"] = [1, "a".repeat(64)];
      if (change === "link") linkSync(path.join(f.source, "config.json"), path.join(f.root, "linked.json"));
      const source = change === "outside" ? path.join(path.dirname(f.root), "outside") : f.source;
      await assert.rejects(stageManagedPretrainedSystemInput(f.root, f.runRoot, source, f.files, f.verifySource));
      assert.equal(existsSync(path.join(f.cache, "preinstalled-qwen05")), false);
    } finally {f.teardown();}
  }
});

test("changed copies, unknown descendants, hard links and borrowed source changes prevent retirement", async () => {
  for (const change of ["bytes", "unknown", "link", "source", "parent"] as const) {
    const f = fixture();
    try {
      const input = await f.stage(), retire = input.bindOriginalHost(f.proof.ownedHostPid);
      if (change === "bytes") writeFileSync(path.join(input.directory, "config.json"), "changed");
      if (change === "unknown") writeFileSync(path.join(input.directory, "unknown.json"), "{}");
      if (change === "link") linkSync(path.join(input.directory, "config.json"), path.join(f.root, "linked.json"));
      if (change === "source") writeFileSync(path.join(f.source, "config.json"), "changed");
      if (change === "parent") {
        const retained = f.cache + "-retained"; renameSync(f.cache, retained); symlinkSync(retained, f.cache, "junction");
      }
      await assert.rejects(input.verify()); await assert.rejects(retire(f.proof));
      assert.ok(existsSync(input.directory));
    } finally {f.teardown();}
  }
});
