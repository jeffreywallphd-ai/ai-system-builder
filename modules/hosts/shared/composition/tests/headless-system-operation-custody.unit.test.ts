import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test, {type TestContext} from "node:test";
import {buildAttemptFixture} from "../../../../adapters/persistence/system-builder/tests/headless-system-build-attempt.fixture";
import type {StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import type {HeadlessSystemOperationEffect} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessSystemOperationAttemptStore";
import {createHeadlessSystemOperationCustody} from "../headlessSystemOperationCustody";

/** Metadata fence unit fixture only; not original consent/command qualification. */
async function fixture(t: TestContext, storage: "Core" | "SQLite") {
  const base = await buildAttemptFixture(t, storage), state = {live: true, allowed: true, retry: false, lose: false, effects: 0},
    marker = Error("controlled rollback retry"), scope = base.effect.target.scope,
    e = {...base.effect, request: {input: {workspaceId: scope.workspaceId, idempotencyKey: randomUUID()}}} as unknown as HeadlessSystemOperationEffect;
  const documents = {...base.documents, async runInOwnedTransaction<T>(work: (owner: StructuredDocumentStore) => Promise<T>, check: () => void) {
    if (state.retry) {
      state.retry = false;
      try {await base.documents.runInOwnedTransaction!(async owner => {await work(owner); throw marker;}, check); assert.fail("Expected controlled rollback.");}
      catch (error) {if (error !== marker) throw error;}
    }
    const result = await base.documents.runInOwnedTransaction!(work, check);
    if (state.lose) {state.lose = false; throw Error("PRIVATE lost commit acknowledgement");} return result;
  }};
  const options = {documents, effect: e, attemptId: randomUUID(), hostTargetId: "local-desktop", async authorize(owner: StructuredDocumentStore) {
    assert.equal(owner.organizationId, undefined); assert.equal(owner.runInOwnedTransaction, undefined); return state.allowed;
  }, isCurrent: () => state.live, mayWrite: (namespace: string, key: string) => namespace === "system-deployment/deployments" &&
    key === `${scope.organizationId}/${scope.workspaceId}/deployment.fence`};
  const custody = await createHeadlessSystemOperationCustody(options), key = `${scope.organizationId}/${scope.workspaceId}/deployment.fence`,
    value = {organizationId: scope.organizationId, workspaceId: scope.workspaceId, deploymentId: "deployment.fence", status: "installed"};
  const run = () => custody.effect("database.open", async () => {
    await base.documents.readDocument("qualification/outside-transaction", "probe"); state.effects++; return "opened";
  });
  return {base, state, options, custody, key, value, run};
}

for (const storage of ["Core", "SQLite"] as const) {
  test(`${storage} metadata retries cannot repeat a runtime effect and callback views expire`, async t => {
    const f = await fixture(t, storage); f.state.retry = true;
    await f.custody.metadata.writeDocument("system-deployment/deployments", f.key, f.value, {expectedRevision: 0});
    f.state.retry = true; assert.equal(await f.run(), "opened"); assert.equal(f.state.effects, 1);
    let retained: StructuredDocumentStore | undefined;
    await f.custody.metadata.runInTransaction(async view => {retained = view; assert.equal((await view.readDocument("system-deployment/deployments", f.key))?.revision, 1);});
    await assert.rejects(retained!.writeDocument("system-deployment/deployments", f.key, f.value));
    await assert.rejects(f.custody.metadata.deleteDocument("system-deployment/deployments", f.key));
  });
  test(`${storage} changed original metadata closes custody before any new effect`, async t => {
    const f = await fixture(t, storage);
    await f.custody.metadata.writeDocument("system-deployment/deployments", f.key, f.value, {expectedRevision: 0});
    await f.base.scoped.writeDocument("system-deployment/deployments", f.key, {...f.value, status: "foreign-change"}, {expectedRevision: 1});
    await assert.rejects(f.run()); assert.equal(f.state.effects, 0);
    await assert.rejects(f.custody.metadata.readDocument("system-deployment/deployments", f.key));
  });
  test(`${storage} repeated artifact checks use bounded aggregates rather than a small per-call ceiling`, async t => {
    const f = await fixture(t, storage); let reads = 0;
    for (let index = 0; index < 40; index++) assert.equal(await f.custody.effect("artifacts.readVerified", async () => ++reads), index + 1);
    assert.equal(reads, 40);
  });
  test(`${storage} a committed write with a lost acknowledgement is not adopted or repeated`, async t => {
    const f = await fixture(t, storage); f.state.lose = true;
    await assert.rejects(f.custody.metadata.writeDocument("system-deployment/deployments", f.key, f.value, {expectedRevision: 0}));
    assert.equal((await f.base.scoped.readDocument("system-deployment/deployments", f.key))?.revision, 1);
    await assert.rejects(f.run()); assert.equal(f.state.effects, 0);
  });
  test(`${storage} an unfinished logical-host lease denies a different app start without clearing history`, async t => {
    const f = await fixture(t, storage), next = {...f.options, attemptId: randomUUID(), effect: {...f.options.effect,
      target: {...f.options.effect.target, hostIncarnationId: randomUUID() as never}}};
    await assert.rejects(createHeadlessSystemOperationCustody(next)); assert.equal(f.state.effects, 0);
    const rows = await f.base.scoped.listDocuments("headless/system-operations/logical-host-workspaces");
    assert.equal(rows.length, 1); assert.equal((rows[0].value as {attemptId: string}).attemptId, f.options.attemptId);
  });
  test(`${storage} a completed lease label without immutable result proof cannot admit another operation`, async t => {
    const f = await fixture(t, storage), rows = await f.base.scoped.listDocuments<Record<string, unknown>>("headless/system-operations/logical-host-workspaces");
    assert.equal(rows.length, 1);
    await f.base.scoped.writeDocument(rows[0].namespace, rows[0].key, {...rows[0].value, phase: "completed"}, {expectedRevision: rows[0].revision});
    await assert.rejects(createHeadlessSystemOperationCustody({...f.options, attemptId: randomUUID()})); assert.equal(f.state.effects, 0);
  });
}
