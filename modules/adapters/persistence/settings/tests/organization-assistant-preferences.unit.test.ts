import assert from "node:assert/strict";
import {it} from "node:test";
import {createOrganizationId} from "../../../../contracts/organization";
import {createInMemoryStructuredDocumentStore} from "../../shared";
import {createStructuredOrganizationAssistantPreferencesAdapter} from "../createStructuredOrganizationAssistantPreferencesAdapter";

const a = createOrganizationId("org-assistant-preference-a"), b = createOrganizationId("org-assistant-preference-b");
const value = {provider: "openai" as const, modelId: "synthetic-model"};
const now = "2026-12-06T13:00:00.000Z";

it("persists exact per-organization defaults and Clear without writing global metadata", async () => {
  const documents = createInMemoryStructuredDocumentStore(() => now), preferences = createStructuredOrganizationAssistantPreferencesAdapter(documents, () => now);
  assert.deepEqual(await preferences.readDefault(a), {});
  await preferences.writeDefault({organizationId: a, selection: value, assertCurrent() {}});
  await preferences.writeDefault({organizationId: b, selection: {provider: "gemini", modelId: "another-model"}, assertCurrent() {}});
  const restarted = createStructuredOrganizationAssistantPreferencesAdapter(documents, () => now);
  assert.deepEqual(await restarted.readDefault(a), {selection: value, updatedAt: now});
  assert.equal((await restarted.readDefault(b)).selection?.provider, "gemini");
  assert.deepEqual(await documents.listNamespaces(), []);
  await restarted.writeDefault({organizationId: a, selection: undefined, assertCurrent() {}});
  assert.deepEqual(await preferences.readDefault(a), {});
  assert.equal((await preferences.readDefault(b)).selection?.provider, "gemini");
});

it("rolls back when currentness fails at the owned transaction commit boundary", async () => {
  const documents = createInMemoryStructuredDocumentStore(() => now);
  let current = true;
  const preferences = createStructuredOrganizationAssistantPreferencesAdapter({...documents,
    runInOwnedTransaction(work, beforeCommit) {
      return documents.runInOwnedTransaction!(work, () => {current = false; beforeCommit();});
    },
  }, () => now);
  await assert.rejects(preferences.writeDefault({organizationId: a, selection: value, assertCurrent() {
    if (!current) throw new Error("synthetic precommit drift");
  }}), /precommit drift/);
  assert.deepEqual(await preferences.readDefault(a), {});
});

it("copies incoming preferences before queue waits and refuses extra or malformed metadata", async () => {
  const documents = createInMemoryStructuredDocumentStore(() => now), preferences = createStructuredOrganizationAssistantPreferencesAdapter(documents);
  let release!: () => void;
  const gate = new Promise<void>(done => {release = done;});
  const occupied = documents.runInOwnedTransaction!(async () => {await gate;}, () => {});
  const incoming = {...value};
  const pending = preferences.writeDefault({organizationId: a, selection: incoming, assertCurrent() {}});
  incoming.modelId = "mutated-after-admission"; release(); await occupied; await pending;
  assert.deepEqual((await preferences.readDefault(a)).selection, value);
  await assert.rejects(preferences.writeDefault({organizationId: a, selection: {...value, apiKey: "synthetic-forbidden"} as never, assertCurrent() {}}));
  const partition = documents.forOrganization(a), malformed = {version: 2, selection: value};
  await partition.writeDocument("assistant-preferences", "default-model", malformed);
  await assert.rejects(preferences.readDefault(a), /preferences are unavailable/);
  await assert.rejects(preferences.writeDefault({organizationId: a, selection: value, assertCurrent() {}}), /preferences are unavailable/);
  assert.deepEqual((await partition.readDocument("assistant-preferences", "default-model"))?.value, malformed);
});

it("refuses missing owned transaction support and foreign or unassigned partitions", async () => {
  const documents = createInMemoryStructuredDocumentStore();
  assert.throws(() => createStructuredOrganizationAssistantPreferencesAdapter({...documents, runInOwnedTransaction: undefined}), /preferences are unavailable/);
  assert.throws(() => createStructuredOrganizationAssistantPreferencesAdapter(documents.forOrganization(a)), /preferences are unavailable/);
  const foreign = createStructuredOrganizationAssistantPreferencesAdapter({...documents, forOrganization: () => documents.forOrganization(b)});
  await assert.rejects(foreign.readDefault(a), /preferences are unavailable/);
});
