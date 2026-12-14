import type { ImageAsset } from "../../../contracts/image";
import type { WorkspaceId } from "../../../contracts/workspace";

export interface RegisterImageAssetInput {
  workspaceId: WorkspaceId;
  assetId?: string;
  artifactId: string;
  source: "generated" | "uploaded";
  metadata?: {
    prompt?: string;
    negativePrompt?: string;
    seed?: number;
    model?: string;
    engine?: string;
    workflowTemplateId?: string;
    width?: number;
    height?: number;
    createdAt?: string;
    requestId?: string;
    originalFileName?: string;
  };
}

export interface ImageAssetRegistryPort {
  registerImageAsset(input: RegisterImageAssetInput): Promise<{ assetId: string }>;
  getImageAsset(workspaceId: WorkspaceId, assetId: string): Promise<ImageAsset | null>;
}

/** Caller-owned stable identity for a new record. A collision never adopts or
 * replaces a saved image, even when its bytes or metadata happen to match. */
export interface CreateImageAssetInput extends RegisterImageAssetInput {
  assetId: string;
}

/** Separate conditional creation role. The owning use case must authorize the
 * operation and retain its original publication outcome. Success is an image
 * record acknowledgement, not byte/task/import or recovery authority. */
export interface ImageAssetCreatePort {
  createImageAssetIfAbsent(input: CreateImageAssetInput): Promise<{assetId: string}>;
}
