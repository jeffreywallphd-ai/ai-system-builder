import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createOpenAIFrontierAssistantAdapter} from '../createOpenAIFrontierAssistantAdapter';
import {createAnthropicFrontierAssistantAdapter} from '../createAnthropicFrontierAssistantAdapter';
import {createGeminiFrontierAssistantAdapter} from '../createGeminiFrontierAssistantAdapter';
import type {FrontierAssistantConversationDefinition} from '../../../../application/ports/frontier-assistant';
const factories={openai:createOpenAIFrontierAssistantAdapter,anthropic:createAnthropicFrontierAssistantAdapter,gemini:createGeminiFrontierAssistantAdapter};
const definition:FrontierAssistantConversationDefinition={modelId:'fixture-model',instructions:'Use only app tools.',tools:[],maxOutputTokens:64,timeoutMs:1000};
const control=()=>({signal:new AbortController().signal,isCurrent:()=>true});
function deferred<T>(){let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>{resolve=r;});return{promise,resolve};}
for(const [provider,factory]of Object.entries(factories)){
  test(`${provider}: original HTTP remains owned after cancellation, with no retry or provider fallback`,async()=>{
    const held=deferred<Response>(),entered=deferred<void>();let calls=0;
    const adapter=factory({resolveCredentialForUse:async()=>'synthetic-key',fetch:(async()=>{calls++;entered.resolve();return held.promise;}) as typeof fetch});
    const session=adapter.createConversation(definition,()=>true)!,abort=new AbortController();
    const pending=session.reply({kind:'user',text:'Hello'},{signal:abort.signal,isCurrent:()=>true});await entered.promise;
    assert.equal(await session.isSettled(),false);assert.equal((await session.reply({kind:'user',text:'Concurrent'},control())).kind,'not-dispatched');
    abort.abort();assert.equal((await pending).kind,'unconfirmed');assert.equal(await session.isSettled(),false);
    held.resolve(new Response('private error body',{status:401}));await new Promise<void>(resolve=>setImmediate(resolve));
    assert.equal((await session.reply({kind:'user',text:'Retry'},control())).kind,'unconfirmed');assert.equal(calls,1);session.close();
  });
  test(`${provider}: revoked scope prevents dispatch after original credential wait`,async()=>{
    const held=deferred<string>(),entered=deferred<void>();let valid=true,calls=0;
    const adapter=factory({resolveCredentialForUse:()=>{entered.resolve();return held.promise;},fetch:(async()=>{calls++;return new Response('',{status:401});}) as typeof fetch});
    const session=adapter.createConversation(definition,()=>valid)!;
    const pending=session.reply({kind:'user',text:'Hello'},control());await entered.promise;valid=false;held.resolve('synthetic-key');
    assert.equal((await pending).kind,'unconfirmed');assert.equal(calls,0);assert.equal(await session.isSettled(),true);
  });
  test(`${provider}: listener failure cannot revive a closed session or publish raw exceptions`,async()=>{
    let calls=0;const adapter=factory({resolveCredentialForUse:async()=>'synthetic-key',fetch:(async()=>{calls++;return new Response('',{status:401});}) as typeof fetch});
    const session=adapter.createConversation(definition,()=>true)!,abort=new AbortController();
    Object.defineProperty(abort.signal,'addEventListener',{value(){session.close();throw Error('private listener exception');}});
    assert.deepEqual(await session.reply({kind:'user',text:'Hello'},{...control(),signal:abort.signal}),{kind:'not-dispatched',code:'assistant.unavailable'});
    assert.equal((await session.reply({kind:'user',text:'Still closed'},control())).kind,'not-dispatched');assert.equal(calls,0);
  });
  test(`${provider}: failed cancellation releases only its original reader lock and preserves uncertainty`,async()=>{
    const body=new ReadableStream<Uint8Array>({start(c){c.enqueue(new TextEncoder().encode('data: invalid\n\n'));},cancel(){throw Error('private cancellation failure');}});
    const adapter=factory({resolveCredentialForUse:async()=>'synthetic-key',fetch:(async()=>new Response(body,{headers:{'Content-Type':'text/event-stream'}})) as typeof fetch});
    const session=adapter.createConversation(definition,()=>true)!;
    assert.equal((await session.reply({kind:'user',text:'Hello'},control())).kind,'unconfirmed');assert.equal(body.locked,false);assert.equal(await session.isSettled(),false);
  });
  test(`${provider}: credential authority failure is a sanitized no-dispatch outcome`,async()=>{
    let calls=0;const adapter=factory({resolveCredentialForUse:async()=>{throw Error('private credential-policy failure');},fetch:(async()=>{calls++;throw Error('must not dispatch');}) as typeof fetch});
    const session=adapter.createConversation(definition,()=>true)!;
    assert.deepEqual(await session.reply({kind:'user',text:'Hello'},control()),{kind:'not-dispatched',code:'assistant.unavailable'});
    assert.equal(calls,0);assert.equal(await session.isSettled(),true);
  });
  if(provider!=='gemini')test(`${provider}: a normal token stop with incomplete tool JSON is a settled limit, never an action`,async()=>{
    const events:Record<string,unknown>[]=provider==='openai' ? [
      {type:'response.created',response:{id:'response-limit'}},
      {type:'response.output_item.added',output_index:0,item:{id:'function-limit',type:'function_call',name:'aisb_fixture',call_id:'call-limit',arguments:'',status:'in_progress'}},
      {type:'response.function_call_arguments.delta',output_index:0,item_id:'function-limit',delta:'{'},
      {type:'response.function_call_arguments.done',output_index:0,item_id:'function-limit',arguments:'{'},
      {type:'response.output_item.done',output_index:0,item:{id:'function-limit',type:'function_call',name:'aisb_fixture',call_id:'call-limit',arguments:'{',status:'incomplete'}},
      {type:'response.incomplete',response:{id:'response-limit',status:'incomplete',incomplete_details:{reason:'max_output_tokens'}}},
    ]:[
      {type:'message_start',message:{id:'msg-limit',type:'message',role:'assistant',content:[]}},
      {type:'content_block_start',index:0,content_block:{type:'tool_use',id:'call-limit',name:'aisb_fixture',input:{}}},
      {type:'content_block_delta',index:0,delta:{type:'input_json_delta',partial_json:'{'}},
      {type:'content_block_stop',index:0},
      {type:'message_delta',delta:{stop_reason:'max_tokens'}},{type:'message_stop'},
    ];
    const raw=events.map((e,n)=>`event: ${e.type}\ndata: ${JSON.stringify(provider==='openai'?{...e,sequence_number:n}:e)}\n\n`).join('');
    const adapter=factory({resolveCredentialForUse:async()=>'synthetic-key',fetch:(async()=>new Response(raw,{headers:{'Content-Type':'text/event-stream'}})) as typeof fetch});
    const session=adapter.createConversation({...definition,tools:[{name:'aisb_fixture',description:'Read the fixture.',inputSchemaJson:'{"type":"object","additionalProperties":false}',annotations:{readOnlyHint:true}}]},()=>true)!;
    assert.deepEqual(await session.reply({kind:'user',text:'Use the fixture.'},control()),{kind:'failed',code:'assistant.limit'});
    assert.equal(await session.isSettled(),true);
  });
}
