import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { createHash } from "node:crypto";
import { chmod, copyFile, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createOrganizationId } from "../../../../contracts/organization";
import { createFilesystemHeadlessMessageKeyStore } from "../createFilesystemHeadlessMessageKeyStore";
import { windowsCurrentUserSecretProtection } from "../windowsCurrentUserSecretProtection";

const owned = new Set<string>();
const org = createOrganizationId("org-message-key-a");
const other = createOrganizationId("org-message-key-b");
const syntheticKey = "synthetic-custom-message-key-0123456789";
const pathFor = (root: string, id = org) => join(root, createHash("sha256")
  .update(JSON.stringify(["ai-system-builder/managed-message-replay/v1", id])).digest("hex") + ".key");
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "headless-message-key-")); owned.add(root);
  return { root, store: createFilesystemHeadlessMessageKeyStore(root) };
}
afterEach(async () => { for (const root of owned) { await rm(root, { recursive: true, force: true }); owned.delete(root); } });

it("publishes one complete random default across concurrent initializers and restart", async () => {
  const { root, store } = await fixture();
  const concurrent = createFilesystemHeadlessMessageKeyStore(root);
  const [first, second] = await Promise.all([store.getOrCreate(org), concurrent.getOrCreate(org)]);
  assert.ok(first && second);
  const digest = first.fingerprint("synthetic message");
  assert.match(digest, /^[a-f0-9]{64}$/);
  assert.equal(second.fingerprint("synthetic message"), digest);
  assert.equal((await createFilesystemHeadlessMessageKeyStore(root).getOrCreate(org))?.fingerprint("synthetic message"), digest);
  assert.equal(await first.isCurrent(), true);
  assert.notEqual(first.fingerprint("another message"), digest);
  assert.notEqual((await store.getOrCreate(other))?.fingerprint("synthetic message"), digest);
  assert.deepEqual((await readdir(root)).filter(name => name.endsWith(".tmp")), []);
  assert.deepEqual(Object.keys(first).sort(), ["fingerprint", "isCurrent"]);
  assert.throws(() => first.fingerprint("x".repeat(16_385)), /unavailable/);
});

it("retires captured keys on replacement or clear and persists disabled status without erasing history", async () => {
  const { root, store } = await fixture();
  await writeFile(join(root, "unrelated-history.json"), "synthetic historical receipt");
  const original = await store.getOrCreate(org); assert.ok(original);
  await store.replace(org, syntheticKey);
  assert.equal(await original.isCurrent(), false);
  const replaced = await createFilesystemHeadlessMessageKeyStore(root).getOrCreate(org); assert.ok(replaced);
  assert.notEqual(replaced.fingerprint("turn"), original.fingerprint("turn"));
  assert.equal(await replaced.isCurrent(), true);
  if (process.platform === "win32") assert.equal((await readFile(pathFor(root), "utf8")).includes(syntheticKey), false);
  await store.disable(org);
  assert.equal(await replaced.isCurrent(), false);
  const disabled = await readFile(pathFor(root), "utf8");
  assert.equal(await createFilesystemHeadlessMessageKeyStore(root).getOrCreate(org), undefined);
  assert.equal(await readFile(pathFor(root), "utf8"), disabled);
  assert.equal(await readFile(join(root, "unrelated-history.json"), "utf8"), "synthetic historical receipt");
  await store.replace(org, syntheticKey);
  assert.equal((await store.getOrCreate(org))?.fingerprint("turn"), replaced.fingerprint("turn"));
});

it("refuses malformed, oversized, substituted and unsupported-protection records without overwriting them", async () => {
  const { root, store } = await fixture();
  const lease = await store.getOrCreate(org); assert.ok(lease);
  const original = await readFile(pathFor(root), "utf8");
  await store.getOrCreate(other);
  await copyFile(pathFor(root), pathFor(root, other));
  await assert.rejects(() => store.getOrCreate(other), /unavailable/);
  assert.equal(await readFile(pathFor(root, other), "utf8"), original);
  for (const record of ["{bad-json", "x".repeat(8193), JSON.stringify({ version: 1, protection: "unknown", sealed: "AAAA" }),
    JSON.stringify({ ...JSON.parse(original), extra: true }),
    JSON.stringify({ ...JSON.parse(original), sealed: "AAAA" })]) {
    await writeFile(pathFor(root), record);
    await assert.rejects(() => store.getOrCreate(org), /unavailable/);
    assert.equal(await lease.isCurrent(), false);
    assert.equal(await readFile(pathFor(root), "utf8"), record);
  }
});

it("rejects invalid custom keys and keeps the accepted key unchanged", async () => {
  const { root, store } = await fixture();
  const lease = await store.getOrCreate(org); assert.ok(lease);
  const before = await readFile(pathFor(root), "utf8");
  for (const key of ["", "********", "short", "x".repeat(257), "x".repeat(32) + "\n", " ".repeat(32)]) {
    await assert.rejects(() => store.replace(org, key), /unavailable/);
    assert.equal(await readFile(pathFor(root), "utf8"), before);
  }
  assert.equal(await lease.isCurrent(), true);
});

it("never revives a lease after same-key replacement, A-to-B-to-A replacement or a failed current-record read", async () => {
  const { root, store } = await fixture();
  await store.replace(org, syntheticKey);
  const first = await store.getOrCreate(org); assert.ok(first);
  const firstRecord = await readFile(pathFor(root), "utf8");
  await store.replace(org, syntheticKey);
  assert.notEqual(await readFile(pathFor(root), "utf8"), firstRecord);
  assert.equal(await first.isCurrent(), false);
  const second = await store.getOrCreate(org); assert.ok(second);
  assert.equal(second.fingerprint("turn"), first.fingerprint("turn"));
  await store.replace(org, syntheticKey + "-B");
  await store.replace(org, syntheticKey);
  assert.equal(await second.isCurrent(), false);
  const third = await store.getOrCreate(org); assert.ok(third);
  const currentRecord = await readFile(pathFor(root), "utf8");
  await writeFile(pathFor(root), "temporary-read-failure");
  assert.equal(await third.isCurrent(), false);
  await writeFile(pathFor(root), currentRecord);
  assert.equal(await third.isCurrent(), false);
  assert.equal((await store.getOrCreate(org))?.fingerprint("turn"), first.fingerprint("turn"));
});

it("refuses insecure POSIX permissions or unavailable Windows protection", async () => {
  const { root, store } = await fixture();
  if (process.platform === "win32") {
    const previous = process.env.SystemRoot;
    try {
      process.env.SystemRoot = join(root, "no-windows-installation");
      await assert.rejects(() => store.getOrCreate(org), /unavailable/);
      assert.deepEqual(await readdir(root), []);
    } finally { if (previous === undefined) delete process.env.SystemRoot; else process.env.SystemRoot = previous; }
  } else {
    const lease = await store.getOrCreate(org); assert.ok(lease);
    await chmod(pathFor(root), 0o644);
    await assert.rejects(() => store.getOrCreate(org), /unavailable/);
    assert.equal(await lease.isCurrent(), false);
    await chmod(pathFor(root), 0o600);
    await chmod(root, 0o755);
    await assert.rejects(() => store.getOrCreate(org), /unavailable/);
  }
  await assert.rejects(() => windowsCurrentUserSecretProtection("protect", Buffer.alloc(4097), Buffer.alloc(1)), /unavailable/);
});
