import assert from "node:assert/strict";
import test from "node:test";
import {readSystemBuilderConversationInteraction} from "../../../../contracts/system-builder";
import {createSystemBuilderModelBinding} from "../../../../contracts/system-builder";
import {AuthorizeWorkspaceOperationService} from "../../../../application/services/security";
import type {HeadlessSemanticEdit} from "../../../../contracts/headless";
import {publicSystemDesignFixture} from "./headless-system-design-public-save.fixture";
import {conversationDesignEdits, previewConversationDesign} from "./headless-conversation-design.fixture";
import {designFixture} from "../../../../application/use-cases/system-builder/tests/headless-system-design-preparation.fixture";
import {PrepareHeadlessSystemDesignChangeUseCase} from "../../../../application/use-cases/system-builder/headless-system-design-preparation.use-case";
import {captureHeadlessConversationDesignSupport, HeadlessSemanticEditUseCase} from "../../../../application/use-cases/system-builder/headless-semantic-edit.use-case";

for (const kind of ["Desktop", "Managed"] as const) for (const storage of ["Core", "SQLite"] as const)
for (const mode of ["whole-plan", "each-change"] as const) test(`${kind}/${storage} explicitly saves a model conversation and original persisted history with ${mode}`, async t => {
  const f = await publicSystemDesignFixture(t, kind, storage), p = await f.propose(await conversationDesignEdits(f)); assert.ok(p.submitted.ok, JSON.stringify(p.submitted));
  assert.deepEqual(p.prepared.requiredScopes, ["workspace:read", "asset:read", "asset:write", "model:read"]);
  assert.equal(p.prepared.summary.connectCount, 1); assert.equal(p.prepared.summary.configureCount, 1); assert.equal(p.prepared.summary.editCount, 4);
  assert.equal((await p.run())?.result.ok, false);
  const channel = mode === "whole-plan" ? "app-popup" : "authenticated-chat", view = await p.open(channel); assert.ok(view);
  assert.deepEqual(view.preview, p.parsed.preview);
  assert.ok((await p.decide(mode === "whole-plan" ? {kind: "approve", mode} : {kind: "approve", mode, step: 1}, channel)).ok);
  const saved = await p.run(); assert.ok(saved?.result.ok && saved.result.value.kind === "committed", JSON.stringify(saved));
  const record = await f.repository.readRecord(f.scope.workspaceId, f.record.systemId); assert.ok(record?.currentRevisionId); assert.equal(record.revision, 2);
  const revision = await f.repository.readRevision(f.scope.workspaceId, record.systemId, record.currentRevisionId); assert.ok(revision);
  const interaction = revision.bindings.map(readSystemBuilderConversationInteraction).filter(x => x !== undefined);
  assert.deepEqual(interaction, [{schemaVersion: "1.0", kind: "conversation-turn", composerInstanceId: "conversation.composer",
    historyInstanceId: "conversation.history", transcriptMode: "persisted-only"}]);
  assert.equal(revision.bindings.find(x => x.bindingId === "conversation.persisted-history")?.sourcePortRef, undefined);
  const replay = await p.run(); assert.ok(replay?.result.ok && replay.result.value.kind === "replayed"); assert.deepEqual(replay.result.value.reference, saved.result.value.reference);
  assert.equal((await f.repository.listRevisions(f.scope.workspaceId, record.systemId)).length, 2);
});

for (const kind of ["Desktop", "Managed"] as const) test(`${kind} denies invalid conversation links and keeps generic reference edits closed`, async t => {
  const f = await publicSystemDesignFixture(t, kind), edits = await conversationDesignEdits(f);
  const [history, composer, model, link] = edits;
  assert.equal(composer.kind, "add"); assert.equal(model.kind, "select-model"); assert.equal(link.kind, "connect-conversation");
  if (composer.kind !== "add" || model.kind !== "select-model" || link.kind !== "connect-conversation") assert.fail("Expected fixture shape");
  const invalid: readonly (readonly HeadlessSemanticEdit[])[] = [
    [history, composer, model],
    [history, composer, {...model, modelRecordId: "model.missing"}, link],
    [history, composer, {...model, instanceId: "conversation.history"}, link],
    [history, composer, model, {...link, historyInstanceId: "history.foreign"}],
    [history, composer, model, {...link, composerInstanceId: "conversation.history", historyInstanceId: "conversation.composer"}],
    [history, composer, model, {...link, historyInstanceId: "conversation.composer"}],
    [...edits, {...link, bindingId: "conversation.duplicate"}],
    [history, {...composer, configuration: {modelBinding: createSystemBuilderModelBinding("model.synthetic")}}, link],
    [history, composer, {kind: "configure", instanceId: "conversation.composer", values: {modelBinding: createSystemBuilderModelBinding("model.synthetic")}}, link],
  ];
  for (const [index, batch] of invalid.entries()) assert.deepEqual(await previewConversationDesign(f, batch),
    {ok: false, code: "headless.invalid-edit-batch"}, `Invalid conversation case ${index}`);
  assert.equal((await f.repository.readRecord(f.scope.workspaceId, f.record.systemId))?.revision, 1);
});

for (const kind of ["Desktop", "Managed"] as const) test(`${kind} rechecks actual Model read authority after conversation approval`, async t => {
  const f = await publicSystemDesignFixture(t, kind), edits = await conversationDesignEdits(f), p = await f.propose(edits); assert.ok(p.submitted.ok);
  assert.ok((await p.decide({kind: "approve", mode: "whole-plan"}, "app-popup")).ok);
  const status = await p.status(); assert.ok(status.ok);
  const original = AuthorizeWorkspaceOperationService.prototype.authorizeWorkspaceOperation; let denied = 0;
  t.mock.method(AuthorizeWorkspaceOperationService.prototype, "authorizeWorkspaceOperation", async function(this: AuthorizeWorkspaceOperationService, request: Parameters<typeof original>[0]) {
    if (request.requiredScopes.includes("model:read")) {denied++; throw new Error("Synthetic withdrawn Model read");}
    return original.call(this, request);
  });
  assert.equal((await p.runAt(status.value.revision))?.result.ok, false); assert.ok(denied > 0);
  assert.equal((await f.repository.readRecord(f.scope.workspaceId, f.record.systemId))?.revision, 1);
});

test("a permissive preview must still observe the exact explicitly selected Model", async () => {
  for (const observedModel of [undefined, "model.other", "model.selected"]) {
    // Application boundary regression, deliberately using a permissive preview.
    // This does not qualify a semantic graph or Model runtime.
    const f = await designFixture();
    const service = new PrepareHeadlessSystemDesignChangeUseCase({...f.dependencies, getPreview: observe => ({async execute() {
      if (observedModel) await observe(f.workspaceId, {kind: "model-record", modelRecordId: observedModel});
      return {ok: true, value: {kind: "preview", previewDigest: "a".repeat(64), validation: "valid", removedInstanceIds: [], removedBindingIds: []}} as const;
    }})});
    const result = await service.execute(f.request([{kind: "select-model", instanceId: "conversation.composer", modelRecordId: "model.selected"}]), f.authority);
    if (observedModel === "model.selected") {assert.ok(result.ok); assert.ok(result.value.requiredScopes.includes("model:read"));}
    else assert.deepEqual(result, {ok: false, code: "headless.unavailable"});
  }
});

test("legacy authoring and semantic owners deny typed conversation edits before Model or validator access", async t => {
  const f = await publicSystemDesignFixture(t, "Desktop"), edits = await conversationDesignEdits(f);
  const legacy = f.author(f.platform, {async run() {assert.fail("No legacy effect");}});
  const grant = {organizationId: f.identity.organizationId, principalId: f.identity.principalId, registeredClientId: f.registeredClientId,
    canUse: async () => true, isCurrent: f.current};
  const {idempotencyKey: _key, ...input} = f.desired.input;
  const old = await legacy.execute({version: f.desired.version, operation: "systems.preview-edits", input}, f.host, grant); assert.ok(old.ok, JSON.stringify(old));
  const request = {version: f.desired.version, operation: "systems.preview-edits" as const, input: {...input, edits}};
  const denied = await legacy.execute(request, f.host, grant); assert.ok(!denied.ok); assert.equal(denied.error.code, "headless.forbidden");
  const never = () => assert.fail("Default-off owner must deny before any dependency access");
  const options = {systems: {readRecord: never, readRevision: never}, access: {authorize: never},
    resolveDefinition: never, validator: {execute: never}, saveRevision: {executeStrict: never}, digest: never};
  const semantic = new HeadlessSemanticEditUseCase(options);
  Object.defineProperty(options, "allowConversationDesignChanges", {value: true, enumerable: true});
  const lower = await semantic.execute(request, {hostIncarnationId: f.host, actorId: f.identity.principalId, canUse: async () => true});
  assert.ok(!lower.ok); assert.equal(lower.error.code, "headless.forbidden");
});

test("conversation design configuration is own, passive and captured before continuations", () => {
  let traps = 0;
  assert.equal(captureHeadlessConversationDesignSupport(Object.create({allowConversationDesignChanges: true})), false);
  assert.equal(captureHeadlessConversationDesignSupport(Object.defineProperty({}, "allowConversationDesignChanges", {enumerable: true, get() {traps++; return true;}})), false);
  assert.equal(captureHeadlessConversationDesignSupport(new Proxy({}, {getOwnPropertyDescriptor() {traps++; return {value: true};}})), false);
  assert.equal(captureHeadlessConversationDesignSupport({allowConversationDesignChanges: true}), true); assert.equal(traps, 0);
});
