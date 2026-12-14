export {requireManagedComfyUiInstall} from "../../adapters/runtime/comfyui/requireManagedComfyUiInstall";

/** Restricts automatic startup effects; explicit installer operations stay separate. */
export function resolveComfyUiAutoInstall(
  environment: { COMFYUI_AUTO_INSTALL?: string },
): boolean {
  const value = environment.COMFYUI_AUTO_INSTALL;
  if (value === undefined || value === "1") return true;
  if (value === "0") return false;
  // Do not include an untrusted environment value in diagnostics.
  throw new Error("COMFYUI_AUTO_INSTALL must be 0 or 1 when configured.");
}
