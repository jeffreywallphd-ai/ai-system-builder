import assert from "node:assert/strict";
import fsPromises, { mkdtemp, mkdir, rm, writeFile, readdir } from "node:fs/promises";
import {syncBuiltinESMExports} from "node:module";
import { tmpdir } from "node:os";
import { join, resolve, dirname, basename } from "node:path";
import test from "node:test";

import {
  mutateDocumentRecord,
  readDocumentRecord,
  type DocumentMutationAuthority,
  type DocumentMutationPolicyReader,
} from "../document-record-persistence";
import { createInMemoryStructuredDocumentStore } from "../in-memory-structured-document-store";
import type {StructuredDocument} from "../structured-document-store";
import {createOrganizationId} from "../../../../contracts/organization";

const deferred = () => {let release!: () => void; const promise = new Promise<void>(r => {release = r;}); return {promise, release};};
const authority = (current: () => boolean): DocumentMutationAuthority => ({
  assertCurrent() {if (!current()) throw new Error("Original authority withdrawn");}, async assertAllowed() {if (!current()) throw new Error("Original authority withdrawn");},
});

test("platform-owned guarded writes keep root policy reads separate from the exact organization record", async () => {
  const root = createInMemoryStructuredDocumentStore(), org = createOrganizationId("org.record"), other = createOrganizationId("org.other");
  await root.writeDocument("policy", "allowed", {allowed: true});
  for (const documents of [root, root.forOrganization(org), root.forOrganization(other)]) await documents.writeDocument("guarded", "row.json", {value: 1});
  const options = {authority: {assertCurrent() {}, async assertAllowed(reader?: DocumentMutationPolicyReader) {
    assert.equal(reader!.organizationId, undefined); assert.equal((await reader!.readDocument<{allowed: boolean}>("policy", "allowed"))!.value.allowed, true);
  }}, documentOrganizationId: org};
  await mutateDocumentRecord({rootDirectory: ".", documents: root}, "guarded/row.json", {value: 0},
    value => ({value: {value: value.value + 1}, result: undefined}), options);
  assert.deepEqual((await root.forOrganization(org).readDocument("guarded", "row.json"))!.value, {value: 2});
  for (const documents of [root, root.forOrganization(other)]) assert.deepEqual((await documents.readDocument("guarded", "row.json"))!.value, {value: 1});
  for (const options of [{documentOrganizationId: org}, {authority: authority(() => true), documentOrganizationId: null as never}])
    await assert.rejects(mutateDocumentRecord({rootDirectory: ".", documents: root}, "guarded/row.json", {}, value => ({value, result: undefined}), options));
  await assert.rejects(mutateDocumentRecord({rootDirectory: ".", documents: root.forOrganization(org)}, "guarded/row.json", {},
    value => ({value, result: undefined}), {authority: authority(() => true), documentOrganizationId: org}));
});

test("original policy partition selection rejects malformed identifiers before native dispatch", async () => {
  const documents = createInMemoryStructuredDocumentStore(), org = createOrganizationId("org.synthetic");
  const owned = documents.runInOwnedTransaction!; let selections = 0;
  documents.runInOwnedTransaction = (work, beforeCommit) => owned.call(documents, async transaction => {
    const select = transaction.forOrganization;
    transaction.forOrganization = id => {selections++; return select.call(transaction, id);};
    return work(transaction);
  }, beforeCommit) as ReturnType<typeof work>;
  await mutateDocumentRecord({rootDirectory: ".", documents}, "guarded/row.json", {value: 0},
    () => ({value: {value: 1}, result: undefined}), {authority: {assertCurrent() {}, async assertAllowed(reader) {
      assert.ok(reader); assert.equal(reader.forOrganization(org).organizationId, org);
      for (const id of [undefined, null, "", 123, {}]) assert.throws(() => reader.forOrganization(id as never));
    }}});
  assert.equal(selections, 1);
});

test("owned authorization reads current permission through its attempt-local readonly reader", async () => {
  const documents = createInMemoryStructuredDocumentStore();
  await documents.writeDocument("guarded", "permission.json", {allowed: true});
  let retained: DocumentMutationPolicyReader | undefined;
  const control: DocumentMutationAuthority = {assertCurrent() {}, async assertAllowed(reader) {
    assert.ok(reader); retained = reader;
    assert.deepEqual(Object.keys(reader).sort(), ["forOrganization", "organizationId", "readDocument"]);
    assert.equal((await reader.readDocument<{allowed: boolean}>("guarded", "permission.json"))!.value.allowed, true);
  }};
  await mutateDocumentRecord({rootDirectory: ".", documents}, "guarded/row.json", {value: 0},
    value => ({value: {value: value.value + 1}, result: undefined}), {authority: control});
  assert.deepEqual((await documents.readDocument("guarded", "row.json"))!.value, {value: 1});
  await assert.rejects(async () => retained!.readDocument("guarded", "permission.json"));
});

test("unfinished original policy reads are drained and denied before any mutation or commit", async () => {
  const documents = createInMemoryStructuredDocumentStore(); await documents.writeDocument("guarded", "row.json", {value: 1});
  const owned = documents.runInOwnedTransaction!, held = deferred(), entered = deferred(); let mutations = 0, reads = 0;
  documents.runInOwnedTransaction = (work, beforeCommit) => owned.call(documents, async transaction => {
    const read = transaction.readDocument;
    transaction.readDocument = async <T>(namespace: string, key: string) => {
      if (++reads === 2) {entered.release(); await held.promise;}
      return Reflect.apply(read, transaction, [namespace, key]) as Promise<StructuredDocument<T> | undefined>;
    };
    return work(transaction);
  }, beforeCommit) as ReturnType<typeof work>;
  const control: DocumentMutationAuthority = {assertCurrent() {}, async assertAllowed(reader) {void reader!.readDocument("guarded", "row.json");}};
  const pending = mutateDocumentRecord({rootDirectory: ".", documents}, "guarded/row.json", {value: 0},
    () => {mutations++; return {value: {value: 2}, result: undefined};}, {authority: control});
  let settled = false; void pending.then(() => {settled = true;}, () => {settled = true;});
  await entered.promise; await new Promise<void>(done => setImmediate(done));
  assert.equal(settled, false); assert.equal(mutations, 0);
  held.release(); await assert.rejects(pending);
  assert.equal(mutations, 0); assert.deepEqual((await documents.readDocument("guarded", "row.json"))!.value, {value: 1});
});

test("guarded mutation rechecks the original authority after its actual transaction queue", async () => {
  const documents = createInMemoryStructuredDocumentStore(); await documents.writeDocument("guarded", "row.json", {value: 1});
  const held = deferred(), entered = deferred(), checked = deferred(); let allowed = true, mutations = 0;
  const blocker = documents.runInTransaction(async () => {entered.release(); await held.promise;}); await entered.promise;
  const control = authority(() => allowed), original = control.assertCurrent;
  control.assertCurrent = () => {original(); checked.release();};
  const pending = mutateDocumentRecord({rootDirectory: ".", documents}, "guarded/row.json", {value: 0},
    value => {mutations++; return {value: {value: value.value + 1}, result: undefined};}, {authority: control});
  await checked.promise; allowed = false; held.release(); await blocker; await assert.rejects(pending);
  assert.equal(mutations, 0); assert.deepEqual((await documents.readDocument("guarded", "row.json"))!.value, {value: 1});
});

test("original owned commit fence rolls back a transaction whose mutation already wrote its private view", async () => {
  const documents = createInMemoryStructuredDocumentStore(); await documents.writeDocument("guarded", "row.json", {value: 1});
  let allowed = true, mutations = 0; const owned = documents.runInOwnedTransaction!;
  documents.runInOwnedTransaction = (work, beforeCommit) => owned.call(documents, async transaction => {
    const result = await work(transaction); allowed = false; return result;
  }, beforeCommit) as ReturnType<typeof work>;
  await assert.rejects(mutateDocumentRecord({rootDirectory: ".", documents}, "guarded/row.json", {value: 0},
    () => {mutations++; return {value: {value: 2}, result: undefined};}, {authority: authority(() => allowed)}));
  assert.equal(mutations, 1); assert.deepEqual((await documents.readDocument("guarded", "row.json"))!.value, {value: 1});
});

test("guarded mutation refuses an absent or active owned transaction instead of borrowing ordinary DB writes", async () => {
  const documents = createInMemoryStructuredDocumentStore(); await documents.writeDocument("guarded", "row.json", {value: 1});
  const {runInOwnedTransaction: _owned, ...ordinary} = documents; let mutations = 0, getters = 0;
  const change = () => {mutations++; return {value: {value: 2}, result: undefined};};
  await assert.rejects(mutateDocumentRecord({rootDirectory: ".", documents: ordinary}, "guarded/row.json", {value: 0}, change,
    {authority: authority(() => true)}));
  Object.defineProperty(ordinary, "runInOwnedTransaction", {get() {getters++; return _owned;}});
  await assert.rejects(mutateDocumentRecord({rootDirectory: ".", documents: ordinary}, "guarded/row.json", {value: 0}, change,
    {authority: authority(() => true)}));
  assert.equal(mutations, 0); assert.equal(getters, 0);
  await mutateDocumentRecord({rootDirectory: ".", documents: ordinary}, "guarded/row.json", {value: 0}, change);
  assert.deepEqual((await documents.readDocument("guarded", "row.json"))!.value, {value: 2});
});

test("original authority method substitution during an awaited check cannot become a fresh permission grant", async () => {
  const documents = createInMemoryStructuredDocumentStore(); await documents.writeDocument("guarded", "row.json", {value: 1});
  const held = deferred(), entered = deferred(); let mutations = 0;
  const control: DocumentMutationAuthority = {assertCurrent() {}, async assertAllowed() {entered.release(); await held.promise;}};
  const pending = mutateDocumentRecord({rootDirectory: ".", documents}, "guarded/row.json", {value: 0},
    () => {mutations++; return {value: {value: 2}, result: undefined};}, {authority: control});
  await entered.promise; control.assertCurrent = () => {}; held.release(); await assert.rejects(pending);
  assert.equal(mutations, 0); assert.deepEqual((await documents.readDocument("guarded", "row.json"))!.value, {value: 1});
});

test("file publication checks original authority after closing the new temporary file and removes only that file on denial", async () => {
  const parent = resolve(tmpdir()), directory = resolve(await mkdtemp(join(parent, "guarded-document-publication-")));
  const savedOpen = fsPromises.open; let allowed = true, writes = 0;
  try {
    await writeFile(join(directory, "row.json"), JSON.stringify({value: 1}), "utf8");
    fsPromises.open = (async (...args: Parameters<typeof savedOpen>) => {
      const file = await savedOpen(...args);
      return {async writeFile(...data: Parameters<typeof file.writeFile>) {await file.writeFile(...data); writes++; allowed = false;},
        close: () => file.close()} as typeof file;
    }) as typeof savedOpen; syncBuiltinESMExports();
    await assert.rejects(mutateDocumentRecord({rootDirectory: directory}, "row.json", {value: 0},
      () => ({value: {value: 2}, result: undefined}), {authority: authority(() => allowed)}));
    assert.equal(writes, 1); assert.deepEqual((await readDocumentRecord({rootDirectory: directory}, "row.json", {value: 0})).value, {value: 1});
    assert.deepEqual(await readdir(directory), ["row.json"]);
  } finally {
    fsPromises.open = savedOpen; syncBuiltinESMExports();
    assert.equal(dirname(directory), parent); assert.ok(basename(directory).startsWith("guarded-document-publication-"));
    await rm(directory, {recursive: true, force: true});
  }
});

test("missing document reads preserve an undefined fallback", async () => {
  const documents = createInMemoryStructuredDocumentStore();
  const structuredResult = await readDocumentRecord(
    { rootDirectory: ".", documents },
    "workspaces/missing/workspace.json",
    undefined,
  );
  assert.deepEqual(structuredResult, { found: false, value: undefined });

  const rootDirectory = await mkdtemp(join(tmpdir(), "document-missing-"));
  try {
    const fileResult = await readDocumentRecord(
      { rootDirectory },
      "workspaces/missing/workspace.json",
      undefined,
    );
    assert.deepEqual(fileResult, { found: false, value: undefined });
  } finally {
    await rm(rootDirectory, { recursive: true, force: true });
  }
});

test("atomic document mutation retries concurrent whole-document updates without loss", async () => {
  const documents = createInMemoryStructuredDocumentStore(
    () => "2026-07-16T00:00:00.000Z",
  );
  const persistence = { rootDirectory: ".", documents };

  await Promise.all(
    Array.from({ length: 50 }, (_, index) =>
      mutateDocumentRecord(
        persistence,
        "concurrency/counter.json",
        { count: 0, writers: [] as number[] },
        (current) => ({
          value: {
            count: current.count + 1,
            writers: [...current.writers, index],
          },
          result: undefined,
        }),
        { maximumAttempts: 100 },
      ),
    ),
  );

  const stored = await documents.readDocument<{
    count: number;
    writers: number[];
  }>("concurrency", "counter.json");
  assert.equal(stored?.value.count, 50);
  assert.equal(new Set(stored?.value.writers).size, 50);
  assert.equal(stored?.revision, 50);
});

test("expected revision zero provides insert-if-absent semantics", async () => {
  const documents = createInMemoryStructuredDocumentStore();
  await documents.writeDocument(
    "test",
    "record",
    { value: 1 },
    { expectedRevision: 0 },
  );
  await assert.rejects(
    () =>
      documents.writeDocument(
        "test",
        "record",
        { value: 2 },
        { expectedRevision: 0 },
      ),
    /revision conflict/,
  );
});

test("JSON compatibility mutations serialize concurrent writes within one process", async () => {
  const rootDirectory = await mkdtemp(join(tmpdir(), "document-mutation-"));
  await mkdir(join(rootDirectory, "concurrency"));

  await Promise.all(
    Array.from({ length: 24 }, (_, index) =>
      mutateDocumentRecord(
        { rootDirectory },
        "concurrency/counter.json",
        { count: 0, writers: [] as number[] },
        (current) => ({
          value: {
            count: current.count + 1,
            writers: [...current.writers, index],
          },
          result: undefined,
        }),
      ),
    ),
  );

  const result = await readDocumentRecord(
    { rootDirectory },
    "concurrency/counter.json",
    { count: 0, writers: [] as number[] },
  );
  assert.equal(result.value.count, 24);
  assert.equal(new Set(result.value.writers).size, 24);
});
