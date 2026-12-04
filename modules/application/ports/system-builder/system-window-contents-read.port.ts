import type {ApplicationRequestContext} from "..";
import type {HeadlessSystemResourceReference, UiPresentationIntent, UiPresentationLeaseBinding} from "../../../contracts/headless";
import type {SystemBuilderRecord, SystemBuilderRevision} from "../../../contracts/system-builder";
import type {WorkspaceId} from "../../../contracts/workspace";
import type {SystemBuilderRepositoryPort} from "./system-builder-repository.port";

export type SystemWindowTarget = Extract<UiPresentationIntent,
  {action: "open-system" | "select-component" | "show-validation"}>;

/** Original point readers only. No writer, listing, compiler or runtime port. */
export type SystemWindowContentsReadPort = Pick<SystemBuilderRepositoryPort, "readRecord" | "readRevision">;
export interface SystemWindowResourceAccessPort {
  authorize(workspaceId: WorkspaceId, resource: HeadlessSystemResourceReference): Promise<void>;
}
export type SystemWindowContentsReadAuthority = UiPresentationLeaseBinding & {
  readonly context: ApplicationRequestContext;
  readonly stillAllowed: () => boolean | Promise<boolean>;
};

/** Complete data for the private app view. Never broker context or permission. */
export interface SystemWindowContents {
  readonly workspaceId: WorkspaceId;
  readonly target: SystemWindowTarget;
  readonly effects: "none";
  readonly executionReadiness: "not-checked";
  readonly record: SystemBuilderRecord;
  readonly revision: SystemBuilderRevision;
}

// Same bounded body size as existing complete private saved-Asset views.
export const SYSTEM_WINDOW_CONTENTS_MAX_BYTES = 8 * 1024 * 1024;
