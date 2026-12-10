import assert from "node:assert/strict";
import {test} from "node:test";
import {AsyncLocalStorage} from "node:async_hooks";
import {randomUUID} from "node:crypto";
import type {ApplicationRequestContext} from "../../../../application/ports";
import type {PrepareTrainingDatasetFromArtifactsUseCaseDependencies} from "../../../../application/use-cases/prepare-training-dataset-from-artifacts.use-case";
import {originalAdmittedDatasetFixture} from "../../../../application/use-cases/tests/fixtures/original-admitted-dataset.fixture";
import {originalDelegatedConversationFixture} from "../../../../application/use-cases/conversations/tests/original-delegated-conversation.fixture";
import {composeOrdinaryDatasetPreparation} from "../composeOrdinaryDatasetPreparation";
import {composeOrdinaryConversationInvocation} from "../composeOrdinaryConversationInvocation";
import {composeDeferredSystemOperationNativePorts} from "../headlessSystemOperationRoot";
import type {HeadlessSystemOperationNativePorts} from "../headlessSystemOperationHost";
import {createTrustedSystemDeploymentRuntimeAdapter} from "../../../../adapters/runtime/system-deployment/createTrustedSystemDeploymentRuntimeAdapter";
import {isHeadlessHostIncarnationId} from "../../../../contracts/headless";
import {createOrganizationId} from "../../../../contracts/organization";

test("configured provided-row source keeps its original actor frame without taking another reservation",{timeout:10000},async t=>{
  const f=await originalAdmittedDatasetFixture(t),contexts=new AsyncLocalStorage<ApplicationRequestContext>();
  const host=randomUUID();assert.ok(isHeadlessHostIncarnationId(host));let acquires=0,current=f.context;
  const configuration={hostIncarnationId:host,registeredClientId:"synthetic-chat",getAuthoritativeContext:()=>contexts.getStore()??current,
    isHostCurrent:()=>true,admission:{async acquire(){acquires++;assert.fail("The original chat already owns this lane.");}}};
  // Reuse the controlled original fixture's source/byte services. These are
  // private test records, not a product reflection or execution mechanism.
  const keys=["storageBindings","storage","artifactCatalog","taskPowerLifecycle","sourceIntegrityHasher",
    "datasetQualityPolicyProvider","runtimeCapabilityGuard"];
  const preparation=Object.fromEntries(keys.map(key=>[key,Object.getOwnPropertyDescriptor(f.useCase,key)?.value])) as unknown as PrepareTrainingDatasetFromArtifactsUseCaseDependencies;
  const feature=composeOrdinaryDatasetPreparation({preparation:{...preparation,runtimeTaskRegistry:f.registry,taskReconciler:f.reconciler},
    workspaceRepository:{async readWorkspace(workspaceId){return {workspaceId,organizationId:f.context.organizationId,status:"active"} as never;}},
    workspaceAuthorization:{async authorizeWorkspaceOperation(){}},readOrdinaryAdmission:()=>configuration});
  const original=contexts.run(f.context,()=>feature.prepareOriginalHeadlessDataset(f.command(),f.context,f.admission));assert.ok(original);
  assert.equal(f.calls.start+f.calls.prepare+f.calls.bytes,0);assert.equal(await original.isSettled(),false);
  assert.equal((await original.invoke()).ok,true);f.reconciler.stopObservation();assert.equal(f.calls.start,1);assert.equal(acquires,0);
  assert.equal(await original.isSettled(),false);await f.finish();assert.equal(await original.isSettled(),true);
  current={...f.context,principalId:"another-actor"};const before={...f.calls};
  assert.equal(await original.isSettled(),true);assert.deepEqual(f.calls,before,"Completion never rechecks actor authority or reads status.");
  assert.equal(feature.prepareOriginalHeadlessDataset(f.command(),f.context,f.admission),undefined,"Foreign supplied actor cannot prepare.");
  assert.equal(acquires,0);
});

test("delegated conversation survives the normal wrapper without recursively acquiring its lane",async()=>{
  const f=originalDelegatedConversationFixture(),host=randomUUID();assert.ok(isHeadlessHostIncarnationId(host));let acquires=0;
  const context={organizationId:createOrganizationId("org.original-conversation"),principalId:"synthetic-actor"};
  const config={hostIncarnationId:host,registeredClientId:"synthetic-chat",getAuthoritativeContext:()=>context,isHostCurrent:()=>true,
    async checkAllowed(){return f.state.allowed;},admission:{async acquire(){acquires++;assert.fail("No second normal admission.");}}};
  const original=composeOrdinaryConversationInvocation({source:f.source,readSource:()=>f.source,readAdmission:()=>config});
  // Keep the actual original application and orchestration. Only its already
  // constructed runtime source is wrapped, as in Desktop composition.
  const dependencies=Object.getOwnPropertyDescriptor(f.orchestrator,"dependencies")?.value;assert.ok(dependencies);
  dependencies.invocationPort=original.port;
  const invocation=f.useCase.prepareOriginalDelegatedConversationInvocation(f.command(),f.delegation);assert.ok(invocation);
  assert.equal(f.calls.invoke+f.calls.prepare,0);assert.equal((await invocation.invoke()).kind,"success");
  assert.equal(f.calls.invoke,1);assert.equal(acquires,0);assert.equal(await invocation.isSettled(),false);
  f.state.physical=true;assert.equal(await invocation.isSettled(),true);const before={...f.calls};f.state.allowed=false;
  assert.equal(await invocation.isSettled(),true);assert.deepEqual(f.calls,before);
});

test("deferred System bridge retains its exact original runtime capability without polling during settlement",async()=>{
  const runtime=createTrustedSystemDeploymentRuntimeAdapter({deploymentProfiles:["local-desktop"]});let reads=0,open=true;
  const source={runtime} as HeadlessSystemOperationNativePorts;
  const deferred=composeDeferredSystemOperationNativePorts(()=>{reads++;return source;},()=>open);assert.equal(reads,0);
  const invocation=deferred.runtime.prepareOriginalSystemRuntimeInvocation?.("cancel",{} as never,{} as never);assert.ok(invocation);
  assert.equal(reads,1);assert.equal(await invocation.isSettled(),false);await invocation.invoke();assert.equal(await invocation.isSettled(),true);
  open=false;assert.equal(await invocation.isSettled(),true);assert.equal(reads,1);
  assert.equal(deferred.runtime.prepareOriginalSystemRuntimeInvocation?.("cancel",{} as never,{} as never),undefined);assert.equal(reads,1);
});

test("deferred System preparation does not convert an original factory exception into known non-entry",()=>{
  const source={runtime:{prepareOriginalSystemRuntimeInvocation(){throw new Error("Synthetic original uncertainty.");}}} as unknown as HeadlessSystemOperationNativePorts;
  const deferred=composeDeferredSystemOperationNativePorts(()=>source,()=>true);
  assert.throws(()=>deferred.runtime.prepareOriginalSystemRuntimeInvocation?.("cancel",{} as never,{} as never),/Synthetic original uncertainty/);
});
