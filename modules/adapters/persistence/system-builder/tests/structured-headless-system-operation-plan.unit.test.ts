import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import test from "node:test";
import {guidedBuildFixture} from "../../../../hosts/shared/composition/tests/headless-system-build-execution.fixture";
import {composeHeadlessSystemLifecycleInputs} from "../../../../hosts/shared/composition/headlessSystemLifecycleInputs";
import {composeHeadlessPublishedSystemLifecycleRead} from "../../../../hosts/shared/composition/headlessPublishedSystemLifecycleRead";
import {composeHeadlessSystemOperationPreparation} from "../../../../hosts/shared/composition/headlessSystemOperationPreparation";
import {createOwnedSystemOperationReviewValidation, type ResolveSystemOperationPreparation} from "../../../../hosts/shared/composition/headlessSystemOperationPlans";
import {composeDesktopHeadlessPlanReview} from "../../../../hosts/desktop/composition/composeDesktopHeadlessPlanReview";
import {composeManagedHeadlessPlanReview} from "../../../../hosts/server/composition/composeManagedHeadlessPlanReview";
import {composeDesktopHeadlessPlanApprovals} from "../../../../hosts/desktop/composition/composeDesktopHeadlessPlanApprovals";
import {composeManagedHeadlessPlanApprovals} from "../../../../hosts/server/composition/composeManagedHeadlessPlanApprovals";
import {createLocalWorkspaceRepository} from "../../workspace";
import {createStructuredSystemBuildRepository} from "../../system-build";
import {createStructuredSystemBuilderRepository} from "../createStructuredSystemBuilderRepository";
import {createStructuredSystemDeploymentRepository} from "../../system-deployment";
import {WorkspaceAssetAccessService} from "../../../../application/services/asset/workspace-asset-access.service";
import {ApproveSystemReleaseUseCase} from "../../../../application/use-cases/system-build/system-build-use-cases";
import {ReadSystemPublishedLifecycleUseCase, type SystemPublishedLifecycleHostPolicy} from "../../../../application/use-cases/system-deployment/system-published-lifecycle.use-cases";
import {composeDesktopWorkspaceAuthorization} from "../../../../hosts/desktop/composition/composeDesktopWorkspaceAuthorization";
import {createStructuredHeadlessPlanReviewRepository, createStructuredHeadlessStoredPlanReviewRepository,
  readStructuredApprovedPlan, readStructuredHeadlessPlanModelPermission} from "../createStructuredHeadlessPlanReviewRepository";
import {prepareStructuredHeadlessPlanStep, prepareStructuredHeadlessPlanStepWithSystemTests} from "../createStructuredHeadlessPlanStepOperationStore";
import {HEADLESS_CONTRACT_VERSION, parseHeadlessBuildPlanProposal, readHeadlessPlanReviewAgentRequest,
  type HeadlessSystemOperationPreparationRequest, type HeadlessPlanStepRequest} from "../../../../contracts/headless";

const matrix = [{kind: "Desktop", storage: "Core", mode: "whole-plan", channel: "app-popup"},
  {kind: "Desktop", storage: "SQLite", mode: "each-change", channel: "authenticated-chat"},
  {kind: "Managed", storage: "Core", mode: "each-change", channel: "app-popup"},
  {kind: "Managed", storage: "SQLite", mode: "whole-plan", channel: "authenticated-chat"}] as const;
for (const {kind, storage, mode, channel} of matrix)
test(`${kind}/${storage} original-owned operation consent preserves ${mode}/${channel} and denies stale intent and execution`, async t => {
  const f = await guidedBuildFixture(t, kind, storage);
  try {
    const started = await f.execution.runApproved(f.effect, () => f.state.current); assert.equal(started.kind, "started"); if (!("reference" in started)) return;
    await f.execution.waitForIdle(); const built = await f.repository.readBuild(f.scope.workspaceId, started.reference.buildId as never); assert.ok(built?.lock);
    const published = await new ApproveSystemReleaseUseCase(f.repository, f.artifacts, f.build.hasher).execute({workspaceId: f.scope.workspaceId,
      buildId: built.buildId, expectedLockDigest: built.lockDigest!, actorId: f.scope.principalId}); assert.ok(published.ok);
    const release = published.value, current = () => f.state.current, quotas = {maximumRunSeconds: 300, maximumMemoryMiB: 512, maximumOutputBytes: 1024, maximumConcurrentRuns: 1},
      hostPolicy: SystemPublishedLifecycleHostPolicy = {hostTargetId: f.profile.deploymentProfile, deploymentProfile: f.profile.deploymentProfile,
        hostApiVersion: "1.0.0", hostCapabilities: [], sandboxQualified: false, installationPolicy: {allowedCapabilities: [], allowedSecretReferences: [],
          egress: {mode: "deny-all", allowedOrigins: []}, quotas}};
    let reproductions = 0;
    const factory: ResolveSystemOperationPreparation = (owner, scope) => {
      reproductions++;
      const documents = owner.forOrganization(scope.organizationId), workspaces = createLocalWorkspaceRepository({documents, rootDirectory: f.base.rootDirectory}),
        authorization = composeDesktopWorkspaceAuthorization({documents: owner, localIdentity: f.identity}),
        access = new WorkspaceAssetAccessService({workspaceRepository: workspaces, workspaceAuthorization: authorization}),
        systems = createStructuredSystemBuilderRepository(documents), builds = createStructuredSystemBuildRepository(documents),
        deployments = createStructuredSystemDeploymentRepository(documents), resourceAccess = {async authorize() {assert.fail("No selected Model or Data in this fixture.");}},
        getInputs: Parameters<typeof composeHeadlessSystemOperationPreparation>[0]["getInputs"] = authorizeResource =>
          composeHeadlessSystemLifecycleInputs({documents, definitionDocuments: kind === "Managed" ? owner : documents,
            rootDirectory: f.base.rootDirectory, workspaceAccess: access, profile: f.profile, authorizeResource}),
        command = {async execute(): Promise<never> {return assert.fail("Consent must never call a lifecycle command.");}},
        lifecycle = new ReadSystemPublishedLifecycleUseCase({repository: deployments, builds, systems, host: hostPolicy,
          runtimeInstances: {async readRuntimeInstanceByDeployment() {return undefined;}}, install: command, activate: command, deactivate: command,
          uninstall: command, start: command, stop: command, generateDeploymentId: () => assert.fail("No deployment created."), generateRunId: () => assert.fail("No run created.")}),
        authorize = async (workspaceId: typeof scope.workspaceId, scopes: Parameters<Parameters<typeof composeHeadlessSystemOperationPreparation>[0]["authorize"]>[1]) => {
          const workspace = await workspaces.readWorkspace(workspaceId); assert.ok(workspace);
          await authorization.authorizeWorkspaceOperation({workspace, operation: "headless.systems.prepare-operation", requiredScopes: scopes}); return f.state.allowed;
        }, status = composeHeadlessPublishedSystemLifecycleRead({organizationId: scope.organizationId, systems, workspaceAccess: access,
          lifecycleAccess: {authorize}, resourceAccess, getInputs, getLifecycle: () => lifecycle});
      return composeHeadlessSystemOperationPreparation({organizationId: scope.organizationId, status, getInputs, resourceAccess, deployments, authorize, getHostPolicy: () => hostPolicy});
    };
    const query: HeadlessSystemOperationPreparationRequest = {version: HEADLESS_CONTRACT_VERSION, operation: "systems.prepare-operation", input: {
      hostIncarnationId: f.host, workspaceId: f.scope.workspaceId, releaseId: release.releaseId, action: "install", expectedRevision: "not-installed", idempotencyKey: randomUUID()}},
      prepared = await factory(f.platform, f.scope, undefined as never, current).execute(query, {hostIncarnationId: f.host, clientId: f.registeredClientId,
        context: {organizationId: f.scope.organizationId, principalId: f.scope.principalId, workspaceId: f.scope.workspaceId}, isCurrent: current, stillAllowed: async () => f.state.allowed});
    assert.ok(prepared.ok, JSON.stringify(prepared)); const exact = prepared.value.proposal.request;
    const {hostIncarnationId, workspaceId, ...input} = exact.input, proposal = {hostIncarnationId, workspaceId, steps: [{operation: exact.operation, ...input}]},
      caps = {allowLocalFileSave: false, allowSystemOperations: true}, parsed = parseHeadlessBuildPlanProposal(proposal, f.host, caps); assert.ok(parsed.ok);
    const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex"), target = {...f.effect.target, fingerprint}, selection = {workspaceId, registeredClientId: f.registeredClientId, fingerprint},
      reviewQuery = {target, isCurrent: current}, validate = createOwnedSystemOperationReviewValidation(async (owner, _request, scope) => {
        assert.equal(owner.organizationId, undefined); assert.equal(owner.runInOwnedTransaction, undefined); assert.deepEqual(scope, target.scope); return f.state.allowed;
      }, factory, current), options: Parameters<typeof createStructuredHeadlessPlanReviewRepository> = [f.platform, async () => f.state.allowed, Date.now];
    options[25] = {allowNew: true, allowStored: true, validate};
    const reviews = createStructuredHeadlessPlanReviewRepository(...options), before = {objects: f.objects.size, writes: f.state.writes, resolves: f.state.resolves},
      submitted = await reviews.propose({...reviewQuery, proposal}); assert.ok(submitted.ok, JSON.stringify(submitted)); assert.ok(reproductions >= 2);
    assert.equal(submitted.snapshot.preview.version, "aisb-build-plan-preview-v23");
    const disabled = createStructuredHeadlessPlanReviewRepository(f.platform, async () => true);
    assert.deepEqual(await disabled.read(reviewQuery), {ok: false, code: "forbidden"});
    assert.deepEqual(await disabled.propose({...reviewQuery, proposal}), {ok: false, code: "invalid"});
    assert.deepEqual(await reviews.propose({...reviewQuery, target: {...target, fingerprint: "f".repeat(64)}, proposal}), {ok: false, code: "invalid"});
    const wire = {version: HEADLESS_CONTRACT_VERSION, operation: "plan.submit", input: {...proposal, fingerprint}}, decoded = readHeadlessPlanReviewAgentRequest(wire, f.host, caps); assert.ok(decoded.ok);
    const configuration = {...f.base, allowSystemOperations: true, getSystemOperationPreparation: factory, isOpen: current},
      desktop = composeDesktopHeadlessPlanReview({...configuration, identity: f.identity}), managed = composeManagedHeadlessPlanReview({...configuration, contexts: f.contexts, placement: f.placement}),
      popup = composeDesktopHeadlessPlanApprovals({...configuration, identity: f.identity, capturePlanReviewClients: async () => [{registeredClientId: f.registeredClientId, isCurrent: current}]}),
      browser = composeManagedHeadlessPlanApprovals({...configuration, planClientId: f.registeredClientId, contexts: f.contexts, placement: f.placement});
    const response = kind === "Desktop" ? await desktop.execute(decoded.request, f.grant, async () => f.grant) : await managed(decoded.request, f.registration, current);
    assert.ok(response.ok, JSON.stringify(response));
    const opened = kind === "Desktop" ? await popup.open(selection, {channel, isCurrent: current}) : await browser({operation: "open", document: f.document, selection}, f.identity, current, current, channel);
    assert.ok(opened.ok, JSON.stringify(opened));
    const decision = mode === "whole-plan" ? {kind: "approve" as const, mode} : {kind: "approve" as const, mode, step: 1};
    // Change original metadata after showing the view: approving old limits denies.
    quotas.maximumMemoryMiB++;
    const decide = async () => kind === "Desktop" ? popup.decide(selection, {fingerprint, expectedRevision: 1, decision}, {channel, isCurrent: current}) :
      browser({operation: "decide", document: f.document, decision: {selection, expectedRevision: 1, decision, viewId: (opened as {value: {viewId: string}}).value.viewId}}, f.identity, current, current, channel);
    assert.equal((await decide()).ok, false); quotas.maximumMemoryMiB--;
    // Managed views are one-use. Open a new view before the valid decision.
    const fresh = kind === "Desktop" ? await popup.open(selection, {channel, isCurrent: current}) : await browser({operation: "open", document: f.document, selection}, f.identity, current, current, channel); assert.ok(fresh.ok);
    const approved = kind === "Desktop" ? await popup.decide(selection, {fingerprint, expectedRevision: 1, decision}, {channel, isCurrent: current}) :
      await browser({operation: "decide", document: f.document, decision: {selection, expectedRevision: 1, decision, viewId: (fresh as {value: {viewId: string}}).value.viewId}}, f.identity, current, current, channel);
    assert.ok(approved.ok, JSON.stringify(approved)); assert.deepEqual((await readStructuredApprovedPlan(f.documents, target, 2, 1))?.requests, parsed.requests);
    assert.equal(await readStructuredHeadlessPlanModelPermission(f.documents, target, true, true, true, true, true, true), undefined);
    const permission = await readStructuredHeadlessPlanModelPermission(f.documents, target, true, true, true, true, true, true, true);
    assert.equal(permission?.requiresSystemOperation, true); assert.equal(permission?.requiresArtifactWrite, false);
    for (const prepare of [prepareStructuredHeadlessPlanStep, prepareStructuredHeadlessPlanStepWithSystemTests])
      assert.equal(await prepare(f.platform, {...reviewQuery, approvalRevision: 2, step: 1}, async () => true, Date.now), undefined);
    const step: HeadlessPlanStepRequest = {version: HEADLESS_CONTRACT_VERSION, operation: "plan.run-step", input: {hostIncarnationId, workspaceId, fingerprint, approvalRevision: 2, step: 1}},
      execution = kind === "Desktop" ? await desktop.runStep?.(step, f.grant, async () => f.grant) : await managed.runStep?.(step, f.registration, current);
    assert.ok(!execution || !execution.result.ok); assert.deepEqual({objects: f.objects.size, writes: f.state.writes, resolves: f.state.resolves}, before);
    const stored: Parameters<typeof createStructuredHeadlessStoredPlanReviewRepository> = [f.platform, async () => true, Date.now]; stored[14] = true;
    assert.ok((await createStructuredHeadlessStoredPlanReviewRepository(...stored).read(reviewQuery)).ok);
    f.state.allowed = false; assert.equal((await reviews.read(reviewQuery)).ok, false);
  } finally {await f.cleanup();}
});
