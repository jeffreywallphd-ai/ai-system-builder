import type {ResolveModelCheckpointRequest, ResolveModelCheckpointResult} from "../model/model-checkpoint-resolver.port";
import type {StartRuntimeTaskRequest} from "../../../contracts/runtime";
import type {PreparedRuntimeImageTask, RuntimeImageTaskAdmission} from "../runtime";
import type {HeadlessAutomationInvocation} from "../headless-automation";
import type {RuntimeTaskStatus, StartRuntimeTaskResult} from "../../../contracts/runtime";

/** Fresh trusted authority for one existing-task observation, never a wire grant.
 * It permits no start, installation, import or native-cleanup assertion. */
export interface ApprovedImageTaskObservationAdmission {
  readonly isCurrent: () => boolean;
  readonly authorize: () => Promise<boolean>;
}
export type ApprovedImageTaskObservationResult =
  | {readonly kind: "read"; readonly requestId: string; readonly workspaceId: string; readonly status: RuntimeTaskStatus;
      readonly progress?: {readonly current?: number; readonly total?: number; readonly percent?: number}}
  | {readonly kind: "cancel"; readonly requestId: string; readonly status: RuntimeTaskStatus; readonly cancelled: boolean};
/** Same original start owner and captured runtime, retained only in process.
 * A control's own IO closure does not prove the image task's physical exit. */
export interface ApprovedImageGenerationInvocation extends HeadlessAutomationInvocation<StartRuntimeTaskResult> {
  prepareObservation(action: "read" | "cancel", admission: ApprovedImageTaskObservationAdmission):
    HeadlessAutomationInvocation<ApprovedImageTaskObservationResult> | undefined;
}

/** Trusted original installed-runtime producer, never transport data. It must
 * enforce managed installation and physical readiness without automatic setup,
 * repair or ordinary activation. The original returned task owns all lifetime
 * evidence. Absent support cannot fall back to normal image preparation. */
export interface InstalledImageTaskPreparationPort {
  prepareImageTask(request: StartRuntimeTaskRequest, admission: RuntimeImageTaskAdmission): Promise<PreparedRuntimeImageTask | undefined>;
}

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
  readonly originalCheckpointSource?: OriginalApprovedImageCheckpointSource;
}

/** Private same-original pair, never serialized or reconstructed from status.
 * The resolver must be the exact admission callback. The synchronous witness
 * reads cached closure facts only; it runs no policy, IO, cleanup or runtime.
 * True covers this source's handles and owned staging, not native execution. */
export interface OriginalApprovedImageCheckpointSource {
  readonly resolveCheckpoint: ApprovedImageGenerationAdmission["resolveCheckpoint"];
  readonly isResolutionSettled: () => boolean;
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

/** Original process-local inspector closure, independent of request outcome.
 * False/unknown must remain retained; it proves neither immutable custody nor
 * generation readiness. Existing generic inspectors grant no such proof. */
export interface OriginalImageCheckpointInspectionPort extends ImageCheckpointInspectionPort {
  isInspectionSettled(): boolean;
}
