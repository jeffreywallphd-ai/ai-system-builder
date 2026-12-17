import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {test} from "node:test";
import {resolve} from "node:path";
import {DatabaseSync} from "node:sqlite";

import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, readHeadlessWorkspaceActionDraft,
  type HeadlessWorkspaceFoundationReference} from "../../../../contracts/headless";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {SYSTEM_FOUNDATION_CURRENT_PACK_VERSION, SYSTEM_FOUNDATION_PACK_ID} from "../../../../application/services/asset-packs/system-packs/system-foundation-pack.constants";
import {createInMemoryStructuredDocumentStore, type StructuredDocumentStore} from "../../shared";
import {createSqliteStructuredDocumentStore, migrateLocalSqliteDatabase} from "../../sqlite/sqlite-database";
import {HEADLESS_RECEIPT_TTL_MS, HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE} from "../../system-builder/createStructuredHeadlessOperationStore";
import {createLocalWorkspaceRepository} from "../createLocalWorkspaceRepository";
import {createLocalWorkspaceSelectionRepository} from "../createLocalWorkspaceSelectionRepository";
import {createLocalWorkspaceSystemPackActivationRepository} from "../createLocalWorkspaceSystemPackActivationRepository";
import {createStructuredHeadlessWorkspaceActionStore, type OwnedWorkspaceAction} from "../createStructuredHeadlessWorkspaceActionStore";

const organizationId = createOrganizationId("workspace-action-fixture");
const workspaceId = createWorkspaceId("workspace-source"), targetWorkspaceId = createWorkspaceId("workspace-target");
const hostIncarnationId = "9b3790f5-24da-4578-a5be-dd4277827154";
assert.ok(isHeadlessHostIncarnationId(hostIncarnationId));
const target = {hostIncarnationId, fingerprint: "a".repeat(64), scope: {organizationId, workspaceId,
  principalId: "fixture-person", registeredClientId: "882a5665-0d43-4f58-b96c-1303813d36b0"}};
const foundation = {packId: SYSTEM_FOUNDATION_PACK_ID, packVersion: SYSTEM_FOUNDATION_CURRENT_PACK_VERSION};
const create = {kind: "create", displayName: "New research workspace", includeSystemFoundationAssets: true};
const select = {kind: "select", targetWorkspaceId};
const fixtureTime = 1_800_000_000_000;
const approvalExpiresAt = fixtureTime + HEADLESS_RECEIPT_TTL_MS * 2;

function approved(action: object, selectedFoundation: HeadlessWorkspaceFoundationReference | null): OwnedWorkspaceAction {
  const result = readHeadlessWorkspaceActionDraft({version: HEADLESS_CONTRACT_VERSION, operation: "workspaces.apply-action",
    input: {hostIncarnationId, workspaceId, idempotencyKey: "f925eaa0-7d90-4797-814b-5c3d885a1fc5", ...action,
      foundation: selectedFoundation}}, target.hostIncarnationId);
  assert.ok(result.ok);
  return {target, approvalRevision: 2, approvalExpiresAt, step: 1, request: result.request};
}

async function fixture(documents = createInMemoryStructuredDocumentStore()) {
  const rootDirectory = resolve(".local-codex", "workspace-action-virtual-root");
  const partition = documents.forOrganization(organizationId);
  const workspaces = createLocalWorkspaceRepository({rootDirectory, documents: partition});
  const selections = createLocalWorkspaceSelectionRepository({rootDirectory, documents: partition});
  const activations = createLocalWorkspaceSystemPackActivationRepository({rootDirectory, documents: partition});
  const state = {live: true, permitted: true, withdrawOnCreate: false, failActivation: false,
    expireBeforeCommit: false, withdrawAfterCommit: false, expireReceiptOnAuthorize: false, expireReceiptBeforeCommit: false, now: fixtureTime};
  const at = new Date(state.now).toISOString();
  for (const id of [workspaceId, targetWorkspaceId])
    await workspaces.saveWorkspace({workspaceId: id, organizationId, displayName: id, status: "active", createdAt: at, updatedAt: at});
  await selections.saveActiveWorkspaceSelection({workspaceId, selectedAt: at});

  const faultable = (store: StructuredDocumentStore): StructuredDocumentStore => ({
    ...store,
    forOrganization(id) {return faultable(store.forOrganization(id));},
    runInTransaction(work) {return store.runInTransaction(owner => work(faultable(owner)));},
    writeDocument(namespace, key, value, options) {
      if (state.failActivation && namespace.endsWith("/activations") && key === "system-packs.json")
        throw new Error("Synthetic Foundation persistence failure.");
      return store.writeDocument(namespace, key, value, options);
    },
  });
  const executionDocuments: StructuredDocumentStore = {...documents,
    async runInOwnedTransaction(work, beforeCommit) {
      const done = await documents.runInOwnedTransaction!(owner => work(faultable(owner)), () => {
        if (state.expireBeforeCommit) state.now = approvalExpiresAt;
        if (state.expireReceiptBeforeCommit) state.now = fixtureTime + HEADLESS_RECEIPT_TTL_MS;
        beforeCommit();
      });
      if (state.withdrawAfterCommit) state.live = false;
      return done;
    },
  };
  const operation = createStructuredHeadlessWorkspaceActionStore(executionDocuments, rootDirectory, {
    isCurrent: () => state.live,
    async fenceApproved(owner, effect) {
      const transactionWorkspaces = createLocalWorkspaceRepository({rootDirectory, documents: owner.forOrganization(organizationId)});
      if (state.withdrawOnCreate && (await transactionWorkspaces.listWorkspaces()).length > 2) state.live = false;
      return state.live && state.permitted && effect.approvalRevision === 2 && effect.target.fingerprint === target.fingerprint;
    },
    async authorize(_owner, input) {
      assert.deepEqual(input.requiredScopes, ["workspace:read", "workspace:write"]);
      if (!state.permitted || input.workspace.organizationId !== organizationId) throw new Error("Synthetic policy refusal.");
      if (state.expireReceiptOnAuthorize) state.now = fixtureTime + HEADLESS_RECEIPT_TTL_MS;
    },
  }, () => state.now);
  assert.ok(operation);
  return {operation, state, workspaces, selections, activations, partition};
}

test("workspace effects commit original creation and its receipt atomically without changing selection", async () => {
  const {operation, workspaces, selections, activations, state} = await fixture();
  const effect = approved(create, foundation);
  const results = await Promise.all([operation.run(effect), operation.run(effect)]);
  const first = results.find(result => result.kind === "committed");
  assert.ok(first);
  assert.deepEqual(results.find(result => result.kind === "replayed")?.reference, first.reference);
  assert.equal((await workspaces.listWorkspaces()).length, 3);
  assert.equal((await workspaces.readWorkspace(first.reference.workspaceId))?.displayName, create.displayName);
  assert.equal((await selections.readActiveWorkspaceSelection()).workspaceId, workspaceId);
  const saved = await activations.listWorkspaceSystemPackActivations(first.reference.workspaceId);
  assert.deepEqual(saved.map(({packId, packVersion}) => ({packId, packVersion})), [foundation]);
  const reordered = {...effect, request: {...effect.request,
    input: {...effect.request.input, foundation: {packVersion: foundation.packVersion, packId: foundation.packId}}}};
  assert.deepEqual(await operation.run(reordered), {kind: "replayed", reference: first.reference});
  state.now += HEADLESS_RECEIPT_TTL_MS;
  assert.deepEqual(await operation.run(effect), {kind: "expired"});
  assert.equal((await workspaces.listWorkspaces()).length, 3);
});

test("workspace effects use the approved selection once and withhold replay after withdrawal", async () => {
  const {operation, state, selections} = await fixture();
  const effect = approved(select, null);
  assert.deepEqual(await operation.run({...effect, approvalRevision: 1}), {kind: "denied"});
  assert.equal((await selections.readActiveWorkspaceSelection()).workspaceId, workspaceId);
  assert.deepEqual(await operation.run(effect), {kind: "committed", reference: {kind: "select", workspaceId: targetWorkspaceId}});
  assert.deepEqual(await operation.run(effect), {kind: "replayed", reference: {kind: "select", workspaceId: targetWorkspaceId}});
  state.permitted = false;
  assert.deepEqual(await operation.run(effect), {kind: "denied"});
  assert.equal((await selections.readActiveWorkspaceSelection()).workspaceId, targetWorkspaceId);
});

test("workspace effects roll back when the approved step expires immediately before commit", async () => {
  const {operation, state, selections} = await fixture();
  const effect = approved(select, null);
  state.expireBeforeCommit = true;
  assert.deepEqual(await operation.run(effect), {kind: "unconfirmed"});
  assert.equal((await selections.readActiveWorkspaceSelection()).workspaceId, workspaceId);
  state.expireBeforeCommit = false;
  assert.deepEqual(await operation.run(effect), {kind: "denied"});
  assert.equal((await selections.readActiveWorkspaceSelection()).workspaceId, workspaceId);
});

test("workspace effects withhold a replay when its receipt expires during policy or commit waits", async () => {
  for (const phase of ["expireReceiptOnAuthorize", "expireReceiptBeforeCommit"] as const) {
    const {operation, state, workspaces} = await fixture();
    const effect = approved(create, foundation);
    assert.equal((await operation.run(effect)).kind, "committed");
    state.now += HEADLESS_RECEIPT_TTL_MS - 1;
    state[phase] = true;
    assert.deepEqual(await operation.run(effect), {kind: "expired"});
    assert.equal((await workspaces.listWorkspaces()).length, 3);
  }
});

test("workspace effects preserve a confirmed result after withdrawal without releasing its reference", async () => {
  const {operation, state, workspaces} = await fixture();
  const effect = approved(create, foundation);
  state.withdrawAfterCommit = true;
  assert.deepEqual(await operation.run(effect), {kind: "unconfirmed"});
  assert.equal((await workspaces.listWorkspaces()).length, 3);
  state.withdrawAfterCommit = false;
  state.live = true;
  assert.equal((await operation.run(effect)).kind, "replayed");
  assert.equal((await workspaces.listWorkspaces()).length, 3);
});

test("workspace effects share the existing receipt allowance and permit only an existing replay at capacity", async () => {
  const {operation, partition, selections} = await fixture();
  const effect = approved(create, foundation);
  assert.equal((await operation.run(effect)).kind, "committed");
  const {principalId, registeredClientId} = target.scope;
  const key = createHash("sha256").update(JSON.stringify([organizationId, workspaceId, principalId, registeredClientId])).digest("hex");
  await partition.writeDocument("headless/system-builder/counts", key, {value: HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE});
  assert.equal((await operation.run(effect)).kind, "replayed");
  const fresh = approved({...select, idempotencyKey: "2aa0c213-9f87-4128-8baf-818025456c6c"}, null);
  assert.deepEqual(await operation.run(fresh), {kind: "capacity"});
  assert.equal((await selections.readActiveWorkspaceSelection()).workspaceId, workspaceId);
});

test("workspace effects discard a partly saved create and preserve existing selection", async () => {
  for (const failure of ["foundation", "withdrawal"] as const) {
    const {operation, state, workspaces, selections} = await fixture();
    state.failActivation = failure === "foundation";
    state.withdrawOnCreate = failure === "withdrawal";
    const effect = approved(create, foundation);
    assert.deepEqual(await operation.run(effect), {kind: "unconfirmed"});
    assert.equal((await workspaces.listWorkspaces()).length, 2);
    assert.equal((await selections.readActiveWorkspaceSelection()).workspaceId, workspaceId);
    state.live = true;
    state.failActivation = false;
    state.withdrawOnCreate = false;
    assert.equal((await operation.run(effect)).kind, "committed");
    assert.equal((await workspaces.listWorkspaces()).length, 3);
  }
});

test("workspace effects deny a changed Foundation reference or changed action under one receipt key", async () => {
  const {operation, workspaces} = await fixture();
  assert.deepEqual(await operation.run(approved(create, {...foundation, packVersion: "1.0.0"})), {kind: "stale"});
  const effect = approved(create, foundation);
  assert.equal((await operation.run(effect)).kind, "committed");
  assert.deepEqual(await operation.run(approved({...create, displayName: "Another name"}, foundation)), {kind: "unconfirmed"});
  assert.equal((await workspaces.listWorkspaces()).length, 3);
});

test("workspace effects roll back and replay through the actual SQLite transaction adapter", async () => {
  const database = new DatabaseSync(":memory:");
  try {
    migrateLocalSqliteDatabase(database);
    const {operation, state, workspaces} = await fixture(createSqliteStructuredDocumentStore(database));
    const effect = approved(create, foundation);
    state.failActivation = true;
    assert.deepEqual(await operation.run(effect), {kind: "unconfirmed"});
    assert.equal((await workspaces.listWorkspaces()).length, 2);
    state.failActivation = false;
    const result = await operation.run(effect);
    assert.equal(result.kind, "committed");
    assert.deepEqual(await operation.run(effect), {kind: "replayed", reference: result.reference});
    assert.equal((await workspaces.listWorkspaces()).length, 3);
  } finally {
    database.close();
  }
});
