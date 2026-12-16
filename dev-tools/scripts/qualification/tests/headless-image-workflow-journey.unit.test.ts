import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {runHeadlessImageWorkflow,observeImageTerminal,IMAGE_WORKFLOW_PROMPT,IMAGE_WORKFLOW_SETTINGS,
  type ImageWorkflowUi} from "../visual-composer/headless-image-workflow-journey";
import type {AssetToolCall} from "../visual-composer/headless-asset-workflow-journey";

/** Controlled protocol peer only. It supplies no model/engine/UI/native proof. */
function peer(fault?:string){
  const hostIncarnationId=randomUUID(),workspaceId="workspace.image-workflow-fixture",taskId=randomUUID(),updatedAt="2026-12-01T00:00:00.000Z";
  const inputs={workspaceId,modelRecordId:"model.image-workflow-fixture",fileName:"fixture.safetensors",byteLength:128,sha256:"a".repeat(64)};
  const image={index:0,mediaType:"image/png",width:256,height:256,byteLength:512,sha256:"b".repeat(64)},reviewDigest="sha256:"+"c".repeat(64);
  const reference={workspaceId,taskId,reviewDigest,images:[{index:0,mediaType:"image/png",source:"generated",assetId:"image.fixture",artifactId:"artifacts/"+"d".repeat(64)}]};
  const plans=new Map<string,{operation:string;approved:boolean;withdrawn:boolean;used:number;mode?:string}>(),calls:string[]=[],modes:string[]=[],stages:string[]=[];
  let generations=0,imports=0,polls=0,modelVisible=0,imageVisible=0,clientRevoked=false;
  const denial=()=>({ok:false,code:"headless.forbidden"});
  const planState=(fingerprint:string)=>{const plan=plans.get(fingerprint)!;return {ok:true,value:{fingerprint,revision:plan.withdrawn?3:plan.approved?2:1,stepCount:1,
    expiresAt:Date.now()+60_000,status:plan.withdrawn?"revoked":plan.approved?"approved":"pending",approvedSteps:plan.approved?1:0,...(plan.mode?{mode:plan.mode}:{})}};};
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
      if(kind==="image-plan")return {ok:true,operation:"models.image-plan",value:{workspaceId,fingerprint:selection.fingerprint,step:1,taskId:fault==="task-mismatch"?randomUUID():taskId,nativeCustody:"not-checked"}};
      const generation=[...plans.values()].find(plan=>plan.operation==="models.generate-image");
      if(clientRevoked&&fault!=="withdraw-read"||generation?.withdrawn&&fault==="premature-reveal-loss")return denial();
      if(kind==="image-task")return {ok:true,operation:"models.image-task",value:{workspaceId,taskId,status:fault==="terminal-failed"?"failed":++polls===1?"running":"succeeded"}};
      assert.equal(kind,"image-outputs");return {ok:true,operation:"models.review-images",value:{workspaceId,taskId,reviewDigest,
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
    if(!plan.approved){if(fault===(plan.operation==="models.generate-image"?"uncertain-generation":"uncertain-import"))return {ok:false,code:"headless.operation-unconfirmed"};if(fault===(plan.operation==="models.generate-image"?"early-generation":"early-import"))return {ok:true,value:{}};return denial();}
    if(plan.withdrawn)return fault==="uncertain-withdrawal"?{ok:false,code:"headless.operation-unconfirmed"}:denial();assert.equal(input.approvalRevision,2);
    let kind:string;
    if(plan.operation==="models.generate-image"){
      assert.deepEqual(input.imagePrompt,{prompt:IMAGE_WORKFLOW_PROMPT});generations++;kind="started";
    }else{assert.equal("imagePrompt" in input,false);if(plan.used++===0||fault==="duplicate-import"){imports++;kind="committed";}else kind="replayed";}
    return {ok:true,value:{operation:plan.operation,kind,fingerprint,approvalRevision:2,step:1,expiresAt:Date.now()+60_000,
      reference:plan.operation==="models.generate-image"?{workspaceId,taskId}:fault==="wrong-import-task"?{...reference,taskId:randomUUID()}:reference}};
  };
  const ui:ImageWorkflowUi={async approve(fingerprint,mode){const plan=plans.get(fingerprint)!;plan.approved=true;plan.mode=fault===(plan.operation==="models.generate-image"?"generation-mode":"import-mode")?
      (mode==="whole-plan"?"each-change":"whole-plan"):mode;modes.push(mode);},
    async withdraw(fingerprint){plans.get(fingerprint)!.withdrawn=true;},async close(){},async withdrawReadAccess(){clientRevoked=true;},
    async showModel(id){assert.equal(id,inputs.modelRecordId);modelVisible++;},
    async showImported(actual,images){assert.deepEqual(actual,reference);assert.deepEqual(images,[image]);if(fault==="ui-bytes")throw Error("Synthetic image did not decode.");imageVisible++;}};
  let tick=0;return {inputs,ui,call,modes,calls,stages,counts:()=>({generations,imports,polls,modelVisible,imageVisible}),
    options:{inputs,ui,call,stage:(value:string)=>{stages.push(value);},observeTerminal:(read:()=>Promise<string>)=>observeImageTerminal(read,()=>tick,async ms=>{tick+=ms;})}};
}

test("the definition runs one task, separate approval modes, correlated output/import/replay and withdrawal with no scoring",async()=>{
  const f=peer(),result=await runHeadlessImageWorkflow(f.options);
  assert.deepEqual(f.counts(),{generations:1,imports:1,polls:3,modelVisible:1,imageVisible:1});assert.deepEqual(f.modes,["whole-plan","each-change"]);
  assert.equal(f.stages.at(-1),"complete");assert.ok(Object.values(result.evidence).every(value=>value===true));
  assert.equal(JSON.stringify(result).includes(IMAGE_WORKFLOW_PROMPT),false);assert.equal(JSON.stringify(result).includes("fixture.safetensors"),false);
  assert.equal(f.calls.some(name=>/download|install|repair|accuracy|evaluate/.test(name)),false);
});
for(const fault of ["model-id","checkpoint-hash","early-generation","task-mismatch","terminal-failed","wrong-output-size","early-import","wrong-import-task","duplicate-import","withdraw-read","premature-reveal-loss","ui-bytes","uncertain-generation","uncertain-import","uncertain-withdrawal","generation-mode","import-mode"])
  test(`the definition refuses ${fault} without recording completion`,async()=>{
    const f=peer(fault);await assert.rejects(runHeadlessImageWorkflow(f.options));assert(!f.stages.includes("complete"));
    const expectedStage:Record<string,string>={"model-id":"model","checkpoint-hash":"checkpoint","early-generation":"generation-proposal",
      "task-mismatch":"generation-start","terminal-failed":"progress","wrong-output-size":"outputs","early-import":"import-proposal",
      "wrong-import-task":"import","duplicate-import":"import","withdraw-read":"withdrawal","premature-reveal-loss":"withdrawal","ui-bytes":"saved-image",
      "uncertain-generation":"generation-proposal","uncertain-import":"import-proposal","uncertain-withdrawal":"withdrawal",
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
