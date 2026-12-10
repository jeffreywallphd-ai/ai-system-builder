import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test} from "node:test";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_READ_OPERATIONS, parseHeadlessBuildPlanProposal,
  type HeadlessHostIncarnationId, type HeadlessPlanStepResult} from "../../../../contracts/headless";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import type {InAppAssistantCaller} from "../../../../application/ports/frontier-assistant";
import {composeInAppHeadlessForward} from "../composeInAppHeadlessForward";

function fixture() {
  const hostIncarnationId = randomUUID() as HeadlessHostIncarnationId, workspaceId = createWorkspaceId("app-forward"), organizationId = createOrganizationId("app-forward");
  const state = {current: true, allowed: true, reads: 0, plans: 0, starts: 0, publishes: 0, readChecks: 0, hook: true, repeats: false,
    onStart: async () => {}, onPublish: () => {}, onRead: async () => {}, onGrant: async () => {}};
  const caller: InAppAssistantCaller = {key: {}, hostIncarnationId, organizationId, principalId: "synthetic-operator", workspaceId,
    registeredClientId: randomUUID(), isCurrent: () => state.current, authorize: async () => state.allowed};
  const target = {hostIncarnationId, workspaceId, fingerprint: "a".repeat(64), approvalRevision: 1, step: 1};
  const result: HeadlessPlanStepResult = {ok: true, value: {kind: "started", operation: "models.download", reference: {workspaceId, taskId: randomUUID()},
    fingerprint: target.fingerprint, approvalRevision: 1, step: 1, expiresAt: Date.now() + 60000}};
  const options: Parameters<typeof composeInAppHeadlessForward>[0] = {
    async resolveGrant(actual) {state.readChecks++; assert.equal(actual, caller); await state.onGrant();
      return state.allowed ? {registeredClientId: caller.registeredClientId, organizationId, principalId: caller.principalId,
        workspaceIds: [workspaceId], operations: HEADLESS_READ_OPERATIONS, planReview: true, isCurrent: () => state.current} : undefined;},
    async read(_request, fresh) {assert.ok(await fresh()); state.reads++; await state.onRead(); return {ok: false, code: "headless.not-found"};},
    planReview: {hostIncarnationId, allowModelDownload: false,
      async execute(_request, _grant, fresh) {assert.ok(await fresh()); state.plans++; return {ok: false, code: "headless.stale"};},
      async runStep(_request, _grant, fresh) {state.starts++; assert.ok(await fresh()); await state.onStart();
        return {result, ...(state.hook ? {async publishIfCurrent(publish: () => boolean) {
          state.publishes++; state.onPublish(); const sent = publish(); if (state.repeats) publish(); return sent;
        }} : {})};},
    },
  };
  const forward = composeInAppHeadlessForward(options);
  const step = {version, operation: "plan.run-step", input: target} as const;
  return {state, caller, target, result, options, forward, step, workspaceId, hostIncarnationId};
}

test("app forwarding reuses the selected original handler, exact caller and fresh permission", async () => {
  const f = fixture();
  assert.deepEqual(await f.forward(f.caller, {version, operation: "host.describe", input: {}}), {ok: false, code: "headless.not-found"});
  assert.equal(f.state.reads, 1); assert.ok(f.state.readChecks >= 3);
  assert.deepEqual(await f.forward(f.caller, f.step), f.result); assert.equal(f.state.starts, 1); assert.equal(f.state.publishes, 1);
});

test("returned success without original publication proof cannot escape", async () => {
  for (const kind of ["missing", "withdrawn", "repeated"] as const) {
    const f = fixture();
    if (kind === "missing") f.state.hook = false;
    if (kind === "withdrawn") f.state.onPublish = () => {f.state.current = false;};
    if (kind === "repeated") f.state.repeats = true;
    assert.equal((await f.forward(f.caller, f.step)).ok, false, kind);
    assert.equal(f.state.starts, 1); // Failure to deliver never retries the action.
  }
});

test("permission withdrawal and delivery loss cannot publish a delayed handler result", async () => {
  const f = fixture(); f.state.onStart = async () => {f.state.allowed = false;};
  assert.equal((await f.forward(f.caller, f.step)).ok, false); assert.equal(f.state.publishes, 0);
  const g = fixture(), controller = new AbortController(); g.state.onRead = async () => {controller.abort();};
  assert.equal((await g.forward(g.caller, {version, operation: "host.describe", input: {}}, controller.signal)).ok, false);
});

test("wrong workspace/host, unapproved role and replaced Root ports deny before business entry", async () => {
  const f = fixture();
  assert.equal((await f.forward(f.caller, {...f.step, input: {...f.target, workspaceId: createWorkspaceId("other")}})).ok, false);
  assert.equal((await f.forward(f.caller, {...f.step, input: {...f.target, hostIncarnationId: randomUUID() as HeadlessHostIncarnationId}})).ok, false);
  assert.equal(f.state.starts, 0);
  Object.defineProperty(f.options, "resolveGrant", {value: async () => undefined});
  assert.equal((await f.forward(f.caller, f.step)).ok, false); assert.equal(f.state.starts, 0);
});

test("parsed broker plans use the original projection and current Root capability limits", async () => {
  const f = fixture();
  const proposal = parseHeadlessBuildPlanProposal({hostIncarnationId: f.hostIncarnationId, workspaceId: f.workspaceId,
    steps: [{operation: "systems.create", name: "Synthetic test", idempotencyKey: randomUUID(), templateId: "reference.secured-data-review@1.0.0"}]}, f.hostIncarnationId);
  assert.ok(proposal.ok);
  assert.deepEqual(await f.forward(f.caller, {version, operation: "plan.submit", target: {hostIncarnationId: f.hostIncarnationId,
    workspaceId: f.workspaceId, fingerprint: f.target.fingerprint}, proposal}), {ok: false, code: "headless.stale"});
  assert.equal(f.state.plans, 1); // Original handler's not-found, rather than a malformed wire projection.
});

test("policy waits cannot substitute a business method or execute an accessor", async () => {
  for (const accessor of [false, true]) {
    const f = fixture(); let replacement = 0, getters = 0;
    f.state.onGrant = async () => {
      Object.defineProperty(f.options.planReview!, "runStep", accessor ? {configurable: true, get() {
        getters++; return async () => {replacement++; return {result: f.result};};
      }} : {configurable: true, value: async () => {replacement++; return {result: f.result};}});
    };
    assert.equal((await f.forward(f.caller, f.step)).ok, false);
    assert.equal(f.state.starts, 0); assert.equal(replacement, 0); assert.equal(getters, 0);
  }
});

test("a function's own call hook cannot replace the captured original invocation", async () => {
  const f = fixture(); let hooks = 0;
  f.state.onGrant = async () => {
    Object.defineProperty(f.options.planReview!.runStep!, "call", {configurable: true, get() {hooks++; throw new Error("Must not consult an own call hook.");}});
  };
  assert.deepEqual(await f.forward(f.caller, f.step), f.result);
  assert.equal(f.state.starts, 1); assert.equal(hooks, 0);
});
