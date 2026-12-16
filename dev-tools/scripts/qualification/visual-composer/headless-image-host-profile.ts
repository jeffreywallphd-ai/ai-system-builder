/** Fixed developer image host inputs and ordinary fresh-profile cleanup.
 * Never installs, repairs, downloads, adopts retained data or deletes an engine. */
import assert from "node:assert/strict";
import path from "node:path";
import {createHash} from "node:crypto";
import {spawnSync} from "node:child_process";
import {lstatSync,mkdirSync,realpathSync} from "node:fs";
import {lstat,mkdir,open,realpath,readdir,rm,writeFile} from "node:fs/promises";
import {createConnection} from "node:net";
import {types} from "node:util";
import {copyBoundedPassiveData,readStrictPassiveRecord} from "../../../../modules/contracts/shared";
import {isHeadlessHostIncarnationId} from "../../../../modules/contracts/headless";
import type {ElectronApplication,Page} from "playwright";
import {APPROVED_IMAGE_INPUT,captureHeadlessImageInputDeclaration,qualifyHeadlessImageInputs,type HeadlessImageInputDeclaration} from "./headless-image-inputs";
import {captureImageHostFixture,imageHostModelRecord,imageHostWorkspace} from "./image-generation-host-oracles";
import {seedImageInputRecords} from "./image-host-input-records";
import {openLocalSqliteDatabase,resolveLocalSqliteDatabasePolicy} from "../../../../modules/adapters/persistence/sqlite";
import {readLocalIdentityProfile} from "../../../../modules/adapters/security/local-identity";
import {observeOwnedNativeProcessExit} from "./owned-native-process-exit.mjs";
import {pickFormDesktopSystemEnvironment} from "./e2e/form-composer-desktop-profile";
import {observeOriginalHeadlessPromise} from "../../../../modules/hosts/shared/composition/originalHeadlessPromise";

export const DESKTOP_IMAGE_JOURNEY_TITLE="packaged Desktop generates one real image through MCP and separately imports it";
export const DESKTOP_IMAGE_JOURNEY_ARGUMENTS=Object.freeze(["node_modules/@playwright/test/cli.js","test",
  "--config=dev-tools/config/playwright.visual-composer.config.ts","--project=packaged-desktop","--workers=1","--retries=0","--forbid-only",
  `--grep=${DESKTOP_IMAGE_JOURNEY_TITLE}$`,"packaged-desktop-headless-images.e2e.spec.ts"]);
const reportScope="Original Desktop/MCP image feature only; no quality scoring or parent pass.";

export type DesktopImageReviewPhase="close-review"|"settings"|"local-clients"|"open-review"|"select-request"|"changes"|"permissions";
/** Original UI navigation only. Opening a request never grants approval. */
export async function openDesktopImagePlanReview(page:Page,fingerprint:string,openSettings:()=>Promise<void>,
  phase:(value:DesktopImageReviewPhase)=>void=()=>{}){
  assert.ok(typeof fingerprint==="string"&&/^[a-f0-9]{64}$/.test(fingerprint));
  const dialog=page.getByRole("dialog",{name:"Review plan requests",exact:true});
  phase("close-review");if(await dialog.isVisible())await dialog.getByRole("button",{name:"Close plan review",exact:true}).click();
  phase("settings");await openSettings();
  phase("local-clients");
  const section=page.getByRole("button",{name:"Local chat clients",exact:true});
  if(await section.getAttribute("aria-expanded")!=="true")await section.click();
  const region=page.getByRole("region",{name:"Local chat clients",exact:true});
  phase("open-review");await region.getByRole("button",{name:"Review plan requests",exact:true}).click();
  phase("select-request");await dialog.getByRole("button",{name:new RegExp("^Review request "+fingerprint.slice(0,8)+" from Client ")}).click();
  phase("changes");await dialog.getByRole("list",{name:"Requested changes",exact:true}).waitFor();
  phase("permissions");await dialog.getByRole("list",{name:"Permissions and limits",exact:true}).waitFor();
}
type ImageCleanupFailureFacts=Readonly<{original_app_closed:boolean;original_image_native_exit_confirmed:boolean;
  native_observers_closed:boolean;fresh_profile_removed:boolean}>;
const cleanupFailures=new WeakMap<object,ImageCleanupFailureFacts>();
type ImageOperationCode="qualification.image-bind-read"|"qualification.image-app-close"|
  "qualification.image-close-identity"|"qualification.image-close-native";
type ImageLifecycleCode=ImageOperationCode|`${ImageOperationCode}-${"unsettled"|"entry"|"rejected"|"unsupported"|"value"}`|"qualification.image-bind-launcher"|
  "qualification.image-bind-root"|"qualification.image-bind-root-not-ready"|"qualification.image-bind-root-case"|
  "qualification.image-bind-lineage"|"qualification.image-app-unbound";
const lifecycleFailures=new WeakMap<object,ImageLifecycleCode>();
// Retain uncertain original operations. Their eventual fulfillment removes IO
// references, but cannot reopen the allocator or upgrade frozen failure facts.
const retainedAppOperations=new Set<unknown>();
const imageLifecycleError=(code:ImageLifecycleCode)=>{const error=unavailable();lifecycleFailures.set(error,code);return error;};
export function imageLifecycleFailureCode(error:unknown):ImageLifecycleCode|undefined {
  return error!==null&&(typeof error==="object"||typeof error==="function")?lifecycleFailures.get(error):undefined;
}
async function originalAppOperation<T>(start:()=>unknown,capture:(value:unknown)=>T,code:ImageOperationCode,milliseconds:number):Promise<T>{
  let pending:unknown;try{pending=start();}catch{throw imageLifecycleError(`${code}-entry`);}
  retainedAppOperations.add(pending);
  const observed=observeOriginalHeadlessPromise(pending,value=>{
    try{return {value:capture(value)};}catch{throw imageLifecycleError(`${code}-value`);}
  },()=>{throw imageLifecycleError(`${code}-rejected`);});
  if(observed){
    retainedAppOperations.add(observed);
    const settled=()=>{retainedAppOperations.delete(pending);retainedAppOperations.delete(observed);};
    void observed.then(settled,settled);
  }
  if(!observed||Object.getOwnPropertyDescriptor(pending,"then"))throw imageLifecycleError(`${code}-unsupported`);
  let timer:ReturnType<typeof setTimeout>|undefined;
  const deadline=new Promise<never>((_resolve,reject)=>{timer=setTimeout(()=>reject(imageLifecycleError(`${code}-unsettled`)),milliseconds);});
  try{return (await Promise.race([observed,deadline]) as {value:T}).value;}
  finally{if(timer!==undefined)clearTimeout(timer);}
}
function mainIdentity(raw:unknown){
  if(types.isProxy(raw))throw unavailable();
  const row=readStrictPassiveRecord(raw,["mainPid","parentPid","dataRoot","ready"]);
  assert.ok(Object.keys(row).length>=3&&Object.keys(row).length<=4&&
    [row.mainPid,row.parentPid].every(value=>Number.isInteger(value)&&Number(value)>0&&Number(value)<=0xffffffff)&&
    typeof row.dataRoot==="string"&&(row.ready===undefined||typeof row.ready==="boolean"));
  return row as {mainPid:number;parentPid:number;dataRoot:string;ready?:boolean};
}
/** Only this owner's errors carry facts. Lookalikes cannot supply native proof. */
export function imageCleanupFailureFacts(error:unknown):ImageCleanupFailureFacts|undefined {
  return error!==null&&(typeof error==="object"||typeof error==="function")?cleanupFailures.get(error):undefined;
}
const evidenceKeys=["saved_model_visible","exact_current_checkpoint","out_of_bounds_request_refused","unapproved_generation_refused","approved_original_task",
  "original_plan_task_lineage","original_task_observed","exact_output_reviewed","unapproved_import_refused","exact_import_replayed_without_duplicate",
  "real_saved_image_visible","withdrawn_mutations_and_revoked_reads_refused","accepted_task_read_survives_plan_withdrawal","saved_image_survives_reload","real_stdio_paired","sdk_closed",
  "original_app_closed","original_image_native_exit_confirmed","native_observers_closed","fresh_profile_removed"]as const;
function captureImageHostReport(raw:unknown){
  if(types.isProxy(raw))throw unavailable();const row=readStrictPassiveRecord(copyBoundedPassiveData(raw),["schema_version","source_revision","status","stage","failure_code","tool_code","cleanup_failed","markers_failed","evidence","qualification_scope","image"]);
  assert.ok(row.schema_version==="desktop-headless-image-workflow-v1"&&typeof row.source_revision==="string"&&/^source\.[a-f0-9]{64}$/.test(row.source_revision)&&
    ["passed","failed"].includes(row.status as string)&&typeof row.stage==="string"&&/^[a-z0-9.-]{1,80}$/.test(row.stage)&&row.qualification_scope===reportScope);
  assert.ok(row.failure_code===null||typeof row.failure_code==="string"&&/^(?:headless\.[a-z-]+|qualification\.[a-z-]+|unexpected-reply)$/.test(row.failure_code)&&row.failure_code.length<=80);
  assert.ok(row.tool_code===null||Number.isInteger(row.tool_code)&&Math.abs(Number(row.tool_code))<=32768||["NOT_CONNECTED","ALREADY_CONNECTED","NOT_INITIALIZED","CAPABILITY_NOT_SUPPORTED","REQUEST_TIMEOUT","CONNECTION_CLOSED","SEND_FAILED","INVALID_RESULT","UNSUPPORTED_RESULT_TYPE"].includes(row.tool_code as string));
  assert.equal(typeof row.cleanup_failed,"boolean");assert.equal(typeof row.markers_failed,"boolean");const evidence=readStrictPassiveRecord(row.evidence,evidenceKeys);
  assert.ok(Object.values(evidence).every(value=>typeof value==="boolean"));
  if(row.image!==undefined){const image=readStrictPassiveRecord(row.image,["taskId","reviewDigest","sha256","byteLength","width","height","assetId","artifactId"]);
    assert.ok(Object.keys(image).length===8&&isHeadlessHostIncarnationId(image.taskId)&&typeof image.reviewDigest==="string"&&/^sha256:[a-f0-9]{64}$/.test(image.reviewDigest)&&
      typeof image.sha256==="string"&&/^[a-f0-9]{64}$/.test(image.sha256)&&Number.isSafeInteger(image.byteLength)&&Number(image.byteLength)>=57&&Number(image.byteLength)<=1024**2&&
      image.width===256&&image.height===256&&typeof image.assetId==="string"&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(image.assetId)&&typeof image.artifactId==="string"&&/^artifacts\/[a-f0-9]{64}$/.test(image.artifactId));}
  if(row.status==="passed")assert.ok(row.stage==="complete"&&row.image!==undefined&&row.failure_code===null&&row.tool_code===null&&row.cleanup_failed===false&&row.markers_failed===false&&evidenceKeys.every(key=>evidence[key]===true));
  return row;
}
const unavailable=()=>new Error("The fixed image host profile is unavailable.");
const equalPath=(a:string,b:string)=>process.platform==="win32"?a.toLowerCase()===b.toLowerCase():a===b;
async function regular(root:string,target:string,directory:boolean){
  const relative=path.relative(root,target);if(!path.isAbsolute(root)||path.resolve(root)!==root||path.isAbsolute(relative)||relative===".."||relative.startsWith(".."+path.sep))throw unavailable();
  const parts=relative?relative.split(path.sep):[];
  for(let i=0;i<=parts.length;i++){const file=path.join(root,...parts.slice(0,i)),st=await lstat(file,{bigint:true});
    if(st.isSymbolicLink()||!equalPath(await realpath(file),file)||(i<parts.length||directory?!st.isDirectory():!st.isFile()||st.nlink!==1n))throw unavailable();}
  return lstat(target,{bigint:true});
}
/** A fixed bounded declaration read; the original inspector validates its inputs.
 * Configuration cannot select another file, command, model profile or callback. */
export async function readImageHostDeclaration(root:string){
  const file=path.join(root,".local-codex/headless-image-qualification/inputs.json"),before=await regular(root,file,false);
  if(before.size<1n||before.size>8192n)throw unavailable();const handle=await open(file,"r");
  try{const st=await handle.stat({bigint:true});if(st.dev!==before.dev||st.ino!==before.ino||st.size!==before.size||st.mtimeNs!==before.mtimeNs||st.ctimeNs!==before.ctimeNs)throw unavailable();
    const bytes=Buffer.alloc(Number(before.size));let offset=0;
    while(offset<bytes.length){const part=await handle.read(bytes,offset,bytes.length-offset,offset);if(!part.bytesRead)throw unavailable();offset+=part.bytesRead;}
    const after=await handle.stat({bigint:true}),current=await regular(root,file,false);
    if((await handle.read(Buffer.alloc(1),0,1,bytes.length)).bytesRead||after.dev!==st.dev||after.ino!==st.ino||after.size!==st.size||after.mtimeNs!==st.mtimeNs||after.ctimeNs!==st.ctimeNs||
      current.dev!==st.dev||current.ino!==st.ino||current.size!==st.size||current.mtimeNs!==st.mtimeNs||current.ctimeNs!==st.ctimeNs)throw unavailable();
    return captureHeadlessImageInputDeclaration(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes)));
  }finally{await handle.close();}
}
export function imageDesktopDataRoot(root:string,runId:string){
  if(!path.isAbsolute(root)||path.resolve(root)!==root||!/^[a-z0-9-]{20,80}$/.test(runId))throw unavailable();
  const key=createHash("sha256").update(runId).digest("hex").slice(0,16);
  return path.join(root,"artifacts/qualification/visual-composer/d",key,"desktop/headless-image");
}
export async function requireUnusedImagePort(){
  await new Promise<void>((resolve,reject)=>{let settled=false;const socket=createConnection({host:"127.0.0.1",port:8188});
    const end=(okay:boolean)=>{if(settled)return;settled=true;socket.destroy();okay?resolve():reject(unavailable());};
    socket.setTimeout(1000,()=>end(false));socket.once("connect",()=>end(false));socket.once("error",error=>end((error as NodeJS.ErrnoException).code==="ECONNREFUSED"));});
}
export async function prepareImageHostEvidence(root:string,runId:string){
  imageDesktopDataRoot(root,runId);const base=path.join(root,".local-codex/headless-image-qualification");await regular(root,base,true);
  const parent=path.join(base,"host-runs");try{await mkdir(parent);}catch(error){if((error as NodeJS.ErrnoException).code!=="EEXIST")throw error;}await regular(root,parent,true);
  const directory=path.join(parent,runId);await mkdir(directory);const original=await regular(root,directory,true);let finished=false,entries=0;
  const current=async()=>{const st=await regular(root,directory,true);assert.equal(st.dev,original.dev);assert.equal(st.ino,original.ino);};
  return Object.freeze({async checkpoint(stage:string){assert.equal(finished,false);assert.match(stage,/^[a-z0-9.-]{1,80}$/);const entry=++entries;assert.ok(entry<=64);await current();
    // Preserve bounded stage history without truncating/following an old file.
    await writeFile(path.join(directory,`${String(entry).padStart(2,"0")}-${stage}.json`),JSON.stringify({schema_version:"desktop-image-checkpoint-v1",stage})+"\n",{flag:"wx"});},
    async finish(report:Record<string,unknown>){assert.equal(finished,false);finished=true;await current();const bytes=JSON.stringify(captureImageHostReport(report))+"\n";assert.ok(Buffer.byteLength(bytes)<=16384);
      await writeFile(path.join(directory,"summary.json"),bytes,{flag:"wx"});}});
}
export function desktopImageEnvironment(environment:NodeJS.ProcessEnv,root:string,dataRoot:string,runId:string,sourceRevision:string,declaration:HeadlessImageInputDeclaration){
  const captured=captureHeadlessImageInputDeclaration(declaration);assert.equal(dataRoot,imageDesktopDataRoot(root,runId));assert.match(sourceRevision,/^source\.[a-f0-9]{64}$/);
  const installRoot=path.join(root,...captured.comfyRelative.split("/")),cache=path.join(dataRoot,"controlled-model-cache");
  return {...pickFormDesktopSystemEnvironment(environment),VISUAL_COMPOSER_DESKTOP_DATA_ROOT:dataRoot,VISUAL_COMPOSER_QUALIFICATION_RUN_ID:runId,
    VISUAL_COMPOSER_QUALIFICATION_SOURCE_REVISION:sourceRevision,COMFYUI_AUTO_INSTALL:"0",COMFYUI_INSTALL_ROOT:installRoot,
    COMFYUI_PYTHON_ENVIRONMENT_MODE:"managed-venv",COMFYUI_RUNTIME_DEVICE_MODE:"auto",COMFYUI_BASE_URL:"http://127.0.0.1:8188",
    COMFYUI_PYTHON_COMMAND:path.join(installRoot,".venv",process.platform==="win32"?"Scripts/python.exe":"bin/python"),
    HF_HUB_OFFLINE:"1",TRANSFORMERS_OFFLINE:"1",HF_DATASETS_OFFLINE:"1",PIP_NO_INDEX:"1",PYTHONNOUSERSITE:"1",HF_HUB_CACHE:cache,
    // The existing inert text-sidecar fixture cannot execute the image engine.
    PYTHON_RUNTIME_COMMAND:process.execPath,PYTHON_RUNTIME_ARGS:"dev-tools/scripts/qualification/visual-composer/controlled-conversation-runtime-worker.mjs",
    PYTHON_RUNTIME_WORKER_DIR:root,PYTHON_RUNTIME_HOST:"127.0.0.1",PYTHON_RUNTIME_PORT:"43172",PYTHON_RUNTIME_BASE_URL:"http://127.0.0.1:43172",
    PYTHON_RUNTIME_STARTUP_TIMEOUT_MS:"15000",PYTHON_RUNTIME_QUALIFICATION_SCENARIO:"immediate"};
}
export async function seedDesktopImageModel(root:string,environment:NodeJS.ProcessEnv){
  const declaration=await readImageHostDeclaration(root);await qualifyHeadlessImageInputs({root,declaration});
  const runId=environment.VISUAL_COMPOSER_QUALIFICATION_RUN_ID!,sourceRevision=environment.VISUAL_COMPOSER_QUALIFICATION_SOURCE_REVISION!,dataRoot=environment.VISUAL_COMPOSER_DESKTOP_DATA_ROOT!;
  assert.equal(dataRoot,imageDesktopDataRoot(root,runId));await regular(root,dataRoot,true);
  const fixture=captureImageHostFixture(JSON.stringify({schemaVersion:"image-host-fixture-v1",runId,sourceRevision,host:"packaged-desktop",journey:"create-register",
    workspaceId:imageHostWorkspace(runId,"packaged-desktop","create-register"),modelRecordId:imageHostModelRecord(runId,"packaged-desktop","create-register"),
    checkpointFileName:APPROVED_IMAGE_INPUT.fileName,checkpointSha256:APPROVED_IMAGE_INPUT.sha256}),runId,sourceRevision,"packaged-desktop","create-register");assert(fixture);
  const database=await openLocalSqliteDatabase({policy:resolveLocalSqliteDatabasePolicy({dataRootDirectory:dataRoot})});
  try{const identity=await readLocalIdentityProfile(database.documents);if(!identity)throw unavailable();
    await seedImageInputRecords({rootDirectory:dataRoot,checkpointDirectory:path.join(root,".local-codex/qualified-image-models",declaration.acquisitionRun),
      checkpointBytes:APPROVED_IMAGE_INPUT.byteLength,documents:database.documents.forOrganization(identity.organizationId),fixture});return fixture;
  }finally{await database.close();}
}

/** Observe the original child object without replacing arguments, returned
 * objects, image IO, app services or execution. Main-only private test state. */
export async function installImageProcessObservation(app:ElectronApplication,python:string,installRoot:string){
  await app.evaluate((_electron,selection)=>{
    const cp=process.getBuiltinModule("node:child_process"),modules=process.getBuiltinModule("node:module");
    if(!cp||!modules||Object.hasOwn(globalThis,"__aisbImageProcessObservation"))throw Error("Image process observation is unavailable.");
    const original=cp.spawn,state={processes:[]as ReturnType<typeof cp.spawn>[],overflow:false};
    Object.defineProperty(globalThis,"__aisbImageProcessObservation",{value:state});
    cp.spawn=function(this:unknown,...args:Parameters<typeof cp.spawn>){
      const child=Reflect.apply(original,this,args);const [command,parameters,options]=args;
      if(command===selection.python&&Array.isArray(parameters)&&parameters[0]==="main.py"&&options?.cwd===selection.installRoot){
        if(state.processes.length>=4)state.overflow=true;else state.processes.push(child);
      }
      return child;
    }as typeof cp.spawn;modules.syncBuiltinESMExports();
  },{python,installRoot});
}
/** Only this exclusive allocator can mint a cleanup closure. A declaration or
 * caller-supplied inode is never authority to adopt/delete a retained profile. */
export function allocateDesktopImageProfile(root:string,runId:string,observeExit=observeOwnedNativeProcessExit){
  const dataRoot=imageDesktopDataRoot(root,runId),parent=path.dirname(dataRoot),parts=path.relative(root,parent).split(path.sep);
  for(let i=0;i<=parts.length;i++){const selected=path.join(root,...parts.slice(0,i)),st=lstatSync(selected);assert.ok(st.isDirectory()&&!st.isSymbolicLink());assert(equalPath(realpathSync(selected),selected));}
  mkdirSync(dataRoot);const originalDirectory=lstatSync(dataRoot,{bigint:true});let bound=false;
  let closeBound:(()=>ReturnType<typeof closeDesktopImageProfile>)|undefined;
  return Object.freeze({dataRoot,async bindOriginalApp(app:ElectronApplication){
    assert.equal(bound,false);bound=true;
    let launcher:ReturnType<ElectronApplication["process"]>,launcherPid:number,close:ElectronApplication["close"],evaluate:ElectronApplication["evaluate"];
    try{launcher=app.process();assert.ok(Number.isInteger(launcher.pid)&&Number(launcher.pid)>0);launcherPid=launcher.pid!;close=app.close.bind(app);evaluate=app.evaluate.bind(app);}
    catch{throw imageLifecycleError("qualification.image-bind-launcher");}
    const observed=await originalAppOperation(()=>evaluate(async ({app})=>{await app.whenReady();
      return {mainPid:process.pid,parentPid:process.ppid,dataRoot:app.getPath("userData"),ready:app.isReady()};}),
      mainIdentity,"qualification.image-bind-read",60_000);
    if(observed.dataRoot!==dataRoot)throw imageLifecycleError(observed.ready===false?"qualification.image-bind-root-not-ready":
      equalPath(path.normalize(observed.dataRoot),path.normalize(dataRoot))?"qualification.image-bind-root-case":"qualification.image-bind-root");
    if(observed.mainPid!==launcherPid&&observed.parentPid!==launcherPid)throw imageLifecycleError("qualification.image-bind-lineage");
    const main={mainPid:observed.mainPid,parentPid:observed.parentPid,dataRoot:observed.dataRoot};let attempted=false;
    return closeBound=async()=>{assert.equal(attempted,false);attempted=true;return closeDesktopImageProfile({root,dataRoot,runId,originalDirectory,launcher,launcherPid,close,evaluate,main,observeExit});};
  },async closeBoundApp(){
    if(!closeBound){const error=imageLifecycleError("qualification.image-app-unbound");cleanupFailures.set(error,Object.freeze({original_app_closed:false,
      original_image_native_exit_confirmed:false,native_observers_closed:false,fresh_profile_removed:false}));throw error;}
    return closeBound();
  }});
}
async function closeDesktopImageProfile(options:{root:string;dataRoot:string;runId:string;originalDirectory:{dev:bigint;ino:bigint};
  launcher:ReturnType<ElectronApplication["process"]>;launcherPid:number;close:ElectronApplication["close"];evaluate:ElectronApplication["evaluate"];
  main:{mainPid:number;parentPid:number;dataRoot:string};observeExit:typeof observeOwnedNativeProcessExit}){
  const {root,dataRoot,runId,launcher,launcherPid,close,evaluate,main}=options,observe=options.observeExit,observers:Awaited<ReturnType<typeof observe>>[]=[],errors:unknown[]=[];
  const facts={original_app_closed:false,original_image_native_exit_confirmed:false,native_observers_closed:false,fresh_profile_removed:false};
  const admitted=new Set<Awaited<ReturnType<typeof observe>>>();
  const confirmedOutcomes=new Set<Awaited<ReturnType<typeof observe>>>();
  let mainExited=false,appCloseSucceeded=false,closedObservers=0;
  try {
  assert.equal(dataRoot,imageDesktopDataRoot(root,runId));
  try{
    // Missing image proof still refuses deletion, but must not prevent the
    // original app from being observed and drained through its own handle.
    const rechecked=await originalAppOperation(()=>evaluate(({app})=>({mainPid:process.pid,parentPid:process.ppid,dataRoot:app.getPath("userData")})),
      value=>{const row=mainIdentity(value);return {mainPid:row.mainPid,parentPid:row.parentPid,dataRoot:row.dataRoot};},"qualification.image-close-identity",60_000);
    assert.deepEqual(rechecked,main);
    const appObservation=await observe(main.mainPid,{rootPid:launcherPid});observers.push(appObservation);
    assert.equal(appObservation.admission.pid,main.mainPid);assert.equal(appObservation.admission.rootPid,launcherPid);
    assert.equal(appObservation.admission.parentPid,main.parentPid);
    admitted.add(appObservation);
    const identity=await originalAppOperation(()=>evaluate(({app})=>{
    const state=(globalThis as typeof globalThis&{__aisbImageProcessObservation?:{processes:{pid?:number;exitCode:number|null}[];overflow:boolean}}).__aisbImageProcessObservation;
    if(!state||state.overflow||state.processes.length!==1||!state.processes[0].pid||state.processes[0].exitCode!==null)throw Error("Original image process is unavailable.");
    return {mainPid:process.pid,parentPid:process.ppid,dataRoot:app.getPath("userData"),imagePid:state.processes[0].pid};
  }),value=>{if(types.isProxy(value))throw unavailable();const row=readStrictPassiveRecord(value,["mainPid","parentPid","dataRoot","imagePid"]);
      assert.equal(Object.keys(row).length,4);assert.ok(Number.isInteger(row.imagePid)&&Number(row.imagePid)>0&&Number(row.imagePid)<=0xffffffff);
      const captured=mainIdentity({mainPid:row.mainPid,parentPid:row.parentPid,dataRoot:row.dataRoot});return {...captured,imagePid:row.imagePid as number};
    },"qualification.image-close-native",60_000);
    assert.deepEqual({mainPid:identity.mainPid,parentPid:identity.parentPid,dataRoot:identity.dataRoot},main);
    const imageObservation=await observe(identity.imagePid,{rootPid:launcherPid});observers.push(imageObservation);
    assert.equal(imageObservation.admission.pid,identity.imagePid);assert.equal(imageObservation.admission.rootPid,launcherPid);
    admitted.add(imageObservation);
  }catch(error){errors.push(error);}
  try{await originalAppOperation(()=>close(),value=>{if(value!==undefined)throw unavailable();},"qualification.image-app-close",45_000);appCloseSucceeded=true;}catch(error){errors.push(error);}
  for(const observer of observers){try{const result=await observer.outcome;assert.ok(admitted.has(observer));assert.equal(result.rootPid,launcherPid);assert.equal(result.pid,observer.admission.pid);
    // Original Stop can terminate the sidecar on Windows. Its finite native
    // exit code proves termination, not success or graceful model shutdown.
    // The original app/launcher must still close successfully.
    assert.ok(Number.isInteger(result.exitCode)&&result.exitCode>=0&&result.exitCode<=0xffffffff);
    if(result.pid===main.mainPid)assert.equal(result.exitCode,0);
    assert.ok(result.retired?.length&&result.retired.every(entry=>entry.pid===result.pid&&result.pid!==main.mainPid||entry.exitCode===0));
    confirmedOutcomes.add(observer);
    if(result.pid===main.mainPid)mainExited=true;else facts.original_image_native_exit_confirmed=true;
    }catch(error){errors.push(error);}
    finally{try{await observer.close();closedObservers++;}catch(error){errors.push(error);}}}
  facts.original_app_closed=appCloseSucceeded&&mainExited&&launcher.exitCode===0&&launcher.signalCode===null;
  // An aborted observer can reject before its own helper process closes.
  // close() fulfillment alone cannot upgrade that unknown physical outcome.
  facts.native_observers_closed=observers.length>0&&closedObservers===observers.length&&confirmedOutcomes.size===observers.length;
  if(errors.length||observers.length!==2||launcher.exitCode!==0||launcher.signalCode!==null)throw unavailable();
  const verify=async()=>{const st=await regular(root,dataRoot,true);assert.equal(st.dev,options.originalDirectory.dev);assert.equal(st.ino,options.originalDirectory.ino);};
  await verify();let entries=0,bytes=0;const pending=[{directory:dataRoot,depth:0}];
  while(pending.length){const current=pending.pop()!;assert.ok(current.depth<=24);
    for(const name of await readdir(current.directory)){assert.ok(++entries<=4096);const selected=path.join(current.directory,name),stat=await lstat(selected);
      assert(!stat.isSymbolicLink());assert(equalPath(await realpath(selected),selected));
      if(stat.isDirectory())pending.push({directory:selected,depth:current.depth+1});
      else{assert.ok(stat.isFile()&&stat.nlink===1&&stat.size<=32*1024**2);bytes+=stat.size;assert.ok(bytes<=128*1024**2);}}}
  await verify();await rm(dataRoot,{recursive:true});await assert.rejects(lstat(dataRoot),{code:"ENOENT"});
  facts.fresh_profile_removed=true;
  return {originalAppClosed:true,originalImageNativeExitConfirmed:true,nativeObserversClosed:true,freshProfileRemoved:true,bytes};
  }catch{
    const error=unavailable(),codes=errors.map(imageLifecycleFailureCode).filter((code):code is ImageLifecycleCode=>code!==undefined);
    const code=codes.find(value=>value.endsWith("-unsettled"))??codes[0];if(code)lifecycleFailures.set(error,code);
    cleanupFailures.set(error,Object.freeze({...facts}));throw error;
  }
}

async function main(){
  assert.equal(process.platform,"win32");assert.equal(process.argv.length,3);const root=path.resolve(__dirname,"../../../..");
  if(process.argv[2]==="--seed-desktop-inputs"){process.stdout.write(JSON.stringify(await seedDesktopImageModel(root,process.env))+"\n");return;}
  assert.equal(process.argv[2],"--run-desktop");const declaration=await readImageHostDeclaration(root);await qualifyHeadlessImageInputs({root,declaration});
  await requireUnusedImagePort();
  const candidates=[process.env.npm_execpath,process.env.ProgramFiles?path.join(process.env.ProgramFiles,"nodejs/node_modules/npm/bin/npm-cli.js"):undefined];
  let npmCli:string|undefined;for(const selected of candidates)if(selected&&path.isAbsolute(selected)&&path.basename(selected)==="npm-cli.js")try{await regular(path.parse(selected).root,selected,false);npmCli=selected;break;}catch{/* Fixed refusal below. */}
  if(!npmCli)throw unavailable();
  const result=spawnSync(process.execPath,[...DESKTOP_IMAGE_JOURNEY_ARGUMENTS],{cwd:root,env:{...process.env,npm_execpath:npmCli,VISUAL_COMPOSER_MODEL_WINDOW_NODE_SEED:"1",
    AISB_HEADLESS_IMAGE_HOST:"1"},windowsHide:true,stdio:"inherit",timeout:900_000});process.exitCode=result.status===0&&!result.error?0:1;
}
if(require.main===module)void main().catch(()=>{process.stderr.write('{"status":"pending","code":"qualification.desktop-image-inputs"}\n');process.exitCode=1;});
