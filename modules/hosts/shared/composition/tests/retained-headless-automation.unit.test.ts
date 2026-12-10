import assert from "node:assert/strict";
import {test} from "node:test";
import {composeRetainedHeadlessAutomation} from "../composeRetainedHeadlessAutomation";

test("retained original observers are inert until selected and keep unfinished work", async () => {
  let calls = 0, done = false;
  const pending = composeRetainedHeadlessAutomation(), original = {async observeOriginalSettlement() {calls++; return done;}};
  assert.equal(await pending.observeOriginalSettlement(), true);
  assert.equal(pending.retainOriginal(original), true);
  assert.equal(pending.retainOriginal(original), true);
  assert.equal(calls, 0);
  assert.equal(await pending.observeOriginalSettlement(), false);
  done = true; assert.equal(await pending.observeOriginalSettlement(), true);
  assert.equal(await pending.observeOriginalSettlement(), true);
  assert.equal(calls, 2); assert.equal(pending.isCurrent(), true);
});

test("a different retained original cannot replace the current one", async () => {
  const pending = composeRetainedHeadlessAutomation(); let calls = 0;
  assert.equal(pending.retainOriginal({async observeOriginalSettlement() {calls++; return false;}}), true);
  assert.equal(pending.retainOriginal({async observeOriginalSettlement() {assert.fail();}}), false);
  assert.equal(await pending.observeOriginalSettlement(), false);
  assert.equal(pending.isCurrent(), false); assert.equal(calls, 0);
});

test("concurrent and reentrant observers do not join or duplicate their own callback", async () => {
  const pending = composeRetainedHeadlessAutomation(); let calls = 0, enter!: () => void, finish!: () => void;
  const entered = new Promise<void>(resolve => {enter = resolve;}), wait = new Promise<void>(resolve => {finish = resolve;});
  const original = {async observeOriginalSettlement() {
    calls++; assert.equal(this, original);
    assert.equal(await pending.observeOriginalSettlement(), false);
    enter(); await wait; return true;
  }};
  pending.retainOriginal(original);
  const first = pending.observeOriginalSettlement(); await entered;
  assert.equal(await pending.observeOriginalSettlement(), false);
  finish(); assert.equal(await first, true); assert.equal(calls, 1);
});

for (const mode of ["sync", "thenable", "own-then", "reject", "nonboolean", "late-payload"] as const)
test(`unsupported ${mode} observation cannot discard custody or be retried`, async () => {
  const pending = composeRetainedHeadlessAutomation(); let calls = 0, hooks = 0;
  const original = {observeOriginalSettlement() {
    calls++;
    if (mode === "sync") return true;
    if (mode === "thenable") return {then() {hooks++;}};
    if (mode === "reject") return Promise.reject(new Error("Synthetic original observation failure."));
    if (mode === "nonboolean") return Promise.resolve("done");
    if (mode === "late-payload") {
      const data = {}, result = Promise.resolve(data);
      Object.defineProperty(data, "then", {get() {hooks++; return undefined;}}); return result;
    }
    const result = Promise.resolve(true);
    Object.defineProperty(result, "then", {get() {hooks++; return undefined;}}); return result;
  }};
  assert.equal(pending.retainOriginal(original as never), true);
  assert.equal(await pending.observeOriginalSettlement(), false);
  assert.equal(await pending.observeOriginalSettlement(), false);
  assert.equal(pending.isCurrent(), false); assert.equal(calls, 1); assert.equal(hooks, 0);
});

test("active or replaced observer methods fail without invoking a substitute", async () => {
  let hooks = 0;
  const pending = composeRetainedHeadlessAutomation();
  assert.equal(pending.retainOriginal(Object.defineProperty({}, "observeOriginalSettlement", {
    get() {hooks++; return async () => true;},
  }) as never), false);
  assert.equal(pending.isCurrent(), false);
  const other = composeRetainedHeadlessAutomation(), original = {async observeOriginalSettlement() {return false;}};
  assert.equal(other.retainOriginal(original), true);
  original.observeOriginalSettlement = async () => {hooks++; return true;};
  assert.equal(await other.observeOriginalSettlement(), false);
  assert.equal(other.isCurrent(), false); assert.equal(hooks, 0);
});
