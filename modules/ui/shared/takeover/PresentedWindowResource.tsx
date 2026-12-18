import type { Ref } from "react";
import type { UiPresentationDetail, UiPresentationIntent } from "../../../contracts/headless";
import {isUiSystemPresentationIntent} from "../../../contracts/headless";

export function PresentedWindowResource({ intent, detail, elementRef }: {
  readonly intent: UiPresentationIntent;
  readonly detail: UiPresentationDetail;
  readonly elementRef: Ref<HTMLElement>;
}) {
  // Saved Asset/System readiness requires real native contents, never a summary.
  if (intent.action === "show-asset" || isUiSystemPresentationIntent(intent)) return null;
  const resourceId = "modelRecordId" in intent ? intent.modelRecordId : "reference" in intent ? intent.reference.contextId : "runId" in intent ? intent.runId :
    "artifactId" in intent ? intent.artifactId : "versionId" in intent ? intent.versionId : intent.taskId;
  return (
    <section ref={elementRef} className="ui-panel ui-panel--compact ui-window-resource" aria-label="Resource shown by automation">
      <h2>{detail.title}</h2>
      {detail.summary ? <p>{detail.summary}</p> : null}
      <code>{resourceId}</code>
      {intent.action === "show-model" ? <p>Saved version <code>{intent.modelUpdatedAt}</code></p> : null}
      {intent.action === "show-data-source" ? <p>File <code>{intent.fileId}</code> · source revision {intent.taskRevision}</p> : null}
      {intent.action === "show-dataset-version" ? <p>Dataset <code>{intent.datasetId}</code> · digest <code>{intent.versionDigest}</code></p> : null}
      {intent.action === "show-context-artifact" ? <p>Digest <code>{intent.reference.artifactDigest}</code></p> : null}
    </section>
  );
}
