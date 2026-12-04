import {types} from "node:util";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {createStructuredSystemBuilderRepository} from "../../../adapters/persistence/system-builder";
import {createStructuredSystemBuildRepository} from "../../../adapters/persistence/system-build";
import type {WorkspaceAssetAccessPort} from "../../../application/ports/asset/workspace-asset-access.port";
import type {SystemBuildArtifactPort} from "../../../application/ports/system-build";
import type {SystemWindowResourceAccessPort} from "../../../application/ports/system-builder/system-window-contents-read.port";
import type {SystemWindowArtifactReadAccessPort, SystemWindowEvidenceArtifactReadPort} from "../../../application/ports/system-builder/system-window-evidence-contents-read.port";
import {ReadSystemWindowContentsUseCase} from "../../../application/use-cases/system-builder/read-system-window-contents.use-case";
import {ReadSystemWindowEvidenceContentsUseCase} from "../../../application/use-cases/system-builder/read-system-window-evidence-contents.use-case";
import {capturePrivateAssetViewMethod} from "../../../application/services/asset/private-asset-view-data";
import {isOrganizationId, type OrganizationId} from "../../../contracts/organization";

/** Original scoped readers only. No store, resolver or runtime initialization. */
export function composeSystemWindowEvidenceContents(options: {
  readonly documents: StructuredDocumentStore; readonly organizationId: OrganizationId;
  readonly workspaceAccess: WorkspaceAssetAccessPort; readonly resourceAccess: SystemWindowResourceAccessPort;
  readonly artifacts?: Pick<SystemBuildArtifactPort, "readVerified">; readonly artifactAccess?: SystemWindowArtifactReadAccessPort;
}) {
  const {documents, organizationId, workspaceAccess, resourceAccess} = options;
  if (!isOrganizationId(organizationId) || documents.organizationId !== undefined && documents.organizationId !== organizationId)
    throw Error("Saved System evidence is unavailable.");
  const partition = documents.forOrganization(organizationId);
  if (partition.organizationId !== organizationId) throw Error("Saved System evidence is unavailable.");
  const originalSystems = createStructuredSystemBuilderRepository(partition), originalBuilds = createStructuredSystemBuildRepository(partition);
  const systems = new ReadSystemWindowContentsUseCase({organizationId, workspaceAccess, resourceAccess,
    allowHistoricalRevision: true, readers: {readRecord: originalSystems.readRecord.bind(originalSystems), readRevision: originalSystems.readRevision.bind(originalSystems)}});
  const captured = options.artifacts === undefined ? undefined : capturePrivateAssetViewMethod(options.artifacts, "readVerified");
  const capturedAccess = options.artifactAccess === undefined ? undefined : capturePrivateAssetViewMethod(options.artifactAccess, "authorize");
  const artifacts: SystemWindowEvidenceArtifactReadPort | undefined = captured ? Object.freeze({
    isCurrent: () => captured.same() && (!capturedAccess || capturedAccess.same()),
    async readVerified<T>(...args: Parameters<SystemBuildArtifactPort["readVerified"]>): Promise<T> {
      if (!captured.same()) throw Error("Saved System evidence is unavailable.");
      const pending = captured.call(...args);
      if (types.isProxy(pending) || !types.isPromise(pending)) throw Error("Saved System evidence is unavailable.");
      const result = await pending;
      if (!captured.same()) throw Error("Saved System evidence is unavailable.");
      return result as T;
    },
  }) : undefined;
  // This policy is called again after the final source reads. Keep the raw
  // artifact identity observable even after its readonly projection settles.
  const artifactAccess: SystemWindowArtifactReadAccessPort | undefined = captured && capturedAccess ? Object.freeze({
    async authorize(workspaceId: Parameters<SystemWindowArtifactReadAccessPort["authorize"]>[0]) {
      if (!captured.same() || !capturedAccess.same()) throw Error("Saved System evidence is unavailable.");
      const pending = capturedAccess.call(workspaceId);
      if (types.isProxy(pending) || !types.isPromise(pending)) throw Error("Saved System evidence is unavailable.");
      const result = await pending;
      if (result !== undefined || !captured.same() || !capturedAccess.same()) throw Error("Saved System evidence is unavailable.");
    },
  }) : undefined;
  return new ReadSystemWindowEvidenceContentsUseCase({organizationId, workspaceAccess, systems: {execute: systems.execute.bind(systems)},
    builds: {readBuild: originalBuilds.readBuild.bind(originalBuilds), readRelease: originalBuilds.readRelease.bind(originalBuilds)}, artifacts, artifactAccess});
}
