import assert from "node:assert/strict";
import {isDeepStrictEqual} from "node:util";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {systemTestExecutionFixture} from "./headless-system-test-execution.fixture";
import {composeHeadlessSystemTestSteps} from "../headlessSystemTestStep";
import {HEADLESS_CONTRACT_VERSION as version, type HeadlessPlanStepRequest, type HeadlessSystemTestTaskRequest} from "../../../../contracts/headless";
import {HeadlessBuildPlanReviewUseCase} from "../../../../application/use-cases/system-builder/headless-build-plan-review.use-case";
import type {StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {StructuredDocumentPublicationUnavailableError} from "../../../../adapters/persistence/shared";

type Fixture = Awaited<ReturnType<typeof systemTestExecutionFixture>>;
function configuration(f: Fixture, publication: "serialized-owner" | "stable-reads" = "serialized-owner") {
  return {...f.ownerOptions, hostIncarnationId: f.host, publication,
    async authorizeTask(owner: Parameters<typeof f.policy>[0], scope: typeof f.testTarget.scope, _action: "read" | "cancel") {
      return isDeepStrictEqual(scope, f.testTarget.scope) && f.policy(owner);
    }, async getBuild() {return f.build;}};
}
function step(f: Fixture, query: Awaited<ReturnType<Fixture["approve"]>>): HeadlessPlanStepRequest {
  return {version, operation: "plan.run-step", input: {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId,
    fingerprint: query.target.fingerprint, approvalRevision: query.approvalRevision, step: query.step}};
}
function task(f: Fixture, taskId: string): HeadlessSystemTestTaskRequest {
  return {version, operation: "systems.test-task", input: {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId, selection: {kind: "task", taskId}}};
}
for (const [kind, storage, publication] of [["Desktop", "Core", "serialized-owner"], ["Managed", "SQLite", "stable-reads"]] as const)
test(`${kind}/${storage} publishes exact original test references and status through ${publication}`, async t => {
  const f = await systemTestExecutionFixture(t, kind, storage), service = composeHeadlessSystemTestSteps(configuration(f, publication));
  try {
    const query = await f.approve(kind === "Desktop" ? "whole-plan" : "each-change"), request = step(f, query);
    const result = await service.run(request, query, f.current, async () => true); assert.ok("result" in result && result.result.ok);
    if (!("result" in result) || !result.result.ok || !("operation" in result.result.value) || result.result.value.operation !== "systems.test-build") assert.fail("Original test reference required.");
    assert.equal(result.result.value.kind, "started"); let sends = 0;
    assert.equal(await result.publishIfCurrent?.(() => {sends++; return true;}), true); assert.equal(sends, 1);
    await service.waitForIdle(); const requestTask = task(f, result.result.value.reference.taskId);
    const observed = await service.readTask(requestTask, f.testTarget.scope, f.current, async () => true); assert.ok(observed.result.ok);
    assert.equal(observed.result.value.state, "succeeded"); assert.equal(observed.result.value.report?.counts.passed, 8);
    assert.equal(await observed.publishIfCurrent?.(() => {sends++; return true;}), true); assert.equal(sends, 2);
    const replayed = await service.run(request, query, f.current, async () => true); assert.ok("result" in replayed && replayed.result.ok);
    if (!("result" in replayed) || !replayed.result.ok) assert.fail("Original replay required.");
    assert.equal(replayed.result.value.kind, "replayed"); assert.deepEqual(replayed.result.value.reference, result.result.value.reference);
    assert.equal(await replayed.publishIfCurrent?.(() => true), true);
    const revoked = await new HeadlessBuildPlanReviewUseCase(f.reviews, () => f.state.now).decide({fingerprint: query.target.fingerprint,
      expectedRevision: query.approvalRevision, decision: {kind: "revoke"}}, f.host, query.target.scope,
    {organizationId: f.scope.organizationId, principalId: f.scope.principalId, channel: "authenticated-chat", isCurrent: f.current, canDecide: async () => true});
    assert.ok(revoked.ok); assert.equal(await replayed.publishIfCurrent?.(() => {sends++; return true;}), false); assert.equal(sends, 2);
    // Original approval revocation ends dispatch/publication authority, not
    // current scoped access to the already accepted historical test.
    const retained = await service.readTask(requestTask, f.testTarget.scope, f.current, async () => true); assert.ok(retained.result.ok);
    assert.equal(await retained.publishIfCurrent?.(() => true), true);
    assert.equal((await service.readTask(requestTask, {...f.testTarget.scope, registeredClientId: randomUUID()}, f.current, async () => true)).result.ok, false);
    f.state.allowed = false; assert.equal(await retained.publishIfCurrent?.(() => {sends++; return true;}), false); assert.equal(sends, 2);
  } finally {service.closeAdmission(); await service.waitForIdle(); await f.cleanup();}
});

test("publication retains original callback receivers and latches caller/grant loss while accepted work completes", async t => {
  const f = await systemTestExecutionFixture(t), settings = configuration(f); let caller = true;
  const authorize = settings.authorize, validate = settings.validate;
  settings.authorize = async function (...args) {assert.equal(this, settings); return authorize(...args);};
  settings.validate = async function (...args) {assert.equal(this, settings); return validate(...args);};
  settings.getBuild = async function () {assert.equal(this, settings); return f.build;};
  const service = composeHeadlessSystemTestSteps(settings);
  settings.authorize = async () => false; settings.validate = async () => false; settings.getBuild = async () => undefined as never;
  try {
    const query = await f.approve(), result = await service.run(step(f, query), query, () => caller, async () => true);
    assert.ok("result" in result && result.result.ok);
    if (!("result" in result) || !result.result.ok || !("operation" in result.result.value) || result.result.value.operation !== "systems.test-build") assert.fail("Original test required.");
    caller = false; let sent = 0; assert.equal(await result.publishIfCurrent?.(() => {sent++; return true;}), false);
    caller = true; assert.equal(await result.publishIfCurrent?.(() => {sent++; return true;}), false); assert.equal(sent, 0);
    await service.waitForIdle(); const observed = await service.readTask(task(f, result.result.value.reference.taskId), f.testTarget.scope, f.current, async () => true);
    assert.ok(observed.result.ok); assert.equal(observed.result.value.state, "succeeded");
    service.closeAdmission(); assert.equal(await observed.publishIfCurrent?.(() => {sent++; return true;}), false); assert.equal(sent, 0);
  } finally {service.closeAdmission(); await service.waitForIdle(); await f.cleanup();}
});

test("Stop publication retains cancel policy and actual pending cleanup independently of renewed approval", async t => {
  const f = await systemTestExecutionFixture(t); let release!: () => void, reached!: () => void, allowCancel = true;
  const held = new Promise<void>(resolve => {release = resolve;}), atManifest = new Promise<void>(resolve => {reached = resolve;});
  const service = composeHeadlessSystemTestSteps({...configuration(f),
    async authorizeTask(owner, scope, action) {return isDeepStrictEqual(scope, f.testTarget.scope) && (action !== "cancel" || allowCancel) && f.policy(owner);},
    async getBuild() {return {...f.build, artifacts: {...f.build.artifacts, async readVerified<V>(workspace: Parameters<typeof f.artifacts.readVerified>[0], descriptor: Parameters<typeof f.artifacts.readVerified>[1]) {
      if (descriptor.kind === "manifest") {reached(); await held;} return f.artifacts.readVerified<V>(workspace, descriptor);
    }}};},
  });
  try {
    const query = await f.approve(), result = await service.run(step(f, query), query, f.current, async () => true);
    assert.ok("result" in result && result.result.ok);
    if (!("result" in result) || !result.result.ok || !("operation" in result.result.value) || result.result.value.operation !== "systems.test-build") assert.fail("Original task required.");
    await atManifest; f.state.now += 10000000;
    const beforeStop = await service.readTask(task(f, result.result.value.reference.taskId), f.testTarget.scope, f.current, async () => true);
    assert.ok(beforeStop.result.ok); assert.equal(beforeStop.result.value.cancellationRequested, false);
    const cancel = {version, operation: "systems.cancel-test", input: {...step(f, query).input, taskId: result.result.value.reference.taskId}};
    const stopped = await service.cancelTask(cancel, f.testTarget.scope, f.current, async () => true); assert.ok(stopped.result.ok);
    assert.equal(stopped.result.value.cancellationRequested, true); assert.equal(stopped.result.value.cleanup, "pending");
    let staleSends = 0; assert.equal(await beforeStop.publishIfCurrent?.(() => {staleSends++; return true;}), false); assert.equal(staleSends, 0);
    assert.equal(await stopped.publishIfCurrent?.(() => true), true);
    allowCancel = false; let sent = 0; assert.equal(await stopped.publishIfCurrent?.(() => {sent++; return true;}), false); assert.equal(sent, 0);
    release(); await service.waitForIdle();
    const settled = await service.readTask(task(f, result.result.value.reference.taskId), f.testTarget.scope, f.current, async () => true);
    assert.ok(settled.result.ok); assert.equal(settled.result.value.state, "cancelled"); assert.equal(settled.result.value.cleanup, "confirmed");
    assert.equal(await settled.publishIfCurrent?.(() => true), true);
  } finally {release(); service.closeAdmission(); await service.waitForIdle(); await f.cleanup();}
});

for (const [kind, storage, publication] of [["Desktop", "Core", "serialized-owner"], ["Managed", "SQLite", "stable-reads"]] as const)
test(`${kind}/${storage} channel-only withdrawal during publication reads prevents every response send`, async t => {
  const f = await systemTestExecutionFixture(t, kind, storage), settings = configuration(f, publication);
  let channel = true, pause = false, release!: () => void, reached!: () => void, held: Promise<void>;
  const originalPolicy = settings.authorize, originalTaskPolicy = settings.authorizeTask;
  async function wait() {if (pause) {pause = false; reached(); await held;}}
  settings.authorize = async (...args) => {await wait(); return originalPolicy(...args);};
  settings.authorizeTask = async (...args) => {await wait(); return originalTaskPolicy(...args);};
  const service = composeHeadlessSystemTestSteps(settings);
  const canUse = async (owner?: StructuredDocumentStore) => {
    if (owner) {assert.equal(owner.organizationId, undefined); assert.equal(owner.runInOwnedTransaction, undefined);}
    return channel;
  };
  try {
    const query = await f.approve(), admitted = await service.run(step(f, query), query, f.current, canUse);
    assert.ok("result" in admitted && admitted.result.ok);
    if (!("result" in admitted) || !admitted.result.ok || !("operation" in admitted.result.value) || admitted.result.value.operation !== "systems.test-build") assert.fail("Original task required.");
    await service.waitForIdle(); const id = admitted.result.value.reference.taskId;
    const observed = await service.readTask(task(f, id), f.testTarget.scope, f.current, canUse);
    const stopped = await service.cancelTask({version, operation: "systems.cancel-test", input: {...step(f, query).input, taskId: id}}, f.testTarget.scope, f.current, canUse);
    assert.ok(observed.result.ok); assert.ok(stopped.result.ok);
    for (const response of [admitted, observed, stopped]) {
      channel = true; held = new Promise<void>(resolve => {release = resolve;});
      const atPolicy = new Promise<void>(resolve => {reached = resolve;}); pause = true; let sends = 0;
      const publishing = response.publishIfCurrent!(() => {sends++; return true;}); await atPolicy;
      channel = false; release(); assert.equal(await publishing, false); assert.equal(sends, 0);
      assert.equal(f.current(), true); assert.equal(f.state.allowed, true);
      channel = true; assert.equal(await response.publishIfCurrent!(() => {sends++; return true;}), false); assert.equal(sends, 0);
    }
  } finally {release?.(); service.closeAdmission(); await service.waitForIdle(); await f.cleanup();}
});

for (const [kind, storage, publication] of [["Desktop", "Core", "serialized-owner"], ["Managed", "SQLite", "stable-reads"]] as const)
test(`${kind}/${storage} publishes fresh progress under the original owner while fixed snapshots remain exact`, async t => {
  const f = await systemTestExecutionFixture(t, kind, storage), held = Promise.withResolvers<void>(), reached = Promise.withResolvers<void>();
  let channel = true;
  const service = composeHeadlessSystemTestSteps({...configuration(f, publication), async getBuild() {
    return {...f.build, artifacts: {...f.build.artifacts, async readVerified<V>(...args: Parameters<typeof f.artifacts.readVerified<V>>) {
      if (args[1].kind === "manifest") {reached.resolve(); await held.promise;}
      return f.artifacts.readVerified<V>(...args);
    }}};
  }});
  try {
    const query = await f.approve(), admitted = await service.run(step(f, query), query, f.current, async () => channel);
    assert.ok("result" in admitted && admitted.result.ok);
    if (!("result" in admitted) || !admitted.result.ok || !("operation" in admitted.result.value) || admitted.result.value.operation !== "systems.test-build") assert.fail("Original task required.");
    const taskId = admitted.result.value.reference.taskId;
    await reached.promise;
    const observed = await service.readTask(task(f, taskId), f.testTarget.scope, f.current, async () => channel);
    assert.ok(observed.result.ok); assert.equal(observed.result.value.state, "running");
    held.resolve(); await service.waitForIdle();
    let stale = 0, sent = 0;
    assert.equal(await observed.publishIfCurrent?.(() => {stale++; return true;}), false); assert.equal(stale, 0);
    assert.equal(await observed.publishCurrentTask?.(current => {
      assert.ok(Object.isFrozen(current)); assert.ok(Object.isFrozen(current.value));
      assert.equal(current.value.taskId, taskId);
      assert.equal(current.value.state, "succeeded"); assert.equal(current.value.cleanup, "confirmed");
      assert.equal(current.value.report?.counts.passed, 8); sent++; return true;
    }), true);
    assert.equal(sent, 1); assert.equal(observed.result.value.state, "running", "The earlier frozen observation stays unchanged.");
    channel = false; assert.equal(await observed.publishCurrentTask?.(() => {sent++; return true;}), false);
    channel = true; assert.equal(await observed.publishCurrentTask?.(() => {sent++; return true;}), false);
    assert.equal(sent, 1, "Current publication cannot revive a withdrawn response.");
  } finally {held.resolve(); service.closeAdmission(); await service.waitForIdle(); await f.cleanup();}
});

test("fresh task-read conflicts surface availability without retry or permission revival", async t => {
  const f = await systemTestExecutionFixture(t, "Managed", "SQLite"), settings = configuration(f, "stable-reads");
  const originalDocuments = settings.documents, stable = originalDocuments.publishWithStableReads!.bind(originalDocuments);
  let failure: unknown, calls = 0, channel = true;
  settings.documents = {...originalDocuments, async publishWithStableReads(check, publish) {
    calls++; if (failure) throw failure; return stable(check, publish);
  }};
  const service = composeHeadlessSystemTestSteps(settings);
  try {
    const query = await f.approve(), admitted = await service.run(step(f, query), query, f.current, async () => channel);
    assert.ok("result" in admitted && admitted.result.ok);
    if (!("result" in admitted) || !admitted.result.ok || !("operation" in admitted.result.value) || admitted.result.value.operation !== "systems.test-build") assert.fail("Original task required.");
    await service.waitForIdle();
    const request = task(f, admitted.result.value.reference.taskId), observed = await service.readTask(request, f.testTarget.scope, f.current, async () => channel);
    assert.ok(observed.result.ok); let sends = 0;
    failure = new StructuredDocumentPublicationUnavailableError();
    const before = calls;
    await assert.rejects(observed.publishCurrentTask!(() => {sends++; return true;}), StructuredDocumentPublicationUnavailableError);
    assert.equal(calls, before + 1); assert.equal(sends, 0);
    assert.equal(await observed.publishIfCurrent!(() => {sends++; return true;}), false, "Fixed/cancellation publication does not gain read availability semantics.");
    failure = Error("Synthetic unknown publication failure");
    assert.equal(await observed.publishCurrentTask!(() => {sends++; return true;}), false);
    let traps = 0;
    failure = new Proxy(Error("Synthetic active failure"), {getPrototypeOf() {traps++; throw Error("Do not inspect active exceptions.");}});
    assert.equal(await observed.publishCurrentTask!(() => {sends++; return true;}), false); assert.equal(traps, 0);
    failure = undefined;
    const fresh = await service.readTask(request, f.testTarget.scope, f.current, async () => channel);
    assert.equal(await fresh.publishCurrentTask!(current => {assert.equal(current.value.state, "succeeded"); sends++; return true;}), true);
    assert.equal(sends, 1);
    channel = false; assert.equal(await fresh.publishCurrentTask!(() => {sends++; return true;}), false);
    channel = true; assert.equal(await fresh.publishCurrentTask!(() => {sends++; return true;}), false);
    assert.equal(sends, 1);
  } finally {service.closeAdmission(); await service.waitForIdle(); await f.cleanup();}
});

test("invalid or unapproved requests cannot create a task, expose a reference or claim execution", async t => {
  const f = await systemTestExecutionFixture(t), service = composeHeadlessSystemTestSteps(configuration(f));
  try {
    const query = {target: f.testTarget, approvalRevision: 1, step: 1}, request = step(f, query);
    const denied = await service.run(request, query, f.current, async () => true); assert.ok("result" in denied && !denied.result.ok);
    const approved = await f.approve(), exact = step(f, approved);
    for (const malformed of [{...exact, input: {...exact.input, step: 2}}, {...exact, input: {...exact.input, fingerprint: "b".repeat(64)}}]) {
      const denied = await service.run(malformed, approved, f.current, async () => true); assert.ok("result" in denied && !denied.result.ok);
    }
    const deniedGrant = await service.run(exact, approved, f.current, async () => false); assert.ok("result" in deniedGrant && !deniedGrant.result.ok);
    assert.equal((await f.documents.listDocuments("headless/system/test-tasks")).length, 0);
  } finally {service.closeAdmission(); await service.waitForIdle(); await f.cleanup();}
});
