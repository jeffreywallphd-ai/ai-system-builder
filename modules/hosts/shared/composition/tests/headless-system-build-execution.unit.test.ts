import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {guidedBuildFixture} from "./headless-system-build-execution.fixture";
import {composeSystemBuild} from "../composeSystemBuild";
import {composeHeadlessSystemBuildExecution} from "../headlessSystemBuildExecution";
import {CancelSystemBuildUseCase} from "../../../../application/use-cases/system-build";
import {canonicalizeSystemBuildValue} from "../../../../application/services/system-build";

for (const kind of ["Desktop", "Managed"] as const) for (const storage of ["Core", "SQLite"] as const)
test(`${kind}-profile/${storage} runs one original deterministic form build and preserves ordinary composition`, async t => {
  const f = await guidedBuildFixture(t, kind, storage);
  try {
    const started = await f.execution.runApproved(f.effect, () => f.state.current); assert.equal(started.kind, "started", JSON.stringify(started));
    if (!("reference" in started)) return;
    await f.execution.waitForIdle(); const built = await f.repository.readBuild(f.scope.workspaceId, started.reference.buildId as never); assert.ok(built);
    assert.equal(built.status, "succeeded", JSON.stringify(built.diagnostics)); assert.equal(built.systemRevisionId, f.saved.revisionId);
    assert.equal(built.requestedBy, f.scope.principalId); assert.equal(built.lock?.deploymentProfile, f.profile.deploymentProfile);
    assert.equal(built.assurance, "repeatable"); assert.ok(built.outputArtifacts.length > 0); assert.equal(built.evidenceArtifacts.length, 2);
    assert.equal(f.build.hasher.digest(canonicalizeSystemBuildValue(built.lock)), built.lockDigest);
    for (const artifact of [...built.outputArtifacts, ...built.evidenceArtifacts]) {
      const bytes = await f.artifacts.readVerified<Uint8Array>(f.scope.workspaceId, artifact); assert.ok(bytes.byteLength > 0);
    }
    const writes = f.state.writes, resolves = f.state.resolves;
    assert.deepEqual(await f.execution.runApproved(f.effect, () => true), {kind: "replayed", reference: started.reference});
    assert.equal(f.state.writes, writes); assert.equal(f.state.resolves, resolves); assert.equal((await f.repository.listBuilds(f.scope.workspaceId)).length, 1);
    // Original operator/GUI composition still uses its original ordinary owner.
    const ordinary = await composeSystemBuild(f.build).useCases.guidedRequest.execute({workspaceId: f.scope.workspaceId, systemId: f.record.systemId,
      systemRevisionId: f.saved.revisionId, buildId: randomUUID() as never, actorId: f.scope.principalId});
    assert.ok(ordinary.ok); assert.equal(ordinary.value.status, "succeeded"); assert.deepEqual(ordinary.value.lock, built.lock);
    assert.deepEqual(ordinary.value.outputArtifacts, built.outputArtifacts); assert.equal((await f.repository.listBuilds(f.scope.workspaceId)).length, 2);
    const [firstKey] = f.objects.keys(); assert.ok(firstKey); const original = f.objects.get(firstKey)!;
    f.objects.set(firstKey, new Uint8Array([1]));
    const tampered = [...built.outputArtifacts, ...built.evidenceArtifacts].find(a => firstKey.endsWith(a.digest.slice(7))); assert.ok(tampered);
    await assert.rejects(f.artifacts.readVerified(f.scope.workspaceId, tampered)); f.objects.set(firstKey, original);
  } finally {await f.cleanup();}
});

test("accepted original backend work survives caller revocation, while new disclosure and starts deny", async t => {
  const f = await guidedBuildFixture(t, "Desktop", "Core"); f.state.pauseArtifacts = true;
  try {
    const started = await f.execution.runApproved(f.effect, () => f.state.current); assert.equal(started.kind, "started"); if (!("reference" in started)) return;
    await f.artifactReached; f.state.current = false; f.state.allowed = false;
    assert.deepEqual(await f.execution.runApproved(f.effect, () => f.state.current), {kind: "denied"});
    f.release(); await f.execution.waitForIdle(); assert.equal((await f.repository.readBuild(f.scope.workspaceId, started.reference.buildId as never))?.status, "succeeded");
    f.state.current = true; f.state.allowed = true;
    assert.deepEqual(await f.execution.runApproved(f.effect, () => true), {kind: "replayed", reference: started.reference});
    assert.equal((await f.repository.listBuilds(f.scope.workspaceId)).length, 1);
  } finally {await f.cleanup();}
});
test("the original Cancel owner cancels a paused accepted build without a replacement attempt", async t => {
  const f = await guidedBuildFixture(t, "Desktop", "SQLite"); f.state.pauseArtifacts = true;
  try {
    const started = await f.execution.runApproved(f.effect, () => true); assert.equal(started.kind, "started"); if (!("reference" in started)) return;
    await f.artifactReached; const cancelled = await new CancelSystemBuildUseCase(f.repository).execute({workspaceId: f.scope.workspaceId,
      buildId: started.reference.buildId as never, actorId: f.scope.principalId}); assert.ok(cancelled.ok); assert.equal(cancelled.value.status, "cancelled");
    f.release(); await f.execution.waitForIdle(); const stored = await f.repository.readBuild(f.scope.workspaceId, started.reference.buildId as never);
    assert.equal(stored?.status, "cancelled"); assert.equal(stored?.cancellationRequested, true);
    assert.deepEqual(await f.execution.runApproved(f.effect, () => true), {kind: "replayed", reference: started.reference});
    assert.equal((await f.repository.listBuilds(f.scope.workspaceId)).length, 1);
  } finally {await f.cleanup();}
});
test("actual original preparation failure records a no-start without retry or artifact effects", async t => {
  const f = await guidedBuildFixture(t, "Desktop", "Core"); f.state.rejectActual = true;
  try {
    let traps = 0;
    assert.deepEqual(await f.execution.runApproved(new Proxy(f.effect, {ownKeys() {traps++; return [];}}), () => true), {kind: "denied"});
    assert.equal(traps, 0); assert.equal(f.state.policies, 0);
    for (const check of [() => Promise.resolve(true), () => Promise.reject(Error("PRIVATE"))])
      assert.deepEqual(await f.execution.runApproved(f.effect, check as unknown as () => boolean), {kind: "denied"});
    assert.equal(f.state.policies, 0);
    assert.deepEqual(await f.execution.runApproved(f.effect, () => true), {kind: "not-started"});
    assert.equal((await f.repository.listBuilds(f.scope.workspaceId)).length, 0); assert.equal(f.state.writes, 0);
    const resolves = f.state.resolves; f.state.rejectActual = false;
    assert.deepEqual(await f.execution.runApproved(f.effect, () => true), {kind: "not-started"}); assert.equal(f.state.resolves, resolves);
  } finally {await f.cleanup();}
});
test("active trusted configuration is rejected before getters, Proxy traps or metadata stores", () => {
  let reads = 0; const active = () => {reads++; throw Error("PRIVATE dependency");};
  const configs = [new Proxy({}, {getPrototypeOf: active, ownKeys: active}),
    Object.defineProperty({}, "build", {enumerable: true, get: active}),
    {attempts: {}, build: Object.defineProperty({}, "guidedProfile", {enumerable: true, get: active})},
    {attempts: {}, build: {guidedProfile: {}, documents: Object.defineProperty({}, "organizationId", {get: active})}}];
  for (const options of configs) assert.throws(() => composeHeadlessSystemBuildExecution(options as never));
  assert.equal(reads, 0);
});
test("an accepted original artifact failure is a failed build, with fixed diagnostics and no new start", async t => {
  const f = await guidedBuildFixture(t, "Desktop", "Core"); f.state.failArtifacts = true;
  try {
    const result = await f.execution.runApproved(f.effect, () => true); assert.equal(result.kind, "started"); if (!("reference" in result)) return;
    await f.execution.waitForIdle(); const build = await f.repository.readBuild(f.scope.workspaceId, result.reference.buildId as never);
    assert.equal(build?.status, "failed"); assert.doesNotMatch(JSON.stringify(build?.diagnostics), /PRIVATE/);
    const writes = f.state.writes; assert.equal((await f.execution.runApproved(f.effect, () => true)).kind, "replayed"); assert.equal(f.state.writes, writes);
  } finally {await f.cleanup();}
});
test("lost queued acknowledgement remains unconfirmed and cannot restart an accepted original row", async t => {
  const f = await guidedBuildFixture(t, "Desktop", "Core"); let lost = false;
  const wrapped = {...f.platform, async runInOwnedTransaction<T>(work: (owner: typeof f.platform) => Promise<T>, check: () => void) {
    const result = await f.platform.runInOwnedTransaction!(work, check);
    if (!lost && (await f.repository.listBuilds(f.scope.workspaceId)).length) {lost = true; throw Error("PRIVATE lost acknowledgement");}
    return result;
  }};
  const execution = composeHeadlessSystemBuildExecution({...f.options, attempts: {...f.attempts, documents: wrapped}});
  try {
    const result = await execution.runApproved(f.effect, () => true); assert.equal(result.kind, "unconfirmed"); if (!("reference" in result)) return;
    await execution.waitForIdle(); assert.equal(f.state.writes, 0); assert.equal((await f.repository.readBuild(f.scope.workspaceId, result.reference.buildId as never))?.status, "queued");
    assert.deepEqual(await execution.runApproved(f.effect, () => true), {kind: "replayed", reference: result.reference}); assert.equal(f.state.writes, 0);
    const cancelled = await new CancelSystemBuildUseCase(f.repository).execute({workspaceId: f.scope.workspaceId, buildId: result.reference.buildId as never, actorId: f.scope.principalId}); assert.ok(cancelled.ok);
  } finally {f.release(); await execution.waitForIdle(); await f.cleanup();}
});
