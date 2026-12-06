/** Managed-only, input-only fixture. It never loads or downloads a model. */
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {constants, createReadStream, lstatSync, realpathSync, readdirSync, type Stats} from "node:fs";
import {copyFile, mkdir, rm, statfs} from "node:fs/promises";
import path from "node:path";
import {inspectPretrainedSystemInput, PRETRAINED_SYSTEM_FILES} from "./headless-pretrained-system-fixture";

const moduleRoot = realpathSync(path.resolve(__dirname, "../../../.."));
const same = (a: Stats, b: Stats) => a.dev === b.dev && a.ino === b.ino;
function physicalDirectory(directory: string) {
  const value = lstatSync(directory);
  assert.ok(value.isDirectory() && !value.isSymbolicLink() && realpathSync(directory) === directory);
  return value;
}

export function managedPretrainedSystemDestination(root: string, runRoot: string) {
  assert.equal(path.resolve(root), root); physicalDirectory(root);
  const base = path.join(root, "artifacts/qualification/visual-composer/d");
  assert.match(path.relative(base, runRoot), /^managed-[a-f0-9]{32}$/);
  assert.equal(path.join(base, path.basename(runRoot)), runRoot);
  for (const name of path.relative(root, runRoot).split(path.sep)) {
    root = path.join(root, name); physicalDirectory(root);
  }
  return path.join(runRoot, "runtime/controlled-model-cache/preinstalled-qwen05");
}

async function verifiedFile(file: string, bytes: number, sha: string) {
  const before = lstatSync(file);
  assert.ok(before.isFile() && !before.isSymbolicLink() && before.nlink === 1 && before.size === bytes && realpathSync(file) === file);
  const hash = createHash("sha256"); let observed = 0;
  for await (const block of createReadStream(file, {highWaterMark: 1024 ** 2})) {
    observed += block.length; assert.ok(observed <= bytes); hash.update(block);
  }
  const after = lstatSync(file);
  assert.ok(same(before, after) && before.mtimeMs === after.mtimeMs && after.nlink === 1 && after.size === bytes);
  assert.equal(observed, bytes); assert.equal(hash.digest("hex"), sha); return after;
}

export type ManagedPretrainedShutdownProof = {
  ownedHostPid: number; gracefulExit: boolean; cleanupErrors: number;
  observedWorkers: number; workersAlive: number;
};

/** Synthetic unit seam only. The installed entry below always uses the original
 * approved input inspector and fixed immutable pins, not caller-selected hashes. */
export async function stageManagedPretrainedSystemInput(root: string, runRoot: string, source: string,
  files: Readonly<Record<string, readonly [number, string]>>, verifySource: () => void) {
  const directory = managedPretrainedSystemDestination(root, runRoot), cache = path.dirname(directory);
  const names = Object.keys(PRETRAINED_SYSTEM_FILES).sort();
  assert.deepEqual(Object.keys(files).sort(), names);
  const relative = path.relative(root, source);
  assert.ok(path.isAbsolute(source) && relative && !relative.startsWith("..") && !path.isAbsolute(relative));
  const ancestry = [root];
  let current = root;
  for (const name of path.relative(root, cache).split(path.sep)) {current = path.join(current, name); ancestry.push(current);}
  current = root;
  for (const name of relative.split(path.sep)) {current = path.join(current, name); ancestry.push(current);}
  const identities = new Map(ancestry.map(value => [value, physicalDirectory(value)]));
  const sourceFiles = new Map<string, Stats>();
  let bytes = 0;
  for (const name of names) {
    const [size, sha] = files[name]!;
    assert.ok(Number.isSafeInteger(size) && size > 0 && /^[a-f0-9]{64}$/.test(sha));
    bytes += size; assert.ok(Number.isSafeInteger(bytes) && bytes <= 1024 ** 3);
  }
  const verifyDirectories = () => {
    managedPretrainedSystemDestination(root, runRoot);
    for (const [value, identity] of identities) assert.ok(same(identity, physicalDirectory(value)));
  };
  assert.deepEqual(readdirSync(cache), [], "A Managed model input needs a fresh empty owned cache.");
  verifySource(); verifyDirectories();
  const capacity = await statfs(root, {bigint: true});
  assert.ok(capacity.bavail * capacity.bsize >= BigInt(bytes + 128 * 1024 ** 2));
  for (const name of names) {
    const [size, sha] = files[name]!;
    sourceFiles.set(name, await verifiedFile(path.join(source, name), size, sha));
  }
  verifyDirectories(); assert.deepEqual(readdirSync(cache), []);
  await mkdir(directory); identities.set(directory, physicalDirectory(directory));
  const copies = new Map<string, Stats>();
  for (const name of names) {
    verifyDirectories();
    const [size, sha] = files[name]!, original = path.join(source, name), target = path.join(directory, name);
    assert.ok(same(sourceFiles.get(name)!, await verifiedFile(original, size, sha)));
    await copyFile(original, target, constants.COPYFILE_EXCL);
    copies.set(name, await verifiedFile(target, size, sha));
  }
  const verify = async () => {
    verifyDirectories(); assert.deepEqual(readdirSync(directory).sort(), names);
    for (const name of names) {
      const [size, sha] = files[name]!;
      assert.ok(same(sourceFiles.get(name)!, await verifiedFile(path.join(source, name), size, sha)));
      assert.ok(same(copies.get(name)!, await verifiedFile(path.join(directory, name), size, sha)));
    }
    verifySource(); verifyDirectories(); assert.deepEqual(readdirSync(directory).sort(), names);
  };
  await verify(); let bound = false;
  return Object.freeze({directory, cache, bytes, verify, bindOriginalHost(ownedHostPid: number) {
    assert.equal(bound, false); assert.ok(Number.isSafeInteger(ownedHostPid) && ownedHostPid > 0); bound = true;
    let attempted = false;
    return async (proof: ManagedPretrainedShutdownProof) => {
      assert.equal(attempted, false); attempted = true;
      assert.equal(proof.ownedHostPid, ownedHostPid); assert.equal(proof.gracefulExit, true);
      assert.equal(proof.cleanupErrors, 0); assert.equal(proof.workersAlive, 0);
      assert.ok(Number.isInteger(proof.observedWorkers) && proof.observedWorkers >= 0 && proof.observedWorkers <= 4);
      await verify();
      // Cooperative owned fixture cleanup only. Never remove borrowed input,
      // cache siblings, worker markers, unknown files or any old profile.
      assert.equal(directory, managedPretrainedSystemDestination(root, runRoot));
      assert.equal(path.dirname(directory), cache);
      await rm(directory, {recursive: true}); assert.equal(lstatSync(directory, {throwIfNoEntry: false}), undefined);
    };
  }});
}

/** Real native entry: fixed existing model, original source inspector and pins. */
export async function installManagedPretrainedSystemInput(root: string, runRoot: string, environment: NodeJS.ProcessEnv) {
  assert.equal(root, moduleRoot, "Managed model input requires its module-owned checkout.");
  assert.equal(realpathSync(process.cwd()), moduleRoot, "Managed model input requires its module-owned checkout.");
  managedPretrainedSystemDestination(root, runRoot);
  const input = inspectPretrainedSystemInput(environment);
  return stageManagedPretrainedSystemInput(root, runRoot, path.join(root, input.modelRelativeDirectory),
    PRETRAINED_SYSTEM_FILES, () => {inspectPretrainedSystemInput(environment);});
}
