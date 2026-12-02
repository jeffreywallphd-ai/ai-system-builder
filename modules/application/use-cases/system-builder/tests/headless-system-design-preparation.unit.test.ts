import assert from "node:assert/strict";
import test from "node:test";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {SYSTEM_BUILDER_MODEL_BINDING_FIELD_ID, createSystemBuilderModelBinding} from "../../../../contracts/system-builder";
import {PrepareHeadlessSystemDesignChangeUseCase} from "../headless-system-design-preparation.use-case";
import type {HeadlessSystemAuthoringUseCase} from "../headless-system-authoring.use-case";
import {designFixture} from "./headless-system-design-preparation.fixture";

const previewValue = () => ({kind: "preview", previewDigest: "a".repeat(64), validation: "valid", removedInstanceIds: [], removedBindingIds: []} as const);
const mock = (value: unknown): Pick<HeadlessSystemAuthoringUseCase, "execute"> => ({execute: async () => value as never});

test("real original preview validates multiple edits and leaves immutable saved records unchanged", async () => {
  const f = await designFixture(), request = f.request([f.add("node.first"), f.add("node.second", 1),
    {kind: "configure", instanceId: "node.first", values: {label: "Reviewed area"}},
    {kind: "move", instanceId: "node.second", parentInstanceId: "node.first", slotId: "content", order: 0}]);
  const before = await f.repository.readRecord(f.workspaceId, request.input.systemId);
  const result = await f.service.execute(request, f.authority); assert.ok(result.ok, JSON.stringify(result));
  assert.deepEqual(result.value.proposal.request.input.edits, request.input.edits);
  assert.equal(result.value.proposal.request.input.idempotencyKey, request.input.idempotencyKey);
  assert.equal(result.value.proposal.sourceFingerprint, "sha256:" + result.value.proposal.request.input.previewDigest);
  assert.deepEqual(result.value.summary, {editCount: 4, addCount: 2, configureCount: 1, connectCount: 0, moveCount: 1, removeCount: 0,
    removedInstanceCount: 0, removedBindingCount: 0, validation: "valid"});
  assert.deepEqual(result.value.requiredScopes, ["workspace:read", "asset:read", "asset:write"]);
  assert.equal(result.value.approval, "required"); assert.equal(result.value.effects, "none"); assert.equal(result.value.executionReadiness, "not-checked");
  assert.deepEqual(await f.repository.listRevisions(f.workspaceId, request.input.systemId), [f.revision]);
  assert.deepEqual(await f.repository.readRecord(f.workspaceId, request.input.systemId), before);
  assert.equal(f.flags.operationWrites, 0); assert.ok(!JSON.stringify(result).includes("PRIVATE"));
  assert.ok(Object.isFrozen(result.value.proposal.request.input.edits));
});

test("captures the real original preview before a held post-preview policy can mutate its source", async () => {
  const f = await designFixture();
  let release!: () => void, entered!: () => void, settled = false, paused = false, expected = "";
  let shared: Record<string, unknown> | undefined;
  const gate = new Promise<void>(resolve => {release = resolve;}), waiting = new Promise<void>(resolve => {entered = resolve;});
  f.dependencies.getPreview = () => ({async execute(...args) {
    const result = await f.original.execute(...args);
    assert.ok(result.ok && result.value.kind === "preview");
    expected = result.value.previewDigest; shared = result.value as unknown as Record<string, unknown>; settled = true;
    return result;
  }});
  f.authority.stillAllowed = async () => {
    if (settled && !paused) {paused = true; entered(); await gate;}
    return true;
  };
  const pending = f.service.execute(f.request(), f.authority);
  await waiting; assert.ok(shared); assert.notEqual(expected, "b".repeat(64));
  shared.previewDigest = "b".repeat(64); shared.validation = "valid-with-warnings"; release();
  const result = await pending; assert.ok(result.ok);
  assert.equal(result.value.proposal.sourceFingerprint, "sha256:" + expected);
  assert.equal(result.value.proposal.request.input.previewDigest, expected);
  assert.equal(result.value.summary.validation, "valid");
  assert.equal(f.flags.operationWrites, 0);
});
test("real original validation denies invalid placement, protected removal and stale saved base", async () => {
  const f = await designFixture();
  for (const edits of [[{...f.add("node.bad"), slotId: "not-a-slot"}], [{kind: "remove", instanceId: f.page.instanceId}]]) {
    assert.deepEqual(await f.service.execute(f.request(edits as never), f.authority), {ok: false, code: "headless.invalid-edit-batch"});
  }
  const q = f.request(); assert.deepEqual(await f.service.execute({...q, input: {...q.input, baseRecordRevision: 2}}, f.authority), {ok: false, code: "headless.stale-revision"});
  assert.equal(f.flags.operationWrites, 0);
});
test("denied scopes, mismatched authority and disconnection do not read saved Systems", async () => {
  for (const kind of ["permission", "current", "read", "write", "workspace", "client"] as const) {
    const f = await designFixture();
    if (kind === "permission") f.flags.permitted = false;
    if (kind === "current") f.flags.current = false;
    if (kind === "read" || kind === "write") f.flags.deniedScope = "asset:" + kind;
    if (kind === "workspace") f.authority.context.workspaceId = createWorkspaceId("workspace.foreign");
    if (kind === "client") f.authority.clientId = "not-a-client";
    assert.deepEqual(await f.service.execute(f.request(), f.authority), {ok: false, code: "headless.forbidden"}, kind);
    assert.equal(f.flags.previewCalls, 0); assert.equal(f.flags.reads, 0);
  }
});
test("Node proxies/accessors never execute and invalid asynchronous lifetime gates deny", async () => {
  const f = await designFixture(); let calls = 0;
  const raw = new Proxy(f.request(), {ownKeys() {calls++; return [];}});
  assert.equal((await f.service.execute(raw, f.authority)).ok, false); assert.equal(calls, 0);
  const request = f.request(); Object.defineProperty(request.input, "edits", {get() {calls++; return [];}, enumerable: true});
  assert.equal((await f.service.execute(request, f.authority)).ok, false); assert.equal(calls, 0);
  const caller = {...f.authority, isCurrent: (() => Promise.resolve(true)) as never};
  assert.deepEqual(await f.service.execute(f.request(), caller), {ok: false, code: "headless.forbidden"});
  assert.equal(f.flags.previewCalls, 0);
});
test("currentness, actor and callback changes during original preview deny its result", async () => {
  for (const kind of ["current", "principal", "context", "policy"] as const) {
    const f = await designFixture();
    f.dependencies.getPreview = () => ({async execute() {
      if (kind === "current") f.flags.current = false;
      if (kind === "principal") f.authority.context.principalId = "principal.other";
      if (kind === "context") f.authority.context = {...f.authority.context};
      if (kind === "policy") f.authority.stillAllowed = async () => true;
      return {ok: true, value: previewValue()};
    }});
    assert.deepEqual(await f.service.execute(f.request(), f.authority), {ok: false, code: "headless.forbidden"}, kind);
  }
});
test("captures original preview factory, access and execution receivers before waits", async () => {
  const f = await designFixture(), access = f.dependencies.workspaceAccess.authorize, owner = f.original;
  let accessCalls = 0, factoryCalls = 0, ownerCalls = 0, swapped = false;
  f.dependencies.getPreview = function () {assert.equal(this, f.dependencies); factoryCalls++; return owner;};
  owner.execute = function (...args) {assert.equal(this, owner); ownerCalls++; return HeadlessOwnerExecute.apply(this, args);};
  const HeadlessOwnerExecute = Object.getPrototypeOf(owner).execute as HeadlessSystemAuthoringUseCase["execute"];
  f.dependencies.workspaceAccess.authorize = async function (...args) {assert.equal(this, f.dependencies.workspaceAccess); accessCalls++; return access.apply(this, args);};
  f.authority.stillAllowed = async () => {
    if (!swapped) {swapped = true; f.dependencies.getPreview = () => {throw new Error("replacement factory");};}
    return true;
  };
  assert.ok((await f.service.execute(f.request(), f.authority)).ok);
  assert.equal(factoryCalls, 1); assert.equal(ownerCalls, 1); assert.ok(accessCalls > 2);
});
test("original private failure projection excludes all internal messages and unknown error codes", async () => {
  for (const code of ["headless.forbidden", "headless.stale-revision", "headless.invalid-edit-batch", "private.code"]) {
    const f = await designFixture(); f.dependencies.getPreview = () => mock({ok: false, error: {code, message: "PRIVATE failure", field: "PRIVATE field"}});
    assert.deepEqual(await f.service.execute(f.request(), f.authority), {ok: false, code: code === "private.code" ? "headless.unavailable" : code});
  }
});
test("missing owner, public-shaped failures, mixed results, private fields and committed replies deny", async () => {
  const samples = [{ok: false, code: "headless.forbidden"}, {ok: true, error: {code: "private"}, value: previewValue()},
    {ok: true, value: {...previewValue(), configuration: "PRIVATE"}}, {ok: true, value: {kind: "committed", reference: {systemId: "system.design", revisionId: "system.design.r2", recordRevision: 2}}}];
  for (const value of samples) {
    const f = await designFixture(); f.dependencies.getPreview = () => mock(value);
    assert.deepEqual(await f.service.execute(f.request(), f.authority), {ok: false, code: "headless.unavailable"});
  }
  const f = await designFixture(); const service = new PrepareHeadlessSystemDesignChangeUseCase({...f.dependencies, getPreview: undefined});
  assert.deepEqual(await service.execute(f.request(), f.authority), {ok: false, code: "headless.unavailable"});
});
test("observed original resources add exact requirements and denied resource policy stays denied", async () => {
  for (const deny of [false, true]) {
    const f = await designFixture();
    f.dependencies.resourceAccess.authorize = async () => {f.flags.resourceCalls++; if (deny) throw new Error("PRIVATE resource denial");};
    f.dependencies.getPreview = observe => ({async execute() {
      await observe(f.workspaceId, {kind: "model-record", modelRecordId: "model.saved"});
      await observe(f.workspaceId, {kind: "asset-reference", reference: {kind: "resource", id: "context.saved" as never}});
      return {ok: true, value: previewValue()};
    }});
    const result = await f.service.execute(f.request(), f.authority);
    if (deny) assert.deepEqual(result, {ok: false, code: "headless.forbidden"});
    else {assert.ok(result.ok); assert.deepEqual(result.value.requiredScopes, ["workspace:read", "asset:read", "asset:write", "model:read", "artifact:read"]); assert.equal(f.flags.resourceCalls, 2);}
  }
});
test("swallowed resource denial, missing resource port, foreign reads and over-limit resources fail closed", async () => {
  for (const kind of ["denied", "missing", "foreign", "limit"] as const) {
    const f = await designFixture();
    if (kind === "denied") f.dependencies.resourceAccess.authorize = async () => {throw new Error("denied");};
    f.dependencies.getPreview = observe => ({async execute() {
      try {for (let i = 0; i < (kind === "limit" ? 65 : 1); i++) await observe(kind === "foreign" ? createWorkspaceId("workspace.foreign") : f.workspaceId,
        {kind: "model-record", modelRecordId: "model." + i});} catch {}
      return {ok: true, value: previewValue()};
    }});
    const service = kind === "missing" ? new PrepareHeadlessSystemDesignChangeUseCase({...f.dependencies, resourceAccess: undefined}) : f.service;
    const result = await service.execute(f.request(), f.authority);
    assert.deepEqual(result, {ok: false, code: kind === "denied" || kind === "foreign" ? "headless.forbidden" : "headless.unavailable"});
  }
});
test("Model configuration requires an observed authorized original Model record", async () => {
  const f = await designFixture(), q = f.request([{kind: "configure", instanceId: f.page.instanceId,
    values: {[SYSTEM_BUILDER_MODEL_BINDING_FIELD_ID]: createSystemBuilderModelBinding("model.saved")}}]);
  f.dependencies.getPreview = () => mock({ok: true, value: previewValue()});
  assert.deepEqual(await f.service.execute(q, f.authority), {ok: false, code: "headless.unavailable"});
  f.dependencies.getPreview = observe => ({async execute() {
    await observe(f.workspaceId, {kind: "model-record", modelRecordId: "model.saved"}); return {ok: true, value: previewValue()};
  }});
  const result = await f.service.execute(q, f.authority); assert.ok(result.ok); assert.ok(result.value.requiredScopes.includes("model:read"));
});

test("simultaneous original resource reads cannot exceed the shared64 identity bound", async () => {
  const f = await designFixture();
  f.dependencies.getPreview = observe => ({async execute() {
    await Promise.allSettled(Array.from({length: 65}, (_, i) => observe(f.workspaceId, {kind: "model-record", modelRecordId: "model." + i})));
    return {ok: true, value: previewValue()};
  }});
  assert.deepEqual(await f.service.execute(f.request(), f.authority), {ok: false, code: "headless.unavailable"});
  assert.equal(f.flags.resourceCalls, 64);
});

test("active original replies are refused without executing their properties or traps", async () => {
  const f = await designFixture(); let calls = 0;
  const value = previewValue(); Object.defineProperty(value, "previewDigest", {get() {calls++; return "a".repeat(64);}, enumerable: true});
  for (const result of [{ok: true, value}, {ok: true, value: new Proxy(previewValue(), {ownKeys() {calls++; return [];}})},
    new Proxy({ok: true, value: previewValue()}, {ownKeys() {calls++; return [];}})]) {
    f.dependencies.getPreview = () => mock(result);
    assert.deepEqual(await f.service.execute(f.request(), f.authority), {ok: false, code: "headless.unavailable"});
  }
  assert.equal(calls, 0);
});

test("unawaited original resource checks cannot certify a proposal or continue after it ends", async () => {
  const f = await designFixture(); let release!: () => void;
  const suspended = new Promise<void>(resolve => {release = resolve;});
  let observation: Promise<void> | undefined;
  f.dependencies.resourceAccess.authorize = async () => {await suspended;};
  f.dependencies.getPreview = observe => ({async execute() {
    observation = observe(f.workspaceId, {kind: "model-record", modelRecordId: "model.pending"});
    void observation.catch(() => {}); return {ok: true, value: previewValue()};
  }});
  const result = await f.service.execute(f.request(), f.authority);
  assert.deepEqual(result, {ok: false, code: "headless.unavailable"});
  release(); await assert.rejects(observation!);
});
