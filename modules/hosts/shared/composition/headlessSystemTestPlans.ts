import {createHash} from "node:crypto";
import {types} from "node:util";
import type {ResolveSystemTestBuild} from "./headlessSystemTestExecution";
import {hasStructuredSystemTestOutcome} from "../../../adapters/persistence/system-builder/createStructuredHeadlessSystemTestTaskStore";
import type {OwnedSystemTestPlanSteps} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {createStructuredSystemBuildRepository} from "../../../adapters/persistence/system-build/createStructuredSystemBuildRepository";
import type {SystemTestReviewOptions} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import type {HeadlessOperationScope} from "../../../application/ports/system-builder";
import {captureHeadlessAssetPlanningMethod as capture, copyHeadlessAssetPlanningData as copy,
  freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {HEADLESS_SYSTEM_TEST_PROFILE, readHeadlessSystemTestPlanRequest, type HeadlessSystemTestPlanRequest} from "../../../contracts/headless";
import {isOrganizationId} from "../../../contracts/organization";
import {canonicalizeSystemBuildValue} from "../../../application/services/system-build";
import {isHeadlessReadCurrent} from "./headlessReadCurrent";

export type HeadlessSystemTestPlanPolicy = (owner: StructuredDocumentStore, request: HeadlessSystemTestPlanRequest,
  scope: HeadlessOperationScope, scopes: typeof HEADLESS_SYSTEM_TEST_PROFILE.requiredScopes) => Promise<boolean>;

/** Trusted Root configuration only. Capturing a factory never calls it or
 * establishes runtime readiness. Active/inherited flags do not enable tests. */
export function captureHeadlessSystemTestConfiguration(options: unknown) {
  try {
    if (!options || typeof options !== "object" || types.isProxy(options)) return;
    const flag = Object.getOwnPropertyDescriptor(options, "allowSystemTests");
    if (!flag || !("value" in flag) || flag.value !== true) return;
    const getBuild = capture<ResolveSystemTestBuild>(options, "getSystemTestBuild");
    return getBuild ? Object.freeze({getBuild}) : undefined;
  } catch {return undefined;}
}

/** Fixed original terminal metadata for ordering, never test quality or a
 * release permission. Use only after original approval/current-policy selection. */
export const ORIGINAL_SYSTEM_TEST_PLAN_STEPS: OwnedSystemTestPlanSteps = Object.freeze<OwnedSystemTestPlanSteps>({
  async readOutcome(owner, target, request, step, approvalRevision, check) {
    return isHeadlessReadCurrent(check) && await hasStructuredSystemTestOutcome(owner, {target, request, step, approvalRevision}) && isHeadlessReadCurrent(check);
  },
});

/** Original build metadata only, in the approval ledger's actual transaction.
 * This does not read artifact bytes, resolve implementations, initialize a
 * feature, create a task or claim execution readiness. The later execution owner
 * must independently validate those facts under current authority. */
export function createOwnedSystemTestReviewValidation(policy: HeadlessSystemTestPlanPolicy,
  isCurrent: () => boolean): NonNullable<SystemTestReviewOptions["validate"]> {
  const authorize = capture<HeadlessSystemTestPlanPolicy>({policy}, "policy");
  return async (partition, incomingTarget, incomingRequests, owner) => {
    let live = true;
    const current = () => live = live && isHeadlessReadCurrent(isCurrent);
    try {
      const target = copy(incomingTarget) as typeof incomingTarget, requests = copy(incomingRequests) as typeof incomingRequests;
      freeze(target); freeze(requests);
      if (!authorize || !current() || owner.organizationId !== undefined || owner.runInOwnedTransaction !== undefined ||
          !isOrganizationId(target.scope.organizationId) || partition.organizationId !== target.scope.organizationId) return false;
      // Capture original methods before a policy callback or storage wait.
      const forOrganization = capture<StructuredDocumentStore["forOrganization"]>(owner, "forOrganization");
      if (!forOrganization) return false;
      const documents = forOrganization(target.scope.organizationId);
      if (documents.organizationId !== target.scope.organizationId) return false;
      const repository = createStructuredSystemBuildRepository(documents), readBuild = capture<typeof repository.readBuild>(repository, "readBuild");
      if (!readBuild) return false;
      for (const request of requests) {
        if (request.operation !== "systems.test-build") continue;
        const parsed = readHeadlessSystemTestPlanRequest(request, target.hostIncarnationId);
        if (!parsed.ok || parsed.request.input.workspaceId !== target.scope.workspaceId || !current()) return false;
        const original = parsed.request; freeze(original);
        if (await authorize(owner, original, target.scope, HEADLESS_SYSTEM_TEST_PROFILE.requiredScopes) !== true || !current()) return false;
        const build = copy(await readBuild(original.input.workspaceId, original.input.buildId)) as Awaited<ReturnType<typeof readBuild>>;
        if (!current()) return false;
        const expected = original.input;
        if (!build || build.status !== "succeeded" || build.cancellationRequested !== false || build.buildId !== expected.buildId ||
            build.targetWorkspaceId !== expected.workspaceId || build.systemId !== expected.systemId || build.systemRevisionId !== expected.revisionId ||
            build.lockDigest !== expected.lockDigest || !build.lock || build.lock.schemaVersion !== "1.0" || build.lock.systemId !== expected.systemId ||
            build.lock.systemRevisionId !== expected.revisionId || "sha256:" + createHash("sha256").update(canonicalizeSystemBuildValue(build.lock)).digest("hex") !== expected.lockDigest ||
            build.lock.runtimeResourceBindings !== undefined && (!Array.isArray(build.lock.runtimeResourceBindings) || build.lock.runtimeResourceBindings.length !== 0) ||
            build.lock.runtimeInteractionBindings !== undefined && (!Array.isArray(build.lock.runtimeInteractionBindings) || build.lock.runtimeInteractionBindings.length !== 0) ||
            !Array.isArray(build.outputArtifacts) || build.outputArtifacts.length > 64) return "stale";
        const manifests = build.outputArtifacts.filter(item => item.kind === "manifest"), manifest = manifests[0];
        if (manifests.length !== 1 || manifest.digest !== expected.manifestDigest || manifest.mediaType !== "application/vnd.ai-system-builder.system-manifest+json" ||
            !Number.isSafeInteger(manifest.sizeBytes) || manifest.sizeBytes < 1 || manifest.sizeBytes > 256 * 1024) return "stale";
        if (await authorize(owner, original, target.scope, HEADLESS_SYSTEM_TEST_PROFILE.requiredScopes) !== true || !current()) return false;
      }
      return current();
    } catch {return false;}
  };
}
