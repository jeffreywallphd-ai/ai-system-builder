import assert from "node:assert/strict";
import test from "node:test";
import {publicSystemTestFixture} from "../../../shared/composition/tests/headless-system-test-public.fixture";
import {composeDesktopHeadlessPlanReview} from "../composeDesktopHeadlessPlanReview";
import {composeInAppHeadlessForward} from "../../../shared/composition/composeInAppHeadlessForward";
import {composeOriginalModelInvocationScope} from "../../../shared/composition/originalModelInvocationScope";
import {createHeadlessToolBroker} from "../../../../adapters/transport/headless-mcp/createHeadlessToolBroker";
import type {HeadlessCatalogForward} from "../../../../adapters/transport/headless-mcp/headlessCatalogForwarding";
import type {HeadlessAutomationInvocation} from "../../../../application/ports/headless-automation";
import type {InAppAssistantCaller} from "../../../../application/ports/frontier-assistant";

test("a completed original System task read must qualify its new original broker frame", {timeout: 60_000}, async t => {
  const f = await publicSystemTestFixture(t, "Desktop", "Core");
  let selected: Pick<ReturnType<typeof composeDesktopHeadlessPlanReview>, "closeSystemBuildAdmission" | "waitForSystemBuildIdle"> | undefined;
  try {
    assert.ok((await f.submit()).ok);
    assert.ok((await f.decide({kind: "approve", mode: "whole-plan"}, "app-popup")).ok);
    const started = await f.run();
    assert.ok(started?.result.ok);
    const effect = started.result.value;
    assert.ok("operation" in effect && effect.operation === "systems.test-build", "Original task reference required.");
    const taskId = effect.reference.taskId;
    await f.waitForIdle();
    const ordinary = await f.readTask(taskId);
    assert.ok(ordinary?.result.ok);
    assert.equal(ordinary.result.value.state, "succeeded");
    assert.equal(ordinary.result.value.cleanup, "confirmed");
    assert.equal(ordinary.result.value.report?.counts.passed, 8);
    const originalFactories = f.publicState.factories;

    let dispatch!: HeadlessCatalogForward;
    const broker = createHeadlessToolBroker({enablePlanReview: true, forward: (...args) => dispatch(...args)});
    const originals = composeOriginalModelInvocationScope(broker);
    let captures = 0;
    const capture = {retainOriginalInvocation(invocation: HeadlessAutomationInvocation<unknown>) {
      captures++; return originals.retainOriginalInvocation(invocation);
    }};
    const planReview = composeDesktopHeadlessPlanReview({...f.configuration, identity: f.identity, isOpen: f.current,
      originalModelInvocationCapture: capture});
    selected = planReview;
    const {allowModelImageGeneration, allowModelImageImport, ...systemPlanReview} = planReview;
    assert.ok(!allowModelImageGeneration && !allowModelImageImport, "The original System task fixture has no image grant.");
    const caller: InAppAssistantCaller = {key: Object.freeze({}), hostIncarnationId: f.host,
      organizationId: f.identity.organizationId, principalId: f.identity.principalId,
      workspaceId: f.scope.workspaceId, registeredClientId: f.grant.registeredClientId, isCurrent: f.current,
      async authorize() {assert.fail("This characterization uses the original fixture's pre-bound grant, not a new policy callback.");}};
    const app = composeInAppHeadlessForward({planReview: Object.freeze(systemPlanReview),
      async read() {assert.fail("The special System task route must not use ordinary appRead.");},
      async resolveGrant(actual) {assert.equal(actual, caller); return f.getGrant();}});
    dispatch = originals.bindOriginalForward((...args) => app(caller, ...args));
    const invocation = originals.tools.prepare({name: "aisb_read_system", argumentsJson: JSON.stringify({hostIncarnationId: f.host,
      workspaceId: f.scope.workspaceId, systemTest: {kind: "task", taskId}})},
      {signal: new AbortController().signal, isCurrent: f.current});
    assert.ok(invocation);
    const outcome = await invocation.invoke();
    assert.equal(outcome.kind, "reply");
    if (outcome.kind !== "reply") assert.fail("Actual original read reply required.");
    const actual = JSON.parse(outcome.resultJson);
    assert.deepEqual(actual, ordinary.result);
    assert.equal(f.publicState.factories, originalFactories, "Reading cannot construct another builder or task.");
    const settled = await invocation.isSettled();
    assert.equal(captures, 1, "The new frame must own its actual foreground read.");
    assert.equal(settled, true, "The completed original read must qualify its current frame.");
    const priorCaptures = captures;
    f.publicState.failGrant = true;
    const denied = originals.tools.prepare({name: "aisb_read_system", argumentsJson: JSON.stringify({hostIncarnationId: f.host,
      workspaceId: f.scope.workspaceId, systemTest: {kind: "task", taskId}})},
      {signal: new AbortController().signal, isCurrent: f.current});
    assert.ok(denied);
    const refused = await denied.invoke(); assert.equal(refused.kind, "unconfirmed");
    assert.equal(captures, priorCaptures, "A failed fresh grant cannot enter the selected owner.");
    assert.equal(await denied.isSettled(), false, "An empty refused frame receives no foreground credit.");
    assert.equal(f.publicState.factories, originalFactories, "A fresh denial cannot start another builder.");
  } finally {
    selected?.closeSystemBuildAdmission();
    await selected?.waitForSystemBuildIdle();
    await f.cleanup();
  }
});
