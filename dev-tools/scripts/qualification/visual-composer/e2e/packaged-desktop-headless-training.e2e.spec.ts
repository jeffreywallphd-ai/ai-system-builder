import assert from "node:assert/strict";
import {realpath} from "node:fs/promises";
import {createServer} from "node:net";
import {expect, test} from "@playwright/test";
import {_electron as electron, type ElectronApplication} from "playwright";
import {trainingPortfolioMetricsWithinPolicy} from "../../headless-model-hosts/headless-training-portfolio-observation";
import {PUBLIC_MODEL_HOST_STAGES, type PublicModelHostStage} from "../../headless-model-hosts/public-model-host-inputs";
import {openTrainingPortfolioEvidence} from "../../headless-model-hosts/training-portfolio-evidence";
import {assertAdmittedTrainingChild, readAdmittedTrainingPortfolio} from "../../headless-model-hosts/training-portfolio-admission.mjs";
import {readOwnedPortfolioMemory} from "../headless-portfolio-observations";
import type {allocatePackagedTrainingProfile} from "./packaged-training-profile-lifecycle";
import {observePackagedTrainingController} from "./packaged-training-controller-observation";
import {exercisePackagedTrainingPortfolio} from "./packaged-training-portfolio-journey";
import {preparePackagedTrainingProfile} from "./packaged-training-profile";

test.use({trace: "off", screenshot: "off", video: "off"});

async function reserveLoopbackPort() {
  const socket = createServer();
  await new Promise<void>((resolve, reject) => {
    socket.once("error", reject);
    socket.listen(0, "127.0.0.1", resolve);
  });
  const address = socket.address();
  await new Promise<void>((resolve, reject) => socket.close(error => error ? reject(error) : resolve()));
  assert.ok(address && typeof address !== "string");
  return address.port;
}

test("packaged Desktop verifies one bounded Tiny training task and its separately approved Save", async ({}, info) => {
  // A dedicated controller must supply this selection after checking the
  // independent source-bound attempt. Ordinary Playwright suites skip it.
  test.skip(process.env.VISUAL_COMPOSER_HEADLESS_TRAINING_PORTFOLIO !== "1", "Requires the admitted Tiny portfolio attempt.");
  assert.equal(info.project.name, "packaged-desktop");
  assert.equal(process.env.AISB_QUALIFICATION_ALLOW_TRAINING_FOCUS, "1", "The training test needs consent to focus its own window.");
  const source = process.env.VISUAL_COMPOSER_QUALIFICATION_SOURCE_REVISION;
  const runId = process.env.VISUAL_COMPOSER_QUALIFICATION_RUN_ID;
  assert.ok(source && /^source\.[a-f0-9]{64}$/.test(source) && runId && /^[a-z0-9-]{20,80}$/.test(runId));
  const trial = await readAdmittedTrainingPortfolio("desktop");
  assert.equal(trial.admitted.run_id, runId);
  assert.equal(trial.admitted.source_revision, source);
  await assertAdmittedTrainingChild(trial);
  test.setTimeout(690_000);
  const saveOutcome = await openTrainingPortfolioEvidence(await realpath(process.cwd()), {host: "desktop", runId, sourceRevision: source});

  let stage: PublicModelHostStage = "input-check";
  let app: ElectronApplication | undefined;
  let closeOwned: Awaited<ReturnType<ReturnType<typeof allocatePackagedTrainingProfile>["bindOriginalApp"]>> | undefined;
  let outcome: Awaited<ReturnType<typeof exercisePackagedTrainingPortfolio>> | undefined;
  let originalControllerClosed = false, originalAppClosed = false, freshProfileRemoved = false;
  let peakHostMiB: number | null = null;
  const facts = {observations: 0, progressObservations: 0};
  let failedAt: PublicModelHostStage | undefined;
  try {
    const seed = await preparePackagedTrainingProfile(process.env, await reserveLoopbackPort());
    stage = "root";
    const launchedAfter = Date.now();
    app = await electron.launch({executablePath: seed.executable, cwd: seed.profile.dataRoot,
      env: seed.appEnvironment, args: [`--user-data-dir=${seed.profile.dataRoot}`, "--disable-gpu"], timeout: 60_000});
    closeOwned = await seed.profile.bindOriginalApp(app);
    const controller = await observePackagedTrainingController(app, {python: seed.python, workerRoot: seed.workerRoot});
    const page = await app.firstWindow({timeout: 60_000});
    await expect(page.getByLabel("Select current workspace", {exact: true})).toHaveValue(seed.fixture.workspaceId, {timeout: 60_000});
    outcome = await exercisePackagedTrainingPortfolio({app, page, fixture: seed.fixture, facts,
      phase(value) {stage = value;}, async ownedControllerCount() {return (await controller()).count;}});
    const closed = await controller();
    originalControllerClosed = closed.count === 1 && closed.closedWithoutSignal;
    assert.ok(originalControllerClosed, "Original training controller closure was not observed.");
    const mainPid = await app.evaluate(() => process.pid);
    peakHostMiB = await readOwnedPortfolioMemory(mainPid, launchedAfter);
    assert.ok(trainingPortfolioMetricsWithinPolicy("desktop", outcome.observation, peakHostMiB));
  } catch {
    failedAt = stage;
  } finally {
    stage = "shutdown";
    if (closeOwned) {
      try {
        const result = await closeOwned(outcome && originalControllerClosed ? true : undefined);
        originalAppClosed = result.originalAppClosed;
        freshProfileRemoved = result.freshProfileRemoved;
      } catch {failedAt ??= stage;}
    } else if (app) {
      try {await app.close();} catch {failedAt ??= stage;}
    }
  }
  assert.ok(!failedAt || PUBLIC_MODEL_HOST_STAGES.includes(failedAt));
  const evidence = await saveOutcome({observation: outcome?.observation ?? null, peakHostMiB,
    progressObservations: facts.progressObservations, preapprovalDenials: outcome?.provedPreapprovalDenials ?? 0,
    withdrawnReadDenied: outcome?.candidateReadWithdrawn ?? false, originalRuntimeClosed: originalControllerClosed,
    originalHostClosed: originalAppClosed, originalClientClosed: outcome?.originalMcpClosed ?? false, freshProfileRemoved,
    managedBrowserClosed: null, managedDatabaseStopped: null}, failedAt);
  assert.equal(evidence.status, "passed", "The current Desktop training attempt requires evidence review.");
});
