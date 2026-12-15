import assert from "node:assert/strict";
import {test,type TestContext} from "node:test";
import {createHash,randomUUID} from "node:crypto";
import {HEADLESS_CONTRACT_VERSION as version,HEADLESS_READ_OPERATIONS,parseHeadlessBuildPlanProposal} from "../../../../contracts/headless";
import {createStructuredOrganizationRepositories} from "../../../../adapters/persistence/organization";
import {createLocalWorkspaceRepository} from "../../../../adapters/persistence/workspace";
import {ORGANIZATION_ROLE_CAPABILITIES} from "../../../../application/services/security/organization-role-capabilities";
import type {SecurityScope} from "../../../../contracts/security";
import {imageToolFixture,type ImageToolFixtureAssembly} from "../../../shared/composition/tests/headless-image-tool-actions.fixture";
import {hostAutomationFixture} from "../../../shared/composition/tests/headless-host-automation.fixture";
import {composeHeadlessHostAutomation} from "../../../shared/composition/composeHeadlessHostAutomation";
import {captureOriginalHeadlessHostAssembly} from "../../../shared/composition/originalModelInvocationScope";
import {composeDesktopHeadlessImageConnection} from "../composeDesktopHeadlessImageConnection";
import type {DesktopHeadlessAuthoringWireGrant} from "../../../../adapters/transport/headless-loopback";
import {DESKTOP_HEADLESS_MAX_ACTIVE_REQUESTS} from "../../../../adapters/transport/headless-loopback/startDesktopHeadlessLoopback";
import {composeDesktopHeadlessImageSources} from "../composeDesktopHeadlessImageSources";

/** Source classification reads the actual approved-plan, organization and
 * workspace stores. No source getter, checkpoint inspection, native owner or
 * broker invocation may be created just to choose the correct execution path. */
async function fixture(t:TestContext,storage:"Core"|"SQLite",assemble?:ImageToolFixtureAssembly) {
  const f=await imageToolFixture(t,storage,undefined,assemble),scope=f.f.effect.target.scope,at=f.model.createdAt;
  const organizations=createStructuredOrganizationRepositories(f.f.documents);
  await organizations.organizations.saveOrganization({organizationId:scope.organizationId,displayName:"Synthetic",status:"active",createdAt:at,updatedAt:at});
  await organizations.memberships.saveMembership({organizationId:scope.organizationId,principalId:scope.principalId,role:"owner",status:"active",createdAt:at,updatedAt:at});
  await createLocalWorkspaceRepository({rootDirectory:f.directory,documents:f.f.scoped}).saveWorkspace({workspaceId:scope.workspaceId,
    organizationId:scope.organizationId,displayName:"Synthetic",status:"active",createdAt:at,updatedAt:at});
  const state={current:true,retains:0,sources:0};
  const source=composeDesktopHeadlessImageSources({hostIncarnationId:f.target.hostIncarnationId,documents:f.f.documents,rootDirectory:f.directory,
    identity:{...scope,principalDisplayName:"Synthetic",createdAt:at,updatedAt:at},now:()=>f.f.state.time,isCurrent:()=>state.current,
    originals:{retainOriginalInvocation(){state.retains++;assert.fail("Metadata classification cannot mint a native invocation.");}},
    async getSources(){state.sources++;assert.fail("Metadata classification cannot load image services.");}});
  const request={version,operation:"plan.run-step" as const,input:{...f.target,fingerprint:f.startInput.fingerprint,
    approvalRevision:f.startInput.approvalRevision,step:1}};
  return {...f,scope,state,source,request,async finish(){source.closeAdmission();await source.waitForOperations();}};
}
for(const storage of ["Core","SQLite"] as const)test(`${storage}: classify only an exact approved image or ordinary step without loading a source`,async t=>{
  const f=await fixture(t,storage);
  const ownerScopes=ORGANIZATION_ROLE_CAPABILITIES.owner as SecurityScope[],before=[...ownerScopes];
  try {
    ownerScopes.splice(ownerScopes.indexOf("model:read"),1);
    assert.equal(await f.source.classify(f.request,f.scope,()=>true),"generation","Classification cannot borrow ModelRead.");
    const proposal={...f.target,steps:[{operation:"systems.create",idempotencyKey:randomUUID(),name:"Synthetic ordinary system",
      templateId:"reference.secured-data-review@1.0.0"}]};
    const parsed=parseHeadlessBuildPlanProposal(proposal,f.target.hostIncarnationId,{allowLocalFileSave:false});assert.ok(parsed.ok);
    const fingerprint=createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
    assert.ok((await f.plans.propose({target:{...f.f.effect.target,fingerprint},proposal,isCurrent:()=>true})).ok);
    assert.ok((await f.decide(fingerprint)).ok);
    assert.equal(await f.source.classify({...f.request,input:{...f.request.input,fingerprint}},f.scope,()=>true),"other");
    for(const request of [{...f.request,input:{...f.request.input,approvalRevision:99}},
      {...f.request,input:{...f.request.input,fingerprint:"a".repeat(64)}},{...f.request,input:{...f.request.input,step:2}}])
      assert.equal(await f.source.classify(request,f.scope,()=>true),undefined,"A refusal is never ordinary delegation.");
    assert.equal(await f.source.classify(f.request,{...f.scope,registeredClientId:randomUUID()},()=>true),undefined);
    assert.equal(f.state.sources+f.state.retains+f.app.native.submissions,0);
  } finally {ownerScopes.splice(0,ownerScopes.length,...before);await f.finish();}
});
test("classification rechecks a closing Root before any metadata or source handoff",async t=>{
  const f=await fixture(t,"Core");
  try {
    const selected=await f.source.classify(f.request,f.scope,()=>{f.state.current=false;return true;});
    assert.equal(selected,undefined);assert.equal(f.state.sources+f.state.retains+f.app.native.submissions,0);
  } finally {await f.finish();}
});
test("classification captures nested Node data before portable reflection",async t=>{
  const f=await fixture(t,"Core");
  try {
    let hooks=0;
    const proxy=(value:object)=>new Proxy(value,{ownKeys(){hooks++;throw Error("Never reflect nested Proxy data");}});
    const active=Object.defineProperty({...f.request.input},"fingerprint",{get(){hooks++;throw Error("Never read nested accessors");},enumerable:true});
    for(const request of [{...f.request,input:proxy(f.request.input)}, {...f.request,input:active},
      {...f.request,transient:proxy({prompt:"Synthetic"})}])assert.equal(await f.source.classify(request,f.scope,()=>true),undefined);
    assert.equal(hooks,0);assert.equal(f.state.sources+f.state.retains+f.app.native.submissions,0);
  } finally {await f.finish();}
});

/** Actual private Root factory, broker, lane, approved-plan and image family.
 * Source loading and original native retirement are declared controlled seams;
 * this does not qualify installed Desktop transport or physical cleanup. */
async function connectionFixture(t:TestContext,storage:"Core"|"SQLite"="Core") {
  let target!:Awaited<ReturnType<typeof fixture>>,createNative!:Parameters<typeof composeDesktopHeadlessImageConnection>[0]["createNative"];
  const state={open:true,registration:true,delivery:true,refreshes:0};
  const assemble:ImageToolFixtureAssembly=({documents,host,scope})=>{
    const base=hostAutomationFixture(documents);Object.defineProperty(base.options.host,"hostIncarnationId",{value:host});
    const assembly=composeHeadlessHostAutomation({...base.options,catalog:{enablePlanReview:true,enableModelTaskControl:true,enableImageActions:true,
      async forward(){assert.fail("External images use the original private entry.");}}});
    const root=captureOriginalHeadlessHostAssembly({headlessHostAutomation:{assembly,registeredClientId:scope.registeredClientId}},documents);
    assert.ok(root?.createRootExternalImages);root.bindOriginalOwners({isCurrent:()=>true,async observeOriginalSettlement(){return true;}});
    createNative=options=>root.createRootExternalImages!(options);
    const rootEntry=root.createRootToolEntry({isCurrent:()=>state.open,async forward(){assert.fail("Unused fixture direct entry.");}});assert.ok(rootEntry);
    return {broker:assembly.broker,invocationScope:assembly.originals,rootEntry,admission:assembly.admission};
  };
  const f=await fixture(t,storage,assemble);target=f;
  const connection=composeDesktopHeadlessImageConnection({hostIncarnationId:f.target.hostIncarnationId,
    identity:{organizationId:f.scope.organizationId,principalId:f.scope.principalId,principalDisplayName:"Synthetic",createdAt:f.model.createdAt,updatedAt:f.model.createdAt},
    sources:{run:(...args)=>target.family.run(...args),classify:(...args)=>target.source.classify(...args),waitForOperations:()=>target.family.waitForOperations()},
    createNative,isOpen:()=>state.open});assert.ok(connection);
  const grant:DesktopHeadlessAuthoringWireGrant={organizationId:f.scope.organizationId,principalId:f.scope.principalId,
    registeredClientId:f.scope.registeredClientId,workspaceIds:[f.scope.workspaceId],operations:HEADLESS_READ_OPERATIONS,planReview:true,modelSourceRead:true,
    isCurrent:()=>state.registration,isReadCurrent:()=>state.delivery};
  const current=async()=>{state.refreshes++;return {...grant};};
  const start={...f.request,transient:{prompt:f.f.prompt}};
  return {...f,sourceState:f.state,state,grant,connection,current,start,async finish(){
    f.app.native.terminal=true;state.open=state.registration=state.delivery=true;
    assert.equal(await connection.observeOriginalSettlement(),true);connection.closeAdmission();await connection.waitForOperations();await f.finish();
  }};
}

for(const storage of ["Core","SQLite"] as const)test(`${storage}: paired image authority refreshes the exact grant and preserves its accepted task`,async t=>{
  const f=await connectionFixture(t,storage);
  try {
    assert.equal(f.app.native.submissions,0);assert.ok(f.connection.getOperations()?.includes("models.image-plan"));
    const started=await f.connection.runStep(f.start,f.grant,f.current);assert.ok(started?.ok,JSON.stringify(started));
    const taskId=(started.value as {reference:{taskId:string}}).reference.taskId;
    const read={version,operation:"models.image-task",input:{...f.target,taskId}};
    f.state.delivery=false;assert.equal((await f.connection.execute(read,f.grant,f.current)).ok,false);
    assert.equal(await f.connection.observeOriginalSettlement(),false,"An HTTP delivery fence cannot settle the native task.");
    f.state.delivery=true;assert.ok((await f.connection.execute(read,f.grant,f.current)).ok);
    assert.equal(f.app.native.submissions,1);assert.ok(f.state.refreshes>=4);
    assert.equal((await f.connection.execute(read,{...f.grant,registeredClientId:randomUUID()},f.current)).ok,false);
    assert.equal(f.app.native.submissions,1);assert.equal(f.app.native.cancellations,0);
    f.app.native.terminal=true;
    const reviewed=await f.connection.execute({version,operation:"models.review-images",input:{...f.target,taskId}},f.grant,f.current);
    assert.ok(reviewed.ok,JSON.stringify(reviewed));assert.equal(await f.connection.observeOriginalSettlement(),true);
    const metadata=await f.connection.execute({version,operation:"models.image-plan",input:{...f.target,fingerprint:f.startInput.fingerprint,step:1}},f.grant,f.current);
    assert.ok(metadata.ok,JSON.stringify(metadata));assert.equal(metadata.operation,"models.image-plan");
    assert.equal(JSON.stringify([started,reviewed,metadata]).includes(f.directory),false);
    assert.equal(JSON.stringify([started,reviewed,metadata]).includes(f.f.prompt),false);
  }finally{await f.finish();}
});

test("image authority refuses active data, reduced source access and changed fresh grants before execution",async t=>{
  const f=await connectionFixture(t);
  try {
    let hooks=0;const proxy=<T extends object>(value:T)=>new Proxy(value,{ownKeys(){hooks++;throw Error("Do not reflect active data");}});
    const preview={version,operation:"models.preview-image-inputs",input:{...f.target,modelRecordId:f.model.modelRecordId,updatedAt:f.model.createdAt,fileName:"synthetic.safetensors"}};
    for(const grant of [{...f.grant,modelSourceRead:undefined},{...f.grant,operations:f.grant.operations.filter(op=>op!=="models.record")},
      {...f.grant,workspaceIds:proxy([f.scope.workspaceId] as const)}])assert.equal((await f.connection.execute(preview,grant,async()=>grant)).ok,false);
    assert.equal((await f.connection.runStep({...f.start,input:proxy(f.start.input)},f.grant,f.current))?.ok,false);
    assert.equal((await f.connection.runStep(f.start,f.grant,async()=>({...f.grant,registeredClientId:randomUUID()})))?.ok,false);
    assert.equal(hooks,0);assert.equal(f.app.native.submissions,0);assert.equal(f.sourceState.sources+f.sourceState.retains,0);
  }finally{await f.finish();}
});

test("held image authority refreshes reserve the existing finite request budget and remain owned through drain",async t=>{
  const f=await connectionFixture(t);
  let release!:(grant:DesktopHeadlessAuthoringWireGrant|undefined)=>void,calls=0,drained=false;
  const held=new Promise<DesktopHeadlessAuthoringWireGrant|undefined>(resolve=>{release=resolve;});
  try {
    const current=()=>{calls++;return held;};
    const pending=Array.from({length:DESKTOP_HEADLESS_MAX_ACTIVE_REQUESTS},()=>f.connection.runStep(f.start,f.grant,current));
    await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,DESKTOP_HEADLESS_MAX_ACTIVE_REQUESTS);
    assert.equal((await f.connection.runStep(f.start,f.grant,current))?.ok,false);
    assert.equal(calls,DESKTOP_HEADLESS_MAX_ACTIVE_REQUESTS,"Overflow cannot invoke another authority or source callback.");
    assert.equal(f.app.native.submissions,0);assert.equal(f.sourceState.sources+f.sourceState.retains,0);
    f.connection.closeAdmission();const draining=f.connection.waitForOperations().then(()=>{drained=true;});
    await new Promise(resolve=>setImmediate(resolve));assert.equal(drained,false,"Unknown original authority IO must remain in the drain.");
    release(undefined);await Promise.all(pending);await draining;assert.equal(drained,true);
    assert.equal((await f.connection.runStep(f.start,f.grant,current))?.ok,false);assert.equal(calls,DESKTOP_HEADLESS_MAX_ACTIVE_REQUESTS);
  }finally{release(undefined);await f.finish();}
});
