import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import {ChildProcess,type spawn} from "node:child_process";
import {createManagedImageProcessObserver,captureManagedImageProcessObservation} from "../visual-composer/managed-image-native-observation";
const installRoot=path.resolve(".local-codex/synthetic-image");
const selected={python:path.join(installRoot,".venv",process.platform==="win32"?"Scripts/python.exe":"bin/python"),installRoot,runId:"a".repeat(32),sourceRevision:"source."+"b".repeat(64)};
const child=(id=401)=>Object.assign(new ChildProcess(),{pid:id});
const original=(value:ChildProcess)=>function(){return value;}as typeof spawn;
const start=(observer:ReturnType<typeof createManagedImageProcessObserver>,value=child())=>{
 const wrapped=observer.wrapSpawn(original(value));assert.equal(wrapped(selected.python,["main.py"],{cwd:selected.installRoot}),value);return value;
};

test("original spawn keeps exact receiver, arguments and child identity",()=>{
 const observer=createManagedImageProcessObserver(selected),result=child(),receiver={synthetic:true},args=["main.py","--port","8188"],options={cwd:selected.installRoot};
 let calls=0;const operation=function(this:unknown,...actual:unknown[]){calls++;assert.equal(this,receiver);assert.equal(actual[0],selected.python);assert.equal(actual[1],args);assert.equal(actual[2],options);return result;}as typeof spawn;
 assert.equal(observer.wrapSpawn(operation).call(receiver,selected.python,args,options),result);assert.equal(calls,1);
 const snapshot=observer.snapshot();assert.deepEqual(snapshot,{type:"headless-image-native-observation",runId:selected.runId,sourceRevision:selected.sourceRevision,serverPid:process.pid,parentPid:process.ppid,imagePid:401});
 assert.ok(Object.isFrozen(snapshot));assert.equal(Object.keys(snapshot).length,6);
});
test("original throw identity is preserved and supplies no observation",()=>{
 const observer=createManagedImageProcessObserver(selected),failure=Error("Synthetic spawn refusal.");
 const wrapped=observer.wrapSpawn((()=>{throw failure;})as typeof spawn);
 assert.throws(()=>wrapped(selected.python,["main.py"],{cwd:selected.installRoot}),error=>error===failure);assert.throws(()=>observer.snapshot());
});
test("no launch or unrelated launch cannot supply an image identity",()=>{
 for(const args of [["other-python",["main.py"],{cwd:selected.installRoot}],[selected.python,["-c","synthetic"],{cwd:selected.installRoot}],[selected.python,["main.py"],{cwd:path.resolve("other")}]]as const){
  const observer=createManagedImageProcessObserver(selected),value=child(),wrapped=observer.wrapSpawn(original(value));
  assert.equal(Reflect.apply(wrapped,null,args),value);assert.throws(()=>observer.snapshot());
 }
 assert.throws(()=>createManagedImageProcessObserver(selected).snapshot());
});
test("observation does not invoke active arguments or change a successful spawn",()=>{
 for(const kind of ["parameters","options","proxy"]){
  let traps=0;const active=()=>{traps++;throw Error("Synthetic getter.");};
  const parameters=kind==="parameters"?Object.defineProperty([],"0",{get:active}):kind==="proxy"?new Proxy(["main.py"],{get:active,getOwnPropertyDescriptor:active}):["main.py"];
  const options=kind==="options"?Object.defineProperty({},"cwd",{get:active}):{cwd:selected.installRoot};
  const observer=createManagedImageProcessObserver(selected),value=child(),wrapped=observer.wrapSpawn(original(value));
  assert.equal(wrapped(selected.python,parameters,options),value);assert.equal(traps,0);assert.throws(()=>observer.snapshot());
 }
});
test("multiple or overflowing original image spawns are retained as unavailable",()=>{
 for(const count of [2,5]){const observer=createManagedImageProcessObserver(selected),value=child(),wrapped=observer.wrapSpawn(original(value));
  for(let i=0;i<count;i++)assert.equal(wrapped(selected.python,["main.py"],{cwd:selected.installRoot}),value);
  assert.throws(()=>observer.snapshot());
 }
});
test("changed, missing or already exited original identity refuses snapshot",()=>{
 // Deliberately malformed peer metadata; production readonly types stay intact.
 for(const mutate of [(value:ChildProcess)=>{Object.defineProperty(value,"pid",{value:402});},(value:ChildProcess)=>{Object.defineProperty(value,"exitCode",{value:0});},(value:ChildProcess)=>{Object.defineProperty(value,"signalCode",{value:"SIGTERM"});},(value:ChildProcess)=>{Object.defineProperty(value,"pid",{get(){assert.fail("No active child property.");}});}]){
  const observer=createManagedImageProcessObserver(selected),value=start(observer);mutate(value);assert.throws(()=>observer.snapshot());
 }
});
test("observer cannot wrap a second process source",()=>{
 const observer=createManagedImageProcessObserver(selected);observer.wrapSpawn(original(child()));assert.throws(()=>observer.wrapSpawn(original(child())));
});
test("selection rejects getters, proxies and unknown data without invoking them",()=>{
 let traps=0;const active=()=>{traps++;throw Error("Synthetic active selection.");};
 for(const value of [Object.defineProperty({...selected},"python",{get:active}),new Proxy(selected,{ownKeys:active,getPrototypeOf:active}),{...selected,extra:true},{...selected,runId:"foreign"},{...selected,sourceRevision:"unknown"},{...selected,python:"relative.exe"},{...selected,python:path.resolve("foreign/python.exe")}])assert.throws(()=>createManagedImageProcessObserver(value as typeof selected));
 assert.equal(traps,0);
});
const expected={runId:selected.runId,sourceRevision:selected.sourceRevision,serverPid:501,parentPid:502};
const wire={type:"headless-image-native-observation",...expected,imagePid:503};
test("private IPC capture returns only an exact bounded current identity",()=>{
 const result=captureManagedImageProcessObservation(wire,expected);assert.deepEqual(result,wire);assert.notEqual(result,wire);assert.ok(Object.isFrozen(result));
 assert.equal("exitCode"in result,false);assert.equal("cleanup"in result,false);
});
test("foreign, stale, duplicated or invalid IPC identities are refused",()=>{
 for(const value of [{...wire,runId:"c".repeat(32)},{...wire,sourceRevision:"source."+"c".repeat(64)},{...wire,serverPid:601},{...wire,parentPid:602},{...wire,imagePid:501},{...wire,imagePid:502},{...wire,imagePid:0},{...wire,imagePid:2**32},{...wire,imagePid:1.5},{...wire,exitCode:0}])assert.throws(()=>captureManagedImageProcessObservation(value,expected));
});
test("active or hidden IPC fields are refused without execution",()=>{
 let traps=0;const active=()=>{traps++;throw Error("Synthetic IPC getter.");};
 for(const value of [Object.defineProperty({...wire},"imagePid",{get:active}),new Proxy(wire,{ownKeys:active,getPrototypeOf:active}),Object.defineProperty({...wire},"type",{value:wire.type,enumerable:false}),Object.assign(Object.create({foreign:true}),wire)])assert.throws(()=>captureManagedImageProcessObservation(value,expected));
 assert.equal(traps,0);
});
test("malformed expected host bindings cannot admit an IPC identity",()=>{
 for(const value of [{...expected,parentPid:expected.serverPid},{...expected,sourceRevision:"unknown"},{...expected,serverPid:0},{...expected,runId:"unknown"},{...expected,extra:true}])assert.throws(()=>captureManagedImageProcessObservation(wire,value));
});
for(const field of ["parameters","cwd"]as const)for(const reverse of [false,true])
test(`original callback cannot rewrite ${field} ${reverse?"from matching to foreign":"from foreign to matching"}`,()=>{
 const observer=createManagedImageProcessObserver(selected),first=child(401),second=child(402);
 const parameters=[field==="parameters"&&!reverse?"foreign.py":"main.py"];
 const options={cwd:field==="cwd"&&!reverse?path.resolve("foreign-root"):selected.installRoot};
 let calls=0;
 const operation=function(_command:unknown,actualParameters:string[],actualOptions:{cwd:string}){
  calls++;
  if(reverse&&calls===1)return first;
  assert.equal(actualParameters,parameters);assert.equal(actualOptions,options);
  if(field==="parameters")actualParameters[0]=reverse?"foreign.py":"main.py";
  else actualOptions.cwd=reverse?path.resolve("foreign-root"):selected.installRoot;
  return second;
 }as typeof spawn;
 const wrapped=observer.wrapSpawn(operation);
 if(reverse)assert.equal(wrapped(selected.python,["main.py"],{cwd:selected.installRoot}),first);
 assert.equal(wrapped(selected.python,parameters,options),second);
 assert.equal(calls,reverse?2:1);assert.throws(()=>observer.snapshot());
});
