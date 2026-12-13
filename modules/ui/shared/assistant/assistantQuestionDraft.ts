import {copyBoundedPassiveData, hasKnownPassiveCredential, readStrictPassiveRecord} from "../../../contracts/shared";
import {HEADLESS_USER_INPUT_LIMITS, HEADLESS_USER_INPUT_VERSION, readHeadlessUserInputAnswer,
  type HeadlessUserInputAnswer, type HeadlessUserInputQuestion, type HeadlessUserInputValue} from "../../../contracts/headless";

/** Private, volatile UI input. Never append it to the transcript or persist it. */
export type AssistantQuestionDraft = Readonly<Record<string, string | readonly string[]>>;
export const questionKey = (question: HeadlessUserInputQuestion) => JSON.stringify(question.target);
export function createQuestionDraft(question: HeadlessUserInputQuestion): AssistantQuestionDraft {
  if (question.kind !== "form") return Object.freeze({});
  return Object.freeze(Object.fromEntries(question.fields.map(field => [field.id,
    field.kind === "multiple-choice" ? Object.freeze([...(field.default ?? [])]) : field.default === undefined ? "" : String(field.default)])));
}
export function readQuestionDraft(value: unknown, question: HeadlessUserInputQuestion): AssistantQuestionDraft | undefined {
  try {
    if (question.kind !== "form") return;
    const copy = copyBoundedPassiveData(value), row = readStrictPassiveRecord(copy, question.fields.map(field => field.id));
    if (new TextEncoder().encode(JSON.stringify(row)).length > HEADLESS_USER_INPUT_LIMITS.answerBytes * 2) return;
    const result: Record<string, string | readonly string[]> = {};
    for (const field of question.fields) {
      const current = row[field.id];
      if (field.kind === "multiple-choice") {
        if (!Array.isArray(current) || current.length > field.choices.length || new Set(current).size !== current.length ||
            !current.every(id => typeof id === "string" && field.choices.some(choice => choice.id === id))) return;
        result[field.id] = Object.freeze([...current]);
      } else {
        if (typeof current !== "string" || hasKnownPassiveCredential(current)) return;
        if (field.kind === "text" ? current.length > field.maxLength : field.kind === "number" ? current.length > 64 :
            field.kind === "boolean" ? !["", "true", "false"].includes(current) :
            current !== "" && !field.choices.some(choice => choice.id === current)) return;
        result[field.id] = current;
      }
    }
    return Object.freeze(result);
  } catch {return;}
}
/** UI feedback only; the original host must independently validate the answer. */
export function validateQuestionDraft(question: HeadlessUserInputQuestion, draft: AssistantQuestionDraft, now: number): {
  readonly answer?: HeadlessUserInputAnswer; readonly errors: Readonly<Record<string, string>>;
} {
  const errors: Record<string, string> = {};
  if (!Number.isSafeInteger(now) || now >= question.expiresAt) return {errors: Object.freeze({$question: "This question has expired. Check status for the current request."})};
  const safe = readQuestionDraft(draft, question);
  if (!safe || question.kind !== "form") return {errors: Object.freeze({$form: "These answers cannot be used. Do not enter API keys or passwords here. Use Settings for secrets."})};
  const values: {fieldId: string; value: HeadlessUserInputValue}[] = [];
  for (const field of question.fields) {
    const raw = safe[field.id];
    if (field.kind === "multiple-choice") {
      if (!Array.isArray(raw)) {errors[field.id] = "Choose from the listed options."; continue;}
      // An optional unanswered field is absent, not a supplied value violating
      // minItems. A permitted explicit empty selection keeps its prior meaning.
      if (!field.required && raw.length === 0 && field.minItems > 0) continue;
      if (raw.length < Math.max(field.minItems, field.required ? 1 : 0) || raw.length > field.maxItems)
        errors[field.id] = `Choose ${Math.max(field.minItems, field.required ? 1 : 0)} to ${field.maxItems} options.`;
      else values.push({fieldId: field.id, value: raw});
      continue;
    }
    if (typeof raw !== "string") {errors[field.id] = "Complete this field."; continue;}
    if (raw === "") {if (field.required) errors[field.id] = "Complete this required field."; continue;}
    if (field.kind === "number") {
      const value = Number(raw);
      if (!raw.trim() || !Number.isFinite(value) || value < field.min || value > field.max || field.integer && !Number.isSafeInteger(value))
        errors[field.id] = `Enter ${field.integer ? "a whole number" : "a number"} from ${field.min} to ${field.max}.`;
      else values.push({fieldId: field.id, value});
    } else if (field.kind === "boolean") values.push({fieldId: field.id, value: raw === "true"});
    else if (field.kind === "text" && (raw.length < field.minLength || field.required && !raw.trim()))
      errors[field.id] = `Enter ${Math.max(field.minLength, field.required ? 1 : 0)} to ${field.maxLength} characters.`;
    else values.push({fieldId: field.id, value: raw});
  }
  if (Object.keys(errors).length) return {errors: Object.freeze(errors)};
  const answer = readHeadlessUserInputAnswer({version: HEADLESS_USER_INPUT_VERSION, target: question.target, kind: "answer", values}, question,
    {target: question.target, now, deadline: question.expiresAt});
  return answer ? {answer, errors: Object.freeze({})} : {errors: Object.freeze({$form: "Keep all answers short and within the field limits. Do not enter secrets."})};
}
