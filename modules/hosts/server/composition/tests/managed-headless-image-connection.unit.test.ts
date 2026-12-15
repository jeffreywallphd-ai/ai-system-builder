import assert from "node:assert/strict";
import {test,type TestContext} from "node:test";
import {AsyncLocalStorage} from "node:async_hooks";
import {randomUUID} from "node:crypto";
import {mkdir} from "node:fs/promises";
import {join} from "node:path";
import {HEADLESS_CONTRACT_VERSION as version} from "../../../../contracts/headless";
import type {OrganizationRequestContext} from "../../../../contracts/organization";
import {createTenantPlacementConfig} from "../../../../contracts/config";
import {createStructuredOrganizationRepositories} from "../../../../adapters/persistence/organization";
import {createLocalWorkspaceRepository} from "../../../../adapters/persistence/workspace";
import {createLocalModelRegistryAdapter} from "../../../../adapters/persistence/model";
import type {StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {imageToolFixture,type ImageToolFixtureAssembly} from "../../../shared/composition/tests/headless-image-tool-actions.fixture";
import {hostAutomationFixture} from "../../../shared/composition/tests/headless-host-automation.fixture";
import {composeHeadlessHostAutomation} from "../../../shared/composition/composeHeadlessHostAutomation";
import {captureOriginalHeadlessHostAssembly} from "../../../shared/composition/originalModelInvocationScope";
import {composeManagedHeadlessImageSources} from "../composeManagedHeadlessImageSources";
import {composeManagedHeadlessImageConnection} from "../composeManagedHeadlessImageConnection";
import type {ManagedPlanReviewRegistration} from "../../security/resolveManagedHeadlessClientPolicy";

/** Actual original shared factory/broker/lane and Managed source family. The
 * source fixture controls native/image bytes and database publication; no real
 * model, PostgreSQL, API/MCP or physical cleanup qualification is claimed. */
async function fixture(t:TestContext,storage:"Core"|"SQLite"="Core") {
  const state={open:true,registration:true,delivery:true,contexts:0,sources:0,onSources:async()=>{},onClassify:async()=>{}};
  let createNative!:Parameters<typeof composeManagedHeadlessImageConnection>[0]["createNative"];
  const assemble:ImageToolFixtureAssembly=({documents,host,scope})=>{
    const base=hostAutomationFixture(documents);Object.defineProperty(base.options.host,"hostIncarnationId",{value:host});
    const assembly=composeHeadlessHostAutomation({...base.options,catalog:{enablePlanReview:true,enableModelTaskControl:true,enableImageActions:true,
      async forward(){assert.fail("Images retain their original private Root entry.");}}});
    const root=captureOriginalHeadlessHostAssembly({headlessHostAutomation:{assembly,registeredClientId:scope.registeredClientId}},documents);
    assert.ok(root?.createRootExternalImages);root.bindOriginalOwners({isCurrent:()=>true,async observeOriginalSettlement(){return true;}});
    createNative=options=>root.createRootExternalImages!(options);
    const rootEntry=root.createRootToolEntry({isCurrent:()=>state.open,async forward(){assert.fail("Unused direct fixture entry.");}});assert.ok(rootEntry);
    return {broker:assembly.broker,invocationScope:assembly.originals,rootEntry,admission:assembly.admission};
  };
  const f=await imageToolFixture(t,storage,undefined,assemble),scope=f.f.effect.target.scope,at=f.model.createdAt;
  const organizations=createStructuredOrganizationRepositories(f.f.documents);
  await organizations.organizations.saveOrganization({organizationId:scope.organizationId,displayName:"Synthetic",status:"active",createdAt:at,updatedAt:at});
  await organizations.memberships.saveMembership({organizationId:scope.organizationId,principalId:scope.principalId,role:"owner",status:"active",createdAt:at,updatedAt:at});
  await createLocalWorkspaceRepository({rootDirectory:f.directory,documents:f.f.scoped}).saveWorkspace({workspaceId:scope.workspaceId,
    organizationId:scope.organizationId,displayName:"Synthetic",status:"active",createdAt:at,updatedAt:at});
  const models=createLocalModelRegistryAdapter({rootDirectory:f.directory,filePath:join(f.directory,"model-registry","models.json"),documents:f.f.scoped,
    now:()=>at,discovery:{enabled:false}});
  await models.registerDownloadedModel({workspaceId:scope.workspaceId,modelRecordId:f.model.modelRecordId,displayName:"Synthetic image model",source:"local",
    provider:"huggingface",localPath:f.source,artifactForm:"checkpoint",serializationFormat:"safetensors",taskTags:["text-to-image"],sizeBytes:f.checkpoint.length});
  await mkdir(join(f.directory,"models","checkpoints"),{recursive:true});
  const documents:StructuredDocumentStore={...f.f.documents,async publishWithStableReads(check,publish){
    return f.f.documents.runInOwnedTransaction!(async owner=>await check(owner)&&publish(),()=>{});
  }};
  const ambient=new AsyncLocalStorage<OrganizationRequestContext>();
  const contexts={getCurrentOrganizationContext(){state.contexts++;return ambient.getStore();}};
  const source=composeManagedHeadlessImageSources({hostIncarnationId:f.target.hostIncarnationId,documents,rootDirectory:f.directory,
    placement:createTenantPlacementConfig({mode:"pooled"}),contexts,originals:f.invocationScope,
    isCurrent:()=>state.open,now:()=>f.f.state.time,
    async getSources(){state.sources++;await state.onSources();return {generation:f.app.generation,models,installRoot:f.directory};}});
  const sources={run:source.run,async classify(...args:Parameters<typeof source.classify>){await state.onClassify();return source.classify(...args);},
    publishStep:source.publishStep,waitForOperations:source.waitForOperations};
  const originalClassify=sources.classify;
  const options:Parameters<typeof composeManagedHeadlessImageConnection>[0]={hostIncarnationId:f.target.hostIncarnationId,sources,contexts,createNative,isOpen:()=>state.open};
  const connection=composeManagedHeadlessImageConnection(options);assert.ok(connection);
  const registration:ManagedPlanReviewRegistration={organizationId:scope.organizationId,principalId:scope.principalId,registeredClientId:scope.registeredClientId,
    purpose:"plan-review",modelSourceRead:true,isCurrent:()=>state.registration};
  const request=<T>(action:()=>T)=>ambient.run({organizationId:scope.organizationId,principalId:scope.principalId,requestId:randomUUID()},action);
  const current=()=>state.delivery;
  const start={version,operation:"plan.run-step" as const,input:{...f.target,fingerprint:f.startInput.fingerprint,approvalRevision:2,step:1},transient:{prompt:f.f.prompt}};
  return {...f,scope,state,source,sources,originalClassify,options,connection,registration,request,current,start,async finish(){
    f.app.native.terminal=true;state.open=state.registration=state.delivery=true;
    assert.equal(await connection.observeOriginalSettlement(),true);connection.closeAdmission();await connection.waitForOperations();source.closeAdmission();await source.waitForOperations();
  }};
}

for(const storage of ["Core","SQLite"]as const)test(`${storage}: Managed images retain original native work across requests and publish only current approved results`,async t=>{
  const f=await fixture(t,storage);
  try{
    assert.equal(f.state.contexts,0);assert.ok(f.connection.getOperations()?.includes("models.image-task"));assert.equal(f.state.contexts+f.state.sources,0);
    const started=await f.request(async()=>{
      const result=await f.connection.runStep(f.start,f.registration,f.current);assert.ok(result?.result.ok,JSON.stringify(result));
      let sent=0;assert.equal(await result.publishIfCurrent?.(()=>{sent++;f.state.delivery=false;return true;}),true);
      assert.equal(sent,1);f.state.delivery=true;return result.result;
    });
    assert.ok(started.ok);const taskId=(started.value as {reference:{taskId:string}}).reference.taskId;
    assert.equal(f.app.native.submissions,1);assert.equal(await f.connection.observeOriginalSettlement(),false);
    const read={version,operation:"models.image-task",input:{...f.target,taskId}};
    assert.ok((await f.request(()=>f.connection.execute(read,{...f.registration},f.current))).ok);
    assert.equal((await f.request(()=>f.connection.execute(read,{...f.registration,registeredClientId:randomUUID()},f.current))).ok,false);
    f.state.delivery=false;assert.equal((await f.request(()=>f.connection.execute(read,f.registration,f.current))).ok,false);
    assert.equal(await f.connection.observeOriginalSettlement(),false,"A lost HTTP delivery cannot settle the native task.");
    f.state.delivery=true;
    assert.ok((await f.request(()=>f.connection.execute(read,f.registration,f.current))).ok);
    assert.equal(f.app.native.submissions,1);assert.equal(f.app.native.cancellations,0);
    f.app.native.terminal=true;
    const reviewed=await f.request(()=>f.connection.execute({version,operation:"models.review-images",input:{...f.target,taskId}},f.registration,f.current));
    assert.ok(reviewed.ok,JSON.stringify(reviewed));assert.equal(await f.connection.observeOriginalSettlement(),true);
    assert.equal(Object.keys(await f.imageRecords()).length,0,"Generation and review do not approve output import.");
  }finally{await f.finish();}
});

test("Managed image Stop retains custody until native proof and grants no import",async t=>{
  const f=await fixture(t);
  try{
    const started=await f.request(()=>f.connection.runStep(f.start,f.registration,f.current));assert.ok(started?.result.ok);
    const taskId=(started.result.value as {reference:{taskId:string}}).reference.taskId;
    const request={version,operation:"models.cancel-image",input:{...f.start.input,taskId}};
    assert.equal((await f.request(()=>f.connection.execute({...request,input:{...request.input,fingerprint:"0".repeat(64)}},f.registration,f.current))).ok,false);
    assert.equal(f.app.native.cancellations,0);
    f.app.native.cancelConfirmed=false;
    const stopped=await f.request(()=>f.connection.execute(request,f.registration,f.current));assert.ok(stopped.ok&&stopped.operation==="models.cancel-image");
    assert.equal(stopped.value.cancelled,false);assert.equal(stopped.value.physicalCompletion,"not-proven");
    assert.equal(f.app.native.submissions,1);assert.equal(f.app.native.cancellations,1);
    assert.equal(await f.connection.observeOriginalSettlement(),false,"A Stop acknowledgement proves no physical retirement.");
    f.app.native.terminal=true;
    assert.ok((await f.request(()=>f.connection.execute({version,operation:"models.image-task",input:{...f.target,taskId}},f.registration,f.current))).ok);
    assert.equal(await f.connection.observeOriginalSettlement(),true);assert.equal(Object.keys(await f.imageRecords()).length,0);
  }finally{await f.finish();}
});

test("Managed image preview needs the original source permission and no current request means no dispatch",async t=>{
  const f=await fixture(t);
  try{
    const preview={version,operation:"models.preview-image-inputs",input:{...f.target,modelRecordId:f.model.modelRecordId,updatedAt:f.model.createdAt,fileName:"synthetic.safetensors"}};
    assert.equal((await f.connection.execute(preview,f.registration,f.current)).ok,false);
    assert.equal((await f.request(()=>f.connection.execute(preview,{...f.registration,modelSourceRead:undefined},f.current))).ok,false);
    assert.ok((await f.request(()=>f.connection.execute(preview,f.registration,f.current))).ok);
    assert.equal(f.state.sources,0);assert.equal(f.app.native.submissions,0);
  }finally{await f.finish();}
});

test("Managed image selection never delegates an unknown, stale or active request to ordinary work",async t=>{
  const f=await fixture(t);
  try{
    let hooks=0;const raw=new Proxy(f.start.input,{ownKeys(){hooks++;throw Error("No active metadata");}});
    for(const request of [{...f.start,input:raw},{...f.start,input:{...f.start.input,approvalRevision:99}},
      {...f.start,input:{...f.start.input,fingerprint:"0".repeat(64)}}]){
      const result=await f.request(()=>f.connection.runStep(request,f.registration,f.current));assert.ok(result);assert.equal(result.result.ok,false);
    }
    assert.equal(hooks,0);assert.equal(f.state.sources+f.app.native.submissions,0);
    f.sources.classify=async()=>"other";
    const changed=await f.request(()=>f.connection.runStep(f.start,f.registration,f.current));assert.ok(changed);assert.equal(changed.result.ok,false);
  }finally{f.sources.classify=f.originalClassify;await f.finish();}
});

for(const change of ["registration","request-context","source"]as const)test(`Managed image handoff refuses ${change} withdrawal after awaited selection`,async t=>{
  const f=await fixture(t);
  try{
    f.state.onClassify=async()=>{
      if(change==="registration")f.state.registration=false;
      else if(change==="source")f.sources.run=async()=>undefined;
      else {const raw=f.options.contexts.getCurrentOrganizationContext();assert.ok(raw);Object.defineProperty(raw,"requestId",{value:randomUUID()});}
    };
    const result=await f.request(()=>f.connection.runStep(f.start,f.registration,f.current));assert.ok(result);assert.equal(result.result.ok,false);
    assert.equal(f.state.sources+f.app.native.submissions,0);
  }finally{f.sources.run=f.source.run;await f.finish();}
});

test("Managed image connection refuses non-plan actors and a foreign request principal before source entry",async t=>{
  const f=await fixture(t);
  try{
    for(const registration of [{...f.registration,purpose:"agent"},{...f.registration,principalId:"different-synthetic-owner"}]){
      const result=await f.request(()=>f.connection.runStep(f.start,registration as ManagedPlanReviewRegistration,f.current));
      assert.ok(result);assert.equal(result.result.ok,false);
    }
    assert.equal(f.state.sources+f.app.native.submissions,0);
  }finally{await f.finish();}
});

test("Managed image publication cannot use a replaced publisher after the producer reply",async t=>{
  const f=await fixture(t);
  try{
    await f.request(async()=>{
      const result=await f.connection.runStep(f.start,f.registration,f.current);assert.ok(result?.result.ok);
      f.sources.publishStep=async()=>true;let sent=0;
      assert.equal(await result.publishIfCurrent?.(()=>{sent++;return true;}),false);assert.equal(sent,0);
    });
    assert.equal(f.app.native.submissions,1);assert.equal(await f.connection.observeOriginalSettlement(),false);
  }finally{f.sources.publishStep=f.source.publishStep;await f.finish();}
});

test("Managed result publication keeps its original request and registration fences",async t=>{
  const f=await fixture(t);
  try{
    const result=await f.request(()=>f.connection.runStep(f.start,f.registration,f.current));assert.ok(result?.result.ok);
    let sent=0;assert.equal(await f.request(()=>result.publishIfCurrent?.(()=>{sent++;return true;})),false,"A new HTTP request cannot publish the earlier response.");
    assert.equal(sent,0);assert.equal(f.app.native.submissions,1);assert.equal(await f.connection.observeOriginalSettlement(),false);
  }finally{await f.finish();}
});
