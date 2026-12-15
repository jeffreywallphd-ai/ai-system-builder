import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {join} from "node:path";
import {test} from "node:test";
import {composeDesktopHost} from "../composeDesktopHost";
import {composeHeadlessHostAutomation} from "../../../shared/composition/composeHeadlessHostAutomation";
import {hostAutomationFixture} from "../../../shared/composition/tests/headless-host-automation.fixture";
import {trainingPublicFixture} from "../../../shared/composition/tests/headless-model-training-public-fixture";
import {DESKTOP_MODEL_DOWNLOAD_START_REQUEST_CHANNEL,createDesktopModelDownloadStartRequest,
  DESKTOP_MODEL_VALIDATE_REQUEST_CHANNEL,createDesktopModelValidateRequest} from "../../../../contracts/ipc";

test("actual Desktop Root uses the original shared chat reservation before normal Model effects",{timeout:20000},async t=>{
  const f=await trainingPublicFixture(cleanup=>t.after(cleanup),true);
  const fixture=hostAutomationFixture(f.documents),assembly=composeHeadlessHostAutomation(fixture.options);
  const owner={...fixture.owner,organizationId:f.identity.organizationId,principalId:f.identity.principalId,workspaceId:f.workspaceId};
  const held=await assembly.admission.acquire(owner);assert.equal(held.kind,"admitted");if(held.kind!=="admitted")assert.fail();
  const host=composeDesktopHost({headlessHostAutomation:{assembly,registeredClientId:"synthetic-desktop"},
    localIdentity:f.identity,persistence:f,runtimeDataRootDirectory:f.folder,logSink(){},
    pythonRuntimeLaunch:{command:"__unavailable_root_fixture_runtime__",args:["absent.py"],cwd:f.folder}});
  f.attachHost({async shutdownBackgroundTasks(){await held.lease.retire();await host.shutdownBackgroundTasks();}});
  const handlers=new Map<string,Function>();
  host.registerDesktopIpc({ipcMain:{handle(channel,handler){handlers.set(channel,handler);}},senderTrust:{isTrustedSender:()=>true},
    storageRootDirectory:f.folder,runtimeRootDirectory:join(f.folder,"runtime")});
  const imageSources = host.getHeadlessImageSources(); assert.ok(imageSources);
  assert.equal(host.getHeadlessImageSources(), imageSources, "Same private retained handle.");
  assert.ok(imageSources.imageGenerationReview); assert.ok(imageSources.imageImportReview);
  for(const [channel,request] of [
    [DESKTOP_MODEL_DOWNLOAD_START_REQUEST_CHANNEL,createDesktopModelDownloadStartRequest({workspaceId:f.workspaceId,
      provider:"huggingface",modelRecordId:"model.synthetic-download",modelId:"synthetic/model",revision:"a".repeat(40)})],
    [DESKTOP_MODEL_VALIDATE_REQUEST_CHANNEL,createDesktopModelValidateRequest({workspaceId:f.workspaceId,modelRecordId:f.model.modelRecordId})],
  ] as const){const handler=handlers.get(channel.value);assert.ok(handler);const reply=await handler({},request);assert.equal(reply.ok,false);}
  for(const key of ["runtime-task-registry","comfyui-image-runtime","artifact-local"])
    assert.equal(host.getFeatureLifecycleState().find(row=>row.featureKey===key)?.loaded,false,key);
  assert.equal(f.reads(),0);assert.equal(fixture.state.reads+fixture.state.forwards+fixture.state.policies+fixture.state.reviews,0);
  assert.equal((await assembly.inspect()).phase,"reserved");
  assert.equal((await assembly.admission.acquire({...owner,automationId:randomUUID()})).kind,"busy");
  const principal=f.identity.principalId;
  try {
    (f.identity as unknown as {principalId:string}).principalId="changed-root-principal";
    assert.equal((await assembly.admission.acquire({...owner,automationId:randomUUID()})).kind,"unavailable");
  } finally {(f.identity as unknown as {principalId:string}).principalId=principal;}
  await host.shutdownBackgroundTasks();
  assert.equal((await assembly.admission.acquire({...owner,automationId:randomUUID()})).kind,"unavailable");
  assert.equal(await held.lease.retire(),"retired","Host shutdown stops new work without denying original known retirement.");
});

test("actual Desktop Root rejects a copied or foreign shared assembly before source construction",()=>{
  const f=hostAutomationFixture(),assembly=composeHeadlessHostAutomation(f.options);
  assert.throws(()=>composeDesktopHost({headlessHostAutomation:{assembly:{...assembly},registeredClientId:"synthetic"},persistence:{documents:f.documents}}));
  assert.equal(f.state.reads+f.state.forwards+f.state.policies+f.state.reviews,0);
});
