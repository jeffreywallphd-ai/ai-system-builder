import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {lstat, mkdtemp, realpath, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {dirname, join} from "node:path";
import test, {type TestContext} from "node:test";
import type {StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {openLocalSqliteDatabase, resolveLocalSqliteDatabasePolicy} from "../../../../adapters/persistence/sqlite";
import {createLocalArtifactCatalogPersistenceAdapter} from "../../../../adapters/storage/filesystem";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {normalizeAssetImplementationArtifactId, normalizeSha256Digest} from "../../../../contracts/asset-implementation";
import {composeDesktopHeadlessAssetDraftArtifacts} from "../composeDesktopHeadlessAssetDraftArtifacts";

const scope = {organizationId: createOrganizationId("desktop-artifact-org"), workspaceId: createWorkspaceId("desktop-artifact-workspace")};
const content = '{"synthetic":"owned Desktop Asset"}';
const hex = createHash("sha256").update(content).digest("hex");
const storageKey = `workspaces/${scope.workspaceId}/asset-implementations/source/${hex}`;
const request = {workspaceId: scope.workspaceId, kind: "source" as const, mediaType: "application/json", content};

async function fixture(t: TestContext) {
  const parent = await realpath(tmpdir()), directory = await realpath(await mkdtemp(join(parent, "desktop-owned-asset-")));
  const identity = await lstat(directory, {bigint: true});
  const database = await openLocalSqliteDatabase({policy: resolveLocalSqliteDatabasePolicy({dataRootDirectory: directory})});
  t.after(async () => {
    await database.close();
    const current = await lstat(directory, {bigint: true});
    assert.equal(dirname(directory), parent); assert.equal(await realpath(directory), directory);
    assert.ok(current.isDirectory() && !current.isSymbolicLink());
    assert.equal(current.dev, identity.dev); assert.equal(current.ino, identity.ino);
    await rm(directory, {recursive: true});
  });
  const factory = composeDesktopHeadlessAssetDraftArtifacts({rootDirectory: directory});
  const catalog = (documents: StructuredDocumentStore) => createLocalArtifactCatalogPersistenceAdapter({rootDirectory: directory, documents});
  return {root: database.documents, factory, catalog};
}

test("Desktop real SQLite rejects the old ambient metadata port inside its owned transaction", async t => {
  const f = await fixture(t), ambient = f.factory(f.root, scope);
  await assert.rejects(f.root.runInOwnedTransaction!(async () => {
    await ambient.putImmutable(request);
  }, () => {}), /Implementation artifact storage failed/);
  const row = await f.catalog(f.root.forOrganization(scope.organizationId)).readArtifactCatalogRecord({workspaceId: scope.workspaceId, storageKey});
  assert.ok(!row.ok && row.error.code === "not-found");
});

test("Desktop real SQLite bytes, catalog and bindings use the supplied owner and survive commit", async t => {
  const f = await fixture(t); let partitions = 0;
  await f.root.runInOwnedTransaction!(async owner => {
    const supplied: StructuredDocumentStore = {...owner, forOrganization(id) {
      partitions++; assert.equal(id, scope.organizationId); return owner.forOrganization(id);
    }};
    const artifacts = f.factory(supplied, scope); assert.equal(partitions, 1);
    const descriptor = await artifacts.putImmutable(request);
    assert.equal(descriptor.digest, "sha256:" + hex);
    assert.deepEqual(Buffer.from(await artifacts.readVerified<Uint8Array>(scope.workspaceId, descriptor)), Buffer.from(content));
    const row = await f.catalog(owner.forOrganization(scope.organizationId)).readArtifactCatalogRecord({workspaceId: scope.workspaceId, storageKey});
    assert.ok(row.ok); assert.equal(row.value.record.workspaceId, scope.workspaceId);
    assert.equal(row.value.record.checksum?.value, hex);
  }, () => {});
  assert.ok((await f.catalog(f.root.forOrganization(scope.organizationId)).readArtifactCatalogRecord({workspaceId: scope.workspaceId, storageKey})).ok);
  const foreign = await f.catalog(f.root.forOrganization(createOrganizationId("other-org"))).readArtifactCatalogRecord({workspaceId: scope.workspaceId, storageKey});
  assert.ok(!foreign.ok && foreign.error.code === "not-found");
});

test("Desktop wrong partitions and retired transaction ports cannot write metadata", async t => {
  const f = await fixture(t);
  assert.throws(() => f.factory(f.root.forOrganization(scope.organizationId), scope), /transaction owner/);
  const wrong: StructuredDocumentStore = {...f.root, forOrganization: () => f.root.forOrganization(createOrganizationId("other-org"))};
  assert.throws(() => f.factory(wrong, scope), /original Asset organization/);
  let retired: ReturnType<typeof f.factory> | undefined;
  await f.root.runInOwnedTransaction!(async owner => {retired = f.factory(owner, scope);}, () => {});
  assert.ok(retired); await assert.rejects(retired.putImmutable(request), /Implementation artifact storage failed/);
  const row = await f.catalog(f.root.forOrganization(scope.organizationId)).readArtifactCatalogRecord({workspaceId: scope.workspaceId, storageKey});
  assert.ok(!row.ok && row.error.code === "not-found");
});

test("Desktop rollback preserves immutable bytes without falsely confirming metadata", async t => {
  const f = await fixture(t);
  await assert.rejects(f.root.runInOwnedTransaction!(async owner => {
    await f.factory(owner, scope).putImmutable(request);
    throw new Error("Synthetic rollback.");
  }, () => {}), /Synthetic rollback/);
  const descriptor = {artifactId: normalizeAssetImplementationArtifactId(`implementation-artifact:source:${hex}`), kind: "source" as const,
    digest: normalizeSha256Digest(`sha256:${hex}`), mediaType: "application/json", sizeBytes: Buffer.byteLength(content)};
  await f.root.runInOwnedTransaction!(async owner => {
    assert.deepEqual(Buffer.from(await f.factory(owner, scope).readVerified<Uint8Array>(scope.workspaceId, descriptor)), Buffer.from(content));
    const row = await f.catalog(owner.forOrganization(scope.organizationId)).readArtifactCatalogRecord({workspaceId: scope.workspaceId, storageKey});
    assert.ok(!row.ok && row.error.code === "not-found");
  }, () => {});
});
