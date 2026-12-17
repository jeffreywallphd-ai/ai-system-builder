import assert from "node:assert/strict";
import {setTimeout as pause} from "node:timers/promises";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, isHeadlessModelTimestamp, readHeadlessPlanReviewAgentResult, readHeadlessPlanStepRequest, readHeadlessPlanStepResult,
  readHeadlessTrainingCompletionValue, readHeadlessTrainingTaskValue, type HeadlessHostIncarnationId} from "../../../../modules/contracts/headless";
import {readStrictPassiveRecord} from "../../../../modules/contracts/shared";
import {createPortfolioObservationClock} from "../visual-composer/headless-portfolio-observations";
import policy from "../../../../docs/operations/headless-portfolio-qualification-policy.json";
import {exercisePublicTrainingWorkflow, type PublicTrainingWorkflowOptions} from "./public-training-workflow";

type TrainingToolCall<T> = (name: string, input: Record<string, unknown>) => Promise<T>;

/** The shared training driver already owns dispatch. Observe its numeric timing and call count only. */
export function observeTrainingPortfolio(now?: () => number) {
  const clock = createPortfolioObservationClock(now);
  const wrap = <T>(call: TrainingToolCall<T>): TrainingToolCall<T> => (name, input) => {
    const selection = input.selection as {kind?: unknown} | undefined;
    if (name === "aisb_build_plan_approval_status" || name === "aisb_model_workflow" && selection?.kind === "training-task") clock.poll();
    else clock.action();
    return call(name, input);
  };
  return {wrap, finish: clock.finish};
}

/** Only a closed authorization denial is evidence that admission prevented an effect. */
export function assertTrainingPortfolioScopeDenial(raw: unknown) {
  const reply = readStrictPassiveRecord(raw, ["ok", "code"]);
  assert.ok(Object.keys(reply).length === 2 && reply.ok === false && reply.code === "headless.forbidden",
    "The exact scope was not authoritatively denied.");
}

export function trainingPortfolioMetricsWithinPolicy(host: "desktop" | "managed",
  measured: ReturnType<ReturnType<typeof observeTrainingPortfolio>["finish"]>, peakHostMiB: number | null) {
  const journey = policy.journeys.find(item => item.id === "bounded-tiny-training");
  return Boolean(journey && measured.elapsedMs !== null && Number.isSafeInteger(measured.elapsedMs) &&
    measured.elapsedMs > 0 && measured.elapsedMs <= journey.maximum_elapsed_ms[host] &&
    Number.isSafeInteger(measured.actionCalls) && measured.actionCalls > 0 && measured.actionCalls <= journey.maximum_action_calls &&
    Number.isSafeInteger(measured.statusPolls) && measured.statusPolls > 0 && measured.statusPolls <= policy.maximum_status_polls &&
    peakHostMiB !== null && Number.isSafeInteger(peakHostMiB) && peakHostMiB > 0);
}

interface PendingTrainingApprovalScope {
  readonly workspaceId: string;
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly fingerprint: string;
  readonly approvalRevision: number;
  readonly step: 1;
}

function assertPendingTrainingApproval(raw: unknown, scope: PendingTrainingApprovalScope) {
  const evidence = readStrictPassiveRecord(raw, ["fingerprint", "approvalRevision", "state", "effect"]);
  assert.ok(Object.keys(evidence).length === 4 && evidence.fingerprint === scope.fingerprint &&
    evidence.approvalRevision === scope.approvalRevision && evidence.state === "pending" && evidence.effect === "absent",
  "The original owner did not confirm a pending decision with no effect.");
}

export interface TrainingPortfolioProbes {
  readonly callBeforeApproval: TrainingToolCall<unknown>;
  /** Observe the exact original decision and effect ledger without dispatching a tool.
   * An ambiguous public reply needs matching owner evidence on both sides of the attempt. */
  readonly inspectPendingApproval?: (scope: PendingTrainingApprovalScope, kind: "training" | "save") => Promise<unknown>;
  readonly approvalMode?: (kind: "training" | "save") => "whole-plan" | "each-change";
  readonly callAfterWithdrawal: TrainingToolCall<unknown>;
  readonly withdraw: () => Promise<void>;
}

export function trainingPortfolioPollInterval(completedPolls: number): 200 | 3000 {
  return completedPolls < 20 ? 200 : 3000;
}

/** Drive the original public sequence with one denial at each exact approval boundary. */
export async function exerciseTrainingPortfolioWorkflow(options: PublicTrainingWorkflowOptions, probes: TrainingPortfolioProbes,
  now?: () => number) {
  assert.ok(options.facts.observations === 0 && options.facts.progressObservations === 0,
    "Each portfolio case must observe a fresh training task.");
  const observation = observeTrainingPortfolio(now);
  const callBeforeApproval = observation.wrap(probes.callBeforeApproval);
  const callAfterWithdrawal = observation.wrap(probes.callAfterWithdrawal);
  const pending = new Map<string, PendingTrainingApprovalScope>();
  const proposedFingerprints = new Set<string>();
  const approved = new Map<string, {scope: PendingTrainingApprovalScope; kind: "training" | "save"}>();
  const dataset = {...options.dataset};
  let originalTask: {workspaceId: string; taskId: string; fingerprint: string} | undefined;
  let modelUpdatedAt: string | undefined;
  let reviewedDigest: string | undefined;
  let candidate: Record<string, unknown> | undefined;
  let provedPreapprovalDenials = 0;
  let approvalStatusPolls = 0;
  const call = observation.wrap(async (name, input) => {
    if (name === "aisb_request_build_plan_approval") {
      const {fingerprint, workspaceId, hostIncarnationId} = input;
      assert.ok(typeof fingerprint === "string" && /^[a-f0-9]{64}$/.test(fingerprint));
      assert.ok(!proposedFingerprints.has(fingerprint), "Training and Save need distinct plan fingerprints.");
      proposedFingerprints.add(fingerprint);
      const reply = await options.call(name, input);
      assert.ok(reply.status === "pending" && reply.revision === 1,
        "A newly submitted plan must enter its initial pending revision.");
      assert.ok(workspaceId === options.workspaceId && isHeadlessHostIncarnationId(hostIncarnationId));
      pending.set(fingerprint, Object.freeze({workspaceId, hostIncarnationId, fingerprint, approvalRevision: reply.revision, step: 1}));
      return reply;
    }
    if (name === "aisb_run_approved_build_step") {
      const approval = typeof input.fingerprint === "string" ? approved.get(input.fingerprint) : undefined;
      assert.ok(approval, "The training portfolio step needs its exact approval.");
      const {scope, kind} = approval;
      const target = readHeadlessPlanStepRequest({version: HEADLESS_CONTRACT_VERSION, operation: "plan.run-step", input}, scope.hostIncarnationId);
      assert.ok(target.ok, "The accepted training portfolio step is invalid.");
      const exactStep = target.request.input;
      assert.ok(exactStep.workspaceId === scope.workspaceId && exactStep.step === scope.step && exactStep.approvalRevision === scope.approvalRevision + 1,
        "The training portfolio step needs its exact approval.");
      const reply = await options.call(name, input);
      const result = readHeadlessPlanStepResult({ok: true, value: reply}, exactStep,
        {allowLocalFileSave: false, allowModelTraining: true, allowModelTrainingSave: true, allowSystemOperations: false});
      assert.ok(result.ok && "operation" in result.value, "The original training portfolio effect was not confirmed.");
      const effect = result.value;
      if (kind === "training") {
        assert.ok(effect.operation === "models.train" && effect.kind === "started" && !originalTask,
          "The portfolio must start one fresh training task.");
        originalTask = {...effect.reference, fingerprint: exactStep.fingerprint};
      } else {
        assert.ok(effect.operation === "models.save-training" && effect.kind === "committed" && originalTask && reviewedDigest &&
          effect.reference.taskId === originalTask.taskId && effect.reference.candidateDigest === reviewedDigest,
        "The saved Model must identify the reviewed candidate from the original task.");
      }
      approved.delete(exactStep.fingerprint);
      return effect;
    }
    const selection = input.selection as {kind?: unknown; modelRecordId?: unknown} | undefined;
    if (name === "aisb_model_metadata" && selection?.kind === "record" && selection.modelRecordId === options.modelRecordId) {
      const reply = await options.call(name, input);
      assert.ok(modelUpdatedAt === undefined && reply?.model?.modelRecordId === options.modelRecordId &&
        isHeadlessModelTimestamp(reply.model.updatedAt), "The selected base Model revision is unavailable.");
      modelUpdatedAt = reply.model.updatedAt;
      return {model: {modelRecordId: options.modelRecordId, updatedAt: modelUpdatedAt}};
    }
    if (name === "aisb_model_workflow" && (selection?.kind === "training-task" || selection?.kind === "completed-training")) {
      const reply = await options.call(name, input);
      const checked = selection.kind === "training-task" ? readHeadlessTrainingTaskValue(reply) : readHeadlessTrainingCompletionValue(reply);
      assert.ok(originalTask && checked && checked.taskId === originalTask.taskId && checked.workspaceId === originalTask.workspaceId &&
        checked.plan.fingerprint === originalTask.fingerprint && checked.plan.step === 1,
      "The training observation must identify the original task and plan step.");
      if (selection.kind === "completed-training") {
        assert.ok(candidate === undefined && "provenance" in checked && checked.currentCandidate && modelUpdatedAt &&
          checked.provenance.modelRecordId === options.modelRecordId && checked.provenance.modelUpdatedAt === modelUpdatedAt &&
          checked.provenance.datasetId === dataset.datasetId &&
          checked.provenance.versionId === dataset.versionId && checked.provenance.versionDigest === dataset.versionDigest,
        "The current candidate must match the selected model and dataset version.");
        candidate = structuredClone(input);
        reviewedDigest = checked.currentCandidate.candidateDigest;
      }
      return checked;
    }
    return options.call(name, input);
  });
  const saved = await exercisePublicTrainingWorkflow({
    ...options,
    call,
    trainingPollInterval: trainingPortfolioPollInterval,
    async approve(fingerprint, kind) {
      const scope = pending.get(fingerprint);
      assert.ok(scope, "Training and Save require their own pending approval");
      const inspect = probes.inspectPendingApproval;
      if (inspect) assertPendingTrainingApproval(await inspect(scope, kind), scope);
      const refusal = await callBeforeApproval("aisb_run_approved_build_step", {...scope});
      const result = readStrictPassiveRecord(refusal, ["ok", "code"]);
      assert.ok(Object.keys(result).length === 2 && result.ok === false &&
        (result.code === "headless.forbidden" || result.code === "headless.operation-unconfirmed" && inspect !== undefined),
      "The preapproval request did not provide a verified no-effect refusal.");
      if (inspect) assertPendingTrainingApproval(await inspect(scope, kind), scope);
      provedPreapprovalDenials++;
      pending.delete(fingerprint);
      await options.approve(fingerprint, kind);
      const {hostIncarnationId, workspaceId} = scope;
      const mode = probes.approvalMode?.(kind) ?? "whole-plan";
      for (let attempt = 0; attempt < 30; attempt++) {
        approvalStatusPolls++;
        const reply = await call("aisb_build_plan_approval_status", {hostIncarnationId, workspaceId, fingerprint});
        const result = readHeadlessPlanReviewAgentResult({ok: true, value: reply}, fingerprint, 1);
        assert.ok(result.ok, "The original approval status is unavailable.");
        const current = result.value;
        if (current.status === "pending" && current.revision === scope.approvalRevision && attempt < 29) {
          await pause(200);
          continue;
        }
        assert.ok(current.status === "approved" && current.revision === scope.approvalRevision + 1 &&
          current.mode === mode && current.approvedSteps === scope.step, "The expected approval did not commit.");
        approved.set(fingerprint, {scope, kind});
        break;
      }
    },
  });
  assert.ok(candidate && provedPreapprovalDenials === 2 && pending.size === 0 && approved.size === 0);
  assert.ok(options.facts.progressObservations > 0, "Training must publish bounded progress for the original task");
  await probes.withdraw();
  assertTrainingPortfolioScopeDenial(await callAfterWithdrawal("aisb_model_workflow", candidate));
  const measured = observation.finish();
  assert.equal(measured.statusPolls, options.facts.observations + approvalStatusPolls);
  return {saved, observation: measured, provedPreapprovalDenials, candidateReadWithdrawn: true};
}
