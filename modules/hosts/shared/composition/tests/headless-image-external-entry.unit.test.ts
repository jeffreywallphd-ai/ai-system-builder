import assert from "node:assert/strict";
import {randomUUID,createHash} from "node:crypto";
import {test,type TestContext} from "node:test";
import {HEADLESS_CONTRACT_VERSION as version,parseHeadlessBuildPlanProposal,readHeadlessImageActionRequest,
  readHeadlessImageReadRequest,readHeadlessImageActionResult,isHeadlessHostIncarnationId,type HeadlessImageReadRequest} from "../../../../contracts/headless";
import {isOrganizationId} from "../../../../contracts/organization";
import {isWorkspaceId} from "../../../../contracts/workspace";
import type {HeadlessAutomationOwner,HeadlessAutomationInvocation} from "../../../../application/ports/headless-automation";
import type {HeadlessCatalogForward} from "../../../../adapters/transport/headless-mcp/headlessCatalogForwarding";
import {captureOriginalHeadlessHostAssembly} from "../originalModelInvocationScope";
import {composeHeadlessHostAutomation} from "../composeHeadlessHostAutomation";
import {composeHeadlessImageExternalEntry,type ExternalHeadlessImageActor,type RootExternalHeadlessImageOptions} from "../composeHeadlessImageExternalEntry";
import {hostAutomationFixture} from "./headless-host-automation.fixture";
import {imageToolFixture,type ImageToolFixtureAssembly} from "./headless-image-tool-actions.fixture";

/** Actual Root broker, shared admission, original scope and Core/SQLite image
 * family. This controls only the fixture's native backend and Root retirement
 * boundary; it is not installed-engine, actual host or physical qualification. */
async function fixture(t:TestContext,storage:"Core"|"SQLite",prompt?:string) {
  let target!:Awaited<ReturnType<typeof imageToolFixture>>;
  let source!:ReturnType<typeof composeHeadlessImageExternalEntry>;
  const state={current:true,delivery:true,run:0,onDelivery:()=>{}};
  const assemble:ImageToolFixtureAssembly=({documents,host,scope}) => {
    const base=hostAutomationFixture(documents);
    Object.defineProperty(base.options.host,"hostIncarnationId",{value:host});
    const assembly=composeHeadlessHostAutomation({...base.options,catalog:{enablePlanReview:true,enableModelTaskControl:true,enableImageActions:true,
      async forward(){assert.fail("Use the original private Root entry, never the public fallback.");}}});
    const root=captureOriginalHeadlessHostAssembly({headlessHostAutomation:{assembly,registeredClientId:scope.registeredClientId}},documents);
    assert.ok(root); root.bindOriginalOwners({async observeOriginalSettlement(){return true;},isCurrent:()=>true});
    assert.equal("createRootExternalImages" in assembly,false,"Only the original captured Root owns the factory.");
    const options:RootExternalHeadlessImageOptions=Object.freeze({isCurrent:()=>state.current,
      run(...args:Parameters<RootExternalHeadlessImageOptions["run"]>){state.run++;return target.family.run(...args);}});
    assert.ok(root.createRootExternalImages);const created=root.createRootExternalImages(options);assert.ok(created);source=created;
    assert.equal(root.createRootExternalImages(options),source);assert.equal(root.createRootExternalImages({...options}),undefined);
    // The shared fixture also carries a supplemental entry for its own direct
    // call helper. This test never invokes it: image work uses the factory's
    // actual private entry, original tools and admission above.
    const rootEntry=root.createRootToolEntry({isCurrent:()=>state.current,async forward(){assert.fail("Unused fixture call helper.");}});
    assert.ok(rootEntry);
    return {broker:assembly.broker,invocationScope:assembly.originals,rootEntry,admission:assembly.admission};
  };
  const f=await imageToolFixture(t,storage,prompt,assemble);target=f;
  const actor:ExternalHeadlessImageActor={...f.f.effect.target.scope,isCurrent:()=>state.current};
  const request={version,operation:"plan.run-step" as const,input:{...f.target,fingerprint:f.startInput.fingerprint,
    approvalRevision:f.startInput.approvalRevision,step:1},transient:{prompt:f.f.prompt}};
  const run=(raw:unknown,selected:ExternalHeadlessImageActor=actor)=>source.run(raw,selected,()=>{state.onDelivery();return state.delivery;});
  const read=async(raw:unknown)=>{
    const decoded=readHeadlessImageReadRequest(raw,f.target.hostIncarnationId);
    const parsed=decoded.ok?decoded:readHeadlessImageActionRequest(raw,f.target.hostIncarnationId);
    assert.ok(parsed.ok);return readHeadlessImageActionResult(await run(raw),parsed.request);
  };
  const finish=async()=>{
    f.app.native.terminal=true;state.delivery=state.current=true;
    assert.equal(await source.observeOriginalSettlement(),true,"Only the original observer can close the owned lease.");
    source.closeAdmission();await source.waitForOperations();
  };
  return {...f,source,state,actor,request,run,read,finish};
}

for(const storage of ["Core","SQLite"] as const) test(`${storage}: external images keep the original owner, serial admission and separate import approval`,async t=>{
  const f=await fixture(t,storage);
  try {
    assert.equal(f.state.run+f.app.native.submissions,0);
    assert.ok(f.broker.listTools());assert.equal(f.state.run,0,"Discovery is inert.");
    const preview=await f.read({version,operation:"models.preview-image-inputs",input:{...f.target,modelRecordId:f.model.modelRecordId,
      updatedAt:f.model.createdAt,fileName:"synthetic.safetensors"}});
    assert.ok(preview.ok,JSON.stringify(preview));assert.equal(preview.operation,"models.preview-image-inputs");
    const started=await f.run(f.request);assert.ok(started.ok,JSON.stringify(started));assert.ok("value" in started);
    const value=started.value as {reference:{taskId:string};operation:string};assert.equal(value.operation,"models.generate-image");
    const taskId=value.reference.taskId;assert.equal(f.app.native.submissions,1);
    assert.equal(await f.source.observeOriginalSettlement(),false);
    const other:HeadlessAutomationOwner={...f.f.effect.target.scope,hostIncarnationId:f.target.hostIncarnationId,
      automationId:randomUUID(),registeredClientId:randomUUID(),isCurrent:()=>true};
    assert.equal((await f.assembled!.admission.acquire(other)).kind,"busy");
    const status={version,operation:"models.image-task",input:{...f.target,taskId}};
    const progress=await f.read(status);assert.ok(progress.ok,JSON.stringify(progress));
    assert.equal(progress.operation,"models.image-task");
    assert.equal((await f.run(status,{...f.actor,registeredClientId:randomUUID()})).ok,false);
    assert.equal((await f.run({...status,input:{...status.input,taskId:randomUUID()}})).ok,false);
    assert.equal(f.app.native.submissions,1);assert.equal(f.app.native.cancellations,0);
    f.app.native.terminal=true;
    const reviewed=await f.read({version,operation:"models.review-images",input:{...f.target,taskId}});
    assert.ok(reviewed.ok,JSON.stringify(reviewed));assert.equal(reviewed.operation,"models.review-images");
    if(reviewed.operation!=="models.review-images")assert.fail("Expected an exact output review.");
    assert.equal(await f.source.observeOriginalSettlement(),true);
    const metadata=await f.read({version,operation:"models.image-plan",input:{...f.target,fingerprint:f.startInput.fingerprint,step:1}});
    assert.ok(metadata.ok,JSON.stringify(metadata));assert.equal(metadata.operation,"models.image-plan");
    if(metadata.operation==="models.image-plan"){assert.equal(metadata.value.taskId,taskId);assert.equal(metadata.value.nativeCustody,"not-checked");}
    assert.equal(Object.keys(await f.imageRecords()).length,0);
    const proposal={...f.target,steps:[{operation:"models.import-images",idempotencyKey:randomUUID(),name:"Synthetic external image",
      taskId,reviewDigest:reviewed.value.reviewDigest,images:reviewed.value.images}]};
    const parsed=parseHeadlessBuildPlanProposal(proposal,f.target.hostIncarnationId,{allowLocalFileSave:false,allowModelImageImport:true});assert.ok(parsed.ok);
    const fingerprint=createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex");
    assert.ok((await f.plans.propose({target:{...f.f.effect.target,fingerprint},proposal,isCurrent:()=>true})).ok);
    const imported={version,operation:"plan.run-step",input:{...f.target,fingerprint,approvalRevision:2,step:1}};
    const refused=await f.run(imported);assert.equal(refused.ok,false,"Generation approval grants no image import.");
    assert.equal(await f.source.observeOriginalSettlement(),true,JSON.stringify({refused,run:f.state.run,native:f.app.native}));
    assert.equal(Object.keys(await f.imageRecords()).length,0);
    assert.ok((await f.decide(fingerprint)).ok);
    const saved=await f.run(imported);assert.ok(saved.ok,JSON.stringify(saved));
    assert.equal(Object.keys(await f.imageRecords()).length,1);assert.equal(f.app.native.submissions,1);
    assert.equal(JSON.stringify([started,progress,reviewed,metadata,saved]).includes(f.directory),false);
    assert.equal(JSON.stringify([started,progress,reviewed,metadata,saved]).includes(f.f.prompt),false);
    await f.assertSource();
  } finally {await f.finish();}
});

test("external image Stop selects only the original task and preserves native uncertainty",async t=>{
  const f=await fixture(t,"Core");
  try {
    const started=await f.run(f.request);assert.ok(started.ok);
    const taskId=(started.value as {reference:{taskId:string}}).reference.taskId;
    const stop={version,operation:"models.cancel-image",input:{...f.request.input,taskId}};
    const cancelled=await f.read(stop);assert.ok(cancelled.ok,JSON.stringify(cancelled));assert.equal(cancelled.operation,"models.cancel-image");
    if(cancelled.operation==="models.cancel-image")assert.equal(cancelled.value.physicalCompletion,"not-proven");
    assert.equal(f.app.native.cancellations,1);assert.equal(f.app.native.submissions,1);
    assert.equal(Object.keys(await f.imageRecords()).length,0);
  } finally {await f.finish();}
});

test("withdrawn delivery cannot lose or restart an already accepted external image",async t=>{
  const f=await fixture(t,"Core");
  try {
    const started=await f.run(f.request);assert.ok(started.ok);
    const taskId=(started.value as {reference:{taskId:string}}).reference.taskId;
    f.state.delivery=false;
    assert.equal((await f.run({version,operation:"models.image-task",input:{...f.target,taskId}})).ok,false);
    assert.equal(await f.source.observeOriginalSettlement(),false);
    assert.equal(f.app.native.submissions,1);
    f.state.delivery=true;
    const read=await f.read({version,operation:"models.image-task",input:{...f.target,taskId}});assert.ok(read.ok,JSON.stringify(read));
    assert.equal(f.app.native.submissions,1);
  } finally {await f.finish();}
});

test("external image malformed and active inputs refuse before a source or native effect",async t=>{
  const f=await fixture(t,"Core");
  try {
    let hooks=0;
    const active=Object.defineProperty({},"operation",{get(){hooks++;throw Error("Never call active data");},enumerable:true});
    const proxy=(value:object)=>new Proxy(value,{ownKeys(){hooks++;throw Error("Never reflect nested Proxy data");}});
    const accessor=Object.defineProperty({...f.request.input},"fingerprint",{get(){hooks++;throw Error("Never read nested accessors");},enumerable:true});
    for(const request of [active,new Proxy({},{}),{...f.request,input:proxy(f.request.input)},
      {...f.request,transient:proxy({prompt:f.f.prompt})},{...f.request,input:accessor},
      {...f.request,extra:true},{...f.request,input:{...f.request.input,workspaceId:"other"}},
      {...f.request,transient:{contextQuery:"Not an image request"}}])assert.equal((await f.run(request)).ok,false);
    assert.equal(hooks,0);assert.equal(f.state.run+f.app.native.submissions,0);
  } finally {await f.finish();}
});

test("private image text longer than the metadata bound retains its exact approved digest",async t=>{
  const prompt="A synthetic square. ".repeat(150);
  assert.ok(prompt.length>2048&&prompt.length<4096);
  const f=await fixture(t,"Core",prompt);
  try {
    const started=await f.run(f.request);assert.ok(started.ok,JSON.stringify(started));
    assert.equal(f.app.native.submissions,1);
    assert.equal(JSON.stringify(started).includes(prompt),false);
  } finally {await f.finish();}
});

for(const variant of ["proxy","accessor"] as const)test(`nested ${variant} fulfillment is rejected with zero hooks`,async()=>{
  // In-memory port boundary only. The fake lease deliberately remains
  // unconfirmed; this test supplies no native or filesystem cleanup proof.
  const host=randomUUID(),workspaceId="workspace.synthetic-image",organizationId="org.synthetic-image";
  assert.ok(isHeadlessHostIncarnationId(host));assert.ok(isOrganizationId(organizationId));assert.ok(isWorkspaceId(workspaceId));
  const scope={organizationId,principalId:"synthetic.operator",registeredClientId:randomUUID(),workspaceId},actor={...scope,isCurrent:()=>true};
  const request:HeadlessImageReadRequest={version,operation:"models.preview-image-inputs",input:{hostIncarnationId:host,workspaceId,
    modelRecordId:"model.synthetic",updatedAt:"2026-01-01T00:00:00.000Z",fileName:"synthetic.safetensors"}};
  let hooks=0,forwards=0,forward!:HeadlessCatalogForward;
  const poisoned=variant==="proxy" ? new Proxy({},{ownKeys(){hooks++;throw Error("Never reflect a result Proxy");}}) :
    Object.defineProperty({},"checkpointReference",{get(){hooks++;throw Error("Never read result accessors");},enumerable:true});
  const source=composeHeadlessImageExternalEntry({hostIncarnationId:host,
    tools:{prepare(){return {async invoke(){const value=await forward(request);return {kind:"reply" as const,resultJson:JSON.stringify(value),isError:!value.ok};},
      async isSettled(){return false;}};}},
    admission:{async acquire(){return {kind:"admitted" as const,lease:{async call<T>(invocation:HeadlessAutomationInvocation<T>){
      return {kind:"settled" as const,value:await invocation.invoke()};},async retire(){return "unconfirmed" as const;}}};}},
    createEntry(options){forward=options.forward;return {isCurrent:()=>true,run:action=>({entered:true as const,value:action()})};},isCurrent:()=>true},
    {isCurrent:()=>true,async run(){forwards++;return {ok:true,operation:request.operation,value:poisoned} as never;}});
  const reply=await source.run(request,actor,()=>true);
  assert.equal(reply.ok,false);assert.equal(forwards,1);assert.equal(hooks,0);
  assert.equal(await source.observeOriginalSettlement(),false);
  source.closeAdmission();await source.waitForOperations();
});

for(const change of ["actor","close"] as const)test(`the final ${change} callback cannot permit a late source handoff`,async t=>{
  const f=await fixture(t,"Core");
  try {
    f.state.onDelivery=()=>{
      if(change==="actor")Object.defineProperty(f.actor,"registeredClientId",{value:randomUUID()});
      else f.source.closeAdmission();
    };
    const reply=await f.run(f.request);assert.equal(reply.ok,false);
    assert.equal(f.state.run+f.app.native.submissions,0);
  } finally {f.state.onDelivery=()=>{};await f.finish();}
});
