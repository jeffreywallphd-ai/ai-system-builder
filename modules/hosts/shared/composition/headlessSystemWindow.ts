import {types} from "node:util";
import type {ApplicationRequestContext} from "../../../application/ports";
import {SYSTEM_WINDOW_CONTENTS_MAX_BYTES, type SystemWindowContents, type SystemWindowContentsReadAuthority} from "../../../application/ports/system-builder/system-window-contents-read.port";
import type {ReadSystemWindowContentsUseCase} from "../../../application/use-cases/system-builder/read-system-window-contents.use-case";
import {capturePrivateAssetViewData as copy, capturePrivateAssetViewMethod as original,
  freezePrivateAssetViewData as freeze} from "../../../application/services/asset/private-asset-view-data";
import {copyHeadlessAssetPlanningData as copyRequest} from "../../../application/use-cases/asset/headless-asset-planning-data";
import type {createUiControlDelivery} from "../../../application/services/ui-control/ui-control-delivery.service";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {captureUiPresentationLeaseBinding, sameUiControlLease, readUiPresentationIntent,
  readUiAssetWindowContentsRequest as readSavedContentsRequest} from "../../../contracts/headless";

/** The existing private three-field envelope selects a delivered position,
 * never a caller-supplied System. No public operation or renderer is enabled. */
export function composeHeadlessSystemWindowDeliveredContents(owner: Pick<ReadSystemWindowContentsUseCase, "execute">,
  delivery: Pick<ReturnType<typeof createUiControlDelivery>, "captureDelivered">) {
  return async (raw: unknown, authority: SystemWindowContentsReadAuthority): Promise<SystemWindowContents | undefined> => {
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
      const selection = readUiPresentationIntent(copyRequest(proof.command.intent));
      if (!selection || selection.action !== "open-system" && selection.action !== "select-component" && selection.action !== "show-validation") return;
      freeze(selection);
      let live = true;
      const current = () => {try {return live = live && same() && binding.isCurrent() && proof.isCurrent();} catch {return live = false;}};
      const permitted = async () => {
        if (!current()) return false;
        const value = policy.call();
        if (types.isProxy(value) || value !== true && value !== false && !types.isPromise(value)) return live = false;
        return live = await value === true && current();
      };
      if (!await permitted()) return;
      const result = execute.call(selection, {target: binding.target, context: given.context as ApplicationRequestContext,
        isCurrent: current, stillAllowed: () => policy.call() as boolean | Promise<boolean>} satisfies SystemWindowContentsReadAuthority);
      if (types.isProxy(result) || !types.isPromise(result)) return;
      const contents = copy(await result) as SystemWindowContents | undefined;
      if (!contents) return;
      const shape = readStrictPassiveRecord(contents, ["workspaceId", "target", "effects", "executionReadiness", "record", "revision"]);
      const returnedTarget = readUiPresentationIntent(copyRequest(contents.target));
      if (Object.keys(shape).length !== 6 || contents.workspaceId !== binding.target.workspaceId || contents.effects !== "none" ||
          contents.executionReadiness !== "not-checked" || JSON.stringify(returnedTarget) !== JSON.stringify(selection) ||
          contents.record?.targetWorkspaceId !== binding.target.workspaceId || contents.record.systemId !== selection.systemId ||
          contents.record.currentRevisionId !== selection.revisionId || contents.record.status === "archived" || contents.record.archivedAt !== undefined ||
          contents.revision?.targetWorkspaceId !== binding.target.workspaceId || contents.revision.systemId !== selection.systemId ||
          contents.revision.revisionId !== selection.revisionId || !Array.isArray(contents.revision.instances) ||
          selection.action === "select-component" && !contents.revision.instances.some(item => item.instanceId === selection.instanceId) ||
          new TextEncoder().encode(JSON.stringify(contents)).byteLength > SYSTEM_WINDOW_CONTENTS_MAX_BYTES) return;
      if (!await permitted()) return;
      freeze(contents); return current() ? contents : undefined;
    } catch {return undefined;}
  };
}
