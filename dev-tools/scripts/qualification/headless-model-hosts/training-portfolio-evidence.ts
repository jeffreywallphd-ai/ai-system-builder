import assert from "node:assert/strict";
import {lstat, mkdir, open, realpath} from "node:fs/promises";
import path from "node:path";
import {trainingPortfolioMetricsWithinPolicy} from "./headless-training-portfolio-observation";
import {PUBLIC_MODEL_HOST_STAGES, type PublicModelHostStage} from "./public-model-host-inputs";

type Host = "desktop" | "managed";
type Trial = Readonly<{host: Host; runId: string; sourceRevision: string}>;
type Metrics = Parameters<typeof trainingPortfolioMetricsWithinPolicy>[1];
type Facts = Readonly<{
  observation: Metrics | null;
  peakHostMiB: number | null;
  progressObservations: number;
  preapprovalDenials: number;
  withdrawnReadDenied: boolean;
  originalRuntimeClosed: boolean;
  originalHostClosed: boolean;
  originalClientClosed: boolean;
  freshProfileRemoved: boolean;
  managedBrowserClosed: boolean | null;
  managedDatabaseStopped: boolean | null;
}>;

function assertIdentity({host, runId, sourceRevision}: Trial) {
  assert.ok(host === "desktop" || host === "managed");
  assert.match(runId, /^[a-z0-9-]{20,80}$/);
  assert.match(sourceRevision, /^source\.[a-f0-9]{64}$/);
}

/** Persistent facts are numeric, boolean or closed enums. Raw exceptions,
 * private records, input text and environment values stay outside this record. */
export function trainingPortfolioOutcome(trial: Trial, facts: Facts, failedAt?: PublicModelHostStage) {
  assertIdentity(trial);
  assert.ok(failedAt === undefined || PUBLIC_MODEL_HOST_STAGES.includes(failedAt) && failedAt !== "complete");
  const {observation, peakHostMiB, progressObservations, preapprovalDenials, withdrawnReadDenied,
    originalRuntimeClosed, originalHostClosed, originalClientClosed, freshProfileRemoved,
    managedBrowserClosed, managedDatabaseStopped} = facts;
  assert.ok(Number.isSafeInteger(progressObservations) && progressObservations >= 0 && progressObservations <= 10_000);
  assert.ok(Number.isSafeInteger(preapprovalDenials) && preapprovalDenials >= 0 && preapprovalDenials <= 2);
  assert.ok(peakHostMiB === null || Number.isSafeInteger(peakHostMiB) && peakHostMiB > 0);
  const closure = [withdrawnReadDenied, originalRuntimeClosed, originalHostClosed, originalClientClosed, freshProfileRemoved];
  assert.ok(closure.every(value => typeof value === "boolean"));
  const managed = [managedBrowserClosed, managedDatabaseStopped];
  assert.ok(managed.every(value => trial.host === "managed" ? typeof value === "boolean" : value === null));
  let measured = null;
  if (observation !== null) {
    const {elapsedMs, actionCalls, statusPolls} = observation;
    assert.ok(elapsedMs === null || Number.isSafeInteger(elapsedMs) && elapsedMs > 0);
    assert.ok([actionCalls, statusPolls].every(value => Number.isSafeInteger(value) && value >= 0 && value <= 10_000));
    assert.ok(progressObservations <= statusPolls);
    measured = {elapsedMs, actionCalls, statusPolls};
  }
  const passed = failedAt === undefined && measured !== null && progressObservations > 0 && preapprovalDenials === 2 &&
    closure.every(value => value) && (trial.host === "desktop" || managed.every(value => value === true)) &&
    trainingPortfolioMetricsWithinPolicy(trial.host, measured, peakHostMiB);
  return {
    schema_version: "headless-training-portfolio-outcome-v1", host: trial.host, run_id: trial.runId,
    source_revision: trial.sourceRevision, status: passed ? "passed" as const : "failed" as const,
    ...(!passed && {failureStage: failedAt ?? "shutdown"}), observation: measured, peak_host_mib: peakHostMiB,
    training_progress_observations: progressObservations, preapproval_denials: preapprovalDenials,
    candidate_read_withdrawn: withdrawnReadDenied, original_runtime_closed: originalRuntimeClosed,
    original_host_closed: originalHostClosed, original_client_closed: originalClientClosed,
    fresh_profile_removed: freshProfileRemoved, managed_browser_closed: managedBrowserClosed,
    managed_database_stopped: managedDatabaseStopped, model_quality_tested: false as const,
  };
}

/** Claim the host's exact run evidence once. The admission controller still
 * owns authority, time limits and any process-level failure without a result. */
export async function openTrainingPortfolioEvidence(root: string, trial: Trial) {
  assertIdentity(trial);
  assert.ok(path.isAbsolute(root) && path.parse(root).root !== root && await realpath(root) === root);
  let directory = root;
  for (const segment of ["artifacts", "qualification", "visual-composer", "runs", trial.runId]) {
    directory = path.join(directory, segment);
    try {await mkdir(directory);} catch (error) {if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;}
    const entry = await lstat(directory);
    assert.ok(entry.isDirectory() && !entry.isSymbolicLink() && await realpath(directory) === directory);
  }
  const owner = await lstat(directory, {bigint: true});
  const write = async (name: "started" | "outcome", value: object) => {
    const current = await lstat(directory, {bigint: true});
    assert.ok(current.isDirectory() && !current.isSymbolicLink() && await realpath(directory) === directory &&
      current.dev === owner.dev && current.ino === owner.ino);
    const bytes = Buffer.from(JSON.stringify(value) + "\n");
    assert.ok(bytes.length <= 8192);
    const file = await open(path.join(directory, `${trial.host}-training-portfolio-${name}.json`), "wx", 0o600);
    try {await file.writeFile(bytes); await file.sync();} finally {await file.close();}
  };
  await write("started", {schema_version: "headless-training-portfolio-start-v1", host: trial.host,
    run_id: trial.runId, source_revision: trial.sourceRevision});
  return async (facts: Facts, failedAt?: PublicModelHostStage) => {
    const outcome = trainingPortfolioOutcome(trial, facts, failedAt);
    await write("outcome", outcome);
    return outcome;
  };
}
