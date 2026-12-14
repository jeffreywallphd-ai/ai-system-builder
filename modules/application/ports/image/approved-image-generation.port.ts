import type {ResolveModelCheckpointRequest, ResolveModelCheckpointResult} from "../model/model-checkpoint-resolver.port";

/** Trusted host/application capability, never request JSON or a boolean grant.
 * The exact approved-plan owner supplies current actor/client/workspace/Model
 * policy and an exact registered-checkpoint resolver. The resolver must invoke
 * authorize, then assertCurrent synchronously at its own file/runtime effect
 * handoffs and verify source bytes;
 * the ordinary label/filename-based resolver cannot satisfy this contract. */
export interface ApprovedImageGenerationAdmission {
  readonly isCurrent: () => boolean;
  readonly authorize: () => Promise<boolean>;
  readonly resolveCheckpoint: (request: Readonly<ResolveModelCheckpointRequest>, fence: ApprovedImageGenerationFence) => Promise<ResolveModelCheckpointResult>;
}

export interface ApprovedImageGenerationFence {
  readonly authorize: () => Promise<void>;
  /** Call in the effect's own continuation after authorize and immediately
   * before the handoff. A check inside an awaited helper is insufficient. */
  readonly assertCurrent: () => void;
}

/** Private read-only selection. A target is data; original ModelRead callbacks
 * supply authority. Hosts keep one inspector and retain uncertain read closure. */
export interface ImageCheckpointInspectionTarget {
  readonly workspaceId: string;
  readonly modelRecordId: string;
  readonly updatedAt: string;
  readonly fileName: string;
}

export interface ImageCheckpointInspectionAuthority {
  readonly target: Readonly<ImageCheckpointInspectionTarget>;
  readonly authorizeRead: () => Promise<void>;
  readonly assertCurrent: () => void;
}

export interface ImageCheckpointInspectionResult extends ImageCheckpointInspectionTarget {
  readonly byteLength: number;
  readonly sha256: string;
  readonly verification: {
    readonly localBytes: "sha256-current-local";
    readonly header: "safetensors-header-inspected";
    readonly supplier: "not-checked";
    readonly runtimeReadiness: "not-checked";
    readonly nativeCustody: "not-checked";
  };
}

export interface ImageCheckpointInspectionPort {
  inspectCheckpoint(target: Readonly<ImageCheckpointInspectionTarget>,
    authority: ImageCheckpointInspectionAuthority): Promise<Readonly<ImageCheckpointInspectionResult>>;
}
