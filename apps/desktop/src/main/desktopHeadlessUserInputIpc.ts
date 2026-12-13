import type {IpcMainHandlePort} from "../../../../modules/adapters/transport/ipc-electron/ipcMainHandlePort";
import {DESKTOP_HEADLESS_USER_INPUT_CHANNELS, readHeadlessAppUserInputRequest, readHeadlessAppUserInputResult,
  DESKTOP_CURRENT_QUESTIONS_CHANNEL, HEADLESS_CONTRACT_VERSION, HEADLESS_EXTERNAL_USER_INPUT_OPERATION,
  readDesktopCurrentQuestionsRequest, readHeadlessAppQuestionSnapshot} from "../../../../modules/contracts/headless";
import type {composeDesktopHeadlessUserInput} from "../../../../modules/hosts/desktop/composition/composeDesktopHeadlessUserInput";
import {isPassiveHeadlessQuestionData} from "../../../../modules/adapters/transport/shared/headless-user-input-boundary";
import {captureExternalQuestionPublication} from "../../../../modules/application/services/headless-user-input/headless-external-question-channel";

type Questions = NonNullable<ReturnType<typeof composeDesktopHeadlessUserInput>>;
const unavailable = Object.freeze({ok: false, code: "headless.unavailable"} as const);
/** Ordinary answers from the trusted original main frame. This adapter does
 * not assert human focus and cannot register, approve, Stop or call a provider. */
export function registerDesktopHeadlessUserInputIpc(options: {
  readonly ipcMain: IpcMainHandlePort;
  readonly getQuestions: () => Questions | undefined;
  readonly resolveDocument: (event: unknown) => {readonly key: object; isCurrent(): boolean} | undefined;
}) {
  let active = 0;
  for (const action of ["list", "read", "answer"] as const) {
    options.ipcMain.handle(DESKTOP_HEADLESS_USER_INPUT_CHANNELS[action], async (event, raw) => {
      const input = isPassiveHeadlessQuestionData(raw) ? readHeadlessAppUserInputRequest(raw) : undefined;
      if (!input || input.input.action !== action || active >= 4) return unavailable;
      const document = options.resolveDocument(event), service = options.getQuestions();
      if (!document?.isCurrent() || !service) return unavailable;
      const current = () => document.isCurrent() && options.getQuestions() === service;
      active++;
      try {
        const publication = captureExternalQuestionPublication(await service.executeApp(input, Object.freeze({key: document.key, isCurrent: current})));
        if (!publication) return unavailable;
        const result = readHeadlessAppUserInputResult(publication.result, input);
        return result && current() && publication.canPublish() && current() ? result : unavailable;
      } catch {return unavailable;} finally {active--;}
    });
  }
  options.ipcMain.handle(DESKTOP_CURRENT_QUESTIONS_CHANNEL, async (event, raw) => {
    const selected = isPassiveHeadlessQuestionData(raw) ? readDesktopCurrentQuestionsRequest(raw) : undefined;
    if (!selected || active >= 4) return unavailable;
    const document = options.resolveDocument(event), service = options.getQuestions();
    if (!document?.isCurrent() || !service) return unavailable;
    const hostIncarnationId = service.hostIncarnationId;
    const current = () => document.isCurrent() && options.getQuestions() === service && service.hostIncarnationId === hostIncarnationId;
    // The trusted original Root supplies the identifier. The existing backend
    // list action still authorizes this document and workspace on every read.
    const input = readHeadlessAppUserInputRequest({version: HEADLESS_CONTRACT_VERSION, operation: HEADLESS_EXTERNAL_USER_INPUT_OPERATION,
      input: {action: "list", hostIncarnationId, workspaceId: selected.workspaceId}});
    if (!input || !current()) return unavailable;
    active++;
    try {
      const publication = captureExternalQuestionPublication(await service.executeApp(input, Object.freeze({key: document.key, isCurrent: current})));
      if (!publication) return unavailable;
      const snapshot = readHeadlessAppQuestionSnapshot({version: HEADLESS_CONTRACT_VERSION, hostIncarnationId,
        workspaceId: selected.workspaceId, result: publication.result}, selected.workspaceId);
      return snapshot && current() && publication.canPublish() && current() ? snapshot : unavailable;
    } catch {return unavailable;} finally {active--;}
  });
}
