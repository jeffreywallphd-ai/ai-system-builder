import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { IpcMainHandlePort } from "../../../../../modules/adapters/transport/ipc-electron/ipcMainHandlePort";
import { openLocalSqliteDatabase, resolveLocalSqliteDatabasePolicy } from "../../../../../modules/adapters/persistence/sqlite";
import { createStructuredOrganizationRepositories } from "../../../../../modules/adapters/persistence/organization";
import { createLocalWorkspaceRepository } from "../../../../../modules/adapters/persistence/workspace";
import { DESKTOP_UI_CONTROL_CHANNELS, UI_CONTROL_VERSION, isHeadlessHostIncarnationId, readUiControlObservation,
  type UiControlLeaseTarget, type UiPresentationLeaseBinding } from "../../../../../modules/contracts/headless";
import { createOrganizationId } from "../../../../../modules/contracts/organization";
import { createWorkspaceId } from "../../../../../modules/contracts/workspace";
import { composeDesktopUiControl, type DesktopUiControlOwner } from "../../../../../modules/hosts/desktop/composition/composeDesktopUiControl";
import { createUiControlAuthority } from "../../../../../modules/application/services/ui-control/ui-control-authority.service";
import { registerDesktopUiControlIpc } from "../desktopUiControlIpc";
import {createUiControlDelivery} from "../../../../../modules/application/services/ui-control/ui-control-delivery.service";
import {readUiAssetWindowContentsRequest} from "../../../../../modules/contracts/headless";
import {normalizeAssetId} from "../../../../../modules/contracts/asset";
import type {AssetWindowContents} from "../../../../../modules/application/ports/asset/asset-window-contents-read.port";
import type {SystemWindowContents} from "../../../../../modules/application/ports/system-builder/system-window-contents-read.port";
import {designFixture} from "../../../../../modules/application/use-cases/system-builder/tests/headless-system-design-preparation.fixture";

const id = "e38b2781-e605-4de3-83e1-000000000001";
const hostIncarnationId = (() => {
  assert.ok(isHeadlessHostIncarnationId(id));
  return id;
})();

for (const lane of ["pull", "context", "assetContents", "systemContents", "systemEvidence"] as const) test(`Desktop saved-view ${lane} binds the authenticated document and denies retirement during resolution`, async () => {
  const isSystem = lane === "systemContents" || lane === "systemEvidence";
  const handlers = new Map<string, (event: unknown, input: unknown) => Promise<unknown>>();
  const ipcMain: IpcMainHandlePort = {handle(channel, listener) {handlers.set(channel, (event, raw) => listener(event, raw as never));}};
  const identity = {organizationId: createOrganizationId("asset-ipc-org"), principalId: "asset-ipc-reader",
    principalDisplayName: "Synthetic", createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z"};
  const workspaceId = createWorkspaceId("asset-ipc-workspace"), window = {}, frame = {}, event = {};
  const source = await designFixture(), sourceRecord = (await source.repository.readRecord(source.workspaceId, source.revision.systemId))!;
  const systemContents: SystemWindowContents = {workspaceId, target: {action: "open-system", systemId: sourceRecord.systemId, revisionId: source.revision.revisionId},
    effects: "none", executionReadiness: "not-checked", record: {...sourceRecord, targetWorkspaceId: workspaceId},
    revision: {...source.revision, targetWorkspaceId: workspaceId}};
  const authority = createUiControlAuthority({hostIncarnationId, now: () => 1, issueId: randomUUID, authorize: async () => true});
  let registered: unknown, interactive: Parameters<typeof authority.registerWindow>[1] | undefined;
  let queue: ReturnType<typeof createUiControlDelivery> | undefined, visible = true, wait = false, published = 0, throwRead = false;
  let entered!: () => void, finish!: () => void;
  const waiting = new Promise<void>(resolve => {entered = resolve;}), held = new Promise<void>(resolve => {finish = resolve;});
  const bindings: UiPresentationLeaseBinding[] = [];
  const owner: DesktopUiControlOwner = {hostIncarnationId, identity,
    authority: {...authority, registerWindow(raw, token) {registered = raw; interactive = token; return authority.registerWindow(raw, token);}},
    canObserve: async () => true, execute: async () => ({ok: false, code: "headless.forbidden"}),
    canPublish: () => false, authorizePublication: async () => false,
    readDelivery: () => queue, closeDelivery() {queue?.close();}, close: () => authority.close(),
    async readAssetWindowContents(raw, token, isCurrent) {
      const input = readUiAssetWindowContentsRequest(raw); assert.ok(input); assert.equal(token, interactive); assert.ok(isCurrent());
      bindings.push({target: input.target, isCurrent}); if (wait) {entered(); await held;}
      if (throwRead) throw new Error("Private read failure");
      const contents: AssetWindowContents = {workspaceId, target: {kind: "catalog", definitionRef: {kind: "asset-definition-version", id: normalizeAssetId("asset.report"), version: "1.0.0"}},
        effects: "none", executionReadiness: "not-checked", kind: "definition", view: {definition: {definitionId: normalizeAssetId("asset.report"), version: "1.0.0",
          assetType: "tool", assetFamily: "behavioral", displayName: "Actual saved report", description: "Private native contents", lifecycleStatus: "published",
          provenance: {sourceKind: "human-authored"}}}};
      return contents;
    },
    async readSystemWindowContents(raw, token, isCurrent) {
      const input = readUiAssetWindowContentsRequest(raw); assert.ok(input); assert.equal(token, interactive); assert.ok(isCurrent());
      bindings.push({target: input.target, isCurrent}); if (wait) {entered(); await held;}
      if (throwRead) throw Error("Private System read failure");
      return systemContents;
    },
    async authorizeIntent(workspace, intent, binding) {
      assert.equal(workspace, workspaceId); assert.equal(intent.action, isSystem ? lane === "systemEvidence" ? "show-system-evidence" : "open-system" : "show-asset"); assert.ok(binding); assert.ok(binding.isCurrent());
      bindings.push(binding); if (wait) {entered(); await held;}
      return {title: "Studio", summary: "Saved revision 2"};
    },
    contextChallenge: () => id,
    publishContext() {published++; return true;},
  };
  const lifecycle = registerDesktopUiControlIpc({ipcMain, getOwner: () => owner,
    resolve: actual => actual === event && visible ? {window, frame, isCurrent: () => visible} : undefined});
  try {
    assert.deepEqual(await handlers.get(DESKTOP_UI_CONTROL_CHANNELS.observe)!(event, workspaceId), {status: "ready"});
    assert.ok(registered && interactive);
    const agent = {...identity, registeredClientId: randomUUID(), agentSessionId: randomUUID(), isCurrent: () => true};
    const request = await authority.request({version: UI_CONTROL_VERSION, target: registered, taskId: randomUUID(), requestKey: randomUUID()}, agent);
    assert.equal(request.status, "ok"); if (request.status !== "ok") assert.fail("Missing request.");
    const accepted = await handlers.get(DESKTOP_UI_CONTROL_CHANNELS.accept)!(event, request.value.target) as {target: UiControlLeaseTarget};
    assert.ok(accepted?.target);
    const target = accepted.target;
    assert.ok(await handlers.get(DESKTOP_UI_CONTROL_CHANNELS.ready)!(event, target));
    const intent = isSystem ? lane === "systemEvidence" ? {action: "show-system-evidence" as const, evidenceTarget: {kind: "build" as const, systemId: systemContents.record.systemId, revisionId: systemContents.revision.revisionId, buildId: "build.synthetic", expectedBuildRevision: 1}} : systemContents.target : lane === "assetContents" ? {action: "show-asset" as const, assetTarget: {kind: "catalog" as const,
      definitionRef: {kind: "asset-definition-version" as const, id: "asset.report", version: "1.0.0"}}} :
      {action: "show-asset" as const, assetTarget: {kind: "studio-draft" as const, draftId: "studio.report", expectedRevision: 2}};
    queue = createUiControlDelivery({target, now: () => 1, isCurrent: () => !!interactive && !!authority.readInteractiveLease(target, interactive, true)});
    const commandId = randomUUID(); assert.equal(queue.submit({target, commandId, intent}).status, "accepted");
    const pull = handlers.get(DESKTOP_UI_CONTROL_CHANNELS.pull)!;
    const publish = handlers.get(DESKTOP_UI_CONTROL_CHANNELS.context)!;
    const pullInput = {target, sequence: 1}, contextInput = {target, challenge: id,
      context: {view: isSystem ? lane === "systemEvidence" ? "system-evidence" : "system" : "asset", ready: true, dirtyNavigationBlocked: false, selection: intent}};
    const first = await pull(event, pullInput) as {status?: string}; assert.equal(first.status, "command");
    assert.equal(await publish(event, contextInput), true); assert.equal(published, 1);
    assert.equal(await pull({}, pullInput).then(value => (value as {status?: string}).status), "unavailable");
    assert.equal(await publish({}, contextInput), false);
    const privateRead = handlers.get(isSystem ? DESKTOP_UI_CONTROL_CHANNELS.systemContents : DESKTOP_UI_CONTROL_CHANNELS.assetContents)!, privateInput = {...pullInput, commandId};
    if (lane === "assetContents" || isSystem) {
      const content = await privateRead(event, privateInput) as AssetWindowContents | SystemWindowContents;
      if ("revision" in content) {assert.deepEqual(content, systemContents); assert.ok(content.revision.instances.length >= 3);}
      else {assert.ok(content?.kind === "definition"); assert.equal(content.view.definition.description, "Private native contents");}
      const before = bindings.length;
      assert.equal(await privateRead({}, privateInput), undefined);
      assert.equal(await privateRead(event, {...privateInput, sequence: 2}), undefined);
      assert.equal(await privateRead(event, {...privateInput, commandId: randomUUID()}), undefined);
      assert.equal(await privateRead(event, {...privateInput, systemId: "system.caller"}), undefined);
      assert.equal(bindings.length, before);
      throwRead = true; assert.equal(await privateRead(event, privateInput), undefined); throwRead = false;
      assert.ok(await privateRead(event, privateInput), "A failed read releases its bounded operation slot.");
    }
    for (const binding of bindings) {assert.deepEqual(binding.target, target); assert.ok(binding.isCurrent());}
    const count = bindings.length; wait = true;
    const pending = lane === "pull" ? pull(event, pullInput) : lane === "context" ? publish(event, contextInput) : privateRead(event, privateInput);
    await waiting;
    if (lane === "assetContents" || lane === "systemContents") assert.equal(await privateRead(event, privateInput), undefined, "A duplicate private read cannot overtake the active operation.");
    visible = false; lifecycle.retire(window); finish();
    const late = await pending;
    if (lane === "pull") assert.deepEqual(late, {status: "unavailable"}); else assert.equal(late, lane === "context" ? false : undefined);
    assert.equal(bindings.length, count + 1); assert.equal(bindings[bindings.length - 1]!.isCurrent(), false);
    assert.equal(published, 1, "Late metadata cannot publish context after retirement.");
  } finally {finish(); queue?.close(); authority.close();}
});

test("only the exact current interactive sender can register a workspace, and a held read cannot restore it after retirement", async () => {
  const handlers = new Map<string, (event: unknown, input: unknown) => Promise<unknown>>();
  const ipcMain: IpcMainHandlePort = { handle(channel, listener) {
    handlers.set(channel, (event, input) => listener(event, input as never));
  } };
  const frame = {};
  const window = {};
  const authorizedEvent = {};
  const authorizationCalls: string[] = [];
  const retiredDocuments: unknown[] = [];
  let finish!: (value: boolean) => void;
  let held = true;
  const auth = createUiControlAuthority({ hostIncarnationId, now: () => 100,
    issueId: () => id, authorize: async () => true,
  });
  const owner: DesktopUiControlOwner = {
    hostIncarnationId,
    identity: {
      organizationId: createOrganizationId("fixture"), principalId: "fixture-user",
      principalDisplayName: "Fixture user", createdAt: "2026-11-14T00:00:00Z", updatedAt: "2026-11-14T00:00:00Z",
    },
    authority: auth,
    async execute() { return { ok: false, code: "headless.forbidden" }; },
    canPublish: () => false,
    authorizePublication: async () => false,
    readDelivery: () => undefined,
    readAssetWindowContents: async () => undefined,
    readSystemWindowContents: async () => undefined,
    closeDelivery: () => {},
    authorizeIntent: async () => undefined,
    publishContext: () => false,
    contextChallenge: () => undefined,
    close: () => auth.close(),
    canObserve(workspaceId: string) {
      authorizationCalls.push(workspaceId);
      return held ? new Promise<boolean>(resolve => { finish = resolve; }) : Promise.resolve(true);
    },
  };
  const lifecycle = registerDesktopUiControlIpc({ ipcMain, getOwner: () => owner, resolve: event =>
    event === authorizedEvent ? { window, frame, isCurrent: () => true } : undefined,
    notifyRetirement: (...entry) => retiredDocuments.push(entry),
  });
  const observe = handlers.get(DESKTOP_UI_CONTROL_CHANNELS.observe)!;
  assert.deepEqual(await observe({}, "fixture-workspace"), { status: "unavailable" });
  assert.deepEqual(await observe(authorizedEvent, { workspaceId: "fixture-workspace" }), { status: "unavailable" });
  const read = observe(authorizedEvent, "fixture-workspace");
  assert.deepEqual(readUiControlObservation(await observe(authorizedEvent, "fixture-workspace")), { status: "busy" });
  assert.deepEqual(authorizationCalls, ["fixture-workspace"]);
  lifecycle.retire(window);
  finish(true);
  assert.deepEqual(await read, { status: "unavailable" });
  assert.deepEqual(retiredDocuments, [], "No stale or unobserved attempt can be published to a window");
  held = false;
  assert.deepEqual(readUiControlObservation(await observe(authorizedEvent, "another-workspace")), { status: "ready" });
  assert.deepEqual(authorizationCalls, ["fixture-workspace", "another-workspace"]);
  assert.equal(await handlers.get(DESKTOP_UI_CONTROL_CHANNELS.revoke)!({}, null), false);
  assert.equal(readUiControlObservation({ status: "busy", request: null }), undefined);
  assert.equal(readUiControlObservation({ status: "ready", request: {} }), undefined);
});

test("a committed workspace or membership change denies the composed owner, and revoke before IPC egress discards the grant", async () => {
  const directory = await realpath(await mkdtemp(join(await realpath(tmpdir()), "desktop-window-control-")));
  const database = await openLocalSqliteDatabase({ policy: resolveLocalSqliteDatabasePolicy({ dataRootDirectory: directory }) });
  try {
    const organizationId = createOrganizationId("fixture-owner");
    const workspaceId = createWorkspaceId("window-workspace");
    const at = "2026-11-14T00:00:00Z";
    const identity = { organizationId, principalId: "user", principalDisplayName: "Fixture", createdAt: at, updatedAt: at };
    const organization = createStructuredOrganizationRepositories(database.documents);
    const membership = { organizationId, principalId: identity.principalId, role: "owner" as const, status: "active" as const, createdAt: at, updatedAt: at };
    await organization.organizations.saveOrganization({ organizationId, status: "active", displayName: "Fixture", createdAt: at, updatedAt: at });
    await organization.memberships.saveMembership(membership);
    const workspaces = createLocalWorkspaceRepository({ rootDirectory: directory, documents: database.documents.forOrganization(organizationId) });
    const workspace = { organizationId, workspaceId, status: "active" as const, displayName: "Fixture", createdAt: at, updatedAt: at };
    await workspaces.saveWorkspace(workspace);
    const composed = composeDesktopUiControl({ identity, hostIncarnationId, documents: database.documents, rootDirectory: directory, isOpen: () => true });
    const window = {};
    const frame = {};
    const trustedEvent = {};
    const handlers = new Map<string, (event: unknown, input: unknown) => Promise<unknown>>();
    const ipcMain: IpcMainHandlePort = { handle(channel, listener) {
      handlers.set(channel, (event, input) => listener(event, input as never));
    } };
    let target: Parameters<typeof composed.authority.registerWindow>[0];
    const retiredDeliveries: unknown[] = [];
    const owner = { ...composed, closeDelivery(attempt: Parameters<typeof composed.closeDelivery>[0]) {
      retiredDeliveries.push(attempt);
      composed.closeDelivery(attempt);
    }, authority: { ...composed.authority,
      registerWindow(input: unknown, token: Parameters<typeof composed.authority.registerWindow>[1]) {
        target = input;
        return composed.authority.registerWindow(input, token);
      },
      async accept(input: unknown, token: Parameters<typeof composed.authority.accept>[1]) {
        const result = await composed.authority.accept(input, token);
        if (result.status === "ok") assert.equal(composed.authority.revoke(result.value.target, token).status, "ok");
        return result;
      },
    } };
    let visible = true;
    const retiredDocuments: unknown[] = [];
    const lifecycle = registerDesktopUiControlIpc({ ipcMain, getOwner: () => owner, resolve: event =>
      event === trustedEvent && visible ? { window, frame, isCurrent: () => visible } : undefined,
      notifyRetirement: (...entry) => retiredDocuments.push(entry),
    });
    const observe = () => handlers.get(DESKTOP_UI_CONTROL_CHANNELS.observe)!(trustedEvent, workspaceId);
    const accept = (event: unknown, input: unknown) => handlers.get(DESKTOP_UI_CONTROL_CHANNELS.accept)!(event, input);
    await observe();
    const agent = { organizationId, principalId: identity.principalId, registeredClientId: randomUUID(),
      agentSessionId: randomUUID(), isCurrent: () => true };
    const nextRequest = async () => {
      const result = await composed.authority.request({ version: UI_CONTROL_VERSION, target,
        requestKey: randomUUID(), taskId: randomUUID() }, agent);
      assert.equal(result.status, "ok");
      if (result.status !== "ok") throw new Error("Expected a current fixture request.");
      return result.value;
    };
    const first = await nextRequest();
    assert.deepEqual(await observe(), { status: "ready", request: first });
    assert.equal(await accept({}, first.target), undefined);
    assert.equal(await accept(trustedEvent, first.target), undefined);
    assert.equal((await composed.authority.agentStatus(first.target, agent)).status, "ended");
    const second = await nextRequest();
    await observe();
    visible = false;
    lifecycle.retire(window);
    assert.deepEqual(await observe(), { status: "unavailable" });
    assert.deepEqual(retiredDeliveries, [second.target]);
    assert.deepEqual(retiredDocuments, [[window, frame, second.target]]);
    assert.equal(await accept(trustedEvent, second.target), undefined);
    assert.equal((await composed.authority.agentStatus(second.target, agent)).status, "ended");
    visible = true;
    const previous = second.target;
    assert.deepEqual(await observe(), { status: "ready" });
    const third = await nextRequest();
    assert.equal(third.target.windowId, previous.windowId);
    assert.notEqual(third.target.uiIncarnationId, previous.uiIncarnationId);
    assert.deepEqual(await handlers.get(DESKTOP_UI_CONTROL_CHANNELS.pull)!(trustedEvent,
      { target: { ...third.target, leaseId: randomUUID(), generation: 1 }, sequence: 1 }), { status: "unavailable" });
    await organization.memberships.saveMembership({ ...membership, status: "suspended" });
    assert.equal(await accept(trustedEvent, third.target), undefined);
    assert.deepEqual(await observe(), { status: "unavailable" });
    await organization.memberships.saveMembership(membership);
    assert.deepEqual(await observe(), { status: "ready" });
    await workspaces.updateWorkspace({ ...workspace, status: "archived" });
    assert.deepEqual(await observe(), { status: "unavailable" });
  } finally {
    await database.close();
    await rm(directory, { recursive: true, force: true });
  }
});
