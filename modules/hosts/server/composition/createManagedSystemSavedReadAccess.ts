import {types} from "node:util";
import type {WorkspaceAssetAccessPort} from "../../../application/ports/asset/workspace-asset-access.port";
import type {WorkspaceId} from "../../../contracts/workspace";
import {capturePrivateAssetViewMethod} from "../../../application/services/asset/private-asset-view-data";

/** Private Root wiring only. Each unchanged source-owner boundary still admits
 * the original Asset operation, then the original dynamic caller policy. */
export function createManagedSystemSavedReadAccess(workspaceId: WorkspaceId,
  assetAccess: WorkspaceAssetAccessPort, isCurrent: () => boolean,
  callerAllowed: () => boolean | Promise<boolean>) {
  const asset = capturePrivateAssetViewMethod(assetAccess, "authorize");
  const current = () => {try {return isCurrent() === true && asset.same();} catch {return false;}};
  const fail = () => {throw Error("Saved System read access is unavailable.");};
  const workspaceAccess: WorkspaceAssetAccessPort = Object.freeze({
    async authorize(selectedWorkspace: WorkspaceId, operation: string, scope: "asset:read" | "asset:write") {
      if (selectedWorkspace !== workspaceId || scope !== "asset:read" ||
          operation !== "system-window.contents.read" && operation !== "system-window.evidence.read" || !current()) fail();
      const admitted = asset.call(selectedWorkspace, operation, scope);
      if (types.isProxy(admitted) || !types.isPromise(admitted) || await admitted !== undefined || !current()) fail();
      const allowed = callerAllowed();
      if (types.isProxy(allowed) || allowed !== true && allowed !== false && !types.isPromise(allowed) ||
          await allowed !== true || !current()) fail();
    },
  });
  return Object.freeze({current, workspaceAccess});
}
