import {createHash} from "node:crypto";
import {isDeepStrictEqual, types} from "node:util";
import type {SystemBuildRepositoryPort} from "../../ports/system-build";
import type {WorkspaceAssetAccessPort} from "../../ports/asset/workspace-asset-access.port";
import type {SystemWindowArtifactReadAccessPort, SystemWindowEvidenceArtifactReadPort, SystemWindowEvidenceContents} from "../../ports/system-builder/system-window-evidence-contents-read.port";
import {SYSTEM_WINDOW_CONTENTS_MAX_BYTES, type SystemWindowContents, type SystemWindowContentsReadAuthority} from "../../ports/system-builder/system-window-contents-read.port";
import type {ReadSystemWindowContentsUseCase} from "./read-system-window-contents.use-case";
import {capturePrivateAssetViewData as copy, capturePrivateAssetViewMethod as original,
  freezePrivateAssetViewData as freeze} from "../../services/asset/private-asset-view-data";
import {copyHeadlessAssetPlanningData as copyTarget} from "../asset/headless-asset-planning-data";
import {isOrganizationId, type OrganizationId} from "../../../contracts/organization";
import {hasKnownPassiveCredential, readStrictPassiveRecord} from "../../../contracts/shared";
import {captureUiPresentationLeaseBinding, readSystemWindowEvidenceTarget, readHeadlessSystemTestReportForManifest,
  HEADLESS_SYSTEM_TEST_PROFILE, HEADLESS_MAX_BUILD_PLAN_STEPS, isHeadlessHostIncarnationId, type SystemWindowEvidenceTarget} from "../../../contracts/headless";
import {normalizeSystemBuildArtifactKind, normalizeSystemBuildArtifactId, normalizeSystemBuildId,
  type SystemBuildRecord, type SystemRelease, type SystemBuildArtifactDescriptor} from "../../../contracts/system-build";

function fail(): never {throw Error("The saved System evidence is unavailable.");}
function pending(value: unknown): Promise<unknown> {if (types.isProxy(value) || !types.isPromise(value)) fail(); return value;}
function immediate(value: unknown) {
  if (types.isPromise(value)) void Promise.prototype.then.call(value, () => undefined, () => undefined);
  return value === true;
}
const digest = (value: unknown): value is string => typeof value === "string" && /^sha256:[a-f0-9]{64}$/.test(value);
function descriptor(value: unknown): SystemBuildArtifactDescriptor {
  const row = readStrictPassiveRecord(value, ["artifactId", "kind", "digest", "mediaType", "sizeBytes"]);
  if (Object.keys(row).length !== 5 || typeof row.artifactId !== "string" || normalizeSystemBuildArtifactId(row.artifactId) !== row.artifactId ||
      typeof row.kind !== "string" || normalizeSystemBuildArtifactKind(row.kind) !== row.kind || !digest(row.digest) ||
      typeof row.mediaType !== "string" || !row.mediaType || !Number.isSafeInteger(row.sizeBytes) || (row.sizeBytes as number) < 0) fail();
  return row as unknown as SystemBuildArtifactDescriptor;
}
function buildRecord(raw: unknown, target: SystemWindowEvidenceTarget, workspaceId: string, buildId: string): SystemBuildRecord {
  readStrictPassiveRecord(raw, ["buildId", "targetWorkspaceId", "systemId", "systemRevisionId", "status", "revision", "lock", "lockDigest",
    "outputArtifacts", "evidenceArtifacts", "diagnostics", "assurance", "cancellationRequested", "createdAt", "startedAt", "completedAt", "requestedBy"]);
  const value = raw as SystemBuildRecord;
  if (value.buildId !== buildId || value.targetWorkspaceId !== workspaceId || value.systemId !== target.systemId || value.systemRevisionId !== target.revisionId ||
      !Number.isSafeInteger(value.revision) || value.revision < 1 || target.kind !== "release" && value.revision !== target.expectedBuildRevision ||
      !["queued", "running", "succeeded", "failed", "cancelled"].includes(value.status) || typeof value.cancellationRequested !== "boolean" ||
      !Array.isArray(value.outputArtifacts) || !Array.isArray(value.evidenceArtifacts) || !Array.isArray(value.diagnostics)) fail();
  for (const item of [...value.outputArtifacts, ...value.evidenceArtifacts]) descriptor(item);
  if (value.lock && (value.lock.systemId !== target.systemId || value.lock.systemRevisionId !== target.revisionId)) fail();
  if (value.lockDigest !== undefined && !digest(value.lockDigest)) fail();
  return value;
}
function releaseRecord(raw: unknown, target: Extract<SystemWindowEvidenceTarget, {kind: "release"}>, workspaceId: string): SystemRelease {
  readStrictPassiveRecord(raw, ["releaseId", "targetWorkspaceId", "systemId", "systemRevisionId", "sourceBuildId", "lockDigest", "releaseDigest", "lock",
    "artifacts", "compatibility", "assurance", "approvedAt", "approvedBy", "createdAt"]);
  const value = raw as SystemRelease;
  if (value.releaseId !== target.releaseId || value.releaseDigest !== target.releaseDigest || value.targetWorkspaceId !== workspaceId ||
      value.systemId !== target.systemId || value.systemRevisionId !== target.revisionId || typeof value.sourceBuildId !== "string" ||
      normalizeSystemBuildId(value.sourceBuildId) !== value.sourceBuildId || !digest(value.lockDigest) || !value.lock ||
      value.lock.systemId !== target.systemId || value.lock.systemRevisionId !== target.revisionId || !Array.isArray(value.artifacts)) fail();
  for (const item of value.artifacts) descriptor(item); return value;
}
const typed = Object.getPrototypeOf(Uint8Array.prototype), lengthOf = Object.getOwnPropertyDescriptor(typed, "byteLength")!.get!,
  bufferOf = Object.getOwnPropertyDescriptor(typed, "buffer")!.get!, setBytes = Uint8Array.prototype.set;
function reportBytes(raw: unknown, evidence: SystemBuildArtifactDescriptor): Uint8Array {
  if (types.isProxy(raw) || !types.isUint8Array(raw) || types.isSharedArrayBuffer(bufferOf.call(raw))) fail();
  const length = lengthOf.call(raw);
  if (length !== evidence.sizeBytes || length > HEADLESS_SYSTEM_TEST_PROFILE.limits.maxReportBytes) fail();
  const bytes = new Uint8Array(length); setBytes.call(bytes, raw);
  if (`sha256:${createHash("sha256").update(bytes).digest("hex")}` !== evidence.digest) fail(); return bytes;
}

/** Private exact saved evidence; no agent task identity, writer or runtime. */
export class ReadSystemWindowEvidenceContentsUseCase {
  constructor(private readonly d: {readonly organizationId: OrganizationId; readonly workspaceAccess: WorkspaceAssetAccessPort;
    readonly systems: Pick<ReadSystemWindowContentsUseCase, "execute">;
    readonly builds: Pick<SystemBuildRepositoryPort, "readBuild" | "readRelease">;
    readonly artifacts?: SystemWindowEvidenceArtifactReadPort; readonly artifactAccess?: SystemWindowArtifactReadAccessPort}) {}

  async execute(raw: unknown, authority: SystemWindowContentsReadAuthority): Promise<SystemWindowEvidenceContents | undefined> {
    try {
      if (types.isProxy(this.d) || types.isProxy(authority)) return;
      const d = readStrictPassiveRecord(this.d, ["organizationId", "workspaceAccess", "systems", "builds", "artifacts", "artifactAccess"]);
      const given = readStrictPassiveRecord(authority, ["target", "isCurrent", "context", "stillAllowed"]);
      if (!isOrganizationId(d.organizationId) || types.isProxy(given.context)) return;
      const actor = readStrictPassiveRecord(given.context, ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"]);
      if (actor.organizationId !== d.organizationId || typeof actor.principalId !== "string" || !actor.principalId || actor.principalId !== actor.principalId.trim() ||
          actor.principalId.length > 160 || /[\u0000-\u001f\u007f]/.test(actor.principalId) || hasKnownPassiveCredential(actor.principalId) ||
          [actor.requestId, actor.correlationId].some(value => value !== undefined && typeof value !== "string")) return;
      const target = readSystemWindowEvidenceTarget(copyTarget(raw)); if (!target) return; freeze(target);
      const access = original(d.workspaceAccess, "authorize"), systemRead = original(d.systems, "execute"),
        buildRead = original(d.builds, "readBuild"), releaseRead = original(d.builds, "readRelease"),
        fence = original(authority, "isCurrent"), policy = original(authority, "stillAllowed");
      const artifactRead = target.kind === "test" ? original(d.artifacts, "readVerified") : undefined,
        artifactAccess = target.kind === "test" ? original(d.artifactAccess, "authorize") : undefined;
      const artifactFence = target.kind === "test" && Object.getOwnPropertyDescriptor(d.artifacts!, "isCurrent") !== undefined
        ? original(d.artifacts, "isCurrent") : undefined;
      const methods = [access, systemRead, buildRead, releaseRead, fence, policy, artifactRead, artifactAccess, artifactFence].filter(value => value !== undefined);
      const same = () => {
        if (types.isProxy(this.d) || types.isProxy(authority) || types.isProxy(given.context)) return false;
        const deps = readStrictPassiveRecord(this.d, ["organizationId", "workspaceAccess", "systems", "builds", "artifacts", "artifactAccess"]),
          next = readStrictPassiveRecord(authority, ["target", "isCurrent", "context", "stillAllowed"]),
          who = readStrictPassiveRecord(given.context, ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"]);
        return Object.keys(deps).length === Object.keys(d).length && Object.keys(d).every(key => deps[key] === d[key]) &&
          next.target === given.target && next.context === given.context && next.isCurrent === given.isCurrent && next.stillAllowed === given.stillAllowed &&
          isDeepStrictEqual(who, actor) && methods.every(method => method!.same());
      };
      const binding = captureUiPresentationLeaseBinding(given.target as never, () => same() && immediate(fence.call()) && same());
      if (!binding || binding.target.workspaceId !== actor.workspaceId) return;
      const workspaceId = binding.target.workspaceId;
      let live = true;
      const current = () => {try {return live = live && same() && binding.isCurrent() &&
        (!artifactFence || immediate(artifactFence.call())) && same();} catch {return live = false;}};
      const permitted = async () => {
        if (!current()) return false;
        const value = policy.call(); if (types.isProxy(value) || value !== true && value !== false && !types.isPromise(value)) return live = false;
        return live = await value === true && current();
      };
      const allowed = async () => {
        if (!await permitted()) return false;
        return await pending(access.call(workspaceId, "system-window.evidence.read", "asset:read")) === undefined && current() && await permitted() && current();
      };
      const read = async (method: ReturnType<typeof original>, ...args: unknown[]) => {
        if (!await allowed()) fail(); const value = copy(await pending(method.call(...args))); if (!await allowed()) fail(); return value;
      };
      const scope = Object.freeze({target: binding.target, context: Object.freeze({...actor}), isCurrent: current,
        stillAllowed: () => policy.call() as boolean | Promise<boolean>}) as SystemWindowContentsReadAuthority;
      const sourceTarget = Object.freeze({action: "open-system", systemId: target.systemId, revisionId: target.revisionId});
      const readSystem = async () => {
        const value = await read(systemRead, sourceTarget, scope) as SystemWindowContents | undefined;
        if (!value || value.workspaceId !== workspaceId || !isDeepStrictEqual(value.target, sourceTarget) || value.effects !== "none" ||
            value.executionReadiness !== "not-checked" || value.record.systemId !== target.systemId || value.record.targetWorkspaceId !== workspaceId ||
            value.revision.systemId !== target.systemId || value.revision.targetWorkspaceId !== workspaceId || value.revision.revisionId !== target.revisionId) fail();
        return value;
      };
      const firstSystem = await readSystem();
      const release = target.kind === "release" ? releaseRecord(await read(releaseRead, workspaceId, target.releaseId), target, workspaceId) : undefined;
      const buildId = release?.sourceBuildId ?? (target.kind !== "release" ? target.buildId : fail());
      const build = buildRecord(await read(buildRead, workspaceId, buildId), target, workspaceId, buildId);
      if (release && (build.status !== "succeeded" || build.cancellationRequested || build.lockDigest !== release.lockDigest ||
          !isDeepStrictEqual(build.lock, release.lock) || !isDeepStrictEqual([...build.outputArtifacts, ...build.evidenceArtifacts], release.artifacts))) return;
      const base = {workspaceId, target, record: firstSystem.record, revision: firstSystem.revision, effects: "none" as const, executionReadiness: "not-checked" as const};
      let contents: SystemWindowEvidenceContents;
      let finalArtifactAccess: (() => Promise<boolean>) | undefined;
      if (target.kind === "test") {
        const manifests = build.outputArtifacts.filter(item => item.kind === "manifest");
        if (build.status !== "succeeded" || build.cancellationRequested || !build.lock || !digest(build.lockDigest) || manifests.length !== 1) return;
        const authorizeArtifact = async () => await allowed() &&
          await pending(artifactAccess!.call(workspaceId)) === undefined && current() && await allowed();
        finalArtifactAccess = authorizeArtifact;
        if (!await authorizeArtifact()) return;
        const options = Object.freeze({maximumBytes: HEADLESS_SYSTEM_TEST_PROFILE.limits.maxReportBytes});
        const bytes = reportBytes(await pending(artifactRead!.call(workspaceId, target.evidence, options)), target.evidence);
        if (!await authorizeArtifact()) return;
        const envelope = readStrictPassiveRecord(JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(bytes)),
          ["schemaVersion", "taskId", "fingerprint", "approvalRevision", "step", "source", "profileId", "report"]);
        if (Object.keys(envelope).length !== 8 || envelope.schemaVersion !== "aisb-system-test-evidence-v1" || envelope.taskId !== target.testTaskId ||
            !isHeadlessHostIncarnationId(envelope.taskId) || typeof envelope.fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(envelope.fingerprint) ||
            !Number.isSafeInteger(envelope.approvalRevision) || (envelope.approvalRevision as number) < 1 || !Number.isSafeInteger(envelope.step) ||
            (envelope.step as number) < 1 || (envelope.step as number) > HEADLESS_MAX_BUILD_PLAN_STEPS || envelope.profileId !== HEADLESS_SYSTEM_TEST_PROFILE.id ||
            envelope.source !== manifests[0]!.digest) return;
        const report = readHeadlessSystemTestReportForManifest(envelope.report, manifests[0]!.digest); if (!report) return;
        contents = {...base, kind: "test", build, testTaskId: target.testTaskId, report, evidence: target.evidence, artifactIntegrity: "selected-evidence-verified"};
        if (!await authorizeArtifact()) return;
      } else if (target.kind === "release") contents = {...base, kind: "release", build, release: release!, artifactIntegrity: "not-checked"};
      else contents = {...base, kind: "build", build, artifactIntegrity: "not-checked"};
      if (!isDeepStrictEqual(build, await read(buildRead, workspaceId, buildId)) ||
          release && !isDeepStrictEqual(release, await read(releaseRead, workspaceId, release.releaseId)) ||
          !isDeepStrictEqual(firstSystem, await readSystem())) return;
      if (finalArtifactAccess && !await finalArtifactAccess()) return;
      if (new TextEncoder().encode(JSON.stringify(contents)).byteLength > SYSTEM_WINDOW_CONTENTS_MAX_BYTES || !await allowed() || !current()) return;
      freeze(contents); return contents;
    } catch {return undefined;}
  }
}
