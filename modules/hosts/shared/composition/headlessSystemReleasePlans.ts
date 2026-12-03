import {types, isDeepStrictEqual} from "node:util";
import {isOrganizationId} from "../../../contracts/organization";
import {headlessOriginalSystemReleaseDraft, headlessPreparedSystemReleaseForPlan,
  readHeadlessSystemReleasePlanRequest, readHeadlessSystemReleasePreparationRequest, readHeadlessPreparedSystemRelease,
  type HeadlessSystemReleasePlanRequest, type HeadlessSystemReleaseScope} from "../../../contracts/headless";
import type {HeadlessOperationScope} from "../../../application/ports/system-builder";
import type {HeadlessPlanReviewTarget} from "../../../application/ports/system-builder/headless-build-plan-review.port";
import type {HeadlessSystemLifecycleAuthority} from "../../../application/use-cases/system-builder/headless-system-lifecycle-inputs.use-case";
import type {PrepareHeadlessSystemReleaseUseCase} from "../../../application/use-cases/system-build/headless-system-release-preparation.use-case";
import {copyHeadlessAssetPlanningData as copy, captureHeadlessAssetPlanningMethod as capture,
  freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import type {SystemReleaseReviewOptions} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";

export type ResolveSystemReleasePreparation = (owner: StructuredDocumentStore, scope: HeadlessOperationScope,
  request: HeadlessSystemReleasePlanRequest, current: () => boolean) => Pick<PrepareHeadlessSystemReleaseUseCase, "execute">;
export type HeadlessSystemReleasePlanPolicy = (owner: StructuredDocumentStore, request: HeadlessSystemReleasePlanRequest,
  scope: HeadlessOperationScope, requiredScopes: readonly HeadlessSystemReleaseScope[]) => Promise<boolean>;

/** Trusted private configuration only. Capturing never invokes a factory or
 * establishes artifact/runtime readiness. Inherited or active flags deny. */
export function captureHeadlessSystemReleaseConfiguration(options: unknown) {
  try {
    if (!options || typeof options !== "object" || types.isProxy(options)) return;
    const flag = Object.getOwnPropertyDescriptor(options, "allowSystemReleases");
    if (!flag || !("value" in flag) || flag.value !== true) return;
    const getPreparation = capture<ResolveSystemReleasePreparation>(options, "getSystemReleasePreparation");
    return getPreparation ? Object.freeze({getPreparation}) : undefined;
  } catch {return undefined;}
}
function current(check: () => boolean): boolean {
  try {if (types.isProxy(check)) return false; const value: unknown = check();
    if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
    return value === true;
  } catch {return false;}
}
/** Reproduce the original no-effects proposal in the approval ledger's actual
 * owner. This validates intent only; no file verification/publication occurs. */
export function createOwnedSystemReleaseReviewValidation(policy: HeadlessSystemReleasePlanPolicy,
  preparation: ResolveSystemReleasePreparation, isCurrent: () => boolean): NonNullable<SystemReleaseReviewOptions["validate"]> {
  const authorize = capture<HeadlessSystemReleasePlanPolicy>({policy}, "policy"), getPreparation = capture<ResolveSystemReleasePreparation>({preparation}, "preparation");
  return async (partition, incomingTarget, incomingRequests, owner) => {
    let live = true, open = true;
    const active = () => live = live && open && current(isCurrent);
    try {
      const target = copy(incomingTarget) as HeadlessPlanReviewTarget, requests = copy(incomingRequests) as typeof incomingRequests;
      freeze(target); freeze(requests);
      if (!authorize || !getPreparation || !active() || owner.organizationId !== undefined || owner.runInOwnedTransaction !== undefined ||
          !isOrganizationId(target.scope.organizationId) || partition.organizationId !== target.scope.organizationId || requests.length !== 1 ||
          requests[0]?.operation !== "systems.approve-release") return false;
      const parsed = readHeadlessSystemReleasePlanRequest(requests[0], target.hostIncarnationId);
      if (!parsed.ok || parsed.request.input.workspaceId !== target.scope.workspaceId) return false;
      const original = parsed.request; freeze(original);
      const allowed = async () => {
        try {return active() && await authorize(owner, original, target.scope, original.input.requiredScopes) === true && active();} catch {return live = false;}
      };
      if (!await allowed()) return false;
      const {releaseId: _release, releaseDigest: _digest, artifactSetDigest: _artifacts, preparationDigest: _preparation, resources: _resources, ...input} =
        headlessOriginalSystemReleaseDraft(original).input;
      const selected = readHeadlessSystemReleasePreparationRequest({version: original.version, operation: "systems.prepare-release", input}, target.hostIncarnationId);
      if (!selected.ok) return false; freeze(selected.request);
      const selectedOwner = getPreparation(owner, target.scope, original, active);
      if (types.isPromise(selectedOwner)) void Promise.prototype.then.call(selectedOwner, undefined, () => {});
      const execute = capture<PrepareHeadlessSystemReleaseUseCase["execute"]>(selectedOwner, "execute"); if (!execute || !active()) return false;
      const authority: HeadlessSystemLifecycleAuthority = {hostIncarnationId: target.hostIncarnationId, clientId: target.scope.registeredClientId,
        context: {organizationId: target.scope.organizationId, principalId: target.scope.principalId, workspaceId: target.scope.workspaceId},
        isCurrent: active, stillAllowed: allowed}; freeze(authority);
      const raw = await execute(selected.request, authority); if (!active()) return false;
      const envelope = readStrictPassiveRecord(copy(raw), ["ok", "value", "code"]);
      if (envelope.ok !== true) return envelope.code === "headless.stale" ? "stale" : false;
      readStrictPassiveRecord(envelope, ["ok", "value"]);
      const actual = readHeadlessPreparedSystemRelease(envelope.value, selected.request); freeze(actual);
      if (!await allowed()) return false;
      if (!isDeepStrictEqual(actual, headlessPreparedSystemReleaseForPlan(original))) return "stale";
      return await allowed();
    } catch {return false;} finally {open = false;}
  };
}
