import {copyBoundedPassiveData, hasKnownPassiveCredential, readStrictPassiveRecord} from "../shared";
import {isWorkspaceId, type WorkspaceId} from "../workspace";
import {isHeadlessHostIncarnationId, type HeadlessHostIncarnationId} from "./headless-protocol";
import {HEADLESS_MAX_BUILD_PLAN_STEPS} from "./headless-system-management";

/** Passive data only. These schemas enable no tool, transport or permission. */
export const HEADLESS_USER_INPUT_VERSION = "aisb-user-input-v1" as const;
export const HEADLESS_USER_INPUT_LIMITS = Object.freeze({
  requestBytes: 8 * 1024, answerBytes: 4 * 1024, fields: 8, choices: 12,
  titleCharacters: 160, explanationCharacters: 512, textCharacters: 1024,
});
const C = HEADLESS_USER_INPUT_LIMITS;
export interface HeadlessUserInputTarget {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly workspaceId: WorkspaceId;
  readonly clientId: string;
  readonly sessionId: string;
  readonly turnId: string;
  readonly requestId: string;
  readonly revision: number;
  readonly plan?: Readonly<{fingerprint: string; revision: number; step: number}>;
}
export type HeadlessUserInputValue = string | number | boolean | readonly string[];
export interface HeadlessUserInputChoice {readonly id: string; readonly label: string}
interface FieldBase {
  readonly id: string;
  readonly label: string;
  readonly help?: string;
  readonly required: boolean;
}
export type HeadlessUserInputField =
  | FieldBase & {readonly kind: "choice" | "resource"; readonly choices: readonly HeadlessUserInputChoice[]; readonly default?: string}
  | FieldBase & {readonly kind: "multiple-choice"; readonly choices: readonly HeadlessUserInputChoice[];
      readonly minItems: number; readonly maxItems: number; readonly default?: readonly string[]}
  | FieldBase & {readonly kind: "boolean"; readonly default?: boolean}
  | FieldBase & {readonly kind: "text"; readonly minLength: number; readonly maxLength: number; readonly default?: string}
  | FieldBase & {readonly kind: "number"; readonly min: number; readonly max: number;
      readonly integer: boolean; readonly default?: number};
interface QuestionBase {
  readonly version: typeof HEADLESS_USER_INPUT_VERSION;
  readonly target: HeadlessUserInputTarget;
  readonly title: string;
  readonly explanation: string;
  readonly expiresAt: number;
}
/** References locate original controls; they contain neither decisions nor grants. */
export interface HeadlessUserInputApprovalReference {
  readonly kind: "plan-review" | "outbound-disclosure";
  readonly fingerprint: string;
  readonly revision: number;
}
export type HeadlessUserInputQuestion =
  | QuestionBase & {readonly kind: "form"; readonly purpose: "preferences" | "configuration" | "resource-selection";
      readonly fields: readonly HeadlessUserInputField[]}
  | QuestionBase & {readonly kind: "approval-reference"; readonly reference: HeadlessUserInputApprovalReference};
/** Host-defined form content only; no target, expiry, decision or authority. */
export type HeadlessUserInputFormProposal = Pick<Extract<HeadlessUserInputQuestion, {kind: "form"}>,
  "kind" | "purpose" | "title" | "explanation" | "fields">;
export type HeadlessUserInputAnswer =
  | {readonly version: typeof HEADLESS_USER_INPUT_VERSION; readonly target: HeadlessUserInputTarget; readonly kind: "cancel"}
  | {readonly version: typeof HEADLESS_USER_INPUT_VERSION; readonly target: HeadlessUserInputTarget; readonly kind: "answer";
      readonly values: readonly Readonly<{fieldId: string; value: HeadlessUserInputValue}>[]};
/** Inert acknowledgement only: no private values, permission or execution proof. */
export interface HeadlessUserInputReceipt {
  readonly kind: "recorded" | "replayed";
  readonly target: HeadlessUserInputTarget;
  readonly status: "answered" | "cancelled";
}
/** Supplied by the original owner, never derived from a renderer or model claim. */
export interface HeadlessUserInputContext {
  readonly target: HeadlessUserInputTarget;
  readonly now: number;
  readonly deadline: number;
}
const invalid = (): never => {throw new Error("Question data is invalid.");};
const integer = (v: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
const digest = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const identifier = (v: unknown): v is string => typeof v === "string" &&
  /^[a-z0-9][a-z0-9._-]{0,63}$/.test(v) && !hasKnownPassiveCredential(v) &&
  !["__proto__", "prototype", "constructor"].includes(v);
const own = (r: object, k: string) => Object.prototype.hasOwnProperty.call(r, k);
function unicode(v: unknown, max: number, multiline = false): v is string {
  return typeof v === "string" && v.length <= max &&
    !(multiline ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/ : /[\u0000-\u001f\u007f]/).test(v) &&
    !/[\u202a-\u202e\u2066-\u2069]/.test(v) &&
    new TextDecoder("utf-8", {fatal: true}).decode(new TextEncoder().encode(v)) === v;
}
function display(v: unknown, max: number): v is string {
  // This rejects explicit credential-entry requests, not every covert instruction.
  return unicode(v, max) && v.length > 0 && v === v.trim() && !hasKnownPassiveCredential(v) &&
    !/\b(?:passwords?|passphrases?|credentials?|secrets?|api[ _-]?keys?|access[ _-]?tokens?|bearer)\b/i.test(v) &&
    !/(?:[a-z][a-z0-9+.-]*:\/\/|[a-z]:[\\/]|\\\\|-----BEGIN\b)/i.test(v);
}
function boundedCopy(v: unknown, bytes: number): unknown {
  const result = copyBoundedPassiveData(v);
  if (new TextEncoder().encode(JSON.stringify(result)).length > bytes) return invalid();
  return result;
}
function readTarget(v: unknown): HeadlessUserInputTarget {
  const r = readStrictPassiveRecord(v, ["hostIncarnationId", "workspaceId", "clientId", "sessionId", "turnId", "requestId", "revision", "plan"]);
  if (!isHeadlessHostIncarnationId(r.hostIncarnationId) || !isWorkspaceId(r.workspaceId) ||
      !isHeadlessHostIncarnationId(r.clientId) || !isHeadlessHostIncarnationId(r.sessionId) ||
      !isHeadlessHostIncarnationId(r.turnId) || !isHeadlessHostIncarnationId(r.requestId) || !integer(r.revision, 1)) return invalid();
  let plan: HeadlessUserInputTarget["plan"];
  if (own(r, "plan")) {
    const p = readStrictPassiveRecord(r.plan, ["fingerprint", "revision", "step"]);
    if (!digest(p.fingerprint) || !integer(p.revision, 1) || !integer(p.step, 1, HEADLESS_MAX_BUILD_PLAN_STEPS)) return invalid();
    plan = Object.freeze({fingerprint: p.fingerprint, revision: p.revision, step: p.step});
  }
  return Object.freeze({hostIncarnationId: r.hostIncarnationId, workspaceId: r.workspaceId, clientId: r.clientId,
    sessionId: r.sessionId, turnId: r.turnId, requestId: r.requestId, revision: r.revision, ...(plan ? {plan} : {})});
}
function correlatedTarget(v: unknown, context: HeadlessUserInputContext): HeadlessUserInputTarget {
  const target = readTarget(v), expected = readTarget(copyBoundedPassiveData(context.target));
  if (JSON.stringify(target) !== JSON.stringify(expected)) return invalid();
  return target;
}
function choices(v: unknown): readonly HeadlessUserInputChoice[] {
  if (!Array.isArray(v) || v.length < 1 || v.length > C.choices) return invalid();
  const ids = new Set<string>();
  return Object.freeze(v.map(item => {
    const r = readStrictPassiveRecord(item, ["id", "label"]);
    if (!identifier(r.id) || ids.has(r.id) || !display(r.label, C.titleCharacters)) return invalid();
    ids.add(r.id); return Object.freeze({id: r.id, label: r.label});
  }));
}
function fieldValue(value: unknown, field: HeadlessUserInputField): HeadlessUserInputValue {
  switch (field.kind) {
    case "choice": case "resource":
      if (typeof value !== "string" || !field.choices.some(c => c.id === value)) return invalid();
      return value;
    case "multiple-choice": {
      if (!Array.isArray(value) || value.length < Math.max(field.minItems, field.required ? 1 : 0) ||
          value.length > field.maxItems || new Set(value).size !== value.length ||
          !value.every(id => typeof id === "string" && field.choices.some(c => c.id === id))) return invalid();
      return Object.freeze([...value]);
    }
    case "boolean": return typeof value === "boolean" ? value : invalid();
    case "number":
      return typeof value === "number" && Number.isFinite(value) && value >= field.min && value <= field.max &&
        (!field.integer || Number.isSafeInteger(value)) ? value : invalid();
    case "text":
      return unicode(value, field.maxLength, true) && value.length >= field.minLength &&
        (!field.required || value.trim().length > 0) && !hasKnownPassiveCredential(value) ? value : invalid();
  }
}
function readField(v: unknown): HeadlessUserInputField {
  const r = readStrictPassiveRecord(v, ["id", "label", "help", "required", "kind", "default", "choices",
    "minItems", "maxItems", "minLength", "maxLength", "min", "max", "integer"]);
  if (!identifier(r.id) || !display(r.label, C.titleCharacters) || typeof r.required !== "boolean" ||
      own(r, "help") && !display(r.help, C.explanationCharacters)) return invalid();
  const base = {id: r.id, label: r.label, required: r.required, ...(own(r, "help") ? {help: r.help as string} : {})};
  const common = ["id", "label", "help", "required", "kind", "default"];
  let result: HeadlessUserInputField;
  switch (r.kind) {
    case "choice": case "resource":
      readStrictPassiveRecord(v, [...common, "choices"]);
      result = {...base, kind: r.kind, choices: choices(r.choices)}; break;
    case "multiple-choice": {
      readStrictPassiveRecord(v, [...common, "choices", "minItems", "maxItems"]);
      const options = choices(r.choices);
      if (!integer(r.minItems, 0, options.length) || !integer(r.maxItems, Math.max(r.minItems, r.required ? 1 : 0), options.length)) return invalid();
      result = {...base, kind: r.kind, choices: options, minItems: r.minItems, maxItems: r.maxItems}; break;
    }
    case "boolean":
      readStrictPassiveRecord(v, common); result = {...base, kind: r.kind}; break;
    case "text":
      readStrictPassiveRecord(v, [...common, "minLength", "maxLength"]);
      if (!integer(r.minLength, 0, C.textCharacters) || !integer(r.maxLength, Math.max(r.minLength, r.required ? 1 : 0), C.textCharacters)) return invalid();
      result = {...base, kind: r.kind, minLength: r.minLength, maxLength: r.maxLength}; break;
    case "number":
      readStrictPassiveRecord(v, [...common, "min", "max", "integer"]);
      if (typeof r.min !== "number" || typeof r.max !== "number" || !Number.isFinite(r.min) || !Number.isFinite(r.max) ||
          r.min < -Number.MAX_SAFE_INTEGER || r.max > Number.MAX_SAFE_INTEGER || r.min > r.max || typeof r.integer !== "boolean" ||
          r.integer && Math.ceil(r.min) > Math.floor(r.max)) return invalid();
      result = {...base, kind: r.kind, min: r.min, max: r.max, integer: r.integer}; break;
    default: return invalid();
  }
  if (own(r, "default")) result = {...result, default: fieldValue(r.default, result)} as HeadlessUserInputField;
  return Object.freeze(result);
}

/** Passive host template syntax only. Publication still needs the actual owner. */
export function readHeadlessUserInputFormProposal(value: unknown): HeadlessUserInputFormProposal | undefined {
  try {
    const r = readStrictPassiveRecord(boundedCopy(value, C.requestBytes), ["kind", "purpose", "title", "explanation", "fields"]);
    if (r.kind !== "form" || r.purpose !== "preferences" && r.purpose !== "configuration" && r.purpose !== "resource-selection" ||
        !display(r.title, C.titleCharacters) || !display(r.explanation, C.explanationCharacters) ||
        !Array.isArray(r.fields) || r.fields.length < 1 || r.fields.length > C.fields) return;
    const fields = r.fields.map(readField);
    if (new Set(fields.map(f => f.id)).size !== fields.length) return;
    return Object.freeze({kind: r.kind, purpose: r.purpose, title: r.title, explanation: r.explanation, fields: Object.freeze(fields)});
  } catch {return;}
}

/** Presentation syntax only. The original owner must separately prove current
 * identity, expiry and deadline before publishing or accepting any answer. */
export function readHeadlessUserInputQuestionPresentation(value: unknown): HeadlessUserInputQuestion | undefined {
  try {
    const r = readStrictPassiveRecord(boundedCopy(value, C.requestBytes),
      ["version", "target", "kind", "title", "explanation", "expiresAt", "purpose", "fields", "reference"]);
    if (r.version !== HEADLESS_USER_INPUT_VERSION || !display(r.title, C.titleCharacters) ||
        !display(r.explanation, C.explanationCharacters) || !integer(r.expiresAt, 1)) return;
    const base = {version: HEADLESS_USER_INPUT_VERSION, target: readTarget(r.target), title: r.title,
      explanation: r.explanation, expiresAt: r.expiresAt};
    if (r.kind === "form") {
      if (own(r, "reference")) return;
      const proposal = readHeadlessUserInputFormProposal({kind: r.kind, purpose: r.purpose, title: r.title,
        explanation: r.explanation, fields: r.fields});
      return proposal ? Object.freeze({...base, ...proposal}) : undefined;
    }
    if (r.kind !== "approval-reference" || own(r, "fields") || own(r, "purpose")) return;
    const ref = readStrictPassiveRecord(r.reference, ["kind", "fingerprint", "revision"]);
    if (ref.kind !== "plan-review" && ref.kind !== "outbound-disclosure" || !digest(ref.fingerprint) || !integer(ref.revision, 1)) return;
    return Object.freeze({...base, kind: r.kind, reference: Object.freeze({kind: ref.kind, fingerprint: ref.fingerprint, revision: ref.revision})});
  } catch {return;}
}

export function readHeadlessUserInputQuestion(value: unknown, context: HeadlessUserInputContext): HeadlessUserInputQuestion | undefined {
  try {
    const question = readHeadlessUserInputQuestionPresentation(value);
    if (!question || !integer(context.now) || !integer(context.deadline, context.now + 1) ||
        !integer(question.expiresAt, context.now + 1, context.deadline)) return;
    correlatedTarget(question.target, context); return question;
  } catch {return;}
}

/** Transport syntax only; does not validate an answer against an actual form. */
export function readHeadlessUserInputAnswerData(value: unknown): HeadlessUserInputAnswer | undefined {
  try {
    const r = readStrictPassiveRecord(boundedCopy(value, C.answerBytes), ["version", "target", "kind", "values"]);
    if (r.version !== HEADLESS_USER_INPUT_VERSION) return;
    const base = {version: HEADLESS_USER_INPUT_VERSION, target: readTarget(r.target)};
    if (r.kind === "cancel" && !own(r, "values")) return Object.freeze({...base, kind: r.kind});
    if (r.kind !== "answer" || !Array.isArray(r.values) || r.values.length > C.fields) return;
    const seen = new Set<string>();
    const values = r.values.map(item => {
      const entry = readStrictPassiveRecord(item, ["fieldId", "value"]);
      if (!identifier(entry.fieldId) || seen.has(entry.fieldId)) return invalid();
      seen.add(entry.fieldId);
      const v = entry.value;
      if (!(typeof v === "boolean" || typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER ||
          unicode(v, C.textCharacters, true) && !hasKnownPassiveCredential(v) ||
          Array.isArray(v) && v.length <= C.choices && v.every(identifier) && new Set(v).size === v.length)) return invalid();
      return Object.freeze({fieldId: entry.fieldId, value: Array.isArray(v) ? Object.freeze([...v]) : v as HeadlessUserInputValue});
    });
    return Object.freeze({...base, kind: r.kind, values: Object.freeze(values)});
  } catch {return;}
}

export function readHeadlessUserInputReceipt(value: unknown, expected?: HeadlessUserInputTarget): HeadlessUserInputReceipt | undefined {
  try {
    const r = readStrictPassiveRecord(boundedCopy(value, C.answerBytes), ["kind", "target", "status"]);
    if (r.kind !== "recorded" && r.kind !== "replayed" || r.status !== "answered" && r.status !== "cancelled") return;
    const target = readTarget(r.target);
    if (expected && JSON.stringify(target) !== JSON.stringify(readTarget(copyBoundedPassiveData(expected)))) return;
    return Object.freeze({kind: r.kind, target, status: r.status});
  } catch {return;}
}

/** No defaults are silently submitted. Cancellation neither revokes nor grants approval. */
export function readHeadlessUserInputAnswer(value: unknown, question: HeadlessUserInputQuestion,
  context: HeadlessUserInputContext): HeadlessUserInputAnswer | undefined {
  try {
    const current = readHeadlessUserInputQuestion(question, context);
    if (!current) return;
    const r = readHeadlessUserInputAnswerData(value);
    if (!r) return;
    const base = {version: HEADLESS_USER_INPUT_VERSION, target: correlatedTarget(r.target, context)};
    if (r.kind === "cancel" && !own(r, "values")) return Object.freeze({...base, kind: r.kind});
    if (r.kind !== "answer" || current.kind !== "form" || !Array.isArray(r.values) || r.values.length > current.fields.length) return;
    const seen = new Set<string>();
    const values = r.values.map(value => {
      const entry = readStrictPassiveRecord(value, ["fieldId", "value"]);
      const field = current.fields.find(f => f.id === entry.fieldId);
      if (!field || seen.has(field.id)) return invalid();
      seen.add(field.id); return Object.freeze({fieldId: field.id, value: fieldValue(entry.value, field)});
    });
    if (current.fields.some(f => f.required && !seen.has(f.id))) return;
    return Object.freeze({...base, kind: r.kind, values: Object.freeze(values)});
  } catch {return;}
}
