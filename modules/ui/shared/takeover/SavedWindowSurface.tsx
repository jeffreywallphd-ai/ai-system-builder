import {lazy, Suspense, type ReactNode} from "react";
import type {AssetWindowStaging} from "./assetWindowStaging";
import type {SavedWindowContents} from "./savedWindowContents";
import {SavedWindowSurfaceFrame} from "./SavedWindowSurfaceFrame";

const Presentation = lazy(() => import("./SavedWindowPresentation").then(module => ({default: module.SavedWindowPresentation})));

/** One mounted manual tree and one shared readonly saved-view surface. */
export function SavedWindowSurface({staging, children}: {readonly staging?: AssetWindowStaging<SavedWindowContents>; readonly children: ReactNode}) {
  return <SavedWindowSurfaceFrame staging={staging} presentation={staging ? <Suspense fallback={null}>
    <Presentation staging={staging}/></Suspense> : null}>{children}</SavedWindowSurfaceFrame>;
}
