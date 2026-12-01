import {types} from "node:util";
import type {ApplicationRequestContext} from "../../../application/ports";
import type {AssetWindowContents, AssetWindowContentsReadAuthority} from "../../../application/ports/asset/asset-window-contents-read.port";
import type {ReadAssetWindowContentsUseCase} from "../../../application/use-cases/asset/read-asset-window-contents.use-case";
import {capturePrivateAssetViewData, capturePrivateAssetViewMethod, freezePrivateAssetViewData} from "../../../application/services/asset/private-asset-view-data";
import type {createUiControlDelivery} from "../../../application/services/ui-control/ui-control-delivery.service";
import {captureHeadlessAssetPlanningMethod as method, copyHeadlessAssetPlanningData as copy,
  freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {isOrganizationId} from "../../../contracts/organization";
import {isWorkspaceId} from "../../../contracts/workspace";
import {hasKnownPassiveCredential, readStrictPassiveRecord} from "../../../contracts/shared";
import {isDesktopHeadlessClientId, isHeadlessHostIncarnationId, type HeadlessHostIncarnationId,
  headlessAssetWindowReadRequest, readHeadlessAssetWindowPrepared, readHeadlessAssetWindowTarget,
  isUiControlId, readUiPresentationPull, readUiAssetWindowContentsRequest, captureUiPresentationLeaseBinding, sameUiControlLease,
  type HeadlessAssetWindowReadRequest, type HeadlessAssetWindowPrepared} from "../../../contracts/headless";

export type HeadlessAssetWindowAuthority = {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly clientId: string;
  readonly context: ApplicationRequestContext;
  readonly isCurrent: () => boolean;
  readonly stillAllowed: () => boolean | Promise<boolean>;
};

/** The caller supplies the original scoped read broker, not a repository or writer.
 * This private foundation never navigates, mounts an editor or acknowledges UI readiness. */
export function composeHeadlessAssetWindowPreparation(owner: {
  readonly execute: (request: HeadlessAssetWindowReadRequest) => unknown;
}) {
  const execute = method<(request: HeadlessAssetWindowReadRequest) => unknown>(owner, "execute");
  return async (raw: unknown, authority: HeadlessAssetWindowAuthority): Promise<HeadlessAssetWindowPrepared | undefined> => {
    try {
      if (!execute || types.isProxy(authority)) return;
      const given = readStrictPassiveRecord(authority, ["hostIncarnationId", "clientId", "context", "isCurrent", "stillAllowed"]);
      if (types.isProxy(given.context)) return;
      const who = readStrictPassiveRecord(given.context, ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"]);
      const {hostIncarnationId, clientId, context, isCurrent, stillAllowed} = given;
      if (!isHeadlessHostIncarnationId(hostIncarnationId) || !isDesktopHeadlessClientId(clientId) ||
          !isOrganizationId(who.organizationId) || !isWorkspaceId(who.workspaceId) || typeof who.principalId !== "string" ||
          !who.principalId || who.principalId !== who.principalId.trim() || who.principalId.length > 160 ||
          /[\u0000-\u001f\u007f]/.test(who.principalId) || hasKnownPassiveCredential(who.principalId)) return;
      const fence = method<() => unknown>(authority, "isCurrent"), policy = method<() => unknown>(authority, "stillAllowed");
      if (!fence || !policy) return;
      const target = readHeadlessAssetWindowTarget(copy(raw)), request = headlessAssetWindowReadRequest(target, hostIncarnationId, who.workspaceId);
      freeze(target); freeze(request);
      const same = () => {
        if (types.isProxy(authority) || types.isProxy(context)) return false;
        const next = readStrictPassiveRecord(authority, ["hostIncarnationId", "clientId", "context", "isCurrent", "stillAllowed"]),
          actor = readStrictPassiveRecord(context, ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"]);
        return next.hostIncarnationId === hostIncarnationId && next.clientId === clientId && next.context === context &&
          next.isCurrent === isCurrent && next.stillAllowed === stillAllowed && actor.organizationId === who.organizationId &&
          actor.principalId === who.principalId && actor.workspaceId === who.workspaceId;
      };
      const current = () => {
        if (!same()) return false;
        const value = fence();
        if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
        return value === true && same();
      };
      const allowed = async () => {
        if (!current()) return false;
        const value = policy();
        if (types.isProxy(value) || value !== true && value !== false && !types.isPromise(value)) return false;
        return await value === true && current();
      };
      if (!await allowed() || !current()) return;
      const value = execute(request);
      // Reject direct active thenables before Promise resolution can invoke them.
      if (types.isProxy(value) || value !== null && typeof value === "object" && !types.isPromise(value) &&
          Object.getOwnPropertyDescriptor(value, "then")) return;
      const result = types.isPromise(value) ? await value : value;
      const detached = copy(result);
      if (!await allowed()) return;
      const prepared = readHeadlessAssetWindowPrepared(detached, target, hostIncarnationId, who.workspaceId);
      freeze(prepared);
      return current() ? prepared : undefined;
    } catch {return undefined;}
  };
}

/** Interactive-only preparation. The queue, never the caller, selects the Asset. */
export function composeHeadlessAssetWindowDeliveredPreparation(owner: {
  readonly execute: (request: HeadlessAssetWindowReadRequest) => unknown;
}, delivery: Pick<ReturnType<typeof createUiControlDelivery>, "captureDelivered">) {
  const execute = method<(request: HeadlessAssetWindowReadRequest) => unknown>(owner, "execute");
  const capture = method<ReturnType<typeof createUiControlDelivery>["captureDelivered"]>(delivery, "captureDelivered");
  return async (raw: unknown, authority: HeadlessAssetWindowAuthority): Promise<HeadlessAssetWindowPrepared | undefined> => {
    try {
      if (!execute || !capture || types.isProxy(authority)) return;
      const row = readStrictPassiveRecord(copy(raw), ["target", "sequence", "commandId"]);
      const position = readUiPresentationPull({target: row.target, sequence: row.sequence});
      if (Object.keys(row).length !== 3 || !position || !isUiControlId(row.commandId)) return;
      const proof = capture(position.target, position.sequence, row.commandId);
      if (!proof || proof.command.intent.action !== "show-asset") return;
      const given = readStrictPassiveRecord(authority, ["hostIncarnationId", "clientId", "context", "isCurrent", "stillAllowed"]);
      if (types.isProxy(given.context)) return;
      const context = readStrictPassiveRecord(given.context, ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"]);
      if (given.hostIncarnationId !== proof.command.target.hostIncarnationId || context.workspaceId !== proof.command.target.workspaceId) return;
      const prepare = composeHeadlessAssetWindowPreparation({execute(request) {
        if (!proof.isCurrent()) throw new Error("The saved Asset view is unavailable.");
        return execute(request);
      }});
      const result = await prepare(proof.command.intent.assetTarget, authority);
      return proof.isCurrent() ? result : undefined;
    } catch {return undefined;}
  };
}

/** Complete saved contents stay on the private app path, never in broker data. */
export function composeHeadlessAssetWindowDeliveredContents(owner: Pick<ReadAssetWindowContentsUseCase, "execute">,
  delivery: Pick<ReturnType<typeof createUiControlDelivery>, "captureDelivered">) {
  return async (raw: unknown, authority: AssetWindowContentsReadAuthority): Promise<AssetWindowContents | undefined> => {
    try {
      if (types.isProxy(authority)) return;
      const input = readUiAssetWindowContentsRequest(copy(raw)); if (!input) return;
      const given = readStrictPassiveRecord(authority, ["target", "context", "isCurrent", "stillAllowed"]);
      if (types.isProxy(given.context)) return;
      const actor = readStrictPassiveRecord(given.context, ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"]);
      const execute = capturePrivateAssetViewMethod(owner, "execute"), capture = capturePrivateAssetViewMethod(delivery, "captureDelivered");
      const fence = capturePrivateAssetViewMethod(authority, "isCurrent"), policy = capturePrivateAssetViewMethod(authority, "stillAllowed");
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
      if (!binding || !sameUiControlLease(binding.target, input.target)) return;
      const proof = capture.call(input.target, input.sequence, input.commandId) as ReturnType<ReturnType<typeof createUiControlDelivery>["captureDelivered"]>;
      if (!proof || proof.command.intent.action !== "show-asset" || !sameUiControlLease(proof.command.target, binding.target)) return;
      const current = () => same() && binding.isCurrent() && proof.isCurrent();
      const permitted = async () => {
        if (!current()) return false;
        const value = policy.call();
        if (types.isProxy(value) || value !== true && value !== false && !types.isPromise(value)) return false;
        return await value === true && current();
      };
      if (!await permitted() || !current()) return;
      const result = execute.call(proof.command.intent.assetTarget, {target: binding.target, context: given.context as ApplicationRequestContext,
        isCurrent: current, stillAllowed: () => policy.call() as boolean | Promise<boolean>} satisfies AssetWindowContentsReadAuthority);
      if (types.isProxy(result) || !types.isPromise(result)) return;
      const contents = capturePrivateAssetViewData(await result) as AssetWindowContents | undefined;
      if (!contents || contents.workspaceId !== binding.target.workspaceId || contents.effects !== "none" || contents.executionReadiness !== "not-checked" ||
          JSON.stringify(readHeadlessAssetWindowTarget(contents.target)) !== JSON.stringify(proof.command.intent.assetTarget)) return;
      const shape = readStrictPassiveRecord(contents, ["workspaceId", "target", "effects", "executionReadiness", "kind", "view", "plan", "preview"]);
      const selected = proof.command.intent.assetTarget;
      if (selected.kind === "catalog" || selected.kind === "user-library") {
        if (contents.kind !== "definition" || Object.keys(shape).length !== 6 || contents.view.definition.definitionId !== selected.definitionRef.id ||
            contents.view.definition.version !== selected.definitionRef.version) return;
      } else if (selected.kind === "studio-draft") {
        if (contents.kind !== selected.kind || Object.keys(shape).length !== 6 || contents.view.record.workspaceId !== binding.target.workspaceId ||
            contents.view.record.draftId !== selected.draftId || contents.view.record.revision !== selected.expectedRevision) return;
      } else if (selected.kind === "derived-draft") {
        if (contents.kind !== selected.kind || Object.keys(shape).length !== 6 || contents.view.record.workspaceId !== binding.target.workspaceId ||
            contents.view.record.customizationId !== selected.customizationId || contents.view.record.revision !== selected.expectedRevision) return;
      } else if (contents.kind !== selected.kind || Object.keys(shape).length !== (selected.kind === "composition-plan" ? 6 : 7) ||
          !("plan" in contents) || contents.plan.targetWorkspaceId !== binding.target.workspaceId || contents.plan.planId !== selected.planId ||
          contents.plan.updatedAt !== selected.planUpdatedAt) return;
      if (!await permitted() || !current()) return;
      freezePrivateAssetViewData(contents); return current() ? contents : undefined;
    } catch {return undefined;}
  };
}
