import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {createHeadlessToolBroker} from "../../../../adapters/transport/headless-mcp/createHeadlessToolBroker";
import type {HeadlessToolBrokerPort, HeadlessToolCallContext} from "../../../../application/ports/headless-tools";
import type {HeadlessAutomationInvocation} from "../../../../application/ports/headless-automation";
import {ExclusiveAutomationAdmissionService} from "../../../../application/services/headless-automation/exclusive-automation-admission.service";
import {composeOriginalModelInvocationScope, captureOriginalTrainingInvocationRegistration} from "../originalModelInvocationScope";
import {createOriginalHeadlessTrainingTaskOwner, type OriginalTrainingRunOptions} from "../headlessModelTrainingTasks";
import type {ApprovedLocalTrainingTask} from "../../../../application/ports/model";
import {fixture as trainingFixture} from "./headless-model-training-fixture";
import {HEADLESS_APPROVED_TURN_OPERATION, readHeadlessPlanStepResult} from "../../../../contracts/headless";
import {createWorkspaceId} from "../../../../contracts/workspace";
import type {HeadlessCatalogForward} from "../../../../adapters/transport/headless-mcp/registerHeadlessToolCatalog";

const request = {name: "aisb_host_describe", argumentsJson: "{}"};
const forbidden = {ok: false, code: "headless.forbidden"} as const;
const control = (): HeadlessToolCallContext => ({signal: new AbortController().signal, isCurrent: () => true});
const gate = () => {let release!: () => void; const promise = new Promise<void>(resolve => {release = resolve;}); return {promise, release};};

for (const mode of ["original", "empty", "preexisting", "compound", "substituted", "replayed", "foreign-build"] as const) {
  test(`build status continuation uses actual original ACK and fresh registration: ${mode}`, async () => {
    let scope!: Scope, forward!: HeadlessCatalogForward, reads = 0;
    const native = {async invoke() {throw new Error("A retained original cannot be invoked again.");}, async isSettled() {return false;}};
    const finite = createHeadlessToolBroker({enablePlanReview: true, forward: (...args) => forward(...args)});
    const broker: HeadlessToolBrokerPort = {listTools: finite.listTools, describe: finite.describe, call(request, current) {
      if (mode === "preexisting") assert.equal(scope.retainOriginalInvocation(native), true);
      return finite.call(request, current);
    }};
    scope = composeOriginalModelInvocationScope(broker);
    const buildId = randomUUID();
    forward = scope.bindOriginalForward(async request => {
      if (request.operation !== "plan.run-step") {reads++; return forbidden;}
      if (mode !== "empty" && mode !== "preexisting") assert.equal(scope.retainOriginalInvocation(native), true);
      if (mode === "compound") await forward({version: "aisb-headless-v1", operation: "host.describe", input: {}});
      if (mode === "substituted") native.isSettled = async () => true;
      const parsed = readHeadlessPlanStepResult({ok: true, value: {kind: mode === "replayed" ? "replayed" : "started",
        operation: "systems.request-build", fingerprint: request.input.fingerprint, step: request.input.step,
        approvalRevision: request.input.approvalRevision, expiresAt: 1800000000000,
        reference: {workspaceId: request.input.workspaceId, systemId: randomUUID(), revisionId: randomUUID(), buildId}}},
        request.input, {allowLocalFileSave: false, allowSystemBuilds: true});
      assert.ok(parsed.ok); return parsed;
    });
    const hostIncarnationId = randomUUID(), workspaceId = createWorkspaceId("original-build-status");
    const invocation = scope.tools.prepare({name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify({hostIncarnationId,
      workspaceId, fingerprint: "a".repeat(64), approvalRevision: 1, step: 1})}, control());
    assert.ok(invocation?.controlTask); await invocation.invoke();
    const before = reads;
    await invocation.controlTask({name: "aisb_read_system", argumentsJson: JSON.stringify({hostIncarnationId, workspaceId,
      lifecycle: {kind: "build", buildId: mode === "foreign-build" ? randomUUID() : buildId}})}, control());
    assert.equal(reads - before, mode === "original" ? 1 : 0,
      "Only a fresh original ACK can route the exact same build read; no arbitrary or adopted read is authorized.");
    if (mode === "original") assert.equal(await invocation.isSettled(), false, "A status reply cannot finish the original build.");
  });
}
type Scope = ReturnType<typeof composeOriginalModelInvocationScope>;

for (const mode of ["original", "empty", "replayed", "foreign-task", "foreign-revision", "compound", "substituted"] as const) {
  test(`image continuation requires a fresh original ACK and exact task: ${mode}`, async () => {
    let scope!: Scope, forward!: HeadlessCatalogForward, reads = 0;
    const taskId = randomUUID(), hostIncarnationId = randomUUID(), workspaceId = createWorkspaceId("original-image-control");
    const target = {hostIncarnationId, workspaceId, fingerprint: "a".repeat(64), approvalRevision: 2, step: 1};
    const native = {async invoke() {assert.fail("cannot reissue native work");}, async isSettled() {return false;}};
    const broker = createHeadlessToolBroker({enablePlanReview: true, enableImageActions: true, forward: (...args) => forward(...args)});
    scope = composeOriginalModelInvocationScope(broker);
    forward = scope.bindOriginalForward(async request => {
      if (request.operation !== "plan.run-step") {reads++; return forbidden;}
      if (mode !== "empty") assert.equal(scope.retainOriginalInvocation(native), true);
      if (mode === "compound") await forward({version: "aisb-headless-v1", operation: "host.describe", input: {}});
      if (mode === "substituted") native.isSettled = async () => true;
      return {ok: true, value: {kind: mode === "replayed" ? "replayed" : "started", operation: "models.generate-image",
        fingerprint: target.fingerprint, approvalRevision: 2, step: 1, expiresAt: 1800000000000, reference: {workspaceId, taskId}}};
    });
    const original = scope.tools.prepare({name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify({...target, imagePrompt: {prompt: "private image"}})}, control());
    assert.ok(original?.controlTask); await original.invoke();
    const before = reads;
    await original.controlTask(mode === "foreign-revision" ? {name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify({...target, approvalRevision: 3, cancelImageTaskId: taskId})}
      : {name: "aisb_model_workflow", argumentsJson: JSON.stringify({hostIncarnationId, workspaceId, selection: {kind: "image-task", taskId: mode === "foreign-task" ? randomUUID() : taskId}})}, control());
    assert.equal(reads - before, mode === "original" ? 1 : 0);
    if (mode === "original") assert.equal(await original.isSettled(), false);
  });
}

test("a refused pre-Root control preserves other registered IO and permits later valid controls only after settlement", async () => {
  let scope!: Scope, forward!: HeadlessCatalogForward, controls = 0, extra = false, extraDone = false;
  const finite = createHeadlessToolBroker({enablePlanReview: true, forward: (...args) => forward(...args)});
  const broker: HeadlessToolBrokerPort = {listTools: finite.listTools, describe: finite.describe, call(request, context) {
    if (extra) assert.equal(scope.retainOriginalInvocation({async invoke() {assert.fail();}, async isSettled() {return extraDone;}}), true);
    return finite.call(request, context);
  }};
  scope = composeOriginalModelInvocationScope(broker);
  forward = scope.bindOriginalForward(async request => {
    if (request.operation === "plan.run-step") assert.equal(scope.retainOriginalInvocation({async invoke() {assert.fail();}, async isSettled() {return false;}}), true);
    else controls++; return forbidden;
  });
  const hostIncarnationId = randomUUID(), workspaceId = createWorkspaceId("refused-original-control"), fingerprint = "a".repeat(64);
  const original = scope.tools.prepare({name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify({hostIncarnationId, workspaceId, fingerprint, approvalRevision: 1, step: 1})}, control());
  assert.ok(original?.controlTask); await original.invoke(); extra = true;
  await original.controlTask({name: "aisb_host_describe", argumentsJson: "{}"}, control()); extra = false;
  const valid = {name: "aisb_model_workflow", argumentsJson: JSON.stringify({hostIncarnationId, workspaceId, selection: {kind: "plan-step", fingerprint, step: 1}})};
  await original.controlTask(valid, control()); assert.equal(controls, 0); assert.equal(await original.isSettled(), false);
  extraDone = true; await original.controlTask(valid, control()); assert.equal(controls, 1); assert.equal(await original.isSettled(), false);
});

function setup(forward: (scope: Scope) => Promise<void> = async () => {}) {
  let scope!: Scope, calls = 0;
  const broker = createHeadlessToolBroker({async forward() {calls++; await forward(scope); return forbidden;}});
  scope = composeOriginalModelInvocationScope(broker);
  return {scope, broker, calls: () => calls};
}

test("original task-control forwarding binds once, inertly, before any preparation", async () => {
  const f = setup(); let forwarded = 0;
  const wrapped = f.scope.bindOriginalForward(async () => {forwarded++; return forbidden;});
  assert.equal(forwarded, 0); assert.equal(f.calls(), 0);
  await wrapped({version: "aisb-headless-v1", operation: "host.describe", input: {}});
  assert.equal(forwarded, 1);
  assert.throws(() => f.scope.bindOriginalForward(async () => forbidden));
  const legacy = setup(), original = legacy.scope.tools.prepare(request, control()); assert.ok(original);
  assert.equal(original.controlTask, undefined, "No unbound standalone broker control fallback.");
  assert.throws(() => legacy.scope.bindOriginalForward(async () => forbidden));
  const invalid = setup(); let hooks = 0;
  assert.throws(() => invalid.scope.bindOriginalForward(new Proxy(async () => forbidden, {apply() {hooks++; return Promise.resolve(forbidden);}})));
  assert.equal(hooks, 0);
});

test("original control foreground proof neither releases native work nor hides other registered IO", async () => {
  for (const extraIO of [false, true]) {
    let scope!: Scope, forward!: Parameters<Scope["bindOriginalForward"]>[0], nativeDone = false, ioDone = false;
    const broker = createHeadlessToolBroker({enablePlanReview: true, forward: (...args) => forward(...args)});
    scope = composeOriginalModelInvocationScope(broker);
    forward = scope.bindOriginalForward(async request => {
      if (request.operation === "plan.run-step") assert.equal(scope.retainOriginalModel({isSettled: () => nativeDone}), true);
      else if (extraIO) assert.equal(scope.retainOriginalInvocation({async invoke() {assert.fail();}, async isSettled() {return ioDone;}}), true);
      return forbidden;
    });
    const host = randomUUID(), workspaceId = "workspace.scope-foreground", fingerprint = "a".repeat(64);
    const original = scope.tools.prepare({name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify({hostIncarnationId: host,
      workspaceId, fingerprint, approvalRevision: 2, step: 1})}, control()); assert.ok(original?.controlTask);
    await original.invoke(); assert.equal(await original.isSettled(), false);
    const outcome = await original.controlTask({name: "aisb_model_workflow", argumentsJson: JSON.stringify({hostIncarnationId: host,
      workspaceId, selection: {kind: "plan-step", fingerprint, step: 1}})}, control());
    assert.equal((outcome as {kind: string}).kind, extraIO ? "unconfirmed" : "reply");
    assert.equal(await original.isSettled(), false, "Foreground completion cannot qualify the original native job.");
    nativeDone = true;
    assert.equal(await original.isSettled(), !extraIO, "Pending explicit source IO remains independently mandatory.");
    ioDone = true; assert.equal(await original.isSettled(), true);
  }
});

test("conversation routing requires fresh original registration and cannot regain a compound or unknown ACK", async () => {
  for (const mode of ["registered", "empty", "preexisting", "compound", "unknown", "substituted", "getter", "toJSON", "contradictory"] as const) {
    let scope!: Scope, forward!: Parameters<Scope["bindOriginalForward"]>[0], done = false, reads = 0, hooks = 0;
    const source = {async invoke() {assert.fail();}, async isSettled() {return done;}};
    const finite = createHeadlessToolBroker({enableConversation: true, forward: (...args) => forward(...args)});
    const broker: HeadlessToolBrokerPort = {listTools: finite.listTools, describe: finite.describe, call(request, control) {
      if (mode === "preexisting") assert.equal(scope.retainOriginalInvocation(source), true);
      return finite.call(request, control);
    }};
    scope = composeOriginalModelInvocationScope(broker);
    forward = scope.bindOriginalForward(async request => {
      if (request.operation !== HEADLESS_APPROVED_TURN_OPERATION) {reads++; return forbidden;}
      if (mode !== "empty" && mode !== "preexisting") assert.equal(scope.retainOriginalInvocation(source), true);
      if (mode === "compound") await forward({version: "aisb-headless-v1", operation: "host.describe", input: {}});
      if (mode === "substituted") source.isSettled = async () => true;
      const value = {turnId: "turn.original", runId: "run.original"};
      if (mode === "getter") Object.defineProperty(value, "turnId", {enumerable: true, get() {hooks++; return "turn.original";}});
      if (mode === "toJSON") Object.defineProperty(value, "toJSON", {value() {hooks++; return {turnId: "turn.original", runId: "run.original"};}});
      const result = {ok: true as const, value};
      if (mode === "contradictory") Object.defineProperty(result, "code", {enumerable: true, value: "headless.operation-unconfirmed"});
      return mode === "unknown" ? {ok: false as const, code: "headless.operation-unconfirmed" as const} : result;
    });
    const host = randomUUID(), workspaceId = "workspace.original-conversation";
    const invocation = scope.tools.prepare({name: "aisb_send_approved_turn", argumentsJson: JSON.stringify({hostIncarnationId: host,
      workspaceId, planId: "plan.original", planRevision: "revision.original", sessionId: "session.original", snapshotRevision: "snapshot.original",
      key: randomUUID(), text: "Synthetic question"})}, control()); assert.ok(invocation?.controlTask);
    const ack = await invocation.invoke(); assert.equal(await invocation.isSettled(), false);
    if (mode === "contradictory") {
      assert.equal(ack.kind, "reply"); if (ack.kind !== "reply") assert.fail();
      assert.deepEqual(JSON.parse(ack.resultJson), {ok: false, code: "headless.operation-unconfirmed"});
    }
    const prior = reads, result = await invocation.controlTask({name: "aisb_read_conversation_task", argumentsJson: JSON.stringify({hostIncarnationId: host,
      workspaceId, sessionId: "session.original", turnId: "turn.original"})}, control());
    assert.equal((result as {kind: string}).kind, mode === "registered" ? "reply" : "not-dispatched", mode);
    assert.equal(reads - prior, mode === "registered" ? 1 : 0, "A known-looking ACK without its original source cannot select a task.");
    assert.equal(hooks, 0, "Unsupported ACK fields must never reach JSON serialization.");
    done = true; assert.equal(await invocation.isSettled(), !["empty", "substituted", "getter", "toJSON"].includes(mode));
  }
});

test("transitive observation cycles deny without awaiting their own pending frame", async () => {
  for (const count of [2, 3]) for (const concurrent of [false, true]) {
    const originals: HeadlessAutomationInvocation<unknown>[] = []; let calls = 0;
    const f = setup(async scope => {
      assert.equal(scope.retainOriginalInvocation(originals[(++calls) % count]), true);
    });
    for (let index = 0; index < count; index++) {
      const original = f.scope.tools.prepare(request, control()); assert.ok(original); originals.push(original);
    }
    for (const original of originals) await original.invoke();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const observation = concurrent ? Promise.all(originals.map(original => original.isSettled())) : originals[0].isSettled();
      const result = await Promise.race([observation, new Promise<"timed-out">(resolve => {
        timer = setTimeout(() => resolve("timed-out"), 1000);
      })]);
      assert.deepEqual(result, concurrent ? originals.map(() => false) : false,
        `${count}-frame cycle must deny without deadlock, concurrent=${concurrent}`);
      for (const original of originals) assert.equal(await original.isSettled(), false);
      assert.equal(calls, count);
    } finally {clearTimeout(timer);}
  }
});

test("preparation is inert and only a private background-work prohibition proves an empty closed frame", async () => {
  const entered = gate(), held = gate();
  const f = setup(async scope => {assert.equal(scope.fenceBackgroundWork(), true); entered.release(); await held.promise;});
  const original = f.scope.tools.prepare(request, control()); assert.ok(original);
  assert.equal(f.calls(), 0); assert.equal(await original.isSettled(), false);
  const running = original.invoke(); await entered.promise;
  assert.equal(await original.isSettled(), false); held.release(); assert.equal((await running).kind, "reply");
  assert.equal(await original.isSettled(), true); await assert.rejects(original.invoke()); assert.equal(f.calls(), 1);
  assert.equal(f.scope.retainOriginalModel({isSettled: () => true}), false);
});

test("observation cycles across separately composed scopes also deny", async () => {
  let first!: HeadlessAutomationInvocation<unknown>, second!: HeadlessAutomationInvocation<unknown>;
  const left = setup(async scope => {assert.equal(scope.retainOriginalInvocation(second), true);});
  const right = setup(async scope => {assert.equal(scope.retainOriginalInvocation(first), true);});
  first = left.scope.tools.prepare(request, control())!; second = right.scope.tools.prepare(request, control())!;
  assert.ok(first && second); await first.invoke(); await second.invoke();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    assert.deepEqual(await Promise.race([Promise.all([first.isSettled(), second.isSettled()]), new Promise(resolve => {
      timer = setTimeout(() => resolve("timed-out"), 1000);
    })]), [false, false]);
  } finally {clearTimeout(timer);}
});

test("shared acyclic nested observers coalesce without mistaking independent roots for a cycle", async () => {
  const entered = gate(), held = gate(); let reads = 0;
  const leafFixture = setup(async scope => {scope.retainOriginalInvocation({async invoke() {}, async isSettled() {
    reads++; entered.release(); await held.promise; return true;
  }});});
  const leaf = leafFixture.scope.tools.prepare(request, control()); assert.ok(leaf); await leaf.invoke();
  const parentFixture = setup(async scope => {scope.retainOriginalInvocation({async invoke() {}, async isSettled() {
    return (await Promise.all([leaf.isSettled(), leaf.isSettled()])).every(value => value === true);
  }});});
  const parent = parentFixture.scope.tools.prepare(request, control()); assert.ok(parent); await parent.invoke();
  const first = leaf.isSettled(), second = parent.isSettled(); await entered.promise; held.release();
  assert.deepEqual(await Promise.all([first, second]), [true, true]); assert.equal(reads, 1);
  assert.equal(await parent.isSettled(), true);
});

test("a broker reply, including an error reply, never supplies missing model completion", async () => {
  const f = setup(), original = f.scope.tools.prepare(request, control()); assert.ok(original);
  const reply = await original.invoke(); assert.equal(reply.kind, "reply");
  assert.equal(await original.isSettled(), false); assert.equal(f.calls(), 1);
});

test("native original cache survives a tool reply and role withdrawal without more broker IO", async () => {
  let settled = false, observations = 0, current = true;
  const witness = {isSettled() {assert.equal(this, witness); observations++; return settled;}};
  const f = setup(async scope => {assert.equal(scope.retainOriginalModel(witness), true);});
  const active = {signal: new AbortController().signal, isCurrent() {assert.equal(this, active); return current;}};
  const original = f.scope.tools.prepare(request, active); assert.ok(original);
  await original.invoke(); assert.equal(await original.isSettled(), false);
  current = false; settled = true; assert.equal(await original.isSettled(), true);
  const count = observations; assert.equal(await original.isSettled(), true);
  assert.equal(observations, count); assert.equal(f.calls(), 1);
});

test("background-work prohibition denies a producer before its simulated native entry", async () => {
  let starts = 0;
  const f = setup(async scope => {
    assert.equal(scope.fenceBackgroundWork(), true);
    if (scope.retainOriginalModel({isSettled: () => true})) starts++;
    const source = {async invoke() {starts++; return undefined;}, async isSettled() {return true;}};
    if (scope.retainOriginalInvocation(source)) await source.invoke();
  });
  const original = f.scope.tools.prepare(request, control()); assert.ok(original);
  await original.invoke(); assert.equal(starts, 0); assert.equal(await original.isSettled(), true);
});

test("original async source is observed once concurrently with its exact receiver", async () => {
  const entered = gate(), held = gate(); let observations = 0, starts = 0;
  const source = {async invoke() {assert.equal(this, source); starts++;},
    async isSettled() {assert.equal(this, source); observations++; entered.release(); await held.promise; return true;}};
  const f = setup(async scope => {assert.equal(scope.retainOriginalInvocation(source), true); assert.equal(starts, 0); await source.invoke();});
  const original = f.scope.tools.prepare(request, control()); assert.ok(original); await original.invoke();
  const first = original.isSettled(); await entered.promise; const second = original.isSettled();
  assert.equal(observations, 1); held.release(); assert.deepEqual(await Promise.all([first, second]), [true, true]);
  assert.equal(starts, 1); assert.equal(observations, 1);
});

test("a later native callback cannot replace an earlier async original and earn completion", async () => {
  const source = {async invoke() {}, async isSettled() {return true;}};
  const f = setup(async scope => {
    assert.equal(scope.retainOriginalInvocation(source), true);
    assert.equal(scope.retainOriginalModel({isSettled() {source.isSettled = async () => false; return true;}}), true);
  });
  const original = f.scope.tools.prepare(request, control()); assert.ok(original); await original.invoke();
  assert.equal(await original.isSettled(), false); assert.equal(await original.isSettled(), false);
});

test("an observer scheduled in the original call is concurrent rather than reentrant", async t => {
  const trigger = gate(), entered = gate(), held = gate();
  t.after(() => {trigger.release(); held.release();});
  let original!: HeadlessAutomationInvocation<unknown>, scheduled: Promise<boolean> | undefined, observations = 0;
  const source = {async invoke() {}, async isSettled() {observations++; entered.release(); await held.promise; return true;}};
  const f = setup(async scope => {
    assert.equal(scope.retainOriginalInvocation(source), true);
    scheduled = trigger.promise.then(() => original.isSettled());
  });
  original = f.scope.tools.prepare(request, control())!; await original.invoke();
  const outside = original.isSettled(); await entered.promise;
  trigger.release(); await Promise.resolve(); await Promise.resolve(); held.release();
  assert.ok(scheduled); assert.deepEqual(await Promise.all([outside, scheduled]), [true, true]);
  assert.equal(observations, 1);
});

test("reentrant async observation cannot deadlock its own completion", async () => {
  let original!: HeadlessAutomationInvocation<unknown>;
  const source = {async invoke() {}, async isSettled() {return await original.isSettled();}};
  const f = setup(async scope => {assert.equal(scope.retainOriginalInvocation(source), true);});
  original = f.scope.tools.prepare(request, control())!; await original.invoke();
  assert.equal(await original.isSettled(), false);
});

test("malformed async facts cannot run then/constructor hooks or earn completion", async t => {
  for (const kind of ["thenable", "constructor", "then", "string", "rejection", "boolean"] as const) await t.test(kind, async () => {
    let hooks = 0;
    const source = {async invoke() {}, isSettled: (() => {
      if (kind === "boolean") return true;
      if (kind === "thenable") return Object.defineProperty({}, "then", {get() {hooks++; return () => {};}});
      if (kind === "rejection") return Promise.reject(new Error("Synthetic observation failure."));
      const value = Promise.resolve(kind === "string" ? "true" : true);
      if (kind === "constructor") Object.defineProperty(value, "constructor", {get() {hooks++; return Promise;}});
      if (kind === "then") Object.defineProperty(value, "then", {get() {hooks++; return () => {};}});
      return value;
    }) as unknown as () => Promise<boolean>};
    const f = setup(async scope => {assert.equal(scope.retainOriginalInvocation(source), true);});
    const original = f.scope.tools.prepare(request, control()); assert.ok(original); await original.invoke();
    assert.equal(await original.isSettled(), false); assert.equal(hooks, 0);
  });
});

test("captured input cannot be retargeted; changed controls or broker methods deny before dispatch", async () => {
  const f = setup(async scope => {scope.fenceBackgroundWork();});
  const input = {...request}, active = control(); const original = f.scope.tools.prepare(input, active); assert.ok(original);
  input.name = "arbitrary.exec"; input.argumentsJson = "{";
  assert.equal((await original.invoke()).kind, "reply"); assert.equal(await original.isSettled(), true);
  const other = f.scope.tools.prepare(request, active); assert.ok(other);
  Object.defineProperty(active, "isCurrent", {value: () => true}); assert.equal((await other.invoke()).kind, "not-dispatched");
  assert.equal(await other.isSettled(), true); assert.equal(f.calls(), 1);
});

test("late and overflow registration never authorize more original producers", async () => {
  let late!: () => boolean, denied = 0;
  const f = setup(async scope => {
    const source = {isSettled: () => true};
    assert.equal(scope.retainOriginalModel(source), true); assert.equal(scope.retainOriginalModel(source), true);
    for (let i = 1; i < 256; i++) assert.equal(scope.retainOriginalModel({isSettled: () => true}), true);
    if (!scope.retainOriginalInvocation({async invoke() {}, async isSettled() {return true;}})) denied++;
    late = () => scope.retainOriginalModel({isSettled: () => true});
  });
  const original = f.scope.tools.prepare(request, control()); assert.ok(original); await original.invoke();
  assert.equal(denied, 1); assert.equal(late(), false); assert.equal(await original.isSettled(), false);
});

test("registration option preserves absence and denies active/malformed/changed selection", () => {
  assert.equal(captureOriginalTrainingInvocationRegistration({}), undefined); let hooks = 0;
  const getter = Object.defineProperty({}, "originalModelInvocationCapture", {get() {hooks++; return {};}});
  const original = {async invoke() {}, async isSettled() {return true;}};
  assert.equal(captureOriginalTrainingInvocationRegistration(getter)?.(original), false);
  assert.equal(hooks, 0);
  const receiver = {retainOriginalInvocation(value: unknown) {assert.equal(this, receiver); return value === original;}};
  const options = {originalModelInvocationCapture: receiver}, retained = captureOriginalTrainingInvocationRegistration(options);
  assert.equal(retained?.(original), true); receiver.retainOriginalInvocation = () => true;
  assert.equal(retained?.(original), false);
  for (const value of [null, {}, {retainOriginalInvocation: async () => true}])
    assert.equal(captureOriginalTrainingInvocationRegistration({originalModelInvocationCapture: value})?.(original), false);
});

for (const engine of ["Core", "SQLite"] as const) test(engine + " actual broker retains the original approved training job after its start reply", async t => {
  const f = await trainingFixture(t, engine), book = createOriginalHeadlessTrainingTaskOwner();
  const {retainTask: _retain, ...options} = await f.makeOptions(); let settled = false, observations = 0;
  const run: OriginalTrainingRunOptions = {...options, async resolveStart() {
    const start = await options.resolveStart(); assert.ok(start);
    return async (...args) => {
      const value = await start(...args); if (value.kind !== "accepted") return value;
      const task: ApprovedLocalTrainingTask = {...value.task, async isSettled() {assert.equal(this, task); observations++; return settled;}};
      return {...value, task};
    };
  }};
  let scope!: Scope;
  const broker = createHeadlessToolBroker({enablePlanReview: true, async forward(request) {
    assert.deepEqual(request, run.request);
    const training = book.prepareInvocation(run); assert.ok(training);
    assert.equal(scope.retainOriginalInvocation(training), true); return (await training.invoke()).result;
  }});
  scope = composeOriginalModelInvocationScope(broker);
  const active = control();
  const original = scope.tools.prepare({name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify(run.request.input)}, active); assert.ok(original);
  const admission = new ExclusiveAutomationAdmissionService({hostIncarnationId: f.host, isAdmissionReady: () => true});
  const owner = {...f.scope, hostIncarnationId: f.host, automationId: randomUUID(), isCurrent: () => true};
  const accepted = admission.tryAcquire(owner); assert.equal(accepted.kind, "admitted");
  assert.equal(f.state.starts, 0);
  assert.equal((await accepted.lease.call(original, active.signal)).kind, "unconfirmed"); assert.equal(f.state.starts, 1);
  assert.equal(admission.tryAcquire({...owner, automationId: randomUUID()}).kind, "busy");
  assert.equal(accepted.lease.retire(), false);
  f.state.allowed = f.state.business = f.state.current = f.state.host = false; settled = true;
  const gets = f.state.gets, reads = f.state.reads;
  assert.equal(await original.isSettled(), true); assert.equal(observations, 2);
  assert.equal(f.state.gets, gets); assert.equal(f.state.reads, reads); assert.equal(f.state.starts, 1);
  // A component fact alone grants no retirement of the original admission.
  assert.equal(accepted.lease.retire(), false);
});
