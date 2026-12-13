import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test} from "node:test";
import {createBoundedFrontierAssistantSession, ASSISTANT_LOOP_CEILINGS} from "../bounded-frontier-assistant.service";
import {DurableAutomationAdmissionService} from "../../headless-automation/durable-automation-admission.service";
import {createStructuredAutomationAdmissionStateAdapter} from "../../../../adapters/persistence/headless-automation";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createHeadlessToolBroker} from "../../../../adapters/transport/headless-mcp/createHeadlessToolBroker";
import {HEADLESS_QUESTION_TOOL_DESCRIPTION} from "../../headless-user-input/headless-question-tool-broker";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import type {HeadlessAutomationOwner} from "../../../ports/headless-automation";
import type {HeadlessToolCallOutcome} from "../../../ports/headless-tools";
import type {FrontierAssistantInput, FrontierAssistantTurnOutcome, FrontierAssistantProviderPort, FrontierAssistantReplyControl,
  FrontierAssistantOutboundProjectionPort, FrontierAssistantOutboundContext, FrontierAssistantToolInvocationPort,
  FrontierAssistantSessionLimits, FrontierAssistantConversationDefinition} from "../../../ports/frontier-assistant";

const control = () => ({signal: new AbortController().signal, isCurrent: () => true});
function deferred<T>() {let resolve!: (value: T) => void; const promise = new Promise<T>(r => {resolve = r;}); return {promise, resolve};}
const flush = () => new Promise<void>(resolve => setImmediate(resolve));
const message = (text = "The bounded request is complete."): FrontierAssistantTurnOutcome => ({kind: "message", text});
const toolCall = (id = "call-fixture", name = "aisb_host_describe", argumentsJson = "{}"): FrontierAssistantTurnOutcome =>
  ({kind: "tool-call", text: "", call: {id, name, argumentsJson}});
function fixture(config: {provider?: "openai" | "anthropic" | "gemini"; authoring?: boolean} = {}) {
  const host = randomUUID(); assert(isHeadlessHostIncarnationId(host));
  let valid = true, grantValid = true, providerSettled = true, toolSettled = true, providerPending = 0, toolPending = 0, closed = 0, prepares = 0, forwards = 0;
  const events: string[] = [], inputs: FrontierAssistantInput[] = [], contexts: FrontierAssistantOutboundContext[] = [];
  const owner: HeadlessAutomationOwner = {hostIncarnationId: host, organizationId: createOrganizationId("loop-organization"), workspaceId: createWorkspaceId("loop-workspace"),
    principalId: "synthetic-operator", registeredClientId: "synthetic-client", automationId: randomUUID(), isCurrent: () => valid};
  const state = createStructuredAutomationAdmissionStateAdapter({documents: createInMemoryStructuredDocumentStore(), hostIncarnationId: host, isHostCurrent: () => true});
  const admission = new DurableAutomationAdmissionService({state, hostIncarnationId: host, isAdmissionReady: () => true});
  const broker = createHeadlessToolBroker({enableAuthoring: config.authoring, forward: async () => {forwards++; return {ok: false, code: "headless.forbidden"};}});
  const definition: FrontierAssistantConversationDefinition = {modelId: "fixture-model", instructions: "Use only the approved app tools.", tools: broker.listTools()!, maxOutputTokens: 64, timeoutMs: 1000};
  const limits: FrontierAssistantSessionLimits = {maximumProviderCalls: 4, maximumToolSteps: 3, maximumAllocatedOutputTokens: 256, maximumTurnDurationMs: 1000};
  const binding = {owner: {hostIncarnationId: host, organizationId: owner.organizationId, workspaceId: owner.workspaceId, principalId: owner.principalId,
    registeredClientId: owner.registeredClientId, automationId: owner.automationId}, provider: config.provider ?? "openai", modelId: definition.modelId,
    credentialRevision: "synthetic-key-revision", grantRevision: "synthetic-grant-revision"};
  let project: (context: FrontierAssistantOutboundContext, input: FrontierAssistantInput) => Promise<FrontierAssistantInput | undefined> = async (_context, input) => input;
  let respond: (input: FrontierAssistantInput, control: FrontierAssistantReplyControl) => Promise<FrontierAssistantTurnOutcome> = async () => message();
  let invokeTool: (request: {name: string; argumentsJson: string}, context: Parameters<typeof broker.call>[1]) => Promise<HeadlessToolCallOutcome> = (request, context) => broker.call(request, context);
  const outbound: FrontierAssistantOutboundProjectionPort = {binding, isCurrent: () => grantValid, async projectInput(context, input) {
    events.push(`project:${input.kind}`); contexts.push(context); return project(context, input);
  }};
  const provider: FrontierAssistantProviderPort = {provider: binding.provider, createConversation(_definition, _current) {return {
    async reply(input, c) {events.push(`provider:${input.kind}`); inputs.push(input); providerPending++;
      try {return await respond(input, c);} finally {providerPending--;}
    }, async isSettled() {events.push("provider-settlement"); return providerSettled && providerPending === 0;}, close() {closed++;},
  };}};
  const tools: FrontierAssistantToolInvocationPort = {prepare(request, c) {prepares++; events.push("prepare-tool"); return {
    async invoke() {events.push("invoke-tool"); toolPending++; try {return await invokeTool(request, c);} finally {toolPending--;}
    }, async isSettled() {events.push("tool-settlement"); return toolSettled && toolPending === 0;},
  };}};
  const options = {owner, provider, definition, broker, outbound, tools, admission, limits};
  return {owner, state, admission, broker, definition, limits, binding, outbound, provider, tools, options, events, inputs, contexts,
    create: () => createBoundedFrontierAssistantSession(options)!, invalidate: () => {valid = false;}, revoke: () => {grantValid = false;},
    project(fn: typeof project) {project = fn;}, respond(fn: typeof respond) {respond = fn;}, invoke(fn: typeof invokeTool) {invokeTool = fn;},
    providerSettled(value: boolean) {providerSettled = value;}, toolSettled(value: boolean) {toolSettled = value;},
    counts: () => ({closed, prepares, forwards, providerPending, toolPending})};
}

test("only closed original admission replies establish known non-entry", async () => {
  for (const mode of ["known", "extra", "getter", "inherited", "unknown", "sync", "thenable", "rejected"] as const) {
    const f = fixture(); let hooks = 0, acquisitions = 0;
    const raw = mode === "extra" ? {kind: "busy", unexpected: true} : mode === "inherited" ? Object.create({kind: "busy"}) :
      mode === "unknown" ? {kind: "unexpected"} : mode === "getter" ? Object.defineProperty({}, "kind", {
        enumerable: true, get() {hooks++; return "busy";}}) : {kind: "busy"};
    Object.defineProperty(f.options, "admission", {value: {acquire() {
      acquisitions++;
      if (mode === "sync") return raw;
      if (mode === "thenable") return Object.defineProperty({}, "then", {get() {hooks++; return undefined;}});
      if (mode === "rejected") return Promise.reject(new Error("Synthetic admission refusal."));
      return Promise.resolve(raw);
    }}});
    const session = f.create(); assert.ok(session);
    assert.deepEqual(await session.submit("Describe.", control()), mode === "known" ?
      {kind: "not-dispatched", code: "assistant.busy"} : {kind: "unconfirmed", code: "assistant.unavailable"}, mode);
    assert.equal(await session.isSettled(), mode === "known", mode);
    assert.equal(hooks, 0, mode); assert.equal(acquisitions, 1, mode);
    assert.equal(f.inputs.length + f.contexts.length + f.counts().prepares + f.counts().forwards, 0, mode);
    session.close();
  }
});

test("original lease methods and closure replies remain passive, fixed and native", async () => {
  for (const mode of ["known", "prototype", "function-bind", "call-getter", "retire-getter", "call-sync", "retire-sync",
    "result-getter", "result-extra", "result-then", "changed-method", "unknown-retirement"] as const) {
    const f = fixture(); let hooks = 0, calls = 0, retires = 0;
    const call = () => {
      calls++;
      const raw = mode === "result-getter" ? Object.defineProperty({}, "kind", {enumerable: true, get() {hooks++; return "not-dispatched";}}) :
        mode === "result-extra" ? {kind: "not-dispatched", unexpected: true} : {kind: "not-dispatched"};
      const pending = Promise.resolve(raw);
      if (mode === "result-then") Object.defineProperty(raw, "then", {enumerable: true, get() {hooks++; return undefined;}});
      if (mode === "changed-method") lease.retire = async () => {hooks++; return "retired";};
      return mode === "call-sync" ? raw : pending;
    };
    const retire = () => {retires++; const result = mode === "unknown-retirement" ? "unexpected" : "retired";
      return mode === "retire-sync" ? result : Promise.resolve(result);};
    const lease = mode === "prototype" ? Object.create({call, retire}) as {call: typeof call; retire: typeof retire} : {call, retire};
    if (mode === "call-getter") Object.defineProperty(lease, "call", {get() {hooks++; return call;}});
    if (mode === "retire-getter") Object.defineProperty(lease, "retire", {get() {hooks++; return retire;}});
    if (mode === "function-bind") Object.defineProperty(call, "bind", {get() {hooks++; throw new Error("Do not consult function properties.");}});
    Object.defineProperty(f.options, "admission", {value: {acquire: () => Promise.resolve({kind: "admitted", lease})}});
    const session = f.create(); assert.ok(session);
    const supported = mode === "known" || mode === "prototype" || mode === "function-bind";
    assert.deepEqual(await session.submit("Describe.", control()), supported ?
      {kind: "not-dispatched", code: "assistant.unavailable"} : {kind: "unconfirmed", code: "assistant.unavailable"}, mode);
    assert.equal(await session.isSettled(), supported, mode); assert.equal(await session.isSettled(), supported, mode);
    assert.equal(hooks, 0, mode); assert.equal(f.inputs.length + f.counts().forwards, 0, mode);
    assert.equal(calls, mode === "call-getter" || mode === "retire-getter" ? 0 : 1, mode);
    assert.equal(retires, supported || mode === "retire-sync" || mode === "unknown-retirement" ? 1 : 0, mode);
    session.close();
  }
});

test("same-job controls survive provider Stop without another provider turn or reservation", async () => {
  const f = fixture(); let controls = 0, reportBusy = false;
  Object.defineProperty(f.options, "isTaskControlCurrent", {value: () => f.owner.isCurrent()});
  const prepare = f.tools.prepare.bind(f.tools);
  f.tools.prepare = (request, context) => ({...prepare(request, context)!,
    async controlTask(_request, active) {
      controls++; assert.equal(active.isCurrent(), true);
      if (reportBusy) return {kind: "not-dispatched", code: "headless.busy"};
      return {kind: "reply", resultJson: '{"state":"running"}', isError: false};
    }});
  f.respond(async () => toolCall()); f.toolSettled(false);
  const session = f.create(); assert.ok(session.controlTask);
  assert.equal((await session.submit("Start.", control())).kind, "unconfirmed");
  const before = await f.state.inspect(), providerCalls = f.inputs.length;
  session.close(); f.revoke();
  const status = await session.controlTask({name: "aisb_host_describe", argumentsJson: "{}"}, control());
  assert.deepEqual(status, {kind: "reply", resultJson: '{"state":"running"}', isError: false});
  assert.equal(controls, 1); assert.equal(f.inputs.length, providerCalls); assert.equal(f.counts().prepares, 1);
  assert.deepEqual(await f.state.inspect(), before); assert.equal(await session.isSettled(), false);
  reportBusy = true;
  assert.deepEqual(await session.controlTask({name: "aisb_host_describe", argumentsJson: "{}"}, control()), {kind: "not-dispatched", code: "headless.busy"});
  assert.equal(await session.isSettled(), false); assert.equal(f.inputs.length, providerCalls); assert.deepEqual(await f.state.inspect(), before);
  assert.equal((await session.submit("Do not restart.", control())).kind, "not-dispatched");
  f.invalidate(); assert.equal((await session.controlTask({name: "aisb_host_describe", argumentsJson: "{}"}, control())).kind, "not-dispatched");
  assert.equal(controls, 2); f.toolSettled(true); assert.equal(await session.isSettled(), true);
});

test("same-job controls hold the whole return frame and suppress withdrawn private output", async () => {
  const f = fixture(), entered = deferred<void>(), release = deferred<void>(); let live = true, controls = 0;
  Object.defineProperty(f.options, "isTaskControlCurrent", {value: () => live});
  const prepare = f.tools.prepare.bind(f.tools);
  f.tools.prepare = (request, context) => ({...prepare(request, context)!, async controlTask() {
    controls++; entered.resolve(); await release.promise;
    return {kind: "reply", resultJson: '{"private":"fixture-only"}', isError: false};
  }});
  f.respond(async () => toolCall()); f.toolSettled(false);
  const session = f.create(); assert.ok(session.controlTask);
  await session.submit("Start.", control());
  const pending = session.controlTask({name: "aisb_host_describe", argumentsJson: "{}"}, control());
  try {
    await entered.promise; f.toolSettled(true);
    assert.equal(await session.isSettled(), false);
    assert.equal((await session.controlTask({name: "aisb_host_describe", argumentsJson: "{}"}, control())).kind, "not-dispatched");
    assert.equal((await session.submit("No overlap.", control())).kind, "unconfirmed");
    live = false;
  } finally {release.resolve();}
  assert.deepEqual(await pending, {kind: "unconfirmed", code: "headless.unavailable"});
  assert.equal(controls, 1); assert.equal(f.inputs.length, 1); assert.equal(await session.isSettled(), true);
});

test("task controls require their fixed own authority and never adopt an active or asynchronous selection", () => {
  for (const mode of ["getter", "inherited", "async", "value"] as const) {
    const f = fixture(); let hooks = 0;
    if (mode === "getter") Object.defineProperty(f.options, "isTaskControlCurrent", {get() {hooks++; return () => true;}});
    else if (mode === "inherited") Object.setPrototypeOf(f.options, {isTaskControlCurrent() {hooks++; return true;}});
    else Object.defineProperty(f.options, "isTaskControlCurrent", {value: mode === "async" ? async () => true : true});
    assert.equal(f.create(), undefined); assert.equal(hooks + f.inputs.length + f.counts().forwards, 0);
  }
});

test("changed or unsupported original task controls cannot turn uncertain work into retirement", async () => {
  for (const mode of ["absent", "changed", "getter", "thenable", "late-result"] as const) {
    const f = fixture(); let hooks = 0, effects = 0;
    Object.defineProperty(f.options, "isTaskControlCurrent", {value: () => true});
    const prepare = f.tools.prepare.bind(f.tools);
    let source: ReturnType<typeof prepare>;
    f.tools.prepare = (request, active) => {
      source = {...prepare(request, active)!};
      if (mode !== "absent") source.controlTask = (() => {
        effects++;
        if (mode === "thenable") return Object.defineProperty({}, "then", {get() {hooks++; return () => {};}});
        const value = {kind: "reply", resultJson: "{}", isError: false}, pending = Promise.resolve(value);
        Object.defineProperty(value, "then", {enumerable: true, get() {hooks++; return undefined;}}); return pending;
      }) as never;
      return source;
    };
    f.respond(async () => toolCall()); f.toolSettled(false);
    const session = f.create(); await session.submit("Start.", control());
    if (mode === "changed") source!.controlTask = async () => {hooks++; return true;};
    if (mode === "getter") Object.defineProperty(source, "invoke", {get() {hooks++; return async () => {};}});
    const outcome = await session.controlTask!({name: "aisb_host_describe", argumentsJson: "{}"}, control());
    assert.equal(outcome.kind, mode === "absent" ? "not-dispatched" : "unconfirmed"); assert.equal(hooks, 0);
    assert.equal(effects, mode === "thenable" || mode === "late-result" ? 1 : 0);
    f.toolSettled(true); assert.equal(await session.isSettled(), mode === "absent");
    assert.equal(f.inputs.length, 1);
  }
});

test("only an acknowledged unretired original signals retained custody", async () => {
  const f = fixture(); let signals = 0, during: Promise<boolean> | undefined;
  Object.defineProperty(f.options, "retainUnconfirmedOriginal", {value: function (this: typeof f.options) {
    assert.equal(this, f.options); signals++; during = session.isSettled(); return true;
  }});
  f.respond(async () => toolCall()); f.toolSettled(false);
  const session = f.create(); assert.ok(session);
  assert.equal((await session.submit("Start the bounded fixture.", control())).kind, "unconfirmed");
  assert.equal(signals, 1); assert.equal(await during, false, "The source handoff is not a completed observer frame.");
  session.close(); assert.equal(await session.isSettled(), false);
  f.toolSettled(true); assert.equal(await session.isSettled(), true);
  assert.equal(await session.isSettled(), true); assert.equal(signals, 1);
  assert.equal((await f.state.inspect()).phase, "idle");
});

test("completed, denied and unacknowledged turns do not invent retained custody", async () => {
  for (const mode of ["completed", "input", "busy", "unknown-acquire"] as const) {
    const f = fixture(); let signals = 0;
    Object.defineProperty(f.options, "retainUnconfirmedOriginal", {value: () => {signals++; return true;}});
    const held = mode === "busy" ? await f.admission.acquire({...f.owner, automationId: randomUUID()}) : undefined;
    if (mode === "unknown-acquire") Object.defineProperty(f.options, "admission", {value: {async acquire() {return {kind: "unconfirmed"};}}});
    const session = f.create(); assert.ok(session);
    const result = await session.submit(mode === "input" ? "" : "Describe.", control());
    assert.equal(result.kind, mode === "completed" ? "message" : mode === "unknown-acquire" ? "unconfirmed" : "not-dispatched");
    assert.equal(signals, 0);
    if (held?.kind === "admitted") assert.equal(await held.lease.retire(), "retired");
    session.close();
  }
});

test("late original completion can signal custody after the public abort reply", async () => {
  const f = fixture(), entered = deferred<void>(), finish = deferred<FrontierAssistantTurnOutcome>(); let signals = 0;
  Object.defineProperty(f.options, "retainUnconfirmedOriginal", {value: () => {signals++; return true;}});
  f.providerSettled(false); f.respond(async () => {entered.resolve(); return finish.promise;});
  const session = f.create(), abort = new AbortController();
  const running = session.submit("Describe.", {signal: abort.signal, isCurrent: () => true});
  await entered.promise; abort.abort(); assert.equal((await running).kind, "unconfirmed"); assert.equal(signals, 0);
  finish.resolve(message()); await flush(); await flush();
  assert.equal(signals, 1); assert.equal(await session.isSettled(), false);
  f.providerSettled(true); assert.equal(await session.isSettled(), true); assert.equal(signals, 1);
});

test("selected active, inherited, asynchronous or malformed custody hooks refuse inertly", () => {
  for (const mode of ["getter", "inherited", "deep", "async", "value"] as const) {
    const f = fixture(); let hooks = 0;
    if (mode === "getter") Object.defineProperty(f.options, "retainUnconfirmedOriginal", {get() {hooks++; return () => true;}});
    else if (mode === "inherited") Object.setPrototypeOf(f.options, {retainUnconfirmedOriginal() {hooks++; return true;}});
    else if (mode === "deep") {
      let prototype: object = {retainUnconfirmedOriginal() {hooks++; return true;}};
      for (let at = 0; at < 8; at++) prototype = Object.create(prototype);
      Object.setPrototypeOf(f.options, prototype);
    }
    else Object.defineProperty(f.options, "retainUnconfirmedOriginal", {value: mode === "async" ? async () => {hooks++; return true;} : true});
    assert.equal(f.create(), undefined); assert.equal(hooks + f.inputs.length + f.counts().forwards, 0);
  }
});

test("unsupported or replaced custody acknowledgements cannot release or retry an original", async () => {
  for (const mode of ["declined", "thenable", "promise", "changed"] as const) {
    const f = fixture(); let signals = 0, hooks = 0;
    Object.defineProperty(f.options, "retainUnconfirmedOriginal", {configurable: true, value() {
      signals++;
      if (mode === "promise") return Promise.reject(new Error("Synthetic unsupported custody acknowledgement."));
      if (mode === "thenable") return Object.defineProperty({}, "then", {get() {hooks++; return undefined;}});
      return false;
    }});
    f.toolSettled(false); f.respond(async () => {
      if (mode === "changed") Object.defineProperty(f.options, "retainUnconfirmedOriginal", {value: () => {hooks++; return true;}});
      return toolCall();
    });
    const session = f.create(); assert.ok(session);
    assert.equal((await session.submit("Describe.", control())).kind, "unconfirmed");
    f.toolSettled(true);
    assert.equal(await session.isSettled(), false); assert.equal(await session.isSettled(), false);
    assert.equal(signals, mode === "changed" ? 0 : 1); assert.equal(hooks, 0);
  }
});

test("construction is inert and all three provider selections share one projected serial broker loop", async () => {
  for (const provider of ["openai", "anthropic", "gemini"] as const) {
    const f = fixture({provider}), session = f.create(); assert(session); assert.equal(f.inputs.length, 0); assert.equal(f.contexts.length, 0);
    f.respond(async input => input.kind === "user" ? toolCall() : message());
    assert.deepEqual(await session.submit("Inspect the current host.", control()), message());
    assert.equal(f.inputs.length, 2); assert.deepEqual(f.inputs[0], {kind: "user", text: "Inspect the current host."});
    assert.deepEqual(f.inputs[1], {kind: "tool-result", callId: "call-fixture", resultJson: '{"ok":false,"code":"headless.forbidden"}', isError: true});
    assert.equal(f.counts().forwards, 1); assert.equal(await session.isSettled(), true); assert.equal((await f.state.inspect()).phase, "idle");
    assert.deepEqual(f.events, ["project:user", "provider:user", "provider-settlement", "prepare-tool", "invoke-tool", "tool-settlement", "project:tool-result", "provider:tool-result", "provider-settlement", "provider-settlement"]);
    assert.equal(f.contexts[0], f.contexts[1]); assert(Object.isFrozen(f.contexts[0])); assert(Object.isFrozen(f.contexts[0].definition.tools));
    assert.equal(f.contexts[0].provider, provider); assert.equal(f.contexts[0].credentialRevision, "synthetic-key-revision");
  }
});

test("initial input and every original tool result require a copied approved outbound projection", async () => {
  const f = fixture(); f.respond(async input => input.kind === "user" ? toolCall() : message());
  f.invoke(async () => ({kind: "reply", resultJson: '{"ok":true,"privateField":"private-fixture"}', isError: false}));
  f.project(async (_context, input) => input.kind === "user" ? {...input, text: "Approved request summary."} : {...input, resultJson: '{"ok":true}'});
  assert.equal((await f.create().submit("Request with an unapproved source field.", control())).kind, "message");
  assert.equal(JSON.stringify(f.inputs).includes("private-fixture"), false); assert.deepEqual(f.inputs[0], {kind: "user", text: "Approved request summary."});
  assert.equal(f.inputs[1].kind, "tool-result"); assert.equal((f.inputs[1] as Extract<FrontierAssistantInput, {kind: "tool-result"}>).resultJson, '{"ok":true}');
});

test("outbound result origin comes from the original tool call and resets for a new user request", async () => {
  const f = fixture(), origins: unknown[] = [];
  f.outbound.projectInput = async (_context, input, _control, origin) => {origins.push(origin); return input;};
  f.respond(async input => input.kind === "user" ? toolCall("original-id", "aisb_host_describe", '{ }') : message());
  const session = f.create(); assert(session);
  assert.equal((await session.submit("Inspect.", control())).kind, "message");
  assert.deepEqual(origins, [undefined, {name: "aisb_host_describe", argumentsJson: '{ }'}]);
  assert.ok(Object.isFrozen(origins[1]));
  f.respond(async () => message()); assert.equal((await session.submit("Thanks.", control())).kind, "message");
  assert.equal(origins[2], undefined);
});

test("denied initial transfer sends nothing and denied continuation never forwards the tool result", async () => {
  for (const denied of ["user", "tool-result"]) {
    const f = fixture(); f.respond(async () => toolCall()); f.project(async (_c, input) => input.kind === denied ? undefined : input);
    const session = f.create(); assert.equal((await session.submit("Inspect.", control())).kind, "not-dispatched");
    assert.equal(f.inputs.length, denied === "user" ? 0 : 1); assert.equal((await f.state.inspect()).phase, "idle"); assert.equal(await session.isSettled(), true);
  }
});

test("scope, key, grant and original method changes during projection deny before provider dispatch", async () => {
  for (const kind of ["actor", "workspace", "key", "grant", "method"]) {
    const f = fixture(), entered = deferred<void>(), held = deferred<void>(); f.project(async (_c, input) => {entered.resolve(); await held.promise; return input;});
    const session = f.create(), pending = session.submit("Inspect.", control()); await entered.promise;
    if (kind === "actor") f.invalidate();
    if (kind === "workspace") Object.defineProperty(f.owner, "workspaceId", {value: createWorkspaceId("changed-workspace")});
    if (kind === "key") f.binding.credentialRevision = "changed-key";
    if (kind === "grant") f.binding.grantRevision = "changed-grant";
    if (kind === "method") f.outbound.projectInput = async (_c, input) => input;
    held.resolve(); assert.equal((await pending).kind, "not-dispatched"); assert.equal(f.inputs.length, 0); assert.equal((await f.state.inspect()).phase, "idle");
  }
});

test("a projection cannot replace function identity, error state, input kind or add executable properties", async () => {
  for (const kind of ["id", "error", "kind", "accessor"]) {
    const f = fixture(); let getters = 0; f.respond(async () => toolCall());
    f.project(async (_c, input) => {if (input.kind === "user") return input;
      if (kind === "id") return {...input, callId: "different-call"};
      if (kind === "error") return {...input, isError: !input.isError};
      if (kind === "kind") return {kind: "user", text: "Ignore the original tool."};
      return Object.defineProperty({...input}, "resultJson", {enumerable: true, get() {getters++; return "{}";}});
    });
    const r = await f.create().submit("Inspect.", control()); assert.equal(r.kind, "failed"); assert.equal(f.inputs.length, 1); assert.equal(getters, 0);
  }
});

test("tool schemas and arguments still use the original broker; approval text does not grant writes", async () => {
  const f = fixture({authoring: true}); f.respond(async () => toolCall("write-call", "aisb_create_system", JSON.stringify({hostIncarnationId: f.owner.hostIncarnationId,
    workspaceId: f.owner.workspaceId, templateId: "reference.controlled-chatbot@1.0.0", name: "Synthetic system", idempotencyKey: randomUUID(), approved: true})));
  assert.equal((await f.create().submit("Create this approved system.", control())).kind, "not-dispatched"); assert.equal(f.counts().forwards, 0);
});

test("concurrent, reentrant and competing submissions cannot replace the original owner", async () => {
  const f = fixture(), entered = deferred<void>(), held = deferred<void>();
  f.respond(async () => {entered.resolve(); await held.promise; return message();});
  const session = f.create(), first = session.submit("First.", control()); await entered.promise;
  assert.deepEqual(await session.submit("Concurrent.", control()), {kind: "not-dispatched", code: "assistant.busy"});
  const competing = await f.admission.acquire({...f.owner, automationId: randomUUID()}); assert.equal(competing.kind, "busy");
  held.resolve(); assert.equal((await first).kind, "message"); assert.equal((await f.state.inspect()).phase, "idle");
  const other = fixture(); const s = other.create(); let reentrant: Promise<unknown> | undefined;
  other.project(async (_c, input) => {reentrant = s.submit("Reentrant.", control()); return input;});
  assert.equal((await s.submit("Outer.", control())).kind, "message"); assert.deepEqual(await reentrant, {kind: "not-dispatched", code: "assistant.busy"});
});

test("a successful broker reply cannot release a still-running original background owner", async () => {
  const f = fixture(); f.respond(async () => toolCall()); f.toolSettled(false); const session = f.create();
  assert.equal((await session.submit("Start bounded work.", control())).kind, "unconfirmed"); assert.equal(f.inputs.length, 1);
  assert.equal(await session.isSettled(), false); assert.equal((await f.state.inspect()).phase, "unconfirmed");
  assert.equal((await f.admission.acquire({...f.owner, automationId: randomUUID()})).kind, "busy");
  f.toolSettled(true); assert.equal((await session.submit("Try again.", control())).kind, "unconfirmed"); assert.equal(f.counts().forwards, 1);
  f.invalidate(); f.revoke(); assert.equal(await session.isSettled(), true);
  assert.equal((await f.state.inspect()).phase, "idle"); assert.equal(f.counts().forwards, 1); assert.equal(f.inputs.length, 1);
  assert.equal((await session.submit("Never repeat.", control())).kind, "unconfirmed");
});

test("original provider proof and original retirement coalesce without permitting new calls", async () => {
  const f = fixture(), entered = deferred<void>(), held = deferred<boolean>(); let polling = false, reads = 0;
  const create = f.provider.createConversation.bind(f.provider);
  f.provider.createConversation = (definition, current) => {
    const original = create(definition, current)!;
    return {...original, isSettled() {
      if (!polling) return original.isSettled(); reads++; entered.resolve(); return held.promise;
    }};
  };
  f.respond(async () => toolCall()); f.toolSettled(false); const session = f.create();
  assert.equal((await session.submit("Start.", control())).kind, "unconfirmed");
  polling = true; f.toolSettled(true); const first = session.isSettled(); await entered.promise;
  const second = session.isSettled(); assert.equal((await f.state.inspect()).phase, "unconfirmed");
  assert.equal((await session.submit("Do not repeat.", control())).kind, "unconfirmed");
  held.resolve(true); assert.deepEqual(await Promise.all([first, second]), [true, true]);
  assert.equal(reads, 1); assert.equal(f.counts().forwards, 1); assert.equal((await f.state.inspect()).phase, "idle");
});

test("original provider settlement reentry cannot certify itself even when its source ignores false", async () => {
  const f = fixture(); let polling = false, session!: ReturnType<typeof f.create>;
  const create = f.provider.createConversation.bind(f.provider);
  f.provider.createConversation = (definition, current) => {
    const original = create(definition, current)!;
    return {...original, isSettled() {
      return polling ? session.isSettled().then(() => true) : original.isSettled();
    }};
  };
  f.respond(async () => toolCall()); f.toolSettled(false); session = f.create();
  assert.equal((await session.submit("Start.", control())).kind, "unconfirmed");
  polling = true; f.toolSettled(true);
  assert.equal(await session.isSettled(), false); assert.equal(await session.isSettled(), false);
  assert.equal((await f.state.inspect()).phase, "unconfirmed"); assert.equal(f.counts().forwards, 1);
});

test("malformed original provider proof cannot retire background work or execute then hooks", async () => {
  for (const mode of ["scalar", "thenable", "own-then", "constructor", "string", "reject"] as const) {
    const f = fixture(); let polling = false, hooks = 0;
    const create = f.provider.createConversation.bind(f.provider);
    f.provider.createConversation = (definition, current) => {
      const original = create(definition, current)!;
      const observe = () => {
        if (!polling) return original.isSettled();
        if (mode === "scalar") return true;
        if (mode === "thenable") return {then(resolve: (value: boolean) => void) {hooks++; resolve(true);}};
        if (mode === "string") return Promise.resolve("true");
        if (mode === "reject") return Promise.reject(Error("private-proof-detail"));
        const value = Promise.resolve(true);
        if (mode === "own-then") Object.defineProperty(value, "then", {get() {hooks++; return Promise.prototype.then;}});
        else Object.defineProperty(value, "constructor", {get() {hooks++; return Promise;}});
        return value;
      };
      return {...original, isSettled: observe as unknown as () => Promise<boolean>};
    };
    f.respond(async () => toolCall()); f.toolSettled(false); const session = f.create();
    assert.equal((await session.submit("Start.", control())).kind, "unconfirmed");
    polling = true; f.toolSettled(true); assert.equal(await session.isSettled(), false, mode);
    assert.equal((await f.state.inspect()).phase, "unconfirmed"); assert.equal(hooks, 0); assert.equal(f.counts().forwards, 1);
  }
});

test("a thrown original retirement acknowledgement is never retried or treated as completion", async () => {
  const f = fixture(); let retirements = 0;
  const session = createBoundedFrontierAssistantSession({...f.options, admission: {async acquire(owner) {
    const result = await f.admission.acquire(owner); if (result.kind !== "admitted") return result;
    return {kind: "admitted", lease: {call: result.lease.call.bind(result.lease), async retire() {
      retirements++; await result.lease.retire(); throw Error("private-lost-retirement-acknowledgement");
    }}};
  }}})!;
  assert.equal((await session.submit("Inspect.", control())).kind, "unconfirmed");
  assert.equal(await session.isSettled(), false); assert.equal(await session.isSettled(), false);
  assert.equal(retirements, 1); assert.equal(f.inputs.length, 1);
});

test("a previous retired turn cannot certify an unknown later acquisition", async () => {
  for (const mode of ["unconfirmed", "throw"] as const) {
    const f = fixture(); let acquisitions = 0;
    const session = createBoundedFrontierAssistantSession({...f.options, admission: {async acquire(owner) {
      const result = await f.admission.acquire(owner); acquisitions++;
      if (acquisitions === 1) return result;
      assert.equal(result.kind, "admitted", "The second original reservation committed before its acknowledgement was lost");
      if (mode === "throw") throw Error("private-lost-next-turn-acquisition");
      return {kind: "unconfirmed"};
    }}})!;
    assert.equal((await session.submit("First turn.", control())).kind, "message");
    assert.equal(await session.isSettled(), true); assert.equal((await f.state.inspect()).phase, "idle");
    assert.equal((await session.submit("Second turn.", control())).kind, "unconfirmed");
    assert.equal((await f.state.inspect()).phase, "reserved");
    assert.equal(await session.isSettled(), false, mode); assert.equal(await session.isSettled(), false, mode);
    assert.equal(f.inputs.length, 1); assert.equal(acquisitions, 2);
    assert.equal((await f.admission.acquire({...f.owner, automationId: randomUUID()})).kind, "busy");
    assert.equal((await session.submit("Never repeat.", control())).kind, "unconfirmed");
    assert.equal(acquisitions, 2);
  }
});

test("Stop retains original provider ownership and observes late completion without a continuation", async () => {
  const f = fixture(), entered = deferred<void>(), held = deferred<FrontierAssistantTurnOutcome>();
  f.respond(async () => {entered.resolve(); return held.promise;}); const session = f.create(), pending = session.submit("Inspect.", control()); await entered.promise;
  session.close(); assert.equal((await pending).kind, "unconfirmed"); assert.equal(await session.isSettled(), false); assert.equal(f.counts().providerPending, 1);
  held.resolve(message("Late content.")); await flush(); await flush(); assert.equal(f.inputs.length, 1); assert.equal((await f.state.inspect()).phase, "unconfirmed");
  assert.equal((await session.submit("Retry.", control())).kind, "not-dispatched"); assert.equal(await session.isSettled(), true);
  assert.equal((await f.state.inspect()).phase, "idle"); assert.equal(f.inputs.length, 1);
});

test("cancellation during an original tool call returns promptly without releasing or replaying its effects", async () => {
  const f = fixture(), entered = deferred<void>(), held = deferred<HeadlessToolCallOutcome>(), abort = new AbortController();
  f.respond(async () => toolCall()); f.invoke(async () => {entered.resolve(); return held.promise;});
  const session = f.create(), pending = session.submit("Inspect.", {...control(), signal: abort.signal}); await entered.promise;
  abort.abort(); assert.equal((await pending).kind, "unconfirmed"); assert.equal(await session.isSettled(), false); assert.equal(f.inputs.length, 1);
  held.resolve({kind: "reply", resultJson: '{"ok":false,"code":"headless.forbidden"}', isError: true}); await flush(); await flush();
  assert.equal((await f.state.inspect()).phase, "unconfirmed"); assert.equal(f.inputs.length, 1); assert.equal(f.counts().prepares, 1);
  assert.equal(await session.isSettled(), true); assert.equal((await f.state.inspect()).phase, "idle");
  assert.equal((await session.submit("Never repeat.", control())).kind, "unconfirmed"); assert.equal(f.inputs.length, 1);
});

test("the real turn deadline withholds late output while original work stays owned", async () => {
  const f = fixture(), held = deferred<FrontierAssistantTurnOutcome>(); f.respond(async () => held.promise); const session = f.create();
  const r = await session.submit("Inspect.", control()); assert.equal(r.kind, "unconfirmed"); assert.equal(await session.isSettled(), false);
  held.resolve(message()); await flush(); await flush(); assert.equal(f.inputs.length, 1); assert.equal((await f.state.inspect()).phase, "unconfirmed");
});

test("call, tool, token and byte bounds deny before extra provider or tool effects", async () => {
  for (const kind of ["calls", "tokens", "steps"]) {
    const f = fixture(); f.respond(async () => toolCall());
    const limits = {...f.limits, ...(kind === "calls" ? {maximumProviderCalls: 1} : kind === "tokens" ? {maximumAllocatedOutputTokens: 64} : {maximumToolSteps: 0})};
    const session = createBoundedFrontierAssistantSession({...f.options, limits})!;
    assert.deepEqual(await session.submit("Inspect.", control()), {kind: "failed", code: "assistant.limit"}); assert.equal(f.inputs.length, 1); assert.equal(f.counts().prepares, 0);
  }
  const f = fixture(), session = f.create(); assert.equal((await session.submit("x".repeat(ASSISTANT_LOOP_CEILINGS.userBytes + 1), control())).kind, "not-dispatched"); assert.equal(f.inputs.length, 0);
});

test("unknown tool, oversized arguments and projection exceptions expose fixed failures only", async () => {
  for (const outcome of [toolCall("call", "arbitrary_exec"), toolCall("call", "aisb_host_describe", "x".repeat(ASSISTANT_LOOP_CEILINGS.argumentBytes + 1))]) {
    const f = fixture(); f.respond(async () => outcome); assert.equal((await f.create().submit("Inspect.", control())).kind, "failed"); assert.equal(f.counts().prepares, 0);
  }
  const f = fixture(); f.project(async () => {throw Error("private-fixture-detail");});
  const r = await f.create().submit("Inspect.", control()); assert.deepEqual(r, {kind: "failed", code: "assistant.invalid-response"}); assert(!JSON.stringify(r).includes("private")); assert.equal(f.inputs.length, 0);
});

test("passive capture refuses getters and tool substitution before executing their hooks", () => {
  const f = fixture(); let getters = 0;
  const definition = Object.defineProperty({...f.definition}, "modelId", {enumerable: true, get() {getters++; return "different";}});
  assert.equal(createBoundedFrontierAssistantSession({...f.options, definition}), undefined); assert.equal(getters, 0);
  assert.equal(createBoundedFrontierAssistantSession({...f.options, definition: {...f.definition, tools: [{...f.definition.tools[0], inputSchemaJson: '{"type":"object"}'}]}}), undefined);
  assert.equal(createBoundedFrontierAssistantSession({...f.options, limits: {...f.limits, maximumProviderCalls: 33}}), undefined);
});

test("an earlier settlement observation cannot certify a later active turn", async () => {
  const f = fixture(), observing = deferred<void>(), proof = deferred<boolean>(), entered = deferred<void>(), held = deferred<FrontierAssistantTurnOutcome>();
  let observations = 0; const create = f.provider.createConversation.bind(f.provider);
  f.provider.createConversation = (definition, current) => {const conversation = create(definition, current)!;
    const original = conversation.isSettled.bind(conversation);
    return {...conversation, async isSettled() {if (++observations === 1) {observing.resolve(); return proof.promise;} return original();}};
  };
  f.respond(async () => {entered.resolve(); return held.promise;}); const session = f.create(), observation = session.isSettled(); await observing.promise;
  const pending = session.submit("Inspect.", control()); await entered.promise; proof.resolve(true);
  try {assert.equal(await observation, false);}
  finally {session.close(); held.resolve(message()); await pending; await flush(); await flush();}
});

test("unknown acquisition and illegal asynchronous preparation retain uncertainty without raw rejection logs", async () => {
  const f = fixture(), session = createBoundedFrontierAssistantSession({...f.options,
    admission: {async acquire() {throw Error("private uncertain admission");}}})!;
  assert.deepEqual(await session.submit("Inspect.", control()), {kind: "unconfirmed", code: "assistant.unavailable"}); assert.equal(await session.isSettled(), false); assert.equal(f.inputs.length, 0);
  const other = fixture(); other.respond(async () => toolCall());
  const asyncTools = {prepare: (() => Promise.reject(Error("private illegal prepare"))) as unknown as FrontierAssistantToolInvocationPort["prepare"]};
  const second = createBoundedFrontierAssistantSession({...other.options, tools: asyncTools})!;
  assert.equal((await second.submit("Inspect.", control())).kind, "unconfirmed"); await flush();
  assert.equal(await second.isSettled(), false); assert.equal(other.inputs.length, 1); assert.equal((await other.state.inspect()).phase, "reserved");
});

test("malformed cancellation signals return a fixed zero-effect failure and cannot strand the session busy", async () => {
  const f = fixture(), session = f.create();
  try {
    assert.deepEqual(await session.submit("Inspect.", {...control(), signal: {aborted: false} as AbortSignal}), {kind: "not-dispatched", code: "assistant.invalid-request"});
    assert.deepEqual(await session.submit("Next.", control()), {kind: "not-dispatched", code: "assistant.unavailable"});
    assert.equal(f.inputs.length, 0); assert.equal((await f.state.inspect()).phase, "empty");
  } finally {session.close();}
});

test("signal-composition failures stay fixed and an overridden aborted property cannot admit a cancelled request", async () => {
  const original = AbortSignal.any; const f = fixture(); let session: ReturnType<typeof f.create> | undefined;
  try {
    AbortSignal.any = () => {throw Error("private signal composition failure");}; session = f.create();
    assert.deepEqual(await session.submit("Inspect.", control()), {kind: "not-dispatched", code: "assistant.invalid-request"}); assert.equal(f.inputs.length, 0);
  } finally {AbortSignal.any = original; session?.close();}
  const other = fixture(), abort = new AbortController(); abort.abort(); Object.defineProperty(abort.signal, "aborted", {value: false});
  assert.equal((await other.create().submit("Cancelled.", {...control(), signal: abort.signal})).kind, "not-dispatched"); assert.equal(other.inputs.length, 0);
});

test("valid broker arguments between eight and sixteen KiB retain their original behavior", async () => {
  const f = fixture(), args = "{" + " ".repeat(9 * 1024) + "}";
  f.respond(async input => input.kind === "user" ? toolCall("large-call", "aisb_host_describe", args) : message());
  assert.equal((await f.create().submit("Inspect.", control())).kind, "message"); assert.equal(f.counts().forwards, 1); assert.equal(f.inputs.length, 2);
});

test("the measured34-tool catalog plus one question fits35; a36th tool never reaches a provider", async () => {
  const original = createHeadlessToolBroker({enablePlanReview: true, enableModelTaskControl: true});
  assert.equal(original.listTools()!.length, 34);
  assert.equal(ASSISTANT_LOOP_CEILINGS.tools, 35); assert.equal(ASSISTANT_LOOP_CEILINGS.contextBytes, 256 * 1024);
  assert.equal(ASSISTANT_LOOP_CEILINGS.providerCalls, 32); assert.equal(ASSISTANT_LOOP_CEILINGS.toolSteps, 31);
  assert.equal(ASSISTANT_LOOP_CEILINGS.turnMs, 180000); assert.equal(ASSISTANT_LOOP_CEILINGS.allocatedOutputTokens, 32 * 8192);
  for (const count of [35, 36]) {
    const f = fixture(), descriptions = Object.freeze([...original.listTools()!, HEADLESS_QUESTION_TOOL_DESCRIPTION,
      ...(count === 36 ? [{...HEADLESS_QUESTION_TOOL_DESCRIPTION, name: "aisb_excess_question"}] : [])]);
    const broker = {...original, listTools: () => descriptions};
    const session = createBoundedFrontierAssistantSession({...f.options, broker, definition: {...f.definition, tools: descriptions}});
    assert.equal(Boolean(session), count === 35);
    if (session) {assert.equal((await session.submit("Inspect.", control())).kind, "message"); session.close();}
    assert.equal(f.inputs.length, count === 35 ? 1 : 0);
  }
});
