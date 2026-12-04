import assert from "node:assert/strict";
import {mkdtemp, rm, writeFile, readFile} from "node:fs/promises";
import {createServer} from "node:https";
import {tmpdir} from "node:os";
import path from "node:path";
import test from "node:test";
import express from "express";
import {Client} from "@modelcontextprotocol/client";
import {StdioClientTransport} from "@modelcontextprotocol/client/stdio";
import selfsigned from "selfsigned";
import {createDesktopHeadlessClientAuthority} from "../../../security/headless";
import {startDesktopHeadlessLoopback} from "../../headless-loopback";
import {setExpressAuthContext} from "../../api-express/security/expressAuthContext";
import {setExpressOrganizationContext} from "../../api-express/security/expressOrganizationContext";
import {registerManagedHeadlessAgentRoutes} from "../../api-express/headless/registerManagedHeadlessAgentRoutes";
import {HEADLESS_SYSTEM_OPERATION_SCOPES} from "../../../../contracts/headless";
import {systemOperationHostFixture} from "../../../../hosts/shared/composition/tests/headless-system-operation-host.fixture";

function text(result: Awaited<ReturnType<Client["callTool"]>>) {
  const block = result.content?.[0]; assert.equal(block?.type, "text"); if (block?.type !== "text") throw Error("Expected bounded tool text.");
  assert.ok(block.text.startsWith("{"), block.text);
  return JSON.parse(block.text) as any;
}
for (const kind of ["Desktop", "Managed"] as const)
test(`official MCP SDK separately approves and runs an original ${kind} lifecycle action through existing tools`, {timeout: 90000}, async t => {
  let registrations: ReturnType<typeof createDesktopHeadlessClientAuthority> | undefined, credential = "";
  const f = await systemOperationHostFixture(t, kind, "SQLite", true, kind === "Desktop" ? async original => {
    registrations = createDesktopHeadlessClientAuthority({documents: original.documents, identity: original.identity,
      canReadWorkspace: async () => original.current(), canReviewPlans: async () => original.current()});
    const pending = await registrations.beginPairing(original.scope.workspaceId, original.current, "plan-review"); assert.equal(pending.status, "ready");
    const paired = await registrations.completePairing(pending.pairingCode); assert.equal(paired.status, "paired");
    credential = paired.credential; return paired.registeredClientId;
  } : undefined), r = await f.review("install"), client = new Client({name: "system-operation", version: "1.0.0"});
  let close: (() => Promise<void>) | undefined, env: Record<string, string>;
  if (kind === "Desktop") {
    assert.ok(registrations); const connector = await startDesktopHeadlessLoopback({registrations,
      read: f.desktopRead, planReview: f.desktop}); close = connector.close;
    env = {AISB_HEADLESS_ENDPOINT: connector.endpoint, AISB_HEADLESS_FINGERPRINT: connector.fingerprint, AISB_HEADLESS_CREDENTIAL: credential};
  } else {
    const directory = await mkdtemp(path.join(tmpdir(), "mcp-operation-approval-")),
      certificate = await selfsigned.generate([{name: "commonName", value: "127.0.0.1"}],
        {keySize: 2048, extensions: [{name: "subjectAltName", altNames: [{type: 7, ip: "127.0.0.1"}]}]});
    const ca = path.join(directory, "synthetic-ca.pem"); await writeFile(ca, certificate.cert, {flag: "wx"});
    const app = express(); app.use((request, _response, next) => {
      if (request.headers.authorization === "Bearer synthetic-operation") {
        setExpressAuthContext(request, {authenticated: true, authMethod: "bearer-token", principal: {
          principalId: f.identity.principalId, kind: "service", roles: [], scopes: [...HEADLESS_SYSTEM_OPERATION_SCOPES]}});
        setExpressOrganizationContext(request, f.identity);
      } next();
    });
    const retire = registerManagedHeadlessAgentRoutes(app, () => ({hostIncarnationId: f.host,
      identify: ({auth, organization, organizationHeader}) => auth?.authenticated && organization?.organizationId === f.identity.organizationId &&
        organizationHeader === f.identity.organizationId ? f.registration : undefined,
      isCurrent: f.hostCurrent, read: f.managedRead,
      author: async () => ({ok: false, code: "headless.forbidden"}), allowSystemOperations: true, planReview: f.managed,
      planStep: (request, agent, current) => f.managed.runStep!(request, agent, current)}));
    const server = createServer({key: certificate.private, cert: certificate.cert}, app);
    try {await new Promise<void>((resolve, reject) => {server.once("error", reject); server.listen(0, "127.0.0.1", resolve);});}
    catch (error) {retire(); assert.equal(path.dirname(directory), path.resolve(tmpdir()));
      assert.ok(path.basename(directory).startsWith("mcp-operation-approval-")); await rm(directory, {recursive: true, force: true}); await f.cleanup(); throw error;}
    const address = server.address(); assert.ok(address && typeof address !== "string");
    close = async () => {retire(); server.closeAllConnections(); await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      assert.equal(path.dirname(directory), path.resolve(tmpdir())); assert.ok(path.basename(directory).startsWith("mcp-operation-approval-"));
      await rm(directory, {recursive: true, force: true});};
    env = {AISB_HEADLESS_MODE: "managed", AISB_HEADLESS_MANAGED_ORIGIN: `https://127.0.0.1:${address.port}`,
      AISB_HEADLESS_MANAGED_CREDENTIAL: "synthetic-operation", AISB_HEADLESS_MANAGED_ORGANIZATION_ID: f.identity.organizationId,
      AISB_HEADLESS_MANAGED_WORKSPACE_ID: f.scope.workspaceId, NODE_EXTRA_CA_CERTS: ca};
  }
  try {
    await client.connect(new StdioClientTransport({command: process.execPath,
      args: ["--import", "tsx", path.resolve("modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts")],
      stderr: "ignore", maxBufferSize: 256 * 1024, env: {...env, AISB_HEADLESS_ENABLE_PLAN_REVIEW: "1", TSX_DISABLE_CACHE: "1"}}));
    const tools = await client.listTools(); assert.ok(tools.tools.length <= 34);
    const reference = JSON.parse(await readFile("skills/control-ai-system-builder/references/mcp-tools.json", "utf8")) as {tools: {name: string; inputSchema: unknown}[]};
    for (const name of ["aisb_preview_build_plan", "aisb_request_build_plan_approval", "aisb_run_approved_build_step"])
      assert.deepEqual(tools.tools.find(tool => tool.name === name)?.inputSchema, reference.tools.find(tool => tool.name === name)?.inputSchema);
    const stale = {...r.proposal, steps: [{...r.proposal.steps[0], preparationDigest:
      (r.proposal.steps[0].preparationDigest === "a".repeat(64) ? "b" : "a").repeat(64)}]};
    assert.deepEqual(text(await client.callTool({name: "aisb_preview_build_plan", arguments: stale})), {ok: false, code: "headless.stale"});
    assert.equal((await client.callTool({name: "aisb_preview_build_plan", arguments: {...r.proposal,
      steps: [{...r.proposal.steps[0], windowApproved: true}]}})).isError, true);
    assert.deepEqual(f.operationState.calls, []);
    const preview = text(await client.callTool({name: "aisb_preview_build_plan", arguments: r.proposal})); assert.ok(preview.ok, JSON.stringify(preview));
    const submitted = text(await client.callTool({name: "aisb_request_build_plan_approval", arguments: {...r.proposal, fingerprint: r.fingerprint}}));
    assert.ok(submitted.ok, JSON.stringify(submitted));
    const base = {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId, fingerprint: r.fingerprint, step: 1};
    assert.equal(text(await client.callTool({name: "aisb_run_approved_build_step", arguments: {...base, approvalRevision: submitted.value.revision}})).ok, false);
    assert.deepEqual(f.operationState.calls, []);
    assert.ok((await r.decide({kind: "approve", mode: "whole-plan"}, kind === "Desktop" ? "app-popup" : "authenticated-chat")).ok);
    const approved = await r.status(); assert.ok(approved.ok);
    const run = () => client.callTool({name: "aisb_run_approved_build_step", arguments: {...base, approvalRevision: approved.value.revision}});
    const completed = text(await run()); assert.ok(completed.ok, JSON.stringify(completed));
    assert.equal(completed.value.kind, "completed"); assert.equal(completed.value.operation, "systems.invoke-lifecycle");
    assert.equal(completed.value.outcome, "succeeded"); assert.equal(completed.value.reference.windowAuthority, "not-granted");
    const effects = [...f.operationState.calls], replay = text(await run()); assert.ok(replay.ok);
    assert.equal(replay.value.kind, "replayed"); assert.deepEqual(replay.value.reference, completed.value.reference);
    assert.deepEqual(f.operationState.calls, effects); f.hostState.live = false;
    assert.equal(text(await run()).ok, false); assert.deepEqual(f.operationState.calls, effects);
  } finally {await client.close(); await close?.(); await f.cleanup();}
});
