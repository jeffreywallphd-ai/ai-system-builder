import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test} from "node:test";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {FRONTIER_ASSISTANT_VERSION as version, createFrontierAssistantRequest, readAssistantOwnedTask, type FrontierAssistantCommand} from "../../../../contracts/frontier-assistant";
import type {HeadlessHostIncarnationId} from "../../../../contracts/headless";
import type {InAppAssistantPreparedSource, InAppAssistantSourceFactory} from "../../../../application/ports/frontier-assistant";
import {composeInAppAssistantDocuments} from "../composeInAppAssistantDocuments";

test("one original Root source identity cannot be adopted by another actor's document owner", async t => {
  const hostIncarnationId = randomUUID() as HeadlessHostIncarnationId, workspaceId = createWorkspaceId("shared-app-documents"),
    organizationId = createOrganizationId("shared-app-documents"), sourceIdentities = new WeakSet<object>();
  let stops = 0;
  const source: InAppAssistantPreparedSource = {selection: {provider: "openai", modelId: "synthetic/model"},
    async submit() {return {kind: "message", text: "Synthetic public reply."};}, async observeOriginalSettlement() {return true;},
    stop() {stops++;}, isPublicText: () => true, async decide() {return {kind: "not-dispatched"};}};
  const factory: InAppAssistantSourceFactory = {async prepare() {return {kind: "prepared", source};}};
  const create = (principalId: string) => composeInAppAssistantDocuments({hostIncarnationId, sourceIdentities,
    identity: {organizationId, principalId}, factory, isOpen: () => true,
    workspaces: {async readWorkspace(id) {return {workspaceId: id, organizationId, displayName: "Synthetic workspace", status: "active",
      createdAt: "2026-12-10T00:00:00Z", updatedAt: "2026-12-10T00:00:00Z"};}},
    authorization: {async authorizeWorkspaceOperation() {}}});
  const first = create("actor-one"), second = create("actor-two"); t.after(() => {first.port.close(); second.port.close();});
  const document = () => ({key: {}, isCurrent: () => true, canDecide: () => true});
  const one = await first.resolveCaller(document(), workspaceId), two = await second.resolveCaller(document(), workspaceId);
  assert.ok(one); assert.ok(two);
  const open = () => createFrontierAssistantRequest({version, kind: "open", workspaceId}, randomUUID());
  const original = await first.port.execute(open(), one); assert.ok(original.ok);
  assert.equal((await second.port.execute(open(), two)).ok, false); assert.equal(stops, 0);
  assert.equal((await second.port.execute(createFrontierAssistantRequest({version, kind: "read", workspaceId,
    sessionId: original.value.sessionId}, randomUUID()), two)).ok, false);
});

test("a private Root source-identity collection requires actual WeakSet storage", () => {
  const hostIncarnationId = randomUUID() as HeadlessHostIncarnationId, organizationId = createOrganizationId("shared-doc-refusal");
  let hooks = 0;
  const sourceIdentities = new Proxy(new WeakSet<object>(), {get() {hooks++; throw new Error("Do not inspect active lookalikes.");}});
  assert.throws(() => composeInAppAssistantDocuments({hostIncarnationId, sourceIdentities, identity: {organizationId, principalId: "actor"},
    factory: {async prepare() {assert.fail("No source preparation.");}}, workspaces: {async readWorkspace() {return undefined;}},
    authorization: {async authorizeWorkspaceOperation() {}}, isOpen: () => true}));
  assert.equal(hooks, 0);
});

test("the same live document keeps its stopped chat readable after native completion until explicit new chat", async t => {
  const hostIncarnationId = randomUUID() as HeadlessHostIncarnationId, workspaceId = createWorkspaceId("original-document-tasks"),
    organizationId = createOrganizationId("original-document-tasks"), taskId = randomUUID();
  let nativeDone = false, allowed = true, preparations = 0, controls = 0;
  const operations: string[] = [];
  const card = () => {
    const value = readAssistantOwnedTask({id: taskId, revision: nativeDone ? 2 : 1, family: "model-training", state: nativeDone ? "failed" : "running",
      percent: 25, sourceStatus: "current", canStop: !nativeDone, stopState: "not-requested", settlement: nativeDone ? "confirmed" : "not-confirmed",
      retry: nativeDone ? "new-plan-required" : "unavailable", review: null, plan: {fingerprint: "a".repeat(64), step: 1}});
    assert.ok(value); return value;
  };
  const documents = composeInAppAssistantDocuments({hostIncarnationId, identity: {organizationId, principalId: "actor"}, isOpen: () => true,
    workspaces: {async readWorkspace(id) {return {workspaceId: id, organizationId, displayName: "Synthetic workspace", status: "active",
      createdAt: "2026-12-10T00:00:00Z", updatedAt: "2026-12-10T00:00:00Z"};}},
    authorization: {async authorizeWorkspaceOperation(input) {operations.push(input.operation); if (!allowed) throw new Error("Synthetic denial.");}},
    factory: {async prepare() {preparations++; return {kind: "prepared", source: {
      selection: {provider: "openai", modelId: "synthetic"}, async submit() {assert.fail("No provider call.");},
      async observeOriginalSettlement() {return nativeDone;}, stop() {}, isPublicText: () => true, async decide() {return {kind: "not-dispatched"};},
      async readTasks() {return {kind: "observed", tasks: [card()]};}, async controlTask() {controls++; return {kind: "observed", tasks: [card()]};},
    }};}}});
  t.after(() => documents.port.close());
  const doc = {key: {}, isCurrent: () => true, canDecide: () => false};
  const caller = await documents.resolveCaller(doc, workspaceId); assert.ok(caller);
  const request = (input: Record<string, unknown>) => createFrontierAssistantRequest({version, workspaceId, ...input} as any, randomUUID());
  const opened = await documents.port.execute(request({kind: "open"}), caller); assert.ok(opened.ok);
  const sessionId = opened.value.sessionId;
  assert.equal((await documents.port.execute(request({kind: "read", sessionId}), caller)).ok, true);
  assert.equal((await documents.port.execute(request({kind: "stop", sessionId}), caller)).ok, true);
  assert.equal(await documents.resolveCaller(doc, workspaceId), caller);
  nativeDone = true;
  const same = await documents.resolveCaller(doc, workspaceId);
  assert.equal(same, caller, "A real live document must keep its original readable owner after task completion.");
  const reviewed = await documents.port.execute(request({kind: "read", sessionId}), caller); assert.ok(reviewed.ok);
  assert.equal(reviewed.value.tasks?.[0].retry, "new-plan-required"); assert.equal(preparations, 1);
  allowed = false;
  assert.equal((await documents.port.execute(request({kind: "task", sessionId, control: {taskId, expectedTaskRevision: 2, action: "read"}}), caller)).ok, false);
  assert.equal(controls, 0); allowed = true;
  assert.equal((await documents.port.execute(request({kind: "task", sessionId, control: {taskId, expectedTaskRevision: 2, action: "read"}}), caller)).ok, true);
  assert.equal(controls, 1); assert(operations.includes("assistant.task"));
  const next = await documents.port.execute(request({kind: "open"}), caller); assert.ok(next.ok);
  assert.notEqual(next.value.sessionId, sessionId); assert.equal(preparations, 2);
  assert.equal(await documents.resolveCaller(doc, workspaceId), caller);
  documents.port.stopAdmission();
  assert.equal((await documents.port.execute(request({kind: "task", sessionId: next.value.sessionId,
    control: {taskId, expectedTaskRevision: 2, action: "read"}}), caller)).ok, false, "A new session has not issued the old task ID.");
});

function wait() {let release!: () => void; const promise = new Promise<void>(done => {release = done;}); return {promise, release};}
async function reclamationFixture(t: {after(action: () => void): void}) {
  const hostIncarnationId = randomUUID() as HeadlessHostIncarnationId, workspaceId = createWorkspaceId("document-reclamation"),
    organizationId = createOrganizationId("document-reclamation");
  const state = {allowed: true, native: true, preparations: 0, onPolicy: async () => {}, onObserve: async () => {}};
  const documents = composeInAppAssistantDocuments({hostIncarnationId, identity: {organizationId, principalId: "actor"}, isOpen: () => true,
    workspaces: {async readWorkspace(id) {return {workspaceId: id, organizationId, displayName: "Synthetic workspace", status: "active",
      createdAt: "2026-12-10T00:00:00Z", updatedAt: "2026-12-10T00:00:00Z"};}},
    authorization: {async authorizeWorkspaceOperation() {await state.onPolicy(); if (!state.allowed) throw new Error("Synthetic denied permission.");}},
    factory: {async prepare() {state.preparations++; return {kind: "prepared", source: {
      selection: {provider: "openai", modelId: "synthetic"}, async submit() {assert.fail("No provider call.");}, stop() {},
      async observeOriginalSettlement() {await state.onObserve(); return state.native;}, isPublicText: () => true, async decide() {return {kind: "not-dispatched"};},
    }};}}});
  t.after(() => documents.port.close());
  const doc = () => Object.freeze({key: Object.freeze({}), isCurrent: () => true, canDecide: () => false});
  const original = doc(), caller = await documents.resolveCaller(original, workspaceId); assert.ok(caller);
  const execute = (input: Record<string, unknown>) => documents.port.execute(createFrontierAssistantRequest(
    {version, workspaceId, ...input} as FrontierAssistantCommand, randomUUID()), caller);
  const opened = await execute({kind: "open"}); assert.ok(opened.ok); const sessionId = opened.value.sessionId;
  assert.equal((await execute({kind: "stop", sessionId})).ok, true);
  return {documents, state, doc, original, caller, workspaceId, sessionId, execute};
}
for (const held of ["policy", "physical"] as const) test(`shared stopped history survives denied new admission after held ${held} check`, async t => {
  const f = await reclamationFixture(t), entered = wait(), finish = wait();
  const hold = async () => {entered.release(); await finish.promise;};
  if (held === "policy") f.state.onPolicy = hold; else f.state.onObserve = hold;
  const pending = f.documents.resolveCaller(f.doc(), f.workspaceId); await entered.promise;
  f.state.allowed = false; finish.release(); assert.equal(await pending, undefined);
  f.state.allowed = true; f.state.onPolicy = f.state.onObserve = async () => {};
  assert.equal(await f.documents.resolveCaller(f.original, f.workspaceId), f.caller);
  assert.equal(f.state.preparations, 1);
});
for (const reentry of ["read", "new-session"] as const) test(`shared reclaim cannot borrow proof across original ${reentry} reentry`, async t => {
  const f = await reclamationFixture(t); let once = false;
  f.state.onPolicy = async () => {
    if (once) return; once = true;
    if (reentry === "read") assert.equal((await f.execute({kind: "read", sessionId: f.sessionId})).ok, true);
    else {const next = await f.execute({kind: "open"}); assert.ok(next.ok); assert.notEqual(next.value.sessionId, f.sessionId);
      f.state.native = false; assert.equal((await f.execute({kind: "stop", sessionId: next.value.sessionId})).ok, true);}
  };
  assert.ok(await f.documents.resolveCaller(f.doc(), f.workspaceId));
  f.state.onPolicy = async () => {};
  assert.equal(await f.documents.resolveCaller(f.original, f.workspaceId), f.caller);
  assert.equal(f.state.preparations, reentry === "read" ? 1 : 2);
  if (reentry === "new-session") assert.equal(await f.documents.port.observeOriginalSettlement(), false);
});
