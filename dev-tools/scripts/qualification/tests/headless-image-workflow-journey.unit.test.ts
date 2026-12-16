import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {runHeadlessImageWorkflow,observeImageTerminal,assertImageHostRefusal,refuseDesktopImagePlanStep,IMAGE_WORKFLOW_PROMPT,IMAGE_WORKFLOW_SETTINGS,
  type ImageWorkflowUi} from "../visual-composer/headless-image-workflow-journey";
import {assertAssetDenied,type AssetToolCall} from "../visual-composer/headless-asset-workflow-journey";

/** Controlled protocol peer only. It supplies no model/engine/UI/native proof. */
function peer(fault?:string){
  const sdkFailure={get message(){return assert.fail("Do not inspect the synthetic SDK error.");}};
  let activeHooks=0;
  const active=()=>{activeHooks++;throw Error("Do not reflect on an active reply.");};
  const activeObject=()=>new Proxy({taskId:"synthetic"},{get:active,getPrototypeOf:active,ownKeys:active,getOwnPropertyDescriptor:active});
  const hostIncarnationId=randomUUID(),workspaceId="workspace.image-workflow-fixture",taskId=randomUUID(),updatedAt="2026-12-01T00:00:00.000Z";
  const inputs={workspaceId,modelRecordId:"model.image-workflow-fixture",fileName:"fixture.safetensors",byteLength:128,sha256:"a".repeat(64)};
  const image={index:0,mediaType:"image/png",width:256,height:256,byteLength:512,sha256:"b".repeat(64)},reviewDigest="sha256:"+"c".repeat(64);
  const reference={workspaceId,taskId,reviewDigest,images:[{index:0,mediaType:"image/png",source:"generated",assetId:"image.fixture",artifactId:"artifacts/"+"d".repeat(64)}]};
  const plans=new Map<string,{operation:string;approved:boolean;withdrawn:boolean;withdrawReads?:number;used:number;mode?:string}>(),calls:string[]=[],modes:string[]=[],stages:string[]=[];
  let generations=0,imports=0,polls=0,statusReads=0,modelVisible=0,imageVisible=0,clientRevoked=false,direct=false,hostRefusals=0,sdkNegativeCalls=0,outputReviews=0;
  const expiresAt=Date.now()+60_000;
  const denial=()=>({ok:false,code:"headless.forbidden"});
  const planState=(fingerprint:string)=>{const plan=plans.get(fingerprint)!;
    if(plan.withdrawReads!==undefined&&!plan.withdrawn&&++plan.withdrawReads===2)plan.withdrawn=true;
    return {ok:true,value:{fingerprint,revision:plan.withdrawn?(fault==="wrong-withdrawal-revision"?4:3):plan.approved?2:1,stepCount:1,
    expiresAt,status:plan.withdrawn?"revoked":plan.approved?"approved":"pending",approvedSteps:plan.approved?1:0,...(plan.mode?{mode:plan.mode}:{})}};};
  const call:AssetToolCall=async(name,input={})=>{
    calls.push(name);
    if(name==="aisb_host_describe")return {ok:true,value:{hostIncarnationId}};
    assert.equal(input.hostIncarnationId,hostIncarnationId);assert.equal(input.workspaceId,workspaceId);
    if(name==="aisb_model_metadata")return {ok:true,value:{workspaceId,runtimeReadiness:"not-checked",supplyVerification:"not-checked",model:{
      modelRecordId:fault==="model-id"?"model.other":inputs.modelRecordId,updatedAt,source:"local",lifecycleStatus:"downloaded",artifactForm:"checkpoint",provider:"unknown",
      serializationFormat:"safetensors",taskTags:["text-to-image"],sizeBytes:128}}};
    if(name==="aisb_model_workflow"){
      const selection=input.selection as Record<string,unknown>,kind=selection.kind;
      if(kind==="image-inputs")return {ok:true,operation:"models.preview-image-inputs",value:{workspaceId,
        checkpointReference:{...inputs,updatedAt,sha256:fault==="checkpoint-hash"?"0".repeat(64):inputs.sha256},
        verification:{localBytes:"sha256-current-local",header:"safetensors-header-inspected",supplier:"not-checked",runtimeReadiness:"not-checked",nativeCustody:"not-checked"}}};
      if(kind==="image-plan"){
        if(fault==="held-metadata"&&outputReviews===0)return {ok:false,code:"headless.unavailable"};
        if(fault==="start-unknown")return denial();if(fault==="start-lookup-failed")throw sdkFailure;
        if(fault==="start-active-lookup")return {ok:true,operation:"models.image-plan",value:activeObject()};
        return {ok:true,operation:"models.image-plan",value:{workspaceId,fingerprint:selection.fingerprint,step:1,taskId:fault==="task-mismatch"?randomUUID():taskId,nativeCustody:"not-checked"}};
      }
      const generation=[...plans.values()].find(plan=>plan.operation==="models.generate-image");
      if(clientRevoked&&fault!=="withdraw-read"||generation?.withdrawn&&fault==="premature-reveal-loss")return denial();
      if(kind==="image-task"){
        statusReads++;
        if(fault==="progress-unavailable"||fault==="one-progress-unavailable"&&statusReads===1)return {ok:false,code:"headless.unavailable"};
        if(fault==="progress-denied"&&statusReads===1)return denial();
        if(fault==="progress-invalid"&&statusReads===1)return {ok:true,operation:"models.image-task",value:{workspaceId,taskId:randomUUID(),status:"succeeded"}};
        if(fault==="start-status-failed")throw sdkFailure;
        return {ok:true,operation:"models.image-task",value:{workspaceId,taskId,status:fault==="terminal-failed"||fault==="start-task-failed"?"failed":++polls===1?"running":"succeeded"}};
      }
      assert.equal(kind,"image-outputs");outputReviews++;return {ok:true,operation:"models.review-images",value:{workspaceId,taskId,reviewDigest,
        images:[{...image,width:fault==="wrong-output-size"?128:256}],importApprovalRequired:true}};
    }
    if(name==="aisb_preview_build_plan"){
      const steps=input.steps as Record<string,unknown>[];assert.equal(steps.length,1);const step=steps[0];
      if(step.operation==="models.generate-image"){
        assert.equal("prompt" in step,false);assert.equal("imagePrompt" in step,false);
        if((step.settings as Record<string,unknown>).width===8192)return {ok:false,code:"headless.invalid-request"};
        assert.deepEqual(step.settings,IMAGE_WORKFLOW_SETTINGS);
      }else{assert.equal(step.operation,"models.import-images");assert.equal(step.reviewDigest,reviewDigest);assert.deepEqual(step.images,[image]);}
      const fingerprint=(plans.size===0?"e":"f").repeat(64);plans.set(fingerprint,{operation:step.operation as string,approved:false,withdrawn:false,used:0});return {ok:true,value:{fingerprint}};
    }
    const fingerprint=input.fingerprint as string;assert(plans.has(fingerprint));const plan=plans.get(fingerprint)!;
    if(name==="aisb_request_build_plan_approval"||name==="aisb_build_plan_approval_status")return planState(fingerprint);
    assert.equal(name,"aisb_run_approved_build_step");assert.equal(input.step,1);
    if((!plan.approved||plan.withdrawn)&&!direct){sdkNegativeCalls++;if(fault==="sdk-uncertain")return {ok:false,code:"headless.operation-unconfirmed"};}
    if(!plan.approved){if(fault===(plan.operation==="models.generate-image"?"uncertain-generation":"uncertain-import"))return {ok:false,code:"headless.operation-unconfirmed"};if(fault===(plan.operation==="models.generate-image"?"early-generation":"early-import"))return {ok:true,value:{}};return denial();}
    if(plan.withdrawn)return fault==="uncertain-withdrawal"?{ok:false,code:"headless.operation-unconfirmed"}:denial();assert.equal(input.approvalRevision,2);
    let kind:string;
    if(plan.operation==="models.generate-image"){
      assert.deepEqual(input.imagePrompt,{prompt:IMAGE_WORKFLOW_PROMPT});generations++;kind="started";
      switch(fault){
        case "start-sdk":throw sdkFailure;
        case "start-malformed":return {ok:true,value:{kind:"invalid-start"}};
        case "start-malformed-fault":return {ok:false,code:"headless.unavailable",value:{}};
        case "start-unknown-code":return {ok:false,code:"unrecognized"};
        case "start-missing-code":return {ok:false};
        case "start-active-code":return {ok:false,code:activeObject()};
        case "start-getter-code":return Object.defineProperty({ok:false},"code",{get:active,enumerable:true});
        case "start-active-reply":return new Proxy({ok:false,code:"headless.unavailable"},{getPrototypeOf:active,ownKeys:active,getOwnPropertyDescriptor:active});
        case "start-replayed":kind="replayed";break;
        case "start-import-ack":return {ok:true,value:{operation:"models.import-images",kind:"committed",fingerprint,approvalRevision:2,step:1,expiresAt:Date.now()+60_000,reference}};
        case "start-active-reference":break;
        default:if(fault?.startsWith("start-"))return {ok:false,code:"headless.unavailable"};
      }
    }else{assert.equal("imagePrompt" in input,false);if(plan.used++===0||fault==="duplicate-import"){imports++;kind="committed";}else kind="replayed";}
    return {ok:true,value:{operation:plan.operation,kind,fingerprint,approvalRevision:2,step:1,expiresAt:Date.now()+60_000,
      reference:plan.operation==="models.generate-image"?fault==="start-active-reference"?activeObject():{workspaceId,taskId}:fault==="wrong-import-task"?{...reference,taskId:randomUUID()}:reference}};
  };
  const ui={async approve(fingerprint:string,mode:"whole-plan"|"each-change"){const plan=plans.get(fingerprint)!;plan.approved=true;plan.mode=fault===(plan.operation==="models.generate-image"?"generation-mode":"import-mode")?
      (mode==="whole-plan"?"each-change":"whole-plan"):mode;modes.push(mode);},
    async withdraw(fingerprint:string){const plan=plans.get(fingerprint)!;
      if(fault==="delayed-withdrawal")plan.withdrawReads=0;
      else if(fault!=="unsaved-withdrawal")plan.withdrawn=true;},async close(){},async withdrawReadAccess(){clientRevoked=true;},
    async showModel(id:string){assert.equal(id,inputs.modelRecordId);modelVisible++;},
    async showImported(...[actual,images]:Parameters<ImageWorkflowUi["showImported"]>){assert.deepEqual(actual,reference);assert.deepEqual(images,[image]);if(fault==="ui-bytes")throw Error("Synthetic image did not decode.");imageVisible++;},
    async refuseStep(request:Parameters<ImageWorkflowUi["refuseStep"]>[0]){
      hostRefusals++;direct=true;
      try{assertAssetDenied(await call("aisb_run_approved_build_step",{...request.input,...(request.transient?{imagePrompt:request.transient}:{})}),["headless.forbidden"]);}
      finally{direct=false;}
      if(fault==="refusal-state-drift")plans.get(request.input.fingerprint as string)!.approved=true;
    }};
  let tick=0;return {inputs,ui,call,modes,calls,stages,sdkFailure,hooks:()=>activeHooks,outputReviews:()=>outputReviews,statusReads:()=>statusReads,counts:()=>({generations,imports,polls,modelVisible,imageVisible}),
    refusalCounts:()=>({hostRefusals,sdkNegativeCalls}),
    options:{inputs,ui,call,stage:(value:string)=>{stages.push(value);},observeTerminal:(read:()=>Promise<string|undefined>)=>observeImageTerminal(read,()=>tick,async ms=>{tick+=ms;})}};
}

test("the full journey respects held image metadata and maps only after original output observation",async()=>{
  const f=peer("held-metadata"),result=await runHeadlessImageWorkflow(f.options);
  assert.equal(f.counts().generations,1);assert.equal(f.counts().imports,1);assert.equal(f.outputReviews(),1);
  assert.ok(f.stages.indexOf("progress")<f.stages.indexOf("outputs"));
  assert.ok(f.stages.indexOf("outputs")<f.stages.indexOf("generation-task-lineage"));
  assert.ok(f.stages.indexOf("generation-task-lineage")<f.stages.indexOf("import-preview"));
  assert.equal(result.evidence.original_plan_task_lineage,true);assert.equal(f.stages.at(-1),"complete");
});

for(const [fault,finalStage,taskReads]of [
  ["start-accepted","generation-start-fault-accepted-running",1],
  ["start-task-failed","generation-start-fault-accepted-failed",1],
  ["start-unknown","generation-start-fault-unconfirmed",0],
  ["start-lookup-failed","generation-start-fault-unconfirmed",0],
  ["start-status-failed","generation-start-fault-accepted-status-unavailable",1],
  ["start-malformed","generation-start-reply-accepted-running",1],
  ["start-sdk","generation-start-call-accepted-running",1],
  ["start-malformed-fault","generation-start-reply-accepted-running",1],
  ["start-unknown-code","generation-start-reply-accepted-running",1],
  ["start-missing-code","generation-start-reply-accepted-running",1],
  ["start-replayed","generation-start-reply-accepted-running",1],
  ["start-import-ack","generation-start-reply-accepted-running",1],
  ["start-active-reply","generation-start-reply-accepted-running",1],
  ["start-active-code","generation-start-reply-accepted-running",1],
  ["start-getter-code","generation-start-reply-accepted-running",1],
  ["start-active-reference","generation-start-reply-accepted-running",1],
  ["start-active-lookup","generation-start-fault-unconfirmed",0],
]as const)test(`failed generation ${fault} collects only original read-only facts and stays failed`,async()=>{
  const f=peer(fault);let caught:unknown;
  try{await runHeadlessImageWorkflow(f.options);}catch(error){caught=error;}
  assert.ok(caught!==undefined);if(fault==="start-sdk")assert.ok(caught===f.sdkFailure,"Preserve the original thrown SDK value without inspecting it.");
  assert.equal(f.counts().generations,1);assert.equal(f.counts().imports,0);assert.equal(f.stages.includes("complete"),false);
  assert.equal(f.stages.at(-1),finalStage);assert.equal(f.stages.filter(x=>x==="generation-start-task-lookup").length,1);
  assert.equal(f.hooks(),0,"Node capture must reject active reply fields before portable reflection.");
  const workflowCalls=f.calls.filter(x=>x==="aisb_model_workflow");
  assert.equal(workflowCalls.length,2+taskReads,"One checkpoint, one acceptance lookup and at most one exact task status read.");
  assert.equal(f.stages.some(x=>x.includes(IMAGE_WORKFLOW_PROMPT)||x.includes("model.image-workflow-fixture")),false);
});

test("exact host refusals are independent of MCP uncertain-write replies",async()=>{
  const f=peer("sdk-uncertain");await runHeadlessImageWorkflow(f.options);
  assert.deepEqual(f.refusalCounts(),{hostRefusals:4,sdkNegativeCalls:0});
  assert.equal(f.counts().generations,1);assert.equal(f.counts().imports,1);
});

test("one unavailable progress sample allows the next scheduled read of the original task",async()=>{
  const f=peer("one-progress-unavailable"),result=await runHeadlessImageWorkflow(f.options);
  assert.equal(f.statusReads(),4);assert.equal(f.counts().generations,1);assert.equal(f.counts().imports,1);
  // Desktop has one spare journal entry on this path. Recovery must add only one.
  assert.deepEqual(f.stages.filter(x=>x.startsWith("progress")),["progress","progress-read-unavailable"]);
  assert.equal(result.evidence.original_task_observed,true);
});

for(const [fault,reads]of [["progress-unavailable",2],["progress-denied",1],["progress-invalid",1]]as const)test(`${fault} does not qualify image progress`,async()=>{
  const f=peer(fault);await assert.rejects(runHeadlessImageWorkflow(f.options));
  assert.equal(f.statusReads(),reads);assert.equal(f.counts().generations,1);assert.equal(f.counts().imports,0);
  assert.equal(f.outputReviews(),0);assert.equal(f.stages.includes("complete"),false);
});

test("the host denial requests wait for both original withdrawal saves",async()=>{
  const f=peer("delayed-withdrawal"),result=await runHeadlessImageWorkflow(f.options);
  assert.deepEqual(f.refusalCounts(),{hostRefusals:4,sdkNegativeCalls:0});
  assert.equal(f.counts().generations,1);assert.equal(f.counts().imports,1);
  assert.equal(result.evidence.withdrawn_mutations_and_revoked_reads_refused,true);
});

for(const fault of ["unsaved-withdrawal","wrong-withdrawal-revision"]as const)test(`no denial probe after ${fault}`,async()=>{
  const f=peer(fault);await assert.rejects(runHeadlessImageWorkflow(f.options));
  assert.equal(f.stages.at(-1),"withdrawal-import-confirmation");
  assert.deepEqual(f.refusalCounts(),{hostRefusals:2,sdkNegativeCalls:0});
  assert.equal(f.counts().generations,1);assert.equal(f.counts().imports,1);
});

test("host refusal requires the exact status and passive two-field denial",()=>{
  assertImageHostRefusal({status:403,body:{ok:false,code:"headless.forbidden"}});
  for(const raw of [{status:200,body:{ok:false,code:"headless.forbidden"}},
    {status:403,body:{ok:false,code:"headless.operation-unconfirmed"}},
    {status:403,body:{ok:true,code:"headless.forbidden"}},
    {status:403,body:{ok:false,code:"headless.forbidden",path:"synthetic"}},
    {status:403,body:{ok:false,code:"headless.forbidden"},confirmed:true},null])assert.throws(()=>assertImageHostRefusal(raw));
  let hooks=0;
  const active={status:403,get body(){hooks++;throw Error("Do not inspect an active reply.");}};
  assert.throws(()=>assertImageHostRefusal(active));
  assert.throws(()=>assertImageHostRefusal(new Proxy({}, {ownKeys(){hooks++;throw Error("Do not inspect a proxy.");}})));
  assert.throws(()=>assertImageHostRefusal({status:403,body:new Proxy({}, {ownKeys(){hooks++;throw Error("Do not inspect a proxy body.");}})}));
  const value=new Proxy({}, {get(){hooks++;throw Error("Do not inspect a nonprimitive reply slot.");},ownKeys(){hooks++;throw Error("Do not enumerate a reply slot.");}});
  for(const reply of [{status:value,body:{ok:false,code:"headless.forbidden"}},{status:403,body:{ok:value,code:"headless.forbidden"}},{status:403,body:{ok:false,code:value}}])
    assert.throws(()=>assertImageHostRefusal(reply));
  assert.equal(hooks,0);
});

test("the direct helper refuses active or non-image input before network entry",async()=>{
  let hooks=0;const raw={version:"aisb-headless-v1",operation:"plan.run-step",get input(){hooks++;throw Error("Do not inspect active input.");}};
  await assert.rejects(refuseDesktopImagePlanStep("https://127.0.0.1:1","0".repeat(64),"x".repeat(43),raw as never));
  assert.equal(hooks,0);
  const target={hostIncarnationId:randomUUID(),workspaceId:"workspace.image",fingerprint:"a".repeat(64),approvalRevision:1,step:1};
  for(const patch of [{transient:{contextQuery:"not an image"}},{operation:"models.cancel-image"},{input:{...target,privatePath:"synthetic"}}]){
    await assert.rejects(refuseDesktopImagePlanStep("https://127.0.0.1:1","0".repeat(64),"x".repeat(43),{version:"aisb-headless-v1",operation:"plan.run-step",input:target,...patch}as never));
  }
});

test("nested metadata and private prompt objects execute no hooks before rejection",async()=>{
  const input={hostIncarnationId:randomUUID(),workspaceId:"workspace.image",fingerprint:"a".repeat(64),approvalRevision:1,step:1};
  for(const [area,key]of [["envelope","version"],["envelope","operation"],...["hostIncarnationId","workspaceId","fingerprint","approvalRevision","step"].map(key=>["input",key]),["transient","prompt"],["transient","negativePrompt"]]){
    let hooks=0;const active=new Proxy({}, {ownKeys(){hooks++;throw Error("Do not enumerate active metadata.");},getPrototypeOf(){hooks++;throw Error("Do not inspect active metadata.");}});
    const raw={version:"aisb-headless-v1",operation:"plan.run-step",input:{...input},transient:{prompt:"Synthetic prompt."}}as Record<string,unknown>;
    if(area==="envelope")raw[key]=active;else(raw[area]as Record<string,unknown>)[key]=active;
    await assert.rejects(refuseDesktopImagePlanStep("https://127.0.0.1:1","0".repeat(64),"x".repeat(43),raw as never));
    assert.equal(hooks,0,area+"."+key+" must be primitive-validated before portable decoding.");
  }
});

test("the definition runs one task, separate approval modes, correlated output/import/replay and withdrawal with no scoring",async()=>{
  const f=peer(),result=await runHeadlessImageWorkflow(f.options);
  assert.deepEqual(f.counts(),{generations:1,imports:1,polls:3,modelVisible:1,imageVisible:2});assert.deepEqual(f.modes,["whole-plan","each-change"]);
  assert.equal(f.stages.at(-1),"complete");assert.ok(Object.values(result.evidence).every(value=>value===true));
  assert.equal(JSON.stringify(result).includes(IMAGE_WORKFLOW_PROMPT),false);assert.equal(JSON.stringify(result).includes("fixture.safetensors"),false);
  assert.equal(f.calls.some(name=>/download|install|repair|accuracy|evaluate/.test(name)),false);
});
for(const fault of ["model-id","checkpoint-hash","early-generation","task-mismatch","terminal-failed","wrong-output-size","early-import","wrong-import-task","duplicate-import","withdraw-read","premature-reveal-loss","ui-bytes","uncertain-generation","uncertain-import","uncertain-withdrawal","generation-mode","import-mode","refusal-state-drift"])
  test(`the definition refuses ${fault} without recording completion`,async()=>{
    const f=peer(fault);await assert.rejects(runHeadlessImageWorkflow(f.options));assert(!f.stages.includes("complete"));
    const expectedStage:Record<string,string>={"model-id":"model","checkpoint-hash":"checkpoint","early-generation":"generation-refusal",
      "task-mismatch":"generation-task-lineage","terminal-failed":"progress","wrong-output-size":"outputs","early-import":"import-refusal",
      "wrong-import-task":"import","duplicate-import":"import","withdraw-read":"withdrawal","premature-reveal-loss":"withdrawal","ui-bytes":"saved-image",
      "uncertain-generation":"generation-refusal","uncertain-import":"import-refusal","uncertain-withdrawal":"withdrawal-import-refusal","refusal-state-drift":"generation-refusal",
      "generation-mode":"generation-approval","import-mode":"import-approval"};
    assert.equal(f.stages.at(-1),expectedStage[fault],"Each negative case must reach its intended oracle.");
    if(fault==="uncertain-generation"){assert.equal(f.modes.length,0);assert.equal(f.counts().generations,0);}
    if(fault==="uncertain-import"){assert.equal(f.modes.length,1);assert.equal(f.counts().imports,0);}
    if(fault==="uncertain-withdrawal")assert.equal(f.calls.filter(name=>name==="aisb_run_approved_build_step").length,6);
    if(fault==="generation-mode")assert.equal(f.counts().generations,0);
    if(fault==="import-mode")assert.equal(f.counts().imports,0);
    assert.ok(f.counts().generations<=1,"A failure cannot trigger another generation.");
    if(["model-id","checkpoint-hash","early-generation"].includes(fault))assert.equal(f.counts().generations,0);
  });
test("observation is finite and never retries a failed, cancelled or unknown task",async()=>{
  for(const status of ["failed","cancelled","unknown","private worker text"]){let reads=0;await assert.rejects(observeImageTerminal(async()=>{reads++;return status;}));assert.equal(reads,1);}
  let tick=0,reads=0;await assert.rejects(observeImageTerminal(async()=>{reads++;return "running";},()=>tick,async ms=>{tick+=ms;}));
  assert.equal(tick,120_000);assert.equal(reads,481);
});

test("image success must arrive before the unchanged120second observation deadline",async()=>{
  for(const elapsed of [119_999,120_000,120_001]){
    let tick=0,reads=0,sleeps=0;
    const pending=observeImageTerminal(async()=>{reads++;tick=elapsed;return "succeeded";},()=>tick,async()=>{sleeps++;});
    if(elapsed<120_000)await pending;else await assert.rejects(pending);
    assert.equal(reads,1);assert.equal(sleeps,0);
  }
});
