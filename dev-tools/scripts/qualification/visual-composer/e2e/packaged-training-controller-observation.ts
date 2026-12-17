import assert from "node:assert/strict";
import path from "node:path";
import type {ElectronApplication} from "playwright";

/** Observe the fixed original controller spawn inside the isolated test app.
 * The product owns all process creation, native Job proof and stream handling. */
export async function observePackagedTrainingController(app: ElectronApplication, selection: {python: string; workerRoot: string}) {
  assert.ok(path.isAbsolute(selection.python) && path.isAbsolute(selection.workerRoot));
  const controller = path.join(selection.workerRoot, "native", "windows_original_worker_launch.py");
  const expectedArguments = ["-I", "-S", "-B", "-u", controller];
  await app.evaluate((_electron, expected) => {
    const childProcess = process.getBuiltinModule("node:child_process");
    const module = process.getBuiltinModule("node:module");
    if (!childProcess || !module || Object.hasOwn(globalThis, "__aisbPackagedTrainingController"))
      throw Error("Original training controller observation is unavailable.");
    const originalSpawn = childProcess.spawn;
    let count = 0, closedWithoutSignal = false;
    Object.defineProperty(globalThis, "__aisbPackagedTrainingController", {
      value: () => ({count, closedWithoutSignal}),
    });
    childProcess.spawn = function (this: unknown, ...args: Parameters<typeof childProcess.spawn>) {
      const child = Reflect.apply(originalSpawn, this, args);
      const [command, parameters, options] = args;
      if (command === expected.python && options?.cwd === expected.workerRoot &&
          Array.isArray(parameters) && parameters.length === expected.expectedArguments.length &&
          expected.expectedArguments.every((entry, index) => entry === parameters[index])) {
        count = Math.min(count + 1, 2);
        if (count === 1) child.once("close", (exitCode, signal) => {closedWithoutSignal = exitCode === 0 && signal === null;});
      }
      return child;
    } as typeof childProcess.spawn;
    module.syncBuiltinESMExports();
  }, {...selection, expectedArguments});

  return async () => {
    const value = await app.evaluate(() => {
      const testApp = globalThis as typeof globalThis & {
        __aisbPackagedTrainingController?: () => {count: number; closedWithoutSignal: boolean};
      };
      return testApp.__aisbPackagedTrainingController?.();
    });
    assert.ok(value && (value.count === 0 || value.count === 1) && typeof value.closedWithoutSignal === "boolean" &&
      (value.count === 1 || value.closedWithoutSignal === false), "The original controller count or shutdown is unconfirmed.");
    return value;
  };
}
