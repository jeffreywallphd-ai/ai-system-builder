/** Private original-process observations for later native admission.
 * These records do not prove exit, cleanup, no-entry or generation success. */
import path from "node:path";
import {types} from "node:util";
import type {ChildProcess,spawn} from "node:child_process";

type Selection=Readonly<{python:string;installRoot:string;runId:string;sourceRevision:string}>;
export type ManagedImageProcessObservation=Readonly<{type:"headless-image-native-observation";
  runId:string;sourceRevision:string;serverPid:number;parentPid:number;imagePid:number}>;
const unavailable=()=>new Error("Original Managed image process observation is unavailable.");
const pid=(value:unknown):value is number=>Number.isInteger(value)&&Number(value)>=1&&Number(value)<=0xffffffff;
function record(raw:unknown,keys:readonly string[]){
  if(!raw||typeof raw!=="object"||types.isProxy(raw)||![Object.prototype,null].includes(Object.getPrototypeOf(raw)))throw unavailable();
  const own=Reflect.ownKeys(raw);if(own.length!==keys.length||own.some(k=>typeof k!=="string"||!keys.includes(k)))throw unavailable();
  const result:Record<string,unknown>=Object.create(null);
  for(const key of keys){const field=Object.getOwnPropertyDescriptor(raw,key);
    if(!field||!field.enumerable||!("value"in field))throw unavailable();result[key]=field.value;}
  return result;
}
function selection(raw:Selection):Selection{
  const value=record(raw,["python","installRoot","runId","sourceRevision"]);
  for(const key of ["python","installRoot"]){const item=value[key];
    if(typeof item!=="string"||!path.isAbsolute(item)||path.resolve(item)!==item||/^[\\/]{2}/.test(item)||/[\0\r\n]/.test(item)||item.length>4096)throw unavailable();}
  if(value.python!==path.join(value.installRoot as string,".venv",process.platform==="win32"?"Scripts/python.exe":"bin/python"))throw unavailable();
  if(typeof value.runId!=="string"||!/^[a-f0-9]{32}$/.test(value.runId)||typeof value.sourceRevision!=="string"||!/^source\.[a-f0-9]{64}$/.test(value.sourceRevision))throw unavailable();
  return Object.freeze({...value})as Selection;
}
const data=(raw:object,key:string)=>{const field=Object.getOwnPropertyDescriptor(raw,key);if(!field||!("value"in field))throw unavailable();return field.value as unknown;};

/** Invoke the original spawn with its exact receiver/arguments. Observation
 * cannot replace a return value or throw after the original spawn succeeds. */
export function createManagedImageProcessObserver(raw:Selection){
  const selected=selection(raw),serverPid=process.pid,parentPid=process.ppid;
  const children:{child:ChildProcess;pid:unknown}[]=[];let invalid=false,wrapped=false;
  const matches=(args:readonly unknown[])=>{
    const [command,parameters,options]=args;
    if(command!==selected.python)return false;
    if(!Array.isArray(parameters)||types.isProxy(parameters))throw unavailable();
    if(data(parameters,"0")!=="main.py")return false;
    if(!options||typeof options!=="object"||types.isProxy(options))throw unavailable();
    return data(options,"cwd")===selected.installRoot;
  };
  return Object.freeze({
    wrapSpawn(original:typeof spawn):typeof spawn{
      if(wrapped||typeof original!=="function"||types.isProxy(original))throw unavailable();wrapped=true;
      return function(this:unknown,...args:Parameters<typeof spawn>){
        let before:boolean|undefined;
        try{before=matches(args);}catch{invalid=true;}
        const child=Reflect.apply(original,this,args)as ChildProcess;
        try{
          // Bind classification to the original entry, not arguments rewritten
          // by another wrapper. Neither refusal can alter original execution.
          if(before===undefined||matches(args)!==before)throw unavailable();
          if(!before)return child;
          if(!child||typeof child!=="object"||types.isProxy(child))throw unavailable();
          if(children.length>=4)throw unavailable();
          children.push({child,pid:data(child,"pid")});
        }catch{invalid=true;}
        return child;
      }as typeof spawn;
    },
    snapshot():ManagedImageProcessObservation{
      if(invalid||!wrapped||children.length!==1)throw unavailable();
      const original=children[0];
      if(!pid(original.pid)||data(original.child,"pid")!==original.pid||data(original.child,"exitCode")!==null||data(original.child,"signalCode")!==null)throw unavailable();
      return Object.freeze({type:"headless-image-native-observation",runId:selected.runId,sourceRevision:selected.sourceRevision,serverPid,parentPid,imagePid:original.pid});
    },
  });
}

/** Admit only the exact current original-server private IPC identity. A valid
 * snapshot is an input to the native observer, never a native outcome. */
export function captureManagedImageProcessObservation(raw:unknown,expected:Readonly<{runId:string;sourceRevision:string;serverPid:number;parentPid:number}>):ManagedImageProcessObservation{
  const bound=record(expected,["runId","sourceRevision","serverPid","parentPid"]);
  if(typeof bound.runId!=="string"||!/^[a-f0-9]{32}$/.test(bound.runId)||typeof bound.sourceRevision!=="string"||!/^source\.[a-f0-9]{64}$/.test(bound.sourceRevision)||!pid(bound.serverPid)||!pid(bound.parentPid)||bound.serverPid===bound.parentPid)throw unavailable();
  const value=record(raw,["type","runId","sourceRevision","serverPid","parentPid","imagePid"]);
  if(value.type!=="headless-image-native-observation"||value.runId!==bound.runId||value.sourceRevision!==bound.sourceRevision||value.serverPid!==bound.serverPid||value.parentPid!==bound.parentPid||!pid(value.imagePid)||value.imagePid===value.serverPid||value.imagePid===value.parentPid)throw unavailable();
  return Object.freeze({...value})as ManagedImageProcessObservation;
}
