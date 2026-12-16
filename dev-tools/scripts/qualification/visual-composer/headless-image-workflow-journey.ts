/** Shared real-host journey. Synthetic peers verify this definition only;
 * actual app/engine/native evidence is collected by the owning host entry. */
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {setTimeout as pause} from "node:timers/promises";
import {HEADLESS_CONTRACT_VERSION,readHeadlessModelRecord,readHeadlessImageActionResult,readHeadlessPlanReviewAgentResult,
  readHeadlessPlanStepResult,isHeadlessHostIncarnationId,type HeadlessImageReadRequest,type HeadlessImportedImageReference,
  type HeadlessImageImportSelection} from "../../../../modules/contracts/headless";
import {createWorkspaceId} from "../../../../modules/contracts/workspace";
import {assetValue,AssetWorkflowDiagnosticError,assertAssetDenied,observeAssetState,type AssetToolCall} from "./headless-asset-workflow-journey";

export const IMAGE_WORKFLOW_SETTINGS=Object.freeze({width:256,height:256,steps:2,cfg:1,seed:17,numImages:1,sampler:"euler",scheduler:"normal",denoise:1});
export const IMAGE_WORKFLOW_PROMPT="A blue square on a plain white background.";
const hash=(text:string)=>"sha256:"+createHash("sha256").update(text).digest("hex");
const capabilities=Object.freeze({allowLocalFileSave:false,allowModelImageGeneration:true,allowModelImageImport:true});
export interface ImageWorkflowUi {
  approve(fingerprint:string,mode:"whole-plan"|"each-change"):Promise<void>;
  withdraw(fingerprint:string):Promise<void>;
  close():Promise<void>;
  withdrawReadAccess():Promise<void>;
  showModel(modelRecordId:string):Promise<void>;
  showImported(reference:HeadlessImportedImageReference,images:readonly HeadlessImageImportSelection[]):Promise<void>;
}
export interface ImageWorkflowInputs {workspaceId:string;modelRecordId:string;fileName:string;byteLength:number;sha256:string;}
export type ImageWorkflowStage="model"|"checkpoint"|"bounds-refusal"|"generation-proposal"|"generation-approval"|"generation-start"|
  "progress"|"outputs"|"import-proposal"|"import-approval"|"import"|"saved-image"|"withdrawal"|"complete";

/** Finite observation, no task retry. Clock/sleep substitutions are trusted
 * unit peers only and cannot be selected by a declaration or UI request. */
export async function observeImageTerminal(read:()=>Promise<string>,clock=()=>performance.now(),sleep=(ms:number)=>pause(ms)){
  const end=clock()+120_000;
  for(let observations=0;observations<481;observations++){
    const status=await read();
    if(status==="succeeded")return;
    assert.ok(["queued","running"].includes(status),"The original image task did not succeed.");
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
  const imageRead=async(request:HeadlessImageReadRequest,selection:Record<string,unknown>)=>{
    const result=readHeadlessImageActionResult(await call("aisb_model_workflow",{...scope,selection}),request);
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
  const propose=async(proposal:Record<string,unknown>)=>{
    const steps=[proposal],preview=assetValue(await call("aisb_preview_build_plan",{...scope,steps}));
    assert.ok(typeof preview.fingerprint==="string"&&/^[a-f0-9]{64}$/.test(preview.fingerprint));
    const pending=readHeadlessPlanReviewAgentResult(await call("aisb_request_build_plan_approval",{...scope,steps,fingerprint:preview.fingerprint}),preview.fingerprint,1);
    assert.ok(pending.ok&&pending.value.status==="pending");return {fingerprint:preview.fingerprint,revision:pending.value.revision};
  };
  const approve=async(fingerprint:string,mode:"whole-plan"|"each-change")=>{
    await ui.approve(fingerprint,mode);
    const state=await observeAssetState(async()=>{
      const result=readHeadlessPlanReviewAgentResult(await call("aisb_build_plan_approval_status",{...scope,fingerprint}),fingerprint,1);
      assert.ok(result.ok);return result.value.status==="approved"?result:undefined;
    });
    assert.ok(state.ok&&state.value.approvedSteps===1);return {...scope,fingerprint,approvalRevision:state.value.revision,step:1};
  };
  stage("generation-proposal");const generationPlan=await propose(generation);
  assertAssetDenied(await call("aisb_run_approved_build_step",{...scope,fingerprint:generationPlan.fingerprint,approvalRevision:generationPlan.revision,step:1,
    imagePrompt:{prompt:IMAGE_WORKFLOW_PROMPT}}),["headless.forbidden","headless.operation-unconfirmed"]);evidence.unapproved_generation_refused=true;
  stage("generation-approval");const generationTarget=await approve(generationPlan.fingerprint,"whole-plan");
  stage("generation-start");const started=readHeadlessPlanStepResult(await call("aisb_run_approved_build_step",{...generationTarget,imagePrompt:{prompt:IMAGE_WORKFLOW_PROMPT}}),generationTarget,capabilities);
  if(!started.ok)throw new AssetWorkflowDiagnosticError(started.code);
  assert.ok("operation"in started.value&&started.value.operation==="models.generate-image"&&started.value.kind==="started");const taskId=started.value.reference.taskId;
  assert.ok(isHeadlessHostIncarnationId(taskId));evidence.approved_original_task=true;await ui.close();
  const mapped=await imageRead({version:HEADLESS_CONTRACT_VERSION,operation:"models.image-plan",input:{...scope,fingerprint:generationPlan.fingerprint,step:1}},
    {kind:"image-plan",fingerprint:generationPlan.fingerprint,step:1});
  assert.ok(mapped.operation==="models.image-plan");assert.equal(mapped.value.taskId,taskId);evidence.original_plan_task_lineage=true;
  stage("progress");let observations=0;
  await(options.observeTerminal??observeImageTerminal)(async()=>{
    const status=await imageRead({version:HEADLESS_CONTRACT_VERSION,operation:"models.image-task",input:{...scope,taskId}}, {kind:"image-task",taskId});
    assert.ok(status.operation==="models.image-task");observations++;return status.value.status;
  });assert.ok(observations>0);evidence.original_task_observed=true;
  stage("outputs");const reviewed=await imageRead({version:HEADLESS_CONTRACT_VERSION,operation:"models.review-images",input:{...scope,taskId}},{kind:"image-outputs",taskId});
  assert.ok(reviewed.operation==="models.review-images"&&reviewed.value.importApprovalRequired===true&&reviewed.value.images.length===1);
  const images=reviewed.value.images;assert.equal(images[0].width,256);assert.equal(images[0].height,256);evidence.exact_output_reviewed=true;
  stage("import-proposal");const importPlan=await propose({operation:"models.import-images",idempotencyKey:randomUUID(),name:"Saved qualification image",
    taskId,reviewDigest:reviewed.value.reviewDigest,images});
  assertAssetDenied(await call("aisb_run_approved_build_step",{...scope,fingerprint:importPlan.fingerprint,approvalRevision:importPlan.revision,step:1}),
    ["headless.forbidden","headless.operation-unconfirmed"]);evidence.unapproved_import_refused=true;
  stage("import-approval");const importTarget=await approve(importPlan.fingerprint,"each-change");
  stage("import");const imported=readHeadlessPlanStepResult(await call("aisb_run_approved_build_step",importTarget),importTarget,capabilities);
  if(!imported.ok)throw new AssetWorkflowDiagnosticError(imported.code);
  assert.ok("operation"in imported.value&&imported.value.operation==="models.import-images"&&imported.value.kind==="committed");const reference=imported.value.reference;
  assert.equal(reference.taskId,taskId);assert.equal(reference.reviewDigest,reviewed.value.reviewDigest);assert.equal(reference.images.length,1);
  const replay=readHeadlessPlanStepResult(await call("aisb_run_approved_build_step",importTarget),importTarget,capabilities);
  assert.ok(replay.ok&&replay.value.kind==="replayed");assert.deepEqual(replay.value.reference,reference);evidence.exact_import_replayed_without_duplicate=true;
  await ui.close();stage("saved-image");await ui.showImported(reference,images);evidence.real_saved_image_visible=true;
  stage("withdrawal");await ui.withdraw(importPlan.fingerprint);
  assertAssetDenied(await call("aisb_run_approved_build_step",importTarget),["headless.forbidden","headless.operation-unconfirmed"]);
  await ui.close();await ui.withdraw(generationPlan.fingerprint);
  assertAssetDenied(await call("aisb_run_approved_build_step",{...generationTarget,imagePrompt:{prompt:IMAGE_WORKFLOW_PROMPT}}),["headless.forbidden","headless.operation-unconfirmed"]);
  await ui.close();
  // Plan withdrawal stops new mutations. It does not withdraw the client's
  // current Model read permission or retire an already accepted task.
  const retained=await imageRead({version:HEADLESS_CONTRACT_VERSION,operation:"models.image-task",input:{...scope,taskId}},{kind:"image-task",taskId});
  assert.ok(retained.operation==="models.image-task"&&retained.value.status==="succeeded");evidence.accepted_task_read_survives_plan_withdrawal=true;
  await ui.withdrawReadAccess();
  for(const kind of ["image-task","image-outputs"]as const)assertAssetDenied(await call("aisb_model_workflow",{...scope,selection:{kind,taskId}}),["headless.forbidden","headless.stale","headless.unavailable"]);
  evidence.withdrawn_mutations_and_revoked_reads_refused=true;
  assert.ok(Object.values(evidence).every(value=>value===true));stage("complete");return {taskId,reference,images,evidence};
}
