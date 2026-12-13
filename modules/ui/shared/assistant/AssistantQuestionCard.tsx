import {useEffect, useId, useRef, useState, type ReactNode} from "react";
import {readHeadlessUserInputQuestionPresentation, type HeadlessUserInputQuestion} from "../../../contracts/headless";
import type {FrontierAssistantView} from "../../../contracts/frontier-assistant";
import {questionKey, validateQuestionDraft, type AssistantQuestionDraft} from "./assistantQuestionDraft";

export interface AssistantQuestionCardProps {
  readonly card: NonNullable<FrontierAssistantView["question"]>;
  readonly draft: AssistantQuestionDraft;
  readonly busy: boolean;
  readonly unconfirmed: boolean;
  readonly disabled: boolean;
  /** Original app controls supplied by trusted UI composition, never protocol data. */
  readonly approvalControls?: ReactNode;
  readonly onChange: (question: HeadlessUserInputQuestion, fieldId: string, value: string | readonly string[]) => boolean;
  readonly onSubmit: (question: HeadlessUserInputQuestion) => void;
  readonly onCancel: (question: HeadlessUserInputQuestion) => void;
}
/** Fixed app controls only. Data never chooses markup, functions or navigation. */
export function AssistantQuestionCard({card, draft, busy, unconfirmed, disabled, approvalControls, onChange, onSubmit, onCancel}: AssistantQuestionCardProps) {
  const question = readHeadlessUserInputQuestionPresentation(card.question), id = useId(), form = useRef<HTMLFormElement>(null),
    feedback = useRef<HTMLParagraphElement>(null);
  const [attempted, setAttempted] = useState(false), [notice, setNotice] = useState<string>(), [now, setNow] = useState(Date.now);
  const key = question ? questionKey(question) : "unavailable";
  useEffect(() => {setAttempted(false); setNotice(undefined); setNow(Date.now());}, [key]);
  useEffect(() => {
    if (!question || card.state !== "pending") return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [key, card.state]);
  if (!question) return <section className="ui-assistant-question"><p>This question is not available. Check status.</p></section>;
  const expired = now >= question.expiresAt, locked = disabled || busy || unconfirmed || expired || card.state !== "pending";
  const errors = attempted && question.kind === "form" ? validateQuestionDraft(question, draft, now).errors : {};
  const set = (fieldId: string, value: string | readonly string[]) => {
    if (!locked && !onChange(question, fieldId, value)) setNotice("That value cannot be used here. Check the limits. Use Settings for API keys and passwords.");
    else setNotice(undefined);
  };
  const status = busy ? "Sending your answer…" : unconfirmed ? "The answer was not confirmed. Check status before trying again." :
    card.state === "answered" ? "Your answer was received." : card.state === "cancelled" ? "This question was cancelled. Other accepted work is unchanged." :
    expired ? "This question has expired. Check status for the current request." : disabled ? "Check status before answering this question." :
    "Your answer is needed. It does not grant permissions.";
  return <section className="ui-assistant-question" aria-labelledby={id + "-title"}>
    <h3 id={id + "-title"}>{question.title}</h3><p>{question.explanation}</p>
    {/* The registered drawer owns lifecycle announcements. Field feedback is
        linked to its input and focused explicitly when validation rejects. */}
    <p>{status}</p>
    {card.state === "pending" && question.kind === "form" ? <form ref={form} noValidate aria-labelledby={id + "-title"}
      aria-describedby={notice || errors.$form || errors.$question ? id + "-feedback" : undefined} onSubmit={event => {
      event.preventDefault(); if (locked) return; setAttempted(true);
      const checked = validateQuestionDraft(question, draft, Date.now());
      if (checked.answer) onSubmit(question);
      else queueMicrotask(() => (form.current?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? feedback.current)?.focus());
    }}>
      <p>Fields marked Required must be completed. Check the shown defaults before submitting.</p>
      {question.fields.map(field => {
        const fieldId = id + "-" + field.id, helpId = fieldId + "-help", errorId = fieldId + "-error", error = errors[field.id];
        const describedBy = error ? helpId + " " + errorId : helpId;
        const raw = draft[field.id], current = typeof raw === "string" ? raw : "";
        const label = `${field.label}${field.required ? " (Required)" : " (Optional)"}`;
        const help = [field.help, field.kind === "text" ? `${field.required ? "Enter" : "Leave blank, or enter"} ${Math.max(field.minLength, field.required ? 1 : 0)} to ${field.maxLength} characters.` :
          field.kind === "number" ? `${field.integer ? "Whole numbers" : "Numbers"} from ${field.min} to ${field.max}.` :
          field.kind === "multiple-choice" ? `${field.required ? "Choose" : "Leave blank, or choose"} ${Math.max(field.minItems, field.required ? 1 : 0)} to ${field.maxItems} options.` :
          "Choose one option.", field.default === undefined ? undefined : "This field starts with a default. You can change it."].filter(Boolean).join(" ");
        let control;
        if (field.kind === "multiple-choice") control = <fieldset disabled={locked} aria-describedby={describedBy}>
          <legend>{label}</legend>{field.choices.map(choice => <label key={choice.id} className="ui-assistant-question__choice">
            <input type="checkbox" value={choice.id} checked={Array.isArray(raw) && raw.includes(choice.id)} aria-invalid={!!error}
              onChange={event => {const selected = Array.isArray(raw) ? raw : [];
                set(field.id, event.currentTarget.checked ? [...selected, choice.id] : selected.filter(value => value !== choice.id));}}/>{choice.label}
          </label>)}</fieldset>;
        else if (field.kind === "boolean" || field.kind === "choice") {
          const offered = field.kind === "boolean" ? [{id: "true", label: "Yes"}, {id: "false", label: "No"}] : field.choices;
          const choices = field.required ? offered : [{id: "", label: "No preference"}, ...offered];
          control = <fieldset disabled={locked} aria-describedby={describedBy}><legend>{label}</legend>
            {choices.map(choice => <label key={choice.id} className="ui-assistant-question__choice">
              <input type="radio" name={fieldId} value={choice.id} checked={current === choice.id} aria-invalid={!!error}
                onChange={() => set(field.id, choice.id)}/>{choice.label}</label>)}
          </fieldset>;
        } else if (field.kind === "resource") control = <><label htmlFor={fieldId}>{label}</label>
          <select id={fieldId} disabled={locked} value={current} aria-describedby={describedBy} aria-invalid={!!error}
            onChange={event => set(field.id, event.currentTarget.value)}><option value="">Choose a saved resource</option>
            {field.choices.map(choice => <option key={choice.id} value={choice.id}>{choice.label}</option>)}</select></>;
        else if (field.kind === "text" && (field.maxLength > 160 || typeof field.default === "string" && /[\r\n]/.test(field.default)))
          control = <><label htmlFor={fieldId}>{label}</label><textarea id={fieldId} disabled={locked} value={current} rows={3}
            minLength={field.minLength} maxLength={field.maxLength} required={field.required} aria-describedby={describedBy} aria-invalid={!!error}
            onChange={event => set(field.id, event.currentTarget.value)}/></>;
        else control = <><label htmlFor={fieldId}>{label}</label><input id={fieldId} disabled={locked}
          type={field.kind === "number" ? "number" : "text"} value={current} aria-describedby={describedBy} aria-invalid={!!error}
          required={field.required} {...(field.kind === "number" ? {min: field.min, max: field.max, step: field.integer ? 1 : "any"} :
            field.kind === "text" ? {minLength: field.minLength, maxLength: field.maxLength} : {})} onChange={event => set(field.id, event.currentTarget.value)}/></>;
        return <div key={field.id} className="ui-assistant-question__field">{control}<p id={helpId}>{help}</p>
          {error ? <p id={errorId} className="ui-assistant-question__error">{error}</p> : null}</div>;
      })}
      {notice || errors.$form || errors.$question ? <p ref={feedback} id={id + "-feedback"} tabIndex={-1}>
        {notice ?? errors.$form ?? errors.$question}</p> : null}
      <div className="ui-assistant-drawer__actions"><button type="submit" disabled={locked}>Submit answers</button>
        <button type="button" disabled={locked} onClick={() => onCancel(question)}>Cancel question</button></div>
    </form> : card.state === "pending" ? <>
      <p>This request uses the app’s original permission controls. A form answer cannot approve it.</p>
      <p>Cancelling this question does not change any app permission or stop accepted work.</p>
      {approvalControls ? <fieldset disabled={locked}><legend>Review permissions</legend>{approvalControls}</fieldset> :
        <p>The matching permission review is not available here. Check the assistant status.</p>}
      <button type="button" disabled={locked} onClick={() => onCancel(question)}>Cancel question</button>
    </> : null}
  </section>;
}
