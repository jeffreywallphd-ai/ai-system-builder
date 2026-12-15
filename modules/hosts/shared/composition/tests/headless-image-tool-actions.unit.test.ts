import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {mkdir, readdir, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {imageToolFixture} from "./headless-image-tool-actions.fixture";
import {composeHeadlessImageToolActions} from "../headlessImageToolActions";
import {HEADLESS_CONTRACT_VERSION} from "../../../../contracts/headless";
import {ExclusiveAutomationAdmissionService} from "../../../../application/services/headless-automation/exclusive-automation-admission.service";
import {inspectStructuredHeadlessImageTask} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessImageTaskStore";
import type {HeadlessAutomationInvocation} from "../../../../application/ports/headless-automation";
import {createOriginalApprovedImageCheckpointSource} from "../../../../adapters/model/local/createApprovedImageCheckpointResolverAdapter";

for (const storage of ["Core", "SQLite"] as const) test(`${storage}: image plan lookup returns only a current original reference and grants no native settlement`, async t => {
  const f = await imageToolFixture(t, storage), selection = {kind: "image-plan", fingerprint: f.startInput.fingerprint, step: 1};
  const before = await f.call("aisb_model_workflow", {...f.target, selection}); assert.equal(before.reply?.ok, false);
  const started = await f.call("aisb_run_approved_build_step", f.startInput); assert.equal(started.reply?.ok, true);
  const found = await f.call("aisb_model_workflow", {...f.target, selection});
  assert.equal(found.reply?.ok, true); assert.equal(found.reply.operation, "models.image-plan");
  assert.deepEqual(found.reply.value, {workspaceId: f.target.workspaceId, fingerprint: f.startInput.fingerprint,
    step: 1, taskId: started.reply.value.reference.taskId, nativeCustody: "not-checked"});
  const originalScope = f.f.effect.target.scope, lookup = f.options.execution.readRetainedTaskByPlan;
  assert.equal(lookup(randomUUID(), originalScope, selection.fingerprint, 1), undefined);
  for (const scope of [{...originalScope, registeredClientId: randomUUID()}, {...originalScope, principalId: "other.operator"}])
    assert.equal(lookup(f.target.hostIncarnationId, scope, selection.fingerprint, 1), undefined);
  assert.equal(await started.invocation.isSettled(), false); assert.equal(f.app.native.submissions, 1);
  const held = await f.call("aisb_model_workflow", {...f.target, selection}, started.invocation);
  assert.equal(held.reply?.ok, false, "Metadata lookup cannot become a native held-job control.");
  assert.equal(held.reply.code, "headless.forbidden");
  for (const patch of [{fingerprint: "f".repeat(64)}, {step: 2}])
    assert.equal((await f.call("aisb_model_workflow", {...f.target, selection: {...selection, ...patch}})).reply?.ok, false);
  f.f.state.allowed = false;
  assert.equal((await f.call("aisb_model_workflow", {...f.target, selection})).reply?.ok, false);
  assert.equal(f.app.native.submissions, 1); assert.equal(Object.keys(await f.imageRecords()).length, 0);
});

for (const storage of ["Core", "SQLite"] as const) test(`${storage}: actual original source cleanup retires refused broker setup without resetting saved history`, async t => {
  const f = await imageToolFixture(t, storage), checkpointDirectory = join(f.directory, "checkpoint-cache"); await mkdir(checkpointDirectory);
  const source = createOriginalApprovedImageCheckpointSource({models: f.models, reference: f.checkpointReference,
    checkpointDirectory, maximumCheckpointBytes: 1024 ** 2, minimumFreeDiskBytes: 0});
  f.app.admission.resolveCheckpoint = source.resolveCheckpoint; f.app.admission.originalCheckpointSource = source;
  f.state.onModel = async () => {if (f.state.checkpointReads === 2) f.f.state.allowed = false;};
  const refused = await f.call("aisb_run_approved_build_step", f.startInput);
  assert.deepEqual(refused.outcome, {kind: "unconfirmed", code: "headless.unavailable"}); assert.equal(f.state.checkpointReads, 2);
  assert.equal(source.isResolutionSettled(), true);
  assert.equal(await refused.invocation.isSettled(), true);
  assert.equal(f.app.native.installedStarts + f.app.native.ordinaryStarts + f.app.native.submissions, 0);
  assert.deepEqual(await readdir(checkpointDirectory), []);
  const rows = await f.f.scoped.listDocuments<{phase: string}>("headless/images/plan-tasks");
  assert.equal(rows.length, 1); assert.equal(rows[0].value.phase, "issued");
  const reads = f.state.checkpointReads; f.f.state.allowed = true;
  const replay = await f.call("aisb_run_approved_build_step", f.startInput);
  assert.deepEqual(replay.outcome, {kind: "unconfirmed", code: "headless.unavailable"}); assert.equal(f.state.checkpointReads, reads);
  assert.deepEqual(await f.f.scoped.listDocuments("headless/images/plan-tasks"), rows);
  await f.assertSource();
});

for (const storage of ["Core", "SQLite"] as const) test(`${storage}: actual shared broker inspects, generates, controls, reviews and separately imports original images`, async t => {
  const f = await imageToolFixture(t, storage);
  const inputs = await f.call("aisb_model_workflow", {...f.target, selection: {kind: "image-inputs", ...f.f.effect.request.input.model, fileName: "synthetic.safetensors"}});
  assert.equal(inputs.reply?.ok, true); assert.deepEqual(inputs.reply.value.checkpointReference, f.checkpointReference);
  assert.equal(await inputs.invocation.isSettled(), true); assert.equal(f.app.native.submissions, 0);
  const preview = await f.call("aisb_preview_build_plan", f.proposal);
  assert.equal(preview.reply?.ok, true); assert.equal(preview.reply.value.fingerprint, f.startInput.fingerprint);
  const started = await f.call("aisb_run_approved_build_step", f.startInput);
  assert.equal(started.reply?.ok, true); assert.equal(started.reply.value.operation, "models.generate-image");
  const taskId = started.reply.value.reference.taskId;
  assert.equal(f.app.native.submissions, 1); assert.equal(f.app.native.ordinaryStarts, 0);
  assert.equal(await started.invocation.isSettled(), false);
  const wrong = await f.call("aisb_model_workflow", {...f.target, selection: {kind: "image-task", taskId: randomUUID()}}, started.invocation);
  assert.equal(wrong.reply?.ok, false);
  const status = await f.call("aisb_model_workflow", {...f.target, selection: {kind: "image-task", taskId}}, started.invocation);
  assert.equal(status.reply?.ok, true); assert.equal(status.reply.value.status, "running");
  assert.equal(await started.invocation.isSettled(), false);
  f.app.native.terminal = true;
  const reviewed = await f.call("aisb_model_workflow", {...f.target, selection: {kind: "image-outputs", taskId}}, started.invocation);
  assert.equal(reviewed.reply?.ok, true); assert.equal(reviewed.reply.value.importApprovalRequired, true);
  assert.equal(Object.keys(await f.imageRecords()).length, 0);
  const steps = [{operation: "models.import-images", idempotencyKey: randomUUID(), name: "Saved synthetic image", taskId,
    reviewDigest: reviewed.reply.value.reviewDigest, images: reviewed.reply.value.images}];
  const importPreview = await f.call("aisb_preview_build_plan", {...f.target, steps}); assert.equal(importPreview.reply?.ok, true);
  const fingerprint = importPreview.reply.value.fingerprint;
  const submitted = await f.call("aisb_request_build_plan_approval", {...f.target, fingerprint, steps}); assert.equal(submitted.reply?.ok, true);
  const target = {...f.target, fingerprint, approvalRevision: 2, step: 1};
  const denied = await f.call("aisb_run_approved_build_step", target); assert.equal(denied.reply?.ok, false);
  assert.equal(Object.keys(await f.imageRecords()).length, 0);
  assert.ok((await f.decide(fingerprint, 1, storage === "Core" ? "each-change" : "whole-plan", storage === "Core" ? "authenticated-chat" : "app-popup")).ok);
  const imported = await f.call("aisb_run_approved_build_step", target);
  assert.equal(imported.reply?.ok, true); assert.equal(imported.reply.value.operation, "models.import-images");
  assert.equal(imported.reply.value.kind, "committed"); assert.equal(imported.reply.value.reference.images.length, 1);
  const saved = await f.imageRecords(); assert.equal(Object.keys(saved).length, 1);
  const replay = await f.call("aisb_run_approved_build_step", target);
  assert.equal(replay.reply?.ok, true); assert.equal(replay.reply.value.kind, "replayed"); assert.deepEqual(await f.imageRecords(), saved);
  assert.equal(f.app.native.submissions, 1); await f.assertSource();
  const publicData = JSON.stringify([inputs.reply, preview.reply, started.reply, status.reply, reviewed.reply, imported.reply]);
  for (const privateValue of [f.directory, f.f.prompt, "synthetic.prompt", "localPath", "nativeRequestId"]) assert.equal(publicData.includes(privateValue), false, privateValue);
});

test("actual original task cancellation is correlated and replayed without a second native request", async t => {
  const f = await imageToolFixture(t), started = await f.call("aisb_run_approved_build_step", f.startInput);
  assert.equal(started.reply?.ok, true); const taskId = started.reply.value.reference.taskId;
  const input = {...f.startInput, imagePrompt: undefined, cancelImageTaskId: taskId};
  const wrong = await f.call("aisb_run_approved_build_step", {...input, approvalRevision: 3}, started.invocation);
  assert.equal(wrong.reply?.ok, false); assert.equal(f.app.native.cancellations, 0);
  const stopped = await f.call("aisb_run_approved_build_step", input, started.invocation);
  assert.equal(stopped.reply?.ok, true); assert.equal(stopped.reply.value.physicalCompletion, "not-proven"); assert.equal(f.app.native.cancellations, 1);
  const replay = await f.call("aisb_run_approved_build_step", input, started.invocation);
  assert.equal(replay.reply?.ok, true); assert.equal(replay.reply.value.replayed, true); assert.equal(f.app.native.cancellations, 1);
});

test("the actual exclusive automation lane stays occupied through image progress and Stop until original retirement", async t => {
  const f = await imageToolFixture(t), lane = new ExclusiveAutomationAdmissionService({hostIncarnationId: f.target.hostIncarnationId, isAdmissionReady: () => true});
  const owner = {hostIncarnationId: f.target.hostIncarnationId, ...f.f.effect.target.scope, automationId: randomUUID() as never, isCurrent: () => f.f.state.current};
  const admitted = lane.tryAcquire(owner); assert.equal(admitted.kind, "admitted"); if (admitted.kind !== "admitted") assert.fail();
  const original = f.invocationScope.tools.prepare({name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify(f.startInput)},
    {signal: new AbortController().signal, isCurrent: () => f.f.state.current}); assert.ok(original?.controlTask);
  const result = await admitted.lease.call(original, new AbortController().signal); assert.equal(result.kind, "unconfirmed");
  assert.equal(f.app.native.submissions, 1); assert.equal(lane.tryAcquire({...owner, automationId: randomUUID() as never}).kind, "busy");
  assert.equal(admitted.lease.retire(), false);
  const recorded = await f.f.documents.runInOwnedTransaction!(owner => inspectStructuredHeadlessImageTask(owner.forOrganization(f.f.effect.target.scope.organizationId), f.f.effect), () => {});
  assert.equal(recorded.kind, "accepted");
  if (recorded.kind !== "accepted") assert.fail();
  const progress = await f.call("aisb_model_workflow", {...f.target, selection: {kind: "image-task", taskId: recorded.taskId}}, original);
  assert.equal(progress.reply?.ok, true); assert.equal(await admitted.lease.observeOriginalSettlement(), false);
  assert.equal(lane.tryAcquire({...owner, automationId: randomUUID() as never}).kind, "busy");
  const stopped = await f.call("aisb_run_approved_build_step", {...f.startInput, imagePrompt: undefined, cancelImageTaskId: recorded.taskId}, original);
  assert.equal(stopped.reply?.ok, true); assert.equal(stopped.reply.value.physicalCompletion, "not-proven");
  assert.equal(f.app.native.submissions, 1); assert.equal(await admitted.lease.observeOriginalSettlement(), true);
  assert.equal(admitted.lease.retire(), true);
  const next = lane.tryAcquire({...owner, automationId: randomUUID() as never}); assert.equal(next.kind, "admitted");
  if (next.kind === "admitted") assert.equal(next.lease.retire(), true);
});

for (const mode of ["wrong-prompt", "stale-revision", "foreign-workspace", "missing-current", "missing-source", "no-retention"] as const)
test(`generation admission stays closed: ${mode}`, async t => {
  const f = await imageToolFixture(t);
  const input = {...f.startInput};
  if (mode === "wrong-prompt") input.imagePrompt = {prompt: "changed private input"};
  if (mode === "stale-revision") input.approvalRevision++;
  if (mode === "foreign-workspace") input.workspaceId = "workspace.foreign" as never;
  if (mode === "missing-current") f.f.state.current = false;
  if (mode === "missing-source") f.f.state.source = false;
  if (mode === "no-retention") f.state.retains = false;
  const denied = await f.call("aisb_run_approved_build_step", input);
  assert.notEqual(denied.reply?.ok, true); assert.equal(f.app.native.submissions, 0); assert.equal(f.app.native.installedStarts, 0);
});

for (const mode of ["withdraw", "model-change", "byte-change", "unknown-error"] as const)
test(`source preview retains source/current boundaries and fixed errors: ${mode}`, async t => {
  const f = await imageToolFixture(t);
  f.state.onModel = async () => {
    if (mode === "withdraw") f.f.state.allowed = false;
    if (mode === "model-change") f.model.updatedAt = "2026-12-13T00:00:00.000Z";
    if (mode === "byte-change") await writeFile(join(f.source, "synthetic.safetensors"), Buffer.alloc(20));
    if (mode === "unknown-error") throw Error("private source failure " + f.directory);
  };
  const result = await f.call("aisb_model_workflow", {...f.target, selection: {kind: "image-inputs", ...f.f.effect.request.input.model, fileName: "synthetic.safetensors"}});
  assert.notEqual(result.reply?.ok, true); assert.equal(f.app.native.submissions, 0);
  assert.equal(JSON.stringify(result).includes(f.directory), false);
});

test("pending original source read remains in the actual invocation until it finishes", async t => {
  const f = await imageToolFixture(t); let release!: () => void, entered!: () => void;
  const gate = new Promise<void>(resolve => {release = resolve;}), began = new Promise<void>(resolve => {entered = resolve;});
  f.state.onModel = async () => {entered(); await gate;};
  const operation = f.call("aisb_model_workflow", {...f.target, selection: {kind: "image-inputs", ...f.f.effect.request.input.model, fileName: "synthetic.safetensors"}});
  await began; assert.equal(f.checkpoints.isInspectionSettled(), false);
  assert.ok(f.originals.length); for (const original of f.originals) assert.equal(await original.isSettled(), false);
  f.f.state.allowed = false; release(); const result = await operation;
  assert.notEqual(result.reply?.ok, true); assert.equal(await result.invocation.isSettled(), true); assert.equal(f.checkpoints.isInspectionSettled(), true);
});

test("incomplete, changed and out-of-invocation source capabilities cannot start IO", async t => {
  const f = await imageToolFixture(t);
  assert.throws(() => composeHeadlessImageToolActions({...f.options, checkpoints: {inspectCheckpoint: f.checkpoints.inspectCheckpoint} as never}));
  assert.throws(() => composeHeadlessImageToolActions({...f.options, importer: undefined as never}));
  const raw = {version: HEADLESS_CONTRACT_VERSION, operation: "models.preview-image-inputs", input: {...f.target, ...f.f.effect.request.input.model, fileName: "synthetic.safetensors"}};
  assert.equal((await f.family.run(raw, f.f.effect.target.scope, () => true))?.ok, false);
  assert.equal(f.state.checkpointReads, 0);
  f.family.closeAdmission(); assert.notEqual((await f.call("aisb_run_approved_build_step", f.startInput)).reply?.ok, true);
  assert.equal(f.app.native.submissions, 0);
});

for (const mode of ["input-proxy", "nested-input-proxy", "transient-proxy", "input-accessor", "transient-accessor"] as const)
test(`direct Node ingress rejects ${mode} before reflection hooks or any owner dispatch`, async t => {
  const f = await imageToolFixture(t), originals: HeadlessAutomationInvocation<unknown>[] = [];
  let hooks = 0, dispatches = 0;
  const unexpected = async () => {dispatches++; throw Error("Unexpected synthetic dispatch");};
  const family = composeHeadlessImageToolActions({...f.options, originals: {retainOriginalInvocation(original) {originals.push(original); return true;}},
    plans: {read: unexpected}, checkpoints: {inspectCheckpoint: unexpected, isInspectionSettled: () => true},
    execution: {...f.options.execution, runApproved: unexpected}, controls: {...f.options.controls, run: unexpected},
    review: {...f.options.review, run: unexpected}, importer: {...f.options.importer, runApproved: unexpected}, authorizeCheckpointRead: unexpected});
  const selected: Record<string, unknown> = {...f.target, ...f.f.effect.request.input.model, fileName: "synthetic.safetensors"};
  const proxy = (value: object) => new Proxy(value, {getPrototypeOf() {hooks++; throw Error("Synthetic reflection trap");}, ownKeys() {hooks++; throw Error("Synthetic reflection trap");}});
  if (mode === "nested-input-proxy") selected.modelRecordId = proxy({});
  if (mode === "input-accessor") Object.defineProperty(selected, "fileName", {enumerable: true, get() {hooks++; return "synthetic.safetensors";}});
  const transient: Record<string, unknown> = {prompt: f.f.prompt};
  if (mode === "transient-accessor") Object.defineProperty(transient, "prompt", {enumerable: true, get() {hooks++; return f.f.prompt;}});
  const {imagePrompt: _private, ...step} = f.startInput;
  const raw = mode.startsWith("transient") ? {version: HEADLESS_CONTRACT_VERSION, operation: "plan.run-step", input: step,
    transient: mode === "transient-proxy" ? proxy(transient) : transient} :
    {version: HEADLESS_CONTRACT_VERSION, operation: "models.preview-image-inputs", input: mode === "input-proxy" ? proxy(selected) : selected};
  assert.notEqual((await family.run(raw, f.f.effect.target.scope, () => true))?.ok, true);
  assert.equal(hooks, 0); assert.equal(dispatches, 0); assert.equal(f.state.checkpointReads, 0); assert.equal(f.app.native.submissions, 0);
  for (const original of originals) assert.equal(await original.isSettled(), true);
});

test("Node passivity checks preserve legitimate private image text beyond the metadata string limit", async t => {
  const privateText = "Synthetic image scene ".repeat(150), f = await imageToolFixture(t, "Core", privateText);
  assert.ok(privateText.length > 2048 && privateText.length < 10000);
  const started = await f.call("aisb_run_approved_build_step", f.startInput);
  assert.equal(started.reply?.ok, true); assert.equal(f.app.native.submissions, 1);
  assert.equal(JSON.stringify(started.reply).includes(privateText), false);
});
