import {captureStructuredHeadlessSystemBuildStepQuery} from "../../../adapters/persistence/system-builder/createStructuredHeadlessSystemBuildAttemptStore";
import {copyHeadlessAssetPlanningData as copy, freezeHeadlessAssetPlanningData as freeze}
  from "../../../application/use-cases/asset/headless-asset-planning-data";
import {readHeadlessPlanStepRequest, readHeadlessPlanStepResult, type HeadlessPlanStepResult} from "../../../contracts/headless";
import {composeApprovedHeadlessSystemOperations} from "./headlessApprovedSystemOperations";
import {isHeadlessReadCurrent} from "./headlessReadCurrent";

import type {OriginalSystemTaskCapture} from "./originalSystemTaskInvocation";

type Options = Parameters<typeof composeApprovedHeadlessSystemOperations>[0];
type Reply = {readonly result: HeadlessPlanStepResult; readonly publishIfCurrent?: (publish: () => boolean) => Promise<boolean>};
const forbidden = {ok: false, code: "headless.forbidden"} as const;
const unconfirmed = {ok: false, code: "headless.operation-unconfirmed"} as const;

/** Shared existing-step response boundary. Original stored selection, execution,
 * custody and current one-use publication remain with their original owner.
 * No Root, transport, native implementation or window is activated here. */
export function composeHeadlessSystemOperationSteps(options: Options) {
  const operations = composeApprovedHeadlessSystemOperations(options);
  let closed = false;
  return Object.freeze({
    async run(rawRequest: unknown, rawQuery: unknown, check: () => boolean, originalCapture?: OriginalSystemTaskCapture): Promise<Reply> {
      let live = true, dispatched = false;
      const current = () => live = live && !closed && isHeadlessReadCurrent(check);
      try {
        const query = captureStructuredHeadlessSystemBuildStepQuery(rawQuery);
        freeze(query);
        const parsed = readHeadlessPlanStepRequest(copy(rawRequest), query.target.hostIncarnationId);
        if (!parsed.ok || parsed.request.transient || parsed.request.input.workspaceId !== query.target.scope.workspaceId ||
            parsed.request.input.fingerprint !== query.target.fingerprint || parsed.request.input.approvalRevision !== query.approvalRevision ||
            parsed.request.input.step !== query.step || !current()) return {result: forbidden};
        dispatched = true;
        const completed = await operations.run(query, current, originalCapture);
        if (!current()) return {result: forbidden};
        const outcome = completed.result;
        if (outcome.kind === "denied") return {result: forbidden};
        if (outcome.kind === "not-started") return {result: {ok: false, code: "headless.not-started"}};
        if (outcome.kind !== "completed" && outcome.kind !== "replayed") return {result: unconfirmed};
        if (!completed.publishIfCurrent) return {result: unconfirmed};
        const result = readHeadlessPlanStepResult({ok: true, value: {kind: outcome.kind, operation: "systems.invoke-lifecycle",
          outcome: outcome.outcome, reference: outcome.reference, fingerprint: query.target.fingerprint,
          approvalRevision: query.approvalRevision, step: query.step, expiresAt: completed.expiresAt}},
        parsed.request.input, {allowLocalFileSave: false, allowSystemOperations: true});
        if (!result.ok || !current()) return {result: current() ? unconfirmed : forbidden};
        freeze(result);
        return {result, publishIfCurrent: completed.publishIfCurrent};
      } catch {return {result: dispatched && current() ? unconfirmed : forbidden};}
    },
    closeAdmission() {closed = true; operations.closeAdmission();},
    async waitForIdle() {await operations.waitForIdle();},
  });
}
