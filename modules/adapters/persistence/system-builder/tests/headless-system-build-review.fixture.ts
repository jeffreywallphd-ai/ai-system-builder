import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import type {TestContext} from "node:test";
import {createStructuredHeadlessPlanReviewRepository} from "../createStructuredHeadlessPlanReviewRepository";
import {guidedBuildFixture} from "../../../../hosts/shared/composition/tests/headless-system-build-execution.fixture";
import {composeOwnedHeadlessSystemBuildPlans, createOwnedSystemBuildReviewValidation} from "../../../../hosts/shared/composition/headlessSystemBuildPlans";
import {composeDesktopWorkspaceAuthorization} from "../../../../hosts/desktop/composition/composeDesktopWorkspaceAuthorization";
import {createLocalWorkspaceRepository} from "../../workspace";
import {HeadlessBuildPlanReviewUseCase} from "../../../../application/use-cases/system-builder/headless-build-plan-review.use-case";
import {parseHeadlessBuildPlanProposal, type HeadlessSystemBuildPlanRequest} from "../../../../contracts/headless";
import type {StructuredDocumentStore} from "../../shared";

/** Original saved Form, business policy, metadata preparer, ledger and decision
 * owner. Both profiles/Core/SQLite; not installed-host or PostgreSQL proof. */
export async function systemBuildReviewFixture(t: TestContext, kind: "Desktop" | "Managed", storage: "Core" | "SQLite") {
  const f = await guidedBuildFixture(t, kind, storage), current = () => f.state.current;
  const state = Object.assign(f.state, {now: 1000, onPolicy: (() => {}) as () => void | Promise<void>});
  const counters = {calls: 0, compilations: 0};
  const policy = async (owner: StructuredDocumentStore, request?: HeadlessSystemBuildPlanRequest) => {
    assert.equal(owner.organizationId, undefined); assert.equal(owner.runInOwnedTransaction, undefined); counters.calls++;
    if (!current() || !f.state.allowed) return false;
    const documents = owner.forOrganization(f.scope.organizationId), workspaces = createLocalWorkspaceRepository({documents, rootDirectory: f.base.rootDirectory});
    const workspace = await workspaces.readWorkspace(f.scope.workspaceId); assert.ok(workspace);
    await composeDesktopWorkspaceAuthorization({documents: owner, localIdentity: f.identity}).authorizeWorkspaceOperation({workspace,
      operation: "headless.systems.request-build", requiredScopes: request?.input.requiredScopes ?? ["workspace:read", "asset:read", "asset:write", "artifact:read", "artifact:write"]});
    await state.onPolicy(); return current() && f.state.allowed;
  };
  const original = composeOwnedHeadlessSystemBuildPlans(f.base.rootDirectory, f.profile, kind === "Managed" ? "platform" : "organization",
    async (owner, request, scope) => {assert.deepEqual(scope, f.effect.target.scope); return policy(owner, request);});
  const validator = createOwnedSystemBuildReviewValidation({async prepare(...args) {counters.compilations++; return original.prepare(...args);}}, current);
  const options: Parameters<typeof createStructuredHeadlessPlanReviewRepository> = [f.platform, owner => policy(owner), () => state.now];
  options[22] = {allowNew: true, allowStored: true, validate: validator};
  const reviews = createStructuredHeadlessPlanReviewRepository(...options), caps = {allowLocalFileSave: false, allowSystemBuilds: true};
  const {hostIncarnationId, workspaceId, ...fields} = f.effect.request.input;
  const proposal = {hostIncarnationId, workspaceId, steps: [{operation: f.effect.request.operation, ...fields}]};
  const parsed = parseHeadlessBuildPlanProposal(proposal, f.host, caps); assert.ok(parsed.ok);
  const target = {...f.effect.target, fingerprint: createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex")}, query = {target, isCurrent: current};
  const authorize = async (owner: StructuredDocumentStore, actual: typeof target, request?: HeadlessSystemBuildPlanRequest) => {
    assert.deepEqual(actual.scope, target.scope); assert.equal(actual.hostIncarnationId, f.host); return policy(owner, request);
  };
  async function approveBuild(mode: "whole-plan" | "each-change" = "whole-plan", channel: "app-popup" | "authenticated-chat" = "app-popup",
    selectedProposal: unknown = proposal) {
    const selected = parseHeadlessBuildPlanProposal(selectedProposal, f.host, caps); assert.ok(selected.ok);
    const selectedTarget = {...target, fingerprint: createHash("sha256").update(JSON.stringify(selected.preview)).digest("hex")};
    const selectedQuery = {target: selectedTarget, isCurrent: current};
    const proposed = await reviews.propose({...selectedQuery, proposal: selectedProposal}); assert.ok(proposed.ok, JSON.stringify(proposed));
    const decision = mode === "whole-plan" ? {kind: "approve" as const, mode} : {kind: "approve" as const, mode, step: 1};
    const approved = await new HeadlessBuildPlanReviewUseCase(reviews, () => state.now).decide({fingerprint: selectedTarget.fingerprint, expectedRevision: 1, decision},
      f.host, f.effect.target.scope, {organizationId: f.scope.organizationId, principalId: f.scope.principalId, channel,
        isCurrent: current, canDecide: async () => state.allowed});
    assert.ok(approved.ok, JSON.stringify(approved)); return {...selectedQuery, approvalRevision: 2, step: 1};
  }
  return {...f, state, current, counters, policy, authorize, original, validator, options, reviews, caps, proposal, parsed, target, query, approveBuild};
}
