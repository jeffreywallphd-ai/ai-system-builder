import {types} from "node:util";
import {normalizeSystemBuildArtifactId, normalizeSystemBuildDigest} from "../../../contracts/system-build";
import {readStrictPassiveRecord, hasKnownPassiveCredential} from "../../../contracts/shared";
import {isOrganizationId, type OrganizationId} from "../../../contracts/organization";
import {isDesktopHeadlessClientId, readHeadlessSystemLifecycleInputsRequest, readHeadlessSystemLifecycleInputs,
  readHeadlessSystemResourceReference, HEADLESS_SYSTEM_LIFECYCLE_RESOURCE_LIMIT,
  type HeadlessSystemLifecycleInputs, type HeadlessSystemResourceReference, type HeadlessHostIncarnationId} from "../../../contracts/headless";
import {readSystemBuilderModelBinding, SYSTEM_BUILDER_MODEL_BINDING_FIELD_ID} from "../../../contracts/system-builder";
import type {AssetJsonValue} from "../../../contracts/asset";
import type {WorkspaceId} from "../../../contracts/workspace";
import type {WorkspaceAssetAccessPort} from "../../ports/asset/workspace-asset-access.port";
import type {SystemBuilderRepositoryPort} from "../../ports/system-builder";
import type {SystemBuildRepositoryPort} from "../../ports/system-build";
import type {PrepareGuidedSystemBuildUseCase} from "../system-build";
import {copyHeadlessAssetPlanningData as copy, captureHeadlessAssetPlanningMethod as method,
  freezeHeadlessAssetPlanningData as freeze} from "../asset/headless-asset-planning-data";

export interface HeadlessSystemLifecycleAuthority {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly clientId: string;
  readonly context: {readonly organizationId: OrganizationId; readonly principalId: string; readonly workspaceId: WorkspaceId};
  readonly isCurrent: () => boolean;
  readonly stillAllowed: () => Promise<boolean>;
}
type ResourceAccess = {authorize(workspaceId: WorkspaceId, resource: HeadlessSystemResourceReference): Promise<void>};
type Dependencies = {
  readonly organizationId: OrganizationId;
  readonly workspaceAccess: WorkspaceAssetAccessPort;
  readonly systems: Pick<SystemBuilderRepositoryPort, "readRecord" | "readRevision">;
  readonly builds?: Pick<SystemBuildRepositoryPort, "readBuild" | "readRelease">;
  /** Original guided reader with an already-ready, read-only resolver. Never
   * supply a lazy factory that installs/registers catalog or runtime state. */
  readonly preparation?: Pick<PrepareGuidedSystemBuildUseCase, "execute">;
  /** Original resource policy, not an agent-selected permission or fallback. */
  readonly resourceAccess?: ResourceAccess;
};
const forbidden = {ok: false, code: "headless.forbidden"} as const;
const unavailable = {ok: false, code: "headless.unavailable"} as const;
const notFound = {ok: false, code: "headless.not-found"} as const;
function fail(): never {throw new Error("System lifecycle metadata is unavailable.");}
function record(value: unknown, keys: readonly string[]) {
  if (types.isProxy(value)) fail(); return readStrictPassiveRecord(value, keys);
}
function array(value: unknown, maximum: number): unknown[] {
  if (!Array.isArray(value) || types.isProxy(value) || Object.getPrototypeOf(value) !== Array.prototype || value.length > maximum) fail();
  const keys = Reflect.ownKeys(value); if (keys.length !== value.length + 1) fail();
  const out: unknown[] = [];
  for (let index = 0; index < value.length; index++) {
    const entry = Object.getOwnPropertyDescriptor(value, String(index));
    if (!entry || !("value" in entry) || !entry.enumerable) fail(); out.push(entry.value);
  }
  return out;
}
const systemKeys = ["systemId", "targetWorkspaceId", "name", "description", "status", "revision", "currentRevisionId", "composition", "sourceCompositionPlanId",
  "systemDefinitionRef", "createdAt", "updatedAt", "createdBy", "updatedBy", "archivedAt"];
// Original template-created records can retain an internal description. Accept
// that known stored field without projecting its private text to the client.
const revisionKeys = ["revisionId", "systemId", "targetWorkspaceId", "revisionNumber", "description", "composition", "instances", "bindings", "structure", "placements", "validationIssues", "createdAt", "createdBy"];
const buildKeys = ["buildId", "targetWorkspaceId", "systemId", "systemRevisionId", "status", "revision", "lock", "lockDigest", "outputArtifacts", "evidenceArtifacts",
  "diagnostics", "assurance", "cancellationRequested", "createdAt", "startedAt", "completedAt", "requestedBy"];
const releaseKeys = ["releaseId", "targetWorkspaceId", "systemId", "systemRevisionId", "sourceBuildId", "lockDigest", "releaseDigest", "lock", "artifacts", "compatibility", "assurance", "approvedAt", "approvedBy", "createdAt"];
const lockKeys = ["schemaVersion", "systemId", "systemRevisionId", "systemRevisionDigest", "deploymentProfile", "hostApiVersion", "runtimeAbiVersion", "toolchainProfile",
  "policyCompilerVersion", "workflowCompilerVersion", "schemaCompilerVersion", "resolvedImplementations", "runtimeResourceBindings", "runtimeInteractionBindings", "runtimeFormActions"];

function designResources(instances: unknown[]): HeadlessSystemResourceReference[] {
  const result: HeadlessSystemResourceReference[] = [];
  const add = (value: unknown) => {if (result.length >= HEADLESS_SYSTEM_LIFECYCLE_RESOURCE_LIMIT) fail(); result.push(readHeadlessSystemResourceReference(copy(value)));};
  for (const value of instances) {
    const instance = record(value, ["instanceId", "definitionRef", "displayName", "lifecycleStatus", "reviewStatus", "selectedConfiguration", "bindingRefs",
      "parentCompositionRef", "resourceRefs", "stateSummary", "provenance", "metadata"]);
    if (instance.selectedConfiguration !== undefined) {
      if (!instance.selectedConfiguration || typeof instance.selectedConfiguration !== "object" || types.isProxy(instance.selectedConfiguration) || Array.isArray(instance.selectedConfiguration)) fail();
      const keys = Reflect.ownKeys(instance.selectedConfiguration); if (keys.some(key => typeof key !== "string")) fail();
      const configuration = record(instance.selectedConfiguration, keys as string[]), source = configuration[SYSTEM_BUILDER_MODEL_BINDING_FIELD_ID];
      if (source !== undefined) {
        const binding = readSystemBuilderModelBinding(copy(source) as AssetJsonValue); if (!binding) fail();
        add({instanceId: instance.instanceId, kind: "model-record", modelRecordId: binding.modelRecordId});
      }
    }
    if (instance.resourceRefs !== undefined) for (const source of array(instance.resourceRefs, HEADLESS_SYSTEM_LIFECYCLE_RESOURCE_LIMIT)) {
      const ref = record(source, ["kind", "id", "version", "label", "metadata"]);
      add({instanceId: instance.instanceId, kind: "asset-reference", reference: {kind: ref.kind, id: ref.id, ...(ref.version === undefined ? {} : {version: ref.version})}});
    }
  }
  return result;
}
function recordedLock(raw: unknown, systemId: unknown, revisionId: unknown, resources: readonly HeadlessSystemResourceReference[]) {
  const lock = record(raw, lockKeys);
  if (lock.schemaVersion !== "1.0" || lock.systemId !== systemId || lock.systemRevisionId !== revisionId) fail();
  if (lock.runtimeResourceBindings === undefined) return [...resources]; // Preserve explicitly unrecorded legacy model digests.
  const locked = array(lock.runtimeResourceBindings, HEADLESS_SYSTEM_LIFECYCLE_RESOURCE_LIMIT).map(value => {
    const row = record(value, ["instanceId", "bindingKind", "capabilityKind", "modelRecordId", "modelRevisionDigest"]);
    if (row.bindingKind !== "model-record" || row.capabilityKind !== "text-generation") fail();
    return readHeadlessSystemResourceReference(copy({instanceId: row.instanceId, kind: "model-record", modelRecordId: row.modelRecordId, modelRevisionDigest: row.modelRevisionDigest}));
  });
  const expected = resources.filter(value => value.kind === "model-record");
  if (locked.length !== expected.length || new Set(locked.map(value => value.instanceId)).size !== locked.length ||
      locked.some(value => value.kind !== "model-record" || !expected.some(original => original.kind === "model-record" && original.instanceId === value.instanceId && original.modelRecordId === value.modelRecordId))) fail();
  return [...resources.filter(value => value.kind !== "model-record"), ...locked];
}

/** Read original recorded metadata only. No artifact bytes, mutation, build,
 * release or runtime port is present. Host/tool activation is a separate task. */
export class ReadHeadlessSystemLifecycleInputsUseCase {
  constructor(private readonly dependencies: Dependencies) {}

  async execute(raw: unknown, authority: HeadlessSystemLifecycleAuthority) {
    let current = () => false;
    try {
      const caller = record(authority, ["hostIncarnationId", "clientId", "context", "isCurrent", "stillAllowed"]), context = caller.context;
      const actor = record(context, ["organizationId", "principalId", "workspaceId"]);
      if (!isOrganizationId(this.dependencies.organizationId) || actor.organizationId !== this.dependencies.organizationId || !isDesktopHeadlessClientId(caller.clientId) ||
          typeof actor.principalId !== "string" || !actor.principalId || actor.principalId !== actor.principalId.trim() || actor.principalId.length > 160 ||
          /[\u0000-\u001f\u007f]/.test(actor.principalId) || hasKnownPassiveCredential(actor.principalId)) return forbidden;
      const parsed = readHeadlessSystemLifecycleInputsRequest(copy(raw), caller.hostIncarnationId as HeadlessHostIncarnationId);
      if (!parsed.ok) return parsed;
      const request = parsed.request; freeze(request); const {workspaceId, selection} = request.input;
      if (actor.workspaceId !== workspaceId) return forbidden;
      const fence = method<HeadlessSystemLifecycleAuthority["isCurrent"]>(authority, "isCurrent"), policy = method<HeadlessSystemLifecycleAuthority["stillAllowed"]>(authority, "stillAllowed"),
        accessOwner = this.dependencies.workspaceAccess, systemOwner = this.dependencies.systems, buildOwner = this.dependencies.builds,
        prepareOwner = this.dependencies.preparation, resourceOwner = this.dependencies.resourceAccess;
      const access = method<WorkspaceAssetAccessPort["authorize"]>(accessOwner, "authorize"), readSystem = method<Dependencies["systems"]["readRecord"]>(systemOwner, "readRecord"),
        readRevision = method<Dependencies["systems"]["readRevision"]>(systemOwner, "readRevision"), readBuild = method<SystemBuildRepositoryPort["readBuild"]>(buildOwner, "readBuild"),
        readRelease = method<SystemBuildRepositoryPort["readRelease"]>(buildOwner, "readRelease"), prepare = method<PrepareGuidedSystemBuildUseCase["execute"]>(prepareOwner, "execute"),
        resourceAccess = method<ResourceAccess["authorize"]>(resourceOwner, "authorize");
      if (!fence || !policy || !access || !readSystem || !readRevision) return unavailable;
      const same = () => {
        const a = record(authority, ["hostIncarnationId", "clientId", "context", "isCurrent", "stillAllowed"]), who = record(context, ["organizationId", "principalId", "workspaceId"]);
        return a.context === context && a.hostIncarnationId === caller.hostIncarnationId && a.clientId === caller.clientId && a.isCurrent === caller.isCurrent &&
          a.stillAllowed === caller.stillAllowed && who.organizationId === actor.organizationId && who.principalId === actor.principalId && who.workspaceId === workspaceId;
      };
      current = () => {try {if (!same()) return false; const live: unknown = fence();
        if (types.isPromise(live)) void Promise.prototype.then.call(live, undefined, () => {}); return live === true && same();} catch {return false;}};
      const allowed = async () => {
        try {
          if (!current() || await policy() !== true || !current()) return false;
          await access(workspaceId, "headless.systems.lifecycle-inputs", "asset:read");
          return current() && await policy() === true && current();
        } catch {return false;}
      };
      if (!await allowed()) return forbidden;
      let selected: Record<string, unknown> | undefined;
      if (selection.kind === "build") {
        if (!readBuild) return unavailable;
        const value = await readBuild(workspaceId, selection.buildId); if (!await allowed()) return forbidden;
        if (!value) return notFound; selected = record(value, buildKeys);
        if (selected.targetWorkspaceId !== workspaceId || selected.buildId !== selection.buildId) return unavailable;
      } else if (selection.kind === "release") {
        if (!readRelease || !readBuild) return unavailable;
        const value = await readRelease(workspaceId, selection.releaseId); if (!await allowed()) return forbidden;
        if (!value) return notFound; selected = record(value, releaseKeys);
        if (selected.targetWorkspaceId !== workspaceId || selected.releaseId !== selection.releaseId) return unavailable;
      }
      const systemId = selected ? selected.systemId : (selection as Extract<typeof selection, {kind: "system" | "build-preparation"}>).systemId;
      const revisionId = selected ? selected.systemRevisionId : (selection as Extract<typeof selection, {kind: "system" | "build-preparation"}>).revisionId;
      const target = readHeadlessSystemLifecycleInputsRequest(copy({version: request.version, operation: request.operation,
        input: {...request.input, selection: {kind: "system", systemId, revisionId}}}), request.input.hostIncarnationId);
      if (!target.ok || target.request.input.selection.kind !== "system") return unavailable;
      const reference = target.request.input.selection;
      const systemRaw = await readSystem(workspaceId, reference.systemId); if (!await allowed()) return forbidden;
      const revisionRaw = await readRevision(workspaceId, reference.systemId, reference.revisionId); if (!await allowed()) return forbidden;
      if (!systemRaw || !revisionRaw) return selected ? unavailable : notFound;
      const system = record(systemRaw, systemKeys), revision = record(revisionRaw, revisionKeys);
      if (system.targetWorkspaceId !== workspaceId || system.systemId !== systemId || revision.targetWorkspaceId !== workspaceId ||
          revision.systemId !== systemId || revision.revisionId !== revisionId) return unavailable;
      const instances = array(revision.instances, 5000), bindingCount = array(revision.bindings, 10000).length;
      let resources = designResources(instances);
      if (selected?.lock !== undefined) resources = recordedLock(selected.lock, systemId, revisionId, resources);
      if (resources.length && !resourceAccess) return unavailable;
      for (const resource of resources) {freeze(resource); if (!await allowed()) return forbidden;
        try {await resourceAccess!(workspaceId, resource);} catch {return forbidden;}
        if (!await allowed()) return forbidden;}
      const base = {workspaceId, systemId, revisionId, effects: "none", executionReadiness: "not-checked", resources};
      let result: unknown;
      if (selection.kind === "system") result = {...base, kind: selection.kind, recordStatus: system.status, recordRevision: system.revision,
        revisionNumber: revision.revisionNumber, isCurrentRevision: system.currentRevisionId === revisionId, instanceCount: instances.length, bindingCount};
      else if (selection.kind === "build-preparation") {
        if (!prepare) return unavailable;
        const value = await prepare({workspaceId, systemId: reference.systemId, systemRevisionId: reference.revisionId}); if (!await allowed()) return forbidden;
        const envelope = record(value, ["ok", "value", "error"]);
        if (envelope.ok !== true) return unavailable;
        record(envelope, ["ok", "value"]);
        const prepared = record(envelope.value, ["systemId", "systemRevisionId", "systemName", "revisionNumber", "targetLabel", "status", "checks"]);
        if (prepared.systemId !== systemId || prepared.systemRevisionId !== revisionId || (prepared.status !== "ready" && prepared.status !== "blocked")) return unavailable;
        const checks = array(prepared.checks, 5).map(value => {const row = record(value, ["id", "label", "status", "message"]); return {id: row.id, status: row.status};});
        result = {...base, kind: selection.kind, ready: prepared.status === "ready", checks};
      } else if (selection.kind === "build") {
        // Original recorded descriptor only. This discloses no artifact bytes
        // and proves neither physical integrity nor test/runtime readiness.
        const outputs = array(selected!.outputArtifacts, 10000).map(item => record(item, ["artifactId", "kind", "digest", "mediaType", "sizeBytes"]));
        const manifests = outputs.filter(item => item.kind === "manifest");
        let manifestDigest: string | undefined;
        if (selected!.status === "succeeded" && selected!.cancellationRequested === false && selected!.lockDigest !== undefined && manifests.length === 1) {
          const manifest = manifests[0];
          if (typeof manifest.artifactId !== "string" || normalizeSystemBuildArtifactId(manifest.artifactId) !== manifest.artifactId ||
              typeof manifest.digest !== "string" || normalizeSystemBuildDigest(manifest.digest) !== manifest.digest ||
              manifest.mediaType !== "application/vnd.ai-system-builder.system-manifest+json" ||
              !Number.isSafeInteger(manifest.sizeBytes) || (manifest.sizeBytes as number) < 1 || (manifest.sizeBytes as number) > 256 * 1024) return unavailable;
          manifestDigest = manifest.digest;
        }
        result = {...base, kind: selection.kind, buildId: selection.buildId, buildStatus: selected!.status, buildRevision: selected!.revision,
          assurance: selected!.assurance, cancellationRequested: selected!.cancellationRequested, ...(selected!.lockDigest === undefined ? {} : {lockDigest: selected!.lockDigest}),
          ...(manifestDigest === undefined ? {} : {manifestDigest}), outputCount: outputs.length, evidenceCount: array(selected!.evidenceArtifacts, 10000).length};
      } else {
        if (selected!.lock === undefined) return unavailable;
        // Reconcile the immutable release with its original recorded source build.
        const sourceRequest = readHeadlessSystemLifecycleInputsRequest(copy({version: request.version, operation: request.operation,
          input: {...request.input, selection: {kind: "build", buildId: selected!.sourceBuildId}}}), request.input.hostIncarnationId);
        if (!sourceRequest.ok || sourceRequest.request.input.selection.kind !== "build") return unavailable;
        const sourceRaw = await readBuild!(workspaceId, sourceRequest.request.input.selection.buildId); if (!await allowed()) return forbidden;
        if (!sourceRaw) return unavailable; const source = record(sourceRaw, buildKeys);
        if (source.targetWorkspaceId !== workspaceId || source.systemId !== systemId || source.systemRevisionId !== revisionId ||
            source.buildId !== selected!.sourceBuildId || source.status !== "succeeded" || source.lockDigest !== selected!.lockDigest) return unavailable;
        result = {...base, kind: selection.kind, releaseId: selection.releaseId, sourceBuildId: selected!.sourceBuildId, lockDigest: selected!.lockDigest,
          releaseDigest: selected!.releaseDigest, assurance: selected!.assurance, artifactCount: array(selected!.artifacts, 10000).length};
      }
      const safe: HeadlessSystemLifecycleInputs = readHeadlessSystemLifecycleInputs(copy(result), request);
      if (!await allowed()) return forbidden; freeze(safe); return {ok: true, value: safe} as const;
    } catch {return current() ? unavailable : forbidden;}
  }
}
