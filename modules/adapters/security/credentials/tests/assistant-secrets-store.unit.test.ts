import assert from "node:assert/strict";
import {afterEach, it} from "node:test";
import {mkdtemp, lstat, readFile, readdir, realpath, rm, writeFile, copyFile, symlink, unlink, mkdir, link} from "node:fs/promises";
import {join, dirname} from "node:path";
import {tmpdir} from "node:os";
import {createProtectedAssistantSecretsAdapter} from "../createProtectedAssistantSecretsAdapter";
import {ASSISTANT_PROVIDER_KEY_SETTINGS as keys} from "../../../../contracts/settings";

const owned: {path: string; parent: string; dev: bigint; ino: bigint}[] = [];
async function fixture(scope = "desktop") {
  const parent = await realpath(tmpdir()), path = await realpath(await mkdtemp(join(parent, "assistant-key-")));
  const identity = await lstat(path, {bigint: true}); owned.push({path, parent, dev: identity.dev, ino: identity.ino});
  const directory = join(path, "keys");
  return {path, directory, store: createProtectedAssistantSecretsAdapter({rootDirectory: directory, scope})};
}
async function record(directory: string) {return join(directory, (await readdir(directory)).find(name => name.endsWith(".key"))!);}
afterEach(async () => {
  for (const owner of owned) {
    const info = await lstat(owner.path, {bigint: true});
    assert.ok(info.isDirectory() && !info.isSymbolicLink());
    assert.equal(info.dev, owner.dev); assert.equal(info.ino, owner.ino);
    assert.equal(await realpath(owner.path), owner.path); assert.equal(dirname(owner.path), owner.parent);
    await rm(owner.path, {recursive: true});
  }
  owned.length = 0;
});
const native = {skip: process.platform !== "win32", timeout: 90_000};

it("protects replacement keys across restart, persists clear and leaves no plaintext or temporary files", native, async () => {
  const {directory, store} = await fixture();
  assert.equal(await store.hasSecret(keys.openai), false);
  await store.setSecret(keys.openai, "synthetic-api-key-one");
  const path = await record(directory), first = await readFile(path, "utf8");
  assert.equal(first.includes("synthetic-api-key-one"), false);
  const restarted = createProtectedAssistantSecretsAdapter({rootDirectory: directory, scope: "desktop"});
  assert.equal(await restarted.getSecret(keys.openai), "synthetic-api-key-one");
  await restarted.setSecret(` ${keys.openai} `, "synthetic-api-key-two");
  assert.equal(await store.getSecret(keys.openai), "synthetic-api-key-two");
  assert.notEqual(await readFile(path, "utf8"), first);
  await restarted.clearSecret(keys.openai);
  assert.equal(await store.getSecret(keys.openai), undefined); assert.equal(await store.hasSecret(keys.openai), false);
  const cleared = await readFile(path, "utf8");
  assert.equal(await restarted.getSecret(keys.openai), undefined); assert.equal(await readFile(path, "utf8"), cleared);
  assert.equal(cleared.includes("synthetic-api-key-two"), false);
  assert.equal((await readdir(directory)).some(name => name.endsWith(".tmp")), false);
});

it("binds encrypted records to their exact provider and host scope", native, async () => {
  const a = await fixture(), b = await fixture(), c = await fixture("another-owner");
  await a.store.setSecret(keys.openai, "synthetic-a");
  await b.store.setSecret(keys.anthropic, "synthetic-b");
  await c.store.setSecret(keys.openai, "synthetic-c");
  await copyFile(await record(a.directory), await record(b.directory));
  await copyFile(await record(a.directory), await record(c.directory));
  await assert.rejects(b.store.getSecret(keys.anthropic), /storage is unavailable/);
  await assert.rejects(c.store.getSecret(keys.openai), /storage is unavailable/);
  assert.equal(await a.store.getSecret(keys.openai), "synthetic-a");
});

it("refuses malformed, oversized, duplicate and tampered records without repairing or disclosing them", native, async () => {
  const {directory, store} = await fixture(); await store.setSecret(keys.gemini, "synthetic-kept");
  const path = await record(directory), original = await readFile(path, "utf8"), envelope = JSON.parse(original);
  const corrupted = Buffer.from(envelope.sealed, "base64"); corrupted[0] ^= 1;
  const cases = ["{}", "x".repeat(8193), original.replace('{"version":1,', '{"version":1,"version":1,'),
    JSON.stringify({...envelope, protection: "plaintext"}) + "\n",
    JSON.stringify({...envelope, sealed: corrupted.toString("base64")}) + "\n"];
  for (const raw of cases) {
    await writeFile(path, raw, "utf8");
    await assert.rejects(store.getSecret(keys.gemini), /storage is unavailable/);
    assert.equal(await readFile(path, "utf8"), raw);
  }
  await writeFile(path, original, "utf8");
  assert.equal(await store.getSecret(keys.gemini), "synthetic-kept");
  for (const value of ["", " ", "synthetic\n", "synthetic\u2028", "********", "x".repeat(2049)]) {
    await assert.rejects(store.setSecret(keys.gemini, value), /storage is unavailable/);
    assert.equal(await readFile(path, "utf8"), original);
  }
  await assert.rejects(store.setSecret("assistant.other.apiKey", "synthetic-only"), /storage is unavailable/);
  assert.equal(await readFile(path, "utf8"), original);
});

it("denies a linked root and linked key file while preserving the other owned files", native, async () => {
  const a = await fixture(), b = await fixture();
  await mkdir(b.directory);
  await writeFile(join(b.directory, "sentinel.txt"), "synthetic-sentinel");
  await symlink(b.directory, a.directory, "junction");
  try {await assert.rejects(a.store.hasSecret(keys.openai), /storage is unavailable/);}
  finally {await unlink(a.directory);}
  assert.equal(await readFile(join(b.directory, "sentinel.txt"), "utf8"), "synthetic-sentinel");
  await a.store.setSecret(keys.openai, "synthetic-original");
  const path = await record(a.directory), alias = join(a.path, "owned-alias.key");
  await link(path, alias);
  await assert.rejects(a.store.getSecret(keys.openai), /storage is unavailable/);
  await assert.rejects(a.store.clearSecret(keys.openai), /storage is unavailable/);
  await unlink(alias);
  assert.equal(await a.store.getSecret(keys.openai), "synthetic-original");
});

it("refuses unsupported protection before creating storage instead of using a plaintext fallback", async () => {
  const {directory, store} = await fixture();
  const descriptor = Object.getOwnPropertyDescriptor(process, "platform")!;
  Object.defineProperty(process, "platform", {...descriptor, value: "unsupported-platform"});
  try {await assert.rejects(store.setSecret(keys.openai, "synthetic-only"), /storage is unavailable/);}
  finally {Object.defineProperty(process, "platform", descriptor);}
  await assert.rejects(lstat(directory), {code: "ENOENT"});
});
