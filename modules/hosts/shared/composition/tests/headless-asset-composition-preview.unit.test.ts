import assert from "node:assert/strict";
import test from "node:test";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_READ_OPERATIONS, type HeadlessReadRequest} from "../../../../contracts/headless";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {createSystemBuilderModelBinding} from "../../../../contracts/system-builder";
import {composeDesktopHeadlessReads} from "../../../desktop/composition/composeDesktopHeadlessReads";
import {composeManagedAgentReads} from "../../../server/composition/composeManagedAgentReads";
import {readHeadlessAssetCompositionPreviewResult, composeHeadlessAssetCompositionPreview} from "../headlessAssetCompositionPreview";
import {createAssetPreviewFixture, workflowCandidate, formCandidate, previewRequest, hostIncarnationId, workspaceId, assetRef, principalId} from "./headless-asset-composition-fixture";

const denied = {ok: false, code: "headless.forbidden"}, unavailable = {ok: false, code: "headless.unavailable"};

test("private native preview preserves ModelRead before and after original recorded-model reads without changing default preview behavior", async () => {
  const f = await createAssetPreviewFixture(); let checks = 0, allow = false;
  const owner = await composeHeadlessAssetCompositionPreview(f.documents, "synthetic-preview-root", {async authorize() {}},
    {async authorizeRecordedModelRead(id) {assert.equal(id, workspaceId); checks++; return allow;}});
  const context = {organizationId: f.identity.organizationId, principalId, workspaceId}, scope = {hostIncarnationId, context,
    isCurrent: () => true, stillAllowed: async () => true};
  const candidate = {...workflowCandidate(), substitutions: [{nodeId: "format", definitionRef: assetRef("conversation.message-composer")}]};
  const before = f.state.modelReads;
  await owner.execute(previewRequest(candidate), scope); assert.ok(checks > 0); assert.equal(f.state.modelReads, before);
  checks = 0; allow = true;
  await owner.execute(previewRequest(candidate), scope); assert.ok(f.state.modelReads > before); assert.ok(checks >= 2);
  assert.equal(f.state.writes, 0);
});
async function fixture(host: "desktop" | "managed", configured = true) {
  const f = await createAssetPreviewFixture();
  const dependencies = {hostIncarnationId, identity: f.identity, contexts: {getCurrentOrganizationContext: () => f.identity},
    workspaceRepository: f.workspaces, workspaces: f.workspaces, authorization: f.authorization, getUseCases: f.unexpected,
    systems: {listTemplates: {execute: f.unexpected}, read: {execute: f.unexpected}},
    ...(configured ? {getAssetCompositionPreview: f.getAssetCompositionPreview} : {}), isOpen: () => f.state.live};
  const desktop = composeDesktopHeadlessReads(dependencies), managed = composeManagedAgentReads(dependencies);
  let fence: () => unknown = () => true;
  const read = (request: HeadlessReadRequest = previewRequest()) => {
    f.identity.purpose = f.state.planning ? "plan-review" : "agent";
    return host === "desktop" ? desktop(request, async () => ({...f.identity, workspaceIds: [workspaceId], operations: HEADLESS_READ_OPERATIONS,
      ...(f.state.planning ? {planReview: true as const} : {}), isCurrent: fence as () => boolean})) : managed(request, f.identity, () => f.state.live && fence() as boolean);
  };
  return {...f, dependencies, read, setFence(value: () => unknown) {fence = value;}};
}

for (const host of ["desktop", "managed"] as const) {
  test(`${host} previews real published multi-type metadata, original form containment and a saved plan without effects`, async () => {
    const f = await fixture(host);
    const described = await f.read({version, operation: "host.describe", input: {}});
    assert.ok(described.ok && described.operation === "host.describe"); assert.ok(described.value.operations.includes("assets.preview-composition"));
    for (const request of [previewRequest(), previewRequest(formCandidate()), f.savedRequest]) {
      const result = await f.read(request); assert.ok(result.ok && result.operation === "assets.preview-composition", JSON.stringify(result));
      assert.equal(result.value.planningStatus, "valid"); assert.equal(result.value.executionReadiness, "not-checked"); assert.equal(result.value.effects, "none");
      assert.doesNotMatch(JSON.stringify(result), /Private|sourceArtifact|implementationDraftId|configurationValues/);
    }
    assert.deepEqual(await f.plans.readAssetCompositionPlanRecord(workspaceId, f.plan.planId), f.plan);
    const form = formCandidate(), formPage = form.nodes.find(node => node.definitionRef.id === "builtin.form.field-group")!;
    const moved = {...form, placements: form.placements.map(edge => edge.childNodeId === formPage.nodeId ? {...edge, parentNodeId: "preview-form.page-1", slotId: "content"} : edge)};
    const invalid = await f.read(previewRequest(moved)); assert.ok(invalid.ok && invalid.operation === "assets.preview-composition"); assert.equal(invalid.value.planningStatus, "invalid");
    assert.equal(f.state.writes, 0);
  });

  test(`${host} adds original Model read permission only for Model-bound previews`, async () => {
    const f = await fixture(host); f.state.modelAllowed = false;
    assert.equal((await f.read()).ok, true); assert.ok(f.state.scopes.every(scopes => !scopes.includes("model:read")));
    const before = f.state.opens, candidate = {profile: "workflow" as const, nodes: [{nodeId: "composer", definitionRef: assetRef("conversation.message-composer"),
      configuration: {modelBinding: createSystemBuilderModelBinding("model.synthetic")}}], roots: ["composer"], placements: [], bindings: []};
    assert.deepEqual(await f.read(previewRequest(candidate)), denied); assert.equal(f.state.opens, before);
    f.state.modelAllowed = true;
    const result = await f.read(previewRequest(candidate)); assert.ok(result.ok && result.operation === "assets.preview-composition", JSON.stringify(result));
    assert.equal(result.value.issues.some(issue => issue.fieldId === "modelBinding"), false);
    assert.ok(f.state.scopes.some(scopes => JSON.stringify(scopes) === JSON.stringify(["workspace:read", "asset:read", "model:read"])));
    f.state.modelAllowed = false;
    assert.deepEqual(await f.read(previewRequest({...candidate, nodes: [{nodeId: "composer", definitionRef: assetRef("conversation.message-composer")}]})), denied);
    assert.equal((await f.read(f.savedRequest)).ok, true); assert.equal(f.state.writes, 0);
  });

  test(`${host} checks Model scope for a replacement composer and its original stored default`, async () => {
    const f = await fixture(host), candidate = {...workflowCandidate(), substitutions: [{nodeId: "format", definitionRef: assetRef("conversation.message-composer")}]};
    f.state.modelAllowed = false;
    assert.deepEqual(await f.read(previewRequest(candidate)), denied); assert.equal(f.state.opens, 0); assert.equal(f.state.modelReads, 0);
    f.state.modelAllowed = true;
    const allowed = await f.read(previewRequest(candidate)); assert.ok(allowed.ok && allowed.operation === "assets.preview-composition");
    assert.ok(f.state.modelReads > 0, "The real original resolver reads the replacement's recorded default binding.");
    const held = await fixture(host);
    held.state.onPolicy = () => {if (held.state.opens) held.state.modelAllowed = false;};
    assert.deepEqual(await held.read(previewRequest(candidate)), denied); assert.equal(held.state.modelReads, 0);
  });

  test(`${host} denies unavailable owner, wrong purpose, foreign workspace and non-boolean current grants`, async () => {
    const absent = await fixture(host, false), description = await absent.read({version, operation: "host.describe", input: {}});
    assert.ok(description.ok && description.operation === "host.describe"); assert.equal(description.value.operations.includes("assets.preview-composition"), false);
    assert.deepEqual(await absent.read(), {ok: false, code: "headless.unsupported-operation"});
    const f = await fixture(host); f.state.planning = false; assert.deepEqual(await f.read(), denied); f.state.planning = true;
    f.state.allowed = false; assert.deepEqual(await f.read(), denied); f.state.allowed = true;
    assert.deepEqual(await f.read({...previewRequest(), input: {...previewRequest().input, workspaceId: createWorkspaceId("foreign")}}), denied);
    for (const fence of [() => false, () => undefined, () => Promise.resolve(true), () => Promise.reject(new Error("private")), () => {throw new Error("private");}]) {
      f.setFence(fence); assert.deepEqual(await f.read(), denied);
    }
    assert.equal(f.state.opens, 0);
  });

  test(`${host} preserves scope through factory, owner and final permission handoffs`, async () => {
    for (const boundary of ["onOpen", "onRead", "onPolicy"] as const) {
      for (const field of ["live", "permission", "principal", "client"] as const) {
        const f = await fixture(host);
        f.state[boundary] = () => {if (boundary === "onPolicy" && !f.state.afterRead) return;
          if (field === "live") f.state.live = false;
          if (field === "permission") f.state.allowed = false;
          if (field === "principal") f.identity.principalId = "withdrawn";
          if (field === "client") f.identity.registeredClientId = "changed";
        };
        assert.deepEqual(await f.read(), denied, `${boundary}/${field}`);
        if (boundary === "onOpen") assert.equal(f.state.reads, 0);
      }
    }
    const f = await fixture(host), candidate = workflowCandidate();
    f.state.onPolicy = () => {(candidate.nodes as unknown[]).length = 0; f.dependencies.getAssetCompositionPreview = async () => assert.fail("No replacement factory.");};
    const result = await f.read(previewRequest(candidate)); assert.ok(result.ok && result.operation === "assets.preview-composition");
    assert.equal(result.value.nodes.length, 3); assert.equal(result.value.planningStatus, "valid"); assert.equal(f.identity.principalId, principalId);
  });

  test(`${host} rejects getters/proxies and detaches the exact result before the final policy wait`, async () => {
    const f = await fixture(host); let traps = 0;
    const request = previewRequest();
    for (const input of [new Proxy(request, {ownKeys() {traps++; return [];}}), {...request, input: {...request.input,
      selection: {kind: "candidate", candidate: {...workflowCandidate(), nodes: [new Proxy(workflowCandidate().nodes[0]!, {ownKeys() {traps++; return [];}})]}}}}])
      assert.deepEqual(await f.read(input as HeadlessReadRequest), {ok: false, code: "headless.invalid-request"});
    assert.equal(traps, 0); assert.equal(f.state.opens, 0);
    f.state.ownerOverride = Object.defineProperty({}, "execute", {get() {traps++; assert.fail("No accessor.");}});
    assert.deepEqual(await f.read(), unavailable); assert.equal(traps, 0); f.state.ownerOverride = undefined;
    const original = await f.read(); assert.ok(original.ok && original.operation === "assets.preview-composition");
    const raw = JSON.parse(JSON.stringify(original)); f.state.replyOverride = raw;
    f.state.onPolicy = () => {if (f.state.afterRead) raw.value.nodes[0].status = "missing-definition";};
    f.state.afterRead = false;
    const detached = await f.read(); assert.ok(detached.ok && detached.operation === "assets.preview-composition"); assert.equal(detached.value.nodes[0]!.status, "selected");
    f.state.onPolicy = () => {};
    for (const value of [{...original.value, privatePath: "private"}, {...original.value, workspaceId: "workspace.foreign"}, {...original.value, effects: "written"},
      {...original.value, nodes: [{...original.value.nodes[0], assetRef: {...original.value.nodes[0]!.assetRef, version: "99.0.0"}}]}]) {
      f.state.replyOverride = {...original, value}; assert.deepEqual(await f.read(), unavailable);
    }
    f.state.replyOverride = new Proxy({}, {getPrototypeOf() {traps++; throw new Error("private");}});
    assert.deepEqual(await f.read(), unavailable); assert.equal(traps, 0);
  });
}

test("preview result decoder preserves only correlated closed data and finite failures", () => {
  const request = previewRequest();
  assert.deepEqual(readHeadlessAssetCompositionPreviewResult({ok: false, code: "headless.not-found"}, request), {ok: false, code: "headless.not-found"});
  assert.deepEqual(readHeadlessAssetCompositionPreviewResult({ok: false, code: "headless.forbidden", message: "private"}, request), unavailable);
  assert.deepEqual(readHeadlessAssetCompositionPreviewResult({ok: true, operation: "assets.read", value: {}}, request), unavailable);
});
