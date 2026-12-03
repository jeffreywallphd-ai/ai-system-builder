import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import test,{type TestContext} from "node:test";
import {guidedBuildFixture} from "./headless-system-build-execution.fixture";
import {composeHeadlessSystemLifecycleInputs} from "../headlessSystemLifecycleInputs";
import {createOwnedSystemReleaseReviewValidation,type ResolveSystemReleasePreparation,type HeadlessSystemReleasePlanPolicy} from "../headlessSystemReleasePlans";
import {composeOwnedHeadlessSystemReleases,runPreparedHeadlessSystemRelease} from "../headlessSystemReleases";
import {createLocalWorkspaceRepository} from "../../../../adapters/persistence/workspace";
import {createStructuredSystemBuildRepository} from "../../../../adapters/persistence/system-build";
import type {StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import type {SystemRelease} from "../../../../contracts/system-build";
import {WorkspaceAssetAccessService} from "../../../../application/services/asset/workspace-asset-access.service";
import {PrepareSystemReleaseUseCase,ApproveSystemReleaseUseCase} from "../../../../application/use-cases/system-build/system-build-use-cases";
import {PrepareHeadlessSystemReleaseUseCase} from "../../../../application/use-cases/system-build/headless-system-release-preparation.use-case";
import {composeDesktopWorkspaceAuthorization} from "../../../desktop/composition/composeDesktopWorkspaceAuthorization";
import {HeadlessBuildPlanReviewUseCase} from "../../../../application/use-cases/system-builder/headless-build-plan-review.use-case";
import {createStructuredHeadlessPlanReviewRepository} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import {prepareStructuredHeadlessPlanStepWithSystemReleases,prepareStructuredHeadlessPlanStep,prepareStructuredHeadlessPlanStepWithSystemTests} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore";
import {HEADLESS_CONTRACT_VERSION,HEADLESS_SYSTEM_RELEASE_SCOPES,parseHeadlessBuildPlanProposal,
  type HeadlessSystemReleasePlanRequest,type HeadlessSystemReleasePreparationRequest,type HeadlessPlanStepRequest} from "../../../../contracts/headless";

test("active publication configuration is denied without evaluating getters or Proxy traps",()=>{
  let observed=0;const config={authorize:async()=>true,getPreparation:()=>{throw Error("Factory must not run.");},artifactsForOwner:()=>{throw Error("Factory must not run.");}};
  assert.throws(()=>composeOwnedHeadlessSystemReleases(Object.defineProperty({...config},"now",{get(){observed++;throw Error("PRIVATE");}})));
  assert.throws(()=>composeOwnedHeadlessSystemReleases(new Proxy(config,{get(){observed++;throw Error("PRIVATE");},getOwnPropertyDescriptor(){observed++;throw Error("PRIVATE");}})));
  assert.equal(observed,0);
});

async function fixture(t:TestContext,kind:"Desktop"|"Managed",storage:"Core"|"SQLite",mode:"whole-plan"|"each-change",channel:"app-popup"|"authenticated-chat"){
  const f=await guidedBuildFixture(t,kind,storage),started=await f.execution.runApproved(f.effect,()=>f.state.current);assert.equal(started.kind,"started");assert.ok("reference" in started);
  await f.execution.waitForIdle();const built=await f.repository.readBuild(f.scope.workspaceId,started.reference.buildId as never);assert.ok(built?.lock);assert.equal(built.status,"succeeded");
  const current=()=>f.state.current,baseScopes=HEADLESS_SYSTEM_RELEASE_SCOPES.filter(s=>s!=="model:read"),
    query:HeadlessSystemReleasePreparationRequest={version:HEADLESS_CONTRACT_VERSION,operation:"systems.prepare-release",input:{hostIncarnationId:f.host,workspaceId:f.scope.workspaceId,
      systemId:built.systemId,revisionId:built.systemRevisionId,buildId:built.buildId,buildRevision:built.revision,lockDigest:built.lockDigest!,idempotencyKey:randomUUID()}};
  const authorize:HeadlessSystemReleasePlanPolicy=async(owner,_request,scope,scopes)=>{
    assert.equal(owner.runInOwnedTransaction,undefined);if(!f.state.allowed||!current()||!assertScope(scope))return false;
    const workspaces=createLocalWorkspaceRepository({documents:owner.forOrganization(scope.organizationId),rootDirectory:f.base.rootDirectory}),workspace=await workspaces.readWorkspace(scope.workspaceId);if(!workspace)return false;
    await composeDesktopWorkspaceAuthorization({documents:owner,localIdentity:f.identity}).authorizeWorkspaceOperation({workspace,operation:"headless.systems.approve-release",requiredScopes:scopes});
    return f.state.allowed&&current();
  };
  function assertScope(scope:unknown){return isDeepStrictEqual(scope,f.scope);}
  const getPreparation:ResolveSystemReleasePreparation=(owner,scope,request)=>{
    const documents=owner.forOrganization(scope.organizationId),workspaces=createLocalWorkspaceRepository({documents,rootDirectory:f.base.rootDirectory}),
      authorization=composeDesktopWorkspaceAuthorization({documents:owner,localIdentity:f.identity}),access=new WorkspaceAssetAccessService({workspaceRepository:workspaces,workspaceAuthorization:authorization});
    return new PrepareHeadlessSystemReleaseUseCase({organizationId:scope.organizationId,workspaceAccess:access,releaseAccess:{authorize:(id,scopes)=>
      id===scope.workspaceId?authorize(owner,request,scope,scopes):Promise.resolve(false)},resourceAccess:{async authorize(id,resource){
        if(id!==scope.workspaceId||!await authorize(owner,request,scope,resource.kind==="model-record"?HEADLESS_SYSTEM_RELEASE_SCOPES:baseScopes))throw Error("Resource permission ended.");}},
      getInputs:authorizeResource=>composeHeadlessSystemLifecycleInputs({documents,definitionDocuments:kind==="Managed"?owner:documents,rootDirectory:f.base.rootDirectory,workspaceAccess:access,profile:f.profile,authorizeResource}),
      getPreparation:()=>new PrepareSystemReleaseUseCase(createStructuredSystemBuildRepository(documents),f.build.hasher),digest:value=>createHash("sha256").update(value).digest("hex")});
  };
  // Initial no-effects preparation uses its normal outer read owner. Review and
  // publication below must use actual inner owners, never this outer platform.
  const previewOwner=new PrepareHeadlessSystemReleaseUseCase({organizationId:f.scope.organizationId,
    workspaceAccess:new WorkspaceAssetAccessService({workspaceRepository:f.workspaces,workspaceAuthorization:f.authorization}),
    releaseAccess:{async authorize(){return f.state.allowed;}},resourceAccess:{async authorize(){}},
    getInputs:authorizeResource=>composeHeadlessSystemLifecycleInputs({documents:f.documents,definitionDocuments:kind==="Managed"?f.platform:f.documents,
      rootDirectory:f.base.rootDirectory,workspaceAccess:new WorkspaceAssetAccessService({workspaceRepository:f.workspaces,workspaceAuthorization:f.authorization}),profile:f.profile,authorizeResource}),
    getPreparation:()=>new PrepareSystemReleaseUseCase(f.repository,f.build.hasher),digest:value=>createHash("sha256").update(value).digest("hex")});
  const preview=await previewOwner.execute(query,{hostIncarnationId:f.host,clientId:f.registeredClientId,context:{organizationId:f.scope.organizationId,principalId:f.scope.principalId,workspaceId:f.scope.workspaceId},isCurrent:current,stillAllowed:async()=>f.state.allowed});
  assert.ok(preview.ok,JSON.stringify(preview));const value=preview.value,
    exact:HeadlessSystemReleasePlanRequest={...value.proposal.request,input:{...value.proposal.request.input,destination:value.destination,compatibility:value.compatibility,
      requiredScopes:value.requiredScopes,summary:value.summary,recordedTest:value.recordedTest}},
    {hostIncarnationId,workspaceId,...input}=exact.input,proposal={hostIncarnationId,workspaceId,steps:[{operation:exact.operation,...input}]},
    parsed=parseHeadlessBuildPlanProposal(proposal,f.host,{allowLocalFileSave:false,allowSystemReleases:true});assert.ok(parsed.ok);
  const target={...f.effect.target,fingerprint:createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex")},reviewQuery={target,isCurrent:current};
  const options:Parameters<typeof createStructuredHeadlessPlanReviewRepository>=[f.platform,async(owner,target)=>authorize(owner,exact,target.scope,exact.input.requiredScopes),Date.now];
  options[24]={allowNew:true,allowStored:true,validate:createOwnedSystemReleaseReviewValidation(authorize,getPreparation,current)};
  const reviews=createStructuredHeadlessPlanReviewRepository(...options),submitted=await reviews.propose({...reviewQuery,proposal});assert.ok(submitted.ok,JSON.stringify(submitted));
  const decisions=new HeadlessBuildPlanReviewUseCase(reviews,Date.now),authority={organizationId:f.scope.organizationId,principalId:f.scope.principalId,channel,isCurrent:current,canDecide:async()=>f.state.allowed},
    approved=await decisions.decide({fingerprint:target.fingerprint,expectedRevision:1,decision:mode==="whole-plan"?{kind:"approve",mode}:{kind:"approve",mode,step:1}},f.host,f.scope,authority);assert.ok(approved.ok,JSON.stringify(approved));
  const state={reads:0,channel:true,onRead:()=>{},onRecordRead:async()=>{}},baseOwners=composeOwnedHeadlessSystemReleases({authorize,getPreparation,artifactsForOwner(owner,scope){
    assert.equal(owner.runInOwnedTransaction,undefined);assert.equal(owner.organizationId,undefined);assert.deepEqual(scope,{organizationId:f.scope.organizationId,workspaceId:f.scope.workspaceId});
    return {async readVerified<T>(id:Parameters<typeof f.artifacts.readVerified>[0],descriptor:Parameters<typeof f.artifacts.readVerified>[1]){
      state.reads++;const bytes=await f.artifacts.readVerified<T>(id,descriptor);state.onRead();return bytes;
    }};
  }}),owners={...baseOwners,async readCommitted(...args:Parameters<typeof baseOwners.readCommitted>){const value=await baseOwners.readCommitted(...args);await state.onRecordRead();return value;}},
    stepQuery={...reviewQuery,approvalRevision:2,step:1},request:HeadlessPlanStepRequest={version:HEADLESS_CONTRACT_VERSION,operation:"plan.run-step",input:{hostIncarnationId:f.host,workspaceId,fingerprint:target.fingerprint,approvalRevision:2,step:1}},
    authorizeStep=(owner:StructuredDocumentStore,scope:typeof f.scope,selected?:unknown)=>authorize(owner,(selected??exact) as HeadlessSystemReleasePlanRequest,scope,exact.input.requiredScopes);
  return {...f,built,exact,target,reviewQuery,owners,stepQuery,request,decisions,authority,releaseState:state,authorizeStep,
    prepare:(documents=f.platform)=>prepareStructuredHeadlessPlanStepWithSystemReleases(documents,stepQuery,authorizeStep,owners,Date.now,kind==="Managed"?"stable-reads":"serialized-owner"),
    run:(prepared:NonNullable<Awaited<ReturnType<typeof prepareStructuredHeadlessPlanStepWithSystemReleases>>>)=>runPreparedHeadlessSystemRelease({prepared,request,canUse:async(owner?:StructuredDocumentStore)=>{
      if(owner)assert.equal(owner.runInOwnedTransaction,undefined);return state.channel&&f.state.allowed&&current();}})};
}
for(const [kind,storage,mode,channel]of [["Desktop","Core","whole-plan","app-popup"],["Desktop","SQLite","each-change","authenticated-chat"],
  ["Managed","Core","each-change","app-popup"],["Managed","SQLite","whole-plan","authenticated-chat"]] as const)
test(`${kind}/${storage} verifies and publishes only its exact ${mode}/${channel} release, replays its receipt and respects withdrawal`,async t=>{
  const f=await fixture(t,kind,storage,mode,channel);
  try{
    const writes=f.state.writes,resolves=f.state.resolves;
    for(const prepare of [prepareStructuredHeadlessPlanStep,prepareStructuredHeadlessPlanStepWithSystemTests])assert.equal(await prepare(f.platform,f.stepQuery,f.authorizeStep),undefined);
    const prepared=await f.prepare();assert.ok(prepared);assert.equal(f.releaseState.reads,0);
    const first=await f.run(prepared);assert.ok(first.result.ok,JSON.stringify(first.result));assert.equal(first.result.value.kind,"committed");assert.ok("operation" in first.result.value);assert.equal(first.result.value.operation,"systems.approve-release");
    const release=await f.repository.readRelease(f.scope.workspaceId,f.exact.input.releaseId);assert.ok(release);assert.equal(release.approvedBy,f.scope.principalId);
    assert.deepEqual(release.artifacts,[...f.built.outputArtifacts,...f.built.evidenceArtifacts]);assert.equal(f.releaseState.reads,release.artifacts.length);
    let unguarded=0;assert.equal(await prepared.publishIfCurrent(()=>{unguarded++;return true;}),false);assert.equal(unguarded,0);
    let replies=0;assert.ok("publishIfCurrent" in first&&await first.publishIfCurrent!(()=>{replies++;return true;}));assert.equal(replies,1);
    const again=await f.prepare();assert.ok(again);const replay=await f.run(again);assert.ok(replay.result.ok);assert.equal(replay.result.value.kind,"replayed");assert.equal(f.releaseState.reads,release.artifacts.length);
    assert.equal((await f.repository.listReleases(f.scope.workspaceId)).length,1);assert.equal(f.state.writes,writes);assert.equal(f.state.resolves,resolves);
    const revoked=await f.decisions.decide({fingerprint:f.target.fingerprint,expectedRevision:2,decision:{kind:"revoke"}},f.host,f.scope,f.authority);assert.ok(revoked.ok);
    assert.equal(await f.prepare(),undefined);assert.equal((await f.run(prepared)).result.ok,false);
    assert.equal(await prepared.publishIfCurrent(()=>{replies++;return true;}),false);assert.equal(replies,1);
  }finally{await f.cleanup();}
});

for(const scenario of ["corrupt-bytes","stale-build","permission-loss","receipt-write","unowned-existing-release","changed-saved-body"] as const)
test(`original release publication denies ${scenario} without inventing causal evidence or changing earlier releases`,async t=>{
  const f=await fixture(t,"Desktop","Core","whole-plan","app-popup");
  try{
    let documents=f.platform;
    if(scenario==="corrupt-bytes"){const key=f.objects.keys().next().value;assert.ok(key);const bytes=f.objects.get(key)!.slice();bytes[0]^=1;f.objects.set(key,bytes);}
    if(scenario==="stale-build")await f.repository.updateBuild({...f.built,revision:f.built.revision+1},f.built.revision);
    if(scenario==="permission-loss")f.releaseState.onRead=()=>{f.state.allowed=false;};
    if(scenario==="unowned-existing-release"){
      const prior=await new ApproveSystemReleaseUseCase(f.repository,f.artifacts,f.build.hasher).execute({workspaceId:f.scope.workspaceId,buildId:f.built.buildId,
        expectedLockDigest:f.built.lockDigest!,releaseId:f.exact.input.releaseId,actorId:f.scope.principalId});assert.ok(prior.ok);
    }
    const priorRelease=await f.repository.readRelease(f.scope.workspaceId,f.exact.input.releaseId);
    if(scenario==="receipt-write"||scenario==="changed-saved-body"){
      const base=f.platform,wrap=(store:StructuredDocumentStore):StructuredDocumentStore=>({...store,forOrganization:id=>wrap(store.forOrganization(id)),
        async writeDocument<T>(n:string,k:string,v:T,o?:Parameters<StructuredDocumentStore["writeDocument"]>[3]){
          if(scenario==="receipt-write"&&n==="headless/system-builder/system-release-receipts")throw Error("Synthetic receipt failure.");
          const value=await store.writeDocument(n,k,v,o);
          if(scenario==="changed-saved-body"&&n==="system-build/releases"){
            const row=await store.readDocument<SystemRelease>(n,k);assert.ok(row);
            await store.writeDocument(n,k,{...row.value,compatibility:{...row.value.compatibility,hostApiVersion:"99.0.0"}},{expectedRevision:row.revision});
          }return value;
        },
        runInTransaction:work=>store.runInTransaction(owner=>work(wrap(owner)))});
      documents={...wrap(base),runInOwnedTransaction:(work,before)=>base.runInOwnedTransaction!(owner=>work(wrap(owner)),before)};
    }
    const prepared=await f.prepare(documents);assert.ok(prepared);const result=await f.run(prepared);assert.equal(result.result.ok,false);
    assert.deepEqual(await f.repository.readRelease(f.scope.workspaceId,f.exact.input.releaseId),priorRelease);
    assert.equal((await f.documents.listDocuments("headless/system-builder/system-release-receipts")).length,0);
    if(scenario==="stale-build")assert.equal(f.releaseState.reads,0);
  }finally{await f.cleanup();}
});

for(const [kind,storage]of [["Desktop","Core"],["Managed","SQLite"]] as const)for(const held of [false,true])
test(`${kind} final channel grant loss ${held?"during held record verification":"after run"} prevents every send`,async t=>{
  const f=await fixture(t,kind,storage,"whole-plan","app-popup");
  try{
    const prepared=await f.prepare();assert.ok(prepared);const reply=await f.run(prepared);assert.ok(reply.result.ok);assert.ok("publishIfCurrent" in reply);
    let sends=0,release=()=>{};
    const pause=new Promise<void>(resolve=>{release=resolve;});let reached=()=>{};const reading=new Promise<void>(resolve=>{reached=resolve;});
    if(held)f.releaseState.onRecordRead=async()=>{reached();await pause;};else f.releaseState.channel=false;
    const pending=reply.publishIfCurrent!(()=>{sends++;return true;});
    if(held){await reading;f.releaseState.channel=false;release();}
    assert.equal(await pending,false);assert.equal(sends,0);assert.equal(f.state.allowed,true);assert.equal(f.state.current,true);
    f.releaseState.channel=true;assert.equal(await reply.publishIfCurrent!(()=>{sends++;return true;}),false);assert.equal(sends,0);
  }finally{await f.cleanup();}
});

for(const storage of ["Core","SQLite"] as const)
test(`${storage} post-write policy withdrawal rolls back original release, receipt and shared quota`,async t=>{
  const f=await fixture(t,"Desktop",storage,"whole-plan","app-popup");
  try{
    const before=await f.documents.listDocuments("headless/system-builder/counts"),base=f.platform;
    const wrap=(store:StructuredDocumentStore):StructuredDocumentStore=>({...store,forOrganization:id=>wrap(store.forOrganization(id)),
      async writeDocument<T>(n:string,k:string,v:T,o?:Parameters<StructuredDocumentStore["writeDocument"]>[3]){
        const value=await store.writeDocument(n,k,v,o);if(n==="headless/system-builder/counts")f.state.allowed=false;return value;},
      runInTransaction:work=>store.runInTransaction(owner=>work(wrap(owner)))});
    const documents:StructuredDocumentStore={...wrap(base),runInOwnedTransaction:(work,before)=>base.runInOwnedTransaction!(owner=>work(wrap(owner)),before)};
    const prepared=await f.prepare(documents);assert.ok(prepared);assert.equal((await f.run(prepared)).result.ok,false);assert.equal(f.state.current,true);
    assert.equal(await f.repository.readRelease(f.scope.workspaceId,f.exact.input.releaseId),undefined);
    assert.equal((await f.documents.listDocuments("headless/system-builder/system-release-receipts")).length,0);
    assert.deepEqual(await f.documents.listDocuments("headless/system-builder/counts"),before);
  }finally{await f.cleanup();}
});

test("modified immutable record bodies cannot borrow a causal receipt; JSONB key order remains compatible",async t=>{
  const f=await fixture(t,"Desktop","Core","whole-plan","app-popup");
  try{
    const prepared=await f.prepare();assert.ok(prepared);const first=await f.run(prepared);assert.ok(first.result.ok);assert.ok("publishIfCurrent" in first);
    const key=`${f.scope.workspaceId}/${f.exact.input.releaseId}`,namespace="system-build/releases",original=(await f.documents.readDocument<SystemRelease>(namespace,key))!.value;
    for(const changed of [{...original,artifacts:[]},{...original,lock:{...original.lock,toolchainProfile:"changed"}},
      {...original,compatibility:{...original.compatibility,hostApiVersion:"99.0.0"}},{...original,approvedAt:"2026-12-01T00:00:00.000Z"}]){
      const prior=await f.documents.readDocument(namespace,key);assert.ok(prior);await f.documents.writeDocument(namespace,key,changed,{expectedRevision:prior.revision});
      const next=await f.prepare();assert.ok(next);assert.equal((await f.run(next)).result.ok,false);
      let sends=0;assert.equal(await first.publishIfCurrent!(()=>{sends++;return true;}),false);assert.equal(sends,0);
      const updated=await f.documents.readDocument(namespace,key);assert.ok(updated);await f.documents.writeDocument(namespace,key,original,{expectedRevision:updated.revision});
    }
    function reordered(value:unknown):unknown{if(Array.isArray(value))return value.map(reordered);if(value&&typeof value==="object")return Object.fromEntries(Object.entries(value).reverse().map(([key,item])=>[key,reordered(item)]));return value;}
    const prior=await f.documents.readDocument(namespace,key);assert.ok(prior);await f.documents.writeDocument(namespace,key,reordered(original),{expectedRevision:prior.revision});
    const replay=await f.prepare();assert.ok(replay);assert.ok((await f.run(replay)).result.ok);
  }finally{await f.cleanup();}
});
