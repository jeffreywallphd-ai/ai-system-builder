import type { LoggingPort } from "../../../application/ports/logging";
import type { createPythonRuntimeStartupDiagnostics } from "../../../adapters/runtime/python";
import type { DesktopPythonRuntimeLogEntry } from "../../../contracts/ipc";
import { PYTHON_RUNTIME_DATASET_PREPARATION_REQUIRED_CAPABILITIES } from "../../../contracts/runtime";
import {
  classifyPythonRuntimeStdioLogLevel,
  shouldPreparePythonRuntimeWorkerDependencies,
  type DesktopPythonRuntimeFeature,
} from "./desktopPythonRuntimeHelpers";
import { resolveDesktopPythonRuntimeLaunch, type DesktopPythonRuntimeLaunch } from "./desktopPythonRuntimeInstallation";
import type {DesktopHeadlessTrainingWorkerProfile} from "./composeDesktopHeadlessTraining";
import {copyHeadlessTrainingPlanInput} from "../../shared/composition/headlessTrainingPlanInputs";
import {readStrictPassiveRecord} from "../../../contracts/shared";

const PYTHON_RUNTIME_STARTUP_TIMEOUT_MS_DEFAULT = 60_000;

export interface ComposeDesktopPythonRuntimeFeatureOptions {
  launch?: DesktopPythonRuntimeLaunch;
  /** Original host-lifetime policy, used only for explicit bounded training. */
  boundedLocalWorkerResourceProfile?: DesktopHeadlessTrainingWorkerProfile;
  startupDiagnostics?: ReturnType<typeof createPythonRuntimeStartupDiagnostics>;
  loggingPort: LoggingPort;
  now: () => string;
  runtimeLogs: DesktopPythonRuntimeLogEntry[];
  recordRuntimeLog: (
    entry: Omit<DesktopPythonRuntimeLogEntry, "timestamp"> & {
      timestamp?: string;
    },
  ) => void;
}

export async function composeDesktopPythonRuntimeFeature(
  options: ComposeDesktopPythonRuntimeFeatureOptions,
): Promise<DesktopPythonRuntimeFeature> {
  // Capture before endpoint selection waits. This is separate from the native
  // default profile: ordinary startup must retain its existing behavior.
  const field = Object.getOwnPropertyDescriptor(options, "boundedLocalWorkerResourceProfile");
  if (field && !("value" in field) || !field && "boundedLocalWorkerResourceProfile" in options)
    throw new Error("Training resource configuration is unavailable.");
  const boundedLocalWorkerResourceProfile = field?.value === undefined ? undefined
    : Object.freeze(readStrictPassiveRecord(copyHeadlessTrainingPlanInput(field.value), ["schema", "profileId",
      "processMemoryBytes", "jobMemoryBytes", "maximumActiveProcesses", "maximumDurationMs", "observationMs"])) as unknown as DesktopHeadlessTrainingWorkerProfile;
  const {
    createPythonRuntimeAdapterFoundation,
    ensurePythonRuntimeContextDependencies,
    ensurePythonRuntimeModelTrainingDependencies,
    preparePythonRuntimeEnvironment,
    createPythonRuntimeStartupDiagnostics,
    checkPythonRuntimeInstallationAsync,
    selectPythonRuntimeLoopbackEndpoint,
  } = await import("../../../adapters/runtime/python");
  const diagnostics = options.startupDiagnostics ?? createPythonRuntimeStartupDiagnostics();
  const environment = { ...process.env };
  const pythonRuntimeEndpoint = await selectPythonRuntimeLoopbackEndpoint({ env: environment });
  const configuredPythonRuntimeStartupTimeoutMs = Number(
    environment.PYTHON_RUNTIME_STARTUP_TIMEOUT_MS,
  );
  const pythonRuntimeStartupTimeoutMs =
    Number.isFinite(configuredPythonRuntimeStartupTimeoutMs) &&
    configuredPythonRuntimeStartupTimeoutMs > 0
      ? configuredPythonRuntimeStartupTimeoutMs
      : PYTHON_RUNTIME_STARTUP_TIMEOUT_MS_DEFAULT;
  const pythonRuntimeEnvironment = {
    ...environment,
    PYTHON_RUNTIME_HOST: pythonRuntimeEndpoint.host,
    PYTHON_RUNTIME_PORT: pythonRuntimeEndpoint.port,
    ...(environment.HF_HUB_DISABLE_XET
      ? { HF_HUB_DISABLE_XET: environment.HF_HUB_DISABLE_XET }
      : {}),
    HF_HUB_DISABLE_SYMLINKS_WARNING:
      environment.HF_HUB_DISABLE_SYMLINKS_WARNING ?? "1",
  };
  const { command: pythonRuntimeCommand, cwd: pythonRuntimeWorkerDirectory, args } =
    options.launch ?? resolveDesktopPythonRuntimeLaunch();
  const shouldPrepareDependencies =
    shouldPreparePythonRuntimeWorkerDependencies(pythonRuntimeCommand);
  const foundation = createPythonRuntimeAdapterFoundation({
    client: { baseUrl: pythonRuntimeEndpoint.baseUrl },
    supervisor: {
      ...(boundedLocalWorkerResourceProfile ? {boundedLocalWorkerResourceProfile} : {}),
      command: pythonRuntimeCommand,
      args: [...args],
      cwd: pythonRuntimeWorkerDirectory,
      env: pythonRuntimeEnvironment,
      startupTimeoutMs: pythonRuntimeStartupTimeoutMs,
      requiredCapabilities:
        PYTHON_RUNTIME_DATASET_PREPARATION_REQUIRED_CAPABILITIES,
      onStartupEvent: diagnostics.event,
      async verifyRuntimeEnvironment(context) {
        if (!context.cwd) return false;
        return await checkPythonRuntimeInstallationAsync({command: context.command, cwd: context.cwd, env: context.env}) === "ready";
      },
      ...(shouldPrepareDependencies
        ? {
            async prepareRuntimeEnvironment(context: {
              command: string;
              args: readonly string[];
              cwd?: string;
              env?: NodeJS.ProcessEnv;
              startupToken?: object;
            }) {
              await preparePythonRuntimeEnvironment({
                command: context.command,
                cwd: context.cwd,
                env: context.env,
                ...(context.startupToken ? {
                  onDiagnosticStage: (value) => diagnostics.stage(context.startupToken!, value),
                  onDiagnosticEnvironment: (value) => diagnostics.environment(context.startupToken!, value),
                  onDiagnosticFailure: (operation, code) => diagnostics.preparationFailed(context.startupToken!, operation, code),
                } : {}),
              });
            },
          }
        : {}),
      onEvent(event) {
        if (event.type === "stdio") {
          const message = event.detail?.trim();
          if (!message) return;
          const stream = event.data?.source === "stderr" ? "stderr" : "stdout";
          const level = classifyPythonRuntimeStdioLogLevel(stream, message);
          options.recordRuntimeLog({
            level,
            message: `Python runtime ${stream}: ${message}`,
          });
          return;
        }
        const message = event.detail ?? `Python runtime event: ${event.type}`;
        const level: "info" | "warn" | "error" =
          event.type === "process-error" || event.type === "startup-timeout"
            ? "error"
            : event.type === "process-exit"
              ? "warn"
              : "info";
        options.recordRuntimeLog({ level, message });
      },
    },
  });
  return {
    ...foundation,
    readStartupDiagnostics: diagnostics.read,
    ...(shouldPrepareDependencies
      ? {
          prepareContextEnvironment(
            onProgress?: (progress: {
              readonly phase: "installing" | "installed";
              readonly message: string;
            }) => void,
          ) {
            return ensurePythonRuntimeContextDependencies({
              command: pythonRuntimeCommand,
              cwd: pythonRuntimeWorkerDirectory,
              env: pythonRuntimeEnvironment,
              onProgress,
            }).then(() => undefined);
          },
          prepareModelTrainingEnvironment() {
            ensurePythonRuntimeModelTrainingDependencies({
              command: pythonRuntimeCommand,
              cwd: pythonRuntimeWorkerDirectory,
              env: pythonRuntimeEnvironment,
            });
          },
        }
      : {}),
  };
}
