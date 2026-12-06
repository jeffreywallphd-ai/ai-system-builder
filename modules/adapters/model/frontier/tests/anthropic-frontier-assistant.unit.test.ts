import assert from "node:assert/strict";
import {test} from "node:test";
import {createAnthropicFrontierAssistantAdapter, ANTHROPIC_ASSISTANT_ENDPOINT} from "../createAnthropicFrontierAssistantAdapter";
import {FRONTIER_ASSISTANT_LIMITS} from "../createFrontierAssistantProviderAdapter";
import type {FrontierAssistantConversationDefinition} from "../../../../application/ports/frontier-assistant";

type Event=Record<string,unknown>;
const key='synthetic-anthropic-key';
const definition:FrontierAssistantConversationDefinition={modelId:'fixture-claude',instructions:'Use only the supplied app tool.',maxOutputTokens:64,timeoutMs:1000,
  tools:[{name:'aisb_fixture',description:'Read the synthetic fixture.',inputSchemaJson:'{"type":"object","properties":{},"additionalProperties":false}',annotations:{readOnlyHint:true}}]};
const control=()=>({signal:new AbortController().signal,isCurrent:()=>true});
const start=(id='msg-fixture'):Event=>({type:'message_start',message:{id,type:'message',role:'assistant',content:[],stop_reason:null}});
const end=(stop='end_turn'):Event[]=>[{type:'message_delta',delta:{stop_reason:stop},usage:{output_tokens:12}},{type:'message_stop'}];
function textEvents(text='Hello from the Claude fixture.',id='msg-fixture'):Event[]{return [start(id),
  {type:'content_block_start',index:0,content_block:{type:'text',text:''}},
  {type:'content_block_delta',index:0,delta:{type:'text_delta',text:text.slice(0,8)}},
  {type:'content_block_delta',index:0,delta:{type:'text_delta',text:text.slice(8)}},
  {type:'content_block_stop',index:0},...end()];}
function toolEvents(options:{thinking?:boolean;redacted?:boolean;name?:string;args?:string;callId?:string;id?:string}={}):Event[]{
  const before:Event[]=[],at=options.thinking||options.redacted?1:0,args=options.args??'{}';
  if(options.thinking)before.push({type:'content_block_start',index:0,content_block:{type:'thinking',thinking:'',signature:''}},
    {type:'content_block_delta',index:0,delta:{type:'thinking_delta',thinking:'private-reasoning-text'}},
    {type:'content_block_delta',index:0,delta:{type:'signature_delta',signature:'private-original-signature'}},{type:'content_block_stop',index:0});
  if(options.redacted)before.push({type:'content_block_start',index:0,content_block:{type:'redacted_thinking',data:'opaque-private-thinking'}},{type:'content_block_stop',index:0});
  return [start(options.id),...before,{type:'content_block_start',index:at,content_block:{type:'tool_use',id:options.callId??'call-fixture',name:options.name??'aisb_fixture',input:{}}},
    ...[args.slice(0,1),args.slice(1)].map(partial_json=>({type:'content_block_delta',index:at,delta:{type:'input_json_delta',partial_json}})),
    {type:'content_block_stop',index:at},...end('tool_use')];
}
function response(events:Event[],split=false){const bytes=new TextEncoder().encode(events.map(e=>`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''));
  return new Response(new ReadableStream<Uint8Array>({start(c){if(split)for(let at=0;at<bytes.length;at+=5)c.enqueue(bytes.slice(at,at+5));else c.enqueue(bytes);c.close();}}),{headers:{'Content-Type':'text/event-stream'}});}
function fixture(events:Event[][]=[textEvents()]){const requests:{url:string;init:RequestInit}[]=[];let reads=0;
  const adapter=createAnthropicFrontierAssistantAdapter({resolveCredentialForUse:async()=>{reads++;return key;},fetch:(async(url,init)=>{
    requests.push({url:String(url),init:init!});const next=events.shift();assert(next);return response(next,true);
  }) as typeof fetch});const session=adapter.createConversation(definition,()=>true);assert(session);return {adapter,session,requests,reads:()=>reads};}

test('Messages request uses exact endpoint, header revision, shared bounds and the documented single-tool option',async()=>{
  const f=fixture(),seen:string[]=[];assert.equal(f.reads(),0);assert.equal(f.adapter.provider,'anthropic');
  assert.deepEqual(await f.session.reply({kind:'user',text:'Describe the fixture.'},{...control(),onText:t=>{seen.push(t);}}),{kind:'message',text:'Hello from the Claude fixture.'});
  assert.equal(seen.join(''),'Hello from the Claude fixture.');assert.equal(await f.session.isSettled(),true);
  const {url,init}=f.requests[0],headers=new Headers(init.headers),body=JSON.parse(String(init.body));
  assert.equal(url,ANTHROPIC_ASSISTANT_ENDPOINT);assert.equal(init.redirect,'error');assert.equal(init.credentials,'omit');
  assert.equal(headers.get('x-api-key'),key);assert.equal(headers.get('anthropic-version'),'2023-06-01');assert.equal(headers.has('authorization'),false);
  assert.deepEqual(body.tool_choice,{type:'auto',disable_parallel_tool_use:true});assert.equal(body.max_tokens,64);assert.equal(body.system,definition.instructions);
  assert.equal(body.stream,true);assert.deepEqual(body.messages,[{role:'user',content:'Describe the fixture.'}]);assert(!('mcp_servers' in body));
  assert(body.tools.every((t:Record<string,unknown>)=>!('type' in t)&&'input_schema' in t));assert(!String(init.body).includes(key));
});

test('signed and redacted thinking stay private while exact original tool results retain continuity',async()=>{
  for(const kind of ['thinking','redacted'] as const){
    const f=fixture([toolEvents({[kind]:true}),textEvents('The original tool result was received.','msg-next')]),seen:string[]=[];
    const outcome=await f.session.reply({kind:'user',text:'Use the fixture.'},{...control(),onText:t=>{seen.push(t);}});
    assert.deepEqual(outcome,{kind:'tool-call',text:'',call:{id:'call-fixture',name:'aisb_fixture',argumentsJson:'{}'}});assert.equal(seen.length,0);
    assert(!JSON.stringify(outcome).includes('private'));assert.equal((await f.session.reply({kind:'tool-result',callId:'wrong',resultJson:'{}',isError:false},control())).kind,'not-dispatched');
    assert.equal((await f.session.reply({kind:'tool-result',callId:'call-fixture',resultJson:'{"ok":false}',isError:true},control())).kind,'message');
    const body=JSON.parse(String(f.requests[1].init.body)),assistant=body.messages[1];assert.equal(assistant.role,'assistant');
    if(kind==='thinking')assert.deepEqual(assistant.content[0],{type:'thinking',thinking:'private-reasoning-text',signature:'private-original-signature'});
    else assert.deepEqual(assistant.content[0],{type:'redacted_thinking',data:'opaque-private-thinking'});
    assert.equal(assistant.content[1].id,'call-fixture');assert.deepEqual(body.messages[2],{role:'user',content:[{type:'tool_result',tool_use_id:'call-fixture',content:'{"ok":false}',is_error:true}]});
  }
});

test('unknown, parallel, programmatic, hosted and malformed tool blocks never become app actions',async()=>{
  const variants=[toolEvents({name:'not-an-app-tool'}),toolEvents({args:'[]'}),toolEvents({args:'{bad'}),toolEvents({args:'x'.repeat(FRONTIER_ASSISTANT_LIMITS.argumentBytes+1)})];
  const parallel=toolEvents();parallel.splice(5,0,{type:'content_block_start',index:1,content_block:{type:'tool_use',id:'another-call',name:'aisb_fixture',input:{}}});variants.push(parallel);
  const hosted=toolEvents();hosted[1]={type:'content_block_start',index:0,content_block:{type:'server_tool_use',name:'web_search',id:'hosted'}};variants.push(hosted);
  const programmatic=toolEvents();(programmatic[1].content_block as Record<string,unknown>).caller={type:'code_execution_20250825',tool_id:'hosted'};variants.push(programmatic);
  const unfinished=toolEvents().slice(0,-1);variants.push(unfinished);
  const wrongStop=toolEvents();wrongStop[wrongStop.length-2]={type:'message_delta',delta:{stop_reason:'end_turn'}};variants.push(wrongStop);
  for(const events of variants){const f=fixture([events]),outcome=await f.session.reply({kind:'user',text:'Use the fixture.'},control());
    assert(['failed','unconfirmed'].includes(outcome.kind));assert(!('call' in outcome));assert.equal(f.requests.length,1);}
});

test('missing or duplicate reasoning signatures and out-of-order blocks refuse without public thinking',async()=>{
  const missing=toolEvents({thinking:true});missing.splice(3,1);
  const duplicate=toolEvents({thinking:true});duplicate.splice(4,0,{type:'content_block_delta',index:0,delta:{type:'signature_delta',signature:'replacement'}});
  const wrongIndex=textEvents();wrongIndex[2]={type:'content_block_delta',index:3,delta:{type:'text_delta',text:'unknown'}};
  for(const [events,expected]of [[missing,'failed'],[duplicate,'unconfirmed'],[wrongIndex,'unconfirmed']] as const){const f=fixture([[...events]]),seen:string[]=[];
    assert.equal((await f.session.reply({kind:'user',text:'Hello'},{...control(),onText:t=>{seen.push(t);}})).kind,expected);
    assert.equal(await f.session.isSettled(),expected==='failed');assert(!seen.join('').includes('private'));}
});

test('terminal refusal, token/context limits and stream errors preserve fixed outcomes and no raw bodies',async()=>{
  for(const [reason,code]of [['refusal','assistant.refused'],['max_tokens','assistant.limit'],['model_context_window_exceeded','assistant.limit']] as const){
    const events=textEvents();events[events.length-2]={type:'message_delta',delta:{stop_reason:reason}};const f=fixture([events]);
    assert.deepEqual(await f.session.reply({kind:'user',text:'Hello'},control()),{kind:'failed',code});assert.equal(await f.session.isSettled(),true);
  }
  const f=fixture([[start(),{type:'error',error:{type:'overloaded_error',message:`private ${key}`}}]]);
  const result=await f.session.reply({kind:'user',text:'Hello'},control());assert.equal(result.kind,'unconfirmed');assert(!JSON.stringify(result).includes(key));assert.equal(await f.session.isSettled(),false);
});

test('empty-argument tools use the original empty object and normal tool blocks require the tool stop reason',async()=>{
  const events=toolEvents();events.splice(2,2);const f=fixture([events]);
  assert.deepEqual(await f.session.reply({kind:'user',text:'Use the tool.'},control()),{kind:'tool-call',text:'',call:{id:'call-fixture',name:'aisb_fixture',argumentsJson:'{}'}});
});

test('a token-limited unsigned thinking block returns a known limit without disclosing or replaying it',async()=>{
  const f=fixture([[start(),{type:'content_block_start',index:0,content_block:{type:'thinking',thinking:'',signature:''}},
    {type:'content_block_delta',index:0,delta:{type:'thinking_delta',thinking:'private-partial-reasoning'}},
    {type:'content_block_stop',index:0},...end('max_tokens')]]),seen:string[]=[];
  assert.deepEqual(await f.session.reply({kind:'user',text:'Hello'},{...control(),onText:t=>{seen.push(t);}}),{kind:'failed',code:'assistant.limit'});
  assert.equal(seen.length,0);assert.equal(await f.session.isSettled(),true);
});

test('interleaved content blocks cannot publish one order and accept a different saved order',async()=>{
  const events=[start(),{type:'content_block_start',index:0,content_block:{type:'text',text:''}},
    {type:'content_block_start',index:1,content_block:{type:'text',text:''}},
    {type:'content_block_delta',index:1,delta:{type:'text_delta',text:'B'}},{type:'content_block_stop',index:1},
    {type:'content_block_delta',index:0,delta:{type:'text_delta',text:'A'}},{type:'content_block_stop',index:0},...end()];
  const f=fixture([events]),seen:string[]=[];
  const result=await f.session.reply({kind:'user',text:'Hello'},{...control(),onText:t=>{seen.push(t);}});
  assert(!['message','tool-call'].includes(result.kind));assert.equal(seen.join(''),'');assert.equal(f.requests.length,1);
});
