/** Private test-process bootstrap. No app request or deployment setting uses it. */
import {types} from "node:util";
import {observeOriginalHeadlessPromise} from "../../../../modules/hosts/shared/composition/originalHeadlessPromise";
import type {AssistantWorkflowLoopbackSelection} from "./assistant-workflow-protocol";

export const MANAGED_ASSISTANT_WORKFLOW_ARGUMENTS = Object.freeze([
  "--import", "tsx", "dev-tools/scripts/qualification/visual-composer/managed-assistant-workflow.ts",
]);
const unavailable = () => new Error("The controlled Managed assistant transport is unavailable.");
function data(value: unknown, keys: readonly string[]) {
  if (!value || typeof value !== "object" || types.isProxy(value) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw unavailable();
  const fields = Object.getOwnPropertyDescriptors(value);
  if (Reflect.ownKeys(fields).length !== keys.length || keys.some(key => !fields[key] || !("value" in fields[key]))) throw unavailable();
  return fields;
}
export function readManagedAssistantFixtureSelection(value: unknown): AssistantWorkflowLoopbackSelection {
  const fields = data(value, ["url", "nonce"]), address: unknown = fields.url.value, nonce: unknown = fields.nonce.value;
  if (typeof address !== "string" || address.length > 100 || typeof nonce !== "string" || !/^[a-f0-9]{64}$/.test(nonce)) throw unavailable();
  let url: URL; try {url = new URL(address);} catch {throw unavailable();}
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || !url.port || url.pathname !== "/provider" ||
      url.username || url.password || url.search || url.hash || url.href !== address) throw unavailable();
  return Object.freeze({url: address, nonce});
}

/** Keep real login verification in the isolated host. Only its constructor-owned
 * local public-key endpoint can bypass the fixed provider fixture. */
export function composeManagedAssistantQualificationFetch(jwksAddress: unknown, original: typeof fetch, provider: typeof fetch): typeof fetch {
  if (typeof jwksAddress !== "string" || jwksAddress.length > 100 || typeof original !== "function" || typeof provider !== "function") throw unavailable();
  let url: URL; try {url = new URL(jwksAddress);} catch {throw unavailable();}
  if (url.protocol !== "https:" || url.hostname !== "127.0.0.1" || !url.port || url.pathname !== "/jwks" ||
      url.username || url.password || url.search || url.hash || url.href !== jwksAddress) throw unavailable();
  return async (input, init) => {
    if (typeof input === "string" && input === jwksAddress) {
      const headers = new Headers(init?.headers);
      if (init?.method !== "GET" || init.body != null || [...headers.keys()].some(key => !["accept", "user-agent"].includes(key)) ||
          (headers.get("accept")?.length ?? 0) > 256 || (headers.get("user-agent")?.length ?? 0) > 256) throw unavailable();
      return original(jwksAddress, {...init, redirect: "error"});
    }
    // This is the existing closed synthetic-provider transport. It refuses all
    // other URLs/credentials and cannot fall back to a real provider.
    return provider(input, init);
  };
}
const observationStages = [
  "edit-entered", "edit-committed", "edit-settled", "edit-threw", "close-entered", "close-returned", "close-threw",
  "install-owner-entered", "install-owner-returned", "install-owner-refused", "install-owner-threw",
  "uncaughtException", "unhandledRejection",
] as const;
export type ManagedAssistantObservationStage = typeof observationStages[number];

/** Only bounded advisory observations from the existing isolated child. */
export function readManagedAssistantObservation(value: unknown): ManagedAssistantObservationStage | undefined {
  try {
    const fields = data(value, ["type", "stage"]);
    const stage: unknown = fields.stage.value;
    if (fields.type.value === "assistant-workflow-observation" &&
        observationStages.some(allowed => stage === allowed)) return stage as ManagedAssistantObservationStage;
  } catch { /* Unknown messages cannot add evidence. */ }
}

/** The original operation runs exactly once and keeps its result and Promise identity. */
export function observeManagedAssistantOperation<A extends unknown[], R>(
  kind: "edit" | "install", operation: (this: unknown, ...args: A) => Promise<R>, report: (stage: ManagedAssistantObservationStage) => void,
) {
  const reportSafely = (stage: ManagedAssistantObservationStage) => {try {report(stage);} catch {}};
  const field = (value: unknown, key: string): unknown => {
    if (!value || typeof value !== "object" || types.isProxy(value)) return;
    const selected = Object.getOwnPropertyDescriptor(value, key);
    if (selected && "value" in selected) return selected.value;
  };
  return function(this: unknown, ...args: A): Promise<R> {
    const install = kind === "install";
    if (install ? field(args[0], "action") !== "install" : field(args[0], "operation") !== "systems.apply-edits")
      return Reflect.apply(operation, this, args);
    const threw = install ? "install-owner-threw" : "edit-threw";
    reportSafely(install ? "install-owner-entered" : "edit-entered");
    let result: Promise<R>;
    try {
      result = Reflect.apply(operation, this, args);
    } catch (error) {reportSafely(threw); throw error;}
    observeOriginalHeadlessPromise(result, reply => {
      const ok = field(reply, "ok");
      if (install) {
        if (ok === true) reportSafely("install-owner-returned");
        if (ok === false) reportSafely("install-owner-refused");
      } else reportSafely(ok === true && field(field(reply, "value"), "kind") === "committed" ? "edit-committed" : "edit-settled");
    }, () => reportSafely(threw));
    return result;
  };
}


// The composed in-app assistant gives each turn 60 seconds. The transport
// contract's larger upper bound is not this profile's allowed turn.
const MANAGED_ASSISTANT_TURN_LIMIT_MS = 60_000;
/** Use the original chat deadline only for the exact saved and approved Asset step. */
export function managedAssistantObservationDeadline(now: number, originalTurnStarted?: number): number {
  return originalTurnStarted === undefined ? now + 20_000 : originalTurnStarted + MANAGED_ASSISTANT_TURN_LIMIT_MS;
}

export interface ManagedAssistantBootstrapChannel {
  once(event: "message" | "disconnect", listener: (message?: unknown) => void): unknown;
  removeListener(event: "message" | "disconnect", listener: (message?: unknown) => void): unknown;
  send(message: {type: "assistant-workflow-awaiting"}, callback: (error?: Error | null) => void): boolean;
}
/** One fixed parent message, before any app/provider construction. Unknown data,
 * disconnect, send failure or deadline refuses startup. There is no fallback. */
export function receiveManagedAssistantFixtureSelection(channel: ManagedAssistantBootstrapChannel): Promise<AssistantWorkflowLoopbackSelection> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (selection?: AssistantWorkflowLoopbackSelection) => {
      if (settled) return; settled = true; clearTimeout(timer);
      channel.removeListener("message", message); channel.removeListener("disconnect", disconnected);
      if (selection) resolve(selection); else reject(unavailable());
    };
    const message = (raw?: unknown) => {
      try {
        const fields = data(raw, ["type", "selection"]);
        if (fields.type.value !== "assistant-workflow-selection") throw unavailable();
        finish(readManagedAssistantFixtureSelection(fields.selection.value));
      } catch {finish();}
    };
    const disconnected = () => finish();
    const timer = setTimeout(() => finish(), 10_000);
    try {
      channel.once("message", message); channel.once("disconnect", disconnected);
      channel.send({type: "assistant-workflow-awaiting"}, error => {if (error) finish();});
    } catch {finish();}
  });
}
