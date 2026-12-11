import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test} from "node:test";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId, type WorkspaceRecord} from "../../../../contracts/workspace";
import type {HeadlessHostIncarnationId} from "../../../../contracts/headless";
import {FRONTIER_ASSISTANT_VERSION as version, createFrontierAssistantRequest, type FrontierAssistantCommand} from "../../../../contracts/frontier-assistant";
import type {InAppAssistantCaller, InAppAssistantPreparedSource, InAppAssistantSourceFactory} from "../../../../application/ports/frontier-assistant";
import {composeDesktopFrontierAssistant, type DesktopAssistantDocument} from "../composeDesktopFrontierAssistant";
import {ASSISTANT_DEFAULT_MODEL_SETTING} from "../../../../contracts/settings";

const tick = () => new Promise<void>(done => setImmediate(done));
function appDocument() {
  const state = {alive: true, focused: true};
  const document = Object.freeze<DesktopAssistantDocument>({key: {}, isCurrent: () => state.alive, canDecide: () => state.alive && state.focused});
  return {state, document};
}
function fixture(config: {uncertain?: boolean; alias?: boolean} = {}) {
  const organizationId = createOrganizationId("desktop-assistant"), workspaceId = createWorkspaceId("desktop-assistant");
  const hostIncarnationId = randomUUID() as HeadlessHostIncarnationId;
  const state = {allowed: true, open: true, physical: true, prepares: 0, submits: 0, stops: 0, checks: 0,
    organizationId, status: "active" as WorkspaceRecord["status"], onRead: async () => {}, onAuthorize: async () => {}};
  const sources: InAppAssistantPreparedSource[] = [];
  const factory: InAppAssistantSourceFactory = {async prepare() {
    state.prepares++;
    if (config.alias && sources[0]) return {kind: "prepared", source: sources[0]};
    let started = false;
    const source: InAppAssistantPreparedSource = {selection: {provider: "openai", modelId: "fixture-model"},
      async submit() {started = true; state.submits++; return config.uncertain
        ? {kind: "unconfirmed", code: "assistant.unavailable"} : {kind: "message", text: "Synthetic app reply."};},
      async observeOriginalSettlement() {return !started || state.physical;}, stop() {state.stops++;},
      isPublicText: () => true, async decide() {return {kind: "decided"};}};
    sources.push(source); return {kind: "prepared", source};
  }};
  const workspaces = {async readWorkspace(id: typeof workspaceId): Promise<WorkspaceRecord> {await state.onRead();
    return {workspaceId: id, organizationId: state.organizationId, displayName: "Synthetic workspace", status: state.status,
      createdAt: "2026-12-10T00:00:00Z", updatedAt: "2026-12-10T00:00:00Z"};}};
  const authorization = {async authorizeWorkspaceOperation(request: {requiredScopes: readonly string[]}) {
    state.checks++; assert.deepEqual(request.requiredScopes, ["workspace:read", "provider-credential:use"]);
    await state.onAuthorize(); if (!state.allowed) throw new Error("Synthetic denied policy.");
  }};
  const owner = composeDesktopFrontierAssistant({hostIncarnationId, identity: {organizationId, principalId: "synthetic-operator"},
    workspaces, authorization, factory, isOpen: () => state.open});
  const execute = (caller: InAppAssistantCaller, command: Record<string, unknown>) => owner.port.execute(createFrontierAssistantRequest(
    {version, workspaceId: caller.workspaceId, ...command} as FrontierAssistantCommand, randomUUID()), caller);
  const open = async (doc = appDocument()) => {
    const caller = await owner.resolveCaller(doc.document, workspaceId); assert.ok(caller);
    const response = await execute(caller, {kind: "open"}); assert.ok(response.ok);
    return {doc, caller, sessionId: response.value.sessionId};
  };
  return {state, owner, sources, workspaces, factory, workspaceId, execute, open};
}

test("Desktop chat remains current in the background; human decisions keep their focus check", async t => {
  const f = fixture(); t.after(() => f.owner.port.close());
  const doc = appDocument(); doc.state.focused = false;
  const chat = await f.open(doc); assert.equal(chat.caller.isCurrent(), true); assert.equal(await chat.caller.authorize("decide"), false);
  assert.equal((await f.execute(chat.caller, {kind: "submit", sessionId: chat.sessionId, turnId: randomUUID(), text: "A public request."})).ok, true);
  await tick(); const read = await f.execute(chat.caller, {kind: "read", sessionId: chat.sessionId});
  assert.ok(read.ok); assert.equal(read.value.turn?.text, "Synthetic app reply."); assert.equal(f.state.stops, 0);
  doc.state.focused = true; assert.equal(await chat.caller.authorize("decide"), true);
});

test("a new document gets a fresh owner and cannot adopt the old chat or a forged caller", async t => {
  const f = fixture(); t.after(() => f.owner.port.close()); const first = await f.open(); first.doc.state.alive = false;
  assert.equal((await f.execute(first.caller, {kind: "read", sessionId: first.sessionId})).ok, false);
  const nextDoc = appDocument(), next = await f.owner.resolveCaller(nextDoc.document, f.workspaceId); assert.ok(next);
  assert.notEqual(next.key, first.caller.key); assert.notEqual(next.registeredClientId, first.caller.registeredClientId);
  assert.equal((await f.execute(next, {kind: "read", sessionId: first.sessionId})).ok, false);
  assert.equal((await f.execute({...next}, {kind: "open"})).ok, false);
  assert.equal(f.state.prepares, 1); assert.equal(f.state.stops, 1);
});

test("current organization, workspace status, provider policy and policy-wait withdrawal deny before preparation", async t => {
  for (const condition of ["organization", "archived", "permission", "withdrawal"] as const) {
    const f = fixture(), doc = appDocument(); t.after(() => f.owner.port.close());
    if (condition === "organization") f.state.organizationId = createOrganizationId("other");
    if (condition === "archived") f.state.status = "archived";
    if (condition === "permission") f.state.allowed = false;
    if (condition === "withdrawal") f.state.onAuthorize = async () => {doc.state.alive = false;};
    assert.equal(await f.owner.resolveCaller(doc.document, f.workspaceId), undefined, condition); assert.equal(f.state.prepares, 0);
  }
});

test("known stopped chats free the existing host allowance after original closure", async t => {
  const f = fixture(); t.after(() => f.owner.port.close());
  for (let i = 0; i < 12; i++) {
    const chat = await f.open(); assert.equal((await f.execute(chat.caller, {kind: "stop", sessionId: chat.sessionId})).ok, true);
  }
  assert.equal(f.state.prepares, 12); assert.equal(await f.owner.port.observeOriginalSettlement(), true);
});

test("lost documents keep unconfirmed originals within eight slots until their original proof closes", async t => {
  const f = fixture({uncertain: true}); t.after(() => f.owner.port.close()); f.state.physical = false;
  for (let i = 0; i < 8; i++) {
    const chat = await f.open(); await f.execute(chat.caller, {kind: "submit", sessionId: chat.sessionId, turnId: randomUUID(), text: "A bounded task."});
    await tick(); chat.doc.state.alive = false;
  }
  const next = appDocument(); assert.equal(await f.owner.resolveCaller(next.document, f.workspaceId), undefined);
  assert.equal(await f.owner.port.observeOriginalSettlement(), false); assert.equal(f.state.prepares, 8);
  f.state.physical = true;
  assert.ok(await f.owner.resolveCaller(next.document, f.workspaceId)); assert.equal(f.state.prepares, 8);
});

test("a shared cached source cannot be adopted or stopped by another document", async t => {
  const f = fixture({alias: true}); t.after(() => f.owner.port.close()); const first = await f.open();
  const doc = appDocument(), other = await f.owner.resolveCaller(doc.document, f.workspaceId); assert.ok(other);
  assert.equal((await f.execute(other, {kind: "open"})).ok, false); assert.equal(f.state.stops, 0);
  assert.equal((await f.execute(first.caller, {kind: "read", sessionId: first.sessionId})).ok, true);
  assert.equal(await f.owner.port.observeOriginalSettlement(), false);
});

test("explicit Stop keeps the same current document's original pending ledger readable", async t => {
  const f = fixture({uncertain: true}); t.after(() => f.owner.port.close()); f.state.physical = false;
  const chat = await f.open();
  await f.execute(chat.caller, {kind: "submit", sessionId: chat.sessionId, turnId: randomUUID(), text: "A bounded task."}); await tick();
  assert.equal((await f.execute(chat.caller, {kind: "stop", sessionId: chat.sessionId})).ok, true);
  assert.equal(await f.owner.resolveCaller(chat.doc.document, f.workspaceId), chat.caller);
  assert.equal((await f.execute(chat.caller, {kind: "read", sessionId: chat.sessionId})).ok, true);
  assert.equal((await f.execute(chat.caller, {kind: "open"})).ok, true);
  assert.equal(f.state.prepares, 1); assert.equal(f.state.submits, 1); assert.equal(await f.owner.port.observeOriginalSettlement(), false);
  f.state.physical = true;
  const same = await f.owner.resolveCaller(chat.doc.document, f.workspaceId); assert.equal(same, chat.caller);
  assert.equal((await f.execute(same, {kind: "read", sessionId: chat.sessionId})).ok, true);
  const opened = await f.execute(same, {kind: "open"}); assert.ok(opened.ok);
  assert.notEqual(opened.value.sessionId, chat.sessionId);
  assert.equal((await f.execute(same, {kind: "read", sessionId: chat.sessionId})).ok, false);
});

test("caller binding reserves before policy reentry and fences admission after a policy wait", async t => {
  const f = fixture(), doc = appDocument(); t.after(() => f.owner.port.close()); let nested: unknown;
  f.state.onAuthorize = async () => {nested = await f.owner.resolveCaller(doc.document, f.workspaceId);};
  assert.ok(await f.owner.resolveCaller(doc.document, f.workspaceId)); assert.equal(nested, undefined);
  const next = appDocument(); f.state.onAuthorize = async () => {f.owner.port.stopAdmission();};
  assert.equal(await f.owner.resolveCaller(next.document, f.workspaceId), undefined); assert.equal(f.state.prepares, 0);
});

test("actual Desktop Root binds its original Settings/key owner and stored sharing policy", {timeout: 40000}, async t => {
  const {trainingPublicFixture} = await import("../../../shared/composition/tests/headless-model-training-public-fixture");
  const {hostAutomationFixture} = await import("../../../shared/composition/tests/headless-host-automation.fixture");
  const {composeHeadlessHostAutomation} = await import("../../../shared/composition/composeHeadlessHostAutomation");
  const {composeDesktopHost} = await import("../composeDesktopHost");
  const f = await trainingPublicFixture(cleanup => t.after(cleanup));
  const original = hostAutomationFixture(f.documents);
  const assembly = composeHeadlessHostAutomation(original.options);
  const host = composeDesktopHost({localIdentity: f.identity, persistence: f, runtimeDataRootDirectory: f.folder,
    headlessHostAutomation: {assembly, registeredClientId: "synthetic-desktop-assistant"},
    settings: {localSettingsFilePath: `${f.folder}/application-settings.json`}, logSink() {},
    pythonRuntimeLaunch: {command: "__unavailable_assistant_fixture_runtime__", args: ["absent.py"], cwd: f.folder}});
  f.attachHost(host);
  assert.equal(host.getFrontierAssistant(), undefined);
  host.registerDesktopIpc({ipcMain: {handle() {}}, senderTrust: {isTrustedSender: () => true},
    storageRootDirectory: f.folder, runtimeRootDirectory: `${f.folder}/runtime`});
  const app = host.getFrontierAssistant(); assert.ok(app);
  const doc = appDocument(), caller = await app.resolveCaller(doc.document, f.workspaceId); assert.ok(caller);
  const execute = (command: Record<string, unknown>) => app.port.execute(createFrontierAssistantRequest(
    {version, workspaceId: f.workspaceId, ...command} as FrontierAssistantCommand, randomUUID()), caller);
  const missing = await execute({kind: "open"}); assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.error.details?.assistantCode, "assistant.key-required");
  await host.applicationSettings.updateValue({key: ASSISTANT_DEFAULT_MODEL_SETTING, value: {provider: "openai", modelId: "synthetic/assistant"}});
  if (process.platform !== "win32") return; // The installed protected-key adapter is Windows-specific.
  await host.applicationSecrets.setSecret("assistant.openai.apiKey", "synthetic-root-assistant-key");
  try {
    const opened = await execute({kind: "open"}); assert.ok(opened.ok);
    const sessionId = opened.value.sessionId;
    assert.equal(original.state.reads, 0); // External connector keys cannot substitute for the app key.
    assert.equal((await execute({kind: "submit", sessionId, turnId: randomUUID(), text: "Describe available features."})).ok, true);
    let latest = await execute({kind: "read", sessionId});
    for (let tries = 0; tries < 100 && latest.ok && latest.value.phase === "running"; tries++) {
      await new Promise(done => setTimeout(done, 20)); latest = await execute({kind: "read", sessionId});
    }
    assert.ok(latest.ok); assert.equal(latest.value.phase, "approval-required");
    assert.equal(latest.value.approval?.permissions.provider, "openai");
    assert.equal(original.state.forwards, 0); assert.equal(original.state.reviews, 0); // Never external review or a provider call.
    assert.equal((await execute({kind: "stop", sessionId})).ok, true);
  } finally {await host.applicationSecrets.clearSecret("assistant.openai.apiKey");}
});
