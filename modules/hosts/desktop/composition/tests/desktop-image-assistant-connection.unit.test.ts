// @vitest-environment node
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {mkdir, writeFile, readFile} from "node:fs/promises";
import {join} from "node:path";
import {afterEach, it, vi} from "vitest";
import {composeDesktopApplicationHost} from "../composeDesktopApplicationHost";
import type {DesktopComfyUiImageRuntimeFactories} from "../composeDesktopComfyUiImageRuntimeFeature";
import {trainingPublicFixture} from "../../../shared/composition/tests/headless-model-training-public-fixture";
import {generatedPng} from "../../../shared/composition/tests/headless-image-output-import.fixture";
import {createLocalModelRegistryAdapter} from "../../../../adapters/persistence/model";
import {FRONTIER_ASSISTANT_VERSION as version, createFrontierAssistantRequest,
  type FrontierAssistantCommand, type FrontierAssistantView} from "../../../../contracts/frontier-assistant";
import {parseHeadlessBuildPlanProposal, type HeadlessHostIncarnationId, type DesktopPlanApprovalSelection} from "../../../../contracts/headless";
import {ASSISTANT_DEFAULT_MODEL_SETTING} from "../../../../contracts/settings";
import {registerDesktopHeadlessPlanApprovalIpc} from "../../../../../apps/desktop/src/main/desktopHeadlessPlanApprovalIpc";
import {createDesktopPreloadApi} from "../../../../../apps/desktop/src/preload/exposedApi";
import {imageAssistantResponse, syntheticImageCheckpoint, imageTestDigest} from "./desktop-image-assistant.fixture";

const native = vi.hoisted(() => ({status: "stopped", terminal: false, starts: 0, stops: 0, submissions: 0, installs: 0}));
// Only installer status, GPU detection and process supervisor are controlled.
// Delegate the real feature constructor so Root's original generation, HTTP
// protocol, checkpoint/output readers, task owners and storage remain actual.
vi.mock("../composeDesktopComfyUiImageRuntimeFeature", async importOriginal => {
  const original = await importOriginal<typeof import("../composeDesktopComfyUiImageRuntimeFeature")>();
  const factories: DesktopComfyUiImageRuntimeFactories = {detectGpu: () => false,
    async createInstaller() {return {async ensureInstalled() {native.installs++; throw Error("No installation allowed");},
      async getInstallStatus(request) {return {...request, status: "installed", source: {type: "git", repositoryUrl: "https://github.com/Comfy-Org/ComfyUI"}};}};},
    createSupervisor() {return {async start() {throw Error("Only approved installed startup is allowed");},
      async startWithoutInstalling(admission) {await admission.assertAllowed(); admission.assertCurrent(); native.starts++; native.status = "ready";},
      async stop() {native.stops++; native.status = "stopped";}, getStatus: () => native.status as "ready" | "stopped",
      isRunning: () => native.status === "ready", async getHealth() {return {status: native.status as "ready" | "stopped", url: "http://127.0.0.1:8188", port: 8188, lastCheckAt: 0};},
      getRecentRuntimeOutput: () => [], getRuntimeDeviceMode: () => "cpu"};}};
  return {...original, composeDesktopComfyUiImageRuntimeFeature: (options: Parameters<typeof original.composeDesktopComfyUiImageRuntimeFeature>[0]) =>
    original.composeDesktopComfyUiImageRuntimeFeature(options, factories)};
});

it.skipIf(process.platform !== "win32")("actual Desktop assistant generates only an approved image and separately imports it through original popup/chat bridges", async () => {
  const cleanups: (() => Promise<void>)[] = [];
  const before = {root: process.env.COMFYUI_INSTALL_ROOT, url: process.env.COMFYUI_BASE_URL};
  let restoreFetch = () => {}, stopAssistant = async () => {}, primaryFailure: unknown;
  try {
    // Own each acquired original cleanup even if fixture setup rejects before
    // returning its identity/workspace. Its original shutdown guards still apply.
    const f = await trainingPublicFixture(cleanup => cleanups.push(cleanup));
    const installRoot = join(f.folder, "runtime", "comfyui"), source = join(f.folder, "source-image");
    process.env.COMFYUI_INSTALL_ROOT = installRoot; process.env.COMFYUI_BASE_URL = "http://127.0.0.1:8188";
    Object.assign(native, {status: "stopped", terminal: false, starts: 0, stops: 0, submissions: 0, installs: 0});
    for (const directory of [source, join(installRoot, "models", "checkpoints"), join(installRoot, "output")]) await mkdir(directory, {recursive: true});
    const checkpoint = syntheticImageCheckpoint(), png = generatedPng();
    await writeFile(join(source, "synthetic.safetensors"), checkpoint, {flag: "wx"});
    await writeFile(join(installRoot, "output", "synthetic.png"), png, {flag: "wx"});
    const models = createLocalModelRegistryAdapter({documents: f.organizationDocuments, rootDirectory: f.folder,
      filePath: join(f.folder, "model-registry", "models.json"), discovery: {enabled: false}});
    await models.registerDownloadedModel({workspaceId: f.workspaceId, modelRecordId: "model.image-app", displayName: "Synthetic image model", source: "local",
      provider: "huggingface", localPath: source, artifactForm: "checkpoint", serializationFormat: "safetensors", taskTags: ["text-to-image"], sizeBytes: checkpoint.length});
    const model = await models.readRecordedModel!(f.workspaceId, "model.image-app"); assert.ok(model);
    const updatedAt = model.updatedAt ?? model.createdAt; assert.equal(typeof updatedAt, "string");
    const host = composeDesktopApplicationHost({localIdentity: f.identity, persistence: f, runtimeDataRootDirectory: f.folder,
      settings: {localSettingsFilePath: join(f.folder, "application-settings.json")}, logSink() {},
      pythonRuntimeLaunch: {command: "__unavailable_image_fixture_runtime__", args: ["absent.py"], cwd: f.folder}});
    f.attachHost(host);
    host.registerDesktopIpc({ipcMain: {handle() {}}, senderTrust: {isTrustedSender: () => true}, storageRootDirectory: f.folder,
      runtimeRootDirectory: join(f.folder, "runtime")});
    const app = host.getFrontierAssistant(); assert.ok(app);
    let live = true;
    const caller = await app.resolveCaller({key: {}, isCurrent: () => live, canDecide: () => true}, f.workspaceId); assert.ok(caller);
    const execute = (command: Record<string, unknown>) => app.port.execute(createFrontierAssistantRequest(
      {version, workspaceId: f.workspaceId, ...command} as FrontierAssistantCommand, randomUUID()), caller);
    await host.applicationSettings.updateValue({key: ASSISTANT_DEFAULT_MODEL_SETTING, value: {provider: "openai", modelId: "synthetic/image-app"}});
    await host.applicationSecrets.setSecret("assistant.openai.apiKey", "synthetic-image-app-key");
    const approvals = host.getHeadlessPlanApprovals(); assert.ok(approvals);
    const handlers = new Map<string, (event: unknown, payload: any) => any>(), window = {};
    registerDesktopHeadlessPlanApprovalIpc({ipcMain: {handle(channel, listener) {handlers.set(channel, listener as any);}},
      getApprovals: () => approvals, resolveWindow: () => live ? {key: window, isUsable: () => live} : undefined});
    const api = createDesktopPreloadApi({ipcRenderer: {async invoke(channel, payload) {
      const handler = handlers.get(channel); assert.ok(handler); return handler({}, payload);
    }}});
    type Tool = {name: string; arguments: object};
    const observedResults = new Set<string>();
    let actions: ((previous: any) => Tool)[] = [], results: any[] = [], sequence = 0;
    const providerErrors: string[] = [];
    const originalFetch = globalThis.fetch;
    const controlledFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.startsWith("http://127.0.0.1:8188/")) {
        switch (new URL(url).pathname) {
          case "/prompt": native.submissions++; return Response.json({prompt_id: "synthetic-image-prompt", number: 1});
          case "/queue": return Response.json({queue_pending: [], queue_running: native.terminal ? [] : [[0, "synthetic-image-prompt"]]});
          case "/history": return Response.json(native.terminal ? {"synthetic-image-prompt": {outputs: {image: {images: [{filename: "synthetic.png", subfolder: "", type: "output"}]}}}} : {});
          default: assert.fail("Unexpected controlled image endpoint");
        }
      }
      assert.equal(url, "https://api.openai.com/v1/responses"); assert.equal(init?.method, "POST");
      assert.equal(new Headers(init?.headers).get("authorization"), "Bearer synthetic-image-app-key");
      const body = JSON.parse(String(init?.body)) as {input: {type?: string; output?: string; call_id?: string}[]};
      const output = body.input.findLast(row => row.type === "function_call_output");
      const previous = output?.output ? JSON.parse(output.output) : undefined;
      // The real provider adapter includes conversation history in every turn.
      // Count the original new call result once, not an older repeated output.
      if (previous && output?.call_id && !observedResults.has(output.call_id)) {
        observedResults.add(output.call_id); assert.equal(previous.ok, true, JSON.stringify(previous)); results.push(previous.value);
      }
      const action = actions.shift(); return imageAssistantResponse(++sequence, action?.(previous?.value));
    };
    globalThis.fetch = async (input, init) => {try {return await controlledFetch(input, init);} catch (error) {
      providerErrors.push(String(error)); throw error;
    }};
    restoreFetch = () => {globalThis.fetch = originalFetch;};
    const opened = await execute({kind: "open"}); assert.ok(opened.ok, JSON.stringify(opened));
    let sessionId = opened.value.sessionId;
    const target = {hostIncarnationId: opened.value.hostIncarnationId, workspaceId: f.workspaceId};
    stopAssistant = async () => {await execute({kind: "stop", sessionId});};
    const until = async (phase: FrontierAssistantView["phase"], approveOutbound = false) => {
      // The original app turn already permits 60 seconds. Include its real
      // protected-key reads and cold feature imports within that existing cap.
      const end = performance.now() + 55_000;
      let last: unknown;
      while (performance.now() < end) {
        const read = await execute({kind: "read", sessionId}); assert.ok(read.ok, JSON.stringify(read));
        last = read.value;
        if (read.value.phase === phase) return read.value;
        if (approveOutbound && read.value.phase === "approval-required") {
          assert.ok(read.value.approval);
          assert.equal((await execute({kind: "decide", sessionId, fingerprint: read.value.approval.fingerprint,
            expectedRevision: read.value.approval.revision, decision: {kind: "approve", mode: "whole-plan"}})).ok, true);
        }
        assert.ok(!["closed", "unconfirmed"].includes(read.value.phase), JSON.stringify({read, sequence, providerErrors, native,
          features: host.getFeatureLifecycleState().filter(row => row.loaded)}));
        await new Promise(done => setTimeout(done, 50));
      }
      assert.fail("Original image assistant did not reach " + phase + ": " + JSON.stringify({last, sequence, providerErrors, native}));
    };
    const turn = async (next: typeof actions, phase: "idle" | "unconfirmed" = "idle") => {
      actions = next; results = [];
      assert.equal((await execute({kind: "submit", sessionId, turnId: randomUUID(), text: "Run the controlled synthetic image workflow."})).ok, true);
      const done = await until(phase, true); assert.equal(actions.length, 0);
      assert.doesNotMatch(JSON.stringify(done), /synthetic-image-app-key|source-image|runtime\\\\comfyui/);
      return {view: done, results: [...results]};
    };
    const prompt = "A synthetic blue square", settings = {width: 64, height: 64, steps: 1, cfg: 1, seed: 0, numImages: 1,
      sampler: "euler", scheduler: "normal", denoise: 1};
    let generationFingerprint = "", importFingerprint = "";
    const propose = (steps: object[]) => {
      const input = {...target, steps};
      const parsed = parseHeadlessBuildPlanProposal(input, target.hostIncarnationId as HeadlessHostIncarnationId,
        {allowLocalFileSave: false, allowModelImageGeneration: true, allowModelImageImport: true}); assert.ok(parsed.ok);
      const fingerprint = imageTestDigest(JSON.stringify(parsed.preview));
      return {name: "aisb_request_build_plan_approval", arguments: {...input, fingerprint}};
    };
    await turn([() => ({name: "aisb_model_workflow", arguments: {...target, selection: {kind: "image-inputs",
      modelRecordId: model.modelRecordId, updatedAt, fileName: "synthetic.safetensors"}}}),
      preview => {
        assert.equal(preview.checkpointReference.sha256, imageTestDigest(checkpoint));
        const tool = propose([{operation: "models.generate-image", name: "Synthetic app image", idempotencyKey: randomUUID(),
          model: {modelRecordId: model.modelRecordId, updatedAt}, checkpointReference: preview.checkpointReference,
          promptDigest: "sha256:" + imageTestDigest(prompt), settings}]);
        generationFingerprint = (tool.arguments as {fingerprint: string}).fingerprint; return tool;
      }]);
    assert.equal(native.starts + native.submissions + native.installs, 0);
    const listed = await approvals.list(f.workspaceId, () => true); assert.ok(listed.ok);
    const entry = listed.requests.find(row => row.fingerprint === generationFingerprint); assert.ok(entry);
    const selection: DesktopPlanApprovalSelection = {registeredClientId: entry.registeredClientId, fingerprint: entry.fingerprint, workspaceId: f.workspaceId};
    assert.ok(selection.registeredClientId);
    const generationView = await api.openHeadlessPlanApproval(selection); assert.ok(generationView);
    assert.equal(generationView.preview.steps[0].operation, "models.generate-image");
    assert.doesNotMatch(JSON.stringify(generationView), /A synthetic blue square|localPath|source-image|synthetic-image-app-key/);
    assert.equal(await api.decideHeadlessPlanApproval({selection, viewId: generationView.viewId, expectedRevision: 99,
      decision: {kind: "approve", mode: "whole-plan"}}), undefined);
    const approved = await api.decideHeadlessPlanApproval({selection, viewId: generationView.viewId, expectedRevision: generationView.state.revision,
      decision: {kind: "approve", mode: "whole-plan"}}); assert.ok(approved); assert.equal(approved.approvedSteps, 1);
    const active = await turn([() => ({name: "aisb_run_approved_build_step", arguments: {...target, fingerprint: generationFingerprint,
      approvalRevision: approved.revision, step: 1, imagePrompt: {prompt}}})], "unconfirmed");
    assert.ok(active.view.tasks); assert.equal(active.view.tasks.length, 1); let card = active.view.tasks[0];
    assert.equal(card.family, "model-image"); assert.equal(card.settlement, "not-confirmed");
    const callsDuringImage = sequence;
    const readActive = await execute({kind: "task", sessionId, control: {taskId: card.id, expectedTaskRevision: card.revision, action: "read"}});
    assert.ok(readActive.ok, JSON.stringify(readActive)); assert.ok(readActive.value.tasks); card = readActive.value.tasks[0]; assert.equal(card.state, "running");
    const stopActive = await execute({kind: "task", sessionId, control: {taskId: card.id, expectedTaskRevision: card.revision, action: "stop"}});
    assert.ok(stopActive.ok, JSON.stringify(stopActive)); assert.ok(stopActive.value.tasks); card = stopActive.value.tasks[0];
    assert.equal(card.settlement, "not-confirmed", "A cancellation acknowledgement cannot close a running original job.");
    assert.equal(sequence, callsDuringImage, "Task controls cannot call a provider.");
    native.terminal = true;
    const finished = await execute({kind: "task", sessionId, control: {taskId: card.id, expectedTaskRevision: card.revision, action: "read"}});
    assert.ok(finished.ok, JSON.stringify(finished)); assert.ok(finished.value.tasks); card = finished.value.tasks[0];
    assert.equal(card.state, "review-required"); assert.equal(card.review?.verification, "current-observation");
    assert.equal(card.settlement, "confirmed"); assert.equal(sequence, callsDuringImage);
    assert.equal((await execute({kind: "stop", sessionId})).ok, true);
    const reopened = await execute({kind: "open"}); assert.ok(reopened.ok, JSON.stringify(reopened));
    sessionId = reopened.value.sessionId;
    let imageTaskId = "";
    await turn([() => ({name: "aisb_model_workflow", arguments: {...target,
      selection: {kind: "image-plan", fingerprint: generationFingerprint, step: 1}}}),
      original => {assert.equal(original.nativeCustody, "not-checked"); imageTaskId = original.taskId;
        return {name: "aisb_model_workflow", arguments: {...target, selection: {kind: "image-outputs", taskId: imageTaskId}}};},
      reviewed => {assert.equal(reviewed.importApprovalRequired, true);
        const tool = propose([{operation: "models.import-images", idempotencyKey: randomUUID(), name: "Synthetic saved app image",
          taskId: imageTaskId, reviewDigest: reviewed.reviewDigest, images: reviewed.images}]);
        importFingerprint = (tool.arguments as {fingerprint: string}).fingerprint; return tool;
      }]);
    assert.equal(native.starts, 1); assert.equal(native.submissions, 1); assert.equal(native.installs, 0);
    const records = async () => (await f.organizationDocuments.readDocument<{assets: Record<string, unknown>}>(".catalog", "image-assets.json"))?.value.assets ?? {};
    assert.equal(Object.keys(await records()).length, 0, "Generation consent cannot register an image.");
    const importList = await approvals.list(f.workspaceId, () => true); assert.ok(importList.ok);
    const importEntry = importList.requests.find(row => row.fingerprint === importFingerprint); assert.ok(importEntry);
    const importSelection = {registeredClientId: importEntry.registeredClientId, fingerprint: importEntry.fingerprint, workspaceId: f.workspaceId};
    const importView = await api.openHeadlessPlanChat(importSelection); assert.ok(importView);
    assert.equal(importView.preview.steps[0].operation, "models.import-images");
    const importApproved = await api.decideHeadlessPlanChat({selection: importSelection, viewId: importView.viewId,
      expectedRevision: importView.state.revision, decision: {kind: "approve", mode: "each-change", step: 1}}); assert.ok(importApproved);
    const imported = await turn([() => ({name: "aisb_run_approved_build_step", arguments: {...target, fingerprint: importFingerprint,
      approvalRevision: importApproved.revision, step: 1}})]);
    assert.equal(imported.results[0].kind, "committed"); assert.equal(Object.keys(await records()).length, 1);
    assert.equal(native.submissions, 1); assert.equal(f.reads(), 0);
    assert.deepEqual(await readFile(join(source, "synthetic.safetensors")), checkpoint);
    assert.deepEqual(await readFile(join(installRoot, "output", "synthetic.png")), png);
    live = false; assert.equal(await api.openHeadlessPlanApproval(selection), undefined);
    assert.equal(await api.openHeadlessPlanChat(importSelection), undefined);
    live = true;
    await host.applicationSecrets.clearSecret("assistant.openai.apiKey");
  } catch (error) {primaryFailure = error; throw error;} finally {
    const failures: unknown[] = [];
    native.terminal = true;
    try {await stopAssistant();} catch (error) {failures.push(error);}
    for (const cleanup of cleanups.reverse()) try {await cleanup();} catch (error) {failures.push(error);}
    try {restoreFetch();} catch (error) {failures.push(error);}
    for (const [key, value] of [["COMFYUI_INSTALL_ROOT", before.root], ["COMFYUI_BASE_URL", before.url]]) {
      if (value === undefined) delete process.env[key!]; else process.env[key!] = value;
    }
    if (failures.length) throw new AggregateError(primaryFailure ? [primaryFailure, ...failures] : failures, "Controlled image test cleanup is unconfirmed.");
  }
}, 240_000);

afterEach(() => vi.restoreAllMocks());
