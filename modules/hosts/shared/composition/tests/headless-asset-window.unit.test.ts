import assert from "node:assert/strict";
import test from "node:test";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_CONTRACT_VERSION, type HeadlessHostIncarnationId} from "../../../../contracts/headless";
import {composeHeadlessAssetWindowPreparation, type HeadlessAssetWindowAuthority} from "../headlessAssetWindow";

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
