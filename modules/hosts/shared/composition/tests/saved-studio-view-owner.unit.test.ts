import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import test from "node:test";
import {createInMemoryStructuredDocumentStore, type StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createStructuredAssetStudioAssetDraftRepository} from "../../../../adapters/persistence/asset-studio";
import {createAssetImplementationArtifactAdapter} from "../../../../adapters/storage/asset-implementation";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {normalizeAssetStudioAssetDraftRecord} from "../../../../contracts/asset-studio";
import {ASSET_IMPLEMENTATION_BACKING_RESOURCE_MEDIA_TYPE, describeAssetImplementationBackingResourceFiles} from "../../../../contracts/asset-implementation";
import {composeAssetSavedStudioView} from "../composeAssetSavedStudioView";

async function contents(store: StructuredDocumentStore) {
  return Promise.all((await store.listNamespaces()).map(async namespace => [namespace, await store.listDocuments(namespace)]));
}

async function fixture() {
  const documents = createInMemoryStructuredDocumentStore(), organizationId = createOrganizationId("studio.saved-view.fixture"),
    partition = documents.forOrganization(organizationId), workspaceId = createWorkspaceId("workspace.saved-studio");
  const bytes = new Map<string, Uint8Array>(); let writes = 0;
  const artifacts = createAssetImplementationArtifactAdapter({
    async storeArtifact(request: any) {
      writes++; bytes.set(request.descriptor.key, Uint8Array.from(request.content));
      return {ok: true, value: {descriptor: request.descriptor}};
    },
    async retrieveArtifact(request: any) {
      const content = bytes.get(request.key); if (!content) return {ok: false, error: {code: "not-found", message: "Absent"}};
      return {ok: true, value: {content, descriptor: {key: request.key, mediaType: "application/octet-stream", sizeBytes: content.byteLength,
        checksum: {algorithm: "sha256", value: createHash("sha256").update(content).digest("hex")}}}};
    },
  } as any);
  const bundle = {formatVersion: "1.0" as const, files: [{path: "backend/sales.ts", role: "backend-logic" as const,
    mediaType: "text/typescript", content: "export const sales = 'January';"}]};
  const artifact = await artifacts.putImmutable({workspaceId, kind: "source", mediaType: ASSET_IMPLEMENTATION_BACKING_RESOURCE_MEDIA_TYPE, content: JSON.stringify(bundle)});
  const at = "2026-12-01T00:00:00.000Z";
  const record = normalizeAssetStudioAssetDraftRecord({workspaceId, draftId: "studio-draft.saved-host", status: "draft", revision: 1,
    definitionRef: {kind: "asset-definition-version", id: "asset.sales", version: "1.0.0"}, implementationDraftId: "implementation-draft.sales",
    semanticDefinition: {assetType: "tool", assetFamily: "behavioral", displayName: "Saved sales report", description: "Saved report source.", defaultConfiguration: {month: "January"}},
    source: {artifact, files: describeAssetImplementationBackingResourceFiles(bundle), totalCharacters: bundle.files[0].content.length},
    provenance: {kind: "studio-from-scratch", createdAt: at, createdBy: "fixture.author"}, createdAt: at, updatedAt: at, createdBy: "fixture.author"} as never);
  await createStructuredAssetStudioAssetDraftRepository(partition).create(record);
  const options = {documents, organizationId, artifacts, workspaceAccess: {async authorize() {}}};
  return {documents, partition, organizationId, workspaceId, bytes, record, options, writes: () => writes,
    query: {workspaceId, draftId: record.draftId}};
}

test("the original partition and verified artifact adapters open Studio without mutable Assets composition", async () => {
  const f = await fixture(), before = await contents(f.partition), writes = f.writes(); let policies = 0;
  const reader = composeAssetSavedStudioView({...f.options, workspaceAccess: {async authorize(workspaceId, operation, scope) {
    assert.equal(workspaceId, f.workspaceId); assert.equal(operation, "asset-studio.asset-draft.read"); assert.equal(scope, "asset:read"); policies++;
  }}});
  const result = await reader.execute(f.query); assert.equal(result.ok, true); if (!result.ok) return;
  assert.equal(result.value.record.semanticDefinition.displayName, "Saved sales report");
  assert.deepEqual(result.value.record.semanticDefinition.defaultConfiguration, {month: "January"});
  assert.equal(result.value.resources[0].content, "export const sales = 'January';");
  assert.equal(result.value.record.status, "draft"); assert.ok(policies > 1);
  assert.deepEqual(await contents(f.partition), before); assert.equal(f.writes(), writes);
  const other = await composeAssetSavedStudioView({...f.options, organizationId: createOrganizationId("studio.other")}).execute(f.query);
  assert.equal(other.ok, false);
  const foreign = await reader.execute({...f.query, workspaceId: createWorkspaceId("workspace.other")}); assert.equal(foreign.ok, false);
  assert.throws(() => composeAssetSavedStudioView({...f.options, documents: f.partition}));
  assert.deepEqual(await contents(f.partition), before); assert.equal(f.writes(), writes);
});

test("real immutable artifact corruption denies a Studio view without replacing records or exposing details", async () => {
  const f = await fixture(), before = await contents(f.partition), writes = f.writes();
  for (const key of f.bytes.keys()) f.bytes.set(key, new TextEncoder().encode("Synthetic private corrupted bytes"));
  const result = await composeAssetSavedStudioView(f.options).execute(f.query); assert.equal(result.ok, false);
  assert.ok(!JSON.stringify(result).includes("Synthetic private")); assert.deepEqual(await contents(f.partition), before); assert.equal(f.writes(), writes);
});

test("the saved Studio owner preserves original policy denials", async () => {
  const f = await fixture(), before = await contents(f.partition);
  const result = await composeAssetSavedStudioView({...f.options, workspaceAccess: {async authorize() {throw new Error("Synthetic private policy reason");}}}).execute(f.query);
  assert.equal(result.ok, false); assert.ok(!JSON.stringify(result).includes("Synthetic private")); assert.deepEqual(await contents(f.partition), before);
});
