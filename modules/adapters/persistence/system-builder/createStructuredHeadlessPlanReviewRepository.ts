import { createHash } from "node:crypto";
import {types} from "node:util";
import type {
  HeadlessPlanReviewQuery, HeadlessPlanReviewRepository, HeadlessPlanReviewResult, HeadlessPlanReviewState,
  HeadlessPlanReviewTarget,
  HeadlessPlanReviewListEntry, HeadlessPlanReviewListResult, HeadlessPlanReviewListTarget,
} from "../../../application/ports/system-builder/headless-build-plan-review.port";
import { HEADLESS_MAX_BUILD_PLAN_STEPS, isDesktopHeadlessClientId, isHeadlessHostIncarnationId,
  parseHeadlessBuildPlanProposal, HEADLESS_PLAN_REVIEW_MAX_REQUEST_BYTES, type HeadlessBuildPlanRequest } from "../../../contracts/headless";
import {serializeHeadlessMutationInput, type HeadlessContextGenerationPlanRequest, type HeadlessContextQueryPlanRequest} from "../../../contracts/headless";
import type {ApprovedContextEmbeddingModelWitness} from "../../../application/ports/context-management";
import {readApprovedContextEmbeddingModelWitness} from "../../../application/use-cases/context-management/approved-context-embedding-model";
import { isOrganizationId } from "../../../contracts/organization";
import { copyBoundedPassiveData, hasKnownPassiveCredential, readStrictPassiveRecord } from "../../../contracts/shared";
import { isWorkspaceId } from "../../../contracts/workspace";
import type { StructuredDocumentStore } from "../shared";
import { HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE } from "./createStructuredHeadlessOperationStore";
import {readModelDownloadReviewBindings, type ModelDownloadReviewBinding} from "./headlessModelDownloadReviewBindings";
import {readModelTrainingReviewBindings, type ModelTrainingReviewBinding} from "./headlessModelTrainingReviewBindings";
import {captureHeadlessAssetPlanningMethod} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {observeOriginalModelPromise} from "../../../application/use-cases/model/original-model-task-support";

const REVIEWS = "headless/system-builder/plan-reviews";
const COUNTS = "headless/system-builder/plan-review-counts";
const APPROVAL_LIST = "headless/system-builder/plan-approval-list";
const EXECUTION_FENCE = "headless/system-builder/plan-execution-fences";
const MAX_ACTIVE_PLAN_REVIEWS = 32;
const REVIEW_MS = 15 * 60 * 1_000;
const denied = { ok: false, code: "forbidden" } as const;
const expired = { ok: false, code: "expired" } as const;
const unconfirmed = { ok: false, code: "unconfirmed" } as const;
const capacity = { ok: false, code: "capacity" } as const;
type Failure = Extract<HeadlessPlanReviewResult, { ok: false }>;
type Action = "propose" | "read" | "decide";
type Proposal = Extract<ReturnType<typeof parseHeadlessBuildPlanProposal>, { ok: true }>;
export interface ContextPlanModelBinding {readonly step: number; readonly model: ApprovedContextEmbeddingModelWitness;}
type RecordValue = {readonly version: 1; readonly proposal: unknown; readonly state: HeadlessPlanReviewState} |
  {readonly version: 2; readonly proposal: unknown; readonly state: HeadlessPlanReviewState; readonly contextModels: readonly ContextPlanModelBinding[]} |
  {readonly version: 3; readonly proposal: unknown; readonly state: HeadlessPlanReviewState;
    readonly modelDownloads: readonly ModelDownloadReviewBinding[]; readonly contextModels?: readonly ContextPlanModelBinding[]} |
  {readonly version: 4; readonly proposal: unknown; readonly state: HeadlessPlanReviewState;
    readonly modelTrainings: readonly ModelTrainingReviewBinding[];
    readonly modelDownloads?: readonly ModelDownloadReviewBinding[]; readonly contextModels?: readonly ContextPlanModelBinding[]} |
  {readonly version: 5; readonly proposal: unknown; readonly state: HeadlessPlanReviewState;
    readonly modelTrainings?: readonly ModelTrainingReviewBinding[];
    readonly modelDownloads?: readonly ModelDownloadReviewBinding[]; readonly contextModels?: readonly ContextPlanModelBinding[]};

/** JSONB can reorder nested objects. Preserve the exact validated proposal's
 * representation without changing any public preview or approval fingerprint. */
type EncodedAssetReview = {readonly version: 6; readonly bindingVersion: RecordValue["version"];
  readonly proposalEncoding: "json-v1"; readonly proposalJson: string; readonly state: HeadlessPlanReviewState;
  readonly modelTrainings?: readonly ModelTrainingReviewBinding[];
  readonly modelDownloads?: readonly ModelDownloadReviewBinding[]; readonly contextModels?: readonly ContextPlanModelBinding[]};
type StoredRecordValue = RecordValue | EncodedAssetReview;
function encodeAssetReview(record: RecordValue): EncodedAssetReview {
  const {version, proposal, ...metadata} = record;
  const proposalJson = JSON.stringify(proposal);
  if (typeof proposalJson !== "string" || Buffer.byteLength(proposalJson, "utf8") > HEADLESS_PLAN_REVIEW_MAX_REQUEST_BYTES)
    throw new Error("Stored plan review exceeds its original proposal bound.");
  return {version: 6, bindingVersion: version, proposalEncoding: "json-v1", proposalJson, ...metadata};
}
function decodeStoredAssetReview(value: unknown) {
  const raw = readStrictPassiveRecord(value, ["version", "proposal", "state", "contextModels", "modelDownloads", "modelTrainings",
    "bindingVersion", "proposalEncoding", "proposalJson"]);
  const encoded = raw.version === 6;
  let version = raw.version, proposal = raw.proposal;
  const {state} = raw;
  if (encoded) {
    readStrictPassiveRecord(raw, ["version", "bindingVersion", "proposalEncoding", "proposalJson", "state", "contextModels", "modelDownloads", "modelTrainings"]);
    if (raw.proposalEncoding !== "json-v1" || typeof raw.bindingVersion !== "number" ||
        !Number.isInteger(raw.bindingVersion) || raw.bindingVersion < 1 || raw.bindingVersion > 5 ||
        typeof raw.proposalJson !== "string" || Buffer.byteLength(raw.proposalJson, "utf8") > HEADLESS_PLAN_REVIEW_MAX_REQUEST_BYTES)
      throw new Error("Stored plan review encoding is unavailable.");
    proposal = JSON.parse(raw.proposalJson);
    if (JSON.stringify(proposal) !== raw.proposalJson) throw new Error("Stored plan review encoding is unavailable.");
    version = raw.bindingVersion;
  } else {
    readStrictPassiveRecord(raw, ["version", "proposal", "state", "contextModels", "modelDownloads", "modelTrainings"]);
  }
  return {raw, encoded, version, proposal, state};
}

/** Metadata only inside the owned transaction. Provider IO must have finished
 * before propose(); compare that prepared data to this exact target and selection. */
export type BindModelDownloadReviews = (partition: StructuredDocumentStore, target: HeadlessPlanReviewTarget,
  requests: readonly HeadlessBuildPlanRequest[]) => Promise<readonly ModelDownloadReviewBinding[] | undefined>;

/** The optional fourth argument preserves legacy binders. New host revalidation
 * must require the actual owning transaction supplied here, never a retained
 * outer/root lookup or a new nested transaction. */
export type BindModelTrainingReviews = (partition: StructuredDocumentStore, target: HeadlessPlanReviewTarget,
  requests: readonly HeadlessBuildPlanRequest[], owningTransaction?: StructuredDocumentStore) => Promise<readonly ModelTrainingReviewBinding[] | undefined>;

/** Trusted metadata configuration only, never an untrusted wire capability. */
export interface ModelTrainingReviewOptions {
  readonly bind?: BindModelTrainingReviews;
  readonly allowStored?: boolean;
}
/** Separate trusted Save gates. Training/download support cannot enable them. */
export interface ModelTrainingSaveReviewOptions {readonly allowNew?: boolean; readonly allowStored?: boolean;}

function readContextModels(value: unknown, requests: readonly HeadlessBuildPlanRequest[]): readonly ContextPlanModelBinding[] | undefined {
  try {
    const expected = requests.flatMap((request, index) => request.operation === "context.generate-rag" ? [{request, step: index + 1}] : []);
    const rows = copyBoundedPassiveData(value);
    if (!expected.length || !Array.isArray(rows) || rows.length !== expected.length) return;
    return Object.freeze(rows.map((row, index) => {
      const raw = readStrictPassiveRecord(row, ["step", "model"]), target = expected[index];
      const model = readApprovedContextEmbeddingModelWitness(raw.model);
      if (raw.step !== target.step || !model || model.modelRecordId !== target.request.input.settings.modelRecordId ||
          model.modelUpdatedAt !== target.request.input.settings.modelUpdatedAt) throw new Error("The selected Context model is unavailable.");
      return Object.freeze({step: target.step, model});
    }));
  } catch {return;}
}

class ReviewWriteRetired extends Error {}

/** Private opt-in. The expected fingerprint is data, never an approval grant.
 * Validate current original metadata through the supplied owning transaction. */
export interface AssetPlanChangeReviewOptions {
  readonly allowNew?: boolean;
  readonly allowStored?: boolean;
  readonly validate?: (partition: StructuredDocumentStore, target: HeadlessPlanReviewTarget,
    requests: readonly HeadlessBuildPlanRequest[], owningTransaction: StructuredDocumentStore) => Promise<boolean | "stale">;
}

export type AssetDraftChangeReviewOptions = AssetPlanChangeReviewOptions;
export type AssetDraftTransitionReviewOptions = AssetPlanChangeReviewOptions;
export type SystemDesignChangeReviewOptions = AssetPlanChangeReviewOptions;
export type SystemBuildReviewOptions = AssetPlanChangeReviewOptions;
export type SystemTestReviewOptions = AssetPlanChangeReviewOptions;
export type SystemReleaseReviewOptions = AssetPlanChangeReviewOptions;
export type SystemOperationReviewOptions = AssetPlanChangeReviewOptions;
/** Original current-source metadata validation only. Prepare file observations
 * before the owned transaction; never load a model or hash files inside it. */
export type ImageGenerationReviewOptions = AssetPlanChangeReviewOptions;
/** Separate exact import source validator. Generation options cannot enable it. */
export type ImageImportReviewOptions = AssetPlanChangeReviewOptions;
export type WorkspaceActionReviewOptions = AssetPlanChangeReviewOptions;

export function createStructuredHeadlessPlanReviewRepository(
  documents: StructuredDocumentStore,
  policy: (owner: StructuredDocumentStore, target: HeadlessPlanReviewTarget, action: Action) => Promise<boolean>,
  now: () => number = Date.now,
  validateNewProposal?: (partition: StructuredDocumentStore) => Promise<true | false | "stale">,
  allowLocalFileSave = false,
  allowProviderFileSave = false,
  allowLocalDatasetPreparation = false,
  allowDatasetResultSave = false,
  allowContextPackGeneration = false,
  allowContextRagGeneration = false,
  bindContextModels?: (partition: StructuredDocumentStore, requests: readonly HeadlessBuildPlanRequest[]) =>
    Promise<readonly ContextPlanModelBinding[] | undefined>,
  allowContextResultSave = false,
  allowContextQuery = false,
  bindModelDownloads?: BindModelDownloadReviews,
  allowStoredModelDownloads = false,
  allowModelReferenceSave = false,
  training?: ModelTrainingReviewOptions,
  trainingSave?: ModelTrainingSaveReviewOptions,
  assets?: AssetPlanChangeReviewOptions,
  drafts?: AssetDraftChangeReviewOptions,
  transitions?: AssetDraftTransitionReviewOptions,
  designs?: SystemDesignChangeReviewOptions,
  builds?: SystemBuildReviewOptions,
  tests?: SystemTestReviewOptions,
  releases?: SystemReleaseReviewOptions,
  operations?: SystemOperationReviewOptions,
  images?: ImageGenerationReviewOptions,
  imports?: ImageImportReviewOptions,
  workspaceActions?: WorkspaceActionReviewOptions,
): HeadlessPlanReviewRepository {
  const proposedTrainingBinder = training?.bind;
  const bindModelTrainings = typeof proposedTrainingBinder === "function" ? proposedTrainingBinder : undefined;
  const allowStoredModelTraining = training?.allowStored === true;
  const allowNewTrainingSave = trainingSave?.allowNew === true, allowStoredTrainingSave = trainingSave?.allowStored === true;
  let allowNewAssetPlans = false, allowStoredAssetPlans = false;
  let validateAssetPlans: AssetPlanChangeReviewOptions["validate"];
  try {
    if (assets && !types.isProxy(assets)) {
      const values = readStrictPassiveRecord(assets, ["allowNew", "allowStored", "validate"]);
      validateAssetPlans = captureHeadlessAssetPlanningMethod<NonNullable<AssetPlanChangeReviewOptions["validate"]>>(assets, "validate");
      allowNewAssetPlans = values.allowNew === true && Boolean(validateAssetPlans);
      allowStoredAssetPlans = values.allowStored === true;
    }
  } catch {allowNewAssetPlans = false; allowStoredAssetPlans = false; validateAssetPlans = undefined;}
  let allowNewAssetDrafts = false, allowStoredAssetDrafts = false;
  let validateAssetDrafts: AssetDraftChangeReviewOptions["validate"];
  try {
    if (drafts && !types.isProxy(drafts)) {
      const values = readStrictPassiveRecord(drafts, ["allowNew", "allowStored", "validate"]);
      validateAssetDrafts = captureHeadlessAssetPlanningMethod<NonNullable<AssetDraftChangeReviewOptions["validate"]>>(drafts, "validate");
      allowNewAssetDrafts = values.allowNew === true && Boolean(validateAssetDrafts);
      allowStoredAssetDrafts = values.allowStored === true;
    }
  } catch {allowNewAssetDrafts = false; allowStoredAssetDrafts = false; validateAssetDrafts = undefined;}
  let allowNewAssetTransitions = false, allowStoredAssetTransitions = false;
  let validateAssetTransitions: AssetDraftTransitionReviewOptions["validate"];
  try {
    if (transitions && !types.isProxy(transitions)) {
      const values = readStrictPassiveRecord(transitions, ["allowNew", "allowStored", "validate"]);
      validateAssetTransitions = captureHeadlessAssetPlanningMethod<NonNullable<AssetDraftTransitionReviewOptions["validate"]>>(transitions, "validate");
      allowNewAssetTransitions = values.allowNew === true && Boolean(validateAssetTransitions);
      allowStoredAssetTransitions = values.allowStored === true;
    }
  } catch {allowNewAssetTransitions = false; allowStoredAssetTransitions = false; validateAssetTransitions = undefined;}
  let allowNewSystemDesigns = false, allowStoredSystemDesigns = false;
  let validateSystemDesigns: SystemDesignChangeReviewOptions["validate"];
  try {
    if (designs && !types.isProxy(designs)) {
      const values = readStrictPassiveRecord(designs, ["allowNew", "allowStored", "validate"]);
      validateSystemDesigns = captureHeadlessAssetPlanningMethod<NonNullable<SystemDesignChangeReviewOptions["validate"]>>(designs, "validate");
      allowNewSystemDesigns = values.allowNew === true && Boolean(validateSystemDesigns);
      allowStoredSystemDesigns = values.allowStored === true;
    }
  } catch {allowNewSystemDesigns = false; allowStoredSystemDesigns = false; validateSystemDesigns = undefined;}
  let allowNewSystemBuilds = false, allowStoredSystemBuilds = false;
  let validateSystemBuilds: SystemBuildReviewOptions["validate"];
  try {
    if (builds && !types.isProxy(builds)) {
      const values = readStrictPassiveRecord(builds, ["allowNew", "allowStored", "validate"]);
      validateSystemBuilds = captureHeadlessAssetPlanningMethod<NonNullable<SystemBuildReviewOptions["validate"]>>(builds, "validate");
      allowNewSystemBuilds = values.allowNew === true && Boolean(validateSystemBuilds);
      allowStoredSystemBuilds = values.allowStored === true;
    }
  } catch {allowNewSystemBuilds = false; allowStoredSystemBuilds = false; validateSystemBuilds = undefined;}
  let allowNewSystemTests = false, allowStoredSystemTests = false;
  let validateSystemTests: SystemTestReviewOptions["validate"];
  try {
    if (tests && !types.isProxy(tests)) {
      const values = readStrictPassiveRecord(tests, ["allowNew", "allowStored", "validate"]);
      validateSystemTests = captureHeadlessAssetPlanningMethod<NonNullable<SystemTestReviewOptions["validate"]>>(tests, "validate");
      allowNewSystemTests = values.allowNew === true && Boolean(validateSystemTests);
      allowStoredSystemTests = values.allowStored === true;
    }
  } catch {allowNewSystemTests = false; allowStoredSystemTests = false; validateSystemTests = undefined;}
  let allowNewSystemReleases = false, allowStoredSystemReleases = false;
  let validateSystemReleases: SystemReleaseReviewOptions["validate"];
  try {
    if (releases && !types.isProxy(releases)) {
      const values = readStrictPassiveRecord(releases, ["allowNew", "allowStored", "validate"]);
      validateSystemReleases = captureHeadlessAssetPlanningMethod<NonNullable<SystemReleaseReviewOptions["validate"]>>(releases, "validate");
      allowNewSystemReleases = values.allowNew === true && Boolean(validateSystemReleases);
      allowStoredSystemReleases = values.allowStored === true;
    }
  } catch {allowNewSystemReleases = false; allowStoredSystemReleases = false; validateSystemReleases = undefined;}
  let allowNewSystemOperations = false, allowStoredSystemOperations = false;
  let validateSystemOperations: SystemOperationReviewOptions["validate"];
  try {
    if (operations && !types.isProxy(operations)) {
      const values = readStrictPassiveRecord(operations, ["allowNew", "allowStored", "validate"]);
      validateSystemOperations = captureHeadlessAssetPlanningMethod<NonNullable<SystemOperationReviewOptions["validate"]>>(operations, "validate");
      allowNewSystemOperations = values.allowNew === true && Boolean(validateSystemOperations);
      allowStoredSystemOperations = values.allowStored === true;
    }
  } catch {allowNewSystemOperations = false; allowStoredSystemOperations = false; validateSystemOperations = undefined;}
  let allowNewImages = false, allowStoredImages = false;
  let validateImages: ImageGenerationReviewOptions["validate"];
  try {
    if (images && !types.isProxy(images)) {
      const values = readStrictPassiveRecord(images, ["allowNew", "allowStored", "validate"]);
      validateImages = captureHeadlessAssetPlanningMethod<NonNullable<ImageGenerationReviewOptions["validate"]>>(images, "validate");
      allowNewImages = values.allowNew === true && Boolean(validateImages);
      allowStoredImages = values.allowStored === true && Boolean(validateImages);
    }
  } catch {allowNewImages = false; allowStoredImages = false; validateImages = undefined;}
  async function validateImageSources(store: StructuredDocumentStore, target: HeadlessPlanReviewTarget,
    requests: readonly HeadlessBuildPlanRequest[], owner: StructuredDocumentStore, isCurrent: () => boolean) {
    if (!requests.some(request => request.operation === "models.generate-image")) return;
    if (!validateImages) return denied;
    const eligible = await validateImages(store, structuredClone(target), structuredClone(requests), owner);
    if (!isCurrent() || eligible !== true) return eligible === "stale" && isCurrent() ? {ok: false, code: "stale"} as const : denied;
  }
  let allowNewImports = false, allowStoredImports = false;
  let importValues: Record<string, unknown> | undefined, validateImports: ImageImportReviewOptions["validate"];
  try {
    if (imports && !types.isProxy(imports)) {
      importValues = readStrictPassiveRecord(imports, ["allowNew", "allowStored", "validate"]);
      validateImports = captureHeadlessAssetPlanningMethod<NonNullable<ImageImportReviewOptions["validate"]>>(imports, "validate");
      allowNewImports = importValues.allowNew === true && Boolean(validateImports);
      allowStoredImports = importValues.allowStored === true && Boolean(validateImports);
    }
  } catch {allowNewImports = false; allowStoredImports = false; importValues = undefined; validateImports = undefined;}
  const importsCurrent = () => {
    try {
      if (!importValues || !imports || types.isProxy(imports)) return false;
      const current = readStrictPassiveRecord(imports, ["allowNew", "allowStored", "validate"]);
      return Object.keys(current).length === Object.keys(importValues).length && Object.keys(importValues).every(key => current[key] === importValues![key]);
    } catch {return false;}
  };
  async function validateImportSources(store: StructuredDocumentStore, target: HeadlessPlanReviewTarget,
    requests: readonly HeadlessBuildPlanRequest[], owner: StructuredDocumentStore, isCurrent: () => boolean) {
    if (!validateImports || !importsCurrent() || !isCurrent()) return denied;
    const raw: unknown = validateImports(store, structuredClone(target), structuredClone(requests), owner);
    const observed = observeOriginalModelPromise(raw, value => ({value}), () => ({value: false}));
    if (!observed || Object.getOwnPropertyDescriptor(raw, "then")) return denied;
    const {value} = await observed as {value: unknown};
    if (!importsCurrent() || !isCurrent() || value !== true) return value === "stale" && importsCurrent() && isCurrent()
      ? {ok: false, code: "stale"} as const : denied;
  }
  let workspaceOptions: Record<string, unknown> | undefined;
  let validateWorkspace: WorkspaceActionReviewOptions["validate"];
  try {
    if (workspaceActions && !types.isProxy(workspaceActions)) {
      workspaceOptions = readStrictPassiveRecord(workspaceActions, ["allowNew", "allowStored", "validate"]);
      validateWorkspace = captureHeadlessAssetPlanningMethod<NonNullable<WorkspaceActionReviewOptions["validate"]>>(workspaceActions, "validate");
    }
  } catch {workspaceOptions = undefined; validateWorkspace = undefined;}
  const workspaceCurrent = () => {
    if (!workspaceOptions) return false;
    try {
      const latest = readStrictPassiveRecord(workspaceActions, ["allowNew", "allowStored", "validate"]);
      return Object.keys(latest).length === Object.keys(workspaceOptions).length &&
        Object.entries(workspaceOptions).every(([key, value]) => latest[key] === value);
    } catch {return false;}
  };
  const allowNewWorkspaceActions = () => workspaceCurrent() && workspaceOptions?.allowNew === true && Boolean(validateWorkspace);
  const allowStoredWorkspaceActions = () => workspaceCurrent() && workspaceOptions?.allowStored === true;
  async function validateWorkspaceSource(store: StructuredDocumentStore, target: HeadlessPlanReviewTarget,
    requests: readonly HeadlessBuildPlanRequest[], owner: StructuredDocumentStore, isCurrent: () => boolean) {
    if (!validateWorkspace || !workspaceCurrent() || !isCurrent()) return denied;
    const raw: unknown = validateWorkspace(store, structuredClone(target), structuredClone(requests), owner);
    const observed = observeOriginalModelPromise(raw, value => ({value}), () => ({value: false}));
    if (!observed || Object.getOwnPropertyDescriptor(raw, "then")) return denied;
    const {value} = await observed as {value: unknown};
    if (!workspaceCurrent() || !isCurrent()) return denied;
    if (value !== true) return value === "stale" ? {ok: false, code: "stale"} as const : denied;
  }
  if (documents.organizationId !== undefined || !documents.runInOwnedTransaction)
    throw new Error("Headless plan reviews require the platform transaction owner.");
  const runInOwnedTransaction = documents.runInOwnedTransaction.bind(documents);

  async function run<T>(
    input: HeadlessPlanReviewQuery, action: Action,
    visit: (store: StructuredDocumentStore, target: HeadlessPlanReviewTarget, key: string,
      requireFresh: (deadline: number) => boolean, owningTransaction: StructuredDocumentStore,
      trackCurrent: (guard: () => boolean) => void) => Promise<T>,
  ): Promise<T | Failure> {
    const target = { ...input.target, scope: { ...input.target.scope } };
    if (!validTarget(target) || !input.isCurrent()) return denied;
    const key = planKey(target);
    let deadline: number | undefined;
    let sourceFence: (() => boolean) | undefined;
    function requireFresh(value: number) {
      deadline = value;
      return currentTimeBefore(value);
    }
    function currentTimeBefore(value: number) {
      const timestamp = now();
      return nonnegativeInteger(timestamp) && timestamp < value;
    }
    function checkFence() {
      if (!input.isCurrent() || sourceFence && !sourceFence()) throw new ReviewWriteRetired();
      if (deadline !== undefined) {
        const fresh = currentTimeBefore(deadline);
        // The clock is a supplied callback too. Recheck original authority
        // after it returns and before the provider can commit a grant.
        if (!input.isCurrent() || sourceFence && !sourceFence() || !fresh) throw new ReviewWriteRetired();
      }
    }
    try {
      const outcome = await runInOwnedTransaction(async owner => {
        deadline = undefined;
        checkFence();
        if (!await policy(owner, target, action)) return denied;
        checkFence();
        return visit(owner.forOrganization(target.scope.organizationId), target, key, requireFresh, owner,
          guard => {sourceFence = guard; checkFence();});
      }, checkFence);
      if (!input.isCurrent() || sourceFence && !sourceFence()) return denied;
      const expiredNow = deadline !== undefined && !currentTimeBefore(deadline);
      if (!input.isCurrent() || sourceFence && !sourceFence()) return denied;
      return expiredNow ? expired : outcome;
    } catch (error) {
      if (error instanceof ReviewWriteRetired)
        return input.isCurrent() && deadline !== undefined && !currentTimeBefore(deadline) ? expired : denied;
      return unconfirmed;
    }
  }

  return {
    async propose(input) {
      const proposal = decodeProposal(input.proposal, input.target, allowLocalFileSave && Boolean(validateNewProposal),
        allowProviderFileSave && Boolean(validateNewProposal), allowLocalDatasetPreparation && Boolean(validateNewProposal),
        allowDatasetResultSave && Boolean(validateNewProposal), allowContextPackGeneration && Boolean(validateNewProposal),
        allowContextRagGeneration && Boolean(validateNewProposal), allowContextResultSave && Boolean(validateNewProposal),
        allowContextQuery && Boolean(validateNewProposal), Boolean(bindModelDownloads && validateNewProposal),
        allowModelReferenceSave && Boolean(validateNewProposal), Boolean(bindModelTrainings && validateNewProposal),
        allowNewTrainingSave && Boolean(validateNewProposal), allowNewAssetPlans, allowNewAssetDrafts, allowNewAssetTransitions, allowNewSystemDesigns, allowNewSystemBuilds, allowNewSystemTests, allowNewSystemReleases, allowNewSystemOperations, allowNewImages, allowNewImports, allowNewWorkspaceActions());
      if (!proposal) return { ok: false, code: "invalid" };
      return run(input, "propose", async (store, target, key, requireFresh, owningTransaction, trackCurrent) => {
        if (proposal.requests.some(request => request.operation === "models.import-images")) trackCurrent(importsCurrent);
        const workspaceAction = proposal.requests.some(request => request.operation === "workspaces.apply-action");
        if (workspaceAction) {
          trackCurrent(workspaceCurrent);
          const invalidWorkspace = await validateWorkspaceSource(store, target, proposal.requests, owningTransaction, input.isCurrent);
          if (invalidWorkspace) return invalidWorkspace;
        }
        const existing = await readReview(store, target, key);
        if (existing?.requests.some(request => request.operation === "systems.approve-release") && !allowNewSystemReleases) return denied;
        if (existing?.requests.some(request => request.operation === "systems.invoke-lifecycle") && !allowNewSystemOperations) return denied;
        if (existing?.requests.some(request => request.operation === "systems.test-build") && !allowNewSystemTests) return denied;
        if (existing?.requests.some(request => request.operation === "systems.request-build") && !allowNewSystemBuilds) return denied;
        if (existing?.requests.some(request => request.operation === "systems.apply-edits") && !allowNewSystemDesigns) return denied;
        if (existing?.requests.some(request => request.operation === "models.download") && !bindModelDownloads) return denied;
        if (existing?.requests.some(request => request.operation === "models.train") && !bindModelTrainings) return denied;
        if (existing?.requests.some(request => request.operation === "models.save-download") && !allowModelReferenceSave) return denied;
        if (existing?.requests.some(request => request.operation === "models.save-training") && !allowNewTrainingSave) return denied;
        if (existing?.requests.some(request => request.operation === "assets.transition-draft") && !allowNewAssetTransitions) return denied;
        if (existing?.requests.some(request => request.operation === "assets.change-draft") && !allowNewAssetDrafts) return denied;
        if (existing?.requests.some(request => request.operation === "assets.change-plan") && !allowNewAssetPlans) return denied;
        if (existing) {
          if (!requireFresh(existing.state.expiresAt)) return expired;
          if (existing.requests.some(request => request.operation === "models.import-images")) {
            if (!allowNewImports) return denied;
            const invalidImport = await validateImportSources(store, target, existing.requests, owningTransaction, () => input.isCurrent());
            if (invalidImport) return invalidImport;
          }
          if (existing.requests.some(request => request.operation === "models.generate-image")) {
            if (!allowNewImages) return denied;
            const invalidImage = await validateImageSources(store, target, existing.requests, owningTransaction, () => input.isCurrent());
            if (invalidImage) return invalidImage;
          }
          return snapshot(existing);
        }
        if (proposal.requests.some(request => request.operation === "models.import-images")) {
          const invalidImport = await validateImportSources(store, target, proposal.requests, owningTransaction, () => input.isCurrent());
          if (invalidImport) return invalidImport;
        }
        if (proposal.requests.some(request => request.operation === "models.generate-image")) {
          const invalidImage = await validateImageSources(store, target, proposal.requests, owningTransaction, () => input.isCurrent());
          if (invalidImage) return invalidImage;
        }
        if (proposal.requests.some(request => request.operation === "systems.approve-release")) {
          if (!validateSystemReleases || !allowNewSystemReleases) return denied;
          const eligible = await validateSystemReleases(store, structuredClone(target), structuredClone(proposal.requests), owningTransaction);
          if (eligible === "stale") return {ok: false, code: "stale"} as const;
          if (eligible !== true || !input.isCurrent()) return denied;
        }
        if (proposal.requests.some(request => request.operation === "systems.invoke-lifecycle")) {
          if (!validateSystemOperations || !allowNewSystemOperations) return denied;
          const eligible = await validateSystemOperations(store, structuredClone(target), structuredClone(proposal.requests), owningTransaction);
          if (eligible === "stale") return {ok: false, code: "stale"} as const;
          if (eligible !== true || !input.isCurrent()) return denied;
        }
        if (proposal.requests.some(request => request.operation === "systems.test-build")) {
          if (!validateSystemTests || !allowNewSystemTests) return denied;
          const eligible = await validateSystemTests(store, structuredClone(target), structuredClone(proposal.requests), owningTransaction);
          if (eligible === "stale") return {ok: false, code: "stale"} as const;
          if (eligible !== true || !input.isCurrent()) return denied;
        }
        if (proposal.requests.some(request => request.operation === "systems.request-build")) {
          if (!validateSystemBuilds || !allowNewSystemBuilds) return denied;
          const eligible = await validateSystemBuilds(store, structuredClone(target), structuredClone(proposal.requests), owningTransaction);
          if (eligible === "stale") return {ok: false, code: "stale"} as const;
          if (eligible !== true || !input.isCurrent()) return denied;
        }
        if (proposal.requests.some(request => request.operation === "systems.apply-edits")) {
          if (!validateSystemDesigns || !allowNewSystemDesigns) return denied;
          const eligible = await validateSystemDesigns(store, structuredClone(target), structuredClone(proposal.requests), owningTransaction);
          if (eligible === "stale") return {ok: false, code: "stale"} as const;
          if (eligible !== true || !input.isCurrent()) return denied;
        }
        if (proposal.requests.some(request => request.operation === "assets.change-plan")) {
          if (!validateAssetPlans || !allowNewAssetPlans) return denied;
          const eligible = await validateAssetPlans(store, structuredClone(target), structuredClone(proposal.requests), owningTransaction);
          if (eligible === "stale") return {ok: false, code: "stale"} as const;
          if (eligible !== true || !input.isCurrent()) return denied;
        }
        if (proposal.requests.some(request => request.operation === "assets.change-draft")) {
          if (!validateAssetDrafts || !allowNewAssetDrafts) return denied;
          const eligible = await validateAssetDrafts(store, structuredClone(target), structuredClone(proposal.requests), owningTransaction);
          if (eligible === "stale") return {ok: false, code: "stale"} as const;
          if (eligible !== true || !input.isCurrent()) return denied;
        }
        if (proposal.requests.some(request => request.operation === "assets.transition-draft")) {
          if (!validateAssetTransitions || !allowNewAssetTransitions) return denied;
          const eligible = await validateAssetTransitions(store, structuredClone(target), structuredClone(proposal.requests), owningTransaction);
          if (eligible === "stale") return {ok: false, code: "stale"} as const;
          if (eligible !== true || !input.isCurrent()) return denied;
        }
        const eligible = validateNewProposal ? await validateNewProposal(store) : true;
        if (eligible === "stale") return { ok: false, code: "stale" } as const;
        if (!eligible || !input.isCurrent()) return denied;
        const hasRag = proposal.requests.some(request => request.operation === "context.generate-rag");
        const contextModels = hasRag ? readContextModels(await bindContextModels?.(store, structuredClone(proposal.requests)), proposal.requests) : undefined;
        if ((hasRag && !contextModels) || !input.isCurrent()) return denied;
        const hasDownloads = proposal.requests.some(request => request.operation === "models.download");
        const modelDownloads = hasDownloads ? readModelDownloadReviewBindings(await bindModelDownloads?.(
          store, structuredClone(target), structuredClone(proposal.requests)), proposal.requests) : undefined;
        if ((hasDownloads && !modelDownloads) || !input.isCurrent()) return denied;
        const hasTraining = proposal.requests.some(request => request.operation === "models.train");
        const modelTrainings = hasTraining ? readModelTrainingReviewBindings(await bindModelTrainings?.(
          store, structuredClone(target), structuredClone(proposal.requests), owningTransaction), proposal.requests) : undefined;
        if ((hasTraining && !modelTrainings) || !input.isCurrent()) return denied;
        const countKey = sha256(JSON.stringify(scopeParts(target)));
        const count = await store.readDocument(COUNTS, countKey);
        const used = count ? readStrictPassiveRecord(count.value, ["value"]).value : 0;
        if (!nonnegativeInteger(used)) return unconfirmed;
        if (used >= HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE) return capacity;
        const createdAt = now();
        if (!nonnegativeInteger(createdAt) || createdAt > Number.MAX_SAFE_INTEGER - REVIEW_MS) return unconfirmed;
        const list = await readApprovalList(store, target);
        const currentRequests = list.requests.filter(request => request.expiresAt > createdAt);
        if (currentRequests.length >= MAX_ACTIVE_PLAN_REVIEWS) return capacity;
        const state: HeadlessPlanReviewState = { revision: 1, stepCount: proposal.requests.length,
          expiresAt: createdAt + REVIEW_MS, status: "pending", approvedSteps: 0 };
        if (!requireFresh(state.expiresAt)) return expired;
        const raw = {
          ...proposal.scope, steps: proposal.preview.steps.map(({ operation, input }) => ({ operation, ...input })),
        };
        const hasTrainingSave = proposal.requests.some(request => request.operation === "models.save-training");
        const record: RecordValue = hasTrainingSave ? {version: 5, proposal: raw, state,
          ...(modelTrainings ? {modelTrainings} : {}), ...(modelDownloads ? {modelDownloads} : {}), ...(contextModels ? {contextModels} : {})}
          : modelTrainings ? {version: 4, proposal: raw, state, modelTrainings,
          ...(modelDownloads ? {modelDownloads} : {}), ...(contextModels ? {contextModels} : {})} : modelDownloads ? {version: 3, proposal: raw, state, modelDownloads,
          ...(contextModels ? {contextModels} : {})} : contextModels ? {version: 2, proposal: raw, state, contextModels} : {version: 1, proposal: raw, state};
        const stored: StoredRecordValue = workspaceAction || proposal.requests.some(request => request.operation === "models.import-images" || request.operation === "models.generate-image" || request.operation === "assets.change-draft" || request.operation === "systems.apply-edits" || request.operation === "systems.request-build" || request.operation === "systems.test-build" || request.operation === "systems.approve-release" || request.operation === "systems.invoke-lifecycle")
          ? encodeAssetReview(record) : record;
        await store.writeDocument(REVIEWS, key, stored, { expectedRevision: 0 });
        await store.writeDocument(COUNTS, countKey, { value: used + 1 }, { expectedRevision: count?.revision ?? 0 });
        await store.writeDocument(APPROVAL_LIST, list.key, { requests: [{
          registeredClientId: target.scope.registeredClientId, fingerprint: target.fingerprint, expiresAt: state.expiresAt,
        }, ...currentRequests] }, { expectedRevision: list.revision });
        return snapshot({ state, preview: proposal.preview });
      });
    },
    async read(input) {
      return run(input, "read", async (store, target, key, requireFresh, _owner, trackCurrent) => {
        const review = await readReview(store, target, key);
        if (!review) return denied;
        if (review.requests.some(request => request.operation === "workspaces.apply-action")) {
          if (!allowStoredWorkspaceActions()) return denied;
          trackCurrent(workspaceCurrent);
        }
        if (review.requests.some(request => request.operation === "models.import-images")) {
          trackCurrent(importsCurrent); if (!allowStoredImports) return denied;
        }
        if (review.requests.some(request => request.operation === "models.generate-image") && !allowStoredImages) return denied;
        if (review.requests.some(request => request.operation === "systems.approve-release") && !allowStoredSystemReleases) return denied;
        if (review.requests.some(request => request.operation === "systems.invoke-lifecycle") && !allowStoredSystemOperations) return denied;
        if (review.requests.some(request => request.operation === "systems.test-build") && !allowStoredSystemTests) return denied;
        if (review.requests.some(request => request.operation === "systems.request-build") && !allowStoredSystemBuilds) return denied;
        if (review.requests.some(request => request.operation === "systems.apply-edits") && !allowStoredSystemDesigns) return denied;
        if (review.requests.some(request => request.operation === "assets.change-draft") && !allowStoredAssetDrafts) return denied;
        if (review.requests.some(request => request.operation === "assets.transition-draft") && !allowStoredAssetTransitions) return denied;
        if (review.requests.some(request => request.operation === "assets.change-plan") && !allowStoredAssetPlans) return denied;
        if (review.requests.some(request => request.operation === "models.download") && !bindModelDownloads && allowStoredModelDownloads !== true) return denied;
        if (review.requests.some(request => request.operation === "models.train") && !bindModelTrainings && !allowStoredModelTraining) return denied;
        if (review.requests.some(request => request.operation === "models.save-download") && !allowModelReferenceSave) return denied;
        if (review.requests.some(request => request.operation === "models.save-training") && !allowNewTrainingSave && !allowStoredTrainingSave) return denied;
        return requireFresh(review.state.expiresAt) ? snapshot(review) : expired;
      });
    },
    async decide(input) {
      return run(input, "decide", async (store, target, key, requireFresh, owningTransaction, trackCurrent) => {
        const review = await readReview(store, target, key);
        if (!review) return denied;
        const workspaceAction = review.requests.some(request => request.operation === "workspaces.apply-action");
        if (workspaceAction) {
          if (!allowStoredWorkspaceActions()) return denied;
          trackCurrent(workspaceCurrent);
        }
        if (review.requests.some(request => request.operation === "models.import-images")) {
          trackCurrent(importsCurrent); if (!allowStoredImports) return denied;
        }
        if (review.requests.some(request => request.operation === "models.generate-image") && !allowStoredImages) return denied;
        if (review.requests.some(request => request.operation === "systems.approve-release") && !allowStoredSystemReleases) return denied;
        if (review.requests.some(request => request.operation === "systems.invoke-lifecycle") && !allowStoredSystemOperations) return denied;
        if (review.requests.some(request => request.operation === "systems.test-build") && !allowStoredSystemTests) return denied;
        if (review.requests.some(request => request.operation === "systems.request-build") && !allowStoredSystemBuilds) return denied;
        if (review.requests.some(request => request.operation === "systems.apply-edits") && !allowStoredSystemDesigns) return denied;
        if (review.requests.some(request => request.operation === "assets.change-draft") && !allowStoredAssetDrafts) return denied;
        if (review.requests.some(request => request.operation === "assets.transition-draft") && !allowStoredAssetTransitions) return denied;
        if (review.requests.some(request => request.operation === "assets.change-plan") && !allowStoredAssetPlans) return denied;
        if (review.requests.some(request => request.operation === "models.download") && !bindModelDownloads && allowStoredModelDownloads !== true) return denied;
        if (review.requests.some(request => request.operation === "models.train") && !bindModelTrainings && !allowStoredModelTraining) return denied;
        if (review.requests.some(request => request.operation === "models.save-download") && !allowModelReferenceSave) return denied;
        if (review.requests.some(request => request.operation === "models.save-training") && !allowNewTrainingSave && !allowStoredTrainingSave) return denied;
        if (!requireFresh(review.state.expiresAt)) return expired;
        const previous = review.state;
        const outcome = input.update({ ...previous });
        if (!outcome.ok) return outcome;
        const state = readState(outcome.state, previous.revision + 1, previous.stepCount);
        if (state.expiresAt !== previous.expiresAt) return unconfirmed;
        if (workspaceAction && state.approvedSteps > previous.approvedSteps) {
          const invalidWorkspace = await validateWorkspaceSource(store, target, review.requests, owningTransaction, input.isCurrent);
          if (invalidWorkspace) return invalidWorkspace;
        }
        // Source changes must prevent a grant without preventing safe denial,
        // cancellation or revocation under the original authorized decision.
        if (review.requests.some(request => request.operation === "models.import-images") &&
            (state.approvedSteps > previous.approvedSteps || state.status === "approved" && previous.status !== "approved")) {
          const invalidImport = await validateImportSources(store, target, review.requests, owningTransaction, () => input.isCurrent());
          if (invalidImport) return invalidImport;
        }
        if (review.requests.some(request => request.operation === "models.generate-image") &&
            (state.approvedSteps > previous.approvedSteps || state.status === "approved" && previous.status !== "approved")) {
          const invalidImage = await validateImageSources(store, target, review.requests, owningTransaction, () => input.isCurrent());
          if (invalidImage) return invalidImage;
        }
        await store.writeDocument(REVIEWS, key, {...review.persistedRecord, state} satisfies StoredRecordValue,
          { expectedRevision: previous.revision });
        if (!await writeExecutionFence(store, key, previous.revision, state.revision))
          throw new Error("The approval execution fence changed.");
        if (state.status === "cancelled" || state.status === "denied" || state.status === "revoked") {
          const list = await readApprovalList(store, target);
          const requests = list.requests.filter(reference => reference.fingerprint !== target.fingerprint ||
            reference.registeredClientId !== target.scope.registeredClientId);
          if (requests.length !== list.requests.length)
            await store.writeDocument(APPROVAL_LIST, list.key, { requests }, { expectedRevision: list.revision });
        }
        return { ok: true, state } as const;
      });
    },
  };
}

/** Interactive approval owners may read/decide existing bound Model proposals.
 * They receive no proposal method and cannot replace provider preparation. */
export function createStructuredHeadlessStoredPlanReviewRepository(
  documents: StructuredDocumentStore,
  policy: Parameters<typeof createStructuredHeadlessPlanReviewRepository>[1],
  now: () => number = Date.now,
  allowModelDownloads = false,
  allowModelReferenceSave = false,
  allowModelTraining = false,
  allowModelTrainingSave = false,
  allowAssetPlanChanges = false,
  allowAssetDraftChanges = false,
  allowAssetDraftTransitions = false,
  allowSystemDesignChanges = false,
  allowSystemBuilds = false,
  allowSystemTests = false,
  allowSystemReleases = false,
  allowSystemOperations = false,
  images?: ImageGenerationReviewOptions,
  imports?: ImageImportReviewOptions,
  workspaceActions?: WorkspaceActionReviewOptions,
): Pick<HeadlessPlanReviewRepository, "read" | "decide"> {
  const store = createStructuredHeadlessPlanReviewRepository(documents, policy, now, undefined,
    false, false, false, false, false, false, undefined, false, false, undefined, allowModelDownloads === true, allowModelReferenceSave === true,
    {allowStored: allowModelTraining === true}, {allowStored: allowModelTrainingSave === true}, {allowStored: allowAssetPlanChanges === true}, {allowStored: allowAssetDraftChanges === true}, {allowStored: allowAssetDraftTransitions === true}, {allowStored: allowSystemDesignChanges === true}, {allowStored: allowSystemBuilds === true}, {allowStored: allowSystemTests === true}, {allowStored: allowSystemReleases === true}, {allowStored: allowSystemOperations === true}, images, imports, workspaceActions);
  return {read: store.read, decide: store.decide};
}

function validTarget(target: HeadlessPlanReviewTarget) {
  return validListTarget(target) && isDesktopHeadlessClientId(target.scope.registeredClientId) && validFingerprint(target.fingerprint);
}

function scopeParts({ scope }: HeadlessPlanReviewTarget) {
  return [scope.organizationId, scope.workspaceId, scope.principalId, scope.registeredClientId];
}

function planKey(target: HeadlessPlanReviewTarget) {
  return sha256(JSON.stringify([...scopeParts(target), target.hostIncarnationId, target.fingerprint]));
}

function sha256(value: string) { return createHash("sha256").update(value, "utf8").digest("hex"); }

function decodeProposal(value: unknown, target: HeadlessPlanReviewTarget, allowLocalFileSave: boolean, allowProviderFileSave = false,
  allowLocalDatasetPreparation = false, allowDatasetResultSave = false, allowContextPackGeneration = false, allowContextRagGeneration = false,
  allowContextResultSave = false, allowContextQuery = false, allowModelDownload = false, allowModelReferenceSave = false, allowModelTraining = false,
  allowModelTrainingSave = false, allowAssetPlanChanges = false, allowAssetDraftChanges = false, allowAssetDraftTransitions = false, allowSystemDesignChanges = false, allowSystemBuilds = false, allowSystemTests = false, allowSystemReleases = false, allowSystemOperations = false, allowModelImageGeneration = false, allowModelImageImport = false, allowWorkspaceActions = false) {
  const proposal = parseHeadlessBuildPlanProposal(value, target.hostIncarnationId,
    { allowLocalFileSave, allowProviderFileSave, allowLocalDatasetPreparation, allowDatasetResultSave, allowContextPackGeneration, allowContextRagGeneration,
      allowContextResultSave, allowContextQuery, allowModelDownload, allowModelReferenceSave, allowModelTraining, allowModelTrainingSave, allowAssetPlanChanges, allowAssetDraftChanges, allowAssetDraftTransitions, allowSystemDesignChanges, allowSystemBuilds, allowSystemTests, allowSystemReleases, allowSystemOperations, allowModelImageGeneration, allowModelImageImport, allowWorkspaceActions });
  if (proposal.ok && proposal.scope.workspaceId === target.scope.workspaceId &&
      sha256(JSON.stringify(proposal.preview)) === target.fingerprint) return proposal;
}

async function readReview(store: Pick<StructuredDocumentStore, "readDocument">, target: HeadlessPlanReviewTarget, key: string) {
  const document = await store.readDocument(REVIEWS, key);
  if (!document) return;
  const {raw, encoded, version, proposal, state} = decodeStoredAssetReview(document.value);
  const parsed = decodeProposal(proposal, target, true, true, true, true, true, true, true, true,
    version === 3 || version === 4 || version === 5, true, version === 4 || version === 5, version === 5, true, true, true, true, true, true, true, true, true, true, true);
  if (!parsed) throw new Error("Stored plan review is unavailable.");
  const workspaceAction = parsed.requests.some(request => request.operation === "workspaces.apply-action");
  if (workspaceAction && (!encoded || version !== 1)) throw new Error("Stored Workspace review encoding is unavailable.");
  if (encoded && !workspaceAction && !parsed.requests.some(request => request.operation === "models.import-images" || request.operation === "models.generate-image" || request.operation === "assets.change-draft" || request.operation === "systems.apply-edits" || request.operation === "systems.request-build" || request.operation === "systems.test-build" || request.operation === "systems.approve-release" || request.operation === "systems.invoke-lifecycle"))
    throw new Error("Stored Asset review encoding is unavailable.");
  const normalizedState = readState(state, document.revision, parsed.requests.length);
  const hasRag = parsed.requests.some(request => request.operation === "context.generate-rag");
  const hasDownloads = parsed.requests.some(request => request.operation === "models.download");
  const hasTraining = parsed.requests.some(request => request.operation === "models.train");
  const hasTrainingSave = parsed.requests.some(request => request.operation === "models.save-training");
  const contextModels = version === 2 || (version === 3 || version === 4 || version === 5) && hasRag ? readContextModels(raw.contextModels, parsed.requests) : undefined;
  const modelDownloads = version === 3 || (version === 4 || version === 5) && hasDownloads ? readModelDownloadReviewBindings(raw.modelDownloads, parsed.requests) : undefined;
  const modelTrainings = (version === 4 || version === 5) && hasTraining ? readModelTrainingReviewBindings(raw.modelTrainings, parsed.requests) : undefined;
  if ((version === 1 && ("contextModels" in raw || hasRag)) ||
      (version !== 3 && version !== 4 && version !== 5 && "modelDownloads" in raw) ||
      (version !== 4 && version !== 5 && "modelTrainings" in raw) ||
      (version === 2 && !contextModels) ||
      (version === 3 && (!modelDownloads || (hasRag ? !contextModels : "contextModels" in raw))) ||
      (version === 4 && (!modelTrainings || (hasDownloads ? !modelDownloads : "modelDownloads" in raw) ||
        (hasRag ? !contextModels : "contextModels" in raw))) ||
      (version === 5 && (!hasTrainingSave || (hasTraining ? !modelTrainings : "modelTrainings" in raw) ||
        (hasDownloads ? !modelDownloads : "modelDownloads" in raw) || (hasRag ? !contextModels : "contextModels" in raw))) ||
      (version !== 1 && version !== 2 && version !== 3 && version !== 4 && version !== 5)) throw new Error("Stored plan review is unavailable.");
  const record: RecordValue = version === 5 ? {version: 5, proposal, state: normalizedState,
    ...(modelTrainings ? {modelTrainings} : {}), ...(modelDownloads ? {modelDownloads} : {}), ...(contextModels ? {contextModels} : {})}
    : version === 4 && modelTrainings ? {version: 4, proposal, state: normalizedState, modelTrainings,
    ...(modelDownloads ? {modelDownloads} : {}), ...(contextModels ? {contextModels} : {})} : version === 3 && modelDownloads ? {version: 3, proposal, state: normalizedState, modelDownloads,
    ...(contextModels ? {contextModels} : {})} : version === 2 && contextModels ? {version: 2, proposal, state: normalizedState, contextModels}
      : {version: 1, proposal, state: normalizedState};
  return { proposal, preview: parsed.preview, requests: parsed.requests,
    state: normalizedState, record, persistedRecord: encoded ? encodeAssetReview(record) : record };
}

/** Private metadata for an already authorized original approval owner. This is
 * not an execution grant and must be reproduced before a fresh decision. */
export async function readStructuredHeadlessSystemOperationReview(partition: StructuredDocumentStore, target: HeadlessPlanReviewTarget) {
  if (!validTarget(target) || partition.organizationId !== target.scope.organizationId) return;
  const review = await readReview(partition, target, planKey(target));
  return review?.requests.length === 1 && review.requests[0]?.operation === "systems.invoke-lifecycle" ? review.requests : undefined;
}

/** Private classification for the original Workspace review owners. */
export async function hasStructuredHeadlessWorkspaceActionReview(partition: StructuredDocumentStore, target: HeadlessPlanReviewTarget) {
  if (!validTarget(target) || partition.organizationId !== target.scope.organizationId) return false;
  const review = await readReview(partition, target, planKey(target));
  return review?.requests.length === 1 && review.requests[0]?.operation === "workspaces.apply-action";
}

/** Capture only a complete private stored-source configuration. This projection
 * never invokes its validator; the original review/decision transaction must
 * still validate sources and authorize the returned permission requirements. */
function captureStoredImagePermissionSource(value: unknown): (() => boolean) | undefined {
  try {
    if (!value || typeof value !== "object" || types.isProxy(value)) return;
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return;
    const keys = ["allowNew", "allowStored", "validate"], original = readStrictPassiveRecord(value, keys);
    if (original.allowStored !== true || typeof original.validate !== "function" || types.isProxy(original.validate)) return;
    return () => {
      try {
        if (types.isProxy(value) || Object.getPrototypeOf(value) !== prototype) return false;
        const current = readStrictPassiveRecord(value, keys);
        return Object.keys(current).length === Object.keys(original).length &&
          Object.keys(original).every(key => current[key] === original[key]);
      } catch {return false;}
    };
  } catch {return;}
}

/** Finite permission facts only; the caller must authorize this exact owner/target first.
 * Complete private image sources are distinct opt-ins. Existing public callers
 * supply neither and remain denied; these facts are never an approval grant. */
export async function readStructuredHeadlessPlanModelPermission(partition: StructuredDocumentStore, target: HeadlessPlanReviewTarget, allowAssetDraftChanges = false, allowAssetDraftTransitions = false, allowSystemDesignChanges = false, allowSystemBuilds = false, allowSystemTests = false, allowSystemReleases = false, allowSystemOperations = false,
  images?: ImageGenerationReviewOptions, imports?: ImageImportReviewOptions) {
  if (!validTarget(target) || partition.organizationId !== target.scope.organizationId) return;
  const imageSourceCurrent = captureStoredImagePermissionSource(images), importSourceCurrent = captureStoredImagePermissionSource(imports);
  const review = await readReview(partition, target, planKey(target));
  if (review?.requests.some(request => request.operation === "workspaces.apply-action")) return;
  const generatesImages = review?.requests.some(request => request.operation === "models.generate-image") === true,
    importsImages = review?.requests.some(request => request.operation === "models.import-images") === true;
  if (generatesImages && imageSourceCurrent?.() !== true || importsImages && importSourceCurrent?.() !== true) return;
  // Existing app owners have no System-test execution permission owner.
  if (review?.requests.some(request => request.operation === "systems.approve-release") && allowSystemReleases !== true) return;
  if (review?.requests.some(request => request.operation === "systems.invoke-lifecycle") && allowSystemOperations !== true) return;
  if (review?.requests.some(request => request.operation === "systems.test-build") && allowSystemTests !== true) return;
  if (review?.requests.some(request => request.operation === "systems.request-build") && allowSystemBuilds !== true) return;
  if (review?.requests.some(request => request.operation === "systems.apply-edits") && allowSystemDesignChanges !== true) return;
  if (review?.requests.some(request => request.operation === "assets.change-draft") && allowAssetDraftChanges !== true) return;
  if (review?.requests.some(request => request.operation === "assets.transition-draft") && allowAssetDraftTransitions !== true) return;
  // Existing public approval compositions have no training permission owner.
  // A stored private preview cannot silently activate that missing policy.
  if (review?.requests.some(request => request.operation === "models.train" || request.operation === "models.save-training")) return;
  return review ? {requiresModelRead: generatesImages || review.requests.some(request => request.operation === "context.generate-rag" || request.operation === "context.query" ||
      (request.operation === "systems.apply-edits" || request.operation === "systems.request-build" || request.operation === "systems.approve-release") && request.input.requiredScopes.includes("model:read") ||
      request.operation === "systems.invoke-lifecycle" && [...request.input.resources, ...(request.input.relatedRelease?.resources ?? [])].some(resource => resource.kind === "model-record")),
    requiresArtifactWrite: importsImages || review.requests.some(request => request.operation === "context.save-result" || request.operation === "systems.request-build" || request.operation === "systems.test-build" || request.operation === "systems.approve-release"),
    ...(generatesImages ? {requiresImageGeneration: true as const} : {}),
    ...(importsImages ? {requiresImageImport: true as const, requiresArtifactRead: true as const} : {}),
    // Image-only ModelRead must not borrow Context's broader scopes; an actual
    // mixed Context request must still retain those original requirements.
    ...(generatesImages && review.requests.some(request => request.operation === "context.generate-rag" || request.operation === "context.query")
      ? {requiresContextModelRead: true as const} : {}),
    ...(review.requests.some(request => request.operation === "systems.approve-release") ? {requiresSystemRelease: true as const, requiresArtifactRead: true as const} : {}),
    ...(review.requests.some(request => request.operation === "systems.test-build") ? {requiresSystemTest: true as const, requiresArtifactRead: true as const} : {}),
    ...(review.requests.some(request => request.operation === "systems.invoke-lifecycle") ? {requiresSystemOperation: true as const, requiresArtifactRead: true as const} : {}),
    ...(review.requests.some(request => request.operation === "systems.request-build") ? {requiresSystemBuild: true as const} : {}),
    // Preserve the old context permission projection. A design's Model metadata
    // read must not silently acquire the context reader's ArtifactRead requirement.
    ...(review.requests.some(request => request.operation === "systems.apply-edits" && request.input.requiredScopes.includes("model:read")) ? {
      requiresSystemDesignModelRead: true as const,
      ...(review.requests.some(request => request.operation === "context.generate-rag" || request.operation === "context.query") ? {requiresContextModelRead: true as const} : {}),
    } : {}),
    ...(review.requests.some(request => (request.operation === "systems.apply-edits" || request.operation === "systems.request-build") && request.input.requiredScopes.includes("artifact:read")) ? {requiresArtifactRead: true as const} : {}),
    ...(review.requests.some(request => request.operation === "models.download" || request.operation === "models.save-download") ? {requiresModelWrite: true as const} : {})} : undefined;
}

/** Private owning-transaction metadata only. The host must supply current exact
 * original-target authority. This is neither a public read nor execution proof. */
export async function readStructuredHeadlessTrainingPlanReview(partition: StructuredDocumentStore,
  rawTarget: HeadlessPlanReviewTarget, stillAllowed: () => Promise<boolean>) {
  try {
    if (types.isProxy(rawTarget) || typeof stillAllowed !== "function" || types.isProxy(stillAllowed)) return;
    const outer = readStrictPassiveRecord(rawTarget, ["hostIncarnationId", "fingerprint", "scope"]);
    if (Object.keys(outer).length !== 3 || types.isProxy(outer.scope)) return;
    const scope = readStrictPassiveRecord(outer.scope, ["organizationId", "workspaceId", "principalId", "registeredClientId"]);
    if (Object.keys(scope).length !== 4) return;
    const target = copyBoundedPassiveData(rawTarget) as HeadlessPlanReviewTarget;
    if (!validTarget(target) || partition.organizationId !== target.scope.organizationId || await stillAllowed() !== true) return;
    const review = await readReview(partition, target, planKey(target));
    if (!review) return;
    const bindings = review.record.version === 4 || review.record.version === 5 ? review.record.modelTrainings : undefined;
    if (!bindings || await stillAllowed() !== true) return;
    return structuredClone({requests: review.requests, bindings, state: review.state});
  } catch {return;}
}

/** Separate private training policy. Legacy/default Model permission reads above
 * still refuse training. Never expose bindings through a permission summary. */
export async function readStructuredHeadlessTrainingPlanPermission(partition: StructuredDocumentStore,
  target: HeadlessPlanReviewTarget, stillAllowed: () => Promise<boolean>) {
  const review = await readStructuredHeadlessTrainingPlanReview(partition, target, stillAllowed);
  if (!review) return;
  return {requiresModelRead: review.requests.some(request => request.operation === "context.generate-rag" || request.operation === "context.query"),
    requiresArtifactWrite: review.requests.some(request => request.operation === "context.save-result"),
    requiresModelWrite: true as const, requiresTrainingInputs: true as const,
    requiresModelSourceRead: review.requests.some(request => request.operation === "models.download" || request.operation === "models.save-download")};
}

/** Private metadata for the configured trained-Save review owner only. No files,
 * runtime, permission grant or public transport response is supplied here. */
export async function readStructuredHeadlessTrainingSavePlanReview(partition: StructuredDocumentStore,
  rawTarget: HeadlessPlanReviewTarget, stillAllowed: () => Promise<boolean>) {
  try {
    if (types.isProxy(rawTarget) || typeof stillAllowed !== "function" || types.isProxy(stillAllowed)) return;
    const outer = readStrictPassiveRecord(rawTarget, ["hostIncarnationId", "fingerprint", "scope"]);
    if (Object.keys(outer).length !== 3 || types.isProxy(outer.scope)) return;
    const scope = readStrictPassiveRecord(outer.scope, ["organizationId", "workspaceId", "principalId", "registeredClientId"]);
    if (Object.keys(scope).length !== 4) return;
    const target = copyBoundedPassiveData(rawTarget) as HeadlessPlanReviewTarget;
    if (!validTarget(target) || partition.organizationId !== target.scope.organizationId || await stillAllowed() !== true) return;
    const review = await readReview(partition, target, planKey(target));
    if (!review || review.record.version !== 5 || await stillAllowed() !== true) return;
    return structuredClone({requests: review.requests, state: review.state});
  } catch {return;}
}
export async function readStructuredHeadlessTrainingSavePlanPermission(partition: StructuredDocumentStore,
  target: HeadlessPlanReviewTarget, stillAllowed: () => Promise<boolean>) {
  const review = await readStructuredHeadlessTrainingSavePlanReview(partition, target, stillAllowed); if (!review) return;
  return {requiresModelRead: true as const, requiresModelWrite: true as const, requiresTrainedResultRead: true as const,
    requiresArtifactWrite: review.requests.some(r => r.operation === "context.save-result" || r.operation === "data.save-local-source" ||
      r.operation === "data.save-provider-source" || r.operation === "data.save-prepared-dataset"),
    requiresTrainingInputs: review.requests.some(r => r.operation === "models.train"),
    requiresModelSourceRead: review.requests.some(r => r.operation === "models.download" || r.operation === "models.save-download")};
}

/** Historic definition, never historic permission. The caller must first prove
 * an indexed saved-result/accepted-task chain and current resource authority. */
export async function readStructuredRecordedContextGeneration(partition: StructuredDocumentStore,
  target: HeadlessPlanReviewTarget, step: number, expectedInputDigest: string) {
  if (!validTarget(target) || partition.organizationId !== target.scope.organizationId ||
      !Number.isSafeInteger(step) || step < 1 || step > HEADLESS_MAX_BUILD_PLAN_STEPS ||
      !/^[a-f0-9]{64}$/.test(expectedInputDigest)) return;
  const review = await readReview(partition, target, planKey(target));
  const request = review?.requests[step - 1];
  if (!request || (request.operation !== "context.generate-pack" && request.operation !== "context.generate-rag") ||
      sha256(serializeHeadlessMutationInput(request)) !== expectedInputDigest) return;
  const model = review!.record.version !== 1 ? review!.record.contextModels?.find(binding => binding.step === step)?.model : undefined;
  if (request.operation === "context.generate-rag" && !model) return;
  return {request: structuredClone(request) as HeadlessContextGenerationPlanRequest,
    ...(model ? {embeddingModel: structuredClone(model)} : {})};
}

/** An accepted query identity supplies lineage, never renewed permission. No question text is stored. */
export async function readStructuredRecordedContextQuery(partition: StructuredDocumentStore,
  target: HeadlessPlanReviewTarget, step: number, expectedInputDigest: string) {
  if (!validTarget(target) || partition.organizationId !== target.scope.organizationId ||
      !Number.isSafeInteger(step) || step < 1 || step > HEADLESS_MAX_BUILD_PLAN_STEPS ||
      !/^[a-f0-9]{64}$/.test(expectedInputDigest)) return;
  const review = await readReview(partition, target, planKey(target));
  const request = review?.requests[step - 1];
  return request?.operation === "context.query" && sha256(serializeHeadlessMutationInput(request)) === expectedInputDigest
    ? structuredClone(request) as HeadlessContextQueryPlanRequest : undefined;
}

/** Historical build input only. Callers must independently prove accepted
 * causal/business ownership and current authority. This never grants execution. */
export async function readStructuredRecordedSystemBuild(partition: StructuredDocumentStore,
  target: HeadlessPlanReviewTarget, expectedRevision: number, step: number) {
  if (!validTarget(target) || partition.organizationId !== target.scope.organizationId ||
      !Number.isSafeInteger(expectedRevision) || expectedRevision < 1 ||
      !Number.isSafeInteger(step) || step < 1 || step > HEADLESS_MAX_BUILD_PLAN_STEPS) return;
  const review = await readReview(partition, target, planKey(target));
  if (!review || expectedRevision > review.state.revision) return;
  const request = review.requests[step - 1];
  return request?.operation === "systems.request-build" ? structuredClone(request) : undefined;
}

/** Used by the execution adapter after current authorization in the same transaction. */
export async function readStructuredApprovedPlan(
  partition: Pick<StructuredDocumentStore, "organizationId" | "readDocument">, target: HeadlessPlanReviewTarget, expectedRevision: number, step: number,
) {
  if (!validTarget(target) || partition.organizationId !== target.scope.organizationId ||
      !nonnegativeInteger(expectedRevision) || expectedRevision < 1 ||
      !nonnegativeInteger(step) || step < 1 || step > HEADLESS_MAX_BUILD_PLAN_STEPS) return;
  const review = await readReview(partition, target, planKey(target));
  if (!review) return;
  const { state } = review;
  if (state.revision !== expectedRevision || !state.lastChannel || step > state.approvedSteps ||
      (state.status !== "approved" && !(state.status === "pending" && state.mode === "each-change"))) return;
  return { expiresAt: state.expiresAt, requests: review.requests,
    contextModels: review.record.version !== 1 ? review.record.contextModels ?? [] : [],
    modelDownloads: review.record.version === 3 || review.record.version === 4 || review.record.version === 5 ? review.record.modelDownloads ?? [] : [],
    ...(review.record.version === 4 || review.record.version === 5 && review.record.modelTrainings ? {modelTrainings: review.record.modelTrainings} : {}) };
}

/** Serializes a real new write against approval changes, without changing its public decision revision. */
export async function fenceStructuredApprovedPlan(
  partition: StructuredDocumentStore, target: HeadlessPlanReviewTarget, expectedRevision: number,
) {
  if (!validTarget(target) || partition.organizationId !== target.scope.organizationId ||
      !nonnegativeInteger(expectedRevision) || expectedRevision < 1) return false;
  return writeExecutionFence(partition, planKey(target), expectedRevision, expectedRevision);
}

async function writeExecutionFence(
  partition: StructuredDocumentStore, key: string, priorApprovalRevision: number, approvalRevision: number,
) {
  const fence = await partition.readDocument(EXECUTION_FENCE, key);
  if (fence && readStrictPassiveRecord(fence.value, ["approvalRevision"]).approvalRevision !== priorApprovalRevision)
    return false;
  await partition.writeDocument(EXECUTION_FENCE, key, { approvalRevision }, { expectedRevision: fence?.revision ?? 0 });
  return true;
}

function readState(value: unknown, expectedRevision: number, expectedSteps: number): HeadlessPlanReviewState {
  const { revision, stepCount, expiresAt, status, mode, approvedSteps, lastChannel } =
    readStrictPassiveRecord(value, ["revision", "stepCount", "expiresAt", "status", "mode", "approvedSteps", "lastChannel"]);
  if (!nonnegativeInteger(revision) || revision < 1 || revision !== expectedRevision ||
      !nonnegativeInteger(stepCount) || stepCount < 1 || stepCount > HEADLESS_MAX_BUILD_PLAN_STEPS || stepCount !== expectedSteps ||
      !nonnegativeInteger(expiresAt) || expiresAt < REVIEW_MS || !nonnegativeInteger(approvedSteps) || approvedSteps > stepCount ||
      (mode !== undefined && mode !== "whole-plan" && mode !== "each-change") ||
      (mode === undefined && approvedSteps !== 0) ||
      (status === "approved" && (approvedSteps !== stepCount || mode === undefined)) ||
      (status === "pending" && (approvedSteps === stepCount || mode === "whole-plan")) ||
      (mode === "whole-plan" && (approvedSteps !== stepCount || (status !== "approved" && status !== "revoked"))) ||
      (lastChannel !== undefined && lastChannel !== "app-popup" && lastChannel !== "authenticated-chat") ||
      (status !== "pending" && status !== "approved" && status !== "denied" && status !== "cancelled" && status !== "revoked"))
    throw new Error("Stored plan review state is unavailable.");
  return { revision, stepCount, expiresAt, status, approvedSteps,
    ...(mode === undefined ? {} : { mode }), ...(lastChannel === undefined ? {} : { lastChannel }) };
}

function snapshot(review: { state: HeadlessPlanReviewState; preview: Proposal["preview"] }) {
  return { ok: true, snapshot: { state: review.state, preview: review.preview } } as const;
}

function nonnegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export async function listStructuredHeadlessPlanReviews(
  documents: StructuredDocumentStore,
  input: { readonly target: HeadlessPlanReviewListTarget; readonly isCurrent: () => boolean },
  policy: (owner: StructuredDocumentStore, target: HeadlessPlanReviewListTarget) => Promise<boolean>,
  now: () => number = Date.now,
): Promise<HeadlessPlanReviewListResult> {
  const { hostIncarnationId, scope: { organizationId, workspaceId, principalId } } = input.target;
  const target = { hostIncarnationId, scope: { organizationId, workspaceId, principalId } };
  if (documents.organizationId !== undefined || !documents.runInOwnedTransaction) return unconfirmed;
  if (!validListTarget(target) || !input.isCurrent()) return denied;
  const fence = () => {
    if (!input.isCurrent()) throw new ReviewWriteRetired();
  };
  try {
    const list = await documents.runInOwnedTransaction(async owner => {
      fence();
      if (!await policy(owner, target)) return undefined;
      fence();
      return readApprovalList(owner.forOrganization(organizationId), target);
    }, fence);
    if (!list || !input.isCurrent()) return denied;
    const observedAt = now();
    return nonnegativeInteger(observedAt)
      ? { ok: true, requests: list.requests.filter(request => request.expiresAt > observedAt) }
      : unconfirmed;
  } catch (error) {
    return error instanceof ReviewWriteRetired || !input.isCurrent() ? denied : unconfirmed;
  }
}

async function readApprovalList(store: StructuredDocumentStore, { hostIncarnationId, scope }: HeadlessPlanReviewListTarget) {
  const key = sha256(JSON.stringify([scope.organizationId, scope.workspaceId, scope.principalId, hostIncarnationId]));
  const document = await store.readDocument(APPROVAL_LIST, key);
  if (!document) return { key, revision: 0, requests: [] as readonly HeadlessPlanReviewListEntry[] };
  const { requests: stored } = readStrictPassiveRecord(document.value, ["requests"]);
  if (!Array.isArray(stored) || stored.length > MAX_ACTIVE_PLAN_REVIEWS) throw new Error("The approval list is unavailable.");
  const requests = stored.map(value => {
    const { registeredClientId, fingerprint, expiresAt } = readStrictPassiveRecord(value,
      ["registeredClientId", "fingerprint", "expiresAt"]);
    if (!isDesktopHeadlessClientId(registeredClientId) || !validFingerprint(fingerprint) ||
        !nonnegativeInteger(expiresAt) || expiresAt < REVIEW_MS) throw new Error("The plan reference is invalid.");
    return { registeredClientId, fingerprint, expiresAt };
  });
  if (new Set(requests.map(entry => JSON.stringify([entry.registeredClientId, entry.fingerprint]))).size !== requests.length)
    throw new Error("The approval list has duplicate references.");
  return { key, revision: document.revision, requests } as const;
}

function validListTarget({ hostIncarnationId, scope }: HeadlessPlanReviewListTarget) {
  const { organizationId, workspaceId, principalId } = scope;
  return isHeadlessHostIncarnationId(hostIncarnationId) && isOrganizationId(organizationId) &&
    isWorkspaceId(workspaceId) && typeof principalId === "string" && principalId.length > 0 &&
    principalId.length <= 160 && principalId === principalId.trim() &&
    !/[\u0000-\u001f\u007f]/.test(principalId) && !hasKnownPassiveCredential(principalId);
}

function validFingerprint(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}
