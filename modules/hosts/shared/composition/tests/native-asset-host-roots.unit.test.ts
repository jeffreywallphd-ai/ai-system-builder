import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {lstat, mkdtemp, realpath, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import test, {type TestContext} from "node:test";
import {createInMemoryStructuredDocumentStore, type StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createStructuredOrganizationRepositories} from "../../../../adapters/persistence/organization";
import {createLocalWorkspaceRepository} from "../../../../adapters/persistence/workspace";
import {AuthorizeOperationService, createOrganizationAuthorizationPolicy} from "../../../../application/services/security";
import {createTenantPlacementConfig} from "../../../../contracts/config";
import {createOrganizationId} from "../../../../contracts/organization";
import {UI_CONTROL_VERSION, type HeadlessAssetWindowTarget} from "../../../../contracts/headless";
import {composeDesktopHost} from "../../../desktop/composition/composeDesktopHost";
import {composeServerHost} from "../../../server/composition/composeServerHost";
import {createAssetPreviewFixture, workspaceId, assetRef, at} from "./headless-asset-composition-fixture";

async function fixture(t: TestContext, kind: "Desktop" | "Managed") {
  const parent = await realpath(tmpdir()), folder = await realpath(await mkdtemp(path.join(parent, "native-asset-root-")));
  const original = await lstat(folder, {bigint: true});
  const organizationId = createOrganizationId(`native-root-${kind.toLowerCase()}`), principalId = "native-root-reader";
  const identity = {organizationId, principalId, principalDisplayName: "Synthetic reader", createdAt: at, updatedAt: at};
  const state = {live: true, context: {organizationId, principalId}, onRead: async (_namespace: string, _key: string) => {}};
  let close: () => Promise<void> = async () => {};
  t.after(async () => {
    state.onRead = async () => {}; state.live = false; await close();
    const current = await lstat(folder, {bigint: true});
    assert.equal(await realpath(folder), folder); assert.equal(path.dirname(folder), parent);
    assert.ok(current.isDirectory() && !current.isSymbolicLink()); assert.equal(current.dev, original.dev); assert.equal(current.ino, original.ino);
    await rm(folder, {recursive: true});
  });
  function watch(store: StructuredDocumentStore): StructuredDocumentStore {
    return {...store, forOrganization: id => watch(store.forOrganization(id)), async readDocument<T>(namespace: string, key: string) {
      const value = await store.readDocument<T>(namespace, key); await state.onRead(namespace, key); return value;
    }};
  }
  const documents = watch(createInMemoryStructuredDocumentStore()), partition = documents.forOrganization(organizationId);
  const repositories = createStructuredOrganizationRepositories(documents);
  const membership = {organizationId, principalId, role: "owner" as const, status: "active" as const, createdAt: at, updatedAt: at};
  await repositories.organizations.saveOrganization({organizationId, displayName: "Synthetic", status: "active", createdAt: at, updatedAt: at});
  await repositories.memberships.saveMembership(membership);
  const seed = await createAssetPreviewFixture();
  const namespaces = await seed.registrationDocuments.listNamespaces(); assert.ok(namespaces.length <= 16);
  for (const namespace of namespaces) for (const row of await seed.registrationDocuments.listDocuments(namespace)) {
    // Recreate the workspace under this Root's own organization. Preserve only
    // the fixture's pack activation, rather than adopting its foreign owner.
    if (namespace.startsWith("workspaces") && ["index.json", "workspace.json"].includes(row.key)) continue;
    // The preview-only fixture intentionally has a fake builtin and Model.
    // A real Root must install its own Foundation and never adopt those fakes.
    if (namespace === "model-registry" || row.key.includes("studio.conversation.message-composer")) continue;
    const target = kind === "Managed" && namespace === "asset-kernel" && row.key === "definitions.json" ? documents : partition;
    const value = namespace === "asset-kernel" && row.key === "definitions.json"
      ? (row.value as {definitionId: string}[]).filter(definition => definition.definitionId.startsWith("example.")) : row.value;
    await target.writeDocument(namespace, row.key, value, {updatedAt: row.updatedAt});
  }
  await createLocalWorkspaceRepository({rootDirectory: folder, documents: partition}).saveWorkspace({
    workspaceId, organizationId, displayName: "Saved Asset test workspace", status: "active", createdAt: at, updatedAt: at});
  const alive = () => state.live;
  if (kind === "Desktop") {
    const host = composeDesktopHost({persistence: {documents, organizationDocuments: partition}, localIdentity: identity,
      runtimeDataRootDirectory: folder, now: () => at, logSink() {},
      settings: {localSettingsFilePath: path.join(folder, "settings.json")},
      artifactRepo: {huggingFaceTokenConfigFilePath: path.join(folder, "no-token.json")}});
    close = host.shutdownBackgroundTasks;
    host.registerDesktopIpc({ipcMain: {handle() {}}, senderTrust: {isTrustedSender: () => true},
      storageRootDirectory: folder, runtimeRootDirectory: path.join(folder, "runtime")});
    const control = host.getUiControlOwner(); assert.ok(control);
    const owner = {...identity, isCurrent: alive}, hostIncarnationId = control.hostIncarnationId;
    const window = {hostIncarnationId, workspaceId, windowId: randomUUID(), uiIncarnationId: randomUUID()};
    assert.ok(control.authority.registerWindow(window, owner));
    const grant = {...identity, registeredClientId: randomUUID(), workspaceIds: [workspaceId] as const, operations: [],
      presentation: true as const, isCurrent: alive, isPresentationCurrent: alive}, session = randomUUID();
    const requested = await control.execute({version: UI_CONTROL_VERSION, operation: "window.request", input: {
      target: window, taskId: randomUUID(), requestKey: randomUUID()}}, grant, session);
    assert.ok(requested.ok && requested.value.kind === "request");
    const accepted = await control.authority.accept(requested.value.request.target, owner);
    assert.equal(accepted.status, "ok"); if (accepted.status !== "ok") throw Error("Missing test lease.");
    const target = accepted.value.target; assert.equal((await control.authority.ready(target, owner)).status, "ok");
    return {state, seed, repositories, membership, async deliver(selected: HeadlessAssetWindowTarget, sequence: number) {
      const commandId = randomUUID(), input = {target, sequence, commandId};
      const result = await control.execute({version: UI_CONTROL_VERSION, operation: "window.present", input: {
        target, commandId, intent: {action: "show-asset", assetTarget: selected}}}, grant, session);
      if (!result.ok) return {result};
      const queue = control.readDelivery(target); assert.ok(queue);
      assert.equal(queue.next(target, sequence).status, "delivered");
      return {result, read: () => control.readAssetWindowContents(input, owner, alive),
        acknowledge: () => {
          const receipt = queue.acknowledge(target, sequence, commandId, "applied");
          return receipt?.commandId === commandId && receipt.sequence === sequence && receipt.status === "applied";
        }};
    }};
  }
  const placement = createTenantPlacementConfig({mode: "dedicated", organizationId});
  const authorize = new AuthorizeOperationService(createOrganizationAuthorizationPolicy({...repositories, tenantPlacement: placement}),
    {createEventId: randomUUID, now: () => at});
  const host = composeServerHost({env: {NODE_ENV: "test"}, persistence: {documents, organizationDocuments: partition},
    organizationContextProvider: {getCurrentOrganizationContext: () => state.context}, organizationAuthorizer: authorize,
    managedSavedState: {authorize, listActiveSystems: async () => []},
    managedHeadlessAgent: {placement, browserObservationAuthorizer: authorize},
    pythonRuntimeEnvironmentPreparer: async () => assert.fail("Saved Asset display cannot start a model runtime."),
    settings: {localSettingsFilePath: path.join(folder, "settings.json")},
    artifactRepo: {providerCredentialRootDirectory: path.join(folder, "credentials"), huggingFaceTokenConfigFilePath: path.join(folder, "no-token.json")},
    now: () => at, logSink() {}});
  close = host.closeRuntimeDatabases;
  host.registerApi({app: {get() {}, post() {}, patch() {}, delete() {}}, storageRootDirectory: folder, runtimeRootDirectory: path.join(folder, "runtime")});
  await host.waitForAssetFoundation();
  const consent = host.getManagedBrowserConsent(); assert.ok(consent);
  const binding = {sameCredential(other: unknown) {return other === binding;}};
  const browser = {...identity, purpose: "browser" as const, registeredClientId: randomUUID(), isCurrent: alive, credentialBinding: binding};
  const actor = {...identity, purpose: "agent" as const, registeredClientId: randomUUID(), agentSessionId: randomUUID(), isCurrent: alive};
  const registered = await consent.register(browser, workspaceId, alive); assert.ok(registered?.target);
  const document = {target: registered.target, proof: registered.proof, identity: browser};
  const requested = await consent.execute({version: UI_CONTROL_VERSION, operation: "window.request", input: {
    target: registered.target, taskId: randomUUID(), requestKey: randomUUID()}}, actor, alive);
  assert.ok(requested.ok && requested.value.kind === "request");
  const accepted = await consent.consent(document, requested.value.request.target, "accept", alive); assert.ok(accepted);
  const target = accepted.target; assert.ok(await consent.consent(document, target, "ready", alive));
  return {state, seed, repositories, membership, async deliver(selected: HeadlessAssetWindowTarget, sequence: number) {
    const commandId = randomUUID(), input = {target, sequence, commandId};
    const result = await consent.execute({version: UI_CONTROL_VERSION, operation: "window.present", input: {
      target, commandId, intent: {action: "show-asset", assetTarget: selected}}}, actor, alive);
    if (!result.ok) return {result};
    const delivered = await consent.pullPresentation(document, {target, sequence}, alive);
    assert.equal(delivered?.result.status, "command"); assert.ok(delivered?.canPublish());
    return {result, read: async () => {
      const value = await consent.readAssetContents(document, input, alive); return value?.canPublish() ? value.result : undefined;
    }, acknowledge: async () => (await consent.acknowledgePresentation(document,
      {target, receipt: {sequence, commandId, status: "applied"}}, alive))?.result};
  }};
}

for (const kind of ["Desktop", "Managed"] as const) test(`${kind} Root shows original saved definition and plan views without execution`, {timeout: 30_000}, async t => {
  const f = await fixture(t, kind);
  const selections: HeadlessAssetWindowTarget[] = [{kind: "catalog", definitionRef: assetRef("example.format")},
    ...(["composition-plan", "setup", "validation"] as const).map(kind => ({kind, planId: f.seed.plan.planId, planUpdatedAt: f.seed.plan.updatedAt}))];
  let sequence = 1;
  for (const selected of selections) {
    const command = await f.deliver(selected, sequence++); assert.ok(command.result.ok && command.read && command.acknowledge);
    const contents = await command.read(); assert.ok(contents);
    assert.deepEqual(contents.target, selected); assert.equal(contents.effects, "none"); assert.equal(contents.executionReadiness, "not-checked");
    if (contents.kind === "definition") assert.equal(contents.view.definition.defaultConfiguration?.prefix, "Private default prefix");
    else if ("plan" in contents) assert.deepEqual(contents.plan.nodes, f.seed.plan.nodes);
    assert.doesNotMatch(JSON.stringify(command.result), /Private default prefix|Private selected prefix/);
    assert.equal(await command.acknowledge(), true);
  }
  const stale = await f.deliver({kind: "setup", planId: f.seed.plan.planId, planUpdatedAt: "2020-01-01T00:00:00.000Z"}, sequence);
  assert.equal(stale.result.ok, false);
  await f.repositories.memberships.saveMembership({...f.membership, status: "suspended"});
  const denied = await f.deliver(selections[0]!, sequence); assert.equal(denied.result.ok, false);
});

test("Managed Root withholds private saved data when the original actor changes during the read", {timeout: 30_000}, async t => {
  const f = await fixture(t, "Managed"), command = await f.deliver({kind: "catalog", definitionRef: assetRef("example.format")}, 1);
  assert.ok(command.result.ok && command.read);
  let changed = false;
  f.state.onRead = async (namespace, key) => {
    if (namespace === "asset-kernel" && key === "definitions.json") {changed = true; f.state.context = {...f.state.context, principalId: "different-user"};}
  };
  assert.equal(await command.read(), undefined); assert.equal(changed, true);
});
