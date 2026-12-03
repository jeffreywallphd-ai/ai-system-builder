import {test} from "node:test";
import assert from "node:assert/strict";
import {createWorkspaceId, type WorkspaceId} from "../../../../contracts/workspace";
import {normalizeSystemBuilderSystemId, normalizeSystemBuilderRevisionId} from "../../../../contracts/system-builder";
import {normalizeSystemBuildId, normalizeSystemBuildArtifactId, normalizeSystemBuildDigest,
  normalizeSystemReleaseId, type SystemBuildRecord, type SystemBuildArtifactDescriptor} from "../../../../contracts/system-build";
import type {SystemBuildRepositoryPort, SystemBuildArtifactPort} from "../../../ports/system-build";
import {createSha256SystemBuildHasher} from "../../../../adapters/storage/system-build";
import {PrepareSystemReleaseUseCase, ApproveSystemReleaseUseCase} from "../system-build-use-cases";

const workspaceId=createWorkspaceId("workspace-release-review");
const buildId=normalizeSystemBuildId("build.release-review");
const systemId=normalizeSystemBuilderSystemId("system.release-review");
const systemRevisionId=normalizeSystemBuilderRevisionId("system-revision.release-review.1");
const sha=(value:string)=>normalizeSystemBuildDigest(`sha256:${value.repeat(64)}`);
const hasher=createSha256SystemBuildHasher();
function build():SystemBuildRecord {
  return {buildId,targetWorkspaceId:workspaceId,systemId,systemRevisionId,status:"succeeded",revision:3,
    lock:{schemaVersion:"1.0",systemId,systemRevisionId,systemRevisionDigest:sha("1"),deploymentProfile:"local-desktop",
      hostApiVersion:"1.0.0",runtimeAbiVersion:"1.0.0",toolchainProfile:"test-only",policyCompilerVersion:"1.0.0",
      workflowCompilerVersion:"1.0.0",schemaCompilerVersion:"1.0.0",resolvedImplementations:[]},
    lockDigest:sha("2"),outputArtifacts:[{artifactId:normalizeSystemBuildArtifactId("artifact.manifest"),kind:"manifest",
      digest:sha("3"),mediaType:"application/json",sizeBytes:2}],
    evidenceArtifacts:[{artifactId:normalizeSystemBuildArtifactId("artifact.evidence"),kind:"evidence",
      digest:sha("4"),mediaType:"application/json",sizeBytes:2}],diagnostics:[],assurance:"repeatable",
    cancellationRequested:false,createdAt:"2026-12-03T00:00:00.000Z",requestedBy:"actor"};
}
function fixture(initial: SystemBuildRecord | undefined=build()) {
  let current:SystemBuildRecord|undefined=initial,writes=0,failIntegrity=false;const reads:string[]=[];
  const noWrite=async():Promise<never>=>{throw Error("Unexpected build write.");};
  const repository:SystemBuildRepositoryPort={
    createBuild:noWrite,updateBuild:noWrite,
    async readBuild(workspace,id) {assert.equal(this,repository);assert.equal(workspace,workspaceId);assert.equal(id,buildId);return current;},
    async listBuilds(){throw Error("Unexpected enumeration.");},
    async saveRelease(release){writes++;return release;},
    async readRelease(){throw Error("Unexpected release read.");},
    async listReleases(){throw Error("Unexpected enumeration.");},
  };
  const artifacts:SystemBuildArtifactPort={putImmutable:noWrite,
    async readVerified<T>(workspace:WorkspaceId,artifact:SystemBuildArtifactDescriptor) {assert.equal(workspace,workspaceId);reads.push(artifact.artifactId);
      if(failIntegrity)throw Error("Synthetic damaged artifact.");return new Uint8Array([123,125]) as unknown as T;},
  };
  return {repository,artifacts,reads,prepare:new PrepareSystemReleaseUseCase(repository,hasher),
    approve:new ApproveSystemReleaseUseCase(repository,artifacts,hasher,()=>"2026-12-03T00:00:01.000Z"),
    replace(value:SystemBuildRecord|undefined){current=value;},damage(){failIntegrity=true;},get writes(){return writes;}};
}
const query={workspaceId,buildId};

test("preparation is detached metadata and cannot verify bytes or publish",async()=>{
  const original=build(),f=fixture(original),before=structuredClone(original);
  const result=await f.prepare.execute(query);assert.equal(result.ok,true);if(!result.ok)return;
  assert.equal(f.writes,0);assert.deepEqual(f.reads,[]);assert.deepEqual(original,before);
  assert.equal(result.value.effects,"none");assert.equal(result.value.approval,"required");
  assert.equal(result.value.artifactIntegrity,"not-checked");assert.equal(result.value.executionReadiness,"not-checked");
  assert.equal(result.value.buildRevision,3);assert.equal(result.value.candidate.targetWorkspaceId,workspaceId);
  assert.equal(result.value.candidate.sourceBuildId,buildId);assert.equal(result.value.candidate.lockDigest,sha("2"));
  assert.deepEqual(result.value.candidate.compatibility,{deploymentProfiles:["local-desktop"],hostApiVersion:"1.0.0",runtimeAbiVersion:"1.0.0"});
  assert.equal("approvedBy" in result.value.candidate,false);assert.equal("approvedAt" in result.value.candidate,false);
  assert.notEqual(result.value.candidate.lock,original.lock);assert.notEqual(result.value.candidate.artifacts[0],original.outputArtifacts[0]);
  const changed=structuredClone(result.value.candidate);Object.assign(result.value.candidate.lock,{hostApiVersion:"changed"});
  assert.deepEqual(original,before);const again=await f.prepare.execute(query);assert.equal(again.ok,true);
  if(again.ok)assert.deepEqual(again.value.candidate,changed);
});

test("original approval derives the same immutable candidate and still verifies every artifact",async()=>{
  const f=fixture(),preview=await f.prepare.execute(query);assert.equal(preview.ok,true);if(!preview.ok)return;
  const result=await f.approve.execute({...query,expectedLockDigest:sha("2"),actorId:"owner"});
  assert.equal(result.ok,true);if(!result.ok)return;
  const {approvedBy,approvedAt,createdAt,...candidate}=result.value;
  assert.deepEqual(candidate,preview.value.candidate);assert.equal(approvedBy,"owner");assert.equal(approvedAt,createdAt);
  assert.deepEqual(f.reads,["artifact.manifest","artifact.evidence"]);assert.equal(f.writes,1);
  const reverse=build();Object.assign(reverse,{outputArtifacts:reverse.evidenceArtifacts,evidenceArtifacts:reverse.outputArtifacts});
  const swapped=await fixture(reverse).prepare.execute(query);assert.equal(swapped.ok,true);
  if(swapped.ok)assert.equal(swapped.value.candidate.releaseId,candidate.releaseId);
});

test("missing, unsuccessful, unlocked and foreign records cannot produce a candidate",async()=>{
  const f=fixture();
  const records:(SystemBuildRecord|undefined)[]=[undefined,...(["queued","running","failed","cancelled"] as const).map(status=>({...build(),status})),
    {...build(),lock:undefined},{...build(),lockDigest:undefined},
    {...build(),targetWorkspaceId:createWorkspaceId("workspace-foreign")},
    {...build(),buildId:normalizeSystemBuildId("build.foreign")}];
  for(const value of records){f.replace(value);const result=await f.prepare.execute(query);assert.equal(result.ok,false);}
  assert.deepEqual(f.reads,[]);assert.equal(f.writes,0);
});

test("metadata preparation grants no bypass of original lock, content-address or integrity checks",async()=>{
  const f=fixture(),prepared=await f.prepare.execute(query);assert.equal(prepared.ok,true);
  const stale=await f.approve.execute({...query,expectedLockDigest:sha("9"),actorId:"owner"});
  assert.equal(stale.ok,false);if(!stale.ok)assert.equal(stale.error.code,"conflict");assert.deepEqual(f.reads,[]);
  const wrongId=await f.approve.execute({...query,expectedLockDigest:sha("2"),releaseId:normalizeSystemReleaseId("system-release:wrong"),actorId:"owner"});
  assert.equal(wrongId.ok,false);if(!wrongId.ok)assert.equal(wrongId.error.code,"validation");assert.equal(f.writes,0);
  f.damage();const damaged=await f.approve.execute({...query,expectedLockDigest:sha("2"),actorId:"owner"});
  assert.equal(damaged.ok,false);if(!damaged.ok)assert.equal(damaged.error.code,"integrity");assert.equal(f.writes,0);
});
