import assert from "node:assert/strict";
import test from "node:test";
import {readHeadlessTrainingResourcePolicy} from "..";

const policy = () => ({schema: "headless-training-resource-policy-v1", memoryBytes: 4 * 1024 ** 3,
  maximumModelBytes: 2 * 1024 ** 3, maximumResultBytes: 1024 ** 3, maximumDurationSeconds: 690,
  minimumFreeDiskBytes: 512 * 1024 ** 2, policyDigest: "sha256:" + "a".repeat(64)});
test("resource policy is detached immutable numeric data, with no grant or capacity facts", () => {
  const original = policy(), value = readHeadlessTrainingResourcePolicy(original); assert.ok(value);
  assert.deepEqual(value, original); assert.notEqual(value, original); assert.ok(Object.isFrozen(value));
  original.memoryBytes = 1024 ** 3; assert.equal(value.memoryBytes, 4 * 1024 ** 3);
  assert.deepEqual(Object.keys(value).sort(), Object.keys(policy()).sort());
});
test("closed resource policy refuses malformed, unbounded and effect-bearing fields", () => {
  for (const patch of [{schema: "other"}, {approved: true}, {localPath: "private"}, {memoryBytes: 0}, {memoryBytes: 1},
    {memoryBytes: Infinity}, {memoryBytes: 2 ** 41}, {maximumModelBytes: "1024"}, {maximumResultBytes: -1},
    {maximumDurationSeconds: 86401}, {maximumDurationSeconds: 0.5}, {minimumFreeDiskBytes: 0}, {policyDigest: "untrusted"}])
    assert.equal(readHeadlessTrainingResourcePolicy({...policy(), ...patch}), undefined);
  const missing = {...policy()} as Partial<ReturnType<typeof policy>>; delete missing.memoryBytes;
  assert.equal(readHeadlessTrainingResourcePolicy(missing), undefined);
  let getters = 0; const active = {...policy()};
  Object.defineProperty(active, "memoryBytes", {enumerable: true, get() {getters++; return 1024 ** 3;}});
  assert.equal(readHeadlessTrainingResourcePolicy(active), undefined); assert.equal(getters, 0);
});
test("the descriptive digest alone is not a proof of policy or permission", () => {
  const changed = readHeadlessTrainingResourcePolicy({...policy(), memoryBytes: 2 * 1024 ** 3});
  assert.ok(changed); assert.equal(changed.policyDigest, policy().policyDigest);
  // The compiler/host must compare all independently trusted policy fields.
  assert.notDeepEqual(changed, readHeadlessTrainingResourcePolicy(policy()));
});
