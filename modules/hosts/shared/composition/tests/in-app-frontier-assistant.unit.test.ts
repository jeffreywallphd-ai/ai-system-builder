import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test} from "node:test";
import {createInAppAssistantService} from "../../../../application/services/frontier-assistant/in-app-assistant.service";
import type {InAppAssistantCaller} from "../../../../application/ports/frontier-assistant";
import {FRONTIER_ASSISTANT_VERSION as version, createFrontierAssistantRequest, type FrontierAssistantCommand, type FrontierAssistantView} from "../../../../contracts/frontier-assistant";
import {composeAssistantCredentialOwner} from "../composeAssistantCredentialOwner";
import {composeHeadlessHostAutomation} from "../composeHeadlessHostAutomation";
import {captureOriginalHeadlessHostAssembly} from "../originalModelInvocationScope";
import {composeOriginalHeadlessReadLifetime} from "../composeOriginalHeadlessReadLifetime";
import {hostAutomationFixture} from "./headless-host-automation.fixture";

function stream(tool: boolean, text = "Synthetic public answer.", serial = 1) {
  const item = tool ? {id: `function-${serial}`, type: "function_call", name: "aisb_host_describe", call_id: "call-fixture", arguments: "{}", status: "completed"}
    : {id: `message-${serial}`, type: "message", role: "assistant", status: "completed", content: [{type: "output_text", text, annotations: []}]};
  const events = [{type: "response.created", response: {id: `response-${serial}`}},
    {type: "response.output_item.added", output_index: 0, item: {...item, status: "in_progress", ...(tool ? {arguments: ""} : {content: []})}},
    ...(tool ? [{type: "response.function_call_arguments.delta", output_index: 0, item_id: item.id, delta: "{}"},
      {type: "response.function_call_arguments.done", output_index: 0, item_id: item.id, arguments: "{}"}]
      : [{type: "response.content_part.added", output_index: 0, item_id: item.id, content_index: 0, part: {type: "output_text", text: "", annotations: []}},
        {type: "response.output_text.delta", output_index: 0, item_id: item.id, content_index: 0, delta: text},
        {type: "response.output_text.done", output_index: 0, item_id: item.id, content_index: 0, text},
        {type: "response.content_part.done", output_index: 0, item_id: item.id, content_index: 0, part: (item as any).content[0]}]),
    {type: "response.output_item.done", output_index: 0, item},
    {type: "response.completed", response: {id: `response-${serial}`, status: "completed", output: [item]}}];
  return new Response(events.map((event, sequence_number) => `data: ${JSON.stringify({...event, sequence_number})}\n\n`).join(""),
    {headers: {"content-type": "text/event-stream"}});
}
const tick = () => new Promise<void>(done => setImmediate(done));
function fixture() {
  const f = hostAutomationFixture();
  const state = {current: true, allowed: true, keyReads: 0, providerCalls: 0, appCalls: 0, externalCalls: 0, reviews: 0,
    text: "Synthetic public answer.", useTool: true, externalPolicyAllowed: true};
  const credentials = composeAssistantCredentialOwner({async getSecret() {state.keyReads++; return "synthetic-openai-key";},
    async hasSecret() {return true;}, async setSecret() {}, async clearSecret() {}}, {currentScope: () => f.owner.organizationId});
  const assembly = composeHeadlessHostAutomation({...f.options,
    catalog: {async forward() {state.externalCalls++; return {ok: false, code: "headless.forbidden"};}},
    assistant: {credentials, containsProtectedContent: text => text.includes("synthetic-private-source"), policy: async () => state.allowed && state.externalPolicyAllowed,
      async requestReview() {state.reviews++; assert.fail("App approval must not use the external channel.");},
      fetch: async () => {state.providerCalls++; return stream(state.useTool && state.providerCalls === 1, state.text, state.providerCalls);}}});
  const original = captureOriginalHeadlessHostAssembly({headlessHostAutomation: {assembly, registeredClientId: randomUUID()}}, f.options.host.documents)!;
  original.bindOriginalOwners(Object.freeze({async observeOriginalSettlement() {return true;}, isCurrent: () => true}));
  const caller: InAppAssistantCaller = Object.freeze({key: {}, hostIncarnationId: f.owner.hostIncarnationId,
    organizationId: f.owner.organizationId, workspaceId: f.owner.workspaceId, principalId: f.owner.principalId,
    registeredClientId: randomUUID(), isCurrent: () => state.current, authorize: async () => state.allowed});
  const options = {async getDefaultSelection() {return {provider: "openai" as const, modelId: "fixture-model"};},
    forward: async (_caller: InAppAssistantCaller) => composeOriginalHeadlessReadLifetime({originalModelInvocationCapture: assembly.originals}, async () => {
      state.appCalls++; return {ok: false as const, code: "headless.forbidden" as const};})()};
  const factory = original.createInAppSource(options, "controlled-qualification"); assert.ok(factory);
  const service = createInAppAssistantService({hostIncarnationId: f.owner.hostIncarnationId, factory, issueId: randomUUID});
  const execute = (command: Record<string, unknown>, who = caller) => service.execute(createFrontierAssistantRequest(
    {version, workspaceId: caller.workspaceId, ...command} as FrontierAssistantCommand, randomUUID()), who);
  const readUntil = async (sessionId: string, phase: string) => {
    let last: unknown;
    for (let i = 0; i < 100; i++) {const response = await execute({kind: "read", sessionId});
      last = response;
      if (response.ok && response.value.phase === phase) return response.value;
      await tick();}
    assert.fail(`Expected assistant phase ${phase}; synthetic fixture: ${JSON.stringify({last, state})}.`);
  };
  const decide = (view: FrontierAssistantView) => {assert.ok(view.approval); return execute({kind: "decide", sessionId: view.sessionId,
    fingerprint: view.approval.fingerprint, expectedRevision: view.approval.revision, decision: {kind: "approve", mode: "whole-plan"}});};
  return {f, state, original, options, service, execute, caller, readUntil, decide};
}

test("the app uses the original controller, outbound review, provider and Root-forward scope", {timeout: 10000}, async t => {
  const f = fixture(); t.after(() => f.service.close());
  const opened = await f.execute({kind: "open"}); assert.ok(opened.ok); const sessionId = opened.value.sessionId;
  assert.equal(f.state.keyReads, 1); assert.equal(f.state.providerCalls, 0);
  const turnId = randomUUID(); const submitted = await f.execute({kind: "submit", sessionId, turnId, text: "Describe this app."}); assert.ok(submitted.ok);
  const pending = await f.readUntil(sessionId, "approval-required"); assert.equal(f.state.providerCalls, 0);
  assert.equal(pending.approval?.permissions.provider, "openai"); assert.equal((await f.decide(pending)).ok, true);
  const completed = await f.readUntil(sessionId, "idle"); assert.equal(completed.turn?.text, "Synthetic public answer.");
  assert.equal(f.state.providerCalls, 2); assert.equal(f.state.appCalls, 1); assert.equal(f.state.externalCalls, 0); assert.equal(f.state.reviews, 0);
  assert.equal((await f.execute({kind: "submit", sessionId, turnId, text: "Describe this app."})).ok, true);
  assert.equal(f.state.providerCalls, 2); assert.equal(await f.service.observeOriginalSettlement(), true);
});

test("production refuses qualification fetch and app authority cannot impersonate another caller", async t => {
  const f = fixture(); t.after(() => f.service.close());
  assert.equal(f.original.createInAppSource(f.options), undefined);
  const opened = await f.execute({kind: "open"}); assert.ok(opened.ok);
  assert.equal((await f.execute({kind: "read", sessionId: opened.value.sessionId}, {...f.caller, key: {}})).ok, false);
  f.state.current = false;
  assert.equal((await f.execute({kind: "submit", sessionId: opened.value.sessionId, turnId: randomUUID(), text: "Do not send."})).ok, false);
  assert.equal(f.state.providerCalls, 0); assert.equal(f.state.appCalls, 0);
});

test("missing or stale approval never sends, and protected final text is never published", {timeout: 10000}, async t => {
  const f = fixture(); t.after(() => f.service.close()); f.state.useTool = false; f.state.text = "synthetic-openai-key synthetic-private-source";
  const opened = await f.execute({kind: "open"}); assert.ok(opened.ok); const sessionId = opened.value.sessionId;
  await f.execute({kind: "submit", sessionId, turnId: randomUUID(), text: "A public question."});
  const pending = await f.readUntil(sessionId, "approval-required"); assert.ok(pending.approval);
  const stale = await f.execute({kind: "decide", sessionId, fingerprint: pending.approval.fingerprint,
    expectedRevision: pending.approval.revision + 1, decision: {kind: "approve", mode: "whole-plan"}});
  assert.equal(stale.ok, false); assert.equal(f.state.providerCalls, 0);
  assert.equal((await f.decide(pending)).ok, true);
  const denied = await f.readUntil(sessionId, "unconfirmed"); assert.equal(denied.turn?.text, undefined);
  assert.equal(JSON.stringify(denied).includes("synthetic-openai-key"), false);
});

test("the original connected Root selects its actual key and stored policy without inheriting an external client", {timeout: 10000}, async t => {
  const f = fixture(); t.after(() => f.service.close()); f.state.useTool = false; f.state.externalPolicyAllowed = false;
  let keyReads = 0, policyChecks = 0;
  const credentials = composeAssistantCredentialOwner({async getSecret() {keyReads++; return "synthetic-root-original-key";},
    async hasSecret() {return true;}, async setSecret() {}, async clearSecret() {}}, {currentScope: () => f.caller.organizationId});
  const options = {...f.options, credentials, containsProtectedContent: (text: string) => text.includes("root-private-source"),
    async policy(_owner: unknown, target: {scope: {organizationId: string; principalId: string; workspaceId: string}}) {
      policyChecks++; return target.scope.organizationId === f.caller.organizationId && target.scope.principalId === f.caller.principalId && target.scope.workspaceId === f.caller.workspaceId;
    }};
  assert.equal(f.original.createRootInAppSource(options), undefined);
  const factory = f.original.createRootInAppSource(options, "controlled-qualification"); assert.ok(factory);
  assert.equal(f.original.createRootInAppSource(options, "controlled-qualification"), factory);
  assert.equal(f.original.createRootInAppSource({...options}, "controlled-qualification"), undefined);
  const service = createInAppAssistantService({hostIncarnationId: f.caller.hostIncarnationId, factory, issueId: randomUUID});
  t.after(() => service.close());
  const execute = (command: Record<string, unknown>) => service.execute(createFrontierAssistantRequest(
    {version, workspaceId: f.caller.workspaceId, ...command} as FrontierAssistantCommand, randomUUID()), f.caller);
  const opened = await execute({kind: "open"}); assert.ok(opened.ok); const sessionId = opened.value.sessionId;
  assert.equal(keyReads, 1); assert.equal(f.state.keyReads, 0); assert.equal(f.state.providerCalls, 0);
  await execute({kind: "submit", sessionId, turnId: randomUUID(), text: "A public Root request."});
  let pending: FrontierAssistantView | undefined;
  for (let n = 0; n < 100; n++) {const read = await execute({kind: "read", sessionId});
    if (read.ok && read.value.approval) {pending = read.value; break;} await tick();}
  assert.ok(pending?.approval); assert.equal(f.state.providerCalls, 0);
  assert.equal((await execute({kind: "decide", sessionId, fingerprint: pending.approval.fingerprint,
    expectedRevision: pending.approval.revision, decision: {kind: "approve", mode: "whole-plan"}})).ok, true);
  let completed = false;
  for (let n = 0; n < 100; n++) {const read = await execute({kind: "read", sessionId});
    if (read.ok && read.value.phase === "idle") {completed = true; assert.equal(read.value.turn?.text, "Synthetic public answer."); break;} await tick();}
  assert.equal(completed, true); assert.ok(policyChecks > 0); assert.equal(f.state.providerCalls, 1);
  assert.equal(f.state.keyReads, 0); assert.equal(f.state.externalCalls, 0); assert.equal(f.state.reviews, 0);
});

test("Root configuration is fixed, closed and screened before any public open", async t => {
  for (const value of ["synthetic-root-original-key", "root-private-source", "synthetic-private-source"]) {
    const f = fixture(); t.after(() => f.service.close()); let reads = 0;
    const credentials = composeAssistantCredentialOwner({async getSecret() {reads++; return "synthetic-root-original-key";},
      async hasSecret() {return true;}, async setSecret() {}, async clearSecret() {}}, {currentScope: () => f.caller.organizationId});
    const options = {...f.options, credentials, async getDefaultSelection() {return {provider: "openai" as const, modelId: value};},
      containsProtectedContent: (text: string) => text.includes("root-private-source"), policy: async () => true};
    assert.equal(f.original.createRootInAppSource({...options, endpoint: "https://example.invalid"} as any, "controlled-qualification"), undefined);
    const factory = f.original.createRootInAppSource(options, "controlled-qualification"); assert.ok(factory);
    const service = createInAppAssistantService({hostIncarnationId: f.caller.hostIncarnationId, factory, issueId: randomUUID}); t.after(() => service.close());
    const reply = await service.execute(createFrontierAssistantRequest({version, kind: "open", workspaceId: f.caller.workspaceId}, randomUUID()), f.caller);
    assert.equal(reply.ok, false); assert.doesNotMatch(JSON.stringify(reply), new RegExp(value));
    assert.equal(reads, 1); assert.equal(f.state.keyReads, 0); assert.equal(f.state.providerCalls, 0); assert.equal(f.state.appCalls, 0);
  }
});
