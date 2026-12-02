import assert from "node:assert/strict";
import test from "node:test";
import {createWorkspaceId} from "../../workspace";
import {HEADLESS_CONTRACT_VERSION, type HeadlessHostIncarnationId} from "../headless-protocol";
import {readHeadlessSystemDesignPreparationRequest as parse, readHeadlessPreparedSystemDesignChange as readResult,
  readHeadlessSystemDesignResource, headlessSystemDesignResourceScope} from "../headless-system-design-preparation";

const host = "d4a0b57c-6cf9-4f82-8b8a-e0e7b3b4e10a" as HeadlessHostIncarnationId;
const key = "338f8450-d7a0-45cc-89bd-8e97889b6a55";
const query = () => ({version: HEADLESS_CONTRACT_VERSION, operation: "systems.prepare-design-change", input: {
  hostIncarnationId: host, workspaceId: createWorkspaceId("workspace.design"), systemId: "system.design", baseRecordRevision: 1,
  baseRevisionId: "system.design.r1", idempotencyKey: key, edits: [{kind: "configure", instanceId: "node.saved", values: {label: "New title", visible: true}}]}});
function parsed() {const result = parse(query(), host); assert.ok(result.ok); return result.request;}
function prepared() {
  const request = parsed(), previewDigest = "a".repeat(64);
  return {workspaceId: request.input.workspaceId, effects: "none", approval: "required", executionReadiness: "not-checked",
    proposal: {request: {version: request.version, operation: "systems.apply-edits", input: {...request.input, previewDigest}}, sourceFingerprint: `sha256:${previewDigest}`},
    requiredScopes: ["workspace:read", "asset:read", "asset:write"], summary: {editCount: 1, addCount: 0, configureCount: 1, connectCount: 0,
      moveCount: 0, removeCount: 0, removedInstanceCount: 0, removedBindingCount: 0, validation: "valid"}};
}
test("private preparation preserves original semantic targets and exact normalized apply proposal", () => {
  const value = prepared(); assert.deepEqual(readResult(value, parsed()), value);
  const reordered = structuredClone(value);
  reordered.proposal.request.input.edits = [{kind: "configure", instanceId: "node.saved", values: {visible: true, label: "New title"}}];
  assert.deepEqual(readResult(reordered, parsed()).proposal.request.input.edits, parsed().input.edits.map(edit => edit));
});
test("wrong host, unsupported/missing version, broad/mixed inputs and retry keys deny", () => {
  const q = query();
  assert.deepEqual(parse({...q, version: "unsupported"}, host), {ok: false, code: "headless.unsupported-version"});
  assert.deepEqual(parse({...q, version: undefined}, host), {ok: false, code: "headless.invalid-request"});
  assert.deepEqual(parse({...q, input: {...q.input, hostIncarnationId: key}}, host), {ok: false, code: "headless.host-changed"});
  for (const bad of [{...q, operation: "systems.apply-edits"}, {...q, approval: true},
    {...q, input: {...q.input, idempotencyKey: "reuse-anything"}}, {...q, input: {...q.input, previewDigest: "a".repeat(64)}},
    {...q, input: {...q.input, systemId: "C:private"}}, {...q, input: {...q.input, edits: []}},
    {...q, input: {...q.input, edits: Array(25).fill(q.input.edits[0])}},
    {...q, input: {...q.input, edits: [{...q.input.edits[0], values: {apiKey: "not-a-real-secret"}}]}}]) assert.equal(parse(bad, host).ok, false);
});
test("accessors, cycles, depth and byte budgets cannot normalize into a proposal", () => {
  const q = query(); let calls = 0;
  Object.defineProperty(q.input, "edits", {get() {calls++; return [];}, enumerable: true});
  assert.equal(parse(q, host).ok, false); assert.equal(calls, 0);
  const cycle: Record<string, unknown> = {}; cycle.input = cycle; assert.equal(parse(cycle, host).ok, false);
  const large = query(); large.input.edits[0].values = Object.fromEntries(Array.from({length: 10}, (_, i) => ["field" + i, "x".repeat(1024)])) as never;
  assert.equal(parse(large, host).ok, false);
});
test("proposal cannot change source, actor target, revision, desired changes or retry identity", () => {
  for (const field of ["hostIncarnationId", "workspaceId", "systemId", "baseRecordRevision", "baseRevisionId", "idempotencyKey", "previewDigest"]) {
    const value = prepared(), input = value.proposal.request.input as unknown as Record<string, unknown>;
    input[field] = field === "baseRecordRevision" ? 2 : field === "previewDigest" ? "b".repeat(64)
      : field === "hostIncarnationId" || field === "idempotencyKey" ? "aa3f9e7b-10c6-4699-95b3-ef04d6e19801" : "other.saved";
    assert.throws(() => readResult(value, parsed()), field);
  }
  const changed = prepared(); changed.proposal.request.input.edits = [{kind: "configure", instanceId: "node.saved", values: {label: "Different request"}}];
  assert.throws(() => readResult(changed, parsed()));
});
test("private details, misleading effects, count inflation and undeclared permissions reject", () => {
  const good = prepared();
  for (const bad of [{...good, settings: "private"}, {...good, effects: "saved"}, {...good, approval: "granted"}, {...good, executionReadiness: "ready"},
    {...good, requiredScopes: ["workspace:read", "asset:read"]}, {...good, requiredScopes: [...good.requiredScopes, "secret:read"]},
    {...good, requiredScopes: [...good.requiredScopes, "asset:write"]}, {...good, summary: {...good.summary, configureCount: 2}},
    {...good, summary: {...good.summary, removedInstanceCount: 514}}, {...good, summary: {...good.summary, removedBindingCount: -1}},
    {...good, summary: {...good.summary, validation: "invalid"}}]) assert.throws(() => readResult(bad, parsed()));
});
test("resource identities preserve original Asset bounds and finite scope classification", () => {
  const resource = {kind: "asset-reference", reference: {kind: "resource", id: "a".repeat(200), version: "v".repeat(128)}};
  assert.deepEqual(readHeadlessSystemDesignResource(resource), resource);
  assert.equal(headlessSystemDesignResourceScope(readHeadlessSystemDesignResource(resource)), "artifact:read");
  assert.equal(headlessSystemDesignResourceScope(readHeadlessSystemDesignResource({kind: "asset-reference", reference: {kind: "asset-definition-version", id: "asset.saved", version: "3.0.0"}})), "asset:read");
  assert.equal(headlessSystemDesignResourceScope(readHeadlessSystemDesignResource({kind: "model-record", modelRecordId: "model.saved"})), "model:read");
  for (const bad of [{kind: "model-record", modelRecordId: "C:private"}, {...resource, path: "private"},
    {...resource, reference: {...resource.reference, id: "a".repeat(201)}}, {...resource, reference: {...resource.reference, label: "private"}}]) {
    assert.throws(() => readHeadlessSystemDesignResource(bad));
  }
});
