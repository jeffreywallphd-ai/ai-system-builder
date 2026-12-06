import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import {lstat, mkdtemp, realpath, rm} from "node:fs/promises";
import {request} from "node:https";
import {once} from "node:events";
import {tmpdir} from "node:os";
import path from "node:path";
import type {TestContext} from "node:test";
import express from "express";
import {systemDesignPlanFixture} from "../../../../adapters/persistence/system-builder/tests/headless-system-design-plan.fixture";
import {createStructuredOrganizationRepositories} from "../../../../adapters/persistence/organization";
import {createLocalWorkspaceRepository, createLocalWorkspaceSystemPackActivationRepository} from "../../../../adapters/persistence/workspace";
import {createSystemFoundationWorkspaceActivation} from "../../../../application/use-cases/workspace/workspace-system-pack-activation-policy";
import {composeInternalAssetRegistry} from "../composeInternalAssetRegistry";
import {composeAssetImplementationKernel} from "../composeAssetImplementationKernel";
import {composeSystemBuilder} from "../composeSystemBuilder";
import {composeSystemBuild} from "../composeSystemBuild";
import {ApproveSystemReleaseUseCase} from "../../../../application/use-cases/system-build/system-build-use-cases";
import {createAssetImplementationArtifactAdapter} from "../../../../adapters/storage/asset-implementation";
import {createSha256SystemBuildHasher} from "../../../../adapters/storage/system-build";
import {createTenantPlacementConfig} from "../../../../contracts/config";
import {composeDesktopWorkspaceAuthorization} from "../../../desktop/composition/composeDesktopWorkspaceAuthorization";
import type {StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {composeDesktopHost} from "../../../desktop/composition/composeDesktopHost";
import {composeServerHost} from "../../../server/composition/composeServerHost";
import {createLocalSqliteSystemRuntimeDatabaseAdapter} from "../../../../adapters/persistence/system-runtime";
import {AuthorizeOperationService, createOrganizationAuthorizationPolicy} from "../../../../application/services/security";
import {createFilesystemArtifactObjectStorageAdapter} from "../../../../adapters/storage/filesystem";
import {createDesktopPinnedLoopbackAgent} from "../../../../adapters/transport/headless-loopback";
import {registerManagedHeadlessAgentRoutes} from "../../../../adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes";
import {setExpressAuthContext} from "../../../../adapters/transport/api-express/security/expressAuthContext";
import {setExpressOrganizationContext} from "../../../../adapters/transport/api-express/security/expressOrganizationContext";
import {MANAGED_HEADLESS_AGENT_PATHS} from "../../../../adapters/transport/api-express/security/apiRouteSecurityPolicy";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_SYSTEM_OPERATION_SCOPES, HEADLESS_PLAN_REVIEW_PATH,
  HEADLESS_PLAN_STEP_PATH, parseHeadlessBuildPlanProposal, type HeadlessHostIncarnationId,
  type HeadlessPlanReviewDecisionChoice} from "../../../../contracts/headless";
import type {SystemPublishedLifecycleAction} from "../../../../contracts/system-deployment";
import {normalizeSystemBuildId} from "../../../../contracts/system-build";
import {createStructuredSystemDeploymentRepository} from "../../../../adapters/persistence/system-deployment";
import {createSystemBuildArtifactAdapter} from "../../../../adapters/storage/system-build";
import {WorkspaceAssetAccessService} from "../../../../application/services/asset/workspace-asset-access.service";

/** Real production Roots, original secured multi-component release, metadata and
 * file artifacts and original SQLite runtime databases. Managed stable
 * publication and its injected SQLite profile remain controlled;
 * Electron windows and installed PostgreSQL are separate owning tasks. */
export async function productionOperationRootFixture(t: TestContext, kind: "Desktop" | "Managed", storage: "Core" | "SQLite",
  options: {deniedOperation?: "system-window.evidence.read"} = {}) {
  assert.ok(options.deniedOperation === undefined || kind === "Managed");
  let shutdown: (() => Promise<void>) | undefined, closeTransport: (() => Promise<void>) | undefined,
    removeFolder: (() => Promise<void>) | undefined, cleaned = false;
  async function cleanup() {
    if (cleaned) return;
    const errors: unknown[] = [];
    for (const stop of [closeTransport, shutdown]) try {await stop?.();} catch (error) {errors.push(error);}
    if (errors.length) throw new AggregateError(errors, "Controlled Root shutdown must finish before fixture deletion.");
    await removeFolder?.(); cleaned = true;
  }
  // Register before the metadata fixture so Root shutdown precedes DB closure.
  t.after(cleanup);
  const base = await systemDesignPlanFixture(t, storage);
  const parent = await realpath(tmpdir()), folder = await realpath(await mkdtemp(path.join(parent, "system-operation-root-"))),
    identity = await lstat(folder, {bigint: true}), counters = {windows: 0, databaseProvision: 0, databaseRetain: 0, databaseClosed: false};
  removeFolder = async () => {
    const current = await lstat(folder, {bigint: true}); assert.equal(path.dirname(folder), parent); assert.equal(await realpath(folder), folder);
    assert.ok(path.basename(folder).startsWith("system-operation-root-") && current.isDirectory() && !current.isSymbolicLink());
    assert.equal(current.dev, identity.dev); assert.equal(current.ino, identity.ino); await rm(folder, {recursive: true});
  };
  const at = () => new Date().toISOString(), platform: StructuredDocumentStore = kind === "Managed" ? {...base.platform,
    async publishWithStableReads(check, publish) {return base.platform.runInOwnedTransaction!(async owner => await check(owner) && publish(), () => {});}} : base.platform;
  const identityProfile = {organizationId: base.scope.organizationId, principalId: base.scope.principalId,
    principalDisplayName: "Synthetic Root owner", createdAt: at(), updatedAt: at()}, documents = platform.forOrganization(identityProfile.organizationId),
    repositories = createStructuredOrganizationRepositories(platform), contexts = {getCurrentOrganizationContext: () => identityProfile};
  await repositories.organizations.saveOrganization({organizationId: identityProfile.organizationId, displayName: "Synthetic Root", status: "active", createdAt: at(), updatedAt: at()});
  await repositories.memberships.saveMembership({...identityProfile, role: "owner", status: "active"});
  const workspaces = createLocalWorkspaceRepository({documents, rootDirectory: folder});
  await workspaces.saveWorkspace({workspaceId: base.scope.workspaceId, organizationId: identityProfile.organizationId, displayName: "Synthetic Root workspace",
    status: "active", createdAt: at(), updatedAt: at()});
  await createLocalWorkspaceSystemPackActivationRepository({documents, rootDirectory: folder}).saveWorkspaceSystemPackActivation(
    createSystemFoundationWorkspaceActivation(base.scope.workspaceId, at(), undefined, "3.0.0"));
  const authorization = composeDesktopWorkspaceAuthorization({documents: platform, localIdentity: identityProfile}),
    objects = createFilesystemArtifactObjectStorageAdapter({rootDirectory: folder, host: kind === "Desktop" ? "desktop" : "server",
      ...(kind === "Managed" ? {organizationContextProvider: contexts} : {})}),
    registry = composeInternalAssetRegistry({documents, rootDirectory: folder, definitionDocuments: kind === "Managed" ? platform : documents});
  const installs = await registry.installSystemFoundationPack.installAll({allowSystemDefinitionRefresh: true});
  assert.ok(installs.every(result => result.status !== "failed"), JSON.stringify(installs.map(result => ({status: result.status, version: result.packVersion}))));
  const kernel = composeAssetImplementationKernel({documents, definitions: registry.assetKernel.repositories.definitionRepository,
    artifacts: createAssetImplementationArtifactAdapter(objects), now: at}); await kernel.ensureTrustedBuiltIns();
  const systemBuilder = composeSystemBuilder({documents, assetRegistryRead: registry.workspaceReadFacade,
    definitions: {async readExactDefinition(reference) {return (await registry.workspaceReadFacade.readDefinitionDetail(reference,
      {workspaceId: base.scope.workspaceId, includeConfigurationSchema: true, includePorts: true, includeRequirements: true, includeMetadata: true}))?.definition;}},
    generateSystemId: () => "system.production-root-intake", now: at});
  const created = await systemBuilder.useCases.createFromTemplate.execute({workspaceId: base.scope.workspaceId, templateId: "reference.secured-data-entry@1.0.0",
    name: "Synthetic production Root intake", actorId: base.scope.principalId}); assert.ok(created.ok); assert.ok(created.value.currentRevisionId);
  const artifacts = createSystemBuildArtifactAdapter(objects), hasher = createSha256SystemBuildHasher(),
    profile = {id: kind === "Desktop" ? "local-desktop" : "campus-server", label: "Synthetic Root",
      deploymentProfile: kind === "Desktop" ? "local-desktop" as const : "campus-server" as const, availableCapabilities: [],
      permittedTrustLevels: ["system-trusted" as const], hostApiVersion: "1.0.0", toolchainProfile: "ai-system-builder/1.0.0"},
    build = composeSystemBuild({documents, systemBuilder, resolver: {resolve: query => kernel.useCases.resolve.execute(query)}, artifacts, hasher,
      guidedProfile: profile, now: at});
  const built = await build.useCases.request.execute({workspaceId: base.scope.workspaceId, systemId: created.value.systemId,
    systemRevisionId: created.value.currentRevisionId, buildId: normalizeSystemBuildId("build.production-root-intake"), deploymentProfile: profile.deploymentProfile,
    availableCapabilities: [], permittedTrustLevels: ["system-trusted"], hostApiVersion: "1.0.0", toolchainProfile: profile.toolchainProfile, actorId: base.scope.principalId});
  assert.ok(built.ok && built.value.status === "succeeded" && built.value.lockDigest, JSON.stringify(built));
  const published = await new ApproveSystemReleaseUseCase(build.repository, artifacts, hasher).execute({workspaceId: base.scope.workspaceId,
    buildId: built.value.buildId, expectedLockDigest: built.value.lockDigest, actorId: base.scope.principalId}); assert.ok(published.ok, JSON.stringify(published));
  const f = {platform, documents, scope: base.scope, identity: identityProfile, repositories, contexts, workspaces, authorization,
    release: published.value, artifacts, buildRecord: built.value, systemBuilder,
    placement: createTenantPlacementConfig({mode: "dedicated", organizationId: identityProfile.organizationId})};
  const database = createLocalSqliteSystemRuntimeDatabaseAdapter({dataRootDirectory: folder}), runtimeDatabases = {...database,
    async provision(...args: Parameters<typeof database.provision>) {counters.databaseProvision++; return database.provision(...args);},
    async retain(...args: Parameters<typeof database.retain>) {counters.databaseRetain++; return database.retain(...args);},
    async closeAll() {await database.closeAll(); counters.databaseClosed = true;}};
  const state = {live: true}; let hostIncarnationId: HeadlessHostIncarnationId, registeredClientId: string;
  let windowHost: {kind: "Desktop"; host: ReturnType<typeof composeDesktopHost>} | {kind: "Managed"; host: ReturnType<typeof composeServerHost>};
  let post: (route: string, body: unknown) => Promise<any>;
  let withdraw: () => Promise<void>;
  let decide: (fingerprint: string, revision: number, choice: HeadlessPlanReviewDecisionChoice, channel: "app-popup" | "authenticated-chat") => Promise<void>;
  if (kind === "Desktop") {
    const host = composeDesktopHost({persistence: {documents: f.platform, organizationDocuments: f.documents}, localIdentity: f.identity,
      runtimeDataRootDirectory: folder, runtimeDatabases, artifactRepo: {huggingFaceTokenConfigFilePath: path.join(folder, "unused-token.json")},
      settings: {localSettingsFilePath: path.join(folder, "settings.json")}, logSink() {}});
    windowHost = {kind: "Desktop", host};
    shutdown = async () => {state.live = false; await host.shutdownBackgroundTasks(); await host.systemRuntimeDatabases?.closeAll();};
    host.registerDesktopIpc({ipcMain: {handle() {}}, senderTrust: {isTrustedSender: () => true}, storageRootDirectory: folder,
      runtimeRootDirectory: path.join(folder, "runtime"), systemRuntimeWindows: {
        async open() {counters.windows++; assert.fail("Headless action cannot open a window.");},
        async close() {counters.windows++; assert.fail("Headless action cannot close a window.");}}});
    const connection = host.getHeadlessConnection(); assert.ok(connection);
    const pairing = await connection.beginPairing(f.scope.workspaceId, () => state.live, "plan-review"); assert.equal(pairing.status, "ready");
    if (pairing.status !== "ready") throw Error("Controlled pairing unavailable.");
    const endpoint = pairing.endpoint, agent = createDesktopPinnedLoopbackAgent(endpoint, pairing.fingerprint); closeTransport = async () => {agent.destroy();};
    function send(route: string, body: unknown, credential?: string): Promise<any> {
      const payload = JSON.stringify(body); return new Promise((resolve, reject) => {
        const call = request(new URL(route, endpoint), {method: "POST", agent, headers: {"content-type": "application/json",
          "content-length": Buffer.byteLength(payload), ...(credential ? {authorization: `Bearer ${credential}`} : {})}}, response => {
          let text = ""; response.setEncoding("utf8"); response.on("data", part => {text += part;});
          response.on("end", () => {try {resolve(JSON.parse(text));} catch (error) {reject(error);}});
        }); call.on("error", reject); call.end(payload);
      });
    }
    const paired = await send("/aisb-headless/v1/pair", {pairingCode: pairing.pairingCode}); assert.ok(paired.ok);
    registeredClientId = paired.value.registeredClientId; post = (route, body) => send(route, body, paired.value.credential);
    withdraw = async () => {assert.equal(await connection.revoke(registeredClientId), true); state.live = false;};
    const described = await post("/aisb-headless/v1/read", {version, operation: "host.describe", input: {}}); assert.ok(described.ok);
    hostIncarnationId = described.value.hostIncarnationId;
    decide = async (fingerprint, revision, choice, channel) => {
      const approvals = host.getHeadlessPlanApprovals(); assert.ok(approvals);
      const selection = {workspaceId: f.scope.workspaceId, registeredClientId, fingerprint}, context = {channel, isCurrent: () => state.live};
      const opened = await approvals.open(selection, context); assert.ok(opened.ok, JSON.stringify(opened));
      const result = await approvals.decide(selection, {fingerprint, expectedRevision: revision, decision: choice}, context); assert.ok(result.ok, JSON.stringify(result));
    };
  } else {
    const originalPolicy = createOrganizationAuthorizationPolicy({...f.repositories, tenantPlacement: f.placement});
    const authorize = new AuthorizeOperationService(options.deniedOperation ? {async authorize(request) {
      return request.operation === options.deniedOperation ? {allowed: false} : originalPolicy.authorize(request);
    }} : originalPolicy,
      {now: () => new Date().toISOString(), createEventId: randomUUID});
    registeredClientId = randomUUID();
    const host = composeServerHost({env: {NODE_ENV: "test"}, persistence: {documents: f.platform, organizationDocuments: f.documents},
      organizationContextProvider: f.contexts, organizationAuthorizer: authorize, managedSavedState: {authorize, listActiveSystems: async () => []},
      managedHeadlessAgent: {placement: f.placement, planReviewClientId: registeredClientId, browserObservationAuthorizer: authorize},
      runtimeDatabases,
      pythonRuntimeEnvironmentPreparer: async () => assert.fail("Lifecycle action cannot prepare a model runtime."),
      artifactRepo: {providerCredentialRootDirectory: path.join(folder, "credentials"), huggingFaceTokenConfigFilePath: path.join(folder, "unused-token.json")},
      settings: {localSettingsFilePath: path.join(folder, "settings.json")}, logSink() {}});
    windowHost = {kind: "Managed", host};
    shutdown = async () => {state.live = false; await host.shutdownBackgroundTasks(); await runtimeDatabases.closeAll();};
    const app = express(); app.use((req, _res, next) => {
      if (req.headers.authorization === "Bearer synthetic-operation-root") {
        setExpressAuthContext(req, {authenticated: true, authMethod: "bearer-token", principal: {principalId: f.identity.principalId,
          kind: "service", roles: [], scopes: [...HEADLESS_SYSTEM_OPERATION_SCOPES]}}); setExpressOrganizationContext(req, f.identity);
      } next();
    });
    host.registerApi({app, storageRootDirectory: folder, runtimeRootDirectory: path.join(folder, "runtime")}); await host.waitForAssetFoundation();
    const agent = host.getManagedHeadlessAgent(); assert.ok(agent?.planReview); assert.equal(agent.planReview.allowSystemOperations, true);
    hostIncarnationId = agent.hostIncarnationId;
    const registration = {...f.identity, registeredClientId, purpose: "plan-review" as const, isCurrent: () => state.live};
    withdraw = async () => {state.live = false;};
    const retire = registerManagedHeadlessAgentRoutes(app, () => ({hostIncarnationId, isCurrent: () => state.live,
      identify: ({auth, organization, organizationHeader}) => auth?.authenticated && organization?.organizationId === f.identity.organizationId &&
        organizationHeader === f.identity.organizationId ? registration : undefined,
      read: agent.read, author: async () => ({ok: false, code: "headless.forbidden"}), planReview: agent.planReview, allowSystemOperations: agent.planReview!.allowSystemOperations,
      planStep: (request, client, current) => agent.planReview!.runStep!(request, client, current)}));
    const server = app.listen(0, "127.0.0.1"); await once(server, "listening"); const address = server.address(); assert.ok(address && typeof address !== "string");
    closeTransport = async () => {retire(); server.closeAllConnections(); await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));};
    post = async (route, body) => {
      const mapped = route === HEADLESS_PLAN_REVIEW_PATH ? MANAGED_HEADLESS_AGENT_PATHS["plan-review"] :
        route === HEADLESS_PLAN_STEP_PATH ? MANAGED_HEADLESS_AGENT_PATHS["plan-step"] :
          route === "/aisb-headless/v1/read" ? MANAGED_HEADLESS_AGENT_PATHS.read : undefined;
      assert.ok(mapped);
      const response = await fetch(`http://127.0.0.1:${address.port}${mapped}`, {method: "POST", headers: {"content-type": "application/json",
        "x-organization-id": f.identity.organizationId, authorization: "Bearer synthetic-operation-root"}, body: JSON.stringify(body)});
      assert.notEqual(response.status, 404, "Controlled original Managed route must exist."); return response.json();
    };
    const consent = host.getManagedBrowserConsent(); assert.ok(consent?.planApproval);
    const binding = {sameCredential(value: unknown) {return value === binding;}}, browser = {...f.identity, purpose: "browser" as const,
      registeredClientId: randomUUID(), credentialBinding: binding, isCurrent: () => state.live};
    const document = await consent.register(browser, f.scope.workspaceId, () => state.live); assert.ok(document?.target && document.proof);
    const tab = {target: document.target, proof: document.proof, identity: browser};
    decide = async (fingerprint, revision, choice, channel) => {
      const selection = {workspaceId: f.scope.workspaceId, registeredClientId, fingerprint};
      const opened = await consent.planApproval!(tab, {operation: "open", document: tab.target, selection}, () => state.live, channel);
      assert.ok(opened?.value && typeof opened.value === "object" && "viewId" in opened.value, JSON.stringify(opened));
      assert.ok(opened.canPublish()); assert.equal(await opened.publishIfCurrent?.(() => true), true);
      const result = await consent.planApproval!(tab, {operation: "decide", document: tab.target, decision: {selection, viewId: opened.value.viewId,
        expectedRevision: revision, decision: choice}}, () => state.live, channel);
      assert.ok(result); assert.ok(result.canPublish()); assert.equal(await result.publishIfCurrent?.(() => true), true);
    };
  }
  const read = (operation: string, input: object) => post("/aisb-headless/v1/read", {version, operation,
    input: {hostIncarnationId, workspaceId: f.scope.workspaceId, ...input}});
  async function review(action: SystemPublishedLifecycleAction) {
    const observed = await read("systems.read-lifecycle", {releaseId: f.release.releaseId}); assert.ok(observed.ok, JSON.stringify(observed));
    const prepared = await read("systems.prepare-operation", {releaseId: f.release.releaseId, action, expectedRevision: observed.value.revision,
      idempotencyKey: randomUUID()}); assert.ok(prepared.ok, JSON.stringify(prepared));
    const request = prepared.value.proposal.request, {hostIncarnationId: _host, workspaceId: _workspace, ...input} = request.input,
      proposal = {hostIncarnationId, workspaceId: f.scope.workspaceId, steps: [{operation: request.operation, ...input}]},
      parsed = parseHeadlessBuildPlanProposal(proposal, hostIncarnationId, {allowLocalFileSave: false, allowSystemOperations: true}); assert.ok(parsed.ok);
    const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex"), target = {hostIncarnationId, workspaceId: f.scope.workspaceId, fingerprint};
    const status = () => post(HEADLESS_PLAN_REVIEW_PATH, {version, operation: "plan.status", input: target});
    return {prepared, proposal, fingerprint, status,
      submit: () => post(HEADLESS_PLAN_REVIEW_PATH, {version, operation: "plan.submit", input: {...proposal, fingerprint}}),
      async decide(choice: HeadlessPlanReviewDecisionChoice, channel: "app-popup" | "authenticated-chat") {const current = await status(); assert.ok(current.ok); await decide(fingerprint, current.value.revision, choice, channel);},
      async run(revision?: number) {
        if (revision === undefined) {const current = await status(); assert.ok(current.ok); revision = current.value.revision;}
        return post(HEADLESS_PLAN_STEP_PATH, {version, operation: "plan.run-step", input: {...target, approvalRevision: revision, step: 1}});}};
  }
  async function diagnostics() {
    const deployments = await createStructuredSystemDeploymentRepository(f.documents).listDeployments(f.scope.organizationId, f.scope.workspaceId, f.release.releaseId);
    const results = await f.documents.listDocuments("headless/system-operations/original-results");
    return {deployments: deployments.map(value => ({status: value.status, compatibility: value.compatibility.diagnostics.map(item => item.code),
      health: value.health.diagnostics.map(item => item.code)})), calls: results.map(row => (row.value as {calls?: unknown}).calls)};
  }
  return {...f, folder, counters, windowHost, read, review, withdraw, diagnostics, cleanup};
}
