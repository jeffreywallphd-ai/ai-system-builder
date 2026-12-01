import assert from "node:assert/strict";
import test from "node:test";
import {assetDraftPublicFixture, hostIncarnationId, workspaceId} from "./headless-asset-draft-public-fixture";
import type {HeadlessAssetDraftTransition} from "../../../../contracts/headless";
import {createLocalAssetDefinitionRepositoryAdapter} from "../../../../adapters/persistence/asset";
import {createStructuredAssetImplementationRepository} from "../../../../adapters/persistence/asset-implementation";
import {normalizeAssetImplementationRevocation, normalizeAssetImplementationRevocationId} from "../../../../contracts/asset-implementation";
import {prepareStructuredHeadlessPlanStep, prepareStructuredHeadlessPlanStepWithModels, prepareStructuredHeadlessPlanStepWithTraining,
  prepareStructuredHeadlessPlanStepWithTrainingSave, prepareStructuredHeadlessPlanStepWithAssetPlans, prepareStructuredHeadlessPlanStepWithAssetDrafts,
  prepareStructuredHeadlessPlanStepWithAssetDraftTransitions} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore";

for (const host of ["Desktop", "Managed"] as const) for (const channel of ["app-popup", "authenticated-chat"] as const)
  for (const mode of ["whole-plan", "each-change"] as const) {
    test(`${host} ${channel} ${mode}: original review precedes separately approved immutable publication`, async t => {
      for (const studio of [true, false]) {
        const f = await assetDraftPublicFixture(t, host, false, true);
        const target = studio ? {draftId: "studio.existing"} : {customizationId: "customization.existing"};
        const originalStudio = await f.studio.read(workspaceId, "studio.existing" as never), originalDerived = await f.customizations.read(workspaceId, "customization.existing" as never);
        let reviewedSnapshot: string | undefined;
        for (const publishing of [false, true]) {
          const kind = studio ? publishing ? "publish-studio" : "review-studio" : publishing ? "publish-derived" : "review-derived";
          const p = await f.propose([{kind, ...target, expectedRevision: publishing ? 2 : 1} as HeadlessAssetDraftTransition]);
          assert.ok(p.submitted.ok, JSON.stringify(p.submitted)); assert.ok(!(await p.run())?.result.ok);
          assert.ok((await p.decide(mode === "whole-plan" ? {kind: "approve", mode} : {kind: "approve", mode, step: 1}, channel)).ok);
          const first = await p.run(); assert.ok(first?.result.ok && "operation" in first.result.value && first.result.value.operation === "assets.transition-draft", JSON.stringify(first));
          assert.equal(first.result.value.kind, "committed"); const reference = first.result.value.reference;
          assert.equal(reference.revision, publishing ? 3 : 2); assert.equal(reference.draftStatus, publishing ? "published" : "reviewed");
          if (publishing) assert.equal(reference.sourceSnapshotId, reviewedSnapshot); else reviewedSnapshot = reference.sourceSnapshotId;
          assert.equal(reference.executionReadiness, "not-checked");
          assert.doesNotMatch(JSON.stringify(first.result), /Private|sourceArtifact|sourceOverlay|semanticDefinition|semanticPatch|createdBy|materializedBy|trustLevel|content/);
          const replay = await p.run(); assert.ok(replay?.result.ok && "operation" in replay.result.value && replay.result.value.operation === "assets.transition-draft");
          assert.equal(replay.result.value.kind, "replayed"); assert.deepEqual(replay.result.value.reference, reference);
          assert.equal(await first.publishIfCurrent?.(() => true), true);
          assert.ok((await p.decide({kind: "revoke"}, channel)).ok);
          assert.ok(!(await p.run())?.result.ok); assert.equal(await first.publishIfCurrent?.(() => assert.fail("Revoked late response")), false);
        }
        const definitions = createLocalAssetDefinitionRepositoryAdapter({documents: host === "Managed" ? f.platform : f.documents, rootDir: f.rootDirectory});
        const definition = await definitions.getDefinition({kind: "asset-definition-version", id: studio ? "asset.studio" as never : "asset.derived" as never, version: "1.0.0"});
        assert.ok(definition); assert.equal(definition.provenance?.authorship, studio ? "ai-generated" : "mixed");
        const record = studio ? await f.studio.read(workspaceId, "studio.existing" as never) : await f.customizations.read(workspaceId, "customization.existing" as never); assert.ok(record);
        if ("source" in record) assert.deepEqual(record.source, originalStudio!.source);
        if ("base" in record) {assert.deepEqual(record.base, originalDerived!.base); assert.deepEqual(record.sourceOverlay, originalDerived!.sourceOverlay);}
        assert.equal((await f.documents.listDocuments("headless/asset-authoring/transition-receipts")).length, 2);
        assert.equal((await f.documents.listDocuments("headless/asset-authoring/draft-receipts")).length, 0);
        assert.equal((await f.documents.listDocuments("asset-publication/receipts")).length, 1);
        assert.equal((await f.documents.listDocuments("asset-implementation/releases")).length, 1);
      }
    });
  }

for (const host of ["Desktop", "Managed"] as const) {
  test(`${host}: enabling draft Save cannot enable review/publication`, async t => {
    const f = await assetDraftPublicFixture(t, host, true, false);
    const p = await f.propose([{kind: "review-studio", draftId: "studio.existing", expectedRevision: 1}]);
    assert.equal(p.submitted.ok, false); assert.equal((await f.documents.listDocuments("headless/asset-authoring/transition-receipts")).length, 0);
  });
  test(`${host}: changed revision/source and withdrawn grant/lifetime cannot execute an approved review`, async t => {
    for (const fault of ["source", "grant", "live", ...(host === "Desktop" ? ["operation"] : [])]) {
      const f = await assetDraftPublicFixture(t, host, false, true), p = await f.propose([{kind: "review-studio", draftId: "studio.existing", expectedRevision: 1}]);
      assert.ok(p.submitted.ok); assert.ok((await p.decide({kind: "approve", mode: "whole-plan"}, "app-popup")).ok);
      const observed = await p.status(); assert.ok(observed.ok);
      const before = await f.studio.read(workspaceId, "studio.existing" as never); assert.ok(before);
      if (fault === "source") await f.studio.update({...before, revision: 2}, 1);
      else f.state[fault as "grant" | "read" | "operation" | "live"] = false;
      assert.ok(!(await p.run(1, observed.value.revision))?.result.ok, fault);
      assert.equal((await f.documents.listDocuments("headless/asset-authoring/transition-receipts")).length, 0);
      assert.equal((await f.studio.read(workspaceId, before.draftId))?.status, "draft");
    }
  });
  test(`${host}: each-change order retains causal transition and draft-Save predecessors`, async t => {
    for (const mixed of [false, true]) {
      const f = await assetDraftPublicFixture(t, host, mixed, true);
      const first = mixed ? f.seed.changes[1] : {kind: "review-studio" as const, draftId: "studio.existing", expectedRevision: 1};
      const p = await f.propose([first, {kind: "review-derived", customizationId: "customization.existing", expectedRevision: 1}]);
      assert.ok(p.submitted.ok); assert.ok((await p.decide({kind: "approve", mode: "each-change", step: 1}, "app-popup")).ok);
      assert.ok(!(await p.run(2))?.result.ok);
      assert.ok((await p.run(1))?.result.ok);
      assert.ok((await p.decide({kind: "approve", mode: "each-change", step: 2}, "authenticated-chat")).ok);
      assert.ok((await p.run(2))?.result.ok);
      assert.equal((await f.documents.listDocuments("headless/asset-authoring/transition-receipts")).length, mixed ? 1 : 2);
      assert.equal((await f.documents.listDocuments("headless/asset-authoring/draft-receipts")).length, mixed ? 1 : 0);
    }
  });
  test(`${host}: original base revocation after approval refuses a derived review without disclosure`, async t => {
    const f = await assetDraftPublicFixture(t, host, false, true), p = await f.propose([{kind: "review-derived", customizationId: "customization.existing", expectedRevision: 1}]);
    assert.ok(p.submitted.ok); assert.ok((await p.decide({kind: "approve", mode: "whole-plan"}, "app-popup")).ok);
    const record = await f.customizations.read(workspaceId, "customization.existing" as never); assert.ok(record);
    await createStructuredAssetImplementationRepository(f.documents).saveRevocation(normalizeAssetImplementationRevocation({
      revocationId: normalizeAssetImplementationRevocationId("implementation-revocation.public-fixture"), releaseId: record.base.implementationReleaseId,
      reasonCode: "qualification-revoked", message: "Private synthetic revocation", revokedAt: "2026-11-30T00:00:00.000Z", revokedBy: "synthetic-owner"}));
    const result = await p.run(); assert.ok(!result?.result.ok); assert.doesNotMatch(JSON.stringify(result?.result), /Private synthetic|synthetic-owner/);
    assert.deepEqual(await f.customizations.read(workspaceId, record.customizationId), record);
    assert.equal((await f.documents.listDocuments("headless/asset-authoring/transition-receipts")).length, 0);
  });
}

test("Desktop read-lifetime withdrawal refuses approval-status output without redefining operation lifetime", async t => {
  const f = await assetDraftPublicFixture(t, "Desktop", false, true), p = await f.propose([{kind: "review-studio", draftId: "studio.existing", expectedRevision: 1}]);
  assert.ok(p.submitted.ok); f.state.read = false;
  assert.equal((await p.status()).ok, false);
  assert.equal((await f.documents.listDocuments("headless/asset-authoring/transition-receipts")).length, 0);
});

test("every older step wrapper discards a supplied transition owner and refuses the whole approved transition plan", async t => {
  const f = await assetDraftPublicFixture(t, "Desktop", false, true), p = await f.propose([{kind: "review-studio", draftId: "studio.existing", expectedRevision: 1}]);
  assert.ok(p.submitted.ok); assert.ok((await p.decide({kind: "approve", mode: "whole-plan"}, "app-popup")).ok);
  const status = await p.status(); assert.ok(status.ok);
  const sentinel = {async validate() {assert.fail("An old wrapper cannot validate this effect");}, async mutate() {assert.fail("An old wrapper cannot mutate this effect");}};
  const query = {target: {hostIncarnationId,
    fingerprint: p.selection.fingerprint, scope: {organizationId: f.identity.organizationId, principalId: f.identity.principalId, registeredClientId: f.registeredClientId, workspaceId}},
    approvalRevision: status.value.revision, step: 1, isCurrent: f.current};
  const args: Parameters<typeof prepareStructuredHeadlessPlanStepWithAssetDraftTransitions> = [f.platform, query, async () => true, Date.now];
  args[11] = async () => undefined; args[12] = true; args[13] = true; args[14] = async () => undefined; args[15] = true;
  args[16] = sentinel; args[17] = sentinel; args[18] = sentinel;
  for (const prepare of [prepareStructuredHeadlessPlanStep, prepareStructuredHeadlessPlanStepWithModels, prepareStructuredHeadlessPlanStepWithTraining,
    prepareStructuredHeadlessPlanStepWithTrainingSave, prepareStructuredHeadlessPlanStepWithAssetPlans, prepareStructuredHeadlessPlanStepWithAssetDrafts])
    assert.equal(await prepare(...args), undefined);
  assert.equal((await f.documents.listDocuments("headless/asset-authoring/transition-receipts")).length, 0);
});
