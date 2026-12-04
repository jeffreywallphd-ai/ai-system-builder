import assert from "node:assert/strict";
import test from "node:test";
import {approvedSystemOperationFixture} from "./headless-approved-system-operations.fixture";
import {composeHeadlessSystemOperationSteps} from "../headlessSystemOperationStep";
import {HEADLESS_CONTRACT_VERSION, type HeadlessPlanStepRequest} from "../../../../contracts/headless";

type Fixture = Awaited<ReturnType<typeof approvedSystemOperationFixture>>;
function request(f: Fixture): HeadlessPlanStepRequest {
  return {version: HEADLESS_CONTRACT_VERSION, operation: "plan.run-step", input: {hostIncarnationId: f.host,
    workspaceId: f.target.scope.workspaceId, fingerprint: f.target.fingerprint, approvalRevision: f.query.approvalRevision, step: f.query.step}};
}

for (const storage of ["Core", "SQLite"] as const) for (const [mode, channel] of [["whole-plan", "app-popup"], ["each-change", "authenticated-chat"]] as const) {
  test(`${storage} original ${mode}/${channel} consent supplies exact step results, stored expiry and one-use replay disclosure`, async t => {
    const f = await approvedSystemOperationFixture(t, storage), steps = composeHeadlessSystemOperationSteps(f.configuration), selected = request(f);
    try {
      assert.deepEqual(await steps.run(selected, f.query, f.current), {result: {ok: false, code: "headless.forbidden"}});
      assert.ok((await f.submit()).ok);
      assert.deepEqual(await steps.run(selected, f.query, f.current), {result: {ok: false, code: "headless.forbidden"}});
      assert.deepEqual(f.operationState.calls, []);
      const approved = await f.decide(mode === "whole-plan" ? {kind: "approve", mode} : {kind: "approve", mode, step: 1}, channel);
      assert.ok(approved.ok);
      const completed = await steps.run(selected, f.query, f.current);
      assert.ok(completed.result.ok, JSON.stringify(completed.result));
      assert.ok("operation" in completed.result.value);
      assert.equal(completed.result.value.operation, "systems.invoke-lifecycle");
      if (completed.result.value.operation !== "systems.invoke-lifecycle") assert.fail("Original lifecycle result required.");
      assert.equal(completed.result.value.kind, "completed"); assert.equal(completed.result.value.outcome, "succeeded");
      assert.equal(completed.result.value.expiresAt, approved.state.expiresAt);
      assert.equal(completed.result.value.reference.action, "install");
      assert.equal(completed.result.value.reference.observation, "at-operation-completion");
      assert.equal(completed.result.value.reference.windowAuthority, "not-granted");
      let sends = 0;
      assert.equal(await completed.publishIfCurrent?.(() => {sends++; return true;}), true);
      assert.equal(await completed.publishIfCurrent?.(() => {sends++; return true;}), false); assert.equal(sends, 1);
      const calls = f.operationState.calls.length, replayed = await steps.run(selected, f.query, f.current);
      assert.ok(replayed.result.ok);
      assert.deepEqual(replayed.result.value, {...completed.result.value, kind: "replayed"});
      assert.equal(f.operationState.calls.length, calls);
      f.approvalState.channel = false;
      assert.equal(await replayed.publishIfCurrent?.(() => {sends++; return true;}), false); assert.equal(sends, 1);
    } finally {steps.closeAdmission(); await steps.waitForIdle(); await f.cleanup();}
  });
}

test("foreign targets, input extensions, transient questions and active payloads deny before original command dispatch", async t => {
  const f = await approvedSystemOperationFixture(t, "Core"), steps = composeHeadlessSystemOperationSteps(f.configuration), selected = request(f);
  try {
    assert.ok((await f.submit()).ok); assert.ok((await f.decide({kind: "approve", mode: "whole-plan"})).ok);
    let traps = 0; const trap = () => {traps++; throw Error("PRIVATE");};
    for (const raw of [{...selected, input: {...selected.input, step: 2}}, {...selected, input: {...selected.input, approvalRevision: 3}},
      {...selected, input: {...selected.input, fingerprint: "f".repeat(64)}}, {...selected, input: {...selected.input, request: f.effect.request}},
      {...selected, input: {...selected.input, expiresAt: Date.now() + 99999}}, {...selected, transient: {contextQuery: "A separate question"}},
      new Proxy({}, {ownKeys: trap, getPrototypeOf: trap}), Object.defineProperty({}, "input", {enumerable: true, get: trap})])
      assert.deepEqual(await steps.run(raw, f.query, f.current), {result: {ok: false, code: "headless.forbidden"}});
    assert.equal(traps, 0); assert.deepEqual(f.operationState.calls, []);
  } finally {steps.closeAdmission(); await steps.waitForIdle(); await f.cleanup();}
});

test("original failed activation remains a completed failed historical outcome and cannot become success on replay", async t => {
  const f = await approvedSystemOperationFixture(t, "SQLite"), steps = composeHeadlessSystemOperationSteps(f.configuration), selected = request(f);
  try {
    assert.ok((await f.submit()).ok); assert.ok((await f.decide({kind: "approve", mode: "whole-plan"})).ok);
    f.operationState.failActivation = true;
    const failed = await steps.run(selected, f.query, f.current); assert.ok(failed.result.ok, JSON.stringify(failed.result));
    assert.ok("operation" in failed.result.value);
    assert.equal(failed.result.value.operation, "systems.invoke-lifecycle");
    if (failed.result.value.operation !== "systems.invoke-lifecycle") assert.fail("Original lifecycle result required.");
    assert.equal(failed.result.value.kind, "completed"); assert.equal(failed.result.value.outcome, "failed");
    const calls = f.operationState.calls.length, replayed = await steps.run(selected, f.query, f.current);
    assert.ok(replayed.result.ok); assert.deepEqual(replayed.result.value, {...failed.result.value, kind: "replayed"});
    assert.equal(f.operationState.calls.length, calls);
  } finally {steps.closeAdmission(); await steps.waitForIdle(); await f.cleanup();}
});

test("shutdown drains in-flight original execution and suppresses its late outward result", async t => {
  const f = await approvedSystemOperationFixture(t, "Core"), steps = composeHeadlessSystemOperationSteps(f.configuration), selected = request(f);
  let reached!: () => void, resume!: () => void;
  const observed = new Promise<void>(resolve => {reached = resolve;}), gate = new Promise<void>(resolve => {resume = resolve;});
  try {
    assert.ok((await f.submit()).ok); assert.ok((await f.decide({kind: "approve", mode: "whole-plan"})).ok);
    f.operationState.hook = async name => {if (name === "runtime.activate") {reached(); await gate;}};
    const pending = steps.run(selected, f.query, f.current); await observed;
    steps.closeAdmission(); let idle = false; const drained = steps.waitForIdle().then(() => {idle = true;});
    await Promise.resolve(); assert.equal(idle, false); resume();
    assert.deepEqual(await pending, {result: {ok: false, code: "headless.forbidden"}}); await drained;
    const count = f.operationState.calls.length;
    assert.deepEqual(await steps.run(selected, f.query, f.current), {result: {ok: false, code: "headless.forbidden"}});
    assert.equal(f.operationState.calls.length, count);
  } finally {resume(); steps.closeAdmission(); await steps.waitForIdle(); await f.cleanup();}
});

test("an in-flight duplicate remains unconfirmed and never dispatches a second lifecycle effect", async t => {
  const f = await approvedSystemOperationFixture(t, "Core"), steps = composeHeadlessSystemOperationSteps(f.configuration), selected = request(f);
  let reached!: () => void, resume!: () => void;
  const observed = new Promise<void>(resolve => {reached = resolve;}), gate = new Promise<void>(resolve => {resume = resolve;});
  try {
    assert.ok((await f.submit()).ok); assert.ok((await f.decide({kind: "approve", mode: "whole-plan"})).ok);
    f.operationState.hook = async name => {if (name === "runtime.activate") {reached(); await gate;}};
    const first = steps.run(selected, f.query, f.current); await observed;
    const effects = f.operationState.calls.length;
    assert.deepEqual(await steps.run(selected, f.query, f.current), {result: {ok: false, code: "headless.operation-unconfirmed"}});
    assert.equal(f.operationState.calls.length, effects);
    resume(); assert.ok((await first).result.ok);
    assert.equal(f.operationState.calls.filter(name => name === "database.provision").length, 1);
  } finally {resume(); steps.closeAdmission(); await steps.waitForIdle(); await f.cleanup();}
});
