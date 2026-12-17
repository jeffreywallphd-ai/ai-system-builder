// @vitest-environment node
import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import path from "node:path";
import {readFile, readdir, writeFile} from "node:fs/promises";
import {afterEach, it, vi} from "vitest";
import {once} from "node:events";
import express from "express";
import {createServer as createHttpsServer} from "node:https";
import selfsigned from "selfsigned";
import {Client} from "@modelcontextprotocol/client";
import {StdioClientTransport} from "@modelcontextprotocol/client/stdio";
import {composeServerHost} from "../composeServerHost";
import {trainingPublicFixture} from "../../../shared/composition/tests/headless-model-training-public-fixture";
import {HEADLESS_CONTRACT_VERSION as version, parseHeadlessBuildPlanProposal, readHeadlessPlanReviewAgentRequest} from "../../../../contracts/headless";
import {HEADLESS_TRAINING_RESOURCE_SETTINGS as keys} from "../../../../contracts/settings";
import {TaskType} from "../../../../contracts/runtime";
import {createTenantPlacementConfig} from "../../../../contracts/config";
import {AuthorizeOperationService, createOrganizationAuthorizationPolicy} from "../../../../application/services/security";
import {createLocalApplicationSettingsAdapter} from "../../../../adapters/persistence/settings";
import {registerManagedHeadlessAgentRoutes} from "../../../../adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes";
import {createExpressSecurityMiddleware} from "../../../../adapters/transport/api-express/security/createExpressSecurityMiddleware";
import {MANAGED_HEADLESS_AGENT_PATHS} from "../../../../adapters/transport/api-express/security/apiRouteSecurityPolicy";
import type {ApprovedLocalModelTrainingPort, ApprovedLocalTrainingStagedInput} from "../../../../application/ports/model";
import type {OriginalBoundedLocalTrainingConfiguration} from "../../../../adapters/runtime/python";
const runtime = vi.hoisted(() => ({foundation: vi.fn()}));
const startup = vi.hoisted(() => ({resource: undefined as Promise<void> | undefined,
  foundation: undefined as Promise<void> | undefined, entered: 0}));
vi.mock("../../../shared/composition/composeHeadlessTrainingResources", async original => {
  const module = await original<typeof import("../../../shared/composition/composeHeadlessTrainingResources")>();
  return {...module, composeHeadlessTrainingResources(...args: Parameters<typeof module.composeHeadlessTrainingResources>) {
    const read = module.composeHeadlessTrainingResources(...args);
    return async () => {const gate = startup.resource; if (gate) await gate; return read();};
  }};
});
vi.mock("../../../shared/composition/composeInternalAssetRegistry", async original => {
  const module = await original<typeof import("../../../shared/composition/composeInternalAssetRegistry")>();
  return {...module, composeInternalAssetRegistry(...args: Parameters<typeof module.composeInternalAssetRegistry>) {
    const root = module.composeInternalAssetRegistry(...args);
    const install = root.installSystemFoundationPack.installAll.bind(root.installSystemFoundationPack);
    return {...root, installSystemFoundationPack: {...root.installSystemFoundationPack,
      installAll(...input: Parameters<typeof install>) {
        const gate = startup.foundation;
        if (!gate) return install(...input);
        startup.entered++; return gate.then(() => install(...input));
      }}};
  }};
});

vi.mock("../../../../adapters/runtime/python", async original => ({
  ...await original<typeof import("../../../../adapters/runtime/python")>(), createPythonRuntimeAdapterFoundation: runtime.foundation,
}));
afterEach(() => {vi.clearAllMocks(); vi.unstubAllEnvs(); startup.resource = startup.foundation = undefined; startup.entered = 0;});

it("production Managed Root and authenticated routes execute original training, review files and separately save a Model", async () => {
  const transportFetch = globalThis.fetch;
  const transportCleanup: (() => Promise<void>)[] = [];
  const f = await trainingPublicFixture(cleanup => afterEach(async () => {
    for (const close of transportCleanup.reverse()) await close();
    await cleanup();
  }), true, true);
  const counters = {starts: 0, prepares: 0, settles: 0, verifies: 0, cancels: 0};
  let status: "running" | "succeeded" | "cancelled" = "running";
  let staged: ApprovedLocalTrainingStagedInput | undefined;
  const contents = new Map([["adapter_config.json", Buffer.from("{}")],
    ["adapter_model.safetensors", Buffer.from("Synthetic test bytes, not a model.")], ["tokenizer.json", Buffer.from("{}")]]);
  const sha = (value: Uint8Array | string) => "sha256:" + createHash("sha256").update(value).digest("hex");
  const forbidden = () => assert.fail("No ordinary runtime, installer, discovery or provider fallback.");
  const actualRuntime = await vi.importActual<typeof import("../../../../adapters/runtime/python")>("../../../../adapters/runtime/python");
  let admissionBound = false, originalReservations = 0;
  runtime.foundation.mockImplementation((options: any) => {
    assert.equal(options.supervisor.boundedLocalWorkerResourceProfile.processMemoryBytes, 1024 ** 3);
    assert.equal(options.supervisor.nativeWorkerResourceProfile, undefined);
    const actual = actualRuntime.createPythonRuntimeAdapterFoundation({...options,
      client: {...options.client, fetchImplementation: forbidden}});
    return {createModelSourceDownloadConfiguration: actual.createModelSourceDownloadConfiguration.bind(actual),
      bindHostAdmission(check: () => void) {actual.bindHostAdmission(check); admissionBound = true;},
      supervisor: {start: forbidden, startWithoutInstalling: forbidden, async stop() {}, getStatus: () => "stopped"},
      runtimePort: {startTask: forbidden, startTaskWithoutInstalling: forbidden, getTaskStatus: forbidden, cancelTask: forbidden, listTasks: forbidden},
      createBoundedLocalTrainingPort(configuration: OriginalBoundedLocalTrainingConfiguration): ApprovedLocalModelTrainingPort {
        assert.ok(admissionBound, "The actual Foundation requires its original host lifecycle before its first training reservation.");
        const originalPort = actual.createBoundedLocalTrainingPort!(configuration);
        assert.equal(configuration.startupProfile.maximumModelBytes, 8 * 1024 ** 2);
        assert.equal(configuration.startupProfile.maximumOutputBytes, 8 * 1024 ** 2);
        return {createSession(definition, control, modelSource) {
          return {requestId: definition.requestId, workspaceId: definition.workspaceId,
            async prepare() {
              counters.prepares++; assert.ok(control.isCurrent() && await control.stillAllowed());
              const original = originalPort.createSession(definition, control, modelSource);
              assert.ok(original, "The real cold Foundation admits the original bound reservation."); originalReservations++;
              assert.equal(await original.settle(), true, "A bound, unprepared real session releases without worker or file effects.");
              const source = await modelSource!.read(); assert.equal(source?.localModelReference, f.model.localPath);
              return "ready";
            },
            async start(value, current) {
              counters.starts++; assert.ok(current() && control.isCurrent() && await control.stillAllowed()); staged = value;
              assert.equal(await readFile(value.recipe.path, "utf8"), "{}");
              assert.match(await readFile(value.payload.datasets[0].path!, "utf8"), /Synthetic question/);
              for (const [name, bytes] of contents) await writeFile(path.join(value.outputDirectory, name), bytes, {flag: "wx"});
              return {kind: "accepted", requestId: definition.requestId, workspaceId: definition.workspaceId, status: "running"};
            },
            async read() {return {requestId: definition.requestId, workspaceId: definition.workspaceId, taskType: TaskType.MODEL_TRAINING,
              status, concurrencyClass: "unknown", progress: {details: {epoch: 1, totalEpochs: 2, batch: 1, totalBatches: 4}}, data: {runId: definition.requestId, status,
                progress: {epoch: 1, totalEpochs: 2, batch: 1, totalBatches: 4}, ...(status === "succeeded" ? {
                  outputDirectory: staged!.outputDirectory, generatedModelCandidate: {displayName: "Synthetic trained adapter",
                    artifactForm: "adapter", serializationFormat: "adapter-safetensors", localPath: staged!.outputDirectory}} : {})}};},
            async cancel() {counters.cancels++; status = "cancelled"; return {requestId: definition.requestId, status, cancelled: true};},
            async settle() {counters.settles++; return true;},
            async verifyRetainedFiles(action) {
              counters.verifies++; assert.ok(action.isCurrent() && await action.stillAllowed());
              const files = await Promise.all([...contents].map(async ([name], fileIndex) => {
                const bytes = await readFile(path.join(staged!.outputDirectory, name));
                return {fileIndex, groupIndex: 0, name, role: "candidate" as const,
                  mediaType: name.endsWith(".json") ? "application/json" as const : "application/octet-stream" as const,
                  expectedSizeBytes: bytes.length, expectedSha256: sha(bytes),
                  key: `workspaces/${f.workspaceId}/artifacts/training-results/${"a".repeat(32)}/${fileIndex}`};
              }));
              const snapshot = {schema: "training-result-finalized-files-v1" as const, publicationId: "a".repeat(32),
                totalBytes: files.reduce((sum, row) => sum + row.expectedSizeBytes, 0), files};
              return {...snapshot, verification: "sha256-current-local-v1", manifestDigest: sha(JSON.stringify(snapshot))};
            }};
        }};
      }};
  });
  const documents = {...f.documents, async publishWithStableReads(check: Parameters<NonNullable<typeof f.documents.publishWithStableReads>>[0], publish: () => boolean) {
    return f.documents.runInOwnedTransaction!(async owner => await check(owner) && publish(), () => {});
  }};
  const placement = createTenantPlacementConfig({mode: "dedicated", organizationId: f.identity.organizationId});
  const authorize = new AuthorizeOperationService(createOrganizationAuthorizationPolicy({...f.repositories, tenantPlacement: placement}),
    {createEventId: randomUUID, now: () => "2026-11-28T00:00:00.000Z"});
  const settings = createLocalApplicationSettingsAdapter({filePath: path.join(f.folder, "settings.json"), rootDirectory: f.folder, documents});
  for (const [key, value] of [[keys.memoryMiB, 1024], [keys.modelCopyMiB, 8], [keys.resultMiB, 8], [keys.durationMinutes, 1]] as const)
    await settings.updateValue({key, value});
  let actor = {...f.identity}, open = true;
  const clientId = randomUUID();
  const host = composeServerHost({env: {NODE_ENV: "test", HF_HUB_CACHE: f.cacheRoot}, persistence: {documents, organizationDocuments: f.organizationDocuments},
    organizationContextProvider: {getCurrentOrganizationContext: () => actor}, organizationAuthorizer: authorize,
    managedSavedState: {authorize, listActiveSystems: async () => []},
    managedHeadlessAgent: {placement, planReviewClientId: clientId, browserObservationAuthorizer: authorize},
    pythonRuntimeEnvironmentPreparer: async () => assert.fail("No runtime installer."),
    settings: {localSettingsFilePath: path.join(f.folder, "settings.json")},
    artifactRepo: {providerCredentialRootDirectory: path.join(f.folder, "credentials"), huggingFaceTokenConfigFilePath: path.join(f.folder, "no-token.json")}, logSink() {}});
  f.attachHost(host);
  host.registerApi({app: {get() {}, post() {}, patch() {}, delete() {}}, storageRootDirectory: f.folder, runtimeRootDirectory: path.join(f.folder, "runtime")});
  await host.waitForAssetFoundation();
  const owner = host.getManagedHeadlessAgent(); assert.ok(owner?.planReview?.runStep);
  assert.equal(owner.planReview.allowModelTraining, true); assert.equal(owner.planReview.allowModelTrainingSave, true);
  const hostIncarnationId = owner.hostIncarnationId;
  const planner = {...f.identity, registeredClientId: clientId, purpose: "plan-review" as const, isCurrent: () => open};
  const app = express(); app.enable("case sensitive routing");
  app.use(createExpressSecurityMiddleware({mode: "oidc-bearer", authRequired: true, httpsRequired: false,
    async verifyToken({token}) {
      if (token !== "synthetic-training-client") throw Error("Synthetic invalid credential.");
      return {authenticated: true, authMethod: "oidc-bearer", oidcAccessTokenClientId: "synthetic-plan",
        principal: {kind: "user", principalId: f.identity.principalId, roles: [], scopes: []}};
    }}));
  const routes = registerManagedHeadlessAgentRoutes(app, () => ({hostIncarnationId,
    identify: input => input.organizationHeader === f.identity.organizationId && input.auth?.oidcAccessTokenClientId === "synthetic-plan" ? planner : undefined,
    isCurrent: () => open, read: owner.read, author: async () => ({ok: false, code: "headless.forbidden"}),
    planReview: owner.planReview, planStep: owner.planReview!.runStep,
    allowModelTraining: true, allowModelTrainingSave: true,
    trainingTaskControl: owner.planReview!.cancelTrainingTask}));
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening");
  transportCleanup.push(async () => {routes(); await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));});
  const address = server.address(); assert.ok(address && typeof address !== "string");
  const post = async (route: string, body: unknown, authenticated = true) => {
    const response = await transportFetch(`http://127.0.0.1:${address.port}${route}`, {method: "POST", body: JSON.stringify(body),
      headers: {"Content-Type": "application/json", "x-organization-id": f.identity.organizationId,
        ...(authenticated ? {Authorization: "Bearer synthetic-training-client"} : {})}});
    return await response.json() as any;
  };
  const read = (operation: string, input: object) => post(MANAGED_HEADLESS_AGENT_PATHS.read, {version, operation,
    input: {hostIncarnationId, workspaceId: f.workspaceId, ...input}});
  const recorded = await read("models.record", {modelRecordId: f.model.modelRecordId}); assert.ok(recorded.ok, JSON.stringify(recorded));
  const model = {modelRecordId: recorded.value.model.modelRecordId, updatedAt: recorded.value.model.updatedAt};
  const dataset = {datasetId: f.dataset.datasetId, versionId: f.dataset.versionId, versionDigest: f.dataset.versionDigest};
  const inputs = await read("models.preview-training-inputs", {model, dataset}); assert.ok(inputs.ok, JSON.stringify(inputs));
  assert.equal(inputs.value.resourcePolicy.memoryBytes, 1024 ** 3);
  await settings.updateValue({key: keys.memoryMiB, value: 2048});
  assert.deepEqual((await read("models.preview-training-inputs", {model, dataset})).value.resourcePolicy, inputs.value.resourcePolicy,
    "Resource changes apply to a new host lifetime only.");
  assert.equal((await post(MANAGED_HEADLESS_AGENT_PATHS.read, {version, operation: "models.preview-training-inputs",
    input: {hostIncarnationId, workspaceId: f.workspaceId, model, dataset}}, false)).ok, false);
  const certificate = await selfsigned.generate([{name: "commonName", value: "127.0.0.1"}], {
    keySize: 2048, extensions: [{name: "subjectAltName", altNames: [{type: 7, ip: "127.0.0.1"}]}]});
  const ca = path.join(f.folder, "synthetic-ca.pem"); await writeFile(ca, certificate.cert, {flag: "wx"});
  const https = createHttpsServer({cert: certificate.cert, key: certificate.private}, app);
  transportCleanup.push(async () => {await new Promise<void>((resolve, reject) => https.close(error => error ? reject(error) : resolve()));});
  https.listen(0, "127.0.0.1"); await once(https, "listening");
  const tlsAddress = https.address(); assert.ok(tlsAddress && typeof tlsAddress !== "string");
  const sdk = new Client({name: "synthetic-managed-training", version: "1"});
  transportCleanup.push(() => sdk.close());
  await sdk.connect(new StdioClientTransport({command: process.execPath, cwd: process.cwd(), stderr: "ignore",
    args: ["--import", "tsx", path.resolve("modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts")],
    env: {AISB_HEADLESS_MODE: "managed", AISB_HEADLESS_ENABLE_PLAN_REVIEW: "1", AISB_HEADLESS_ENABLE_MODEL_TASK_CONTROL: "1",
      AISB_HEADLESS_MANAGED_ORIGIN: `https://127.0.0.1:${tlsAddress.port}`, AISB_HEADLESS_MANAGED_CREDENTIAL: "synthetic-training-client",
      AISB_HEADLESS_MANAGED_ORGANIZATION_ID: f.identity.organizationId, AISB_HEADLESS_MANAGED_WORKSPACE_ID: f.workspaceId,
      NODE_EXTRA_CA_CERTS: ca, TSX_DISABLE_CACHE: "1", NODE_OPTIONS: process.env.NODE_OPTIONS ?? ""}}), {timeout: 10_000});
  const call = async (name: string, args: Record<string, unknown>) => {
    const reply = await sdk.callTool({name, arguments: args});
    assert.ok(Array.isArray(reply.content)); const text = reply.content.find(item => item.type === "text");
    assert.ok(text && "text" in text); return JSON.parse(text.text as string);
  };
  const sdkInputs = await call("aisb_model_workflow", {hostIncarnationId, workspaceId: f.workspaceId,
    selection: {kind: "training-inputs", model, dataset}});
  assert.ok(sdkInputs.ok, JSON.stringify(sdkInputs)); assert.deepEqual(sdkInputs.value.resourcePolicy, inputs.value.resourcePolicy);
  const sdkStep = {operation: "models.train", idempotencyKey: randomUUID(), name: "Synthetic SDK plan", model, dataset,
    resourcePolicy: inputs.value.resourcePolicy, training: {trainingTask: "llm-instruction", method: "lora",
      commonParameters: {maxSteps: 1}, validation: {enabled: false}}};
  const sdkTarget = {hostIncarnationId, workspaceId: f.workspaceId};
  const preview = await call("aisb_preview_build_plan", {...sdkTarget, steps: [sdkStep]}); assert.ok(preview.ok, JSON.stringify(preview));
  assert.ok((await call("aisb_request_build_plan_approval", {...sdkTarget, steps: [sdkStep], fingerprint: preview.value.fingerprint})).ok);
  assert.equal((await call("aisb_preview_build_plan", {...sdkTarget, steps: [{...sdkStep,
    resourcePolicy: {...sdkStep.resourcePolicy, memoryBytes: 2 * 1024 ** 3}}]})).ok, false);
  assert.equal((await call("aisb_cancel_model_training", {...sdkTarget, selection: {kind: "task", taskId: randomUUID()}})).ok, false);
  assert.equal(counters.starts, 0, "SDK planning and unknown task controls start no worker.");
  const submit = async (steps: unknown[]) => {
    const proposal = {hostIncarnationId, workspaceId: f.workspaceId, steps};
    const parsed = parseHeadlessBuildPlanProposal(proposal, hostIncarnationId, {allowLocalFileSave: false,
      allowModelTraining: true, allowModelTrainingSave: true}); assert.ok(parsed.ok);
    const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
    const reply = await post(MANAGED_HEADLESS_AGENT_PATHS["plan-review"], {version, operation: "plan.submit", input: {...proposal, fingerprint}});
    assert.ok(reply.ok);
    assert.equal(reply.value.status, "pending");
    assert.equal(reply.value.revision, 1);
    return fingerprint;
  };
  const run = (fingerprint: string, approvalRevision = 2) => post(MANAGED_HEADLESS_AGENT_PATHS["plan-step"], {version, operation: "plan.run-step",
    input: {hostIncarnationId, workspaceId: f.workspaceId, fingerprint, approvalRevision, step: 1}});
  const consent = host.getManagedBrowserConsent(); assert.ok(consent?.planApproval);
  const binding = {sameCredential(value: unknown) {return value === binding;}};
  const browser = {...f.identity, purpose: "browser" as const, registeredClientId: randomUUID(), credentialBinding: binding, isCurrent: () => open};
  const registered = await consent.register(browser, f.workspaceId, () => open); assert.ok(registered?.target && registered.proof);
  const tab = {target: registered.target, proof: registered.proof, identity: browser};
  let nextChannel: "app-popup" | "authenticated-chat" = "app-popup";
  const approve = async (fingerprint: string) => {
    const channel = nextChannel; nextChannel = channel === "app-popup" ? "authenticated-chat" : "app-popup";
    const selection = {workspaceId: f.workspaceId, registeredClientId: clientId, fingerprint};
    const opened = await consent.planApproval!(tab, {operation: "open", document: tab.target, selection}, () => open, channel);
    assert.ok(opened && opened.value && typeof opened.value === "object" && "viewId" in opened.value, JSON.stringify(opened));
    assert.ok(opened.canPublish());
    if (opened.publishIfCurrent) assert.equal(await opened.publishIfCurrent(() => true), true);
    const decision = await consent.planApproval!(tab, {operation: "decide", document: tab.target,
      decision: {selection, viewId: opened.value.viewId, expectedRevision: 1, decision: {kind: "approve", mode: "whole-plan"}}}, () => open, channel);
    assert.ok(decision, JSON.stringify(decision)); assert.ok(decision.canPublish());
    if (decision.publishIfCurrent) assert.equal(await decision.publishIfCurrent(() => true), true);
  };
  const fingerprint = await submit([{operation: "models.train", idempotencyKey: randomUUID(), name: "Synthetic training",
    model, dataset, resourcePolicy: inputs.value.resourcePolicy, training: {trainingTask: "llm-instruction", method: "lora",
      commonParameters: {maxSteps: 1, seed: 0}, validation: {enabled: false}}}]);
  const prematureTraining = await run(fingerprint, 1);
  assert.deepEqual(prematureTraining, {ok: false, code: "headless.forbidden"});
  const pendingTraining = await call("aisb_build_plan_approval_status", {...sdkTarget, fingerprint});
  assert.ok(pendingTraining.ok);
  assert.equal(pendingTraining.value.status, "pending");
  assert.equal(pendingTraining.value.revision, 1);
  assert.equal(counters.starts, 0);
  assert.equal(counters.prepares, 0);
  assert.equal(originalReservations, 0);
  await approve(fingerprint);
  const started = await run(fingerprint); assert.ok(started.ok, JSON.stringify({started, counters, originalReservations}));
  assert.equal(counters.starts, 1); assert.equal(counters.prepares, 1);
  const selection = {kind: "plan-step", fingerprint, step: 1};
  const running = await read("models.training-task", {selection}); assert.ok(running.ok, JSON.stringify(running));
  assert.equal(running.value.state, "running"); assert.equal(running.value.percent, 25);
  assert.equal((await read("models.review-training", {selection, mode: "current-files"})).ok, false);
  status = "succeeded";
  const finished = await read("models.training-task", {selection}); assert.ok(finished.ok, JSON.stringify(finished));
  assert.equal(finished.value.resultReview, "pending"); assert.ok(counters.settles > 0);
  const review = await read("models.review-training", {selection, mode: "current-files"}); assert.ok(review.ok, JSON.stringify(review));
  assert.equal(review.value.currentCandidate.fileCount, 3);
  assert.equal(review.value.verification.outputQuality, "not-evaluated");
  assert.doesNotMatch(JSON.stringify({running, finished, review}), /localPath|outputDirectory|Synthetic question|Synthetic test bytes/);
  const saveFingerprint = await submit([{operation: "models.save-training", idempotencyKey: randomUUID(), name: "Saved synthetic adapter",
    taskId: review.value.taskId, candidateDigest: review.value.currentCandidate.candidateDigest}]);
  const beforeSave = await read("models.inventory", {});
  assert.ok(beforeSave.ok);
  const prematureSave = await run(saveFingerprint, 1);
  assert.deepEqual(prematureSave, {ok: false, code: "headless.forbidden"}, "Training approval grants no Save.");
  const pendingSave = await call("aisb_build_plan_approval_status", {...sdkTarget, fingerprint: saveFingerprint});
  assert.ok(pendingSave.ok);
  assert.equal(pendingSave.value.status, "pending");
  assert.equal(pendingSave.value.revision, 1);
  assert.deepEqual(await read("models.inventory", {}), beforeSave, "The pending request added no saved Model.");
  await approve(saveFingerprint);
  const saved = await run(saveFingerprint); assert.ok(saved.ok, JSON.stringify(saved));
  const repeated = await run(saveFingerprint); assert.ok(repeated.ok); assert.equal(repeated.value.kind, "replayed");
  assert.deepEqual(repeated.value.reference, saved.value.reference, "Original Save is idempotent.");
  const listed = await read("models.inventory", {}); assert.ok(listed.ok, JSON.stringify(listed));
  assert.equal(listed.value.models.filter((row: any) => row.modelRecordId === saved.value.reference.modelRecordId).length, 1);
  assert.equal(listed.value.models.length, 2);
  const control = await post(MANAGED_HEADLESS_AGENT_PATHS["model-task-control"], {version, operation: "models.cancel-training",
    input: {hostIncarnationId, workspaceId: f.workspaceId, selection}});
  assert.ok(control.ok, JSON.stringify(control)); assert.equal(control.value.cancellation, "requested-unconfirmed");
  assert.equal(counters.cancels, 0); assert.equal(counters.starts, 1); assert.equal(f.reads(), 0);
  status = "running";
  const cancelFingerprint = await submit([{operation: "models.train", idempotencyKey: randomUUID(), name: "Synthetic cancellable training",
    model, dataset, resourcePolicy: inputs.value.resourcePolicy, training: {trainingTask: "llm-instruction", method: "lora",
      commonParameters: {maxSteps: 1, seed: 0}, validation: {enabled: false}}}]);
  await approve(cancelFingerprint); assert.ok((await run(cancelFingerprint)).ok);
  const cancelSelection = {kind: "plan-step", fingerprint: cancelFingerprint, step: 1};
  const cancellation = {version, operation: "models.cancel-training", input: {hostIncarnationId, workspaceId: f.workspaceId, selection: cancelSelection}};
  actor = {...f.identity, principalId: "foreign-principal"};
  const foreign = await post(MANAGED_HEADLESS_AGENT_PATHS["model-task-control"], cancellation);
  assert.equal(foreign.ok, false); assert.equal(counters.cancels, 0);
  actor = {...f.identity};
  const cancelled = await post(MANAGED_HEADLESS_AGENT_PATHS["model-task-control"], cancellation); assert.ok(cancelled.ok, JSON.stringify(cancelled));
  assert.equal(cancelled.value.cancellation, "requested-unconfirmed"); assert.equal(counters.cancels, 1);
  const terminal = await read("models.training-task", {selection: cancelSelection}); assert.ok(terminal.ok, JSON.stringify(terminal));
  assert.equal(terminal.value.state, "cancelled"); assert.equal(counters.starts, 2); assert.equal(originalReservations, 2);
  const files = await readdir(f.folder); assert.ok(!files.some(name => name.startsWith("ai-system-builder-training-datasets-")));
  assert.equal(f.reads(), 0);
}, 45_000);

for (const pending of ["resource", "foundation"] as const) for (const close of ["shutdownBackgroundTasks", "closeRuntimeDatabases"] as const)
it(`Managed ${close} retires admission before pending ${pending} and never creates a late lifetime`, async () => {
  let release!: () => void;
  startup[pending] = new Promise<void>(resolve => {release = resolve;});
  const f = await trainingPublicFixture(cleanup => afterEach(async () => {release(); await cleanup();}));
  const documents = {...f.documents, async publishWithStableReads(check: Parameters<NonNullable<typeof f.documents.publishWithStableReads>>[0], publish: () => boolean) {
    return f.documents.runInOwnedTransaction!(async owner => await check(owner) && publish(), () => {});
  }};
  const settings = createLocalApplicationSettingsAdapter({filePath: path.join(f.folder, "settings.json"), rootDirectory: f.folder, documents});
  for (const [key, value] of [[keys.memoryMiB, 1024], [keys.modelCopyMiB, 8], [keys.resultMiB, 8], [keys.durationMinutes, 1]] as const)
    await settings.updateValue({key, value});
  const placement = createTenantPlacementConfig({mode: "dedicated", organizationId: f.identity.organizationId});
  const authorize = new AuthorizeOperationService(createOrganizationAuthorizationPolicy({...f.repositories, tenantPlacement: placement}),
    {createEventId: randomUUID, now: () => "2026-11-28T00:00:00.000Z"});
  const actualRuntime = await vi.importActual<typeof import("../../../../adapters/runtime/python")>("../../../../adapters/runtime/python");
  let portCompositions = 0;
  runtime.foundation.mockImplementation(options => {
    const actual = actualRuntime.createPythonRuntimeAdapterFoundation({...options,
      client: {...options.client, fetchImplementation: async () => assert.fail("A retired host cannot start a worker.")}});
    const create = actual.createBoundedLocalTrainingPort!.bind(actual);
    actual.createBoundedLocalTrainingPort = (...args) => {portCompositions++; return create(...args);};
    return actual;
  });
  const clientId = randomUUID();
  const host = composeServerHost({env: {NODE_ENV: "test", HF_HUB_CACHE: f.cacheRoot}, persistence: {documents, organizationDocuments: f.organizationDocuments},
    organizationContextProvider: {getCurrentOrganizationContext: () => f.identity}, organizationAuthorizer: authorize,
    managedSavedState: {authorize, listActiveSystems: async () => []},
    managedHeadlessAgent: {placement, planReviewClientId: clientId, browserObservationAuthorizer: authorize},
    pythonRuntimeEnvironmentPreparer: async () => assert.fail("No installer or worker."),
    settings: {localSettingsFilePath: path.join(f.folder, "settings.json")},
    artifactRepo: {providerCredentialRootDirectory: path.join(f.folder, "credentials"), huggingFaceTokenConfigFilePath: path.join(f.folder, "no-token.json")}, logSink() {}});
  f.attachHost(host);
  host.registerApi({app: {get() {}, post() {}, patch() {}, delete() {}}, storageRootDirectory: f.folder, runtimeRootDirectory: path.join(f.folder, "runtime")});
  let ready = false; void host.waitForAssetFoundation().then(() => {ready = true;});
  if (pending === "resource") {
    const stopping = host[close]();
    assert.equal(host.getManagedHeadlessAgent(), undefined); assert.equal(ready, false);
    release(); await stopping;
    assert.equal(host.getManagedHeadlessAgent(), undefined); assert.equal(runtime.foundation.mock.calls.length, 0);
  } else {
    const deadline = Date.now() + 10_000;
    while ((!host.getManagedHeadlessAgent() || startup.entered === 0) && Date.now() < deadline)
      await new Promise(resolve => setTimeout(resolve, 10));
    const owner = host.getManagedHeadlessAgent(); assert.ok(owner?.planReview?.runStep); assert.ok(startup.entered > 0); assert.equal(ready, false);
    const registration = {...f.identity, registeredClientId: clientId, purpose: "plan-review" as const, isCurrent: () => true};
    const base = {hostIncarnationId: owner.hostIncarnationId, workspaceId: f.workspaceId};
    const recorded = await owner.read({version, operation: "models.record", input: {...base, modelRecordId: f.model.modelRecordId}}, registration, () => true);
    assert.ok(recorded.ok && recorded.operation === "models.record");
    const input = {...base, model: {modelRecordId: recorded.value.model.modelRecordId, updatedAt: recorded.value.model.updatedAt},
      dataset: {datasetId: f.dataset.datasetId, versionId: f.dataset.versionId, versionDigest: f.dataset.versionDigest}};
    const inputs = await owner.read({version, operation: "models.preview-training-inputs", input}, registration, () => true);
    assert.ok(inputs.ok && inputs.operation === "models.preview-training-inputs");
    const proposal = {...base, steps: [{operation: "models.train", idempotencyKey: randomUUID(), name: "Synthetic shutdown test", model: input.model,
      dataset: input.dataset, resourcePolicy: inputs.value.resourcePolicy, training: {trainingTask: "llm-instruction", method: "lora",
        commonParameters: {maxSteps: 1}, validation: {enabled: false}}}]};
    const parsed = parseHeadlessBuildPlanProposal(proposal, owner.hostIncarnationId, {allowLocalFileSave: false, allowModelTraining: true}); assert.ok(parsed.ok);
    const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
    const wire = readHeadlessPlanReviewAgentRequest({version, operation: "plan.submit", input: {...proposal, fingerprint}}, owner.hostIncarnationId,
      {allowLocalFileSave: false, allowModelTraining: true}); assert.ok(wire.ok);
    assert.ok((await owner.planReview(wire.request, registration, () => true)).ok);
    const consent = host.getManagedBrowserConsent(); assert.ok(consent?.planApproval);
    const binding = {sameCredential(value: unknown) {return value === binding;}};
    const browser = {...f.identity, purpose: "browser" as const, registeredClientId: randomUUID(), credentialBinding: binding, isCurrent: () => true};
    const registered = await consent.register(browser, f.workspaceId, () => true); assert.ok(registered?.target && registered.proof);
    const tab = {target: registered.target, proof: registered.proof, identity: browser}, selection = {workspaceId: f.workspaceId, registeredClientId: clientId, fingerprint};
    const opened = await consent.planApproval(tab, {operation: "open", document: tab.target, selection}, () => true);
    assert.ok(opened && opened.value && typeof opened.value === "object" && "viewId" in opened.value);
    const approved = await consent.planApproval(tab, {operation: "decide", document: tab.target,
      decision: {selection, viewId: opened.value.viewId, expectedRevision: 1, decision: {kind: "approve", mode: "whole-plan"}}}, () => true);
    assert.ok(approved && approved.canPublish());
    if (approved.publishIfCurrent) assert.equal(await approved.publishIfCurrent(() => true), true);
    const stopping = host[close]();
    assert.equal(ready, false, "Retirement must not wait for held startup.");
    assert.equal(approved.canPublish(), false, "A preexisting approval response cannot publish after shutdown request.");
    if (approved.publishIfCurrent) assert.equal(await approved.publishIfCurrent(() => true), false);
    assert.equal(await consent.register(browser, f.workspaceId, () => true), undefined);
    const result = await owner.planReview.runStep({version, operation: "plan.run-step", input: {...base, fingerprint, approvalRevision: 2, step: 1}}, registration, () => true);
    assert.deepEqual(result.result, {ok: false, code: "headless.forbidden"}); assert.equal(portCompositions, 0);
    release(); await stopping;
  }
  assert.throws(() => host.registerApi({app: {get() {}, post() {}, patch() {}, delete() {}}, storageRootDirectory: f.folder}), /retired/);
}, 30_000);
