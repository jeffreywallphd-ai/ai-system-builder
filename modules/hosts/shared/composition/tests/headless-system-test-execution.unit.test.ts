import assert from "node:assert/strict";
import {isDeepStrictEqual} from "node:util";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {systemTestExecutionFixture} from "./headless-system-test-execution.fixture";
import {composeHeadlessSystemTestExecution} from "../headlessSystemTestExecution";
import {HEADLESS_CONTRACT_VERSION, HEADLESS_SYSTEM_TEST_EVIDENCE_MEDIA_TYPE, type HeadlessSystemTestTaskRequest} from "../../../../contracts/headless";
import type {ComposeSystemBuildOptions} from "../composeSystemBuild";
import type {StructuredDocumentStore} from "../../../../adapters/persistence/shared";

function options(f: Awaited<ReturnType<typeof systemTestExecutionFixture>>, build: ComposeSystemBuildOptions = f.build) {
  return {...f.ownerOptions, hostIncarnationId: f.host,
    async authorizeTask(owner: Parameters<typeof f.policy>[0], scope: typeof f.testTarget.scope, _action: "read" | "cancel") {
      return isDeepStrictEqual(scope, f.testTarget.scope) && f.policy(owner);
    }, async getBuild() {return build;}};
}
function request(f: Awaited<ReturnType<typeof systemTestExecutionFixture>>, taskId: string): HeadlessSystemTestTaskRequest {
  return {version: HEADLESS_CONTRACT_VERSION, operation: "systems.test-task", input: {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId,
    selection: {kind: "task", taskId}}};
}
for (const [kind, storage] of [["Desktop", "Core"], ["Managed", "SQLite"]] as const)
test(`${kind}/${storage} executes an actual original secured build through approval, fixed cases and verified saved evidence`, async t => {
  const f = await systemTestExecutionFixture(t, kind, storage), service = composeHeadlessSystemTestExecution(options(f));
  try {
    const query = await f.approve(), writes = f.state.writes, originalBuild = structuredClone(await f.sourceRepository.readBuild(f.scope.workspaceId, f.built.buildId));
    const result = await service.runApproved(query, f.current); assert.equal(result.kind, "started", JSON.stringify(result));
    if (result.kind !== "started") assert.fail("A real owned task is required.");
    await service.waitForIdle();
    const task = await service.readTask(request(f, result.reference.taskId), f.testTarget.scope, f.current); assert.ok(task, "Original task must remain readable.");
    assert.equal(task.state, "succeeded", JSON.stringify(task)); assert.equal(task.report?.status, "completed");
    assert.deepEqual(task.report?.counts, {passed: 8, failed: 0, notApplicable: 0}); assert.equal(task.progress.completedCases, 8);
    assert.equal(task.cleanup, "confirmed"); assert.equal(task.report?.allocation.records, 0); assert.equal(task.report?.allocation.auditEntries, 0);
    assert.ok(task.evidence); assert.equal(task.evidence.mediaType, HEADLESS_SYSTEM_TEST_EVIDENCE_MEDIA_TYPE);
    const bytes = await f.artifacts.readVerified<Uint8Array>(f.scope.workspaceId, task.evidence), evidence = JSON.parse(new TextDecoder().decode(bytes));
    assert.equal(evidence.taskId, result.reference.taskId); assert.equal(evidence.fingerprint, query.target.fingerprint); assert.equal(evidence.report.sourceDigest, f.manifest.digest);
    assert.equal(bytes.byteLength, task.evidence.sizeBytes); assert.ok(bytes.byteLength <= 64 * 1024); assert.equal(f.state.writes, writes + 1);
    assert.deepEqual(await f.sourceRepository.readBuild(f.scope.workspaceId, f.built.buildId), originalBuild);
    assert.equal((await f.documents.listDocuments("system-data/records")).length, 0);
    const repeated = await service.runApproved(query, f.current); assert.equal(repeated.kind, "replayed");
    if (repeated.kind !== "replayed") assert.fail("Recorded outcome required."); assert.deepEqual(repeated.reference, result.reference);
    assert.equal(f.state.writes, writes + 1);
    const byPlan: HeadlessSystemTestTaskRequest = {...request(f, result.reference.taskId), input: {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId,
      selection: {kind: "plan-step", fingerprint: query.target.fingerprint, step: 1}}};
    assert.deepEqual(await service.readTask(byPlan, f.testTarget.scope, f.current), task);
    assert.equal(await service.readTask(byPlan, {...f.testTarget.scope, registeredClientId: randomUUID()}, f.current), undefined);
    f.state.allowed = false; assert.equal(await service.readTask(byPlan, f.testTarget.scope, f.current), undefined);
  } finally {service.closeAdmission(); await service.waitForIdle(); await f.cleanup();}
});

for (const [kind, storage] of [["Desktop", "Core"], ["Managed", "SQLite"]] as const)
test(`${kind}/${storage} policy withdrawal during intent writes rolls back all lineage before execution`, async t => {
  const f = await systemTestExecutionFixture(t, kind, storage), query = await f.approve(); let intercepted = 0;
  const documents: StructuredDocumentStore = {...f.platform,
    runInOwnedTransaction<T>(work: (owner: StructuredDocumentStore) => Promise<T>, beforeCommit: () => void) {
      return f.platform.runInOwnedTransaction!(owner => work({...owner,
        forOrganization(organizationId) {
          const partition = owner.forOrganization(organizationId);
          return {...partition, async writeDocument<V>(...args: Parameters<typeof partition.writeDocument<V>>) {
            const result = await partition.writeDocument<V>(...args);
            if (args[0] === "headless/system/test-task-counts") {intercepted++; f.state.allowed = false;}
            return result;
          }};
        },
      }), beforeCommit);
    },
  };
  const service = composeHeadlessSystemTestExecution({...options(f), documents}), writes = f.state.writes, resolves = f.counters.resolves;
  try {
    assert.equal((await service.runApproved(query, f.current)).kind, "unconfirmed"); await service.waitForIdle();
    assert.equal(intercepted, 1); assert.equal(f.state.writes, writes); assert.equal(f.counters.resolves, resolves);
    for (const namespace of ["headless/system/test-tasks", "headless/system/test-task-index", "headless/system/test-task-plan-index", "headless/system/test-task-counts"])
      assert.equal((await f.documents.listDocuments(namespace)).length, 0);
  } finally {service.closeAdmission(); await service.waitForIdle(); await f.cleanup();}
});

test("accepted tests retain independent custody after caller withdrawal and closed admission", async t => {
  const f = await systemTestExecutionFixture(t); let release!: () => void, reached!: () => void, caller = true;
  const held = new Promise<void>(resolve => {release = resolve;}), atManifest = new Promise<void>(resolve => {reached = resolve;});
  const build = {...f.build, artifacts: {...f.build.artifacts, async readVerified<T>(workspace: Parameters<typeof f.artifacts.readVerified>[0], descriptor: Parameters<typeof f.artifacts.readVerified>[1]) {
    if (descriptor.kind === "manifest") {reached(); await held;} return f.artifacts.readVerified<T>(workspace, descriptor);
  }}};
  const service = composeHeadlessSystemTestExecution(options(f, build));
  try {
    const query = await f.approve(), result = await service.runApproved(query, () => caller); assert.equal(result.kind, "started");
    if (result.kind !== "started") assert.fail("Owned task required."); await atManifest;
    const active = await service.readTask(request(f, result.reference.taskId), f.testTarget.scope, () => true); assert.equal(active?.state, "running");
    caller = false; service.closeAdmission(); assert.equal((await service.runApproved(query, () => true)).kind, "denied");
    let drained = false; const draining = service.waitForIdle().then(() => {drained = true;}); await Promise.resolve(); assert.equal(drained, false);
    release(); await draining;
    assert.equal((await service.readTask(request(f, result.reference.taskId), f.testTarget.scope, () => true))?.state, "succeeded");
    assert.equal(await service.readTask(request(f, result.reference.taskId), f.testTarget.scope, () => caller), undefined);
  } finally {release(); service.closeAdmission(); await service.waitForIdle(); await f.cleanup();}
});

test("explicit owned Stop stays pending until the original source call retires and does not require renewed approval", async t => {
  const f = await systemTestExecutionFixture(t); let release!: () => void, reached!: () => void;
  const held = new Promise<void>(resolve => {release = resolve;}), atManifest = new Promise<void>(resolve => {reached = resolve;});
  const build = {...f.build, artifacts: {...f.build.artifacts, async readVerified<T>(workspace: Parameters<typeof f.artifacts.readVerified>[0], descriptor: Parameters<typeof f.artifacts.readVerified>[1]) {
    if (descriptor.kind === "manifest") {reached(); await held;} return f.artifacts.readVerified<T>(workspace, descriptor);
  }}};
  const service = composeHeadlessSystemTestExecution(options(f, build));
  try {
    const query = await f.approve(), started = await service.runApproved(query, f.current); assert.equal(started.kind, "started");
    if (started.kind !== "started") assert.fail("Owned task required."); await atManifest;
    f.state.now += 10000000;
    const cancel = {version: HEADLESS_CONTRACT_VERSION, operation: "systems.cancel-test", input: {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId,
      fingerprint: query.target.fingerprint, approvalRevision: query.approvalRevision, step: 1, taskId: started.reference.taskId}};
    const acknowledged = await service.cancelTask(cancel, f.testTarget.scope, f.current); assert.equal(acknowledged?.cancellationRequested, true);
    assert.equal(acknowledged?.state, "running"); assert.equal(acknowledged?.cleanup, "pending");
    assert.equal(await service.cancelTask({...cancel, input: {...cancel.input, taskId: randomUUID()}}, f.testTarget.scope, f.current), undefined);
    release(); await service.waitForIdle();
    const final = await service.readTask(request(f, started.reference.taskId), f.testTarget.scope, f.current);
    assert.equal(final?.state, "cancelled", JSON.stringify(final)); assert.equal(final?.cleanup, "confirmed"); assert.equal(final?.report, null);
    assert.equal((await service.runApproved(query, f.current)).kind, "denied");
  } finally {release(); service.closeAdmission(); await service.waitForIdle(); await f.cleanup();}
});

test("corrupt evidence readback retains actual completed cases without promoting task success", async t => {
  const f = await systemTestExecutionFixture(t);
  const build = {...f.build, artifacts: {...f.build.artifacts, async readVerified<T>(workspace: Parameters<typeof f.artifacts.readVerified>[0], descriptor: Parameters<typeof f.artifacts.readVerified>[1]) {
    const bytes = await f.artifacts.readVerified<T>(workspace, descriptor);
    return descriptor.kind === "evidence" && descriptor.mediaType === HEADLESS_SYSTEM_TEST_EVIDENCE_MEDIA_TYPE ? new Uint8Array([0]) as T : bytes;
  }}};
  const service = composeHeadlessSystemTestExecution(options(f, build));
  try {
    const query = await f.approve(), result = await service.runApproved(query, f.current); assert.equal(result.kind, "started");
    if (result.kind !== "started") assert.fail("Owned task required."); await service.waitForIdle();
    const final = await service.readTask(request(f, result.reference.taskId), f.testTarget.scope, f.current);
    assert.equal(final?.state, "failed", JSON.stringify(final)); assert.equal(final?.diagnostic, "evidence");
    assert.equal(final?.report?.status, "completed"); assert.equal(final?.report?.counts.passed, 8); assert.equal(final?.evidence, null); assert.equal(final?.cleanup, "confirmed");
  } finally {service.closeAdmission(); await service.waitForIdle(); await f.cleanup();}
});

test("late source withdrawal retains executed case facts and fails the task without saving qualified evidence", async t => {
  const f = await systemTestExecutionFixture(t); let reads = 0;
  const documents = {...f.build.documents, async readDocument<T>(namespace: string, key: string) {
    const record = await f.build.documents.readDocument<T>(namespace, key);
    if (namespace === "system-build/builds" && ++reads === 2 && record) {
      const value = record.value as {revision: number}; return {...record, value: {...value, revision: value.revision + 1} as T};
    }
    return record;
  }};
  const service = composeHeadlessSystemTestExecution(options(f, {...f.build, documents}));
  try {
    const query = await f.approve(), writes = f.state.writes, result = await service.runApproved(query, f.current); assert.equal(result.kind, "started");
    if (result.kind !== "started") assert.fail("Owned task required."); await service.waitForIdle();
    const final = await service.readTask(request(f, result.reference.taskId), f.testTarget.scope, f.current);
    assert.equal(final?.state, "failed", JSON.stringify(final)); assert.equal(final?.diagnostic, "build-recheck");
    assert.equal(final?.report?.status, "completed"); assert.equal(final?.report?.counts.passed, 8); assert.equal(final?.evidence, null);
    assert.equal(f.state.writes, writes);
  } finally {service.closeAdmission(); await service.waitForIdle(); await f.cleanup();}
});

test("original policy receivers and methods are captured before admission waits or replacement", async t => {
  const f = await systemTestExecutionFixture(t), settings = options(f);
  const authorize = settings.authorize, validate = settings.validate, taskPolicy = settings.authorizeTask;
  let policies = 0, validations = 0;
  settings.authorize = async function (...args) {assert.equal(this, settings); policies++; return authorize(...args);};
  settings.validate = async function (...args) {assert.equal(this, settings); validations++; return validate(...args);};
  settings.authorizeTask = async function (...args) {assert.equal(this, settings); return taskPolicy(...args);};
  settings.getBuild = async function () {assert.equal(this, settings); return f.build;};
  const service = composeHeadlessSystemTestExecution(settings);
  settings.authorize = async () => false; settings.validate = async () => false;
  settings.authorizeTask = async () => false; settings.getBuild = async () => {throw Error("Replaced method must not run.");};
  try {
    const query = await f.approve(), result = await service.runApproved(query, f.current); assert.equal(result.kind, "started");
    if (result.kind !== "started") assert.fail("Owned task required."); await service.waitForIdle();
    assert.equal((await service.readTask(request(f, result.reference.taskId), f.testTarget.scope, f.current))?.state, "succeeded");
    assert.equal((await service.runApproved(query, f.current)).kind, "replayed");
    assert.ok(policies > 0); assert.equal(validations, 2);
  } finally {service.closeAdmission(); await service.waitForIdle(); await f.cleanup();}
});

test("recorded intent without a live owned job stays unconfirmed and cannot be adopted", async t => {
  const f = await systemTestExecutionFixture(t); let factories = 0;
  const service = composeHeadlessSystemTestExecution({...options(f), async getBuild() {factories++; return f.build;}});
  try {
    const query = await f.approve(), intent = await f.owner.record(query, f.current); assert.equal(intent.kind, "new");
    if (!("record" in intent)) assert.fail("Original intent required.");
    const result = await service.runApproved(query, f.current); assert.equal(result.kind, "unconfirmed");
    assert.equal(factories, 0);
    const view = await service.readTask(request(f, intent.record.task.taskId), f.testTarget.scope, f.current);
    assert.equal(view?.state, "unconfirmed"); assert.equal(view?.report, null); assert.equal(view?.evidence, null);
    const cancel = {version: HEADLESS_CONTRACT_VERSION, operation: "systems.cancel-test", input: {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId,
      fingerprint: query.target.fingerprint, approvalRevision: query.approvalRevision, step: 1, taskId: intent.record.task.taskId}};
    assert.equal((await service.cancelTask(cancel, f.testTarget.scope, f.current))?.state, "unconfirmed");
    assert.equal(factories, 0);
  } finally {service.closeAdmission(); await service.waitForIdle(); await f.cleanup();}
});

test("operation selection adds the Root fence before any test factory or intent and applies to replay", async t => {
  const f = await systemTestExecutionFixture(t); let selected = false, operationCurrent = false, factories = 0;
  const service = composeHeadlessSystemTestExecution({...options(f), async getBuild() {factories++; return f.build;}});
  const current = () => f.current() && (!selected || operationCurrent);
  try {
    const query = await f.approve();
    assert.equal((await service.runApproved(query, current, () => {selected = true;})).kind, "denied");
    assert.equal(selected, true); assert.equal(factories, 0); assert.equal((await f.documents.listDocuments("headless/system/test-tasks")).length, 0);
    selected = false; operationCurrent = true;
    const started = await service.runApproved(query, current, () => {selected = true;}); assert.equal(started.kind, "started");
    await service.waitForIdle(); assert.equal(factories, 1);
    selected = false; assert.equal((await service.runApproved(query, current, () => {selected = true;})).kind, "replayed"); assert.equal(selected, true);
    const ordinary = {...f.proposal, steps: [{operation: "systems.rename", systemId: f.record.systemId, baseRecordRevision: f.record.revision, baseRevisionId: f.saved.revisionId,
      name: "Synthetic sibling", idempotencyKey: randomUUID()}]};
    const other = await f.approve("whole-plan", 1, ordinary as unknown as typeof f.proposal); selected = false;
    assert.equal((await service.runApproved(other, current, () => {selected = true;})).kind, "other"); assert.equal(selected, false);
    assert.equal(factories, 1);
  } finally {service.closeAdmission(); await service.waitForIdle(); await f.cleanup();}
});

test("committed intent with a held then lost acknowledgement never projects admission as execution custody", async t => {
  const f = await systemTestExecutionFixture(t), query = await f.approve(); let release!: () => void, reached!: () => void;
  const held = new Promise<void>(resolve => {release = resolve;}), atCommit = new Promise<void>(resolve => {reached = resolve;});
  const documents: StructuredDocumentStore = {...f.platform,
    async runInOwnedTransaction<T>(work: (owner: StructuredDocumentStore) => Promise<T>, beforeCommit: () => void) {
      let wroteIntent = false;
      const result = await f.platform.runInOwnedTransaction!(owner => work({...owner,
        forOrganization(organizationId) {
          const partition = owner.forOrganization(organizationId);
          return {...partition, async writeDocument<V>(...args: Parameters<typeof partition.writeDocument<V>>) {
            const value = await partition.writeDocument<V>(...args);
            if (args[0] === "headless/system/test-task-counts") wroteIntent = true;
            return value;
          }};
        },
      }), beforeCommit);
      if (wroteIntent) {reached(); await held; throw Error("Synthetic lost commit acknowledgement.");}
      return result;
    },
  };
  const service = composeHeadlessSystemTestExecution({...options(f), documents}), writes = f.state.writes, resolves = f.counters.resolves;
  try {
    const starting = service.runApproved(query, f.current); await atCommit;
    const repeated = await service.runApproved(query, f.current); assert.equal(repeated.kind, "unconfirmed");
    if (repeated.kind !== "unconfirmed" || !repeated.reference) assert.fail("Recorded intent reference required.");
    assert.equal((await service.readTask(request(f, repeated.reference.taskId), f.testTarget.scope, f.current))?.state, "unconfirmed");
    release(); assert.equal((await starting).kind, "unconfirmed"); await service.waitForIdle();
    const final = await service.readTask(request(f, repeated.reference.taskId), f.testTarget.scope, f.current);
    assert.equal(final?.state, "unconfirmed"); assert.equal(final?.report, null); assert.equal(final?.evidence, null);
    assert.equal(f.state.writes, writes); assert.equal(f.counters.resolves, resolves);
    assert.equal((await service.runApproved(query, f.current)).kind, "unconfirmed");
    assert.equal((await f.documents.listDocuments("headless/system/test-tasks")).length, 1);
  } finally {release(); service.closeAdmission(); await service.waitForIdle(); await f.cleanup();}
});

test("duplicate active calls reuse one job and another authorized plan waits for the single execution slot", async t => {
  const f = await systemTestExecutionFixture(t); let release!: () => void, reached!: () => void;
  const held = new Promise<void>(resolve => {release = resolve;}), atManifest = new Promise<void>(resolve => {reached = resolve;});
  const build = {...f.build, artifacts: {...f.build.artifacts, async readVerified<T>(workspace: Parameters<typeof f.artifacts.readVerified>[0], descriptor: Parameters<typeof f.artifacts.readVerified>[1]) {
    if (descriptor.kind === "manifest") {reached(); await held;} return f.artifacts.readVerified<T>(workspace, descriptor);
  }}};
  const service = composeHeadlessSystemTestExecution(options(f, build));
  try {
    const query = await f.approve(), second = await f.approve("whole-plan", 1, {...f.proposal, steps: [{...f.proposal.steps[0], idempotencyKey: randomUUID()}]});
    const result = await service.runApproved(query, f.current); assert.equal(result.kind, "started");
    if (result.kind !== "started") assert.fail("Owned task required."); await atManifest;
    const repeated = await service.runApproved(query, f.current); assert.equal(repeated.kind, "replayed");
    if (repeated.kind !== "replayed") assert.fail("Original live task required."); assert.deepEqual(repeated.reference, result.reference);
    assert.equal((await service.runApproved(second, f.current)).kind, "busy");
    assert.equal((await service.runApproved({...second, target: {...second.target, fingerprint: "f".repeat(64)}}, f.current)).kind, "denied");
    assert.equal((await f.documents.listDocuments("headless/system/test-tasks")).length, 1);
    release(); await service.waitForIdle();
    const after = await service.runApproved(second, f.current); assert.equal(after.kind, "started"); await service.waitForIdle();
    assert.equal((await f.documents.listDocuments("headless/system/test-tasks")).length, 2);
  } finally {release(); service.closeAdmission(); await service.waitForIdle(); await f.cleanup();}
});
