// @vitest-environment node
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {mkdir,writeFile,readFile} from "node:fs/promises";
import {join,resolve} from "node:path";
import {it,vi} from "vitest";
import {Client} from "@modelcontextprotocol/client";
import {StdioClientTransport} from "@modelcontextprotocol/client/stdio";
import {composeDesktopApplicationHost} from "../composeDesktopApplicationHost";
import type {DesktopComfyUiImageRuntimeFactories} from "../composeDesktopComfyUiImageRuntimeFeature";
import {trainingPublicFixture} from "../../../shared/composition/tests/headless-model-training-public-fixture";
import {createLocalModelRegistryAdapter} from "../../../../adapters/persistence/model";
import {generatedPng} from "../../../shared/composition/tests/headless-image-output-import.fixture";
import {syntheticImageCheckpoint,imageTestDigest} from "./desktop-image-assistant.fixture";
import {HEADLESS_IMAGE_OPERATIONS} from "../../../../contracts/headless";

const native=vi.hoisted(()=>({status:"stopped",terminal:false,starts:0,stops:0,submissions:0,installs:0}));
// Only native installation/supervision and the local Comfy HTTP peer are
// controlled. The application Root, original sources/broker/owners, SQLite,
// paired pinned TLS, production stdio SDK and image persistence remain actual.
vi.mock("../composeDesktopComfyUiImageRuntimeFeature",async importOriginal=>{
  const original=await importOriginal<typeof import("../composeDesktopComfyUiImageRuntimeFeature")>();
  const factories:DesktopComfyUiImageRuntimeFactories={detectGpu:()=>false,
    async createInstaller(){return {async ensureInstalled(){native.installs++;throw Error("No installation allowed");},
      async getInstallStatus(request){return {...request,status:"installed",source:{type:"git",repositoryUrl:"https://github.com/Comfy-Org/ComfyUI"}};}};},
    createSupervisor(){return {async start(){throw Error("Only approved installed startup is allowed");},
      async startWithoutInstalling(admission){await admission.assertAllowed();admission.assertCurrent();native.starts++;native.status="ready";},
      async stop(){native.stops++;native.status="stopped";},getStatus:()=>native.status as "ready"|"stopped",isRunning:()=>native.status==="ready",
      async getHealth(){return {status:native.status as "ready"|"stopped",url:"http://127.0.0.1:8188",port:8188,lastCheckAt:0};},
      getRecentRuntimeOutput:()=>[],getRuntimeDeviceMode:()=>"cpu"};}};
  return {...original,composeDesktopComfyUiImageRuntimeFeature:(options:Parameters<typeof original.composeDesktopComfyUiImageRuntimeFeature>[0])=>
    original.composeDesktopComfyUiImageRuntimeFeature(options,factories)};
});

it.skipIf(process.platform!=="win32")("original Desktop image connector uses production MCP, exact consent and separate output import",async()=>{
  const cleanups:(()=>Promise<void>)[]=[],before={root:process.env.COMFYUI_INSTALL_ROOT,url:process.env.COMFYUI_BASE_URL};
  let client:Client|undefined,primary:unknown,restoreFetch=()=>{};
  try {
    const f=await trainingPublicFixture(close=>cleanups.push(close));
    const installRoot=join(f.folder,"runtime","comfyui"),source=join(f.folder,"source-image");
    process.env.COMFYUI_INSTALL_ROOT=installRoot;process.env.COMFYUI_BASE_URL="http://127.0.0.1:8188";
    Object.assign(native,{status:"stopped",terminal:false,starts:0,stops:0,submissions:0,installs:0});
    for(const directory of [source,join(installRoot,"models","checkpoints"),join(installRoot,"output")])await mkdir(directory,{recursive:true});
    const checkpoint=syntheticImageCheckpoint(),png=generatedPng();
    await writeFile(join(source,"synthetic.safetensors"),checkpoint,{flag:"wx"});
    await writeFile(join(installRoot,"output","synthetic.png"),png,{flag:"wx"});
    const models=createLocalModelRegistryAdapter({documents:f.organizationDocuments,rootDirectory:f.folder,
      filePath:join(f.folder,"model-registry","models.json"),discovery:{enabled:false}});
    await models.registerDownloadedModel({workspaceId:f.workspaceId,modelRecordId:"model.image-connector",displayName:"Synthetic image model",source:"local",
      provider:"huggingface",localPath:source,artifactForm:"checkpoint",serializationFormat:"safetensors",taskTags:["text-to-image"],sizeBytes:checkpoint.length});
    const model=await models.readRecordedModel!(f.workspaceId,"model.image-connector");assert.ok(model);
    const updatedAt=model.updatedAt??model.createdAt;
    const host=composeDesktopApplicationHost({localIdentity:f.identity,persistence:f,runtimeDataRootDirectory:f.folder,
      settings:{localSettingsFilePath:join(f.folder,"settings.json")},logSink(){},
      pythonRuntimeLaunch:{command:"__unavailable_image_connector_fixture__",args:["absent.py"],cwd:f.folder}});
    f.attachHost(host);host.registerDesktopIpc({ipcMain:{handle(){}},senderTrust:{isTrustedSender:()=>true},storageRootDirectory:f.folder,
      runtimeRootDirectory:join(f.folder,"runtime")});
    const connector=host.getHeadlessConnection(),approvals=host.getHeadlessPlanApprovals();assert.ok(connector&&approvals);
    const pairing=await connector.beginPairing(f.workspaceId,()=>true,"plan-review");assert.equal(pairing.status,"ready");
    if(pairing.status!=="ready")assert.fail("Expected the original paired connector");
    const paired=await f.post(pairing,"/aisb-headless/v1/pair",{pairingCode:pairing.pairingCode});assert.ok(paired.ok);
    const transport=new StdioClientTransport({command:process.execPath,args:["--import","tsx",resolve("modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts")],
      cwd:process.cwd(),stderr:"ignore",env:{TSX_DISABLE_CACHE:"1",NODE_OPTIONS:process.env.NODE_OPTIONS??"",
        AISB_HEADLESS_ENABLE_PLAN_REVIEW:"1",AISB_HEADLESS_ENABLE_MODEL_TASK_CONTROL:"1",AISB_HEADLESS_ENABLE_IMAGE_ACTIONS:"1",
        AISB_HEADLESS_ENDPOINT:pairing.endpoint,AISB_HEADLESS_FINGERPRINT:pairing.fingerprint,AISB_HEADLESS_CREDENTIAL:paired.value.credential}});
    client=new Client({name:"synthetic-image-connector",version:"1"});await client.connect(transport,{timeout:10000});
    const call=async(name:string,args:Record<string,unknown>)=>{
      const response=await client!.callTool({name,arguments:args});const block=Array.isArray(response.content)&&response.content.find(row=>row.type==="text");
      assert.ok(block&&"text" in block);const result=JSON.parse(block.text as string);
      assert.equal(JSON.stringify(result).includes(paired.value.credential),false);return result;
    };
    const tools=(await client.listTools()).tools;assert.equal(tools.length,34);assert.equal(native.starts+native.submissions+native.installs,0);
    const described=await call("aisb_host_describe",{});assert.ok(described.ok,JSON.stringify(described));
    assert.deepEqual(described.value.imageOperations,HEADLESS_IMAGE_OPERATIONS);
    const target={hostIncarnationId:described.value.hostIncarnationId,workspaceId:f.workspaceId};
    const originalFetch=globalThis.fetch;
    globalThis.fetch=async(input)=>{
      const url=new URL(String(input));assert.equal(url.origin,"http://127.0.0.1:8188","No provider or other external request is allowed");
      switch(url.pathname){
        case "/prompt":native.submissions++;return Response.json({prompt_id:"synthetic-connector-image",number:1});
        case "/queue":return Response.json({queue_pending:[],queue_running:native.terminal?[]:[[0,"synthetic-connector-image"]]});
        case "/history":return Response.json(native.terminal?{"synthetic-connector-image":{outputs:{image:{images:[{filename:"synthetic.png",subfolder:"",type:"output"}]}}}}:{});
        default:assert.fail("Unexpected controlled image endpoint");
      }
    };
    restoreFetch=()=>{globalThis.fetch=originalFetch;};
    const previewInput={...target,selection:{kind:"image-inputs",modelRecordId:model.modelRecordId,updatedAt,fileName:"synthetic.safetensors"}};
    const firstStarted=performance.now(),preview=await call("aisb_model_workflow",previewInput),firstElapsedMs=performance.now()-firstStarted;
    assert.ok(preview.ok,JSON.stringify({preview,firstElapsedMs,
      loaded:host.getFeatureLifecycleState().filter(row=>row.loaded).map(row=>row.featureKey)}));
    assert.equal(preview.value.checkpointReference.sha256,imageTestDigest(checkpoint));
    assert.equal(native.starts+native.submissions+native.installs,0);
    assert.ok(host.getFeatureLifecycleState().filter(row=>["asset-registry","image-generation","comfyui-image-runtime"].includes(row.featureKey))
      .every(row=>!row.loaded),"Cold checkpoint previews cannot initialize image/asset/runtime services.");
    const prompt="Synthetic connector blue square",settings={width:64,height:64,steps:1,cfg:1,seed:0,numImages:1,sampler:"euler",scheduler:"normal",denoise:1};
    const propose=async(steps:object[])=>{
      const prepared=await call("aisb_preview_build_plan",{...target,steps});assert.ok(prepared.ok,JSON.stringify(prepared));
      const submitted=await call("aisb_request_build_plan_approval",{...target,steps,fingerprint:prepared.value.fingerprint});assert.ok(submitted.ok,JSON.stringify(submitted));
      return prepared.value.fingerprint as string;
    };
    const approve=async(fingerprint:string)=>{
      const list=await approvals.list(f.workspaceId,()=>true);assert.ok(list.ok);const entry=list.requests.find(row=>row.fingerprint===fingerprint);assert.ok(entry);
      const selection={workspaceId:f.workspaceId,registeredClientId:entry.registeredClientId,fingerprint};
      const caller={channel:"app-popup" as const,isCurrent:()=>true};
      const opened=await approvals.open(selection,caller);assert.ok(opened.ok,JSON.stringify(opened));
      const decided=await approvals.decide(selection,{fingerprint,expectedRevision:opened.snapshot.state.revision,decision:{kind:"approve",mode:"whole-plan"}},caller);
      assert.ok(decided.ok,JSON.stringify(decided));return decided.state.revision;
    };
    const fingerprint=await propose([{operation:"models.generate-image",name:"Synthetic connected image",idempotencyKey:randomUUID(),
      model:{modelRecordId:model.modelRecordId,updatedAt},checkpointReference:preview.value.checkpointReference,promptDigest:"sha256:"+imageTestDigest(prompt),settings}]);
    assert.equal(native.starts+native.submissions+native.installs,0);
    const denied=await call("aisb_run_approved_build_step",{...target,fingerprint,approvalRevision:1,step:1,imagePrompt:{prompt}});assert.equal(denied.ok,false);
    const approvalRevision=await approve(fingerprint),step={...target,fingerprint,approvalRevision,step:1};
    const started=await call("aisb_run_approved_build_step",{...step,imagePrompt:{prompt}});assert.ok(started.ok,JSON.stringify(started));
    const taskId=started.value.reference.taskId;assert.equal(native.submissions,1);
    const progress=await call("aisb_model_workflow",{...target,selection:{kind:"image-task",taskId}});assert.ok(progress.ok,JSON.stringify(progress));
    assert.equal(progress.value.status,"running");
    const stopped=await call("aisb_run_approved_build_step",{...step,cancelImageTaskId:taskId});assert.ok(stopped.ok,JSON.stringify(stopped));
    assert.equal(stopped.value.physicalCompletion,"not-proven");native.terminal=true;
    const reviewed=await call("aisb_model_workflow",{...target,selection:{kind:"image-outputs",taskId}});assert.ok(reviewed.ok,JSON.stringify(reviewed));
    const metadata=await call("aisb_model_workflow",{...target,selection:{kind:"image-plan",fingerprint,step:1}});assert.ok(metadata.ok,JSON.stringify(metadata));
    assert.equal(metadata.value.taskId,taskId);assert.equal(metadata.value.nativeCustody,"not-checked");
    const records=async()=>(await f.organizationDocuments.readDocument<{assets:Record<string,unknown>}>(".catalog","image-assets.json"))?.value.assets??{};
    assert.equal(Object.keys(await records()).length,0);
    const importFingerprint=await propose([{operation:"models.import-images",name:"Synthetic saved connector image",idempotencyKey:randomUUID(),
      taskId,reviewDigest:reviewed.value.reviewDigest,images:reviewed.value.images}]);
    assert.equal((await call("aisb_run_approved_build_step",{...target,fingerprint:importFingerprint,approvalRevision:1,step:1})).ok,false);
    const importRevision=await approve(importFingerprint);
    const imported=await call("aisb_run_approved_build_step",{...target,fingerprint:importFingerprint,approvalRevision:importRevision,step:1});
    assert.ok(imported.ok,JSON.stringify(imported));assert.equal(Object.keys(await records()).length,1);
    assert.equal(native.starts,1);assert.equal(native.submissions,1);assert.equal(native.installs,0);assert.equal(f.reads(),0);
    assert.deepEqual(await readFile(join(source,"synthetic.safetensors")),checkpoint);assert.deepEqual(await readFile(join(installRoot,"output","synthetic.png")),png);
    assert.equal(JSON.stringify([started,progress,stopped,reviewed,metadata,imported]).includes(f.folder),false);
    assert.equal(JSON.stringify([started,progress,stopped,reviewed,metadata,imported]).includes(prompt),false);
  }catch(error){primary=error;throw error;}finally{
    const failures:unknown[]=[];native.terminal=true;
    try{await client?.close();}catch(error){failures.push(error);}
    for(const cleanup of cleanups.reverse())try{await cleanup();}catch(error){failures.push(error);}
    try{restoreFetch();}catch(error){failures.push(error);}
    for(const [key,value]of [["COMFYUI_INSTALL_ROOT",before.root],["COMFYUI_BASE_URL",before.url]]){
      if(value===undefined)delete process.env[key!];else process.env[key!]=value;
    }
    vi.restoreAllMocks();
    if(failures.length)throw new AggregateError(primary?[primary,...failures]:failures,"Original image connector cleanup remains unconfirmed.");
  }
},120_000);
