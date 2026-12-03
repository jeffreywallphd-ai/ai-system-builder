import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import test from "node:test";
import {createStructuredHeadlessPlanReviewRepository, readStructuredApprovedPlan,
  readStructuredHeadlessPlanModelPermission} from "../createStructuredHeadlessPlanReviewRepository";
import {prepareStructuredHeadlessPlanStep} from "../createStructuredHeadlessPlanStepOperationStore";
import {guidedBuildFixture} from "../../../../hosts/shared/composition/tests/headless-system-build-execution.fixture";
import {composeOwnedHeadlessSystemBuildPlans, createOwnedSystemBuildReviewValidation} from "../../../../hosts/shared/composition/headlessSystemBuildPlans";
import {composeDesktopWorkspaceAuthorization} from "../../../../hosts/desktop/composition/composeDesktopWorkspaceAuthorization";
import {createLocalWorkspaceRepository} from "../../workspace";
import {HeadlessBuildPlanReviewUseCase} from "../../../../application/use-cases/system-builder/headless-build-plan-review.use-case";
import {parseHeadlessBuildPlanProposal, readDesktopPlanApprovalView,
  type HeadlessSystemBuildPlanRequest} from "../../../../contracts/headless";
import type {StructuredDocumentStore} from "../../shared";

const matrix = [
  {kind: "Desktop", storage: "Core", mode: "whole-plan", channel: "app-popup"},
  {kind: "Desktop", storage: "SQLite", mode: "each-change", channel: "authenticated-chat"},
  {kind: "Managed", storage: "Core", mode: "each-change", channel: "app-popup"},
  {kind: "Managed", storage: "SQLite", mode: "whole-plan", channel: "authenticated-chat"},
] as const;
for (const {kind, storage, mode, channel} of matrix)
test(`${kind}/${storage} binds an original saved Form build through ${channel}/${mode} without execution`, async t => {
  const f = await guidedBuildFixture(t, kind, storage), current = () => f.state.current;
  let calls = 0, compilations = 0;
  const policy = async (owner: StructuredDocumentStore, request?: HeadlessSystemBuildPlanRequest) => {
    assert.equal(owner.organizationId, undefined); assert.equal(owner.runInOwnedTransaction, undefined); calls++;
    if (!current() || !f.state.allowed) return false;
    const documents = owner.forOrganization(f.scope.organizationId), workspaces = createLocalWorkspaceRepository({documents, rootDirectory: f.base.rootDirectory});
    const workspace = await workspaces.readWorkspace(f.scope.workspaceId); assert.ok(workspace);
    await composeDesktopWorkspaceAuthorization({documents: owner, localIdentity: f.identity}).authorizeWorkspaceOperation({workspace,
      operation: "headless.systems.request-build", requiredScopes: request?.input.requiredScopes ?? ["workspace:read", "asset:read", "asset:write", "artifact:read", "artifact:write"]});
    return current() && f.state.allowed;
  };
  const original = composeOwnedHeadlessSystemBuildPlans(f.base.rootDirectory, f.profile, kind === "Managed" ? "platform" : "organization",
    async (owner, request, scope) => {assert.deepEqual(scope, f.effect.target.scope); return policy(owner, request);});
  const validator = createOwnedSystemBuildReviewValidation({async prepare(...args) {compilations++; return original.prepare(...args);}}, current);
  const options: Parameters<typeof createStructuredHeadlessPlanReviewRepository> = [f.platform, owner => policy(owner), () => 1000];
  options[22] = {allowNew: true, allowStored: true, validate: validator};
  const reviews = createStructuredHeadlessPlanReviewRepository(...options), caps = {allowLocalFileSave: false, allowSystemBuilds: true};
  const {hostIncarnationId, workspaceId, ...fields} = f.effect.request.input;
  const proposal = {hostIncarnationId, workspaceId, steps: [{operation: f.effect.request.operation, ...fields}]};
  const parsed = parseHeadlessBuildPlanProposal(proposal, f.host, caps); assert.ok(parsed.ok);
  const target = {...f.effect.target, fingerprint: createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex")}, query = {target, isCurrent: current};
  try {
    const result = await reviews.propose({...query, proposal}); assert.ok(result.ok, JSON.stringify(result));
    assert.equal(result.snapshot.preview.version, "aisb-build-plan-preview-v20"); assert.ok(calls > 0 && compilations > 0);
    const selection = {workspaceId, registeredClientId: f.registeredClientId, fingerprint: target.fingerprint};
    const packet = {selection, viewId: randomUUID(), preview: result.snapshot.preview, state: {fingerprint: target.fingerprint, ...result.snapshot.state}};
    assert.equal(readDesktopPlanApprovalView(packet, selection), undefined); assert.ok(readDesktopPlanApprovalView(packet, selection, caps));
    const noBuildOwner = createStructuredHeadlessPlanReviewRepository(f.platform, owner => policy(owner), () => 1000);
    assert.deepEqual(await noBuildOwner.read(query), {ok: false, code: "forbidden"});
    assert.deepEqual(await noBuildOwner.propose({...query, proposal}), {ok: false, code: "invalid"});
    assert.equal(await readStructuredHeadlessPlanModelPermission(f.documents, target), undefined);
    const facts = await readStructuredHeadlessPlanModelPermission(f.documents, target, false, false, false, true);
    assert.ok(facts?.requiresSystemBuild && facts.requiresArtifactWrite && facts.requiresArtifactRead); assert.equal(facts.requiresModelRead, false);
    const decision = mode === "whole-plan" ? {kind: "approve" as const, mode} : {kind: "approve" as const, mode, step: 1};
    const accepted = await new HeadlessBuildPlanReviewUseCase(reviews, () => 1000).decide({fingerprint: target.fingerprint,
      expectedRevision: 1, decision}, f.host, f.effect.target.scope,
      {organizationId: f.scope.organizationId, principalId: f.scope.principalId, channel, isCurrent: current, canDecide: async () => f.state.allowed});
    assert.ok(accepted.ok, JSON.stringify(accepted));
    const stored = await readStructuredApprovedPlan(f.documents, target, 2, 1); assert.ok(stored);
    assert.deepEqual(stored.requests, [f.effect.request]);
    // Even an explicit approval does not install a build dispatcher in the old author.
    assert.equal(await prepareStructuredHeadlessPlanStep(f.platform, {...query, approvalRevision: 2, step: 1}, async () => true, () => 1000), undefined);
    const previousCompilations = compilations; assert.ok((await reviews.propose({...query, proposal})).ok); assert.equal(compilations, previousCompilations);
    for (const patch of [{profileDigest: "c".repeat(64)}, {preparationDigest: "c".repeat(64)},
      {summary: {...fields.summary, instanceCount: fields.summary.instanceCount + 1}}, {profile: {...fields.profile, label: "Forged host"}}]) {
      const changed = {...proposal, steps: [{...proposal.steps[0], ...patch}]}, preview = parseHeadlessBuildPlanProposal(changed, f.host, caps); assert.ok(preview.ok);
      const different = {...target, fingerprint: createHash("sha256").update(JSON.stringify(preview.preview)).digest("hex")};
      assert.deepEqual(await reviews.propose({target: different, isCurrent: current, proposal: changed}), {ok: false, code: "stale"});
    }
    assert.equal(f.objects.size, 0); assert.equal(f.state.writes, 0); assert.equal(f.state.resolves, 0);
    f.state.allowed = false; assert.deepEqual(await reviews.read(query), {ok: false, code: "forbidden"});
    f.state.current = false; assert.deepEqual(await reviews.read(query), {ok: false, code: "forbidden"});
  } finally {await f.cleanup();}
});

test("active or missing new review configuration cannot evaluate callbacks or authorize a proposal", () => {
  let observed = 0;
  assert.throws(() => composeOwnedHeadlessSystemBuildPlans("synthetic", Object.defineProperty({}, "id", {enumerable: true,
    get() {observed++; throw Error("PRIVATE");}}) as never, "organization", async () => true));
  assert.equal(observed, 0);
});
