import assert from "node:assert/strict";
import {test} from "node:test";

import {HEADLESS_CONTRACT_VERSION as version, isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {SYSTEM_FOUNDATION_CURRENT_PACK_VERSION, SYSTEM_FOUNDATION_PACK_ID} from "../../../services/asset-packs/system-packs/system-foundation-pack.constants";
import {PrepareHeadlessWorkspaceActionUseCase} from "../prepare-headless-workspace-action.use-case";

const hostIncarnationId = "63435a8e-2ef9-4f52-af0b-9eb5b0d64c85";
assert.ok(isHeadlessHostIncarnationId(hostIncarnationId));
const boundHost = hostIncarnationId;
const workspaceId = createWorkspaceId("fixture-current-workspace"), targetWorkspaceId = createWorkspaceId("target-workspace");
const organizationId = createOrganizationId("fixture-organization");
const actor = {hostIncarnationId: boundHost, workspaceId, organizationId, principalId: "fixture-principal"};
const idempotencyKey = "6b6c015d-a319-4f50-9ab3-c16d7b4c76ea";
const input = {hostIncarnationId, workspaceId, idempotencyKey};
const prepare = (action: object) => ({version, operation: "workspaces.prepare-action", input: {...input, ...action}});
const draft = (action: object) => ({version, operation: "workspaces.apply-action", input: {...input, ...action}});
const denied = {ok: false, code: "headless.forbidden"};

function fixture() {
  const state = {sameTenant: true, targetActive: true, allowed: true, revokeOnTarget: false, actor};
  const reads: string[] = [], permissions: string[] = [];
  const useCase = new PrepareHeadlessWorkspaceActionUseCase({
    getCurrentScope: () => state.actor,
    workspaces: {async readWorkspace(id) {
      reads.push(id);
      const at = "2026-12-01T00:00:00.000Z";
      if (id !== workspaceId && id !== targetWorkspaceId) return undefined;
      return {workspaceId: id, displayName: "Fixture", createdAt: at, updatedAt: at,
        organizationId: id === workspaceId || state.sameTenant ? organizationId : createOrganizationId("foreign-organization"),
        status: id === workspaceId || state.targetActive ? "active" : "archived"};
    }},
    authorization: {async authorizeWorkspaceOperation({workspace, operation, requiredScopes}) {
      assert.deepEqual(requiredScopes, ["workspace:read", "workspace:write"]);
      permissions.push(operation);
      if (!state.allowed) throw new Error("Synthetic refusal");
      if (state.revokeOnTarget && workspace.workspaceId === targetWorkspaceId) {
        state.actor = {...actor, principalId: "other-principal"};
      }
    }},
  });
  return {useCase, state, reads, permissions};
}

test("workspace action preparation uses the original name and Foundation rules without creating or selecting", async () => {
  const {useCase, reads, permissions} = fixture();
  const selection = {kind: "create", displayName: "  Research workspace  ", includeSystemFoundationAssets: true};
  const base = {scope: actor, idempotencyKey, status: "prepared", approval: "required", kind: "create", selectAfterCreate: false};
  const foundation = {packId: SYSTEM_FOUNDATION_PACK_ID, packVersion: SYSTEM_FOUNDATION_CURRENT_PACK_VERSION};
  const created = await useCase.execute(prepare(selection));
  assert.deepEqual(created, {ok: true, value: {...base,
    command: {displayName: "Research workspace", includeSystemFoundationAssets: true},
    foundation, draft: draft({...selection, displayName: "Research workspace", foundation})}});
  assert.ok(created.ok && created.value.kind === "create");
  assert.ok(Object.isFrozen(created.value) && Object.isFrozen(created.value.scope) &&
    Object.isFrozen(created.value.command) && Object.isFrozen(created.value.foundation) && Object.isFrozen(created.value.draft.input));
  assert.deepEqual(await useCase.execute(prepare({...selection, includeSystemFoundationAssets: false})), {ok: true, value: {...base,
    command: {displayName: "Research workspace", includeSystemFoundationAssets: false}, foundation: null,
    draft: draft({...selection, displayName: "Research workspace", includeSystemFoundationAssets: false, foundation: null})}});
  assert.deepEqual(reads, [workspaceId, workspaceId]);
  assert.deepEqual(permissions, ["workspace.create", "workspace.create"]);
  assert.deepEqual(await useCase.execute(prepare({...selection, displayName: "../synthetic"})),
    {ok: false, code: "headless.invalid-request"});
});

test("workspace action preparation refuses unrelated, withdrawn and unauthorized selections", async () => {
  const {useCase, state, reads, permissions} = fixture();
  const select = prepare({kind: "select", targetWorkspaceId});
  assert.deepEqual(await useCase.execute(select), {ok: true, value: {scope: actor, idempotencyKey,
    status: "prepared", approval: "required", kind: "select", targetWorkspaceId,
    draft: draft({kind: "select", targetWorkspaceId, foundation: null})}});
  assert.deepEqual(reads, [workspaceId, targetWorkspaceId, workspaceId]);
  assert.deepEqual(permissions, Array(3).fill("workspace.select"));
  assert.deepEqual(await useCase.execute(prepare({kind: "select", targetWorkspaceId, workspaceId: "unrelated"})), denied);
  state.sameTenant = false;
  assert.deepEqual(await useCase.execute(select), denied);
  state.sameTenant = true;
  state.targetActive = false;
  assert.deepEqual(await useCase.execute(select), denied);
  state.targetActive = true;
  state.allowed = false;
  assert.deepEqual(await useCase.execute(select), denied);
  state.allowed = true;
  state.revokeOnTarget = true;
  assert.deepEqual(await useCase.execute(select), denied);
});

test("workspace action preparation refuses active wrappers without opening Workspace", async () => {
  const {useCase, reads, permissions} = fixture();
  const selection = prepare({kind: "select", targetWorkspaceId});
  let reflections = 0;
  const handler = {getPrototypeOf(target: object) {reflections++; return Object.getPrototypeOf(target);}};
  const invalid = {ok: false, code: "headless.invalid-request"};
  assert.deepEqual(await useCase.execute(new Proxy(selection, handler)), invalid);
  assert.deepEqual(await useCase.execute({...selection, input: new Proxy(selection.input, handler)}), invalid);
  assert.equal(reflections, 0);
  assert.deepEqual(reads, []);
  assert.deepEqual(permissions, []);
});
