import assert from "node:assert/strict";
import {test,mock, type TestContext} from "node:test";
import {createHash, randomUUID} from "node:crypto";
import {mkdir} from "node:fs/promises";
import fileOperations from "node:fs/promises";
import {syncBuiltinESMExports} from "node:module";
import {join} from "node:path";
import {HEADLESS_CONTRACT_VERSION as version, parseHeadlessBuildPlanProposal} from "../../../../contracts/headless";
import {createStructuredOrganizationRepositories} from "../../../../adapters/persistence/organization";
import {createLocalWorkspaceRepository} from "../../../../adapters/persistence/workspace";
import {createLocalModelRegistryAdapter} from "../../../../adapters/persistence/model";
import {createHeadlessToolBroker} from "../../../../adapters/transport/headless-mcp/createHeadlessToolBroker";
import type {HeadlessCatalogForward} from "../../../../adapters/transport/headless-mcp/headlessCatalogForwarding";
import type {HeadlessToolCallOutcome} from "../../../../application/ports/headless-tools";
import type {HeadlessAutomationInvocation} from "../../../../application/ports/headless-automation";
import {composeOriginalModelInvocationScope} from "../../../shared/composition/originalModelInvocationScope";
import {imageToolFixture} from "../../../shared/composition/tests/headless-image-tool-actions.fixture";
import {composeManagedHeadlessImageSources} from "../composeManagedHeadlessImageSources";
import {ORGANIZATION_ROLE_CAPABILITIES} from "../../../../application/services/security/organization-role-capabilities";
import {createTenantPlacementConfig} from "../../../../contracts/config";
import {createOrganizationId} from "../../../../contracts/organization";
import {AuthorizeWorkspaceOperationService} from "../../../../application/services/security";
import type {StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import type {SecurityScope} from "../../../../contracts/security";

// Controlled policy variation in this serial test file only. Exercise the real
// original authorizer with ModelRead absent; restore its exact array afterward.
async function withoutModelRead<T>(run: () => Promise<T>) {
  const capabilities = ORGANIZATION_ROLE_CAPABILITIES.owner as SecurityScope[];
  const index = capabilities.indexOf("model:read"); assert.ok(index >= 0);
  const previous = [...capabilities]; capabilities.splice(index, 1);
  try {return await run();} finally {capabilities.splice(0, capabilities.length, ...previous);}
}

// Original platform, policy, Model metadata, safe checkpoint/PNG IO and original
// image application. Native installation/HTTP remain controlled test boundaries.
async function fixture(t: TestContext, storage: "Core" | "SQLite" = "Core") {
  const f = await imageToolFixture(t, storage), scope = f.f.effect.target.scope, at = f.model.createdAt;
  const repositories = createStructuredOrganizationRepositories(f.f.documents);
  await repositories.organizations.saveOrganization({organizationId: scope.organizationId, displayName: "Synthetic", status: "active", createdAt: at, updatedAt: at});
  await repositories.memberships.saveMembership({organizationId: scope.organizationId, principalId: scope.principalId, role: "owner", status: "active", createdAt: at, updatedAt: at});
  await createLocalWorkspaceRepository({rootDirectory: f.directory, documents: f.f.scoped}).saveWorkspace({workspaceId: scope.workspaceId,
    organizationId: scope.organizationId, displayName: "Synthetic", status: "active", createdAt: at, updatedAt: at});
  const models = createLocalModelRegistryAdapter({rootDirectory: f.directory, filePath: join(f.directory, "model-registry", "models.json"), documents: f.f.scoped,
    now: () => at, discovery: {enabled: false}});
  await models.registerDownloadedModel({workspaceId: scope.workspaceId, modelRecordId: f.model.modelRecordId, displayName: "Synthetic image model", source: "local",
    provider: "huggingface", localPath: f.source, artifactForm: "checkpoint", serializationFormat: "safetensors", taskTags: ["text-to-image"], sizeBytes: f.checkpoint.length});
  await mkdir(join(f.directory, "models", "checkpoints"), {recursive: true});
  const publication={beforeSend:async()=>{},result:undefined as unknown,skipCheck:false};
  // Controlled stable-publication capability over the original serial owner.
  // This is Core/SQLite component evidence, never PostgreSQL qualification.
  const documents:StructuredDocumentStore={...f.f.documents,async publishWithStableReads(check,publish){
    return f.f.documents.runInOwnedTransaction!(async owner=>{
      const allowed=publication.skipCheck||await check(owner);await publication.beforeSend();
      const sent=allowed&&publish();return publication.result===undefined?sent:publication.result as boolean;
    },()=>{});
  }};
  const state = {calls: 0, current: true, onSources: async () => {}, result: undefined as unknown,
    actorReads:0, actor:{organizationId:scope.organizationId,principalId:scope.principalId,requestId:"synthetic-managed-image"} as
      {organizationId:typeof scope.organizationId;principalId:string;requestId:string}|undefined};
  const retained: HeadlessAutomationInvocation<unknown>[] = [];
  let source!: ReturnType<typeof composeManagedHeadlessImageSources>;
  let forward!: HeadlessCatalogForward;
  const broker = createHeadlessToolBroker({enableImageActions: true, enablePlanReview: true, enableModelTaskControl: true,
    forward: (...args) => forward(...args)});
  const originalScope = composeOriginalModelInvocationScope(broker);
  forward = originalScope.bindOriginalForward(async request => await source.run(request, scope, () => state.current) ?? {ok: false, code: "headless.forbidden"});
  const options: Parameters<typeof composeManagedHeadlessImageSources>[0] = {hostIncarnationId: f.target.hostIncarnationId, documents,
    rootDirectory: f.directory, placement:createTenantPlacementConfig({mode:"pooled"}),
    contexts:{getCurrentOrganizationContext(){state.actorReads++;return state.actor;}},
    originals: {retainOriginalInvocation(original) {const accepted = originalScope.retainOriginalInvocation(original); if (accepted) retained.push(original); return accepted;}},
    isCurrent: () => state.current, now: () => f.f.state.time,
    async getSources() {state.calls++; await state.onSources(); return (state.result ?? {generation: f.app.generation, models, installRoot: f.directory}) as Awaited<ReturnType<Parameters<typeof composeManagedHeadlessImageSources>[0]["getSources"]>>;}};
  source = composeManagedHeadlessImageSources(options);
  // Fixed direct component boundary for malformed-input tests. It never starts
  // native work and cannot stand in for the actual broker's invocation scope.
  const direct = composeManagedHeadlessImageSources({...options, originals: {retainOriginalInvocation(original) {retained.push(original); return true;}}});
  const call = async (name: string, input: unknown, parent?: ReturnType<typeof originalScope.tools.prepare>) => {
    const invocation = parent ?? originalScope.tools.prepare({name, argumentsJson: JSON.stringify(input)}, {signal: new AbortController().signal, isCurrent: () => state.current});
    assert.ok(invocation);
    const result = (parent ? await parent.controlTask!({name, argumentsJson: JSON.stringify(input)}, {signal: new AbortController().signal, isCurrent: () => state.current}) : await invocation.invoke()) as HeadlessToolCallOutcome;
    return {outcome: result, reply: result.kind === "reply" ? JSON.parse(result.resultJson) : undefined, invocation};
  };
  const preview = {version, operation: "models.preview-image-inputs", input: {...f.target, modelRecordId: f.model.modelRecordId, updatedAt: at, fileName: "synthetic.safetensors"}};
  const startRequest={version,operation:"plan.run-step",input:{...f.target,fingerprint:f.startInput.fingerprint,approvalRevision:f.startInput.approvalRevision,step:1},transient:{prompt:f.f.prompt}};
  const finish = async () => {f.app.native.terminal = true; source.closeAdmission(); direct.closeAdmission(); await source.waitForOperations(); await direct.waitForOperations();
    for (const original of retained) assert.equal(await original.isSettled(), true, "Original IO must close before fixture cleanup.");};
  return {...f, scope, models, state, options, source, direct, broker, originalScope, retained, call, preview,startRequest, finish, repositories,publication};
}

test("Managed image publication checks the exact decision without a new model invocation or native settlement",async t=>{
  const f=await fixture(t);
  try{
    const start=await f.call("aisb_run_approved_build_step",f.startInput);assert.equal(start.reply?.ok,true);
    const count=f.retained.length;let sent=0;
    assert.equal(await f.source.publishStep(f.startRequest,f.scope,"models.generate-image",()=>true,()=>{sent++;return true;}),true);
    assert.equal(sent,1);assert.equal(f.retained.length,count);assert.equal(f.state.calls,1);assert.equal(f.app.native.submissions,1);
    assert.equal(await start.invocation.isSettled(),false,"A metadata send cannot settle original native work.");
  }finally{await f.finish();}
});

test("Managed image publication refuses a different decision, foreign scope, missing Model permission or expired approval",async t=>{
  const f=await fixture(t);
  try{
    assert.equal((await f.call("aisb_run_approved_build_step",f.startInput)).reply?.ok,true);let sent=0;
    const send=()=>{sent++;return true;};
    assert.equal(await f.source.publishStep(f.startRequest,f.scope,"models.import-images",()=>true,send),false);
    assert.equal(await f.source.publishStep({...f.startRequest,input:{...f.startRequest.input,fingerprint:"0".repeat(64)}},f.scope,"models.generate-image",()=>true,send),false);
    assert.equal(await f.source.publishStep(f.startRequest,{...f.scope,principalId:"different-synthetic-owner"},"models.generate-image",()=>true,send),false);
    assert.equal(await withoutModelRead(()=>f.source.publishStep(f.startRequest,f.scope,"models.generate-image",()=>true,send)),false);
    f.f.state.time+=24*60*60*1000;
    assert.equal(await f.source.publishStep(f.startRequest,f.scope,"models.generate-image",()=>true,send),false);
    assert.equal(sent,0);assert.equal(f.app.native.submissions,1);
  }finally{await f.finish();}
});

test("Managed image publication rechecks original request authority immediately before sending",async t=>{
  const f=await fixture(t);
  try{
    assert.equal((await f.call("aisb_run_approved_build_step",f.startInput)).reply?.ok,true);let live=true,sent=0;
    f.publication.beforeSend=async()=>{live=false;};
    assert.equal(await f.source.publishStep(f.startRequest,f.scope,"models.generate-image",()=>live,()=>{sent++;return true;}),false);
    assert.equal(sent,0);assert.equal(f.app.native.submissions,1);
  }finally{await f.finish();}
});

test("Managed image publication cannot send when its publisher skips the required policy check",async t=>{
  const f=await fixture(t);
  try{
    assert.equal((await f.call("aisb_run_approved_build_step",f.startInput)).reply?.ok,true);let sent=0;
    f.publication.skipCheck=true;
    assert.equal(await f.source.publishStep(f.startRequest,f.scope,"models.generate-image",()=>true,()=>{sent++;return true;}),false);
    assert.equal(sent,0);
    f.publication.skipCheck=false;
    assert.equal(await f.source.publishStep(f.startRequest,f.scope,"models.generate-image",()=>true,()=>{sent++;return true;}),true);
    assert.equal(sent,1);assert.equal(f.app.native.submissions,1);
  }finally{await f.finish();}
});

test("Managed image publication refuses approval expiry after metadata validation",async t=>{
  const f=await fixture(t);
  try{
    assert.equal((await f.call("aisb_run_approved_build_step",f.startInput)).reply?.ok,true);let sent=0;
    f.publication.beforeSend=async()=>{f.f.state.time+=24*60*60*1000;};
    assert.equal(await f.source.publishStep(f.startRequest,f.scope,"models.generate-image",()=>true,()=>{sent++;return true;}),false);
    assert.equal(sent,0);assert.equal(f.app.native.submissions,1);
  }finally{await f.finish();}
});

test("A guarded synchronous image send can retire its own delivery without undoing publication",async t=>{
  const f=await fixture(t);
  try{
    const start=await f.call("aisb_run_approved_build_step",f.startInput);assert.equal(start.reply?.ok,true);
    let delivery=true,sent=0;
    assert.equal(await f.source.publishStep(f.startRequest,f.scope,"models.generate-image",()=>delivery,()=>{sent++;delivery=false;return true;}),true);
    assert.equal(sent,1);assert.equal(await start.invocation.isSettled(),false,"Publishing cannot retire the separate native owner.");
  }finally{await f.finish();}
});

test("Managed image publication refuses and joins an unsupported asynchronous send callback",async t=>{
  const f=await fixture(t);let release!:()=>void;
  const pending=new Promise<boolean>(resolve=>{release=()=>resolve(true);});
  try{
    assert.equal((await f.call("aisb_run_approved_build_step",f.startInput)).reply?.ok,true);
    const publish=(()=>pending) as unknown as ()=>boolean;
    assert.equal(await f.source.publishStep(f.startRequest,f.scope,"models.generate-image",()=>true,publish),false);
    f.app.native.terminal=true;f.source.closeAdmission();let ended=false;
    const closing=f.source.waitForOperations().then(()=>{ended=true;return undefined;},error=>{ended=true;return error;});
    await new Promise(resolve=>setTimeout(resolve,20));assert.equal(ended,false,"The actual send Promise must remain joined.");
    release();assert.ok(await closing instanceof Error,"An unsupported send acknowledgement cannot confirm cleanup.");
    for(const original of f.retained)assert.equal(await original.isSettled(),true);
  }finally{
    release();f.app.native.terminal=true;f.source.closeAdmission();
    await assert.rejects(f.source.waitForOperations(),/original Managed image source is unavailable/);
    f.direct.closeAdmission();await f.direct.waitForOperations();
  }
});

test("Managed image publication rejects replaced source selection and active request metadata without invoking hooks",async t=>{
  const f=await fixture(t);
  try{
    f.state.result={generation:f.app.generation,models:f.models,installRoot:f.directory};
    assert.equal((await f.call("aisb_run_approved_build_step",f.startInput)).reply?.ok,true);let hooks=0,sent=0;
    const raw=new Proxy(f.startRequest,{ownKeys(){hooks++;throw Error("No active metadata");}});
    assert.equal(await f.source.publishStep(raw,f.scope,"models.generate-image",()=>true,()=>{sent++;return true;}),false);
    const send=new Proxy(()=>true,{apply(){hooks++;throw Error("No active publisher");}});
    assert.equal(await f.source.publishStep(f.startRequest,f.scope,"models.generate-image",()=>true,send),false);
    (f.state.result as {generation:unknown}).generation={};
    assert.equal(await f.source.publishStep(f.startRequest,f.scope,"models.generate-image",()=>true,()=>{sent++;return true;}),false);
    assert.equal(hooks,0);assert.equal(sent,0);assert.equal(f.app.native.submissions,1);
    (f.state.result as {generation:unknown}).generation=f.app.generation;
  }finally{await f.finish();}
});

for (const storage of ["Core", "SQLite"] as const) test(`${storage}: original Managed source is inert, previews exact bytes and starts the existing image owner`, async t => {
  const f = await fixture(t, storage);
  try {
    assert.equal(f.state.actorReads,0,"Construction cannot read an ambient request identity.");
    assert.equal(f.state.calls, 0); f.source.imageGenerationReview; assert.equal(f.state.calls, 0);
    const listed = f.broker.listTools(); assert.ok(listed); assert.equal(f.state.calls, 0);
    const preview = await f.call("aisb_model_workflow", {...f.target, selection: {kind: "image-inputs", modelRecordId: f.model.modelRecordId, updatedAt: f.model.createdAt, fileName: "synthetic.safetensors"}});
    assert.equal(preview.reply.ok, true, JSON.stringify(preview.reply)); assert.deepEqual(preview.reply.value.checkpointReference, f.checkpointReference);
    assert.equal(f.state.calls, 0,"Checkpoint metadata reads cannot initialize image/asset/runtime services."); assert.equal(f.app.native.submissions, 0);
    const start = await f.call("aisb_run_approved_build_step", f.startInput);
    assert.equal(start.reply?.ok, true, JSON.stringify({outcome: start.outcome, reply: start.reply, calls: f.state.calls, native: f.app.native,
      tasks: await f.f.scoped.listDocuments("headless/images/plan-tasks")})); assert.equal(start.reply.value.kind, "started");
    assert.equal(f.app.native.submissions, 1); assert.equal(f.app.native.ordinaryStarts, 0); assert.equal(f.state.calls, 1);
    assert.equal(await start.invocation.isSettled(), false, "Reply cannot settle the native owner.");
    const task = {...f.target, taskId: start.reply.value.reference.taskId};
    const status = await f.call("aisb_model_workflow", {...f.target, selection: {kind: "image-task", taskId: task.taskId}}, start.invocation); assert.equal(status.reply.ok, true);
    f.app.native.terminal = true;
    const reviewed = await f.call("aisb_model_workflow", {...f.target, selection: {kind: "image-outputs", taskId: task.taskId}}, start.invocation);
    assert.equal(reviewed.reply?.ok, true); assert.equal(reviewed.reply.value.importApprovalRequired, true);
    assert.equal(Object.keys(await f.imageRecords()).length, 0);
    const proposal = {...f.target, steps: [{operation: "models.import-images", idempotencyKey: randomUUID(), name: "Synthetic saved image",
      taskId: task.taskId, reviewDigest: reviewed.reply.value.reviewDigest, images: reviewed.reply.value.images}]};
    const parsed = parseHeadlessBuildPlanProposal(proposal, f.target.hostIncarnationId, {allowLocalFileSave: false, allowModelImageImport: true}); assert.ok(parsed.ok);
    const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex"), target = {...f.f.effect.target, fingerprint};
    assert.equal(await f.f.documents.runInOwnedTransaction!(owner => f.source.imageImportReview.validate!(owner.forOrganization(f.scope.organizationId), target, parsed.requests, owner), () => {}), true);
    assert.ok((await f.plans.propose({target, proposal, isCurrent: () => true})).ok);
    assert.equal((await f.call("aisb_run_approved_build_step", {...f.target, fingerprint, approvalRevision: 1, step: 1})).reply?.ok, false);
    assert.equal(Object.keys(await f.imageRecords()).length, 0);
    assert.ok((await f.decide(fingerprint)).ok);
    const imported = await withoutModelRead(() => f.call("aisb_run_approved_build_step", {...f.target, fingerprint, approvalRevision: 2, step: 1}));
    assert.equal(imported.reply?.ok, true, JSON.stringify(imported.outcome)); assert.equal(imported.reply.value.kind, "committed");
    let published=0;
    assert.equal(await withoutModelRead(()=>f.source.publishStep({version,operation:"plan.run-step",
      input:{...f.target,fingerprint,approvalRevision:2,step:1}},f.scope,"models.import-images",()=>true,()=>{published++;return true;})),true);
    assert.equal(published,1,"Separately approved import uses Artifact permission without adding Model read.");
    assert.equal(Object.keys(await f.imageRecords()).length, 1);
    assert.equal(f.app.native.submissions, 1); assert.equal(f.state.calls, 1);
    await f.assertSource();
  } finally {await f.finish();}
});

test("Managed source Stop uses the same original task and does not authorize import", async t => {
  const f = await fixture(t);
  try {
    const start = await f.call("aisb_run_approved_build_step", f.startInput); assert.equal(start.reply?.ok, true);
    const stop = await f.call("aisb_run_approved_build_step", {...f.startInput, imagePrompt: undefined, cancelImageTaskId: start.reply.value.reference.taskId}, start.invocation);
    assert.equal(stop.reply?.ok, true); assert.equal(stop.reply.value.physicalCompletion, "not-proven");
    assert.equal(f.app.native.cancellations, 1); assert.equal(f.app.native.submissions, 1); assert.equal(Object.keys(await f.imageRecords()).length, 0);
  } finally {await f.finish();}
});

test("ordinary approved steps and unknown task controls do not initialize Managed image sources", async t => {
  const f = await fixture(t);
  try {
    const proposal = {...f.target, steps: [{operation: "systems.create", name: "Synthetic ordinary system", idempotencyKey: randomUUID(), templateId: "reference.secured-data-review@1.0.0"}]};
    const parsed = parseHeadlessBuildPlanProposal(proposal, f.target.hostIncarnationId, {allowLocalFileSave: false}); assert.ok(parsed.ok);
    const fingerprint = createHash("sha256").update(JSON.stringify(parsed.preview)).digest("hex"), target = {...f.f.effect.target, fingerprint};
    assert.ok((await f.plans.propose({target, proposal, isCurrent: () => true})).ok); assert.ok((await f.decide(fingerprint)).ok);
    assert.equal(await withoutModelRead(() => f.direct.run({version, operation: "plan.run-step", input: {...f.target, fingerprint, approvalRevision: 2, step: 1}}, f.scope, () => true)), undefined);
    assert.equal((await f.direct.run({version, operation: "models.image-task", input: {...f.target, taskId: randomUUID()}}, f.scope, () => true))?.ok, false);
    assert.equal(f.state.calls, 0); assert.equal(f.app.native.submissions, 0);
  } finally {await f.finish();}
});

test("active runtime source fulfillment is never assimilated and keeps independent uncertainty", async t => {
  const f = await fixture(t);
  try {
    let hooks = 0;
    const value = {};
    // Fulfill a genuine Promise first, then attach an active hook. Returning
    // its raw fulfillment from another async function would call that hook.
    const pending = Promise.resolve(value);
    Object.defineProperty(value, "then", {get() {hooks++; throw Error("Never assimilate this fulfillment");}});
    const retained: HeadlessAutomationInvocation<unknown>[] = [];
    const source = composeManagedHeadlessImageSources({...f.options, originals: {retainOriginalInvocation(original) {retained.push(original); return true;}},
      getSources: (() => pending) as never});
    assert.equal((await source.run(f.startRequest, f.scope, () => true))?.ok, false);
    assert.equal(hooks, 0); source.closeAdmission(); await assert.rejects(source.waitForOperations(), /unavailable/);
    assert.ok((await Promise.all(retained.map(original => original.isSettled()))).includes(false));
    assert.equal(f.app.native.submissions, 0);
  } finally {await f.finish();}
});

test("checkpoint metadata never opens an unrelated runtime Model reader, even one with an active fulfillment",async t=>{
  const f=await fixture(t);
  try {
    let hooks=0,sourceCalls=0,modelCalls=0;
    const value={...f.model,sizeBytes:f.checkpoint.length},pending=Promise.resolve(value);
    Object.defineProperty(value,"then",{get(){hooks++;throw Error("Never assimilate an unrelated runtime model");}});
    const retained:HeadlessAutomationInvocation<unknown>[]=[];
    const source=composeManagedHeadlessImageSources({...f.options,originals:{retainOriginalInvocation(original){retained.push(original);return true;}},
      async getSources(){sourceCalls++;return {generation:f.app.generation,installRoot:f.directory,
        models:{readRecordedModel:(()=>{modelCalls++;return pending;}) as never}};}});
    const result=await source.run(f.preview,f.scope,()=>true);assert.ok(result?.ok,JSON.stringify(result));
    assert.equal(sourceCalls+modelCalls+hooks,0);source.closeAdmission();await source.waitForOperations();
    assert.ok((await Promise.all(retained.map(original=>original.isSettled()))).every(Boolean));assert.equal(f.app.native.submissions,0);
  }finally{await f.finish();}
});

test("cold checkpoint metadata retains current Model permission and cannot initialize runtime on denial",async t=>{
  const f=await fixture(t);
  try {
    assert.equal((await withoutModelRead(()=>f.direct.run(f.preview,f.scope,()=>true)))?.ok,false);
    assert.equal(f.state.calls,0);assert.equal(f.app.native.submissions,0);
    await f.models.updateModelRecord({workspaceId:f.scope.workspaceId,modelRecordId:f.model.modelRecordId,patch:{taskTags:["chat"]}});
    assert.equal((await f.direct.run(f.preview,f.scope,()=>true))?.ok,false);
    assert.equal(f.state.calls,0);assert.equal(f.app.native.submissions,0);
  }finally{await f.finish();}
});

test("cold checkpoint preview preserves the original unconfirmed file-close participant",async t=>{
  const f=await fixture(t),retained:HeadlessAutomationInvocation<unknown>[]=[],closers:(()=>Promise<void>)[]=[],restorers:(()=>void)[]=[];
  const checkpointFile=join(f.directory,"source","synthetic.safetensors");
  const originalOpen=fileOperations.open;
  const hook=mock.method(fileOperations,"open",async(...args:Parameters<typeof originalOpen>)=>{
    const handle=await Reflect.apply(originalOpen,fileOperations,args);
    if(String(args[0])===checkpointFile){
      const close=handle.close.bind(handle);closers.push(close);
      const failure=mock.method(handle,"close",async()=>{throw Error("Synthetic file close is unconfirmed");});restorers.push(()=>failure.mock.restore());
    }
    return handle;
  });syncBuiltinESMExports();
  try {
    const source=composeManagedHeadlessImageSources({...f.options,originals:{retainOriginalInvocation(original){retained.push(original);return true;}}});
    assert.equal((await source.run(f.preview,f.scope,()=>true))?.ok,false);
    assert.ok(closers.length>0);assert.equal(f.state.calls,0);assert.equal(f.app.native.submissions,0);
    assert.ok((await Promise.all(retained.map(original=>original.isSettled()))).includes(false),"A completed Promise cannot retire an unconfirmed file handle.");
    source.closeAdmission();await assert.rejects(source.waitForOperations(),/unavailable/);
  }finally{
    hook.mock.restore();syncBuiltinESMExports();for(const restore of restorers)restore();
    const closed=await Promise.allSettled(closers.map(close=>close()));
    const failures=closed.filter(result=>result.status==="rejected");
    let cleanupFailure:unknown;try{await f.finish();}catch(error){cleanupFailure=error;}
    if(failures.length||cleanupFailure)throw new AggregateError([...failures,...(cleanupFailure?[cleanupFailure]:[])],"Exact controlled checkpoint cleanup remains unconfirmed.");
  }
});

for (const kind of ["close", "replace"] as const) test(`a retainer ${kind} during source handoff prevents setup and closes only unused children`, async t => {
  const f = await fixture(t);
  try {
    const retained: HeadlessAutomationInvocation<unknown>[] = []; let source!: ReturnType<typeof composeManagedHeadlessImageSources>, originalRetains = 0;
    const options = {...f.options, originals: {retainOriginalInvocation(original: HeadlessAutomationInvocation<unknown>) {
      retained.push(original); originalRetains++;
      // Outer foreground, initial policy transaction, then lazy source IO.
      if (originalRetains === 3) {
        if (kind === "close") source.closeAdmission();
        else Object.defineProperty(options, "getSources", {enumerable: true, configurable: true, value: async () => {assert.fail("Never enter a replacement");}});
      }
      return true;
    }}};
    source = composeManagedHeadlessImageSources(options);
    assert.equal((await source.run(f.startRequest, f.scope, () => true))?.ok, false);
    assert.equal(originalRetains, 3); assert.equal(f.state.calls, 0);
    assert.deepEqual(await Promise.all(retained.map(original => original.isSettled())), [true, true, true]);
    source.closeAdmission(); await source.waitForOperations();
  } finally {await f.finish();}
});

test("the last current callback cannot substitute the captured lazy source", async t => {
  const f = await fixture(t);
  try {
    let checks = 0; const retained: HeadlessAutomationInvocation<unknown>[] = [];
    const options = {...f.options, originals: {retainOriginalInvocation(original: HeadlessAutomationInvocation<unknown>) {retained.push(original); return true;}},
      isCurrent() {
        checks++;
        if (checks === 1) Object.defineProperty(options, "getSources", {enumerable: true, configurable: true, value: async () => {assert.fail();}});
        return true;
      }};
    const source = composeManagedHeadlessImageSources(options);
    assert.equal((await source.run(f.preview, f.scope, () => true))?.ok, false);
    assert.equal(f.state.calls, 0); assert.ok((await Promise.all(retained.map(original => original.isSettled()))).every(Boolean));
    source.closeAdmission(); await source.waitForOperations();
  } finally {await f.finish();}
});

test("unsupported setup contracts retain original uncertainty and join a known pending Promise at shutdown", async t => {
  const f = await fixture(t);
  try {
    let release!: (value: unknown) => void, hooks = 0;
    const pending = new Promise<unknown>(resolve => {release = resolve;});
    Object.defineProperty(pending, "then", {get() {hooks++; throw Error("Never run a foreign then hook");}});
    const retained: HeadlessAutomationInvocation<unknown>[] = [];
    const source = composeManagedHeadlessImageSources({...f.options, originals: {retainOriginalInvocation(original) {retained.push(original); return true;}},
      getSources: (() => pending) as never});
    assert.equal((await source.run(f.startRequest, f.scope, () => true))?.ok, false); assert.equal(hooks, 0);
    source.closeAdmission(); let finished = false;
    const drain = source.waitForOperations().then(() => {finished = true;}, () => {finished = true;});
    await new Promise<void>(resolve => setImmediate(resolve)); assert.equal(finished, false);
    release({}); await drain; await assert.rejects(source.waitForOperations(), /unavailable/);
    const statuses = await Promise.all(retained.map(original => original.isSettled())); assert.ok(statuses.includes(false));
    assert.equal(hooks, 0); assert.equal(f.app.native.submissions, 0);
  } finally {await f.finish();}
});

test("Managed sources deny foreign identity, malformed requests and unsupported operations before lazy setup", async t => {
  const f = await fixture(t);
  try {
    assert.equal((await f.direct.run(f.preview, {...f.scope, principalId: "foreign"}, () => true))?.ok, false);
    assert.equal((await f.direct.run({...f.preview, input: {...f.preview.input, workspaceId: "foreign"}}, f.scope, () => true))?.ok, false);
    assert.equal(await f.direct.run({version, operation: "ordinary.unsupported", input: {}}, f.scope, () => true), undefined);
    let traps = 0;
    const request = new Proxy({}, {get() {traps++; throw Error("Never inspect");}, ownKeys() {traps++; throw Error("Never inspect");}});
    assert.equal((await f.direct.run(request, f.scope, () => true))?.ok, false);
    assert.equal(traps, 0); assert.equal(f.state.calls, 0);
  } finally {await f.finish();}
});

test("Managed sources require original registration before policy or lazy setup", async t => {
  const f = await fixture(t);
  try {
    const source = composeManagedHeadlessImageSources({...f.options, originals: {retainOriginalInvocation: () => false}});
    assert.equal((await source.run(f.preview, f.scope, () => true))?.ok, false);
    assert.equal(f.state.calls, 0); source.closeAdmission(); await source.waitForOperations();
  } finally {await f.finish();}
});

test("Managed source shutdown waits for original setup and refuses a late original family", async t => {
  const f = await fixture(t);
  try {
    let release!: () => void, entered!: () => void;
    const ready = new Promise<void>(resolve => {entered = resolve;});
    f.state.onSources = () => {entered(); return new Promise<void>(resolve => {release = resolve;});};
    const pending = f.call("aisb_run_approved_build_step", f.startInput); await ready;
    assert.equal(f.retained.length > 0, true); assert.equal(await f.retained[0].isSettled(), false);
    f.source.closeAdmission(); let drained = false;
    const drain = f.source.waitForOperations().then(() => {drained = true;});
    await new Promise<void>(resolve => setImmediate(resolve)); assert.equal(drained, false);
    release(); assert.equal((await pending).outcome.kind, "unconfirmed"); await drain;
    assert.equal(f.app.native.submissions, 0); assert.equal(drained, true);
  } finally {await f.finish();}
});

test("current Model/source metadata is checked without starting image features", async t => {
  const f = await fixture(t);
  try {
    const validate = () => f.f.documents.runInOwnedTransaction!(owner => f.source.imageGenerationReview.validate!(owner.forOrganization(f.scope.organizationId), f.f.effect.target, [f.f.effect.request], owner), () => {});
    assert.equal(await validate(), true);
    assert.equal(f.state.calls, 0);
    await f.models.updateModelRecord({workspaceId: f.scope.workspaceId, modelRecordId: f.model.modelRecordId, patch: {taskTags: ["chat"]}});
    assert.equal(await validate(), false);
    assert.equal(f.state.calls, 0);
  } finally {await f.finish();}
});

for (const changed of ["organization", "principal", "request"] as const)
test(`Managed source refuses ${changed} changes during original source setup`, async t => {
  const f=await fixture(t),initial=f.state.actor!;
  try {
    f.state.onSources=async()=>{f.state.actor={...initial,...(changed==="organization"?{organizationId:createOrganizationId("foreign-image-organization")}:
      changed==="principal"?{principalId:"foreign-image-principal"}:{requestId:"another-request"})};};
    const result=await f.call("aisb_run_approved_build_step",f.startInput);
    assert.notEqual(result.reply?.ok,true);assert.equal(f.app.native.submissions,0);
    assert.equal(f.state.calls,1,"The single original setup must be retained, never repeated for the new actor.");
  } finally {f.state.actor=initial;await f.finish();}
});

for (const changed of ["organization", "principal", "request"] as const)
test(`Managed checkpoint preview refuses ${changed} changes after stored authorization`, async t => {
  const f=await fixture(t),initial=f.state.actor!;
  const original=AuthorizeWorkspaceOperationService.prototype.authorizeWorkspaceOperation;
  try {
    t.mock.method(AuthorizeWorkspaceOperationService.prototype,"authorizeWorkspaceOperation",async function(this:AuthorizeWorkspaceOperationService,
      ...args:Parameters<typeof original>){
      await Reflect.apply(original,this,args);
      f.state.actor={...initial,...(changed==="organization"?{organizationId:createOrganizationId("foreign-image-organization")}:
        changed==="principal"?{principalId:"foreign-image-principal"}:{requestId:"another-request"})};
    });
    assert.notEqual((await f.direct.run(f.preview,f.scope,()=>true))?.ok,true);
    assert.equal(f.state.calls+f.app.native.submissions,0);
  } finally {t.mock.restoreAll();f.state.actor=initial;await f.finish();}
});

test("Managed sources deny absent context and foreign tenant scope without warming features",async t=>{
  const f=await fixture(t),initial=f.state.actor!;
  try {
    f.state.actor=undefined;assert.notEqual((await f.direct.run(f.preview,f.scope,()=>true))?.ok,true);
    f.state.actor=initial;
    assert.notEqual((await f.direct.run(f.preview,{...f.scope,organizationId:createOrganizationId("foreign-image-organization")},()=>true))?.ok,true);
    assert.equal(f.state.calls+f.app.native.submissions,0);
  }finally{f.state.actor=initial;await f.finish();}
});

test("Managed source configuration needs original stable reads and an inert original context method",async t=>{
  const f=await fixture(t);
  try {
    const {publishWithStableReads:_stable,...unsupported}=f.options.documents;
    assert.throws(()=>composeManagedHeadlessImageSources({...f.options,documents:unsupported}),/unavailable/);
    let hooks=0;
    const contexts=Object.defineProperty({},"getCurrentOrganizationContext",{enumerable:true,get(){hooks++;throw Error("Do not invoke this getter");}});
    assert.throws(()=>composeManagedHeadlessImageSources({...f.options,contexts:contexts as never}),/unavailable/);
    assert.equal(hooks,0);assert.equal(f.state.calls+f.state.actorReads,0);
  }finally{await f.finish();}
});
