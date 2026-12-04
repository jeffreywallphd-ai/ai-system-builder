import assert from "node:assert/strict";
import test from "node:test";
import {composeDeferredSystemOperationNativePorts} from "../headlessSystemOperationRoot";
import type {HeadlessSystemOperationNativePorts} from "../headlessSystemOperationHost";

function fixture() {
  const calls: {name: string; args: unknown[]}[] = [], values = new Map<string, object>();
  const group = (prefix: string, names: readonly string[]) => {
    const methods: Record<string, (...args: unknown[]) => unknown> = {};
    for (const name of names) {
      const key = `${prefix}${name}`, value = Object.freeze({source: key}); values.set(key, value);
      methods[name] = function (this: unknown, ...args: unknown[]) {assert.equal(this, methods); calls.push({name: key, args}); return value;};
    }
    return methods;
  };
  // Controlled forwarding spies only. Actual production ports are tested through
  // the separate real Root fixture, not by these fabricated return values.
  const ports = {...group("", ["getHostPolicy", "resolveReleaseBindings"]),
    runtime: group("runtime.", ["inspect", "activate", "deactivate", "health", "start", "cancel", "supportsRuntimeProfile"]),
    databases: group("databases.", ["provision", "open", "migrate", "close", "retain"]),
    artifacts: group("artifacts.", ["readVerified"]), revocations: group("revocations.", ["listRevokedImplementationReleaseIds"])};
  // Top-level methods also retain their original receiver.
  for (const name of ["getHostPolicy", "resolveReleaseBindings"] as const)
    Object.defineProperty(ports, name, {value: function (this: unknown, ...args: unknown[]) {assert.equal(this, ports); calls.push({name, args}); return values.get(name);}});
  return {ports: ports as unknown as HeadlessSystemOperationNativePorts, calls, values};
}

test("Root port capture performs no readiness lookup or effect and admits only an available original owner", async () => {
  const f = fixture(); let lookups = 0, ready: HeadlessSystemOperationNativePorts | undefined;
  const ports = composeDeferredSystemOperationNativePorts(() => {lookups++; return ready;}, () => true);
  assert.equal(lookups, 0); assert.deepEqual(f.calls, []);
  assert.throws(() => ports.getHostPolicy(), /unavailable/);
  await assert.rejects(async () => ports.runtime.inspect({} as never), /unavailable/); assert.deepEqual(f.calls, []);
  ready = f.ports; assert.equal(ports.getHostPolicy(), f.values.get("getHostPolicy")); assert.equal(lookups, 3);
  for (const value of [ports, ports.runtime, ports.databases, ports.artifacts, ports.revocations]) assert.ok(Object.isFrozen(value));
});

test("Root forwarding keeps exact original receivers, arguments and values for every existing primitive", async () => {
  const f = fixture(), ports = composeDeferredSystemOperationNativePorts(() => f.ports, () => true), args = [{synthetic: true}, "original"];
  for (const section of ["runtime", "databases", "artifacts", "revocations"] as const)
    for (const name of Object.keys(ports[section])) {
      const method = (ports[section] as unknown as Record<string, (...args: unknown[]) => unknown>)[name];
      assert.equal(await method(...args), f.values.get(`${section}.${name}`));
      assert.deepEqual(f.calls[f.calls.length - 1], {name: `${section}.${name}`, args});
    }
  assert.equal(await ports.resolveReleaseBindings!({} as never), f.values.get("resolveReleaseBindings"));
  assert.equal(f.calls.length, 15);
});

test("Root retirement is monotonic and prevents all later lookups or effects", async () => {
  const f = fixture(); let live = true, lookups = 0;
  const ports = composeDeferredSystemOperationNativePorts(() => {lookups++; return f.ports;}, () => live);
  ports.getHostPolicy(); live = false;
  assert.throws(() => ports.getHostPolicy(), /unavailable/); live = true;
  await assert.rejects(async () => ports.databases.provision({} as never), /unavailable/);
  assert.equal(lookups, 1); assert.equal(f.calls.length, 1);
});

test("Root readiness and lifetime failures deny without exposing diagnostics or synthesizing bindings", async () => {
  for (const read of [() => undefined, () => {throw Error("PRIVATE");}]) {
    const ports = composeDeferredSystemOperationNativePorts(read, () => true);
    assert.throws(() => ports.getHostPolicy(), error => error instanceof Error && error.message.includes("unavailable") && !error.message.includes("PRIVATE"));
  }
  const f = fixture(), missing = {...f.ports, resolveReleaseBindings: undefined};
  const ports = composeDeferredSystemOperationNativePorts(() => missing, () => true);
  await assert.rejects(async () => ports.resolveReleaseBindings!({} as never), /unavailable/); assert.deepEqual(f.calls, []);
  const closed = composeDeferredSystemOperationNativePorts(() => assert.fail("Closed Root cannot be read."), () => {throw Error("PRIVATE");});
  assert.throws(() => closed.getHostPolicy(), /unavailable/);
});
