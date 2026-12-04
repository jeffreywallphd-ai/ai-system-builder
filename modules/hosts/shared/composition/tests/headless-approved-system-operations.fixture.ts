import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import type {TestContext} from "node:test";
import {systemOperationExecutionFixture} from "./headless-system-operation-execution.fixture";
import {composeApprovedHeadlessSystemOperations} from "../headlessApprovedSystemOperations";
import {createOwnedSystemOperationReviewValidation, type ResolveSystemOperationPreparation} from "../headlessSystemOperationPlans";
import {createStructuredHeadlessPlanReviewRepository} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import {HeadlessBuildPlanReviewUseCase} from "../../../../application/use-cases/system-builder/headless-build-plan-review.use-case";
import {createLocalWorkspaceRepository} from "../../../../adapters/persistence/workspace";
import {composeDesktopWorkspaceAuthorization} from "../../../desktop/composition/composeDesktopWorkspaceAuthorization";
import {HEADLESS_SYSTEM_OPERATION_SCOPES, parseHeadlessBuildPlanProposal, headlessOriginalSystemOperationPreparation,
  type HeadlessPlanReviewDecisionChoice} from "../../../../contracts/headless";
import type {ApprovedSystemOperationPolicy} from "../../../../adapters/persistence/system-builder/headlessApprovedSystemOperationStep";
import type {StructuredDocumentStore} from "../../../../adapters/persistence/shared";

/** Actual original ledger, decisions, source compiler and six-action executor.
 * Controlled Core/SQLite/native ports only; no public or installed-host claim. */
export async function approvedSystemOperationFixture(t: TestContext, storage: "Core" | "SQLite", kind: "Desktop" | "Managed" = "Desktop",
  publication: "serialized-owner" | "stable-reads" = "serialized-owner") {
  const f = await systemOperationExecutionFixture(t, storage, kind), original = await f.operationRequest("install"), state = {offset: 0, channel: true, disclosures: 0},
    clock = () => Date.now() + state.offset, current = () => f.operationState.live,
    {hostIncarnationId, workspaceId, ...input} = original.request.input,
    proposal = {hostIncarnationId, workspaceId, steps: [{operation: original.request.operation, ...input}]},
    caps = {allowLocalFileSave: false, allowSystemOperations: true}, parsed = parseHeadlessBuildPlanProposal(proposal, f.host, caps); assert.ok(parsed.ok);
  const target = {...original.target, fingerprint: createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex")},
    effect = {...original, target};
  const policy: ApprovedSystemOperationPolicy = async (owner, selected, request) => {
    assert.equal(owner.organizationId, undefined); assert.equal(owner.runInOwnedTransaction, undefined);
    if (!current() || !f.operationState.allowed) return false;
    assert.deepEqual(selected.scope, target.scope);
    const documents = owner.forOrganization(target.scope.organizationId), workspaces = createLocalWorkspaceRepository({documents, rootDirectory: f.base.rootDirectory}),
      workspace = await workspaces.readWorkspace(workspaceId); if (!workspace) return false;
    await composeDesktopWorkspaceAuthorization({documents: owner, localIdentity: f.identity}).authorizeWorkspaceOperation({workspace,
      operation: "headless.systems.invoke-lifecycle", requiredScopes: HEADLESS_SYSTEM_OPERATION_SCOPES.filter(scope => scope !== "model:read" ||
        request?.input.resources.some(resource => resource.kind === "model-record") || request?.input.relatedRelease?.resources.some(resource => resource.kind === "model-record"))});
    return current() && f.operationState.allowed;
  };
  const preparation: ResolveSystemOperationPreparation = (owner, _scope, request) => ({async execute(selected, authority) {
    assert.deepEqual(selected, headlessOriginalSystemOperationPreparation(request));
    const result = await f.operationOptions.prepare(owner, {...effect, request}, authority.isCurrent);
    return result ? {ok: true as const, value: result} : {ok: false as const, code: "headless.stale" as const};
  }});
  const options: Parameters<typeof createStructuredHeadlessPlanReviewRepository> = [f.platform, (owner, selected) => policy(owner, selected), clock];
  options[25] = {allowNew: true, allowStored: true, validate: createOwnedSystemOperationReviewValidation(
    (owner, request, scope) => policy(owner, {...target, scope}, request), preparation, current)};
  const reviews = createStructuredHeadlessPlanReviewRepository(...options), decisions = new HeadlessBuildPlanReviewUseCase(reviews, clock);
  const {documents: _documents, authorize: _authorize, prepare: _prepare, ...execution} = f.operationOptions;
  // Controlled non-retrying, point-only stable-read fixture over the actual
  // serialized Core/SQLite owner; this is not PostgreSQL qualification.
  const pointOnly = (owner: StructuredDocumentStore): StructuredDocumentStore => ({organizationId: owner.organizationId,
    forOrganization: id => pointOnly(owner.forOrganization(id)), readDocument: (namespace, key) => owner.readDocument(namespace, key),
    async listNamespaces() {throw Error("Point reads only.");}, async listDocuments() {throw Error("Point reads only.");},
    async writeDocument() {throw Error("Point reads only.");}, async deleteDocument() {throw Error("Point reads only.");},
    async runInTransaction() {throw Error("Point reads only.");}});
  const documents = publication === "serialized-owner" ? f.platform : {...f.platform,
    publishWithStableReads: (check: (owner: StructuredDocumentStore) => Promise<boolean>, send: () => boolean) =>
      f.platform.runInOwnedTransaction!(async owner => await check(pointOnly(owner)) ? send() : false, () => {if (!current()) throw Error("Host ended.");})};
  const configuration = {documents, authorize: policy, prepare: (owner: typeof f.platform, selected: typeof effect, check: () => boolean) =>
    f.operationOptions.prepare(owner, selected, check), execution, now: clock, publication,
    async canDisclose(owner: typeof f.platform, selected: typeof effect) {
      assert.equal(owner.organizationId, undefined); assert.equal(owner.runInOwnedTransaction, undefined); assert.deepEqual(selected, effect);
      state.disclosures++; return state.channel && current();
    }};
  const operations = composeApprovedHeadlessSystemOperations(configuration);
  const query = {target, approvalRevision: 2, step: 1};
  const submit = () => reviews.propose({target, isCurrent: current, proposal});
  async function decide(decision: HeadlessPlanReviewDecisionChoice, channel: "app-popup" | "authenticated-chat" = "app-popup", revision = 1) {
    return decisions.decide({fingerprint: target.fingerprint, expectedRevision: revision, decision}, f.host, target.scope,
      {organizationId: target.scope.organizationId, principalId: target.scope.principalId, channel, isCurrent: current, canDecide: async () => f.operationState.allowed});
  }
  return {...f, approvalState: state, operations, configuration, effect, query, target, policy, reviews, submit, decide, current,
    async cleanup() {operations.closeAdmission(); await operations.waitForIdle(); await f.cleanup();}};
}
