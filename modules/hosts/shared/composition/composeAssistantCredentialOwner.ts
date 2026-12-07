import {randomUUID} from "node:crypto";
import {types} from "node:util";
import {ASSISTANT_PROVIDERS, ASSISTANT_PROVIDER_KEY_SETTINGS, assistantProviderForSetting, type AssistantProvider} from "../../../contracts/settings";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import type {ApplicationSecretsPort} from "../../../application/ports/settings";
import type {HeadlessToolCallContext} from "../../../application/ports/headless-tools";

export interface AssistantCredentialCapture {
  readonly provider: AssistantProvider;
  readonly credentialRevision: string;
  isCurrent(): boolean;
  /** Private provider-header use only. Never return this through IPC/API/status. */
  resolveCredentialForUse(): Promise<string | undefined>;
  containsProtectedContent(text: string): boolean;
  /** Retire this key capability only, not accepted backend work or its custody. */
  close(): void;
}
export interface AssistantCredentialOwner extends ApplicationSecretsPort {
  captureAssistantCredential(provider: AssistantProvider, control: HeadlessToolCallContext): Promise<AssistantCredentialCapture | undefined>;
}
const MAX_CAPTURES = 32, MAX_READS = 32, MAX_MUTATIONS = 32;
function trueNow(fn: () => unknown) {
  try {const value = fn(); if (types.isPromise(value)) {void Promise.prototype.then.call(value, undefined, () => {}); return false;}
    return value === true;} catch {return false;}
}
function key(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 8192 && !/[^\x21-\x7e]/.test(value);
}

/** Original Settings and protected stores retain all authority and persistence.
 * Only live private captures are tracked; no new secret/approval/replay store. */
export function composeAssistantCredentialOwner(original: ApplicationSecretsPort, options: {
  readonly currentScope: () => string | undefined;
}): AssistantCredentialOwner {
  const getMethod = original.getSecret, setMethod = original.setSecret, clearMethod = original.clearSecret, hasMethod = original.hasSecret;
  const get = getMethod.bind(original), set = setMethod.bind(original), clear = clearMethod.bind(original), has = hasMethod.bind(original);
  const scopeMethod = options.currentScope, scope = scopeMethod.bind(options);
  const aborted = Object.getOwnPropertyDescriptor(AbortSignal.prototype, "aborted")?.get;
  if (!aborted) throw new Error("Assistant credential ownership is unavailable.");
  const captures = new Set<{readonly scope: string; readonly provider: AssistantProvider; readonly retire: () => void}>();
  const mutations = new Set<{readonly scope: string; readonly provider: AssistantProvider}>();
  let preparing = false, pendingReads = 0, overflowMutations = 0;
  const same = () => original.getSecret === getMethod && original.setSecret === setMethod && original.clearSecret === clearMethod &&
    original.hasSecret === hasMethod && options.currentScope === scopeMethod;
  const ownerScope = () => {
    const value: unknown = scope();
    if (types.isPromise(value)) {void Promise.prototype.then.call(value, undefined, () => {}); return;}
    return typeof value === "string" && value.length > 0 && value.length <= 200 && !/[\u0000-\u001f\u007f]/.test(value) ? value : undefined;
  };
  const pendingMutation = (selected: string, provider: AssistantProvider) => {
    for (const marker of mutations) if (marker.scope === selected && marker.provider === provider) return true;
    return false;
  };
  async function read(provider: AssistantProvider) {
    if (pendingReads >= MAX_READS) throw new Error("Assistant credential ownership is unavailable.");
    pendingReads++; try {return await get(ASSISTANT_PROVIDER_KEY_SETTINGS[provider]);} finally {pendingReads--;}
  }
  function beginMutation(setting: string): () => void {
    const provider = assistantProviderForSetting(setting); if (!provider) return () => {};
    // Unassigned writes still reach the original authorization owner, which must
    // deny them. They cannot invalidate another organization's captures.
    const selected = ownerScope(); if (selected === undefined) return () => {};
    const retireMatching = () => {for (const capture of captures) if (capture.provider === provider && capture.scope === selected) capture.retire();};
    retireMatching();
    const marker = mutations.size < MAX_MUTATIONS ? Object.freeze({scope: selected, provider}) : undefined;
    if (marker) mutations.add(marker); else overflowMutations++;
    return () => {if (marker) mutations.delete(marker); else overflowMutations--; retireMatching();};
  }
  return Object.freeze({
    async setSecret(setting: string, value: string) {const finish = beginMutation(setting); try {await set(setting, value);} finally {finish();}},
    async clearSecret(setting: string) {const finish = beginMutation(setting); try {await clear(setting);} finally {finish();}},
    getSecret: get, hasSecret: has,
    async captureAssistantCredential(provider: AssistantProvider, control: HeadlessToolCallContext) {
      if (preparing || captures.size >= MAX_CAPTURES || overflowMutations > 0 || !(ASSISTANT_PROVIDERS as readonly unknown[]).includes(provider)) return;
      // Reserve before any active scope/currentness callback can reenter capture.
      preparing = true;
      let retire = () => {};
      try {
        if (types.isProxy(control)) return;
        const fields = readStrictPassiveRecord(control, ["signal", "isCurrent"]);
        const signal = fields.signal as AbortSignal, currentMethod = fields.isCurrent;
        if (typeof currentMethod !== "function") return;
        aborted.call(signal); const caller = currentMethod.bind(control), selectedScope = ownerScope();
        if (selectedScope === undefined || !same() || overflowMutations > 0 || pendingMutation(selectedScope, provider)) return;
        let active = true, secret: string | undefined, resolving = false;
        const capture = {scope: selectedScope, provider, retire: () => retire()};
        retire = () => {active = false; secret = undefined; captures.delete(capture);};
        const live = () => {
          try {
            const fixed = () => active && same() && !pendingMutation(selectedScope, provider) && control.isCurrent === currentMethod && control.signal === signal;
            return fixed() && ownerScope() === selectedScope && trueNow(caller) && ownerScope() === selectedScope && fixed() && !aborted.call(signal);
          } catch {return false;}
        };
        captures.add(capture);
        if (!live()) {retire(); return;}
        const value = await read(provider);
        if (!live() || !key(value)) {retire(); return;}
        secret = value; const credentialRevision = randomUUID();
        return Object.freeze({provider, credentialRevision, isCurrent: live,
          async resolveCredentialForUse() {
            if (resolving) return; resolving = true;
            try {
              if (!live()) {retire(); return;}
              const current = await read(provider);
              if (!live() || current !== secret || !key(current)) {retire(); return;}
              return current;
            } catch {retire(); return;}
            finally {resolving = false;}
          },
          containsProtectedContent(value: string) {
            if (!live() || secret === undefined || typeof value !== "string") return true;
            const protectedText = value.includes(secret) || value.includes(JSON.stringify(secret).slice(1, -1));
            return !live() || protectedText;
          }, close: retire});
      } catch {retire(); return;}
      finally {preparing = false;}
    },
  });
}
