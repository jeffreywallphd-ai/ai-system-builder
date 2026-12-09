import type {
  CancelPythonRuntimeTaskResult,
  PythonRuntimeTaskStatusResult,
  PythonRuntimeCapabilitiesResult,
  PythonRuntimeHealthCheckResult,
  PythonRuntimeModelStatusResult,
  StartPythonRuntimeTaskRequest,
  StartPythonRuntimeTaskResult,
  PythonRuntimeUnloadModelsResult,
} from "../../../../contracts/runtime";
import type { CompletedModelDownload } from "../../../../application/ports/model";
import {normalizeModelDownloadRevision} from "../../../../contracts/model";
import {captureModelManifestPayload, captureManifestExpectation, readVerifiedManifestDigest, capturePassiveModelData, type RuntimeModelDownloadManifest} from "./modelDownloadManifest";
import { randomUUID } from "node:crypto";
import { lstat, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

import {
  mapCancelTaskResponse,
  mapCapabilitiesResponseFromHttpPayload,
  mapHealthResponseFromHttpPayload,
  mapModelStatusResponseFromHttpPayload,
  mapStartTaskRequest,
  mapStartTaskResponse,
  mapTaskStatusResponse,
  mapUnloadModelsResponseFromHttpPayload,
} from "../protocol/pythonRuntimeHttpProtocol";
import { normalizePythonRuntimeLoopbackBaseUrl } from "../config/pythonRuntimeEndpoint";
import { PYTHON_RUNTIME_TASK_TIMEOUTS } from "../pythonRuntimeTaskTimeoutPolicy";
import {MODEL_SOURCE_IDENTITY_CAPABILITY, captureModelSourceProbeInput, captureModelSourceRuntime,
  readModelSourceIdentityEnvelope, type ModelSourceIdentityProbe, type ModelSourceIdentityProbeInput} from "./modelSourceIdentity";
import {types} from "node:util";
import {MODEL_SOURCE_SESSION_CAPABILITY, MODEL_SOURCE_COMPLETION_CAPABILITY, createCapturedModelSourceTaskSession, type ModelSourceTaskSession} from "./modelSourceTaskSession";
import {ORIGINAL_TRAINING_CAPABILITY, captureTrainingProfile, type OriginalTrainingChannel,
  type OriginalTrainingProfile} from "./approvedTrainingTaskSession";
import {ORIGINAL_CONVERSATION_CAPABILITY, ORIGINAL_CONVERSATION_DATA_BYTES, createOriginalConversationTaskSession,
  type OriginalConversationTaskSession} from "./originalConversationTaskSession";
import {ORIGINAL_CONTEXT_CAPABILITY, ORIGINAL_CONTEXT_DATA_BYTES, createOriginalContextTaskSession,
  type OriginalContextTaskSession} from "./originalContextTaskSession";

import {ORIGINAL_VALIDATION_CAPABILITY, ORIGINAL_VALIDATION_DATA_BYTES, createOriginalValidationTaskSession,
  type OriginalValidationTaskSession} from "./originalValidationTaskSession";
import {ORIGINAL_MODEL_DOWNLOAD_CAPABILITY, ORIGINAL_MODEL_DOWNLOAD_DATA_BYTES, createOriginalModelDownloadTaskSession,
  type OriginalModelDownloadTaskSession} from "./originalModelDownloadTaskSession";

import {ORIGINAL_ORDINARY_TRAINING_CAPABILITY, ORIGINAL_ORDINARY_TRAINING_DATA_BYTES, createOriginalOrdinaryTrainingTaskSession,
  type OriginalOrdinaryTrainingTaskSession} from "./originalOrdinaryTrainingTaskSession";

import {ORIGINAL_DATASET_CAPABILITY, ORIGINAL_DATASET_DATA_BYTES, createOriginalDatasetTaskSession,
  type OriginalDatasetTaskSession} from "./originalDatasetTaskSession";

export interface PythonRuntimeHttpClient {
  captureOriginalDatasetTaskSession?(beforeStart?: () => void): Promise<OriginalDatasetTaskSession>;
  captureOriginalOrdinaryTrainingTaskSession?(beforeStart?: () => void): Promise<OriginalOrdinaryTrainingTaskSession>;
  captureOriginalModelDownloadTaskSession?(beforeStart?: () => void): Promise<OriginalModelDownloadTaskSession>;
  captureOriginalValidationTaskSession?(beforeStart?: () => void): Promise<OriginalValidationTaskSession>;
  /** Optional for legacy structural adapters; the current factory implements it. */
  captureOriginalContextTaskSession?(beforeStart?: () => void): Promise<OriginalContextTaskSession>;
  captureOriginalConversationTaskSession(beforeStart?: () => void): Promise<OriginalConversationTaskSession>;
  captureOriginalTrainingChannel(profile: OriginalTrainingProfile,
    retirementProtocol?: "original-exit-ready-v1"): Promise<OriginalTrainingChannel>;
  /** Private read-only metadata session; requires an already captured owned launch. */
  captureModelSourceIdentityProbe(): Promise<ModelSourceIdentityProbe>;
  /** Private captured receiver transport; generic JSON Model requests cannot invoke it. */
  captureModelSourceTaskSession(completionProtocol?: "original-completion-v1" | "prefer-original-completion-v1"): Promise<ModelSourceTaskSession>;
  getHealthStatus(): Promise<PythonRuntimeHealthCheckResult>;
  getCapabilities(): Promise<PythonRuntimeCapabilitiesResult>;
  ensureModelDownloaded(request: {
    provider: "transformers";
    modelId: string;
    revision?: string;
    sourceManifest?: RuntimeModelDownloadManifest;
    inferenceMode?: string;
    taskTags?: string[];
    artifactForm?: string;
  }): Promise<{
    provider: "transformers";
    modelId: string;
    revision?: string;
    verifiedManifestDigest?: string;
    downloaded: boolean;
    fromCache: boolean;
    localPath?: string;
  }>;
  resolveModelDownloadTaskResult(
    payload: unknown,
    expectedManifest?: RuntimeModelDownloadManifest,
  ): Promise<CompletedModelDownload>;
  getModelStatus(): Promise<PythonRuntimeModelStatusResult>;
  unloadModels(): Promise<PythonRuntimeUnloadModelsResult>;
  startTask(
    request: StartPythonRuntimeTaskRequest,
  ): Promise<StartPythonRuntimeTaskResult>;
  readTaskStatus(requestId: string): Promise<PythonRuntimeTaskStatusResult>;
  cancelTask(requestId: string): Promise<CancelPythonRuntimeTaskResult>;
}

/** Explicit pre-issue compatibility outcome; every other failure stays closed. */
export class OriginalConversationCapabilityUnavailable extends Error {
  public constructor() {super("The owned runtime does not support original conversation completion.");}
}

export class OriginalContextCapabilityUnavailable extends Error {
  public constructor() {super("The owned runtime does not support original Context completion.");}
}

export class OriginalValidationCapabilityUnavailable extends Error {
  public constructor() {super("The owned runtime does not support original validation completion.");}
}

export class OriginalDatasetCapabilityUnavailable extends Error {
  public constructor() {super("The owned runtime does not support original Dataset preparation completion.");}
}

export class OriginalOrdinaryTrainingCapabilityUnavailable extends Error {
  public constructor() {super("The owned runtime does not support original ordinary-training completion.");}
}

export class OriginalModelDownloadCapabilityUnavailable extends Error {
  public constructor() {super("The owned runtime does not support original ordinary-download completion.");}
}

export interface CreatePythonRuntimeHttpClientOptions {
  baseUrl: string;
  authorizationToken?: string;
  authorizationTokenProvider?: () => string;
  /** Private managed-foundation guard. Capture and recheck the same owned launch. */
  captureProcessOwnership?: () => (() => void);
  fetchImplementation?: typeof fetch;
  defaultTaskTimeoutMs?: number;
  transportRequestTimeoutMs?: number;
  modelDownloadTimeoutMs?: number;
  modelDownloadPollIntervalMs?: number;
  environment?: NodeJS.ProcessEnv;
}

function captureManifestPayloadForTraining(raw: unknown): string {
  const body = JSON.stringify(capturePassiveModelData(raw));
  if (Buffer.byteLength(body, "utf8") > 128 * 1024) throw new Error("Original training request is too large.");
  return body;
}

async function parseJsonResponseSafe(
  response: Response,
): Promise<unknown | undefined> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

function throwNonJsonResponseError(endpoint: string, status: number): never {
  throw new Error(
    `Python runtime request failed for ${endpoint} with status ${status} and invalid JSON response body.`,
  );
}

function mapRuntimeResponsePayload<T>(
  endpoint: string,
  response: Response,
  payload: unknown | undefined,
  mapper: (value: unknown) => T,
): T {
  if (payload === undefined) {
    return throwNonJsonResponseError(endpoint, response.status);
  }

  try {
    return mapper(payload);
  } catch {
    if (!response.ok) {
      throw new Error(
        `Python runtime request failed for ${endpoint} with status ${response.status} and invalid structured payload.`,
      );
    }

    throw new Error(
      `Python runtime request failed for ${endpoint} with invalid JSON response body.`,
    );
  }
}

export function resolveConfiguredModelCacheRoot(
  environment: NodeJS.ProcessEnv,
): string {
  const configured =
    environment.HF_HUB_CACHE?.trim() || environment.HUGGINGFACE_HUB_CACHE?.trim() || environment.TRANSFORMERS_CACHE?.trim();
  if (configured) {
    if (!path.isAbsolute(configured)) {
      throw new TypeError("Python runtime model cache root must be absolute.");
    }
    return path.resolve(configured);
  }
  const hfHome = environment.HF_HOME?.trim();
  if (hfHome) {
    if (!path.isAbsolute(hfHome)) {
      throw new TypeError("Python runtime Hugging Face home must be absolute.");
    }
    return path.resolve(hfHome, "hub");
  }
  return path.join(homedir(), ".cache", "huggingface", "hub");
}

async function resolveModelCacheHandle(
  cacheRoot: string,
  modelHandle: string,
  assertCurrent: () => void = () => {},
): Promise<string> {
  if (
    modelHandle.length > 1_024 ||
    modelHandle.includes("\\") ||
    path.posix.isAbsolute(modelHandle)
  ) {
    throw new TypeError(
      "Python runtime returned an invalid model cache handle.",
    );
  }
  const segments = modelHandle.split("/");
  if (
    segments.length < 3 ||
    segments.some(
      (segment) =>
        !segment ||
        segment === "." ||
        segment === ".." ||
        !/^[A-Za-z0-9._-]+$/.test(segment),
    )
  ) {
    throw new TypeError(
      "Python runtime returned an invalid model cache handle.",
    );
  }
  const rootStats = await lstat(cacheRoot);
  assertCurrent();
  if (rootStats.isSymbolicLink() || !rootStats.isDirectory()) {
    throw new TypeError("Python runtime model cache root is invalid.");
  }
  const canonicalRoot = await realpath(cacheRoot);
  assertCurrent();
  let candidate = canonicalRoot;
  for (const segment of segments) {
    candidate = path.join(candidate, segment);
    const stats = await lstat(candidate);
    assertCurrent();
    if (stats.isSymbolicLink() || !stats.isDirectory()) {
      throw new TypeError("Python runtime model cache handle is invalid.");
    }
    candidate = await realpath(candidate);
    assertCurrent();
    const relativeCandidate = path.relative(canonicalRoot, candidate);
    if (
      relativeCandidate.startsWith("..") ||
      path.isAbsolute(relativeCandidate)
    ) {
      throw new TypeError(
        "Python runtime model cache handle escaped its root.",
      );
    }
  }
  return candidate;
}

async function mapModelDownloadPayload(
  endpoint: string,
  payload: unknown,
  cacheRoot: string,
  assertCurrent: () => void = () => {},
  expectedManifest?: {readonly modelId: string; readonly revision: string; readonly manifestDigest: string},
) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error(
      `Python runtime request failed for ${endpoint} with invalid structured payload.`,
    );
  }

  const record = payload as Record<string, unknown>;
  if (
    record.provider !== "transformers" ||
    typeof record.modelId !== "string" ||
    typeof record.modelHandle !== "string" ||
    "localPath" in record
  ) {
    throw new Error(
      `Python runtime request failed for ${endpoint} with invalid structured payload.`,
    );
  }

  const revision = normalizeModelDownloadRevision(record.revision);
  const verifiedManifestDigest = readVerifiedManifestDigest(record.verifiedManifestDigest);
  if (expectedManifest && (record.modelId !== expectedManifest.modelId || revision !== expectedManifest.revision ||
      verifiedManifestDigest !== expectedManifest.manifestDigest ||
      record.modelHandle !== `models--${expectedManifest.modelId.replace("/", "--")}/snapshots/${expectedManifest.revision}`))
    throw new Error("The selected model files could not be verified.");
  const modelId = record.modelId, downloaded = record.downloaded === true, fromCache = record.fromCache === true;
  const localPath = await resolveModelCacheHandle(
    cacheRoot,
    record.modelHandle,
    assertCurrent,
  );
  assertCurrent();
  return {
    provider: "transformers" as const,
    modelId,
    ...(revision === undefined ? {} : {revision}),
    ...(verifiedManifestDigest === undefined ? {} : {verifiedManifestDigest}),
    downloaded,
    fromCache,
    localPath,
  };
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

const RUNTIME_REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;
const HUGGING_FACE_MODEL_ID_PATTERN =
  /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}\/[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/;

function assertRuntimeRequestId(requestId: string): void {
  if (!RUNTIME_REQUEST_ID_PATTERN.test(requestId)) {
    throw new TypeError("Python runtime task identifier is invalid.");
  }
}

function assertHuggingFaceModelId(modelId: string): void {
  if (modelId.length > 193 || !HUGGING_FACE_MODEL_ID_PATTERN.test(modelId)) {
    throw new TypeError(
      "Python runtime model identifier must use the canonical owner/model format.",
    );
  }
}

function summarizeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function readErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") {
    return undefined;
  }

  const code = (error as { code?: unknown }).code;
  if (typeof code === "string" && code.length > 0) {
    return code;
  }

  const cause = (error as { cause?: unknown }).cause;
  if (!cause || typeof cause !== "object") {
    return undefined;
  }

  const causeCode = (cause as { code?: unknown }).code;
  return typeof causeCode === "string" && causeCode.length > 0
    ? causeCode
    : undefined;
}

function isRecoverableRuntimePollError(error: unknown): boolean {
  const message = summarizeError(error).toLowerCase();
  const code = readErrorCode(error);

  return (
    message.includes("fetch failed") ||
    message.includes("network") ||
    message.includes("terminated") ||
    code?.startsWith("UND_ERR_") === true ||
    code === "ECONNRESET" ||
    code === "ECONNREFUSED" ||
    code === "ETIMEDOUT" ||
    code === "EPIPE" ||
    code === "EAI_AGAIN"
  );
}

export function createPythonRuntimeHttpClient(
  options: CreatePythonRuntimeHttpClientOptions,
): PythonRuntimeHttpClient {
  const fetcher = options.fetchImplementation ?? fetch;
  const captureOwnership = options.captureProcessOwnership;
  const modelCacheRoot = resolveConfiguredModelCacheRoot(
    options.environment ?? process.env,
  );
  const baseUrl = normalizePythonRuntimeLoopbackBaseUrl(options.baseUrl);
  const defaultTaskTimeoutMs = Math.min(
    Math.max(options.defaultTaskTimeoutMs ?? 120_000, 1_000),
    24 * 60 * 60 * 1_000,
  );
  const transportRequestTimeoutMs = Math.min(
    Math.max(options.transportRequestTimeoutMs ?? 30_000, 100),
    120_000,
  );
  const modelDownloadTimeoutMs = Math.min(
    Math.max(
      options.modelDownloadTimeoutMs ??
        PYTHON_RUNTIME_TASK_TIMEOUTS.modelDownload,
      1_000,
    ),
    PYTHON_RUNTIME_TASK_TIMEOUTS.modelDownload,
  );
  const modelDownloadPollIntervalMs = Math.min(
    Math.max(options.modelDownloadPollIntervalMs ?? 2_000, 10),
    10_000,
  );
  const authenticatedFetch = async (
    endpoint: string,
    diagnosticEndpoint: string,
    init: RequestInit,
    requiredOwnership?: () => void,
    beforeDispatch?: () => void,
    maximumOwnedResponseBytes = 64 * 1024,
  ): Promise<{ response: Response; payload: unknown; assertOwnedProcess: () => void }> => {
    const owned = captureOwnership?.() ?? (() => {});
    const assertOwnedProcess = () => {owned(); requiredOwnership?.();};
    assertOwnedProcess();
    const authorizationToken = (
      options.authorizationTokenProvider?.() ?? options.authorizationToken
    )?.trim();
    if (!authorizationToken || authorizationToken.length < 32) {
      throw new Error("Python runtime launch authentication is unavailable.");
    }
    assertOwnedProcess();
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      transportRequestTimeoutMs,
    );
    try {
      // The start fence runs after token/header preparation, immediately before
      // physical dispatch. It is NOT re-applied to discard an accepted reply.
      beforeDispatch?.();
      const response = await fetcher(`${baseUrl}${endpoint}`, {
        ...init,
        headers: {
          ...(init.headers as Readonly<Record<string, string>> | undefined),
          authorization: `Bearer ${authorizationToken}`,
        },
        signal: controller.signal,
      });
      assertOwnedProcess();
      let payload: unknown;
      if (endpoint === "/models/source-identity" || requiredOwnership) {
        const reader = response.body?.getReader();
        if (!reader) throw new Error("The model receiver identity could not be confirmed.");
        const chunks: Uint8Array[] = []; let bytes = 0;
        try {
          for (;;) {
            assertOwnedProcess(); const next = await reader.read(); assertOwnedProcess();
            if (next.done) break;
            bytes += next.value.byteLength;
            if (bytes > maximumOwnedResponseBytes) throw new Error("The model receiver identity could not be confirmed.");
            chunks.push(new Uint8Array(next.value));
          }
          payload = JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(Buffer.concat(chunks)));
        } catch {
          try {await reader.cancel();} catch { /* No new metadata/effect permission. */ }
          throw new Error("The model receiver identity could not be confirmed.");
        } finally {reader.releaseLock();}
      } else payload = await parseJsonResponseSafe(response);
      assertOwnedProcess();
      return { response, payload, assertOwnedProcess };
    } catch (error) {
      if (controller.signal.aborted) {
        throw new Error(
          `Python runtime request timed out for ${diagnosticEndpoint}.`,
        );
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  };

  return {
    async captureOriginalTrainingChannel(rawProfile, retirementProtocol) {
      const receiver = this, originalHealth = this.getHealthStatus, originalCapabilities = this.getCapabilities;
      if (retirementProtocol !== undefined && retirementProtocol !== "original-exit-ready-v1")
        throw new Error("Original training retirement protocol is unavailable.");
      const profile = captureTrainingProfile(rawProfile);
      if (!captureOwnership) throw new Error("Original training process ownership is unavailable.");
      const original = captureOwnership();
      if (typeof original !== "function") throw new Error("Original training process ownership is unavailable.");
      const current = () => {
        const result: unknown = original();
        if (types.isPromise(result)) void Promise.prototype.then.call(result, undefined, () => {});
        if (result !== undefined) throw new Error("Original training process ownership is unavailable.");
      };
      current(); const health = await originalHealth.call(receiver); current();
      if (!health.healthy || health.status.status !== "ready") throw new Error("Original training runtime is unavailable.");
      const runtime = captureModelSourceRuntime({runtimeId: health.status.runtimeId, workerStartedAt: health.status.workerStartedAt});
      const capabilities = await originalCapabilities.call(receiver); current();
      const requiredCapability = retirementProtocol === "original-exit-ready-v1"
        ? "train-model.original-exit-ready-v1" : ORIGINAL_TRAINING_CAPABILITY;
      if (capabilities.runtimeId !== runtime.runtimeId || !capabilities.capabilities.includes(requiredCapability))
        throw new Error("Original training runtime is unavailable.");
      const identity = Object.freeze({...runtime, ...profile});
      return Object.freeze({identity, assertCurrent: current, async send(endpoint: string, body: unknown, dispatch?: () => void) {
        if (!/^\/training\/original\/(?:prepare|[a-f0-9-]{36}\/(?:seal|start|read|cancel|settle|output-read|output-ack))$/.test(endpoint))
          if (!(retirementProtocol === "original-exit-ready-v1" && /^\/training\/original\/[a-f0-9-]{36}\/exit-ready$/.test(endpoint)))
            throw new Error("Original training operation is unavailable.");
        if (retirementProtocol === "original-exit-ready-v1" && endpoint.endsWith("/settle"))
          throw new Error("Original training operation is unavailable.");
        const captured = captureManifestPayloadForTraining(body);
        current(); const result = await authenticatedFetch(endpoint, "/training/original/:operation",
          {method: "POST", headers: {"content-type": "application/json"}, body: captured}, current, dispatch,
          endpoint.endsWith("/output-read") || endpoint.endsWith("/output-ack") ? 128 * 1024 : 64 * 1024);
        current(); result.assertOwnedProcess();
        if (!result.response.ok) throw new Error("Original training operation could not be confirmed.");
        return result.payload;
      }});
    },
    async captureOriginalConversationTaskSession(beforeStart) {
      if (beforeStart !== undefined && (typeof beforeStart !== "function" || types.isProxy(beforeStart)))
        throw new Error("Original generation admission is unavailable.");
      if (!captureOwnership) throw new Error("Original generation process ownership is unavailable.");
      const original = captureOwnership();
      if (typeof original !== "function") throw new Error("Original generation process ownership is unavailable.");
      const current = () => {
        const value: unknown = original();
        if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
        if (value !== undefined) throw new Error("Original generation process ownership is unavailable.");
      };
      current(); const health = await this.getHealthStatus(); current();
      if (!health.healthy || health.status.status !== "ready") throw new Error("Original generation runtime is unavailable.");
      const runtime = captureModelSourceRuntime({runtimeId: health.status.runtimeId, workerStartedAt: health.status.workerStartedAt});
      const capabilities = await this.getCapabilities(); current();
      if (capabilities.runtimeId !== runtime.runtimeId)
        throw new Error("Original generation runtime is unavailable.");
      if (!capabilities.capabilities.includes(ORIGINAL_CONVERSATION_CAPABILITY)) throw new OriginalConversationCapabilityUnavailable();
      return createOriginalConversationTaskSession(runtime, current, async (endpoint, body, onDispatch) => {
        const result = await authenticatedFetch(endpoint, endpoint === "/tasks/start" ? endpoint : "/tasks/:requestId/conversation/:operation",
          {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify(body)}, current,
          endpoint === "/tasks/start" ? () => {
            current(); const result: unknown = beforeStart?.();
            if (types.isPromise(result)) void Promise.prototype.then.call(result, undefined, () => {});
            if (result !== undefined || typeof onDispatch !== "function") throw new Error("Original generation admission is unavailable.");
            current(); onDispatch();
          } : undefined, ORIGINAL_CONVERSATION_DATA_BYTES);
        result.assertOwnedProcess(); current();
        return {ok: result.response.ok, payload: result.payload};
      });
    },
    async captureOriginalContextTaskSession(beforeStart) {
      if (beforeStart !== undefined && (typeof beforeStart !== "function" || types.isProxy(beforeStart)))
        throw new Error("Original Context admission is unavailable.");
      if (!captureOwnership) throw new Error("Original Context process ownership is unavailable.");
      const receiver = this;
      const healthDescriptor = Object.getOwnPropertyDescriptor(receiver, "getHealthStatus");
      const capabilitiesDescriptor = Object.getOwnPropertyDescriptor(receiver, "getCapabilities");
      if (!healthDescriptor || !("value" in healthDescriptor) || typeof healthDescriptor.value !== "function" || types.isProxy(healthDescriptor.value) ||
          !capabilitiesDescriptor || !("value" in capabilitiesDescriptor) || typeof capabilitiesDescriptor.value !== "function" || types.isProxy(capabilitiesDescriptor.value))
        throw new Error("Original Context runtime methods are unavailable.");
      const healthMethod = healthDescriptor.value as () => Promise<PythonRuntimeHealthCheckResult>;
      const capabilitiesMethod = capabilitiesDescriptor.value as () => Promise<PythonRuntimeCapabilitiesResult>;
      const original = captureOwnership();
      if (typeof original !== "function" || types.isProxy(original)) throw new Error("Original Context process ownership is unavailable.");
      const current = () => {
        const value: unknown = original();
        if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
        if (value !== undefined) throw new Error("Original Context process ownership is unavailable.");
      };
      current(); const health = await healthMethod.call(receiver); current();
      if (!health.healthy || health.status.status !== "ready") throw new Error("Original Context runtime is unavailable.");
      const runtime = captureModelSourceRuntime({runtimeId: health.status.runtimeId, workerStartedAt: health.status.workerStartedAt});
      const capabilities = await capabilitiesMethod.call(receiver); current();
      if (capabilities.runtimeId !== runtime.runtimeId) throw new Error("Original Context runtime is unavailable.");
      if (!capabilities.capabilities.includes(ORIGINAL_CONTEXT_CAPABILITY)) throw new OriginalContextCapabilityUnavailable();
      return createOriginalContextTaskSession(runtime, current, async (endpoint, body, onDispatch) => {
        if (endpoint !== "/tasks/start" && !/^\/tasks\/[A-Za-z0-9._:-]{1,128}\/context\/(?:read|cancel|completion)$/.test(endpoint))
          throw new Error("Original Context operation is unavailable.");
        const result = await authenticatedFetch(endpoint, endpoint === "/tasks/start" ? endpoint : "/tasks/:requestId/context/:operation",
          {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify(body)}, current,
          endpoint === "/tasks/start" ? () => {
            current(); const result: unknown = beforeStart?.();
            if (types.isPromise(result)) void Promise.prototype.then.call(result, undefined, () => {});
            if (result !== undefined || typeof onDispatch !== "function") throw new Error("Original Context admission is unavailable.");
            current(); onDispatch();
          } : undefined, endpoint.endsWith("/read") ? ORIGINAL_CONTEXT_DATA_BYTES : 4096);
        result.assertOwnedProcess(); current();
        return {ok: result.response.ok, payload: result.payload};
      });
    },
    async captureOriginalValidationTaskSession(beforeStart) {
      if (beforeStart !== undefined && (typeof beforeStart !== "function" || types.isProxy(beforeStart)))
        throw new Error("Original Validation admission is unavailable.");
      if (!captureOwnership) throw new Error("Original Validation process ownership is unavailable.");
      const receiver = this;
      const healthDescriptor = Object.getOwnPropertyDescriptor(receiver, "getHealthStatus");
      const capabilitiesDescriptor = Object.getOwnPropertyDescriptor(receiver, "getCapabilities");
      if (!healthDescriptor || !("value" in healthDescriptor) || typeof healthDescriptor.value !== "function" || types.isProxy(healthDescriptor.value) ||
          !capabilitiesDescriptor || !("value" in capabilitiesDescriptor) || typeof capabilitiesDescriptor.value !== "function" || types.isProxy(capabilitiesDescriptor.value))
        throw new Error("Original Validation runtime methods are unavailable.");
      const healthMethod = healthDescriptor.value as () => Promise<PythonRuntimeHealthCheckResult>;
      const capabilitiesMethod = capabilitiesDescriptor.value as () => Promise<PythonRuntimeCapabilitiesResult>;
      const original = captureOwnership();
      if (typeof original !== "function" || types.isProxy(original)) throw new Error("Original Validation process ownership is unavailable.");
      const current = () => {
        const value: unknown = original();
        if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
        if (value !== undefined) throw new Error("Original Validation process ownership is unavailable.");
      };
      current(); const health = await healthMethod.call(receiver); current();
      if (!health.healthy || health.status.status !== "ready") throw new Error("Original Validation runtime is unavailable.");
      const runtime = captureModelSourceRuntime({runtimeId: health.status.runtimeId, workerStartedAt: health.status.workerStartedAt});
      const capabilities = await capabilitiesMethod.call(receiver); current();
      if (capabilities.runtimeId !== runtime.runtimeId) throw new Error("Original Validation runtime is unavailable.");
      if (!capabilities.capabilities.includes(ORIGINAL_VALIDATION_CAPABILITY)) throw new OriginalValidationCapabilityUnavailable();
      return createOriginalValidationTaskSession(runtime, current, async (endpoint, body, onDispatch) => {
        if (endpoint !== "/tasks/start" && !/^\/tasks\/[A-Za-z0-9._:-]{1,128}\/validation\/(?:read|cancel|completion)$/.test(endpoint))
          throw new Error("Original Validation operation is unavailable.");
        const result = await authenticatedFetch(endpoint, endpoint === "/tasks/start" ? endpoint : "/tasks/:requestId/validation/:operation",
          {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify(body)}, current,
          endpoint === "/tasks/start" ? () => {
            current(); const result: unknown = beforeStart?.();
            if (types.isPromise(result)) void Promise.prototype.then.call(result, undefined, () => {});
            if (result !== undefined || typeof onDispatch !== "function") throw new Error("Original Validation admission is unavailable.");
            current(); onDispatch();
          } : undefined, endpoint.endsWith("/read") ? ORIGINAL_VALIDATION_DATA_BYTES : 4096);
        result.assertOwnedProcess(); current();
        return {ok: result.response.ok, payload: result.payload};
      });
    },
    async captureOriginalModelDownloadTaskSession(beforeStart) {
      if (beforeStart !== undefined && (typeof beforeStart !== "function" || types.isProxy(beforeStart)))
        throw new Error("Original ordinary-download admission is unavailable.");
      if (!captureOwnership) throw new Error("Original ordinary-download process ownership is unavailable.");
      const receiver = this;
      const healthDescriptor = Object.getOwnPropertyDescriptor(receiver, "getHealthStatus");
      const capabilitiesDescriptor = Object.getOwnPropertyDescriptor(receiver, "getCapabilities");
      if (!healthDescriptor || !("value" in healthDescriptor) || typeof healthDescriptor.value !== "function" || types.isProxy(healthDescriptor.value) ||
          !capabilitiesDescriptor || !("value" in capabilitiesDescriptor) || typeof capabilitiesDescriptor.value !== "function" || types.isProxy(capabilitiesDescriptor.value))
        throw new Error("Original ordinary-download runtime methods are unavailable.");
      const healthMethod = healthDescriptor.value as () => Promise<PythonRuntimeHealthCheckResult>;
      const capabilitiesMethod = capabilitiesDescriptor.value as () => Promise<PythonRuntimeCapabilitiesResult>;
      const original = captureOwnership();
      if (typeof original !== "function" || types.isProxy(original)) throw new Error("Original ordinary-download process ownership is unavailable.");
      const current = () => {
        const value: unknown = original();
        if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
        if (value !== undefined) throw new Error("Original ordinary-download process ownership is unavailable.");
      };
      current(); const health = await healthMethod.call(receiver); current();
      if (!health.healthy || health.status.status !== "ready") throw new Error("Original ordinary-download runtime is unavailable.");
      const runtime = captureModelSourceRuntime({runtimeId: health.status.runtimeId, workerStartedAt: health.status.workerStartedAt});
      const capabilities = await capabilitiesMethod.call(receiver); current();
      if (capabilities.runtimeId !== runtime.runtimeId) throw new Error("Original ordinary-download runtime is unavailable.");
      if (!capabilities.capabilities.includes(ORIGINAL_MODEL_DOWNLOAD_CAPABILITY)) throw new OriginalModelDownloadCapabilityUnavailable();
      return createOriginalModelDownloadTaskSession(runtime, current, async (endpoint, body, onDispatch) => {
        if (endpoint !== "/tasks/start" && !/^\/tasks\/[A-Za-z0-9._:-]{1,128}\/download\/(?:read|cancel|completion)$/.test(endpoint))
          throw new Error("Original ordinary-download operation is unavailable.");
        const result = await authenticatedFetch(endpoint, endpoint === "/tasks/start" ? endpoint : "/tasks/:requestId/download/:operation",
          {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify(body)}, current,
          endpoint === "/tasks/start" ? () => {
            current(); const result: unknown = beforeStart?.();
            if (types.isPromise(result)) void Promise.prototype.then.call(result, undefined, () => {});
            if (result !== undefined || typeof onDispatch !== "function") throw new Error("Original ordinary-download admission is unavailable.");
            current(); onDispatch();
          } : undefined, endpoint.endsWith("/read") ? ORIGINAL_MODEL_DOWNLOAD_DATA_BYTES : 4096);
        result.assertOwnedProcess(); current();
        return {ok: result.response.ok, payload: result.payload};
      });
    },
    async captureOriginalDatasetTaskSession(beforeStart) {
      if (beforeStart !== undefined && (typeof beforeStart !== "function" || types.isProxy(beforeStart)))
        throw new Error("Original Dataset preparation admission is unavailable.");
      if (!captureOwnership) throw new Error("Original Dataset preparation process ownership is unavailable.");
      const receiver = this;
      const healthDescriptor = Object.getOwnPropertyDescriptor(receiver, "getHealthStatus");
      const capabilitiesDescriptor = Object.getOwnPropertyDescriptor(receiver, "getCapabilities");
      if (!healthDescriptor || !("value" in healthDescriptor) || typeof healthDescriptor.value !== "function" || types.isProxy(healthDescriptor.value) ||
          !capabilitiesDescriptor || !("value" in capabilitiesDescriptor) || typeof capabilitiesDescriptor.value !== "function" || types.isProxy(capabilitiesDescriptor.value))
        throw new Error("Original Dataset preparation runtime methods are unavailable.");
      const healthMethod = healthDescriptor.value as () => Promise<PythonRuntimeHealthCheckResult>;
      const capabilitiesMethod = capabilitiesDescriptor.value as () => Promise<PythonRuntimeCapabilitiesResult>;
      const original = captureOwnership();
      if (typeof original !== "function" || types.isProxy(original)) throw new Error("Original Dataset preparation process ownership is unavailable.");
      const current = () => {
        const value: unknown = original();
        if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
        if (value !== undefined) throw new Error("Original Dataset preparation process ownership is unavailable.");
      };
      current(); const health = await healthMethod.call(receiver); current();
      if (!health.healthy || health.status.status !== "ready") throw new Error("Original Dataset preparation runtime is unavailable.");
      const runtime = captureModelSourceRuntime({runtimeId: health.status.runtimeId, workerStartedAt: health.status.workerStartedAt});
      const capabilities = await capabilitiesMethod.call(receiver); current();
      if (capabilities.runtimeId !== runtime.runtimeId) throw new Error("Original Dataset preparation runtime is unavailable.");
      if (!capabilities.capabilities.includes(ORIGINAL_DATASET_CAPABILITY)) throw new OriginalDatasetCapabilityUnavailable();
      return createOriginalDatasetTaskSession(runtime, current, async (endpoint, body, onDispatch) => {
        if (endpoint !== "/tasks/start" && !/^\/tasks\/[A-Za-z0-9._:-]{1,128}\/dataset\/(?:read|cancel|completion)$/.test(endpoint))
          throw new Error("Original Dataset preparation operation is unavailable.");
        const result = await authenticatedFetch(endpoint, endpoint === "/tasks/start" ? endpoint : "/tasks/:requestId/dataset/:operation",
          {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify(body)}, current,
          endpoint === "/tasks/start" ? () => {
            current(); const result: unknown = beforeStart?.();
            if (types.isPromise(result)) void Promise.prototype.then.call(result, undefined, () => {});
            if (result !== undefined || typeof onDispatch !== "function") throw new Error("Original Dataset preparation admission is unavailable.");
            current(); onDispatch();
          } : undefined, endpoint.endsWith("/read") ? ORIGINAL_DATASET_DATA_BYTES : 4096);
        result.assertOwnedProcess(); current();
        return {ok: result.response.ok, payload: result.payload};
      });
    },
    async captureOriginalOrdinaryTrainingTaskSession(beforeStart) {
      if (beforeStart !== undefined && (typeof beforeStart !== "function" || types.isProxy(beforeStart)))
        throw new Error("Original ordinary-training admission is unavailable.");
      if (!captureOwnership) throw new Error("Original ordinary-training process ownership is unavailable.");
      const receiver = this;
      const healthDescriptor = Object.getOwnPropertyDescriptor(receiver, "getHealthStatus");
      const capabilitiesDescriptor = Object.getOwnPropertyDescriptor(receiver, "getCapabilities");
      if (!healthDescriptor || !("value" in healthDescriptor) || typeof healthDescriptor.value !== "function" || types.isProxy(healthDescriptor.value) ||
          !capabilitiesDescriptor || !("value" in capabilitiesDescriptor) || typeof capabilitiesDescriptor.value !== "function" || types.isProxy(capabilitiesDescriptor.value))
        throw new Error("Original ordinary-training runtime methods are unavailable.");
      const healthMethod = healthDescriptor.value as () => Promise<PythonRuntimeHealthCheckResult>;
      const capabilitiesMethod = capabilitiesDescriptor.value as () => Promise<PythonRuntimeCapabilitiesResult>;
      const original = captureOwnership();
      if (typeof original !== "function" || types.isProxy(original)) throw new Error("Original ordinary-training process ownership is unavailable.");
      const current = () => {
        const value: unknown = original();
        if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
        if (value !== undefined) throw new Error("Original ordinary-training process ownership is unavailable.");
      };
      current(); const health = await healthMethod.call(receiver); current();
      if (!health.healthy || health.status.status !== "ready") throw new Error("Original ordinary-training runtime is unavailable.");
      const runtime = captureModelSourceRuntime({runtimeId: health.status.runtimeId, workerStartedAt: health.status.workerStartedAt});
      const capabilities = await capabilitiesMethod.call(receiver); current();
      if (capabilities.runtimeId !== runtime.runtimeId) throw new Error("Original ordinary-training runtime is unavailable.");
      if (!capabilities.capabilities.includes(ORIGINAL_ORDINARY_TRAINING_CAPABILITY)) throw new OriginalOrdinaryTrainingCapabilityUnavailable();
      return createOriginalOrdinaryTrainingTaskSession(runtime, current, async (endpoint, body, onDispatch) => {
        if (endpoint !== "/tasks/start" && !/^\/tasks\/[A-Za-z0-9._:-]{1,128}\/training\/(?:read|cancel|completion)$/.test(endpoint))
          throw new Error("Original ordinary-training operation is unavailable.");
        const result = await authenticatedFetch(endpoint, endpoint === "/tasks/start" ? endpoint : "/tasks/:requestId/training/:operation",
          {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify(body)}, current,
          endpoint === "/tasks/start" ? () => {
            current(); const result: unknown = beforeStart?.();
            if (types.isPromise(result)) void Promise.prototype.then.call(result, undefined, () => {});
            if (result !== undefined || typeof onDispatch !== "function") throw new Error("Original ordinary-training admission is unavailable.");
            current(); onDispatch();
          } : undefined, endpoint.endsWith("/read") ? ORIGINAL_ORDINARY_TRAINING_DATA_BYTES : 4096);
        result.assertOwnedProcess(); current();
        return {ok: result.response.ok, payload: result.payload};
      });
    },
    async captureModelSourceTaskSession(completionProtocol) {
      if (completionProtocol !== undefined && completionProtocol !== "original-completion-v1" && completionProtocol !== "prefer-original-completion-v1")
        throw new Error("The original model download job could not be confirmed.");
      const identityProbe = await this.captureModelSourceIdentityProbe(), current = identityProbe.assertCurrent;
      current(); const capabilities = await this.getCapabilities(); current();
      if (capabilities.runtimeId !== identityProbe.runtimeId ||
          ["ensure-model-download.exact-revision-v1", "ensure-model-download.source-manifest-v1",
            "ensure-model-download.source-transfer-v1", MODEL_SOURCE_SESSION_CAPABILITY].some(capability => !capabilities.capabilities.includes(capability)))
        throw new Error("The original model download job could not be confirmed.");
      if (completionProtocol === "original-completion-v1" && !capabilities.capabilities.includes(MODEL_SOURCE_COMPLETION_CAPABILITY))
        throw new Error("The original model download job could not be confirmed.");
      return createCapturedModelSourceTaskSession(identityProbe, async (endpoint, init, assertReceiver) => {
        const guard = () => {current(); assertReceiver?.();};
        const result = await authenticatedFetch(endpoint, endpoint.startsWith("/tasks/") ? "/tasks/:requestId/model-source" : endpoint, init, guard);
        result.assertOwnedProcess(); current();
        return {ok: result.response.ok, payload: result.payload};
      }, completionProtocol !== undefined && capabilities.capabilities.includes(MODEL_SOURCE_COMPLETION_CAPABILITY));
    },
    async captureModelSourceIdentityProbe() {
      if (!captureOwnership) throw new Error("The model receiver identity could not be confirmed.");
      const original = captureOwnership();
      if (typeof original !== "function") throw new Error("The model receiver identity could not be confirmed.");
      const current = () => {
        const value: unknown = original();
        if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
        if (value !== undefined) throw new Error("The model receiver identity could not be confirmed.");
      };
      current();
      const health = await this.getHealthStatus(); current();
      if (health.healthy !== true || health.status.status !== "ready") throw new Error("The model receiver identity could not be confirmed.");
      const runtime = captureModelSourceRuntime({runtimeId: health.status.runtimeId, workerStartedAt: health.status.workerStartedAt});
      const capabilities = await this.getCapabilities(); current();
      if (capabilities.runtimeId !== runtime.runtimeId || !capabilities.capabilities.includes(MODEL_SOURCE_IDENTITY_CAPABILITY))
        throw new Error("The model receiver identity could not be confirmed.");
      return Object.freeze({...runtime, assertCurrent: current, inspect: async (raw: ModelSourceIdentityProbeInput) => {
        const input = captureModelSourceProbeInput(raw); current();
        const {response, payload, assertOwnedProcess} = await authenticatedFetch("/models/source-identity", "/models/source-identity",
          {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify({...input, ...runtime})}, current);
        assertOwnedProcess(); current();
        if (!response.ok) throw new Error("The model receiver identity could not be confirmed.");
        return readModelSourceIdentityEnvelope(payload, input, runtime);
      }});
    },
    async getHealthStatus() {
      const { response, payload, assertOwnedProcess } = await authenticatedFetch("/health", "/health", {
        method: "GET",
      });
      assertOwnedProcess();
      return mapRuntimeResponsePayload(
        "/health",
        response,
        payload,
        mapHealthResponseFromHttpPayload,
      );
    },

    async getCapabilities() {
      const { response, payload, assertOwnedProcess } = await authenticatedFetch(
        "/capabilities",
        "/capabilities",
        { method: "GET" },
      );
      assertOwnedProcess();
      return mapRuntimeResponsePayload(
        "/capabilities",
        response,
        payload,
        mapCapabilitiesResponseFromHttpPayload,
      );
    },

    async ensureModelDownloaded(request) {
      const assertCurrent = captureOwnership?.() ?? (() => {});
      assertCurrent();
      const selected = captureModelManifestPayload(request);
      const revision = normalizeModelDownloadRevision(selected.payload.revision);
      const captured = revision === undefined ? selected.payload : structuredClone({...selected.payload, revision});
      assertHuggingFaceModelId(captured.modelId);
      const requestId = `model-download-${randomUUID()}`;
      await this.startTask({
        requestId,
        taskType: "ensure-model-download",
        payload: captured,
        timeoutMs: modelDownloadTimeoutMs,
      });

      assertCurrent();
      const deadline = Date.now() + modelDownloadTimeoutMs;
      let recoverablePollFailureCount = 0;
      while (Date.now() <= deadline) {
        assertCurrent();
        let status: PythonRuntimeTaskStatusResult;
        try {
          status = await this.readTaskStatus(requestId);
          assertCurrent();
        } catch (error) {
          assertCurrent();
          if (!isRecoverableRuntimePollError(error)) {
            throw error;
          }

          recoverablePollFailureCount += 1;
          await delay(modelDownloadPollIntervalMs);
          assertCurrent();
          continue;
        }

        if (status.status === "succeeded") {
          const result = await mapModelDownloadPayload(
            "/tasks/:requestId",
            status.data,
            modelCacheRoot,
            assertCurrent,
            selected.manifest ? {modelId: selected.manifest.source.modelId, revision: selected.manifest.source.revision,
              manifestDigest: selected.manifest.manifestDigest} : undefined,
          );
          assertCurrent();
          if (revision !== undefined && (result.revision !== revision || result.modelId !== captured.modelId))
            throw new Error("Pinned model download revision could not be confirmed.");
          if (selected.manifest && result.verifiedManifestDigest !== selected.manifest.manifestDigest)
            throw new Error("The selected model files could not be verified.");
          return result;
        }
        if (status.status === "failed" || status.status === "cancelled") {
          const message =
            status.error?.message ??
            `Python runtime model download task ended with status ${status.status}.`;
          throw new Error(`Python runtime model download failed: ${message}`);
        }
        await delay(modelDownloadPollIntervalMs);
        assertCurrent();
      }

      assertCurrent();
      await this.cancelTask(requestId).catch(() => undefined);
      assertCurrent();
      throw new Error(
        `Python runtime model download timed out after ${modelDownloadTimeoutMs}ms${
          recoverablePollFailureCount > 0
            ? ` following ${recoverablePollFailureCount} recoverable polling failure(s)`
            : ""
        }.`,
      );
    },

    async resolveModelDownloadTaskResult(payload, expectedManifest) {
      const expected = expectedManifest === undefined ? undefined : captureManifestExpectation(expectedManifest);
      if (!expected && payload && typeof payload === "object" && "verifiedManifestDigest" in payload)
        throw new Error("The model completion requires its accepted source manifest.");
      return mapModelDownloadPayload(
        "/tasks/:requestId",
        payload,
        modelCacheRoot,
        captureOwnership?.() ?? (() => {}),
        expected ? {modelId: expected.source.modelId, revision: expected.source.revision, manifestDigest: expected.manifestDigest} : undefined,
      );
    },

    async getModelStatus() {
      const { response, payload, assertOwnedProcess } = await authenticatedFetch(
        "/models/status",
        "/models/status",
        { method: "GET" },
      );
      assertOwnedProcess();
      return mapRuntimeResponsePayload(
        "/models/status",
        response,
        payload,
        mapModelStatusResponseFromHttpPayload,
      );
    },

    async unloadModels() {
      const { response, payload, assertOwnedProcess } = await authenticatedFetch(
        "/models/unload",
        "/models/unload",
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
          },
        },
      );
      assertOwnedProcess();
      if (
        !response.ok &&
        payload &&
        typeof payload === "object" &&
        "error" in payload
      ) {
        const error = (payload as { error?: { message?: unknown } }).error;
        const message =
          typeof error?.message === "string"
            ? error.message
            : `Python runtime request failed for /models/unload with status ${response.status}.`;
        throw new Error(`Python runtime model unload failed: ${message}`);
      }

      return mapRuntimeResponsePayload(
        "/models/unload",
        response,
        payload,
        mapUnloadModelsResponseFromHttpPayload,
      );
    },
    async startTask(request: StartPythonRuntimeTaskRequest) {
      assertRuntimeRequestId(request.requestId);
      const selection = request.taskType === "ensure-model-download" ? captureModelManifestPayload(request.payload) : {payload: request.payload};
      if (request.taskType === "ensure-model-download") request = {...request, payload: selection.payload};
      const body = request.payload;
      const revision = request.taskType === "ensure-model-download" && body !== null && typeof body === "object" && !Array.isArray(body)
        ? normalizeModelDownloadRevision((body as {revision?: unknown}).revision) : undefined;
      if (revision !== undefined) {
        const assertCurrent = captureOwnership?.() ?? (() => {});
        assertCurrent();
        request = structuredClone(request);
        const capabilities = await this.getCapabilities();
        assertCurrent();
        if (!capabilities.capabilities.includes("ensure-model-download.exact-revision-v1"))
          throw new Error("Exact model version downloads are unavailable for this worker.");
        if (selection.manifest && !capabilities.capabilities.includes("ensure-model-download.source-manifest-v1"))
          throw new Error("Exact model file downloads are unavailable for this worker.");
      }
      const timeoutMs = Math.min(
        Math.max(request.timeoutMs ?? defaultTaskTimeoutMs, 1_000),
        24 * 60 * 60 * 1_000,
      );
      const { response, payload, assertOwnedProcess } = await authenticatedFetch(
        "/tasks/start",
        "/tasks/start",
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
          },
          body: JSON.stringify(mapStartTaskRequest({ ...request, timeoutMs })),
        },
      );
      assertOwnedProcess();
      return mapRuntimeResponsePayload(
        "/tasks/start",
        response,
        payload,
        mapStartTaskResponse,
      );
    },
    async readTaskStatus(requestId: string) {
      assertRuntimeRequestId(requestId);
      const { response, payload, assertOwnedProcess } = await authenticatedFetch(
        `/tasks/${encodeURIComponent(requestId)}`,
        "/tasks/:requestId",
        { method: "GET" },
      );
      assertOwnedProcess();
      return mapRuntimeResponsePayload(
        "/tasks/:requestId",
        response,
        payload,
        mapTaskStatusResponse,
      );
    },
    async cancelTask(requestId: string) {
      assertRuntimeRequestId(requestId);
      const { response, payload, assertOwnedProcess } = await authenticatedFetch(
        `/tasks/${encodeURIComponent(requestId)}/cancel`,
        "/tasks/:requestId/cancel",
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
          },
        },
      );
      assertOwnedProcess();
      return mapRuntimeResponsePayload(
        "/tasks/:requestId/cancel",
        response,
        payload,
        mapCancelTaskResponse,
      );
    },
  };
}
