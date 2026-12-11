import type {LoggingPort} from "../../../../modules/application/ports/logging";

export async function shutdownDesktopRuntimeResources(options: {
  readonly closeRuntimeWindows: () => Promise<void>;
  readonly shutdownBackgroundTasks?: () => Promise<void>;
  readonly stopPythonRuntime: () => Promise<void>;
  readonly closeRuntimeDatabases?: () => Promise<void>;
  readonly closePlatformDatabase: () => void;
  readonly loggingPort?: LoggingPort;
}): Promise<void> {
  const report = (stage: "runtime-windows" | "background" | "sidecar" | "runtime-databases" | "platform-database" |
    "background-drained", failed: boolean) => {
    try {
      const pending = options.loggingPort?.log({timestamp: new Date().toISOString(), level: failed ? "warn" : "info", verbosity: "minimal",
        event: failed ? "desktop.shutdown.unconfirmed" : "desktop.shutdown.background_drained", component: "desktop-main",
        message: failed ? "A Desktop shutdown check remains unconfirmed." : "The Desktop background shutdown call returned.",
        data: {stage}});
      void Promise.resolve(pending).catch(() => {});
    } catch { /* Logging never changes original shutdown or error propagation. */ }
  };
  try {
    await options.closeRuntimeWindows();
  } catch {
    // Shutdown remains best-effort and never exposes internal failure details.
    report("runtime-windows", true);
  }
  // A failed worker stop is retryable. Persistence must remain available to its
  // still-owned callbacks until shutdown reconciliation actually succeeds.
  if (options.shutdownBackgroundTasks) {
    try {await options.shutdownBackgroundTasks();}
    catch (error) {report("background", true); throw error;}
  } else {
    try {await options.stopPythonRuntime();}
    catch (error) {report("sidecar", true); throw error;}
  }
  report("background-drained", false);
  try {
    await options.closeRuntimeDatabases?.();
  } catch {
    // The platform database must still close after a runtime database failure.
    report("runtime-databases", true);
  }
  try {options.closePlatformDatabase();}
  catch (error) {report("platform-database", true); throw error;}
}
