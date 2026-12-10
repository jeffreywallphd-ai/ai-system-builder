import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../../modules/contracts/shared";
import type {IpcMainHandlePort} from "../../../../modules/adapters/transport/ipc-electron/ipcMainHandlePort";
import {registerFrontierAssistantIpc} from "../../../../modules/adapters/transport/ipc-electron/frontier-assistant/registerFrontierAssistantIpc";
import type {composeDesktopFrontierAssistant, DesktopAssistantDocument} from "../../../../modules/hosts/desktop/composition/composeDesktopFrontierAssistant";

type Assistant = ReturnType<typeof composeDesktopFrontierAssistant>;
/** Same exact app entry, with only its query/hash routing allowed. Owned frame
 * identity alone cannot trust a completed navigation to another document. */
export function isDesktopAssistantAppDocument(actual: string, expectedEntry: string): boolean {
  try {
    const page = new URL(actual), entry = new URL(expectedEntry);
    return ["http:", "https:", "file:"].includes(entry.protocol) && page.protocol === entry.protocol &&
      !entry.username && !entry.password && !page.username && !page.password &&
      page.host === entry.host && page.pathname === entry.pathname;
  } catch {return false;}
}
interface Sender {
  readonly window: object;
  readonly frame: object;
  readonly isCurrent: () => boolean;
  readonly canDecide: () => boolean;
}
function positive(run: () => unknown) {
  try {const value = run();
    if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
    return value === true;
  } catch {return false;}
}

/** The main entry point resolves the actual sender and calls retire on top-level
 * document replacement, renderer loss and destruction. Visibility/focus changes
 * do not retire chat. The original human channel still checks canDecide. */
export function registerDesktopFrontierAssistantIpc(options: {
  readonly ipcMain: IpcMainHandlePort;
  readonly getAssistant: () => Assistant | undefined;
  readonly resolve: (event: unknown) => Sender | undefined;
}) {
  const {getAssistant, resolve} = options;
  const active = new WeakMap<object, {readonly frame: object; readonly assistant: Assistant;
    readonly document: DesktopAssistantDocument; retired: boolean}>();
  const same = () => options.getAssistant === getAssistant && options.resolve === resolve;
  const retire = (window: object) => {const row = active.get(window); if (row) row.retired = true; active.delete(window);};
  const closeDelivery = registerFrontierAssistantIpc({ipcMain: options.ipcMain,
    getService: () => same() ? getAssistant()?.port : undefined,
    async resolveCaller(event, workspaceId) {
      if (!same()) return;
      const assistant = getAssistant(), sender = resolve(event);
      if (!assistant || !sender || types.isProxy(sender)) return;
      const fields = readStrictPassiveRecord(sender, ["window", "frame", "isCurrent", "canDecide"]);
      if (Object.keys(fields).length !== 4 || !fields.window || typeof fields.window !== "object" || types.isProxy(fields.window) ||
          !fields.frame || typeof fields.frame !== "object" || types.isProxy(fields.frame) ||
          typeof fields.isCurrent !== "function" || types.isProxy(fields.isCurrent) ||
          typeof fields.canDecide !== "function" || types.isProxy(fields.canDecide)) return;
      const fixed = () => {const latest = readStrictPassiveRecord(sender, ["window", "frame", "isCurrent", "canDecide"]);
        return same() && Object.keys(latest).length === 4 && Object.keys(fields).every(key => latest[key] === fields[key]);};
      const current = () => positive(() => fixed() && getAssistant() === assistant &&
        positive(() => Reflect.apply(fields.isCurrent as Function, sender, [])) && fixed());
      if (!current()) return;
      let row = active.get(fields.window);
      if (row && (row.frame !== fields.frame || row.assistant !== assistant || !row.document.isCurrent())) {
        retire(fields.window); row = undefined;
      }
      if (!row) {
        let created!: NonNullable<ReturnType<typeof active.get>>;
        const document: DesktopAssistantDocument = Object.freeze({key: Object.freeze({}),
          isCurrent: () => !created.retired && active.get(fields.window as object) === created && current(),
          canDecide: () => document.isCurrent() && positive(() => Reflect.apply(fields.canDecide as Function, sender, [])) && document.isCurrent()});
        row = created = {frame: fields.frame, assistant, document, retired: false};
        active.set(fields.window, row);
      }
      const document = row.document;
      const caller = await assistant.resolveCaller(document, workspaceId);
      return current() && document.isCurrent() && getAssistant() === assistant ? caller : undefined;
    },
  });
  return Object.freeze({retire, closeDelivery});
}
