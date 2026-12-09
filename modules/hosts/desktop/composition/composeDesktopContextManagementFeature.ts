import type {ApprovedContextEmbeddingModelResolverPort} from "../../../application/ports/context-management";
import {composeOrdinaryContextGeneration,
  type OrdinaryContextGenerationAdmission} from "../../shared/composition/composeOrdinaryContextGeneration";

export interface ComposeDesktopContextManagementFeatureOptions {
  readonly artifacts: any;
  readonly runtime: any;
  readonly workspaceRepository?: any;
  readonly workspaceAuthorization?: any;
  readonly now?: () => string;
  readonly embeddingModels?: ApprovedContextEmbeddingModelResolverPort;
  readonly ordinaryContextGenerationAdmission?: OrdinaryContextGenerationAdmission;
  readonly ordinaryContextOperationAdmission?: OrdinaryContextGenerationAdmission;
}

export function composeDesktopContextManagementFeature(
  options: ComposeDesktopContextManagementFeatureOptions,
): any {
  return composeOrdinaryContextGeneration({generation: {
    resultBytes: options.artifacts.contextResultBytes,
    resultSource: options.artifacts.contextResultSource,
    embeddingModels: options.embeddingModels,
    runtimeTaskRegistry: options.runtime.runtimeTaskRegistry,
    taskReconciler: options.runtime.taskReconciler,
    storageBindings: options.artifacts.artifactBindings,
    storage: options.artifacts.storage,
    artifactCatalog: options.artifacts.artifactCatalog,
    taskPowerLifecycle: options.runtime.taskPowerLifecycle,
    workspaceRepository: options.workspaceRepository,
    workspaceAuthorization: options.workspaceAuthorization,
    now: options.now,
  }, deleteArtifact: options.artifacts.deleteRegisteredArtifactUseCase,
    readOrdinaryAdmission: () => options.ordinaryContextGenerationAdmission,
    readOrdinaryOperationAdmission: () => options.ordinaryContextOperationAdmission});
}
