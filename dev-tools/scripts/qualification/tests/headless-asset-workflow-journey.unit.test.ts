import assert from "node:assert/strict";
import test, {type TestContext} from "node:test";
import {Client} from "@modelcontextprotocol/client";
import {InMemoryTransport, McpServer} from "@modelcontextprotocol/server";
import {z} from "zod/v4";
import {createWorkspaceId} from "../../../../modules/contracts/workspace";
import {HEADLESS_PLAN_STEP_CLIENT_TIMEOUT_MS, isHeadlessHostIncarnationId} from "../../../../modules/contracts/headless";
import {randomUUID} from "node:crypto";
import {SystemBuilderReferenceTemplateRegistry} from "../../../../modules/application/services/system-builder/system-builder-reference-template-registry.service";
import {materializeReferenceSystemTemplateStructure} from "../../../../modules/application/services/system-builder/materialize-reference-system-template-structure.service";
import {AssetWorkflowDiagnosticError, assetObject, assetValue, assertAssetDenied, callAssetFeatureTool, observeAssetState,
  assetApprovalUi, exactAssetDefinitionReference, systemAssetCandidate, systemAssetPlacementCandidate, previewAssetPlacement, assertUnsupportedAssetExecutionRejected, saveApprovedAssetStep, type AssetToolCall} from "../visual-composer/headless-asset-workflow-journey";

async function pair(t: TestContext, handler: () => Promise<{content: {type: "text"; text: string}[]; isError?: boolean}>) {
  const server = new McpServer({name: "in-memory-asset-oracle", version: "1"});
  server.registerTool("fixture", {inputSchema: z.strictObject({})}, handler);
  const client = new Client({name: "in-memory-asset-oracle", version: "1"});
  t.after(async () => {try {await client.close();} finally {await server.close();}});
  const [left, right] = InMemoryTransport.createLinkedPair(); await server.connect(right); await client.connect(left);
  return client;
}

test("an unsupported executable action is rejected by the real SDK schema before its handler",async t=>{
  const server=new McpServer({name:"asset-schema-denial",version:"1"});let handled=0;
  server.registerTool("aisb_asset_metadata",{inputSchema:z.strictObject({hostIncarnationId:z.string(),workspaceId:z.string(),
    selection:z.strictObject({kind:z.literal("prepare-draft-change"),idempotencyKey:z.string(),
      change:z.strictObject({kind:z.literal("create-studio"),definitionRef:z.unknown()})})})},async()=>{handled++;return {content:[{type:"text",text:'{"ok":true}'}]};});
  const client=new Client({name:"asset-schema-denial",version:"1"});
  t.after(async()=>{try{await client.close();}finally{await server.close();}});
  const [left,right]=InMemoryTransport.createLinkedPair();await server.connect(right);await client.connect(left);
  await assertUnsupportedAssetExecutionRejected(client,{hostIncarnationId:randomUUID() as never,workspaceId:createWorkspaceId(randomUUID())},
    {kind:"asset-definition-version",id:"synthetic.notice" as never,version:"1.0.0"});
  assert.equal(handled,0);
});
for(const failure of ["timeout","closed","arbitrary-error","success","multiple-contents","oversized"])test(`the schema-denial oracle rejects ${failure}`,async()=>{
  const client={async callTool(){
    if(failure==="timeout"||failure==="closed")throw Object.assign(new Error("Synthetic private body"),{code:failure==="timeout"?"REQUEST_TIMEOUT":"CONNECTION_CLOSED"});
    return {isError:failure!=="success",content:Array.from({length:failure==="multiple-contents"?2:1},()=>({type:"text" as const,
      text:failure==="oversized"?"x".repeat(65537):"Unexpected private response"}))};
  }} as unknown as Pick<Client,"callTool">;
  await assert.rejects(assertUnsupportedAssetExecutionRejected(client,{hostIncarnationId:randomUUID() as never,workspaceId:createWorkspaceId(randomUUID())},
    {kind:"asset-definition-version",id:"synthetic.notice" as never,version:"1.0.0"}));
});

test("a saved System reference becomes an exact selector without forwarding its label or private metadata", () => {
  const reference={kind:"asset-definition" as const,id:"synthetic.page" as never,version:"3.0.0" as never,
    label:"Synthetic page",metadata:{privateNote:"Synthetic data that must stay out of selectors"}};
  assert.deepEqual(exactAssetDefinitionReference(reference),{kind:"asset-definition-version",id:reference.id,version:reference.version});
  assert.throws(()=>exactAssetDefinitionReference({...reference,kind:"asset-instance"}));
  assert.throws(()=>exactAssetDefinitionReference({...reference,version:undefined}));
});

for (const code of [-32602,-32001,"REQUEST_TIMEOUT","INVALID_RESULT"]) test(`SDK failure ${code} retains only its bounded code`,async () => {
  const client={async callTool(){throw Object.assign(new Error("Synthetic private error body"),{code,data:{private:"Synthetic credential-shaped data"}});}} as unknown as Pick<Client,"callTool">;
  await assert.rejects(callAssetFeatureTool(client,"fixture"),error=> {
    assert.ok(error instanceof AssetWorkflowDiagnosticError);assert.equal(error.code,"qualification.tool-failure");assert.equal(error.toolCode,code);
    assert.ok(!JSON.stringify(error).includes("Synthetic"));return true;
  });
});

test("composition planning retains the actual System root, layout, existing components, placements and binding endpoints", () => {
  const definition={kind:"asset-definition",id:"synthetic.page",version:"3.0.0",label:"Synthetic private label"};
  const base={structure:{profile:"interactive",layoutPresetRef:definition},composition:{rootInstanceRefs:[{id:"system-root"}]},
    instances:[{instanceId:"system-root",definitionRef:{...definition,id:"synthetic.system"},selectedConfiguration:{name:"Synthetic system"}},
      {instanceId:"page",definitionRef:definition,selectedConfiguration:{title:"Synthetic page"}}],
    placements:[{parentInstanceRef:{id:"system-root"},childInstanceRef:{id:"page"},slotId:"pages",order:2}],
    bindings:[{bindingId:"binding.source",bindingKind:"event",sourceRef:{id:"system-root"},targetRef:{id:"page"},
      sourcePortRef:{id:"source"},targetPortRef:{id:"target"}}]} as unknown as Parameters<typeof systemAssetCandidate>[0];
  const candidate=systemAssetCandidate(base);
  assert.deepEqual(candidate.roots,["system-root"]);assert.equal(candidate.nodes.length,2);
  assert.deepEqual(candidate.nodes[1]?.configuration,{title:"Synthetic page"});assert.equal(candidate.layoutPresetRef?.id,definition.id);
  assert.deepEqual(candidate.placements,[{parentNodeId:"system-root",childNodeId:"page",slotId:"pages",order:2}]);
  assert.deepEqual(candidate.bindings,[{bindingId:"binding.source",bindingKind:"event",sourceNodeId:"system-root",targetNodeId:"page",sourcePortId:"source",targetPortId:"target"}]);
  assert.ok(!JSON.stringify(candidate).includes("Synthetic private label"));
});

test("a full secured-review System keeps its real wrapper for bounded placement planning and its full graph for semantic Save", async () => {
  const input={systemId:`system.${randomUUID()}`,name:"Synthetic review",actorId:"synthetic-actor",timestamp:"2026-12-02T08:00:00.000Z"};
  const materialized=new SystemBuilderReferenceTemplateRegistry().materialize("reference.secured-data-review@1.0.0",input)!;
  const base=materializeReferenceSystemTemplateStructure({...input,materialized}) as Parameters<typeof systemAssetCandidate>[0];
  const complete=systemAssetCandidate(base), parentId=`${input.systemId}.page`;
  const candidate=systemAssetPlacementCandidate(base,parentId);
  assert.ok(complete.nodes.length>30 && complete.bindings.length>20);
  assert.equal(candidate.nodes.length,4);assert.equal(candidate.placements.length,3);
  assert.equal(candidate.nodes.find(node=>node.nodeId===candidate.roots[0])?.definitionRef.id,"builtin.system.system");
  assert.ok(candidate.nodes.some(node=>node.definitionRef.id==="builtin.layout.application.minimal"));
  assert.ok(candidate.nodes.some(node=>node.definitionRef.id==="builtin.layout.page.single"));
  assert.ok(candidate.nodes.some(node=>node.nodeId===parentId));
  const scope={hostIncarnationId:randomUUID() as never,workspaceId:createWorkspaceId(randomUUID())};
  const added={...candidate,nodes:[...candidate.nodes,{nodeId:"notice",definitionRef:{kind:"asset-definition-version" as const,id:"synthetic.notice" as never,version:"1.0.0"},configuration:{text:"Review before accepting."}}],
    placements:[...candidate.placements,{parentNodeId:parentId,childNodeId:"notice",slotId:"content",order:0}]};
  let calls=0;
  const call:AssetToolCall=async(name,args)=>{calls++;assert.equal(name,"aisb_asset_metadata");assert.equal((args?.selection as {kind:string}).kind,"composition-preview");return {ok:true};};
  assert.deepEqual(await previewAssetPlacement(call,scope,added),{ok:true});assert.equal(calls,1);
  // Preserve the large original System. It is not a legal metadata-tool body.
  await assert.rejects(previewAssetPlacement(call,scope,complete));assert.equal(calls,1);
  assert.equal(base.instances.length,complete.nodes.length);assert.equal(base.bindings.length,complete.bindings.length);
  for(const changed of [
    {...base,placements:base.placements!.filter(edge=>String(edge.childInstanceRef.id)!==parentId)},
    {...base,placements:[...base.placements!,base.placements!.find(edge=>String(edge.childInstanceRef.id)===parentId)!]},
    {...base,placements:base.placements!.map(edge=>String(edge.childInstanceRef.id)===parentId?{...edge,parentInstanceRef:{kind:"asset-instance" as const,id:parentId as never}}:edge)},
  ]) assert.throws(()=>systemAssetPlacementCandidate(changed,parentId));
});
test("the Asset helper uses the official SDK and preserves a bounded response", async t => {
  const client = await pair(t, async () => ({content: [{type: "text", text: '{"ok":true,"value":{"effects":"none"}}'}]}));
  assert.deepEqual(assetValue(await callAssetFeatureTool(client, "fixture")), {effects: "none"});
});

test("feature callers keep fixed metadata envelopes and derive the approved-step wait from its existing contract", async () => {
  const observed: unknown[] = [];
  const client: Pick<Client, "callTool"> = {async callTool(_input, options) {
    observed.push(options?.timeout);
    return {content: [{type: "text", text: '{"ok":true,"value":{"effects":"none"}}'}]};
  }};
  assert.deepEqual(assetValue(await callAssetFeatureTool(client, "fixture")), {effects: "none"});
  assert.deepEqual(assetValue(await callAssetFeatureTool(client, "fixture", {}, 14_000)), {effects: "none"});
  assert.deepEqual(assetValue(await callAssetFeatureTool(client, "aisb_run_approved_build_step")), {effects: "none"});
  assert.deepEqual(observed, [8_000, 14_000, HEADLESS_PLAN_STEP_CLIENT_TIMEOUT_MS]);
  await assert.rejects(callAssetFeatureTool(client, "fixture", {}, 90_000 as never));
  assert.equal(observed.length, 3, "An arbitrary deadline must fail before SDK dispatch.");
});
test("an official MCP domain denial keeps its error flag and finite result", async t => {
  const client = await pair(t, async () => ({isError: true,
    content: [{type: "text", text: '{"ok":false,"code":"headless.forbidden"}'}]}));
  assert.deepEqual(await callAssetFeatureTool(client, "fixture"), {ok: false, code: "headless.forbidden"});
});
for (const code of ["headless.unsupported-version", "headless.unsupported-operation", "headless.result-too-large", "headless.source-not-ready"])
  test(`original read denial ${code} keeps its finite diagnostic`, async t => {
    const client = await pair(t, async () => ({isError: true, content: [{type: "text", text: JSON.stringify({ok: false, code})}]}));
    const result = await callAssetFeatureTool(client, "fixture");
    assert.deepEqual(result, {ok: false, code});
    assert.throws(() => assetValue(result), error => error instanceof AssetWorkflowDiagnosticError && error.code === code);
  });
for (const [name, reply] of [
  ["multiple contents", {content: [{type: "text", text: "{}"}, {type: "text", text: "{}"}]}],
  ["oversized contents", {content: [{type: "text", text: " ".repeat(64 * 1024 + 1)}]}],
  ["malformed JSON", {content: [{type: "text", text: "{"}]}],
  ["array result", {content: [{type: "text", text: "[]"}]}],
  ["tool failure", {content: [{type: "text", text: "{}"}], isError: true}],
  ["contradictory error flag", {content: [{type: "text", text: '{"ok":true,"value":{}}'}], isError: true}],
  ["extra private error fields", {content: [{type: "text", text: '{"ok":false,"code":"headless.forbidden","private":"private-body"}'}], isError: true}],
  ["unknown private error code", {content: [{type: "text", text: '{"ok":false,"code":"headless.private-body"}'}], isError: true}],
] as const) test(`Asset evidence rejects ${name}`, async t => {
  const client = await pair(t, async () => ({content: reply.content.map(part => ({...part})),
    ...("isError" in reply ? {isError: reply.isError} : {})}));
  await assert.rejects(callAssetFeatureTool(client, "fixture"));
});
test("denial evidence must contain only the expected finite failure", () => {
  assertAssetDenied({ok: false, code: "headless.forbidden"}, ["headless.forbidden"]);
  for (const result of [{ok: true, code: "headless.forbidden"}, {ok: false, code: "headless.not-found"},
    {ok: false, code: "headless.forbidden", private: "not-evidence"}])
    assert.throws(() => assertAssetDenied(result, ["headless.forbidden"]));
  for (const raw of [undefined, null, [], "text"]) assert.throws(() => assetObject(raw));
  assert.throws(() => assetValue({ok: false, code: "headless.forbidden"}));
});
test("a false observation is a result, rather than an unbounded retry", async () => {
  let calls = 0; assert.equal(await observeAssetState(async () => {calls++; return false;}), false); assert.equal(calls, 1);
});
test("failure diagnostics retain only finite public codes and exclude private reply fields", () => {
  assert.throws(() => assetValue({ok: false, code: "headless.forbidden", private: "private-body"}), error =>
    error instanceof AssetWorkflowDiagnosticError && error.code === "headless.forbidden" && !error.message.includes("private-body"));
  assert.throws(() => assetValue({ok: false, code: "headless.private-body"}), error =>
    error instanceof AssetWorkflowDiagnosticError && error.code === "unexpected-reply" && !JSON.stringify(error).includes("private-body"));
});

function oracle(failure?: "preapproval" | "unconfirmed" | "replay" | "revoked" | "system" | "strict-denial") {
  const hostIncarnationId = "00000000-0000-4000-8000-000000000001";
  assert.ok(isHeadlessHostIncarnationId(hostIncarnationId));
  const scope = {hostIncarnationId, workspaceId: createWorkspaceId("workspace.synthetic")};
  const fingerprint = "a".repeat(64), calls: string[] = [];
  let approved = false, revoked = false, effects = 0;
  const state = () => ({ok: true, value: {fingerprint, revision: revoked ? 3 : approved ? 2 : 1,
    stepCount: 1, expiresAt: Date.now() + 60_000, status: revoked ? "revoked" : approved ? "approved" : "pending",
    approvedSteps: approved ? 1 : 0, ...(approved ? {mode: "whole-plan"} : {})}});
  const reference = failure === "system" ? {systemId: "system.synthetic", recordRevision: 1, revisionId: "system.synthetic.r1"}
    : {workspaceId: scope.workspaceId, planId: "plan.synthetic", updatedAt: "2026-12-02T00:00:00.000Z",
    planStatus: "draft", executionReadiness: "not-checked"};
  const call: AssetToolCall = async (name, input) => {
    calls.push(name);
    if (name === "aisb_preview_build_plan") return {ok: true, value: {fingerprint}};
    if (name === "aisb_request_build_plan_approval" || name === "aisb_build_plan_approval_status") return state();
    assert.equal(name, "aisb_run_approved_build_step");
    assert.equal(input?.fingerprint, fingerprint); assert.equal(input?.step, 1);
    if (!approved && failure === "preapproval") return {ok: true, value: {}};
    if (!approved || (revoked && failure !== "revoked") || failure === "unconfirmed")
      return {ok: false, code: failure === "strict-denial" ? "headless.forbidden" : "headless.operation-unconfirmed"};
    const kind = effects++ === 0 || failure === "replay" ? "committed" : "replayed";
    return {ok: true, value: {kind, ...(failure === "system" ? {} : {operation: "assets.change-plan"}), reference,
      fingerprint, approvalRevision: 2, step: 1, expiresAt: Date.now() + 60_000}};
  };
  const ui = {async approve(value: string) {assert.equal(value, fingerprint); approved = true; calls.push("popup-approve");},
    async withdraw() {revoked = true; calls.push("popup-withdraw");}, async close() {calls.push("popup-close");}};
  return {call, scope, ui, calls};
}
test("one Asset effect has independent approval, exact replay and withdrawal denial", async () => {
  const f = oracle(); const result = await saveApprovedAssetStep(f.call, f.scope, {operation: "assets.change-plan"}, f.ui);
  assert.equal(result.kind, "committed");
  assert.ok(f.calls.indexOf("popup-approve") > f.calls.indexOf("aisb_run_approved_build_step"));
  assert.ok(f.calls.indexOf("popup-withdraw") > f.calls.indexOf("popup-approve"));
  assert.equal(f.calls.at(-1), "popup-close");
});
test("the same approval helper preserves original saved-System result contracts", async () => {
  const f = oracle("system");
  const result = await saveApprovedAssetStep(f.call, f.scope, {operation: "systems.create"}, f.ui);
  assert.ok(!("operation" in result)); assert.equal(result.reference.systemId, "system.synthetic");
  assert.equal(f.calls.at(-1), "popup-close");
});

for (const mode of ["already-closed","visible","concurrently-closed","close-fails"] as const) test(`approval cleanup ${mode} requires the actual hidden end state`, async () => {
  let visible=mode!=="already-closed",clicks=0,waited=false;
  const dialog={async isVisible(){return visible;},getByRole(role:string,options:{name:string;exact:boolean}) {
    assert.equal(role,"button");assert.deepEqual(options,{name:"Close plan review",exact:true});
    return {async click(options:{timeout:number}) {
      assert.equal(options.timeout,1000);clicks++;
      if (mode==="close-fails") throw new Error("Synthetic close failure.");
      visible=false;
      if (mode==="concurrently-closed") throw new Error("Synthetic removed control.");
    }};
  },async waitFor(options:{state:string}){assert.equal(options.state,"hidden");assert.equal(visible,false);waited=true;}};
  const page={getByRole(role:string){assert.equal(role,"dialog");return dialog;}} as unknown as Parameters<typeof assetApprovalUi>[0];
  const ui=assetApprovalUi(page);
  if (mode==="close-fails") {await assert.rejects(ui.close(),/Synthetic close failure/);assert.equal(waited,false);}
  else {await ui.close();assert.equal(waited,true);assert.equal(visible,false);}
  assert.equal(clicks,mode==="already-closed"?0:1);
});

test("a real popup cleanup failure is attributed after strict approval/replay/withdrawal checks and never retries a write",async () => {
  const f=oracle("system"),phases:string[]=[];
  f.ui.close=async () => {throw new Error("Synthetic close failure.");};
  await assert.rejects(saveApprovedAssetStep(f.call,f.scope,{operation:"systems.create"},f.ui,phase=>phases.push(phase)),/Synthetic close failure/);
  assert.equal(phases.at(-1),"close");assert.equal(f.calls.filter(name=>name==="aisb_run_approved_build_step").length,4);
});
test("original strict prepare denial stays distinct from an unconfirmed mutation", async () => {
  const f = oracle("strict-denial"), phases: string[] = [];
  const result = await saveApprovedAssetStep(f.call, f.scope, {operation: "assets.change-plan"}, f.ui, phase => phases.push(phase));
  assert.equal(result.kind, "committed");
  assert.deepEqual(phases, ["preview", "submit", "preapproval-denial", "popup", "status", "save", "replay", "withdraw", "withdrawn-denial", "close"]);
});
test("approval and withdrawal wait for original UI decisions without repeating writes", async () => {
  const f = oracle("strict-denial"); let reads = 0;
  let approved: Record<string, unknown> | undefined;
  const delayed: AssetToolCall = async (name, input) => {
    const result = await f.call(name, input);
    if (name !== "aisb_build_plan_approval_status") return result;
    reads++;
    if (reads === 1) return {ok: true, value: {fingerprint: "a".repeat(64), revision: 1, stepCount: 1,
      expiresAt: Date.now() + 60_000, status: "pending", approvedSteps: 0}};
    if (reads === 2) approved = result;
    if (reads === 3) {assert.ok(approved); return approved;}
    return result;
  };
  const result = await saveApprovedAssetStep(delayed, f.scope, {operation: "assets.change-plan"}, f.ui);
  assert.equal(result.kind, "committed"); assert.equal(reads, 4);
  assert.equal(f.calls.filter(name => name === "aisb_run_approved_build_step").length, 4);
});
for (const failure of ["preapproval", "unconfirmed", "replay", "revoked"] as const)
  test(`Asset workflow does not accept ${failure} evidence`, async () => {
    const f = oracle(failure);
    await assert.rejects(saveApprovedAssetStep(f.call, f.scope, {operation: "assets.change-plan"}, f.ui));
    assert.notEqual(f.calls.at(-1), "popup-close");
    if (failure === "unconfirmed") assert.equal(f.calls.filter(value => value === "aisb_run_approved_build_step").length, 2,
      "An uncertain effect cannot be run again or converted to a fresh write.");
  });
