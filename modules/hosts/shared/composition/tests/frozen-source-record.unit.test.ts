import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test} from "node:test";
import {hasFrozenOwnDataValues} from "../frozenSourceRecord";
import {composeHeadlessHostAutomation} from "../composeHeadlessHostAutomation";
import {captureOriginalHeadlessHostAssembly} from "../originalModelInvocationScope";
import {hostAutomationFixture} from "./headless-host-automation.fixture";

test("only immutable own data identities supply the structural shortcut", () => {
  const method = () => true, child = {active: true};
  const frozen = Object.freeze({method, child, absent: undefined});
  assert.equal(hasFrozenOwnDataValues(frozen, {method, child, absent: undefined}), true);
  for (const value of [{method, child}, Object.seal({method, child}), Object.freeze({method: () => true, child}),
                       Object.freeze(Object.create({method, child})), Object.freeze([])])
    assert.equal(hasFrozenOwnDataValues(value, {method, child}), false);
  assert.equal(hasFrozenOwnDataValues(Object.freeze({method}), {method, absent: undefined}), false);
  assert.equal(hasFrozenOwnDataValues(frozen, {}), false);
  assert.equal(hasFrozenOwnDataValues(frozen, Object.fromEntries(Array.from({length: 129}, (_, n) => ["field" + n, n]))), false);
});

test("a structural proof never caches callback results or mutable child authority", () => {
  let live = true, calls = 0;
  const child = {allowed: true}, method = () => {calls++; return live && child.allowed;};
  const owner = Object.freeze({method, child});
  assert.equal(hasFrozenOwnDataValues(owner, {method, child}), true); assert.equal(calls, 0);
  assert.equal(owner.method(), true); live = false; assert.equal(owner.method(), false);
  live = true; child.allowed = false; assert.equal(owner.method(), false); assert.equal(calls, 3);
});

test("proxy and accessor inputs do not execute while proving structural immutability", () => {
  let traps = 0;
  const proxy = new Proxy({}, {ownKeys() {traps++; throw Error("Not data.");},
    getOwnPropertyDescriptor() {traps++; throw Error("Not data.");}, isExtensible() {traps++; throw Error("Not data.");}});
  assert.equal(hasFrozenOwnDataValues(proxy, {value: 1}), false);
  assert.equal(hasFrozenOwnDataValues(Object.freeze({value: 1}), proxy), false);
  const accessor = Object.freeze(Object.defineProperty({}, "value", {enumerable: true, get() {traps++; return 1;}}));
  assert.equal(hasFrozenOwnDataValues(accessor, {value: 1}), false);
  assert.equal(hasFrozenOwnDataValues(Object.freeze({value: 1}), accessor), false);
  assert.equal(traps, 0);
});

test("frozen assembly identities still recheck physical, admission and original Root callbacks", async () => {
  const f = hostAutomationFixture();
  const catalog = Object.freeze(Object.assign(f.options.catalog, {managed: false, enablePlanReview: true, enableModelTaskControl: true,
    enableAuthoring: false, enableConversation: false, enableManagedConsent: false, enableManagedDelivery: false,
    enablePresentation: false, guides: undefined}));
  const assistant = Object.freeze(Object.assign(f.options.assistant, {now: undefined, fetch: undefined}));
  const options = Object.freeze({host: Object.freeze(f.options.host), catalog, assistant});
  const assembly = composeHeadlessHostAutomation(options);
  const selection = Object.freeze({headlessHostAutomation: Object.freeze({assembly, registeredClientId: randomUUID()}),
    ordinaryModelAutomationAdmission: undefined});
  const original = captureOriginalHeadlessHostAssembly(selection, f.documents); assert.ok(original);
  let rootCurrent = true, observations = 0;
  original.bindOriginalOwners(Object.freeze({async observeOriginalSettlement() {observations++; return true;}, isCurrent: () => rootCurrent}));
  assert.equal(hasFrozenOwnDataValues(options, {host: options.host, catalog, assistant}), true);
  const acquired = await assembly.admission.acquire(f.owner); assert.equal(acquired.kind, "admitted");
  if (acquired.kind !== "admitted") assert.fail();
  assert.equal(await acquired.lease.retire(), "retired");
  const owner = () => ({...f.owner, automationId: randomUUID()});
  f.state.ready = false; assert.equal((await assembly.admission.acquire(owner())).kind, "unavailable");
  f.state.ready = true; f.state.physical = false;
  assert.equal((await assembly.admission.acquire(owner())).kind, "unavailable");
  assert.equal(assembly.createExternalClient(owner()), undefined);
  f.state.physical = true; rootCurrent = false;
  assert.equal((await assembly.admission.acquire(owner())).kind, "unavailable");
  rootCurrent = true;
  const again = await assembly.admission.acquire(owner()); assert.equal(again.kind, "admitted");
  if (again.kind !== "admitted") assert.fail();
  assert.equal(await again.lease.retire(), "retired");
  assert.ok(observations >= 2); assert.equal(f.state.reads, 0); assert.equal(f.state.forwards, 0);
});

test("missing frozen own fields cannot gain authority through later prototype changes", () => {
  const prototype: Record<string, unknown> = {}, owner = Object.freeze(Object.create(prototype));
  assert.equal(hasFrozenOwnDataValues(owner, {isCurrent: undefined}), false);
  prototype.isCurrent = () => false;
  assert.equal(hasFrozenOwnDataValues(owner, {isCurrent: prototype.isCurrent}), false);
});
