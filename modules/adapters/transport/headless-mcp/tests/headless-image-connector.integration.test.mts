import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test,type TestContext} from "node:test";
import {createHeadlessMcpReadForwarder} from "../createHeadlessMcpReadForwarder.mjs";
import loopback from "../../headless-loopback/index.js";
import persistence from "../../../persistence/shared/index.js";
import authority from "../../../security/headless/index.js";
import organization from "../../../../contracts/organization/index.js";
import workspace from "../../../../contracts/workspace/index.js";
import headless from "../../../../contracts/headless/index.js";
import type {HeadlessImageActionResult} from "../../../../contracts/headless/index.js";

/** Actual production ESM forwarder and scoped pinned TLS. Its server-side image
 * handler is a controlled protocol peer, never a model/native execution owner. */
async function fixture(t:TestContext) {
  const organizationId=organization.createOrganizationId("image-forwarder"),workspaceId=workspace.createWorkspaceId("image-forwarder"),hostIncarnationId=randomUUID();
  assert.ok(headless.isHeadlessHostIncarnationId(hostIncarnationId));const taskId=randomUUID();
  const registrations=authority.createDesktopHeadlessClientAuthority({documents:persistence.createInMemoryStructuredDocumentStore().forOrganization(organizationId),
    identity:{organizationId,principalId:"synthetic-image-owner"},canReadWorkspace:async()=>true,canReviewPlans:async()=>true});
  const state={calls:0,onCall:async()=>{},reply:undefined as HeadlessImageActionResult|undefined};
  const connector=await loopback.startDesktopHeadlessLoopback({registrations,async read(){return {ok:false,code:"headless.forbidden"};},
    planReview:{hostIncarnationId,async execute(){return {ok:false,code:"headless.forbidden"};}},
    imageActions:{hostIncarnationId,async execute(input){state.calls++;await state.onCall();
      return state.reply??(input.operation==="models.cancel-image"?
        {ok:true,operation:"models.cancel-image",value:{workspaceId,taskId,status:"running",cancelled:true,replayed:false,physicalCompletion:"not-proven"}}:
        {ok:true,operation:"models.image-task",value:{workspaceId,taskId,status:"running"}});
    }}});
  t.after(async()=>{try{await connector.close();}finally{registrations.close();}});
  const pending=await registrations.beginPairing(workspaceId,()=>true,"plan-review");assert.equal(pending.status,"ready");
  const paired=await registrations.completePairing(pending.pairingCode);assert.equal(paired.status,"paired");
  const create=(images=true,pin=connector.fingerprint)=>{
    const forward=createHeadlessMcpReadForwarder(connector.endpoint,pin,paired.credential,false,false,false,true,false,images);assert.ok(forward);return forward;
  };
  const read={version:headless.HEADLESS_CONTRACT_VERSION as typeof headless.HEADLESS_CONTRACT_VERSION,operation:"models.image-task" as const,input:{hostIncarnationId,workspaceId,taskId}},
    stop={version:headless.HEADLESS_CONTRACT_VERSION as typeof headless.HEADLESS_CONTRACT_VERSION,operation:"models.cancel-image" as const,input:{hostIncarnationId,workspaceId,taskId,
      fingerprint:"a".repeat(64),approvalRevision:2,step:1}};
  return {state,create,read,stop,taskId,workspaceId};
}

test("image forwarding requires its explicit Desktop opt-in and original TLS pin",async t=>{
  const f=await fixture(t);
  assert.deepEqual(await f.create(false)(f.read),{ok:false,code:"headless.forbidden"});assert.equal(f.state.calls,0);
  assert.equal((await f.create(true,"0".repeat(64))(f.read)).ok,false);assert.equal(f.state.calls,0);
  const reply=await f.create()(f.read);assert.ok(reply.ok,JSON.stringify(reply));assert.equal(f.state.calls,1);
  assert.equal(JSON.stringify(reply).includes("Bearer"),false);
});
test("image forwarding correlates the copied original request after caller mutation",async t=>{
  const f=await fixture(t);let entered!:()=>void,release!:()=>void;
  const ready=new Promise<void>(resolve=>{entered=resolve;}),wait=new Promise<void>(resolve=>{release=resolve;});
  f.state.onCall=()=>{entered();return wait;};
  try {
    const pending=f.create()(f.read);await ready;f.read.input.taskId=randomUUID();release();
    const reply=await pending;assert.ok(reply.ok&&"operation" in reply&&reply.operation==="models.image-task");
    assert.equal(reply.value.taskId,f.taskId);assert.equal(f.state.calls,1);
  }finally{release();}
});
test("image forwarding rejects nested active metadata and wrong replies without another dispatch",async t=>{
  const f=await fixture(t);let hooks=0;
  const input=new Proxy(f.read.input,{ownKeys(){hooks++;throw Error("No active metadata");}});
  assert.equal((await f.create()({...f.read,input})).ok,false);assert.equal(hooks,0);assert.equal(f.state.calls,0);
  f.state.reply={ok:true,operation:"models.image-task",value:{workspaceId:f.workspaceId,taskId:randomUUID(),status:"running"}};
  assert.equal((await f.create()(f.read)).ok,false);assert.equal(f.state.calls,1);
});
test("uncertain image Stop returns an unconfirmed operation and never retries",async t=>{
  const f=await fixture(t);f.state.reply={ok:false,code:"headless.forbidden"};
  const reply=await f.create()(f.stop);assert.deepEqual(reply,{ok:false,code:"headless.operation-unconfirmed"});assert.equal(f.state.calls,1);
});
