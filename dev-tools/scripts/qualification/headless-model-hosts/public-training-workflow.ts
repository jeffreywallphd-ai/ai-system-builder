/** Shared developer journey. Importing this module creates no host or worker.
 * Approval remains a trusted fixture callback to the original app owner. */
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {PUBLIC_MODEL_HOST_CPU_LIMITS as limits, PUBLIC_TRAINING_DIAGNOSTIC_ENUMS as diagnosticEnums,
  checkedPublicTrainingRuntimeDiagnostic, type PublicTrainingRuntimeDiagnostic, type PublicModelHostStage} from "./public-model-host-inputs";

/** Qualification-only observation. It never reads request headers/body or alters
 * a request/reply. Failed/oversized observation is unknown telemetry, not a pass. */
export function createPublicTrainingRuntimeDiagnostics(origin: string, fetcher: typeof fetch) {
  const target = new URL(origin);
  assert.ok(target.origin === origin && target.protocol === "http:" && target.hostname === "127.0.0.1" && target.port);
  let observations = 0, unavailable = false, pending = 0;
  const changes: PublicTrainingRuntimeDiagnostic["changes"][number][] = [];
  const previous = new Map<string, string>();
  const operationFor = (input: Parameters<typeof fetch>[0]) => {
    try {
      const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input instanceof Request ? input.url : undefined;
      if (raw === undefined) return;
      const url = new URL(raw); if (url.origin !== origin) return;
      const match = /^\/training\/original\/[a-f0-9-]{36}\/(read|output-read|output-ack)$/.exec(url.pathname);
      return match ? match[1] === "read" ? "task-status" : match[1] : undefined;
    } catch {unavailable = true; return;}
  };
  const append = (row: PublicTrainingRuntimeDiagnostic["changes"][number]) => {
    const signature = JSON.stringify(row), operation = row.operation as string;
    if (previous.get(operation) !== signature) {
      previous.set(operation, signature);
      if (changes.length === 32) {changes.shift(); unavailable = true;}
      changes.push(row);
    }
  };
  const selected = (key: keyof typeof diagnosticEnums, value: unknown) => {
    if (value === undefined || value === null) return null;
    if (typeof value === "string" && (diagnosticEnums[key] as readonly string[]).includes(value)) return value;
    unavailable = true; return null; // Present unknown text remains redacted, with its gap explicit.
  };
  const observedFetch: typeof fetch = async (input, init) => {
    let response: Response;
    try {response = await fetcher(input, init);}
    catch (error) {
      const operation = operationFor(input);
      if (operation) {
        observations = Math.min(1_000_000, observations + 1); unavailable = true;
        append(Object.freeze({operation, httpStatus: 0, producerState: null, producerStage: null,
          failureStage: null, outputPhase: null, frameKind: null, errorCode: "fetch-rejected"}));
      }
      throw error; // No exception text/name, dispatch or retirement inference.
    }
    let operation: string | undefined;
    try {
      operation = operationFor(input); if (!operation) return response;
      observations = Math.min(1_000_000, observations + 1);
      if (pending >= 4) {unavailable = true; return response;}
      pending++;
    } catch {unavailable = true; return response;}
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined, timer: ReturnType<typeof setTimeout> | undefined;
    try {
      reader = response.clone().body?.getReader(); assert.ok(reader);
      const body = (async () => {
        const chunks: Uint8Array[] = []; let bytes = 0;
        for (let count = 0; count < 64; count++) {
          const next = await reader!.read(); if (next.done) return Buffer.concat(chunks).toString("utf8");
          bytes += next.value.byteLength; assert.ok(bytes <= 128 * 1024); chunks.push(next.value);
        }
        throw Error("Diagnostic body unavailable.");
      })();
      const raw = await Promise.race([body, new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Error("Diagnostic observation expired.")), 250);
      })]);
      const value = JSON.parse(raw), record = value?.record;
      const row = Object.freeze({operation: operation!, httpStatus: response.status,
        producerState: selected("producerState", record?.status), producerStage: selected("producerStage", record?.progress?.stage),
        failureStage: selected("failureStage", record?.data?.error?.details?.stage), outputPhase: selected("outputPhase", value?.output?.phase),
        frameKind: selected("frameKind", value?.output?.frame?.kind),
        errorCode: selected("errorCode", typeof value?.error === "string" ? value.error : record?.error?.code ?? record?.data?.error?.code)});
      if (response.ok && (operation === "task-status" && row.producerState === null ||
          operation === "output-read" && (row.outputPhase === null || value?.output?.frame != null && row.frameKind === null) ||
          operation === "output-ack" && typeof value?.acknowledged !== "boolean")) unavailable = true;
      append(row);
    } catch {unavailable = true;}
    finally {
      if (timer) clearTimeout(timer);
      try {void reader?.cancel().catch(() => {});} catch {unavailable = true;}
      pending--;
    }
    return response;
  };
  return Object.freeze({fetch: observedFetch, snapshot() {
    return checkedPublicTrainingRuntimeDiagnostic({schema_version: "public-training-runtime-diagnostic-v1",
      observations, unavailable: unavailable || pending > 0, changes: changes.map(row => ({...row}))});
  }});
}

export interface PublicTrainingWorkflowOptions {
  readonly call: (name: string, input: Record<string, unknown>) => Promise<any>;
  readonly approve: (fingerprint: string, kind: "training" | "save") => Promise<void>;
  readonly phase: (stage: PublicModelHostStage) => void;
  readonly trainingPollInterval?: (completedPolls: number) => 200 | 3000;
  readonly facts: {observations: number; progressObservations: number};
  readonly workspaceId: string;
  readonly modelRecordId: string;
  readonly dataset: {readonly datasetId: string; readonly versionId: string; readonly versionDigest: string};
}

export async function exercisePublicTrainingWorkflow(options: PublicTrainingWorkflowOptions) {
  const call = options.call.bind(options), approve = options.approve.bind(options), phase = options.phase.bind(options);
  const {facts, workspaceId, modelRecordId} = options;
  const dataset = Object.freeze({...options.dataset});
  const described = await call("aisb_host_describe", {}), target = Object.freeze({hostIncarnationId: described.hostIncarnationId, workspaceId});
  phase("review");
  const row = await call("aisb_model_metadata", {...target, selection: {kind: "record", modelRecordId}});
  assert.equal(row.model.modelRecordId, modelRecordId);
  const model = Object.freeze({modelRecordId: row.model.modelRecordId, updatedAt: row.model.updatedAt});
  const inputs = await call("aisb_model_workflow", {...target, selection: {kind: "training-inputs", model, dataset}});
  assert.equal(inputs.resourcePolicy.memoryBytes, limits.processMemoryBytes);
  const resourcePolicy = structuredClone(inputs.resourcePolicy);
  const approveAndRun = async (steps: unknown[], kind: "training" | "save") => {
    const preview = await call("aisb_preview_build_plan", {...target, steps});
    const submitted = await call("aisb_request_build_plan_approval", {...target, steps, fingerprint: preview.fingerprint});
    assert.equal(submitted.status, "pending"); phase(kind === "training" ? "training-approval" : "save-approval");
    await approve(preview.fingerprint, kind);
    phase(kind === "training" ? "training-start" : "save-start");
    const result = await call("aisb_run_approved_build_step", {...target, fingerprint: preview.fingerprint, approvalRevision: 2, step: 1});
    return {fingerprint: preview.fingerprint, result};
  };
  const accepted = await approveAndRun([{operation: "models.train", idempotencyKey: randomUUID(), name: "Bounded generated Tiny training",
    model, dataset, resourcePolicy, training: {trainingTask: "llm-instruction", method: "lora",
      commonParameters: {maxSteps: 1, seed: 0}, validation: {enabled: false}}}], "training");
  const task = Object.freeze({kind: "plan-step", fingerprint: accepted.fingerprint, step: 1});
  phase("training");
  const deadline = Date.now() + limits.maximumDurationSeconds * 1000;
  let status: any;
  do {
    status = await call("aisb_model_workflow", {...target, selection: {kind: "training-task", task}});
    facts.observations++; assert.ok(facts.observations <= 10000);
    if (status.state === "running" && typeof status.percent === "number") facts.progressObservations++;
    if (!["queued", "running"].includes(status.state)) break;
    const interval = options.trainingPollInterval?.(facts.observations) ?? 200;
    assert.ok(interval === 200 || interval === 3000, "The training status poll interval is unsupported.");
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    await new Promise(done => setTimeout(done, Math.min(interval, remaining)));
  } while (Date.now() < deadline);
  assert.equal(status.state, "succeeded", "The original public training task did not succeed.");
  phase("candidate");
  const review = await call("aisb_model_workflow", {...target, selection: {kind: "completed-training", task, mode: "current-files"}});
  assert.ok(review.currentCandidate.fileCount > 0); assert.equal(review.verification.outputQuality, "not-evaluated");
  phase("save");
  const saved = await approveAndRun([{operation: "models.save-training", idempotencyKey: randomUUID(), name: "Qualified generated Tiny adapter",
    taskId: review.taskId, candidateDigest: review.currentCandidate.candidateDigest}], "save");
  assert.ok(saved.result.reference.modelRecordId);
  phase("saved-record");
  const savedMetadata = await call("aisb_model_metadata", {...target, selection: {kind: "record", modelRecordId: saved.result.reference.modelRecordId}});
  assert.equal(savedMetadata.model.modelRecordId, saved.result.reference.modelRecordId);
  return Object.freeze({modelRecordId: savedMetadata.model.modelRecordId as string});
}
