// @vitest-environment node
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { join, resolve } from "node:path";
import { once } from "node:events";
import { writeFile } from "node:fs/promises";
import { createServer as createHttpsServer } from "node:https";
import express from "express";
import selfsigned from "selfsigned";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { afterEach, it, onTestFinished, vi } from "vitest";
import { composeServerHost } from "../composeServerHost";
import { trainingPublicFixture } from "../../../shared/composition/tests/headless-model-training-public-fixture";
import { seedManagedApprovedConversation } from "./managed-headless-conversation-public.fixture";
import { createTenantPlacementConfig } from "../../../../contracts/config";
import { HEADLESS_CONTRACT_VERSION as version } from "../../../../contracts/headless";
import { AuthorizeOperationService, createOrganizationAuthorizationPolicy } from "../../../../application/services/security";
import type { PythonRuntimePort } from "../../../../application/ports/runtime";
import { HEADLESS_MESSAGE_KEY_SETTING } from "../../../../contracts/settings";
import { registerManagedHeadlessAgentRoutes } from "../../../../adapters/transport/api-express/headless/registerManagedHeadlessAgentRoutes";
import { createExpressSecurityMiddleware } from "../../../../adapters/transport/api-express/security/createExpressSecurityMiddleware";
import { MANAGED_HEADLESS_AGENT_PATHS } from "../../../../adapters/transport/api-express/security/apiRouteSecurityPolicy";

const controlled = vi.hoisted(() => ({ foundation: vi.fn() }));
vi.mock("../../../../adapters/runtime/python", async original => ({
  ...await original<typeof import("../../../../adapters/runtime/python")>(), createPythonRuntimeAdapterFoundation: controlled.foundation,
}));
afterEach(() => { vi.clearAllMocks(); });
const nativeTransportFetch = globalThis.fetch;

async function actualRoot(enabled: boolean) {
  const transportFetch = nativeTransportFetch;
  const transports: (() => Promise<void>)[] = [];
  const f = await trainingPublicFixture(cleanup => onTestFinished(async () => {
    const failures: unknown[] = [];
    for (const close of transports.reverse()) {
      try { await close(); } catch (error) { failures.push(error); }
    }
    try { await cleanup(); } catch (error) { failures.push(error); }
    if (failures.length) throw new AggregateError(failures, "Original conversation fixture cleanup remains unconfirmed.");
  }));
  const saved = await seedManagedApprovedConversation({ root: f.folder, documents: f.organizationDocuments, workspaceId: f.workspaceId });
  const actual = await vi.importActual<typeof import("../../../../adapters/runtime/python")>("../../../../adapters/runtime/python");
  const counters = { starts: 0, reads: 0, stops: 0, installedStarts: 0 };
  // Original workflow discovery releases only currently runnable approvals.
  // Passive metadata never starts a stopped runtime.
  let runtimeReady = true;
  let startupWait: Promise<void> | undefined;
  let releaseStartup: (() => void) | undefined;
  let enteredStartup: (() => void) | undefined;
  let release!: () => void;
  const running = new Promise<void>(resolve => { release = resolve; });
  let requestId: string | undefined;
  let hostAdmission: (() => void) | undefined;
  const forbidden = async (): Promise<never> => { assert.fail("No ordinary start, installer, model download or provider fallback."); };
  const runtime: PythonRuntimePort = {
    startTask: forbidden,
    async startTaskWithoutInstalling(request) {
      assert.ok(hostAdmission); hostAdmission();
      assert.equal(runtimeReady, true);
      counters.starts++; assert.equal(counters.starts, 1);
      assert.equal(request.taskType, "conversation-text-generation");
      assert.equal(request.metadata?.workspaceId, f.workspaceId);
      assert.equal(request.metadata?.organizationId, f.identity.organizationId);
      requestId = request.requestId;
      return { requestId, taskType: request.taskType, status: "running", accepted: true };
    },
    async readTaskStatus(id) {
      counters.reads++; assert.equal(id, requestId); await running;
      return { requestId: id, status: "succeeded", data: { assistantResponseText: "Synthetic saved response." } };
    },
    async getHealthStatus() { return { healthy: runtimeReady, status: { runtimeId: "python-sidecar", status: runtimeReady ? "ready" : "stopped" } }; },
    async getCapabilities() { return { runtimeId: "python-sidecar", capabilities: ["conversation-text-generation"] }; },
    cancelTask: forbidden, ensureModelDownloaded: forbidden, resolveModelDownloadTaskResult: forbidden,
    getModelStatus: forbidden, unloadModels: forbidden,
  };
  controlled.foundation.mockImplementation((options: any) => {
    const original = actual.createPythonRuntimeAdapterFoundation({ ...options, client: { ...options.client, fetchImplementation: forbidden } });
    return { ...original, runtimePort: runtime,
      bindHostAdmission(check: () => void) { hostAdmission = check; original.bindHostAdmission(check); },
      supervisor: { start: forbidden,
        async startWithoutInstalling() {
          assert.ok(hostAdmission); hostAdmission(); counters.installedStarts++;
          runtimeReady = false; enteredStartup?.(); await startupWait; runtimeReady = true;
        },
        getStatus: () => runtimeReady ? "ready" : "stopped",
        async stop() { counters.stops++; runtimeReady = false; releaseStartup?.(); release(); } },
    };
  });
  const documents = { ...f.documents,
    async publishWithStableReads(check: Parameters<NonNullable<typeof f.documents.publishWithStableReads>>[0], publish: () => boolean) {
      return f.documents.runInOwnedTransaction!(async owner => await check(owner) && publish(), () => {});
    },
  };
  const placement = createTenantPlacementConfig({ mode: "dedicated", organizationId: f.identity.organizationId });
  const authorize = new AuthorizeOperationService(createOrganizationAuthorizationPolicy({ ...f.repositories, tenantPlacement: placement }),
    { createEventId: randomUUID, now: () => "2026-11-28T00:00:00.000Z" });
  let requestCurrent = true;
  const makeHost = () => composeServerHost({ env: { NODE_ENV: "test" }, persistence: { documents, organizationDocuments: f.organizationDocuments },
    organizationContextProvider: { getCurrentOrganizationContext: () => ({ ...f.identity, requestId: "synthetic-managed-request" }) },
    organizationAuthorizer: authorize, managedSavedState: { authorize, listActiveSystems: async () => [] },
    managedHeadlessAgent: { placement, ...(enabled ? { conversation: true as const } : {}) },
    pythonRuntimeEnvironmentPreparer: forbidden, artifactRepo: { providerCredentialRootDirectory: join(f.folder, "provider-credentials"),
      huggingFaceTokenConfigFilePath: join(f.folder, "no-token.json") }, logSink() {},
  });
  let host = makeHost();
  f.attachHost({ shutdownBackgroundTasks: () => host.shutdownBackgroundTasks() });
  const posts = new Map<string, (request: any, response: any) => unknown>();
  const register = () => host.registerApi({ app: { get() {}, post(path, handler) { posts.set(path, handler); }, patch() {}, delete() {} },
    storageRootDirectory: f.folder, runtimeRootDirectory: join(f.folder, "runtime") });
  register();
  await host.waitForAssetFoundation();
  let owner = host.getManagedHeadlessAgent(); assert.ok(owner);
  const agent = { ...f.identity, registeredClientId: randomUUID(), purpose: "agent" as const, isCurrent: () => requestCurrent };
  return { f, saved, get host() { return host; }, get owner() { return owner!; }, agent, counters, release, current: () => requestCurrent,
    transportFetch,
    onTransportCleanup(action: () => Promise<void>) { transports.push(action); },
    retireRequest() { requestCurrent = false; },
    refreshRequest() { requestCurrent = true; },
    async command() {
      const prepared = await owner!.read({ version, operation: "workflows.prepare", input: { hostIncarnationId: owner!.hostIncarnationId,
        workspaceId: f.workspaceId, profileId: "builtin.workflow.conversation@1.0.0",
        source: { kind: "reviewed-execution-plan", sourceId: saved.planId, sourceRevision: saved.planRevision } } }, agent, () => requestCurrent);
      assert.ok(prepared.ok && prepared.operation === "workflows.prepare", JSON.stringify(prepared));
      if (!prepared.ok || prepared.operation !== "workflows.prepare") throw new Error("Original workflow preparation failed.");
      assert.deepEqual(prepared.value.approvedSessionIds, [saved.sessionId]);
      return { workspaceId: f.workspaceId, planId: saved.planId, planRevision: saved.planRevision,
        sessionId: saved.sessionId, snapshotRevision: prepared.value.snapshotRevision, key: randomUUID(), text: "Synthetic request." };
    },
    async restart() {
      await host.shutdownBackgroundTasks();
      host = makeHost(); register(); await host.waitForAssetFoundation();
      owner = host.getManagedHeadlessAgent(); assert.ok(owner);
    },
    holdInstalledStartup() {
      startupWait = new Promise<void>(done => { releaseStartup = done; });
      const entered = new Promise<void>(done => { enteredStartup = done; });
      return { entered, release: () => releaseStartup?.() };
    },
    async settings(operation: "list-definitions" | "read" | "update" | "clear", body: unknown) {
      const handler = posts.get(`/api/application-settings/${operation}`); assert.ok(handler);
      let result: any;
      const response = { status() { return response; }, json(value: unknown) { result = value; } };
      await handler({ body, headers: {} }, response);
      return result;
    },
  };
}

it("production Managed Root keeps conversation capability off for previous registrations", async () => {
  const f = await actualRoot(false);
  assert.equal(f.owner.conversation, undefined);
  const definitions = await f.settings("list-definitions", {});
  assert.equal(definitions.value.definitions.some((row: any) => row.key === HEADLESS_MESSAGE_KEY_SETTING), false);
  assert.equal(f.counters.starts, 0);
  assert.equal(f.counters.installedStarts, 0);
});

it("authenticated HTTP and official TLS/MCP reuse the original Root turn and reject wrong-purpose dispatch", async () => {
  const f = await actualRoot(true);
  const app = express(); app.enable("case sensitive routing");
  app.use(createExpressSecurityMiddleware({ mode: "oidc-bearer", authRequired: true, httpsRequired: false,
    async verifyToken({ token }) {
      if (token !== "synthetic-conversation-client" && token !== "synthetic-planning-client") throw new Error("Synthetic invalid credential.");
      return { authenticated: true, authMethod: "oidc-bearer",
        oidcAccessTokenClientId: token === "synthetic-conversation-client" ? "synthetic-agent" : "synthetic-plan",
        principal: { kind: "user", principalId: f.agent.principalId, roles: [], scopes: [] } };
    },
  }));
  const planner = { ...f.agent, purpose: "plan-review" as const };
  type Agent = typeof f.agent | typeof planner;
  const retire = registerManagedHeadlessAgentRoutes<Agent>(app, () => ({ hostIncarnationId: f.owner.hostIncarnationId,
    identify: input => input.organizationHeader !== f.agent.organizationId ? undefined :
      input.auth?.oidcAccessTokenClientId === "synthetic-agent" ? f.agent :
        input.auth?.oidcAccessTokenClientId === "synthetic-plan" ? planner : undefined,
    isCurrent: agent => agent.isCurrent(), allowWorkflowReads: true,
    read: f.owner.read, author: async () => ({ ok: false, code: "headless.forbidden" }),
    canConverse: agent => agent.purpose === "agent",
    conversation: (input, agent, current) => agent.purpose === "agent" ? f.owner.conversation!(input, agent, current)
      : Promise.resolve({ ok: false, code: "headless.forbidden" }),
  }));
  f.onTransportCleanup(async () => { retire(); });
  const http = app.listen(0, "127.0.0.1"); await once(http, "listening");
  f.onTransportCleanup(async () => { http.closeAllConnections(); await new Promise<void>((done, reject) => http.close(error => error ? reject(error) : done())); });
  const address = http.address(); assert.ok(address && typeof address !== "string");
  const target = { hostIncarnationId: f.owner.hostIncarnationId, workspaceId: f.f.workspaceId };
  const source = { kind: "reviewed-execution-plan", sourceId: f.saved.planId, sourceRevision: f.saved.planRevision };
  const post = async (path: string, body: unknown, token = "synthetic-conversation-client") => {
    const response = await f.transportFetch(`http://127.0.0.1:${address.port}${path}`, { method: "POST", headers: {
      "content-type": "application/json", authorization: `Bearer ${token}`, "x-organization-id": f.agent.organizationId,
    }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() as any };
  };
  const prepared = await post(MANAGED_HEADLESS_AGENT_PATHS.read, { version, operation: "workflows.prepare",
    input: { ...target, profileId: "builtin.workflow.conversation@1.0.0", source } });
  assert.equal(prepared.status, 200); assert.deepEqual(prepared.body.value.approvedSessionIds, [f.saved.sessionId]);
  const command = { version, operation: "conversation.send-approved-turn", input: { ...target, planId: f.saved.planId,
    planRevision: f.saved.planRevision, sessionId: f.saved.sessionId, snapshotRevision: prepared.body.value.snapshotRevision,
    key: randomUUID(), text: "Synthetic HTTP request." } };
  assert.equal((await post(MANAGED_HEADLESS_AGENT_PATHS.conversation, command, "synthetic-planning-client")).status, 403);
  assert.equal((await post(MANAGED_HEADLESS_AGENT_PATHS.conversation, { ...command, input: { ...command.input, extra: true } })).status, 400);
  assert.equal(f.counters.starts, 0);
  assert.equal(f.counters.installedStarts, 0, "Passive preparation never starts the runtime.");

  const certificate = await selfsigned.generate([{ name: "commonName", value: "127.0.0.1" }], {
    keySize: 2048, extensions: [{ name: "subjectAltName", altNames: [{ type: 7, ip: "127.0.0.1" }] }],
  });
  const ca = join(f.f.folder, "synthetic-conversation-ca.pem"); await writeFile(ca, certificate.cert, { flag: "wx" });
  const https = createHttpsServer({ cert: certificate.cert, key: certificate.private }, app);
  https.listen(0, "127.0.0.1"); await once(https, "listening");
  f.onTransportCleanup(async () => { https.closeAllConnections(); await new Promise<void>((done, reject) => https.close(error => error ? reject(error) : done())); });
  const tlsAddress = https.address(); assert.ok(tlsAddress && typeof tlsAddress !== "string");
  const sdk = new Client({ name: "synthetic-managed-conversation", version: "1" });
  f.onTransportCleanup(() => sdk.close());
  await sdk.connect(new StdioClientTransport({ command: process.execPath, cwd: process.cwd(), stderr: "ignore",
    args: ["--import", "tsx", resolve("modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts")],
    env: { AISB_HEADLESS_MODE: "managed", AISB_HEADLESS_ENABLE_CONVERSATION: "1",
      AISB_HEADLESS_MANAGED_ORIGIN: `https://127.0.0.1:${tlsAddress.port}`, AISB_HEADLESS_MANAGED_CREDENTIAL: "synthetic-conversation-client",
      AISB_HEADLESS_MANAGED_ORGANIZATION_ID: f.agent.organizationId, AISB_HEADLESS_MANAGED_WORKSPACE_ID: f.f.workspaceId,
      NODE_EXTRA_CA_CERTS: ca, TSX_DISABLE_CACHE: "1", NODE_OPTIONS: process.env.NODE_OPTIONS ?? "" },
  }), { timeout: 10_000 });
  const call = async (name: string, args: Record<string, unknown>) => {
    const reply = await sdk.callTool({ name, arguments: args });
    assert.ok(Array.isArray(reply.content)); const text = reply.content.find(item => item.type === "text");
    assert.ok(text && "text" in text); return JSON.parse(text.text as string);
  };
  const tools = await sdk.listTools(); assert.ok(tools.tools.some(tool => tool.name === "aisb_send_approved_turn"));
  const sdkPrepared = await call("aisb_prepare_workflow", { ...target, profileId: "builtin.workflow.conversation@1.0.0", source });
  assert.ok(sdkPrepared.ok, JSON.stringify(sdkPrepared));
  assert.deepEqual(sdkPrepared.value.approvedSessionIds, [f.saved.sessionId]);
  const sent = await call("aisb_send_approved_turn", command.input);
  assert.ok(sent.ok, JSON.stringify(sent));
  assert.deepEqual((await post(MANAGED_HEADLESS_AGENT_PATHS.conversation, command)).body, sent);
  assert.equal((await call("aisb_send_approved_turn", { ...command.input, text: "Changed synthetic request." })).code, "headless.idempotency-conflict");
  f.release();
  let task: any;
  for (let attempt = 0; attempt < 100; attempt++) {
    task = await call("aisb_read_conversation_task", { ...target, sessionId: f.saved.sessionId, turnId: sent.value.turnId });
    assert.ok(task.ok, JSON.stringify(task));
    if (task.value.turnStatus === "succeeded") break;
    await new Promise(done => setTimeout(done, 10));
  }
  assert.equal(task.value.turnStatus, "succeeded");
  assert.equal(task.value.run.status, "succeeded");
  assert.doesNotMatch(JSON.stringify(task), /Synthetic HTTP request|Synthetic saved response|localPath|messageReplayKey/);
  assert.equal(f.counters.starts, 1);
  assert.equal(f.counters.reads, 1);
}, 20_000);

it("production Managed Settings creates a masked default and permits a private custom replacement or persistent disable", async () => {
  const f = await actualRoot(true);
  const definitions = await f.settings("list-definitions", {});
  assert.equal(definitions.value.definitions.filter((row: any) => row.key === HEADLESS_MESSAGE_KEY_SETTING).length, 1);
  const initial = await f.settings("read", { keys: [HEADLESS_MESSAGE_KEY_SETTING] });
  assert.deepEqual(initial.value.values, [{ key: HEADLESS_MESSAGE_KEY_SETTING, configured: true, masked: true, maskedValue: "********" }]);
  const custom = "synthetic-custom-server-message-key-0123456789";
  const changed = await f.settings("update", { key: HEADLESS_MESSAGE_KEY_SETTING, value: custom });
  assert.equal(changed.ok, true, JSON.stringify(changed));
  assert.equal(JSON.stringify(changed).includes(custom), false);
  const read = await f.settings("read", { keys: [HEADLESS_MESSAGE_KEY_SETTING] });
  assert.equal(read.value.values[0].configured, true);
  assert.equal(JSON.stringify(read).includes(custom), false);
  assert.equal((await f.settings("clear", { key: HEADLESS_MESSAGE_KEY_SETTING })).ok, true);
  assert.equal((await f.settings("read", { keys: [HEADLESS_MESSAGE_KEY_SETTING] })).value.values[0].configured, false);
  assert.equal(f.counters.starts, 0);
});

it("production Managed Root keeps its installed-only turn owner through startup and after outward completion", async () => {
  const f = await actualRoot(true);
  const startup = f.holdInstalledStartup();
  try {
    assert.ok(f.owner.conversation);
    const prepared = await f.owner.read({ version, operation: "workflows.prepare", input: { hostIncarnationId: f.owner.hostIncarnationId,
      workspaceId: f.f.workspaceId, profileId: "builtin.workflow.conversation@1.0.0",
      source: { kind: "reviewed-execution-plan", sourceId: f.saved.planId, sourceRevision: f.saved.planRevision } } }, f.agent, f.current);
    assert.ok(prepared.ok && prepared.operation === "workflows.prepare", JSON.stringify(prepared));
    if (!prepared.ok || prepared.operation !== "workflows.prepare") throw new Error("Original workflow preparation failed.");
    assert.deepEqual(prepared.value.approvedSessionIds, [f.saved.sessionId]);
    const input = { workspaceId: f.f.workspaceId, planId: f.saved.planId, planRevision: f.saved.planRevision,
      sessionId: f.saved.sessionId, snapshotRevision: prepared.value.snapshotRevision, key: randomUUID(), text: "Synthetic request." };
    const admission = f.owner.conversation(input, f.agent, f.current);
    await startup.entered;
    assert.equal(f.counters.starts, 0, "Startup cannot dispatch a model task before original admission.");
    startup.release();
    const admitted = await admission;
    assert.ok(admitted.ok, JSON.stringify(admitted));
    if (!admitted.ok) throw new Error("Original turn admission failed.");
    assert.deepEqual(await f.owner.conversation(input, f.agent, f.current), admitted);
    assert.deepEqual(await f.owner.conversation({ ...input, text: "Changed synthetic request." }, f.agent, f.current),
      { ok: false, code: "headless.idempotency-conflict" });
    f.retireRequest();
    startup.release();
    f.release();
    for (let attempt = 0; attempt < 100; attempt++) {
      const turn = await f.saved.conversations.conversationTurnRepository.getConversationTurnById(f.f.workspaceId, admitted.value.turnId as never);
      if (turn?.status === "succeeded") break;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    const transcript = await f.saved.conversations.conversationTurnRepository.getConversationTurnById(f.f.workspaceId, admitted.value.turnId as never);
    assert.equal(transcript?.status, "succeeded");
    assert.equal(f.counters.starts, 1);
    assert.equal(f.counters.reads, 1);
    assert.ok(f.counters.installedStarts >= 1, "Readiness checks use the installed-only owner, without ordinary startup.");
    f.refreshRequest();
    const previousHost = f.owner.hostIncarnationId;
    await f.restart();
    assert.notEqual(f.owner.hostIncarnationId, previousHost);
    assert.deepEqual(await f.owner.conversation!(input, f.agent, f.current), admitted,
      "A new Root reads the original protected key and SQLite reservation without another model call.");
    assert.equal(f.counters.starts, 1);
  } finally { startup.release(); f.release(); }
}, 15_000);

it.each(["membership", "approval", "key"] as const)("production Root denies %s withdrawal before installed-only dispatch", async change => {
  const f = await actualRoot(true);
  const input = await f.command();
  if (change === "membership") {
    const member = await f.f.repositories.memberships.readMembership(f.agent); assert.ok(member);
    await f.f.repositories.memberships.saveMembership({ ...member, status: "suspended" });
  } else if (change === "approval") {
    const repository = f.saved.execution.executionApprovalRepository;
    const approval = await repository.getExecutionApprovalById(f.f.workspaceId, f.saved.approvalId); assert.ok(approval);
    await repository.saveExecutionApproval({ ...approval, approvalStatus: "revoked", revokedAt: "2026-11-28T00:00:01.000Z" });
  } else {
    assert.equal((await f.settings("clear", { key: HEADLESS_MESSAGE_KEY_SETTING })).ok, true);
  }
  const result = await f.owner.conversation!(input, f.agent, f.current);
  assert.equal(result.ok, false, JSON.stringify(result));
  assert.equal(f.counters.starts, 0);
});

it.each(["request", "host"] as const)("production Root retires abandoned %s admission during original startup", async retire => {
  const f = await actualRoot(true);
  const input = await f.command();
  const startup = f.holdInstalledStartup();
  try {
    const admission = f.owner.conversation!(input, f.agent, f.current);
    await startup.entered;
    assert.equal(f.counters.starts, 0);
    if (retire === "request") { f.retireRequest(); startup.release(); }
    else await f.host.shutdownBackgroundTasks();
    assert.equal((await admission).ok, false);
    assert.equal(f.counters.starts, 0);
    assert.equal((await f.owner.conversation!(input, f.agent, f.current)).ok, false);
  } finally { startup.release(); f.release(); }
}, 15_000);
