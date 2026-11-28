// @vitest-environment node
import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import path from "node:path";
import {readFile, readdir, writeFile} from "node:fs/promises";
import {afterEach, it, vi} from "vitest";
import {composeDesktopHost} from "../composeDesktopHost";
import {trainingPublicFixture} from "../../../shared/composition/tests/headless-model-training-public-fixture";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_PLAN_REVIEW_PATH, HEADLESS_PLAN_STEP_PATH,
  HEADLESS_MODEL_TASK_CONTROL_PATH, parseHeadlessBuildPlanProposal, readHeadlessModelTrainingInputsValue} from "../../../../contracts/headless";
import {HEADLESS_TRAINING_RESOURCE_SETTINGS as keys} from "../../../../contracts/settings";
import {TaskType} from "../../../../contracts/runtime";
import type {ApprovedLocalModelTrainingPort, ApprovedLocalTrainingStagedInput} from "../../../../application/ports/model";
import type {OriginalBoundedLocalTrainingConfiguration} from "../../../../adapters/runtime/python";

const runtime = vi.hoisted(() => ({foundation: vi.fn()}));
const observations = vi.hoisted(() => ({grants: 0}));
vi.mock("../composeDesktopHeadlessReads", async original => {
  const module = await original<typeof import("../composeDesktopHeadlessReads")>();
  return {...module, composeDesktopHeadlessReads(...args: Parameters<typeof module.composeDesktopHeadlessReads>) {
    const read = module.composeDesktopHeadlessReads(...args);
    return (request: Parameters<typeof read>[0], current: Parameters<typeof read>[1]) => read(request, async () => {
      observations.grants++; return current();
    });
  }};
});

it("production Desktop executes its approved original training owner, reviews files and separately saves one Model", async () => {
  const f = await trainingPublicFixture(cleanup => afterEach(cleanup), true);
  vi.stubEnv("HF_HUB_CACHE", f.cacheRoot);
  const counters = {starts: 0, prepares: 0, settles: 0, verifies: 0, cancels: 0};
  let status: "running" | "succeeded" | "cancelled" = "running";
  let staged: ApprovedLocalTrainingStagedInput | undefined;
  const contents = new Map([["adapter_config.json", Buffer.from("{}")],
    ["adapter_model.safetensors", Buffer.from("Synthetic test bytes, not a model.")], ["tokenizer.json", Buffer.from("{}")]]);
  const sha = (value: Uint8Array | string) => "sha256:" + createHash("sha256").update(value).digest("hex");
  const forbidden = () => assert.fail("No ordinary runtime, installer, discovery or provider fallback.");
  const actualRuntime = await vi.importActual<typeof import("../../../../adapters/runtime/python")>("../../../../adapters/runtime/python");
  let admissionBound = false, originalReservations = 0;
  runtime.foundation.mockImplementation((options: any) => {
    assert.equal(options.supervisor.boundedLocalWorkerResourceProfile.processMemoryBytes, 1024 ** 3);
    assert.equal(options.supervisor.nativeWorkerResourceProfile, undefined);
    const actual = actualRuntime.createPythonRuntimeAdapterFoundation({...options,
      client: {...options.client, fetchImplementation: forbidden}});
    return {bindHostAdmission(check: () => void) {actual.bindHostAdmission(check); admissionBound = true;},
      supervisor: {start: forbidden, startWithoutInstalling: forbidden, async stop() {}, getStatus: () => "stopped"},
      runtimePort: {startTask: forbidden, startTaskWithoutInstalling: forbidden, getTaskStatus: forbidden, cancelTask: forbidden, listTasks: forbidden},
      createBoundedLocalTrainingPort(configuration: OriginalBoundedLocalTrainingConfiguration): ApprovedLocalModelTrainingPort {
        assert.ok(admissionBound, "The actual Foundation requires its original host lifecycle before its first training reservation.");
        const originalPort = actual.createBoundedLocalTrainingPort!(configuration);
        assert.equal(configuration.startupProfile.maximumModelBytes, 8 * 1024 ** 2);
        assert.equal(configuration.startupProfile.maximumOutputBytes, 8 * 1024 ** 2);
        return {createSession(definition, control, modelSource) {
          return {requestId: definition.requestId, workspaceId: definition.workspaceId,
            async prepare() {
              counters.prepares++; assert.ok(control.isCurrent() && await control.stillAllowed());
              const original = originalPort.createSession(definition, control, modelSource);
              assert.ok(original, "The real cold Foundation admits the original bound reservation."); originalReservations++;
              assert.equal(await original.settle(), true, "A bound, unprepared real session releases without worker or file effects.");
              const source = await modelSource!.read(); assert.equal(source?.localModelReference, f.model.localPath);
              return "ready";
            },
            async start(value, current) {
              counters.starts++; assert.ok(current() && control.isCurrent() && await control.stillAllowed()); staged = value;
              assert.equal(await readFile(value.recipe.path, "utf8"), "{}");
              assert.match(await readFile(value.payload.datasets[0].path!, "utf8"), /Synthetic question/);
              for (const [name, bytes] of contents) await writeFile(path.join(value.outputDirectory, name), bytes, {flag: "wx"});
              return {kind: "accepted", requestId: definition.requestId, workspaceId: definition.workspaceId, status: "running"};
            },
            async read() {return {requestId: definition.requestId, workspaceId: definition.workspaceId, taskType: TaskType.MODEL_TRAINING,
              status, concurrencyClass: "unknown", progress: {details: {epoch: 1, totalEpochs: 2, batch: 1, totalBatches: 4}}, data: {runId: definition.requestId, status,
                progress: {epoch: 1, totalEpochs: 2, batch: 1, totalBatches: 4}, ...(status === "succeeded" ? {
                  outputDirectory: staged!.outputDirectory, generatedModelCandidate: {displayName: "Synthetic trained adapter",
                    artifactForm: "adapter", serializationFormat: "adapter-safetensors", localPath: staged!.outputDirectory}} : {})}};},
            async cancel() {counters.cancels++; status = "cancelled"; return {requestId: definition.requestId, status, cancelled: true};},
            async settle() {counters.settles++; return true;},
            async verifyRetainedFiles(action) {
              counters.verifies++; assert.ok(action.isCurrent() && await action.stillAllowed());
              const files = await Promise.all([...contents].map(async ([name], fileIndex) => {
                const bytes = await readFile(path.join(staged!.outputDirectory, name));
                return {fileIndex, groupIndex: 0, name, role: "candidate" as const,
                  mediaType: name.endsWith(".json") ? "application/json" as const : "application/octet-stream" as const,
                  expectedSizeBytes: bytes.length, expectedSha256: sha(bytes),
                  key: `workspaces/${f.workspaceId}/artifacts/training-results/${"a".repeat(32)}/${fileIndex}`};
              }));
              const snapshot = {schema: "training-result-finalized-files-v1" as const, publicationId: "a".repeat(32),
                totalBytes: files.reduce((sum, row) => sum + row.expectedSizeBytes, 0), files};
              return {...snapshot, verification: "sha256-current-local-v1", manifestDigest: sha(JSON.stringify(snapshot))};
            }};
        }};
      }};
  });
  const host = composeDesktopHost({persistence: f, localIdentity: f.identity, runtimeDataRootDirectory: f.folder,
    artifactRepo: {huggingFaceTokenConfigFilePath: path.join(f.folder, "unused-token.json")},
    settings: {localSettingsFilePath: path.join(f.folder, "settings.json")}, logSink() {}});
  f.attachHost(host);
  for (const [key, value] of [[keys.memoryMiB, 1024], [keys.modelCopyMiB, 8], [keys.resultMiB, 8], [keys.durationMinutes, 1]] as const)
    await host.applicationSettings.updateValue({key, value});
  host.registerDesktopIpc({ipcMain: {handle() {}}, senderTrust: {isTrustedSender: () => true},
    storageRootDirectory: f.folder, runtimeRootDirectory: path.join(f.folder, "runtime")});
  const pairing = await host.getHeadlessConnection()!.beginPairing(f.workspaceId, () => true, "plan-review");
  assert.equal(pairing.status, "ready"); if (pairing.status !== "ready") return;
  const paired = await f.post(pairing, "/aisb-headless/v1/pair", {pairingCode: pairing.pairingCode}); assert.ok(paired.ok);
  const {credential, registeredClientId} = paired.value;
  const post = (route: string, body: unknown) => f.post(pairing, route, body, credential);
  const described = await post("/aisb-headless/v1/read", {version, operation: "host.describe", input: {}});
  const hostIncarnationId = described.value.hostIncarnationId;
  const read = (operation: string, input: object) => post("/aisb-headless/v1/read", {version, operation,
    input: {hostIncarnationId, workspaceId: f.workspaceId, ...input}});
  const recorded = await read("models.record", {modelRecordId: f.model.modelRecordId}); assert.ok(recorded.ok);
  const model = {modelRecordId: recorded.value.model.modelRecordId, updatedAt: recorded.value.model.updatedAt};
  const dataset = {datasetId: f.dataset.datasetId, versionId: f.dataset.versionId, versionDigest: f.dataset.versionDigest};
  const inputs = await read("models.preview-training-inputs", {model, dataset}); assert.ok(inputs.ok, JSON.stringify(inputs));
  const submit = async (steps: unknown[]) => {
    const proposal = {hostIncarnationId, workspaceId: f.workspaceId, steps};
    const parsed = parseHeadlessBuildPlanProposal(proposal, hostIncarnationId, {allowLocalFileSave: false,
      allowModelTraining: true, allowModelTrainingSave: true}); assert.ok(parsed.ok);
    const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
    const reply = await post(HEADLESS_PLAN_REVIEW_PATH, {version, operation: "plan.submit", input: {...proposal, fingerprint}});
    assert.ok(reply.ok, JSON.stringify(reply)); return fingerprint;
  };
  const run = (fingerprint: string, approvalRevision = 2) => post(HEADLESS_PLAN_STEP_PATH, {version, operation: "plan.run-step",
    input: {hostIncarnationId, workspaceId: f.workspaceId, fingerprint, approvalRevision, step: 1}});
  const approve = async (fingerprint: string) => {
    const approvals = host.getHeadlessPlanApprovals()!, selection = {workspaceId: f.workspaceId, registeredClientId, fingerprint};
    const opened = await approvals.open(selection, {channel: "app-popup", isCurrent: () => true}); assert.ok(opened.ok, JSON.stringify(opened));
    const result = await approvals.decide(selection, {fingerprint, expectedRevision: 1, decision: {kind: "approve", mode: "whole-plan"}},
      {channel: "app-popup", isCurrent: () => true}); assert.ok(result.ok, JSON.stringify(result));
  };
  const fingerprint = await submit([{operation: "models.train", idempotencyKey: randomUUID(), name: "Synthetic training",
    model, dataset, resourcePolicy: inputs.value.resourcePolicy, training: {trainingTask: "llm-instruction", method: "lora",
      commonParameters: {maxSteps: 1, seed: 0}, validation: {enabled: false}}}]);
  assert.equal((await run(fingerprint, 1)).ok, false); assert.equal(counters.starts, 0);
  await approve(fingerprint);
  const started = await run(fingerprint); assert.ok(started.ok, JSON.stringify(started));
  assert.equal(counters.starts, 1); assert.equal(counters.prepares, 1);
  const selection = {kind: "plan-step", fingerprint, step: 1};
  const running = await read("models.training-task", {selection}); assert.ok(running.ok, JSON.stringify(running));
  assert.equal(running.value.state, "running"); assert.equal(running.value.percent, 25);
  assert.equal((await read("models.review-training", {selection, mode: "current-files"})).ok, false);
  status = "succeeded";
  const finished = await read("models.training-task", {selection}); assert.ok(finished.ok, JSON.stringify(finished));
  assert.equal(finished.value.resultReview, "pending"); assert.ok(counters.settles > 0);
  const review = await read("models.review-training", {selection, mode: "current-files"}); assert.ok(review.ok, JSON.stringify(review));
  assert.equal(review.value.currentCandidate.fileCount, 3);
  assert.equal(review.value.verification.outputQuality, "not-evaluated");
  assert.doesNotMatch(JSON.stringify({running, finished, review}), /localPath|outputDirectory|Synthetic question|Synthetic test bytes/);
  const saveFingerprint = await submit([{operation: "models.save-training", idempotencyKey: randomUUID(), name: "Saved synthetic adapter",
    taskId: review.value.taskId, candidateDigest: review.value.currentCandidate.candidateDigest}]);
  assert.equal((await run(saveFingerprint, 1)).ok, false, "Training approval grants no Save.");
  await approve(saveFingerprint);
  const saved = await run(saveFingerprint); assert.ok(saved.ok, JSON.stringify(saved));
  const repeated = await run(saveFingerprint); assert.ok(repeated.ok); assert.equal(repeated.value.kind, "replayed");
  assert.deepEqual(repeated.value.reference, saved.value.reference, "Original Save is idempotent.");
  const listed = await read("models.inventory", {}); assert.ok(listed.ok, JSON.stringify(listed));
  assert.equal(listed.value.models.filter((row: any) => row.modelRecordId === saved.value.reference.modelRecordId).length, 1);
  assert.equal(listed.value.models.length, 2);
  const control = await post(HEADLESS_MODEL_TASK_CONTROL_PATH, {version, operation: "models.cancel-training",
    input: {hostIncarnationId, workspaceId: f.workspaceId, selection}});
  assert.ok(control.ok, JSON.stringify(control)); assert.equal(control.value.cancellation, "requested-unconfirmed");
  assert.equal(counters.cancels, 0); assert.equal(counters.starts, 1); assert.equal(f.reads(), 0);
  status = "running";
  const cancelFingerprint = await submit([{operation: "models.train", idempotencyKey: randomUUID(), name: "Synthetic cancellable training",
    model, dataset, resourcePolicy: inputs.value.resourcePolicy, training: {trainingTask: "llm-instruction", method: "lora",
      commonParameters: {maxSteps: 1, seed: 0}, validation: {enabled: false}}}]);
  await approve(cancelFingerprint); assert.ok((await run(cancelFingerprint)).ok);
  const cancelSelection = {kind: "plan-step", fingerprint: cancelFingerprint, step: 1};
  const secondPairing = await host.getHeadlessConnection()!.beginPairing(f.workspaceId, () => true, "plan-review");
  assert.equal(secondPairing.status, "ready"); if (secondPairing.status !== "ready") return;
  const other = await f.post(secondPairing, "/aisb-headless/v1/pair", {pairingCode: secondPairing.pairingCode}); assert.ok(other.ok);
  const cancellation = {version, operation: "models.cancel-training", input: {hostIncarnationId, workspaceId: f.workspaceId, selection: cancelSelection}};
  const foreign = await f.post(secondPairing, HEADLESS_MODEL_TASK_CONTROL_PATH, cancellation, other.value.credential);
  assert.equal(foreign.ok, false); assert.equal(counters.cancels, 0, "Another paired client cannot adopt this task.");
  const cancelled = await post(HEADLESS_MODEL_TASK_CONTROL_PATH, cancellation); assert.ok(cancelled.ok, JSON.stringify(cancelled));
  assert.equal(cancelled.value.cancellation, "requested-unconfirmed"); assert.equal(counters.cancels, 1);
  const terminal = await read("models.training-task", {selection: cancelSelection}); assert.ok(terminal.ok, JSON.stringify(terminal));
  assert.equal(terminal.value.state, "cancelled"); assert.equal(counters.starts, 2);
  assert.equal(originalReservations, 2);
  const files = await readdir(f.folder); assert.ok(!files.some(name => name.startsWith("ai-system-builder-training-datasets-")));
}, 30_000);
vi.mock("../../../../adapters/runtime/python", async original => ({
  ...await original<typeof import("../../../../adapters/runtime/python")>(),
  createPythonRuntimeAdapterFoundation: runtime.foundation,
}));
afterEach(() => {vi.clearAllMocks(); vi.unstubAllEnvs();});

it("production Desktop pairs exact training input/limit review and both approval channels without loading a runtime", async () => {
  const f = await trainingPublicFixture(cleanup => afterEach(cleanup));
  runtime.foundation.mockImplementation(() => assert.fail("Review cannot create a Python foundation."));
  const host = composeDesktopHost({persistence: f, localIdentity: f.identity, runtimeDataRootDirectory: f.folder,
    artifactRepo: {huggingFaceTokenConfigFilePath: path.join(f.folder, "unused-token.json")},
    settings: {localSettingsFilePath: path.join(f.folder, "settings.json")}, logSink() {}});
  f.attachHost(host);
  for (const [key, value] of [[keys.memoryMiB, 1024], [keys.modelCopyMiB, 8], [keys.resultMiB, 8], [keys.durationMinutes, 1]] as const)
    await host.applicationSettings.updateValue({key, value});
  host.registerDesktopIpc({ipcMain: {handle() {}}, senderTrust: {isTrustedSender: () => true},
    storageRootDirectory: f.folder, runtimeRootDirectory: path.join(f.folder, "runtime")});
  const connector = host.getHeadlessConnection(); assert.ok(connector);
  const pairing = await connector.beginPairing(f.workspaceId, () => true, "plan-review"); assert.equal(pairing.status, "ready");
  if (pairing.status !== "ready") return;
  const paired = await f.post(pairing, "/aisb-headless/v1/pair", {pairingCode: pairing.pairingCode}); assert.ok(paired.ok);
  const {credential, registeredClientId} = paired.value;
  const described = await f.post(pairing, "/aisb-headless/v1/read", {version, operation: "host.describe", input: {}}, credential);
  assert.ok(described.ok); assert.ok(described.value.operations.includes("models.preview-training-inputs"));
  const hostIncarnationId = described.value.hostIncarnationId;
  const recorded = await f.post(pairing, "/aisb-headless/v1/read", {version, operation: "models.record",
    input: {hostIncarnationId, workspaceId: f.workspaceId, modelRecordId: f.model.modelRecordId}}, credential);
  assert.ok(recorded.ok, JSON.stringify(recorded));
  const input = {hostIncarnationId, workspaceId: f.workspaceId,
    model: {modelRecordId: recorded.value.model.modelRecordId, updatedAt: recorded.value.model.updatedAt},
    dataset: {datasetId: f.dataset.datasetId, versionId: f.dataset.versionId, versionDigest: f.dataset.versionDigest}};
  observations.grants = 0;
  const preview = await f.post(pairing, "/aisb-headless/v1/read", {version, operation: "models.preview-training-inputs", input}, credential);
  assert.ok(preview.ok, JSON.stringify({preview, grantObservations: observations.grants}));
  const value = readHeadlessModelTrainingInputsValue(preview.value, input); assert.ok(value?.resourcePolicy);
  assert.equal(value.resourcePolicy.memoryBytes, 1024 ** 3); assert.equal(value.resourcePolicy.maximumDurationSeconds, 60);
  assert.equal(value.verification.inputBytes, "not-checked"); assert.equal(value.verification.resourceAdmission, "not-checked");
  assert.doesNotMatch(JSON.stringify(preview), /localPath|synthetic-model|private\/synthetic/);
  await host.applicationSettings.updateValue({key: keys.memoryMiB, value: 2048});
  const unchanged = await f.post(pairing, "/aisb-headless/v1/read", {version, operation: "models.preview-training-inputs", input}, credential);
  assert.ok(unchanged.ok); assert.deepEqual(unchanged.value.resourcePolicy, value.resourcePolicy);
  for (const channel of ["app-popup", "authenticated-chat"] as const) {
    const steps = [{operation: "models.train", idempotencyKey: randomUUID(), name: "Synthetic training",
      model: input.model, dataset: input.dataset, training: {trainingTask: "llm-instruction", method: "lora",
        commonParameters: {maxSteps: 1, seed: 0}, validation: {enabled: false}}, resourcePolicy: value.resourcePolicy}];
    const parsed = parseHeadlessBuildPlanProposal({hostIncarnationId, workspaceId: f.workspaceId, steps}, hostIncarnationId,
      {allowLocalFileSave: false, allowModelTraining: true}); assert.ok(parsed.ok);
    const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
    const submitted = await f.post(pairing, HEADLESS_PLAN_REVIEW_PATH, {version, operation: "plan.submit",
      input: {hostIncarnationId, workspaceId: f.workspaceId, steps, fingerprint}}, credential);
    assert.ok(submitted.ok, JSON.stringify(submitted));
    const beforeApproval = await f.post(pairing, HEADLESS_PLAN_STEP_PATH, {version, operation: "plan.run-step",
      input: {hostIncarnationId, workspaceId: f.workspaceId, fingerprint, approvalRevision: 1, step: 1}}, credential);
    assert.equal(beforeApproval.ok, false);
    const approvals = host.getHeadlessPlanApprovals(); assert.ok(approvals);
    const selection = {workspaceId: f.workspaceId, registeredClientId, fingerprint};
    const opened = await approvals.open(selection, {channel, isCurrent: () => true}); assert.ok(opened.ok, JSON.stringify(opened));
    assert.equal(opened.snapshot.preview.version, "aisb-build-plan-preview-v15");
    const decision = await approvals.decide(selection, {fingerprint, expectedRevision: 1, decision: {kind: "approve", mode: "whole-plan"}},
      {channel, isCurrent: () => true}); assert.ok(decision.ok, JSON.stringify(decision));
  }
  assert.equal(runtime.foundation.mock.calls.length, 0); assert.equal(f.reads(), 0, "No provider metadata or model request.");
  assert.equal(host.getFeatureLifecycleState().find(entry => entry.featureKey === "model-registry")?.loaded, false);
});
