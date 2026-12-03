import {normalizeSystemBuildId} from "../../../../contracts/system-build";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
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
import {readHeadlessSystemBuildCancellationRequest, parseHeadlessReadRequest, readHeadlessPlanReviewAgentRequest, readHeadlessPlanStepRequest, parseHeadlessBuildPlanProposal,
  readHeadlessPreparedSystemBuild, headlessPreparedSystemBuildForPlan, HEADLESS_SYSTEM_BUILD_SCOPES,
  type HeadlessSystemBuildPreparationRequest, type HeadlessSystemResourceReference} from "../../../../contracts/headless";
import {composeDesktopHeadlessPlanApprovals} from "../../../../hosts/desktop/composition/composeDesktopHeadlessPlanApprovals";
import {composeDesktopHeadlessReads} from "../../../../hosts/desktop/composition/composeDesktopHeadlessReads";
import {composeManagedAgentReads} from "../../../../hosts/server/composition/composeManagedAgentReads";
import {publicSystemBuildFixture, publicSystemBuildCapabilities} from "../../../../hosts/shared/composition/tests/headless-system-build-public.fixture";

const entrypoint = path.resolve("modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts");
function text(result: Awaited<ReturnType<Client["callTool"]>>) {
  const block = result.content?.[0]; assert.equal(block?.type, "text"); if (block?.type !== "text") throw Error("Expected text");
  return JSON.parse(block.text) as {ok: boolean; code?: string; value: {kind: string; reference: {buildId: string}; revision: number; buildStatus: string; state: string; cancellationAccepted: boolean}};
}

for (const kind of ["Desktop", "Managed"] as const)
for (const cancelBuild of [false, true])
test(`official SDK prepares, approves outside the model, starts and ${cancelBuild ? "cancels" : "observes"} an original ${kind} Form build`, {timeout: 90_000}, async t => {
  const f = await publicSystemBuildFixture(t, kind, "SQLite"), client = new Client({name: "build-approval", version: "1.0.0"});
  f.state.pauseArtifacts = cancelBuild;
  let close: (() => Promise<void>) | undefined, env: Record<string, string>;
  let desktopApproval: ReturnType<typeof composeDesktopHeadlessPlanApprovals> | undefined;
  if (kind === "Desktop") {
    const registrations = createDesktopHeadlessClientAuthority({documents: f.documents, identity: f.identity,
      canReadWorkspace: async () => f.current(), canReviewPlans: async () => f.current()});
    const read = composeDesktopHeadlessReads({hostIncarnationId: f.host, identity: f.identity, workspaceRepository: f.workspaces,
      authorization: f.authorization, getUseCases() {throw Error("No generic feature initialization for original build metadata");},
      getSystemBuildPreparation: f.getInputs, getSystemLifecycleInputs: f.getLifecycleInputs, isOpen: f.current});
    const connector = await startDesktopHeadlessLoopback({registrations, read, planReview: f.desktop}); close = connector.close;
    const pending = await registrations.beginPairing(f.scope.workspaceId, f.current, "plan-review"); assert.equal(pending.status, "ready");
    const paired = await registrations.completePairing(pending.pairingCode); assert.equal(paired.status, "paired"); f.bindTestClient(paired.registeredClientId);
    desktopApproval = composeDesktopHeadlessPlanApprovals({...f.configuration, identity: f.identity, isOpen: f.current,
      capturePlanReviewClients: registrations.capturePlanReviewClients});
    env = {AISB_HEADLESS_ENDPOINT: connector.endpoint, AISB_HEADLESS_FINGERPRINT: connector.fingerprint, AISB_HEADLESS_CREDENTIAL: paired.credential};
  } else {
    // Actual original Managed domain owners plus pinned TLS. Express auth and
    // stable publication are independently exercised by the route regression.
    const directory = await mkdtemp(path.join(tmpdir(), "mcp-build-approval-"));
    const certificate = await selfsigned.generate([{name: "commonName", value: "127.0.0.1"}], {keySize: 2048,
      extensions: [{name: "subjectAltName", altNames: [{type: 7, ip: "127.0.0.1"}]}]});
    const ca = path.join(directory, "synthetic-ca.pem"); await writeFile(ca, certificate.cert, {flag: "wx"});
    const read = composeManagedAgentReads({hostIncarnationId: f.host, contexts: f.contexts, workspaces: f.workspaces,
      authorization: f.authorization, systems: {} as never, getSystemBuildPreparation: f.getInputs, getSystemLifecycleInputs: f.getLifecycleInputs});
    const server = createServer({key: certificate.private, cert: certificate.cert}, (request, response) => {
      let body = ""; request.on("data", chunk => {body += String(chunk); if (Buffer.byteLength(body) > 32 * 1024) request.destroy();});
      request.on("end", () => {void (async () => {
        assert.equal(request.headers.authorization, "Bearer synthetic-build"); assert.equal(request.headers["x-organization-id"], f.identity.organizationId);
        const raw = JSON.parse(body);
        const send = (result: unknown) => {const payload = JSON.stringify(result);
          response.writeHead((result as {ok: boolean}).ok ? 200 : 403,
            {"Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(payload)}).end(payload); return true;};
        if (request.url?.endsWith("/read")) {
          const parsed = parseHeadlessReadRequest(raw, f.host); assert.ok(parsed.ok); send(await read(parsed.request, f.registration, f.current)); return;
        }
        if (request.url?.endsWith("/plan-step") && raw.operation === "systems.cancel-build") {
          const parsed = readHeadlessSystemBuildCancellationRequest(raw, f.host); assert.ok(parsed.ok);
          const outcome = await f.managed.cancelSystemBuild!(parsed.request, f.registration, f.current);
          if (!outcome.result.ok) {send(outcome.result); return;}
          if (!await outcome.publishIfCurrent?.(() => send(outcome.result))) send({ok: false, code: "headless.forbidden"});
          return;
        }
        const parsed = request.url?.endsWith("/plan-step") ? readHeadlessPlanStepRequest(raw, f.host)
          : readHeadlessPlanReviewAgentRequest(raw, f.host, publicSystemBuildCapabilities); assert.ok(parsed.ok);
        if (parsed.request.operation === "plan.run-step") {
          const outcome = await f.managed.runStep!(parsed.request, f.registration, f.current);
          if (!outcome.result.ok) {send(outcome.result); return;}
          if (!await outcome.publishIfCurrent?.(() => send(outcome.result))) send({ok: false, code: "headless.forbidden"});
        } else send(await f.managed(parsed.request, f.registration, f.current));
      })().catch(error => response.destroy(error));});
    });
    await new Promise<void>((resolve, reject) => {server.once("error", reject); server.listen(0, "127.0.0.1", resolve);});
    const address = server.address(); assert.ok(address && typeof address !== "string");
    close = async () => {server.closeAllConnections(); await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      assert.equal(path.dirname(directory), path.resolve(tmpdir())); assert.ok(path.basename(directory).startsWith("mcp-build-approval-")); await rm(directory, {recursive: true, force: true});};
    env = {AISB_HEADLESS_MODE: "managed", AISB_HEADLESS_MANAGED_ORIGIN: `https://127.0.0.1:${address.port}`,
      AISB_HEADLESS_MANAGED_CREDENTIAL: "synthetic-build", AISB_HEADLESS_MANAGED_ORGANIZATION_ID: f.identity.organizationId,
      AISB_HEADLESS_MANAGED_WORKSPACE_ID: f.scope.workspaceId, NODE_EXTRA_CA_CERTS: ca};
  }
  try {
    await client.connect(new StdioClientTransport({command: process.execPath, args: ["--import", "tsx", entrypoint], stderr: "ignore", maxBufferSize: 256 * 1024,
      env: {...env, AISB_HEADLESS_ENABLE_PLAN_REVIEW: "1", TSX_DISABLE_CACHE: "1"}}));
    const tools = await client.listTools(); assert.ok(tools.tools.length <= 34);
    assert.equal(tools.tools.find(tool => tool.name === "aisb_run_approved_build_step")?.annotations?.destructiveHint, true, "Live SDK discovery supplies annotations; the generated schema catalog does not.");
    assert.equal(tools.tools.some(tool => /approve_plan|grant_permission/.test(tool.name)), false);
    const reference = JSON.parse(await readFile("skills/control-ai-system-builder/references/mcp-tools.json", "utf8")) as {tools: {name: string; inputSchema: unknown}[]};
    for (const name of ["aisb_read_system", "aisb_request_build_plan_approval", "aisb_preview_build_plan"])
      assert.deepEqual(tools.tools.find(tool => tool.name === name)?.inputSchema, reference.tools.find(tool => tool.name === name)?.inputSchema);
    const {systemId, baseRecordRevision, baseRevisionId, idempotencyKey} = f.effect.request.input;
    const prepared = text(await client.callTool({name: "aisb_read_system", arguments: {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId,
      buildRequest: {systemId, baseRecordRevision, baseRevisionId, idempotencyKey}}})); assert.ok(prepared.ok, JSON.stringify(prepared));
    // Contract/schema boundary only: these valid passive resources deliberately
    // differ from the real Form. They must reach original metadata validation
    // and be stale, never gain resource authority or be rejected by SDK sizing.
    const resources: HeadlessSystemResourceReference[] = [
      {kind: "asset-reference", instanceId: "i".repeat(200), reference: {kind: "resource", id: "r".repeat(200), version: "v".repeat(128)}},
      {kind: "model-record", instanceId: "i".repeat(200), modelRecordId: "m".repeat(160)},
    ];
    const original = f.parsed.requests[0]; assert.equal(original.operation, "systems.request-build");
    if (original.operation !== "systems.request-build") assert.fail("Expected exact build descriptor.");
    const preparation: HeadlessSystemBuildPreparationRequest = {version: original.version, operation: "systems.prepare-build",
      input: {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId, systemId, baseRecordRevision, baseRevisionId, idempotencyKey}};
    for (const resource of resources) {
      const request = {...original, input: {...original.input, resources: [resource],
        requiredScopes: HEADLESS_SYSTEM_BUILD_SCOPES.filter(scope => scope !== "model:read" || resource.kind === "model-record"),
        summary: {...original.input.summary, resourceCount: 1}}};
      const passive = headlessPreparedSystemBuildForPlan(request);
      assert.deepEqual(readHeadlessPreparedSystemBuild(passive, preparation), passive);
      const {hostIncarnationId: _host, workspaceId: _workspace, ...input} = request.input;
      const boundary = {...f.proposal, steps: [{operation: request.operation, ...input}]};
      const parsed = parseHeadlessBuildPlanProposal(boundary, f.host, publicSystemBuildCapabilities); assert.ok(parsed.ok);
      const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
      for (const [name, args] of [["aisb_preview_build_plan", boundary], ["aisb_request_build_plan_approval", {...boundary, fingerprint}]] as const) {
        const result = text(await client.callTool({name, arguments: args})); assert.equal(result.ok, false); assert.equal(result.code, "headless.stale");
      }
    }
    type Schema = {properties?: Record<string, Schema>; items?: Schema; oneOf?: Schema[]; const?: string; maxLength?: number};
    const schema = tools.tools.find(tool => tool.name === "aisb_preview_build_plan")?.inputSchema as Schema;
    const buildSchema = schema.properties?.steps?.items?.oneOf?.find(row => row.properties?.operation?.const === "systems.request-build");
    const branches = buildSchema?.properties?.resources?.items?.oneOf;
    const assetSchema = branches?.find(row => row.properties?.kind?.const === "asset-reference");
    const modelSchema = branches?.find(row => row.properties?.kind?.const === "model-record");
    assert.equal(assetSchema?.properties?.instanceId?.maxLength, 200); assert.equal(modelSchema?.properties?.instanceId?.maxLength, 200);
    assert.equal(assetSchema?.properties?.reference?.properties?.id?.maxLength, 200);
    assert.equal(assetSchema?.properties?.reference?.properties?.version?.maxLength, 128);
    assert.equal(modelSchema?.properties?.modelRecordId?.maxLength, 160);
    const assetResource = resources[0], modelResource = resources[1];
    if (assetResource.kind !== "asset-reference" || modelResource.kind !== "model-record") assert.fail("Expected boundary resources.");
    const originalInput = original.input;
    function boundary(resource: HeadlessSystemResourceReference) {
      const {hostIncarnationId: _host, workspaceId: _workspace, ...input} = originalInput;
      return {...f.proposal, steps: [{operation: "systems.request-build" as const, ...input, resources: [resource],
        requiredScopes: HEADLESS_SYSTEM_BUILD_SCOPES.filter(scope => scope !== "model:read" || resource.kind === "model-record"),
        summary: {...originalInput.summary, resourceCount: 1}}]};
    }
    for (const pair of [
      {invalid: {...assetResource, instanceId: "i".repeat(201)}, repaired: assetResource},
      {invalid: {...assetResource, reference: {...assetResource.reference, id: "r".repeat(201)}}, repaired: assetResource},
      {invalid: {...assetResource, reference: {...assetResource.reference, version: "v".repeat(129)}}, repaired: assetResource},
      {invalid: {...modelResource, modelRecordId: "m".repeat(161)}, repaired: modelResource},
    ]) {
      assert.ok(parseHeadlessBuildPlanProposal(boundary(pair.repaired), f.host, publicSystemBuildCapabilities).ok);
      assert.equal(parseHeadlessBuildPlanProposal(boundary(pair.invalid), f.host, publicSystemBuildCapabilities).ok, false);
      const invalid = await client.callTool({name: "aisb_preview_build_plan", arguments: boundary(pair.invalid)});
      assert.equal(invalid.isError, true);
      const validation = invalid.content?.[0]; assert.equal(validation?.type, "text");
      if (validation?.type !== "text") assert.fail("Expected official SDK validation text.");
      assert.match(validation.text, /^Input validation error: Invalid arguments for tool aisb_preview_build_plan:/,
        "A Headless JSON domain denial must not stand in for SDK schema rejection.");
    }
    assert.equal(f.publicState.factories, 0);
    assert.ok(text(await client.callTool({name: "aisb_preview_build_plan", arguments: f.proposal})).ok);
    const submitted = text(await client.callTool({name: "aisb_request_build_plan_approval", arguments: {...f.proposal, fingerprint: f.fingerprint}}));
    assert.ok(submitted.ok, JSON.stringify(submitted));
    const args = {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId, fingerprint: f.fingerprint, step: 1};
    assert.equal(text(await client.callTool({name: "aisb_run_approved_build_step", arguments: {...args, approvalRevision: submitted.value.revision}})).ok, false);
    assert.equal(f.publicState.factories, 0);
    if (desktopApproval) {
      const caller = {channel: "app-popup" as const, isCurrent: f.current};
      const view = await desktopApproval.open(f.selection, caller); assert.ok(view.ok); assert.deepEqual(view.snapshot.preview, f.parsed.preview);
      assert.ok((await desktopApproval.decide(f.selection, {fingerprint: f.fingerprint, expectedRevision: submitted.value.revision,
        decision: {kind: "approve", mode: "whole-plan"}}, caller)).ok);
    } else assert.ok((await f.decide({kind: "approve", mode: "each-change", step: 1}, "authenticated-chat")).ok);
    const approved = await f.status(); assert.ok(approved.ok);
    const run = () => client.callTool({name: "aisb_run_approved_build_step", arguments: {...args, approvalRevision: approved.value.revision}});
    const started = text(await run()); assert.ok(started.ok, JSON.stringify(started)); assert.equal(started.value.kind, "started");
    if (cancelBuild) {
      await f.artifactReached;
      const cancelArguments = {...args, approvalRevision: approved.value.revision, cancelBuildId: started.value.reference.buildId};
      assert.equal(text(await client.callTool({name: "aisb_run_approved_build_step",
        arguments: {...cancelArguments, contextQuery: "must not accompany Cancel"}})).ok, false);
      assert.notEqual((await f.repository.readBuild(f.scope.workspaceId, normalizeSystemBuildId(started.value.reference.buildId)))?.status, "cancelled");
      assert.ok((await f.decide({kind: "revoke"}, "app-popup")).ok);
      const cancel = () => client.callTool({name: "aisb_run_approved_build_step", arguments: cancelArguments});
      const cancelled = text(await cancel()); assert.ok(cancelled.ok, JSON.stringify(cancelled));
      assert.equal(cancelled.value.state, "cancelled"); assert.equal(cancelled.value.cancellationAccepted, true);
      assert.deepEqual(text(await cancel()), cancelled);
      f.release(); await f.waitForIdle();
      const status = text(await client.callTool({name: "aisb_read_system", arguments: {hostIncarnationId: f.host,
        workspaceId: f.scope.workspaceId, lifecycle: {kind: "build", buildId: started.value.reference.buildId}}}));
      assert.ok(status.ok); assert.equal(status.value.buildStatus, "cancelled"); assert.equal(f.publicState.factories, 1);
      return;
    }
    await f.waitForIdle();
    const status = text(await client.callTool({name: "aisb_read_system", arguments: {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId,
      lifecycle: {kind: "build", buildId: started.value.reference.buildId}}})); assert.ok(status.ok, JSON.stringify(status)); assert.equal(status.value.buildStatus, "succeeded");
    const replay = text(await run()); assert.ok(replay.ok); assert.equal(replay.value.kind, "replayed"); assert.deepEqual(replay.value.reference, started.value.reference);
    assert.equal(f.publicState.factories, 1); f.publicState.live = false; assert.equal(text(await run()).ok, false);
  } finally {await client.close(); await close?.(); await f.cleanup();}
});
