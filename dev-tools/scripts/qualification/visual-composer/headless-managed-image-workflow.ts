/** Explicit real-host image qualification. Importing this definition runs no app. */
import assert from "node:assert/strict";
import path from "node:path";
import {randomUUID} from "node:crypto";
import {lstatSync,realpathSync,writeFileSync} from "node:fs";
import {lstat,mkdir,realpath,writeFile} from "node:fs/promises";
import {spawnSync} from "node:child_process";
import {Client} from "@modelcontextprotocol/client";
import {StdioClientTransport} from "@modelcontextprotocol/client/stdio";
import {chromium,expect,type Browser,type Response} from "@playwright/test";
import {startManagedReferenceHost} from "./managed-reference-host";
import {captureManagedImageFixture} from "./headless-managed-image-profile";
import {APPROVED_IMAGE_INPUT} from "./headless-image-inputs";
import {requireUnusedImagePort} from "./headless-image-host-profile";
import {runHeadlessImageWorkflow,assertImageHostRefusal,type ImageWorkflowUi} from "./headless-image-workflow-journey";
import {MANAGED_HEADLESS_PLAN_STEP_PATH} from "../../../../modules/contracts/headless";
import {assetValue,assertAssetDenied,callAssetFeatureTool,AssetWorkflowDiagnosticError} from "./headless-asset-workflow-journey";
import {switchFunctionalWorkspace} from "./e2e/functional-host-common";
import {readRenderedImageDimensions} from "./e2e/image-generation-host-journey";
import {readArtifactHostState} from "./e2e/artifact-host-browser-reads";
import {managedImageFailureFacts} from "./managed-image-host-lifecycle";
import {readAssetSystemSourceIdentity,assertAssetSystemSourceIdentity} from "../asset-system-source-identity.mjs";

let stage="not-started",diagnosticId:string|undefined;
function buildBrowser(root:string){
  const candidates=[process.env.npm_execpath,path.join(path.dirname(process.execPath),"node_modules/npm/bin/npm-cli.js"),
    process.env.ProgramFiles?path.join(process.env.ProgramFiles,"nodejs/node_modules/npm/bin/npm-cli.js"):undefined];
  const npm=candidates.find(value=>{if(!value||!path.isAbsolute(value)||path.basename(value)!=="npm-cli.js")return false;
    try{return lstatSync(value).isFile()&&realpathSync(value)===path.resolve(value);}catch{return false;}});
  assert.ok(npm);const built=spawnSync(process.execPath,[npm,"run","build:thin-client"],{cwd:root,env:process.env,windowsHide:true,stdio:"ignore",timeout:180_000});
  assert.ok(!built.error&&built.status===0,"The current browser build did not complete.");
}
async function diagnosticDirectory(root:string){
  const parent=path.join(root,".local-codex/headless-image-qualification/host-runs");
  for(const target of [path.join(root,".local-codex"),path.dirname(parent),parent]){
    try{await mkdir(target);}catch(error){if((error as NodeJS.ErrnoException).code!=="EEXIST")throw error;}
    assert.ok((await lstat(target)).isDirectory());assert.equal(await realpath(target),target);
  }
  diagnosticId="managed-image-"+randomUUID().replaceAll("-","");const directory=path.join(parent,diagnosticId);
  await mkdir(directory,{recursive:false});return directory;
}

/** One actual image; no automatic retry, acquisition or accuracy measurement. */
export async function qualifyManagedImageWorkflow(){
  assert.equal(process.argv.length,3);assert.equal(process.argv[2],"--run-managed");assert.equal(process.platform,"win32");
  const root=path.resolve(__dirname,"../../../..");assert.equal(path.resolve(process.cwd()),root);
  const directory=await diagnosticDirectory(root),owner=await lstat(directory,{bigint:true}),source=await readAssetSystemSourceIdentity(root);
  let markersFailed=false,markerCount=0;
  const checkpoint=(value:string)=>{
    stage=value;if(markersFailed)return;
    try{
      assert.match(value,/^[a-z0-9.-]{1,80}$/);assert.ok(++markerCount<=64);
      const current=lstatSync(directory,{bigint:true});
      assert.ok(current.isDirectory()&&current.dev===owner.dev&&current.ino===owner.ino&&realpathSync(directory)===directory);
      // Only a fixed stage label survives an outer process timeout.
      const file=path.join(directory,`${String(markerCount).padStart(2,"0")}-${value}.json`);
      writeFileSync(file,JSON.stringify({schema_version:"managed-image-checkpoint-v1",stage:value})+"\n",{flag:"wx",flush:true});
    }catch{markersFailed=true;}
  };
  const advance=(value:string)=>{checkpoint(value);assert.ok(!markersFailed,"The Managed image checkpoint could not be saved.");};
  const evidence:Record<string,boolean>={};let passed=false,cleanupFailed=false,failureStage:string|undefined,failureCode:string|undefined;
  let toolCode:number|string|null|undefined,shutdownFacts:ReturnType<typeof managedImageFailureFacts>;
  let browser:Browser|undefined,fixture:Awaited<ReturnType<typeof startManagedReferenceHost>>|undefined;
  let databaseOperator:typeof import("./managed-reference-database.mjs")|undefined,database:{database_reference:string}|undefined;
  const clients:Client[]=[];
  let image:Awaited<ReturnType<typeof runHeadlessImageWorkflow>>|undefined;
  try{
    advance("unused-engine-port");await requireUnusedImagePort();
    advance("browser-build");buildBrowser(root);
    for(const key of ["DOCKER_CONTEXT","DOCKER_TLS_VERIFY","DOCKER_CERT_PATH"])delete process.env[key];
    process.env.DOCKER_HOST="npipe:////./pipe/dockerDesktopLinuxEngine";
    advance("database");databaseOperator=await import("./managed-reference-database.mjs");database=await databaseOperator.acquireDatabase(root);
    advance("host");fixture=await startManagedReferenceHost(database.database_reference,{headlessAgent:true,headlessBrowser:true,
      headlessBrowserPresentation:true,headlessPlanReview:true,headlessMembershipLoss:true,headlessAssetWorkflow:true,headlessImageWorkflow:true});
    assert.equal(fixture.sourceRevision,source);
    const input=captureManagedImageFixture(fixture.imageFixture,path.basename(fixture.runRoot).slice("managed-".length),source);
    const {agent,organizationId}=fixture;assert.ok(agent?.planReview&&agent.setSyntheticMembershipSuspended&&"browserPin"in fixture);
    const origin=new URL(fixture.serverOrigin).origin;assert.equal(fixture.frontendOrigin,origin);
    assert.match(fixture.browserPin,/^[A-Za-z0-9+/]{43}=$/);
    const connect=async(selectedOrganization:string=organizationId)=>{
      const client=new Client({name:"managed-image-workflow-qualification",version:"1.0.0"});clients.push(client);
      await client.connect(new StdioClientTransport({command:process.execPath,args:["--import","tsx",path.join(root,"modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts")],
        env:{AISB_HEADLESS_MODE:"managed",AISB_HEADLESS_MANAGED_ORIGIN:origin,AISB_HEADLESS_MANAGED_CREDENTIAL:agent.planReview!,
          AISB_HEADLESS_MANAGED_ORGANIZATION_ID:selectedOrganization,AISB_HEADLESS_MANAGED_WORKSPACE_ID:input.workspaceId,
          AISB_HEADLESS_ENABLE_PLAN_REVIEW:"1",AISB_HEADLESS_ENABLE_IMAGE_ACTIONS:"1",NODE_EXTRA_CA_CERTS:agent.caFile,
          NODE_OPTIONS:"--preserve-symlinks --preserve-symlinks-main",TSX_DISABLE_CACHE:"1"},stderr:"ignore",maxBufferSize:256*1024}));
      return (name:string,args:Record<string,unknown>={})=>callAssetFeatureTool(client,name,args);
    };
    advance("sdk");const call=await connect();evidence.real_stdio_connected=true;
    advance("tenant-isolation");const foreign=await connect("qualification.foreign");assertAssetDenied(await foreign("aisb_host_describe"),["headless.forbidden","headless.unavailable"]);evidence.foreign_organization_refused=true;
    const other=await fixture.request("/api/workspaces",{token:agent.browser,organizationId,method:"POST",body:{command:{displayName:"Separate image workspace"},selectAfterCreate:false}});
    assert.equal(other.status,201);const described=assetValue(await call("aisb_host_describe"));
    assertAssetDenied(await call("aisb_model_metadata",{hostIncarnationId:described.hostIncarnationId,workspaceId:other.body.value.workspace.workspaceId,
      selection:{kind:"record",modelRecordId:input.modelRecordId}}),["headless.forbidden","headless.not-found"]);evidence.other_workspace_model_refused=true;
    advance("browser");browser=await chromium.launch({channel:"chrome",headless:true,args:[`--ignore-certificate-errors-spki-list=${fixture.browserPin}`]});
    const context=await browser.newContext({viewport:{width:1280,height:900},acceptDownloads:false,serviceWorkers:"block"});
    await context.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
    await context.addInitScript(({origin,token})=>{if(location.origin===origin)localStorage.setItem("ai-system-builder.paired-device-token",token);},{origin,token:agent.browser});
    const page=await context.newPage();page.setDefaultTimeout(10_000);
    const artifactPath="/artifacts";
    const requireArtifactDocument=(response:Response|null)=>{
      assert.ok(response&&response.status()===200);
      const address=new URL(response.url());
      assert.equal(address.origin,origin);assert.equal(address.pathname,artifactPath);
      assert.match(response.headers()["content-type"]??"",/^text\/html(?:;|$)/i);
    };
    // Confirm the real shell route before starting any expensive generation.
    advance("artifact-document");
    requireArtifactDocument(await page.goto(`${origin}${artifactPath}`,{waitUntil:"domcontentloaded",timeout:20_000}));
    evidence.artifact_document_loaded=true;
    await page.getByRole("button",{name:"Artifacts",exact:true}).waitFor({timeout:20_000});
    await switchFunctionalWorkspace(page,input.workspaceId);evidence.real_browser_workspace_committed=true;
    const dialog=page.getByRole("dialog",{name:"Review plan requests",exact:true});
    const close=async()=>{if(await dialog.isVisible())await dialog.getByRole("button",{name:"Close plan review",exact:true}).click();await dialog.waitFor({state:"hidden"});};
    // The next decision may start on Settings. Avoid resetting its view and
    // keep the last fixed substage in the summary if the browser test fails.
    const open=async(fingerprint:string,phase:string)=>{
      assert.match(fingerprint,/^[a-f0-9]{64}$/);
      stage=phase+"-close-review";
      await close();
      stage=phase+"-settings";
      const settings=page.getByRole("heading",{name:"Settings",exact:true});
      if(!await settings.isVisible())await page.locator('button.ui-shell__settings-button[aria-label="Settings"]').click();
      await settings.waitFor();
      stage=phase+"-open-review";
      await page.getByRole("button",{name:"Review plan requests",exact:true}).click();
      stage=phase+"-select-request";
      await dialog.getByRole("button",{name:new RegExp("^Review request "+fingerprint.slice(0,8)+" from Client ")}).click();
      stage=phase+"-details";
      await dialog.getByRole("list",{name:"Requested changes",exact:true}).waitFor();
      await dialog.getByRole("list",{name:"Permissions and limits",exact:true}).waitFor();
    };
    const ui:ImageWorkflowUi={
      async refuseStep(request){const reply=await fixture!.request(MANAGED_HEADLESS_PLAN_STEP_PATH,{token:agent.planReview!,organizationId,method:"POST",body:request});
        assertImageHostRefusal({status:reply.status,body:reply.body});},
      async approve(fingerprint,mode){
        const phase=stage;
        await open(fingerprint,phase);
        stage=phase+"-mode";
        await dialog.getByRole("radio",{name:mode==="whole-plan"?"Approve all listed changes":"Approve each change separately",exact:true}).check();
        stage=phase+"-submit-decision";
        await dialog.getByRole("button",{name:mode==="whole-plan"?"Approve all changes":"Approve change 1",exact:true}).click();
        stage=phase+"-confirm-saved-decision";
      },
      async withdraw(fingerprint){
        await open(fingerprint,"withdrawal");
        stage="withdrawal-submit-decision";
        await dialog.getByRole("button",{name:"Withdraw approval",exact:true}).click();
      },close,
      async withdrawReadAccess(){await close();await agent.setSyntheticMembershipSuspended!(true);evidence.current_membership_withdrawn=true;},
      async showModel(id){
        await page.getByRole("button",{name:"Models",exact:true}).click();
        const inventory=page.locator("section").filter({has:page.getByRole("heading",{name:"Server model inventory",exact:true})}).last();
        const card=inventory.locator("li").filter({has:page.getByText("Image qualification checkpoint",{exact:true})});
        await expect(card).toHaveCount(1);await card.getByRole("button",{name:"Details",exact:true}).click();
        const details=page.getByRole("dialog",{name:"Model details",exact:true});await expect(details).toBeVisible();
        const fact=(label:string)=>details.locator("dl > div").filter({has:page.getByText(label,{exact:true})}).locator("dd");
        await expect(fact("Record ID")).toHaveText(id);await expect(fact("File format")).toHaveText("safetensors");
        await details.getByRole("button",{name:"Close model details",exact:true}).click();
      },
      async showImported(reference,images){
        advance("saved-image-reference");
        assert.equal(reference.workspaceId,input.workspaceId);assert.equal(reference.images.length,1);assert.equal(images.length,1);
        const inspect=async(reloaded:boolean)=>{const phase=reloaded?"saved-image-reloaded":"saved-image-initial";
          advance(phase+"-navigation");await page.getByRole("button",{name:"Artifacts",exact:true}).click();await page.getByRole("tab",{name:"Artifact Browser",exact:true}).click();
          // Keep these quick UI checks in the final failure phase without
          // spending checkpoint slots on every substep of both reloads.
          stage=phase+"-list";
          const items=await readArtifactHostState(page,{host:"thin-chrome",workspaceId:input.workspaceId,key:"",mode:"list"});
          assert.ok(Array.isArray(items));assert.equal(items.length,1);const item=items[0];assert.equal(item.originalName,"Saved qualification image-1.png");
          stage=phase+"-selection";
          const detail=page.locator("section").filter({has:page.getByRole("heading",{name:"Artifact Browser",exact:true})}).last();
          await detail.getByRole("button",{name:item.originalName,exact:true}).click();
          await expect(detail.locator("dt").filter({hasText:/^Selected key/}).locator("xpath=following-sibling::dd[1]")).toHaveText(item.storageKey);
          advance(phase+"-bytes");
          const stored=await readArtifactHostState(page,{host:"thin-chrome",workspaceId:input.workspaceId,key:item.storageKey,mode:"image-inspect"});
          assert.deepEqual(stored,{requestedWorkspaceId:input.workspaceId,storageKey:item.storageKey,originalName:item.originalName,sourceKind:"generated",sizeBytes:images[0].byteLength,
            sha256:images[0].sha256,contentAvailable:true,hasImportedBacking:false,hasPublishedBacking:false,width:images[0].width,height:images[0].height});
          if(!reloaded)evidence.initial_saved_bytes_confirmed=true;
          advance(phase+"-preview");const preview=detail.getByRole("region",{name:"Artifact preview",exact:true}).getByRole("img");await expect(preview).toBeVisible();
          await expect.poll(async()=>{try{return await preview.evaluate(readRenderedImageDimensions);}catch{return null;}},{timeout:120_000}).toEqual({width:images[0].width,height:images[0].height});
          if(!reloaded)evidence.initial_saved_preview_confirmed=true;};
        await inspect(false);advance("saved-image-reload-document");
        requireArtifactDocument(await page.reload());evidence.reloaded_artifact_document_confirmed=true;
        advance("saved-image-reload-workspace");
        await expect(page.getByLabel("Select current workspace",{exact:true})).toHaveValue(input.workspaceId,{timeout:60_000});
        await inspect(true);evidence.saved_image_survives_reload=true;
      },
    };
    image=await runHeadlessImageWorkflow({call,ui,inputs:{workspaceId:input.workspaceId,modelRecordId:input.modelRecordId,fileName:APPROVED_IMAGE_INPUT.fileName,
      byteLength:APPROVED_IMAGE_INPUT.byteLength,sha256:APPROVED_IMAGE_INPUT.sha256},stage:advance});Object.assign(evidence,image.evidence);passed=true;
  }catch(error){failureStage=stage;failureCode=error instanceof AssetWorkflowDiagnosticError?error.code:"qualification.managed-image-workflow";
    toolCode=error instanceof AssetWorkflowDiagnosticError?error.toolCode:undefined;
  }finally{
    checkpoint("cleanup-browser");
    try{await browser?.close();evidence.browser_closed=!!browser;}catch{cleanupFailed=true;}
    checkpoint("cleanup-sdk");
    let sdkClosed=clients.length>0;for(const client of clients.reverse())try{await client.close();}catch{sdkClosed=false;cleanupFailed=true;}evidence.sdk_closed=sdkClosed;
    checkpoint("cleanup-server");
    try{await fixture?.stop();evidence.original_server_closed=!!fixture;
      if(fixture){assert.equal(fixture.report.status,"completed");assert.equal(fixture.report.checks.image_original_worker_native_exit,true);assert.equal(fixture.report.checks.image_native_observers_closed,true);
        evidence.original_image_native_exit_confirmed=true;evidence.native_observers_closed=true;}}
    catch(error){cleanupFailed=true;shutdownFacts=managedImageFailureFacts(error);}
    checkpoint("cleanup-database");
    try{if(database){assert.ok(databaseOperator);databaseOperator.stopDatabase(root,database.database_reference);evidence.fresh_database_stopped=true;}}catch{cleanupFailed=true;}
    checkpoint("cleanup-source");
    try{await assertAssetSystemSourceIdentity(root,source);evidence.source_stable=true;}catch{cleanupFailed=true;}
    const hostEvidence=fixture?{...fixture.report,checks:{...fixture.report.checks}}:undefined;
    const imageFacts=image?{taskId:image.taskId,reviewDigest:image.reference.reviewDigest,sha256:image.images[0].sha256,byteLength:image.images[0].byteLength,
      width:image.images[0].width,height:image.images[0].height,assetId:image.reference.images[0].assetId,artifactId:image.reference.images[0].artifactId}:undefined;
    checkpoint("cleanup-profile");
    try{if(fixture&&passed&&!cleanupFailed&&!markersFailed){
      assert.ok(fixture.retireImageProfile);
      const retired=await fixture.retireImageProfile(async()=>{
        const record=JSON.stringify({schema_version:"managed-image-host-pre-retirement-v1",source_revision:source,
          status:"profile-retirement-pending",host:hostEvidence,evidence:{...evidence},...(imageFacts?{image:imageFacts}:{})},null,2)+"\n";
        assert.ok(Buffer.byteLength(record,"utf8")<=128*1024);
        // Preserve the durable original host facts before removing their source.
        await writeFile(path.join(directory,"host-evidence.json"),record,{flag:"wx",flush:true});
      });
      assert.equal(retired.fresh_profile_removed,true);evidence.fresh_profile_removed=true;
    }}
    catch(error){cleanupFailed=true;shutdownFacts=managedImageFailureFacts(error);}
    const qualified=passed&&!cleanupFailed&&!markersFailed;
    const summary={schema_version:"managed-headless-image-workflow-v1",source_revision:source,status:qualified?"passed":"failed",stage:qualified?"complete":failureStage??stage,
      failure_code:failureCode??(markersFailed?"qualification.managed-image-checkpoint":null),tool_code:toolCode??null,cleanup_failed:cleanupFailed,markers_failed:markersFailed,evidence,shutdown_facts:shutdownFacts??null,host:hostEvidence??null,
      ...(imageFacts?{image:imageFacts}:{}),
      registered_client_withdrawal:"separate-original-managed-asset-journey",qualification_scope:"Original Managed/PostgreSQL/browser/MCP image feature only; no accuracy, aesthetics or parent pass."};
    await writeFile(path.join(directory,"summary.json"),JSON.stringify(summary,null,2)+"\n",{flag:"wx"});
  }
  assert.ok(passed&&!cleanupFailed&&!markersFailed&&Object.values(evidence).every(value=>value===true),"The Managed image feature remains unqualified; inspect its bounded summary.");
  process.stdout.write('{"status":"passed","feature":"managed-image-workflow"}\n');
}
if(require.main===module)void qualifyManagedImageWorkflow().catch(()=>{process.stderr.write(JSON.stringify({status:"failed",code:"qualification.managed-image-workflow",stage,diagnosticId})+"\n");process.exitCode=1;});
