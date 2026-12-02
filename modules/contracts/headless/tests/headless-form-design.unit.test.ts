import assert from "node:assert/strict";
import test from "node:test";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, parseHeadlessSemanticBatchRequest} from "../index";

const host = "41a96fc3-d2b8-4414-bd29-00059badc72d"; assert.ok(isHeadlessHostIncarnationId(host));
const support = {kind: "add-supporting-asset", instanceId: "record.quantity", definitionId: "builtin.data.field", version: "3.0.0", configuration: {name: "quantity", type: "number"}};
const route = {kind: "connect-form-route", bindingId: "route.small", fromPageId: "form.intro", destinationId: "form.end", when: {fieldId: "form.count", operator: "less-than", value: 2}, priority: 1};
const action = {kind: "connect-form-action", bindingId: "action.save", formInstanceId: "form.main", operationInstanceId: "record.create", mappings: [{fieldId: "form.count", recordField: "quantity"}]};
const parse = (edits: readonly unknown[]) => parseHeadlessSemanticBatchRequest({version: HEADLESS_CONTRACT_VERSION, operation: "systems.preview-edits",
  input: {hostIncarnationId: host, workspaceId: "workspace.forms", systemId: "system.forms", baseRecordRevision: 1, baseRevisionId: "system.forms.r1", edits}}, host);

test("copies closed bounded supporting, route and action commands without caller-owned nested aliases", () => {
  const edits = structuredClone([support, route, action]), p = parse(edits); assert.ok(p.ok);
  assert.deepEqual(p.request.input.edits, edits); assert.notStrictEqual(p.request.input.edits[1], edits[1]);
  (edits[2] as typeof action).mappings[0]!.recordField = "changed";
  assert.equal(p.request.input.edits[2]!.kind === "connect-form-action" && p.request.input.edits[2]!.mappings[0]!.recordField, "quantity");
  assert.ok(parse([{...route, when: null, priority: 0}]).ok);
});
test("denies loose shape, route operators/values/positions and ambiguous or unsafe mappings", () => {
  for (const bad of [{...support, parentInstanceId: "page"}, {...support, version: "latest"}, {...route, metadata: {}},
    {...route, when: null, priority: 1}, {...route, priority: 8}, {...route, when: {...route.when, operator: "execute"}},
    {...route, when: {...route.when, value: ""}}, {...route, when: {...route.when, value: "x".repeat(201)}},
    {...route, when: {...route.when, value: {source: "code"}}}, {...route, when: {...route.when, value: Infinity}},
    {...action, mappings: []}, {...action, mappings: Array.from({length: 33}, (_, n) => ({fieldId: `field.${n}`, recordField: `field_${n}`}))},
    {...action, mappings: [...action.mappings, ...action.mappings]}, {...action, mappings: [{fieldId: "field.one", recordField: "toString"}]},
    {...action, mappings: [{fieldId: "field.one", recordField: "a.b"}]}, {...action, mappings: [{...action.mappings[0], metadata: {}}]}])
    assert.deepEqual(parse([bad]), {ok: false, code: "headless.invalid-request"});
  let called = false; const accessor = Object.defineProperty({...route}, "when", {enumerable: true, get() {called = true; throw new Error();}});
  assert.equal(parse([accessor]).ok, false); assert.equal(called, false);
});
