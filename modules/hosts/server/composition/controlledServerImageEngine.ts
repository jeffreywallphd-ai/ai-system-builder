import path from "node:path";
import {types} from "node:util";

/** Private test composition data, not installation/readiness or execution proof. */
export interface ControlledServerImageEngineInstallation {
  readonly installRoot: string;
}

const unavailable = () => new Error("The controlled server image installation is unavailable.");

/** Read only this constructor option. Unselected ordinary options stay inert.
 * No API, environment flag, filesystem operation or callback selects an engine. */
export function captureControlledServerImageEngineInstallation(options: unknown): ControlledServerImageEngineInstallation | undefined {
  if (!options || typeof options !== "object" || Array.isArray(options) || types.isProxy(options)) throw unavailable();
  const selected = Object.getOwnPropertyDescriptor(options, "controlledImageEngineInstallation");
  if (!selected) return undefined;
  if (!selected.enumerable || !("value" in selected)) throw unavailable();
  const value: unknown = selected.value;
  if (value === undefined) return undefined;
  const prototype = Object.getPrototypeOf(options);
  if (prototype !== Object.prototype && prototype !== null) throw unavailable();
  if (process.env.NODE_ENV === "production") throw unavailable();
  const configured = Object.getOwnPropertyDescriptor(options, "env");
  if (!configured && prototype && Object.getOwnPropertyDescriptor(prototype, "env")) throw unavailable();
  if (configured && (!configured.enumerable || !("value" in configured))) throw unavailable();
  const environment: unknown = configured?.value === undefined ? process.env : configured.value;
  if (!environment || typeof environment !== "object" || Array.isArray(environment) || types.isProxy(environment)) throw unavailable();
  const mode = Object.getOwnPropertyDescriptor(environment, "NODE_ENV");
  if (!mode || !mode.enumerable || !("value" in mode) || mode.value !== "test") throw unavailable();
  if (!value || typeof value !== "object" || Array.isArray(value) || types.isProxy(value) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw unavailable();
  const keys = Reflect.ownKeys(value);
  if (keys.length !== 1 || keys[0] !== "installRoot") throw unavailable();
  const field = Object.getOwnPropertyDescriptor(value, "installRoot");
  if (!field || !field.enumerable || !("value" in field)) throw unavailable();
  const root: unknown = field.value;
  if (typeof root !== "string" || !root || root.length > 4096 || root.trim() !== root || /[\u0000-\u001f\u007f]/.test(root) ||
      /^(?:\\\\|\/\/)/.test(root) || !path.isAbsolute(root) || path.resolve(root) !== root || path.parse(root).root === root)
    throw unavailable();
  return Object.freeze({installRoot: root});
}
