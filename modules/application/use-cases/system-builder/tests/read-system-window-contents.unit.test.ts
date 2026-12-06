import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {readUiControlLeaseTarget} from "../../../../contracts/headless";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {createSystemBuilderModelBinding, type SystemBuilderRecord, type SystemBuilderRevision} from "../../../../contracts/system-builder";
import type {SystemWindowContentsReadAuthority, SystemWindowContentsReadPort} from "../../../ports/system-builder/system-window-contents-read.port";
import {SYSTEM_WINDOW_CONTENTS_MAX_BYTES} from "../../../ports/system-builder/system-window-contents-read.port";
import {ReadSystemWindowContentsUseCase as Reader} from "../read-system-window-contents.use-case";
import {designFixture} from "./headless-system-design-preparation.fixture";

async function fixture() {
  const original = await designFixture(), {workspaceId, organizationId, repository, revision} = original;
  const record = await repository.readRecord(workspaceId, revision.systemId); assert.ok(record);
  const state = {live: true, allowed: true, asset: true, resource: true, record, revision,
    reads: [] as string[], resources: [] as string[], beforeRead: undefined as undefined | ((name: string) => void | Promise<void>),
    beforePolicy: undefined as undefined | (() => void | Promise<void>)};
  const readers: SystemWindowContentsReadPort = {
    async readRecord(workspace, system) {assert.equal(this, readers); assert.equal(workspace, workspaceId); assert.equal(system, revision.systemId);
      state.reads.push("record"); await state.beforeRead?.("record"); return state.record;},
    async readRevision(workspace, system, selected) {assert.equal(this, readers); assert.equal(workspace, workspaceId);
      assert.equal(system, revision.systemId); assert.equal(selected, revision.revisionId);
      state.reads.push("revision"); await state.beforeRead?.("revision"); return state.revision;},
  };
  const target = {hostIncarnationId: original.host, windowId: randomUUID(), uiIncarnationId: randomUUID(), workspaceId,
    requestId: randomUUID(), attemptId: randomUUID(), leaseId: randomUUID(), generation: 1};
  assert.ok(readUiControlLeaseTarget(target));
  const authority: SystemWindowContentsReadAuthority = {target, context: {organizationId, principalId: "principal.design", workspaceId},
    isCurrent: () => state.live, stillAllowed: async () => {await state.beforePolicy?.(); return state.allowed;}};
  const dependencies: ConstructorParameters<typeof Reader>[0] = {organizationId, readers,
    workspaceAccess: {async authorize(workspace, operation, scope) {assert.equal(this, dependencies.workspaceAccess);
      assert.equal(workspace, workspaceId); assert.equal(operation, "system-window.contents.read"); assert.equal(scope, "asset:read");
      if (!state.asset) throw Error("Synthetic private denial");}},
    resourceAccess: {async authorize(workspace, resource) {assert.equal(this, dependencies.resourceAccess); assert.equal(workspace, workspaceId);
      assert.ok(Object.isFrozen(resource)); state.resources.push(resource.kind); if (!state.resource) throw Error("Synthetic private resource denial");}},
  };
  const reader = new Reader(dependencies);
  const selection = {action: "open-system" as const, systemId: revision.systemId, revisionId: revision.revisionId};
  return {state, readers, dependencies, authority, reader, selection, original, run: (input: unknown = selection) => reader.execute(input, authority)};
}

test("original saved System, selected component and validation remain complete detached readonly views", async () => {
  const f = await fixture();
  assert.equal(f.state.revision.instances[0]!.definitionRef.label, "System Shell", "Original saved labels are not identifier-only wire fields.");
  const before = JSON.stringify(await f.original.repository.readRevision(f.original.workspaceId, f.original.revision.systemId, f.original.revision.revisionId));
  for (const input of [f.selection, {...f.selection, action: "show-validation"},
    {...f.selection, action: "select-component", instanceId: f.original.page.instanceId}]) {
    const value = await f.run(input); assert.ok(value, JSON.stringify({reads: f.state.reads, resources: f.state.resources})); assert.deepEqual(value.target, input);
    assert.deepEqual(value.record, f.state.record); assert.deepEqual(value.revision, f.state.revision);
    assert.equal(value.effects, "none"); assert.equal(value.executionReadiness, "not-checked");
    assert.ok(Object.isFrozen(value) && Object.isFrozen(value.revision) && Object.isFrozen(value.revision.instances));
    assert.notEqual(value.record, f.state.record); assert.notEqual(value.revision.instances, f.state.revision.instances);
  }
  assert.deepEqual(f.state.reads, Array.from({length: 3}, () => ["record", "revision", "record", "revision"]).flat());
  assert.equal(JSON.stringify(await f.original.repository.readRevision(f.original.workspaceId, f.original.revision.systemId, f.original.revision.revisionId)), before);
});

test("lease, actor, workspace, private policy and original Asset rights deny without disclosing bodies", async () => {
  const changes: ((f: Awaited<ReturnType<typeof fixture>>) => void)[] = [
    f => {f.state.live = false;}, f => {f.state.allowed = false;}, f => {f.state.asset = false;},
    f => {f.authority.context.workspaceId = "workspace.foreign";}, f => {f.authority.context.organizationId = undefined;},
    f => {f.authority.context.principalId = " principal.design";},
  ];
  for (const change of changes) {const f = await fixture(); change(f); assert.equal(await f.run(), undefined); assert.deepEqual(f.state.reads, []);}
});

test("foreign, stale, archived, malformed and missing selected components fail closed", async () => {
  const mutations: ((f: Awaited<ReturnType<typeof fixture>>) => void)[] = [
    f => {f.state.record = {...f.state.record, targetWorkspaceId: createWorkspaceId("workspace.foreign")};},
    f => {f.state.record = {...f.state.record, currentRevisionId: "revision.other" as SystemBuilderRecord["currentRevisionId"]};},
    f => {f.state.record = {...f.state.record, status: "archived"};},
    f => {f.state.revision = {...f.state.revision, targetWorkspaceId: createWorkspaceId("workspace.foreign")};},
    f => {f.state.revision = {...f.state.revision, revisionNumber: 0};},
    f => {f.state.revision = {...f.state.revision, instances: [...f.state.revision.instances, f.state.revision.instances[0]!]};},
    f => {f.state.revision = {...f.state.revision, composition: {...f.state.revision.composition, displayName: "Different saved body"}};},
  ];
  for (const change of mutations) {const f = await fixture(); change(f); assert.equal(await f.run(), undefined);}
  const f = await fixture(); assert.equal(await f.run({...f.selection, action: "select-component", instanceId: "missing.component"}), undefined);
  for (const input of [{...f.selection, extra: true}, {...f.selection, revisionId: "../file"}, {action: "show-artifact", artifactId: "artifact.saved"}])
    assert.equal(await f.run(input), undefined);
});

test("permission or actor withdrawal during any original point read prevents publication", async () => {
  for (const at of [1, 2, 3, 4]) for (const kind of ["lease", "policy", "actor"]) {
    const f = await fixture(); let count = 0;
    f.state.beforeRead = () => {if (++count === at) {
      if (kind === "lease") f.state.live = false;
      if (kind === "policy") f.state.allowed = false;
      if (kind === "actor") f.authority.context.principalId = "principal.other";
    }};
    assert.equal(await f.run(), undefined, `${kind} at ${at}`);
    // A sibling admitted before a policy change may settle. A later source
    // snapshot cannot start, and synchronous actor/lease loss stops dispatch.
    if (kind === "policy") assert.ok(f.state.reads.length >= at && f.state.reads.length <= Math.ceil(at / 2) * 2);
    else assert.equal(f.state.reads.length, at);
  }
});

test("captured original readers, resource owner and policy cannot be replaced across awaits", async () => {
  for (const kind of ["reader", "readers", "resource", "policy"] as const) {
    const f = await fixture(); let replaced = false, unexpectedCalls = 0;
    f.state.beforeRead = () => {if (replaced) return; replaced = true;
      if (kind === "reader") f.readers.readRevision = async () => {unexpectedCalls++; return f.state.revision;};
      if (kind === "readers") (f.dependencies as {readers: SystemWindowContentsReadPort}).readers = {...f.readers};
      if (kind === "resource") f.dependencies.resourceAccess!.authorize = async () => {unexpectedCalls++;};
      if (kind === "policy") (f.authority as {stillAllowed: () => boolean}).stillAllowed = () => true;
    };
    assert.equal(await f.run(), undefined, kind); assert.equal(unexpectedCalls, 0);
  }
});

test("original Model binding and resource references require their independent current read authority", async () => {
  for (const permitted of [true, false]) {
    const f = await fixture(), first = f.state.revision.instances[0]!;
    f.state.revision = {...f.state.revision, instances: [{...first,
      selectedConfiguration: {...first.selectedConfiguration, modelBinding: createSystemBuilderModelBinding("model.saved")},
      resourceRefs: [{kind: "resource", id: "resource.saved" as never}]}, ...f.state.revision.instances.slice(1)]};
    f.state.resource = permitted;
    assert.equal(!!await f.run(), permitted);
    assert.deepEqual(f.state.resources, permitted ? ["model-record", "asset-reference", "model-record", "asset-reference"] : ["model-record"]);
  }
  const f = await fixture(), first = f.state.revision.instances[0]!;
  f.state.revision = {...f.state.revision, instances: [{...first, selectedConfiguration: {modelBinding: createSystemBuilderModelBinding("model.saved")}}]};
  delete (f.dependencies as {resourceAccess?: unknown}).resourceAccess; assert.equal(await f.run(), undefined);
});

test("changed saved data and resource withdrawal during authorization remain unavailable", async () => {
  const f = await fixture(); let reads = 0;
  f.state.beforeRead = () => {if (++reads === 3) f.state.record = {...f.state.record, revision: f.state.record.revision + 1};};
  assert.equal(await f.run(), undefined);
  const g = await fixture(); let calls = 0;
  g.state.beforePolicy = () => {if (++calls === 4) g.state.live = false;};
  assert.equal(await g.run(), undefined);
  const h = await fixture(), first = h.state.revision.instances[0]!;
  h.state.revision = {...h.state.revision, instances: [{...first,
    selectedConfiguration: {modelBinding: createSystemBuilderModelBinding("model.saved")}}]};
  h.dependencies.resourceAccess!.authorize = async () => {h.state.allowed = false;};
  assert.equal(await h.run(), undefined);
  const j = await fixture(), source = j.state.revision.instances[0]!;
  j.state.revision = {...j.state.revision, instances: [{...source,
    selectedConfiguration: {modelBinding: createSystemBuilderModelBinding("model.saved")}}]};
  let points = 0;
  j.state.beforeRead = () => {if (++points === 3) j.state.resource = false;};
  assert.equal(await j.run(), undefined, "Independent Model rights withdrawn during final saved reads cannot disclose private data.");
});

test("input is captured before authorization and private original data cannot invoke accessors or proxies", async () => {
  const f = await fixture(), input = {...f.selection}; let once = false;
  f.state.beforePolicy = () => {if (!once) {once = true; input.systemId = "system.foreign" as typeof input.systemId;}};
  const value = await f.run(input); assert.ok(value); assert.equal(value.target.systemId, f.selection.systemId);
  const g = await fixture(); let getters = 0;
  Object.defineProperty(g.state.revision, "description", {enumerable: true, get() {getters++; return "Synthetic private text";}});
  assert.equal(await g.run(), undefined); assert.equal(getters, 0);
  const h = await fixture(); let traps = 0;
  const proxy = new Proxy(h.selection, {ownKeys() {traps++; return [];}});
  assert.equal(await h.run(proxy), undefined); assert.equal(traps, 0); assert.deepEqual(h.state.reads, []);
});

test("non-immediate lease predicates and oversized private views do not acquire authority", async () => {
  const f = await fixture(); (f.authority as unknown as {isCurrent: () => Promise<boolean>}).isCurrent = async () => true;
  assert.equal(await f.run(), undefined); assert.deepEqual(f.state.reads, []);
  const g = await fixture(); g.state.record = {...g.state.record, description: "x".repeat(SYSTEM_WINDOW_CONTENTS_MAX_BYTES)};
  assert.equal(await g.run(), undefined);
});

test("only explicit trusted evidence composition can read an exact historical revision; ordinary views stay current-only", async () => {
  const f = await fixture();
  f.state.record = {...f.state.record, currentRevisionId: "revision.newer" as SystemBuilderRecord["currentRevisionId"],
    composition: {...f.state.record.composition, displayName: "Current saved composition"}};
  assert.equal(await f.run(), undefined);
  assert.equal(await f.run({...f.selection, allowHistoricalRevision: true}), undefined, "Raw input cannot opt into historical reads.");
  const reader = new Reader({...f.dependencies, allowHistoricalRevision: true});
  const value = await reader.execute(f.selection, f.authority); assert.ok(value);
  assert.equal(value.record.currentRevisionId, "revision.newer"); assert.equal(value.revision.revisionId, f.selection.revisionId);
  assert.deepEqual(value.revision, f.original.revision);
  const invalid = new Reader({...f.dependencies, allowHistoricalRevision: "true" as never});
  assert.equal(await invalid.execute(f.selection, f.authority), undefined);
  f.state.record = {...f.state.record, status: "archived"};
  assert.equal(await reader.execute(f.selection, f.authority), undefined, "Historical read still requires an active current System record.");
});

test("a historical-read option cannot be injected into a captured current-only reader across awaits", async () => {
  const f = await fixture(); let changed = false;
  f.state.beforePolicy = () => {if (!changed) {changed = true; Object.assign(f.dependencies, {allowHistoricalRevision: true});}};
  assert.equal(await f.run(), undefined); assert.deepEqual(f.state.reads, []);
});

test("both independently authorized original point reads enter before either settles", async () => {
  const f = await fixture(), held = Promise.withResolvers<void>(); let value: unknown;
  f.state.beforeRead = async () => {await held.promise;};
  const pending = f.run();
  try {
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.deepEqual(f.state.reads, ["record", "revision"]);
  } finally {held.resolve(); value = await pending;}
  assert.ok(value); assert.deepEqual(f.state.reads, ["record", "revision", "record", "revision"]);
});

test("a rejected sibling cannot release the response while another original read remains held", async () => {
  const f = await fixture(), held = Promise.withResolvers<void>(); let settled = false, value: unknown;
  f.state.beforeRead = async name => {if (name === "record") throw Error("Synthetic private read failure"); await held.promise;};
  const pending = f.run().then(result => {settled = true; return result;});
  try {
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.deepEqual(f.state.reads, ["record", "revision"]); assert.equal(settled, false);
  } finally {held.resolve(); value = await pending;}
  assert.equal(value, undefined); assert.equal(settled, true); assert.equal(f.state.reads.length, 2);
});

test("lease, actor, policy or method withdrawal during an admitted pair denies after complete settlement", async () => {
  for (const change of ["lease", "actor", "policy", "method"] as const) {
    const f = await fixture(), held = Promise.withResolvers<void>(); let value: unknown, replacedCalls = 0;
    f.state.beforeRead = async () => {await held.promise;};
    const pending = f.run();
    try {
      await new Promise<void>(resolve => setImmediate(resolve)); assert.equal(f.state.reads.length, 2);
      if (change === "lease") f.state.live = false;
      if (change === "actor") f.authority.context.principalId = "principal.other";
      if (change === "policy") f.state.allowed = false;
      if (change === "method") f.readers.readRevision = async () => {replacedCalls++; return f.state.revision;};
    } finally {held.resolve(); value = await pending;}
    assert.equal(value, undefined, change); assert.equal(f.state.reads.length, 2); assert.equal(replacedCalls, 0);
  }
});
