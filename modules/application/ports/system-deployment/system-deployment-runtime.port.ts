import type {
  SystemDeployment,
  SystemDeploymentDiagnostic,
  SystemDeploymentHealth,
  SystemDeploymentLaunchDescriptor,
  SystemDeploymentRun,
  SystemDeploymentRuntimeKind,
  SystemRuntimeProfileId,
} from "../../../contracts/system-deployment";
import type {HeadlessAutomationInvocation} from "../headless-automation";

export type SystemDeploymentRuntimeOperation = "inspect" | "activate" | "deactivate" | "health" | "start" | "cancel";

export interface SystemDeploymentRuntimeReadiness {
  readonly ready: boolean;
  readonly diagnostics: readonly SystemDeploymentDiagnostic[];
}

export interface SystemDeploymentRuntimeRunResult {
  readonly status: "running" | "succeeded" | "failed";
  readonly diagnostics: readonly SystemDeploymentDiagnostic[];
  readonly runtimeKind?: SystemDeploymentRuntimeKind;
  readonly launchDescriptor?: SystemDeploymentLaunchDescriptor;
  readonly durationMilliseconds?: number;
  readonly outputBytes?: number;
}

export interface SystemDeploymentRuntimePort {
  /** Private inert original ownership only. A running DTO is not completion.
   * Each adapter must retain its own native/cleanup lifetime, if it has one. */
  prepareOriginalSystemRuntimeInvocation?<Operation extends SystemDeploymentRuntimeOperation>(operation: Operation,
    ...args: Parameters<SystemDeploymentRuntimePort[Operation]>):
    HeadlessAutomationInvocation<Awaited<ReturnType<SystemDeploymentRuntimePort[Operation]>>> | undefined;
  inspect(
    deployment: Pick<
      SystemDeployment,
      | "runtimeProfileId"
      | "referenceRuntimeKind"
      | "deploymentProfile"
      | "compatibility"
      | "policy"
    >,
  ): Promise<SystemDeploymentRuntimeReadiness>;
  activate(deployment: SystemDeployment): Promise<SystemDeploymentHealth>;
  deactivate(deployment: SystemDeployment): Promise<void>;
  health(deployment: SystemDeployment): Promise<SystemDeploymentHealth>;
  start(
    deployment: SystemDeployment,
    run: SystemDeploymentRun,
  ): Promise<SystemDeploymentRuntimeRunResult>;
  cancel(deployment: SystemDeployment, run: SystemDeploymentRun): Promise<void>;
  supportsRuntimeProfile(profileId: SystemRuntimeProfileId): boolean;
}
