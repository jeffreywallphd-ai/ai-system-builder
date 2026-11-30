import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import {mkdtemp, realpath, lstat, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import test from "node:test";
import {draftFixture, organizationId, workspaceId, host, at, exact} from "../../../../application/use-cases/asset/tests/headless-asset-draft-fixture";
import {PrepareHeadlessAssetDraftTransitionUseCase} from "../../../../application/use-cases/asset/headless-asset-draft-transition.use-case";
import {HEADLESS_CONTRACT_VERSION as version, type HeadlessAssetDraftTransition, type HeadlessAssetDraftTransitionRequest} from "../../../../contracts/headless";
import {createLocalWorkspaceRepository} from "../../../../adapters/persistence/workspace";
import {createLocalAssetDefinitionRepositoryAdapter} from "../../../../adapters/persistence/asset";
import {createStructuredHeadlessAssetDraftTransitionStore, type AssetDraftTransitionEffect} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessAssetDraftTransitionStore";
import {openLocalSqliteDatabase, resolveLocalSqliteDatabasePolicy} from "../../../../adapters/persistence/sqlite";
import type {StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {composeOwnedHeadlessAssetDraftTransitions} from "../headlessAssetDraftTransitions";
import {normalizeAssetImplementationRevocation, normalizeAssetImplementationRevocationId} from "../../../../contracts/asset-implementation";

const rootDirectory = "synthetic-transition-root", receipts = "headless/asset-authoring/transition-receipts";
async function fixture(documents?: StructuredDocumentStore) {
  const f = await draftFixture(documents);
  await createLocalWorkspaceRepository({documents: f.documents, rootDirectory}).saveWorkspace({workspaceId, organizationId, displayName: "Transition fixture", status: "active", createdAt: at, updatedAt: at});
  const scope = {organizationId, workspaceId, principalId: f.authority.context.principalId, registeredClientId: f.authority.clientId};
  const counters = {fence: true, mutations: 0, afterMutate: () => {}};
  const policy = async (owner: StructuredDocumentStore, effect: AssetDraftTransitionEffect) => owner.organizationId === undefined && f.state.allowed && f.state.current &&
    effect.target.hostIncarnationId === host && JSON.stringify(effect.target.scope) === JSON.stringify(scope);
  const original = composeOwnedHeadlessAssetDraftTransitions(rootDirectory, f.artifacts, "organization", policy, () => Date.parse(at));
  const transitions = {validate: original.validate, async mutate(...args: Parameters<typeof original.mutate>) {
    counters.mutations++; const result = await original.mutate(...args); counters.afterMutate(); return result;
  }};
  const compiler = new PrepareHeadlessAssetDraftTransitionUseCase(f.dependencies);
  async function prepare(kind: HeadlessAssetDraftTransition["kind"], expectedRevision = 1) {
    const change: HeadlessAssetDraftTransition = kind === "review-studio" || kind === "publish-studio"
      ? {kind, draftId: "studio.existing", expectedRevision} : {kind, customizationId: "customization.existing", expectedRevision};
    const raw = {version, operation: "assets.transition-draft", input: {hostIncarnationId: host, workspaceId, idempotencyKey: randomUUID(), change}};
    const prepared = await compiler.execute(raw, f.authority); assert.ok(prepared.ok, JSON.stringify(prepared));
    const request: HeadlessAssetDraftTransitionRequest = {...prepared.prepared.request, input: {...prepared.prepared.request.input, sourceFingerprint: prepared.prepared.sourceFingerprint}};
    return {target: {hostIncarnationId: host, scope, fingerprint: createHash("sha256").update(JSON.stringify(request)).digest("hex")}, request, step: 1, approvalRevision: 2};
  }
  function open(effect: AssetDraftTransitionEffect, owner = f.rootDocuments, commands = transitions) {
    return createStructuredHeadlessAssetDraftTransitionStore(owner, effect, commands,
      {authorize: transaction => policy(transaction, effect), async fence() {return counters.fence;}, isCurrent: () => f.state.current}, () => Date.parse(at));
  }
  return {...f, scope, policy, original, transitions, counters, prepare, open};
}

test("all four effects use original commands, immutable snapshots and separate finite confirmed results", async () => {
  for (const studio of [true, false]) {
    const f = await fixture(), oldStudio = await f.studio.read(workspaceId, "studio.existing" as never), oldDerived = await f.customizations.read(workspaceId, "customization.existing" as never);
    const ref = exact(studio ? "asset.studio" : "asset.derived");
    const review = await f.prepare(studio ? "review-studio" : "review-derived");
    const result = await f.open(review).run(); assert.equal(result.kind, "committed", JSON.stringify(result)); assert.ok(result.kind === "committed");
    assert.equal(result.reference.revision, 2); assert.equal(result.reference.draftStatus, "reviewed");
    assert.equal(await f.definitions.getDefinition(ref), undefined);
    assert.equal((await f.open(review).run()).kind, "replayed");
    const publication = await f.prepare(studio ? "publish-studio" : "publish-derived", 2);
    assert.notEqual(publication.request.input.sourceFingerprint, review.request.input.sourceFingerprint);
    const published = await f.open(publication).run(); assert.equal(published.kind, "committed", JSON.stringify(published)); assert.ok(published.kind === "committed");
    assert.equal(published.reference.revision, 3); assert.equal(published.reference.draftStatus, "published");
    assert.equal(published.reference.sourceSnapshotId, result.reference.sourceSnapshotId); assert.equal(published.reference.reviewDigest, result.reference.reviewDigest);
    const definition = await f.definitions.getDefinition(ref); assert.ok(definition); assert.equal(definition.provenance?.authorship, studio ? "ai-generated" : "mixed");
    assert.equal((await f.open(publication).run()).kind, "replayed"); assert.equal(f.counters.mutations, 2);
    const record = studio ? await f.studio.read(workspaceId, "studio.existing" as never) : await f.customizations.read(workspaceId, "customization.existing" as never);
    assert.ok(record); assert.equal(record.status, "published"); assert.equal(record.provenance.authorship, "ai-generated");
    if ("source" in record) assert.deepEqual(record.source, oldStudio!.source);
    if ("base" in record) {assert.deepEqual(record.base, oldDerived!.base); assert.deepEqual(record.sourceOverlay, oldDerived!.sourceOverlay);}
    assert.doesNotMatch(JSON.stringify(published), /Private|sourceArtifact|sourceOverlay|semanticDefinition|semanticPatch|createdBy|materializedBy|trustLevel|content/);
    assert.equal(published.reference.executionReadiness, "not-checked");
    assert.equal((await f.documents.listDocuments(receipts)).length, 2);
    assert.equal((await f.documents.listDocuments("asset-publication/receipts")).length, 1);
    // Only the fixture's existing base has executable admission; definitions do not create releases.
    assert.equal((await f.documents.listDocuments("asset-implementation/releases")).length, 1);
  }
});

test("changed source, archived workspace, ended policy and approval refuse before original effects", async () => {
  for (const fault of ["source", "archived", "policy", "current", "approval", "base"]) {
    const f = await fixture(), effect = await f.prepare(fault === "base" ? "review-derived" : "review-studio");
    if (fault === "source") {
      const [row] = await f.documents.listDocuments<any>("asset-studio/asset-drafts");
      await f.documents.writeDocument(row.namespace, row.key, {...row.value, semanticDefinition: {...row.value.semanticDefinition, description: "Changed without revision"}});
    }
    if (fault === "base") {const base = await f.definitions.getDefinition(exact("asset.base")); assert.ok(base); await f.definitions.saveDefinition({...base, description: "Changed base body"});}
    if (fault === "archived") await createLocalWorkspaceRepository({documents: f.documents, rootDirectory}).saveWorkspace({workspaceId, organizationId, displayName: "Archived", status: "archived", createdAt: at, updatedAt: at});
    if (fault === "policy") f.state.allowed = false;
    if (fault === "current") f.state.current = false;
    if (fault === "approval") f.counters.fence = false;
    assert.notEqual((await f.open(effect).run()).kind, "committed", fault); assert.equal(f.counters.mutations, 0, fault);
    assert.equal((await f.documents.listDocuments(receipts)).length, 0);
  }
});

test("late approval, lifetime or policy withdrawal rolls back original review metadata and preserves uncertain bytes", async () => {
  for (const fault of ["fence", "current", "policy"]) {
    const f = await fixture(), effect = await f.prepare("review-studio"), before = await f.studio.read(workspaceId, "studio.existing" as never), bytes = f.bytes.values.size;
    f.counters.afterMutate = () => {if (fault === "fence") f.counters.fence = false; if (fault === "current") f.state.current = false; if (fault === "policy") f.state.allowed = false;};
    assert.deepEqual(await f.open(effect).run(), {kind: "unconfirmed"});
    assert.deepEqual(await f.studio.read(workspaceId, "studio.existing" as never), before);
    assert.equal((await f.documents.listDocuments(receipts)).length, 0);
    assert.equal(f.bytes.values.size, bytes + 1);
  }
});

test("original nested publication joins the outer transaction and rolls back definition, publication receipt and lifecycle on late denial", async () => {
  for (const studio of [true, false]) {
    const f = await fixture(); assert.equal((await f.open(await f.prepare(studio ? "review-studio" : "review-derived")).run()).kind, "committed");
    const effect = await f.prepare(studio ? "publish-studio" : "publish-derived", 2);
    f.counters.afterMutate = () => {f.counters.fence = false;};
    assert.deepEqual(await f.open(effect).run(), {kind: "unconfirmed"});
    assert.equal(await f.definitions.getDefinition(exact(studio ? "asset.studio" : "asset.derived")), undefined);
    assert.equal((await f.documents.listDocuments("asset-publication/receipts")).length, 0);
    assert.equal((await f.documents.listDocuments(receipts)).length, 1);
    const record = studio ? await f.studio.read(workspaceId, "studio.existing" as never) : await f.customizations.read(workspaceId, "customization.existing" as never);
    assert.equal(record?.status, "reviewed"); assert.equal(record?.revision, 2);
  }
});

test("corrupt original sources or failed immutable review readback cannot confirm a transition", async () => {
  for (const fault of ["existing-source", "review-readback", "wrong-review-bytes"]) {
    const f = await fixture(), effect = await f.prepare("review-studio"), before = await f.studio.read(workspaceId, "studio.existing" as never); assert.ok(before);
    let commands = f.transitions;
    if (fault === "existing-source") {
      const key = [...f.bytes.values].find(([, value]) => "sha256:" + createHash("sha256").update(value).digest("hex") === before.source.artifact.digest)?.[0]; assert.ok(key);
      f.bytes.values.set(key, new TextEncoder().encode("Corrupt original content"));
    } else {
      const originalRead = f.artifacts.readVerified;
      f.artifacts.readVerified = async <T>(workspace: Parameters<typeof originalRead>[0], descriptor: Parameters<typeof originalRead>[1]) => {
        if (descriptor.digest === before.source.artifact.digest) return originalRead<T>(workspace, descriptor);
        if (fault === "review-readback") throw new Error("Private storage failure");
        return new TextEncoder().encode("Wrong bytes") as unknown as T;
      };
      const owner = composeOwnedHeadlessAssetDraftTransitions(rootDirectory, f.artifacts, "organization", f.policy, () => Date.parse(at));
      commands = {validate: owner.validate, async mutate(...args: Parameters<typeof owner.mutate>) {return owner.mutate(...args);}};
    }
    assert.deepEqual(await f.open(effect, f.rootDocuments, commands).run(), {kind: "unconfirmed"}, fault);
    assert.deepEqual(await f.studio.read(workspaceId, "studio.existing" as never), before);
    assert.equal((await f.documents.listDocuments(receipts)).length, 0);
  }
});

test("trusted platform placement publishes only to the original platform owner without tenant fallback", async () => {
  const f = await fixture(), base = await f.definitions.getDefinition(exact("asset.base")); assert.ok(base);
  const platform = createLocalAssetDefinitionRepositoryAdapter({documents: f.rootDocuments, rootDir: rootDirectory});
  await platform.saveDefinition(base); assert.ok(f.definitions.deleteDefinition); await f.definitions.deleteDefinition(exact("asset.base"));
  const original = composeOwnedHeadlessAssetDraftTransitions(rootDirectory, f.artifacts, "platform", f.policy, () => Date.parse(at));
  // Prepare against the same explicit platform definition placement as the host.
  const compiler = new PrepareHeadlessAssetDraftTransitionUseCase({...f.dependencies, definitions: platform});
  const draft = await f.studio.read(workspaceId, "studio.existing" as never); assert.ok(draft);
  for (const [kind, expectedRevision] of [["review-studio", 1], ["publish-studio", 2]] as const) {
    const result = await compiler.execute({version, operation: "assets.transition-draft", input: {hostIncarnationId: host, workspaceId, idempotencyKey: randomUUID(), change: {kind, draftId: draft.draftId, expectedRevision}}}, f.authority);
    assert.ok(result.ok); const request = {...result.prepared.request, input: {...result.prepared.request.input, sourceFingerprint: result.prepared.sourceFingerprint}};
    const effect = {target: {hostIncarnationId: host, scope: f.scope, fingerprint: createHash("sha256").update(JSON.stringify(request)).digest("hex")}, request, step: 1, approvalRevision: 2};
    assert.equal((await f.open(effect, f.rootDocuments, original).run()).kind, "committed");
  }
  assert.ok(await platform.getDefinition(exact("asset.studio"))); assert.equal(await f.definitions.getDefinition(exact("asset.studio")), undefined);
});

test("a revoked original derived base or corrupt reviewed bytes cannot be published", async () => {
  for (const fault of ["revoked-base", "reviewed-bytes"]) {
    const f = await fixture(); assert.equal((await f.open(await f.prepare("review-derived")).run()).kind, "committed");
    const effect = await f.prepare("publish-derived", 2), reviewed = await f.customizations.read(workspaceId, "customization.existing" as never); assert.ok(reviewed?.review);
    if (fault === "revoked-base") await f.implementations.saveRevocation(normalizeAssetImplementationRevocation({
      revocationId: normalizeAssetImplementationRevocationId("implementation-revocation.synthetic"), releaseId: reviewed.base.implementationReleaseId,
      reasonCode: "qualification-revoked", message: "Synthetic denial", revokedAt: at, revokedBy: "synthetic-owner"}));
    else {
      const key = [...f.bytes.values].find(([, value]) => "sha256:" + createHash("sha256").update(value).digest("hex") === reviewed.review!.sourceArtifact.digest)?.[0]; assert.ok(key);
      f.bytes.values.set(key, new TextEncoder().encode("Changed reviewed source"));
    }
    assert.equal((await f.open(effect).run()).kind, fault === "revoked-base" ? "stale" : "unconfirmed");
    assert.deepEqual(await f.customizations.read(workspaceId, "customization.existing" as never), reviewed);
    assert.equal(await f.definitions.getDefinition(exact("asset.derived")), undefined);
    assert.equal((await f.documents.listDocuments("asset-publication/receipts")).length, 0);
  }
});

test("SQLite publication survives reopen and exact replay does not revalidate or execute again", async () => {
  const parent = await realpath(tmpdir()), directory = await realpath(await mkdtemp(path.join(parent, "transition-owner-"))), identity = await lstat(directory);
  let database: Awaited<ReturnType<typeof openLocalSqliteDatabase>> | undefined;
  try {
    const policy = resolveLocalSqliteDatabasePolicy({dataRootDirectory: directory}); database = await openLocalSqliteDatabase({policy});
    const f = await fixture(database.documents); assert.equal((await f.open(await f.prepare("review-studio")).run()).kind, "committed");
    const effect = await f.prepare("publish-studio", 2);
    f.counters.afterMutate = () => {f.counters.fence = false;};
    assert.deepEqual(await f.open(effect).run(), {kind: "unconfirmed"});
    await database.close(); database = undefined; database = await openLocalSqliteDatabase({policy});
    const scoped = database.documents.forOrganization(organizationId), definitions = createLocalAssetDefinitionRepositoryAdapter({documents: scoped, rootDir: directory});
    assert.equal(await definitions.getDefinition(exact("asset.studio")), undefined);
    assert.equal((await scoped.listDocuments("asset-publication/receipts")).length, 0);
    assert.equal((await scoped.listDocuments(receipts)).length, 1);
    const original = composeOwnedHeadlessAssetDraftTransitions(rootDirectory, f.artifacts, "organization", async () => true, () => Date.parse(at));
    assert.equal((await createStructuredHeadlessAssetDraftTransitionStore(database.documents, effect, original,
      {async authorize() {return true;}, async fence() {return true;}, isCurrent: () => true}, () => Date.parse(at)).run()).kind, "committed");
    await database.close(); database = undefined; database = await openLocalSqliteDatabase({policy});
    const result = await createStructuredHeadlessAssetDraftTransitionStore(database.documents, effect,
      {async validate() {assert.fail("Replay cannot revalidate changed source");}, async mutate() {assert.fail("Replay cannot publish again");}},
      {async authorize() {return true;}, async fence() {assert.fail("Replay cannot write an approval fence");}, isCurrent: () => true}, () => Date.parse(at)).run();
    assert.equal(result.kind, "replayed");
    assert.ok(await createLocalAssetDefinitionRepositoryAdapter({documents: database.documents.forOrganization(organizationId), rootDir: directory}).getDefinition(exact("asset.studio")));
  } finally {
    await database?.close(); const observed = await lstat(directory); assert.equal(observed.dev, identity.dev); assert.equal(observed.ino, identity.ino);
    assert.equal(await realpath(directory), directory); assert.equal(path.dirname(directory), parent); await rm(directory, {recursive: true});
  }
});
