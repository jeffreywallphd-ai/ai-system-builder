import { createHash, randomUUID } from "node:crypto";
import {types} from "node:util";
import type { Dirent } from "node:fs";
import {
  mkdir,
  readFile,
  readdir,
  stat,
} from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";

import {
  DEFAULT_LIST_MODELS_LIMIT,
  normalizeListModelsRequest,
  normalizeModelInventoryRecord,
  type DeleteModelRecordRequest,
  type DeleteModelRecordResult,
  type ListModelsRequest,
  type ListModelsResult,
  type ModelInventoryRecord,
  type RegisterDownloadedModelRequest,
  type RegisterDownloadedModelResult,
  type RegisterGeneratedModelRequest,
  type RegisterGeneratedModelResult,
  type SaveModelReferenceRequest,
  type SaveModelReferenceResult,
  type UpdateModelRecordRequest,
  type UpdateModelRecordResult,
  type ValidateModelResult,
} from "../../../contracts/model";
import { isWorkspaceId } from "../../../contracts/workspace";
import {isOrganizationId, type OrganizationId} from "../../../contracts/organization";
import type { WorkspaceId } from "../../../contracts/workspace";
import type { ModelRegistryPort, ApplyModelValidationResultRequest, ModelValidationPolicyContext, ModelDownloadRegistrationTarget, RegisterDownloadedModelIfCurrentRequest } from "../../../application/ports/model";
import {buildDownloadedModelRecord, captureDownloadRegistrationTarget, captureDownloadRegistrationWrite, downloadRecordId, unavailableDownloadRegistration} from "./original-download-registration";
import {copyBoundedPassiveData, readStrictPassiveRecord} from "../../../contracts/shared";
import {
  mutateDocumentRecord,
  readDocumentRecord,
  writeDocumentRecord,
  type StructuredDocumentStore,
  type MutateDocumentRecordOptions,
  type DocumentMutationPolicyReader,
} from "../shared";

interface ModelRegistryFileShape {
  models?: ModelInventoryRecord[];
  [key: string]: unknown;
}

const validationRevision = (record: ModelInventoryRecord) => "sha256:" + createHash("sha256")
  .update(JSON.stringify(normalizeModelInventoryRecord(record))).digest("hex");
const invalidValidation = () => new Error("The original model validation record is unavailable.");

/** Fixed flat result DTO: never inspect a nested proxy or execute an accessor. */
function captureValidationWrite(raw: ApplyModelValidationResultRequest): ApplyModelValidationResultRequest {
  if (!raw || types.isProxy(raw)) throw invalidValidation();
  const input = readStrictPassiveRecord(raw, ["workspaceId", "modelRecordId", "expectedRevision", "result", "control"]);
  if (!isWorkspaceId(input.workspaceId) || typeof input.modelRecordId !== "string" || !input.modelRecordId.trim() ||
      typeof input.expectedRevision !== "string" || !/^sha256:[a-f0-9]{64}$/.test(input.expectedRevision) ||
      !input.result || typeof input.result !== "object" || types.isProxy(input.result)) throw invalidValidation();
  const result = readStrictPassiveRecord(input.result, ["requestId", "modelRecordId", "status", "reportPath", "diffPath", "serializationFormat",
    "shardCount", "detectedLoRA", "detectedRecurrentAdditions", "validatedAt", "validationStrictness", "tensorChecksCompleted", "warnings", "errors"]);
  if (result.modelRecordId !== input.modelRecordId || !["unknown", "valid", "invalid", "warning"].includes(result.status as string)) throw invalidValidation();
  for (const [key, value] of Object.entries(result)) {
    if (value === undefined) continue;
    if (key === "warnings" || key === "errors") {
      if (!Array.isArray(value) || types.isProxy(value) || Object.getPrototypeOf(value) !== Array.prototype ||
          value.length > 100 || Reflect.ownKeys(value).length !== value.length + 1) throw invalidValidation();
      const strings: string[] = [];
      for (let i = 0; i < value.length; i++) {
        const descriptor = Object.getOwnPropertyDescriptor(value, String(i));
        if (!descriptor || !("value" in descriptor) || !descriptor.enumerable || typeof descriptor.value !== "string" || descriptor.value.length > 1000)
          throw invalidValidation();
        strings.push(descriptor.value);
      }
      result[key] = strings;
    } else if (["detectedLoRA", "detectedRecurrentAdditions", "tensorChecksCompleted"].includes(key)) {
      if (typeof value !== "boolean") throw invalidValidation();
    } else if (key === "shardCount") {
      if (!Number.isSafeInteger(value) || (value as number) < 0) throw invalidValidation();
    } else if (typeof value !== "string") throw invalidValidation();
  }
  for (const [key, role] of [["reportPath", "validation-report"], ["diffPath", "validation-diff"]]) {
    if (result[key] !== undefined && !new RegExp("^" + role + ":[a-f0-9]{64}$").test(result[key] as string)) throw invalidValidation();
  }
  if (result.validationStrictness !== undefined && !["normal", "publish"].includes(result.validationStrictness as string)) throw invalidValidation();
  if (!input.control || typeof input.control !== "object" || types.isProxy(input.control)) throw invalidValidation();
  const fields = readStrictPassiveRecord(input.control, ["assertCurrent", "assertAllowed"]);
  if (Object.keys(fields).length !== 2 || Object.values(fields).some(value => typeof value !== "function" || types.isProxy(value))) throw invalidValidation();
  const receiver = input.control;
  const current = () => {
    const latest = readStrictPassiveRecord(receiver, ["assertCurrent", "assertAllowed"]);
    if (latest.assertCurrent !== fields.assertCurrent || latest.assertAllowed !== fields.assertAllowed) throw invalidValidation();
    const result = Reflect.apply(fields.assertCurrent as Function, receiver, []);
    if (types.isPromise(result)) void Promise.prototype.then.call(result, undefined, () => {});
    if (result !== undefined) throw invalidValidation();
  };
  const capturedControl = Object.freeze({assertCurrent: current, async assertAllowed(context?: ModelValidationPolicyContext) {
    current(); const result = await Reflect.apply(fields.assertAllowed as Function, receiver, [context]); current();
    if (result !== undefined) throw invalidValidation();
  }});
  // Keep executable original authority separate from the passive result snapshot.
  const {control: _control, ...data} = input;
  return {...copyBoundedPassiveData({...data, result}) as Omit<ApplyModelValidationResultRequest, "control">,
    control: capturedControl};
}

type DirectoryEntry = Dirent<string>;
type SharedModelDiscoveryRootProvider =
  string[] | (() => string[] | Promise<string[]>);

export interface LocalModelRegistryAdapterOptions {
  filePath: string;
  rootDirectory?: string;
  documents?: StructuredDocumentStore;
  now?: () => string;
  /** Host-owned domain policy factory, bound only to the supplied readonly attempt. */
  validationPolicyContext?: (reader: DocumentMutationPolicyReader, target: Readonly<{workspaceId: WorkspaceId; modelRecordId: string}>) => ModelValidationPolicyContext;
  /** Original platform owner for guarded validation only; ordinary records stay scoped. */
  validationPlatform?: {readonly documents: StructuredDocumentStore; readonly organizationId: OrganizationId};
  discovery?: {
    enabled?: boolean;
    searchRoots?: SharedModelDiscoveryRootProvider;
    env?: NodeJS.ProcessEnv;
    homeDirectory?: string;
  };
}

const CHECKPOINT_EXTENSIONS = new Set([".safetensors", ".ckpt"]);

function toTrimmedText(value: string | undefined): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function buildStableModelRecordId(seed: string): string {
  const hash = createHash("sha256").update(seed).digest("hex").slice(0, 16);
  return `model_${hash}`;
}

function normalizeOptionalPath(value: string | undefined): string | undefined {
  const normalized = toTrimmedText(value);
  return normalized;
}

export function createLocalModelRegistryAdapter(
  options: LocalModelRegistryAdapterOptions,
): ModelRegistryPort {
  const platformProperty = Object.getOwnPropertyDescriptor(options, "validationPlatform");
  if (platformProperty && !("value" in platformProperty) || !platformProperty && "validationPlatform" in options) throw invalidValidation();
  const rawPlatform = platformProperty?.value;
  const platformFields = rawPlatform === undefined ? undefined : readStrictPassiveRecord(rawPlatform, ["documents", "organizationId"]);
  const platform = platformFields?.documents as StructuredDocumentStore | undefined;
  const platformOrganization = platformFields?.organizationId;
  const scopedDocuments = options.documents;
  if (rawPlatform !== undefined && (!platform || types.isProxy(platform) || platform.organizationId !== undefined ||
      !isOrganizationId(platformOrganization) || scopedDocuments?.organizationId !== platformOrganization)) throw invalidValidation();
  const assertPlatformCurrent = () => {
    const latest = Object.getOwnPropertyDescriptor(options, "validationPlatform");
    if (latest && !("value" in latest) || latest?.value !== rawPlatform || options.documents !== scopedDocuments) throw invalidValidation();
    if (rawPlatform !== undefined) {
      const fields = readStrictPassiveRecord(rawPlatform, ["documents", "organizationId"]);
      if (fields.documents !== platform || fields.organizationId !== platformOrganization ||
          platform!.organizationId !== undefined || scopedDocuments?.organizationId !== platformOrganization) throw invalidValidation();
    }
  };
  const policyProperty = Object.getOwnPropertyDescriptor(options, "validationPolicyContext");
  if (policyProperty && (!("value" in policyProperty) || policyProperty.value !== undefined &&
      (typeof policyProperty.value !== "function" || types.isProxy(policyProperty.value))) ||
      !policyProperty && "validationPolicyContext" in options) throw invalidValidation();
  const policyFactory = policyProperty?.value as LocalModelRegistryAdapterOptions["validationPolicyContext"];
  const assertPolicyFactoryCurrent = () => {
    const latest = Object.getOwnPropertyDescriptor(options, "validationPolicyContext");
    if ((latest && !("value" in latest)) || latest?.value !== policyFactory) throw invalidValidation();
  };
  const now = options.now ?? (() => new Date().toISOString());
  const discoveryEnabled = options.discovery?.enabled !== false;
  let registryWriteQueue: Promise<void> = Promise.resolve();

  async function allowModelMutation(request: Pick<ApplyModelValidationResultRequest, "workspaceId" | "modelRecordId"> & {control: RegisterDownloadedModelIfCurrentRequest["control"]}, reader?: DocumentMutationPolicyReader, requireContext = false): Promise<void> {
    assertPolicyFactoryCurrent();
    if (requireContext && (!reader || !policyFactory)) throw unavailableDownloadRegistration();
    if (!reader || !policyFactory) {await request.control.assertAllowed(); return;}
    const raw = Reflect.apply(policyFactory, options, [reader, Object.freeze({workspaceId: request.workspaceId, modelRecordId: request.modelRecordId})]);
    if (!raw || types.isProxy(raw)) throw invalidValidation();
    const fields = readStrictPassiveRecord(raw, ["workspaces", "authorization"]);
    if (Object.keys(fields).length !== 2) throw invalidValidation();
    let active = true; const pending = new Set<Promise<unknown>>();
    const selectedMethod = (receiver: object, key: string): Function => {
      let target: object | null = receiver;
      for (let depth = 0; target && depth < 3; depth++) {
        if (types.isProxy(target)) throw invalidValidation();
        const descriptor = Object.getOwnPropertyDescriptor(target, key);
        if (descriptor) {
          if (!("value" in descriptor) || typeof descriptor.value !== "function" || types.isProxy(descriptor.value)) throw invalidValidation();
          return descriptor.value;
        }
        target = Object.getPrototypeOf(target);
      }
      throw invalidValidation();
    };
    const bind = (receiver: object, key: string) => {
      if (!receiver || typeof receiver !== "object") throw invalidValidation();
      const original = selectedMethod(receiver, key);
      return (...args: unknown[]) => {
        const current = () => {if (!active || selectedMethod(receiver, key) !== original) throw invalidValidation(); request.control.assertCurrent();};
        current();
        const operation = Promise.resolve().then(async () => {current(); const result = await Reflect.apply(original, receiver, args); current(); return result;});
        pending.add(operation); void operation.then(() => pending.delete(operation), () => pending.delete(operation)); return operation;
      };
    };
    const context = Object.freeze({workspaces: Object.freeze({readWorkspace: bind(fields.workspaces as object, "readWorkspace")}),
      authorization: Object.freeze({authorizeWorkspaceOperation: bind(fields.authorization as object, "authorizeWorkspaceOperation")})}) as ModelValidationPolicyContext;
    try {await request.control.assertAllowed(context);}
    finally {
      const unfinished = [...pending]; active = false;
      if (unfinished.length) {await Promise.allSettled(unfinished); throw invalidValidation();}
    }
  }

  async function readDocument(): Promise<ModelRegistryFileShape> {
    if (options.documents) {
      return (
        await readDocumentRecord(
          {
            rootDirectory: options.rootDirectory ?? dirname(options.filePath),
            documents: options.documents,
          },
          "model-registry/models.json",
          { models: [] },
        )
      ).value;
    }
    try {
      const json = await readFile(options.filePath, "utf8");
      const parsed = JSON.parse(json) as ModelRegistryFileShape;
      if (!parsed || typeof parsed !== "object") {
        return { models: [] };
      }

      return {
        ...parsed,
        models: Array.isArray(parsed.models) ? parsed.models : [],
      };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT") {
        return { models: [] };
      }

      throw error;
    }
  }

  async function writeDocumentNow(
    document: ModelRegistryFileShape,
  ): Promise<void> {
    if (options.documents) {
      await writeDocumentRecord(
        {
          rootDirectory: options.rootDirectory ?? dirname(options.filePath),
          documents: options.documents,
        },
        "model-registry/models.json",
        document,
      );
      return;
    }
    await mkdir(dirname(options.filePath), { recursive: true });
    // Preserve the JSON compatibility queue and exact destination while sharing
    // exclusive temporary publication and bounded Windows sharing-conflict retry.
    await writeDocumentRecord({rootDirectory: dirname(options.filePath)}, basename(options.filePath), document);
  }

  function assertWorkspaceId(
    workspaceId: WorkspaceId | string | undefined,
  ): asserts workspaceId is WorkspaceId {
    if (!isWorkspaceId(workspaceId)) {
      throw new Error(
        "Workspace id is required for model registry operations.",
      );
    }
  }

  function matchesFilters(
    record: ModelInventoryRecord,
    request: ListModelsRequest,
  ): boolean {
    if (record.workspaceId !== request.workspaceId) {
      return false;
    }
    if (request.source && record.source !== request.source) {
      return false;
    }

    if (
      request.lifecycleStatus &&
      record.lifecycleStatus !== request.lifecycleStatus
    ) {
      return false;
    }

    if (request.artifactForm && record.artifactForm !== request.artifactForm) {
      return false;
    }

    if (request.provider && record.provider !== request.provider) {
      return false;
    }

    if (request.taskTags && request.taskTags.length > 0) {
      const currentTags = new Set(record.taskTags ?? []);
      if (!request.taskTags.every((taskTag) => currentTags.has(taskTag))) {
        return false;
      }
    }

    const search = toTrimmedText(request.search)?.toLowerCase();
    if (search) {
      const haystack =
        `${record.displayName} ${record.modelId ?? ""} ${record.modelRecordId}`.toLowerCase();
      if (!haystack.includes(search)) {
        return false;
      }
    }

    return true;
  }

  async function updateDocument<TResult>(
    update: (document: ModelRegistryFileShape) => {
      document: ModelRegistryFileShape;
      result: TResult;
    },
    mutationOptions?: MutateDocumentRecordOptions,
  ): Promise<TResult> {
    if (options.documents) {
      const guardedPlatform = mutationOptions?.authority && platform;
      if (guardedPlatform) assertPlatformCurrent();
      return mutateDocumentRecord(
        {
          rootDirectory: options.rootDirectory ?? dirname(options.filePath),
          documents: guardedPlatform || options.documents,
        },
        "model-registry/models.json",
        { models: [] } as ModelRegistryFileShape,
        (current) => {
          const next = update(current);
          return { value: next.document, result: next.result };
        },
        guardedPlatform ? {...mutationOptions, documentOrganizationId: platformOrganization as OrganizationId} : mutationOptions,
      );
    }
    let result!: TResult;
    const operation = registryWriteQueue.then(async () => {
      if (mutationOptions?.authority) {
        result = await mutateDocumentRecord({rootDirectory: dirname(options.filePath)}, basename(options.filePath),
          {models: []} as ModelRegistryFileShape, current => {
            const next = update(current); return {value: next.document, result: next.result};
          }, mutationOptions);
        return;
      }
      const next = update(await readDocument());
      result = next.result;
      await writeDocumentNow(next.document);
    });
    registryWriteQueue = operation.catch(() => undefined);
    await operation;
    return result;
  }

  async function resolveDiscoveryRoots(): Promise<string[]> {
    const roots = new Set<string>();
    const configuredRoots =
      typeof options.discovery?.searchRoots === "function"
        ? await options.discovery.searchRoots()
        : (options.discovery?.searchRoots ?? []);
    for (const configuredRoot of configuredRoots) {
      const normalized = normalizeOptionalPath(configuredRoot);
      if (normalized) {
        roots.add(normalized);
      }
    }
    return [...roots];
  }

  function toModelIdFromRepoDirectoryName(
    directoryName: string,
  ): string | undefined {
    if (!directoryName.startsWith("models--")) {
      return undefined;
    }

    const normalized = directoryName.slice("models--".length);
    if (normalized.length === 0) {
      return undefined;
    }

    return normalized.replaceAll("--", "/");
  }

  async function newestDirectory(path: string): Promise<string | undefined> {
    let entries: DirectoryEntry[];
    try {
      entries = await readdir(path, { withFileTypes: true });
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT" || code === "ENOTDIR") {
        return undefined;
      }

      throw error;
    }

    const directories = entries.filter((entry) => entry.isDirectory());
    let newest: { path: string; modifiedAtMs: number } | undefined;
    for (const entry of directories) {
      const candidatePath = join(path, entry.name);
      let stats: Awaited<ReturnType<typeof stat>>;
      try {
        stats = await stat(candidatePath);
      } catch {
        continue;
      }

      if (!newest || stats.mtimeMs > newest.modifiedAtMs) {
        newest = { path: candidatePath, modifiedAtMs: stats.mtimeMs };
      }
    }

    return newest?.path;
  }

  function isCheckpointFile(fileName: string): boolean {
    return CHECKPOINT_EXTENSIONS.has(extname(fileName).toLowerCase());
  }

  async function firstCheckpointFile(
    path: string,
  ): Promise<string | undefined> {
    let entries: DirectoryEntry[];
    try {
      entries = await readdir(path, { withFileTypes: true });
    } catch {
      return undefined;
    }

    return entries
      .filter((entry) => entry.isFile() && isCheckpointFile(entry.name))
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b))[0];
  }

  function createSharedModelRecord(input: {
    workspaceId: WorkspaceId;
    localPath: string;
    recordSeedPath?: string;
    displayName: string;
    modelId?: string;
    artifactForm: ModelInventoryRecord["artifactForm"];
    checkpointFile?: string;
  }): ModelInventoryRecord {
    const timestamp = now();
    return normalizeModelInventoryRecord({
      workspaceId: input.workspaceId,
      modelRecordId: buildStableModelRecordId(
        `shared:${input.recordSeedPath ?? input.localPath}`,
      ),
      displayName: input.displayName,
      source: "local",
      lifecycleStatus: "downloaded",
      artifactForm: input.artifactForm,
      provider: input.modelId ? "huggingface" : "unknown",
      modelId: input.modelId,
      localPath: input.localPath,
      createdAt: timestamp,
      inferenceMode:
        input.artifactForm === "checkpoint" ? "text-to-image" : undefined,
      taskTags:
        input.artifactForm === "checkpoint" ? ["text-to-image"] : undefined,
      storageScope: "shared",
      metadata: {
        discovery: input.modelId
          ? "huggingface-cache"
          : "shared-model-directory",
        storageScope: "shared",
        checkpointFile: input.checkpointFile,
      },
    });
  }

  async function discoverSharedModels(
    existing: ModelInventoryRecord[],
    workspaceId: WorkspaceId,
  ): Promise<ModelInventoryRecord[]> {
    if (!discoveryEnabled) {
      return [];
    }

    const knownPaths = new Set(
      existing
        .map((record) => normalizeOptionalPath(record.localPath))
        .filter((value): value is string => Boolean(value)),
    );
    const knownModelIds = new Set(
      existing
        .map((record) => normalizeOptionalPath(record.modelId))
        .filter((value): value is string => Boolean(value)),
    );
    const discovered: ModelInventoryRecord[] = [];
    const seenDiscoveredPaths = new Set<string>();

    for (const cacheRoot of await resolveDiscoveryRoots()) {
      let rootEntries: DirectoryEntry[];
      try {
        rootEntries = await readdir(cacheRoot, { withFileTypes: true });
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === "ENOENT" || code === "ENOTDIR" || code === "EACCES") {
          continue;
        }

        throw error;
      }

      for (const entry of rootEntries) {
        if (entry.isFile() && isCheckpointFile(entry.name)) {
          const localPath = cacheRoot;
          const seedPath = join(cacheRoot, entry.name);
          if (knownPaths.has(localPath) || seenDiscoveredPaths.has(seedPath)) {
            continue;
          }
          discovered.push(
            createSharedModelRecord({
              workspaceId,
              localPath,
              recordSeedPath: seedPath,
              displayName: basename(entry.name, extname(entry.name)),
              artifactForm: "checkpoint",
              checkpointFile: entry.name,
            }),
          );
          seenDiscoveredPaths.add(seedPath);
          continue;
        }

        if (!entry.isDirectory()) continue;

        const repoRoot = join(cacheRoot, entry.name);
        const modelId = toModelIdFromRepoDirectoryName(entry.name);
        const snapshotRoot = modelId
          ? await newestDirectory(join(repoRoot, "snapshots"))
          : undefined;
        const localPath = snapshotRoot ?? repoRoot;
        const checkpoint = await firstCheckpointFile(localPath);
        const artifactForm = checkpoint ? "checkpoint" : "full-model";
        const displayName = modelId ?? entry.name;
        if (modelId && knownModelIds.has(modelId)) {
          continue;
        }
        if (knownPaths.has(localPath) || seenDiscoveredPaths.has(localPath)) {
          continue;
        }

        discovered.push(
          createSharedModelRecord({
            workspaceId,
            localPath,
            displayName,
            modelId,
            artifactForm,
          }),
        );
        seenDiscoveredPaths.add(localPath);
      }
    }

    return discovered;
  }

  return {
    async readModelDownloadRegistrationSelection(raw: ModelDownloadRegistrationTarget) {
      const target = captureDownloadRegistrationTarget(raw);
      const modelRecordId = downloadRecordId({...target, displayName: target.modelId});
      const document = await readDocument();
      const matches = (document.models ?? []).filter(model => model.workspaceId === target.workspaceId && model.modelRecordId === modelRecordId);
      if (matches.length > 1) throw unavailableDownloadRegistration();
      return Object.freeze({...target, modelRecordId,
        revision: matches.length ? validationRevision(normalizeModelInventoryRecord(matches[0])) : null});
    },
    async registerDownloadedModelIfCurrent(raw: RegisterDownloadedModelIfCurrentRequest) {
      const captured = captureDownloadRegistrationWrite(raw), selection = captured.selection;
      const transaction = platform && Object.getOwnPropertyDescriptor(platform, "runInOwnedTransaction");
      if (!platform || !policyFactory || !transaction || !("value" in transaction) ||
          typeof transaction.value !== "function" || types.isProxy(transaction.value)) throw unavailableDownloadRegistration();
      const current = () => {assertPlatformCurrent(); assertPolicyFactoryCurrent(); captured.control.assertCurrent();};
      current(); const record = buildDownloadedModelRecord(captured.request, now());
      const model = await updateDocument<ModelInventoryRecord>(document => {
        const matches = (document.models ?? []).filter(value => value.workspaceId === selection.workspaceId && value.modelRecordId === selection.modelRecordId);
        if (matches.length > 1 || (matches.length ? validationRevision(normalizeModelInventoryRecord(matches[0])) : null) !== selection.revision)
          throw unavailableDownloadRegistration();
        return {document: {...document, models: [...(document.models ?? []).filter(value =>
          value.workspaceId !== selection.workspaceId || value.modelRecordId !== selection.modelRecordId), record]}, result: record};
      }, {authority: Object.freeze({assertCurrent: current,
        assertAllowed: (reader?: DocumentMutationPolicyReader) => allowModelMutation({workspaceId: selection.workspaceId,
          modelRecordId: selection.modelRecordId, control: captured.control}, reader, true)})});
      return {model};
    },
    async readModelValidationSelection(workspaceId: WorkspaceId, modelRecordId: string) {
      assertWorkspaceId(workspaceId);
      if (typeof modelRecordId !== "string" || !modelRecordId.trim()) throw invalidValidation();
      const document = await readDocument();
      const raw = (document.models ?? []).find(record => record.workspaceId === workspaceId && record.modelRecordId === modelRecordId);
      if (!raw) return undefined;
      const model = normalizeModelInventoryRecord(raw);
      return {model, revision: validationRevision(model)};
    },
    async applyValidationResultIfCurrent(raw: ApplyModelValidationResultRequest) {
      const request = captureValidationWrite(raw), result = request.result;
      const updatedAt = now();
      const updated = await updateDocument<ModelInventoryRecord>(document => {
        const index = (document.models ?? []).findIndex(record => record.workspaceId === request.workspaceId && record.modelRecordId === request.modelRecordId);
        if (index < 0) throw invalidValidation();
        const current = normalizeModelInventoryRecord(document.models![index]);
        if (validationRevision(current) !== request.expectedRevision) throw invalidValidation();
        const model = normalizeModelInventoryRecord({...current, updatedAt,
          validationStatus: result.status, validationReportPath: result.reportPath,
          serializationFormat: result.serializationFormat ?? current.serializationFormat,
          lifecycleStatus: result.status === "valid" ? "validated" : result.status === "invalid" ? "invalid" : current.lifecycleStatus,
          metadata: {...(current.metadata ?? {}), validationDiffRef: result.diffPath, validationWarnings: result.warnings,
            validationErrors: result.errors, shardCount: result.shardCount, validatedAt: result.validatedAt,
            validationStrictness: result.validationStrictness, tensorChecksCompleted: result.tensorChecksCompleted}});
        const models = [...document.models!]; models[index] = model;
        return {document: {...document, models}, result: model};
      }, {authority: Object.freeze({assertCurrent: () => {assertPlatformCurrent(); assertPolicyFactoryCurrent(); request.control.assertCurrent();},
        assertAllowed: (reader?: DocumentMutationPolicyReader) => allowModelMutation(request, reader)})});
      return {model: updated};
    },
    async readRecordedModel(workspaceId: WorkspaceId, modelRecordId: string) {
      assertWorkspaceId(workspaceId);
      const document = await readDocument();
      const raw = (document.models ?? []).find(record => record.workspaceId === workspaceId && record.modelRecordId === modelRecordId);
      return raw ? normalizeModelInventoryRecord(raw) : undefined;
    },
    async readModelSummary(workspaceId: WorkspaceId) {
      assertWorkspaceId(workspaceId);
      const document = await readDocument();
      let modelsInstalled = 0; let modelsTrained = 0;
      for (const raw of document.models ?? []) {
        if (raw.workspaceId !== workspaceId) continue;
        const model = normalizeModelInventoryRecord(raw);
        if (model.source === "generated") modelsTrained++;
        else if (typeof model.localPath === "string" && model.localPath.trim()) modelsInstalled++;
      }
      return {modelsInstalled, modelsTrained};
    },
    async listModels(request: ListModelsRequest): Promise<ListModelsResult> {
      assertWorkspaceId(request.workspaceId);
      // Capture filters, tags and discovery before document/discovery awaits.
      const captured = normalizeListModelsRequest(request);
      assertWorkspaceId(captured.workspaceId);
      const document = await readDocument();
      const limit = captured.limit ?? DEFAULT_LIST_MODELS_LIMIT;
      const normalizedModels = (document.models ?? []).map(
        normalizeModelInventoryRecord,
      );
      const includeSharedStorage =
        captured.includeDiscovered !== false ||
        captured.includeSharedStorage === true;
      const sharedModels = includeSharedStorage
        ? await discoverSharedModels(normalizedModels, captured.workspaceId)
        : [];
      const allModels = [...normalizedModels, ...sharedModels];

      const filtered = allModels.filter((model) =>
        matchesFilters(model, captured),
      );
      let start = 0;
      if (captured.cursor !== undefined) {
        start = filtered.findIndex(model => model.modelRecordId === captured.cursor);
        if (start < 0 || filtered.some((model, index) => index !== start && model.modelRecordId === captured.cursor)) {
          throw new Error("Model inventory cursor is unavailable.");
        }
      }
      return {
        models: filtered.slice(start, start + limit),
        nextCursor:
          filtered.length > start + limit ? filtered[start + limit]?.modelRecordId : undefined,
      };
    },

    async getModelRecord(
      workspaceId: WorkspaceId,
      modelRecordId: string,
    ): Promise<ModelInventoryRecord | undefined> {
      assertWorkspaceId(workspaceId);
      const document = await readDocument();
      const persisted = (document.models ?? [])
        .map(normalizeModelInventoryRecord)
        .find(
          (record) =>
            record.workspaceId === workspaceId &&
            record.modelRecordId === modelRecordId,
        );
      if (persisted) return persisted;
      return (
        await discoverSharedModels(
          (document.models ?? []).map(normalizeModelInventoryRecord),
          workspaceId,
        )
      ).find((record) => record.modelRecordId === modelRecordId);
    },

    async saveModelReference(
      request: SaveModelReferenceRequest,
    ): Promise<SaveModelReferenceResult> {
      assertWorkspaceId(request.workspaceId);
      const timestamp = now();
      const modelRecordId =
        request.modelRecordId ??
        buildStableModelRecordId(
          `save:${request.provider}:${request.modelId}:${request.displayName ?? ""}`,
        );
      const record = normalizeModelInventoryRecord({
        modelRecordId,
        workspaceId: request.workspaceId,
        displayName: request.displayName?.trim() || request.modelId,
        source: "huggingface",
        lifecycleStatus: "saved-reference",
        artifactForm: request.artifactForm ?? "full-model",
        provider: request.provider,
        modelId: request.modelId,
        inferenceMode: request.inferenceMode,
        taskTags: request.taskTags,
        createdAt: timestamp,
        metadata: request.metadata,
        storageScope: "workspace",
      });

      await updateDocument((document) => ({
        document: {
          ...document,
          models: [
            ...(document.models ?? []).filter(
              (model) =>
                model.workspaceId !== record.workspaceId ||
                model.modelRecordId !== record.modelRecordId,
            ),
            record,
          ],
        },
        result: undefined,
      }));

      return { model: record };
    },

    async registerDownloadedModel(
      request: RegisterDownloadedModelRequest,
    ): Promise<RegisterDownloadedModelResult> {
      assertWorkspaceId(request.workspaceId);
      const record = buildDownloadedModelRecord(request, now());

      await updateDocument((document) => ({
        document: {
          ...document,
          models: [
            ...(document.models ?? []).filter(
              (model) =>
                model.workspaceId !== record.workspaceId ||
                model.modelRecordId !== record.modelRecordId,
            ),
            record,
          ],
        },
        result: undefined,
      }));
      return { model: record };
    },

    async registerGeneratedModel(
      request: RegisterGeneratedModelRequest,
    ): Promise<RegisterGeneratedModelResult> {
      assertWorkspaceId(request.workspaceId);
      const timestamp = now();
      const modelRecordId =
        request.modelRecordId ??
        buildStableModelRecordId(
          `generated:${request.generatedFromRunId ?? "no-run"}:${request.displayName}:${request.modelId ?? ""}`,
        );
      const record = normalizeModelInventoryRecord({
        modelRecordId,
        workspaceId: request.workspaceId,
        displayName: request.displayName,
        source: "generated",
        lifecycleStatus: "generated",
        artifactForm: request.artifactForm,
        provider: request.provider ?? "unknown",
        modelId: request.modelId,
        localPath: request.localPath,
        backingArtifactIds: request.backingArtifactIds,
        primaryArtifactId: request.primaryArtifactId,
        inferenceMode: request.inferenceMode,
        taskTags: request.taskTags,
        baseModelId: request.baseModelId,
        adapterOfModelId: request.adapterOfModelId,
        generatedFromRunId: request.generatedFromRunId,
        serializationFormat:
          request.serializationFormat as ModelInventoryRecord["serializationFormat"],
        sizeBytes: request.sizeBytes,
        createdAt: timestamp,
        metadata: request.metadata,
        storageScope: "workspace",
      });

      await updateDocument((document) => ({
        document: {
          ...document,
          models: [
            ...(document.models ?? []).filter(
              (model) =>
                model.workspaceId !== record.workspaceId ||
                model.modelRecordId !== record.modelRecordId,
            ),
            record,
          ],
        },
        result: undefined,
      }));
      return { model: record };
    },

    async updateModelRecord(
      request: UpdateModelRecordRequest,
    ): Promise<UpdateModelRecordResult> {
      assertWorkspaceId(request.workspaceId);
      const updatedAt = now();
      const updated = await updateDocument<ModelInventoryRecord | undefined>(
        (document) => {
          let updatedRecord: ModelInventoryRecord | undefined;
          const models = (document.models ?? []).map((candidate) => {
            const normalized = normalizeModelInventoryRecord(candidate);
            if (
              normalized.workspaceId !== request.workspaceId ||
              normalized.modelRecordId !== request.modelRecordId
            ) {
              return normalized;
            }

            updatedRecord = normalizeModelInventoryRecord({
              ...normalized,
              ...request.patch,
              modelRecordId: normalized.modelRecordId,
              workspaceId: normalized.workspaceId,
              localPath: normalized.localPath,
              storageScope: normalized.storageScope,
              createdAt: normalized.createdAt,
              updatedAt,
            });
            return updatedRecord;
          });

          return {
            document: { ...document, models },
            result: updatedRecord,
          };
        },
      );

      if (!updated) {
        throw new Error(`Model record ${request.modelRecordId} was not found.`);
      }

      return { model: updated };
    },

    async deleteModelRecord(
      request: DeleteModelRecordRequest,
    ): Promise<DeleteModelRecordResult> {
      assertWorkspaceId(request.workspaceId);
      const deleted = await updateDocument((document) => {
        let deletedRecord = false;
        const models = (document.models ?? []).filter((candidate) => {
          const normalized = normalizeModelInventoryRecord(candidate);
          const keep =
            normalized.workspaceId !== request.workspaceId ||
            normalized.modelRecordId !== request.modelRecordId;
          if (!keep) {
            deletedRecord = true;
          }
          return keep;
        });

        return {
          document: { ...document, models },
          result: deletedRecord,
        };
      });

      if (!deleted) {
        throw new Error(`Model record ${request.modelRecordId} was not found.`);
      }

      return {
        deletedModelRecordId: request.modelRecordId,
        deletedRegistryRecord: true,
        deletedLocalFiles: false,
        deletedBackingArtifactIds: [],
      };
    },
  };
}
