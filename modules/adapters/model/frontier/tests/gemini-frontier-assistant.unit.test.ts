import assert from "node:assert/strict";
import {test} from "node:test";
import {createGeminiFrontierAssistantAdapter, GEMINI_ASSISTANT_ENDPOINT} from "../createGeminiFrontierAssistantAdapter";
import {FRONTIER_ASSISTANT_LIMITS} from "../createFrontierAssistantProviderAdapter";
import type {FrontierAssistantConversationDefinition} from "../../../../application/ports/frontier-assistant";

type Event = Record<string, unknown>;
const key = "synthetic-gemini-key";
const definition: FrontierAssistantConversationDefinition = {modelId: "fixture-gemini", instructions: "Use only app tools.", maxOutputTokens: 64, timeoutMs: 1000,
  tools: [{name: "aisb_fixture", description: "Read the fixture.", inputSchemaJson: '{"type":"object","properties":{},"additionalProperties":false}', annotations: {readOnlyHint: true}}]};
const control = () => ({signal: new AbortController().signal, isCurrent: () => true});
const start = (id = "v1_fixture+/="): Event => ({event_type: "interaction.created", interaction: {id, status: "in_progress", object: "interaction"}});
const end = (status = "completed", id = "v1_fixture+/="): Event[] => [
  {event_type: "interaction.completed", interaction: {id, status, object: "interaction"}}, {event_type: "done"}];
function textEvents(text = "Hello from Gemini — fixture.", id?: string): Event[] {return [start(id),
  {event_type: "interaction.status_update", interaction_id: id ?? "v1_fixture+/=", status: "in_progress"},
  {event_type: "step.start", index: 0, step: {type: "model_output"}},
  {event_type: "step.delta", index: 0, delta: {type: "text", text: text.slice(0, 8)}},
  {event_type: "step.delta", index: 0, delta: {type: "text", text: text.slice(8)}},
  {event_type: "step.stop", index: 0}, ...end("completed", id)];}
function toolEvents(options: {thought?: boolean; args?: string; name?: string; callId?: string} = {}): Event[] {
  const at = options.thought ? 1 : 0, args = options.args ?? '{"value":1}';
  return [start(), ...(options.thought ? [
    {event_type: "step.start", index: 0, step: {type: "thought"}},
    {event_type: "step.delta", index: 0, delta: {type: "thought_signature", signature: "opaque-private-signature+/="}},
    {event_type: "step.stop", index: 0}] : []),
    {event_type: "step.start", index: at, step: {type: "function_call", id: options.callId ?? "call_fixture+/=", name: options.name ?? "aisb_fixture", arguments: {}}},
    ...[args.slice(0, 1), args.slice(1)].map(argumentsPart => ({event_type: "step.delta", index: at, delta: {type: "arguments_delta", arguments: argumentsPart}})),
    {event_type: "step.stop", index: at}, ...end("requires_action")];
}
function rawEvents(events: Event[]) {return events.map(e => e.event_type === "done" ? "event: done\ndata: [DONE]\n\n"
  : `event: ${e.event_type}\ndata: ${JSON.stringify(e)}\n\n`).join("");}
function response(events: Event[], split = false) {
  const data = new TextEncoder().encode(rawEvents(events));
  return new Response(new ReadableStream<Uint8Array>({start(c) {if (split) for (let at = 0; at < data.length; at += 5) c.enqueue(data.slice(at, at + 5));
    else c.enqueue(data); c.close();}}), {headers: {"Content-Type": "text/event-stream"}});
}
function fixture(streams: Event[][], split = false) {
  const requests: {url: string; init: RequestInit}[] = [];
  const adapter = createGeminiFrontierAssistantAdapter({resolveCredentialForUse: async () => key,
    fetch: (async (url, init) => {requests.push({url: String(url), init: init!}); return response(streams[requests.length - 1], split);}) as typeof fetch});
  return {adapter, session: adapter.createConversation(definition, () => true)!, requests};
}

test("Gemini streams split UTF-8 through the fixed stateless Interactions endpoint and header policy", async () => {
  const f = fixture([textEvents()], true), seen: string[] = []; assert.equal(f.requests.length, 0); assert.equal(f.adapter.provider, "gemini");
  assert.deepEqual(await f.session.reply({kind: "user", text: "Describe the fixture."}, {...control(), onText: t => {seen.push(t);}}), {kind: "message", text: "Hello from Gemini — fixture."});
  assert.equal(seen.join(""), "Hello from Gemini — fixture."); assert.equal(await f.session.isSettled(), true);
  const {url, init} = f.requests[0], headers = new Headers(init.headers), body = JSON.parse(String(init.body));
  assert.equal(url, "https://generativelanguage.googleapis.com/v1beta/interactions"); assert.equal(url, GEMINI_ASSISTANT_ENDPOINT);
  assert.equal(headers.get("x-goog-api-key"), key); assert(!headers.has("authorization")); assert(!headers.has("x-api-key")); assert(!headers.has("anthropic-version"));
  assert.equal(init.redirect, "error"); assert.equal(init.credentials, "omit"); assert.equal(init.cache, "no-store");
  assert.equal(body.store, false); assert.equal(body.background, false); assert.equal(body.stream, true); assert.equal(body.system_instruction, definition.instructions);
  assert.deepEqual(body.input, [{type: "user_input", content: [{type: "text", text: "Describe the fixture."}]}]);
  assert.deepEqual(body.generation_config, {tool_choice: "auto", thinking_summaries: "none", max_output_tokens: 64});
  assert.deepEqual(body.tools, [{type: "function", name: "aisb_fixture", description: "Read the fixture.", parameters: JSON.parse(definition.tools[0].inputSchemaJson)}]);
  for (const field of ["previous_interaction_id", "agent", "agent_config", "environment"]) assert(!(field in body));
  assert(!String(init.body).includes(key));
});

test("stateless continuation replays original private signature and exact named function/result steps", async () => {
  const f = fixture([toolEvents({thought: true}), textEvents("Received the exact result.", "v1_next")]), seen: string[] = [];
  const outcome = await f.session.reply({kind: "user", text: "Use the fixture."}, {...control(), onText: t => {seen.push(t);}});
  assert.deepEqual(outcome, {kind: "tool-call", text: "", call: {id: "call_fixture+/=", name: "aisb_fixture", argumentsJson: '{"value":1}'}});
  assert.equal(seen.length, 0); assert(!JSON.stringify(outcome).includes("private"));
  assert.equal((await f.session.reply({kind: "tool-result", callId: "wrong", resultJson: "{}", isError: false}, control())).kind, "not-dispatched");
  assert.equal((await f.session.reply({kind: "user", text: "Skip tool"}, control())).kind, "not-dispatched"); assert.equal(f.requests.length, 1);
  assert.equal((await f.session.reply({kind: "tool-result", callId: "call_fixture+/=", resultJson: '{"ok":false}', isError: true}, control())).kind, "message");
  const body = JSON.parse(String(f.requests[1].init.body));
  assert.deepEqual(body.input, [
    {type: "user_input", content: [{type: "text", text: "Use the fixture."}]},
    {type: "thought", signature: "opaque-private-signature+/="},
    {type: "function_call", id: "call_fixture+/=", name: "aisb_fixture", arguments: {value: 1}},
    {type: "function_result", name: "aisb_fixture", call_id: "call_fixture+/=", result: [{type: "text", text: '{"ok":false}'}], is_error: true},
  ]); assert(!("previous_interaction_id" in body)); assert.equal(await f.session.isSettled(), true);
});

test("unknown, hosted, media and parallel actions never become app tool suggestions", async () => {
  const variants = [toolEvents({name: "not-an-app-tool"})];
  for (const type of ["google_search_call", "code_execution_call", "mcp_server_tool_call", "agent_call", "function_result"]) {
    const e = toolEvents(); (e[1].step as Event).type = type; variants.push(e);
  }
  const parallel = toolEvents(); parallel.splice(5, 0, {event_type: "step.start", index: 1, step: {type: "function_call", id: "second", name: "aisb_fixture", arguments: {}}}); variants.push(parallel);
  const media = textEvents(); media[3] = {event_type: "step.delta", index: 0, delta: {type: "image", data: "not-an-image"}}; variants.push(media);
  for (const events of variants) {const f = fixture([events]), r = await f.session.reply({kind: "user", text: "Use the fixture."}, control());
    assert.equal(r.kind, "unconfirmed"); assert(!("call" in r)); assert.equal(await f.session.isSettled(), false); assert.equal(f.requests.length, 1);}
});

test("partial, array and malformed function JSON cannot return actions even after authentic completion", async () => {
  for (const args of ["{", "[]", "null", "{bad"]) {const f = fixture([toolEvents({args})]);
    assert.deepEqual(await f.session.reply({kind: "user", text: "Use the fixture."}, control()), {kind: "failed", code: "assistant.invalid-response"});
    assert.equal(await f.session.isSettled(), true);
  }
  const f = fixture([toolEvents({args: "x".repeat(FRONTIER_ASSISTANT_LIMITS.argumentBytes + 1)})]);
  assert.equal((await f.session.reply({kind: "user", text: "Use the fixture."}, control())).kind, "unconfirmed");
});

test("interaction identity, step order and stopped-state correlation are mandatory", async () => {
  const wrongId = textEvents(); (wrongId[wrongId.length - 2].interaction as Event).id = "foreign";
  const wrongStatus = textEvents(); wrongStatus[1].interaction_id = "foreign";
  const wrongIndex = textEvents(); wrongIndex[3].index = 3;
  const interleaved = textEvents(); interleaved.splice(3, 0, {event_type: "step.start", index: 1, step: {type: "model_output"}});
  const unstopped = textEvents(); unstopped.splice(5, 1);
  for (const events of [wrongId, wrongStatus, wrongIndex, interleaved, unstopped]) {
    const f = fixture([events]); assert.equal((await f.session.reply({kind: "user", text: "Hello"}, control())).kind, "unconfirmed"); assert.equal(await f.session.isSettled(), false);
  }
});

test("terminal status must agree with exactly one complete function suggestion", async () => {
  const wrong = toolEvents(); (wrong[wrong.length - 2].interaction as Event).status = "completed";
  const noCall = textEvents(); (noCall[noCall.length - 2].interaction as Event).status = "requires_action";
  const unknown = textEvents(); (unknown[unknown.length - 2].interaction as Event).status = "unknown";
  for (const [events, expected] of [[wrong, "failed"], [noCall, "failed"], [unknown, "unconfirmed"]] as const) {
    const f = fixture([[...events]]); assert.equal((await f.session.reply({kind: "user", text: "Hello"}, control())).kind, expected);
    assert.equal(await f.session.isSettled(), expected === "failed");
  }
});

test("private thought signatures remain complete and cannot be replaced or exposed as output", async () => {
  const absent = toolEvents({thought: true}); absent.splice(2, 1);
  const duplicate = toolEvents({thought: true}); duplicate.splice(3, 0, {...duplicate[2]});
  const summary = toolEvents({thought: true}); summary[2] = {event_type: "step.delta", index: 0, delta: {type: "thought_summary", text: "private summary"}};
  for (const [events, expected] of [[absent, "failed"], [duplicate, "unconfirmed"], [summary, "unconfirmed"]] as const) {
    const f = fixture([[...events]]), seen: string[] = []; const result = await f.session.reply({kind: "user", text: "Hello"}, {...control(), onText: t => {seen.push(t);}});
    assert.equal(result.kind, expected); assert.equal(seen.length, 0); assert(!JSON.stringify(result).includes("private"));
  }
});

test("lost completion and framing errors preserve uncertainty without hidden retry", async () => {
  for (const events of [textEvents().slice(0, -2), [start(), {event_type: "done"}], [...textEvents(), {event_type: "step.stop", index: 0}]]) {
    const f = fixture([events]); const r = await f.session.reply({kind: "user", text: "Hello"}, control()); assert(!["message", "tool-call"].includes(r.kind)); assert.equal(f.requests.length, 1);
    if (!events.some(e => e.event_type === "interaction.completed")) {assert.equal(await f.session.isSettled(), false);
      assert.equal((await f.session.reply({kind: "user", text: "Retry"}, control())).kind, "unconfirmed");}
  }
  const adapter = createGeminiFrontierAssistantAdapter({resolveCredentialForUse: async () => key,
    fetch: (async () => new Response(rawEvents(textEvents()).replace("event: step.delta", "event: unrelated"), {headers: {"Content-Type": "text/event-stream"}})) as typeof fetch});
  assert.equal((await adapter.createConversation(definition, () => true)!.reply({kind: "user", text: "Hello"}, control())).kind, "unconfirmed");
});

test("provider errors and split credential echoes produce fixed failures without leaking secrets", async () => {
  for (const events of [[start(), {event_type: "error", error: {code: "gateway_timeout", message: `private ${key}`}}],
    textEvents(key), toolEvents({args: JSON.stringify({secret: key})}), toolEvents({thought: true}).map(e => e.event_type === "step.delta" && (e.delta as Event).type === "thought_signature"
      ? {...e, delta: {type: "thought_signature", signature: key}} : e)]) {
    const f = fixture([events]), seen: string[] = []; const result = await f.session.reply({kind: "user", text: "Hello"}, {...control(), onText: t => {seen.push(t);}});
    assert(!["message", "tool-call"].includes(result.kind)); assert(!JSON.stringify(result).includes(key)); assert(!seen.join("").includes(key));
  }
});

test("normal completed empty-argument tools keep the exact empty object", async () => {
  const events = toolEvents({args: "{}"}); events.splice(2, 2); const f = fixture([events]);
  assert.deepEqual(await f.session.reply({kind: "user", text: "Use the fixture."}, control()), {kind: "tool-call", text: "", call: {id: "call_fixture+/=", name: "aisb_fixture", argumentsJson: "{}"}});
});

test("only the exact named done sentinel can complete an original Gemini stream", async () => {
  for (const replacement of ['event: done\ndata: {"event_type":"done"}\n\n', 'data: {"event_type":"done"}\n\n',
    'data: [DONE]\n\n', 'event: unrelated\ndata: [DONE]\n\n', 'event: done\ndata: [DONE] \n\n']) {
    const adapter = createGeminiFrontierAssistantAdapter({resolveCredentialForUse: async () => key,
      fetch: (async () => new Response(rawEvents(toolEvents()).replace("event: done\ndata: [DONE]\n\n", replacement), {headers: {"Content-Type": "text/event-stream"}})) as typeof fetch});
    const session = adapter.createConversation(definition, () => true)!;
    const result = await session.reply({kind: "user", text: "Use the fixture."}, control());
    assert(!["message", "tool-call"].includes(result.kind)); assert(!("call" in result));
  }
});

test("documented incomplete, failed and cancelled terminals report fixed failures without actions or history", async () => {
  for (const [status, code] of [["incomplete", "assistant.limit"], ["failed", "assistant.unavailable"], ["cancelled", "assistant.unavailable"]] as const) {
    const events = toolEvents({args: "{"}); events.splice(-2, 0, {event_type: "interaction.status_update", interaction_id: "v1_fixture+/=", status});
    (events[events.length - 2].interaction as Event).status = status;
    const f = fixture([events, textEvents("New user message.", "v1_new")]);
    assert.deepEqual(await f.session.reply({kind: "user", text: "Use the fixture."}, control()), {kind: "failed", code}); assert.equal(await f.session.isSettled(), true);
    assert.equal((await f.session.reply({kind: "user", text: "New request."}, control())).kind, "message");
    assert.deepEqual(JSON.parse(String(f.requests[1].init.body)).input, [{type: "user_input", content: [{type: "text", text: "New request."}]}]);
  }
});

test("status updates alone never settle or automatically resume an interaction", async () => {
  for (const status of ["requires_action", "completed", "failed", "cancelled", "incomplete", "requires_continuation"]) {
    const f = fixture([[start(), {event_type: "interaction.status_update", interaction_id: "v1_fixture+/=", status, continuation_token: "private-resume-token"}]]);
    assert.equal((await f.session.reply({kind: "user", text: "Hello"}, control())).kind, "unconfirmed"); assert.equal(await f.session.isSettled(), false); assert.equal(f.requests.length, 1);
  }
});

test("optional interaction object metadata may be absent, while wrong present types refuse", async () => {
  const absent = textEvents(); delete (absent[0].interaction as Event).object; delete (absent[absent.length - 2].interaction as Event).object;
  assert.equal((await fixture([absent]).session.reply({kind: "user", text: "Hello"}, control())).kind, "message");
  const wrong = textEvents(); (wrong[0].interaction as Event).object = "other-resource";
  assert.equal((await fixture([wrong]).session.reply({kind: "user", text: "Hello"}, control())).kind, "unconfirmed");
});

test("optional final step data must agree with streamed text, function and private signature", async () => {
  const normal = toolEvents({thought: true}), finalSteps = [
    {type: "thought", signature: "opaque-private-signature+/="},
    {type: "function_call", id: "call_fixture+/=", name: "aisb_fixture", arguments: {value: 1}}];
  (normal[normal.length - 2].interaction as Event).steps = finalSteps;
  assert.equal((await fixture([normal]).session.reply({kind: "user", text: "Hello"}, control())).kind, "tool-call");
  for (const changed of [[finalSteps[0], {...finalSteps[1], arguments: {value: 2}}],
    [{...finalSteps[0], signature: "replaced"}, finalSteps[1]], [...finalSteps, {type: "google_search_call", id: "hosted"}]]) {
    const events = toolEvents({thought: true}); (events[events.length - 2].interaction as Event).steps = changed;
    const r = await fixture([events]).session.reply({kind: "user", text: "Hello"}, control()); assert(!["message", "tool-call"].includes(r.kind));
  }
  const text = textEvents(); (text[text.length - 2].interaction as Event).steps = [{type: "model_output", content: [{type: "text", text: "different"}]}];
  assert.equal((await fixture([text]).session.reply({kind: "user", text: "Hello"}, control())).kind, "failed");
});
