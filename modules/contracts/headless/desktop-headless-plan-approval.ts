import { copyBoundedPassiveData, readStrictPassiveRecord } from "../shared";
import { isWorkspaceId, type WorkspaceId } from "../workspace";
import { isDesktopHeadlessClientId, isDesktopHeadlessFingerprint } from "./desktop-headless-pairing";
import { HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId } from "./headless-read-request";
import {readHeadlessModelDownloadPlanRequest, readHeadlessModelReferenceSavePlanRequest} from "./headless-model-download-plan";
import {readHeadlessModelTrainingPlanRequest, readHeadlessModelTrainingSavePlanRequest} from "./headless-model-training-plan";
import {readHeadlessModelImageApprovalRequest} from "./headless-model-image-plan";
import {projectHeadlessModelImageBuildPlanStep} from "./headless-model-image-build-plan";
import {readHeadlessModelImageImportPlanRequest, projectHeadlessModelImageImportPlanStep} from "./headless-model-image-import-plan";
import { readHeadlessPlanReviewAgentResult, readHeadlessPlanReviewDecisionChoice,
  type HeadlessPlanReviewAgentResult, type HeadlessPlanReviewDecisionChoice } from "./headless-plan-review-wire";
import { HEADLESS_MAX_BUILD_PLAN_STEPS, parseHeadlessBuildPlanProposal, type HeadlessBuildPlanCapabilities } from "./headless-system-management";
import {HEADLESS_CONTEXT_QUERY_MAX_CHARACTERS} from "./headless-context-query-preview";
import {CONTEXT_GENERATION_LIMITS} from "../context-management";
import {HEADLESS_DATASET_MAX_SOURCE_BYTES, HEADLESS_DATASET_MAX_TOTAL_BYTES, HEADLESS_DATASET_MAX_ROWS_PER_SOURCE} from "./headless-dataset-preparation";
import {HEADLESS_CONTEXT_MAX_SOURCE_BYTES, HEADLESS_CONTEXT_MAX_SOURCES} from "./headless-context-preview";
import {HEADLESS_SYSTEM_TEST_PROFILE} from "./headless-system-test";
import {readHeadlessSystemOperationApprovalStep} from "./headless-system-operation";
import {readHeadlessSystemReleasePlanRequest} from "./headless-system-release-plan";

export const DESKTOP_HEADLESS_PLAN_APPROVAL_CHANNELS = Object.freeze({
  list: "desktop.headless.plan-approvals.list",
  open: "desktop.headless.plan-approvals.open",
  dismiss: "desktop.headless.plan-approvals.dismiss",
  decide: "desktop.headless.plan-approvals.decide",
});
export const DESKTOP_HEADLESS_PLAN_CHAT_CHANNELS = Object.freeze({
  open: "desktop.headless.plan-chat.open",
  dismiss: "desktop.headless.plan-chat.dismiss",
  decide: "desktop.headless.plan-chat.decide",
});

export interface DesktopPlanApprovalSelection {
  readonly workspaceId: WorkspaceId;
  readonly registeredClientId: string;
  readonly fingerprint: string;
}

export interface DesktopPlanApprovalDecision {
  readonly selection: DesktopPlanApprovalSelection;
  readonly viewId: string;
  readonly expectedRevision: number;
  readonly decision: HeadlessPlanReviewDecisionChoice;
}

export interface DesktopPlanApprovalListEntry extends DesktopPlanApprovalSelection {
  readonly expiresAt: number;
}

type PlanPreview = Extract<ReturnType<typeof parseHeadlessBuildPlanProposal>, { ok: true }>["preview"];
type PlanState = Extract<HeadlessPlanReviewAgentResult, { ok: true }>["value"];
export interface DesktopPlanApprovalView {
  readonly selection: DesktopPlanApprovalSelection;
  readonly viewId: string;
  readonly preview: PlanPreview;
  readonly state: PlanState;
}

export function sameDesktopPlanApproval(left: DesktopPlanApprovalSelection, right: DesktopPlanApprovalSelection) {
  return left.workspaceId === right.workspaceId && left.registeredClientId === right.registeredClientId &&
    left.fingerprint === right.fingerprint;
}

export function readDesktopPlanApprovalSelection(value: unknown): DesktopPlanApprovalSelection | undefined {
  try {
    const { workspaceId, registeredClientId, fingerprint } =
      readStrictPassiveRecord(value, ["workspaceId", "registeredClientId", "fingerprint"]);
    if (isWorkspaceId(workspaceId) && isDesktopHeadlessClientId(registeredClientId) && isDesktopHeadlessFingerprint(fingerprint))
      return { workspaceId, registeredClientId, fingerprint };
  } catch { return undefined; }
}

export function readDesktopPlanApprovalDecision(value: unknown): DesktopPlanApprovalDecision | undefined {
  try {
    const { selection: target, viewId, expectedRevision, decision } =
      readStrictPassiveRecord(copyBoundedPassiveData(value), ["selection", "viewId", "expectedRevision", "decision"]);
    const selection = readDesktopPlanApprovalSelection(target);
    if (!selection || !isDesktopHeadlessClientId(viewId) || !positiveInteger(expectedRevision)) return;
    const choice = readHeadlessPlanReviewDecisionChoice(decision);
    if (choice) return { selection, viewId, expectedRevision, decision: choice };
  } catch { return undefined; }
}

export function readDesktopPlanApprovalList(value: unknown, workspaceId: WorkspaceId):
  readonly DesktopPlanApprovalListEntry[] | undefined {
  try {
    const entries = copyBoundedPassiveData(value);
    if (!Array.isArray(entries) || entries.length > 32) return;
    const list = entries.map(row => {
      const { expiresAt, ...rawSelection } = readStrictPassiveRecord(row,
        ["workspaceId", "registeredClientId", "fingerprint", "expiresAt"]);
      const selection = readDesktopPlanApprovalSelection(rawSelection);
      if (!selection || selection.workspaceId !== workspaceId || !positiveInteger(expiresAt))
        throw new Error("Invalid approval reference.");
      return { ...selection, expiresAt };
    });
    if (new Set(list.map(entry => JSON.stringify([entry.registeredClientId, entry.fingerprint]))).size === list.length)
      return list;
  } catch { return undefined; }
}

export function readDesktopPlanApprovalView(value: unknown, selection: DesktopPlanApprovalSelection,
  options: HeadlessBuildPlanCapabilities = { allowLocalFileSave: true, allowProviderFileSave: true, allowLocalDatasetPreparation: true,
    allowDatasetResultSave: true, allowContextPackGeneration: true, allowContextRagGeneration: true, allowContextResultSave: true,
    allowContextQuery: true }): DesktopPlanApprovalView | undefined {
  try {
    const raw = readStrictPassiveRecord(copyBoundedPassiveData(value), ["selection", "viewId", "preview", "state"]);
    const actual = readDesktopPlanApprovalSelection(raw.selection);
    if (!actual || !sameDesktopPlanApproval(actual, selection) || !isDesktopHeadlessClientId(raw.viewId)) return;
    const { version, hostIncarnationId, workspaceId, approval, steps } = readStrictPassiveRecord(raw.preview,
      ["version", "hostIncarnationId", "workspaceId", "approval", "steps"]);
    if (workspaceId !== selection.workspaceId || approval !== "required" ||
        !isHeadlessHostIncarnationId(hostIncarnationId) || !Array.isArray(steps) ||
        steps.length < 1 || steps.length > HEADLESS_MAX_BUILD_PLAN_STEPS) return;
    const decoded = parseHeadlessBuildPlanProposal({ hostIncarnationId, workspaceId, steps: steps.map(step => {
      if (step && typeof step === "object" && !Array.isArray(step) &&
          Object.getOwnPropertyDescriptor(step, "operation")?.value === "workspaces.apply-action") {
        const action = readStrictPassiveRecord(step, ["operation", "input", "effect", "requiredScopes"]);
        const input = readStrictPassiveRecord(action.input,
          ["idempotencyKey", "kind", "displayName", "includeSystemFoundationAssets", "targetWorkspaceId", "foundation"]);
        if (action.effect !== "saved-workspace-action" || JSON.stringify(action.requiredScopes) !== JSON.stringify(["workspace:read", "workspace:write"]))
          throw new Error("Invalid Workspace action approval.");
        return {operation: action.operation, ...input};
      }
      if (step && typeof step === "object" && !Array.isArray(step) && Object.getOwnPropertyDescriptor(step, "operation")?.value === "models.import-images") {
        const imported = readStrictPassiveRecord(step, ["operation", "input", "effect", "externalProviderCalls", "modelCalls", "loadsModel",
          "writesImageAssets", "createsNewImages", "keepsGeneratedFiles", "importApprovalRequired", "originalBytes", "taskLineage", "nativeCustody"]);
        const input = readStrictPassiveRecord(imported.input, ["idempotencyKey", "name", "taskId", "reviewDigest", "images"]);
        const original = readHeadlessModelImageImportPlanRequest({version: HEADLESS_CONTRACT_VERSION, operation: imported.operation,
          input: {...input, hostIncarnationId, workspaceId}}, hostIncarnationId);
        if (!original.ok) throw new Error("Invalid image import approval.");
        const expected = projectHeadlessModelImageImportPlanStep(original.request), {input: _data, ...effects} = expected;
        if (Object.keys(imported).length !== Object.keys(expected).length || Object.entries(effects).some(([key, value]) => imported[key] !== value))
          throw new Error("Invalid image import approval effects.");
        const {hostIncarnationId: _host, workspaceId: _workspace, ...fields} = original.request.input;
        return {operation: original.request.operation, ...fields};
      }
      if (step && typeof step === "object" && !Array.isArray(step) && Object.getOwnPropertyDescriptor(step, "operation")?.value === "models.generate-image") {
        const image = readStrictPassiveRecord(step, ["operation", "input", "effect", "externalProviderCalls", "modelCalls", "loadsModel",
          "writesImageAssets", "explicitImportRequired", "generationApprovalRequired", "checkpointBytes", "supplierTrust", "runtimeReadiness", "resourceAdmission"]);
        const input = readStrictPassiveRecord(image.input, ["idempotencyKey", "name", "model", "checkpointReference", "promptDigest", "negativePromptDigest", "settings"]);
        const original = readHeadlessModelImageApprovalRequest({version: HEADLESS_CONTRACT_VERSION, operation: image.operation,
          input: {...input, hostIncarnationId, workspaceId}}, hostIncarnationId);
        if (!original.ok) throw new Error("Invalid image approval.");
        const expected = projectHeadlessModelImageBuildPlanStep(original.request);
        const {input: _privateInput, ...expectedEffects} = expected;
        if (Object.keys(image).length !== Object.keys(expected).length ||
            Object.entries(expectedEffects).some(([key, value]) => image[key] !== value)) throw new Error("Invalid image approval effects.");
        const {hostIncarnationId: _host, workspaceId: _workspace, ...fields} = original.request.input;
        return {operation: original.request.operation, ...fields};
      }
      if (step && typeof step === "object" && !Array.isArray(step) && Object.getOwnPropertyDescriptor(step, "operation")?.value === "systems.invoke-lifecycle") {
        const operation = readHeadlessSystemOperationApprovalStep(step, hostIncarnationId, selection.workspaceId);
        if (!operation.ok) throw new Error("Invalid System operation approval.");
        const {hostIncarnationId: _host, workspaceId: _workspace, ...input} = operation.request.input;
        return {operation: operation.request.operation, ...input};
      }
      if (step && typeof step === "object" && !Array.isArray(step) && Object.getOwnPropertyDescriptor(step, "operation")?.value === "systems.approve-release") {
        const release = readStrictPassiveRecord(step, ["operation", "input", "effect", "externalProviderCalls", "modelCalls", "requiredScopes", "artifactIntegrity", "executionReadiness"]);
        const input = readStrictPassiveRecord(release.input, ["idempotencyKey", "systemId", "revisionId", "buildId", "buildRevision", "lockDigest", "testTaskId",
          "releaseId", "releaseDigest", "artifactSetDigest", "preparationDigest", "resources", "destination", "compatibility", "requiredScopes", "summary", "recordedTest"]);
        const original = readHeadlessSystemReleasePlanRequest({version: HEADLESS_CONTRACT_VERSION, operation: release.operation,
          input: {...input, hostIncarnationId, workspaceId}}, hostIncarnationId);
        if (!original.ok || release.effect !== "workspace-system-release" || release.externalProviderCalls !== 0 || release.modelCalls !== 0 ||
            release.artifactIntegrity !== "not-checked" || release.executionReadiness !== "not-checked" ||
            JSON.stringify(release.requiredScopes) !== JSON.stringify(original.request.input.requiredScopes)) throw new Error("Invalid System release approval.");
        return {operation: release.operation, ...input};
      }
      if (step && typeof step === "object" && !Array.isArray(step) && Object.getOwnPropertyDescriptor(step, "operation")?.value === "systems.test-build") {
        const test = readStrictPassiveRecord(step, ["operation", "input", "effect", "externalProviderCalls", "modelCalls", "requiredScopes", "profile", "executionReadiness"]);
        const input = readStrictPassiveRecord(test.input, ["idempotencyKey", "systemId", "revisionId", "buildId", "lockDigest", "manifestDigest", "entityType", "profileId"]);
        if (test.effect !== "bounded-system-test" || test.externalProviderCalls !== 0 || test.modelCalls !== 0 || test.executionReadiness !== "not-checked" ||
            JSON.stringify(test.requiredScopes) !== JSON.stringify(HEADLESS_SYSTEM_TEST_PROFILE.requiredScopes) ||
            JSON.stringify(test.profile) !== JSON.stringify(HEADLESS_SYSTEM_TEST_PROFILE)) throw new Error("Invalid System test approval.");
        return {operation: test.operation, ...input};
      }
      if (step && typeof step === "object" && !Array.isArray(step) && Object.getOwnPropertyDescriptor(step, "operation")?.value === "systems.request-build") {
        const build = readStrictPassiveRecord(step, ["operation", "input", "effect", "externalProviderCalls", "modelCalls", "requiredScopes", "executionReadiness"]);
        const input = readStrictPassiveRecord(build.input, ["idempotencyKey", "systemId", "baseRecordRevision", "baseRevisionId",
          "profileDigest", "preparationDigest", "resources", "profile", "requiredScopes", "summary"]);
        if (build.effect !== "saved-system-build" || build.externalProviderCalls !== 0 || build.modelCalls !== 0 ||
            build.executionReadiness !== "not-checked" || JSON.stringify(build.requiredScopes) !== JSON.stringify(input.requiredScopes))
          throw new Error("Invalid System build approval.");
        return {operation: build.operation, ...input};
      }
      if (step && typeof step === "object" && !Array.isArray(step) && Object.getOwnPropertyDescriptor(step, "operation")?.value === "systems.apply-edits") {
        const design = readStrictPassiveRecord(step, ["operation", "input", "effect", "externalProviderCalls", "modelCalls", "requiredScopes", "executionReadiness"]);
        const input = readStrictPassiveRecord(design.input, ["idempotencyKey", "systemId", "baseRecordRevision", "baseRevisionId", "edits", "previewDigest", "requiredScopes", "summary"]);
        if (design.effect !== "saved-system-design-write" || design.externalProviderCalls !== 0 || design.modelCalls !== 0 ||
            design.executionReadiness !== "not-checked" || JSON.stringify(design.requiredScopes) !== JSON.stringify(input.requiredScopes))
          throw new Error("Invalid System design approval.");
        return {operation: design.operation, ...input};
      }
      // A separately enabled asset owner supplies this exact metadata-only
      // effect. Keep every older family's allowed fields unchanged below.
      if (step && typeof step === "object" && !Array.isArray(step) &&
          ["assets.change-plan", "assets.change-draft", "assets.transition-draft"].includes(Object.getOwnPropertyDescriptor(step, "operation")?.value)) {
        const asset = readStrictPassiveRecord(step, ["operation", "input", "effect", "externalProviderCalls", "modelCalls",
          "requiredScopes", "executionReadiness"]);
        if (asset.effect !== (asset.operation === "assets.transition-draft" ? "custom-asset-transition" : asset.operation === "assets.change-draft" ? "custom-asset-draft-write" : "saved-asset-plan-write") || asset.externalProviderCalls !== 0 || asset.modelCalls !== 0 ||
            asset.executionReadiness !== "not-checked" ||
            JSON.stringify(asset.requiredScopes) !== JSON.stringify(["workspace:read", "asset:read", "asset:write"]))
          throw new Error("Invalid asset plan approval.");
        const input = readStrictPassiveRecord(asset.input, ["idempotencyKey", "change", "sourceFingerprint"]);
        return {operation: asset.operation, ...input};
      }
      const { operation, input, effect, externalProviderCalls, ...limits } = readStrictPassiveRecord(step,
        ["operation", "input", "effect", "externalProviderCalls", "modelCalls", "maximumSourceBytes", "maximumTotalBytes",
          "maximumRowsPerSource", "outputFormat", "reviewRequired", "immutableVersion", "maximumSources", "maximumChunks",
          "explicitSaveRequired", "maximumArtifactBytes", "exactReviewRequired", "maximumQueryCharacters", "writesSavedData",
          "temporaryStorageEstimateBytes", "maximumDurationSeconds", "loadsModel", "writesModelRegistry", "fileTransferAccess",
          "storageAuthority", "runtimeReadiness", "resourceAdmission"]);
      const dataset = operation === "data.prepare-local-dataset";
      const resultSave = operation === "data.save-prepared-dataset";
      const contextPack = operation === "context.generate-pack";
      const contextRag = operation === "context.generate-rag";
      const contextSave = operation === "context.save-result";
      const contextQuery = operation === "context.query";
      const modelDownload = operation === "models.download";
      const modelSaving = operation === "models.save-download";
      const modelTraining = operation === "models.train";
      const trainedModelSaving = operation === "models.save-training";
      const trainedSave = trainedModelSaving ? readHeadlessModelTrainingSavePlanRequest({version: HEADLESS_CONTRACT_VERSION, operation,
        input: {...readStrictPassiveRecord(input, ["idempotencyKey", "name", "taskId", "candidateDigest"]),
          hostIncarnationId, workspaceId}}, hostIncarnationId) : undefined;
      const training = modelTraining ? readHeadlessModelTrainingPlanRequest({version: HEADLESS_CONTRACT_VERSION, operation,
        input: {...readStrictPassiveRecord(input, ["idempotencyKey", "name", "model", "dataset", "training", "resourcePolicy"]),
          hostIncarnationId, workspaceId}}, hostIncarnationId) : undefined;
      const savedModel = modelSaving ? readHeadlessModelReferenceSavePlanRequest({version: HEADLESS_CONTRACT_VERSION, operation,
        input: {...readStrictPassiveRecord(input, ["idempotencyKey", "name", "taskId", "sourceManifest"]), hostIncarnationId, workspaceId}}, hostIncarnationId) : undefined;
      const model = modelDownload ? readHeadlessModelDownloadPlanRequest({version: HEADLESS_CONTRACT_VERSION, operation,
        input: {...readStrictPassiveRecord(input, ["idempotencyKey", "name", "sourceManifest", "allowedOrigins", "maximumDurationSeconds", "inferenceMode"]),
          hostIncarnationId, workspaceId}}, hostIncarnationId) : undefined;
      const contextGeneration = contextPack || contextRag;
      if (trainedModelSaving ? !trainedSave?.ok || !exactLimitFields(limits,
          ["modelCalls", "loadsModel", "writesModelRegistry", "storageAuthority", "runtimeReadiness", "exactReviewRequired"]) ||
          limits.modelCalls !== 0 || limits.loadsModel !== false || limits.writesModelRegistry !== true ||
          limits.storageAuthority !== "bounded-local-copy" || limits.runtimeReadiness !== "not-checked" || limits.exactReviewRequired !== true :
          modelTraining ? !training?.ok || !exactLimitFields(limits,
          ["modelCalls", "loadsModel", "writesModelRegistry", "explicitSaveRequired", "runtimeReadiness", "resourceAdmission"]) ||
          limits.modelCalls !== "required" || limits.loadsModel !== true || limits.writesModelRegistry !== false ||
          limits.explicitSaveRequired !== true || limits.runtimeReadiness !== "not-checked" || limits.resourceAdmission !== "not-checked" :
          modelSaving ? !savedModel?.ok || !exactLimitFields(limits,
          ["modelCalls", "loadsModel", "writesModelRegistry", "storageAuthority", "runtimeReadiness", "exactReviewRequired"]) ||
          limits.modelCalls !== 0 || limits.loadsModel !== false || limits.writesModelRegistry !== true ||
          limits.storageAuthority !== "reference-only" || limits.runtimeReadiness !== "not-checked" || limits.exactReviewRequired !== true :
          modelDownload ? !model?.ok || !exactLimitFields(limits, ["modelCalls", "maximumTotalBytes", "temporaryStorageEstimateBytes",
          "maximumDurationSeconds", "explicitSaveRequired", "loadsModel", "writesModelRegistry", "fileTransferAccess"]) || limits.modelCalls !== 0 ||
          limits.maximumTotalBytes !== model.request.input.sourceManifest.source.totalBytes ||
          limits.temporaryStorageEstimateBytes !== model.request.input.sourceManifest.source.totalBytes * 2 ||
          limits.maximumDurationSeconds !== model.request.input.maximumDurationSeconds || limits.explicitSaveRequired !== true ||
          limits.loadsModel !== false || limits.writesModelRegistry !== false || limits.fileTransferAccess !== "public-without-credentials" :
          contextQuery ? !exactLimitFields(limits, ["modelCalls", "maximumArtifactBytes", "maximumQueryCharacters", "outputFormat", "writesSavedData"]) ||
          limits.modelCalls !== "required" || limits.maximumArtifactBytes !== CONTEXT_GENERATION_LIMITS.maximumArtifactBytes ||
          limits.maximumQueryCharacters !== HEADLESS_CONTEXT_QUERY_MAX_CHARACTERS || limits.outputFormat !== "citation-summary" || limits.writesSavedData !== false :
          contextSave ? !exactLimitFields(limits, ["modelCalls", "maximumArtifactBytes", "exactReviewRequired"]) ||
          limits.modelCalls !== 0 || limits.maximumArtifactBytes !== CONTEXT_GENERATION_LIMITS.maximumArtifactBytes || limits.exactReviewRequired !== true :
          contextGeneration ? !exactLimitFields(limits, ["modelCalls", "maximumSources", "maximumSourceBytes", "maximumTotalBytes",
          "maximumChunks", "reviewRequired", "explicitSaveRequired"]) || limits.modelCalls !== (contextRag ? "required" : 0) ||
          limits.maximumSources !== HEADLESS_CONTEXT_MAX_SOURCES || limits.maximumSourceBytes !== HEADLESS_CONTEXT_MAX_SOURCE_BYTES ||
          limits.maximumTotalBytes !== HEADLESS_CONTEXT_MAX_SOURCES * HEADLESS_CONTEXT_MAX_SOURCE_BYTES ||
          limits.maximumChunks !== 1000 || limits.reviewRequired !== true || limits.explicitSaveRequired !== true : dataset ?
          !exactLimitFields(limits, ["modelCalls", "maximumSourceBytes", "maximumTotalBytes", "maximumRowsPerSource", "outputFormat", "reviewRequired"]) ||
          limits.modelCalls !== 0 || limits.maximumSourceBytes !== HEADLESS_DATASET_MAX_SOURCE_BYTES ||
          limits.maximumTotalBytes !== HEADLESS_DATASET_MAX_TOTAL_BYTES || limits.maximumRowsPerSource !== HEADLESS_DATASET_MAX_ROWS_PER_SOURCE ||
          limits.outputFormat !== "jsonl" || limits.reviewRequired !== true : resultSave ?
          Object.keys(limits).sort().join(",") !== "immutableVersion,modelCalls,outputFormat" || limits.modelCalls !== 0 ||
            limits.outputFormat !== "jsonl" || limits.immutableVersion !== true : Object.keys(limits).length !== 0)
        throw new Error("Invalid processing limits.");
      const providerFile = operation === "data.save-provider-source";
      const savingFile = operation === "data.save-local-source" || providerFile;
      if (effect !== (trainedModelSaving ? "save-reviewed-trained-model" : modelTraining ? "train-local-model" : modelSaving ? "save-reviewed-model-reference" : modelDownload ? "download-model-files" : contextQuery ? "query-saved-context" : contextSave ? "save-reviewed-context" : contextRag ? "generate-rag-database" : contextPack ? "generate-context-pack" : dataset ? "prepare-local-dataset" : resultSave ? "save-prepared-dataset" : providerFile ? "save-provider-source" : savingFile ? "save-local-source" : "saved-system-write") ||
          externalProviderCalls !== (providerFile || modelDownload ? "required" : 0))
        throw new Error("Invalid approval effects.");
      const fields = readStrictPassiveRecord(input, trainedModelSaving ? ["idempotencyKey", "name", "taskId", "candidateDigest"] :
        modelTraining ? ["idempotencyKey", "name", "model", "dataset", "training", "resourcePolicy"] :
        modelSaving ? ["idempotencyKey", "name", "taskId", "sourceManifest"] :
        modelDownload ? ["idempotencyKey", "name", "sourceManifest", "allowedOrigins", "maximumDurationSeconds", "inferenceMode"] :
        contextQuery ? ["idempotencyKey", "reference", "queryDigest", "modelRecordId", "modelUpdatedAt", "maximumResults", "embeddingDevice"] :
        contextSave ? ["idempotencyKey", "taskId", "reportFingerprint", "name"] :
        contextGeneration ? ["idempotencyKey", "name", "sources", "settings", "rebuildOf"] :
        dataset ? ["idempotencyKey", "sources", "recipe", "split", "qualityPreset"] :
        resultSave ? ["idempotencyKey", "taskId", "reportFingerprint", "outputBaseName"] :
        savingFile ? ["idempotencyKey", "taskId", "fileId", "taskRevision"] :
        ["idempotencyKey", "name", "templateId", "systemId", "baseRecordRevision", "baseRevisionId", "description"]);
      return { operation, ...fields };
    }) }, hostIncarnationId, options);
    if (!decoded.ok || decoded.preview.version !== version) return;
    const state = readHeadlessPlanReviewAgentResult({ ok: true, value: raw.state }, selection.fingerprint, decoded.requests.length);
    if (state.ok) return { selection: actual, viewId: raw.viewId, preview: decoded.preview, state: state.value };
  } catch { return undefined; }
}

function exactLimitFields(value: Record<string, unknown>, fields: readonly string[]): boolean {
  return Object.keys(value).sort().join(",") === [...fields].sort().join(",");
}

function positiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}
