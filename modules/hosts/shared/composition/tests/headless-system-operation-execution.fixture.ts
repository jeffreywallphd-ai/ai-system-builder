import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import type {TestContext} from "node:test";
import {systemTestExecutionFixture} from "./headless-system-test-execution.fixture";
import {ApproveSystemReleaseUseCase} from "../../../../application/use-cases/system-build/system-build-use-cases";
import {createRuntimeDatabaseTestAdapter} from "../../../../application/use-cases/system-deployment/tests/runtimeDatabaseTestAdapter";
import {createTrustedSystemDeploymentRuntimeAdapter} from "../../../../adapters/runtime/system-deployment";
import {createStructuredSystemBuilderRepository} from "../../../../adapters/persistence/system-builder";
import {createStructuredSystemBuildRepository} from "../../../../adapters/persistence/system-build";
import {createStructuredSystemDeploymentRepository} from "../../../../adapters/persistence/system-deployment";
import type {StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createLocalWorkspaceRepository} from "../../../../adapters/persistence/workspace";
import {composeDesktopWorkspaceAuthorization} from "../../../desktop/composition/composeDesktopWorkspaceAuthorization";
import {WorkspaceAssetAccessService} from "../../../../application/services/asset/workspace-asset-access.service";
import {composeSystemDeployment} from "../composeSystemDeployment";
import {composeHeadlessSystemLifecycleInputs} from "../headlessSystemLifecycleInputs";
import {composeHeadlessPublishedSystemLifecycleRead} from "../headlessPublishedSystemLifecycleRead";
import {composeHeadlessSystemOperationPreparation} from "../headlessSystemOperationPreparation";
import {composeHeadlessSystemOperationExecution, type HeadlessSystemOperationExecutionOptions} from "../headlessSystemOperationExecution";
import {systemOperationDigest} from "../headlessSystemOperationCustody";
import {HEADLESS_CONTRACT_VERSION} from "../../../../contracts/headless";
import type {HeadlessSystemOperationEffect} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessSystemOperationAttemptStore";
import type {SystemPublishedLifecycleAction} from "../../../../contracts/system-deployment";
import type {SystemPublishedLifecycleHostPolicy} from "../../../../application/use-cases/system-deployment/system-published-lifecycle.use-cases";

/** Actual original multi-component form, build, immutable artifacts/release and
 * Core/SQLite metadata. Runtime/database effects are controlled software ports;
 * this does not qualify installed hosts, native IO or actual popup consent. */
export async function systemOperationExecutionFixture(t: TestContext, storage: "Core" | "SQLite", kind: "Desktop" | "Managed" = "Desktop") {
  const f = await systemTestExecutionFixture(t, kind, storage), built = f.built; assert.ok(built.lockDigest);
  const published = await new ApproveSystemReleaseUseCase(f.repository, f.artifacts, f.build.hasher).execute({workspaceId: f.scope.workspaceId,
    buildId: built.buildId, expectedLockDigest: built.lockDigest, actorId: f.scope.principalId}); assert.ok(published.ok, JSON.stringify(published));
  const release = published.value, scope = f.effect.target.scope, state = {live: true, allowed: true, failActivation: false,
    calls: [] as string[], hook: undefined as ((name: string) => void | Promise<void>) | undefined};
  const host: SystemPublishedLifecycleHostPolicy = {hostTargetId: f.profile.id, deploymentProfile: f.profile.deploymentProfile, hostApiVersion: "1.0.0",
    hostCapabilities: [], sandboxQualified: false, installationPolicy: {allowedCapabilities: [], allowedSecretReferences: [], egress: {mode: "deny-all", allowedOrigins: []},
      quotas: {maximumRunSeconds: 300, maximumMemoryMiB: 512, maximumOutputBytes: 1024 * 1024, maximumConcurrentRuns: 1}}};
  const trusted = createTrustedSystemDeploymentRuntimeAdapter({deploymentProfiles: [f.profile.deploymentProfile]}), database = createRuntimeDatabaseTestAdapter();
  async function outside(name: string) {
    // Real stores reject ambient access inside their owned transactions.
    await f.platform.readDocument("qualification/outside-transaction", "probe"); state.calls.push(name); await state.hook?.(name);
  }
  const runtime = {...trusted,
    async inspect(...args: Parameters<typeof trusted.inspect>) {await outside("runtime.inspect"); return trusted.inspect(...args);},
    async activate(...args: Parameters<typeof trusted.activate>) {await outside("runtime.activate"); if (state.failActivation) return {status: "not-ready" as const,
      checkedAt: new Date().toISOString(), diagnostics: [{code: "deployment.runtime.not-ready", message: "The controlled runtime is not ready.", severity: "error" as const}]}; return trusted.activate(...args);},
    async deactivate(...args: Parameters<typeof trusted.deactivate>) {await outside("runtime.deactivate"); return trusted.deactivate(...args);},
    async start(...args: Parameters<typeof trusted.start>) {await outside("runtime.start"); return trusted.start(...args);},
    async cancel(...args: Parameters<typeof trusted.cancel>) {await outside("runtime.cancel"); return trusted.cancel(...args);},
  };
  const databases = {...database,
    async provision(...args: Parameters<typeof database.provision>) {await outside("database.provision"); return database.provision(...args);},
    async open(...args: Parameters<typeof database.open>) {await outside("database.open"); return database.open(...args);},
    async close(...args: Parameters<typeof database.close>) {await outside("database.close"); return database.close(...args);},
    async retain(...args: Parameters<typeof database.retain>) {await outside("database.retain"); return database.retain(...args);},
  };
  const current = () => state.live;
  function ordinary(owner = f.platform) {
    const documents = owner.forOrganization(scope.organizationId);
    return composeSystemDeployment({documents, builds: createStructuredSystemBuildRepository(documents), artifacts: f.artifacts, runtime,
      runtimeDatabases: databases, platformPolicy: host.installationPolicy, generateAuditId: randomUUID,
      generateRuntimeInstanceId: () => randomUUID() as never,
      publishedLifecycle: {systems: createStructuredSystemBuilderRepository(documents), ...host, generateDeploymentId: randomUUID, generateRunId: randomUUID}});
  }
  function preparation(owner: StructuredDocumentStore) {
    const documents = owner.forOrganization(scope.organizationId), workspaces = createLocalWorkspaceRepository({documents, rootDirectory: f.base.rootDirectory}),
      authorization = composeDesktopWorkspaceAuthorization({documents: owner, localIdentity: f.identity}),
      workspaceAccess = new WorkspaceAssetAccessService({workspaceRepository: workspaces, workspaceAuthorization: authorization});
    const authorize = async (workspaceId: typeof scope.workspaceId, scopes: readonly string[]) => {
      const workspace = await workspaces.readWorkspace(workspaceId); assert.ok(workspace);
      await authorization.authorizeWorkspaceOperation({workspace, operation: "headless.systems.invoke-lifecycle", requiredScopes: scopes as never}); return state.allowed;
    };
    const getInputs = (authorizeResource: Parameters<typeof composeHeadlessSystemLifecycleInputs>[0]["authorizeResource"]) => composeHeadlessSystemLifecycleInputs({documents,
      definitionDocuments: kind === "Managed" ? owner : documents, rootDirectory: f.base.rootDirectory, workspaceAccess, profile: f.profile, authorizeResource});
    const resourceAccess = {async authorize() {assert.fail("This deterministic form selects no model or external resources.");}},
      status = composeHeadlessPublishedSystemLifecycleRead({organizationId: scope.organizationId, workspaceAccess, resourceAccess, getInputs,
        lifecycleAccess: {authorize}, systems: createStructuredSystemBuilderRepository(documents), getLifecycle: () => ordinary(owner).publishedLifecycle!.read});
    return composeHeadlessSystemOperationPreparation({organizationId: scope.organizationId, status, resourceAccess, getInputs,
      deployments: createStructuredSystemDeploymentRepository(documents), authorize, getHostPolicy: () => host});
  }
  const options: HeadlessSystemOperationExecutionOptions = {documents: f.platform, async authorize(owner, e) {
    assert.equal(owner.organizationId, undefined); assert.equal(owner.runInOwnedTransaction, undefined);
    assert.deepEqual(e.target.scope, scope); return state.allowed && current();
  }, async prepare(owner, e, check) {
    const {headlessOriginalSystemOperationPreparation} = await import("../../../../contracts/headless");
    const result = await preparation(owner).execute(headlessOriginalSystemOperationPreparation(e.request), {hostIncarnationId: f.host, clientId: scope.registeredClientId,
      context: {organizationId: scope.organizationId, principalId: scope.principalId, workspaceId: scope.workspaceId}, isCurrent: check, stillAllowed: async () => state.allowed});
    return result.ok ? result.value : undefined;
  }, resourceAccess: {async authorize() {assert.fail("The deterministic form has no selected model or external resource.");}}, getInputs(owner, _effect, authorizeResource) {
    const documents = owner.forOrganization(scope.organizationId), workspaces = createLocalWorkspaceRepository({documents, rootDirectory: f.base.rootDirectory}),
      authorization = composeDesktopWorkspaceAuthorization({documents: owner, localIdentity: f.identity});
    return composeHeadlessSystemLifecycleInputs({documents, definitionDocuments: kind === "Managed" ? owner : documents,
      rootDirectory: f.base.rootDirectory, workspaceAccess: new WorkspaceAssetAccessService({workspaceRepository: workspaces, workspaceAuthorization: authorization}),
      profile: f.profile, authorizeResource});
  }, getHostPolicy: () => host, artifacts: f.artifacts, runtime, databases, revocations: {async listRevokedImplementationReleaseIds() {return [];}}};
  const execution = composeHeadlessSystemOperationExecution(options);
  async function request(action: SystemPublishedLifecycleAction): Promise<HeadlessSystemOperationEffect> {
    const original = await ordinary().publishedLifecycle!.read.execute({organizationId: scope.organizationId, workspaceId: scope.workspaceId,
      actorId: scope.principalId, releaseId: release.releaseId}); assert.ok(original.ok);
    const query = {version: HEADLESS_CONTRACT_VERSION, operation: "systems.prepare-operation" as const, input: {hostIncarnationId: f.host,
      workspaceId: scope.workspaceId, releaseId: release.releaseId, action, expectedRevision: original.value.revision, idempotencyKey: randomUUID()}};
    const prepared = await preparation(f.platform).execute(query, {hostIncarnationId: f.host, clientId: scope.registeredClientId,
      context: {organizationId: scope.organizationId, principalId: scope.principalId, workspaceId: scope.workspaceId}, isCurrent: current, stillAllowed: async () => state.allowed});
    assert.ok(prepared.ok, JSON.stringify(prepared));
    return {target: {...f.effect.target, fingerprint: systemOperationDigest(prepared.value.proposal.request)}, approvalRevision: 2, step: 1, request: prepared.value.proposal.request};
  }
  return {...f, operationState: state, operationHost: host, operationOptions: options, operations: execution, operationRequest: request, ordinary, release,
    async cleanup() {await execution.waitForIdle(); await f.cleanup();}};
}
