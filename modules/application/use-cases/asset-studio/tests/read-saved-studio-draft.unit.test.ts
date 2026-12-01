import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import test from "node:test";
import {ASSET_IMPLEMENTATION_BACKING_RESOURCE_MEDIA_TYPE, describeAssetImplementationBackingResourceFiles} from "../../../../contracts/asset-implementation";
import {normalizeAssetStudioAssetDraftRecord, type ReadAssetStudioAssetDraftQuery} from "../../../../contracts/asset-studio";
import type {AssetImplementationArtifactPort} from "../../../ports/asset-implementation";
import {AssetStudioAssetDraftWorkflowUseCase, ReadSavedStudioDraftUseCase} from "..";

function fixture() {
  const bundle = {formatVersion: "1.0" as const, files: [{path: "backend/report.ts", role: "backend-logic" as const,
    mediaType: "text/typescript", content: "export const report = 'saved';"}]};
  const bytes = new TextEncoder().encode(JSON.stringify(bundle)), at = "2026-12-01T00:00:00.000Z";
  const record = structuredClone(normalizeAssetStudioAssetDraftRecord({workspaceId: "workspace.saved-studio", draftId: "studio-draft.saved",
    definitionRef: {kind: "asset-definition-version", id: "asset.saved-report", version: "1.0.0"},
    semanticDefinition: {assetType: "tool", assetFamily: "behavioral", displayName: "Saved report", description: "A saved reporting tool.", defaultConfiguration: {month: "January"}},
    implementationDraftId: "implementation-draft.saved", status: "draft", revision: 1,
    source: {artifact: {artifactId: "artifact.saved", kind: "source", mediaType: ASSET_IMPLEMENTATION_BACKING_RESOURCE_MEDIA_TYPE,
      digest: `sha256:${createHash("sha256").update(bytes).digest("hex")}`, sizeBytes: bytes.byteLength},
      files: describeAssetImplementationBackingResourceFiles(bundle), totalCharacters: bundle.files[0].content.length},
    provenance: {kind: "studio-from-scratch", createdAt: at, createdBy: "fixture.author"}, createdAt: at, updatedAt: at, createdBy: "fixture.author"} as never));
  const query = {workspaceId: record.workspaceId, draftId: record.draftId};
  const observed = {reads: 0, artifacts: 0, authorizations: 0};
  const dependencies = {workspaceAccess: {async authorize(workspaceId: string, operation: string, scope: string) {
    assert.equal(workspaceId, query.workspaceId); assert.equal(operation, "asset-studio.asset-draft.read"); assert.equal(scope, "asset:read"); observed.authorizations++;
  }}, drafts: {async read() {observed.reads++; return record;}}, artifacts: {async readVerified() {observed.artifacts++; return bytes;}} as Pick<AssetImplementationArtifactPort, "readVerified">};
  return {bundle, bytes, record, query, observed, dependencies, reader: new ReadSavedStudioDraftUseCase(dependencies)};
}

test("the saved Studio owner restores original fields/source and rechecks the saved record without a writer", async () => {
  const f = fixture(), before = JSON.stringify(f.record), result = await f.reader.execute(f.query);
  assert.equal(result.ok, true); if (!result.ok) return;
  assert.equal(result.value.record.semanticDefinition.displayName, "Saved report");
  assert.deepEqual(result.value.record.semanticDefinition.defaultConfiguration, {month: "January"});
  assert.deepEqual(result.value.resources, f.bundle.files); assert.equal(result.value.record.status, "draft");
  assert.equal(f.observed.reads, 2); assert.equal(f.observed.artifacts, 1); assert.ok(f.observed.authorizations > 1);
  assert.equal(JSON.stringify(f.record), before); assert.notEqual(result.value.record, f.record);
});

for (const fault of ["workspace", "draft", "revision-during-bytes", "record-during-bytes", "artifact-error", "malformed-json", "resource-descriptor", "replaced-owner"] as const) {
  test(`saved Studio read refuses ${fault} with a fixed private-safe failure`, async () => {
    const f = fixture();
    if (fault === "workspace") (f.record as any).workspaceId = "workspace.foreign";
    if (fault === "draft") (f.record as any).draftId = "studio-draft.foreign";
    if (fault === "resource-descriptor") (f.record.source as any).totalCharacters++;
    const originalRead = f.dependencies.artifacts.readVerified;
    f.dependencies.artifacts.readVerified = async <T>() => {
      if (fault === "artifact-error") throw new Error("Synthetic private artifact detail");
      if (fault === "malformed-json") return new TextEncoder().encode("{invalid") as T;
      if (fault === "revision-during-bytes") (f.record as any).revision++;
      if (fault === "record-during-bytes") (f.record.semanticDefinition as any).displayName = "Changed at same revision";
      if (fault === "replaced-owner") f.dependencies.drafts.read = async () => {throw new Error("Replacement must not run");};
      return originalRead.call(f.dependencies.artifacts, f.query.workspaceId, f.record.source.artifact) as Promise<T>;
    };
    const result = await f.reader.execute(f.query);
    assert.deepEqual(result, {ok: false, error: {code: "asset-studio.asset-draft.unavailable", message: "Studio asset draft resources could not be verified."}});
  });
}

for (const afterArtifact of [false, true]) test(`saved Studio read rechecks authorization ${afterArtifact ? "after" : "before"} bytes`, async () => {
  const f = fixture();
  f.dependencies.workspaceAccess.authorize = async () => {
    if (++f.observed.authorizations === (afterArtifact ? 3 : 2)) throw new Error("Synthetic private policy detail");
  };
  const result = await f.reader.execute(f.query); assert.equal(result.ok, false);
  assert.equal(f.observed.artifacts, afterArtifact ? 1 : 0); assert.ok(!JSON.stringify(result).includes("Synthetic private"));
});

test("saved Studio capture rejects active or extra query fields before any original port", async () => {
  for (const active of [false, true]) {
    const f = fixture(); let getters = 0;
    const query = active ? Object.defineProperty({...f.query}, "draftId", {enumerable: true, get() {getters++; return f.query.draftId;}}) : {...f.query, publish: true};
    assert.equal((await f.reader.execute(query as ReadAssetStudioAssetDraftQuery)).ok, false);
    assert.equal(getters, 0); assert.deepEqual(f.observed, {reads: 0, artifacts: 0, authorizations: 0});
  }
});

test("saved Studio absence keeps the original not-found response and performs no artifact read", async () => {
  const f = fixture(); f.dependencies.drafts.read = async () => undefined as never;
  assert.deepEqual(await f.reader.execute(f.query), {ok: false, error: {code: "asset-studio.asset-draft.not-found", message: "Studio asset draft was not found."}});
  assert.equal(f.observed.artifacts, 0);
});

test("the original workflow keeps malformed capture failures inside its established result envelope", async () => {
  const f = fixture(), workflow = new AssetStudioAssetDraftWorkflowUseCase(f.dependencies as never);
  const throwing = Object.defineProperty({...f.query}, "draftId", {get() {throw new Error("Synthetic private getter");}});
  for (const query of [null, undefined, throwing]) {
    assert.deepEqual(await workflow.read(query as never), {ok: false, error: {code: "asset-studio.asset-draft.unavailable", message: "Studio asset draft resources could not be verified."}});
  }
  assert.deepEqual(f.observed, {reads: 0, artifacts: 0, authorizations: 0});
});

test("missing saved records do not bypass policy withdrawal during the repository wait", async () => {
  const f = fixture(); let revoked = false;
  f.dependencies.workspaceAccess.authorize = async () => {if (revoked) throw new Error("Synthetic private revocation");};
  f.dependencies.drafts.read = async () => {f.observed.reads++; revoked = true; return undefined as never;};
  assert.deepEqual(await f.reader.execute(f.query), {ok: false, error: {code: "asset-studio.asset-draft.unavailable", message: "Studio asset draft resources could not be verified."}});
  assert.equal(f.observed.reads, 1); assert.equal(f.observed.artifacts, 0);
});
