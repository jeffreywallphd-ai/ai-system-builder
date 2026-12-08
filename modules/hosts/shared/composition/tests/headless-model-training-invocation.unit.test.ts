import assert from "node:assert/strict";
import test, {type TestContext} from "node:test";
import type {ApprovedLocalTrainingTask} from "../../../../application/ports/model";
import {createOriginalHeadlessTrainingTaskOwner, type OriginalTrainingRunOptions} from "../headlessModelTrainingTasks";
import {fixture} from "./headless-model-training-fixture";

async function setup(t: TestContext, engine: "Core" | "SQLite" = "Core") {
  const f = await fixture(t, engine), book = createOriginalHeadlessTrainingTaskOwner();
  const {retainTask: _retain, ...source} = await f.makeOptions();
  const state = {settled: false, observations: 0, onObserve: undefined as (() => Promise<void>) | undefined,
    transform: undefined as ((task: ApprovedLocalTrainingTask) => ApprovedLocalTrainingTask) | undefined};
  const options: OriginalTrainingRunOptions = {...source, async resolveStart() {
    const start = await source.resolveStart(); if (!start) return;
    return async (...args) => {
      const accepted = await start(...args); if (accepted.kind !== "accepted") return accepted;
      const original = accepted.task;
      const task: ApprovedLocalTrainingTask = {...original, async isSettled() {
        assert.equal(this, task); state.observations++; await state.onObserve?.(); return state.settled;
      }};
      return {...accepted, task: state.transform ? state.transform(task) : task};
    };
  }};
  const invocation = book.prepareInvocation(options); assert.ok(invocation);
  return {f, book, options, source, state, invocation};
}

for (const engine of ["Core", "SQLite"] as const) {
  test(engine + " original invocation is inert and outlives the training start reply", async t => {
    const {f, state, invocation} = await setup(t, engine);
    assert.equal(f.state.starts, 0); assert.equal(f.state.resolves, 0); assert.equal(state.observations, 0);
    assert.equal(await invocation.isSettled(), false); assert.equal(state.observations, 0);
    const result = await invocation.invoke(); assert.equal(result.result.ok, true); assert.equal(f.state.starts, 1);
    assert.equal(await invocation.isSettled(), false); assert.equal(state.observations, 1);
    state.settled = true; assert.equal(await invocation.isSettled(), true);
    const observed = state.observations; assert.equal(await invocation.isSettled(), true); assert.equal(state.observations, observed);
    await assert.rejects(invocation.invoke()); assert.equal(f.state.starts, 1);
  });

  test(engine + " invocation does not settle from a terminal row or a cancellation ACK", async t => {
    for (const mode of ["terminal", "cancel"] as const) await t.test(mode, async t => {
      const {f, book, state, invocation} = await setup(t, engine); const result = await invocation.invoke(); assert.ok(result.result.ok);
      const reference = result.result.value.reference; assert.ok("taskId" in reference);
      const request = {version: f.request.version, operation: "models.training-task", input: {
        hostIncarnationId: f.host, workspaceId: f.scope.workspaceId, selection: {kind: "task", taskId: reference.taskId}}};
      const query = {documents: f.root, hostIncarnationId: f.host, scope: f.scope, isCurrent: () => true, authorize: async () => true, request};
      if (mode === "terminal") {f.state.status = "failed"; assert.equal((await book.read(query)).ok, true);}
      else {assert.equal((await book.cancel({...query, request: {...request, operation: "models.cancel-training"}})).ok, true);
        assert.equal(f.state.cancels, 1);}
      assert.equal(await invocation.isSettled(), false); assert.equal(state.observations, 1);
    });
  });

  test(engine + " physical observation survives business withdrawal without policy or result access", async t => {
    const {f, state, invocation} = await setup(t, engine); assert.ok((await invocation.invoke()).result.ok);
    f.state.allowed = f.state.business = f.state.current = f.state.host = false;
    f.state.onPolicy = async () => {assert.fail("No renewed business policy for an original physical fact.");};
    const before = {gets: f.state.gets, resolves: f.state.resolves, model: f.state.modelReads, dataset: f.state.datasetReads,
      reads: f.state.reads, cancels: f.state.cancels};
    state.settled = true; assert.equal(await invocation.isSettled(), true);
    assert.deepEqual({gets: f.state.gets, resolves: f.state.resolves, model: f.state.modelReads, dataset: f.state.datasetReads,
      reads: f.state.reads, cancels: f.state.cancels}, before);
  });

  test(engine + " exact original same-lineage replay binds the retained task without another training run", async t => {
    const {f, book, options, state, invocation} = await setup(t, engine); assert.ok((await invocation.invoke()).result.ok);
    const replay = book.prepareInvocation(options); assert.ok(replay); const result = await replay.invoke(); assert.ok(result.result.ok);
    assert.equal(result.result.value.kind, "replayed"); assert.equal(f.state.starts, 1);
    assert.equal(await replay.isSettled(), false); state.settled = true; assert.equal(await replay.isSettled(), true);
  });

  test(engine + " saved metadata without original in-memory custody grants no settlement", async t => {
    const {f, options, state, invocation} = await setup(t, engine); assert.ok((await invocation.invoke()).result.ok);
    state.settled = true;
    const otherBook = createOriginalHeadlessTrainingTaskOwner(), historical = otherBook.prepareInvocation(options); assert.ok(historical);
    assert.ok((await historical.invoke()).result.ok); assert.equal(await historical.isSettled(), false);
    assert.equal(f.state.starts, 1); assert.equal(state.observations, 0);
  });
}

test("an invocation and its original observation frames remain pending until their own exits", async t => {
  const {f, state, invocation} = await setup(t), starting = f.gate(); f.state.onStart = starting.wait;
  const run = f.track(invocation.invoke()); await starting.started;
  assert.equal(await invocation.isSettled(), false); assert.equal(state.observations, 0);
  starting.release(); assert.ok((await run).result.ok);
  const observing = f.gate(); state.onObserve = observing.wait; state.settled = true;
  const first = f.track(invocation.isSettled()); await observing.started;
  const second = f.track(invocation.isSettled()); assert.equal(state.observations, 1);
  observing.release(); assert.equal(await first, true); assert.equal(await second, true); assert.equal(state.observations, 1);
});

test("passive request snapshot cannot switch plan input after preparation", async t => {
  const {f, book, source} = await setup(t); const input = {...source, request: {...source.request, input: {...source.request.input}}};
  const invocation = book.prepareInvocation(input); assert.ok(invocation);
  input.request.input.fingerprint = "f".repeat(64);
  assert.ok((await invocation.invoke()).result.ok); assert.equal(f.state.starts, 1);
});

test("changed prepared metadata or method is refused before runner entry", async t => {
  for (const change of ["metadata", "method"] as const) await t.test(change, async t => {
    const {f, book, source} = await setup(t); const prepared = {...source.prepared};
    const invocation = book.prepareInvocation({...source, prepared}); assert.ok(invocation);
    if (change === "metadata") prepared.expiresAt += 1;
    else prepared.inspect = async () => {assert.fail("Do not call a replaced preparation method.");};
    const result = await invocation.invoke(); assert.equal(result.result.ok, false); assert.equal(f.state.starts, 0);
    assert.equal(await invocation.isSettled(), false); await assert.rejects(invocation.invoke());
  });
});

test("only locally fenced never-entered training can prove unused work", async t => {
  const {f, book, source} = await setup(t);
  const invocation = book.prepareInvocation({...source, resolveStart: async () => undefined}); assert.ok(invocation);
  assert.equal((await invocation.invoke()).result.ok, false); assert.equal(f.state.starts, 0);
  assert.equal(await invocation.isSettled(), true);
});

test("a not-started ledger after possible original entry does not supply a physical witness", async t => {
  const {f, book, source} = await setup(t);
  const invocation = book.prepareInvocation({...source, resolveStart: async () => async () => ({kind: "unavailable"})}); assert.ok(invocation);
  assert.equal((await invocation.invoke()).result.ok, false); assert.equal(f.state.starts, 0);
  assert.equal(await invocation.isSettled(), false);
});

test("lost accepted reply retains original uncertainty without generic discovery or repeating training", async t => {
  const {f, book, source} = await setup(t);
  const invocation = book.prepareInvocation({...source, resolveStart: async () => {
    const start = await source.resolveStart(); assert.ok(start);
    return async (...args) => {await start(...args); throw new Error("Synthetic lost original reply.");};
  }}); assert.ok(invocation);
  assert.equal((await invocation.invoke()).result.ok, false); assert.equal(f.state.starts, 1);
  assert.equal(await invocation.isSettled(), false); await assert.rejects(invocation.invoke()); assert.equal(f.state.starts, 1);
});

test("missing, malformed and failed original completion methods never become a positive fact", async t => {
  for (const kind of ["missing", "scalar", "thenable", "truthy", "rejected", "own-then", "constructor"] as const)
    await t.test(kind, async t => {
      const {state, invocation} = await setup(t); let hooks = 0;
      state.transform = task => {
        const {isSettled: _settle, ...rest} = task;
        if (kind === "missing") return rest;
        const bad = () => {
          if (kind === "scalar") return true;
          if (kind === "thenable") return {get then() {hooks++; throw new Error("Do not execute a thenable.");}};
          if (kind === "truthy") return Promise.resolve("true");
          if (kind === "rejected") return Promise.reject(new Error("Synthetic original failure."));
          const promise = Promise.resolve(true);
          Object.defineProperty(promise, kind === "own-then" ? "then" : "constructor", {get() {hooks++; throw new Error("Do not execute promise hooks.");}});
          return promise;
        };
        return {...rest, isSettled: bad as unknown as NonNullable<ApprovedLocalTrainingTask["isSettled"]>};
      };
      assert.ok((await invocation.invoke()).result.ok);
      assert.equal(await invocation.isSettled(), false); state.settled = true; assert.equal(await invocation.isSettled(), false);
      assert.equal(hooks, 0);
    });
});

test("active run options and nested request values are refused without invoking their hooks", async t => {
  const {book, source, f} = await setup(t); let hooks = 0;
  const active = {...source, get resolveStart(): OriginalTrainingRunOptions["resolveStart"] {hooks++; throw new Error("Do not execute.");}};
  assert.equal(book.prepareInvocation(active), undefined);
  const nested = new Proxy({}, {getPrototypeOf() {hooks++; throw new Error("Do not reflect.");}});
  assert.equal(book.prepareInvocation({...source, request: {...source.request, input: nested} as never}), undefined);
  assert.equal(hooks, 0); assert.equal(f.state.starts, 0);
});
