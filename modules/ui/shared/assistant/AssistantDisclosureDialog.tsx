import {useEffect, useState} from "react";
import type {FrontierAssistantPublicApproval, FrontierAssistantView} from "../../../contracts/frontier-assistant";
import type {HeadlessPlanReviewDecisionChoice} from "../../../contracts/headless";
import {ASSISTANT_PROVIDER_LABELS as providerNames} from "../../../contracts/settings";
import {ModalDialog} from "../components/ModalDialog";

export interface AssistantDisclosureSelection {
  readonly hostIncarnationId: string;
  readonly sessionId: string;
  readonly approval: FrontierAssistantPublicApproval;
}
const number = (value: number) => value.toLocaleString();

/** Only a strictly decoded original host request may populate this trusted
 * surface. Chat text and model-authored controls cannot select a decision. */
export function AssistantDisclosureDialog({selection, view, workspaceName, busy, onClose, onDecision}: {
  readonly selection?: AssistantDisclosureSelection;
  readonly view?: FrontierAssistantView;
  readonly workspaceName: string;
  readonly busy: boolean;
  readonly onClose: () => void;
  readonly onDecision: (selection: AssistantDisclosureSelection, decision: HeadlessPlanReviewDecisionChoice) => void;
}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!selection) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [selection]);
  const approval = selection?.approval;
  const current = !!selection && !!view && view.phase === "approval-required" &&
    selection.hostIncarnationId === view.hostIncarnationId && selection.sessionId === view.sessionId &&
    JSON.stringify(approval) === JSON.stringify(view.approval);
  const expired = !!approval && (!Number.isFinite(new Date(approval.permissions.expiresAt).getTime()) || now >= approval.permissions.expiresAt);
  const disabled = busy || !current || expired;
  const decide = (choice: HeadlessPlanReviewDecisionChoice) => {
    if (!disabled && selection && selection.approval.permissions.expiresAt > Date.now()) onDecision(selection, choice);
  };
  return <ModalDialog open={!!selection} title="Review what the assistant can send" onClose={onClose}
    closeLabel="Close sharing review">
    {approval ? <div className="ui-stack ui-stack--md ui-assistant-sharing">
      <p>Send {approval.inputKind === "user" ? "your message" : "approved app results"} to
        {" "}{providerNames[approval.permissions.provider]} for this chat in <strong>{workspaceName}</strong>.</p>
      <dl className="ui-assistant-sharing__facts">
        <div><dt>Provider</dt><dd>{providerNames[approval.permissions.provider]}</dd></div>
        <div><dt>Model</dt><dd>{approval.permissions.modelId}</dd></div>
        <div><dt>This message</dt><dd>{number(approval.inputBytes)} bytes</dd></div>
        <div><dt>Provider request limit</dt><dd>{number(approval.permissions.maximumProviderCalls)}</dd></div>
        <div><dt>Output token limit</dt><dd>{number(approval.permissions.maximumAllocatedOutputTokens)}</dd></div>
        <div><dt>Input limit</dt><dd>{number(approval.permissions.maximumInputBytes)} bytes</dd></div>
        <div><dt>Time limit</dt><dd>{number(approval.permissions.maximumTurnDurationMs / 1000)} seconds</dd></div>
        <div><dt>Permission expires</dt><dd>{new Date(approval.permissions.expiresAt).toLocaleTimeString()}</dd></div>
      </dl>
      <section aria-label="Available app tools">
        <h3>App tools available to this chat</h3>
        {approval.permissions.toolNames.length ? <ul>{approval.permissions.toolNames.map(name =>
          <li key={name}>{name.replace(/^aisb_/, "").replaceAll("_", " ")}</li>)}</ul> : <p>No app tools are available.</p>}
        <p>App changes use their separate plan approvals. Window control and saving results keep their own permissions.</p>
      </section>
      {!current ? <p role="status">This request changed. Close this review and open the current request.</p> :
        expired ? <p role="status">This request expired. Check the chat status for the next action.</p> : null}
      <div className="ui-assistant-sharing__actions">
        <button type="button" disabled={disabled} onClick={() => decide({kind: "approve", mode: "whole-plan"})}>
          Approve within these limits
        </button>
        <button type="button" disabled={disabled} onClick={() => decide({kind: "approve", mode: "each-change", step: approval.step})}>
          Approve this message only
        </button>
        <button type="button" disabled={disabled} onClick={() => decide({kind: "deny"})}>Do not send</button>
        <button type="button" onClick={onClose}>Review later</button>
      </div>
      {busy ? <p role="status">Recording your decision…</p> : null}
    </div> : null}
  </ModalDialog>;
}
