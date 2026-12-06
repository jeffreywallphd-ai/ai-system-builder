import assert from "node:assert/strict";
import {afterEach, it} from "node:test";
import {mkdtemp, lstat, readFile, readdir, realpath, rm, writeFile, copyFile} from "node:fs/promises";
import {join, dirname} from "node:path";
import {tmpdir} from "node:os";
import {createProtectedAssistantSecretsAdapter, createProtectedOrganizationAssistantCredentialStore} from "../createProtectedAssistantSecretsAdapter";
import {windowsCurrentUserSecretProtection} from "../windowsCurrentUserSecretProtection";
import {createOrganizationId} from "../../../../contracts/organization";
import {ASSISTANT_PROVIDERS, ASSISTANT_PROVIDER_KEY_SETTINGS} from "../../../../contracts/settings";

const orgA = createOrganizationId("org-assistant-a"), orgB = createOrganizationId("org-assistant-b");
const updatedAt = "2026-12-06T13:00:00.000Z";
const native = {skip: process.platform !== "win32", timeout: 90_000};
const owned: {path: string; parent: string; dev: bigint; ino: bigint}[] = [];
async function fixture() {
  const parent = await realpath(tmpdir()), path = await realpath(await mkdtemp(join(parent, "organization-assistant-key-")));
  const info = await lstat(path, {bigint: true}); owned.push({path, parent, dev: info.dev, ino: info.ino});
  const directory = join(path, "keys");
  return {directory, store: createProtectedOrganizationAssistantCredentialStore(directory)};
}
async function onlyRecord(directory: string) {const names = await readdir(directory); assert.equal(names.length, 1); return join(directory, names[0]);}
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

it("persists exact protected organization/provider keys and timestamps across restart, replacement and clear", native, async () => {
  const {directory, store} = await fixture();
  for (const organizationId of [orgA, orgB]) for (const provider of ASSISTANT_PROVIDERS) {
    const record = {organizationId, provider, secret: `synthetic-${organizationId}-${provider}`, updatedAt};
    assert.equal(await store.readProviderCredential(record), undefined);
    await store.writeProviderCredential(record);
    assert.deepEqual(await createProtectedOrganizationAssistantCredentialStore(directory).readProviderCredential(record), record);
  }
  const files = await readdir(directory); assert.equal(files.length, 6);
  for (const name of files) {
    const raw = await readFile(join(directory, name), "utf8");
    assert.equal(raw.includes("synthetic-"), false); assert.equal(raw.includes(updatedAt), false);
    assert.equal(raw.includes(orgA), false); assert.equal(raw.includes(orgB), false);
  }
  const replacement = {organizationId: orgA, provider: "openai" as const, secret: "x".repeat(2048), updatedAt: "2026-12-06T13:01:00.000Z"};
  await store.writeProviderCredential(replacement);
  assert.deepEqual(await store.readProviderCredential(replacement), replacement);
  await store.deleteProviderCredential(replacement);
  assert.equal(await store.readProviderCredential(replacement), undefined);
  assert.equal(await createProtectedOrganizationAssistantCredentialStore(directory).readProviderCredential(replacement), undefined);
  assert.equal((await store.readProviderCredential({organizationId: orgB, provider: "openai"}))?.secret, `synthetic-${orgB}-openai`);
  assert.equal((await readdir(directory)).some(name => name.endsWith(".tmp")), false);
});

it("rejects organization, provider and Desktop-purpose substitution while retaining all synthetic records", native, async () => {
  const a = await fixture(), b = await fixture(), c = await fixture(), d = await fixture();
  await a.store.writeProviderCredential({organizationId: orgA, provider: "openai", secret: "synthetic-a", updatedAt});
  await b.store.writeProviderCredential({organizationId: orgB, provider: "openai", secret: "synthetic-b", updatedAt});
  await c.store.writeProviderCredential({organizationId: orgA, provider: "anthropic", secret: "synthetic-c", updatedAt});
  const desktop = createProtectedAssistantSecretsAdapter({rootDirectory: d.directory, scope: orgA});
  await desktop.setSecret(ASSISTANT_PROVIDER_KEY_SETTINGS.openai, "synthetic-desktop");
  const source = await onlyRecord(a.directory), raw = await readFile(source);
  for (const target of [b.directory, c.directory, d.directory]) await copyFile(source, await onlyRecord(target));
  await assert.rejects(b.store.readProviderCredential({organizationId: orgB, provider: "openai"}), /storage is unavailable/);
  await assert.rejects(c.store.readProviderCredential({organizationId: orgA, provider: "anthropic"}), /storage is unavailable/);
  await assert.rejects(desktop.getSecret(ASSISTANT_PROVIDER_KEY_SETTINGS.openai), /storage is unavailable/);
  for (const target of [b.directory, c.directory, d.directory]) assert.deepEqual(await readFile(await onlyRecord(target)), raw);
  assert.equal((await a.store.readProviderCredential({organizationId: orgA, provider: "openai"}))?.secret, "synthetic-a");
});

it("rejects missing, invalid and additional protected timestamp fields without repairing bytes", native, async () => {
  const {directory, store} = await fixture();
  const request = {organizationId: orgA, provider: "gemini" as const};
  await store.writeProviderCredential({...request, secret: "synthetic-kept", updatedAt});
  const path = await onlyRecord(directory), original = await readFile(path, "utf8"), envelope = JSON.parse(original);
  const entropy = Buffer.from(JSON.stringify(["ai-system-builder/organization-assistant-api-key/v1", orgA, request.provider]));
  const plain = await windowsCurrentUserSecretProtection("unprotect", Buffer.from(envelope.sealed, "base64"), entropy);
  const record = JSON.parse(plain.toString("utf8")); plain.fill(0);
  const missing = {...record}; delete missing.updatedAt;
  for (const value of [missing, {...record, updatedAt: "2026-99-99"}, {...record, updatedAt: updatedAt + "\n"}, {...record, extra: true}]) {
    const input = Buffer.from(JSON.stringify(value));
    const sealed = await windowsCurrentUserSecretProtection("protect", input, entropy); input.fill(0);
    const raw = JSON.stringify({...envelope, sealed: sealed.toString("base64")}) + "\n";
    await writeFile(path, raw, "utf8");
    await assert.rejects(store.readProviderCredential(request), /storage is unavailable/);
    assert.equal(await readFile(path, "utf8"), raw);
  }
  await writeFile(path, original, "utf8");
  for (const invalid of ["", "2026-99-99", updatedAt + "\n"]) {
    await assert.rejects(store.writeProviderCredential({...request, secret: "synthetic-new", updatedAt: invalid}), /storage is unavailable/);
    assert.equal(await readFile(path, "utf8"), original);
  }
});

it("denies unsupported providers and protection without publishing a compatibility record", async () => {
  const {directory, store} = await fixture();
  for (const provider of ["huggingface", "other"] as never[]) {
    const request = {organizationId: orgA, provider};
    await assert.rejects(store.readProviderCredential(request), /storage is unavailable/);
    await assert.rejects(store.writeProviderCredential({...request, secret: "synthetic-only", updatedAt}), /storage is unavailable/);
    await assert.rejects(store.deleteProviderCredential(request), /storage is unavailable/);
  }
  const descriptor = Object.getOwnPropertyDescriptor(process, "platform")!;
  try {
    Object.defineProperty(process, "platform", {...descriptor, value: "unsupported-test-profile"});
    const request = {organizationId: orgA, provider: "openai" as const};
    await assert.rejects(store.readProviderCredential(request), /storage is unavailable/);
    await assert.rejects(store.writeProviderCredential({...request, secret: "synthetic-only", updatedAt}), /storage is unavailable/);
    await assert.rejects(store.deleteProviderCredential(request), /storage is unavailable/);
  } finally {Object.defineProperty(process, "platform", descriptor);}
  await assert.rejects(lstat(directory), {code: "ENOENT"});
});
