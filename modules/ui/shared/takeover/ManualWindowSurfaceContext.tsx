import {createContext, useContext, type ReactNode} from "react";

const ManualSurfaceSuspended = createContext(false);

/** Portals inherit this context while keeping their original DOM and field state. */
export function ManualWindowSurfaceProvider({suspended, children}: {readonly suspended: boolean; readonly children: ReactNode}) {
  return <ManualSurfaceSuspended.Provider value={suspended}>{children}</ManualSurfaceSuspended.Provider>;
}

export function useManualWindowSurfaceSuspended() {
  return useContext(ManualSurfaceSuspended);
}
