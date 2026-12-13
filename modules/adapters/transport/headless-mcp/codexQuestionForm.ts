import {copyBoundedPassiveData, readStrictPassiveRecord} from "../../../contracts/shared";
import {HEADLESS_USER_INPUT_LIMITS, HEADLESS_USER_INPUT_VERSION, readHeadlessUserInputAnswer,
  readHeadlessUserInputQuestion, type HeadlessUserInputAnswer, type HeadlessUserInputContext,
  type HeadlessUserInputField, type HeadlessUserInputTarget} from "../../../contracts/headless";
import {isPassiveHeadlessQuestionData} from "../shared/headless-user-input-boundary";

/** A reviewed wire revision, not a client identity or an authorization claim. */
export const CODEX_QUESTION_FORM_PROTOCOL = "2026-07-28" as const;
const capabilitiesKey = "io.modelcontextprotocol/clientCapabilities";
const protocolKey = "io.modelcontextprotocol/protocolVersion";
const extensionKey = "openai/elicitation";
const limits = HEADLESS_USER_INPUT_LIMITS;
type Choice = Readonly<{const: string; title: string}>;
type FieldBase = Readonly<{title: string; description?: string}>;
export type CodexQuestionFieldSchema = FieldBase & (
  | Readonly<{type: "string"; oneOf: readonly Choice[]; default?: string}>
  | Readonly<{type: "array"; minItems: number; maxItems: number;
      items: Readonly<{anyOf: readonly Choice[]}>; default?: readonly string[]}>
  | Readonly<{type: "boolean"; default?: boolean}>
  | Readonly<{type: "string"; minLength: number; maxLength: number; default?: string}>
  | Readonly<{type: "integer" | "number"; minimum: number; maximum: number; default?: number}>
);
export interface CodexQuestionFormSchema {
  readonly type: "object";
  readonly properties: Readonly<Record<string, CodexQuestionFieldSchema>>;
  readonly required: readonly string[];
  readonly "x-openai-groups"?: readonly Readonly<{properties: readonly string[]}>[];
}
export interface CodexQuestionFormParams {
  readonly mode: "form";
  readonly message: string;
  readonly requestedSchema: CodexQuestionFormSchema | Readonly<{type: "object"; properties: Readonly<Record<string, never>>}>;
  readonly _meta?: Readonly<{"openai/elicitation": Readonly<{requestedSchema: CodexQuestionFormSchema}>}>;
}
export type CodexQuestionFormProjection =
  | Readonly<{kind: "form"; dialect: "core" | "openai";
      request: Readonly<{method: "elicitation/create"; params: CodexQuestionFormParams}>}>
  | Readonly<{kind: "app-handoff"; target: HeadlessUserInputTarget;
      reason: "unsupported-client" | "app-permission-review" | "unsupported-form"}>
  | Readonly<{kind: "unavailable"}>;
export type CodexQuestionFormResponse =
  | Readonly<{kind: "candidate"; action: "accept" | "decline" | "cancel"; answer: HeadlessUserInputAnswer}>
  | Readonly<{kind: "unavailable"}>;
const unavailable = Object.freeze({kind: "unavailable"} as const);
const own = (record: object, key: string) => Object.prototype.hasOwnProperty.call(record, key);

function copy(raw: unknown, bytes: number): unknown {
  if (!isPassiveHeadlessQuestionData(raw)) throw new Error("Form data is unavailable.");
  const data = copyBoundedPassiveData(raw);
  if (new TextEncoder().encode(JSON.stringify(data)).length > bytes) throw new Error("Form data is unavailable.");
  return data;
}
function record(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Form data is unavailable.");
  return readStrictPassiveRecord(raw, Object.keys(raw));
}
function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
function dialect(raw: unknown): "core" | "openai" | undefined {
  const negotiation = readStrictPassiveRecord(copy(raw, limits.requestBytes), ["protocolVersion", "requestMeta"]);
  if (negotiation.protocolVersion !== CODEX_QUESTION_FORM_PROTOCOL) return;
  const meta = record(negotiation.requestMeta);
  if (own(meta, protocolKey) && meta[protocolKey] !== negotiation.protocolVersion) return;
  const capabilities = record(meta[capabilitiesKey]);
  const elicitation = record(capabilities.elicitation);
  // The modern specification defines elicitation:{} as core form support.
  if (Object.keys(elicitation).length !== 0) {
    const form = readStrictPassiveRecord(elicitation.form, ["applyDefaults"]);
    if (own(form, "applyDefaults") && typeof form.applyDefaults !== "boolean") return;
  }
  if (own(capabilities, "extensions")) {
    const extensions = record(capabilities.extensions);
    if (own(extensions, extensionKey)) {
      const extension = record(extensions[extensionKey]);
      // The extension requires explicit core form and extension form support.
      if (!own(elicitation, "form")) return;
      const form = record(extension.form);
      if (Object.keys(form).length !== 0) return;
      return "openai";
    }
  }
  return "core";
}
function property(field: HeadlessUserInputField): CodexQuestionFieldSchema {
  const base = {title: field.label, ...(field.help === undefined ? {} : {description: field.help})};
  switch (field.kind) {
    case "choice": case "resource":
      return {...base, type: "string", oneOf: field.choices.map(c => ({const: c.id, title: c.label})),
        ...(field.default === undefined ? {} : {default: field.default})};
    case "multiple-choice":
      return {...base, type: "array", minItems: Math.max(field.minItems, field.required ? 1 : 0), maxItems: field.maxItems,
        items: {anyOf: field.choices.map(c => ({const: c.id, title: c.label}))},
        ...(field.default === undefined ? {} : {default: [...field.default]})};
    case "boolean":
      return {...base, type: "boolean", ...(field.default === undefined ? {} : {default: field.default})};
    case "text":
      return {...base, type: "string", minLength: Math.max(field.minLength, field.required ? 1 : 0), maxLength: field.maxLength,
        ...(field.default === undefined ? {} : {default: field.default})};
    case "number":
      return {...base, type: field.integer ? "integer" : "number", minimum: field.min, maximum: field.max,
        ...(field.default === undefined ? {} : {default: field.default})};
  }
}

/** Pure outer presentation only. The caller must authorize disclosure separately.
 * requestMeta must come from this actual SDK request, never initialize/clientInfo.
 * No registration, request owner, SDK send, approval or timer is created here. */
export function projectCodexQuestionForm(raw: unknown, negotiation: unknown,
  context: HeadlessUserInputContext): CodexQuestionFormProjection {
  try {
    const trustedContext = copy(context, limits.requestBytes) as HeadlessUserInputContext;
    const question = readHeadlessUserInputQuestion(copy(raw, limits.requestBytes), trustedContext);
    if (!question) return unavailable;
    const handoff = (reason: "unsupported-client" | "app-permission-review" | "unsupported-form") =>
      freeze({kind: "app-handoff" as const, target: question.target, reason});
    if (question.kind !== "form") return handoff("app-permission-review");
    let selected: ReturnType<typeof dialect>;
    try {selected = dialect(negotiation);} catch {return handoff("unsupported-client");}
    if (!selected) return handoff("unsupported-client");
    const names = question.fields.map((_, index) => `field_${index}`);
    const schema: CodexQuestionFormSchema = {type: "object",
      properties: Object.fromEntries(question.fields.map((field, index) => [names[index], property(field)])),
      required: names.filter((_, index) => question.fields[index].required),
      ...(selected === "openai" ? {"x-openai-groups": [{properties: names}]} : {})};
    const params: CodexQuestionFormParams = {mode: "form", message: `${question.title}\n\n${question.explanation}`,
      requestedSchema: selected === "openai" ? {type: "object", properties: {}} : schema,
      ...(selected === "openai" ? {_meta: {[extensionKey]: {requestedSchema: schema}}} : {})};
    const result = freeze({kind: "form" as const, dialect: selected,
      request: {method: "elicitation/create" as const, params}});
    if (new TextEncoder().encode(JSON.stringify(result.request)).length > limits.requestBytes) return handoff("unsupported-form");
    return result;
  } catch {return unavailable;}
}

/** Candidate data only. The actual authenticated original owner must record it.
 * Recompute the schema from the original question, never trust echoed mappings.
 * Neutral validation also enforces uniqueness, Unicode/secret rules and exact
 * required-text semantics that restricted client schemas alone cannot prove. */
export function readCodexQuestionFormResponse(raw: unknown, original: unknown, negotiation: unknown,
  context: HeadlessUserInputContext): CodexQuestionFormResponse {
  try {
    if (projectCodexQuestionForm(original, negotiation, context).kind !== "form") return unavailable;
    const trustedContext = copy(context, limits.requestBytes) as HeadlessUserInputContext;
    const question = readHeadlessUserInputQuestion(copy(original, limits.requestBytes), trustedContext);
    if (!question || question.kind !== "form") return unavailable;
    const response = readStrictPassiveRecord(copy(raw, limits.answerBytes), ["action", "content"]);
    if (response.action !== "accept" && response.action !== "decline" && response.action !== "cancel") return unavailable;
    if (response.action !== "accept" && own(response, "content")) return unavailable;
    const content = response.action === "accept" ? readStrictPassiveRecord(response.content,
      question.fields.map((_, index) => `field_${index}`)) : undefined;
    const values = content ? question.fields.flatMap((field, index) => own(content, `field_${index}`) ?
      [{fieldId: field.id, value: content[`field_${index}`]}] : []) : undefined;
    const answer = readHeadlessUserInputAnswer({version: HEADLESS_USER_INPUT_VERSION, target: question.target,
      ...(response.action === "accept" ? {kind: "answer", values} : {kind: "cancel"})}, question, trustedContext);
    return answer ? freeze({kind: "candidate" as const, action: response.action, answer}) : unavailable;
  } catch {return unavailable;}
}
