import assert from "node:assert/strict";
import {test} from "node:test";
import {createHash} from "node:crypto";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {composeHeadlessSystemReferenceChecks as compose, type SystemReferenceCheckReport} from "../headlessSystemReferenceChecks";

const limits = {maxRecords: 4, maxAuditEntries: 32, maxStoredBytes: 128 * 1024}, workspaceId = createWorkspaceId("workspace-reference-tests");
function manifest(options: {required?: boolean; mask?: boolean; impossible?: boolean; unmaskRoles?: readonly string[]} = {}) {
  const asset = (id: string, selectedConfiguration: Record<string, unknown>) => ({definitionRef: {id}, selectedConfiguration});
  return JSON.stringify({instances: [
    asset("builtin.security.authentication-requirement", {required: true}),
    asset("builtin.security.audit-event", {eventType: "system-data.record"}),
    asset("builtin.security.field-mask", {protectedFields: options.mask === false ? [] : ["secret"], visibleToRoles: options.unmaskRoles ?? ["owner"]}),
    ...["create", "read", "update", "list"].flatMap(action => [
      asset("builtin.data." + action + "-operation", {entity: "service-request", maximumPageSize: "40"}),
      asset("builtin.security.authorization-policy", {action, allowedRoles: ["owner", "editor", "viewer"]}),
    ]),
    asset("builtin.workflow.record-crud", {entity: "service-request"}), asset("builtin.data.entity", {name: "service-request"}),
    asset("builtin.form.form", {title: "Request details"}),
    ...[{name: "title", type: "text", required: options.required !== false, maximumLength: 120},
      {name: "secret", type: "text"}, {name: "priority", type: "enum", enumValues: ["low", "high"]},
      {name: "count", type: "number", minimum: options.impossible ? 10 : -2, maximum: 5},
      {name: "date", type: "date"}, {name: "related", type: "relationship", relationshipEntity: "contact"}]
      .map(field => asset("builtin.data.field", {...field, label: field.name})),
  ]});
}
const input = (serializedManifest = manifest()) => ({workspaceId, entityType: "service-request", serializedManifest});
function clean(report: SystemReferenceCheckReport) {
  assert.equal(report.allocation.disposed, true); assert.equal(report.allocation.records, 0);
  assert.equal(report.allocation.auditEntries, 0); assert.equal(report.allocation.storedBytes, 0);
  const serialized = JSON.stringify(report);
  for (const text of ["reference-test-record", "reference-test-actor", "system-test.", "selectedConfiguration", "test only", "private diagnostic"])
    assert.equal(serialized.includes(text), false);
  assert.equal(Object.isFrozen(report), true); assert.equal(Object.isFrozen(report.cases), true);
}

test("numeric progress follows actual cases and observer failure preserves observed facts and cleanup", async () => {
  const owner = compose({limits, maxDurationMs: 1000}), events: number[] = [];
  const complete = await owner.run(input(), () => true, async count => {events.push(count);});
  assert.equal(complete.status, "completed"); assert.deepEqual(events, [1, 2, 3, 4, 5, 6, 7, 8]); clean(complete);
  const interrupted = await owner.run(input(), () => true, async count => {if (count === 2) throw Error("private diagnostic");});
  assert.equal(interrupted.status, "failed"); assert.equal(interrupted.cases.length, 2); assert.equal(interrupted.counts.passed, 2); clean(interrupted);
});

test("invalid progress callbacks are refused without evaluation or allocation", async () => {
  let evaluated = 0;
  const observer = new Proxy(async () => {}, {apply() {evaluated++; throw Error("PRIVATE");}});
  const result = await compose({limits, maxDurationMs: 1000}).run(input(), () => true, observer);
  assert.equal(result.status, "unavailable"); assert.equal(result.allocation.created, false); assert.equal(evaluated, 0); clean(result);
});

test("runs actual original CRUD, validation, permission, masking and audit checks with exact safe evidence", async () => {
  const owner = compose({limits, maxDurationMs: 1000}), request = input(), report = await owner.run(request, () => true);
  assert.equal(report.status, "completed"); assert.deepEqual(report.counts, {passed: 8, failed: 0, notApplicable: 0});
  assert.deepEqual(report.cases.map(item => item.id), ["data-round-trip", "authentication-denial", "authorization-denial", "unknown-field-denial",
    "required-field-denial", "stale-update-denial", "protected-field-mask", "audit-evidence"]);
  assert.equal(report.sourceDigest, "sha256:" + createHash("sha256").update(request.serializedManifest).digest("hex"));
  assert.equal(report.allocation.created, true); assert.equal(report.allocation.limitDenials, 0); clean(report);
  const again = await owner.run(request, () => true); assert.equal(again.status, "completed"); clean(again);
});

test("does not invent passes for absent required/masked fields or impossible field constraints", async () => {
  const owner = compose({limits, maxDurationMs: 1000});
  const optional = await owner.run(input(manifest({required: false, mask: false})), () => true);
  assert.equal(optional.status, "completed"); assert.deepEqual(optional.counts, {passed: 6, failed: 0, notApplicable: 2}); clean(optional);
  const impossible = await owner.run(input(manifest({impossible: true})), () => true);
  assert.equal(impossible.status, "failed"); assert.deepEqual(impossible.cases, [{id: "data-round-trip", outcome: "failed"}]);
  assert.equal(impossible.allocation.created, false); clean(impossible);
});

test("preserves valid masks with no unmask role while proving private persistence and masked CRUD views", async () => {
  const owner = compose({limits, maxDurationMs: 1000});
  const report = await owner.run(input(manifest({unmaskRoles: []})), () => true);
  assert.equal(report.status, "completed"); assert.deepEqual(report.counts, {passed: 8, failed: 0, notApplicable: 0}); clean(report);
});

test("does not force an invalid alternative into a singleton-constrained schema", async () => {
  const document = JSON.parse(manifest({required: false, mask: false}));
  document.instances = document.instances.filter((item: {definitionRef: {id: string}; selectedConfiguration: {name?: string; enumValues?: string[]}}) => {
    if (item.definitionRef.id !== "builtin.data.field") return true;
    if (item.selectedConfiguration.name !== "priority") return false;
    item.selectedConfiguration.enumValues = ["low"]; return true;
  });
  const report = await compose({limits, maxDurationMs: 1000}).run(input(JSON.stringify(document)), () => true);
  assert.equal(report.status, "completed"); assert.deepEqual(report.counts, {passed: 6, failed: 0, notApplicable: 2}); clean(report);
});

test("strict finite input rejects active data and unsupported sources before allocation", async () => {
  let traps = 0; const proxy = new Proxy({}, {ownKeys() {traps++; throw Error("private diagnostic");}});
  const owner = compose({limits, maxDurationMs: 1000});
  for (const candidate of [proxy, {...input(), get workspaceId() {traps++; return workspaceId;}},
    {...input(), extra: "undeclared"}, input("{"), input(JSON.stringify({instances: []})),
    {...input(), serializedManifest: "x".repeat(256 * 1024 + 1)}, {...input(), entityType: "../foreign"}]) {
    const report = await owner.run(candidate, () => true); assert.equal(report.status, "unavailable");
    assert.equal(report.allocation.created, false); assert.deepEqual(report.cases, []); clean(report);
  }
  assert.equal(traps, 0);
});

test("single-owner admission denies concurrent work and backend currentness loss cleans fresh data", async () => {
  const owner = compose({limits, maxDurationMs: 1000});
  const first = owner.run(input(), () => true), second = await owner.run(input(), () => true);
  assert.equal(second.status, "busy"); clean(second); assert.equal((await first).status, "completed");
  let calls = 0;
  const cancelled = await owner.run(input(), () => ++calls < 20);
  assert.equal(cancelled.status, "cancelled"); assert.equal(cancelled.allocation.created, true); clean(cancelled);
  assert.equal((await owner.run(input(), () => true)).status, "completed");
});

test("time, malformed currentness and capacity failures do not leak data or become completion", async () => {
  let time = 0; const timed = compose({limits, maxDurationMs: 25, now: () => time++});
  const timeout = await timed.run(input(), () => true); assert.equal(timeout.status, "cancelled"); clean(timeout);
  const owner = compose({limits, maxDurationMs: 1000});
  for (const callback of [() => false, () => {throw Error("private diagnostic");}, () => Promise.reject(Error("private diagnostic"))]) {
    const report = await owner.run(input(), callback as () => boolean); assert.equal(report.status, "cancelled"); clean(report);
  }
  const bounded = compose({limits: {...limits, maxStoredBytes: 100}, maxDurationMs: 1000});
  const failed = await bounded.run(input(), () => true); assert.equal(failed.status, "failed");
  assert.equal(failed.allocation.created, true); assert.ok(failed.allocation.limitDenials > 0); clean(failed);
});

test("captures explicit limits and clock and rejects unsafe configuration without a production owner", async () => {
  const mutable = {...limits}, options = {limits: mutable, maxDurationMs: 1000, now: () => 1};
  const owner = compose(options); mutable.maxStoredBytes = 1; options.now = () => {throw Error("changed clock");};
  assert.equal((await owner.run(input(), () => true)).status, "completed");
  for (const config of [{limits, maxDurationMs: 0}, {limits, maxDurationMs: 30001}, {limits: {...limits, maxRecords: 65}, maxDurationMs: 1000},
    {limits, maxDurationMs: 1000, now: undefined, repository: {}}]) assert.throws(() => compose(config));
});
