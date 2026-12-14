import assert from "node:assert/strict";
import test from "node:test";
import {readFile, readdir, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {existsSync} from "node:fs";
import {createHash, randomUUID} from "node:crypto";
import {imageImportFixture, generatedPng, instrumentImageImportStore} from "./headless-image-output-import.fixture";
import {composeApprovedImageOutputImport} from "../headlessImageOutputImport";
import type {HeadlessAutomationInvocation} from "../../../../application/ports/headless-automation";
import type {StructuredDocumentStore} from "../../../../adapters/persistence/shared";

for (const storage of ["Core", "SQLite"] as const) {
  test(`${storage} original image import persists exact PNG artifacts before new images and replays once`, async t => {
    const f = await imageImportFixture(t, storage, 2), result = await f.run();
    assert.equal(result.kind, "imported"); if (result.kind !== "imported") return;
    assert.equal(result.replayed, false); assert.equal(result.images.length, 2);
    assert.equal(result.taskId, f.reviewed.taskId); assert.equal(result.reviewDigest, f.reviewed.reviewDigest);
    const records = await f.records(); assert.equal(records.catalog.length, 2); assert.equal(records.bindings.length, 2); assert.equal(Object.keys(records.assets).length, 2);
    for (const image of result.images) {
      const asset = await f.registry.getImageAsset(f.query.target.scope.workspaceId, image.assetId); assert.ok(asset);
      assert.equal(asset.artifactId, image.artifactId); assert.equal(asset.source, "generated");
      assert.equal(asset.metadata.width, 64); assert.equal(asset.metadata.height, 64); assert.equal(asset.metadata.prompt, undefined);
      const binding = records.bindings.find((value: any) => value.artifactId === image.artifactId) as {backing: {locator: string}};
      assert.deepEqual(await readFile(join(f.artifacts, binding.backing.locator)), f.bytes[image.index]);
    }
    const count = f.retained.length, replay = await f.run();
    assert.equal(replay.kind, "imported"); if (replay.kind === "imported") {assert.equal(replay.replayed, true); assert.deepEqual(replay.images, result.images);}
    assert.equal(f.retained.length, count + 1, "replay retains only its current metadata command, never another file/image invocation"); assert.deepEqual(await f.records(), records);
    assert.equal(f.app.native.submissions, 1); await f.assertOriginals();
    for (const value of [f.directory, "synthetic-0.png", "synthetic.prompt", f.f.prompt, "synthetic.safetensors"]) assert.equal(JSON.stringify(result).includes(value), false);
    assert.equal(await f.app.authority.allowsAutomaticFinalization(f.started.nativeRequestId, f.query.target.scope.workspaceId), false);
  });

  test(`${storage} image import orders separate selected steps using actual saved predecessor proof`, async t => {
    const f = await imageImportFixture(t, storage, 2, true), second = {...f.query, step: 2};
    assert.equal((await f.importer.runApproved(second, () => true)).kind, "denied");
    const first = await f.run(); assert.equal(first.kind, "imported"); if (first.kind === "imported") assert.deepEqual(first.images.map(image => image.index), [0]);
    const next = await f.importer.runApproved(second, () => true); assert.equal(next.kind, "imported");
    if (next.kind === "imported") assert.deepEqual(next.images.map(image => image.index), [1]);
    assert.equal((await f.records()).catalog.length, 2); await f.assertOriginals();
  });

  test(`${storage} known artifact acknowledgement resumes image creation without copying again`, async t => {
    const f = await imageImportFixture(t, storage); let withdraw = true;
    const documents = instrumentImageImportStore(f.f.documents, {afterCommit(writes) {
      if (withdraw && writes.includes(".catalog/artifact-storage-bindings.ndjson")) {withdraw = false; f.state.allowed = false;}
    }});
    const owner = composeApprovedImageOutputImport({...f.options, documents});
    assert.equal((await owner.runApproved(f.query, () => true)).kind, "unconfirmed");
    const partial = await f.records(); assert.equal(partial.catalog.length, 1); assert.equal(partial.bindings.length, 1); assert.equal(Object.keys(partial.assets).length, 0);
    const copies = f.retained.length; f.state.allowed = true;
    const result = await owner.runApproved(f.query, () => true); assert.equal(result.kind, "imported");
    assert.equal(f.retained.length, copies + 2, "only fresh metadata and image frames are retained, never another byte publisher");
    assert.equal((await f.records()).catalog.length, 1); assert.equal(Object.keys((await f.records()).assets).length, 1); await f.assertOriginals();
  });

  for (const lost of ["artifact-storage-bindings.ndjson", "image-assets.json"]) {
    test(`${storage} lost ${lost} commit acknowledgement preserves data and refuses unsafe reissue`, async t => {
      const f = await imageImportFixture(t, storage); let lostOnce = false;
      const documents = instrumentImageImportStore(f.f.documents, {afterCommit(writes) {
        if (!lostOnce && writes.includes(`.catalog/${lost}`)) {lostOnce = true; throw Error("Synthetic lost acknowledgement");}
      }});
      const owner = composeApprovedImageOutputImport({...f.options, documents});
      assert.equal((await owner.runApproved(f.query, () => true)).kind, "unconfirmed"); assert.equal(lostOnce, true);
      const preserved = await f.records(), frames = f.retained.length;
      assert.equal(preserved.catalog.length, 1); assert.equal(preserved.bindings.length, 1);
      assert.equal(Object.keys(preserved.assets).length, lost === "image-assets.json" ? 1 : 0);
      assert.equal((await owner.runApproved(f.query, () => true)).kind, "unconfirmed");
      assert.equal(f.retained.length, frames + 1, "uncertain replay retains its metadata command only"); assert.deepEqual(await f.records(), preserved); await f.assertOriginals();
    });
  }

  test(`${storage} image-create guard rechecks original artifact metadata and rolls back on withdrawal`, async t => {
    const f = await imageImportFixture(t, storage); let withdrew = false;
    const documents = instrumentImageImportStore(f.f.documents, {write(namespace, key) {
      if (namespace === ".catalog" && key === "image-assets.json") {withdrew = true; f.f.state.current = false;}
    }});
    const owner = composeApprovedImageOutputImport({...f.options, documents});
    assert.equal((await owner.runApproved(f.query, () => f.f.state.current)).kind, "unconfirmed"); assert.equal(withdrew, true);
    f.f.state.current = true; const saved = await f.records();
    assert.equal(saved.catalog.length, 1); assert.equal(saved.bindings.length, 1); assert.equal(Object.keys(saved.assets).length, 0);
    assert.equal((await owner.runApproved(f.query, () => true)).kind, "unconfirmed"); assert.deepEqual(await f.records(), saved); await f.assertOriginals();
  });

  test(`${storage} existing image collisions never overwrite or adopt an ordinary image`, async t => {
    const f = await imageImportFixture(t, storage);
    const identity = createHash("sha256").update(JSON.stringify([f.query.target.scope, f.query.target.hostIncarnationId, f.reviewed.taskId, 0])).digest("hex");
    const assetId = `img-${identity}`;
    await f.registry.registerImageAsset({workspaceId: f.query.target.scope.workspaceId, assetId, artifactId: "artifacts/existing", source: "uploaded"});
    const original = await f.registry.getImageAsset(f.query.target.scope.workspaceId, assetId);
    assert.equal((await f.run()).kind, "unconfirmed"); assert.deepEqual(await f.registry.getImageAsset(f.query.target.scope.workspaceId, assetId), original);
    assert.equal((await f.run()).kind, "unconfirmed"); assert.equal(Object.keys((await f.records()).assets).length, 1); await f.assertOriginals();
  });
}

test("image import refuses a missing, stale, foreign or revoked decision without copying bytes", async t => {
  const f = await imageImportFixture(t);
  for (const query of [{...f.query, approvalRevision: 1}, {...f.query, step: 2},
    {...f.query, target: {...f.query.target, hostIncarnationId: randomUUID()}},
    ...["organizationId", "workspaceId", "principalId", "registeredClientId"].map(key => ({...f.query, target: {...f.query.target,
      scope: {...f.query.target.scope, [key]: key === "registeredClientId" ? randomUUID() : "scope.foreign"}}}))]) {
    assert.equal((await f.importer.runApproved(query, () => true)).kind, "denied");
  }
  f.state.allowed = false; assert.equal((await f.run()).kind, "denied"); f.state.allowed = true;
  assert.ok((await f.decide({kind: "revoke"}, 2)).ok); assert.equal((await f.run()).kind, "denied");
  assert.deepEqual(await f.records(), {catalog: [], bindings: [], assets: {}}); assert.deepEqual(await readdir(f.artifacts), []); await f.assertOriginals();
});

test("changed PNG bytes cannot be imported under their earlier review and no metadata is registered", async t => {
  const f = await imageImportFixture(t); await writeFile(join(f.output, "synthetic-0.png"), generatedPng(1));
  assert.equal((await f.run()).kind, "unconfirmed"); assert.deepEqual(await f.records(), {catalog: [], bindings: [], assets: {}});
  assert.equal((await f.run()).kind, "unconfirmed", "an issued unknown copy is not repeated");
  assert.equal(f.app.native.submissions, 1);
});

test("closed, withdrawn or substituted image import sources cannot issue file work", async t => {
  const f = await imageImportFixture(t);
  f.f.state.current = false; assert.equal((await f.run()).kind, "denied"); f.f.state.current = true;
  const options = {...f.options}; const owner = composeApprovedImageOutputImport(options);
  options.authorize = async () => true; assert.equal((await owner.runApproved(f.query, () => true)).kind, "denied");
  f.importer.closeAdmission(); assert.equal((await f.run()).kind, "denied");
  assert.deepEqual(await readdir(f.artifacts), []); assert.deepEqual(await f.records(), {catalog: [], bindings: [], assets: {}});
});

test("same original image has one active import and concurrent calls cannot duplicate it", async t => {
  const f = await imageImportFixture(t), replies = await Promise.all([f.run(), f.run()]);
  assert.equal(replies.filter(row => row.kind === "imported").length, 1); assert.ok(replies.some(row => row.kind === "busy"));
  const records = await f.records(); assert.equal(records.catalog.length, 1); assert.equal(records.bindings.length, 1); assert.equal(Object.keys(records.assets).length, 1);
  await f.assertOriginals();
});

test("a new original review invalidates the old exact selection before import", async t => {
  const f = await imageImportFixture(t); await writeFile(join(f.output, "synthetic-0.png"), generatedPng(1));
  const newer = await f.review.run({hostIncarnationId: f.query.target.hostIncarnationId, workspaceId: f.query.target.scope.workspaceId, taskId: f.reviewed.taskId}, f.query.target.scope, () => true);
  assert.equal(newer.kind, "reviewed"); if (newer.kind === "reviewed") assert.notEqual(newer.reviewDigest, f.reviewed.reviewDigest);
  assert.equal((await f.run()).kind, "denied"); assert.deepEqual(await f.records(), {catalog: [], bindings: [], assets: {}}); assert.deepEqual(await readdir(f.artifacts), []);
});

test("image import must retain original local IO before entry and creates nothing when refused", async t => {
  const f = await imageImportFixture(t), previous = f.retained.length; f.state.retains = false;
  assert.equal((await f.run()).kind, "unconfirmed"); assert.equal(f.retained.length, previous);
  assert.deepEqual(await f.records(), {catalog: [], bindings: [], assets: {}}); assert.deepEqual(await readdir(f.artifacts), []); await f.assertOriginals();
});

test("known image replay rechecks actual metadata and current permission", async t => {
  const f = await imageImportFixture(t), saved = await f.run(); assert.equal(saved.kind, "imported"); if (saved.kind !== "imported") return;
  f.state.allowed = false; assert.equal((await f.run()).kind, "denied"); f.state.allowed = true;
  const records = await f.records(), first = saved.images[0]!;
  await f.f.scoped.writeDocument(".catalog", "image-assets.json", {assets: {...records.assets, [first.assetId]: {...records.assets[first.assetId], artifactId: "artifacts/changed"}}});
  const changed = await f.records(), frames = f.retained.length;
  assert.equal((await f.run()).kind, "unconfirmed"); assert.equal(f.retained.length, frames + 1); assert.deepEqual(await f.records(), changed); await f.assertOriginals();
});

test("a later selected image failure preserves the earlier known image without repeating it", async t => {
  const f = await imageImportFixture(t, "Core", 2); await writeFile(join(f.output, "synthetic-1.png"), generatedPng());
  assert.equal((await f.run()).kind, "unconfirmed"); const partial = await f.records(), frames = f.retained.length;
  assert.equal(partial.catalog.length, 1); assert.equal(partial.bindings.length, 1); assert.equal(Object.keys(partial.assets).length, 1);
  assert.equal((await f.run()).kind, "unconfirmed"); assert.equal(f.retained.length, frames + 1); assert.deepEqual(await f.records(), partial);
  assert.deepEqual(await readFile(join(f.output, "synthetic-0.png")), f.bytes[0]);
});

test("organization-scoped image storage keeps logical references and the existing physical prefix", async t => {
  const f = await imageImportFixture(t), owner = composeApprovedImageOutputImport({...f.options, organizationScopedStorage: true});
  const result = await owner.runApproved(f.query, () => true); assert.equal(result.kind, "imported"); if (result.kind !== "imported") return;
  const binding = (await f.records()).bindings[0] as {backing: {locator: string}};
  assert.equal(binding.backing.locator.startsWith("organizations/"), false);
  assert.deepEqual(await readFile(join(f.artifacts, "organizations", f.query.target.scope.organizationId, binding.backing.locator)), f.bytes[0]); await f.assertOriginals();
});

for (const selected of [1, 2, 3]) {
  test(`original image IO rejects registration callback reentry at frame ${selected}`, async t => {
    const f = await imageImportFixture(t); let registrations = 0;
    const probes: Promise<PromiseSettledResult<unknown>[]>[] = [];
    const originals = {retainOriginalInvocation(invocation: HeadlessAutomationInvocation<unknown>) {
      registrations++;
      if (registrations === selected) probes.push(Promise.allSettled([invocation.invoke()]));
      return f.options.originals.retainOriginalInvocation(invocation);
    }};
    const owner = composeApprovedImageOutputImport({...f.options, originals}), result = await owner.runApproved(f.query, () => true);
    assert.equal(probes.length, 1); assert.equal((await probes[0]!)[0]?.status, "rejected");
    if (selected < 3) {assert.equal(result.kind, "imported"); assert.equal(Object.keys((await f.records()).assets).length, 1);}
    else {assert.equal(result.kind, "unconfirmed"); assert.deepEqual(await f.records(), {catalog: [], bindings: [], assets: {}}); assert.deepEqual(await readdir(f.artifacts), []);}
    await f.assertOriginals();
  });
}

test("image creation refuses artifact metadata changed after its known commit", async t => {
  const f = await imageImportFixture(t); let changed = false;
  const documents = instrumentImageImportStore(f.f.documents, {async afterCommit(writes) {
    if (!changed && writes.includes(".catalog/artifact-storage-bindings.ndjson")) {
      changed = true; const original = await f.f.scoped.readDocument<Array<Record<string, unknown>>>(".catalog", "artifact-catalog.ndjson"); assert.ok(original);
      await f.f.scoped.writeDocument(".catalog", "artifact-catalog.ndjson", original.value.map(record => ({...record, sizeBytes: 1})), {expectedRevision: original.revision});
    }
  }});
  const owner = composeApprovedImageOutputImport({...f.options, documents});
  assert.equal((await owner.runApproved(f.query, () => true)).kind, "unconfirmed"); assert.equal(changed, true);
  const preserved = await f.records(); assert.equal(Object.keys(preserved.assets).length, 0); assert.equal(preserved.bindings.length, 1);
  assert.equal((await owner.runApproved(f.query, () => true)).kind, "unconfirmed"); assert.deepEqual(await f.records(), preserved); await f.assertOriginals();
});

test("a supplied import clock cannot bypass caller withdrawal", async t => {
  const f = await imageImportFixture(t), owner = composeApprovedImageOutputImport({...f.options, now() {f.f.state.current = false; return 1000;}});
  assert.equal((await owner.runApproved(f.query, () => f.f.state.current)).kind, "denied");
  f.f.state.current = true; assert.deepEqual(await f.records(), {catalog: [], bindings: [], assets: {}}); assert.deepEqual(await readdir(f.artifacts), []); await f.assertOriginals();
});

test("modified original metadata Promise remains owned until its actual transaction finishes", async t => {
  const f = await imageImportFixture(t), owned = f.f.documents.runInOwnedTransaction!.bind(f.f.documents);
  const identity = createHash("sha256").update(JSON.stringify([f.query.target.scope, f.query.target.hostIncarnationId, f.reviewed.taskId, 0])).digest("hex").slice(0, 32);
  const destination = join(f.artifacts, "workspaces", f.query.target.scope.workspaceId, "artifacts/images/generated", identity);
  let signal!: () => void, release!: () => void;
  const started = new Promise<void>(resolve => {signal = resolve;}), gate = new Promise<void>(resolve => {release = resolve;});
  t.after(release);
  let selected = false, thenCalls = 0, done: Promise<unknown> | undefined;
  const documents = {...f.f.documents, runInOwnedTransaction<T>(visit: (owner: StructuredDocumentStore) => Promise<T>, beforeCommit: () => void): Promise<T> {
    if (selected || !existsSync(destination)) return owned(visit, beforeCommit);
    selected = true;
    const original = owned(async owner => {const value = await visit(owner); signal(); await gate; return value;}, beforeCommit);
    done = new Promise(resolve => {Reflect.apply(Promise.prototype.then, original, [() => resolve(true), () => resolve(false)]);});
    Object.defineProperty(original, "then", {value: () => {thenCalls++; throw Error("The unknown then hook must not run.");}});
    return original;
  }};
  const owner = composeApprovedImageOutputImport({...f.options, documents}), operation = owner.runApproved(f.query, () => true);
  try {
    await started; assert.equal((await operation).kind, "unconfirmed");
    assert.ok((await Promise.all(f.retained.map(original => original.isSettled()))).some(value => value === false),
      "the real paused transaction must hold original IO after the reply");
    assert.equal(thenCalls, 0);
  } finally {release(); await done; await operation;}
  for (const original of f.retained) assert.equal(await original.isSettled(), true, "release joins actual completion, not the reply");
});

for (const registration of [1, 2, 3, 4, 5, 6]) {
  test(`withdrawal after original image IO registration ${registration} leaves no unentered lifetime`, async t => {
    const f = await imageImportFixture(t); let count = 0;
    const originals = {retainOriginalInvocation(original: HeadlessAutomationInvocation<unknown>) {
      count++; const accepted = f.options.originals.retainOriginalInvocation(original);
      if (count === registration) f.f.state.current = false; return accepted;
    }};
    const owner = composeApprovedImageOutputImport({...f.options, originals});
    await owner.runApproved(f.query, () => f.f.state.current);
    for (const original of f.retained) assert.equal(await original.isSettled(), true,
      "known no-start withdrawal must enter the original close path without a file effect");
  });
}
