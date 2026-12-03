import {isDeepStrictEqual,types} from "node:util";
import type {SystemBuildArtifactPort} from "../../../application/ports/system-build";
import type {HeadlessOperationScope} from "../../../application/ports/system-builder";
import {ApproveSystemReleaseUseCase} from "../../../application/use-cases/system-build/system-build-use-cases";
import {createStructuredSystemBuildRepository} from "../../../adapters/persistence/system-build";
import {createSha256SystemBuildHasher} from "../../../adapters/storage/system-build";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {readSystemReleaseRecordDigest,type OwnedSystemReleases,type SystemReleaseEffect} from "../../../adapters/persistence/system-builder/createStructuredHeadlessSystemReleaseStore";
import {canonicalizeSystemBuildValue} from "../../../application/services/system-build";
import type {SystemRelease} from "../../../contracts/system-build";
import {readHeadlessSystemReleaseReference,readHeadlessPlanStepResult,type HeadlessSystemReleaseReference,type HeadlessPlanStepRequest} from "../../../contracts/headless";
import {captureHeadlessAssetPlanningMethod as capture} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {createOwnedSystemReleaseReviewValidation,type HeadlessSystemReleasePlanPolicy,type ResolveSystemReleasePreparation} from "./headlessSystemReleasePlans";
import {isHeadlessReadCurrent} from "./headlessReadCurrent";
import type {prepareStructuredHeadlessPlanStepWithSystemReleases} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore";

/** Original loaded storage, selected only for the supplied actual owner. No lazy
 * initializer, ambient metadata transaction or artifact write is permitted. */
export type OwnedSystemReleaseArtifactReader=(owner:StructuredDocumentStore,scope:Readonly<Pick<HeadlessOperationScope,"organizationId"|"workspaceId">>)=>Pick<SystemBuildArtifactPort,"readVerified">;
export function composeOwnedHeadlessSystemReleases(options:{
  readonly authorize:HeadlessSystemReleasePlanPolicy;readonly getPreparation:ResolveSystemReleasePreparation;
  readonly artifactsForOwner:OwnedSystemReleaseArtifactReader;readonly now?:()=>string;
}):OwnedSystemReleases {
  if(!options||typeof options!=="object"||types.isProxy(options))throw Error("Original release owners are unavailable.");
  const timeOption=Object.getOwnPropertyDescriptor(options,"now");
  const policy=capture<HeadlessSystemReleasePlanPolicy>(options,"authorize"),getPreparation=capture<ResolveSystemReleasePreparation>(options,"getPreparation"),
    getArtifacts=capture<OwnedSystemReleaseArtifactReader>(options,"artifactsForOwner"),
    getTime=!timeOption||"value" in timeOption&&timeOption.value===undefined?()=>new Date().toISOString():capture<()=>string>(options,"now");
  if(!policy||!getPreparation||!getArtifacts||!getTime)throw Error("Original release owners are unavailable.");
  const hasher=createSha256SystemBuildHasher();
  // Capture the complete immutable body synchronously before any subsequent
  // policy wait. Keep private lock/facet data out of receipts and replies.
  function captureRecord(record:SystemRelease){
    const recordDigest=readSystemReleaseRecordDigest(hasher.digest(canonicalizeSystemBuildValue(record))),
      reference=readHeadlessSystemReleaseReference({workspaceId:record.targetWorkspaceId,systemId:record.systemId,revisionId:record.systemRevisionId,
        buildId:record.sourceBuildId,releaseId:record.releaseId,lockDigest:record.lockDigest,releaseDigest:record.releaseDigest});
    return Object.freeze({reference:Object.freeze(reference),recordDigest,approvedBy:record.approvedBy});
  }
  const now=()=>{const value:unknown=getTime();if(types.isPromise(value))void Promise.prototype.then.call(value,undefined,()=>{});
    if(typeof value!=="string"||!Number.isFinite(Date.parse(value))||new Date(value).toISOString()!==value)throw Error("Release timestamp is unavailable.");return value;};
  const ports=(owner:StructuredDocumentStore,effect:SystemReleaseEffect,current:()=>boolean)=>{
    const {target,request}=effect,{scope}=target;
    if(owner.organizationId!==undefined||owner.runInOwnedTransaction!==undefined||request.input.workspaceId!==scope.workspaceId||!isHeadlessReadCurrent(current))throw Error("Release transaction is unavailable.");
    const documents=owner.forOrganization(scope.organizationId);if(documents.organizationId!==scope.organizationId)throw Error("Release partition is unavailable.");
    const repository=createStructuredSystemBuildRepository(documents);
    const allowed=async()=>isHeadlessReadCurrent(current)&&await policy(owner,request,scope,request.input.requiredScopes)===true&&isHeadlessReadCurrent(current);
    const validate=()=>createOwnedSystemReleaseReviewValidation(policy,getPreparation,current)(documents,target,[request],owner);
    const protect=async()=>{if(!await allowed())throw Error("Release permission ended.");};
    return {repository,allowed,validate,protect,scope,request};
  }
  const owners:OwnedSystemReleases={
    async validate(owner,effect,current){
      const p=ports(owner,effect,current);
      if(!await p.allowed()||await p.validate()!==true||!isHeadlessReadCurrent(current))return false;
      return !await p.repository.readRelease(p.scope.workspaceId,p.request.input.releaseId)&&await p.allowed();
    },
    async publish(owner,effect,current){
      const p=ports(owner,effect,current),{scope,request}=p,t=request.input;
      if(!await p.allowed()||await p.validate()!==true||!isHeadlessReadCurrent(current))return;
      if(await p.repository.readRelease(scope.workspaceId,t.releaseId)||!await p.allowed())return;
      const selected=getArtifacts(owner,Object.freeze({organizationId:scope.organizationId,workspaceId:scope.workspaceId})),
        readVerified=capture<SystemBuildArtifactPort["readVerified"]>(selected,"readVerified");
      if(types.isPromise(selected))void Promise.prototype.then.call(selected,undefined,()=>{});
      if(!readVerified)throw Error("Original release artifacts are unavailable.");
      const artifacts:SystemBuildArtifactPort={async putImmutable(){throw Error("Release publication cannot create artifact bytes.");},
        async readVerified<T>(workspaceId:Parameters<SystemBuildArtifactPort["readVerified"]>[0],descriptor:Parameters<SystemBuildArtifactPort["readVerified"]>[1]){
          if(workspaceId!==scope.workspaceId)throw Error("Release artifact scope changed.");await p.protect();
          const result=await readVerified<T>(workspaceId,descriptor);await p.protect();return result;
        }};
      let produced:ReturnType<typeof captureRecord>|undefined;
      const repository={...p.repository,
        async readBuild(workspaceId:Parameters<typeof p.repository.readBuild>[0],buildId:Parameters<typeof p.repository.readBuild>[1]){
          if(workspaceId!==scope.workspaceId||buildId!==t.buildId)throw Error("Release source changed.");await p.protect();
          const result=await p.repository.readBuild(workspaceId,buildId);await p.protect();return result;
        },async saveRelease(release:Parameters<typeof p.repository.saveRelease>[0]){
          await p.protect();
          if(await p.validate()!==true||release.targetWorkspaceId!==scope.workspaceId||release.systemId!==t.systemId||release.systemRevisionId!==t.revisionId||
              release.sourceBuildId!==t.buildId||release.releaseId!==t.releaseId||release.releaseDigest!==t.releaseDigest||release.lockDigest!==t.lockDigest||
              release.approvedBy!==scope.principalId||!isDeepStrictEqual(release.compatibility,t.compatibility))throw Error("Release source changed.");
          if(await p.repository.readRelease(scope.workspaceId,t.releaseId))throw Error("An earlier release cannot be adopted.");
          await p.protect();const result=await p.repository.saveRelease(release);produced=captureRecord(result);await p.protect();return result;
        }};
      const original=new ApproveSystemReleaseUseCase(repository,artifacts,hasher,now);
      const result=await original.execute({workspaceId:scope.workspaceId,buildId:t.buildId,expectedLockDigest:t.lockDigest,releaseId:t.releaseId,actorId:scope.principalId});
      if(!result.ok||!produced||!await p.allowed())return;
      return Object.freeze({reference:produced.reference,recordDigest:produced.recordDigest});
    },
    async readCommitted(owner,effect,reference,current){
      const p=ports(owner,effect,current);if(!await p.allowed())return;
      const t=p.request.input;
      if(!isDeepStrictEqual(reference,readHeadlessSystemReleaseReference({workspaceId:p.scope.workspaceId,systemId:t.systemId,revisionId:t.revisionId,
        buildId:t.buildId,releaseId:t.releaseId,lockDigest:t.lockDigest,releaseDigest:t.releaseDigest})))return;
      const record=await p.repository.readRelease(p.scope.workspaceId,reference.releaseId);if(!record)return;
      const actual=captureRecord(record);
      if(actual.approvedBy!==p.scope.principalId||!isDeepStrictEqual(actual.reference,reference)||!await p.allowed()||!isHeadlessReadCurrent(current))return;
      return actual.recordDigest;
    },
  };return Object.freeze(owners);
}

type PreparedRelease=NonNullable<Awaited<ReturnType<typeof prepareStructuredHeadlessPlanStepWithSystemReleases>>>;
/** Original result correlation and current disclosure; no new route or tool. */
export async function runPreparedHeadlessSystemRelease(options:{readonly prepared:PreparedRelease;readonly request:HeadlessPlanStepRequest;readonly canUse:(owner?:StructuredDocumentStore)=>Promise<boolean>}) {
  const {prepared,request}=options,canUse=capture<NonNullable<typeof options.canUse>>(options,"canUse"),check=capture<()=>boolean>(prepared,"isCurrent"),
    publish=capture<PreparedRelease["publishIfCurrent"]>(prepared,"publishIfCurrent"),forbidden={result:{ok:false,code:"headless.forbidden"}} as const;
  let live=true;const current=()=>live=live&&isHeadlessReadCurrent(check);
  const allowed=async(owner?:StructuredDocumentStore)=>{try{if(!current()||!canUse||await canUse(owner)!==true||!current())return live=false;return true;}catch{return live=false;}};
  if(!publish||!await allowed())return forbidden;
  if(request.transient||!isDeepStrictEqual(request.input,{hostIncarnationId:prepared.effect.target.hostIncarnationId,workspaceId:prepared.effect.target.scope.workspaceId,
    fingerprint:prepared.effect.target.fingerprint,approvalRevision:prepared.effect.approvalRevision,step:prepared.effect.step}))return forbidden;
  const outcome=await prepared.run();if(!await allowed())return forbidden;
  if(outcome.kind!=="committed"&&outcome.kind!=="replayed") {
    const code=outcome.kind==="denied"?"headless.forbidden":outcome.kind==="stale"?"headless.stale-revision":outcome.kind==="capacity"?"headless.operation-capacity":
      outcome.kind==="key-expired"?"headless.idempotency-expired":"headless.operation-unconfirmed";
    return {result:{ok:false,code}} as const;
  }
  const {fingerprint,approvalRevision,step}=request.input,result=readHeadlessPlanStepResult({ok:true,value:{kind:outcome.kind,operation:"systems.approve-release",reference:outcome.reference,
    fingerprint,approvalRevision,step,expiresAt:prepared.expiresAt}},request.input,{allowLocalFileSave:false,allowSystemReleases:true});
  const grant=Object.freeze({authorize:allowed,isCurrent:current});
  return result.ok?{result,publishIfCurrent:(send:()=>boolean)=>publish(send,grant)}:{result};
}
