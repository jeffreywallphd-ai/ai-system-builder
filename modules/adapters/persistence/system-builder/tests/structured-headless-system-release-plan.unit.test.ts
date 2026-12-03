import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import test from "node:test";
import {guidedBuildFixture} from "../../../../hosts/shared/composition/tests/headless-system-build-execution.fixture";
import {composeHeadlessSystemLifecycleInputs} from "../../../../hosts/shared/composition/headlessSystemLifecycleInputs";
import {createOwnedSystemReleaseReviewValidation, type ResolveSystemReleasePreparation} from "../../../../hosts/shared/composition/headlessSystemReleasePlans";
import {composeDesktopHeadlessPlanReview} from "../../../../hosts/desktop/composition/composeDesktopHeadlessPlanReview";
import {composeManagedHeadlessPlanReview} from "../../../../hosts/server/composition/composeManagedHeadlessPlanReview";
import {createLocalWorkspaceRepository} from "../../workspace";
import {createStructuredSystemBuildRepository} from "../../system-build";
import {WorkspaceAssetAccessService} from "../../../../application/services/asset/workspace-asset-access.service";
import {PrepareSystemReleaseUseCase} from "../../../../application/use-cases/system-build/system-build-use-cases";
import {PrepareHeadlessSystemReleaseUseCase} from "../../../../application/use-cases/system-build/headless-system-release-preparation.use-case";
import {composeDesktopWorkspaceAuthorization} from "../../../../hosts/desktop/composition/composeDesktopWorkspaceAuthorization";
import {HeadlessBuildPlanReviewUseCase} from "../../../../application/use-cases/system-builder/headless-build-plan-review.use-case";
import {createStructuredHeadlessPlanReviewRepository,createStructuredHeadlessStoredPlanReviewRepository,readStructuredApprovedPlan,
  readStructuredHeadlessPlanModelPermission} from "../createStructuredHeadlessPlanReviewRepository";
import {prepareStructuredHeadlessPlanStep,prepareStructuredHeadlessPlanStepWithSystemTests} from "../createStructuredHeadlessPlanStepOperationStore";
import {HEADLESS_CONTRACT_VERSION,parseHeadlessBuildPlanProposal,readHeadlessPlanReviewAgentRequest,readDesktopPlanApprovalView,readManagedBrowserPlanApprovalValue,
  type HeadlessSystemReleasePreparationRequest,type HeadlessSystemReleasePlanRequest} from "../../../../contracts/headless";

const matrix=[{kind:"Desktop",storage:"Core",mode:"whole-plan",channel:"app-popup"},
  {kind:"Desktop",storage:"SQLite",mode:"each-change",channel:"authenticated-chat"},
  {kind:"Managed",storage:"Core",mode:"each-change",channel:"app-popup"},
  {kind:"Managed",storage:"SQLite",mode:"whole-plan",channel:"authenticated-chat"}] as const;
for(const {kind,storage,mode,channel} of matrix)
test(`${kind}/${storage} reproduces an original release in the owned ledger and preserves ${mode}/${channel} decisions`,async t=>{
  const f=await guidedBuildFixture(t,kind,storage);
  try {
    const started=await f.execution.runApproved(f.effect,()=>f.state.current);assert.equal(started.kind,"started");if(!("reference" in started))return;
    await f.execution.waitForIdle();const built=await f.repository.readBuild(f.scope.workspaceId,started.reference.buildId as never);assert.ok(built?.lock);assert.equal(built.status,"succeeded");
    const query:HeadlessSystemReleasePreparationRequest={version:HEADLESS_CONTRACT_VERSION,operation:"systems.prepare-release",input:{
      hostIncarnationId:f.host,workspaceId:f.scope.workspaceId,systemId:built.systemId,revisionId:built.systemRevisionId,buildId:built.buildId,
      buildRevision:built.revision,lockDigest:built.lockDigest!,idempotencyKey:randomUUID()}};
    let validations=0;
    const factory:ResolveSystemReleasePreparation=(owner,scope)=>{
      const documents=owner.forOrganization(scope.organizationId),workspaces=createLocalWorkspaceRepository({documents,rootDirectory:f.base.rootDirectory}),
        authorization=composeDesktopWorkspaceAuthorization({documents:owner,localIdentity:f.identity}),
        access=new WorkspaceAssetAccessService({workspaceRepository:workspaces,workspaceAuthorization:authorization});
      return new PrepareHeadlessSystemReleaseUseCase({organizationId:scope.organizationId,workspaceAccess:access,
        releaseAccess:{async authorize(id,scopes){const workspace=await workspaces.readWorkspace(id);assert.ok(workspace);
          await authorization.authorizeWorkspaceOperation({workspace,operation:"headless.systems.prepare-release",requiredScopes:scopes});return f.state.allowed;}},
        resourceAccess:{async authorize(){assert.ok(f.state.allowed);}},
        getInputs:authorizeResource=>composeHeadlessSystemLifecycleInputs({documents,definitionDocuments:kind==="Managed"?owner:documents,
          rootDirectory:f.base.rootDirectory,workspaceAccess:access,profile:f.profile,authorizeResource}),
        getPreparation:()=>new PrepareSystemReleaseUseCase(createStructuredSystemBuildRepository(documents),f.build.hasher),
        digest:value=>createHash("sha256").update(value).digest("hex")});
    };
    const prepared=await factory(f.platform,f.scope,undefined as never,()=>f.state.current).execute(query,{hostIncarnationId:f.host,clientId:f.registeredClientId,
      context:{organizationId:f.scope.organizationId,principalId:f.scope.principalId,workspaceId:f.scope.workspaceId},isCurrent:()=>f.state.current,stillAllowed:async()=>f.state.allowed});
    assert.ok(prepared.ok,JSON.stringify(prepared));const value=prepared.value;
    const exact:HeadlessSystemReleasePlanRequest={...value.proposal.request,input:{...value.proposal.request.input,buildRevision:query.input.buildRevision,
      destination:value.destination,compatibility:value.compatibility,requiredScopes:value.requiredScopes,summary:value.summary,recordedTest:value.recordedTest}};
    const {hostIncarnationId,workspaceId,...input}=exact.input,proposal={hostIncarnationId,workspaceId,steps:[{operation:exact.operation,...input}]},
      caps={allowLocalFileSave:false,allowSystemReleases:true},parsed=parseHeadlessBuildPlanProposal(proposal,f.host,caps);assert.ok(parsed.ok);
    const target={...f.effect.target,fingerprint:createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex")},
      current=()=>f.state.current,reviewQuery={target,isCurrent:current};
    const validate=createOwnedSystemReleaseReviewValidation(async(owner,request,scope,scopes)=>{
      validations++;assert.equal(owner.runInOwnedTransaction,undefined);assert.equal(owner.organizationId,undefined);assert.deepEqual(scope,target.scope);
      assert.deepEqual(request,exact);assert.deepEqual(scopes,value.requiredScopes);return f.state.allowed;
    },factory,current);
    const options:Parameters<typeof createStructuredHeadlessPlanReviewRepository>=[f.platform,async()=>f.state.allowed,Date.now];options[24]={allowNew:true,allowStored:true,validate};
    const reviews=createStructuredHeadlessPlanReviewRepository(...options),before={objects:f.objects.size,writes:f.state.writes,resolves:f.state.resolves};
    const submitted=await reviews.propose({...reviewQuery,proposal});assert.ok(submitted.ok,JSON.stringify(submitted));assert.ok(validations>=2);
    assert.equal(submitted.snapshot.preview.version,"aisb-build-plan-preview-v22");
    const selection={workspaceId,registeredClientId:f.registeredClientId,fingerprint:target.fingerprint},
      popup={selection,viewId:randomUUID(),preview:submitted.snapshot.preview,state:{fingerprint:target.fingerprint,...submitted.snapshot.state}};
    assert.equal(readDesktopPlanApprovalView(popup,selection),undefined);assert.ok(readDesktopPlanApprovalView(popup,selection,caps));
    const browser={operation:"open" as const,selection,document:{hostIncarnationId:f.host,workspaceId,windowId:randomUUID(),uiIncarnationId:randomUUID()}};
    assert.equal(readManagedBrowserPlanApprovalValue(browser,popup),undefined);assert.ok(readManagedBrowserPlanApprovalValue(browser,popup,caps));
    for(const patch of [{effect:"saved-system-write"},{modelCalls:1},{externalProviderCalls:"required"},{executionReadiness:"ready"},{requiredScopes:["workspace:read"]},
      {input:{...input,destination:{kind:"external",workspaceId}}}]) {
      const forged={...popup,preview:{...popup.preview,steps:[{...popup.preview.steps[0],...patch}]}};
      assert.equal(readDesktopPlanApprovalView(forged,selection,caps),undefined);assert.equal(readManagedBrowserPlanApprovalValue(browser,forged,caps),undefined);
    }
    const wire={version:HEADLESS_CONTRACT_VERSION,operation:"plan.submit",input:{...proposal,fingerprint:target.fingerprint}};
    assert.equal(readHeadlessPlanReviewAgentRequest(wire,f.host).ok,false);const decoded=readHeadlessPlanReviewAgentRequest(wire,f.host,caps);assert.ok(decoded.ok);
    const decision=mode==="whole-plan"?{kind:"approve" as const,mode}:{kind:"approve" as const,mode,step:1};
    const useCase=new HeadlessBuildPlanReviewUseCase(reviews,Date.now),authority={organizationId:f.scope.organizationId,principalId:f.scope.principalId,channel,isCurrent:current,canDecide:async()=>f.state.allowed};
    const approved=await useCase.decide({fingerprint:target.fingerprint,expectedRevision:1,decision},f.host,target.scope,authority);assert.ok(approved.ok,JSON.stringify(approved));
    assert.deepEqual((await readStructuredApprovedPlan(f.documents,target,2,1))?.requests,parsed.requests);
    assert.equal(await readStructuredHeadlessPlanModelPermission(f.documents,target,true,true,true,true,true),undefined);
    const permission=await readStructuredHeadlessPlanModelPermission(f.documents,target,true,true,true,true,true,true);assert.ok(permission?.requiresArtifactWrite);assert.ok(permission&&"requiresSystemRelease" in permission);
    for(const prepare of [prepareStructuredHeadlessPlanStep,prepareStructuredHeadlessPlanStepWithSystemTests])
      assert.equal(await prepare(f.platform,{...reviewQuery,approvalRevision:2,step:1},async()=>true,Date.now),undefined);
    const disabled=createStructuredHeadlessPlanReviewRepository(f.platform,async()=>true,Date.now);
    assert.deepEqual(await disabled.read(reviewQuery),{ok:false,code:"forbidden"});assert.deepEqual(await disabled.propose({...reviewQuery,proposal}),{ok:false,code:"invalid"});
    assert.deepEqual(await disabled.decide({...reviewQuery,update(){assert.fail("Disabled owner cannot approve a release.");}}),{ok:false,code:"forbidden"});
    const stored:Parameters<typeof createStructuredHeadlessStoredPlanReviewRepository>=[f.platform,async()=>f.state.allowed,Date.now];stored[13]=true;
    assert.ok((await createStructuredHeadlessStoredPlanReviewRepository(...stored).read(reviewQuery)).ok);
    assert.ok((await reviews.propose({...reviewQuery,proposal})).ok);
    // Actual host composers admit this metadata privately; neither gains an executable release path.
    const privateOptions={...f.base,isOpen:current,allowSystemReleases:true,getSystemReleasePreparation:factory};
    const desktop=composeDesktopHeadlessPlanReview({...privateOptions,identity:f.identity}),managed=composeManagedHeadlessPlanReview({...privateOptions,contexts:f.contexts,placement:f.placement});
    const response=kind==="Desktop"?await desktop.execute(decoded.request,f.grant,async()=>f.grant):await managed(decoded.request,f.registration,current);
    assert.ok(response.ok,JSON.stringify(response));
    const stale={...proposal,steps:[{operation:exact.operation,...input,buildRevision:built.revision+1,idempotencyKey:randomUUID()}]},staleParsed=parseHeadlessBuildPlanProposal(stale,f.host,caps);assert.ok(staleParsed.ok);
    const staleTarget={...target,fingerprint:createHash("sha256").update(JSON.stringify(staleParsed.preview)).digest("hex")};
    // The policy sees the altered request; the original preparation must reject its stale source.
    const staleOptions=[...options] as typeof options;staleOptions[24]={allowNew:true,allowStored:true,validate:createOwnedSystemReleaseReviewValidation(async()=>true,factory,current)};
    assert.deepEqual(await createStructuredHeadlessPlanReviewRepository(...staleOptions).propose({target:staleTarget,isCurrent:current,proposal:stale}),{ok:false,code:"stale"});
    const revoked=await useCase.decide({fingerprint:target.fingerprint,expectedRevision:2,decision:{kind:"revoke"}},f.host,target.scope,authority);assert.ok(revoked.ok);
    assert.equal(await readStructuredApprovedPlan(f.documents,target,3,1),undefined);
    f.state.allowed=false;assert.deepEqual(await reviews.read(reviewQuery),{ok:false,code:"forbidden"});f.state.current=false;assert.deepEqual(await reviews.read(reviewQuery),{ok:false,code:"forbidden"});
    assert.deepEqual({objects:f.objects.size,writes:f.state.writes,resolves:f.state.resolves},before);
  }finally{await f.cleanup();}
});
