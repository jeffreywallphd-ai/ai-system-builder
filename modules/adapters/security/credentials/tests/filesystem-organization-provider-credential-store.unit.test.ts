import assert from "node:assert/strict";
import { mkdtemp, readFile, stat, writeFile, lstat, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, it } from "node:test";

import { createOrganizationId } from "../../../../contracts/organization";
import { createFilesystemOrganizationProviderCredentialStoreAdapter } from "../createFilesystemOrganizationProviderCredentialStoreAdapter";

const orgA = createOrganizationId("org-a");
const orgB = createOrganizationId("org-b");
const now = "2026-07-27T01:00:00.000Z";
const owned: {path: string; parent: string; dev: bigint; ino: bigint}[] = [];
async function freshRoot() {
  const parent = await realpath(tmpdir()), path = await realpath(await mkdtemp(join(parent, "provider-credentials-")));
  const info = await lstat(path, {bigint: true}); owned.push({path, parent, dev: info.dev, ino: info.ino}); return path;
}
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

describe("filesystem organization provider credential store", () => {
  it("keeps same-provider credentials in separate organization-owned files", async () => {
    const root = await freshRoot();
    const store = createFilesystemOrganizationProviderCredentialStoreAdapter(root);
    await store.writeProviderCredential({
      organizationId: orgA,
      provider: "huggingface",
      secret: "hf_org_a",
      updatedAt: now,
    });
    await store.writeProviderCredential({
      organizationId: orgB,
      provider: "huggingface",
      secret: "hf_org_b",
      updatedAt: now,
    });

    assert.equal((await store.readProviderCredential({ organizationId: orgA, provider: "huggingface" }))?.secret, "hf_org_a");
    assert.equal((await store.readProviderCredential({ organizationId: orgB, provider: "huggingface" }))?.secret, "hf_org_b");
    assert.equal((await readFile(join(root, "org-a", "huggingface.json"), "utf8")).includes("hf_org_b"), false);
  });

  it("rejects a credential file whose persisted owner does not match its directory", async () => {
    const root = await freshRoot();
    const store = createFilesystemOrganizationProviderCredentialStoreAdapter(root);
    await store.writeProviderCredential({
      organizationId: orgA,
      provider: "huggingface",
      secret: "hf_org_a",
      updatedAt: now,
    });
    await writeFile(join(root, "org-a", "huggingface.json"), JSON.stringify({
      organizationId: "org-b",
      provider: "huggingface",
      secret: "hf_tampered",
      updatedAt: now,
    }));

    await assert.rejects(
      () => store.readProviderCredential({ organizationId: orgA, provider: "huggingface" }),
      /belongs to another organization/,
    );
  });

  it("uses owner-only file permissions where POSIX modes are available", async () => {
    const root = await freshRoot();
    const store = createFilesystemOrganizationProviderCredentialStoreAdapter(root);
    await store.writeProviderCredential({
      organizationId: orgA,
      provider: "huggingface",
      secret: "hf_org_a",
      updatedAt: now,
    });
    if (process.platform !== "win32") {
      assert.equal((await stat(join(root, "org-a", "huggingface.json"))).mode & 0o777, 0o600);
    }
  });
  it("never stores a frontier key through the legacy plaintext adapter", async () => {
    const root = await freshRoot();
    const store = createFilesystemOrganizationProviderCredentialStoreAdapter(join(root, "legacy"));
    for (const provider of ["openai", "anthropic", "gemini"] as const) {
      const request = {organizationId: orgA, provider};
      await assert.rejects(store.writeProviderCredential({...request, secret: "synthetic-only", updatedAt: now}), /Unsupported provider/);
      await assert.rejects(store.readProviderCredential(request), /Unsupported provider/);
      await assert.rejects(store.deleteProviderCredential(request), /Unsupported provider/);
    }
    await assert.rejects(lstat(join(root, "legacy")), {code: "ENOENT"});
  });
});

