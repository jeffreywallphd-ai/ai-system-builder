import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {normalizeSystemBuilderSystemId, normalizeSystemBuilderRevisionId} from "../../../../contracts/system-builder";
import {HEADLESS_CONTRACT_VERSION, type HeadlessSystemBuildPreparationRequest, type HeadlessSystemLifecycleInputs,
  type HeadlessSystemResourceReference, type HeadlessSystemLifecycleInputsRequest} from "../../../../contracts/headless";
import type {HeadlessSystemLifecycleAuthority} from "../../system-builder/headless-system-lifecycle-inputs.use-case";
import {PrepareHeadlessSystemBuildUseCase, type HeadlessSystemBuildResourceObserver} from "../headless-system-build-preparation.use-case";
import type {GuidedSystemBuildProfile} from "../guided-system-build.use-cases";

export const request: HeadlessSystemBuildPreparationRequest = {version: HEADLESS_CONTRACT_VERSION, operation: "systems.prepare-build", input: {
  hostIncarnationId: "8caa63a4-23c7-4d6e-8979-40372b3bad6d" as never, workspaceId: createWorkspaceId("workspace.build-preparation"),
  systemId: normalizeSystemBuilderSystemId("system.build-preparation"), baseRevisionId: normalizeSystemBuilderRevisionId("revision.build-preparation"),
  baseRecordRevision: 1, idempotencyKey: "5ea18c05-8821-40b0-8136-41ba8c8d2aef"}};
export const organizationId = createOrganizationId("organization.build-preparation");
export function buildPreparationFixture() {
  const {workspaceId, systemId, baseRevisionId: revisionId} = request.input;
  const profile = {id: "local-desktop", label: "This computer", deploymentProfile: "local-desktop" as const, availableCapabilities: [] as string[],
    permittedTrustLevels: ["system-trusted" as const], hostApiVersion: "1.0.0", toolchainProfile: "ai-system-builder/1.0.0"};
  const state = {live: true, allowed: true, buildAllowed: true, resourceAllowed: true, reads: 0, opens: 0, policyCalls: 0, resources: [] as HeadlessSystemResourceReference[],
    revision: 1, current: true, archived: false, ready: true, pending: false, skipObserver: false,
    onPolicy: (() => {}) as () => void | Promise<void>, onRead: (() => {}) as () => void | Promise<void>,
    transform: ((value: unknown) => value) as (value: unknown) => unknown, ownerOverride: undefined as unknown,
    profileSeen: undefined as unknown, retained: undefined as HeadlessSystemBuildResourceObserver | undefined};
  const authority: HeadlessSystemLifecycleAuthority = {hostIncarnationId: request.input.hostIncarnationId, clientId: "c8a4604a-9601-4629-8342-759a628c7158",
    context: {organizationId, principalId: "principal.build-preparation", workspaceId}, isCurrent: () => state.live, stillAllowed: async () => state.allowed};
  const checked: string[][] = [];
  const workspaceAccess = {async authorize(workspace: unknown) {assert.equal(this, workspaceAccess); assert.equal(workspace, workspaceId); if (!state.allowed) throw Error("PRIVATE policy");}};
  const buildAccess = {async authorize(workspace: unknown, scopes: readonly string[]) {assert.equal(this, buildAccess); assert.equal(workspace, workspaceId);
    checked.push([...scopes]); state.policyCalls++; await state.onPolicy(); return state.buildAllowed;}};
  const resourceAccess = {async authorize(workspace: unknown) {assert.equal(this, resourceAccess); assert.equal(workspace, workspaceId); if (!state.resourceAllowed) throw Error("PRIVATE resource");}};
  const deps = {organizationId, profile, workspaceAccess, buildAccess, resourceAccess,
    getInputs(captured: GuidedSystemBuildProfile, observe: HeadlessSystemBuildResourceObserver) {
      assert.equal(this, deps); state.opens++; state.profileSeen = captured; state.retained = observe;
      if (state.ownerOverride !== undefined) return state.ownerOverride as never;
      const owner = {async execute(query: HeadlessSystemLifecycleInputsRequest) {
        assert.equal(this, owner); state.reads++; await state.onRead();
        if (!state.skipObserver) for (const resource of state.resources) await observe(workspaceId, resource);
        const base = {workspaceId, systemId, revisionId, effects: "none" as const, executionReadiness: "not-checked" as const, resources: state.resources};
        const value: HeadlessSystemLifecycleInputs = query.input.selection.kind === "system" ? {...base, kind: "system", recordStatus: state.archived ? "archived" : "validated",
          recordRevision: state.revision, revisionNumber: 1, isCurrentRevision: state.current, instanceCount: 4, bindingCount: 2}
          : {...base, kind: "build-preparation", ready: state.ready, checks: (["saved", "active", "current", "valid", "implementations"] as const)
            .map(id => ({id, status: state.ready || id !== "implementations" ? "passed" : "blocked"}))};
        return state.transform({ok: true, value});
      }}; return owner as never;
    }, digest(value: string) {assert.equal(this, deps); return createHash("sha256").update(value).digest("hex");}};
  const owner = new PrepareHeadlessSystemBuildUseCase(deps);
  return {state, deps, authority, profile, checked, execute: (raw: unknown = request) => owner.execute(raw, authority)};
}
