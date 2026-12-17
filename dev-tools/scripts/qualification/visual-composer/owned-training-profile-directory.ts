import assert from "node:assert/strict";
import {lstatSync, readdirSync, realpathSync, rmSync} from "node:fs";
import path from "node:path";

/** Track a directory the test has just created. The caller must independently
 * prove original host and runtime shutdown before invoking remove. */
export function ownFreshTrainingDirectory(directory: string) {
  const profileParent = path.join(realpathSync(process.cwd()), "artifacts", "qualification", "visual-composer", "d");
  const parts = path.relative(profileParent, directory).split(path.sep);
  assert.ok(path.isAbsolute(directory) && (parts.length === 1 && /^managed-[a-f0-9]{32}$/.test(parts[0]) ||
    parts.length === 3 && /^[a-f0-9]{16}$/.test(parts[0]) && parts[1] === "desktop" && parts[2] === "training"));
  const parent = path.dirname(directory);
  const read = (name: string) => {
    const value = lstatSync(name, {bigint: true});
    assert.ok(value.isDirectory() && !value.isSymbolicLink() && realpathSync(name) === name);
    return {device: value.dev, inode: value.ino};
  };
  const original = read(directory);
  const originalParent = read(parent);
  const verify = () => {
    assert.deepEqual(read(parent), originalParent);
    assert.deepEqual(read(directory), original);
  };
  let attempted = false;
  return Object.freeze({
    verify,
    remove() {
      assert.equal(attempted, false);
      attempted = true;
      verify();
      let entries = 0, bytes = 0;
      const pending = [{directory, depth: 0}];
      while (pending.length) {
        const next = pending.pop()!;
        assert.ok(next.depth <= 24);
        for (const name of readdirSync(next.directory)) {
          assert.ok(++entries <= 4096);
          const target = path.join(next.directory, name), stat = lstatSync(target);
          assert.ok(!stat.isSymbolicLink() && realpathSync(target) === target);
          if (stat.isDirectory()) pending.push({directory: target, depth: next.depth + 1});
          else {
            assert.ok(stat.isFile() && stat.nlink === 1 && stat.size <= 32 * 1024 ** 2);
            bytes += stat.size;
            assert.ok(bytes <= 128 * 1024 ** 2);
          }
        }
      }
      verify();
      rmSync(directory, {recursive: true});
      assert.equal(lstatSync(directory, {throwIfNoEntry: false}), undefined);
    },
  });
}
