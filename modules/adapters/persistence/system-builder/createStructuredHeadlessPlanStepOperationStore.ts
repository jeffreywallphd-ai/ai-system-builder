import {inspectStructuredHeadlessSystemBuildAttempt} from "./createStructuredHeadlessSystemBuildAttemptStore";
import type {HeadlessSystemBuildPlanRequest, HeadlessPreparedSystemBuild, HeadlessSystemTestPlanRequest} from "../../../contracts/headless";
import {createStructuredHeadlessAssetDraftTransitionStore, inspectStructuredHeadlessAssetDraftTransition, type OwnedAssetDraftTransitions, type AssetDraftTransitionEffect} from "./createStructuredHeadlessAssetDraftTransitionStore";
import type {HeadlessAssetDraftTransitionRequest} from "../../../contracts/headless";
import {createStructuredHeadlessAssetDraftChangeStore, inspectStructuredHeadlessAssetDraftChange, type OwnedAssetDraftChanges, type AssetDraftChangeEffect} from "./createStructuredHeadlessAssetDraftChangeStore";
import type {HeadlessAssetDraftChangeRequest} from "../../../contracts/headless";
import { createHash } from "node:crypto";
import {isDeepStrictEqual, types} from "node:util";

import type {
  HeadlessPlanReviewQuery, HeadlessPlanReviewTarget,
} from "../../../application/ports/system-builder/headless-build-plan-review.port";
import type { HeadlessOperationScope, HeadlessOperationStorePort } from "../../../application/ports/system-builder";
import type { IngestionAcquisitionRepositoryPort, IngestionFilePublicationAdmission } from "../../../application/ports/ingestion";
import type {PrepareHeadlessDatasetInputsUseCase} from "../../../application/use-cases/ingestion-acquisition/headless-dataset-preparation.use-case";
import type {PreviewHeadlessContextInputsUseCase} from "../../../application/use-cases/context-management/headless-context-preview.use-case";
import type {PreparedLocalDatasetResultInputs} from "../../../application/ports/dataset-version";
import type {DatasetVersionRecord} from "../../../contracts/dataset";
import {createStructuredDatasetVersionRepository} from "../dataset-version";
import { normalizeIngestionFilePublication, publicationUnavailable } from "../../../application/shared/ingestion-file-publication";
import { serializeHeadlessMutationInput, type HeadlessBuildPlanRequest, type HeadlessLocalFileSavePlanRequest,
  type HeadlessProviderFileSavePlanRequest, type HeadlessLocalDatasetPlanRequest, type HeadlessDatasetResultSavePlanRequest,
  type HeadlessContextGenerationPlanRequest, type HeadlessContextQueryPlanRequest, type HeadlessContextSource } from "../../../contracts/headless";
import {inspectStructuredDatasetResultSave, reserveStructuredDatasetResultSave, issueStructuredDatasetResultSave,
  commitStructuredDatasetResultSave, readCommittedStructuredDatasetResult, type DatasetResultSaveEffect} from "../ingestion/createStructuredHeadlessDatasetResultStore";
import {inspectStructuredDatasetPlanTask, reserveStructuredDatasetPlanTask, issueStructuredDatasetPlanTask,
  acceptStructuredDatasetPlanTask, type DatasetPlanTaskEffect} from "../ingestion/createStructuredHeadlessDatasetPlanTaskStore";
import {inspectStructuredContextPlanTask, reserveStructuredContextPlanTask, issueStructuredContextPlanTask,
  acceptStructuredContextPlanTask, recordStructuredContextTaskNotStarted, type ContextPlanTaskEffect} from "./createStructuredHeadlessContextPlanTaskStore";
import {
  issueStructuredLocalFilePlanEffect, readCommittedStructuredLocalFilePlanEffect, type LocalFilePlanEffect,
} from "../ingestion/createStructuredHeadlessLocalFilePlanStepStore";
import {
  matchesStructuredHeadlessLocalFileSelection, readStructuredHeadlessLocalFileSelection,
  matchesStructuredHeadlessProviderFileSelection, readStructuredHeadlessProviderFileSelection,
} from "../ingestion/createStructuredHeadlessLocalFileSelectionRepository";
import { publishStructuredProviderFilePlanEffect, readCommittedStructuredProviderFilePlanEffect,
  type OwnedProviderPublication, type ProviderFilePlanEffect } from "../ingestion/createStructuredHeadlessProviderFilePlanStepStore";
import type { StructuredDocumentStore } from "../shared";
import { createStructuredHeadlessOperationStore, hasStructuredHeadlessOperationReceipt } from "./createStructuredHeadlessOperationStore";
import { fenceStructuredApprovedPlan, readStructuredApprovedPlan } from "./createStructuredHeadlessPlanReviewRepository";
import {readCommittedStructuredContextResult, type ContextResultSaveEffect} from "./createStructuredHeadlessContextResultStore";
import type {HeadlessContextResultSavePlanRequest} from "../../../contracts/headless";
import {inspectStructuredModelPlanTask, reserveStructuredModelPlanTask, issueStructuredModelPlanTask,
  acceptStructuredModelPlanTask, recordStructuredModelTaskNotStarted, type ModelPlanTaskEffect} from "./createStructuredHeadlessModelPlanTaskStore";
import type {HeadlessModelDownloadPlanRequest, HeadlessModelReferenceSavePlanRequest} from "../../../contracts/headless";
import {captureModelReferenceSaveEffect, inspectStructuredModelReferenceSave,
  captureModelTrainingSaveEffect, inspectStructuredModelTrainingSave, type ModelReferenceSaveEffect, type ModelTrainingSaveEffect} from "./createStructuredHeadlessModelReferenceStore";
import {inspectStructuredTrainingPlanTask, reserveStructuredTrainingPlanTask, issueStructuredTrainingPlanTask,
  acceptStructuredTrainingPlanTask, recordStructuredTrainingTaskNotStarted, type TrainingPlanTaskEffect} from "./createStructuredHeadlessTrainingPlanTaskStore";
import {readModelTrainingReviewBindings, type ModelTrainingReviewBinding} from "./headlessModelTrainingReviewBindings";
import type {HeadlessModelTrainingPlanRequest, HeadlessModelTrainingSavePlanRequest} from "../../../contracts/headless";
import {readStructuredTrainingPlanTaskLineage} from "./createStructuredHeadlessTrainingPlanTaskStore";
import type {PrepareHeadlessModelTrainingPlanUseCase} from "../../../application/use-cases/model/headless-model-training-plan.use-case";
import {copyHeadlessModelWorkflowData} from "../../../application/use-cases/model/headless-model-download-preview.use-case";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {observeOriginalModelPromise} from "../../../application/use-cases/model/original-model-task-support";
import {createStructuredHeadlessAssetPlanChangeStore, inspectStructuredHeadlessAssetPlanChange,
  type OwnedAssetPlanChanges, type AssetPlanChangeEffect} from "./createStructuredHeadlessAssetPlanChangeStore";
import type {HeadlessAssetPlanChangeRequest} from "../../../contracts/headless";
import {readHeadlessSystemDesignPlanRequest, headlessOriginalSystemDesignRequest, readHeadlessSystemDesignPreparationRequest,
  readHeadlessPreparedSystemDesignChange, type HeadlessSystemDesignPlanRequest, type HeadlessPreparedSystemDesignChange} from "../../../contracts/headless";
import {copyHeadlessAssetPlanningData, captureHeadlessAssetPlanningMethod, freezeHeadlessAssetPlanningData} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {createStructuredHeadlessSystemReleaseStore,inspectStructuredHeadlessSystemRelease,readSystemReleaseRecordDigest,type OwnedSystemReleases,type SystemReleaseEffect} from "./createStructuredHeadlessSystemReleaseStore";
import {readHeadlessSystemReleasePlanRequest} from "../../../contracts/headless";

const denied = { kind: "denied" } as const;
const SYSTEM_BUILD_PLAN_ADMISSION = Symbol("headless-system-build-plan-admission");
const SYSTEM_TEST_PLAN_ADMISSION = Symbol("headless-system-test-plan-admission");
export interface OwnedSystemTestPlanSteps {
  readOutcome(owner: StructuredDocumentStore, target: HeadlessPlanReviewTarget, request: HeadlessSystemTestPlanRequest,
    step: number, approvalRevision: number, isCurrent: () => boolean): Promise<boolean>;
}

type Authorize = (owner: StructuredDocumentStore, scope: HeadlessOperationScope, request?: HeadlessBuildPlanRequest) => Promise<boolean>;

type StepQuery = HeadlessPlanReviewQuery & {
  readonly approvalRevision: number;
  readonly step: number;
};
export interface SystemReleasePublicationGrant {authorize(owner:StructuredDocumentStore):Promise<boolean>;isCurrent():boolean;}
/** A separate private, standalone publisher. Older preparers below remain
 * unchanged and cannot reinterpret this effect as an ordinary System save. */
export async function prepareStructuredHeadlessPlanStepWithSystemReleases(documents:StructuredDocumentStore,query:StepQuery,
  authorize:Authorize,releases:OwnedSystemReleases,now:()=>number=Date.now,publication:"serialized-owner"|"stable-reads"="serialized-owner") {
  try {
    if(types.isProxy(documents)||types.isProxy(query))return;
    const raw=readStrictPassiveRecord(query,["target","approvalRevision","step","isCurrent"]),
      target=copyHeadlessAssetPlanningData(raw.target) as HeadlessPlanReviewTarget,approvalRevision=raw.approvalRevision,step=raw.step,
      check=captureHeadlessAssetPlanningMethod<()=>boolean>(query,"isCurrent"),allowed=captureHeadlessAssetPlanningMethod<Authorize>({authorize},"authorize"),
      transaction=captureHeadlessAssetPlanningMethod<NonNullable<StructuredDocumentStore["runInOwnedTransaction"]>>(documents,"runInOwnedTransaction"),
      stable=captureHeadlessAssetPlanningMethod<NonNullable<StructuredDocumentStore["publishWithStableReads"]>>(documents,"publishWithStableReads"),
      getTime=captureHeadlessAssetPlanningMethod<()=>number>({now},"now"),
      validate=captureHeadlessAssetPlanningMethod<OwnedSystemReleases["validate"]>(releases,"validate"),
      publish=captureHeadlessAssetPlanningMethod<OwnedSystemReleases["publish"]>(releases,"publish"),
      readCommitted=captureHeadlessAssetPlanningMethod<OwnedSystemReleases["readCommitted"]>(releases,"readCommitted");
    if(!check||!allowed||!transaction||!getTime||!validate||!publish||!readCommitted||documents.organizationId!==undefined||
        publication!=="serialized-owner"&&publication!=="stable-reads"||publication==="stable-reads"&&!stable||step!==1||
        typeof approvalRevision!=="number"||!Number.isSafeInteger(approvalRevision)||approvalRevision<1)return;
    freezeHeadlessAssetPlanningData(target);
    const time=()=>{const value:unknown=getTime();if(types.isPromise(value))void Promise.prototype.then.call(value,undefined,()=>{});
      if(typeof value!=="number"||!Number.isSafeInteger(value)||value<0)throw Error("Release clock is unavailable.");return value;};
    let live=true,deadline:number|undefined;
    const current=()=>{try{if(!live)return false;const value:unknown=check();if(types.isPromise(value))void Promise.prototype.then.call(value,undefined,()=>{});
      return live=value===true&&(deadline===undefined||time()<deadline);}catch{return live=false;}};
    async function select(owner:StructuredDocumentStore){
      if(!current()||await allowed!(owner,target.scope)!==true||!current())return;
      const approved=await readStructuredApprovedPlan(owner.forOrganization(target.scope.organizationId),target,approvalRevision as number,1);
      if(!approved||approved.requests.length!==1||!current()||time()>=approved.expiresAt)return;
      const parsed=readHeadlessSystemReleasePlanRequest(copyHeadlessAssetPlanningData(approved.requests[0]),target.hostIncarnationId);
      if(!parsed.ok||parsed.request.input.workspaceId!==target.scope.workspaceId||!isDeepStrictEqual(parsed.request,approved.requests[0]))return;
      freezeHeadlessAssetPlanningData(parsed.request);
      if(await allowed!(owner,target.scope,parsed.request)!==true||!current())return;
      return {request:parsed.request,expiresAt:approved.expiresAt};
    }
    const selected=await transaction(async owner=>{const value=await select(owner);deadline=value?.expiresAt;return value;},()=>{if(!current())throw Error("Release approval ended.");});
    if(!selected||!current())return;
    const effect:SystemReleaseEffect={target,request:selected.request,step:1,approvalRevision};freezeHeadlessAssetPlanningData(effect);
    const owners=Object.freeze({validate,publish,readCommitted});
    const same=async(owner:StructuredDocumentStore)=>{const value=await select(owner);return Boolean(value&&value.expiresAt===deadline&&isDeepStrictEqual(value.request,effect.request)&&current());};
    const store=createStructuredHeadlessSystemReleaseStore(documents,effect,owners,{isCurrent:current,authorize:same,
      async fence(owner){return current()&&await fenceStructuredApprovedPlan(owner.forOrganization(target.scope.organizationId),target,approvalRevision)&&current();}},time);
    return Object.freeze({kind:"system-release" as const,request:selected.request,effect,expiresAt:selected.expiresAt,isCurrent:current,run:store.run,
      async publishIfCurrent(callback:()=>boolean,finalGrant?:SystemReleasePublicationGrant){
        try {
          const send=captureHeadlessAssetPlanningMethod<()=>boolean>({callback},"callback"),
            authorizeGrant=captureHeadlessAssetPlanningMethod<SystemReleasePublicationGrant["authorize"]>(finalGrant,"authorize"),
            checkGrant=captureHeadlessAssetPlanningMethod<SystemReleasePublicationGrant["isCurrent"]>(finalGrant,"isCurrent");
          if(!send||!authorizeGrant||!checkGrant||!current())return false;
          let grantLive=true;const grantCurrent=()=>{try{if(!grantLive||!current())return grantLive=false;const value:unknown=checkGrant();
            if(types.isPromise(value))void Promise.prototype.then.call(value,undefined,()=>{});return grantLive=value===true;}catch{return grantLive=false;}};
          const verify=async(owner:StructuredDocumentStore)=>{
            if(!grantCurrent()||!await same(owner)||!grantCurrent())return false;
            const receipt=await inspectStructuredHeadlessSystemRelease(owner.forOrganization(target.scope.organizationId),effect,time());
            if(receipt.kind!=="committed")return false;
            const actual=await readCommitted(owner,effect,receipt.reference,current);
            if(actual===undefined||readSystemReleaseRecordDigest(actual)!==receipt.recordDigest||!grantCurrent())return false;
            if(await authorizeGrant(owner)!==true)return grantLive=false;
            return grantCurrent();
          };
          const deliver=()=>{if(!grantCurrent())return false;const value:unknown=send();if(types.isPromise(value))void Promise.prototype.then.call(value,undefined,()=>{});return value===true;};
          return publication==="stable-reads"?await stable!(verify,deliver):await transaction(async owner=>await verify(owner)&&deliver(),()=>{});
        }catch{return false;}
      }});
  }catch{return;}
}
/** Original metadata preparation through the supplied platform transaction only.
 * This owner has no mutation method; the original System author commits Save. */
export interface OwnedSystemDesignChanges {
  prepare(owner: StructuredDocumentStore, request: HeadlessSystemDesignPlanRequest, scope: HeadlessOperationScope,
    isCurrent: () => boolean): Promise<HeadlessPreparedSystemDesignChange | undefined>;
}
export interface OwnedSystemBuildPlanMetadata {
  prepare(owner: StructuredDocumentStore, request: HeadlessSystemBuildPlanRequest, scope: HeadlessOperationScope,
    isCurrent: () => boolean): Promise<HeadlessPreparedSystemBuild | undefined>;
}
type CompiledDataset = Extract<Awaited<ReturnType<PrepareHeadlessDatasetInputsUseCase["execute"]>>, {ok: true}>["prepared"];
export type CompileApprovedDataset = (owner: StructuredDocumentStore, request: HeadlessLocalDatasetPlanRequest,
  scope: HeadlessOperationScope) => Promise<CompiledDataset | undefined>;
export type CompileApprovedDatasetResult = (owner: StructuredDocumentStore, request: HeadlessDatasetResultSavePlanRequest,
  scope: HeadlessOperationScope) => Promise<PreparedLocalDatasetResultInputs | undefined>;
type CompiledContext = Extract<Awaited<ReturnType<PreviewHeadlessContextInputsUseCase["execute"]>>, {ok: true; operation: "context.preview-generation"}>["prepared"];
export type CompileApprovedContext = (owner: StructuredDocumentStore, request: HeadlessContextGenerationPlanRequest,
  scope: HeadlessOperationScope) => Promise<CompiledContext | undefined>;

export interface CompiledApprovedContextQuery {
  readonly artifactId: string; readonly artifactDigest: string; readonly artifactSizeBytes: number;
  readonly embeddingModel: import("../../../application/ports/context-management").ApprovedContextEmbeddingModelWitness;
  readonly sources: readonly {readonly artifactId: string; readonly digest: string}[];
  readonly publicSources: readonly {readonly reference: HeadlessContextSource; readonly digest: string}[];
}
export type CompileApprovedContextQuery = (owner: StructuredDocumentStore, request: HeadlessContextQueryPlanRequest,
  scope: HeadlessOperationScope) => Promise<CompiledApprovedContextQuery | undefined>;

type CompiledTraining = Extract<Awaited<ReturnType<PrepareHeadlessModelTrainingPlanUseCase["execute"]>>, {ok: true}>["prepared"];
/** Pure compilation plus metadata reads through this supplied transaction owner.
 * Never prepare bytes/files, initialize runtime or use an ambient/nested store. */
export type CompileApprovedTrainingMetadata = (owner: StructuredDocumentStore, request: HeadlessModelTrainingPlanRequest,
  scope: HeadlessOperationScope) => Promise<CompiledTraining | undefined>;

/** Legacy hosts remain explicitly unable to execute Model-containing plans. */
export async function prepareStructuredHeadlessPlanStep(...input: Parameters<typeof prepareStoredPlanStep>) {
  input[22] = undefined; input[23] = undefined;
  input[19] = undefined;
  input[18] = undefined;
  input[12] = false;
  input[13] = false;
  input[14] = undefined;
  input[15] = false;
  input[16] = undefined;
  input[17] = undefined;
  const prepared = await prepareStoredPlanStep(...input);
  return prepared?.kind === "asset-draft" || prepared?.kind === "asset-plan" || prepared?.kind === "model-download" || prepared?.kind === "model-reference" || prepared?.kind === "model-training" || prepared?.kind === "model-training-save" ? undefined : prepared;
}

/** Internal opt-in owner; public hosts must not select it before their exact
 * Model admission/status/save composition is qualified. */
export async function prepareStructuredHeadlessPlanStepWithModels(...input: Parameters<typeof prepareStoredPlanStep>) {
  input[22] = undefined; input[23] = undefined;
  input[19] = undefined;
  input[18] = undefined;
  // Preserve the original download-only wrapper's omitted gate. A caller which
  // opts into reference saving must still be able to explicitly disable downloads.
  if (input[12] === undefined) input[12] = true;
  input[14] = undefined;
  input[15] = false;
  input[16] = undefined;
  input[17] = undefined;
  const prepared = await prepareStoredPlanStep(...input);
  return prepared?.kind === "asset-draft" || prepared?.kind === "asset-plan" || prepared?.kind === "model-training" || prepared?.kind === "model-training-save" ? undefined : prepared;
}

/** Internal metadata protocol only. This advertises no route or runtime support.
 * Both older wrappers discard this compiler and refuse the whole training plan. */
export async function prepareStructuredHeadlessPlanStepWithTraining(...input: Parameters<typeof prepareStoredPlanStep>) {
  input[22] = undefined; input[23] = undefined;
  input[19] = undefined;
  input[18] = undefined;
  if (typeof input[14] !== "function" || types.isProxy(input[14])) return;
  input[15] = false;
  input[16] = undefined;
  input[17] = undefined;
  const prepared = await prepareStoredPlanStep(...input);
  return prepared?.kind === "asset-draft" || prepared?.kind === "asset-plan" || prepared?.kind === "model-training-save" ? undefined : prepared;
}

/** Separate trusted Save opt-in. Original App publication remains a host duty. */
export async function prepareStructuredHeadlessPlanStepWithTrainingSave(...input: Parameters<typeof prepareStoredPlanStep>) {
  input[22] = undefined; input[23] = undefined;
  input[19] = undefined;
  input[18] = undefined;
  if (input[15] !== true || input[14] !== undefined && (typeof input[14] !== "function" || types.isProxy(input[14]))) return;
  input[16] = undefined;
  input[17] = undefined;
  const prepared = await prepareStoredPlanStep(...input);
  return prepared?.kind === "asset-draft" || prepared?.kind === "asset-plan" ? undefined : prepared;
}

/** Private asset owner only. Existing public and Model wrappers stay disabled. */
export async function prepareStructuredHeadlessPlanStepWithAssetPlans(...input: Parameters<typeof prepareStoredPlanStep>) {
  input[22] = undefined; input[23] = undefined;
  input[19] = undefined;
  input[18] = undefined;
  if (!input[16] || types.isProxy(input[16])) return;
  input[17] = undefined;
  const prepared = await prepareStoredPlanStep(...input);
  return prepared?.kind === "asset-draft" ? undefined : prepared;
}

/** Separate original authoring capability; older wrappers refuse the whole draft plan. */
export async function prepareStructuredHeadlessPlanStepWithAssetDrafts(...input: Parameters<typeof prepareStoredPlanStep>) {
  input[22] = undefined; input[23] = undefined;
  input[19] = undefined;
  input[18] = undefined;
  if (!input[17] || types.isProxy(input[17])) return;
  return prepareStoredPlanStep(...input);
}

/** Separate trusted original review/publication owner; every older wrapper strips it. */
export async function prepareStructuredHeadlessPlanStepWithAssetDraftTransitions(...input: Parameters<typeof prepareStoredPlanStep>) {
  input[22] = undefined; input[23] = undefined;
  input[19] = undefined;
  if (!input[18] || types.isProxy(input[18])) return;
  return prepareStoredPlanStep(...input);
}

/** Separate opt-in. Every older wrapper discards this owner and refuses the
 * entire new-effect plan, including attempts to execute a different step. */
export async function prepareStructuredHeadlessPlanStepWithSystemDesigns(...input: Parameters<typeof prepareStoredPlanStep>) {
  input[22] = undefined; input[23] = undefined;
  try {
    const owner = input[19], prepare = captureHeadlessAssetPlanningMethod<OwnedSystemDesignChanges["prepare"]>(owner, "prepare");
    if (!prepare || types.isProxy(input[1]) || types.isProxy(input[2]) || typeof input[2] !== "function") return;
    const query = readStrictPassiveRecord(input[1], ["target", "isCurrent", "approvalRevision", "step"]);
    const gate = captureHeadlessAssetPlanningMethod<StepQuery["isCurrent"]>(input[1], "isCurrent");
    if (!gate) return;
    const target = copyHeadlessAssetPlanningData(query.target) as StepQuery["target"]; freezeHeadlessAssetPlanningData(target);
    let live = true;
    const current = () => {try {if (!live) return false; const result: unknown = gate();
      if (types.isPromise(result)) void Promise.prototype.then.call(result, undefined, () => {});
      return live = result === true;} catch {return live = false;}};
    const authorize = input[2];
    input[2] = async (...args) => {
      try {if (!current()) return false;
        if (await authorize(...args) !== true || !current()) return live = false;
        return true;
      } catch {return live = false;}
    };
    input[1] = {target, isCurrent: current, approvalRevision: query.approvalRevision as number, step: query.step as number};
    input[19] = Object.freeze({prepare});
    return prepareStoredPlanStep(...input);
  } catch {return;}
}

/** Explicit metadata owner allows the original author to handle other steps in
 * a build-bearing plan. It never dispatches a selected build step. The private
 * token cannot be supplied through an older wrapper or a wire request. */
export async function prepareStructuredHeadlessPlanStepWithSystemBuilds(...input: Parameters<typeof prepareStoredPlanStep>) {
  input[22] = undefined; input[23] = undefined;
  return prepareWithSystemPlanMetadata(input);
}

/** Explicit original test-history owner for sibling steps. Older wrappers strip
 * this private admission. Selected tests always use their separate dispatcher. */
export async function prepareStructuredHeadlessPlanStepWithSystemTests(...input: Parameters<typeof prepareStoredPlanStep>) {
  const readOutcome = captureHeadlessAssetPlanningMethod<OwnedSystemTestPlanSteps["readOutcome"]>(input[22], "readOutcome");
  input[22] = undefined; input[23] = undefined;
  if (!readOutcome) return;
  return prepareWithSystemPlanMetadata(input, Object.freeze({readOutcome}));
}

async function prepareWithSystemPlanMetadata(input: Parameters<typeof prepareStoredPlanStep>, tests?: OwnedSystemTestPlanSteps) {
  try {
    const prepare = captureHeadlessAssetPlanningMethod<OwnedSystemBuildPlanMetadata["prepare"]>(input[20], "prepare");
    if ((!prepare && !tests) || types.isProxy(input[1]) || types.isProxy(input[2]) || typeof input[2] !== "function") return;
    const query = readStrictPassiveRecord(input[1], ["target", "isCurrent", "approvalRevision", "step"]);
    const gate = captureHeadlessAssetPlanningMethod<StepQuery["isCurrent"]>(input[1], "isCurrent"); if (!gate) return;
    const target = copyHeadlessAssetPlanningData(query.target) as StepQuery["target"]; freezeHeadlessAssetPlanningData(target);
    let live = true;
    const current = () => {try {if (!live) return false; const value: unknown = gate();
      if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
      return live = value === true;} catch {return live = false;}};
    const authorize = input[2];
    input[2] = async (...args) => {try {
      if (!current() || await authorize(...args) !== true || !current()) return live = false;
      return true;
    } catch {return live = false;}};
    input[1] = {target, isCurrent: current, approvalRevision: query.approvalRevision as number, step: query.step as number};
    input[20] = prepare ? Object.freeze({prepare}) : undefined; input[21] = prepare ? SYSTEM_BUILD_PLAN_ADMISSION : undefined;
    input[22] = tests; input[23] = tests ? SYSTEM_TEST_PLAN_ADMISSION : undefined;
    return prepareStoredPlanStep(...input);
  } catch {return;}
}

/** Prepare the stored request, then independently enforce the same exact plan inside the mutation transaction. */
async function prepareStoredPlanStep(
  documents: StructuredDocumentStore, query: StepQuery, authorize: Authorize, now: () => number = Date.now,
  publication: "serialized-owner" | "stable-reads" = "serialized-owner",
  allowLocalFileSave = false,
  publishProvider?: OwnedProviderPublication,
  compileDataset?: CompileApprovedDataset,
  compileResult?: CompileApprovedDatasetResult,
  compileContext?: CompileApprovedContext,
  contextResultRootDirectory?: string,
  compileQuery?: CompileApprovedContextQuery,
  allowModelDownload = false,
  allowModelReferenceSave = false,
  compileTraining?: CompileApprovedTrainingMetadata,
  allowModelTrainingSave = false,
  assetChanges?: OwnedAssetPlanChanges,
  assetDraftChanges?: OwnedAssetDraftChanges,
  assetDraftTransitions?: OwnedAssetDraftTransitions,
  systemDesigns?: OwnedSystemDesignChanges,
  systemBuildPlans?: OwnedSystemBuildPlanMetadata,
  buildPlanAdmission?: symbol,
  systemTests?: OwnedSystemTestPlanSteps,
  testPlanAdmission?: symbol,
) {
  const { approvalRevision, step, isCurrent } = query;
  const target: HeadlessPlanReviewTarget = { ...query.target, scope: { ...query.target.scope } };
  const compileSystemDesign = captureHeadlessAssetPlanningMethod<OwnedSystemDesignChanges["prepare"]>(systemDesigns, "prepare");
  const allowBuildPlanSteps = buildPlanAdmission === SYSTEM_BUILD_PLAN_ADMISSION &&
    Boolean(captureHeadlessAssetPlanningMethod<OwnedSystemBuildPlanMetadata["prepare"]>(systemBuildPlans, "prepare"));
  const readTestOutcome = testPlanAdmission === SYSTEM_TEST_PLAN_ADMISSION
    ? captureHeadlessAssetPlanningMethod<OwnedSystemTestPlanSteps["readOutcome"]>(systemTests, "readOutcome") : undefined;
  if (compileSystemDesign) freezeHeadlessAssetPlanningData(target);
  const ownedTransaction = documents.runInOwnedTransaction?.bind(documents);
  const stableReads = documents.publishWithStableReads?.bind(documents);
  if (!ownedTransaction || documents.organizationId !== undefined || !isCurrent() ||
      (publication === "stable-reads" && !stableReads) ||
      !Number.isSafeInteger(step) || step < 1 || !Number.isSafeInteger(approvalRevision) || approvalRevision < 1) return;

  const timestampBefore = (deadline: number) => {
    const time = now();
    return Number.isSafeInteger(time) && time >= 0 && time < deadline;
  };

  async function select(owner: StructuredDocumentStore) {
    if (!isCurrent() || !await authorize(owner, target.scope) || !isCurrent()) return;
    const partition = owner.forOrganization(target.scope.organizationId);
    const approved = await readStructuredApprovedPlan(partition, target, approvalRevision, step);
    if (!approved || !isCurrent() || !timestampBefore(approved.expiresAt)) return;
    if (approved.requests.some(candidate => candidate.operation === "workspaces.apply-action")) return;
    // Approval data cannot enable an unconfigured original image executor.
    if (approved.requests.some(candidate => candidate.operation === "models.generate-image" || candidate.operation === "models.import-images")) return;
    if (!compileSystemDesign && approved.requests.some(candidate => candidate.operation === "systems.apply-edits")) return;
    // Asset writes require their separately qualified private owner. Legacy
    // preparation must never treat a new asset intent as a System operation.
    if (!assetDraftTransitions && approved.requests.some(candidate => candidate.operation === "assets.transition-draft")) return;
    if (!assetDraftChanges && approved.requests.some(candidate => candidate.operation === "assets.change-draft")) return;
    if (!assetChanges && approved.requests.some(candidate => candidate.operation === "assets.change-plan")) return;
    if (!allowModelTrainingSave && approved.requests.some(candidate => candidate.operation === "models.save-training")) return;
    if (!compileTraining && approved.requests.some(candidate => candidate.operation === "models.train")) return;
    if (allowModelDownload !== true && approved.requests.some(candidate => candidate.operation === "models.download")) return;
    if ((allowModelReferenceSave !== true || !contextResultRootDirectory) && approved.requests.some(candidate => candidate.operation === "models.save-download")) return;
    // This generic author owns no build dispatcher. An approved build intent
    // cannot be reinterpreted as a System save, clone or Model operation.
    const originalRequests: readonly HeadlessBuildPlanRequest[] = approved.requests;
    // This metadata author has no immutable release publication owner.
    if (originalRequests.some(candidate => candidate.operation === "systems.approve-release" || candidate.operation === "systems.invoke-lifecycle")) return;
    // Test metadata is not an installed execution capability in these authors.
    if (!readTestOutcome && originalRequests.some(candidate => candidate.operation === "systems.test-build")) return;
    if (!allowBuildPlanSteps && originalRequests.some(candidate => candidate.operation === "systems.request-build")) return;
    let request = originalRequests[step - 1];
    if (request?.operation === "systems.request-build" || request?.operation === "systems.test-build" || request?.operation === "systems.approve-release" || request?.operation === "systems.invoke-lifecycle" || request?.operation === "workspaces.apply-action") return;
    if (request?.operation === "systems.apply-edits") {
      const captured = readHeadlessSystemDesignPlanRequest(copyHeadlessAssetPlanningData(request), target.hostIncarnationId);
      if (!captured.ok) return;
      request = captured.request; freezeHeadlessAssetPlanningData(request);
    }
    if (!request || (!allowLocalFileSave && approved.requests.some(candidate => candidate.operation === "data.save-local-source")) ||
        (!publishProvider && approved.requests.some(candidate => candidate.operation === "data.save-provider-source")) ||
        (!compileDataset && approved.requests.some(candidate => candidate.operation === "data.prepare-local-dataset")) ||
        (!compileResult && approved.requests.some(candidate => candidate.operation === "data.save-prepared-dataset")) ||
        (!compileContext && approved.requests.some(candidate => candidate.operation === "context.generate-pack" || candidate.operation === "context.generate-rag")) ||
        (!contextResultRootDirectory && approved.requests.some(candidate => candidate.operation === "context.save-result")) ||
        (!compileQuery && approved.requests.some(candidate => candidate.operation === "context.query")) ||
        ((request.operation === "data.save-local-source" || request.operation === "data.save-provider-source" ||
          request.operation === "data.prepare-local-dataset" || request.operation === "data.save-prepared-dataset" ||
          request.operation === "context.generate-pack" || request.operation === "context.generate-rag" || request.operation === "context.save-result" || request.operation === "context.query" || request.operation === "models.download" || request.operation === "models.save-download" || request.operation === "models.train" || request.operation === "models.save-training" || request.operation === "assets.change-plan" || request.operation === "assets.change-draft" || request.operation === "assets.transition-draft" || request.operation === "systems.apply-edits") &&
          !await authorize(owner, target.scope, request))) return;
    if (!await hasStructuredHeadlessPriorStepReceipts(partition, target, approved, step, approvalRevision, now, isCurrent,
      contextResultRootDirectory, readTestOutcome ? (previous, previousStep) =>
        readTestOutcome(partition, target, previous, previousStep, approvalRevision, isCurrent) : undefined)) return;
    if (request.operation === "systems.apply-edits") {
      if (!compileSystemDesign) return;
      const original = headlessOriginalSystemDesignRequest(request);
      const received = await hasStructuredHeadlessOperationReceipt(partition, target.scope, request.operation,
        stepKey(target, request, step), sum(serializeHeadlessMutationInput(original)));
      if (!isCurrent() || !timestampBefore(approved.expiresAt)) return;
      // Successful Save advances the source. Its exact causal receipt replays
      // under current permission without requiring the old base to exist again.
      if (!received) {
        const {previewDigest: _digest, ...input} = original.input;
        const expected = readHeadlessSystemDesignPreparationRequest({version: original.version, operation: "systems.prepare-design-change", input}, target.hostIncarnationId);
        if (!expected.ok) return;
        const raw = await compileSystemDesign(owner, request, target.scope, isCurrent);
        if (!isCurrent()) return;
        // Capture before any later policy wait can substitute the original result.
        const prepared = readHeadlessPreparedSystemDesignChange(copyHeadlessAssetPlanningData(raw), expected.request);
        if (serializeHeadlessMutationInput(prepared.proposal.request) !== serializeHeadlessMutationInput(original) ||
            !isDeepStrictEqual(prepared.requiredScopes, request.input.requiredScopes) || !isDeepStrictEqual(prepared.summary, request.input.summary) ||
            !isCurrent() || !timestampBefore(approved.expiresAt)) return;
      }
      // Compilation and receipt lookup both await original owners. Permission
      // loss there must deny before the mutation, not only its later response.
      if (!await authorize(owner, target.scope, request) || !isCurrent() || !timestampBefore(approved.expiresAt)) return;
    }
    const contextModel = approved.contextModels.find(binding => binding.step === step)?.model;
    if (request.operation === "context.generate-rag" && !contextModel) return;
    if (request.operation === "models.download" && approved.modelDownloads.find(binding => binding.step === step)?.manifestDigest !==
        request.input.sourceManifest.manifestDigest) return;
    const trainingBinding = approved.modelTrainings?.find(binding => binding.step === step);
    if (request.operation === "models.train" && !trainingBinding) return;
    if (request.operation === "models.save-training" && !await readStructuredTrainingPlanTaskLineage(partition, target.scope, target.hostIncarnationId, request.input.taskId)) return;
    return { request, expiresAt: approved.expiresAt, contextModel, trainingBinding };
  }

  let deadline: number | undefined;
  const current = () => isCurrent() && (deadline === undefined || timestampBefore(deadline));
  let prepared: Awaited<ReturnType<typeof select>>;
  try {
    prepared = await ownedTransaction(async owner => {
      const result = await select(owner);
      deadline = result?.expiresAt;
      return result;
    }, () => {
      if (!current()) throw new Error("The approved plan step is no longer current.");
    });
  } catch { return; }
  if (!prepared || !current()) return;
  const { request } = prepared;
  const key = stepKey(target, request, step);
  const fingerprint = sum(serializeHeadlessMutationInput(request));

  async function publishIfCurrent(publish: () => boolean, verify?: (owner: StructuredDocumentStore) => Promise<boolean>) {
    if (!current()) return false;
    try {
      async function approvedForPublication(owner: StructuredDocumentStore) {
        const latest = await select(owner);
        return Boolean(latest && latest.expiresAt === deadline &&
          (!verify || await verify(owner.forOrganization(target.scope.organizationId))) && current());
      }
      const send = () => current() && publish();
      if (publication === "stable-reads") return await stableReads!(approvedForPublication, send);
      return await ownedTransaction!(async owner => await approvedForPublication(owner) && send(), () => {});
    } catch { return false; }
  }

  if (request.operation === "assets.transition-draft") {
    if (!assetDraftTransitions) return;
    const effect = assetTransitionEffect(target, request, step, approvalRevision);
    const store = createStructuredHeadlessAssetDraftTransitionStore(documents, effect, assetDraftTransitions, {
      isCurrent: current,
      async authorize(owner) {
        const latest = await select(owner);
        return Boolean(latest && latest.expiresAt === deadline && current() && latest.request.operation === "assets.transition-draft" &&
          isDeepStrictEqual(latest.request, request));
      },
      async fence(owner) {
        return current() && await fenceStructuredApprovedPlan(owner.forOrganization(target.scope.organizationId), target, approvalRevision) && current();
      },
    }, now);
    return {kind: "asset-transition" as const, request: freezeModelData(structuredClone(request)), effect,
      expiresAt: prepared.expiresAt, isCurrent: current, run: store.run,
      publishIfCurrent(publish: () => boolean) {
        return publishIfCurrent(publish, async partition => (await inspectStructuredHeadlessAssetDraftTransition(partition, effect, now())).kind === "committed");
      }};
  }

  if (request.operation === "assets.change-draft") {
    if (!assetDraftChanges) return;
    const effect = assetDraftEffect(target, request, step, approvalRevision);
    const store = createStructuredHeadlessAssetDraftChangeStore(documents, effect, assetDraftChanges, {
      isCurrent: current,
      async authorize(owner) {
        const latest = await select(owner);
        return Boolean(latest && latest.expiresAt === deadline && current() && latest.request.operation === "assets.change-draft" &&
          isDeepStrictEqual(latest.request, request));
      },
      async fence(owner) {
        return current() && await fenceStructuredApprovedPlan(owner.forOrganization(target.scope.organizationId), target, approvalRevision) && current();
      },
    }, now);
    return {kind: "asset-draft" as const, request: freezeModelData(structuredClone(request)), effect,
      expiresAt: prepared.expiresAt, isCurrent: current, run: store.run,
      publishIfCurrent(publish: () => boolean) {
        return publishIfCurrent(publish, async partition => (await inspectStructuredHeadlessAssetDraftChange(partition, effect, now())).kind === "committed");
      }};
  }

  if (request.operation === "assets.change-plan") {
    if (!assetChanges) return;
    const effect = assetPlanEffect(target, request, step, approvalRevision);
    const store = createStructuredHeadlessAssetPlanChangeStore(documents, effect, assetChanges, {
      isCurrent: current,
      async authorize(owner) {
        const latest = await select(owner);
        return Boolean(latest && latest.expiresAt === deadline && current() && latest.request.operation === "assets.change-plan" &&
          isDeepStrictEqual(latest.request, request));
      },
      async fence(owner) {
        return current() && await fenceStructuredApprovedPlan(owner.forOrganization(target.scope.organizationId), target, approvalRevision) && current();
      },
    }, now);
    return {kind: "asset-plan" as const, request: freezeModelData(structuredClone(request)), effect,
      expiresAt: prepared.expiresAt, isCurrent: current, run: store.run,
      publishIfCurrent(publish: () => boolean) {
        return publishIfCurrent(publish, async partition => (await inspectStructuredHeadlessAssetPlanChange(partition, effect, now())).kind === "committed");
      }};
  }

  if (request.operation === "models.save-training") {
    const effect = captureModelTrainingSaveEffect(trainingSaveEffect(target, request, step, approvalRevision));
    async function authorizeSaveOwned(owner: StructuredDocumentStore, selected: ModelTrainingSaveEffect) {
      if (!isDeepStrictEqual(selected, effect) || !current()) return false;
      const latest = await select(owner);
      return Boolean(latest && latest.expiresAt === deadline && latest.request.operation === "models.save-training" &&
        stepKey(target, latest.request, step) === effect.key && current());
    }
    return {kind: "model-training-save" as const, request: freezeModelData(structuredClone(request)), effect,
      expiresAt: prepared.expiresAt, isCurrent: current, authorizeSaveOwned,
      async fenceSaveOwned(owner: StructuredDocumentStore, selected: ModelTrainingSaveEffect) {
        return await authorizeSaveOwned(owner, selected) &&
          await fenceStructuredApprovedPlan(owner.forOrganization(target.scope.organizationId), target, approvalRevision) && current();
      },
      async stillAllowed() {
        try {return await ownedTransaction(async owner => await authorizeSaveOwned(owner, effect),
          () => {if (!current()) throw new Error("The approved trained Model Save ended.");});} catch {return false;}
      },
      publishIfCurrent(publish: () => boolean) {
        return publishIfCurrent(publish, async partition => (await inspectStructuredModelTrainingSave(partition, effect)).kind === "committed");
      },
    };
  }

  if (request.operation === "models.train") {
    if (!prepared.trainingBinding || !compileTraining) return;
    const trainingRequest = freezeModelData(structuredClone(request));
    const trainingScope = freezeModelData(structuredClone(target.scope));
    const binding = freezeModelData(structuredClone(prepared.trainingBinding));
    const effect = trainingTaskEffect(freezeModelData(structuredClone(target)), trainingRequest, step, approvalRevision, binding);
    const proposalDigest = binding.proposalDigest;
    const protect = () => {if (!current()) throw new Error("The approved training request ended.");};
    let originalTaskId: string | undefined, issueAttempted = false, issueInFlight = false, issuedKnown = false, issueUnconfirmed = false;
    let outcome: "none" | "accepted" | "not-started" | "unconfirmed" = "none";
    const outcomeNow = (): "none" | "accepted" | "not-started" | "unconfirmed" => outcome;
    async function authorizedRecord(owner: StructuredDocumentStore, fresh = false) {
      const selected = await select(owner);
      if (!selected || selected.expiresAt !== deadline || selected.request.operation !== "models.train" ||
          !isDeepStrictEqual(selected.trainingBinding, binding) || !current()) return;
      if (fresh) {
        const compiled = await compileTraining!(owner, trainingRequest, trainingScope);
        if (!current() || !matchesTrainingMetadata(compiled, trainingRequest, binding) ||
            !await authorize(owner, target.scope, trainingRequest) || !current()) return;
      }
      return owner.forOrganization(target.scope.organizationId);
    }
    return {kind: "model-training" as const, request: freezeModelData(structuredClone(request)),
      binding: freezeModelData(structuredClone(binding)), scope: freezeModelData(structuredClone(target.scope)),
      selection: Object.freeze({hostIncarnationId: target.hostIncarnationId, workspaceId: target.scope.workspaceId,
        fingerprint: target.fingerprint, approvalRevision, step}),
      expiresAt: prepared.expiresAt, isCurrent: current,
      // Local original-reservation lifetime only: not an issue ACK, fresh async
      // policy/metadata check or native proof. Historical queries stay separate.
      isStartCurrent: () => current() && originalTaskId !== undefined && !issueInFlight && !issueUnconfirmed &&
        (!issueAttempted || issuedKnown) && outcomeNow() === "none",
      async stillAllowed() {
        try {return await ownedTransaction(async owner => Boolean(await authorizedRecord(owner)), protect);} catch {return false;}
      },
      async inspect() {
        try {return await ownedTransaction(async owner => {
          const partition = await authorizedRecord(owner);
          return partition ? inspectStructuredTrainingPlanTask(partition, effect) : undefined;
        }, protect);} catch {return undefined;}
      },
      async reserve() {
        try {
          const reserved = await ownedTransaction(async owner => {
            const partition = await authorizedRecord(owner); if (!partition) return;
            const previous = await inspectStructuredTrainingPlanTask(partition, effect);
            if (previous.kind !== "absent") return previous;
            if (!await authorizedRecord(owner, true) || !current() ||
                !await fenceStructuredApprovedPlan(partition, target, approvalRevision) || !current()) return;
            return reserveStructuredTrainingPlanTask(partition, effect, proposalDigest, now());
          }, protect);
          if (reserved?.kind === "new") {originalTaskId = reserved.taskId; return {...reserved, proposalDigest};}
          return reserved;
        } catch {return undefined;}
      },
      async issue(taskId: string, expectedProposalDigest: string): Promise<"issued" | "denied" | "unconfirmed"> {
        if (originalTaskId !== taskId || expectedProposalDigest !== proposalDigest) return "denied";
        if (outcome !== "none") return "denied";
        if (issueAttempted) return "unconfirmed";
        issueAttempted = true; issueInFlight = true;
        try {
          const result = await ownedTransaction(async owner => {
            const partition = await authorizedRecord(owner, true);
            if (!partition || !current() || !await fenceStructuredApprovedPlan(partition, target, approvalRevision) || !current()) return "denied" as const;
            return await issueStructuredTrainingPlanTask(partition, effect, taskId, proposalDigest, now()) ? "issued" as const : "unconfirmed" as const;
          }, protect);
          const terminal = outcomeNow();
          if (terminal !== "none") {
            issuedKnown = false; issueUnconfirmed = terminal !== "not-started";
            return terminal === "not-started" ? "denied" : "unconfirmed";
          }
          issuedKnown = result === "issued"; issueUnconfirmed = result === "unconfirmed";
          return result;
        } catch {issueUnconfirmed = true; return "unconfirmed";}
        finally {issueInFlight = false;}
      },
      async accept(taskId: string) {
        if (originalTaskId !== taskId || issueInFlight || !issuedKnown || issueUnconfirmed) return false;
        if (outcome === "accepted") return true;
        if (outcome !== "none") return false;
        outcome = "unconfirmed";
        try {
          const accepted = await ownedTransaction(owner => acceptStructuredTrainingPlanTask(
            owner.forOrganization(target.scope.organizationId), effect, taskId, now()), () => {});
          if (accepted) outcome = "accepted";
          return accepted;
        } catch {return false;}
      },
      async recordNotStarted(taskId: string, expectedProposalDigest: string) {
        if (originalTaskId !== taskId || expectedProposalDigest !== proposalDigest || issueInFlight || issueUnconfirmed) return false;
        if (outcome === "not-started") return true;
        if (outcome !== "none") return false;
        outcome = "unconfirmed";
        try {
          const recorded = await ownedTransaction(owner => recordStructuredTrainingTaskNotStarted(
            owner.forOrganization(target.scope.organizationId), effect, taskId, proposalDigest, now()), () => {});
          if (recorded) outcome = "not-started";
          return recorded;
        } catch {return false;}
      },
      async readReceipt() {
        try {return await ownedTransaction(async owner => {
          const partition = await authorizedRecord(owner); if (!partition) return;
          const value = await inspectStructuredTrainingPlanTask(partition, effect);
          return value.kind === "accepted" ? value.reference : undefined;
        }, protect);} catch {return undefined;}
      },
      publishIfCurrent(publish: () => boolean) {
        return publishIfCurrent(publish, async partition => (await inspectStructuredTrainingPlanTask(partition, effect)).kind === "accepted");
      },
    };
  }

  if (request.operation === "models.save-download") {
    const effect = captureModelReferenceSaveEffect(modelReferenceEffect(target, request, step, approvalRevision));
    return {kind: "model-reference" as const, request: freezeModelData(structuredClone(request)), effect,
      expiresAt: prepared.expiresAt, isCurrent: current,
      async authorizeSaveOwned(owner: StructuredDocumentStore, selected: ModelReferenceSaveEffect) {
        if (!isDeepStrictEqual(selected, effect) || !current()) return false;
        const latest = await select(owner);
        return Boolean(latest && latest.expiresAt === deadline && current() &&
          await fenceStructuredApprovedPlan(owner.forOrganization(target.scope.organizationId), target, approvalRevision) && current());
      },
      async stillAllowed() {
        try {return await ownedTransaction(async owner => Boolean(await select(owner)) && current(),
          () => {if (!current()) throw new Error("The approved Model reference save ended.");});} catch {return false;}
      },
      publishIfCurrent(publish: () => boolean) {
        return publishIfCurrent(publish, async partition => (await inspectStructuredModelReferenceSave(partition, effect)).kind === "committed");
      },
    };
  }

  if (request.operation === "models.download") {
    const effect = modelTaskEffect(target, request, step, approvalRevision);
    const sourceDigest = request.input.sourceManifest.manifestDigest.slice("sha256:".length);
    const protect = () => {if (!current()) throw new Error("The approved Model download ended.");};
    async function authorizedRecord(owner: StructuredDocumentStore) {
      const selected = await select(owner);
      return selected && selected.expiresAt === deadline && current() ? owner.forOrganization(target.scope.organizationId) : undefined;
    }
    return {kind: "model-download" as const, request: freezeModelData(structuredClone(request)),
      scope: freezeModelData(structuredClone(target.scope)),
      selection: Object.freeze({hostIncarnationId: target.hostIncarnationId, workspaceId: target.scope.workspaceId,
        fingerprint: target.fingerprint, approvalRevision, step}),
      expiresAt: prepared.expiresAt, isCurrent: current,
      async stillAllowed() {
        try {return await ownedTransaction(async owner => Boolean(await authorizedRecord(owner)), protect);} catch {return false;}
      },
      async inspect() {
        try {return await ownedTransaction(async owner => {
          const partition = await authorizedRecord(owner);
          return partition ? inspectStructuredModelPlanTask(partition, effect) : undefined;
        }, protect);} catch {return undefined;}
      },
      async reserve() {
        try {return await ownedTransaction(async owner => {
          const partition = await authorizedRecord(owner); if (!partition) return;
          const previous = await inspectStructuredModelPlanTask(partition, effect);
          if (previous.kind !== "absent") return previous;
          if (!await fenceStructuredApprovedPlan(partition, target, approvalRevision) || !current()) return;
          const reserved = await reserveStructuredModelPlanTask(partition, effect, sourceDigest, now());
          return reserved.kind === "new" ? {...reserved, sourceDigest} : reserved;
        }, protect);} catch {return undefined;}
      },
      async issue(taskId: string, expectedSourceDigest: string): Promise<"issued" | "denied" | "unconfirmed"> {
        try {
          const issued = await ownedTransaction(async owner => {
            const partition = await authorizedRecord(owner);
            if (!partition || expectedSourceDigest !== sourceDigest || !current() ||
                !await fenceStructuredApprovedPlan(partition, target, approvalRevision)) return false;
            return issueStructuredModelPlanTask(partition, effect, taskId, sourceDigest, now());
          }, protect);
          return issued ? "issued" : "denied";
        } catch {return "unconfirmed";}
      },
      async accept(taskId: string) {
        try {return await ownedTransaction(owner => acceptStructuredModelPlanTask(owner.forOrganization(target.scope.organizationId),
          effect, taskId, now()), () => {});} catch {return false;}
      },
      async recordNotStarted(taskId: string, expectedSourceDigest: string) {
        if (expectedSourceDigest !== sourceDigest) return false;
        try {return await ownedTransaction(owner => recordStructuredModelTaskNotStarted(owner.forOrganization(target.scope.organizationId),
          effect, taskId, sourceDigest, now()), () => {});} catch {return false;}
      },
      async readReceipt() {
        try {return await ownedTransaction(async owner => {
          const partition = await authorizedRecord(owner); if (!partition) return;
          const value = await inspectStructuredModelPlanTask(partition, effect);
          return value.kind === "accepted" ? value.reference : undefined;
        }, protect);} catch {return undefined;}
      },
      publishIfCurrent(publish: () => boolean) {
        return publishIfCurrent(publish, async partition => (await inspectStructuredModelPlanTask(partition, effect)).kind === "accepted");
      },
    };
  }

  if (request.operation === "context.save-result") {
    const effect = contextResultEffect(target, request, step, approvalRevision);
    return {kind: "context-result" as const, request: structuredClone(request), effect: structuredClone(effect),
      expiresAt: prepared.expiresAt, isCurrent: current,
      async authorizeSaveOwned(owner: StructuredDocumentStore, selected: ContextResultSaveEffect) {
        if (!isDeepStrictEqual(selected, effect) || !current()) return false;
        const latest = await select(owner);
        return Boolean(latest && latest.expiresAt === deadline && current() &&
          await fenceStructuredApprovedPlan(owner.forOrganization(target.scope.organizationId), target, approvalRevision) && current());
      },
      async stillAllowed() {
        try {return await ownedTransaction(async owner => Boolean(await select(owner)) && current(),
          () => {if (!current()) throw new Error("The approved Context save ended.");});} catch {return false;}
      },
      publishIfCurrent(publish: () => boolean) {
        return publishIfCurrent(publish, async partition => Boolean(await readCommittedStructuredContextResult(partition, contextResultRootDirectory!, effect)));
      },
    };
  }

  if (request.operation === "data.save-local-source") {
    const effect = localFileEffect(target, request, step);
    const protect = () => {
      if (!current()) throw new Error("The approved local file step is no longer current.");
    };
    const issuePublication: NonNullable<IngestionFilePublicationAdmission["issue"]> = (input, expected) => {
      const next = normalizeIngestionFilePublication(input);
      const checkpointDeadline = Date.parse(next.checkpointExpiresAt ?? "");
      function protectIssue() {
        protect();
        if (!timestampBefore(checkpointDeadline)) publicationUnavailable();
      }
      return ownedTransaction(async owner => {
        protectIssue();
        const confirmed = await select(owner);
        if (!confirmed || confirmed.expiresAt !== deadline || !current()) publicationUnavailable();
        const partition = owner.forOrganization(target.scope.organizationId);
        if (!await fenceStructuredApprovedPlan(partition, target, approvalRevision)) publicationUnavailable();
        return issueStructuredLocalFilePlanEffect(partition, effect, next, expected, now());
      }, protectIssue);
    };
    return { kind: "local-file" as const, request: structuredClone(request),
      isCurrent: current, expiresAt: prepared.expiresAt, issuePublication,
      async inspect() {
        return ownedTransaction(async owner => {
          if (!(await select(owner)) || !current()) return;
          const partition = owner.forOrganization(target.scope.organizationId);
          if (!await matchesStructuredHeadlessLocalFileSelection(partition, effect.selection)) return;
          const receipt = await readCommittedStructuredLocalFilePlanEffect(partition, effect);
          if (receipt) return { kind: "replayed" as const, receipt };
          const projected = await readStructuredHeadlessLocalFileSelection(partition, effect.selection, now);
          if (projected?.ok) return { kind: "staged" as const, preview: projected.value };
        }, protect);
      },
      async stillAllowed() {
        return ownedTransaction(async owner => Boolean(await select(owner)) && current() &&
          await matchesStructuredHeadlessLocalFileSelection(owner.forOrganization(target.scope.organizationId), effect.selection), protect);
      },
      async readReceipt() {
        return ownedTransaction(async owner => (await select(owner)) && current()
          ? readCommittedStructuredLocalFilePlanEffect(owner.forOrganization(target.scope.organizationId), effect)
          : undefined, protect);
      },
      publishIfCurrent(publish: () => boolean) {
        return publishIfCurrent(publish, async partition =>
          await matchesStructuredHeadlessLocalFileSelection(partition, effect.selection) &&
          Boolean(await readCommittedStructuredLocalFilePlanEffect(partition, effect)));
      },
    };
  }

  if (request.operation === "data.save-provider-source") {
    if (!publishProvider) return;
    const effect = providerFileEffect(target, request, step);
    let selectionDeadline: number | undefined;
    const protect = () => {
      if (!current()) throw new Error("The approved provider file step is no longer current.");
    };
    const protectPublication = () => {
      protect();
      if (selectionDeadline === undefined || !timestampBefore(selectionDeadline))
        throw new Error("The approved provider selection expired.");
    };
    return { kind: "provider-file" as const, request: structuredClone(request),
      isCurrent: current, expiresAt: prepared.expiresAt,
      async inspect() {
        return ownedTransaction(async owner => {
          if (!await select(owner) || !current()) return;
          const partition = owner.forOrganization(target.scope.organizationId);
          const receipt = await readCommittedStructuredProviderFilePlanEffect(partition, effect);
          if (receipt) return { kind: "replayed" as const, receipt: receipt.reference };
          const projected = await readStructuredHeadlessProviderFileSelection(partition, effect.selection, now);
          if (projected?.ok) {
            selectionDeadline = projected.value.selectionExpiresAt;
            return { kind: "staged" as const, preview: projected.value };
          }
        }, protect);
      },
      async stillAllowed() {
        return ownedTransaction(async owner => Boolean(await select(owner)) && current() &&
          await matchesStructuredHeadlessProviderFileSelection(owner.forOrganization(target.scope.organizationId), effect.selection), protect);
      },
      async publish(...input: Parameters<NonNullable<IngestionAcquisitionRepositoryPort["saveTaskWithProviderArtifact"]>>) {
        protectPublication();
        return ownedTransaction(async owner => {
          if (!await select(owner) || !current()) throw new Error("The approved provider import ended.");
          const partition = owner.forOrganization(target.scope.organizationId);
          if (!await fenceStructuredApprovedPlan(partition, target, approvalRevision))
            throw new Error("The approved provider import ended.");
          return publishStructuredProviderFilePlanEffect(partition, effect, publishProvider, input, now);
        }, protectPublication);
      },
      async readReceipt() {
        return ownedTransaction(async owner => {
          if (!await select(owner) || !current()) return;
          return (await readCommittedStructuredProviderFilePlanEffect(owner.forOrganization(target.scope.organizationId), effect))?.reference;
        }, protect);
      },
      publishIfCurrent(publish: () => boolean) {
        return publishIfCurrent(publish, async partition => Boolean(await readCommittedStructuredProviderFilePlanEffect(partition, effect)));
      },
    };
  }

  if (request.operation === "data.save-prepared-dataset") {
    const effect = datasetResultEffect(target, request, step, approvalRevision);
    const protect = () => {if (!current()) throw new Error("The approved dataset save ended.");};
    const resultDigest = (compiled: PreparedLocalDatasetResultInputs) => {
      const {saveAvailable: _availability, ...review} = compiled.review;
      return sum(JSON.stringify([compiled.admittedSourceDigest, review, request.input.outputBaseName]));
    };
    async function authorizedRecord(owner: StructuredDocumentStore) {
      const selected = await select(owner);
      return selected && selected.expiresAt === deadline && current() ? owner.forOrganization(target.scope.organizationId) : undefined;
    }
    return {
      kind: "dataset-result" as const, request: structuredClone(request), expiresAt: prepared.expiresAt, isCurrent: current,
      async stillAllowed() {
        try {return await ownedTransaction(async owner => Boolean(await authorizedRecord(owner)), protect);} catch {return false;}
      },
      async inspect() {
        try {return await ownedTransaction(async owner => {
          const partition = await authorizedRecord(owner);
          return partition ? inspectStructuredDatasetResultSave(partition, effect) : undefined;
        }, protect);} catch {return undefined;}
      },
      async reserve() {
        try {return await ownedTransaction(async owner => {
          const partition = await authorizedRecord(owner); if (!partition) return;
          const existing = await inspectStructuredDatasetResultSave(partition, effect);
          if (existing.kind !== "absent") return existing;
          const compiled = await compileResult!(owner, request, target.scope);
          if (!compiled?.review.saveAvailable || !current() || !await fenceStructuredApprovedPlan(partition, target, approvalRevision)) return;
          const sourceDigest = resultDigest(compiled);
          const reserved = await reserveStructuredDatasetResultSave(partition, effect, compiled.review, sourceDigest, now());
          return reserved.kind === "new" ? {...reserved, sourceDigest} : reserved;
        }, protect);} catch {return undefined;}
      },
      async issue(saveId: string, expectedSourceDigest: string): Promise<"issued" | "denied" | "unconfirmed"> {
        try {return await ownedTransaction(async owner => {
          const partition = await authorizedRecord(owner); if (!partition) return "denied" as const;
          const compiled = await compileResult!(owner, request, target.scope);
          if (!compiled || resultDigest(compiled) !== expectedSourceDigest || !current() ||
              !await fenceStructuredApprovedPlan(partition, target, approvalRevision)) return "denied" as const;
          return await issueStructuredDatasetResultSave(partition, effect, saveId, expectedSourceDigest, now())
            ? "issued" as const : "unconfirmed" as const;
        }, protect);} catch {return "unconfirmed";}
      },
      async commit(saveId: string, expectedSourceDigest: string, version: DatasetVersionRecord) {
        try {
          return await ownedTransaction(async owner => {
            const partition = await authorizedRecord(owner); if (!partition) throw new Error("Dataset publication is unavailable.");
            const compiled = await compileResult!(owner, request, target.scope);
            if (!compiled || resultDigest(compiled) !== expectedSourceDigest || !current() ||
                !await fenceStructuredApprovedPlan(partition, target, approvalRevision)) throw new Error("Dataset publication is unavailable.");
            return commitStructuredDatasetResultSave(partition, effect, saveId, expectedSourceDigest, version, now());
          }, protect);
        } catch {
          // One read-only reconciliation of this private attempt may confirm a
          // lost acknowledgement. It never retries publication or adopts an
          // ordinary version, and grants no authority to release a response.
          return ownedTransaction(async owner => {
            const partition = owner.forOrganization(target.scope.organizationId);
            const reference = await readCommittedStructuredDatasetResult(partition, effect, {saveId, sourceDigest: expectedSourceDigest});
            if (!reference || reference.versionId !== version.versionId || reference.versionDigest !== version.versionDigest)
              throw new Error("Dataset publication is unconfirmed.");
            const stored = await createStructuredDatasetVersionRepository(partition).readVersion(target.scope.workspaceId, reference.versionId);
            if (!stored) throw new Error("Dataset publication is unconfirmed.");
            return {version: stored, created: false};
          }, () => {});
        }
      },
      async readReceipt() {
        try {return await ownedTransaction(async owner => {
          const partition = await authorizedRecord(owner);
          return partition ? readCommittedStructuredDatasetResult(partition, effect) : undefined;
        }, protect);} catch {return undefined;}
      },
      publishIfCurrent(publish: () => boolean) {
        return publishIfCurrent(publish, async partition => Boolean(await readCommittedStructuredDatasetResult(partition, effect)));
      },
    };
  }

  if (request.operation === "data.prepare-local-dataset") {
    const effect = datasetTaskEffect(target, request, step, approvalRevision);
    const protect = () => {if (!current()) throw new Error("The approved dataset step ended.");};
    const sourceDigest = (compiled: CompiledDataset) => sum(JSON.stringify([compiled.command, compiled.admissionSources]));
    async function authorizedRecord(owner: StructuredDocumentStore) {
      const selected = await select(owner);
      if (!selected || selected.expiresAt !== deadline || !current()) return;
      return owner.forOrganization(target.scope.organizationId);
    }
    return {
      kind: "local-dataset" as const, request: structuredClone(request), expiresAt: prepared.expiresAt,
      isCurrent: current,
      async stillAllowed() {
        try {return await ownedTransaction(async owner => Boolean(await authorizedRecord(owner)), protect);}
        catch {return false;}
      },
      async inspect() {
        try {return await ownedTransaction(async owner => {
          const partition = await authorizedRecord(owner);
          return partition ? inspectStructuredDatasetPlanTask(partition, effect) : undefined;
        }, protect);} catch {return undefined;}
      },
      async reserve() {
        try {return await ownedTransaction(async owner => {
          const partition = await authorizedRecord(owner);
          if (!partition) return;
          const previous = await inspectStructuredDatasetPlanTask(partition, effect);
          if (previous.kind !== "absent") return previous;
          const compiled = await compileDataset!(owner, request, target.scope);
          if (!compiled || !current()) return;
          if (!await fenceStructuredApprovedPlan(partition, target, approvalRevision)) return;
          const digest = sourceDigest(compiled);
          const reserved = await reserveStructuredDatasetPlanTask(partition, effect, digest, now());
          return reserved.kind === "new" ? {...reserved, compiled, sourceDigest: digest} : reserved;
        }, protect);} catch {return undefined;}
      },
      async issue(taskId: string, expectedSourceDigest: string): Promise<"issued" | "denied" | "unconfirmed"> {
        try {
          const issued = await ownedTransaction(async owner => {
            const partition = await authorizedRecord(owner);
            if (!partition) return false;
            const compiled = await compileDataset!(owner, request, target.scope);
            if (!compiled || sourceDigest(compiled) !== expectedSourceDigest || !current() ||
                !await fenceStructuredApprovedPlan(partition, target, approvalRevision)) return false;
            return issueStructuredDatasetPlanTask(partition, effect, taskId, expectedSourceDigest, now());
          }, protect);
          return issued ? "issued" : "denied";
        } catch {return "unconfirmed";}
      },
      async accept(taskId: string) {
        // Already admitted outcome recording does not depend on the caller's
        // continuing authority to see the result or approve another step.
        try {return await ownedTransaction(owner => acceptStructuredDatasetPlanTask(
          owner.forOrganization(target.scope.organizationId), effect, taskId, now()), () => {});}
        catch {return false;}
      },
      async readReceipt() {
        try {return await ownedTransaction(async owner => {
          const partition = await authorizedRecord(owner);
          if (!partition) return;
          const result = await inspectStructuredDatasetPlanTask(partition, effect);
          return result.kind === "accepted" ? result.reference : undefined;
        }, protect);} catch {return undefined;}
      },
      publishIfCurrent(publish: () => boolean) {
        return publishIfCurrent(publish, async partition => (await inspectStructuredDatasetPlanTask(partition, effect)).kind === "accepted");
      },
    };
  }

  if (request.operation === "context.generate-pack" || request.operation === "context.generate-rag") {
    const effect = contextTaskEffect(target, request, step, approvalRevision);
    const approvedContextModel = prepared.contextModel;
    const protect = () => {if (!current()) throw new Error("The approved Context step ended.");};
    const sourceDigest = (compiled: CompiledContext) => sum(JSON.stringify(compiled.command.kind === "rag-database"
      ? [compiled.command, compiled.admissionSources, compiled.embeddingModel] : [compiled.command, compiled.admissionSources]));
    const matchesApprovedModel = (compiled: CompiledContext) => request.operation !== "context.generate-rag" ||
      Boolean(approvedContextModel && compiled.embeddingModel && JSON.stringify(compiled.embeddingModel) === JSON.stringify(approvedContextModel));
    async function authorizedRecord(owner: StructuredDocumentStore) {
      const selected = await select(owner);
      if (!selected || selected.expiresAt !== deadline || !current() ||
          JSON.stringify(selected.contextModel) !== JSON.stringify(approvedContextModel)) return;
      return owner.forOrganization(target.scope.organizationId);
    }
    return {
      kind: "context-pack" as const, request: structuredClone(request), expiresAt: prepared.expiresAt,
      isCurrent: current,
      async stillAllowed() {
        try {return await ownedTransaction(async owner => Boolean(await authorizedRecord(owner)), protect);}
        catch {return false;}
      },
      async validateInputs() {
        try {return await ownedTransaction(async owner => {
          const partition = await authorizedRecord(owner);
          if (!partition) return false;
          const compiled = await compileContext!(owner, request, target.scope);
          return Boolean(compiled && matchesApprovedModel(compiled) && current());
        }, protect);} catch {return false;}
      },
      async inspect() {
        try {return await ownedTransaction(async owner => {
          const partition = await authorizedRecord(owner);
          return partition ? inspectStructuredContextPlanTask(partition, effect) : undefined;
        }, protect);} catch {return undefined;}
      },
      async reserve() {
        try {return await ownedTransaction(async owner => {
          const partition = await authorizedRecord(owner);
          if (!partition) return;
          const previous = await inspectStructuredContextPlanTask(partition, effect);
          if (previous.kind !== "absent") return previous;
          const compiled = await compileContext!(owner, request, target.scope);
          if (!compiled || !matchesApprovedModel(compiled) || !current()) return;
          if (!await fenceStructuredApprovedPlan(partition, target, approvalRevision)) return;
          const digest = sourceDigest(compiled);
          const reserved = await reserveStructuredContextPlanTask(partition, effect, digest, now());
          return reserved.kind === "new" ? {...reserved, compiled, sourceDigest: digest} : reserved;
        }, protect);} catch {return undefined;}
      },
      async issue(taskId: string, expectedSourceDigest: string): Promise<"issued" | "denied" | "unconfirmed"> {
        try {
          const issued = await ownedTransaction(async owner => {
            const partition = await authorizedRecord(owner);
            if (!partition) return false;
            const compiled = await compileContext!(owner, request, target.scope);
            if (!compiled || !matchesApprovedModel(compiled) || sourceDigest(compiled) !== expectedSourceDigest || !current() ||
                !await fenceStructuredApprovedPlan(partition, target, approvalRevision)) return false;
            return issueStructuredContextPlanTask(partition, effect, taskId, expectedSourceDigest, now());
          }, protect);
          return issued ? "issued" : "denied";
        } catch {return "unconfirmed";}
      },
      async accept(taskId: string) {
        // Already admitted outcome recording does not depend on the caller's
        // continuing authority to see the result or approve another step.
        try {return await ownedTransaction(owner => acceptStructuredContextPlanTask(
          owner.forOrganization(target.scope.organizationId), effect, taskId, now()), () => {});}
        catch {return false;}
      },
      async recordNotStarted(taskId: string, sourceDigest: string) {
        // Record this already observed owning-call outcome after revocation as
        // well. It never grants another start or outward disclosure authority.
        try {return await ownedTransaction(owner => recordStructuredContextTaskNotStarted(
          owner.forOrganization(target.scope.organizationId), effect, taskId, sourceDigest, now()), () => {});}
        catch {return false;}
      },
      async readReceipt() {
        try {return await ownedTransaction(async owner => {
          const partition = await authorizedRecord(owner);
          if (!partition) return;
          const result = await inspectStructuredContextPlanTask(partition, effect);
          return result.kind === "accepted" ? result.reference : undefined;
        }, protect);} catch {return undefined;}
      },
      publishIfCurrent(publish: () => boolean) {
        return publishIfCurrent(publish, async partition => (await inspectStructuredContextPlanTask(partition, effect)).kind === "accepted");
      },
    };
  }

  if (request.operation === "context.query") {
    const effect = contextTaskEffect(target, request, step, approvalRevision);
    const protect = () => {if (!current()) throw new Error("The approved Context step ended.");};
    const sourceDigest = (compiled: CompiledApprovedContextQuery) => sum(JSON.stringify(compiled));
    async function authorizedRecord(owner: StructuredDocumentStore) {
      const selected = await select(owner);
      if (!selected || selected.expiresAt !== deadline || !current()) return;
      return owner.forOrganization(target.scope.organizationId);
    }
    return {
      kind: "context-query" as const, request: structuredClone(request), expiresAt: prepared.expiresAt,
      isCurrent: current,
      async stillAllowed() {
        try {return await ownedTransaction(async owner => Boolean(await authorizedRecord(owner)), protect);}
        catch {return false;}
      },
      async validateInputs() {
        try {return await ownedTransaction(async owner => {
          const partition = await authorizedRecord(owner);
          if (!partition) return false;
          const compiled = await compileQuery!(owner, request, target.scope);
          return Boolean(compiled && current());
        }, protect);} catch {return false;}
      },
      async inspect() {
        try {return await ownedTransaction(async owner => {
          const partition = await authorizedRecord(owner);
          return partition ? inspectStructuredContextPlanTask(partition, effect) : undefined;
        }, protect);} catch {return undefined;}
      },
      async reserve() {
        try {return await ownedTransaction(async owner => {
          const partition = await authorizedRecord(owner);
          if (!partition) return;
          const previous = await inspectStructuredContextPlanTask(partition, effect);
          if (previous.kind !== "absent") return previous;
          const compiled = await compileQuery!(owner, request, target.scope);
          if (!compiled || !current()) return;
          if (!await fenceStructuredApprovedPlan(partition, target, approvalRevision)) return;
          const digest = sourceDigest(compiled);
          const reserved = await reserveStructuredContextPlanTask(partition, effect, digest, now());
          return reserved.kind === "new" ? {...reserved, compiled, sourceDigest: digest} : reserved;
        }, protect);} catch {return undefined;}
      },
      async issue(taskId: string, expectedSourceDigest: string): Promise<"issued" | "denied" | "unconfirmed"> {
        try {
          const issued = await ownedTransaction(async owner => {
            const partition = await authorizedRecord(owner);
            if (!partition) return false;
            const compiled = await compileQuery!(owner, request, target.scope);
            if (!compiled || sourceDigest(compiled) !== expectedSourceDigest || !current() ||
                !await fenceStructuredApprovedPlan(partition, target, approvalRevision)) return false;
            return issueStructuredContextPlanTask(partition, effect, taskId, expectedSourceDigest, now());
          }, protect);
          return issued ? "issued" : "denied";
        } catch {return "unconfirmed";}
      },
      async accept(taskId: string) {
        // Already admitted outcome recording does not depend on the caller's
        // continuing authority to see the result or approve another step.
        try {return await ownedTransaction(owner => acceptStructuredContextPlanTask(
          owner.forOrganization(target.scope.organizationId), effect, taskId, now()), () => {});}
        catch {return false;}
      },
      async recordNotStarted(taskId: string, sourceDigest: string) {
        // Record this already observed owning-call outcome after revocation as
        // well. It never grants another start or outward disclosure authority.
        try {return await ownedTransaction(owner => recordStructuredContextTaskNotStarted(
          owner.forOrganization(target.scope.organizationId), effect, taskId, sourceDigest, now()), () => {});}
        catch {return false;}
      },
      async readReceipt() {
        try {return await ownedTransaction(async owner => {
          const partition = await authorizedRecord(owner);
          if (!partition) return;
          const result = await inspectStructuredContextPlanTask(partition, effect);
          return result.kind === "accepted" ? result.reference : undefined;
        }, protect);} catch {return undefined;}
      },
      publishIfCurrent(publish: () => boolean) {
        return publishIfCurrent(publish, async partition => (await inspectStructuredContextPlanTask(partition, effect)).kind === "accepted");
      },
    };
  }

  const normalOperations = createStructuredHeadlessOperationStore(documents, now, {
    async authorize(owner, scope, operation) {
      if (!current() || !sameScope(scope, target.scope) || operation !== request.operation) return false;
      const confirmed = await select(owner);
      return Boolean(confirmed && current() && confirmed.expiresAt === deadline &&
        confirmed.request.operation === operation && stepKey(target, confirmed.request, step) === key &&
        sum(serializeHeadlessMutationInput(confirmed.request)) === fingerprint);
    },
    async fenceMutation(owner) {
      return current() && await fenceStructuredApprovedPlan(owner.forOrganization(target.scope.organizationId), target, approvalRevision);
    },
  });
  const operations: Pick<HeadlessOperationStorePort, "run"> = {
    async run(input) {
      if (!current() || !input.isCurrent() || !sameScope(input.scope, target.scope) || input.operation !== request.operation ||
          input.key !== request.input.idempotencyKey || input.fingerprint !== fingerprint) return denied;
      return normalOperations.run({ ...input, key, isCurrent: () => current() && input.isCurrent() });
    },
  };
  return {
    kind: "system" as const,
    request: structuredClone(request.operation === "systems.apply-edits" ? headlessOriginalSystemDesignRequest(request) : request), isCurrent: current, operations, expiresAt: prepared.expiresAt,
    publishIfCurrent: (publish: () => boolean) => publishIfCurrent(publish),
  };
}

/** Original predecessor receipts only. This supplies no approval, mutation or
 * retry authority. Call within the actual approved-plan policy transaction. */
export async function hasStructuredHeadlessPriorStepReceipts(partition: StructuredDocumentStore,
  target: HeadlessPlanReviewTarget, approved: NonNullable<Awaited<ReturnType<typeof readStructuredApprovedPlan>>>,
  beforeStep: number, approvalRevision: number, now: () => number, isCurrent: () => boolean,
  contextResultRootDirectory?: string,
  readSystemTestOutcome?: (request: HeadlessSystemTestPlanRequest, step: number) => Promise<boolean>,
  readImageTaskOutcome?: (request: Extract<HeadlessBuildPlanRequest, {operation: "models.generate-image"}>, step: number) => Promise<boolean>,
  readImageImportOutcome?: (request: Extract<HeadlessBuildPlanRequest, {operation: "models.import-images"}>, step: number) => Promise<boolean>): Promise<boolean> {
  if (readSystemTestOutcome !== undefined && (typeof readSystemTestOutcome !== "function" || types.isProxy(readSystemTestOutcome))) return false;
  if (readImageTaskOutcome !== undefined && (typeof readImageTaskOutcome !== "function" || types.isProxy(readImageTaskOutcome))) return false;
  if (readImageImportOutcome !== undefined && (typeof readImageImportOutcome !== "function" || types.isProxy(readImageImportOutcome))) return false;
  if (partition.organizationId !== target.scope.organizationId || !isCurrent() || !Number.isSafeInteger(beforeStep) ||
      beforeStep < 1 || beforeStep > approved.requests.length || !Number.isSafeInteger(approvalRevision) || approvalRevision < 1) return false;
  const requests: readonly HeadlessBuildPlanRequest[] = approved.requests;
  if (requests.some(request => request.operation === "models.import-images") && readImageImportOutcome === undefined) return false;
  if (requests.some(request => request.operation === "models.generate-image") && readImageTaskOutcome === undefined) return false;
  const timestampBefore = (deadline: number) => {const time = now(); return Number.isSafeInteger(time) && time >= 0 && time < deadline;};
  for (let index = 0; index < beforeStep - 1; index++) {
      const previous = requests[index];
      if (!previous || previous.operation === "workspaces.apply-action") return false;
      if (previous.operation === "models.import-images") {
        if (!readImageImportOutcome || isCurrent() !== true) return false;
        const pending: unknown = readImageImportOutcome(previous, index + 1);
        const observed = observeOriginalModelPromise(pending, value => ({value}), () => ({value: false}));
        if (!observed || Object.getOwnPropertyDescriptor(pending, "then")) return false;
        const result = await observed as {value: unknown};
        if (result.value !== true || isCurrent() !== true || !timestampBefore(approved.expiresAt)) return false;
        continue;
      }
      if (previous.operation === "models.generate-image") {
        if (!readImageTaskOutcome || isCurrent() !== true) return false;
        const pending: unknown = readImageTaskOutcome(previous, index + 1);
        const observed = observeOriginalModelPromise(pending, value => ({value}), () => ({value: false}));
        if (!observed || Object.getOwnPropertyDescriptor(pending, "then")) return false;
        const result = await observed as {value: unknown};
        if (result.value !== true || isCurrent() !== true || !timestampBefore(approved.expiresAt)) return false;
        continue;
      }
      const previousTraining = approved.modelTrainings?.find(binding => binding.step === index + 1);
      const received = previous.operation === "systems.request-build"
        ? (await inspectStructuredHeadlessSystemBuildAttempt(partition, {target, request: previous, step: index + 1, approvalRevision})).kind === "accepted"
        : previous.operation === "assets.transition-draft"
        ? (await inspectStructuredHeadlessAssetDraftTransition(partition, assetTransitionEffect(target, previous, index + 1, approvalRevision), now())).kind === "committed"
        : previous.operation === "assets.change-draft"
        ? (await inspectStructuredHeadlessAssetDraftChange(partition, assetDraftEffect(target, previous, index + 1, approvalRevision), now())).kind === "committed"
        : previous.operation === "assets.change-plan"
        ? (await inspectStructuredHeadlessAssetPlanChange(partition, assetPlanEffect(target, previous, index + 1, approvalRevision), now())).kind === "committed"
        : previous.operation === "models.save-training"
        ? (await inspectStructuredModelTrainingSave(partition, trainingSaveEffect(target, previous, index + 1, approvalRevision))).kind === "committed"
        : previous.operation === "models.train"
        ? previousTraining && (await inspectStructuredTrainingPlanTask(partition, trainingTaskEffect(target, previous,
          index + 1, approvalRevision, previousTraining))).kind === "accepted"
        : previous.operation === "models.save-download"
        ? (await inspectStructuredModelReferenceSave(partition, modelReferenceEffect(target, previous, index + 1, approvalRevision))).kind === "committed"
        : previous.operation === "models.download"
        ? (await inspectStructuredModelPlanTask(partition, modelTaskEffect(target, previous, index + 1, approvalRevision))).kind === "accepted"
        : previous.operation === "data.save-local-source"
        ? await readCommittedStructuredLocalFilePlanEffect(partition, localFileEffect(target, previous, index + 1))
        : previous.operation === "data.save-provider-source"
          ? await readCommittedStructuredProviderFilePlanEffect(partition, providerFileEffect(target, previous, index + 1))
          : previous.operation === "data.prepare-local-dataset"
            ? (await inspectStructuredDatasetPlanTask(partition, datasetTaskEffect(target, previous, index + 1, approvalRevision))).kind === "accepted"
            : previous.operation === "data.save-prepared-dataset"
              ? await readCommittedStructuredDatasetResult(partition, datasetResultEffect(target, previous, index + 1, approvalRevision))
            : previous.operation === "context.generate-pack" || previous.operation === "context.generate-rag" || previous.operation === "context.query"
              ? (await inspectStructuredContextPlanTask(partition, contextTaskEffect(target, previous, index + 1, approvalRevision))).kind === "accepted"
            : previous.operation === "context.save-result"
              ? await readCommittedStructuredContextResult(partition, contextResultRootDirectory!, contextResultEffect(target, previous, index + 1, approvalRevision))
          : previous.operation === "systems.test-build"
            ? readSystemTestOutcome !== undefined && await readSystemTestOutcome(previous, index + 1) === true
          : previous.operation === "systems.approve-release" || previous.operation === "systems.invoke-lifecycle"
            ? false
          : await hasStructuredHeadlessOperationReceipt(partition, target.scope, previous.operation,
          stepKey(target, previous, index + 1), sum(serializeHeadlessMutationInput(previous)));
      if (!received) return false;
      if (!isCurrent() || !timestampBefore(approved.expiresAt)) return false;
    }
  return true;
}

function sameScope(left: HeadlessOperationScope, right: HeadlessOperationScope) {
  return left.organizationId === right.organizationId && left.workspaceId === right.workspaceId &&
    left.principalId === right.principalId && left.registeredClientId === right.registeredClientId;
}

function sum(value: string) { return createHash("sha256").update(value, "utf8").digest("hex"); }

function stepKey(target: HeadlessPlanReviewTarget, request: HeadlessBuildPlanRequest, step: number) {
  const family = request.operation === "assets.transition-draft" ? "aisb-approved-asset-transition-step-v1" : request.operation === "assets.change-draft" ? "aisb-approved-asset-draft-step-v1" : request.operation === "assets.change-plan" ? "aisb-approved-asset-plan-step-v1" : request.operation === "models.save-training" ? "aisb-approved-trained-model-save-step-v1" :
    request.operation === "models.train" ? "aisb-approved-model-training-step-v1" :
    request.operation === "models.save-download" ? "aisb-approved-model-reference-step-v1" :
    request.operation === "models.download" ? "aisb-approved-model-download-step-v1" :
    request.operation === "context.query" ? "aisb-approved-context-query-step-v1" :
    request.operation === "context.save-result" ? "aisb-approved-context-result-step-v1" :
    request.operation === "context.generate-rag" ? "aisb-approved-context-rag-step-v1" :
    request.operation === "context.generate-pack" ? "aisb-approved-context-pack-step-v1" :
    request.operation === "data.save-prepared-dataset" ? "aisb-approved-dataset-result-step-v1" :
    request.operation === "data.prepare-local-dataset" ? "aisb-approved-local-dataset-step-v1" :
    request.operation === "data.save-provider-source" ? "aisb-approved-provider-file-step-v1" :
    request.operation === "data.save-local-source" ? "aisb-approved-local-file-step-v1" : "aisb-approved-system-step-v1";
  const parts = [family, target.hostIncarnationId, target.fingerprint, step, request.input.idempotencyKey];
  const hex = sum(JSON.stringify(request.operation === "data.prepare-local-dataset" || request.operation === "data.save-prepared-dataset" ||
    request.operation === "context.generate-pack" || request.operation === "context.generate-rag" || request.operation === "context.save-result" || request.operation === "context.query" || request.operation === "models.download" || request.operation === "models.save-download" || request.operation === "models.train" || request.operation === "models.save-training" || request.operation === "assets.change-draft" || request.operation === "assets.transition-draft" ?
    [...parts, target.scope.organizationId, target.scope.workspaceId, target.scope.principalId, target.scope.registeredClientId] : parts));
  // Keep the existing validated internal UUID shape. The plan and ordinal
  // reserve a different key even when two proposals reuse a supplied key.
  return [hex.slice(0, 8), hex.slice(8, 12), "4" + hex.slice(13, 16),
    "8" + hex.slice(17, 20), hex.slice(20, 32)].join("-");
}

function assetDraftEffect(target: HeadlessPlanReviewTarget, request: HeadlessAssetDraftChangeRequest,
  step: number, approvalRevision: number): AssetDraftChangeEffect {
  return {target, request, step, approvalRevision};
}

function assetPlanEffect(target: HeadlessPlanReviewTarget, request: HeadlessAssetPlanChangeRequest,
  step: number, approvalRevision: number): AssetPlanChangeEffect {
  return {target, request, step, approvalRevision};
}

function modelTaskEffect(target: HeadlessPlanReviewTarget, request: HeadlessModelDownloadPlanRequest,
  step: number, approvalRevision: number): ModelPlanTaskEffect {
  return {key: stepKey(target, request, step), target, request, step, approvalRevision};
}

function trainingSaveEffect(target: HeadlessPlanReviewTarget, request: HeadlessModelTrainingSavePlanRequest,
  step: number, approvalRevision: number): ModelTrainingSaveEffect {
  return {key: stepKey(target, request, step), target, step, approvalRevision,
    taskId: request.input.taskId, candidateDigest: request.input.candidateDigest, name: request.input.name};
}
function trainingTaskEffect(target: HeadlessPlanReviewTarget, request: HeadlessModelTrainingPlanRequest,
  step: number, approvalRevision: number, binding: ModelTrainingReviewBinding): TrainingPlanTaskEffect {
  return {key: stepKey(target, request, step), target, request, step, approvalRevision, binding};
}
function matchesTrainingMetadata(value: unknown, request: HeadlessModelTrainingPlanRequest, stored: ModelTrainingReviewBinding): boolean {
  try {
    const row = readStrictPassiveRecord(copyHeadlessModelWorkflowData(value), ["request", "inputs", "proposalDigest",
      "trainingApprovalRequired", "resultSaveApprovalRequired", "installationPermission", "publicationPermission"]);
    if (Object.keys(row).length !== 7 || !isDeepStrictEqual(row.request, request) || row.trainingApprovalRequired !== true ||
        row.resultSaveApprovalRequired !== true || row.installationPermission !== "not-granted" || row.publicationPermission !== "not-granted") return false;
    const fresh = readModelTrainingReviewBindings([{step: 1, inputs: row.inputs, proposalDigest: row.proposalDigest}], [request])?.[0];
    // Compare every fact, preserving array order. The original stored encoding
    // and digest remain the effect identity even when fresh compilation is canonical.
    return Boolean(fresh && isDeepStrictEqual(fresh.inputs, stored.inputs));
  } catch {return false;}
}
function modelReferenceEffect(target: HeadlessPlanReviewTarget, request: HeadlessModelReferenceSavePlanRequest,
  step: number, approvalRevision: number): ModelReferenceSaveEffect {
  return {key: stepKey(target, request, step), target, step, approvalRevision, taskId: request.input.taskId,
    manifestDigest: request.input.sourceManifest.manifestDigest, name: request.input.name};
}
function freezeModelData<T>(value: T): T {
  if (value && typeof value === "object") {for (const child of Object.values(value)) freezeModelData(child); Object.freeze(value);}
  return value;
}

function contextTaskEffect(target: HeadlessPlanReviewTarget, request: HeadlessContextGenerationPlanRequest | HeadlessContextQueryPlanRequest,
  step: number, approvalRevision: number): ContextPlanTaskEffect {
  return {key: stepKey(target, request, step), target, request, step, approvalRevision};
}

function contextResultEffect(target: HeadlessPlanReviewTarget, request: HeadlessContextResultSavePlanRequest,
  step: number, approvalRevision: number): ContextResultSaveEffect {
  return {key: stepKey(target, request, step), target, step, approvalRevision,
    taskId: request.input.taskId, reportFingerprint: request.input.reportFingerprint};
}

function datasetTaskEffect(target: HeadlessPlanReviewTarget, request: HeadlessLocalDatasetPlanRequest,
  step: number, approvalRevision: number): DatasetPlanTaskEffect {
  return {key: stepKey(target, request, step), target, request, step, approvalRevision};
}

function datasetResultEffect(target: HeadlessPlanReviewTarget, request: HeadlessDatasetResultSavePlanRequest,
  step: number, approvalRevision: number): DatasetResultSaveEffect {
  return {key: stepKey(target, request, step), target, request, step, approvalRevision};
}

function localFileEffect(target: HeadlessPlanReviewTarget, request: HeadlessLocalFileSavePlanRequest, step: number): LocalFilePlanEffect {
  const { idempotencyKey: _key, ...selected } = request.input;
  const { organizationId, principalId, registeredClientId } = target.scope;
  return { key: stepKey(target, request, step), selection: { organizationId, principalId, registeredClientId, target: selected } };
}

function providerFileEffect(target: HeadlessPlanReviewTarget, request: HeadlessProviderFileSavePlanRequest, step: number): ProviderFilePlanEffect {
  const { idempotencyKey: _key, ...selected } = request.input;
  const { organizationId, principalId, registeredClientId } = target.scope;
  return { key: stepKey(target, request, step), selection: { organizationId, principalId, registeredClientId, target: selected } };
}

function assetTransitionEffect(target: HeadlessPlanReviewTarget, request: HeadlessAssetDraftTransitionRequest,
  step: number, approvalRevision: number): AssetDraftTransitionEffect {
  return {target, request, step, approvalRevision};
}
