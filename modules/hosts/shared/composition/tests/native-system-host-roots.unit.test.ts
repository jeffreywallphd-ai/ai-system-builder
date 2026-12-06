import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {ReadSystemWindowContentsUseCase} from "../../../../application/use-cases/system-builder/read-system-window-contents.use-case";
import {WorkspaceAssetAccessService} from "../../../../application/services/asset/workspace-asset-access.service";
import {productionOperationRootFixture} from "./headless-system-operation-root.fixture";
import {UI_CONTROL_VERSION, HEADLESS_SYSTEM_TEST_PROFILE, HEADLESS_SYSTEM_TEST_CASES,
  HEADLESS_SYSTEM_TEST_EVIDENCE_MEDIA_TYPE, viewForUiPresentationIntent, type UiSystemPresentationIntent} from "../../../../contracts/headless";
import {canonicalizeSystemBuildValue} from "../../../../application/services/system-build";
import {readNativeSystemWindowContents} from "../../../../ui/shared/takeover/savedWindowContents";

// These are real original production Roots with controlled window consent.
// Electron/official-MCP and PostgreSQL/RLS journeys remain their owning tasks.
for (const kind of ["Desktop", "Managed"] as const) for (const storage of ["Core", "SQLite"] as const)
test(`${kind}/${storage} original Root reveals exact saved multi-component System and evidence without backend actions`, {timeout: 60_000}, async t => {
  const f = await productionOperationRootFixture(t, kind, storage), alive = () => true;
  const source = {systemId: f.release.systemId, revisionId: f.release.systemRevisionId};
  const revision = await f.systemBuilder.repository.readRevision(f.scope.workspaceId, source.systemId, source.revisionId); assert.ok(revision);
  assert.ok(revision.instances.length >= 3, "Use a functional secured intake, not an empty System.");
  const before = JSON.stringify(revision), taskId = randomUUID();
  const manifests = f.buildRecord.outputArtifacts.filter(item => item.kind === "manifest"); assert.equal(manifests.length, 1);
  // Synthetic report bytes test saved-file verification and presentation only.
  // They do not assert that these runtime cases were executed in this test.
  const report = {scope: HEADLESS_SYSTEM_TEST_PROFILE.scope, status: "completed", sourceDigest: manifests[0]!.digest,
    cases: HEADLESS_SYSTEM_TEST_CASES.map(id => ({id, outcome: "passed"})), counts: {passed: 8, failed: 0, notApplicable: 0},
    allocation: {created: true, disposed: true, records: 0, auditEntries: 0, storedBytes: 0, limitDenials: 0}};
  const bytes = new TextEncoder().encode(canonicalizeSystemBuildValue({schemaVersion: "aisb-system-test-evidence-v1", taskId,
    fingerprint: "e".repeat(64), approvalRevision: 1, step: 1, source: manifests[0]!.digest, profileId: HEADLESS_SYSTEM_TEST_PROFILE.id, report}));
  const evidence = await f.artifacts.putImmutable({workspaceId: f.scope.workspaceId, kind: "evidence", content: bytes,
    mediaType: HEADLESS_SYSTEM_TEST_EVIDENCE_MEDIA_TYPE});
  const intents: UiSystemPresentationIntent[] = [{...source, action: "open-system"}, {...source, action: "select-component", instanceId: String(revision.instances[0]!.instanceId)},
    {...source, action: "show-validation"}, {action: "show-system-evidence", evidenceTarget: {...source, kind: "build",
      buildId: f.buildRecord.buildId, expectedBuildRevision: f.buildRecord.revision}},
    {action: "show-system-evidence", evidenceTarget: {...source, kind: "release", releaseId: f.release.releaseId, releaseDigest: f.release.releaseDigest}},
    {action: "show-system-evidence", evidenceTarget: {...source, kind: "test", buildId: f.buildRecord.buildId,
      expectedBuildRevision: f.buildRecord.revision, testTaskId: taskId, evidence}}];
  const grantIdentity = {...f.identity, registeredClientId: randomUUID(), isCurrent: alive};
  let sequence = 1;
  async function exercise(deliver: (intent: UiSystemPresentationIntent, sequence: number) => Promise<{
    submitted: unknown; read: () => Promise<unknown>; acknowledge: () => Promise<unknown> | unknown;
  }>) {
    for (const intent of intents) {
      const command = await deliver(intent, sequence++), value = await command.read(); assert.ok(value);
      const selected = intent.action === "show-system-evidence" ? intent.evidenceTarget : intent;
      const decoded = readNativeSystemWindowContents(value, selected, f.scope.workspaceId); assert.ok(decoded, intent.action);
      assert.deepEqual(decoded.revision, revision); assert.equal(decoded.effects, "none"); assert.equal(decoded.executionReadiness, "not-checked");
      assert.doesNotMatch(JSON.stringify(command.submitted), /selectedConfiguration|instances|counts|outputArtifacts/);
      if ("kind" in decoded && decoded.kind === "test") assert.deepEqual(decoded.report, report);
      await command.acknowledge(); assert.equal(await command.read(), undefined, "Acknowledged deliveries cannot disclose their old body.");
    }
  }
  if (f.windowHost.kind === "Desktop") {
    const control = f.windowHost.host.getUiControlOwner(); assert.ok(control);
    const owner = {...f.identity, isCurrent: alive}, window = {hostIncarnationId: control.hostIncarnationId, workspaceId: f.scope.workspaceId,
      windowId: randomUUID(), uiIncarnationId: randomUUID()}; assert.ok(control.authority.registerWindow(window, owner));
    const grant = {...grantIdentity, workspaceIds: [f.scope.workspaceId] as const, operations: [], presentation: true as const, isPresentationCurrent: alive}, session = randomUUID();
    const requested = await control.execute({version: UI_CONTROL_VERSION, operation: "window.request", input: {target: window,
      taskId: randomUUID(), requestKey: randomUUID()}}, grant, session); assert.ok(requested.ok && requested.value.kind === "request");
    const accepted = await control.authority.accept(requested.value.request.target, owner); assert.equal(accepted.status, "ok");
    if (accepted.status !== "ok") assert.fail(); const target = accepted.value.target;
    assert.equal((await control.authority.ready(target, owner)).status, "ok");
    await exercise(async (intent, sequence) => {
      const commandId = randomUUID(), input = {target, sequence, commandId};
      const submitted = await control.execute({version: UI_CONTROL_VERSION, operation: "window.present", input: {target, commandId, intent}}, grant, session);
      assert.ok(submitted.ok, JSON.stringify(submitted)); const queue = control.readDelivery(target)!;
      assert.equal(queue.next(target, sequence).status, "delivered");
      return {submitted, read: () => control.readSystemWindowContents(input, owner, alive), acknowledge: () => {
        assert.equal(queue.acknowledge(target, sequence, commandId, "applied")?.status, "applied");
      }};
    });
    assert.equal(control.authority.revoke(target, owner).status, "ok");
  } else {
    const consent = f.windowHost.host.getManagedBrowserConsent(); assert.ok(consent);
    const binding = {sameCredential(value: unknown) {return value === binding;}}, browser = {...grantIdentity, purpose: "browser" as const, credentialBinding: binding};
    const actor = {...grantIdentity, registeredClientId: randomUUID(), purpose: "agent" as const, agentSessionId: randomUUID()};
    const registered = await consent.register(browser, f.scope.workspaceId, alive); assert.ok(registered?.target);
    const document = {target: registered.target, proof: registered.proof, identity: browser};
    const requested = await consent.execute({version: UI_CONTROL_VERSION, operation: "window.request", input: {target: registered.target,
      taskId: randomUUID(), requestKey: randomUUID()}}, actor, alive); assert.ok(requested.ok && requested.value.kind === "request");
    const accepted = await consent.consent(document, requested.value.request.target, "accept", alive); assert.ok(accepted);
    const target = accepted.target; assert.ok(await consent.consent(document, target, "ready", alive));
    await exercise(async (intent, sequence) => {
      const commandId = randomUUID(), input = {target, sequence, commandId};
      const submitted = await consent.execute({version: UI_CONTROL_VERSION, operation: "window.present", input: {target, commandId, intent}}, actor, alive);
      assert.ok(submitted.ok, JSON.stringify(submitted)); const delivered = await consent.pullPresentation(document, {target, sequence}, alive);
      assert.equal(delivered?.result.status, "command"); assert.ok(delivered?.canPublish());
      return {submitted, read: async () => {const value = await consent.readSystemContents(document, input, alive); return value?.canPublish() ? value.result : undefined;},
        acknowledge: async () => {
          assert.ok((await consent.acknowledgePresentation(document, {target, receipt: {sequence, commandId, status: "applied"}}, alive))?.result);
          const request = {version: UI_CONTROL_VERSION, operation: "window.context", input: {target}} as const;
          const pending = consent.execute(request, actor, alive);
          let challenge: string | undefined;
          for (let attempt = 0; attempt < 64 && !challenge; attempt++) {
            const observed = await consent.readContextChallenge(document, target, alive);
            if (observed?.canPublish()) challenge = observed.result;
            if (!challenge) await new Promise<void>(resolve => setImmediate(resolve));
          }
          assert.ok(challenge, "Original Managed Root must issue a fresh renderer challenge.");
          const context = {view: viewForUiPresentationIntent(intent), ready: true, dirtyNavigationBlocked: false, selection: intent};
          const published = await consent.publishContext(document, {target, challenge, context}, alive);
          assert.ok(published?.result && published.canPublish(), "Original saved view must pass current resource authorization within its original deadline.");
          const result = await pending;
          assert.deepEqual(result, {ok: true, value: {kind: "context", context}});
          assert.equal(consent.canPublish(request, result, actor), true);
        }};
    });
    assert.equal(await consent.revoke(document, target, alive), true);
  }
  assert.equal(JSON.stringify(await f.systemBuilder.repository.readRevision(f.scope.workspaceId, source.systemId, source.revisionId)), before);
  assert.equal(f.counters.windows, 0); assert.equal(f.counters.databaseProvision, 0); assert.equal(f.counters.databaseRetain, 0);
  await f.cleanup(); assert.equal(f.counters.databaseClosed, true);
});

test("Managed Root retains operation-specific evidence denial while observation and ordinary saved views are allowed", {timeout: 60_000}, async t => {
  const f = await productionOperationRootFixture(t, "Managed", "Core", {deniedOperation: "system-window.evidence.read"});
  assert.equal(f.windowHost.kind, "Managed"); if (f.windowHost.kind !== "Managed") assert.fail();
  const consent = f.windowHost.host.getManagedBrowserConsent(); assert.ok(consent);
  const alive = () => true, identity = {...f.identity, isCurrent: alive};
  const binding = {sameCredential(value: unknown) {return value === binding;}};
  const browser = {...identity, purpose: "browser" as const, registeredClientId: randomUUID(), credentialBinding: binding};
  const actor = {...identity, purpose: "agent" as const, registeredClientId: randomUUID(), agentSessionId: randomUUID()};
  const registered = await consent.register(browser, f.scope.workspaceId, alive); assert.ok(registered?.target);
  const document = {target: registered.target, proof: registered.proof, identity: browser};
  const requested = await consent.execute({version: UI_CONTROL_VERSION, operation: "window.request",
    input: {target: registered.target, taskId: randomUUID(), requestKey: randomUUID()}}, actor, alive);
  assert.ok(requested.ok && requested.value.kind === "request");
  const accepted = await consent.consent(document, requested.value.request.target, "accept", alive); assert.ok(accepted);
  const target = accepted.target; assert.ok(await consent.consent(document, target, "ready", alive));
  const present = (intent: UiSystemPresentationIntent) => consent.execute({version: UI_CONTROL_VERSION, operation: "window.present",
    input: {target, commandId: randomUUID(), intent}}, actor, alive);
  const source = {systemId: f.release.systemId, revisionId: f.release.systemRevisionId};
  assert.ok((await present({...source, action: "open-system"})).ok);
  assert.deepEqual(await present({action: "show-system-evidence", evidenceTarget: {...source, kind: "build",
    buildId: f.buildRecord.buildId, expectedBuildRevision: f.buildRecord.revision}}), {ok: false, code: "headless.forbidden"});
  assert.ok((await consent.execute({version: UI_CONTROL_VERSION, operation: "window.status",
    input: {target: requested.value.request.target}}, actor, alive)).ok);
  assert.equal(f.counters.windows, 0); assert.equal(f.counters.databaseProvision, 0);
  await f.cleanup();
});

test("Managed Root denies original Asset method replacement after source settlement", {timeout: 60_000}, async t => {
  const f = await productionOperationRootFixture(t, "Managed", "Core");
  assert.equal(f.windowHost.kind, "Managed"); if (f.windowHost.kind !== "Managed") assert.fail();
  const consent = f.windowHost.host.getManagedBrowserConsent(); assert.ok(consent);
  const alive = () => true, identity = {...f.identity, isCurrent: alive};
  const binding = {sameCredential(value: unknown) {return value === binding;}};
  const browser = {...identity, purpose: "browser" as const, registeredClientId: randomUUID(), credentialBinding: binding};
  const actor = {...identity, purpose: "agent" as const, registeredClientId: randomUUID(), agentSessionId: randomUUID()};
  const registered = await consent.register(browser, f.scope.workspaceId, alive); assert.ok(registered?.target);
  const document = {target: registered.target, proof: registered.proof, identity: browser};
  const requested = await consent.execute({version: UI_CONTROL_VERSION, operation: "window.request",
    input: {target: registered.target, taskId: randomUUID(), requestKey: randomUUID()}}, actor, alive);
  assert.ok(requested.ok && requested.value.kind === "request");
  const accepted = await consent.consent(document, requested.value.request.target, "accept", alive); assert.ok(accepted);
  const target = accepted.target; assert.ok(await consent.consent(document, target, "ready", alive));
  const present = (intent: UiSystemPresentationIntent) => consent.execute({version: UI_CONTROL_VERSION, operation: "window.present",
    input: {target, commandId: randomUUID(), intent}}, actor, alive);
  const original = ReadSystemWindowContentsUseCase.prototype.execute;
  let replacements = 0, replacementCalls = 0;
  t.mock.method(ReadSystemWindowContentsUseCase.prototype, "execute", async function(this: ReadSystemWindowContentsUseCase,
    ...args: Parameters<typeof original>) {
    const value = await original.apply(this, args);
    if (value) {
      replacements++;
      t.mock.method(WorkspaceAssetAccessService.prototype, "authorize", async () => {
        replacementCalls++; throw Error("The replaced policy must never run.");
      });
    }
    return value;
  });
  const source = {systemId: f.release.systemId, revisionId: f.release.systemRevisionId};
  assert.deepEqual(await present({...source, action: "open-system"}), {ok: false, code: "headless.forbidden"});
  assert.equal(replacements, 1); assert.equal(replacementCalls, 0);
  assert.equal(f.counters.windows, 0); assert.equal(f.counters.databaseProvision, 0);
  await f.cleanup();
});
