import {
  normalizeDownloadModelRequest,
  normalizeModelInventoryRecord,
  type DownloadModelRequest,
  type DownloadModelResult,
} from "../../../contracts/model";
import type { ModelRegistryPort } from "../../ports/model";
import type { PythonRuntimePort } from "../../ports/runtime";

import type {ModelDownloadTasksUseCase, ModelDownloadAuthority} from "./model-download-tasks.use-case";
import type {ModelDownloadWaitPolicy} from "./original-model-download-wait";
import {captureOriginalModelDownloadRequest} from "./original-model-download";

export class DownloadModelUseCase {
  public constructor(private readonly dependencies: {
    originalDownload?: {owner: Pick<ModelDownloadTasksUseCase, "downloadDirect">; authority: ModelDownloadAuthority; wait: ModelDownloadWaitPolicy};
    modelRegistry: ModelRegistryPort;
    modelDownloader: Pick<PythonRuntimePort, "ensureModelDownloaded">;
  }) {}

  public async execute(request: DownloadModelRequest): Promise<DownloadModelResult> {
    if (this.dependencies.originalDownload) {
      const selected = this.dependencies.originalDownload;
      return selected.owner.downloadDirect(captureOriginalModelDownloadRequest(request), selected.authority, selected.wait);
    }
    const normalizedRequest = normalizeDownloadModelRequest(request);
    const download = await this.dependencies.modelDownloader.ensureModelDownloaded({
      provider: "transformers",
      modelId: normalizedRequest.modelId,
      ...(normalizedRequest.revision === undefined ? {} : {revision: normalizedRequest.revision}),
      inferenceMode: normalizedRequest.inferenceMode,
      taskTags: normalizedRequest.taskTags,
      artifactForm: normalizedRequest.artifactForm,
    });

    if (normalizedRequest.revision !== undefined &&
        (download.revision !== normalizedRequest.revision || download.modelId !== normalizedRequest.modelId)) {
      throw new Error("Pinned model download revision could not be confirmed.");
    }
    if (!download.localPath) {
      throw new Error(`Downloaded model ${normalizedRequest.modelId} did not report a local path.`);
    }

    const result = await this.dependencies.modelRegistry.registerDownloadedModel({
      modelRecordId: normalizedRequest.modelRecordId,
      workspaceId: normalizedRequest.workspaceId,
      displayName: normalizedRequest.displayName ?? normalizedRequest.modelId,
      source: "huggingface",
      provider: normalizedRequest.provider,
      modelId: normalizedRequest.modelId,
      localPath: download.localPath,
      artifactForm: normalizedRequest.artifactForm ?? "full-model",
      inferenceMode: normalizedRequest.inferenceMode,
      taskTags: normalizedRequest.taskTags,
      metadata: {
        ...normalizedRequest.metadata,
        download: {
          provider: download.provider,
          ...(normalizedRequest.revision === undefined ? {} : {revision: download.revision}),
          fromCache: download.fromCache,
          downloaded: download.downloaded,
        },
      },
    });

    return {
      model: normalizeModelInventoryRecord(result.model),
      download: {
        ...download,
        localPath: download.localPath,
      },
    };
  }
}
