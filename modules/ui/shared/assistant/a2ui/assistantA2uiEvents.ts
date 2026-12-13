import {copyBoundedPassiveData, readStrictPassiveRecord} from "../../../../contracts/shared";
import {isHeadlessHostIncarnationId, readHeadlessUserInputQuestionPresentation, type HeadlessUserInputQuestion} from "../../../../contracts/headless";
import {createQuestionDraft, readQuestionDraft} from "../assistantQuestionDraft";
import {assistantA2uiContext, ASSISTANT_A2UI_LIMITS, ASSISTANT_A2UI_VERSION as version} from "./assistantA2uiProtocol";

export type AssistantA2uiLocalAction =
  | Readonly<{kind: "submit" | "cancel"}>
  | Readonly<{kind: "change"; fieldId: string; value: string | readonly string[]}>;
/** Data only. Parsing a valid frame never calls a callback or proves a human action. */
export function readAssistantA2uiAction(raw: unknown, original: unknown, surfaceId: string): AssistantA2uiLocalAction | undefined {
  try {
    const question = readHeadlessUserInputQuestionPresentation(original);
    if (!question || !isHeadlessHostIncarnationId(surfaceId)) return;
    const copy = copyBoundedPassiveData(raw);
    if (new TextEncoder().encode(JSON.stringify(copy)).length > ASSISTANT_A2UI_LIMITS.eventBytes) return;
    const frame = readStrictPassiveRecord(copy, ["version", "action"]), action = readStrictPassiveRecord(frame.action,
      ["name", "surfaceId", "sourceComponentId", "timestamp", "context"]);
    if (frame.version !== version || action.surfaceId !== surfaceId || typeof action.timestamp !== "string" || action.timestamp.length > 32 ||
        !Number.isFinite(new Date(action.timestamp).getTime()) || new Date(action.timestamp).toISOString() !== action.timestamp) return;
    const changing = action.name === "change-input";
    const expected = assistantA2uiContext(question), keys = Object.keys(expected);
    const context = readStrictPassiveRecord(action.context, changing ? [...keys, "fieldId", "value"] : keys);
    if (Object.entries(expected).some(([key, value]) => context[key] !== value)) return;
    if (changing) {
      if (question.kind !== "form" || typeof context.fieldId !== "string" || Object.keys(context).length !== keys.length + 2) return;
      const index = question.fields.findIndex(field => field.id === context.fieldId);
      if (index < 0 || action.sourceComponentId !== `field_${index}`) return;
      const draft = readQuestionDraft({...createQuestionDraft(question), [context.fieldId]: context.value}, question);
      return draft ? Object.freeze({kind: "change", fieldId: context.fieldId, value: draft[context.fieldId]}) : undefined;
    }
    if (action.name === "submit-input" && action.sourceComponentId === "submit" && question.kind === "form") return Object.freeze({kind: "submit"});
    if (action.name === "cancel-input" && action.sourceComponentId === "cancel") return Object.freeze({kind: "cancel"});
  } catch {return;}
}

/** Called only by fixed local UI handlers. Values stay local; no protocol event
 * is automatically sent to a provider, MCP client, log or approval owner. */
export function createAssistantA2uiAction(action: AssistantA2uiLocalAction, question: HeadlessUserInputQuestion, surfaceId: string, now: number): unknown {
  try {
    if (!Number.isSafeInteger(now) || now < 0) return;
    const index = action.kind === "change" && question.kind === "form" ? question.fields.findIndex(field => field.id === action.fieldId) : -1;
    const value = Object.freeze({version, action: Object.freeze({name: `${action.kind}-input`, surfaceId,
      sourceComponentId: action.kind === "change" ? `field_${index}` : action.kind,
      timestamp: new Date(now).toISOString(), context: Object.freeze({...assistantA2uiContext(question),
        ...(action.kind === "change" ? {fieldId: action.fieldId, value: Array.isArray(action.value) ? Object.freeze([...action.value]) : action.value} : {})})})});
    return readAssistantA2uiAction(value, question, surfaceId) ? value : undefined;
  } catch {return;}
}
