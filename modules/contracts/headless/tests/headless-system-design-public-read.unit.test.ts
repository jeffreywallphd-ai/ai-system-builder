import assert from "node:assert/strict";
import test from "node:test";
import {createOrganizationId} from "../../organization";
import {createWorkspaceId} from "../../workspace";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_READ_OPERATIONS, parseHeadlessReadRequest,
  readHeadlessSystemDesignPreparationReply as reply, type HeadlessHostIncarnationId} from "../index";
const hostIncarnationId = "d4a0b57c-6cf9-4f82-8b8a-e0e7b3b4e10a" as HeadlessHostIncarnationId;
const organizationId = createOrganizationId("organization.design-plan"), workspaceId = createWorkspaceId("workspace.design-plan");
const principalId = "principal.design-plan", clientId = "338f8450-d7a0-45cc-89bd-8e97889b6a55", at = "2026-12-02T16:00:00.000Z";
const target = {hostIncarnationId, workspaceId}, systemId = "system.design-plan", revisionId = "system.design-plan.r1";
const change = {systemId, baseRecordRevision: 1, baseRevisionId: revisionId, idempotencyKey: "aa3f9e7b-10c6-4699-95b3-ef04d6e19801",
  edits: [{kind: "configure" as const, instanceId: "node.form", values: {label: "Contact"}}]};
const query = {version, operation: "systems.prepare-design-change" as const, input: {...target, ...change}};
function value() {return {workspaceId, effects: "none" as const, approval: "required" as const, executionReadiness: "not-checked" as const,
  proposal: {request: {version, operation: "systems.apply-edits" as const, input: {...structuredClone(query.input), previewDigest: "a".repeat(64)}}, sourceFingerprint: "sha256:" + "a".repeat(64)},
  requiredScopes: ["workspace:read", "asset:read", "asset:write"] as const,
  summary: {editCount: 1, addCount: 0, configureCount: 1, connectCount: 0, moveCount: 0, removeCount: 0, removedInstanceCount: 0, removedBindingCount: 0, validation: "valid" as const}};}

function request() {const p = parseHeadlessReadRequest(query, hostIncarnationId); assert.ok(p.ok && p.request.operation === query.operation); return p.request;}
test("public read parser detaches exact bounded design targets and retains finite operation/version checks", () => {
  assert.ok(HEADLESS_READ_OPERATIONS.includes(query.operation)); const raw = structuredClone(query), p = parseHeadlessReadRequest(raw, hostIncarnationId);
  assert.ok(p.ok && p.request.operation === query.operation); raw.input.edits[0]!.values.label = "Changed";
  assert.equal(p.request.input.edits[0]!.kind === "configure" && p.request.input.edits[0]!.values.label, "Contact");
  for (const input of [{...query.input, approved: true}, {...query.input, edits: []}, {...query.input, idempotencyKey: "bad"},
    {...query.input, edits: [{...change.edits[0], values: {apiKey: "private"}}]}]) assert.equal(parseHeadlessReadRequest({...query, input}, hostIncarnationId).ok, false);
  assert.deepEqual(parseHeadlessReadRequest({...query, version: "future"}, hostIncarnationId), {ok: false, code: "headless.unsupported-version"});
  assert.deepEqual(parseHeadlessReadRequest({...query, input: {...query.input, hostIncarnationId: "817d9a9d-cba9-4990-a65b-16bc6713b353"}}, hostIncarnationId), {ok: false, code: "headless.host-changed"});
});
test("public design replies bind every requested effect and reject private, mixed or malformed data", () => {
  const expected = request(), raw = {ok: true, operation: query.operation, value: value()}, good = reply(raw, expected); assert.ok(good.ok);
  assert.deepEqual(good, raw); raw.value.proposal.request.input.edits[0]!.values.label = "Changed"; assert.equal(good.value.proposal.request.input.edits[0]!.kind === "configure" && good.value.proposal.request.input.edits[0]!.values.label, "Contact");
  const unavailable = {ok: false, code: "headless.unavailable"};
  for (const edit of [(v: ReturnType<typeof value>) => {v.proposal.request.input.systemId = "system.foreign";},
    (v: ReturnType<typeof value>) => {v.proposal.request.input.baseRecordRevision = 2;}, (v: ReturnType<typeof value>) => {v.proposal.request.input.edits[0]!.values.label = "Other";},
    (v: ReturnType<typeof value>) => {v.summary.configureCount = 2;}]) {const v = value(); edit(v); assert.deepEqual(reply({ok: true, operation: query.operation, value: v}, expected), unavailable);}
  for (const raw of [{ok: true, operation: "systems.read", value: value()}, {ok: true, operation: query.operation, value: {...value(), privatePath: "PRIVATE"}},
    {ok: false, code: "headless.forbidden", message: "PRIVATE"}, {ok: true, operation: query.operation, value: {...value(), effects: "committed"}}]) assert.deepEqual(reply(raw, expected), unavailable);
  let traps = 0; assert.deepEqual(reply(Object.defineProperty({}, "ok", {enumerable: true, get() {traps++; return true;}}), expected), unavailable); assert.equal(traps, 0);
  for (const code of ["headless.forbidden", "headless.stale", "headless.invalid-request"]) assert.deepEqual(reply({ok: false, code}, expected), {ok: false, code});
});
