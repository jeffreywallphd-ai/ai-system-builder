import {types} from "node:util";
import type {ApplicationRequestContext} from "../../../application/ports";
import type {createUiControlDelivery} from "../../../application/services/ui-control/ui-control-delivery.service";
import {captureHeadlessAssetPlanningMethod as method, copyHeadlessAssetPlanningData as copy,
  freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {isOrganizationId} from "../../../contracts/organization";
import {isWorkspaceId} from "../../../contracts/workspace";
import {hasKnownPassiveCredential, readStrictPassiveRecord} from "../../../contracts/shared";
import {isDesktopHeadlessClientId, isHeadlessHostIncarnationId, type HeadlessHostIncarnationId,
  headlessAssetWindowReadRequest, readHeadlessAssetWindowPrepared, readHeadlessAssetWindowTarget,
  isUiControlId, readUiPresentationPull,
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
