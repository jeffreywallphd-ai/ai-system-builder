import assert from "node:assert/strict";
import test, {type TestContext} from "node:test";
import {AsyncLocalStorage} from "node:async_hooks";
import {randomUUID} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import type {ConversationTurnInvocationRequest, ConversationTurnInvocationPort} from "../../../../application/ports/conversational-execution";
import type {OriginalModelSettlementWitness, HeadlessAutomationOwner} from "../../../../application/ports/headless-automation";
import type {ApplicationRequestContext} from "../../../../application/ports";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {OwnedTaskReconcilerService} from "../../../../application/services/runtime/owned-task-reconciler.service";
import {DurableAutomationAdmissionService} from "../../../../application/services/headless-automation/durable-automation-admission.service";
import {createStructuredAutomationAdmissionStateAdapter} from "../../../../adapters/persistence/headless-automation";
import {createInMemoryStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createSqliteStructuredDocumentStore,migrateLocalSqliteDatabase} from "../../../../adapters/persistence/sqlite/sqlite-database";
import {createPythonConversationalTextGenerationInvocationAdapter} from "../../../../adapters/runtime/conversational-text-generation";
import {composeOrdinaryConversationInvocation} from "../composeOrdinaryConversationInvocation";
import {composeConversationExecutionServices} from "../composeConversationExecutionServices";
import {createLocalConversationRepositoryAdapters} from "../../../../adapters/persistence/conversations";
import {createLocalExecutionRunRepositoryAdapters} from "../../../../adapters/persistence/execution-runs";
import {createLocalAssetCompositionPlanRepositoryAdapter} from "../../../../adapters/persistence/asset-composition";
import {createLocalExecutionPlanRepositoryAdapter} from "../../../../adapters/persistence/execution-plans";
import {createLocalRuntimeReadinessBindingRepositoryAdapter} from "../../../../adapters/persistence/runtime-readiness";
import {normalizeAssetCompositionNodeId, normalizeAssetCompositionPlanId} from "../../../../contracts/asset-composition";
import {normalizeEffectiveAssetProjectionId} from "../../../../contracts/effective-asset-projections";
import {normalizeExecutionAdapterReferenceId, normalizeExecutionPlanId} from "../../../../contracts/execution-plans";
import {normalizeExecutionApprovalId, normalizeExecutionRuntimeReferenceId} from "../../../../contracts/execution-runs";
import {normalizeRuntimeReadinessBindingId} from "../../../../contracts/runtime-readiness";
import {normalizeConversationSessionId} from "../../../../contracts/conversations";
const defer = () => {let release!: () => void; const promise = new Promise<void>(r => {release = r;}); return {promise, release};};
const until = async (predicate: () => boolean) => {for (let n = 0; !predicate() && n < 100; n++) await new Promise<void>(r => setImmediate(r)); assert.ok(predicate());};
function request(): ConversationTurnInvocationRequest {
  const source = {workspaceId: "workspace.source", conversationSessionId: "conversation.source", sourceExecutionPlanId: "execution.source",
    sourceCompositionPlanId: "composition.source", sourceRuntimeReadinessBindingId: "readiness.source", executionApprovalId: "approval.source", runtimeReferenceId: "runtime.source"};
  const runtime = {runtimeId: "python-sidecar", capabilityKind: "text-generation" as const,
    runtimeReferenceId: source.runtimeReferenceId, selectedModelRecordId: "model.source"};
  return {source, runtime, context: {contextKind: "protected-conversational-invocation", source, runtime, userTurnContent: "Synthetic question"}};
}

function originalFixture(t: TestContext, external = false) {
  const reconciler = new OwnedTaskReconcilerService(); reconciler.stopObservation();
  const state = {native: false, current: true, unused: false, gets: 0, prepares: 0, starts: 0, reads: 0, cancels: 0, refreshes: 0,
    caches: 0, generic: 0, registrations: 0, mode: "normal" as "normal" | "decline" | "null" | "throws" | "lost-ack",
    cache: undefined as (() => unknown) | undefined, hook: undefined as ((stage: string) => void | Promise<void>) | undefined};
  let witness: OriginalModelSettlementWitness | undefined, payload: any;
  const cap = {async start() {
    assert.equal(this, cap); state.starts++; await state.hook?.("start");
    if (state.mode === "lost-ack") throw new Error("Synthetic private ACK detail.");
    return {requestId: "original", taskType: "conversation-text-generation", status: "running", accepted: true};
  }, async read() {
    assert.equal(this, cap); state.reads++; await state.hook?.("read");
    return {requestId: "original", taskType: "conversation-text-generation", status: "succeeded", data: {assistantResponseText: "Synthetic reply"}};
  }, async cancel() {
    assert.equal(this, cap); state.cancels++; await state.hook?.("cancel"); return {requestId: "original", status: "running", cancelled: false};
  }, async refreshSettlement() {assert.equal(this, cap); state.refreshes++; await state.hook?.("refresh"); return state.native;},
    isSettled() {assert.equal(this, cap); state.caches++; return (state.cache ? state.cache() : state.native) as boolean;},
    releaseUnused() {assert.equal(this, cap); return state.unused || state.starts === 0;}};
  const port = {async prepareConversationTask(command: any) {
    assert.equal(this, port); state.prepares++; payload = command.payload; await state.hook?.("prepare");
    if (state.mode === "decline") return;
    if (state.mode === "null") return null;
    if (state.mode === "throws") throw new Error("Synthetic private preparation detail.");
    return cap;
  }, async startTask() {state.generic++; throw new Error("No generic dispatch.");}};
  const registry = {async listModels() {state.gets++; return {models: []};}, async getModelRecord() {
    state.gets++; await state.hook?.("lookup"); return {workspaceId: "workspace.source", modelRecordId: "model.source", displayName: "Synthetic",
      source: "local", lifecycleStatus: "validated", artifactForm: "full-model", provider: "huggingface", modelId: "fixture/model",
      taskTags: ["chat"], validationStatus: "valid", createdAt: "2026-12-08T00:00:00Z"} as never;
  }};
  const options: any = {taskReconciler: reconciler, ...(external ? {retainOriginalSettlement(value: OriginalModelSettlementWitness) {
    state.registrations++; witness = value; return true;
  }} : {})};
  const adapter = createPythonConversationalTextGenerationInvocationAdapter(port as never, registry, options);
  const prepare = (raw = request()) => adapter.prepareOriginalConversationInvocation!(raw);
  const permission = {async check() {await state.hook?.("policy"); return state.current;}, isCurrent() {return state.current;}};
  t.after(async () => {state.native = true; state.hook = undefined; await reconciler.reconcileNow(); reconciler.stopObservation();});
  const facts = () => ({gets: state.gets, prepares: state.prepares, starts: state.starts, reads: state.reads,
    cancels: state.cancels, refreshes: state.refreshes, caches: state.caches, generic: state.generic, registrations: state.registrations});
  return {adapter, state, port, cap, registry, options, reconciler, prepare, permission, facts, payload: () => payload, witness: () => witness!};
}

async function fixture(t: TestContext, sqlite = false, configured = true) {
  const f=originalFixture(t), db=sqlite?new DatabaseSync(":memory:"):undefined;
  if(db)migrateLocalSqliteDatabase(db);
  const documents=db?createSqliteStructuredDocumentStore(db):createInMemoryStructuredDocumentStore();
  const host=randomUUID() as HeadlessAutomationOwner["hostIncarnationId"], organizationId=createOrganizationId("org.normal-conversation");
  const initial={organizationId,principalId:"principal.normal",workspaceId:createWorkspaceId("workspace.source"),requestId:"request.original"};
  const contexts=new AsyncLocalStorage<ApplicationRequestContext>();let override:ApplicationRequestContext|undefined,open=true,factories=0;
  let acquireHook:(()=>void|Promise<void>)|undefined;
  let factoryMode:"normal"|"decline"|"throw"|"promise"="normal";
  const admission=new DurableAutomationAdmissionService({hostIncarnationId:host,isAdmissionReady:()=>true,
    state:createStructuredAutomationAdmissionStateAdapter({documents,hostIncarnationId:host,isHostCurrent:()=>true})});
  const source:ConversationTurnInvocationPort={invokeConversationTurn:f.adapter.invokeConversationTurn.bind(f.adapter),prepareOriginalConversationInvocation(raw){
    factories++;if(factoryMode==="decline")return;if(factoryMode==="throw")throw new Error("Synthetic unknown source factory.");
    if(factoryMode==="promise")return Promise.reject(new Error("Synthetic invalid async source factory.")) as never;
    return f.adapter.prepareOriginalConversationInvocation!(raw);
  }};
  const config={admission:{async acquire(owner:HeadlessAutomationOwner){const result=await admission.acquire(owner);await acquireHook?.();return result;}},
    hostIncarnationId:host,registeredClientId:"normal-conversation",getAuthoritativeContext:()=>override??contexts.getStore(),isHostCurrent:()=>open,
    async checkAllowed(scope:unknown){assert.deepEqual(Object.keys(scope as object).sort(),["runtime","source"]);return f.state.current;}};
  const options={source,readSource:()=>source,readAdmission:()=>configured?config:undefined};
  const normal=composeOrdinaryConversationInvocation(options);
  const run=<T>(callback:()=>T)=>contexts.run(initial,callback);
  const invoke=(raw:ConversationTurnInvocationRequest={...request(),dispatchFence:f.permission})=>run(()=>normal.port.invokeConversationTurn(raw));
  const external:HeadlessAutomationOwner={...initial,hostIncarnationId:host,registeredClientId:"other",automationId:randomUUID(),isCurrent:()=>true};
  t.after(async()=>{await normal.observeOriginalSettlement?.();db?.close();});
  return{...f,documents,normal,source,config,options,admission,external,invoke,run,initial,factories:()=>factories,
    actor(value:typeof override){override=value;},open(value:boolean){open=value;},acquireHook(value:typeof acquireHook){acquireHook=value;},
    factoryMode(value:typeof factoryMode){factoryMode=value;}};
}
for(const sqlite of [false,true])test(`${sqlite?"SQLite":"memory"}: normal conversation holds the original native lifetime after reply`,async t=>{
  const f=await fixture(t,sqlite);assert.equal((await f.invoke()).status,"completed");assert.equal(f.state.starts,1);
  assert.equal(await f.normal.observeOriginalSettlement!(),false);assert.equal((await f.admission.acquire(f.external)).kind,"busy");
  f.state.native=true;await f.reconciler.reconcileNow();assert.equal(await f.normal.observeOriginalSettlement!(),true);
  const next=await f.admission.acquire(f.external);assert.equal(next.kind,"admitted");if(next.kind==="admitted")await next.lease.retire();
});
test("a competing call refuses before original factory, lazy/model lookup or native preparation",async t=>{
  const f=await fixture(t),other=await f.admission.acquire(f.external);assert.equal(other.kind,"admitted");
  assert.equal((await f.invoke()).status,"unavailable");assert.equal(f.factories(),0);assert.equal(f.state.gets+f.state.prepares,0);
  if(other.kind==="admitted")await other.lease.retire();assert.equal((await f.invoke()).status,"completed");
});
for(const field of ["principalId","organizationId"] as const)test(`held acquisition cannot change ${field} before original entry`,async t=>{
  const f=await fixture(t);f.acquireHook(()=>f.actor({...f.initial,[field]:"changed"}));
  assert.equal((await f.invoke()).status,"unavailable");assert.equal(f.factories(),0);assert.equal(f.state.starts,0);
  assert.equal(await f.normal.observeOriginalSettlement!(),true);
});
test("permission withdrawal during original lookup denies native entry and preserves known cleanup",async t=>{
  const f=await fixture(t);f.state.hook=stage=>{if(stage==="lookup")f.state.current=false;};
  assert.equal((await f.invoke()).status,"unavailable");assert.equal(f.state.starts,0);assert.equal(await f.normal.observeOriginalSettlement!(),true);
});
test("held native reply and outer permission frame retain shared capacity",async t=>{
  const f=await fixture(t),entered=defer(),held=defer();f.state.native=true;
  f.state.hook=async stage=>{if(stage==="read"){entered.release();await held.promise;}};
  const pending=f.invoke();await entered.promise;
  try{assert.equal(await f.normal.observeOriginalSettlement!(),false);assert.equal((await f.admission.acquire(f.external)).kind,"busy");}
  finally{held.release();}assert.equal((await pending).status,"completed");assert.equal(await f.normal.observeOriginalSettlement!(),true);
});
test("native permission withdrawal withholds the response and cannot retire live work",async t=>{
  const f=await fixture(t);f.state.hook=stage=>{if(stage==="read")f.state.current=false;};
  const value=await f.invoke();assert.equal(value.status,"unavailable");assert.doesNotMatch(JSON.stringify(value),/Synthetic reply/);
  assert.equal(await f.normal.observeOriginalSettlement!(),false);f.state.native=true;await f.reconciler.reconcileNow();
  assert.equal(await f.normal.observeOriginalSettlement!(),true);
});
for(const mode of ["decline","throw","promise"] as const)test(`${mode} source factory runs under the reserved lane and unknowns stay held`,async t=>{
  const f=await fixture(t);f.factoryMode(mode);assert.equal((await f.invoke()).status,"unavailable");assert.equal(f.factories(),1);
  assert.equal(f.state.starts,0);assert.equal(await f.normal.observeOriginalSettlement!(),mode==="decline");
  if(mode!=="decline")assert.equal((await f.admission.acquire(f.external)).kind,"busy");
});
test("lost original native ACK remains reserved through same-work Cancel and physical proof",async t=>{
  const f=await fixture(t);f.state.mode="lost-ack";assert.equal((await f.invoke()).status,"failed");
  await f.reconciler.cancelAndReconcile();assert.equal(f.state.cancels,1);assert.equal(await f.normal.observeOriginalSettlement!(),false);
  f.state.native=true;await f.reconciler.reconcileNow();assert.equal(await f.normal.observeOriginalSettlement!(),true);assert.equal(f.state.generic,0);
});
test("ordinary calls use host authority without a delegated fence; default behavior stays available",async t=>{
  const raw=await fixture(t,false,false);assert.equal((await raw.invoke(request())).status,"completed");assert.equal(raw.normal.selected,false);
  const other=await raw.admission.acquire(raw.external);assert.equal(other.kind,"admitted");if(other.kind==="admitted")await other.lease.retire();
  const f=await fixture(t);assert.equal((await f.invoke(request())).status,"completed");assert.equal(f.factories(),1);assert.equal(f.state.starts,1);
  const denied=await fixture(t);denied.state.current=false;assert.equal((await denied.invoke(request())).status,"unavailable");assert.equal(denied.factories(),0);
});
test("the host Boolean cannot use an active constructor hook to admit a call",async t=>{
  const f=await fixture(t);let hooks=0;const invalid=Promise.resolve(true);Object.defineProperty(invalid,"constructor",{get(){hooks++;throw new Error("No constructor hook.");}});
  f.config.isHostCurrent=()=>invalid as never;
  assert.equal((await f.invoke()).status,"unavailable");assert.equal(hooks,0);assert.equal(f.factories(),0);
});

async function composedFixture(t: TestContext, sqlite: boolean) {
  const f = await fixture(t, sqlite), at = "2026-12-08T00:00:00.000Z", workspaceId = createWorkspaceId("workspace.source");
  const options = {rootDir: ".", documents: f.documents, now: () => at};
  const conversations = createLocalConversationRepositoryAdapters(options), execution = createLocalExecutionRunRepositoryAdapters(options);
  const compositions = createLocalAssetCompositionPlanRepositoryAdapter(options), plans = createLocalExecutionPlanRepositoryAdapter(options);
  const readiness = createLocalRuntimeReadinessBindingRepositoryAdapter(options);
  const source = request().source, stamps = {createdAt: at, updatedAt: at}, lifecycle = {...stamps, blockers: [], diagnostics: [], provenance: []};
  const compositionPlanId = normalizeAssetCompositionPlanId(source.sourceCompositionPlanId), readinessBindingId = normalizeRuntimeReadinessBindingId(source.sourceRuntimeReadinessBindingId);
  const planId = normalizeExecutionPlanId(source.sourceExecutionPlanId), adapterId = normalizeExecutionAdapterReferenceId("adapter.source");
  const sessionId = normalizeConversationSessionId(source.conversationSessionId), approvalId = normalizeExecutionApprovalId(source.executionApprovalId);
  const runtimeId = normalizeExecutionRuntimeReferenceId(source.runtimeReferenceId);
  const selection = {targetWorkspaceId: workspaceId, projectionId: normalizeEffectiveAssetProjectionId("projection.source")};
  await compositions.saveAssetCompositionPlanRecord({...stamps, planId: compositionPlanId, targetWorkspaceId: workspaceId,
    name: "Synthetic composition", status: "draft", selectedProjections: [selection],
    nodes: [{...stamps, nodeId: normalizeAssetCompositionNodeId("node.source"), targetWorkspaceId: workspaceId,
      selectedProjection: selection, role: "ui-surface", status: "planned", requiredCapabilities: [],
      providedCapabilities: [{kind: "text-output", key: "text-output"}], diagnostics: [], blockers: []}],
    relationships: [], compatibilityDiagnostics: [], blockers: [], provenance: [],
    planningSummary: {totalNodes: 1, compatibleNodeCount: 1, blockedNodeCount: 0, conflictedNodeCount: 0,
      missingDependencyCount: 0, staleProjectionCount: 0, unsupportedCount: 0, totalRelationships: 0,
      compatibleRelationshipCount: 0, blockedRelationshipCount: 0, planningReadiness: "ready"}});
  await readiness.saveRuntimeReadinessBindingRecord({...lifecycle, readinessBindingId, targetWorkspaceId: workspaceId,
    compositionPlanId, status: "ready-for-setup", requirements: [], providerCandidates: [], bindingCandidates: [], bindings: []});
  await plans.saveExecutionPlan({...lifecycle, id: planId, workspaceId, sourceCompositionPlanId: compositionPlanId,
    sourceRuntimeReadinessBindingId: readinessBindingId, sourceReadinessStatus: "ready-for-setup", status: "ready-for-review",
    steps: [], dependencies: [], inputs: [], outputs: [], safetyGates: [], resourceEstimates: [],
    adapterReferences: [{id: adapterId, kind: "provider-capability", status: "available-by-readiness", capabilityKind: "text-generation",
      sourceRuntimeReadinessBindingId: readinessBindingId, label: "Synthetic adapter", blockers: [], diagnostics: []}]});
  await execution.executionRuntimeReferenceRepository.saveExecutionRuntimeReference({id: runtimeId, workspaceId,
    sourceExecutionPlanAdapterReferenceId: adapterId, sourceRuntimeReadinessBindingId: readinessBindingId,
    runtimeKind: "python-sidecar", capabilityKind: "text-generation", selectedModelRecordId: "model.source",
    label: "Synthetic runtime", status: "supported", blockers: [], diagnostics: []});
  await execution.executionApprovalRepository.saveExecutionApproval({...lifecycle, id: approvalId, workspaceId,
    sourceExecutionPlanId: planId, conversationSessionId: sessionId, approvalKind: "conversation-session-execution",
    approvalStatus: "granted", label: "Synthetic approval", runtimeReferenceId: runtimeId,
    sourcePlanRevision: at, sourceReadinessRevision: at, grantedAt: at});
  await conversations.conversationSessionRepository.saveConversationSession({...lifecycle, id: sessionId, workspaceId,
    sourceExecutionPlanId: planId, sourceCompositionPlanId: compositionPlanId, sourceRuntimeReadinessBindingId: readinessBindingId,
    status: "approved", systemLabel: "Synthetic conversation", executionApprovalId: approvalId,
    executionApprovalStatus: "granted", runtimeReferenceId: runtimeId, turnIds: []});
  const services = composeConversationExecutionServices({...conversations, ...execution, executionPlanRepository: plans,
    runtimeReadinessBindingRepository: readiness, assetCompositionPlanRepository: compositions,
    adapterCatalog: {async resolveForRuntime() {return {status: "supported", adapterId: "python-runtime.conversation-text-generation.v1",
      capabilityKind: "text-generation", capabilities: {progress: false, cancellation: false}};}},
    runtimeGuard: {async getRuntimeStatus() {return "ready";}}, invocationPort: f.source, ordinaryConversationAdmission: f.config,
    hostCapabilities: {submitTurn: "supported", cancelTurn: "unsupported", retryTurn: "unsupported", streaming: false}, now: () => at});
  let operation = 0;
  return {...f, services, submit: () => f.run(() => services.submitTurn.execute({workspaceId, conversationSessionId: sessionId,
    text: "Synthetic application question", operationId: `application.${++operation}`}))};
}
for (const sqlite of [false, true]) test(`${sqlite ? "SQLite" : "memory"}: shared application composition admits ordinary Submit with current authority`, async t => {
  const f = await composedFixture(t, sqlite), other = await f.admission.acquire(f.external); assert.equal(other.kind, "admitted");
  try {
    await f.submit(); assert.equal(f.factories(), 0); assert.equal(f.state.starts, 0);
    if (other.kind === "admitted") await other.lease.retire();
    const result = await f.submit(); assert.equal(result.kind, "success"); assert.equal(f.state.starts, 1);
    assert.equal(await f.services.observeOriginalConversationSettlement!(), false);
    f.state.native = true; await f.reconciler.reconcileNow(); assert.equal(await f.services.observeOriginalConversationSettlement!(), true);
    f.state.current = false; await f.submit(); assert.equal(f.state.starts, 1);
  } finally {if (other.kind === "admitted") await other.lease.retire(); f.state.native = true; await f.reconciler.reconcileNow();
    await f.services.observeOriginalConversationSettlement!();}
});
