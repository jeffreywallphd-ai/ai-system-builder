import assert from "node:assert/strict";
import test from "node:test";
import {readPackagedTrainingInputEnvelope} from "./packaged-training-input-envelope";

const identity = {
  runId: "desktop-training-portfolio-01",
  sourceRevision: "source." + "a".repeat(64),
  workspaceId: "workspace.training-fixture",
  modelRecordId: "model.actual-public-tiny",
};
const dataset = {datasetId: "dataset.training-fixture", versionId: "version.001", versionDigest: "sha256:" + "b".repeat(64)};
const valid = {schemaVersion: "packaged-headless-training-inputs-v1", ...identity, dataset};

test("the packaged seed returns only the three identities used by the original training tool", () => {
  const value = readPackagedTrainingInputEnvelope(JSON.stringify(valid), identity);
  assert.deepEqual(value, {workspaceId: identity.workspaceId, modelRecordId: identity.modelRecordId, dataset});
  assert.ok(Object.isFrozen(value) && Object.isFrozen(value.dataset));
});

test("a report from another run, source, workspace or model cannot seed the training request", () => {
  for (const override of [
    {runId: identity.runId + "-old"},
    {sourceRevision: "source." + "c".repeat(64)},
    {workspaceId: "workspace.other"},
    {modelRecordId: "model.other"},
  ]) assert.throws(() => readPackagedTrainingInputEnvelope(JSON.stringify({...valid, ...override}), identity), /input seed is unavailable/);
});

test("an input seed can carry no approval, private paths, oversized data or invalid version", () => {
  const reports = [
    JSON.stringify({...valid, approved: true}),
    JSON.stringify({...valid, dataset: {...dataset, paths: ["synthetic/private"]}}),
    JSON.stringify({...valid, dataset: {...dataset, versionDigest: "not-a-digest"}}),
    JSON.stringify(valid) + " ".repeat(4096),
    "synthetic-private-malformed-input",
  ];
  for (const report of reports) assert.throws(() => readPackagedTrainingInputEnvelope(report, identity), {message: "The packaged training input seed is unavailable."});
});
