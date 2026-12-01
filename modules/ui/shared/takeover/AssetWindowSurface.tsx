import {lazy, Suspense, useLayoutEffect, useRef, useSyncExternalStore, type ReactNode} from "react";
import type {AssetWindowStaging, NativeAssetWindowSnapshot} from "./assetWindowStaging";
import {ManualWindowSurfaceProvider} from "./ManualWindowSurfaceContext";

const NativePresentation = lazy(() => import("./NativeAssetWindow").then(module => ({default: module.AssetWindowPresentation})));
const empty: NativeAssetWindowSnapshot = Object.freeze({});
const emptySnapshot = () => empty;
const noSubscribe = () => () => {};

/** Keep the manual React tree and its layout mounted while a saved view is shown. */
export function AssetWindowSurface({staging, children}: {readonly staging?: AssetWindowStaging; readonly children: ReactNode}) {
  const snapshot = useSyncExternalStore(staging?.subscribe ?? noSubscribe, staging?.getSnapshot ?? emptySnapshot, emptySnapshot);
  const active = Boolean(snapshot.active), hadActive = useRef(false);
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
      {staging && (snapshot.active || snapshot.staged) ? <Suspense fallback={null}><NativePresentation staging={staging}/></Suspense> : null}
    </div>
  </div>;
}
