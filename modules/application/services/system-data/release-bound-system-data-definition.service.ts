import type {SystemBuildArtifactPort, SystemBuildRepositoryPort} from "../../ports/system-build";
import type {SystemDataReleaseDefinitionPort, SystemDataResolvedDefinition} from "../../ports/system-data";
import type {SystemReleaseId} from "../../../contracts/system-build";
import type {WorkspaceId} from "../../../contracts/workspace";
import {parseSystemDataManifest} from "./system-data-manifest-parser.service";

export class ReleaseBoundSystemDataDefinitionService implements SystemDataReleaseDefinitionPort {
  public constructor(
    private readonly builds: Pick<SystemBuildRepositoryPort, "readRelease">,
    private readonly artifacts: Pick<SystemBuildArtifactPort, "readVerified">,
  ) {}

  public async resolve(
    workspaceId: WorkspaceId,
    releaseId: SystemReleaseId,
    entityType: string,
    options?: { readonly formInstanceId: string },
  ): Promise<SystemDataResolvedDefinition | undefined> {
    try {
      const release = await this.builds.readRelease(workspaceId, releaseId);
      if (!release || release.targetWorkspaceId !== workspaceId) return undefined;
      const manifest = release.artifacts.filter((item) => item.kind === "manifest");
      if (manifest.length !== 1) return undefined;
      const bytes = await this.artifacts.readVerified<Uint8Array>(workspaceId, manifest[0]);
      return parseSystemDataManifest(workspaceId, releaseId, entityType, new TextDecoder().decode(bytes), options);
    } catch {
      return undefined;
    }
  }
}
