import assert from "node:assert/strict";
import test,{type TestContext} from "node:test";
import path from "node:path";
import {createHash} from "node:crypto";
import {mkdtemp,mkdir,writeFile,readFile,realpath,lstat,rm,link,unlink,symlink,readdir,rename} from "node:fs/promises";
import {captureHeadlessImageInputDeclaration,qualifyHeadlessImageInputs,ImageInputQualificationError} from "../visual-composer/headless-image-inputs";
import {openLocalSqliteDatabase,resolveLocalSqliteDatabasePolicy} from "../../../../modules/adapters/persistence/sqlite";
import {readLocalIdentityProfile} from "../../../../modules/adapters/security/local-identity";
import {createLocalModelRegistryAdapter} from "../../../../modules/adapters/persistence/model/createLocalModelRegistryAdapter";
import {createLocalWorkspaceRepository} from "../../../../modules/adapters/persistence/workspace";
import {createWorkspaceId} from "../../../../modules/contracts/workspace";
const hash=(bytes:Uint8Array)=>createHash("sha256").update(bytes).digest("hex");
const weights=()=>{
  const header=Buffer.from(JSON.stringify({weight:{dtype:"F32",shape:[1],data_offsets:[0,4]}})),prefix=Buffer.alloc(8);
  prefix.writeBigUInt64LE(BigInt(header.length));return Buffer.concat([prefix,header,Buffer.alloc(4,7)]);
};
async function fixture(t:TestContext){
  const parent=path.resolve(".local-codex/t");await mkdir(parent,{recursive:true});const root=await mkdtemp(path.join(parent,"headless-image-inputs-")),identity=await lstat(root,{bigint:true});
  t.after(async()=>{const current=await lstat(root,{bigint:true});assert.equal(path.dirname(root),parent);assert.equal(await realpath(root),root);
    assert(!current.isSymbolicLink());assert.equal(current.dev,identity.dev);assert.equal(current.ino,identity.ino);await rm(root,{recursive:true});});
  const declaration={schemaVersion:"headless-image-input-declaration-v1",runId:"image-inputs-synthetic-test-20261215",acquisitionRun:"a".repeat(32),
    comfyRelative:"engine/comfyui",comfyCommitSha:"b".repeat(40),sourceRevision:"source."+"c".repeat(64)};
  const bytes=weights(),input={repoId:"fixture/image",revision:"d".repeat(40),fileName:"input.safetensors",byteLength:bytes.length,sha256:hash(bytes),reportedLicense:"synthetic-only"};
  const sourceRoot=path.join(root,".local-codex/qualified-image-models",declaration.acquisitionRun),file=path.join(sourceRoot,input.fileName),install=path.join(root,"engine/comfyui");
  const acquisition={schema_version:"image-checkpoint-acquisition-v1",run_id:declaration.acquisitionRun,repo_id:input.repoId,revision:input.revision,filename:input.fileName,
    expected_bytes:bytes.length,expected_sha256:input.sha256,bytes:bytes.length,sha256:input.sha256,status:"verified",loaded:false,registered:false};
  const metadata={managedBy:"ai-system-builder",targetId:"comfyui",installRoot:install,source:{type:"git",repositoryUrl:"https://github.com/Comfy-Org/ComfyUI"},
    commitSha:declaration.comfyCommitSha,installedAt:"2026-12-01T00:00:00.000Z",lastCheckedAt:"2026-12-01T00:00:00.000Z"};
  const finalization={schemaVersion:4,managedBy:"ai-system-builder",targetId:"comfyui",installRoot:install,commitSha:declaration.comfyCommitSha,
    pythonEnvironmentMode:"managed-venv",runtimeDeviceMode:"cpu",skipPythonSetup:false,skipPythonValidation:false};
  const summary=path.join(sourceRoot,"summary.json"),metaFile=path.join(install,".ai-system-builder-runtime-install.json"),finalFile=path.join(install,".ai-system-builder-comfyui-finalization.json"),
    python=path.join(install,".venv",process.platform==="win32"?"Scripts/python.exe":"bin/python"),dataRoot=path.join(root,".local-codex/headless-image-qualification/runs",declaration.runId);
  await mkdir(sourceRoot,{recursive:true});await mkdir(path.dirname(python),{recursive:true});await writeFile(file,bytes,{flag:"wx"});
  for(const [target,value] of [[summary,acquisition],[metaFile,metadata],[finalFile,finalization]]as const)await writeFile(target,JSON.stringify(value),{flag:"wx"});
  await writeFile(python,"Synthetic regular entry; this file must never run.",{flag:"wx"});
  const probes:string[]=[];const probeGit=async(selected:string,expected:string)=>{assert.equal(selected,install);assert.equal(expected,declaration.comfyCommitSha);probes.push(expected);};
  const options={root,declaration,expectedInput:input,probeGit};
  return {root,bytes,input,declaration,sourceRoot,file,install,summary,acquisition,metadata,metaFile,finalization,finalFile,python,dataRoot,probes,options};
}
async function denied(action:Promise<unknown>,stage?:string){await assert.rejects(action,error=>{
  assert(error instanceof ImageInputQualificationError);assert.equal(error.message,"The existing image qualification inputs are unavailable.");
  if(stage)assert.equal(error.stage,stage);return true;
});}
async function mutateRegistry(f:Awaited<ReturnType<typeof fixture>>,change:(context:{models:ReturnType<typeof createLocalModelRegistryAdapter>;workspaces:ReturnType<typeof createLocalWorkspaceRepository>})=>Promise<void>){
  const database=await openLocalSqliteDatabase({policy:resolveLocalSqliteDatabasePolicy({dataRootDirectory:f.dataRoot})});
  try{const identity=await readLocalIdentityProfile(database.documents);assert(identity);const documents=database.documents.forOrganization(identity.organizationId);
    await change({models:createLocalModelRegistryAdapter({rootDirectory:f.dataRoot,filePath:path.join(f.dataRoot,"model-registry/models.json"),documents,discovery:{enabled:false},now:()=>"2030-01-01T00:00:00.000Z"}),
      workspaces:createLocalWorkspaceRepository({rootDirectory:f.dataRoot,documents})});
    assert.equal((await documents.listNamespaces()).some(value=>/task|result|approval/.test(value)),false);
  }finally{await database.close();}
}

test("uses real scoped SQLite, Model authorization and checkpoint inspection; stable verification never launches or mutates borrowed inputs",async t=>{
  const f=await fixture(t),borrowed=await Promise.all([f.file,f.summary,f.metaFile,f.finalFile,f.python].map(target=>readFile(target)));
  const prepared=await qualifyHeadlessImageInputs({...f.options,prepare:true}),verified=await qualifyHeadlessImageInputs(f.options);
  assert.deepEqual(verified,prepared);assert.equal(verified.records.length,2);assert.notEqual(verified.records[0].workspaceId,verified.records[1].workspaceId);
  assert.notEqual(verified.records[0].modelRecordId,verified.records[1].modelRecordId);assert.equal(verified.status,"verified-inputs-runtime-not-qualified");
  assert.equal(verified.verification.nativeCustody,"not-checked");assert.equal(verified.verification.runtimeDependencies,"not-checked");
  assert.equal(verified.verification.hostLaunched,false);assert.equal(verified.verification.modelAccuracyExecuted,false);
  assert(!JSON.stringify(verified).includes(f.root));assert.equal(f.probes.length,4);
  assert.deepEqual(await Promise.all([f.file,f.summary,f.metaFile,f.finalFile,f.python].map(target=>readFile(target))),borrowed);
  await mutateRegistry(f,async({models})=>{for(const record of verified.records){const model=await models.readRecordedModel!(createWorkspaceId(record.workspaceId),record.modelRecordId);assert.equal(model?.sizeBytes,f.bytes.length);}});
  await denied(qualifyHeadlessImageInputs({...f.options,prepare:true}),"input-registry");
});
test("declarations reject unknown fields, active objects, invalid pins and escapes without evaluating traps",async t=>{
  const f=await fixture(t);let traps=0;const accessor={...f.declaration};Object.defineProperty(accessor,"runId",{enumerable:true,get(){traps++;return f.declaration.runId;}});
  const proxy=new Proxy(f.declaration,{ownKeys(){traps++;return [];}});
  for(const raw of [accessor,proxy,{...f.declaration,approved:true},{...f.declaration,comfyRelative:"../engine"},{...f.declaration,comfyRelative:"C:/engine"},
    {...f.declaration,comfyRelative:"/engine"},{...f.declaration,comfyCommitSha:"main"},{...f.declaration,sourceRevision:"HEAD"},{...f.declaration,acquisitionRun:".."},
    {...f.declaration,runId:"short"},null,[]])assert.throws(()=>captureHeadlessImageInputDeclaration(raw),ImageInputQualificationError);
  assert.equal(traps,0);assert.equal(f.probes.length,0);
});
test("verification cannot create a missing input registry or adopt an extended binding",async t=>{
  const f=await fixture(t);await denied(qualifyHeadlessImageInputs(f.options),"input-registry");await assert.rejects(lstat(f.dataRoot),{code:"ENOENT"});
  await qualifyHeadlessImageInputs({...f.options,prepare:true});const binding=path.join(f.dataRoot,"input-binding.json"),before=await readFile(binding);
  await writeFile(binding,JSON.stringify({...JSON.parse(before.toString("utf8")),approved:true}));await denied(qualifyHeadlessImageInputs(f.options));
  assert.equal(JSON.parse((await readFile(binding)).toString("utf8")).approved,true,"Invalid existing data is preserved, never repaired.");
});
test("wrong acquisition identity, hashes, sizes and oversized metadata deny before preparation",async t=>{
  const f=await fixture(t);
  for(const extra of [{repo_id:"foreign/image"},{revision:"0".repeat(40)},{bytes:f.bytes.length+1},{sha256:"0".repeat(64)},{status:"failed"}]){
    await writeFile(f.summary,JSON.stringify({...f.acquisition,...extra}));await denied(qualifyHeadlessImageInputs({...f.options,prepare:true}),"borrowed-inputs");
  }
  await writeFile(f.summary," ".repeat(16385));await denied(qualifyHeadlessImageInputs({...f.options,prepare:true}));
  await assert.rejects(lstat(f.dataRoot),{code:"ENOENT"});
});
test("managed-source, exact commit, finalization and Python checks do not install or repair",async t=>{
  const f=await fixture(t);
  for(const metadata of [{...f.metadata,source:{type:"git",repositoryUrl:"https://example.invalid/unapproved"}},{...f.metadata,commitSha:"0".repeat(40)}]){
    await writeFile(f.metaFile,JSON.stringify(metadata));await denied(qualifyHeadlessImageInputs({...f.options,prepare:true}),"managed-installation");
  }
  await writeFile(f.metaFile,JSON.stringify(f.metadata));
  for(const extra of [{schemaVersion:3},{skipPythonSetup:true},{skipPythonValidation:true},{pythonEnvironmentMode:"system"},{commitSha:"0".repeat(40)}]){
    await writeFile(f.finalFile,JSON.stringify({...f.finalization,...extra}));await denied(qualifyHeadlessImageInputs({...f.options,prepare:true}),"managed-installation");
  }
  await writeFile(f.finalFile,JSON.stringify(f.finalization));
  await denied(qualifyHeadlessImageInputs({...f.options,prepare:true,probeGit:async()=>{throw Error("private path and raw failure");}}),"git-identity");
  await unlink(f.python);await denied(qualifyHeadlessImageInputs({...f.options,prepare:true}),"python-entry");
  await assert.rejects(lstat(f.dataRoot),{code:"ENOENT"});
});
test("hardlinked borrowed inputs deny and preserve both names",async t=>{
  const f=await fixture(t),alias=path.join(f.root,"alias.safetensors");await link(f.file,alias);
  await denied(qualifyHeadlessImageInputs({...f.options,prepare:true}),"borrowed-inputs");assert.deepEqual(await readFile(alias),f.bytes);await unlink(alias);
});
test("linked preparation parents deny before creating any child outside the owned root",async t=>{
  const f=await fixture(t),outside=path.join(f.root,"outside"),parent=path.join(f.root,".local-codex/headless-image-qualification");await mkdir(outside);
  await symlink(outside,parent,process.platform==="win32"?"junction":"dir");
  await denied(qualifyHeadlessImageInputs({...f.options,prepare:true}),"borrowed-inputs");assert.deepEqual(await readdir(outside),[]);
  await unlink(parent);
});
test("changed bytes and invalid safe-weight headers never become verified input evidence",async t=>{
  const f=await fixture(t);await qualifyHeadlessImageInputs({...f.options,prepare:true});const changed=Buffer.from(f.bytes);changed[changed.length-1]^=1;await writeFile(f.file,changed);
  await denied(qualifyHeadlessImageInputs(f.options),"checkpoint-inspection");
  const invalid=Buffer.alloc(f.bytes.length);await writeFile(f.file,invalid);const input={...f.input,sha256:hash(invalid)};
  await writeFile(f.summary,JSON.stringify({...f.acquisition,expected_sha256:input.sha256,sha256:input.sha256}));
  const declaration={...f.declaration,runId:f.declaration.runId+"-invalid"};await denied(qualifyHeadlessImageInputs({...f.options,declaration,expectedInput:input,prepare:true}),"checkpoint-inspection");
});
test("recorded binding and exact Model revision must survive; verification never reseeds",async t=>{
  const f=await fixture(t),result=await qualifyHeadlessImageInputs({...f.options,prepare:true});
  await denied(qualifyHeadlessImageInputs({...f.options,declaration:{...f.declaration,sourceRevision:"source."+"0".repeat(64)}}),"input-registry");
  await mutateRegistry(f,async({models})=>{const record=result.records[0],workspaceId=createWorkspaceId(record.workspaceId);await models.registerDownloadedModel({workspaceId,modelRecordId:record.modelRecordId,
    displayName:"Changed Model",source:"local",provider:"unknown",localPath:f.sourceRoot,sizeBytes:f.bytes.length,artifactForm:"checkpoint",inferenceMode:"text-to-image",taskTags:["text-to-image"],serializationFormat:"safetensors"});});
  await denied(qualifyHeadlessImageInputs(f.options),"input-registry");
});
test("archived workspace denies current authorization despite a valid checkpoint",async t=>{
  const f=await fixture(t),result=await qualifyHeadlessImageInputs({...f.options,prepare:true});
  await mutateRegistry(f,async({workspaces})=>{const workspace=await workspaces.readWorkspace(createWorkspaceId(result.records[0].workspaceId));assert(workspace);await workspaces.updateWorkspace({...workspace,status:"archived"});});
  await denied(qualifyHeadlessImageInputs(f.options),"model-authorization");
});
test("changed borrowed metadata across original waits cannot be published as stable",async t=>{
  const f=await fixture(t);let calls=0;
  await denied(qualifyHeadlessImageInputs({...f.options,prepare:true,probeGit:async()=>{if(++calls===2)await writeFile(f.metaFile,JSON.stringify({...f.metadata,lastCheckedAt:"2026-12-02T00:00:00.000Z"}));}}),"unchanged-inputs");
  await assert.rejects(lstat(path.join(f.dataRoot,"input-binding.json")),{code:"ENOENT"});
});
test("late Git waits cannot publish changed checkpoint, saved Model, workspace access or binding",async t=>{
  for(const mode of ["same-size-bytes","replacement","model","workspace","binding"]as const)await t.test(mode,async child=>{
    const f=await fixture(child),prepared=await qualifyHeadlessImageInputs({...f.options,prepare:true});let calls=0;
    const probeGit=async()=>{
      if(++calls!==2)return;
      if(mode==="same-size-bytes"){const changed=Buffer.from(f.bytes);changed[changed.length-1]^=1;await writeFile(f.file,changed);}
      if(mode==="replacement"){const replacement=path.join(f.sourceRoot,"replacement.safetensors");await writeFile(replacement,f.bytes,{flag:"wx"});await rename(replacement,f.file);}
      if(mode==="model")await mutateRegistry(f,async({models})=>{const record=prepared.records[0];await models.deleteModelRecord({workspaceId:createWorkspaceId(record.workspaceId),modelRecordId:record.modelRecordId});});
      if(mode==="workspace")await mutateRegistry(f,async({workspaces})=>{const workspace=await workspaces.readWorkspace(createWorkspaceId(prepared.records[0].workspaceId));assert(workspace);await workspaces.updateWorkspace({...workspace,status:"archived"});});
      if(mode==="binding"){const binding=path.join(f.dataRoot,"input-binding.json");await writeFile(binding,JSON.stringify({...JSON.parse(await readFile(binding,"utf8")),approved:true}));}
    };
    await denied(qualifyHeadlessImageInputs({...f.options,probeGit}));
  });
});
