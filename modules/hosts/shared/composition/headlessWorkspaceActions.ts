import {isDeepStrictEqual} from "node:util";

import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {fenceStructuredApprovedPlan, readStructuredApprovedPlan, type WorkspaceActionReviewOptions}
  from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import {createLocalWorkspaceRepository} from "../../../adapters/persistence/workspace";
import {createStructuredHeadlessWorkspaceActionStore, type OwnedWorkspaceAction}
  from "../../../adapters/persistence/workspace/createStructuredHeadlessWorkspaceActionStore";
import {captureHeadlessAssetPlanningMethod as capture} from "../../../application/use-cases/asset/headless-asset-planning-data";
import type {WorkspaceOperationAuthorizationRequest} from "../../../application/ports/security";
import type {HeadlessPlanReviewTarget} from "../../../application/ports/system-builder/headless-build-plan-review.port";
import {PrepareHeadlessWorkspaceActionUseCase} from "../../../application/use-cases/workspace/prepare-headless-workspace-action.use-case";
import type {HeadlessPlanStepRequest, HeadlessPlanStepResult, HeadlessWorkspaceActionDraft} from "../../../contracts/headless";
import {isHeadlessReadCurrent} from "./headlessReadCurrent";

type WorkspacePolicy = (owner: StructuredDocumentStore, request: WorkspaceOperationAuthorizationRequest, target: HeadlessPlanReviewTarget) => Promise<void>;
const denied = {result: {ok: false, code: "headless.forbidden"}} as const;
const unconfirmed = {result: {ok: false, code: "headless.operation-unconfirmed"}} as const;
const possibleWrite = {...unconfirmed, workspaceActionMayHaveCommitted: true} as const;

/** Use the host's existing actor policy for both Workspace proposals and effects. */
export function composeHeadlessWorkspaceActions(options: {
  readonly platform: StructuredDocumentStore;
  readonly rootDirectory: string;
  readonly authorize: WorkspacePolicy;
  readonly isOpen: () => boolean;
  readonly publication?: "stable-reads";
  readonly now?: () => number;
}) {
  const {platform, rootDirectory, authorize, isOpen, publication, now = Date.now} = options;
  const transaction = capture<NonNullable<StructuredDocumentStore["runInOwnedTransaction"]>>(platform, "runInOwnedTransaction");
  const stableReads = publication === "stable-reads"
    ? capture<NonNullable<StructuredDocumentStore["publishWithStableReads"]>>(platform, "publishWithStableReads") : undefined;
  if (platform.organizationId !== undefined || !transaction || (publication === "stable-reads" && !stableReads)) return;
  const prepare = (partition: StructuredDocumentStore, owner: StructuredDocumentStore, target: HeadlessPlanReviewTarget,
    current: () => boolean, draft: HeadlessWorkspaceActionDraft) => {
    const {foundation: _foundation, ...input} = draft.input;
    return new PrepareHeadlessWorkspaceActionUseCase({
      getCurrentScope: () => current() ? {...target.scope, hostIncarnationId: target.hostIncarnationId} : undefined,
      workspaces: createLocalWorkspaceRepository({rootDirectory, documents: partition}),
      authorization: {authorizeWorkspaceOperation: request => authorize(owner, request, target)},
    }).execute({version: draft.version, operation: "workspaces.prepare-action", input});
  };
  const makeReview = (isCurrent: () => boolean): WorkspaceActionReviewOptions => ({
    allowNew: true, allowStored: true,
    async validate(partition, target, requests, owner) {
      const current = () => isHeadlessReadCurrent(isOpen) && isHeadlessReadCurrent(isCurrent);
      const draft = requests[0];
      if (!current() || owner.organizationId !== undefined || partition.organizationId !== target.scope.organizationId ||
          requests.length !== 1 || draft?.operation !== "workspaces.apply-action") return false;
      const prepared = await prepare(partition, owner, target, current, draft);
      return current() && prepared.ok ? isDeepStrictEqual(prepared.value.draft, draft) || "stale" : false;
    },
  });
  async function approved(owner: StructuredDocumentStore, target: HeadlessPlanReviewTarget, revision: number, step: number) {
    const partition = owner.forOrganization(target.scope.organizationId);
    return readStructuredApprovedPlan(partition, target, revision, step);
  }
  return {
    makeReview,
    async run(request: HeadlessPlanStepRequest, target: HeadlessPlanReviewTarget, isCurrent: () => boolean,
      refresh: () => Promise<boolean>): Promise<{readonly result: HeadlessPlanStepResult;
      readonly workspaceActionMayHaveCommitted?: true;
      readonly publishIfCurrent?: (publish: () => boolean) => Promise<boolean>} | undefined> {
      const {hostIncarnationId, workspaceId, fingerprint, approvalRevision, step} = request.input;
      if (request.input.workspaceAction !== true || target.hostIncarnationId !== hostIncarnationId ||
          target.scope.workspaceId !== workspaceId || target.fingerprint !== fingerprint)
        return denied;
      const current = () => isHeadlessReadCurrent(isOpen) && isHeadlessReadCurrent(isCurrent);
      try {
        if (!current()) return denied;
        const selected = await transaction(owner => approved(owner, target, approvalRevision, step), () => {});
        const draft = selected?.requests[step - 1];
        if (draft?.operation !== "workspaces.apply-action") return;
        if (!selected || !current() || selected.requests.length !== 1 || step !== 1 || request.transient !== undefined) return denied;
        const effect: OwnedWorkspaceAction = {target, approvalRevision, approvalExpiresAt: selected.expiresAt, step, request: draft};
        const sameApproval = async (owner: StructuredDocumentStore, item: OwnedWorkspaceAction) => {
          if (!current() || now() >= item.approvalExpiresAt) return false;
          const stored = await approved(owner, item.target, item.approvalRevision, item.step);
          return current() && now() < item.approvalExpiresAt && stored?.expiresAt === item.approvalExpiresAt &&
            isDeepStrictEqual(stored.requests, [item.request]);
        };
        const store = createStructuredHeadlessWorkspaceActionStore(platform, rootDirectory, {
          isCurrent: current,
          async fenceApproved(owner, item) {
            return await sameApproval(owner, item) && await fenceStructuredApprovedPlan(owner.forOrganization(item.target.scope.organizationId),
              item.target, item.approvalRevision) && current();
          },
          authorize: (owner, requested, item) => authorize(owner, requested, item.target),
        }, now);
        if (!store || !await refresh() || !current()) return denied;
        const outcome = await store.run(effect);
        if (outcome.kind === "unconfirmed") return possibleWrite;
        if (!current()) return outcome.kind === "committed" ? possibleWrite : denied;
        if (outcome.kind !== "committed" && outcome.kind !== "replayed") {
          switch (outcome.kind) {
            case "denied": return denied;
            case "expired": return {result: {ok: false, code: "headless.idempotency-expired"}};
            case "capacity": return {result: {ok: false, code: "headless.operation-capacity"}};
            case "stale": return {result: {ok: false, code: "headless.stale-revision"}};
          }
        }
        const result: HeadlessPlanStepResult = {ok: true, value: {operation: "workspaces.apply-action", kind: outcome.kind,
          reference: {...outcome.reference, sourceWorkspaceId: workspaceId}, fingerprint, approvalRevision, step, expiresAt: selected.expiresAt}};
        return {result, async publishIfCurrent(publish) {
          try {
            if (!current() || !await refresh() || !current()) return false;
            const allowed = async (owner: StructuredDocumentStore) => {
              if (!await sameApproval(owner, effect)) return false;
              const original = await prepare(owner.forOrganization(target.scope.organizationId), owner, target, current, draft);
              return original.ok && isDeepStrictEqual(original.value.draft, draft) && current() && now() < selected.expiresAt;
            };
            const send = () => current() && now() < selected.expiresAt && publish();
            return stableReads ? await stableReads(allowed, send) : await transaction(async owner => await allowed(owner) && send(), () => {});
          } catch {return false;}
        }};
      } catch {return current() ? unconfirmed : denied;}
    },
  };
}
