import test,{type TestContext} from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import {mkdtemp,mkdir,writeFile,readFile,lstat,realpath,rm,rename,link,truncate} from "node:fs/promises";
import {allocateDesktopImageProfile,desktopImageEnvironment,imageDesktopDataRoot,readImageHostDeclaration,prepareImageHostEvidence,DESKTOP_IMAGE_JOURNEY_ARGUMENTS,imageCleanupFailureFacts,imageLifecycleFailureCode,openDesktopImagePlanReview,type DesktopImageReviewPhase} from "../visual-composer/headless-image-host-profile";
import {headlessDesktopMcpFlags} from "../visual-composer/e2e/headless-desktop-fixture";
import type {ElectronApplication,Page} from "playwright";
import type {observeOwnedNativeProcessExit} from "../visual-composer/owned-native-process-exit.mjs";

const runId="desktop-image-profile-unit-20261215",source="source."+"a".repeat(64),declaration={schemaVersion:"headless-image-input-declaration-v1"as const,
  runId:"image-inputs-unit-20261215",acquisitionRun:"a".repeat(32),sourceRevision:source,comfyRelative:"engine/comfyui",comfyCommitSha:"b".repeat(40)};

/** Page peer models the real Settings remount: the client panel is collapsed
 * and its trigger is not mounted. It has no approval/model/native capability. */
function reviewPagePeer(initiallyExpanded=false,fault?:DesktopImageReviewPhase){
  let expanded=initiallyExpanded,visible=false;const actions:string[]=[],phases:DesktopImageReviewPhase[]=[];
  const fingerprint="a".repeat(64),failure={get message(){return assert.fail("Do not inspect UI errors.");}};
  const action=(name:string)=>{if(fault===phases.at(-1))throw failure;actions.push(name);};
  const dialog={async isVisible(){action("visible");return visible;},getByRole(role:string,options:{name:string|RegExp;exact?:boolean}){
    if(role==="button"&&options.name==="Close plan review")return {async click(){action("close");visible=false;}};
    if(role==="button"&&options.name instanceof RegExp){assert.equal(options.name.source,"^Review request "+fingerprint.slice(0,8)+" from Client ");
      return {async click(){assert.ok(visible);action("select");}};}
    assert.equal(role,"list");assert.ok(options.name==="Requested changes"||options.name==="Permissions and limits");assert.equal(options.exact,true);
    return {async waitFor(){assert.ok(visible);action(String(options.name));}};
  }};
  const page={getByRole(role:string,options:{name:string;exact?:boolean}){
    assert.equal(options.exact,true);
    if(role==="dialog"){assert.equal(options.name,"Review plan requests");return dialog;}
    if(role==="button"){assert.equal(options.name,"Local chat clients");return {async getAttribute(name:string){assert.equal(name,"aria-expanded");action("expanded");return String(expanded);},
      async click(){action("toggle");expanded=!expanded;}};}
    assert.equal(role,"region");assert.equal(options.name,"Local chat clients");return {getByRole(childRole:string,child:{name:string;exact:boolean}){
      assert.equal(childRole,"button");assert.equal(child.name,"Review plan requests");assert.equal(child.exact,true);
      return {async click(){assert.ok(expanded,"The original approval trigger is not mounted while clients are collapsed.");action("open");visible=true;}};
    }};
  }}as unknown as Page;
  return {page,fingerprint,actions,phases,failure,async settings(){action("settings");expanded=initiallyExpanded;},phase(value:DesktopImageReviewPhase){phases.push(value);}};
}

test("image review reopens collapsed client settings on every return from Models",async()=>{
  const f=reviewPagePeer();
  await openDesktopImagePlanReview(f.page,f.fingerprint,f.settings,f.phase);
  await openDesktopImagePlanReview(f.page,f.fingerprint,f.settings,f.phase);
  assert.equal(f.actions.filter(x=>x==="toggle").length,2);assert.equal(f.actions.filter(x=>x==="open").length,2);
  assert.equal(f.actions.filter(x=>x==="close").length,1);assert.equal(f.actions.filter(x=>x==="select").length,2);
  assert.deepEqual(f.phases,["close-review","settings","local-clients","open-review","select-request","changes","permissions",
    "close-review","settings","local-clients","open-review","select-request","changes","permissions"]);
});
test("image review preserves an already expanded client panel and never decides permission",async()=>{
  const f=reviewPagePeer(true);await openDesktopImagePlanReview(f.page,f.fingerprint,f.settings,f.phase);
  assert.equal(f.actions.includes("toggle"),false);assert.deepEqual(f.actions,["visible","settings","expanded","open","select","Requested changes","Permissions and limits"]);
});
test("image review reports a finite failed phase without reading errors or continuing",async()=>{
  for(const phase of ["close-review","settings","local-clients","open-review","select-request","changes","permissions"]as const){
    const f=reviewPagePeer(true,phase);let caught:unknown;
    try{await openDesktopImagePlanReview(f.page,f.fingerprint,f.settings,f.phase);}catch(error){caught=error;}
    assert.ok(caught===f.failure,"Preserve the original UI failure without inspecting it.");assert.equal(f.phases.at(-1),phase);assert.equal(f.phases.filter(x=>x===phase).length,1);
  }
  const f=reviewPagePeer();await assert.rejects(openDesktopImagePlanReview(f.page,"foreign",f.settings,f.phase));
  assert.deepEqual(f.actions,[]);assert.deepEqual(f.phases,[]);
});
async function fixture(t:TestContext){
  const parent=path.resolve(".local-codex/t");await mkdir(parent,{recursive:true});const root=await mkdtemp(path.join(parent,"headless-image-profile-")),identity=await lstat(root,{bigint:true});
  t.after(async()=>{const st=await lstat(root,{bigint:true});assert.equal(path.dirname(root),parent);assert.equal(await realpath(root),root);assert(!st.isSymbolicLink());assert.equal(st.dev,identity.dev);assert.equal(st.ino,identity.ino);await rm(root,{recursive:true});});
  const dataRoot=imageDesktopDataRoot(root,runId);await mkdir(path.dirname(dataRoot),{recursive:true});return {root,dataRoot};
}
function nativePeer(dataRoot:string,fault?:string){
  const launcher={pid:1001,exitCode:null as number|null,signalCode:null as string|null},calls:number[]=[],closed:number[]=[];let evaluations=0,appClosed=0;
  const app={process:()=>launcher,async evaluate(){evaluations++;if(evaluations<=2)return {mainPid:fault==="changed-app"&&evaluations===2?9999:1001,parentPid:1000,dataRoot};
    if(fault==="missing-native")throw Error("Synthetic missing owner.");return {mainPid:fault==="changed-app"?9999:1001,parentPid:1000,dataRoot,imagePid:2002};},
    async close(){appClosed++;if(fault==="app-close")throw Error("Synthetic close failure.");launcher.exitCode=fault==="launcher-exit"?1:0;}}as unknown as ElectronApplication;
  const observe=(async(pid:number,{rootPid}:{rootPid:number})=>{
    if(fault==="admission"&&pid===2002)throw Error("Synthetic native denial.");calls.push(pid);
    return {admission:{pid,rootPid:fault==="app-admission"&&pid===1001?9999:rootPid,parentPid:pid===1001?1000:1001,chain:pid===1001?[1001]:[2002,1001]},
      outcome:Promise.resolve().then(()=>{if(fault==="worker-exit"&&pid===2002)throw Error("Synthetic missing exit.");return {phase:"exited",pid,rootPid,exitCode:pid===2002||fault==="app-exit"?1:0,retired:[{pid,exitCode:pid===2002||fault==="app-exit"?1:0}]};}),
      async close(){closed.push(pid);if(fault==="observer-close"&&pid===2002)throw Error("Synthetic observer close failure.");}};
  })as typeof observeOwnedNativeProcessExit;
  return {app,observe,calls,closed,appClosed:()=>appClosed};
}

test("original binding waits for app readiness before reading its path",async t=>{
  const f=await fixture(t),peer=nativePeer(f.dataRoot);let release!:()=>void,ready=false,waits=0,pathReads=0,bound=false,failure:unknown;
  const held=new Promise<void>(resolve=>{release=resolve;});
  Object.defineProperty(peer.app.process(),"pid",{value:process.pid});
  Object.assign(peer.app,{async evaluate(callback:Function){return await callback({app:{
    async whenReady(){waits++;await held;ready=true;},isReady(){return ready;},getPath(name:string){
      pathReads++;assert.equal(name,"userData");assert.equal(ready,true,"Do not read the path before readiness.");return f.dataRoot;}}});}});
  const profile=allocateDesktopImageProfile(f.root,runId,peer.observe),pending=profile.bindOriginalApp(peer.app).then(()=>{bound=true;},error=>{failure=error;});
  try{
    assert.equal(waits,1);assert.equal(pathReads,0);assert.equal(bound,false);assert.deepEqual(peer.calls,[]);
    release();await pending;assert.equal(failure,undefined);assert.equal(bound,true);assert.equal(pathReads,1);assert.equal(peer.appClosed(),0);
    assert((await lstat(f.dataRoot)).isDirectory());
  }finally{release();await pending;}
});

test("held original readiness keeps the existing deadline and late readiness cannot bind",async t=>{
  const f=await fixture(t),peer=nativePeer(f.dataRoot);let release!:()=>void,waits=0,pathReads=0,failed:unknown;
  const held=new Promise<void>(resolve=>{release=resolve;});Object.defineProperty(peer.app.process(),"pid",{value:process.pid});
  Object.assign(peer.app,{async evaluate(callback:Function){return await callback({app:{async whenReady(){waits++;await held;},
    isReady(){return true;},getPath(){pathReads++;return f.dataRoot;}}});}});
  const profile=allocateDesktopImageProfile(f.root,runId,peer.observe);t.mock.timers.enable({apis:["setTimeout"]});
  try{
    const rejected=assert.rejects(profile.bindOriginalApp(peer.app),error=>{failed=error;assert.equal(imageLifecycleFailureCode(error),"qualification.image-bind-read-unsettled");return true;});
    assert.equal(waits,1);assert.equal(pathReads,0);t.mock.timers.tick(60_001);await rejected;
    release();await new Promise<void>(resolve=>setImmediate(resolve));assert.equal(pathReads,1);
    await assert.rejects(profile.closeBoundApp());await assert.rejects(profile.bindOriginalApp(peer.app));
    assert.equal(imageLifecycleFailureCode(failed),"qualification.image-bind-read-unsettled");assert.equal(peer.appClosed(),0);assert.deepEqual(peer.calls,[]);
    assert((await lstat(f.dataRoot)).isDirectory());
  }finally{release();t.mock.timers.reset();}
});

for(const mode of ["entry","rejected","unsupported","value"]as const)test(`binding reports only the finite ${mode} branch`,async t=>{
  const f=await fixture(t),peer=nativePeer(f.dataRoot);let hooks=0;
  Object.assign(peer.app,{evaluate(){if(mode==="entry")throw Error("Synthetic private entry detail.");
    if(mode==="rejected")return Promise.reject(Error("Synthetic private rejected detail."));
    if(mode==="unsupported")return {then(){hooks++;throw Error("Do not call a foreign then.");}};
    return Promise.resolve({mainPid:0,parentPid:1000,dataRoot:f.dataRoot,ready:true});}});
  const profile=allocateDesktopImageProfile(f.root,runId,peer.observe);
  await assert.rejects(profile.bindOriginalApp(peer.app),error=>{assert.equal(imageLifecycleFailureCode(error),`qualification.image-bind-read-${mode}`);return true;});
  await assert.rejects(profile.closeBoundApp());assert.equal(hooks,0);assert.equal(peer.appClosed(),0);assert.deepEqual(peer.calls,[]);
  assert((await lstat(f.dataRoot)).isDirectory());
});

for(const mode of ["root","not-ready","lineage","identity-read"]as const)test(`initial ${mode} refusal is redacted and cannot close an unbound app`,async t=>{
  const f=await fixture(t),peer=nativePeer(f.dataRoot),profile=allocateDesktopImageProfile(f.root,runId,peer.observe);
  Object.assign(peer.app,{async evaluate(){
    if(mode==="identity-read")throw Error("Synthetic private identity detail.");
    return {mainPid:mode==="lineage"?9009:1001,parentPid:mode==="lineage"?9008:1000,
      dataRoot:mode==="root"||mode==="not-ready"?path.join(f.root,"foreign"):f.dataRoot,ready:mode!=="not-ready"};
  }});
  const expected=mode==="root"?"qualification.image-bind-root":mode==="not-ready"?"qualification.image-bind-root-not-ready":
    mode==="lineage"?"qualification.image-bind-lineage":"qualification.image-bind-read-rejected";
  await assert.rejects(profile.bindOriginalApp(peer.app),error=>{assert.equal(imageLifecycleFailureCode(error),expected);return true;});
  await assert.rejects(profile.closeBoundApp(),error=>{assert.equal(imageLifecycleFailureCode(error),"qualification.image-app-unbound");return true;});
  assert.equal(peer.appClosed(),0);assert.deepEqual(peer.calls,[]);assert((await lstat(f.dataRoot)).isDirectory());
  await assert.rejects(profile.bindOriginalApp(peer.app));
});

test("a nonvoid original close cannot qualify native app closure or remove its profile",async t=>{
  const f=await fixture(t),peer=nativePeer(f.dataRoot),originalClose=peer.app.close.bind(peer.app);
  Object.assign(peer.app,{async close(){await originalClose();return "not-void";}});
  const profile=allocateDesktopImageProfile(f.root,runId,peer.observe),close=await profile.bindOriginalApp(peer.app);
  let failed:unknown;await assert.rejects(close(),error=>{failed=error;return true;});
  assert.equal(imageLifecycleFailureCode(failed),"qualification.image-app-close-value");
  assert.equal(imageCleanupFailureFacts(failed)?.original_app_closed,false);assert.equal(imageCleanupFailureFacts(failed)?.fresh_profile_removed,false);
  assert((await lstat(f.dataRoot)).isDirectory());assert.equal(peer.appClosed(),1);
});

test("a held original close has a finite deadline; late fulfillment cannot retire the profile",async t=>{
  const f=await fixture(t),peer=nativePeer(f.dataRoot);let release!:()=>void,entered!:()=>void,calls=0;
  const held=new Promise<void>(resolve=>{release=resolve;}),reached=new Promise<void>(resolve=>{entered=resolve;});
  Object.assign(peer.app,{close(){calls++;entered();return held;}});
  const profile=allocateDesktopImageProfile(f.root,runId,peer.observe);await profile.bindOriginalApp(peer.app);
  t.mock.timers.enable({apis:["setTimeout"]});let failed:unknown;
  try{
    const rejected=assert.rejects(profile.closeBoundApp(),error=>{failed=error;assert.equal(imageLifecycleFailureCode(error),"qualification.image-app-close-unsettled");return true;});
    await reached;t.mock.timers.tick(45_001);await rejected;
    assert.equal(imageCleanupFailureFacts(failed)?.original_app_closed,false);assert.equal(imageCleanupFailureFacts(failed)?.fresh_profile_removed,false);
    release();await Promise.resolve();await Promise.resolve();
    await assert.rejects(profile.closeBoundApp());assert.equal(calls,1);assert((await lstat(f.dataRoot)).isDirectory());
    assert.equal(imageCleanupFailureFacts(failed)?.original_app_closed,false);
  }finally{release();t.mock.timers.reset();}
});

test("a held identity read stays unbound after its deadline and late fulfillment",async t=>{
  const f=await fixture(t),peer=nativePeer(f.dataRoot);let release!:(value:unknown)=>void,entered!:()=>void;
  const held=new Promise(resolve=>{release=resolve;}),reached=new Promise<void>(resolve=>{entered=resolve;});
  Object.assign(peer.app,{evaluate(){entered();return held;}});
  const profile=allocateDesktopImageProfile(f.root,runId,peer.observe);t.mock.timers.enable({apis:["setTimeout"]});
  try{
    const rejected=assert.rejects(profile.bindOriginalApp(peer.app),error=>{assert.equal(imageLifecycleFailureCode(error),"qualification.image-bind-read-unsettled");return true;});
    await reached;t.mock.timers.tick(60_001);await rejected;
    release({mainPid:1001,parentPid:1000,dataRoot:f.dataRoot,ready:true});await Promise.resolve();await Promise.resolve();
    await assert.rejects(profile.closeBoundApp());await assert.rejects(profile.bindOriginalApp(peer.app));
    assert.equal(peer.appClosed(),0);assert.deepEqual(peer.calls,[]);assert((await lstat(f.dataRoot)).isDirectory());
  }finally{release(undefined);t.mock.timers.reset();}
});

test("active close returns and late active identity values cannot run their then hooks",async t=>{
  for(const mode of ["close","identity"]as const)await t.test(mode,async child=>{
    const f=await fixture(child),peer=nativePeer(f.dataRoot);let hooks=0;
    if(mode==="identity"){
      const row={mainPid:1001,parentPid:1000,dataRoot:f.dataRoot},pending=Promise.resolve(row);
      Object.defineProperty(row,"then",{get(){hooks++;throw Error("Do not read active values.");}});
      Object.assign(peer.app,{evaluate(){return pending;}});
      const profile=allocateDesktopImageProfile(f.root,runId,peer.observe);await assert.rejects(profile.bindOriginalApp(peer.app));await assert.rejects(profile.closeBoundApp());
      assert.equal(peer.appClosed(),0);
    }else{
      const pending=Promise.resolve(),originalClose=peer.app.close.bind(peer.app);
      Object.defineProperty(pending,"then",{get(){hooks++;throw Error("Do not read active Promise methods.");}});
      Object.assign(peer.app,{close(){void originalClose();return pending;}});
      const profile=allocateDesktopImageProfile(f.root,runId,peer.observe);await profile.bindOriginalApp(peer.app);await assert.rejects(profile.closeBoundApp());assert.equal(peer.appClosed(),1);
    }
    assert.equal(hooks,0);assert((await lstat(f.dataRoot)).isDirectory());
  });
});

test("lifecycle codes come only from owned errors and captured close ignores later method substitution",async t=>{
  let hooks=0;
  assert.equal(imageLifecycleFailureCode({code:"qualification.image-bind-root"}),undefined);
  assert.equal(imageLifecycleFailureCode(new Proxy({}, {get(){hooks++;throw Error("Do not inspect a foreign error.");}})),undefined);
  const f=await fixture(t),peer=nativePeer(f.dataRoot),profile=allocateDesktopImageProfile(f.root,runId,peer.observe);await profile.bindOriginalApp(peer.app);
  Object.assign(peer.app,{async close(){hooks++;throw Error("Do not call a replacement method.");}});
  assert.equal((await profile.closeBoundApp()).freshProfileRemoved,true);assert.equal(peer.appClosed(),1);assert.equal(hooks,0);
});

test("missing image observation retains the profile and preserves original app-native exit facts",async t=>{
  const f=await fixture(t),peer=nativePeer(f.dataRoot,"missing-native"),profile=allocateDesktopImageProfile(f.root,runId,peer.observe);
  await writeFile(path.join(f.dataRoot,"retained.txt"),"synthetic");const close=await profile.bindOriginalApp(peer.app);
  let failure:unknown;try{await close();assert.fail("Missing image proof must refuse cleanup.");}catch(error){failure=error;}
  assert.deepEqual(peer.calls,[1001]);assert.deepEqual(peer.closed,[1001]);assert.equal(peer.appClosed(),1);
  assert.deepEqual(imageCleanupFailureFacts(failure),{original_app_closed:true,original_image_native_exit_confirmed:false,native_observers_closed:true,fresh_profile_removed:false});
  assert.equal(Object.isFrozen(imageCleanupFailureFacts(failure)),true);
  assert.equal(imageCleanupFailureFacts(new Error("lookalike")),undefined);
  assert.equal(imageCleanupFailureFacts(new Proxy({}, {get(){assert.fail("Do not inspect a foreign error.");}})),undefined);
  assert.equal(await readFile(path.join(f.dataRoot,"retained.txt"),"utf8"),"synthetic");
});

for(const fault of ["app-admission","app-exit","launcher-exit","app-close"])
  test(`failed ${fault} cannot report original app closure or delete the profile`,async t=>{
    const f=await fixture(t),peer=nativePeer(f.dataRoot,fault),profile=allocateDesktopImageProfile(f.root,runId,peer.observe),close=await profile.bindOriginalApp(peer.app);
    let failure:unknown;try{await close();assert.fail("Invalid app shutdown must refuse cleanup.");}catch(error){failure=error;}
    assert.equal(imageCleanupFailureFacts(failure)?.original_app_closed,false);
    assert.equal(imageCleanupFailureFacts(failure)?.fresh_profile_removed,false);
    assert.equal(peer.appClosed(),1);assert((await lstat(f.dataRoot)).isDirectory());assert.deepEqual(peer.closed,peer.calls);
  });

test("a rejected native outcome cannot confirm observer closure when its close returns",async t=>{
  const f=await fixture(t),peer=nativePeer(f.dataRoot,"worker-exit"),profile=allocateDesktopImageProfile(f.root,runId,peer.observe),close=await profile.bindOriginalApp(peer.app);
  let failure:unknown;try{await close();assert.fail("The rejected native outcome must retain the profile.");}catch(error){failure=error;}
  assert.deepEqual(peer.closed,[1001,2002],"Both close methods returned, independently of native outcomes.");
  assert.deepEqual(imageCleanupFailureFacts(failure),{original_app_closed:true,original_image_native_exit_confirmed:false,native_observers_closed:false,fresh_profile_removed:false});
  assert((await lstat(f.dataRoot)).isDirectory());
});
test("original MCP modes stay unchanged; images require explicit plan-review opt-in",()=>{
  for(const [mode,key]of [["author","AUTHORING"],["conversation","CONVERSATION"],["presentation","PRESENTATION"],["plan-review","PLAN_REVIEW"]]as const)
    assert.deepEqual(headlessDesktopMcpFlags(mode),{["AISB_HEADLESS_ENABLE_"+key]:"1"});
  assert.deepEqual(headlessDesktopMcpFlags("plan-review",true),{AISB_HEADLESS_ENABLE_PLAN_REVIEW:"1",AISB_HEADLESS_ENABLE_IMAGE_ACTIONS:"1"});
  for(const mode of ["author","conversation","presentation","unknown"]as const)assert.throws(()=>headlessDesktopMcpFlags(mode as never,true));
  assert.throws(()=>headlessDesktopMcpFlags("plan-review","1"as never));
  assert.ok(DESKTOP_IMAGE_JOURNEY_ARGUMENTS.includes("--workers=1")&&DESKTOP_IMAGE_JOURNEY_ARGUMENTS.includes("--retries=0"));
});
test("image environment strips provider secrets and overrides installer/runtime inputs with the fixed borrowed profile",async t=>{
  const f=await fixture(t),env=desktopImageEnvironment({PATH:"system-path",OPENAI_API_KEY:"synthetic-key",COMFYUI_AUTO_INSTALL:"1",COMFYUI_INSTALL_ROOT:"foreign"},f.root,f.dataRoot,runId,source,declaration);
  assert.equal("OPENAI_API_KEY"in env,false);assert.equal(env.COMFYUI_AUTO_INSTALL,"0");assert.equal(env.COMFYUI_INSTALL_ROOT,path.join(f.root,"engine/comfyui"));
  assert.equal(env.COMFYUI_BASE_URL,"http://127.0.0.1:8188");assert.equal(env.HF_HUB_OFFLINE,"1");assert.equal(env.PIP_NO_INDEX,"1");
  assert.throws(()=>desktopImageEnvironment({},f.root,path.join(f.root,"foreign"),runId,source,declaration));
  assert.throws(()=>desktopImageEnvironment({},f.root,f.dataRoot,runId,source,{...declaration,comfyRelative:"../outside"}));
});
test("fixed declaration reads are bounded, closed and preserve invalid existing bytes",async t=>{
  const f=await fixture(t),directory=path.join(f.root,".local-codex/headless-image-qualification"),file=path.join(directory,"inputs.json");await mkdir(directory,{recursive:true});
  await writeFile(file,JSON.stringify(declaration));assert.deepEqual(await readImageHostDeclaration(f.root),declaration);
  for(const text of [JSON.stringify({...declaration,approved:true}),"{"," ".repeat(8193)]){await writeFile(file,text);await assert.rejects(readImageHostDeclaration(f.root));assert.equal(await readFile(file,"utf8"),text);}
});
test("evidence preserves bounded stage history and refuses an incomplete pass or private extra fields",async t=>{
  const f=await fixture(t),base=path.join(f.root,".local-codex/headless-image-qualification");await mkdir(base,{recursive:true});
  const journal=await prepareImageHostEvidence(f.root,runId);await journal.checkpoint("generation-start");await journal.checkpoint("cleanup");
  const report={schema_version:"desktop-headless-image-workflow-v1",source_revision:source,status:"failed",stage:"generation-start",failure_code:"headless.unavailable",tool_code:null,
    cleanup_failed:false,markers_failed:false,evidence:{sdk_closed:true},qualification_scope:"Original Desktop/MCP image feature only; no quality scoring or parent pass."};
  await journal.finish(report);const directory=path.join(base,"host-runs",runId);assert.equal(JSON.parse(await readFile(path.join(directory,"01-generation-start.json"),"utf8")).stage,"generation-start");
  assert.equal(JSON.parse(await readFile(path.join(directory,"summary.json"),"utf8")).stage,"generation-start");await assert.rejects(journal.finish(report));
  await assert.rejects(prepareImageHostEvidence(f.root,runId));
  for(const [index,extra]of [{status:"passed",stage:"complete",failure_code:null},{prompt:"Synthetic private text"}].entries()){
    const next=await prepareImageHostEvidence(f.root,runId+"-invalid-"+index);await assert.rejects(next.finish({...report,...extra}));
  }
});
test("exclusive allocation rejects retained profiles; closure joins both native owners before bounded fresh cleanup",async t=>{
  const f=await fixture(t),peer=nativePeer(f.dataRoot),profile=allocateDesktopImageProfile(f.root,runId,peer.observe);
  assert.throws(()=>allocateDesktopImageProfile(f.root,runId,peer.observe));await writeFile(path.join(profile.dataRoot,"owned.txt"),"synthetic");
  const close=await profile.bindOriginalApp(peer.app);await assert.rejects(profile.bindOriginalApp(peer.app));const result=await close();
  assert.deepEqual(peer.calls,[1001,2002]);assert.deepEqual(peer.closed,[1001,2002]);assert.equal(peer.appClosed(),1);assert.equal(result.freshProfileRemoved,true);
  await assert.rejects(lstat(f.dataRoot),{code:"ENOENT"});await assert.rejects(close());
});
for(const fault of ["missing-native","changed-app","admission","worker-exit","app-close","observer-close"])
  test(`cleanup preserves the profile after ${fault} and still calls the original app close once`,async t=>{
    const f=await fixture(t),peer=nativePeer(f.dataRoot,fault),profile=allocateDesktopImageProfile(f.root,runId,peer.observe);await writeFile(path.join(f.dataRoot,"retained.txt"),"synthetic");
    const close=await profile.bindOriginalApp(peer.app);await assert.rejects(close());assert.equal(peer.appClosed(),1);
    assert.equal(await readFile(path.join(f.dataRoot,"retained.txt"),"utf8"),"synthetic");assert.deepEqual(peer.closed,peer.calls);
  });
test("changed directory identity cannot authorize removal of a replacement",async t=>{
  const f=await fixture(t),peer=nativePeer(f.dataRoot),profile=allocateDesktopImageProfile(f.root,runId,peer.observe),close=await profile.bindOriginalApp(peer.app);
  const original=f.dataRoot+"-retained";await rename(f.dataRoot,original);await mkdir(f.dataRoot);await writeFile(path.join(f.dataRoot,"replacement.txt"),"preserve");
  await assert.rejects(close());assert.equal(await readFile(path.join(f.dataRoot,"replacement.txt"),"utf8"),"preserve");assert((await lstat(original)).isDirectory());
});
test("multiply linked files and over-limit files keep the complete profile intact",async t=>{
  for(const mode of ["link","file-limit"]as const)await t.test(mode,async child=>{
    const f=await fixture(child),peer=nativePeer(f.dataRoot),profile=allocateDesktopImageProfile(f.root,runId,peer.observe),close=await profile.bindOriginalApp(peer.app);
    const file=path.join(f.dataRoot,"owned.bin");await writeFile(file,"synthetic");
    if(mode==="link")await link(file,path.join(f.root,"other-name.bin"));else await truncate(file,32*1024**2+1);
    await assert.rejects(close());assert((await lstat(file)).isFile());
  });
});
