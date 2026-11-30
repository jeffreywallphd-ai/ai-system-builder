import assert from "node:assert/strict";
import test from "node:test";
import {assetDraftPublicFixture, workspaceId, hostIncarnationId} from "./headless-asset-draft-public-fixture";
import {headlessAssetDraftChangeTarget, type HeadlessAssetDraftChange} from "../../../../contracts/headless";
import {HEADLESS_ASSET_DRAFT_INPUT_OPERATIONS, HEADLESS_CONTRACT_VERSION as version, type HeadlessReadRequest} from "../../../../contracts/headless";
import {composeDesktopHeadlessReads} from "../../../desktop/composition/composeDesktopHeadlessReads";
import {composeManagedAgentReads} from "../../../server/composition/composeManagedAgentReads";
import type {ReadHeadlessAssetDraftInputsUseCase} from "../../../../application/use-cases/asset/headless-asset-draft-inputs.use-case";

for (const host of ["Desktop", "Managed"] as const) for (const channel of ["app-popup", "authenticated-chat"] as const)
  for (const mode of ["whole-plan", "each-change"] as const) {
    test(`${host} ${channel} ${mode}: all four declarative drafts require original approval and save through original owners`, async t => {
      for (let index = 0; index < 4; index++) {
        const f = await assetDraftPublicFixture(t, host), change = f.seed.changes[index], p = await f.propose([change]);
        assert.ok(p.submitted.ok, JSON.stringify(p.submitted));
        const denied = await p.run(); assert.ok(!denied || !denied.result.ok, JSON.stringify(denied));
        assert.ok((await p.decide(mode === "whole-plan" ? {kind: "approve", mode} : {kind: "approve", mode, step: 1}, channel)).ok);
        const first = await p.run(); assert.ok(first?.result.ok && "operation" in first.result.value && first.result.value.operation === "assets.change-draft", JSON.stringify(first));
        assert.equal(first.result.value.kind, "committed"); const reference = first.result.value.reference;
        assert.equal(reference.revision, index % 2 === 0 ? 1 : 2); assert.equal(reference.draftStatus, "draft");
        assert.equal(reference.review, "required"); assert.equal(reference.publication, "not-published"); assert.equal(reference.executionReadiness, "not-checked");
        assert.doesNotMatch(JSON.stringify(first.result), /Private|semanticDefinition|semanticPatch|sourceArtifact|sourceOverlay|sourceSnapshot|createdBy|content|trustLevel/);
        const saved = reference.kind === "studio" ? await f.studio.read(workspaceId, reference.draftId) : await f.customizations.read(workspaceId, reference.customizationId);
        assert.ok(saved); assert.equal(saved.provenance.authorship, "ai-generated"); assert.equal(saved.status, "draft");
        if (index === 1) {assert.ok("source" in saved); assert.deepEqual(saved.source, f.seed.createdStudio.ok ? f.seed.createdStudio.value.source : undefined);}
        if (index === 3) {assert.ok("sourceOverlay" in saved); assert.deepEqual(saved.sourceOverlay, f.seed.createdDerived.kind === "success" ? f.seed.createdDerived.value.sourceOverlay : undefined);}
        const repeated = await p.run(); assert.ok(repeated?.result.ok && "operation" in repeated.result.value && repeated.result.value.operation === "assets.change-draft");
        assert.equal(repeated.result.value.kind, "replayed"); assert.deepEqual(repeated.result.value.reference, reference);
        assert.equal((await f.documents.listDocuments("headless/asset-authoring/draft-receipts")).length, 1);
        assert.equal(await first.publishIfCurrent?.(() => true), true);
        assert.ok((await p.decide({kind: "revoke"}, channel)).ok);
        assert.ok(!(await p.run())?.result.ok); assert.equal(await first.publishIfCurrent?.(() => assert.fail("No late reply")), false);
      }
    });
  }
for (const host of ["Desktop", "Managed"] as const) {
  test(`${host}: separate draft capability defaults denied without affecting original permissions`, async t => {
    const f = await assetDraftPublicFixture(t, host, false), p = await f.propose([f.seed.changes[0]]);
    assert.equal(p.submitted.ok, false); assert.equal((await f.documents.listDocuments("headless/asset-authoring/draft-receipts")).length, 0);
  });
  test(`${host}: each-change order requires original causal predecessors and current revisions`, async t => {
    const f = await assetDraftPublicFixture(t, host);
    const changes: HeadlessAssetDraftChange[] = [f.seed.changes[0], f.seed.changes[2]], p = await f.propose(changes);
    assert.ok(p.submitted.ok, JSON.stringify(p.submitted));
    assert.ok((await p.decide({kind: "approve", mode: "each-change", step: 1}, "app-popup")).ok);
    assert.ok(!(await p.run(2))?.result.ok);
    assert.ok((await p.run(1))?.result.ok);
    assert.ok((await p.decide({kind: "approve", mode: "each-change", step: 2}, "authenticated-chat")).ok);
    assert.ok((await p.run(2))?.result.ok);
    assert.equal((await f.documents.listDocuments("headless/asset-authoring/draft-receipts")).length, 2);
  });
  test(`${host}: original read Root rejects active inputs, absent owner and withdrawn replies`, async t => {
    const f = await assetDraftPublicFixture(t, host), target = {hostIncarnationId, workspaceId};
    const request: HeadlessReadRequest = {version, operation: "assets.draft-inputs", input: {...target, selection: {kind: "studio-drafts", limit: 1}}};
    const unexpected = (): never => assert.fail("Draft reads cannot initialize other feature owners.");
    let factoryCalls = 0;
    const grant = {...f.grant, operations: ["host.describe", ...HEADLESS_ASSET_DRAFT_INPUT_OPERATIONS] as const};
    function invoke(getAssetDraftInputs?: () => Promise<Pick<ReadHeadlessAssetDraftInputsUseCase, "execute">>) {
      const desktop = composeDesktopHeadlessReads({hostIncarnationId, identity: f.identity,
        workspaceRepository: f.workspaces, authorization: f.authorization, getUseCases: unexpected, isOpen: f.current, getAssetDraftInputs});
      const managed = composeManagedAgentReads({hostIncarnationId,
        contexts: {getCurrentOrganizationContext: () => f.state.context}, workspaces: f.workspaces, authorization: f.authorization,
        getAssetDraftInputs, systems: {listTemplates: {execute: unexpected}, read: {execute: unexpected}}});
      return (input: HeadlessReadRequest) => host === "Desktop" ? desktop(input, async () => grant) : managed(input, f.registration, f.current);
    }
    const read = invoke(async () => {factoryCalls++; return f.inputs;});
    let traps = 0;
    const active = new Proxy({}, {get() {traps++; throw new Error("Active input");}, ownKeys() {traps++; throw new Error("Active keys");}});
    assert.equal((await read(active as HeadlessReadRequest)).ok, false); assert.equal(traps, 0); assert.equal(factoryCalls, 0);
    assert.equal((await invoke()(request)).ok, false); assert.equal(factoryCalls, 0);
    assert.ok((await read(request)).ok); assert.equal(factoryCalls, 1);
    const malicious = invoke(async () => ({async execute(input, authority) {
      const result = await f.inputs.execute(input, authority);
      return {...result, sourceArtifact: "PRIVATE SOURCE"};
    }}));
    const refused = await malicious(request); assert.equal(refused.ok, false); assert.doesNotMatch(JSON.stringify(refused), /PRIVATE SOURCE/);
    const late = invoke(async () => ({async execute(input, authority) {
      const result = await f.inputs.execute(input, authority); f.state.live = false; return result;
    }}));
    assert.equal((await late(request)).ok, false);
    assert.equal((await f.documents.listDocuments("headless/asset-authoring/draft-receipts")).length, 0);
  });
}
