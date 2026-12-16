import test from "node:test";
import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import {createHeadlessToolBroker} from "../../../../modules/adapters/transport/headless-mcp/createHeadlessToolBroker";
import type {HeadlessCatalogForward, HeadlessCatalogForwardResult} from "../../../../modules/adapters/transport/headless-mcp/headlessCatalogForwarding";
import {runHeadlessModelDownloadJourney, runHeadlessModelDownloadCancellationJourney, observeDownloadTerminal,
  observeDownloadCancellation, type DownloadJourneyUi} from "../visual-composer/headless-model-download-journey";
import type {AssetToolCall} from "../visual-composer/headless-asset-workflow-journey";
import type {HeadlessModelTaskValue} from "../../../../modules/contracts/headless";

/** Original broker/schema forwarding with controlled application and UI peers.
 * No actual app, provider bytes, worker, native process or cleanup is qualified. */
function peer(fault?: string, managed = false, cancellation = false) {
  const hostIncarnationId = randomUUID(), workspaceId = "workspace.download-journey", taskId = randomUUID();
  const modelRecordId = "model_headless_" + "d".repeat(32), revision = "a".repeat(40), modelId = "Fixture/test-model";
  const source = {provider: "huggingface", modelId, revision, format: "transformers-safetensors", license: {kind: "unknown"},
    files: ["config.json", "model.safetensors", "tokenizer.json"].map(path => ({path, sizeBytes: 10,
      integrity: {algorithm: "sha256", digest: "b".repeat(64)}})), totalBytes: 30, excludedFileCount: 0,
    sourceVerification: "provider-metadata", bytesVerification: "not-checked", runtimeReadiness: "not-checked"};
  const manifestDigest = "sha256:" + createHash("sha256").update(JSON.stringify(source)).digest("hex");
  const inputs = {workspaceId, modelId, revision, manifestDigest, allowedOrigins: ["https://huggingface.co"], maximumDurationSeconds: 2};
  type Plan = {operation: string; approved: boolean; withdrawn: boolean; used: number; mode?: string};
  const plans = new Map<string, Plan>(), operations: string[] = [], stages: string[] = [], views: string[] = [], modes: string[] = [];
  let downloadFingerprint = "", starts = 0, saves = 0, polls = 0, revoked = false, trapCalls = 0, cancels = 0, cancelledReads = 0;
  const cancellationLoss = new Error("Synthetic lost cancellation reply.");
  const denied = () => ({ok: false as const, code: "headless.forbidden" as const});
  const state = (fingerprint: string) => {const plan = plans.get(fingerprint)!; return {fingerprint, stepCount: 1,
    revision: plan.withdrawn ? 3 : plan.approved ? 2 : 1, expiresAt: Date.now() + 60_000, approvedSteps: plan.approved ? 1 : 0,
    status: plan.withdrawn ? "revoked" : plan.approved ? "approved" : "pending", ...(plan.mode ? {mode: plan.mode} : {})};};
  const task = () => ({workspaceId, taskId: fault === "wrong-task" ? randomUUID() : taskId,
    plan: {fingerprint: fault === "wrong-plan" ? "0".repeat(64) : downloadFingerprint, step: 1},
    state: cancellation ? !cancels ? "running" : (++cancelledReads, fault === "cancel-unknown" ? "unknown" :
      fault === "cancel-failed" ? "failed" : fault === "cancel-completed" ? "succeeded" :
      fault === "cancel-ack-only" ? "running" : "cancelled") :
      fault === "unknown" ? "unknown" : fault === "failed" ? "failed" : fault === "cancelled" ? "cancelled" : ++polls < 3 ? "running" : "succeeded",
    percent: 50, registration: "requires-separate-approval", runtimeReadiness: "not-checked"});
  const reference = () => ({workspaceId, modelRecordId, taskId: fault === "save-task" ? randomUUID() : taskId,
    manifestDigest: fault === "save-digest" ? "sha256:" + "0".repeat(64) : manifestDigest, storageAuthority: "reference-only", runtimeReadiness: "not-checked"});
  const forward: HeadlessCatalogForward = async request => {
    operations.push(request.operation); const input = ("target" in request ? request.target : request.input) as unknown as Record<string, any>;
    const reply = (value: unknown) => ({ok: true, operation: request.operation, value}) as HeadlessCatalogForwardResult;
    if (request.operation === "host.describe") return reply({hostIncarnationId});
    assert.equal(input.hostIncarnationId, hostIncarnationId); assert.equal(input.workspaceId, workspaceId);
    if (revoked && fault !== "revoked-read" && request.operation.startsWith("models.")) return denied();
    if (request.operation === "models.preview-source") {
      assert.equal(input.modelId, modelId); assert.equal(input.revision, revision);
      return reply({workspaceId, source: {...source, ...(fault === "source-revision" ? {revision: "f".repeat(40)} : {})},
        manifestDigest: fault === "source-digest" ? "sha256:" + "0".repeat(64) : manifestDigest, downloadApprovalRequired: true});
    }
    if (request.operation === "plan.submit") {
      assert.ok("proposal" in request); assert.equal(request.proposal.requests.length, 1);
      const step = request.proposal.requests[0]; assert.ok(step.operation === "models.download" || step.operation === "models.save-download");
      const operation = step.operation;
      plans.set(input.fingerprint, {operation, approved: false, withdrawn: false, used: 0});
      if (operation === "models.download") downloadFingerprint = input.fingerprint;
      else {assert.equal(operation, "models.save-download"); assert.equal(step.input.taskId, taskId);}
      assert.equal(step.input.sourceManifest.manifestDigest, manifestDigest); return {ok: true, value: state(input.fingerprint)} as HeadlessCatalogForwardResult;
    }
    if (request.operation === "plan.status") return {ok: true, value: state(input.fingerprint)} as HeadlessCatalogForwardResult;
    if (request.operation === "models.task") {
      if (input.selection.kind === "task") assert.equal(input.selection.taskId, taskId);
      else {assert.equal(input.selection.fingerprint, downloadFingerprint); assert.equal(input.selection.step, 1);}
      return reply(task());
    }
    if (request.operation === "models.cancel-download") {
      assert.ok(cancellation); assert.equal(cancels++, 0, "A cancellation request must not be repeated.");
      if (input.selection.kind === "task") assert.equal(input.selection.taskId, taskId);
      else {assert.equal(input.selection.fingerprint, downloadFingerprint); assert.equal(input.selection.step, 1);}
      if (fault === "cancel-unconfirmed") return {ok: false, code: "headless.operation-unconfirmed"};
      return reply({workspaceId, taskId: fault === "cancel-wrong-task" ? randomUUID() : taskId,
        plan: {fingerprint: fault === "cancel-wrong-plan" ? "0".repeat(64) : downloadFingerprint, step: 1},
        state: fault === "cancel-ack-unknown" ? "unknown" : fault === "cancel-ack-failed" ? "failed" :
          fault === "cancel-ack-completed" ? "succeeded" : fault === "cancel-ack-only" ? "cancelled" : "running", percent: null,
        registration: "requires-separate-approval", runtimeReadiness: "not-checked", cancellationAccepted: fault !== "cancel-refused"});
    }
    if (request.operation === "models.review-download") {
      assert.deepEqual(input.selection, {kind: "task", taskId});
      return reply({workspaceId, taskId, plan: {fingerprint: downloadFingerprint, step: 1}, modelId,
        revision: fault === "review-revision" ? "f".repeat(40) : revision,
        manifestDigest: fault === "review-digest" ? "sha256:" + "0".repeat(64) : manifestDigest,
        format: source.format, license: source.license, selectedFileCount: 3, totalBytes: fault === "review-bytes" ? 31 : 30,
        fromCache: false, selectedFilesVerification: "verified-at-completion", registration: "requires-separate-approval", runtimeReadiness: "not-checked"});
    }
    if (request.operation === "models.record") return reply({workspaceId, runtimeReadiness: "not-checked", supplyVerification: "not-checked",
      model: {modelRecordId, updatedAt: "2026-12-16T00:00:00.000Z", source: "huggingface", lifecycleStatus: "downloaded", artifactForm: "full-model",
        provider: "huggingface", modelId: fault === "inventory-model" ? "Fixture/another" : modelId, taskTags: [], sizeBytes: 30}});
    assert.equal(request.operation, "plan.run-step"); const plan = plans.get(input.fingerprint)!; assert.ok(plan);
    if (plan.withdrawn) return fault === "unconfirmed-withdrawal" ? {ok: false, code: "headless.operation-unconfirmed"} : denied();
    if (!plan.approved) {
      if (fault === (plan.operation === "models.download" ? "unconfirmed-download" : "unconfirmed-save")) return {ok: false, code: "headless.operation-unconfirmed"};
      return fault === (plan.operation === "models.download" ? "early-download" : "early-save") ? reply({}) : denied();
    }
    assert.equal(input.approvalRevision, 2); assert.equal(input.step, 1);
    if (plan.operation === "models.download") {starts++; if (fault === "lost-start") throw Error("Synthetic lost reply.");}
    else {if (plan.used === 0 || fault === "duplicate-save") saves++; if (fault === "lost-save") throw Error("Synthetic lost Save reply.");}
    const kind = plan.operation === "models.download" ? "started" : plan.used++ === 0 || fault === "duplicate-save" ? "committed" : "replayed";
    return {ok: true, value: {kind, operation: plan.operation, fingerprint: input.fingerprint, step: 1, approvalRevision: 2,
      expiresAt: Date.now() + 60_000, reference: plan.operation === "models.download" ? {workspaceId, taskId} : reference()}} as HeadlessCatalogForwardResult;
  };
  const broker = createHeadlessToolBroker({managed, enablePlanReview: true, enableModelTaskControl: cancellation, forward});
  const call: AssetToolCall = async (name, input = {}) => {
    const outcome = await broker.call({name, argumentsJson: JSON.stringify(input)}, {signal: new AbortController().signal, isCurrent: () => true});
    if (outcome.kind !== "reply") return {ok: false, code: "headless.unavailable"};
    const result = JSON.parse(outcome.resultJson);
    if (name === "aisb_cancel_model_download") {
      if (fault === "cancel-lost") throw cancellationLoss;
      if (fault === "cancel-proxy") result.value.plan = new Proxy({}, {getPrototypeOf() {trapCalls++; throw Error("Do not reflect.");}});
      if (fault === "cancel-getter") Object.defineProperty(result.value, "cancellationAccepted", {enumerable: true,
        get() {trapCalls++; throw Error("Do not invoke.");}});
    }
    if (name === "aisb_model_workflow" && input.selection && (input.selection as any).kind === "source") {
      if (fault === "nested-proxy") result.value.source.license = new Proxy({}, {getPrototypeOf() {trapCalls++; throw Error("Do not reflect.");}});
      if (fault === "getter") Object.defineProperty(result.value.source, "revision", {enumerable: true, get() {trapCalls++; throw Error("Do not invoke.");}});
    }
    return result;
  };
  const ui: DownloadJourneyUi = {
    async showSource() {views.push("source");},
    async approve(fingerprint, mode) {if (fault === "missing-approval") return; const plan = plans.get(fingerprint)!;
      plan.approved = true; plan.mode = fault === (plan.operation === "models.download" ? "download-mode" : "save-mode") ?
        (mode === "whole-plan" ? "each-change" : "whole-plan") : mode; modes.push(mode);},
    async close() {}, async showDownload() {views.push("download");}, async showReview() {views.push("review");},
    async showSaved() {if (fault === "ui-inventory") throw Error("Synthetic missing inventory."); views.push("saved");},
    async withdraw(fingerprint) {plans.get(fingerprint)!.withdrawn = true;}, async withdrawReadAccess() {revoked = true;},
  };
  let tick = 0;
  return {broker, operations, stages, views, modes, cancellationLoss, counts: () => ({starts, saves, polls, trapCalls, cancels, cancelledReads}), options: {inputs, ui, call,
    stage: (stage: string) => {stages.push(stage);}, observeTerminal: (read: () => Promise<HeadlessModelTaskValue>, seconds: number) =>
      observeDownloadTerminal(read, seconds, () => tick, async ms => {tick += ms;}),
    observeCancellation: (read: () => Promise<HeadlessModelTaskValue>, seconds: number) =>
      observeDownloadCancellation(read, seconds, () => tick, async ms => {tick += ms;})}};
}

for (const managed of [false, true]) test(`original ${managed ? "Managed" : "Desktop"} broker forwards the whole separately approved journey`, async () => {
  const f = peer(undefined, managed), result = await runHeadlessModelDownloadJourney(f.options);
  assert.equal(f.counts().starts, 1); assert.equal(f.counts().saves, 1); assert.deepEqual(f.modes, ["whole-plan", "each-change"]);
  assert.deepEqual(f.views, ["source", "download", "review", "saved"]); assert.equal(f.stages.at(-1), "complete");
  assert.ok(Object.values(result.evidence).every(value => value === true));
  assert.ok(f.operations.includes("models.preview-source") && f.operations.includes("models.review-download") && f.operations.includes("models.record"));
  assert.equal(f.operations.some(op => /train|image|install|repair|cancel|evaluate/.test(op)), false);
  assert.equal(JSON.stringify(result).includes("model.safetensors"), false);
});
for (const fault of ["source-revision", "source-digest", "nested-proxy", "getter", "early-download", "missing-approval", "wrong-task", "wrong-plan",
  "unknown", "failed", "cancelled", "review-revision", "review-digest", "review-bytes", "early-save", "save-task", "save-digest", "duplicate-save",
  "inventory-model", "ui-inventory", "revoked-read", "lost-start", "lost-save", "unconfirmed-download", "unconfirmed-save", "unconfirmed-withdrawal", "download-mode", "save-mode"])
  test(`the original schema journey detects ${fault} without claiming completion`, async () => {
    const f = peer(fault); await assert.rejects(runHeadlessModelDownloadJourney(f.options)); assert.equal(f.stages.includes("complete"), false);
    const expectedStage = fault.startsWith("source-") || ["nested-proxy", "getter"].includes(fault) ? "source" :
      ["early-download", "unconfirmed-download"].includes(fault) ? "download-proposal" : ["missing-approval", "download-mode"].includes(fault) ? "download-approval" :
      ["wrong-task", "wrong-plan", "lost-start"].includes(fault) ? "download-start" :
      ["unknown", "failed", "cancelled"].includes(fault) ? "progress" : fault.startsWith("review-") ? "review" :
      ["early-save", "unconfirmed-save"].includes(fault) ? "save-proposal" : fault === "save-mode" ? "save-approval" :
      fault.startsWith("save-") || ["duplicate-save", "lost-save"].includes(fault) ? "save" :
      ["revoked-read", "unconfirmed-withdrawal"].includes(fault) ? "withdrawal" : "inventory";
    assert.equal(f.stages.at(-1), expectedStage, "Each failure must reach its intended oracle rather than pass at an unrelated earlier error.");
    assert.ok(f.counts().starts <= 1, "Uncertainty must not redispatch download."); assert.equal(f.counts().trapCalls, 0);
    if (["source-revision", "source-digest", "nested-proxy", "getter", "early-download", "missing-approval"].includes(fault)) assert.equal(f.counts().starts, 0);
    if (["unknown", "failed", "cancelled", "lost-start"].includes(fault)) assert.equal(f.counts().saves, 0);
    if (fault === "lost-save") assert.equal(f.counts().saves, 1, "A lost Save reply must not cause a Save retry or replay request.");
    if (fault === "unconfirmed-download") {assert.equal(f.modes.length, 0); assert.equal(f.counts().starts, 0);}
    if (fault === "unconfirmed-save") {assert.equal(f.modes.length, 1); assert.equal(f.counts().saves, 0);}
    if (fault === "unconfirmed-withdrawal") assert.equal(f.operations.filter(op => op === "plan.run-step").length, 6, "An uncertain withdrawal probe must stop before another effect call.");
    if (fault === "download-mode") assert.equal(f.counts().starts, 0);
    if (fault === "save-mode") assert.equal(f.counts().saves, 0);
  });
test("wrong selector and foreign effect fields are rejected by the actual tool schema before forwarding", async () => {
  const f = peer();
  for (const argumentsJson of [JSON.stringify({selection: {kind: "completed-download", taskId: randomUUID()}}), JSON.stringify({localPath: "private/model"})]) {
    const result = await f.broker.call({name: "aisb_model_workflow", argumentsJson}, {signal: new AbortController().signal, isCurrent: () => true});
    assert.equal(result.kind, "not-dispatched");
  }
  assert.deepEqual(f.operations, []);
});
test("finite observation refuses terminal uncertainty, non-finite budgets and frozen clocks", async () => {
  for (const state of ["failed", "cancelled", "unknown"] as const) {
    let reads = 0; await assert.rejects(observeDownloadTerminal(async () => {reads++; return {state} as HeadlessModelTaskValue;}, 1)); assert.equal(reads, 1);
  }
  for (const budget of [0, NaN, Infinity, 3601, 1.1]) await assert.rejects(observeDownloadTerminal(async () => {assert.fail("No read");}, budget));
  let reads = 0; await assert.rejects(observeDownloadTerminal(async () => {reads++; return {state: "running"} as HeadlessModelTaskValue;}, 1, () => 0, async () => {}));
  assert.equal(reads, 5);
});

test("a successful read must complete strictly before the original observation deadline", async () => {
  for (const elapsed of [999, 1000, 1001]) {
    let tick = 0, reads = 0, sleeps = 0;
    const pending = observeDownloadTerminal(async () => {reads++; tick = elapsed; return {state: "succeeded"} as HeadlessModelTaskValue;},
      1, () => tick, async () => {sleeps++;});
    if (elapsed < 1000) assert.equal((await pending).state, "succeeded");
    else await assert.rejects(pending);
    assert.equal(reads, 1); assert.equal(sleeps, 0);
  }
});

for (const managed of [false, true]) for (const selection of ["task", "plan-step"] as const)
  test(`original ${managed ? "Managed" : "Desktop"} cancellation by ${selection} observes the original cancelled task`, async () => {
    const f = peer(undefined, managed, true);
    const result = await runHeadlessModelDownloadCancellationJourney({...f.options, cancellationSelection: selection});
    assert.equal(f.counts().starts, 1); assert.equal(f.counts().cancels, 1); assert.equal(f.counts().saves, 0);
    assert.equal(f.counts().cancelledReads, 2, "A cancelled read is required after acknowledgement and after withdrawal.");
    assert.deepEqual(f.modes, ["whole-plan"]); assert.deepEqual(f.views, ["source", "download", "download"]);
    assert.equal(f.stages.at(-1), "complete"); assert.ok(Object.values(result.evidence).every(value => value === true));
    assert.equal(result.nativeCleanup, "not-qualified");
    assert.equal(f.operations.some(op => /review-download|models.record|train|image|evaluate/.test(op)), false);
  });

for (const fault of ["cancel-refused", "cancel-wrong-task", "cancel-wrong-plan", "cancel-unconfirmed", "cancel-lost",
  "cancel-proxy", "cancel-getter", "cancel-ack-unknown", "cancel-ack-failed", "cancel-ack-completed",
  "cancel-unknown", "cancel-failed", "cancel-completed", "cancel-ack-only"])
  test(`cancellation detects ${fault} at its owning stage with no repeated effect`, async () => {
    const f = peer(fault, false, true);
    const pending = runHeadlessModelDownloadCancellationJourney({...f.options, cancellationSelection: "task"});
    if (fault === "cancel-lost") await assert.rejects(pending, error => error === f.cancellationLoss);
    else await assert.rejects(pending);
    assert.equal(f.stages.at(-1), ["cancel-unknown", "cancel-failed", "cancel-completed", "cancel-ack-only"].includes(fault)
      ? "cancel-observation" : "cancel-request");
    assert.equal(f.counts().starts, 1); assert.equal(f.counts().cancels, 1); assert.equal(f.counts().saves, 0);
    assert.equal(f.counts().trapCalls, 0); assert.equal(f.stages.includes("complete"), false);
    if (f.stages.at(-1) === "cancel-request") assert.equal(f.counts().cancelledReads, 0);
    if (fault === "cancel-ack-only") assert.equal(f.counts().cancelledReads, 8, "The unchanged real clock bound ends observation before another read.");
  });

test("an unsupported cancellation selector fails before any source or effect request", async () => {
  const f = peer(undefined, false, true);
  await assert.rejects(runHeadlessModelDownloadCancellationJourney({...f.options, cancellationSelection: "foreign" as "task"}));
  assert.deepEqual(f.operations, []); assert.equal(f.counts().starts, 0); assert.equal(f.counts().cancels, 0);
});

test("cancellation observation requires its own terminal read before the deadline and keeps the original count bound", async () => {
  for (const state of ["succeeded", "failed", "unknown"] as const) {
    let reads = 0;
    await assert.rejects(observeDownloadCancellation(async () => {reads++; return {state} as HeadlessModelTaskValue;}, 1));
    assert.equal(reads, 1);
  }
  for (const elapsed of [999, 1000, 1001]) {
    let tick = 0, reads = 0;
    const pending = observeDownloadCancellation(async () => {reads++; tick = elapsed; return {state: "cancelled"} as HeadlessModelTaskValue;},
      1, () => tick, async () => {});
    if (elapsed < 1000) assert.equal((await pending).state, "cancelled"); else await assert.rejects(pending);
    assert.equal(reads, 1);
  }
  for (const budget of [0, NaN, Infinity, 3601, 1.1])
    await assert.rejects(observeDownloadCancellation(async () => {assert.fail("No read");}, budget));
  let reads = 0;
  await assert.rejects(observeDownloadCancellation(async () => {reads++; return {state: "running"} as HeadlessModelTaskValue;}, 1, () => 0, async () => {}));
  assert.equal(reads, 5);
});
