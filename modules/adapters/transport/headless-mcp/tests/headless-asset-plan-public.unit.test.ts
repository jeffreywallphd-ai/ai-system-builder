import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import {writeFile} from "node:fs/promises";
import {createServer, type Server} from "node:https";
import path from "node:path";
import test from "node:test";
import express from "express";
import selfsigned from "selfsigned";
import {Client} from "@modelcontextprotocol/client";
import {StdioClientTransport} from "@modelcontextprotocol/client/stdio";
import {fixture as databaseFixture, workspaceId} from "../../../../hosts/shared/composition/tests/headless-model-download-root-fixture";
import {createLocalWorkspaceRepository, createLocalWorkspaceSystemPackActivationRepository} from "../../../persistence/workspace";
import {createLocalEffectiveAssetProjectionRepositoryAdapter} from "../../../persistence/effective-asset-projections";
import {createLocalAssetCompositionPlanRepositoryAdapter} from "../../../persistence/asset-composition";
import type {StructuredDocumentStore} from "../../../persistence/shared";
import {createDesktopHeadlessClientAuthority} from "../../../security/headless";
import {startDesktopHeadlessLoopback} from "../../headless-loopback";
import {registerManagedHeadlessAgentRoutes} from "../../api-express/headless/registerManagedHeadlessAgentRoutes";
import {composeDesktopWorkspaceAuthorization} from "../../../../hosts/desktop/composition/composeDesktopWorkspaceAuthorization";
import {composeDesktopHeadlessReads} from "../../../../hosts/desktop/composition/composeDesktopHeadlessReads";
import {composeManagedAgentReads} from "../../../../hosts/server/composition/composeManagedAgentReads";
import {composeDesktopHeadlessPlanReview} from "../../../../hosts/desktop/composition/composeDesktopHeadlessPlanReview";
import {composeManagedHeadlessPlanReview} from "../../../../hosts/server/composition/composeManagedHeadlessPlanReview";
import {composeDesktopHeadlessPlanApprovals} from "../../../../hosts/desktop/composition/composeDesktopHeadlessPlanApprovals";
import {composeManagedHeadlessPlanApprovals} from "../../../../hosts/server/composition/composeManagedHeadlessPlanApprovals";
import {composeHeadlessAssetPlanInputs} from "../../../../hosts/shared/composition/headlessAssetPlanInputs";
import {composeHeadlessAssetMetadata} from "../../../../hosts/shared/composition/headlessAssetMetadata";
import {composeHeadlessAssetCompositionPreview} from "../../../../hosts/shared/composition/headlessAssetCompositionPreview";
import {workflowCandidate} from "../../../../hosts/shared/composition/tests/headless-asset-composition-fixture";
import {createSystemFoundationWorkspaceActivation} from "../../../../application/use-cases/workspace/workspace-system-pack-activation-policy";
import {SYSTEM_FOUNDATION_CURRENT_PACK_VERSION} from "../../../../application/services/asset-packs/system-packs/system-foundation-pack.constants";
import {WorkspaceAssetAccessService} from "../../../../application/services/asset/workspace-asset-access.service";
import {normalizeEffectiveAssetProjectionRecord} from "../../../../contracts/effective-asset-projections";
import {createTenantPlacementConfig} from "../../../../contracts/config";
import {HEADLESS_CONTRACT_VERSION as version, isHeadlessHostIncarnationId, parseHeadlessBuildPlanProposal,
  readHeadlessPreparedAssetPlanChange, readHeadlessPlanReviewAgentResult, readHeadlessPlanStepResult,
  readHeadlessAssetInventory, readHeadlessAssetRecord, readHeadlessAssetCompositionPreview,
  type HeadlessAssetPlanChange, type HeadlessPlanReviewDecisionChoice, type HeadlessReadResult} from "../../../../contracts/headless";

const entrypoint = path.resolve("modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts");
const caps = {allowLocalFileSave: false, allowAssetPlanChanges: true} as const;
type Envelope = {ok?: unknown; value?: unknown; operation?: unknown; code?: unknown};
function decode(result: Awaited<ReturnType<Client["callTool"]>>): Envelope {
  const content = result.content?.[0]; assert.equal(content?.type, "text");
  if (content?.type !== "text") throw new Error("Expected a finite tool response.");
  return JSON.parse(content.text) as Envelope;
}

for (const kind of ["Desktop", "Managed"] as const) test(`official MCP ${kind} asset plan approval and Save use original routes and owners`, {timeout: 45_000}, async t => {
  // Reuse the original SQLite/identity/positive-root cleanup fixture. Its
  // provider stub remains unused: no Model or provider operation is invoked.
  const f = await databaseFixture(t), platform: StructuredDocumentStore = kind === "Managed" ? {...f.documents,
    async publishWithStableReads(check, publish) {
      return f.documents.runInOwnedTransaction!(async owner => await check(owner) && publish(), () => {});
    }} : f.documents;
  // This is controlled Root/route evidence. Actual PostgreSQL/RLS and complete
  // Desktop/browser application journeys remain separate roadmap tasks.
  const hostId = randomUUID(); assert.ok(isHeadlessHostIncarnationId(hostId)); const hostIncarnationId = hostId;
  const target = {hostIncarnationId, workspaceId}, state = {live: true, replyOverride: undefined as unknown,
    afterReply: undefined as (() => void) | undefined, pendingHook: undefined as (() => void) | undefined};
  const current = () => state.live, rootDirectory = f.folder, documents = platform.forOrganization(f.identity.organizationId);
  const workspaces = createLocalWorkspaceRepository({documents, rootDirectory});
  const authorization = composeDesktopWorkspaceAuthorization({documents: platform, localIdentity: f.identity});
  const access = new WorkspaceAssetAccessService({workspaceRepository: workspaces, workspaceAuthorization: authorization});
  await createLocalWorkspaceSystemPackActivationRepository({documents, rootDirectory}).saveWorkspaceSystemPackActivation(
    createSystemFoundationWorkspaceActivation(workspaceId, f.identity.createdAt, undefined, SYSTEM_FOUNDATION_CURRENT_PACK_VERSION));
  const inputs = composeHeadlessAssetPlanInputs(documents, rootDirectory, access);
  const metadataOwner = await composeHeadlessAssetMetadata(documents, rootDirectory, access);
  const previewOwner = await composeHeadlessAssetCompositionPreview(documents, rootDirectory, access);
  const projections = createLocalEffectiveAssetProjectionRepositoryAdapter({documents, rootDir: rootDirectory});
  for (const id of ["data", "format", "report"]) {
    const reference = {kind: "asset-definition-version" as const, id: `example.${id}` as never, version: "1.0.0"};
    await projections.saveEffectiveAssetProjectionRecord(normalizeEffectiveAssetProjectionRecord({projectionId: `projection.${id}` as never,
      targetWorkspaceId: workspaceId, source: {sourceKind: "workspace-authored", targetWorkspaceId: workspaceId, effectiveAssetReference: reference},
      target: {targetWorkspaceId: workspaceId, effectiveAssetReference: reference, intendedPolicy: "safe-fields-only"}, effectiveAssetReference: reference,
      sourceKind: "workspace-authored", status: "ready", policy: "safe-fields-only", projectedFields: {}, diagnostics: [], blockers: [],
      provenance: {kind: "projected-from-authored-asset-revision", targetWorkspaceId: workspaceId, operationAt: f.identity.createdAt},
      createdAt: f.identity.createdAt, updatedAt: f.identity.createdAt}));
  }
  const plans = createLocalAssetCompositionPlanRepositoryAdapter({documents, rootDir: rootDirectory});
  const base = {hostIncarnationId, platform, rootDirectory, workspaces, authorization, allowAssetPlanChanges: true};
  const contexts = {getCurrentOrganizationContext: () => f.identity}, placement = createTenantPlacementConfig({mode: "dedicated", organizationId: f.identity.organizationId});
  const desktopReview = composeDesktopHeadlessPlanReview({...base, identity: f.identity, isOpen: current});
  const managedReview = composeManagedHeadlessPlanReview({...base, contexts, placement});
  const registrations = createDesktopHeadlessClientAuthority({documents, identity: f.identity, canReadWorkspace: async () => current(), canReviewPlans: async () => current()});
  const unexpected = (): never => assert.fail("Asset metadata must not initialize systems, providers or models.");
  const desktopRead = composeDesktopHeadlessReads({hostIncarnationId, identity: f.identity, workspaceRepository: workspaces, authorization,
    getUseCases: unexpected, getAssetPlanInputs: async () => inputs, getAssetMetadata: async () => metadataOwner,
    getAssetCompositionPreview: async () => previewOwner, isOpen: current});
  const managedRead = composeManagedAgentReads({hostIncarnationId, contexts, workspaces, authorization, getAssetPlanInputs: async () => inputs,
    getAssetMetadata: async () => metadataOwner, getAssetCompositionPreview: async () => previewOwner,
    systems: {listTemplates: {execute: unexpected}, read: {execute: unexpected}}});
  const client = new Client({name: "asset-plan-public-" + kind, version: "1.0.0"});
  let connector: Awaited<ReturnType<typeof startDesktopHeadlessLoopback>> | undefined, server: Server | undefined, closeRoutes: (() => void) | undefined;
  let registeredClientId: string = randomUUID();
  let approve: (fingerprint: string, revision: number, decision: HeadlessPlanReviewDecisionChoice) => Promise<{ok: boolean}>;
  try {
    let environment: Record<string, string>;
    if (kind === "Desktop") {
      connector = await startDesktopHeadlessLoopback({registrations, read: desktopRead,
        planReview: {hostIncarnationId, allowAssetPlanChanges: true, execute: desktopReview.execute, runStep: desktopReview.runStep}});
      const pending = await registrations.beginPairing(workspaceId, current, "plan-review"); assert.equal(pending.status, "ready");
      const paired = await registrations.completePairing(pending.pairingCode); assert.equal(paired.status, "paired");
      registeredClientId = paired.registeredClientId;
      const approvals = composeDesktopHeadlessPlanApprovals({...base, identity: f.identity, isOpen: current,
        capturePlanReviewClients: registrations.capturePlanReviewClients});
      approve = async (fingerprint, expectedRevision, decision) => {
        const selection = {workspaceId, fingerprint, registeredClientId};
        assert.ok((await approvals.open(selection, {channel: "app-popup", isCurrent: current})).ok);
        return approvals.decide(selection, {fingerprint, expectedRevision, decision}, {channel: "app-popup", isCurrent: current});
      };
      environment = {AISB_HEADLESS_ENDPOINT: connector.endpoint, AISB_HEADLESS_FINGERPRINT: connector.fingerprint,
        AISB_HEADLESS_CREDENTIAL: paired.credential};
    } else {
      const registration = {...f.identity, registeredClientId, purpose: "plan-review" as const, isCurrent: current};
      const identity = {organizationId: f.identity.organizationId, principalId: f.identity.principalId, registeredClientId, purpose: "plan-review" as const};
      const app = express();
      app.use((request, response, next) => request.headers.authorization === "Bearer synthetic-asset-plan" &&
        request.headers["x-organization-id"] === f.identity.organizationId ? next() : response.status(403).end());
      closeRoutes = registerManagedHeadlessAgentRoutes(app, () => ({hostIncarnationId, identify: () => identity,
        isCurrent() {const hook = state.pendingHook; state.pendingHook = undefined; hook?.(); return current();},
        async read(input, _agent, live) {
          const result = await managedRead(input, identity, live);
          const reply = state.replyOverride === undefined ? result : state.replyOverride;
          state.pendingHook = state.afterReply;
          return reply as HeadlessReadResult; // Controlled faulty-port injection below.
        }, author: async () => ({ok: false, code: "headless.forbidden"}),
        allowAssetPlanChanges: true, planReview: (input, _agent, live) => managedReview(input, registration, live),
        planStep: (input, _agent, live) => managedReview.runStep!(input, registration, live)}));
      const certificate = await selfsigned.generate([{name: "commonName", value: "127.0.0.1"}], {keySize: 2048,
        extensions: [{name: "subjectAltName", altNames: [{type: 7, ip: "127.0.0.1"}]}]});
      const ca = path.join(f.folder, "asset-plan-test-ca.pem"); await writeFile(ca, certificate.cert, {flag: "wx"});
      server = createServer({key: certificate.private, cert: certificate.cert}, app);
      await new Promise<void>((resolve, reject) => {server!.once("error", reject); server!.listen(0, "127.0.0.1", resolve);});
      const address = server.address(); assert.ok(address && typeof address !== "string");
      const approvals = composeManagedHeadlessPlanApprovals({...base, planClientId: registeredClientId, contexts, placement});
      const document = {...target, windowId: randomUUID(), uiIncarnationId: randomUUID()};
      approve = async (fingerprint, expectedRevision, decision) => {
        const selection = {workspaceId, registeredClientId, fingerprint};
        const view = await approvals({operation: "open", selection, document}, f.identity, current, current, "authenticated-chat");
        assert.ok(view.ok && view.value && typeof view.value === "object" && "viewId" in view.value, JSON.stringify(view));
        return approvals({operation: "decide", document, decision: {selection, viewId: String(view.value.viewId), expectedRevision, decision}},
          f.identity, current, current, "authenticated-chat");
      };
      environment = {AISB_HEADLESS_MODE: "managed", AISB_HEADLESS_MANAGED_ORIGIN: `https://127.0.0.1:${address.port}`,
        AISB_HEADLESS_MANAGED_CREDENTIAL: "synthetic-asset-plan", AISB_HEADLESS_MANAGED_ORGANIZATION_ID: f.identity.organizationId,
        AISB_HEADLESS_MANAGED_WORKSPACE_ID: workspaceId, NODE_EXTRA_CA_CERTS: ca};
    }
    await client.connect(new StdioClientTransport({command: process.execPath, args: ["--import", "tsx", entrypoint], stderr: "ignore", maxBufferSize: 256 * 1024,
      env: {...environment, AISB_HEADLESS_ENABLE_PLAN_REVIEW: "1", TSX_DISABLE_CACHE: "1"}}));
    const call = async (name: string, args: Record<string, unknown>) => decode(await client.callTool({name, arguments: {...target, ...args}}));
    const listed = await call("aisb_asset_metadata", {selection: {kind: "list", limit: 1}}); assert.equal(listed.ok, true, JSON.stringify(listed));
    const inventory = readHeadlessAssetInventory(listed.value, {...target, limit: 1}); assert.ok(inventory && inventory.assets.length === 1);
    const definitionRef = inventory.assets[0].definitionRef;
    const detail = await call("aisb_asset_metadata", {selection: {kind: "definition", definitionRef}}); assert.equal(detail.ok, true, JSON.stringify(detail));
    assert.ok(readHeadlessAssetRecord(detail.value, {...target, definitionRef}));
    const selection = {kind: "candidate" as const, candidate: workflowCandidate()};
    const compatibility = await call("aisb_asset_metadata", {selection: {kind: "composition-preview", preview: selection}});
    assert.equal(compatibility.ok, true, JSON.stringify(compatibility));
    assert.ok(readHeadlessAssetCompositionPreview(compatibility.value, {version, operation: "assets.preview-composition", input: {...target, selection}}));
    const metadata = await call("aisb_asset_metadata", {selection: {kind: "plan-inputs", query: {kind: "projections"}}}); assert.equal(metadata.ok, true, JSON.stringify(metadata));
    const change: HeadlessAssetPlanChange = {kind: "build", name: "Source formatting and report", assets: [
      {projectionId: "projection.data" as never, role: "data-source"}, {projectionId: "projection.format" as never, role: "processor"},
      {projectionId: "projection.report" as never, role: "output"}], connections: [
      {sourceProjectionId: "projection.data" as never, targetProjectionId: "projection.format" as never, relationshipKind: "feeds-into"},
      {sourceProjectionId: "projection.format" as never, targetProjectionId: "projection.report" as never, relationshipKind: "feeds-into"}]};
    const input = {...target, idempotencyKey: randomUUID(), change};
    const preparation = await call("aisb_asset_metadata", {selection: {kind: "prepare-plan-change", idempotencyKey: input.idempotencyKey, change}});
    assert.equal(preparation.ok, true, JSON.stringify(preparation));
    const prepared = readHeadlessPreparedAssetPlanChange(preparation.value, {version, operation: "assets.prepare-plan-change", input});
    const steps = [prepared.proposal], parsed = parseHeadlessBuildPlanProposal({...target, steps}, hostIncarnationId, caps); assert.ok(parsed.ok);
    const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
    const preview = await call("aisb_preview_build_plan", {steps}); assert.deepEqual(preview, {ok: true, value: {...parsed.preview, fingerprint}});
    const submitted = readHeadlessPlanReviewAgentResult(await call("aisb_request_build_plan_approval", {steps, fingerprint}), fingerprint, 1); assert.ok(submitted.ok);
    assert.equal((await call("aisb_run_approved_build_step", {fingerprint, approvalRevision: submitted.value.revision, step: 1})).ok, false);
    assert.equal((await plans.listAssetCompositionPlanRecords({targetWorkspaceId: workspaceId})).records.length, 0);
    const mode = kind === "Desktop" ? "whole-plan" : "each-change";
    assert.ok((await approve(fingerprint, submitted.value.revision, mode === "whole-plan" ? {kind: "approve", mode} : {kind: "approve", mode, step: 1})).ok);
    const status = readHeadlessPlanReviewAgentResult(await call("aisb_build_plan_approval_status", {fingerprint}), fingerprint, 1); assert.ok(status.ok);
    const exact = {...target, fingerprint, approvalRevision: status.value.revision, step: 1};
    const saved = readHeadlessPlanStepResult(await call("aisb_run_approved_build_step", exact), exact, caps);
    assert.ok(saved.ok && "operation" in saved.value && saved.value.operation === "assets.change-plan", JSON.stringify(saved));
    const plan = await plans.readAssetCompositionPlanRecord(workspaceId, saved.value.reference.planId); assert.ok(plan);
    assert.deepEqual(plan.nodes.map(node => node.role), ["data-source", "processor", "output"]); assert.equal(plan.relationships.length, 2);
    const replay = readHeadlessPlanStepResult(await call("aisb_run_approved_build_step", exact), exact, caps);
    assert.ok(replay.ok && replay.value.kind === "replayed"); assert.equal((await plans.listAssetCompositionPlanRecords({targetWorkspaceId: workspaceId})).records.length, 1);
    assert.ok((await approve(fingerprint, status.value.revision, {kind: "revoke"})).ok);
    assert.equal((await call("aisb_run_approved_build_step", exact)).ok, false);
    if (kind === "Managed") {
      const selection = {kind: "plan-inputs", query: {kind: "projections"}};
      for (const reply of [{...metadata, private: "PRIVATE SOURCE"}, {...metadata, operation: "assets.read"},
        {...metadata, value: {...metadata.value as object, workspaceId: "workspace.foreign"}}]) {
        state.replyOverride = reply;
        const denied = await call("aisb_asset_metadata", {selection}); assert.equal(denied.ok, false);
        assert.doesNotMatch(JSON.stringify(denied), /PRIVATE SOURCE|workspace.foreign/);
      }
      let traps = 0;
      state.replyOverride = new Proxy({}, {ownKeys() {traps++; throw new Error("Active reply must not be inspected.");}});
      assert.equal((await call("aisb_asset_metadata", {selection})).ok, false); assert.equal(traps, 0);
      const mutable = structuredClone(metadata);
      state.replyOverride = mutable;
      state.afterReply = () => {const body = mutable.value as {projections: {projectionId: string}[]}; body.projections[0].projectionId = "projection.tampered";};
      const detached = await call("aisb_asset_metadata", {selection}); assert.equal(detached.ok, true);
      assert.deepEqual(detached.value, metadata.value, "Later currentness callbacks cannot alter a captured response.");
      state.replyOverride = undefined;
      state.afterReply = () => {state.live = false;};
      assert.equal((await call("aisb_asset_metadata", {selection})).ok, false, "Permission withdrawal prevents response publication.");
    }
    assert.equal(f.reads(), 0, "No provider or Model metadata operation is permitted.");
  } finally {
    state.live = false;
    try {await client.close();} finally {
      closeRoutes?.();
      try {await connector?.close();} finally {
        if (server?.listening) await new Promise<void>((resolve, reject) => server!.close(error => error ? reject(error) : resolve()));
      }
    }
  }
});
