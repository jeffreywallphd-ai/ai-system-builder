import {lazy, Suspense, type ReactNode} from "react";
import type {AssetWindowStaging} from "./assetWindowStaging";
import {SavedWindowSurfaceFrame} from "./SavedWindowSurfaceFrame";

const NativePresentation = lazy(() => import("./NativeAssetWindow").then(module => ({default: module.AssetWindowPresentation})));

/** Backward-compatible Asset-only surface, sharing one manual suspension owner. */
export function AssetWindowSurface({staging, children}: {readonly staging?: AssetWindowStaging; readonly children: ReactNode}) {
  return <SavedWindowSurfaceFrame staging={staging} presentation={staging ? <Suspense fallback={null}>
    <NativePresentation staging={staging}/></Suspense> : null}>{children}</SavedWindowSurfaceFrame>;
}
