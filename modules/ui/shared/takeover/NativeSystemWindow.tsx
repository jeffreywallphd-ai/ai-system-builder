import {useLayoutEffect, useMemo, useRef, useState} from "react";
import type {NativeAssetWindowStage} from "./assetWindowStaging";
import {readNativeSystemWindowContents, type SavedSystemWindowContents} from "./savedWindowContents";
import {SystemCompositionPreview} from "../system-builder/SystemCompositionPreview";

/** Expand on request and cap displayed text; private data never becomes HTML. */
function SavedData({label, value}: {readonly label: string; readonly value: unknown}) {
  const [open, setOpen] = useState(false);
  const text = useMemo(() => open ? JSON.stringify(value, null, 2) : "", [open, value]);
  return <details open={open} onToggle={event => setOpen(event.currentTarget.open)}><summary>{label}</summary>
    {open ? <><pre>{text.slice(0, 16_384)}</pre>{text.length > 16_384 ? <p>Only the first part is shown.</p> : null}</> : null}</details>;
}

/** Exact saved view only: no editor, fetch, writer, provider or runtime client. */
export function NativeSystemWindow({view, onReady, onUnavailable}: {
  readonly view: NativeAssetWindowStage<SavedSystemWindowContents>;
  readonly onReady: (element: HTMLElement) => void;
  readonly onUnavailable: () => void;
}) {
  const contents = useMemo(() => readNativeSystemWindowContents(view.contents, view.contents.target, view.contents.workspaceId), [view]);
  const root = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!contents || !view.isCurrent()) {onUnavailable(); return;}
    if (root.current?.isConnected) onReady(root.current);
  }, [contents, view, onReady, onUnavailable]);
  if (!contents) return null;
  const {record, revision, target} = contents;
  const title = "kind" in contents ? contents.kind === "test" ? "Saved System test results" : contents.kind === "release" ? "Saved System publication" : "Saved System build"
    : "action" in target && target.action === "select-component" ? "Saved System component" : "action" in target && target.action === "show-validation" ? "Saved System validation" : "Saved System composition";
  const selected = "action" in target && target.action === "select-component" ? revision.instances.find(item => item.instanceId === target.instanceId) : undefined;
  return <section ref={root} className="ui-panel ui-panel--sectioned" aria-label={title}>
    <header className="ui-panel__section-header"><h2>{title}: {record.name}</h2></header>
    <p>Read-only saved view. This does not edit, publish or run the System.</p>
    <p>Execution readiness has not been checked.</p>
    <dl><dt>System</dt><dd>{record.systemId}</dd><dt>Saved revision</dt><dd>{revision.revisionId}</dd>
      <dt>Components</dt><dd>{revision.instances.length}</dd><dt>Connections</dt><dd>{revision.bindings.length}</dd></dl>
    {record.currentRevisionId !== revision.revisionId ? <p>This evidence refers to an earlier saved revision.</p> : null}
    {selected ? <section aria-label="Selected component"><h3>{selected.displayName ?? selected.instanceId}</h3>
      <dl><dt>Component</dt><dd>{selected.instanceId}</dd><dt>Asset</dt><dd>{selected.definitionRef.id} · {selected.definitionRef.version}</dd></dl>
      <SavedData label="Saved component configuration" value={selected.selectedConfiguration ?? {}}/>
    </section> : null}
    {"kind" in contents ? <section aria-label="Saved evidence">
      <dl><dt>Build</dt><dd>{contents.build.buildId}</dd><dt>Build status</dt><dd>{contents.build.status}</dd>
        <dt>Build revision</dt><dd>{contents.build.revision}</dd></dl>
      {contents.kind === "test" ? <><p>The saved report was verified. It covers the fixed built-system test profile only.</p>
        <dl><dt>Test task</dt><dd>{contents.testTaskId}</dd><dt>Report status</dt><dd>{contents.report.status}</dd>
          <dt>Passed</dt><dd>{contents.report.counts.passed}</dd><dt>Failed</dt><dd>{contents.report.counts.failed}</dd>
          <dt>Not applicable</dt><dd>{contents.report.counts.notApplicable}</dd></dl>
        <ul aria-label="Saved test cases">{contents.report.cases.map(item => <li key={item.id}>{item.id}: {item.outcome}</li>)}</ul>
      </> : <p>The saved record is shown. Its artifact bytes have not been checked for this view.</p>}
      {contents.kind === "release" ? <dl><dt>Publication</dt><dd>{contents.release.releaseId}</dd>
        <dt>Publication digest</dt><dd>{contents.release.releaseDigest}</dd><dt>Approved at</dt><dd>{contents.release.approvedAt}</dd></dl> : null}
      <SavedData label="Saved build record" value={contents.build}/>
    </section> : null}
    <section aria-label="Saved validation results"><h3>Saved validation results</h3>
      {revision.validationIssues.length ? <><ul>{revision.validationIssues.slice(0, 100).map((issue, index) =>
        <li key={index}>{issue.severity} · {issue.category} · {issue.message}</li>)}</ul>
        {revision.validationIssues.length > 100 ? <p>Showing the first 100 of {revision.validationIssues.length} saved results.</p> : null}</>
        : <p>No validation issues were recorded in this revision. Execution readiness remains unchecked.</p>}
    </section>
    <SystemCompositionPreview systemName={record.name} instances={revision.instances} placements={revision.placements}
      rootInstanceRefs={revision.composition.rootInstanceRefs}/>
  </section>;
}
