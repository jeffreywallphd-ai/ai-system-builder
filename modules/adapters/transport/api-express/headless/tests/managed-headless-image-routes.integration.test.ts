import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {once} from "node:events";
import {test, type TestContext} from "node:test";
import express from "express";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_IMAGE_OPERATIONS, parseHeadlessBuildPlanProposal,
  type HeadlessHostIncarnationId, type HeadlessImageActionResult, type HeadlessPlanStepResult} from "../../../../../contracts/headless";
import {createOrganizationId} from "../../../../../contracts/organization";
import {createWorkspaceId} from "../../../../../contracts/workspace";
import {createExpressSecurityMiddleware} from "../../security/createExpressSecurityMiddleware";
import {MANAGED_HEADLESS_AGENT_PATHS as paths} from "../../security/apiRouteSecurityPolicy";
import {registerManagedHeadlessAgentRoutes, type ManagedAgentRouteHandlers} from "../registerManagedHeadlessAgentRoutes";

/** Real Express admission/decoding/publication. The inner handlers are controlled
 * protocol peers; original Root/native ownership is covered separately. */
async function fixture(t:TestContext) {
  const organizationId=createOrganizationId("image-route-org"), workspaceId=createWorkspaceId("image-route-workspace"),
    hostIncarnationId=randomUUID() as HeadlessHostIncarnationId, taskId=randomUUID(), agent={purpose:"plan-review"};
  const target={hostIncarnationId,workspaceId}, step={...target,fingerprint:"a".repeat(64),approvalRevision:2,step:1};
  const checkpoint={workspaceId,modelRecordId:"model.image",updatedAt:"2026-12-14T00:00:00.000Z",fileName:"image.safetensors",byteLength:100,sha256:"b".repeat(64)};
  const state={current:true, calls:0,ordinary:0,plans:0,sends:0,mode:"generation", reply:undefined as unknown,
    described:HEADLESS_IMAGE_OPERATIONS as unknown, onExecute:async()=>{},onStep:async()=>{},onPublish:async()=>{}};
  const actions:NonNullable<ManagedAgentRouteHandlers<typeof agent>["imageActions"]>={
    async execute(request,_agent,current){
      assert.equal(_agent,agent);state.calls++;await state.onExecute();
      assert.equal(typeof current(),"boolean");
      if(state.reply!==undefined)return state.reply as HeadlessImageActionResult;
      if(request.operation==="models.cancel-image")return {ok:true,operation:request.operation,value:{workspaceId,taskId,status:"running",cancelled:true,replayed:false,physicalCompletion:"not-proven"}};
      if(request.operation==="models.preview-image-inputs")return {ok:true,operation:request.operation,value:{workspaceId,checkpointReference:checkpoint,
        verification:{localBytes:"sha256-current-local",header:"safetensors-header-inspected",supplier:"not-checked",runtimeReadiness:"not-checked",nativeCustody:"not-checked"}}};
      if(request.operation==="models.image-plan")return {ok:true,operation:request.operation,value:{workspaceId,taskId,fingerprint:step.fingerprint,step:1,nativeCustody:"not-checked"}};
      if(request.operation==="models.review-images")return {ok:true,operation:request.operation,value:{workspaceId,taskId,reviewDigest:"sha256:"+"c".repeat(64),
        images:[{index:0,mediaType:"image/png",width:64,height:64,byteLength:100,sha256:"d".repeat(64)}],importApprovalRequired:true}};
      return {ok:true,operation:request.operation,value:{workspaceId,taskId,status:"running",progress:{current:1,total:2,percent:50}}};
    },
    async runStep(request,_agent,current){
      assert.equal(_agent,agent);state.calls++;await state.onStep();
      if(state.mode==="ordinary")return undefined;
      if(state.reply!==undefined)return state.reply as never;
      const base={fingerprint:request.input.fingerprint,approvalRevision:request.input.approvalRevision,step:request.input.step,expiresAt:Date.now()+60_000};
      const result:HeadlessPlanStepResult=state.mode==="import"?{ok:true,value:{...base,kind:"committed",operation:"models.import-images",reference:{workspaceId,taskId,
        reviewDigest:"sha256:"+"c".repeat(64),images:[{index:0,assetId:"img-"+"e".repeat(64),artifactId:"artifacts/"+"e".repeat(64),mediaType:"image/png",source:"generated"}]}}}:
        {ok:true,value:{...base,kind:"started",operation:"models.generate-image",reference:{workspaceId,taskId}}};
      return {result,async publishIfCurrent(send){await state.onPublish();if(!current())return false;const sent=send();if(sent)state.sends++;return sent;}};
    }};
  const handlers:ManagedAgentRouteHandlers<typeof agent>={hostIncarnationId,allowModelSourceRead:true,allowModelImageGeneration:true,allowModelImageImport:true,imageActions:actions,
    identify:({auth,organization,organizationHeader})=>auth?.oidcAccessTokenClientId==="image-planner"&&auth.principal.principalId==="image-owner"&&
      organization?.organizationId===organizationId&&organizationHeader===organizationId?agent:undefined,
    isCurrent:identity=>identity===agent&&state.current,
    async read(request){assert.equal(request.operation,"host.describe");return {ok:true,operation:"host.describe",value:{version,hostIncarnationId,workspaces:[workspaceId],operations:[],imageOperations:state.described}} as never;},
    async author(){throw Error("No alternate authoring path");},
    async planReview(request){state.plans++;return {ok:true,value:{fingerprint:request.target.fingerprint,revision:1,stepCount:1,approvedSteps:0,expiresAt:Date.now()+60_000,status:"pending"}};},
    async planStep(){state.ordinary++;return {result:{ok:false,code:"headless.forbidden"}};}};
  const app=express();app.enable("case sensitive routing");
  app.use(createExpressSecurityMiddleware({mode:"oidc-bearer",authRequired:true,httpsRequired:false,
    async verifyToken({token}){return {authenticated:true,authMethod:"oidc-bearer",oidcAccessTokenClientId:token,
      principal:{kind:"user",principalId:token==="foreign-owner"?"other":"image-owner",roles:[],scopes:[]}};}}));
  const retire=registerManagedHeadlessAgentRoutes(app,()=>handlers), server=app.listen(0,"127.0.0.1");
  await once(server,"listening");const address=server.address();assert.ok(address&&typeof address!=="string");const origin=`http://127.0.0.1:${address.port}`;
  t.after(async()=>{retire();server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));});
  async function post(body:unknown,route:string=paths.read,token="image-planner",org:string=organizationId){
    const response=await fetch(origin+route,{method:"POST",headers:{"content-type":"application/json","x-organization-id":org,
      ...(token?{authorization:`Bearer ${token}`}:{})},body:typeof body==="string"?body:JSON.stringify(body)});
    const json=await response.json();return {status:response.status,body:json as any,cache:response.headers.get("cache-control")};
  }
  const read={version,operation:"models.image-task",input:{...target,taskId}},
    preview={version,operation:"models.preview-image-inputs",input:{...target,modelRecordId:checkpoint.modelRecordId,updatedAt:checkpoint.updatedAt,fileName:checkpoint.fileName}},
    run={version,operation:"plan.run-step",input:step,transient:{prompt:"Synthetic fixture only"}},
    stop={version,operation:"models.cancel-image",input:{...step,taskId}};
  return {state,handlers,actions,target,step,checkpoint,workspaceId,taskId,post,read,preview,run,stop};
}

test("Managed image API publishes exact discovery, checkpoint, progress, review and unproven Stop metadata",async t=>{
  const f=await fixture(t);
  const describe=()=>f.post({version,operation:"host.describe",input:{}});
  assert.deepEqual((await describe()).body.value.imageOperations,HEADLESS_IMAGE_OPERATIONS);
  for(const request of [f.preview,f.read,{version,operation:"models.image-plan",input:{...f.target,fingerprint:f.step.fingerprint,step:1}},
    {...f.read,operation:"models.review-images"}]){
    const response=await f.post(request);assert.equal(response.status,200,JSON.stringify(response));assert.equal(response.body.operation,request.operation);assert.equal(response.cache,"no-store");
  }
  const stopped=await f.post(f.stop,paths["image-task-control"]);assert.equal(stopped.status,200);assert.equal(stopped.body.value.physicalCompletion,"not-proven");
  Object.assign(f.handlers,{allowModelSourceRead:false});
  assert.equal((await f.post(f.preview)).status,403);assert.equal((await describe()).body.value.imageOperations.includes("models.preview-image-inputs"),false);
  Object.assign(f.handlers,{imageActions:undefined});assert.equal((await describe()).body.value.imageOperations,undefined);
  assert.equal((await f.post(f.read)).status,400);assert.equal((await f.post(f.stop,paths["image-task-control"])).status,400);
});

test("Managed image API requires authenticated planner, exact host and bounded request shapes before dispatch",async t=>{
  const f=await fixture(t);
  for(const [token,org,status] of [["","image-route-org",401],["ordinary-agent","image-route-org",403],["foreign-owner","image-route-org",403],["image-planner","other-org",403]] as const)
    assert.equal((await f.post(f.read,paths.read,token,org)).status,status);
  for(const request of [{...f.read,input:{...f.read.input,hostIncarnationId:randomUUID()}},{...f.read,input:{...f.read.input,path:"private"}},
    {...f.read,approved:true},{...f.preview,input:{...f.preview.input,fileName:"../image.safetensors"}}])assert.notEqual((await f.post(request)).status,200);
  assert.equal((await f.post(f.read,paths["image-task-control"])).status,400);
  assert.equal((await f.post(f.stop)).status,400);
  assert.equal((await f.post(" ".repeat(8*1024+1))).status,413);assert.equal(f.state.calls,0);
});

test("Managed image API correlates closed replies and hides active or private producer data",async t=>{
  const f=await fixture(t);let hooks=0;
  for(const reply of [{ok:true,operation:"models.image-task",value:{workspaceId:f.workspaceId,taskId:randomUUID(),status:"running"}},
    {ok:true,operation:"models.image-task",value:{workspaceId:f.workspaceId,taskId:f.taskId,status:"running",path:"PRIVATE"}},
    {ok:false,code:"headless.unavailable",detail:"PRIVATE"},new Proxy({},{ownKeys(){hooks++;throw Error("No active producer reply");}})]){
    f.state.reply=reply;const result=await f.post(f.read);assert.notEqual(result.status,200);assert.equal(JSON.stringify(result).includes("PRIVATE"),false);
  }
  assert.equal(hooks,0);
});

for(const changed of ["authority","method","source"]as const)test(`Managed image API refuses ${changed} replacement during an awaited read`,async t=>{
  const f=await fixture(t);
  f.state.onExecute=async()=>{if(changed==="authority")f.state.current=false;else if(changed==="method")Object.assign(f.actions,{execute:async()=>({ok:false,code:"headless.forbidden"})});else Object.assign(f.handlers,{imageActions:{...f.actions}});};
  assert.equal((await f.post(f.read)).status,403);assert.equal(f.state.calls,1);
});

test("Managed image API uses one stable approved-step publisher for generation and separate import",async t=>{
  const f=await fixture(t);
  const generated=await f.post(f.run,paths["plan-step"]);assert.equal(generated.status,200,JSON.stringify(generated));assert.equal(generated.body.value.operation,"models.generate-image");
  assert.equal(f.state.sends,1);assert.equal(f.state.ordinary,0);
  f.state.mode="import";const {transient:_private,...run}=f.run;
  const imported=await f.post(run,paths["plan-step"]);assert.equal(imported.status,200);assert.equal(imported.body.value.operation,"models.import-images");assert.equal(f.state.sends,2);
  f.state.onPublish=async()=>{f.state.current=false;};assert.equal((await f.post(run,paths["plan-step"])).status,403);assert.equal(f.state.sends,2);
});

test("Managed image API delegates only an explicit ordinary-step selection",async t=>{
  const f=await fixture(t);const {transient:_private,...run}=f.run;
  f.state.mode="ordinary";assert.equal((await f.post(run,paths["plan-step"])).status,403);assert.equal(f.state.ordinary,1);
  f.state.mode="generation";
  for(const reply of [null,{},false,{result:{ok:false,code:"headless.unavailable"}},
    {result:{ok:true,value:{kind:"started",operation:"models.generate-image",fingerprint:"0".repeat(64),approvalRevision:2,step:1,expiresAt:Date.now()+60_000,reference:{workspaceId:f.workspaceId,taskId:f.taskId}}}}]){
    f.state.reply=reply;assert.notEqual((await f.post(run,paths["plan-step"])).status,200);assert.equal(f.state.ordinary,1);
  }
});

for(const changed of ["source","runStep"]as const)test(`Managed image API retains the original ${changed} through deferred publication`,async t=>{
  const f=await fixture(t);
  f.state.onPublish=async()=>{if(changed==="source")Object.assign(f.handlers,{imageActions:{...f.actions}});
    else Object.assign(f.actions,{runStep:async()=>undefined});};
  assert.equal((await f.post(f.run,paths["plan-step"])).status,403);assert.equal(f.state.sends,0);
  assert.equal(f.state.calls,1);assert.equal(f.state.ordinary,0,"A changed publication source cannot choose an alternate executor.");
});

test("Managed image API requires explicit capabilities for image proposals and private prompt bodies",async t=>{
  const f=await fixture(t),model={modelRecordId:f.checkpoint.modelRecordId,updatedAt:f.checkpoint.updatedAt};
  const steps=[{operation:"models.generate-image",idempotencyKey:randomUUID(),name:"Synthetic image",model,checkpointReference:f.checkpoint,
    promptDigest:"sha256:"+"b".repeat(64),settings:{width:64,height:64,steps:1,cfg:7,seed:0,numImages:1,denoise:1,sampler:"euler",scheduler:"normal"}}];
  const parsed=parseHeadlessBuildPlanProposal({...f.target,steps},f.target.hostIncarnationId,{allowLocalFileSave:false,allowModelImageGeneration:true});assert.ok(parsed.ok);
  const proposal={version,operation:"plan.submit",input:{...f.target,steps,fingerprint:createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex")}};
  assert.equal((await f.post(proposal,paths["plan-review"])).status,200);assert.equal(f.state.plans,1);
  Object.assign(f.handlers,{allowModelImageGeneration:false});assert.equal((await f.post(proposal,paths["plan-review"])).status,400);assert.equal(f.state.plans,1);
  assert.equal((await f.post(f.run,paths["plan-step"])).status,400);assert.equal(f.state.calls,0);
  Object.assign(f.handlers,{allowModelImageGeneration:true});assert.equal((await f.post({...f.run,transient:{prompt:"x".repeat(8200)}},paths["plan-step"])).status,413);assert.equal(f.state.calls,0);
});

test("Managed image discovery rejects malformed or active image capability lists",async t=>{
  const f=await fixture(t);let hooks=0;
  for(const value of [["models.install-image"],["models.image-task","models.image-task"],new Proxy([],{ownKeys(){hooks++;throw Error("No active list");}})]){
    f.state.described=value;assert.equal((await f.post({version,operation:"host.describe",input:{}})).status,503);
  }
  assert.equal(hooks,0);
});
