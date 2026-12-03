import assert from "node:assert/strict";
import test from "node:test";
import {captureHeadlessSystemTestConfiguration} from "../headlessSystemTestPlans";
import {publicSystemTestFixture} from "./headless-system-test-public.fixture";
import {randomUUID} from "node:crypto";
import {HEADLESS_CONTRACT_VERSION as version} from "../../../../contracts/headless";
import {ORGANIZATION_ROLE_CAPABILITIES} from "../../../../application/services/security/organization-role-capabilities";
import type {SecurityScope} from "../../../../contracts/security";

async function startedTask(f: Awaited<ReturnType<typeof publicSystemTestFixture>>) {
  const started = await f.run(); assert.ok(started?.result.ok, JSON.stringify(started));
  if (!("operation" in started.result.value) || started.result.value.operation !== "systems.test-build") assert.fail("Owned test reference required.");
  return {started, taskId: started.result.value.reference.taskId, approvalRevision: started.result.value.approvalRevision};
}

test("System-test Root configuration is default-off, passive and captures the original factory receiver", async () => {
  let evaluated = 0, calls = 0;
  const settings = {allowSystemTests: true, async getSystemTestBuild() {assert.equal(this, settings); calls++; return undefined;}};
  const captured = captureHeadlessSystemTestConfiguration(settings); assert.ok(captured); assert.equal(calls, 0);
  settings.getSystemTestBuild = async () => {assert.fail("Replaced factory must not run.");};
  assert.equal(await captured.getBuild({} as never, () => true), undefined); assert.equal(calls, 1);
  for (const input of [{}, {allowSystemTests: true}, {allowSystemTests: false, getSystemTestBuild() {}},
    Object.create({allowSystemTests: true, getSystemTestBuild() {}}),
    Object.defineProperty({}, "allowSystemTests", {get() {evaluated++; throw Error("PRIVATE");}}),
    {allowSystemTests: true, get getSystemTestBuild(): never {evaluated++; throw Error("PRIVATE");}},
    new Proxy(settings, {getOwnPropertyDescriptor() {evaluated++; throw Error("PRIVATE");}})])
    assert.equal(captureHeadlessSystemTestConfiguration(input), undefined);
  assert.equal(evaluated, 0);
});

for (const kind of ["Desktop", "Managed"] as const) {
  test(`${kind} original policy separates Artifact read and Stop permissions and never requests ModelRead`, async t => {
    // Existing roles grant these scopes together. Alter only the synthetic
    // process-local policy table to isolate each obligation; restore it before
    // any other test. Original policy evaluation and stores remain unchanged.
    const policy = ORGANIZATION_ROLE_CAPABILITIES as {owner: readonly SecurityScope[]}, original = policy.owner;
    const f = await publicSystemTestFixture(t, kind, "Core");
    try {
      policy.owner = original.filter(scope => scope !== "model:read");
      assert.ok((await f.submit()).ok); assert.ok(await f.open("app-popup"));
      assert.ok((await f.decide({kind: "approve", mode: "whole-plan"}, "authenticated-chat")).ok);
      const {started, taskId, approvalRevision} = await startedTask(f); await f.waitForIdle();
      const read = await f.readTask(taskId), stop = await f.cancelTask(taskId, approvalRevision);
      assert.ok(read?.result.ok); assert.ok(stop?.result.ok); assert.equal(read.result.value.state, "succeeded");
      assert.equal(read.result.value.report?.counts.passed, 8); assert.equal(await read.publishIfCurrent?.(() => true), true);
      policy.owner = original.filter(scope => scope !== "model:read" && scope !== "artifact:write");
      assert.equal((await f.status()).ok, false); assert.equal(await f.open("app-popup"), undefined);
      assert.equal((await f.runAt(approvalRevision))?.result.ok, false); assert.equal(f.publicState.factories, 1);
      let sends = 0;
      assert.equal(await started.publishIfCurrent?.(() => {sends++; return true;}), false);
      assert.equal(await stop.publishIfCurrent?.(() => {sends++; return true;}), false); assert.equal(sends, 0);
      assert.equal((await f.cancelTask(taskId, approvalRevision))?.result.ok, false);
      const readable = await f.readTask(taskId); assert.ok(readable?.result.ok);
      assert.equal(await readable.publishIfCurrent?.(() => true), true, "Task reads do not acquire write permission.");
      policy.owner = original.filter(scope => scope !== "artifact:read");
      assert.equal((await f.readTask(taskId))?.result.ok, false);
      assert.equal(await readable.publishIfCurrent?.(() => {sends++; return true;}), false); assert.equal(sends, 0);
    } finally {policy.owner = original; await f.cleanup();}
  });

  test(`${kind} default-off Root refuses test metadata and cannot initialize a backend`, async t => {
    const f = await publicSystemTestFixture(t, kind, "Core", false);
    try {assert.equal((await f.submit()).ok, false); assert.equal((await f.runAt(2))?.result.ok, false); assert.equal(f.publicState.factories, 0);}
    finally {await f.cleanup();}
  });

  test(`${kind} each-change chat approval denies pending, stale and withdrawn execution`, async t => {
    const f = await publicSystemTestFixture(t, kind, "Core");
    try {
      assert.ok((await f.submit()).ok); assert.equal((await f.runAt(1))?.result.ok, false); assert.equal(f.publicState.factories, 0);
      assert.ok((await f.decide({kind: "approve", mode: "each-change", step: 1}, "authenticated-chat")).ok);
      assert.equal((await f.runAt(1))?.result.ok, false); assert.equal(f.publicState.factories, 0);
      if (kind === "Desktop") {f.publicState.operation = false; assert.equal((await f.runAt(2))?.result.ok, false); f.publicState.operation = true;}
      else {
        const identity = f.publicState.context; f.publicState.context = {...identity, principalId: "principal.foreign"};
        assert.equal((await f.runAt(2))?.result.ok, false); f.publicState.context = identity;
      }
      assert.equal(f.publicState.factories, 0);
      const {started, taskId} = await startedTask(f); await f.waitForIdle();
      assert.equal(await started.publishIfCurrent?.(() => true), true);
      const read = await f.readTask(taskId); assert.ok(read?.result.ok); assert.equal(read.result.value.state, "succeeded");
      const membership = await f.repositories.memberships.readMembership(f.identity); assert.ok(membership);
      await f.repositories.memberships.saveMembership({...membership, status: "suspended"});
      let sent = 0;
      assert.equal(await started.publishIfCurrent?.(() => {sent++; return true;}), false);
      assert.equal(await read.publishIfCurrent?.(() => {sent++; return true;}), false); assert.equal(sent, 0);
      assert.equal((await f.readTask(taskId))?.result.ok, false); assert.equal((await f.status()).ok, false);
      assert.equal((await f.runAt(2))?.result.ok, false); assert.equal(f.publicState.factories, 1);
    } finally {await f.cleanup();}
  });

  test(`${kind} original Stop is scoped and reports cleanup only after the held source exits`, async t => {
    const f = await publicSystemTestFixture(t, kind, kind === "Desktop" ? "Core" : "SQLite");
    f.publicState.holdManifest = true;
    try {
      assert.ok((await f.submit()).ok); assert.ok((await f.decide({kind: "approve", mode: "whole-plan"}, "app-popup")).ok);
      const {taskId, approvalRevision} = await startedTask(f); await f.atManifest;
      const before = await f.readTask(taskId); assert.ok(before?.result.ok); assert.equal(before.result.value.state, "running");
      assert.equal((await f.cancelTask(randomUUID(), approvalRevision))?.result.ok, false);
      assert.equal((await f.cancelTask(taskId, approvalRevision + 1))?.result.ok, false);
      assert.ok((await f.decide({kind: "revoke"}, "authenticated-chat")).ok);
      const stopped = await f.cancelTask(taskId, approvalRevision); assert.ok(stopped?.result.ok, JSON.stringify(stopped));
      assert.equal(stopped.result.value.cancellationRequested, true); assert.equal(stopped.result.value.cleanup, "pending");
      assert.equal(stopped.result.value.state, "running");
      assert.equal(await before.publishIfCurrent?.(() => true), false, "Old progress cannot publish after Stop changes original facts.");
      assert.equal(await stopped.publishIfCurrent?.(() => true), true);
      f.releaseManifest(); await f.waitForIdle();
      const final = await f.readTask(taskId); assert.ok(final?.result.ok); assert.equal(final.result.value.state, "cancelled");
      assert.equal(final.result.value.cleanup, "confirmed"); assert.equal(final.result.value.report, null); assert.equal(final.result.value.evidence, null);
    } finally {await f.cleanup();}
  });

  test(`${kind} task disclosure denies foreign ownership and retired channels while accepted work drains`, async t => {
    const f = await publicSystemTestFixture(t, kind, "Core"); f.publicState.holdManifest = true;
    try {
      assert.ok((await f.submit()).ok); assert.ok((await f.decide({kind: "approve", mode: "whole-plan"}, "authenticated-chat")).ok);
      const {started, taskId} = await startedTask(f); await f.atManifest;
      const request = {version, operation: "systems.test-task" as const, input: {hostIncarnationId: f.host,
        workspaceId: f.scope.workspaceId, selection: {kind: "task" as const, taskId}}} as const;
      const foreign = {...f.grant, registeredClientId: randomUUID()}, other = {...f.registration, registeredClientId: foreign.registeredClientId};
      const refused = kind === "Desktop" ? await f.desktop.readSystemTestTask?.(request, foreign, async () => foreign) :
        await f.managed.readSystemTestTask?.(request, other, f.current);
      assert.equal(refused?.result.ok, false);
      const read = await f.readTask(taskId); assert.ok(read?.result.ok);
      if (kind === "Desktop") {
        f.publicState.read = false; assert.equal(await read.publishIfCurrent?.(() => true), false);
        assert.equal((await f.readTask(taskId))?.result.ok, false); f.publicState.read = true;
        assert.equal(await read.publishIfCurrent?.(() => true), false, "A retired response cannot be revived.");
        f.publicState.operation = false; assert.equal(await started.publishIfCurrent?.(() => true), false);
        f.publicState.operation = true;
      } else {
        const identity = f.publicState.context; f.publicState.context = {...identity, principalId: "principal.foreign"};
        assert.equal(await read.publishIfCurrent?.(() => true), false); f.publicState.context = identity;
        assert.equal(await read.publishIfCurrent?.(() => true), false);
      }
      let drained = false;
      const drain = f.waitForIdle().then(() => {drained = true;}); await Promise.resolve(); assert.equal(drained, false);
      f.releaseManifest(); await drain;
      const final = await f.readTask(taskId); assert.ok(final?.result.ok); assert.equal(final.result.value.state, "succeeded");
      assert.equal(final.result.value.cleanup, "confirmed"); assert.equal(f.publicState.factories, 1);
    } finally {await f.cleanup();}
  });
}

for (const kind of ["Desktop", "Managed"] as const)
test(`${kind} original popup approval starts and replays a real scoped test with verified saved evidence`, async t => {
  const f = await publicSystemTestFixture(t, kind, kind === "Desktop" ? "Core" : "SQLite");
  try {
    assert.ok((await f.submit()).ok, "Public test plan must be accepted as metadata.");
    const view = await f.open("app-popup"); assert.ok(view); assert.equal(view.preview.version, "aisb-build-plan-preview-v21");
    assert.equal(f.publicState.factories, 0);
    assert.ok((await f.decide({kind: "approve", mode: "whole-plan"}, "app-popup")).ok);
    const started = await f.run(); assert.ok(started?.result.ok, JSON.stringify(started));
    if (!started?.result.ok || !("operation" in started.result.value) || started.result.value.operation !== "systems.test-build") assert.fail("Original test reference required.");
    assert.equal(started.result.value.kind, "started"); assert.equal(await started.publishIfCurrent?.(() => true), true);
    await f.waitForIdle(); const taskId = started.result.value.reference.taskId, task = await f.readTask(taskId); assert.ok(task?.result.ok, JSON.stringify(task));
    assert.equal(task.result.value.state, "succeeded"); assert.equal(task.result.value.report?.counts.passed, 8); assert.equal(task.result.value.cleanup, "confirmed");
    assert.ok(task.result.value.evidence); assert.equal(await task.publishIfCurrent?.(() => true), true);
    const replay = await f.run(); assert.ok(replay?.result.ok); assert.equal(replay.result.value.kind, "replayed");
    assert.deepEqual(replay.result.value.reference, started.result.value.reference); assert.equal(f.publicState.factories, 1);
    assert.ok((await f.decide({kind: "revoke"}, "authenticated-chat")).ok);
    assert.equal(await started.publishIfCurrent?.(() => true), false);
    const retained = await f.readTask(taskId); assert.ok(retained?.result.ok); assert.equal(await retained.publishIfCurrent?.(() => true), true);
  } finally {await f.cleanup();}
});
