import type {HeadlessSystemTestReport, SystemWindowEvidenceTarget} from "../../../contracts/headless";
import type {SystemBuildArtifactDescriptor, SystemBuildRecord, SystemRelease} from "../../../contracts/system-build";
import type {WorkspaceId} from "../../../contracts/workspace";
import type {SystemWindowContents, SystemWindowTarget, SystemWindowContentsReadAuthority} from "./system-window-contents-read.port";
import type {SystemBuildArtifactPort} from "../system-build";

/** A readonly projection can retain the supplied owner's identity privately. */
export type SystemWindowEvidenceArtifactReadPort = Pick<SystemBuildArtifactPort, "readVerified"> & {
  readonly isCurrent?: () => boolean;
};

/** Private interactive read right, separate from approval and execution. */
export interface SystemWindowArtifactReadAccessPort {
  authorize(workspaceId: WorkspaceId): Promise<void>;
}
type Base = Omit<SystemWindowContents, "target"> & {
  readonly target: SystemWindowEvidenceTarget;
};
export type SystemWindowEvidenceContents = Base & (
  | {readonly kind: "build"; readonly build: SystemBuildRecord; readonly artifactIntegrity: "not-checked"}
  | {readonly kind: "release"; readonly build: SystemBuildRecord; readonly release: SystemRelease; readonly artifactIntegrity: "not-checked"}
  | {readonly kind: "test"; readonly build: SystemBuildRecord; readonly testTaskId: string;
      readonly report: HeadlessSystemTestReport; readonly evidence: SystemBuildArtifactDescriptor; readonly artifactIntegrity: "selected-evidence-verified"}
);

/** Private inbound read owner; selectors are data, never permission grants. */
export type SystemWindowSavedTarget = SystemWindowTarget | SystemWindowEvidenceTarget;
export type SystemWindowSavedContents = SystemWindowContents | SystemWindowEvidenceContents;
export type SystemWindowReadScope = "model:read" | "artifact:read";
export interface SystemWindowSavedContentsReadPort {
  execute(raw: unknown, authority: SystemWindowContentsReadAuthority): Promise<SystemWindowSavedContents | undefined>;
}
