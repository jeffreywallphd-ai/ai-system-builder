import assert from "node:assert/strict";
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
import {createDesktopHeadlessClientAuthority} from "../../../security/headless";
import {startDesktopHeadlessLoopback} from "../../headless-loopback";
import {parseHeadlessReadRequest, type HeadlessReadResult} from "../../../../contracts/headless";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {composeDesktopHeadlessReads} from "../../../../hosts/desktop/composition/composeDesktopHeadlessReads";
import {composeManagedAgentReads} from "../../../../hosts/server/composition/composeManagedAgentReads";
import {createAssetPreviewFixture, workflowCandidate, formCandidate, previewRequest, hostIncarnationId, workspaceId, organizationId, assetRef} from "../../../../hosts/shared/composition/tests/headless-asset-composition-fixture";

const entrypoint = path.resolve("modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts"), target = {hostIncarnationId, workspaceId};
function resultText(result: Awaited<ReturnType<Client["callTool"]>>) {
  const block = result.content?.[0]; assert.equal(block?.type, "text");
  if (block?.type !== "text") throw new Error("Expected a text result.");
  return JSON.parse(block.text) as HeadlessReadResult;
}
async function assertPreviewTool(client: Client, f: Awaited<ReturnType<typeof createAssetPreviewFixture>>, expectedToolCount: number) {
  const tools = (await client.listTools()).tools, tool = tools.find(tool => tool.name === "aisb_asset_metadata");
  assert.ok(tool); assert.equal(tool.annotations?.readOnlyHint, true); assert.equal(tool.annotations?.destructiveHint, false);
  assert.equal(tools.length, expectedToolCount); assert.equal(tools.some(tool => tool.name === "aisb_send_approved_turn"), false);
  const call = async (preview: unknown, extra = {}) => resultText(await client.callTool({name: "aisb_asset_metadata", arguments: {...target, ...extra, selection: {kind: "composition-preview", preview}}}));
  for (const preview of [{kind: "candidate", candidate: workflowCandidate()}, {kind: "candidate", candidate: formCandidate()}, f.savedRequest.input.selection]) {
    const result = await call(preview); assert.ok(result.ok && result.operation === "assets.preview-composition", JSON.stringify(result));
    assert.equal(result.value.planningStatus, "valid"); assert.equal(result.value.effects, "none"); assert.equal(result.value.executionReadiness, "not-checked");
    assert.doesNotMatch(JSON.stringify(result), /Private|configurationValues|sourceArtifact|implementationDraftId/);
  }
  const candidate = workflowCandidate(), alternatives = {...candidate, substitutions: [{nodeId: "format", definitionRef: assetRef("example.report")}]};
  const invalid = await call({kind: "candidate", candidate: alternatives}); assert.ok(invalid.ok && invalid.operation === "assets.preview-composition");
  assert.equal(invalid.value.substitutions[0]!.planningStatus, "invalid"); assert.ok(invalid.value.substitutions[0]!.issueCodes.length);
  const missing = await call({kind: "saved-plan", planId: "plan.absent"}); assert.deepEqual(missing, {ok: false, code: "headless.not-found"});
  const before = f.state.opens;
  for (const preview of [{kind: "candidate", candidate: {...candidate, nodes: Array(65).fill(candidate.nodes[0])}},
    {kind: "candidate", candidate: {...candidate, nodes: [{nodeId: "a", definitionRef: {kind: "asset-definition", id: "example.data"}}]}},
    {kind: "candidate", candidate: {...candidate, nodes: [{...candidate.nodes[0], configuration: {apiKey: "synthetic-private"}}]}},
    {kind: "candidate", candidate: {...candidate, runtimeReady: true}}, {kind: "saved-plan", planId: "plan.data", publish: true}]) {
    const response = await client.callTool({name: "aisb_asset_metadata", arguments: {...target, selection: {kind: "composition-preview", preview}}});
    if (!response.isError) assert.equal(resultText(response).ok, false);
  }
  assert.equal(f.state.opens, before, "Rejected schema or closed-contract input must not reach the owner.");
  assert.deepEqual(await call({kind: "candidate", candidate}, {workspaceId: createWorkspaceId("foreign")}), {ok: false, code: "headless.forbidden"});
  assert.equal(f.state.opens, before);
  f.state.modelAllowed = false;
  const modelReads = f.state.modelReads;
  assert.deepEqual(await call({kind: "candidate", candidate: {...candidate, substitutions: [{nodeId: "format", definitionRef: assetRef("conversation.message-composer")}]}}),
    {ok: false, code: "headless.forbidden"});
  assert.equal(f.state.opens, before); assert.equal(f.state.modelReads, modelReads);
  const model = {...candidate, nodes: [{nodeId: "composer", definitionRef: assetRef("conversation.message-composer") }], roots: ["composer"], bindings: []};
  assert.deepEqual(await call({kind: "candidate", candidate: model}), {ok: false, code: "headless.forbidden"});
  assert.equal(f.state.opens, before); f.state.modelAllowed = true;
  f.state.allowed = false; assert.deepEqual(await call({kind: "candidate", candidate}), {ok: false, code: "headless.forbidden"});
  assert.equal(f.state.opens, before); f.state.allowed = true;
  f.state.replyOverride = {ok: true, operation: "assets.preview-composition", value: {privatePath: "synthetic-private"}};
  assert.deepEqual(await call({kind: "candidate", candidate}), {ok: false, code: "headless.unavailable"});
  assert.equal(f.state.writes, 0); assert.deepEqual(await f.plans.readAssetCompositionPlanRecord(workspaceId, f.plan.planId), f.plan);
}

test("official SDK Desktop preview uses paired authority and original readonly workspace composition", {timeout: 45_000}, async () => {
  const f = await createAssetPreviewFixture();
  const registrations = createDesktopHeadlessClientAuthority({documents: f.registrationDocuments, identity: f.identity,
    canReadWorkspace: async () => f.state.allowed, canReviewPlans: async () => f.state.allowed});
  const read = composeDesktopHeadlessReads({hostIncarnationId, identity: f.identity, workspaceRepository: f.workspaces,
    authorization: f.authorization, getUseCases: f.unexpected, getAssetCompositionPreview: f.getAssetCompositionPreview, isOpen: () => f.state.live});
  const connector = await startDesktopHeadlessLoopback({registrations, read,
    planReview: {hostIncarnationId, execute: async () => ({ok: false, code: "headless.forbidden"})}});
  const client = new Client({name: "preview-desktop-fixture", version: "1.0.0"});
  try {
    const pending = await registrations.beginPairing(workspaceId, () => true, "plan-review"); assert.equal(pending.status, "ready");
    const paired = await registrations.completePairing(pending.pairingCode); assert.equal(paired.status, "paired");
    await client.connect(new StdioClientTransport({command: process.execPath, args: ["--import", "tsx", entrypoint], stderr: "ignore", maxBufferSize: 256 * 1024,
      env: {AISB_HEADLESS_ENDPOINT: connector.endpoint, AISB_HEADLESS_FINGERPRINT: connector.fingerprint, AISB_HEADLESS_CREDENTIAL: paired.credential,
        AISB_HEADLESS_ENABLE_PLAN_REVIEW: "1", TSX_DISABLE_CACHE: "1"}}));
    await assertPreviewTool(client, f, 32);
  } finally {await client.close(); await connector.close();}
});

test("official SDK Managed preview preserves verified TLS and original organization context", {timeout: 45_000}, async () => {
  const f = await createAssetPreviewFixture(), requests: string[] = [];
  const read = composeManagedAgentReads({hostIncarnationId, contexts: {getCurrentOrganizationContext: () => f.identity}, workspaces: f.workspaces,
    authorization: f.authorization, getAssetCompositionPreview: f.getAssetCompositionPreview, systems: {listTemplates: {execute: f.unexpected}, read: {execute: f.unexpected}}});
  const directory = await mkdtemp(path.join(tmpdir(), "mcp-preview-ca-"));
  const certificate = await selfsigned.generate([{name: "commonName", value: "127.0.0.1"}], {keySize: 2048,
    extensions: [{name: "subjectAltName", altNames: [{type: 7, ip: "127.0.0.1"}]}]});
  const ca = path.join(directory, "synthetic-ca.pem"); await writeFile(ca, certificate.cert, {flag: "wx"});
  const server = createServer({key: certificate.private, cert: certificate.cert}, (request, response) => {
    let body = ""; request.on("data", chunk => {body += String(chunk);}); request.on("end", () => {void (async () => {
      assert.equal(request.method, "POST"); assert.equal(request.url, "/api/headless/agent/read");
      assert.equal(request.headers["x-organization-id"], organizationId); assert.equal(request.headers.authorization, "Bearer synthetic-preview-bearer");
      const parsed = parseHeadlessReadRequest(JSON.parse(body), hostIncarnationId); assert.ok(parsed.ok); requests.push(parsed.request.operation);
      const result = await read(parsed.request, f.identity, () => f.state.live), payload = JSON.stringify(result);
      response.writeHead(result.ok ? 200 : result.code === "headless.forbidden" ? 403 : result.code === "headless.not-found" ? 404 : 503,
        {"Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(payload)}).end(payload);
    })().catch(error => response.destroy(error));});
  });
  const client = new Client({name: "preview-managed-fixture", version: "1.0.0"});
  try {
    await new Promise<void>((resolve, reject) => {server.once("error", reject); server.listen(0, "127.0.0.1", resolve);});
    const address = server.address(); assert.ok(address && typeof address !== "string");
    await client.connect(new StdioClientTransport({command: process.execPath, args: ["--import", "tsx", entrypoint], stderr: "ignore", maxBufferSize: 256 * 1024,
      env: {AISB_HEADLESS_MODE: "managed", AISB_HEADLESS_MANAGED_ORIGIN: `https://127.0.0.1:${address.port}`, AISB_HEADLESS_MANAGED_CREDENTIAL: "synthetic-preview-bearer",
        AISB_HEADLESS_MANAGED_ORGANIZATION_ID: organizationId, AISB_HEADLESS_MANAGED_WORKSPACE_ID: workspaceId, AISB_HEADLESS_ENABLE_PLAN_REVIEW: "1", NODE_EXTRA_CA_CERTS: ca, TSX_DISABLE_CACHE: "1"}}));
    await assertPreviewTool(client, f, 25); assert.ok(requests.includes("assets.preview-composition"));
    assert.ok(requests.every(operation => operation === "assets.preview-composition"));
  } finally {
    await client.close(); if (server.listening) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    assert.equal(path.dirname(directory), path.resolve(tmpdir())); assert.ok(path.basename(directory).startsWith("mcp-preview-ca-"));
    await rm(directory, {recursive: true, force: true});
  }
});

test("preview cancellation at the real HTTPS response boundary cannot release detached output", {timeout: 30_000}, async () => {
  const {createHeadlessMcpReadForwarder} = await import(pathToFileURL(path.resolve("modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts")).href);
  const f = await createAssetPreviewFixture(), registrations = createDesktopHeadlessClientAuthority({documents: f.registrationDocuments, identity: f.identity,
    canReadWorkspace: async () => true, canReviewPlans: async () => true});
  const read = composeDesktopHeadlessReads({hostIncarnationId, identity: f.identity, workspaceRepository: f.workspaces,
    authorization: f.authorization, getUseCases: f.unexpected, getAssetCompositionPreview: f.getAssetCompositionPreview, isOpen: () => f.state.live});
  const connector = await startDesktopHeadlessLoopback({registrations, read,
    planReview: {hostIncarnationId, execute: async () => ({ok: false, code: "headless.forbidden"})}});
  const original = https.request;
  try {
    const pending = await registrations.beginPairing(workspaceId, () => true, "plan-review"); assert.equal(pending.status, "ready");
    const paired = await registrations.completePairing(pending.pairingCode); assert.equal(paired.status, "paired");
    const forward = createHeadlessMcpReadForwarder(connector.endpoint, connector.fingerprint, paired.credential, false, false, false, true);
    assert.equal(typeof forward, "function"); let cancel = false, controller = new AbortController(), settlements = 0;
    https.request = ((...args: unknown[]) => {
      const callback = args[2]; assert.equal(typeof callback, "function");
      args[2] = (response: IncomingMessage) => {response.once("end", () => {settlements++; if (cancel) queueMicrotask(() => controller.abort());});
        (callback as (response: IncomingMessage) => void)(response);};
      return Reflect.apply(original, https, args);
    }) as typeof https.request; syncBuiltinESMExports();
    for (const request of [previewRequest(), f.savedRequest]) for (cancel of [false, true]) {
      controller = new AbortController(); const result: HeadlessReadResult = await forward(request, controller.signal);
      assert.equal(controller.signal.aborted, cancel);
      if (cancel) assert.deepEqual(result, {ok: false, code: "headless.unavailable"});
      else assert.ok(result.ok && result.operation === "assets.preview-composition");
    }
    assert.equal(settlements, 4); assert.equal(f.state.writes, 0);
  } finally {https.request = original; syncBuiltinESMExports(); await connector.close();}
});
