import assert from "node:assert/strict";
import { test } from "node:test";
import {
  HEADLESS_CONTRACT_VERSION,
  HEADLESS_READ_OPERATIONS,
  isHeadlessHostIncarnationId,
  parseHeadlessReadRequest,
  parseHeadlessChangeCursor,
  readHeadlessWorkspaceStatusValue,
} from "../index";

const host = "914adbca-10b9-4033-85af-7ba9011180a1";
const previousHost = "b78003cb-a4c0-4982-886b-c219c511b3f2";
assert.ok(isHeadlessHostIncarnationId(host));
const version = HEADLESS_CONTRACT_VERSION;
const scope = { hostIncarnationId: host, workspaceId: "workspace-1" };
const target = { ...scope, systemId: "system-1" };
const invalid = { ok: false, code: "headless.invalid-request" };
const stale = { ok: false, code: "headless.host-changed" };
const cursor = { hostIncarnationId: host, sequence: 0, scopeTag: "b".repeat(64) };

test("workspace status accepts an exact target and releases only the matching active workspace", () => {
  const request = {version, operation: "workspaces.status", input: scope};
  const parsed = parseHeadlessReadRequest(request, host);
  assert.ok(parsed.ok && parsed.request.operation === "workspaces.status");
  const result = {...scope, status: "active"};
  assert.deepEqual(readHeadlessWorkspaceStatusValue(result, parsed.request.input), result);
  assert.deepEqual(parseHeadlessReadRequest({...request, input: {...scope, extra: true}}, host), invalid);
  assert.deepEqual(parseHeadlessReadRequest({...request, input: {...scope, workspaceId: "secret-fixture"}}, host), invalid);
  assert.deepEqual(parseHeadlessReadRequest({...request, input: {...scope, hostIncarnationId: previousHost}}, host), stale);
  for (const raw of [{...result, hostIncarnationId: previousHost}, {...result, workspaceId: "other-workspace"},
    {...result, status: "archived"}, {...result, displayName: "Fixture"}, {...scope}]) {
    assert.equal(readHeadlessWorkspaceStatusValue(raw, parsed.request.input), undefined);
  }
});

test("accepts only the declared finite read inputs and returns a detached request", () => {
  const inputs = {
    "host.describe": {},
    "workspaces.list": { hostIncarnationId: host },
    "workspaces.status": scope,
    "settings.readiness": scope,
    "systems.list": scope,
    "systems.read": target,
    "systems.prepare-build": {...target, baseRecordRevision: 1, baseRevisionId: "revision.1", idempotencyKey: host},
    "systems.prepare-release": {...target, revisionId: "revision.1", buildId: "build.1", buildRevision: 1,
      lockDigest: "sha256:" + "a".repeat(64), idempotencyKey: host},
    "systems.compare-releases": {...scope, leftReleaseId: "release.first", rightReleaseId: "release.second"},
    "systems.read-lifecycle": {...scope, releaseId: "release.first"},
    "systems.prepare-operation": {...scope, releaseId: "release.first", action: "install", expectedRevision: "not-installed", idempotencyKey: host},
    "systems.lifecycle-inputs": {...scope, selection: {kind: "system", systemId: "system-1", revisionId: "revision.1"}},
    "systems.prepare-design-change": {...target, baseRecordRevision: 1, baseRevisionId: "revision.1", idempotencyKey: "ead89561-66c4-4f8a-91f6-c5763c39e8b5",
      edits: [{kind: "remove", instanceId: "node.example"}]},
    "templates.list": scope,
    "systems.snapshot": scope,
    "systems.changes": { ...scope, cursor },
    "workflows.list": { ...scope, sourceKind: "reviewed-execution-plan" },
    "workflows.prepare": { ...scope, profileId: "workflow.1", source: {
      kind: "approved-release", sourceId: "release.1", sourceDigest: "sha256:" + "a".repeat(64),
    } },
    "conversation-tasks.read": { ...scope, sessionId: "session.1", turnId: "turn.1" },
    "plan.capabilities": scope,
    "models.inventory": {...scope, limit: 2, cursor: "model.record-1"},
    "models.record": {...scope, modelRecordId: "model.record-1"},
    "assets.list": {...scope, limit: 2, searchText: "form"},
    "assets.read": {...scope, definitionRef: {kind: "asset-definition-version", id: "builtin.form.field", version: "3.0.0"}},
    "assets.preview-composition": {...scope, selection: {kind: "candidate", candidate: {profile: "workflow", nodes: [], roots: [], placements: [], bindings: []}}},
    "assets.plan-inputs": {...scope, selection: {kind: "plans", limit: 2}},
    "assets.prepare-plan-change": {...scope, idempotencyKey: "2bf65111-160a-4ab6-93f2-d7f4c8c83277",
      change: {kind: "create", name: "Synthetic plan"}},
    "assets.draft-inputs": {...scope, selection: {kind: "studio-drafts", limit: 2}},
    "assets.inspect-trust": {...scope, selection: {kind: "packages", limit: 2}},
    "assets.prepare-draft-transition": {...scope, idempotencyKey: "2bf65111-160a-4ab6-93f2-d7f4c8c83277",
      change: {kind: "review-studio", draftId: "studio.synthetic", expectedRevision: 1}},
    "assets.prepare-draft-change": {...scope, idempotencyKey: "2bf65111-160a-4ab6-93f2-d7f4c8c83277",
      change: {kind: "create-studio", definitionRef: {kind: "asset-definition-version", id: "example.draft", version: "1.0.0"},
        semanticDefinition: {assetType: "tool", assetFamily: "behavioral", displayName: "Synthetic draft", description: "Prepare a report"}}},
    "models.preview-training-inputs": {...scope, model: {modelRecordId: "model.synthetic", updatedAt: "2026-11-21T00:00:00.000Z"},
      dataset: {datasetId: "dataset.synthetic", versionId: "version.synthetic", versionDigest: "sha256:" + "a".repeat(64)}},
    "models.preview-source": {...scope, modelId: "Qwen/synthetic-model", revision: "a".repeat(40)},
    "models.task": {...scope, selection: {kind: "task", taskId: host}},
    "models.training-task": {...scope, selection: {kind: "task", taskId: host}},
    "models.review-training": {...scope, selection: {kind: "plan-step", fingerprint: "a".repeat(64), step: 1}},
    "models.review-download": {...scope, selection: {kind: "plan-step", fingerprint: "a".repeat(64), step: 1}},
    "context.models": scope,
    "context.task": {...scope, selection: {kind: "task", taskId: host}},
    "context.saved": {...scope, contextId: host},
    "context.preview-query": {...scope, reference: {workspaceId: scope.workspaceId, contextId: host, taskId: host,
      kind: "rag-database", artifactDigest: "sha256:" + "a".repeat(64)}, query: "Synthetic question", maximumResults: 5, embeddingDevice: "cpu"},
    "context.preview-rebuild": {...scope, reference: {workspaceId: scope.workspaceId, contextId: host, taskId: host,
      kind: "markdown-context-pack", artifactDigest: "sha256:" + "a".repeat(64)}},
    "context.preview-generation": {...scope, name: "Synthetic context", sources: [{kind: "ingestion-file", taskId: "task.synthetic", fileId: "file.synthetic", taskRevision: 1}],
      settings: {kind: "markdown-context-pack", cleaningPreset: "standard", chunkCharacters: 500, overlapCharacters: 50, maximumChunks: 100, textFields: ["text"]}},
    "data.ingestion-status": { ...scope, taskId: "intake.fixture" },
    "data.dataset-task-status": {...scope, selection: {kind: "task", taskId: "914adbca-10b9-4033-85af-7ba9011180a1"}},
    "data.dataset-task-review": {...scope, selection: {kind: "plan-step", fingerprint: "a".repeat(64), step: 1}},
    "data.dataset-versions": {...scope, datasetId: "dataset.fixture", versionIds: ["version.001"]},
    "data.compare-dataset-versions": {...scope, fromVersionId: "version.first", toVersionId: "version.second"},
    "data.preview-dataset-preparation": {...scope,
      sources: [{taskId: "task.synthetic", fileId: "file.synthetic", taskRevision: 1}],
      recipe: {kind: "provided-instruction-rows-v1", inputColumn: "question", outputColumn: "answer"},
      split: {trainRatio: 0.8, validationRatio: 0.1, testRatio: 0.1, seed: 42}, qualityPreset: "recommended"},
  };
  const recognized = [...HEADLESS_READ_OPERATIONS, "settings.readiness"] as const;
  assert.deepEqual([...recognized].sort(), Object.keys(inputs).sort());
  for (const operation of recognized) {
    const original = { version, operation, input: { ...inputs[operation] } };
    const result = parseHeadlessReadRequest(original, host);
    assert.deepEqual(result, { ok: true, request: original });
    if (result.ok) {
      assert.notStrictEqual(result.request, original);
      assert.notStrictEqual(result.request.input, original.input);
    }
  }
});

test("Data status uses exact opaque task IDs and rejects payload or authority extensions", () => {
  const input = { ...scope, taskId: "intake.fixture" };
  for (const invalidInput of [ { ...input, taskId: "intake.fixture " }, { ...input, taskId: "../private" },
    { ...input, taskId: "https://example.invalid/source" }, { ...input, path: "private.txt" },
    { ...input, token: "synthetic" }, { ...input, organizationId: "other" } ]) {
    assert.deepEqual(parseHeadlessReadRequest({version, operation: "data.ingestion-status", input: invalidInput}, host), invalid);
  }
  assert.deepEqual(parseHeadlessReadRequest({version, operation: "data.ingestion-status",
    input: {...input, hostIncarnationId: previousHost}}, host), stale);
});

test("detaches cursors and rejects extra authority data or malformed sequences", () => {
  const parsed = parseHeadlessChangeCursor(cursor);
  assert.deepEqual(parsed, cursor);
  assert.notStrictEqual(parsed, cursor);
  for (const invalidCursor of [
    { ...cursor, workspaceId: "another" }, { ...cursor, sequence: -1 }, { ...cursor, sequence: Number.MAX_SAFE_INTEGER + 1 },
    { ...cursor, scopeTag: cursor.scopeTag + "\n" }, { ...cursor, scopeTag: "not-a-tag" },
    { ...cursor, get sequence() { return assert.fail("Getter should not run"); } },
  ]) {
    assert.deepEqual(parseHeadlessReadRequest({
      version, operation: "systems.changes", input: { ...scope, cursor: invalidCursor },
    }, host), invalid);
  }
});

test("denies capability expansion, identity spoofing and incomplete resource targets", () => {
  const envelope = { version, operation: "systems.read", input: target };
  assert.deepEqual(parseHeadlessReadRequest({ ...envelope, principalId: "local" }, host), invalid);
  for (const extra of ["organizationId", "principalId", "clientId", "token", "uiLeaseId", "activeWorkspace"]) {
    assert.deepEqual(parseHeadlessReadRequest({ ...envelope, input: { ...target, [extra]: "value" } }, host), invalid);
  }
  for (const input of [scope, {}, [], null, { ...target, workspaceId: "." }, { ...target, systemId: ["system-1"] },
    { ...target, systemId: "x".repeat(97) }]) {
    assert.deepEqual(parseHeadlessReadRequest({ ...envelope, input }, host), invalid);
  }
  assert.deepEqual(parseHeadlessReadRequest({ ...envelope, version: "later-version" }, host), {
    ok: false, code: "headless.unsupported-version",
  });
  for (const operation of ["systems.run", "systems.publish", "tasks.cancel", "ui.accept", "http.execute", "shell", "toString"]) {
    assert.deepEqual(parseHeadlessReadRequest({ ...envelope, operation }, host), {
      ok: false, code: "headless.unsupported-operation",
    });
  }
});

test("requires the exact current host and returns only fixed error codes", () => {
  assert.deepEqual(parseHeadlessReadRequest({
    version, operation: "templates.list", input: { ...scope, hostIncarnationId: previousHost },
  }, host), stale);
  for (const hostIncarnationId of ["", host.toUpperCase(), host + "\n", "4b6ca55e-6a24-1230-b9e9-09a51141e35a"]) {
    assert.deepEqual(parseHeadlessReadRequest({
      version, operation: "workspaces.list", input: { hostIncarnationId },
    }, host), invalid);
  }
  assert.deepEqual(parseHeadlessReadRequest({ version, operation: "host.describe", input: scope }, host), invalid);
});

test("rejects non-data records without evaluating properties or reflecting values", () => {
  let read = false;
  const input = {
    ...target,
    get systemId() { read = true; return "system-1"; },
  };
  const envelope = { version, operation: "systems.read", input };
  assert.deepEqual(parseHeadlessReadRequest(envelope, host), invalid);
  assert.equal(read, false);
  assert.deepEqual(parseHeadlessReadRequest({ ...envelope, input: Object.create(target) }, host), invalid);
  const extra = { ...target, [Symbol("hidden")]: true };
  assert.deepEqual(parseHeadlessReadRequest({ ...envelope, input: extra }, host), invalid);
  const revoked = Proxy.revocable(target, {});
  revoked.revoke();
  assert.deepEqual(parseHeadlessReadRequest({ ...envelope, input: revoked.proxy }, host), invalid);
});
