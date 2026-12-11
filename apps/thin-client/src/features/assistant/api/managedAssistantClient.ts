import {FRONTIER_ASSISTANT_API_PATH, FRONTIER_ASSISTANT_DOCUMENT_HEADER} from "../../../../../../modules/contracts/api";
import {readFrontierAssistantRequest, readFrontierAssistantResponse, createFrontierAssistantFailure,
  FRONTIER_ASSISTANT_WIRE_LIMITS as limits} from "../../../../../../modules/contracts/frontier-assistant";
import {isOrganizationId} from "../../../../../../modules/contracts/organization";
import type {WorkspaceId} from "../../../../../../modules/contracts/workspace";
import {ASSISTANT_DELIVERY_TIMEOUT_MS, type AssistantClient} from "../../../../../../modules/ui/shared/assistant/assistantClient";
import {secureFetch} from "../../../security/secureFetch";
import {pairedDeviceTokenStore} from "../../../security/pairedDeviceTokenStore";

type TokenSnapshot = {readonly readable: boolean; readonly isCurrent: () => boolean};
const proofPattern = /^[A-Za-z0-9_-]{43}$/;
const MAX_DOCUMENTS = 8;

/** One authenticated browser lifetime. Its volatile proof never enters chat,
 * storage or a public response. A lost open cannot be silently repeated. */
export function createManagedAssistantClient(organizationId: string | undefined, dependencies: {
  readonly fetch?: typeof secureFetch;
  readonly captureToken?: () => TokenSnapshot;
  readonly onAccessDenied?: (status: 401 | 403) => void;
} = {}): AssistantClient & {dispose(): void} {
  const fetch = dependencies.fetch ?? secureFetch;
  const identity = (dependencies.captureToken ?? pairedDeviceTokenStore.captureToken)();
  const sameIdentity = identity.isCurrent;
  const proofs = new Map<WorkspaceId, string>(), opening = new Set<WorkspaceId>(), unknownOpen = new Set<WorkspaceId>();
  const pending = new Set<AbortController>();
  let active = true;
  let accessNotice: 401 | 403 | undefined;
  const current = () => {
    try {return active && !!organizationId && isOrganizationId(organizationId) && identity.readable &&
      identity.isCurrent === sameIdentity && Reflect.apply(sameIdentity, identity, []) === true;}
    catch {return false;}
  };
  return Object.freeze({
    isCurrent: current,
    async execute(raw: unknown) {
      const request = readFrontierAssistantRequest(raw);
      if (!request || !current()) return undefined;
      const workspaceId = request.payload.workspaceId, isOpen = request.payload.kind === "open", proof = proofs.get(workspaceId);
      if (!isOpen && !proof || isOpen && unknownOpen.has(workspaceId)) return undefined;
      if (pending.size >= MAX_DOCUMENTS || isOpen && opening.has(workspaceId)) return createFrontierAssistantFailure("assistant.busy", request);
      if (isOpen && !proof && new Set([...proofs.keys(), ...unknownOpen, ...opening]).size >= MAX_DOCUMENTS)
        return createFrontierAssistantFailure("assistant.limit", request);
      const body = JSON.stringify(request);
      if (new TextEncoder().encode(body).byteLength > limits.requestBytes) return undefined;
      const abort = new AbortController(); pending.add(abort);
      const timer = setTimeout(() => abort.abort(), ASSISTANT_DELIVERY_TIMEOUT_MS);
      if (isOpen) {opening.add(workspaceId); unknownOpen.add(workspaceId);}
      let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
      try {
        const headers: Record<string, string> = {"Content-Type": "application/json", "x-organization-id": organizationId!};
        if (proof) headers[FRONTIER_ASSISTANT_DOCUMENT_HEADER] = proof;
        const response = await fetch(FRONTIER_ASSISTANT_API_PATH, {method: "POST", body, headers,
          credentials: "same-origin", mode: "same-origin", cache: "no-store", redirect: "error", signal: abort.signal});
        if (!current() || abort.signal.aborted) {await response.body?.cancel().catch(() => {}); return undefined;}
        if (response.status === 401 || response.status === 403) {
          if (accessNotice !== response.status) {
            accessNotice = response.status;
            try {dependencies.onAccessDenied?.(response.status);} catch { /* No request replay. */ }
          }
        }
        if (!response.ok || !/^application\/json(?:\s*;|$)/i.test(response.headers.get("content-type") ?? "")) {
          await response.body?.cancel().catch(() => {}); return undefined;
        }
        reader = response.body?.getReader(); if (!reader) return undefined;
        const decoder = new TextDecoder("utf-8", {fatal: true, ignoreBOM: true});
        let size = 0, text = "";
        while (true) {
          const chunk = await reader.read();
          if (!current() || abort.signal.aborted) return undefined;
          if (chunk.done) break;
          size += chunk.value.byteLength;
          if (size > limits.responseBytes) return undefined;
          text += decoder.decode(chunk.value, {stream: true});
        }
        text += decoder.decode();
        const result = readFrontierAssistantResponse(JSON.parse(text), request);
        if (!result || !current() || abort.signal.aborted) return undefined;
        accessNotice = undefined;
        const issued = response.headers.get(FRONTIER_ASSISTANT_DOCUMENT_HEADER);
        if (issued !== null && (!isOpen || proof !== undefined || !proofPattern.test(issued))) return undefined;
        if (isOpen && !proof && !issued) return undefined;
        if (issued) proofs.set(workspaceId, issued);
        if (isOpen || request.payload.kind === "read") unknownOpen.delete(workspaceId);
        return result;
      } catch {return undefined;}
      finally {
        clearTimeout(timer); pending.delete(abort);
        if (isOpen) opening.delete(workspaceId);
        if (reader) {void reader.cancel().catch(() => {}); reader.releaseLock();}
      }
    },
    dispose() {
      active = false;
      for (const request of pending) request.abort();
      proofs.clear(); opening.clear(); unknownOpen.clear();
    },
  });
}
