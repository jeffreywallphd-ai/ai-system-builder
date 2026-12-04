import type {AssetWindowContents} from "../../../application/ports/asset/asset-window-contents-read.port";
import {SYSTEM_WINDOW_CONTENTS_MAX_BYTES, type SystemWindowContents, type SystemWindowTarget} from "../../../application/ports/system-builder/system-window-contents-read.port";
import type {SystemWindowEvidenceContents} from "../../../application/ports/system-builder/system-window-evidence-contents-read.port";
import {readUiPresentationIntent, readSystemWindowEvidenceTarget, readHeadlessSystemTestReportForManifest,
  type SystemWindowEvidenceTarget} from "../../../contracts/headless";
import {isSystemBuilderCompositionType, isSystemBuilderStatus} from "../../../contracts/system-builder";
import {isWorkspaceId} from "../../../contracts/workspace";
import {readStrictPassiveRecord} from "../../../contracts/shared";

export type SavedSystemWindowContents = SystemWindowContents | SystemWindowEvidenceContents;
export type SavedWindowContents = AssetWindowContents | SavedSystemWindowContents;
export type SavedSystemWindowTarget = SystemWindowTarget | SystemWindowEvidenceTarget;

export function isSavedSystemWindowContents(value: SavedWindowContents): value is SavedSystemWindowContents {
  return "record" in value && "revision" in value;
}
function unavailable(): never {throw Error("Saved System view is unavailable.");}

// IPC/JSON supplies data only. Inspect own descriptors before cloning so a
// malformed private reply cannot execute accessors or toJSON during rendering.
function capture(raw: unknown) {
  const pending: {value: unknown; leave?: boolean}[] = [{value: raw}], ancestors = new Set<object>();
  const encoder = new TextEncoder(); let charged = 0;
  const charge = (text: string) => {
    if (text.length > SYSTEM_WINDOW_CONTENTS_MAX_BYTES) unavailable();
    charged += encoder.encode(text).byteLength;
    if (charged > SYSTEM_WINDOW_CONTENTS_MAX_BYTES) unavailable();
  };
  while (pending.length) {
    const {value, leave} = pending.pop()!;
    if (leave) {ancestors.delete(value as object); continue;}
    if (++charged > SYSTEM_WINDOW_CONTENTS_MAX_BYTES) unavailable();
    if (value === null || value === undefined || typeof value === "boolean") continue;
    if (typeof value === "string") {charge(value); continue;}
    if (typeof value === "number") {if (!Number.isFinite(value)) unavailable(); continue;}
    if (typeof value !== "object" || ancestors.has(value)) unavailable();
    const array = Array.isArray(value), prototype = Object.getPrototypeOf(value);
    if (array ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null) unavailable();
    ancestors.add(value); pending.push({value, leave: true});
    const keys = Reflect.ownKeys(value);
    if (keys.length > SYSTEM_WINDOW_CONTENTS_MAX_BYTES) unavailable();
    if (array && keys.length !== value.length + 1) unavailable();
    for (const key of keys) {
      if (typeof key !== "string" || ["__proto__", "prototype", "constructor"].includes(key)) unavailable();
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !("value" in descriptor) || !descriptor.enumerable && !(array && key === "length")) unavailable();
      if (array && key === "length") continue;
      if (!array) charge(key);
      pending.push({value: descriptor.value});
    }
  }
  const copied = structuredClone(raw);
  const json = JSON.stringify(copied);
  if (!json || encoder.encode(json).byteLength > SYSTEM_WINDOW_CONTENTS_MAX_BYTES) unavailable();
  return copied;
}
function target(raw: unknown): SavedSystemWindowTarget | undefined {
  const evidence = readSystemWindowEvidenceTarget(raw); if (evidence) return evidence;
  const intent = readUiPresentationIntent(raw);
  if (intent?.action === "open-system" || intent?.action === "select-component" || intent?.action === "show-validation") return intent;
}
function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  const left = Object.keys(a), right = Object.keys(b);
  return left.length === right.length && left.every(key => Object.prototype.hasOwnProperty.call(b, key) &&
    same((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
}

/** Private display correlation only. Original host readers retain all authority. */
export function readNativeSystemWindowContents(raw: unknown, expected: SavedSystemWindowTarget, workspaceId: string): SavedSystemWindowContents | undefined {
  try {
    const selected = target(expected); if (!selected || !isWorkspaceId(workspaceId)) return;
    const value = capture(raw) as SavedSystemWindowContents, selection = target(value.target);
    if (!selection || !same(selection, selected) || value.workspaceId !== workspaceId || value.effects !== "none" || value.executionReadiness !== "not-checked") return;
    const isEvidence = "kind" in selection;
    readStrictPassiveRecord(value, ["workspaceId", "target", "effects", "executionReadiness", "record", "revision",
      ...(isEvidence ? ["kind", "build", "artifactIntegrity", ...(selection.kind === "test" ? ["testTaskId", "report", "evidence"] : selection.kind === "release" ? ["release"] : [])] : [])]);
    const {record, revision} = value;
    if (record.systemId !== selection.systemId || revision.systemId !== selection.systemId || revision.revisionId !== selection.revisionId ||
        record.targetWorkspaceId !== workspaceId || revision.targetWorkspaceId !== workspaceId || !isSystemBuilderStatus(record.status) ||
        record.status === "archived" || record.archivedAt !== undefined || typeof record.name !== "string" || !record.currentRevisionId ||
        !Number.isSafeInteger(record.revision) || record.revision < 1 || !Number.isSafeInteger(revision.revisionNumber) || revision.revisionNumber < 1 ||
        !isSystemBuilderCompositionType(revision.composition.compositionType) || !Array.isArray(revision.instances) ||
        !Array.isArray(revision.bindings) || !Array.isArray(revision.validationIssues) || revision.placements !== undefined && !Array.isArray(revision.placements)) return;
    if (!isEvidence) {
      if (record.currentRevisionId !== selection.revisionId || !same(record.composition, revision.composition)) return;
      if (selection.action === "select-component" && !revision.instances.some(item => item.instanceId === selection.instanceId)) return;
    } else {
      if (!("kind" in value) || value.kind !== selection.kind) return;
      const {build} = value;
      if (build.systemId !== selection.systemId || build.systemRevisionId !== selection.revisionId || build.targetWorkspaceId !== workspaceId ||
          !Number.isSafeInteger(build.revision) || build.revision < 1 || !Array.isArray(build.outputArtifacts) || !Array.isArray(build.evidenceArtifacts) || !Array.isArray(build.diagnostics) ||
          !["queued", "running", "succeeded", "failed", "cancelled"].includes(build.status)) return;
      if (selection.kind === "release" && value.kind === "release") {
        const {release} = value;
        if (release.releaseId !== selection.releaseId || release.releaseDigest !== selection.releaseDigest || release.targetWorkspaceId !== workspaceId ||
            release.systemId !== selection.systemId || release.systemRevisionId !== selection.revisionId || release.sourceBuildId !== build.buildId ||
            release.lockDigest !== build.lockDigest || !same(release.lock, build.lock) ||
            !same(release.artifacts, [...build.outputArtifacts, ...build.evidenceArtifacts])) return;
      } else if (selection.kind === "build" || selection.kind === "test") {
        if (build.buildId !== selection.buildId || build.revision !== selection.expectedBuildRevision) return;
      }
      if (value.kind === "test" && selection.kind === "test") {
        const manifests = build.outputArtifacts.filter(item => item.kind === "manifest");
        if (value.artifactIntegrity !== "selected-evidence-verified" || value.testTaskId !== selection.testTaskId || !same(value.evidence, selection.evidence) ||
            manifests.length !== 1 || !readHeadlessSystemTestReportForManifest(value.report, manifests[0]!.digest)) return;
      } else if (value.artifactIntegrity !== "not-checked") return;
    }
    return value;
  } catch {return undefined;}
}
