// @vitest-environment node
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {join} from "node:path";
import {mkdir,writeFile} from "node:fs/promises";
import {afterEach,it,onTestFinished,vi} from "vitest";
import {composeServerHost} from "../composeServerHost";
import type {composeManagedHeadlessImageSources} from "../composeManagedHeadlessImageSources";
import type {composeManagedImageRuntimeStartup} from "../composeManagedImageRuntimeStartup";
import {trainingPublicFixture} from "../../../shared/composition/tests/headless-model-training-public-fixture";
import {hostAutomationFixture} from "../../../shared/composition/tests/headless-host-automation.fixture";
import {composeHeadlessHostAutomation} from "../../../shared/composition/composeHeadlessHostAutomation";
import type {captureOriginalHeadlessHostAssembly} from "../../../shared/composition/originalModelInvocationScope";
import {createInMemoryStructuredDocumentStore,createOrganizationContextStructuredDocumentStore,type StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createTenantPlacementConfig} from "../../../../contracts/config";
import {createLocalModelRegistryAdapter} from "../../../../adapters/persistence/model";
import {AuthorizeOperationService,createOrganizationAuthorizationPolicy} from "../../../../application/services/security";
import {createStructuredHeadlessPlanReviewRepository} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import {HeadlessBuildPlanReviewUseCase} from "../../../../application/use-cases/system-builder/headless-build-plan-review.use-case";
import {HEADLESS_CONTRACT_VERSION as version,parseHeadlessBuildPlanProposal,readHeadlessImageActionRequest,readHeadlessImageActionResult} from "../../../../contracts/headless";
import {generatedPng} from "../../../shared/composition/tests/headless-image-output-import.fixture";
import type {RuntimeImageTaskAdmission} from "../../../../application/ports/runtime";
import {DEFAULT_COMFYUI_REPOSITORY_URL} from "../../../../adapters/runtime/installer/comfyui/createComfyUiRuntimeInstaller";

const captured=vi.hoisted(()=>({options:undefined as Parameters<typeof composeManagedHeadlessImageSources>[0]|undefined,
  source:undefined as ReturnType<typeof composeManagedHeadlessImageSources>|undefined,
  root:undefined as ReturnType<typeof captureOriginalHeadlessHostAssembly>,
  startup:undefined as ReturnType<typeof composeManagedImageRuntimeStartup>|undefined}));
vi.mock("../composeManagedImageRuntimeStartup",async original=>{
  const actual=await original<typeof import("../composeManagedImageRuntimeStartup")>();
  return {...actual,composeManagedImageRuntimeStartup(...args:Parameters<typeof composeManagedImageRuntimeStartup>){
    return captured.startup=actual.composeManagedImageRuntimeStartup(...args);
  }};
});
vi.mock("../../../shared/composition/originalModelInvocationScope",async original=>{
  const actual=await original<typeof import("../../../shared/composition/originalModelInvocationScope")>();
  return {...actual,captureOriginalHeadlessHostAssembly(...args:Parameters<typeof captureOriginalHeadlessHostAssembly>){
    return captured.root=actual.captureOriginalHeadlessHostAssembly(...args);
  }};
});
const native=vi.hoisted(()=>({installed:0,ordinary:0,submissions:0,httpEntries:0,installs:0,stops:0,terminal:false,status:"stopped" as "stopped"|"ready"}));
vi.mock("../composeManagedHeadlessImageSources",async original=>{
  const actual=await original<typeof import("../composeManagedHeadlessImageSources")>();
  return {...actual,composeManagedHeadlessImageSources(options:Parameters<typeof composeManagedHeadlessImageSources>[0]){
    captured.options=options;return captured.source=actual.composeManagedHeadlessImageSources(options);
  }};
});
// Native process creation and installer status are the only replaced runtime
// boundaries. Root, generation, task registry, source inspection and import stay real.
vi.mock("../../../../adapters/runtime/comfyui",async original=>{
  const actual=await original<typeof import("../../../../adapters/runtime/comfyui")>();
  return {...actual,createComfyUiRuntimeSupervisor(){return {
    async start(){native.ordinary++;native.status="ready";},
    async startWithoutInstalling(control:RuntimeImageTaskAdmission){await control.assertAllowed();control.assertCurrent();native.installed++;native.status="ready";},
    async stop(){native.stops++;native.status="stopped";native.terminal=true;},getStatus:()=>native.status,isRunning:()=>native.status==="ready",
    getRuntimeDeviceMode:()=>"cpu",getRecentRuntimeOutput:()=>[],async getHealth(){return {status:native.status,url:"http://127.0.0.1:8189",port:8189,lastCheckAt:0};},
  };}};
});
vi.mock("../../../../adapters/runtime/installer/comfyui/createComfyUiRuntimeInstaller",async original=>{
  const actual=await original<typeof import("../../../../adapters/runtime/installer/comfyui/createComfyUiRuntimeInstaller")>();
  return {...actual,createComfyUiRuntimeInstaller(){return {
    async ensureInstalled(){native.installs++;assert.fail("No installation is allowed");},async repairInstall(){native.installs++;assert.fail("No repair is allowed");},
    async getInstallStatus(request:{targetId:string;installRoot:string}){return {...request,status:"installed",source:{type:"git",repositoryUrl:DEFAULT_COMFYUI_REPOSITORY_URL}};},
  };}};
});
afterEach(()=>{vi.unstubAllGlobals();vi.clearAllMocks();captured.options=undefined;captured.source=undefined;captured.root=undefined;
  Object.assign(native,{installed:0,ordinary:0,submissions:0,httpEntries:0,installs:0,stops:0,terminal:false,status:"stopped"});});

async function fixture(stable=true){
  const original=createInMemoryStructuredDocumentStore();
  const documents:StructuredDocumentStore=stable?{...original,async publishWithStableReads(check,publish){
    return original.runInOwnedTransaction!(async owner=>await check(owner)&&publish(),()=>{});
  }}:original;
  const f=await trainingPublicFixture(cleanup=>onTestFinished(cleanup),false,false,async()=>({documents,close(){}}));
  // The real HTTP client captures fetch during Root composition. Install the
  // synthetic local boundary before that capture, not after native startup.
  vi.stubGlobal("fetch",async(input:unknown)=>{
    const url=new URL(String(input));assert.equal(url.origin,"http://127.0.0.1:8189");
    if(url.pathname==="/prompt"){native.submissions++;return Response.json({prompt_id:"synthetic-managed-image",number:1});}
    if(url.pathname==="/queue")return Response.json({queue_pending:[],queue_running:native.terminal?[]:[[0,"synthetic-managed-image"]]});
    if(url.pathname==="/history")return Response.json(native.terminal?{"synthetic-managed-image":{outputs:{image:{images:[{filename:"synthetic.png",subfolder:"",type:"output"}]}}}}:{});
    assert.fail("No other local or external request is allowed");
  });
  const identity={organizationId:f.identity.organizationId,principalId:f.identity.principalId,requestId:"synthetic-managed-image-root"};
  let actor:typeof identity|undefined=identity;
  const contexts={getCurrentOrganizationContext:()=>actor};
  const placement=createTenantPlacementConfig({mode:"dedicated",organizationId:identity.organizationId});
  const authorizer=new AuthorizeOperationService(createOrganizationAuthorizationPolicy({...f.repositories,tenantPlacement:placement}),{createEventId:randomUUID,now:()=>new Date().toISOString()});
  const base=hostAutomationFixture(documents);
  const assembly=composeHeadlessHostAutomation({...base.options,catalog:{enablePlanReview:true,enableModelTaskControl:true,enableImageActions:true,
    async forward(){return {ok:false as const,code:"headless.forbidden" as const};}}});
  const selection={assembly,registeredClientId:randomUUID()};
  const options={env:{NODE_ENV:"test",COMFYUI_AUTO_INSTALL:"0",COMFYUI_RUNTIME_DEVICE_MODE:"cpu",HF_HOME:f.cacheRoot,HF_HUB_CACHE:f.cacheRoot},
    persistence:{documents,organizationDocuments:createOrganizationContextStructuredDocumentStore(documents,contexts)},
    organizationContextProvider:contexts,organizationAuthorizer:authorizer,originalModelDownloads:{placement},headlessHostAutomation:selection,
    managedSavedState:{authorize:authorizer,listActiveSystems:async()=>[]},
    managedHeadlessAgent:{placement,planReviewClientId:selection.registeredClientId,browserObservationAuthorizer:authorizer},
    async pythonRuntimeEnvironmentPreparer(){assert.fail("No Python installer/runtime is allowed");},
    artifactRepo:{providerCredentialRootDirectory:join(f.folder,"credentials"),huggingFaceTokenConfigFilePath:join(f.folder,"no-token.json")},logSink(){}};
  const runtimeRoot=join(f.folder,"runtime"),installRoot=join(runtimeRoot,"runtime-installs","comfyui");
  await mkdir(join(installRoot,"models","checkpoints"),{recursive:true});await mkdir(join(installRoot,"output"),{recursive:true});
  await writeFile(join(installRoot,"output","synthetic.png"),generatedPng(),{flag:"wx"});
  const host=composeServerHost(options);f.attachHost(host);
  host.registerApi({app:{get(){},post(){},patch(){},delete(){}},storageRootDirectory:f.folder,runtimeRootDirectory:runtimeRoot});
  await host.waitForAssetFoundation();
  return {f,documents,identity,options,host,installRoot,context(value:typeof actor){actor=value;},assembly};
}

it("actual Managed Root uses its original installed-only image preparation and output reader",async()=>{
  const r=await fixture(),source=captured.source;assert.ok(source&&captured.options);
  assert.equal(native.installed+native.ordinary+native.submissions+native.installs,0);
  const root=captured.root;assert.ok(root?.createRootExternalImages);
  const entry=root.createRootExternalImages(Object.freeze({isCurrent:()=>true,run:source.run.bind(source)}));assert.ok(entry);
  // This is a trusted private Root consumer, not activation of public server tools.
  const scope={...r.identity,registeredClientId:r.options.headlessHostAutomation.registeredClientId,workspaceId:r.f.workspaceId};
  const {requestId:_request,...owner}=scope;
  const target={hostIncarnationId:root.hostIncarnationId,workspaceId:r.f.workspaceId};
  const header=Buffer.from(JSON.stringify({weight:{dtype:"F32",shape:[1],data_offsets:[0,4]}})),prefix=Buffer.alloc(8);prefix.writeBigUInt64LE(BigInt(header.length));
  const checkpoint=Buffer.concat([prefix,header,Buffer.alloc(4,7)]),modelPath=join(r.f.folder,"synthetic-image-model");await mkdir(modelPath);
  await writeFile(join(modelPath,"synthetic.safetensors"),checkpoint,{flag:"wx"});
  const models=createLocalModelRegistryAdapter({documents:r.f.organizationDocuments,rootDirectory:r.f.folder,filePath:join(r.f.folder,"models.json"),discovery:{enabled:false}});
  await models.registerDownloadedModel({workspaceId:r.f.workspaceId,modelRecordId:"model.synthetic-image-root",displayName:"Synthetic",provider:"huggingface",source:"local",
    artifactForm:"checkpoint",serializationFormat:"safetensors",taskTags:["text-to-image"],localPath:modelPath,sizeBytes:checkpoint.length});
  const model=await models.readRecordedModel!(r.f.workspaceId,"model.synthetic-image-root");assert.ok(model);
  const actor={...owner,isCurrent:()=>true};
  const run=(request:unknown)=>entry.run(request,actor,()=>true);
  const preview=await run({version,operation:"models.preview-image-inputs",input:{...target,modelRecordId:model.modelRecordId,updatedAt:model.updatedAt??model.createdAt,fileName:"synthetic.safetensors"}});
  assert.ok(preview.ok&&"value"in preview,JSON.stringify(preview));assert.equal(native.installed+native.ordinary+native.submissions,0);
  const reference=(preview.value as {checkpointReference:object}).checkpointReference,prompt="Synthetic blue square";
  const proposal={...target,steps:[{operation:"models.generate-image",idempotencyKey:randomUUID(),name:"Synthetic root image",
    model:{modelRecordId:model.modelRecordId,updatedAt:model.updatedAt??model.createdAt},checkpointReference:reference,
    promptDigest:"sha256:"+createHash("sha256").update(prompt).digest("hex"),settings:{width:64,height:64,steps:1,cfg:1,seed:0,numImages:1,sampler:"euler",scheduler:"normal",denoise:1}}]};
  const parsed=parseHeadlessBuildPlanProposal(proposal,target.hostIncarnationId,{allowLocalFileSave:false,allowModelImageGeneration:true});assert.ok(parsed.ok);
  const fingerprint=createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex"),planTarget={hostIncarnationId:target.hostIncarnationId,scope:owner,fingerprint};
  const args:Parameters<typeof createStructuredHeadlessPlanReviewRepository>=[r.documents,async()=>true];args[26]=source.imageGenerationReview;args[27]=source.imageImportReview;
  const plans=createStructuredHeadlessPlanReviewRepository(...args);assert.ok((await plans.propose({target:planTarget,proposal,isCurrent:()=>true})).ok);
  const decisions=new HeadlessBuildPlanReviewUseCase(plans,()=>Date.now());
  assert.ok((await decisions.decide({fingerprint,expectedRevision:1,decision:{kind:"approve",mode:"whole-plan"}},target.hostIncarnationId,owner,
    {...r.identity,channel:"app-popup",isCurrent:()=>true,canDecide:async()=>true})).ok);
  try{
    const started=await run({version,operation:"plan.run-step",input:{...target,fingerprint,approvalRevision:2,step:1},transient:{prompt}});
    assert.ok(started.ok&&"value"in started,JSON.stringify({started,native,lifecycle:captured.startup?.getLifecycleState()}));assert.equal(native.installed,1);assert.equal(native.ordinary+native.installs,0);assert.equal(native.submissions,1);
    const taskId=(started.value as {reference:{taskId:string}}).reference.taskId;native.terminal=true;
    const reviewRequest={version,operation:"models.review-images",input:{...target,taskId}};
    const parsedReview=readHeadlessImageActionRequest(reviewRequest,target.hostIncarnationId);assert.ok(parsedReview.ok);
    const reviewed=readHeadlessImageActionResult(await run(reviewRequest),parsedReview.request);
    assert.ok(reviewed.ok&&reviewed.operation==="models.review-images",JSON.stringify(reviewed));assert.equal(reviewed.value.images.length,1);
    assert.equal(await entry.observeOriginalSettlement(),true);
    const described=await r.host.getManagedHeadlessAgent()!.read({version,operation:"host.describe",input:{}},{...r.identity,purpose:"agent",registeredClientId:owner.registeredClientId},()=>true);
    assert.ok(described.ok);assert.equal("imageOperations"in described.value,false,"Private source composition does not advertise public image routes.");
  }finally{native.terminal=true;entry.closeAdmission();await entry.waitForOperations();await r.host.shutdownBackgroundTasks();}
},90000);

it("actual Managed Root without stable publication keeps private image sources unconfigured",async()=>{
  const r=await fixture(false);assert.equal(captured.source,undefined);assert.equal(native.installed+native.ordinary+native.submissions+native.installs,0);
  await r.host.shutdownBackgroundTasks();
},45000);
