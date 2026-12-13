import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {createHeadlessToolBroker} from "../../../../adapters/transport/headless-mcp/createHeadlessToolBroker";
import {createHeadlessUserInputService} from "../../../../application/services/headless-user-input/headless-user-input.service";
import {createInAppAssistantService} from "../../../../application/services/frontier-assistant/in-app-assistant.service";
import type {HeadlessToolBrokerPort, HeadlessToolCallContext} from "../../../../application/ports/headless-tools";
import type {InAppAssistantCaller} from "../../../../application/ports/frontier-assistant";
import {HEADLESS_USER_INPUT_VERSION as version, type HeadlessPlanReviewDecisionChoice} from "../../../../contracts/headless";
import {ASSISTANT_PROVIDER_KEY_SETTINGS} from "../../../../contracts/settings";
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
  assert.deepEqual(JSON.parse(reply.resultJson), {ok: true, version, inputResponse: {target: question.question.target, status: "answered",
    values: [{fieldId: "licenses", value: "all"}]}});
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

function stream(serial: number, tool = serial === 1, call = ask) {
  const text = "The original input status was received.";
  const item = tool ? {id: `question-call-${serial}`, type: "function_call", name: call.name, call_id: `input-call-${serial}`, arguments: call.argumentsJson, status: "completed"}
    : {id: `message-${serial}`, type: "message", role: "assistant", status: "completed", content: [{type: "output_text", text, annotations: []}]};
  const events = [{type: "response.created", response: {id: `response-${serial}`}},
    {type: "response.output_item.added", output_index: 0, item: {...item, status: "in_progress", ...(tool ? {arguments: ""} : {content: []})}},
    ...(tool ? [{type: "response.function_call_arguments.delta", output_index: 0, item_id: item.id, delta: call.argumentsJson},
      {type: "response.function_call_arguments.done", output_index: 0, item_id: item.id, arguments: call.argumentsJson}] :
      [{type: "response.content_part.added", output_index: 0, item_id: item.id, content_index: 0, part: {type: "output_text", text: "", annotations: []}},
        {type: "response.output_text.delta", output_index: 0, item_id: item.id, content_index: 0, delta: text},
        {type: "response.output_text.done", output_index: 0, item_id: item.id, content_index: 0, text},
        {type: "response.content_part.done", output_index: 0, item_id: item.id, content_index: 0, part: {type: "output_text", text, annotations: []}}]),
    {type: "response.output_item.done", output_index: 0, item},
    {type: "response.completed", response: {id: `response-${serial}`, status: "completed", output: [item]}}];
  return new Response(events.map((event, sequence_number) => `data: ${JSON.stringify({...event, sequence_number})}\n\n`).join(""), {headers: {"content-type": "text/event-stream"}});
}
function rootFixture(textForm = false, lazy = false) {
  const f = hostAutomationFixture(), state = {current: true, allowed: true, now: 1000, providers: 0, external: 0, templates: 0, askUntil: 1,
    bodies: [] as {input: {type?: string; call_id?: string; output?: string}[]}[]};
  const templateId = textForm ? "system-details" as const : "data-licenses" as const;
  const call = {name: ask.name, argumentsJson: JSON.stringify({templateId})};
  const proposal = textForm ? {kind: "form", purpose: "configuration", title: "Name the system", explanation: "This prepares a draft and grants no permission.",
    fields: [{id: "name", kind: "text", label: "System name", required: true, minLength: 1, maxLength: 100}]} : form();
  const credentials = composeAssistantCredentialOwner({async getSecret() {return "synthetic-root-question-key";}, async hasSecret() {return true;},
    async setSecret() {}, async clearSecret() {}}, {currentScope: () => f.owner.organizationId});
  const assembly = composeHeadlessHostAutomation({...f.options, catalog: {async forward() {state.external++; return {ok: false, code: "headless.forbidden"};}},
    assistant: {credentials, containsProtectedContent: () => false, policy: async () => true, async requestReview() {assert.fail("Use the original app approval channel.");},
      now: () => state.now, fetch: async (_url, request) => {
        assert.equal(typeof request?.body, "string"); state.bodies.push(JSON.parse(request!.body as string));
        return stream(++state.providers, state.providers <= state.askUntil, call);
      }}});
  const original = captureOriginalHeadlessHostAssembly({headlessHostAutomation: {assembly, registeredClientId: randomUUID()}}, f.documents)!;
  original.bindOriginalOwners(Object.freeze({async observeOriginalSettlement() {return true;}, isCurrent: () => true}));
  const caller: InAppAssistantCaller = Object.freeze({key: {}, hostIncarnationId: f.owner.hostIncarnationId, organizationId: f.owner.organizationId,
    workspaceId: f.owner.workspaceId, principalId: f.owner.principalId, registeredClientId: randomUUID(), isCurrent: () => state.current, authorize: async () => true});
  const options = {credentials, containsProtectedContent: (text: string) => text.includes("synthetic-private-source"), policy: async () => state.allowed,
    async getDefaultSelection() {return {provider: "openai" as const, modelId: "fixture-model"};},
    async forward() {assert.fail("A local question must not use another backend executor."); return {ok: false, code: "headless.forbidden"} as const;},
    ...(lazy ? {async questionTemplateResolver(who: InAppAssistantCaller, id: string, active: HeadlessToolCallContext) {
      assert.equal(who, caller); assert.equal(id, templateId); assert(active.isCurrent());
      assert(state.providers > 0, "Metadata reads start inside the actual tool call, after the provider asks.");
      state.templates++; return {id: templateId, proposal};
    }} : {questionTemplates(who: InAppAssistantCaller) {assert.equal(who.workspaceId, caller.workspaceId); assert.equal(who.registeredClientId, caller.registeredClientId);
      state.templates++; return [{id: templateId, proposal}];}})};
  const factory = original.createRootInAppSource(options, "controlled-qualification"); assert.ok(factory);
  const service = createInAppAssistantService({hostIncarnationId: f.owner.hostIncarnationId, factory, issueId: randomUUID});
  const execute = (command: Record<string, unknown>, actor = caller) => service.execute(createFrontierAssistantRequest(
    {version: FRONTIER_ASSISTANT_VERSION, workspaceId: caller.workspaceId, ...command} as FrontierAssistantCommand, randomUUID()), actor);
  async function until(sessionId: string, predicate: (view: FrontierAssistantView) => boolean) {
    const end = Date.now() + 5000; let last = "none";
    while (Date.now() < end) {const response = await execute({kind: "read", sessionId});
      last = response.ok ? `${response.value.phase}:${response.value.turn?.phase}:${response.value.turn?.code}` : "read-unavailable";
      if (response.ok && predicate(response.value)) return response.value;
      await new Promise<void>(resolve => setTimeout(resolve, 5));}
    assert.fail(`The original app did not reach the expected feature state (${last}).`);
  }
  const decide = (view: FrontierAssistantView, decision: HeadlessPlanReviewDecisionChoice = {kind: "approve", mode: "whole-plan"}) => {
    assert.ok(view.approval); return execute({kind: "decide", sessionId: view.sessionId,
      fingerprint: view.approval.fingerprint, expectedRevision: view.approval.revision, decision});};
  return {f, state, credentials, assembly, original, service, caller, execute, until, decide};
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

async function openQuestion(f: ReturnType<typeof rootFixture>, each = false) {
  const opened = await f.execute({kind: "open"}); assert.ok(opened.ok);
  const sessionId = opened.value.sessionId, turnId = randomUUID();
  assert.equal((await f.execute({kind: "submit", sessionId, turnId, text: "Ask for the missing information."})).ok, true);
  const initial = await f.until(sessionId, view => !!view.approval);
  assert.equal((await f.decide(initial, each ? {kind: "approve", mode: "each-change", step: 1} : {kind: "approve", mode: "whole-plan"})).ok, true);
  const view = await f.until(sessionId, value => value.phase === "input-required"); assert.ok(view.question);
  return {sessionId, turnId, question: view.question.question, initial};
}

async function closeQuestion(f: ReturnType<typeof rootFixture>) {
  f.service.close();
  for (let index = 0; index < 50 && !await f.service.observeOriginalSettlement(); index++) await tick();
  assert.equal(await f.service.observeOriginalSettlement(), true);
}

test("the recorded answer resumes the same approved conversation and leaves public receipts values-free", {timeout: 20000}, async t => {
  const f = rootFixture(); t.after(() => closeQuestion(f)); const original = await openQuestion(f);
  const values = [{fieldId: "licenses", value: "all"}], answer = {version, target: original.question.target, kind: "answer", values};
  const recorded = await f.execute({kind: "answer-question", sessionId: original.sessionId, answer});
  assert.ok(recorded.ok); assert.equal(recorded.value.questionReceipt?.kind, "recorded");
  assert.equal(JSON.stringify(recorded.value.questionReceipt).includes('"values"'), false);
  const completed = await f.until(original.sessionId, view => view.turn?.phase === "completed");
  assert.equal(completed.turn?.turnId, original.turnId); assert.equal(completed.phase, "idle");
  assert.equal(f.state.providers, 2); assert.equal(f.state.templates, 1); assert.equal(f.state.external, 0);
  const output = f.state.bodies[1].input.filter(item => item.type === "function_call_output");
  assert.equal(output.length, 1); assert.equal(output[0].call_id, "input-call-1");
  assert.deepEqual(JSON.parse(output[0].output!), {ok: true, version, inputResponse: {target: original.question.target, status: "answered", values}});
});

test("the actual Root lazy resolver performs no metadata read on ordinary chat turns", {timeout: 20000}, async t => {
  const f = rootFixture(false, true); f.state.askUntil = 0; t.after(() => closeQuestion(f));
  const opened = await f.execute({kind: "open"}); assert(opened.ok); const sessionId = opened.value.sessionId;
  assert.equal(f.state.templates, 0);
  assert((await f.execute({kind: "submit", sessionId, turnId: randomUUID(), text: "Explain the app."})).ok);
  const review = await f.until(sessionId, view => !!view.approval); assert.equal(f.state.templates, 0);
  assert((await f.decide(review)).ok);
  await f.until(sessionId, view => view.turn?.phase === "completed");
  assert.equal(f.state.providers, 1); assert.equal(f.state.templates + f.state.external, 0);
});

test("the actual Root resolves one original question lazily and resumes the same approved turn", {timeout: 20000}, async t => {
  const f = rootFixture(false, true); t.after(() => closeQuestion(f)); const original = await openQuestion(f);
  assert.equal(f.state.templates, 1); assert.equal(await f.service.observeOriginalSettlement(), false);
  assert((await f.execute({kind: "answer-question", sessionId: original.sessionId, answer: {version, target: original.question.target,
    kind: "answer", values: [{fieldId: "licenses", value: "open"}]}})).ok);
  await f.until(original.sessionId, view => view.turn?.phase === "completed");
  assert.equal(f.state.providers, 2); assert.equal(f.state.templates, 1); assert.equal(f.state.external, 0);
});

test("an original question cannot retire while its lazy metadata read is still pending", async () => {
  const f = hostAutomationFixture(), store = createHeadlessUserInputService({now: () => 1000, issueId: randomUUID});
  const {automationId: _automation, ...scopeOwner} = f.owner;
  let finish!: (value: undefined) => void;
  const runtime = composeInAppQuestionTurn({store, owner: {...scopeOwner, key: {}, sessionId: randomUUID(), turnId: randomUUID(), deadline: 4000},
    broker: createHeadlessToolBroker({}), templates: [], resolveTemplate: () => new Promise(resolve => {finish = resolve;}), now: () => 1000})!;
  assert(runtime); const invocation = runtime.prepare(ask, control())!; const result = invocation.invoke(); await tick();
  assert.equal(await invocation.isSettled(), false); runtime.withdraw();
  assert.equal(await invocation.isSettled(), false, "Closing metadata ownership cannot prove original read completion.");
  finish(undefined); assert.equal((await result).kind, "not-dispatched"); assert.equal(await invocation.isSettled(), true); store.close();
});

test("each-change sharing pauses the exact recorded answer and replay cannot create another continuation", {timeout: 20000}, async t => {
  const f = rootFixture(); t.after(() => closeQuestion(f)); const original = await openQuestion(f, true);
  const answer = {version, target: original.question.target, kind: "answer", values: [{fieldId: "licenses", value: "open"}]};
  assert.equal((await f.execute({kind: "answer-question", sessionId: original.sessionId, answer})).ok, true);
  const sharing = await f.until(original.sessionId, view => !!view.approval && view.approval.step === 2); assert.ok(sharing.approval);
  assert.equal(f.state.providers, 1); assert.equal(sharing.approval.inputKind, "tool-result");
  assert.equal(sharing.approval.fingerprint, original.initial.approval!.fingerprint);
  assert.equal(sharing.approval.permissions.maximumProviderCalls, 8); assert.equal(sharing.approval.permissions.maximumTurnDurationMs, 60000);
  const retry = await f.execute({kind: "answer-question", sessionId: original.sessionId, answer});
  assert.ok(retry.ok); assert.equal(retry.value.questionReceipt?.kind, "replayed"); assert.equal(f.state.providers, 1);
  assert.equal((await f.decide(sharing, {kind: "approve", mode: "each-change", step: 2})).ok, true);
  await f.until(original.sessionId, view => view.turn?.phase === "completed"); assert.equal(f.state.providers, 2);
});

test("denied answer sharing sends no second provider request", {timeout: 20000}, async t => {
  const f = rootFixture(); t.after(() => closeQuestion(f)); const original = await openQuestion(f, true);
  assert.equal((await f.execute({kind: "answer-question", sessionId: original.sessionId,
    answer: {version, target: original.question.target, kind: "answer", values: [{fieldId: "licenses", value: "all"}]}})).ok, true);
  const sharing = await f.until(original.sessionId, view => view.approval?.step === 2);
  assert.equal((await f.decide(sharing, {kind: "deny"})).ok, true);
  await f.until(original.sessionId, view => view.turn?.phase === "failed");
  assert.equal(f.state.providers, 1); assert.equal(f.state.bodies.length, 1);
});

test("private-source text and the actual captured credential cannot enter answer continuation", {timeout: 20000}, async () => {
  for (const value of ["synthetic-private-source", "synthetic-root-question-key"]) {
    const f = rootFixture(true);
    try {
      const original = await openQuestion(f);
      const result = await f.execute({kind: "answer-question", sessionId: original.sessionId,
        answer: {version, target: original.question.target, kind: "answer", values: [{fieldId: "name", value}]}});
      assert.ok(result.ok); assert.equal(JSON.stringify(result.value.questionReceipt).includes(value), false);
      await f.until(original.sessionId, view => view.turn?.phase === "failed");
      assert.equal(f.state.providers, 1); assert.equal(f.state.bodies.length, 1);
    } finally {await closeQuestion(f);}
  }
});

test("changed actor, key, policy and Stop withhold a queued answer transfer", {timeout: 30000}, async () => {
  for (const mode of ["actor", "key", "policy", "stop"] as const) {
    const f = rootFixture();
    try {
      const original = await openQuestion(f, true);
      assert.equal((await f.execute({kind: "answer-question", sessionId: original.sessionId,
        answer: {version, target: original.question.target, kind: "answer", values: [{fieldId: "licenses", value: "all"}]}})).ok, true);
      const sharing = await f.until(original.sessionId, view => view.approval?.step === 2);
      if (mode === "actor") f.state.current = false;
      if (mode === "key") await f.credentials.setSecret(ASSISTANT_PROVIDER_KEY_SETTINGS.openai, "synthetic-replacement-key");
      if (mode === "policy") f.state.allowed = false;
      if (mode === "stop") assert.equal((await f.execute({kind: "stop", sessionId: original.sessionId})).ok, true);
      const decision = await f.decide(sharing, {kind: "approve", mode: "each-change", step: 2});
      assert.equal(decision.ok, false, mode);
      for (let index = 0; index < 10; index++) await tick();
      assert.equal(f.state.providers, 1, mode); assert.equal(f.state.bodies.length, 1, mode);
    } finally {await closeQuestion(f);}
  }
});

test("the original native deadline abort prevents a queued answer transfer", {timeout: 20000}, async t => {
  const nativeTimer = globalThis.setTimeout, deadlines: (() => void)[] = [];
  const timer = t.mock.method(globalThis, "setTimeout", ((callback: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) => {
    if (ms === 60000 && args.length === 0) deadlines.push(callback);
    return Reflect.apply(nativeTimer, globalThis, [callback, ms, ...args]);
  }) as unknown as typeof setTimeout);
  const f = rootFixture(); t.after(async () => {timer.mock.restore(); await closeQuestion(f);});
  const original = await openQuestion(f, true); timer.mock.restore();
  assert.ok(deadlines.length >= 1 && deadlines.length <= 4);
  assert.equal((await f.execute({kind: "answer-question", sessionId: original.sessionId,
    answer: {version, target: original.question.target, kind: "answer", values: [{fieldId: "licenses", value: "all"}]}})).ok, true);
  const sharing = await f.until(original.sessionId, view => view.approval?.step === 2);
  // Trigger the callbacks installed by this actual source, rather than moving
  // its unrelated wall clock. This supplies cancellation, never cleanup proof.
  for (const expire of deadlines) expire();
  await f.decide(sharing, {kind: "approve", mode: "each-change", step: 2});
  await f.until(original.sessionId, view => !!view.turn && !["queued", "running"].includes(view.turn.phase));
  assert.equal(f.state.providers, 1); assert.equal(f.state.bodies.length, 1);
});

test("question cancellation resumes as cancellation data without answer values or an action grant", {timeout: 20000}, async t => {
  const f = rootFixture(); t.after(() => closeQuestion(f)); const original = await openQuestion(f);
  const recorded = await f.execute({kind: "answer-question", sessionId: original.sessionId,
    answer: {version, target: original.question.target, kind: "cancel"}});
  assert.ok(recorded.ok); assert.equal(recorded.value.questionReceipt?.status, "cancelled");
  await f.until(original.sessionId, view => view.turn?.phase === "completed");
  const output = f.state.bodies[1].input.find(item => item.type === "function_call_output")!;
  assert.deepEqual(JSON.parse(output.output!), {ok: true, version, inputResponse: {target: original.question.target, status: "cancelled"}});
  assert.equal(f.state.providers, 2); assert.equal(f.state.external, 0);
});

test("a conflicting answer cannot alter the exact original input queued for sharing", {timeout: 20000}, async t => {
  const f = rootFixture(); t.after(() => closeQuestion(f)); const original = await openQuestion(f, true);
  const values = [{fieldId: "licenses", value: "open"}];
  assert.equal((await f.execute({kind: "answer-question", sessionId: original.sessionId,
    answer: {version, target: original.question.target, kind: "answer", values}})).ok, true);
  const sharing = await f.until(original.sessionId, view => view.approval?.step === 2);
  assert.equal((await f.execute({kind: "answer-question", sessionId: original.sessionId,
    answer: {version, target: original.question.target, kind: "answer", values: [{fieldId: "licenses", value: "all"}]}})).ok, false);
  assert.equal(f.state.providers, 1);
  assert.equal((await f.decide(sharing, {kind: "approve", mode: "each-change", step: 2})).ok, true);
  await f.until(original.sessionId, view => view.turn?.phase === "completed");
  const output = f.state.bodies[1].input.find(item => item.type === "function_call_output")!;
  assert.deepEqual(JSON.parse(output.output!).inputResponse.values, values); assert.equal(f.state.providers, 2);
});

test("repeated questions retain the original deadline and exhaust its existing call budget", {timeout: 30000}, async t => {
  const f = rootFixture(); f.state.askUntil = 8; t.after(() => closeQuestion(f)); const original = await openQuestion(f);
  let question = original.question; const requests = new Set<string>();
  for (let step = 1; step <= 7; step++) {
    assert.equal(question.target.sessionId, original.sessionId); assert.equal(question.target.turnId, original.turnId);
    assert.equal(question.target.revision, step); assert.equal(question.expiresAt, 61000);
    assert.equal(requests.has(question.target.requestId), false); requests.add(question.target.requestId);
    f.state.now += 100;
    assert.equal((await f.execute({kind: "answer-question", sessionId: original.sessionId,
      answer: {version, target: question.target, kind: "answer", values: [{fieldId: "licenses", value: "open"}]}})).ok, true);
    if (step < 7) {const next = await f.until(original.sessionId, view => view.question?.state === "pending" && view.question.question.target.revision === step + 1);
      assert.ok(next.question); question = next.question.question;}
  }
  const limited = await f.until(original.sessionId, view => view.turn?.phase === "failed");
  assert.equal(limited.turn?.code, "assistant.limit"); assert.equal(f.state.providers, 8);
  assert.equal(f.state.templates, 1); assert.equal(f.state.external, 0); assert.equal(requests.size, 7);
});
