import assert from "node:assert/strict";
import test from "node:test";
import {createWorkspaceId} from "../../../../contracts/workspace";
import type {HeadlessHostIncarnationId} from "../../../../contracts/headless";
import type {AssetStudioSemanticDefinitionInput} from "../../../../contracts/asset-studio";
import {draftFixture as fixture, workspaceId, exact, semantics} from "./headless-asset-draft-fixture";

test("all four intents prepare against original persisted Studio/derived records and real exact-base catalog without effects", async () => {
  const f = await fixture(), before = JSON.stringify(await f.studio.read(workspaceId, "studio.existing" as never)), overlay = JSON.stringify(await f.customizations.read(workspaceId, "customization.existing" as never));
  const artifactsBefore = [...f.bytes.values].map(([key, value]) => [key, Buffer.from(value).toString("hex")]);
  for (const change of f.changes) {
    const result = await f.compiler.execute(f.request(change), f.authority); assert.ok(result.ok, JSON.stringify(result));
    assert.equal(result.prepared.effects, "none"); assert.equal(result.prepared.approval, "required"); assert.equal(result.prepared.executionReadiness, "not-checked");
    assert.match(result.prepared.sourceFingerprint, /^sha256:[a-f0-9]{64}$/); assert.ok(Object.isFrozen(result.prepared.request.input.change));
    assert.doesNotMatch(JSON.stringify(result), /Private|sourceArtifact|baseSourceArtifact|sourceSnapshot|sourceOverlay|createdBy|trustLevel|backingResources/);
    const bound = {...f.request(change), input: {...f.request(change).input, sourceFingerprint: result.prepared.sourceFingerprint}};
    assert.ok((await f.compiler.execute(bound, f.authority)).ok);
    assert.deepEqual(await f.compiler.execute({...bound, input: {...bound.input, sourceFingerprint: "sha256:" + "f".repeat(64)}}, f.authority), {ok: false, code: "headless.stale"});
  }
  assert.equal(JSON.stringify(await f.studio.read(workspaceId, "studio.existing" as never)), before);
  assert.equal(JSON.stringify(await f.customizations.read(workspaceId, "customization.existing" as never)), overlay);
  assert.deepEqual([...f.bytes.values].map(([key, value]) => [key, Buffer.from(value).toString("hex")]), artifactsBefore);
});
test("original missing, closed, revision, exact-definition and base integrity guards remain pending rather than silently replacing data", async () => {
  const f = await fixture();
  assert.deepEqual(await f.compiler.execute(f.request({...f.changes[1], draftId: "studio.missing"}), f.authority), {ok: false, code: "headless.not-found"});
  assert.deepEqual(await f.compiler.execute(f.request({...f.changes[1], expectedRevision: 2}), f.authority), {ok: false, code: "headless.stale"});
  assert.deepEqual(await f.compiler.execute(f.request({...f.changes[0], definitionRef: exact("asset.base")}), f.authority), {ok: false, code: "headless.stale"});
  const saved = await f.studio.read(workspaceId, "studio.existing" as never); assert.ok(saved);
  await f.studio.update({...saved, status: "abandoned", revision: 2}, 1);
  assert.deepEqual(await f.compiler.execute(f.request({...f.changes[1], expectedRevision: 2}), f.authority), {ok: false, code: "headless.stale"});
  const original = f.dependencies.targets.read;
  f.dependencies.targets.read = async (...args) => {const result = await original(...args); return result && {...result, baseSourceSnapshotId: "source-snapshot.changed" as never};};
  assert.deepEqual(await f.compiler.execute(f.request(f.changes[3]), f.authority), {ok: false, code: "headless.stale"});
});
test("record and immutable base drift are detected even when identities, revisions and timestamps are unchanged", async () => {
  for (const kind of ["studio", "target"] as const) {
    const f = await fixture(); let count = 0;
    if (kind === "studio") {
      const original = f.dependencies.studio.read;
      f.dependencies.studio.read = async (...args) => {const saved = await original(...args);
        return ++count === 2 && saved ? {...saved, semanticDefinition: {...saved.semanticDefinition, description: "Changed reply without revision or time"}} : saved;};
    }
    else {
      const original = f.dependencies.targets.read;
      f.dependencies.targets.read = async (...args) => {const value = await original(...args); return ++count === 2 && value?.definition ? {...value, definition: {...value.definition, description: "Changed base body"}} : value;};
    }
    assert.deepEqual(await f.compiler.execute(f.request(f.changes[kind === "studio" ? 1 : 2]), f.authority), {ok: false, code: "headless.stale"});
  }
});
test("original permission, actor, workspace, client and host withdrawal fences surround original reads and final output", async () => {
  for (const withdrawal of ["permission", "actor", "workspace", "client", "host", "fence", "late-permission"]) {
    const f = await fixture();
    f.state.hook = async kind => {if (kind === (withdrawal === "late-permission" ? "target" : "studio")) {
      if (withdrawal === "permission" || withdrawal === "late-permission") f.state.allowed = false;
      if (withdrawal === "actor") f.authority.context.principalId = "different-actor";
      if (withdrawal === "workspace") f.authority.context.workspaceId = createWorkspaceId("workspace.other");
      if (withdrawal === "client") f.authority.clientId = "8ac88ae0-4392-435d-866f-9d37d0864173";
      if (withdrawal === "host") f.authority.hostIncarnationId = "8ac88ae0-4392-435d-866f-9d37d0864173" as HeadlessHostIncarnationId;
      if (withdrawal === "fence") f.state.current = false;
    }};
    assert.deepEqual(await f.compiler.execute(f.request(f.changes[withdrawal === "late-permission" ? 2 : 1]), f.authority), {ok: false, code: "headless.forbidden"}, withdrawal);
  }
});
test("Node Proxy/accessor requests are refused before policy or original reads without invoking active values", async () => {
  const f = await fixture(); let traps = 0;
  const raw = f.request(f.changes[0]), proxy = new Proxy(raw, {ownKeys() {traps++; return Reflect.ownKeys(raw);}, get() {traps++; throw new Error("Never");}});
  const accessor = {...raw}; Object.defineProperty(accessor, "input", {get() {traps++; return raw.input;}, enumerable: true});
  for (const value of [proxy, accessor]) assert.deepEqual(await f.compiler.execute(value, f.authority), {ok: false, code: "headless.invalid-request"});
  assert.equal(traps, 0); assert.equal(f.state.reads, 0); assert.equal(f.state.policyCalls, 0);
});
test("captured original readers and request data survive mutation during a permission continuation", async () => {
  const f = await fixture(), raw = f.request(f.changes[1]);
  f.state.hook = async kind => {if (kind === "policy") {
    (raw.input.change as {semanticDefinition: AssetStudioSemanticDefinitionInput}).semanticDefinition = {...semantics, displayName: "Changed after ingress"};
    f.dependencies.studio.read = async () => assert.fail("Replacement method must not run");
  }};
  const result = await f.compiler.execute(raw, f.authority); assert.ok(result.ok, JSON.stringify(result));
  assert.equal(result.prepared.request.input.change.kind, "edit-studio");
  if (result.prepared.request.input.change.kind === "edit-studio") assert.equal(result.prepared.request.input.change.semanticDefinition.displayName, "Summary tool");
});
test("unselected private resources are never evaluated and malformed original replies fail closed", async () => {
  const f = await fixture(); let reads = 0; const original = f.dependencies.targets.read;
  f.dependencies.targets.read = async (...args) => {const value = await original(...args); assert.ok(value);
    return Object.defineProperty({...value}, "backingResources", {get() {reads++; throw new Error("Private");}, enumerable: true});};
  assert.ok((await f.compiler.execute(f.request(f.changes[2]), f.authority)).ok); assert.equal(reads, 0);
  f.dependencies.targets.read = async (...args) => {const value = await original(...args); assert.ok(value);
    return Object.defineProperty({...value}, "definition", {get() {reads++; throw new Error("Private");}, enumerable: true});};
  assert.deepEqual(await f.compiler.execute(f.request(f.changes[2]), f.authority), {ok: false, code: "headless.unavailable"}); assert.equal(reads, 0);
});
