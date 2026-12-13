import assert from "node:assert/strict";
import test from "node:test";
import {createWorkspaceId} from "../../workspace";
import {
  HEADLESS_USER_INPUT_LIMITS as limits, HEADLESS_USER_INPUT_VERSION as version,
  readHeadlessUserInputAnswer as answer, readHeadlessUserInputQuestion as question,
  readHeadlessUserInputQuestionPresentation, readHeadlessUserInputAnswerData, readHeadlessUserInputReceipt,
  readHeadlessUserInputFormProposal,
  type HeadlessHostIncarnationId, type HeadlessUserInputContext,
} from "..";

const uuid = (n: number) => `${n.toString(16).padStart(8, "0")}-1111-4111-8111-111111111111`;
const target = {hostIncarnationId: uuid(1) as HeadlessHostIncarnationId, workspaceId: createWorkspaceId("workspace.synthetic"),
  clientId: uuid(2), sessionId: uuid(3), turnId: uuid(4), requestId: uuid(5), revision: 1,
  plan: {fingerprint: "a".repeat(64), revision: 2, step: 1}};
const context: HeadlessUserInputContext = {target, now: 1000, deadline: 4000};
const options = [{id: "open", label: "Open licenses only"}, {id: "all", label: "All sources, with license labels"}];
interface RawField {
  id: string; kind: string; label: string; required: boolean; help?: string; default?: unknown;
  choices?: {id: string; label: string}[]; minItems?: number; maxItems?: number;
  minLength?: number; maxLength?: number; min?: number; max?: number; integer?: boolean;
}
const fields: RawField[] = [
  {id: "licenses", kind: "choice", label: "Which sources can the system collect?", required: true, choices: options, default: "open"},
  {id: "sections", kind: "multiple-choice", label: "Select document sections", help: "Choose one or two sections.",
    required: true, choices: [{id: "summary", label: "Summary"}, {id: "details", label: "Details"}], minItems: 1, maxItems: 2, default: ["summary"]},
  {id: "preview", kind: "boolean", label: "Show a preview?", required: true, default: false},
  {id: "name", kind: "text", label: "Name the workflow", required: true, minLength: 1, maxLength: 80, default: "Reference system"},
  {id: "epochs", kind: "number", label: "Training epochs", required: true, min: 0, max: 3, integer: true, default: 0},
  {id: "source", kind: "resource", label: "Select a saved source", required: false,
    choices: [{id: "source-1", label: "Reference notes"}], default: "source-1"},
];
const form = () => ({version, target: structuredClone(target), kind: "form", title: "Set up the system",
  explanation: "These choices help prepare a draft. They do not approve any changes.", expiresAt: 3000,
  purpose: "configuration", fields: structuredClone(fields)});
const reply = () => ({version, target: structuredClone(target), kind: "answer", values: [
  {fieldId: "licenses", value: "all"}, {fieldId: "sections", value: ["summary", "details"]},
  {fieldId: "preview", value: false}, {fieldId: "name", value: "Research café 📄"}, {fieldId: "epochs", value: 0},
]});
const parsed = () => {const result = question(form(), context); assert.ok(result); return result;};
const withField = (change: object, index = 0) => {const candidate = form(); Object.assign(candidate.fields[index], change); return candidate;};
const withValue = (value: unknown, fieldId = "name") => {const r = reply(); (r.values.find(f => f.fieldId === fieldId) as {value: unknown}).value = value; return r;};

test("host form proposals reuse all field semantics without minting identity or authority", () => {
  const {version: _version, target: _target, expiresAt: _expiry, ...proposal} = form();
  const decoded = readHeadlessUserInputFormProposal(proposal); assert.ok(decoded);
  assert.deepEqual(decoded.fields, parsed().kind === "form" ? fields : []);
  assert(Object.isFrozen(decoded) && Object.isFrozen(decoded.fields));
  proposal.fields[0].label = "Changed source label";
  assert.equal(decoded.fields[0].label, fields[0].label);
  for (const extra of [{target}, {expiresAt: 5000}, {version}, {approved: true}, {permissions: ["all"]}, {reference: {}},
    {kind: "approval-reference"}, {title: "Enter an API key"}, {fields: [{...fields[0], default: "foreign"}]}])
    assert.equal(readHeadlessUserInputFormProposal({...proposal, ...extra}), undefined);
  let getters = 0;
  const active = Object.defineProperty({...proposal}, "fields", {enumerable: true, get() {getters++; return fields;}});
  assert.equal(readHeadlessUserInputFormProposal(active), undefined); assert.equal(getters, 0);
});

test("presentation and answer syntax never replace actual owner field, identity and time checks", () => {
  const raw = form(); raw.expiresAt = 1;
  assert.ok(readHeadlessUserInputQuestionPresentation(raw)); assert.equal(question(raw, context), undefined);
  const syntax = {...reply(), values: [{fieldId: "unknown-field", value: false}]};
  assert.ok(readHeadlessUserInputAnswerData(syntax)); assert.equal(answer(syntax, parsed(), context), undefined);
  for (const values of [[{fieldId: "name", value: "\ud800"}], [{fieldId: "name", value: Infinity}],
    [{fieldId: "name", value: ["same", "same"]}], [{fieldId: "name", value: {run: true}}],
    [{fieldId: "name", value: "hf_" + "A".repeat(32)}], [{fieldId: "name", value: "x".repeat(1025)}],
    [{fieldId: "name", value: true}, {fieldId: "name", value: false}]])
    assert.equal(readHeadlessUserInputAnswerData({...reply(), values}), undefined);
  const receipt = {kind: "recorded", target, status: "answered"};
  const decoded = readHeadlessUserInputReceipt(receipt, target); assert.deepEqual(decoded, receipt);
  assert.ok(Object.isFrozen(decoded) && Object.isFrozen(decoded?.target));
  assert.equal(readHeadlessUserInputReceipt({...receipt, values: []}), undefined);
  assert.equal(readHeadlessUserInputReceipt(receipt, {...target, turnId: uuid(8)}), undefined);
  assert.equal(readHeadlessUserInputAnswerData({version, target, kind: "cancel", values: []}), undefined);
});

test("real configuration questions preserve all six control types, defaults and private Unicode answers", () => {
  const raw = form(), result = question(raw, context); assert.deepEqual(result, raw); assert.ok(result);
  assert.ok(Object.isFrozen(result) && Object.isFrozen(result.target) && Object.isFrozen(result.target.plan));
  assert.equal(result.kind, "form"); if (result.kind !== "form") return;
  assert.ok(Object.isFrozen(result.fields) && result.fields.every(Object.isFrozen));
  const choice = result.fields[0]; assert.equal(choice.kind, "choice");
  if (choice.kind === "choice") assert.ok(Object.isFrozen(choice.choices) && choice.choices.every(Object.isFrozen));
  const multi = result.fields[1]; if (multi.kind === "multiple-choice") assert.ok(Object.isFrozen(multi.default));
  raw.target.plan.revision = 99; raw.fields[0].label = "Changed"; raw.fields[0].choices![0].label = "Changed";
  assert.equal(result.target.plan?.revision, 2); assert.equal(result.fields[0].label, fields[0].label);
  const submitted = reply(), decoded = answer(submitted, result, context); assert.deepEqual(decoded, submitted); assert.ok(decoded);
  assert.ok(Object.isFrozen(decoded) && Object.isFrozen(decoded.target));
  if (decoded.kind !== "answer") return;
  assert.ok(Object.isFrozen(decoded.values) && decoded.values.every(Object.isFrozen) && Object.isFrozen(decoded.values[1].value));
  (submitted.values[1].value as string[]).push("foreign");
  assert.deepEqual(decoded.values[1].value, ["summary", "details"]);
});

test("every original identity, revision and optional plan coordinate must match on questions and answers", () => {
  const original = parsed();
  for (const key of ["hostIncarnationId", "clientId", "sessionId", "turnId", "requestId"] as const) {
    const q = form(), a = reply(); q.target[key] = uuid(99) as HeadlessHostIncarnationId; a.target[key] = uuid(99) as HeadlessHostIncarnationId;
    assert.equal(question(q, context), undefined, key); assert.equal(answer(a, original, context), undefined, key);
  }
  for (const changed of [{workspaceId: createWorkspaceId("workspace.other")}, {revision: 2}, {revision: 0}, {revision: 1.5},
    {plan: {...target.plan, step: 2}}, {plan: {...target.plan, step: 9}}, {plan: {...target.plan, revision: 3}},
    {plan: {...target.plan, fingerprint: "b".repeat(64)}}, {plan: undefined}, {actor: "admin"}]) {
    assert.equal(question({...form(), target: {...target, ...changed}}, context), undefined);
    assert.equal(answer({...reply(), target: {...target, ...changed}}, original, context), undefined);
  }
  const noPlan = {...target}; delete (noPlan as Partial<typeof target>).plan;
  assert.ok(question({...form(), target: noPlan}, {...context, target: noPlan}));
  assert.equal(question({...form(), target: noPlan}, context), undefined);
});

test("expiry uses the original current clock and remaining deadline without extending authority", () => {
  const original = parsed();
  for (const expiresAt of [0, 1000, 1000.5, 4001, Number.MAX_SAFE_INTEGER + 1, NaN, Infinity])
    assert.equal(question({...form(), expiresAt}, context), undefined);
  assert.ok(question({...form(), expiresAt: context.deadline}, context));
  for (const changed of [{now: 3000}, {now: -1}, {now: NaN}, {now: 0.5}, {deadline: 2999}, {deadline: 1000}, {deadline: Infinity}]) {
    assert.equal(question(original, {...context, ...changed}), undefined);
    assert.equal(answer(reply(), original, {...context, ...changed}), undefined);
    assert.equal(answer({version, target, kind: "cancel"}, original, {...context, ...changed}), undefined);
  }
});

test("no defaults are silently submitted and required values, choices and IDs are checked", () => {
  const original = parsed();
  assert.equal(answer({...reply(), values: []}, original, context), undefined);
  for (const [fieldId, values] of Object.entries({licenses: ["unknown", "", true, ["open"]],
    sections: [[], ["summary", "summary"], ["foreign"], ["summary", "details", "foreign"], "summary"],
    preview: ["false", 0, null], name: ["", "  ", "x".repeat(81), 42, "bad\u0000value", "bad\ud800value"],
    epochs: [-1, 4, 1.5, "1", NaN, Infinity]})) {
    for (const value of values) assert.equal(answer(withValue(value, fieldId), original, context), undefined, fieldId);
  }
  for (const values of [[...reply().values, reply().values[0]], [...reply().values, {fieldId: "unknown", value: true}],
    [...reply().values, {fieldId: "source", value: "source-foreign"}]]) assert.equal(answer({...reply(), values}, original, context), undefined);
  assert.ok(answer({...reply(), values: [...reply().values, {fieldId: "source", value: "source-1"}]}, original, context));
  const optional = form(); optional.fields[3].required = false; optional.fields[3].minLength = 0;
  const optionalQuestion = question(optional, context); assert.ok(optionalQuestion);
  assert.ok(answer(withValue(""), optionalQuestion, context));
  assert.ok(answer(withValue("Line one\n\tLine two"), original, context));
});

test("safe defaults and each field's own constraints reject invalid or irrelevant properties", () => {
  for (const [index, changes] of [[0, [{default: "other"}, {choices: []}, {choices: [options[0], options[0]]}, {choices: [{id: "../file", label: "Notes"}]},
    {min: 0}, {choices: [{id: "constructor", label: "Notes"}]}]],
    [1, [{default: ["summary", "summary"]}, {default: []}, {minItems: -1}, {maxItems: 3}, {maxItems: 0}, {minItems: 3}]],
    [2, [{default: "yes"}, {choices: options}]],
    [3, [{default: ""}, {default: undefined}, {maxLength: 1025}, {maxLength: 0}, {minLength: -1}, {minLength: 100}]],
    [4, [{default: 4}, {default: 1.5}, {min: 2, max: 1}, {min: 0.1, max: 0.9}, {min: -Infinity}, {max: Infinity}, {integer: "true"}]],
    [5, [{default: "foreign"}, {choices: [{id: "https://example.invalid", label: "Notes"}]}]]] as const) {
    for (const change of changes) assert.equal(question(withField(change, index), context), undefined, JSON.stringify(change));
  }
  for (const change of [{kind: "password"}, {kind: "html"}, {pattern: "arbitrary regex"}, {required: "yes"}, {id: "__proto__"},
    {label: "Enter your API key"}, {label: "Enter password"}, {help: "Send an access token"}, {help: "\u202eHidden"}])
    assert.equal(question(withField(change), context), undefined);
  const decimal = question(withField({min: 0.1, max: 0.9, integer: false, default: 0.5}, 4), context); assert.ok(decimal);
  assert.ok(answer(withValue(0.6, "epochs"), decimal, context));
});

test("original approval references open existing controls and cannot receive ordinary answers or decisions", () => {
  for (const kind of ["plan-review", "outbound-disclosure"] as const) {
    const q = {version, target, title: "Review the requested permissions", explanation: "Use the original approval controls.",
      expiresAt: 3000, kind: "approval-reference", reference: {kind, fingerprint: "b".repeat(64), revision: 3}};
    const selected = question(q, context); assert.ok(selected); assert.deepEqual(selected, q);
    assert.ok(Object.isFrozen(selected) && selected.kind === "approval-reference" && Object.isFrozen(selected.reference));
    assert.equal(answer(reply(), selected, context), undefined);
    assert.equal(answer({...reply(), values: []}, selected, context), undefined);
    assert.deepEqual(answer({version, target, kind: "cancel"}, selected, context), {version, target, kind: "cancel"});
    for (const change of [{approved: true}, {fields}, {purpose: "preferences"}, {reference: {...q.reference, permissions: ["all"]}},
      {reference: {...q.reference, kind: "custom"}}, {reference: {...q.reference, revision: 0}}])
      assert.equal(question({...q, ...change}, context), undefined);
  }
  const original = parsed();
  for (const change of [{approved: true}, {decision: "approve"}, {permissions: ["all"]}, {actor: "admin"}, {kind: "approve"}])
    assert.equal(answer({...reply(), ...change}, original, context), undefined);
  assert.equal(answer({version, target, kind: "cancel", values: []}, original, context), undefined);
  assert.equal(question({...form(), reference: undefined}, context), undefined);
});

test("per-field counts and actual serialized UTF8 bytes bound requests and answers", () => {
  const q = form(); q.fields = Array.from({length: limits.fields}, (_, n) => ({...structuredClone(fields[2]), id: `field-${n}`}));
  assert.ok(question(q, context)); q.fields.push({...q.fields[0], id: "extra"}); assert.equal(question(q, context), undefined);
  q.fields = [structuredClone(fields[0]), structuredClone(fields[0])]; assert.equal(question(q, context), undefined);
  for (const count of [12, 13]) {
    const choices = Array.from({length: count}, (_, n) => ({id: `choice-${n}`, label: `Choice ${n}`}));
    assert.equal(Boolean(question(withField({choices, default: "choice-0"}), context)), count === limits.choices);
  }
  const oversized = form(); oversized.fields = Array.from({length: limits.fields}, (_, n) => ({...structuredClone(fields[0]), id: `field-${n}`,
    choices: Array.from({length: limits.choices}, (_, c) => ({id: c === 0 ? "open" : `choice-${c}`, label: "界".repeat(160)}))}));
  assert.ok(Buffer.byteLength(JSON.stringify(oversized)) > limits.requestBytes); assert.equal(question(oversized, context), undefined);
  const texts = form(); texts.fields = Array.from({length: 4}, (_, n) => ({...structuredClone(fields[3]), id: `text-${n}`, maxLength: 1024}));
  const textQuestion = question(texts, context); assert.ok(textQuestion);
  const small = {version, target, kind: "answer", values: texts.fields.map(f => ({fieldId: f.id, value: "café 📄"}))};
  assert.ok(answer(small, textQuestion, context));
  for (const value of ["界".repeat(1024), '"'.repeat(1024)]) {
    const large = {...small, values: small.values.map(f => ({...f, value}))};
    assert.ok(Buffer.byteLength(JSON.stringify(large)) > limits.answerBytes); assert.equal(answer(large, textQuestion, context), undefined);
  }
});

test("hostile object shapes and obvious credential representations refuse without invoking accessors", () => {
  let reads = 0;
  const getter = Object.defineProperty(form(), "title", {enumerable: true, get() {reads++; return "Title";}});
  const nested = form(); Object.defineProperty(nested.fields[0], "choices", {enumerable: true, get() {reads++; return options;}});
  const sparse = form(); delete sparse.fields[0];
  const extraArray = form(); Object.assign(extraArray.fields, {extra: "value"});
  const hidden = form(); Object.defineProperty(hidden, "hidden", {value: true});
  const cycle: Record<string, unknown> = form(); cycle.cycle = cycle;
  for (const candidate of [getter, nested, sparse, extraArray, hidden, cycle, {...form(), extra: true},
    Object.assign(Object.create({inherited: true}), form()), {...form(), [Symbol("unknown")]: true},
    {...form(), title: "Bad\ud800title"}, {...form(), title: "Bad\u0000title"}, {...form(), title: "x".repeat(161)},
    {...form(), explanation: "x".repeat(513)}, {...form(), expiresAt: new Date()}, {...form(), version: "unknown"},
    {...form(), title: "hf_" + "A".repeat(32)}]) assert.equal(question(candidate, context), undefined);
  const badAnswer = reply(); Object.defineProperty(badAnswer.values[0], "value", {enumerable: true, get() {reads++; return "all";}});
  assert.equal(answer(badAnswer, parsed(), context), undefined); assert.equal(reads, 0);
  assert.equal(answer(withValue("hf_" + "A".repeat(32)), parsed(), context), undefined);
  const credentialId = "hf_" + "a".repeat(32);
  assert.equal(question(withField({id: credentialId}), context), undefined);
  for (const index of [0, 5]) {
    const candidate = withField({choices: [{id: credentialId, label: "Reference notes"}], default: credentialId}, index);
    assert.equal(question(candidate, context), undefined);
    const ordinary = parsed();
    const response = reply(); response.values.push({fieldId: index === 0 ? "licenses" : "source", value: credentialId});
    assert.equal(answer(response, ordinary, context), undefined);
  }
  assert.ok(!JSON.stringify(parsed()).includes("hf_"));
});
