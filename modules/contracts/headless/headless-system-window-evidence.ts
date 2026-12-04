import {copyBoundedPassiveData, readStrictPassiveRecord} from "../shared";
import {normalizeSystemBuilderSystemId, normalizeSystemBuilderRevisionId} from "../system-builder";
import {normalizeSystemBuildId, normalizeSystemReleaseId, normalizeSystemBuildArtifactId, normalizeSystemBuildDigest,
  type SystemBuildArtifactDescriptor} from "../system-build";
import {readHeadlessSystemLifecycleIdentity} from "./headless-system-lifecycle-inputs";
import {isHeadlessHostIncarnationId} from "./headless-protocol";
import {HEADLESS_SYSTEM_TEST_EVIDENCE_MEDIA_TYPE, HEADLESS_SYSTEM_TEST_PROFILE} from "./headless-system-test";

type Source = {readonly systemId: string; readonly revisionId: string};
/** Private data selectors only. No window action, tool or authority is enabled. */
export type SystemWindowEvidenceTarget = Source & (
  | {readonly kind: "build"; readonly buildId: string; readonly expectedBuildRevision: number}
  | {readonly kind: "test"; readonly buildId: string; readonly expectedBuildRevision: number;
      readonly testTaskId: string; readonly evidence: SystemBuildArtifactDescriptor}
  | {readonly kind: "release"; readonly releaseId: string; readonly releaseDigest: string}
);

function exact(value: unknown, normalize: (input: string) => string) {
  const text = readHeadlessSystemLifecycleIdentity(value), parsed = normalize(text);
  if (parsed !== text) throw Error("Saved evidence identity is unavailable."); return text;
}
function sha(value: unknown) {
  if (typeof value !== "string" || !/^sha256:[a-f0-9]{64}$/.test(value)) throw Error("Saved evidence digest is unavailable.");
  return normalizeSystemBuildDigest(value);
}
export function readSystemWindowEvidenceTarget(raw: unknown): SystemWindowEvidenceTarget | undefined {
  try {
    const row = readStrictPassiveRecord(copyBoundedPassiveData(raw), ["kind", "systemId", "revisionId", "buildId", "expectedBuildRevision",
      "testTaskId", "evidence", "releaseId", "releaseDigest"]);
    const source = {systemId: exact(row.systemId, normalizeSystemBuilderSystemId), revisionId: exact(row.revisionId, normalizeSystemBuilderRevisionId)};
    if (row.kind === "release") {
      readStrictPassiveRecord(row, ["kind", "systemId", "revisionId", "releaseId", "releaseDigest"]);
      return {...source, kind: "release", releaseId: exact(row.releaseId, normalizeSystemReleaseId), releaseDigest: sha(row.releaseDigest)};
    }
    if (row.kind !== "build" && row.kind !== "test" || !Number.isSafeInteger(row.expectedBuildRevision) || (row.expectedBuildRevision as number) < 1) return;
    const build = {buildId: exact(row.buildId, normalizeSystemBuildId), expectedBuildRevision: row.expectedBuildRevision as number};
    if (row.kind === "build") {
      readStrictPassiveRecord(row, ["kind", "systemId", "revisionId", "buildId", "expectedBuildRevision"]);
      return {...source, ...build, kind: "build"};
    }
    readStrictPassiveRecord(row, ["kind", "systemId", "revisionId", "buildId", "expectedBuildRevision", "testTaskId", "evidence"]);
    if (!isHeadlessHostIncarnationId(row.testTaskId)) return;
    const item = readStrictPassiveRecord(row.evidence, ["artifactId", "kind", "digest", "mediaType", "sizeBytes"]);
    if (Object.keys(item).length !== 5 || item.kind !== "evidence" || item.mediaType !== HEADLESS_SYSTEM_TEST_EVIDENCE_MEDIA_TYPE ||
        !Number.isSafeInteger(item.sizeBytes) || (item.sizeBytes as number) <= 0 || (item.sizeBytes as number) > HEADLESS_SYSTEM_TEST_PROFILE.limits.maxReportBytes) return;
    return {...source, ...build, kind: "test", testTaskId: row.testTaskId, evidence: {
      artifactId: normalizeSystemBuildArtifactId(exact(item.artifactId, normalizeSystemBuildArtifactId)), kind: "evidence", digest: sha(item.digest),
      mediaType: HEADLESS_SYSTEM_TEST_EVIDENCE_MEDIA_TYPE, sizeBytes: item.sizeBytes as number,
    }};
  } catch {return undefined;}
}
