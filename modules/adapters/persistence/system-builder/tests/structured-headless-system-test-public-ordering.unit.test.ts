import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {systemTestExecutionFixture} from "../../../../hosts/shared/composition/tests/headless-system-test-execution.fixture";
import {hasStructuredSystemTestOutcome, updateStructuredSystemTestTask} from "../createStructuredHeadlessSystemTestTaskStore";
import {prepareStructuredHeadlessPlanStepWithSystemTests, prepareStructuredHeadlessPlanStep, prepareStructuredHeadlessPlanStepWithModels,
  prepareStructuredHeadlessPlanStepWithTraining, prepareStructuredHeadlessPlanStepWithTrainingSave, prepareStructuredHeadlessPlanStepWithAssetPlans,
  prepareStructuredHeadlessPlanStepWithAssetDrafts, prepareStructuredHeadlessPlanStepWithAssetDraftTransitions, prepareStructuredHeadlessPlanStepWithSystemDesigns,
  prepareStructuredHeadlessPlanStepWithSystemBuilds, type OwnedSystemTestPlanSteps} from "../createStructuredHeadlessPlanStepOperationStore";

for (const [kind, storage] of [["Desktop", "Core"], ["Managed", "SQLite"]] as const)
test(`${kind}/${storage} test metadata orders only explicit sibling preparation and never dispatches a selected test`, async t => {
  const f = await systemTestExecutionFixture(t, kind, storage); let histories = 0;
  try {
    const proposal = {...f.proposal, steps: [...f.proposal.steps, {operation: "systems.rename", systemId: f.record.systemId,
      baseRecordRevision: f.record.revision, baseRevisionId: f.saved.revisionId, name: "Synthetic repair", idempotencyKey: randomUUID()}]};
    const query = await f.approve("whole-plan", 1, proposal as unknown as typeof f.proposal);
    const history: OwnedSystemTestPlanSteps = {async readOutcome(owner, target, request, step, approvalRevision, current) {
      assert.equal(this, history); histories++;
      return current() && await hasStructuredSystemTestOutcome(owner, {target, request, step, approvalRevision}) && current();
    }};
    const args: Parameters<typeof prepareStructuredHeadlessPlanStepWithSystemTests> = [f.platform, {...query, step: 2, isCurrent: f.current},
      owner => f.policy(owner), () => f.state.now]; args[22] = history;
    assert.equal(await prepareStructuredHeadlessPlanStepWithSystemTests(...args), undefined);
    const recorded = await f.owner.record(query, f.current); assert.ok("record" in recorded);
    assert.equal(await prepareStructuredHeadlessPlanStepWithSystemTests(...args), undefined);
    await f.platform.runInOwnedTransaction!(async owner => {
      assert.ok(await updateStructuredSystemTestTask(owner.forOrganization(f.scope.organizationId), recorded.record.effect, recorded.record.task.taskId, 1,
        {state: "failed", diagnostic: "target", progress: {phase: "finished", completedCases: 0, totalCases: 8}}, 1001));
    }, () => {});
    const originalMethod = history.readOutcome;
    f.state.onPolicy = () => {history.readOutcome = async () => {assert.fail("Substituted history must not run.");};};
    const prepared = await prepareStructuredHeadlessPlanStepWithSystemTests(...args); assert.equal(prepared?.kind, "system");
    if (prepared?.kind !== "system") assert.fail("Original sibling metadata required."); assert.equal(prepared.request.operation, "systems.rename");
    f.state.onPolicy = () => {}; history.readOutcome = originalMethod;
    const selectedTest = [...args] as typeof args; selectedTest[1] = {...query, step: 1, isCurrent: f.current};
    assert.equal(await prepareStructuredHeadlessPlanStepWithSystemTests(...selectedTest), undefined);
    const previous = histories;
    for (const legacy of [prepareStructuredHeadlessPlanStep, prepareStructuredHeadlessPlanStepWithModels, prepareStructuredHeadlessPlanStepWithTraining,
      prepareStructuredHeadlessPlanStepWithTrainingSave, prepareStructuredHeadlessPlanStepWithAssetPlans, prepareStructuredHeadlessPlanStepWithAssetDrafts,
      prepareStructuredHeadlessPlanStepWithAssetDraftTransitions, prepareStructuredHeadlessPlanStepWithSystemDesigns, prepareStructuredHeadlessPlanStepWithSystemBuilds])
      assert.equal(await legacy(...args), undefined);
    assert.equal(histories, previous); assert.equal(recorded.record.task.report, null);
    f.state.allowed = false; assert.equal(await prepareStructuredHeadlessPlanStepWithSystemTests(...args), undefined);
  } finally {await f.cleanup();}
});
