/** Passive adapter contracts shared by the plain catalog and original ESM
 * forwarder. No SDK, transport setup, credential, decoder or execution owner. */
import type {
  HEADLESS_CONTRACT_VERSION, HeadlessReadRequest, HeadlessSemanticBatchRequest,
  HeadlessSystemManagementRequest, HeadlessApprovedTurnRequest, HeadlessWindowRequest,
  HeadlessModelTaskCancellationRequest, HeadlessTrainingCancellationRequest,
  HeadlessSystemBuildCancellationRequest, HeadlessSystemTestTaskRequest, HeadlessSystemTestCancellationRequest,
  HeadlessPlanReviewAgentRequest, HeadlessPlanStepRequest, HeadlessLocalFileImportRequest, HeadlessProviderFileImportRequest,
  HeadlessAuthoringWireResult, HeadlessApprovedTurnResult, HeadlessWindowResult,
  HeadlessModelTaskCancellationResult, HeadlessTrainingCancellationResult, HeadlessSystemBuildCancellationResult,
  HeadlessSystemTestTaskResult, HeadlessPlanReviewAgentResult, HeadlessPlanStepResult,
  HeadlessLocalFileImportResult, HeadlessProviderFileImportResult,
  HeadlessImageCancellationRequest, HeadlessImageReadRequest, HeadlessImageActionResult,
} from "../../../contracts/headless/index.js";

export type HeadlessPlanReviewForwardRequest = HeadlessPlanReviewAgentRequest & {readonly version: typeof HEADLESS_CONTRACT_VERSION};
type AppSettingsReadinessRequest = {
  readonly version: typeof HEADLESS_CONTRACT_VERSION;
  readonly operation: "app.settings-readiness";
  readonly input: Readonly<Record<string, never>>;
};
export type HeadlessCatalogForwardRequest = HeadlessReadRequest | HeadlessSemanticBatchRequest | HeadlessSystemManagementRequest |
  HeadlessApprovedTurnRequest | HeadlessWindowRequest | HeadlessModelTaskCancellationRequest | HeadlessTrainingCancellationRequest |
  HeadlessSystemBuildCancellationRequest | HeadlessSystemTestTaskRequest | HeadlessSystemTestCancellationRequest |
  HeadlessPlanReviewForwardRequest | HeadlessPlanStepRequest | HeadlessLocalFileImportRequest | HeadlessProviderFileImportRequest | HeadlessImageReadRequest | HeadlessImageCancellationRequest |
  AppSettingsReadinessRequest;

export type HeadlessCatalogReadResult = {ok: true; operation: HeadlessReadRequest["operation"]; value: unknown} | {
  ok: false; code: "headless.invalid-request" | "headless.unsupported-version" | "headless.unsupported-operation" |
    "headless.host-changed" | "headless.forbidden" | "headless.not-found" | "headless.unavailable" |
    "headless.result-too-large" | "headless.stale" | "headless.source-not-ready";
};
export type HeadlessCatalogForwardResult = HeadlessCatalogReadResult | HeadlessAuthoringWireResult | HeadlessApprovedTurnResult |
  HeadlessWindowResult | HeadlessModelTaskCancellationResult | HeadlessTrainingCancellationResult |
  HeadlessSystemBuildCancellationResult | HeadlessSystemTestTaskResult | HeadlessPlanReviewAgentResult |
  HeadlessPlanStepResult | HeadlessLocalFileImportResult | HeadlessProviderFileImportResult | HeadlessImageActionResult;
export type HeadlessCatalogForward = (request: HeadlessCatalogForwardRequest, signal?: AbortSignal) => Promise<HeadlessCatalogForwardResult>;
