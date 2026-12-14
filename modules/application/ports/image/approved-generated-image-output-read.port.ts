import type {HeadlessAutomationInvocation} from "../headless-automation";

/** Private file selection supplied by the original task owner, never a client
 * path or permission. Task/actor/client lineage belongs to that owner. */
export interface GeneratedImageOutputInspectionTarget {
  readonly fileName: string;
  readonly subfolder: string;
  readonly width: number;
  readonly height: number;
}

export interface GeneratedImageOutputReadAuthority {
  readonly target: Readonly<GeneratedImageOutputInspectionTarget>;
  readonly authorizeRead: () => Promise<void>;
  readonly assertCurrent: () => void;
}

export interface GeneratedImageOutputInspectionResult {
  readonly mediaType: "image/png";
  readonly width: number;
  readonly height: number;
  readonly byteLength: number;
  readonly sha256: string;
  readonly verification: {
    readonly format: "png-structure-and-scanlines";
    readonly localBytes: "sha256-current-local";
    readonly taskLineage: "owner-required";
    readonly nativeCustody: "not-checked";
  };
}

/** Preparation performs no IO. Retain the exact original invocation before
 * entry. Its settlement covers only this read/decoder, never native task exit,
 * immutable storage, approval, import or cleanup. Unknown close stays held. */
export interface GeneratedImageOutputInspectionPort {
  prepareInspection(target: Readonly<GeneratedImageOutputInspectionTarget>,
    authority: GeneratedImageOutputReadAuthority):
    HeadlessAutomationInvocation<Readonly<GeneratedImageOutputInspectionResult>> | undefined;
}
