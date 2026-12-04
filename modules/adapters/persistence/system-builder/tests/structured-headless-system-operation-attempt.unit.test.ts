import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test, {type TestContext} from "node:test";
import {buildAttemptFixture} from "./headless-system-build-attempt.fixture";
import {normalizeSystemReleaseId, normalizeSystemBuildDigest} from "../../../../contracts/system-build";
import {normalizeSystemBuilderSystemId, normalizeSystemBuilderRevisionId} from "../../../../contracts/system-builder";
import {HEADLESS_CONTRACT_VERSION, headlessPreparedSystemOperationForPlan, readHeadlessSystemOperationReference,
  type HeadlessSystemOperationDraft} from "../../../../contracts/headless";
import {createStructuredHeadlessSystemOperationAttemptStore, inspectStructuredHeadlessSystemOperationAttempt, type HeadlessSystemOperationEffect, type HeadlessSystemOperationWitness} from "../createStructuredHeadlessSystemOperationAttemptStore";
import {HEADLESS_RECEIPT_TTL_MS, HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE} from "../createStructuredHeadlessOperationStore";
import type {StructuredDocumentStore} from "../../shared";
async function fixture(t: TestContext, storage: "Core" | "SQLite") {
  const base = await buildAttemptFixture(t, storage), host = base.effect.target.hostIncarnationId,
    workspaceId = base.effect.target.scope.workspaceId, releaseId = normalizeSystemReleaseId("release.operation-journal"),
    hash = normalizeSystemBuildDigest("sha256:" + "a".repeat(64));
function request(): HeadlessSystemOperationDraft {
  return {version: HEADLESS_CONTRACT_VERSION, operation: "systems.invoke-lifecycle", input: {hostIncarnationId: host, workspaceId, releaseId,
    action: "install", expectedRevision: "not-installed", idempotencyKey: "d2e1d7ee-11be-4744-9bed-b31cc020cab0",
    lifecycle: {workspaceId, releaseId, systemId: normalizeSystemBuilderSystemId("system.operation-plan"), revisionId: normalizeSystemBuilderRevisionId("revision.1"),
      effects: "none", executionReadiness: "not-checked", operationalAuthority: "not-granted", state: "not-installed", revision: "not-installed", eligibleActions: ["install"], health: "stopped"},
    lockDigest: hash, releaseDigest: hash, hostPolicyDigest: "b".repeat(64), operationPolicyDigest: "c".repeat(64),
    preparationDigest: "d".repeat(64), operationContextDigest: "e".repeat(64), selectedRunDigest: null, relatedRelease: null, resources: [],
    limits: {maximumRunSeconds: 300, maximumMemoryMiB: 512, maximumOutputBytes: 1024, maximumConcurrentRuns: 1}}};
}function result(original = request()) {
  const t = original.input;
  return {workspaceId: t.workspaceId, releaseId: t.releaseId, action: t.action, operationContextDigest: t.operationContextDigest,
    observation: "at-operation-completion" as const, lifecycle: {...t.lifecycle, state: "active-stopped" as const,
      revision: "deployment:0:session:none", eligibleActions: ["start", "deactivate", "uninstall"] as const, health: "ready" as const}, windowAuthority: "not-granted" as const};
}

  const e: HeadlessSystemOperationEffect = {...base.effect, request: request()}, scope = e.target.scope,
    proofs = new Map<string, HeadlessSystemOperationWitness>(), state = {live: true, allowed: true, source: true, time: 1000, prepares: 0, proofs: 0, policies: 0,
      beforePolicy: undefined as (() => void | Promise<void>) | undefined,
      retained: undefined as (() => boolean) | undefined, beforeProof: undefined as (() => void | Promise<void>) | undefined};
  const options = {documents: base.documents,
    async authorize(owner: StructuredDocumentStore, actual: HeadlessSystemOperationEffect) {
      assert.equal(this, options); assert.equal(owner.organizationId, undefined); assert.equal(owner.runInOwnedTransaction, undefined);
      assert.equal(actual.target.scope.organizationId, scope.organizationId); assert.equal(actual.target.scope.workspaceId, scope.workspaceId);
      state.policies++; await state.beforePolicy?.(); return state.allowed;
    }, async prepare(owner: StructuredDocumentStore, actual: HeadlessSystemOperationEffect, current: () => boolean) {
      assert.equal(this, options); assert.equal(owner.runInOwnedTransaction, undefined); state.retained = current; state.prepares++;
      assert.equal(current(), true); return state.source ? headlessPreparedSystemOperationForPlan(actual.request) : undefined;
    }, async readOriginalResult(owner: StructuredDocumentStore, actual: HeadlessSystemOperationEffect, id: string, current: () => boolean) {
      assert.equal(this, options); assert.equal(owner.organizationId, undefined); assert.equal(owner.runInOwnedTransaction, undefined);
      assert.deepEqual(actual, e); state.retained = current; state.proofs++; await state.beforeProof?.(); return proofs.get(id);
    }, now() {assert.equal(this, options); return state.time;}};
  const store = createStructuredHeadlessSystemOperationAttemptStore(options), current = () => state.live;
  const prove = (id: string) => {const witness = {reference: readHeadlessSystemOperationReference(result(), e.request), recordDigest: "f".repeat(64)}; proofs.set(id, witness); return witness;};
  const next = (): HeadlessSystemOperationEffect => ({...e, target: {...e.target, fingerprint: randomUUID().replaceAll("-", "").padEnd(64, "a")},
    request: {...e.request, input: {...e.request.input, idempotencyKey: randomUUID()}}});
  const rows = () => base.scoped.listDocuments("headless/system-operations/attempts");
  return {base, e, options, state, store, current, prove, proofs, next, rows, begin: (value = e) => store.begin(value, current)};
}
for (const storage of ["Core", "SQLite"] as const) {
  test(`${storage} private attempt inspection observes exact acceptance and expiry without issuing`, async t => {
    const f = await fixture(t, storage), inspect = () => f.base.documents.runInOwnedTransaction!(owner =>
      inspectStructuredHeadlessSystemOperationAttempt(owner.forOrganization(f.e.target.scope.organizationId), f.e, f.state.time), () => {});
    assert.deepEqual(await inspect(), {kind: "none"});
    const reserved = await f.begin(); assert.equal(reserved.kind, "new"); if (reserved.kind !== "new") return;
    assert.deepEqual(await inspect(), {kind: "unconfirmed"}); const issued = await reserved.issue(); assert.ok(issued);
    const proof = f.prove(issued.attemptId); assert.ok(await issued.record(proof));
    const accepted = await inspect(); assert.equal(accepted.kind, "accepted");
    if (accepted.kind === "accepted") {assert.equal(accepted.attemptId, issued.attemptId); assert.deepEqual(accepted.witness, proof);}
    await assert.rejects(inspectStructuredHeadlessSystemOperationAttempt(f.base.documents, f.e, f.state.time));
    f.state.time += HEADLESS_RECEIPT_TTL_MS; assert.deepEqual(await inspect(), {kind: "expired"});
    assert.equal((await f.rows()).length, 1);
  });
  test(`${storage} records one causal result and replays historical completion without reissuing`, async t => {
    const f = await fixture(t, storage), reserved = await f.begin(); assert.equal(reserved.kind, "new"); if (reserved.kind !== "new") return;
    assert.equal(f.state.retained!(), false); const issued = await reserved.issue(); assert.ok(issued); assert.equal(issued.isCurrent(), true);
    assert.equal(await reserved.issue(), undefined); assert.equal(await reserved.cancelBeforeIssue(), false);
    const original = f.prove(issued.attemptId); assert.deepEqual(await issued.record(original), original.reference); assert.equal(issued.isCurrent(), false);
    assert.equal(f.state.retained!(), false); assert.equal(await issued.record(original), undefined);
    f.state.source = false; const before = f.state.prepares;
    assert.deepEqual(await f.begin(), {kind: "replayed", reference: original.reference}); assert.equal(f.state.prepares, before);
    assert.deepEqual(await createStructuredHeadlessSystemOperationAttemptStore(f.options).begin(f.e, f.current), {kind: "replayed", reference: original.reference});
    f.proofs.set(issued.attemptId, {...original, recordDigest: "e".repeat(64)}); assert.notEqual((await f.begin()).kind, "replayed");
    assert.equal((await f.rows()).length, 1); f.state.allowed = false; assert.notEqual((await f.begin()).kind, "replayed");
  });
  test(`${storage} concurrent and competing operations issue one continuation without disclosing another owner`, async t => {
    const f = await fixture(t, storage), results = await Promise.all([f.begin(), f.begin()]);
    assert.equal(results.filter(x => x.kind === "new").length, 1); assert.equal(results.filter(x => x.kind === "unconfirmed").length, 1);
    const selected = results.find(x => x.kind === "new"); assert.ok(selected?.kind === "new");
    assert.deepEqual(await f.begin(f.next()), {kind: "busy"});
    const foreign = {...f.e, target: {...f.e.target, scope: {...f.e.target.scope, principalId: "foreign"}}};
    assert.deepEqual(await f.begin(foreign), {kind: "unconfirmed"}); assert.equal(f.state.proofs, 0);
    const issues = await Promise.all([selected.issue(), selected.issue()]); assert.equal(issues.filter(Boolean).length, 1);
    assert.deepEqual(await createStructuredHeadlessSystemOperationAttemptStore(f.options).begin(f.e, f.current), {kind: "unconfirmed"});
    assert.deepEqual(await f.begin(f.next()), {kind: "busy"}); assert.equal((await f.rows()).length, 1);
  });
  test(`${storage} only the original unissued continuation can cancel and release its lease`, async t => {
    const f = await fixture(t, storage), reserved = await f.begin(); assert.ok(reserved.kind === "new");
    const restarted = await createStructuredHeadlessSystemOperationAttemptStore(f.options).begin(f.e, f.current);
    assert.deepEqual(restarted, {kind: "unconfirmed"}); assert.equal("cancelBeforeIssue" in restarted, false);
    assert.equal(await reserved.cancelBeforeIssue(), true); assert.equal(await reserved.cancelBeforeIssue(), false); assert.equal(await reserved.issue(), undefined);
    assert.deepEqual(await f.begin(), {kind: "not-started"}); const fresh = await f.begin(f.next()); assert.ok(fresh.kind === "new");
    assert.equal(await fresh.cancelBeforeIssue(), true); assert.equal((await f.rows()).length, 2);
  });
  test(`${storage} missing causal proof and a forged result stay unconfirmed across restart`, async t => {
    const f = await fixture(t, storage), reserved = await f.begin(); assert.ok(reserved.kind === "new"); const issued = await reserved.issue(); assert.ok(issued);
    const proof = f.prove(issued.attemptId); assert.equal(await issued.record({...proof, recordDigest: "e".repeat(64)}), undefined);
    assert.equal(issued.isCurrent(), false); assert.equal(await issued.record(proof), undefined);
    assert.deepEqual(await f.begin(), {kind: "unconfirmed"}); assert.equal((await f.rows()).length, 1);
    const saved = (await f.rows())[0].value as {phase: string; result?: unknown}; assert.equal(saved.phase, "issued"); assert.equal("result" in saved, false);
    const other = await fixture(t, storage), second = await other.begin(); assert.ok(second.kind === "new"); const newIssue = await second.issue(); assert.ok(newIssue);
    const lookalike = other.prove(newIssue.attemptId); other.proofs.clear(); assert.equal(await newIssue.record(lookalike), undefined);
    assert.deepEqual(await other.begin(), {kind: "unconfirmed"});
  });
  test(`${storage} a withdrawn final reservation check rolls back attempts, indexes, lease and count`, async t => {
    const f = await fixture(t, storage); f.state.beforePolicy = () => {if (f.state.policies === 4) f.state.allowed = false;};
    assert.deepEqual(await f.begin(), {kind: "unconfirmed"});
    for (const collection of ["attempts", "plans", "host-workspaces", "counts"])
      assert.equal((await f.base.scoped.listDocuments("headless/system-operations/" + collection)).length, 0, collection);
    f.state.allowed = true; f.state.beforePolicy = undefined; const fresh = await f.begin(); assert.ok(fresh.kind === "new");
    assert.equal(await fresh.cancelBeforeIssue(), true);
  });
  test(`${storage} corrupted causal indexes cannot supply a continuation`, async t => {
    const f = await fixture(t, storage), first = await f.begin(); assert.ok(first.kind === "new");
    await f.base.documents.runInOwnedTransaction!(async owner => {
      const p = owner.forOrganization(f.e.target.scope.organizationId), rows = await p.listDocuments("headless/system-operations/plans"); assert.equal(rows.length, 1);
      await p.writeDocument("headless/system-operations/plans", rows[0].key, {...rows[0].value as object, ownerDigest: "f".repeat(64)}, {expectedRevision: rows[0].revision});
    }, () => {});
    assert.equal(await first.issue(), undefined); assert.deepEqual(await f.begin(), {kind: "unconfirmed"}); assert.equal((await f.rows()).length, 1);
  });
  test(`${storage} source changes before issue and withdrawal during proof cannot commit an effect`, async t => {
    const f = await fixture(t, storage), first = await f.begin(); assert.ok(first.kind === "new"); f.state.source = false;
    assert.equal(await first.issue(), undefined); assert.deepEqual(await f.begin(), {kind: "unconfirmed"});
    assert.equal(await first.issue(), undefined, "A failed issue must never be revived.");
    assert.equal(await first.cancelBeforeIssue(), true, "The same live unissued handle can prove safe cancellation.");
    assert.deepEqual(await f.begin(), {kind: "not-started"});
    f.state.source = true; const fresh = await f.begin(f.next()); assert.ok(fresh.kind === "new"); assert.equal(await fresh.cancelBeforeIssue(), true);
    const other = await fixture(t, storage), reserved = await other.begin(); assert.ok(reserved.kind === "new"); const issued = await reserved.issue(); assert.ok(issued);
    const proof = other.prove(issued.attemptId); other.state.beforeProof = () => {other.state.live = false;};
    assert.equal(await issued.record(proof), undefined); assert.equal(issued.isCurrent(), false);
    assert.equal(((await other.rows())[0].value as {phase: string}).phase, "issued"); assert.equal(other.state.retained!(), false);
  });
  test(`${storage} a lost response after committed issue cannot permit cancellation or another issue`, async t => {
    const f = await fixture(t, storage), original = f.options.documents; let transactions = 0;
    f.options.documents = {...original, async runInOwnedTransaction<T>(work: (owner: StructuredDocumentStore) => Promise<T>, beforeCommit: () => void): Promise<T> {
      const value = await original.runInOwnedTransaction!(work, beforeCommit);
      if (++transactions === 2) throw Error("Synthetic lost issue response after durable commit."); return value;
    }};
    const journal = createStructuredHeadlessSystemOperationAttemptStore(f.options), first = await journal.begin(f.e, f.current); assert.ok(first.kind === "new");
    assert.equal(await first.issue(), undefined); assert.equal(await first.issue(), undefined); assert.equal(await first.cancelBeforeIssue(), false);
    assert.deepEqual(await journal.begin(f.e, f.current), {kind: "unconfirmed"}); assert.equal(((await f.rows())[0].value as {phase: string}).phase, "issued");
    assert.deepEqual(await journal.begin(f.next(), f.current), {kind: "busy"});
  });
  test(`${storage} time reversal, expiry and altered requests never produce an adopted continuation`, async t => {
    const f = await fixture(t, storage), reserved = await f.begin(); assert.ok(reserved.kind === "new"); f.state.time--;
    assert.equal(await reserved.issue(), undefined); f.state.time = 1000 + HEADLESS_RECEIPT_TTL_MS;
    assert.deepEqual(await f.begin(), {kind: "unconfirmed"});
    assert.deepEqual(await f.begin({...f.e, approvalRevision: f.e.approvalRevision + 1}), {kind: "unconfirmed"});
    assert.equal((await f.rows()).length, 1);
  });
}
test("malformed/active configuration and effect bodies cannot invoke getters or save records", async t => {
  const f = await fixture(t, "Core"); let traps = 0;
  const active = Object.defineProperty({...f.e}, "request", {enumerable: true, get() {traps++; throw Error("PRIVATE");}});
  assert.deepEqual(await f.store.begin(active, f.current), {kind: "unconfirmed"}); assert.equal((await f.rows()).length, 0);
  assert.deepEqual(await f.store.begin(new Proxy(f.e, {ownKeys() {traps++; throw Error("PRIVATE");}}), f.current), {kind: "unconfirmed"});
  assert.throws(() => createStructuredHeadlessSystemOperationAttemptStore(Object.defineProperty({...f.options}, "prepare", {get() {traps++; throw Error("PRIVATE");}})));
  assert.throws(() => createStructuredHeadlessSystemOperationAttemptStore({...f.options, documents: f.base.scoped})); assert.equal(traps, 0);
});
test("original bounded receipt capacity denies new reservations without deleting history", async t => {
  const f = await fixture(t, "Core"), reserved = await f.begin(); assert.ok(reserved.kind === "new"); assert.equal(await reserved.cancelBeforeIssue(), true);
  await f.base.documents.runInOwnedTransaction!(async owner => {
    const p = owner.forOrganization(f.e.target.scope.organizationId), rows = await p.listDocuments("headless/system-operations/counts"); assert.equal(rows.length, 1);
    for (let revision = rows[0].revision; revision < HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE; revision++)
      await p.writeDocument("headless/system-operations/counts", rows[0].key, {used: revision + 1}, {expectedRevision: revision});
  }, () => {});
  assert.deepEqual(await f.begin(f.next()), {kind: "capacity"}); assert.equal((await f.rows()).length, 1);
});
