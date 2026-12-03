import assert from "node:assert/strict";
import test from "node:test";
import {readHeadlessSystemReleaseReference,readHeadlessPlanStepResult} from "../index";
const sha=(c:string)=>`sha256:${c.repeat(64)}`;
function reference(){return {workspaceId:"workspace.release",systemId:"system.release",revisionId:"revision.release",buildId:"build.release",
  releaseId:`system-release:${"a".repeat(64)}`,releaseDigest:sha("a"),lockDigest:sha("b")};}
const target={hostIncarnationId:"0965e01d-1aa7-4e08-a445-c750971fd4da",workspaceId:"workspace.release",fingerprint:"c".repeat(64),approvalRevision:2,step:1} as never;
test("release receipt references are closed and preserve exact original identity",()=>{
  const value=reference();assert.deepEqual(readHeadlessSystemReleaseReference(value),value);
  for(const patch of [{extra:true},{releaseId:"release.arbitrary"},{releaseDigest:sha("c")},{lockDigest:"SHA256:"+"b".repeat(64)},
    {systemId:"https://example.test/private"},{buildId:"../private"},{revisionId:"credential=secret"}])assert.throws(()=>readHeadlessSystemReleaseReference({...value,...patch}));
  let observed=0;const active=Object.defineProperty({...value},"systemId",{enumerable:true,get(){observed++;throw Error("PRIVATE");}});
  assert.throws(()=>readHeadlessSystemReleaseReference(active));assert.equal(observed,0);
});
test("only separate release support accepts an exact correlated committed or replayed publication",()=>{
  const reply={ok:true,value:{kind:"committed",operation:"systems.approve-release",reference:reference(),fingerprint:"c".repeat(64),approvalRevision:2,step:1,expiresAt:10000}};
  for(const options of [undefined,{allowLocalFileSave:false,allowSystemBuilds:true,allowSystemTests:true,allowAssetDraftTransitions:true}])
    assert.equal(readHeadlessPlanStepResult(reply,target,options).ok,false);
  const caps={allowLocalFileSave:false,allowSystemReleases:true};
  for(const kind of ["committed","replayed"])assert.ok(readHeadlessPlanStepResult({...reply,value:{...reply.value,kind}},target,caps).ok);
  for(const patch of [{kind:"started"},{step:2},{approvalRevision:1},{fingerprint:"d".repeat(64)},{expiresAt:0},
    {reference:{...reference(),workspaceId:"workspace.foreign"}},{reference:{...reference(),artifactContents:"PRIVATE"}}])
    assert.equal(readHeadlessPlanStepResult({...reply,value:{...reply.value,...patch}},target,caps).ok,false);
});
