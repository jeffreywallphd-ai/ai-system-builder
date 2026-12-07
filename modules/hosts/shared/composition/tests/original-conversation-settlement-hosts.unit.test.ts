import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import test from "node:test";
import ts from "typescript";
import {OwnedTaskReconcilerService} from "../../../../application/services/runtime/owned-task-reconciler.service";
import {createPythonConversationalTextGenerationInvocationAdapter} from "../../../../adapters/runtime/conversational-text-generation";
import {createManagedConversationRuntime} from "../../../server/composition/composeManagedHeadlessConversation";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import type {PythonRuntimePort, PreparedPythonConversationTask, PythonConversationTaskAdmission} from "../../../../application/ports/runtime";
import {PYTHON_RUNTIME_TASK_TIMEOUTS} from "../../../../adapters/runtime/python/pythonRuntimeTaskTimeoutPolicy";

const workspaceId = createWorkspaceId("workspace.original-conversation"), organizationId = createOrganizationId("org.original-conversation");
const source = {workspaceId, conversationSessionId: "session.original", sourceExecutionPlanId: "execution.plan.1",
  sourceCompositionPlanId: "composition.plan.1", sourceRuntimeReadinessBindingId: "readiness.binding.1", executionApprovalId: "approval.1", runtimeReferenceId: "runtime.reference.1"};
const runtime = {runtimeId: "python-sidecar", capabilityKind: "text-generation" as const, runtimeReferenceId: source.runtimeReferenceId, selectedModelRecordId: "model.original"};
const request = () => ({source, runtime, context: {contextKind: "protected-conversational-invocation" as const,
  source, runtime, userTurnContent: "Synthetic input"}});
const deferred = () => {let release!: () => void; const promise = new Promise<void>(r => {release = r;}); return {promise, release};};

function fixture(managed: boolean) {
  const reconciler = new OwnedTaskReconcilerService();
  let current = true, physical = false, starts = 0, refreshes = 0, reads = 0, startup = 0;
  let readHook: (() => Promise<void>) | undefined;
  let startHook: (() => Promise<void>) | undefined;
  let capturedAdmission: PythonConversationTaskAdmission | undefined;
  const cap: PreparedPythonConversationTask = {
    async start() {
      assert.equal(this, cap); assert.equal(reconciler.status.pending, 1, "Lifecycle observation must precede POST.");
      capturedAdmission!.assertCurrent(); starts++;
      await startHook?.();
      return {requestId: "original", taskType: "conversation-text-generation", status: "running", accepted: true};
    },
    async read() {assert.equal(this, cap); reads++; await readHook?.(); return {requestId: "original", taskType: "conversation-text-generation",
      status: "succeeded", data: {assistantResponseText: "Synthetic original result"}};},
    async cancel() {assert.equal(this, cap); return {requestId: "original", status: "running", cancelled: false};},
    isSettled() {assert.equal(this, cap); return physical;},
    async refreshSettlement() {assert.equal(this, cap); refreshes++; return physical;},
    releaseUnused() {assert.equal(this, cap); return starts === 0;},
  };
  const forbidden = async (): Promise<never> => {assert.fail("No alternate legacy model dispatch.");};
  const original: PythonRuntimePort = {startTask: forbidden, readTaskStatus: forbidden, cancelTask: forbidden,
    getHealthStatus: forbidden, getCapabilities: forbidden, ensureModelDownloaded: forbidden, resolveModelDownloadTaskResult: forbidden,
    getModelStatus: forbidden, unloadModels: forbidden,
    async prepareConversationTask(command, admission) {
      assert.equal(reconciler.status.pending, 1); assert.equal(command.metadata?.workspaceId, workspaceId);
      assert.equal(command.metadata?.organizationId, managed ? organizationId : undefined);
      capturedAdmission = admission; return cap;
    }};
  const port = managed ? createManagedConversationRuntime({originalRuntime: original, organizationId, workspaceId,
    sessionId: source.conversationSessionId, startInstalledWorker: async () => {startup++;}, isCurrent: () => current,
    isHostCurrent: () => true, stillAllowed: async () => current}) : original;
  const registry = {listModels: async () => ({models: []}), getModelRecord: async () => ({workspaceId,
    modelRecordId: runtime.selectedModelRecordId, displayName: "Synthetic chat", source: "local", lifecycleStatus: "validated",
    artifactForm: "full-model", provider: "huggingface", modelId: "fixture/model", taskTags: ["chat"],
    validationStatus: "valid", createdAt: "2026-12-07T00:00:00.000Z"} as never)};
  const adapter = createPythonConversationalTextGenerationInvocationAdapter(port, registry, {taskReconciler: reconciler, requirePhysicalSettlement: true});
  return {adapter, reconciler, cap, request: () => ({...request(), dispatchFence: {check: async () => current, isCurrent: () => current}}),
    finish() {physical = true;}, retire() {current = false;}, readHook(value: typeof readHook) {readHook = value;},
    startHook(value: typeof startHook) {startHook = value;},
    facts: () => ({starts, refreshes, reads, startup})};
}

for (const managed of [false, true]) {
  const label = managed ? "Managed scoped" : "Desktop/shared";
  test(`${label} business completion retains original physical work and method receivers`, async t => {
    const f = fixture(managed); t.after(() => f.reconciler.stopObservation());
    assert.equal((await f.adapter.invokeConversationTurn(f.request())).status, "completed");
    assert.equal(f.reconciler.status.pending, 1); await f.reconciler.reconcileNow(); assert.equal(f.reconciler.status.pending, 1);
    f.finish(); await f.reconciler.reconcileNow(); assert.equal(f.reconciler.status.pending, 0);
    assert.equal(f.facts().starts, 1); assert.equal(f.facts().startup, managed ? 1 : 0);
  });
  test(`${label} rejects a late protected result while original physical observation continues`, async t => {
    const f = fixture(managed); t.after(() => f.reconciler.stopObservation());
    const held = deferred(), entered = deferred(); f.readHook(async () => {entered.release(); await held.promise; queueMicrotask(() => f.retire());});
    const result = f.adapter.invokeConversationTurn(f.request()); await entered.promise; held.release();
    const value = await result; assert.notEqual(value.status, "completed"); assert.doesNotMatch(JSON.stringify(value), /Synthetic original result/);
    assert.equal(f.reconciler.status.pending, 1); f.finish(); await f.reconciler.reconcileNow();
    assert.equal(f.reconciler.status.pending, 0); assert.equal(f.facts().starts, 1); assert.equal(f.facts().reads, 1);
  });
  test(`${label} lost acknowledgement retains the same original work without another model start`, async t => {
    const f = fixture(managed); t.after(() => f.reconciler.stopObservation());
    f.startHook(async () => {throw new Error("Synthetic lost ACK.");});
    assert.notEqual((await f.adapter.invokeConversationTurn(f.request())).status, "completed");
    assert.equal(f.reconciler.status.pending, 1); f.finish(); await f.reconciler.reconcileNow();
    assert.equal(f.reconciler.status.pending, 0); assert.equal(f.facts().starts, 1); assert.equal(f.facts().reads, 0);
  });
}

test("conversation deadline does not release original work; existing reconciliation observes only its proof", async t => {
  const f = fixture(false); t.after(() => f.reconciler.stopObservation());
  const originalNow = Date.now; let ticks = 0, armed = false;
  f.startHook(async () => {armed = true;});
  Date.now = () => originalNow() + (armed && ticks++ > 0 ? PYTHON_RUNTIME_TASK_TIMEOUTS.short + 1 : 0);
  try {assert.equal((await f.adapter.invokeConversationTurn(f.request())).status, "timed-out");}
  finally {Date.now = originalNow;}
  assert.equal(f.reconciler.status.pending, 1); assert.equal(f.facts().reads, 0);
  f.finish(); await f.reconciler.reconcileNow(); assert.equal(f.reconciler.status.pending, 0); assert.equal(f.facts().starts, 1);
});

test("a scoped start refusal closes its genuinely unused preparation and releases observation", async t => {
  const f = fixture(false); t.after(() => f.reconciler.stopObservation()); let unused = 0;
  f.cap.start = async () => {throw new Error("Scoped policy denied before original start.");};
  const originalUnused = f.cap.releaseUnused;
  f.cap.releaseUnused = function () {unused++; return originalUnused.call(this);};
  assert.notEqual((await f.adapter.invokeConversationTurn(f.request())).status, "completed");
  assert.equal(f.facts().starts, 0); assert.equal(unused, 1); assert.equal(f.reconciler.status.pending, 0);
});

test("ordinary, published and Managed original root wiring selects the same host reconciler and guarded preparation", async () => {
  for (const file of ["modules/hosts/desktop/composition/composeDesktopHost.ts", "modules/hosts/server/composition/composeServerHost.ts"]) {
    const text = await readFile(file, "utf8"), source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    let count = 0;
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "createPythonConversationalTextGenerationInvocationAdapter") {
        count++; assert.equal(node.arguments.length, 3);
        const option = node.arguments[2]; assert.ok(ts.isObjectLiteralExpression(option));
        assert.ok(option.properties.some(p => ts.isShorthandPropertyAssignment(p) && p.name.text === "taskReconciler"));
      }
      ts.forEachChild(node, visit);
    };
    visit(source); assert.equal(count, 2);
    if (file.includes("/server/")) {
      assert.match(text, /prepareConversationTask: prepareOriginalConversation \?/);
      assert.match(text, /Object\.getOwnPropertyDescriptor\(runtimeOwner, "prepareConversationTask"\)/);
    }
  }
});
