import assert from "node:assert/strict";
import test from "node:test";
import {createFixture} from "./asset-derived-customization-fixture";
import {ReadAssetDerivedCustomizationDraftViewUseCase} from "..";
import {normalizeAssetImplementationRevocation, normalizeAssetImplementationRevocationId} from "../../../../contracts/asset-implementation";
import type {ReadAssetDerivedCustomizationDraftViewQuery} from "../../../../contracts/asset-authoring";
import {normalizeAssetDerivedCustomizationSemanticPatch} from "../../../../contracts/asset-authoring";
import type {AssetJsonValue} from "../../../../contracts/asset";

type Fixture = Awaited<ReturnType<typeof createFixture>>;
type Dependencies = ConstructorParameters<typeof ReadAssetDerivedCustomizationDraftViewUseCase>[0];
function reader(f: Fixture, overrides: Partial<Dependencies> = {}) {
  return new ReadAssetDerivedCustomizationDraftViewUseCase({
    workspaceAccess: {async authorize(workspaceId, operation, scope) {
      assert.equal(workspaceId, f.workspaceA); assert.equal(scope, "asset:read");
      assert.equal(operation, "asset-authoring.customization.read");
    }},
    customizations: {read: f.constructorOptions.customizations.read.bind(f.constructorOptions.customizations)},
    targets: {read: f.targets.read.bind(f.targets)},
    artifacts: {readVerified: f.artifacts.readVerified.bind(f.artifacts)},
    ...overrides,
  });
}
async function saved(withOverlay = true) {
  const f = await createFixture();
  const made = await f.workflow.create({workspaceId: f.workspaceA, baseDefinitionRef: f.baseRef,
    baseImplementationReleaseId: f.releaseId, derivedDefinitionRef: f.derivedRef,
    semanticPatch: {"display-name": "Saved report", description: "Saved changes, not a new customization.",
      "configuration-schema": {fields: [{fieldId: "label", valueKind: "string"}]}, "default-configuration": {label: "Saved value"}},
    ...(withOverlay ? {sourceChanges: [{operation: "upsert" as const, path: "backend/logic.ts", content: "export const behavior = 'saved';"},
      {operation: "delete" as const, path: "frontend/styles.css"}]} : {}), actorId: "fixture-author"});
  assert.equal(made.kind, "success"); if (made.kind !== "success") throw new Error("Fixture save failed.");
  return {...f, record: made.value, query: {workspaceId: f.workspaceA, customizationId: made.value.customizationId,
    expectedRevision: made.value.revision}};
}
function held<T>() {let resolve!: (value: T) => void; const promise = new Promise<T>(done => {resolve = done;}); return {promise, resolve};}
async function revoke(f: Fixture) {
  await f.implementations.saveRevocation(normalizeAssetImplementationRevocation({
    revocationId: normalizeAssetImplementationRevocationId("implementation-revocation.saved-view"), releaseId: f.releaseId,
    reasonCode: "qualification-revoked", message: "Synthetic view qualification revocation.",
    revokedAt: "2026-07-18T14:00:00.000Z", revokedBy: "fixture-reviewer"}));
}

test("reads actual saved semantics and verified overlay without writes or false lifecycle", async () => {
  const f = await saved(), beforeBase = await f.definitions.getDefinition(f.baseRef);
  const beforeBytes = await f.artifacts.readVerified<Uint8Array>(f.workspaceA, f.record.sourceOverlay!.artifact);
  const view = await reader(f).execute(f.query);
  assert.ok(view); assert.deepEqual(view.record, f.record); assert.equal(view.record.status, "draft");
  assert.equal(view.effects, "none"); assert.equal(view.generatedDefinition, "not-regenerated");
  assert.equal(view.semanticDefinition.displayName, "Saved report");
  assert.equal(view.semanticDefinition.defaultConfiguration?.label, "Saved value");
  for (const key of ["lifecycleStatus", "reviewStatus", "provenance", "createdBy", "updatedBy"])
    assert.equal(key in view.semanticDefinition, false);
  assert.equal(view.resources.find(file => file.path === "backend/logic.ts")?.content, "export const behavior = 'saved';");
  assert.equal(view.resources.some(file => file.path === "frontend/styles.css"), false);
  assert.equal(view.resources.find(file => file.path === "frontend/compiled.js")?.content, "export default 'compiled';");
  assert.equal(view.resources.find(file => file.path === "other/definition.json")?.content,
    view.base.backingResources.find(file => file.path === "other/definition.json")?.content);
  assert.ok(Object.isFrozen(view) && Object.isFrozen(view.record.semanticPatch));
  const after = await f.constructorOptions.customizations.read(f.workspaceA, f.record.customizationId);
  assert.deepEqual(after, f.record); assert.equal(after?.review, undefined); assert.equal(after?.publication, undefined);
  assert.deepEqual(await f.definitions.getDefinition(f.baseRef), beforeBase);
  assert.equal(await f.definitions.getDefinition(f.derivedRef), undefined);
  assert.deepEqual(await f.artifacts.readVerified<Uint8Array>(f.workspaceA, f.record.sourceOverlay!.artifact), beforeBytes);
});

test("a semantic-only draft needs no overlay artifact read and preserves original files", async () => {
  const f = await saved(false); let artifactReads = 0;
  const view = await reader(f, {artifacts: {async readVerified() {artifactReads++; throw new Error("Must not read an absent overlay.");}}}).execute(f.query);
  assert.ok(view); assert.equal(artifactReads, 0);
  assert.equal(view.resources.find(file => file.path === "backend/logic.ts")?.content, "export const behavior = 'base';");
});

test("reopens original-normalizer-admitted deep, wide and large saved semantics", async () => {
  const f = await createFixture();
  let nested: AssetJsonValue = "saved nested value";
  for (let index = 0; index < 18; index++) nested = {child: nested};
  const values = {label: "q".repeat(130_001), nested,
    wide: Object.fromEntries(Array.from({length: 192}, (_, index) => [`entry${index}`, "saved"])),
    groups: Array.from({length: 8}, () => Array.from({length: 512}, () => 1))};
  const semanticPatch = normalizeAssetDerivedCustomizationSemanticPatch({"default-configuration": values});
  const made = await f.workflow.create({workspaceId: f.workspaceA, baseDefinitionRef: f.baseRef,
    baseImplementationReleaseId: f.releaseId, derivedDefinitionRef: f.derivedRef, semanticPatch, actorId: "fixture-author"});
  assert.equal(made.kind, "success"); if (made.kind !== "success") throw new Error("Fixture save failed.");
  const view = await reader(f).execute({workspaceId: f.workspaceA, customizationId: made.value.customizationId,
    expectedRevision: made.value.revision});
  assert.ok(view); assert.deepEqual(view.semanticDefinition.defaultConfiguration, values);
  assert.equal(view.record.status, "draft"); assert.equal(view.record.review, undefined);
  assert.ok(JSON.stringify(view.semanticDefinition).length > 120_000);
  // The original writer still refuses values outside its own bounds.
  assert.throws(() => normalizeAssetDerivedCustomizationSemanticPatch({
    "default-configuration": Object.fromEntries(Array.from({length: 257}, (_, index) => [`entry${index}`, 1]))}));
});

test("denied access and malformed canonical queries stop before saved data reads", async () => {
  const f = await saved(); let reads = 0;
  const owner = reader(f, {customizations: {async read() {reads++; return f.record;}}});
  for (const bad of [{...f.query, expectedRevision: 0}, {...f.query, expectedRevision: 1.5}, {...f.query, actorId: "other"},
    {...f.query, workspaceId: "../other"}, {...f.query, customizationId: " ../other "}])
    assert.equal(await owner.execute(bad as ReadAssetDerivedCustomizationDraftViewQuery), undefined);
  assert.equal(await reader(f, {workspaceAccess: {async authorize() {throw new Error("private policy diagnostic");}},
    customizations: {async read() {reads++; return f.record;}}}).execute(f.query), undefined);
  assert.equal(reads, 0);
  assert.equal(await owner.execute({...f.query, expectedRevision: f.query.expectedRevision + 1}), undefined);
  assert.equal(await owner.execute({...f.query, workspaceId: f.workspaceB}), undefined);
});

test("exact base identity, immutable source and original revocation remain mandatory", async () => {
  for (const change of ["identity", "source", "revision"] as const) {
    const f = await saved();
    const owner = reader(f, {targets: {async read(query) {
      const base = await f.targets.read(query); assert.ok(base);
      return change === "identity" ? {...base, implementationReleaseId: "implementation-release.foreign" as never}
        : change === "source" ? {...base, baseSourceSnapshotId: "source-snapshot.foreign" as never}
          : {...base, definition: {...base.definition!, version: "2.0.0"}};
    }}});
    assert.equal(await owner.execute(f.query), undefined);
  }
  const f = await saved(); await revoke(f);
  assert.equal(await reader(f).execute(f.query), undefined);
});

test("failed or corrupt verified overlay reads cannot yield an app view or diagnostic", async () => {
  for (const mode of ["failure", "utf8", "length"] as const) {
    const f = await saved();
    const owner = reader(f, {artifacts: {async readVerified<T>() {
      if (mode === "failure") throw new Error("private artifact diagnostic");
      return (mode === "utf8" ? new Uint8Array(f.record.sourceOverlay!.artifact.sizeBytes).fill(255) : new Uint8Array(1)) as T;
    }}});
    assert.equal(await owner.execute(f.query), undefined);
  }
});

test("a competing save or base revocation during overlay IO prevents stale disclosure", async () => {
  for (const mode of ["save", "revoke"] as const) {
    const f = await saved(), entered = held<void>(), release = held<void>();
    const owner = reader(f, {artifacts: {async readVerified<T>(
      workspaceId: Parameters<Dependencies["artifacts"]["readVerified"]>[0],
      descriptor: Parameters<Dependencies["artifacts"]["readVerified"]>[1]) {
      const bytes = await f.artifacts.readVerified<T>(workspaceId, descriptor);
      entered.resolve(); await release.promise; return bytes;
    }}});
    const pending = owner.execute(f.query); await entered.promise;
    if (mode === "revoke") await revoke(f);
    else {
      const changed = await f.workflow.update({workspaceId: f.workspaceA, customizationId: f.record.customizationId,
        expectedRevision: f.record.revision, semanticPatch: {"display-name": "Later save"}, actorId: "fixture-editor"});
      assert.equal(changed.kind, "success");
    }
    release.resolve(); assert.equal(await pending, undefined);
  }
});

test("authorization withdrawal after a read blocks output and the query is detached", async () => {
  const f = await saved(); let policies = 0;
  assert.equal(await reader(f, {workspaceAccess: {async authorize() {if (++policies > 2) throw new Error("withdrawn");}}}).execute(f.query), undefined);
  const raw = {...f.query};
  const view = await reader(f, {workspaceAccess: {async authorize() {raw.customizationId = "customization.other" as never;}}}).execute(raw);
  assert.ok(view); assert.equal(view.record.customizationId, f.record.customizationId);
});

test("getters and direct active port results are rejected without executing them", async () => {
  const f = await saved(); let traps = 0;
  const activeQuery = Object.defineProperty({}, "workspaceId", {enumerable: true, get() {traps++; return f.workspaceA;}});
  assert.equal(await reader(f).execute(activeQuery as ReadAssetDerivedCustomizationDraftViewQuery), undefined);
  const proxy = new Proxy({}, {get() {traps++; throw new Error("private");}, ownKeys() {traps++; throw new Error("private");}});
  const bad = {read: () => proxy} as unknown as Dependencies["customizations"];
  assert.equal(await reader(f, {customizations: bad}).execute(f.query), undefined);
  const record = Object.defineProperty({}, "workspaceId", {enumerable: true, get() {traps++; return f.workspaceA;}});
  assert.equal(await reader(f, {customizations: {async read() {return record as never;}}}).execute(f.query), undefined);
  assert.equal(traps, 0);
});
