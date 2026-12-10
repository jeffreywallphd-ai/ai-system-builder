import {createHash} from "node:crypto";
import {types} from "node:util";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {createStructuredApprovedSystemBuildStep, type ApprovedSystemBuildPolicy, type ApprovedSystemBuildPreparation} from "../../../adapters/persistence/system-builder/headlessApprovedSystemBuildStep";
import {copyHeadlessAssetPlanningData as copy, captureHeadlessAssetPlanningMethod as capture,
  freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {canonicalizeSystemBuildValue} from "../../../application/services/system-build";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import type {HeadlessSystemBuildAttemptEffect} from "../../../adapters/persistence/system-builder/createStructuredHeadlessSystemBuildAttemptStore";
import {captureHeadlessSystemBuildExecutionOptions, composeHeadlessSystemBuildExecution,
  type HeadlessSystemBuildExecutionResult} from "./headlessSystemBuildExecution";
import type {ComposeSystemBuildOptions} from "./composeSystemBuild";
import type {OwnedSystemTestPlanSteps} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore";
import type {OriginalSystemTaskCapture} from "./originalSystemTaskInvocation";

export type ResolveApprovedSystemBuildOptions = (effect: HeadlessSystemBuildAttemptEffect,
  isCurrent: () => boolean) => Promise<ComposeSystemBuildOptions | undefined>;
type DispatchResult = HeadlessSystemBuildExecutionResult | {readonly kind: "other"};

/** Private actual approval-to-original-builder owner. It supplies no public
 * Root/tool capability or stable HTTP publication; those are separate wiring.
 * The factory returns original ports only and must not initialize features. */
export function composeApprovedSystemBuildExecution(options: {
  readonly documents: StructuredDocumentStore;
  readonly rootDirectory: string;
  readonly authorize: ApprovedSystemBuildPolicy;
  readonly prepare: ApprovedSystemBuildPreparation;
  readonly getBuild: ResolveApprovedSystemBuildOptions;
  readonly now?: () => number;
  readonly systemTests?: OwnedSystemTestPlanSteps;
}) {
  if (types.isProxy(options)) throw Error("Approved System build execution is unavailable.");
  const row = readStrictPassiveRecord(options, ["documents", "rootDirectory", "authorize", "prepare", "getBuild", "now", "systemTests"]);
  const getBuild = capture<ResolveApprovedSystemBuildOptions>(options, "getBuild"), clock = capture<() => number>(options, "now"),
    authorize = capture<ApprovedSystemBuildPolicy>(options, "authorize"), prepare = capture<ApprovedSystemBuildPreparation>(options, "prepare"),
    readOutcome = capture<OwnedSystemTestPlanSteps["readOutcome"]>(row.systemTests, "readOutcome");
  if (!getBuild || !authorize || !prepare || row.now !== undefined && !clock || row.systemTests !== undefined && !readOutcome) throw Error("Approved original System build ports are unavailable.");
  const systemTests = readOutcome ? Object.freeze({readOutcome}) : undefined;
  const resolveBuild = getBuild;
  const now = clock ?? Date.now, documents = row.documents as StructuredDocumentStore;
  const owner = createStructuredApprovedSystemBuildStep({documents, rootDirectory: row.rootDirectory as string,
    authorize, prepare, now, systemTests});
  const requests = new Set<Promise<DispatchResult>>(), jobs = new Set<ReturnType<typeof composeHeadlessSystemBuildExecution>>();
  let closed = false;
  async function dispatch(raw: unknown, check: () => boolean, originalCapture?: OriginalSystemTaskCapture): Promise<DispatchResult> {
    let live = true, deadline: number | undefined;
    function time() {
      const value: unknown = now(); if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
      if (!Number.isSafeInteger(value) || (value as number) < 0) throw Error("Approved System build time is unavailable.");
      return value as number;
    }
    const current = () => {try {
      if (closed || !live || typeof check !== "function" || types.isProxy(check)) return live = false;
      const value: unknown = check(); if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
      return live = value === true && (deadline === undefined || time() < deadline);
    } catch {return live = false;}};
    const observe = (value: number) => {if (!Number.isSafeInteger(value) || value < 0) throw Error("Approved System build deadline is unavailable.");
      deadline = deadline === undefined ? value : Math.min(deadline, value);};
    try {
      if (!current()) return {kind: "denied"};
      const selected = await owner.read(raw, current);
      if (selected.kind === "denied") return selected;
      observe(selected.expiresAt); if (!current()) return {kind: "denied"};
      if (selected.kind === "other") return {kind: "other"};
      const {effect, state} = selected;
      const reference = Object.freeze({workspaceId: effect.target.scope.workspaceId as string, buildId: "buildId" in state ? state.buildId as string : ""});
      if (state.kind === "accepted") return {kind: "replayed", reference};
      if (state.kind === "unconfirmed") return {kind: "unconfirmed", reference};
      if (state.kind === "not-started") return {kind: "not-started"};
      const original = await resolveBuild(effect, current); if (!current() || !original) return {kind: "denied"};
      const build = captureHeadlessSystemBuildExecutionOptions(original);
      const actualDigest = createHash("sha256").update(canonicalizeSystemBuildValue(build.guidedProfile)).digest("hex");
      if (actualDigest !== effect.request.input.profileDigest || build.documents.organizationId !== effect.target.scope.organizationId || !current()) return {kind: "denied"};
      const execution = composeHeadlessSystemBuildExecution({build, attempts: {documents, now,
        async authorize(owned, actual) {
          if (!current()) return false;
          const proof = await owner.authorize(owned, actual, current); if (!proof.ok) return false;
          observe(proof.expiresAt); return current();
        }, prepare: (owned, actual, stillCurrent) => owner.prepare(owned, actual, () => current() && stillCurrent()),
      }});
      jobs.add(execution);
      try {const result = await execution.runApproved(effect, current, originalCapture);
        const detached = copy(result) as typeof result; freeze(detached); return current() ? detached : {kind: "denied"};
      } finally {
        // Acceptance returns before backend completion. Keep this owner alive
        // and observed even when caller consent or transport has ended.
        void execution.waitForIdle().then(() => {jobs.delete(execution);}, () => {jobs.delete(execution);});
      }
    } catch {return {kind: "denied"};}
  }
  return Object.freeze({
    runApproved(raw: unknown, isCurrent: () => boolean, originalCapture?: OriginalSystemTaskCapture): Promise<DispatchResult> {
      const operation = dispatch(raw, isCurrent, originalCapture); requests.add(operation);
      void operation.then(() => {requests.delete(operation);}, () => {requests.delete(operation);}); return operation;
    },
    closeAdmission() {closed = true;},
    async waitForIdle() {
      // The host closes admission first. Drain pre-acceptance requests before
      // the independent original backend jobs and before storage shutdown.
      await Promise.allSettled([...requests]); await Promise.allSettled([...jobs].map(job => job.waitForIdle()));
    },
  });
}
