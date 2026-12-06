import {types} from "node:util";
import type {SystemWindowContentsReadAuthority} from "../../../application/ports/system-builder/system-window-contents-read.port";
import {capturePrivateAssetViewMethod} from "../../../application/services/asset/private-asset-view-data";

/** The owned predicate is the host's private lexical closure, not caller code.
 * Deduplicate only its exact own-method alias; never retain a policy result. */
export function createManagedSystemWindowReadPermission(scope: Pick<SystemWindowContentsReadAuthority, "stillAllowed">,
  owned: () => boolean | Promise<boolean>, current: () => boolean) {
  if (typeof owned !== "function" || types.isProxy(owned) || typeof current !== "function" || types.isProxy(current))
    throw Error("The original System read permission is unavailable.");
  const delegated = capturePrivateAssetViewMethod(scope, "stillAllowed");
  const identical = Object.getOwnPropertyDescriptor(scope, "stillAllowed")?.value === owned;
  const same = () => {try {return current() === true && delegated.same();} catch {return false;}};
  const check = async (call: () => unknown) => {
    const pending = call();
    if (types.isProxy(pending) || pending !== true && pending !== false && !types.isPromise(pending)) return false;
    return await pending === true && same();
  };
  return async () => {
    try {
      if (!same() || !await check(() => delegated.call())) return false;
      return identical || await check(owned);
    } catch {return false;}
  };
}
