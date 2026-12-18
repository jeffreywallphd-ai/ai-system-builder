import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test} from "node:test";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_READ_OPERATIONS, parseHeadlessBuildPlanProposal, parseHeadlessReadRequest,
  type HeadlessHostIncarnationId, type HeadlessPlanStepResult} from "../../../../contracts/headless";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import type {InAppAssistantCaller} from "../../../../application/ports/frontier-assistant";
import type {HeadlessReadResult} from "../../../../contracts/headless";
import {composeInAppHeadlessForward} from "../composeInAppHeadlessForward";

function fixture() {
  const hostIncarnationId = randomUUID() as HeadlessHostIncarnationId, workspaceId = createWorkspaceId("app-forward"), organizationId = createOrganizationId("app-forward");
  const state = {current: true, allowed: true, reads: 0, plans: 0, starts: 0, publishes: 0, readChecks: 0, hook: true, repeats: false,
    settingsRead: false, settingsResultWorkspace: workspaceId,
    settingsReply: undefined as HeadlessReadResult | undefined,
    onStart: async () => {}, onPublish: () => {}, onRead: async () => {}, onGrant: async () => {}, onGrantCurrent: () => {}};
  const caller: InAppAssistantCaller = {key: {}, hostIncarnationId, organizationId, principalId: "synthetic-operator", workspaceId,
    registeredClientId: randomUUID(), isCurrent: () => state.current, authorize: async () => state.allowed};
  const target = {hostIncarnationId, workspaceId, fingerprint: "a".repeat(64), approvalRevision: 1, step: 1};
  const result: HeadlessPlanStepResult = {ok: true, value: {kind: "started", operation: "models.download", reference: {workspaceId, taskId: randomUUID()},
    fingerprint: target.fingerprint, approvalRevision: 1, step: 1, expiresAt: Date.now() + 60000}};
  const options: Parameters<typeof composeInAppHeadlessForward>[0] = {
    async resolveGrant(actual) {state.readChecks++; assert.equal(actual, caller); await state.onGrant();
      return state.allowed ? {registeredClientId: caller.registeredClientId, organizationId, principalId: caller.principalId,
        workspaceIds: [workspaceId], operations: state.settingsRead ? [...HEADLESS_READ_OPERATIONS, "settings.readiness"] : HEADLESS_READ_OPERATIONS,
        planReview: true, isCurrent: () => {state.onGrantCurrent(); return state.current;}} : undefined;},
    async read(request, fresh) {
      assert.ok(await fresh());
      state.reads++;
      await state.onRead();
      const parsed = parseHeadlessReadRequest(request, hostIncarnationId);
      assert.ok(parsed.ok);
      if (parsed.request.operation === "settings.readiness") {
        assert.deepEqual(parsed.request.input, {hostIncarnationId, workspaceId});
        return state.settingsReply ?? {ok: true, operation: parsed.request.operation, value: {hostIncarnationId, workspaceId: state.settingsResultWorkspace,
          pythonDevice: "cpu", pythonDtype: "auto", imageGpuType: "auto", pythonRuntimeStatus: "not-checked"}};
      }
      return {ok: false, code: "headless.not-found"};
    },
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

test("app Settings intent derives the exact session scope and requires a current explicit read grant", async () => {
  const f = fixture();
  const request = {version, operation: "app.settings-readiness", input: {}} as const;
  const denied = {ok: false, code: "headless.forbidden"};
  assert.deepEqual(await f.forward(f.caller, request), denied);
  assert.equal(f.state.reads, 0);
  f.state.settingsRead = true;
  const result = await f.forward(f.caller, request);
  assert.deepEqual(result, {ok: true, operation: "settings.readiness", value: {hostIncarnationId: f.hostIncarnationId,
    workspaceId: f.workspaceId, pythonDevice: "cpu", pythonDtype: "auto", imageGpuType: "auto", pythonRuntimeStatus: "not-checked"}});
  assert.equal(f.state.reads, 1);
  f.state.settingsResultWorkspace = createWorkspaceId("foreign-result");
  assert.deepEqual(await f.forward(f.caller, request), {ok: false, code: "headless.unavailable"});
  f.state.settingsResultWorkspace = f.workspaceId;
  f.state.onRead = async () => {f.state.settingsRead = false;};
  assert.deepEqual(await f.forward(f.caller, request), denied);
  f.state.settingsRead = true;
  const controller = new AbortController();
  f.state.onRead = async () => {controller.abort();};
  assert.deepEqual(await f.forward(f.caller, request, controller.signal), denied);
  f.state.onRead = async () => {Object.defineProperty(f.caller, "workspaceId", {value: createWorkspaceId("later-workspace")});};
  assert.deepEqual(await f.forward(f.caller, request), denied);
});

test("app Settings cannot publish if the chat retires as the final grant resolves", async () => {
  const f = fixture();
  f.state.settingsRead = true;
  let armed = false, retirements = 0;
  // Arm after the owner read. Retire after its fresh grant's last currentness
  // check but before the forwarding continuation can publish the reply.
  f.state.onRead = async () => {armed = true;};
  f.state.onGrantCurrent = () => {
    if (armed) queueMicrotask(() => queueMicrotask(() => {f.state.current = false; retirements++;}));
  };
  const result = await f.forward(f.caller, {version, operation: "app.settings-readiness", input: {}});
  assert.equal(retirements, 1);
  assert.deepEqual(result, {ok: false, code: "headless.forbidden"});
});

test("app Settings refuses unexpected active reply wrappers and drops raw diagnostics", async () => {
  const f = fixture();
  const request = {version, operation: "app.settings-readiness", input: {}} as const;
  f.state.settingsRead = true;
  let accessed = false;
  f.state.settingsReply = Object.defineProperty({}, "ok", {get() {accessed = true; return false;}}) as HeadlessReadResult;
  assert.deepEqual(await f.forward(f.caller, request), {ok: false, code: "headless.unavailable"});
  assert.equal(accessed, false);
  const result = {ok: false, code: "headless.forbidden", rawDetail: "synthetic diagnostic"} as const;
  f.state.settingsReply = result;
  assert.deepEqual(await f.forward(f.caller, request), {ok: false, code: "headless.unavailable"});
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
