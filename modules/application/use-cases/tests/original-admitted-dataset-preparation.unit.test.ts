import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {readdir} from "node:fs/promises";
import test from "node:test";
import {originalAdmittedDatasetFixture, deferredDataset} from "./fixtures/original-admitted-dataset.fixture";

test("original provided-row preparation is inert, detached and one-use; Start is not completion", async t => {
  const f = await originalAdmittedDatasetFixture(t), command = f.command();
  const invocation = f.useCase.prepareOriginalAdmittedLocalProvidedDatasetInvocation(command, f.context, f.admission); assert.ok(invocation);
  assert.deepEqual(Object.keys(invocation).sort(), ["invoke", "isSettled"]); assert.ok(Object.isFrozen(invocation));
  assert.equal(await invocation.isSettled(), false); assert.equal(await invocation.isSettled(), false);
  assert.equal(Object.values(f.calls).reduce((a,b) => a+b, 0), 0); assert.deepEqual(await readdir(f.directory), []);
  (command.sourceArtifactIds as string[])[0] = "changed-after-preparation";
  const result = await invocation.invoke(); f.reconciler.stopObservation(); assert.equal(result.ok, true);
  assert.equal(f.calls.start, 1); assert.equal(f.calls.issue, 1); assert.equal(await invocation.isSettled(), false);
  await assert.rejects(invocation.invoke()); assert.equal(f.calls.start, 1);
  await f.finish(); assert.equal(await invocation.isSettled(), true);
  const before = {...f.calls}; f.state.allowed = false;
  assert.equal(await invocation.isSettled(), true); assert.deepEqual(f.calls, before, "Observation is cache-only after access withdrawal.");
});

test("admitted Dataset status uses only its exact original task and current owner", async t => {
  const f = await originalAdmittedDatasetFixture(t);
  const original = f.useCase.prepareOriginalAdmittedLocalProvidedDatasetInvocation(f.command(), f.context, f.admission); assert.ok(original);
  assert.equal((await original.invoke()).ok, true); f.reconciler.stopObservation();
  const read = () => f.useCase.readAdmittedLocalDatasetStatus(f.admission.taskId, f.context);
  assert.deepEqual(await read(), {taskId: f.admission.taskId, state: "running"}); assert.equal(f.calls.read, 1);
  assert.equal(await f.useCase.readAdmittedLocalDatasetStatus(f.admission.taskId, {...f.context, principalId: "other.operator"}), undefined);
  assert.equal(f.calls.read, 1); assert.equal(await original.isSettled(), false);
  await f.finish(); assert.deepEqual(await read(), {taskId: f.admission.taskId, state: "failed"});
  const reads = f.calls.read; f.state.allowed = false;
  assert.equal(await read(), undefined, "Cached terminal data cannot bypass current original permission.");
  assert.equal(f.calls.read, reads); assert.equal(await original.isSettled(), true);
});

test("admitted Dataset status retains original read IO and suppresses withdrawn data", async t => {
  const f = await originalAdmittedDatasetFixture(t);
  const original = f.useCase.prepareOriginalAdmittedLocalProvidedDatasetInvocation(f.command(), f.context, f.admission); assert.ok(original);
  assert.equal((await original.invoke()).ok, true); f.reconciler.stopObservation();
  f.state.readWait = deferredDataset();
  const pending = f.useCase.readAdmittedLocalDatasetStatus(f.admission.taskId, f.context);
  void pending.catch(() => {});
  try {
    for (let n = 0; n < 100 && !f.calls.read; n++) await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(f.calls.read, 1); f.state.physical = true; f.state.terminal = true;
    const reconciliation = f.reconciler.reconcileNow();
    await new Promise<void>(resolve => setImmediate(resolve)); assert.equal(await original.isSettled(), false);
    f.state.allowed = false; f.state.readWait.release();
    assert.equal(await pending, undefined); await reconciliation; await f.reconciler.reconcileNow();
    assert.equal(await original.isSettled(), false, "Business withdrawal does not grant staging cleanup.");
    await f.reconciler.settleAfterRuntimeStop(["python"]);
    assert.equal(await original.isSettled(), true);
  } finally {f.state.readWait.release(); await pending;}
});

test("ordinary admitted Dataset status preserves its existing legacy runtime path", async t => {
  const f = await originalAdmittedDatasetFixture(t, {allowLegacy: true});
  const admission = {...f.admission, isCurrent: () => f.admission.isCurrent(),
    stillAllowed: () => f.admission.stillAllowed(), issue: () => f.admission.issue()};
  const started = await f.useCase.startAdmittedLocalProvidedDataset(f.command(), f.context, admission);
  assert.equal(started.ok, true, JSON.stringify(started));
  f.reconciler.stopObservation();
  assert.deepEqual(await f.useCase.readAdmittedLocalDatasetStatus(f.admission.taskId, f.context), {taskId: f.admission.taskId, state: "running"});
  assert.equal(f.calls.prepare, 0); assert.equal(f.calls.read, 1); await f.finish();
});

test("original provided-row validation refuses generation, missing original support and passive input hooks before effects", async t => {
  const f = await originalAdmittedDatasetFixture(t); let hooks = 0;
  const generated = f.command(); generated.recipe!.task = {...generated.recipe!.task!, textInputMode: "generate"};
  assert.equal(f.useCase.prepareOriginalAdmittedLocalProvidedDatasetInvocation(generated, f.context, f.admission), undefined);
  const active = {get taskId() {hooks++; throw new Error("No getter.");}};
  assert.equal(f.useCase.prepareOriginalAdmittedLocalProvidedDatasetInvocation(f.command(), f.context, active as never), undefined);
  f.registry.prepareDatasetTask = undefined;
  assert.equal(f.useCase.prepareOriginalAdmittedLocalProvidedDatasetInvocation(f.command(), f.context, f.admission), undefined);
  assert.equal(hooks, 0); assert.equal(Object.values(f.calls).reduce((a,b) => a+b, 0), 0);
});

for (const reason of ["corrupt-source", "denied-issue"] as const)
test(`original provided-row ${reason} proves only its own pre-native refusal after cleanup`, async t => {
  const f = await originalAdmittedDatasetFixture(t);
  if (reason === "corrupt-source") f.state.corrupt = true; else f.state.issue = "denied";
  const invocation = f.useCase.prepareOriginalAdmittedLocalProvidedDatasetInvocation(f.command(), f.context, f.admission); assert.ok(invocation);
  assert.equal((await invocation.invoke()).ok, false); f.reconciler.stopObservation();
  assert.equal(f.calls.prepare + f.calls.start, 0); assert.equal(await invocation.isSettled(), true);
  assert.deepEqual(await readdir(f.directory), []);
});

test("original provided-row unknown issuance never becomes physical completion or a retry", async t => {
  const f = await originalAdmittedDatasetFixture(t); f.state.issue = "unconfirmed";
  const invocation = f.useCase.prepareOriginalAdmittedLocalProvidedDatasetInvocation(f.command(), f.context, f.admission); assert.ok(invocation);
  assert.equal((await invocation.invoke()).ok, false); f.reconciler.stopObservation(); assert.equal(await invocation.isSettled(), false);
  assert.equal(f.calls.start + f.calls.prepare, 0); await assert.rejects(invocation.invoke());
  await f.reconciler.settleAfterRuntimeStop(["python"]); assert.equal(await invocation.isSettled(), false);
});

test("original provided-row foreground Start stays held even when native physical completion is known", async t => {
  const f = await originalAdmittedDatasetFixture(t); f.state.startWait = deferredDataset();
  const invocation = f.useCase.prepareOriginalAdmittedLocalProvidedDatasetInvocation(f.command(), f.context, f.admission); assert.ok(invocation);
  const running = invocation.invoke();
  for (let n=0;n<100 && !f.calls.start;n++) await new Promise(resolve => setTimeout(resolve, 2));
  assert.equal(f.calls.start, 1); f.state.physical = true; assert.equal(await invocation.isSettled(), false);
  f.state.startWait.release(); assert.equal((await running).ok, true); f.reconciler.stopObservation();
  await f.finish(); assert.equal(await invocation.isSettled(), true);
});

test("original provided-row accepted work keeps cached lifetime after business withdrawal", async t => {
  const f = await originalAdmittedDatasetFixture(t); f.state.withdrawOnStart = true;
  const invocation = f.useCase.prepareOriginalAdmittedLocalProvidedDatasetInvocation(f.command(), f.context, f.admission); assert.ok(invocation);
  await invocation.invoke(); f.reconciler.stopObservation(); assert.equal(f.calls.start, 1);
  assert.equal(await invocation.isSettled(), false); f.state.physical = true;
  await f.reconciler.settleAfterRuntimeStop(["python"]);
  assert.equal(await invocation.isSettled(), true, "Trusted original shutdown cleanup needs no restored business permission.");
});

test("a second provided-row capability cannot adopt the first original task by admission identity", async t => {
  const f = await originalAdmittedDatasetFixture(t);
  const first = f.useCase.prepareOriginalAdmittedLocalProvidedDatasetInvocation(f.command(), f.context, f.admission);
  const second = f.useCase.prepareOriginalAdmittedLocalProvidedDatasetInvocation(f.command(), f.context, f.admission); assert.ok(first && second);
  assert.equal((await first.invoke()).ok, true); f.reconciler.stopObservation();
  assert.equal((await second.invoke()).ok, false); assert.equal(f.calls.start, 1); assert.equal(await second.isSettled(), false);
  await f.finish(); assert.equal(await first.isSettled(), true); assert.equal(await second.isSettled(), false);
});

for (const control of ["read", "cancel"] as const)
test(`original provided-row held ${control} prevents settlement even after a physical fact`, async t => {
  const f = await originalAdmittedDatasetFixture(t);
  const invocation = f.useCase.prepareOriginalAdmittedLocalProvidedDatasetInvocation(f.command(), f.context, f.admission); assert.ok(invocation);
  assert.equal((await invocation.invoke()).ok, true); f.reconciler.stopObservation();
  const wait = deferredDataset();
  if (control === "read") f.state.readWait = wait; else f.state.cancelWait = wait;
  const operation = control === "read" ? f.useCase.readPrepareTrainingDataset(f.admission.taskId, f.context)
    : f.useCase.cancelPrepareTrainingDataset(f.admission.taskId, f.context);
  for (let n=0;n<100 && !f.calls[control];n++) await new Promise(resolve => setTimeout(resolve, 2));
  assert.equal(f.calls[control], 1); f.state.physical = true; f.state.terminal = true;
  const reconciliation = f.reconciler.reconcileNow();
  await new Promise<void>(resolve => setImmediate(resolve)); assert.equal(await invocation.isSettled(), false);
  wait.release(); await operation; await reconciliation;
  assert.equal(await invocation.isSettled(), true);
});

test("original provided-row unsupported issue Promise never runs caller hooks or grants completion", async t => {
  const f = await originalAdmittedDatasetFixture(t); let hooks = 0;
  const pending = Promise.resolve("issued" as const);
  Object.defineProperty(pending, "constructor", {get() {hooks++; throw new Error("No constructor hook.");}});
  Object.defineProperty(f.admission, "issue", {value: () => pending, enumerable: true, configurable: true});
  const invocation = f.useCase.prepareOriginalAdmittedLocalProvidedDatasetInvocation(f.command(), f.context, f.admission); assert.ok(invocation);
  assert.equal((await invocation.invoke()).ok, false); f.reconciler.stopObservation();
  assert.equal(hooks, 0); assert.equal(f.calls.start + f.calls.prepare, 0); assert.equal(await invocation.isSettled(), false);
});

test("original provided-row changed runtime preparation refuses before source or ordinary fallback", async t => {
  const f = await originalAdmittedDatasetFixture(t);
  const invocation = f.useCase.prepareOriginalAdmittedLocalProvidedDatasetInvocation(f.command(), f.context, f.admission); assert.ok(invocation);
  f.registry.prepareDatasetTask = async () => {assert.fail("No changed preparation.");};
  await assert.rejects(invocation.invoke()); assert.equal(f.calls.bytes + f.calls.prepare + f.calls.start, 0);
});

test("original provided Dataset proven lost-ACK retirements restore finite pending capacity", async t => {
  const f = await originalAdmittedDatasetFixture(t, {externalAdmission: true});
  const prepare = f.registry.prepareDatasetTask!; let loseAcknowledgement = true;
  f.registry.prepareDatasetTask = async function(request, admission) {
    const original = await Reflect.apply(prepare, this, [request, admission]); assert.ok(original);
    return Object.freeze({async start() {
      const accepted = await original.start();
      if (loseAcknowledgement) throw new Error("Synthetic lost original Start acknowledgement.");
      return accepted;
    }, read: original.read.bind(original), cancel: original.cancel.bind(original),
      isSettled: original.isSettled.bind(original), refreshSettlement: original.refreshSettlement.bind(original),
      releaseUnused: original.releaseUnused.bind(original)});
  };
  const proof = () => ({...f.admission, taskId: randomUUID(),
    isCurrent: () => f.state.allowed, stillAllowed: async () => f.state.allowed,
    issue: async () => {f.calls.issue++; return "issued" as const;}});
  for (let index = 0; index < 4; index++) {
    f.state.physical = false;
    const invocation = f.useCase.prepareOriginalAdmittedLocalProvidedDatasetInvocation(f.command(), f.context, proof()); assert.ok(invocation);
    assert.equal((await invocation.invoke()).ok, false); f.reconciler.stopObservation();
    assert.equal(f.calls.start, index + 1); assert.equal(await invocation.isSettled(), false);
    f.state.physical = true; await f.reconciler.reconcileNow();
    assert.equal(await invocation.isSettled(), true, "Exact original physical cleanup must complete the previous invocation.");
    assert.equal(f.reconciler.status.pending, 0); assert.deepEqual(await readdir(f.directory), []);
  }
  loseAcknowledgement = false; f.state.physical = false;
  const healthy = f.useCase.prepareOriginalAdmittedLocalProvidedDatasetInvocation(f.command(), f.context, proof()); assert.ok(healthy);
  const before = {...f.calls}, result = await healthy.invoke(); f.reconciler.stopObservation();
  assert.equal(result.ok, true, "Four genuinely retired originals must not leave the four-slot provided admission permanently full.");
  assert.equal(f.calls.start, before.start + 1);
  await f.finish(); assert.equal(await healthy.isSettled(), true);
});

test("unconfirmed original provided tasks retain every admission slot", async t => {
  const f = await originalAdmittedDatasetFixture(t, {externalAdmission: true});
  const prepare = f.registry.prepareDatasetTask!;
  f.registry.prepareDatasetTask = async function(request, admission) {
    const original = await Reflect.apply(prepare, this, [request, admission]); assert.ok(original);
    return Object.freeze({async start() {await original.start(); throw new Error("Synthetic lost ACK.");},
      read: original.read.bind(original), cancel: original.cancel.bind(original),
      isSettled: original.isSettled.bind(original), refreshSettlement: original.refreshSettlement.bind(original),
      releaseUnused: original.releaseUnused.bind(original)});
  };
  const proof = () => ({...f.admission, taskId: randomUUID(), isCurrent: () => true,
    stillAllowed: async () => true, issue: async () => {f.calls.issue++; return "issued" as const;}});
  const originals = [];
  for (let n = 0; n < 4; n++) {
    const invocation = f.useCase.prepareOriginalAdmittedLocalProvidedDatasetInvocation(f.command(), f.context, proof()); assert.ok(invocation);
    originals.push(invocation); assert.equal((await invocation.invoke()).ok, false); f.reconciler.stopObservation();
    await f.reconciler.reconcileNow(); assert.equal(await invocation.isSettled(), false);
  }
  assert.equal(f.reconciler.status.pending, 4);
  const blocked = f.useCase.prepareOriginalAdmittedLocalProvidedDatasetInvocation(f.command(), f.context, proof()); assert.ok(blocked);
  assert.equal((await blocked.invoke()).ok, false); assert.equal(f.calls.start, 4);
  f.state.physical = true; await f.reconciler.reconcileNow();
  assert.equal(f.reconciler.status.pending, 0);
  for (const invocation of originals) assert.equal(await invocation.isSettled(), true);
});
