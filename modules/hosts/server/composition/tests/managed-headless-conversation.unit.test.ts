import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { it } from "node:test";
import { createInMemoryStructuredDocumentStore } from "../../../../adapters/persistence/shared";
import { createStructuredOrganizationRepositories } from "../../../../adapters/persistence/organization";
import { createLocalWorkspaceRepository } from "../../../../adapters/persistence/workspace";
import { initializeLocalIdentityProfile } from "../../../../adapters/security/local-identity";
import { createTenantPlacementConfig } from "../../../../contracts/config";
import { normalizeConversationSessionRecord } from "../../../../contracts/conversations";
import { isHeadlessHostIncarnationId } from "../../../../contracts/headless";
import type { OrganizationRequestContext } from "../../../../contracts/organization";
import { createWorkspaceId } from "../../../../contracts/workspace";
import { composeManagedHeadlessConversation, createManagedConversationRuntime, resolveManagedConversationEnablement } from "../composeManagedHeadlessConversation";
import type { PythonRuntimePort } from "../../../../application/ports/runtime";
import { createOrganizationId } from "../../../../contracts/organization";

const forbidden = { ok: false, code: "headless.forbidden" };
it("requires an exact deployment opt-in and verified Managed registrations", () => {
  assert.equal(resolveManagedConversationEnablement(undefined, false), undefined);
  assert.equal(resolveManagedConversationEnablement("0", true), undefined);
  assert.equal(resolveManagedConversationEnablement("1", true), true);
  assert.throws(() => resolveManagedConversationEnablement("1", false), /registrations/);
  for (const value of ["", "true", "yes", 1, true, {}, ["1"]]) {
    assert.throws(() => resolveManagedConversationEnablement(value, true), /bounded switch/);
  }
});
function gate() { let release!: () => void; const promise = new Promise<void>(resolve => { release = resolve; }); return { promise, release }; }

async function fixture() {
  const platform = createInMemoryStructuredDocumentStore();
  const now = "2026-11-28T00:00:00.000Z";
  let id = 0;
  const identity = await initializeLocalIdentityProfile({ documents: platform,
    organizationDisplayName: "Synthetic organization", principalDisplayName: "Synthetic owner",
    now: () => now, createId: () => `synthetic.${++id}` });
  const workspaceId = createWorkspaceId("synthetic-conversation-workspace");
  await createLocalWorkspaceRepository({ rootDirectory: ".", documents: platform.forOrganization(identity.organizationId) })
    .saveWorkspace({ workspaceId, organizationId: identity.organizationId, displayName: "Synthetic workspace", status: "active", createdAt: now, updatedAt: now });
  const hostIncarnationId = "f06f4016-f0ee-43fa-808f-09f815df8d6b";
  assert.ok(isHeadlessHostIncarnationId(hostIncarnationId));
  const input = { workspaceId, planId: "fixture-plan", planRevision: "plan-r1", sessionId: "fixture-session",
    snapshotRevision: "snapshot-r1", key: "a6f56324-2051-462c-b45b-d9b49bf6dd4a", text: "Synthetic input" };
  const reference = { turnId: "fixture-turn", runId: "fixture-run" };
  let session = normalizeConversationSessionRecord({ id: input.sessionId, workspaceId, sourceExecutionPlanId: input.planId,
    executionApprovalId: "fixture-approval", runtimeReferenceId: "fixture-runtime", status: "approved", systemLabel: "Synthetic",
    turnIds: [], blockers: [], diagnostics: [], provenance: [], createdAt: now, updatedAt: now });
  const repositories = createStructuredOrganizationRepositories(platform);
  let context: OrganizationRequestContext | undefined = { organizationId: identity.organizationId, principalId: identity.principalId, requestId: "request-1" };
  let tokenCurrent = true, requestOpen = true, hostOpen = true, keyEnabled = true;
  let revision = input.snapshotRevision, calls = 0, opened = 0, beforeRuntime: boolean | undefined;
  const executeRuntime = gate(), runtimeStarted = gate();
  const registration = { purpose: "agent" as const, organizationId: identity.organizationId, principalId: identity.principalId,
    registeredClientId: "ab186db5-12dc-46bb-bdc0-8d8e5c5fedc0", isCurrent: () => tokenCurrent };
  const makeHost = () => composeManagedHeadlessConversation({ hostIncarnationId, platform, rootDirectory: ".",
    placement: createTenantPlacementConfig(), contexts: { getCurrentOrganizationContext: () => context },
    keys: { async getOrCreate() { return keyEnabled ? {
      fingerprint: (value: string) => createHmac("sha256", "synthetic-nonprivate-key").update(value).digest("hex"),
      isCurrent: async () => keyEnabled,
    } : undefined; }, async replace() {}, async disable() { keyEnabled = false; } },
    readRole: async actor => {
      const member = await repositories.memberships.readMembership(actor);
      return member?.status === "active" ? member.role : undefined;
    },
    getWorkflowMetadata: () => ({ async prepare(id, target, access) {
      assert.equal(id, workspaceId);
      assert.deepEqual(target, { profileId: "builtin.workflow.conversation@1.0.0",
        source: { kind: "reviewed-execution-plan", sourceId: input.planId, sourceRevision: input.planRevision } });
      if (!await access.canRead(id, "reviewed-execution-plan") || !await access.canDiscoverApprovedTurns?.(id)) return { ok: false, code: "headless.forbidden" };
      return { ok: true, value: { profile: { profileId: "builtin.workflow.conversation@1.0.0", source: {
        kind: "reviewed-execution-plan" as const, sourceId: input.planId, sourceRevision: input.planRevision },
      title: "Controlled conversation", availability: "available", blockers: [] },
      snapshotRevision: revision, approvedSessionIds: [input.sessionId], actions: [] } };
    } }),
    openOriginalServices(options) {
      opened++;
      assert.equal(options.actor.organizationId, identity.organizationId);
      assert.equal(options.documents.organizationId, identity.organizationId);
      assert.ok(options.delegatedTurnAdmission);
      return { sessions: { async getConversationSessionById() { return session; } }, submit: { async execute(command, delegation) {
        calls++;
        assert.ok(delegation);
        assert.equal(command.text, input.text);
        const prepared = { workspaceId, planId: input.planId, planRevision: input.planRevision, snapshotRevision: input.snapshotRevision,
          sessionId: input.sessionId, approvalId: "fixture-approval", runtimeReferenceId: "fixture-runtime" };
        assert.equal(await delegation.validate({ ...prepared, phase: "before-record" }), true);
        session = normalizeConversationSessionRecord({ ...session, status: "active", turnIds: [reference.turnId] });
        revision = "snapshot-after-admission";
        assert.equal(await delegation.onAdmitted?.(reference), true);
        runtimeStarted.release();
        await executeRuntime.promise;
        beforeRuntime = await delegation.validate({ ...prepared, phase: "before-runtime", turnId: reference.turnId });
        return { kind: "success", value: { conversationTurnId: reference.turnId, executionRunId: reference.runId, status: "succeeded" } };
      } } };
    },
    isHostCurrent: () => hostOpen,
  });
  const host = makeHost();
  return { host, makeHost, input, reference, registration, executeRuntime, runtimeStarted,
    current: () => requestOpen,
    facts: () => ({ calls, opened, beforeRuntime }),
    setContext: (value: OrganizationRequestContext | undefined) => { context = value; },
    requestContext: (requestId: string) => ({ organizationId: identity.organizationId, principalId: identity.principalId, requestId }),
    expireRequest() { requestOpen = false; tokenCurrent = false; context = undefined; },
    refreshRequest() { requestOpen = true; tokenCurrent = true; context = { organizationId: identity.organizationId, principalId: identity.principalId, requestId: "request-refreshed" }; },
    closeHost() { hostOpen = false; host.stopAdmission(); },
    disableKey() { keyEnabled = false; },
    async suspendMembership() {
      const member = await repositories.memberships.readMembership(identity); assert.ok(member);
      await repositories.memberships.saveMembership({ ...member, status: "suspended" });
    },
  };
}

it("holds the original turn after HTTP/token lifetime, then observes one durable handle across owner restart", async () => {
  const f = await fixture();
  try {
    assert.equal(await f.host.canPrepare(f.input.workspaceId, f.registration, f.current), true);
    assert.deepEqual(await f.host.execute(f.input, f.registration, f.current), { ok: true, value: f.reference });
    await f.runtimeStarted.promise;
    f.expireRequest();
    f.executeRuntime.release();
    await f.host.drain();
    assert.equal(f.facts().beforeRuntime, true);
    f.refreshRequest();
    const restarted = f.makeHost();
    assert.deepEqual(await restarted.execute(f.input, f.registration, f.current), { ok: true, value: f.reference });
    assert.deepEqual(await restarted.execute({ ...f.input, text: "Different synthetic input" }, f.registration, f.current),
      { ok: false, code: "headless.idempotency-conflict" });
    assert.equal(f.facts().calls, 1);
  } finally { f.executeRuntime.release(); await f.host.drain(); }
});

it("rechecks current business permission after acceptance independently of the ended HTTP request", async () => {
  const f = await fixture();
  try {
    assert.equal((await f.host.execute(f.input, f.registration, f.current)).ok, true);
    await f.runtimeStarted.promise;
    f.expireRequest();
    await f.suspendMembership();
    f.executeRuntime.release();
    await f.host.drain();
    assert.equal(f.facts().beforeRuntime, false);
  } finally { f.executeRuntime.release(); await f.host.drain(); }
});

it("refuses absent context, wrong purpose, disabled key and retired host without dispatch", async () => {
  const f = await fixture();
  try {
    f.setContext(undefined);
    assert.deepEqual(await f.host.execute(f.input, f.registration, f.current), forbidden);
    f.refreshRequest();
    assert.deepEqual(await f.host.execute(f.input, { ...f.registration, purpose: "browser" as never }, f.current), forbidden);
    f.disableKey();
    assert.equal(await f.host.canPrepare(f.input.workspaceId, f.registration, f.current), false);
    assert.deepEqual(await f.host.execute(f.input, f.registration, f.current), { ok: false, code: "headless.unavailable" });
    f.closeHost();
    assert.deepEqual(await f.host.execute(f.input, f.registration, f.current), forbidden);
    assert.deepEqual(f.facts(), { calls: 0, opened: 0, beforeRuntime: undefined });
  } finally { f.executeRuntime.release(); await f.host.drain(); }
});

it("rejects malformed input and current membership withdrawal without a new task", async () => {
  const f = await fixture();
  try {
    assert.deepEqual(await f.host.execute({ ...f.input, extra: true }, f.registration, f.current), { ok: false, code: "headless.invalid-request" });
    await f.suspendMembership();
    assert.equal(await f.host.canPrepare(f.input.workspaceId, f.registration, f.current), false);
    assert.deepEqual(await f.host.execute(f.input, f.registration, f.current), forbidden);
    assert.equal(f.facts().calls, 0);
  } finally { f.executeRuntime.release(); await f.host.drain(); }
});

it("refuses promised or truthy nonboolean admission fences without a runtime call", async () => {
  const f = await fixture();
  try {
    for (const check of [() => Promise.reject(new Error("Synthetic async fence")), () => Promise.resolve(true), () => 1]) {
      assert.deepEqual(await f.host.execute(f.input, f.registration, check as never), forbidden);
      assert.deepEqual(await f.host.execute(f.input, { ...f.registration, isCurrent: check as never }, f.current), forbidden);
    }
    assert.equal(f.facts().calls, 0);
  } finally { f.executeRuntime.release(); await f.host.drain(); }
});

function runtimeBoundary(options: { withdraw?: "request" | "host"; afterAck?: boolean } = {}) {
  let request = true, host = true, arm = false, starts = 0, workerStarts = 0;
  const workspaceId = createWorkspaceId("runtime-boundary-workspace");
  const organizationId = createOrganizationId("runtime-boundary-org");
  const command = { requestId: "synthetic-runtime-request", taskType: "conversation-text-generation",
    payload: {}, metadata: { workspaceId, conversationSessionId: "session.synthetic", operation: "conversation.turn.invoke" } };
  const acknowledgement = { requestId: command.requestId, taskType: command.taskType, status: "running", accepted: true } as const;
  const denied = async (): Promise<never> => { assert.fail("No alternate runtime operation is allowed."); };
  const original: PythonRuntimePort = {
    async startTask(input) {
      starts++; assert.equal(input.metadata?.organizationId, organizationId);
      if (options.afterAck) queueMicrotask(() => { request = false; });
      return acknowledgement;
    },
    async getHealthStatus() { return { healthy: true, status: { runtimeId: "python-sidecar", status: "ready" } }; },
    readTaskStatus: denied, getCapabilities: denied, cancelTask: denied, ensureModelDownloaded: denied,
    resolveModelDownloadTaskResult: denied, getModelStatus: denied, unloadModels: denied,
  };
  const runtime = createManagedConversationRuntime({ originalRuntime: original, organizationId, workspaceId, sessionId: "session.synthetic",
    startInstalledWorker: async () => { workerStarts++; }, isHostCurrent: () => host,
    isCurrent: () => {
      const captured = request;
      if (arm) {
        arm = false;
        // Runs after allowed()'s final synchronous read, but before its caller
        // resumes. A fence only inside that async helper misses this withdrawal.
        queueMicrotask(() => { if (options.withdraw === "host") host = false; else request = false; });
      }
      return captured;
    },
    stillAllowed: async () => { arm = options.withdraw !== undefined; return true; },
  });
  return { runtime, command, acknowledgement, facts: () => ({ starts, workerStarts, request, host }) };
}

for (const withdraw of ["request", "host"] as const) for (const effect of ["startup", "task"] as const) {
  it(`refuses queued ${withdraw} withdrawal in the original ${effect} caller continuation`, async () => {
    const f = runtimeBoundary({ withdraw });
    await assert.rejects(effect === "startup" ? f.runtime.getHealthStatus() : f.runtime.startTask(f.command), /scope is unavailable/);
    assert.equal(f.facts().starts, 0); assert.equal(f.facts().workerStarts, 0);
  });
}

it("retains the original runtime acknowledgement after a later request withdrawal", async () => {
  const f = runtimeBoundary({ afterAck: true });
  assert.deepEqual(await f.runtime.startTask(f.command), f.acknowledgement);
  assert.equal(f.facts().request, false);
  assert.equal(f.facts().starts, 1);
});

it("the original runtime boundary rejects foreign task and scope data before any effect", async () => {
  const f = runtimeBoundary();
  for (const command of [{ ...f.command, taskType: "fine-tune" },
    { ...f.command, metadata: { ...f.command.metadata, workspaceId: "foreign-workspace" } },
    { ...f.command, metadata: { ...f.command.metadata, organizationId: "foreign-org" } },
    { ...f.command, metadata: { ...f.command.metadata, conversationSessionId: "foreign-session" } }])
    await assert.rejects(f.runtime.startTask(command), /scope is unavailable/);
  assert.equal(f.facts().starts, 0); assert.equal(f.facts().workerStarts, 0);
});
