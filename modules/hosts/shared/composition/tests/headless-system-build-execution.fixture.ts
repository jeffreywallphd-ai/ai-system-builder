import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import type {TestContext} from "node:test";
import {createLocalAssetDefinitionRepositoryAdapter} from "../../../../adapters/persistence/asset";
import {createLocalWorkspaceRepository} from "../../../../adapters/persistence/workspace";
import {createStructuredSystemBuildRepository} from "../../../../adapters/persistence/system-build";
import {createSha256SystemBuildHasher, createSystemBuildArtifactAdapter} from "../../../../adapters/storage/system-build";
import type {StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {WorkspaceAssetAccessService} from "../../../../application/services/asset/workspace-asset-access.service";
import type {ArtifactObjectStoragePort} from "../../../../application/ports/storage";
import {createStoreArtifactSuccessResult, createStoreArtifactFailureResult, createRetrieveArtifactSuccessResult,
  createRetrieveArtifactFailureResult, normalizeStorageArtifactKey} from "../../../../contracts/storage";
import {HEADLESS_CONTRACT_VERSION, readHeadlessSystemBuildPlanRequest, type HeadlessSystemBuildPreparationRequest} from "../../../../contracts/headless";
import type {HeadlessSystemLifecycleAuthority} from "../../../../application/use-cases/system-builder/headless-system-lifecycle-inputs.use-case";
import type {HeadlessSystemBuildAttemptEffect} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessSystemBuildAttemptStore";
import {composeDesktopWorkspaceAuthorization} from "../../../desktop/composition/composeDesktopWorkspaceAuthorization";
import {publicSystemDesignFixture} from "./headless-system-design-public-save.fixture";
import {composeInternalAssetRegistry} from "../composeInternalAssetRegistry";
import {composeAssetImplementationKernel, SYSTEM_FOUNDATION_V3_TRUSTED_IMPLEMENTATION_SEEDS} from "../composeAssetImplementationKernel";
import {composeSystemBuilder} from "../composeSystemBuilder";
import {composeHeadlessSystemBuildPreparation} from "../headlessSystemBuildPreparation";
import {composeHeadlessSystemBuildExecution} from "../headlessSystemBuildExecution";

/** Original metadata, validator, Guided/Request builder, resolver, hasher,
 * materializer and artifact adapter. Only approval state and object backing are
 * controlled; this is not an installed host, actual public plan or model test. */
export async function guidedBuildFixture(t: TestContext, kind: "Desktop" | "Managed", storage: "Core" | "SQLite") {
  const f = await publicSystemDesignFixture(t, kind, storage), {workspaceId, organizationId, principalId} = f.scope;
  const page = (await f.repository.readRevision(workspaceId, f.record.systemId, f.record.currentRevisionId!))!.instances.find(i => i.definitionRef.id === "builtin.layout.page.single"); assert.ok(page);
  const proposal = await f.propose([
    {kind: "add", instanceId: "request.form", definitionId: "builtin.form.form", version: "3.0.0", parentInstanceId: String(page.instanceId), slotId: "content", order: 0, configuration: {title: "Equipment request"}},
    {kind: "add", instanceId: "request.page", definitionId: "builtin.form.field-group", version: "3.0.0", parentInstanceId: "request.form", slotId: "fields", order: 0, configuration: {title: "Request details"}},
    {kind: "add", instanceId: "request.reason", definitionId: "builtin.form.text-field", version: "3.0.0", parentInstanceId: "request.page", slotId: "fields", order: 0, configuration: {label: "Reason", required: true, minLength: 5}},
    {kind: "add", instanceId: "request.confirm", definitionId: "builtin.form.checkbox-field", version: "3.0.0", parentInstanceId: "request.page", slotId: "fields", order: 1, configuration: {label: "I confirm", required: true}},
  ]);
  assert.ok(proposal.submitted.ok); assert.ok((await proposal.decide({kind: "approve", mode: "whole-plan"}, "app-popup")).ok); assert.ok((await proposal.run())?.result.ok);
  const record = await f.repository.readRecord(workspaceId, f.record.systemId); assert.ok(record?.currentRevisionId);
  const saved = await f.repository.readRevision(workspaceId, record.systemId, record.currentRevisionId); assert.ok(saved);
  const definitionDocuments = kind === "Managed" ? f.platform : f.documents;
  const definitions = createLocalAssetDefinitionRepositoryAdapter({documents: definitionDocuments, rootDir: f.base.rootDirectory});
  const kernel = composeAssetImplementationKernel({documents: f.documents, definitions,
    trustedSeeds: SYSTEM_FOUNDATION_V3_TRUSTED_IMPLEMENTATION_SEEDS.filter(seed => saved.instances.some(i => i.definitionRef.id === seed.definitionRef.id))});
  await kernel.ensureTrustedBuiltIns();
  const profile = {id: kind === "Desktop" ? "local-desktop" : "campus-server", label: kind === "Desktop" ? "This computer" : "Server",
    deploymentProfile: kind === "Desktop" ? "local-desktop" as const : "campus-server" as const, availableCapabilities: [],
    permittedTrustLevels: ["system-trusted" as const], hostApiVersion: "1.0.0", toolchainProfile: "ai-system-builder/1.0.0"};
  const state = {current: true, allowed: true, source: true, rejectActual: false, failArtifacts: false, pauseArtifacts: false,
    resolves: 0, writes: 0, prepares: 0, policies: 0};
  const authority: HeadlessSystemLifecycleAuthority = {hostIncarnationId: f.host, clientId: f.registeredClientId,
    context: {organizationId, principalId, workspaceId}, isCurrent: () => state.current, stillAllowed: async () => state.current && state.allowed};
  function ownerPorts(owner: StructuredDocumentStore) {
    const documents = owner.forOrganization(organizationId), workspaces = createLocalWorkspaceRepository({documents, rootDirectory: f.base.rootDirectory}),
      authorization = composeDesktopWorkspaceAuthorization({documents: owner, localIdentity: f.identity}),
      access = new WorkspaceAssetAccessService({workspaceRepository: workspaces, workspaceAuthorization: authorization});
    const authorize = async (id: typeof workspaceId, scopes: readonly ("workspace:read" | "asset:read" | "asset:write" | "artifact:read" | "artifact:write" | "model:read")[]) => {
      const workspace = await workspaces.readWorkspace(id); assert.ok(workspace); await authorization.authorizeWorkspaceOperation({workspace, operation: "headless.systems.request-build", requiredScopes: scopes});
      return state.allowed;
    };
    return {documents, workspaces, access, authorize};
  }
  const query: HeadlessSystemBuildPreparationRequest = {version: HEADLESS_CONTRACT_VERSION, operation: "systems.prepare-build", input: {
    hostIncarnationId: f.host, workspaceId, systemId: record.systemId, baseRecordRevision: record.revision, baseRevisionId: saved.revisionId, idempotencyKey: randomUUID()}};
  async function prepare(owner: StructuredDocumentStore, request = query, current = () => state.current) {
    const p = ownerPorts(owner); return composeHeadlessSystemBuildPreparation({documents: p.documents,
      definitionDocuments: kind === "Managed" ? owner : p.documents, rootDirectory: f.base.rootDirectory, profile, workspaceAccess: p.access,
      buildAccess: {authorize: p.authorize}, resourceAccess: {async authorize() {assert.fail("No selected Model or resource in this form fixture.");}}})
      .execute(request, {...authority, isCurrent: current});
  }
  const prepared = await prepare(f.platform); assert.ok(prepared.ok, JSON.stringify(prepared));
  const parsed = readHeadlessSystemBuildPlanRequest({...prepared.value.proposal.request,
    input: {...prepared.value.proposal.request.input, profile: prepared.value.profile, requiredScopes: prepared.value.requiredScopes, summary: prepared.value.summary}}, f.host); assert.ok(parsed.ok);
  const effect: HeadlessSystemBuildAttemptEffect = {target: {scope: {...f.scope, registeredClientId: f.registeredClientId}, hostIncarnationId: f.host,
    fingerprint: createHash("sha256").update(JSON.stringify(parsed.request)).digest("hex")}, approvalRevision: 1, step: 1, request: parsed.request};
  const registry = composeInternalAssetRegistry({documents: f.documents, definitionDocuments, rootDirectory: f.base.rootDirectory});
  const systemBuilder = composeSystemBuilder({documents: f.documents, assetRegistryRead: registry.workspaceReadFacade,
    definitions: {async readExactDefinition(reference) {const detail = await registry.workspaceReadFacade.readDefinitionDetail(reference,
      {workspaceId, includeConfigurationSchema: true, includePorts: true, includeRequirements: true, includeMetadata: true}); return detail?.definition;}},
    generateSystemId: () => assert.fail("A build cannot create a new saved System."), now: () => "2026-12-02T18:00:00.000Z"});
  const objects = new Map<string, Uint8Array>(); let release!: () => void, reached!: () => void;
  const pause = new Promise<void>(resolve => {release = resolve;}), artifactReached = new Promise<void>(resolve => {reached = resolve;});
  const backing: ArtifactObjectStoragePort = {
    async storeArtifact(request, context) {
      assert.equal(context?.workspaceId, workspaceId);
      // Ambient access is forbidden inside an active owned transaction. Actual
      // build/artifact work must happen after the short metadata transaction.
      await f.platform.readDocument("qualification/outside-transaction", "probe");
      state.writes++; reached(); if (state.pauseArtifacts) await pause;
      if (state.failArtifacts) throw Error("PRIVATE artifact provider failure");
      const key = normalizeStorageArtifactKey(request.descriptor.key!), bytes = request.content;
      assert.ok(bytes instanceof Uint8Array); assert.equal(request.overwrite, false);
      if (objects.has(key)) return createStoreArtifactFailureResult({code: "conflict", message: "Already stored."});
      objects.set(key, bytes.slice()); return createStoreArtifactSuccessResult({...request.descriptor, key});
    },
    async retrieveArtifact<T>(request: Parameters<ArtifactObjectStoragePort["retrieveArtifact"]>[0], context?: Parameters<ArtifactObjectStoragePort["retrieveArtifact"]>[1]) {
      assert.equal(context?.workspaceId, workspaceId); const bytes = objects.get(request.key);
      return bytes ? createRetrieveArtifactSuccessResult({key: request.key}, bytes.slice() as T) : createRetrieveArtifactFailureResult<T>({code: "not-found", message: "Not found."});
    },
    async hasArtifact() {return assert.fail("Build does not need a broad object existence probe.");},
    async deleteArtifact() {return assert.fail("Build grants no deletion authority.");},
  };
  const artifacts = createSystemBuildArtifactAdapter(backing), build = {documents: f.documents, systemBuilder, guidedProfile: profile,
    resolver: {async resolve(request: Parameters<typeof kernel.useCases.resolve.execute>[0]) {
      state.resolves++; if (state.rejectActual) return {status: "blocked" as const, definitionRef: request.definitionRef, selectedFacets: [], diagnostics: []};
      return kernel.useCases.resolve.execute(request);
    }}, artifacts, hasher: createSha256SystemBuildHasher(), now: () => "2026-12-02T18:00:00.000Z"};
  const attempts = {documents: f.platform, async authorize(owner: StructuredDocumentStore, actual: HeadlessSystemBuildAttemptEffect) {
    assert.equal(owner.organizationId, undefined); assert.equal(owner.runInOwnedTransaction, undefined); state.policies++;
    if (!state.allowed || JSON.stringify(actual.target) !== JSON.stringify(effect.target) || actual.approvalRevision !== effect.approvalRevision || actual.step !== effect.step) return false;
    return ownerPorts(owner).authorize(workspaceId, actual.request.input.requiredScopes);
  }, async prepare(owner: StructuredDocumentStore, actual: HeadlessSystemBuildAttemptEffect, current: () => boolean) {
    assert.equal(owner.organizationId, undefined); assert.equal(owner.runInOwnedTransaction, undefined); state.prepares++;
    if (!state.source) return;
    const {profileDigest: _p, preparationDigest: _d, resources: _r, profile: _profile, requiredScopes: _s, summary: _summary, ...input} = actual.request.input;
    const result = await prepare(owner, {...query, input}, current); return result.ok ? result.value : undefined;
  }, now: () => 1000};
  const options = {attempts, build}, execution = composeHeadlessSystemBuildExecution(options), repository = createStructuredSystemBuildRepository(f.documents);
  return {...f, state, record, saved, profile, effect, objects, artifacts, build, attempts, options, execution, repository,
    artifactReached, release, async cleanup() {release(); await execution.waitForIdle();}};
}
