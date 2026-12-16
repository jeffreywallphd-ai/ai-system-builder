// @vitest-environment node
import assert from "node:assert/strict";
import {AsyncLocalStorage} from "node:async_hooks";
import {randomUUID} from "node:crypto";
import {join} from "node:path";
import {mkdir,writeFile,readFile} from "node:fs/promises";
import {afterEach,it,onTestFinished,vi} from "vitest";
import {composeManagedApplicationHost} from "../composeManagedApplicationHost";
import {trainingPublicFixture} from "../../../shared/composition/tests/headless-model-training-public-fixture";
import {createInMemoryStructuredDocumentStore,createOrganizationContextStructuredDocumentStore,type StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createTenantPlacementConfig} from "../../../../contracts/config";
import {createLocalModelRegistryAdapter} from "../../../../adapters/persistence/model";
import {AuthorizeOperationService,createOrganizationAuthorizationPolicy} from "../../../../application/services/security";
import {FRONTIER_ASSISTANT_VERSION as version,createFrontierAssistantRequest,type FrontierAssistantCommand,type FrontierAssistantView} from "../../../../contracts/frontier-assistant";
import {parseHeadlessBuildPlanProposal,type HeadlessHostIncarnationId,type DesktopPlanApprovalSelection,type DesktopPlanApprovalView} from "../../../../contracts/headless";
import {ASSISTANT_DEFAULT_MODEL_SETTING} from "../../../../contracts/settings";
import type {VerifiedOidcCredentialBinding} from "../../../../adapters/security/oidc/createOidcBearerTokenVerifierAdapter";
import {generatedPng} from "../../../shared/composition/tests/headless-image-output-import.fixture";
import {imageAssistantResponse,syntheticImageCheckpoint,imageTestDigest} from "../../../desktop/composition/tests/desktop-image-assistant.fixture";
import type {RuntimeImageTaskAdmission} from "../../../../application/ports/runtime";
import {DEFAULT_COMFYUI_REPOSITORY_URL} from "../../../../adapters/runtime/installer/comfyui/createComfyUiRuntimeInstaller";

const native=vi.hoisted(()=>({installed:0,ordinary:0,submissions:0,installs:0,stops:0,terminal:false,status:"stopped" as "stopped"|"ready"}));
// Seven 55-second turn observations can take 385 seconds, before fixture setup,
// approval and shutdown. This bound applies only to the synthetic test.
const MANAGED_IMAGE_TEST_TIMEOUT_MS=450_000;
// Control only native process/installer and HTTP provider boundaries. App,
// original Root, broker, generation, source/file readers and storage stay real.
vi.mock("../../../../adapters/runtime/comfyui",async original=>{
  const actual=await original<typeof import("../../../../adapters/runtime/comfyui")>();
  return {...actual,createComfyUiRuntimeSupervisor(){return {
    async start(){native.ordinary++;assert.fail("Only original installed startup is allowed");},
    async startWithoutInstalling(control:RuntimeImageTaskAdmission){await control.assertAllowed();control.assertCurrent();native.installed++;native.status="ready";},
    async stop(){native.stops++;native.status="stopped";native.terminal=true;},getStatus:()=>native.status,isRunning:()=>native.status==="ready",
    getRuntimeDeviceMode:()=>"cpu",getRecentRuntimeOutput:()=>[],async getHealth(){return {status:native.status,url:"http://127.0.0.1:8189",port:8189,lastCheckAt:0};},
  };}};
});
vi.mock("../../../../adapters/runtime/installer/comfyui/createComfyUiRuntimeInstaller",async original=>{
  const actual=await original<typeof import("../../../../adapters/runtime/installer/comfyui/createComfyUiRuntimeInstaller")>();
  return {...actual,createComfyUiRuntimeInstaller(){return {
    async ensureInstalled(){native.installs++;assert.fail("No installation allowed");},async repairInstall(){native.installs++;assert.fail("No repair allowed");},
    async getInstallStatus(request:{targetId:string;installRoot:string}){return {...request,status:"installed",source:{type:"git",repositoryUrl:DEFAULT_COMFYUI_REPOSITORY_URL}};},
  };}};
});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();Object.assign(native,{installed:0,ordinary:0,submissions:0,installs:0,stops:0,terminal:false,status:"stopped"});});

it.skipIf(process.platform!=="win32")("original Managed assistant and browser owners generate, control and separately import an image across request lifetimes",async()=>{
  const core=createInMemoryStructuredDocumentStore();
  const documents:StructuredDocumentStore={...core,async publishWithStableReads(check,publish){return core.runInOwnedTransaction!(async owner=>await check(owner)&&publish(),()=>{});}};
  const f=await trainingPublicFixture(cleanup=>onTestFinished(cleanup),false,false,async()=>({documents,close(){}}));
  const identity={organizationId:f.identity.organizationId,principalId:f.identity.principalId};
  const requests=new AsyncLocalStorage<typeof identity&{requestId:string}>(),contexts={getCurrentOrganizationContext:()=>requests.getStore()};
  const placement=createTenantPlacementConfig({mode:"dedicated",organizationId:identity.organizationId});
  const authorizer=new AuthorizeOperationService(createOrganizationAuthorizationPolicy({...f.repositories,tenantPlacement:placement}),{createEventId:randomUUID,now:()=>new Date().toISOString()});
  const runtimeRoot=join(f.folder,"runtime"),installRoot=join(runtimeRoot,"runtime-installs","comfyui"),modelPath=join(f.folder,"synthetic-model");
  for(const path of [modelPath,join(installRoot,"models","checkpoints"),join(installRoot,"output")])await mkdir(path,{recursive:true});
  const checkpoint=syntheticImageCheckpoint(),png=generatedPng();
  await writeFile(join(modelPath,"synthetic.safetensors"),checkpoint,{flag:"wx"});await writeFile(join(installRoot,"output","synthetic.png"),png,{flag:"wx"});
  const models=createLocalModelRegistryAdapter({documents:f.organizationDocuments,rootDirectory:f.folder,filePath:join(f.folder,"models.json"),discovery:{enabled:false}});
  await models.registerDownloadedModel({workspaceId:f.workspaceId,modelRecordId:"model.synthetic-managed-image",displayName:"Synthetic",provider:"huggingface",source:"local",
    artifactForm:"checkpoint",serializationFormat:"safetensors",taskTags:["text-to-image"],localPath:modelPath,sizeBytes:checkpoint.length});
  const model=await models.readRecordedModel!(f.workspaceId,"model.synthetic-managed-image");assert.ok(model);const updatedAt=model.updatedAt??model.createdAt;
  type Tool={name:string;arguments:object};let actions:((previous:any)=>Tool)[]=[],results:any[]=[],sequence=0;
  const observed=new Set<string>(),providerErrors:string[]=[];
  vi.stubGlobal("fetch",async(input:unknown,init?:RequestInit)=>{try{
    const url=String(input);
    if(url.startsWith("http://127.0.0.1:8189/")){
      switch(new URL(url).pathname){
        case "/prompt":native.submissions++;return Response.json({prompt_id:"synthetic-managed-image",number:1});
        case "/queue":return Response.json({queue_pending:[],queue_running:native.terminal?[]:[[0,"synthetic-managed-image"]]});
        case "/history":return Response.json(native.terminal?{"synthetic-managed-image":{outputs:{image:{images:[{filename:"synthetic.png",subfolder:"",type:"output"}]}}}}:{});
        default:assert.fail("No other runtime request allowed");
      }
    }
    assert.equal(url,"https://api.openai.com/v1/responses");assert.equal(new Headers(init?.headers).get("authorization"),"Bearer synthetic-managed-image-key");
    const body=JSON.parse(String(init?.body)) as {input:{type?:string;output?:string;call_id?:string}[]};
    const output=body.input.findLast(row=>row.type==="function_call_output"),previous=output?.output?JSON.parse(output.output):undefined;
    if(previous&&output?.call_id&&!observed.has(output.call_id)){observed.add(output.call_id);assert.equal(previous.ok,true,JSON.stringify(previous));results.push(previous.value);}
    return imageAssistantResponse(++sequence,actions.shift()?.(previous?.value));
  }catch(error){providerErrors.push(String(error));throw error;}});
  const host=composeManagedApplicationHost({env:{NODE_ENV:"test",COMFYUI_AUTO_INSTALL:"0",COMFYUI_RUNTIME_DEVICE_MODE:"cpu",HF_HOME:f.cacheRoot,HF_HUB_CACHE:f.cacheRoot},
    persistence:{documents,organizationDocuments:createOrganizationContextStructuredDocumentStore(documents,contexts)},organizationContextProvider:contexts,organizationAuthorizer:authorizer,
    originalModelDownloads:{placement},managedSavedState:{authorize:authorizer,listActiveSystems:async()=>[]},managedHeadlessAgent:{placement,browserObservationAuthorizer:authorizer},
    async pythonRuntimeEnvironmentPreparer(){assert.fail("No Python runtime allowed");},
    artifactRepo:{providerCredentialRootDirectory:join(f.folder,"credentials"),huggingFaceTokenConfigFilePath:join(f.folder,"no-token.json")},logSink(){}});
  f.attachHost(host);const posts=new Map<string,(request:any,response:any)=>unknown>();
  host.registerApi({app:{get(){},post(path,handler){posts.set(path,handler);},patch(){},delete(){}},storageRootDirectory:f.folder,runtimeRootDirectory:runtimeRoot});await host.waitForAssetFoundation();
  const app=host.getFrontierAssistant(),consent=host.getManagedBrowserConsent();assert.ok(app&&consent?.planApproval);
  const request=<T>(run:()=>T)=>requests.run({...identity,requestId:randomUUID()},run);
  const settings=async(path:string,body:unknown)=>request(async()=>{const handler=posts.get(path);assert.ok(handler);let value:any;
    const response={status(){return response;},json(data:unknown){value=data;}};await handler({body,headers:{}},response);assert.ok(value?.ok);});
  await settings("/api/application-settings/update",{key:ASSISTANT_DEFAULT_MODEL_SETTING,value:{provider:"openai",modelId:"synthetic/image"}});
  await settings("/api/application-settings/update",{key:"assistant.openai.apiKey",value:"synthetic-managed-image-key"});
  const binding:VerifiedOidcCredentialBinding=Object.freeze({sameCredential(other:VerifiedOidcCredentialBinding){return other===binding;}});
  let live=true,proof:string|undefined;const browser=Object.freeze({purpose:"browser" as const,...identity,registeredClientId:randomUUID(),credentialBinding:binding,isCurrent:()=>live});
  // Every delivery has a fresh request ID and ends after its response. The
  // original document/native owner must survive that delivery's completion.
  const execute=(command:Record<string,unknown>)=>request(async()=>{
    let delivery=true;const frame=Object.freeze({kind:command.kind as FrontierAssistantCommand["kind"],proof,isCurrent:()=>delivery,publishProof(value:string){proof=value;return delivery;}});
    try{const caller=await app.resolveCaller(browser,f.workspaceId,frame);assert.ok(caller,"Current original browser document required");
      return await app.port.execute(createFrontierAssistantRequest({version,workspaceId:f.workspaceId,...command} as FrontierAssistantCommand,randomUUID()),caller);
    }finally{delivery=false;}
  });
  const opened=await execute({kind:"open"});assert.ok(opened.ok);let sessionId=opened.value.sessionId;
  const target={hostIncarnationId:opened.value.hostIncarnationId,workspaceId:f.workspaceId};
  let registered:Extract<NonNullable<Awaited<ReturnType<typeof consent.register>>>,{target:unknown}>|undefined;
  const approval=async(operation:Record<string,unknown>,chat=false)=>request(async()=>{
    const tab=registered;assert.ok(tab);
    const result=await consent.planApproval!({identity:browser,target:tab.target,proof:tab.proof},
      {...operation,document:tab.target} as Parameters<NonNullable<typeof consent.planApproval>>[1],()=>true,chat?"authenticated-chat":"app-popup");
    assert.ok(result);if(result.publishIfCurrent)assert.equal(await result.publishIfCurrent(()=>result.canPublish()),true);else assert.equal(result.canPublish(),true);
    return result.value;
  });
  const until=async(phase:FrontierAssistantView["phase"])=>{
    const end=performance.now()+55000;let last:unknown;
    while(performance.now()<end){const read=await execute({kind:"read",sessionId});assert.ok(read.ok);last=read.value;
      if(read.value.phase===phase)return read.value;
      assert.ok(!["closed", "unconfirmed"].includes(read.value.phase),JSON.stringify({read,providerErrors,native,sequence}));
      if(read.value.phase==="approval-required"){assert.ok(read.value.approval);assert.equal((await execute({kind:"decide",sessionId,fingerprint:read.value.approval.fingerprint,
        expectedRevision:read.value.approval.revision,decision:{kind:"approve",mode:"whole-plan"}})).ok,true);}
      await new Promise(done=>setTimeout(done,50));
    }assert.fail("Managed assistant did not reach "+phase+JSON.stringify({last,providerErrors,native,sequence}));
  };
  const turn=async(next:typeof actions,phase:"idle"|"unconfirmed"="idle")=>{actions=next;results=[];
    assert.equal((await execute({kind:"submit",sessionId,turnId:randomUUID(),text:"Run the synthetic image workflow."})).ok,true);
    const view=await until(phase);assert.equal(actions.length,0);assert.doesNotMatch(JSON.stringify(view),/synthetic-managed-image-key|localPath|synthetic-model/);return {view,results:[...results]};};
  const propose=(steps:object[])=>{const input={...target,steps},parsed=parseHeadlessBuildPlanProposal(input,target.hostIncarnationId as HeadlessHostIncarnationId,
    {allowLocalFileSave:false,allowModelImageGeneration:true,allowModelImageImport:true});assert.ok(parsed.ok);return {name:"aisb_request_build_plan_approval",arguments:{...input,fingerprint:imageTestDigest(JSON.stringify(parsed.preview))}};};
  const approve=async(fingerprint:string,chat=false)=>{
    // The real browser renews/reconnects its short-lived consent document.
    // Register the current view immediately before each approval sequence;
    // the original assistant document/task owner remains the same across turns.
    const current=await request(()=>consent.register(browser,f.workspaceId,()=>true));assert.ok(current?.target&&current.proof);registered={target:current.target,proof:current.proof};
    const listing=await approval({operation:"list"},chat);assert.ok(Array.isArray(listing));const entry=listing.find(row=>row.fingerprint===fingerprint);assert.ok(entry);
    const selection:DesktopPlanApprovalSelection={workspaceId:entry.workspaceId,registeredClientId:entry.registeredClientId,fingerprint:entry.fingerprint};
    const view=await approval({operation:"open",selection},chat) as DesktopPlanApprovalView;assert.ok(view.viewId);
    const state=await approval({operation:"decide",decision:{selection,viewId:view.viewId,expectedRevision:view.state.revision,
      decision:chat?{kind:"approve",mode:"each-change",step:1}:{kind:"approve",mode:"whole-plan"}}},chat) as DesktopPlanApprovalView["state"];assert.equal(state.status,"approved");return state;
  };
  const prompt="A synthetic blue square";let generationFingerprint="",importFingerprint="",primaryFailure:unknown;
  try{
    // One actual image tool per turn keeps this reflection-heavy VM fixture
    // within the original 60s turn budget (55s observation). Every tool still
    // projects its real result and receives the normal final provider reply.
    const previewed=await turn([()=>({name:"aisb_model_workflow",arguments:{...target,selection:{kind:"image-inputs",modelRecordId:model.modelRecordId,updatedAt,fileName:"synthetic.safetensors"}}})]);
    const preview=previewed.results[0];assert.equal(preview.checkpointReference.sha256,imageTestDigest(checkpoint));
    const generation=propose([{operation:"models.generate-image",idempotencyKey:randomUUID(),name:"Synthetic server image",
      model:{modelRecordId:model.modelRecordId,updatedAt},checkpointReference:preview.checkpointReference,promptDigest:"sha256:"+imageTestDigest(prompt),
      settings:{width:64,height:64,steps:1,cfg:1,seed:0,numImages:1,sampler:"euler",scheduler:"normal",denoise:1}}]);
    generationFingerprint=generation.arguments.fingerprint;await turn([()=>generation]);
    assert.equal(native.installed+native.submissions+native.installs,0);const approved=await approve(generationFingerprint);
    const active=await turn([()=>({name:"aisb_run_approved_build_step",arguments:{...target,fingerprint:generationFingerprint,approvalRevision:approved.revision,step:1,imagePrompt:{prompt}}})],"unconfirmed");
    let card=active.view.tasks?.[0];assert.ok(card);assert.equal(card.family,"model-image");assert.equal(card.settlement,"not-confirmed");const calls=sequence;
    for(const action of ["read","stop"] as const){const controlled=await execute({kind:"task",sessionId,control:{taskId:card.id,expectedTaskRevision:card.revision,action}});
      assert.ok(controlled.ok);card=controlled.value.tasks?.[0];assert.ok(card);assert.equal(card.settlement,"not-confirmed");}
    native.terminal=true;const finished=await execute({kind:"task",sessionId,control:{taskId:card.id,expectedTaskRevision:card.revision,action:"read"}});assert.ok(finished.ok);
    assert.equal(finished.value.tasks?.[0].state,"review-required");assert.equal(finished.value.tasks?.[0].settlement,"confirmed");assert.equal(sequence,calls,"Original controls cannot call a provider");
    assert.equal((await execute({kind:"stop",sessionId})).ok,true);const reopened=await execute({kind:"open"});assert.ok(reopened.ok);sessionId=reopened.value.sessionId;
    const metadata=await turn([()=>({name:"aisb_model_workflow",arguments:{...target,selection:{kind:"image-plan",fingerprint:generationFingerprint,step:1}}})]);
    const reviewedOutput=await turn([()=>({name:"aisb_model_workflow",arguments:{...target,selection:{kind:"image-outputs",taskId:metadata.results[0].taskId}}})]);
    const reviewed=reviewedOutput.results[0];assert.equal(reviewed.importApprovalRequired,true);
    const importing=propose([{operation:"models.import-images",idempotencyKey:randomUUID(),name:"Synthetic reviewed image",taskId:metadata.results[0].taskId,reviewDigest:reviewed.reviewDigest,images:reviewed.images}]);
    importFingerprint=importing.arguments.fingerprint;await turn([()=>importing]);
    const records=async()=>(await f.organizationDocuments.readDocument<{assets:Record<string,unknown>}>(".catalog","image-assets.json"))?.value.assets??{};
    assert.equal(Object.keys(await records()).length,0);const importApproved=await approve(importFingerprint,true);
    const saved=await turn([()=>({name:"aisb_run_approved_build_step",arguments:{...target,fingerprint:importFingerprint,approvalRevision:importApproved.revision,step:1}})]);
    assert.equal(saved.results[0].kind,"committed");assert.equal(Object.keys(await records()).length,1);assert.equal(native.installed,1);assert.equal(native.submissions,1);assert.equal(native.installs+native.ordinary,0);
    assert.deepEqual(await readFile(join(modelPath,"synthetic.safetensors")),checkpoint);assert.deepEqual(await readFile(join(installRoot,"output","synthetic.png")),png);
    assert.equal(f.reads(),0);live=false;assert.equal(await request(()=>app.resolveCaller(browser,f.workspaceId,{kind:"read",proof,isCurrent:()=>true,publishProof:()=>false})),undefined);live=true;
  }catch(error){primaryFailure=error;throw error;}finally{
    native.terminal=true;live=true;const failures:unknown[]=[];
    try{await execute({kind:"stop",sessionId});}catch(error){failures.push(error);}
    if(!primaryFailure)try{await settings("/api/application-settings/clear",{key:"assistant.openai.apiKey"});}catch(error){failures.push(error);}
    try{await host.shutdownBackgroundTasks();}catch(error){failures.push(error);}
    if(failures.length)throw new AggregateError(primaryFailure?[primaryFailure,...failures]:failures,"Controlled Managed image cleanup is unconfirmed.");
  }
},MANAGED_IMAGE_TEST_TIMEOUT_MS);
