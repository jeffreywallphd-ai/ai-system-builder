import {isDeepStrictEqual, types} from "node:util";
import type {ApplicationRequestContext} from "../../../application/ports";
import {SYSTEM_WINDOW_CONTENTS_MAX_BYTES, type SystemWindowTarget, type SystemWindowContentsReadAuthority} from "../../../application/ports/system-builder/system-window-contents-read.port";
import type {SystemWindowSavedContents, SystemWindowSavedContentsReadPort, SystemWindowSavedTarget, SystemWindowReadScope} from "../../../application/ports/system-builder/system-window-evidence-contents-read.port";
import {capturePrivateAssetViewData as copy, capturePrivateAssetViewMethod as original,
  freezePrivateAssetViewData as freeze} from "../../../application/services/asset/private-asset-view-data";
import {copyHeadlessAssetPlanningData as copyRequest} from "../../../application/use-cases/asset/headless-asset-planning-data";
import type {createUiControlDelivery} from "../../../application/services/ui-control/ui-control-delivery.service";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {captureUiPresentationLeaseBinding, sameUiControlLease, readUiPresentationIntent, isUiSystemPresentationIntent, readSystemWindowEvidenceTarget,
  readHeadlessSystemTestReportForManifest,
  readUiAssetWindowContentsRequest as readSavedContentsRequest} from "../../../contracts/headless";
import {readSystemBuilderModelBinding, SYSTEM_BUILDER_MODEL_BINDING_FIELD_ID} from "../../../contracts/system-builder";

/** Correlate an original private reply, without granting read or window authority. */
export function captureSavedSystemWindowContents(raw: unknown, expected: SystemWindowSavedTarget, workspaceId: string): SystemWindowSavedContents | undefined {
  try {
    const evidence = readSystemWindowEvidenceTarget(copyRequest(expected));
    const ordinary = evidence ? undefined : readUiPresentationIntent(copyRequest(expected));
    if (!evidence && (!ordinary || !isUiSystemPresentationIntent(ordinary) || ordinary.action === "show-system-evidence")) return;
    const selected: SystemWindowSavedTarget = evidence ?? (ordinary as SystemWindowTarget);
    const contents = copy(raw) as SystemWindowSavedContents | undefined; if (!contents) return;
    const extras = evidence ? ["kind", "build", "artifactIntegrity", ...(evidence.kind === "test" ? ["testTaskId", "report", "evidence"] : evidence.kind === "release" ? ["release"] : [])] : [];
    const shape = readStrictPassiveRecord(contents, ["workspaceId", "target", "effects", "executionReadiness", "record", "revision", ...extras]);
    const returned = evidence ? readSystemWindowEvidenceTarget(copyRequest(contents.target)) : readUiPresentationIntent(copyRequest(contents.target));
    if (Object.keys(shape).length !== 6 + extras.length || !isDeepStrictEqual(returned, selected) || contents.workspaceId !== workspaceId ||
        contents.effects !== "none" || contents.executionReadiness !== "not-checked" || contents.record?.targetWorkspaceId !== workspaceId ||
        contents.record.systemId !== selected.systemId || typeof contents.record.currentRevisionId !== "string" ||
        !evidence && contents.record.currentRevisionId !== selected.revisionId || contents.record.status === "archived" || contents.record.archivedAt !== undefined ||
        contents.revision?.targetWorkspaceId !== workspaceId || contents.revision.systemId !== selected.systemId || contents.revision.revisionId !== selected.revisionId ||
        !Array.isArray(contents.revision.instances)) return;
    if (!evidence) {
      if (ordinary?.action === "select-component" && !contents.revision.instances.some(item => item.instanceId === ordinary.instanceId)) return;
    } else {
      if (!("kind" in contents) || contents.kind !== evidence.kind || contents.build?.targetWorkspaceId !== workspaceId ||
          contents.build.systemId !== evidence.systemId || contents.build.systemRevisionId !== evidence.revisionId || !Array.isArray(contents.build.outputArtifacts) ||
          !Array.isArray(contents.build.evidenceArtifacts)) return;
      if (evidence.kind === "release" && contents.kind === "release") {
        const {release, build} = contents;
        if (release?.targetWorkspaceId !== workspaceId || release.systemId !== evidence.systemId || release.systemRevisionId !== evidence.revisionId ||
            release.releaseId !== evidence.releaseId || release.releaseDigest !== evidence.releaseDigest || release.sourceBuildId !== build.buildId ||
            release.lockDigest !== build.lockDigest || !isDeepStrictEqual(release.lock, build.lock) ||
            !isDeepStrictEqual(release.artifacts, [...build.outputArtifacts, ...build.evidenceArtifacts])) return;
      } else if ((evidence.kind === "build" || evidence.kind === "test") &&
          (contents.build.buildId !== evidence.buildId || contents.build.revision !== evidence.expectedBuildRevision)) return;
      if (contents.kind === "test" && evidence.kind === "test") {
        const manifests = contents.build.outputArtifacts.filter(item => item.kind === "manifest");
        if (contents.artifactIntegrity !== "selected-evidence-verified" || contents.testTaskId !== evidence.testTaskId ||
            !isDeepStrictEqual(contents.evidence, evidence.evidence) || manifests.length !== 1 ||
            !readHeadlessSystemTestReportForManifest(contents.report, manifests[0]!.digest)) return;
      } else if (contents.artifactIntegrity !== "not-checked") return;
    }
    if (new TextEncoder().encode(JSON.stringify(contents)).byteLength > SYSTEM_WINDOW_CONTENTS_MAX_BYTES) return;
    freeze(contents); return contents;
  } catch {return undefined;}
}

/** Recheck every observed private-data read right at final publication too. */
export function savedSystemWindowReadScopes(contents: SystemWindowSavedContents): readonly SystemWindowReadScope[] {
  const required = new Set<SystemWindowReadScope>();
  for (const item of contents.revision.instances) {
    const raw = item.selectedConfiguration?.[SYSTEM_BUILDER_MODEL_BINDING_FIELD_ID];
    if (raw !== undefined) {
      if (!readSystemBuilderModelBinding(raw)) throw Error("Saved System contents are unavailable.");
      required.add("model:read");
    }
  }
  if ("kind" in contents && contents.kind === "test") required.add("artifact:read");
  return Object.freeze([...required]);
}

/** The existing private three-field envelope selects a delivered position,
 * never a caller-supplied System. Original owners retain all read authority. */
export function composeHeadlessSystemWindowDeliveredContents(owner: SystemWindowSavedContentsReadPort,
  delivery: Pick<ReturnType<typeof createUiControlDelivery>, "captureDelivered">,
  authorizeResources?: (scopes: readonly SystemWindowReadScope[]) => Promise<boolean>) {
  return async (raw: unknown, authority: SystemWindowContentsReadAuthority): Promise<SystemWindowSavedContents | undefined> => {
    try {
      if (types.isProxy(authority)) return;
      const input = readSavedContentsRequest(copyRequest(raw)); if (!input) return;
      const given = readStrictPassiveRecord(authority, ["target", "context", "isCurrent", "stillAllowed"]);
      if (types.isProxy(given.context)) return;
      const actor = readStrictPassiveRecord(given.context, ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"]);
      const execute = original(owner, "execute"), capture = original(delivery, "captureDelivered");
      const fence = original(authority, "isCurrent"), policy = original(authority, "stillAllowed");
      const same = () => {
        if (types.isProxy(authority) || types.isProxy(given.context)) return false;
        const next = readStrictPassiveRecord(authority, ["target", "context", "isCurrent", "stillAllowed"]);
        const who = readStrictPassiveRecord(given.context, ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"]);
        return next.target === given.target && next.context === given.context && next.isCurrent === given.isCurrent &&
          next.stillAllowed === given.stillAllowed && Object.keys(actor).length === Object.keys(who).length &&
          Object.keys(actor).every(key => actor[key] === who[key]) && execute.same() && capture.same() && fence.same() && policy.same();
      };
      const binding = captureUiPresentationLeaseBinding(given.target as never, () => {
        if (!same()) return false;
        const value = fence.call();
        if (types.isPromise(value)) void Promise.prototype.then.call(value, () => undefined, () => undefined);
        return value === true && same();
      });
      if (!binding || actor.workspaceId !== binding.target.workspaceId || !sameUiControlLease(binding.target, input.target)) return;
      const proof = capture.call(input.target, input.sequence, input.commandId) as ReturnType<ReturnType<typeof createUiControlDelivery>["captureDelivered"]>;
      if (!proof || !sameUiControlLease(proof.command.target, binding.target)) return;
      const intent = readUiPresentationIntent(copyRequest(proof.command.intent));
      if (!intent || !isUiSystemPresentationIntent(intent)) return;
      const selection = intent.action === "show-system-evidence" ? intent.evidenceTarget : intent;
      freeze(selection);
      let live = true;
      let observedScopes: readonly SystemWindowReadScope[] = Object.freeze([]);
      const current = () => {try {return live = live && same() && binding.isCurrent() && proof.isCurrent();} catch {return live = false;}};
      const permitted = async () => {
        if (!current()) return false;
        const value = policy.call();
        if (types.isProxy(value) || value !== true && value !== false && !types.isPromise(value)) return live = false;
        if (await value !== true || !current()) return live = false;
        if (observedScopes.length) {
          if (!authorizeResources || types.isProxy(authorizeResources)) return live = false;
          const allowed = authorizeResources(observedScopes);
          if (types.isProxy(allowed) || !types.isPromise(allowed)) return live = false;
          if (await allowed !== true || !current()) return live = false;
        }
        return live = current();
      };
      if (!await permitted()) return;
      const result = execute.call(selection, {target: binding.target, context: given.context as ApplicationRequestContext,
        isCurrent: current, stillAllowed: () => policy.call() as boolean | Promise<boolean>} satisfies SystemWindowContentsReadAuthority);
      if (types.isProxy(result) || !types.isPromise(result)) return;
      const contents = captureSavedSystemWindowContents(await result, selection, binding.target.workspaceId);
      if (!contents) return;
      observedScopes = savedSystemWindowReadScopes(contents);
      if (!await permitted()) return;
      freeze(contents); return current() ? contents : undefined;
    } catch {return undefined;}
  };
}
