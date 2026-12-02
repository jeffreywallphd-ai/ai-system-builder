import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {writeDocumentRecord} from "../../../../adapters/persistence/shared";
import type {HeadlessSemanticEdit} from "../../../../contracts/headless";
import type {publicSystemDesignFixture} from "./headless-system-design-public-save.fixture";

/** Controlled recorded metadata for design qualification only. No weights,
 * runtime, inference, download or actual model readiness is represented. */
export async function conversationDesignEdits(f: Awaited<ReturnType<typeof publicSystemDesignFixture>>): Promise<readonly HeadlessSemanticEdit[]> {
  await writeDocumentRecord({documents: f.documents, rootDirectory: f.base.rootDirectory}, "model-registry/models.json", {
    models: [{workspaceId: f.scope.workspaceId, modelRecordId: "model.synthetic", displayName: "Synthetic design model",
      source: "local", lifecycleStatus: "downloaded", artifactForm: "full-model", provider: "huggingface", modelId: "synthetic/metadata",
      createdAt: "2026-12-02T16:00:00.000Z", taskTags: ["chat"], validationStatus: "valid"}],
  });
  const record = await f.repository.readRecord(f.scope.workspaceId, f.record.systemId); assert.ok(record?.currentRevisionId);
  const revision = await f.repository.readRevision(f.scope.workspaceId, record.systemId, record.currentRevisionId); assert.ok(revision);
  const page = revision.instances.find(row => row.definitionRef.id === "builtin.layout.page.single"); assert.ok(page);
  return [{kind: "add", instanceId: "conversation.history", definitionId: "conversation.message-history-display", version: "3.0.0",
    configuration: {title: "Saved conversation"}, parentInstanceId: String(page.instanceId), slotId: "content", order: 0},
  {kind: "add", instanceId: "conversation.composer", definitionId: "conversation.message-composer", version: "3.0.0",
    configuration: {}, parentInstanceId: String(page.instanceId), slotId: "content", order: 1},
  {kind: "select-model", instanceId: "conversation.composer", modelRecordId: "model.synthetic"},
  {kind: "connect-conversation", bindingId: "conversation.persisted-history", composerInstanceId: "conversation.composer", historyInstanceId: "conversation.history"}];
}

export async function previewConversationDesign(f: Awaited<ReturnType<typeof publicSystemDesignFixture>>, edits: readonly HeadlessSemanticEdit[]) {
  const record = await f.repository.readRecord(f.scope.workspaceId, f.record.systemId); assert.ok(record?.currentRevisionId);
  return f.inputs.execute({...f.desired, input: {...f.desired.input, baseRecordRevision: record.revision,
    baseRevisionId: record.currentRevisionId, idempotencyKey: randomUUID(), edits}}, {hostIncarnationId: f.host, clientId: f.registeredClientId,
    context: {organizationId: f.identity.organizationId, principalId: f.identity.principalId, workspaceId: f.scope.workspaceId},
    isCurrent: f.current, stillAllowed: async () => f.current()});
}
