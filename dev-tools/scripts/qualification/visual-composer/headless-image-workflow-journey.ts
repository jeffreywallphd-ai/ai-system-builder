/** Shared real-host journey. Synthetic peers verify this definition only;
 * actual app/engine/native evidence is collected by the owning host entry. */
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {setTimeout as pause} from "node:timers/promises";
import {request as httpsRequest} from "node:https";
import {types} from "node:util";
import {createDesktopPinnedLoopbackAgent} from "../../../../modules/adapters/transport/headless-loopback";
import {readStrictPassiveRecord} from "../../../../modules/contracts/shared";
import {HEADLESS_CONTRACT_VERSION,readHeadlessModelRecord,readHeadlessImageActionResult,readHeadlessPlanReviewAgentResult,
  HEADLESS_PLAN_STEP_PATH,readHeadlessPlanStepRequest,readHeadlessPlanStepResult,isHeadlessHostIncarnationId,type HeadlessPlanStepRequest,type HeadlessPlanStepTarget,type HeadlessImageReadRequest,type HeadlessImportedImageReference,
  type HeadlessImageImportSelection,type HeadlessImageActionResult} from "../../../../modules/contracts/headless";
import {createWorkspaceId} from "../../../../modules/contracts/workspace";
import {assetValue,AssetWorkflowDiagnosticError,assertAssetDenied,observeAssetState,type AssetToolCall} from "./headless-asset-workflow-journey";
import {captureOriginalModelData} from "../../../../modules/application/use-cases/model/original-model-task-support";

export const IMAGE_WORKFLOW_SETTINGS=Object.freeze({width:256,height:256,steps:2,cfg:1,seed:17,numImages:1,sampler:"euler",scheduler:"normal",denoise:1});
export const IMAGE_WORKFLOW_PROMPT="A blue square on a plain white background.";
const hash=(text:string)=>"sha256:"+createHash("sha256").update(text).digest("hex");
const capabilities=Object.freeze({allowLocalFileSave:false,allowModelImageGeneration:true,allowModelImageImport:true});
export interface ImageWorkflowUi {
  /** One original authenticated host request; never an uncertain MCP reply. */
  refuseStep(request:HeadlessPlanStepRequest):Promise<void>;
  approve(fingerprint:string,mode:"whole-plan"|"each-change"):Promise<void>;
  withdraw(fingerprint:string):Promise<void>;
  close():Promise<void>;
  withdrawReadAccess():Promise<void>;
  showModel(modelRecordId:string):Promise<void>;
  showImported(reference:HeadlessImportedImageReference,images:readonly HeadlessImageImportSelection[]):Promise<void>;
}
export interface ImageWorkflowInputs {workspaceId:string;modelRecordId:string;fileName:string;byteLength:number;sha256:string;}
type ImageTaskStatus=Extract<HeadlessImageActionResult,{operation:"models.image-task"}>["value"]["status"];
type ImageStartWitness="unconfirmed"|"accepted-status-unavailable"|`accepted-${ImageTaskStatus}`;
export type ImageWorkflowStage="model"|"checkpoint"|"bounds-refusal"|"generation-proposal"|"generation-approval"|"generation-start"|
  "generation-start-reply"|"generation-start-task-lookup"|"generation-task-lineage"|`generation-start-${"call"|"fault"|"reply"}-${ImageStartWitness}`|
  "generation-preview"|"generation-submit"|"generation-refusal"|"import-preview"|"import-submit"|"import-refusal"|
  `withdrawal-${"import"|"generation"}-${"confirmation"|"refusal"|"unchanged"}`|"progress"|"progress-read-unavailable"|"progress-invalid-reply"|
  "outputs"|"import-proposal"|"import-approval"|"import"|"saved-image"|"withdrawal"|"complete";

/** Exact original host refusal only. This cannot interpret an uncertain write,
 * an HTTP error, a later denial or process absence as no-effect/native proof. */
export function assertImageHostRefusal(raw:unknown):void {
  assert.ok(raw&&typeof raw==="object"&&!types.isProxy(raw));
  const row=readStrictPassiveRecord(raw,["status","body"]);assert.equal(Object.keys(row).length,2);assert.ok(row.status===403);
  assert.ok(row.body&&typeof row.body==="object"&&!types.isProxy(row.body));
  const body=readStrictPassiveRecord(row.body,["ok","code"]);assert.equal(Object.keys(body).length,2);assert.ok(body.ok===false&&body.code==="headless.forbidden");
}

/** Fixed qualification route, original pairing credential and TLS pin. No
 * configurable endpoint/path, raw response logging or SDK mutation/retry. */
export async function refuseDesktopImagePlanStep(address:string,pin:string,credential:string,raw:HeadlessPlanStepRequest):Promise<void>{
  if(typeof credential!=="string"||!/^[A-Za-z0-9_-]{43}$/.test(credential))throw Error("The original image test credential is unavailable.");
  assert.ok(raw&&typeof raw==="object"&&!types.isProxy(raw));
  const envelope=readStrictPassiveRecord(raw,["version","operation","input","transient"]);
  assert.ok(envelope.version===HEADLESS_CONTRACT_VERSION&&envelope.operation==="plan.run-step");
  assert.ok(envelope.input&&typeof envelope.input==="object"&&!types.isProxy(envelope.input));
  const target=readStrictPassiveRecord(envelope.input,["hostIncarnationId","workspaceId","fingerprint","approvalRevision","step"]);
  assert.ok(Object.keys(target).length===5&&isHeadlessHostIncarnationId(target.hostIncarnationId)&&typeof target.workspaceId==="string"&&typeof target.fingerprint==="string"&&
    typeof target.approvalRevision==="number"&&Number.isSafeInteger(target.approvalRevision)&&typeof target.step==="number"&&Number.isSafeInteger(target.step));
  let transient:{prompt:string;negativePrompt?:string}|undefined;
  if(envelope.transient!==undefined){
    assert.ok(envelope.transient&&typeof envelope.transient==="object"&&!types.isProxy(envelope.transient));
    const text=readStrictPassiveRecord(envelope.transient,["prompt","negativePrompt"]);
    assert.ok(typeof text.prompt==="string"&&(!Object.hasOwn(text,"negativePrompt")||typeof text.negativePrompt==="string"));
    transient={prompt:text.prompt,...(typeof text.negativePrompt==="string"?{negativePrompt:text.negativePrompt}:{})};
  }
  // No caller object reaches the recursive portable codec or JSON serializer.
  const detached={version:HEADLESS_CONTRACT_VERSION,operation:"plan.run-step",input:{...target},...(transient?{transient}:{})};
  const captured=readHeadlessPlanStepRequest(detached,target.hostIncarnationId,{allowModelImageGeneration:true});assert.ok(captured.ok);
  const bytes=Buffer.from(JSON.stringify(captured.request));assert.ok(bytes.length<=8192);
  const agent=createDesktopPinnedLoopbackAgent(address,pin);
  try{await new Promise<void>((resolve,reject)=>{
    let settled=false,exchange:ReturnType<typeof httpsRequest>|undefined;
    const finish=(okay:boolean)=>{if(settled)return;settled=true;clearTimeout(timer);if(!okay)exchange?.destroy();
      okay?resolve():reject(Error("The exact image host refusal was not confirmed."));};
    const timer=setTimeout(()=>finish(false),5000);
    try{exchange=httpsRequest(new URL(HEADLESS_PLAN_STEP_PATH,address),{agent,method:"POST",headers:{authorization:"Bearer "+credential,
      "content-type":"application/json","content-length":bytes.length}},response=>{
      const parts:Buffer[]=[];let total=0;
      response.on("data",(part:Buffer)=>{total+=part.length;if(total>4096||parts.length>=64){response.destroy();finish(false);return;}parts.push(part);});
      response.on("error",()=>finish(false));response.on("end",()=>{if(settled)return;
        try{assertImageHostRefusal({status:response.statusCode,body:JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(parts)))});finish(true);}catch{finish(false);}});
    });exchange.setTimeout(5000,()=>finish(false));exchange.on("error",()=>finish(false));exchange.end(bytes);}catch{finish(false);}
  });}finally{agent.destroy();}
}

/** Finite observation, no task retry. Clock/sleep substitutions are trusted
 * unit peers only and cannot be selected by a declaration or UI request. */
export async function observeImageTerminal(read:()=>Promise<string|undefined>,clock=()=>performance.now(),sleep=(ms:number)=>pause(ms)){
  const end=clock()+120_000;
  let missed=false;
  for(let observations=0;observations<481;observations++){
    const status=await read();
    assert.ok(clock()<end,"The image feature observation deadline expired.");
    if(status==="succeeded")return;
    if(status===undefined){assert.ok(!missed,"The original image status was unavailable again.");missed=true;}
    else assert.ok(["queued","running"].includes(status),"The original image task did not succeed.");
    assert.ok(clock()<end,"The image feature observation deadline expired.");await sleep(250);
  }
  throw Error("The image feature observation count expired.");
}

export async function runHeadlessImageWorkflow(options:{call:AssetToolCall;ui:ImageWorkflowUi;inputs:ImageWorkflowInputs;
  stage?:(stage:ImageWorkflowStage)=>void;observeTerminal?:typeof observeImageTerminal}){
  const {call,ui,inputs}=options,stage=options.stage??(()=>{}),evidence:Record<string,boolean>={};
  const described=assetValue(await call("aisb_host_describe"));assert.ok(isHeadlessHostIncarnationId(described.hostIncarnationId));
  const scope={hostIncarnationId:described.hostIncarnationId,workspaceId:createWorkspaceId(inputs.workspaceId)};
  stage("model");
  await ui.showModel(inputs.modelRecordId);
  const recorded=readHeadlessModelRecord(assetValue(await call("aisb_model_metadata",{...scope,selection:{kind:"record",modelRecordId:inputs.modelRecordId}})),{...scope,modelRecordId:inputs.modelRecordId});
  assert.ok(recorded&&recorded.model.modelRecordId===inputs.modelRecordId&&recorded.model.serializationFormat==="safetensors");
  assert.equal(recorded.model.sizeBytes,inputs.byteLength);evidence.saved_model_visible=true;
  const decodeImageRead=async(request:HeadlessImageReadRequest,selection:Record<string,unknown>)=>{
    const reply=captureOriginalModelData(await call("aisb_model_workflow",{...scope,selection}),()=>new AssetWorkflowDiagnosticError("headless.unavailable"));
    return {reply,result:readHeadlessImageActionResult(reply,request)};
  };
  const imageRead=async(request:HeadlessImageReadRequest,selection:Record<string,unknown>)=>{
    const {result}=await decodeImageRead(request,selection);
    if(!result.ok)throw new AssetWorkflowDiagnosticError(result.code);return result;
  };
  stage("checkpoint");const checkpointTarget={...scope,modelRecordId:inputs.modelRecordId,updatedAt:recorded.model.updatedAt,fileName:inputs.fileName};
  const inspected=await imageRead({version:HEADLESS_CONTRACT_VERSION,operation:"models.preview-image-inputs",input:checkpointTarget},
    {kind:"image-inputs",modelRecordId:inputs.modelRecordId,updatedAt:recorded.model.updatedAt,fileName:inputs.fileName});
  assert.ok(inspected.operation==="models.preview-image-inputs");assert.equal(inspected.value.checkpointReference.sha256,inputs.sha256);
  assert.equal(inspected.value.checkpointReference.byteLength,inputs.byteLength);evidence.exact_current_checkpoint=true;
  const generation={operation:"models.generate-image",idempotencyKey:randomUUID(),name:"Qualification image",
    model:{modelRecordId:inputs.modelRecordId,updatedAt:recorded.model.updatedAt},checkpointReference:inspected.value.checkpointReference,
    promptDigest:hash(IMAGE_WORKFLOW_PROMPT),settings:IMAGE_WORKFLOW_SETTINGS};
  stage("bounds-refusal");assertAssetDenied(await call("aisb_preview_build_plan",{...scope,steps:[{...generation,settings:{...IMAGE_WORKFLOW_SETTINGS,width:8192}}]}),
    ["headless.invalid-request","headless.forbidden"]);evidence.out_of_bounds_request_refused=true;
  const propose=async(family:"generation"|"import",proposal:Record<string,unknown>)=>{
    stage(`${family}-preview`);
    const steps=[proposal],preview=assetValue(await call("aisb_preview_build_plan",{...scope,steps}));
    assert.ok(typeof preview.fingerprint==="string"&&/^[a-f0-9]{64}$/.test(preview.fingerprint));
    stage(`${family}-submit`);
    const pending=readHeadlessPlanReviewAgentResult(await call("aisb_request_build_plan_approval",{...scope,steps,fingerprint:preview.fingerprint}),preview.fingerprint,1);
    assert.ok(pending.ok&&pending.value.status==="pending");return {fingerprint:preview.fingerprint,revision:pending.value.revision};
  };
  const refuse=async(target:HeadlessPlanStepTarget,family:"import"|"generation",afterWithdrawal:boolean,prompt?:string)=>{
    stage(afterWithdrawal?`withdrawal-${family}-confirmation`:`${family}-refusal`);
    const state=async()=>{const result=readHeadlessPlanReviewAgentResult(await call("aisb_build_plan_approval_status",{...scope,fingerprint:target.fingerprint}),target.fingerprint,1);
      assert.ok(result.ok);return result.value;};
    const before=afterWithdrawal?await observeAssetState(async()=>{
      const current=await state();
      assert.ok(current.mode===(family==="generation"?"whole-plan":"each-change")&&current.approvedSteps===1);
      // Clicking Withdraw starts an asynchronous save. Probe the old approval
      // only once the host confirms the exact saved revocation successor.
      if(current.status==="approved"&&current.revision===target.approvalRevision)return undefined;
      assert.ok(current.status==="revoked"&&current.revision===target.approvalRevision+1);
      return current;
    }):await state();
    if(!afterWithdrawal)assert.ok(before.status==="pending"&&before.revision===target.approvalRevision);
    if(afterWithdrawal)stage(`withdrawal-${family}-refusal`);
    await ui.refuseStep({version:HEADLESS_CONTRACT_VERSION,operation:"plan.run-step",input:target,...(prompt?{transient:{prompt}}:{})});
    if(afterWithdrawal)stage(`withdrawal-${family}-unchanged`);
    assert.deepEqual(await state(),before,"A refusal must preserve the exact original saved approval state.");
  };
  const approve=async(fingerprint:string,mode:"whole-plan"|"each-change")=>{
    await ui.approve(fingerprint,mode);
    const state=await observeAssetState(async()=>{
      const result=readHeadlessPlanReviewAgentResult(await call("aisb_build_plan_approval_status",{...scope,fingerprint}),fingerprint,1);
      assert.ok(result.ok);return result.value.status==="approved"?result:undefined;
    });
    assert.ok(state.ok&&state.value.approvedSteps===1&&state.value.mode===mode);return {...scope,fingerprint,approvalRevision:state.value.revision,step:1};
  };
  const generationPlan=await propose("generation",generation);
  await refuse({...scope,fingerprint:generationPlan.fingerprint,approvalRevision:generationPlan.revision,step:1},"generation",false,IMAGE_WORKFLOW_PROMPT);
  evidence.unapproved_generation_refused=true;
  stage("generation-approval");const generationTarget=await approve(generationPlan.fingerprint,"whole-plan");
  // A lost or invalid response never authorizes another mutation. The existing
  // original acceptance lookup is diagnostic only, in this same live fixture.
  const diagnoseStart=async(origin:"call"|"fault"|"reply")=>{
    let witness:ImageStartWitness="unconfirmed";stage("generation-start-task-lookup");
    try{
      const mapped=await imageRead({version:HEADLESS_CONTRACT_VERSION,operation:"models.image-plan",input:{...scope,fingerprint:generationPlan.fingerprint,step:1}},
        {kind:"image-plan",fingerprint:generationPlan.fingerprint,step:1});
      if(mapped.operation==="models.image-plan"){
        witness="accepted-status-unavailable";
        try{
          const status=await imageRead({version:HEADLESS_CONTRACT_VERSION,operation:"models.image-task",input:{...scope,taskId:mapped.value.taskId}},
            {kind:"image-task",taskId:mapped.value.taskId});
          if(status.operation==="models.image-task")witness=`accepted-${status.value.status}`;
        }catch{/* Keep accepted metadata distinct from an unavailable status. */}
      }
    }catch{/* Missing or unreadable mapping is not proof of no effect. */}
    stage(`generation-start-${origin}-${witness}`);
  };
  stage("generation-start");let startReply:unknown;
  try{startReply=await call("aisb_run_approved_build_step",{...generationTarget,imagePrompt:{prompt:IMAGE_WORKFLOW_PROMPT}});}
  catch(error){await diagnoseStart("call");throw error;}
  stage("generation-start-reply");let safeReply:unknown;
  try{safeReply=captureOriginalModelData(startReply,()=>new AssetWorkflowDiagnosticError("headless.unavailable"));}
  catch{await diagnoseStart("reply");throw new AssetWorkflowDiagnosticError("headless.unavailable");}
  const started=readHeadlessPlanStepResult(safeReply,generationTarget,capabilities);
  if(!started.ok){
    let origin:"fault"|"reply"="reply";
    try{const fault=readStrictPassiveRecord(safeReply,["ok","code"]);
      if(Object.keys(fault).length===2&&fault.ok===false&&fault.code===started.code)origin="fault";
    }catch{/* Only the closed, canonically decoded fault variant is upstream. */}
    await diagnoseStart(origin);throw new AssetWorkflowDiagnosticError(started.code);
  }
  if(!("operation"in started.value&&started.value.operation==="models.generate-image"&&started.value.kind==="started")){
    await diagnoseStart("reply");throw new AssetWorkflowDiagnosticError("headless.unavailable");
  }
  const taskId=started.value.reference.taskId;
  assert.ok(isHeadlessHostIncarnationId(taskId));evidence.approved_original_task=true;await ui.close();
  stage("progress");let observations=0,reportedProgressMiss=false;
  await(options.observeTerminal??observeImageTerminal)(async()=>{
    const {reply,result:status}=await decodeImageRead({version:HEADLESS_CONTRACT_VERSION,operation:"models.image-task",input:{...scope,taskId}}, {kind:"image-task",taskId});
    if(!status.ok){
      if(status.code==="headless.unavailable"){
        let exact=false;
        try{const fields=readStrictPassiveRecord(reply,["ok","code"]);exact=Object.keys(fields).length===2&&fields.ok===false&&fields.code==="headless.unavailable";}catch{/* Invalid replies remain failures. */}
        if(exact){if(!reportedProgressMiss)stage("progress-read-unavailable");reportedProgressMiss=true;return undefined;}
        stage("progress-invalid-reply");
      }
      throw new AssetWorkflowDiagnosticError(status.code);
    }
    assert.ok(status.operation==="models.image-task");observations++;return status.value.status;
  });assert.ok(observations>0);evidence.original_task_observed=true;
  stage("outputs");const reviewed=await imageRead({version:HEADLESS_CONTRACT_VERSION,operation:"models.review-images",input:{...scope,taskId}},{kind:"image-outputs",taskId});
  assert.ok(reviewed.operation==="models.review-images"&&reviewed.value.importApprovalRequired===true&&reviewed.value.images.length===1);
  const images=reviewed.value.images;assert.equal(images[0].width,256);assert.equal(images[0].height,256);evidence.exact_output_reviewed=true;
  // Active progress uses the original ACK task ID. Plan metadata is deliberately
  // unavailable through a held parent; the original owner must settle first.
  stage("generation-task-lineage");const mapped=await imageRead({version:HEADLESS_CONTRACT_VERSION,operation:"models.image-plan",input:{...scope,fingerprint:generationPlan.fingerprint,step:1}},
    {kind:"image-plan",fingerprint:generationPlan.fingerprint,step:1});
  assert.ok(mapped.operation==="models.image-plan");assert.equal(mapped.value.taskId,taskId);evidence.original_plan_task_lineage=true;
  const importPlan=await propose("import",{operation:"models.import-images",idempotencyKey:randomUUID(),name:"Saved qualification image",
    taskId,reviewDigest:reviewed.value.reviewDigest,images});
  await refuse({...scope,fingerprint:importPlan.fingerprint,approvalRevision:importPlan.revision,step:1},"import",false);evidence.unapproved_import_refused=true;
  stage("import-approval");const importTarget=await approve(importPlan.fingerprint,"each-change");
  stage("import");const imported=readHeadlessPlanStepResult(await call("aisb_run_approved_build_step",importTarget),importTarget,capabilities);
  if(!imported.ok)throw new AssetWorkflowDiagnosticError(imported.code);
  assert.ok("operation"in imported.value&&imported.value.operation==="models.import-images"&&imported.value.kind==="committed");const reference=imported.value.reference;
  assert.equal(reference.taskId,taskId);assert.equal(reference.reviewDigest,reviewed.value.reviewDigest);assert.equal(reference.images.length,1);
  const replay=readHeadlessPlanStepResult(await call("aisb_run_approved_build_step",importTarget),importTarget,capabilities);
  assert.ok(replay.ok&&replay.value.kind==="replayed");assert.deepEqual(replay.value.reference,reference);evidence.exact_import_replayed_without_duplicate=true;
  await ui.close();stage("saved-image");await ui.showImported(reference,images);evidence.real_saved_image_visible=true;
  stage("withdrawal");await ui.withdraw(importPlan.fingerprint);
  await refuse(importTarget,"import",true);
  await ui.close();await ui.withdraw(generationPlan.fingerprint);
  await refuse(generationTarget,"generation",true,IMAGE_WORKFLOW_PROMPT);
  await ui.close();
  stage("withdrawal");
  // Plan withdrawal stops new mutations. It does not withdraw the client's
  // current Model read permission or retire an already accepted task.
  const retained=await imageRead({version:HEADLESS_CONTRACT_VERSION,operation:"models.image-task",input:{...scope,taskId}},{kind:"image-task",taskId});
  assert.ok(retained.operation==="models.image-task"&&retained.value.status==="succeeded");evidence.accepted_task_read_survives_plan_withdrawal=true;
  const retainedPlan=await imageRead({version:HEADLESS_CONTRACT_VERSION,operation:"models.image-plan",input:{...scope,fingerprint:generationPlan.fingerprint,step:1}},
    {kind:"image-plan",fingerprint:generationPlan.fingerprint,step:1});
  assert.ok(retainedPlan.operation==="models.image-plan"&&retainedPlan.value.taskId===taskId);
  await ui.showImported(reference,images);
  await ui.withdrawReadAccess();
  for(const kind of ["image-task","image-outputs"]as const)assertAssetDenied(await call("aisb_model_workflow",{...scope,selection:{kind,taskId}}),["headless.forbidden","headless.stale","headless.unavailable"]);
  evidence.withdrawn_mutations_and_revoked_reads_refused=true;
  assert.ok(Object.values(evidence).every(value=>value===true));stage("complete");return {taskId,reference,images,evidence};
}
