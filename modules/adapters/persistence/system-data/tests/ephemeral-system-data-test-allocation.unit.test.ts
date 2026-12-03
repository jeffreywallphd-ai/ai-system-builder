import assert from "node:assert/strict";
import {test} from "node:test";
import {randomUUID} from "node:crypto";
import {createWorkspaceId} from "../../../../contracts/workspace";
import type {PersistedSystemDataRecord} from "../../../../application/ports/system-data";
import type {SystemDataAuditEntry} from "../../../../contracts/system-data";
import {createEphemeralSystemDataTestAllocation as allocate, captureEphemeralSystemDataTestLimits} from "../createEphemeralSystemDataTestAllocation";

const workspaceId = createWorkspaceId("workspace-reference-tests"), limits = {maxRecords: 4, maxAuditEntries: 32, maxStoredBytes: 128 * 1024};
function fixture(overrides: Partial<Parameters<typeof allocate>[0]> = {}) {
  const allocation = allocate({workspaceId, sourceId: "system-test." + randomUUID(), entityType: "request", limits, isCurrent: () => true, ...overrides});
  const record = (recordId = "record-one"): PersistedSystemDataRecord => ({recordId, targetWorkspaceId: workspaceId,
    releaseId: allocation.sourceId, entityType: "request", revision: 1, values: {title: "Synthetic", secret: "test only"},
    createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", createdBy: "test-actor", updatedBy: "test-actor"});
  const audit = (auditId = "audit-one", recordId = "record-one"): SystemDataAuditEntry => ({auditId, recordId,
    targetWorkspaceId: workspaceId, releaseId: allocation.sourceId, entityType: "request", actorId: "test-actor",
    action: "create", outcome: "allowed", changedFields: ["title", "secret"], occurredAt: "2026-01-01T00:00:00.000Z"});
  return {allocation, record, audit, repository: allocation.repository};
}

test("fresh allocations isolate identical record IDs and return detached original records", async () => {
  const first = fixture(), second = fixture();
  try {
    const input = first.record(); const saved = await first.repository.createRecordWithAudit(input, first.audit());
    (input.values as Record<string, string>).title = "changed input";
    (saved.values as Record<string, string>).title = "changed reply";
    assert.equal((await first.repository.readRecord(workspaceId, first.allocation.sourceId, "request", "record-one"))?.values.title, "Synthetic");
    assert.equal(await second.repository.readRecord(workspaceId, second.allocation.sourceId, "request", "record-one"), undefined);
    for (const args of [
      [createWorkspaceId("workspace-other"), first.allocation.sourceId, "request"],
      [workspaceId, second.allocation.sourceId, "request"], [workspaceId, first.allocation.sourceId, "other"],
    ] as const) {
      await assert.rejects(first.repository.listRecords(args[0], args[1], args[2]));
      await assert.rejects(first.repository.listAudit(args[0], args[1], args[2], 20));
    }
    const list = await first.repository.listRecords(workspaceId, first.allocation.sourceId, "request");
    (list[0].values as Record<string, string>).title = "changed list";
    assert.equal((await first.repository.listRecords(workspaceId, first.allocation.sourceId, "request"))[0].values.title, "Synthetic");
  } finally {first.allocation.dispose(); second.allocation.dispose();}
});

test("record plus audit changes are atomic across quotas, duplicate events and CAS failure", async () => {
  const f = fixture({limits: {...limits, maxRecords: 1, maxAuditEntries: 2}});
  try {
    const one = await f.repository.createRecordWithAudit(f.record(), f.audit());
    await assert.rejects(f.repository.createRecordWithAudit(f.record("record-two"), f.audit("audit-two", "record-two")));
    assert.equal(f.allocation.state().records, 1); assert.equal(f.allocation.state().auditEntries, 1);
    const next = {...one, revision: 2, values: {title: "Updated"}}, event = {...f.audit("audit-two"), action: "update" as const};
    await assert.rejects(f.repository.updateRecordWithAudit(next, event, 2));
    await assert.rejects(f.repository.updateRecordWithAudit(next, {...event, auditId: "audit-one"}, 1));
    assert.equal(f.allocation.state().auditEntries, 1);
    assert.equal((await f.repository.updateRecordWithAudit(next, event, 1)).revision, 2);
    await assert.rejects(f.repository.updateRecordWithAudit({...next, revision: 3}, {...event, auditId: "audit-three"}, 2));
    assert.equal((await f.repository.readRecord(workspaceId, f.allocation.sourceId, "request", one.recordId))?.revision, 2);
    assert.equal(f.allocation.state().auditEntries, 2); assert.equal(f.allocation.state().limitDenials, 2);
  } finally {f.allocation.dispose();}
});

test("byte budgets reject the whole mutation and valid long synthetic text is detached", async () => {
  const f = fixture({limits: {...limits, maxStoredBytes: 100}}), large = fixture();
  try {
    await assert.rejects(f.repository.createRecordWithAudit(f.record(), f.audit()));
    assert.deepEqual(f.allocation.state(), {disposed: false, records: 0, auditEntries: 0, storedBytes: 0, limitDenials: 1});
    await large.repository.createRecordWithAudit({...large.record(), values: {title: "x".repeat(5000)}}, large.audit());
    assert.equal((await large.repository.listRecords(workspaceId, large.allocation.sourceId, "request"))[0].values.title?.toString().length, 5000);
    const before = large.allocation.state();
    await assert.rejects(large.repository.createRecordWithAudit({...large.record("record-large"), values:
      Object.fromEntries(Array.from({length: 10}, (_, index) => ["field" + index, "x".repeat(10000)]))}, large.audit("audit-large", "record-large")));
    assert.equal(large.allocation.state().records, before.records); assert.equal(large.allocation.state().auditEntries, before.auditEntries);
  } finally {f.allocation.dispose(); large.allocation.dispose();}
});

test("currentness loss latches and disposal retires every repository operation", async () => {
  let allowed = true; const f = fixture({isCurrent: () => allowed});
  await f.repository.createRecordWithAudit(f.record(), f.audit());
  allowed = false; await assert.rejects(f.repository.listRecords(workspaceId, f.allocation.sourceId, "request"));
  allowed = true; await assert.rejects(f.repository.readRecord(workspaceId, f.allocation.sourceId, "request", "record-one"));
  f.allocation.dispose(); f.allocation.dispose();
  assert.deepEqual(f.allocation.state(), {disposed: true, records: 0, auditEntries: 0, storedBytes: 0, limitDenials: 0});
  for (const invoke of [() => f.repository.createRecordWithAudit(f.record(), f.audit()),
    () => f.repository.updateRecordWithAudit({...f.record(), revision: 2}, {...f.audit(), action: "update"}, 1),
    () => f.repository.readRecord(workspaceId, f.allocation.sourceId, "request", "record-one"),
    () => f.repository.listRecords(workspaceId, f.allocation.sourceId, "request"),
    () => f.repository.appendAudit(f.audit()), () => f.repository.listAudit(workspaceId, f.allocation.sourceId, "request", 20)]) await assert.rejects(invoke);
});

test("active, ambiguous, malformed and foreign inputs cannot mutate the allocation", async () => {
  let traps = 0; const proxy = new Proxy({}, {ownKeys() {traps++; throw Error("private diagnostic");}});
  assert.throws(() => allocate(proxy as Parameters<typeof allocate>[0]));
  const accessor = {get maxRecords() {traps++; return 1;}, maxAuditEntries: 2, maxStoredBytes: 100};
  assert.throws(() => captureEphemeralSystemDataTestLimits(accessor)); assert.equal(traps, 0);
  for (const bad of [{...limits, maxRecords: 65}, {...limits, maxAuditEntries: 513}, {...limits, maxStoredBytes: 4 * 1024 * 1024 + 1},
    {...limits, maxRecords: NaN}, {...limits, maxRecords: 0}, {...limits, extra: 1}]) assert.throws(() => captureEphemeralSystemDataTestLimits(bad));
  const f = fixture();
  try {
    const getter = {...f.record(), get values(): never {traps++; throw Error("private diagnostic");}};
    const extra = {...f.record(), extra: "undeclared"};
    const sparse: string[] = []; sparse[2] = "title";
    for (const [record, audit] of [[getter, f.audit()], [{...f.record(), values: proxy}, f.audit()],
      [{...f.record(), entityType: "foreign"}, f.audit()], [f.record(), {...f.audit(), changedFields: sparse}],
      [extra, f.audit()], [{...f.record(), revision: 2}, f.audit()],
      [f.record(), {...f.audit(), actorId: "another-actor"}]] as const) await assert.rejects(f.repository.createRecordWithAudit(record, audit));
    assert.equal(traps, 0); assert.equal(f.allocation.state().records, 0); assert.equal(f.allocation.state().auditEntries, 0);
  } finally {f.allocation.dispose();}
  assert.throws(() => fixture({isCurrent: (() => Promise.reject(Error("hidden"))) as unknown as () => boolean}));
});
