import assert from "node:assert/strict";
import test from "node:test";
import {systemBuildReviewFixture} from "../../../../adapters/persistence/system-builder/tests/headless-system-build-review.fixture";
import {composeApprovedSystemBuildExecution} from "../headlessApprovedSystemBuildExecution";
import {canonicalizeSystemBuildValue} from "../../../../application/services/system-build";
import {createStructuredHeadlessSystemBuildAttemptStore, inspectStructuredHeadlessSystemBuildAttempt} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessSystemBuildAttemptStore";
import {HeadlessBuildPlanReviewUseCase} from "../../../../application/use-cases/system-builder/headless-build-plan-review.use-case";
import {CancelSystemBuildUseCase} from "../../../../application/use-cases/system-build";
import type {StructuredDocumentStore} from "../../../../adapters/persistence/shared";

async function inspectOriginal(f: Awaited<ReturnType<typeof systemBuildReviewFixture>>, effect: unknown) {
  return f.platform.runInOwnedTransaction!(owned => inspectStructuredHeadlessSystemBuildAttempt(owned.forOrganization(f.scope.organizationId), effect), () => {});
}

for (const kind of ["Desktop", "Managed"] as const) for (const storage of ["Core", "SQLite"] as const)
test(`${kind}/${storage} original scoped approval starts one original Form build and replays its immutable result`, async t => {
  const f = await systemBuildReviewFixture(t, kind, storage); let factories = 0;
  const owner = composeApprovedSystemBuildExecution({documents: f.platform, rootDirectory: f.base.rootDirectory,
    authorize: f.authorize, prepare: f.original.prepare, now: () => f.state.now,
    async getBuild() {factories++; return f.build;}});
  try {
    const query = await f.approveBuild(), {isCurrent: _current, ...input} = query;
    const started = await owner.runApproved(input, f.current); assert.equal(started.kind, "started", JSON.stringify(started));
    if (!("reference" in started)) return;
    await owner.waitForIdle();
    const built = await f.repository.readBuild(f.scope.workspaceId, started.reference.buildId as never); assert.ok(built);
    assert.equal(built.status, "succeeded", JSON.stringify(built.diagnostics)); assert.equal(built.systemRevisionId, f.saved.revisionId);
    assert.equal(built.requestedBy, f.scope.principalId); assert.equal(built.lock?.deploymentProfile, f.profile.deploymentProfile);
    assert.ok(built.outputArtifacts.length > 0 && built.evidenceArtifacts.length === 2);
    assert.equal(f.build.hasher.digest(canonicalizeSystemBuildValue(built.lock)), built.lockDigest);
    for (const artifact of [...built.outputArtifacts, ...built.evidenceArtifacts]) assert.ok((await f.artifacts.readVerified<Uint8Array>(f.scope.workspaceId, artifact)).byteLength);
    const writes = f.state.writes, resolves = f.state.resolves;
    assert.deepEqual(await owner.runApproved(input, f.current), {kind: "replayed", reference: started.reference});
    assert.equal(factories, 1); assert.equal(f.state.writes, writes); assert.equal(f.state.resolves, resolves);
  } finally {f.release(); owner.closeAdmission(); await owner.waitForIdle(); await f.cleanup();}
});

test("captures original policy, preparation, factory and clock receivers before callbacks are replaced", async t => {
  const f = await systemBuildReviewFixture(t, "Desktop", "Core"), calls = {policy: 0, prepare: 0, factory: 0, clock: 0};
  const configured = {documents: f.platform, rootDirectory: f.base.rootDirectory,
    async authorize(...args: Parameters<typeof f.authorize>) {assert.equal(this, configured); calls.policy++; return f.authorize(...args);},
    async prepare(...args: Parameters<typeof f.original.prepare>) {assert.equal(this, configured); calls.prepare++; return f.original.prepare(...args);},
    async getBuild() {assert.equal(this, configured); calls.factory++; return f.build;},
    now() {assert.equal(this, configured); calls.clock++; return f.state.now;}};
  const owner = composeApprovedSystemBuildExecution(configured);
  const changed = () => {assert.fail("Captured callbacks cannot be substituted.");};
  for (const key of ["authorize", "prepare", "getBuild", "now"]) Reflect.set(configured, key, changed);
  try {
    const {isCurrent: _current, ...input} = await f.approveBuild();
    const started = await owner.runApproved(input, f.current); assert.equal(started.kind, "started", JSON.stringify(started));
    await owner.waitForIdle(); assert.ok(calls.policy > 0 && calls.prepare > 0 && calls.clock > 0); assert.equal(calls.factory, 1);
    assert.ok("reference" in started);
    assert.deepEqual(await owner.runApproved(input, f.current), {kind: "replayed", reference: started.reference});
    assert.equal(calls.factory, 1);
  } finally {f.release(); owner.closeAdmission(); await owner.waitForIdle(); await f.cleanup();}
});

test("unapproved, malformed, expired and withdrawn requests stop before resolving build ports", async t => {
  const f = await systemBuildReviewFixture(t, "Desktop", "Core"); let factories = 0, traps = 0;
  const owner = composeApprovedSystemBuildExecution({documents: f.platform, rootDirectory: f.base.rootDirectory, authorize: f.authorize,
    prepare: f.original.prepare, now: () => f.state.now, async getBuild() {factories++; return f.build;}});
  try {
    assert.ok((await f.reviews.propose({...f.query, proposal: f.proposal})).ok);
    assert.deepEqual(await owner.runApproved({target: f.target, approvalRevision: 1, step: 1}, f.current), {kind: "denied"});
    const {isCurrent: _current, ...input} = await f.approveBuild();
    for (const query of [{...input, approvalRevision: 3}, {...input, step: 2}, {...input, request: f.effect.request},
      {...input, target: {...input.target, scope: {...input.target.scope, principalId: "principal.foreign"}}},
      {...input, target: {...input.target, scope: {...input.target.scope, registeredClientId: "a46fb200-f419-45bd-b928-8a4fafab2c55"}}},
      Object.defineProperty({}, "target", {enumerable: true, get() {traps++; return input.target;}}),
      new Proxy(input, {ownKeys() {traps++; return [];}})])
      assert.deepEqual(await owner.runApproved(query, f.current), {kind: "denied"});
    assert.deepEqual(await owner.runApproved(input, (() => Promise.reject(Error("PRIVATE"))) as unknown as () => boolean), {kind: "denied"});
    f.state.allowed = false; assert.deepEqual(await owner.runApproved(input, f.current), {kind: "denied"}); f.state.allowed = true;
    f.state.current = false; assert.deepEqual(await owner.runApproved(input, f.current), {kind: "denied"}); f.state.current = true;
    f.state.now = 1_000_000; assert.deepEqual(await owner.runApproved(input, f.current), {kind: "denied"});
    assert.equal(factories, 0); assert.equal(traps, 0); assert.equal(f.state.writes, 0); assert.equal(f.state.resolves, 0);
  } finally {owner.closeAdmission(); await owner.waitForIdle(); await f.cleanup();}
});

test("actual profile, partition and active configuration mismatches create no original attempt", async t => {
  const f = await systemBuildReviewFixture(t, "Desktop", "Core"); let mode = "profile", traps = 0;
  const owner = composeApprovedSystemBuildExecution({documents: f.platform, rootDirectory: f.base.rootDirectory, authorize: f.authorize,
    prepare: f.original.prepare, now: () => f.state.now, async getBuild() {
      return mode === "profile" ? {...f.build, guidedProfile: {...f.profile, label: "Other profile"}}
        : mode === "partition" ? {...f.build, documents: f.platform.forOrganization("organization.foreign" as never)}
        : Object.defineProperty({...f.build}, "guidedProfile", {enumerable: true, get() {traps++; throw Error("PRIVATE");}});
    }});
  try {
    const {isCurrent: _current, ...input} = await f.approveBuild();
    for (mode of ["profile", "partition", "active"]) {
      assert.deepEqual(await owner.runApproved(input, f.current), {kind: "denied"});
      assert.deepEqual(await inspectOriginal(f, {...input, request: f.effect.request}), {kind: "none"});
    }
    assert.equal(traps, 0); assert.equal(f.state.writes, 0); assert.equal(f.state.resolves, 0);
  } finally {owner.closeAdmission(); await owner.waitForIdle(); await f.cleanup();}
});

test("a real approval withdrawal between selection and dispatch denies the original queue", async t => {
  const f = await systemBuildReviewFixture(t, "Desktop", "Core");
  const owner = composeApprovedSystemBuildExecution({documents: f.platform, rootDirectory: f.base.rootDirectory, authorize: f.authorize,
    prepare: f.original.prepare, now: () => f.state.now, async getBuild() {
      const revoked = await new HeadlessBuildPlanReviewUseCase(f.reviews, () => f.state.now).decide({fingerprint: f.target.fingerprint,
        expectedRevision: 2, decision: {kind: "revoke"}}, f.host, f.effect.target.scope,
        {organizationId: f.scope.organizationId, principalId: f.scope.principalId, channel: "app-popup", isCurrent: f.current, canDecide: async () => true});
      assert.ok(revoked.ok); return f.build;
    }});
  try {
    const {isCurrent: _current, ...input} = await f.approveBuild();
    assert.deepEqual(await owner.runApproved(input, f.current), {kind: "denied"});
    assert.deepEqual(await inspectOriginal(f, {...input, request: f.effect.request}), {kind: "none"});
    assert.equal(f.state.writes, 0); assert.equal(f.state.resolves, 0);
  } finally {owner.closeAdmission(); await owner.waitForIdle(); await f.cleanup();}
});

test("old uncertain issues are not adopted and definite non-starts do not retry", async t => {
  for (const outcome of ["uncertain", "not-started"] as const) {
    const f = await systemBuildReviewFixture(t, "Desktop", "Core"); let factories = 0;
    const owner = composeApprovedSystemBuildExecution({documents: f.platform, rootDirectory: f.base.rootDirectory, authorize: f.authorize,
      prepare: f.original.prepare, now: () => f.state.now, async getBuild() {factories++; return f.build;}});
    try {
      const {isCurrent: _current, ...input} = await f.approveBuild(), effect = {...input, request: f.effect.request};
      if (outcome === "uncertain") {
        const original = createStructuredHeadlessSystemBuildAttemptStore({documents: f.platform, now: () => f.state.now,
          authorize: (owned, actual) => f.authorize(owned, actual.target, actual.request), prepare: (owned, actual, current) => f.original.prepare(owned, actual.request, actual.target.scope, current)});
        const issued = await original.begin(effect, f.current); assert.equal(issued.kind, "new");
        if (!("buildId" in issued)) return;
        const result = await owner.runApproved(input, f.current); assert.deepEqual(result, {kind: "unconfirmed", reference: {workspaceId: f.scope.workspaceId, buildId: issued.buildId}});
        assert.equal(factories, 0);
      } else {
        f.state.rejectActual = true; assert.deepEqual(await owner.runApproved(input, f.current), {kind: "not-started"});
        f.state.rejectActual = false; assert.deepEqual(await owner.runApproved(input, f.current), {kind: "not-started"}); assert.equal(factories, 1);
      }
      assert.equal(f.state.writes, 0);
    } finally {f.release(); owner.closeAdmission(); await owner.waitForIdle(); await f.cleanup();}
  }
});

test("accepted jobs drain after caller withdrawal and preserve original explicit Cancel", {timeout: 60_000}, async t => {
  for (const cancel of [false, true]) {
    const f = await systemBuildReviewFixture(t, "Desktop", "Core"); f.state.pauseArtifacts = true;
    const owner = composeApprovedSystemBuildExecution({documents: f.platform, rootDirectory: f.base.rootDirectory, authorize: f.authorize,
      prepare: f.original.prepare, now: () => f.state.now, getBuild: async () => f.build});
    try {
      const {isCurrent: _current, ...input} = await f.approveBuild(), started = await owner.runApproved(input, f.current);
      assert.equal(started.kind, "started"); if (!("reference" in started)) return;
      await f.artifactReached; f.state.current = false; owner.closeAdmission();
      let settled = false; const drain = owner.waitForIdle().then(() => {settled = true;});
      await new Promise<void>(resolve => setImmediate(resolve)); assert.equal(settled, false);
      assert.deepEqual(await owner.runApproved(input, () => true), {kind: "denied"});
      if (cancel) assert.ok((await new CancelSystemBuildUseCase(f.repository).execute({workspaceId: f.scope.workspaceId, buildId: started.reference.buildId as never,
        actorId: f.scope.principalId})).ok);
      f.release(); await drain;
      const built = await f.repository.readBuild(f.scope.workspaceId, started.reference.buildId as never); assert.ok(built);
      assert.equal(built.status, cancel ? "cancelled" : "succeeded"); assert.equal(built.cancellationRequested, cancel);
    } finally {f.release(); owner.closeAdmission(); await owner.waitForIdle(); await f.cleanup();}
  }
});

test("observed approval expiry vetoes the actual queued commit, retaining definite no-start history", async t => {
  const f = await systemBuildReviewFixture(t, "Desktop", "Core"); let queuedId: string | undefined, expiresAt = 0;
  const documents: StructuredDocumentStore = {...f.platform, async runInOwnedTransaction(visit, beforeCommit) {
    let queue = false;
    return f.platform.runInOwnedTransaction!(async owned => {
      const value = await visit(owned);
      if (value && typeof value === "object" && "status" in value && value.status === "queued" && "buildId" in value && typeof value.buildId === "string") {
        queue = true; queuedId = value.buildId;
      }
      return value;
    }, () => {if (queue) f.state.now = expiresAt; beforeCommit();});
  }};
  const owner = composeApprovedSystemBuildExecution({documents, rootDirectory: f.base.rootDirectory, authorize: f.authorize,
    prepare: f.original.prepare, now: () => f.state.now, getBuild: async () => f.build});
  try {
    const {isCurrent: _current, ...input} = await f.approveBuild(), selected = await f.reviews.read(f.query); assert.ok(selected.ok);
    expiresAt = selected.snapshot.state.expiresAt;
    assert.deepEqual(await owner.runApproved(input, f.current), {kind: "denied"}); await owner.waitForIdle();
    assert.ok(queuedId); assert.equal(await f.repository.readBuild(f.scope.workspaceId, queuedId as never), undefined);
    assert.equal(f.state.writes, 0);
    const state = await inspectOriginal(f, {...input, request: f.effect.request}); assert.equal(state.kind, "not-started");
  } finally {f.release(); owner.closeAdmission(); await owner.waitForIdle(); await f.cleanup();}
});

test("concurrent calls accept only one original build and return its same causal reference", async t => {
  const f = await systemBuildReviewFixture(t, "Desktop", "SQLite");
  const owner = composeApprovedSystemBuildExecution({documents: f.platform, rootDirectory: f.base.rootDirectory, authorize: f.authorize,
    prepare: f.original.prepare, now: () => f.state.now, getBuild: async () => f.build});
  try {
    const {isCurrent: _current, ...input} = await f.approveBuild();
    const results = await Promise.all([owner.runApproved(input, f.current), owner.runApproved(input, f.current)]);
    assert.equal(results.filter(result => result.kind === "started").length, 1, JSON.stringify(results)); await owner.waitForIdle();
    const references = results.flatMap(result => "reference" in result ? [result.reference] : []);
    assert.ok(references.length > 0); assert.ok(references.every(ref => ref.buildId === references[0].buildId));
    assert.deepEqual(await owner.runApproved(input, f.current), {kind: "replayed", reference: references[0]});
    const built = await f.repository.readBuild(f.scope.workspaceId, references[0].buildId as never); assert.equal(built?.status, "succeeded");
  } finally {f.release(); owner.closeAdmission(); await owner.waitForIdle(); await f.cleanup();}
});
