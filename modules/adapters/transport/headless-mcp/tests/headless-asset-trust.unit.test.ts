import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {writeFile} from "node:fs/promises";
import {createServer, request as httpsRequest, type Server} from "node:https";
import path from "node:path";
import test from "node:test";
import express from "express";
import selfsigned from "selfsigned";
import {Client} from "@modelcontextprotocol/client";
import {StdioClientTransport} from "@modelcontextprotocol/client/stdio";
import {assetDraftPublicFixture, hostIncarnationId, workspaceId} from "../../../../hosts/shared/composition/tests/headless-asset-draft-public-fixture";
import {composeDesktopHeadlessReads} from "../../../../hosts/desktop/composition/composeDesktopHeadlessReads";
import {composeManagedAgentReads} from "../../../../hosts/server/composition/composeManagedAgentReads";
import {createDesktopHeadlessClientAuthority} from "../../../security/headless";
import {startDesktopHeadlessLoopback} from "../../headless-loopback";
import {registerManagedHeadlessAgentRoutes} from "../../api-express/headless/registerManagedHeadlessAgentRoutes";
import {MANAGED_HEADLESS_AGENT_PATHS} from "../../api-express/security/apiRouteSecurityPolicy";
import {HEADLESS_CONTRACT_VERSION as version, type HeadlessReadResult} from "../../../../contracts/headless";

for (const kind of ["Desktop", "Managed"] as const) test("official MCP " + kind + " inspects exact original asset trust without executable authority", {timeout: 60_000}, async t => {
  const f = await assetDraftPublicFixture(t, kind), queries = await f.seedTrustInputs(), target = {hostIncarnationId, workspaceId};
  const state = {malformed: false, revokeAfterRead: false, routeOverride: undefined as unknown, dropPlanReview: false};
  const unexpected = (): never => assert.fail("Metadata cannot initialize systems, models, providers, builders or runtimes.");
  const getAssetTrust = async () => {const owner = f.getTrust(); return {async execute(...args: Parameters<typeof owner.execute>) {
    const result = await owner.execute(...args); if (state.revokeAfterRead) f.state.grant = false;
    return state.malformed && result.ok ? {...result, value: {...result.value, sourceCode: "Private source"}} as never : result;
  }};};
  const desktopRead = composeDesktopHeadlessReads({hostIncarnationId, identity: f.identity, workspaceRepository: f.workspaces,
    authorization: f.authorization, getUseCases: unexpected, getAssetTrust, isOpen: f.current});
  const managedRead = composeManagedAgentReads({hostIncarnationId, contexts: {getCurrentOrganizationContext: () => f.state.context},
    workspaces: f.workspaces, authorization: f.authorization, getAssetTrust, systems: {read: {execute: unexpected}, listTemplates: {execute: unexpected}}});
  const registrations = createDesktopHeadlessClientAuthority({documents: f.documents, identity: f.identity,
    canReadWorkspace: async () => f.current(), canReviewPlans: async () => f.current()});
  const client = new Client({name: "asset-trust-" + kind, version: "1.0.0"});
  let connector: Awaited<ReturnType<typeof startDesktopHeadlessLoopback>> | undefined, server: Server | undefined, closeRoutes: (() => void) | undefined;
  let directRead: (() => Promise<{status: number; body: string}>) | undefined;
  try {
    let environment: Record<string, string>;
    if (kind === "Desktop") {
      connector = await startDesktopHeadlessLoopback({registrations, read: desktopRead});
      const pending = await registrations.beginPairing(workspaceId, f.current, "plan-review"); assert.equal(pending.status, "ready");
      const paired = await registrations.completePairing(pending.pairingCode); assert.equal(paired.status, "paired");
      environment = {AISB_HEADLESS_ENDPOINT: connector.endpoint, AISB_HEADLESS_FINGERPRINT: connector.fingerprint, AISB_HEADLESS_CREDENTIAL: paired.credential};
    } else {
      const identity = {...f.identity, registeredClientId: f.registeredClientId, purpose: "plan-review" as const}, app = express();
      app.use((request, response, next) => request.headers.authorization === "Bearer synthetic-asset-trust" &&
        request.headers["x-organization-id"] === f.identity.organizationId ? next() : response.status(403).end());
      closeRoutes = registerManagedHeadlessAgentRoutes(app, () => ({hostIncarnationId, identify: () => identity,
        isCurrent: f.current, read: async (request, _identity, live) => state.routeOverride === undefined
          ? managedRead(request, identity, live) : state.routeOverride as HeadlessReadResult,
        author: async () => ({ok: false, code: "headless.forbidden"}),
        planReview: state.dropPlanReview ? undefined : (request, _identity, live) => f.managed(request, f.registration, live)}));
      const certificate = await selfsigned.generate([{name: "commonName", value: "127.0.0.1"}], {keySize: 2048,
        extensions: [{name: "subjectAltName", altNames: [{type: 7, ip: "127.0.0.1"}]}]});
      const ca = path.join(f.rootDirectory, "asset-trust-test-ca.pem"); await writeFile(ca, certificate.cert, {flag: "wx"});
      server = createServer({key: certificate.private, cert: certificate.cert}, app);
      await new Promise<void>((resolve, reject) => {server!.once("error", reject); server!.listen(0, "127.0.0.1", resolve);});
      const address = server.address(); assert.ok(address && typeof address !== "string");
      directRead = () => new Promise((resolve, reject) => {
        const body = JSON.stringify({version, operation: "assets.inspect-trust", input: {...target, selection: {kind: "packages"}}});
        const request = httpsRequest({hostname: "127.0.0.1", port: address.port, path: MANAGED_HEADLESS_AGENT_PATHS.read, method: "POST", ca: certificate.cert,
          headers: {authorization: "Bearer synthetic-asset-trust", "x-organization-id": f.identity.organizationId,
            "content-type": "application/json", "content-length": Buffer.byteLength(body)}}, response => {
          let collected = ""; response.setEncoding("utf8"); response.on("data", chunk => {
            collected += chunk; if (collected.length > 16 * 1024) request.destroy(new Error("Bounded test reply exceeded."));
          }); response.on("end", () => resolve({status: response.statusCode ?? 0, body: collected})); response.on("error", reject);
        }); request.setTimeout(12_000, () => request.destroy(new Error("Bounded test timeout."))); request.on("error", reject); request.end(body);
      });
      environment = {AISB_HEADLESS_MODE: "managed", AISB_HEADLESS_MANAGED_ORIGIN: "https://127.0.0.1:" + address.port,
        AISB_HEADLESS_MANAGED_CREDENTIAL: "synthetic-asset-trust", AISB_HEADLESS_MANAGED_ORGANIZATION_ID: f.identity.organizationId,
        AISB_HEADLESS_MANAGED_WORKSPACE_ID: workspaceId, NODE_EXTRA_CA_CERTS: ca};
    }
    await client.connect(new StdioClientTransport({command: process.execPath,
      args: ["--import", "tsx", path.resolve("modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts")],
      stderr: "ignore", maxBufferSize: 256 * 1024, env: {...environment, AISB_HEADLESS_ENABLE_PLAN_REVIEW: "1", TSX_DISABLE_CACHE: "1"}}));
    const discovery = await client.listTools(); assert.equal(discovery.tools.filter(tool => tool.name === "aisb_asset_metadata").length, 1);
    const call = async (query: unknown) => {
      const reply = await client.callTool({name: "aisb_asset_metadata", arguments: {...target, selection: {kind: "inspect-trust", query}}});
      const content = reply.content?.[0]; assert.equal(content?.type, "text"); if (content?.type !== "text") throw new Error("Expected finite metadata response.");
      return JSON.parse(content.text) as HeadlessReadResult;
    };
    const before = []; for (const name of await f.documents.listNamespaces()) if (!name.startsWith("headless/")) before.push([name, await f.documents.listDocuments(name)]);
    const bytes = [...f.seed.bytes.values].map(([key, content]) => [key, createHash("sha256").update(content).digest("hex")]);
    for (const query of queries) {
      const result = await call(query); assert.ok(result.ok && result.operation === "assets.inspect-trust", JSON.stringify(result));
      assert.equal(result.value.admission, "not-granted"); assert.equal(result.value.executionReadiness, "not-checked");
      assert.doesNotMatch(JSON.stringify(result), /Private|private\/|sourceCode|entryKey|artifactId|createdBy|proposalArtifact/);
    }
    const after = []; for (const name of await f.documents.listNamespaces()) if (!name.startsWith("headless/")) after.push([name, await f.documents.listDocuments(name)]);
    assert.deepEqual(after, before); assert.deepEqual([...f.seed.bytes.values].map(([key, content]) => [key, createHash("sha256").update(content).digest("hex")]), bytes);
    if (directRead) {
      const valid = await call({kind: "packages"}); assert.ok(valid.ok && valid.operation === "assets.inspect-trust");
      for (const reply of [{...valid, value: {...valid.value, sourceCode: "PRIVATE_SOURCE_BODY"}},
        {...valid, value: {...valid.value, workspaceId: "workspace.foreign"}}, {...valid, operation: "assets.read"}]) {
        state.routeOverride = reply; const response = await directRead();
        assert.ok(response.status >= 400); assert.doesNotMatch(response.body, /PRIVATE_SOURCE_BODY|sourceCode|workspace.foreign/);
      }
      state.routeOverride = undefined; state.dropPlanReview = true;
      assert.ok((await directRead()).status >= 400, "Trust inspection retains the original HTTP plan-review purpose gate."); state.dropPlanReview = false;
    }
    state.malformed = true; assert.equal((await call({kind: "packages"})).ok, false); state.malformed = false;
    state.revokeAfterRead = true; assert.equal((await call({kind: "packages"})).ok, false);
  } finally {
    f.state.live = false;
    try {await client.close();} finally {closeRoutes?.(); try {await connector?.close();} finally {
      if (server?.listening) await new Promise<void>((resolve, reject) => server!.close(error => error ? reject(error) : resolve()));
    }}
  }
});
