import { useEffect, useId, useLayoutEffect, useRef } from "react";
import { ModalDialog } from "../components/ModalDialog";
import { useOptionalNotificationCenter } from "../notifications/NotificationProvider";
import { RevokeWindowTakeoverButton, useWindowTakeover } from "./WindowTakeoverContext";

export { useWindowTakeover, WindowTakeoverProvider } from "./WindowTakeoverContext";

export function WindowTakeoverControls({ workspaceLabel }: { workspaceLabel?: string }) {
  const { controller, state, presentationAttached } = useWindowTakeover();
  const descriptionId = useId();
  const notify = useOptionalNotificationCenter()?.publish;
  const notice = state.status === "manual" && state.notice;
  const message = notice === "revoked" ? "You have control of this window. Chat tasks can continue." :
    notice === "unavailable" ? "You have control of this window. Automation could not continue." : "";
  useEffect(() => {
    if (message) notify?.({ title: "Automation takeover", message, dedupeKey: "window-takeover-ended" });
  }, [message, notify]);
  const decline = useRef<HTMLButtonElement>(null);
  const save = state.status === "confirm-save";
  useLayoutEffect(() => {
    // Enter on Accept must not carry straight through to saving a draft.
    if (save) decline.current?.focus();
  }, [save]);
  if (!controller) return null;
  const prompt = state.status === "pending" || state.status === "confirm-save" ? state : undefined;
  return (
    <>
      <ModalDialog
        open={Boolean(prompt)}
        title="Automation takeover request"
        descriptionId={descriptionId}
        onClose={controller.revoke}
        closeLabel={save ? "Cancel takeover request" : "Decline takeover request"}
        windowConsent
        bodyClassName="ui-window-takeover-consent"
      >
        {prompt ? <>
          <div key={prompt.status} id={descriptionId} role="region" aria-label="Requested permissions" tabIndex={0} className="ui-stack ui-stack--sm">
            {save ? <p><strong>Save your draft before giving automation control of this window.</strong></p> : null}
            <p>Chat session <code>{prompt.request.agentSessionId}</code> requests control of this window.</p>
            <p>Task <code>{prompt.request.taskId}</code> in {workspaceLabel ?? prompt.request.target.workspaceId}.</p>
            {!save ? <p>This lets the chat client show saved resources in this window. You can take back control at any time.</p> : null}
            <p>Permission: show saved systems, components, validation, runs, artifacts, Models, Data sources, dataset versions, accepted Data tasks, saved Context, accepted Context tasks and Context search summaries.
              Share only their identifiers and the current view with this chat client. This does not permit editing, importing, processing, saving or publishing data.</p>
            <p>Read-only saved Asset views:</p>
            <ul aria-label="Saved Asset views permitted">
              <li>Catalog and User Library definitions.</li>
              <li>Studio and customization drafts at the selected revision.</li>
              <li>Composition plans, setup and validation at the selected saved version.</li>
            </ul>
            <p>Saved source stays in this app window. This permission shares only identifiers and view status with the chat client.</p>
            <p>Read-only saved System views:</p>
            <ul aria-label="Saved System views permitted">
              <li>Saved composition, selected component and recorded validation.</li>
              <li>Exact saved build and publication records, including their saved source revision.</li>
              <li>Verified saved reports from the fixed built-system test profile.</li>
            </ul>
            <p>Showing these views does not edit, build, test, publish, install or run a System. Model and Artifact read permissions still apply.</p>
          </div>
          <div className="ui-actions">
            <button type="button" className="ui-button ui-button--outline" ref={decline} data-modal-initial-focus onClick={controller.revoke}>
              {save ? "Cancel takeover" : "Decline"}
            </button>
            <button type="button" className="ui-button ui-button--primary" onClick={save ? controller.saveAndAccept : controller.accept}>
              {save ? "Save changes and accept takeover" : "Accept automation takeover"}
            </button>
          </div>
        </> : null}
      </ModalDialog>
      {presentationAttached ? (
        <section aria-label="Automation takeover" className="ui-panel ui-window-takeover-controls">
          <p role="status">{state.status === "activating" ? "Preparing automation takeover." : "Automation controls this window."}</p>
          <RevokeWindowTakeoverButton />
        </section>
      ) : !notify ? <p role="status" className="ui-visually-hidden">{message}</p> : null}
    </>
  );
}
