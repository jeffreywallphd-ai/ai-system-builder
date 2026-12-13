import {AssistantQuestionSurface} from "./AssistantQuestionSurface";
import {questionKey} from "./assistantQuestionDraft";
import type {ConnectedQuestionController, ConnectedQuestionSnapshot} from "./connectedQuestionController";

/** App controls for ordinary connected-assistant input. The original neutral
 * renderer and controller retain validation, currentness and private drafts. */
export function ConnectedQuestionPanel({controller, snapshot, enabled = true}: {
  readonly controller: ConnectedQuestionController;
  readonly snapshot: ConnectedQuestionSnapshot;
  readonly enabled?: boolean;
}) {
  if (snapshot.retired) return null;
  const check = <button type="button" disabled={!enabled || snapshot.loading} onClick={() => void controller.refresh(true)}>Check connected questions</button>;
  if (snapshot.entries.length === 0) return <div className="ui-assistant-drawer__connection">{check}</div>;
  return <section className="ui-assistant-drawer__plan-controls" aria-label="Questions from a connected assistant">
    <h3>Questions from a connected assistant</h3>
    <p>These answers go to the connected assistant. They do not approve actions or stop other work.</p>
    {check}
    {snapshot.entries.map(entry => <div key={questionKey(entry.question)}>
      {/* Contextual result text; the drawer/notification center owns announcements. */}
      {entry.state !== "pending" ? <p>{entry.state === "answered" ?
        "The app recorded an answer for this question." : "This question was cancelled. Other accepted work is unchanged."}</p> : <>
        <AssistantQuestionSurface card={{state: entry.state, question: entry.question}} draft={entry.draft}
          busy={entry.busy} unconfirmed={entry.unconfirmed} disabled={!enabled || entry.unavailable}
          onChange={(question, fieldId, value) => controller.setValue(question, fieldId, value)}
          onSubmit={question => {void controller.answer(question);}} onCancel={question => {void controller.answer(question, true);}}/>
        {entry.unconfirmed && entry.canRetry ? <button type="button" disabled={!enabled || entry.busy || entry.question.expiresAt <= Date.now()}
          onClick={() => {void controller.retryAnswer(entry.question);}}>Resend the same answer</button> : null}
      </>}
    </div>)}
  </section>;
}
