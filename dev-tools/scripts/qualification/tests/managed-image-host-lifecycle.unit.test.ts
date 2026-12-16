import test,{type TestContext} from "node:test";
import type {BigIntStats} from "node:fs";
import assert from "node:assert/strict";
import path from "node:path";
import os from "node:os";
import {ChildProcess} from "node:child_process";
import {mkdtemp,mkdir,writeFile,readFile,lstat,realpath,rm,link,rename} from "node:fs/promises";
import {allocateManagedImageRun,managedImageFailureFacts,requestManagedImageSnapshot,readManagedImageSnapshotRequest} from "../visual-composer/managed-image-host-lifecycle";
import type {observeOwnedNativeProcessExit} from "../visual-composer/owned-native-process-exit.mjs";
import {qualifyManagedImageWorkflow} from "../visual-composer/headless-managed-image-workflow";

const runId="a".repeat(32),source="source."+"b".repeat(64);
const rawFrame={type:"headless-image-native-observation"as const,runId,sourceRevision:source,serverPid:101,parentPid:process.pid,imagePid:102};
type Failure="snapshot"|"server-admission"|"image-admission"|"outcome"|"observer-close"|"original-close"|"child-close"|"source";
async function fixture(context:Pick<TestContext,"after">,failure?:Failure,setup?:(root:string)=>Promise<void>){
 const parent=await realpath(os.tmpdir()),root=await mkdtemp(path.join(parent,"managed-image-life-"));
 let identity:BigIntStats|undefined,removed=false;
 // Register before any setup await. Unknown or replaced roots remain untouched.
 context.after(async()=>{
  if(removed)return;
  const original=identity;assert.ok(original,"Original scratch identity is unavailable; retain its files.");
  assert.equal(path.dirname(root),parent);assert.match(path.basename(root),/^managed-image-life-[A-Za-z0-9]+$/);
  assert.equal(await realpath(root),root);const current=await lstat(root,{bigint:true});
  assert.ok(current.isDirectory()&&!current.isSymbolicLink());assert.equal(current.dev,original.dev);assert.equal(current.ino,original.ino);
  await rm(root,{recursive:true});removed=true;
 });
 identity=await lstat(root,{bigint:true});
 assert.equal(path.dirname(root),parent);assert.equal(await realpath(root),root);
 await setup?.(root);
 await mkdir(path.join(root,"artifacts/qualification/visual-composer/d"),{recursive:true});
 const child=Object.assign(new ChildProcess(),{pid:101,connected:true});
 const observations:number[]=[],closed:number[]=[];let originalCalls=0;
 const observe:typeof observeOwnedNativeProcessExit=async(target,options)=>{
  assert.equal(options?.rootPid,process.pid);observations.push(target);
  if(failure==="server-admission"&&target===101)throw Error("Synthetic native admission failure.");
  const chain=target===101?[101,process.pid]:[102,101,process.pid];
  const outcome=failure==="outcome"&&target===102?Promise.reject(Error("Synthetic native outcome failure.")):
   Promise.resolve({phase:"exited"as const,pid:target,rootPid:process.pid,exitCode:0,retired:chain.slice(0,-1).map(pid=>({pid,exitCode:0}))});
  void outcome.catch(()=>{});
  return {admission:{pid:target,rootPid:process.pid,parentPid:failure==="image-admission"&&target===102?999:chain[1],chain},outcome,
   async close(){closed.push(target);if(failure==="observer-close"&&target===102)throw Error("Synthetic observer close failure.");}};
 };
 const owner=await allocateManagedImageRun(root,runId,{observeExit:observe,
  async snapshot(){if(failure==="snapshot")throw Error("Synthetic missing worker.");return rawFrame;},
  async assertSource(actual,revision){assert.equal(actual,root);assert.equal(revision,source);if(failure==="source")throw Error("Synthetic source mismatch.");}});
 const close=owner.bindOriginalHost(child,source,async()=>{
  originalCalls++;Object.defineProperties(child,{exitCode:{value:0},signalCode:{value:null},connected:{value:false}});
  if(failure!=="child-close")child.emit("close",0,null);
  if(failure==="original-close")throw Error("Synthetic original shutdown refusal.");
 });
 return {root,owner,child,close,observations,closed,originalCalls:()=>originalCalls};
}

test("original native server/image proof permits only its fresh profile retirement",async(context)=>{
 const f=await fixture(context);
  await writeFile(path.join(f.owner.runRoot,"owned.txt"),"synthetic");
  const proof=await f.close();assert.deepEqual(f.observations,[101,102]);assert.deepEqual(f.closed,[101,102]);assert.equal(f.originalCalls(),1);
  assert.equal(proof.original_server_closed,true);assert.equal(proof.original_image_native_exit_confirmed,true);assert.equal(proof.native_observers_closed,true);assert.equal(proof.fresh_profile_removed,false);
  const retired=await f.owner.retire(async()=>{});assert.equal(retired.fresh_profile_removed,true);assert.equal(retired.bytes,9);
  await assert.rejects(lstat(f.owner.runRoot),{code:"ENOENT"});await assert.rejects(f.close());await assert.rejects(f.owner.retire(async()=>{}));
});
test("retirement needs the original bound close and allocation never adopts an old directory",async(context)=>{
 const f=await fixture(context);
  await assert.rejects(f.owner.retire(async()=>{}));await assert.rejects(allocateManagedImageRun(f.root,runId),{code:"EEXIST"});
  assert.throws(()=>f.owner.bindOriginalHost(f.child,source,async()=>{}));assert.ok((await lstat(f.owner.runRoot)).isDirectory());
});
for(const failure of ["snapshot","server-admission","image-admission","outcome","observer-close","original-close","child-close"]as const)
test(`unknown ${failure} proof closes original resources but retains the profile`,async(context)=>{
 const f=await fixture(context,failure);
  await writeFile(path.join(f.owner.runRoot,"retained.txt"),"retained");
  let error:unknown;try{await f.close();assert.fail("Unknown cleanup cannot pass.");}catch(value){error=value;}
  const facts=managedImageFailureFacts(error);assert.ok(facts);assert.equal(facts.fresh_profile_removed,false);assert.equal(f.originalCalls(),1);
  if(failure==="snapshot"){assert.deepEqual(f.observations,[101]);assert.equal(facts.original_server_closed,true);assert.equal(facts.original_image_native_exit_confirmed,false);assert.equal(facts.failure_stage,"image-identity");}
  if(failure==="outcome"){assert.equal(facts.original_server_closed,true);assert.equal(facts.native_observers_closed,false);assert.equal(facts.failure_stage,"image-native-exit");}
  await assert.rejects(f.owner.retire(async()=>{}));assert.equal(await readFile(path.join(f.owner.runRoot,"retained.txt"),"utf8"),"retained");
  assert.equal(managedImageFailureFacts({...facts}),undefined);
});
test("source mismatch cannot spend a valid native proof on deletion",async(context)=>{
 const f=await fixture(context,"source");
  await f.close();await assert.rejects(f.owner.retire(async()=>{}),error=>managedImageFailureFacts(error)?.failure_stage==="source-check");
  assert.ok((await lstat(f.owner.runRoot)).isDirectory());await assert.rejects(f.owner.retire(async()=>{}));
});
test("a replaced directory identity is retained after valid native shutdown",async(context)=>{
 const f=await fixture(context);
  await f.close();const moved=path.join(f.root,"original-owned-run");assert.equal(path.dirname(moved),f.root);
  assert.ok(!path.relative(f.root,f.owner.runRoot).startsWith(".."));await rename(f.owner.runRoot,moved);await mkdir(f.owner.runRoot);
  await assert.rejects(f.owner.retire(async()=>{}),error=>managedImageFailureFacts(error)?.failure_stage==="profile-validation");
  assert.ok((await lstat(moved)).isDirectory());assert.ok((await lstat(f.owner.runRoot)).isDirectory());
});
test("linked files preserve both data names and refuse recursive retirement",async(context)=>{
 const f=await fixture(context);
  const original=path.join(f.root,"owned-source.txt"),alias=path.join(f.owner.runRoot,"linked.txt");
  await writeFile(original,"synthetic-linked-data");await link(original,alias);await f.close();
  await assert.rejects(f.owner.retire(async()=>{}));assert.equal(await readFile(original,"utf8"),"synthetic-linked-data");assert.equal(await readFile(alias,"utf8"),"synthetic-linked-data");
});
test("private snapshot request rejects active, foreign and additional fields",()=>{
 const request={type:"managed-image-native-snapshot",nonce:"c".repeat(32),runId,sourceRevision:source};assert.equal(readManagedImageSnapshotRequest(request,runId,source),request.nonce);
 let traps=0;const active=()=>{traps++;throw Error("Synthetic active frame.");};
 for(const value of [{...request,runId:"d".repeat(32)},{...request,sourceRevision:"source."+"d".repeat(64)},{...request,nonce:"bad"},{...request,extra:true},Object.defineProperty({...request},"nonce",{get:active}),new Proxy(request,{get:active,ownKeys:active})])assert.throws(()=>readManagedImageSnapshotRequest(value,runId,source));
 assert.equal(traps,0);
});
test("snapshot IPC binds its nonce and current original server identity",async()=>{
 const child=Object.assign(new ChildProcess(),{pid:101,connected:true});
 Object.defineProperty(child,"send",{value:(message:{nonce:string},callback:(error:null)=>void)=>{
  callback(null);queueMicrotask(()=>{child.emit("message",{type:"managed-image-native-snapshot-result",nonce:"d".repeat(32),ok:true,observation:rawFrame});
   child.emit("message",{type:"managed-image-native-snapshot-result",nonce:message.nonce,ok:true,observation:rawFrame});});return true;}});
 assert.deepEqual(await requestManagedImageSnapshot(child,runId,source),rawFrame);assert.equal(child.listenerCount("message"),0);assert.equal(child.listenerCount("exit"),0);
});
test("snapshot IPC refuses a foreign image frame and releases its listeners",async()=>{
 const child=Object.assign(new ChildProcess(),{pid:101,connected:true});
 Object.defineProperty(child,"send",{value:(message:{nonce:string})=>{queueMicrotask(()=>child.emit("message",{type:"managed-image-native-snapshot-result",nonce:message.nonce,ok:true,observation:{...rawFrame,serverPid:999}}));return true;}});
 await assert.rejects(requestManagedImageSnapshot(child,runId,source));assert.equal(child.listenerCount("message"),0);
 await assert.rejects(requestManagedImageSnapshot(Object.assign(new ChildProcess(),{pid:101,connected:false}),runId,source));
});
test("imported real-host definition refuses a call without its explicit actual-run flag",async()=>{
 assert.notEqual(process.argv[2],"--run-managed");await assert.rejects(qualifyManagedImageWorkflow(),{code:"ERR_ASSERTION"});
});
for(const variant of ["observation-proxy","observation-accessor","unknown-nested-proxy","wrong-nonce-proxy"]as const)
test(`snapshot envelope is passive for ${variant}`,async()=>{
 let hooks=0;const active=()=>{hooks++;throw Error("Synthetic nested hook.");};
 const proxy=new Proxy(rawFrame,{getPrototypeOf:active,ownKeys:active,getOwnPropertyDescriptor:active});
 const observation=variant==="observation-accessor"?Object.defineProperty({...rawFrame},"imagePid",{get:active}):variant==="unknown-nested-proxy"?{...rawFrame,extra:proxy}:proxy;
 const child=Object.assign(new ChildProcess(),{pid:101,connected:true});
 Object.defineProperty(child,"send",{value:(message:{nonce:string})=>{
  queueMicrotask(()=>{child.emit("message",{type:"managed-image-native-snapshot-result",nonce:variant==="wrong-nonce-proxy"?"d".repeat(32):message.nonce,ok:true,observation});
   if(variant==="wrong-nonce-proxy")child.emit("message",{type:"managed-image-native-snapshot-result",nonce:message.nonce,ok:true,observation:rawFrame});});return true;}});
 if(variant==="wrong-nonce-proxy")assert.deepEqual(await requestManagedImageSnapshot(child,runId,source),rawFrame);
 else await assert.rejects(requestManagedImageSnapshot(child,runId,source));
 assert.equal(hooks,0);assert.equal(child.listenerCount("message"),0);
});
test("failed evidence publication preserves the native-qualified profile",async(context)=>{
 const f=await fixture(context);
  await writeFile(path.join(f.owner.runRoot,"retained.txt"),"retained");await f.close();let publications=0;
  await assert.rejects(f.owner.retire(async()=>{publications++;throw Error("Synthetic publication failure.");}),error=>managedImageFailureFacts(error)?.failure_stage==="evidence-publication");
  assert.equal(publications,1);assert.equal(await readFile(path.join(f.owner.runRoot,"retained.txt"),"utf8"),"retained");
  await assert.rejects(f.owner.retire(async()=>{}));
});
test("evidence is persisted while the original profile still exists",async(context)=>{
 const f=await fixture(context);
  const output=path.join(f.root,"external-host-evidence.json");await f.close();
  await f.owner.retire(async()=>{assert.ok((await lstat(f.owner.runRoot)).isDirectory());await writeFile(output,"synthetic-evidence",{flag:"wx",flush:true});});
  assert.equal(await readFile(output,"utf8"),"synthetic-evidence");await assert.rejects(lstat(f.owner.runRoot),{code:"ENOENT"});
});
test("scratch cleanup is registered before a setup rejection",async(context)=>{
 let registered:(()=>Promise<void>)|undefined,allocated:string|undefined;
 const hook:Pick<TestContext,"after">={after(fn){const operation=fn;assert.ok(operation);registered=async()=>{await operation(context,()=>{});};}};
 context.after(async()=>{await registered?.();});
 await assert.rejects(fixture(hook,undefined,async root=>{allocated=root;throw Error("Synthetic setup rejection.");}));
 assert.ok(allocated&&registered);assert.ok((await lstat(allocated)).isDirectory());
 await registered();await assert.rejects(lstat(allocated),{code:"ENOENT"});
});
