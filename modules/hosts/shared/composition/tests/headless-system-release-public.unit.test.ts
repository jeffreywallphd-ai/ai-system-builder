import assert from "node:assert/strict";
import test from "node:test";
import {publicSystemReleaseFixture} from "./headless-system-release-public.fixture";
import {HEADLESS_CONTRACT_VERSION as version} from "../../../../contracts/headless";
import {composeDesktopHeadlessPlanReview} from "../../../desktop/composition/composeDesktopHeadlessPlanReview";
import {composeManagedHeadlessPlanReview} from "../../../server/composition/composeManagedHeadlessPlanReview";
import {randomUUID} from "node:crypto";

for (const kind of ["Desktop", "Managed"] as const) for (const storage of ["Core", "SQLite"] as const)
  for (const mode of ["whole-plan", "each-change"] as const) test(`${kind}/${storage}/${mode} prepares a tested intake System, approves its separate release and replays without effects`, async t => {
    const f = await publicSystemReleaseFixture(t, kind, storage), channel = mode === "whole-plan" ? "app-popup" : "authenticated-chat";
    try {
      const r = await f.review(); assert.equal(r.prepared.value.recordedTest?.passed, 8); assert.equal(f.releaseState.artifactReads, 0);
      assert.ok((await r.submit()).ok); assert.equal((await r.runAt(1))?.result.ok, false); assert.equal(f.releaseState.artifactReads, 0);
      const approved = await r.decide(mode === "whole-plan" ? {kind: "approve", mode} : {kind: "approve", mode, step: 1}, channel); assert.ok(approved.ok, JSON.stringify(approved));
      const result = await r.run(); assert.ok(result?.result.ok, JSON.stringify(result)); assert.equal(result.result.value.kind, "committed");
      assert.ok("operation" in result.result.value && result.result.value.operation === "systems.approve-release");
      assert.equal(await result.publishIfCurrent?.(() => true), true);
      const reads = f.releaseState.artifactReads; assert.ok(reads > 0);
      const replay = await r.run(); assert.ok(replay?.result.ok); assert.equal(replay.result.value.kind, "replayed"); assert.deepEqual(replay.result.value.reference, result.result.value.reference);
      assert.equal(f.releaseState.artifactReads, reads);
      const reference = result.result.value.reference;
      const compared = await f.read({version, operation: "systems.compare-releases", input: {hostIncarnationId: f.host, workspaceId: f.scope.workspaceId,
        leftReleaseId: reference.releaseId, rightReleaseId: reference.releaseId}}); assert.ok(compared.ok && compared.operation === "systems.compare-releases", JSON.stringify(compared));
      assert.equal(compared.value.comparison.sameInputs, true); assert.equal(compared.value.comparison.sameArtifacts, true);
      assert.ok((await r.decide({kind: "revoke"}, channel)).ok); assert.equal((await r.run())?.result.ok, false);
      let sends = 0; assert.equal(await result.publishIfCurrent?.(() => {sends++; return true;}), false); assert.equal(sends, 0);
    } finally {await f.cleanup();}
  });
for (const kind of ["Desktop", "Managed"] as const) test(`${kind} release reads are default-off and require the plan-review channel before opening a metadata owner`, async t => {
  const f = await publicSystemReleaseFixture(t, kind, "Core", false);
  try {assert.equal((await f.read(f.query)).ok, false); assert.equal(f.releaseState.reads, 0); assert.equal(f.releaseState.artifactReads, 0);}
  finally {await f.cleanup();}
  const configured = await publicSystemReleaseFixture(t, kind, "Core");
  try {configured.releaseState.planning = false; assert.equal((await configured.read(configured.query)).ok, false); assert.equal(configured.releaseState.reads, 0);}
  finally {await configured.cleanup();}
});

for (const kind of ["Desktop", "Managed"] as const) test(`${kind} release preview cannot borrow foreign test history and final disclosure loses the original channel`, async t => {
  const f = await publicSystemReleaseFixture(t, kind, "Core");
  try {
    const foreign = await f.read({...f.query, input: {...f.query.input, testTaskId: randomUUID()}}); assert.equal(foreign.ok, false); assert.equal(f.releaseState.artifactReads, 0);
    const r = await f.review(); assert.ok((await r.submit()).ok); assert.ok((await r.decide({kind: "approve", mode: "whole-plan"}, "app-popup")).ok);
    const published = await r.run(); assert.ok(published?.result.ok); let sends = 0;
    if (kind === "Desktop") f.publicState.operation = false; else f.publicState.context = {...f.identity, principalId: "principal.foreign"};
    assert.equal(await published.publishIfCurrent?.(() => {sends++; return true;}), false); assert.equal(sends, 0);
    if (kind === "Desktop") f.publicState.operation = true; else f.publicState.context = f.identity;
    assert.equal(await published.publishIfCurrent?.(() => {sends++; return true;}), false, "A denied response lifetime must not revive."); assert.equal(sends, 0);
  } finally {await f.cleanup();}
});

for (const kind of ["Desktop", "Managed"] as const) test(`${kind} rejects an explicit invalid release preparation without evaluating getters or borrowing a default`, async t => {
  const f = await publicSystemReleaseFixture(t, kind, "Core"), r = await f.review(); let getters = 0;
  try {
    const base = {...f.configuration, identity: f.identity, isOpen: f.current, contexts: f.contexts, placement: f.placement,
      allowSystemBuilds: true, systemBuildDefinitionScope: kind === "Desktop" ? "organization" as const : "platform" as const,
      systemBuildProfile: f.profile, async getSystemBuild() {assert.fail("Invalid release configuration cannot initialize a build.");}};
    const invalid = [Object.assign({...base}, {getSystemReleasePreparation: undefined}), Object.assign({...base}, {getSystemReleasePreparation: 1}),
      Object.defineProperty({...base}, "getSystemReleasePreparation", {get() {getters++; throw Error("PRIVATE");}})];
    const inherited = {...base}; delete (inherited as {getSystemReleasePreparation?: unknown}).getSystemReleasePreparation;
    Object.setPrototypeOf(inherited, {getSystemReleasePreparation: base.getSystemReleasePreparation}); invalid.push(inherited);
    for (const options of invalid) {
      const owner = kind === "Desktop" ? composeDesktopHeadlessPlanReview(options as never) : composeManagedHeadlessPlanReview(options as never);
      assert.equal(owner.allowSystemReleases, undefined);
      const result = kind === "Desktop" ? await (owner as ReturnType<typeof composeDesktopHeadlessPlanReview>).execute(r.decoded.request, f.grant, f.getGrant) :
        await (owner as ReturnType<typeof composeManagedHeadlessPlanReview>)(r.decoded.request, f.registration, f.current);
      assert.equal(result.ok, false); owner.closeSystemBuildAdmission(); await owner.waitForSystemBuildIdle();
    }
    const defaults = {...base}; delete (defaults as {getSystemReleasePreparation?: unknown}).getSystemReleasePreparation;
    const owner = kind === "Desktop" ? composeDesktopHeadlessPlanReview(defaults) : composeManagedHeadlessPlanReview(defaults);
    assert.equal(owner.allowSystemReleases, true);
    const admitted = kind === "Desktop" ? await (owner as ReturnType<typeof composeDesktopHeadlessPlanReview>).execute(r.decoded.request, f.grant, f.getGrant) :
      await (owner as ReturnType<typeof composeManagedHeadlessPlanReview>)(r.decoded.request, f.registration, f.current);
    assert.ok(admitted.ok, JSON.stringify(admitted)); owner.closeSystemBuildAdmission(); await owner.waitForSystemBuildIdle();
    assert.equal(getters, 0); assert.equal(f.releaseState.artifactReads, 0);
  } finally {await f.cleanup();}
});
