import assert from "node:assert/strict";
import test from "node:test";
import {TaskType} from "../../../../contracts/runtime";
import {prepareOriginalApprovedImageTaskObservation} from "../prepare-approved-image-task-observation";

function fixture(action: "read" | "cancel" = "read") {
  const state = {current: true, allowed: true, source: true, reads: 0, cancels: 0, policies: 0, owned: [] as string[],
    onPolicy: async () => {}, onOwned: async () => {}, onRead: async () => {},
    result: {requestId: "image.original", workspaceId: "workspace.image", taskType: TaskType.IMAGE_GENERATION,
      status: "running", concurrencyClass: "gpu-exclusive", progress: {percent: 25, current: 1, total: 4, message: "private worker text"},
      metadata: {private: "private metadata"}, data: {localPath: "private path"}, error: {message: "private diagnostics"}} as unknown};
  const source = {assertCurrent() {assert.equal(this, source); if (!state.source) throw Error("Source changed");},
    async assertOwned(actual: "read" | "cancel") {assert.equal(this, source); state.owned.push(actual); await state.onOwned();},
    async read() {assert.equal(this, source); state.reads++; await state.onRead(); return state.result;},
    async cancel() {assert.equal(this, source); state.cancels++; return {requestId: "image.original", status: "running", cancelled: true, message: "private native text"};}};
  const admission = {isCurrent() {assert.equal(this, admission); return state.current;}, async authorize() {
    assert.equal(this, admission); state.policies++; await state.onPolicy(); return state.allowed;}};
  const options = {requestId: "image.original", workspaceId: "workspace.image", action, source, admission};
  return {state, source, admission, options, prepare: () => prepareOriginalApprovedImageTaskObservation(options)};
}

test("original image observation is inert, single-use and projects only bounded status/progress", async () => {
  const f = fixture(), original = f.prepare(); assert.ok(original); assert.equal(f.state.policies + f.state.reads + f.state.cancels, 0);
  assert.equal(await original.isSettled(), false);
  assert.deepEqual(await original.invoke(), {kind: "read", requestId: "image.original", workspaceId: "workspace.image", status: "running", progress: {current: 1, total: 4, percent: 25}});
  assert.equal(f.state.reads, 1); assert.deepEqual(f.state.owned, ["read"]); assert.equal(await original.isSettled(), true);
  await assert.rejects(original.invoke()); assert.equal(f.state.reads, 1);
});

test("a cancellation acknowledgement closes only its own original IO and does not assert native completion", async () => {
  const f = fixture("cancel"), original = f.prepare(); assert.ok(original);
  assert.deepEqual(await original.invoke(), {kind: "cancel", requestId: "image.original", status: "running", cancelled: true});
  assert.equal(f.state.cancels, 1); assert.deepEqual(f.state.owned, ["cancel"]); assert.equal(await original.isSettled(), true);
});

test("current policy, original authority, source and deadline refusal prevent actual image IO", async () => {
  for (const change of ["policy", "authority", "current", "deadline", "source", "method"] as const) {
    const f = fixture(), original = f.prepare(); assert.ok(original); let foreign = 0;
    if (change === "policy") f.state.allowed = false;
    if (change === "authority") f.state.onOwned = async () => {throw Error("Denied");};
    if (change === "current") f.state.current = false;
    if (change === "deadline") f.state.onOwned = async () => {f.state.current = false;};
    if (change === "source") f.state.source = false;
    if (change === "method") f.source.read = async () => {foreign++; return f.state.result;};
    await assert.rejects(original.invoke(), {name: "Error"}, change);
    assert.equal(f.state.reads + f.state.cancels + foreign, 0, change); assert.equal(await original.isSettled(), true);
  }
});

test("withdrawal during original image IO waits for its original return but withholds publication", async () => {
  const f = fixture(); let release!: () => void, entered!: () => void;
  const started = new Promise<void>(resolve => {entered = resolve;});
  f.state.onRead = () => {entered(); return new Promise<void>(resolve => {release = resolve;});};
  const original = f.prepare(); assert.ok(original); const pending = original.invoke();
  await started; f.state.current = false; assert.equal(await original.isSettled(), false);
  release(); await assert.rejects(pending); assert.equal(await original.isSettled(), true); assert.equal(f.state.reads, 1);
});

test("unknown original observation returns invoke no hooks and never prove IO closure", async () => {
  for (const kind of ["thenable", "then", "constructor", "proxy"] as const) {
    const f = fixture(); let hooks = 0; const promise = Promise.resolve(f.state.result); let raw: unknown = promise;
    if (kind === "thenable") raw = {then() {hooks++;}};
    if (kind === "then" || kind === "constructor") Object.defineProperty(promise, kind, {get() {hooks++; return () => {};}});
    if (kind === "proxy") raw = new Proxy(promise, {get() {hooks++; return undefined;}});
    f.source.read = (() => raw) as typeof f.source.read;
    const original = f.prepare(); assert.ok(original); await assert.rejects(original.invoke());
    assert.equal(hooks, 0); assert.equal(await original.isSettled(), false);
  }
});

test("foreign, malformed and active image results cannot publish private or substituted data", async () => {
  for (const kind of ["request", "workspace", "task", "status", "percent", "count", "top-proxy", "nested-proxy", "accessor"] as const) {
    const f = fixture(); let hooks = 0;
    const row = structuredClone(f.state.result) as Record<string, unknown>;
    if (kind === "request") row.requestId = "image.foreign";
    if (kind === "workspace") row.workspaceId = "workspace.foreign";
    if (kind === "task") row.taskType = "MODEL_TRAINING";
    if (kind === "status") row.status = "arbitrary";
    if (kind === "percent") row.progress = {percent: 101};
    if (kind === "count") row.progress = {current: 3, total: 2};
    const traps = {ownKeys() {hooks++; throw Error("No trap");}, getPrototypeOf() {hooks++; throw Error("No trap");}};
    f.state.result = kind === "top-proxy" ? new Proxy(row, traps) : row;
    if (kind === "nested-proxy") row.data = new Proxy({}, traps);
    if (kind === "accessor") Object.defineProperty(row, "data", {enumerable: true, get() {hooks++; throw Error("No accessor");}});
    const original = f.prepare(); assert.ok(original); await assert.rejects(original.invoke(), {name: "Error"}, kind);
    assert.equal(hooks, 0, kind); assert.equal(await original.isSettled(), true);
  }
});
