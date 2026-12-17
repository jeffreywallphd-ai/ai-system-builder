import assert from "node:assert/strict";
import {exerciseTrainingPortfolioWorkflow, trainingPortfolioMetricsWithinPolicy, trainingPortfolioPollInterval} from "./headless-training-portfolio-observation";
import test from "node:test";
import {createPublicTrainingRuntimeDiagnostics, exercisePublicTrainingWorkflow, type PublicTrainingWorkflowOptions} from "./public-training-workflow";
import {PUBLIC_MODEL_HOST_CPU_LIMITS, checkedPublicTrainingRuntimeDiagnostic, preparePublicModelHostObservation,
  preparePublicTrainingRuntimeDiagnostic} from "./public-model-host-inputs";
import {lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";

const diagnosticOrigin = "http://127.0.0.1:43111";
const diagnosticRead = diagnosticOrigin + "/training/original/11111111-1111-4111-8111-111111111111/read";

test("runtime diagnostics preserve original request/reply and store only fixed operational fields", async () => {
  const secret = "private-canary-not-for-diagnostics";
  const response = Response.json({record: {status: "running", progress: {stage: "initializing", message: secret},
    data: {prompt: secret, error: {details: {stage: "model-loading", path: secret}}}}});
  const headers = Object.defineProperty({}, "authorization", {get() {throw Error("must not inspect headers");}});
  const init = {method: "POST", headers, body: secret}; let requests = 0;
  const probe = createPublicTrainingRuntimeDiagnostics(diagnosticOrigin, (async (input, options) => {
    requests++; assert.equal(input, diagnosticRead); assert.equal(options, init); return response;
  }) as typeof fetch);
  const original = await probe.fetch(diagnosticRead, init);
  assert.equal(original, response); assert.equal(requests, 1); assert.match(await original.text(), new RegExp(secret));
  const snapshot = probe.snapshot(); assert.equal(snapshot.observations, 1); assert.equal(snapshot.unavailable, false);
  assert.equal(snapshot.changes[0]!.producerStage, "initializing"); assert.equal(snapshot.changes[0]!.failureStage, "model-loading");
  assert.doesNotMatch(JSON.stringify(snapshot), /private-canary|authorization|prompt|path|message/);
});

test("runtime diagnostics do not clone other origins/routes or change upstream rejection", async () => {
  let clones = 0; const response = Response.json({private: true});
  response.clone = () => {clones++; throw Error("must not clone");};
  const probe = createPublicTrainingRuntimeDiagnostics(diagnosticOrigin, (async () => response) as typeof fetch);
  for (const url of ["https://huggingface.co/private", diagnosticOrigin + "/health", diagnosticOrigin + "/training/original/prepare"])
    assert.equal(await probe.fetch(url), response);
  assert.equal(clones, 0); assert.equal(probe.snapshot().observations, 0);
  const error = new Error("private upstream failure");
  const failed = createPublicTrainingRuntimeDiagnostics(diagnosticOrigin, (async () => {throw error;}) as typeof fetch);
  await assert.rejects(failed.fetch(diagnosticRead), value => value === error);
  assert.equal(failed.snapshot().observations, 1); assert.equal(failed.snapshot().unavailable, true);
  assert.equal(failed.snapshot().changes[0]!.httpStatus, 0); assert.equal(failed.snapshot().changes[0]!.errorCode, "fetch-rejected");
  assert.doesNotMatch(JSON.stringify(failed.snapshot()), /private upstream failure/);
  await assert.rejects(failed.fetch("https://huggingface.co/private"), value => value === error);
  assert.equal(failed.snapshot().observations, 1, "Unrelated rejected calls are not observed");
});

test("bad, oversized and unknown diagnostic bodies cannot change the original response", async () => {
  for (const body of ["{invalid", "x".repeat(128 * 1024 + 1), JSON.stringify({record: {status: "private-canary", progress: {stage: "private-stage"}}})]) {
    const response = new Response(body), probe = createPublicTrainingRuntimeDiagnostics(diagnosticOrigin, (async () => response) as typeof fetch);
    assert.equal(await probe.fetch(diagnosticRead), response); assert.equal(await response.text(), body);
    assert.doesNotMatch(JSON.stringify(probe.snapshot()), /private-canary|private-stage/);
  }
  const probe = createPublicTrainingRuntimeDiagnostics(diagnosticOrigin, (async () => new Response("{invalid")) as typeof fetch);
  await probe.fetch(diagnosticRead); assert.equal(probe.snapshot().unavailable, true);
});

test("a slow diagnostic clone expires while the original body and response stay usable", async () => {
  let source!: ReadableStreamDefaultController<Uint8Array>;
  const response = new Response(new ReadableStream<Uint8Array>({start(controller) {source = controller;}}));
  const probe = createPublicTrainingRuntimeDiagnostics(diagnosticOrigin, (async () => response) as typeof fetch);
  try {
    assert.equal(await probe.fetch(diagnosticRead), response); assert.equal(probe.snapshot().unavailable, true);
    source.enqueue(new TextEncoder().encode("original bytes")); source.close(); assert.equal(await response.text(), "original bytes");
  } finally {try {source.close();} catch { /* Already closed. */ }}
});

test("present unknown error codes and stages remain redacted and explicitly unavailable", async () => {
  for (const [status, body] of [[409, {error: "unknown-private-code"}],
    [200, {record: {status: "running", progress: {stage: "unknown-private-stage"}}}]] as const) {
    const response = Response.json(body, {status}), probe = createPublicTrainingRuntimeDiagnostics(diagnosticOrigin,
      (async () => response) as typeof fetch);
    assert.equal(await probe.fetch(diagnosticRead), response); assert.deepEqual(await response.json(), body);
    const snapshot = probe.snapshot(); assert.equal(snapshot.unavailable, true);
    assert.equal(snapshot.changes[0]!.httpStatus, status);
    assert.doesNotMatch(JSON.stringify(snapshot), /unknown-private-code|unknown-private-stage/);
  }
});

test("diagnostic changes and passive persisted records are bounded and create-only", async () => {
  let counter = 0;
  const probe = createPublicTrainingRuntimeDiagnostics(diagnosticOrigin, (async () => Response.json({record: {
    status: ++counter % 2 ? "running" : "queued", progress: {stage: "training"}}})) as typeof fetch);
  for (let i = 0; i < 40; i++) await probe.fetch(diagnosticRead);
  const snapshot = probe.snapshot(); assert.equal(snapshot.observations, 40); assert.equal(snapshot.changes.length, 32);
  assert.equal(snapshot.unavailable, true);
  let hooks = 0; const active = [...snapshot.changes];
  Object.defineProperty(active, "0", {get() {hooks++; return snapshot.changes[0];}, enumerable: true});
  assert.throws(() => checkedPublicTrainingRuntimeDiagnostic({...snapshot, changes: active})); assert.equal(hooks, 0);
  assert.throws(() => checkedPublicTrainingRuntimeDiagnostic({...snapshot, changes: [{...snapshot.changes[0], errorCode: "private-canary"}]}));
  const parent = await realpath(tmpdir()), root = await realpath(await mkdtemp(path.join(parent, "safe-runtime-diag-")));
  const identity = await lstat(root, {bigint: true});
  try {
    await mkdir(path.join(root, ".local-codex")); const primary = await preparePublicModelHostObservation(root);
    assert.match(primary.recordId, /^[a-f0-9]{32}$/); assert.ok(Object.isFrozen(primary));
    const originalId = primary.recordId;
    assert.equal(Reflect.set(primary, "recordId", "f".repeat(32)), false); assert.equal(primary.recordId, originalId);
    for (const invalid of ["../escape", "A".repeat(32), "a".repeat(31), "a".repeat(33)])
      await assert.rejects(preparePublicTrainingRuntimeDiagnostic(root, invalid));
    await assert.rejects(lstat(path.join(root, ".local-codex/headless-public-model-diagnostics")),
      "Invalid IDs must fail before creating the companion directory");
    const write = await preparePublicTrainingRuntimeDiagnostic(root, primary.recordId);
    await write(snapshot); await assert.rejects(write(snapshot));
    const directory = path.join(root, ".local-codex/headless-public-model-diagnostics"), files = await readdir(directory);
    assert.deepEqual(files, [primary.recordId + ".json"]);
    assert.deepEqual(JSON.parse(await readFile(path.join(directory, files[0]!), "utf8")),
      {schema_version: "public-training-runtime-record-v1", observation_id: primary.recordId, diagnostic: snapshot});
    assert.deepEqual(await readdir(path.join(root, ".local-codex/headless-public-model-host-feature")), [],
      "A companion diagnostic does not manufacture primary terminal evidence");
    const terminal = {schema_version: "public-model-host-observation-v1", status: "failed", stage: "admission",
      observations: 0, progressObservations: 0, originalShutdownConfirmed: false, freshFixtureRemoved: false,
      errorKind: "Error", publicCode: null, modelQualityTested: false};
    await primary(terminal);
    assert.deepEqual(JSON.parse(await readFile(path.join(root, ".local-codex/headless-public-model-host-feature", primary.recordId + ".json"), "utf8")), terminal);
  } finally {
    const current = await lstat(root, {bigint: true}); assert.equal(current.dev, identity.dev); assert.equal(current.ino, identity.ino);
    assert.equal(path.dirname(root), parent); assert.equal(await realpath(root), root); await rm(root, {recursive: true});
  }
});

const fixtureHost = "11111111-1111-4111-8111-111111111111";
const fixtureTask = "22222222-2222-4222-8222-222222222222";
const fixtureSavedModel = "model_headless_trained_" + "e".repeat(32);
const fixtureDigest = "sha256:" + "d".repeat(64);
const fixtureModelUpdatedAt = "2026-11-28T00:00:00.000Z";

function fixture(mode: "success" | "failed-training" | "deny-save" | "empty-candidate" = "success") {
  const fingerprints = ["a".repeat(64), "b".repeat(64)], approved: string[] = [], effects: string[] = [], stages: string[] = [];
  const facts = {observations: 0, progressObservations: 0}, selections: unknown[] = [];
  const originalDataset = {datasetId: "dataset.synthetic", versionId: "version.1", versionDigest: "sha256:" + "c".repeat(64)};
  const dataset = {...originalDataset};
  let polls = 0, previews = 0;
  const task = {workspaceId: "workspace.synthetic", taskId: fixtureTask, plan: {fingerprint: fingerprints[0], step: 1}};
  const options: PublicTrainingWorkflowOptions = {workspaceId: "workspace.synthetic", modelRecordId: "model.base", dataset, facts,
    phase(value) {stages.push(value);},
    async approve(fingerprint, kind) {
      assert.equal(fingerprint, fingerprints[kind === "training" ? 0 : 1]);
      if (kind === "save" && mode === "deny-save") throw Error("Synthetic Save denied.");
      approved.push(fingerprint);
    },
    async call(name, input) {
      if (name === "aisb_host_describe") {dataset.versionId = "mutated-after-entry"; return {hostIncarnationId: fixtureHost};}
      assert.equal(input.workspaceId, "workspace.synthetic"); assert.equal(input.hostIncarnationId, fixtureHost);
      const selection = input.selection as Record<string, unknown> | undefined;
      if (name === "aisb_model_metadata") return {model: {modelRecordId: selection!.modelRecordId, updatedAt: fixtureModelUpdatedAt}};
      if (name === "aisb_preview_build_plan") {previews++; return {fingerprint: fingerprints[previews - 1]};}
      if (name === "aisb_request_build_plan_approval") return {status: "pending"};
      if (name === "aisb_build_plan_approval_status") {
        assert.deepEqual(Object.keys(input).sort(), ["fingerprint", "hostIncarnationId", "workspaceId"]);
        assert.ok(approved.includes(input.fingerprint as string));
        return {fingerprint: input.fingerprint, revision: 2, stepCount: 1, expiresAt: 10_000,
          status: "approved", approvedSteps: 1, mode: "whole-plan"};
      }
      if (name === "aisb_run_approved_build_step") {
        assert.ok(approved.includes(input.fingerprint as string), "No effect before its original separate approval.");
        const kind = input.fingerprint === fingerprints[0] ? "training" : "save";
        const lineage = {workspaceId: task.workspaceId, taskId: task.taskId};
        effects.push(kind);
        return {fingerprint: input.fingerprint, step: 1, approvalRevision: 2, expiresAt: 10_000,
          ...(kind === "training" ? {kind: "started", operation: "models.train", reference: lineage}
            : {kind: "committed", operation: "models.save-training", reference: {...lineage, modelRecordId: fixtureSavedModel,
              candidateDigest: fixtureDigest, storageProfile: "bounded-local-v1", runtimeReadiness: "not-checked"}})};
      }
      assert.equal(name, "aisb_model_workflow");
      if (selection!.kind === "training-inputs") {
        assert.deepEqual(selection!.dataset, originalDataset);
        return {resourcePolicy: {memoryBytes: PUBLIC_MODEL_HOST_CPU_LIMITS.processMemoryBytes}};
      }
      selections.push(selection!.task);
      assert.deepEqual(selection!.task, {kind: "plan-step", fingerprint: fingerprints[0], step: 1});
      if (selection!.kind === "training-task") {
        polls++;
        const state = mode === "failed-training" ? "failed" : ["queued", "running", "succeeded"][polls - 1];
        return {...task, state, percent: 50, progress: {epoch: 1, totalEpochs: 1, batch: 1, totalBatches: 2},
          registration: "requires-separate-approval", resultReview: state === "succeeded" ? "pending" : "not-ready",
          runtimeReadiness: "not-checked", outputQuality: "not-evaluated"};
      }
      assert.equal(selection!.kind, "completed-training"); assert.equal(selection!.mode, "current-files");
      return {...task, registration: "requires-separate-approval", comparison: {state: "not-recorded"},
        verification: {inputs: "recorded-not-rechecked", retainedFiles: "not-checked", runtimeReadiness: "not-checked",
          hardware: "not-recorded", outputQuality: "not-evaluated"},
        provenance: {modelRecordId: options.modelRecordId, modelUpdatedAt: fixtureModelUpdatedAt, ...originalDataset,
          recipeDigest: fixtureDigest, proposalDigest: fixtureDigest, trainingTask: "llm-instruction", method: "lora",
          trainingInputCount: 1, validationInputCount: 0, inputBytes: 16, recipeBytes: 2},
        candidate: {requestedName: "Generated Tiny adapter", artifactForm: "adapter", serializationFormat: "adapter-safetensors", recordedSizeBytes: 20},
        currentCandidate: {verification: "sha256-current-local-v1", fileCount: mode === "empty-candidate" ? 0 : 3,
          candidateDigest: fixtureDigest, manifestDigest: fixtureDigest, candidateFileCount: 3, totalBytes: 20, execution: {state: "not-recorded"}}};
    }};
  return {options, facts, effects, approved, stages, selections};
}

test("shared public journey keeps one original task, reports observed status and separately approves Save", async () => {
  const f = fixture(); const result = await exercisePublicTrainingWorkflow(f.options);
  assert.deepEqual(result, {modelRecordId: fixtureSavedModel}); assert.deepEqual(f.effects, ["training", "save"]);
  assert.equal(f.approved.length, 2); assert.equal(f.facts.observations, 3); assert.equal(f.facts.progressObservations, 1);
  assert.equal(f.selections.length, 4); assert.equal(f.stages[f.stages.length - 1], "saved-record");
});

test("Save refusal does not submit a Save effect or repeat the training start", async () => {
  const f = fixture("deny-save"); await assert.rejects(exercisePublicTrainingWorkflow(f.options), /Save denied/);
  assert.deepEqual(f.effects, ["training"]); assert.equal(f.approved.length, 1); assert.equal(f.stages[f.stages.length - 1], "save-approval");
});

for (const mode of ["failed-training", "empty-candidate"] as const) test(mode + " cannot supply a Save or synthetic success", async () => {
  const f = fixture(mode); await assert.rejects(exercisePublicTrainingWorkflow(f.options));
  assert.deepEqual(f.effects, ["training"]); assert.equal(f.approved.length, 1);
});

test("the portfolio measures the original Tiny workflow and proves denial before approvals and after withdrawal", async () => {
  const {options, approved, effects} = fixture();
  const original = options.call;
  let pendingReads = 0;
  let withdrew = false;
  const result = await exerciseTrainingPortfolioWorkflow({...options, async call(name, input) {
    const value = await original(name, input);
    return name === "aisb_request_build_plan_approval" ? {...value, revision: 1} : value;
  }}, {
    async callBeforeApproval(name, input) {
      assert.equal(name, "aisb_run_approved_build_step");
      assert.equal(input.workspaceId, options.workspaceId);
      assert.equal(input.approvalRevision, 1);
      assert.equal(approved.length, pendingReads++);
      assert.ok(!approved.includes(input.fingerprint as string));
      return {ok: false, code: "headless.forbidden"};
    },
    async withdraw() {assert.deepEqual(effects, ["training", "save"]); withdrew = true;},
    async callAfterWithdrawal(name, input) {
      assert.ok(withdrew);
      assert.equal(name, "aisb_model_workflow");
      assert.deepEqual(input.selection, {kind: "completed-training", task: {kind: "plan-step", fingerprint: "a".repeat(64), step: 1}, mode: "current-files"});
      return {ok: false, code: "headless.forbidden"};
    },
  });
  assert.equal(result.saved.modelRecordId, fixtureSavedModel);
  assert.equal(result.provedPreapprovalDenials, 2);
  assert.equal(result.candidateReadWithdrawn, true);
  assert.equal(result.observation.statusPolls, 5);
  assert.ok(trainingPortfolioMetricsWithinPolicy("desktop", result.observation, 256));
  assert.equal(trainingPortfolioMetricsWithinPolicy("desktop", result.observation, null), false);
});

test("the portfolio waits for committed approval, counts the reads and refuses another approval revision", async () => {
  for (const wrongRevision of [false, true]) {
    const {options, approved, effects} = fixture();
    const original = options.call;
    const reads = new Map<unknown, number>();
    const trial = exerciseTrainingPortfolioWorkflow({...options, async call(name, input) {
      const value = await original(name, input);
      if (name === "aisb_request_build_plan_approval") return {...value, revision: 1};
      if (name !== "aisb_build_plan_approval_status") return value;
      assert.ok(approved.includes(input.fingerprint as string));
      const observed = (reads.get(input.fingerprint) ?? 0) + 1;
      reads.set(input.fingerprint, observed);
      assert.equal(effects.length, reads.size - 1);
      if (observed === 1) return {fingerprint: input.fingerprint, revision: 1, stepCount: 1,
        expiresAt: 10_000, status: "pending", approvedSteps: 0};
      if (wrongRevision) return {...value, revision: 3};
      return input.fingerprint === "b".repeat(64) ? {...value, mode: "each-change"} : value;
    }}, {
      approvalMode: kind => kind === "training" ? "whole-plan" : "each-change",
      async callBeforeApproval() {return {ok: false, code: "headless.forbidden"};},
      async callAfterWithdrawal() {return {ok: false, code: "headless.forbidden"};},
      async withdraw() {assert.deepEqual([...reads.values()], [2, 2]);},
    });
    if (wrongRevision) {
      await assert.rejects(trial, /expected approval did not commit/);
      assert.deepEqual(effects, []);
      assert.deepEqual([...reads.values()], [2]);
    } else {
      const result = await trial;
      assert.deepEqual(effects, ["training", "save"]);
      assert.equal(result.observation.actionCalls, 14);
      assert.equal(result.observation.statusPolls, 7);
    }
  }
});

const portfolioMismatchErrors = {
  "replayed-start": /one fresh training task/,
  "different-progress-task": /original task and plan step/,
  "different-review-plan": /original task and plan step/,
  "different-model-revision": /selected model and dataset version/,
  "different-dataset": /selected model and dataset version/,
  "different-saved-digest": /reviewed candidate from the original task/,
};
for (const [mismatch, error] of Object.entries(portfolioMismatchErrors))
  test(`the portfolio refuses a valid-looking reply with ${mismatch}`, async () => {
    const {options, effects} = fixture();
    const original = options.call;
    let sawSavedMetadata = false;
    await assert.rejects(exerciseTrainingPortfolioWorkflow({...options, async call(name, input) {
      const reply = await original(name, input);
      const selection = input.selection as {kind?: string; modelRecordId?: string} | undefined;
      if (name === "aisb_request_build_plan_approval") return {...reply, revision: 1};
      if (selection?.modelRecordId === fixtureSavedModel) sawSavedMetadata = true;
      if (name === "aisb_run_approved_build_step" && reply.operation === "models.train" && mismatch === "replayed-start")
        return {...reply, kind: "replayed"};
      if (selection?.kind === "training-task" && mismatch === "different-progress-task") return {...reply, taskId: fixtureHost};
      if (selection?.kind === "completed-training" && mismatch === "different-review-plan")
        return {...reply, plan: {...reply.plan, fingerprint: "b".repeat(64)}};
      if (selection?.kind === "completed-training" && mismatch === "different-model-revision")
        return {...reply, provenance: {...reply.provenance, modelUpdatedAt: "2026-11-29T00:00:00.000Z"}};
      if (selection?.kind === "completed-training" && mismatch === "different-dataset")
        return {...reply, provenance: {...reply.provenance, versionId: "version.2"}};
      if (name === "aisb_run_approved_build_step" && reply.operation === "models.save-training" && mismatch === "different-saved-digest")
        return {...reply, reference: {...reply.reference, candidateDigest: "sha256:" + "f".repeat(64)}};
      return reply;
    }}, {
      async callBeforeApproval() {return {ok: false, code: "headless.forbidden"};},
      async withdraw() {assert.fail("Invalid evidence must not reach the withdrawal check.");},
      async callAfterWithdrawal() {assert.fail("Invalid evidence must not reach the withdrawn read.");},
    }), error);
    assert.deepEqual(effects, mismatch === "different-saved-digest" ? ["training", "save"] : ["training"]);
    assert.equal(sawSavedMetadata, false);
  });

test("an ambiguous preapproval reply needs original pending and absent-effect evidence before and after the attempt", async () => {
  const {options, approved, effects} = fixture();
  const original = options.call;
  const observed: string[] = [];
  const workflow = await exerciseTrainingPortfolioWorkflow({...options, async call(name, input) {
    const value = await original(name, input);
    return name === "aisb_request_build_plan_approval" ? {...value, revision: 1} : value;
  }}, {
    async inspectPendingApproval(scope, kind) {
      observed.push(kind);
      assert.equal(scope.workspaceId, options.workspaceId);
      assert.equal(scope.step, 1);
      assert.ok(!approved.includes(scope.fingerprint));
      return {fingerprint: scope.fingerprint, approvalRevision: scope.approvalRevision, state: "pending", effect: "absent"};
    },
    async callBeforeApproval() {return {ok: false, code: "headless.operation-unconfirmed"};},
    async withdraw() {assert.deepEqual(effects, ["training", "save"]);},
    async callAfterWithdrawal() {return {ok: false, code: "headless.forbidden"};},
  });
  assert.deepEqual(observed, ["training", "training", "save", "save"]);
  assert.equal(workflow.provedPreapprovalDenials, 2);
});

for (const mismatch of ["no-owner", "moved-plan", "recorded-effect", "sensitive-witness"] as const)
  test(`the portfolio refuses ambiguous evidence with ${mismatch} before starting training`, async () => {
    const {options, effects} = fixture();
    const original = options.call;
    let audits = 0;
    await assert.rejects(exerciseTrainingPortfolioWorkflow({...options, async call(name, input) {
      const value = await original(name, input);
      return name === "aisb_request_build_plan_approval" ? {...value, revision: 1} : value;
    }}, {
      ...(mismatch === "no-owner" ? {} : {async inspectPendingApproval(scope: {
        fingerprint: string; approvalRevision: number;
      }) {
        const after = audits++ > 0;
        return {fingerprint: after && mismatch === "moved-plan" ? "0".repeat(64) : scope.fingerprint,
          approvalRevision: scope.approvalRevision, state: "pending",
          effect: after && mismatch === "sensitive-witness" ? "synthetic-private-text"
            : after && mismatch === "recorded-effect" ? "recorded" : "absent"};
      }}),
      async callBeforeApproval() {return {ok: false, code: "headless.operation-unconfirmed"};},
      async withdraw() {assert.fail("Training must not run when the pending evidence is ambiguous.");},
      async callAfterWithdrawal() {assert.fail("No completed task is available.");},
    }), (error: unknown) => error instanceof Error && !error.message.includes("synthetic-private-text"));
    assert.deepEqual(effects, []);
  });

test("an unavailable approval probe cannot count as an authoritative denial or start training", async () => {
  const {options, effects} = fixture();
  const original = options.call;
  await assert.rejects(exerciseTrainingPortfolioWorkflow({...options, async call(name, input) {
    const value = await original(name, input);
    return name === "aisb_request_build_plan_approval" ? {...value, revision: 1} : value;
  }}, {
    async callBeforeApproval() {return {ok: false, code: "headless.unavailable"};},
    async withdraw() {assert.fail("There is no accepted workflow to retire");},
    async callAfterWithdrawal() {assert.fail("There is no accepted candidate to read");},
  }));
  assert.deepEqual(effects, []);
});

test("a repeated training approval fingerprint cannot authorize Save", async () => {
  const {options, effects, approved} = fixture();
  const original = options.call;
  const trainingFingerprint = "a".repeat(64);
  let approvalRequests = 0;
  let approvalProbes = 0;
  await assert.rejects(exerciseTrainingPortfolioWorkflow({...options, async call(name, input) {
    if (name === "aisb_request_build_plan_approval") approvalRequests++;
    const reply = await original(name, input);
    if (name === "aisb_preview_build_plan") return {fingerprint:trainingFingerprint};
    return name === "aisb_request_build_plan_approval" ? {...reply, revision:1} : reply;
  }}, {
    async callBeforeApproval() {approvalProbes++; return {ok:false, code:"headless.forbidden"};},
    async withdraw() {assert.fail("The unapproved Save must not reach candidate retirement.");},
    async callAfterWithdrawal() {assert.fail("There is no completed portfolio result.");},
  }), /Training and Save need distinct plan fingerprints/);
  assert.equal(approvalRequests, 1);
  assert.equal(approvalProbes, 1);
  assert.deepEqual(approved, [trainingFingerprint]);
  assert.deepEqual(effects, ["training"]);
});

test("the training observation refuses missing and over-budget measurements", () => {
  const maximum = {elapsedMs:690_000, actionCalls:96, statusPolls:240};
  assert.equal(trainingPortfolioMetricsWithinPolicy("managed", maximum, 256), true);
  for (const observed of [{...maximum, elapsedMs:690_001}, {...maximum, actionCalls:97},
    {...maximum, statusPolls:241}, {...maximum, statusPolls:0}, {...maximum, elapsedMs:null}]) {
    assert.equal(trainingPortfolioMetricsWithinPolicy("managed", observed, 256), false);
  }
  assert.equal(trainingPortfolioMetricsWithinPolicy("managed", maximum, null), false);
});

test("the training portfolio checks early progress and stays within its poll budget for the full worker window", () => {
  assert.equal(trainingPortfolioPollInterval(1), 200);
  assert.equal(trainingPortfolioPollInterval(19), 200);
  assert.equal(trainingPortfolioPollInterval(20), 3000);
  let elapsedMs = 0;
  let polls = 0;
  while (elapsedMs < PUBLIC_MODEL_HOST_CPU_LIMITS.maximumDurationSeconds * 1000) {
    polls++;
    elapsedMs += trainingPortfolioPollInterval(polls);
  }
  assert.ok(trainingPortfolioMetricsWithinPolicy("managed", {
    elapsedMs: PUBLIC_MODEL_HOST_CPU_LIMITS.maximumDurationSeconds * 1000, actionCalls:18, statusPolls:polls,
  }, 256));
});
