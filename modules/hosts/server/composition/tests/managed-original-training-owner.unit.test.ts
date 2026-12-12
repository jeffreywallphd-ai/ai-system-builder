/** Synthetic task callbacks only: no model/runtime/accuracy execution. */
import assert from "node:assert/strict";
import test from "node:test";
import {composeManagedHeadlessPlanReview} from "../composeManagedHeadlessPlanReview";
import {fixture} from "../../../shared/composition/tests/headless-model-training-fixture";
import {createOriginalHeadlessTrainingTaskOwner} from "../../../shared/composition/headlessModelTrainingTasks";
import {createStructuredOrganizationRepositories} from "../../../../adapters/persistence/organization";
import {createLocalWorkspaceRepository} from "../../../../adapters/persistence/workspace";
import {createTenantPlacementConfig} from "../../../../contracts/config";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";

test("the two original Managed facades read one original training book and keep its aggregate quota", async t => {
  const f = await fixture(t, "Core"), second = await fixture(t, "Core");
  Object.defineProperty(f.root, "publishWithStableReads", {value: async (
    check: (owner: typeof f.root) => Promise<boolean>, publish: () => boolean) =>
    f.root.runInOwnedTransaction!(async owner => await check(owner) && publish(), () => {})});
  const book = createOriginalHeadlessTrainingTaskOwner({maximumRetainedTasks: 1});
  const {retainTask: _retain, ...firstOptions} = await f.makeOptions();
  const accepted = await book.runPrepared(firstOptions); assert.ok(accepted.result.ok);
  const reference = accepted.result.value.reference; assert.ok("taskId" in reference);
  const repositories = createStructuredOrganizationRepositories(f.root), at = "2026-11-23T00:00:00.000Z";
  await repositories.organizations.saveOrganization({organizationId: f.scope.organizationId, displayName: "Synthetic",
    status: "active", createdAt: at, updatedAt: at});
  await repositories.memberships.saveMembership({organizationId: f.scope.organizationId, principalId: f.scope.principalId,
    role: "owner", status: "active", createdAt: at, updatedAt: at});
  const workspaces = createLocalWorkspaceRepository({documents: f.root.forOrganization(f.scope.organizationId), rootDirectory: "."});
  await workspaces.saveWorkspace({organizationId: f.scope.organizationId, workspaceId: f.scope.workspaceId,
    displayName: "Synthetic", status: "active", createdAt: at, updatedAt: at});
  assert.ok(isHeadlessHostIncarnationId(f.host));
  let callbacks = 0;
  const options: Parameters<typeof composeManagedHeadlessPlanReview>[0] = {hostIncarnationId: f.host, platform: f.root,
    rootDirectory: ".", workspaces, contexts: {getCurrentOrganizationContext: () => ({...f.context, requestId: "synthetic"})},
    placement: createTenantPlacementConfig({mode: "dedicated", organizationId: f.scope.organizationId}),
    authorization: {async authorizeWorkspaceOperation() {}}, originalTrainingTaskOwner: book,
    async getModelTrainingInputs() {callbacks++; return undefined;}, async getModelTrainingStart() {callbacks++; return undefined;},
    async getModelTrainingReaders() {callbacks++; return undefined;}, isModelHostCurrent: () => true};
  const ordinary = composeManagedHeadlessPlanReview(options);
  const app = composeManagedHeadlessPlanReview({...options, originalModelInvocationCapture: {retainOriginalInvocation() {return false;}}});
  try {
    const query = {scope: f.scope, selection: {kind: "task" as const, taskId: reference.taskId}, isCurrent: () => true};
    for (const owner of [ordinary, app]) {
      assert.ok(owner.readOwnedTrainingTask);
      const result = await owner.readOwnedTrainingTask(query);
      assert.ok(result && typeof result === "object" && "ok" in result && result.ok === true,
        "Both fixed facades must read the same original task.");
    }
    const {retainTask: _second, ...secondOptions} = await second.makeOptions();
    assert.equal((await book.runPrepared(secondOptions)).result.ok, false);
    assert.equal(second.state.starts, 0); assert.equal(f.state.starts, 1); assert.equal(callbacks, 0);
    assert.throws(() => composeManagedHeadlessPlanReview({...options, originalTrainingTaskOwner: {...book}}));
    assert.throws(() => composeManagedHeadlessPlanReview({...options, getModelTrainingStart: undefined}));
  } finally {
    ordinary.closeSystemBuildAdmission(); app.closeSystemBuildAdmission();
    await Promise.all([ordinary.waitForSystemBuildIdle(), app.waitForSystemBuildIdle()]);
  }
});
