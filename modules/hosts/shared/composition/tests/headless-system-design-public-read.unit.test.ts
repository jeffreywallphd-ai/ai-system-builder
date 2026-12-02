import assert from "node:assert/strict";
import test from "node:test";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_READ_OPERATIONS, type HeadlessReadRequest,
  type HeadlessHostIncarnationId, type HeadlessSystemDesignResource} from "../../../../contracts/headless";
import {composeDesktopHeadlessReads} from "../../../desktop/composition/composeDesktopHeadlessReads";
import {composeManagedAgentReads} from "../../../server/composition/composeManagedAgentReads";
import {composeHeadlessSystemDesignPreparation, type GetHeadlessSystemDesignPreparation} from "../headlessSystemDesignChanges";
import {systemDesignPlanFixture} from "../../../../adapters/persistence/system-builder/tests/headless-system-design-plan.fixture";
import {createLocalWorkspaceRepository, createLocalWorkspaceSystemPackActivationRepository} from "../../../../adapters/persistence/workspace";
import {createLocalAssetDefinitionRepositoryAdapter} from "../../../../adapters/persistence/asset";
import {createSystemFoundationWorkspaceActivation} from "../../../../application/use-cases/workspace/workspace-system-pack-activation-policy";
import {SYSTEM_FOUNDATION_PACK_V3_MANIFEST} from "../../../../application/services/asset-packs/system-packs";
const hostIncarnationId = "d4a0b57c-6cf9-4f82-8b8a-e0e7b3b4e10a" as HeadlessHostIncarnationId;
const organizationId = createOrganizationId("organization.design-plan"), workspaceId = createWorkspaceId("workspace.design-plan");
const principalId = "principal.design-plan", clientId = "338f8450-d7a0-45cc-89bd-8e97889b6a55", at = "2026-12-02T16:00:00.000Z";
const target = {hostIncarnationId, workspaceId}, systemId = "system.design-plan", revisionId = "system.design-plan.r1";
const change = {systemId, baseRecordRevision: 1, baseRevisionId: revisionId, idempotencyKey: "aa3f9e7b-10c6-4699-95b3-ef04d6e19801",
  edits: [{kind: "configure" as const, instanceId: "node.form", values: {label: "Contact"}}]};
const query = {version, operation: "systems.prepare-design-change" as const, input: {...target, ...change}};
function value() {return {workspaceId, effects: "none" as const, approval: "required" as const, executionReadiness: "not-checked" as const,
  proposal: {request: {version, operation: "systems.apply-edits" as const, input: {...structuredClone(query.input), previewDigest: "a".repeat(64)}}, sourceFingerprint: "sha256:" + "a".repeat(64)},
  requiredScopes: ["workspace:read", "asset:read", "asset:write"] as const,
  summary: {editCount: 1, addCount: 0, configureCount: 1, connectCount: 0, moveCount: 0, removeCount: 0, removedInstanceCount: 0, removedBindingCount: 0, validation: "valid" as const}};}
export function designHostFixture(host: "desktop" | "managed", configured = true, originalFactory?: GetHeadlessSystemDesignPreparation) {
  const state = {live: true, allowed: true, planning: true, modelAllowed: true, artifactAllowed: true, writeAllowed: true, resources: [] as HeadlessSystemDesignResource[], opens: 0, reads: 0, afterRead: false,
    fence: (() => true) as () => unknown, onPolicy: (() => {}) as () => void | Promise<void>, onOpen: (() => {}) as () => void | Promise<void>, onRead: (() => {}) as () => void | Promise<void>,
    reply: {ok: true, value: value()} as unknown, ownerOverride: undefined as unknown,
    owner: undefined as {execute: (...args: never[]) => unknown} | undefined};
  const identity = {organizationId, principalId, purpose: "plan-review" as "plan-review" | "agent", registeredClientId: clientId};
  const scopes: string[][] = [];
  const workspaces = {async readWorkspace(id: unknown) {return id === workspaceId ? {workspaceId, organizationId, displayName: "Synthetic", status: "active" as const, createdAt: at, updatedAt: at} : undefined;}};
  const authorization = {async authorizeWorkspaceOperation(input: {requiredScopes: readonly string[]}) {
    scopes.push([...input.requiredScopes]); await state.onPolicy();
    if (!state.allowed || input.requiredScopes.includes("asset:write") && !state.writeAllowed || input.requiredScopes.includes("model:read") && !state.modelAllowed || input.requiredScopes.includes("artifact:read") && !state.artifactAllowed) throw new Error("PRIVATE denied");
  }};
  let dependencies: object;
  const getInputs: GetHeadlessSystemDesignPreparation = async function(this: unknown, authorizeResource) {
    assert.equal(this, dependencies); state.opens++; await state.onOpen();
    if (state.ownerOverride !== undefined) return state.ownerOverride as never;
    const owner = {async execute(request: unknown) {
      assert.equal(this, state.owner); state.reads++; await state.onRead(); state.afterRead = true;
      for (const resource of state.resources) await authorizeResource(workspaceId, resource);
      assert.ok(request && typeof request === "object"); return state.reply;
    }};
    state.owner = owner as never; return owner as never;
  };
  const unexpected = () => assert.fail("A lifecycle read cannot start an unrelated feature or runtime.");
  const read = host === "desktop" ? (() => {
    const options = {hostIncarnationId, identity, workspaceRepository: workspaces, authorization, getUseCases: unexpected,
      ...(configured ? {getSystemDesignPreparation: originalFactory ?? getInputs} : {}), isOpen: () => state.live};
    dependencies = options; const handler = composeDesktopHeadlessReads(options);
    return (request: unknown = query) => handler(request, async () => ({...identity, workspaceIds: [workspaceId], operations: HEADLESS_READ_OPERATIONS,
      ...(state.planning ? {planReview: true as const} : {}), isCurrent: state.fence as () => boolean}));
  })() : (() => {
    const options = {hostIncarnationId, contexts: {getCurrentOrganizationContext: () => identity}, workspaces, authorization,
      systems: {listTemplates: {execute: unexpected}, read: {execute: unexpected}}, ...(configured ? {getSystemDesignPreparation: originalFactory ?? getInputs} : {})};
    dependencies = options; const handler = composeManagedAgentReads(options);
    return (request: unknown = query) => {identity.purpose = state.planning ? "plan-review" : "agent";
      return handler(request as HeadlessReadRequest, identity, () => state.live && state.fence() as boolean);};
  })();
  return {state, identity, scopes, workspaces, authorization, getInputs, read, dependencies: dependencies!};
}

const denied = {ok: false, code: "headless.forbidden"}, unavailable = {ok: false, code: "headless.unavailable"};
for (const host of ["desktop", "managed"] as const) {
  test(`${host} advertises only configured planning preparation and requires current AssetWrite`, async () => {
    const f = designHostFixture(host), described = await f.read({version, operation: "host.describe", input: {}});
    assert.ok(described.ok && described.operation === "host.describe" && described.value.operations.includes(query.operation));
    assert.deepEqual(await f.read(), {ok: true, operation: query.operation, value: value()});
    assert.ok(f.scopes.some(scopes => scopes.includes("asset:write")));
    f.state.writeAllowed = false; assert.deepEqual(await f.read(), denied); f.state.writeAllowed = true;
    f.state.planning = false; assert.deepEqual(await f.read(), denied);
    const absent = designHostFixture(host, false), d = await absent.read({version, operation: "host.describe", input: {}});
    assert.ok(d.ok && d.operation === "host.describe" && !d.value.operations.includes(query.operation));
    assert.deepEqual(await absent.read(), {ok: false, code: "headless.unsupported-operation"}); assert.equal(absent.state.opens, 0);
  });
  test(`${host} preserves captured factory/execute receivers and strict current actor/client/resource authority`, async () => {
    const f = designHostFixture(host); let replaced = false;
    f.state.onPolicy = () => {if (!replaced) {replaced = true; Object.assign(f.dependencies, {getSystemDesignPreparation: () => assert.fail("No replacement factory")});}
      if (f.state.owner) f.state.owner.execute = () => assert.fail("No replacement execute");};
    assert.deepEqual(await f.read(), {ok: true, operation: query.operation, value: value()});
    for (const boundary of ["onOpen", "onRead", "onPolicy"] as const) for (const lost of ["live", "policy", "principal", "client"] as const) {
      const g = designHostFixture(host); g.state[boundary] = () => {if (boundary === "onPolicy" && !g.state.afterRead) return;
        if (lost === "live") g.state.live = false; if (lost === "policy") g.state.allowed = false;
        if (lost === "principal") g.identity.principalId = "principal.retired"; if (lost === "client") g.identity.registeredClientId = "client.retired";};
      assert.deepEqual(await g.read(), denied, `${boundary}/${lost}`);
    }
    const g = designHostFixture(host); g.state.resources = [{kind: "model-record", modelRecordId: "model.synthetic"}]; g.state.modelAllowed = false;
    assert.deepEqual(await g.read(), denied); assert.ok(g.scopes.some(scopes => scopes.includes("model:read")));
    g.state.resources = [{kind: "asset-reference", reference: {kind: "artifact", id: "artifact.synthetic" as never}}]; g.state.modelAllowed = true; g.state.artifactAllowed = false;
    assert.deepEqual(await g.read(), denied); assert.ok(g.scopes.some(scopes => scopes.includes("artifact:read")));
  });
  test(`${host} owns private replies before later policy waits and rejects active/foreign envelopes`, async () => {
    const f = designHostFixture(host); f.state.onPolicy = () => {if (f.state.afterRead) (f.state.reply as {value: ReturnType<typeof value>}).value.proposal.request.input.edits[0]!.values.label = "Changed";};
    assert.deepEqual(await f.read(), {ok: true, operation: query.operation, value: value()});
    let traps = 0;
    for (const raw of [{ok: true, value: {...value(), privatePath: "PRIVATE"}}, {ok: true, operation: query.operation, value: value()},
      {ok: false, code: "headless.forbidden", message: "PRIVATE"}, new Proxy({}, {ownKeys() {traps++; return [];}}),
      Object.defineProperty({}, "ok", {enumerable: true, get() {traps++; return true;}})]) {
      const g = designHostFixture(host); g.state.reply = raw; assert.deepEqual(await g.read(), unavailable);
    }
    assert.equal(traps, 0);
    const g = designHostFixture(host); g.state.reply = {ok: true, value: {...value(), proposal: {...value().proposal, request: {...value().proposal.request,
      input: {...value().proposal.request.input, systemId: "system.foreign"}}}}}; assert.deepEqual(await g.read(), unavailable);
    for (const [internal, external] of [["headless.stale-revision", "headless.stale"], ["headless.invalid-edit-batch", "headless.invalid-request"]]) {
      const h = designHostFixture(host); h.state.reply = {ok: false, code: internal}; assert.deepEqual(await h.read(), {ok: false, code: external});
    }
  });
}
test("both public hosts use the actual original saved-System metadata preparation without writes or feature startup", async t => {
  const f = await systemDesignPlanFixture(t), rootDirectory = "synthetic-public-design", options = {documents: f.partition, rootDirectory};
  await createLocalWorkspaceRepository(options).saveWorkspace({workspaceId, organizationId, displayName: "Synthetic design", status: "active", createdAt: at, updatedAt: at});
  await createLocalWorkspaceSystemPackActivationRepository(options).saveWorkspaceSystemPackActivation(createSystemFoundationWorkspaceActivation(workspaceId, at, undefined, "3.0.0"));
  const definitions = createLocalAssetDefinitionRepositoryAdapter({documents: f.partition, rootDir: rootDirectory});
  for (const row of SYSTEM_FOUNDATION_PACK_V3_MANIFEST.assets) await definitions.saveDefinition(row.definition);
  for (const host of ["desktop", "managed"] as const) {
    const g = designHostFixture(host, true, async authorizeResource => composeHeadlessSystemDesignPreparation({...options,
      workspaceAccess: {async authorize(workspace) {assert.equal(workspace, workspaceId);}}, authorizeResource}));
    const result = await g.read(f.desired as HeadlessReadRequest); assert.deepEqual(result, {ok: true, operation: query.operation, value: f.first});
  }
  assert.equal((await f.repository.readRecord(workspaceId, f.record.systemId))?.revision, 1); assert.equal((await f.repository.listRevisions(workspaceId, f.record.systemId)).length, 1);
});
