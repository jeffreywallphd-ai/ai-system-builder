import assert from "node:assert/strict";
import test from "node:test";
import {createLocalModelRegistryAdapter} from "../createLocalModelRegistryAdapter";
import {createInMemoryStructuredDocumentStore, type StructuredDocumentStore} from "../../shared";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import type {RegisterDownloadedModelRequest} from "../../../../contracts/model";
import type {ModelMutationPolicyContext, RegisterDownloadedModelIfCurrentRequest} from "../../../../application/ports/model";

const workspaceId = createWorkspaceId("workspace.download-registration");
const organizationId = createOrganizationId("org.download-registration");
const command = (): RegisterDownloadedModelRequest => ({workspaceId, modelRecordId: "model.1", provider: "huggingface",
  modelId: "synthetic/model", source: "huggingface", displayName: "Original", localPath: "/synthetic/cache/model",
  artifactForm: "full-model", metadata: {note: "Original"}});
const deferred = () => {let release!: () => void; const promise = new Promise<void>(r => {release = r;}); return {promise, release};};

async function fixture() {
  const root = createInMemoryStructuredDocumentStore(), documents = root.forOrganization(organizationId);
  await root.writeDocument("model-policy", "allow", {allowed: true});
  let live = true, checks = 0, context: ModelMutationPolicyContext | undefined;
  const options = {filePath: "/synthetic/unused/models.json", documents, discovery: {enabled: false},
    now: () => "2026-12-07T00:00:00.000Z", validationPlatform: {documents: root, organizationId},
    validationPolicyContext(reader: import("../../shared").DocumentMutationPolicyReader) {
      assert.equal(reader.organizationId, undefined);
      return {workspaces: {async readWorkspace() {return undefined;}}, authorization: {async authorizeWorkspaceOperation() {
        checks++; if (!(await reader.readDocument<{allowed: boolean}>("model-policy", "allow"))?.value.allowed)
          throw new Error("Synthetic current policy denied.");
      }}};
    }};
  const models = createLocalModelRegistryAdapter(options);
  const control = {assertCurrent() {if (!live) throw new Error("Synthetic original actor retired.");},
    async assertAllowed(value?: ModelMutationPolicyContext) {
      assert.ok(value); context = value;
      await value.authorization.authorizeWorkspaceOperation({workspace: {} as never, operation: "model.download", requiredScopes: ["model:write"]});
    }};
  const selection = async () => models.readModelDownloadRegistrationSelection!({workspaceId, modelRecordId: "model.1", provider: "huggingface", modelId: "synthetic/model"});
  const request = async (): Promise<RegisterDownloadedModelIfCurrentRequest> => ({selection: await selection(), request: command(), control});
  return {root, documents, options, models, control, selection, request, deny() {live = false;}, context: () => context!, checks: () => checks};
}

test("original download registration binds explicit absence, current root policy and the exact organization record", async () => {
  const f = await fixture(), input = await f.request();
  assert.equal(input.selection.revision, null); assert.ok(Object.isFrozen(input.selection));
  const saved = await f.models.registerDownloadedModelIfCurrent!(input);
  assert.equal(saved.model.modelId, "synthetic/model"); assert.equal(saved.model.displayName, "Original");
  assert.ok((await f.selection()).revision?.startsWith("sha256:")); assert.ok(f.checks() > 0);
  assert.equal(await f.root.readDocument("model-registry", "models.json"), undefined);
  assert.throws(() => f.context().workspaces.readWorkspace(workspaceId)); // Attempt-local context has closed.
});

test("an original selected record can be registered once without losing an unrelated workspace record", async () => {
  const f = await fixture(), foreign = createWorkspaceId("workspace.other");
  await f.models.registerDownloadedModel({...command(), displayName: "Reference"});
  await f.models.registerDownloadedModel({...command(), workspaceId: foreign, displayName: "Other"});
  const before = await f.models.readRecordedModel!(foreign, "model.1"), input = await f.request();
  assert.ok(input.selection.revision); await f.models.registerDownloadedModelIfCurrent!(input);
  assert.deepEqual(await f.models.readRecordedModel!(foreign, "model.1"), before);
  await assert.rejects(f.models.registerDownloadedModelIfCurrent!(input));
});

test("a changed complete record or a newly occupied absent selection cannot be overwritten", async () => {
  for (const existing of [false, true]) {
    const f = await fixture(); if (existing) await f.models.registerDownloadedModel(command());
    const input = await f.request();
    await f.models.registerDownloadedModel({...command(), metadata: {note: "Changed after selection"}});
    const before = await f.models.readRecordedModel!(workspaceId, "model.1");
    await assert.rejects(f.models.registerDownloadedModelIfCurrent!(input));
    assert.deepEqual(await f.models.readRecordedModel!(workspaceId, "model.1"), before);
  }
});

test("queued registration reads policy in the same owned transaction after an earlier revocation commits", async () => {
  const f = await fixture(), input = await f.request(), held = deferred(), entered = deferred();
  const earlier = f.root.runInOwnedTransaction!(async transaction => {
    entered.release(); await held.promise; await transaction.writeDocument("model-policy", "allow", {allowed: false});
  }, () => {});
  await entered.promise; const writing = f.models.registerDownloadedModelIfCurrent!(input);
  held.release(); await earlier; await assert.rejects(writing);
  assert.equal((await f.selection()).revision, null); assert.equal(await f.documents.readDocument("model-registry", "models.json"), undefined);
});

test("target and nested registration data cannot change while the owned transaction is queued", async () => {
  const f = await fixture(), input = await f.request(), held = deferred(), entered = deferred();
  const earlier = f.root.runInOwnedTransaction!(async () => {entered.release(); await held.promise;}, () => {});
  await entered.promise; const writing = f.models.registerDownloadedModelIfCurrent!(input);
  input.request.displayName = "Changed"; input.request.metadata!.note = "Changed";
  held.release(); await earlier;
  const saved = await writing; assert.equal(saved.model.displayName, "Original"); assert.equal(saved.model.metadata?.note, "Original");
});

test("currentness withdrawal or method substitution before commit cannot create a Model", async () => {
  for (const substitute of [false, true]) {
    const f = await fixture(), input = await f.request(), held = deferred(), entered = deferred();
    const earlier = f.root.runInOwnedTransaction!(async () => {entered.release(); await held.promise;}, () => {});
    await entered.promise; const writing = f.models.registerDownloadedModelIfCurrent!(input);
    if (substitute) f.control.assertCurrent = () => {}; else f.deny();
    held.release(); await earlier; await assert.rejects(writing);
    assert.equal((await f.selection()).revision, null);
  }
});

test("unknown selection, foreign intent and non-host paths supply no registration authority", async () => {
  const f = await fixture(), base = await f.request();
  for (const change of [{selection: {...base.selection, revision: undefined}}, {selection: {...base.selection, modelId: "synthetic/other"}},
    {request: {...command(), workspaceId: createWorkspaceId("workspace.other")}}, {request: {...command(), modelRecordId: "other"}},
    {request: {...command(), source: "local"}}, {request: {...command(), localPath: "relative/model"}}, {extra: true}])
    await assert.rejects(f.models.registerDownloadedModelIfCurrent!({...base, ...change} as RegisterDownloadedModelIfCurrentRequest));
  assert.equal((await f.selection()).revision, null); assert.equal(f.checks(), 0);
});

test("selection and registration reject active objects without executing their accessors, traps or hooks", async () => {
  const f = await fixture(), base = await f.request(); let active = 0;
  const proxy = new Proxy({}, {getPrototypeOf() {active++; throw new Error("No proxy trap.");}});
  const getter = Object.defineProperty({}, "note", {enumerable: true, get() {active++; return "No getter.";}});
  for (const metadata of [proxy, getter, {toJSON() {active++; return {};}}])
    await assert.rejects(f.models.registerDownloadedModelIfCurrent!({...base, request: {...command(), metadata}}));
  await assert.rejects(f.models.readModelDownloadRegistrationSelection!(proxy as never));
  await assert.rejects(f.models.registerDownloadedModelIfCurrent!({...base, control: proxy as never}));
  assert.equal(active, 0); assert.equal(f.checks(), 0); assert.equal((await f.selection()).revision, null);
});

test("a different organization stays intact even with the same workspace and Model record labels", async () => {
  const f = await fixture(), other = f.root.forOrganization(createOrganizationId("org.other"));
  const foreign = createLocalModelRegistryAdapter({filePath: "/synthetic/unused-other.json", documents: other, discovery: {enabled: false}});
  await foreign.registerDownloadedModel({...command(), displayName: "Other organization"});
  const before = await other.readDocument("model-registry", "models.json");
  await f.models.registerDownloadedModelIfCurrent!(await f.request());
  assert.deepEqual(await other.readDocument("model-registry", "models.json"), before);
});

test("unsupported guarded storage and a missing policy factory refuse without changing legacy registration", async () => {
  const f = await fixture(), input = await f.request();
  const plain = createLocalModelRegistryAdapter({filePath: "/synthetic/never-open/models.json", discovery: {enabled: false}});
  await assert.rejects(plain.registerDownloadedModelIfCurrent!(input));
  const missing = createLocalModelRegistryAdapter({...f.options, validationPolicyContext: undefined});
  await assert.rejects(missing.registerDownloadedModelIfCurrent!(input));
  await missing.registerDownloadedModel(command()); assert.equal((await missing.readRecordedModel!(workspaceId, "model.1"))?.displayName, "Original");
});

test("legacy stable IDs preserve both local-path and remote-Model inputs after pure builder extraction", async () => {
  const f = await fixture();
  const local = await f.models.registerDownloadedModel({...command(), modelRecordId: undefined, modelId: undefined, source: "local"});
  const repeated = await f.models.registerDownloadedModel({...command(), modelRecordId: undefined, modelId: undefined, source: "local"});
  const remote = await f.models.registerDownloadedModel({...command(), modelRecordId: undefined});
  assert.equal(local.model.modelRecordId, repeated.model.modelRecordId); assert.notEqual(local.model.modelRecordId, remote.model.modelRecordId);
  const selected = await f.models.readModelDownloadRegistrationSelection!({workspaceId, provider: "huggingface", modelId: "synthetic/model"});
  assert.equal(selected.modelRecordId, remote.model.modelRecordId); assert.ok(selected.revision);
});

test("a withdrawal after the Model write but before owned commit rolls back the entire registration", async () => {
  const f = await fixture();
  const platform: StructuredDocumentStore = {...f.root,
    runInOwnedTransaction<T>(work: (transaction: StructuredDocumentStore) => Promise<T>, beforeCommit: () => void) {
      return f.root.runInOwnedTransaction!(async transaction => {
        const result = await work(transaction); f.deny(); return result;
      }, beforeCommit);
    }};
  const models = createLocalModelRegistryAdapter({...f.options, validationPlatform: {documents: platform, organizationId}});
  await assert.rejects(models.registerDownloadedModelIfCurrent!(await f.request()));
  assert.equal(await f.documents.readDocument("model-registry", "models.json"), undefined);
});

test("duplicate selected records are unknown state and cannot be selected or overwritten", async () => {
  const f = await fixture(), input = await f.request();
  const original = (await f.models.registerDownloadedModel(command())).model;
  await f.documents.writeDocument("model-registry", "models.json", {models: [original, original]});
  const before = await f.documents.readDocument("model-registry", "models.json");
  await assert.rejects(f.selection()); await assert.rejects(f.models.registerDownloadedModelIfCurrent!(input));
  assert.deepEqual(await f.documents.readDocument("model-registry", "models.json"), before);
});
