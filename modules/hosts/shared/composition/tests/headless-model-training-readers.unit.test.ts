import assert from "node:assert/strict";
import {resolve} from "node:path";
import test from "node:test";
import {createOrganizationId} from "../../../../contracts/organization";
import {createInMemoryStructuredDocumentStore, type StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {composeHeadlessModelTrainingReaders} from "../composeHeadlessModelTrainingReaders";

function configuration() {
  const root = createInMemoryStructuredDocumentStore();
  return {documents: root.forOrganization(createOrganizationId("org.training-reader")), rootDirectory: resolve("synthetic-unused-training-root"),
    workspaces: {async readWorkspace() {assert.fail("No workspace read during composition.");}},
    authorization: {async authorizeWorkspaceOperation() {assert.fail("No policy call during composition.");}},
    artifacts: {async retrieveArtifact(): Promise<never> {assert.fail("No byte read during composition.");}}};
}

test("training reader composition is passive, frozen and exposes only original bound reader methods", () => {
  const result = composeHeadlessModelTrainingReaders(configuration());
  assert.deepEqual(Object.keys(result).sort(), ["dataset", "model"]);
  assert.ok(Object.isFrozen(result));
  for (const reader of Object.values(result)) {
    assert.ok(Object.isFrozen(reader)); assert.deepEqual(Object.keys(reader), ["execute"]);
    assert.equal(typeof reader.execute, "function");
  }
});

test("training readers refuse platform, ambient and substituted organization partitions", () => {
  const value = configuration();
  assert.throws(() => composeHeadlessModelTrainingReaders({...value, documents: createInMemoryStructuredDocumentStore()}));
  let getters = 0;
  const ambient = Object.create(value.documents, {organizationId: {get() {getters++; return value.documents.organizationId;}}});
  assert.throws(() => composeHeadlessModelTrainingReaders({...value, documents: ambient})); assert.equal(getters, 0);
  const other = createInMemoryStructuredDocumentStore().forOrganization(createOrganizationId("org.other"));
  const changed = {...value.documents, forOrganization() {return other;}};
  assert.throws(() => composeHeadlessModelTrainingReaders({...value, documents: changed}));
});

test("training readers reject active or missing trusted methods without invoking accessors", () => {
  const value = configuration(); let effects = 0;
  assert.throws(() => composeHeadlessModelTrainingReaders(new Proxy(value, {ownKeys() {effects++; return [];}})));
  for (const [key, method] of [["workspaces", "readWorkspace"], ["authorization", "authorizeWorkspaceOperation"],
      ["artifacts", "retrieveArtifact"], ["documents", "forOrganization"]] as const) {
    const owner = Object.create(value[key], {[method]: {get() {effects++; throw Error("Must not execute.");}}});
    // An explicit partition is required even when testing its method receiver.
    if (key === "documents") Object.defineProperty(owner, "organizationId", {value: value.documents.organizationId});
    assert.throws(() => composeHeadlessModelTrainingReaders({...value, [key]: owner}));
    assert.throws(() => composeHeadlessModelTrainingReaders({...value, [key]: {}}));
    assert.throws(() => composeHeadlessModelTrainingReaders({...value, [key]: new Proxy(value[key], {})}));
  }
  assert.equal(effects, 0);
  const active = Object.create(null, {documents: {enumerable: true, get() {effects++; return value.documents;}}});
  assert.throws(() => composeHeadlessModelTrainingReaders(active)); assert.equal(effects, 0);
});

test("training readers refuse invalid private roots and proxy partition replies", () => {
  const value = configuration();
  for (const rootDirectory of ["relative", "\\\\remote\\share", "//remote/share", "bad\nroot"]) {
    assert.throws(() => composeHeadlessModelTrainingReaders({...value, rootDirectory}));
  }
  const documents: StructuredDocumentStore = {...value.documents, forOrganization() {return new Proxy(value.documents, {});}};
  assert.throws(() => composeHeadlessModelTrainingReaders({...value, documents}));
});
