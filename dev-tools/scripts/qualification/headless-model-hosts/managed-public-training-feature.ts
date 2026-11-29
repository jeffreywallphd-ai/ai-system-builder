/** Prospective explicit Managed fixture. No automatic test discovery or model run. */
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {mkdir, realpath, writeFile} from "node:fs/promises";
import {createServer, type Server} from "node:https";
import {createServer as createTcpServer} from "node:net";
import path from "node:path";
import express from "express";
import selfsigned from "selfsigned";
import {Client} from "@modelcontextprotocol/client";
import {StdioClientTransport} from "@modelcontextprotocol/client/stdio";
import {composeServerHost} from "../../../../modules/hosts/server/composition/composeServerHost";
import {trainingPublicFixture} from "../../../../modules/hosts/shared/composition/tests/headless-model-training-public-fixture";
import {createLocalModelRegistryAdapter} from "../../../../modules/adapters/persistence/model";
import {createLocalApplicationSettingsAdapter} from "../../../../modules/adapters/persistence/settings";
import {AuthorizeOperationService, createOrganizationAuthorizationPolicy} from "../../../../modules/application/services/security";
import {createTenantPlacementConfig} from "../../../../modules/contracts/config";
import {HEADLESS_TRAINING_RESOURCE_SETTINGS as keys} from "../../../../modules/contracts/settings";
import {HEADLESS_PLAN_STEP_CLIENT_TIMEOUT_MS} from "../../../../modules/contracts/headless";
import {registerManagedHeadlessAgentRoutes} from "../../../../modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes";
import {createExpressSecurityMiddleware} from "../../../../modules/adapters/transport/api-express/security/createExpressSecurityMiddleware";
import {setExpressOrganizationContext} from "../../../../modules/adapters/transport/api-express/security/expressOrganizationContext";
import {PUBLIC_MODEL_HOST_CPU_LIMITS as limits, PUBLIC_MODEL_HOST_WORKER_ARGS, closePublicModelHostFixture, publicModelHostEnvironment, publicModelHostTemporaryParent,
  preparePublicModelHostObservation, readPinnedPublicModelHostInputs, requirePublicModelHostExecution, type PublicModelHostStage} from "./public-model-host-inputs";
import {exercisePublicTrainingWorkflow} from "./public-training-workflow";
import {createManagedTrainingPostgresFactory} from "./managed-training-postgres-fixture";

let stage: PublicModelHostStage = "admission", publicCode: string | undefined;
const facts = {originalShutdownConfirmed: false, freshFixtureRemoved: false, observations: 0, progressObservations: 0};

async function unusedPort() {
  const server = createTcpServer();
  await new Promise<void>((resolve, reject) => {server.once("error", reject); server.listen(0, "127.0.0.1", resolve);});
  const address = server.address(); assert.ok(address && typeof address !== "string");
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); return address.port;
}

async function main() {
  stage = "input-check";
  const selected = await readPinnedPublicModelHostInputs(process.env), previousFetch = globalThis.fetch;
  const persistence = createManagedTrainingPostgresFactory(path.resolve("."), process.env.ASB_HEADLESS_TRAINING_TEST_DATABASE ?? "");
  const previous = new Map<string, string | undefined>();
  const set = (key: string, value?: string) => {if (!previous.has(key)) previous.set(key, process.env[key]);
    if (value === undefined) delete process.env[key]; else process.env[key] = value;};
  const cleanup: (() => Promise<void>)[] = [];
  let client: Client | undefined, server: Server | undefined, retire: (() => void) | undefined, open = true;
  try {
    stage = "fixture";
    const parent = await publicModelHostTemporaryParent(process.env.LOCALAPPDATA); set("TEMP", parent); set("TMP", parent);
    // Real PostgreSQL/identity/artifact owners; no SQLite or publication shim.
    const f = await trainingPublicFixture(close => cleanup.push(close), true, true, persistence.open);
    globalThis.fetch = previousFetch;
    const runtimeEnvironment = publicModelHostEnvironment(process.env, f.folder, await unusedPort());
    for (const key of Object.keys(process.env)) if (!(key in runtimeEnvironment)) set(key);
    for (const [key, value] of Object.entries(runtimeEnvironment)) set(key, value);
    const cache = path.join(f.folder, "actual-model-cache"), modelPath = path.join(cache, "tiny");
    await mkdir(modelPath, {recursive: true});
    for (const [name, bytes] of selected.model.files) await writeFile(path.join(modelPath, name), bytes, {flag: "wx"});
    await createLocalModelRegistryAdapter({rootDirectory: f.folder, documents: f.organizationDocuments,
      filePath: path.join(f.folder, "unused-models.json"), discovery: {enabled: false}}).registerDownloadedModel({workspaceId: f.workspaceId,
        modelRecordId: "model.actual-public-tiny", provider: "unknown", modelId: "aisb-testing/tiny-qwen2-v1",
        displayName: "Generated Tiny qualification input", source: "local", artifactForm: "full-model", inferenceMode: "causal",
        taskTags: ["text-generation"], serializationFormat: "safetensors", localPath: modelPath});
    const documents = f.documents; assert.equal(typeof documents.publishWithStableReads, "function");
    const settings = createLocalApplicationSettingsAdapter({rootDirectory: f.folder, filePath: path.join(f.folder, "settings.json"), documents});
    for (const [key, value] of [[keys.memoryMiB, limits.processMemoryBytes / 1024 ** 2], [keys.modelCopyMiB, limits.modelCopyMiB],
      [keys.resultMiB, limits.resultMiB], [keys.durationMinutes, limits.maximumDurationSeconds / 60]] as const) await settings.updateValue({key, value});
    const placement = createTenantPlacementConfig({mode: "dedicated", organizationId: f.identity.organizationId});
    const authorize = new AuthorizeOperationService(createOrganizationAuthorizationPolicy({...f.repositories, tenantPlacement: placement}),
      {createEventId: randomUUID, now: () => new Date().toISOString()});
    const clientId = randomUUID(), token = "synthetic-managed-model-" + randomUUID();
    stage = "root";
    const host = composeServerHost({env: {...runtimeEnvironment, NODE_ENV: "test", PYTHON_RUNTIME_COMMAND: selected.python,
      PYTHON_RUNTIME_ARGS: PUBLIC_MODEL_HOST_WORKER_ARGS.join(" "), PYTHON_RUNTIME_WORKER_DIR: await realpath(path.resolve("modules/adapters/runtime/python/worker"))},
      persistence: {documents, organizationDocuments: f.organizationDocuments}, organizationContextProvider: {getCurrentOrganizationContext: () => f.identity},
      organizationAuthorizer: authorize, managedSavedState: {authorize, listActiveSystems: async () => []},
      managedHeadlessAgent: {placement, planReviewClientId: clientId, browserObservationAuthorizer: authorize},
      pythonRuntimeEnvironmentPreparer: async () => {throw Error("The fixed installed-only fixture must not install dependencies.");},
      settings: {localSettingsFilePath: path.join(f.folder, "settings.json")},
      artifactRepo: {providerCredentialRootDirectory: path.join(f.folder, "credentials"), huggingFaceTokenConfigFilePath: path.join(f.folder, "unused-token.json"),
        huggingFaceFetchImplementation: async () => {throw Error("This fixed fixture cannot contact a supplier.");}}, logSink() {}});
    f.attachHost({async shutdownBackgroundTasks() {
      open = false; retire?.(); const errors: unknown[] = [];
      if (server) {server.closeAllConnections(); try {await new Promise<void>((resolve, reject) => server!.close(error => error ? reject(error) : resolve()));} catch (error) {errors.push(error);}}
      try {await host.shutdownBackgroundTasks();} catch (error) {errors.push(error);}
      try {await host.closeRuntimeDatabases();} catch (error) {errors.push(error);}
      if (errors.length) throw new AggregateError(errors, "Original Managed fixture shutdown is unconfirmed.");
      facts.originalShutdownConfirmed = true;
    }});
    host.registerApi({app: {get() {}, post() {}, patch() {}, delete() {}}, storageRootDirectory: f.folder, runtimeRootDirectory: path.join(f.folder, "runtime")});
    await host.waitForAssetFoundation();
    const owner = host.getManagedHeadlessAgent(); assert.ok(owner?.planReview?.runStep);
    const registration = {...f.identity, registeredClientId: clientId, purpose: "plan-review" as const, isCurrent: () => open};
    const app = express(); app.enable("case sensitive routing");
    app.use(createExpressSecurityMiddleware({mode: "oidc-bearer", authRequired: true, httpsRequired: false, async verifyToken({token: supplied}) {
      if (supplied !== token) throw Error("Synthetic credential is invalid.");
      return {authenticated: true, authMethod: "oidc-bearer", oidcAccessTokenClientId: "synthetic-model-plan",
        principal: {kind: "user", principalId: f.identity.principalId, roles: [], scopes: []}};
    }}));
    app.use((request, _response, next) => {setExpressOrganizationContext(request, f.identity); next();});
    retire = registerManagedHeadlessAgentRoutes(app, () => ({hostIncarnationId: owner.hostIncarnationId,
      identify: input => open && input.auth?.authenticated === true && input.auth.authMethod === "oidc-bearer"
        && input.auth.oidcAccessTokenClientId === "synthetic-model-plan" && input.auth.principal?.principalId === f.identity.principalId
        && input.organizationHeader === f.identity.organizationId && input.organization?.organizationId === f.identity.organizationId ? registration : undefined,
      isCurrent: () => open, read: owner.read, author: async () => ({ok: false, code: "headless.forbidden"}),
      planReview: owner.planReview, planStep: owner.planReview!.runStep, allowModelTraining: true, allowModelTrainingSave: true}));
    const certificate = await selfsigned.generate([{name: "commonName", value: "127.0.0.1"}], {keySize: 2048,
      extensions: [{name: "subjectAltName", altNames: [{type: 7, ip: "127.0.0.1"}]}]});
    const ca = path.join(f.folder, "fixture-ca.pem"); await writeFile(ca, certificate.cert, {flag: "wx"});
    server = createServer({key: certificate.private, cert: certificate.cert, minVersion: "TLSv1.3"}, app);
    await new Promise<void>((resolve, reject) => {server!.once("error", reject); server!.listen(0, "127.0.0.1", resolve);});
    const address = server.address(); assert.ok(address && typeof address !== "string");
    stage = "pair";
    client = new Client({name: "bounded-managed-public-model-qualification", version: "1"});
    await client.connect(new StdioClientTransport({command: process.execPath, cwd: process.cwd(), stderr: "ignore",
      args: ["--import", "tsx", path.resolve("modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts")],
      env: {AISB_HEADLESS_MODE: "managed", AISB_HEADLESS_ENABLE_PLAN_REVIEW: "1", AISB_HEADLESS_MANAGED_ORIGIN: `https://127.0.0.1:${address.port}`,
        AISB_HEADLESS_MANAGED_CREDENTIAL: token, AISB_HEADLESS_MANAGED_ORGANIZATION_ID: f.identity.organizationId,
        AISB_HEADLESS_MANAGED_WORKSPACE_ID: f.workspaceId, NODE_EXTRA_CA_CERTS: ca, NODE_OPTIONS: process.env.NODE_OPTIONS ?? "", TSX_DISABLE_CACHE: "1"}}), {timeout: 10_000});
    const consent = host.getManagedBrowserConsent(); assert.ok(consent?.planApproval);
    const binding = {sameCredential(value: unknown) {return value === binding;}};
    const browser = {...f.identity, purpose: "browser" as const, registeredClientId: randomUUID(), credentialBinding: binding, isCurrent: () => open};
    const registered = await consent.register(browser, f.workspaceId, () => open); assert.ok(registered?.target && registered.proof);
    const tab = {identity: browser, target: registered.target, proof: registered.proof};
    const call = async (name: string, input: Record<string, unknown>) => {
      const response = await client!.callTool({name, arguments: input}, {timeout: name === "aisb_run_approved_build_step" ? HEADLESS_PLAN_STEP_CLIENT_TIMEOUT_MS : 10_000});
      const block = response.content?.[0]; assert.ok(block?.type === "text" && typeof block.text === "string" && block.text.length <= 128 * 1024);
      const result = JSON.parse(block.text);
      if (result.ok !== true && typeof result.code === "string" && /^headless\.[a-z-]{1,64}$/.test(result.code)) publicCode = result.code;
      assert.equal(result.ok, true, "An original Managed Model operation did not succeed."); return result.value;
    };
    await exercisePublicTrainingWorkflow({call, facts, workspaceId: f.workspaceId, modelRecordId: "model.actual-public-tiny",
      dataset: {datasetId: f.dataset.datasetId, versionId: f.dataset.versionId, versionDigest: f.dataset.versionDigest}, phase(value) {stage = value;},
      async approve(fingerprint) {
        const selection = {workspaceId: f.workspaceId, registeredClientId: clientId, fingerprint};
        const opened = await consent.planApproval!(tab, {operation: "open", document: tab.target, selection}, () => open, "app-popup");
        assert.ok(opened && opened.canPublish() && opened.value && typeof opened.value === "object" && "viewId" in opened.value);
        if (opened.publishIfCurrent) assert.equal(await opened.publishIfCurrent(() => true), true);
        const decision = await consent.planApproval!(tab, {operation: "decide", document: tab.target,
          decision: {selection, viewId: opened.value.viewId, expectedRevision: 1, decision: {kind: "approve", mode: "whole-plan"}}}, () => open, "app-popup");
        assert.ok(decision && decision.canPublish());
        if (decision.publishIfCurrent) assert.equal(await decision.publishIfCurrent(() => true), true);
      }});
    await readPinnedPublicModelHostInputs(process.env); assert.equal(f.reads(), 0); stage = "shutdown";
  } finally {
    try {await client?.close();} finally {
      try {facts.freshFixtureRemoved = await closePublicModelHostFixture(cleanup);} finally {
        globalThis.fetch = previousFetch;
        for (const [key, value] of previous) {if (value === undefined) delete process.env[key]; else process.env[key] = value;}
      }
    }
  }
  assert.ok(facts.originalShutdownConfirmed && facts.freshFixtureRemoved);
  assert.deepEqual(persistence.inspect(), {phase: "closed", stage: "closed", openOwners: 0, databaseRemoved: true, roleRemoved: true}); stage = "complete";
}

export async function runManagedPublicTrainingFeature() {
  requirePublicModelHostExecution(process.env, process.argv);
  const record = await preparePublicModelHostObservation(path.resolve("."));
  let errorKind: "Error" | "AssertionError" | "TypeError" | "RangeError" | null = null;
  try {await main();} catch (error) {errorKind = error instanceof Error && ["AssertionError", "TypeError", "RangeError"].includes(error.name)
    ? error.name as "AssertionError" | "TypeError" | "RangeError" : "Error";}
  const observation = {schema_version: "public-model-host-observation-v1", status: errorKind ? "failed" : "passed", stage,
    ...facts, errorKind, publicCode: publicCode ?? null, modelQualityTested: false};
  await record(observation); process.stdout.write(JSON.stringify(observation) + "\n"); if (errorKind) process.exitCode = 1;
  return {recordId: record.recordId, observation};
}
if (require.main === module) void runManagedPublicTrainingFeature().catch(() => {process.stderr.write(JSON.stringify({status: "unconfirmed", stage, modelQualityTested: false}) + "\n"); process.exitCode = 1;});
