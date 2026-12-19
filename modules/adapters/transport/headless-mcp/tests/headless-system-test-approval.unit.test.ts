// Original Root/SQLite/TLS/SDK software evidence; installed hosts and PostgreSQL remain separate.
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {mkdtemp, rm, writeFile, readFile} from "node:fs/promises";
import {createServer} from "node:https";
import {tmpdir} from "node:os";
import path from "node:path";
import test from "node:test";
import selfsigned from "selfsigned";
import {Client} from "@modelcontextprotocol/client";
import {StdioClientTransport} from "@modelcontextprotocol/client/stdio";
import {publicSystemTestFixture} from "../../../../hosts/shared/composition/tests/headless-system-test-public.fixture";
import {composeHeadlessSystemLifecycleInputs} from "../../../../hosts/shared/composition/headlessSystemLifecycleInputs";
import {composeDesktopHeadlessReads} from "../../../../hosts/desktop/composition/composeDesktopHeadlessReads";
import {composeManagedAgentReads} from "../../../../hosts/server/composition/composeManagedAgentReads";
import {WorkspaceAssetAccessService} from "../../../../application/services/asset/workspace-asset-access.service";
import {createDesktopHeadlessClientAuthority} from "../../../security/headless";
import {startDesktopHeadlessLoopback} from "../../headless-loopback";
import {HEADLESS_CONTRACT_VERSION as version, parseHeadlessReadRequest, readHeadlessPlanReviewAgentRequest, readHeadlessPlanStepRequest,
  readHeadlessSystemTestTaskRequest, readHeadlessSystemTestCancellationRequest, type DesktopPlanApprovalView} from "../../../../contracts/headless";

const entrypoint = path.resolve("modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts");
function text(result: Awaited<ReturnType<Client["callTool"]>>) {
  const block = result.content?.[0]; assert.equal(block?.type, "text"); if (block?.type !== "text") throw Error("Expected finite reply.");
  return JSON.parse(block.text) as any;
}

for (const kind of ["Desktop", "Managed"] as const) for (const scenario of ["success", "stop", "correct"] as const)
test(`official SDK runs an approved ${kind} fixed System test: ${scenario}`, {timeout: 90_000}, async t => {
  const f = await publicSystemTestFixture(t, kind, "SQLite"), client = new Client({name: "system-test", version: "1.0.0"}, {listMaxPages: 1});
  f.publicState.holdManifest = scenario === "stop";
  const workspaceAccess = new WorkspaceAssetAccessService({workspaceRepository: f.workspaces, workspaceAuthorization: f.authorization}),
    getSystemLifecycleInputs = async (authorizeResource: Parameters<typeof composeHeadlessSystemLifecycleInputs>[0]["authorizeResource"]) =>
      composeHeadlessSystemLifecycleInputs({documents: f.documents, definitionDocuments: kind === "Managed" ? f.platform : f.documents,
        rootDirectory: f.base.rootDirectory, profile: f.profile, workspaceAccess, authorizeResource});
  let close: (() => Promise<void>) | undefined, env: Record<string, string>;
  if (kind === "Desktop") {
    const registrations = createDesktopHeadlessClientAuthority({documents: f.documents, identity: f.identity,
      canReadWorkspace: async () => f.current(), canReviewPlans: async () => f.current()});
    const pending = await registrations.beginPairing(f.scope.workspaceId, f.current, "plan-review"); assert.equal(pending.status, "ready");
    const paired = await registrations.completePairing(pending.pairingCode); assert.equal(paired.status, "paired"); f.bindTestClient(paired.registeredClientId);
    const read = composeDesktopHeadlessReads({hostIncarnationId: f.host, identity: f.identity, workspaceRepository: f.workspaces,
      authorization: f.authorization, getUseCases() {throw Error("No generic feature initialization.");}, getSystemLifecycleInputs, isOpen: f.current});
    const connector = await startDesktopHeadlessLoopback({registrations, read, planReview: f.desktop});
    close = async () => {await connector.close(); registrations.close();};
    env = {AISB_HEADLESS_ENDPOINT: connector.endpoint, AISB_HEADLESS_FINGERPRINT: connector.fingerprint, AISB_HEADLESS_CREDENTIAL: paired.credential};
  } else {
    // Original Managed Root/SQLite and pinned TLS. Express authority and actual
    // PostgreSQL/installed-host qualification remain separate evidence.
    const directory = await mkdtemp(path.join(tmpdir(), "mcp-fixed-test-"));
    const certificate = await selfsigned.generate([{name: "commonName", value: "127.0.0.1"}], {keySize: 2048,
      extensions: [{name: "subjectAltName", altNames: [{type: 7, ip: "127.0.0.1"}]}]});
    const ca = path.join(directory, "synthetic-ca.pem"); await writeFile(ca, certificate.cert, {flag: "wx"});
    const read = composeManagedAgentReads({hostIncarnationId: f.host, contexts: f.contexts, workspaces: f.workspaces,
      authorization: f.authorization, systems: {} as never, getSystemLifecycleInputs});
    const server = createServer({key: certificate.private, cert: certificate.cert}, (request, response) => {
      let body = ""; request.on("data", chunk => {body += String(chunk); if (Buffer.byteLength(body) > 32 * 1024) request.destroy();});
      request.on("end", () => {void (async () => {
        assert.equal(request.headers.authorization, "Bearer synthetic-test"); assert.equal(request.headers["x-organization-id"], f.identity.organizationId);
        const raw = JSON.parse(body), send = (result: any) => {
          if (response.headersSent || response.destroyed) return false;
          const payload = JSON.stringify(result); response.writeHead(result.ok ? 200 : result.code === "headless.invalid-request" ? 400 :
            result.code === "headless.forbidden" ? 403 : 503, {"Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(payload)}).end(payload); return true;
        };
        if (request.url?.endsWith("/read")) {const parsed = parseHeadlessReadRequest(raw, f.host); assert.ok(parsed.ok); send(await read(parsed.request, f.registration, f.current)); return;}
        if (request.url?.endsWith("/plan-review")) {
          const parsed = readHeadlessPlanReviewAgentRequest(raw, f.host, {allowLocalFileSave: false, allowSystemTests: true}); assert.ok(parsed.ok);
          send(await f.managed(parsed.request, f.registration, f.current)); return;
        }
        assert.ok(request.url?.endsWith("/plan-step"));
        const parsed = raw.operation === "systems.test-task" ? readHeadlessSystemTestTaskRequest(raw, f.host) :
          raw.operation === "systems.cancel-test" ? readHeadlessSystemTestCancellationRequest(raw, f.host) : readHeadlessPlanStepRequest(raw, f.host);
        assert.ok(parsed.ok);
        const outcome = parsed.request.operation === "systems.test-task" ? await f.managed.readSystemTestTask!(parsed.request, f.registration, f.current) :
          parsed.request.operation === "systems.cancel-test" ? await f.managed.cancelSystemTest!(parsed.request, f.registration, f.current) :
            await f.managed.runStep!(parsed.request, f.registration, f.current);
        if (!outcome.result.ok) {send(outcome.result); return;}
        if (!await outcome.publishIfCurrent?.(() => send(outcome.result))) send({ok: false, code: "headless.forbidden"});
      })().catch(error => response.destroy(error));});
    });
    await new Promise<void>((resolve, reject) => {server.once("error", reject); server.listen(0, "127.0.0.1", resolve);});
    const address = server.address(); assert.ok(address && typeof address !== "string");
    close = async () => {server.closeAllConnections(); await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      const resolved = path.resolve(directory); assert.equal(path.dirname(resolved), path.resolve(tmpdir())); assert.ok(path.basename(resolved).startsWith("mcp-fixed-test-"));
      await rm(resolved, {recursive: true, force: true});};
    env = {AISB_HEADLESS_MODE: "managed", AISB_HEADLESS_MANAGED_ORIGIN: `https://127.0.0.1:${address.port}`,
      AISB_HEADLESS_MANAGED_CREDENTIAL: "synthetic-test", AISB_HEADLESS_MANAGED_ORGANIZATION_ID: f.identity.organizationId,
      AISB_HEADLESS_MANAGED_WORKSPACE_ID: f.scope.workspaceId, NODE_EXTRA_CA_CERTS: ca};
  }
  const scope = {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId};
  const call = async (name: string, args: Record<string, unknown>) => text(await client.callTool({name, arguments: args}));
  async function approve(fingerprint: string) {
    const target = {...scope, fingerprint}, observed = await call("aisb_build_plan_approval_status", target); assert.ok(observed.ok);
    const selection = {workspaceId: f.scope.workspaceId, registeredClientId: f.grant.registeredClientId, fingerprint};
    if (kind === "Desktop") {
      const view = await f.popup.open(selection, {channel: "authenticated-chat", isCurrent: f.current}); assert.ok(view.ok);
      assert.ok((await f.popup.decide(selection, {fingerprint, expectedRevision: observed.value.revision,
        decision: {kind: "approve", mode: "each-change", step: 1}}, {channel: "authenticated-chat", isCurrent: f.current})).ok);
    } else {
      const opened = await f.browser({operation: "open", document: f.document, selection}, f.identity, f.current, f.current, "app-popup"); assert.ok(opened.ok);
      const view = opened.value as DesktopPlanApprovalView; assert.ok(view.viewId);
      assert.ok((await f.browser({operation: "decide", document: f.document, decision: {selection, viewId: view.viewId,
        expectedRevision: observed.value.revision, decision: {kind: "approve", mode: "whole-plan"}}}, f.identity, f.current, f.current, "app-popup")).ok);
    }
    const approved = await call("aisb_build_plan_approval_status", target); assert.ok(approved.ok); return {...target, approvalRevision: approved.value.revision, step: 1};
  }
  try {
    await client.connect(new StdioClientTransport({command: process.execPath, args: ["--import", "tsx", entrypoint], stderr: "ignore", maxBufferSize: 256 * 1024,
      env: {...env, AISB_HEADLESS_ENABLE_PLAN_REVIEW: "1", TSX_DISABLE_CACHE: "1"}}));
    const tools = await client.listTools(); assert.equal(tools.nextCursor, undefined); assert.ok(tools.tools.length <= 34);
    const generated = JSON.parse(await readFile("skills/control-ai-system-builder/references/mcp-tools.json", "utf8")) as {tools: {name: string; inputSchema: unknown}[]};
    for (const name of ["aisb_read_system", "aisb_preview_build_plan", "aisb_request_build_plan_approval", "aisb_run_approved_build_step"]) {
      const available = tools.tools.find(tool => tool.name === name);
      const documented = generated.tools.filter(tool => tool.name === name);
      assert.ok(available, `Expected the approved System test tool ${name}.`);
      assert.equal(documented.length, 1, `Expected one documented schema for ${name}.`);
      assert.deepEqual(available.inputSchema, documented[0].inputSchema);
    }
    assert.equal((await client.callTool({name: "aisb_read_system", arguments: {...scope, systemId: f.built.systemId,
      systemTest: {kind: "task", taskId: randomUUID()}}})).isError, true, "Read selectors cannot be combined.");
    const source = await call("aisb_read_system", {...scope, lifecycle: {kind: "build", buildId: f.built.buildId}}); assert.ok(source.ok, JSON.stringify(source));
    assert.equal(source.value.manifestDigest, f.manifest.digest); assert.equal(source.value.executionReadiness, "not-checked");
    const substituted = {...f.proposal, steps: f.proposal.steps.map(step => ({...step, manifestDigest: "sha256:" + "c".repeat(64)}))};
    const stale = await call("aisb_preview_build_plan", substituted); assert.equal(stale.ok, false); assert.equal(stale.code, "headless.stale");
    assert.equal(f.publicState.factories, 0);
    const preview = await call("aisb_preview_build_plan", f.proposal); assert.ok(preview.ok, JSON.stringify(preview)); assert.equal(preview.value.version, "aisb-build-plan-preview-v21");
    const proposal = {...f.proposal, fingerprint: preview.value.fingerprint};
    assert.ok((await call("aisb_request_build_plan_approval", proposal)).ok); assert.equal(f.publicState.factories, 0);
    const approved = await approve(proposal.fingerprint);
    f.state.failArtifacts = scenario === "correct";
    const started = await call("aisb_run_approved_build_step", approved); assert.ok(started.ok, JSON.stringify(started)); assert.equal(started.value.kind, "started");
    const taskId = started.value.reference.taskId, task = {kind: "task", taskId};
    if (scenario === "stop") {
      await f.atManifest; const running = await call("aisb_read_system", {...scope, systemTest: task}); assert.ok(running.ok); assert.equal(running.value.state, "running");
      const stopped = await call("aisb_run_approved_build_step", {...approved, cancelTestTaskId: taskId}); assert.ok(stopped.ok);
      assert.equal(stopped.value.cancellationRequested, true); assert.equal(stopped.value.cleanup, "pending"); f.releaseManifest();
    }
    await f.waitForIdle(); const final = await call("aisb_read_system", {...scope, systemTest: task}); assert.ok(final.ok, JSON.stringify(final));
    assert.equal(JSON.stringify(final).includes("PRIVATE"), false);
    assert.equal(final.value.state, scenario === "stop" ? "cancelled" : scenario === "correct" ? "failed" : "succeeded"); assert.equal(final.value.cleanup, "confirmed");
    const selected = await call("aisb_read_system", {...scope, systemTest: {kind: "plan-step", fingerprint: proposal.fingerprint, step: 1}});
    assert.deepEqual(selected, final);
    if (scenario === "success") {
      assert.equal(final.value.report.counts.passed, 8); assert.ok(final.value.evidence);
      const replay = await call("aisb_run_approved_build_step", approved); assert.ok(replay.ok); assert.equal(replay.value.kind, "replayed");
      assert.deepEqual(replay.value.reference, started.value.reference); assert.equal(f.publicState.factories, 1);
    } else if (scenario === "correct") {
      assert.equal(final.value.diagnostic, "evidence"); assert.equal(final.value.evidence, null); f.state.failArtifacts = false;
      const corrected = {...f.proposal, steps: f.proposal.steps.map(step => ({...step, idempotencyKey: randomUUID()}))},
        preview = await call("aisb_preview_build_plan", corrected); assert.ok(preview.ok);
      const proposed = {...corrected, fingerprint: preview.value.fingerprint}; assert.ok((await call("aisb_request_build_plan_approval", proposed)).ok);
      const pending = await call("aisb_build_plan_approval_status", {...scope, fingerprint: proposed.fingerprint}); assert.ok(pending.ok);
      assert.equal((await call("aisb_run_approved_build_step", {...scope, fingerprint: proposed.fingerprint, approvalRevision: pending.value.revision, step: 1})).ok, false);
      assert.equal(f.publicState.factories, 1);
      const approvedCorrection = await approve(proposed.fingerprint), next = await call("aisb_run_approved_build_step", approvedCorrection); assert.ok(next.ok);
      assert.notEqual(next.value.reference.taskId, taskId); await f.waitForIdle();
      const outcome = await call("aisb_read_system", {...scope, systemTest: {kind: "task", taskId: next.value.reference.taskId}});
      assert.ok(outcome.ok); assert.equal(outcome.value.state, "succeeded"); assert.ok(outcome.value.evidence); assert.equal(f.publicState.factories, 2);
      assert.deepEqual(await call("aisb_read_system", {...scope, systemTest: task}), final, "The failed original remains recorded.");
    }
  } finally {f.releaseManifest(); await client.close(); await close?.(); await f.cleanup();}
});
