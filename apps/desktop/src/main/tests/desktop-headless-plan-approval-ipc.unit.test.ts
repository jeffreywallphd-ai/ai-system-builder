import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import test from "node:test";
import {registerDesktopHeadlessPlanApprovalIpc} from "../desktopHeadlessPlanApprovalIpc";
import {createDesktopPreloadApi} from "../../preload/exposedApi";
import {createManagedBrowserConsentClient} from "../../../../thin-client/src/features/workspace/api/managedBrowserConsentClient";
import {createWorkspaceId} from "../../../../../modules/contracts/workspace";
import {readModelDownloadSource} from "../../../../../modules/contracts/model";
import {HEADLESS_SYSTEM_TEST_PROFILE, parseHeadlessBuildPlanProposal, type HeadlessHostIncarnationId} from "../../../../../modules/contracts/headless";
import {productionOperationRootFixture} from "../../../../../modules/hosts/shared/composition/tests/headless-system-operation-root.fixture";

for (const chat of [false, true]) test(`fixed System-test consent crosses actual main/preload ${chat ? "chat" : "popup"} codecs`, async () => {
  const step = {operation: "systems.test-build", idempotencyKey: randomUUID(), systemId: "system.synthetic-test",
    revisionId: "revision.synthetic-test", buildId: "build.synthetic-test", lockDigest: "sha256:" + "a".repeat(64),
    manifestDigest: "sha256:" + "b".repeat(64), entityType: "service-request", profileId: HEADLESS_SYSTEM_TEST_PROFILE.id};
  const plan = parseHeadlessBuildPlanProposal({hostIncarnationId, workspaceId, steps: [step]}, hostIncarnationId,
    {allowLocalFileSave: false, allowSystemTests: true}); assert.ok(plan.ok);
  const fingerprint = createHash("sha256").update(JSON.stringify(plan.preview)).digest("hex"),
    selection = {workspaceId, registeredClientId: randomUUID(), fingerprint},
    state = {fingerprint, revision: 1, stepCount: 1, expiresAt: Date.now() + 60_000, status: "pending" as const, approvedSteps: 0};
  let live = true, preview = plan.preview;
  const channels: string[] = [], handlers = new Map<string, (event: unknown, payload: any) => any>();
  const service = {async open(received: unknown, caller: any) {
    assert.deepEqual(received, selection); assert.equal(caller.isCurrent(), true); channels.push(caller.channel);
    return {ok: true, snapshot: {preview, state}, publishIfCurrent: async (send: () => boolean) => live && send()};
  }};
  registerDesktopHeadlessPlanApprovalIpc({ipcMain: {handle(channel, listener) {handlers.set(channel, listener as any);}},
    getApprovals: () => service as never, resolveWindow: () => live ? {key: service, isUsable: () => live} : undefined});
  const api = createDesktopPreloadApi({ipcRenderer: {async invoke(channel, payload) {
    const handler = handlers.get(channel); assert.ok(handler); return handler({}, payload);
  }}}), open = () => chat ? api.openHeadlessPlanChat(selection) : api.openHeadlessPlanApproval(selection);
  const view = await open(); assert.ok(view); assert.deepEqual(view.preview, plan.preview);
  assert.equal(view.preview.version, "aisb-build-plan-preview-v21"); assert.deepEqual(channels, [chat ? "authenticated-chat" : "app-popup"]);
  preview = {...preview, steps: []}; assert.equal(await open(), undefined);
  live = false; assert.equal(await open(), undefined);
});

const hostIncarnationId = randomUUID() as HeadlessHostIncarnationId, workspaceId = createWorkspaceId("workspace.model-plan-view");

for (const chat of [false, true]) test(`original System operation preview crosses actual main/preload and browser ${chat ? "chat" : "popup"} codecs`,
  {timeout: 60_000}, async t => {
    const f = await productionOperationRootFixture(t, "Desktop", "Core");
    const current = await f.read("systems.read-lifecycle", {releaseId: f.release.releaseId}); assert.ok(current.ok);
    const prepared = await f.read("systems.prepare-operation", {releaseId: f.release.releaseId, action: "install",
      expectedRevision: current.value.revision, idempotencyKey: randomUUID()}); assert.ok(prepared.ok);
    const original = prepared.value.proposal.request;
    const {hostIncarnationId, workspaceId, ...input} = original.input;
    const parsed = parseHeadlessBuildPlanProposal({hostIncarnationId, workspaceId,
      steps: [{operation: original.operation, ...input}]}, hostIncarnationId,
      {allowLocalFileSave: false, allowSystemOperations: true}); assert.ok(parsed.ok);
    const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
    const selection = {workspaceId, registeredClientId: randomUUID(), fingerprint};
    const state = {fingerprint, revision: 1, stepCount: 1, expiresAt: Date.now() + 60_000, status: "pending" as const, approvedSteps: 0};
    let live = true, preview = parsed.preview;
    const channels: string[] = [], handlers = new Map<string, (event: unknown, payload: any) => any>();
    const service = {async open(actual: unknown, caller: any) {
      assert.deepEqual(actual, selection); assert.equal(caller.isCurrent(), true); channels.push(caller.channel);
      return {ok: true, snapshot: {preview, state}, publishIfCurrent: async (publish: () => boolean) => live && publish()};
    }};
    registerDesktopHeadlessPlanApprovalIpc({ipcMain: {handle(channel, listener) {handlers.set(channel, listener as any);}},
      getApprovals: () => service as never, resolveWindow: () => live ? {key: service, isUsable: () => live} : undefined});
    const api = createDesktopPreloadApi({ipcRenderer: {async invoke(channel, payload) {
      const handler = handlers.get(channel); assert.ok(handler); return handler({}, payload);
    }}}), open = () => chat ? api.openHeadlessPlanChat(selection) : api.openHeadlessPlanApproval(selection);
    const view = await open(); assert.ok(view); assert.deepEqual(view.preview, parsed.preview);
    assert.equal(view.preview.version, "aisb-build-plan-preview-v23");
    assert.deepEqual(channels, [chat ? "authenticated-chat" : "app-popup"]);
    const tab = {target: {hostIncarnationId, workspaceId, windowId: randomUUID(), uiIncarnationId: randomUUID()}, proof: "a".repeat(43)};
    const browser = createManagedBrowserConsentClient("org.synthetic", async () => Response.json(view));
    assert.deepEqual(await browser.openPlanApproval(tab, selection, new AbortController().signal, chat), view);
    assert.equal(f.counters.databaseProvision, 0, "Reading a preview must not deploy a System.");
    preview = {...preview, steps: []}; assert.equal(await open(), undefined);
    live = false; assert.equal(await open(), undefined);
    await f.cleanup(); assert.equal(f.counters.databaseClosed, true);
  });
const source = readModelDownloadSource({provider: "huggingface", modelId: "fixture/model", revision: "a".repeat(40),
  format: "transformers-safetensors", license: {kind: "unknown"},
  files: ["config.json", "model.safetensors", "tokenizer.json"].map(name => ({path: name, sizeBytes: 10,
    integrity: {algorithm: name.endsWith("safetensors") ? "sha256" : "git-blob-sha1", digest: "b".repeat(name.endsWith("safetensors") ? 64 : 40)}})),
  totalBytes: 30, excludedFileCount: 0, sourceVerification: "provider-metadata", bytesVerification: "not-checked", runtimeReadiness: "not-checked"},
  {provider: "huggingface", modelId: "fixture/model", revision: "a".repeat(40)});

for (const operation of ["models.download", "models.save-download"] as const) for (const chat of [false, true])
test(`${operation} approval survives trusted ${chat ? "chat" : "popup"} IPC/preload and Managed view codecs`, async () => {
  const sourceManifest = {source, manifestDigest: "sha256:" + createHash("sha256").update(JSON.stringify(source)).digest("hex")};
  const step = {operation, name: "Synthetic model", idempotencyKey: randomUUID(), sourceManifest,
    ...(operation === "models.download" ? {maximumDurationSeconds: 30, allowedOrigins: ["https://huggingface.co"]} : {taskId: randomUUID()})};
  const plan = parseHeadlessBuildPlanProposal({hostIncarnationId, workspaceId, steps: [step]}, hostIncarnationId,
    {allowLocalFileSave: false, allowModelDownload: true, allowModelReferenceSave: true}); assert.ok(plan.ok);
  const fingerprint = createHash("sha256").update(JSON.stringify(plan.preview)).digest("hex");
  const selection = {workspaceId, registeredClientId: randomUUID(), fingerprint};
  const state = {fingerprint, revision: 1, stepCount: 1, expiresAt: Date.now() + 60_000, status: "pending" as const, approvedSteps: 0};
  let usable = true, calls = 0;
  const channels: string[] = [], handlers = new Map<string, (event: unknown, payload: any) => any>();
  const service = {async open(received: unknown, caller: any) {
    calls++; assert.deepEqual(received, selection); assert.equal(caller.isCurrent(), true); channels.push(caller.channel);
    return {ok: true, snapshot: {preview: plan.preview, state}, publishIfCurrent: async (publish: () => boolean) => publish()};
  }};
  const key = {};
  registerDesktopHeadlessPlanApprovalIpc({ipcMain: {handle(channel, listener) {handlers.set(channel, listener as any);}},
    getApprovals: () => service as never, resolveWindow: () => usable ? {key, isUsable: () => usable} : undefined});
  const api = createDesktopPreloadApi({ipcRenderer: {async invoke(channel, payload) {
    const handler = handlers.get(channel); assert.ok(handler); return handler({}, payload);
  }}});
  const view = await (chat ? api.openHeadlessPlanChat(selection) : api.openHeadlessPlanApproval(selection)); assert.ok(view);
  assert.equal(view.preview.steps[0].operation, operation); assert.equal(view.selection.fingerprint, fingerprint);
  assert.deepEqual(channels, [chat ? "authenticated-chat" : "app-popup"]);
  usable = false;
  assert.equal(await (chat ? api.openHeadlessPlanChat(selection) : api.openHeadlessPlanApproval(selection)), undefined);
  assert.equal(calls, 1, "An unavailable trusted window cannot open a review.");

  const document = {hostIncarnationId, workspaceId, windowId: randomUUID(), uiIncarnationId: randomUUID()};
  const tab = {target: document, proof: "a".repeat(43)}, controller = new AbortController();
  const client = createManagedBrowserConsentClient("org.synthetic", async (_url, options) => {
    assert.equal(options?.credentials, "same-origin");
    return Response.json(view);
  });
  const managed = await client.openPlanApproval(tab, selection, controller.signal, chat);
  assert.ok(managed); assert.equal(managed.preview.steps[0].operation, operation);
  const changed = createManagedBrowserConsentClient("org.synthetic", async () => Response.json({...view,
    preview: {...view.preview, steps: []}}));
  assert.equal(await changed.openPlanApproval(tab, selection, controller.signal, chat), undefined);
});


for (const operation of ["models.train", "models.save-training"] as const) for (const chat of [false, true])
test(`${operation} exact consent crosses actual Desktop main/preload ${chat ? "chat" : "popup"} codecs`, async () => {
  const resourcePolicy = {schema: "headless-training-resource-policy-v1", memoryBytes: 4 * 1024 ** 3,
    maximumModelBytes: 2 * 1024 ** 3, maximumResultBytes: 1024 ** 3, maximumDurationSeconds: 600,
    minimumFreeDiskBytes: 512 * 1024 ** 2, policyDigest: "sha256:" + "a".repeat(64)};
  const step = {operation, idempotencyKey: randomUUID(), name: "Synthetic trained model", ...(operation === "models.train" ? {
    model: {modelRecordId: "model.synthetic", updatedAt: "2026-11-21T00:00:00.000Z"},
    dataset: {datasetId: "dataset.synthetic", versionId: "version.synthetic", versionDigest: "sha256:" + "a".repeat(64)},
    training: {trainingTask: "llm-instruction", method: "lora", commonParameters: {maxSteps: 1, seed: 0}, validation: {enabled: false}},
    resourcePolicy} : {taskId: randomUUID(), candidateDigest: "sha256:" + "b".repeat(64)})};
  const plan = parseHeadlessBuildPlanProposal({hostIncarnationId, workspaceId, steps: [step]}, hostIncarnationId,
    {allowLocalFileSave: false, allowModelTraining: true, allowModelTrainingSave: true}); assert.ok(plan.ok);
  const fingerprint = createHash("sha256").update(JSON.stringify(plan.preview)).digest("hex");
  const selection = {workspaceId, registeredClientId: randomUUID(), fingerprint};
  const state = {fingerprint, revision: 1, stepCount: 1, expiresAt: Date.now() + 60000, status: "pending" as const, approvedSteps: 0};
  let preview = plan.preview, usable = true;
  const channels: string[] = [], handlers = new Map<string, (event: unknown, payload: any) => any>();
  const service = {async open(actual: unknown, caller: any) {
    assert.deepEqual(actual, selection); assert.equal(caller.isCurrent(), true); channels.push(caller.channel);
    return {ok: true, snapshot: {preview, state}, publishIfCurrent: async (publish: () => boolean) => publish()};
  }};
  registerDesktopHeadlessPlanApprovalIpc({ipcMain: {handle(channel, listener) {handlers.set(channel, listener as any);}},
    getApprovals: () => service as never, resolveWindow: () => usable ? {key: service, isUsable: () => usable} : undefined});
  const api = createDesktopPreloadApi({ipcRenderer: {async invoke(channel, payload) {
    const handler = handlers.get(channel); assert.ok(handler); return handler({}, payload);
  }}});
  const open = () => chat ? api.openHeadlessPlanChat(selection) : api.openHeadlessPlanApproval(selection);
  const view = await open(); assert.ok(view); assert.equal(view.preview.steps[0].operation, operation);
  assert.equal(view.preview.version, operation === "models.train" ? "aisb-build-plan-preview-v15" : "aisb-build-plan-preview-v14");
  assert.deepEqual(channels, [chat ? "authenticated-chat" : "app-popup"]);
  if (view.preview.steps[0].operation === "models.train") assert.deepEqual(view.preview.steps[0].input.resourcePolicy, resourcePolicy);
  // A valid but changed preview cannot borrow the original selection hash.
  preview = {...plan.preview, steps: plan.preview.steps.map(item => ({...item, input: {...item.input, name: "Changed consent"}}))} as typeof preview;
  assert.equal(await open(), undefined);
  usable = false; assert.equal(await open(), undefined);
});


for (const chat of [false, true]) test(`custom draft consent crosses actual main/preload and browser ${chat ? "chat" : "popup"} codecs`, async () => {
  const definitionRef = {kind: "asset-definition-version", id: "example.draft", version: "1.0.0"};
  const semanticDefinition = {assetType: "tool", assetFamily: "behavioral", displayName: "Report", description: "Prepare report"};
  const changes = [{kind: "create-studio", definitionRef, semanticDefinition},
    {kind: "edit-studio", draftId: "studio.draft", expectedRevision: 2, semanticDefinition},
    {kind: "create-derived", baseDefinitionRef: {...definitionRef, id: "example.base"}, baseImplementationReleaseId: "release.base",
      derivedDefinitionRef: {...definitionRef, id: "example.derived"}, semanticPatch: {"display-name": "Custom report"}},
    {kind: "edit-derived", customizationId: "customization.draft", expectedRevision: 3, semanticPatch: {description: "Replacement patch"}}];
  const plan = parseHeadlessBuildPlanProposal({hostIncarnationId, workspaceId, steps: changes.map(change => ({operation: "assets.change-draft",
    idempotencyKey: randomUUID(), change, sourceFingerprint: "sha256:" + "a".repeat(64)}))}, hostIncarnationId,
    {allowLocalFileSave: false, allowAssetDraftChanges: true}); assert.ok(plan.ok);
  const fingerprint = createHash("sha256").update(JSON.stringify(plan.preview)).digest("hex");
  const selection = {workspaceId, registeredClientId: randomUUID(), fingerprint};
  const state = {fingerprint, revision: 1, stepCount: 4, expiresAt: Date.now() + 60_000, status: "pending" as const, approvedSteps: 0};
  let preview = plan.preview, usable = true;
  const channels: string[] = [], handlers = new Map<string, (event: unknown, payload: any) => any>();
  const service = {async open(actual: unknown, caller: any) {
    assert.deepEqual(actual, selection); assert.equal(caller.isCurrent(), true); channels.push(caller.channel);
    return {ok: true, snapshot: {preview, state}, publishIfCurrent: async (publish: () => boolean) => publish()};
  }};
  registerDesktopHeadlessPlanApprovalIpc({ipcMain: {handle(channel, listener) {handlers.set(channel, listener as any);}},
    getApprovals: () => service as never, resolveWindow: () => usable ? {key: service, isUsable: () => usable} : undefined});
  const api = createDesktopPreloadApi({ipcRenderer: {async invoke(channel, payload) {
    const handler = handlers.get(channel); assert.ok(handler); return handler({}, payload);
  }}});
  const open = () => chat ? api.openHeadlessPlanChat(selection) : api.openHeadlessPlanApproval(selection);
  const view = await open(); assert.ok(view); assert.deepEqual(view.preview, plan.preview);
  assert.deepEqual(channels, [chat ? "authenticated-chat" : "app-popup"]);
  const tab = {target: {hostIncarnationId, workspaceId, windowId: randomUUID(), uiIncarnationId: randomUUID()}, proof: "a".repeat(43)};
  const browser = createManagedBrowserConsentClient("org.synthetic", async () => Response.json(view));
  assert.deepEqual(await browser.openPlanApproval(tab, selection, new AbortController().signal, chat), view);
  preview = {...plan.preview, steps: []}; assert.equal(await open(), undefined);
  usable = false; assert.equal(await open(), undefined);
});

for (const chat of [false, true]) test(`custom asset review/publication crosses actual main/preload and browser ${chat ? "chat" : "popup"} codecs`, async () => {
  const changes = [
    {kind: "review-studio", draftId: "studio.review", expectedRevision: 1},
    {kind: "publish-studio", draftId: "studio.publish", expectedRevision: 2},
    {kind: "review-derived", customizationId: "customization.review", expectedRevision: 1},
    {kind: "publish-derived", customizationId: "customization.publish", expectedRevision: 2},
  ];
  const plan = parseHeadlessBuildPlanProposal({hostIncarnationId, workspaceId, steps: changes.map(change => ({operation: "assets.transition-draft",
    idempotencyKey: randomUUID(), change, sourceFingerprint: "sha256:" + "a".repeat(64)}))}, hostIncarnationId,
    {allowLocalFileSave: false, allowAssetDraftTransitions: true}); assert.ok(plan.ok);
  const fingerprint = createHash("sha256").update(JSON.stringify(plan.preview)).digest("hex");
  const selection = {workspaceId, registeredClientId: randomUUID(), fingerprint};
  const state = {fingerprint, revision: 1, stepCount: 4, expiresAt: Date.now() + 60_000, status: "pending" as const, approvedSteps: 0};
  let preview = plan.preview, usable = true;
  const channels: string[] = [], handlers = new Map<string, (event: unknown, payload: any) => any>();
  const service = {async open(actual: unknown, caller: any) {
    assert.deepEqual(actual, selection); assert.equal(caller.isCurrent(), true); channels.push(caller.channel);
    return {ok: true, snapshot: {preview, state}, publishIfCurrent: async (publish: () => boolean) => publish()};
  }};
  registerDesktopHeadlessPlanApprovalIpc({ipcMain: {handle(channel, listener) {handlers.set(channel, listener as any);}},
    getApprovals: () => service as never, resolveWindow: () => usable ? {key: service, isUsable: () => usable} : undefined});
  const api = createDesktopPreloadApi({ipcRenderer: {async invoke(channel, payload) {
    const handler = handlers.get(channel); assert.ok(handler); return handler({}, payload);
  }}});
  const open = () => chat ? api.openHeadlessPlanChat(selection) : api.openHeadlessPlanApproval(selection);
  const view = await open(); assert.ok(view); assert.deepEqual(view.preview, plan.preview);
  assert.deepEqual(channels, [chat ? "authenticated-chat" : "app-popup"]);
  const tab = {target: {hostIncarnationId, workspaceId, windowId: randomUUID(), uiIncarnationId: randomUUID()}, proof: "a".repeat(43)};
  const browser = createManagedBrowserConsentClient("org.synthetic", async () => Response.json(view));
  assert.deepEqual(await browser.openPlanApproval(tab, selection, new AbortController().signal, chat), view);
  preview = {...plan.preview, steps: []}; assert.equal(await open(), undefined);
  usable = false; assert.equal(await open(), undefined);
});
