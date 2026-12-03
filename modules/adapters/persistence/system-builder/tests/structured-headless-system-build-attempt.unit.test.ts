import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {buildAttemptFixture} from "./headless-system-build-attempt.fixture";
import {createStructuredHeadlessSystemBuildAttemptStore, inspectStructuredHeadlessSystemBuildAttempt} from "../createStructuredHeadlessSystemBuildAttemptStore";
import {HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE} from "../createStructuredHeadlessOperationStore";
import {CancelSystemBuildUseCase} from "../../../../application/use-cases/system-build";

for (const storage of ["Core", "SQLite"] as const) {
  test(`${storage} original causal inspection is read-only and exposes no new attempt continuation`, async t => {
    const f = await buildAttemptFixture(t, storage);
    const inspect = (effect = f.effect) => f.documents.runInOwnedTransaction!(owned => {
      const partition = owned.forOrganization(f.effect.target.scope.organizationId);
      return inspectStructuredHeadlessSystemBuildAttempt({...partition,
        writeDocument: async () => assert.fail("Inspection cannot write."), deleteDocument: async () => assert.fail("Inspection cannot delete.")}, effect);
    }, () => {});
    assert.deepEqual(await inspect(), {kind: "none"}); assert.equal((await f.scoped.listDocuments("headless/system-build/plan-attempts")).length, 0);
    const issued = await f.begin(); assert.equal(issued.kind, "new"); if (issued.kind !== "new") return;
    assert.deepEqual(await inspect(), {kind: "unconfirmed", buildId: issued.buildId});
    assert.deepEqual(await inspect(), {kind: "unconfirmed", buildId: issued.buildId});
    assert.ok(await issued.acceptQueued(f.queued(issued.buildId)));
    assert.deepEqual(await inspect(), {kind: "accepted", buildId: issued.buildId});
    await assert.rejects(inspect({...f.effect, target: {...f.effect.target, scope: {...f.effect.target.scope, principalId: "principal.foreign"}}}));
    assert.equal((await f.scoped.listDocuments("headless/system-build/plan-attempts")).length, 1);
    assert.equal((await f.repository.listBuilds(f.effect.target.scope.workspaceId)).length, 1);
  });
  test(`${storage} atomically accepts one original queued build and replays only its causal reference`, async t => {
    const f = await buildAttemptFixture(t, storage), first = await f.begin(); assert.equal(first.kind, "new"); if (first.kind !== "new") return;
    assert.equal(await f.repository.readBuild(f.effect.target.scope.workspaceId, first.buildId), undefined);
    const saved = await first.acceptQueued(f.queued(first.buildId)); assert.deepEqual(saved, f.queued(first.buildId));
    assert.equal(await first.acceptQueued(f.queued(first.buildId)), undefined);
    const prepares = f.state.prepares; f.state.source = false;
    assert.deepEqual(await f.begin(), {kind: "accepted", buildId: first.buildId}); assert.equal(f.state.prepares, prepares, "Accepted replay does not reinterpret a historical source.");
    const restarted = createStructuredHeadlessSystemBuildAttemptStore(f.options);
    assert.deepEqual(await restarted.begin({...f.effect, approvalRevision: 2}, () => true), {kind: "accepted", buildId: first.buildId});
    const cancellation = await new CancelSystemBuildUseCase(f.repository).execute({workspaceId: f.effect.target.scope.workspaceId, buildId: first.buildId, actorId: f.effect.target.scope.principalId});
    assert.ok(cancellation.ok); assert.equal(cancellation.value.status, "cancelled");
    assert.deepEqual(await f.begin(), {kind: "accepted", buildId: first.buildId}); assert.equal((await f.repository.listBuilds(f.effect.target.scope.workspaceId)).length, 1);
  });
  test(`${storage} unknown issued attempts survive restart without an adopted continuation or a second start`, async t => {
    const f = await buildAttemptFixture(t, storage), first = await f.begin(); assert.equal(first.kind, "new"); if (first.kind !== "new") return;
    assert.deepEqual(await createStructuredHeadlessSystemBuildAttemptStore(f.options).begin(f.effect, () => true), {kind: "unconfirmed", buildId: first.buildId});
    assert.deepEqual(await f.begin({...f.effect, request: {...f.effect.request, input: {...f.effect.request.input, idempotencyKey: randomUUID()}}}), {kind: "denied"});
    assert.deepEqual(await f.begin({...f.effect, approvalRevision: 2}), {kind: "denied"});
    assert.equal((await f.repository.listBuilds(f.effect.target.scope.workspaceId)).length, 0);
    const copies = await Promise.all([first.acceptQueued(f.queued(first.buildId)), first.acceptQueued(f.queued(first.buildId))]);
    assert.equal(copies.filter(Boolean).length, 1); assert.equal((await f.repository.listBuilds(f.effect.target.scope.workspaceId)).length, 1);
  });
  test(`${storage} simultaneous begins yield one continuation and never duplicate the attempt`, async t => {
    const f = await buildAttemptFixture(t, storage), outcomes = await Promise.all([f.begin(), f.begin()]);
    assert.equal(outcomes.filter(value => value.kind === "new").length, 1);
    assert.equal(outcomes.filter(value => value.kind === "unconfirmed").length, 1);
    assert.equal((await f.scoped.listDocuments("headless/system-build/plan-attempts")).length, 1);
    assert.equal((await f.repository.listBuilds(f.effect.target.scope.workspaceId)).length, 0);
  });
  test(`${storage} only a fresh owning call can record a definite no-start, without granting a retry`, async t => {
    const f = await buildAttemptFixture(t, storage), first = await f.begin(); assert.equal(first.kind, "new"); if (first.kind !== "new") return;
    // Outcome bookkeeping does not start work and remains possible after the
    // original caller loses outward authority. The row must still prove absence.
    f.state.current = false; f.state.allowed = false; assert.equal(await first.finishNoStart(), true);
    assert.equal(await first.finishNoStart(), false); assert.equal(await first.acceptQueued(f.queued(first.buildId)), undefined);
    f.state.current = true; f.state.allowed = true;
    assert.deepEqual(await f.begin(), {kind: "not-started", buildId: first.buildId});
    assert.equal((await f.repository.listBuilds(f.effect.target.scope.workspaceId)).length, 0);
    const restarted = createStructuredHeadlessSystemBuildAttemptStore(f.options);
    assert.deepEqual(await restarted.begin(f.effect, () => true), {kind: "not-started", buildId: first.buildId});
  });
  test(`${storage} accepted or independently present business records cannot become a claimed no-start`, async t => {
    const f = await buildAttemptFixture(t, storage), first = await f.begin(); assert.equal(first.kind, "new"); if (first.kind !== "new") return;
    assert.ok(await first.acceptQueued(f.queued(first.buildId))); assert.equal(await first.finishNoStart(), false);
    assert.deepEqual(await f.begin(), {kind: "accepted", buildId: first.buildId});
    const g = await buildAttemptFixture(t, storage), other = await g.begin(); assert.equal(other.kind, "new"); if (other.kind !== "new") return;
    await g.repository.createBuild(g.queued(other.buildId)); assert.equal(await other.finishNoStart(), false);
    assert.deepEqual(await g.begin(), {kind: "unconfirmed", buildId: other.buildId});
  });
  test(`${storage} lost transaction acknowledgement retains issued/accepted proof without a fresh start`, async t => {
    for (const phase of ["issue", "accept"] as const) {
      const f = await buildAttemptFixture(t, storage); let uncertain = phase === "issue";
      const wrapped = {...f.documents, async runInOwnedTransaction<T>(work: (owner: typeof f.documents) => Promise<T>, commit: () => void) {
        const value = await f.documents.runInOwnedTransaction!(work, commit);
        if (uncertain) throw Error("PRIVATE lost acknowledgement"); return value;
      }};
      const store = createStructuredHeadlessSystemBuildAttemptStore({documents: wrapped, authorize: f.options.authorize.bind(f.options),
        prepare: f.options.prepare.bind(f.options), now: f.options.now.bind(f.options)});
      const begun = await store.begin(f.effect, () => true);
      if (phase === "issue") {
        assert.deepEqual(begun, {kind: "denied"}); const recovered = await f.begin(); assert.equal(recovered.kind, "unconfirmed");
        assert.equal((await f.repository.listBuilds(f.effect.target.scope.workspaceId)).length, 0);
      } else {
        assert.equal(begun.kind, "new"); if (begun.kind !== "new") continue; uncertain = true;
        assert.equal(await begun.acceptQueued(f.queued(begun.buildId)), undefined);
        assert.deepEqual(await f.begin(), {kind: "accepted", buildId: begun.buildId});
        assert.equal((await f.repository.listBuilds(f.effect.target.scope.workspaceId)).length, 1);
      }
    }
  });
  test(`${storage} denies stale policy/source and consumes a failed one-use continuation safely`, async t => {
    for (const loss of ["allowed", "current", "source"] as const) {
      const f = await buildAttemptFixture(t, storage); f.state[loss] = false; assert.deepEqual(await f.begin(), {kind: "denied"});
      assert.equal((await f.scoped.listDocuments("headless/system-build/plan-attempts")).length, 0);
      f.state[loss] = true; const first = await f.begin(); assert.equal(first.kind, "new"); if (first.kind !== "new") continue;
      f.state[loss] = false; assert.equal(await first.acceptQueued(f.queued(first.buildId)), undefined); f.state[loss] = true;
      assert.equal(await first.acceptQueued(f.queued(first.buildId)), undefined); assert.equal((await f.repository.listBuilds(f.effect.target.scope.workspaceId)).length, 0);
      assert.deepEqual(await f.begin(), {kind: "unconfirmed", buildId: first.buildId});
    }
  });
  test(`${storage} exact owner/source/methods stay bound, and private malformed data never gains acceptance`, async t => {
    const f = await buildAttemptFixture(t, storage); let changed = false;
    f.state.onPolicy = () => {if (!changed) {changed = true; f.options.prepare = async () => assert.fail("No replacement compiler");}};
    const first = await f.begin(); assert.equal(first.kind, "new"); if (first.kind !== "new") return;
    for (const effect of [{...f.effect, target: {...f.effect.target, fingerprint: "a".repeat(64)}},
      {...f.effect, target: {...f.effect.target, scope: {...f.effect.target.scope, principalId: "principal.foreign"}}},
      {...f.effect, request: {...f.effect.request, input: {...f.effect.request.input, baseRecordRevision: 2}}}])
      assert.deepEqual(await f.begin(effect), {kind: "denied"});
    assert.equal(await first.acceptQueued({...f.queued(first.buildId), requestedBy: "principal.foreign"}), undefined);
    assert.equal((await f.repository.listBuilds(f.effect.target.scope.workspaceId)).length, 0);
    const g = await buildAttemptFixture(t, storage); g.state.transform = value => ({...value, approval: "granted"}); assert.deepEqual(await g.begin(), {kind: "denied"});
    let reads = 0; assert.deepEqual(await g.begin(new Proxy(g.effect, {ownKeys() {reads++; return [];}})), {kind: "denied"}); assert.equal(reads, 0);
  });
  test(`${storage} transaction rollback preserves no accepted build, receipt or index`, async t => {
    const f = await buildAttemptFixture(t, storage), first = await f.begin(); assert.equal(first.kind, "new"); if (first.kind !== "new") return;
    f.state.onPolicy = async owner => {
      const accepted = await owner.forOrganization(f.effect.target.scope.organizationId).listDocuments("headless/system-build/accepted-build-index");
      if (accepted.length) f.state.current = false;
    };
    assert.equal(await first.acceptQueued(f.queued(first.buildId)), undefined); f.state.current = true; f.state.onPolicy = () => {};
    assert.equal(await f.repository.readBuild(f.effect.target.scope.workspaceId, first.buildId), undefined);
    assert.equal((await f.scoped.listDocuments("headless/system-build/accepted-build-index")).length, 0);
    assert.deepEqual(await f.begin(), {kind: "unconfirmed", buildId: first.buildId});
  });
  test(`${storage} missing policy, active options and asynchronous currentness never issue an attempt`, async t => {
    const f = await buildAttemptFixture(t, storage); let effects = 0;
    assert.throws(() => createStructuredHeadlessSystemBuildAttemptStore({...f.options, authorize: undefined} as never));
    const active = Object.defineProperty({...f.options}, "prepare", {get() {effects++; throw Error("PRIVATE");}});
    assert.throws(() => createStructuredHeadlessSystemBuildAttemptStore(active)); assert.equal(effects, 0);
    for (const current of [() => Promise.resolve(true), () => Promise.reject(Error("PRIVATE")), () => false])
      assert.deepEqual(await f.store.begin(f.effect, current as () => boolean), {kind: "denied"});
    assert.equal((await f.scoped.listDocuments("headless/system-build/plan-attempts")).length, 0);
    assert.throws(() => createStructuredHeadlessSystemBuildAttemptStore({...f.options, now: "invalid"} as never));
  });
  test(`${storage} corrupt or missing point indexes and build records cannot be adopted`, async t => {
    for (const namespace of ["headless/system-build/plan-attempt-index", "headless/system-build/accepted-build-index", "system-build/builds"]) {
      const f = await buildAttemptFixture(t, storage), first = await f.begin(); assert.equal(first.kind, "new"); if (first.kind !== "new") continue;
      assert.ok(await first.acceptQueued(f.queued(first.buildId)));
      const [record] = await f.scoped.listDocuments(namespace); assert.ok(record); await f.scoped.deleteDocument(namespace, record.key, record.revision);
      assert.deepEqual(await f.begin(), {kind: "denied"}); assert.equal(f.state.prepares, 2);
    }
  });
  test(`${storage} reuses the existing per-client capacity and permits no new attempt above it`, async t => {
    const f = await buildAttemptFixture(t, storage), first = await f.begin(); assert.equal(first.kind, "new"); if (first.kind !== "new") return;
    const [count] = await f.scoped.listDocuments("headless/system-build/plan-attempt-counts"); assert.ok(count);
    // Controlled boundary fixture with the original counter revision invariant.
    const wrapped = {...f.documents, runInOwnedTransaction: async <T>(work: (owner: typeof f.documents) => Promise<T>, commit: () => void) =>
      f.documents.runInOwnedTransaction!(owner => work({...owner, forOrganization(id) {
        const scoped = owner.forOrganization(id); return {...scoped, async readDocument(namespace: string, key: string) {
          return namespace === "headless/system-build/plan-attempt-counts" ? {namespace, key, revision: HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE,
            updatedAt: "2026-12-02T00:00:00.000Z", value: {used: HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE}} as never : scoped.readDocument(namespace, key);
        }};
      }}), commit)};
    const capped = createStructuredHeadlessSystemBuildAttemptStore({documents: wrapped,
      authorize: f.options.authorize.bind(f.options), prepare: f.options.prepare.bind(f.options), now: f.options.now.bind(f.options)});
    assert.deepEqual(await capped.begin({...f.effect, target: {...f.effect.target, fingerprint: "f".repeat(64)}, request: {...f.effect.request,
      input: {...f.effect.request.input, idempotencyKey: randomUUID()}}}, () => true), {kind: "capacity"});
    assert.equal((await f.scoped.listDocuments("headless/system-build/plan-attempts")).length, 1);
  });
}
