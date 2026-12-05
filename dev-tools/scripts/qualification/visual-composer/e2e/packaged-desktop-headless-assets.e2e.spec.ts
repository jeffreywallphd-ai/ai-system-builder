import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {writeFileSync} from "node:fs";
import {expect, test, type Page} from "@playwright/test";
import {_electron as electron, type ElectronApplication} from "playwright";
import type {SystemBuilderRevision} from "../../../../../modules/contracts/system-builder";
import {AssetWorkflowDiagnosticError, assetApprovalUi, assetValue, assertAssetDenied, assertUnsupportedAssetExecutionRejected,
  observeAssetState, runAssetAuthoringJourney} from "../headless-asset-workflow-journey";
import {DESKTOP_ASSET_WORKFLOW_TITLE, desktopAssetToolCaller, requireDesktopAssetFocusConsent} from "../desktop-asset-workflow-profile";
import {SYSTEM_MUTATION_BUTTON_NAME} from "../headless-system-workflow-journey";
import {connectMcp, exchangePairing, installPairingDialogDriver, prepareHeadlessDesktopProfile, takePairingCode} from "./headless-desktop-fixture";
import {createFormWorkspace} from "./form-composer-authoring-journey";
import {switchFunctionalWorkspace} from "./functional-host-common";

test.use({trace:"off", screenshot:"off", video:"off"});
type Client=Awaited<ReturnType<typeof connectMcp>>;
async function focusOriginalWindow(app:ElectronApplication,page:Page) {
  const owner=await app.browserWindow(page);
  try {
    await owner.evaluate(window=>{if(!window.isVisible())throw new Error("The original test window is not shown.");window.focus();});
    await expect.poll(()=>owner.evaluate(window=>window.isFocused()),{timeout:5000}).toBe(true);
  } finally {await owner.dispose();}
}
async function connectorSettings(app:ElectronApplication,page:Page) {
  await focusOriginalWindow(app,page);
  await page.locator('button.ui-shell__settings-button[aria-label="Settings"]').click();
  const panel=page.getByRole("button",{name:"Local chat clients",exact:true});
  if(await panel.getAttribute("aria-expanded")!=="true")await panel.click();
  const region=page.getByRole("region",{name:"Local chat clients",exact:true});await expect(region).toBeVisible();return region;
}

test(DESKTOP_ASSET_WORKFLOW_TITLE,async()=>{
  test.setTimeout(300_000);
  let stage="focus-preflight",passed=false,cleanupFailed=false;
  let failureCode:string|undefined,toolCode:number|string|null|undefined;
  const evidence:Record<string,boolean>={},clients:Client[]=[];
  const report=(value:string)=>{
    assert.match(value,/^[a-z0-9.-]{1,80}$/);stage=value;
    writeFileSync(test.info().outputPath("desktop-asset-checkpoint.json"),JSON.stringify({schema_version:"desktop-asset-checkpoint-v1",stage})+"\n");
  };
  let app:ElectronApplication|undefined;
  let closeProfile:(()=>Promise<{originalAppClosed:boolean;originalNativeExitConfirmed:boolean;nativeObserverClosed:boolean;freshProfileRemoved:boolean}>)|undefined;
  try {
    requireDesktopAssetFocusConsent(process.env);
    report("profile");
    // Reuse the existing metadata-only fixture's source/seed, exact process
    // ownership and native-exit/fresh-profile cleanup. No Model is created.
    const profile=prepareHeadlessDesktopProfile("model-reveal");assert.ok(profile.modelProfile);
    report("launch");
    app=await electron.launch({executablePath:profile.executablePath,env:profile.env,
      args:[`--user-data-dir=${profile.dataRoot}`,"--disable-gpu"],timeout:60_000});
    closeProfile=await profile.modelProfile.bindOriginalApp(app);
    const page=await app.firstWindow({timeout:60_000});page.setDefaultTimeout(10_000);
    await expect(page.getByRole("heading",{name:"Create a Workspace",exact:true})).toBeVisible({timeout:60_000});
    report("workspaces");
    const workspaceId=await createFormWorkspace(page,"Synthetic Desktop Asset workflow");
    await page.getByRole("button",{name:"Home",exact:true}).click();
    const otherWorkspaceId=await createFormWorkspace(page,"Separate Desktop Asset workspace");
    await switchFunctionalWorkspace(page,workspaceId);evidence.original_workspace_selected=true;
    const pair=async(mode:"plan-review"|"author"|"presentation",label:string)=>{
      const region=await connectorSettings(app!,page);await installPairingDialogDriver(app!,true,mode);
      await region.getByRole("button",{name:label,exact:true}).click();
      await expect(region.getByText("The local connector is on.",{exact:true})).toBeVisible();
      const address=await region.getByText("Local address:",{exact:false}).locator("code").innerText();
      const pin=await region.getByText("Certificate fingerprint:",{exact:false}).locator("code").innerText();
      const credential=await exchangePairing(address,pin,await takePairingCode(app!));
      const client=await connectMcp(address,pin,credential,undefined,mode);clients.push(client);return client;
    };
    report("pairing");
    const planClient=await pair("plan-review","Pair a client that requests plan approval");
    const authorClient=await pair("author","Pair a client that can edit");
    const presentationClient=await pair("presentation","Pair a client that can request window control");
    evidence.separate_original_clients_paired=true;
    const call=desktopAssetToolCaller(planClient),authorCall=desktopAssetToolCaller(authorClient);
    const approval=assetApprovalUi(page);
    const ui={...approval,async approve(fingerprint:string){await focusOriginalWindow(app!,page);await approval.approve(fingerprint);}};
    const readRevision=async(reference:{systemId:string;revisionId:string}):Promise<SystemBuilderRevision>=>{
      const result=await page.evaluate(async input=>{
        const api=(window as unknown as {desktopApi?:{readSystemBuilderRevision(input:object):Promise<{ok:boolean;value?:SystemBuilderRevision}>}}).desktopApi;
        if(!api)throw new Error("The original revision bridge is unavailable.");
        return api.readSystemBuilderRevision(input);
      },{workspaceId,...reference});
      assert.equal(result.ok,true);const revision=result.value;assert.ok(revision);
      assert.equal(revision.systemId,reference.systemId);assert.equal(revision.revisionId,reference.revisionId);
      assert.equal(revision.targetWorkspaceId,workspaceId);assert.ok(revision.instances.length>2&&revision.instances.length<=512);
      assert.ok(revision.bindings.length<=1024);return revision;
    };
    const authoring=await runAssetAuthoringJourney({call,authorCall,readRevision,workspaceId,ui,stage:report,evidence});
    const {scope,draftIntent,planIntent,draftReference}=authoring;
    report("workspace-isolation");
    assertAssetDenied(await call("aisb_asset_metadata",{...scope,workspaceId:otherWorkspaceId,
      selection:{kind:"draft-inputs",query:{kind:"studio-draft",draftId:draftReference.draftId}}}),["headless.not-found","headless.forbidden"]);
    evidence.other_workspace_draft_not_exposed=true;
    report("unsupported-change");await assertUnsupportedAssetExecutionRejected(planClient,scope,authoring.customRef);
    evidence.unsupported_executable_change_refused=true;
    report("window-consent");const present=desktopAssetToolCaller(presentationClient);
    assert.equal(assetValue(await present("aisb_host_describe")).hostIncarnationId,scope.hostIncarnationId);
    const windows=await observeAssetState(async()=>{
      const value=assetValue(await present("aisb_list_windows",scope));return Array.isArray(value.windows)&&value.windows.length===1?value.windows:undefined;
    });
    const request=assetValue(await present("aisb_request_window",{target:windows[0],requestKey:randomUUID(),taskId:randomUUID()}));
    const target=assetValue({ok:true,value:request.request}).target;
    await focusOriginalWindow(app,page);
    await page.getByRole("dialog",{name:"Automation takeover request",exact:true})
      .getByRole("button",{name:"Accept automation takeover",exact:true}).click();
    const lease=await observeAssetState(async()=>assetValue(await present("aisb_window_status",{target})).lease);
    evidence.separate_window_consent=true;
    report("stale-draft");
    assertAssetDenied(await present("aisb_present_in_window",{target:lease,commandId:randomUUID(),intent:{...draftIntent,
      assetTarget:{...draftIntent.assetTarget,expectedRevision:draftReference.revision+100}}}),["headless.forbidden"]);
    evidence.stale_draft_refused=true;
    for(const [index,intent] of [draftIntent,planIntent].entries()) {
      report(index===0?"exact-draft-display":"exact-validation-display");
      const command={target:lease,commandId:randomUUID(),intent};const queued=assetValue(await present("aisb_present_in_window",command));
      assert.equal(assetValue({ok:true,value:queued.receipt}).commandId,command.commandId);
      const surface=page.locator('[aria-label="Saved view shown by automation"]:not([hidden])');
      const view=index===0?surface:surface.getByRole("region",{name:"Saved System validation",exact:true});await view.waitFor();
      if(index===0) {
        const name=view.getByLabel("Display name",{exact:true});assert.equal(await name.inputValue(),"Synthetic review notice");assert.equal(await name.isDisabled(),true);
      } else {
        await view.getByRole("heading",{name:"Saved System validation: Synthetic source and review notice",exact:true}).waitFor();
        await expect(view).toContainText("Execution readiness has not been checked.");
        await expect(view).toContainText(authoring.systemReference.systemId);
        await expect(view).toContainText(authoring.systemReference.revisionId);
        await expect(view.getByRole("region",{name:"Saved validation results",exact:true})).toBeVisible();
      }
      assert.equal(await view.getByRole("button",{name:index===0?/^(Save|Publish|Install|Run)( |$)/:SYSTEM_MUTATION_BUTTON_NAME}).count(),0);
      await expect.poll(()=>present("aisb_window_context",{target:lease})).toEqual({ok:true,value:{kind:"context",context:{
        view:index===0?"asset":"validation",ready:true,dirtyNavigationBlocked:false,selection:intent}}});
      assert.equal(assetValue(await present("aisb_present_in_window",command)).duplicate,true);
      evidence[index===0?"exact_saved_draft_displayed":"exact_saved_validation_displayed"]=true;
    }
    report("revoke-window");
    const revoke=page.getByRole("button",{name:"Revoke automation takeover",exact:true});await revoke.click();await revoke.waitFor({state:"detached"});
    await observeAssetState(async()=>assetValue(await present("aisb_window_status",{target})).kind==="ended"?true:undefined);
    assertAssetDenied(await present("aisb_present_in_window",{target:lease,commandId:randomUUID(),intent:planIntent}),["headless.forbidden"]);
    assertAssetDenied(await present("aisb_window_context",{target:lease}),["headless.forbidden"]);evidence.revoked_window_refused=true;
    report("revoke-client");const settings=await connectorSettings(app,page);
    const row=settings.getByRole("listitem").filter({hasText:"Read and request plan approval"});await expect(row).toHaveCount(1);
    await row.getByRole("button",{name:/^Remove access for client /}).click();await expect(row).toHaveCount(0);
    assertAssetDenied(await call("aisb_host_describe"),["headless.forbidden","headless.unavailable"]);
    const successor=assetValue(await authorCall("aisb_host_describe"));
    const saved=assetValue(await authorCall("aisb_read_system",{...scope,hostIncarnationId:successor.hostIncarnationId,systemId:authoring.systemReference.systemId}));
    assert.equal(saved.currentRevisionId,authoring.systemReference.revisionId);
    evidence.original_registered_client_withdrawal_refused=true;evidence.other_client_and_saved_system_preserved=true;passed=true;
  } catch(error) {
    passed=false;
    failureCode=error instanceof AssetWorkflowDiagnosticError?error.code:error instanceof assert.AssertionError?"qualification.assertion":"qualification.execution-error";
    if(error instanceof AssetWorkflowDiagnosticError)toolCode=error.toolCode;
  }
  finally {
    let closed=true;for(const client of clients.reverse())try{await client.close();}catch{closed=false;cleanupFailed=true;}
    evidence.sdk_clients_closed=closed;
    if(closeProfile&&closed) {
      try {
        const result=await closeProfile();
        evidence.original_app_closed=result.originalAppClosed;evidence.original_native_exit_confirmed=result.originalNativeExitConfirmed;
        evidence.native_observer_closed=result.nativeObserverClosed;evidence.fresh_profile_removed=result.freshProfileRemoved;
      } catch {cleanupFailed=true;}
    } else if(app) {try{await app.close();}catch{/* Preserve unknown cleanup. */}cleanupFailed=true;}
    const source=process.env.VISUAL_COMPOSER_QUALIFICATION_SOURCE_REVISION;
    assert.match(source??"",/^source\.[a-f0-9]{64}$/);
    passed=passed&&["original_app_closed","original_native_exit_confirmed","native_observer_closed","fresh_profile_removed"]
      .every(key=>evidence[key]===true)&&Object.values(evidence).every(value=>value===true);
    writeFileSync(test.info().outputPath("desktop-asset-workflow-evidence.json"),JSON.stringify({schema_version:"desktop-asset-workflow-v1",
      source_revision:source,status:passed&&!cleanupFailed?"passed":"failed",stage,failure_code:failureCode??null,tool_code:toolCode??null,
      cleanup_failed:cleanupFailed,evidence})+"\n");
  }
  assert.ok(passed&&!cleanupFailed,"The original Desktop Asset workflow did not qualify.");
});
