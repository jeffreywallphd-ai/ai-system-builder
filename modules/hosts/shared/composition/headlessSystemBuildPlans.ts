import {isDeepStrictEqual, types} from "node:util";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import type {SystemBuildReviewOptions} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import type {HeadlessOperationScope} from "../../../application/ports/system-builder";
import {captureHeadlessSystemBuildProfile} from "../../../application/use-cases/system-build/headless-build-profile";
import type {GuidedSystemBuildProfile} from "../../../application/use-cases/system-build";
import {copyHeadlessAssetPlanningData as copy, captureHeadlessAssetPlanningMethod as capture,
  freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {isOrganizationId} from "../../../contracts/organization";
import {HEADLESS_SYSTEM_BUILD_SCOPES, headlessOriginalSystemBuildDraft, headlessPreparedSystemBuildForPlan,
  headlessSystemBuildResourceKey, readHeadlessSystemResourceReference, readHeadlessSystemBuildPlanRequest,
  readHeadlessPreparedSystemBuild, type HeadlessSystemBuildPlanRequest, type HeadlessPreparedSystemBuild,
  type HeadlessSystemResourceReference} from "../../../contracts/headless";
import {isHeadlessReadCurrent} from "./headlessReadCurrent";
import {composeHeadlessSystemBuildPreparation} from "./headlessSystemBuildPreparation";

export interface OwnedHeadlessSystemBuildPlans {
  prepare(owner: StructuredDocumentStore, request: HeadlessSystemBuildPlanRequest, scope: HeadlessOperationScope,
    isCurrent: () => boolean): Promise<HeadlessPreparedSystemBuild | undefined>;
}
export type HeadlessSystemBuildPlanPolicy = (owner: StructuredDocumentStore, request: HeadlessSystemBuildPlanRequest,
  scope: HeadlessOperationScope) => Promise<boolean>;

export interface HeadlessSystemBuildConfigurationOptions {
  readonly allowSystemBuilds?: boolean;
  readonly systemBuildProfile?: GuidedSystemBuildProfile;
  readonly systemBuildDefinitionScope?: "organization" | "platform";
}
/** Only the trusted app's own explicit values activate build support. */
export function captureHeadlessSystemBuildConfiguration(options: unknown) {
  try {
    if (!options || typeof options !== "object" || types.isProxy(options)) return;
    const own = (key: string) => {const d = Object.getOwnPropertyDescriptor(options, key); return d && "value" in d ? d.value : undefined;};
    if (own("allowSystemBuilds") !== true) return;
    const definitionScope: unknown = own("systemBuildDefinitionScope");
    if (definitionScope !== "organization" && definitionScope !== "platform") return;
    const profile = captureHeadlessSystemBuildProfile({profile: own("systemBuildProfile")});
    return Object.freeze({profile, definitionScope});
  } catch {return undefined;}
}

/** Original metadata only, through the ledger's actual root transaction owner.
 * Definition placement and full profile are trusted configuration, never a
 * proposal's descriptive profile. There are no build/installer/runtime ports. */
export function composeOwnedHeadlessSystemBuildPlans(rootDirectory: string, configuredProfile: GuidedSystemBuildProfile,
  definitionScope: "organization" | "platform", policy: HeadlessSystemBuildPlanPolicy): OwnedHeadlessSystemBuildPlans {
  const profile = captureHeadlessSystemBuildProfile({profile: configuredProfile});
  if (definitionScope !== "organization" && definitionScope !== "platform") throw Error("System build definition placement is unavailable.");
  const authorize = capture<HeadlessSystemBuildPlanPolicy>({policy}, "policy");
  if (!authorize) throw Error("System build approval policy is unavailable.");
  return Object.freeze<OwnedHeadlessSystemBuildPlans>({async prepare(owner, incoming, incomingScope, isCurrent) {
    let live = true;
    const current = () => live = live && isHeadlessReadCurrent(isCurrent);
    try {
      const scope = copy(incomingScope) as typeof incomingScope, originalRequest = copy(incoming) as typeof incoming;
      const parsed = readHeadlessSystemBuildPlanRequest(originalRequest, originalRequest.input.hostIncarnationId);
      if (!parsed.ok || owner.organizationId !== undefined || owner.runInOwnedTransaction !== undefined ||
          !isOrganizationId(scope.organizationId) || scope.workspaceId !== parsed.request.input.workspaceId || !current()) return;
      const request = parsed.request; freeze(scope); freeze(request);
      const references = new Set(request.input.resources.map(headlessSystemBuildResourceKey));
      const allowed = async (resource?: HeadlessSystemResourceReference) => {
        if (!current() || resource && !references.has(headlessSystemBuildResourceKey(resource)) ||
            await authorize(owner, request, scope) !== true || !current()) return live = false;
        return true;
      };
      if (!await allowed()) return;
      const partition = owner.forOrganization(scope.organizationId);
      if (partition.organizationId !== scope.organizationId) return;
      const service = composeHeadlessSystemBuildPreparation({documents: partition,
        definitionDocuments: definitionScope === "platform" ? owner : partition, rootDirectory, profile,
        workspaceAccess: {async authorize(workspaceId) {
          if (workspaceId !== scope.workspaceId || !await allowed()) throw Error("System build approval ended.");
        }}, buildAccess: {async authorize(workspaceId, incomingScopes) {
          const scopes = copy(incomingScopes);
          return workspaceId === scope.workspaceId && Array.isArray(scopes) &&
            JSON.stringify(scopes) === JSON.stringify(HEADLESS_SYSTEM_BUILD_SCOPES.filter(scope => scope !== "model:read" || scopes.includes(scope))) &&
            scopes.every(scope => request.input.requiredScopes.some(required => required === scope)) && await allowed();
        }}, resourceAccess: {async authorize(workspaceId, incomingResource) {
          const resource = readHeadlessSystemResourceReference(copy(incomingResource));
          if (workspaceId !== scope.workspaceId || !await allowed(resource)) throw Error("System build resource approval ended.");
        }}});
      const {profileDigest: _p, preparationDigest: _d, resources: _r, ...input} = headlessOriginalSystemBuildDraft(request).input;
      const expected = {version: request.version, operation: "systems.prepare-build" as const, input};
      const prepared = await service.execute(expected, {hostIncarnationId: input.hostIncarnationId, clientId: scope.registeredClientId,
        context: {organizationId: scope.organizationId, principalId: scope.principalId, workspaceId: scope.workspaceId}, isCurrent: current, stillAllowed: allowed});
      if (!current() || !prepared.ok) return;
      const value = readHeadlessPreparedSystemBuild(copy(prepared.value), expected); freeze(value);
      return await allowed() && current() ? value : undefined;
    } catch {return undefined;}
  }});
}

/** Validate only new proposals in the original ledger transaction. A stored
 * approval still needs current policy and a separately qualified execution owner. */
export function createOwnedSystemBuildReviewValidation(plans: OwnedHeadlessSystemBuildPlans,
  isCurrent: () => boolean): NonNullable<SystemBuildReviewOptions["validate"]> {
  const prepare = capture<OwnedHeadlessSystemBuildPlans["prepare"]>(plans, "prepare");
  return async (partition, incomingTarget, incomingRequests, owner) => {
    try {
      const target = copy(incomingTarget) as typeof incomingTarget, requests = copy(incomingRequests) as typeof incomingRequests;
      freeze(target); freeze(requests);
      if (!prepare || owner.organizationId !== undefined || owner.runInOwnedTransaction !== undefined ||
          partition.organizationId !== target.scope.organizationId || !isHeadlessReadCurrent(isCurrent)) return false;
      for (const request of requests) {
        if (request.operation !== "systems.request-build") continue;
        const parsed = readHeadlessSystemBuildPlanRequest(request, target.hostIncarnationId); if (!parsed.ok) return false;
        const original = await prepare(owner, parsed.request, target.scope, isCurrent);
        if (!isHeadlessReadCurrent(isCurrent)) return false;
        if (!original || !isDeepStrictEqual(copy(original), headlessPreparedSystemBuildForPlan(parsed.request))) return "stale";
      }
      return isHeadlessReadCurrent(isCurrent);
    } catch {return false;}
  };
}
