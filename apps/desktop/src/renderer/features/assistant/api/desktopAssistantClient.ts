import {readFrontierAssistantRequest, readFrontierAssistantResponse, createFrontierAssistantFailure} from "../../../../../../../modules/contracts/frontier-assistant";
import {ASSISTANT_DELIVERY_TIMEOUT_MS, type AssistantClient} from "../../../../../../../modules/ui/shared/assistant/assistantClient";
import {getDesktopApi} from "../../../lib/desktopApi";

type Bridge = Pick<ReturnType<typeof getDesktopApi>, "executeAssistant">;

/** Bind the existing preload once. Never adopt a replacement document or return
 * its raw reply, private body or exception to the shared renderer. */
export function createDesktopAssistantClient(readBridge: () => Bridge = getDesktopApi): AssistantClient & {dispose(): void} {
  let active = true, bridge: Bridge | undefined;
  try {bridge = readBridge();} catch { /* The unavailable bridge stays unavailable. */ }
  const execute = bridge?.executeAssistant;
  const waiting = new Set<() => void>();
  const current = () => {
    try {return active && !!bridge && typeof execute === "function" && readBridge() === bridge && bridge.executeAssistant === execute;}
    catch {return false;}
  };
  return Object.freeze({
    isCurrent: current,
    async execute(raw: unknown) {
      const request = readFrontierAssistantRequest(raw);
      if (!request || !current()) return undefined;
      if (waiting.size >= 8) return createFrontierAssistantFailure("assistant.busy", request);
      let finish!: () => void;
      const ended = new Promise<undefined>(resolve => {finish = () => resolve(undefined);});
      waiting.add(finish);
      const timer = setTimeout(finish, ASSISTANT_DELIVERY_TIMEOUT_MS);
      try {
        // A timeout retires only this local wait. Observe any late rejection;
        // original host custody and completion checks remain independent.
        const original = Promise.resolve(Reflect.apply(execute!, bridge, [request])).catch(() => undefined);
        const response = await Promise.race([original, ended]);
        return current() ? readFrontierAssistantResponse(response, request) : undefined;
      } catch {return undefined;}
      finally {clearTimeout(timer); waiting.delete(finish);}
    },
    dispose() {active = false; for (const finish of waiting) finish(); waiting.clear();},
  });
}
