import assert from "node:assert/strict";
import test from "node:test";
import {createWorkspaceId} from "../../workspace";
import type {HeadlessHostIncarnationId} from "../headless-protocol";
import {headlessAssetWindowReadRequest, readHeadlessAssetWindowPrepared, readHeadlessAssetWindowTarget} from "../headless-asset-window";

const host = "a19268c1-5938-4fb0-a61f-9c38c9824d64" as HeadlessHostIncarnationId;
const workspaceId = createWorkspaceId("window.assets"), at = "2026-12-01T00:00:00.000Z";
const ref = {kind: "asset-definition-version", id: "asset.report", version: "1.0.0"};
const targets = [
  {kind: "catalog", definitionRef: ref}, {kind: "user-library", definitionRef: ref},
  {kind: "studio-draft", draftId: "studio.report", expectedRevision: 2},
  {kind: "derived-draft", customizationId: "customization.report", expectedRevision: 3},
  ...["composition-plan", "setup", "validation"].map(kind => ({kind, planId: "plan.report", planUpdatedAt: at})),
];
function result(raw: unknown) {
  const target = readHeadlessAssetWindowTarget(raw), request = headlessAssetWindowReadRequest(target, host, workspaceId);
  const readonly = {workspaceId, effects: "none", executionReadiness: "not-checked"};
  let value: unknown;
  if (target.kind === "catalog" || target.kind === "user-library") value = {workspaceId, asset: {definitionRef: ref,
    assetType: "ui-component", assetFamily: "structural", displayName: "Report", lifecycleStatus: "published",
    source: {effectiveSourceKind: "user-library-linked"}, ports: [], requirements: [], dependencies: [], slots: []},
    availability: "workspace-effective", executionReadiness: "not-checked", detailScope: "planning-summary", configurationValues: "not-included"};
  else if (target.kind === "studio-draft" || target.kind === "derived-draft") value = {...readonly, kind: target.kind,
    draft: {workspaceId, ...(target.kind === "studio-draft" ? {kind: "studio", draftId: target.draftId} : {kind: "derived", customizationId: target.customizationId}),
      definitionRef: ref, revision: target.expectedRevision, updatedAt: at, draftStatus: "draft"}};
  else if (target.kind === "composition-plan") value = {...readonly, kind: "plan", plan: {workspaceId, planId: target.planId,
    updatedAt: at, planStatus: "draft", executionReadiness: "not-checked", nodes: [{nodeId: "node.report", projectionId: "projection.report", role: "output"}], relationships: []}};
  else if (target.kind === "setup" || target.kind === "validation") value = {...readonly, kind: "saved-plan", sourcePlan: {planId: target.planId, updatedAt: at, status: "draft"},
    planningStatus: "valid", planningReadiness: "planning-valid", nodes: [{nodeId: "node.report", assetRef: ref, status: "ready-for-planning"}], issues: [], substitutions: []};
  else assert.fail("Missing fixture target.");
  return {ok: true, operation: request.operation, value};
}

test("seven exact Asset display targets map only to existing original point reads", () => {
  const operations = ["assets.read", "assets.read", "assets.draft-inputs", "assets.draft-inputs", "assets.plan-inputs", "assets.preview-composition", "assets.preview-composition"];
  for (const [index, target] of targets.entries()) {
    assert.deepEqual(readHeadlessAssetWindowTarget(target), target);
    const request = headlessAssetWindowReadRequest(target, host, workspaceId);
    assert.equal(request.operation, operations[index]);
    assert.equal(request.input.workspaceId, workspaceId);
    assert.doesNotMatch(JSON.stringify(request), /change|transition|create|validate-plan|approved|sourceFingerprint/);
  }
  const raw = structuredClone({kind: "catalog", definitionRef: ref});
  const selected = readHeadlessAssetWindowTarget(raw); raw.definitionRef.version = "2.0.0";
  assert.ok("definitionRef" in selected); assert.equal(selected.definitionRef.version, "1.0.0");
});

test("unknown, private, ambiguous, unversioned and noncanonical targets refuse", () => {
  const bad = [{kind: "unknown"}, {...targets[0], approved: true}, {...targets[0], draftId: "studio.report"},
    {kind: "catalog", definitionRef: {kind: "asset-definition", id: "asset.report"}},
    {kind: "catalog", definitionRef: {...ref, version: "../private"}},
    {kind: "catalog", definitionRef: {...ref, localPath: "private"}},
    ...[0, -1, 1.5, NaN, "2", Number.MAX_SAFE_INTEGER + 1].map(expectedRevision => ({...targets[2], expectedRevision})),
    {...targets[2], draftId: " ../private "}, {...targets[3], customizationId: ""},
    ...["2026-12-01", "2026-02-31T00:00:00.000Z", at.replace("Z", "+00:00")].map(planUpdatedAt => ({...targets[4], planUpdatedAt})),
    {...targets[4], planId: "../private"}, {...targets[4], executionReadiness: "ready"},
  ];
  for (const value of bad) assert.throws(() => readHeadlessAssetWindowTarget(value), JSON.stringify(value));
  assert.throws(() => headlessAssetWindowReadRequest(targets[0], "wrong" as HeadlessHostIncarnationId, workspaceId));
  assert.throws(() => headlessAssetWindowReadRequest(targets[0], host, "../private" as never));
  let reads = 0;
  const active = Object.defineProperty({}, "kind", {enumerable: true, get() {reads++; return "catalog";}});
  assert.throws(() => readHeadlessAssetWindowTarget(active)); assert.equal(reads, 0);
});

test("prepared original replies preserve full bounded planning DTOs without readiness claims", () => {
  for (const target of targets) {
    const reply = result(target), prepared = readHeadlessAssetWindowPrepared(reply, target, host, workspaceId);
    assert.deepEqual(prepared.target, target); assert.deepEqual(prepared.record, reply.value);
    assert.equal(prepared.effects, "none"); assert.equal(prepared.executionReadiness, "not-checked");
    assert.equal(prepared.workspaceId, workspaceId);
    assert.notEqual(prepared.record, reply.value);
  }
});

test("wrong operation, workspace, exact identity, revision and timestamp never prepare a view", () => {
  for (const target of targets) {
    const reply = result(target);
    for (const wrong of [{...reply, operation: "assets.list"}, {...reply, ok: false}, {...reply, path: "private"},
      {...reply, value: {...reply.value as object, workspaceId: "foreign-workspace"}},
      {...reply, value: {...reply.value as object, rawSource: "private source"}}])
      assert.throws(() => readHeadlessAssetWindowPrepared(wrong, target, host, workspaceId));
    const selected = readHeadlessAssetWindowTarget(target);
    const stale = "expectedRevision" in selected ? {...selected, expectedRevision: selected.expectedRevision + 1}
      : "planUpdatedAt" in selected ? {...selected, planUpdatedAt: "2026-11-30T00:00:00.000Z"}
        : {...selected, definitionRef: {...selected.definitionRef, version: "2.0.0"}};
    assert.throws(() => readHeadlessAssetWindowPrepared(reply, stale, host, workspaceId));
  }
});

test("User Library display requires an actual original linked or copied source", () => {
  const reply = result(targets[1]) as {ok: boolean; operation: string; value: {asset: {source: {effectiveSourceKind: string}}}};
  for (const kind of ["workspace-local", "system-activated", "workspace-imported"]) {
    reply.value.asset.source.effectiveSourceKind = kind;
    assert.throws(() => readHeadlessAssetWindowPrepared(reply, targets[1], host, workspaceId));
    assert.equal(readHeadlessAssetWindowPrepared(reply, targets[0], host, workspaceId).kind, "definition");
  }
});
