/** Explicit actual-runtime fixture. Never include in ordinary test discovery. */
import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import {mkdir, readFile, readdir, lstat, realpath, statfs, writeFile} from "node:fs/promises";
import {createServer as createTcpServer} from "node:net";
import {createServer as createHttpsServer, type Server} from "node:https";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {test, vi} from "vitest";
import express from "express";
import selfsigned from "selfsigned";
import {Client} from "@modelcontextprotocol/client";
import {StdioClientTransport} from "@modelcontextprotocol/client/stdio";
import type {PythonRuntimeAdapterFoundation} from "../../../../modules/adapters/runtime/python";
import {composeDesktopHost} from "../../../../modules/hosts/desktop/composition/composeDesktopHost";
import {composeServerHost} from "../../../../modules/hosts/server/composition/composeServerHost";
import {trainingPublicFixture} from "../../../../modules/hosts/shared/composition/tests/headless-model-training-public-fixture";
import {seedManagedApprovedConversation} from "../../../../modules/hosts/server/composition/tests/managed-headless-conversation-public.fixture";
import {createLocalConversationRepositoryAdapters} from "../../../../modules/adapters/persistence/conversations";
import {createLocalExecutionRunRepositoryAdapters} from "../../../../modules/adapters/persistence/execution-runs";
import {normalizeConversationTurnId} from "../../../../modules/contracts/conversations";
import {normalizeExecutionRunId} from "../../../../modules/contracts/execution-runs";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, type HeadlessHostIncarnationId} from "../../../../modules/contracts/headless";
import {AuthorizeOperationService, createOrganizationAuthorizationPolicy} from "../../../../modules/application/services/security";
import {createTenantPlacementConfig} from "../../../../modules/contracts/config";
import {registerManagedHeadlessAgentRoutes} from "../../../../modules/adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes";
import {createExpressSecurityMiddleware} from "../../../../modules/adapters/transport/api-express/security/createExpressSecurityMiddleware";
import {setExpressOrganizationContext} from "../../../../modules/adapters/transport/api-express/security/expressOrganizationContext";
import {readPinnedPublicModelHostInputs, publicModelHostEnvironment, publicModelHostTemporaryParent,
  PUBLIC_MODEL_HOST_WORKER_ARGS, closePublicModelHostFixture} from "./public-model-host-inputs";
import {exercisePublicConversationWorkflow} from "./public-conversation-workflow";
import {createManagedTrainingPostgresFactory} from "./managed-training-postgres-fixture";
import {preparePublicTextHostObservation, requirePublicTextHostMode, PUBLIC_TEXT_PUBLIC_CODES,
  PUBLIC_TEXT_FAILURE_CLASSES, publicTextTaskPathId, type PublicTextHostOutcome} from "./public-conversation-host-profile";

const originals = vi.hoisted(() => ({foundations: [] as PythonRuntimeAdapterFoundation[]}));
vi.mock("../../../../modules/adapters/runtime/python", async importOriginal => {
  const original = await importOriginal<typeof import("../../../../modules/adapters/runtime/python")>();
  const {boundedPublicTextRuntimeOptions} = await import("./public-conversation-host-profile");
  return {...original, createPythonRuntimeAdapterFoundation(options: Parameters<typeof original.createPythonRuntimeAdapterFoundation>[0]) {
    const foundation = original.createPythonRuntimeAdapterFoundation(boundedPublicTextRuntimeOptions(options));
    originals.foundations.push(foundation);
    return foundation; // Same original port, token, startup, status, result and retirement owner.
  }};
});

const mode = requirePublicTextHostMode(process.env);
const MiB = 1024 ** 2;
const digest = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");
async function unusedPort() {
  const server = createTcpServer();
  await new Promise<void>((done, reject) => {server.once("error", reject); server.listen(0, "127.0.0.1", done);});
  const address = server.address(); assert.ok(address && typeof address !== "string");
  await new Promise<void>((done, reject) => server.close(error => error ? reject(error) : done())); return address.port;
}
async function assertFreshTreeBudget(root: string) {
  const original = await lstat(root, {bigint: true}); assert.ok(original.isDirectory() && !original.isSymbolicLink());
  assert.equal(await realpath(root), root);
  let entries = 0, bytes = 0;
  const visit = async (directory: string): Promise<void> => {
    for (const name of await readdir(directory)) {
      const file = path.join(directory, name), value = await lstat(file);
      assert.ok(!value.isSymbolicLink() && await realpath(file) === file, "Fresh text storage contains an alias.");
      assert.ok(++entries <= 512, "Fresh text storage exceeds its entry budget.");
      if (value.isDirectory()) await visit(file);
      else {
        assert.ok(value.isFile() && value.nlink === 1 && value.size <= 8 * MiB, "Fresh text storage has an unsupported file.");
        bytes += value.size; assert.ok(bytes <= 32 * MiB, "Fresh text storage exceeds its byte budget.");
      }
    }
  };
  await visit(root);
  const current = await lstat(root, {bigint: true});
  assert.ok(current.dev === original.dev && current.ino === original.ino && await realpath(root) === root);
}

test(`${mode}: original public Tiny conversation, exact saved result and withdrawal`, async () => {
  assert.ok(process.platform === "win32" && process.arch === "x64", "The fixed native text fixture requires Windows x64.");
  const selected = await readPinnedPublicModelHostInputs(process.env);
  const entryFile = await realpath(fileURLToPath(import.meta.url)), entrySha256 = digest(await readFile(entryFile));
  const ticket = await preparePublicTextHostObservation(path.resolve("."), mode, entrySha256);
  let stage: PublicTextHostOutcome["stage"] = "fixture", failed = false;
  let errorKind: PublicTextHostOutcome["errorKind"] = null, publicCode: string | null = null;
  let runtimeTaskStatus: PublicTextHostOutcome["runtimeTaskStatus"] = null;
  let runtimeFailureCode: PublicTextHostOutcome["runtimeFailureCode"] = null;
  let runtimeFailureClass: PublicTextHostOutcome["runtimeFailureClass"] = null;
  let originalHostShutdownConfirmed = false, freshRootRemoved = false, statusObservations = 0;
  let responseCharacters = 0, exactSavedResponse = false, runtimeStarts = 0, observationUnavailable = false;
  let managedDatabaseRemoved: boolean | null = mode === "Managed" ? false : null;
  let managedContainerStopped: boolean | null = mode === "Managed" ? false : null;
  const originalFetch = globalThis.fetch, environment = new Map(Object.entries(process.env));
  const cleanup: (() => Promise<void>)[] = [], results = new Map<string, {sha256: string; characters: number}>();
  let client: Client | undefined, server: Server | undefined, retire: (() => void) | undefined;
  let current = true, clientCurrent = true;
  let database: {database_reference: string} | undefined;
  let stopDatabase: typeof import("../visual-composer/managed-reference-database.mjs").stopDatabase | undefined;
  let persistence: ReturnType<typeof createManagedTrainingPostgresFactory> | undefined;
  const remember = (error: unknown) => {
    failed = true;
    if (errorKind === null) errorKind = error instanceof Error && ["AssertionError", "TypeError", "RangeError"].includes(error.name)
      ? error.name as "AssertionError" | "TypeError" | "RangeError" : "Error";
  };
  try {
    const parent = await publicModelHostTemporaryParent(process.env.LOCALAPPDATA);
    const disk = await statfs(parent, {bigint: true});
    assert.ok(disk.bavail * disk.bsize >= BigInt(1024 * MiB), "The text fixture needs conservative disk headroom.");
    process.env.TEMP = parent; process.env.TMP = parent;
    if (mode === "Managed") {
      const owner = await import("../visual-composer/managed-reference-database.mjs"); stopDatabase = owner.stopDatabase;
      for (const key of ["DOCKER_CONTEXT", "DOCKER_TLS_VERIFY", "DOCKER_CERT_PATH"]) delete process.env[key];
      process.env.DOCKER_HOST = "npipe:////./pipe/dockerDesktopLinuxEngine";
      database = await owner.acquireDatabase(process.cwd());
      persistence = createManagedTrainingPostgresFactory(path.resolve("."), database.database_reference);
    }
    const f = await trainingPublicFixture(close => cleanup.push(close), false, false, persistence?.open);
    globalThis.fetch = originalFetch;
    const port = await unusedPort(), runtimeOrigin = "http://127.0.0.1:" + port;
    const runtimeEnvironment = publicModelHostEnvironment(process.env, f.folder, port);
    for (const key of Object.keys(process.env)) if (!(key in runtimeEnvironment)) delete process.env[key];
    Object.assign(process.env, runtimeEnvironment);
    stage = "cache";
    const cache = runtimeEnvironment.HF_HUB_CACHE!, repository = path.join(cache, "models--qualification--controlled-text");
    const revision = "a".repeat(40), snapshot = path.join(repository, "snapshots", revision);
    await mkdir(snapshot, {recursive: true}); await mkdir(path.join(repository, "refs"));
    for (const [name, bytes] of selected.model.files) {
      const file = path.join(snapshot, name); await writeFile(file, bytes, {flag: "wx"});
      assert.ok(digest(await readFile(file)) === digest(bytes), "The private Tiny copy changed.");
    }
    await writeFile(path.join(repository, "refs/main"), revision, {flag: "wx"});
    const saved = await seedManagedApprovedConversation({root: f.folder, documents: f.organizationDocuments,
      workspaceId: f.workspaceId, modelDirectory: snapshot});
    // Observe original response bytes without replacing a request or response.
    // No request headers/body or generated text is retained in diagnostics.
    globalThis.fetch = async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      assert.ok(url.origin === runtimeOrigin, "This offline text fixture cannot contact a supplier.");
      const response = await originalFetch(input, init);
      if (url.pathname === "/tasks/start" && init?.method === "POST" && response.ok)
        runtimeStarts = Math.min(10_000, runtimeStarts + 1);
      const observedId = publicTextTaskPathId(url.pathname);
      if (!observedId || !response.ok) return response;
      let reader: ReadableStreamDefaultReader<Uint8Array> | undefined, timer: ReturnType<typeof setTimeout> | undefined;
      try {
        reader = response.clone().body?.getReader(); assert.ok(reader);
        const body = (async () => {
          const chunks: Uint8Array[] = []; let bytes = 0;
          for (let count = 0; count < 64; count++) {
            const part = await reader!.read(); if (part.done) return Buffer.concat(chunks).toString("utf8");
            bytes += part.value.byteLength; assert.ok(bytes <= 128 * 1024); chunks.push(part.value);
          }
          throw Error("The original text observation exceeded its bound.");
        })();
        const raw = await Promise.race([body, new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(Error("Original text observation expired.")), 2_000);
        })]);
        const record = JSON.parse(raw)?.record;
        if (record?.requestId === observedId && record.taskType === "conversation-text-generation") {
          runtimeTaskStatus = ["queued", "running", "succeeded", "failed", "cancelled"].includes(record.status) ? record.status : null;
          if (record.status === "failed") {
            runtimeFailureCode = ["task_failed", "generation_insufficient_resources"].includes(record.error?.code) ? record.error.code : "other";
            runtimeFailureClass = PUBLIC_TEXT_FAILURE_CLASSES.find(kind => kind === record.error?.details?.diagnosticClass) ?? "other";
          }
          if (record.status === "succeeded") {
            const text = record.data?.assistantResponseText;
            assert.ok(typeof text === "string" && text.length > 0 && text.length <= 8_000);
            const summary = {sha256: digest(text), characters: text.length};
            const earlier = results.get(record.requestId);
            assert.ok(!earlier || earlier.sha256 === summary.sha256); results.set(record.requestId, summary);
            assert.ok(results.size <= 2);
          }
        }
      } catch {observationUnavailable = true;}
      finally {if (timer) clearTimeout(timer); try {void reader?.cancel().catch(() => {});} catch {observationUnavailable = true;}}
      return response;
    };
    stage = "root";
    let hostId: HeadlessHostIncarnationId;
    let revoke: () => Promise<void>;
    let clientEnvironment: Record<string, string>;
    if (mode === "Desktop") {
      const host = composeDesktopHost({persistence: f, localIdentity: f.identity, runtimeDataRootDirectory: f.folder,
        pythonRuntimeLaunch: {command: selected.python, args: PUBLIC_MODEL_HOST_WORKER_ARGS,
          cwd: await realpath(path.resolve("modules/adapters/runtime/python/worker"))},
        settings: {localSettingsFilePath: path.join(f.folder, "settings.json")},
        artifactRepo: {huggingFaceTokenConfigFilePath: path.join(f.folder, "unused-token.json"),
          huggingFaceFetchImplementation: async () => {throw Error("The offline text fixture cannot contact a supplier.");}}, logSink() {}});
      f.attachHost({async shutdownBackgroundTasks() {
        await host.shutdownBackgroundTasks(); originalHostShutdownConfirmed = true; await assertFreshTreeBudget(f.folder);
      }});
      host.registerDesktopIpc({ipcMain: {handle() {}}, senderTrust: {isTrustedSender: () => true},
        storageRootDirectory: f.folder, runtimeRootDirectory: path.join(f.folder, "runtime")});
      // Model the app's explicit owner startup. Passive discovery must stay
      // read-only and must not claim that a stopped worker is ready.
      await host.startPythonRuntime();
      const connector = host.getHeadlessConnection(); assert.ok(connector); stage = "pair";
      const pending = await connector.beginPairing(f.workspaceId, () => current, "conversation");
      assert.ok(pending.status === "ready", "The original conversation pairing is unavailable.");
      const paired = await f.post(pending, "/aisb-headless/v1/pair", {pairingCode: pending.pairingCode});
      assert.ok(paired.ok === true, "The original conversation pair failed.");
      clientEnvironment = {AISB_HEADLESS_ENDPOINT: pending.endpoint, AISB_HEADLESS_FINGERPRINT: pending.fingerprint,
        AISB_HEADLESS_CREDENTIAL: paired.value.credential};
      revoke = async () => {assert.ok(await connector.revoke(paired.value.registeredClientId));};
    } else {
      const placement = createTenantPlacementConfig({mode: "dedicated", organizationId: f.identity.organizationId});
      const authorize = new AuthorizeOperationService(createOrganizationAuthorizationPolicy({...f.repositories, tenantPlacement: placement}),
        {createEventId: randomUUID, now: () => new Date().toISOString()});
      const clientId = randomUUID(), token = "synthetic-public-text-" + randomUUID();
      const host = composeServerHost({env: {...runtimeEnvironment, NODE_ENV: "test", PYTHON_RUNTIME_COMMAND: selected.python,
        PYTHON_RUNTIME_ARGS: PUBLIC_MODEL_HOST_WORKER_ARGS.join(" "), PYTHON_RUNTIME_WORKER_DIR: await realpath(path.resolve("modules/adapters/runtime/python/worker"))},
        persistence: {documents: f.documents, organizationDocuments: f.organizationDocuments},
        organizationContextProvider: {getCurrentOrganizationContext: () => f.identity}, organizationAuthorizer: authorize,
        managedSavedState: {authorize, listActiveSystems: async () => []}, managedHeadlessAgent: {placement, conversation: true},
        pythonRuntimeEnvironmentPreparer: async () => {throw Error("The installed-only text fixture must not install packages.");},
        settings: {localSettingsFilePath: path.join(f.folder, "settings.json")},
        artifactRepo: {providerCredentialRootDirectory: path.join(f.folder, "credentials"), huggingFaceTokenConfigFilePath: path.join(f.folder, "unused-token.json"),
          huggingFaceFetchImplementation: async () => {throw Error("The offline text fixture cannot contact a supplier.");}}, logSink() {}});
      f.attachHost({async shutdownBackgroundTasks() {
        current = false; retire?.(); const errors: unknown[] = [];
        if (server) {server.closeAllConnections(); try {await new Promise<void>((done, reject) => server!.close(error => error ? reject(error) : done()));} catch (error) {errors.push(error);}}
        try {await host.shutdownBackgroundTasks();} catch (error) {errors.push(error);}
        try {await host.closeRuntimeDatabases();} catch (error) {errors.push(error);}
        assert.ok(errors.length === 0, "Original Managed text shutdown is unconfirmed.");
        originalHostShutdownConfirmed = true; await assertFreshTreeBudget(f.folder);
      }});
      host.registerApi({app: {get() {}, post() {}, patch() {}, delete() {}}, storageRootDirectory: f.folder, runtimeRootDirectory: path.join(f.folder, "runtime")});
      await host.waitForAssetFoundation();
      // This is the SAME original Foundation returned to the registered Root.
      // Its bound installed-only start retains the original lifecycle checks.
      assert.equal(originals.foundations.length, 1, "The original Managed worker owner is unavailable.");
      const originalFoundation = originals.foundations[0]!;
      assert.ok(originalFoundation.supervisor.startWithoutInstalling);
      await originalFoundation.supervisor.startWithoutInstalling();
      const owner = host.getManagedHeadlessAgent(); assert.ok(owner?.conversation);
      const registration = {...f.identity, registeredClientId: clientId, purpose: "agent" as const, isCurrent: () => current && clientCurrent};
      const app = express(); app.enable("case sensitive routing");
      app.use(createExpressSecurityMiddleware({mode: "oidc-bearer", authRequired: true, httpsRequired: true,
        async verifyToken({token: supplied}) {
          assert.ok(supplied === token, "Synthetic conversation credential is invalid.");
          return {authenticated: true, authMethod: "oidc-bearer", oidcAccessTokenClientId: "synthetic-text-agent",
            principal: {kind: "user", principalId: f.identity.principalId, roles: [], scopes: []}};
        }}));
      app.use((request, _response, next) => {setExpressOrganizationContext(request, f.identity); next();});
      retire = registerManagedHeadlessAgentRoutes<typeof registration>(app, () => ({hostIncarnationId: owner.hostIncarnationId,
        identify: input => current && clientCurrent && input.auth?.authenticated === true && input.auth.oidcAccessTokenClientId === "synthetic-text-agent"
          && input.auth.principal?.principalId === f.identity.principalId && input.organizationHeader === f.identity.organizationId
          && input.organization?.organizationId === f.identity.organizationId ? registration : undefined,
        isCurrent: () => current && clientCurrent, allowWorkflowReads: true, read: owner.read,
        author: async () => ({ok: false, code: "headless.forbidden"}), canConverse: () => current && clientCurrent,
        conversation: owner.conversation}));
      const certificate = await selfsigned.generate([{name: "commonName", value: "127.0.0.1"}], {keySize: 2048,
        extensions: [{name: "subjectAltName", altNames: [{type: 7, ip: "127.0.0.1"}]}]});
      const ca = path.join(f.folder, "text-fixture-ca.pem"); await writeFile(ca, certificate.cert, {flag: "wx"});
      server = createHttpsServer({key: certificate.private, cert: certificate.cert, minVersion: "TLSv1.3"}, app);
      await new Promise<void>((done, reject) => {server!.once("error", reject); server!.listen(0, "127.0.0.1", done);});
      const address = server.address(); assert.ok(address && typeof address !== "string"); stage = "pair";
      clientEnvironment = {AISB_HEADLESS_MODE: "managed", AISB_HEADLESS_MANAGED_ORIGIN: `https://127.0.0.1:${address.port}`,
        AISB_HEADLESS_MANAGED_CREDENTIAL: token, AISB_HEADLESS_MANAGED_ORGANIZATION_ID: f.identity.organizationId,
        AISB_HEADLESS_MANAGED_WORKSPACE_ID: f.workspaceId, NODE_EXTRA_CA_CERTS: ca};
      revoke = async () => {clientCurrent = false;};
    }
    client = new Client({name: "bounded-public-text-qualification", version: "1"});
    await client.connect(new StdioClientTransport({command: process.execPath, cwd: process.cwd(), stderr: "ignore",
      args: ["--import", "tsx", path.resolve("modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts")],
      env: {...clientEnvironment!, AISB_HEADLESS_ENABLE_CONVERSATION: "1", NODE_OPTIONS: process.env.NODE_OPTIONS ?? "", TSX_DISABLE_CACHE: "1"}}), {timeout: 10_000});
    const call = async (name: string, input: Record<string, unknown>) => {
      publicCode = null;
      if (name === "aisb_prepare_workflow") stage = "prepare";
      else if (name === "aisb_send_approved_turn") stage = "conversation";
      const response = await client!.callTool({name, arguments: input}, {timeout: name === "aisb_send_approved_turn" ? 90_000 : 10_000});
      assert.ok(response.content?.length === 1 && response.content[0].type === "text" && Buffer.byteLength(response.content[0].text) <= 128 * 1024,
        "Original public conversation response is unavailable.");
      const result = JSON.parse(response.content[0].text);
      if (result?.ok === false) publicCode = PUBLIC_TEXT_PUBLIC_CODES.find(code => code === result.code) ?? null;
      return result;
    };
    const described = await call("aisb_host_describe", {});
    assert.ok(described.ok === true && isHeadlessHostIncarnationId(described.value?.hostIncarnationId)
      && described.value.workspaces?.includes(f.workspaceId), "Original public text host is unavailable.");
    hostId = described.value.hostIncarnationId; stage = "conversation";
    const completed = await exercisePublicConversationWorkflow({hostIncarnationId: hostId!, workspaceId: f.workspaceId,
      planId: saved.planId, planRevision: saved.planRevision, sessionId: saved.sessionId, key: randomUUID(), call});
    statusObservations = completed.observations; stage = "saved-result";
    assert.ok(runtimeStarts === 1 && results.size === 1 && !observationUnavailable, "The original text producer is unconfirmed.");
    const expected = [...results.values()][0]!;
    const repositoryOptions = {rootDir: f.folder, documents: f.organizationDocuments};
    const conversations = createLocalConversationRepositoryAdapters(repositoryOptions), execution = createLocalExecutionRunRepositoryAdapters(repositoryOptions);
    const turn = await conversations.conversationTurnRepository.getConversationTurnById(f.workspaceId, normalizeConversationTurnId(completed.turnId));
    assert.ok(turn?.status === "succeeded" && turn.conversationSessionId === saved.sessionId && turn.executionRunId === completed.runId
      && turn.sourceExecutionPlanId === saved.planId && turn.assistantResponseId, "The original saved turn is unavailable.");
    const response = await conversations.assistantResponseRepository.getAssistantResponseById(f.workspaceId, turn.assistantResponseId);
    assert.ok(response?.status === "completed" && response.conversationTurnId === completed.turnId && response.executionRunId === completed.runId
      && response.conversationSessionId === saved.sessionId && digest(response.text) === expected.sha256
      && response.text.length === expected.characters, "The saved response differs from the original runtime output.");
    const result = await execution.executionResultRepository.getExecutionResultById(f.workspaceId, response.executionResultId);
    const run = await execution.executionRunRepository.getExecutionRunById(f.workspaceId, normalizeExecutionRunId(completed.runId));
    assert.ok(result?.assistantResponseId === response.id && result.conversationTurnId === completed.turnId && result.executionRunId === completed.runId
      && run?.status === "succeeded" && run.sourceContextId === completed.turnId && run.runtimeReferenceId === saved.runtimeId
      && run.approvalId === saved.approvalId && run.resultIds.includes(result.id), "The original result lineage is unavailable.");
    assert.ok((await conversations.conversationTurnRepository.listConversationTurnsBySession(f.workspaceId, saved.sessionId)).length === 1,
      "Replay created another saved turn.");
    responseCharacters = expected.characters; exactSavedResponse = true;
    await revoke!();
    const withdrawn = await call("aisb_read_conversation_task", {hostIncarnationId: hostId!, workspaceId: f.workspaceId,
      sessionId: saved.sessionId, turnId: completed.turnId});
    assert.ok(withdrawn.ok === false, "Withdrawn conversation authority still exposes task state.");
    publicCode = null; // Expected withdrawal is evidence, not an unexplained failure cause.
    assert.ok(originals.foundations.length === 1, "More than one Python Foundation was created.");
    await readPinnedPublicModelHostInputs(process.env);
    assert.ok(digest(await readFile(entryFile)) === entrySha256, "The actual text driver changed during execution.");
    stage = "shutdown";
  } catch (error) {remember(error);}
  finally {
    try {await client?.close();} catch (error) {remember(error);}
    try {freshRootRemoved = await closePublicModelHostFixture(cleanup);} catch (error) {remember(error);}
    if (persistence) {
      const state = persistence.inspect();
      managedDatabaseRemoved = state.phase === "closed" && state.databaseRemoved && state.roleRemoved && state.openOwners === 0;
    }
    if (database && stopDatabase && managedDatabaseRemoved === true) {
      try {
        const stopped = stopDatabase(process.cwd(), database.database_reference);
        assert.equal(stopped.status, "stopped"); managedContainerStopped = true;
      } catch (error) {remember(error);}
    }
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) if (!environment.has(key)) delete process.env[key];
    for (const [key, value] of environment) {if (value === undefined) delete process.env[key]; else process.env[key] = value;}
  }
  if (!originalHostShutdownConfirmed || !freshRootRemoved || mode === "Managed" && (!managedDatabaseRemoved || !managedContainerStopped)) remember(Error());
  if (!failed) stage = "complete";
  await ticket.write({schema: "public-text-host-outcome-v1", mode, entrySha256, status: failed ? "failed" : "passed", stage,
    statusObservations, runtimeStarts, responseCharacters, exactSavedResponse, originalHostShutdownConfirmed, freshRootRemoved,
    managedDatabaseRemoved, managedContainerStopped, publicCode, runtimeTaskStatus, runtimeFailureCode, runtimeFailureClass,
    errorKind, modelQualityTested: false});
  assert.ok(!failed, "The bounded public text journey did not pass. Review its closed diagnostic record.");
});
