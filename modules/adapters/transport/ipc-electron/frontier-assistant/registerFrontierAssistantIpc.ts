import {readStrictPassiveRecord} from "../../../../contracts/shared";
import {types} from "node:util";
import type {WorkspaceId} from "../../../../contracts/workspace";
import {FRONTIER_ASSISTANT_WIRE_LIMITS as C, createFrontierAssistantFailure, readFrontierAssistantResponse} from "../../../../contracts/frontier-assistant";
import {DESKTOP_FRONTIER_ASSISTANT_CHANNELS, readDesktopFrontierAssistantRequest, createDesktopFrontierAssistantResponse} from "../../../../contracts/ipc";
import type {InAppAssistantHostPort, InAppAssistantCaller} from "../../../../application/ports/frontier-assistant";
import type {IpcMainHandlePort} from "../ipcMainHandlePort";
import {hasPassiveQuestionRequest, hasPassiveQuestionResponse} from "../../shared/headless-user-input-boundary";

const callerFields = ["key", "hostIncarnationId", "organizationId", "principalId", "workspaceId", "registeredClientId", "isCurrent", "authorize"] as const;
/** Snapshot passive original identity before execution; a current callback alone
 * cannot certify an unchanged frame/document or client after a policy wait. */
function captureCaller(caller: InAppAssistantCaller) {
  if (types.isProxy(caller)) throw new Error("Assistant caller is unavailable.");
  const original = readStrictPassiveRecord(caller, callerFields);
  if (Object.keys(original).length !== callerFields.length || !original.key || typeof original.key !== "object" || types.isProxy(original.key) ||
      typeof original.isCurrent !== "function" || types.isProxy(original.isCurrent) ||
      typeof original.authorize !== "function" || types.isProxy(original.authorize)) throw new Error("Assistant caller is unavailable.");
  const same = () => {const latest = readStrictPassiveRecord(caller, callerFields);
    return Object.keys(latest).length === callerFields.length && callerFields.every(key => latest[key] === original[key]);};
  return Object.freeze({identity: Object.freeze(original), current() {
    try {
      if (!same()) return false;
      const value: unknown = Reflect.apply(original.isCurrent as Function, caller, []);
      if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
      return value === true && same();
    } catch {return false;}
  }, authorize: () => Reflect.apply(original.authorize as Function, caller, ["read"])});
}

/** Main process only. The resolver must identify the current trusted main frame,
 * not a renderer-supplied window ID. Source/caller capabilities never cross IPC. */
export function registerFrontierAssistantIpc(options: {
  readonly ipcMain: IpcMainHandlePort;
  readonly getService: () => InAppAssistantHostPort | undefined;
  readonly resolveCaller: (event: unknown, workspaceId: WorkspaceId) => Promise<InAppAssistantCaller | undefined>;
}) {
  const {getService, resolveCaller} = options;
  let open = true, pending = 0;
  const denied = (request?: Parameters<InAppAssistantHostPort["execute"]>[0]) =>
    createDesktopFrontierAssistantResponse(createFrontierAssistantFailure("assistant.unavailable", request));
  options.ipcMain.handle(DESKTOP_FRONTIER_ASSISTANT_CHANNELS.request.value, async (event, raw: unknown) => {
    if (types.isProxy(raw)) return denied();
    if (raw && typeof raw === "object") {
      const payload = Object.getOwnPropertyDescriptor(raw, "payload");
      if (payload && "value" in payload) {
        if (types.isProxy(payload.value)) return denied();
        if (payload.value && typeof payload.value === "object") {
          const decision = Object.getOwnPropertyDescriptor(payload.value, "decision");
          if (decision && "value" in decision && types.isProxy(decision.value)) return denied();
        }
      }
    }
    if (!hasPassiveQuestionRequest(raw)) return denied();
    const request = readDesktopFrontierAssistantRequest(raw);
    if (!request || Buffer.byteLength(JSON.stringify(request), "utf8") > C.requestBytes) return denied();
    if (!open || pending >= 8 || options.getService !== getService || options.resolveCaller !== resolveCaller) return denied(request);
    pending++;
    try {
      const service = getService(); if (!service) return denied(request);
      const execute = service.execute;
      const caller = await resolveCaller(event, request.payload.workspaceId);
      const captured = caller ? captureCaller(caller) : undefined;
      const current = () => open && options.getService === getService && options.resolveCaller === resolveCaller &&
        getService() === service && service.execute === execute && captured?.current() === true &&
        captured.identity.workspaceId === request.payload.workspaceId;
      if (!caller || !current()) return denied(request);
      const rawResult = await Reflect.apply(execute, service, [request, caller]);
      if (!current() || await captured!.authorize() !== true || !current()) return denied(request);
      if (!hasPassiveQuestionResponse(rawResult)) return denied(request);
      const result = readFrontierAssistantResponse(rawResult, request);
      if (!result || Buffer.byteLength(JSON.stringify(result), "utf8") > C.responseBytes || !current()) return denied(request);
      return createDesktopFrontierAssistantResponse(result);
    } catch {return denied(request);}
    finally {pending--;}
  });
  // Fence delivery only. A renderer close or hidden drawer never proves that
  // original provider/model work stopped, and does not call service.close().
  return () => {open = false;};
}
