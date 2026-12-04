import assert from "node:assert/strict";
import {mkdtemp, rm, writeFile, readFile} from "node:fs/promises";
import {createServer} from "node:https";
import {tmpdir} from "node:os";
import path from "node:path";
import test from "node:test";
import {Client} from "@modelcontextprotocol/client";
import {StdioClientTransport} from "@modelcontextprotocol/client/stdio";
import selfsigned from "selfsigned";
import {createDesktopHeadlessClientAuthority} from "../../../security/headless";
import {startDesktopHeadlessLoopback} from "../../headless-loopback";
import express from "express";
import {HEADLESS_SYSTEM_OPERATION_SCOPES} from "../../../../contracts/headless";
import {setExpressAuthContext} from "../../api-express/security/expressAuthContext";
import {setExpressOrganizationContext} from "../../api-express/security/expressOrganizationContext";
import {registerManagedHeadlessAgentRoutes} from "../../api-express/headless/registerManagedHeadlessAgentRoutes";
import {publicSystemOperationReadFixture} from "../../../../hosts/shared/composition/tests/headless-system-operation-public-read.fixture";

function text(result: Awaited<ReturnType<Client["callTool"]>>) {
  const block = result.content?.[0]; assert.equal(block?.type, "text"); if (block?.type !== "text") throw Error("Expected bounded tool text.");
  return JSON.parse(block.text) as any;
}
for (const kind of ["Desktop", "Managed"] as const)
test(`official MCP SDK reads original ${kind} lifecycle and prepares an exact action with no effects`, {timeout: 90000}, async t => {
  const f = await publicSystemOperationReadFixture(t, "SQLite", kind), client = new Client({name: "system-operation-read", version: "1.0.0"});
  let close: (() => Promise<void>) | undefined, env: Record<string, string>, corrupt = false;
  const transform = (result: any) => corrupt && result.ok ? {...result, value: {...result.value, releaseId: "release.foreign"}} : result;
  if (kind === "Desktop") {
    const registrations = createDesktopHeadlessClientAuthority({documents: f.documents, identity: f.identity,
      canReadWorkspace: async () => f.readCurrent(), canReviewPlans: async () => f.readCurrent()});
    const pending = await registrations.beginPairing(f.scope.workspaceId, f.readCurrent, "plan-review"); assert.equal(pending.status, "ready");
    const paired = await registrations.completePairing(pending.pairingCode); assert.equal(paired.status, "paired");
    const connector = await startDesktopHeadlessLoopback({registrations,
      read: async (...args) => transform(await f.desktopRead(...args)),
      planReview: {hostIncarnationId: f.host, execute: async () => ({ok: false, code: "headless.forbidden"})}});
    close = connector.close;
    env = {AISB_HEADLESS_ENDPOINT: connector.endpoint, AISB_HEADLESS_FINGERPRINT: connector.fingerprint, AISB_HEADLESS_CREDENTIAL: paired.credential};
  } else {
    const directory = await mkdtemp(path.join(tmpdir(), "mcp-system-operation-ca-"));
    const certificate = await selfsigned.generate([{name: "commonName", value: "127.0.0.1"}],
      {keySize: 2048, extensions: [{name: "subjectAltName", altNames: [{type: 7, ip: "127.0.0.1"}]}]});
    const ca = path.join(directory, "synthetic-ca.pem"); await writeFile(ca, certificate.cert, {flag: "wx"});
    const app = express(); app.use((request, _response, next) => {
      if (request.headers.authorization === "Bearer synthetic-system-operation") {
        setExpressAuthContext(request, {authenticated: true, authMethod: "bearer-token", principal: {
          principalId: f.identity.principalId, kind: "service", roles: [], scopes: [...HEADLESS_SYSTEM_OPERATION_SCOPES]}});
        setExpressOrganizationContext(request, f.identity);
      } next();
    });
    const retire = registerManagedHeadlessAgentRoutes(app, () => ({hostIncarnationId: f.host,
      identify: ({auth, organization, organizationHeader}) => auth?.authenticated && organization?.organizationId === f.identity.organizationId &&
        organizationHeader === f.identity.organizationId ? f.registration : undefined,
      isCurrent: f.readCurrent, read: async (...args) => transform(await f.managedRead(...args)),
      author: async () => ({ok: false, code: "headless.forbidden"}), planReview: f.managed}));
    const server = createServer({key: certificate.private, cert: certificate.cert}, app);
    try {await new Promise<void>((resolve, reject) => {server.once("error", reject); server.listen(0, "127.0.0.1", resolve);});}
    catch (error) {
      retire(); assert.equal(path.dirname(directory), path.resolve(tmpdir())); assert.ok(path.basename(directory).startsWith("mcp-system-operation-ca-"));
      await rm(directory, {recursive: true, force: true}); await f.cleanup(); throw error;
    }
    const address = server.address(); assert.ok(address && typeof address !== "string");
    close = async () => {retire(); server.closeAllConnections(); await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      assert.equal(path.dirname(directory), path.resolve(tmpdir())); assert.ok(path.basename(directory).startsWith("mcp-system-operation-ca-"));
      await rm(directory, {recursive: true, force: true});};
    env = {AISB_HEADLESS_MODE: "managed", AISB_HEADLESS_MANAGED_ORIGIN: `https://127.0.0.1:${address.port}`,
      AISB_HEADLESS_MANAGED_CREDENTIAL: "synthetic-system-operation", AISB_HEADLESS_MANAGED_ORGANIZATION_ID: f.identity.organizationId,
      AISB_HEADLESS_MANAGED_WORKSPACE_ID: f.scope.workspaceId, NODE_EXTRA_CA_CERTS: ca};
  }
  try {
    await client.connect(new StdioClientTransport({command: process.execPath,
      args: ["--import", "tsx", path.resolve("modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts")], stderr: "ignore", maxBufferSize: 256 * 1024,
      env: {...env, AISB_HEADLESS_ENABLE_PLAN_REVIEW: "1", TSX_DISABLE_CACHE: "1"}}));
    const listed = await client.listTools(), tool = listed.tools.find(row => row.name === "aisb_read_system"); assert.ok(tool); assert.ok(listed.tools.length <= 34);
    const reference = JSON.parse(await readFile("skills/control-ai-system-builder/references/mcp-tools.json", "utf8"));
    assert.deepEqual(tool.inputSchema, reference.tools.find((row: {name: string}) => row.name === tool.name)?.inputSchema);
    const {hostIncarnationId, workspaceId, releaseId} = f.statusQuery.input, scope = {hostIncarnationId, workspaceId};
    const status = () => client.callTool({name: tool.name, arguments: {...scope, publishedStatus: {releaseId}}});
    const observed = text(await status()); assert.ok(observed.ok, JSON.stringify({observed, factories: f.readState.factories, scopes: f.readState.scopes.slice(-2)})); assert.equal(observed.operation, "systems.read-lifecycle");
    const {hostIncarnationId: _host, workspaceId: _workspace, ...operationRequest} = f.prepareQuery.input;
    const prepared = text(await client.callTool({name: tool.name, arguments: {...scope, operationRequest}}));
    assert.ok(prepared.ok, JSON.stringify(prepared)); assert.equal(prepared.operation, "systems.prepare-operation");
    assert.equal(prepared.value.approval, "required"); assert.equal(prepared.value.artifactIntegrity, "not-checked");
    const count = f.readState.factories;
    for (const args of [{...scope, publishedStatus: {releaseId}, operationRequest}, {...scope, publishedStatus: {releaseId, approved: true}},
      {...scope, operationRequest: {...operationRequest, policy: {}}}, {...scope, operationRequest: {...operationRequest, action: "rollback"}}])
      assert.equal((await client.callTool({name: tool.name, arguments: args})).isError, true);
    assert.equal(f.readState.factories, count); corrupt = true;
    assert.deepEqual(text(await status()), {ok: false, code: "headless.unavailable"}); corrupt = false;
    f.readState.allowed = false; assert.deepEqual(text(await status()), {ok: false, code: "headless.forbidden"});
    assert.equal(f.readState.writes, 0); assert.deepEqual(f.operationState.calls, []);
  } finally {await client.close(); await close?.(); await f.cleanup();}
});
