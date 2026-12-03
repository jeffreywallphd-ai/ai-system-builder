import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import type {TestContext} from "node:test";
import {systemBuildReviewFixture} from "../../../../adapters/persistence/system-builder/tests/headless-system-build-review.fixture";
import {createStructuredHeadlessPlanReviewRepository} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import {createStructuredApprovedSystemTestStep} from "../../../../adapters/persistence/system-builder/headlessApprovedSystemTestStep";
import {HeadlessBuildPlanReviewUseCase} from "../../../../application/use-cases/system-builder/headless-build-plan-review.use-case";
import {SYSTEM_FOUNDATION_CURRENT_PACK_MANIFEST} from "../../../../application/services/asset-packs/system-packs";
import {HEADLESS_SYSTEM_TEST_PROFILE, parseHeadlessBuildPlanProposal, type HeadlessSystemTestPlanRequest} from "../../../../contracts/headless";
import {normalizeSystemBuildId} from "../../../../contracts/system-build";
import {composeSystemBuilder} from "../composeSystemBuilder";
import {composeSystemBuild} from "../composeSystemBuild";
import {composeAssetImplementationKernel, SYSTEM_FOUNDATION_V3_TRUSTED_IMPLEMENTATION_SEEDS} from "../composeAssetImplementationKernel";
import {createOwnedSystemTestReviewValidation} from "../headlessSystemTestPlans";

/** Actual original secured template, build, immutable artifacts, workspace policy
 * and approval/store owners. Controlled Core/SQLite host profiles only; not an
 * installed Electron/Managed/PostgreSQL or model-runtime qualification. */
export async function systemTestExecutionFixture(t: TestContext, kind: "Desktop" | "Managed" = "Desktop", storage: "Core" | "SQLite" = "Core", count = 1) {
  const f = await systemBuildReviewFixture(t, kind, storage), definitions = new Map(SYSTEM_FOUNDATION_CURRENT_PACK_MANIFEST.assets.map(entry =>
    [JSON.stringify([entry.definition.definitionId, entry.definition.version]), entry.definition]));
  const get = async (ref: {id: string; version?: string}) => definitions.get(JSON.stringify([ref.id, ref.version]));
  const systemBuilder = composeSystemBuilder({documents: f.documents, definitions: {readExactDefinition: get},
    assetRegistryRead: {listDefinitionCards: async () => ({items: []}), readDefinitionDetail: async () => undefined},
    generateSystemId: () => "system.actual-headless-test", now: () => "2026-12-03T12:00:00.000Z"});
  const created = await systemBuilder.useCases.createFromTemplate.execute({workspaceId: f.scope.workspaceId, templateId: "reference.secured-data-entry@1.0.0",
    name: "Synthetic intake test", actorId: f.scope.principalId}); assert.ok(created.ok); assert.ok(created.value.currentRevisionId);
  const kernel = composeAssetImplementationKernel({documents: f.documents, definitions: {getDefinition: get,
    async saveDefinition() {assert.fail("Test execution cannot author definitions.");}, async listDefinitions() {return {definitions: []};}},
    trustedSeeds: SYSTEM_FOUNDATION_V3_TRUSTED_IMPLEMENTATION_SEEDS});
  await kernel.ensureTrustedBuiltIns(); // Fixture setup only; never an execution port.
  const counters = {validations: 0, policies: 0, resolves: 0};
  const build = {...f.build, systemBuilder, resolver: {async resolve(query: Parameters<typeof f.build.resolver.resolve>[0]) {
    counters.resolves++; return kernel.useCases.resolve.execute(query);
  }}};
  const original = composeSystemBuild(build), built = await original.useCases.request.execute({workspaceId: f.scope.workspaceId,
    systemId: created.value.systemId, systemRevisionId: created.value.currentRevisionId, buildId: normalizeSystemBuildId("build.actual-headless-test"),
    deploymentProfile: f.profile.deploymentProfile, availableCapabilities: [], permittedTrustLevels: ["system-trusted"],
    hostApiVersion: f.profile.hostApiVersion, toolchainProfile: f.profile.toolchainProfile, actorId: f.scope.principalId});
  assert.ok(built.ok, JSON.stringify(built)); assert.equal(built.value.status, "succeeded"); assert.ok(built.value.lockDigest);
  const manifest = built.value.outputArtifacts.find(item => item.kind === "manifest"); assert.ok(manifest);
  const step = {operation: "systems.test-build", idempotencyKey: randomUUID(), systemId: built.value.systemId,
    revisionId: built.value.systemRevisionId, buildId: built.value.buildId, lockDigest: built.value.lockDigest, manifestDigest: manifest.digest,
    entityType: "service-request", profileId: HEADLESS_SYSTEM_TEST_PROFILE.id};
  const proposal = {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId, steps: Array.from({length: count}, () => ({...step, idempotencyKey: randomUUID()}))},
    caps = {allowLocalFileSave: false, allowSystemTests: true}, parsed = parseHeadlessBuildPlanProposal(proposal, f.host, caps); assert.ok(parsed.ok);
  const target = {...f.effect.target, fingerprint: createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex")};
  const validation = (current: () => boolean) => createOwnedSystemTestReviewValidation(async (owner, _request, scope, scopes) => {
    assert.deepEqual(scope, target.scope); assert.deepEqual(scopes, HEADLESS_SYSTEM_TEST_PROFILE.requiredScopes);
    return f.policy(owner);
  }, current);
  const options: Parameters<typeof createStructuredHeadlessPlanReviewRepository> = [f.platform, owner => f.policy(owner), () => f.state.now];
  options[23] = {allowNew: true, allowStored: true, validate: validation(f.current)};
  const reviews = createStructuredHeadlessPlanReviewRepository(...options);
  const ownerOptions: Parameters<typeof createStructuredApprovedSystemTestStep>[0] = {documents: f.platform, rootDirectory: f.base.rootDirectory,
    async authorize(owner, actual, request) {
      counters.policies++; assert.deepEqual(actual.scope, target.scope); assert.equal(actual.hostIncarnationId, f.host);
      assert.ok(request === undefined || request.operation === "systems.test-build"); return f.policy(owner);
    }, async validate(owner, effect, current) {
      counters.validations++;
      return await validation(current)(owner.forOrganization(target.scope.organizationId), effect.target, [effect.request], owner) === true;
    }, now: () => f.state.now};
  const owner = createStructuredApprovedSystemTestStep(ownerOptions);
  async function approve(mode: "whole-plan" | "each-change" = "whole-plan", ordinal = 1, selectedProposal = proposal) {
    const selected = parseHeadlessBuildPlanProposal(selectedProposal, f.host, caps); assert.ok(selected.ok);
    const selectedTarget = {...target, fingerprint: createHash("sha256").update(JSON.stringify(selected.preview)).digest("hex")};
    const query = {target: selectedTarget, isCurrent: f.current};
    const proposed = await reviews.propose({...query, proposal: selectedProposal}); assert.ok(proposed.ok, JSON.stringify(proposed));
    const before = await reviews.read(query); assert.ok(before.ok);
    const decision = mode === "whole-plan" ? {kind: "approve" as const, mode} : {kind: "approve" as const, mode, step: ordinal};
    const accepted = await new HeadlessBuildPlanReviewUseCase(reviews, () => f.state.now).decide({fingerprint: selectedTarget.fingerprint,
      expectedRevision: before.snapshot.state.revision, decision}, f.host, selectedTarget.scope, {organizationId: f.scope.organizationId,
        principalId: f.scope.principalId, channel: mode === "whole-plan" ? "app-popup" : "authenticated-chat", isCurrent: f.current, canDecide: async () => f.state.allowed});
    assert.ok(accepted.ok, JSON.stringify(accepted)); return {target: selectedTarget, approvalRevision: accepted.state.revision, step: ordinal};
  }
  return {...f, counters, build, sourceRepository: original.repository, built: built.value, manifest, proposal, parsed, testTarget: target,
    testRequests: parsed.requests as readonly HeadlessSystemTestPlanRequest[], ownerOptions, owner, reviews, approve};
}
