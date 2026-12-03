import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import test from "node:test";
import {createInMemoryStructuredDocumentStore,type StructuredDocumentStore} from "../../shared";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_CONTRACT_VERSION,HEADLESS_SYSTEM_RELEASE_SCOPES,readHeadlessSystemReleasePlanRequest,readHeadlessSystemReleaseReference} from "../../../../contracts/headless";
import {createStructuredHeadlessSystemReleaseStore,inspectStructuredHeadlessSystemRelease,readSystemReleaseRecordDigest,type OwnedSystemReleases,type SystemReleaseEffect} from "../createStructuredHeadlessSystemReleaseStore";
import {HEADLESS_RECEIPT_TTL_MS,HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE} from "../createStructuredHeadlessOperationStore";
const recordDigest=(value:unknown)=>`sha256:${createHash("sha256").update(JSON.stringify(value)).digest("hex")}` as const;
const scope={organizationId:createOrganizationId("organization.release-store"),workspaceId:createWorkspaceId("workspace.release-store"),principalId:"principal.release",registeredClientId:"41a96fc3-d2b8-4414-bd29-00059badc72d"},
  host="0965e01d-1aa7-4e08-a445-c750971fd4da" as never,sha=(c:string)=>`sha256:${c.repeat(64)}`;
function effect():SystemReleaseEffect{
  const parsed=readHeadlessSystemReleasePlanRequest({version:HEADLESS_CONTRACT_VERSION,operation:"systems.approve-release",input:{hostIncarnationId:host,workspaceId:scope.workspaceId,
    systemId:"system.release",revisionId:"revision.release",buildId:"build.release",buildRevision:3,lockDigest:sha("1"),idempotencyKey:"bf422240-2f1d-48aa-8af1-5a9f85e16a8c",
    releaseId:`system-release:${"2".repeat(64)}`,releaseDigest:sha("2"),artifactSetDigest:sha("3"),preparationDigest:"a".repeat(64),resources:[],
    destination:{kind:"workspace-release",workspaceId:scope.workspaceId},compatibility:{deploymentProfiles:["local-desktop"],hostApiVersion:"1.0.0"},requiredScopes:HEADLESS_SYSTEM_RELEASE_SCOPES.filter(s=>s!=="model:read"),
    summary:{outputCount:1,evidenceCount:1,resourceCount:0,assurance:"repeatable"},recordedTest:null}},host);assert.ok(parsed.ok);
  return {target:{hostIncarnationId:host,scope,fingerprint:"a".repeat(64)},request:parsed.request,step:1,approvalRevision:2};
}
function fixture(root=createInMemoryStructuredDocumentStore()){
  const state={current:true,allowed:true,valid:true,fence:true,now:1000,validations:0,publications:0,afterPublish:()=>{}},e=effect(),partition=root.forOrganization(scope.organizationId),
    {workspaceId,systemId,revisionId,buildId,releaseId,lockDigest,releaseDigest}=e.request.input,
    reference=readHeadlessSystemReleaseReference({workspaceId,systemId,revisionId,buildId,releaseId,lockDigest,releaseDigest});
  const changes:OwnedSystemReleases={async validate(owner){assert.equal(owner.runInOwnedTransaction,undefined);state.validations++;return state.valid;},
    async publish(owner){assert.equal(owner.organizationId,undefined);state.publications++;await owner.forOrganization(scope.organizationId).writeDocument("qualification/releases",releaseId,reference,{expectedRevision:0});state.afterPublish();return {reference,recordDigest:recordDigest(reference)};},
    async readCommitted(owner,_effect,selected){const value=(await owner.forOrganization(scope.organizationId).readDocument("qualification/releases",releaseId))?.value;
      return JSON.stringify(value)===JSON.stringify(selected)?recordDigest(value):undefined;}};
  const open=(selected=e)=>createStructuredHeadlessSystemReleaseStore(root,selected,changes,{isCurrent:()=>state.current,authorize:async()=>state.allowed,fence:async()=>state.fence},()=>state.now);
  return {root,partition,state,e,changes,reference,open,read:()=>partition.readDocument("qualification/releases",releaseId)};
}
test("record digests accept only synchronous SHA256 strings without coercion or thenable evaluation",async()=>{
  const value=sha("a");assert.equal(readSystemReleaseRecordDigest(value),value);let touched=0;
  const active=Object.defineProperty({},"then",{get(){touched++;throw Error("PRIVATE");}});
  for(const wrong of [undefined,"SHA256:"+"a".repeat(64),"sha256:a",active,new Proxy({},{get(){touched++;throw Error("PRIVATE");}})])assert.throws(()=>readSystemReleaseRecordDigest(wrong));
  assert.throws(()=>readSystemReleaseRecordDigest(Promise.reject(Error("PRIVATE"))));await Promise.resolve();assert.equal(touched,0);
});
test("publication and receipt commit once, replay exact evidence, and require the original saved record",async()=>{
  const f=fixture();assert.equal((await f.open().run()).kind,"committed");assert.ok(await f.read());assert.equal(f.state.publications,1);
  f.state.valid=false;assert.equal((await f.open().run()).kind,"replayed");assert.equal(f.state.publications,1);assert.equal(f.state.validations,1);
  const record=await f.read();assert.ok(record);await f.partition.deleteDocument(record.namespace,record.key,record.revision);
  assert.equal((await f.open().run()).kind,"denied");assert.equal(f.state.publications,1);
});
test("permission, source, approval and currentness denial prevent writes",async()=>{
  for(const flag of ["current","allowed","valid","fence"] as const){const f=fixture();f.state[flag]=false;const result=await f.open().run();assert.notEqual(result.kind,"committed");assert.equal(f.state.publications,0);assert.equal(await f.read(),undefined);}
  const f=fixture();f.state.afterPublish=()=>{f.state.current=false;};assert.equal((await f.open().run()).kind,"unconfirmed");assert.equal(await f.read(),undefined);
  assert.equal((await f.partition.listDocuments("headless/system-builder/system-release-receipts")).length,0);
});
test("receipt or quota failure rolls back the already published domain record",async()=>{
  for(const namespace of ["headless/system-builder/system-release-receipts","headless/system-builder/counts"]){
    const base=createInMemoryStructuredDocumentStore();
    const wrap=(store:StructuredDocumentStore):StructuredDocumentStore=>({...store,forOrganization:id=>wrap(store.forOrganization(id)),
      async writeDocument<T>(n:string,k:string,v:T,o?:Parameters<StructuredDocumentStore["writeDocument"]>[3]){if(n===namespace)throw Error("Synthetic write failure.");return store.writeDocument(n,k,v,o);},
      runInTransaction:work=>store.runInTransaction(owner=>work(wrap(owner)))});
    const root:StructuredDocumentStore={...wrap(base),runInOwnedTransaction:(work,before)=>base.runInOwnedTransaction!(owner=>work(wrap(owner)),before)};
    const f=fixture(root);assert.equal((await f.open().run()).kind,"unconfirmed");assert.equal(f.state.publications,1);assert.equal(await f.read(),undefined);
    assert.equal((await base.forOrganization(scope.organizationId).listDocuments("headless/system-builder/system-release-receipts")).length,0);
  }
});
test("shared quota, receipt expiry and corruption fail closed without replacement",async()=>{
  const full=fixture(),key=createHash("sha256").update(JSON.stringify([scope.organizationId,scope.workspaceId,scope.principalId,scope.registeredClientId])).digest("hex");
  await full.partition.writeDocument("headless/system-builder/counts",key,{value:HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE});assert.equal((await full.open().run()).kind,"capacity");assert.equal(full.state.publications,0);
  const f=fixture();assert.equal((await f.open().run()).kind,"committed");f.state.now+=HEADLESS_RECEIPT_TTL_MS;assert.equal((await f.open().run()).kind,"key-expired");
  const [receipt]=await f.partition.listDocuments<Record<string,unknown>>("headless/system-builder/system-release-receipts");
  await f.partition.writeDocument(receipt.namespace,receipt.key,{...receipt.value,reference:{...f.reference,releaseDigest:sha("9")}}, {expectedRevision:receipt.revision});
  assert.equal((await f.open().run()).kind,"unconfirmed");assert.equal(f.state.publications,1);
});
test("wrong receipt partition and future revision cannot borrow causality; active effects are not evaluated",async()=>{
  const f=fixture();assert.equal((await f.open().run()).kind,"committed");
  assert.equal((await inspectStructuredHeadlessSystemRelease(f.partition,{...f.e,approvalRevision:3},1001)).kind,"committed");
  await assert.rejects(inspectStructuredHeadlessSystemRelease(f.partition,{...f.e,approvalRevision:1},1001));
  await assert.rejects(inspectStructuredHeadlessSystemRelease(f.root.forOrganization(createOrganizationId("organization.foreign")),f.e,1001));
  let traps=0;assert.throws(()=>f.open(new Proxy(f.e,{ownKeys(){traps++;throw Error("PRIVATE");}})));assert.equal(traps,0);
});
