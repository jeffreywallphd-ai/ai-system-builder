import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import type {RuntimeImageTaskAdmission} from "../../../application/ports/runtime";
import {captureOriginalModelData, originalModelMethod, observeOriginalModelPromise} from "../../../application/use-cases/model/original-model-task-support";
import type {ComfyUiRuntimeSupervisor, ComfyUiRuntimeDeviceMode} from "../../../adapters/runtime/comfyui";

interface ModeSelection {readonly mode:ComfyUiRuntimeDeviceMode;readonly allowCpuFallback:boolean;}
export interface ManagedImageRuntimeStartupOptions {
  readonly defaultMode:ComfyUiRuntimeDeviceMode;
  assertAccepting():void;
  selectMode():Promise<ModeSelection>;
  checkOrdinaryStart():Promise<void>;
  createSupervisor(mode:ComfyUiRuntimeDeviceMode,admission:RuntimeImageTaskAdmission,installedOnly:boolean):Promise<ComfyUiRuntimeSupervisor>;
  supervisorChanged(supervisor:ComfyUiRuntimeSupervisor|undefined,mode:ComfyUiRuntimeDeviceMode|undefined):void;
  mayUseCpuFallback(error:unknown):boolean;
  recordCpuFallback():Promise<void>;
}
const unavailable=()=>Error("Original server image startup is unavailable.");
const modes:readonly ComfyUiRuntimeDeviceMode[]=["auto","cpu","cuda","directml"];
const supervisorKeys=["start","startWithoutInstalling","stop","getStatus","getHealth","isRunning","getRecentRuntimeOutput","getRuntimeDeviceMode"] as const;

/** One original startup/Stop frame for the existing Managed image owner.
 * Installed-only work never invokes ordinary startup or CPU/install recovery.
 * Construction and status reads start no installer, provider or native work. */
export function composeManagedImageRuntimeStartup(options:ManagedImageRuntimeStartupOptions){
  if(types.isProxy(options))throw unavailable();
  const keys=["defaultMode","assertAccepting","selectMode","createSupervisor","supervisorChanged","mayUseCpuFallback","recordCpuFallback","checkOrdinaryStart"];
  const initial=readStrictPassiveRecord(options,keys);
  const callbackKeys=["assertAccepting","selectMode","createSupervisor","supervisorChanged","mayUseCpuFallback","recordCpuFallback","checkOrdinaryStart"] as const;
  const methods=callbackKeys.map(key=>originalModelMethod(options,key,unavailable));
  if(Object.keys(initial).length!==keys.length||!modes.includes(initial.defaultMode as ComfyUiRuntimeDeviceMode)||methods.some(value=>!value))throw unavailable();
  let supervisor:ComfyUiRuntimeSupervisor|undefined,mode:ComfyUiRuntimeDeviceMode|undefined,prototype:object|null;
  let captured:Record<string,Function|undefined>|undefined,uncertain=false,generation=0;
  let unknownSupervisor:unknown;
  let startFlight:Promise<void>|undefined,stopFlight:Promise<void>|undefined,installed=false,admission:RuntimeImageTaskAdmission|undefined;
  const pending=new Set<Promise<unknown>>();
  const structure=()=>{
    const row=readStrictPassiveRecord(options,keys);
    if(Object.keys(row).length!==keys.length||keys.some(key=>row[key]!==initial[key])||
      callbackKeys.some((key,index)=>originalModelMethod(options,key,unavailable)!==methods[index]))throw unavailable();
  };
  const same=(original:ComfyUiRuntimeSupervisor)=>{
    structure();
    if(supervisor!==original||types.isProxy(original)||Object.getPrototypeOf(original)!==prototype||!captured||
      supervisorKeys.some(key=>originalModelMethod(original,key,unavailable)!==captured![key]))throw unavailable();
  };
  async function observed<T>(action:()=>unknown):Promise<{value:T}>{
    let raw:unknown;
    try{raw=action();}catch{uncertain=true;throw unavailable();}
    const wait=observeOriginalModelPromise(raw,value=>({ok:true,value}),error=>({ok:false,error}));
    if(wait){pending.add(wait);void wait.then(()=>pending.delete(wait),()=>pending.delete(wait));}
    if(!wait||Object.getOwnPropertyDescriptor(raw,"then")){uncertain=true;throw unavailable();}
    const result=await wait as {ok:boolean;value?:T;error?:unknown};
    if(!result.ok)throw result.error;
    return {value:result.value as T};
  }
  const completed=async(action:()=>unknown)=>{if((await observed(action)).value!==undefined){uncertain=true;throw unavailable();}};
  function notify(original:ComfyUiRuntimeSupervisor|undefined,selected:ComfyUiRuntimeDeviceMode|undefined){
    structure();const value:unknown=Reflect.apply(methods[3]!,options,[original,selected]);
    if(value!==undefined){uncertain=true;observeOriginalModelPromise(value,()=>undefined,()=>undefined);throw unavailable();}
    structure();
  }
  async function stopOriginal(original:ComfyUiRuntimeSupervisor){
    try {same(original);const stop=captured!.stop!;
      await completed(()=>Reflect.apply(stop,original,[]));same(original);
    }catch{uncertain=true;throw unavailable();}
  }
  function start(installedOnly:boolean,supplied?:RuntimeImageTaskAdmission):Promise<void>{
    if(uncertain||stopFlight)return Promise.reject(unavailable());
    if(startFlight)return installedOnly===installed&&supplied===admission?startFlight:Promise.reject(unavailable());
    let controls:Record<string,unknown>|undefined;
    try{
      if(installedOnly){
        if(types.isProxy(supplied))throw unavailable();
        controls=readStrictPassiveRecord(supplied,["assertCurrent","assertAllowed"]);
        if(Object.keys(controls).length!==2||Object.values(controls).some(value=>typeof value!=="function"||types.isProxy(value)))throw unavailable();
      }
    }catch{return Promise.reject(unavailable());}
    const frame=generation;
    const current=()=>{
      structure();if(uncertain||stopFlight||frame!==generation)throw unavailable();
      const alive:unknown=Reflect.apply(methods[0]!,options,[]);
      if(alive!==undefined){uncertain=true;observeOriginalModelPromise(alive,()=>undefined,()=>undefined);throw unavailable();}
      if(controls){
        const latest=readStrictPassiveRecord(supplied,["assertCurrent","assertAllowed"]);
        if(latest.assertCurrent!==controls.assertCurrent||latest.assertAllowed!==controls.assertAllowed)throw unavailable();
        const yes:unknown=Reflect.apply(controls.assertCurrent as Function,supplied,[]);
        if(yes!==undefined){uncertain=true;observeOriginalModelPromise(yes,()=>undefined,()=>undefined);throw unavailable();}
      }
      structure();if(uncertain||stopFlight||frame!==generation)throw unavailable();
    };
    const allowed=async()=>{current();if(controls)await completed(()=>Reflect.apply(controls!.assertAllowed as Function,supplied,[]));current();};
    const combined:RuntimeImageTaskAdmission=Object.freeze({assertCurrent:current,assertAllowed:allowed});
    let ordinaryAdmissionDenied=false;
    const startMode=async(selected:ComfyUiRuntimeDeviceMode)=>{
      await allowed();
      if(supervisor&&mode!==selected){const previous=supervisor;await stopOriginal(previous);current();supervisor=undefined;captured=undefined;mode=undefined;notify(undefined,undefined);}
      if(!supervisor){
        const raw=(await observed<ComfyUiRuntimeSupervisor>(()=>Reflect.apply(methods[2]!,options,[selected,combined,installedOnly]))).value;
        // Capture the original returned object before any current callback can
        // withdraw it. Stop joins this frame and retains any late created owner.
        if(!raw||types.isProxy(raw)||types.isPromise(raw)||![Object.prototype,null].includes(Object.getPrototypeOf(raw))){
          unknownSupervisor=raw;uncertain=true;observeOriginalModelPromise(raw,()=>undefined,()=>undefined);throw unavailable();
        }
        let own:Record<string,Function|undefined>;
        try {own=Object.fromEntries(supervisorKeys.map(key=>[key,originalModelMethod(raw,key,unavailable)]));
          if(supervisorKeys.some(key=>key!=="startWithoutInstalling"&&!own[key]))throw unavailable();
        }catch{unknownSupervisor=raw;uncertain=true;throw unavailable();}
        supervisor=raw;prototype=Object.getPrototypeOf(raw);captured=own;mode=selected;
        notify(raw,selected);current();
      }
      const original=supervisor;same(original);
      const method=captured![installedOnly?"startWithoutInstalling":"start"];
      if(!method)throw unavailable();
      if(!installedOnly){
        try{await completed(()=>Reflect.apply(methods[6]!,options,[]));current();}
        catch(error){ordinaryAdmissionDenied=true;throw error;}
      }
      await allowed();same(original);
      await completed(()=>Reflect.apply(method,original,installedOnly?[combined]:[]));current();same(original);
    };
    const run=async()=>{
      await allowed();
      const selected=readStrictPassiveRecord(captureOriginalModelData((await observed(()=>Reflect.apply(methods[1]!,options,[]))).value,unavailable),["mode","allowCpuFallback"]);
      current();
      if(Object.keys(selected).length!==2||!modes.includes(selected.mode as ComfyUiRuntimeDeviceMode)||typeof selected.allowCpuFallback!=="boolean")throw unavailable();
      try{await startMode(selected.mode as ComfyUiRuntimeDeviceMode);}catch(error){
        if(installedOnly||ordinaryAdmissionDenied||uncertain||selected.mode!=="cuda"||selected.allowCpuFallback!==true)throw error;
        current();const retry:unknown=Reflect.apply(methods[4]!,options,[error]);current();
        if(retry!==true){if(typeof retry!=="boolean"){uncertain=true;observeOriginalModelPromise(retry,()=>undefined,()=>undefined);}throw error;}
        await completed(()=>Reflect.apply(methods[5]!,options,[]));current();
        if(supervisor){const previous=supervisor;await stopOriginal(previous);current();supervisor=undefined;captured=undefined;mode=undefined;notify(undefined,undefined);}
        await startMode("cpu");
      }
    };
    const operation=Promise.resolve().then(run);startFlight=operation;installed=installedOnly;admission=supplied;
    void operation.then(()=>{if(startFlight===operation){startFlight=undefined;admission=undefined;}},()=>{if(startFlight===operation){startFlight=undefined;admission=undefined;}});
    return operation;
  }
  return Object.freeze({start:()=>start(false),startWithoutInstalling:(control:RuntimeImageTaskAdmission)=>start(true,control),
    stop():Promise<void>{
      if(stopFlight)return stopFlight;
      generation++;const starting=startFlight,previous=supervisor;
      const operation=Promise.resolve().then(async()=>{
        if(previous)await stopOriginal(previous);
        if(starting)await Promise.allSettled([starting]);
        if(supervisor&&supervisor!==previous)await stopOriginal(supervisor);
        await Promise.allSettled([...pending]);
        if(uncertain||unknownSupervisor!==undefined)throw unavailable();
      });
      stopFlight=operation;void operation.then(()=>{if(stopFlight===operation)stopFlight=undefined;},()=>{if(stopFlight===operation)stopFlight=undefined;});return operation;
    },
    getLifecycleState(){
      if(uncertain||stopFlight)return "unhealthy";
      if(!supervisor)return startFlight?"starting":"uninitialized";
      try{same(supervisor);const value:unknown=Reflect.apply(captured!.getStatus!,supervisor,[]);
        if(typeof value!=="string"||!["stopped","starting","ready","unhealthy"].includes(value)){
          uncertain=true;observeOriginalModelPromise(value,()=>undefined,()=>undefined);return "unhealthy";
        }return value;
      }catch{return "unhealthy";}
    },
    getRecentRuntimeOutput(){if(!supervisor)return [];try{same(supervisor);return Reflect.apply(captured!.getRecentRuntimeOutput!,supervisor,[]);}catch{return [];}},
    getRuntimeDeviceMode(){return mode??initial.defaultMode as ComfyUiRuntimeDeviceMode;},
  });
}
