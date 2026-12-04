import {useLayoutEffect, useRef, useSyncExternalStore, type ReactNode} from "react";
import type {AssetWindowStaging} from "./assetWindowStaging";
import {ManualWindowSurfaceProvider} from "./ManualWindowSurfaceContext";

// Rendering needs only the covariant snapshot, never authority to stage data.
type Surface = Pick<AssetWindowStaging<unknown>, "subscribe" | "getSnapshot" | "clear">;
const empty = Object.freeze({});
const emptySnapshot = () => empty;
const noSubscribe = () => () => {};

/** One suspension owner keeps the original manual tree, dialogs and focus. */
export function SavedWindowSurfaceFrame({staging, presentation, children}: {
  readonly staging?: Surface; readonly presentation: ReactNode; readonly children: ReactNode;
}) {
  const snapshot = useSyncExternalStore(staging?.subscribe ?? noSubscribe, staging?.getSnapshot ?? emptySnapshot, emptySnapshot);
  const active = "active" in snapshot && Boolean(snapshot.active), hadActive = useRef(false);
  const returnFocus = useRef<HTMLElement | null>(null), native = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!active && hadActive.current) {
      const target = returnFocus.current, document = target?.ownerDocument, focused = document?.activeElement;
      if (document?.hasFocus() && target?.isConnected && (!focused || focused === document.body || native.current?.contains(focused))) {
        try {target.focus({preventScroll: true});} catch { /* Focus failure cannot discard the restored manual page. */ }
      }
    }
    hadActive.current = active;
  }, [active]);
  useLayoutEffect(() => () => staging?.clear(), [staging]);
  return <div style={{display: "grid", minInlineSize: 0}}>
    <div aria-label="Manual workspace" aria-hidden={active || undefined} inert={active || undefined}
      style={{gridArea: "1 / 1", minInlineSize: 0, visibility: active ? "hidden" : undefined}}
      onFocusCapture={event => {if (!active && event.target instanceof HTMLElement) returnFocus.current = event.target;}}>
      <ManualWindowSurfaceProvider suspended={active}>{children}</ManualWindowSurfaceProvider>
    </div>
    <div ref={native} style={{gridArea: "1 / 1", minInlineSize: 0, pointerEvents: active ? "auto" : "none"}}>
      {"active" in snapshot || "staged" in snapshot ? presentation : null}
    </div>
  </div>;
}
