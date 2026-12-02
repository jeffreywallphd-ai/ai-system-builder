import assert from "node:assert/strict";
import test from "node:test";
import type {HeadlessSemanticEdit} from "../../../../contracts/headless";
import {readSystemFormRoute, readSystemFormAction} from "../../../../contracts/system-builder";
import {compileSystemForm, evaluateSystemForm} from "../../../../application/services/system-builder/system-form-rules.service";
import {compileSystemFormAction} from "../../../../application/services/system-builder/system-form-action.service";
import {HeadlessSemanticEditUseCase, captureHeadlessFormDesignSupport} from "../../../../application/use-cases/system-builder/headless-semantic-edit.use-case";
import {publicSystemDesignFixture} from "./headless-system-design-public-save.fixture";
import {previewConversationDesign as previewDesign} from "./headless-conversation-design.fixture";
import {formDesignEdits} from "./headless-form-design.fixture";

for (const host of ["Desktop", "Managed"] as const) for (const storage of ["Core", "SQLite"] as const)
for (const mode of ["whole-plan", "each-change"] as const) test(`${host}/${storage} saves canonical multipage Form routes and record mappings with ${mode}`, async t => {
  const f = await publicSystemDesignFixture(t, host, storage), p = await f.propose(await formDesignEdits(f)); assert.ok(p.submitted.ok);
  assert.equal(p.prepared.summary.addCount, 10); assert.equal(p.prepared.summary.connectCount, 3);
  assert.deepEqual(p.prepared.requiredScopes, ["workspace:read", "asset:read", "asset:write"]);
  assert.equal((await p.run())?.result.ok, false);
  const channel = mode === "whole-plan" ? "app-popup" : "authenticated-chat";
  assert.ok((await p.decide(mode === "whole-plan" ? {kind: "approve", mode} : {kind: "approve", mode, step: 1}, channel)).ok);
  const result = await p.run(); assert.ok(result?.result.ok && result.result.value.kind === "committed");
  const record = await f.repository.readRecord(f.scope.workspaceId, f.record.systemId); assert.ok(record?.currentRevisionId); assert.equal(record.revision, 2);
  const revision = await f.repository.readRevision(f.scope.workspaceId, record.systemId, record.currentRevisionId); assert.ok(revision);
  assert.equal(revision.bindings.map(readSystemFormRoute).filter(Boolean).length, 2);
  assert.equal(revision.bindings.map(readSystemFormAction).filter(Boolean).length, 1);
  for (const id of ["request.entity", "request.quantity-record", "request.reason-record", "request.create"])
    assert.equal(revision.placements?.some(row => row.childInstanceRef.id === id), false);
  const compiled = compileSystemForm(revision, "request.form"), action = compileSystemFormAction(revision, "request.form"); assert.ok(compiled.ok && action);
  const small = evaluateSystemForm(compiled.value, new Map([["request.count", 1]])); assert.ok(small.ok); assert.deepEqual(small.path, ["request.intro"]);
  const large = evaluateSystemForm(compiled.value, new Map<string, string | number | boolean>([["request.count", 2], ["request.reason", "Need laptop"], ["request.confirm", true]]));
  assert.ok(large.ok); assert.deepEqual(large.path, ["request.intro", "request.details"]);
  assert.equal(evaluateSystemForm(compiled.value, new Map([["request.count", 12]])).ok, false);
  assert.equal(action.entityType, "EquipmentRequest"); assert.equal(action.mappings.length, 2);
  const replay = await p.run(); assert.ok(replay?.result.ok && replay.result.value.kind === "replayed");
  assert.equal((await f.repository.listRevisions(f.scope.workspaceId, record.systemId)).length, 2);
});

for (const host of ["Desktop", "Managed"] as const) test(`${host} denies unsupported support assets, invalid routes and final incompatible mappings without writes`, async t => {
  const f = await publicSystemDesignFixture(t, host), edits = await formDesignEdits(f), route = edits[10]!, action = edits[12]!;
  assert.ok(route.kind === "connect-form-route" && action.kind === "connect-form-action");
  const invalid: readonly (readonly HeadlessSemanticEdit[])[] = [
    [...edits, {kind: "add-supporting-asset", instanceId: "visual.escape", definitionId: "builtin.ui.container", version: "3.0.0", configuration: {}}],
    [...edits.slice(0, 10), {...route, destinationId: "foreign.page"}, ...edits.slice(11)],
    [...edits.slice(0, 10),
      {kind: "add", instanceId: "other.form", definitionId: "builtin.form.form", version: "3.0.0", configuration: {},
        parentInstanceId: edits[0]!.kind === "add" ? edits[0]!.parentInstanceId : "unavailable", slotId: "content", order: 1},
      {kind: "add", instanceId: "other.page", definitionId: "builtin.form.field-group", version: "3.0.0", configuration: {},
        parentInstanceId: "other.form", slotId: "fields", order: 0},
      {...route, destinationId: "other.page"}, ...edits.slice(11)],
    [...edits.slice(0, 10), {...route, when: {fieldId: "request.reason", operator: "equals", value: "later"}}, ...edits.slice(11)],
    [...edits, {...route, bindingId: "route.duplicate-priority"}],
    [...edits, {kind: "connect-form-route", bindingId: "route.cycle", fromPageId: "request.details", destinationId: "request.intro", when: null, priority: 0}],
    [...edits.slice(0, 12), {...action, mappings: [{fieldId: "request.count", recordField: "reason"}]}],
    [...edits, {kind: "configure", instanceId: "request.quantity-record", values: {type: "text"}}],
    [...edits, {kind: "configure", instanceId: "request.reason-record", values: {name: "quantity"}}],
    [...edits, {kind: "add-supporting-asset", instanceId: "request.create-two", definitionId: "builtin.data.create-operation", version: "3.0.0", configuration: {entity: "EquipmentRequest"}}],
    [...edits, {...action, bindingId: "request.second-action"}],
  ];
  for (const [n, batch] of invalid.entries()) assert.deepEqual(await previewDesign(f, batch), {ok: false, code: "headless.invalid-edit-batch"}, `case ${n}`);
  assert.equal((await f.repository.readRecord(f.scope.workspaceId, f.record.systemId))?.revision, 1);
});

test("legacy authoring and semantic owners deny Form capability before dependency calls and capture only an own passive strict true", async t => {
  const f = await publicSystemDesignFixture(t, "Desktop"), edits = await formDesignEdits(f), legacy = f.author(f.platform, {async run() {assert.fail("No legacy effect");}});
  const {idempotencyKey: _key, ...input} = f.desired.input;
  const request = {version: f.desired.version, operation: "systems.preview-edits", input: {...input, edits}};
  const result = await legacy.execute(request, f.host, {organizationId: f.identity.organizationId, principalId: f.identity.principalId,
    registeredClientId: f.registeredClientId, canUse: async () => true, isCurrent: f.current});
  assert.ok(!result.ok); assert.equal(result.error.code, "headless.forbidden");
  const never = () => assert.fail("Default-off Form owner must deny first");
  const dependencies = {systems: {readRecord: never, readRevision: never}, access: {authorize: never}, resolveDefinition: never,
    validator: {execute: never}, saveRevision: {executeStrict: never}, digest: never};
  const owner = new HeadlessSemanticEditUseCase(dependencies);
  Object.defineProperty(dependencies, "allowFormDesignChanges", {value: true, enumerable: true});
  const denied = await owner.execute(request, {hostIncarnationId: f.host, actorId: "synthetic", canUse: async () => true});
  assert.ok(!denied.ok); assert.equal(denied.error.code, "headless.forbidden");
  let calls = 0;
  for (const options of [undefined, {}, {allowFormDesignChanges: 1}, Object.create({allowFormDesignChanges: true}),
    Object.defineProperty({}, "allowFormDesignChanges", {value: true}),
    Object.defineProperty({}, "allowFormDesignChanges", {enumerable: true, get() {calls++; return true;}}),
    new Proxy({}, {getOwnPropertyDescriptor() {calls++; throw new Error();}})]) assert.equal(captureHeadlessFormDesignSupport(options), false);
  assert.equal(captureHeadlessFormDesignSupport({allowFormDesignChanges: true}), true); assert.equal(calls, 0);
});
