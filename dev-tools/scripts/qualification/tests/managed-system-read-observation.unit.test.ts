import assert from "node:assert/strict";
import test from "node:test";
import {createManagedSystemReadObserver, readManagedSystemReadObservation,
  type ManagedSystemReadObservation} from "../visual-composer/managed-system-read-observation";

test("original receiver, argument and settled result/error identities survive observation", async () => {
  const rows: ManagedSystemReadObservation[] = [], receiver = {}, input = new Proxy({}, {get() {throw Error("PRIVATE");}});
  const output = Object.defineProperty({}, "private", {get() {throw Error("PRIVATE");}});
  let time = 0;
  const observer = createManagedSystemReadObserver(row => rows.push(row), () => time++);
  const policy = observer.policy(async function(this: unknown, value: unknown) {
    assert.equal(this, receiver); assert.equal(value, input); return output;
  });
  const read = observer.read("system", async function(this: unknown, value: unknown) {
    return policy.call(this, value);
  });
  assert.equal(await read.call(receiver, input), output);
  const error = input;
  let caught: unknown;
  try {await observer.read("evidence", async () => {throw error;})();} catch (value) {caught = value;}
  assert.equal(caught, error);
  assert.equal(await observer.read("system", async () => undefined)(), undefined);
  assert.deepEqual(rows.map(row => [row.family, row.outcome, row.policy_calls]),
    [["system", "available", 1], ["evidence", "threw", 0], ["system", "unavailable", 0]]);
  assert.ok(rows.every(row => readManagedSystemReadObservation(row)));
});

test("nested reads count original policies in their own and enclosing span only", async () => {
  const rows: ManagedSystemReadObservation[] = []; let time = 0;
  const observer = createManagedSystemReadObserver(row => rows.push(row), () => time++);
  const policy = observer.policy(async () => undefined);
  const inner = observer.read("system", async () => {await policy(); await policy(); return {};});
  await observer.read("evidence", async () => {await inner(); await policy(); return {};})();
  assert.deepEqual(rows.map(row => [row.family, row.policy_calls]), [["system", 2], ["evidence", 3]]);
  assert.ok(rows.every(row => !row.truncated && row.policy_ms > 0));
});

test("concurrent spans do not borrow authorization counts or results", async () => {
  const rows: ManagedSystemReadObservation[] = [], first = Promise.withResolvers<void>(), second = Promise.withResolvers<void>();
  const observer = createManagedSystemReadObserver(row => rows.push(row));
  const policy = observer.policy(async (held: Promise<void>) => {await held;});
  const a = observer.read("system", async () => {await policy(first.promise); return {};})();
  const b = observer.read("evidence", async () => {await policy(Promise.resolve()); await policy(second.promise); return {};})();
  first.resolve(); await a; second.resolve(); await b;
  assert.deepEqual(rows.map(row => [row.family, row.policy_calls]), [["system", 1], ["evidence", 2]]);
});

test("failed clocks/reporters and bounded send/depth limits never limit the original operation", async () => {
  for (const clock of [() => {throw Error("PRIVATE");}, () => NaN, () => -1]) {
    const observer = createManagedSystemReadObserver(() => {throw Error("PRIVATE");}, clock);
    assert.equal(await observer.read("system", async () => 7)(), 7);
  }
  const rows: ManagedSystemReadObservation[] = []; let calls = 0;
  const observer = createManagedSystemReadObserver(row => {rows.push(row); return Promise.reject({private: true});});
  const read = observer.read("system", async () => {calls++; return 3;});
  for (let n = 0; n < 130; n++) assert.equal(await read(), 3);
  assert.equal(calls, 130); assert.equal(rows.length, 128);
  const nestedRows: ManagedSystemReadObservation[] = [], nested = createManagedSystemReadObserver(row => nestedRows.push(row));
  const recurse = async (n: number): Promise<number> => n ? nested.read("system", () => recurse(n - 1))() : 9;
  assert.equal(await recurse(8), 9); assert.equal(nestedRows.length, 4);
  assert.ok(nestedRows.every(row => row.truncated));
  await new Promise<void>(resolve => setImmediate(resolve));
});

test("closed numeric message decoding rejects active/extra/private content and detaches facts", () => {
  const row = {type: "headless-system-read-observation", family: "system", outcome: "available",
    elapsed_ms: 1, policy_calls: 1, policy_ms: 1, truncated: false};
  const copy = readManagedSystemReadObservation(row); assert.deepEqual(copy, row); assert.notEqual(copy, row);
  for (const patch of [{elapsed_ms: -1}, {elapsed_ms: Infinity}, {policy_calls: 10_001}, {policy_ms: 900_001},
    {family: "private"}, {outcome: "allowed"}, {private: "PRIVATE"}, {truncated: 1}])
    assert.equal(readManagedSystemReadObservation({...row, ...patch}), undefined);
  let touched = 0;
  const trap = () => {touched++; throw Error("PRIVATE");};
  assert.equal(readManagedSystemReadObservation(new Proxy(row, {get: trap, ownKeys: trap})), undefined);
  assert.equal(readManagedSystemReadObservation(Object.defineProperty({...row}, "family", {get: trap})), undefined);
  assert.equal(touched, 0);
});
