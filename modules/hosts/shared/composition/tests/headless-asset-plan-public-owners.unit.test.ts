import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import test, {type TestContext} from "node:test";
import {mkdtemp, realpath, lstat, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {createInMemoryStructuredDocumentStore, type StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {openLocalSqliteDatabase, resolveLocalSqliteDatabasePolicy} from "../../../../adapters/persistence/sqlite";
import {initializeLocalIdentityProfile} from "../../../../adapters/security/local-identity";
import {createStructuredOrganizationRepositories} from "../../../../adapters/persistence/organization";
import {createLocalWorkspaceRepository} from "../../../../adapters/persistence/workspace";
import {createLocalEffectiveAssetProjectionRepositoryAdapter} from "../../../../adapters/persistence/effective-asset-projections";
import {createLocalAssetCompositionPlanRepositoryAdapter} from "../../../../adapters/persistence/asset-composition";
import {createLocalAssetDefinitionRepositoryAdapter} from "../../../../adapters/persistence/asset";
import {normalizeAssetId, type AssetDefinition} from "../../../../contracts/asset";
import {normalizeEffectiveAssetProjectionRecord} from "../../../../contracts/effective-asset-projections";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {createTenantPlacementConfig} from "../../../../contracts/config";
import {HEADLESS_CONTRACT_VERSION as version, isHeadlessHostIncarnationId, parseHeadlessBuildPlanProposal,
  readHeadlessPlanReviewAgentRequest, readHeadlessPlanStepResult, type HeadlessAssetPlanChange, type HeadlessPlanStepRequest,
  type HeadlessPlanReviewDecisionChoice} from "../../../../contracts/headless";
import {WorkspaceAssetAccessService} from "../../../../application/services/asset/workspace-asset-access.service";
import {composeDesktopWorkspaceAuthorization} from "../../../desktop/composition/composeDesktopWorkspaceAuthorization";
import {composeDesktopHeadlessPlanReview} from "../../../desktop/composition/composeDesktopHeadlessPlanReview";
import {composeDesktopHeadlessPlanApprovals} from "../../../desktop/composition/composeDesktopHeadlessPlanApprovals";
import {composeManagedHeadlessPlanReview} from "../../../server/composition/composeManagedHeadlessPlanReview";
import {composeManagedHeadlessPlanApprovals} from "../../../server/composition/composeManagedHeadlessPlanApprovals";
import {composeHeadlessAssetPlanInputs} from "../headlessAssetPlanInputs";

const rawHost = "a19268c1-5938-4fb0-a61f-9c38c9824d64"; assert.ok(isHeadlessHostIncarnationId(rawHost));
const hostIncarnationId = rawHost, workspaceId = createWorkspaceId("workspace.asset-plan-public"), at = "2026-11-30T00:00:00.000Z";
const capabilities = {allowLocalFileSave: false, allowAssetPlanChanges: true} as const;
async function fixture(t: TestContext, kind: "Desktop" | "Managed", enabled = true) {
  // Exercise original Root/business owners against SQLite, with a controlled
  // stable-publication port for unit tests. Actual Managed PostgreSQL locking
  // and host qualification remain the separate application journey.
  let database: Awaited<ReturnType<typeof openLocalSqliteDatabase>> | undefined;
  if (kind === "Managed") {
    const parent = await realpath(tmpdir()), directory = await realpath(await mkdtemp(path.join(parent, "asset-plan-public-")));
    const original = await lstat(directory, {bigint: true});
    database = await openLocalSqliteDatabase({policy: resolveLocalSqliteDatabasePolicy({dataRootDirectory: directory})});
    const owned = database;
    t.after(async () => {
      await owned.close();
      const observed = await lstat(directory, {bigint: true});
      assert.equal(await realpath(directory), directory); assert.equal(path.dirname(directory), parent);
      assert.ok(observed.isDirectory() && !observed.isSymbolicLink()); assert.equal(observed.dev, original.dev); assert.equal(observed.ino, original.ino);
      await rm(directory, {recursive: true});
    });
  }
  const originalStore = database?.documents ?? createInMemoryStructuredDocumentStore();
  const platform: StructuredDocumentStore = kind === "Managed" ? {...originalStore,
    async publishWithStableReads(check, publish) {
      return originalStore.runInOwnedTransaction!(async owner => await check(owner) && publish(), () => {});
    }} : originalStore;
  const rootDirectory = "synthetic-asset-plan-public-root";
  const identity = await initializeLocalIdentityProfile({documents: platform, organizationDisplayName: "Synthetic", principalDisplayName: "Synthetic",
    now: () => at, createId: randomUUID});
  const documents = platform.forOrganization(identity.organizationId), workspaces = createLocalWorkspaceRepository({documents, rootDirectory});
  await workspaces.saveWorkspace({workspaceId, organizationId: identity.organizationId, displayName: "Report workspace", status: "active", createdAt: at, updatedAt: at});
  const projections = createLocalEffectiveAssetProjectionRepositoryAdapter({documents, rootDir: rootDirectory});
  const definitions = createLocalAssetDefinitionRepositoryAdapter({documents, rootDir: rootDirectory});
  const types = {data: "data-source", format: "workflow-step", report: "document"} as const;
  for (const id of ["data", "format", "report"] as const) {
    const definition: AssetDefinition = {definitionId: normalizeAssetId(`example.${id}`), version: "1.0.0", assetType: types[id],
      assetFamily: "behavioral", displayName: id, description: "Synthetic report planning component", lifecycleStatus: "published",
      provenance: {sourceKind: "human-authored"}};
    await definitions.saveDefinition(definition);
    const reference = {kind: "asset-definition-version" as const, id: `example.${id}` as never, version: "1.0.0"};
    await projections.saveEffectiveAssetProjectionRecord(normalizeEffectiveAssetProjectionRecord({projectionId: `projection.${id}` as never,
      targetWorkspaceId: workspaceId, source: {sourceKind: "workspace-authored", targetWorkspaceId: workspaceId, effectiveAssetReference: reference},
      target: {targetWorkspaceId: workspaceId, effectiveAssetReference: reference, intendedPolicy: "safe-fields-only"}, effectiveAssetReference: reference,
      sourceKind: "workspace-authored", status: "ready", policy: "safe-fields-only", projectedFields: {}, diagnostics: [], blockers: [],
      provenance: {kind: "projected-from-authored-asset-revision", targetWorkspaceId: workspaceId, operationAt: at}, createdAt: at, updatedAt: at}));
  }
  const registeredClientId = randomUUID(), state = {live: true, grant: true, read: true, operation: true, context: identity};
  const current = () => state.live && state.grant;
  const contexts = {getCurrentOrganizationContext: () => state.context};
  const authorization = composeDesktopWorkspaceAuthorization({documents: platform, localIdentity: identity});
  const access = new WorkspaceAssetAccessService({workspaceRepository: workspaces, workspaceAuthorization: authorization});
  const inputs = composeHeadlessAssetPlanInputs(documents, rootDirectory, access);
  const base = {hostIncarnationId, platform, rootDirectory, workspaces, authorization, allowAssetPlanChanges: enabled};
  const desktop = composeDesktopHeadlessPlanReview({...base, identity, isOpen: () => state.live});
  const placement = createTenantPlacementConfig({mode: "dedicated", organizationId: identity.organizationId});
  const managed = composeManagedHeadlessPlanReview({...base, contexts, placement});
  const grant = {organizationId: identity.organizationId, principalId: identity.principalId, registeredClientId,
    workspaceIds: [workspaceId] as const, operations: ["host.describe"] as const, planReview: true as const, isCurrent: current, isReadCurrent: () => state.live && state.read,
    isOperationCurrent: () => state.live && state.operation};
  const registration = {...identity, registeredClientId, purpose: "plan-review" as const, isCurrent: current};
  const popup = composeDesktopHeadlessPlanApprovals({...base, identity, isOpen: () => state.live,
    capturePlanReviewClients: async () => [{registeredClientId, isCurrent: current}]});
  const browser = composeManagedHeadlessPlanApprovals({...base, planClientId: registeredClientId, contexts, placement});
  const document = {hostIncarnationId, workspaceId, windowId: randomUUID(), uiIncarnationId: randomUUID()};
  const plans = createLocalAssetCompositionPlanRepositoryAdapter({documents, rootDir: rootDirectory});
  async function propose(changes: readonly HeadlessAssetPlanChange[]) {
    const steps = [];
    for (const change of changes) {
      const prepared = await inputs.execute({version, operation: "assets.prepare-plan-change", input: {hostIncarnationId, workspaceId,
        idempotencyKey: randomUUID(), change}}, {hostIncarnationId, context: {organizationId: identity.organizationId, principalId: identity.principalId, workspaceId}, clientId: registeredClientId,
        isCurrent: current, stillAllowed: async () => current()});
      assert.ok(prepared.ok && prepared.operation === "assets.prepare-plan-change", JSON.stringify(prepared)); steps.push(prepared.value.proposal);
    }
    const proposal = {hostIncarnationId, workspaceId, steps};
    const parsed = parseHeadlessBuildPlanProposal(proposal, hostIncarnationId, capabilities); assert.ok(parsed.ok);
    const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
    const decoded = readHeadlessPlanReviewAgentRequest({version, operation: "plan.submit", input: {...proposal, fingerprint}}, hostIncarnationId, capabilities); assert.ok(decoded.ok);
    const submitted = kind === "Desktop" ? await desktop.execute(decoded.request, grant, async () => grant)
      : await managed(decoded.request, registration, current);
    const selection = {workspaceId, registeredClientId, fingerprint};
    const status = async () => {
      const request = {operation: "plan.status", target: {hostIncarnationId, workspaceId, fingerprint}} as const;
      return kind === "Desktop" ? desktop.execute(request, grant, async () => grant) : managed(request, registration, current);
    };
    async function decide(decision: HeadlessPlanReviewDecisionChoice, channel: "app-popup" | "authenticated-chat") {
      const observed = await status(); assert.ok(observed.ok, JSON.stringify(observed));
      if (kind === "Desktop") {
        const view = await popup.open(selection, {channel, isCurrent: current}); assert.ok(view.ok, JSON.stringify(view));
        return popup.decide(selection, {fingerprint, expectedRevision: observed.value.revision, decision}, {channel, isCurrent: current});
      }
      const view = await browser({operation: "open", document, selection}, identity, current, current, channel);
      assert.ok(view.ok && typeof view.value === "object" && view.value && "viewId" in view.value, JSON.stringify(view));
      return browser({operation: "decide", document, decision: {selection, viewId: String(view.value.viewId), expectedRevision: observed.value.revision, decision}}, identity, current, current, channel);
    }
    async function run(step = 1) {
      const observed = await status(); assert.ok(observed.ok, JSON.stringify(observed));
      const request: HeadlessPlanStepRequest = {version, operation: "plan.run-step", input: {hostIncarnationId, workspaceId,
        fingerprint, approvalRevision: observed.value.revision, step}};
      const reply = kind === "Desktop" ? await desktop.runStep?.(request, grant, async () => grant) : await managed.runStep?.(request, registration, current);
      return reply ? {result: readHeadlessPlanStepResult(reply.result, request.input, capabilities), publishIfCurrent: reply.publishIfCurrent} : undefined;
    }
    return {submitted, decide, run, status, selection};
  }
  return {platform, identity, state, plans, projections, registeredClientId, propose,
    repositories: createStructuredOrganizationRepositories(platform)};
}

const report: HeadlessAssetPlanChange = {kind: "build", name: "Data formatting and report plan", assets: [
  {projectionId: "projection.data" as never, role: "data-source", label: "Collect source records"},
  {projectionId: "projection.format" as never, role: "processor", label: "Format source text"},
  {projectionId: "projection.report" as never, role: "output", label: "Produce report"}], connections: [
  {sourceProjectionId: "projection.data" as never, targetProjectionId: "projection.format" as never, relationshipKind: "feeds-into"},
  {sourceProjectionId: "projection.format" as never, targetProjectionId: "projection.report" as never, relationshipKind: "feeds-into"}]};

for (const kind of ["Desktop", "Managed"] as const) for (const mode of ["whole-plan", "each-change"] as const) {
  test(`${kind} approves, saves and replays a real three-component plan using ${mode}`, async t => {
    const f = await fixture(t, kind), p = await f.propose([report, {kind: "create", name: "Independent review plan"}]);
    assert.ok(p.submitted.ok, JSON.stringify(p.submitted));
    assert.equal((await p.run())?.result.ok, false, "No save before the user approves.");
    const channel = mode === "whole-plan" ? "app-popup" : "authenticated-chat";
    assert.ok((await p.decide(mode === "whole-plan" ? {kind: "approve", mode} : {kind: "approve", mode, step: 1}, channel)).ok);
    if (mode === "each-change") assert.equal((await p.run(2))?.result.ok, false);
    const first = await p.run(); assert.ok(first?.result.ok && "operation" in first.result.value && first.result.value.operation === "assets.change-plan", JSON.stringify(first));
    const saved = await f.plans.readAssetCompositionPlanRecord(workspaceId, first.result.value.reference.planId); assert.ok(saved);
    assert.deepEqual(saved.nodes.map(node => node.role), ["data-source", "processor", "output"]); assert.equal(saved.relationships.length, 2);
    assert.ok(await first.publishIfCurrent?.(() => true));
    if (mode === "each-change") assert.ok((await p.decide({kind: "approve", mode, step: 2}, channel)).ok);
    assert.ok((await p.run(2))?.result.ok);
    const replay = await p.run(); assert.ok(replay?.result.ok && replay.result.value.kind === "replayed", JSON.stringify(replay));
    await p.decide({kind: "revoke"}, channel);
    assert.equal((await p.run())?.result.ok, false, "Revocation also denies replay.");
    assert.equal(await first.publishIfCurrent?.(() => assert.fail("Revoked results cannot be published.")), false);
  });
}

for (const kind of ["Desktop", "Managed"] as const) test(`${kind} denies changed sources and original membership withdrawal`, async t => {
  const f = await fixture(t, kind), p = await f.propose([report]); assert.ok(p.submitted.ok);
  assert.ok((await p.decide({kind: "approve", mode: "whole-plan"}, "app-popup")).ok);
  const projection = await f.projections.readEffectiveAssetProjectionRecord(workspaceId, "projection.data" as never); assert.ok(projection);
  await f.projections.updateEffectiveAssetProjectionRecord({...projection, projectedFields: {summary: "Private source mutation"}});
  const denied = await p.run(); assert.equal(denied?.result.ok, false);
  assert.equal((await f.plans.listAssetCompositionPlanRecords({targetWorkspaceId: workspaceId})).records.length, 0);
  const membership = await f.repositories.memberships.readMembership(f.identity); assert.ok(membership);
  await f.repositories.memberships.saveMembership({...membership, status: "suspended"});
  assert.equal((await p.status()).ok, false);
  assert.doesNotMatch(JSON.stringify(denied), /Private source mutation|stack|configuration/);
});

for (const kind of ["Desktop", "Managed"] as const) test(`${kind} updates and validates a saved report plan through every original action`, async t => {
  const f = await fixture(t, kind);
  async function apply(change: HeadlessAssetPlanChange) {
    const p = await f.propose([change]); assert.ok(p.submitted.ok, JSON.stringify(p.submitted));
    assert.ok((await p.decide({kind: "approve", mode: "whole-plan"}, "app-popup")).ok);
    const result = await p.run(); assert.ok(result?.result.ok && "operation" in result.result.value && result.result.value.operation === "assets.change-plan", JSON.stringify(result));
    return result.result.value.reference.planId;
  }
  const planId = await apply(report);
  let saved = await f.plans.readAssetCompositionPlanRecord(workspaceId, planId); assert.ok(saved);
  const output = saved.nodes.find(node => node.role === "output"), processor = saved.nodes.find(node => node.role === "processor"); assert.ok(output && processor);
  await apply({kind: "set-role", planId, nodeId: output.nodeId, role: "supporting-asset"});
  await apply({kind: "rename", planId, name: "Reviewed report plan", description: ""});
  await apply({kind: "validate", planId});
  saved = await f.plans.readAssetCompositionPlanRecord(workspaceId, planId); assert.ok(saved);
  const edge = saved.relationships.find(value => value.targetNodeId === output.nodeId); assert.ok(edge);
  await apply({kind: "disconnect", planId, relationshipId: edge.relationshipId});
  await apply({kind: "remove-projection", planId, projectionId: output.selectedProjection.projectionId});
  await apply({kind: "select-projection", planId, projectionId: output.selectedProjection.projectionId, role: "output", label: "Final report"});
  saved = await f.plans.readAssetCompositionPlanRecord(workspaceId, planId); assert.ok(saved);
  const replacement = saved.nodes.find(node => node.role === "output"); assert.ok(replacement);
  await apply({kind: "connect", planId, sourceNodeId: processor.nodeId, targetNodeId: replacement.nodeId, relationshipKind: "feeds-into"});
  await apply({kind: "validate", planId});
  await apply({kind: "create", name: "Separate plan"});
  saved = await f.plans.readAssetCompositionPlanRecord(workspaceId, planId); assert.ok(saved);
  assert.equal(saved.name, "Reviewed report plan"); assert.equal(saved.description, "");
  assert.equal(saved.nodes.length, 3); assert.equal(saved.relationships.length, 2); assert.equal(saved.status, "valid");
});

for (const kind of ["Desktop", "Managed"] as const) test(`${kind} original default composition cannot activate asset plan writes`, async t => {
  const f = await fixture(t, kind, false), p = await f.propose([{kind: "create", name: "Denied plan"}]);
  assert.equal(p.submitted.ok, false);
  assert.equal((await f.plans.listAssetCompositionPlanRecords({targetWorkspaceId: workspaceId})).records.length, 0);
});
