import assert from "node:assert/strict";
import test from "node:test";
import type {Client} from "@modelcontextprotocol/client";
import {DESKTOP_ASSET_WORKFLOW_ARGUMENTS, DESKTOP_ASSET_WORKFLOW_TITLE, DesktopAssetFocusRequiredError,
  desktopAssetToolCaller, requireDesktopAssetFocusConsent} from "../visual-composer/desktop-asset-workflow-profile";

test("the fixed Desktop profile selects exactly one Asset test without retries or broad suites", () => {
  assert.deepEqual(DESKTOP_ASSET_WORKFLOW_ARGUMENTS, ["node_modules/@playwright/test/cli.js", "test",
    "--config=dev-tools/config/playwright.visual-composer.config.ts", "--project=packaged-desktop", "--workers=1",
    "--retries=0", "--forbid-only", `--grep=${DESKTOP_ASSET_WORKFLOW_TITLE}$`, "packaged-desktop-headless-assets.e2e.spec.ts"]);
  assert.ok(Object.isFrozen(DESKTOP_ASSET_WORKFLOW_ARGUMENTS));
  const selection = new RegExp(DESKTOP_ASSET_WORKFLOW_ARGUMENTS.find(value=>value.startsWith("--grep="))!.slice(7));
  assert.ok(selection.test(`[packaged-desktop] › fixture.ts › ${DESKTOP_ASSET_WORKFLOW_TITLE}`));
  assert.equal(selection.test(DESKTOP_ASSET_WORKFLOW_TITLE + " other case"), false);
});
for (const value of [undefined, null, false, 1, [], {}, {AISB_QUALIFICATION_ALLOW_ASSET_FOCUS: true},
  {AISB_QUALIFICATION_ALLOW_ASSET_FOCUS: "true"}, {AISB_QUALIFICATION_ALLOW_ASSET_FOCUS: "01"},
  {AISB_QUALIFICATION_ALLOW_ASSET_FOCUS: "1\n"}, Object.create({AISB_QUALIFICATION_ALLOW_ASSET_FOCUS: "1"})])
  test("native focus requires the exact explicit own setting", () => {
    assert.throws(()=>requireDesktopAssetFocusConsent(value), DesktopAssetFocusRequiredError);
  });
test("focus preference preflight does not invoke accessors or proxies", () => {
  let reads=0;
  const accessor=Object.defineProperty({},"AISB_QUALIFICATION_ALLOW_ASSET_FOCUS",{get(){reads++;return "1";}});
  const proxy=new Proxy({},{getOwnPropertyDescriptor(){reads++;throw new Error("Unexpected getter.");},get(){reads++;return "1";}});
  for(const value of [accessor,proxy])assert.throws(()=>requireDesktopAssetFocusConsent(value),DesktopAssetFocusRequiredError);
  assert.equal(reads,0);requireDesktopAssetFocusConsent({AISB_QUALIFICATION_ALLOW_ASSET_FOCUS:"1"});
});
test("Desktop keeps the original bounded step startup ceiling and short reads with the original receiver", async () => {
  const calls:{name:string;timeout:number|undefined}[]=[];
  const client={marker:true,async callTool(request:{name:string},options:{timeout?:number}) {
    assert.equal(this,client);calls.push({name:request.name,timeout:options.timeout});
    return {content:[{type:"text" as const,text:'{"ok":true,"value":{"effects":"none"}}'}]};
  }} as unknown as Pick<Client,"callTool">;
  const call=desktopAssetToolCaller(client);
  await call("aisb_run_approved_build_step",{});await call("aisb_asset_metadata",{});await call("unknown",{});
  assert.deepEqual(calls,[{name:"aisb_run_approved_build_step",timeout:90000},{name:"aisb_asset_metadata",timeout:8000},{name:"unknown",timeout:8000}]);
});
test("the Desktop timeout adapter preserves strict domain denial instead of converting it into success", async () => {
  const client={async callTool(){return {isError:true,content:[{type:"text" as const,text:'{"ok":false,"code":"headless.forbidden"}'}]};}} as unknown as Pick<Client,"callTool">;
  assert.deepEqual(await desktopAssetToolCaller(client)("aisb_run_approved_build_step",{}),{ok:false,code:"headless.forbidden"});
});
