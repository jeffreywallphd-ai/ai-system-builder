import type {AssetWindowContents} from "../../../application/ports/asset/asset-window-contents-read.port";

export interface NativeAssetWindowStage<T = AssetWindowContents> {
  readonly key: number;
  readonly contents: T;
  readonly isCurrent: () => boolean;
}
export interface NativeAssetWindowSnapshot<T = AssetWindowContents> {
  readonly active?: NativeAssetWindowStage<T>;
  readonly staged?: NativeAssetWindowStage<T>;
}
export interface ReadyNativeAssetWindow {
  /** Invoke inside the app's synchronous React commit. */
  readonly reveal: () => boolean;
  /** Check after that commit, before acknowledging the command. */
  readonly isVisible: () => boolean;
  readonly retire: () => void;
}
type Entry<T> = {
  readonly view: NativeAssetWindowStage<T>;
  readonly signal: AbortSignal;
  readonly leaseCurrent: () => boolean;
  readonly canReveal: () => boolean;
  readonly abort: () => void;
  root?: HTMLElement;
  native?: HTMLElement;
  retired: boolean;
  ready: boolean;
  resolve?: (value: ReadyNativeAssetWindow | undefined) => void;
};
const empty: NativeAssetWindowSnapshot<never> = Object.freeze({});
function freeze(value: unknown): void {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
}
function immediate(value: unknown) {
  if (value && (typeof value === "object" || typeof value === "function")) {
    try {void Promise.prototype.then.call(value as Promise<unknown>, () => undefined, () => undefined);} catch {}
  }
  return value === true;
}

/** Private app state only: no transport, navigation, permission or editor client. */
export function createAssetWindowStaging<T = AssetWindowContents>(ownerDocument: Document) {
  const listeners = new Set<() => void>();
  let serial = 0, active: Entry<T> | undefined, staged: Entry<T> | undefined;
  let snapshot: NativeAssetWindowSnapshot<T> = empty;
  function notify() {
    snapshot = active || staged ? Object.freeze({...(active ? {active: active.view} : {}), ...(staged ? {staged: staged.view} : {})}) : empty;
    for (const listener of [...listeners]) {
      try {listener();} catch { /* A failed observer cannot escape retirement. */ }
    }
  }
  function retire(entry: Entry<T> | undefined) {
    if (!entry || entry.retired) return;
    entry.retired = true;
    entry.signal.removeEventListener("abort", entry.abort);
    entry.root = undefined; entry.native = undefined;
    const resolve = entry.resolve; entry.resolve = undefined; resolve?.(undefined);
  }
  function current(entry: Entry<T>) {
    try {return !entry.retired && (active === entry || !entry.signal.aborted) && !ownerDocument.hidden && immediate(entry.leaseCurrent());}
    catch {return false;}
  }
  function connected(entry: Entry<T>) {
    return current(entry) && !!entry.root?.isConnected && entry.root.ownerDocument === ownerDocument &&
      !!entry.native?.isConnected && entry.native.ownerDocument === ownerDocument && entry.root.contains(entry.native);
  }
  function discard(entry: Entry<T>) {
    if (staged !== entry && active !== entry) return;
    if (staged === entry) staged = undefined;
    if (active === entry) active = undefined;
    retire(entry); notify();
  }
  return {
    subscribe(listener: () => void) {listeners.add(listener); return () => {listeners.delete(listener);};},
    getSnapshot: () => snapshot,
    stage(contents: T, signal: AbortSignal, leaseCurrent: () => boolean,
      canReveal: () => boolean): Promise<ReadyNativeAssetWindow | undefined> {
      retire(staged); staged = undefined;
      let captured: T;
      try {captured = structuredClone(contents); freeze(captured);} catch {notify(); return Promise.resolve(undefined);}
      return new Promise(resolve => {
        const entry: Entry<T> = {
          view: Object.freeze({key: ++serial, contents: captured, isCurrent: () => current(entry)}),
          signal, leaseCurrent, canReveal, retired: false, ready: false, resolve,
          abort: () => discard(entry),
        };
        if (!current(entry)) {retire(entry); notify(); return;}
        staged = entry;
        signal.addEventListener("abort", entry.abort, {once: true});
        notify();
      });
    },
    attach(key: number, root: HTMLElement | null) {
      const entry = staged?.view.key === key ? staged : active?.view.key === key ? active : undefined;
      if (entry) entry.root = root?.ownerDocument === ownerDocument ? root : undefined;
    },
    ready(key: number, element: HTMLElement) {
      const entry = staged;
      if (!entry || entry.view.key !== key || entry.ready) return false;
      entry.native = element;
      if (!connected(entry)) {entry.native = undefined; return false;}
      entry.ready = true;
      const resolve = entry.resolve; entry.resolve = undefined;
      resolve?.({
        reveal() {
          if (staged !== entry) return false;
          if (!entry.ready || !connected(entry)) {discard(entry); return false;}
          try {if (!immediate(entry.canReveal()) || !connected(entry)) {discard(entry); return false;}}
          catch {discard(entry); return false;}
          const previous = active; active = entry; staged = undefined;
          entry.signal.removeEventListener("abort", entry.abort);
          retire(previous); notify();
          return active === entry && connected(entry);
        },
        isVisible: () => active === entry && connected(entry) && entry.root?.hidden === false && !entry.root.hasAttribute("inert"),
        retire: () => discard(entry),
      });
      return true;
    },
    fail(key: number) {
      const entry = staged?.view.key === key ? staged : active?.view.key === key ? active : undefined;
      if (entry) discard(entry);
    },
    clear() {
      const previous = active, pending = staged; active = undefined; staged = undefined;
      retire(previous); retire(pending); notify();
    },
  };
}
export type AssetWindowStaging<T = AssetWindowContents> = ReturnType<typeof createAssetWindowStaging<T>>;
