import {isDeepStrictEqual, types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import type {OwnedSystemTestPlanSteps} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {createStructuredApprovedSystemBuildStep, type ApprovedSystemBuildPolicy, type ApprovedSystemBuildPreparation}
  from "../../../adapters/persistence/system-builder/headlessApprovedSystemBuildStep";
import {captureStructuredHeadlessSystemBuildStepQuery} from "../../../adapters/persistence/system-builder/createStructuredHeadlessSystemBuildAttemptStore";
import {captureHeadlessAssetPlanningMethod as capture, copyHeadlessAssetPlanningData as copy, freezeHeadlessAssetPlanningData as freeze}
  from "../../../application/use-cases/asset/headless-asset-planning-data";
import {readHeadlessPlanStepRequest, readHeadlessPlanStepResult, type HeadlessPlanStepRequest, type HeadlessPlanStepResult} from "../../../contracts/headless";
import {composeApprovedSystemBuildExecution, type ResolveApprovedSystemBuildOptions} from "./headlessApprovedSystemBuildExecution";
import {isHeadlessReadCurrent} from "./headlessReadCurrent";

import {invokeOriginalSystemTask, type OriginalSystemTaskCapture, type RetainOriginalSystemTask} from "./originalSystemTaskInvocation";

const forbidden = {ok: false, code: "headless.forbidden"} as const;
const unconfirmed = {ok: false, code: "headless.operation-unconfirmed"} as const;
export type PublicSystemBuildStep = {readonly kind: "other"} | {readonly result: HeadlessPlanStepResult;
  readonly publishIfCurrent?: (publish: () => boolean) => Promise<boolean>};

/** Original public plan-step bridge. This owns no alternate builder, approval,
 * retry, storage or runtime authority. Publication uses original accepted proof. */
export function composeHeadlessSystemBuildSteps(options: {readonly documents: StructuredDocumentStore;
  readonly rootDirectory: string; readonly getBuild: ResolveApprovedSystemBuildOptions;
  readonly publication: "serialized-owner" | "stable-reads"; readonly systemTests?: OwnedSystemTestPlanSteps;
  readonly retainOriginalInvocation?: RetainOriginalSystemTask}) {
  if (types.isProxy(options)) throw Error("Original public System build ownership is unavailable.");
  const raw = readStrictPassiveRecord(options, ["documents", "rootDirectory", "getBuild", "publication", "systemTests", "retainOriginalInvocation"]),
    documents = raw.documents as StructuredDocumentStore, rootDirectory = raw.rootDirectory as string, publication = raw.publication;
  const getBuild = capture<ResolveApprovedSystemBuildOptions>(options, "getBuild"),
    transaction = capture<NonNullable<StructuredDocumentStore["runInOwnedTransaction"]>>(documents, "runInOwnedTransaction"),
    stableReads = capture<NonNullable<StructuredDocumentStore["publishWithStableReads"]>>(documents, "publishWithStableReads"),
    readOutcome = capture<OwnedSystemTestPlanSteps["readOutcome"]>(raw.systemTests, "readOutcome");
  if (!getBuild || !transaction || documents.organizationId !== undefined ||
      publication !== "serialized-owner" && publication !== "stable-reads" || publication === "stable-reads" && !stableReads ||
      raw.systemTests !== undefined && !readOutcome)
    throw Error("Original public System build ownership is unavailable.");
  const retain = capture<RetainOriginalSystemTask>(options, "retainOriginalInvocation");
  if (raw.retainOriginalInvocation !== undefined && !retain) throw Error("Original System registration is unavailable.");
  const systemTests = readOutcome ? Object.freeze({readOutcome}) : undefined;
  const resolveBuild = getBuild;
  const active = new Set<ReturnType<typeof composeApprovedSystemBuildExecution>>(); let closed = false;
  async function run(request: HeadlessPlanStepRequest, raw: unknown, authorize: ApprovedSystemBuildPolicy,
      prepare: ApprovedSystemBuildPreparation, isCurrent: () => boolean, canUse: () => Promise<boolean>, originalCapture?: OriginalSystemTaskCapture): Promise<PublicSystemBuildStep> {
      let live = true, deadline: number | undefined;
      const current = () => live = live && !closed && isHeadlessReadCurrent(isCurrent) && (deadline === undefined || Date.now() < deadline);
      try {
        const query = captureStructuredHeadlessSystemBuildStepQuery(raw); freeze(query);
        const parsed = readHeadlessPlanStepRequest(copy(request), query.target.hostIncarnationId);
        if (!parsed.ok || parsed.request.input.workspaceId !== query.target.scope.workspaceId ||
            parsed.request.input.fingerprint !== query.target.fingerprint || parsed.request.input.step !== query.step ||
            parsed.request.input.approvalRevision !== query.approvalRevision) return {result: forbidden};
        if (parsed.request.transient) return {kind: "other"};
        if (!current() || !await canUse() || !current()) return {result: forbidden};
        const witness = createStructuredApprovedSystemBuildStep({documents, rootDirectory, authorize, prepare, systemTests});
        const execution = composeApprovedSystemBuildExecution({documents, rootDirectory, authorize, prepare, getBuild: resolveBuild, systemTests});
        active.add(execution);
        let outcome: Awaited<ReturnType<typeof execution.runApproved>>;
        try {outcome = await execution.runApproved(query, current, originalCapture);} finally {
          // Accepted jobs keep original custody after this tool/consent ends.
          void execution.waitForIdle().then(() => {active.delete(execution);}, () => {active.delete(execution);});
        }
        if (!current()) return {result: forbidden};
        if (outcome.kind === "other") return {kind: "other"};
        if (outcome.kind === "denied") return {result: forbidden};
        if (outcome.kind === "unconfirmed") return {result: unconfirmed};
        if (outcome.kind === "not-started") return {result: {ok: false, code: "headless.not-started"}};
        if (!("reference" in outcome)) return {result: unconfirmed};
        const buildId = outcome.reference.buildId;
        const selected = await transaction!(owner => witness.readAccepted(owner, query, buildId, current),
          () => {if (!current()) throw Error("Original System build response ended.");});
        if (!selected || !current()) return {result: unconfirmed};
        deadline = selected.expiresAt;
        const effect = selected.effect;
        const result = readHeadlessPlanStepResult({ok: true, value: {kind: outcome.kind === "started" ? "started" : "replayed",
          operation: "systems.request-build", fingerprint: query.target.fingerprint, approvalRevision: query.approvalRevision,
          step: query.step, expiresAt: deadline, reference: {workspaceId: effect.target.scope.workspaceId,
            systemId: effect.request.input.systemId, revisionId: effect.request.input.baseRevisionId, buildId}}},
        parsed.request.input, {allowLocalFileSave: false, allowSystemBuilds: true});
        if (!result.ok || !current() || !await canUse() || !current()) return {result: current() ? unconfirmed : forbidden};
        freeze(result);
        return {result, async publishIfCurrent(publish) {
          try {
            if (!current() || !await canUse() || !current()) return false;
            const allowed = async (owner: StructuredDocumentStore) => {
              const actual = await witness.readAccepted(owner, query, buildId, current);
              return Boolean(actual && actual.expiresAt === deadline && isDeepStrictEqual(actual.effect, effect) && current());
            };
            const send = () => current() && publish();
            return publication === "stable-reads" ? await stableReads!(allowed, send)
              : await transaction!(async owner => await allowed(owner) && send(), () => {});
          } catch {return false;}
        }};
      } catch {return {result: current() ? unconfirmed : forbidden};}
    }
  return Object.freeze({
    async run(request: HeadlessPlanStepRequest, raw: unknown, authorize: ApprovedSystemBuildPolicy,
      prepare: ApprovedSystemBuildPreparation, current: () => boolean, canUse: () => Promise<boolean>): Promise<PublicSystemBuildStep> {
      try {return await invokeOriginalSystemTask(retain, {isCurrent: () => !closed,
        invoke: capture => run(request, raw, authorize, prepare, current, canUse, capture)});}
      catch {return {result: unconfirmed};}
    },
    closeAdmission() {closed = true; for (const owner of active) owner.closeAdmission();},
    async waitForIdle() {await Promise.allSettled([...active].map(owner => owner.waitForIdle()));},
  });
}
