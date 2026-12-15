import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {request} from "node:https";
import {test,type TestContext} from "node:test";
import {createInMemoryStructuredDocumentStore} from "../../../persistence/shared";
import {createDesktopHeadlessClientAuthority} from "../../../security/headless";
import {createDesktopPinnedLoopbackAgent,startDesktopHeadlessLoopback} from "..";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_CONTRACT_VERSION as version,HEADLESS_IMAGE_TASK_CONTROL_PATH,isHeadlessHostIncarnationId,
  type HeadlessImageActionResult} from "../../../../contracts/headless";

/** Real scoped registration, pinned TLS, bounded JSON and lifecycle. The image
 * handler is explicitly controlled; no source, native engine or model is used. */
async function fixture(t:TestContext,enabled=true,access:"read"|"plan-review"="plan-review") {
  const organizationId=createOrganizationId("image-transport"),workspaceId=createWorkspaceId("image-transport"),hostIncarnationId=randomUUID();
  assert.ok(isHeadlessHostIncarnationId(hostIncarnationId));const taskId=randomUUID();
  const registrations=createDesktopHeadlessClientAuthority({documents:createInMemoryStructuredDocumentStore().forOrganization(organizationId),
    identity:{organizationId,principalId:"synthetic-image-owner"},canReadWorkspace:async()=>true,canReviewPlans:async()=>true});
  const state={calls:0,withdraw:false,reply:undefined as HeadlessImageActionResult|undefined};
  const connector=await startDesktopHeadlessLoopback({registrations,async read(){assert.fail("Images cannot fall through to ordinary reads.");},
    planReview:{hostIncarnationId,async execute(){return {ok:false,code:"headless.forbidden"};}},
    ...(enabled?{imageActions:{hostIncarnationId,async execute(input,grant){
      state.calls++;assert.equal(grant.isOperationCurrent?.(),true);
      if(state.withdraw)await registrations.revokeClient(grant.registeredClientId);
      return state.reply??(input.operation==="models.cancel-image"?
        {ok:true,operation:"models.cancel-image",value:{workspaceId,taskId,status:"running",cancelled:true,replayed:false,physicalCompletion:"not-proven"}}:
        {ok:true,operation:"models.image-task",value:{workspaceId,taskId,status:"running"}});
    }} satisfies NonNullable<Parameters<typeof startDesktopHeadlessLoopback>[0]["imageActions"]>}:{}),
  });
  const agent=createDesktopPinnedLoopbackAgent(connector.endpoint,connector.fingerprint);
  t.after(async()=>{try{await connector.close();}finally{agent.destroy();registrations.close();}});
  const pending=await registrations.beginPairing(workspaceId,()=>true,access);assert.equal(pending.status,"ready");
  const paired=await registrations.completePairing(pending.pairingCode);assert.equal(paired.status,"paired");
  const post=(path:string,input:unknown,headers:Record<string,string>={})=>new Promise<{status:number;value:any}>((resolve,reject)=>{
    const body=JSON.stringify(input),client=request(new URL(path,connector.endpoint),{method:"POST",agent,headers:{
      "Content-Type":"application/json","Content-Length":String(Buffer.byteLength(body)),Authorization:`Bearer ${paired.credential}`,...headers}},response=>{
      let raw="";response.on("data",chunk=>{raw+=chunk;});response.on("end",()=>{try{resolve({status:response.statusCode!,value:JSON.parse(raw)});}catch{reject(Error("Invalid synthetic response"));}});
      response.on("error",reject);
    });client.on("error",reject);client.end(body);
  });
  const target={hostIncarnationId,workspaceId},read={version,operation:"models.image-task",input:{...target,taskId}},
    stop={version,operation:"models.cancel-image",input:{...target,taskId,fingerprint:"a".repeat(64),approvalRevision:2,step:1}};
  return {state,connector,registrations,workspaceId,hostIncarnationId,taskId,post,read,stop};
}

test("Desktop image reads and same-task Stop use distinct authenticated fixed routes",async t=>{
  const f=await fixture(t);
  const read=await f.post("/aisb-headless/v1/read",f.read);assert.equal(read.status,200);assert.equal(read.value.value.taskId,f.taskId);
  const stop=await f.post(HEADLESS_IMAGE_TASK_CONTROL_PATH,f.stop);assert.equal(stop.status,200);assert.equal(stop.value.value.physicalCompletion,"not-proven");
  assert.equal((await f.post("/aisb-headless/v1/read",f.stop)).status,400);
  assert.equal((await f.post(HEADLESS_IMAGE_TASK_CONTROL_PATH,f.read)).status,400);assert.equal(f.state.calls,2);
});
test("unconfigured image routes and read-only clients cannot invoke an image handler",async t=>{
  const absent=await fixture(t,false);
  assert.equal((await absent.post("/aisb-headless/v1/read",absent.read)).status,400);
  assert.equal((await absent.post(HEADLESS_IMAGE_TASK_CONTROL_PATH,absent.stop)).status,404);assert.equal(absent.state.calls,0);
  const readOnly=await fixture(t,true,"read");
  assert.equal((await readOnly.post("/aisb-headless/v1/read",readOnly.read)).status,403);
  assert.equal((await readOnly.post(HEADLESS_IMAGE_TASK_CONTROL_PATH,readOnly.stop)).status,403);assert.equal(readOnly.state.calls,0);
});
test("image transport rejects foreign scope, host, browser origin and unknown request fields before execution",async t=>{
  const f=await fixture(t);
  assert.equal((await f.post("/aisb-headless/v1/read",{...f.read,input:{...f.read.input,workspaceId:createWorkspaceId("foreign")}})).status,403);
  assert.equal((await f.post("/aisb-headless/v1/read",{...f.read,input:{...f.read.input,hostIncarnationId:randomUUID()}})).status,409);
  assert.equal((await f.post("/aisb-headless/v1/read",f.read,{Origin:"http://127.0.0.1"})).status,403);
  assert.equal((await f.post("/aisb-headless/v1/read",{...f.read,approved:true})).status,400);assert.equal(f.state.calls,0);
});
test("image transport withholds a wrong-task result and a reply after registration withdrawal",async t=>{
  const wrong=await fixture(t);wrong.state.reply={ok:true,operation:"models.image-task",value:{workspaceId:wrong.workspaceId,taskId:randomUUID(),status:"running"}};
  const refused=await wrong.post("/aisb-headless/v1/read",wrong.read);assert.equal(refused.status,503);assert.equal(refused.value.ok,false);
  assert.equal(wrong.state.calls,1);
  const revoked=await fixture(t);revoked.state.withdraw=true;
  const withheld=await revoked.post(HEADLESS_IMAGE_TASK_CONTROL_PATH,revoked.stop);assert.equal(withheld.status,403);assert.equal(withheld.value.ok,false);
  assert.equal(revoked.state.calls,1,"Withholding a reply must not retry an accepted control.");
});
