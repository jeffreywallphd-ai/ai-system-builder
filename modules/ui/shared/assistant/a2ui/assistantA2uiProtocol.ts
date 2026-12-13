import {HEADLESS_USER_INPUT_LIMITS, HEADLESS_USER_INPUT_VERSION, type HeadlessUserInputQuestion} from "../../../../contracts/headless";

/** Closed A2UI 1.0 input subset, not a general agent-authored UI engine. */
export const ASSISTANT_A2UI_VERSION = "1.0" as const;
export const ASSISTANT_A2UI_CATALOG_ID = "aisb:structured-input-v1" as const;
export const ASSISTANT_A2UI_LIMITS = Object.freeze({documentBytes: 24 * 1024, eventBytes: 8 * 1024,
  components: HEADLESS_USER_INPUT_LIMITS.fields + 3, nodes: 1024, depth: 12});
export const ASSISTANT_A2UI_COMPONENTS = Object.freeze(["AISBQuestion", "AISBInput", "AISBAction", "AISBApprovalReference"] as const);
export type AssistantA2uiComponent = Readonly<Record<string, unknown> & {id: string; component: typeof ASSISTANT_A2UI_COMPONENTS[number]}>;
export interface AssistantA2uiDocument {
  readonly version: typeof ASSISTANT_A2UI_VERSION;
  readonly createSurface: Readonly<{surfaceId: string; catalogId: typeof ASSISTANT_A2UI_CATALOG_ID;
    sendDataModel: false; dataModel: Readonly<{values: Readonly<Record<string, never>>}>;
    components: readonly AssistantA2uiComponent[]}>;
}
/** Literal correlation only, never caller authentication or an approval grant. */
export function assistantA2uiContext(question: HeadlessUserInputQuestion) {
  const t = question.target;
  return Object.freeze({requestVersion: question.version, hostIncarnationId: t.hostIncarnationId, workspaceId: t.workspaceId,
    clientId: t.clientId, sessionId: t.sessionId, turnId: t.turnId, requestId: t.requestId, revision: t.revision,
    ...(t.plan ? {planFingerprint: t.plan.fingerprint, planRevision: t.plan.revision, planStep: t.plan.step} : {})});
}
const string = (maxLength: number) => ({type: "string", maxLength});
const record = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({type: "object", properties, required, additionalProperties: false});
const componentRecord = (properties: Record<string, unknown>) => record({id: string(64), ...properties}, Object.keys(properties));
const target = record({hostIncarnationId: string(36), workspaceId: string(160), clientId: string(36), sessionId: string(36),
  turnId: string(36), requestId: string(36), revision: {type: "integer", minimum: 1},
  plan: record({fingerprint: string(64), revision: {type: "integer", minimum: 1}, step: {type: "integer", minimum: 1}})},
  ["hostIncarnationId", "workspaceId", "clientId", "sessionId", "turnId", "requestId", "revision"]);
const binding = {$ref: "common_types.json#/$defs/DataBinding",
  ...record({"@path": {type: "string", pattern: "^/values/[a-z0-9][a-z0-9._-]{0,63}$"}})};
const choices = {type: "array", minItems: 1, maxItems: HEADLESS_USER_INPUT_LIMITS.choices,
  items: record({id: string(64), label: string(HEADLESS_USER_INPUT_LIMITS.titleCharacters)})};
const common = {id: string(64), label: string(160), required: {type: "boolean"}, help: string(512)};
const required = ["id", "label", "required", "kind"];
const field = {oneOf: [
  record({...common, kind: {enum: ["choice", "resource"]}, choices, default: string(64)}, [...required, "choices"]),
  record({...common, kind: {const: "multiple-choice"}, choices, minItems: {type: "integer", minimum: 0, maximum: 12},
    maxItems: {type: "integer", minimum: 0, maximum: 12}, default: {type: "array", maxItems: 12, uniqueItems: true, items: string(64)}},
    [...required, "choices", "minItems", "maxItems"]),
  record({...common, kind: {const: "boolean"}, default: {type: "boolean"}}, required),
  record({...common, kind: {const: "text"}, minLength: {type: "integer", minimum: 0, maximum: 1024},
    maxLength: {type: "integer", minimum: 0, maximum: 1024}, default: string(1024)}, [...required, "minLength", "maxLength"]),
  record({...common, kind: {const: "number"}, min: {type: "number"}, max: {type: "number"}, integer: {type: "boolean"},
    default: {type: "number"}}, [...required, "min", "max", "integer"]),
]};
const reference = record({kind: {enum: ["plan-review", "outbound-disclosure"]}, fingerprint: string(64), revision: {type: "integer", minimum: 1}});
const contextProperties = {requestVersion: {const: HEADLESS_USER_INPUT_VERSION}, hostIncarnationId: string(36), workspaceId: string(160),
  clientId: string(36), sessionId: string(36), turnId: string(36), requestId: string(36), revision: {type: "integer", minimum: 1},
  planFingerprint: string(64), planRevision: {type: "integer", minimum: 1}, planStep: {type: "integer", minimum: 1}, fieldId: string(64), value: binding};
const event = record({event: record({name: {enum: ["change-input", "submit-input", "cancel-input"]},
  context: record(contextProperties, ["requestVersion", "hostIncarnationId", "workspaceId", "clientId", "sessionId", "turnId", "requestId", "revision"])})});
function freeze<T>(value: T): T {
  if (value && typeof value === "object") {for (const child of Object.values(value)) freeze(child); Object.freeze(value);} return value;
}
/** Descriptive catalog only. The neutral codec and exact graph validator remain
 * mandatory; schemas alone do not establish identity, field semantics or authority.
 * No functions, external component catalogs, rendering assets or validators. */
export const ASSISTANT_A2UI_CATALOG = freeze({
  $schema: "https://a2ui.org/specification/v1_0/catalog_definition.json", protocolVersion: ASSISTANT_A2UI_VERSION,
  catalogId: ASSISTANT_A2UI_CATALOG_ID, title: "AI System Builder structured questions",
  components: {
    AISBQuestion: {...componentRecord({component: {const: "AISBQuestion"}, request: record({version: {const: HEADLESS_USER_INPUT_VERSION}, target,
      kind: {enum: ["form", "approval-reference"]}, title: string(160), explanation: string(512), expiresAt: {type: "integer", minimum: 1},
      purpose: {enum: ["preferences", "configuration", "resource-selection"]}},
      ["version", "target", "kind", "title", "explanation", "expiresAt"]),
      children: {$ref: "common_types.json#/$defs/ChildList", type: "array", maxItems: 10, uniqueItems: true,
        items: {$ref: "common_types.json#/$defs/ComponentId", ...string(64), pattern: "^[A-Za-z_][A-Za-z0-9_]*$"}}}),
      allowedParents: ["Surface"], allowedChildren: ["AISBInput", "AISBAction", "AISBApprovalReference"]},
    AISBInput: {...componentRecord({component: {const: "AISBInput"}, field, value: binding, action: event}), allowedParents: ["AISBQuestion"], allowedChildren: []},
    AISBAction: {...componentRecord({component: {const: "AISBAction"}, label: string(160), action: event}), allowedParents: ["AISBQuestion"], allowedChildren: []},
    AISBApprovalReference: {...componentRecord({component: {const: "AISBApprovalReference"}, reference}), allowedParents: ["AISBQuestion"], allowedChildren: []},
  },
  functions: {},
  $defs: {anyComponent: {oneOf: ASSISTANT_A2UI_COMPONENTS.map(name => ({$ref: `#/components/${name}`}))}, anyFunction: false},
});
