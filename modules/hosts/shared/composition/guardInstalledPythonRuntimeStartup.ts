import type {PythonRuntimeSupervisor} from "../../../adapters/runtime/python";

type InstalledStart = NonNullable<PythonRuntimeSupervisor["startWithoutInstalling"]>;

/** Preserve the original request admission and the host lifecycle on both sides
 * of installed-only startup. The caller supplies the captured bound method. */
export function guardInstalledPythonRuntimeStartup(start: InstalledStart | undefined,
  assertAccepting: () => void): InstalledStart {
  return async (...args) => {
    assertAccepting();
    if (!start) throw new Error("Installed-only Python runtime is unavailable.");
    await start(...args);
    assertAccepting();
  };
}
