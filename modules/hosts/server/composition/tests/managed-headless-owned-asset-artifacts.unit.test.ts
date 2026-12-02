import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {lstat,mkdtemp,realpath,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {dirname,join} from "node:path";
import test,{type TestContext} from "node:test";
import {createInMemoryStructuredDocumentStore,type StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createLocalArtifactCatalogPersistenceAdapter} from "../../../../adapters/storage/filesystem";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {normalizeAssetImplementationArtifactId,normalizeSha256Digest} from "../../../../contracts/asset-implementation";
import {composeManagedHeadlessAssetDraftArtifacts} from "../composeManagedHeadlessAssetDraftArtifacts";

const scope={organizationId:createOrganizationId("owned-artifact-org"),workspaceId:createWorkspaceId("owned-artifact-workspace")};
async function fixture(t:TestContext) {
  const parent=await realpath(tmpdir()),directory=await realpath(await mkdtemp(join(parent,"managed-owned-asset-")));
  const identity=await lstat(directory,{bigint:true});
  t.after(async () => {const current=await lstat(directory,{bigint:true});
    assert.equal(dirname(directory),parent);assert.equal(await realpath(directory),directory);
    assert.ok(current.isDirectory() && !current.isSymbolicLink());assert.equal(current.dev,identity.dev);assert.equal(current.ino,identity.ino);
    await rm(directory,{recursive:true});});
  const root=createInMemoryStructuredDocumentStore();
  const factory=composeManagedHeadlessAssetDraftArtifacts({rootDirectory:directory,
    organizationContextProvider:{getCurrentOrganizationContext:()=>({...scope,principalId:"synthetic-owner"})}});
  return {directory,root,factory};
}
const content='{"synthetic":"owned Asset source"}';
const hex=createHash("sha256").update(content).digest("hex"),storageKey=`workspaces/${scope.workspaceId}/asset-implementations/source/${hex}`;
const request={workspaceId:scope.workspaceId,kind:"source" as const,mediaType:"application/json",content};

test("Managed original filesystem bytes and catalog share the supplied metadata owner and survive commit",async t=> {
  const f=await fixture(t);let partitions=0;
  await f.root.runInOwnedTransaction!(async owner=> {
    const supplied:StructuredDocumentStore={...owner,forOrganization(id) {partitions++;assert.equal(id,scope.organizationId);return owner.forOrganization(id);}};
    const artifacts=f.factory(supplied,scope);assert.equal(partitions,1);
    const descriptor=await artifacts.putImmutable(request);
    assert.equal(descriptor.digest,"sha256:"+hex);
    assert.deepEqual(Buffer.from(await artifacts.readVerified<Uint8Array>(scope.workspaceId,descriptor)),Buffer.from(content));
    const catalog=createLocalArtifactCatalogPersistenceAdapter({rootDirectory:f.directory,documents:owner.forOrganization(scope.organizationId)});
    const row=await catalog.readArtifactCatalogRecord({workspaceId:scope.workspaceId,storageKey});assert.ok(row.ok);
    assert.equal(row.value.record.workspaceId,scope.workspaceId);assert.equal(row.value.record.checksum?.value,hex);
  },()=>{});
  const saved=await createLocalArtifactCatalogPersistenceAdapter({rootDirectory:f.directory,documents:f.root.forOrganization(scope.organizationId)})
    .readArtifactCatalogRecord({workspaceId:scope.workspaceId,storageKey});assert.ok(saved.ok);
  const foreign=await createLocalArtifactCatalogPersistenceAdapter({rootDirectory:f.directory,documents:f.root.forOrganization(createOrganizationId("other-org"))})
    .readArtifactCatalogRecord({workspaceId:scope.workspaceId,storageKey});assert.ok(!foreign.ok && foreign.error.code==="not-found");
});

test("Managed wrong owner partition denies before artifact work",async t=> {
  const f=await fixture(t),partition=f.root.forOrganization(scope.organizationId);
  assert.throws(()=>f.factory(partition,scope),/transaction owner/);
  const wrong:StructuredDocumentStore={...f.root,forOrganization:()=>f.root.forOrganization(createOrganizationId("other-org"))};
  assert.throws(()=>f.factory(wrong,scope),/original Asset organization/);
});

test("Managed metadata failure cannot confirm Save or erase already written immutable bytes",async t=> {
  const f=await fixture(t);
  function denied(store:StructuredDocumentStore):StructuredDocumentStore {
    return {...store,forOrganization:id=>denied(store.forOrganization(id)),
      async writeDocument(){throw new Error("Synthetic catalog write denial.");},
      runInTransaction:visit=>store.runInTransaction(owner=>visit(denied(owner)))};
  }
  await assert.rejects(f.root.runInOwnedTransaction!(async owner=> {
    await f.factory(denied(owner),scope).putImmutable(request);
  },()=>{}),/Implementation artifact storage failed/);
  const descriptor={artifactId:normalizeAssetImplementationArtifactId(`implementation-artifact:source:${hex}`),kind:"source" as const,
    digest:normalizeSha256Digest(`sha256:${hex}`),mediaType:"application/json",sizeBytes:Buffer.byteLength(content)};
  await f.root.runInOwnedTransaction!(async owner=> {
    const bytes=await f.factory(owner,scope).readVerified<Uint8Array>(scope.workspaceId,descriptor);
    assert.deepEqual(Buffer.from(bytes),Buffer.from(content));
    const absent=await createLocalArtifactCatalogPersistenceAdapter({rootDirectory:f.directory,documents:owner.forOrganization(scope.organizationId)})
      .readArtifactCatalogRecord({workspaceId:scope.workspaceId,storageKey});assert.ok(!absent.ok && absent.error.code==="not-found");
  },()=>{});
});
