import assert from "node:assert/strict";
import test from "node:test";
import {createManagedSystemWindowReadPermission} from "../createManagedSystemWindowReadPermission";

test("trusted exact own-policy alias reauthorizes once at every boundary without caching", async () => {
  let calls = 0, allowed = true;
  const policy = async () => {calls++; return allowed;}, scope = {stillAllowed: policy};
  const check = createManagedSystemWindowReadPermission(scope, policy, () => true);
  assert.equal(await check(), true); assert.equal(calls, 1);
  assert.equal(await check(), true); assert.equal(calls, 2);
  allowed = false; assert.equal(await check(), false); assert.equal(calls, 3);
});

test("distinct delegated and owned policies both run in original order with original receiver", async () => {
  const calls: string[] = [];
  const scope = {stillAllowed: async function () {assert.equal(this, scope); calls.push("delegated"); return true;}};
  const check = createManagedSystemWindowReadPermission(scope, async () => {calls.push("owned"); return true;}, () => true);
  assert.equal(await check(), true); assert.deepEqual(calls, ["delegated", "owned"]);
  assert.equal(await check(), true); assert.deepEqual(calls, ["delegated", "owned", "delegated", "owned"]);
});

test("inherited aliases retain both evaluations rather than borrowing the trusted own alias", async () => {
  let calls = 0; const policy = async () => {calls++; return true;};
  const scope = Object.create({stillAllowed: policy}) as {stillAllowed: typeof policy};
  assert.equal(await createManagedSystemWindowReadPermission(scope, policy, () => true)(), true);
  assert.equal(calls, 2);
});

test("late lease/source currentness loss and delegated method replacement deny after await", async () => {
  for (const change of ["current", "method"] as const) {
    const held = Promise.withResolvers<boolean>(); let live = true, calls = 0;
    const policy = () => {calls++; return held.promise;}, scope = {stillAllowed: policy};
    const check = createManagedSystemWindowReadPermission(scope, policy, () => live);
    const pending = check(); assert.equal(calls, 1);
    if (change === "current") live = false; else scope.stillAllowed = async () => true;
    held.resolve(true); assert.equal(await pending, false); assert.equal(calls, 1);
  }
});

test("distinct owned denial and mutation during owned await cannot publish a positive result", async () => {
  for (const change of ["current", "method"] as const) {
    let live = true, ownedCalls = 0;
    const held = Promise.withResolvers<boolean>(), entered = Promise.withResolvers<void>();
    const scope = {stillAllowed: async () => true};
    const check = createManagedSystemWindowReadPermission(scope, () => {
      ownedCalls++; entered.resolve(); return held.promise;
    }, () => live);
    const pending = check(); await entered.promise; assert.equal(ownedCalls, 1);
    if (change === "current") live = false; else scope.stillAllowed = async () => true;
    held.resolve(true); assert.equal(await pending, false); assert.equal(ownedCalls, 1);
  }
  const scope = {stillAllowed: async () => true};
  assert.equal(await createManagedSystemWindowReadPermission(scope, async () => false, () => true)(), false);
});

test("active methods and thenable policy values do not run traps or coercion", async () => {
  let traps = 0; const active = () => {traps++; throw Error("PRIVATE");};
  const scope = Object.defineProperty({}, "stillAllowed", {get: active});
  assert.throws(() => createManagedSystemWindowReadPermission(scope as never, async () => true, () => true));
  assert.throws(() => createManagedSystemWindowReadPermission(new Proxy({}, {get: active, getPrototypeOf: active}) as never,
    async () => true, () => true));
  const thenable = Object.defineProperty({}, "then", {get: active});
  assert.equal(await createManagedSystemWindowReadPermission({stillAllowed: () => thenable} as never, async () => true, () => true)(), false);
  assert.equal(traps, 0);
});
