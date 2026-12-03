// @ts-expect-error jsdom is a runtime test dependency without local declarations.
import {JSDOM} from "jsdom";
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import test from "node:test";
import {act} from "react";
import {createRoot} from "react-dom/client";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {HEADLESS_SYSTEM_RELEASE_SCOPES,HEADLESS_SYSTEM_TEST_PROFILE,parseHeadlessBuildPlanProposal,readDesktopPlanApprovalView,
  type DesktopPlanApprovalDecision,type DesktopPlanApprovalView} from "../../../../contracts/headless";
import {HeadlessPlanApprovalDialog,type HeadlessPlanApprovalClient} from "../HeadlessPlanApprovalDialog";

for(const hasTest of [false,true])
test(`release approval shows exact destination, permissions and ${hasTest?"recorded":"absent"} test limits without granting execution`,async()=>{
  const host=randomUUID() as never,workspaceId=createWorkspaceId("workspace.release-approval-ui"),sha=(c:string)=>`sha256:${c.repeat(64)}`;
  const step={operation:"systems.approve-release",systemId:"system.intake",revisionId:"revision.intake.2",buildId:"build.intake",buildRevision:3,
    lockDigest:sha("a"),releaseId:`system-release:${"b".repeat(64)}`,releaseDigest:sha("b"),artifactSetDigest:sha("c"),preparationDigest:"d".repeat(64),resources:[],
    idempotencyKey:randomUUID(),destination:{kind:"workspace-release",workspaceId},compatibility:{deploymentProfiles:["local-desktop"],hostApiVersion:"1.0.0"},
    requiredScopes:HEADLESS_SYSTEM_RELEASE_SCOPES.filter(s=>s!=="model:read"),summary:{outputCount:2,evidenceCount:1,resourceCount:0,assurance:"repeatable"},
    ...(hasTest?{testTaskId:"7aa18c05-8821-40b0-8136-41ba8c8d2aef"}:{}),recordedTest:hasTest?{taskId:"7aa18c05-8821-40b0-8136-41ba8c8d2aef",
      profileId:HEADLESS_SYSTEM_TEST_PROFILE.id,manifestDigest:sha("e"),evidenceDigest:sha("f"),passed:8,notApplicable:0,integrity:"not-checked"}:null};
  const parsed=parseHeadlessBuildPlanProposal({hostIncarnationId:host,workspaceId,steps:[step]},host,{allowLocalFileSave:false,allowSystemReleases:true});assert.ok(parsed.ok);
  const fingerprint=createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex"),selection={workspaceId,registeredClientId:randomUUID(),fingerprint},expiresAt=Date.now()+60000,
    state:DesktopPlanApprovalView["state"]={fingerprint,revision:1,stepCount:1,approvedSteps:0,expiresAt,status:"pending"},
    view=readDesktopPlanApprovalView({selection,viewId:randomUUID(),preview:parsed.preview,state},selection,{allowLocalFileSave:false,allowSystemReleases:true});assert.ok(view);
  const dom=new JSDOM("<body><div id='app'></div></body>",{pretendToBeVisual:true}),globals={window:dom.window,document:dom.window.document,HTMLElement:dom.window.HTMLElement,IS_REACT_ACT_ENVIRONMENT:true},
    originals=Object.fromEntries(Object.keys(globals).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));Object.assign(globalThis,globals);
  try {
    for(const surface of ["popup","chat"] as const)for(const mode of ["each-change","whole-plan"] as const){
      const decisions:DesktopPlanApprovalDecision[]=[],client:HeadlessPlanApprovalClient={async list(){return [{...selection,expiresAt}];},async open(){return view;},async dismiss(){},
        async decide(decision){decisions.push(decision);return undefined;}};
      const root=createRoot(dom.window.document.getElementById("app")!);
      const click=async(label:string)=>{const button=[...dom.window.document.querySelectorAll<HTMLButtonElement>("button")].find(b=>b.textContent?.trim().startsWith(label));assert.ok(button,label);await act(async()=>button.click());};
      try {
        await act(async()=>root.render(<HeadlessPlanApprovalDialog workspaceId={workspaceId} workspaceName="Release workspace" client={client} surface={surface}/>));
        await click(surface==="popup"?"Review plan requests":"Open plan approval chat");await click("Review request "+fingerprint.slice(0,8));assert.equal(decisions.length,0);
        const permissions=dom.window.document.querySelector('[aria-label="Permissions and limits"]')?.textContent??"",changes=dom.window.document.querySelector('[aria-label="Requested changes"]')?.textContent??"";
        for(const value of ["exact saved build","this workspace","permissions again","does not mean the files have passed","does not deploy, activate or run","call a model","outside service"])assert.ok(permissions.includes(value),value);
        for(const value of ["Publish saved build",step.systemId,step.revisionId,step.buildId,"version 3",workspaceId,"2 build files","1 evidence files",
          "Read this workspace","Publish the saved system release","Read and verify saved build files","Save the release artifact record",step.releaseId,step.releaseDigest,
          step.lockDigest,step.artifactSetDigest,"File integrity and execution readiness have not been checked","no deployment or runtime permission"])assert.ok(changes.includes(value),value);
        assert.ok(changes.includes(hasTest?"8 passed cases":"No reference-data test is attached"));
        if(mode==="whole-plan"){const radio=[...dom.window.document.querySelectorAll<HTMLInputElement>('input[type="radio"]')].find(r=>r.parentElement?.textContent?.includes("Approve all listed changes"));assert.ok(radio);await act(async()=>radio.click());}
        await click(mode==="whole-plan"?"Approve all changes":"Approve change 1");assert.equal(decisions.length,1);
        assert.deepEqual(decisions[0],{selection,viewId:view.viewId,expectedRevision:1,decision:mode==="whole-plan"?{kind:"approve",mode}:{kind:"approve",mode,step:1}});
      }finally{await act(async()=>root.unmount());}
    }
  }finally{dom.window.close();for(const [k,v]of Object.entries(originals)){if(v)Object.defineProperty(globalThis,k,v);else delete(globalThis as Record<string,unknown>)[k];}}
});
