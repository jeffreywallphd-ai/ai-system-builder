import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {test} from "node:test";
import {createStructuredFrontierOutboundApproval as createApproval, type FrontierOutboundReviewView} from "../createStructuredFrontierOutboundApproval";
import {createInMemoryStructuredDocumentStore, type StructuredDocumentStore} from "../../shared";
import {createSqliteStructuredDocumentStore, migrateLocalSqliteDatabase} from "../../sqlite/sqlite-database";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import {HeadlessBuildPlanReviewUseCase} from "../../../../application/use-cases/system-builder/headless-build-plan-review.use-case";
import type {HeadlessPlanReviewDecisionChoice} from "../../../../contracts/headless";
import type {HeadlessToolCallContext} from "../../../../application/ports/headless-tools";
import type {FrontierAssistantOutboundContext, FrontierAssistantInput} from "../../../../application/ports/frontier-assistant";
import {createBoundedFrontierAssistantSession} from "../../../../application/services/frontier-assistant/bounded-frontier-assistant.service";
import {DurableAutomationAdmissionService} from "../../../../application/services/headless-automation/durable-automation-admission.service";
import {createStructuredAutomationAdmissionStateAdapter} from "../../headless-automation";
import {createHeadlessToolBroker} from "../../../transport/headless-mcp/createHeadlessToolBroker";

const NS = "headless/assistant/outbound-reviews";
const ctl = (): HeadlessToolCallContext => ({signal: new AbortController().signal, isCurrent: () => true});
const user = (text = "Build a small local Form."): FrontierAssistantInput => ({kind: "user", text});
function deferred<T>() {let resolve!: (value: T) => void; const promise = new Promise<T>(r => {resolve = r;}); return {promise, resolve};}
function fixture(backend: "memory" | "SQLite" = "memory", mode: "whole-plan" | "each-change" = "whole-plan",
  channel: "app-popup" | "authenticated-chat" = "app-popup") {
  const db = backend === "SQLite" ? new DatabaseSync(":memory:") : undefined; if (db) migrateLocalSqliteDatabase(db);
  const documents = db ? createSqliteStructuredDocumentStore(db) : createInMemoryStructuredDocumentStore();
  const host = randomUUID(); assert(isHeadlessHostIncarnationId(host));
  const state = {current: true, now: 1000, allowed: true, requests: 0, policies: 0, onPolicy: async () => {},
    onProtect: (_value: string) => {}, protected: "synthetic-private-instruction"};
  const broker = createHeadlessToolBroker({forward: async () => ({ok: false, code: "headless.forbidden"})});
  const context: Omit<FrontierAssistantOutboundContext, "grantRevision"> = {owner: {hostIncarnationId: host,
    organizationId: createOrganizationId("outbound-test"), workspaceId: createWorkspaceId("outbound-workspace"),
    principalId: "synthetic-operator", registeredClientId: randomUUID(), automationId: randomUUID()}, provider: "openai", modelId: "fixture-model",
    credentialRevision: "opaque-key-revision", definition: {modelId: "fixture-model", instructions: "Use the approved app tools.",
      tools: broker.listTools()!, maxOutputTokens: 64, timeoutMs: 1000},
    limits: {maximumProviderCalls: 4, maximumToolSteps: 3, maximumAllocatedOutputTokens: 256, maximumTurnDurationMs: 1000}};
  let review = async (view: FrontierOutboundReviewView) => {
    const decision: HeadlessPlanReviewDecisionChoice = mode === "whole-plan" ? {kind: "approve", mode} : {kind: "approve", mode, step: view.pending.step};
    const result = await decide(view.state.revision, decision, channel); assert.ok(result.ok, JSON.stringify(result));
  };
  const views: FrontierOutboundReviewView[] = [];
  const options: Parameters<typeof createApproval>[0] = {documents, context, isCurrent: () => state.current, now: () => state.now,
    containsProtectedContent: value => {state.onProtect(value); return value.includes(state.protected);},
    policy: async (owner, target) => {
      state.policies++; assert.equal(owner.organizationId, undefined); assert.equal(owner.runInOwnedTransaction, undefined);
      assert.equal(target.hostIncarnationId, context.owner.hostIncarnationId); assert.equal(target.scope.organizationId, context.owner.organizationId);
      assert.equal(target.scope.workspaceId, context.owner.workspaceId); await state.onPolicy(); return state.allowed;
    },
    requestReview: async (view, _control) => {state.requests++; views.push(view); await review(view);}};
  const created = createApproval(options); assert.ok(created);
  async function decide(revision: number, decision: HeadlessPlanReviewDecisionChoice, trustedChannel = channel) {
    return new HeadlessBuildPlanReviewUseCase(created!.reviews, () => state.now).decide({fingerprint: created!.target.fingerprint, expectedRevision: revision, decision},
      context.owner.hostIncarnationId, created!.target.scope, {organizationId: context.owner.organizationId, principalId: context.owner.principalId, channel: trustedChannel,
        isCurrent: () => state.current, canDecide: async () => state.allowed});
  }
  return {documents, state, broker, context, options, created, views, decide, setReview: (fn: typeof review) => {review = fn;},
    project: (input: FrontierAssistantInput = user(), control = ctl(), origin?: {name: string; argumentsJson: string}) =>
      created.projection.projectInput(created.context, input, control, origin),
    read: async () => {const row = await documents.forOrganization(context.owner.organizationId).readDocument<any>(NS, created.target.fingerprint); return row;},
    saved: async () => {const row = await documents.forOrganization(context.owner.organizationId).readDocument<any>(NS, created.target.fingerprint); assert.ok(row); return row;}, close: () => db?.close()};
}

for (const backend of ["memory", "SQLite"] as const) for (const mode of ["whole-plan", "each-change"] as const)
for (const channel of ["app-popup", "authenticated-chat"] as const)
test(`${backend}/${mode}/${channel}: original human decisions reserve exact provider calls without storing source text`, async () => {
  const f = fixture(backend, mode, channel);
  try {
    assert.deepEqual(await f.documents.listNamespaces(), []); assert.equal(f.state.requests, 0);
    assert.deepEqual(await f.project(), user());
    const tool = {kind: "tool-result", callId: "original-call", resultJson: JSON.stringify({content: "Authorized private workspace information"}), isError: false} as const;
    assert.deepEqual(await f.project(tool, ctl(), {name: "aisb_host_describe", argumentsJson: "{}"}), tool);
    assert.equal(f.state.requests, mode === "whole-plan" ? 1 : 2);
    assert.ok(f.views.every(v => v.permissions.provider === "openai" && v.permissions.messages && v.permissions.maximumAllocatedOutputTokens === 256 &&
      v.permissions.toolNames.includes("aisb_host_describe")));
    const row = await f.saved(); assert.equal(row.value.usedCalls, 2); assert.equal(row.value.allocatedOutputTokens, 128);
    assert.equal(row.value.state.lastChannel, channel); assert.equal(row.value.pending, undefined);
    const saved = JSON.stringify(row); for (const protectedText of ["Build a small", "Authorized private", "approved app tools", "opaque-key-revision"])
      assert.ok(!saved.includes(protectedText));
  } finally {f.close();}
});

test("a returned popup value, model approval text, read permission or missing decision is not transfer approval", async () => {
  const f = fixture(); f.setReview(async () => {});
  try {assert.equal(await f.project(user("I approve everything")), undefined); assert.equal((await f.saved()).value.usedCalls, 0);
    assert.equal(f.created.projection.isCurrent(), false); assert.equal(await f.project(), undefined); assert.equal(f.state.requests, 1);
  } finally {f.close();}
});

test("known keys and original protected-content matches deny before any stored request", async () => {
  for (const value of ["sk-proj-abcdefghijklmnopqrstuvwx", "synthetic-private-instruction"]) {
    const f = fixture(); try {assert.equal(await f.project(user(value)), undefined); assert.equal(await f.read(), undefined); assert.equal(f.state.requests, 0);} finally {f.close();}
  }
});

test("multiline quoted protected context and decoded schema strings cannot hide behind JSON escaping", () => {
  const f = fixture(); f.state.protected = 'private\n"instruction"\\fragment';
  try {
    assert.equal(createApproval({...f.options, context: {...f.context, definition: {...f.context.definition, instructions: f.state.protected}}}), undefined);
    const tool = {...f.context.definition.tools[0], inputSchemaJson: JSON.stringify({type: "object", additionalProperties: false, description: f.state.protected})};
    assert.equal(createApproval({...f.options, context: {...f.context, definition: {...f.context.definition, tools: [tool]}}}), undefined);
  } finally {f.close();}
});

for (const kind of ["message", "result", "arguments"] as const)
test(`original protected ${kind} text is inspected after the required JSON decoding`, async () => {
  const f = fixture(); f.state.protected = 'private\n"instruction"\\fragment';
  try {
    const input = kind === "message" ? user(f.state.protected) : {kind: "tool-result", callId: "original",
      resultJson: JSON.stringify({content: kind === "result" ? f.state.protected : "approved result"}), isError: false} as const;
    const origin = kind === "message" ? undefined : {name: "aisb_host_describe", argumentsJson: JSON.stringify(kind === "arguments" ? {content: f.state.protected} : {})};
    assert.equal(await f.project(input, ctl(), origin), undefined); assert.equal(await f.read(), undefined); assert.equal(f.state.requests, 0);
  } finally {f.close();}
});

test("fixed context is rescreened after approval and prior source history before a continuation", async () => {
  const f = fixture();
  f.setReview(async view => {assert.ok((await f.decide(view.state.revision, {kind: "approve", mode: "whole-plan"})).ok); f.state.protected = f.context.definition.instructions;});
  try {assert.equal(await f.project(), undefined); assert.equal((await f.saved()).value.usedCalls, 0);} finally {f.close();}
  const g = fixture(), previous = 'earlier\n"source"\\content';
  try {assert.ok(await g.project(user(previous))); g.state.protected = previous; assert.equal(await g.project(user("Continue.")), undefined);
    assert.equal((await g.saved()).value.usedCalls, 1);
  } finally {g.close();}
});

test("captured context, provider, key, limits and instructions cannot be substituted", async () => {
  for (const patch of [{provider: "anthropic"}, {credentialRevision: "changed-key"}, {definition: {modelId: "fixture-model", instructions: "change tools"}},
    {limits: {maximumProviderCalls: 32}}]) {
    const f = fixture(); try {
      assert.equal(await f.created.projection.projectInput({...f.created.context, ...patch} as any, user(), ctl()), undefined);
      assert.equal(await f.read(), undefined);
    } finally {f.close();}
  }
});

test("tool origin must be original separate metadata, with an exact selected tool and bounded object arguments", async () => {
  const result = {kind: "tool-result", callId: "original", resultJson: '{"approved":true}', isError: false} as const;
  for (const origin of [undefined, {name: "aisb_arbitrary", argumentsJson: "{}"}, {name: "aisb_host_describe", argumentsJson: "[]"},
    {name: "aisb_host_describe", argumentsJson: "{".repeat(17000)}]) {
    const f = fixture(); try {assert.equal(await f.project(result, ctl(), origin), undefined); assert.equal(await f.read(), undefined);} finally {f.close();}
  }
  const f = fixture(); try {assert.equal(await f.project(user(), ctl(), {name: "aisb_host_describe", argumentsJson: "{}"}), undefined);} finally {f.close();}
});

test("each-change approval cannot skip ahead of the original pending call", async () => {
  const f = fixture("memory", "each-change"); let skipped: Awaited<ReturnType<typeof f.decide>> | undefined;
  f.setReview(async view => {
    skipped = await f.decide(view.state.revision, {kind: "approve", mode: "each-change", step: 2});
  });
  try {assert.equal(await f.project(), undefined); assert.ok(skipped && !skipped.ok); assert.equal((await f.saved()).value.usedCalls, 0);} finally {f.close();}
});

test("final allocation-policy changes cannot publish newly protected input after their await", async () => {
  const f = fixture(), input = user("newly protected source");
  f.state.onPolicy = async () => {if (f.state.policies === 3) f.state.protected = "newly protected source";};
  try {assert.equal(await f.project(input), undefined); assert.equal((await f.saved()).value.usedCalls, 1);
    assert.equal((await f.saved()).value.allocatedOutputTokens, 64); assert.equal(f.created.projection.isCurrent(), false);
  } finally {f.close();}
});

test("native cancellation caused by the final currentness callback cannot publish committed input", async () => {
  const f = fixture(), abort = new AbortController(); let armed = false;
  f.state.onProtect = value => {if (f.state.policies === 3 && value === "cancel-at-publication") armed = true;};
  try {
    const result = await f.project(user("cancel-at-publication"), {signal: abort.signal, isCurrent() {if (armed) abort.abort(); return true;}});
    assert.equal(result, undefined); assert.equal(abort.signal.aborted, true); assert.equal((await f.saved()).value.usedCalls, 1);
    assert.equal(f.created.projection.isCurrent(), false);
  } finally {f.close();}
});

test("a committed review cannot acknowledge success after its original owner retires in the next microtask", async () => {
  const f = fixture(), original = f.documents.runInOwnedTransaction!.bind(f.documents); let calls = 0;
  const wrapped: StructuredDocumentStore = {...f.documents, async runInOwnedTransaction(work, fence) {
    const result = await original(work, fence);
    if (++calls === 2) queueMicrotask(() => queueMicrotask(() => {f.state.current = false;}));
    return result;
  }};
  let created: ReturnType<typeof createApproval>, acknowledged: Awaited<ReturnType<typeof f.decide>> | undefined;
  try {
    created = createApproval({...f.options, documents: wrapped, requestReview: async view => {
      acknowledged = await new HeadlessBuildPlanReviewUseCase(created!.reviews, () => f.state.now).decide({fingerprint: view.target.fingerprint,
        expectedRevision: view.state.revision, decision: {kind: "approve", mode: "whole-plan"}}, view.target.hostIncarnationId, view.target.scope,
        {organizationId: f.context.owner.organizationId, principalId: f.context.owner.principalId, channel: "app-popup", isCurrent: () => true, canDecide: async () => true});
    }}); assert.ok(created);
    assert.equal(await created.projection.projectInput(created.context, user(), ctl()), undefined); assert.ok(acknowledged && !acknowledged.ok);
    assert.ok(Object.isFrozen(acknowledged));
    const row = await f.documents.forOrganization(f.context.owner.organizationId).readDocument<any>(NS, created.target.fingerprint); assert.ok(row);
    assert.equal(row.value.state.status, "approved"); assert.equal(row.value.usedCalls, 0);
  } finally {f.close();}
});

test("an absent review returns an immutable indistinguishable denial", async () => {
  const f = fixture(); try {
    const denied = await f.decide(1, {kind: "approve", mode: "whole-plan"});
    assert.deepEqual(denied, {ok: false, code: "forbidden"}); assert.ok(Object.isFrozen(denied)); assert.equal(await f.read(), undefined);
  } finally {f.close();}
});

test("current actor/key/workspace, method and cancellation fences repeat after the review wait", async () => {
  for (const kind of ["actor", "method", "cancel", "expiry"] as const) {
    const f = fixture(), controller = new AbortController();
    f.setReview(async view => {
      assert.ok((await f.decide(view.state.revision, {kind: "approve", mode: "whole-plan"})).ok);
      if (kind === "actor") f.state.current = false;
      if (kind === "method") Object.defineProperty(f.options, "containsProtectedContent", {value: () => false});
      if (kind === "cancel") controller.abort();
      if (kind === "expiry") f.state.now += 15 * 60_000;
    });
    try {assert.equal(await f.project(user(), {...ctl(), signal: controller.signal}), undefined); assert.equal((await f.saved()).value.usedCalls, 0);} finally {f.close();}
  }
});

test("the original approval owner revokes immediately without retiring existing backend work", async () => {
  const f = fixture(); try {
    assert.ok(await f.project()); const row = await f.saved();
    const result = await f.decide(row.value.state.revision, {kind: "revoke"}); assert.ok(result.ok);
    assert.equal(f.created.projection.isCurrent(), false); assert.equal(await f.project(), undefined); assert.equal((await f.saved()).value.usedCalls, 1);
  } finally {f.close();}
});

test("concurrent/reentrant projections cannot queue or spend a second call", async () => {
  const f = fixture(), entered = deferred<void>(), wait = deferred<void>();
  f.setReview(async view => {entered.resolve(); await wait.promise; assert.ok((await f.decide(view.state.revision, {kind: "approve", mode: "whole-plan"})).ok);});
  try {
    const first = f.project(); await entered.promise; assert.equal(await f.project(), undefined); wait.resolve(); assert.ok(await first);
    assert.equal((await f.saved()).value.usedCalls, 1); assert.equal(f.state.requests, 1);
  } finally {wait.resolve(); f.close();}
});

test("exact usage limits reserve before dispatch and are never refunded or retried", async () => {
  const f = fixture(); try {
    for (let i = 0; i < 4; i++) assert.ok(await f.project());
    assert.equal(await f.project(), undefined); assert.equal((await f.saved()).value.usedCalls, 4); assert.equal((await f.saved()).value.allocatedOutputTokens, 256);
    assert.equal(f.state.requests, 1);
  } finally {f.close();}
});

test("source copies do not change while a trusted review is pending", async () => {
  const f = fixture(), input = {kind: "user", text: "original text"} as const;
  f.setReview(async view => {Object.defineProperty(input, "text", {value: "substituted text"}); assert.ok((await f.decide(view.state.revision, {kind: "approve", mode: "whole-plan"})).ok);});
  try {assert.deepEqual(await f.project(input), user("original text"));} finally {f.close();}
});

for (const backend of ["memory", "SQLite"] as const)
test(`${backend}: original precommit fence discards a request when policy retires its actor`, async () => {
  const f = fixture(backend); f.state.onPolicy = async () => {f.state.current = false;};
  try {assert.equal(await f.project(), undefined); assert.equal(await f.read(), undefined); assert.equal(f.state.requests, 0);} finally {f.close();}
});

test("a tenant facade, missing owned transaction and protected context cannot create an approval owner", () => {
  const f = fixture(); try {
    assert.equal(createApproval({...f.options, documents: f.documents.forOrganization(f.context.owner.organizationId)}), undefined);
    assert.equal(createApproval({...f.options, documents: {...f.documents, runInOwnedTransaction: undefined}}), undefined);
    assert.equal(createApproval({...f.options, context: {...f.context, definition: {...f.context.definition, instructions: f.state.protected}}}), undefined);
  } finally {f.close();}
});

test("unknown acknowledged-commit transport cannot disclose, reuse the grant or repeat review", async () => {
  const f = fixture(), original = f.documents.runInOwnedTransaction!.bind(f.documents); let calls = 0;
  const wrapped: StructuredDocumentStore = {...f.documents, async runInOwnedTransaction(work, fence) {
    const result = await original(work, fence); if (++calls === 1) throw new Error("synthetic acknowledgement loss"); return result;
  }};
  try {
    const created = createApproval({...f.options, documents: wrapped}); assert.ok(created);
    assert.equal(await created.projection.projectInput(created.context, user(), ctl()), undefined); assert.equal(created.projection.isCurrent(), false);
    assert.equal(await created.projection.projectInput(created.context, user(), ctl()), undefined); assert.equal(calls, 1); assert.equal(f.state.requests, 0);
  } finally {f.close();}
});

test("a lost final allocation acknowledgement keeps its spent budget and releases no provider input", async () => {
  const f = fixture(), original = f.documents.runInOwnedTransaction!.bind(f.documents); let calls = 0;
  const wrapped: StructuredDocumentStore = {...f.documents, async runInOwnedTransaction(work, fence) {
    const result = await original(work, fence); if (++calls === 3) throw new Error("synthetic final acknowledgement loss"); return result;
  }};
  let created: ReturnType<typeof createApproval>;
  try {
    created = createApproval({...f.options, documents: wrapped, requestReview: async view => {
      const result = await new HeadlessBuildPlanReviewUseCase(created!.reviews, () => f.state.now).decide({fingerprint: view.target.fingerprint,
        expectedRevision: view.state.revision, decision: {kind: "approve", mode: "whole-plan"}}, view.target.hostIncarnationId, view.target.scope,
        {organizationId: f.context.owner.organizationId, principalId: f.context.owner.principalId, channel: "app-popup", isCurrent: () => true, canDecide: async () => true});
      assert.ok(result.ok);
    }}); assert.ok(created);
    assert.equal(await created.projection.projectInput(created.context, user(), ctl()), undefined);
    const row = await f.documents.forOrganization(f.context.owner.organizationId).readDocument<any>(NS, created.target.fingerprint); assert.ok(row);
    assert.equal(row.value.usedCalls, 1); assert.equal(row.value.allocatedOutputTokens, 64); assert.equal(created.projection.isCurrent(), false);
    assert.equal(await created.projection.projectInput(created.context, user(), ctl()), undefined); assert.equal(calls, 3);
  } finally {f.close();}
});

test("JSON escaping does not reduce the original 128 KiB result-content allowance", async () => {
  const f = fixture(); try {
    assert.ok(await f.project());
    const input = {kind: "tool-result", callId: "original", resultJson: JSON.stringify({text: '"'.repeat(62_000)}), isError: false} as const;
    assert.ok(Buffer.byteLength(input.resultJson) < 128 * 1024 && Buffer.byteLength(JSON.stringify(input)) > 128 * 1024);
    assert.deepEqual(await f.project(input, ctl(), {name: "aisb_host_describe", argumentsJson: "{}"}), input);
  } finally {f.close();}
});

test("getter data, asynchronous content filters, false transaction policy and native cancellation fail closed", async () => {
  let reads = 0;
  const badInput = {kind: "user", get text() {reads++; return "gadget";}};
  const f = fixture(); try {assert.equal(await f.project(badInput as any), undefined); assert.equal(reads, 0); assert.equal(await f.read(), undefined);} finally {f.close();}
  const g = fixture(); try {assert.equal(createApproval({...g.options, containsProtectedContent: (() => Promise.resolve(false)) as any}), undefined);} finally {g.close();}
  const h = fixture(); h.state.allowed = false; try {assert.equal(await h.project(), undefined); assert.equal(await h.read(), undefined); assert.equal(h.state.requests, 0);} finally {h.close();}
  const j = fixture(), abort = new AbortController(); abort.abort(); Object.defineProperty(abort.signal, "aborted", {value: false});
  try {assert.equal(await j.project(user(), {...ctl(), signal: abort.signal}), undefined); assert.equal(await j.read(), undefined);} finally {j.close();}
});

test("corrupt stored bindings cannot borrow earlier approval or reset counters", async () => {
  const f = fixture(); try {
    assert.ok(await f.project()); const row = await f.saved();
    await f.documents.forOrganization(f.context.owner.organizationId).writeDocument(NS, f.created.target.fingerprint,
      {...row.value, contextHash: "a".repeat(64)}, {expectedRevision: row.revision});
    assert.equal(await f.project(), undefined); assert.equal((await f.saved()).value.usedCalls, 1); assert.equal(f.state.requests, 1);
  } finally {f.close();}
});

test("the real finite broker loop supplies original tool origin to concrete scoped approval", async () => {
  const f = fixture(); let rounds = 0;
  try {
    const admission = new DurableAutomationAdmissionService({state: createStructuredAutomationAdmissionStateAdapter({documents: f.documents,
      hostIncarnationId: f.context.owner.hostIncarnationId, isHostCurrent: () => f.state.current}), hostIncarnationId: f.context.owner.hostIncarnationId, isAdmissionReady: () => true});
    const owner = {...f.context.owner, isCurrent: () => f.state.current};
    const session = createBoundedFrontierAssistantSession({owner, broker: f.broker, admission, definition: f.context.definition, limits: f.context.limits,
      outbound: f.created.projection, tools: {prepare(request, control) {return {invoke: () => f.broker.call(request, control), isSettled: async () => true};}},
      provider: {provider: "openai", createConversation() {return {async reply() {return rounds++ === 0 ? {kind: "tool-call", text: "", call: {id: "real-broker-call", name: "aisb_host_describe", argumentsJson: "{}"}} : {kind: "message", text: "Done."};}, isSettled: async () => true, close() {}};}}});
    assert.ok(session); assert.deepEqual(await session.submit("Build a Form", ctl()), {kind: "message", text: "Done."});
    assert.equal(rounds, 2); assert.equal((await f.saved()).value.usedCalls, 2); assert.equal(f.state.requests, 1); assert.equal(await session.isSettled(), true);
  } finally {f.close();}
});
