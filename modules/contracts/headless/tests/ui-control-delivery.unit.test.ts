import assert from "node:assert/strict";
import { test } from "node:test";
import { readUiPresentationIntent, readUiPresentationDelivery, readUiPresentationContext, viewForUiPresentationIntent } from "..";
import {captureUiPresentationLeaseBinding, readUiControlLeaseTarget, readUiAssetWindowContentsRequest, readUiSystemWindowContentsRequest} from "..";

for (const [label, read] of [["Asset", readUiAssetWindowContentsRequest], ["System", readUiSystemWindowContentsRequest]] as const)
test(`private ${label} contents requests carry only an exact queue position and lease`, () => {
  const id = (n: number) => `e38b2781-e605-4de3-83e1-${String(n).padStart(12, "0")}`;
  const target = readUiControlLeaseTarget({hostIncarnationId: id(1), windowId: id(2), uiIncarnationId: id(3), workspaceId: "assets",
    requestId: id(4), attemptId: id(5), leaseId: id(6), generation: 1})!;
  const input = {target, sequence: 1, commandId: id(7)}, captured = read(input);
  assert.deepEqual(captured, input); assert.notEqual(captured!.target, target);
  for (const bad of [{...input, assetTarget: {kind: "catalog"}}, {...input, systemId: "system.caller"}, {...input, revisionId: "revision.caller"}, {...input, principalId: "other"},
    {...input, sequence: 0}, {...input, commandId: "bad"}, {target, sequence: 1},
    {...input, target: {...target, generation: 0}}]) assert.equal(read(bad), undefined);
  let getters = 0;
  assert.equal(read(Object.defineProperty({...input}, "sequence", {get() {getters++; return 1;}, enumerable: true})), undefined);
  assert.equal(getters, 0);
});

test("Asset presentation has seven exact saved targets and no private contents or effect claims", () => {
  const definitionRef = {kind: "asset-definition-version", id: "asset.report", version: "1.0.0"};
  const targets = [
    {kind: "catalog", definitionRef}, {kind: "user-library", definitionRef},
    {kind: "studio-draft", draftId: "studio.report", expectedRevision: 2},
    {kind: "derived-draft", customizationId: "customization.report", expectedRevision: 3},
    ...["composition-plan", "setup", "validation"].map(kind => ({kind, planId: "plan.report", planUpdatedAt: "2026-12-01T00:00:00.000Z"})),
  ];
  for (const assetTarget of targets) {
    const raw = {action: "show-asset", assetTarget}, parsed = readUiPresentationIntent(raw);
    assert.deepEqual(parsed, raw); assert.ok(parsed);
    assert.notStrictEqual(parsed, raw); assert.notStrictEqual(parsed.action === "show-asset" && parsed.assetTarget, assetTarget);
    const context = {view: "asset", ready: true, dirtyNavigationBlocked: false, selection: raw};
    assert.equal(viewForUiPresentationIntent(parsed), "asset");
    assert.deepEqual(readUiPresentationContext(context), context);
    assert.equal(readUiPresentationContext({...context, view: "system"}), undefined);
    assert.equal(readUiPresentationContext({...context, ready: false}), undefined);
    for (const extra of [{source: "private"}, {ready: true}, {permission: "edit"}, {url: "https://example.test"}]) {
      assert.equal(readUiPresentationIntent({...raw, ...extra}), undefined);
      assert.equal(readUiPresentationIntent({...raw, assetTarget: {...assetTarget, ...extra}}), undefined);
    }
  }
  let getters = 0;
  for (const assetTarget of [{kind: "studio-draft", draftId: "../draft", expectedRevision: 1},
    {kind: "studio-draft", draftId: "studio.report", expectedRevision: 0},
    {kind: "validation", planId: "plan.report", planUpdatedAt: "yesterday"},
    {kind: "all-assets"}, Object.defineProperty({}, "kind", {enumerable: true, get() {getters++; return "catalog";}})])
    assert.equal(readUiPresentationIntent({action: "show-asset", assetTarget}), undefined);
  assert.equal(getters, 0);
  const raw = {action: "show-asset", assetTarget: {kind: "catalog", definitionRef: {...definitionRef}}};
  const parsed = readUiPresentationIntent(raw); raw.assetTarget.definitionRef.version = "2.0.0";
  assert.ok(parsed?.action === "show-asset" && "definitionRef" in parsed.assetTarget);
  assert.equal(parsed.assetTarget.definitionRef.version, "1.0.0");
});

test("System evidence presentation carries only finite saved source identities and exact report descriptors", () => {
  const source = {systemId: "system.saved", revisionId: "revision.saved"}, sha = `sha256:${"a".repeat(64)}`;
  const targets = [
    {...source, kind: "build", buildId: "build.saved", expectedBuildRevision: 1},
    {...source, kind: "release", releaseId: "release.saved", releaseDigest: sha},
    {...source, kind: "test", buildId: "build.saved", expectedBuildRevision: 1, testTaskId: "e38b2781-e605-4de3-83e1-000000000001",
      evidence: {artifactId: "artifact.saved-report", kind: "evidence", digest: sha, mediaType: "application/vnd.ai-system-builder.reference-test-evidence+json", sizeBytes: 1024}},
  ] as const;
  for (const evidenceTarget of targets) {
    const raw = {action: "show-system-evidence", evidenceTarget}, parsed = readUiPresentationIntent(raw);
    assert.deepEqual(parsed, raw); assert.ok(parsed?.action === "show-system-evidence"); assert.notEqual(parsed.evidenceTarget, evidenceTarget);
    const context = {view: "system-evidence", ready: true, dirtyNavigationBlocked: false, selection: raw};
    assert.equal(viewForUiPresentationIntent(parsed), "system-evidence"); assert.deepEqual(readUiPresentationContext(context), context);
    for (const invalid of [{...raw, source: "PRIVATE source"}, {...raw, evidenceTarget: {...evidenceTarget, report: {status: "completed"}}},
      {...raw, evidenceTarget: {...evidenceTarget, systemId: "../foreign"}}, {...raw, evidenceTarget: {...evidenceTarget, runtime: true}}])
      assert.equal(readUiPresentationIntent(invalid), undefined);
    assert.equal(readUiPresentationContext({...context, view: "system"}), undefined);
  }
  const report = targets[2]!;
  for (const sizeBytes of [0, 65_537]) assert.equal(readUiPresentationIntent({action: "show-system-evidence", evidenceTarget: {...report,
    evidence: {...report.evidence!, sizeBytes}}}), undefined);
});

test("the private resolver binding captures all lease fields and fences mutation and revocation", () => {
  const id = (n: number) => `e38b2781-e605-4de3-83e1-${String(n).padStart(12, "0")}`;
  const raw = readUiControlLeaseTarget({hostIncarnationId: id(1), windowId: id(2), uiIncarnationId: id(3),
    workspaceId: "assets", requestId: id(4), attemptId: id(5), leaseId: id(6), generation: 1})!;
  let live = true;
  const binding = captureUiPresentationLeaseBinding(raw, () => live); assert.ok(binding);
  assert.deepEqual(binding.target, raw); assert.notStrictEqual(binding.target, raw);
  assert.ok(Object.isFrozen(binding.target) && Object.isFrozen(binding));
  live = false; assert.equal(binding.isCurrent(), false);
  assert.equal(captureUiPresentationLeaseBinding(raw, () => false), undefined);
  assert.equal(captureUiPresentationLeaseBinding(raw, () => {throw new Error("private");}), undefined);
  live = true;
  for (const key of Object.keys(raw) as (keyof typeof raw)[]) {
    const changed = {...raw};
    const captured = captureUiPresentationLeaseBinding(changed, () => true); assert.ok(captured);
    Object.assign(changed, {[key]: key === "generation" ? 2 : key === "workspaceId" ? "foreign" : id(20)});
    assert.equal(captured.isCurrent(), false, key);
  }
  const mutable = {...raw};
  const during = captureUiPresentationLeaseBinding(mutable, () => {mutable.generation++; return true;});
  assert.equal(during, undefined, "A predicate cannot change identity while returning true.");
});

test("Model display binds an exact saved record timestamp without private or effect fields", () => {
  const raw = {action: "show-model", modelRecordId: "model.saved", modelUpdatedAt: "2026-11-28T00:00:00.000Z"};
  const parsed = readUiPresentationIntent(raw); assert.deepEqual(parsed, raw); assert.ok(parsed);
  const context = {view: "model", ready: true, dirtyNavigationBlocked: false, selection: raw};
  assert.deepEqual(readUiPresentationContext(context), context);
  assert.equal(readUiPresentationContext({...context, view: "artifact"}), undefined);
  for (const extra of [{localPath: "private/model"}, {load: true}, {principalId: "other"}, {prompt: "private"}])
    assert.equal(readUiPresentationIntent({...raw, ...extra}), undefined);
  for (const modelRecordId of ["../model", "https://example.test/model", "", "model\nother"])
    assert.equal(readUiPresentationIntent({...raw, modelRecordId}), undefined);
  for (const modelUpdatedAt of ["latest", "2026-11-28", "2026-02-30T00:00:00.000Z"])
    assert.equal(readUiPresentationIntent({...raw, modelUpdatedAt}), undefined);
  let getters = 0;
  assert.equal(readUiPresentationIntent(Object.defineProperty({...raw}, "modelRecordId", {enumerable: true, get() {getters++; return raw.modelRecordId;}})), undefined);
  assert.equal(getters, 0);
  raw.modelRecordId = "model.other";
  assert.equal(parsed.action === "show-model" && parsed.modelRecordId, "model.saved");
});

test("Context display copies only exact saved references or accepted-task selectors", () => {
  const reference = {workspaceId: "context-workspace", contextId: "ca353bdd-7793-44c6-8c36-c470be8c537c",
    taskId: "ca353bdd-7793-44c6-8c36-c470be8c537d", kind: "rag-database", artifactDigest: `sha256:${"a".repeat(64)}`};
  for (const intent of [{action: "show-context-artifact", reference}, {action: "show-context-task", taskId: reference.taskId}, {action: "show-context-query", taskId: reference.taskId}]) {
    const parsed = readUiPresentationIntent(intent); assert.ok(parsed); assert.deepEqual(parsed, intent);
    const context = {view: viewForUiPresentationIntent(parsed), ready: true, dirtyNavigationBlocked: false, selection: intent};
    assert.deepEqual(readUiPresentationContext(context), context);
    assert.equal(readUiPresentationContext({...context, view: "artifact"}), undefined);
    for (const extra of [{path: "private/context.zip"}, {query: "private query"}, {principalId: "another"}, {start: true}])
      assert.equal(readUiPresentationIntent({...intent, ...extra}), undefined);
  }
  const parsed = readUiPresentationIntent({action: "show-context-artifact", reference});
  assert.ok(parsed && parsed.action === "show-context-artifact");
  assert.notStrictEqual(parsed.reference, reference); reference.artifactDigest = `sha256:${"b".repeat(64)}`;
  assert.equal(parsed.reference.artifactDigest, `sha256:${"a".repeat(64)}`);
  let reads = 0;
  for (const reference of [{...parsed.reference, contextId: "ordinary-id"}, {...parsed.reference, taskId: "ordinary-task"},
    {...parsed.reference, kind: "dataset"}, {...parsed.reference, artifactDigest: "invalid"}, {...parsed.reference, workspaceId: ""},
    {...parsed.reference, path: "private/context.zip"}, Object.defineProperty({...parsed.reference}, "contextId", {enumerable: true, get() {reads++; return parsed.reference.contextId;}})])
    assert.equal(readUiPresentationIntent({action: "show-context-artifact", reference}), undefined);
  assert.equal(reads, 0);
  assert.equal(readUiPresentationIntent({action: "show-context-task", taskId: "ordinary-task"}), undefined);
  assert.equal(readUiPresentationIntent({action: "show-context-query", taskId: "ordinary-task"}), undefined);
  assert.equal(readUiPresentationContext({view: "context-task", ready: true, dirtyNavigationBlocked: false,
    selection: {action: "show-context-query", taskId: parsed.reference.taskId}}), undefined);
});

test("admits only exact saved resource identifiers to the fixed presentation family", () => {
  assert.deepEqual(readUiPresentationIntent({ action: "show-run", runId: "run.1" }), { action: "show-run", runId: "run.1" });
  assert.deepEqual(readUiPresentationIntent({ action: "open-system", systemId: "system.1", revisionId: "revision.1" }),
    { action: "open-system", systemId: "system.1", revisionId: "revision.1" });
  assert.equal(readUiPresentationIntent({ action: "show-run", runId: "x", artifactId: "y" }), undefined);
  assert.equal(readUiPresentationIntent({ action: "show-run", runId: "a".repeat(161) }), undefined);
  assert.equal(readUiPresentationIntent({ action: "show-artifact", artifactId: "https://example.com" }), undefined);
  assert.equal(readUiPresentationIntent({ action: "show-artifact", artifactId: '"../fixture"' }), undefined);
  assert.deepEqual(readUiPresentationIntent({ action: "show-artifact", artifactId: "uploads/fixture.png" }),
    { action: "show-artifact", artifactId: "uploads/fixture.png" });
  assert.equal(readUiPresentationIntent({ action: "show-artifact", artifactId: "uploads/../fixture.png" }), undefined);
  assert.equal(readUiPresentationIntent({ action: "select-component", systemId: "system.1", revisionId: "r1" }), undefined);
  assert.equal(readUiPresentationIntent({ action: "show-validation", systemId: "system.1", revisionId: "r1", path: "external" }), undefined);
  assert.equal(readUiPresentationIntent({ action: "run-system", systemId: "system.1" }), undefined);
  assert.equal(readUiPresentationIntent(Object.create({ action: "show-run", runId: "run.1" })), undefined);
  assert.equal(readUiPresentationIntent({ action: "show-run", get runId() { throw new Error("no access"); } }), undefined);
  assert.equal(readUiPresentationDelivery({ remainingMs: 100, sequence: 1, commandId: "x" }), undefined);
});

test("Data presentation carries only exact opaque source, immutable version or accepted-task identifiers", () => {
  const intents = [
    {action: "show-data-source", taskId: "source.task", fileId: "source.file", taskRevision: 3},
    {action: "show-dataset-version", datasetId: "dataset.1", versionId: "version.1", versionDigest: `sha256:${"a".repeat(64)}`},
    {action: "show-dataset-task", taskId: "ca353bdd-7793-44c6-8c36-c470be8c537c"},
  ];
  for (const intent of intents) {
    const decoded = readUiPresentationIntent(intent); assert.deepEqual(decoded, intent); assert.ok(decoded);
    const context = {view: viewForUiPresentationIntent(decoded), ready: true, dirtyNavigationBlocked: false, selection: intent};
    assert.deepEqual(readUiPresentationContext(context), context);
    assert.equal(readUiPresentationContext({...context, view: "artifact"}), undefined);
    assert.equal(readUiPresentationContext({...context, ready: false}), undefined);
    for (const extra of [{path: "private/source.csv"}, {rows: []}, {principalId: "other"}, {artifactId: "uploads/x"}])
      assert.equal(readUiPresentationIntent({...intent, ...extra}), undefined);
    assert.equal(readUiPresentationIntent(Object.create(intent)), undefined);
    assert.equal(readUiPresentationIntent(Object.defineProperty({...intent}, "taskId", {get() {throw new Error("Untrusted accessor");}})), undefined);
  }
  for (const taskRevision of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, "3"])
    assert.equal(readUiPresentationIntent({...intents[0], taskRevision}), undefined);
  for (const taskId of ["../task", " task", "a".repeat(129), "https://example.test"])
    assert.equal(readUiPresentationIntent({...intents[0], taskId}), undefined);
  for (const versionDigest of ["a".repeat(64), `sha256:${"A".repeat(64)}`, `sha256:${"a".repeat(63)}`])
    assert.equal(readUiPresentationIntent({...intents[1], versionDigest}), undefined);
  assert.equal(readUiPresentationIntent({...intents[2], taskId: "task.synthetic"}), undefined);
});
