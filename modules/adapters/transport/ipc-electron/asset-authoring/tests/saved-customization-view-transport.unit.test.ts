import assert from "node:assert/strict";
import test from "node:test";
import {createFixture} from "../../../../../application/use-cases/asset-authoring/tests/asset-derived-customization-fixture";
import {ReadAssetDerivedCustomizationDraftViewUseCase} from "../../../../../application/use-cases/asset-authoring";
import {DESKTOP_ASSET_DERIVED_CUSTOMIZATION_VIEW_CHANNELS} from "../../../../../contracts/ipc";
import {registerAssetAuthoringIpc, type RegisterAssetAuthoringIpcDependencies} from "../registerAssetAuthoringIpc";

function setup(read?: RegisterAssetAuthoringIpcDependencies["readDerivedCustomizationView"], trusted = true) {
  const handlers = new Map<string, (...args: any[]) => any>();
  registerAssetAuthoringIpc({ipcMain: {handle(channel, handler) {handlers.set(channel, handler);}},
    senderTrust: {isTrustedSender: () => trusted}, readDerivedCustomizationView: read});
  return handlers.get(DESKTOP_ASSET_DERIVED_CUSTOMIZATION_VIEW_CHANNELS.request.value)!;
}

test("guarded IPC returns actual exact saved contents, not a reviewed/published candidate", async () => {
  const f = await createFixture();
  const saved = await f.workflow.create({workspaceId: f.workspaceA, baseDefinitionRef: f.baseRef,
    baseImplementationReleaseId: f.releaseId, derivedDefinitionRef: f.derivedRef,
    semanticPatch: {"display-name": "IPC saved draft"}, actorId: "fixture-author"});
  assert.equal(saved.kind, "success"); if (saved.kind !== "success") throw new Error("Fixture save failed.");
  const reader = new ReadAssetDerivedCustomizationDraftViewUseCase({workspaceAccess: {async authorize() {}},
    customizations: f.constructorOptions.customizations, targets: f.targets, artifacts: f.artifacts});
  const read = setup(reader.execute.bind(reader));
  const query = {workspaceId: f.workspaceA, customizationId: saved.value.customizationId, expectedRevision: saved.value.revision};
  const result = await read({}, {payload: query, requestId: "request.saved-view"});
  assert.equal(result.ok, true); assert.equal(result.value.record.status, "draft");
  assert.equal(result.value.semanticDefinition.displayName, "IPC saved draft");
  assert.ok(result.value.resources.some((file: {content: string}) => file.content.includes("export")));
  assert.equal(result.value.effects, "none"); assert.equal(result.requestId, "request.saved-view");
  assert.equal((await read({}, {payload: {...query, expectedRevision: query.expectedRevision + 1}})).ok, false);
});

test("IPC admission precedes reads; invalid, unavailable and failed requests disclose no private errors", async () => {
  const query = {workspaceId: "workspace-a", customizationId: "customization.saved", expectedRevision: 1}; let calls = 0;
  const failing = async () => {calls++; throw new Error("Private source and provider details");};
  assert.equal((await setup(failing, false)({}, {payload: query})).error.code, "forbidden");
  for (const payload of [{...query, expectedRevision: 0}, {...query, actorId: "spoof"}, {...query, workspaceId: "../other"}])
    assert.equal((await setup(failing)({}, {payload})).error.code, "validation");
  assert.equal(calls, 0);
  assert.equal((await setup()({}, {payload: query})).error.code, "unavailable");
  const failed = await setup(failing)({}, {payload: query});
  assert.equal(failed.error.code, "unavailable"); assert.equal(JSON.stringify(failed).includes("Private source"), false);
});
