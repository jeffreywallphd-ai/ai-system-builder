import assert from "node:assert/strict";
import test from "node:test";
import {HEADLESS_PUBLISHED_SYSTEM_LIFECYCLE_READ_SCOPES, HEADLESS_SYSTEM_OPERATION_SCOPES, type HeadlessReadRequest} from "../../../../contracts/headless";
import {composeHeadlessSystemOperationRead} from "../headlessSystemOperationRead";
import {publicSystemOperationReadFixture} from "./headless-system-operation-public-read.fixture";

for (const kind of ["Desktop", "Managed"] as const) for (const storage of ["Core", "SQLite"] as const)
test(`${kind}/${storage} public status and exact action proposals use original readonly owners without native effects`, async t => {
  const f = await publicSystemOperationReadFixture(t, storage, kind);
  try {
    const status = await f.read(f.statusQuery); assert.ok(status.ok && status.operation === "systems.read-lifecycle", JSON.stringify(status));
    assert.equal(status.value.state, "not-installed"); assert.deepEqual(status.value.eligibleActions, ["install"]);
    assert.equal(status.value.operationalAuthority, "not-granted");
    assert.ok(f.readState.scopes.some(scopes => JSON.stringify(scopes) === JSON.stringify(HEADLESS_PUBLISHED_SYSTEM_LIFECYCLE_READ_SCOPES.filter(s => s !== "model:read"))));
    const prepared = await f.read(f.prepareQuery); assert.ok(prepared.ok && prepared.operation === "systems.prepare-operation", JSON.stringify(prepared));
    assert.equal(prepared.value.proposal.request.input.releaseId, f.release.releaseId);
    assert.equal(prepared.value.proposal.request.input.action, "install"); assert.equal(prepared.value.approval, "required");
    assert.equal(prepared.value.artifactIntegrity, "not-checked"); assert.equal(prepared.value.executionReadiness, "not-checked");
    assert.equal(prepared.value.summary.windowAuthority, "not-granted");
    assert.deepEqual(prepared.value.requiredScopes, HEADLESS_SYSTEM_OPERATION_SCOPES.filter(s => s !== "model:read"));
    assert.equal(f.readState.writes, 0); assert.deepEqual(f.operationState.calls, []);
    assert.doesNotMatch(JSON.stringify([status, prepared]), /launchDescriptor|allowedSecretReferences|installationPolicy|sourceCode|PRIVATE/);
    const describe = {version: f.statusQuery.version, operation: "host.describe", input: {}} as HeadlessReadRequest;
    const listed = kind === "Desktop" ? await f.desktopRead(describe, f.getGrant) : await f.managedRead(describe, f.registration, f.readCurrent);
    assert.ok(listed.ok && listed.operation === "host.describe"); assert.ok(listed.value.operations.includes("systems.prepare-operation"));
    f.readState.planning = false;
    assert.deepEqual(await f.read(f.statusQuery), {ok: false, code: "headless.forbidden"});
    const ordinary = kind === "Desktop" ? await f.desktopRead(describe, f.getGrant) : await f.managedRead(describe, {...f.registration, purpose: "agent"}, f.readCurrent);
    assert.ok(ordinary.ok && ordinary.operation === "host.describe"); assert.ok(!ordinary.value.operations.includes("systems.read-lifecycle"));
  } finally {await f.cleanup();}
});

for (const kind of ["Desktop", "Managed"] as const)
test(`${kind} missing factories, revoked permission, changed client and late response fail closed`, async t => {
  const f = await publicSystemOperationReadFixture(t, "SQLite", kind);
  const denied = {ok: false, code: "headless.forbidden"};
  try {
    const absent = f.readers(false);
    const result = kind === "Desktop" ? await absent.desktopRead(f.statusQuery, f.getGrant) : await absent.managedRead(f.statusQuery, f.registration, f.readCurrent);
    assert.deepEqual(result, {ok: false, code: "headless.unsupported-operation"}); assert.equal(f.readState.factories, 0);
    f.readState.allowed = false; assert.deepEqual(await f.read(f.prepareQuery), denied); assert.equal(f.readState.factories, 0); f.readState.allowed = true;
    const foreign = {...f.statusQuery, input: {...f.statusQuery.input, workspaceId: "workspace.foreign"}} as typeof f.statusQuery;
    assert.deepEqual(await f.read(foreign), denied); assert.equal(f.readState.factories, 0);
    f.readState.onFactory = () => {f.readState.live = false;}; assert.deepEqual(await f.read(f.prepareQuery), denied);
    f.readState.live = true; f.readState.onFactory = undefined;
    f.readState.onReply = reply => {f.readState.live = false; return reply;}; assert.deepEqual(await f.read(f.statusQuery), denied);
    f.readState.live = true; f.readState.onReply = reply => ({...reply as object, value: {privatePath: "synthetic"}});
    assert.deepEqual(await f.read(f.statusQuery), {ok: false, code: "headless.unavailable"});
    f.readState.onReply = undefined;
    if (kind === "Managed") {
      const supplied = {...f.registration}; f.readState.onFactory = () => {supplied.registeredClientId = "a2e766a0-648a-42d8-84bb-fafc4d197069";};
      assert.deepEqual(await f.managedRead(f.statusQuery, supplied, f.readCurrent), denied);
    } else {
      const grant = await f.getGrant(); f.readState.onFactory = () => {grant.registeredClientId = "a2e766a0-648a-42d8-84bb-fafc4d197069";};
      assert.deepEqual(await f.desktopRead(f.statusQuery, async () => grant), denied);
    }
    assert.equal(f.readState.writes, 0); assert.deepEqual(f.operationState.calls, []);
  } finally {await f.cleanup();}
});

test("Node ingress rejects proxies/accessors before traps, factory calls or authority effects", async () => {
  let effects = 0;
  const read = composeHeadlessSystemOperationRead({hostIncarnationId: "d4a0b57c-6cf9-4f82-8b8a-e0e7b3b4e10a" as never,
    getMetadata: async () => {effects++; throw Error("Unexpected factory.");}, workspaces: {async readWorkspace() {effects++; return undefined;}},
    authorization: {async authorizeWorkspaceOperation() {effects++;}}});
  const proxy = new Proxy({}, {ownKeys() {effects++; throw Error("Unexpected trap.");}, get() {effects++; throw Error("Unexpected trap.");}, getPrototypeOf() {effects++; throw Error("Unexpected trap.");}});
  assert.deepEqual(await read(proxy as never, proxy as never), {ok: false, code: "headless.invalid-request"});
  const active = Object.defineProperty({}, "operation", {enumerable: true, get() {effects++; return "systems.read-lifecycle";}});
  assert.deepEqual(await read(active as never, proxy as never), {ok: false, code: "headless.invalid-request"});
  assert.equal(effects, 0);
});
