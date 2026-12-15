import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_READ_OPERATIONS, type HeadlessHostIncarnationId} from "../../../../contracts/headless";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import type {InAppAssistantCaller} from "../../../../application/ports/frontier-assistant";
import type {ServerHostComposition} from "../composeServerHost";
import {composeManagedFrontierAssistantForward} from "../composeManagedFrontierAssistantForward";

function fixture() {
  const hostIncarnationId=randomUUID() as HeadlessHostIncarnationId, organizationId=createOrganizationId("managed-image-forward"),workspaceId=createWorkspaceId("managed-image-forward");
  const state={live:true,allowed:true,images:0,ordinary:0,hooks:0,decline:false,onGrant:async()=>{},onImage:async()=>{}};
  const caller:InAppAssistantCaller={key:{},hostIncarnationId,organizationId,workspaceId,principalId:"synthetic-image-user",registeredClientId:randomUUID(),
    isCurrent:()=>state.live,authorize:async()=>state.allowed};
  const input={hostIncarnationId,workspaceId,taskId:randomUUID()},read={version,operation:"models.image-task",input} as const;
  const step={version,operation:"plan.run-step",input:{hostIncarnationId,workspaceId,fingerprint:"a".repeat(64),approvalRevision:2,step:1}} as const;
  const status={ok:true,operation:"models.image-task",value:{workspaceId,taskId:input.taskId,status:"running"}} as const;
  const plan=Object.assign(async()=>({ok:false as const,code:"headless.stale" as const}),{allowModelImageGeneration:true as const,allowModelImageImport:true as const,
    async runStep(){state.ordinary++;return {result:{ok:false as const,code:"headless.not-started" as const}};}});
  const handlers={hostIncarnationId,planReview:plan,async read(){state.ordinary++;return {ok:false,code:"headless.not-found"};},async author(){assert.fail("No direct-authoring fallback");}} as unknown as NonNullable<ReturnType<ServerHostComposition["getManagedHeadlessAgent"]>>;
  const images={hostIncarnationId,async run(_request:unknown,scope:unknown,current:()=>boolean){
    assert.equal(this,images);assert.equal(current(),true);assert.deepEqual(scope,{organizationId,workspaceId,principalId:caller.principalId,registeredClientId:caller.registeredClientId});
    state.images++;await state.onImage();return state.decline?undefined:status;
  }};
  const options:Parameters<typeof composeManagedFrontierAssistantForward>[0]={imageActions:images,getHandlers:()=>handlers,isCurrent:()=>state.live,
    async resolveGrant(actual){assert.equal(actual,caller);await state.onGrant();return state.allowed?{organizationId,principalId:caller.principalId,registeredClientId:caller.registeredClientId,
      workspaceIds:[workspaceId],operations:HEADLESS_READ_OPERATIONS,planReview:true,isCurrent:()=>state.live}:undefined;}};
  const forward=()=>{const result=composeManagedFrontierAssistantForward(options);assert.ok(result);return result;};
  return {state,caller,options,images,handlers,plan,read,step,status,forward};
}

test("Managed image forwarding is inert and uses the original shared image owner with a fresh app grant",async()=>{
  const f=fixture(),run=f.forward();assert.equal(f.state.images+f.state.ordinary,0);
  assert.deepEqual(await run(f.caller,f.read),f.status);assert.equal(f.state.images,1);assert.equal(f.state.ordinary,0);
});

test("only a current explicit image decline allows the original non-image step",async()=>{
  const f=fixture(),run=f.forward();f.state.decline=true;
  assert.deepEqual(await run(f.caller,f.step),{ok:false,code:"headless.not-started"});
  assert.equal(f.state.ordinary,1);
  assert.equal((await run(f.caller,{...f.step,transient:{prompt:"Synthetic private image prompt"}})).ok,false);
  assert.equal(f.state.ordinary,1);
});

for(const kind of ["source","method","flags","handlers","permission","actor","delivery"] as const)
test(`Managed image forwarding refuses changed ${kind} after an asynchronous handoff`,async()=>{
  const f=fixture(),run=f.forward(),signal=new AbortController();
  f.state.onImage=async()=>{
    if(kind==="source")Object.defineProperty(f.options,"imageActions",{value:{...f.images}});
    if(kind==="method")Object.defineProperty(f.images,"run",{value:async()=>{f.state.hooks++;return f.status;}});
    if(kind==="flags")Object.defineProperty(f.plan,"allowModelImageGeneration",{value:false});
    if(kind==="handlers")Object.defineProperty(f.options,"getHandlers",{value:()=>({...f.handlers})});
    if(kind==="permission")f.state.allowed=false;
    if(kind==="actor")Object.defineProperty(f.caller,"principalId",{value:"another-user"});
    if(kind==="delivery")signal.abort();
  };
  assert.equal((await run(f.caller,f.read,signal.signal)).ok,false);assert.equal(f.state.images,1);assert.equal(f.state.ordinary+f.state.hooks,0);
});

for(const kind of ["getter","inherited","nonenumerable","proxy"] as const)
test(`Managed image selection refuses ${kind} without invoking it`,async()=>{
  const f=fixture();let options=f.options;
  if(kind==="getter")Object.defineProperty(options,"imageActions",{enumerable:true,get(){f.state.hooks++;return f.images;}});
  if(kind==="inherited"){delete (options as {imageActions?:unknown}).imageActions;Object.setPrototypeOf(options,{imageActions:f.images});}
  if(kind==="nonenumerable")Object.defineProperty(options,"imageActions",{enumerable:false});
  if(kind==="proxy")options=new Proxy(options,{get(){f.state.hooks++;throw Error("Synthetic private input");}});
  assert.equal(composeManagedFrontierAssistantForward(options),undefined);assert.equal(f.state.images+f.state.ordinary+f.state.hooks,0);
});

test("Managed image source replacement while obtaining permission denies before the original source",async()=>{
  const f=fixture(),run=f.forward();f.state.onGrant=async()=>{Object.defineProperty(f.options,"imageActions",{value:{...f.images}});};
  assert.equal((await run(f.caller,f.read)).ok,false);assert.equal(f.state.images+f.state.ordinary,0);
});

for(const flag of ["allowModelImageGeneration","allowModelImageImport"] as const)
test(`Managed ${flag} cannot become a hidden capability before or after capture`,async()=>{
  const first=fixture();Object.defineProperty(first.plan,flag,{enumerable:false});
  assert.throws(()=>first.forward(),/capability is unavailable/);assert.equal(first.state.images+first.state.ordinary,0);
  const later=fixture(),run=later.forward();later.state.onGrant=async()=>{Object.defineProperty(later.plan,flag,{enumerable:false});};
  assert.equal((await run(later.caller,later.read)).ok,false);assert.equal(later.state.images+later.state.ordinary,0);
});
