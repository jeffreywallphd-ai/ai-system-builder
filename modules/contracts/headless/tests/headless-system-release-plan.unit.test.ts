import test from "node:test";
import assert from "node:assert/strict";
import {HEADLESS_CONTRACT_VERSION} from "../headless-protocol";
import {HEADLESS_SYSTEM_RELEASE_SCOPES} from "../headless-system-release-preparation";
import {headlessOriginalSystemReleaseDraft, headlessPreparedSystemReleaseForPlan, readHeadlessSystemReleasePlanRequest,
  projectHeadlessSystemReleasePlanStep, type HeadlessSystemReleasePlanRequest} from "../headless-system-release-plan";
import {parseHeadlessBuildPlanProposal, serializeHeadlessMutationInput} from "../headless-system-management";
const sha=(c:string)=>`sha256:${c.repeat(64)}`;
function request(){return {version:HEADLESS_CONTRACT_VERSION,operation:"systems.approve-release",input:{
  hostIncarnationId:"0965e01d-1aa7-4e08-a445-c750971fd4da",workspaceId:"workspace.release-plan",systemId:"system.release-plan",revisionId:"revision.release-plan",
  buildId:"build.release-plan",buildRevision:3,lockDigest:sha("1"),idempotencyKey:"bf422240-2f1d-48aa-8af1-5a9f85e16a8c",
  releaseId:`system-release:${"2".repeat(64)}`,releaseDigest:sha("2"),artifactSetDigest:sha("3"),preparationDigest:"a".repeat(64),resources:[],
  destination:{kind:"workspace-release",workspaceId:"workspace.release-plan"},compatibility:{deploymentProfiles:["local-desktop"],hostApiVersion:"1.0.0"},
  requiredScopes:HEADLESS_SYSTEM_RELEASE_SCOPES.filter(scope=>scope!=="model:read"),summary:{outputCount:2,evidenceCount:1,resourceCount:0,assurance:"repeatable"},recordedTest:null}} as unknown as HeadlessSystemReleasePlanRequest;}
function proposal(value=request()){
  const {hostIncarnationId,workspaceId,...input}=value.input;
  return {hostIncarnationId,workspaceId,steps:[{operation:value.operation,...input}]};
}
test("release plan keeps exact descriptive approval data and original detached draft",()=>{
  const original=request(),parsed=readHeadlessSystemReleasePlanRequest(original,original.input.hostIncarnationId);assert.ok(parsed.ok);assert.deepEqual(parsed.request,original);
  const prepared=headlessPreparedSystemReleaseForPlan(parsed.request);assert.equal(prepared.approval,"required");assert.equal(prepared.artifactIntegrity,"not-checked");
  assert.deepEqual(prepared.proposal.request,headlessOriginalSystemReleaseDraft(parsed.request));
  assert.equal("destination" in prepared.proposal.request.input,false);
  const step=projectHeadlessSystemReleasePlanStep(original);assert.equal(step.effect,"workspace-system-release");assert.equal(step.modelCalls,0);assert.equal(step.externalProviderCalls,0);
  assert.equal("hostIncarnationId" in step.input,false);assert.equal("workspaceId" in step.input,false);
  assert.doesNotMatch(serializeHeadlessMutationInput(original),new RegExp(original.input.idempotencyKey));
  for(const patch of [{approval:"granted"},{destination:{kind:"external",workspaceId:original.input.workspaceId}},
    {requiredScopes:["asset:read"]},{summary:{...original.input.summary,resourceCount:1}},{releaseDigest:sha("9")}])
    assert.equal(readHeadlessSystemReleasePlanRequest({...original,input:{...original.input,...patch}},original.input.hostIncarnationId).ok,false);
});
test("only the exact private release opt-in emits the v22 publication preview",()=>{
  const original=request(),raw=proposal(original),host=original.input.hostIncarnationId;
  for(const options of [undefined,{allowLocalFileSave:false},{allowLocalFileSave:false,allowSystemBuilds:true,allowSystemTests:true,allowAssetDraftTransitions:true}])
    assert.equal(options?parseHeadlessBuildPlanProposal(raw,host,options).ok:parseHeadlessBuildPlanProposal(raw,host).ok,false);
  const parsed=parseHeadlessBuildPlanProposal(raw,host,{allowLocalFileSave:false,allowSystemReleases:true});assert.ok(parsed.ok);
  assert.equal(parsed.preview.version,"aisb-build-plan-preview-v22");assert.equal(parsed.requests.length,1);
  assert.deepEqual(parsed.preview.steps,[projectHeadlessSystemReleasePlanStep(original)]);
});
test("publication cannot borrow a routine mixed plan or approve multiple releases together",()=>{
  const original=request(),raw=proposal(original),host=original.input.hostIncarnationId;
  const create={operation:"systems.create",idempotencyKey:"7aa18c05-8821-40b0-8136-41ba8c8d2aef",name:"Example",templateId:"reference.secured-data-review@1.0.0"};
  const legacy={...raw,steps:[create]};assert.ok(parseHeadlessBuildPlanProposal(legacy,host).ok);
  for(const steps of [[...raw.steps,create],[create,...raw.steps],[...raw.steps,{...raw.steps[0],idempotencyKey:create.idempotencyKey}]])
    assert.equal(parseHeadlessBuildPlanProposal({...raw,steps},host,{allowLocalFileSave:false,allowSystemReleases:true}).ok,false);
});
