import type {ModelDownloadSource} from "../../../contracts/model";
import type {WorkspaceId} from "../../../contracts/workspace";
import type {InstalledRuntimeTaskStart} from "../runtime";
import type {CancelRuntimeTaskResult, RuntimeTaskRecord, StartRuntimeTaskResult} from "../../../contracts/runtime";
import type {CompletedModelDownload} from "./model-download-completion.port";

/** Internal host admission, never an API/IPC request or a permission granted by data. */
export interface ApprovedModelSourceDownloadRequest {
  readonly requestId: string;
  readonly workspaceId: WorkspaceId;
  readonly sourceManifest: {readonly source: ModelDownloadSource; readonly manifestDigest: string};
  readonly maximumDurationSeconds: number;
  readonly allowedOrigins: readonly string[];
}
export interface ApprovedModelSourceDownloadControl {
  /** Original host/lease lifetime; business revocation does not grant cleanup authority. */
  readonly isCurrent: () => boolean;
  readonly stillAllowed: () => Promise<boolean>;
}
export interface ApprovedModelSourceDownloadPort {
  /** Explicit installed-only readiness; an unknown start must never be adopted or repeated. */
  startApprovedModelSource(request: ApprovedModelSourceDownloadRequest, control: ApprovedModelSourceDownloadControl): Promise<ApprovedModelSourceDownloadStart>;
}

/** Original host-private result owner; a reusable shared-history ID is not authority. */
export interface ApprovedModelSourceDownloadTask {
  readonly requestId: string;
  readonly workspaceId: WorkspaceId;
  readonly modelId: string;
  readonly revision: string;
  readonly manifestDigest: string;
  readonly read: () => Promise<RuntimeTaskRecord>;
  readonly cancel: () => Promise<CancelRuntimeTaskResult>;
  /** Cached original completion only; never discovers or advances a different task. */
  readonly readCompleted: () => Promise<CompletedModelDownload | undefined>;
  /** Private cache-only original sender/receiver/IO settlement, not status or
   * cancellation acknowledgement. Calling it performs no IO, observation,
   * cleanup or permission renewal. Missing/non-true proof grants no fallback,
   * result/registration rights or authority to release retained file accounting. */
  readonly isSettled?: () => Promise<boolean>;
  /** Separate original physical-metadata refresh. It never reads business data,
   * renews permission, retries issue or cleans files. Requires isSettled. */
  readonly refreshSettlement?: () => Promise<boolean>;
}

/** Historical selected-byte completion only; never current file or save authority. */
export interface ApprovedModelSourceDownloadReview {
  readonly requestId: string;
  readonly workspaceId: WorkspaceId;
  readonly modelId: string;
  readonly revision: string;
  readonly manifestDigest: string;
  readonly format: ModelDownloadSource["format"];
  readonly license: ModelDownloadSource["license"];
  readonly selectedFileCount: number;
  readonly totalBytes: number;
  readonly fromCache: boolean;
  readonly selectedFilesVerification: "verified-at-completion";
  readonly runtimeReadiness: "not-checked";
}
/** Internal cached reference only. Never serialize the path or callback to a
 * client. A future registry transaction still needs separate exact approval and
 * current ModelWrite; this grants no current-file, ownership or loading rights. */
export interface ApprovedModelSourceRegistrationPreparation {
  readonly review: ApprovedModelSourceDownloadReview;
  readonly sourceManifest: ApprovedModelSourceDownloadRequest["sourceManifest"];
  readonly localPath: string;
  readonly storageAuthority: "reference-only";
  readonly isOriginalSourceCurrent: () => boolean;
}
export type ApprovedModelSourceDownloadStart = Exclude<InstalledRuntimeTaskStart, {kind: "accepted"}> |
  {readonly kind: "accepted"; readonly value: StartRuntimeTaskResult; readonly task: ApprovedModelSourceDownloadTask};
