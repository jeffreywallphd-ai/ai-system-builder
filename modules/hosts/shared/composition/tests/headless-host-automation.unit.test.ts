import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {composeHeadlessHostAutomation} from "../composeHeadlessHostAutomation";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {captureOriginalHeadlessHostAssembly} from "../originalModelInvocationScope";
import {hostAutomationFixture} from "./headless-host-automation.fixture";
import {OrdinaryTrainingAutomation} from "../ordinaryTrainingAutomation";

const fixture = hostAutomationFixture;

test("shared chat assembly constructs inertly and supplies one original host admission",async()=>{
  const f=fixture(),assembly=composeHeadlessHostAutomation(f.options);
  assert.equal(f.state.reads+f.state.forwards+f.state.policies+f.state.reviews,0);
  assert.equal(assembly.hostIncarnationId,f.owner.hostIncarnationId);
  assert.ok(assembly.broker.listTools()?.length);
  const first=await assembly.admission.acquire(f.owner);assert.equal(first.kind,"admitted");
  assert.equal((await assembly.admission.acquire({...f.owner,automationId:randomUUID(),registeredClientId:randomUUID()})).kind,"busy");
  if(first.kind!=="admitted")assert.fail("Original reservation required.");
  assert.ok(first.lease.retire);
  assembly.stopAdmission();assert.equal(await first.lease.retire(),"retired","Stopping new work preserves physical original retirement.");
  assert.equal((await assembly.admission.acquire({...f.owner,automationId:randomUUID()})).kind,"unavailable");
});

test("same original finite broker runs inside the shared invocation capture",async()=>{
  const f=fixture();let assembly:ReturnType<typeof composeHeadlessHostAutomation>;
  f.options.catalog.forward=async()=>{f.state.forwards++;assert.equal(assembly.originals.fenceBackgroundWork(),true);
    return {ok:false,code:"headless.forbidden"};};
  assembly=composeHeadlessHostAutomation(f.options);
  const invocation=assembly.tools.prepare({name:"aisb_host_describe",argumentsJson:"{}"},
    {signal:new AbortController().signal,isCurrent:()=>true});assert.ok(invocation);
  assert.equal(f.state.forwards,0);assert.equal(await invocation.isSettled(),false);
  assert.equal((await invocation.invoke()).kind,"reply");assert.equal(await invocation.isSettled(),true);assert.equal(f.state.forwards,1);
});

test("selected configuration drift refuses new admission without reading credentials",async()=>{
  const f=fixture(),assembly=composeHeadlessHostAutomation(f.options);
  f.options.catalog.forward=async()=>{assert.fail("Replaced router must not enter.");};
  assert.equal((await assembly.admission.acquire(f.owner)).kind,"unavailable");
  assert.equal(f.state.reads+f.state.forwards,0);
});

test("selected Root binding requires the exact in-memory assembly and original platform store",()=>{
  const f=fixture(),assembly=composeHeadlessHostAutomation(f.options);
  const options={headlessHostAutomation:{assembly,registeredClientId:"synthetic-root"}};
  const selected=captureOriginalHeadlessHostAssembly(options,f.documents);assert.ok(selected);
  assert.equal(selected.admission,assembly.admission);assert.equal(selected.originals,assembly.originals);
  assert.equal(selected.hostIncarnationId,assembly.hostIncarnationId);assert.equal(selected.isCurrent(),true);
  assert.throws(()=>captureOriginalHeadlessHostAssembly(options,f.documents),"One original assembly cannot be connected to a second Root.");
  options.headlessHostAutomation.registeredClientId="replaced";assert.equal(selected.isCurrent(),false);
  assert.throws(()=>captureOriginalHeadlessHostAssembly({headlessHostAutomation:{assembly:{...assembly},registeredClientId:"synthetic-root"}},f.documents));
  assert.throws(()=>captureOriginalHeadlessHostAssembly({headlessHostAutomation:{assembly,registeredClientId:"synthetic-root"}},createInMemoryStructuredDocumentStore()));
  assert.throws(()=>captureOriginalHeadlessHostAssembly({headlessHostAutomation:{assembly,registeredClientId:"synthetic-root"},ordinaryModelAutomationAdmission:{}},f.documents));
  let getters=0;assert.throws(()=>captureOriginalHeadlessHostAssembly(Object.defineProperty({},"headlessHostAutomation",{get(){getters++;throw Error();}}),f.documents));
  assert.equal(getters,0);assert.equal(captureOriginalHeadlessHostAssembly({},f.documents),undefined);
});

test("same chat reservation retains original background work after a tool reply and presentation loss",async()=>{
  const f=fixture();let assembly:ReturnType<typeof composeHeadlessHostAutomation>,physical=false,invocations=0;
  const original={async invoke(){invocations++;return {accepted:true};},async isSettled(){return physical;}};
  f.options.catalog.forward=async()=>{
    assert.equal(assembly.originals.retainOriginalInvocation(original),true);await original.invoke();
    return {ok:false,code:"headless.forbidden"};
  };
  assembly=composeHeadlessHostAutomation(f.options);
  const held=await assembly.admission.acquire(f.owner);assert.equal(held.kind,"admitted");if(held.kind!=="admitted")assert.fail();
  const source=assembly.tools.prepare({name:"aisb_host_describe",argumentsJson:"{}"},{signal:new AbortController().signal,isCurrent:()=>true});assert.ok(source);
  assert.equal((await held.lease.call(source,new AbortController().signal)).kind,"unconfirmed");
  assert.equal(invocations,1);f.state.ready=false;
  assert.equal(await held.lease.retire(),"unconfirmed");f.state.ready=true;
  assert.equal((await assembly.admission.acquire({...f.owner,automationId:randomUUID()})).kind,"busy");
  physical=true;assert.equal(await held.lease.retire(),"retired");
  const next=await assembly.admission.acquire({...f.owner,automationId:randomUUID()});assert.equal(next.kind,"admitted");
  if(next.kind==="admitted")await next.lease.retire();
});

test("malformed assistant preparation stays inert and never evaluates an owner getter",async()=>{
  const f=fixture(),assembly=composeHeadlessHostAutomation(f.options);let getters=0;
  const invalid=Object.defineProperty({},"owner",{enumerable:true,get(){getters++;throw Error();}});
  assert.equal(await assembly.controller.prepare(invalid as never,{signal:new AbortController().signal,isCurrent:()=>true}),undefined);
  assert.equal(getters,0);assert.equal(f.state.reads+f.state.forwards+f.state.policies+f.state.reviews,0);
});

test("shared broker refuses active or asynchronous caller controls without invoking property hooks",async()=>{
  const f=fixture(),assembly=composeHeadlessHostAutomation(f.options);let getters=0;
  const control=Object.defineProperty({isCurrent:()=>true},"signal",{enumerable:true,get(){getters++;throw Error();}});
  const request={name:"aisb_host_describe",argumentsJson:"{}"};
  assert.equal((await assembly.broker.call(request,control as never)).kind,"not-dispatched");
  assert.equal((await assembly.broker.call(request,{signal:new AbortController().signal,
    isCurrent:(()=>Promise.reject(new Error("Synthetic unsupported async control."))) as never})).kind,"not-dispatched");
  assert.equal(getters,0);assert.equal(f.state.forwards+f.state.reads,0);
});

test("shared broker pins the original caller across an awaited route",async()=>{
  const f=fixture();let release!:()=>void,entered!:()=>void,substitutions=0;
  const held=new Promise<void>(r=>{release=r;}),started=new Promise<void>(r=>{entered=r;});
  f.options.catalog.forward=async()=>{f.state.forwards++;entered();await held;return {ok:false,code:"headless.forbidden"};};
  const assembly=composeHeadlessHostAutomation(f.options),control={signal:new AbortController().signal,isCurrent:()=>true};
  const pending=assembly.broker.call({name:"aisb_host_describe",argumentsJson:"{}"},control);await started;
  control.isCurrent=()=>{substitutions++;return true;};release();
  assert.equal((await pending).kind,"unconfirmed");assert.equal(substitutions,0);assert.equal(f.state.forwards,1);
});

test("configured chat admission sweeps the same completed original normal owner without another normal request",async()=>{
  const f=fixture(),assembly=composeHeadlessHostAutomation(f.options);
  const selected=captureOriginalHeadlessHostAssembly({headlessHostAutomation:{assembly,registeredClientId:"synthetic-root"}},f.documents);assert.ok(selected);
  const normal=new OrdinaryTrainingAutomation(selected.admission);let completed=false,observations=0;
  const observer={async observeOriginalSettlement(){assert.equal(this,observer);observations++;return normal.observeOriginalSettlement();}, isCurrent(){assert.equal(this,observer);return true;}};
  selected.bindOriginalOwners(observer);
  const original={async invoke(){return {runId:"synthetic-original-run",status:"queued" as const};},async isSettled(){return completed;}};
  assert.equal((await normal.start(f.owner,original,async outcome=>{
    if(outcome.kind!=="started")assert.fail();return outcome.acknowledgement;
  })).status,"queued","The current normal Start may be active during its own pre-acquisition sweep.");
  const chat={...f.owner,registeredClientId:"synthetic-next-chat",automationId:randomUUID()};
  assert.equal((await assembly.admission.acquire(chat)).kind,"busy","A reply alone cannot release original physical work.");
  completed=true;const next=await assembly.admission.acquire(chat);assert.equal(next.kind,"admitted");
  assert.ok(observations>=3);if(next.kind==="admitted")assert.equal(await next.lease.retire(),"retired");
});

test("an unknown original normal completion stays occupied through the common Root sweep",async()=>{
  const f=fixture(),assembly=composeHeadlessHostAutomation(f.options);
  const selected=captureOriginalHeadlessHostAssembly({headlessHostAutomation:{assembly,registeredClientId:"synthetic-root"}},f.documents);assert.ok(selected);
  const normal=new OrdinaryTrainingAutomation(selected.admission);
  selected.bindOriginalOwners({observeOriginalSettlement:()=>normal.observeOriginalSettlement(),isCurrent:()=>true});
  await assert.rejects(normal.start(f.owner,{async invoke(){throw new Error("Synthetic lost original acknowledgement.");},
    async isSettled(){return false;}},async outcome=>{if(outcome.kind!=="started")throw new Error("No original acknowledgement.");return outcome.acknowledgement;}));
  const chat={...f.owner,automationId:randomUUID(),registeredClientId:"synthetic-chat"};
  assert.equal((await assembly.admission.acquire(chat)).kind,"busy");
  assert.equal((await assembly.admission.acquire(chat)).kind,"busy","A failed reply or a repeated sweep supplies no original completion proof.");
  assert.equal((await assembly.inspect()).phase,"unconfirmed");
});

test("connected Root admission denies missing or replaced original retirement support",async()=>{
  const f=fixture(),assembly=composeHeadlessHostAutomation(f.options);
  const selected=captureOriginalHeadlessHostAssembly({headlessHostAutomation:{assembly,registeredClientId:"synthetic-root"}},f.documents);assert.ok(selected);
  assert.equal((await assembly.admission.acquire(f.owner)).kind,"unavailable");
  let hooks=0;assert.throws(()=>selected.bindOriginalOwners(Object.defineProperty({},"observeOriginalSettlement",{get(){hooks++;throw Error();}}) as never));
  const observer={async observeOriginalSettlement(){return true;},isCurrent:()=>true};selected.bindOriginalOwners(observer);
  assert.throws(()=>selected.bindOriginalOwners(observer));
  observer.observeOriginalSettlement=async()=>{hooks++;return true;};
  assert.equal((await assembly.admission.acquire(f.owner)).kind,"unavailable");assert.equal(hooks,0);
  assert.equal((await assembly.inspect()).phase,"empty");
});

for(const mode of ["sync","thenable","reject","nonboolean"] as const)
test(`Root ${mode} retirement support cannot grant a new reservation`,async()=>{
  const f=fixture(),assembly=composeHeadlessHostAutomation(f.options);
  const selected=captureOriginalHeadlessHostAssembly({headlessHostAutomation:{assembly,registeredClientId:"synthetic-root"}},f.documents);assert.ok(selected);
  let hooks=0;const observer={isCurrent:()=>true,observeOriginalSettlement(){
    if(mode==="sync")return true as never;
    if(mode==="thenable")return {then(){hooks++;}} as never;
    if(mode==="reject")return Promise.reject(new Error("Synthetic original cache failure."));
    return Promise.resolve("done") as never;
  }};selected.bindOriginalOwners(observer);
  assert.equal((await assembly.admission.acquire(f.owner)).kind,"unavailable");assert.equal(hooks,0);
  assert.equal((await assembly.inspect()).phase,"empty");
});

test("a pending original retirement observation cannot swap its source before acquisition",async()=>{
  const f=fixture(),assembly=composeHeadlessHostAutomation(f.options);let release!:(value:boolean)=>void;
  const selected=captureOriginalHeadlessHostAssembly({headlessHostAutomation:{assembly,registeredClientId:"synthetic-root"}},f.documents);assert.ok(selected);
  const held=new Promise<boolean>(r=>{release=r;});const observer={async observeOriginalSettlement(){return held;},isCurrent:()=>true};selected.bindOriginalOwners(observer);
  const pending=assembly.admission.acquire(f.owner);observer.observeOriginalSettlement=async()=>true;release(true);
  assert.equal((await pending).kind,"unavailable");assert.equal((await assembly.inspect()).phase,"empty");
});

for(const field of ["principalId","organizationId","workspaceId","registeredClientId","automationId","hostIncarnationId","isCurrent"] as const)
test(`shared acquisition pins original ${field} before the Root retirement await`,async()=>{
  const f=fixture(),assembly=composeHeadlessHostAutomation(f.options);let release!:(value:boolean)=>void,replacements=0;
  const selected=captureOriginalHeadlessHostAssembly({headlessHostAutomation:{assembly,registeredClientId:"synthetic-root"}},f.documents);assert.ok(selected);
  const held=new Promise<boolean>(r=>{release=r;});selected.bindOriginalOwners({async observeOriginalSettlement(){return held;},isCurrent:()=>true});
  const owner={...f.owner};owner.isCurrent=function(){assert.equal(this,owner);return true;};
  const pending=assembly.admission.acquire(owner);
  const changed=field==="isCurrent"?()=>{replacements++;return true;}: ["registeredClientId","automationId","hostIncarnationId"].includes(field)?randomUUID():String(owner[field])+"2";
  (owner as unknown as Record<string,unknown>)[field]=changed;release(true);
  assert.equal((await pending).kind,"unavailable");assert.equal(replacements,0);assert.equal((await assembly.inspect()).phase,"empty");
});

for(const when of ["before","during"] as const)
test(`shared acquisition checks connected Root selection ${when} the retirement wait`,async()=>{
  const f=fixture(),assembly=composeHeadlessHostAutomation(f.options);let release!:(value:boolean)=>void;
  const options={headlessHostAutomation:{assembly,registeredClientId:"synthetic-root"}};
  const selected=captureOriginalHeadlessHostAssembly(options,f.documents);assert.ok(selected);
  const held=new Promise<boolean>(r=>{release=r;});selected.bindOriginalOwners({async observeOriginalSettlement(){return held;},isCurrent:()=>true});
  if(when==="before")options.headlessHostAutomation.registeredClientId="changed-root-client";
  const pending=assembly.admission.acquire(f.owner);
  if(when==="during")options.headlessHostAutomation.registeredClientId="changed-root-client";
  release(true);assert.equal(selected.isCurrent(),false);assert.equal((await pending).kind,"unavailable");
  assert.equal((await assembly.inspect()).phase,"empty");
});

test("Root current guard closes new work while preserving the original known physical retirement",async()=>{
  const f=fixture(),assembly=composeHeadlessHostAutomation(f.options);let current=true;
  const selected=captureOriginalHeadlessHostAssembly({headlessHostAutomation:{assembly,registeredClientId:"synthetic-root"}},f.documents);assert.ok(selected);
  selected.bindOriginalOwners({async observeOriginalSettlement(){return true;},isCurrent:()=>current});
  const held=await assembly.admission.acquire(f.owner);assert.equal(held.kind,"admitted");if(held.kind!=="admitted")assert.fail();
  current=false;assert.equal((await assembly.admission.acquire({...f.owner,automationId:randomUUID()})).kind,"unavailable");
  assert.equal(await held.lease.retire(),"retired");
});
