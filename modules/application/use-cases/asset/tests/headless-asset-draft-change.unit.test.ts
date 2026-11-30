import assert from "node:assert/strict";
import test from "node:test";
import {createHash} from "node:crypto";
import {HEADLESS_CONTRACT_VERSION as version, type HeadlessAssetDraftChange, type HeadlessHostIncarnationId} from "../../../../contracts/headless";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import type {AssetDefinition} from "../../../../contracts/asset";
import type {AssetStudioSemanticDefinitionInput} from "../../../../contracts/asset-studio";
import {ASSET_IMPLEMENTATION_BACKING_RESOURCE_MEDIA_TYPE, describeAssetImplementationBackingResourceFiles,
  normalizeAssetImplementationRelease, normalizeSha256Digest} from "../../../../contracts/asset-implementation";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createLocalAssetDefinitionRepositoryAdapter} from "../../../../adapters/persistence/asset";
import {createStructuredAssetImplementationRepository, createStructuredAssetImplementationBackingResourceRepository} from "../../../../adapters/persistence/asset-implementation";
import {createStructuredAssetStudioAssetDraftRepository} from "../../../../adapters/persistence/asset-studio";
import {createStructuredAssetDerivedCustomizationRepository} from "../../../../adapters/persistence/asset-authoring";
import {createStructuredAssetDefinitionPublication} from "../../../../adapters/persistence/asset-publication";
import {createAssetImplementationArtifactAdapter} from "../../../../adapters/storage/asset-implementation";
import type {ArtifactObjectStoragePort} from "../../../ports/storage";
import {AssetDerivedCustomizationTargetCatalogService} from "../../../services/asset";
import {AssetStudioAssetDraftWorkflowUseCase} from "../../asset-studio";
import {AssetDerivedCustomizationWorkflowUseCase} from "../../asset-authoring";
import {PrepareHeadlessAssetDraftChangeUseCase} from "../headless-asset-draft-change.use-case";

const organizationId = createOrganizationId("draft-org"), workspaceId = createWorkspaceId("workspace.drafts");
const host = "a19268c1-5938-4fb0-a61f-9c38c9824d64" as HeadlessHostIncarnationId;
const key = "2bf65111-160a-4ab6-93f2-d7f4c8c83277", at = "2026-11-30T00:00:00.000Z";
const exact = (id: string) => ({kind: "asset-definition-version" as const, id: id as never, version: "1.0.0" as never});
const semantics: AssetStudioSemanticDefinitionInput = {assetType: "tool", assetFamily: "behavioral", displayName: "Summary tool", description: "Create a bounded report from input rows.",
  configurationSchema: {fields: [{fieldId: "maximum", valueKind: "number", label: "Maximum rows"}]}, defaultConfiguration: {maximum: 20},
  ports: [{portId: "rows", direction: "input"}, {portId: "report", direction: "output"}],
  dependencies: [{dependencyId: "source", dependencyKind: "asset", required: true, ref: exact("asset.source")} ]};
function storage() {
  const values = new Map<string, Uint8Array>();
  const port: ArtifactObjectStoragePort = {
    async storeArtifact(request) {
      const key = request.descriptor.key!;
      if (values.has(key)) return {ok: false, error: {code: "conflict", message: "Exists"}};
      const bytes = Uint8Array.from(request.content as Uint8Array); values.set(key, bytes);
      return {ok: true, value: {key, mediaType: request.descriptor.mediaType, sizeBytes: bytes.byteLength}};
    },
    async retrieveArtifact<TContent>(request: Parameters<ArtifactObjectStoragePort["retrieveArtifact"]>[0]) {
      const content = values.get(request.key);
      return content ? {ok: true, value: {descriptor: {key: request.key}, content: Uint8Array.from(content) as unknown as TContent}}
        : {ok: false, error: {code: "not-found", message: "Missing"}};
    },
    async hasArtifact(request) {return {ok: true, value: {exists: values.has(request.key)}};},
    async deleteArtifact() {assert.fail("Preparation cannot delete artifacts");},
  };
  return {port, values};
}
async function fixture() {
  const documents = createInMemoryStructuredDocumentStore().forOrganization(organizationId), bytes = storage();
  const definitions = createLocalAssetDefinitionRepositoryAdapter({documents, rootDir: "."});
  const studio = createStructuredAssetStudioAssetDraftRepository(documents), customizations = createStructuredAssetDerivedCustomizationRepository(documents);
  const implementations = createStructuredAssetImplementationRepository(documents), backingResources = createStructuredAssetImplementationBackingResourceRepository(documents);
  const artifacts = createAssetImplementationArtifactAdapter(bytes.port);
  const publication = createStructuredAssetDefinitionPublication({artifacts, documents, ownerDocuments: documents, definitionScope: "organization"});
  const baseRef = exact("asset.base"), releaseId = "implementation-release.base.1" as never;
  const definition: AssetDefinition = {...semantics, definitionId: baseRef.id, version: baseRef.version, lifecycleStatus: "published", reviewStatus: "approved",
    defaultConfiguration: {maximum: 20, internalNote: "Private base default"}, provenance: {sourceKind: "imported", authorship: "human-authored", createdAt: at, createdBy: "synthetic-import"}};
  await definitions.saveDefinition(definition);
  const bundle = {formatVersion: "1.0" as const, files: [{path: "other/notes.md", role: "other" as const, mediaType: "text/markdown", content: "Private source data"},
    {path: "other/definition.json", role: "other" as const, mediaType: "application/json", content: JSON.stringify(definition)}]};
  const baseArtifact = await artifacts.putImmutable({workspaceId, kind: "source", mediaType: ASSET_IMPLEMENTATION_BACKING_RESOURCE_MEDIA_TYPE, content: JSON.stringify(bundle)});
  await implementations.saveRelease(normalizeAssetImplementationRelease({releaseId, workspaceId, definitionRef: baseRef, version: "1.0.0", status: "published", trustLevel: "workspace-approved",
    facets: [{facetId: "facet.base.logic" as never, kind: "logic", runtimeKind: "declarative-engine", entryKey: "backend.logic", requiredCapabilities: [],
      compatibility: {definitionVersion: "1.0.0", hostApiRange: ">=1.0.0 <2.0.0", deploymentProfiles: ["local-desktop", "campus-server"]}}],
    packageDigest: `sha256:${"a".repeat(64)}`, evidenceArtifacts: [], createdAt: at, publishedAt: at, publishedBy: "synthetic-import"}));
  await backingResources.save({backingResourceId: "implementation-backing.base.1", origin: "admitted-package", releaseId, definitionRef: baseRef, scope: "workspace", workspaceId,
    artifactWorkspaceId: workspaceId, sourceSnapshotId: "source-snapshot.base.1" as never, artifact: baseArtifact, files: describeAssetImplementationBackingResourceFiles(bundle), createdAt: at, createdBy: "synthetic-import"});
  const state = {allowed: true, current: true, reads: 0, policyCalls: 0, permissionCalls: 0, hook: undefined as undefined | ((kind: string) => Promise<void>)};
  const workspaceAccess = {async authorize() {state.permissionCalls++; if (!state.allowed) throw new Error("Denied");}};
  const targets = new AssetDerivedCustomizationTargetCatalogService({workspaceAccess, definitions, implementations, backingResources, artifacts});
  const studioOwner = new AssetStudioAssetDraftWorkflowUseCase({workspaceAccess, definitions, drafts: studio, implementations, artifacts, publication, authoringOrigin: "ai-generated", nextDraftId: () => "studio.existing", now: () => at});
  const createdStudio = await studioOwner.create({workspaceId, definitionRef: exact("asset.studio"), semanticDefinition: {...semantics, defaultConfiguration: {internalNote: "Private saved draft default"}},
    resources: [{path: "other/notes.md", role: "other", mediaType: "text/markdown", content: "Private existing Studio source"}], actorId: "synthetic-author"});
  assert.ok(createdStudio.ok);
  const derivedOwner = new AssetDerivedCustomizationWorkflowUseCase({workspaceAccess, definitions, customizations, targets, implementations, artifacts, publication,
    authoringOrigin: "ai-generated", nextCustomizationId: () => "customization.existing", now: () => at,
    digestText: value => normalizeSha256Digest(`sha256:${createHash("sha256").update(value).digest("hex")}`)});
  const createdDerived = await derivedOwner.create({workspaceId, baseDefinitionRef: baseRef, baseImplementationReleaseId: releaseId, derivedDefinitionRef: exact("asset.derived"),
    semanticPatch: {"display-name": "Team summary"}, sourceChanges: [{operation: "upsert", path: "other/notes.md", role: "other", mediaType: "text/markdown", content: "Private existing overlay"}], actorId: "synthetic-author"});
  assert.equal(createdDerived.kind, "success");
  const dependencies = {organizationId, workspaceAccess, definitions: {async getDefinition(...args: Parameters<typeof definitions.getDefinition>) {
    state.reads++; await state.hook?.("definition"); return definitions.getDefinition(...args);}},
    studio: {async read(...args: Parameters<typeof studio.read>) {state.reads++; await state.hook?.("studio"); return studio.read(...args);}},
    customizations: {async read(...args: Parameters<typeof customizations.read>) {state.reads++; await state.hook?.("derived"); return customizations.read(...args);}},
    targets: {async read(...args: Parameters<typeof targets.read>) {state.reads++; await state.hook?.("target"); return targets.read(...args);}}};
  const authority = {hostIncarnationId: host, clientId: "41a96fc3-d2b8-4414-bd29-00059badc72d", context: {organizationId, principalId: "synthetic-author", workspaceId},
    isCurrent: () => state.current, stillAllowed: async () => {state.policyCalls++; await state.hook?.("policy"); return state.allowed;}};
  const compiler = new PrepareHeadlessAssetDraftChangeUseCase(dependencies);
  const changes: HeadlessAssetDraftChange[] = [{kind: "create-studio", definitionRef: exact("asset.new"), semanticDefinition: semantics},
    {kind: "edit-studio", draftId: "studio.existing" as never, expectedRevision: 1, semanticDefinition: semantics},
    {kind: "create-derived", baseDefinitionRef: baseRef, baseImplementationReleaseId: releaseId, derivedDefinitionRef: exact("asset.new-derived"), semanticPatch: {"display-name": "Team report", ports: semantics.ports}},
    {kind: "edit-derived", customizationId: "customization.existing" as never, expectedRevision: 1, semanticPatch: {"display-name": "Changed report"}}];
  const request = (change: unknown) => ({version, operation: "assets.change-draft", input: {hostIncarnationId: host, workspaceId, idempotencyKey: key, change}});
  state.permissionCalls = 0;
  return {compiler, dependencies, state, authority, changes, request, studio, customizations, definitions, targets, createdStudio, createdDerived, bytes};
}

test("all four intents prepare against original persisted Studio/derived records and real exact-base catalog without effects", async () => {
  const f = await fixture(), before = JSON.stringify(await f.studio.read(workspaceId, "studio.existing" as never)), overlay = JSON.stringify(await f.customizations.read(workspaceId, "customization.existing" as never));
  const artifactsBefore = [...f.bytes.values].map(([key, value]) => [key, Buffer.from(value).toString("hex")]);
  for (const change of f.changes) {
    const result = await f.compiler.execute(f.request(change), f.authority); assert.ok(result.ok, JSON.stringify(result));
    assert.equal(result.prepared.effects, "none"); assert.equal(result.prepared.approval, "required"); assert.equal(result.prepared.executionReadiness, "not-checked");
    assert.match(result.prepared.sourceFingerprint, /^sha256:[a-f0-9]{64}$/); assert.ok(Object.isFrozen(result.prepared.request.input.change));
    assert.doesNotMatch(JSON.stringify(result), /Private|sourceArtifact|baseSourceArtifact|sourceSnapshot|sourceOverlay|createdBy|trustLevel|backingResources/);
    const bound = {...f.request(change), input: {...f.request(change).input, sourceFingerprint: result.prepared.sourceFingerprint}};
    assert.ok((await f.compiler.execute(bound, f.authority)).ok);
    assert.deepEqual(await f.compiler.execute({...bound, input: {...bound.input, sourceFingerprint: "sha256:" + "f".repeat(64)}}, f.authority), {ok: false, code: "headless.stale"});
  }
  assert.equal(JSON.stringify(await f.studio.read(workspaceId, "studio.existing" as never)), before);
  assert.equal(JSON.stringify(await f.customizations.read(workspaceId, "customization.existing" as never)), overlay);
  assert.deepEqual([...f.bytes.values].map(([key, value]) => [key, Buffer.from(value).toString("hex")]), artifactsBefore);
});
test("original missing, closed, revision, exact-definition and base integrity guards remain pending rather than silently replacing data", async () => {
  const f = await fixture();
  assert.deepEqual(await f.compiler.execute(f.request({...f.changes[1], draftId: "studio.missing"}), f.authority), {ok: false, code: "headless.not-found"});
  assert.deepEqual(await f.compiler.execute(f.request({...f.changes[1], expectedRevision: 2}), f.authority), {ok: false, code: "headless.stale"});
  assert.deepEqual(await f.compiler.execute(f.request({...f.changes[0], definitionRef: exact("asset.base")}), f.authority), {ok: false, code: "headless.stale"});
  const saved = await f.studio.read(workspaceId, "studio.existing" as never); assert.ok(saved);
  await f.studio.update({...saved, status: "abandoned", revision: 2}, 1);
  assert.deepEqual(await f.compiler.execute(f.request({...f.changes[1], expectedRevision: 2}), f.authority), {ok: false, code: "headless.stale"});
  const original = f.dependencies.targets.read;
  f.dependencies.targets.read = async (...args) => {const result = await original(...args); return result && {...result, baseSourceSnapshotId: "source-snapshot.changed" as never};};
  assert.deepEqual(await f.compiler.execute(f.request(f.changes[3]), f.authority), {ok: false, code: "headless.stale"});
});
test("record and immutable base drift are detected even when identities, revisions and timestamps are unchanged", async () => {
  for (const kind of ["studio", "target"] as const) {
    const f = await fixture(); let count = 0;
    if (kind === "studio") {
      const original = f.dependencies.studio.read;
      f.dependencies.studio.read = async (...args) => {const saved = await original(...args);
        return ++count === 2 && saved ? {...saved, semanticDefinition: {...saved.semanticDefinition, description: "Changed reply without revision or time"}} : saved;};
    }
    else {
      const original = f.dependencies.targets.read;
      f.dependencies.targets.read = async (...args) => {const value = await original(...args); return ++count === 2 && value?.definition ? {...value, definition: {...value.definition, description: "Changed base body"}} : value;};
    }
    assert.deepEqual(await f.compiler.execute(f.request(f.changes[kind === "studio" ? 1 : 2]), f.authority), {ok: false, code: "headless.stale"});
  }
});
test("original permission, actor, workspace, client and host withdrawal fences surround original reads and final output", async () => {
  for (const withdrawal of ["permission", "actor", "workspace", "client", "host", "fence", "late-permission"]) {
    const f = await fixture();
    f.state.hook = async kind => {if (kind === (withdrawal === "late-permission" ? "target" : "studio")) {
      if (withdrawal === "permission" || withdrawal === "late-permission") f.state.allowed = false;
      if (withdrawal === "actor") f.authority.context.principalId = "different-actor";
      if (withdrawal === "workspace") f.authority.context.workspaceId = createWorkspaceId("workspace.other");
      if (withdrawal === "client") f.authority.clientId = "8ac88ae0-4392-435d-866f-9d37d0864173";
      if (withdrawal === "host") f.authority.hostIncarnationId = "8ac88ae0-4392-435d-866f-9d37d0864173" as HeadlessHostIncarnationId;
      if (withdrawal === "fence") f.state.current = false;
    }};
    assert.deepEqual(await f.compiler.execute(f.request(f.changes[withdrawal === "late-permission" ? 2 : 1]), f.authority), {ok: false, code: "headless.forbidden"}, withdrawal);
  }
});
test("Node Proxy/accessor requests are refused before policy or original reads without invoking active values", async () => {
  const f = await fixture(); let traps = 0;
  const raw = f.request(f.changes[0]), proxy = new Proxy(raw, {ownKeys() {traps++; return Reflect.ownKeys(raw);}, get() {traps++; throw new Error("Never");}});
  const accessor = {...raw}; Object.defineProperty(accessor, "input", {get() {traps++; return raw.input;}, enumerable: true});
  for (const value of [proxy, accessor]) assert.deepEqual(await f.compiler.execute(value, f.authority), {ok: false, code: "headless.invalid-request"});
  assert.equal(traps, 0); assert.equal(f.state.reads, 0); assert.equal(f.state.policyCalls, 0);
});
test("captured original readers and request data survive mutation during a permission continuation", async () => {
  const f = await fixture(), raw = f.request(f.changes[1]);
  f.state.hook = async kind => {if (kind === "policy") {
    (raw.input.change as {semanticDefinition: AssetStudioSemanticDefinitionInput}).semanticDefinition = {...semantics, displayName: "Changed after ingress"};
    f.dependencies.studio.read = async () => assert.fail("Replacement method must not run");
  }};
  const result = await f.compiler.execute(raw, f.authority); assert.ok(result.ok, JSON.stringify(result));
  assert.equal(result.prepared.request.input.change.kind, "edit-studio");
  if (result.prepared.request.input.change.kind === "edit-studio") assert.equal(result.prepared.request.input.change.semanticDefinition.displayName, "Summary tool");
});
test("unselected private resources are never evaluated and malformed original replies fail closed", async () => {
  const f = await fixture(); let reads = 0; const original = f.dependencies.targets.read;
  f.dependencies.targets.read = async (...args) => {const value = await original(...args); assert.ok(value);
    return Object.defineProperty({...value}, "backingResources", {get() {reads++; throw new Error("Private");}, enumerable: true});};
  assert.ok((await f.compiler.execute(f.request(f.changes[2]), f.authority)).ok); assert.equal(reads, 0);
  f.dependencies.targets.read = async (...args) => {const value = await original(...args); assert.ok(value);
    return Object.defineProperty({...value}, "definition", {get() {reads++; throw new Error("Private");}, enumerable: true});};
  assert.deepEqual(await f.compiler.execute(f.request(f.changes[2]), f.authority), {ok: false, code: "headless.unavailable"}); assert.equal(reads, 0);
});
