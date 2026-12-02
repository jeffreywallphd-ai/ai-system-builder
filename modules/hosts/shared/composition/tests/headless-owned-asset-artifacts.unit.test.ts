import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import test from "node:test";
import type {AssetImplementationArtifactPort} from "../../../../application/ports/asset-implementation";
import {createInMemoryStructuredDocumentStore, type StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createOrganizationId} from "../../../../contracts/organization";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {normalizeAssetImplementationArtifactId, normalizeSha256Digest} from "../../../../contracts/asset-implementation";
import {captureHeadlessAssetArtifactConfiguration, captureHeadlessAssetArtifactSource} from "../headlessAssetDraftArtifacts";
import {captureHeadlessAssetDraftConfiguration, captureHeadlessAssetDraftTransitionConfiguration, composeOwnedHeadlessAssetDraftChanges} from "../headlessAssetDraftChanges";
import {composeOwnedHeadlessAssetDraftTransitions} from "../headlessAssetDraftTransitions";
import {draftFixture, organizationId, workspaceId, host, at} from "../../../../application/use-cases/asset/tests/headless-asset-draft-fixture";
import {createLocalWorkspaceRepository} from "../../../../adapters/persistence/workspace";
import {PrepareHeadlessAssetDraftTransitionUseCase} from "../../../../application/use-cases/asset/headless-asset-draft-transition.use-case";
import {HEADLESS_CONTRACT_VERSION} from "../../../../contracts/headless";
import {createStructuredHeadlessAssetDraftChangeStore, type AssetDraftChangeEffect} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessAssetDraftChangeStore";
import {createStructuredHeadlessAssetDraftTransitionStore, type AssetDraftTransitionEffect} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessAssetDraftTransitionStore";

const scope = {organizationId:createOrganizationId("owned-artifacts"),workspaceId:createWorkspaceId("owned-artifacts-workspace")};
const descriptor = {artifactId:normalizeAssetImplementationArtifactId("artifact.synthetic"),kind:"source" as const,
  digest:normalizeSha256Digest("sha256:" + "a".repeat(64)),mediaType:"application/json",sizeBytes:1};
function artifactPort(counter: {calls:number}): AssetImplementationArtifactPort {
  const original: AssetImplementationArtifactPort = {
    async putImmutable() {assert.equal(this,original);counter.calls++;return descriptor;},
    async readVerified<T>() {assert.equal(this,original);counter.calls++;return new Uint8Array([1]) as T;},
  }; return original;
}
const write = {workspaceId:scope.workspaceId,kind:"source" as const,mediaType:"application/json",content:"x"};

test("legacy static artifact methods retain their original receiver and captured implementation", async () => {
  const counter={calls:0}, original=artifactPort(counter);
  const selected=captureHeadlessAssetArtifactConfiguration({assetDraftArtifacts:original});assert.ok(selected);
  original.putImmutable=async () => {throw new Error("The replacement method must not run.");};
  const captured=selected.forOwner(createInMemoryStructuredDocumentStore(),scope);
  assert.deepEqual(await captured.putImmutable(write),descriptor);assert.equal(counter.calls,1);
});

test("factory captures its receiver, exact supplied owner, minimal frozen scope and returned methods", async () => {
  const counter={calls:0}, original=artifactPort(counter),owner=createInMemoryStructuredDocumentStore();let invoked=0;
  const options={assetDraftArtifactsForOwner(actual:StructuredDocumentStore, selected:typeof scope) {
    assert.equal(this,options);assert.equal(actual,owner);assert.deepEqual(selected,scope);
    assert.deepEqual(Object.keys(selected).sort(),["organizationId","workspaceId"]);assert.ok(Object.isFrozen(selected));invoked++;return original;
  }};
  const source=captureHeadlessAssetArtifactConfiguration(options);assert.ok(source);assert.equal(invoked,0);
  options.assetDraftArtifactsForOwner=() => {throw new Error("A changed factory must not run.");};
  const selected=source.forOwner(owner,scope);assert.equal(invoked,1);
  original.putImmutable=async () => {throw new Error("A changed returned method must not run.");};
  assert.deepEqual(await selected.putImmutable(write),descriptor);assert.equal(counter.calls,1);
});

test("an explicit invalid, throwing or malformed factory never borrows the static port", () => {
  const counter={calls:0}, ambient=artifactPort(counter);let traps=0;
  const proxy=new Proxy({}, {get(){traps++;throw new Error("Proxy access is forbidden.");},getOwnPropertyDescriptor(){traps++;throw new Error("Proxy reflection is forbidden.");}});
  for (const value of [undefined,null,1,new Proxy(() => ambient,{apply(){traps++;return ambient;}})])
    assert.equal(captureHeadlessAssetArtifactConfiguration({assetDraftArtifacts:ambient,assetDraftArtifactsForOwner:value}),undefined);
  const accessor={assetDraftArtifacts:ambient,get assetDraftArtifactsForOwner(){traps++;return () => ambient;}};
  assert.equal(captureHeadlessAssetArtifactConfiguration(accessor),undefined);
  for (const value of [undefined,null,[],{},Promise.resolve(ambient),proxy,{putImmutable:ambient.putImmutable},
    {get putImmutable(){traps++;return ambient.putImmutable;},readVerified:ambient.readVerified}]) {
    const source=captureHeadlessAssetArtifactConfiguration({assetDraftArtifacts:ambient,assetDraftArtifactsForOwner:() => value});assert.ok(source);
    assert.throws(() => source.forOwner(createInMemoryStructuredDocumentStore(),scope));
  }
  const source=captureHeadlessAssetArtifactConfiguration({assetDraftArtifacts:ambient,assetDraftArtifactsForOwner(){throw new Error("Synthetic factory failure.");}});assert.ok(source);
  assert.throws(() => source.forOwner(createInMemoryStructuredDocumentStore(),scope),/Synthetic factory failure/);
  assert.equal(counter.calls,0);assert.equal(traps,0);
});

test("factory presence alone cannot enable either private capability and malformed captured sources fail closed", () => {
  const original=artifactPort({calls:0}), options={assetDraftDefinitionScope:"organization",assetDraftArtifactsForOwner:() => original};
  assert.equal(captureHeadlessAssetDraftConfiguration(options),undefined);
  assert.equal(captureHeadlessAssetDraftTransitionConfiguration(options),undefined);
  assert.ok(captureHeadlessAssetDraftConfiguration({...options,allowAssetDraftChanges:true}));
  assert.equal(captureHeadlessAssetDraftTransitionConfiguration({...options,allowAssetDraftChanges:true}),undefined);
  assert.throws(() => captureHeadlessAssetArtifactSource({...original,forOwner:undefined}));
});

test("original draft Save and review use only the supplied owner factory; later denial starts no artifact work", async () => {
  const f=await draftFixture(),rootDirectory="synthetic-owned-artifact-root";
  await createLocalWorkspaceRepository({documents:f.documents,rootDirectory}).saveWorkspace({workspaceId,organizationId,
    displayName:"Synthetic owned draft",status:"active",createdAt:at,updatedAt:at});
  const authority={organizationId,workspaceId,principalId:f.authority.context.principalId,registeredClientId:f.authority.clientId};
  let active:StructuredDocumentStore|undefined, factories=0;
  const documents:StructuredDocumentStore={...f.rootDocuments,runInOwnedTransaction: (visit,beforeCommit) =>
    f.rootDocuments.runInOwnedTransaction!(async owner => {active=owner;try{return await visit(owner);}finally{active=undefined;}},beforeCommit)};
  const source=captureHeadlessAssetArtifactConfiguration({assetDraftArtifactsForOwner(owner:StructuredDocumentStore, selected:typeof scope) {
    assert.equal(owner,active);assert.deepEqual(selected,{organizationId,workspaceId});factories++;return f.artifacts;
  }});assert.ok(source);
  const policy=async (owner:StructuredDocumentStore) => owner===active && f.state.current && f.state.allowed;
  const changes=composeOwnedHeadlessAssetDraftChanges(rootDirectory,source,"organization",policy,() => Date.parse(at));
  const prepared=await f.compiler.execute(f.request(f.changes[0]),f.authority);assert.ok(prepared.ok);
  const request={...prepared.prepared.request,input:{...prepared.prepared.request.input,sourceFingerprint:prepared.prepared.sourceFingerprint}};
  const target={hostIncarnationId:host,scope:authority,fingerprint:createHash("sha256").update(JSON.stringify(request)).digest("hex")};
  const effect:AssetDraftChangeEffect={target,request,step:1,approvalRevision:2};
  const controls={authorize:policy,fence:async () => true,isCurrent:() => f.state.current};
  const saved=await createStructuredHeadlessAssetDraftChangeStore(documents,effect,changes,controls,() => Date.parse(at)).run();
  assert.ok(saved.kind==="committed" && saved.reference.kind==="studio");assert.ok(factories>=2);
  const raw={version:HEADLESS_CONTRACT_VERSION,operation:"assets.transition-draft",input:{hostIncarnationId:host,workspaceId,idempotencyKey:randomUUID(),
    change:{kind:"review-studio",draftId:saved.reference.draftId,expectedRevision:saved.reference.revision}}};
  const review=await new PrepareHeadlessAssetDraftTransitionUseCase(f.dependencies).execute(raw,f.authority);assert.ok(review.ok);
  const transitionRequest={...review.prepared.request,input:{...review.prepared.request.input,sourceFingerprint:review.prepared.sourceFingerprint}};
  const transition:AssetDraftTransitionEffect={target:{...target,fingerprint:createHash("sha256").update(JSON.stringify(transitionRequest)).digest("hex")},
    request:transitionRequest,step:1,approvalRevision:2};
  const transitions=composeOwnedHeadlessAssetDraftTransitions(rootDirectory,source,"organization",policy,() => Date.parse(at));
  const reviewed=await createStructuredHeadlessAssetDraftTransitionStore(documents,transition,transitions,controls,() => Date.parse(at)).run();
  assert.ok(reviewed.kind==="committed" && reviewed.reference.draftStatus==="reviewed");
  const before=factories;f.state.allowed=false;
  assert.equal((await createStructuredHeadlessAssetDraftTransitionStore(documents,transition,transitions,controls,() => Date.parse(at)).run()).kind,"denied");
  assert.equal(factories,before);
});
