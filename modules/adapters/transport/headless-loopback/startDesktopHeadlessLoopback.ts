import {readHeadlessSystemBuildCancellationRequest, readHeadlessSystemBuildCancellationResult, type HeadlessSystemBuildCancellationRequest, type HeadlessSystemBuildCancellationResult} from "../../../contracts/headless";
import {HEADLESS_USER_INPUT_AGENT_PATH, readHeadlessExternalUserInputRequest, readHeadlessExternalUserInputResult,
  type HeadlessExternalUserInputRequest, type HeadlessExternalUserInputResult} from "../../../contracts/headless";
import type {HeadlessQuestionPublication} from "../../../application/ports/headless-user-input";
import {captureExternalQuestionPublication} from "../../../application/services/headless-user-input/headless-external-question-channel";
import {readHeadlessSystemTestTaskRequest, readHeadlessSystemTestCancellationRequest, readHeadlessSystemTestTaskResult,
  type HeadlessSystemTestTaskRequest, type HeadlessSystemTestCancellationRequest, type HeadlessSystemTestTaskResult} from "../../../contracts/headless";
import {readHeadlessModelTrainingInputsRequest, readHeadlessModelTrainingInputsResult, type HeadlessModelTrainingInputsRequest,
  readHeadlessTrainingCancellationRequest, readHeadlessTrainingCancellationResult, type HeadlessTrainingCancellationRequest,
  type HeadlessTrainingTaskResult} from "../../../contracts/headless";
import { createHmac, X509Certificate } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import {HEADLESS_PLAN_STEP_RESPONSE_TIMEOUT_MS} from "../../../contracts/headless";
import { createServer } from "node:https";
import type { Duplex } from "node:stream";
import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {HEADLESS_IMAGE_TASK_CONTROL_PATH,isHeadlessImageReadOperation,readHeadlessImageReadRequest,
  readHeadlessImageActionRequest,readHeadlessImageActionResult,type HeadlessImageActionResult,
  type HeadlessImageReadRequest,type HeadlessImageCancellationRequest} from "../../../contracts/headless";
import {copyHeadlessAssetPlanningData, captureHeadlessAssetPlanningMethod} from "../../../application/use-cases/asset/headless-asset-planning-data";
import {readHeadlessTrainingTaskReadRequest, readHeadlessTrainingTaskReadResult, readHeadlessTrainingCompletionRequest, readHeadlessTrainingCompletionResult,
  type HeadlessTrainingTaskReadRequest} from "../../../contracts/headless";
import {HEADLESS_MODEL_TASK_CONTROL_PATH, readHeadlessModelTaskCancellationRequest, readHeadlessModelTaskCancellationResult,
  readHeadlessModelDownloadReviewRequest, readHeadlessModelDownloadReviewResult, type HeadlessModelDownloadReviewRequest,
  type HeadlessModelTaskCancellationRequest, type HeadlessModelTaskCancellationResult} from "../../../contracts/headless";
import { performance } from "node:perf_hooks";
import selfsigned from "selfsigned";
import {
  HEADLESS_APPROVED_TURN_PATH, parseHeadlessApprovedTurnRequest, readHeadlessApprovedTurnResult,
  HEADLESS_WINDOW_CONTROL_PATH, readHeadlessWindowRequest, readHeadlessWindowResult,
  type HeadlessWindowRequest, type HeadlessWindowResult,
  type HeadlessApprovedTurnInput, type HeadlessApprovedTurnResult,
  parseHeadlessSemanticBatchRequest, parseHeadlessSystemManagementRequest, readHeadlessAuthoringWireResult,
  type HeadlessAuthoringWireResult, type HeadlessHostIncarnationId, type HeadlessReadResult,
  type HeadlessSemanticBatchRequest, type HeadlessSystemManagementRequest,
  HEADLESS_PLAN_REVIEW_PATH, HEADLESS_PLAN_REVIEW_MAX_REQUEST_BYTES, readHeadlessPlanReviewAgentRequest, readHeadlessPlanReviewAgentResult,
  type HeadlessPlanReviewAgentRequest, type HeadlessPlanReviewAgentResult,
  HEADLESS_PLAN_STEP_PATH, readHeadlessPlanStepRequest, readHeadlessPlanStepResult,
  type HeadlessPlanStepRequest, type HeadlessPlanStepResult,
  HEADLESS_LOCAL_FILE_PREVIEW_PATH, readHeadlessLocalFileImportRequest, readHeadlessLocalFileImportResult,
  HEADLESS_PROVIDER_FILE_PREVIEW_PATH, readHeadlessProviderFileImportRequest, readHeadlessProviderFileImportResult,
  type HeadlessProviderFileImportRequest, type HeadlessProviderFileImportResult,
  type HeadlessLocalFileImportRequest, type HeadlessLocalFileImportResult,
} from "../../../contracts/headless";
import type { createDesktopHeadlessClientAuthority } from "../../security/headless";

const LOOPBACK = "127.0.0.1";
const PAIR_PATH = "/aisb-headless/v1/pair";
const READ_PATH = "/aisb-headless/v1/read";
const AUTHOR_PATH = "/aisb-headless/v1/author";
const MAX_REQUEST_BYTES = 8 * 1024;
const MAX_RESPONSE_BYTES = 128 * 1024;
const MAX_CONNECTIONS = 16;
const MAX_REQUESTS_PER_SECOND = 128;
export const DESKTOP_HEADLESS_MAX_ACTIVE_REQUESTS = 8;
const REQUEST_LIMIT_MS = 5_000;
const TOKEN_PATTERN = /^Bearer ([a-zA-Z0-9_-]{43})$/;

type Registration = ReturnType<typeof createDesktopHeadlessClientAuthority>;
type LegacyGrant = NonNullable<Awaited<ReturnType<Registration["verifyCredential"]>>>;
type Grant = DesktopHeadlessAuthoringWireGrant | undefined;
type AuthoringRequest = HeadlessSemanticBatchRequest | HeadlessSystemManagementRequest;
export interface DesktopHeadlessAuthoringWireGrant extends Pick<LegacyGrant, "organizationId" | "principalId" | "registeredClientId" | "workspaceIds" | "operations"> {
  readonly authoring?: readonly AuthoringRequest["operation"][];
  readonly conversation?: true;
  readonly presentation?: true;
  readonly planReview?: true;
  readonly modelSourceRead?: true;
  /** Read-request liveness only; independent accepted work must not use it. */
  readonly isReadCurrent?: () => boolean;
  /** Trusted operation-admission lifetime, separate from short metadata reads.
   * Accepted background work must use independent host/business ownership. */
  readonly isOperationCurrent?: () => boolean;
  readonly isPresentationCurrent?: () => boolean;
  readonly isCurrent?: () => boolean;
}

export interface DesktopHeadlessLoopback {
  readonly endpoint: string;
  readonly fingerprint: string;
  /** Close local admission and sockets. Host owns subsequent persistence teardown. */
  readonly close: () => Promise<void>;
}

/**
 * The desktop owner starts this only for an explicitly enabled connector.
 * There is no registration/admin/interactive authority route.
 */
export async function startDesktopHeadlessLoopback(dependencies: {
  readonly registrations: Pick<Registration, "completePairing"> & { readonly verifyCredential: (credential: unknown) => Promise<Grant> };
  readonly read: (request: unknown, currentGrant: () => Promise<Grant>) => Promise<HeadlessReadResult>;
  readonly userInput?: {execute(request: HeadlessExternalUserInputRequest, grant: DesktopHeadlessAuthoringWireGrant,
    requestCurrent: () => boolean): Promise<HeadlessQuestionPublication<HeadlessExternalUserInputResult>>};
  readonly authoring?: {
    readonly hostIncarnationId: HeadlessHostIncarnationId;
    readonly execute: (request: AuthoringRequest, grant: DesktopHeadlessAuthoringWireGrant,
      currentGrant: () => Promise<DesktopHeadlessAuthoringWireGrant | undefined>) => Promise<HeadlessAuthoringWireResult>;
  };
  readonly planReview?: {
    readonly allowLocalFileSave?: true;
    readonly allowProviderFileSave?: true;
    readonly allowLocalDatasetPreparation?: true;
    readonly allowDatasetResultSave?: true;
    readonly allowContextPackGeneration?: true;
    readonly allowContextRagGeneration?: true;
    readonly allowContextResultSave?: true;
    readonly allowContextQuery?: boolean;
    readonly allowModelDownload?: boolean;
    readonly allowModelReferenceSave?: boolean;
    readonly allowModelTraining?: boolean;
    readonly allowModelTrainingSave?: boolean;
    readonly allowModelImageGeneration?: boolean;
    readonly allowModelImageImport?: boolean;
    readonly allowAssetPlanChanges?: boolean;
    readonly allowAssetDraftChanges?: boolean;
    readonly allowAssetDraftTransitions?: boolean;
    readonly allowSystemDesignChanges?: boolean;
    readonly allowSystemBuilds?: boolean;
    readonly allowSystemTests?: boolean;
    readonly allowSystemReleases?: boolean; readonly allowSystemOperations?: boolean;
    readonly allowWorkspaceActions?: boolean;
    readonly hostIncarnationId: HeadlessHostIncarnationId;
    readonly execute: (request: HeadlessPlanReviewAgentRequest, grant: DesktopHeadlessAuthoringWireGrant,
      currentGrant: () => Promise<DesktopHeadlessAuthoringWireGrant | undefined>) => Promise<HeadlessPlanReviewAgentResult>;
    readonly cancelSystemBuild?: (request: HeadlessSystemBuildCancellationRequest, grant: DesktopHeadlessAuthoringWireGrant,
      currentGrant: () => Promise<DesktopHeadlessAuthoringWireGrant | undefined>) => Promise<{
        readonly result: HeadlessSystemBuildCancellationResult;
        readonly publishIfCurrent?: (publish: () => boolean) => Promise<boolean>;
      }>;
    readonly runStep?: (request: HeadlessPlanStepRequest, grant: DesktopHeadlessAuthoringWireGrant,
      currentGrant: () => Promise<DesktopHeadlessAuthoringWireGrant | undefined>) => Promise<{
        readonly result: HeadlessPlanStepResult;
        readonly workspaceActionMayHaveCommitted?: true;
        readonly publishIfCurrent?: (publish: () => boolean) => Promise<boolean>;
      }>;
    readonly readSystemTestTask?: (request: HeadlessSystemTestTaskRequest, grant: DesktopHeadlessAuthoringWireGrant,
      currentGrant: () => Promise<DesktopHeadlessAuthoringWireGrant | undefined>) => Promise<{
        readonly result: HeadlessSystemTestTaskResult; readonly publishIfCurrent?: (publish: () => boolean) => Promise<boolean>;
        readonly publishCurrentTask?: (publish: (result: HeadlessSystemTestTaskResult) => boolean) => Promise<boolean>;
      }>;
    readonly cancelSystemTest?: (request: HeadlessSystemTestCancellationRequest, grant: DesktopHeadlessAuthoringWireGrant,
      currentGrant: () => Promise<DesktopHeadlessAuthoringWireGrant | undefined>) => Promise<{
        readonly result: HeadlessSystemTestTaskResult; readonly publishIfCurrent?: (publish: () => boolean) => Promise<boolean>;
      }>;
  };
  readonly modelTaskControl?: {
    readonly hostIncarnationId: HeadlessHostIncarnationId;
    readonly execute: (request: HeadlessModelTaskCancellationRequest, grant: DesktopHeadlessAuthoringWireGrant,
      currentGrant: () => Promise<DesktopHeadlessAuthoringWireGrant | undefined>) => Promise<HeadlessModelTaskCancellationResult>;
    readonly executeTraining?: (request: HeadlessTrainingCancellationRequest, grant: DesktopHeadlessAuthoringWireGrant,
      currentGrant: () => Promise<DesktopHeadlessAuthoringWireGrant | undefined>) => Promise<HeadlessTrainingTaskResult>;
  };
  readonly imageActions?: {
    readonly hostIncarnationId:HeadlessHostIncarnationId;
    readonly execute:(request:HeadlessImageReadRequest|HeadlessImageCancellationRequest,grant:DesktopHeadlessAuthoringWireGrant,
      currentGrant:()=>Promise<DesktopHeadlessAuthoringWireGrant|undefined>)=>Promise<HeadlessImageActionResult>;
  };
  readonly dataPreview?: {
    readonly hostIncarnationId: HeadlessHostIncarnationId;
    readonly execute: (request: HeadlessLocalFileImportRequest, grant: DesktopHeadlessAuthoringWireGrant) => Promise<{
      readonly result: HeadlessLocalFileImportResult;
      readonly publishIfCurrent?: (publish: () => boolean) => Promise<boolean>;
    }>;
    readonly executeProvider?: (request: HeadlessProviderFileImportRequest, grant: DesktopHeadlessAuthoringWireGrant) => Promise<{
      readonly result: HeadlessProviderFileImportResult;
      readonly publishIfCurrent?: (publish: () => boolean) => Promise<boolean>;
    }>;
  };
  readonly conversation?: {
    readonly hostIncarnationId: HeadlessHostIncarnationId;
    readonly execute: (input: HeadlessApprovedTurnInput, authority: {
      readonly grant: DesktopHeadlessAuthoringWireGrant;
      readonly currentGrant: () => Promise<DesktopHeadlessAuthoringWireGrant | undefined>;
      readonly fingerprint: (data: string) => string;
    }) => Promise<HeadlessApprovedTurnResult>;
  };
  readonly presentation?: {
    readonly execute: (request: HeadlessWindowRequest, grant: DesktopHeadlessAuthoringWireGrant, sessionId: string) => Promise<HeadlessWindowResult>;
    readonly authorizePublication: (request: HeadlessWindowRequest, result: HeadlessWindowResult) => Promise<boolean>;
    readonly canPublish: (request: HeadlessWindowRequest, result: HeadlessWindowResult, grant: DesktopHeadlessAuthoringWireGrant, sessionId: string) => boolean;
  };
  /** Allows the owning desktop to keep a newly bound listener dormant until confirmed. */
  readonly isAdmitted?: () => boolean;
}): Promise<DesktopHeadlessLoopback> {
  const now = new Date();
  const pems = await selfsigned.generate([{ name: "commonName", value: LOOPBACK }], {
    algorithm: "sha256", keySize: 2048, notBeforeDate: now,
    notAfterDate: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
    extensions: [{ name: "basicConstraints", cA: false }, { name: "keyUsage", digitalSignature: true },
      { name: "extKeyUsage", serverAuth: true }, { name: "subjectAltName", altNames: [{ type: 7, ip: LOOPBACK }] }],
  });
  const fingerprint = new X509Certificate(pems.cert).fingerprint256.replaceAll(":", "").toLowerCase();
  let port: number | undefined;
  let open = true;
  const active = new Set<Promise<void>>();
  const activePlanSteps = new Set<ServerResponse>();
  const sockets = new Set<Duplex>();
  let windowStart = performance.now();
  let admitted = 0;
  let socketsClosed: Promise<void> | undefined;
  const admitting = () => open && (dependencies.isAdmitted?.() ?? true);
  const server = createServer({
    cert: pems.cert,
    key: pems.private,
    minVersion: "TLSv1.3",
    handshakeTimeout: REQUEST_LIMIT_MS,
    headersTimeout: REQUEST_LIMIT_MS,
    requestTimeout: REQUEST_LIMIT_MS,
    connectionsCheckingInterval: 500,
    keepAliveTimeout: 1_000,
    maxHeaderSize: 8 * 1024,
  }, (request, response) => {
    const current = performance.now();
    if (current - windowStart >= 1_000) {
      windowStart = current;
      admitted = 0;
    }
    if (!admitting() || active.size >= DESKTOP_HEADLESS_MAX_ACTIVE_REQUESTS || admitted >= MAX_REQUESTS_PER_SECOND) {
      fail(response, 503, "headless.unavailable");
      return;
    }
    admitted++;
    response.setTimeout(REQUEST_LIMIT_MS, () => response.destroy());
    const task = serve(request, response).catch(() => {
      try { fail(response, 503, "headless.unavailable"); } catch { response.destroy(); }
    });
    active.add(task);
    void task.then(() => { active.delete(task); activePlanSteps.delete(response); });
  });
  server.maxConnections = MAX_CONNECTIONS;
  server.on("connection", (socket) => {
    if (!open || sockets.size >= MAX_CONNECTIONS) {
      socket.destroy();
      return;
    }
    sockets.add(socket);
    socket.once("close", () => { sockets.delete(socket); });
  });
  server.maxRequestsPerSocket = 8;
  server.setTimeout(REQUEST_LIMIT_MS, (socket) => socket.destroy());
  server.on("checkContinue", (_request, response) => fail(response, 417, "headless.invalid-request"));
  server.on("checkExpectation", (_request, response) => fail(response, 417, "headless.invalid-request"));
  server.on("clientError", (_error, socket) => socket.destroy());
  server.on("upgrade", (_request, socket) => socket.destroy());
  server.on("connect", (_request, socket) => socket.destroy());

  async function close(): Promise<void> {
    if (!socketsClosed) {
      open = false;
      socketsClosed = new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(new Error("Desktop connector shutdown could not be confirmed.")) : resolve());
        server.closeAllConnections();
        for (const socket of sockets) socket.destroy();
      });
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        Promise.all([socketsClosed, ...active]),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error("Desktop connector shutdown could not be confirmed.")),
            activePlanSteps.size > 0 ? HEADLESS_PLAN_STEP_RESPONSE_TIMEOUT_MS : REQUEST_LIMIT_MS);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function serve(request: IncomingMessage, response: ServerResponse) {
    if (port === undefined || request.socket.remoteAddress !== LOOPBACK ||
        uniqueHeader(request, "host") !== `${LOOPBACK}:${port}` ||
        hasHeader(request, "origin") || hasHeader(request, "forwarded") ||
        Object.keys(request.headers).some((name) => name.startsWith("x-forwarded-"))) {
      fail(response, 403, "headless.forbidden");
      return;
    }
    if (request.method !== "POST" || (request.url !== PAIR_PATH && request.url !== READ_PATH &&
        (request.url !== HEADLESS_USER_INPUT_AGENT_PATH || !dependencies.userInput) &&
        (request.url !== AUTHOR_PATH || !dependencies.authoring) &&
        (request.url !== HEADLESS_PLAN_REVIEW_PATH || !dependencies.planReview) &&
        (request.url !== HEADLESS_PLAN_STEP_PATH || !dependencies.planReview?.runStep) &&
        (request.url !== HEADLESS_MODEL_TASK_CONTROL_PATH || !dependencies.modelTaskControl) &&
        (request.url !== HEADLESS_IMAGE_TASK_CONTROL_PATH || !dependencies.imageActions) &&
        (request.url !== HEADLESS_LOCAL_FILE_PREVIEW_PATH || !dependencies.dataPreview) &&
        (request.url !== HEADLESS_PROVIDER_FILE_PREVIEW_PATH || !dependencies.dataPreview?.executeProvider) &&
        (request.url !== HEADLESS_WINDOW_CONTROL_PATH || !dependencies.presentation) &&
        (request.url !== HEADLESS_APPROVED_TURN_PATH || !dependencies.conversation))) {
      fail(response, 404, "headless.not-found");
      return;
    }
    if (uniqueHeader(request, "content-type") !== "application/json" || hasHeader(request, "content-encoding") ||
        hasHeader(request, "transfer-encoding")) {
      fail(response, 400, "headless.invalid-request");
      return;
    }
    const declaredLength = uniqueHeader(request, "content-length");
    if (!declaredLength || !/^[1-9][0-9]{0,6}$/.test(declaredLength)) {
      fail(response, 400, "headless.invalid-request");
      return;
    }
    const length = Number(declaredLength);
    const maximumLength = request.url === HEADLESS_PLAN_REVIEW_PATH ? HEADLESS_PLAN_REVIEW_MAX_REQUEST_BYTES : MAX_REQUEST_BYTES;
    if (length > maximumLength) {
      fail(response, 413, "headless.invalid-request");
      return;
    }

    if (request.url === PAIR_PATH) {
      if (hasHeader(request, "authorization")) {
        fail(response, 400, "headless.invalid-request");
        return;
      }
      const body = await decodeRequest(request, length);
      if (!isPairRequest(body)) {
        fail(response, 400, "headless.invalid-request");
        return;
      }
      if (!admitting() || response.destroyed) return;
      const pairing = await dependencies.registrations.completePairing(body.pairingCode);
      if (!admitting() || response.destroyed) return;
      if (pairing.status !== "paired") {
        fail(response, pairing.status === "unavailable" ? 503 : 403,
          pairing.status === "unavailable" ? "headless.unavailable" : "headless.forbidden");
        return;
      }
      const currentGrant = await dependencies.registrations.verifyCredential(pairing.credential);
      if (!admitting() || response.destroyed) return;
      if (currentGrant?.registeredClientId !== pairing.registeredClientId || !grantIsCurrent(currentGrant) ||
          (pairing.access === "presentation" && !presentationIsCurrent(currentGrant)) ||
          (pairing.access === "plan-review" && (currentGrant.planReview !== true || !dependencies.planReview ||
            !grantIsCurrent(currentGrant, true)))) {
        fail(response, 403, "headless.forbidden");
        return;
      }
      send(response, 200, { ok: true, value: {
        credential: pairing.credential,
        registeredClientId: pairing.registeredClientId,
        expiresAt: pairing.expiresAt,
      } });
      return;
    }

    const credential = TOKEN_PATTERN.exec(uniqueHeader(request, "authorization") ?? "")?.[1];
    const initialGrant: DesktopHeadlessAuthoringWireGrant | undefined = credential
      ? await dependencies.registrations.verifyCredential(credential) : undefined;
    if (!credential || !initialGrant || !grantIsCurrent(initialGrant) || !admitting() || response.destroyed) {
      fail(response, 403, "headless.forbidden");
      return;
    }
    const initialReadFence = initialGrant.isCurrent;
    const body = await decodeRequest(request, length);
    if (body === undefined) {
      fail(response, 400, "headless.invalid-request");
      return;
    }
    if (!admitting() || response.destroyed) return;
    const requiresFence = request.url === HEADLESS_USER_INPUT_AGENT_PATH || request.url === AUTHOR_PATH || request.url === HEADLESS_PLAN_REVIEW_PATH ||
      request.url === HEADLESS_PLAN_STEP_PATH || request.url === HEADLESS_MODEL_TASK_CONTROL_PATH || request.url === HEADLESS_IMAGE_TASK_CONTROL_PATH || request.url === HEADLESS_APPROVED_TURN_PATH ||
      request.url === HEADLESS_LOCAL_FILE_PREVIEW_PATH || request.url === HEADLESS_PROVIDER_FILE_PREVIEW_PATH ||
      request.url === HEADLESS_WINDOW_CONTROL_PATH || initialGrant.isCurrent !== undefined;
    const currentGrant = async (requireConnection = true): Promise<DesktopHeadlessAuthoringWireGrant | undefined> => {
      if (!admitting() || (requireConnection && response.destroyed)) return undefined;
      const current: DesktopHeadlessAuthoringWireGrant | undefined = await dependencies.registrations.verifyCredential(credential);
      if (!admitting() || (requireConnection && response.destroyed) || !current || current.registeredClientId !== initialGrant.registeredClientId ||
          current.principalId !== initialGrant.principalId || current.organizationId !== initialGrant.organizationId ||
          !sameScope(current, initialGrant) || !grantIsCurrent(current, requiresFence)) return undefined;
      return current;
    };
    if (request.url === HEADLESS_USER_INPUT_AGENT_PATH && dependencies.userInput) {
      const decoded = readHeadlessExternalUserInputRequest(body);
      if (!decoded) {fail(response, 400, "headless.invalid-request"); return;}
      const verified = await currentGrant();
      if (!verified?.isCurrent) {fail(response, 403, "headless.forbidden"); return;}
      const original = dependencies.userInput;
      const publication = captureExternalQuestionPublication(await original.execute(decoded, verified,
        () => admitting() && !response.destroyed && grantIsCurrent(verified, true)));
      if (!publication) {fail(response, 503, "headless.unavailable"); return;}
      const result = readHeadlessExternalUserInputResult(publication.result, decoded, verified.registeredClientId);
      const final = await currentGrant();
      if (!admitting() || response.destroyed) return;
      if (!result || !final || dependencies.userInput !== original || !publication.canPublish()) {fail(response, 403, "headless.forbidden"); return;}
      send(response, 200, result); return;
    }
    if (request.url === HEADLESS_WINDOW_CONTROL_PATH && dependencies.presentation) {
      if (!presentationIsCurrent(initialGrant)) { fail(response, 403, "headless.forbidden"); return; }
      const decoded = readHeadlessWindowRequest(body);
      if (!decoded) { fail(response, 400, "headless.invalid-request"); return; }
      const verified = await currentGrant();
      if (!verified || !presentationIsCurrent(verified)) { fail(response, 403, "headless.forbidden"); return; }
      // A dedicated connector pairing represents one verified client session.
      // Request data cannot select or impersonate a different session.
      const sessionId = verified.registeredClientId;
      const result = await dependencies.presentation.execute(decoded, verified, sessionId);
      const finalGrant = await currentGrant();
      const allowed = finalGrant && presentationIsCurrent(finalGrant) &&
        await dependencies.presentation.authorizePublication(decoded, result);
      if (!admitting() || response.destroyed) return;
      if (!allowed || !finalGrant || !presentationIsCurrent(finalGrant) ||
          !dependencies.presentation.canPublish(decoded, result, finalGrant, sessionId)) {
        fail(response, 403, "headless.forbidden");
        return;
      }
      const safeResult = readHeadlessWindowResult(result);
      send(response, safeResult.ok ? 200 : errorStatus(safeResult.code), safeResult);
      return;
    }
    const imageRead=request.url===READ_PATH&&!!body&&typeof body==="object"&&"operation" in body&&isHeadlessImageReadOperation(body.operation);
    if(request.url===READ_PATH&&!!body&&typeof body==="object"&&"operation" in body&&body.operation==="models.cancel-image") {
      fail(response,400,"headless.invalid-request");return;
    }
    if (imageRead||request.url===HEADLESS_IMAGE_TASK_CONTROL_PATH) {
      const original=dependencies.imageActions;
      if (!original) {fail(response,400,"headless.unsupported-operation");return;}
      if (initialGrant.planReview!==true||initialGrant.authoring?.length||initialGrant.conversation||initialGrant.presentation||
          !grantIsCurrent(initialGrant,true)) {fail(response,403,"headless.forbidden");return;}
      const parsed=imageRead?readHeadlessImageReadRequest(body,original.hostIncarnationId):readHeadlessImageActionRequest(body,original.hostIncarnationId);
      if (!parsed.ok) {fail(response,errorStatus(parsed.code),parsed.code);return;}
      if (!imageRead&&parsed.request.operation!=="models.cancel-image") {fail(response,400,"headless.invalid-request");return;}
      const operationCurrent=()=>admitting()&&!response.destroyed&&!response.writableEnded;
      const imageGrant=async()=>{
        const fresh=await currentGrant();
        return fresh&&operationCurrent()?{...fresh,isOperationCurrent:operationCurrent}:undefined;
      };
      const grant=await imageGrant();
      if (!grant||grant.planReview!==true||!grantIsCurrent(grant,true)||!grant.workspaceIds.includes(parsed.request.input.workspaceId)) {
        fail(response,403,"headless.forbidden");return;
      }
      const result=readHeadlessImageActionResult(await original.execute(parsed.request,grant,imageGrant),parsed.request);
      const final=await imageGrant();
      if (!operationCurrent())return;
      if (!final||final.planReview!==true||!grantIsCurrent(final,true)||dependencies.imageActions!==original) {fail(response,403,"headless.forbidden");return;}
      send(response,result.ok?200:errorStatus(result.code),result);return;
    }
    if (request.url === HEADLESS_MODEL_TASK_CONTROL_PATH && dependencies.modelTaskControl) {
      if (initialGrant.planReview !== true || initialGrant.authoring?.length || initialGrant.conversation || initialGrant.presentation ||
          !grantIsCurrent(initialGrant, true)) {fail(response, 403, "headless.forbidden"); return;}
      const training = !!body && typeof body === "object" && "operation" in body && body.operation === "models.cancel-training";
      if (training && !dependencies.modelTaskControl.executeTraining) {fail(response, 400, "headless.unsupported-operation"); return;}
      const parsed = training ? readHeadlessTrainingCancellationRequest(body, dependencies.modelTaskControl.hostIncarnationId)
        : readHeadlessModelTaskCancellationRequest(body, dependencies.modelTaskControl.hostIncarnationId);
      if (!parsed.ok) {fail(response, errorStatus(parsed.code), parsed.code); return;}
      const target = parsed.request.input;
      const operationCurrent = () => admitting() && !response.destroyed && !response.writableEnded;
      const currentControlGrant = async () => {
        const grant = await currentGrant();
        return grant && operationCurrent() ? {...grant, isOperationCurrent: operationCurrent} : undefined;
      };
      const grant = await currentControlGrant();
      if (!grant || grant.planReview !== true || !grantIsCurrent(grant, true) || !grant.workspaceIds.includes(target.workspaceId)) {
        fail(response, 403, "headless.forbidden"); return;
      }
      let outcome: unknown;
      try {
        if (parsed.request.operation === "models.cancel-download") outcome = await dependencies.modelTaskControl.execute(parsed.request, grant, currentControlGrant);
        else if (parsed.request.operation === "models.cancel-training" && dependencies.modelTaskControl.executeTraining)
          outcome = await dependencies.modelTaskControl.executeTraining(parsed.request, grant, currentControlGrant);
        else {fail(response, 400, "headless.invalid-request"); return;}
      }
      catch {outcome = {ok: false, code: "headless.operation-unconfirmed"};}
      // Own and correlate the original reply before a later policy wait can
      // mutate a returned object. Acknowledgement still proves no shutdown.
      const decoded = training ? readHeadlessTrainingCancellationResult(outcome, target) : readHeadlessModelTaskCancellationResult(outcome, target);
      const final = await currentControlGrant();
      if (!operationCurrent()) return;
      if (!final || final.planReview !== true || !grantIsCurrent(final, true)) {fail(response, 403, "headless.forbidden"); return;}
      // A handler may have acted before returning an invalid/configuration reply.
      const result = !decoded.ok && ["headless.invalid-request", "headless.unsupported-operation", "headless.host-changed"].includes(decoded.code)
        ? {ok: false, code: "headless.operation-unconfirmed"} as const : decoded;
      send(response, result.ok ? 200 : errorStatus(result.code), result);
      return;
    }
    if (request.url === HEADLESS_PLAN_REVIEW_PATH && dependencies.planReview) {
      if (initialGrant.planReview !== true || !grantIsCurrent(initialGrant, true)) {
        fail(response, 403, "headless.forbidden");
        return;
      }
      const plan = readHeadlessPlanReviewAgentRequest(body, dependencies.planReview.hostIncarnationId,
        { allowLocalFileSave: dependencies.planReview.allowLocalFileSave === true,
          allowProviderFileSave: dependencies.planReview.allowProviderFileSave === true,
          allowLocalDatasetPreparation: dependencies.planReview.allowLocalDatasetPreparation === true,
          allowDatasetResultSave: dependencies.planReview.allowDatasetResultSave === true,
          allowContextPackGeneration: dependencies.planReview.allowContextPackGeneration === true,
          allowContextRagGeneration: dependencies.planReview.allowContextRagGeneration === true,
          allowContextResultSave: dependencies.planReview.allowContextResultSave === true, allowContextQuery: dependencies.planReview.allowContextQuery === true,
          allowModelDownload: dependencies.planReview.allowModelDownload === true,
          allowModelReferenceSave: dependencies.planReview.allowModelReferenceSave === true,
          allowModelTraining: dependencies.planReview.allowModelTraining === true,
          allowModelTrainingSave: dependencies.planReview.allowModelTrainingSave === true,
          allowModelImageGeneration:dependencies.planReview.allowModelImageGeneration===true,
          allowModelImageImport:dependencies.planReview.allowModelImageImport===true,
          allowAssetPlanChanges: dependencies.planReview.allowAssetPlanChanges === true,
          allowAssetDraftChanges: dependencies.planReview.allowAssetDraftChanges === true, allowAssetDraftTransitions: dependencies.planReview.allowAssetDraftTransitions === true, allowSystemDesignChanges: dependencies.planReview.allowSystemDesignChanges === true, allowSystemBuilds: dependencies.planReview.allowSystemBuilds === true, allowSystemTests: dependencies.planReview.allowSystemTests === true, allowSystemReleases: dependencies.planReview.allowSystemReleases === true, allowSystemOperations: dependencies.planReview.allowSystemOperations === true,
          allowWorkspaceActions: dependencies.planReview.allowWorkspaceActions === true });
      if (!plan.ok) { fail(response, errorStatus(plan.code), plan.code); return; }
      const grant = await currentGrant();
      if (grant?.planReview !== true || !grantIsCurrent(grant, true) || !admitting() || response.destroyed ||
          !grant.workspaceIds.includes(plan.request.target.workspaceId)) {
        fail(response, 403, "headless.forbidden");
        return;
      }
      const readCurrent = () => admitting() && !response.destroyed && !response.writableEnded;
      const planReadGrant = async () => {
        const fresh = await currentGrant();
        return fresh && readCurrent() ? {...fresh, isReadCurrent: readCurrent} : undefined;
      };
      const outcome = await dependencies.planReview.execute(plan.request, {...grant, isReadCurrent: readCurrent}, planReadGrant);
      const result = readHeadlessPlanReviewAgentResult(outcome, plan.request.target.fingerprint,
        plan.request.operation === "plan.submit" ? plan.request.proposal.requests.length : undefined);
      const finalGrant = await currentGrant();
      if (!admitting() || response.destroyed) return;
      if (finalGrant?.planReview !== true || !grantIsCurrent(finalGrant, true)) {
        fail(response, 403, "headless.forbidden");
        return;
      }
      if (result.ok && result.value.expiresAt <= Date.now()) {
        fail(response, 410, "headless.plan-expired");
        return;
      }
      send(response, result.ok ? 200 : result.code === "headless.stale" ? 409 : errorStatus(result.code), result);
      return;
    }
    if ((request.url === HEADLESS_LOCAL_FILE_PREVIEW_PATH || request.url === HEADLESS_PROVIDER_FILE_PREVIEW_PATH) &&
        dependencies.dataPreview) {
      if (initialGrant.planReview !== true || !grantIsCurrent(initialGrant, true)) {
        fail(response, 403, "headless.forbidden");
        return;
      }
      const host = dependencies.dataPreview.hostIncarnationId;
      const parsed = request.url === HEADLESS_PROVIDER_FILE_PREVIEW_PATH
        ? readHeadlessProviderFileImportRequest(body, host) : readHeadlessLocalFileImportRequest(body, host);
      if (!parsed.ok) { fail(response, errorStatus(parsed.code), parsed.code); return; }
      const target = parsed.request.input;
      const grant = await currentGrant();
      if (grant?.planReview !== true || !grantIsCurrent(grant, true) || !grant.workspaceIds.includes(target.workspaceId)) {
        fail(response, 403, "headless.forbidden");
        return;
      }
      const outcome = parsed.request.operation === "data.prepare-provider-file"
        ? await dependencies.dataPreview.executeProvider?.(parsed.request, grant)
        : await dependencies.dataPreview.execute(parsed.request, grant);
      if (!outcome) { fail(response, 404, "headless.not-found"); return; }
      const result = parsed.request.operation === "data.prepare-provider-file"
        ? readHeadlessProviderFileImportResult(outcome.result, target) : readHeadlessLocalFileImportResult(outcome.result, target);
      const final = await currentGrant();
      if (!admitting() || response.destroyed) return;
      if (final?.planReview !== true || !grantIsCurrent(final, true)) {
        fail(response, 403, "headless.forbidden");
        return;
      }
      if (!result.ok && result.code !== "headless.stale" && result.code !== "headless.source-not-ready") {
        send(response, errorStatus(result.code), result);
        return;
      }
      const sent = await outcome.publishIfCurrent?.(() => {
        const expiresAt = result.ok
          ? ("selectionExpiresAt" in result.value ? result.value.selectionExpiresAt : result.value.checkpointExpiresAt)
          : undefined;
        if (!admitting() || response.destroyed || !grantIsCurrent(final, true) ||
            (expiresAt !== undefined && expiresAt <= Date.now()))
          return false;
        send(response, result.ok ? 200 : 409, result);
        return true;
      });
      if (!sent && admitting() && !response.destroyed && !response.headersSent) fail(response, 403, "headless.forbidden");
      return;
    }
    if (request.url === HEADLESS_PLAN_STEP_PATH && (dependencies.planReview?.runStep || dependencies.planReview?.cancelSystemBuild ||
        dependencies.planReview?.readSystemTestTask || dependencies.planReview?.cancelSystemTest)) {
      if (initialGrant.planReview !== true || !grantIsCurrent(initialGrant, true)) {
        fail(response, 403, "headless.forbidden");
        return;
      }
      const control = (body as {operation?: unknown})?.operation;
      if (control === "systems.test-task" || control === "systems.cancel-test") {
        const reading = control === "systems.test-task";
        if (dependencies.planReview.allowSystemTests !== true ||
            !(reading ? dependencies.planReview.readSystemTestTask : dependencies.planReview.cancelSystemTest)) {
          fail(response, 400, "headless.unsupported-operation"); return;
        }
        const parsed = reading ? readHeadlessSystemTestTaskRequest(body, dependencies.planReview.hostIncarnationId) :
          readHeadlessSystemTestCancellationRequest(body, dependencies.planReview.hostIncarnationId);
        if (!parsed.ok) {fail(response, errorStatus(parsed.code), parsed.code); return;}
        const grant = await currentGrant();
        if (grant?.planReview !== true || !grantIsCurrent(grant, true) || !grant.workspaceIds.includes(parsed.request.input.workspaceId)) {
          fail(response, 403, "headless.forbidden"); return;
        }
        // Task reads and Stop retain the ordinary response deadline; they do
        // not wait for case execution or claim backend cleanup.
        const taskCurrent = () => admitting() && !response.destroyed && !response.writableEnded;
        const scoped = (value: DesktopHeadlessAuthoringWireGrant) => reading ? {...value, isReadCurrent: taskCurrent} : {...value, isOperationCurrent: taskCurrent};
        const fresh = async () => {const value = await currentGrant(); return value && taskCurrent() ? scoped(value) : undefined;};
        const outcome = parsed.request.operation === "systems.test-task" ?
          await dependencies.planReview.readSystemTestTask!(parsed.request, scoped(grant), fresh) :
          await dependencies.planReview.cancelSystemTest!(parsed.request, scoped(grant), fresh);
        if (types.isProxy(outcome)) {fail(response, 503, "headless.unavailable"); return;}
        const row = readStrictPassiveRecord(outcome, ["result", "publishIfCurrent", "publishCurrentTask"]),
          result = readHeadlessSystemTestTaskResult(row.result, parsed.request),
          publish = captureHeadlessAssetPlanningMethod<(send: () => boolean) => Promise<boolean>>(outcome, "publishIfCurrent"),
          publishTask = captureHeadlessAssetPlanningMethod<(send: (value: unknown) => boolean) => Promise<boolean>>(outcome, "publishCurrentTask");
        const final = await currentGrant();
        if (final?.planReview !== true || !grantIsCurrent(final, true) || !final.workspaceIds.includes(parsed.request.input.workspaceId) || !taskCurrent()) {
          fail(response, 403, "headless.forbidden"); return;
        }
        if (!result.ok) {send(response, errorStatus(result.code), result); return;}
        const sendCurrent = (value: unknown) => {
          try {
            const selected = readHeadlessSystemTestTaskResult(copyHeadlessAssetPlanningData(value), parsed.request);
            if (!selected.ok || !taskCurrent() || !grantIsCurrent(final, true) || response.headersSent || response.destroyed) return false;
            send(response, 200, selected); return true;
          } catch {return false;}
        };
        const sent = reading ? await publishTask?.(sendCurrent) : await publish?.(() => {
          if (!taskCurrent() || !grantIsCurrent(final, true) || response.headersSent) return false;
          send(response, 200, result); return true;
        });
        if (!sent && taskCurrent() && !response.headersSent) fail(response, 403, "headless.forbidden");
        return;
      }
      if ((body as {operation?: unknown})?.operation === "systems.cancel-build") {
        if (dependencies.planReview.allowSystemBuilds !== true || !dependencies.planReview.cancelSystemBuild) {
          fail(response, 400, "headless.unsupported-operation"); return;
        }
        const parsed = readHeadlessSystemBuildCancellationRequest(body, dependencies.planReview.hostIncarnationId);
        if (!parsed.ok) {fail(response, errorStatus(parsed.code), parsed.code); return;}
        const grant = await currentGrant(), target = parsed.request.input;
        if (grant?.planReview !== true || !grantIsCurrent(grant, true) || !grant.workspaceIds.includes(target.workspaceId)) {
          fail(response, 403, "headless.forbidden"); return;
        }
        const operationCurrent = () => admitting() && !response.destroyed && !response.writableEnded;
        const fresh = async () => {const value = await currentGrant(); return value && operationCurrent() ? {...value, isOperationCurrent: operationCurrent} : undefined;};
        const outcome = await dependencies.planReview.cancelSystemBuild(parsed.request, {...grant, isOperationCurrent: operationCurrent}, fresh);
        const result = readHeadlessSystemBuildCancellationResult(outcome.result, target);
        if (!result.ok) {fail(response, result.code === "headless.forbidden" ? 403 : 503,
          result.code === "headless.forbidden" ? result.code : "headless.operation-unconfirmed"); return;}
        const final = await currentGrant();
        if (final?.planReview !== true || !grantIsCurrent(final, true) || !final.workspaceIds.includes(target.workspaceId)) {
          fail(response, 403, "headless.forbidden"); return;
        }
        const sent = await outcome.publishIfCurrent?.(() => {
          if (!operationCurrent() || !grantIsCurrent(final, true)) return false;
          send(response, 200, result); return true;
        });
        if (!sent && admitting() && !response.destroyed && !response.headersSent) fail(response, 403, "headless.forbidden");
        return;
      }
      if (!dependencies.planReview.runStep) {fail(response, 404, "headless.unavailable"); return;}
      const decoded = readHeadlessPlanStepRequest(body, dependencies.planReview.hostIncarnationId,
        {allowModelImageGeneration: dependencies.planReview.allowModelImageGeneration === true,
          allowWorkspaceActions: dependencies.planReview.allowWorkspaceActions === true});
      if (!decoded.ok) { fail(response, errorStatus(decoded.code), decoded.code); return; }
      const grant = await currentGrant();
      const target = decoded.request.input;
      if (grant?.planReview !== true || !grantIsCurrent(grant, true) || !grant.workspaceIds.includes(target.workspaceId)) {
        fail(response, 403, "headless.forbidden");
        return;
      }
      // Only a decoded, currently authorized execution receives startup time.
      // TLS, headers, complete request body and ordinary reads retain 5 seconds.
      activePlanSteps.add(response);
      response.setTimeout(HEADLESS_PLAN_STEP_RESPONSE_TIMEOUT_MS, () => response.destroy());
      const operationCurrent = () => admitting() && !response.destroyed && !response.writableEnded;
      const planOperationGrant = async () => {
        const fresh = await currentGrant();
        return fresh && operationCurrent() ? {...fresh, isOperationCurrent: operationCurrent} : undefined;
      };
      const outcome = await dependencies.planReview.runStep(decoded.request, {...grant, isOperationCurrent: operationCurrent}, planOperationGrant);
      const result = readHeadlessPlanStepResult(outcome.result, target,
        { allowLocalFileSave: dependencies.planReview.allowLocalFileSave === true,
          allowProviderFileSave: dependencies.planReview.allowProviderFileSave === true,
          allowLocalDatasetPreparation: dependencies.planReview.allowLocalDatasetPreparation === true,
          allowDatasetResultSave: dependencies.planReview.allowDatasetResultSave === true,
          allowContextPackGeneration: dependencies.planReview.allowContextPackGeneration === true,
          allowContextRagGeneration: dependencies.planReview.allowContextRagGeneration === true,
          allowContextResultSave: dependencies.planReview.allowContextResultSave === true, allowContextQuery: dependencies.planReview.allowContextQuery === true,
          allowModelDownload: dependencies.planReview.allowModelDownload === true,
          allowModelReferenceSave: dependencies.planReview.allowModelReferenceSave === true,
          allowModelTraining: dependencies.planReview.allowModelTraining === true,
          allowModelTrainingSave: dependencies.planReview.allowModelTrainingSave === true,
          allowModelImageGeneration:dependencies.planReview.allowModelImageGeneration===true,
          allowModelImageImport:dependencies.planReview.allowModelImageImport===true,
          allowAssetPlanChanges: dependencies.planReview.allowAssetPlanChanges === true,
          allowAssetDraftChanges: dependencies.planReview.allowAssetDraftChanges === true, allowAssetDraftTransitions: dependencies.planReview.allowAssetDraftTransitions === true, allowSystemDesignChanges: dependencies.planReview.allowSystemDesignChanges === true, allowSystemBuilds: dependencies.planReview.allowSystemBuilds === true, allowSystemTests: dependencies.planReview.allowSystemTests === true, allowSystemReleases: dependencies.planReview.allowSystemReleases === true, allowSystemOperations: dependencies.planReview.allowSystemOperations === true,
          allowWorkspaceActions: dependencies.planReview.allowWorkspaceActions === true });
      const workspaceEffectMayHaveCommitted = target.workspaceAction === true && dependencies.planReview.allowWorkspaceActions === true && (result.ok
        ? "operation" in result.value && result.value.operation === "workspaces.apply-action"
        : outcome.workspaceActionMayHaveCommitted === true && result.code === "headless.operation-unconfirmed");
      const failureCode = workspaceEffectMayHaveCommitted ? "headless.operation-unconfirmed" : "headless.forbidden";
      const finalGrant = await currentGrant();
      if (!admitting() || response.destroyed) return;
      if (finalGrant?.planReview !== true || !grantIsCurrent(finalGrant, true)) {
        fail(response, errorStatus(failureCode), failureCode);
        return;
      }
      if (!result.ok) { send(response, errorStatus(result.code), result); return; }
      const sent = await outcome.publishIfCurrent?.(() => {
        if (!admitting() || response.destroyed || !grantIsCurrent(finalGrant, true) || result.value.expiresAt <= Date.now())
          return false;
        send(response, 200, result);
        return true;
      });
      if (!sent && admitting() && !response.destroyed && !response.headersSent) {
        fail(response, errorStatus(failureCode), failureCode);
      }
      return;
    }
    let result: HeadlessReadResult | HeadlessAuthoringWireResult | HeadlessApprovedTurnResult;
    let modelReviewTarget: HeadlessModelDownloadReviewRequest["input"] | undefined;
    let trainingInputTarget: HeadlessModelTrainingInputsRequest["input"] | undefined;
    let trainingTarget: HeadlessTrainingTaskReadRequest["input"] | undefined;
    let trainingCompletion = false;
    if (request.url === AUTHOR_PATH && dependencies.authoring) {
      const { hostIncarnationId, execute } = dependencies.authoring;
      if (!initialGrant.authoring?.length || !initialGrant.isCurrent) { fail(response, 403, "headless.forbidden"); return; }
      const edit = parseHeadlessSemanticBatchRequest(body, hostIncarnationId);
      const management = edit.ok ? undefined : parseHeadlessSystemManagementRequest(body, hostIncarnationId);
      const decoded = edit.ok ? edit.request : management?.ok ? management.request : undefined;
      if (!decoded) {
        const code = !edit.ok && edit.code !== "headless.invalid-request" ? edit.code :
          management && !management.ok ? management.code : "headless.invalid-request";
        fail(response, errorStatus(code), code);
        return;
      }
      if (!initialGrant.authoring.includes(decoded.operation) || !initialGrant.workspaceIds.includes(decoded.input.workspaceId) ||
          !initialGrant.isCurrent()) { fail(response, 403, "headless.forbidden"); return; }
      result = readHeadlessAuthoringWireResult(await execute(decoded, initialGrant, currentGrant));
    } else if (request.url === HEADLESS_APPROVED_TURN_PATH && dependencies.conversation) {
      if (initialGrant.conversation !== true || !initialGrant.isCurrent) { fail(response, 403, "headless.forbidden"); return; }
      const { hostIncarnationId, execute } = dependencies.conversation;
      const decoded = parseHeadlessApprovedTurnRequest(body, hostIncarnationId);
      if (!decoded.ok) { fail(response, errorStatus(decoded.code), decoded.code); return; }
      const { hostIncarnationId: _verifiedHost, ...input } = decoded.request.input;
      if (!initialGrant.workspaceIds.includes(input.workspaceId)) { fail(response, 403, "headless.forbidden"); return; }
      const grant = await currentGrant();
      if (!grant || !grantIsCurrent(grant, true) || !admitting() || response.destroyed) {
        fail(response, 403, "headless.forbidden"); return;
      }
      // Keep this credential-derived key local to the authenticated request.
      // Registrations do not share keys; neither the key nor its bearer is persisted here.
      const fingerprint = (data: string) => createHmac("sha256", credential)
        .update("aisb-headless-approved-turn-receipt-v1\0").update(data).digest("hex");
      // An accepted conversation has its own host-owned task lifecycle. A
      // disconnected request does not revoke that authority or cancel the task.
      result = readHeadlessApprovedTurnResult(await execute(input, { grant, currentGrant: () => currentGrant(false), fingerprint }));
    } else {
      const modelReview = !!body && typeof body === "object" && "operation" in body && body.operation === "models.review-download";
      const trainingProgress = !!body && typeof body === "object" && "operation" in body && body.operation === "models.training-task";
      const trainingReview = !!body && typeof body === "object" && "operation" in body && body.operation === "models.review-training";
      const trainingInputs = !!body && typeof body === "object" && "operation" in body && body.operation === "models.preview-training-inputs";
      let readBody = body;
      if (trainingInputs) {
        if (initialGrant.planReview !== true || !callbackIsCurrent(initialReadFence, true)) {fail(response, 403, "headless.forbidden"); return;}
        if (!dependencies.planReview?.allowModelTraining) {fail(response, 400, "headless.unsupported-operation"); return;}
        const parsed = readHeadlessModelTrainingInputsRequest(body, dependencies.planReview.hostIncarnationId);
        if (!parsed.ok) {fail(response, errorStatus(parsed.code), parsed.code); return;}
        const proof = readHeadlessModelTrainingInputsRequest(parsed.request, dependencies.planReview.hostIncarnationId);
        if (!proof.ok) {fail(response, 400, "headless.invalid-request"); return;}
        trainingInputTarget = proof.request.input;
        const grant = await currentGrant();
        if (!grant || grant.planReview !== true || !grant.operations.includes(proof.request.operation) ||
            !grant.workspaceIds.includes(trainingInputTarget.workspaceId) || !callbackIsCurrent(initialReadFence, true)) {
          fail(response, 403, "headless.forbidden"); return;
        }
        readBody = parsed.request;
      }
      if (trainingProgress || trainingReview) {
        if (initialGrant.planReview !== true || !callbackIsCurrent(initialReadFence, true)) {fail(response, 403, "headless.forbidden"); return;}
        if (!dependencies.planReview) {fail(response, 400, "headless.unsupported-operation"); return;}
        const decode = trainingReview ? readHeadlessTrainingCompletionRequest : readHeadlessTrainingTaskReadRequest;
        const parsed = decode(body, dependencies.planReview.hostIncarnationId);
        if (!parsed.ok) {fail(response, errorStatus(parsed.code), parsed.code); return;}
        const proof = decode(parsed.request, dependencies.planReview.hostIncarnationId);
        if (!proof.ok) {fail(response, 400, "headless.invalid-request"); return;}
        trainingTarget = proof.request.input;
        trainingCompletion = proof.request.operation === "models.review-training";
        const grant = await currentGrant();
        if (!grant || grant.planReview !== true || !grant.operations.includes(proof.request.operation) ||
            !grant.workspaceIds.includes(trainingTarget.workspaceId) || !callbackIsCurrent(initialReadFence, true)) {
          fail(response, 403, "headless.forbidden"); return;
        }
        readBody = parsed.request;
      }
      if (modelReview) {
        if (initialGrant.planReview !== true || !callbackIsCurrent(initialReadFence, true)) {fail(response, 403, "headless.forbidden"); return;}
        if (!dependencies.planReview) {fail(response, 400, "headless.unsupported-operation"); return;}
        const parsed = readHeadlessModelDownloadReviewRequest(body, dependencies.planReview.hostIncarnationId);
        if (!parsed.ok) {fail(response, errorStatus(parsed.code), parsed.code); return;}
        modelReviewTarget = parsed.request.input;
        const grant = await currentGrant();
        if (!grant || grant.planReview !== true || !grant.operations.includes("models.review-download") ||
            !grant.workspaceIds.includes(modelReviewTarget.workspaceId) || !callbackIsCurrent(initialReadFence, true)) {
          fail(response, 403, "headless.forbidden"); return;
        }
        readBody = parsed.request;
      }
      const sourceRead = !!body && typeof body === "object" && "operation" in body && body.operation === "models.preview-source";
      if (sourceRead && (initialGrant.planReview !== true || initialGrant.modelSourceRead !== true || !grantIsCurrent(initialGrant, true))) {
        fail(response, 403, "headless.forbidden"); return;
      }
      const readCurrent = () => admitting() && !response.destroyed && !response.writableEnded &&
        (!(modelReview || trainingProgress || trainingReview || trainingInputs) || callbackIsCurrent(initialReadFence, true));
      result = await dependencies.read(readBody, async () => {
        const grant = await currentGrant();
        return grant && readCurrent() ? {...grant, isReadCurrent: readCurrent} : undefined;
      });
      if (trainingInputTarget) result = readHeadlessModelTrainingInputsResult(result, trainingInputTarget);
      if (modelReviewTarget) result = readHeadlessModelDownloadReviewResult(result, modelReviewTarget);
      if (trainingTarget) result = trainingCompletion ? readHeadlessTrainingCompletionResult(result, trainingTarget)
        : readHeadlessTrainingTaskReadResult(result, trainingTarget);
    }
    const finalGrant = await currentGrant();
    if (!admitting() || response.destroyed) return;
    if (!finalGrant || !grantIsCurrent(finalGrant, requiresFence) || (modelReviewTarget || trainingTarget || trainingInputTarget) && !callbackIsCurrent(initialReadFence, true)) {
      fail(response, 403, "headless.forbidden");
      return;
    }
    send(response, result.ok ? 200 : errorStatus(result.code), result);
  }

  await new Promise<void>((resolve, reject) => {
    const onError = () => reject(new Error("The desktop connector could not open its loopback listener."));
    server.once("error", onError);
    server.listen(0, LOOPBACK, () => {
      server.off("error", onError);
      server.on("error", () => { void close().catch(() => {}); });
      const address = server.address();
      if (address && typeof address === "object" && address.address === LOOPBACK) {
        port = address.port;
        resolve();
      } else {
        void close().catch(() => {});
        onError();
      }
    });
  });
  return { endpoint: `https://${LOOPBACK}:${port}`, fingerprint, close };
}

function sameScope(left: DesktopHeadlessAuthoringWireGrant, right: DesktopHeadlessAuthoringWireGrant): boolean {
  const equal = <T>(a: readonly T[], b: readonly T[]) =>
    a.length === b.length && a.every((value) => b.includes(value)) && b.every((value) => a.includes(value));
  return equal(left.workspaceIds, right.workspaceIds) && equal(left.operations, right.operations) &&
    equal(left.authoring ?? [], right.authoring ?? []) && left.conversation === right.conversation &&
    left.presentation === right.presentation && left.planReview === right.planReview;
}

function hasHeader(request: IncomingMessage, name: string): boolean {
  return request.headersDistinct[name] !== undefined;
}

function uniqueHeader(request: IncomingMessage, name: string): string | undefined {
  const values = request.headersDistinct[name];
  return values?.length === 1 ? values[0] : undefined;
}

async function decodeRequest(request: IncomingMessage, length: number): Promise<unknown> {
  const bytes = Buffer.allocUnsafe(length);
  let offset = 0;
  try {
    for await (const chunk of request) {
      if (!Buffer.isBuffer(chunk) || offset + chunk.length > length) return undefined;
      offset += chunk.copy(bytes, offset);
    }
    if (offset !== length) return undefined;
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    const parsed: unknown = JSON.parse(text);
    // Compact JSON from the official adapter only; duplicate object names,
    // leading/trailing input and noncanonical encodings cannot round trip.
    return JSON.stringify(parsed) === text ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function isPairRequest(value: unknown): value is { readonly pairingCode: string } {
  return typeof value === "object" && value !== null && Object.keys(value).length === 1 &&
    "pairingCode" in value && typeof value.pairingCode === "string" && value.pairingCode.length === 43;
}

function errorStatus(code: Extract<HeadlessReadResult | HeadlessAuthoringWireResult | HeadlessApprovedTurnResult | HeadlessPlanStepResult |
  HeadlessPlanReviewAgentResult, { ok: false }>["code"]): number {
  switch (code) {
    case "headless.forbidden": return 403;
    case "headless.not-found": return 404;
    case "headless.host-changed": case "headless.stale": case "headless.stale-revision": case "headless.idempotency-conflict": case "headless.source-not-ready": return 409;
    case "headless.idempotency-expired": case "headless.plan-expired": return 410;
    case "headless.unavailable": case "headless.operation-unconfirmed": case "headless.operation-capacity": case "headless.not-started": return 503;
    case "headless.result-too-large": return 413;
    default: return 400;
  }
}

function grantIsCurrent(grant: DesktopHeadlessAuthoringWireGrant, required = false): boolean {
  return callbackIsCurrent(grant.isCurrent, required);
}
function callbackIsCurrent(check: unknown, required = false): boolean {
  try {
    if (check === undefined) return !required;
    if (typeof check !== "function") return false;
    const value: unknown = check();
    if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
    return value === true;
  } catch {return false;}
}

function presentationIsCurrent(grant: DesktopHeadlessAuthoringWireGrant): boolean {
  return grant.presentation === true && grant.isPresentationCurrent?.() === true;
}

function fail(response: ServerResponse, status: number, code: string): void {
  send(response, status, { ok: false, code });
}

function send(response: ServerResponse, status: number, payload: unknown): void {
  if (response.destroyed || response.headersSent) return;
  let body = JSON.stringify(payload);
  if (Buffer.byteLength(body) > MAX_RESPONSE_BYTES) {
    status = 413;
    body = '{"ok":false,"code":"headless.result-too-large"}';
  }
  response.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Connection": "close",
  });
  response.end(body);
}
