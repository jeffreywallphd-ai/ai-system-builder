import assert from "node:assert/strict";
import {mkdtemp, readFile, rm, writeFile} from "node:fs/promises";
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
import {composeDesktopHeadlessPlanApprovals} from "../../../../hosts/desktop/composition/composeDesktopHeadlessPlanApprovals";
import {composeDesktopHeadlessReads} from "../../../../hosts/desktop/composition/composeDesktopHeadlessReads";
import {composeManagedAgentReads} from "../../../../hosts/server/composition/composeManagedAgentReads";
import {publicSystemDesignFixture, systemDesignCapabilities} from "../../../../hosts/shared/composition/tests/headless-system-design-public-save.fixture";
import {conversationDesignEdits} from "../../../../hosts/shared/composition/tests/headless-conversation-design.fixture";

const entrypoint = path.resolve("modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts");
function text(result: Awaited<ReturnType<Client["callTool"]>>) {
  const block = result.content?.[0]; assert.equal(block?.type, "text"); if (block?.type !== "text") throw new Error("Expected text");
  return JSON.parse(block.text) as {ok: boolean; code?: string; value: {kind: string; reference: unknown; revision: number}};
}

for (const kind of ["Desktop", "Managed"] as const) for (const variant of ["basic", "conversation"] as const)
test(`official SDK prepares, submits, approves outside the model, saves and replays an original ${kind} ${variant} System design`, {timeout: 60_000}, async t => {
  const f = await publicSystemDesignFixture(t, kind), client = new Client({name: "design-approval", version: "1.0.0"});
  let close: (() => Promise<void>) | undefined, env: Record<string, string>;
  let desktopApproval: ReturnType<typeof composeDesktopHeadlessPlanApprovals> | undefined;
  let delayedPreparations = 0;
  if (kind === "Desktop") {
    const registrations = createDesktopHeadlessClientAuthority({documents: f.documents, identity: f.identity,
      canReadWorkspace: async () => f.current(), canReviewPlans: async () => f.current()});
    const read = composeDesktopHeadlessReads({hostIncarnationId: f.host, identity: f.identity, workspaceRepository: f.workspaces,
      authorization: f.authorization, getUseCases() {throw new Error("No generic feature initialization in design preparation");},
      getSystemDesignPreparation: f.getInputs, isOpen: () => f.state.live});
    const connector = await startDesktopHeadlessLoopback({registrations, read, planReview: f.desktop});
    close = connector.close;
    const pending = await registrations.beginPairing(f.scope.workspaceId, f.current, "plan-review"); assert.equal(pending.status, "ready");
    const paired = await registrations.completePairing(pending.pairingCode); assert.equal(paired.status, "paired"); f.bindTestClient(paired.registeredClientId);
    desktopApproval = composeDesktopHeadlessPlanApprovals({...f.base, identity: f.identity, isOpen: () => f.state.live,
      capturePlanReviewClients: registrations.capturePlanReviewClients});
    env = {AISB_HEADLESS_ENDPOINT: connector.endpoint, AISB_HEADLESS_FINGERPRINT: connector.fingerprint, AISB_HEADLESS_CREDENTIAL: paired.credential};
  } else {
    // TLS/framing uses the same original Managed domain owners. Express
    // authentication and stable publication are separately covered by the route test.
    const directory = await mkdtemp(path.join(tmpdir(), "mcp-design-approval-"));
    const certificate = await selfsigned.generate([{name: "commonName", value: "127.0.0.1"}], {keySize: 2048,
      extensions: [{name: "subjectAltName", altNames: [{type: 7, ip: "127.0.0.1"}]}]});
    const ca = path.join(directory, "synthetic-ca.pem"); await writeFile(ca, certificate.cert, {flag: "wx"});
    const read = composeManagedAgentReads({hostIncarnationId: f.host, contexts: f.contexts, workspaces: f.workspaces,
      authorization: f.authorization, systems: {} as never, getSystemDesignPreparation: f.getInputs});
    const server = createServer({key: certificate.private, cert: certificate.cert}, (request, response) => {
      let body = ""; request.on("data", chunk => {body += String(chunk);}); request.on("end", () => {void (async () => {
        assert.equal(request.headers.authorization, "Bearer synthetic-design"); assert.equal(request.headers["x-organization-id"], f.identity.organizationId);
        const raw = JSON.parse(body), step = request.url?.endsWith("/plan-step");
        let result: unknown;
        if (request.url?.endsWith("/read")) {
          const parsed = parseHeadlessReadRequest(raw, f.host); assert.ok(parsed.ok);
          if (variant === "basic" && parsed.request.operation === "systems.prepare-design-change" && delayedPreparations === 0) {
            delayedPreparations++;
            // Within the original Managed API's 12-second budget, but beyond
            // the connector's former ordinary 5-second read deadline.
            await new Promise(resolve => setTimeout(resolve, 5_500));
            if (response.destroyed) return;
          }
          result = await read(parsed.request, f.registration, f.current);
        } else {
          const parsed = step ? readHeadlessPlanStepRequest(raw, f.host) : readHeadlessPlanReviewAgentRequest(raw, f.host, systemDesignCapabilities); assert.ok(parsed.ok);
          if (parsed.request.operation === "plan.run-step") {
            const outcome = await f.managed.runStep!(parsed.request, f.registration, f.current); result = outcome.result;
            if (outcome.result.ok) assert.equal(await outcome.publishIfCurrent?.(() => true), true);
          } else result = await f.managed(parsed.request, f.registration, f.current);
        }
        const payload = JSON.stringify(result); response.writeHead((result as {ok: boolean}).ok ? 200 : 403,
          {"Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(payload)}).end(payload);
      })().catch(error => response.destroy(error));});
    });
    await new Promise<void>((resolve, reject) => {server.once("error", reject); server.listen(0, "127.0.0.1", resolve);});
    const address = server.address(); assert.ok(address && typeof address !== "string");
    close = async () => {server.closeAllConnections(); await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      assert.equal(path.dirname(directory), path.resolve(tmpdir())); assert.ok(path.basename(directory).startsWith("mcp-design-approval-")); await rm(directory, {recursive: true, force: true});};
    env = {AISB_HEADLESS_MODE: "managed", AISB_HEADLESS_MANAGED_ORIGIN: `https://127.0.0.1:${address.port}`,
      AISB_HEADLESS_MANAGED_CREDENTIAL: "synthetic-design", AISB_HEADLESS_MANAGED_ORGANIZATION_ID: f.identity.organizationId,
      AISB_HEADLESS_MANAGED_WORKSPACE_ID: f.scope.workspaceId, NODE_EXTRA_CA_CERTS: ca};
  }
  try {
    const p = await f.propose(variant === "conversation" ? await conversationDesignEdits(f) : undefined); assert.ok(p.submitted.ok);
    await client.connect(new StdioClientTransport({command: process.execPath, args: ["--import", "tsx", entrypoint], stderr: "ignore", maxBufferSize: 256 * 1024,
      env: {...env, AISB_HEADLESS_ENABLE_PLAN_REVIEW: "1", TSX_DISABLE_CACHE: "1"}}));
    const tools = await client.listTools(); assert.ok(tools.tools.length <= 34); assert.equal(tools.tools.some(tool => /approve_plan|grant_permission/.test(tool.name)), false);
    const reference = JSON.parse(await readFile("skills/control-ai-system-builder/references/mcp-tools.json", "utf8")) as {tools: {name: string; inputSchema: unknown}[]};
    for (const name of ["aisb_read_system", "aisb_request_build_plan_approval"]) {
      assert.deepEqual(tools.tools.find(tool => tool.name === name)?.inputSchema, reference.tools.find(tool => tool.name === name)?.inputSchema);
    }
    const {hostIncarnationId: _host, workspaceId: _workspace, previewDigest: _digest, ...designChange} = p.prepared.proposal.request.input;
    const prepared = text(await client.callTool({name: "aisb_read_system", arguments: {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId, designChange}}));
    assert.ok(prepared.ok, JSON.stringify(prepared)); assert.deepEqual(prepared.value, p.prepared);
    assert.equal(delayedPreparations, kind === "Managed" && variant === "basic" ? 1 : 0);
    const preview = () => client.callTool({name: "aisb_preview_build_plan", arguments: p.proposal});
    assert.deepEqual(text(await preview()), {ok: true, value: {...p.parsed.preview, fingerprint: p.selection.fingerprint}});
    assert.equal((await f.repository.listRevisions(f.scope.workspaceId, f.record.systemId)).length, 1,
      "Preview must reproduce original preparation without saving or granting approval.");
    const step = p.proposal.steps[0]!;
    const stalePreview = text(await client.callTool({name: "aisb_preview_build_plan", arguments: {...p.proposal,
      steps: [{...step, previewDigest: "0".repeat(64)}]}}));
    assert.deepEqual(stalePreview, {ok: false, code: "headless.stale"});
    const changedSummary = text(await client.callTool({name: "aisb_preview_build_plan", arguments: {...p.proposal,
      steps: [{...step, summary: {...step.summary, removedBindingCount: step.summary.removedBindingCount + 1}}]}}));
    assert.deepEqual(changedSummary, {ok: false, code: "headless.stale"});
    const submitted = text(await client.callTool({name: "aisb_request_build_plan_approval", arguments: {...p.proposal, fingerprint: p.selection.fingerprint}})); assert.ok(submitted.ok, JSON.stringify(submitted));
    const args = {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId, fingerprint: p.selection.fingerprint, step: 1};
    assert.equal(text(await client.callTool({name: "aisb_run_approved_build_step", arguments: {...args, approvalRevision: submitted.value.revision}})).ok, false);
    if (desktopApproval) {
      const caller = {channel: "app-popup" as const, isCurrent: f.current};
      const view = await desktopApproval.open(p.selection, caller); assert.ok(view.ok); assert.deepEqual(view.snapshot.preview, p.parsed.preview);
      assert.ok((await desktopApproval.decide(p.selection, {fingerprint: p.selection.fingerprint, expectedRevision: submitted.value.revision,
        decision: {kind: "approve", mode: "whole-plan"}}, caller)).ok);
    } else assert.ok((await p.decide({kind: "approve", mode: "each-change", step: 1}, "authenticated-chat")).ok);
    const approved = await p.status(); assert.ok(approved.ok);
    const run = () => client.callTool({name: "aisb_run_approved_build_step", arguments: {...args, approvalRevision: approved.value.revision}});
    const saved = text(await run()); assert.ok(saved.ok, JSON.stringify(saved)); assert.equal(saved.value.kind, "committed");
    const replay = text(await run()); assert.ok(replay.ok); assert.equal(replay.value.kind, "replayed"); assert.deepEqual(replay.value.reference, saved.value.reference);
    assert.equal((await f.repository.listRevisions(f.scope.workspaceId, f.record.systemId)).length, 2);
    assert.deepEqual(text(await preview()), {ok: false, code: "headless.stale"});
    f.state.grant = false; assert.equal(text(await run()).ok, false);
    assert.equal(text(await preview()).ok, false);
  } finally {await client.close(); await close?.();}
});

test("generated conversation edit schemas keep legacy direct authoring closed", async () => {
  const reference = JSON.parse(await readFile("skills/control-ai-system-builder/references/mcp-tools.json", "utf8")) as {tools: {name: string; inputSchema: unknown}[]};
  for (const name of ["aisb_preview_edits", "aisb_apply_edits"]) {
    const tool = reference.tools.find(tool => tool.name === name); assert.ok(tool);
    for (const kind of ["select-model", "connect-conversation"]) assert.equal(JSON.stringify(tool.inputSchema).includes(`"${kind}"`), false);
  }
  for (const name of ["aisb_read_system", "aisb_request_build_plan_approval"]) {
    const tool = reference.tools.find(tool => tool.name === name); assert.ok(tool);
    for (const kind of ["select-model", "connect-conversation"]) assert.ok(JSON.stringify(tool.inputSchema).includes(`"${kind}"`));
  }
});
