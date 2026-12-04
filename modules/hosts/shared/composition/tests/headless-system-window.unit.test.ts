import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {createUiControlDelivery} from "../../../../application/services/ui-control/ui-control-delivery.service";
import {ReadSystemWindowContentsUseCase} from "../../../../application/use-cases/system-builder/read-system-window-contents.use-case";
import {designFixture} from "../../../../application/use-cases/system-builder/tests/headless-system-design-preparation.fixture";
import type {SystemWindowContents, SystemWindowContentsReadAuthority, SystemWindowTarget} from "../../../../application/ports/system-builder/system-window-contents-read.port";
import {readUiControlLeaseTarget} from "../../../../contracts/headless";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {composeHeadlessSystemWindowDeliveredContents} from "../headlessSystemWindow";

function held() {let resolve!: () => void; const promise = new Promise<void>(done => {resolve = done;}); return {promise, resolve};}
async function fixture(options: {delivered?: boolean; system?: boolean} = {}) {
  const f = await designFixture(), state = {now: 0, live: true, allowed: true, reads: 0, onRead: async () => {}};
  const target = readUiControlLeaseTarget({hostIncarnationId: f.host, workspaceId: f.workspaceId, windowId: randomUUID(),
    uiIncarnationId: randomUUID(), requestId: randomUUID(), attemptId: randomUUID(), leaseId: randomUUID(), generation: 1})!;
  assert.ok(target);
  const record = await f.repository.readRecord(f.workspaceId, f.revision.systemId); assert.ok(record);
  const selection: SystemWindowTarget = {action: "open-system", systemId: record.systemId, revisionId: f.revision.revisionId};
  const queue = createUiControlDelivery({target, now: () => state.now, isCurrent: () => state.live});
  const commandId = randomUUID(), request = {target, sequence: 1, commandId};
  assert.equal(queue.submit({target, commandId, intent: options.system === false ? {action: "show-run", runId: "run.synthetic"} : selection}).status, "accepted");
  if (options.delivered !== false) assert.equal(queue.next(target, 1).status, "delivered");
  const scope: SystemWindowContentsReadAuthority = {target, context: {organizationId: f.organizationId, principalId: "principal.design", workspaceId: f.workspaceId},
    isCurrent: () => state.live, stillAllowed: async () => state.allowed};
  const reader = new ReadSystemWindowContentsUseCase({organizationId: f.organizationId,
    workspaceAccess: {async authorize() {}}, readers: {
      async readRecord(...args) {state.reads++; await state.onRead(); return f.repository.readRecord(...args);},
      async readRevision(...args) {state.reads++; await state.onRead(); return f.repository.readRevision(...args);},
    }});
  return {f, state, target, selection, queue, request, scope, reader, read: composeHeadlessSystemWindowDeliveredContents(reader, queue)};
}

test("actual delivered System command selects complete original private data without acknowledgement or broker context", async () => {
  const f = await fixture(), value = await f.read(f.request, f.scope); assert.ok(value);
  assert.deepEqual(value.target, f.selection); assert.equal(value.record.name, "PRIVATE existing name");
  assert.deepEqual(value.revision, f.f.revision); assert.ok(Object.isFrozen(value.revision.instances));
  assert.equal(f.queue.readContext(f.target), undefined);
  assert.equal(f.queue.captureDelivered(f.target, 1, f.request.commandId)?.command.intent.action, "open-system");
  assert.equal(f.queue.acknowledge(f.target, 1, f.request.commandId, "applied")?.status, "applied");
  assert.equal(await f.read(f.request, f.scope), undefined); assert.equal(f.state.reads, 4);
});

test("peek, queued, foreign, substituted or non-System commands deny before original reads", async () => {
  for (const options of [{delivered: false}, {system: false}]) {
    const f = await fixture(options); f.queue.next(f.target, 1, false);
    assert.equal(await f.read(f.request, f.scope), undefined); assert.equal(f.state.reads, 0);
  }
  const f = await fixture();
  for (const input of [{...f.request, sequence: 2}, {...f.request, commandId: randomUUID()},
    {...f.request, target: {...f.target, generation: 2}}, {...f.request, systemId: "system.other"}, {...f.request, intent: f.selection}])
    assert.equal(await f.read(input, f.scope), undefined);
  assert.equal(await f.read(f.request, {...f.scope, target: {...f.target, generation: 2}}), undefined);
  assert.equal(await f.read(f.request, {...f.scope, context: {...f.scope.context, workspaceId: "workspace.foreign"}}), undefined);
  assert.equal(await f.read(f.request, {...f.scope, stillAllowed: () => false}), undefined); assert.equal(f.state.reads, 0);
});

test("expiry, acknowledgement, document, actor, original reader or delivery replacement retire a pending read", async () => {
  for (const change of ["expire", "ack", "document", "actor", "owner", "delivery", "permission"] as const) {
    const f = await fixture(), entered = held(), wait = held();
    f.state.onRead = async () => {entered.resolve(); await wait.promise;};
    const pending = f.read(f.request, f.scope); await entered.promise;
    if (change === "expire") f.state.now = 5000;
    else if (change === "ack") f.queue.acknowledge(f.target, 1, f.request.commandId, "applied");
    else if (change === "document") Object.assign(f.scope, {isCurrent: () => false});
    else if (change === "actor") f.scope.context.principalId = "principal.other";
    else if (change === "owner") f.reader.execute = async () => assert.fail("Replacement reader cannot execute.");
    else if (change === "delivery") f.queue.captureDelivered = () => assert.fail("Replacement queue cannot execute.");
    else f.state.allowed = false;
    wait.resolve(); assert.equal(await pending, undefined, change); assert.equal(f.queue.readContext(f.target), undefined);
  }
});

test("active inputs and non-immediate window predicates execute no traps or original reads", async () => {
  const f = await fixture(); let traps = 0;
  const input = new Proxy({}, {ownKeys() {traps++; throw Error("Synthetic private trap");}});
  assert.equal(await f.read(input, f.scope), undefined);
  assert.equal(await f.read(f.request, input as typeof f.scope), undefined);
  assert.equal(await f.read(f.request, {...f.scope, isCurrent: (() => Promise.reject(Error("Synthetic private rejection"))) as never}), undefined);
  assert.equal(traps, 0); assert.equal(f.state.reads, 0);
});

test("complete reply must match exact saved target and workspace and remain private passive data", async () => {
  const f = await fixture(), saved = await f.reader.execute(f.selection, f.scope); assert.ok(saved);
  const copies: unknown[] = [
    {...saved, workspaceId: createWorkspaceId("workspace.foreign")},
    {...saved, target: {...saved.target, revisionId: "revision.other"}},
    {...saved, record: {...saved.record, systemId: "system.other"}},
    {...saved, revision: {...saved.revision, targetWorkspaceId: createWorkspaceId("workspace.foreign")}},
    {...saved, effects: "changed"}, {...saved, extra: "Synthetic private text"},
  ];
  for (const copy of copies) {
    const owner = {async execute() {return copy as SystemWindowContents;}};
    assert.equal(await composeHeadlessSystemWindowDeliveredContents(owner, f.queue)(f.request, f.scope), undefined);
  }
  let getters = 0;
  const active = {...saved}; Object.defineProperty(active, "record", {enumerable: true, get() {getters++; return saved.record;}});
  assert.equal(await composeHeadlessSystemWindowDeliveredContents({async execute() {return active;}}, f.queue)(f.request, f.scope), undefined);
  assert.equal(getters, 0); assert.equal(f.queue.readContext(f.target), undefined);
});
