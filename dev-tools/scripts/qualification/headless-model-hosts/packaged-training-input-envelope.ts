import assert from "node:assert/strict";
import {normalizeDatasetId, normalizeDatasetVersionDigest, normalizeDatasetVersionId} from "../../../../modules/contracts/dataset";
import {isHeadlessModelRecordId} from "../../../../modules/contracts/headless";
import {readStrictPassiveRecord} from "../../../../modules/contracts/shared";
import {isWorkspaceId} from "../../../../modules/contracts/workspace";

/** Read the isolated prelaunch seed's input identities. This report grants no
 * approval, says nothing about output, and cannot attach to another run. */
export function readPackagedTrainingInputEnvelope(text: string, expected: {
  readonly runId: string;
  readonly sourceRevision: string;
  readonly workspaceId: string;
  readonly modelRecordId: string;
}) {
  assert.ok(/^[a-z0-9-]{20,80}$/.test(expected.runId) && /^source\.[a-f0-9]{64}$/.test(expected.sourceRevision) &&
    isWorkspaceId(expected.workspaceId) && isHeadlessModelRecordId(expected.modelRecordId) && Buffer.byteLength(text) <= 4096,
  "The packaged training input seed is unavailable.");
  try {
    const reply = readStrictPassiveRecord(JSON.parse(text), ["schemaVersion", "runId", "sourceRevision", "workspaceId", "modelRecordId", "dataset"]);
    assert.ok(Object.keys(reply).length === 6 && reply.schemaVersion === "packaged-headless-training-inputs-v1" &&
      reply.runId === expected.runId && reply.sourceRevision === expected.sourceRevision && reply.workspaceId === expected.workspaceId &&
      reply.modelRecordId === expected.modelRecordId);
    const {datasetId, versionId, versionDigest} = readStrictPassiveRecord(reply.dataset, ["datasetId", "versionId", "versionDigest"]);
    assert.ok(typeof datasetId === "string" && normalizeDatasetId(datasetId) === datasetId && typeof versionId === "string" &&
      normalizeDatasetVersionId(versionId) === versionId && typeof versionDigest === "string" && normalizeDatasetVersionDigest(versionDigest) === versionDigest);
    return Object.freeze({workspaceId: expected.workspaceId, modelRecordId: expected.modelRecordId,
      dataset: Object.freeze({datasetId, versionId, versionDigest})});
  } catch {
    throw new Error("The packaged training input seed is unavailable.");
  }
}
