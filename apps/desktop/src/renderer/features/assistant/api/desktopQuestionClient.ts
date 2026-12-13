import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_EXTERNAL_USER_INPUT_OPERATION as operation,
  readHeadlessAppQuestionSnapshot, readHeadlessAppUserInputRequest, readHeadlessAppUserInputResult,
  type HeadlessAppUserInputRequest, type HeadlessHostIncarnationId} from "../../../../../../../modules/contracts/headless";
import {isWorkspaceId, type WorkspaceId} from "../../../../../../../modules/contracts/workspace";
import {ASSISTANT_DELIVERY_TIMEOUT_MS} from "../../../../../../../modules/ui/shared/assistant/assistantClient";
import type {ConnectedQuestionClient} from "../../../../../../../modules/ui/shared/assistant/connectedQuestionClient";
import {getDesktopApi} from "../../../lib/desktopApi";

type Bridge = Pick<ReturnType<typeof getDesktopApi>, "readCurrentHeadlessQuestions" | "headlessUserInput">;
/** Same trusted preload/document, independent of internal chat or window focus.
 * First discovery pins the actual host. A replacement never becomes this client. */
export function createDesktopQuestionClient(readBridge: () => Bridge = getDesktopApi): ConnectedQuestionClient & {dispose(): void} {
  let active = true, bridge: Bridge | undefined, host: HeadlessHostIncarnationId | undefined;
  try {bridge = readBridge();} catch { /* Missing support stays unavailable. */ }
  const list = bridge?.readCurrentHeadlessQuestions, execute = bridge?.headlessUserInput;
  const pending = new Set<() => void>();
  let selectedWorkspace: WorkspaceId | undefined, authorizedWorkspace: WorkspaceId | undefined, generation = 0;
  const current = () => {
    try {return active && !!bridge && typeof list === "function" && typeof execute === "function" && readBridge() === bridge &&
      bridge.readCurrentHeadlessQuestions === list && bridge.headlessUserInput === execute;} catch {return false;}
  };
  const delivery = async (run: () => unknown) => {
    if (!current() || pending.size >= 8) return;
    let finish!: () => void;
    const ended = new Promise<undefined>(resolve => {finish = () => resolve(undefined);});
    pending.add(finish); const timer = setTimeout(finish, ASSISTANT_DELIVERY_TIMEOUT_MS);
    try {
      const original = Promise.resolve(run()).catch(() => undefined);
      const result = await Promise.race([original, ended]);
      return current() ? result : undefined;
    } catch {return;} finally {clearTimeout(timer); pending.delete(finish);}
  };
  const call = async (request: HeadlessAppUserInputRequest) => {
    const input = readHeadlessAppUserInputRequest(request); if (!input || input.input.action === "list" || !current() || !host) return;
    const target = input.input.action === "answer" ? input.input.answer.target : input.input.target;
    const selected = generation;
    if (target.hostIncarnationId !== host || target.workspaceId !== selectedWorkspace || target.workspaceId !== authorizedWorkspace) return;
    const result = await delivery(() => Reflect.apply(execute!, bridge, [input]));
    return current() && selected === generation ? readHeadlessAppUserInputResult(result, input) : undefined;
  };
  return Object.freeze({
    isCurrent: current,
    async list(workspaceId) {
      if (!isWorkspaceId(workspaceId) || !current()) return;
      if (selectedWorkspace !== workspaceId) {selectedWorkspace = workspaceId; authorizedWorkspace = undefined; generation++;}
      const selected = generation;
      const result = await delivery(() => Reflect.apply(list!, bridge, [workspaceId]));
      if (!current() || selected !== generation) return;
      const snapshot = readHeadlessAppQuestionSnapshot(result, workspaceId); if (!snapshot) return;
      if (host && snapshot.hostIncarnationId !== host) {active = false; return;}
      if (snapshot.result.ok) {host = snapshot.hostIncarnationId; authorizedWorkspace = workspaceId;}
      return snapshot;
    },
    read: target => call({version, operation, input: {action: "read", target}}),
    submit: answer => call({version, operation, input: {action: "answer", answer}}),
    dispose() {active = false; host = undefined; selectedWorkspace = undefined; authorizedWorkspace = undefined; generation++;
      for (const finish of pending) finish(); pending.clear();},
  } satisfies ConnectedQuestionClient & {dispose(): void});
}
