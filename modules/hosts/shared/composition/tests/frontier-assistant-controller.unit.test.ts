import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test as nodeTest} from "node:test";
import {composeFrontierAssistantController, composeFrontierAssistantSessionBoundary, type PreparedFrontierAssistant} from "../composeFrontierAssistantController";
import {composeAssistantCredentialOwner} from "../composeAssistantCredentialOwner";
import {composeHeadlessHostAutomation} from "../composeHeadlessHostAutomation";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createStructuredAutomationAdmissionStateAdapter} from "../../../../adapters/persistence/headless-automation";
import {DurableAutomationAdmissionService} from "../../../../application/services/headless-automation/durable-automation-admission.service";
import {createHeadlessToolBroker} from "../../../../adapters/transport/headless-mcp/createHeadlessToolBroker";
import {HeadlessBuildPlanReviewUseCase} from "../../../../application/use-cases/system-builder/headless-build-plan-review.use-case";
import {ASSISTANT_PROVIDER_KEY_SETTINGS as keys, type AssistantProvider} from "../../../../contracts/settings";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import type {HeadlessAutomationOwner} from "../../../../application/ports/headless-automation";
import type {FrontierAssistantSession, FrontierAssistantSessionOutcome} from "../../../../application/ports/frontier-assistant";
import type {HeadlessToolCallContext} from "../../../../application/ports/headless-tools";
import type {FrontierOutboundReviewView} from "../../../../adapters/persistence/frontier-assistant/createStructuredFrontierOutboundApproval";

type Event = Record<string, unknown>;
const test = (name: string, run: () => void | Promise<void>) => nodeTest(name, {timeout: 10_000}, run);
const control = () => ({signal: new AbortController().signal, isCurrent: () => true});
function deferred<T>() {let resolve!: (v: T) => void; const promise = new Promise<T>(r => {resolve = r;}); return {promise, resolve};}
function protocol(provider: AssistantProvider, tool: boolean, serial = 1): Response {
  const text = "The original app denied the action; no change was made.", name = "aisb_host_describe";
  let events: Event[];
  if (provider === "openai") {
    const item = tool ? {id: `function-${serial}`, type: "function_call", name, call_id: "call-fixture", arguments: "{}", status: "completed"}
      : {id: `message-${serial}`, type: "message", role: "assistant", status: "completed", content: [{type: "output_text", text, annotations: []}]};
    events = [{type: "response.created", response: {id: `response-${serial}`}},
      {type: "response.output_item.added", output_index: 0, item: {...item, status: "in_progress", ...(tool ? {arguments: ""} : {content: []})}},
      ...(tool ? [{type: "response.function_call_arguments.delta", output_index: 0, item_id: item.id, delta: "{}"},
        {type: "response.function_call_arguments.done", output_index: 0, item_id: item.id, arguments: "{}"}]
        : [{type: "response.content_part.added", output_index: 0, item_id: item.id, content_index: 0, part: {type: "output_text", text: "", annotations: []}},
          {type: "response.output_text.delta", output_index: 0, item_id: item.id, content_index: 0, delta: text},
          {type: "response.output_text.done", output_index: 0, item_id: item.id, content_index: 0, text},
          {type: "response.content_part.done", output_index: 0, item_id: item.id, content_index: 0, part: (item as any).content[0]}]),
      {type: "response.output_item.done", output_index: 0, item},
      {type: "response.completed", response: {id: `response-${serial}`, status: "completed", output: [item]}}];
    events = events.map((e, sequence_number) => ({...e, sequence_number}));
  } else if (provider === "anthropic") {
    events = [{type: "message_start", message: {id: `msg-${serial}`, type: "message", role: "assistant", content: [], stop_reason: null}},
      {type: "content_block_start", index: 0, content_block: tool ? {type: "tool_use", id: "call-fixture", name, input: {}} : {type: "text", text: ""}},
      {type: "content_block_delta", index: 0, delta: tool ? {type: "input_json_delta", partial_json: "{}"} : {type: "text_delta", text}},
      {type: "content_block_stop", index: 0}, {type: "message_delta", delta: {stop_reason: tool ? "tool_use" : "end_turn"}, usage: {output_tokens: 12}}, {type: "message_stop"}];
  } else {
    events = [{event_type: "interaction.created", interaction: {id: `v1_${serial}`, status: "in_progress", object: "interaction"}},
      {event_type: "step.start", index: 0, step: tool ? {type: "function_call", id: "call-fixture", name, arguments: {}} : {type: "model_output"}},
      {event_type: "step.delta", index: 0, delta: tool ? {type: "arguments_delta", arguments: "{}"} : {type: "text", text}},
      {event_type: "step.stop", index: 0}, {event_type: "interaction.completed", interaction: {id: `v1_${serial}`, status: tool ? "requires_action" : "completed", object: "interaction"}}, {event_type: "done"}];
  }
  const raw = events.map(e => e.event_type === "done" ? "event: done\ndata: [DONE]\n\n"
    : `event: ${e.type ?? e.event_type}\ndata: ${JSON.stringify(e)}\n\n`).join("");
  return new Response(raw, {headers: {"Content-Type": "text/event-stream"}});
}

function fixture(provider: AssistantProvider = "openai", mode: "whole-plan" | "each-change" = "whole-plan",
  channel: "app-popup" | "authenticated-chat" = "app-popup") {
  const host = randomUUID(); assert(isHeadlessHostIncarnationId(host));
  const state = {current: true, reads: 0, requests: 0, forwards: 0, reviews: 0, backendSettled: true,
    reviewAllowed: true, expectDecision: true, now: 1000, onRead: async () => {}, onReview: async (_view: FrontierOutboundReviewView) => {},
    onForward: async () => {}, onFetch: async () => {}};
  const owner: HeadlessAutomationOwner = {hostIncarnationId: host, organizationId: createOrganizationId("controller-test"), workspaceId: createWorkspaceId("controller-workspace"),
    principalId: "synthetic-operator", registeredClientId: randomUUID(), automationId: randomUUID(), isCurrent: () => state.current};
  const values = new Map(Object.entries(keys).map(([p, k]) => [k as string, `synthetic-${p}-key`]));
  const credentials = composeAssistantCredentialOwner({async getSecret(k) {state.reads++; const value = values.get(k); await state.onRead(); return value;},
    async setSecret(k, v) {values.set(k, v);}, async clearSecret(k) {values.delete(k);}, async hasSecret(k) {return values.has(k);}}, {currentScope: () => owner.organizationId});
  const documents = createInMemoryStructuredDocumentStore();
  const admissionState = createStructuredAutomationAdmissionStateAdapter({documents, hostIncarnationId: host, isHostCurrent: () => true});
  const admission = new DurableAutomationAdmissionService({state: admissionState, hostIncarnationId: host, isAdmissionReady: () => true});
  const broker = createHeadlessToolBroker({forward: async () => {state.forwards++; await state.onForward(); return {ok: false, code: "headless.forbidden"};}});
  let pendingTools = 0, prepared: PreparedFrontierAssistant | undefined;
  const bodies: string[] = [], urls: string[] = [], shown: string[] = [];
  const options: Parameters<typeof composeFrontierAssistantController>[0] = {credentials, documents, broker, admission,
    tools: {prepare(request, active) {return {async invoke() {pendingTools++; try {return await broker.call(request, active);} finally {pendingTools--; }},
      async isSettled() {return pendingTools === 0 && state.backendSettled;}};}},
    containsProtectedContent: text => text.includes("synthetic-system-private"), policy: async () => state.reviewAllowed,
    requestReview: async (view, _active) => {
      state.reviews++; await state.onReview(view); assert(prepared);
      const result = await new HeadlessBuildPlanReviewUseCase(prepared.reviews, () => state.now).decide({fingerprint: view.target.fingerprint,
        expectedRevision: view.state.revision, decision: mode === "whole-plan" ? {kind: "approve", mode} : {kind: "approve", mode, step: view.pending.step}},
        host, view.target.scope, {organizationId: owner.organizationId, principalId: owner.principalId, channel,
          isCurrent: () => state.current, canDecide: async () => state.reviewAllowed});
      assert.equal(result.ok, state.expectDecision && state.reviewAllowed);
    }, now: () => state.now,
    fetch: (async (url, init) => {state.requests++; bodies.push(String(init!.body)); urls.push(String(url));
      assert.equal(new Headers(init!.headers).get(provider === "openai" ? "Authorization" : provider === "anthropic" ? "x-api-key" : "x-goog-api-key"),
        `${provider === "openai" ? "Bearer " : ""}synthetic-${provider}-key`);
      await state.onFetch(); return protocol(provider, state.requests === 1, state.requests);
    }) as typeof fetch};
  let controller = composeFrontierAssistantController(options);
  const lifetime = new AbortController();
  const config = {owner, selection: {provider, modelId: "fixture-model"}, definition: {modelId: "fixture-model", instructions: "Use the supplied public app tools.",
    tools: broker.listTools()!, maxOutputTokens: 64, timeoutMs: 1000}, limits: {maximumProviderCalls: 4, maximumToolSteps: 3, maximumAllocatedOutputTokens: 256, maximumTurnDurationMs: 1000}};
  return {state, owner, options, values, credentials, documents, broker, admission, admissionState, config, lifetime, bodies, urls, shown,
    get controller() {return controller;}, recompose() {controller = composeFrontierAssistantController(options);},
    useController(next: typeof controller) {controller = next;},
    async prepare(configuration = config, active: HeadlessToolCallContext = {signal: lifetime.signal, isCurrent: () => state.current}) {
      prepared = await controller.prepare(configuration, active); return prepared;
    }, get prepared() {return prepared;},
    async submit(text = "Describe this host.") {assert(prepared); return prepared.session.submit(text, {...control(), onText: value => {shown.push(value);}});}};
}

test("the app publication guard uses original key and instruction protection without another lookup", async () => {
  const f = fixture(), original = await f.prepare(); assert.ok(original?.isPublicText);
  const before = {reads: f.state.reads, requests: f.state.requests, forwards: f.state.forwards};
  assert.equal(original.isPublicText("A public answer."), true);
  assert.equal(original.isPublicText("Do not expose synthetic-openai-key."), false);
  assert.equal(original.isPublicText("Do not expose synthetic-system-private."), false);
  assert.equal(original.isPublicText("x".repeat(65537)), false);
  assert.deepEqual({reads: f.state.reads, requests: f.state.requests, forwards: f.state.forwards}, before);
  f.state.current = false; assert.equal(original.isPublicText("Still private after withdrawal."), false); original.session.close();
});

test("the actual controller permits original task controls after key closure without another HTTP request", async () => {
  const f = fixture(); let controls = 0, reportBusy = false;
  const prepare = f.options.tools.prepare.bind(f.options.tools);
  f.options.tools.prepare = (request, active) => ({...prepare(request, active)!, async controlTask(_request, caller) {
    controls++; assert.equal(caller.isCurrent(), true);
    if (reportBusy) return {kind: "not-dispatched", code: "headless.busy"};
    return {kind: "reply", resultJson: '{"state":"running"}', isError: false};
  }});
  f.recompose(); f.state.backendSettled = false;
  const prepared = await f.prepare(); assert.ok(prepared?.session.controlTask);
  assert.equal((await f.submit()).kind, "unconfirmed");
  prepared.session.close(); f.lifetime.abort(); f.values.clear();
  const before = await f.admissionState.inspect(), reads = f.state.reads;
  assert.equal((await prepared.session.controlTask({name: "aisb_host_describe", argumentsJson: "{}"}, control())).kind, "reply");
  assert.equal(controls, 1); assert.equal(f.state.reads, reads); assert.equal(f.state.requests, 1); assert.equal(f.state.forwards, 1);
  assert.deepEqual(await f.admissionState.inspect(), before);
  reportBusy = true;
  assert.deepEqual(await prepared.session.controlTask({name: "aisb_host_describe", argumentsJson: "{}"}, control()), {kind: "not-dispatched", code: "headless.busy"});
  assert.equal(await prepared.session.isSettled(), false); assert.equal(f.state.reads, reads); assert.equal(f.state.requests, 1);
  f.state.current = false;
  assert.equal((await prepared.session.controlTask({name: "aisb_host_describe", argumentsJson: "{}"}, control())).kind, "not-dispatched");
  assert.equal(controls, 2); f.state.backendSettled = true; assert.equal(await prepared.session.isSettled(), true);
});

test("task boundary holds the whole control frame independently of the stopped provider lifetime", async () => {
  const entered = deferred<void>(), release = deferred<void>(); let live = true, controls = 0, starts = 0;
  const original: FrontierAssistantSession = {async submit() {starts++; return {kind: "message", text: "Fixture."};},
    async isSettled() {return true;}, close() {}, async controlTask() {
      controls++; entered.resolve(); await release.promise; return {kind: "reply", resultJson: '{"private":"fixture-only"}', isError: false};
    }};
  const session = composeFrontierAssistantSessionBoundary(original, {isCurrent: () => false, stop() {}, hasCloseFault: () => false});
  assert.ok(session.controlTask); session.close();
  const pending = session.controlTask({name: "aisb_host_describe", argumentsJson: "{}"}, {signal: control().signal, isCurrent: () => live});
  try {
    await entered.promise; assert.equal(await session.isSettled(), false);
    assert.equal((await session.controlTask({name: "aisb_host_describe", argumentsJson: "{}"}, control())).kind, "not-dispatched");
    assert.equal((await session.submit("No new provider.", control())).kind, "not-dispatched"); live = false;
  } finally {release.resolve();}
  assert.deepEqual(await pending, {kind: "unconfirmed", code: "headless.unavailable"});
  assert.equal(starts, 0); assert.equal(controls, 1); assert.equal(await session.isSettled(), true);
});

test("task boundary rejects late active result properties without executing their hooks", async () => {
  let hooks = 0;
  const source: FrontierAssistantSession = {async submit() {assert.fail();}, async isSettled() {return true;}, close() {}, controlTask() {
    const value = {kind: "reply", resultJson: "{}", isError: false}, pending = Promise.resolve(value);
    Object.defineProperty(value, "then", {enumerable: true, get() {hooks++; return undefined;}});
    return pending as never;
  }};
  const session = composeFrontierAssistantSessionBoundary(source, {isCurrent: () => true, stop() {}, hasCloseFault: () => false});
  assert.equal((await session.controlTask!({name: "aisb_host_describe", argumentsJson: "{}"}, control())).kind, "unconfirmed");
  assert.equal(hooks, 0); assert.equal(await session.isSettled(), false);
});

test("task boundary method substitution cannot execute an active source getter", async () => {
  let hooks = 0, calls = 0;
  const source: FrontierAssistantSession = {async submit() {assert.fail();}, async isSettled() {return true;}, close() {},
    async controlTask() {calls++; return {kind: "reply", resultJson: "{}", isError: false};}};
  const session = composeFrontierAssistantSessionBoundary(source, {isCurrent: () => true, stop() {}, hasCloseFault: () => false});
  Object.defineProperty(source, "submit", {get() {hooks++; return async () => {};}});
  assert.equal((await session.controlTask!({name: "aisb_host_describe", argumentsJson: "{}"}, control())).kind, "not-dispatched");
  assert.equal(await session.isSettled(), false); assert.equal(hooks + calls, 0);
});

test("the actual controller retains only its original unretired session observer", async () => {
  const f = fixture(); let retained: {observeOriginalSettlement(): Promise<boolean>} | undefined, signals = 0;
  Object.defineProperty(f.options, "retainOriginal", {value(observer: typeof retained) {retained = observer; signals++; return true;}});
  f.recompose(); f.state.backendSettled = false;
  const prepared = await f.prepare(); assert.ok(prepared);
  assert.equal((await f.submit()).kind, "unconfirmed"); assert.equal(signals, 1); assert.ok(retained);
  prepared.session.close(); assert.equal(await retained.observeOriginalSettlement(), false);
  f.state.backendSettled = true; assert.equal(await retained.observeOriginalSettlement(), true);
  assert.equal(f.state.requests, 1); assert.equal(f.state.forwards, 1); assert.equal(signals, 1);
});

test("the next external client settles the actual in-app original without drawer polling", async () => {
  const f = fixture(); let assembly: ReturnType<typeof composeHeadlessHostAutomation>;
  assembly = composeHeadlessHostAutomation({host: {documents: f.documents, hostIncarnationId: f.owner.hostIncarnationId,
    isHostCurrent: () => true, isAdmissionReady: () => true},
    catalog: {async forward() {
      f.state.forwards++; assert.equal(assembly.originals.retainOriginalModel({isSettled: () => f.state.backendSettled}), true);
      return {ok: false as const, code: "headless.forbidden" as const};
    }}, assistant: {credentials: f.credentials, containsProtectedContent: f.options.containsProtectedContent,
      policy: f.options.policy, requestReview: f.options.requestReview, now: f.options.now, fetch: f.options.fetch}});
  f.useController(assembly.controller); f.state.backendSettled = false;
  const prepared = await f.prepare(); assert.ok(prepared);
  assert.equal((await f.submit()).kind, "unconfirmed"); prepared.session.close();
  const next = assembly.createExternalClient({...f.owner, automationId: randomUUID(), registeredClientId: randomUUID(), isCurrent: () => true});
  assert.ok(next);
  const request = {name: "aisb_host_describe", argumentsJson: "{}"};
  assert.equal((await next.call(request, control())).kind, "not-dispatched");
  assert.equal(f.state.requests, 1); assert.equal(f.state.forwards, 1);
  f.state.current = false; f.state.backendSettled = true;
  assert.equal((await next.call(request, control())).kind, "reply");
  assert.equal(f.state.requests, 1); assert.equal(f.state.forwards, 2);
  assert.equal((await assembly.inspect()).phase, "idle");
});

test("host retention callbacks reject active, inherited, deep or asynchronous selection before key reads", () => {
  for (const mode of ["getter", "inherited", "deep", "async", "value"] as const) {
    const f = fixture(); let hooks = 0;
    if (mode === "getter") Object.defineProperty(f.options, "retainOriginal", {get() {hooks++; return () => true;}});
    else if (mode === "inherited") Object.setPrototypeOf(f.options, {retainOriginal() {hooks++; return true;}});
    else if (mode === "deep") {
      let prototype: object = {retainOriginal() {hooks++; return true;}};
      for (let at = 0; at < 8; at++) prototype = Object.create(prototype);
      Object.setPrototypeOf(f.options, prototype);
    } else Object.defineProperty(f.options, "retainOriginal", {value: mode === "async" ? async () => {hooks++; return true;} : true});
    assert.throws(() => f.recompose());
    assert.equal(hooks + f.state.reads + f.state.requests, 0);
  }
});

for (const provider of ["openai", "anthropic", "gemini"] as const) for (const mode of ["whole-plan", "each-change"] as const)
  for (const channel of ["app-popup", "authenticated-chat"] as const)
    test(`${provider}/${mode}/${channel}: original credential, consent, provider and finite broker compose without granting the denied app action`, async () => {
      const f = fixture(provider, mode, channel); assert.equal(f.state.reads, 0); assert.equal(f.state.requests, 0);
      assert(f.config.definition.tools.some(tool => tool.inputSchemaJson.length > 2048));
      const prepared = await f.prepare(); assert(prepared); assert.equal(f.state.reads, 1); assert.equal(f.state.reviews, 0);
      assert.equal(f.state.requests, 0); assert.equal((await f.admissionState.inspect()).phase, "empty");
      const result = await f.submit(); assert.deepEqual(result, {kind: "message", text: "The original app denied the action; no change was made."});
      assert.equal(f.state.forwards, 1); assert.equal(f.state.requests, 2); assert.equal(f.state.reads, 3);
      assert.equal(f.state.reviews, mode === "whole-plan" ? 1 : 2); assert.equal(await prepared.session.isSettled(), true);
      assert.equal((await f.admissionState.inspect()).phase, "idle");
      assert(f.urls.every(url => url === (provider === "openai" ? "https://api.openai.com/v1/responses" : provider === "anthropic"
        ? "https://api.anthropic.com/v1/messages" : "https://generativelanguage.googleapis.com/v1beta/interactions")));
      assert(!JSON.stringify([prepared, f.bodies, f.shown]).includes(`synthetic-${provider}-key`)); prepared.session.close();
      assert.equal((await prepared.session.submit("Again", control())).kind, "not-dispatched");
    });

test("inert preparation rejects invalid identity/selection/model/native lifetime before original key reads", async () => {
  for (const fault of ["selection", "identity", "model", "signal", "getter"] as const) {
    const f = fixture(); let active: any = control(), config: any = f.config;
    if (fault === "selection") config = {...config, selection: {provider: "other", modelId: "fixture-model"}};
    if (fault === "identity") config = {...config, owner: {...config.owner, registeredClientId: "not-an-original-client"}};
    if (fault === "model") config = {...config, definition: {...config.definition, modelId: "substituted"}};
    if (fault === "signal") active = {...active, signal: {aborted: false}};
    if (fault === "getter") config = Object.defineProperty({}, "owner", {enumerable: true, get() {throw new Error("must not execute");}});
    assert.equal(await f.prepare(config, active), undefined); assert.equal(f.state.reads, 0); assert.equal(f.state.requests, 0);
  }
});

test("each original selected key and broader private content are refused before approval or network", async () => {
  for (const text of ["synthetic-openai-key", "synthetic-system-private"]) {
    const f = fixture(); const prepared = await f.prepare(); assert(prepared);
    assert.equal((await f.submit(text)).kind, "not-dispatched"); assert.equal(f.state.reviews, 0); assert.equal(f.state.requests, 0);
    prepared.session.close();
  }
});

test("a completed review callback is not a human decision", async () => {
  const f = fixture(); Object.defineProperty(f.options, "requestReview", {value: async () => {}});
  // A newly composed owner may capture this trusted callback; it still cannot approve.
  const controller = composeFrontierAssistantController(f.options), prepared = await controller.prepare(f.config, control()); assert(prepared);
  assert.equal((await prepared.session.submit("Describe.", control())).kind, "not-dispatched");
  assert.equal(f.state.requests, 0); assert.equal((await f.admissionState.inspect()).phase, "idle"); prepared.session.close();
});

test("key replacement/removal, scope, policy and Stop across the real consent wait refuse before provider dispatch", async () => {
  for (const fault of ["replace", "remove", "workspace", "policy", "abort", "stop"] as const) {
    const f = fixture(), entered = deferred<void>(), release = deferred<void>();
    f.state.expectDecision = false;
    f.state.onReview = async () => {entered.resolve(); await release.promise;};
    const prepared = await f.prepare(); assert(prepared); const pending = f.submit(); await entered.promise;
    if (fault === "replace") await f.credentials.setSecret(keys.openai, "synthetic-replacement-key");
    if (fault === "remove") await f.credentials.clearSecret(keys.openai);
    if (fault === "workspace") Object.defineProperty(f.owner, "workspaceId", {value: createWorkspaceId("other-workspace")});
    if (fault === "policy") Object.defineProperty(f.options, "containsProtectedContent", {value: () => false});
    if (fault === "abort") f.lifetime.abort();
    if (fault === "stop") prepared.session.close();
    release.resolve(); assert.notEqual((await pending).kind, "message"); assert.equal(f.state.requests, 0); prepared.session.close();
  }
});

test("preparation is serialized through the original pending key read and cannot revive a retired lifetime", async () => {
  const f = fixture(), entered = deferred<void>(), release = deferred<void>();
  f.state.onRead = async () => {entered.resolve(); await release.promise;};
  const first = f.prepare(); await entered.promise;
  assert.equal(await f.controller.prepare(f.config, control()), undefined); assert.equal(f.state.reads, 1);
  f.lifetime.abort(); release.resolve(); assert.equal(await first, undefined);
  const next = await f.controller.prepare(f.config, control()); assert(next); assert.equal(f.state.reads, 2); next.session.close();
});

test("the exact definition is copied before the key wait and late data changes cannot widen a request", async () => {
  const f = fixture(), entered = deferred<void>(), release = deferred<void>();
  f.state.onRead = async () => {entered.resolve(); await release.promise;}; const first = f.prepare(); await entered.promise;
  f.config.definition.instructions = "substituted late instructions"; f.config.limits.maximumProviderCalls = 32;
  release.resolve(); const prepared = await first; assert(prepared); assert.equal((await f.submit()).kind, "message");
  assert(f.bodies[0].includes("Use the supplied public app tools.")); assert(!f.bodies[0].includes("substituted")); prepared.session.close();
});

test("an original unsettled tool keeps durable admission occupied after the start reply and Stop", async () => {
  const f = fixture(); f.state.backendSettled = false; const prepared = await f.prepare(); assert(prepared);
  assert.equal((await f.submit()).kind, "unconfirmed"); assert.equal(f.state.requests, 1); assert.equal(f.state.forwards, 1);
  assert.equal(await prepared.session.isSettled(), false); prepared.session.close(); assert.equal(await prepared.session.isSettled(), false);
  assert.equal((await f.admission.acquire({...f.owner, automationId: randomUUID()})).kind, "busy");
});

test("oversized assistant context and active tool descriptors deny before any key read", async () => {
  for (const fault of ["size", "getter", "proxy"] as const) {
    const f = fixture(), tool = {...f.config.definition.tools[0]};
    if (fault === "size") tool.inputSchemaJson = " ".repeat(256 * 1024);
    if (fault === "getter") Object.defineProperty(tool, "inputSchemaJson", {enumerable: true, get() {throw new Error("must not execute");}});
    const selected = fault === "proxy" ? new Proxy(tool, {ownKeys() {throw new Error("must not execute");}}) : tool;
    Object.defineProperty(f.config.definition, "tools", {value: [selected]});
    assert.equal(await f.prepare(), undefined); assert.equal(f.state.reads, 0); assert.equal(f.state.requests, 0);
  }
});

test("asynchronous protected-content callbacks deny and their original rejection stays observed", async () => {
  const f = fixture(); Object.defineProperty(f.options, "containsProtectedContent", {value: async () => {throw new Error("synthetic policy failure");}});
  const controller = composeFrontierAssistantController(f.options);
  assert.equal(await controller.prepare(f.config, control()), undefined); assert.equal(f.state.requests, 0);
});

test("Stop during the original provider wait cannot admit another call or erase uncertain ownership", async () => {
  const f = fixture(), entered = deferred<void>(), release = deferred<void>();
  f.state.onFetch = async () => {entered.resolve(); await release.promise;};
  const prepared = await f.prepare(); assert(prepared); const pending = f.submit(); await entered.promise;
  prepared.session.close(); release.resolve(); assert.equal((await pending).kind, "unconfirmed");
  assert.equal(f.state.requests, 1); assert.equal(f.state.forwards, 0); assert.equal(await prepared.session.isSettled(), false);
  assert.equal((await f.admission.acquire({...f.owner, automationId: randomUUID()})).kind, "busy");
});

test("private clock and HTTP methods keep their original receiver across composition", async () => {
  const f = fixture(), originalFetch = f.options.fetch!;
  Object.defineProperty(f.options, "now", {value: function () {assert.equal(this, f.options); return f.state.now;}});
  Object.defineProperty(f.options, "fetch", {value: async function (...args: Parameters<typeof fetch>) {
    assert.equal(this, f.options); return Reflect.apply(originalFetch, this, args);
  }});
  f.recompose(); const prepared = await f.prepare(); assert(prepared);
  assert.equal((await f.submit()).kind, "message"); assert.equal(f.state.requests, 2); prepared.session.close();
});

for (const failure of ["input", "admission-busy"] as const)
  test(`terminal ${failure} failures retire only their own key capture`, async () => {
    const f = fixture();
    const competing = failure === "admission-busy" ? await f.admission.acquire({...f.owner, automationId: randomUUID()}) : undefined;
    if (competing) assert.equal(competing.kind, "admitted");
    for (let attempt = 0; attempt < 40; attempt++) {
      const prepared = await f.prepare(); assert(prepared, `capture ${attempt}`);
      const result = await f.submit(failure === "input" ? "synthetic-system-private" : "Describe.");
      assert.equal(result.kind, "not-dispatched");
      if (failure === "admission-busy") assert.equal("code" in result && result.code, "assistant.busy");
      assert.equal(await prepared.session.isSettled(), true);
      // Deliberately omit explicit close: the original protocol has ended.
    }
    assert.equal(f.state.reads, 40); assert.equal(f.state.requests, 0);
    if (competing?.kind === "admitted") assert.equal(await competing.lease.retire(), "retired");
  });

test("a concurrent busy reply cannot retire the first submission's key", async () => {
  const f = fixture(), entered = deferred<void>(), release = deferred<void>();
  f.state.onReview = async () => {entered.resolve(); await release.promise;};
  const prepared = await f.prepare(); assert(prepared); const first = f.submit(); await entered.promise;
  assert.deepEqual(await prepared.session.submit("Concurrent.", control()), {kind: "not-dispatched", code: "assistant.busy"});
  release.resolve(); assert.equal((await first).kind, "message"); assert.equal(f.state.requests, 2); prepared.session.close();
});

test("primitive byte ceilings run before serializing oversized tool text", async () => {
  for (const [field, size] of [["name", 71], ["description", 32 * 1024 + 1], ["inputSchemaJson", 256 * 1024 + 1]] as const) {
    const f = fixture(), oversized = "x".repeat(size), tool = {...f.config.definition.tools[0], [field]: oversized};
    Object.defineProperty(f.config.definition, "tools", {value: [tool]});
    const original = JSON.stringify; let serialized = false;
    JSON.stringify = function (value: any, ...args: any[]): any {
      if (value?.definition?.tools?.[0]?.[field] === oversized) serialized = true;
      return Reflect.apply(original, JSON, [value, ...args]);
    };
    try {assert.equal(await f.prepare(), undefined); assert.equal(serialized, false, field); assert.equal(f.state.reads, 0);}
    finally {JSON.stringify = original;}
  }
});

test("individually valid tool schemas still obey the aggregate context ceiling before key lookup", async () => {
  const f = fixture(), schema = JSON.stringify({type: "object", description: "x".repeat(70 * 1024), properties: {}, additionalProperties: false});
  Object.defineProperty(f.config.definition, "tools", {value: Array.from({length: 4}, (_, i) => ({...f.config.definition.tools[0], name: `aisb_bound_${i}`, inputSchemaJson: schema}))});
  assert.equal(await f.prepare(), undefined); assert.equal(f.state.reads, 0); assert.equal(f.state.requests, 0);
});

test("successful replies retain the same current key and bounded consent for another user message", async () => {
  const f = fixture(), prepared = await f.prepare(); assert(prepared);
  assert.equal((await f.submit()).kind, "message"); assert.equal((await f.submit("Explain the denial.")).kind, "message");
  assert.equal(f.state.requests, 3); assert.equal(f.state.reads, 4); assert.equal(f.state.reviews, 1);
  assert.equal(await prepared.session.isSettled(), true); prepared.session.close();
});

for (const fault of ["host", "caller", "abort", "method", "caller-method", "signal", "callback-abort"] as const)
  test(`post-completion ${fault} change cannot publish a stale final message`, async () => {
    const done = deferred<FrontierAssistantSessionOutcome>(), signal = new AbortController();
    let hostCurrent = true, callerCurrent = true, closes = 0, completed = false;
    const original: FrontierAssistantSession = {async submit() {assert.equal(this, original); return done.promise;},
      async isSettled() {assert.equal(this, original); return true;}, close() {assert.equal(this, original); closes++;}};
    const lifetime = {isCurrent: () => {if (completed && fault === "callback-abort") signal.abort(); return hostCurrent;}, stop: () => original.close(), hasCloseFault: () => false};
    const active = {signal: signal.signal, isCurrent: () => callerCurrent};
    const session = composeFrontierAssistantSessionBoundary(original, lifetime), pending = session.submit("Describe.", active);
    done.resolve({kind: "message", text: "synthetic-source-result"});
    completed = true;
    if (fault === "host") hostCurrent = false;
    if (fault === "caller") callerCurrent = false;
    if (fault === "abort") signal.abort();
    if (fault === "method") lifetime.isCurrent = () => true;
    if (fault === "caller-method") active.isCurrent = () => true;
    if (fault === "signal") active.signal = new AbortController().signal;
    const result = await pending;
    assert.notEqual(result.kind, "message"); assert(!JSON.stringify(result).includes("synthetic-source-result"));
    assert.equal(closes, 1); assert.equal(await session.isSettled(), true);
  });

test("malformed submission control cannot strand the boundary's active-submission flag", async () => {
  let calls = 0, closes = 0;
  const original: FrontierAssistantSession = {async submit() {calls++; return {kind: "message", text: "fixture"};}, async isSettled() {return true;}, close() {closes++;}};
  const session = composeFrontierAssistantSessionBoundary(original, {isCurrent: () => true, stop: () => original.close(), hasCloseFault: () => false});
  const malformed = Object.defineProperty({}, "isCurrent", {get() {throw new Error("must not execute");}});
  assert.equal((await session.submit("Describe.", malformed as any)).kind, "not-dispatched");
  const later = await session.submit("Again.", control()); assert.equal(later.kind, "not-dispatched");
  assert.notEqual("code" in later && later.code, "assistant.busy"); assert.equal(calls, 0); assert.equal(closes, 1);
  assert.equal(await session.isSettled(), true);
});
