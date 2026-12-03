import assert from "node:assert/strict";
import test from "node:test";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_CONTRACT_VERSION, HEADLESS_SYSTEM_RELEASE_SCOPES, headlessPreparedSystemReleaseForPlan,
  type HeadlessSystemReleasePlanRequest} from "../../../../contracts/headless";
import {captureHeadlessSystemReleaseConfiguration, createOwnedSystemReleaseReviewValidation, type ResolveSystemReleasePreparation} from "../headlessSystemReleasePlans";

function fixture() {
  const root=createInMemoryStructuredDocumentStore(),organizationId=createOrganizationId("organization.release-plan"),workspaceId=createWorkspaceId("workspace.release-plan");
  const sha=(c:string)=>`sha256:${c.repeat(64)}`;
  const request={version:HEADLESS_CONTRACT_VERSION,operation:"systems.approve-release",input:{
    hostIncarnationId:"0965e01d-1aa7-4e08-a445-c750971fd4da",workspaceId,systemId:"system.release",revisionId:"revision.release",buildId:"build.release",buildRevision:3,
    lockDigest:sha("1"),idempotencyKey:"bf422240-2f1d-48aa-8af1-5a9f85e16a8c",releaseId:`system-release:${"2".repeat(64)}`,releaseDigest:sha("2"),
    artifactSetDigest:sha("3"),preparationDigest:"a".repeat(64),resources:[],destination:{kind:"workspace-release",workspaceId},
    compatibility:{deploymentProfiles:["local-desktop"],hostApiVersion:"1.0.0"},requiredScopes:HEADLESS_SYSTEM_RELEASE_SCOPES.filter(s=>s!=="model:read"),
    summary:{outputCount:2,evidenceCount:1,resourceCount:0,assurance:"repeatable"},recordedTest:null}} as unknown as HeadlessSystemReleasePlanRequest;
  const target={hostIncarnationId:request.input.hostIncarnationId,fingerprint:"a".repeat(64),scope:{organizationId,workspaceId,principalId:"owner",registeredClientId:"client.release"}};
  return {root,request,target};
}
test("private release configuration requires an own passive flag and captured factory",()=>{
  let traps=0;const factory:ResolveSystemReleasePreparation=()=>{throw Error("Not invoked during capture.");};
  assert.equal(captureHeadlessSystemReleaseConfiguration({getSystemReleasePreparation:factory}),undefined);
  assert.equal(captureHeadlessSystemReleaseConfiguration(Object.create({allowSystemReleases:true,getSystemReleasePreparation:factory})),undefined);
  assert.equal(captureHeadlessSystemReleaseConfiguration(Object.defineProperty({getSystemReleasePreparation:factory},"allowSystemReleases",{get(){traps++;return true;}})),undefined);
  assert.equal(captureHeadlessSystemReleaseConfiguration(new Proxy({},{ownKeys(){traps++;throw Error("PRIVATE");}})),undefined);
  const configured={allowSystemReleases:true,getSystemReleasePreparation:factory},captured=captureHeadlessSystemReleaseConfiguration(configured);assert.ok(captured);
  configured.getSystemReleasePreparation=()=>{throw Error("Changed factory.");};assert.equal(traps,0);assert.ok(Object.isFrozen(captured));
});
test("release reproduction uses the actual owner, exact actor and captured receiver; retained authority expires",async()=>{
  const f=fixture();let calls=0,retained:(()=>boolean)|undefined;
  const factory:ResolveSystemReleasePreparation=(owner,scope,request,current)=>{
    assert.equal(owner.runInOwnedTransaction,undefined);assert.equal(owner.organizationId,undefined);assert.deepEqual(scope,f.target.scope);assert.deepEqual(request,f.request);
    const reader={async execute(selected:unknown,authority:Parameters<ReturnType<ResolveSystemReleasePreparation>["execute"]>[1]){
      assert.equal(this,reader);assert.equal("releaseId" in (selected as {input:object}).input,false);
      assert.deepEqual(authority.context,{organizationId:scope.organizationId,workspaceId:scope.workspaceId,principalId:scope.principalId});
      assert.equal(authority.clientId,scope.registeredClientId);assert.equal(authority.hostIncarnationId,f.target.hostIncarnationId);
      retained=authority.isCurrent;assert.ok(current());assert.ok(await authority.stillAllowed());calls++;
      return {ok:true as const,value:headlessPreparedSystemReleaseForPlan(f.request)};
    }};return reader;
  };
  const validate=createOwnedSystemReleaseReviewValidation(async()=>true,factory,()=>true);
  assert.equal(await validate(f.root.forOrganization(f.target.scope.organizationId),f.target,[f.request],f.root),false);assert.equal(calls,0);
  await f.root.runInOwnedTransaction!(async owner=>{
    const p=owner.forOrganization(f.target.scope.organizationId);
    assert.equal(await validate(p,f.target,[f.request],owner),true);assert.equal(calls,1);assert.equal(retained!(),false);
    assert.equal(await validate(p,{...f.target,scope:{...f.target.scope,workspaceId:createWorkspaceId("workspace.foreign")}},[f.request],owner),false);
    assert.equal(await validate(owner.forOrganization(createOrganizationId("organization.foreign")),f.target,[f.request],owner),false);
    assert.equal(await validate(p,f.target,[f.request,f.request],owner),false);assert.equal(calls,1);
  },()=>{});
});
test("changed metadata, withdrawn policy and active inputs cannot be approved",async()=>{
  const f=fixture();let live=true,calls=0,traps=0;
  await f.root.runInOwnedTransaction!(async owner=>{
    const partition=owner.forOrganization(f.target.scope.organizationId);
    const factory:ResolveSystemReleasePreparation=()=>({async execute(){calls++;return {ok:true,value:headlessPreparedSystemReleaseForPlan(f.request)};}});
    const validate=createOwnedSystemReleaseReviewValidation(async()=>true,factory,()=>live);
    const changed={...f.request,input:{...f.request.input,summary:{...f.request.input.summary,outputCount:3}}};
    assert.equal(await validate(partition,f.target,[changed],owner),"stale");
    const revoked=createOwnedSystemReleaseReviewValidation(async()=>{live=false;return true;},factory,()=>live);
    assert.equal(await revoked(partition,f.target,[f.request],owner),false);assert.equal(calls,1);live=true;
    const active=Object.defineProperty({},"scope",{enumerable:true,get(){traps++;throw Error("PRIVATE");}});
    assert.equal(await validate(partition,active as never,[f.request],owner),false);
    const proxy=new Proxy([f.request],{ownKeys(){traps++;throw Error("PRIVATE");}});
    assert.equal(await validate(partition,f.target,proxy,owner),false);assert.equal(traps,0);
    const asyncFactory=(async()=>{throw Error("PRIVATE");}) as unknown as ResolveSystemReleasePreparation;
    assert.equal(await createOwnedSystemReleaseReviewValidation(async()=>true,asyncFactory,()=>true)(partition,f.target,[f.request],owner),false);
  },()=>{});
});
