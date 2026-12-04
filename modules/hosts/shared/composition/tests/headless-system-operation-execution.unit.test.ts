import assert from "node:assert/strict";
import test from "node:test";
import {systemOperationExecutionFixture} from "./headless-system-operation-execution.fixture";
import {composeHeadlessSystemOperationExecution} from "../headlessSystemOperationExecution";
import {createStructuredSystemBuilderRepository} from "../../../../adapters/persistence/system-builder";
import {headlessPreparedSystemOperationForPlan, type HeadlessSystemResourceReference} from "../../../../contracts/headless";
import {normalizeSystemBuildDigest} from "../../../../contracts/system-build";
import {systemOperationDigest} from "../headlessSystemOperationCustody";

/** Controlled declared-resource projection isolates current resource permission.
 * Original commands/records remain real; this is not Model metadata/runtime qualification. */
async function declaredResourceExecution(f: Awaited<ReturnType<typeof systemOperationExecutionFixture>>, permission: {allowed: boolean; calls: number}) {
  const resource: HeadlessSystemResourceReference = {instanceId: "controlled.model", kind: "model-record", modelRecordId: "controlled.model-record",
    modelRevisionDigest: normalizeSystemBuildDigest("sha256:" + "a".repeat(64))}, original = await f.operationRequest("install"),
    request = {...original.request, input: {...original.request.input, resources: [resource]}},
    effect = {...original, request, target: {...original.target, fingerprint: systemOperationDigest(request)}};
  const execution = composeHeadlessSystemOperationExecution({...f.operationOptions,
    async prepare() {return headlessPreparedSystemOperationForPlan(request);},
    resourceAccess: {async authorize(owner, selected, workspaceId, actual) {
      assert.equal(owner.organizationId, undefined); assert.equal(owner.runInOwnedTransaction, undefined);
      assert.equal(workspaceId, f.scope.workspaceId); assert.deepEqual(selected, effect); assert.deepEqual(actual, resource); assert.ok(Object.isFrozen(actual));
      permission.calls++; if (!permission.allowed) throw Error("PRIVATE resource permission ended");
    }},
    getInputs(owner, selected, observe) {
      const reader = f.operationOptions.getInputs(owner, selected, observe);
      return {async execute(query, authority) {
        const result = await reader.execute(query, authority);
        if (!result.ok || result.value.kind !== "release") return result;
        await observe(f.scope.workspaceId, resource); return {...result, value: {...result.value, resources: [resource]}};
      }};
    },
  });
  return {execution, effect};
}

for (const kind of ["Desktop", "Managed"] as const) for (const storage of ["Core", "SQLite"] as const) {
  test(`${kind}/${storage} executes six original lifecycle actions, retains data, and replays without effects`, async t => {
    const f = await systemOperationExecutionFixture(t, storage, kind), observations = [];
    try {
      for (const [action, expected] of [["install", "active-stopped"], ["start", "running"], ["stop", "active-stopped"],
        ["deactivate", "inactive-stopped"], ["activate", "active-stopped"], ["uninstall", "not-installed"]] as const) {
        const request = await f.operationRequest(action), result = await f.operations.runApproved(request, () => f.operationState.live);
        assert.equal(result.kind, "completed", JSON.stringify({action, result}));
        if (result.kind !== "completed") return;
        assert.equal(result.outcome, "succeeded"); assert.equal(result.reference.lifecycle.state, expected);
        assert.equal(result.reference.windowAuthority, "not-granted"); assert.equal(result.reference.observation, "at-operation-completion");
        assert.doesNotMatch(JSON.stringify(result), /launchDescriptor|dataBindingId|diagnostics|PRIVATE/);
        const count = f.operationState.calls.length;
        assert.deepEqual(await f.operations.runApproved(request, () => true), {...result, kind: "replayed"});
        assert.equal(f.operationState.calls.length, count); observations.push({request, result});
      }
      // Replays preserve historical completion even after the live state changed.
      const first = observations[0]; assert.deepEqual(await f.operations.runApproved(first.request, () => true), {...first.result, kind: "replayed"});
      const instances = await f.ordinary().runtimeInstanceRepository.listRuntimeInstances(f.scope.organizationId, f.scope.workspaceId);
      assert.equal(instances.length, 1); assert.equal(instances[0].status, "retained");
      assert.equal(f.operationState.calls.filter(n => n === "database.provision").length, 1);
      assert.equal(f.operationState.calls.filter(n => n === "database.retain").length, 1);
      // Ordinary headed composition retains its existing behavior and owner.
      const status = await f.ordinary().publishedLifecycle!.read.execute({organizationId: f.scope.organizationId, workspaceId: f.scope.workspaceId,
        actorId: f.scope.principalId, releaseId: f.release.releaseId}); assert.ok(status.ok); assert.equal(status.value.state, "not-installed");
    } finally {await f.cleanup();}
  });
}

for (const storage of ["Core", "SQLite"] as const) {
  test(`${storage} archived source during a runtime check prevents all later effects`, async t => {
    const f = await systemOperationExecutionFixture(t, storage);
    try {
      const request = await f.operationRequest("install"), systems = createStructuredSystemBuilderRepository(f.platform.forOrganization(f.scope.organizationId));
      let archived = false, count = 0;
      f.operationState.hook = async name => {
        if (name === "runtime.inspect" && !archived) {
          const record = await systems.readRecord(f.scope.workspaceId, f.built.systemId); assert.ok(record);
          await systems.updateRecord({...record, status: "archived", revision: record.revision + 1}, record.revision);
          archived = true; count = f.operationState.calls.length;
        }
      };
      assert.equal((await f.operations.runApproved(request, () => true)).kind, "unconfirmed");
      assert.equal(archived, true); assert.deepEqual(f.operationState.calls.slice(count), []);
    } finally {await f.cleanup();}
  });
  test(`${storage} a lost mutating reply stays uncertain and prevents another command`, async t => {
    const f = await systemOperationExecutionFixture(t, storage);
    let execution: ReturnType<typeof composeHeadlessSystemOperationExecution> | undefined;
    try {
      assert.equal((await f.operations.runApproved(await f.operationRequest("install"), () => true)).kind, "completed");
      let starts = 0;
      execution = composeHeadlessSystemOperationExecution({...f.operationOptions, runtime: {...f.operationOptions.runtime, async start(...args) {
        await f.operationOptions.runtime.start(...args); starts++; throw Error("PRIVATE lost native reply");
      }}});
      const request = await f.operationRequest("start");
      assert.equal((await execution.runApproved(request, () => true)).kind, "unconfirmed");
      assert.equal((await execution.runApproved(request, () => true)).kind, "unconfirmed");
      assert.equal((await execution.runApproved(await f.operationRequest("stop"), () => true)).kind, "busy");
      assert.equal(starts, 1);
      assert.equal((await f.platform.forOrganization(f.scope.organizationId).listDocuments("headless/system-operations/original-results")).length, 1);
    } finally {await execution?.waitForIdle(); await f.cleanup();}
  });
  test(`${storage} known pre-issue denial uses only its live reserved cancellation`, async t => {
    const f = await systemOperationExecutionFixture(t, storage); let count = 0;
    const execution = composeHeadlessSystemOperationExecution({...f.operationOptions, async prepare(...args) {
      return ++count === 2 ? undefined : f.operationOptions.prepare(...args);
    }});
    try {
      assert.equal((await execution.runApproved(await f.operationRequest("install"), () => true)).kind, "not-started");
      assert.deepEqual(f.operationState.calls, []);
      assert.equal((await f.operations.runApproved(await f.operationRequest("install"), () => true)).kind, "completed");
    } finally {await execution.waitForIdle(); await f.cleanup();}
  });
  test(`${storage} rejects simultaneous duplicate commands and preserves uncertain commands without retry`, async t => {
    const f = await systemOperationExecutionFixture(t, storage);
    try {
      const request = await f.operationRequest("install"), results = await Promise.all([f.operations.runApproved(request, () => true), f.operations.runApproved(request, () => true)]);
      assert.equal(results.filter(r => r.kind === "completed").length, 1, JSON.stringify(results));
      assert.equal(f.operationState.calls.filter(n => n === "database.provision").length, 1);
      const start = await f.operationRequest("start"); f.operationState.hook = name => {if (name === "runtime.start") f.operationState.live = false;};
      assert.equal((await f.operations.runApproved(start, () => f.operationState.live)).kind, "denied");
      const count = f.operationState.calls.length; f.operationState.live = true; f.operationState.hook = undefined;
      assert.equal((await f.operations.runApproved(start, () => true)).kind, "unconfirmed"); assert.equal(f.operationState.calls.length, count);
    } finally {await f.cleanup();}
  });
  test(`${storage} records an original failed activation, retains its evidence, and denies revoked replay`, async t => {
    const f = await systemOperationExecutionFixture(t, storage);
    try {
      const request = await f.operationRequest("install"); f.operationState.failActivation = true;
      const result = await f.operations.runApproved(request, () => true); assert.equal(result.kind, "completed", JSON.stringify(result));
      if (result.kind !== "completed") return;
      assert.equal(result.outcome, "failed"); assert.equal(result.reference.lifecycle.state, "inactive-stopped");
      const deployments = await f.ordinary().repository.listDeployments(f.scope.organizationId, f.scope.workspaceId);
      assert.equal(deployments.length, 1); assert.equal(deployments[0].status, "failed");
      assert.doesNotMatch(JSON.stringify(result), /PRIVATE/);
      const count = f.operationState.calls.length; assert.deepEqual(await f.operations.runApproved(request, () => true), {...result, kind: "replayed"});
      assert.equal(f.operationState.calls.length, count); f.operationState.allowed = false;
      assert.equal((await f.operations.runApproved(request, () => true)).kind, "denied"); assert.equal(f.operationState.calls.length, count);
    } finally {await f.cleanup();}
  });
}

test("active private configuration and active requests deny without executing getters or traps", async () => {
  let reads = 0; const active = () => {reads++; throw Error("PRIVATE");};
  for (const raw of [new Proxy({}, {ownKeys: active}), Object.defineProperty({}, "documents", {enumerable: true, get: active})])
    assert.throws(() => composeHeadlessSystemOperationExecution(raw as never));
  assert.equal(reads, 0);
});

test("invalid or active requests deny before admission and native effects", async t => {
  const f = await systemOperationExecutionFixture(t, "Core");
  try {
    let reads = 0; const active = () => {reads++; throw Error("PRIVATE");};
    for (const input of [{}, new Proxy({}, {ownKeys: active, getPrototypeOf: active}), Object.defineProperty({}, "request", {enumerable: true, get: active})])
      assert.deepEqual(await f.operations.runApproved(input, () => true), {kind: "denied"});
    assert.equal(reads, 0); assert.deepEqual(f.operationState.calls, []);
    assert.equal((await f.platform.forOrganization(f.scope.organizationId).listDocuments("headless/system-operations/attempts")).length, 0);
  } finally {await f.cleanup();}
});

test("current resource permission is required for both execution and historical replay", async t => {
  const f = await systemOperationExecutionFixture(t, "Core"), permission = {allowed: true, calls: 0}, r = await declaredResourceExecution(f, permission);
  try {
    const result = await r.execution.runApproved(r.effect, () => true); assert.equal(result.kind, "completed", JSON.stringify(result)); assert.ok(permission.calls > 0);
    const calls = f.operationState.calls.length; permission.allowed = false;
    assert.deepEqual(await r.execution.runApproved(r.effect, () => true), {kind: "denied"}); assert.equal(f.operationState.calls.length, calls);
  } finally {await r.execution.waitForIdle(); await f.cleanup();}
});

test("resource permission lost during inspection prevents later native effects", async t => {
  const f = await systemOperationExecutionFixture(t, "Core"), permission = {allowed: true, calls: 0}, r = await declaredResourceExecution(f, permission);
  try {
    let count = 0;
    f.operationState.hook = name => {if (name === "runtime.inspect") {permission.allowed = false; count = f.operationState.calls.length;}};
    assert.equal((await r.execution.runApproved(r.effect, () => true)).kind, "unconfirmed"); assert.ok(count > 0);
    assert.deepEqual(f.operationState.calls.slice(count), []);
  } finally {await r.execution.waitForIdle(); await f.cleanup();}
});
