import {createHash} from "node:crypto";
import {types, isDeepStrictEqual} from "node:util";
import type {SystemBuildArtifactPort, SystemBuildRepositoryPort, SystemBuildImplementationResolverPort} from "../../../application/ports/system-build";
import {canonicalizeSystemBuildValue} from "../../../application/services/system-build";
import {captureHeadlessAssetPlanningMethod as capture, copyHeadlessAssetPlanningData as copy,
  freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {normalizeSystemBuildId, normalizeSystemBuildDigest, type SystemBuildRecord, type SystemBuildLockManifest} from "../../../contracts/system-build";
import {normalizeSystemBuilderSystemId, normalizeSystemBuilderRevisionId} from "../../../contracts/system-builder";
import {isWorkspaceId} from "../../../contracts/workspace";
import {normalizeAssetImplementationFacet, normalizeAssetImplementationFacetId} from "../../../contracts/asset-implementation";
import type {AssetReference} from "../../../contracts/asset";
import {DEFAULT_TRUSTED_ASSET_IMPLEMENTATION_SEEDS} from "./composeAssetImplementationKernel";
import {composeHeadlessSystemReferenceChecks, type SystemReferenceCheckReport} from "./headlessSystemReferenceChecks";
import type {EphemeralSystemDataTestLimits} from "../../../adapters/persistence/system-data/createEphemeralSystemDataTestAllocation";

const invalid = () => Error("Built System checks are unavailable.");
const hash = (value: string | Uint8Array) => "sha256:" + createHash("sha256").update(value).digest("hex");
const referenceIdentity = (value: AssetReference) => JSON.stringify([value.kind, value.id, value.version]);
const typedArray = Object.getPrototypeOf(Uint8Array.prototype), byteLength = Object.getOwnPropertyDescriptor(typedArray, "byteLength")!.get!,
  backingBuffer = Object.getOwnPropertyDescriptor(typedArray, "buffer")!.get!;
function target(raw: unknown) {
  const row = readStrictPassiveRecord(copy(raw), ["workspaceId", "systemId", "revisionId", "buildId", "lockDigest", "manifestDigest", "entityType"]);
  if (!isWorkspaceId(row.workspaceId) || typeof row.entityType !== "string" || !/^[A-Za-z][A-Za-z0-9._:-]{0,79}$/.test(row.entityType) || row.entityType.includes("..")) throw invalid();
  const parse = <T extends string>(key: string, normalize: (value: string) => T) => {
    if (typeof row[key] !== "string") throw invalid();
    const value = normalize(row[key] as string); if (value !== row[key]) throw invalid(); return value;
  };
  return Object.freeze({workspaceId: row.workspaceId, systemId: parse("systemId", normalizeSystemBuilderSystemId),
    revisionId: parse("revisionId", normalizeSystemBuilderRevisionId), buildId: parse("buildId", normalizeSystemBuildId),
    lockDigest: parse("lockDigest", normalizeSystemBuildDigest), manifestDigest: parse("manifestDigest", normalizeSystemBuildDigest), entityType: row.entityType});
}
type Target = ReturnType<typeof target>;
type SourceStage = "target" | "build" | "implementation-before" | "artifact" | "manifest" | "reference-checks" | "build-recheck" | "implementation-after";
export type BuiltSystemReferenceProgress = (phase: "checking-source" | "running-cases", completedCases: number) => Promise<void>;
export type BuiltSystemReferenceCheckResult = {readonly kind: "unavailable"; readonly stage: SourceStage; readonly observedReport?: SystemReferenceCheckReport} |
  {readonly kind: "cancelled"; readonly observedReport?: SystemReferenceCheckReport} | {readonly kind: "busy"} |
  {readonly kind: "checked"; readonly target: Target; readonly report: SystemReferenceCheckReport};

/** Private source binding, not public approval or an executable facet runner.
 * All effects remain the already-qualified fixed test Maps. Callers must supply
 * current original read authority and independent accepted-backend custody. */
export function composeHeadlessSystemReferenceBuild(options: {
  readonly repository: Pick<SystemBuildRepositoryPort, "readBuild">;
  readonly artifacts: Pick<SystemBuildArtifactPort, "readVerified">;
  readonly resolver: Pick<SystemBuildImplementationResolverPort, "resolve">;
  readonly limits: EphemeralSystemDataTestLimits; readonly maxDurationMs: number;
}) {
  if (types.isProxy(options)) throw invalid();
  const raw = readStrictPassiveRecord(options, ["repository", "artifacts", "resolver", "limits", "maxDurationMs"]),
    readBuild = capture<SystemBuildRepositoryPort["readBuild"]>(raw.repository, "readBuild"),
    readVerified = capture<SystemBuildArtifactPort["readVerified"]>(raw.artifacts, "readVerified"),
    resolve = capture<SystemBuildImplementationResolverPort["resolve"]>(raw.resolver, "resolve");
  if (!readBuild || !readVerified || !resolve) throw invalid();
  const originalRead = readBuild, originalArtifact = readVerified, originalResolve = resolve,
    checks = composeHeadlessSystemReferenceChecks({limits: raw.limits as EphemeralSystemDataTestLimits, maxDurationMs: raw.maxDurationMs as number});
  const seeds = new Map(DEFAULT_TRUSTED_ASSET_IMPLEMENTATION_SEEDS.map(original => {
    const seed = copy(original) as typeof original; freeze(seed);
    return [referenceIdentity(seed.definitionRef), seed] as const;
  }));
  function built(incoming: unknown, expected: Target) {
    if (types.isProxy(incoming)) throw invalid();
    const row = readStrictPassiveRecord(incoming, ["buildId", "targetWorkspaceId", "systemId", "systemRevisionId", "status", "revision", "lock", "lockDigest",
      "outputArtifacts", "evidenceArtifacts", "diagnostics", "assurance", "cancellationRequested", "createdAt", "startedAt", "completedAt", "requestedBy"]);
    if (row.buildId !== expected.buildId || row.targetWorkspaceId !== expected.workspaceId || row.systemId !== expected.systemId ||
        row.systemRevisionId !== expected.revisionId || row.status !== "succeeded" || row.cancellationRequested !== false ||
        !Number.isSafeInteger(row.revision) || (row.revision as number) < 1 || row.lockDigest !== expected.lockDigest) throw invalid();
    const lock = copy(row.lock) as SystemBuildLockManifest, artifacts = copy(row.outputArtifacts) as SystemBuildRecord["outputArtifacts"];
    if (!lock || lock.schemaVersion !== "1.0" || lock.systemId !== expected.systemId || lock.systemRevisionId !== expected.revisionId ||
        hash(canonicalizeSystemBuildValue(lock)) !== expected.lockDigest || !Array.isArray(lock.resolvedImplementations) ||
        !lock.resolvedImplementations.length || lock.resolvedImplementations.length > 512 ||
        lock.runtimeResourceBindings !== undefined && (!Array.isArray(lock.runtimeResourceBindings) || lock.runtimeResourceBindings.length !== 0) ||
        lock.runtimeInteractionBindings !== undefined && (!Array.isArray(lock.runtimeInteractionBindings) || lock.runtimeInteractionBindings.length !== 0) ||
        !Array.isArray(artifacts) || artifacts.length > 64) throw invalid();
    const manifests = artifacts.filter(item => item.kind === "manifest"), manifest = manifests[0];
    if (manifests.length !== 1 || manifest.digest !== expected.manifestDigest ||
        manifest.mediaType !== "application/vnd.ai-system-builder.system-manifest+json" || !Number.isSafeInteger(manifest.sizeBytes) ||
        manifest.sizeBytes < 1 || manifest.sizeBytes > 256 * 1024) throw invalid();
    const seen = new Set<string>();
    for (const implementation of lock.resolvedImplementations) {
      const ref = implementation.definitionRef, seed = seeds.get(referenceIdentity(ref));
      if (!seed || seen.has(implementation.instanceId) || implementation.trustLevel !== "system-trusted" || implementation.releaseId !== seed.releaseId ||
          implementation.releaseVersion !== seed.version || implementation.packageDigest !== seed.packageDigest ||
          !isDeepStrictEqual(implementation.facets, [normalizeAssetImplementationFacet({facetId: normalizeAssetImplementationFacetId(`facet.${seed.releaseId}.${seed.facetKind}`), kind: seed.facetKind,
            runtimeKind: seed.runtimeKind, entryKey: seed.entryKey, requiredCapabilities: [],
            compatibility: {definitionVersion: seed.version, hostApiRange: ">=1.0.0 <2.0.0", deploymentProfiles: seed.deploymentProfiles}})])) throw invalid();
      seen.add(implementation.instanceId);
    }
    const selected = {revision: row.revision as number, lock, manifest}; freeze(selected); return selected;
  }
  let active = false;
  return Object.freeze({async run(incoming: unknown, isCurrent: () => boolean, onProgress?: BuiltSystemReferenceProgress): Promise<BuiltSystemReferenceCheckResult> {
    if (active) return Object.freeze({kind: "busy"}); active = true;
    let live = true, stage: SourceStage = "target", observedReport: SystemReferenceCheckReport | undefined;
    const notify = capture<BuiltSystemReferenceProgress>({onProgress}, "onProgress");
    function current() {
      try {
        if (!live || typeof isCurrent !== "function" || types.isProxy(isCurrent)) return live = false;
        const value: unknown = isCurrent(); if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
        return live = value === true;
      } catch {return live = false;}
    }
    function guard() {if (!current()) throw invalid();}
    try {
      guard(); if (onProgress !== undefined && !notify) throw invalid();
      const expected = target(incoming); guard();
      if (notify) await notify("checking-source", 0); guard();
      stage = "build"; const selected = built(await originalRead(expected.workspaceId, expected.buildId), expected); guard();
      async function implementationsCurrent() {
        for (const implementation of selected.lock.resolvedImplementations) {
          guard();
          const result = copy(await originalResolve({workspaceId: expected.workspaceId, definitionRef: implementation.definitionRef,
            lockedReleaseId: implementation.releaseId as Parameters<typeof originalResolve>[0]["lockedReleaseId"],
            requiredFacets: implementation.facets.map(facet => facet.kind), deploymentProfile: selected.lock.deploymentProfile,
            availableCapabilities: [], permittedTrustLevels: ["system-trusted"], hostApiVersion: selected.lock.hostApiVersion,
            ...(selected.lock.runtimeAbiVersion ? {runtimeAbiVersion: selected.lock.runtimeAbiVersion} : {})})) as Awaited<ReturnType<typeof originalResolve>>;
          guard();
          if (result.status !== "ready" || !result.selectedRelease || result.selectedRelease.revoked !== false ||
              result.selectedRelease.status !== "published" || referenceIdentity(result.selectedRelease.definitionRef) !== referenceIdentity(implementation.definitionRef) ||
              result.selectedRelease.releaseId !== implementation.releaseId || result.selectedRelease.version !== implementation.releaseVersion ||
              result.selectedRelease.packageDigest !== implementation.packageDigest || result.selectedRelease.trustLevel !== "system-trusted" ||
              !isDeepStrictEqual(result.definitionRef, implementation.definitionRef) || !isDeepStrictEqual(result.selectedFacets, implementation.facets)) throw invalid();
        }
      }
      stage = "implementation-before"; await implementationsCurrent(); guard();
      stage = "artifact"; const bytes: unknown = await originalArtifact(expected.workspaceId, selected.manifest); guard();
      if (!types.isUint8Array(bytes) || types.isSharedArrayBuffer(backingBuffer.call(bytes)) ||
          byteLength.call(bytes) !== selected.manifest.sizeBytes || hash(bytes) !== expected.manifestDigest) throw invalid();
      stage = "manifest"; const serializedManifest = new TextDecoder("utf-8", {fatal: true}).decode(bytes), document = JSON.parse(serializedManifest);
      if (hash(serializedManifest) !== expected.manifestDigest || !document || document.systemId !== expected.systemId || document.systemRevisionId !== expected.revisionId ||
          !isDeepStrictEqual(document.lock, selected.lock) || !Array.isArray(document.instances) || document.instances.length !== selected.lock.resolvedImplementations.length ||
          new Set(document.instances.map((item: {instanceId: string}) => item.instanceId)).size !== document.instances.length) throw invalid();
      for (const item of document.instances) {
        const implementation = selected.lock.resolvedImplementations.find(value => value.instanceId === item.instanceId);
        if (!implementation || !isDeepStrictEqual(item.definitionRef, implementation.definitionRef)) throw invalid();
      }
      guard();
      stage = "reference-checks"; if (notify) await notify("running-cases", 0); guard();
      const report = await checks.run({workspaceId: expected.workspaceId, entityType: expected.entityType, serializedManifest}, current,
        notify ? completed => notify("running-cases", completed) : undefined); observedReport = report; guard();
      stage = "build-recheck"; const after = built(await originalRead(expected.workspaceId, expected.buildId), expected); guard();
      if (!isDeepStrictEqual(after, selected)) throw invalid();
      stage = "implementation-after"; await implementationsCurrent(); guard();
      const result = {kind: "checked" as const, target: expected, report}; freeze(result); return result;
    } catch {return current() ? Object.freeze({kind: "unavailable", stage, ...(observedReport ? {observedReport} : {})}) :
      Object.freeze({kind: "cancelled", ...(observedReport ? {observedReport} : {})});}
    finally {active = false;}
  }});
}
