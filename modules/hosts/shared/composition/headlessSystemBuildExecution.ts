import {types} from "node:util";
import {isOrganizationId} from "../../../contracts/organization";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import type {SystemBuildRepositoryPort} from "../../../application/ports/system-build";
import {captureHeadlessSystemBuildProfile} from "../../../application/use-cases/system-build/headless-build-profile";
import {createStructuredSystemBuildRepository} from "../../../adapters/persistence/system-build";
import {createStructuredHeadlessSystemBuildAttemptStore, captureStructuredHeadlessSystemBuildAttemptEffect} from "../../../adapters/persistence/system-builder/createStructuredHeadlessSystemBuildAttemptStore";
import {composeSystemBuildWithRepository, type ComposeSystemBuildOptions} from "./composeSystemBuild";
import type {OriginalSystemTaskCapture} from "./originalSystemTaskInvocation";

type AttemptOptions = Parameters<typeof createStructuredHeadlessSystemBuildAttemptStore>[0];
type BuildReply = {readonly kind: "started" | "replayed" | "unconfirmed"; readonly reference: {readonly workspaceId: string; readonly buildId: string}}
  | {readonly kind: "denied" | "capacity" | "not-started"};
export type HeadlessSystemBuildExecutionResult = BuildReply;

/** Trusted original execution ports with an independently captured immutable
 * profile. The approving owner can check this actual profile before any issue. */
export function captureHeadlessSystemBuildExecutionOptions(raw: unknown): ComposeSystemBuildOptions {
  if (types.isProxy(raw)) throw Error("System build execution is unavailable.");
  const build = readStrictPassiveRecord(raw, ["documents", "systemBuilder", "resolver", "artifacts", "hasher", "guidedProfile", "now"]);
  const profile = captureHeadlessSystemBuildProfile({profile: build.guidedProfile});
  return Object.freeze({...build, guidedProfile: profile}) as unknown as ComposeSystemBuildOptions;
}

/** Private original build execution. The original plan owner supplies actual
 * transaction-scoped current policy and metadata compilation. No public tool,
 * permission, release or runtime capability is advertised by this component. */
export function composeHeadlessSystemBuildExecution(options: {
  readonly attempts: AttemptOptions;
  readonly build: ComposeSystemBuildOptions;
}) {
  if (types.isProxy(options)) throw Error("System build execution is unavailable.");
  const raw = readStrictPassiveRecord(options, ["attempts", "build"]);
  const buildOptions = captureHeadlessSystemBuildExecutionOptions(raw.build);
  const organizationId = buildOptions.documents.organizationId;
  if (!isOrganizationId(organizationId)) throw Error("System build execution requires an organization partition.");
  const attempts = createStructuredHeadlessSystemBuildAttemptStore(raw.attempts as AttemptOptions);
  const repository = createStructuredSystemBuildRepository(buildOptions.documents);
  const jobs = new Set<Promise<BuildReply>>();
  return Object.freeze({
  /** Host shutdown closes admission first, then waits for owned independent
   * work. Waiting grants no start or cancellation capability. */
  async waitForIdle() {await Promise.allSettled([...jobs]);},
  async runApproved(raw: unknown, isCurrent: () => boolean, originalCapture?: OriginalSystemTaskCapture): Promise<BuildReply> {
    let live = true;
    const current = () => {try {if (!live || typeof isCurrent !== "function" || types.isProxy(isCurrent)) return live = false;
      const result: unknown = isCurrent(); if (types.isPromise(result)) void Promise.prototype.then.call(result, undefined, () => {});
      return live = result === true;} catch {return live = false;}};
    try {
      const effect = captureStructuredHeadlessSystemBuildAttemptEffect(raw);
      if (effect.target.scope.organizationId !== organizationId || !current()) return {kind: "denied"};
      const admitted = await attempts.begin(effect, current);
      if (!current()) return {kind: "denied"};
      if (admitted.kind === "accepted") return {kind: "replayed", reference: {workspaceId: effect.target.scope.workspaceId, buildId: admitted.buildId}};
      if (admitted.kind === "unconfirmed") return {kind: "unconfirmed", reference: {workspaceId: effect.target.scope.workspaceId, buildId: admitted.buildId}};
      if (admitted.kind !== "new") return {kind: admitted.kind};
      const reference = Object.freeze({workspaceId: effect.target.scope.workspaceId, buildId: admitted.buildId});
      let accepted = false, publishAccepted!: (value: BuildReply) => void;
      const acknowledged = new Promise<BuildReply>(resolve => {publishAccepted = resolve;});
      // Only createBuild is intercepted. Every other original build/repository
      // operation retains its original implementation and transaction behavior.
      const queueOwner: SystemBuildRepositoryPort = {...repository, async createBuild(original) {
        const saved = await admitted.acceptQueued(original);
        if (!saved) throw Error("The approved build was not acknowledged.");
        accepted = true; publishAccepted({kind: "started", reference}); return saved;
      }};
      const finishedWithoutAcceptance = async (): Promise<BuildReply> => {
        if (accepted) return {kind: "started", reference};
        // Called only after this exact original request settled. This proof may
        // label a definite non-start, but cannot authorize another attempt.
        return await admitted.finishNoStart() ? {kind: "not-started"} : {kind: "unconfirmed", reference};
      };
      let completion: Promise<BuildReply>;
      try {
        const original = composeSystemBuildWithRepository(buildOptions, queueOwner);
        completion = original.useCases.guidedRequest.execute({workspaceId: effect.request.input.workspaceId,
          systemId: effect.request.input.systemId, systemRevisionId: effect.request.input.baseRevisionId,
          buildId: admitted.buildId, actorId: effect.target.scope.principalId}).then(finishedWithoutAcceptance, finishedWithoutAcceptance);
      } catch {completion = finishedWithoutAcceptance();}
      jobs.add(completion);
      // This is the exact original continuation, including artifact/evidence
      // writes. A queued acknowledgment is never its completion witness.
      if (originalCapture && !originalCapture.track(completion)) originalCapture.uncertain();
      void completion.then(() => {jobs.delete(completion);}, () => {jobs.delete(completion);});
      // Both callbacks observe completion/rejection. Once accepted, independent
      // backend work follows the original owner even if outward consent ends.
      const result = await Promise.race([acknowledged, completion]);
      return current() ? result : {kind: "denied"};
    } catch {return {kind: "denied"};}
  }});
}
