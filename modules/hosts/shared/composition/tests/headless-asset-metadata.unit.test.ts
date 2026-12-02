import assert from "node:assert/strict";
import test from "node:test";
import {createInMemoryStructuredDocumentStore, type StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createLocalWorkspaceRepository, createLocalWorkspaceSystemPackActivationRepository} from "../../../../adapters/persistence/workspace";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {normalizeAssetId} from "../../../../contracts/asset";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_READ_OPERATIONS, type HeadlessReadRequest, type HeadlessHostIncarnationId} from "../../../../contracts/headless";
import type {ReadHeadlessAssetMetadataUseCase} from "../../../../application/use-cases/asset/headless-asset-metadata.use-case";
import {createSystemFoundationWorkspaceActivation} from "../../../../application/use-cases/workspace/workspace-system-pack-activation-policy";
import {SYSTEM_FOUNDATION_CURRENT_PACK_VERSION} from "../../../../application/services/asset-packs/system-packs/system-foundation-pack.constants";
import {composeDesktopHeadlessReads} from "../../../desktop/composition/composeDesktopHeadlessReads";
import {composeManagedAgentReads} from "../../../server/composition/composeManagedAgentReads";
import {composeHeadlessAssetMetadata, readHeadlessAssetMetadataResult} from "../headlessAssetMetadata";
import {draftFixture,organizationId as draftOrganizationId,workspaceId as draftWorkspaceId,exact} from "../../../../application/use-cases/asset/tests/headless-asset-draft-fixture";
import {createLocalAssetDefinitionRepositoryAdapter} from "../../../../adapters/persistence/asset";
import {composeInternalAssetRegistry} from "../composeInternalAssetRegistry";

const organizationId = createOrganizationId("asset-host-org"), workspaceId = createWorkspaceId("asset-host-workspace");
const hostIncarnationId = "ca353bdd-7793-44c6-8c36-c470be8c537c" as HeadlessHostIncarnationId;
const principalId = "principal.asset-test", at = "2026-11-30T00:00:00.000Z";
const ref = {kind: "asset-definition-version" as const, id: normalizeAssetId("custom.test"), version: "1.0.0"};
const query = {version, operation: "assets.list", input: {hostIncarnationId, workspaceId, limit: 1}} as const;
const card = () => ({definitionRef: {...ref}, assetType: "ui-component", assetFamily: "structural", displayName: "Example field", lifecycleStatus: "published", source: {}});
const inventory = () => ({workspaceId, assets: [card()], availability: "workspace-effective", executionReadiness: "not-checked"});
const record = () => ({workspaceId, asset: {...card(), ports: [], requirements: [], dependencies: [], slots: []},
  availability: "workspace-effective", executionReadiness: "not-checked", detailScope: "planning-summary", configurationValues: "not-included"});
const denied = {ok: false, code: "headless.forbidden"}, unavailable = {ok: false, code: "headless.unavailable"};

function fixture(host: "desktop" | "managed", owner?: ReadHeadlessAssetMetadataUseCase, configured = true) {
  const state = {live: true, planning: true, allowed: true, opens: 0, reads: 0, policies: 0, afterRead: false,
    fence: (() => true) as () => unknown, onPolicy: () => {}, onOpen: (() => {}) as () => void | Promise<void>, onRead: (() => {}) as () => void | Promise<void>,
    reply: {ok: true, operation: "assets.list", value: inventory()} as unknown, ownerOverride: undefined as unknown,
    createdOwner: undefined as {execute: (...args: never[]) => unknown} | undefined};
  const identity = {organizationId, principalId, purpose: "plan-review" as "plan-review" | "agent", registeredClientId: "synthetic-client"};
  const scopes: string[][] = [];
  const workspaces = {async readWorkspace(id: unknown) {return id === workspaceId ? {workspaceId, organizationId, displayName: "Test", status: "active" as const, createdAt: at, updatedAt: at} : undefined;}};
  const authorization = {async authorizeWorkspaceOperation(input: {operation: string; requiredScopes: readonly string[]}) {
    scopes.push([...input.requiredScopes]); state.policies++; state.onPolicy();
    assert.deepEqual(input.requiredScopes, input.operation === "headless.workspaces.list" ? ["workspace:read"] : ["workspace:read", "asset:read"]);
    if (!state.allowed || identity.principalId !== principalId) throw new Error("Synthetic private denial.");
  }};
  let dependencies: object;
  async function getAssets(this: unknown) {
    assert.equal(this, dependencies, "Capture the original factory receiver.");
    state.opens++; await state.onOpen();
    if (state.ownerOverride !== undefined) return state.ownerOverride;
    const result = {async execute(request: unknown, authority: Parameters<ReadHeadlessAssetMetadataUseCase["execute"]>[1]) {
      assert.equal(this, state.createdOwner, "Capture the original execute receiver.");
      state.reads++; await state.onRead(); state.afterRead = true;
      return owner ? owner.execute(request, authority) : state.reply;
    }};
    state.createdOwner = result as never; return result;
  }
  const unexpected = () => assert.fail("Asset metadata must not initialize systems, providers or runtime features.");
  const read = host === "desktop" ? (() => {
    const options = {hostIncarnationId, identity, workspaceRepository: workspaces, authorization,
      getUseCases: unexpected, ...(configured ? {getAssetMetadata: getAssets as never} : {}), isOpen: () => state.live};
    dependencies = options;
    const handler = composeDesktopHeadlessReads(options);
    return (request: HeadlessReadRequest = query) => handler(request, async () => ({...identity, workspaceIds: [workspaceId],
      operations: HEADLESS_READ_OPERATIONS, ...(state.planning ? {planReview: true as const} : {}), isCurrent: state.fence as () => boolean}));
  })() : (() => {
    const options = {hostIncarnationId, contexts: {getCurrentOrganizationContext: () => identity}, workspaces, authorization,
      systems: {listTemplates: {execute: unexpected}, read: {execute: unexpected}}, ...(configured ? {getAssetMetadata: getAssets as never} : {})};
    dependencies = options;
    const handler = composeManagedAgentReads(options);
    return (request: HeadlessReadRequest = query) => {identity.purpose = state.planning ? "plan-review" : "agent";
      return handler(request, identity, () => state.live && state.fence() as boolean);};
  })();
  return {state, identity, scopes, read, dependencies: dependencies!};
}

for (const host of ["desktop", "managed"] as const) {
  test(`${host} asset reads advertise only supported plan-review operations and preserve exact details`, async () => {
    const f = fixture(host);
    const described = await f.read({version, operation: "host.describe", input: {}});
    assert.ok(described.ok && described.operation === "host.describe");
    assert.ok(described.value.operations.includes("assets.list") && described.value.operations.includes("assets.read"));
    assert.deepEqual(await f.read(), {ok: true, operation: "assets.list", value: inventory()});
    f.state.reply = {ok: true, operation: "assets.read", value: record()};
    assert.deepEqual(await f.read({version, operation: "assets.read", input: {hostIncarnationId, workspaceId, definitionRef: ref}}), f.state.reply);
    const missing = fixture(host, undefined, false);
    const absent = await missing.read({version, operation: "host.describe", input: {}});
    assert.ok(absent.ok && absent.operation === "host.describe");
    assert.equal(absent.value.operations.includes("assets.list"), false);
    assert.deepEqual(await missing.read(), {ok: false, code: "headless.unsupported-operation"});
    assert.equal(missing.state.opens, 0);
  });

  test(`${host} requires current purpose, workspace permission and strict immediate fences before factories`, async () => {
    const f = fixture(host);
    f.state.planning = false; assert.deepEqual(await f.read(), denied); assert.equal(f.state.opens, 0);
    f.state.planning = true; f.state.allowed = false; assert.deepEqual(await f.read(), denied); assert.equal(f.state.opens, 0);
    f.state.allowed = true;
    for (const fence of [() => false, () => undefined, () => Promise.resolve(true), () => Promise.reject(new Error("private")), () => {throw new Error("private");}]) {
      f.state.fence = fence; assert.deepEqual(await f.read(), denied); assert.equal(f.state.opens, 0);
    }
    f.state.fence = () => true;
    assert.deepEqual(await f.read({...query, input: {...query.input, workspaceId: createWorkspaceId("foreign-workspace")}}), denied);
    assert.equal(f.state.opens, 0);
  });

  test(`${host} denies changes during factory, read and final policy waits`, async () => {
    for (const boundary of ["onOpen", "onRead", "onPolicy"] as const) {
      for (const field of ["live", "permission", "principal", "client"] as const) {
        const f = fixture(host);
        f.state[boundary] = () => {
          if (boundary === "onPolicy" && !f.state.afterRead) return;
          if (field === "live") f.state.live = false;
          if (field === "permission") f.state.allowed = false;
          if (field === "principal") f.identity.principalId = "principal.withdrawn";
          if (field === "client") f.identity.registeredClientId = "client.changed";
        };
        assert.deepEqual(await f.read(), denied, `${boundary}/${field}`);
        if (boundary === "onOpen") assert.equal(f.state.reads, 0);
      }
    }
  });

  test(`${host} captures original factory and execute receiver before later permission checks`, async () => {
    const f = fixture(host);
    f.state.onPolicy = () => {
      Object.assign(f.dependencies, {getAssetMetadata: () => assert.fail("No replacement factory.")});
      if (f.state.createdOwner) f.state.createdOwner.execute = () => assert.fail("No replacement execute method.");
    };
    assert.deepEqual(await f.read(), {ok: true, operation: "assets.list", value: inventory()});
    const g = fixture(host); let getters = 0;
    g.state.ownerOverride = Object.defineProperty({}, "execute", {enumerable: true, get() {getters++; return () => assert.fail("Do not call an accessor.");}});
    assert.deepEqual(await g.read(), unavailable); assert.equal(getters, 0);
  });

  test(`${host} rejects active input before ownership and accepts original opaque cursors`, async () => {
    const f = fixture(host); let traps = 0;
    for (const request of [new Proxy(query, {ownKeys() {traps++; return [];}}),
      {...query, input: new Proxy(query.input, {ownKeys() {traps++; return [];}})},
      {version, operation: "assets.read", input: {hostIncarnationId, workspaceId, definitionRef: new Proxy(ref, {ownKeys() {traps++; return [];}})}}])
      assert.deepEqual(await f.read(request as HeadlessReadRequest), {ok: false, code: "headless.invalid-request"});
    assert.equal(traps, 0); assert.equal(f.state.opens, 0);
    const cursor = "q".repeat(4096);
    f.state.reply = {ok: true, operation: "assets.list", value: {...inventory(), nextCursor: cursor}};
    assert.equal((await f.read()).ok, true);
    f.state.reply = {ok: true, operation: "assets.list", value: inventory()};
    assert.equal((await f.read({...query, input: {...query.input, cursor}})).ok, true);
  });

  test(`${host} detaches reply data before a later policy wait and rejects private or foreign results`, async () => {
    const f = fixture(host); const value = inventory(); f.state.reply = {ok: true, operation: "assets.list", value};
    f.state.onPolicy = () => {if (f.state.afterRead) value.assets[0].displayName = "Changed after read";};
    const result = await f.read(); assert.ok(result.ok && result.operation === "assets.list");
    assert.equal(result.value.assets[0].displayName, "Example field");
    for (const value of [{...inventory(), privatePath: "C:/private"}, {...inventory(), executionReadiness: "ready"},
      {...inventory(), workspaceId: "workspace.foreign"}, {...inventory(), assets: [{...card(), sourceCode: "private"}]},
      {...inventory(), assets: [card(), card()]}]) {
      const g = fixture(host); g.state.reply = {ok: true, operation: "assets.list", value}; assert.deepEqual(await g.read(), unavailable);
    }
    const g = fixture(host); let traps = 0;
    g.state.reply = new Proxy({}, {getPrototypeOf() {traps++; throw new Error("private");}});
    assert.deepEqual(await g.read(), unavailable); assert.equal(traps, 0);
    g.state.reply = {ok: true, operation: "assets.list", value: {...inventory(), assets: [new Proxy(card(), {ownKeys() {traps++; return [];}})]}};
    assert.deepEqual(await g.read(), unavailable); assert.equal(traps, 0);
  });
}

test("actual metadata assembly uses the original organization facade without installing or writing", async () => {
  const root = createInMemoryStructuredDocumentStore(), documents = root.forOrganization(organizationId);
  const workspaceRepository = createLocalWorkspaceRepository({rootDirectory: "synthetic-root", documents});
  await workspaceRepository.saveWorkspace({workspaceId, organizationId, displayName: "Fixture", status: "active", createdAt: at, updatedAt: at});
  const activations = createLocalWorkspaceSystemPackActivationRepository({rootDirectory: "synthetic-root", documents});
  await activations.saveWorkspaceSystemPackActivation(createSystemFoundationWorkspaceActivation(workspaceId, at, undefined, SYSTEM_FOUNDATION_CURRENT_PACK_VERSION));
  let writes = 0;
  const noWrite = async (): Promise<never> => {writes++; throw new Error("Metadata assembly must not write.");};
  function readOnly(store: StructuredDocumentStore): StructuredDocumentStore {
    return {organizationId: store.organizationId, forOrganization: id => readOnly(store.forOrganization(id)),
      readDocument: store.readDocument.bind(store), listNamespaces: store.listNamespaces.bind(store), listDocuments: store.listDocuments.bind(store),
      writeDocument: noWrite, deleteDocument: noWrite,
      runInTransaction: work => store.runInTransaction(transaction => work(readOnly(transaction)))};
  }
  const access = {async authorize(id: unknown, _operation: string, scope: unknown) {assert.equal(id, workspaceId); assert.equal(scope, "asset:read");}};
  await assert.rejects(composeHeadlessAssetMetadata(root, "synthetic-root", access));
  const owner = await composeHeadlessAssetMetadata(readOnly(documents), "synthetic-root", access);
  for (const host of ["desktop", "managed"] as const) {
    const f = fixture(host, owner); const page = await f.read(); assert.ok(page.ok && page.operation === "assets.list");
    assert.equal(page.value.assets.length, 1); assert.equal(page.value.assets[0].source.effectiveSourceKind, "system-activated");
    const result = await f.read({version, operation: "assets.read", input: {hostIncarnationId, workspaceId, definitionRef: page.value.assets[0].definitionRef}});
    assert.ok(result.ok && result.operation === "assets.read");
    assert.equal(result.value.executionReadiness, "not-checked");
  }
  assert.equal(writes, 0);
});

test("trusted platform definition reads retain workspace publication visibility and never fall back to organization shadows", async () => {
  const f=await draftFixture(),rootDirectory="synthetic-platform-read-root";
  await createLocalWorkspaceRepository({documents:f.documents,rootDirectory}).saveWorkspace({workspaceId:draftWorkspaceId,
    organizationId:draftOrganizationId,displayName:"Synthetic published workspace",status:"active",createdAt:at,updatedAt:at});
  const reviewed=await f.studioOwner.review({workspaceId:draftWorkspaceId,draftId:"studio.existing" as never,expectedRevision:1,actorId:"synthetic-author"});assert.ok(reviewed.ok);
  const published=await f.studioOwner.publish({workspaceId:draftWorkspaceId,draftId:reviewed.value.draftId,expectedRevision:reviewed.value.revision,actorId:"synthetic-author"});assert.ok(published.ok);
  const reference=exact("asset.studio"),definition=await f.definitions.getDefinition(reference);assert.ok(definition);
  await createLocalAssetDefinitionRepositoryAdapter({documents:f.rootDocuments,rootDir:rootDirectory}).saveDefinition({...definition,displayName:"Platform selected definition"});
  let writes=0;
  const noWrite=async ():Promise<never> => {writes++;throw new Error("Read-only metadata must not write.");};
  function readOnly(store:StructuredDocumentStore):StructuredDocumentStore {
    return {organizationId:store.organizationId,forOrganization:id=>readOnly(store.forOrganization(id)),
      readDocument:store.readDocument.bind(store),listDocuments:store.listDocuments.bind(store),listNamespaces:store.listNamespaces.bind(store),
      writeDocument:noWrite,deleteDocument:noWrite,runInTransaction:visit=>store.runInTransaction(owner=>visit(readOnly(owner)))};
  }
  const request={version,operation:"assets.read",input:{hostIncarnationId:f.authority.hostIncarnationId,workspaceId:draftWorkspaceId,definitionRef:reference}};
  const other=createWorkspaceId("workspace.other-publication");
  const access={async authorize(id:unknown,_operation:string,permission:unknown) {
    assert.ok(id===draftWorkspaceId || id===other);assert.equal(permission,"asset:read");
  }};
  const ordinary=await composeHeadlessAssetMetadata(readOnly(f.documents),rootDirectory,access);
  const shadow=await ordinary.execute(request,f.authority);assert.ok(shadow.ok && shadow.operation==="assets.read");
  assert.notEqual(shadow.value.asset.displayName,"Platform selected definition");
  const trusted={definitionDocuments:readOnly(f.rootDocuments)};
  const pending=composeHeadlessAssetMetadata(readOnly(f.documents),rootDirectory,access,trusted);
  trusted.definitionDocuments=readOnly(f.documents);
  const platform=await pending;
  const selected=await platform.execute(request,f.authority);assert.ok(selected.ok && selected.operation==="assets.read");
  assert.equal(selected.value.asset.displayName,"Platform selected definition");
  const absent=await composeHeadlessAssetMetadata(readOnly(f.documents),rootDirectory,access,{definitionDocuments:readOnly(createInMemoryStructuredDocumentStore())});
  assert.deepEqual(await absent.execute(request,f.authority),{ok:false,code:"headless.not-found"});
  await createLocalWorkspaceRepository({documents:f.documents,rootDirectory}).saveWorkspace({workspaceId:other,
    organizationId:draftOrganizationId,displayName:"Other workspace",status:"active",createdAt:at,updatedAt:at});
  await createLocalWorkspaceSystemPackActivationRepository({documents:f.documents,rootDirectory})
    .saveWorkspaceSystemPackActivation(createSystemFoundationWorkspaceActivation(other,at,undefined,SYSTEM_FOUNDATION_CURRENT_PACK_VERSION));
  const registry=composeInternalAssetRegistry({documents:readOnly(f.documents),rootDirectory,definitionDocuments:readOnly(f.rootDocuments)});
  await assert.rejects(registry.workspaceReadFacade.readDefinitionDetail(reference,{workspaceId:other}),
    {code:"workspace-asset-not-in-effective-view"});
  assert.deepEqual(await platform.execute({...request,input:{...request.input,workspaceId:other}},
    {...f.authority,context:{...f.authority.context,workspaceId:other}}),unavailable);
  f.state.allowed=false;
  assert.deepEqual(await platform.execute(request,f.authority),{ok:false,code:"headless.forbidden"});assert.equal(writes,0);
});

test("Node result capture correlates operations and exact definitions, preserves safe errors and rejects active values", () => {
  assert.deepEqual(readHeadlessAssetMetadataResult({ok: false, code: "headless.not-found"}, query), {ok: false, code: "headless.not-found"});
  assert.deepEqual(readHeadlessAssetMetadataResult({ok: false, code: "C:/private"}, query), unavailable);
  assert.deepEqual(readHeadlessAssetMetadataResult({ok: false, code: "headless.forbidden", message: "private"}, query), unavailable);
  assert.deepEqual(readHeadlessAssetMetadataResult({ok: true, operation: "assets.read", value: record()}, query), unavailable);
  const request = {version, operation: "assets.read", input: {hostIncarnationId, workspaceId, definitionRef: ref}} as const;
  assert.deepEqual(readHeadlessAssetMetadataResult({ok: true, operation: "assets.read", value: {...record(), asset: {...record().asset, definitionRef: {...ref, version: "9.0.0"}}}}, request), unavailable);
});
