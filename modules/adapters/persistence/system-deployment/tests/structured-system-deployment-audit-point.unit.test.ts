import assert from "node:assert/strict";
import test from "node:test";
import {buildAttemptFixture} from "../../system-builder/tests/headless-system-build-attempt.fixture";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {normalizeSystemDeploymentAuditId, normalizeSystemDeploymentId, normalizeSystemDeploymentRunId,
  type SystemDeploymentAuditEntry} from "../../../../contracts/system-deployment";
import {createStructuredSystemDeploymentRepository, readStructuredSystemDeploymentAuditEntry} from "../createStructuredSystemDeploymentRepository";
import type {StructuredDocumentStore} from "../../shared";

for (const storage of ["Core", "SQLite"] as const) {
  test(`${storage} reads one immutable original audit point without listing or writing history`, async t => {
    const f = await buildAttemptFixture(t, storage), scope = f.effect.target.scope,
      entry: SystemDeploymentAuditEntry = {organizationId: scope.organizationId, workspaceId: scope.workspaceId,
        deploymentId: normalizeSystemDeploymentId("deployment.audit"), auditId: normalizeSystemDeploymentAuditId("operation-attempt:audit:1"),
        runId: normalizeSystemDeploymentRunId("run.audit"), action: "run-start", outcome: "allowed", actorId: "issuer|subject:opaque/path",
        reasonCode: "deployment.run.authorized", occurredAt: "2026-12-04T04:00:00.000Z"};
    const repository = createStructuredSystemDeploymentRepository(f.scoped); await repository.appendAudit(entry);
    await repository.appendAudit({...entry, auditId: normalizeSystemDeploymentAuditId("audit.unrelated"), action: "health"});
    const ref = {organizationId: entry.organizationId, workspaceId: entry.workspaceId, deploymentId: entry.deploymentId, occurredAt: entry.occurredAt, auditId: entry.auditId};
    let reads = 0;
    await f.documents.runInOwnedTransaction!(async owner => {
      const partition = owner.forOrganization(scope.organizationId), reader: StructuredDocumentStore = {...partition,
        async readDocument<T>(namespace: string, key: string) {reads++; assert.equal(namespace, "system-deployment/audit");
          assert.equal(key, `${entry.organizationId}/${entry.workspaceId}/${entry.deploymentId}/${entry.occurredAt}/${entry.auditId}`);
          return partition.readDocument<T>(namespace, key);},
        async listDocuments() {return assert.fail("An exact audit point cannot scan history.");},
        async listNamespaces() {return assert.fail("An exact audit point cannot enumerate namespaces.");},
        async writeDocument() {return assert.fail("An exact audit point cannot write.");}, async deleteDocument() {return assert.fail("An exact audit point cannot delete.");}};
      const result = await readStructuredSystemDeploymentAuditEntry(reader, ref); assert.deepEqual(result, entry); assert.ok(Object.isFrozen(result));
    }, () => {});
    assert.equal(reads, 1); assert.equal((await repository.listAudit(scope.organizationId, scope.workspaceId, entry.deploymentId, 10)).length, 2);
    assert.equal(await readStructuredSystemDeploymentAuditEntry(f.documents, ref), undefined, "The unassigned root is not an authorized organization partition.");
    for (const patch of [{organizationId: createOrganizationId("organization.foreign")}, {workspaceId: createWorkspaceId("workspace.foreign")},
      {deploymentId: normalizeSystemDeploymentId("deployment.foreign")}, {auditId: normalizeSystemDeploymentAuditId("audit.foreign")}, {occurredAt: "2026-12-04T04:00:01.000Z"},
      {occurredAt: "2026-12-03T23:00:00-05:00"}, {occurredAt: "invalid"}, {auditId: "../../private"}, {workspaceId: scope.workspaceId + "\n"}, {private: "unknown"}])
      assert.equal(await readStructuredSystemDeploymentAuditEntry(f.scoped, {...ref, ...patch}), undefined);
    const rows = await f.scoped.listDocuments("system-deployment/audit"), original = rows.find(x => (x.value as SystemDeploymentAuditEntry).auditId === entry.auditId); assert.ok(original);
    await f.scoped.writeDocument("system-deployment/audit", original.key, {...entry, outcome: "failed"}, {expectedRevision: original.revision});
    assert.equal(await readStructuredSystemDeploymentAuditEntry(f.scoped, ref), undefined, "An overwritten audit is no longer immutable evidence.");
  });
  test(`${storage} malformed passive evidence cannot borrow an exact original audit key`, async t => {
    const f = await buildAttemptFixture(t, storage), scope = f.effect.target.scope,
      entry: SystemDeploymentAuditEntry = {organizationId: scope.organizationId, workspaceId: scope.workspaceId,
        deploymentId: normalizeSystemDeploymentId("deployment.audit"), auditId: normalizeSystemDeploymentAuditId("audit.original"),
        action: "activate", outcome: "allowed", actorId: "principal.original", reasonCode: "deployment.activation.authorized", occurredAt: "2026-12-04T04:00:00.000Z"},
      ref = {organizationId: entry.organizationId, workspaceId: entry.workspaceId, deploymentId: entry.deploymentId, occurredAt: entry.occurredAt, auditId: entry.auditId};
    const key = `${entry.organizationId}/${entry.workspaceId}/${entry.deploymentId}/${entry.occurredAt}/${entry.auditId}`;
    for (const patch of [{organizationId: createOrganizationId("organization.foreign")}, {workspaceId: createWorkspaceId("workspace.foreign")}, {deploymentId: "deployment.foreign"},
      {auditId: "audit.foreign"}, {occurredAt: "2026-12-04T04:00:01.000Z"}, {actorId: "a".repeat(161)}, {actorId: "\nprivate"},
      {reasonCode: "a".repeat(161)}, {reasonCode: "PRIVATE detail"}, {action: "custom-execute"}, {outcome: "approved"}, {runId: "../private"}, {privateBody: "untrusted content"}]) {
      const reader = {...f.scoped, async readDocument<T>() {return {namespace: "system-deployment/audit", key, revision: 1, updatedAt: entry.occurredAt, value: {...entry, ...patch} as T};}};
      assert.equal(await readStructuredSystemDeploymentAuditEntry(reader, ref), undefined, JSON.stringify(Object.keys(patch)));
    }
  });
  test(`${storage} a partition changed during an awaited read cannot return the earlier observation`, async t => {
    const f = await buildAttemptFixture(t, storage), scope = f.effect.target.scope,
      ref = {organizationId: scope.organizationId, workspaceId: scope.workspaceId, deploymentId: normalizeSystemDeploymentId("deployment.scope"),
        occurredAt: "2026-12-04T04:00:00.000Z", auditId: normalizeSystemDeploymentAuditId("audit.scope")};
    await createStructuredSystemDeploymentRepository(f.scoped).appendAudit({...ref, action: "activate", outcome: "allowed", actorId: "owner", reasonCode: "deployment.activation.authorized"});
    let traps = 0;
    for (const mode of ["changed", "accessor"] as const) {
      const reader = {...f.scoped, async readDocument<T>(namespace: string, key: string) {
        const value = await f.scoped.readDocument<T>(namespace, key);
        Object.defineProperty(reader, "organizationId", mode === "changed" ? {value: createOrganizationId("organization.changed"), configurable: true} :
          {get() {traps++; return scope.organizationId;}, configurable: true}); return value;
      }};
      assert.equal(await readStructuredSystemDeploymentAuditEntry(reader, ref), undefined);
    }
    assert.equal(traps, 0);
  });
}
test("active/proxy reference, partition and stored bodies deny without invoking getters", async t => {
  const f = await buildAttemptFixture(t, "Core"), scope = f.effect.target.scope,
    ref = {organizationId: scope.organizationId, workspaceId: scope.workspaceId, deploymentId: normalizeSystemDeploymentId("deployment.audit"),
      occurredAt: "2026-12-04T04:00:00.000Z", auditId: normalizeSystemDeploymentAuditId("audit.original")};
  let traps = 0, reads = 0;
  const active = Object.defineProperty({...ref}, "auditId", {enumerable: true, get() {traps++; throw Error("PRIVATE");}});
  assert.equal(await readStructuredSystemDeploymentAuditEntry(f.scoped, active), undefined);
  assert.equal(await readStructuredSystemDeploymentAuditEntry(f.scoped, new Proxy(ref, {ownKeys() {traps++; throw Error("PRIVATE");}})), undefined);
  const partition = Object.defineProperty({...f.scoped}, "organizationId", {enumerable: true, get() {traps++; return scope.organizationId;}});
  assert.equal(await readStructuredSystemDeploymentAuditEntry(partition, ref), undefined);
  const body = Object.defineProperty({}, "actorId", {enumerable: true, get() {traps++; throw Error("PRIVATE");}});
  const reader = {...f.scoped, async readDocument<T>(namespace: string, key: string) {reads++; return {namespace, key, value: body as T, revision: 1, updatedAt: ref.occurredAt};}};
  assert.equal(await readStructuredSystemDeploymentAuditEntry(reader, ref), undefined); assert.equal(reads, 1); assert.equal(traps, 0);
  const proxy = {...reader, async readDocument<T>(namespace: string, key: string) {return {namespace, key, value: new Proxy({}, {ownKeys() {traps++; throw Error("PRIVATE");}}) as T, revision: 1, updatedAt: ref.occurredAt};}};
  assert.equal(await readStructuredSystemDeploymentAuditEntry(proxy, ref), undefined); assert.equal(traps, 0);
});
