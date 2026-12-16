/** Private qualification composition. A snapshot proposes an original identity;
 * only original native outcomes can authorize fresh-profile retirement. */
import assert from "node:assert/strict";
import path from "node:path";
import {randomBytes} from "node:crypto";
import type {ChildProcess} from "node:child_process";
import {lstat,mkdir,realpath,readdir,rm} from "node:fs/promises";
import {types} from "node:util";
import {observeOwnedNativeProcessExit,type OwnedNativeProcessExitObserver} from "./owned-native-process-exit.mjs";
import {assertAssetSystemSourceIdentity} from "../asset-system-source-identity.mjs";
import {captureManagedImageProcessObservation,type ManagedImageProcessObservation} from "./managed-image-native-observation";

const unavailable=()=>new Error("The original Managed image lifetime is unavailable.");
const digest=/^source\.[a-f0-9]{64}$/;
const noncePattern=/^[a-f0-9]{32}$/;
const pid=(value:unknown):value is number=>Number.isSafeInteger(value)&&Number(value)>0&&Number(value)<=0xffffffff;
function passive(value:unknown,keys:readonly string[]){
  if(!value||typeof value!=="object"||types.isProxy(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw unavailable();
  const own=Reflect.ownKeys(value);if(own.length>keys.length||own.some(key=>typeof key!=="string"||!keys.includes(key)))throw unavailable();
  const result:Record<string,unknown>=Object.create(null);
  for(const key of own as string[]){const field=Object.getOwnPropertyDescriptor(value,key);
    if(!field||!field.enumerable||!("value"in field))throw unavailable();result[key]=field.value;}
  // Nested values remain opaque until their owning Node-safe codec admits them.
  return result;
}
export function readManagedImageSnapshotRequest(raw:unknown,runId:string,sourceRevision:string){
  const row=passive(raw,["type","nonce","runId","sourceRevision"]);
  if(Object.keys(row).length!==4||row.type!=="managed-image-native-snapshot"||typeof row.nonce!=="string"||!noncePattern.test(row.nonce)||
    typeof runId!=="string"||!noncePattern.test(runId)||typeof sourceRevision!=="string"||!digest.test(sourceRevision)||row.runId!==runId||row.sourceRevision!==sourceRevision)throw unavailable();
  return row.nonce;
}

/** Existing five-second private request window. No commands or paths cross IPC. */
export function requestManagedImageSnapshot(child:ChildProcess,runId:string,sourceRevision:string):Promise<ManagedImageProcessObservation>{
  if(!child||types.isProxy(child)||!pid(child.pid)||!child.connected||child.exitCode!==null||child.signalCode!==null||
    typeof child.send!=="function"||typeof runId!=="string"||!noncePattern.test(runId)||typeof sourceRevision!=="string"||!digest.test(sourceRevision))return Promise.reject(unavailable());
  const serverPid=child.pid,parentPid=process.pid,nonce=randomBytes(16).toString("hex");
  return new Promise((resolve,reject)=>{
    let settled=false;
    const finish=(error?:Error,value?:ManagedImageProcessObservation)=>{
      if(settled)return;settled=true;clearTimeout(timer);child.off("message",message);child.off("exit",exit);child.off("error",exit);
      if(error||!value)reject(error??unavailable());else resolve(value);
    };
    const exit=()=>finish(unavailable());
    const message=(raw:unknown)=>{
      try{
        const row=passive(raw,["type","nonce","ok","observation"]);
        if(row.type!=="managed-image-native-snapshot-result"||row.nonce!==nonce)return;
        if(row.ok!==true||Object.keys(row).length!==4)throw unavailable();
        finish(undefined,captureManagedImageProcessObservation(row.observation,{runId,sourceRevision,serverPid,parentPid}));
      }catch{finish(unavailable());}
    };
    const timer=setTimeout(exit,5000);
    child.on("message",message);child.once("exit",exit);child.once("error",exit);
    try{child.send!({type:"managed-image-native-snapshot",nonce,runId,sourceRevision},error=>{if(error)exit();});}catch{exit();}
  });
}

type Stage="allocated"|"server-native-admission"|"image-identity"|"image-native-admission"|"original-shutdown"|"server-native-exit"|"image-native-exit"|"observer-close"|"evidence-publication"|"source-check"|"profile-validation"|"profile-removal"|"complete";
type Facts=Readonly<{original_server_closed:boolean;original_image_native_exit_confirmed:boolean;native_observers_closed:boolean;fresh_profile_removed:boolean;failure_stage:Stage}>;
const failures=new WeakMap<object,Facts>();
export function managedImageFailureFacts(error:unknown){
  return error!==null&&(typeof error==="object"||typeof error==="function")?failures.get(error):undefined;
}
interface TrustedPeers {
  observeExit?:typeof observeOwnedNativeProcessExit;
  snapshot?:typeof requestManagedImageSnapshot;
  assertSource?:typeof assertAssetSystemSourceIdentity;
}
function fixedRunRoot(root:string,runId:string){
  if(typeof root!=="string"||!path.isAbsolute(root)||path.resolve(root)!==root||/^[\\/]{2}/.test(root)||/[\0\r\n]/.test(root)||root.length>4096||typeof runId!=="string"||!noncePattern.test(runId))throw unavailable();
  return path.join(root,"artifacts/qualification/visual-composer/d",`managed-${runId}`);
}
async function originalDirectory(root:string,target:string){
  const relative=path.relative(root,target);if(relative.startsWith("..")||path.isAbsolute(relative))throw unavailable();
  const parts=relative?relative.split(path.sep):[];
  for(let i=0;i<=parts.length;i++){
    const selected=path.join(root,...parts.slice(0,i)),stat=await lstat(selected);
    assert.ok(stat.isDirectory()&&!stat.isSymbolicLink());assert.equal(await realpath(selected),selected);
  }
  return lstat(target,{bigint:true});
}

/** Only this exclusive allocator mints retirement. Trusted function peers are
 * unit seams; no environment, declaration or request can select them. */
export async function allocateManagedImageRun(root:string,runId:string,peers:TrustedPeers={}){
  const runRoot=fixedRunRoot(root,runId),parent=path.dirname(runRoot);
  await originalDirectory(root,parent);await mkdir(runRoot,{recursive:false});
  const identity=await originalDirectory(root,runRoot);
  const observe=peers.observeExit??observeOwnedNativeProcessExit,readSnapshot=peers.snapshot??requestManagedImageSnapshot;
  const checkSource=peers.assertSource??assertAssetSystemSourceIdentity;
  let bound=false,closeAttempted=false,retireAttempted=false,source:string|undefined;
  let nativeProof:object|undefined;
  let stage:Stage="allocated",firstFailure:Stage|undefined;
  const facts={original_server_closed:false,original_image_native_exit_confirmed:false,native_observers_closed:false,fresh_profile_removed:false};
  const fail=()=>{const error=unavailable();failures.set(error,Object.freeze({...facts,failure_stage:firstFailure??stage}));return error;};
  return Object.freeze({runRoot,
    bindOriginalHost(child:ChildProcess,sourceRevision:string,closeOriginal:()=>Promise<void>){
      if(bound||!child||types.isProxy(child)||!pid(child.pid)||!child.connected||child.exitCode!==null||child.signalCode!==null||typeof sourceRevision!=="string"||!digest.test(sourceRevision)||typeof closeOriginal!=="function"||types.isProxy(closeOriginal))throw fail();
      bound=true;source=sourceRevision;
      const serverPid=child.pid,rootPid=process.pid;
      let originalChildClosed=false;
      child.once("close",(code,signal)=>{originalChildClosed=code===0&&signal===null;});
      return async()=>{
        if(closeAttempted)throw fail();closeAttempted=true;
        const observers:OwnedNativeProcessExitObserver[]=[],admitted=new Set<OwnedNativeProcessExitObserver>(),confirmed=new Set<OwnedNativeProcessExitObserver>();
        const errors:unknown[]=[];let appClose=false,serverExit=false,closed=0,imagePid:number|undefined;
        try{
          // Retain app shutdown facts even if generation never produced a worker.
          try{
            stage="server-native-admission";
            const app=await observe(serverPid,{rootPid});observers.push(app);
            assert.equal(app.admission.pid,serverPid);assert.equal(app.admission.rootPid,rootPid);assert.equal(app.admission.parentPid,rootPid);
            assert.deepEqual(app.admission.chain,[serverPid,rootPid]);admitted.add(app);
            stage="image-identity";
            const frame=captureManagedImageProcessObservation(await readSnapshot(child,runId,sourceRevision),{runId,sourceRevision,serverPid,parentPid:rootPid});
            imagePid=frame.imagePid;
            stage="image-native-admission";
            const image=await observe(imagePid,{rootPid});observers.push(image);
            assert.equal(image.admission.pid,imagePid);assert.equal(image.admission.rootPid,rootPid);assert.equal(image.admission.parentPid,serverPid);
            assert.deepEqual(image.admission.chain,[imagePid,serverPid,rootPid]);admitted.add(image);
          }catch(error){firstFailure??=stage;errors.push(error);}
          stage="original-shutdown";
          try{await closeOriginal();appClose=true;}catch(error){firstFailure??=stage;errors.push(error);}
          for(const observer of observers){
            try{
              stage=observer.admission.pid===serverPid?"server-native-exit":"image-native-exit";
              const result=await observer.outcome;assert.ok(admitted.has(observer));assert.equal(result.phase,"exited");
              assert.equal(result.pid,observer.admission.pid);assert.equal(result.rootPid,rootPid);
              assert.ok(Number.isSafeInteger(result.exitCode)&&result.exitCode>=0&&result.exitCode<=0xffffffff);
              const targets=observer.admission.chain!.slice(0,-1);assert.equal(result.retired?.length,targets.length);
              assert.equal(result.retired?.[0].exitCode,result.exitCode);
              assert.ok(result.retired?.every((entry,index)=>entry.pid===targets[index]&&Number.isSafeInteger(entry.exitCode)&&entry.exitCode>=0&&entry.exitCode<=0xffffffff&&(entry.pid!==serverPid||entry.exitCode===0)));
              if(result.pid===serverPid){assert.equal(result.exitCode,0);serverExit=true;}
              else {assert.equal(result.pid,imagePid);facts.original_image_native_exit_confirmed=true;}
              confirmed.add(observer);
            }catch(error){firstFailure??=stage;errors.push(error);}
            finally{stage="observer-close";try{await observer.close();closed++;}catch(error){firstFailure??=stage;errors.push(error);}}
          }
          facts.original_server_closed=appClose&&serverExit&&originalChildClosed&&child.exitCode===0&&child.signalCode===null&&!child.connected;
          facts.native_observers_closed=observers.length>0&&confirmed.size===observers.length&&closed===observers.length;
          if(errors.length||observers.length!==2||!facts.original_server_closed||!facts.original_image_native_exit_confirmed||!facts.native_observers_closed)throw fail();
          nativeProof=Object.freeze({serverPid,imagePid,sourceRevision});
          return Object.freeze({...facts});
        }catch{throw fail();}
      };
    },
    async retire(publishEvidence:()=>Promise<void>){
      if(retireAttempted||!nativeProof||!source||typeof publishEvidence!=="function"||types.isProxy(publishEvidence))throw fail();retireAttempted=true;
      try{
        stage="evidence-publication";await publishEvidence();
        stage="source-check";
        await checkSource(root,source);
        stage="profile-validation";
        const verify=async()=>{const current=await originalDirectory(root,runRoot);assert.equal(current.dev,identity.dev);assert.equal(current.ino,identity.ino);};
        await verify();let count=0,bytes=0;const pending=[{directory:runRoot,depth:0}];
        while(pending.length){const {directory,depth}=pending.pop()!;assert.ok(depth<=24);
          for(const name of await readdir(directory)){
            assert.ok(++count<=4096);const target=path.join(directory,name),stat=await lstat(target);
            assert.ok(!stat.isSymbolicLink());assert.equal(await realpath(target),target);
            if(stat.isDirectory())pending.push({directory:target,depth:depth+1});
            else{assert.ok(stat.isFile()&&stat.nlink===1&&stat.size<=32*1024**2);bytes+=stat.size;assert.ok(bytes<=128*1024**2);}
          }
        }
        await verify();stage="profile-removal";await rm(runRoot,{recursive:true});await assert.rejects(lstat(runRoot),{code:"ENOENT"});facts.fresh_profile_removed=true;stage="complete";
        return Object.freeze({...facts,bytes});
      }catch{throw fail();}
    },
  });
}
