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
import {parseHeadlessReadRequest, readHeadlessPlanReviewAgentRequest, readHeadlessPlanStepRequest} from "../../../../contracts/headless";
import {publicSystemReleaseFixture, publicSystemReleaseCapabilities} from "../../../../hosts/shared/composition/tests/headless-system-release-public.fixture";

function text(result: Awaited<ReturnType<Client["callTool"]>>) {
  const block = result.content?.[0]; assert.equal(block?.type, "text"); if (block?.type !== "text") throw Error("Expected bounded tool text.");
  return JSON.parse(block.text) as any;
}
for (const kind of ["Desktop", "Managed"] as const) test(`official MCP SDK prepares, separately approves, publishes and compares an original ${kind} tested System release`, {timeout: 90000}, async t => {
  let registry: ReturnType<typeof createDesktopHeadlessClientAuthority> | undefined, credential = "";
  const f = await publicSystemReleaseFixture(t, kind, "SQLite", true, kind === "Desktop" ? async fixture => {
    registry = createDesktopHeadlessClientAuthority({documents: fixture.documents, identity: fixture.identity,
      canReadWorkspace: async () => fixture.current(), canReviewPlans: async () => fixture.current()});
    const pending = await registry.beginPairing(fixture.scope.workspaceId, fixture.current, "plan-review"); assert.equal(pending.status, "ready");
    const paired = await registry.completePairing(pending.pairingCode); assert.equal(paired.status, "paired"); credential = paired.credential; fixture.bindTestClient(paired.registeredClientId);
  } : undefined), r = await f.review(), client = new Client({name: "release-approval", version: "1.0.0"});
  let close: (() => Promise<void>) | undefined, env: Record<string, string>;
  if (kind === "Desktop") {
    assert.ok(registry); const connector = await startDesktopHeadlessLoopback({registrations: registry, read: f.desktopRead, planReview: f.desktop}); close = connector.close;
    env = {AISB_HEADLESS_ENDPOINT: connector.endpoint, AISB_HEADLESS_FINGERPRINT: connector.fingerprint, AISB_HEADLESS_CREDENTIAL: credential};
  } else {
    const directory = await mkdtemp(path.join(tmpdir(), "mcp-release-approval-")), certificate = await selfsigned.generate([{name: "commonName", value: "127.0.0.1"}],
      {keySize: 2048, extensions: [{name: "subjectAltName", altNames: [{type: 7, ip: "127.0.0.1"}]}]});
    const ca = path.join(directory, "synthetic-ca.pem"); await writeFile(ca, certificate.cert, {flag: "wx"});
    const server = createServer({key: certificate.private, cert: certificate.cert}, (request, response) => {
      let body = ""; request.on("data", chunk => {body += String(chunk); if (Buffer.byteLength(body) > 32768) request.destroy();});
      request.on("end", () => {void (async () => {
        assert.equal(request.headers.authorization, "Bearer synthetic-release"); assert.equal(request.headers["x-organization-id"], f.identity.organizationId);
        const raw = JSON.parse(body), send = (result: {ok: boolean}) => {const payload = JSON.stringify(result);
          response.writeHead(result.ok ? 200 : 403, {"content-type": "application/json; charset=utf-8", "content-length": Buffer.byteLength(payload)}).end(payload); return true;};
        if (request.url?.endsWith("/read")) {const parsed = parseHeadlessReadRequest(raw, f.host); assert.ok(parsed.ok); send(await f.managedRead(parsed.request, f.registration, f.current)); return;}
        const parsed = request.url?.endsWith("/plan-step") ? readHeadlessPlanStepRequest(raw, f.host) : readHeadlessPlanReviewAgentRequest(raw, f.host, publicSystemReleaseCapabilities); assert.ok(parsed.ok);
        if (parsed.request.operation === "plan.run-step") {
          const result = await f.managed.runStep!(parsed.request, f.registration, f.current);
          if (!result.result.ok) {send(result.result); return;}
          if (!await result.publishIfCurrent?.(() => send(result.result))) send({ok: false});
        } else send(await f.managed(parsed.request, f.registration, f.current));
      })().catch(error => response.destroy(error));});
    });
    await new Promise<void>((resolve, reject) => {server.once("error", reject); server.listen(0, "127.0.0.1", resolve);});
    const address = server.address(); assert.ok(address && typeof address !== "string");
    close = async () => {server.closeAllConnections(); await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      assert.equal(path.dirname(directory), path.resolve(tmpdir())); assert.ok(path.basename(directory).startsWith("mcp-release-approval-")); await rm(directory, {recursive: true, force: true});};
    env = {AISB_HEADLESS_MODE: "managed", AISB_HEADLESS_MANAGED_ORIGIN: `https://127.0.0.1:${address.port}`, AISB_HEADLESS_MANAGED_CREDENTIAL: "synthetic-release",
      AISB_HEADLESS_MANAGED_ORGANIZATION_ID: f.identity.organizationId, AISB_HEADLESS_MANAGED_WORKSPACE_ID: f.scope.workspaceId, NODE_EXTRA_CA_CERTS: ca};
  }
  try {
    await client.connect(new StdioClientTransport({command: process.execPath, args: ["--import", "tsx", path.resolve("modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts")],
      stderr: "ignore", maxBufferSize: 256 * 1024, env: {...env, AISB_HEADLESS_ENABLE_PLAN_REVIEW: "1", TSX_DISABLE_CACHE: "1"}}));
    const tools = await client.listTools(); assert.ok(tools.tools.length <= 34);
    const reference = JSON.parse(await readFile("skills/control-ai-system-builder/references/mcp-tools.json", "utf8")) as {tools: {name: string; inputSchema: unknown}[]};
    for (const name of ["aisb_read_system", "aisb_preview_build_plan", "aisb_request_build_plan_approval"])
      assert.deepEqual(tools.tools.find(tool => tool.name === name)?.inputSchema, reference.tools.find(tool => tool.name === name)?.inputSchema);
    const {hostIncarnationId, workspaceId, ...releaseRequest} = f.query.input;
    const prepared = text(await client.callTool({name: "aisb_read_system", arguments: {hostIncarnationId, workspaceId, releaseRequest}}));
    assert.deepEqual(prepared, r.prepared); assert.equal(f.releaseState.artifactReads, 0);
    const preview = text(await client.callTool({name: "aisb_preview_build_plan", arguments: r.proposal})); assert.ok(preview.ok, JSON.stringify(preview));
    const submitted = text(await client.callTool({name: "aisb_request_build_plan_approval", arguments: {...r.proposal, fingerprint: r.fingerprint}})); assert.ok(submitted.ok, JSON.stringify(submitted));
    const base = {hostIncarnationId, workspaceId, fingerprint: r.fingerprint, step: 1};
    assert.equal(text(await client.callTool({name: "aisb_run_approved_build_step", arguments: {...base, approvalRevision: submitted.value.revision}})).ok, false);
    assert.ok((await r.decide({kind: "approve", mode: "whole-plan"}, kind === "Desktop" ? "app-popup" : "authenticated-chat")).ok);
    const approved = await r.status(); assert.ok(approved.ok); const run = () => client.callTool({name: "aisb_run_approved_build_step", arguments: {...base, approvalRevision: approved.value.revision}});
    const published = text(await run()); assert.ok(published.ok, JSON.stringify(published)); assert.equal(published.value.kind, "committed"); assert.equal(published.value.operation, "systems.approve-release");
    const reads = f.releaseState.artifactReads, replay = text(await run()); assert.ok(replay.ok); assert.equal(replay.value.kind, "replayed"); assert.deepEqual(replay.value.reference, published.value.reference); assert.equal(f.releaseState.artifactReads, reads);
    const compared = text(await client.callTool({name: "aisb_read_system", arguments: {hostIncarnationId, workspaceId,
      releaseComparison: {leftReleaseId: published.value.reference.releaseId, rightReleaseId: published.value.reference.releaseId}}}));
    assert.ok(compared.ok); assert.equal(compared.value.comparison.sameArtifacts, true);
    f.publicState.live = false; assert.equal(text(await run()).ok, false);
  } finally {await client.close(); await close?.(); await f.cleanup();}
});
