/** Existing-input qualification only. No installer, Python/model launch, large
 * copy, approval, task or result. Borrowed bytes and installations stay owned by
 * their existing owners. Actual hosts must recheck them before execution. */
import path from "node:path";
import {createHash} from "node:crypto";
import type {BigIntStats} from "node:fs";
import {lstat,mkdir,open,realpath,writeFile} from "node:fs/promises";
import {spawnSync} from "node:child_process";
import {isDeepStrictEqual,types} from "node:util";
import {readStrictPassiveRecord} from "../../../../modules/contracts/shared";
import {createWorkspaceId} from "../../../../modules/contracts/workspace";
import {createTenantPlacementConfig} from "../../../../modules/contracts/config";
import {captureOriginalModelData} from "../../../../modules/application/use-cases/model/original-model-task-support";
import {AuthorizeOperationService,createOrganizationAuthorizationPolicy} from "../../../../modules/application/services/security";
import {createImageCheckpointInspectionAdapter} from "../../../../modules/adapters/model/local/createApprovedImageCheckpointResolverAdapter";
import {createGitRuntimeInstallerAdapter} from "../../../../modules/adapters/runtime/installer/git";
import {DEFAULT_COMFYUI_REPOSITORY_URL} from "../../../../modules/adapters/runtime/installer/comfyui/createComfyUiRuntimeInstaller";
import {requireManagedComfyUiInstall} from "../../../../modules/hosts/shared/resolveComfyUiAutoInstall";
import {openLocalSqliteDatabase,resolveLocalSqliteDatabasePolicy} from "../../../../modules/adapters/persistence/sqlite";
import {initializeLocalIdentityProfile,readLocalIdentityProfile} from "../../../../modules/adapters/security/local-identity";
import {createStructuredOrganizationRepositories} from "../../../../modules/adapters/persistence/organization";
import {createLocalWorkspaceRepository} from "../../../../modules/adapters/persistence/workspace";
import {createLocalModelRegistryAdapter} from "../../../../modules/adapters/persistence/model/createLocalModelRegistryAdapter";
import {seedImageInputRecords} from "./image-host-input-records";
import {captureImageHostFixture,imageHostWorkspace,imageHostModelRecord,type ImageHost} from "./image-generation-host-oracles";

export const APPROVED_IMAGE_INPUT=Object.freeze({repoId:"Comfy-Org/stable-diffusion-1.5",revision:"4fddeb7f9096623f1b77f4708feb96126a08a0cf",
  fileName:"v1-5-pruned-emaonly-fp16.safetensors",byteLength:2132696762,sha256:"e9476a13728cd75d8279f6ec8bad753a66a1957ca375a1464dc63b37db6e3916",
  reportedLicense:"creativeml-openrail-m"});
export type ImageInputProfile={readonly repoId:string;readonly revision:string;readonly fileName:string;readonly byteLength:number;readonly sha256:string;readonly reportedLicense:string};
export interface HeadlessImageInputDeclaration {readonly schemaVersion:"headless-image-input-declaration-v1";readonly runId:string;readonly acquisitionRun:string;
  readonly comfyRelative:string;readonly comfyCommitSha:string;readonly sourceRevision:string;}
type Stage="declaration"|"borrowed-inputs"|"managed-installation"|"git-identity"|"python-entry"|"input-registry"|"model-authorization"|"checkpoint-inspection"|"unchanged-inputs";
export class ImageInputQualificationError extends Error {constructor(readonly stage:Stage){super("The existing image qualification inputs are unavailable.");}}
const deny=(stage:Stage):never=>{throw new ImageInputQualificationError(stage);};
const sha=(value:Uint8Array|string)=>createHash("sha256").update(value).digest("hex");
const hosts=["packaged-desktop","thin-chrome"]as const;
function passive(raw:unknown,keys:readonly string[]){if(types.isProxy(raw))return deny("declaration");return readStrictPassiveRecord(captureOriginalModelData(raw),keys);}
export function captureHeadlessImageInputDeclaration(raw:unknown):Readonly<HeadlessImageInputDeclaration>{
  try{
    const keys=["schemaVersion","runId","acquisitionRun","comfyRelative","comfyCommitSha","sourceRevision"],row=passive(raw,keys);
    if(Object.keys(row).length!==keys.length||row.schemaVersion!=="headless-image-input-declaration-v1"||
      typeof row.runId!=="string"||!/^[a-z0-9-]{20,80}$/.test(row.runId)||typeof row.acquisitionRun!=="string"||!/^[a-f0-9]{32}$/.test(row.acquisitionRun)||
      typeof row.comfyCommitSha!=="string"||!/^[a-f0-9]{40}$/.test(row.comfyCommitSha)||typeof row.sourceRevision!=="string"||!/^source\.[a-f0-9]{64}$/.test(row.sourceRevision)||
      typeof row.comfyRelative!=="string"||row.comfyRelative.length>256||!row.comfyRelative.split("/").every(part=>/^[A-Za-z0-9._-]+$/.test(part)&&part!=="."&&part!==".."))return deny("declaration");
    return Object.freeze(row)as unknown as Readonly<HeadlessImageInputDeclaration>;
  }catch{return deny("declaration");}
}
function profile(raw:ImageInputProfile):Readonly<ImageInputProfile>{
  const row=passive(raw,["repoId","revision","fileName","byteLength","sha256","reportedLicense"]);
  if(Object.keys(row).length!==6||typeof row.repoId!=="string"||row.repoId.length>200||typeof row.revision!=="string"||!/^[a-f0-9]{40}$/.test(row.revision)||
    typeof row.fileName!=="string"||!(/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}\.safetensors$/).test(row.fileName)||row.fileName.includes("..")||
    !Number.isSafeInteger(row.byteLength)||Number(row.byteLength)<10||Number(row.byteLength)>4*1024**3||typeof row.sha256!=="string"||!/^[a-f0-9]{64}$/.test(row.sha256)||
    typeof row.reportedLicense!=="string"||row.reportedLicense.length>100)return deny("declaration");
  return Object.freeze(row)as unknown as Readonly<ImageInputProfile>;
}
const same=(a:BigIntStats,b:BigIntStats)=>a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs;
const fileIdentity=(st:BigIntStats)=>({dev:st.dev,ino:st.ino,size:st.size,mtimeNs:st.mtimeNs,ctimeNs:st.ctimeNs});
const equalPath=(a:string,b:string)=>process.platform==="win32"?a.toLowerCase()===b.toLowerCase():a===b;
async function physical(root:string,target:string,directory:boolean){
  if(!path.isAbsolute(root)||path.resolve(root)!==root||/^[\\/]{2}/.test(root))return deny("borrowed-inputs");
  const relative=path.relative(root,target);if(path.isAbsolute(relative)||relative===".."||relative.startsWith(".."+path.sep))return deny("borrowed-inputs");
  const parts=relative?relative.split(path.sep):[];
  for(let i=0;i<=parts.length;i++){
    const selected=path.join(root,...parts.slice(0,i)),st=await lstat(selected,{bigint:true});
    if(st.isSymbolicLink()||!equalPath(await realpath(selected),selected)||(i<parts.length||directory?!st.isDirectory():!st.isFile()||st.nlink!==1n))return deny("borrowed-inputs");
  }
  return lstat(target,{bigint:true});
}
async function jsonFile(root:string,file:string,maximum=16384){
  const before=await physical(root,file,false);if(before.size<1n||before.size>BigInt(maximum))return deny("borrowed-inputs");
  const handle=await open(file,"r");
  try{
    const initial=await handle.stat({bigint:true});if(!same(before,initial))return deny("borrowed-inputs");
    const bytes=Buffer.alloc(Number(before.size));let offset=0;
    while(offset<bytes.length){const read=await handle.read(bytes,offset,bytes.length-offset,offset);if(!read.bytesRead)return deny("borrowed-inputs");offset+=read.bytesRead;}
    if((await handle.read(Buffer.alloc(1),0,1,bytes.length)).bytesRead||!same(initial,await handle.stat({bigint:true}))||!same(initial,await physical(root,file,false)))return deny("borrowed-inputs");
    return {value:JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes)) as unknown,digest:sha(bytes)};
  }finally{await handle.close();}
}
function locations(root:string,decl:HeadlessImageInputDeclaration,input:ImageInputProfile){
  const sourceRoot=path.join(root,".local-codex/qualified-image-models",decl.acquisitionRun),dataRoot=path.join(root,".local-codex/headless-image-qualification/runs",decl.runId);
  return {sourceRoot,dataRoot,sourceFile:path.join(sourceRoot,input.fileName),installRoot:path.join(root,...decl.comfyRelative.split("/")),binding:path.join(dataRoot,"input-binding.json")};
}
async function prepareParent(root:string,parent:string){
  // Check each existing parent before creation. Recursive mkdir could traverse
  // a pre-existing link before a later realpath check rejects it.
  await physical(root,root,true);
  let current=root;
  for(const part of path.relative(root,parent).split(path.sep)){
    await physical(root,current,true);current=path.join(current,part);
    try{await mkdir(current);}catch(error){if((error as NodeJS.ErrnoException).code!=="EEXIST")throw error;}
    await physical(root,current,true);
  }
}
type GitProbe=(installRoot:string,expected:string)=>Promise<void>;
async function at<T>(stage:Stage,action:()=>Promise<T>):Promise<T>{try{return await action();}catch{return deny(stage);}}
async function localBorrowedSnapshot(root:string,decl:HeadlessImageInputDeclaration,input:ImageInputProfile){
  const where=locations(root,decl,input),files=await Promise.all([jsonFile(root,path.join(where.sourceRoot,"summary.json")),
    jsonFile(root,path.join(where.installRoot,".ai-system-builder-runtime-install.json")),
    jsonFile(root,path.join(where.installRoot,".ai-system-builder-comfyui-finalization.json"))]);
  const python=await physical(root,path.join(where.installRoot,".venv",process.platform==="win32"?"Scripts/python.exe":"bin/python"),false);
  const checkpoint=await physical(root,where.sourceFile,false);
  return {acquisition:files[0].digest,metadata:files[1].digest,finalization:files[2].digest,python:fileIdentity(python),checkpoint:fileIdentity(checkpoint)};
}
/** Fixed read-only builtin. No diff/filter, fetch, checkout, hooks or package code.
 * HEAD equality is a source-record observation, not checkout/supplier integrity. */
async function gitHead(installRoot:string,expected:string){
  const environment=Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^GIT_/i.test(key)));
  const result=spawnSync("git",["--no-optional-locks","-c","core.fsmonitor=false","rev-parse","--verify","HEAD"],{cwd:installRoot,
    env:{...environment,GIT_CONFIG_NOSYSTEM:"1",GIT_CONFIG_GLOBAL:process.platform==="win32"?"NUL":"/dev/null",GIT_TERMINAL_PROMPT:"0",GIT_NO_LAZY_FETCH:"1",GIT_NO_REPLACE_OBJECTS:"1"},windowsHide:true,encoding:"utf8",timeout:15000,maxBuffer:8192});
  if(result.error||result.status!==0||result.stdout.trim()!==expected)return deny("git-identity");
}
async function borrowed(root:string,decl:HeadlessImageInputDeclaration,input:ImageInputProfile,probe:GitProbe){
  const where=locations(root,decl,input);await physical(root,where.sourceRoot,true);const st=await physical(root,where.sourceFile,false);
  if(st.size!==BigInt(input.byteLength))return deny("borrowed-inputs");
  const acquisition=await jsonFile(root,path.join(where.sourceRoot,"summary.json")),a=passive(acquisition.value,["schema_version","run_id","repo_id","revision","filename","expected_bytes","expected_sha256","status","loaded","registered","bytes","sha256","path","elapsed_seconds"]);
  if(a.schema_version!=="image-checkpoint-acquisition-v1"||a.run_id!==decl.acquisitionRun||a.repo_id!==input.repoId||a.revision!==input.revision||a.filename!==input.fileName||
    a.expected_bytes!==input.byteLength||a.bytes!==input.byteLength||a.expected_sha256!==input.sha256||a.sha256!==input.sha256||a.status!=="verified")return deny("borrowed-inputs");
  await physical(root,where.installRoot,true);
  const runtimeMetadata=await jsonFile(root,path.join(where.installRoot,".ai-system-builder-runtime-install.json")),finalization=await jsonFile(root,path.join(where.installRoot,".ai-system-builder-comfyui-finalization.json"));
  const final=readStrictPassiveRecord(finalization.value,["schemaVersion","managedBy","targetId","installRoot","commitSha","pythonEnvironmentMode","runtimeDeviceMode","pythonVersion","requirementsFileName","skipPythonSetup","skipPythonValidation","finalizedAt","pythonDependenciesInstalledAt","cudaTorchDependenciesInstalledAt","cudaTorchWheelIndexUrl","directMlPackageName","validationCheckedAt"]);
  const installer=createGitRuntimeInstallerAdapter({execFile:async()=>deny("managed-installation")});
  await at("managed-installation",()=>requireManagedComfyUiInstall(installer,where.installRoot));
  const status=await at("managed-installation",()=>installer.getInstallStatus({targetId:"comfyui",installRoot:where.installRoot,source:{type:"git",repositoryUrl:DEFAULT_COMFYUI_REPOSITORY_URL}}));
  if(status.status!=="installed"||status.commitSha!==decl.comfyCommitSha||final.schemaVersion!==4||final.managedBy!=="ai-system-builder"||final.targetId!=="comfyui"||
    final.installRoot!==where.installRoot||final.commitSha!==decl.comfyCommitSha||final.pythonEnvironmentMode!=="managed-venv"||final.skipPythonSetup!==false||final.skipPythonValidation!==false)return deny("managed-installation");
  await at("git-identity",()=>probe(where.installRoot,decl.comfyCommitSha));
  const python=await at("python-entry",()=>physical(root,path.join(where.installRoot,".venv",process.platform==="win32"?"Scripts/python.exe":"bin/python"),false));
  if(python.size<1n||python.size>128n*1024n**2n)return deny("python-entry");
  // The status/Git awaits must not hide changes to metadata read before them.
  const facts={acquisition:acquisition.digest,metadata:runtimeMetadata.digest,finalization:finalization.digest,python:fileIdentity(python),checkpoint:fileIdentity(st)};
  if(!isDeepStrictEqual(facts,await localBorrowedSnapshot(root,decl,input)))return deny("unchanged-inputs");
  return facts;
}
function fixture(decl:HeadlessImageInputDeclaration,input:ImageInputProfile,host:ImageHost){
  return captureImageHostFixture(JSON.stringify({schemaVersion:"image-host-fixture-v1",runId:decl.runId,sourceRevision:decl.sourceRevision,host,journey:"create-register",
    workspaceId:imageHostWorkspace(decl.runId,host,"create-register"),modelRecordId:imageHostModelRecord(decl.runId,host,"create-register"),checkpointFileName:input.fileName,checkpointSha256:input.sha256}),decl.runId,decl.sourceRevision,host,"create-register")!;
}
export async function qualifyHeadlessImageInputs(options:{root:string;declaration:unknown;prepare?:boolean;expectedInput?:ImageInputProfile;probeGit?:GitProbe}){
  let stage:Stage="declaration";
  try{
    const decl=captureHeadlessImageInputDeclaration(options.declaration),input=profile(options.expectedInput??APPROVED_IMAGE_INPUT),probe=options.probeGit??gitHead;
    const where=locations(options.root,decl,input),declarationDigest=sha(JSON.stringify(decl));
    stage="borrowed-inputs";const before=await borrowed(options.root,decl,input,probe);
    stage="input-registry";
    let expectedRecords:unknown,bindingDigest:string|undefined;
    if(options.prepare){
      const parent=path.dirname(where.dataRoot);await prepareParent(options.root,parent);await mkdir(where.dataRoot);await physical(options.root,where.dataRoot,true);
    }else{await physical(options.root,where.dataRoot,true);const binding=await jsonFile(options.root,where.binding,8192),row=passive(binding.value,["schemaVersion","declarationDigest","input","records"]);
      if(Object.keys(row).length!==4||row.schemaVersion!=="headless-image-input-binding-v1"||row.declarationDigest!==declarationDigest||!isDeepStrictEqual(row.input,input)||!Array.isArray(row.records)||row.records.length!==hosts.length)return deny("input-registry");
      expectedRecords=row.records;bindingDigest=binding.digest;}
    const policy=resolveLocalSqliteDatabasePolicy({dataRootDirectory:where.dataRoot});
    if(!options.prepare){const database=await physical(options.root,policy.databaseFilePath,false);if(database.size>16n*1024n**2n)return deny("input-registry");}
    const database=await openLocalSqliteDatabase({policy});let live=true;
    try{
      const identity=options.prepare?await initializeLocalIdentityProfile({documents:database.documents,organizationDisplayName:"Image qualification",principalDisplayName:"Qualification owner"}):await readLocalIdentityProfile(database.documents);
      if(!identity)return deny("input-registry");const documents=database.documents.forOrganization(identity.organizationId);
      const models=createLocalModelRegistryAdapter({rootDirectory:where.dataRoot,filePath:path.join(where.dataRoot,"model-registry/models.json"),documents,discovery:{enabled:false}}),
        workspaces=createLocalWorkspaceRepository({rootDirectory:where.dataRoot,documents});
      if(options.prepare)for(const host of hosts)await seedImageInputRecords({rootDirectory:where.dataRoot,checkpointDirectory:where.sourceRoot,checkpointBytes:input.byteLength,documents,fixture:fixture(decl,input,host)});
      const authorizer=new AuthorizeOperationService(createOrganizationAuthorizationPolicy({...createStructuredOrganizationRepositories(database.documents),tenantPlacement:createTenantPlacementConfig({mode:"dedicated",organizationId:identity.organizationId})}));
      const inspector=createImageCheckpointInspectionAdapter({models,maximumCheckpointBytes:input.byteLength});
      const inspectRecords=async()=>{const records=[];
      for(const host of hosts){
        const f=fixture(decl,input,host),workspaceId=createWorkspaceId(f.workspaceId),model=await models.readRecordedModel!(workspaceId,f.modelRecordId);
        if(!model||model.sizeBytes!==input.byteLength||model.localPath!==where.sourceRoot||model.serializationFormat!=="safetensors")return deny("input-registry");
        const target=Object.freeze({workspaceId,modelRecordId:f.modelRecordId,updatedAt:model.updatedAt??model.createdAt,fileName:input.fileName});
        stage="model-authorization";
        const authorizeRead=async()=>{
          const current=await readLocalIdentityProfile(database.documents),workspace=await workspaces.readWorkspace(workspaceId);
          if(!live||!current||current.organizationId!==identity.organizationId||current.principalId!==identity.principalId||workspace?.organizationId!==identity.organizationId||workspace.status!=="active")return deny("model-authorization");
          await at("model-authorization",()=>authorizer.execute({authContext:{authenticated:true,authMethod:"external",principal:{kind:"user",principalId:identity.principalId,roles:[],scopes:[]}},organizationId:identity.organizationId,
            operation:"qualification.image-input-read",requiredScopes:["workspace:read","model:read"],resource:{kind:"workspace",id:workspaceId,workspaceId,organizationId:identity.organizationId,requiresOrganizationOwnership:true}}));
        };
        await authorizeRead();
        stage="checkpoint-inspection";const observed=await inspector.inspectCheckpoint(target,{target,authorizeRead,assertCurrent(){if(!live)return deny("model-authorization");}});
        if(observed.sha256!==input.sha256||observed.byteLength!==input.byteLength||!inspector.isInspectionSettled())return deny("checkpoint-inspection");
        records.push({host,workspaceId,modelRecordId:f.modelRecordId,updatedAt:target.updatedAt,byteLength:observed.byteLength,sha256:observed.sha256});
      }
      return records;};
      const records=await inspectRecords();
      stage="unchanged-inputs";if(!isDeepStrictEqual(before,await borrowed(options.root,decl,input,probe)))return deny("unchanged-inputs");
      // Original installer/Git waits are finished. Revalidate through the same
      // inspector, saved Model and live authority; do not reuse earlier hashes.
      if(!isDeepStrictEqual(records,await inspectRecords()))return deny("input-registry");
      stage="unchanged-inputs";if(!isDeepStrictEqual(before,await localBorrowedSnapshot(options.root,decl,input)))return deny("unchanged-inputs");
      if(expectedRecords&&!isDeepStrictEqual(records,expectedRecords))return deny("input-registry");
      if(bindingDigest&&(await jsonFile(options.root,where.binding,8192)).digest!==bindingDigest)return deny("input-registry");
      const binding={schemaVersion:"headless-image-input-binding-v1",declarationDigest,input,records};
      if(options.prepare)await writeFile(where.binding,JSON.stringify(binding)+"\n",{flag:"wx"});
      if(!isDeepStrictEqual(before.checkpoint,fileIdentity(await physical(options.root,where.sourceFile,false))))return deny("unchanged-inputs");
      return Object.freeze({schemaVersion:"headless-image-input-verification-v1",status:"verified-inputs-runtime-not-qualified",runId:decl.runId,declaredSourceRevision:decl.sourceRevision,
        declarationDigest,input,comfyCommitSha:decl.comfyCommitSha,records,verification:{savedModelSize:"recorded",localBytes:"sha256-current-local",header:"safetensors-header-inspected",
          managedSource:"metadata-and-head-match",pythonEntry:"regular-file-present",checkoutIntegrity:"not-checked",supplier:"not-checked",runtimeDependencies:"not-checked",nativeCustody:"not-checked",hostLaunched:false,modelAccuracyExecuted:false}});
    }finally{live=false;await database.close();}
  }catch(error){if(error instanceof ImageInputQualificationError)throw error;return deny(stage);}
}
async function main(){
  if(process.argv.length!==3||!['--prepare-inputs','--verify-existing-inputs'].includes(process.argv[2]))return deny("declaration");
  const root=path.resolve(__dirname,"../../../.."),declaration=await jsonFile(root,path.join(root,".local-codex/headless-image-qualification/inputs.json"),8192);
  const result=await qualifyHeadlessImageInputs({root,declaration:declaration.value,prepare:process.argv[2]==="--prepare-inputs"});process.stdout.write(JSON.stringify(result)+"\n");
}
if(require.main===module)void main().catch(error=>{process.stderr.write(JSON.stringify({status:"pending",code:"qualification.image-inputs-unavailable",stage:error instanceof ImageInputQualificationError?error.stage:"declaration"})+"\n");process.exitCode=1;});
