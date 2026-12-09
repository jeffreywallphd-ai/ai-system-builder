import assert from "node:assert/strict";
import test, {type TestContext} from "node:test";
import {randomUUID} from "node:crypto";
import {DurableAutomationAdmissionService} from "../../../../application/services/headless-automation/durable-automation-admission.service";
import {OwnedTaskReconcilerService} from "../../../../application/services/runtime/owned-task-reconciler.service";
import {createStructuredAutomationAdmissionStateAdapter} from "../../../../adapters/persistence/headless-automation";
import {createPythonConversationalTextGenerationInvocationAdapter} from "../../../../adapters/runtime/conversational-text-generation";
import type {HeadlessAutomationOwner} from "../../../../application/ports/headless-automation";

import type { ConversationTurnInvocationRequest } from "../../../../application/ports/conversational-execution";
import type { SystemPublishedConversationRuntimeAuthority } from "../../../../application/services/system-deployment";
import { createSystemRuntimeRepositorySessionFactory } from "../../../../adapters/persistence/system-runtime";
import { createInMemoryStructuredDocumentStore } from "../../../../adapters/persistence/shared";
import { createOrganizationId } from "../../../../contracts/organization";
import { normalizeSystemReleaseId } from "../../../../contracts/system-build";
import {
  normalizeSystemDeploymentId,
  normalizeSystemDeploymentRunId,
  normalizeSystemRuntimeDataBindingId,
  normalizeSystemRuntimeInstanceId,
  SYSTEM_RUNTIME_PROFILE_IDS,
} from "../../../../contracts/system-deployment";
import { createWorkspaceId } from "../../../../contracts/workspace";
import { composeSystemPublishedConversationRuntime } from "../composeSystemPublishedConversationRuntime";

const at = "2026-07-29T17:00:00.000Z";
const organizationId = createOrganizationId("org-published-chat");
const workspaceId = createWorkspaceId("workspace-published-chat");
const releaseId = normalizeSystemReleaseId("release-published-chat");
const releaseDigest = `sha256:${"c".repeat(64)}` as const;

function authority(): SystemPublishedConversationRuntimeAuthority {
  const deploymentId = normalizeSystemDeploymentId("deployment-published-chat");
  const runtimeInstanceId = normalizeSystemRuntimeInstanceId("runtime-published-chat");
  const resourceBinding = {
    instanceId: "chat.composer",
    bindingKind: "model-record" as const,
    capabilityKind: "text-generation" as const,
    modelRecordId: "model.chat.local",
    modelRevisionDigest: `sha256:${"d".repeat(64)}` as const,
  };
  const interactionBinding = {
    interactionKind: "conversation-turn" as const,
    composerInstanceId: resourceBinding.instanceId,
    historyInstanceId: "chat.history",
    transcriptMode: "persisted-only" as const,
  };
  const deployment = {
    deploymentId,
    organizationId,
    workspaceId,
    releaseId,
    releaseDigest,
    runtimeInstanceId,
    runtimeProfileId: SYSTEM_RUNTIME_PROFILE_IDS.controlledChatbot,
    status: "active",
  } as never;
  return {
    organizationId,
    workspaceId,
    releaseId,
    releaseDigest,
    deployment,
    run: {
      runId: normalizeSystemDeploymentRunId("run-published-chat"),
      deploymentId,
      releaseId,
      status: "running",
    } as never,
    runtimeInstance: {
      runtimeInstanceId,
      dataBindingId: normalizeSystemRuntimeDataBindingId("sqlite:runtime-published-chat"),
      databaseEngine: "sqlite",
      organizationId,
      workspaceId,
      deploymentId,
      releaseId,
      status: "active",
      revision: 1,
      createdAt: at,
      updatedAt: at,
    },
    systemLabel: "Controlled chatbot",
    authorityRevision: at,
    resourceBinding,
    interactionBinding,
  };
}

function fixture(t?: TestContext) {
  const stores = new Map<string, ReturnType<typeof createInMemoryStructuredDocumentStore>>();
  const runtimeRepositorySessions = createSystemRuntimeRepositorySessionFactory({
    async acquire(instance) {
      let documents = stores.get(instance.runtimeInstanceId);
      if (!documents) {
        documents = createInMemoryStructuredDocumentStore(() => at);
        stores.set(instance.runtimeInstanceId, documents);
      }
      return {
        runtimeInstanceId: instance.runtimeInstanceId,
        documents,
        health: { healthy: true, schemaVersion: 2, expectedSchemaVersion: 2 },
      };
    },
    async release() {},
  });
  const bound = authority();
  let available = true;
  const invocations: ConversationTurnInvocationRequest[] = [];
  let native = false, starts = 0, modelReads = 0, input: any, readHook: (() => Promise<void> | void) | undefined;
  const reconciler = new OwnedTaskReconcilerService(); reconciler.stopObservation();
  const source = createPythonConversationalTextGenerationInvocationAdapter({async prepareConversationTask(command: any) {
    input = command.payload;
    return {async start() {starts++; return {requestId: "original", taskType: "conversation-text-generation", status: "running", accepted: true};},
      async read() {await readHook?.(); return {requestId: "original", taskType: "conversation-text-generation", status: "succeeded",
        data: {assistantResponseText: `Echo: ${input.messages.at(-1).content}`}};},
      async cancel() {return {requestId: "original", status: "running", cancelled: false};},
      async refreshSettlement() {return native;}, isSettled() {return native;}, releaseUnused() {return starts === 0;}};
  }} as never, {async listModels() {return {models: []};}, async getModelRecord() {modelReads++; return {workspaceId, modelRecordId: "model.chat.local",
    displayName: "Synthetic", source: "local", lifecycleStatus: "validated", artifactForm: "full-model", provider: "huggingface",
    modelId: "fixture/model", taskTags: ["chat"], validationStatus: "valid", createdAt: at} as never;}}, {taskReconciler: reconciler});
  const host = randomUUID() as HeadlessAutomationOwner["hostIncarnationId"];
  const admission = new DurableAutomationAdmissionService({hostIncarnationId: host, isAdmissionReady: () => true,
    state: createStructuredAutomationAdmissionStateAdapter({documents: createInMemoryStructuredDocumentStore(), hostIncarnationId: host, isHostCurrent: () => true})});
  const actor = {organizationId, workspaceId, principalId: "principal.published"};
  const ordinaryConversationAdmission = {admission, hostIncarnationId: host, registeredClientId: "normal-published",
    getAuthoritativeContext: () => actor, isHostCurrent: () => true, async checkAllowed() {return available;}};
  const controller = composeSystemPublishedConversationRuntime({
    authority: {
      async resolve() {
        return available
          ? { status: "ready" as const, authority: bound }
          : {
              status: "denied" as const,
              code: "runtime-binding-unavailable" as const,
              message: "The published conversation configuration is unavailable.",
            };
      },
    },
    runtimeRepositorySessions,
    adapterCatalog: {
      async resolveForRuntime() {
        return {
          status: "supported" as const,
          adapterId: "python-runtime.conversation-text-generation.v1",
          capabilityKind: "text-generation" as const,
          capabilities: { progress: false, cancellation: false },
        };
      },
    },
    runtimeGuard: { async getRuntimeStatus() { return "ready"; } },
    ...(t ? {ordinaryConversationAdmission} : {}),
    invocationPort: t ? source : {
      async invokeConversationTurn(request) {
        invocations.push(request);
        return {
          status: "completed" as const,
          assistantResponseText: `Echo: ${request.context.userTurnContent}`,
        };
      },
    },
    now: () => at,
  });
  t?.after(async () => {native = true; readHook = undefined; await reconciler.reconcileNow();
    await controller.observeOriginalConversationSettlement?.(); reconciler.stopObservation();});
  return {
    controller,
    invocations,
    deny() { available = false; },
    admission, reconciler, native(value: boolean) {native = value;}, readHook(value: typeof readHook) {readHook = value;},
    starts: () => starts, modelReads: () => modelReads,
    external: {...actor, hostIncarnationId: host, registeredClientId: "other", automationId: randomUUID(), isCurrent: () => true} satisfies HeadlessAutomationOwner,
  };
}

const query = { organizationId, workspaceId, releaseId };

test("starts empty, persists real turns, carries bounded history, and recovers after reopen", async () => {
  const root = fixture();
  const session = await root.controller.open(query);
  const empty = await session.read();
  assert.equal(empty.ok, true);
  if (!empty.ok) return;
  assert.deepEqual(empty.value.messages, []);

  const first = await session.submit({ text: "Hello", operationId: "operation.1" });
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.deepEqual(first.value.messages.map((message) => message.role), ["user", "assistant"]);
  assert.equal(first.value.messages[1]?.text, "Echo: Hello");

  const second = await session.submit({ text: "Again", operationId: "operation.2" });
  assert.equal(second.ok, true);
  assert.equal(root.invocations.length, 2);
  assert.deepEqual(root.invocations[1]?.context.history, [
    { role: "user", content: "Hello" },
    { role: "assistant", content: "Echo: Hello" },
  ]);
  await session.close();

  const reopened = await root.controller.open(query);
  const recovered = await reopened.read();
  assert.equal(recovered.ok, true);
  if (recovered.ok) assert.equal(recovered.value.messages.length, 4);
  await reopened.close();
});

test("rejects malformed and stale submissions with sanitized failures", async () => {
  const root = fixture();
  const session = await root.controller.open(query);
  const malformed = await session.submit({ text: " ", operationId: "operation.invalid" });
  assert.deepEqual(malformed, {
    ok: false,
    error: { code: "invalid-request", message: "Enter between 1 and 16000 characters." },
  });
  root.deny();
  const stale = await session.submit({ text: "Hello", operationId: "operation.stale" });
  assert.equal(stale.ok, false);
  if (!stale.ok) {
    assert.equal(stale.error.code, "runtime-conflict");
    assert.equal(JSON.stringify(stale).includes("model.chat.local"), false);
    assert.equal(JSON.stringify(stale).includes("sqlite"), false);
  }
  await session.close();
});

test("configured published conversations keep the original lane across session close and reopen", async t => {
  const root = fixture(t), session = await root.controller.open(query);
  const first = await session.submit({text: "Hello", operationId: "admitted.1"});
  assert.equal(first.ok, true); if (first.ok) assert.equal(first.value.messages.at(-1)?.text, "Echo: Hello");
  await session.close();
  assert.equal(await root.controller.observeOriginalConversationSettlement!(), false);
  const reopened = await root.controller.open(query), before = root.modelReads();
  await reopened.submit({text: "Wait", operationId: "admitted.2"});
  assert.equal(root.starts(), 1); assert.equal(root.modelReads(), before);
  assert.equal((await root.admission.acquire(root.external)).kind, "busy");
  root.native(true); await root.reconciler.reconcileNow();
  assert.equal(await root.controller.observeOriginalConversationSettlement!(), true);
  const next = await reopened.submit({text: "Again", operationId: "admitted.3"});
  assert.equal(next.ok, true); assert.equal(root.starts(), 2); await reopened.close();
});

test("published authority revoked during native Read withholds private output and retains live work", async t => {
  const root = fixture(t), session = await root.controller.open(query);
  root.readHook(() => root.deny());
  const result = await session.submit({text: "Private synthetic question", operationId: "revoked.1"});
  assert.equal(result.ok, false); assert.doesNotMatch(JSON.stringify(result), /Echo:|Private synthetic/);
  assert.equal(root.starts(), 1); assert.equal(await root.controller.observeOriginalConversationSettlement!(), false);
  root.native(true); await root.reconciler.reconcileNow();
  assert.equal(await root.controller.observeOriginalConversationSettlement!(), true); await session.close();
});

test("closing a published session during Read denies disclosure without losing original retirement", async t => {
  const root = fixture(t), session = await root.controller.open(query);
  root.readHook(() => session.close());
  const result = await session.submit({text: "Synthetic question", operationId: "closed.1"});
  assert.equal(result.ok, false); assert.doesNotMatch(JSON.stringify(result), /Echo:/);
  assert.equal(await root.controller.observeOriginalConversationSettlement!(), false);
  root.native(true); await root.reconciler.reconcileNow();
  assert.equal(await root.controller.observeOriginalConversationSettlement!(), true);
});
