import assert from "node:assert/strict";
import {mkdtemp, readFile, realpath, rename, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {describe, it} from "node:test";
import {openTrainingPortfolioEvidence, trainingPortfolioOutcome} from "../headless-model-hosts/training-portfolio-evidence";

const desktop = {host: "desktop", runId: "training-test-1234567890", sourceRevision: `source.${"1".repeat(64)}`} as const;
const managed = {...desktop, host: "managed"} as const;
const complete = {
  observation: {elapsedMs: 1000, actionCalls: 24, statusPolls: 10}, peakHostMiB: 650,
  progressObservations: 2, preapprovalDenials: 2, withdrawnReadDenied: true,
  originalRuntimeClosed: true, originalHostClosed: true, originalClientClosed: true, freshProfileRemoved: true,
  managedBrowserClosed: null, managedDatabaseStopped: null,
};
const managedClosure = {managedBrowserClosed: true, managedDatabaseStopped: true};

async function withFolder(run: (root: string) => Promise<void>) {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), "aisb-training-evidence-")));
  try {await run(root);} finally {await rm(root, {recursive: true});}
}

describe("bounded training portfolio evidence", () => {
  it("requires real effects and closure separately from the host budget", () => {
    const outcome = trainingPortfolioOutcome(desktop, complete);
    assert.equal(outcome.status, "passed");
    assert.equal(outcome.model_quality_tested, false);
    for (const change of [{observation: null}, {peakHostMiB: null}, {progressObservations: 0}, {preapprovalDenials: 1},
      {withdrawnReadDenied: false}, {originalRuntimeClosed: false}, {originalHostClosed: false},
      {originalClientClosed: false}, {freshProfileRemoved: false},
      {observation: {...complete.observation, elapsedMs: 690_001}},
      {observation: {...complete.observation, actionCalls: 97}},
      {observation: {...complete.observation, statusPolls: 241}}]) {
      assert.equal(trainingPortfolioOutcome(desktop, {...complete, ...change}).status, "failed");
    }
    assert.equal(trainingPortfolioOutcome(desktop, complete, "candidate").failureStage, "candidate");
  });

  it("requires separate original browser and database shutdown on Managed", () => {
    assert.equal(trainingPortfolioOutcome(managed, {...complete, ...managedClosure}).status, "passed");
    assert.equal(trainingPortfolioOutcome(managed, {...complete, ...managedClosure, managedBrowserClosed: false}).status, "failed");
    assert.equal(trainingPortfolioOutcome(managed, {...complete, ...managedClosure, managedDatabaseStopped: false}).status, "failed");
    assert.throws(() => trainingPortfolioOutcome(managed, complete));
    assert.throws(() => trainingPortfolioOutcome(desktop, {...complete, ...managedClosure}));
  });

  it("rejects bad identities and impossible or malformed observations", () => {
    assert.throws(() => trainingPortfolioOutcome({...desktop, runId: "../other-run"}, complete));
    assert.throws(() => trainingPortfolioOutcome({...desktop, sourceRevision: "another-source"}, complete));
    assert.throws(() => trainingPortfolioOutcome(desktop, {...complete, peakHostMiB: Number.NaN}));
    assert.throws(() => trainingPortfolioOutcome(desktop, {...complete, progressObservations: 11}));
    assert.throws(() => trainingPortfolioOutcome(desktop, complete, "complete"));
  });

  it("preserves a consumed start and the exact first outcome", () => withFolder(async root => {
    const write = await openTrainingPortfolioEvidence(root, desktop);
    await assert.rejects(openTrainingPortfolioEvidence(root, desktop), {code: "EEXIST"});
    await write({...complete, freshProfileRemoved: false}, "shutdown");
    await assert.rejects(write(complete), {code: "EEXIST"});
    const directory = path.join(root, "artifacts", "qualification", "visual-composer", "runs", desktop.runId);
    const started = JSON.parse(await readFile(path.join(directory, "desktop-training-portfolio-started.json"), "utf8"));
    assert.equal(started.host, "desktop");
    assert.equal(started.source_revision, desktop.sourceRevision);
    assert.equal(started.run_id, desktop.runId);
    const outcome = JSON.parse(await readFile(path.join(directory, "desktop-training-portfolio-outcome.json"), "utf8"));
    assert.equal(outcome.status, "failed");
    assert.equal(outcome.failureStage, "shutdown");
    assert.equal(outcome.model_quality_tested, false);
  }));

  it("refuses to publish into a replacement evidence directory", () => withFolder(async root => {
    const write = await openTrainingPortfolioEvidence(root, desktop);
    const directory = path.join(root, "artifacts", "qualification", "visual-composer", "runs", desktop.runId);
    await rename(directory, `${directory}-retained`);
    await openTrainingPortfolioEvidence(root, desktop);
    await assert.rejects(write(complete));
    await assert.rejects(readFile(path.join(directory, "desktop-training-portfolio-outcome.json")), {code: "ENOENT"});
  }));
});
