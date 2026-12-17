import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";

import type {WorkspaceOperationAuthorizationRequest} from "../../../application/ports/security";
import type {HeadlessPlanReviewTarget} from "../../../application/ports/system-builder/headless-build-plan-review.port";
import {captureHeadlessAssetPlanningMethod as capture, copyHeadlessAssetPlanningData as copy,
  freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {CreateWorkspaceUseCase} from "../../../application/use-cases/workspace";
import {originalModelPositive} from "../../../application/use-cases/model/original-model-task-support";
import {PrepareHeadlessWorkspaceActionUseCase} from "../../../application/use-cases/workspace/prepare-headless-workspace-action.use-case";
import {isDesktopHeadlessClientId, readHeadlessWorkspaceActionIntent, type HeadlessWorkspaceActionIntent} from "../../../contracts/headless";
import {isOrganizationId} from "../../../contracts/organization";
import {hasKnownPassiveCredential, readStrictPassiveRecord} from "../../../contracts/shared";
import {isWorkspaceId} from "../../../contracts/workspace";
import type {StructuredDocumentStore} from "../shared";
import {HEADLESS_RECEIPT_TTL_MS, HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE} from "../system-builder/createStructuredHeadlessOperationStore";
import {createLocalWorkspaceRepository} from "./createLocalWorkspaceRepository";
import {createLocalWorkspaceSelectionRepository} from "./createLocalWorkspaceSelectionRepository";
import {createLocalWorkspaceSystemPackActivationRepository} from "./createLocalWorkspaceSystemPackActivationRepository";

const RECEIPTS = "headless/workspace/actions";
const COUNTS = "headless/system-builder/counts";
const denied = {kind: "denied"} as const;
const unconfirmed = {kind: "unconfirmed"} as const;
const expired = {kind: "expired"} as const;
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

export interface OwnedWorkspaceAction {
  readonly target: HeadlessPlanReviewTarget;
  readonly approvalRevision: number;
  readonly approvalExpiresAt: number;
  readonly step: number;
  readonly request: HeadlessWorkspaceActionIntent;
  readonly foundation: {readonly packId: string; readonly packVersion: string} | null;
}

/** The plan owner supplies exact approval and authorization within its own transaction. */
export interface WorkspaceActionExecutionAuthority {
  isCurrent(effect: OwnedWorkspaceAction): boolean;
  fenceApproved(owner: StructuredDocumentStore, effect: OwnedWorkspaceAction): Promise<boolean>;
  authorize(owner: StructuredDocumentStore, request: WorkspaceOperationAuthorizationRequest, effect: OwnedWorkspaceAction): Promise<void>;
}

function readClock(now: () => number) {
  const value = now();
  if (!Number.isSafeInteger(value) || value < 0 || value > 8_640_000_000_000_000 - HEADLESS_RECEIPT_TTL_MS)
    throw new Error("Workspace action clock is unavailable.");
  return value;
}

function readReceipt(raw: unknown, effect: OwnedWorkspaceAction, fingerprint: string) {
  const {version, binding, approvalRevision, expiresAt, workspaceId} = readStrictPassiveRecord(copy(raw),
    ["version", "binding", "approvalRevision", "expiresAt", "workspaceId"]);
  const action = effect.request.input;
  if (version !== 1 || binding !== fingerprint || typeof approvalRevision !== "number" ||
      !Number.isSafeInteger(approvalRevision) || approvalRevision < 1 || approvalRevision > effect.approvalRevision ||
      typeof expiresAt !== "number" || !Number.isSafeInteger(expiresAt) || expiresAt < HEADLESS_RECEIPT_TTL_MS ||
      !isWorkspaceId(workspaceId) || hasKnownPassiveCredential(workspaceId) ||
      (action.kind === "select" ? workspaceId !== action.targetWorkspaceId : workspaceId === action.workspaceId))
    throw new Error("Workspace action receipt does not match its approval.");
  return {expiresAt, reference: {kind: action.kind, workspaceId}};
}

/** Private effect owner. All workspace records and the receipt use the supplied partition. */
export function createStructuredHeadlessWorkspaceActionStore(documents: StructuredDocumentStore,
  rootDirectory: string, authority: WorkspaceActionExecutionAuthority, now: () => number = Date.now) {
  const transaction = capture<NonNullable<StructuredDocumentStore["runInOwnedTransaction"]>>(documents, "runInOwnedTransaction");
  const authorize = capture<WorkspaceActionExecutionAuthority["authorize"]>(authority, "authorize");
  const fence = capture<WorkspaceActionExecutionAuthority["fenceApproved"]>(authority, "fenceApproved");
  const isCurrent = capture<WorkspaceActionExecutionAuthority["isCurrent"]>(authority, "isCurrent");
  if (!transaction || documents.organizationId !== undefined || !authorize || !fence || !isCurrent) return undefined;
  return {
    async run(raw: OwnedWorkspaceAction) {
      try {
        const effect = copy(raw) as OwnedWorkspaceAction;
        freeze(effect);
        const {target, approvalRevision, approvalExpiresAt, step} = effect;
        const {organizationId, principalId, registeredClientId, workspaceId} = target.scope;
        const parsed = readHeadlessWorkspaceActionIntent(effect.request, target.hostIncarnationId);
        if (!parsed.ok || !isDeepStrictEqual(parsed.request, effect.request) || parsed.request.input.workspaceId !== workspaceId ||
            !isOrganizationId(organizationId) || !isDesktopHeadlessClientId(registeredClientId) || typeof principalId !== "string" ||
            !principalId || principalId.length > 160 || hasKnownPassiveCredential(principalId) ||
            !/^[0-9a-f]{64}$/.test(target.fingerprint) || !Number.isSafeInteger(approvalRevision) || approvalRevision < 1 ||
            !Number.isSafeInteger(approvalExpiresAt) || approvalExpiresAt < 1 || !Number.isSafeInteger(step) || step < 1) return denied;
        const action = parsed.request.input;
        const countKey = hash([organizationId, workspaceId, principalId, registeredClientId]);
        const key = hash([countKey, action.idempotencyKey]);
        const foundationBinding = effect.foundation === null ? null : [effect.foundation.packId, effect.foundation.packVersion];
        const binding = hash([target.hostIncarnationId, target.fingerprint, step, parsed.request, foundationBinding]);
        let live = true;
        const current = () => (live = live && readClock(now) < approvalExpiresAt && originalModelPositive(() => isCurrent(effect)));
        const allowed = async (owner: StructuredDocumentStore) => current() && await fence(owner, effect) === true && current();
        const protect = () => {if (!current()) throw new Error("Workspace action authority ended.");};
        if (!current()) return denied;
        const outcome = await transaction(async owner => {
          if (!await allowed(owner)) return denied;
          const partition = owner.forOrganization(organizationId);
          const record = await partition.readDocument(RECEIPTS, key);
          const nowMillis = readClock(now);
          const persistence = {rootDirectory, documents: partition};
          const workspaces = createLocalWorkspaceRepository(persistence);
          const selections = createLocalWorkspaceSelectionRepository(persistence);
          const activations = createLocalWorkspaceSystemPackActivationRepository(persistence);
          const getCurrentScope = () => current() ? {...target.scope, hostIncarnationId: target.hostIncarnationId} : undefined;
          const preparer = new PrepareHeadlessWorkspaceActionUseCase({getCurrentScope, workspaces, authorization: {
            authorizeWorkspaceOperation: request => authorize(owner, request, effect),
          }});
          const prepared = await preparer.execute(parsed.request);
          if (!prepared.ok || !await allowed(owner)) return denied;
          const proposal = prepared.value;
          const matchesProposal = proposal.kind === "create"
            ? action.kind === "create" && proposal.command.displayName === action.displayName && isDeepStrictEqual(proposal.foundation, effect.foundation)
            : effect.foundation === null;
          if (!matchesProposal)
            return {kind: "stale"} as const;
          if (record) {
            const saved = readReceipt(record.value, effect, binding);
            if (saved.expiresAt <= readClock(now)) return expired;
            return {kind: "replayed", reference: saved.reference, receiptExpiresAt: saved.expiresAt} as const;
          }
          const countRecord = await partition.readDocument(COUNTS, countKey);
          const count = countRecord ? readStrictPassiveRecord(copy(countRecord.value), ["value"]).value : 0;
          if (typeof count !== "number" || !Number.isSafeInteger(count) || count < (countRecord ? 1 : 0))
            throw new Error("Workspace headless receipt count is invalid.");
          if (count >= HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE) return {kind: "capacity"} as const;
          const stillAuthorized = async () => {
            const fresh = await preparer.execute(parsed.request);
            return fresh.ok && isDeepStrictEqual(fresh.value, proposal) && await allowed(owner);
          };
          if (!await stillAuthorized()) return denied;
          let resultingWorkspaceId;
          if (proposal.kind === "create") {
            const creator = new CreateWorkspaceUseCase({workspaceRepository: workspaces, systemPackActivationRepository: activations, organizationId});
            const created = await creator.execute({command: proposal.command, selectAfterCreate: false, now: () => new Date(nowMillis)});
            const [activation] = created.systemPackActivations;
            const foundationMatches = proposal.foundation
              ? created.systemPackActivations.length === 1 && activation?.workspaceId === created.workspace?.workspaceId &&
                activation?.packId === proposal.foundation.packId && activation.packVersion === proposal.foundation.packVersion
              : created.systemPackActivations.length === 0;
            if (created.status !== "created" || created.workspace?.organizationId !== organizationId ||
                !isWorkspaceId(created.workspace.workspaceId) || created.workspace.workspaceId === workspaceId || !foundationMatches)
              throw new Error("Workspace creation was not confirmed.");
            resultingWorkspaceId = created.workspace.workspaceId;
          } else {
            resultingWorkspaceId = proposal.targetWorkspaceId;
            await selections.saveActiveWorkspaceSelection({workspaceId: resultingWorkspaceId, selectedAt: new Date(nowMillis).toISOString()});
            if ((await selections.readActiveWorkspaceSelection()).workspaceId !== resultingWorkspaceId)
              throw new Error("Workspace selection was not confirmed.");
          }
          if (!await stillAuthorized()) throw new Error("Workspace action approval ended.");
          await partition.writeDocument(RECEIPTS, key, {version: 1, binding, approvalRevision,
            expiresAt: readClock(now) + HEADLESS_RECEIPT_TTL_MS, workspaceId: resultingWorkspaceId}, {expectedRevision: 0});
          await partition.writeDocument(COUNTS, countKey, {value: count + 1}, {expectedRevision: countRecord?.revision ?? 0});
          return {kind: "committed", reference: {kind: proposal.kind, workspaceId: resultingWorkspaceId}} as const;
        }, protect);
        if (!current()) return outcome.kind === "committed" ? unconfirmed : denied;
        if (outcome.kind === "replayed") {
          const {receiptExpiresAt, ...visible} = outcome;
          return readClock(now) >= receiptExpiresAt ? expired : visible;
        }
        return outcome;
      } catch {
        return unconfirmed;
      }
    },
  };
}
