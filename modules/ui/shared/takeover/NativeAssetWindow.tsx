import {Component, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type ReactNode} from "react";
import type {AssetWindowContents} from "../../../application/ports/asset/asset-window-contents-read.port";
import {normalizeAssetCompositionPlan, type AssetCompositionPlan} from "../../../contracts/asset-composition";
import {readHeadlessAssetWindowTarget, type HeadlessAssetWindowTarget} from "../../../contracts/headless";
import {isWorkspaceId} from "../../../contracts/workspace";
import {AssetLibraryDefinitionDetailView} from "../asset-library/assetLibraryDetailPanels";
import {mapAssetDefinitionDetail} from "../asset-library/assetLibraryMappers";
import {AssetStudioWorkspace} from "../asset-studio/UnifiedAssetStudio";
import type {AssetStudioClient} from "../asset-studio/AssetStudioManager";
import {AssetDerivedCustomizationEditor, type AssetDerivedCustomizationClient} from "../asset-authoring/AssetDerivedCustomizationEditor";
import type {AssetWindowStaging, NativeAssetWindowStage} from "./assetWindowStaging";

// Presentation has no client authority. The original editors retain their own
// read-only handler guards; an accidental new call fails closed here as well.
async function unavailable(): Promise<never> {throw new Error("This saved view is read-only.");}
const studioClient: AssetStudioClient = Object.freeze({start: unavailable, propose: unavailable, review: unavailable,
  list: unavailable, createAssetDraft: unavailable, updateAssetDraft: unavailable, readAssetDraft: unavailable,
  listAssetDrafts: unavailable, reviewAssetDraft: unavailable, publishAssetDraft: unavailable, abandonAssetDraft: unavailable});
const customizationClient: AssetDerivedCustomizationClient = Object.freeze({listCustomizationTargets: unavailable,
  readCustomizationTarget: unavailable, listDerivedCustomizations: unavailable, createDerivedCustomization: unavailable,
  updateDerivedCustomization: unavailable, reviewDerivedCustomization: unavailable, publishDerivedCustomization: unavailable,
  abandonDerivedCustomization: unavailable});

function exactContents(contents: AssetWindowContents): AssetWindowContents | undefined {
  try {
    const target = readHeadlessAssetWindowTarget(contents.target);
    if (!isWorkspaceId(contents.workspaceId) || contents.effects !== "none" || contents.executionReadiness !== "not-checked") return;
    if (contents.kind === "definition") {
      if (target.kind !== "catalog" && target.kind !== "user-library") return;
      if (contents.view.definition.definitionId !== target.definitionRef.id || contents.view.definition.version !== target.definitionRef.version) return;
    } else if (contents.kind === "studio-draft") {
      if (target.kind !== "studio-draft" || contents.view.record.workspaceId !== contents.workspaceId ||
          contents.view.record.draftId !== target.draftId || contents.view.record.revision !== target.expectedRevision) return;
    } else if (contents.kind === "derived-draft") {
      if (target.kind !== "derived-draft" || contents.view.record.workspaceId !== contents.workspaceId ||
          contents.view.record.customizationId !== target.customizationId || contents.view.record.revision !== target.expectedRevision) return;
    } else {
      if (target.kind !== contents.kind || target.kind !== "composition-plan" && target.kind !== "setup" && target.kind !== "validation") return;
      const plan = normalizeAssetCompositionPlan(contents.plan);
      if (plan.targetWorkspaceId !== contents.workspaceId || plan.planId !== target.planId || plan.updatedAt !== target.planUpdatedAt) return;
      if (contents.kind === "setup" || contents.kind === "validation") {
        // The original private read owner validates the full preview. Match
        // its saved identity here without inventing another host authority.
        const preview = contents.preview;
        if (preview.workspaceId !== contents.workspaceId || preview.kind !== "saved-plan" || preview.effects !== "none" ||
            preview.executionReadiness !== "not-checked" || preview.sourcePlan?.planId !== plan.planId ||
            preview.sourcePlan.updatedAt !== plan.updatedAt || preview.sourcePlan.status !== plan.status) return;
      }
    }
    return contents;
  } catch {return undefined;}
}

/** An authenticated private reply must still name the captured delivered view. */
export function readNativeAssetWindowContents(raw: unknown, target: HeadlessAssetWindowTarget, workspaceId: string) {
  try {
    const captured = structuredClone(raw) as AssetWindowContents;
    const contents = exactContents(captured);
    return contents?.workspaceId === workspaceId && JSON.stringify(readHeadlessAssetWindowTarget(contents.target)) ===
      JSON.stringify(readHeadlessAssetWindowTarget(target)) ? contents : undefined;
  } catch {return undefined;}
}

function SavedPlan({contents, isCurrent, onReady}: {
  readonly contents: Extract<AssetWindowContents, {kind: "composition-plan" | "setup" | "validation"}>;
  readonly isCurrent: () => boolean;
  readonly onReady: (element: HTMLElement) => void;
}) {
  const element = useRef<HTMLElement>(null), plan = contents.plan;
  useLayoutEffect(() => {
    if (isCurrent() && element.current?.isConnected) onReady(element.current);
  }, [contents, isCurrent, onReady]);
  const title = contents.kind === "setup" ? "Saved asset setup" : contents.kind === "validation" ? "Saved asset validation" : "Saved composition plan";
  return <section ref={element} className="ui-panel ui-panel--sectioned" aria-label={title}>
    <header className="ui-panel__section-header"><h2>{title}: {plan.name}</h2></header>
    <p>Read-only saved plan. Execution readiness has not been checked.</p>
    <dl><dt>Plan</dt><dd>{plan.planId}</dd><dt>Saved version</dt><dd>{plan.updatedAt}</dd>
      <dt>Status</dt><dd>{plan.status}</dd><dt>Planning readiness</dt><dd>{plan.planningSummary.planningReadiness}</dd></dl>
    {plan.description ? <p>{plan.description}</p> : null}
    <section aria-label="Selected assets"><h3>Selected assets</h3><ul>{plan.nodes.map(node => <li key={node.nodeId}>
      <h4>{node.label ?? node.selectedProjection.displayLabel ?? node.nodeId}</h4>
      <dl><dt>Node</dt><dd>{node.nodeId}</dd><dt>Role</dt><dd>{node.role}</dd><dt>Status</dt><dd>{node.status}</dd>
        <dt>Definition</dt><dd>{(node.effectiveAssetReference ?? node.selectedProjection.effectiveAssetReference)?.id ?? "Not specified"}
          {" · "}{(node.effectiveAssetReference ?? node.selectedProjection.effectiveAssetReference)?.version ?? "No version"}</dd>
        <dt>Projection</dt><dd>{node.selectedProjection.projectionId}</dd></dl>
      {node.summary ? <p>{node.summary}</p> : null}
      {contents.kind === "setup" ? <><h5>Required capabilities</h5><pre>{JSON.stringify(node.requiredCapabilities, null, 2)}</pre>
        <h5>Provided capabilities</h5><pre>{JSON.stringify(node.providedCapabilities, null, 2)}</pre></> : null}
      {node.diagnostics.length ? <pre aria-label={`Diagnostics for ${node.nodeId}`}>{JSON.stringify(node.diagnostics, null, 2)}</pre> : null}
      {node.blockers.length ? <pre aria-label={`Unavailable requirements for ${node.nodeId}`}>{JSON.stringify(node.blockers, null, 2)}</pre> : null}
    </li>)}</ul></section>
    <section aria-label="Asset connections"><h3>Connections</h3><ul>{plan.relationships.map(link => <li key={link.relationshipId}>
      {link.sourceNodeId} → {link.targetNodeId} · {link.kind} · {link.compatibilityStatus}
      {link.label ? <p>{link.label}</p> : null}{link.summary ? <p>{link.summary}</p> : null}
      <pre>{JSON.stringify({diagnostics: link.diagnostics, requirements: link.blockers}, null, 2)}</pre>
    </li>)}</ul></section>
    <PlanFacts plan={plan}/>
    {contents.kind === "setup" || contents.kind === "validation" ? <section aria-label="Planning validation"><h3>Planning validation</h3>
      <p>{contents.preview.planningStatus} · {contents.preview.planningReadiness}</p>
      <ul>{contents.preview.nodes.map(node => <li key={node.nodeId}>{node.nodeId} · {node.assetRef?.id} · {node.status}</li>)}</ul>
      <ul aria-label="Validation issues">{contents.preview.issues.map((issue, index) => <li key={index}>
        {issue.severity} · {issue.category} · {issue.code}{issue.nodeId ? ` · ${issue.nodeId}` : ""}{issue.fieldId ? ` · ${issue.fieldId}` : ""}
      </li>)}</ul>
    </section> : null}
  </section>;
}
function PlanFacts({plan}: {readonly plan: AssetCompositionPlan}) {
  return <><details><summary>Saved projections and provenance</summary><pre>{JSON.stringify({projections: plan.selectedProjections, provenance: plan.provenance}, null, 2)}</pre></details>
    <details><summary>Saved diagnostics and requirements</summary><pre>{JSON.stringify({summary: plan.planningSummary,
      diagnostics: plan.compatibilityDiagnostics, requirements: plan.blockers}, null, 2)}</pre></details></>;
}

/** Original editors render their exact saved contents; none can fetch or save. */
export function NativeAssetWindow({view, onReady, onUnavailable}: {
  readonly view: NativeAssetWindowStage;
  readonly onReady: (element: HTMLElement) => void;
  readonly onUnavailable: () => void;
}) {
  const contents = useMemo(() => exactContents(view.contents), [view]);
  useLayoutEffect(() => {if (!contents || !view.isCurrent()) onUnavailable();}, [contents, view, onUnavailable]);
  const presentation = useMemo(() => ({isCurrent: view.isCurrent, onReady}), [view, onReady]);
  const studioPresentation = useMemo(() => contents?.kind === "studio-draft" && contents.target.kind === "studio-draft"
    ? {...presentation, view: contents.view, expectedRevision: contents.target.expectedRevision} : undefined, [contents, presentation]);
  const derivedPresentation = useMemo(() => contents?.kind === "derived-draft" && contents.target.kind === "derived-draft"
    ? {...presentation, view: contents.view, customizationId: contents.target.customizationId, expectedRevision: contents.target.expectedRevision}
    : undefined, [contents, presentation]);
  const definitionPresentation = useMemo(() => contents?.kind === "definition" && (contents.target.kind === "catalog" || contents.target.kind === "user-library")
    ? {...presentation, target: contents.target} : undefined, [contents, presentation]);
  if (!contents) return null;
  const target = contents.target;
  if (contents.kind === "definition" && (target.kind === "catalog" || target.kind === "user-library")) {
    return <AssetLibraryDefinitionDetailView detail={mapAssetDefinitionDetail(contents.view)} isLoading={false}
      isLoadingValidation={false} onLoadValidationDetails={() => {}} presentation={definitionPresentation}/>;
  }
  if (contents.kind === "studio-draft" && target.kind === "studio-draft") return <AssetStudioWorkspace workspaceId={contents.workspaceId}
    client={studioClient} initialDraftId={target.draftId} presentation={studioPresentation}/>;
  if (contents.kind === "derived-draft" && target.kind === "derived-draft") return <AssetDerivedCustomizationEditor workspaceId={contents.workspaceId}
    client={customizationClient} presentation={derivedPresentation}/>;
  if (contents.kind === "composition-plan" || contents.kind === "setup" || contents.kind === "validation") return <SavedPlan contents={contents} {...presentation}/>;
  return null;
}

class NativeViewBoundary extends Component<{readonly children: ReactNode; readonly onUnavailable: () => void}, {failed: boolean}> {
  state = {failed: false};
  static getDerivedStateFromError() {return {failed: true};}
  componentDidCatch() {this.props.onUnavailable();}
  render() {return this.state.failed ? null : this.props.children;}
}
function StagedView({view, active, staging}: {readonly view: NativeAssetWindowStage; readonly active: boolean; readonly staging: AssetWindowStaging}) {
  const native = useRef<HTMLElement | undefined>(undefined);
  const ready = useMemo(() => (element: HTMLElement) => {native.current = element; staging.ready(view.key, element);}, [staging, view]);
  const unavailable = useMemo(() => () => staging.fail(view.key), [staging, view]);
  const attach = useMemo(() => (element: HTMLDivElement | null) => {
    staging.attach(view.key, element);
    // Child layout effects may report readiness before the wrapper's ref is
    // attached. Both must refer to the same connected committed subtree.
    if (element && native.current) staging.ready(view.key, native.current);
  }, [staging, view]);
  return <div ref={attach} hidden={!active} inert={!active || undefined} aria-label="Saved Asset view shown by automation">
    <NativeViewBoundary onUnavailable={unavailable}><NativeAssetWindow view={view} onReady={ready} onUnavailable={unavailable}/></NativeViewBoundary>
  </div>;
}
/** Render beside the mounted manual surface. Host queues own final reveal. */
export function AssetWindowPresentation({staging}: {readonly staging: AssetWindowStaging}) {
  const snapshot = useSyncExternalStore(staging.subscribe, staging.getSnapshot, staging.getSnapshot);
  return <>{snapshot.active ? <StagedView key={snapshot.active.key} view={snapshot.active} active staging={staging}/> : null}
    {snapshot.staged ? <StagedView key={snapshot.staged.key} view={snapshot.staged} active={false} staging={staging}/> : null}</>;
}
