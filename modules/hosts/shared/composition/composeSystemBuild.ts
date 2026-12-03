import type { SystemBuildArtifactPort, SystemBuildHasherPort, SystemBuildImplementationResolverPort, SystemBuildRepositoryPort } from "../../../application/ports/system-build";
import { createDeterministicSystemBuildMaterializer } from "../../../application/services/system-build";
import { ApproveSystemReleaseUseCase, CancelSystemBuildUseCase, CompareSystemReleasesUseCase, ListSystemBuildsUseCase, ListSystemPublicationWorkspaceUseCase, ListSystemReleasesUseCase, PrepareGuidedSystemBuildUseCase, ReadSystemBuildUseCase, ReadSystemReleaseUseCase, RequestGuidedSystemBuildUseCase, RequestSystemBuildUseCase, type GuidedSystemBuildProfile } from "../../../application/use-cases/system-build";
import { createStructuredSystemBuildRepository } from "../../../adapters/persistence/system-build";
import type { StructuredDocumentStore } from "../../../adapters/persistence/shared";
import type { SystemBuilderCompositionRoot } from "./composeSystemBuilder";

export interface ComposeSystemBuildOptions {
  readonly documents: StructuredDocumentStore;
  readonly systemBuilder: SystemBuilderCompositionRoot;
  readonly resolver: SystemBuildImplementationResolverPort;
  readonly artifacts: SystemBuildArtifactPort;
  readonly hasher: SystemBuildHasherPort;
  readonly guidedProfile: GuidedSystemBuildProfile;
  readonly now?: () => string;
}

export function composeSystemBuild(options: ComposeSystemBuildOptions) {
  return composeSystemBuildWithRepository(options, createStructuredSystemBuildRepository(options.documents));
}

/** Trusted host seam only. Ordinary callers retain the original repository.
 * Headless admission intercepts only the original queued write; actual build
 * and artifact work must remain outside its short metadata transaction. */
export function composeSystemBuildWithRepository(options: ComposeSystemBuildOptions, repository: SystemBuildRepositoryPort) {
  const request = new RequestSystemBuildUseCase({
    repository, systems: options.systemBuilder.repository, validator: options.systemBuilder.validator,
    resolver: options.resolver, artifacts: options.artifacts, hasher: options.hasher,
    materializer: createDeterministicSystemBuildMaterializer(),
    modelAuthority: options.systemBuilder.modelAuthority,
    now: options.now,
  });
  const prepare = new PrepareGuidedSystemBuildUseCase(
    options.systemBuilder.repository,
    options.systemBuilder.validator,
    options.guidedProfile,
    options.resolver,
  );
  return {
    repository,
    useCases: {
      request,
      prepare,
      guidedRequest: new RequestGuidedSystemBuildUseCase(
        prepare,
        request,
        options.guidedProfile,
      ),
      cancel: new CancelSystemBuildUseCase(repository, options.now),
      read: new ReadSystemBuildUseCase(repository),
      list: new ListSystemBuildsUseCase(repository),
      approve: new ApproveSystemReleaseUseCase(repository, options.artifacts, options.hasher, options.now),
      readRelease: new ReadSystemReleaseUseCase(repository),
      listReleases: new ListSystemReleasesUseCase(repository),
      publicationWorkspace: new ListSystemPublicationWorkspaceUseCase(
        options.systemBuilder.repository,
        repository,
      ),
      compareReleases: new CompareSystemReleasesUseCase(repository),
    },
  };
}

export type SystemBuildCompositionRoot = ReturnType<typeof composeSystemBuild>;
