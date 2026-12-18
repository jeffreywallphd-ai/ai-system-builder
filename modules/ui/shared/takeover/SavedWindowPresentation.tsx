import {Component, useMemo, useRef, useSyncExternalStore, type ReactNode} from "react";
import type {AssetWindowStaging, NativeAssetWindowStage} from "./assetWindowStaging";
import {isSavedSystemWindowContents, type SavedWindowContents} from "./savedWindowContents";
import {NativeAssetWindow} from "./NativeAssetWindow";
import {NativeSystemWindow} from "./NativeSystemWindow";

class NativeViewBoundary extends Component<{readonly children: ReactNode; readonly onUnavailable: () => void}, {failed: boolean}> {
  state = {failed: false};
  static getDerivedStateFromError() {return {failed: true};}
  componentDidCatch() {this.props.onUnavailable();}
  render() {return this.state.failed ? null : this.props.children;}
}
function StagedView({view, active, staging}: {
  readonly view: NativeAssetWindowStage<SavedWindowContents>; readonly active: boolean; readonly staging: AssetWindowStaging<SavedWindowContents>;
}) {
  const native = useRef<HTMLElement | undefined>(undefined);
  const ready = useMemo(() => (element: HTMLElement) => {native.current = element; staging.ready(view.key, element);}, [staging, view]);
  const unavailable = useMemo(() => () => staging.fail(view.key), [staging, view]);
  const attach = useMemo(() => (element: HTMLDivElement | null) => {
    staging.attach(view.key, element);
    if (element && native.current) staging.ready(view.key, native.current);
  }, [staging, view]);
  const contents = view.contents;
  // Native editors capture their presentation identity. Revealing the same
  // stage must not look like a replacement read or retire that presentation.
  const systemView = useMemo(() => isSavedSystemWindowContents(contents) ? {...view, contents} : undefined, [view, contents]);
  const assetView = useMemo(() => !isSavedSystemWindowContents(contents) ? {...view, contents} : undefined, [view, contents]);
  return <div ref={attach} className={systemView ? "ui-window-saved-system" : undefined} hidden={!active} inert={!active || undefined} aria-label="Saved view shown by automation">
    <NativeViewBoundary onUnavailable={unavailable}>{systemView
      ? <NativeSystemWindow view={systemView} onReady={ready} onUnavailable={unavailable}/>
      : assetView ? <NativeAssetWindow view={assetView} onReady={ready} onUnavailable={unavailable}/> : null}</NativeViewBoundary>
  </div>;
}
/** Reuse the original staging lifecycle for either saved Asset or System data. */
export function SavedWindowPresentation({staging}: {readonly staging: AssetWindowStaging<SavedWindowContents>}) {
  const snapshot = useSyncExternalStore(staging.subscribe, staging.getSnapshot, staging.getSnapshot);
  return <>{snapshot.active ? <StagedView key={snapshot.active.key} view={snapshot.active} active staging={staging}/> : null}
    {snapshot.staged ? <StagedView key={snapshot.staged.key} view={snapshot.staged} active={false} staging={staging}/> : null}</>;
}
