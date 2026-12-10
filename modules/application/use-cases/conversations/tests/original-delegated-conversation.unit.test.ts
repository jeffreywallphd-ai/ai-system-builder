import assert from "node:assert/strict";
import test from "node:test";
import {originalDelegatedConversationFixture,conversationGate} from "./original-delegated-conversation.fixture";

test("original delegated conversation is inert, detached and one-use; a saved reply is not physical completion",async()=>{
  const f=originalDelegatedConversationFixture(),command=f.command();
  const original=f.useCase.prepareOriginalDelegatedConversationInvocation(command,f.delegation);assert.ok(original);
  assert.equal(await original.isSettled(),false);assert.equal(Object.values(f.calls).reduce((a,b)=>a+b,0),0);
  command.text="Changed after preparation";
  const result=await original.invoke();assert.equal(result.kind,"success");assert.equal(f.calls.invoke,1);assert.equal(f.calls.ordinary,0);
  assert.equal(f.memory.stores.responses.size,1);assert.equal(await original.isSettled(),false);
  await assert.rejects(original.invoke());assert.equal(f.calls.invoke,1);
  f.state.physical=true;assert.equal(await original.isSettled(),true);
  const before={...f.calls};f.state.allowed=false;assert.equal(await original.isSettled(),true);assert.deepEqual(f.calls,before);
});

test("original delegated foreground persistence retains a physically finished runtime",async()=>{
  const f=originalDelegatedConversationFixture();f.state.saveWait=conversationGate();f.state.physical=true;
  const original=f.useCase.prepareOriginalDelegatedConversationInvocation(f.command(),f.delegation);assert.ok(original);
  const running=original.invoke();for(let n=0;n<50&&!f.calls.save;n++)await new Promise<void>(r=>setImmediate(r));
  assert.equal(f.calls.save,1);assert.equal(await original.isSettled(),false);
  f.state.saveWait.release();assert.equal((await running).kind,"success");assert.equal(await original.isSettled(),true);
});

for(const failure of ["context","decline","unknown","async"] as const)
test(`original delegated ${failure} does not fall back or invent runtime completion`,async()=>{
  const f=originalDelegatedConversationFixture();
  if(failure==="context")f.state.failContext=true;
  if(failure==="decline")f.state.declineFactory=true;
  if(failure==="unknown")f.state.failFactory=true;
  if(failure==="async")f.state.activeFactory=true;
  const original=f.useCase.prepareOriginalDelegatedConversationInvocation(f.command(),f.delegation);assert.ok(original);
  assert.equal((await original.invoke()).kind,"failure");assert.equal(f.calls.invoke+f.calls.ordinary,0);
  assert.equal(await original.isSettled(),failure==="context"||failure==="decline");
});

test("original delegated preparation rejects active inputs and a missing original source without effects",()=>{
  const f=originalDelegatedConversationFixture();let hooks=0;
  const command={...f.command()};Object.defineProperty(command,"text",{get(){hooks++;throw new Error("No getter.");}});
  assert.equal(f.useCase.prepareOriginalDelegatedConversationInvocation(command,f.delegation),undefined);assert.equal(hooks,0);
  f.source.prepareOriginalConversationInvocation=undefined;
  assert.equal(f.useCase.prepareOriginalDelegatedConversationInvocation(f.command(),f.delegation),undefined);
  assert.equal(Object.values(f.calls).reduce((a,b)=>a+b,0),0);
});

test("original delegated authority withdrawal refuses dispatch and leaves ordinary behavior unchanged",async()=>{
  const f=originalDelegatedConversationFixture();
  const original=f.useCase.prepareOriginalDelegatedConversationInvocation(f.command(),f.delegation);assert.ok(original);
  f.state.allowed=false;assert.equal((await original.invoke()).kind,"failure");assert.equal(f.calls.invoke,0);
  assert.equal(await original.isSettled(),true);
});

test("original delegated native reply rejects a late then getter without running it or releasing uncertainty",async()=>{
  const f=originalDelegatedConversationFixture();let hooks=0;
  f.source.prepareOriginalConversationInvocation=()=>({invoke(){
    const body={status:"completed" as const,assistantResponseText:"Synthetic answer"};
    const pending=Promise.resolve(body);
    Object.defineProperty(body,"then",{get(){hooks++;throw new Error("No result getter.");}});
    return pending;
  },isSettled:()=>true});
  const original=f.useCase.prepareOriginalDelegatedConversationInvocation(f.command(),f.delegation);assert.ok(original);
  assert.equal((await original.invoke()).kind,"failure");assert.equal(hooks,0);assert.equal(await original.isSettled(),false);
});

test("original delegated invalid Boolean authority stays uncertain without native entry",async()=>{
  const f=originalDelegatedConversationFixture();
  Object.defineProperty(f.delegation,"isCurrent",{value:()=>"yes",enumerable:true,configurable:true});
  const original=f.useCase.prepareOriginalDelegatedConversationInvocation(f.command(),f.delegation);assert.ok(original);
  assert.equal((await original.invoke()).kind,"failure");assert.equal(f.calls.invoke,0);assert.equal(await original.isSettled(),false);
});

test("original delegated captured dependency replacement proves only this invocation's own nonentry",async()=>{
  const f=originalDelegatedConversationFixture();
  const original=f.useCase.prepareOriginalDelegatedConversationInvocation(f.command(),f.delegation);assert.ok(original);
  f.dependencies.nextId=()=>"changed";
  await assert.rejects(original.invoke());assert.equal(f.calls.lookup+f.calls.prepare+f.calls.invoke,0);
  assert.equal(await original.isSettled(),true);
});

test("original delegated pending runtime reply retains a completed native fact",async()=>{
  const f=originalDelegatedConversationFixture();f.state.runtimeWait=conversationGate();f.state.physical=true;
  const original=f.useCase.prepareOriginalDelegatedConversationInvocation(f.command(),f.delegation);assert.ok(original);
  const running=original.invoke();for(let n=0;n<50&&!f.calls.invoke;n++)await new Promise<void>(r=>setImmediate(r));
  assert.equal(f.calls.invoke,1);assert.equal(await original.isSettled(),false);
  f.state.runtimeWait.release();assert.equal((await running).kind,"success");assert.equal(await original.isSettled(),true);
});

test("original delegated malformed runtime outcome stays unknown even with a positive cache",async()=>{
  const f=originalDelegatedConversationFixture();
  f.source.prepareOriginalConversationInvocation=()=>({async invoke(){return {status:"unexpected"} as never;},isSettled:()=>true});
  const original=f.useCase.prepareOriginalDelegatedConversationInvocation(f.command(),f.delegation);assert.ok(original);
  assert.equal((await original.invoke()).kind,"failure");assert.equal(await original.isSettled(),false);
});
