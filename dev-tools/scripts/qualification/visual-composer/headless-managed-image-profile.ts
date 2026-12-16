import assert from "node:assert/strict";
import path from "node:path";
import {types} from "node:util";
import {APPROVED_IMAGE_INPUT,captureHeadlessImageInputDeclaration,qualifyHeadlessImageInputs,type HeadlessImageInputDeclaration} from "./headless-image-inputs";
import {readImageHostDeclaration} from "./headless-image-host-profile";
import {captureImageHostFixture,imageHostWorkspace,imageHostModelRecord,type ImageHostFixture} from "./image-generation-host-oracles";
import {seedImageInputRecords} from "./image-host-input-records";
import type {StructuredDocumentStore} from "../../../../modules/adapters/persistence/shared";

const unavailable=()=>new Error("The fixed Managed image qualification profile is unavailable.");
export interface ManagedImageFixtureOptions {
  readonly headlessImageWorkflow?:boolean;
  readonly headlessAgent?:boolean;
  readonly headlessBrowser?:boolean;
  readonly headlessPlanReview?:boolean;
  readonly headlessAssetWorkflow?:boolean;
  readonly headlessDelivery?:boolean;
  readonly headlessRollback?:boolean;
  readonly headlessSystemWorkflow?:boolean;
  readonly headlessPretrainedSystem?:boolean;
  readonly headlessProvidedDatasets?:boolean;
  readonly headlessContext?:boolean;
  readonly headlessAssistantWorkflow?:unknown;
}
/** A trusted fixture choice, never a product/request flag or execution grant. */
export function managedImageWorkflowEnabled(options:ManagedImageFixtureOptions){
  if(!options||typeof options!=="object"||types.isProxy(options))throw unavailable();
  const value=(name:keyof ManagedImageFixtureOptions)=>{
    const field=Object.getOwnPropertyDescriptor(options,name);if(!field)return undefined;
    if(!field.enumerable||!("value"in field))throw unavailable();return field.value;
  };
  const selected=value("headlessImageWorkflow");
  if(selected===undefined||selected===false)return false;
  if(selected!==true)throw unavailable();
  if(![Object.prototype,null].includes(Object.getPrototypeOf(options)))throw unavailable();
  for(const name of ["headlessAgent","headlessBrowser","headlessPlanReview","headlessAssetWorkflow"]as const)
    if(value(name)!==true)throw unavailable();
  for(const name of ["headlessDelivery","headlessRollback","headlessSystemWorkflow","headlessPretrainedSystem","headlessProvidedDatasets","headlessContext"]as const){
    const field=value(name);if(field!==undefined&&field!==false)throw unavailable();
  }
  if(value("headlessAssistantWorkflow")!==undefined)throw unavailable();
  return true;
}

function layout(root:string,runId:string,sourceRevision:string){
  if(typeof root!=="string"||!path.isAbsolute(root)||path.resolve(root)!==root||/^[\\/]{2}/.test(root)||/[\0\r\n]/.test(root)||root.length>4096||
    typeof runId!=="string"||typeof sourceRevision!=="string"||!/^[a-f0-9]{32}$/.test(runId)||!/^source\.[a-f0-9]{64}$/.test(sourceRevision))throw unavailable();
  const runRoot=path.join(root,"artifacts/qualification/visual-composer/d",`managed-${runId}`);
  return {runRoot,storageRoot:path.join(runRoot,"storage"),runtimeRoot:path.join(runRoot,"runtime")};
}

/** Pure layout/contract checks do not inspect bytes or qualify a runtime. */
export function managedImageProfile(root:string,runId:string,sourceRevision:string,rawDeclaration:HeadlessImageInputDeclaration){
  const declaration=captureHeadlessImageInputDeclaration(rawDeclaration),paths=layout(root,runId,sourceRevision);
  const fixture=captureImageHostFixture(JSON.stringify({schemaVersion:"image-host-fixture-v1",runId,sourceRevision,host:"thin-chrome",journey:"create-register",
    workspaceId:imageHostWorkspace(runId,"thin-chrome","create-register"),modelRecordId:imageHostModelRecord(runId,"thin-chrome","create-register"),
    checkpointFileName:APPROVED_IMAGE_INPUT.fileName,checkpointSha256:APPROVED_IMAGE_INPUT.sha256}),runId,sourceRevision,"thin-chrome","create-register");
  if(!fixture)throw unavailable();
  return Object.freeze({...paths,fixture:Object.freeze(fixture),declaration,
    checkpointDirectory:path.join(root,".local-codex/qualified-image-models",declaration.acquisitionRun),
    comfyRoot:path.join(root,...declaration.comfyRelative.split("/"))});
}

/** Fixed overrides only: preserve the original fixture's OIDC/TLS/DB and text
 * sidecar configuration. The original host still owns startup and all effects. */
export function managedImageRuntimeEnvironment(root:string,runId:string,sourceRevision:string,declaration:HeadlessImageInputDeclaration){
  const selected=managedImageProfile(root,runId,sourceRevision,declaration),cache=path.join(selected.runtimeRoot,"controlled-model-cache");
  return Object.freeze({MANAGED_REFERENCE_IMAGE_WORKFLOW:"1",MANAGED_REFERENCE_IMAGE_RUN_ID:runId,
    // This explicitly selected fixture must not inherit its required checkpoint
    // read permission from the workstation. Production policy remains opt-in.
    AI_SYSTEM_BUILDER_MANAGED_HEADLESS_MODEL_SOURCE_READ:"1",
    MANAGED_REFERENCE_IMAGE_SOURCE:sourceRevision,COMFYUI_AUTO_INSTALL:"0",COMFYUI_INSTALL_ROOT:selected.comfyRoot,
    // The original installation records no requested ref. Its separately
    // verified commit is not a replacement for that original installer fact.
    COMFYUI_INSTALL_REF:undefined,COMFYUI_BASE_URL:"http://127.0.0.1:8188",SERVER_COMFYUI_PORT:"8188",COMFYUI_PYTHON_ENVIRONMENT_MODE:"managed-venv",
    COMFYUI_RUNTIME_DEVICE_MODE:"auto",COMFYUI_PYTHON_COMMAND:path.join(selected.comfyRoot,".venv",process.platform==="win32"?"Scripts/python.exe":"bin/python"),
    HF_HUB_OFFLINE:"1",TRANSFORMERS_OFFLINE:"1",HF_DATASETS_OFFLINE:"1",PIP_NO_INDEX:"1",PYTHONNOUSERSITE:"1",PYTHONDONTWRITEBYTECODE:"1",
    HF_HOME:path.join(cache,"hf-home"),TORCH_HOME:path.join(cache,"torch"),TORCHINDUCTOR_CACHE_DIR:path.join(cache,"torch-inductor"),
    TRITON_CACHE_DIR:path.join(cache,"triton"),XDG_CACHE_HOME:path.join(cache,"xdg")});
}

/** Data-only private server selection. Ordinary hosts never inspect image
 * declarations. This cannot establish current file or process authority. */
export function captureManagedImageServerProfile(root:string,environment:NodeJS.ProcessEnv,declaration:HeadlessImageInputDeclaration){
  if(!environment||typeof environment!=="object"||types.isProxy(environment))throw unavailable();
  const value=(key:string)=>{const field=Object.getOwnPropertyDescriptor(environment,key);if(!field)return undefined;
    if(!("value"in field)||!field.enumerable||field.value!==undefined&&typeof field.value!=="string")throw unavailable();return field.value as string|undefined;};
  const selected=value("MANAGED_REFERENCE_IMAGE_WORKFLOW");if(selected===undefined||selected==="0")return undefined;
  if(selected!=="1"||value("NODE_ENV")!=="test")throw unavailable();
  const runId=value("MANAGED_REFERENCE_IMAGE_RUN_ID"),source=value("MANAGED_REFERENCE_IMAGE_SOURCE");
  if(!runId||!source)throw unavailable();const profile=managedImageProfile(root,runId,source,declaration);
  if(value("SERVER_STORAGE_ROOT")!==profile.storageRoot||value("SERVER_RUNTIME_ROOT")!==profile.runtimeRoot)throw unavailable();
  for(const [key,expected]of Object.entries(managedImageRuntimeEnvironment(root,runId,source,declaration)))if(value(key)!==expected)throw unavailable();
  return profile;
}

/** Original current input checks precede every trusted prelaunch registration.
 * No callback, accepted boolean, task/result, approval or executable is seeded. */
export async function prepareManagedImageInputs(root:string,runId:string,sourceRevision:string,documents?:StructuredDocumentStore){
  layout(root,runId,sourceRevision);
  if(documents)assert.equal(documents.organizationId,`qualification.${runId}`);
  const declaration=await readImageHostDeclaration(root);await qualifyHeadlessImageInputs({root,declaration});
  const selected=managedImageProfile(root,runId,sourceRevision,declaration);
  if(documents){
    const seeded=await seedImageInputRecords({rootDirectory:selected.storageRoot,checkpointDirectory:selected.checkpointDirectory,
      checkpointBytes:APPROVED_IMAGE_INPUT.byteLength,documents,fixture:selected.fixture});
    assert.deepEqual(JSON.parse(seeded),selected.fixture);
  }
  return selected;
}

export type ManagedImageProfile=ReturnType<typeof managedImageProfile>;
export function captureManagedImageFixture(raw:unknown,runId:string,sourceRevision:string):ImageHostFixture {
  if(!raw||typeof raw!=="object"||types.isProxy(raw)||![Object.prototype,null].includes(Object.getPrototypeOf(raw)))throw unavailable();
  const fields=["schemaVersion","runId","sourceRevision","host","journey","workspaceId","modelRecordId","checkpointFileName","checkpointSha256"]as const;
  const keys=Reflect.ownKeys(raw);if(keys.length!==fields.length||keys.some(key=>typeof key!=="string"||!fields.includes(key as typeof fields[number])))throw unavailable();
  const snapshot:Record<string,string>=Object.create(null);
  for(const key of fields){const field=Object.getOwnPropertyDescriptor(raw,key);
    if(!field||!field.enumerable||!("value"in field)||typeof field.value!=="string"||field.value.length>2048)throw unavailable();snapshot[key]=field.value;}
  const fixture=captureImageHostFixture(JSON.stringify(snapshot),runId,sourceRevision,"thin-chrome","create-register");
  if(!fixture||fixture.checkpointFileName!==APPROVED_IMAGE_INPUT.fileName||fixture.checkpointSha256!==APPROVED_IMAGE_INPUT.sha256||
    fixture.workspaceId!==imageHostWorkspace(runId,"thin-chrome","create-register")||fixture.modelRecordId!==imageHostModelRecord(runId,"thin-chrome","create-register"))throw unavailable();
  return Object.freeze(fixture);
}
