import assert from "node:assert/strict";
import test from "node:test";
import {createInMemoryStructuredDocumentStore, type StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createStructuredSystemBuilderRepository} from "../../../../adapters/persistence/system-builder";
import {createLocalWorkspaceRepository} from "../../../../adapters/persistence/workspace";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {normalizeAssetId} from "../../../../contracts/asset";
import {normalizeSystemBuilderSystemId, normalizeSystemBuilderRevisionId, type SystemBuilderRecord, type SystemBuilderRevision} from "../../../../contracts/system-builder";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_READ_OPERATIONS, type HeadlessReadRequest, type HeadlessSystemLifecycleInputsRequest, type HeadlessSystemResourceReference} from "../../../../contracts/headless";
import {composeDesktopHeadlessReads} from "../../../desktop/composition/composeDesktopHeadlessReads";
import {composeManagedAgentReads} from "../../../server/composition/composeManagedAgentReads";
import {composeHeadlessSystemLifecycleInputs, type GetHeadlessSystemLifecycleInputs} from "../headlessSystemLifecycleInputs";
import {PrepareGuidedSystemBuildUseCase, type GuidedSystemBuildProfile} from "../../../../application/use-cases/system-build";

export const organizationId = createOrganizationId("organization.lifecycle"), workspaceId = createWorkspaceId("workspace.lifecycle");
export const hostIncarnationId = "c425ba17-cf4b-4eac-8bb9-294a4d7afc6e" as HeadlessSystemLifecycleInputsRequest["input"]["hostIncarnationId"];
export const principalId = "principal.lifecycle", clientId = "f9e1253a-2e5a-49ea-a76c-f6b0d89a3972", at = "2026-12-02T00:00:00.000Z";
export const systemId = normalizeSystemBuilderSystemId("system.example"), revisionId = normalizeSystemBuilderRevisionId("revision.1");
export const query: HeadlessSystemLifecycleInputsRequest = {version, operation: "systems.lifecycle-inputs", input: {hostIncarnationId, workspaceId, selection: {kind: "system", systemId, revisionId}}};
export const lifecycleValue = () => ({workspaceId, kind: "system" as const, systemId, revisionId, effects: "none" as const, executionReadiness: "not-checked" as const,
  resources: [] as HeadlessSystemResourceReference[], recordStatus: "validated" as const, recordRevision: 1, revisionNumber: 1, isCurrentRevision: true, instanceCount: 3, bindingCount: 2});
const denied = {ok: false, code: "headless.forbidden"}, unavailable = {ok: false, code: "headless.unavailable"};

export function lifecycleHostFixture(host: "desktop" | "managed", configured = true, originalFactory?: GetHeadlessSystemLifecycleInputs) {
  const state = {live: true, allowed: true, planning: true, modelAllowed: true, artifactAllowed: true, opens: 0, reads: 0, afterRead: false,
    fence: (() => true) as () => unknown, onPolicy: (() => {}) as () => void | Promise<void>, onOpen: (() => {}) as () => void | Promise<void>, onRead: (() => {}) as () => void | Promise<void>,
    reply: {ok: true, value: lifecycleValue()} as unknown, ownerOverride: undefined as unknown,
    owner: undefined as {execute: (...args: never[]) => unknown} | undefined};
  const identity = {organizationId, principalId, purpose: "plan-review" as "plan-review" | "agent", registeredClientId: clientId};
  const scopes: string[][] = [];
  const workspaces = {async readWorkspace(id: unknown) {return id === workspaceId ? {workspaceId, organizationId, displayName: "Synthetic", status: "active" as const, createdAt: at, updatedAt: at} : undefined;}};
  const authorization = {async authorizeWorkspaceOperation(input: {requiredScopes: readonly string[]}) {
    scopes.push([...input.requiredScopes]); await state.onPolicy();
    if (!state.allowed || input.requiredScopes.includes("model:read") && !state.modelAllowed || input.requiredScopes.includes("artifact:read") && !state.artifactAllowed) throw new Error("PRIVATE denied");
  }};
  let dependencies: object;
  const getInputs: GetHeadlessSystemLifecycleInputs = async function(this: unknown, authorizeResource) {
    assert.equal(this, dependencies); state.opens++; await state.onOpen();
    if (state.ownerOverride !== undefined) return state.ownerOverride as never;
    const owner = {async execute(request: unknown) {
      assert.equal(this, state.owner); state.reads++; await state.onRead(); state.afterRead = true;
      const row = state.reply as {value?: ReturnType<typeof lifecycleValue>};
      if (row?.value?.resources) for (const resource of row.value.resources) await authorizeResource(workspaceId, resource);
      assert.ok(request && typeof request === "object"); return state.reply;
    }};
    state.owner = owner as never; return owner as never;
  };
  const unexpected = () => assert.fail("A lifecycle read cannot start an unrelated feature or runtime.");
  const read = host === "desktop" ? (() => {
    const options = {hostIncarnationId, identity, workspaceRepository: workspaces, authorization, getUseCases: unexpected,
      ...(configured ? {getSystemLifecycleInputs: originalFactory ?? getInputs} : {}), isOpen: () => state.live};
    dependencies = options; const handler = composeDesktopHeadlessReads(options);
    return (request: HeadlessReadRequest = query) => handler(request, async () => ({...identity, workspaceIds: [workspaceId], operations: HEADLESS_READ_OPERATIONS,
      ...(state.planning ? {planReview: true as const} : {}), isCurrent: state.fence as () => boolean}));
  })() : (() => {
    const options = {hostIncarnationId, contexts: {getCurrentOrganizationContext: () => identity}, workspaces, authorization,
      systems: {listTemplates: {execute: unexpected}, read: {execute: unexpected}}, ...(configured ? {getSystemLifecycleInputs: originalFactory ?? getInputs} : {})};
    dependencies = options; const handler = composeManagedAgentReads(options);
    return (request: HeadlessReadRequest = query) => {identity.purpose = state.planning ? "plan-review" : "agent";
      return handler(request, identity, () => state.live && state.fence() as boolean);};
  })();
  return {state, identity, scopes, workspaces, authorization, getInputs, read, dependencies: dependencies!};
}

for (const host of ["desktop", "managed"] as const) {
  test(`${host} exposes only configured current planning reads and preserves exact passive results`, async () => {
    const f = lifecycleHostFixture(host), described = await f.read({version, operation: "host.describe", input: {}});
    assert.ok(described.ok && described.operation === "host.describe" && described.value.operations.includes(query.operation));
    assert.deepEqual(await f.read(), {ok: true, operation: query.operation, value: lifecycleValue()});
    const missing = lifecycleHostFixture(host, false), absent = await missing.read({version, operation: "host.describe", input: {}});
    assert.ok(absent.ok && absent.operation === "host.describe" && !absent.value.operations.includes(query.operation));
    assert.deepEqual(await missing.read(), {ok: false, code: "headless.unsupported-operation"}); assert.equal(missing.state.opens, 0);
  });
  test(`${host} requires purpose, live strict-true grants and workspace authority before opening`, async () => {
    const f = lifecycleHostFixture(host);
    f.state.planning = false; assert.deepEqual(await f.read(), denied); f.state.planning = true;
    f.state.allowed = false; assert.deepEqual(await f.read(), denied); f.state.allowed = true;
    for (const check of [() => false, () => undefined, () => Promise.resolve(true), () => Promise.reject(new Error("PRIVATE")), () => {throw new Error("PRIVATE");}]) {
      f.state.fence = check; assert.deepEqual(await f.read(), denied);
    }
    f.state.fence = () => true;
    assert.deepEqual(await f.read({...query, input: {...query.input, workspaceId: createWorkspaceId("workspace.foreign")}}), denied); assert.equal(f.state.opens, 0);
  });
  test(`${host} preserves original factory/policy/execute receivers and fences every permission wait`, async () => {
    const f = lifecycleHostFixture(host); let replaced = false;
    f.state.onPolicy = () => {
      if (!replaced) {replaced = true; Object.assign(f.dependencies, {getSystemLifecycleInputs: () => assert.fail("No replacement factory")});}
      if (f.state.owner) f.state.owner.execute = () => assert.fail("No replacement execute");
    };
    assert.deepEqual(await f.read(), {ok: true, operation: query.operation, value: lifecycleValue()});
    for (const boundary of ["onOpen", "onRead", "onPolicy"] as const) for (const lost of ["live", "policy", "principal", "client"] as const) {
      const g = lifecycleHostFixture(host); g.state[boundary] = () => {
        if (boundary === "onPolicy" && !g.state.afterRead) return;
        if (lost === "live") g.state.live = false; if (lost === "policy") g.state.allowed = false;
        if (lost === "principal") g.identity.principalId = "principal.retired"; if (lost === "client") g.identity.registeredClientId = "client.retired";
      };
      assert.deepEqual(await g.read(), denied, `${boundary}/${lost}`);
    }
  });
  test(`${host} adds original Model and artifact permissions for sensitive references`, async () => {
    for (const resource of [{instanceId: "node.model", kind: "model-record", modelRecordId: "model.saved"}, {instanceId: "node.rag", kind: "asset-reference", reference: {kind: "resource", id: "source.saved"}}] as const) {
      const f = lifecycleHostFixture(host); f.state.reply = {ok: true, value: {...lifecycleValue(), resources: [resource]}};
      assert.ok((await f.read()).ok); assert.ok(f.scopes.some(scopes => scopes.includes(resource.kind === "model-record" ? "model:read" : "artifact:read")));
      f.state.modelAllowed = false; f.state.artifactAllowed = false; assert.deepEqual(await f.read(), denied);
    }
  });
  test(`${host} rejects active inputs and malformed/private/foreign replies without invoking getters or traps`, async () => {
    const f = lifecycleHostFixture(host); let effects = 0;
    for (const request of [new Proxy(query, {ownKeys() {effects++; return [];}}), {...query, input: new Proxy(query.input, {getPrototypeOf() {effects++; return null;}})}])
      assert.deepEqual(await f.read(request), {ok: false, code: "headless.invalid-request"});
    assert.equal(effects, 0); assert.equal(f.state.opens, 0);
    f.state.ownerOverride = Object.defineProperty({}, "execute", {enumerable: true, get() {effects++; return () => assert.fail();}});
    assert.deepEqual(await f.read(), unavailable); assert.equal(effects, 0); f.state.ownerOverride = undefined;
    for (const reply of [{ok: true, value: {...lifecycleValue(), configuration: "PRIVATE"}},
      {ok: true, value: {...lifecycleValue(), systemId: "system.foreign"}},
      {ok: true, operation: query.operation, value: lifecycleValue()},
      {ok: false, code: "headless.forbidden", message: "PRIVATE"},
      new Proxy({}, {getPrototypeOf() {effects++; return null;}})]) {
      f.state.reply = reply; assert.deepEqual(await f.read(), unavailable);
    }
    assert.equal(effects, 0);
  });
  test(`${host} detaches a complete reply before final policy callbacks`, async () => {
    const f = lifecycleHostFixture(host), value = lifecycleValue(); f.state.reply = {ok: true, value};
    f.state.onPolicy = () => {if (f.state.afterRead) value.instanceCount = 99;};
    const reply = await f.read(); assert.ok(reply.ok && reply.operation === query.operation && reply.value.kind === "system"); assert.equal(reply.value.instanceCount, 3);
  });
}

test("actual original organization-scoped preparation and metadata remain read-only with a captured profile and without installation", async t => {
  const root = createInMemoryStructuredDocumentStore(), documents = root.forOrganization(organizationId), systems = createStructuredSystemBuilderRepository(documents);
  const composition: SystemBuilderRevision["composition"] = {compositionId: "composition.test", compositionType: "system", displayName: "PRIVATE", version: "1.0.0", lifecycleStatus: "validated", rootInstanceRefs: [], instanceRefs: [], provenance: {sourceKind: "system-generated"}};
  const record: SystemBuilderRecord = {systemId, targetWorkspaceId: workspaceId, name: "PRIVATE", status: "validated", revision: 1, currentRevisionId: revisionId,
    composition, createdAt: at, updatedAt: at, createdBy: "synthetic-author", updatedBy: "synthetic-author"};
  const revision: SystemBuilderRevision = {systemId, revisionId, targetWorkspaceId: workspaceId, revisionNumber: 1, composition,
    instances: ["page", "form", "field"].map(id => ({instanceId: `node.${id}`, definitionRef: {kind: "asset-definition-version" as const, id: normalizeAssetId(`synthetic.${id}`), version: "1.0.0"},
      lifecycleStatus: "validated" as const, provenance: {sourceKind: "system-generated" as const}})), bindings: [], validationIssues: [], createdAt: at, createdBy: "synthetic-author"};
  await systems.createRecordAndRevision(record, revision);
  await createLocalWorkspaceRepository({documents, rootDirectory: "synthetic-lifecycle"}).saveWorkspace({workspaceId, organizationId, displayName: "Synthetic", status: "active", createdAt: at, updatedAt: at});
  let writes = 0;
  const noWrite = async (): Promise<never> => {writes++; throw new Error("No metadata write");};
  function readOnly(store: StructuredDocumentStore): StructuredDocumentStore {
    return {organizationId: store.organizationId, forOrganization: id => readOnly(store.forOrganization(id)), readDocument: store.readDocument.bind(store),
      listNamespaces: store.listNamespaces.bind(store), listDocuments: store.listDocuments.bind(store), writeDocument: noWrite, deleteDocument: noWrite,
      runInTransaction: work => store.runInTransaction(transaction => work(readOnly(transaction)))};
  }
  const profile = {id: "local-desktop", label: "Synthetic", deploymentProfile: "local-desktop", availableCapabilities: [], permittedTrustLevels: ["system-trusted"], hostApiVersion: "1.0.0", toolchainProfile: "synthetic/1"} as const;
  const expected = structuredClone(profile), seen: GuidedSystemBuildProfile[] = [];
  const originalPrepare = PrepareGuidedSystemBuildUseCase.prototype.execute;
  t.mock.method(PrepareGuidedSystemBuildUseCase.prototype, "execute", async function(this: PrepareGuidedSystemBuildUseCase, command: Parameters<typeof originalPrepare>[0]) {
    // Inspect the actual original owner's injected profile, then execute its
    // unmodified metadata behavior. This supplies no ready/build substitute.
    seen.push(Object.getOwnPropertyDescriptor(this, "profile")!.value as GuidedSystemBuildProfile);
    return originalPrepare.call(this, command);
  });
  const options = {documents: readOnly(documents), rootDirectory: "synthetic-lifecycle", workspaceAccess: {async authorize() {}}, authorizeResource: async () => {}, profile};
  const owner = composeHeadlessSystemLifecycleInputs(options), authority = {hostIncarnationId, clientId, context: {organizationId, principalId, workspaceId}, isCurrent: () => true, stillAllowed: async () => true};
  Object.assign(profile, {id: "changed-after-construction", deploymentProfile: "cloud-server", availableCapabilities: ["network.request"], permittedTrustLevels: ["workspace-approved"]});
  const read = await owner.execute(query, authority); assert.ok(read.ok && read.value.kind === "system"); assert.equal(read.value.instanceCount, 3);
  const prepared = await owner.execute({...query, input: {...query.input, selection: {kind: "build-preparation", systemId, revisionId}}}, authority);
  assert.ok(prepared.ok && prepared.value.kind === "build-preparation"); assert.equal(prepared.value.checks.length, 5);
  assert.equal(prepared.value.ready, false); assert.equal(prepared.value.checks.find(row => row.id === "implementations")?.status, "blocked");
  assert.equal(prepared.value.effects, "none"); assert.equal(prepared.value.executionReadiness, "not-checked");
  assert.deepEqual(seen[0], expected); assert.ok(Object.isFrozen(seen[0]) && Object.isFrozen(seen[0]!.availableCapabilities) && Object.isFrozen(seen[0]!.permittedTrustLevels));
  assert.notStrictEqual(seen[0], profile); assert.notStrictEqual(seen[0]!.availableCapabilities, profile.availableCapabilities);
  assert.doesNotMatch(JSON.stringify([read, prepared]), /PRIVATE|toolchain|sourceCode|configuration/); assert.equal(writes, 0);
  for (const host of ["desktop", "managed"] as const) {
    const f = lifecycleHostFixture(host, true, async authorizeResource => composeHeadlessSystemLifecycleInputs({...options, authorizeResource}));
    const publicRead = await f.read(); assert.ok(publicRead.ok && publicRead.operation === query.operation && publicRead.value.kind === "system", `${host}: ${JSON.stringify(publicRead)}`);
    assert.equal(publicRead.value.instanceCount, 3);
    const publicPreparation = await f.read({...query, input: {...query.input, selection: {kind: "build-preparation", systemId, revisionId}}});
    assert.ok(publicPreparation.ok && publicPreparation.operation === query.operation && publicPreparation.value.kind === "build-preparation", `${host}: ${JSON.stringify(publicPreparation)}`);
    assert.equal(publicPreparation.value.ready, false); assert.equal(writes, 0);
  }
  assert.throws(() => composeHeadlessSystemLifecycleInputs({...options, documents: root}));
});

test("invalid trusted profile denies before metadata stores, getters or Proxy traps are touched", () => {
  let reads = 0; const unexpected = () => {reads++; throw new Error("PRIVATE dependency");};
  const accessor = Object.defineProperties({}, {profile: {enumerable: true, get: unexpected}, documents: {enumerable: true, get: unexpected}});
  const proxy = new Proxy({}, {get: unexpected, getOwnPropertyDescriptor: unexpected, getPrototypeOf: unexpected});
  for (const options of [accessor, proxy]) assert.throws(() => composeHeadlessSystemLifecycleInputs(options as never), /^Error: The trusted build profile is unavailable\.$/);
  assert.equal(reads, 0);
});
