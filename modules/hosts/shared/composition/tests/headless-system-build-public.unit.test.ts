import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import type {HeadlessPlanStepRequest} from "../../../../contracts/headless";
import {publicSystemBuildFixture} from "./headless-system-build-public.fixture";
import {canonicalizeSystemBuildValue} from "../../../../application/services/system-build";
import {captureHeadlessSystemBuildConfiguration} from "../headlessSystemBuildPlans";

for (const kind of ["Desktop", "Managed"] as const)
for (const mode of ["whole-plan", "each-change"] as const) for (const channel of ["app-popup", "authenticated-chat"] as const)
test(`${kind}/${mode}/${channel} public approval starts and replays the original verified Form build`, async t => {
  const f = await publicSystemBuildFixture(t, kind, mode === "each-change" ? "SQLite" : "Core");
  try {
    assert.ok((await f.submit()).ok);
    const view = await f.open(channel); assert.ok(view);
    assert.equal(view.preview.version, "aisb-build-plan-preview-v20"); assert.equal(view.preview.steps[0].operation, "systems.request-build");
    assert.equal(f.publicState.factories, 0, "Proposal and approval are metadata only.");
    assert.ok((await f.decide(mode === "whole-plan" ? {kind: "approve", mode} : {kind: "approve", mode, step: 1}, channel)).ok);
    const started = await f.run(); assert.ok(started?.result.ok, JSON.stringify(started));
    assert.equal(started.result.value.kind, "started"); assert.equal(started.result.value.operation, "systems.request-build");
    if (started.result.value.operation !== "systems.request-build") assert.fail("Expected the original build reference.");
    assert.equal(started.result.value.reference.systemId, f.record.systemId); assert.equal(started.result.value.reference.revisionId, f.saved.revisionId);
    assert.equal(await started.publishIfCurrent?.(() => true), true);
    await f.waitForIdle();
    const built = await f.repository.readBuild(f.scope.workspaceId, started.result.value.reference.buildId); assert.ok(built);
    assert.equal(built.status, "succeeded", JSON.stringify(built.diagnostics)); assert.equal(built.systemRevisionId, f.saved.revisionId);
    assert.equal(f.build.hasher.digest(canonicalizeSystemBuildValue(built.lock)), built.lockDigest);
    for (const artifact of [...built.outputArtifacts, ...built.evidenceArtifacts]) assert.ok((await f.artifacts.readVerified<Uint8Array>(f.scope.workspaceId, artifact)).byteLength);
    const writes = f.state.writes, replay = await f.run(); assert.ok(replay?.result.ok, JSON.stringify(replay));
    assert.equal(replay.result.value.kind, "replayed"); assert.deepEqual(replay.result.value.reference, started.result.value.reference);
    assert.equal(f.publicState.factories, 1); assert.equal(f.state.writes, writes);
    assert.ok((await f.decide({kind: "revoke"}, channel)).ok);
    assert.equal((await f.run())?.result.ok, false);
    let revokedPublications = 0;
    assert.equal(await started.publishIfCurrent?.(() => {revokedPublications++; return true;}), false);
    assert.equal(revokedPublications, 0, "No publication after original revocation.");
  } finally {await f.cleanup();}
});

for (const kind of ["Desktop", "Managed"] as const)
test(`${kind} disabled, unapproved and withdrawn public builds create no attempt or artifacts`, async t => {
  const disabled = await publicSystemBuildFixture(t, kind, "Core", false);
  try {
    assert.equal((await disabled.submit()).ok, false); assert.equal(disabled.publicState.factories, 0); assert.equal(disabled.state.writes, 0);
  } finally {await disabled.cleanup();}
  const f = await publicSystemBuildFixture(t, kind, "Core");
  try {
    assert.ok((await f.submit()).ok); assert.equal((await f.run())?.result.ok, false);
    assert.equal(f.publicState.factories, 0); assert.equal(f.state.writes, 0);
    assert.ok((await f.decide({kind: "approve", mode: "whole-plan"}, "app-popup")).ok);
    f.publicState.operation = false;
    if (kind === "Managed") f.publicState.live = false;
    assert.equal((await f.runAt(2))?.result.ok, false); assert.equal(f.publicState.factories, 0); assert.equal(f.state.writes, 0);
  } finally {await f.cleanup();}
});

for (const kind of ["Desktop", "Managed"] as const)
test(`${kind} original membership loss denies replay and stable reply publication`, async t => {
  const f = await publicSystemBuildFixture(t, kind, "Core");
  try {
    assert.ok((await f.submit()).ok); assert.ok((await f.decide({kind: "approve", mode: "whole-plan"}, "authenticated-chat")).ok);
    const started = await f.run(); assert.ok(started?.result.ok, JSON.stringify(started)); await f.waitForIdle();
    const membership = await f.repositories.memberships.readMembership(f.identity); assert.ok(membership);
    await f.repositories.memberships.saveMembership({...membership, status: "suspended"});
    let suspendedPublications = 0;
    assert.equal(await started.publishIfCurrent?.(() => {suspendedPublications++; return true;}), false);
    assert.equal(suspendedPublications, 0, "Current membership is required before publishing.");
    assert.equal((await f.runAt(2))?.result.ok, false); assert.equal((await f.status()).ok, false);
    assert.equal(f.publicState.factories, 1);
  } finally {await f.cleanup();}
});

test("separate captured build configuration rejects inherited, active, malformed and Proxy options", () => {
  const profile = {id: "local-desktop", label: "This computer", deploymentProfile: "local-desktop", availableCapabilities: [],
    permittedTrustLevels: ["system-trusted"], hostApiVersion: "1.0.0", toolchainProfile: "ai-system-builder/1.0.0"};
  const options = {allowSystemBuilds: true, systemBuildProfile: profile, systemBuildDefinitionScope: "organization"};
  const captured = captureHeadlessSystemBuildConfiguration(options); assert.ok(captured);
  profile.label = "Changed after capture"; assert.equal(captured.profile.label, "This computer");
  assert.equal(captureHeadlessSystemBuildConfiguration(Object.create(options)), undefined);
  assert.equal(captureHeadlessSystemBuildConfiguration({...options, allowSystemBuilds: false}), undefined);
  assert.equal(captureHeadlessSystemBuildConfiguration({...options, systemBuildDefinitionScope: "unknown"}), undefined);
  assert.equal(captureHeadlessSystemBuildConfiguration({...options, systemBuildProfile: {...profile, permittedTrustLevels: ["unknown"]}}), undefined);
  let traps = 0;
  assert.equal(captureHeadlessSystemBuildConfiguration(Object.defineProperty({...options}, "allowSystemBuilds", {get() {traps++; return true;}})), undefined);
  assert.equal(captureHeadlessSystemBuildConfiguration(new Proxy(options, {getOwnPropertyDescriptor() {traps++; return undefined;}})), undefined);
  assert.equal(traps, 0);
});

for (const kind of ["Desktop", "Managed"] as const)
test(`${kind} mixed public plans preserve original sibling authoring and require its real prior receipt`, {timeout: 60_000}, async t => {
  const f = await publicSystemBuildFixture(t, kind, "SQLite", true, true);
  try {
    assert.ok((await f.submit()).ok); assert.ok((await f.decide({kind: "approve", mode: "whole-plan"}, "app-popup")).ok);
    assert.equal((await f.run(2))?.result.ok, false); assert.equal(f.publicState.factories, 0);
    const clone = await f.run(1); assert.ok(clone?.result.ok, JSON.stringify(clone)); assert.equal(clone.result.value.kind, "committed");
    const started = await f.run(2); assert.ok(started?.result.ok, JSON.stringify(started)); assert.equal(started.result.value.kind, "started");
    await f.waitForIdle();
    const replay = await f.run(2); assert.ok(replay?.result.ok); assert.equal(replay.result.value.kind, "replayed");
    assert.deepEqual(replay.result.value.reference, started.result.value.reference); assert.equal(f.publicState.factories, 1);
    if (!("operation" in started.result.value) || started.result.value.operation !== "systems.request-build") assert.fail("Expected the original build.");
    assert.equal((await f.repository.readBuild(f.scope.workspaceId, started.result.value.reference.buildId))?.status, "succeeded");
  } finally {await f.cleanup();}
});

for (const kind of ["Desktop", "Managed"] as const)
test(`${kind} public shutdown drains the independent accepted builder after caller withdrawal`, {timeout: 60_000}, async t => {
  const f = await publicSystemBuildFixture(t, kind, "Core"); f.state.pauseArtifacts = true;
  try {
    assert.ok((await f.submit()).ok); assert.ok((await f.decide({kind: "approve", mode: "whole-plan"}, "app-popup")).ok);
    const started = await f.run(); assert.ok(started?.result.ok, JSON.stringify(started));
    if (!("operation" in started.result.value) || started.result.value.operation !== "systems.request-build") assert.fail("Expected original accepted build");
    await f.artifactReached; f.publicState.live = false; f.desktop.closeSystemBuildAdmission(); f.managed.closeSystemBuildAdmission();
    let settled = false; const drain = f.waitForIdle().then(() => {settled = true;});
    await new Promise<void>(resolve => setImmediate(resolve)); assert.equal(settled, false);
    let withdrawnPublications = 0;
    assert.equal(await started.publishIfCurrent?.(() => {withdrawnPublications++; return true;}), false);
    assert.equal(withdrawnPublications, 0, "No reply after caller withdrawal");
    f.release(); await drain;
    assert.equal((await f.repository.readBuild(f.scope.workspaceId, started.result.value.reference.buildId))?.status, "succeeded");
  } finally {await f.cleanup();}
});

for (const kind of ["Desktop", "Managed"] as const)
test(`${kind} rejects forged, active and mismatched public steps before original build effects`, {timeout: 60_000}, async t => {
  const f = await publicSystemBuildFixture(t, kind, "Core"); let traps = 0;
  try {
    assert.ok((await f.submit()).ok); assert.ok((await f.decide({kind: "approve", mode: "whole-plan"}, "app-popup")).ok);
    const request: HeadlessPlanStepRequest = {version: "aisb-headless-v1", operation: "plan.run-step", input: {hostIncarnationId: f.host,
      workspaceId: f.scope.workspaceId, fingerprint: f.fingerprint, approvalRevision: 2, step: 1}};
    const run = (raw: unknown) => kind === "Desktop" ? f.desktop.runStep!(raw as never, f.grant, async () => f.grant)
      : f.managed.runStep!(raw as never, f.registration, f.current);
    for (const patch of [{approvalRevision: 3}, {step: 2}, {hostIncarnationId: randomUUID()}, {fingerprint: "b".repeat(64)},
      {workspaceId: "workspace.foreign"}, {source: "caller-declared"}])
      assert.equal((await run({...request, input: {...request.input, ...patch}})).result.ok, false);
    assert.equal((await run({...request, transient: {contextQuery: "Unrelated query"}})).result.ok, false);
    assert.equal((await run(new Proxy(request, {get() {traps++; return undefined;}}))).result.ok, false);
    const active = Object.defineProperty({...request.input}, "fingerprint", {get() {traps++; return f.fingerprint;}});
    assert.equal((await run({...request, input: active})).result.ok, false); assert.equal(traps, 0);
    assert.equal(f.publicState.factories, 0); assert.equal(f.state.writes, 0);
    f.build.guidedProfile.label = "Changed physical profile after original approval";
    assert.equal((await run(request)).result.ok, false); assert.equal(f.publicState.factories, 1);
    assert.equal(f.state.writes, 0); assert.equal(f.state.resolves, 0);
  } finally {await f.cleanup();}
});

for (const kind of ["Desktop", "Managed"] as const)
test(`${kind} enabling builds preserves original approved semantic Form Save and replay`, {timeout: 60_000}, async t => {
  const f = await publicSystemBuildFixture(t, kind, "SQLite", true, false, true);
  try {
    assert.ok((await f.submit()).ok); assert.ok((await f.decide({kind: "approve", mode: "whole-plan"}, "authenticated-chat")).ok);
    const saved = await f.run(); assert.ok(saved?.result.ok, JSON.stringify(saved)); assert.equal(saved.result.value.kind, "committed");
    const record = await f.build.systemBuilder.repository.readRecord(f.scope.workspaceId, f.record.systemId); assert.ok(record?.currentRevisionId);
    const revision = await f.build.systemBuilder.repository.readRevision(f.scope.workspaceId, f.record.systemId, record.currentRevisionId); assert.ok(revision);
    assert.equal(revision.instances.find(item => item.instanceId === "request.reason")?.selectedConfiguration?.label, "Approved updated reason");
    const replay = await f.run(); assert.ok(replay?.result.ok, JSON.stringify(replay)); assert.equal(replay.result.value.kind, "replayed");
    assert.deepEqual(replay.result.value.reference, saved.result.value.reference); assert.equal(f.publicState.factories, 0); assert.equal(f.state.writes, 0);
  } finally {await f.cleanup();}
});

test("Desktop original grant lookup failure safely withholds the accepted build reply", async t => {
  const f = await publicSystemBuildFixture(t, "Desktop", "Core");
  try {
    assert.ok((await f.submit()).ok); assert.ok((await f.decide({kind: "approve", mode: "whole-plan"}, "app-popup")).ok);
    const started = await f.run(); assert.ok(started?.result.ok); await f.waitForIdle(); f.publicState.failGrant = true;
    let unavailableGrantPublications = 0;
    assert.equal(await started.publishIfCurrent?.(() => {unavailableGrantPublications++; return true;}), false);
    assert.equal(unavailableGrantPublications, 0, "No publication when original grant lookup fails");
    assert.equal(f.publicState.factories, 1);
  } finally {await f.cleanup();}
});
