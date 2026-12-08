import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test} from "node:test";
import {ExclusiveAutomationAdmissionService} from "../exclusive-automation-admission.service";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import type {HeadlessAutomationOwner, HeadlessAutomationLease, HeadlessAutomationAdmissionResult} from "../../../ports/headless-automation";

const signal = () => new AbortController().signal;
function fixture() {
  const host = randomUUID(); assert(isHeadlessHostIncarnationId(host));
  const service = new ExclusiveAutomationAdmissionService({hostIncarnationId: host, isAdmissionReady: () => true});
  const owner: HeadlessAutomationOwner = {hostIncarnationId: host, organizationId: createOrganizationId("automation-fixture"),
    workspaceId: createWorkspaceId("automation-workspace"), principalId: "synthetic-operator",
    registeredClientId: "synthetic-client", automationId: randomUUID(), isCurrent: () => true};
  return {host, service, owner};
}
function admitted(value: HeadlessAutomationAdmissionResult): HeadlessAutomationLease {
  assert.equal(value.kind, "admitted"); assert("lease" in value); return value.lease;
}
function deferred<T>() {let resolve!: (value: T) => void; const promise = new Promise<T>(done => {resolve = done;}); return {promise, resolve};}
const settled = {invoke: async () => "synthetic-result", isSettled: async () => true};

test("only the closed original background call can prove retirement, without resuming business", async () => {
  const {service, owner} = fixture(); let complete = false, valid = true, effects = 0, reads = 0, replacements = 0;
  const lease = admitted(service.tryAcquire({...owner, isCurrent: () => valid}));
  const entered = deferred<void>(), held = deferred<void>();
  const invocation = {async invoke() {effects++; entered.resolve(); await held.promise; return "private-result";},
    async isSettled() {assert.equal(this, invocation); reads++; return complete;}};
  assert.equal(await lease.observeOriginalSettlement(), false);
  const running = lease.call(invocation, signal()); await entered.promise;
  assert.equal(await lease.observeOriginalSettlement(), false); assert.equal(reads, 0); held.resolve();
  assert.deepEqual(await running, {kind: "unconfirmed"});
  invocation.isSettled = async () => {replacements++; return true;};
  assert.equal(await lease.observeOriginalSettlement(), false); assert.equal(lease.retire(), false);
  valid = false; complete = true;
  assert.equal(await lease.observeOriginalSettlement(), true); const count = reads;
  assert.equal(await lease.observeOriginalSettlement(), true); assert.equal(reads, count);
  assert.deepEqual(await lease.call(settled, signal()), {kind: "unconfirmed"});
  assert.equal(effects, 1); assert.equal(replacements, 0); assert.equal(lease.retire(), true);
  const next = admitted(service.tryAcquire(owner));
  assert.equal(await lease.observeOriginalSettlement(), false); assert.equal(lease.retire(), false);
  assert.equal(service.inspect().phase, "reserved"); assert.equal(next.retire(), true);
});

test("concurrent original observations coalesce without early retirement", async () => {
  const {service, owner} = fixture(), lease = admitted(service.tryAcquire(owner));
  const entered = deferred<void>(), held = deferred<void>(); let polling = false, reads = 0;
  await lease.call({async invoke() {}, async isSettled() {
    if (!polling) return false;
    reads++;
    entered.resolve(); await held.promise; return true;
  }}, signal());
  polling = true; const first = lease.observeOriginalSettlement(); await entered.promise;
  const second = lease.observeOriginalSettlement(); assert.equal(lease.retire(), false);
  assert.deepEqual(await lease.call(settled, signal()), {kind: "unconfirmed"});
  held.resolve(); assert.deepEqual(await Promise.all([first, second]), [true, true]);
  assert.equal(reads, 1); assert.equal(lease.retire(), true);
});

test("direct original observation reentry denies even if its source ignores the negative result", async () => {
  const {service, owner} = fixture(), lease = admitted(service.tryAcquire(owner)); let polling = false;
  await lease.call({async invoke() {}, async isSettled() {
    if (!polling) return false;
    assert.equal(await lease.observeOriginalSettlement(), false); return true;
  }}, signal());
  polling = true; assert.equal(await lease.observeOriginalSettlement(), false);
  assert.equal(await lease.observeOriginalSettlement(), false); assert.equal(lease.retire(), false);
  assert.deepEqual(service.tryAcquire(owner), {kind: "busy"});
});

test("malformed original settlement cannot execute then hooks or supply retirement proof", async () => {
  for (const mode of ["boolean", "string", "thenable", "own-then", "constructor", "throw", "reject"] as const) {
    const {service, owner} = fixture(), lease = admitted(service.tryAcquire(owner)); let hooks = 0, effects = 0;
    const observer = () => {
      if (mode === "throw") throw Error("private-observer-detail");
      if (mode === "reject") return Promise.reject(Error("private-observer-detail"));
      if (mode === "boolean") return true;
      if (mode === "string") return Promise.resolve("true");
      if (mode === "thenable") return {then(resolve: (value: boolean) => void) {hooks++; resolve(true);}};
      const value = Promise.resolve(true);
      if (mode === "own-then") Object.defineProperty(value, "then", {value() {hooks++;}});
      else Object.defineProperty(value, "constructor", {get() {hooks++; return Promise;}});
      return value;
    };
    const result = await lease.call({async invoke() {effects++; return "private-result";},
      isSettled: observer as () => Promise<boolean>}, signal());
    assert.deepEqual(result, {kind: "unconfirmed"}, mode);
    assert.equal(await lease.observeOriginalSettlement(), false, mode); assert.equal(lease.retire(), false, mode);
    assert.equal(effects, 1); assert.equal(hooks, 0); assert.deepEqual(service.tryAcquire(owner), {kind: "busy"});
    assert(!JSON.stringify(result).includes("private"));
  }
});

test("original completion after cancellation does not resume or redeliver the cancelled call", async () => {
  const {service, owner} = fixture(), lease = admitted(service.tryAcquire(owner)), abort = new AbortController(); let effects = 0;
  const result = await lease.call({async invoke() {effects++; abort.abort(); return "private-result";},
    async isSettled() {return true;}}, abort.signal);
  assert.deepEqual(result, {kind: "unconfirmed"}); assert.equal(lease.retire(), false);
  assert.equal(await lease.observeOriginalSettlement(), true);
  assert.deepEqual(await lease.call(settled, signal()), {kind: "unconfirmed"}); assert.equal(effects, 1);
  assert.equal(lease.retire(), true);
});

test("one exact owner, one call, sequential use and retirement cannot affect a later owner", async () => {
  const {service, owner} = fixture(), lease = admitted(service.tryAcquire(owner));
  assert(Object.isFrozen(lease)); assert.equal(service.inspect().phase, "reserved");
  assert.deepEqual(service.tryAcquire({...owner, automationId: randomUUID()}), {kind: "busy"});
  assert.deepEqual(service.tryAcquire(owner), {kind: "busy"});
  assert.deepEqual(await lease.call(settled, signal()), {kind: "settled", value: "synthetic-result"});
  assert.deepEqual(await lease.call(settled, signal()), {kind: "settled", value: "synthetic-result"});
  assert.equal(lease.retire(), true); const next = admitted(service.tryAcquire(owner));
  assert.equal(lease.retire(), false); assert.deepEqual(await lease.call(settled, signal()), {kind: "not-dispatched"});
  assert.equal(service.inspect().phase, "reserved"); assert.equal(next.retire(), true);
  assert.equal(service.inspect().phase, "idle");
});

test("an invocation reply does not release capacity while its original settlement is pending", async () => {
  const {service, owner} = fixture(), lease = admitted(service.tryAcquire(owner));
  const proof = deferred<boolean>(); let calls = 0, observations = 0;
  const first = lease.call({invoke: async () => {calls++; return "accepted";}, isSettled: () => {observations++; return proof.promise;}}, signal());
  await Promise.resolve(); assert.equal(observations, 1);
  assert.equal(lease.retire(), false); assert.equal(service.inspect().phase, "calling");
  assert.deepEqual(await lease.call(settled, signal()), {kind: "busy"});
  assert.deepEqual(service.tryAcquire(owner), {kind: "busy"}); assert.equal(calls, 1);
  proof.resolve(true); assert.deepEqual(await first, {kind: "settled", value: "accepted"});
  assert.equal(lease.retire(), true);
});

test("false or failed proof, invocation failure, cancellation and post-dispatch stale identity retain uncertainty", async () => {
  for (const mode of ["false", "proof-throw", "invoke-throw", "abort", "identity", "authority", "late-authority"] as const) {
    const {service, owner} = fixture(); let valid = true, calls = 0;
    const mutable = {...owner, isCurrent: () => valid}, abort = new AbortController();
    const lease = admitted(service.tryAcquire(mutable));
    const result = await lease.call({invoke: async () => {
      calls++; if (mode === "invoke-throw") throw new Error("private invocation detail");
      if (mode === "abort") abort.abort(); if (mode === "identity") mutable.principalId = "different-actor";
      if (mode === "authority") valid = false; return "private-result";
    }, isSettled: async () => {
      if (mode === "proof-throw") throw new Error("private proof detail");
      if (mode === "late-authority") valid = false; return mode !== "false";
    }}, abort.signal);
    assert.deepEqual(result, {kind: "unconfirmed"}, mode); assert(Object.isFrozen(result));
    assert.equal(calls, 1); assert.equal(lease.retire(), false); assert.equal(service.inspect().phase, "unconfirmed");
    assert.deepEqual(await lease.call(settled, signal()), {kind: "unconfirmed"});
    assert.deepEqual(service.tryAcquire(owner), {kind: "busy"});
    assert(!JSON.stringify(service.inspect()).includes("actor"));
  }
});

test("readiness, authority, callback replacement, wrong host and abort deny before effects", async () => {
  const {service, owner, host} = fixture(); let effects = 0;
  const invocation = {invoke: async () => {effects++; return true;}, isSettled: async () => true};
  assert.deepEqual(service.tryAcquire({...owner, hostIncarnationId: randomUUID() as typeof host}), {kind: "unavailable"});
  assert.deepEqual(service.tryAcquire({...owner, isCurrent: () => false}), {kind: "unavailable"});
  assert.deepEqual(service.tryAcquire({...owner, isCurrent: () => {throw Error("private");}}), {kind: "unavailable"});
  const mutable = {...owner}, lease = admitted(service.tryAcquire(mutable));
  mutable.isCurrent = () => true;
  assert.deepEqual(await lease.call(invocation, signal()), {kind: "not-dispatched"});
  assert.equal(lease.retire(), true);
  const next = admitted(service.tryAcquire(owner)), abort = new AbortController(); abort.abort();
  assert.deepEqual(await next.call(invocation, abort.signal), {kind: "not-dispatched"}); assert.equal(next.retire(), true);
  const config = {hostIncarnationId: host, isAdmissionReady: () => false}, closed = new ExclusiveAutomationAdmissionService(config);
  config.isAdmissionReady = () => true;
  assert.deepEqual(closed.tryAcquire(owner), {kind: "unavailable"}); assert.equal(effects, 0);
});

test("captured invocation methods cannot change during an asynchronous call", async () => {
  const {service, owner} = fixture(), lease = admitted(service.tryAcquire(owner)), gate = deferred<string>();
  let proofs = 0, replacement = 0;
  const invocation = {invoke: () => gate.promise, isSettled: async () => {proofs++; return true;}};
  const pending = lease.call(invocation, signal());
  invocation.invoke = async () => {replacement++; return "different";};
  invocation.isSettled = async () => {replacement++; return false;}; gate.resolve("original");
  assert.deepEqual(await pending, {kind: "settled", value: "original"}); assert.equal(proofs, 1); assert.equal(replacement, 0);
});

test("reentrant authority checks cannot overwrite a reservation or issue parallel callbacks", async () => {
  const {service, owner} = fixture(); let inside = false; let inner: HeadlessAutomationAdmissionResult | undefined;
  const reentrant = {...owner, isCurrent: () => {
    if (!inside && !inner) {inside = true; inner = service.tryAcquire(owner); inside = false;} return true;
  }};
  assert.deepEqual(service.tryAcquire(reentrant), {kind: "busy"}); assert(inner); const lease = admitted(inner);
  assert.equal(service.inspect().phase, "reserved"); assert.equal(lease.retire(), true);
  let nested: Promise<unknown> | undefined, activeLease: HeadlessAutomationLease | undefined, enabled = false;
  let effects = 0; const held = deferred<string>();
  const recursiveOwner = {...owner, isCurrent: () => {
    if (enabled && !nested) {enabled = false; nested = activeLease!.call({invoke: async () => {effects++; return held.promise;}, isSettled: async () => true}, signal());}
    return true;
  }};
  activeLease = admitted(service.tryAcquire(recursiveOwner)); enabled = true;
  const outer = await activeLease.call({invoke: async () => {effects++; return "outer";}, isSettled: async () => true}, signal());
  assert.deepEqual(outer, {kind: "busy"}); assert.equal(effects, 1); held.resolve("inner"); await nested;
  assert.equal(activeLease.retire(), true);
});

test("known idle retirement remains safe after revocation and does not transfer authority", () => {
  const {service, owner} = fixture(); let valid = true;
  const lease = admitted(service.tryAcquire({...owner, isCurrent: () => valid})); valid = false;
  assert.equal(lease.retire(), true);
  const other = fixture(); assert.equal(other.service.inspect().phase, "idle");
  assert(Object.isFrozen(service.inspect()));
});

test("cancellation inside the final authority callback denies dispatch before effects", async () => {
  const {service, owner} = fixture(), abort = new AbortController(); let enabled = false, invocations = 0, proofs = 0;
  const lease = admitted(service.tryAcquire({...owner, isCurrent: () => {if (enabled) abort.abort(); return true;}}));
  enabled = true;
  const result = await lease.call({invoke: async () => {invocations++; return "private";},
    isSettled: async () => {proofs++; return true;}}, abort.signal);
  assert.deepEqual(result, {kind: "not-dispatched"}); assert.equal(invocations, 0); assert.equal(proofs, 0);
  assert.equal(lease.retire(), true);
});

test("cancellation inside the final publication callback retains uncertain custody", async () => {
  const {service, owner} = fixture(), abort = new AbortController(); let enabled = false;
  const lease = admitted(service.tryAcquire({...owner, isCurrent: () => {if (enabled) abort.abort(); return true;}}));
  const result = await lease.call({invoke: async () => "private-result", isSettled: async () => {enabled = true; return true;}}, abort.signal);
  assert.deepEqual(result, {kind: "unconfirmed"}); assert.equal(lease.retire(), false);
  assert.equal(service.inspect().phase, "unconfirmed"); assert.deepEqual(service.tryAcquire(owner), {kind: "busy"});
});

test("a reentrant signal accessor cannot bypass the final atomic slot comparison", async () => {
  const {service, owner} = fixture(), lease = admitted(service.tryAcquire(owner)), held = deferred<string>();
  const controller = new AbortController(); let reads = 0, effects = 0, nested: Promise<unknown> | undefined;
  Object.defineProperty(controller.signal, "aborted", {get() {
    if (++reads === 2) nested = lease.call({invoke: async () => {effects++; return held.promise;}, isSettled: async () => true}, signal());
    return false;
  }});
  const outer = await lease.call({invoke: async () => {effects++; return "outer";}, isSettled: async () => true}, controller.signal);
  held.resolve("inner"); const inner = await nested;
  assert.equal(effects, 1); assert.deepEqual(outer, {kind: "settled", value: "outer"});
  assert.deepEqual(inner, {kind: "busy"}); assert.equal(lease.retire(), true);
});

test("a throwing signal accessor remains within the fixed outcome boundary", async () => {
  const {service, owner} = fixture(), lease = admitted(service.tryAcquire(owner)), controller = new AbortController();
  let reads = 0, effects = 0;
  Object.defineProperty(controller.signal, "aborted", {get() {if (++reads === 2) throw Error("private signal detail"); return false;}});
  const result = await lease.call({invoke: async () => {effects++; return "private";}, isSettled: async () => true}, controller.signal)
    .catch(() => ({kind: "escaped-exception"}));
  assert.deepEqual(result, {kind: "unconfirmed"}); assert.equal(effects, 1); assert.equal(lease.retire(), false);
});
