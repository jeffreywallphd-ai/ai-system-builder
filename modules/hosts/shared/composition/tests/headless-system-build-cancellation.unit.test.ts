import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {publicSystemBuildFixture} from "./headless-system-build-public.fixture";
import {systemBuildReviewFixture} from "../../../../adapters/persistence/system-builder/tests/headless-system-build-review.fixture";
import {createStructuredOwnedSystemBuildCancellation} from "../../../../adapters/persistence/system-builder/headlessOwnedSystemBuildCancellation";
import {composeApprovedSystemBuildExecution} from "../headlessApprovedSystemBuildExecution";
import {normalizeSystemBuildId} from "../../../../contracts/system-build";
import {createStructuredHeadlessSystemBuildAttemptStore} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessSystemBuildAttemptStore";

for (const kind of ["Desktop", "Managed"] as const)
for (const storage of ["Core", "SQLite"] as const)
test(`${kind}/${storage} public Cancel controls the accepted original build after approval revocation`, async t => {
  const f = await publicSystemBuildFixture(t, kind, storage); f.state.pauseArtifacts = true;
  try {
    assert.ok((await f.submit()).ok); assert.ok((await f.decide({kind: "approve", mode: "whole-plan"}, "app-popup")).ok);
    const started = await f.run(); assert.ok(started?.result.ok);
    if (!("operation" in started.result.value) || started.result.value.operation !== "systems.request-build") throw Error("Expected build reference");
    const buildId = started.result.value.reference.buildId; await f.artifactReached;
    const input = {version: "aisb-headless-v1" as const, operation: "systems.cancel-build" as const,
      input: {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId, fingerprint: f.fingerprint, approvalRevision: 2, step: 1, buildId}};
    assert.ok((await f.decide({kind: "revoke"}, "app-popup")).ok);
    const cancel = () => kind === "Desktop" ? f.desktop.cancelSystemBuild!(input, f.grant, async () => f.grant)
      : f.managed.cancelSystemBuild!(input, f.registration, f.current);
    const cancelled = await cancel(); assert.ok(cancelled.result.ok, JSON.stringify(cancelled.result));
    assert.equal(cancelled.result.value.state, "cancelled"); assert.equal(cancelled.result.value.cancellationAccepted, true);
    assert.equal(await cancelled.publishIfCurrent?.(() => true), true);
    const first = await f.repository.readBuild(f.scope.workspaceId, buildId); assert.ok(first); assert.equal(first.cancellationRequested, true);
    const replay = await cancel(); assert.deepEqual(replay.result, cancelled.result);
    assert.equal((await f.repository.readBuild(f.scope.workspaceId, buildId))?.revision, first.revision);
    assert.equal((await f.run())?.result.ok, false, "Cancel does not renew revoked execution authority.");
    f.release(); await f.waitForIdle(); assert.equal((await f.repository.readBuild(f.scope.workspaceId, buildId))?.status, "cancelled");
    f.publicState.live = false; let published = 0;
    assert.equal(await cancelled.publishIfCurrent?.(() => {published++; return true;}), false); assert.equal(published, 0);
    assert.equal(f.publicState.factories, 1);
  } finally {await f.cleanup();}
});

for (const storage of ["Core", "SQLite"] as const)
test(`${storage} original cancellation proves accepted ownership, expiry independence and rollback`, async t => {
  const f = await systemBuildReviewFixture(t, "Desktop", storage); f.state.pauseArtifacts = true;
  const builder = composeApprovedSystemBuildExecution({documents: f.platform, rootDirectory: f.base.rootDirectory,
    authorize: f.authorize, prepare: f.original.prepare, getBuild: async () => f.build, now: () => f.state.now});
  try {
    const {isCurrent: _current, ...query} = await f.approveBuild();
    const started = await builder.runApproved(query, f.current); assert.equal(started.kind, "started"); assert.ok("reference" in started);
    const buildId = normalizeSystemBuildId(started.reference.buildId); await f.artifactReached;
    const cancel = createStructuredOwnedSystemBuildCancellation({documents: f.platform, authorize: f.authorize});
    const before = await f.repository.readBuild(f.scope.workspaceId, buildId); assert.ok(before);
    for (const altered of [
      {...query, approvalRevision: 1}, {...query, approvalRevision: 99}, {...query, step: 2},
      {...query, target: {...query.target, fingerprint: "b".repeat(64)}},
      {...query, target: {...query.target, hostIncarnationId: randomUUID()}},
      {...query, target: {...query.target, scope: {...query.target.scope, registeredClientId: randomUUID()}}},
    ]) assert.notEqual((await cancel.cancel(altered, buildId, f.current)).kind, "observed");
    assert.notEqual((await cancel.cancel(query, randomUUID(), f.current)).kind, "observed");
    assert.equal((await f.repository.readBuild(f.scope.workspaceId, buildId))?.revision, before.revision);
    let policies = 0;
    const rollback = createStructuredOwnedSystemBuildCancellation({documents: f.platform, async authorize(...args) {
      policies++; return policies === 4 ? false : f.authorize(...args);
    }});
    assert.equal((await rollback.cancel(query, buildId, f.current)).kind, "unconfirmed");
    assert.equal((await f.repository.readBuild(f.scope.workspaceId, buildId))?.status, before.status);
    assert.equal((await f.repository.readBuild(f.scope.workspaceId, buildId))?.revision, before.revision);
    f.state.now += 901_000;
    assert.equal((await builder.runApproved(query, f.current)).kind, "denied", "Expired approval cannot dispatch.");
    const cancelled = await cancel.cancel(query, buildId, f.current); assert.equal(cancelled.kind, "observed");
    if (cancelled.kind !== "observed") throw Error("Expected original cancellation");
    assert.equal(cancelled.value.state, "cancelled"); assert.equal(cancelled.value.cancellationAccepted, true);
    f.release(); await builder.waitForIdle(); assert.equal((await f.repository.readBuild(f.scope.workspaceId, buildId))?.status, "cancelled");
  } finally {f.release(); builder.closeAdmission(); await builder.waitForIdle(); await f.cleanup();}
});

for (const storage of ["Core", "SQLite"] as const)
test(`${storage} Cancel cannot adopt an original issued-but-unaccepted attempt`, async t => {
  const f = await systemBuildReviewFixture(t, "Desktop", storage);
  try {
    const {isCurrent: _current, ...query} = await f.approveBuild();
    const store = createStructuredHeadlessSystemBuildAttemptStore({documents: f.platform,
      authorize: (owner, effect) => f.authorize(owner, effect.target, effect.request),
      prepare: (owner, effect, current) => f.original.prepare(owner, effect.request, effect.target.scope, current), now: () => f.state.now});
    const issued = await store.begin({...query, request: f.effect.request}, f.current); assert.equal(issued.kind, "new");
    if (issued.kind !== "new") throw Error("Expected original issue");
    const cancel = createStructuredOwnedSystemBuildCancellation({documents: f.platform, authorize: f.authorize});
    assert.equal((await cancel.cancel(query, issued.buildId, f.current)).kind, "denied");
    assert.equal(await f.repository.readBuild(f.scope.workspaceId, normalizeSystemBuildId(issued.buildId)), undefined);
    assert.equal(f.state.writes, 0); assert.equal(f.objects.size, 0);
    assert.equal((await store.begin({...query, request: f.effect.request}, f.current)).kind, "unconfirmed");
  } finally {await f.cleanup();}
});

for (const kind of ["Desktop", "Managed"] as const)
for (const expected of ["succeeded", "failed"] as const)
test(`${kind} ${expected} original builds remain truthful and reject foreign Cancel/publication`, async t => {
  const f = await publicSystemBuildFixture(t, kind, "Core");
  f.state.failArtifacts = expected === "failed";
  try {
    assert.ok((await f.submit()).ok); assert.ok((await f.decide({kind: "approve", mode: "whole-plan"}, "authenticated-chat")).ok);
    const started = await f.run(); assert.ok(started?.result.ok);
    if (!("operation" in started.result.value) || started.result.value.operation !== "systems.request-build") throw Error("Expected build");
    const buildId = started.result.value.reference.buildId; await f.waitForIdle();
    const request = {version: "aisb-headless-v1" as const, operation: "systems.cancel-build" as const,
      input: {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId, fingerprint: f.fingerprint, approvalRevision: 2, step: 1, buildId}};
    let traps = 0;
    for (const active of [new Proxy(request, {ownKeys() {traps++; throw Error("Active request");}}),
      {...request, input: Object.defineProperty({...request.input}, "buildId", {enumerable: true, get() {traps++; return buildId;}})}]) {
      const refused = kind === "Desktop" ? await f.desktop.cancelSystemBuild!(active, f.grant, async () => f.grant)
        : await f.managed.cancelSystemBuild!(active, f.registration, f.current);
      assert.equal(refused.result.ok, false);
    }
    assert.equal(traps, 0, "The original Node ingress rejects active objects before portable reflection.");
    const foreign = randomUUID();
    const denied = kind === "Desktop" ? await f.desktop.cancelSystemBuild!(request, {...f.grant, registeredClientId: foreign},
      async () => ({...f.grant, registeredClientId: foreign}))
      : await f.managed.cancelSystemBuild!(request, {...f.registration, registeredClientId: foreign}, f.current);
    assert.equal(denied.result.ok, false);
    const original = await f.repository.readBuild(f.scope.workspaceId, buildId); assert.ok(original);
    const outcome = kind === "Desktop" ? await f.desktop.cancelSystemBuild!(request, f.grant, async () => f.grant)
      : await f.managed.cancelSystemBuild!(request, f.registration, f.current);
    assert.ok(outcome.result.ok, JSON.stringify(outcome.result)); assert.equal(outcome.result.value.state, expected);
    assert.equal(outcome.result.value.cancellationAccepted, false);
    assert.equal((await f.repository.readBuild(f.scope.workspaceId, buildId))?.revision, original.revision);
    const membership = await f.repositories.memberships.readMembership(f.identity); assert.ok(membership);
    await f.repositories.memberships.saveMembership({...membership, status: "suspended"});
    let published = 0; assert.equal(await outcome.publishIfCurrent?.(() => {published++; return true;}), false); assert.equal(published, 0);
    assert.equal(f.publicState.factories, 1);
  } finally {await f.cleanup();}
});

for (const kind of ["Desktop", "Managed"] as const)
test(`${kind} disabled original build capability exposes no Cancel owner`, async t => {
  const f = await publicSystemBuildFixture(t, kind, "Core", false);
  try {
    assert.equal(f.desktop.cancelSystemBuild, undefined); assert.equal(f.managed.cancelSystemBuild, undefined);
    assert.equal(f.publicState.factories, 0); assert.equal(f.state.writes, 0);
  } finally {await f.cleanup();}
});
