import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {createHeadlessToolBroker} from "../../../../adapters/transport/headless-mcp/createHeadlessToolBroker";
import {createHeadlessUserInputService} from "../../../../application/services/headless-user-input/headless-user-input.service";
import {createInAppAssistantService} from "../../../../application/services/frontier-assistant/in-app-assistant.service";
import type {HeadlessToolBrokerPort, HeadlessToolCallContext} from "../../../../application/ports/headless-tools";
import type {InAppAssistantCaller} from "../../../../application/ports/frontier-assistant";
import {HEADLESS_USER_INPUT_VERSION as version} from "../../../../contracts/headless";
import {FRONTIER_ASSISTANT_VERSION, createFrontierAssistantRequest, type FrontierAssistantCommand, type FrontierAssistantView} from "../../../../contracts/frontier-assistant";
import {composeInAppQuestionTurn, composeInAppQuestionToolView} from "../composeInAppQuestionTurn";
import {composeOriginalModelInvocationScope, captureOriginalHeadlessHostAssembly} from "../originalModelInvocationScope";
import {composeHeadlessHostAutomation} from "../composeHeadlessHostAutomation";
import {composeAssistantCredentialOwner} from "../composeAssistantCredentialOwner";
import {hostAutomationFixture} from "./headless-host-automation.fixture";

const tick = () => new Promise<void>(resolve => setImmediate(resolve));
const control = (): HeadlessToolCallContext => ({signal: new AbortController().signal, isCurrent: () => true});
const ask = {name: "aisb_request_user_input", argumentsJson: JSON.stringify({templateId: "data-licenses"})};
const form = () => ({kind: "form", purpose: "preferences", title: "Choose data licenses",
  explanation: "This prepares a draft and grants no collection permission.", fields: [
    {id: "licenses", label: "Sources for the draft", kind: "choice", required: true,
      choices: [{id: "open", label: "Open licenses only"}, {id: "all", label: "All sources with license labels"}], default: "open"}]});

test("the app metadata view adds one card while preserving the original external catalog", async () => {
  const original = createHeadlessToolBroker({guides: {overview: "Public guidance. ".repeat(100)}, forward: async () => ({ok: false, code: "headless.forbidden"})});
  let current = true; const view = composeInAppQuestionToolView(original, () => current)!;
  assert.equal(view.listTools()!.length, original.listTools()!.length + 1);
  assert(!original.listTools()!.some(tool => tool.name === ask.name));
  const result = view.describe({toolNames: [ask.name, "aisb_host_describe"], guideIds: ["overview"]})!;
  assert.deepEqual(result.tools.map(tool => tool.name), [ask.name, "aisb_host_describe"]);
  assert.deepEqual(result.guides, original.describe({toolNames: [], guideIds: ["overview"]})!.guides);
  assert.deepEqual(await view.call({name: "aisb_host_describe", argumentsJson: "{}"}, control()),
    {kind: "reply", resultJson: JSON.stringify({ok: false, code: "headless.forbidden"}), isError: true});
  current = false; assert.equal(view.listTools(), undefined); assert.equal((await view.call(ask, control())).kind, "not-dispatched");
});

test("the registered original local wait never certifies another unfinished participant", async () => {
  const f = hostAutomationFixture(), state = {current: true, nativeDone: false};
  const store = createHeadlessUserInputService({now: () => 1000, issueId: randomUUID});
  const {automationId: _automation, ...scopeOwner} = f.owner;
  const base = createHeadlessToolBroker({}), owner = {...scopeOwner, key: {}, sessionId: randomUUID(), turnId: randomUUID(), deadline: 4000,
    isCurrent: () => state.current};
  const runtime = composeInAppQuestionTurn({store, owner, broker: base, templates: [{id: "data-licenses", proposal: form()}], now: () => 1000})!;
  let scope!: ReturnType<typeof composeOriginalModelInvocationScope>;
  const original: HeadlessToolBrokerPort = {...base, async call(request, active) {
    const local = runtime.prepare(request, active); assert.ok(local);
    // Controlled negative-path participant: no model/worker is started here.
    assert.equal(scope.retainOriginalInvocation({async invoke() {assert.fail("An existing participant cannot be restarted.");},
      async isSettled() {return state.nativeDone;}}), true);
    assert.equal(scope.retainOriginalInvocation(local), true); return local.invoke();
  }};
  scope = composeOriginalModelInvocationScope(original);
  const invocation = scope.tools.prepare(ask, control())!; assert.ok(invocation); const pending = invocation.invoke(); await tick();
  assert.equal(await invocation.isSettled(), false);
  const question = runtime.read(control()); assert.equal(question.kind, "pending"); if (question.kind !== "pending") throw Error("Missing original question.");
  assert.equal(runtime.submit({version, target: question.question.target, kind: "answer", values: [{fieldId: "licenses", value: "all"}]}, control()).kind, "recorded");
  const reply = await pending; assert.equal(reply.kind, "reply"); if (reply.kind !== "reply") throw Error("Missing local response.");
  assert.deepEqual(JSON.parse(reply.resultJson), {ok: true, version, inputResponse: {target: question.question.target, status: "answered"}});
  assert.equal(reply.resultJson.includes('"values"'), false);
  assert.equal(await invocation.isSettled(), false, "A completed question cannot close the other original participant.");
  state.nativeDone = true; assert.equal(await invocation.isSettled(), true);
  state.current = false; assert.equal(await invocation.isSettled(), true, "Physical completion is independent of old business authority.");
  runtime.withdraw(); store.close();
});

test("cancellation and withdrawal finish only their own wait, without another executor", async () => {
  for (const mode of ["cancel", "withdraw", "abort"] as const) {
    const f = hostAutomationFixture(), store = createHeadlessUserInputService({now: () => 1000, issueId: randomUUID});
    const {automationId: _automation, ...scopeOwner} = f.owner;
    const runtime = composeInAppQuestionTurn({store, owner: {...scopeOwner, key: {}, sessionId: randomUUID(), turnId: randomUUID(), deadline: 4000},
      broker: createHeadlessToolBroker({}), templates: [{id: "data-licenses", proposal: form()}], now: () => 1000})!;
    assert.ok(runtime); const abort = new AbortController(), active = {signal: abort.signal, isCurrent: () => true};
    const invocation = runtime.prepare(ask, active)!; assert.ok(invocation);
    const result = invocation.invoke(); await tick(); assert.equal(await invocation.isSettled(), false);
    assert.equal(runtime.prepare(ask, active), undefined, "A pending original wait cannot be replaced.");
    const question = runtime.read(active); assert.equal(question.kind, "pending"); if (question.kind !== "pending") throw Error("No original question.");
    if (mode === "cancel") assert.equal(runtime.submit({version, target: question.question.target, kind: "cancel"}, active).kind, "recorded");
    if (mode === "withdraw") runtime.withdraw();
    if (mode === "abort") abort.abort();
    const outcome = await result;
    if (mode === "cancel") {assert.equal(outcome.kind, "reply"); if (outcome.kind === "reply") assert.equal(JSON.parse(outcome.resultJson).inputResponse.status, "cancelled");}
    else assert.equal(outcome.kind, "unconfirmed");
    assert.equal(await invocation.isSettled(), true, mode); runtime.withdraw(); store.close();
  }
});

test("question retirement cannot hide an unacknowledged observer cleanup", async () => {
  const f = hostAutomationFixture(), store = createHeadlessUserInputService({now: () => 1000, issueId: randomUUID});
  const {automationId: _automation, ...scopeOwner} = f.owner;
  const wrapped = {close: store.close, bind(owner: Parameters<typeof store.bind>[0]) {
    const original = store.bind(owner)!;
    return Object.freeze({...original, observeChanges(listener: () => void) {
      const dispose = original.observeChanges!(listener)!;
      return () => {dispose(); throw Error("Synthetic lost cleanup acknowledgement.");};
    }});
  }};
  const runtime = composeInAppQuestionTurn({store: wrapped, owner: {...scopeOwner, key: {}, sessionId: randomUUID(), turnId: randomUUID(), deadline: 4000},
    broker: createHeadlessToolBroker({}), templates: [{id: "data-licenses", proposal: form()}], now: () => 1000})!;
  const active = control(), invocation = runtime.prepare(ask, active)!, result = invocation.invoke(); await tick();
  const question = runtime.read(active); assert.equal(question.kind, "pending"); if (question.kind !== "pending") throw Error("No original question.");
  runtime.submit({version, target: question.question.target, kind: "cancel"}, active);
  assert.equal((await result).kind, "unconfirmed"); assert.equal(await invocation.isSettled(), false);
  runtime.withdraw(); assert.equal(await invocation.isSettled(), false);
  assert.equal(runtime.prepare(ask, active), undefined); store.close();
});

function currentnessFixture() {
  const f = hostAutomationFixture(), state = {current: true, clocks: 0, revokeAt: Infinity, action: () => {}};
  const store = createHeadlessUserInputService({now: () => 1000, issueId: randomUUID});
  const {automationId: _automation, ...scopeOwner} = f.owner;
  const abort = new AbortController(), active = {signal: abort.signal, isCurrent: () => true};
  const runtime = composeInAppQuestionTurn({store, owner: {...scopeOwner, key: {}, sessionId: randomUUID(), turnId: randomUUID(),
    deadline: 4000, isCurrent: () => state.current}, broker: createHeadlessToolBroker({}),
    templates: [{id: "data-licenses", proposal: form()}], now: () => {if (++state.clocks === state.revokeAt) state.action(); return 1000;}})!;
  assert.ok(runtime); return {state, store, runtime, abort, active};
}

test("a clock callback cannot authorize preparation after actor withdrawal, native abort or local close", () => {
  for (const mode of ["actor", "abort", "close"] as const) {
    const f = currentnessFixture();
    f.state.action = () => {if (mode === "actor") f.state.current = false; if (mode === "abort") f.abort.abort(); if (mode === "close") f.runtime.withdraw();};
    f.state.revokeAt = f.state.clocks + 1;
    assert.equal(f.runtime.prepare(ask, f.active), undefined, mode);
    f.runtime.withdraw(); f.store.close();
  }
});

test("final-clock withdrawal withholds the actual owner's last read and the local resolved result", async () => {
  for (const stage of ["read", "resolve"] as const) {
    async function run(revokeAt = Infinity) {
      const f = currentnessFixture(); f.state.revokeAt = revokeAt; f.state.action = () => {f.state.current = false;};
      const invocation = f.runtime.prepare(ask, f.active)!; assert.ok(invocation); const pending = invocation.invoke(); await tick();
      const question = f.runtime.read(f.active); assert.equal(question.kind, "pending"); if (question.kind !== "pending") throw Error("No question.");
      let kind: string;
      if (stage === "read") kind = f.runtime.read(f.active).kind;
      else {f.runtime.submit({version, target: question.question.target, kind: "answer", values: [{fieldId: "licenses", value: "all"}]}, f.active); kind = (await pending).kind;}
      const clocks = f.state.clocks, revoked = !f.state.current;
      f.runtime.withdraw(); await pending; assert.equal(await invocation.isSettled(), true); f.store.close();
      return {kind, clocks, revoked};
    }
    // Select the last actual clock callback, rather than hard-coding internal
    // call counts. The second run changes authority at that exact source fence.
    const baseline = await run(); assert.equal(baseline.kind, stage === "read" ? "pending" : "reply");
    const withdrawn = await run(baseline.clocks); assert.equal(withdrawn.revoked, true);
    assert.equal(withdrawn.kind, stage === "read" ? "unavailable" : "unconfirmed", stage);
  }
});

function stream(serial: number) {
  const tool = serial === 1, text = "The original input status was received.";
  const item = tool ? {id: "question-call", type: "function_call", name: ask.name, call_id: "input-call", arguments: ask.argumentsJson, status: "completed"}
    : {id: `message-${serial}`, type: "message", role: "assistant", status: "completed", content: [{type: "output_text", text, annotations: []}]};
  const events = [{type: "response.created", response: {id: `response-${serial}`}},
    {type: "response.output_item.added", output_index: 0, item: {...item, status: "in_progress", ...(tool ? {arguments: ""} : {content: []})}},
    ...(tool ? [{type: "response.function_call_arguments.delta", output_index: 0, item_id: item.id, delta: ask.argumentsJson},
      {type: "response.function_call_arguments.done", output_index: 0, item_id: item.id, arguments: ask.argumentsJson}] :
      [{type: "response.content_part.added", output_index: 0, item_id: item.id, content_index: 0, part: {type: "output_text", text: "", annotations: []}},
        {type: "response.output_text.delta", output_index: 0, item_id: item.id, content_index: 0, delta: text},
        {type: "response.output_text.done", output_index: 0, item_id: item.id, content_index: 0, text},
        {type: "response.content_part.done", output_index: 0, item_id: item.id, content_index: 0, part: {type: "output_text", text, annotations: []}}]),
    {type: "response.output_item.done", output_index: 0, item},
    {type: "response.completed", response: {id: `response-${serial}`, status: "completed", output: [item]}}];
  return new Response(events.map((event, sequence_number) => `data: ${JSON.stringify({...event, sequence_number})}\n\n`).join(""), {headers: {"content-type": "text/event-stream"}});
}
function rootFixture() {
  const f = hostAutomationFixture(), state = {current: true, now: 1000, providers: 0, external: 0, templates: 0};
  const credentials = composeAssistantCredentialOwner({async getSecret() {return "synthetic-root-question-key";}, async hasSecret() {return true;},
    async setSecret() {}, async clearSecret() {}}, {currentScope: () => f.owner.organizationId});
  const assembly = composeHeadlessHostAutomation({...f.options, catalog: {async forward() {state.external++; return {ok: false, code: "headless.forbidden"};}},
    assistant: {credentials, containsProtectedContent: () => false, policy: async () => true, async requestReview() {assert.fail("Use the original app approval channel.");},
      now: () => state.now, fetch: async () => stream(++state.providers)}});
  const original = captureOriginalHeadlessHostAssembly({headlessHostAutomation: {assembly, registeredClientId: randomUUID()}}, f.documents)!;
  original.bindOriginalOwners(Object.freeze({async observeOriginalSettlement() {return true;}, isCurrent: () => true}));
  const caller: InAppAssistantCaller = Object.freeze({key: {}, hostIncarnationId: f.owner.hostIncarnationId, organizationId: f.owner.organizationId,
    workspaceId: f.owner.workspaceId, principalId: f.owner.principalId, registeredClientId: randomUUID(), isCurrent: () => state.current, authorize: async () => true});
  const options = {credentials, containsProtectedContent: () => false, policy: async () => true,
    async getDefaultSelection() {return {provider: "openai" as const, modelId: "fixture-model"};},
    async forward() {assert.fail("A local question must not use another backend executor."); return {ok: false, code: "headless.forbidden"} as const;},
    questionTemplates(who: InAppAssistantCaller) {assert.equal(who.workspaceId, caller.workspaceId); assert.equal(who.registeredClientId, caller.registeredClientId);
      state.templates++; return [{id: "data-licenses" as const, proposal: form()}];}};
  const factory = original.createRootInAppSource(options, "controlled-qualification"); assert.ok(factory);
  const service = createInAppAssistantService({hostIncarnationId: f.owner.hostIncarnationId, factory, issueId: randomUUID});
  const execute = (command: Record<string, unknown>, actor = caller) => service.execute(createFrontierAssistantRequest(
    {version: FRONTIER_ASSISTANT_VERSION, workspaceId: caller.workspaceId, ...command} as FrontierAssistantCommand, randomUUID()), actor);
  async function until(sessionId: string, predicate: (view: FrontierAssistantView) => boolean) {
    for (let index = 0; index < 100; index++) {const response = await execute({kind: "read", sessionId});
      if (response.ok && predicate(response.value)) return response.value; await tick();}
    assert.fail("The original app did not reach the expected feature state.");
  }
  const decide = (view: FrontierAssistantView) => {assert.ok(view.approval); return execute({kind: "decide", sessionId: view.sessionId,
    fingerprint: view.approval.fingerprint, expectedRevision: view.approval.revision, decision: {kind: "approve", mode: "whole-plan"}});};
  return {f, state, assembly, original, service, caller, execute, until, decide};
}

test("the real controlled Root/app path keeps one original provider call and reservation while awaiting input", {timeout: 20000}, async t => {
  const f = rootFixture(); t.after(() => f.service.close());
  const opened = await f.execute({kind: "open"}); assert.ok(opened.ok); const sessionId = opened.value.sessionId, turnId = randomUUID();
  assert.equal(f.state.providers + f.state.templates, 0);
  await f.execute({kind: "submit", sessionId, turnId, text: "Ask for my missing input."});
  const review = await f.until(sessionId, view => !!view.approval); assert.equal(f.state.providers, 0); assert.equal((await f.decide(review)).ok, true);
  const view = await f.until(sessionId, current => current.phase === "input-required"); assert.equal(view.question?.state, "pending"); assert.ok(view.question);
  const question = view.question.question;
  assert.equal(question.target.sessionId, sessionId); assert.equal(question.target.turnId, turnId); assert.equal(question.target.clientId, f.caller.registeredClientId);
  assert.equal(question.expiresAt, 61000); assert.equal(f.state.providers, 1); assert.equal(f.state.templates, 1); assert.equal(f.state.external, 0);
  assert.equal(await f.service.observeOriginalSettlement(), false);
  const other = f.assembly.createExternalClient({...f.f.owner, automationId: randomUUID(), registeredClientId: randomUUID()})!; assert.ok(other);
  assert.deepEqual(await other.call({name: "aisb_host_describe", argumentsJson: "{}"}, control()), {kind: "not-dispatched", code: "headless.busy"});
  const invalid = await f.execute({kind: "answer-question", sessionId, answer: {version, target: question.target, kind: "answer", values: []}});
  assert.equal(invalid.ok, false); assert.equal(f.state.providers, 1);
  const answer = await f.execute({kind: "answer-question", sessionId,
    answer: {version, target: question.target, kind: "answer", values: [{fieldId: "licenses", value: "all"}]}});
  assert.ok(answer.ok); assert.equal(answer.value.questionReceipt?.kind, "recorded"); assert.equal(answer.value.questionReceipt?.status, "answered");
  assert.equal(JSON.stringify(answer.value.questionReceipt).includes('"values"'), false);
  // Task12 owns answer-value continuation. This task proves the actual wait,
  // authenticated submission and original cleanup, not supplier compatibility.
  f.service.close(); for (let index = 0; index < 20 && !await f.service.observeOriginalSettlement(); index++) await tick();
  assert.equal(await f.service.observeOriginalSettlement(), true); assert.equal(f.state.external, 0);
});
