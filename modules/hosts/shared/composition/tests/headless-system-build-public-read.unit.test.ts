import assert from "node:assert/strict";
import test from "node:test";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_READ_OPERATIONS, HEADLESS_SYSTEM_BUILD_SCOPES,
  type HeadlessReadRequest, type HeadlessHostIncarnationId, type HeadlessSystemResourceReference} from "../../../../contracts/headless";
import {composeDesktopHeadlessReads} from "../../../desktop/composition/composeDesktopHeadlessReads";
import {composeManagedAgentReads} from "../../../server/composition/composeManagedAgentReads";
import {composeHeadlessSystemBuildPreparation, type GetHeadlessSystemBuildPreparation} from "../headlessSystemBuildPreparation";
import type {StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createStructuredSystemBuilderRepository} from "../../../../adapters/persistence/system-builder";
import {guidedBuildFixture} from "./headless-system-build-execution.fixture";

export const hostIncarnationId = "d4a0b57c-6cf9-4f82-8b8a-e0e7b3b4e10a" as HeadlessHostIncarnationId;
export const organizationId = createOrganizationId("organization.design-plan"), workspaceId = createWorkspaceId("workspace.design-plan");
const principalId = "principal.design-plan", clientId = "338f8450-d7a0-45cc-89bd-8e97889b6a55", at = "2026-12-02T16:00:00.000Z";
export const buildRequest = {systemId: "system.design-plan", baseRecordRevision: 1, baseRevisionId: "system.design-plan.r1", idempotencyKey: "aa3f9e7b-10c6-4699-95b3-ef04d6e19801"};
export const buildQuery = {version, operation: "systems.prepare-build" as const, input: {hostIncarnationId, workspaceId, ...buildRequest}};
export function preparedBuildValue(resources: readonly HeadlessSystemResourceReference[] = []) {
  return {workspaceId, effects: "none" as const, approval: "required" as const, executionReadiness: "not-checked" as const,
    profile: {id: "local-desktop", label: "This computer", deploymentProfile: "local-desktop" as const},
    proposal: {request: {version, operation: "systems.request-build" as const, input: {...buildQuery.input, profileDigest: "a".repeat(64), preparationDigest: "b".repeat(64), resources}},
      sourceFingerprint: `sha256:${"b".repeat(64)}`}, requiredScopes: HEADLESS_SYSTEM_BUILD_SCOPES.filter(scope => scope !== "model:read" || resources.some(r => r.kind === "model-record")),
    summary: {instanceCount: 4, bindingCount: 0, resourceCount: resources.length, revisionNumber: 1}};
}
export function buildHostFixture(host: "desktop" | "managed", configured = true, originalFactory?: GetHeadlessSystemBuildPreparation) {
  const state = {live: true, allowed: true, planning: true, modelAllowed: true, artifactAllowed: true, writeAllowed: true, skipObserver: false,
    resources: [] as HeadlessSystemResourceReference[], opens: 0, reads: 0, afterRead: false,
    fence: (() => true) as () => unknown, onPolicy: (() => {}) as () => void | Promise<void>, onOpen: (() => {}) as () => void | Promise<void>, onRead: (() => {}) as () => void | Promise<void>,
    reply: undefined as unknown, ownerOverride: undefined as unknown, owner: undefined as {execute: (...args: never[]) => unknown} | undefined};
  const identity = {organizationId, principalId, purpose: "plan-review" as "plan-review" | "agent", registeredClientId: clientId}, scopes: string[][] = [];
  const workspaces = {async readWorkspace(id: unknown) {return id === workspaceId ? {workspaceId, organizationId, displayName: "Synthetic", status: "active" as const, createdAt: at, updatedAt: at} : undefined;}};
  const authorization = {async authorizeWorkspaceOperation(input: {requiredScopes: readonly string[]}) {
    scopes.push([...input.requiredScopes]); await state.onPolicy();
    if (!state.allowed || input.requiredScopes.includes("asset:write") && !state.writeAllowed || input.requiredScopes.includes("model:read") && !state.modelAllowed ||
        input.requiredScopes.some(s => s === "artifact:read" || s === "artifact:write") && !state.artifactAllowed) throw Error("PRIVATE denied");
  }};
  let dependencies: object;
  const getInputs: GetHeadlessSystemBuildPreparation = async function(this: unknown, observe) {
    assert.equal(this, dependencies); state.opens++; await state.onOpen(); if (state.ownerOverride !== undefined) return state.ownerOverride as never;
    const owner = {async execute(raw: unknown) {
      assert.equal(this, state.owner); state.reads++; await state.onRead(); state.afterRead = true;
      if (!state.skipObserver) for (const resource of state.resources) await observe(workspaceId, resource);
      assert.ok(raw && typeof raw === "object"); return state.reply ?? {ok: true, value: preparedBuildValue(state.resources)};
    }}; state.owner = owner as never; return owner as never;
  };
  const unexpected = () => assert.fail("Build preparation cannot initialize another feature or runtime.");
  const read = host === "desktop" ? (() => {
    const options = {hostIncarnationId, identity, workspaceRepository: workspaces, authorization, getUseCases: unexpected,
      ...(configured ? {getSystemBuildPreparation: originalFactory ?? getInputs} : {}), isOpen: () => state.live};
    dependencies = options; const handler = composeDesktopHeadlessReads(options);
    return (request: unknown = buildQuery) => handler(request, async () => ({...identity, workspaceIds: [workspaceId], operations: HEADLESS_READ_OPERATIONS,
      ...(state.planning ? {planReview: true as const} : {}), isCurrent: state.fence as () => boolean}));
  })() : (() => {
    const options = {hostIncarnationId, contexts: {getCurrentOrganizationContext: () => identity}, workspaces, authorization,
      systems: {listTemplates: {execute: unexpected}, read: {execute: unexpected}}, ...(configured ? {getSystemBuildPreparation: originalFactory ?? getInputs} : {})};
    dependencies = options; const handler = composeManagedAgentReads(options);
    return (request: unknown = buildQuery) => {identity.purpose = state.planning ? "plan-review" : "agent";
      return handler(request as HeadlessReadRequest, identity, () => state.live && state.fence() as boolean);};
  })();
  return {state, identity, scopes, workspaces, authorization, getInputs, read, dependencies: dependencies!};
}
const denied = {ok: false, code: "headless.forbidden"}, unavailable = {ok: false, code: "headless.unavailable"};
for (const kind of ["Desktop", "Managed"] as const) for (const storage of ["Core", "SQLite"] as const)
test(`${kind}/${storage} public reads use original saved Form definitions and trusted profile without writes or build effects`, async t => {
  const f = await guidedBuildFixture(t, kind, storage); let writes = 0;
  const noWrite = async (): Promise<never> => {writes++; assert.fail("Build preparation cannot write.");};
  const readOnly = (store: StructuredDocumentStore): StructuredDocumentStore => ({organizationId: store.organizationId,
    forOrganization: id => readOnly(store.forOrganization(id)), readDocument: store.readDocument.bind(store),
    listNamespaces: store.listNamespaces.bind(store), listDocuments: store.listDocuments.bind(store),
    writeDocument: noWrite, deleteDocument: noWrite, runInTransaction: callback => store.runInTransaction(owner => callback(readOnly(owner)))});
  const factory: GetHeadlessSystemBuildPreparation = async (observe, authorize) => composeHeadlessSystemBuildPreparation({
    documents: readOnly(f.documents), definitionDocuments: readOnly(kind === "Managed" ? f.platform : f.documents),
    rootDirectory: f.base.rootDirectory, profile: f.profile, workspaceAccess: {async authorize(id) {
      const workspace = await f.workspaces.readWorkspace(id); assert.ok(workspace);
      await f.authorization.authorizeWorkspaceOperation({workspace, operation: "headless.systems.prepare-build", requiredScopes: ["workspace:read", "asset:read"]});
    }}, resourceAccess: {authorize: observe}, buildAccess: {authorize}});
  const host = buildHostFixture(kind === "Desktop" ? "desktop" : "managed", true, factory);
  const {profileDigest: _p, preparationDigest: _d, resources: _r, profile: _profile, requiredScopes: _s, summary: _summary, ...input} = f.effect.request.input;
  try {
    const result = await host.read({...buildQuery, input}); assert.ok(result.ok && result.operation === buildQuery.operation, JSON.stringify(result));
    assert.equal(result.value.profile.deploymentProfile, f.profile.deploymentProfile);
    assert.equal(result.value.summary.instanceCount, f.saved.instances.length); assert.equal(result.value.summary.bindingCount, f.saved.bindings.length);
    assert.equal(writes, 0); assert.equal(f.objects.size, 0); assert.equal(f.state.writes, 0); assert.equal(f.state.resolves, 0);
    assert.equal((await createStructuredSystemBuilderRepository(f.documents).readRecord(workspaceId, f.record.systemId))?.revision, f.record.revision);
    host.state.artifactAllowed = false; assert.deepEqual(await host.read({...buildQuery, input}), denied); assert.equal(writes, 0);
  } finally {await f.cleanup();}
});
for (const host of ["desktop", "managed"] as const) {
  test(`${host} advertises only configured planning preparation and checks all existing base rights`, async () => {
    const f = buildHostFixture(host), described = await f.read({version, operation: "host.describe", input: {}});
    assert.ok(described.ok && described.operation === "host.describe" && described.value.operations.includes(buildQuery.operation));
    assert.deepEqual(await f.read(), {ok: true, operation: buildQuery.operation, value: preparedBuildValue()});
    assert.ok(f.scopes.some(scopes => scopes.includes("asset:write") && scopes.includes("artifact:write")));
    for (const flag of ["allowed", "planning", "writeAllowed", "artifactAllowed"] as const) {
      const g = buildHostFixture(host); g.state[flag] = false; assert.deepEqual(await g.read(), denied); assert.equal(g.state.opens, 0);
    }
    const missing = buildHostFixture(host, false), d = await missing.read({version, operation: "host.describe", input: {}});
    assert.ok(d.ok && d.operation === "host.describe" && !d.value.operations.includes(buildQuery.operation));
    assert.deepEqual(await missing.read(), {ok: false, code: "headless.unsupported-operation"}); assert.equal(missing.state.opens, 0);
  });
  test(`${host} captures original factory/method receivers and fences every actor or authority loss`, async () => {
    const f = buildHostFixture(host); let replaced = false;
    f.state.onPolicy = () => {if (!replaced) {replaced = true; Object.assign(f.dependencies, {getSystemBuildPreparation: () => assert.fail("No replacement factory")});}
      if (f.state.owner) f.state.owner.execute = () => assert.fail("No replacement execute");};
    assert.deepEqual(await f.read(), {ok: true, operation: buildQuery.operation, value: preparedBuildValue()});
    for (const boundary of ["onOpen", "onRead", "onPolicy"] as const) for (const loss of ["live", "policy", "principal", "client"] as const) {
      const g = buildHostFixture(host); g.state[boundary] = () => {if (boundary === "onPolicy" && !g.state.afterRead) return;
        if (loss === "live") g.state.live = false; if (loss === "policy") g.state.allowed = false;
        if (loss === "principal") g.identity.principalId = "principal.retired"; if (loss === "client") g.identity.registeredClientId = "client.retired";};
      assert.deepEqual(await g.read(), denied, `${boundary}/${loss}`);
    }
  });
  test(`${host} retains ModelRead through final publication, including a permissive omitted observer`, async () => {
    for (const skipObserver of [false, true]) {
      const f = buildHostFixture(host); f.state.skipObserver = skipObserver;
      f.state.resources = [{instanceId: "node.model", kind: "model-record", modelRecordId: "model.synthetic"}];
      assert.ok((await f.read()).ok); assert.ok(f.scopes.at(-1)?.includes("model:read"));
      f.state.afterRead = false;
      f.state.onPolicy = () => {if (f.state.afterRead) f.state.modelAllowed = false;};
      assert.deepEqual(await f.read(), denied);
    }
  });
  test(`${host} active input and private, foreign, uncorrelated or wire-shaped replies never escape`, async () => {
    let traps = 0; const f = buildHostFixture(host);
    assert.deepEqual(await f.read(new Proxy(buildQuery, {ownKeys() {traps++; return [];}})), {ok: false, code: "headless.invalid-request"});
    assert.equal(traps, 0); assert.equal(f.state.opens, 0);
    f.state.ownerOverride = Object.defineProperty({}, "execute", {get() {traps++; return () => {};}}); assert.deepEqual(await f.read(), unavailable); assert.equal(traps, 0);
    f.state.ownerOverride = undefined;
    for (const reply of [{ok: true, value: {...preparedBuildValue(), private: "PRIVATE"}}, {ok: true, operation: buildQuery.operation, value: preparedBuildValue()},
      {ok: false, code: "headless.forbidden", message: "PRIVATE"}, {ok: true, value: {...preparedBuildValue(), workspaceId: "workspace.foreign"}}]) {
      f.state.reply = reply; assert.deepEqual(await f.read(), unavailable);
    }
    f.state.reply = {ok: false, code: "headless.not-ready"}; assert.deepEqual(await f.read(), {ok: false, code: "headless.source-not-ready"});
  });
}
