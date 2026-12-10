import type {HeadlessSystemOperationNativePorts} from "./headlessSystemOperationHost";
import {isHeadlessReadCurrent} from "./headlessReadCurrent";
import {originalModelMethod} from "../../../application/use-cases/model/original-model-task-support";

/** Root-local readiness bridge only. Capture performs no lookup or effect.
 * A missing original owner stays unavailable; retirement is monotonic. */
export function composeDeferredSystemOperationNativePorts(
  peek: () => HeadlessSystemOperationNativePorts | undefined, isOpen: () => boolean,
): HeadlessSystemOperationNativePorts {
  let live = true;
  function original() {
    live = live && isHeadlessReadCurrent(isOpen);
    if (!live) throw Error("Original System lifecycle ports are unavailable.");
    try {
      const value = peek();
      if (value) return value;
    } catch { /* Readiness failures expose no internal diagnostic. */ }
    throw Error("Original System lifecycle ports are unavailable.");
  }
  const ports: HeadlessSystemOperationNativePorts = {
    getHostPolicy: () => original().getHostPolicy(),
    artifacts: {readVerified<T>(...args: Parameters<HeadlessSystemOperationNativePorts["artifacts"]["readVerified"]>) {
      return original().artifacts.readVerified<T>(...args);
    }},
    runtime: {
      inspect: (...args) => original().runtime.inspect(...args), activate: (...args) => original().runtime.activate(...args),
      deactivate: (...args) => original().runtime.deactivate(...args), health: (...args) => original().runtime.health(...args),
      start: (...args) => original().runtime.start(...args), cancel: (...args) => original().runtime.cancel(...args),
      supportsRuntimeProfile: (...args) => original().runtime.supportsRuntimeProfile(...args),
      prepareOriginalSystemRuntimeInvocation(operation, ...args) {
        // Resolve only at original preparation. The returned owner retains its
        // own source; settlement never polls this readiness bridge.
        let runtime: HeadlessSystemOperationNativePorts["runtime"], prepare: Function | undefined;
        try {
          runtime = original().runtime;
          prepare = originalModelMethod(runtime, "prepareOriginalSystemRuntimeInvocation",
            () => new Error("Original System lifecycle ports are unavailable."));
        } catch {return;}
        if (!prepare) return;
        return Reflect.apply(prepare, runtime, [operation, ...args]);
      },
    },
    databases: {
      provision: (...args) => original().databases.provision(...args), open: (...args) => original().databases.open(...args),
      migrate: (...args) => original().databases.migrate(...args), close: (...args) => original().databases.close(...args),
      retain: (...args) => original().databases.retain(...args),
    },
    revocations: {listRevokedImplementationReleaseIds: (...args) => original().revocations.listRevokedImplementationReleaseIds(...args)},
    resolveReleaseBindings: (...args) => {
      const value = original();
      if (!value.resolveReleaseBindings) throw Error("Original System lifecycle bindings are unavailable.");
      return value.resolveReleaseBindings(...args);
    },
  };
  return Object.freeze({...ports, artifacts: Object.freeze(ports.artifacts), runtime: Object.freeze(ports.runtime),
    databases: Object.freeze(ports.databases), revocations: Object.freeze(ports.revocations)});
}
