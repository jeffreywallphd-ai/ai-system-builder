import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import test, {type TestContext} from "node:test";
import {imageApplicationFixture, imageExecutionFixture} from "./headless-image-generation-execution.fixture";
import {composeApprovedImageGenerationExecution} from "../headlessImageGenerationExecution";
import {composeApprovedImageTaskControls} from "../headlessImageGenerationTaskControls";
import type {HeadlessAutomationInvocation} from "../../../../application/ports/headless-automation";

async function fixture(t: TestContext, storage: "Core" | "SQLite" = "Core",
  beforeStart?: (app: ReturnType<typeof imageApplicationFixture>) => void) {
  const f = await imageExecutionFixture(t, storage), app = imageApplicationFixture(f), retained: HeadlessAutomationInvocation<unknown>[] = [];
  beforeStart?.(app);
  const originals = {retainOriginalInvocation(original: HeadlessAutomationInvocation<unknown>) {retained.push(original); return true;}};
  const execution = composeApprovedImageGenerationExecution({documents: f.documents, rootDirectory: "/controlled/image-control", now: () => f.state.time, originals,
    async authorize(owner, target) {assert.equal(owner.organizationId, undefined); return f.state.allowed && isDeepStrictEqual(target, f.effect.target);},
    async prepare(_owner, request) {return f.state.source ? request : undefined;}, async getRuntime() {return {generation: app.generation, admission: app.admission};}});
  const start = await execution.runApproved({target: f.effect.target, approvalRevision: 2, step: 1}, {prompt: f.prompt}, () => f.state.current);
  assert.equal(start.kind, "started"); if (start.kind !== "started") throw Error("Synthetic image did not start");
  const state = {current: true, policies: [] as string[], onPolicy: async () => {}, onCurrent: () => {}};
  const options = {documents: f.documents, hostIncarnationId: f.effect.target.hostIncarnationId, originals,
    readRetainedTask: execution.readRetainedTask,
    async authorize(owner: Parameters<typeof f.options.authorize>[0], scope: typeof f.effect.target.scope, action: "read" | "cancel") {
      assert.equal(this, options); assert.equal(owner.organizationId, undefined); assert.equal(owner.runInOwnedTransaction, undefined);
      state.policies.push(action); await state.onPolicy(); return f.state.allowed && isDeepStrictEqual(scope, f.effect.target.scope);
    }};
  const controls = composeApprovedImageTaskControls(options);
  const query = {hostIncarnationId: f.effect.target.hostIncarnationId, workspaceId: f.effect.target.scope.workspaceId, taskId: start.taskId};
  t.after(async () => {controls.closeAdmission(); state.current = false; app.native.terminal = true; await controls.waitForOperations(); await retained[0].isSettled();});
  return {...f, app, retained, execution, options, state, modelState: f.state, controls, query, start,
    run: (action: "read" | "cancel" = "read", actual: unknown = query, scope: unknown = f.effect.target.scope) => controls.run(actual, scope, action, () => {state.onCurrent(); return state.current;})};
}

for (const storage of ["Core", "SQLite"] as const) {
  test(`${storage} current image controls use the same original accepted task and omit private runtime data`, async t => {
    const f = await fixture(t, storage);
    assert.deepEqual(await f.run(), {kind: "status", taskId: f.query.taskId, status: "running"});
    assert.ok(f.state.policies.every(value => value === "read")); assert.equal(f.retained.length, 2);
    assert.equal(await f.retained[1].isSettled(), true); assert.equal(await f.retained[0].isSettled(), false);
    f.app.native.terminal = true;
    assert.deepEqual(await f.run(), {kind: "status", taskId: f.query.taskId, status: "succeeded"});
    assert.equal(f.app.native.submissions, 1); assert.equal(await f.retained[0].isSettled(), true);
  });
  test(`${storage} cancellation replay never repeats native cancellation or proves physical task completion`, async t => {
    const f = await fixture(t, storage); f.app.native.cancelConfirmed = false;
    const cancelled = await f.run("cancel");
    assert.deepEqual(cancelled, {kind: "cancellation", taskId: f.query.taskId, status: "running", cancelled: false, replayed: false, physicalCompletion: "not-proven"});
    assert.equal(f.app.native.cancellations, 1); assert.equal(await f.retained[0].isSettled(), false);
    assert.deepEqual(await f.run("cancel"), {...cancelled, replayed: true}); assert.equal(f.app.native.cancellations, 1);
    f.state.current = false; assert.deepEqual(await f.run("cancel"), {kind: "denied"}); assert.equal(f.app.native.cancellations, 1);
  });
}

test("image task controls reject foreign or malformed scope and cannot adopt metadata after a missing original", async t => {
  const f = await fixture(t); const before = f.app.native.historyReads;
  const changes = [{query: {...f.query, workspaceId: "workspace.foreign"}}, {query: {...f.query, hostIncarnationId: randomUUID()}},
    {query: {...f.query, taskId: randomUUID()}, missing: true}, {query: {...f.query, nativeRequestId: f.start.nativeRequestId}},
    {scope: {...f.effect.target.scope, principalId: "principal.foreign"}}, {scope: {...f.effect.target.scope, registeredClientId: randomUUID()}},
    {scope: {...f.effect.target.scope, organizationId: "organization.foreign"}}];
  for (const item of changes) assert.equal((await f.run("read", item.query ?? f.query, item.scope ?? f.effect.target.scope)).kind, item.missing ? "unconfirmed" : "denied");
  const restarted = composeApprovedImageTaskControls({...f.options, readRetainedTask() {return undefined;}});
  assert.deepEqual(await restarted.run(f.query, f.effect.target.scope, "read", () => true), {kind: "unconfirmed"});
  assert.equal(f.app.native.historyReads, before); assert.equal(f.app.native.submissions, 1);
});

test("control permission, deadline and replaced original source refuse before native observation", async t => {
  for (const change of ["permission", "deadline", "reader", "runtime"] as const) {
    const f = await fixture(t); let foreign = 0; const before = f.app.native.historyReads;
    const runtimeRead = f.app.runtime.getTaskStatus;
    if (change === "permission") f.modelState.allowed = false;
    if (change === "deadline") f.state.onPolicy = async () => {f.state.current = false;};
    if (change === "reader") f.options.readRetainedTask = () => {foreign++; return undefined;};
    if (change === "runtime") f.app.runtime.getTaskStatus = async () => {foreign++; throw Error("Foreign runtime");};
    const result = await f.run(); assert.ok(result.kind === "denied" || result.kind === "unconfirmed", change);
    assert.equal(f.app.native.historyReads, before); assert.equal(foreign, 0, change);
    f.app.runtime.getTaskStatus = runtimeRead;
  }
});

test("busy readers cannot clear another control's ownership while its original native read is pending", async t => {
  const f = await fixture(t); let release!: () => void, entered!: () => void;
  const begun = new Promise<void>(resolve => {entered = resolve;});
  f.app.native.onHistory = () => {entered(); return new Promise<void>(resolve => {release = resolve;});};
  const pending = f.run(); await begun;
  assert.deepEqual(await f.run(), {kind: "busy"}); assert.deepEqual(await f.run("cancel"), {kind: "busy"});
  assert.equal(await f.retained[1].isSettled(), false); f.app.native.onHistory = async () => {}; release();
  assert.equal((await pending).kind, "status"); assert.equal(await f.retained[1].isSettled(), true);
  assert.equal((await f.run()).kind, "status"); assert.equal(f.app.native.cancellations, 0);
});

test("withdrawal after registration closes its original unused control frame without native IO", async t => {
  const f = await fixture(t); const before = f.app.native.historyReads;
  const originals = {retainOriginalInvocation(original: HeadlessAutomationInvocation<unknown>) {f.retained.push(original); f.state.current = false; return true;}};
  const controls = composeApprovedImageTaskControls({...f.options, originals,
    authorize: (...args) => f.options.authorize(...args)});
  assert.deepEqual(await controls.run(f.query, f.effect.target.scope, "read", () => f.state.current), {kind: "unconfirmed"});
  assert.equal(await f.retained[1].isSettled(), true); assert.equal(f.app.native.historyReads, before);
  assert.equal(await f.retained[0].isSettled(), false);
});

test("unknown original control IO remains retained, and uncertain cancellation cannot be invoked again", async t => {
  const f = await fixture(t, "Core", app => {app.runtime.cancelTask = (() => ({then() {assert.fail("No unknown return hooks");}})) as unknown as typeof app.runtime.cancelTask;});
  assert.deepEqual(await f.run("cancel"), {kind: "unconfirmed"}); assert.equal(f.retained.length, 2);
  assert.equal(await f.retained[1].isSettled(), false);
  assert.deepEqual(await f.run("cancel"), {kind: "unconfirmed"}); assert.equal(f.retained.length, 2);
  assert.equal(f.app.native.cancellations, 0); assert.equal(await f.retained[0].isSettled(), false);
});

test("fresh task authority can observe the original task after its start caller withdraws", async t => {
  const f = await fixture(t); f.modelState.current = false;
  assert.deepEqual(await f.run(), {kind: "status", taskId: f.query.taskId, status: "running"});
  assert.equal(f.app.native.submissions, 1); assert.equal(await f.retained[0].isSettled(), false);
  f.modelState.allowed = false; assert.deepEqual(await f.run(), {kind: "denied"});
});

test("withdrawal during the last original IO-closure observation withholds control publication", async t => {
  const f = await fixture(t), slot = f.execution.readRetainedTask(f.query.taskId); assert.ok(slot);
  const original = Object.freeze({...slot.original, prepareObservation(...args: Parameters<typeof slot.original.prepareObservation>) {
    const observation = slot.original.prepareObservation(...args); if (!observation) return;
    return Object.freeze({invoke: () => observation.invoke(), async isSettled() {f.state.current = false; return observation.isSettled();}});
  }});
  const row = Object.freeze({...slot, original});
  const controls = composeApprovedImageTaskControls({...f.options, readRetainedTask: () => row,
    authorize: (...args) => f.options.authorize(...args)});
  assert.deepEqual(await controls.run(f.query, f.effect.target.scope, "read", () => f.state.current), {kind: "denied"});
  assert.equal(await f.retained[1].isSettled(), true); assert.equal(await f.retained[0].isSettled(), false);
});

test("original control queries and live-source replies reject active data without executing hooks", async t => {
  const f = await fixture(t); let hooks = 0; const before = f.app.native.historyReads;
  const query = {...f.query}; Object.defineProperty(query, "taskId", {enumerable: true, get() {hooks++; throw Error("No accessor");}});
  const traps = {getPrototypeOf() {hooks++; throw Error("No proxy");}, ownKeys() {hooks++; throw Error("No proxy");}};
  for (const raw of [query, new Proxy(f.query, traps)]) assert.deepEqual(await f.run("read", raw), {kind: "denied"});
  for (const kind of ["proxy", "promise", "thenable"] as const) {
    let raw: unknown = new Proxy({}, traps);
    if (kind === "promise") raw = Promise.reject(Error("Controlled unknown reader"));
    if (kind === "thenable") raw = {then() {hooks++;}};
    const controls = composeApprovedImageTaskControls({...f.options, readRetainedTask: (() => raw) as typeof f.options.readRetainedTask,
      authorize: (...args) => f.options.authorize(...args)});
    assert.deepEqual(await controls.run(f.query, f.effect.target.scope, "read", () => true), {kind: "unconfirmed"});
  }
  assert.equal(hooks, 0); assert.equal(f.app.native.historyReads, before); assert.equal(f.app.native.submissions, 1);
});

test("source callback shutdown drains the already published control frame without native IO", async t => {
  const f = await fixture(t); let draining: Promise<void> | undefined;
  const before = f.app.native.historyReads;
  const result = await f.controls.run(f.query, f.effect.target.scope, "read", () => {
    f.controls.closeAdmission(); draining = f.controls.waitForOperations(); return true;
  });
  assert.deepEqual(result, {kind: "denied"}); assert.ok(draining); await draining;
  assert.equal(f.app.native.historyReads, before);
});

test("the final fresh-current callback cannot replace the original runtime or authority before actual image IO", async t => {
  for (const target of ["read", "cancel", "authority"] as const) {
    async function run(replaceAt = Infinity) {
      let checks = 0, entries = 0, ioAt = 0, foreign = 0;
      const action = target === "cancel" ? "cancel" : "read", method = action === "read" ? "getTaskStatus" : "cancelTask";
      const f = await fixture(t, "Core", app => {
        const actual = app.runtime[method];
        (app.runtime as unknown as Record<string, unknown>)[method] = async (id: string) => {
          entries++; ioAt = checks; return Reflect.apply(actual, app.runtime, [id]);
        };
      });
      const actual = f.app.runtime[method], owned = f.app.authority.assertOwned;
      f.state.onCurrent = () => {
        if (++checks !== replaceAt) return;
        if (target === "authority") f.app.authority.assertOwned = async () => {foreign++;};
        else (f.app.runtime as unknown as Record<string, unknown>)[method] = async () => {foreign++; throw Error("Foreign IO");};
      };
      const result = await f.run(action);
      const proof = {kind: result.kind, checks, entries, ioAt, foreign};
      (f.app.runtime as unknown as Record<string, unknown>)[method] = actual; f.app.authority.assertOwned = owned; f.state.onCurrent = () => {};
      return proof;
    }
    const baseline = await run(); assert.equal(baseline.kind, target === "cancel" ? "cancellation" : "status");
    assert.equal(baseline.entries, 1); assert.ok(baseline.ioAt > 0);
    const changed = await run(baseline.ioAt);
    assert.equal(changed.kind, "unconfirmed", target); assert.equal(changed.entries, 0, target); assert.equal(changed.foreign, 0, target);
    assert.ok(changed.checks >= baseline.ioAt);
  }
});
