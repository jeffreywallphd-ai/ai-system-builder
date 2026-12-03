import {createHash} from "node:crypto";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import type {WorkspaceAssetAccessPort} from "../../../application/ports/asset/workspace-asset-access.port";
import {PrepareHeadlessSystemBuildUseCase, type HeadlessSystemBuildResourceObserver} from "../../../application/use-cases/system-build/headless-system-build-preparation.use-case";
import {captureHeadlessSystemBuildProfile} from "../../../application/use-cases/system-build/headless-build-profile";
import type {GuidedSystemBuildProfile} from "../../../application/use-cases/system-build";
import type {HeadlessSystemBuildScope} from "../../../contracts/headless";
import {composeHeadlessSystemLifecycleInputs} from "./headlessSystemLifecycleInputs";

/** Private no-effects preparation. Roots supply existing authorization; missing
 * configuration is not advertised as an executable build capability. */
export function composeHeadlessSystemBuildPreparation(options: {
  readonly documents: StructuredDocumentStore;
  readonly definitionDocuments?: StructuredDocumentStore;
  readonly rootDirectory: string;
  readonly profile: GuidedSystemBuildProfile;
  readonly workspaceAccess: WorkspaceAssetAccessPort;
  readonly buildAccess: {authorize(workspaceId: Parameters<HeadlessSystemBuildResourceObserver>[0], scopes: readonly HeadlessSystemBuildScope[]): Promise<boolean>};
  readonly resourceAccess: {authorize: HeadlessSystemBuildResourceObserver};
}) {
  const profile = captureHeadlessSystemBuildProfile(options);
  const {documents, definitionDocuments, rootDirectory, workspaceAccess, buildAccess, resourceAccess} = options;
  const organizationId = documents.organizationId;
  if (!organizationId) throw new Error("System build preparation requires an organization partition.");
  return new PrepareHeadlessSystemBuildUseCase({organizationId, profile, workspaceAccess, buildAccess, resourceAccess,
    getInputs(capturedProfile, authorizeResource) {
      return composeHeadlessSystemLifecycleInputs({documents, definitionDocuments, rootDirectory, workspaceAccess, profile: capturedProfile, authorizeResource});
    }, digest(value) {return createHash("sha256").update(value).digest("hex");}});
}
