import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {once} from "node:events";
import {mkdtemp, rm, rmdir, writeFile} from "node:fs/promises";
import {createServer} from "node:https";
import {tmpdir} from "node:os";
import {join} from "node:path";
import test from "node:test";
import {fileURLToPath} from "node:url";

import {Client} from "@modelcontextprotocol/client";
import {StdioClientTransport} from "@modelcontextprotocol/client/stdio";
import selfsigned from "selfsigned";

import headless from "../../../../contracts/headless/index.js";

const entrypoint = fileURLToPath(new URL("../serveHeadlessMcpReadAdapter.mts", import.meta.url));
const configuration = {organizationId: "managed-workspace-test-org", workspaceId: "managed-workspace-test", credential: "synthetic-workspace-api-token"};
const version = headless.HEADLESS_CONTRACT_VERSION;

test("the official Managed connector keeps Workspace opt-in, one exact scope and verified TLS", {timeout: 90000}, async t => {
  const directory = await mkdtemp(join(tmpdir(), "managed-workspace-mcp-"));
  const ca = join(directory, "fixture-ca.pem");
  const clients: Client[] = [];
  const certificate = await selfsigned.generate([{name: "commonName", value: "127.0.0.1"}], {keySize: 2048,
    extensions: [{name: "subjectAltName", altNames: [{type: 7, ip: "127.0.0.1"}]}]});
  await writeFile(ca, certificate.cert, {flag: "wx"});
  const target = {hostIncarnationId: randomUUID(), workspaceId: configuration.workspaceId};
  const foundation = {packId: "system.foundation", packVersion: "3.0.0"};
  const steps = [{operation: "workspaces.apply-action", kind: "create", displayName: "Synthetic Workspace",
    includeSystemFoundationAssets: true, foundation, idempotencyKey: randomUUID()}];
  const paths: string[] = [];
  const expiresAt = Date.now() + 90000;
  let approved = false, malformed = false, holdStepReply = false, firstWorkspace: string | undefined;
  const server = createServer({key: certificate.private, cert: certificate.cert}, (request, response) => {
    request.setEncoding("utf8");
    let body = "";
    request.on("data", part => {body += part;});
    request.on("end", () => {
      paths.push(request.url!);
      assert.equal(request.headers.authorization, `Bearer ${configuration.credential}`);
      assert.equal(request.headers["x-organization-id"], configuration.organizationId);
      const data = JSON.parse(body);
      assert.equal(data.version, version);
      assert.equal(data.input.workspaceId, target.workspaceId);
      let result: unknown;
      if (request.url === headless.MANAGED_HEADLESS_PLAN_REVIEW_PATH) {
        assert.equal(data.operation, "plan.submit");
        assert.deepEqual(data.input.steps, steps);
        result = {ok: true, value: {fingerprint: data.input.fingerprint, revision: 1, status: "pending", approvedSteps: 0,
          stepCount: 1, expiresAt}};
      } else if (request.url === headless.MANAGED_HEADLESS_PLAN_STEP_PATH) {
        assert.equal(data.operation, "plan.run-step");
        assert.equal(data.input.workspaceAction, true);
        assert.equal(data.input.step, 1);
        assert.equal(data.transient, undefined);
        if (holdStepReply) return;
        if (!approved) {
          response.writeHead(403, {"Content-Type": "application/json"}).end(JSON.stringify({ok: false, code: "headless.forbidden"}));
          return;
        }
        const kind = firstWorkspace ? "replayed" : "committed";
        firstWorkspace ??= "managed-workspace-result";
        result = {ok: true, value: {kind, operation: "workspaces.apply-action", fingerprint: data.input.fingerprint,
          approvalRevision: data.input.approvalRevision, step: data.input.step, expiresAt,
          reference: {kind: "create", sourceWorkspaceId: malformed ? "workspace-elsewhere" : target.workspaceId, workspaceId: firstWorkspace}}};
      } else {
        assert.equal(request.url, "/api/headless/agent/read");
        assert.equal(data.operation, "plan.capabilities");
        assert.equal(data.input.includeWorkspaceActions, true);
        result = {ok: true, operation: data.operation, value: {workspaceId: target.workspaceId, actions: [], approval: "required", workspaceActions: {foundation}}};
      }
      const raw = JSON.stringify(result);
      response.writeHead(200, {"Content-Type": "application/json", "Content-Length": Buffer.byteLength(raw)}).end(raw);
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    for (const client of clients) await client.close();
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    await rm(ca);
    await rmdir(directory);
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const origin = `https://127.0.0.1:${address.port}`;
  async function connect(workspaceActions: boolean, plans = true, trusted = true) {
    const client = new Client({name: "managed-workspace-fixture", version: "1.0.0"});
    clients.push(client);
    await client.connect(new StdioClientTransport({command: process.execPath, args: ["--import", "tsx", entrypoint],
      env: {AISB_HEADLESS_MODE: "managed", AISB_HEADLESS_MANAGED_ORIGIN: origin,
        AISB_HEADLESS_MANAGED_CREDENTIAL: configuration.credential, AISB_HEADLESS_MANAGED_ORGANIZATION_ID: configuration.organizationId,
        AISB_HEADLESS_MANAGED_WORKSPACE_ID: target.workspaceId, TSX_DISABLE_CACHE: "1",
        ...(plans ? {AISB_HEADLESS_ENABLE_PLAN_REVIEW: "1"} : {}),
        ...(workspaceActions ? {AISB_HEADLESS_ENABLE_WORKSPACE_ACTIONS: "1"} : {}),
        ...(trusted ? {NODE_EXTRA_CA_CERTS: ca} : {})}, stderr: "ignore", maxBufferSize: 256 * 1024,
    }), {timeout: 10000});
    return client;
  }
  async function call(client: Client, name: string, args: Record<string, unknown>) {
    const result = await client.callTool({name, arguments: args}, {timeout: 18000});
    const content = result.content;
    assert.ok(Array.isArray(content) && content.length === 1 && content[0]?.type === "text" && typeof content[0].text === "string");
    assert.ok(!content[0].text.includes(configuration.credential));
    return JSON.parse(content[0].text);
  }
  const client = await connect(true), legacy = await connect(false), readOnly = await connect(true, false);
  assert.deepEqual((await client.listTools()).tools.map(tool => tool.name), (await legacy.listTools()).tools.map(tool => tool.name));
  assert.equal((await readOnly.listTools()).tools.some(tool => tool.name === "aisb_plan_capabilities"), false);
  const capability = {...target, includeWorkspaceActions: true};
  assert.equal((await legacy.callTool({name: "aisb_plan_capabilities", arguments: capability})).isError, true);
  assert.deepEqual(await call(client, "aisb_plan_capabilities", {...capability, workspaceId: "other-workspace"}), {ok: false, code: "headless.forbidden"});
  const untrusted = await connect(true, true, false);
  assert.deepEqual(await call(untrusted, "aisb_plan_capabilities", capability), {ok: false, code: "headless.unavailable"});
  assert.deepEqual(paths, []);
  assert.deepEqual((await call(client, "aisb_plan_capabilities", capability)).value.workspaceActions, {foundation});
  const preview = await call(client, "aisb_preview_build_plan", {...target, steps});
  assert.equal(preview.value.version, "aisb-build-plan-preview-v26");
  const plan = await call(client, "aisb_request_build_plan_approval", {...target, steps, fingerprint: preview.value.fingerprint});
  assert.equal(plan.value?.status, "pending");
  const step = {...target, fingerprint: plan.value.fingerprint, approvalRevision: 2, step: 1, workspaceAction: true};
  assert.deepEqual(await call(client, "aisb_run_approved_build_step", step), {ok: false, code: "headless.operation-unconfirmed"});
  assert.equal(firstWorkspace, undefined);
  approved = true;
  const saved = await call(client, "aisb_run_approved_build_step", step);
  assert.equal(saved.value?.kind, "committed");
  assert.deepEqual(await call(client, "aisb_run_approved_build_step", step), {ok: true, value: {...saved.value, kind: "replayed"}});
  malformed = true;
  assert.deepEqual(await call(client, "aisb_run_approved_build_step", step), {ok: false, code: "headless.operation-unconfirmed"});
  holdStepReply = true;
  const started = performance.now();
  assert.deepEqual(await call(client, "aisb_run_approved_build_step", step), {ok: false, code: "headless.operation-unconfirmed"});
  assert.ok(performance.now() - started < 17000, "A Workspace reply uses the regular Managed deadline.");
});
