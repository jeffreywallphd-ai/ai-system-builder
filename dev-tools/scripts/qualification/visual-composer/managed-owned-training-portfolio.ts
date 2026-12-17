import assert from "node:assert/strict";
import {realpath} from "node:fs/promises";
import type {PublicModelHostStage} from "../headless-model-hosts/public-model-host-inputs";
import {openTrainingPortfolioEvidence} from "../headless-model-hosts/training-portfolio-evidence";
import {fixedManagedBrowserDigest, fixedTrainingPackageDigest, startAdmittedTrainingPortfolio}
  from "../headless-model-hosts/training-portfolio-admission.mjs";
import {assertAssetSystemSourceIdentity} from "../asset-system-source-identity.mjs";
import {acquireDatabase, stopDatabase} from "./managed-reference-database.mjs";
import {startManagedReferenceHost} from "./managed-reference-host";
import {observeManagedTrainingPortfolioBrowser} from "./managed-training-portfolio-browser";
import {observeOwnedNativeProcessExit} from "./owned-native-process-exit.mjs";

/** One original test host. Invoke only in a dedicated process after consuming
 * its source-bound attempt. This module does not run the feature on import. */
async function runAdmittedManagedTrainingPortfolio(trial: Awaited<ReturnType<typeof startAdmittedTrainingPortfolio>>) {
  assert.equal(process.platform, "win32");
  const {admitted: {run_id: attemptId, source_revision: source}} = trial;
  assert.match(source, /^source\.[a-f0-9]{64}$/);
  const root = await realpath(process.cwd());
  const saveOutcome = await openTrainingPortfolioEvidence(root, {host: "managed", runId: attemptId, sourceRevision: source});
  const dockerSettings = ["DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_TLS_VERIFY", "DOCKER_CERT_PATH"] as const;
  const previous = new Map(dockerSettings.map(key => [key, process.env[key]]));
  let database: Awaited<ReturnType<typeof acquireDatabase>> | undefined;
  let host: Awaited<ReturnType<typeof startManagedReferenceHost>> | undefined;
  let result: Awaited<ReturnType<typeof observeManagedTrainingPortfolioBrowser>> | undefined;
  let stage: PublicModelHostStage = "admission";
  const phase = (value: PublicModelHostStage) => {stage = value;};
  let failedAt: PublicModelHostStage | undefined;
  let serverClosed = false, databaseStopped = false, freshProfileRemoved = false;
  try {
    phase("fixture");
    for (const key of dockerSettings) delete process.env[key];
    process.env.DOCKER_HOST = "npipe:////./pipe/dockerDesktopLinuxEngine";
    database = await acquireDatabase(root);
    phase("root");
    const startedAfter = Date.now();
    host = await startManagedReferenceHost(database.database_reference, {headlessAgent: true, headlessBrowser: true,
      headlessPlanReview: true, headlessBrowserPresentation: true, headlessMembershipLoss: true, headlessTrainingPortfolio: trial});
    assert.equal(host.sourceRevision, source);
    result = await observeManagedTrainingPortfolioBrowser(host, startedAfter, phase);
  } catch {
    failedAt = stage;
  } finally {
    if (host) {
      const originalPid = host.ownedHostPid;
      let observer: Awaited<ReturnType<typeof observeOwnedNativeProcessExit>> | undefined;
      try {
        observer = await observeOwnedNativeProcessExit(originalPid, {rootPid: process.pid});
        assert.equal(observer.admission.pid, originalPid);
        assert.equal(observer.admission.parentPid, process.pid);
      } catch {failedAt ??= "shutdown";}
      try {
        await host.stop();
        assert.equal(host.report.checks.graceful_exit, true);
        assert.ok(observer);
        const outcome = await observer.outcome;
        assert.ok(outcome.pid === originalPid && outcome.rootPid === process.pid && outcome.exitCode === 0);
        serverClosed = true;
      } catch {failedAt ??= "shutdown";} finally {try {await observer?.close();} catch {failedAt ??= "shutdown";}}
    }
    try {
      if (database) {stopDatabase(root, database.database_reference); databaseStopped = true;}
    } catch {failedAt ??= "shutdown";} finally {
      for (const [key, value] of previous) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  }
  const originalRuntimeClosed = result !== undefined && host?.readTrainingController?.() === "closed";
  if (!failedAt && originalRuntimeClosed && serverClosed && databaseStopped && result?.browserClosed && result.mcpClosed) {
    try {
      assert.ok(host?.retireTrainingProfile);
      host.retireTrainingProfile({browserClosed: true, clientClosed: true, originalServerExited: true, databaseStopped: true});
      freshProfileRemoved = true;
    } catch {failedAt = "shutdown";}
  }
  const run = result?.result;
  const evidence = await saveOutcome({observation: run?.observation ?? null, peakHostMiB: result?.peakHostMiB ?? null,
    progressObservations: result?.facts.progressObservations ?? 0, preapprovalDenials: run?.provedPreapprovalDenials ?? 0,
    withdrawnReadDenied: run?.candidateReadWithdrawn ?? false, originalRuntimeClosed, originalHostClosed: serverClosed,
    originalClientClosed: result?.mcpClosed ?? false, freshProfileRemoved,
    managedBrowserClosed: result?.browserClosed ?? false, managedDatabaseStopped: databaseStopped}, failedAt);
  assert.equal(evidence.status, "passed", "The current Managed training attempt requires evidence review.");
  return evidence;
}

if (require.main === module) {
  const main = async () => {
    assert.deepEqual(process.argv.slice(2), []);
    const trial = await startAdmittedTrainingPortfolio("managed");
    const {root, admitted} = trial;
    try {await runAdmittedManagedTrainingPortfolio(trial);}
    finally {
      await assertAssetSystemSourceIdentity(root, admitted.source_revision);
      assert.equal(await fixedTrainingPackageDigest(root), admitted.package_digest);
      assert.equal(await fixedManagedBrowserDigest(root), admitted.managed_browser_digest);
    }
  };
  void main().catch(() => {
    process.stderr.write('{"status":"unconfirmed","code":"managed-training-portfolio"}\n');
    process.exitCode = 1;
  });
}
