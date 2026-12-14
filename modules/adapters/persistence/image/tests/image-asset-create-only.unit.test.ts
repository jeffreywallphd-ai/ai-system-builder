import assert from "node:assert/strict";
import {test, type TestContext} from "node:test";
import {DatabaseSync} from "node:sqlite";
import {createInMemoryStructuredDocumentStore, type DocumentMutationAuthority, type DocumentMutationPolicyReader, type StructuredDocumentStore}
  from "../../shared";
import {createSqliteStructuredDocumentStore, migrateLocalSqliteDatabase} from "../../sqlite/sqlite-database";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {createLocalImageAssetRegistryAdapter as create} from "../createLocalImageAssetRegistryAdapter";
import type {CreateImageAssetInput} from "../../../../application/ports/image";

const at = "2026-12-14T00:00:00.000Z", org = createOrganizationId("org.image-create"), ws = createWorkspaceId("workspace.image-create");
const deferred = () => {let resolve!: () => void; const promise = new Promise<void>(r => {resolve = r;}); return {promise, resolve};};
async function fixture(t: TestContext, storage: "Core" | "SQLite") {
  let database: DatabaseSync | undefined;
  if (storage === "SQLite") {database = new DatabaseSync(":memory:"); migrateLocalSqliteDatabase(database); t.after(() => database!.close());}
  const documents = database ? createSqliteStructuredDocumentStore(database) : createInMemoryStructuredDocumentStore();
  await documents.forOrganization(org).writeDocument("image-policy", ws, {allowed: true});
  const state = {current: true, checks: 0, policies: 0, onCurrent() {}, onPolicy: (async (_reader: DocumentMutationPolicyReader) => {})};
  const authority: DocumentMutationAuthority = {
    assertCurrent() {state.checks++; state.onCurrent(); if (!state.current) throw Error("private-synthetic-withdrawal");},
    async assertAllowed(reader) {
      state.policies++; assert.ok(reader); assert.equal(reader.organizationId, undefined);
      assert.deepEqual(Object.keys(reader).sort(), ["forOrganization", "organizationId", "readDocument"]);
      const policy = await reader.forOrganization(org).readDocument<{allowed: boolean}>("image-policy", ws);
      await state.onPolicy(reader); if (policy?.value.allowed !== true) throw Error("private-synthetic-permission");
    },
  };
  const options = {filePath: "unused-image-registry.json", documents, now: () => at, guardedCreation: {organizationId: org, workspaceId: ws, authority}};
  const input: CreateImageAssetInput = {workspaceId: ws, assetId: "image.new", artifactId: "artifacts/new-image", source: "generated",
    metadata: {width: 64, height: 64, seed: 1, model: "synthetic-model", engine: "comfyui"}};
  const read = (owner = org) => documents.forOrganization(owner).readDocument<{assets: Record<string, any>}>(".catalog", "image-assets.json");
  const registry = () => create({...options, documents: documents.forOrganization(org), guardedCreation: undefined});
  return {documents, options, input, state, authority, read, registry};
}
const refuses = (promise: Promise<unknown>) => assert.rejects(promise, /^Error: The new image record could not be confirmed\.$/);

for (const storage of ["Core", "SQLite"] as const) {
  test(`${storage} original create-only image writes exactly one scoped image with its metadata`, async t => {
    const f = await fixture(t, storage), adapter = create(f.options);
    assert.equal(await f.read(), undefined); assert.equal(f.state.policies, 0);
    assert.deepEqual(await adapter.createImageAssetIfAbsent(f.input), {assetId: f.input.assetId});
    const row = (await f.read())!; assert.deepEqual(Object.keys(row.value.assets), [f.input.assetId]);
    const image = await f.registry().getImageAsset(ws, f.input.assetId);
    assert.equal(image?.workspaceId, ws); assert.equal(image?.artifactId, f.input.artifactId);
    assert.deepEqual(image?.metadata, {...f.input.metadata, createdAt: at});
    assert.equal(await f.documents.readDocument(".catalog", "image-assets.json"), undefined);
    assert.ok(f.state.policies > 0 && f.state.checks > f.state.policies);
    const descriptors = await f.registry().listImageAssetDescriptors({workspaceId: ws}); assert.equal(descriptors.items.length, 1);
  });
  test(`${storage} original creation never replaces or adopts an exact or changed saved image`, async t => {
    const f = await fixture(t, storage), adapter = create(f.options); await adapter.createImageAssetIfAbsent(f.input);
    const before = await f.read();
    await refuses(adapter.createImageAssetIfAbsent(f.input));
    await refuses(adapter.createImageAssetIfAbsent({...f.input, artifactId: "artifacts/other", metadata: {width: 128}}));
    assert.deepEqual(await f.read(), before);
  });
  test(`${storage} concurrent creates of one image ID commit only once`, async t => {
    const f = await fixture(t, storage), adapter = create(f.options);
    const outcomes = await Promise.allSettled(Array.from({length: 12}, () => adapter.createImageAssetIfAbsent(f.input)));
    assert.equal(outcomes.filter(row => row.status === "fulfilled").length, 1);
    assert.equal(outcomes.filter(row => row.status === "rejected").length, 11);
    assert.deepEqual(Object.keys((await f.read())!.value.assets), [f.input.assetId]);
  });
  test(`${storage} a foreign-workspace collision cannot overwrite the saved image`, async t => {
    const f = await fixture(t, storage), adapter = create(f.options); await adapter.createImageAssetIfAbsent(f.input);
    const before = await f.read(), other = createWorkspaceId("workspace.other");
    await refuses(adapter.createImageAssetIfAbsent({...f.input, workspaceId: other}));
    const alternate = create({...f.options, guardedCreation: {...f.options.guardedCreation, workspaceId: other}});
    await refuses(alternate.createImageAssetIfAbsent({...f.input, workspaceId: other}));
    assert.deepEqual(await f.read(), before); assert.equal(await f.registry().getImageAsset(other, f.input.assetId), null);
  });
  test(`${storage} identical image IDs in separate organizations remain separate records`, async t => {
    const f = await fixture(t, storage); await create(f.options).createImageAssetIfAbsent(f.input);
    const other = createOrganizationId("org.other"); await f.documents.forOrganization(other).writeDocument("image-policy", ws, {allowed: true});
    const authority: DocumentMutationAuthority = {assertCurrent() {}, async assertAllowed(reader) {
      assert.equal((await reader!.forOrganization(other).readDocument<{allowed: boolean}>("image-policy", ws))!.value.allowed, true);
    }};
    await create({...f.options, guardedCreation: {organizationId: other, workspaceId: ws, authority}})
      .createImageAssetIfAbsent({...f.input, artifactId: "artifacts/other-organization"});
    assert.equal((await f.read())!.value.assets[f.input.assetId].artifactId, f.input.artifactId);
    assert.equal((await f.read(other))!.value.assets[f.input.assetId].artifactId, "artifacts/other-organization");
    assert.equal(await f.documents.readDocument(".catalog", "image-assets.json"), undefined);
  });
  test(`${storage} current readonly permission denial changes no image data and hides diagnostics`, async t => {
    const f = await fixture(t, storage); await f.documents.forOrganization(org).writeDocument("image-policy", ws, {allowed: false});
    await refuses(create(f.options).createImageAssetIfAbsent(f.input)); assert.equal(await f.read(), undefined);
  });
  test(`${storage} queued creation rechecks currentness after the actual metadata queue`, async t => {
    const f = await fixture(t, storage), entered = deferred(), release = deferred(), checked = deferred();
    f.state.onCurrent = () => checked.resolve(); const adapter = create(f.options);
    const blocker = f.documents.runInTransaction(async () => {entered.resolve(); await release.promise;}); await entered.promise;
    const pending = refuses(adapter.createImageAssetIfAbsent(f.input));
    try {await checked.promise; f.state.current = false; release.resolve(); await blocker; await pending;}
    finally {release.resolve(); await blocker; await pending;}
    assert.equal(await f.read(), undefined);
  });
  test(`${storage} withdrawal while readonly policy waits rolls back without publication`, async t => {
    const f = await fixture(t, storage), entered = deferred(), gate = deferred();
    f.state.onPolicy = async () => {entered.resolve(); await gate.promise;};
    const pending = refuses(create(f.options).createImageAssetIfAbsent(f.input));
    try {await entered.promise; f.state.current = false; gate.resolve(); await pending;}
    finally {gate.resolve(); await pending;}
    assert.equal(await f.read(), undefined);
  });
  test(`${storage} caller mutation during policy wait cannot redirect the captured image record`, async t => {
    const f = await fixture(t, storage), entered = deferred(), gate = deferred(), request = structuredClone(f.input);
    f.state.onPolicy = async () => {entered.resolve(); await gate.promise;};
    const pending = create(f.options).createImageAssetIfAbsent(request);
    try {
      await entered.promise; request.assetId = "image.redirected"; request.artifactId = "artifacts/redirected"; request.metadata!.width = 128;
      gate.resolve(); assert.deepEqual(await pending, {assetId: f.input.assetId});
    } finally {gate.resolve(); await pending.catch(() => {});}
    const saved = (await f.read())!.value.assets;
    assert.deepEqual(Object.keys(saved), [f.input.assetId]); assert.equal(saved[f.input.assetId].artifactId, f.input.artifactId);
    assert.equal(saved[f.input.assetId].metadata.width, 64);
  });
  test(`${storage} actual precommit withdrawal rolls back an already written transaction view`, async t => {
    const f = await fixture(t, storage), original = f.documents.runInOwnedTransaction!; let writes = 0;
    f.documents.runInOwnedTransaction = (work, beforeCommit) => original.call(f.documents, async transaction => {
      const result = await work(transaction);
      const privateView = await transaction.forOrganization(org).readDocument<{assets: Record<string, unknown>}>(".catalog", "image-assets.json");
      if (privateView?.value.assets[f.input.assetId]) writes++;
      f.state.current = false; return result;
    }, beforeCommit) as ReturnType<typeof work>;
    await refuses(create(f.options).createImageAssetIfAbsent(f.input)); assert.ok(writes > 0); assert.equal(await f.read(), undefined);
  });
  test(`${storage} source and policy substitution during permission waits cannot redirect a write`, async t => {
    const f = await fixture(t, storage), replacement = createInMemoryStructuredDocumentStore();
    f.state.onPolicy = async () => {f.options.documents = replacement;};
    await refuses(create(f.options).createImageAssetIfAbsent(f.input)); assert.equal(await f.read(), undefined);
    assert.equal(await replacement.forOrganization(org).readDocument(".catalog", "image-assets.json"), undefined);
    const g = await fixture(t, storage); g.state.onPolicy = async () => {g.authority.assertCurrent = () => {};};
    await refuses(create(g.options).createImageAssetIfAbsent(g.input)); assert.equal(await g.read(), undefined);
  });
  test(`${storage} changed scope or active replacement guard is refused without property hooks`, async t => {
    const f = await fixture(t, storage); let hooks = 0;
    const adapter = create(f.options);
    f.state.onPolicy = async () => {
      f.options.guardedCreation.authority = Object.defineProperty({}, "assertCurrent", {get() {hooks++; throw Error();}}) as DocumentMutationAuthority;
    };
    await refuses(adapter.createImageAssetIfAbsent(f.input)); assert.equal(hooks, 0); assert.equal(await f.read(), undefined);
  });
  test(`${storage} lost acknowledgement after actual commit preserves the record and denies adoption`, async t => {
    const f = await fixture(t, storage), original = f.documents.runInOwnedTransaction!; let calls = 0;
    f.documents.runInOwnedTransaction = async (work, beforeCommit) => {
      calls++; await original.call(f.documents, work, beforeCommit); throw Error("private-synthetic-lost-ack");
    };
    const adapter = create(f.options); await refuses(adapter.createImageAssetIfAbsent(f.input)); const saved = await f.read(); assert.ok(saved);
    await refuses(adapter.createImageAssetIfAbsent(f.input)); assert.equal(calls, 2); assert.deepEqual(await f.read(), saved);
  });
  test(`${storage} ordinary registration remains an independent compatible update API`, async t => {
    const f = await fixture(t, storage); await create(f.options).createImageAssetIfAbsent(f.input);
    const ordinary = f.registry(); await ordinary.registerImageAsset({...f.input, artifactId: "artifacts/ordinary-update", metadata: {prompt: "Synthetic caption"}});
    assert.equal((await ordinary.getImageAsset(ws, f.input.assetId))!.artifactId, "artifacts/ordinary-update");
    assert.equal((await ordinary.getImageAsset(ws, f.input.assetId))!.metadata.prompt, "Synthetic caption");
  });
}

test("malformed, foreign and active create input is refused before original policy", async t => {
  const f = await fixture(t, "Core"), adapter = create(f.options); let hooks = 0;
  for (const patch of [{assetId: "constructor"}, {assetId: "__proto__"}, {assetId: "../other"}, {assetId: ""},
    {artifactId: "../other"}, {artifactId: "https://invalid.example/a"}, {artifactId: "ARTIFACTS/UPPER"},
    {source: "other"}, {workspaceId: "../workspace"}, {metadata: {extra: true}}, {metadata: {width: Infinity}},
    {metadata: {height: 0}}, {metadata: {prompt: "x".repeat(10_001)}}, {metadata: {createdAt: "invalid"}}, {extra: true}])
    await refuses(adapter.createImageAssetIfAbsent({...f.input, ...patch} as CreateImageAssetInput));
  for (const input of [Object.defineProperty({...f.input}, "assetId", {get() {hooks++; throw Error();}, enumerable: true}),
    new Proxy(f.input, {getPrototypeOf() {hooks++; throw Error();}})]) await refuses(adapter.createImageAssetIfAbsent(input));
  assert.equal(hooks, 0); assert.equal(f.state.policies, 0); assert.equal(await f.read(), undefined);
});
test("missing, scoped-wrapper and active original metadata owners cannot downgrade creation", async t => {
  const f = await fixture(t, "Core");
  for (const documents of [undefined, f.documents.forOrganization(org), {...f.documents, runInOwnedTransaction: undefined}])
    await refuses(create({...f.options, documents: documents as StructuredDocumentStore}).createImageAssetIfAbsent(f.input));
  let hooks = 0; const active = {...f.documents}; Object.defineProperty(active, "runInOwnedTransaction", {get() {hooks++; throw Error();}});
  await refuses(create({...f.options, documents: active}).createImageAssetIfAbsent(f.input));
  await refuses(create({...f.options, guardedCreation: undefined}).createImageAssetIfAbsent(f.input));
  assert.equal(hooks, 0); assert.equal(f.state.policies, 0); assert.equal(await f.read(), undefined);
});
test("malformed existing image maps are retained instead of repaired or adopted", async t => {
  const f = await fixture(t, "Core");
  for (const value of [{assets: []}, {assets: null}, {assets: {}, unknownVersion: 99}]) {
    await f.documents.forOrganization(org).writeDocument(".catalog", "image-assets.json", value); const saved = await f.read();
    await refuses(create(f.options).createImageAssetIfAbsent(f.input)); assert.deepEqual(await f.read(), saved);
  }
});
test("permission results stay boxed and unsupported promise hooks cannot grant creation", async t => {
  const f = await fixture(t, "Core"); let hooks = 0; const value = {}, original = Promise.resolve(value);
  Object.defineProperty(value, "then", {get() {hooks++; throw Error();}});
  f.authority.assertAllowed = () => original as unknown as Promise<void>;
  await refuses(create(f.options).createImageAssetIfAbsent(f.input)); assert.equal(hooks, 0); assert.equal(await f.read(), undefined);
  const g = await fixture(t, "Core"); let reject!: (reason: Error) => void;
  const pending = new Promise<void>((_, fail) => {reject = fail;}); Object.defineProperty(pending, "then", {get() {hooks++; throw Error();}});
  g.authority.assertAllowed = () => pending;
  await refuses(create(g.options).createImageAssetIfAbsent(g.input)); reject(Error("private-synthetic-late")); await new Promise(resolve => setImmediate(resolve));
  assert.equal(hooks, 0); assert.equal(await g.read(), undefined);
});
test("clock and currentness callbacks cannot change the captured metadata destination", async t => {
  const f = await fixture(t, "Core"), other = createInMemoryStructuredDocumentStore();
  f.options.now = () => {f.options.documents = other; return at;};
  await refuses(create(f.options).createImageAssetIfAbsent(f.input)); assert.equal(await f.read(), undefined);
  assert.equal(await other.forOrganization(org).readDocument(".catalog", "image-assets.json"), undefined);
  const g = await fixture(t, "Core"); g.state.onCurrent = () => {g.options.guardedCreation.workspaceId = createWorkspaceId("workspace.other");};
  await refuses(create(g.options).createImageAssetIfAbsent(g.input)); assert.equal(await g.read(), undefined);
});
test("currentness must be synchronous; its rejected original Promise is consumed without authorizing a write", async t => {
  const f = await fixture(t, "Core");
  f.authority.assertCurrent = (() => Promise.reject(Error("private-synthetic-current"))) as unknown as () => void;
  await refuses(create(f.options).createImageAssetIfAbsent(f.input)); await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.state.policies, 0); assert.equal(await f.read(), undefined);
});
