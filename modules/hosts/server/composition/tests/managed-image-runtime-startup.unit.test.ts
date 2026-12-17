import assert from "node:assert/strict";
import {test,type TestContext} from "node:test";
import {composeManagedImageRuntimeStartup,type ManagedImageRuntimeStartupOptions} from "../composeManagedImageRuntimeStartup";
import type {ComfyUiRuntimeSupervisor,ComfyUiRuntimeDeviceMode,ComfyUiRuntimeStatus} from "../../../../adapters/runtime/comfyui";
import type {RuntimeImageTaskAdmission} from "../../../../application/ports/runtime";

function fixture(t:TestContext){
  const state={open:true,allowed:true,selects:0,creates:0,normal:0,installed:0,stops:0,fallbacks:0,missingInstalled:false,
    mode:"cpu" as ComfyUiRuntimeDeviceMode,fallback:false,status:"stopped" as ComfyUiRuntimeStatus,
    selectWait:undefined as Promise<void>|undefined,factoryWait:undefined as Promise<void>|undefined,nativeWait:undefined as Promise<void>|undefined,
    ordinaryChecks:0,ordinaryCheckWait:undefined as Promise<void>|undefined,ordinaryCheckDenied:false,
    stopWait:undefined as Promise<void>|undefined,
    startFailure:false,stopFailure:false,startResult:undefined as unknown,stopResult:undefined as unknown};
  const owners:ComfyUiRuntimeSupervisor[]=[],releases:(()=>void)[]=[];
  const gate=()=>{let release!:()=>void;const promise=new Promise<void>(resolve=>{release=resolve;});releases.push(release);return {promise,release};};
  const control:RuntimeImageTaskAdmission={assertCurrent(){if(!state.allowed)throw Error("Synthetic withdrawal");},async assertAllowed(){if(!state.allowed)throw Error("Synthetic withdrawal");}};
  const options:ManagedImageRuntimeStartupOptions={defaultMode:"cpu",
    assertAccepting(){if(!state.open)throw Error("Synthetic host closure");},
    async selectMode(){state.selects++;await state.selectWait;return {mode:state.mode,allowCpuFallback:state.fallback};},
    async checkOrdinaryStart(){state.ordinaryChecks++;await state.ordinaryCheckWait;
      if(state.ordinaryCheckDenied)throw Error("Synthetic installation unavailable");},
    async createSupervisor(mode,admission,installedOnly){
      state.creates++;await state.factoryWait;
      const original:ComfyUiRuntimeSupervisor={async start(){state.normal++;await state.nativeWait;
        if(state.startFailure&&mode==="cuda")throw Error("Synthetic CUDA failure");state.status="ready";return state.startResult as never;},
        ...(!state.missingInstalled?{async startWithoutInstalling(){state.installed++;await admission.assertAllowed();admission.assertCurrent();
          await state.nativeWait;admission.assertCurrent();if(state.startFailure)throw Error("Synthetic CUDA failure");state.status="ready";return state.startResult as never;}}:{}),
        async stop(){state.stops++;await state.stopWait;if(state.stopFailure)throw Error("Synthetic Stop failure");state.status="stopped";return state.stopResult as never;},
        getStatus:()=>state.status,isRunning:()=>state.status==="ready",getRuntimeDeviceMode:()=>mode,
        getRecentRuntimeOutput:()=>[],async getHealth(){return {status:state.status,url:"http://controlled.invalid",port:8188,lastCheckAt:0};}};
      assert.equal(typeof installedOnly,"boolean");owners.push(original);return original;
    },
    supervisorChanged(){},mayUseCpuFallback:()=>true,async recordCpuFallback(){state.fallbacks++;}};
  const port=composeManagedImageRuntimeStartup(options);
  t.after(async()=>{for(const release of releases)release();try{await port.stop();}catch{/* Only controlled memory objects exist. No native closure is claimed. */}});
  return {state,options,port,control,gate,owners};
}

test("Managed startup is inert and uses the same original supervisor for ordinary and installed-only starts",async t=>{
  const f=fixture(t);assert.equal(f.state.selects+f.state.creates,0);assert.equal(f.port.getLifecycleState(),"uninitialized");
  await f.port.start();await f.port.startWithoutInstalling(f.control);
  assert.deepEqual([f.state.creates,f.state.normal,f.state.installed],[1,1,1]);assert.equal(f.port.getLifecycleState(),"ready");
  assert.equal(f.state.ordinaryChecks,1);
});

test("Managed rechecks ordinary admission on a cached supervisor after Stop",async t=>{
  const f=fixture(t);
  await f.port.start();await f.port.stop();
  f.state.ordinaryCheckDenied=true;
  await assert.rejects(f.port.start(),{message:"Synthetic installation unavailable"});
  assert.deepEqual([f.state.ordinaryChecks,f.state.creates,f.state.normal,f.state.fallbacks],[2,1,1,0]);
  assert.equal(f.port.getLifecycleState(),"stopped");
  f.state.ordinaryCheckDenied=false;
  await f.port.start();
  assert.deepEqual([f.state.ordinaryChecks,f.state.creates,f.state.normal],[3,1,2]);
});

test("Managed Stop joins a pending original ordinary admission and prevents launch",async t=>{
  const f=fixture(t),gate=f.gate();f.state.ordinaryCheckWait=gate.promise;
  const rejected=assert.rejects(f.port.start());
  await new Promise<void>(resolve=>setImmediate(resolve));
  assert.equal(f.state.ordinaryChecks,1);
  let stopped=false;
  const closing=f.port.stop().then(()=>{stopped=true;});
  await new Promise<void>(resolve=>setImmediate(resolve));
  assert.equal(stopped,false);
  gate.release();await rejected;await closing;
  assert.deepEqual([f.state.creates,f.state.normal,f.state.stops],[1,0,1]);
});

test("Managed ordinary admission denial cannot trigger CPU recovery",async t=>{
  const f=fixture(t);f.state.mode="cuda";f.state.fallback=true;f.state.ordinaryCheckDenied=true;
  await assert.rejects(f.port.start(),{message:"Synthetic installation unavailable"});
  assert.deepEqual([f.state.ordinaryChecks,f.state.creates,f.state.normal,f.state.fallbacks],[1,1,0,0]);
});

test("Managed checks current installation after closing the previous mode",async t=>{
  const f=fixture(t);await f.port.start();
  const gate=f.gate();f.state.mode="directml";f.state.stopWait=gate.promise;
  const rejected=assert.rejects(f.port.start(),{message:"Synthetic installation unavailable"});
  await new Promise<void>(resolve=>setImmediate(resolve));
  assert.deepEqual([f.state.stops,f.state.ordinaryChecks],[1,1]);
  f.state.ordinaryCheckDenied=true;gate.release();await rejected;
  assert.deepEqual([f.state.ordinaryChecks,f.state.normal],[2,1]);
});

test("Managed startup joins identical ordinary requests and refuses mixed concurrent owners",async t=>{
  const f=fixture(t),gate=f.gate();f.state.selectWait=gate.promise;
  const first=f.port.start(),second=f.port.start();assert.equal(first,second);
  await assert.rejects(f.port.startWithoutInstalling(f.control));gate.release();await first;
  assert.equal(f.state.normal,1);assert.equal(f.state.installed,0);
});

test("Managed ordinary CUDA recovery stays bounded to one CPU attempt",async t=>{
  const f=fixture(t);f.state.mode="cuda";f.state.fallback=f.state.startFailure=true;
  await f.port.start();assert.deepEqual([f.state.normal,f.state.installed,f.state.fallbacks,f.state.stops],[2,0,1,1]);
  assert.equal(f.state.ordinaryChecks,2);
  assert.equal(f.port.getRuntimeDeviceMode(),"cpu");
});

test("Managed installed-only failure never falls back to ordinary or another runtime mode",async t=>{
  const f=fixture(t);f.state.mode="cuda";f.state.fallback=f.state.startFailure=true;
  await assert.rejects(f.port.startWithoutInstalling(f.control));
  assert.deepEqual([f.state.normal,f.state.installed,f.state.fallbacks],[0,1,0]);
});

test("Managed supervisor missing installed-only support preserves ordinary startup without a fallback",async t=>{
  const f=fixture(t);f.state.missingInstalled=true;
  await assert.rejects(f.port.startWithoutInstalling(f.control));assert.equal(f.state.normal,0);
  await f.port.start();assert.equal(f.state.normal,1);
});

for(const stage of ["selection","factory","native"] as const)test(`Managed installed startup refuses withdrawal during ${stage}`,async t=>{
  const f=fixture(t),gate=f.gate();
  if(stage==="selection")f.state.selectWait=gate.promise;else if(stage==="factory")f.state.factoryWait=gate.promise;else f.state.nativeWait=gate.promise;
  const run=f.port.startWithoutInstalling(f.control);await new Promise<void>(resolve=>setImmediate(resolve));
  f.state.allowed=false;gate.release();await assert.rejects(run);assert.equal(f.state.normal,0);
  assert.equal(f.state.installed,stage==="native"?1:0);
});

for(const stage of ["selection","factory"] as const)test(`Managed Stop joins original ${stage} and prevents a late native start`,async t=>{
  const f=fixture(t),gate=f.gate();if(stage==="selection")f.state.selectWait=gate.promise;else f.state.factoryWait=gate.promise;
  const start=f.port.startWithoutInstalling(f.control);const rejected=assert.rejects(start);
  await new Promise<void>(resolve=>setImmediate(resolve));let closed=false;
  const stopped=f.port.stop().then(()=>{closed=true;});await new Promise<void>(resolve=>setImmediate(resolve));assert.equal(closed,false);
  gate.release();await rejected;await stopped;
  assert.equal(f.state.normal+f.state.installed,0);assert.equal(f.state.stops,stage==="factory"?1:0);
});

for(const method of ["start","stop"] as const)test(`Managed nonvoid original ${method} remains unconfirmed`,async t=>{
  const f=fixture(t);
  if(method==="start"){f.state.startResult=1;await assert.rejects(f.port.startWithoutInstalling(f.control));}
  else{await f.port.startWithoutInstalling(f.control);f.state.stopResult=1;await assert.rejects(f.port.stop());}
  assert.equal(f.port.getLifecycleState(),"unhealthy");await assert.rejects(f.port.start());
});

test("Managed failed original Stop cannot become restart permission",async t=>{
  const f=fixture(t);await f.port.startWithoutInstalling(f.control);f.state.stopFailure=true;
  await assert.rejects(f.port.stop());assert.equal(f.port.getLifecycleState(),"unhealthy");await assert.rejects(f.port.start());
});

test("Managed mode changes stop the exact original owner before replacing it",async t=>{
  const f=fixture(t);await f.port.startWithoutInstalling(f.control);const first=f.owners[0];f.state.mode="directml";
  await f.port.startWithoutInstalling(f.control);assert.equal(f.state.stops,1);assert.equal(f.owners.length,2);assert.notEqual(f.owners[1],first);
});

test("Managed active selection results and changed original callbacks cannot enter native work",async t=>{
  const f=fixture(t);let hooks=0;
  f.options.selectMode=async()=>new Proxy({},{ownKeys(){hooks++;throw Error("Never inspect");}}) as never;
  await assert.rejects(f.port.start());assert.equal(hooks+f.state.creates,0);
  // A distinct original assembly exercises active fulfillment, not a replaced callback.
  const g=fixture(t),original=g.options.selectMode;
  const proxy=new Proxy({},{ownKeys(){hooks++;throw Error("Never inspect");}});
  const options={...g.options,selectMode:async()=>proxy as never};const port=composeManagedImageRuntimeStartup(options);
  await assert.rejects(port.start());assert.equal(hooks+g.state.creates,0);await port.stop();
  assert.equal(g.options.selectMode,original);
});
