import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import test from "node:test";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {initializeLocalIdentityProfile} from "../../../../adapters/security/local-identity";
import {createStructuredOrganizationRepositories} from "../../../../adapters/persistence/organization";
import {createLocalWorkspaceRepository} from "../../../../adapters/persistence/workspace";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import {createTenantPlacementConfig} from "../../../../contracts/config";
import type {HeadlessAutomationInvocation} from "../../../../application/ports/headless-automation";
import {originalDelegatedConversationFixture,conversationGate} from "../../../../application/use-cases/conversations/tests/original-delegated-conversation.fixture";
import {composeDesktopHeadlessConversation} from "../../../desktop/composition/composeDesktopHeadlessConversation";
import {composeDesktopWorkspaceAuthorization} from "../../../desktop/composition/composeDesktopWorkspaceAuthorization";
import {composeManagedHeadlessConversation} from "../../../server/composition/composeManagedHeadlessConversation";
import {composeHeadlessConversationRegistration} from "../headlessConversationInvocation";
import type {OrganizationRequestContext} from "../../../../contracts/organization";
import {composeHeadlessHostAutomation} from "../composeHeadlessHostAutomation";
import {captureOriginalHeadlessHostAssembly} from "../originalModelInvocationScope";
import {hostAutomationFixture} from "./headless-host-automation.fixture";

type Mode="root"|"original"|"legacy"|"missing"|"declined"|"async-retain"|"async-factory"|"changed-factory";
async function fixture(managed:boolean,mode:Mode="original") {
  const f=originalDelegatedConversationFixture({allowLegacy:mode==="legacy"});
  const platform=createInMemoryStructuredDocumentStore(),now="2026-12-09T00:00:00.000Z";let sequence=0;
  const identity=await initializeLocalIdentityProfile({documents:platform,organizationDisplayName:"Synthetic organization",
    principalDisplayName:"Synthetic owner",now:()=>now,createId:()=>`conversation.identity.${++sequence}`});
  const workspaceId=createWorkspaceId(f.session.workspaceId),rootDirectory=".";
  const workspaces=createLocalWorkspaceRepository({rootDirectory,documents:platform.forOrganization(identity.organizationId)});
  await workspaces.saveWorkspace({workspaceId,organizationId:identity.organizationId,displayName:"Synthetic workspace",status:"active",createdAt:now,updatedAt:now});
  const repositories=createStructuredOrganizationRepositories(platform);
  const hostIncarnationId="bff225f6-541b-4f54-bdbe-2497b837c0bd",registeredClientId="930313ab-6490-4bff-9bc2-59f4cc8b5ce0";
  assert.ok(isHeadlessHostIncarnationId(hostIncarnationId));
  const input={workspaceId,planId:f.session.sourceExecutionPlanId,planRevision:f.approval.sourcePlanRevision,
    sessionId:f.session.id,snapshotRevision:"snapshot.original",key:"bb3814b3-1c38-43e0-ae3a-24e399c2fbb8",text:"Synthetic question"};
  let hostOpen=true,callerOpen=true;
  let context:OrganizationRequestContext|undefined={organizationId:identity.organizationId,principalId:identity.principalId,requestId:"request.original"};
  const fingerprint=(value:string)=>createHmac("sha256","synthetic-public-test-key").update(value).digest("hex");
  const sessions=f.memory.ports.sessionRepository;
  let preparedReads = 0, deniedRead = 0;
  const workflow={async prepare(){const snapshot = ++preparedReads === deniedRead ? "snapshot.changed" : input.snapshotRevision;
    return {ok:true as const,value:{profile:{profileId:"builtin.workflow.conversation@1.0.0",
    source:{kind:"reviewed-execution-plan" as const,sourceId:input.planId,sourceRevision:input.planRevision},
    title:"Controlled conversation" as const,availability:"available" as const,blockers:[]},snapshotRevision:snapshot,
    approvedSessionIds:[input.sessionId],actions:[]}};}};
  const retained:HeadlessAutomationInvocation<unknown>[]=[];
  const retainOriginalInvocation=(invocation:HeadlessAutomationInvocation<unknown>)=>{
    assert.equal(f.calls.lookup+f.calls.context+f.calls.prepare+f.calls.invoke,0,"Register before original application or model effects.");
    retained.push(invocation);
    if(mode==="changed-factory")Object.defineProperty(f.useCase,"prepareOriginalDelegatedConversationInvocation",{value:()=>undefined,configurable:true});
    return mode==="declined"?false:mode==="async-retain"?Promise.resolve(true) as never:true;
  };
  if(mode==="missing")Object.defineProperty(f.useCase,"prepareOriginalDelegatedConversationInvocation",{value:undefined});
  if(mode==="async-factory")Object.defineProperty(f.useCase,"prepareOriginalDelegatedConversationInvocation",{value:async()=>undefined});
  const assembly = mode === "root" ? (() => {
    const base = hostAutomationFixture(platform);
    Object.defineProperty(base.options.host, "hostIncarnationId", {value: hostIncarnationId});
    return composeHeadlessHostAutomation({...base.options, catalog: {managed, enablePlanReview: true, enableConversation: false,
      async forward() { assert.fail("Paired conversation must use only the captured private forward."); } }});
  })() : undefined;
  const boundRoot = assembly && captureOriginalHeadlessHostAssembly({headlessHostAutomation:{assembly,registeredClientId}},platform);
  boundRoot?.bindOriginalOwners({isCurrent:()=>hostOpen,async observeOriginalSettlement(){return true;}});
  const rootConversation = boundRoot?.createRootExternalConversation();
  if (mode === "root") assert.ok(assembly && boundRoot && rootConversation);
  let afterRootDelivery = async () => {};
  const observedRoot = rootConversation && Object.freeze({...rootConversation, async run(...args: Parameters<typeof rootConversation.run>) {
    const result = await rootConversation.run(...args);
    if (result.ok) await afterRootDelivery();
    return result;
  }});
  const selected=mode==="legacy"?{}:observedRoot && boundRoot ? {rootConversation:observedRoot,
    retainOriginalInvocation: boundRoot.originals.retainOriginalInvocation.bind(boundRoot.originals)} : {retainOriginalInvocation};
  const registration={purpose:"agent" as const,organizationId:identity.organizationId,principalId:identity.principalId,
    registeredClientId,isCurrent:()=>callerOpen};
  const grant={...registration,conversation:true as const,operations:[],workspaceIds:[workspaceId] as const};
  const readRole=async()=>{const member=await repositories.memberships.readMembership(identity);return member?.status==="active"?member.role:undefined;};
  const managedHost=managed?composeManagedHeadlessConversation({hostIncarnationId,platform,rootDirectory,placement:createTenantPlacementConfig(),
    contexts:{getCurrentOrganizationContext:()=>context},keys:{async getOrCreate(){return {fingerprint,isCurrent:async()=>true};},async replace(){},async disable(){}},
    getWorkflowMetadata:()=>workflow,readRole,openOriginalServices:()=>({sessions,submit:f.useCase}),isHostCurrent:()=>hostOpen,...selected}):undefined;
  const desktopHost=!managed?composeDesktopHeadlessConversation({hostIncarnationId,identity,platformDocuments:platform,rootDirectory,workspaces,
    authorization:composeDesktopWorkspaceAuthorization({documents:platform,localIdentity:identity}),workflows:workflow,sessions,submit:f.useCase,
    readRole,isOpen:()=>hostOpen,...selected}):undefined;
  const execute=(request=input)=>managedHost?managedHost.execute(request,registration,()=>callerOpen):desktopHost!.execute(request,
    {grant,currentGrant:async()=>callerOpen?grant:undefined,fingerprint});
  return {...f,retained,execute,input,hostIncarnationId,assembly,rootConversation,registeredClientId,identity,
    async drain(){await (managedHost??desktopHost!).drain();},
    denyPrepareInsideRoot(){deniedRead=preparedReads+2;},
    withdrawAtRootDelivery(){afterRootDelivery=async () => {
      await waitFor(() => f.calls.invoke === 1);
      const member = await repositories.memberships.readMembership(identity);
      assert.ok(member);
      await repositories.memberships.saveMembership({...member,status:"suspended"});
    };},
    expire(){callerOpen=false;context=undefined;},stop(){hostOpen=false;(managedHost??desktopHost!).stopAdmission();}};
}
async function waitFor(check:()=>boolean){for(let n=0;n<100&&!check();n++)await new Promise<void>(r=>setImmediate(r));assert.ok(check());}

for(const managed of [false,true]) {
  const label=managed?"Managed":"Desktop";
  test(`${label} paired approved turns keep the shared original Root lane and passive replay`, async () => {
    const f = await fixture(managed, "root");
    const shared = f.assembly, external = f.rootConversation;
    assert.ok(shared && external);
    const tool = "aisb_send_approved_turn";
    assert.equal(shared.broker.listTools().some(row => row.name === tool), false);
    assert.equal(shared.broker.describe({toolNames:[tool],guideIds:[]}), undefined);
    const unrelated = await shared.broker.call({name: tool, argumentsJson: JSON.stringify({...f.input,hostIncarnationId:f.hostIncarnationId})},
      {signal:new AbortController().signal,isCurrent:()=>true});
    assert.equal(unrelated.kind, "not-dispatched");
    assert.equal(f.calls.invoke, 0);
    f.state.runtimeWait = conversationGate();
    try {
      assert.deepEqual(await f.execute({...f.input,snapshotRevision:"snapshot.stale"}), {ok:false,code:"headless.forbidden"});
      const result = await f.execute();
      assert.equal(result.ok, true, JSON.stringify(result));
      await waitFor(()=>f.calls.invoke===1);
      assert.equal(await external.observeOriginalSettlement(), false);
      assert.deepEqual(await f.execute(), result, "The exact existing handle can replay during original native work.");
      assert.deepEqual(await f.execute({...f.input,text:"Different synthetic question"}), {ok:false,code:"headless.idempotency-conflict"});
      assert.equal((await f.execute({...f.input,key:"08e81b45-1ab5-4cb0-9a68-2313c5aa9fcd"})).ok,false);
      assert.equal(f.calls.invoke, 1);
      const other = await shared.admission.acquire({organizationId:f.identity.organizationId,principalId:f.identity.principalId,
        workspaceId:f.input.workspaceId,registeredClientId:f.registeredClientId,hostIncarnationId:f.hostIncarnationId,
        automationId:"5e711266-0193-4c27-98b5-fe6bd4289660",isCurrent:()=>true});
      assert.equal(other.kind,"busy");
      f.expire();
      assert.equal((await f.execute()).ok,false,"Withdrawn delivery cannot read the same handle.");
      assert.equal(await external.observeOriginalSettlement(),false,"Withdrawal does not release original native custody.");
    } finally {
      f.state.runtimeWait.release();
      f.state.physical = true;
      await f.drain();
      assert.equal(await external.observeOriginalSettlement(), true);
      external.closeAdmission();
    }
  });
  test(`${label} a definite refusal after Root entry retires only the empty original frame`, async () => {
    const f = await fixture(managed, "root");
    const external = f.rootConversation;
    assert.ok(external);
    try {
      f.denyPrepareInsideRoot();
      assert.deepEqual(await f.execute(), {ok:false,code:"headless.forbidden"});
      assert.equal(f.calls.prepare + f.calls.invoke + f.calls.ordinary, 0);
      assert.equal(await external.observeOriginalSettlement(),true);
      const next = await f.execute();
      assert.equal(next.ok,true,"A known empty frame leaves the same key available for a newly authorized turn.");
      await waitFor(() => f.calls.invoke === 1);
    } finally {
      f.state.physical = true;
      await f.drain();
      external.closeAdmission();
    }
  });
  test(`${label} workspace withdrawal before Root delivery suppresses the admitted handle`, async () => {
    const f = await fixture(managed, "root");
    const external = f.rootConversation;
    assert.ok(external);
    f.state.runtimeWait = conversationGate();
    f.withdrawAtRootDelivery();
    try {
      assert.deepEqual(await f.execute(), {ok:false,code:"headless.forbidden"});
      assert.equal(f.calls.invoke,1);
      assert.equal(await external.observeOriginalSettlement(),false);
      assert.equal((await f.execute()).ok,false);
    } finally {
      f.state.runtimeWait.release();
      f.state.physical = true;
      await f.drain();
      external.closeAdmission();
    }
  });
  test(`${label} registers actual original submit before effects and retains native work after reply/background close`,async()=>{
    const f=await fixture(managed);f.state.runtimeWait=conversationGate();
    const response=await f.execute();assert.equal(response.ok,true);await waitFor(()=>f.calls.invoke===1);
    assert.equal(f.retained.length,1);assert.equal(await f.retained[0].isSettled(),false);
    f.state.runtimeWait.release();await f.drain();assert.equal(f.memory.stores.responses.size,1);
    assert.equal(await f.retained[0].isSettled(),false);
    f.state.physical=true;assert.equal(await f.retained[0].isSettled(),true);
    const before={...f.calls};assert.equal((await f.execute()).ok,true);assert.deepEqual(f.calls,before,"Replay does not invoke another original or native task.");
  });
  test(`${label} caller closure cannot retire the original runtime or disclose a fresh saved handle`,async()=>{
    const f=await fixture(managed);f.state.runtimeWait=conversationGate();
    assert.equal((await f.execute()).ok,true);await waitFor(()=>f.calls.invoke===1);f.expire();
    f.state.runtimeWait.release();await f.drain();assert.equal(await f.retained[0].isSettled(),false);
    assert.equal((await f.execute()).ok,false);f.state.physical=true;
    assert.equal(await f.retained[0].isSettled(),true);assert.equal(f.calls.invoke,1);assert.equal(f.calls.ordinary,0);
  });
  test(`${label} absent selection preserves ordinary submit`,async()=>{
    const f=await fixture(managed,"legacy");assert.equal((await f.execute()).ok,true);await f.drain();
    assert.equal(f.retained.length,0);assert.equal(f.calls.ordinary,1);assert.equal(f.calls.prepare,0);
  });
  for(const mode of ["missing","declined","async-retain","async-factory","changed-factory"] as const)
  test(`${label} selected ${mode} refuses before original effects without fallback`,async()=>{
    const f=await fixture(managed,mode);const result=await f.execute();await f.drain();assert.equal(result.ok,false);
    assert.equal(f.calls.lookup+f.calls.context+f.calls.prepare+f.calls.invoke+f.calls.ordinary,0);
  });
}

test("original host registration rejects active or inherited selection without property hooks",()=>{
  let hooks=0;
  assert.throws(()=>composeHeadlessConversationRegistration({get retainOriginalInvocation():never{hooks++;throw new Error("No getter.");}}));
  assert.throws(()=>composeHeadlessConversationRegistration(Object.create({retainOriginalInvocation:()=>true})));
  assert.equal(hooks,0);
});
