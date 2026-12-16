import assert from "node:assert/strict";
import path from "node:path";
import {spawnSync} from "node:child_process";
import {expect,test,type Page} from "@playwright/test";
import {_electron as electron,type ElectronApplication} from "playwright";
import {APPROVED_IMAGE_INPUT} from "../headless-image-inputs";
import {runHeadlessImageWorkflow,refuseDesktopImagePlanStep,type ImageWorkflowUi} from "../headless-image-workflow-journey";
import {DESKTOP_IMAGE_JOURNEY_TITLE,desktopImageEnvironment,readImageHostDeclaration,installImageProcessObservation,
  requireUnusedImagePort,prepareImageHostEvidence,imageCleanupFailureFacts,imageLifecycleFailureCode,openDesktopImagePlanReview,type DesktopImageReviewPhase} from "../headless-image-host-profile";
import {captureImageHostFixture} from "../image-generation-host-oracles";
import {desktopAssetToolCaller,requireDesktopAssetFocusConsent} from "../desktop-asset-workflow-profile";
import {assetWorkflowFailureFacts} from "../headless-asset-workflow-journey";
import {connectMcp,exchangePairing,installPairingDialogDriver,prepareHeadlessDesktopProfile,takePairingCode} from "./headless-desktop-fixture";
import {readRenderedImageDimensions} from "./image-generation-host-journey";
import {readArtifactHostState} from "./artifact-host-browser-reads";
import {desktopPageDefinitions} from "../../../../../apps/desktop/src/renderer/routes/desktopPages";

// This is the same static menu data used by the Desktop AppShell. The Thin
// host has its own label; neither host's product navigation is changed here.
const artifactPages=desktopPageDefinitions.filter(page=>page.key==="artifacts");
assert.equal(artifactPages.length,1);const artifactPageLabel=artifactPages[0].label;

test.use({trace:"off",screenshot:"off",video:"off"});
async function focus(app:ElectronApplication,page:Page){const window=await app.browserWindow(page);
  try{await window.evaluate(owner=>{if(!owner.isVisible())throw Error("The original image test window is hidden.");owner.focus();});
    await expect.poll(()=>window.evaluate(owner=>owner.isFocused()),{timeout:5000}).toBe(true);
  }finally{await window.dispose();}}
async function settings(app:ElectronApplication,page:Page){await focus(app,page);await page.locator('button.ui-shell__settings-button[aria-label="Settings"]').click();
  await page.getByRole("heading",{name:"Settings",exact:true}).waitFor();}

test(DESKTOP_IMAGE_JOURNEY_TITLE,async()=>{
  test.setTimeout(600_000);
  assert.equal(test.info().project.name,"packaged-desktop");assert.equal(process.env.AISB_HEADLESS_IMAGE_HOST,"1","Use the fixed explicit image host profile.");
  requireDesktopAssetFocusConsent(process.env);
  const root=process.cwd(),runId=process.env.VISUAL_COMPOSER_QUALIFICATION_RUN_ID!,source=process.env.VISUAL_COMPOSER_QUALIFICATION_SOURCE_REVISION!;
  assert.match(source,/^source\.[a-f0-9]{64}$/);const journal=await prepareImageHostEvidence(root,runId);
  let stage="profile",failureStage:string|undefined,passed=false,failureCode:string|undefined,toolCode:string|number|null|undefined,cleanupFailed=false;
  let imageFacts:{taskId:string;reviewDigest:string;sha256:string;byteLength:number;width:number;height:number;assetId:string;artifactId:string}|undefined;
  const evidence:Record<string,boolean>={};let app:ElectronApplication|undefined,client:Awaited<ReturnType<typeof connectMcp>>|undefined;
  let imageProfile:ReturnType<typeof prepareHeadlessDesktopProfile>["imageProfile"];
  const pendingMarkers=new Set<Promise<void>>();let markerFailed=false;
  const report=(value:string)=>{stage=value;const pending=journal.checkpoint(value).catch(()=>{markerFailed=true;});pendingMarkers.add(pending);void pending.finally(()=>pendingMarkers.delete(pending));};
  try{
    const declaration=await readImageHostDeclaration(root),profile=prepareHeadlessDesktopProfile("image");assert(profile.imageProfile);imageProfile=profile.imageProfile;
    const env=desktopImageEnvironment(profile.env,root,profile.dataRoot,runId,source,declaration);
    report("seed");const seedExecutable=process.env.VISUAL_COMPOSER_ELECTRON_NODE_EXECUTABLE!;assert.ok(seedExecutable&&path.isAbsolute(seedExecutable));
    const seed=spawnSync(seedExecutable,["--preserve-symlinks","--preserve-symlinks-main","--import","tsx",
      path.join(root,"dev-tools/scripts/qualification/visual-composer/headless-image-host-profile.ts"),"--seed-desktop-inputs"],
      {cwd:root,env:{...env,ELECTRON_RUN_AS_NODE:"1"},windowsHide:true,encoding:"utf8",timeout:120_000,maxBuffer:8192});
    assert.ok(!seed.error&&seed.status===0,"The original image input seed did not complete.");
    const fixture=captureImageHostFixture(seed.stdout.trim(),runId,source,"packaged-desktop","create-register");assert(fixture);
    await requireUnusedImagePort();report("launch-electron");
    app=await electron.launch({executablePath:profile.executablePath,env,args:[`--user-data-dir=${profile.dataRoot}`,"--disable-gpu"],timeout:60_000});
    report("launch-bind");await imageProfile.bindOriginalApp(app);
    report("launch-observation");
    await installImageProcessObservation(app,env.COMFYUI_PYTHON_COMMAND,env.COMFYUI_INSTALL_ROOT);
    report("launch-window");
    const page=await app.firstWindow({timeout:60_000});page.setDefaultTimeout(10_000);
    report("launch-workspace");
    await expect(page.getByLabel("Select current workspace",{exact:true})).toHaveValue(fixture.workspaceId,{timeout:60_000});
    report("pair");await settings(app,page);const section=page.getByRole("button",{name:"Local chat clients",exact:true});
    if(await section.getAttribute("aria-expanded")!=="true")await section.click();
    const region=page.getByRole("region",{name:"Local chat clients",exact:true});
    await installPairingDialogDriver(app,true,"plan-review");await region.getByRole("button",{name:"Pair a client that requests plan approval",exact:true}).click();
    await expect(region.getByText("The local connector is on.",{exact:true})).toBeVisible();
    const address=await region.getByText("Local address:",{exact:false}).locator("code").innerText(),pin=await region.getByText("Certificate fingerprint:",{exact:false}).locator("code").innerText();
    const credential=await exchangePairing(address,pin,await takePairingCode(app));
    client=await connectMcp(address,pin,credential,undefined,"plan-review",undefined,true);evidence.real_stdio_paired=true;
    const call=desktopAssetToolCaller(client),dialog=page.getByRole("dialog",{name:"Review plan requests",exact:true});
    const open=(fingerprint:string,phase?:(value:DesktopImageReviewPhase)=>void)=>
      openDesktopImagePlanReview(page,fingerprint,()=>settings(app!,page),phase);
    const ui:ImageWorkflowUi={
      async refuseStep(request){
        const count=()=>app!.evaluate(()=>{const state=(globalThis as typeof globalThis&{__aisbImageProcessObservation?:{processes:unknown[];overflow:boolean}}).__aisbImageProcessObservation;
          if(!state||state.overflow||state.processes.length>1)throw Error("The original image process count is unavailable.");return state.processes.length;});
        const before=await count();await refuseDesktopImagePlanStep(address,pin,credential,request);assert.equal(await count(),before);
      },
      async approve(fingerprint,mode){const family=stage;await open(fingerprint,value=>report(`${family}-${value}`));
        report(`${family}-mode`);await dialog.getByRole("radio",{name:mode==="whole-plan"?"Approve all listed changes":"Approve each change separately",exact:true}).check();
        report(`${family}-submit`);await dialog.getByRole("button",{name:mode==="whole-plan"?"Approve all changes":"Approve change 1",exact:true}).click();
        report(`${family}-status`);},
      async withdraw(fingerprint){await open(fingerprint);await dialog.getByRole("button",{name:"Withdraw approval",exact:true}).click();},
      async close(){if(await dialog.isVisible())await dialog.getByRole("button",{name:"Close plan review",exact:true}).click();await dialog.waitFor({state:"hidden"});},
      async withdrawReadAccess(){await settings(app!,page);const section=page.getByRole("button",{name:"Local chat clients",exact:true});
        if(await section.getAttribute("aria-expanded")!=="true")await section.click();
        const row=page.getByRole("region",{name:"Local chat clients",exact:true}).getByRole("listitem").filter({hasText:"Read and request plan approval"});
        await expect(row).toHaveCount(1);await row.getByRole("button",{name:/^Remove access for client /}).click();await expect(row).toHaveCount(0);},
      async showModel(id){await page.getByRole("button",{name:"Models",exact:true}).click();await page.getByRole("tab",{name:"Manage Models",exact:true}).click();
        const card=page.getByRole("region",{name:"Managed models",exact:true}).locator("article").filter({hasText:id});
        await expect(card).toHaveCount(1);await expect(card).toContainText("Image qualification checkpoint");await expect(card).toContainText("Serialization: safetensors");},
      async showImported(reference,images){
        assert.equal(reference.workspaceId,fixture.workspaceId);assert.equal(reference.images.length,1);assert.equal(images.length,1);
        const inspect=async()=>{report("saved-image-navigation");await page.getByRole("button",{name:artifactPageLabel,exact:true}).click();await page.getByRole("tab",{name:"Artifact Browser",exact:true}).click();
          report("saved-image-readback");
          const items=await readArtifactHostState(page,{host:"packaged-desktop",workspaceId:fixture.workspaceId,key:"",mode:"list"});
          assert.ok(Array.isArray(items));assert.equal(items.length,1);const item=items[0];assert.equal(item.originalName,"Saved qualification image-1.png");
          const card=page.getByRole("region",{name:"Generated artifacts",exact:true}).locator("article");await expect(card).toHaveCount(1,{timeout:120_000});
          await expect(card).toContainText(item.originalName);
          await card.getByRole("button",{name:"View Details",exact:true}).click();
          const modal=page.getByRole("dialog",{name:"Detail & preview",exact:true});await expect(modal).toBeVisible();
          await expect(modal.locator("dt").filter({hasText:/^Selected key/}).locator("xpath=following-sibling::dd[1]")).toHaveText(item.storageKey);
          const stored=await readArtifactHostState(page,{host:"packaged-desktop",workspaceId:fixture.workspaceId,key:item.storageKey,mode:"image-inspect"});
          assert.deepEqual(stored,{requestedWorkspaceId:fixture.workspaceId,storageKey:item.storageKey,originalName:item.originalName,sourceKind:"generated",sizeBytes:images[0].byteLength,
            sha256:images[0].sha256,contentAvailable:true,hasImportedBacking:false,hasPublishedBacking:false,width:images[0].width,height:images[0].height});
          const image=modal.getByRole("region",{name:"Artifact preview",exact:true}).getByRole("img");await expect(image).toBeVisible();
          await expect.poll(async()=>{try{return await image.evaluate(readRenderedImageDimensions);}catch{return null;}},{timeout:120_000})
            .toEqual({width:images[0].width,height:images[0].height});
          await modal.getByRole("button",{name:"Close detail and preview",exact:true}).click();};
        await inspect();await page.reload();await expect(page.getByLabel("Select current workspace",{exact:true})).toHaveValue(fixture.workspaceId,{timeout:60_000});await inspect();
        evidence.saved_image_survives_reload=true;
      }};
    const result=await runHeadlessImageWorkflow({call,ui,inputs:{workspaceId:fixture.workspaceId,modelRecordId:fixture.modelRecordId,fileName:APPROVED_IMAGE_INPUT.fileName,
      byteLength:APPROVED_IMAGE_INPUT.byteLength,sha256:APPROVED_IMAGE_INPUT.sha256},stage:report});Object.assign(evidence,result.evidence);
    imageFacts={taskId:result.taskId,reviewDigest:result.reference.reviewDigest,sha256:result.images[0].sha256,byteLength:result.images[0].byteLength,width:result.images[0].width,
      height:result.images[0].height,assetId:result.reference.images[0].assetId,artifactId:result.reference.images[0].artifactId};passed=true;
  }catch(error){failureStage=stage;const facts=assetWorkflowFailureFacts(error);failureCode=imageLifecycleFailureCode(error)??facts?.code??"qualification.execution-error";toolCode=facts?.toolCode;}
  finally{
    report("cleanup");try{await client?.close();evidence.sdk_closed=true;}catch{cleanupFailed=true;}
    if(imageProfile){try{const closed=await imageProfile.closeBoundApp();evidence.original_app_closed=closed.originalAppClosed;evidence.original_image_native_exit_confirmed=closed.originalImageNativeExitConfirmed;
      evidence.native_observers_closed=closed.nativeObserversClosed;evidence.fresh_profile_removed=closed.freshProfileRemoved;}catch(error){Object.assign(evidence,imageCleanupFailureFacts(error));
        failureCode??=imageLifecycleFailureCode(error);cleanupFailed=true;}}
    else cleanupFailed=true;
    await Promise.all([...pendingMarkers]);passed=passed&&!cleanupFailed&&!markerFailed&&Object.values(evidence).every(value=>value===true);
    const result={schema_version:"desktop-headless-image-workflow-v1",source_revision:source,status:passed?"passed":"failed",stage:passed?"complete":failureStage??stage,
      failure_code:failureCode??null,tool_code:toolCode??null,cleanup_failed:cleanupFailed,markers_failed:markerFailed,evidence,
      ...(imageFacts?{image:imageFacts}:{}),qualification_scope:"Original Desktop/MCP image feature only; no quality scoring or parent pass."};
    await journal.finish(result);await test.info().attach("desktop-headless-image-evidence",{body:JSON.stringify(result),contentType:"application/json"});
  }
  assert.ok(passed,"The original Desktop image feature did not qualify; inspect its bounded evidence.");
});
