import assert from "node:assert/strict";
import test from "node:test";
import {createHash} from "node:crypto";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {normalizeSystemBuilderSystemId, normalizeSystemBuilderRevisionId} from "../../../../contracts/system-builder";
import {normalizeAssetId} from "../../../../contracts/asset";
import {normalizeSystemBuildId, normalizeSystemBuildArtifactId, normalizeSystemBuildDigest, normalizeSystemReleaseId,
  type SystemBuildRecord, type SystemRelease, type SystemBuildResolvedImplementation} from "../../../../contracts/system-build";
import {HEADLESS_CONTRACT_VERSION, HEADLESS_SYSTEM_TEST_PROFILE, HEADLESS_SYSTEM_TEST_EVIDENCE_MEDIA_TYPE, readHeadlessSystemLifecycleInputsRequest,
  type HeadlessHostIncarnationId, type HeadlessSystemReleasePreparationRequest, type HeadlessSystemReleaseComparisonRequest,
  type HeadlessSystemLifecycleInputs, type HeadlessSystemResourceReference, type HeadlessSystemTestTaskValue} from "../../../../contracts/headless";
import type {SystemBuildRepositoryPort} from "../../../ports/system-build";
import type {HeadlessSystemLifecycleAuthority, ReadHeadlessSystemLifecycleInputsUseCase} from "../../system-builder/headless-system-lifecycle-inputs.use-case";
import {PrepareSystemReleaseUseCase, CompareSystemReleasesUseCase} from "../system-build-use-cases";
import {PrepareHeadlessSystemReleaseUseCase} from "../headless-system-release-preparation.use-case";

const sha=(c:string)=>normalizeSystemBuildDigest(`sha256:${c.repeat(64)}`),organizationId=createOrganizationId("organization.release-review");
const host="0965e01d-1aa7-4e08-a445-c750971fd4da" as HeadlessHostIncarnationId,workspaceId=createWorkspaceId("workspace.release-review");
const systemId=normalizeSystemBuilderSystemId("system.release-review"),revisionId=normalizeSystemBuilderRevisionId("revision.release-review");
const buildId=normalizeSystemBuildId("build.release-review"),testTaskId="7aa18c05-8821-40b0-8136-41ba8c8d2aef";
const request:HeadlessSystemReleasePreparationRequest={version:HEADLESS_CONTRACT_VERSION,operation:"systems.prepare-release",input:{hostIncarnationId:host,
  workspaceId,systemId,revisionId,buildId,buildRevision:3,lockDigest:sha("1"),idempotencyKey:"bf422240-2f1d-48aa-8af1-5a9f85e16a8c"}};
const comparison:HeadlessSystemReleaseComparisonRequest={version:request.version,operation:"systems.compare-releases",input:{hostIncarnationId:host,workspaceId,
  leftReleaseId:normalizeSystemReleaseId("release.left"),rightReleaseId:normalizeSystemReleaseId("release.right")}};
const hasher={digest:(value:string|Uint8Array)=>normalizeSystemBuildDigest(`sha256:${createHash("sha256").update(value).digest("hex")}`)};
type Dependencies=ConstructorParameters<typeof PrepareHeadlessSystemReleaseUseCase>[0];
type Observer=Parameters<Dependencies["getInputs"]>[0];
function fixture(){
  const build:SystemBuildRecord={buildId,targetWorkspaceId:workspaceId,systemId,systemRevisionId:revisionId,status:"succeeded",revision:3,
    lock:{schemaVersion:"1.0",systemId,systemRevisionId:revisionId,systemRevisionDigest:sha("2"),deploymentProfile:"local-desktop",hostApiVersion:"1.0.0",
      toolchainProfile:"PRIVATE.toolchain",policyCompilerVersion:"1.0.0",workflowCompilerVersion:"1.0.0",schemaCompilerVersion:"1.0.0",resolvedImplementations:[]},
    lockDigest:sha("1"),outputArtifacts:[{artifactId:normalizeSystemBuildArtifactId("artifact.manifest"),kind:"manifest",digest:sha("3"),mediaType:"application/json",sizeBytes:2}],
    evidenceArtifacts:[{artifactId:normalizeSystemBuildArtifactId("artifact.build-evidence"),kind:"evidence",digest:sha("4"),mediaType:"application/json",sizeBytes:2}],
    assurance:"repeatable",cancellationRequested:false,diagnostics:[],createdAt:"2026-12-03T00:00:00.000Z",requestedBy:"PRIVATE.actor"};
  const state={live:true,allowed:true,rights:true,resourceAllowed:true,skipObserver:false,inputs:0,prepares:0,compares:0,testReads:0,opens:0,
    resources:[] as HeadlessSystemResourceReference[],onPolicy:(()=>{}) as ()=>void|Promise<void>,onRead:(()=>{}) as ()=>void|Promise<void>,
    onPrepare:(()=>{}) as ()=>void|Promise<void>,onTest:(()=>{}) as ()=>void|Promise<void>,
    transform:((value:unknown)=>value) as (value:unknown)=>unknown,transformCandidate:((value:unknown)=>value) as (value:unknown)=>unknown,
    retained:undefined as Observer|undefined};
  const noWrite=async():Promise<never>=>{throw Error("Unexpected write or enumeration.");};
  const releases=new Map<string,SystemRelease>();
  for(const [id,digest] of [[comparison.input.leftReleaseId,sha("7")],[comparison.input.rightReleaseId,sha("8")]] as const)
    releases.set(id,{releaseId:id,targetWorkspaceId:workspaceId,systemId,systemRevisionId:revisionId,sourceBuildId:buildId,
      lockDigest:build.lockDigest!,releaseDigest:digest,lock:structuredClone(build.lock!),artifacts:[...build.outputArtifacts,...build.evidenceArtifacts],
      compatibility:{deploymentProfiles:["local-desktop"],hostApiVersion:"1.0.0"},assurance:"repeatable",approvedBy:"PRIVATE.actor",approvedAt:build.createdAt,createdAt:build.createdAt});
  const repository:SystemBuildRepositoryPort={createBuild:noWrite,updateBuild:noWrite,saveRelease:noWrite,listBuilds:noWrite,listReleases:noWrite,
    async readBuild(workspace,id){assert.equal(this,repository);assert.equal(workspace,workspaceId);assert.equal(id,buildId);return build;},
    async readRelease(workspace,id){assert.equal(this,repository);assert.equal(workspace,workspaceId);return releases.get(id);}};
  const original=new PrepareSystemReleaseUseCase(repository,hasher),compareOwner=new CompareSystemReleasesUseCase(repository);
  const task:HeadlessSystemTestTaskValue={hostIncarnationId:host,taskId:testTaskId,fingerprint:"a".repeat(64),approvalRevision:1,step:1,
    source:{workspaceId,systemId,revisionId,buildId,lockDigest:sha("1"),manifestDigest:sha("3"),entityType:"test-record"},
    profileId:HEADLESS_SYSTEM_TEST_PROFILE.id,state:"succeeded",cancellationRequested:false,cleanup:"confirmed",
    progress:{phase:"finished",completedCases:8,totalCases:8},report:{scope:HEADLESS_SYSTEM_TEST_PROFILE.scope,status:"completed",sourceDigest:sha("3"),
      cases:HEADLESS_SYSTEM_TEST_PROFILE.cases.map(id=>({id,outcome:"passed"})),counts:{passed:8,failed:0,notApplicable:0},
      allocation:{created:true,disposed:true,records:0,auditEntries:0,storedBytes:0,limitDenials:0}},
    evidence:{artifactId:normalizeSystemBuildArtifactId("artifact.test-evidence"),kind:"evidence",digest:sha("5"),mediaType:HEADLESS_SYSTEM_TEST_EVIDENCE_MEDIA_TYPE,sizeBytes:400},diagnostic:null};
  const authority:HeadlessSystemLifecycleAuthority={hostIncarnationId:host,clientId:"c8a4604a-9601-4629-8342-759a628c7158",
    context:{organizationId,principalId:"principal.release-review",workspaceId},isCurrent:()=>state.live,stillAllowed:async()=>{await state.onPolicy();return state.allowed;}};
  const scopes:string[][]=[];
  const deps:Dependencies={organizationId,workspaceAccess:{async authorize(workspace){assert.equal(workspace,workspaceId);}},
    releaseAccess:{async authorize(workspace,value){assert.equal(this,deps.releaseAccess);assert.equal(workspace,workspaceId);scopes.push([...value]);return state.rights;}},
    resourceAccess:{async authorize(workspace){assert.equal(workspace,workspaceId);if(!state.resourceAllowed)throw Error("PRIVATE.resource");}},
    getInputs(observe){state.opens++;state.retained=observe;
      const owner:Pick<ReadHeadlessSystemLifecycleInputsUseCase,"execute">={async execute(incoming,child){
        const parsed=readHeadlessSystemLifecycleInputsRequest(incoming,host);assert.ok(parsed.ok);const query=parsed.request;
        assert.equal(this,owner);assert.equal(query.input.workspaceId,workspaceId);assert.equal(child.context.principalId,authority.context.principalId);
        state.inputs++;await state.onRead();if(!state.skipObserver)for(const resource of state.resources)await observe(workspaceId,resource);
        const base={workspaceId,effects:"none" as const,executionReadiness:"not-checked" as const,systemId,revisionId,resources:structuredClone(state.resources)};
        const selected=query.input.selection;let value:HeadlessSystemLifecycleInputs;
        if(selected.kind==="build")value={...base,kind:"build",buildId,buildStatus:build.status,buildRevision:build.revision,assurance:build.assurance,
          cancellationRequested:build.cancellationRequested,lockDigest:build.lockDigest,manifestDigest:sha("3"),outputCount:build.outputArtifacts.length,evidenceCount:build.evidenceArtifacts.length};
        else if(selected.kind==="release"){
          const release=releases.get(selected.releaseId);if(!release)return {ok:false,code:"headless.not-found"};
          value={...base,kind:"release",releaseId:release.releaseId,sourceBuildId:release.sourceBuildId,lockDigest:release.lockDigest,
            releaseDigest:release.releaseDigest,assurance:release.assurance,artifactCount:release.artifacts.length};
        }else throw Error("Unexpected metadata kind.");
        return state.transform({ok:true,value}) as Awaited<ReturnType<ReadHeadlessSystemLifecycleInputsUseCase["execute"]>>;
      }};return owner;},
    getPreparation(){return {async execute(query){state.prepares++;await state.onPrepare();const value=await original.execute(query);return state.transformCandidate(value) as typeof value;}};},
    getComparison(){return {async execute(query){state.compares++;return compareOwner.execute(query);}};},
    getTestTask(){return {async execute(query,child){assert.equal(query.input.selection.kind,"task");assert.equal(child.context.workspaceId,workspaceId);
      state.testReads++;await state.onTest();return {ok:true,value:structuredClone(task)};}};},
    digest:value=>createHash("sha256").update(value).digest("hex")};
  const reader=new PrepareHeadlessSystemReleaseUseCase(deps);
  return {state,build,releases,task,authority,deps,scopes,execute:(value:unknown=request)=>reader.execute(value,authority),compare:()=>reader.compare(comparison,authority)};
}
const forbidden={ok:false,code:"headless.forbidden"};
test("original release preparation is reproducible, detached and effects-free",async()=>{
  const f=fixture(),one=await f.execute(),two=await f.execute();assert.ok(one.ok,JSON.stringify(one));assert.deepEqual(one,two);
  assert.equal(one.value.approval,"required");assert.equal(one.value.artifactIntegrity,"not-checked");assert.equal(one.value.recordedTest,null);
  assert.equal(one.value.proposal.request.operation,"systems.approve-release");assert.equal(one.value.proposal.request.input.buildRevision,3);
  assert.equal(f.state.prepares,4);assert.equal(f.state.inputs,4);assert.equal(f.state.testReads,0);assert.ok(Object.isFrozen(one.value));
  assert.doesNotMatch(JSON.stringify(one),/PRIVATE|toolchain|requestedBy|resolvedImplementations|approvedBy/);
});
test("permissions and exact caller scope are required before opening metadata",async()=>{
  for(const flag of ["live","allowed","rights"] as const){const f=fixture();f.state[flag]=false;assert.deepEqual(await f.execute(),forbidden);assert.equal(f.state.opens,0);}
  for(const patch of [{clientId:"foreign"},{context:{organizationId,principalId:"actor",workspaceId:createWorkspaceId("workspace.foreign")}},
    {context:{organizationId:createOrganizationId("organization.foreign"),principalId:"actor",workspaceId}}]){
    const f=fixture();Object.assign(f.authority,patch);assert.equal((await f.execute()).ok,false);assert.equal(f.state.opens,0);
  }
});
test("resources use original policy, model rights and retained callbacks expire",async()=>{
  const f=fixture();f.state.resources=[{kind:"model-record",instanceId:"node.model",modelRecordId:"model.saved",modelRevisionDigest:sha("6")}];
  const value=await f.execute();assert.ok(value.ok,JSON.stringify(value));assert.ok(value.value.requiredScopes.includes("model:read"));
  assert.ok(f.scopes.some(scopes=>scopes.includes("model:read")));await assert.rejects(f.state.retained!(workspaceId,f.state.resources[0]));
  const denied=fixture();denied.state.resources=f.state.resources;denied.state.resourceAllowed=false;assert.equal((await denied.execute()).ok,false);
  const skipped=fixture();skipped.state.resources=f.state.resources;skipped.state.skipObserver=true;assert.equal((await skipped.execute()).ok,false);
});
test("changed build, artifacts or authority cannot produce a proposal",async()=>{
  const stale=fixture();stale.state.onPrepare=()=>{if(stale.state.prepares===2)Object.assign(stale.build,{revision:4});};
  assert.deepEqual(await stale.execute(),{ok:false,code:"headless.stale"});
  const changed=fixture();changed.state.onPrepare=()=>{if(changed.state.prepares===2)Object.assign(changed.build.outputArtifacts[0],{digest:sha("9")});};
  assert.deepEqual(await changed.execute(),{ok:false,code:"headless.stale"});
  const revoked=fixture();revoked.state.onRead=()=>{revoked.state.live=false;};assert.deepEqual(await revoked.execute(),forbidden);
  const moved=fixture();moved.state.onPrepare=()=>{Object.assign(moved.authority.context,{principalId:"different"});};assert.deepEqual(await moved.execute(),forbidden);
});
test("original methods remain captured across policy awaits and malformed results stay private",async()=>{
  const f=fixture();let replaced=0;f.state.onPolicy=()=>{Object.assign(f.deps,{getPreparation:()=>{replaced++;throw Error("PRIVATE.replacement");}});};
  assert.equal((await f.execute()).ok,true);assert.equal(replaced,0);
  const malformed=fixture();let invoked=0;malformed.state.transformCandidate=()=>Object.defineProperty({ok:true},"value",{enumerable:true,get(){invoked++;throw Error("PRIVATE");}});
  const result=await malformed.execute();assert.equal(result.ok,false);assert.equal(invoked,0);assert.doesNotMatch(JSON.stringify(result),/PRIVATE/);
  const active=fixture();active.state.transform=()=>new Proxy({},{ownKeys(){invoked++;throw Error("PRIVATE");}});
  assert.equal((await active.execute()).ok,false);assert.equal(invoked,0);
});
test("optional passed-test references require original source, terminal truth and current metadata",async()=>{
  const selected={...request,input:{...request.input,testTaskId}},f=fixture(),one=await f.execute(selected);assert.ok(one.ok,JSON.stringify(one));
  assert.equal(one.value.recordedTest?.evidenceDigest,sha("5"));assert.equal(one.value.recordedTest?.integrity,"not-checked");assert.equal(f.state.testReads,2);
  const foreign=fixture();Object.assign(foreign.task.source,{buildId:normalizeSystemBuildId("build.foreign")});assert.deepEqual(await foreign.execute(selected),{ok:false,code:"headless.stale"});
  const pending=fixture();Object.assign(pending.task,{state:"unconfirmed",cleanup:"pending",report:null,evidence:null,diagnostic:"ownership"});
  assert.deepEqual(await pending.execute(selected),{ok:false,code:"headless.not-ready"});
  const changed=fixture();changed.state.onTest=()=>{if(changed.state.testReads===2)Object.assign(changed.task.evidence!,{digest:sha("9")});};
  assert.deepEqual(await changed.execute(selected),{ok:false,code:"headless.stale"});
  const absent=fixture();Object.assign(absent.deps,{getTestTask:undefined});assert.equal((await absent.execute(selected)).ok,false);assert.equal(absent.state.opens,0);
});
test("recorded comparisons use the original owner without write rights or physical verification claims",async()=>{
  const f=fixture(),value=await f.compare();assert.ok(value.ok,JSON.stringify(value));assert.equal(f.state.compares,1);assert.equal(f.state.prepares,0);
  assert.equal(value.value.left.releaseId,comparison.input.leftReleaseId);assert.equal(value.value.comparison.sameInputs,true);
  assert.equal(value.value.comparison.sameArtifacts,false);assert.equal(value.value.artifactIntegrity,"not-checked");
  assert.ok(f.scopes.every(scopes=>!scopes.some(scope=>scope.endsWith(":write"))));assert.doesNotMatch(JSON.stringify(value),/PRIVATE|toolchain|approvedBy/);
  const changed=fixture();changed.state.onRead=()=>{if(changed.state.inputs===3)Object.assign(changed.releases.get(comparison.input.leftReleaseId)!,{releaseDigest:sha("9")});};
  assert.deepEqual(await changed.compare(),{ok:false,code:"headless.stale"});
});
test("original comparison owner returns long and spaced Asset instance identities without substitution",async()=>{
  const f=fixture(),ids=[`node ${"x".repeat(195)}`,"node with internal spaces"],right=f.releases.get(comparison.input.rightReleaseId)!;
  const implementations:SystemBuildResolvedImplementation[]=ids.map(instanceId=>({instanceId,
    definitionRef:{kind:"asset-definition-version",id:normalizeAssetId("asset.release-review"),version:"1.0.0"},
    releaseId:"implementation.release-review",releaseVersion:"1.0.0",packageDigest:sha("9"),trustLevel:"system-trusted",facets:[]}));
  Object.assign(right.lock,{resolvedImplementations:implementations});Object.assign(right,{lockDigest:sha("9")});
  const result=await f.compare();assert.ok(result.ok,JSON.stringify(result));assert.equal(f.state.compares,1);
  assert.deepEqual(result.value.comparison.changedImplementationInstanceIds,ids);assert.equal(result.value.comparison.sameInputs,false);
});
