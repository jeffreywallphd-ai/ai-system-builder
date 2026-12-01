import assert from "node:assert/strict";
import test from "node:test";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_CONTRACT_VERSION, readUiControlLeaseTarget, type HeadlessHostIncarnationId} from "../../../../contracts/headless";
import {createUiControlDelivery} from "../../../../application/services/ui-control/ui-control-delivery.service";
import {composeHeadlessAssetWindowDeliveredPreparation, composeHeadlessAssetWindowPreparation, type HeadlessAssetWindowAuthority} from "../headlessAssetWindow";

const hostIncarnationId = "a19268c1-5938-4fb0-a61f-9c38c9824d64" as HeadlessHostIncarnationId;
const ref = {kind: "asset-definition-version", id: "asset.report", version: "1.0.0"};
const target = {kind: "catalog", definitionRef: ref}, workspaceId = createWorkspaceId("window.assets");
function authority() {
  return {hostIncarnationId, clientId: "2bf65111-160a-4ab6-93f2-d7f4c8c83277",
    context: {organizationId: createOrganizationId("window.organization"), principalId: "asset.reader", workspaceId},
    isCurrent: () => true, stillAllowed: () => true};
}
function reply() {
  return {ok: true, operation: "assets.read", value: {workspaceId, asset: {definitionRef: {...ref},
    assetType: "ui-component", assetFamily: "structural", displayName: "Report", lifecycleStatus: "published",
    source: {}, ports: [], requirements: [], dependencies: [], slots: []},
    availability: "workspace-effective", executionReadiness: "not-checked", detailScope: "planning-summary", configurationValues: "not-included"}};
}
function held<T>() {let resolve!: (value: T) => void; const promise = new Promise<T>(done => {resolve = done;}); return {promise, resolve};}

test("preparation uses the original exact scoped reader without a visible or repository effect", async () => {
  const received: unknown[] = [], raw = reply(), owner = {execute(request: unknown) {received.push(request); return raw;}};
  const prepare = composeHeadlessAssetWindowPreparation(owner), result = await prepare(target, authority());
  assert.ok(result); assert.equal(received.length, 1);
  assert.deepEqual(received[0], {version: HEADLESS_CONTRACT_VERSION, operation: "assets.read", input: {hostIncarnationId, workspaceId, definitionRef: ref}});
  assert.equal(result.kind, "definition"); assert.equal(result.effects, "none");
  assert.ok(Object.isFrozen(result) && Object.isFrozen(result.record));
  assert.notEqual(result.record, raw.value);
  assert.doesNotMatch(JSON.stringify(result), /sourceCode|localPath|artifactPath|execution-ready/);
});

test("denied policy and malformed authorities never enter the read owner", async () => {
  let reads = 0; const prepare = composeHeadlessAssetWindowPreparation({execute() {reads++; return reply();}});
  for (const change of [{isCurrent: () => false}, {stillAllowed: () => false}, {stillAllowed: async () => false},
    {clientId: "foreign"}, {hostIncarnationId: "foreign"}, {context: {...authority().context, workspaceId: "../foreign"}}])
    assert.equal(await prepare(target, {...authority(), ...change} as HeadlessAssetWindowAuthority), undefined);
  assert.equal(await prepare({...target, approved: true}, authority()), undefined);
  assert.equal(reads, 0);
});

test("the original method, target and actor are captured before permission continuations", async () => {
  const raw = structuredClone(target); let original = 0, replacement = 0;
  const owner = {execute() {original++; return reply();}}, prepare = composeHeadlessAssetWindowPreparation(owner);
  const a = authority(); let policy = 0;
  a.stillAllowed = () => {if (++policy === 1) {raw.definitionRef.version = "2.0.0"; owner.execute = () => {replacement++; return reply();};} return true;};
  const result = await prepare(raw, a); assert.ok(result); assert.equal(original, 1); assert.equal(replacement, 0);
  assert.deepEqual(result.target, target);
  const b = authority(); b.stillAllowed = () => {b.context.principalId = "changed"; return true;};
  assert.equal(await prepare(target, b), undefined); assert.equal(original, 1);
});

test("current lease, client, host, context and permission are checked after pending reads", async () => {
  for (const mutate of [(a: ReturnType<typeof authority>) => {a.isCurrent = () => false;},
    (a: ReturnType<typeof authority>) => {a.clientId = "56fb72a1-3dd2-499e-8e7b-abcfe93e9f18";},
    (a: ReturnType<typeof authority>) => {a.hostIncarnationId = "277e8fac-243f-4d32-8d7c-45882e29d487" as HeadlessHostIncarnationId;},
    (a: ReturnType<typeof authority>) => {a.context = {...a.context};},
    (a: ReturnType<typeof authority>) => {a.context.workspaceId = createWorkspaceId("foreign");},
    (a: ReturnType<typeof authority>) => {a.stillAllowed = () => false;}]) {
    const pending = held<unknown>(), entered = held<void>(), a = authority();
    const prepare = composeHeadlessAssetWindowPreparation({execute() {entered.resolve(); return pending.promise;}});
    const result = prepare(target, a); await entered.promise; mutate(a); pending.resolve(reply());
    assert.equal(await result, undefined);
  }
});

test("original replies detach before post-read policy waits and private/stale responses refuse", async () => {
  const raw = reply(), a = authority(); let policies = 0;
  a.stillAllowed = () => {if (++policies === 2) raw.value.asset.displayName = "Changed after read"; return true;};
  const result = await composeHeadlessAssetWindowPreparation({execute: () => raw})(target, a);
  assert.ok(result?.kind === "definition"); assert.equal(result.record.asset.displayName, "Report");
  for (const bad of [{...reply(), operation: "assets.list"}, {...reply(), value: {...reply().value, workspaceId: "foreign"}},
    {...reply(), value: {...reply().value, sourceCode: "private"}}, {ok: false, code: "headless.not-found"}])
    assert.equal(await composeHeadlessAssetWindowPreparation({execute: () => bad})(target, authority()), undefined);
});

test("active thenables, proxies, getters and rejected callbacks cannot run or leak diagnostics", async () => {
  let traps = 0;
  const active = new Proxy({}, {get() {traps++; throw new Error("private");}, ownKeys() {traps++; throw new Error("private");}});
  const values = [active, {then() {traps++;}}, Object.defineProperty({}, "ok", {enumerable: true, get() {traps++; return true;}})];
  for (const value of values) assert.equal(await composeHeadlessAssetWindowPreparation({execute: () => value})(target, authority()), undefined);
  assert.equal(await composeHeadlessAssetWindowPreparation({execute: () => reply()})(active, authority()), undefined);
  assert.equal(await composeHeadlessAssetWindowPreparation({execute: () => Promise.reject(new Error("private"))})(target, authority()), undefined);
  assert.equal(await composeHeadlessAssetWindowPreparation({execute: () => reply()})(target, {...authority(), stillAllowed: () => {throw new Error("private");}}), undefined);
  assert.equal(traps, 0);
});

function deliveredFixture(options: {delivered?: boolean; asset?: boolean} = {}) {
  let now = 0, current = true;
  const lease = readUiControlLeaseTarget({hostIncarnationId, workspaceId,
    windowId: "ad573ac7-0e24-43dc-8aaf-fc1770772bc6", uiIncarnationId: "96ec407a-90bf-4f43-96d9-387fae73e91b",
    requestId: "17bd384d-fd07-463f-9796-4e926a004a1c", attemptId: "88f545f8-113a-4275-bff2-3c5b10d123cb",
    leaseId: "ebd5fc95-0770-4f15-839b-2c2e8b0ef413", generation: 1})!;
  const commandId = "16acff03-7729-42c2-a9f1-55f5ce7d33f6";
  const queue = createUiControlDelivery({target: lease, now: () => now, isCurrent: () => current});
  const intent = options.asset === false ? {action: "show-run" as const, runId: "run.example"} :
    {action: "show-asset" as const, assetTarget: target};
  assert.equal(queue.submit({target: lease, commandId, intent}).status, "accepted");
  if (options.delivered !== false) queue.next(lease, 1);
  return {queue, request: {target: lease, sequence: 1, commandId}, retire() {current = false;}, expire() {now = 5_000;}};
}

test("interactive preparation derives the exact Asset only from its original delivered command", async () => {
  const f = deliveredFixture(), requests: unknown[] = [];
  const prepare = composeHeadlessAssetWindowDeliveredPreparation({execute(request) {requests.push(request); return reply();}}, f.queue);
  const result = await prepare(f.request, authority()); assert.ok(result?.kind === "definition");
  assert.deepEqual(result.target, target); assert.ok(Object.isFrozen(result));
  assert.deepEqual(requests, [{version: HEADLESS_CONTRACT_VERSION, operation: "assets.read",
    input: {hostIncarnationId, workspaceId, definitionRef: ref}}]);
  assert.equal(f.queue.next(f.request.target, 1, false).status, "delivered");
  assert.equal(f.queue.readContext(f.request.target), undefined);
  assert.equal(f.queue.acknowledge(f.request.target, 1, f.request.commandId, "applied")?.status, "applied");
  assert.equal(await prepare(f.request, authority()), undefined);
  assert.equal(requests.length, 1);
});

test("undelivered, peeked, wrong-position, terminal and non-Asset commands never enter private preparation", async () => {
  let reads = 0;
  for (const options of [{delivered: false}, {asset: false}]) {
    const f = deliveredFixture(options), prepare = composeHeadlessAssetWindowDeliveredPreparation({execute() {reads++; return reply();}}, f.queue);
    if (options.delivered === false) f.queue.next(f.request.target, 1, false);
    assert.equal(await prepare(f.request, authority()), undefined);
  }
  const f = deliveredFixture(), prepare = composeHeadlessAssetWindowDeliveredPreparation({execute() {reads++; return reply();}}, f.queue);
  for (const raw of [{...f.request, sequence: 2}, {...f.request, commandId: "17bd384d-fd07-463f-9796-4e926a004a1c"},
    {...f.request, assetTarget: {kind: "studio-draft", draftId: "foreign", expectedRevision: 1}},
    {...f.request, target: {...f.request.target, generation: 2}}, {...f.request, commandId: "foreign"}])
    assert.equal(await prepare(raw, authority()), undefined);
  f.queue.acknowledge(f.request.target, 1, f.request.commandId, "rejected");
  assert.equal(await prepare(f.request, authority()), undefined);
  assert.equal(reads, 0);
});

test("foreign host, foreign workspace and denied original Asset policy do not prepare a delivered command", async () => {
  const f = deliveredFixture(); let reads = 0;
  const prepare = composeHeadlessAssetWindowDeliveredPreparation({execute() {reads++; return reply();}}, f.queue);
  for (const a of [{...authority(), hostIncarnationId: "277e8fac-243f-4d32-8d7c-45882e29d487" as HeadlessHostIncarnationId},
    {...authority(), context: {...authority().context, workspaceId: createWorkspaceId("foreign")}},
    {...authority(), stillAllowed: () => false}, {...authority(), isCurrent: () => false}])
    assert.equal(await prepare(f.request, a), undefined);
  assert.equal(reads, 0);
});

test("pending permission cannot enter the read after command expiry, acknowledgement or retirement", async () => {
  for (const change of ["expire", "acknowledge", "retire", "close"] as const) {
    const f = deliveredFixture(), permission = held<boolean>(), entered = held<void>(); let reads = 0;
    const a = {...authority(), stillAllowed: () => {entered.resolve(); return permission.promise;}};
    const prepare = composeHeadlessAssetWindowDeliveredPreparation({execute() {reads++; return reply();}}, f.queue);
    const result = prepare(f.request, a); await entered.promise;
    if (change === "expire") f.expire();
    else if (change === "retire") f.retire();
    else if (change === "close") f.queue.close();
    else f.queue.acknowledge(f.request.target, 1, f.request.commandId, "applied");
    permission.resolve(true); assert.equal(await result, undefined, change); assert.equal(reads, 0, change);
  }
});

test("pending original reads cannot return after command or actor retirement", async () => {
  for (const change of ["expire", "acknowledge", "retire", "close", "actor", "policy"] as const) {
    const f = deliveredFixture(), pending = held<unknown>(), entered = held<void>(), a = authority();
    const prepare = composeHeadlessAssetWindowDeliveredPreparation({execute() {entered.resolve(); return pending.promise;}}, f.queue);
    const result = prepare(f.request, a); await entered.promise;
    if (change === "expire") f.expire();
    else if (change === "retire") f.retire();
    else if (change === "close") f.queue.close();
    else if (change === "actor") a.context.principalId = "changed";
    else if (change === "policy") a.stillAllowed = () => false;
    else f.queue.acknowledge(f.request.target, 1, f.request.commandId, "applied");
    pending.resolve(reply()); assert.equal(await result, undefined, change);
  }
});

test("delivered preparation captures methods and selectors and rejects active input without invoking it", async () => {
  const f = deliveredFixture(); let original = 0, changed = 0, traps = 0;
  const owner = {execute() {original++; return reply();}}, prepare = composeHeadlessAssetWindowDeliveredPreparation(owner, f.queue);
  const a = authority(), raw = structuredClone(f.request);
  a.stillAllowed = () => {owner.execute = () => {changed++; return reply();}; raw.commandId = "changed"; return true;};
  assert.ok(await prepare(raw, a)); assert.equal(original, 1); assert.equal(changed, 0);
  const active = new Proxy({}, {ownKeys() {traps++; throw new Error("private");}});
  assert.equal(await prepare(active, authority()), undefined);
  assert.equal(await prepare(f.request, active as HeadlessAssetWindowAuthority), undefined);
  const getter = Object.defineProperty({...f.request}, "sequence", {enumerable: true, get() {traps++; return 1;}});
  assert.equal(await prepare(getter, authority()), undefined);
  assert.equal(traps, 0); assert.equal(original, 1);
});
