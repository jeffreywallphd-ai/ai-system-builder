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
import {createDesktopHeadlessClientAuthority} from "../../../security/headless";
import {startDesktopHeadlessLoopback} from "../../headless-loopback";
import {composeDesktopHeadlessReads} from "../../../../hosts/desktop/composition/composeDesktopHeadlessReads";
import {composeManagedAgentReads} from "../../../../hosts/server/composition/composeManagedAgentReads";
import {composeHeadlessAssetPlanInputs} from "../../../../hosts/shared/composition/headlessAssetPlanInputs";
import {createAssetPreviewFixture, organizationId, workspaceId, hostIncarnationId} from "../../../../hosts/shared/composition/tests/headless-asset-composition-fixture";
import {HEADLESS_CONTRACT_VERSION as version, parseHeadlessReadRequest, type HeadlessReadResult} from "../../../../contracts/headless";
const entrypoint = path.resolve("modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts"), target = {hostIncarnationId, workspaceId};
function resultText(result: Awaited<ReturnType<Client["callTool"]>>) {
  const block = result.content?.[0]; assert.equal(block?.type, "text"); if (block?.type !== "text") throw new Error("Expected text");
  return JSON.parse(block.text) as HeadlessReadResult;
}
async function fixture() {
  const f = await createAssetPreviewFixture(), state = {opens: 0, write: true};
  const identity = {...f.identity, registeredClientId: randomUUID()};
  const authorization = {async authorizeWorkspaceOperation(input: Parameters<typeof f.authorization.authorizeWorkspaceOperation>[0]) {
    if (input.requiredScopes.includes("asset:write") && !state.write) throw new Error("Synthetic write denial");
    await f.authorization.authorizeWorkspaceOperation(input);
  }};
  const owner = composeHeadlessAssetPlanInputs(f.documents, "synthetic-preview-root", {async authorize(id, _op, scope) {
    assert.equal(id, workspaceId); if (!f.state.allowed || scope === "asset:write" && !state.write) throw new Error("Synthetic scope denial");
  }});
  const getAssetPlanInputs = async () => {state.opens++; return owner;};
  return {f, state, identity, authorization, getAssetPlanInputs};
}
async function assertInputs(client: Client, t: Awaited<ReturnType<typeof fixture>>) {
  const tool = (await client.listTools()).tools.find(row => row.name === "aisb_asset_metadata"); assert.ok(tool);
  assert.equal(tool.annotations?.readOnlyHint, true); assert.equal(tool.annotations?.destructiveHint, false);
  const call = async (selection: unknown, extra = {}) => resultText(await client.callTool({name: "aisb_asset_metadata", arguments: {...target, selection, ...extra}}));
  const plans = await call({kind: "plan-inputs", query: {kind: "plans", limit: 1}}); assert.ok(plans.ok && plans.operation === "assets.plan-inputs" && plans.value.kind === "plans", JSON.stringify(plans));
  assert.equal(plans.value.plans[0].planId, "plan.data");
  const plan = await call({kind: "plan-inputs", query: {kind: "plan", planId: plans.value.plans[0].planId}}); assert.ok(plan.ok && plan.operation === "assets.plan-inputs" && plan.value.kind === "plan");
  assert.equal(plan.value.plan.nodes[0].projectionId, "projection.data");
  const projections = await call({kind: "plan-inputs", query: {kind: "projections", limit: 1}}); assert.ok(projections.ok && projections.operation === "assets.plan-inputs" && projections.value.kind === "projections");
  assert.equal(projections.value.projections[0].projectionId, "projection.data");
  const prepared = await call({kind: "prepare-plan-change", idempotencyKey: randomUUID(), change: {kind: "create", name: "Report"}});
  assert.ok(prepared.ok && prepared.operation === "assets.prepare-plan-change", JSON.stringify(prepared)); assert.equal(prepared.value.approval, "required");
  assert.equal(prepared.value.effects, "none"); assert.match(prepared.value.proposal.sourceFingerprint, /^sha256:[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify([plans, plan, projections, prepared]), /Private|projectedFields|configuration|provenance/);
  const opens = t.state.opens;
  for (const selection of [{kind: "plan-inputs", query: {kind: "plans", limit: 33}}, {kind: "plan-inputs", query: {kind: "plan", planId: "plan.data", source: "Forbidden"}},
    {kind: "prepare-plan-change", idempotencyKey: randomUUID(), change: {kind: "execute", planId: "plan.data"}},
    {kind: "prepare-plan-change", idempotencyKey: randomUUID(), change: {kind: "create", name: "Report", approved: true}}])
    assert.equal((await client.callTool({name: "aisb_asset_metadata", arguments: {...target, selection}})).isError, true);
  assert.equal(t.state.opens, opens);
  assert.deepEqual(await call({kind: "plan-inputs", query: {kind: "plans"}}, {workspaceId: "other-workspace"}), {ok: false, code: "headless.forbidden"});
  t.state.write = false;
  assert.deepEqual(await call({kind: "prepare-plan-change", idempotencyKey: randomUUID(), change: {kind: "create", name: "Report"}}), {ok: false, code: "headless.forbidden"});
  assert.equal(t.state.opens, opens); assert.ok((await call({kind: "plan-inputs", query: {kind: "plans"}})).ok);
  t.f.state.allowed = false;
  assert.deepEqual(await call({kind: "plan-inputs", query: {kind: "plans"}}), {ok: false, code: "headless.forbidden"});
  assert.equal(t.f.state.modelReads, 0); assert.equal(t.f.state.writes, 0);
}
async function desktop(t: Awaited<ReturnType<typeof fixture>>) {
  const registrations = createDesktopHeadlessClientAuthority({documents: t.f.registrationDocuments, identity: t.identity,
    canReadWorkspace: async () => t.f.state.allowed, canReviewPlans: async () => t.f.state.allowed});
  const read = composeDesktopHeadlessReads({hostIncarnationId, identity: t.identity, workspaceRepository: t.f.workspaces,
    authorization: t.authorization, getUseCases: t.f.unexpected, getAssetPlanInputs: t.getAssetPlanInputs, isOpen: () => t.f.state.live});
  const connector = await startDesktopHeadlessLoopback({registrations, read,
    planReview: {hostIncarnationId, execute: async () => ({ok: false, code: "headless.forbidden"})}});
  const pending = await registrations.beginPairing(workspaceId, () => true, "plan-review"); assert.equal(pending.status, "ready");
  const paired = await registrations.completePairing(pending.pairingCode); assert.equal(paired.status, "paired");
  return {connector, paired};
}
test("official SDK uses both new read operations through the paired Desktop broker without mutation", {timeout: 45_000}, async () => {
  const t = await fixture(), {connector, paired} = await desktop(t), client = new Client({name: "plan-inputs-desktop", version: "1.0.0"});
  try {
    await client.connect(new StdioClientTransport({command: process.execPath, args: ["--import", "tsx", entrypoint], stderr: "ignore", maxBufferSize: 256 * 1024,
      env: {AISB_HEADLESS_ENDPOINT: connector.endpoint, AISB_HEADLESS_FINGERPRINT: connector.fingerprint, AISB_HEADLESS_CREDENTIAL: paired.credential,
        AISB_HEADLESS_ENABLE_PLAN_REVIEW: "1", TSX_DISABLE_CACHE: "1"}}));
    await assertInputs(client, t);
  } finally {await client.close(); await connector.close();}
});
test("official SDK uses Managed original input owners over verified TLS and current context", {timeout: 45_000}, async () => {
  const t = await fixture(), read = composeManagedAgentReads({hostIncarnationId, contexts: {getCurrentOrganizationContext: () => t.identity},
    workspaces: t.f.workspaces, authorization: t.authorization, getAssetPlanInputs: t.getAssetPlanInputs,
    systems: {listTemplates: {execute: t.f.unexpected}, read: {execute: t.f.unexpected}}});
  const directory = await mkdtemp(path.join(tmpdir(), "mcp-plan-inputs-ca-"));
  const certificate = await selfsigned.generate([{name: "commonName", value: "127.0.0.1"}], {keySize: 2048,
    extensions: [{name: "subjectAltName", altNames: [{type: 7, ip: "127.0.0.1"}]}]});
  const ca = path.join(directory, "synthetic-ca.pem"); await writeFile(ca, certificate.cert, {flag: "wx"});
  const operations: string[] = [];
  const server = createServer({key: certificate.private, cert: certificate.cert}, (request, response) => {
    let body = ""; request.on("data", chunk => {body += String(chunk);});
    request.on("end", () => {void (async () => {
      assert.equal(request.url, "/api/headless/agent/read"); assert.equal(request.headers["x-organization-id"], organizationId);
      assert.equal(request.headers.authorization, "Bearer synthetic-plan-input-bearer");
      const parsed = parseHeadlessReadRequest(JSON.parse(body), hostIncarnationId); assert.ok(parsed.ok); operations.push(parsed.request.operation);
      const result = await read(parsed.request, t.identity, () => t.f.state.live), payload = JSON.stringify(result);
      response.writeHead(result.ok ? 200 : result.code === "headless.forbidden" ? 403 : result.code === "headless.not-found" ? 404 : 503,
        {"Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(payload)}).end(payload);
    })().catch(error => response.destroy(error));});
  });
  const client = new Client({name: "plan-inputs-managed", version: "1.0.0"});
  try {
    await new Promise<void>((resolve, reject) => {server.once("error", reject); server.listen(0, "127.0.0.1", resolve);});
    const address = server.address(); assert.ok(address && typeof address !== "string");
    await client.connect(new StdioClientTransport({command: process.execPath, args: ["--import", "tsx", entrypoint], stderr: "ignore", maxBufferSize: 256 * 1024,
      env: {AISB_HEADLESS_MODE: "managed", AISB_HEADLESS_MANAGED_ORIGIN: `https://127.0.0.1:${address.port}`, AISB_HEADLESS_MANAGED_CREDENTIAL: "synthetic-plan-input-bearer",
        AISB_HEADLESS_MANAGED_ORGANIZATION_ID: organizationId, AISB_HEADLESS_MANAGED_WORKSPACE_ID: workspaceId,
        AISB_HEADLESS_ENABLE_PLAN_REVIEW: "1", NODE_EXTRA_CA_CERTS: ca, TSX_DISABLE_CACHE: "1"}}));
    await assertInputs(client, t); assert.ok(operations.includes("assets.plan-inputs") && operations.includes("assets.prepare-plan-change"));
  } finally {
    await client.close(); if (server.listening) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    assert.equal(path.dirname(directory), path.resolve(tmpdir())); assert.ok(path.basename(directory).startsWith("mcp-plan-inputs-ca-"));
    await rm(directory, {recursive: true, force: true});
  }
});
test("new input and preparation replies stop after real HTTPS settlement cancellation", {timeout: 30_000}, async () => {
  const {createHeadlessMcpReadForwarder} = await import(pathToFileURL(path.resolve("modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts")).href);
  const t = await fixture(), {connector, paired} = await desktop(t), original = https.request;
  try {
    const forward = createHeadlessMcpReadForwarder(connector.endpoint, connector.fingerprint, paired.credential, false, false, false, true);
    const requests = [{version, operation: "assets.plan-inputs", input: {...target, selection: {kind: "plans"}}},
      {version, operation: "assets.prepare-plan-change", input: {...target, idempotencyKey: randomUUID(), change: {kind: "create", name: "Report"}}}] as const;
    let controller: AbortController | undefined, cancel = false, settlements = 0;
    https.request = ((...args: unknown[]) => {const callback = args[2]; assert.equal(typeof callback, "function");
      args[2] = (response: IncomingMessage) => {response.once("end", () => {settlements++; if (cancel) queueMicrotask(() => controller!.abort());});
        (callback as (response: IncomingMessage) => void)(response);}; return Reflect.apply(original, https, args);}) as typeof https.request;
    syncBuiltinESMExports();
    for (const request of requests) for (cancel of [false, true]) {
      controller = new AbortController(); const result: HeadlessReadResult = await forward(request, controller.signal);
      if (cancel) assert.deepEqual(result, {ok: false, code: "headless.unavailable"}); else assert.ok(result.ok, JSON.stringify(result));
    }
    assert.equal(settlements, 4); assert.equal(t.f.state.modelReads, 0); assert.equal(t.f.state.writes, 0);
  } finally {https.request = original; syncBuiltinESMExports(); await connector.close();}
});
