import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {systemDesignPlanFixture} from "../../../../adapters/persistence/system-builder/tests/headless-system-design-plan.fixture";
import type {StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createStructuredSystemBuilderRepository} from "../../../../adapters/persistence/system-builder";
import {createOrganizationId} from "../../../../contracts/organization";
import {readUiControlLeaseTarget} from "../../../../contracts/headless";
import {composeSystemWindowContents} from "../composeSystemWindowContents";

function readonly(store: StructuredDocumentStore): StructuredDocumentStore {
  const deny = async (): Promise<never> => assert.fail("Private saved System reads cannot write, list or initialize.");
  return {organizationId: store.organizationId, forOrganization: id => readonly(store.forOrganization(id)),
    readDocument: (namespace, key) => store.readDocument(namespace, key), writeDocument: deny, deleteDocument: deny,
    listNamespaces: deny, listDocuments: deny, runInTransaction: deny};
}
async function snapshot(store: StructuredDocumentStore) {
  return Promise.all((await store.listNamespaces()).map(async name => [name, await store.listDocuments(name)]));
}

for (const storage of ["Core", "SQLite"] as const) test(`${storage}: original tenant-scoped saved System views preserve nested composition and all records`, async t => {
  const f = await systemDesignPlanFixture(t, storage, true), {scope} = f;
  const record = await f.repository.readRecord(scope.workspaceId, f.record.systemId); assert.ok(record?.currentRevisionId);
  const revision = await f.repository.readRevision(scope.workspaceId, record.systemId, record.currentRevisionId); assert.ok(revision);
  assert.ok(revision.instances.some(item => item.instanceId === "node.parent") && revision.instances.some(item => item.instanceId === "node.child"));
  const before = await snapshot(f.partition), denied = createOrganizationId("organization.foreign");
  const foreign = createStructuredSystemBuilderRepository(f.platform.forOrganization(denied));
  await foreign.createRecordAndRevision({...record, name: "Foreign private System"}, revision);
  let resources = 0;
  const access = {async authorize(workspace: typeof scope.workspaceId, _operation: string, right: string) {
    assert.equal(workspace, scope.workspaceId); assert.equal(right, "asset:read");
  }};
  const options = {documents: readonly(f.platform), organizationId: scope.organizationId, workspaceAccess: access,
    resourceAccess: {async authorize() {resources++; assert.fail("This saved System contains no Model/resource binding.");}}};
  const reader = composeSystemWindowContents(options);
  const target = readUiControlLeaseTarget({hostIncarnationId: f.host, workspaceId: scope.workspaceId, windowId: randomUUID(),
    uiIncarnationId: randomUUID(), requestId: randomUUID(), attemptId: randomUUID(), leaseId: randomUUID(), generation: 1})!;
  const authority = {target, context: {organizationId: scope.organizationId, principalId: scope.principalId, workspaceId: scope.workspaceId},
    isCurrent: () => true, stillAllowed: () => true};
  for (const action of ["open-system", "show-validation", "select-component"] as const) {
    const selected = {action, systemId: record.systemId, revisionId: revision.revisionId, ...(action === "select-component" ? {instanceId: "node.child"} : {})};
    const result = await reader.execute(selected, authority); assert.ok(result, action);
    assert.deepEqual(result.record, record); assert.deepEqual(result.revision, revision); assert.equal(resources, 0);
    assert.equal(JSON.stringify(result).includes("Foreign private System"), false);
  }
  assert.equal(await reader.execute({action: "open-system", systemId: record.systemId, revisionId: revision.revisionId},
    {...authority, context: {...authority.context, organizationId: denied}}), undefined);
  assert.throws(() => composeSystemWindowContents({...options, documents: readonly(f.platform.forOrganization(denied))}));
  assert.throws(() => composeSystemWindowContents({...options, documents: {...options.documents, forOrganization: () => readonly(f.platform.forOrganization(denied))}}));
  const matching = composeSystemWindowContents({...options, documents: readonly(f.partition)});
  assert.ok(await matching.execute({action: "open-system", systemId: record.systemId, revisionId: revision.revisionId}, authority));
  assert.deepEqual(await snapshot(f.partition), before);
});
