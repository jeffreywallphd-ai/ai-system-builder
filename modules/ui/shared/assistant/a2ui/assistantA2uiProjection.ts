import {copyBoundedPassiveData, readStrictPassiveRecord} from "../../../../contracts/shared";
import {isHeadlessHostIncarnationId, readHeadlessUserInputQuestionPresentation, type HeadlessUserInputQuestion} from "../../../../contracts/headless";
import {assistantA2uiContext, ASSISTANT_A2UI_CATALOG_ID as catalogId, ASSISTANT_A2UI_VERSION as version, ASSISTANT_A2UI_LIMITS as limits,
  type AssistantA2uiComponent, type AssistantA2uiDocument} from "./assistantA2uiProtocol";

const action = (question: HeadlessUserInputQuestion, name: string, fieldId?: string) => Object.freeze({event: Object.freeze({name,
  context: Object.freeze({...assistantA2uiContext(question),
    ...(fieldId ? {fieldId, value: Object.freeze({"@path": `/values/${fieldId}`})} : {})})})});

/** Locally minted surfaceId identifies one activation; it grants no authority. */
export function projectAssistantA2uiQuestion(raw: unknown, surfaceId: string): AssistantA2uiDocument | undefined {
  const question = readHeadlessUserInputQuestionPresentation(raw);
  if (!question || !isHeadlessHostIncarnationId(surfaceId)) return;
  const {version: requestVersion, target, kind, title, explanation, expiresAt} = question;
  const content: AssistantA2uiComponent[] = question.kind === "form" ? question.fields.map((field, index) => Object.freeze({
    id: `field_${index}`, component: "AISBInput", field, value: Object.freeze({"@path": `/values/${field.id}`}),
    action: action(question, "change-input", field.id)})) : [Object.freeze({id: "reference", component: "AISBApprovalReference", reference: question.reference})];
  if (question.kind === "form") content.push(Object.freeze({id: "submit", component: "AISBAction", label: "Submit answers", action: action(question, "submit-input")}));
  content.push(Object.freeze({id: "cancel", component: "AISBAction", label: "Cancel question", action: action(question, "cancel-input")}));
  const root: AssistantA2uiComponent = Object.freeze({id: "root", component: "AISBQuestion",
    request: Object.freeze({version: requestVersion, target, kind, title, explanation, expiresAt,
      ...(question.kind === "form" ? {purpose: question.purpose} : {})}), children: Object.freeze(content.map(component => component.id))});
  const document: AssistantA2uiDocument = Object.freeze({version, createSurface: Object.freeze({surfaceId, catalogId, sendDataModel: false,
    dataModel: Object.freeze({values: Object.freeze({})}), components: Object.freeze([root, ...content])})});
  if (new TextEncoder().encode(JSON.stringify(document)).length > limits.documentBytes) return;
  return document;
}

function equalPassive(expected: unknown, actual: unknown): boolean {
  let nodes = 0;
  const same = (a: unknown, b: unknown, depth: number): boolean => {
    if (++nodes > limits.nodes || depth > limits.depth) return false;
    if (!a || typeof a !== "object") return a === b;
    if (!b || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
    if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((item, index) => same(item, b[index], depth + 1));
    const fields = Object.keys(a);
    return fields.length === Object.keys(b).length && fields.every(key => Object.prototype.hasOwnProperty.call(b, key) &&
      same((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], depth + 1));
  };
  return same(expected, actual, 0);
}

/** Validate the whole static surface against its original neutral question.
 * Component declaration order and object key order are immaterial; child order
 * is the original field order. No repair, remote resolution or code evaluation. */
export function readAssistantA2uiQuestion(raw: unknown, original: unknown, surfaceId: string):
  Readonly<{document: AssistantA2uiDocument; question: HeadlessUserInputQuestion}> | undefined {
  try {
    const expected = projectAssistantA2uiQuestion(original, surfaceId); if (!expected) return;
    const copy = copyBoundedPassiveData(raw);
    if (new TextEncoder().encode(JSON.stringify(copy)).length > limits.documentBytes) return;
    const frame = readStrictPassiveRecord(copy, ["version", "createSurface"]),
      surface = readStrictPassiveRecord(frame.createSurface, ["surfaceId", "catalogId", "sendDataModel", "dataModel", "components"]);
    if (!Array.isArray(surface.components) || surface.components.length > limits.components) return;
    const map = new Map<string, unknown>();
    for (const candidate of surface.components) {
      if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return;
      const id = Object.getOwnPropertyDescriptor(candidate, "id");
      if (!id || !("value" in id) || typeof id.value !== "string" || map.has(id.value)) return;
      map.set(id.value, candidate);
    }
    if (map.size !== expected.createSurface.components.length) return;
    const ordered = expected.createSurface.components.map(component => map.get(component.id));
    if (!equalPassive(expected, {...frame, createSurface: {...surface, components: ordered}})) return;
    // Reconstruct the displayed neutral request from the validated catalog data,
    // not arbitrary raw aliases. Semantic field/secret validation stays shared.
    const components = expected.createSurface.components, root = components[0];
    const request = root.request as Record<string, unknown>;
    const question = readHeadlessUserInputQuestionPresentation({...request, ...(request.kind === "form" ?
      {fields: components.filter(component => component.component === "AISBInput").map(component => component.field)} :
      {reference: components.find(component => component.component === "AISBApprovalReference")?.reference})});
    return question ? Object.freeze({document: expected, question}) : undefined;
  } catch {return;}
}
