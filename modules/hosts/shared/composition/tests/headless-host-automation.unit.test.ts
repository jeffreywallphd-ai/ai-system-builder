import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {composeHeadlessHostAutomation} from "../composeHeadlessHostAutomation";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {captureOriginalHeadlessHostAssembly} from "../originalModelInvocationScope";
import {hostAutomationFixture} from "./headless-host-automation.fixture";
import {OrdinaryTrainingAutomation} from "../ordinaryTrainingAutomation";
import {composeOriginalHeadlessReadLifetime} from "../composeOriginalHeadlessReadLifetime";

const fixture = hostAutomationFixture;

for (const mode of ["forward-prepare", "forward-broker-start", "forward-second-read", "preflight-prepare",
  "preflight-broker-start", "observation-prepare", "pending-observation-prepare"] as const)
test(`control mode contains ${mode} reentry`, {timeout: 5000}, async () => {
  const f = fixture(); let assembly!: ReturnType<typeof composeHeadlessHostAutomation>;
  let starts = 0, controls = 0, nativeDone = false, ioDone = mode !== "pending-observation-prepare", attacked = false;
  let nestedPrepared = false;
  const pending: Promise<unknown>[] = [], base = {signal: new AbortController().signal, isCurrent: () => true};
  const input = {hostIncarnationId: f.owner.hostIncarnationId, workspaceId: f.owner.workspaceId,
    fingerprint: "a".repeat(64), approvalRevision: 2, step: 1};
  const start = {name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify(input)};
  const query = {name: "aisb_model_workflow", argumentsJson: JSON.stringify({hostIncarnationId: input.hostIncarnationId,
    workspaceId: input.workspaceId, selection: {kind: "plan-step", fingerprint: input.fingerprint, step: input.step}})};
  const forbidden = {ok: false as const, code: "headless.forbidden" as const};
  const attempt = async () => {
    if (attacked) return; attacked = true;
    if (mode.endsWith("prepare")) {
      const nested = assembly.tools.prepare(start, base); nestedPrepared = !!nested;
      if (nested) await nested.invoke();
    } else await assembly.broker.call(mode === "forward-second-read" ? query : start, base);
  };
  assembly = composeHeadlessHostAutomation({...f.options, catalog: {enablePlanReview: true, async forward(request: {operation: string}) {
    if (request.operation === "plan.run-step") {
      assert.equal(assembly.originals.retainOriginalModel({isSettled: () => nativeDone}), true); starts++; return forbidden;
    }
    controls++;
    if (mode.startsWith("forward")) await attempt();
    const read = {async invoke() {return forbidden;}, async isSettled() {
      if (mode === "observation-prepare" || mode === "pending-observation-prepare" && ioDone) await attempt();
      return ioDone;
    }};
    assert.equal(assembly.originals.retainOriginalInvocation(read), true); return read.invoke();
  }}});
  const original = assembly.tools.prepare(start, base); assert.ok(original?.controlTask);
  const admitted = await assembly.admission.acquire(f.owner); assert.equal(admitted.kind, "admitted"); if (admitted.kind !== "admitted") assert.fail();
  await admitted.lease.call(original, base.signal);
  if (mode.startsWith("preflight")) {
    // Test the original source's own preflight without the separate durable
    // caller check. Its callbacks must already carry the restricted lineage.
    await original.controlTask!(query, {signal: base.signal, isCurrent() {if (!attacked) pending.push(attempt()); return true;}});
  } else await admitted.lease.controlTask!(query, base);
  if (!ioDone) {ioDone = true; await admitted.lease.controlTask!(query, base);}
  await Promise.all(pending);
  assert.equal(attacked, true); assert.equal(nestedPrepared, false);
  assert.equal(starts, 1, "A control cannot create another normal start frame.");
  assert.equal(controls, mode === "pending-observation-prepare" ? 2 : 1, "Each control owns one original Root dispatch.");
  nativeDone = true; assert.equal(await admitted.lease.retire(), "retired");
});

test("a control reply cannot omit pending original read IO or admit another control", {timeout: 5000}, async () => {
  const f = fixture(); let assembly!: ReturnType<typeof composeHeadlessHostAutomation>;
  let nativeDone = false, ioDone = false, starts = 0, controls = 0;
  const options = {...f.options, catalog: {enablePlanReview: true, async forward(request: {operation: string}) {
    if (request.operation === "plan.run-step") {
      starts++; assert.equal(assembly.originals.retainOriginalModel({isSettled: () => nativeDone}), true);
    } else {
      controls++;
      const originalRead = {async invoke() {return {ok: false as const, code: "headless.forbidden" as const};},
        async isSettled() {return ioDone;}};
      assert.equal(assembly.originals.retainOriginalInvocation(originalRead), true);
      return originalRead.invoke();
    }
    return {ok: false as const, code: "headless.forbidden" as const};
  }}};
  assembly = composeHeadlessHostAutomation(options);
  const input = {hostIncarnationId: f.owner.hostIncarnationId, workspaceId: f.owner.workspaceId,
    fingerprint: "a".repeat(64), approvalRevision: 2, step: 1};
  const context = {signal: new AbortController().signal, isCurrent: () => true};
  const invocation = assembly.tools.prepare({name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify(input)}, context); assert.ok(invocation);
  const admitted = await assembly.admission.acquire(f.owner); assert.equal(admitted.kind, "admitted"); if (admitted.kind !== "admitted") assert.fail();
  assert.deepEqual(await admitted.lease.call(invocation, context.signal), {kind: "unconfirmed"});
  const query = {name: "aisb_model_workflow", argumentsJson: JSON.stringify({hostIncarnationId: input.hostIncarnationId,
    workspaceId: input.workspaceId, selection: {kind: "plan-step", fingerprint: input.fingerprint, step: input.step}})};
  const first = await admitted.lease.controlTask!(query, context);
  assert.equal(first.kind, "settled"); assert("value" in first);
  assert.deepEqual(first.value, {kind: "unconfirmed", code: "headless.unavailable"});
  await admitted.lease.controlTask!(query, context); assert.equal(controls, 1, "No overlapping read while original IO stays pending.");
  nativeDone = true; assert.equal(await admitted.lease.retire(), "unconfirmed", "Native completion alone omits the read IO.");
  assert.equal((await assembly.admission.acquire({...f.owner, automationId: randomUUID()})).kind, "busy");
  ioDone = true;
  const next = await admitted.lease.controlTask!(query, context); assert.equal(next.kind, "settled"); assert("value" in next);
  assert.equal((next.value as {kind: string}).kind, "reply"); assert.equal(controls, 2); assert.equal(starts, 1);
  assert.equal(await admitted.lease.retire(), "retired");
});

test("original plan task controls reuse the actual finite forward and retain their original read IO", {timeout: 5000}, async () => {
  const f = fixture(); let assembly!: ReturnType<typeof composeHeadlessHostAutomation>;
  let nativeDone = false, starts = 0, controls = 0, release!: () => void, entered!: () => void;
  const held = new Promise<void>(resolve => {release = resolve;}), started = new Promise<void>(resolve => {entered = resolve;});
  let read!: () => Promise<{readonly ok: false; readonly code: "headless.forbidden"}>;
  const options = {...f.options, catalog: {enablePlanReview: true, async forward(request: {operation: string}) {
    if (request.operation === "plan.run-step") {
      starts++; assert.equal(assembly.originals.retainOriginalModel({isSettled: () => nativeDone}), true);
      return {ok: false as const, code: "headless.forbidden" as const};
    }
    controls++; return read();
  }}};
  assembly = composeHeadlessHostAutomation(options);
  read = composeOriginalHeadlessReadLifetime({originalModelInvocationCapture: assembly.originals}, async () => {
    entered(); await held; return {ok: false as const, code: "headless.forbidden" as const};
  }) as typeof read;
  const input = {hostIncarnationId: f.owner.hostIncarnationId, workspaceId: f.owner.workspaceId,
    fingerprint: "a".repeat(64), approvalRevision: 2, step: 1};
  const context = {signal: new AbortController().signal, isCurrent: () => true};
  const invocation = assembly.tools.prepare({name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify(input)}, context); assert.ok(invocation);
  assert.equal(typeof invocation.controlTask, "function", "Selected original frame must support the gated continuation.");
  const admitted = await assembly.admission.acquire(f.owner); assert.equal(admitted.kind, "admitted"); if (admitted.kind !== "admitted") assert.fail();
  assert.deepEqual(await admitted.lease.call(invocation, context.signal), {kind: "unconfirmed"});
  let hooks = 0;
  const malformed = {name: "aisb_model_workflow", get argumentsJson() {hooks++; return "{}";}};
  assert.deepEqual(await admitted.lease.controlTask!(malformed, context),
    {kind: "settled", value: {kind: "not-dispatched", code: "headless.unavailable"}}, "Known input denial must not poison original custody.");
  assert.equal(hooks, 0); assert.equal(controls, 0);
  const query = {name: "aisb_model_workflow", argumentsJson: JSON.stringify({hostIncarnationId: input.hostIncarnationId,
    workspaceId: input.workspaceId, selection: {kind: "plan-step", fingerprint: input.fingerprint, step: input.step}})};
  const pending = admitted.lease.controlTask!(query, context); await started;
  assert.equal(await admitted.lease.retire(), "denied"); assert.equal(await invocation.isSettled(), false);
  assert.equal((await assembly.admission.acquire({...f.owner, automationId: randomUUID()})).kind, "busy");
  release(); const outcome = await pending; assert.equal(outcome.kind, "settled");
  assert.equal(starts, 1); assert.equal(controls, 1); assert.equal(await admitted.lease.retire(), "unconfirmed");
  // The same tool can start a new task or cancel one. A tool-name allowlist must not admit its start form.
  await admitted.lease.controlTask!({name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify(input)}, context);
  await admitted.lease.controlTask!({...query, argumentsJson: JSON.stringify({hostIncarnationId: input.hostIncarnationId,
    workspaceId: input.workspaceId, selection: {kind: "source", modelId: "synthetic/model"}})}, context);
  await admitted.lease.controlTask!({...query, argumentsJson: JSON.stringify({hostIncarnationId: input.hostIncarnationId,
    workspaceId: input.workspaceId, selection: {kind: "plan-step", fingerprint: input.fingerprint, step: 2}})}, context);
  assert.equal(starts, 1); assert.equal(controls, 1);
  nativeDone = true; assert.equal(await admitted.lease.retire(), "retired");
  assert.equal((await assembly.inspect()).phase, "idle"); assert.equal(f.state.reads, 0);
});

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
