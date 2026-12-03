import {types} from "node:util";
import {hasKnownPassiveCredential, readStrictPassiveRecord} from "../../../contracts/shared";
import {isOrganizationId, type OrganizationId} from "../../../contracts/organization";
import {HEADLESS_SYSTEM_BUILD_SCOPES, HEADLESS_SYSTEM_LIFECYCLE_RESOURCE_LIMIT, isDesktopHeadlessClientId,
  readHeadlessSystemBuildPreparationRequest, readHeadlessPreparedSystemBuild, readHeadlessSystemLifecycleInputs,
  readHeadlessSystemResourceReference, headlessSystemBuildResourceKey,
  type HeadlessSystemBuildScope, type HeadlessSystemResourceReference, type HeadlessSystemLifecycleInputsRequest} from "../../../contracts/headless";
import type {WorkspaceId} from "../../../contracts/workspace";
import type {WorkspaceAssetAccessPort} from "../../ports/asset/workspace-asset-access.port";
import type {ReadHeadlessSystemLifecycleInputsUseCase, HeadlessSystemLifecycleAuthority} from "../system-builder/headless-system-lifecycle-inputs.use-case";
import {copyHeadlessAssetPlanningData as copy, captureHeadlessAssetPlanningMethod as method,
  freezeHeadlessAssetPlanningData as freeze} from "../asset/headless-asset-planning-data";
import {captureHeadlessSystemBuildProfile} from "./headless-build-profile";
import type {GuidedSystemBuildProfile} from "./guided-system-build.use-cases";

export type HeadlessSystemBuildResourceObserver = (workspaceId: WorkspaceId, resource: HeadlessSystemResourceReference) => Promise<void>;
type Dependencies = {
  readonly organizationId: OrganizationId;
  readonly profile: GuidedSystemBuildProfile;
  readonly workspaceAccess: WorkspaceAssetAccessPort;
  /** Existing user rights, never caller-supplied scopes or a permission grant. */
  readonly buildAccess: {authorize(workspaceId: WorkspaceId, scopes: readonly HeadlessSystemBuildScope[]): Promise<boolean>};
  readonly resourceAccess: {authorize: HeadlessSystemBuildResourceObserver};
  /** Synchronous construction of original read-only lifecycle metadata owners. */
  readonly getInputs: (profile: GuidedSystemBuildProfile, observe: HeadlessSystemBuildResourceObserver) => Pick<ReadHeadlessSystemLifecycleInputsUseCase, "execute">;
  readonly digest: (value: string) => string;
};
const forbidden = {ok: false, code: "headless.forbidden"} as const, unavailable = {ok: false, code: "headless.unavailable"} as const;
const fail = (): never => {throw new Error("System build preparation is unavailable.");};
function record(value: unknown, keys: readonly string[]) {if (types.isProxy(value)) fail(); return readStrictPassiveRecord(value, keys);}
function discard(value: unknown) {if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});}
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => !item || typeof item !== "object" || Array.isArray(item) ? item
    : Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)));
}
/** Original metadata only. No mutation, build, artifact bytes or runtime ports.
 * Preparation grants no approval; execution must independently reproduce it. */
export class PrepareHeadlessSystemBuildUseCase {
  private readonly profile: GuidedSystemBuildProfile;
  constructor(private readonly dependencies: Dependencies) {this.profile = captureHeadlessSystemBuildProfile(dependencies);}

  async execute(raw: unknown, authority: HeadlessSystemLifecycleAuthority) {
    let live = true, open = true, current = () => false;
    try {
      const caller = record(authority, ["hostIncarnationId", "clientId", "context", "isCurrent", "stillAllowed"]), context = caller.context;
      const actor = record(context, ["organizationId", "principalId", "workspaceId"]), organizationId = this.dependencies.organizationId;
      if (!isOrganizationId(organizationId) || actor.organizationId !== organizationId || !isDesktopHeadlessClientId(caller.clientId) ||
          typeof actor.principalId !== "string" || !actor.principalId || actor.principalId !== actor.principalId.trim() || actor.principalId.length > 160 ||
          /[\u0000-\u001f\u007f]/.test(actor.principalId) || hasKnownPassiveCredential(actor.principalId)) return forbidden;
      const parsed = readHeadlessSystemBuildPreparationRequest(copy(raw), caller.hostIncarnationId as HeadlessSystemLifecycleAuthority["hostIncarnationId"]);
      if (!parsed.ok) return parsed;
      const request = parsed.request; freeze(request); const {workspaceId, systemId, baseRevisionId, baseRecordRevision} = request.input;
      if (actor.workspaceId !== workspaceId) return forbidden;
      const fence = method<HeadlessSystemLifecycleAuthority["isCurrent"]>(authority, "isCurrent"), policy = method<HeadlessSystemLifecycleAuthority["stillAllowed"]>(authority, "stillAllowed"),
        access = method<WorkspaceAssetAccessPort["authorize"]>(this.dependencies.workspaceAccess, "authorize"),
        buildAccess = method<Dependencies["buildAccess"]["authorize"]>(this.dependencies.buildAccess, "authorize"),
        resourceAccess = method<HeadlessSystemBuildResourceObserver>(this.dependencies.resourceAccess, "authorize"),
        getInputs = method<Dependencies["getInputs"]>(this.dependencies, "getInputs"), digest = method<Dependencies["digest"]>(this.dependencies, "digest");
      if (!fence || !policy || !access || !buildAccess || !resourceAccess || !getInputs || !digest) return unavailable;
      const same = () => {
        const a = record(authority, ["hostIncarnationId", "clientId", "context", "isCurrent", "stillAllowed"]), who = record(context, ["organizationId", "principalId", "workspaceId"]);
        return a.context === context && a.hostIncarnationId === caller.hostIncarnationId && a.clientId === caller.clientId && a.isCurrent === caller.isCurrent &&
          a.stillAllowed === caller.stillAllowed && who.organizationId === actor.organizationId && who.principalId === actor.principalId && who.workspaceId === workspaceId;
      };
      current = () => {try {if (!live || !open || !same()) return live = false; const result: unknown = fence(); discard(result);
        return live = result === true && same();} catch {return live = false;}};
      const scopes = new Set<HeadlessSystemBuildScope>(HEADLESS_SYSTEM_BUILD_SCOPES.filter(scope => scope !== "model:read"));
      const requiredScopes = () => HEADLESS_SYSTEM_BUILD_SCOPES.filter(scope => scopes.has(scope));
      const allowed = async () => {
        try {
          if (!current() || await policy() !== true || !current()) return live = false;
          await access(workspaceId, "headless.systems.prepare-build", "asset:read"); if (!current()) return false;
          await access(workspaceId, "headless.systems.prepare-build", "asset:write"); if (!current()) return false;
          const required = requiredScopes(); freeze(required);
          return live = await buildAccess(workspaceId, required) === true && current() && await policy() === true && current();
        } catch {return live = false;}
      };
      if (!await allowed()) return forbidden;
      const observed = new Map<string, HeadlessSystemResourceReference>(), reserved = new Set<string>();
      let resourceFailure: typeof forbidden | typeof unavailable | undefined, pending = 0;
      const observe: HeadlessSystemBuildResourceObserver = async (workspace, rawResource) => {
        pending++;
        try {
          if (workspace !== workspaceId || !current()) {resourceFailure ??= forbidden; fail();}
          const resource = readHeadlessSystemResourceReference(copy(rawResource)); freeze(resource); const key = headlessSystemBuildResourceKey(resource);
          if (!reserved.has(key) && reserved.size >= HEADLESS_SYSTEM_LIFECYCLE_RESOURCE_LIMIT) {resourceFailure ??= unavailable; fail();}
          reserved.add(key); if (resource.kind === "model-record") scopes.add("model:read");
          if (!await allowed()) {resourceFailure ??= forbidden; fail();}
          try {await resourceAccess(workspaceId, resource);} catch {resourceFailure ??= forbidden; fail();}
          if (!await allowed()) {resourceFailure ??= forbidden; fail();} observed.set(key, resource);
        } catch (error) {resourceFailure ??= unavailable; throw error;} finally {pending--;}
      };
      const owner = getInputs(this.profile, observe); discard(owner);
      const execute = method<ReadHeadlessSystemLifecycleInputsUseCase["execute"]>(owner, "execute"); if (!execute) return unavailable;
      const childAuthority: HeadlessSystemLifecycleAuthority = {hostIncarnationId: request.input.hostIncarnationId, clientId: caller.clientId as string,
        context: {organizationId, principalId: actor.principalId, workspaceId}, isCurrent: current, stillAllowed: allowed}; freeze(childAuthority);
      const read = async (kind: "system" | "build-preparation") => {
        if (!await allowed()) fail();
        const query: HeadlessSystemLifecycleInputsRequest = {version: request.version, operation: "systems.lifecycle-inputs",
          input: {hostIncarnationId: request.input.hostIncarnationId, workspaceId, selection: {kind, systemId, revisionId: baseRevisionId}}}; freeze(query);
        const original = await execute(query, childAuthority);
        if (!current()) fail();
        // Detach the complete original private result before another policy await.
        const envelope = record(original, ["ok", "value", "code"]);
        if (envelope.ok !== true) fail(); record(envelope, ["ok", "value"]);
        const value = readHeadlessSystemLifecycleInputs(copy(envelope.value), query); freeze(value);
        if (!await allowed() || resourceFailure || pending || value.resources.some(resource => !observed.has(headlessSystemBuildResourceKey(resource)))) fail();
        return value;
      };
      const system = await read("system"); if (system.kind !== "system") return unavailable;
      if (system.recordRevision !== baseRecordRevision || !system.isCurrentRevision) return {ok: false, code: "headless.stale"} as const;
      if (system.recordStatus === "archived") return {ok: false, code: "headless.not-ready"} as const;
      const prepared = await read("build-preparation"); if (prepared.kind !== "build-preparation") return unavailable;
      if (!prepared.ready) return {ok: false, code: "headless.not-ready"} as const;
      if (canonical(prepared.resources) !== canonical(system.resources)) return {ok: false, code: "headless.stale"} as const;
      const final = await read("system");
      if (canonical(final) !== canonical(system)) return {ok: false, code: "headless.stale"} as const;
      // Recheck every observed dependency, not only references in the final reply.
      for (const resource of observed.values()) {await resourceAccess(workspaceId, resource); if (!await allowed()) return forbidden;}
      const hash = (value: unknown) => {
        const result: unknown = digest(canonical(value)); discard(result);
        if (typeof result !== "string" || !/^[a-f0-9]{64}$/.test(result)) fail(); return result as string;
      };
      const profileDigest = hash(this.profile);
      const preparationDigest = hash({target: request.input, system, preparation: prepared, profileDigest, requiredScopes: requiredScopes()});
      const result = readHeadlessPreparedSystemBuild(copy({workspaceId, effects: "none", approval: "required", executionReadiness: "not-checked",
        profile: {id: this.profile.id, label: this.profile.label, deploymentProfile: this.profile.deploymentProfile},
        proposal: {request: {version: request.version, operation: "systems.request-build", input: {...request.input, profileDigest, preparationDigest, resources: system.resources}},
          sourceFingerprint: `sha256:${preparationDigest}`}, requiredScopes: requiredScopes(),
        summary: {instanceCount: system.instanceCount, bindingCount: system.bindingCount, resourceCount: system.resources.length, revisionNumber: system.revisionNumber}}), request);
      if (!await allowed() || resourceFailure || pending) return forbidden;
      freeze(result); return {ok: true, value: result} as const;
    } catch {return !current() ? forbidden : unavailable;} finally {open = false;}
  }
}
