import assert from "node:assert/strict";
import test from "node:test";
import {HEADLESS_CONTRACT_VERSION} from "../headless-protocol";
import {HEADLESS_SYSTEM_RELEASE_SCOPES, readHeadlessSystemReleasePreparationRequest, readHeadlessPreparedSystemRelease,
  readHeadlessSystemReleaseComparisonRequest, readHeadlessComparedSystemReleases,
  type HeadlessSystemReleasePreparationRequest, type HeadlessSystemReleaseComparisonRequest, type HeadlessSystemReleaseScope} from "../headless-system-release-preparation";
const sha=(c:string)=>`sha256:${c.repeat(64)}`;
const request={version:HEADLESS_CONTRACT_VERSION,operation:"systems.prepare-release",input:{
  hostIncarnationId:"0965e01d-1aa7-4e08-a445-c750971fd4da",workspaceId:"workspace.example",systemId:"system.example",revisionId:"revision.example",
  buildId:"build.example",buildRevision:3,lockDigest:sha("1"),idempotencyKey:"bf422240-2f1d-48aa-8af1-5a9f85e16a8c"}} as HeadlessSystemReleasePreparationRequest;
function valid() {return {workspaceId:request.input.workspaceId,effects:"none",approval:"required",artifactIntegrity:"not-checked",executionReadiness:"not-checked",
  destination:{kind:"workspace-release",workspaceId:request.input.workspaceId},compatibility:{deploymentProfiles:["local-desktop"],hostApiVersion:"1.0.0"},
  requiredScopes:HEADLESS_SYSTEM_RELEASE_SCOPES.filter(s=>s!=="model:read") as HeadlessSystemReleaseScope[],summary:{outputCount:2,evidenceCount:1,resourceCount:0,assurance:"repeatable"},recordedTest:null as unknown,
  proposal:{sourceFingerprint:sha("a"),request:{version:request.version,operation:"systems.approve-release",input:{...request.input,
    releaseId:`system-release:${"2".repeat(64)}`,releaseDigest:sha("2"),artifactSetDigest:sha("3"),preparationDigest:"a".repeat(64),resources:[] as unknown[]}}}};}
test("closed no-effects preparation binds exact saved identities and forbids authority overrides",()=>{
  assert.deepEqual(readHeadlessSystemReleasePreparationRequest(request,request.input.hostIncarnationId),{ok:true,request});
  assert.deepEqual(readHeadlessPreparedSystemRelease(valid(),request),valid());
  for(const patch of [{actorId:"owner"},{destination:"https://example.invalid"},{buildRevision:0},{buildId:"../private"},{lockDigest:"wrong"},
    {testTaskId:undefined},{testTaskId:"not-a-task"},{hostIncarnationId:"db686842-780c-4e42-8618-52d6a4f08436"}])
    assert.equal(readHeadlessSystemReleasePreparationRequest({...request,input:{...request.input,...patch}},request.input.hostIncarnationId).ok,false);
  assert.equal(readHeadlessSystemReleasePreparationRequest({...request,version:"foreign"},request.input.hostIncarnationId).ok,false);
});
test("release proposals cannot change source, destination, content address, scopes or readiness",()=>{
  for(const field of ["hostIncarnationId","workspaceId","systemId","revisionId","buildId","buildRevision","lockDigest","idempotencyKey","releaseId","releaseDigest","artifactSetDigest","preparationDigest"]){
    const value=valid();Object.assign(value.proposal.request.input,{[field]:field==="buildRevision"?4:"foreign"});
    assert.throws(()=>readHeadlessPreparedSystemRelease(value,request),field);
  }
  for(const patch of [{approval:"granted"},{effects:"publication"},{artifactIntegrity:"verified"},{executionReadiness:"ready"},
    {destination:{kind:"workspace-release",workspaceId:"workspace.foreign"}},{destination:{kind:"external",workspaceId:request.input.workspaceId}},
    {requiredScopes:["asset:read"]},{summary:{...valid().summary,resourceCount:1}},{compatibility:{deploymentProfiles:["local-desktop","local-desktop"],hostApiVersion:"1.0.0"}},
    {compatibility:{deploymentProfiles:["local-desktop"],hostApiVersion:"../private"}},{private:"PRIVATE"}])
    assert.throws(()=>readHeadlessPreparedSystemRelease({...valid(),...patch},request));
});
test("resource metadata requires exact model permissions, uniqueness and bounded complete replies",()=>{
  const value=valid();value.proposal.request.input.resources=[{kind:"model-record",instanceId:"node.model",modelRecordId:"model.recorded"}];value.summary.resourceCount=1;
  assert.throws(()=>readHeadlessPreparedSystemRelease(value,request));
  value.requiredScopes=[...HEADLESS_SYSTEM_RELEASE_SCOPES];assert.equal(readHeadlessPreparedSystemRelease(value,request).summary.resourceCount,1);
  value.proposal.request.input.resources.push({...value.proposal.request.input.resources[0] as object,modelRecordId:"model.other"});value.summary.resourceCount=2;
  assert.throws(()=>readHeadlessPreparedSystemRelease(value,request));
  const many=valid();many.proposal.request.input.resources=Array.from({length:65},(_,n)=>({kind:"asset-reference",instanceId:`node.${n}`,reference:{kind:"resource",id:"resource.recorded"}}));
  many.summary.resourceCount=65;assert.throws(()=>readHeadlessPreparedSystemRelease(many,request));
  const wide=valid();wide.proposal.request.input.resources=Array.from({length:64},(_,n)=>({kind:"asset-reference",instanceId:`node.${"n".repeat(140)}${n}`,reference:{kind:"resource",id:`resource.${"x".repeat(140)}${n}`}}));
  wide.summary.resourceCount=64;assert.throws(()=>readHeadlessPreparedSystemRelease(wide,request));
});
test("optional original passed-test metadata is explicit and never a byte-verification claim",()=>{
  const taskId="7aa18c05-8821-40b0-8136-41ba8c8d2aef",selected={...request,input:{...request.input,testTaskId:taskId}},value=valid();
  Object.assign(value.proposal.request.input,{testTaskId:taskId});
  assert.throws(()=>readHeadlessPreparedSystemRelease(value,selected));
  value.recordedTest={taskId,profileId:"trusted-reference-data-v1",manifestDigest:sha("4"),evidenceDigest:sha("5"),passed:6,notApplicable:2,integrity:"not-checked"};
  assert.equal(readHeadlessPreparedSystemRelease(value,selected).recordedTest?.passed,6);
  assert.throws(()=>readHeadlessPreparedSystemRelease(value,request));
  for(const patch of [{taskId:request.input.idempotencyKey},{profileId:"model-quality"},{passed:5},{notApplicable:3},{integrity:"verified"},{evidenceDigest:"wrong"}])
    assert.throws(()=>readHeadlessPreparedSystemRelease({...value,recordedTest:{...value.recordedTest as object,...patch}},selected));
});
const compareRequest={version:request.version,operation:"systems.compare-releases",input:{hostIncarnationId:request.input.hostIncarnationId,
  workspaceId:request.input.workspaceId,leftReleaseId:"release.left",rightReleaseId:"release.right"}} as HeadlessSystemReleaseComparisonRequest;
function comparison(){return {workspaceId:request.input.workspaceId,effects:"none",artifactIntegrity:"not-checked",
  left:{releaseId:"release.left",systemId:request.input.systemId,revisionId:request.input.revisionId,lockDigest:sha("1"),releaseDigest:sha("2")},
  right:{releaseId:"release.right",systemId:request.input.systemId,revisionId:"revision.new",lockDigest:sha("3"),releaseDigest:sha("4")},
  comparison:{sameInputs:false,sameArtifacts:false,changedImplementationInstanceIds:["node.changed"],addedArtifactDigests:[sha("5")],removedArtifactDigests:[sha("6")]}};}
test("original comparison metadata correlates both releases, booleans and finite differences",()=>{
  assert.deepEqual(readHeadlessSystemReleaseComparisonRequest(compareRequest,request.input.hostIncarnationId),{ok:true,request:compareRequest});
  assert.deepEqual(readHeadlessComparedSystemReleases(comparison(),compareRequest),comparison());
  for(const patch of [{sameInputs:true},{sameArtifacts:true},{changedImplementationInstanceIds:["../private"]},
    {addedArtifactDigests:[sha("5"),sha("5")]},{removedArtifactDigests:[sha("5")]},{private:"PRIVATE"}])
    assert.throws(()=>readHeadlessComparedSystemReleases({...comparison(),comparison:{...comparison().comparison,...patch}},compareRequest));
  assert.throws(()=>readHeadlessComparedSystemReleases({...comparison(),left:{...comparison().left,releaseId:"release.foreign"}},compareRequest));
  const same={...compareRequest,input:{...compareRequest.input,rightReleaseId:compareRequest.input.leftReleaseId}};
  assert.throws(()=>readHeadlessComparedSystemReleases({...comparison(),right:{...comparison().right,releaseId:"release.left"}},same));
});
test("request and reply getters are rejected without evaluation",()=>{
  let invoked=0;const get=()=>{invoked++;throw Error("PRIVATE");};
  const active=Object.defineProperty({...request},"input",{enumerable:true,get});
  assert.equal(readHeadlessSystemReleasePreparationRequest(active,request.input.hostIncarnationId).ok,false);
  assert.throws(()=>readHeadlessPreparedSystemRelease(valid(),active));
  assert.throws(()=>readHeadlessPreparedSystemRelease(Object.defineProperty(valid(),"proposal",{enumerable:true,get}),request));
  const compared=Object.defineProperty({...compareRequest},"input",{enumerable:true,get});
  assert.throws(()=>readHeadlessComparedSystemReleases(comparison(),compared));assert.equal(invoked,0);
});
test("comparison keeps original Asset instance IDs at the 200-character boundary and with internal spaces",()=>{
  const ids=[`node ${"x".repeat(195)}`,"node with internal spaces","node.标签"],value=comparison();
  value.comparison.changedImplementationInstanceIds=ids;
  assert.deepEqual(readHeadlessComparedSystemReleases(value,compareRequest).comparison.changedImplementationInstanceIds,ids);
  for(const id of [`node.${"x".repeat(196)}`,"../private","C:/private/value","https://example.invalid/item","hf_abcdefghijklmnopqrstuv"])
    assert.throws(()=>readHeadlessComparedSystemReleases({...value,comparison:{...value.comparison,changedImplementationInstanceIds:[id]}},compareRequest));
});
