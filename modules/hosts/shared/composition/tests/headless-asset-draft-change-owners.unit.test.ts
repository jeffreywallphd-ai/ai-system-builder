import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdtemp, realpath, lstat, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import test from "node:test";
import {draftFixture, organizationId, workspaceId, host, at, exact, semantics} from "../../../../application/use-cases/asset/tests/headless-asset-draft-fixture";
import type {HeadlessAssetDraftChange, HeadlessAssetDraftChangeRequest} from "../../../../contracts/headless";
import {headlessAssetDraftChangeTarget} from "../../../../contracts/headless";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {createLocalWorkspaceRepository} from "../../../../adapters/persistence/workspace";
import {createStructuredAssetStudioAssetDraftRepository} from "../../../../adapters/persistence/asset-studio";
import {createLocalAssetDefinitionRepositoryAdapter} from "../../../../adapters/persistence/asset";
import {createStructuredHeadlessAssetDraftChangeStore, type AssetDraftChangeEffect} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessAssetDraftChangeStore";
import {openLocalSqliteDatabase, resolveLocalSqliteDatabasePolicy} from "../../../../adapters/persistence/sqlite";
import type {StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {composeOwnedHeadlessAssetDraftChanges} from "../headlessAssetDraftChanges";

const rootDirectory = "synthetic-draft-owner-root", receiptNamespace = "headless/asset-authoring/draft-receipts";
async function fixture(documents?: StructuredDocumentStore) {
  const f = await draftFixture(documents);
  await createLocalWorkspaceRepository({documents: f.documents, rootDirectory}).saveWorkspace({workspaceId, organizationId, displayName: "Draft fixture", status: "active", createdAt: at, updatedAt: at});
  const scope = {organizationId, workspaceId, principalId: f.authority.context.principalId, registeredClientId: f.authority.clientId};
  const state = {fence: true, mutations: 0, afterMutate: () => {}};
  const policy = async (owner: StructuredDocumentStore, effect: AssetDraftChangeEffect) => owner.organizationId === undefined && f.state.allowed && f.state.current &&
    effect.target.hostIncarnationId === host && JSON.stringify(effect.target.scope) === JSON.stringify(scope);
  const original = composeOwnedHeadlessAssetDraftChanges(rootDirectory, f.artifacts, "organization", policy, () => Date.parse(at));
  const ownedChanges = {validate: original.validate, async mutate(...args: Parameters<typeof original.mutate>) {
    state.mutations++; const result = await original.mutate(...args); state.afterMutate(); return result;
  }};
  const stepPolicy = {authorize: (owner: StructuredDocumentStore) => policy(owner, preparedEffect!),
    async fence() {return state.fence;}, isCurrent: () => f.state.current};
  let preparedEffect: AssetDraftChangeEffect | undefined;
  async function prepare(change: HeadlessAssetDraftChange) {
    const raw = f.request(change), result = await f.compiler.execute(raw, f.authority); assert.ok(result.ok, JSON.stringify(result));
    const request: HeadlessAssetDraftChangeRequest = {...result.prepared.request, input: {...result.prepared.request.input, sourceFingerprint: result.prepared.sourceFingerprint}};
    const target = {hostIncarnationId: host, scope, fingerprint: createHash("sha256").update(JSON.stringify(request)).digest("hex")};
    return preparedEffect = {target, request, step: 1, approvalRevision: 2};
  }
  function open(effect: AssetDraftChangeEffect, owner = f.rootDocuments) {
    return createStructuredHeadlessAssetDraftChangeStore(owner, effect, ownedChanges, {...stepPolicy, authorize: transaction => policy(transaction, effect)}, () => Date.parse(at));
  }
  return {...f, scope, policy, original, ownedChanges, stepPolicy, state: {...state, original: f.state}, counters: state, prepare, open};
}
test("four intents use actual original AI-origin commands and return only finite confirmed references", async () => {
  for (let index = 0; index < 4; index++) {
    const f = await fixture(), change = f.changes[index], effect = await f.prepare(change), identity = headlessAssetDraftChangeTarget(effect.request);
    const beforeStudio = await f.studio.read(workspaceId, "studio.existing" as never), beforeDerived = await f.customizations.read(workspaceId, "customization.existing" as never);
    const result = await f.open(effect).run(); assert.equal(result.kind, "committed", JSON.stringify(result));
    assert.ok(result.kind === "committed"); assert.equal(result.reference.revision, index % 2 === 0 ? 1 : 2);
    assert.doesNotMatch(JSON.stringify(result), /Private|sourceArtifact|sourceSnapshot|sourceOverlay|semanticDefinition|semanticPatch|createdBy|trustLevel|content/);
    const record = identity.kind === "studio" ? await f.studio.read(workspaceId, identity.draftId) : await f.customizations.read(workspaceId, identity.customizationId);
    assert.ok(record); assert.equal(record.status, "draft"); assert.equal(record.provenance.authorship, "ai-generated");
    assert.equal(record.review, undefined); assert.equal(record.publication, undefined);
    if (index === 1) {assert.ok(record && "source" in record); assert.deepEqual(record.source, beforeStudio!.source);}
    if (index === 3) {assert.ok(record && "base" in record); assert.deepEqual(record.base, beforeDerived!.base); assert.deepEqual(record.sourceOverlay, beforeDerived!.sourceOverlay);}
    assert.equal((await f.open(effect).run()).kind, "replayed"); assert.equal(f.counters.mutations, 1);
    assert.equal((await f.documents.listDocuments(receiptNamespace)).length, 1);
  }
});
test("a human-authored draft edited by the trusted AI owner preserves mixed origin and its private source", async () => {
  const f = await fixture(), saved = await f.studio.read(workspaceId, "studio.existing" as never); assert.ok(saved);
  await f.studio.update({...saved, revision: 2, provenance: {...saved.provenance, authorship: "human-authored"}}, 1);
  const effect = await f.prepare({...f.changes[1], expectedRevision: 2} as HeadlessAssetDraftChange);
  assert.equal((await f.open(effect).run()).kind, "committed");
  const record = await f.studio.read(workspaceId, "studio.existing" as never); assert.ok(record);
  assert.equal(record.provenance.authorship, "mixed"); assert.deepEqual(record.source, saved.source);
});
test("stale source, closed/foreign workspace and lost policy refuse before original mutation", async () => {
  for (const fault of ["same-revision-content", "workspace-archived", "workspace-foreign", "policy", "current", "approval"]) {
    const f = await fixture(), effect = await f.prepare(f.changes[1]);
    if (fault === "same-revision-content") {
      const record = await f.studio.read(workspaceId, "studio.existing" as never); assert.ok(record);
      // A hostile lower store reports changed content under the same identity/time.
      const [row] = await f.documents.listDocuments("asset-studio/asset-drafts");
      await f.documents.writeDocument(row.namespace, row.key, {...record, semanticDefinition: {...record.semanticDefinition, description: "Changed without revision"}});
    }
    if (fault === "workspace-archived") {
      const repository = createLocalWorkspaceRepository({documents: f.documents, rootDirectory});
      await repository.saveWorkspace({workspaceId, organizationId,
        displayName: "Changed", status: fault === "workspace-archived" ? "archived" : "active", createdAt: at, updatedAt: at});
    }
    if (fault === "workspace-foreign") (effect.target.scope as {organizationId: string}).organizationId = "other-org";
    if (fault === "policy") f.state.original.allowed = false;
    if (fault === "current") f.state.original.current = false;
    if (fault === "approval") f.counters.fence = false;
    assert.notEqual((await f.open(effect).run()).kind, "committed", fault); assert.equal(f.counters.mutations, 0, fault);
    assert.equal((await f.documents.listDocuments(receiptNamespace)).length, 0);
  }
});
test("metadata rollback preserves newly written uncertain immutable bytes without calling deletion", async () => {
  const f = await fixture(), effect = await f.prepare(f.changes[0]), before = f.bytes.values.size;
  f.counters.afterMutate = () => {f.state.original.current = false;};
  assert.deepEqual(await f.open(effect).run(), {kind: "unconfirmed"});
  const identity = headlessAssetDraftChangeTarget(effect.request); assert.equal(identity.kind, "studio");
  assert.ok(identity.kind === "studio"); assert.equal(await f.studio.read(workspaceId, identity.draftId), undefined);
  assert.equal((await f.documents.listDocuments(receiptNamespace)).length, 0);
  assert.equal(f.bytes.values.size, before + 1); // external immutable write is not a metadata transaction
});
test("corrupt existing artifacts and readback failures cannot confirm a save or replace saved resources", async () => {
  for (const fault of ["existing-source", "new-readback", "new-wrong-bytes"]) {
    const f = await fixture(), effect = await f.prepare(f.changes[fault === "existing-source" ? 1 : 0]);
    const before = await f.studio.read(workspaceId, "studio.existing" as never); assert.ok(before);
    if (fault === "existing-source") {
      const key = [...f.bytes.values].find(([, value]) => `sha256:${createHash("sha256").update(value).digest("hex")}` === before.source.artifact.digest)?.[0];
      assert.ok(key); f.bytes.values.set(key, new TextEncoder().encode("Corrupt synthetic bytes"));
    }
    else {
      const originalRead = f.artifacts.readVerified;
      f.artifacts.readVerified = async function<T>(...args: Parameters<typeof originalRead>): Promise<T> {
        if (fault === "new-readback") throw new Error("Private synthetic storage detail");
        return new TextEncoder().encode("Wrong content") as unknown as T;
      };
      // The composition captures the original methods before waits, so replace
      // the injected original owner before constructing this test-only component.
      const changed = composeOwnedHeadlessAssetDraftChanges(rootDirectory, f.artifacts, "organization", f.policy, () => Date.parse(at));
      const result = await createStructuredHeadlessAssetDraftChangeStore(f.rootDocuments, effect, changed,
        {authorize: owner => f.policy(owner, effect), async fence() {return true;}, isCurrent: () => true}, () => Date.parse(at)).run();
      assert.deepEqual(result, {kind: "unconfirmed"}, fault); assert.deepEqual(await f.studio.read(workspaceId, "studio.existing" as never), before); continue;
    }
    assert.deepEqual(await f.open(effect).run(), {kind: "unconfirmed"}, fault);
    assert.deepEqual(await f.studio.read(workspaceId, "studio.existing" as never), before);
  }
});
test("fresh base drift/withdrawal cannot produce derived metadata or disclose private content", async () => {
  const f = await fixture(), effect = await f.prepare(f.changes[2]), definition = await f.definitions.getDefinition(exact("asset.base")); assert.ok(definition);
  await f.definitions.saveDefinition({...definition, description: "Changed exact base body"});
  assert.equal((await f.open(effect).run()).kind, "stale"); assert.equal(f.counters.mutations, 0);
  const identity = headlessAssetDraftChangeTarget(effect.request); assert.ok(identity.kind === "derived");
  assert.equal(await f.customizations.read(workspaceId, identity.customizationId), undefined);
});
test("durable SQLite reopen replays the original confirmed save without source revalidation or mutation", async () => {
  const parent = await realpath(tmpdir()), directory = await realpath(await mkdtemp(path.join(parent, "draft-owner-"))), identity = await lstat(directory);
  let database: Awaited<ReturnType<typeof openLocalSqliteDatabase>> | undefined;

  try {
    const policy = resolveLocalSqliteDatabasePolicy({dataRootDirectory: directory});
    database = await openLocalSqliteDatabase({policy});
    const f = await fixture(database.documents), effect = await f.prepare(f.changes[0]);
    assert.equal((await f.open(effect).run()).kind, "committed"); await database.close(); database = undefined;
    database = await openLocalSqliteDatabase({policy});
    const changes = {async validate() {assert.fail("Replay must precede source revalidation");}, async mutate() {assert.fail("Replay must not write again");}};
    const result = await createStructuredHeadlessAssetDraftChangeStore(database.documents, effect, changes,
      {async authorize() {return true;}, async fence() {assert.fail("Replay must not mutate an approval fence");}, isCurrent: () => true}, () => Date.parse(at)).run();
    assert.equal(result.kind, "replayed");
    const scoped = database.documents.forOrganization(organizationId), target = headlessAssetDraftChangeTarget(effect.request); assert.ok(target.kind === "studio");
    assert.equal((await createStructuredAssetStudioAssetDraftRepository(scoped).read(workspaceId, target.draftId))?.revision, 1);
    assert.equal((await scoped.listDocuments(receiptNamespace)).length, 1);
  } finally {
    await database?.close(); const observed = await lstat(directory);
    assert.equal(observed.dev, identity.dev); assert.equal(observed.ino, identity.ino); assert.equal(await realpath(directory), directory);
    assert.equal(path.dirname(directory), parent); await rm(directory, {recursive: true});
  }
});

test("trusted host definition placement preserves platform bases without organization fallback", async () => {
  const f = await fixture(), effect = await f.prepare(f.changes[2]);
  const definition = await f.definitions.getDefinition(exact("asset.base")); assert.ok(definition);
  await createLocalAssetDefinitionRepositoryAdapter({documents: f.rootDocuments, rootDir: rootDirectory}).saveDefinition(definition);
  assert.ok(f.definitions.deleteDefinition); await f.definitions.deleteDefinition(exact("asset.base"));
  assert.equal(await f.definitions.getDefinition(exact("asset.base")), undefined);
  const original = composeOwnedHeadlessAssetDraftChanges(rootDirectory, f.artifacts, "platform", f.policy, () => Date.parse(at));
  const result = await createStructuredHeadlessAssetDraftChangeStore(f.rootDocuments, effect, original,
    {authorize: owner => f.policy(owner, effect), async fence() {return true;}, isCurrent: () => true}, () => Date.parse(at)).run();
  assert.equal(result.kind, "committed");
  const target = headlessAssetDraftChangeTarget(effect.request); assert.ok(target.kind === "derived");
  const stored = await f.customizations.read(workspaceId, target.customizationId); assert.ok(stored);
  assert.equal(stored.base.definitionRef.id, definition.definitionId); assert.equal(stored.provenance.authorship, "ai-generated");
});
