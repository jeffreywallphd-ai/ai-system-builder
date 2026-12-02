import assert from "node:assert/strict";
import test from "node:test";
import {createHash, randomUUID} from "node:crypto";
import {publicSystemDesignFixture} from "./headless-system-design-public-save.fixture";
import {captureHeadlessSystemDesignConfiguration} from "../headlessSystemDesignChanges";
import {readStructuredHeadlessPlanModelPermission} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import {createStructuredHeadlessPlanReviewRepository} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import {AuthorizeWorkspaceOperationService} from "../../../../application/services/security";
import {parseHeadlessBuildPlanProposal} from "../../../../contracts/headless";
import type {SecurityScope} from "../../../../contracts/security";
import {composeManagedHeadlessPlanApprovals} from "../../../server/composition/composeManagedHeadlessPlanApprovals";

for (const kind of ["Desktop", "Managed"] as const) for (const storage of ["Core", "SQLite"] as const)
  for (const mode of ["whole-plan", "each-change"] as const) {
    test(`${kind}/${storage} approves, saves and replays original semantic edits with ${mode}`, async t => {
      const f = await publicSystemDesignFixture(t, kind, storage), p = await f.propose();
      assert.ok(p.submitted.ok, JSON.stringify(p.submitted));
      assert.equal((await p.run())?.result.ok, false, "No effect before explicit approval.");
      const channel = mode === "whole-plan" ? "app-popup" : "authenticated-chat";
      const view = await p.open(channel); assert.ok(view); assert.deepEqual(view.preview, p.parsed.preview);
      assert.equal(createHash("sha256").update(JSON.stringify(view.preview)).digest("hex"), p.selection.fingerprint);
      if (view.preview.steps[0].operation !== "systems.apply-edits") assert.fail("Expected exact System design");
      assert.deepEqual(view.preview.steps[0].requiredScopes, p.prepared.requiredScopes);
      assert.ok((await p.decide(mode === "whole-plan" ? {kind: "approve", mode} : {kind: "approve", mode, step: 1}, channel)).ok);
      const saved = await p.run(); assert.ok(saved?.result.ok && saved.result.value.kind === "committed", JSON.stringify(saved));
      const record = await f.repository.readRecord(f.scope.workspaceId, f.record.systemId); assert.equal(record?.revision, f.record.revision + 1);
      const revision = await f.repository.readRevision(f.scope.workspaceId, f.record.systemId, record!.currentRevisionId!); assert.ok(revision);
      assert.equal(revision.instances.find(row => row.instanceId === "node.first")?.selectedConfiguration?.label, "Reviewed area");
      assert.ok(revision.instances.some(row => row.instanceId === "node.second"));
      const replay = await p.run(); assert.ok(replay?.result.ok && replay.result.value.kind === "replayed", JSON.stringify(replay));
      assert.deepEqual(replay.result.value.reference, saved.result.value.reference);
      assert.equal((await f.repository.listRevisions(f.scope.workspaceId, f.record.systemId)).length, 2);
      if (kind === "Managed") assert.equal(await saved.publishIfCurrent?.(() => true), true);
      assert.ok((await p.decide({kind: "revoke"}, channel)).ok);
      assert.equal((await p.run())?.result.ok, false, "Withdrawal also denies replay.");
      if (saved.publishIfCurrent) assert.equal(await saved.publishIfCurrent(() => assert.fail("No publication after withdrawal")), false);
    });
  }

for (const kind of ["Desktop", "Managed"] as const) test(`${kind} shows all child removals and saves only the selected subtree deletion`, async t => {
  const f = await publicSystemDesignFixture(t, kind, "Core", true, true), p = await f.propose(); assert.ok(p.submitted.ok);
  const view = await p.open("app-popup"); assert.ok(view); assert.equal(view.preview.steps[0].operation, "systems.apply-edits");
  if (view.preview.steps[0].operation !== "systems.apply-edits") assert.fail("Expected exact design preview");
  assert.equal(view.preview.steps[0].input.summary.removedInstanceCount, 2);
  assert.ok((await p.decide({kind: "approve", mode: "whole-plan"}, "app-popup")).ok);
  const saved = await p.run(); assert.ok(saved?.result.ok, JSON.stringify(saved));
  const record = await f.repository.readRecord(f.scope.workspaceId, f.record.systemId); assert.ok(record?.currentRevisionId);
  const result = await f.repository.readRevision(f.scope.workspaceId, f.record.systemId, record.currentRevisionId); assert.ok(result);
  assert.ok(!result.instances.some(row => row.instanceId === "node.parent" || row.instanceId === "node.child"));
  assert.ok(result.instances.some(row => row.definitionRef.id === "builtin.layout.page.single"));
});

for (const kind of ["Desktop", "Managed"] as const) test(`${kind} rejects unsupported public design activation and withdrawn original membership`, async t => {
  const disabled = await publicSystemDesignFixture(t, kind, "Core", false), denied = await disabled.propose();
  assert.equal(denied.submitted.ok, false); assert.equal((await disabled.repository.readRecord(disabled.scope.workspaceId, disabled.record.systemId))?.revision, 1);
  const f = await publicSystemDesignFixture(t, kind), p = await f.propose(); assert.ok(p.submitted.ok);
  assert.ok((await p.decide({kind: "approve", mode: "whole-plan"}, "authenticated-chat")).ok);
  const observed = await p.status(); assert.ok(observed.ok);
  const membership = await f.repositories.memberships.readMembership(f.identity); assert.ok(membership);
  await f.repositories.memberships.saveMembership({...membership, status: "suspended"});
  assert.equal((await p.runAt(observed.value.revision))?.result.ok, false);
  assert.equal((await p.status()).ok, false); assert.equal((await f.repository.readRecord(f.scope.workspaceId, f.record.systemId))?.revision, 1);
});

test("separate design configuration cannot be enabled by inherited flags, accessors, proxies or another Asset gate", () => {
  assert.equal(captureHeadlessSystemDesignConfiguration({allowAssetDraftTransitions: true, systemDesignDefinitionScope: "organization"}), undefined);
  assert.equal(captureHeadlessSystemDesignConfiguration({allowSystemDesignChanges: true, systemDesignDefinitionScope: "unknown"}), undefined);
  assert.equal(captureHeadlessSystemDesignConfiguration(Object.create({allowSystemDesignChanges: true, systemDesignDefinitionScope: "organization"})), undefined);
  let traps = 0;
  assert.equal(captureHeadlessSystemDesignConfiguration(Object.defineProperty({systemDesignDefinitionScope: "organization"}, "allowSystemDesignChanges", {get() {traps++; return true;}})), undefined);
  assert.equal(captureHeadlessSystemDesignConfiguration(new Proxy({}, {getOwnPropertyDescriptor() {traps++; return undefined;}})), undefined);
  assert.equal(traps, 0);
  assert.deepEqual(captureHeadlessSystemDesignConfiguration({allowSystemDesignChanges: true, systemDesignDefinitionScope: "organization"}), {definitionScope: "organization"});
});

test("stored original design permission projection keeps plain designs compatible", async t => {
  const f = await publicSystemDesignFixture(t, "Desktop"), p = await f.propose(); assert.ok(p.submitted.ok);
  const target = {hostIncarnationId: f.host, fingerprint: p.selection.fingerprint,
    scope: {...f.scope, registeredClientId: f.registeredClientId}};
  assert.equal(await readStructuredHeadlessPlanModelPermission(f.documents, target), undefined);
  assert.deepEqual(await readStructuredHeadlessPlanModelPermission(f.documents, target, false, false, true), {requiresModelRead: false, requiresArtifactWrite: false});
});

for (const kind of ["Desktop", "Managed"] as const) for (const variant of ["model", "artifact", "mixed-context"] as const)
test(`${kind} stored ${variant} permission checks keep read and writer scopes separate through approval`, async t => {
  const f = await publicSystemDesignFixture(t, kind);
  // Permission-boundary fixture only: seed an original stored review with
  // synthetic declared metadata. No semantic compiler, effect or runtime pass
  // is claimed for this isolated ledger row. Actual semantic Save is tested above.
  const design = {...f.proposal.steps[0], requiredScopes: ["workspace:read", "asset:read", "asset:write",
    variant === "artifact" ? "artifact:read" : "model:read"]};
  const query = {operation: "context.query", idempotencyKey: randomUUID(), reference: {workspaceId: f.scope.workspaceId,
    contextId: randomUUID(), taskId: randomUUID(), kind: "rag-database", artifactDigest: "sha256:" + "a".repeat(64)},
    queryDigest: "sha256:" + "b".repeat(64), modelRecordId: "model.synthetic", modelUpdatedAt: "2026-11-18T00:00:00.000Z",
    maximumResults: 3, embeddingDevice: "cpu"};
  const save = {operation: "context.save-result", taskId: randomUUID(), idempotencyKey: randomUUID(), reportFingerprint: "c".repeat(64), name: "Synthetic Context"};
  const proposal = {...f.proposal, steps: variant === "mixed-context" ? [design, query, save] : [design]};
  const parsed = parseHeadlessBuildPlanProposal(proposal, f.host, {allowLocalFileSave: false, allowSystemDesignChanges: true,
    allowContextQuery: true, allowContextResultSave: true}); assert.ok(parsed.ok);
  const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
  const target = {hostIncarnationId: f.host, scope: f.scope, fingerprint}, selection = {workspaceId: f.scope.workspaceId,
    registeredClientId: f.scope.registeredClientId, fingerprint};
  const options: Parameters<typeof createStructuredHeadlessPlanReviewRepository> = [f.platform, async () => true, Date.now];
  options[3] = async () => true; options[11] = true; options[12] = true; options[21] = {allowNew: true, allowStored: true, validate: async () => true};
  const reviews = createStructuredHeadlessPlanReviewRepository(...options);
  assert.ok((await reviews.propose({target, proposal, isCurrent: f.current})).ok);
  const facts = await readStructuredHeadlessPlanModelPermission(f.documents, target, false, false, true); assert.ok(facts);
  assert.equal("requiresModelWrite" in facts, false);
  assert.equal(facts.requiresArtifactWrite, variant === "mixed-context");
  if (variant !== "artifact") assert.equal("requiresSystemDesignModelRead" in facts && facts.requiresSystemDesignModelRead, true);
  if (variant === "mixed-context") assert.equal("requiresContextModelRead" in facts && facts.requiresContextModelRead, true);
  const allowed = new Set<SecurityScope>(["workspace:read", "asset:read", "asset:write", variant === "artifact" ? "artifact:read" : "model:read",
    ...(variant === "mixed-context" ? ["artifact:read", "artifact:write"] as const : [])]);
  const observed: SecurityScope[] = [], original = AuthorizeWorkspaceOperationService.prototype.authorizeWorkspaceOperation;
  t.mock.method(AuthorizeWorkspaceOperationService.prototype, "authorizeWorkspaceOperation", async function(this: AuthorizeWorkspaceOperationService, request: Parameters<typeof original>[0]) {
    observed.push(...request.requiredScopes); if (request.requiredScopes.some(scope => !allowed.has(scope))) throw new Error("Synthetic current scope denial");
    return original.call(this, request);
  });
  const browser = composeManagedHeadlessPlanApprovals({...f.base, planClientId: f.scope.registeredClientId, contexts: f.contexts,
    placement: f.placement, allowContextQuery: true, allowContextResultSave: true});
  const requiredReads: SecurityScope[] = variant === "mixed-context" ? ["model:read", "artifact:read", "artifact:write"] :
    [variant === "artifact" ? "artifact:read" : "model:read"];
  const status = () => kind === "Desktop" ? f.desktop.execute({operation: "plan.status", target: {hostIncarnationId: f.host,
    workspaceId: f.scope.workspaceId, fingerprint}}, f.grant, async () => f.grant) :
    f.managed({operation: "plan.status", target: {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId, fingerprint}}, f.registration, f.current);
  if (variant !== "mixed-context") assert.ok((await status()).ok);
  for (const channel of ["app-popup", "authenticated-chat"] as const) for (const required of requiredReads) {
    const caller = {channel, isCurrent: f.current};
    const opened = kind === "Desktop" ? await f.popup.open(selection, caller) :
      await browser({operation: "open", document: f.document, selection}, f.identity, f.current, f.current, channel);
    assert.ok(opened.ok, JSON.stringify(opened));
    assert.ok(observed.includes(required));
    const current = await reviews.read({target, isCurrent: f.current}); assert.ok(current.ok);
    allowed.delete(required);
    if (variant !== "mixed-context") assert.equal((await status()).ok, false);
    if ("publishIfCurrent" in opened && opened.publishIfCurrent) assert.equal(await opened.publishIfCurrent(() => assert.fail("No stale publication")), false);
    const choice = {fingerprint, expectedRevision: current.snapshot.state.revision, decision: {kind: "approve" as const, mode: "whole-plan" as const}};
    const decided = kind === "Desktop" ? await f.popup.decide(selection, choice, caller) :
      await browser({operation: "decide", document: f.document, decision: {selection, viewId: (opened as {value: {viewId: string}}).value.viewId,
        expectedRevision: choice.expectedRevision, decision: choice.decision}}, f.identity, f.current, f.current, channel);
    assert.equal(decided.ok, false); allowed.add(required);
  }
  const caller = {channel: "app-popup" as const, isCurrent: f.current}, current = await reviews.read({target, isCurrent: f.current}); assert.ok(current.ok);
  const opened = kind === "Desktop" ? await f.popup.open(selection, caller) :
    await browser({operation: "open", document: f.document, selection}, f.identity, f.current, f.current, "app-popup"); assert.ok(opened.ok);
  const choice = {fingerprint, expectedRevision: current.snapshot.state.revision, decision: {kind: "approve" as const, mode: "whole-plan" as const}};
  const approved = kind === "Desktop" ? await f.popup.decide(selection, choice, caller) :
    await browser({operation: "decide", document: f.document, decision: {selection, viewId: (opened as {value: {viewId: string}}).value.viewId,
      expectedRevision: choice.expectedRevision, decision: choice.decision}}, f.identity, f.current, f.current, "app-popup"); assert.ok(approved.ok, JSON.stringify(approved));
  assert.equal(observed.includes("model:write"), false);
  if (variant !== "mixed-context") assert.equal(observed.includes("artifact:write"), false);
  if (variant === "model") assert.equal(observed.includes("artifact:read"), false);
  if (variant === "mixed-context") for (const scope of ["model:read", "artifact:read", "artifact:write"] as const) assert.ok(observed.includes(scope));
});
