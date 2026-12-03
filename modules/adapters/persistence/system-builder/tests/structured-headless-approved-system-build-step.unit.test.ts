import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import test from "node:test";
import {systemBuildReviewFixture} from "./headless-system-build-review.fixture";
import {prepareStructuredHeadlessPlanStep, prepareStructuredHeadlessPlanStepWithSystemBuilds} from "../createStructuredHeadlessPlanStepOperationStore";
import {createStructuredApprovedSystemBuildStep} from "../headlessApprovedSystemBuildStep";
import {composeSystemBuilder} from "../../../../hosts/shared/composition/composeSystemBuilder";
import {composeInternalAssetRegistry} from "../../../../hosts/shared/composition/composeInternalAssetRegistry";

for (const storage of ["Core", "SQLite"] as const)
test(`${storage} build admission requires a real predecessor receipt, and old authors cannot enable build plans`, async t => {
  const f = await systemBuildReviewFixture(t, "Desktop", storage), owner = createStructuredApprovedSystemBuildStep({documents: f.platform,
    rootDirectory: f.base.rootDirectory, authorize: f.authorize, prepare: f.original.prepare, now: () => f.state.now});
  try {
    const clone = {operation: "systems.clone", systemId: f.record.systemId, baseRecordRevision: f.record.revision,
      baseRevisionId: f.saved.revisionId, name: "Original workflow copy", idempotencyKey: randomUUID()};
    const query = await f.approveBuild("whole-plan", "app-popup", {...f.proposal, steps: [clone, ...f.proposal.steps]});
    const {isCurrent: _current, ...first} = query, second = {...first, step: 2};
    assert.deepEqual(await owner.read(second, f.current), {kind: "denied"});
    const args: Parameters<typeof prepareStructuredHeadlessPlanStepWithSystemBuilds> = [f.platform, query, async owned => f.policy(owned), () => f.state.now];
    args[20] = f.original; args[21] = Symbol("headless-system-build-plan-admission");
    assert.equal(await prepareStructuredHeadlessPlanStep(...args), undefined);
    const prepared = await prepareStructuredHeadlessPlanStepWithSystemBuilds(...args); assert.ok(prepared?.kind === "system");
    assert.equal(prepared.request.operation, "systems.clone");
    const registry = composeInternalAssetRegistry({documents: f.documents, rootDirectory: f.base.rootDirectory});
    const systems = composeSystemBuilder({documents: f.documents, assetRegistryRead: registry.workspaceReadFacade,
      definitions: {async readExactDefinition(reference) {return (await registry.workspaceReadFacade.readDefinitionDetail(reference,
        {workspaceId: f.scope.workspaceId, includeConfigurationSchema: true, includePorts: true, includeRequirements: true, includeMetadata: true}))?.definition;}},
      generateSystemId: () => "system.original-clone", now: () => "2026-12-03T03:30:00.000Z"});
    const author = systems.composeHeadlessAuthoring({operations: prepared.operations,
      digest: text => createHash("sha256").update(text).digest("hex"),
      access: {async authorize(workspace) {assert.equal(workspace, f.scope.workspaceId); assert.equal(prepared.isCurrent(), true);}}});
    const saved = await author.execute(prepared.request, f.host, {...f.effect.target.scope,
      isCurrent: () => prepared.isCurrent(), canUse: async () => prepared.isCurrent()}); assert.ok(saved.ok, JSON.stringify(saved));
    assert.ok(saved.value.kind === "committed");
    const admitted = await owner.read(second, f.current); assert.equal(admitted.kind, "build", JSON.stringify(admitted));
    if (admitted.kind !== "build") return;
    assert.equal(admitted.state.kind, "none"); assert.deepEqual(admitted.effect.request, f.effect.request);
    // Even the explicit metadata wrapper cannot execute the selected build as authoring.
    args[1] = {...query, step: 2}; assert.equal(await prepareStructuredHeadlessPlanStepWithSystemBuilds(...args), undefined);
    assert.equal(f.objects.size, 0); assert.equal(f.state.writes, 0);
  } finally {await f.cleanup();}
});
