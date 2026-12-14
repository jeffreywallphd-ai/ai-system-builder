import type {ApprovedImageTaskObservationAdmission} from "./approved-image-generation.port";
import type {GeneratedImageOutputInspectionResult, GeneratedImageOutputInspectionTarget} from "./approved-generated-image-output-read.port";

/** Fresh current read authority, not an import decision or native-task lease. */
export type ApprovedImageOutputReviewAdmission = ApprovedImageTaskObservationAdmission;

/** Private original application result. File selection stays inside trusted
 * composition; public review must project only the safe image facts. */
export interface OriginalApprovedImageOutputReviewResult {
  readonly requestId: string;
  readonly workspaceId: string;
  readonly images: readonly {
    readonly source: Readonly<GeneratedImageOutputInspectionTarget>;
    readonly image: Readonly<GeneratedImageOutputInspectionResult>;
  }[];
}
