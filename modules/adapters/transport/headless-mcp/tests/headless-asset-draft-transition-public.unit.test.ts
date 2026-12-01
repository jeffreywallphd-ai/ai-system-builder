import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import {readFile, writeFile} from "node:fs/promises";
import {createServer, type Server} from "node:https";
import path from "node:path";
import test from "node:test";
import express from "express";
import selfsigned from "selfsigned";
import {Client} from "@modelcontextprotocol/client";
import {StdioClientTransport} from "@modelcontextprotocol/client/stdio";
import {assetDraftPublicFixture, hostIncarnationId, workspaceId, capabilities as caps} from "../../../../hosts/shared/composition/tests/headless-asset-draft-public-fixture";
import {createDesktopHeadlessClientAuthority} from "../../../security/headless";
import {startDesktopHeadlessLoopback} from "../../headless-loopback";
import {registerManagedHeadlessAgentRoutes} from "../../api-express/headless/registerManagedHeadlessAgentRoutes";
import {composeDesktopHeadlessReads} from "../../../../hosts/desktop/composition/composeDesktopHeadlessReads";
import {composeManagedAgentReads} from "../../../../hosts/server/composition/composeManagedAgentReads";
import {composeDesktopHeadlessPlanApprovals} from "../../../../hosts/desktop/composition/composeDesktopHeadlessPlanApprovals";
import {HEADLESS_CONTRACT_VERSION as version, parseHeadlessBuildPlanProposal, readHeadlessAssetDraftInputs,
  readHeadlessPreparedAssetDraftTransition, readHeadlessPlanReviewAgentResult, readHeadlessPlanStepResult,
  type HeadlessPlanReviewDecisionChoice, type HeadlessReadResult} from "../../../../contracts/headless";

const entrypoint = path.resolve("modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts");
type Envelope = {ok?: unknown; value?: unknown; operation?: unknown; code?: unknown};
function decode(result: Awaited<ReturnType<Client["callTool"]>>): Envelope {
  const content = result.content?.[0]; assert.equal(content?.type, "text");
  if (content?.type !== "text") throw new Error("Expected finite tool response.");
  return JSON.parse(content.text) as Envelope;
}
for (const kind of ["Desktop", "Managed"] as const) test(`official MCP ${kind} custom asset review and publication use separate original consent`, {timeout: 60_000}, async t => {
  const f = await assetDraftPublicFixture(t, kind, false, true), target = {hostIncarnationId, workspaceId};
  const state = {replyOverride: undefined as unknown, afterReply: undefined as (() => void) | undefined,
    pendingHook: undefined as (() => void) | undefined};
  const unexpected = (): never => assert.fail("Draft operations cannot initialize systems, providers or models.");
  const desktopRead = composeDesktopHeadlessReads({hostIncarnationId, identity: f.identity, workspaceRepository: f.workspaces,
    authorization: f.authorization, getUseCases: unexpected, getAssetDraftInputs: async () => f.inputs, isOpen: f.current});
  const managedRead = composeManagedAgentReads({hostIncarnationId, contexts: {getCurrentOrganizationContext: () => f.state.context},
    workspaces: f.workspaces, authorization: f.authorization, getAssetDraftInputs: async () => f.inputs,
    systems: {listTemplates: {execute: unexpected}, read: {execute: unexpected}}});
  const registrations = createDesktopHeadlessClientAuthority({documents: f.documents, identity: f.identity,
    canReadWorkspace: async () => f.current(), canReviewPlans: async () => f.current()});
  const client = new Client({name: "asset-draft-public-" + kind, version: "1.0.0"});
  let connector: Awaited<ReturnType<typeof startDesktopHeadlessLoopback>> | undefined, server: Server | undefined, closeRoutes: (() => void) | undefined;
  let registeredClientId: string = f.registeredClientId;
  let approve: (fingerprint: string, revision: number, decision: HeadlessPlanReviewDecisionChoice) => Promise<{ok: boolean}>;
  try {
    let environment: Record<string, string>;
    if (kind === "Desktop") {
      connector = await startDesktopHeadlessLoopback({registrations, read: desktopRead,
        planReview: {hostIncarnationId, allowAssetDraftTransitions: true, execute: f.desktop.execute, runStep: f.desktop.runStep}});
      const pending = await registrations.beginPairing(workspaceId, f.current, "plan-review"); assert.equal(pending.status, "ready");
      const paired = await registrations.completePairing(pending.pairingCode); assert.equal(paired.status, "paired"); registeredClientId = paired.registeredClientId;
      const approvals = composeDesktopHeadlessPlanApprovals({hostIncarnationId, platform: f.platform, identity: f.identity,
        rootDirectory: f.rootDirectory, isOpen: f.current,
        allowAssetDraftTransitions: true, capturePlanReviewClients: registrations.capturePlanReviewClients});
      approve = async (fingerprint, expectedRevision, decision) => {
        const selection = {workspaceId, fingerprint, registeredClientId};
        assert.ok((await approvals.open(selection, {channel: "app-popup", isCurrent: f.current})).ok);
        return approvals.decide(selection, {fingerprint, expectedRevision, decision}, {channel: "app-popup", isCurrent: f.current});
      };
      environment = {AISB_HEADLESS_ENDPOINT: connector.endpoint, AISB_HEADLESS_FINGERPRINT: connector.fingerprint,
        AISB_HEADLESS_CREDENTIAL: paired.credential};
    } else {
      const identity = {...f.identity, registeredClientId, purpose: "plan-review" as const};
      const direct = await managedRead({version, operation: "assets.draft-inputs", input: {...target, selection: {kind: "studio-drafts", limit: 1}}}, identity, f.current);
      assert.ok(direct.ok, "Original Managed draft reader: " + JSON.stringify(direct));
      const app = express();
      app.use((request, response, next) => request.headers.authorization === "Bearer synthetic-asset-draft" &&
        request.headers["x-organization-id"] === f.identity.organizationId ? next() : response.status(403).end());
      closeRoutes = registerManagedHeadlessAgentRoutes(app, () => ({hostIncarnationId, identify: () => identity,
        isCurrent() {const hook = state.pendingHook; state.pendingHook = undefined; hook?.(); return f.current();},
        async read(input, _agent, live) {
          const result = await managedRead(input, identity, live), reply = state.replyOverride === undefined ? result : state.replyOverride;
          state.pendingHook = state.afterReply; return reply as HeadlessReadResult;
        }, author: async () => ({ok: false, code: "headless.forbidden"}), allowAssetDraftTransitions: true,
        planReview: (input, _agent, live) => f.managed(input, f.registration, live),
        planStep: (input, _agent, live) => f.managed.runStep!(input, f.registration, live)}));
      const certificate = await selfsigned.generate([{name: "commonName", value: "127.0.0.1"}], {keySize: 2048,
        extensions: [{name: "subjectAltName", altNames: [{type: 7, ip: "127.0.0.1"}]}]});
      const ca = path.join(f.rootDirectory, "asset-draft-test-ca.pem"); await writeFile(ca, certificate.cert, {flag: "wx"});
      server = createServer({key: certificate.private, cert: certificate.cert}, app);
      await new Promise<void>((resolve, reject) => {server!.once("error", reject); server!.listen(0, "127.0.0.1", resolve);});
      const address = server.address(); assert.ok(address && typeof address !== "string");
      const document = {...target, windowId: randomUUID(), uiIncarnationId: randomUUID()};
      approve = async (fingerprint, expectedRevision, decision) => {
        const selection = {workspaceId, registeredClientId, fingerprint};
        const view = await f.browser({operation: "open", selection, document}, f.identity, f.current, f.current, "authenticated-chat");
        assert.ok(view.ok && view.value && typeof view.value === "object" && "viewId" in view.value, JSON.stringify(view));
        return f.browser({operation: "decide", document, decision: {selection, viewId: String(view.value.viewId), expectedRevision, decision}},
          f.identity, f.current, f.current, "authenticated-chat");
      };
      environment = {AISB_HEADLESS_MODE: "managed", AISB_HEADLESS_MANAGED_ORIGIN: `https://127.0.0.1:${address.port}`,
        AISB_HEADLESS_MANAGED_CREDENTIAL: "synthetic-asset-draft", AISB_HEADLESS_MANAGED_ORGANIZATION_ID: f.identity.organizationId,
        AISB_HEADLESS_MANAGED_WORKSPACE_ID: workspaceId, NODE_EXTRA_CA_CERTS: ca};
    }
    await client.connect(new StdioClientTransport({command: process.execPath, args: ["--import", "tsx", entrypoint], stderr: "ignore", maxBufferSize: 256 * 1024,
      env: {...environment, AISB_HEADLESS_ENABLE_PLAN_REVIEW: "1", TSX_DISABLE_CACHE: "1"}}));
    const call = async (name: string, args: Record<string, unknown>) => decode(await client.callTool({name, arguments: {...target, ...args}}));
    const reference = JSON.parse(await readFile("skills/control-ai-system-builder/references/mcp-tools.json", "utf8")) as {modes: {mode: string; tools: string[]}[]};
    const listedTools = await client.listTools(), expected = reference.modes.find(row => row.mode === (kind === "Desktop" ? "plan-review" : "managed-plan-review"));
    assert.ok(expected); assert.deepEqual(listedTools.tools.map(tool => tool.name).sort(), [...expected.tools].sort(), "Reuse the exact documented tool surface.");
    const selection = {kind: "studio-drafts" as const, limit: 1};
    const metadata = await call("aisb_asset_metadata", {selection: {kind: "draft-inputs", query: selection}});
    assert.equal(metadata.ok, true, JSON.stringify(metadata));
    const inventory = readHeadlessAssetDraftInputs(metadata.value, {version, operation: "assets.draft-inputs", input: {...target, selection}});
    assert.ok(inventory.kind === "studio-drafts" && inventory.drafts.length === 1);
    assert.doesNotMatch(JSON.stringify(metadata), /Private|sourceArtifact|semanticDefinition|defaultConfiguration|createdBy/);
    const changes = [
      {kind: "review-studio" as const, draftId: "studio.existing", expectedRevision: 1},
      {kind: "publish-studio" as const, draftId: "studio.existing", expectedRevision: 2},
      {kind: "review-derived" as const, customizationId: "customization.existing", expectedRevision: 1},
      {kind: "publish-derived" as const, customizationId: "customization.existing", expectedRevision: 2},
    ];
    for (const change of changes) {
      const input = {...target, idempotencyKey: randomUUID(), change};
      const preparation = await call("aisb_asset_metadata", {selection: {kind: "prepare-draft-transition", idempotencyKey: input.idempotencyKey, change}});
      assert.equal(preparation.ok, true, JSON.stringify(preparation));
      const prepared = readHeadlessPreparedAssetDraftTransition(preparation.value, {version, operation: "assets.prepare-draft-transition", input});
      if (kind === "Managed") {
        for (const value of [{...prepared, reviewValidation: "passed"}, {...prepared, privateSource: "PRIVATE SOURCE"},
          {...prepared, proposal: {...prepared.proposal, sourceFingerprint: "sha256:" + "f".repeat(64)}}]) {
          state.replyOverride = {...preparation, value};
          const denied = await call("aisb_asset_metadata", {selection: {kind: "prepare-draft-transition", idempotencyKey: input.idempotencyKey,
            change, sourceFingerprint: prepared.proposal.sourceFingerprint}});
          assert.equal(denied.ok, false); assert.doesNotMatch(JSON.stringify(denied), /PRIVATE SOURCE/);
        }
        state.replyOverride = undefined;
      }
      const steps = [prepared.proposal], parsed = parseHeadlessBuildPlanProposal({...target, steps}, hostIncarnationId, caps); assert.ok(parsed.ok);
      const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
      const preview = await call("aisb_preview_build_plan", {steps}); assert.deepEqual(preview, {ok: true, value: {...parsed.preview, fingerprint}});
      const submitted = readHeadlessPlanReviewAgentResult(await call("aisb_request_build_plan_approval", {steps, fingerprint}), fingerprint, 1); assert.ok(submitted.ok);
      assert.equal((await call("aisb_run_approved_build_step", {fingerprint, approvalRevision: submitted.value.revision, step: 1})).ok, false);
      const mode = kind === "Desktop" ? "whole-plan" : "each-change";
      assert.ok((await approve(fingerprint, submitted.value.revision, mode === "whole-plan" ? {kind: "approve", mode} : {kind: "approve", mode, step: 1})).ok);
      const status = readHeadlessPlanReviewAgentResult(await call("aisb_build_plan_approval_status", {fingerprint}), fingerprint, 1); assert.ok(status.ok);
      const exact = {...target, fingerprint, approvalRevision: status.value.revision, step: 1};
      const saved = readHeadlessPlanStepResult(await call("aisb_run_approved_build_step", exact), exact, caps);
      assert.ok(saved.ok && "operation" in saved.value && saved.value.operation === "assets.transition-draft", JSON.stringify(saved));
      assert.equal(saved.value.kind, "committed");
      const replay = readHeadlessPlanStepResult(await call("aisb_run_approved_build_step", exact), exact, caps);
      assert.ok(replay.ok && replay.value.kind === "replayed");
      assert.ok((await approve(fingerprint, status.value.revision, {kind: "revoke"})).ok);
      assert.equal((await call("aisb_run_approved_build_step", exact)).ok, false);
    }
    assert.equal((await f.documents.listDocuments("headless/asset-authoring/transition-receipts")).length, 4);
    if (kind === "Managed") {
      const query = {kind: "draft-inputs", query: selection};
      for (const reply of [{...metadata, private: "PRIVATE SOURCE"}, {...metadata, operation: "assets.read"},
        {...metadata, value: {...metadata.value as object, workspaceId: "workspace.foreign"}}]) {
        state.replyOverride = reply; const denied = await call("aisb_asset_metadata", {selection: query});
        assert.equal(denied.ok, false); assert.doesNotMatch(JSON.stringify(denied), /PRIVATE SOURCE|workspace.foreign/);
      }
      let traps = 0;
      state.replyOverride = new Proxy({}, {ownKeys() {traps++; throw new Error("Active reply");}});
      assert.equal((await call("aisb_asset_metadata", {selection: query})).ok, false); assert.equal(traps, 0);
      const mutable = structuredClone(metadata); state.replyOverride = mutable;
      state.afterReply = () => {const body = mutable.value as {drafts: {draftId: string}[]}; body.drafts[0].draftId = "studio.tampered";};
      const detached = await call("aisb_asset_metadata", {selection: query}); assert.equal(detached.ok, true); assert.deepEqual(detached.value, metadata.value);
      state.replyOverride = undefined; state.afterReply = () => {f.state.live = false;};
      assert.equal((await call("aisb_asset_metadata", {selection: query})).ok, false, "Withdrawal prevents late publication.");
    }
  } finally {
    f.state.live = false;
    try {await client.close();} finally {
      closeRoutes?.();
      try {await connector?.close();} finally {
        if (server?.listening) await new Promise<void>((resolve, reject) => server!.close(error => error ? reject(error) : resolve()));
      }
    }
  }
});
