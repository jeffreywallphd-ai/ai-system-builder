import {resolve} from "node:path";
import type {RuntimeInstallerPort} from "../../../application/ports/runtime-installer";
import {DEFAULT_COMFYUI_REPOSITORY_URL} from "../installer/comfyui/createComfyUiRuntimeInstaller";

/** Original managed-source admission only; never install, repair or readiness. */
export async function requireManagedComfyUiInstall(
  installer: Pick<RuntimeInstallerPort, "getInstallStatus">,
  installRoot: string,
  installSourceRef?: string,
): Promise<void> {
  try {
    const requestedRef = installSourceRef?.trim() || undefined;
    const status = await installer.getInstallStatus({
      targetId: "comfyui", installRoot,
      source: {type: "git", repositoryUrl: DEFAULT_COMFYUI_REPOSITORY_URL, ref: requestedRef},
    });
    if (status.status !== "installed" || status.error !== undefined ||
        status.targetId !== "comfyui" || typeof status.installRoot !== "string" ||
        resolve(status.installRoot) !== resolve(installRoot) ||
        status.source?.type !== "git" || status.source.repositoryUrl !== DEFAULT_COMFYUI_REPOSITORY_URL ||
        requestedRef !== undefined && status.requestedRef !== requestedRef) throw new Error("Unconfirmed managed installation");
  } catch {
    throw new Error("ComfyUI automatic setup is disabled. A matching managed installation is required before startup.");
  }
}
