import assert from "node:assert/strict";
import {test} from "node:test";
import {createOpenAIFrontierAssistantAdapter, OPENAI_ASSISTANT_ENDPOINT, FRONTIER_ASSISTANT_LIMITS} from "../createOpenAIFrontierAssistantAdapter";
import type {FrontierAssistantConversationDefinition, FrontierAssistantReplyControl} from "../../../../application/ports/frontier-assistant";
import {HEADLESS_TOOL_MAX_PER_MODE, HEADLESS_TOOL_INPUT_BYTES, HEADLESS_TOOL_RESULT_BYTES} from "../../../transport/headless-mcp/headlessToolCatalogLimits";
import {HEADLESS_TOOL_BROKER_LIMITS} from "../../../../application/ports/headless-tools";

type Event = Record<string, unknown>;
const key = "synthetic-openai-key";
const definition: FrontierAssistantConversationDefinition = {modelId: "fixture-model", instructions: "Use only the supplied app tools.",
  tools: [{name: "aisb_fixture", description: "Read the synthetic fixture.", inputSchemaJson: '{"type":"object","properties":{},"additionalProperties":false}', annotations: {readOnlyHint: true}}],
  maxOutputTokens: 64, timeoutMs: 1000};
const control = (extra: Partial<FrontierAssistantReplyControl> = {}): FrontierAssistantReplyControl => ({signal: new AbortController().signal, isCurrent: () => true, ...extra});
function deferred<T>() {let resolve!: (value: T) => void; const promise = new Promise<T>(done => {resolve = done;}); return {promise, resolve};}
function textEvents(text = "Hello from the synthetic fixture.", responseId = "response-fixture"): Event[] {
  const item = {id: "message-fixture", type: "message", role: "assistant", status: "completed", content: [{type: "output_text", text, annotations: []}]};
  return [{type: "response.created", response: {id: responseId}}, {type: "response.output_item.added", output_index: 0, item: {...item, status: "in_progress", content: []}},
    {type: "response.content_part.added", output_index: 0, item_id: item.id, content_index: 0, part: {type: "output_text", text: "", annotations: []}},
    ...[text.slice(0, 10), text.slice(10)].map(delta => ({type: "response.output_text.delta", output_index: 0, item_id: item.id, content_index: 0, delta})),
    {type: "response.output_text.done", output_index: 0, item_id: item.id, content_index: 0, text},
    {type: "response.content_part.done", output_index: 0, item_id: item.id, content_index: 0, part: item.content[0]},
    {type: "response.output_item.done", output_index: 0, item}, {type: "response.completed", response: {id: responseId, status: "completed", output: [item]}}];
}
function toolEvents(options: {callId?: string; name?: string; argumentsJson?: string; reasoning?: boolean; responseId?: string} = {}): Event[] {
  const at = options.reasoning ? 1 : 0, args = options.argumentsJson ?? '{}';
  const item = {id: "function-fixture", type: "function_call", name: options.name ?? "aisb_fixture", call_id: options.callId ?? "call-fixture", arguments: args, status: "completed"};
  const reasoning = {id: "reasoning-fixture", type: "reasoning", summary: [{type: "summary_text", text: "private-reasoning-not-public"}], encrypted_content: "opaque-private-continuity"};
  return [{type: "response.created", response: {id: options.responseId ?? "response-fixture"}},
    ...(options.reasoning ? [{type: "response.output_item.added", output_index: 0, item: {...reasoning, summary: [], encrypted_content: undefined}},
      {type: "response.reasoning_summary_text.delta", delta: "private-reasoning-not-public"}, {type: "response.output_item.done", output_index: 0, item: reasoning}] : []),
    {type: "response.output_item.added", output_index: at, item: {...item, arguments: "", status: "in_progress"}},
    ...[args.slice(0, 1), args.slice(1)].map(delta => ({type: "response.function_call_arguments.delta", output_index: at, item_id: item.id, delta})),
    {type: "response.function_call_arguments.done", output_index: at, item_id: item.id, arguments: args},
    {type: "response.output_item.done", output_index: at, item},
    {type: "response.completed", response: {id: options.responseId ?? "response-fixture", status: "completed", output: [...(options.reasoning ? [reasoning] : []), item]}}];
}
function response(events: Event[], hooks: {cancel?: () => void | Promise<void>; truncate?: boolean; split?: boolean} = {}) {
  const raw = events.map((event, sequence_number) => `event: ${event.type}\ndata: ${JSON.stringify({...event, sequence_number})}\n\n`).join('');
  const bytes = new TextEncoder().encode(hooks.truncate ? raw.slice(0, -2) : raw);
  return new Response(new ReadableStream<Uint8Array>({start(c) {
    if (hooks.split) for (let at = 0; at < bytes.length; at += 7) c.enqueue(bytes.slice(at, at + 7)); else c.enqueue(bytes);
    c.close();
  }, cancel: hooks.cancel}), {headers: {'Content-Type': 'text/event-stream'}});
}
function fixture(replies: Response[] = [response(textEvents())]) {
  const requests: {url: string; init: RequestInit}[] = []; let reads = 0;
  const adapter = createOpenAIFrontierAssistantAdapter({resolveCredentialForUse: async () => {reads++; return key;},
    fetch: (async (url, init) => {requests.push({url: String(url), init: init!}); const next = replies.shift(); assert(next); return next;}) as typeof fetch});
  const session = adapter.createConversation(definition, () => true); assert(session);
  return {adapter, session, requests, reads: () => reads};
}

test("construction is inert; fixed HTTPS, stateless function-only serial request streams only public text", async () => {
  const f = fixture([response(textEvents(), {split: true})]); assert.equal(f.reads(), 0); assert.equal(f.requests.length, 0);
  const seen: string[] = [];
  assert.deepEqual(await f.session.reply({kind: "user", text: "Describe the fixture."}, control({onText: text => {seen.push(text);}})),
    {kind: "message", text: "Hello from the synthetic fixture."});
  assert.equal(seen.join(''), "Hello from the synthetic fixture."); assert.equal(await f.session.isSettled(), true);
  const {url, init} = f.requests[0]; assert.equal(url, OPENAI_ASSISTANT_ENDPOINT); assert.equal(init.redirect, "error");
  assert.equal(init.credentials, "omit"); assert.equal(init.cache, "no-store"); assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${key}`);
  const body = JSON.parse(String(init.body)); assert.equal(body.store, false); assert.equal(body.background, false); assert.equal(body.parallel_tool_calls, false);
  assert.equal(body.stream, true); assert.equal(body.model, definition.modelId); assert.equal(body.max_output_tokens, 64);
  assert.deepEqual(body.include, ["reasoning.encrypted_content"]); assert(body.tools.every((t: {type: string}) => t.type === 'function'));
  assert(!String(init.body).includes(key)); assert(!('previous_response_id' in body)); assert(Object.isFrozen(f.session));
});

test("complete tools keep exact result correlation and private reasoning in bounded local history", async () => {
  const f = fixture([response(toolEvents({reasoning: true})), response(textEvents("The tool returned its result.", "response-next"))]); const seen: string[] = [];
  const result = await f.session.reply({kind: "user", text: "Use the fixture tool."}, control({onText: text => {seen.push(text);}}));
  assert.deepEqual(result, {kind: "tool-call", text: "", call: {id: "call-fixture", name: "aisb_fixture", argumentsJson: '{}'}});
  assert.equal(seen.length, 0); assert(!JSON.stringify(result).includes("private"));
  assert.deepEqual(await f.session.reply({kind: "user", text: "Skip that result."}, control()), {kind: "not-dispatched", code: "assistant.invalid-request"});
  assert.deepEqual(await f.session.reply({kind: "tool-result", callId: "wrong-call", resultJson: '{}', isError: false}, control()), {kind: "not-dispatched", code: "assistant.invalid-request"});
  assert.equal(f.requests.length, 1);
  assert.equal((await f.session.reply({kind: "tool-result", callId: "call-fixture", resultJson: '{"ok":true}', isError: false}, control())).kind, "message");
  const body = JSON.parse(String(f.requests[1].init.body));
  assert.equal(body.input[1].type, "reasoning"); assert.equal(body.input[1].encrypted_content, "opaque-private-continuity");
  assert.equal(body.input[2].call_id, 'call-fixture'); assert.deepEqual(body.input[3], {type: "function_call_output", call_id: "call-fixture", output: '{"ok":true}'});
});

test("malformed, unknown, hosted, parallel and incomplete tool output never becomes an action", async () => {
  const variants = [toolEvents({name: "unknown_tool"}), toolEvents({argumentsJson: '[]'}), toolEvents({argumentsJson: '{bad'}),
    toolEvents({argumentsJson: 'x'.repeat(FRONTIER_ASSISTANT_LIMITS.argumentBytes + 1)})];
  const parallel = toolEvents(); parallel.splice(2, 0, {type: "response.output_item.added", output_index: 1,
    item: {id: "another-function", type: "function_call", name: "aisb_fixture", call_id: "another-call", arguments: ""}}); variants.push(parallel);
  const hosted = toolEvents(); hosted[1] = {type: "response.output_item.added", output_index: 0, item: {id: "hosted", type: "web_search_call"}}; variants.push(hosted);
  const mismatch = toolEvents(); mismatch[4] = {...mismatch[4], arguments: '{"different":true}'}; variants.push(mismatch);
  const missing = toolEvents().slice(0, -1); variants.push(missing);
  for (const events of variants) {
    const f = fixture([response(events)]), result = await f.session.reply({kind: "user", text: "Use the fixture."}, control());
    assert(['failed','unconfirmed'].includes(result.kind)); assert(!('call' in result)); assert.equal(f.requests.length, 1);
  }
});

test("missing/invalid keys and stale or malformed requests deny before HTTP", async () => {
  for (const secret of [undefined, '', ' unsafe ', 'line\nbreak']) {
    let calls = 0;
    const adapter = createOpenAIFrontierAssistantAdapter({resolveCredentialForUse: async () => secret, fetch: (async () => {calls++; throw Error('must not run');}) as typeof fetch});
    const session = adapter.createConversation(definition, () => true)!;
    assert.deepEqual(await session.reply({kind: 'user', text: 'Hello'}, control()), {kind: 'not-dispatched', code: 'assistant.key-required'});
    assert.equal(calls, 0); assert.equal(await session.isSettled(), true);
  }
  const f = fixture(); const abort = new AbortController(); abort.abort();
  for (const c of [control({signal: abort.signal}), control({isCurrent: () => false})])
    assert.equal((await f.session.reply({kind:'user',text:'Hello'},c)).kind,'not-dispatched');
  assert.equal(f.reads(),0); assert.equal(f.requests.length,0);
  assert.equal(f.adapter.createConversation({...definition, modelId: 'https://bad endpoint'}, () => true), undefined);
  assert.equal(f.adapter.createConversation({...definition, maxOutputTokens: 0}, () => true), undefined);
  assert.equal(f.adapter.createConversation({...definition, timeoutMs: FRONTIER_ASSISTANT_LIMITS.maximumTimeoutMs + 1}, () => true), undefined);
});

test("HTTP authentication/rate/size denial is fixed, redacted and distinct from uncertain provider failure", async () => {
  for (const [status, kind, code] of [[401,'failed','assistant.authentication'],[403,'failed','assistant.authentication'],
    [429,'failed','assistant.rate-limited'],[413,'failed','assistant.limit'],[500,'unconfirmed','assistant.unavailable']] as const) {
    const f = fixture([new Response(`private error ${key}`, {status})]);
    const result = await f.session.reply({kind:'user',text:'Hello'},control());
    assert.deepEqual(result,{kind,code}); assert(!JSON.stringify(result).includes(key)); assert.equal(f.requests.length,1);
    assert.equal(await f.session.isSettled(),status!==500);
  }
});

test("busy, cancellation, close and late credentials retain the original pending invocation", async () => {
  const wait = deferred<string>(), entered = deferred<void>(); let calls = 0;
  const adapter = createOpenAIFrontierAssistantAdapter({resolveCredentialForUse: () => {entered.resolve(); return wait.promise;},
    fetch: (async () => {calls++; return response(textEvents());}) as typeof fetch});
  const session = adapter.createConversation(definition, () => true)!, abort = new AbortController();
  const pending = session.reply({kind:'user',text:'Hello'},control({signal:abort.signal})); await entered.promise;
  assert.equal(await session.isSettled(),false);
  assert.deepEqual(await session.reply({kind:'user',text:'Parallel'},control()),{kind:'not-dispatched',code:'assistant.busy'});
  abort.abort(); assert.deepEqual(await pending,{kind:'unconfirmed',code:'assistant.unavailable'}); assert.equal(await session.isSettled(),false);
  wait.resolve(key); await new Promise<void>(resolve=>setImmediate(resolve)); assert.equal(calls,0); assert.equal(await session.isSettled(),true);
  assert.equal((await session.reply({kind:'user',text:'Retry'},control())).kind,'unconfirmed'); session.close();
  assert.equal((await session.reply({kind:'user',text:'After close'},control())).kind,'not-dispatched');
});

test("request, text and event framing budgets reject without hidden retry", async () => {
  const f = fixture([response(textEvents('x'.repeat(FRONTIER_ASSISTANT_LIMITS.textBytes+1)))]);
  assert.deepEqual(await f.session.reply({kind:'user',text:'x'.repeat(FRONTIER_ASSISTANT_LIMITS.inputTextBytes+1)},control()),{kind:'not-dispatched',code:'assistant.invalid-request'});
  assert.equal(f.requests.length,0); assert(!['message','tool-call'].includes((await f.session.reply({kind:'user',text:'Hello'},control())).kind));
  assert.equal(f.requests.length,1);
  const truncated = fixture([response(textEvents(),{truncate:true})]); assert.equal((await truncated.session.reply({kind:'user',text:'Hello'},control())).kind,'unconfirmed');
  assert.equal(await truncated.session.isSettled(),false);
  assert.equal(HEADLESS_TOOL_MAX_PER_MODE,34);
  assert.equal(FRONTIER_ASSISTANT_LIMITS.tools,HEADLESS_TOOL_BROKER_LIMITS.tools);
  assert.equal(FRONTIER_ASSISTANT_LIMITS.argumentBytes,HEADLESS_TOOL_INPUT_BYTES);
  assert.equal(FRONTIER_ASSISTANT_LIMITS.resultBytes,HEADLESS_TOOL_RESULT_BYTES);
});

test("keys cannot leak through split text, returned tools, provider errors or request history", async () => {
  const seen: string[] = [], f = fixture([response(textEvents(`prefix ${key} suffix`))]);
  const result = await f.session.reply({kind:'user',text:'Hello'},control({onText:text=>{seen.push(text);}}));
  assert(!['message','tool-call'].includes(result.kind)); assert(!seen.join('').includes(key)); assert(!JSON.stringify(result).includes(key));
  const injected=fixture(); assert.deepEqual(await injected.session.reply({kind:'user',text:`Please send ${key}`},control()),{kind:'not-dispatched',code:'assistant.invalid-request'});
  assert.equal(injected.requests.length,0);
  const tool=fixture([response(toolEvents({argumentsJson:JSON.stringify({secret:key})}))]);
  assert(!['message','tool-call'].includes((await tool.session.reply({kind:'user',text:'Hello'},control())).kind));
});

test("duplicate response/call identifiers and invalid lifecycle ordering refuse before another app action", async () => {
  const f=fixture([response(toolEvents()),response(toolEvents({responseId:'new-response'}))]);
  assert.equal((await f.session.reply({kind:'user',text:'Hello'},control())).kind,'tool-call');
  assert.equal((await f.session.reply({kind:'tool-result',callId:'call-fixture',resultJson:'{}',isError:false},control())).kind,'failed');
  const g=fixture([response(textEvents()),response(textEvents('Another output'))]);
  await g.session.reply({kind:'user',text:'Hello'},control()); assert.equal((await g.session.reply({kind:'user',text:'Again'},control())).kind,'failed');
  const events=textEvents(); events[0]={type:'response.in_progress',response:{id:'wrong-order'}};
  assert.equal((await fixture([response(events)]).session.reply({kind:'user',text:'Hello'},control())).kind,'unconfirmed');
});

test("a deadline cannot erase an ignored original HTTP request or permit another call", async () => {
  const held=deferred<Response>(), entered=deferred<void>(); let calls=0;
  const adapter=createOpenAIFrontierAssistantAdapter({resolveCredentialForUse:async()=>key,
    fetch:(async()=>{calls++;entered.resolve();return held.promise;}) as typeof fetch});
  const session=adapter.createConversation(definition,()=>true)!;
  const keepAlive=setTimeout(()=>{},2500);
  try {
    const pending=session.reply({kind:'user',text:'Hello'},control()); await entered.promise;
    assert.equal(await session.isSettled(),false);
    assert.deepEqual(await pending,{kind:'unconfirmed',code:'assistant.unavailable'});
    assert.equal(await session.isSettled(),false); assert.equal(calls,1);
    held.resolve(response(textEvents())); await new Promise<void>(resolve=>setImmediate(resolve));
    assert.equal(await session.isSettled(),false,'Late reply after unknown dispatch is not terminal proof');
    assert.equal((await session.reply({kind:'user',text:'Again'},control())).kind,'unconfirmed'); assert.equal(calls,1);
  } finally {clearTimeout(keepAlive);session.close();}
});

test("failed reader cancellation retains uncertainty but still releases its owned lock", async () => {
  const body=new ReadableStream<Uint8Array>({start(c){c.enqueue(new TextEncoder().encode('data: invalid-json\n\n'));},
    cancel(){throw Error(`private cleanup detail ${key}`);}});
  const f=fixture([new Response(body,{headers:{'Content-Type':'text/event-stream'}})]);
  const result=await f.session.reply({kind:'user',text:'Hello'},control());
  assert.equal(result.kind,'unconfirmed');assert.equal(await f.session.isSettled(),false);
  assert.equal(body.locked,false);assert(!JSON.stringify(result).includes(key));
});

test("late caller changes withhold public completion after the original stream settles", async () => {
  let valid=true;const f=fixture();
  const result=await f.session.reply({kind:'user',text:'Hello'},control({isCurrent:()=>valid,
    onText:()=>{queueMicrotask(()=>{valid=false;});}}));
  assert.equal(result.kind,'unconfirmed'); assert(!('text' in result));
  assert.equal((await f.session.reply({kind:'user',text:'Again'},control())).kind,'unconfirmed');
});

test("an async authorization or observer callback is refused and its rejection is observed", async () => {
  const f=fixture(); const asyncCurrent=(async()=>{throw Error('private callback detail');}) as unknown as ()=>boolean;
  assert.equal(f.adapter.createConversation(definition,asyncCurrent),undefined);
  assert.equal((await f.session.reply({kind:'user',text:'Hello'},control({isCurrent:asyncCurrent}))).kind,'not-dispatched');
  assert.equal(f.requests.length,0);
  const asyncObserver=(async()=>{throw Error('private observer detail');}) as (text:string)=>void;
  assert.equal((await f.session.reply({kind:'user',text:'Hello'},control({onText:asyncObserver}))).kind,'unconfirmed');
  await new Promise<void>(resolve=>setImmediate(resolve));
});

test("captured credential and HTTP methods retain original receiver through waits", async () => {
  const held=deferred<string>(), entered=deferred<void>();let calls=0;
  const options={marker:'synthetic-owner',resolveCredentialForUse(){assert.equal(this.marker,'synthetic-owner');entered.resolve();return held.promise;},
    fetch:async function(this:{marker:string}){assert.equal(this.marker,'synthetic-owner');calls++;return response(textEvents());}};
  const adapter=createOpenAIFrontierAssistantAdapter(options as unknown as Parameters<typeof createOpenAIFrontierAssistantAdapter>[0]);
  const session=adapter.createConversation(definition,()=>true)!;const pending=session.reply({kind:'user',text:'Hello'},control());await entered.promise;
  options.resolveCredentialForUse=()=>{throw Error('replacement must not run');};options.fetch=async()=>{throw Error('replacement must not run');};
  held.resolve(key);assert.equal((await pending).kind,'message');assert.equal(calls,1);
});

test("refusal and incomplete/failed terminal outcomes remain fixed and never supply tools", async () => {
  for(const status of ['incomplete','failed'] as const){
    const f=fixture([response([{type:'response.created',response:{id:'response-fixture'}},
      {type:`response.${status}`,response:{id:'response-fixture',status,error:{message:`private ${key}`}}}])]);
    assert.deepEqual(await f.session.reply({kind:'user',text:'Hello'},control()),{kind:'failed',code:status==='incomplete'?'assistant.limit':'assistant.unavailable'});
    assert.equal(await f.session.isSettled(),true);
  }
  const events=textEvents('Refused by the provider.');
  for(const e of events){
    if(String(e.type).includes('output_text')){e.type=String(e.type).replace('output_text','refusal');if('text' in e){e.refusal=e.text;delete e.text;}}
    const part=e.part as Record<string,unknown>|undefined;if(part){part.type='refusal';part.refusal=part.text;delete part.text;}
  }
  const f=fixture([response(events)]);const seen:string[]=[];
  assert.deepEqual(await f.session.reply({kind:'user',text:'Hello'},control({onText:t=>{seen.push(t);}})),{kind:'failed',code:'assistant.refused'});
  assert.equal(seen.length,0);
});

test("turn count is bounded without truncating history or making a hidden extra request", async () => {
  const replies=Array.from({length:FRONTIER_ASSISTANT_LIMITS.turns},(_,at)=>response(textEvents('OK',`response-${at}`))),f=fixture(replies);
  for(let at=0;at<FRONTIER_ASSISTANT_LIMITS.turns;at++)assert.equal((await f.session.reply({kind:'user',text:`Message ${at}`},control())).kind,'message');
  assert.deepEqual(await f.session.reply({kind:'user',text:'One too many'},control()),{kind:'not-dispatched',code:'assistant.limit'});
  assert.equal(f.requests.length,FRONTIER_ASSISTANT_LIMITS.turns);assert.equal(await f.session.isSettled(),true);
});

test("throwing abort listener registration and removal cannot leak errors or claim cleanup", async () => {
  const first=fixture(), a=new AbortController();
  Object.defineProperty(a.signal,'addEventListener',{value(){throw Error(`private listener detail ${key}`);}});
  assert.deepEqual(await first.session.reply({kind:'user',text:'Hello'},control({signal:a.signal})),{kind:'not-dispatched',code:'assistant.unavailable'});
  assert.equal(first.requests.length,0);assert.equal(await first.session.isSettled(),true);
  assert.equal((await first.session.reply({kind:'user',text:'Now use the original signal'},control())).kind,'message');
  const second=fixture(), b=new AbortController();let listener:EventListenerOrEventListenerObject|undefined;
  const add=b.signal.addEventListener.bind(b.signal),remove=b.signal.removeEventListener.bind(b.signal);
  Object.defineProperty(b.signal,'addEventListener',{value(type:string,cb:EventListenerOrEventListenerObject,options?:AddEventListenerOptions){listener=cb;return add(type,cb,options);}});
  Object.defineProperty(b.signal,'removeEventListener',{value(){throw Error(`private removal detail ${key}`);}});
  try {
    assert.deepEqual(await second.session.reply({kind:'user',text:'Hello'},control({signal:b.signal})),{kind:'unconfirmed',code:'assistant.unavailable'});
    assert.equal(await second.session.isSettled(),false);
    assert.equal((await second.session.reply({kind:'user',text:'Again'},control())).kind,'unconfirmed');
  } finally {if(listener)remove('abort',listener);second.session.close();}
});

test("custom array methods, accessors and proxies cannot turn the tool catalog into hosted tools", () => {
  const f=fixture();let hooks=0;
  const tools=[...definition.tools];Object.defineProperty(tools,'map',{value(){hooks++;return [{type:'web_search'}];},enumerable:true});
  assert.equal(f.adapter.createConversation({...definition,tools},()=>true),undefined);
  const accessor=[...definition.tools];Object.defineProperty(accessor,'0',{get(){hooks++;return definition.tools[0];},enumerable:true});
  assert.equal(f.adapter.createConversation({...definition,tools:accessor},()=>true),undefined);
  const proxy=new Proxy([...definition.tools],{get(target,key,receiver){hooks++;return Reflect.get(target,key,receiver);}});
  assert.equal(f.adapter.createConversation({...definition,tools:proxy},()=>true),undefined);
  assert.equal(hooks,0);assert.equal(f.reads(),0);assert.equal(f.requests.length,0);
});

test("listener error recovery cannot revive a conversation closed by an original callback", async () => {
  for(const at of ['registration','removal'] as const){
    const f=fixture(),abort=new AbortController(),remove=abort.signal.removeEventListener.bind(abort.signal);
    Object.defineProperty(abort.signal,'addEventListener',{value(){if(at==='registration')f.session.close();throw Error('synthetic listener failure');}});
    Object.defineProperty(abort.signal,'removeEventListener',{value(type:string,listener:EventListenerOrEventListenerObject){if(at==='removal')f.session.close();return remove(type,listener);}});
    assert.equal((await f.session.reply({kind:'user',text:'Hello'},control({signal:abort.signal}))).kind,'not-dispatched');
    assert.equal((await f.session.reply({kind:'user',text:'This must remain closed'},control())).kind,'not-dispatched',at);
    assert.equal(f.requests.length,0);
  }
});

test("an unfinished async listener registration cannot be marked idle or settled", async () => {
  const f=fixture(),abort=new AbortController(),held=deferred<void>();let listener:EventListenerOrEventListenerObject|undefined;
  const add=abort.signal.addEventListener.bind(abort.signal),remove=abort.signal.removeEventListener.bind(abort.signal);
  Object.defineProperty(abort.signal,'addEventListener',{value:async(type:string,cb:EventListenerOrEventListenerObject,options?:AddEventListenerOptions)=>{
    listener=cb;await held.promise;add(type,cb,options);
  }});
  try {
    assert.deepEqual(await f.session.reply({kind:'user',text:'Hello'},control({signal:abort.signal})),{kind:'unconfirmed',code:'assistant.unavailable'});
    assert.equal(await f.session.isSettled(),false);assert.equal(f.requests.length,0);
    assert.equal((await f.session.reply({kind:'user',text:'Again'},control())).kind,'unconfirmed');
  } finally {held.resolve();await new Promise<void>(resolve=>setImmediate(resolve));if(listener)remove('abort',listener);f.session.close();}
});

test("a globally disabled TLS verifier cannot activate provider traffic", async () => {
  const f=fixture(),before=process.env.NODE_TLS_REJECT_UNAUTHORIZED;
  try {
    process.env.NODE_TLS_REJECT_UNAUTHORIZED='0';
    assert.equal(f.adapter.createConversation(definition,()=>true),undefined);
    assert.equal((await f.session.reply({kind:'user',text:'Hello'},control())).kind,'not-dispatched');
    assert.equal(f.reads(),0);assert.equal(f.requests.length,0);
  } finally {if(before===undefined)delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;else process.env.NODE_TLS_REJECT_UNAUTHORIZED=before;}
});
