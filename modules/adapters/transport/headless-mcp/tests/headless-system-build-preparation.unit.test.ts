import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {mkdtemp, rm, writeFile} from "node:fs/promises";
import https, {createServer} from "node:https";
import type {IncomingMessage} from "node:http";
import {syncBuiltinESMExports} from "node:module";
import {pathToFileURL} from "node:url";
import {tmpdir} from "node:os";
import path from "node:path";
import test from "node:test";
import {Client} from "@modelcontextprotocol/client";
import {StdioClientTransport} from "@modelcontextprotocol/client/stdio";
import selfsigned from "selfsigned";
import {createInMemoryStructuredDocumentStore} from "../../../persistence/shared";
import {createDesktopHeadlessClientAuthority} from "../../../security/headless";
import {startDesktopHeadlessLoopback} from "../../headless-loopback";
import {composeDesktopHeadlessReads} from "../../../../hosts/desktop/composition/composeDesktopHeadlessReads";
import {composeManagedAgentReads} from "../../../../hosts/server/composition/composeManagedAgentReads";
import type {GetHeadlessSystemBuildPreparation} from "../../../../hosts/shared/composition/headlessSystemBuildPreparation";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_CONTRACT_VERSION as version, parseHeadlessReadRequest, type HeadlessReadResult,
  type HeadlessSystemBuildPreparationRequest, type HeadlessHostIncarnationId} from "../../../../contracts/headless";
const entrypoint = path.resolve("modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts");
const hostIncarnationId = "d4a0b57c-6cf9-4f82-8b8a-e0e7b3b4e10a" as HeadlessHostIncarnationId;
const organizationId = createOrganizationId("organization.design-plan"), workspaceId = createWorkspaceId("workspace.design-plan");
const principalId = "principal.design-plan", clientId = "338f8450-d7a0-45cc-89bd-8e97889b6a55", at = "2026-12-02T16:00:00.000Z";
const target = {hostIncarnationId, workspaceId}, systemId = "system.design-plan", revisionId = "system.design-plan.r1";
const change = {systemId, baseRecordRevision: 1, baseRevisionId: revisionId, idempotencyKey: "aa3f9e7b-10c6-4699-95b3-ef04d6e19801"};
const query = {version, operation: "systems.prepare-build" as const, input: {...target, ...change}};
function value() {return {workspaceId, effects: "none" as const, approval: "required" as const, executionReadiness: "not-checked" as const,
  profile: {id: "local-desktop", label: "This computer", deploymentProfile: "local-desktop" as const},
  proposal: {request: {version, operation: "systems.request-build" as const, input: {...query.input, profileDigest: "a".repeat(64), preparationDigest: "b".repeat(64), resources: []}}, sourceFingerprint: "sha256:" + "b".repeat(64)},
  requiredScopes: ["workspace:read", "asset:read", "asset:write", "artifact:read", "artifact:write"] as const,
  summary: {instanceCount: 4, bindingCount: 0, resourceCount: 0, revisionNumber: 1}};}
function resultText(result: Awaited<ReturnType<Client["callTool"]>>) {const block = result.content?.[0]; assert.equal(block?.type, "text"); if (block?.type !== "text") throw new Error("Expected text"); return JSON.parse(block.text) as HeadlessReadResult;}
function fixture() {
  const state = {live: true, allowed: true, reads: 0, onRead: (() => {}) as () => void, wrong: false};
  const identity = {organizationId, principalId: "principal.design", registeredClientId: randomUUID(), purpose: "plan-review" as const};
  const workspaces = {async readWorkspace(id: unknown) {return id === workspaceId ? {workspaceId, organizationId, displayName: "Synthetic", status: "active" as const, createdAt: at, updatedAt: at} : undefined;}};
  const authorization = {async authorizeWorkspaceOperation() {if (!state.allowed) throw new Error("PRIVATE denied");}};
  const summary = {systemId, targetWorkspaceId: workspaceId, name: "Synthetic system", status: "validated", revision: 1, currentRevisionId: revisionId};
  const systems = {read: {async execute() {return {ok: true as const, value: summary};}}, listTemplates: {async execute() {return [];}}};
  const getInputs: GetHeadlessSystemBuildPreparation = async () => ({async execute(raw) {
    const parsed = parseHeadlessReadRequest(raw, hostIncarnationId); assert.ok(parsed.ok && parsed.request.operation === query.operation);
    state.reads++; state.onRead(); const prepared = value();
    if (state.wrong) prepared.proposal.request.input.systemId = "system.foreign";
    return {ok: true, value: prepared} as never;
  }});
  return {state, identity, workspaces, authorization, systems, getInputs};
}
async function desktop(f: ReturnType<typeof fixture>) {
  const registrations = createDesktopHeadlessClientAuthority({documents: createInMemoryStructuredDocumentStore().forOrganization(organizationId), identity: f.identity,
    canReadWorkspace: async () => f.state.allowed, canReviewPlans: async () => f.state.allowed});
  const read = composeDesktopHeadlessReads({hostIncarnationId, identity: f.identity, workspaceRepository: f.workspaces, authorization: f.authorization,
    getUseCases: () => f.systems as never, getSystemBuildPreparation: f.getInputs, isOpen: () => f.state.live});
  const connector = await startDesktopHeadlessLoopback({registrations, read, planReview: {hostIncarnationId, execute: async () => ({ok: false, code: "headless.forbidden"})}});
  const pending = await registrations.beginPairing(workspaceId, () => true, "plan-review"); assert.equal(pending.status, "ready");
  const paired = await registrations.completePairing(pending.pairingCode); assert.equal(paired.status, "paired"); return {connector, paired};
}
async function assertInputs(client: Client, f: ReturnType<typeof fixture>) {
  const listed = await client.listTools(), tool = listed.tools.find(tool => tool.name === "aisb_read_system");
  assert.ok(tool); assert.equal(listed.nextCursor, undefined); assert.ok(listed.tools.length <= 34);
  assert.equal(tool.annotations?.readOnlyHint, true); assert.equal(tool.annotations?.destructiveHint, false);
  const call = async (buildRequest: unknown = change, extra = {}) => resultText(await client.callTool({name: "aisb_read_system", arguments: {...target, buildRequest, ...extra}}));
  const old = resultText(await client.callTool({name: "aisb_read_system", arguments: {...target, systemId}})); assert.ok(old.ok && old.operation === "systems.read");
  const good = await call(); assert.deepEqual(good, {ok: true, operation: query.operation, value: value()});
  const reads = f.state.reads;
  for (const args of [{...target}, {...target, systemId, buildRequest: change}, {...target, lifecycle: {kind: "build", buildId: "build.1"}, buildRequest: change},
    {...target, buildRequest: {...change, approved: true}}, {...target, buildRequest: {...change, profile: {id: "forged"}}}, {...target, buildRequest: change, designChange: {...change, edits: []}}])
    assert.equal((await client.callTool({name: "aisb_read_system", arguments: args})).isError, true);
  assert.equal(f.state.reads, reads);
  assert.deepEqual(await call(change, {workspaceId: "workspace.foreign"}), {ok: false, code: "headless.forbidden"});
  f.state.wrong = true; assert.deepEqual(await call(), {ok: false, code: "headless.unavailable"}); f.state.wrong = false;
  f.state.allowed = false; assert.deepEqual(await call(), {ok: false, code: "headless.forbidden"});
}

test("official SDK preserves legacy reads and exact build selectors through paired Desktop", {timeout: 45_000}, async () => {
  const f = fixture(), {connector, paired} = await desktop(f), client = new Client({name: "design-desktop", version: "1.0.0"});
  try {
    await client.connect(new StdioClientTransport({command: process.execPath, args: ["--import", "tsx", entrypoint], stderr: "ignore", maxBufferSize: 256 * 1024,
      env: {AISB_HEADLESS_ENDPOINT: connector.endpoint, AISB_HEADLESS_FINGERPRINT: connector.fingerprint, AISB_HEADLESS_CREDENTIAL: paired.credential,
        AISB_HEADLESS_ENABLE_PLAN_REVIEW: "1", TSX_DISABLE_CACHE: "1"}}));
    await assertInputs(client, f);
  } finally {await client.close(); await connector.close();}
});
test("official SDK preserves build correlation through Managed TLS and original host policy", {timeout: 45_000}, async () => {
  const f = fixture(), read = composeManagedAgentReads({hostIncarnationId, contexts: {getCurrentOrganizationContext: () => f.identity}, workspaces: f.workspaces,
    authorization: f.authorization, systems: f.systems as never, getSystemBuildPreparation: f.getInputs});
  const directory = await mkdtemp(path.join(tmpdir(), "mcp-design-ca-"));
  const certificate = await selfsigned.generate([{name: "commonName", value: "127.0.0.1"}], {keySize: 2048, extensions: [{name: "subjectAltName", altNames: [{type: 7, ip: "127.0.0.1"}]}]});
  const ca = path.join(directory, "synthetic-ca.pem"); await writeFile(ca, certificate.cert, {flag: "wx"});
  let delayedPreparations = 0;
  const server = createServer({key: certificate.private, cert: certificate.cert}, (request, response) => {
    let body = ""; request.on("data", chunk => {body += String(chunk);}); request.on("end", () => {void (async () => {
      assert.equal(request.url, "/api/headless/agent/read"); assert.equal(request.headers["x-organization-id"], organizationId); assert.equal(request.headers.authorization, "Bearer synthetic-design");
      const parsed = parseHeadlessReadRequest(JSON.parse(body), hostIncarnationId); assert.ok(parsed.ok);
      if (parsed.request.operation === "systems.prepare-build" && delayedPreparations === 0) {
        delayedPreparations++;
        // Fits the original server12s budget; exceeds the former connector5s.
        await new Promise(resolve => setTimeout(resolve, 5_500));
        if (response.destroyed) return;
      }
      const result = await read(parsed.request, f.identity, () => f.state.live), payload = JSON.stringify(result);
      response.writeHead(result.ok ? 200 : result.code === "headless.forbidden" ? 403 : 503, {"Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(payload)}).end(payload);
    })().catch(error => response.destroy(error));});
  });
  const client = new Client({name: "design-managed", version: "1.0.0"});
  try {
    await new Promise<void>((resolve, reject) => {server.once("error", reject); server.listen(0, "127.0.0.1", resolve);}); const address = server.address(); assert.ok(address && typeof address !== "string");
    await client.connect(new StdioClientTransport({command: process.execPath, args: ["--import", "tsx", entrypoint], stderr: "ignore", maxBufferSize: 256 * 1024,
      env: {AISB_HEADLESS_MODE: "managed", AISB_HEADLESS_MANAGED_ORIGIN: `https://127.0.0.1:${address.port}`, AISB_HEADLESS_MANAGED_CREDENTIAL: "synthetic-design",
        AISB_HEADLESS_MANAGED_ORGANIZATION_ID: organizationId, AISB_HEADLESS_MANAGED_WORKSPACE_ID: workspaceId, AISB_HEADLESS_ENABLE_PLAN_REVIEW: "1", NODE_EXTRA_CA_CERTS: ca, TSX_DISABLE_CACHE: "1"}}));
    await assertInputs(client, f);
    assert.equal(delayedPreparations, 1);
  } finally {
    await client.close(); if (server.listening) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    assert.equal(path.dirname(directory), path.resolve(tmpdir())); assert.ok(path.basename(directory).startsWith("mcp-design-ca-")); await rm(directory, {recursive: true, force: true});
  }
});
test("build results stop after actual HTTPS settlement cancellation and outside plan-review mode", {timeout: 30_000}, async () => {
  const {createHeadlessMcpReadForwarder} = await import(pathToFileURL(path.resolve("modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts")).href);
  const f = fixture(), {connector, paired} = await desktop(f), original = https.request;
  const request = query;
  try {
    const forward = createHeadlessMcpReadForwarder(connector.endpoint, connector.fingerprint, paired.credential, false, false, false, true);
    const ordinary = createHeadlessMcpReadForwarder(connector.endpoint, connector.fingerprint, paired.credential);
    assert.deepEqual(await ordinary(request), {ok: false, code: "headless.forbidden"}); assert.equal(f.state.reads, 0);
    let controller: AbortController | undefined, cancel = false, settlements = 0;
    https.request = ((...args: unknown[]) => {const callback = args[2]; assert.equal(typeof callback, "function");
      args[2] = (response: IncomingMessage) => {response.once("end", () => {settlements++; if (cancel) queueMicrotask(() => controller!.abort());});
        (callback as (response: IncomingMessage) => void)(response);}; return Reflect.apply(original, https, args);}) as typeof https.request;
    syncBuiltinESMExports();
    for (cancel of [false, true]) {controller = new AbortController(); const result = await forward(request, controller.signal);
      if (cancel) assert.deepEqual(result, {ok: false, code: "headless.unavailable"}); else assert.ok(result.ok, JSON.stringify(result));}
    assert.equal(settlements, 2);
  } finally {https.request = original; syncBuiltinESMExports(); await connector.close();}
});
