import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {once} from "node:events";
import test from "node:test";
import express from "express";
import {imageHostApprovalFixture} from "../../../../../hosts/shared/composition/tests/headless-image-host-approval.fixture";
import {registerManagedBrowserConsentRoute} from "../registerManagedBrowserConsentRoute";
import {MANAGED_BROWSER_PLAN_APPROVAL_PATH,MANAGED_BROWSER_PLAN_CHAT_PATH,MANAGED_BROWSER_DOCUMENT_HEADER} from "../../../../../contracts/headless";
import {createManagedBrowserConsentClient} from "../../../../../../apps/thin-client/src/features/workspace/api/managedBrowserConsentClient";

// Real consent route, browser client and original Managed plan/approval owners.
// Declared source metadata is controlled; no engine, model or browser is started.
for(const family of ["generation","import"] as const)for(const chat of [false,true])for(const mode of ["whole-plan","each-change"] as const)
test(`Managed browser ${family} ${chat?"chat":"popup"}/${mode} keeps exact approval and stable publication`,{timeout:20000},async t=>{
  const f=await imageHostApprovalFixture(t,"Managed","SQLite"),plan=f.build(family);assert.ok((await f.execute(plan)).ok);
  const origin="https://image-browser.invalid",proof="a".repeat(43),document={hostIncarnationId:f.hostIncarnationId,workspaceId:f.scope.workspaceId,windowId:randomUUID(),uiIncarnationId:randomUUID()},tab={target:document,proof};
  const state={publisher:true,withdraw:false,calls:0},app=express();
  const retire=registerManagedBrowserConsentRoute(app,origin,()=>({hostIncarnationId:f.hostIncarnationId,identify:()=>f.identity,isCurrent:()=>f.state.current,
    async register(){},async observe(){return {status:"unavailable"};},async consent(){return undefined;},async revoke(){return false;},disconnect(){return true;},
    async planApproval(actual,input,current,channel){
      assert.equal(actual.proof,proof);assert.deepEqual(actual.target,document);assert.equal(channel,chat?"authenticated-chat":"app-popup");state.calls++;
      const result=await (f.approval as ReturnType<typeof import("../../../../../hosts/server/composition/composeManagedHeadlessPlanApprovals").composeManagedHeadlessPlanApprovals>)(input,f.identity,()=>f.state.document,current,channel);
      if(!result.ok||!result.canPublish)return;
      return {value:result.value,canPublish:result.canPublish,...(state.publisher&&result.publishIfCurrent?{async publishIfCurrent(publish:()=>boolean){
        if(state.withdraw)f.state.document=false;return result.publishIfCurrent!(publish);
      }}:{})};
    }}));
  const server=app.listen(0,"127.0.0.1");await once(server,"listening");const address=server.address();assert.ok(address&&typeof address!=="string");
  const base=`http://127.0.0.1:${address.port}`,path=chat?MANAGED_BROWSER_PLAN_CHAT_PATH:MANAGED_BROWSER_PLAN_APPROVAL_PATH;
  t.after(async()=>{retire();server.closeAllConnections();await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));});
  const transport:typeof fetch=(input,init)=>{const headers=new Headers(init?.headers);headers.set("origin",origin);headers.set("sec-fetch-site","same-origin");return fetch(base+String(input),{...init,headers});};
  const client=createManagedBrowserConsentClient(f.identity.organizationId,transport),signal=new AbortController().signal;
  const rows=await client.listPlanApprovals(tab,signal,chat);assert.ok(rows?.some(row=>row.fingerprint===plan.fingerprint));
  const body={operation:"open",document,selection:plan.selection};
  const raw=(headers:Record<string,string>={})=>fetch(base+path,{method:"POST",headers:{"content-type":"application/json",origin,"sec-fetch-site":"same-origin",[MANAGED_BROWSER_DOCUMENT_HEADER]:proof,...headers},body:JSON.stringify(body)});
  state.publisher=false;assert.equal((await raw()).status,503);state.publisher=true;
  const before=state.calls;assert.equal((await raw({origin:"https://other.invalid"})).status,403);assert.equal((await raw({[MANAGED_BROWSER_DOCUMENT_HEADER]:"invalid"})).status,403);assert.equal(state.calls,before);
  const view=await client.openPlanApproval(tab,plan.selection,signal,chat);assert.ok(view);assert.deepEqual(view.preview,plan.parsed.preview);
  assert.equal(view.preview.steps[0].operation,family==="generation"?"models.generate-image":"models.import-images");
  assert.equal(await client.decidePlanApproval(tab,{selection:plan.selection,viewId:view.viewId,expectedRevision:99,
    decision:mode==="whole-plan"?{kind:"approve",mode}:{kind:"approve",mode,step:1}},view.state,signal,chat),undefined);
  let approved=await client.decidePlanApproval(tab,{selection:plan.selection,viewId:view.viewId,expectedRevision:view.state.revision,
    decision:mode==="whole-plan"?{kind:"approve",mode}:{kind:"approve",mode,step:1}},view.state,signal,chat);
  assert.ok(approved);assert.equal(approved.approvedSteps,mode==="whole-plan"?2:1);
  if(mode==="each-change"){
    const next=await client.openPlanApproval(tab,plan.selection,signal,chat);assert.ok(next);
    approved=await client.decidePlanApproval(tab,{selection:plan.selection,viewId:next.viewId,expectedRevision:next.state.revision,decision:{kind:"approve",mode,step:2}},next.state,signal,chat);
    assert.ok(approved);assert.equal(approved.approvedSteps,2);
  }
  assert.equal(approved.status,"approved");assert.equal(f.state.nativeCalls,0,"Approval cannot start or import an image.");
  state.withdraw=true;const denied=await raw();assert.equal(denied.status,403);assert.doesNotMatch(await denied.text(),/synthetic\.safetensors|reviewDigest|preview/);
  assert.equal(await client.openPlanApproval(tab,plan.selection,signal,chat),undefined);
});
