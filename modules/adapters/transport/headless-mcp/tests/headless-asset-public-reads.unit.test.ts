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
import {createLocalWorkspaceRepository, createLocalWorkspaceSystemPackActivationRepository} from "../../../persistence/workspace";
import {createDesktopHeadlessClientAuthority} from "../../../security/headless";
import {startDesktopHeadlessLoopback} from "../../headless-loopback";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_CONTRACT_VERSION as version, parseHeadlessReadRequest, type HeadlessHostIncarnationId,
  type HeadlessAssetCard, type HeadlessReadResult} from "../../../../contracts/headless";
import {createSystemFoundationWorkspaceActivation} from "../../../../application/use-cases/workspace/workspace-system-pack-activation-policy";
import {SYSTEM_FOUNDATION_CURRENT_PACK_VERSION} from "../../../../application/services/asset-packs/system-packs/system-foundation-pack.constants";
import {composeHeadlessAssetMetadata} from "../../../../hosts/shared/composition/headlessAssetMetadata";
import {composeDesktopHeadlessReads} from "../../../../hosts/desktop/composition/composeDesktopHeadlessReads";
import {composeManagedAgentReads} from "../../../../hosts/server/composition/composeManagedAgentReads";

const entrypoint = path.resolve("modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts");
const organizationId = createOrganizationId("mcp-asset-org"), workspaceId = createWorkspaceId("mcp-asset-workspace");
const hostIncarnationId = randomUUID() as HeadlessHostIncarnationId;
const at = "2026-11-30T00:00:00.000Z", cursor = "q".repeat(4096);
const identity = {organizationId, principalId: "synthetic.asset-owner", purpose: "plan-review" as const, registeredClientId: "synthetic.asset-client"};
const target = {hostIncarnationId, workspaceId};
function resultText(result: Awaited<ReturnType<Client["callTool"]>>) {
  const block = result.content?.[0]; assert.equal(block?.type, "text");
  if (block?.type !== "text") throw new Error("Expected a text result.");
  return JSON.parse(block.text) as HeadlessReadResult;
}

async function fixture() {
  const documents = createInMemoryStructuredDocumentStore().forOrganization(organizationId);
  const workspaces = createLocalWorkspaceRepository({rootDirectory: "synthetic-root", documents});
  await workspaces.saveWorkspace({workspaceId, organizationId, displayName: "Asset fixture", status: "active", createdAt: at, updatedAt: at});
  await createLocalWorkspaceSystemPackActivationRepository({rootDirectory: "synthetic-root", documents})
    .saveWorkspaceSystemPackActivation(createSystemFoundationWorkspaceActivation(workspaceId, at, undefined, SYSTEM_FOUNDATION_CURRENT_PACK_VERSION));
  const state = {allowed: true, opens: 0, invalid: false, cursorMode: false, cursorAsset: undefined as HeadlessAssetCard | undefined};
  const authorization = {async authorizeWorkspaceOperation() {if (!state.allowed) throw new Error("Synthetic permission denial.");}};
  const owner = await composeHeadlessAssetMetadata(documents, "synthetic-root", {
    async authorize(id, _operation, scope) {assert.equal(id, workspaceId); assert.equal(scope, "asset:read");
      if (!state.allowed) throw new Error("Synthetic permission denial.");},
  });
  const getAssetMetadata = async () => {state.opens++; return {async execute(request: unknown, context: Parameters<typeof owner.execute>[1]) {
    const captured = parseHeadlessReadRequest(request, hostIncarnationId), parsed = captured.ok ? captured.request : undefined;
    if (state.cursorMode && parsed?.operation === "assets.list") {
      assert.ok(parsed.input.cursor === undefined || parsed.input.cursor === cursor);
      assert.ok(state.cursorAsset);
      return {ok: true as const, operation: "assets.list" as const, value: {workspaceId, assets: parsed.input.cursor ? [] : [state.cursorAsset], availability: "workspace-effective" as const,
        executionReadiness: "not-checked" as const, ...(parsed.input.cursor ? {} : {nextCursor: cursor})}};
    }
    const reply = await owner.execute(request, context);
    if (state.invalid && reply.ok) {
      if (reply.operation === "assets.list") return {...reply, value: {...reply.value, privatePath: "synthetic-private"}};
      return {...reply, value: {...reply.value, privatePath: "synthetic-private"}};
    }
    return reply;
  }};};
  const unexpected = () => assert.fail("Metadata must not initialize system execution or providers.");
  return {documents, workspaces, state, authorization, getAssetMetadata, unexpected};
}

async function assertAssetTools(client: Client, f: Awaited<ReturnType<typeof fixture>>) {
  const tools = (await client.listTools()).tools;
  const tool = tools.find(row => row.name === "aisb_asset_metadata");
  assert.ok(tool); assert.equal(tool.annotations?.readOnlyHint, true); assert.equal(tool.annotations?.destructiveHint, false);
  assert.equal(tools.some(row => row.name === "aisb_send_approved_turn"), false);
  const call = async (selection: unknown, extra = {}) => resultText(await client.callTool({name: "aisb_asset_metadata", arguments: {...target, selection, ...extra}}));
  const page = await call({kind: "list", limit: 1}); assert.ok(page.ok && page.operation === "assets.list");
  assert.equal(page.value.assets.length, 1); assert.equal(page.value.availability, "workspace-effective");
  assert.equal(page.value.executionReadiness, "not-checked");
  const ref = page.value.assets[0]!.definitionRef;
  const record = await call({kind: "definition", definitionRef: ref}); assert.ok(record.ok && record.operation === "assets.read");
  assert.deepEqual(record.value.asset.definitionRef, ref); assert.equal(record.value.configurationValues, "not-included");
  assert.equal(record.value.detailScope, "planning-summary");
  const missing = await call({kind: "definition", definitionRef: {...ref, version: "99.99.99"}});
  assert.deepEqual(missing, {ok: false, code: "headless.not-found"});
  const before = f.state.opens;
  for (const selection of [{kind: "list", limit: 33}, {kind: "list", cursor: "q".repeat(8193)},
    {kind: "definition", definitionRef: {kind: ref.kind, id: ref.id}},
    {kind: "definition", definitionRef: {...ref, localPath: "synthetic-private"}}, {kind: "install", definitionRef: ref}])
    assert.equal((await client.callTool({name: "aisb_asset_metadata", arguments: {...target, selection}})).isError, true);
  assert.equal(f.state.opens, before, "Schema denials must not reach the original Asset owner.");
  assert.deepEqual(await call({kind: "list", limit: 1}, {workspaceId: createWorkspaceId("foreign-workspace")}), {ok: false, code: "headless.forbidden"});
  assert.equal(f.state.opens, before);
  f.state.allowed = false;
  assert.deepEqual(await call({kind: "list", limit: 1}), {ok: false, code: "headless.forbidden"});
  assert.equal(f.state.opens, before); f.state.allowed = true;
  f.state.invalid = true;
  assert.deepEqual(await call({kind: "list", limit: 1}), {ok: false, code: "headless.unavailable"});
  f.state.invalid = false; f.state.cursorMode = true; f.state.cursorAsset = page.value.assets[0]!;
  const opaque = await call({kind: "list", limit: 1}); assert.ok(opaque.ok && opaque.operation === "assets.list");
  assert.equal(opaque.value.nextCursor, cursor);
  const next = await call({kind: "list", limit: 1, cursor}); assert.ok(next.ok && next.operation === "assets.list");
  assert.equal(next.value.nextCursor, undefined);
  const described = resultText(await client.callTool({name: "aisb_host_describe", arguments: {}}));
  assert.ok(described.ok && described.operation === "host.describe"); assert.ok(described.value.operations.includes("assets.list"));
}

test("official MCP client reaches paired Desktop original workspace asset owner without mutation", {timeout: 45_000}, async () => {
  const f = await fixture();
  const registrations = createDesktopHeadlessClientAuthority({documents: f.documents, identity,
    canReadWorkspace: async () => f.state.allowed, canReviewPlans: async () => f.state.allowed});
  const read = composeDesktopHeadlessReads({hostIncarnationId, identity, workspaceRepository: f.workspaces,
    authorization: f.authorization, getUseCases: f.unexpected, getAssetMetadata: f.getAssetMetadata, isOpen: () => true});
  const connector = await startDesktopHeadlessLoopback({registrations, read,
    planReview: {hostIncarnationId, execute: async () => ({ok: false, code: "headless.forbidden"})}});
  const client = new Client({name: "asset-desktop-fixture", version: "1.0.0"});
  try {
    const pending = await registrations.beginPairing(workspaceId, () => true, "plan-review"); assert.equal(pending.status, "ready");
    const paired = await registrations.completePairing(pending.pairingCode); assert.equal(paired.status, "paired");
    await client.connect(new StdioClientTransport({command: process.execPath, args: ["--import", "tsx", entrypoint], stderr: "ignore", maxBufferSize: 256 * 1024,
      env: {AISB_HEADLESS_ENDPOINT: connector.endpoint, AISB_HEADLESS_FINGERPRINT: connector.fingerprint,
        AISB_HEADLESS_CREDENTIAL: paired.credential, AISB_HEADLESS_ENABLE_PLAN_REVIEW: "1", TSX_DISABLE_CACHE: "1"}}));
    await assertAssetTools(client, f);
  } finally {await client.close(); await connector.close();}
});

test("official MCP client reaches Managed original asset owner over verified TLS and exact context", {timeout: 45_000}, async () => {
  const f = await fixture();
  const read = composeManagedAgentReads({hostIncarnationId, contexts: {getCurrentOrganizationContext: () => identity},
    workspaces: f.workspaces, authorization: f.authorization, getAssetMetadata: f.getAssetMetadata,
    systems: {listTemplates: {execute: f.unexpected}, read: {execute: f.unexpected}}});
  const directory = await mkdtemp(path.join(tmpdir(), "mcp-asset-ca-"));
  const certificate = await selfsigned.generate([{name: "commonName", value: "127.0.0.1"}], {
    keySize: 2048, extensions: [{name: "subjectAltName", altNames: [{type: 7, ip: "127.0.0.1"}]}],
  });
  const ca = path.join(directory, "synthetic-ca.pem"); await writeFile(ca, certificate.cert, {flag: "wx"});
  const requests: string[] = [];
  const server = createServer({key: certificate.private, cert: certificate.cert}, (request, response) => {
    let body = "";
    request.on("data", chunk => {body += String(chunk);});
    request.on("end", () => {void (async () => {
      assert.equal(request.url, "/api/headless/agent/read"); assert.equal(request.method, "POST");
      assert.equal(request.headers["x-organization-id"], organizationId);
      assert.equal(request.headers.authorization, "Bearer synthetic-asset-bearer");
      const captured = parseHeadlessReadRequest(JSON.parse(body), hostIncarnationId); assert.ok(captured.ok);
      const input = captured.request; requests.push(input.operation);
      const result = await read(input, identity, () => true);
      const payload = JSON.stringify(result);
      response.writeHead(result.ok ? 200 : result.code === "headless.forbidden" ? 403 : result.code === "headless.not-found" ? 404 : 503,
        {"Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(payload)}).end(payload);
    })().catch(error => {response.destroy(error);});});
  });
  const client = new Client({name: "asset-managed-fixture", version: "1.0.0"});
  try {
    await new Promise<void>((resolve, reject) => {server.once("error", reject); server.listen(0, "127.0.0.1", resolve);});
    const address = server.address(); assert.ok(address && typeof address !== "string");
    await client.connect(new StdioClientTransport({command: process.execPath, args: ["--import", "tsx", entrypoint], stderr: "ignore", maxBufferSize: 256 * 1024,
      env: {AISB_HEADLESS_MODE: "managed", AISB_HEADLESS_MANAGED_ORIGIN: `https://127.0.0.1:${address.port}`,
        AISB_HEADLESS_MANAGED_CREDENTIAL: "synthetic-asset-bearer", AISB_HEADLESS_MANAGED_ORGANIZATION_ID: organizationId,
        AISB_HEADLESS_MANAGED_WORKSPACE_ID: workspaceId, AISB_HEADLESS_ENABLE_PLAN_REVIEW: "1", NODE_EXTRA_CA_CERTS: ca, TSX_DISABLE_CACHE: "1"}}));
    await assertAssetTools(client, f);
    assert.ok(requests.includes("assets.list") && requests.includes("assets.read") && requests.includes("host.describe"));
    assert.equal(requests.some(operation => !["assets.list", "assets.read", "host.describe"].includes(operation)), false);
  } finally {
    await client.close();
    if (server.listening) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    assert.equal(path.dirname(directory), path.resolve(tmpdir())); assert.ok(path.basename(directory).startsWith("mcp-asset-ca-"));
    await rm(directory, {recursive: true, force: true});
  }
});

test("asset forwarder denies cancellation queued at real HTTPS response settlement", {timeout: 30_000}, async () => {
  const {createHeadlessMcpReadForwarder} = await import(pathToFileURL(path.resolve("modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts")).href);
  const f = await fixture();
  const registrations = createDesktopHeadlessClientAuthority({documents: f.documents, identity,
    canReadWorkspace: async () => true, canReviewPlans: async () => true});
  const read = composeDesktopHeadlessReads({hostIncarnationId, identity, workspaceRepository: f.workspaces,
    authorization: f.authorization, getUseCases: f.unexpected, getAssetMetadata: f.getAssetMetadata, isOpen: () => true});
  const connector = await startDesktopHeadlessLoopback({registrations, read,
    planReview: {hostIncarnationId, execute: async () => ({ok: false, code: "headless.forbidden"})}});
  const original = https.request;
  try {
    const pending = await registrations.beginPairing(workspaceId, () => true, "plan-review"); assert.equal(pending.status, "ready");
    const paired = await registrations.completePairing(pending.pairingCode); assert.equal(paired.status, "paired");
    const forward = createHeadlessMcpReadForwarder(connector.endpoint, connector.fingerprint, paired.credential, false, false, false, true);
    assert.equal(typeof forward, "function");
    const list = {version, operation: "assets.list", input: {...target, limit: 1}} as const;
    const first: HeadlessReadResult = await forward(list); assert.ok(first.ok && first.operation === "assets.list");
    const point = {version, operation: "assets.read", input: {...target, definitionRef: first.value.assets[0]!.definitionRef}} as const;
    let controller: AbortController | undefined, cancel = false, settlements = 0;
    // Keep the real pinned TLS socket, body decoder and response limits. Register
    // first so cancellation queues immediately before sendRead's continuation.
    https.request = ((...args: unknown[]) => {
      const callback = args[2]; assert.equal(typeof callback, "function");
      args[2] = (response: IncomingMessage) => {
        response.once("end", () => {settlements++; if (cancel) queueMicrotask(() => controller!.abort());});
        (callback as (response: IncomingMessage) => void)(response);
      };
      return Reflect.apply(original, https, args);
    }) as typeof https.request;
    syncBuiltinESMExports();
    for (const request of [list, point]) for (cancel of [false, true]) {
      controller = new AbortController();
      const result: HeadlessReadResult = await forward(request, controller.signal);
      assert.equal(controller.signal.aborted, cancel);
      if (cancel) assert.deepEqual(result, {ok: false, code: "headless.unavailable"}, request.operation);
      else assert.ok(result.ok && result.operation === request.operation);
    }
    assert.equal(settlements, 4);
  } finally {https.request = original; syncBuiltinESMExports(); await connector.close();}
});
