import {createHash} from "node:crypto";
import {isDeepStrictEqual,types} from "node:util";
import type {HeadlessPlanReviewTarget} from "../../../application/ports/system-builder/headless-build-plan-review.port";
import {readHeadlessSystemReleasePlanRequest,readHeadlessSystemReleaseReference,type HeadlessSystemReleasePlanRequest,type HeadlessSystemReleaseReference} from "../../../contracts/headless";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {copyHeadlessAssetPlanningData as copy,captureHeadlessAssetPlanningMethod as capture,freezeHeadlessAssetPlanningData as freeze} from "../../../application/use-cases/asset/headless-asset-planning-data";
import type {StructuredDocumentStore} from "../shared";
import {HEADLESS_RECEIPT_TTL_MS,HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE} from "./createStructuredHeadlessOperationStore";

const RECEIPTS="headless/system-builder/system-release-receipts",COUNTS="headless/system-builder/counts";
const sum=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
export interface SystemReleaseEffect {readonly target:HeadlessPlanReviewTarget;readonly request:HeadlessSystemReleasePlanRequest;readonly step:number;readonly approvalRevision:number;}
export type SystemReleaseRecordDigest=HeadlessSystemReleaseReference["releaseDigest"];
export interface OwnedSystemReleasePublication {readonly reference:HeadlessSystemReleaseReference;readonly recordDigest:SystemReleaseRecordDigest;}
/** Every callback uses this actual transaction. No ambient owner or independent commit. */
export interface OwnedSystemReleases {
  validate(owner:StructuredDocumentStore,effect:SystemReleaseEffect,current:()=>boolean):Promise<boolean>;
  publish(owner:StructuredDocumentStore,effect:SystemReleaseEffect,current:()=>boolean):Promise<OwnedSystemReleasePublication|undefined>;
  readCommitted(owner:StructuredDocumentStore,effect:SystemReleaseEffect,reference:HeadlessSystemReleaseReference,current:()=>boolean):Promise<SystemReleaseRecordDigest|undefined>;
}
/** A synchronous hash value, never a promise, thenable or coercible object. */
export function readSystemReleaseRecordDigest(value:unknown):SystemReleaseRecordDigest{
  if(types.isPromise(value))void Promise.prototype.then.call(value,undefined,()=>{});
  if(typeof value!=="string"||!/^sha256:[a-f0-9]{64}$/.test(value))throw Error("Release record digest is unavailable.");return value as SystemReleaseRecordDigest;
}
function identity(effect:SystemReleaseEffect){const {target,request,step}=effect,s=target.scope;return [s.organizationId,s.workspaceId,s.principalId,s.registeredClientId,target.hostIncarnationId,target.fingerprint,step,request.input.idempotencyKey];}
function matches(reference:HeadlessSystemReleaseReference,effect:SystemReleaseEffect){const v=effect.request.input;return reference.workspaceId===v.workspaceId&&reference.systemId===v.systemId&&reference.revisionId===v.revisionId&&
  reference.buildId===v.buildId&&reference.releaseId===v.releaseId&&reference.lockDigest===v.lockDigest&&reference.releaseDigest===v.releaseDigest;}
function clock(value:number){if(!Number.isSafeInteger(value)||value<0||value>Number.MAX_SAFE_INTEGER-HEADLESS_RECEIPT_TTL_MS)throw Error("Release receipt clock is unavailable.");return value;}
export async function inspectStructuredHeadlessSystemRelease(partition:StructuredDocumentStore,effect:SystemReleaseEffect,now:number){
  if(partition.organizationId!==effect.target.scope.organizationId)throw Error("Release partition is unavailable.");
  const row=await partition.readDocument(RECEIPTS,sum(identity(effect)));if(!row)return {kind:"absent"} as const;
  const value=readStrictPassiveRecord(copy(row.value),["version","identity","fingerprint","approvalRevision","expiresAt","reference","recordDigest"]);
  if(Object.keys(value).length!==7||value.version!==1||value.identity!==sum(identity(effect))||value.fingerprint!==sum(effect.request)||
      typeof value.approvalRevision!=="number"||!Number.isSafeInteger(value.approvalRevision)||value.approvalRevision<1||value.approvalRevision>effect.approvalRevision||
      typeof value.expiresAt!=="number"||!Number.isSafeInteger(value.expiresAt)||value.expiresAt<HEADLESS_RECEIPT_TTL_MS)throw Error("Release receipt is unavailable.");
  const reference=readHeadlessSystemReleaseReference(value.reference),recordDigest=readSystemReleaseRecordDigest(value.recordDigest);if(!matches(reference,effect))throw Error("Release receipt scope is unavailable.");
  return value.expiresAt<=clock(now)?{kind:"expired"} as const:{kind:"committed",reference,recordDigest,expiresAt:value.expiresAt} as const;
}
/** Original release metadata, causal receipt and shared count commit together.
 * Content-address existence never establishes ownership of an earlier action. */
export function createStructuredHeadlessSystemReleaseStore(documents:StructuredDocumentStore,rawEffect:SystemReleaseEffect,changes:OwnedSystemReleases,policy:{
  authorize(owner:StructuredDocumentStore):Promise<boolean>;fence(owner:StructuredDocumentStore):Promise<boolean>;isCurrent():boolean;
},now:()=>number=Date.now){
  const effect=copy(rawEffect) as SystemReleaseEffect;freeze(effect);
  const validate=capture<OwnedSystemReleases["validate"]>(changes,"validate"),publish=capture<OwnedSystemReleases["publish"]>(changes,"publish"),
    readCommitted=capture<OwnedSystemReleases["readCommitted"]>(changes,"readCommitted"),authorize=capture<typeof policy.authorize>(policy,"authorize"),
    fence=capture<typeof policy.fence>(policy,"fence"),check=capture<typeof policy.isCurrent>(policy,"isCurrent"),
    transaction=capture<NonNullable<StructuredDocumentStore["runInOwnedTransaction"]>>(documents,"runInOwnedTransaction"),
    parsed=readHeadlessSystemReleasePlanRequest(effect.request,effect.target.hostIncarnationId),getTime=capture<()=>number>({now},"now");
  if(!transaction||documents.organizationId!==undefined||!validate||!publish||!readCommitted||!authorize||!fence||!check||!getTime||!parsed.ok||!isDeepStrictEqual(parsed.request,effect.request)||
      effect.request.input.workspaceId!==effect.target.scope.workspaceId||effect.step!==1||!Number.isSafeInteger(effect.approvalRevision)||effect.approvalRevision<1)
    throw Error("Release execution owner is unavailable.");
  const time=()=>{const value:unknown=getTime();if(types.isPromise(value))void Promise.prototype.then.call(value,undefined,()=>{});return clock(value as number);};
  let live=true;const current=()=>{try{if(!live)return false;const value:unknown=check();if(types.isPromise(value))void Promise.prototype.then.call(value,undefined,()=>{});return live=value===true;}catch{return live=false;}},
    protect=()=>{if(!current())throw Error("Release permission ended.");};
  return {async run(){let expiry:number|undefined;
    try {
      const result=await transaction(async owner=>{
        expiry=undefined;
        if(!current()||await authorize(owner)!==true||!current())return {kind:"denied"} as const;
        const partition=owner.forOrganization(effect.target.scope.organizationId),previous=await inspectStructuredHeadlessSystemRelease(partition,effect,time());
        if(!current())return {kind:"denied"} as const;if(previous.kind==="expired")return {kind:"key-expired"} as const;
        if(previous.kind==="committed"){
          const actual=await readCommitted(owner,effect,previous.reference,current);
          if(actual===undefined||readSystemReleaseRecordDigest(actual)!==previous.recordDigest||!current()||await authorize(owner)!==true||!current()||await fence(owner)!==true||!current())return {kind:"denied"} as const;
          expiry=previous.expiresAt;return {kind:"replayed",reference:previous.reference} as const;
        }
        const scope=effect.target.scope,countKey=sum([scope.organizationId,scope.workspaceId,scope.principalId,scope.registeredClientId]),count=await partition.readDocument(COUNTS,countKey),
          used=count?readStrictPassiveRecord(copy(count.value),["value"]).value:0;
        if(typeof used!=="number"||!Number.isSafeInteger(used)||used<0||(count&&used===0))throw Error("Release receipt count is unavailable.");
        if(used>=HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE)return {kind:"capacity"} as const;
        if(!current()||await validate(owner,effect,current)!==true||!current())return {kind:"stale"} as const;
        if(await authorize(owner)!==true||!current()||await fence(owner)!==true||!current())throw Error("Release approval changed.");
        const raw=await publish(owner,effect,current);if(!raw||types.isProxy(raw)||!current())throw Error("Release publication was not confirmed.");
        const saved=readStrictPassiveRecord(raw,["reference","recordDigest"]);if(Object.keys(saved).length!==2)throw Error("Release publication was not confirmed.");
        const recordDigest=readSystemReleaseRecordDigest(saved.recordDigest),reference=readHeadlessSystemReleaseReference(copy(saved.reference));
        if(!matches(reference,effect))throw Error("Release publication scope changed.");
        const actual=await readCommitted(owner,effect,reference,current);
        if(actual===undefined||readSystemReleaseRecordDigest(actual)!==recordDigest||!current()||await authorize(owner)!==true||!current()||await fence(owner)!==true||!current())throw Error("Release approval changed.");
        const expiresAt=time()+HEADLESS_RECEIPT_TTL_MS;
        await partition.writeDocument(RECEIPTS,sum(identity(effect)),{version:1,identity:sum(identity(effect)),fingerprint:sum(effect.request),approvalRevision:effect.approvalRevision,expiresAt,reference,recordDigest},{expectedRevision:0});
        await partition.writeDocument(COUNTS,countKey,{value:used+1},{expectedRevision:count?.revision??0});
        if(await authorize(owner)!==true||!current()||await fence(owner)!==true||!current())throw Error("Release approval changed after receipt storage.");
        protect();return {kind:"committed",reference} as const;
      },protect);protect();if(result.kind==="replayed"&&(expiry===undefined||expiry<=time()))return {kind:"key-expired"} as const;return result;
    }catch{return {kind:"unconfirmed"} as const;}
  }};
}
