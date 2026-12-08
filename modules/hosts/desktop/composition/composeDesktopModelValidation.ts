import type {LocalIdentityProfile} from "../../../contracts/organization";
import {isOrganizationId} from "../../../contracts/organization";
import type {ModelValidationPolicyContext, ModelMutationPolicyContext} from "../../../application/ports/model";
import type {WorkspaceRepository} from "../../../application/ports/workspace";
import type {WorkspaceOperationAuthorizationPort} from "../../../application/ports/security";
import type {RuntimeTaskRegistryPort} from "../../../application/ports/runtime";
import type {OwnedTaskReconcilerService} from "../../../application/services/runtime/owned-task-reconciler.service";
import type {OriginalModelValidationOptions} from "../../../application/use-cases/model/original-model-validation";
import type {OriginalModelDownloadOptions} from "../../../application/use-cases/model/original-model-download";
import type {OriginalOrdinaryTrainingOptions} from "../../../application/use-cases/model/original-ordinary-training";
import type {ModelDownloadTasksUseCase, ModelDownloadAuthority} from "../../../application/use-cases/model/model-download-tasks.use-case";
import {captureOriginalModelData, originalModelMethod, originalModelServiceMethod} from "../../../application/use-cases/model/original-model-task-support";
import {TaskType} from "../../../contracts/runtime";
import {isWorkspaceId} from "../../../contracts/workspace";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import type {StartModelDownloadTaskRequest, StartModelDownloadTaskResult} from "../../../contracts/model";
import {createLocalWorkspaceRepository} from "../../../adapters/persistence/workspace";
import type {DocumentMutationPolicyReader, StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {composeDesktopWorkspaceAuthorization} from "./composeDesktopWorkspaceAuthorization";
import {observeOriginalHeadlessPromise} from "../../shared/composition/originalHeadlessPromise";

export interface DesktopModelValidationConfiguration {
  readonly identity: LocalIdentityProfile;
  readonly platform: StructuredDocumentStore;
  readonly workspaces: Pick<WorkspaceRepository, "readWorkspace">;
  readonly authorization: WorkspaceOperationAuthorizationPort;
  /** Host-private original training custody; never app or model request data. */
  readonly retainOriginalTrainingSettlement?: OriginalOrdinaryTrainingOptions["retainSettlement"];
  readonly retainOriginalValidationSettlement?: OriginalModelValidationOptions["retainSettlement"];
  readonly retainOriginalDownloadSettlement?: OriginalModelDownloadOptions["retainSettlement"];
}
const unavailable = () => new Error("Desktop model validation access is unavailable.");

/** Reuse repository validation without supplying mutation, listing or transaction authority. */
function readonlyStore(reader: DocumentMutationPolicyReader): StructuredDocumentStore {
  const deny = async (): Promise<never> => {throw unavailable();};
  return Object.freeze({organizationId: reader.organizationId,
    readDocument: reader.readDocument.bind(reader),
    forOrganization(id) {return readonlyStore(reader.forOrganization(id));},
    listDocuments: deny, listNamespaces: deny, writeDocument: deny, deleteDocument: deny, runInTransaction: deny,
  } satisfies StructuredDocumentStore);
}

export function composeDesktopModelValidation(input: {
  readonly configuration: DesktopModelValidationConfiguration;
  readonly documents?: StructuredDocumentStore;
  readonly rootDirectory: string;
  readonly taskReconciler: OwnedTaskReconcilerService;
  readonly resolveTasks: () => Promise<RuntimeTaskRegistryPort>;
  /** Private normal-invocation lineage fence; never request data. */
  readonly assertValidationCurrent?: () => void;
  readonly assertDownloadCurrent?: () => void;
}) {
  const {configuration, documents, rootDirectory, taskReconciler, resolveTasks} = input;
  const identity = configuration.identity, organizationId = identity.organizationId, principalId = identity.principalId;
  const platform = configuration.platform;
  const retainTrainingSettlement = originalModelMethod(configuration, "retainOriginalTrainingSettlement", unavailable);
  const retainValidationSettlement = originalModelMethod(configuration, "retainOriginalValidationSettlement", unavailable);
  const retainDownloadSettlement = originalModelMethod(configuration, "retainOriginalDownloadSettlement", unavailable);
  const assertValidationCurrent = originalModelMethod(input, "assertValidationCurrent", unavailable);
  const assertDownloadCurrent = originalModelMethod(input, "assertDownloadCurrent", unavailable);
  if (!isOrganizationId(organizationId) || typeof principalId !== "string" || !principalId.trim() ||
      platform.organizationId !== undefined || !platform.runInOwnedTransaction || documents?.organizationId !== organizationId)
    throw unavailable();
  const current = () => {
    taskReconciler.assertAccepting();
    if (configuration.identity !== identity || identity.organizationId !== organizationId || identity.principalId !== principalId ||
        configuration.platform !== platform || documents.organizationId !== organizationId) throw unavailable();
  };
  const originalWorkspaces = configuration.workspaces, originalAuthorization = configuration.authorization;
  const readWorkspace = originalWorkspaces.readWorkspace.bind(originalWorkspaces);
  const authorize = originalAuthorization.authorizeWorkspaceOperation.bind(originalAuthorization);
  const policyContext = (reader: DocumentMutationPolicyReader): ModelValidationPolicyContext => {
    current(); if (reader.organizationId !== undefined) throw unavailable();
    const root = readonlyStore(reader), selected = root.forOrganization(organizationId);
    return {workspaces: createLocalWorkspaceRepository({rootDirectory, documents: selected}),
      authorization: composeDesktopWorkspaceAuthorization({documents: root, localIdentity: identity})};
  };
  const admission = (workspaceId: unknown, operation: "model.validation" | "model.download" | "model.training") => {
    current(); if (!isWorkspaceId(workspaceId)) throw unavailable();
    return Object.freeze({assertCurrent: current, async assertAllowed(context?: ModelMutationPolicyContext) {
        current();
        const workspace = await (context ? context.workspaces.readWorkspace(workspaceId) : readWorkspace(workspaceId));
        current();
        if (!workspace || workspace.workspaceId !== workspaceId || workspace.organizationId !== organizationId || workspace.status !== "active") throw unavailable();
        const command = {workspace, operation, requiredScopes: operation === "model.training"
          ? ["model:read", "model:write", "artifact:read"] as const : ["model:read", "model:write"] as const};
        if (context) await context.authorization.authorizeWorkspaceOperation(command); else await authorize(command);
        current();
    }});
  };
  const originalValidation: OriginalModelValidationOptions = {
    taskReconciler, resolveTasks,
    ...(retainValidationSettlement ? {retainSettlement(witness) {
      current();
      if (originalModelMethod(configuration, "retainOriginalValidationSettlement", unavailable) !== retainValidationSettlement) throw unavailable();
      return Reflect.apply(retainValidationSettlement, configuration, [witness]);
    }} : {}),
    async prepareAdmission(request) {
      const access = admission(request.workspaceId, "model.validation");
      if (!assertValidationCurrent) return access;
      const current = () => {
        access.assertCurrent();
        if (originalModelMethod(input, "assertValidationCurrent", unavailable) !== assertValidationCurrent) throw unavailable();
        const result: unknown = Reflect.apply(assertValidationCurrent, input, []);
        if (result !== undefined) {
          const observed = observeOriginalHeadlessPromise(result, () => undefined, () => undefined);
          if (observed) void Promise.prototype.then.call(observed, undefined, () => {});
          throw unavailable();
        }
      };
      return Object.freeze({assertCurrent: current, async assertAllowed(context?: ModelValidationPolicyContext) {
        current(); await access.assertAllowed(context); current();
      }});
    },
  };
  const originalDownload: OriginalModelDownloadOptions = {
    taskReconciler, resolveTasks,
    ...(retainDownloadSettlement ? {retainSettlement(witness) {
      current();
      if (originalModelMethod(configuration, "retainOriginalDownloadSettlement", unavailable) !== retainDownloadSettlement) throw unavailable();
      return Reflect.apply(retainDownloadSettlement, configuration, [witness]);
    }} : {}),
    async prepareAdmission(request, authority) {
      current();
      if (authority.organizationId !== organizationId || authority.principalId !== principalId || authority.modelWriteAuthorized !== true) throw unavailable();
      const access = admission(request.workspaceId, "model.download");
      if (!assertDownloadCurrent) return access;
      const check = () => {
        access.assertCurrent();
        if (originalModelMethod(input, "assertDownloadCurrent", unavailable) !== assertDownloadCurrent) throw unavailable();
        const result: unknown = Reflect.apply(assertDownloadCurrent, input, []);
        if (result !== undefined) {
          const observed = observeOriginalHeadlessPromise(result, () => undefined, () => undefined);
          if (observed) void Promise.prototype.then.call(observed, undefined, () => {});
          throw unavailable();
        }
      };
      return Object.freeze({assertCurrent: check, async assertAllowed(context?: ModelMutationPolicyContext) {
        check(); await access.assertAllowed(context); check();
      }});
    },
  };
  // Resolve once, after policy, without passing the lazy Proxy to the original
  // application owner. An uncertain initialization cannot select another runtime.
  let trainingRegistry: Promise<{runtime: RuntimeTaskRegistryPort;
    prepare: NonNullable<RuntimeTaskRegistryPort["prepareOrdinaryTrainingTask"]>}> | undefined;
  const resolveTrainingRegistry = async () => {
    trainingRegistry ??= (async () => {
      const runtime = await resolveTasks(); current();
      const prepare = originalModelMethod(runtime, "prepareOrdinaryTrainingTask", unavailable);
      if (!prepare) throw unavailable();
      return {runtime, prepare};
    })();
    const selected = await trainingRegistry; current();
    if (originalModelMethod(selected.runtime, "prepareOrdinaryTrainingTask", unavailable) !== selected.prepare) throw unavailable();
    return selected;
  };
  const originalTraining: OriginalOrdinaryTrainingOptions = Object.freeze({
    ...(retainTrainingSettlement ? {retainSettlement(witness: Parameters<NonNullable<OriginalOrdinaryTrainingOptions["retainSettlement"]>>[0]) {
      const same = () => originalModelMethod(configuration, "retainOriginalTrainingSettlement", unavailable) === retainTrainingSettlement;
      current(); if (!same()) throw unavailable();
      const retained = Reflect.apply(retainTrainingSettlement, configuration, [witness]);
      current(); if (!same()) throw unavailable(); return retained;
    }} : {}),
    async prepareAdmission(
    request: Parameters<OriginalOrdinaryTrainingOptions["prepareAdmission"]>[0]) {
    const access = admission(request.workspaceId, "model.training");
    await access.assertAllowed();
    await resolveTrainingRegistry(); access.assertCurrent();
    return access;
  }});
  const prepareTrainingAdmission = async (request: Parameters<OriginalOrdinaryTrainingOptions["prepareAdmission"]>[0]) => {
    const access = admission(request.workspaceId, "model.training");
    await access.assertAllowed(); access.assertCurrent(); return access;
  };
  const prepareValidationAdmission = async (request: Parameters<OriginalModelValidationOptions["prepareAdmission"]>[0]) => {
    const access = admission(request.workspaceId, "model.validation");
    await access.assertAllowed(); access.assertCurrent(); return access;
  };
  const prepareDownloadAdmission = async (request: StartModelDownloadTaskRequest, authority: ModelDownloadAuthority) => {
    current();
    if (authority.organizationId !== organizationId || authority.principalId !== principalId || authority.modelWriteAuthorized !== true) throw unavailable();
    const access = admission(request.workspaceId, "model.download");
    await access.assertAllowed(); access.assertCurrent(); return access;
  };
  const denyGenericTraining = async (): Promise<never> => {throw unavailable();};
  const originalTrainingTasks: RuntimeTaskRegistryPort = Object.freeze({
    startTask: denyGenericTraining, getTaskStatus: denyGenericTraining,
    cancelTask: denyGenericTraining, listTasks: denyGenericTraining,
    async prepareOrdinaryTrainingTask(
      raw: Parameters<NonNullable<RuntimeTaskRegistryPort["prepareOrdinaryTrainingTask"]>>[0],
      access: Parameters<NonNullable<RuntimeTaskRegistryPort["prepareOrdinaryTrainingTask"]>>[1]) {
      const request = captureOriginalModelData(raw, unavailable);
      const selected = await resolveTrainingRegistry();
      await access.assertAllowed(); access.assertCurrent(); current();
      if (originalModelMethod(selected.runtime, "prepareOrdinaryTrainingTask", unavailable) !== selected.prepare) throw unavailable();
      // Preserve the returned original handle before later business denial.
      // The application captures its pure nonissue proof before rechecking policy.
      return Reflect.apply(selected.prepare, selected.runtime, [request, access]);
    },
  });
  /** Fixed callers select the family; request data cannot select permission. */
  const startLegacyModelTask = async (raw: Parameters<RuntimeTaskRegistryPort["startTask"]>[0],
    taskType: typeof TaskType.MODEL_DOWNLOAD | typeof TaskType.MODEL_VALIDATION | typeof TaskType.MODEL_TRAINING,
    operation: "model.download" | "model.validation" | "model.training") => {
    const request = captureOriginalModelData(raw, unavailable);
    readStrictPassiveRecord(request, ["requestId", "workspaceId", "taskType", "concurrencyClass", "payload"]);
    if (request.taskType !== taskType) throw unavailable();
    const access = admission(request.workspaceId, operation);
    const runtime = await resolveTasks(); current();
    const start = originalModelServiceMethod(runtime, "startTask", unavailable);
    await access.assertAllowed(); access.assertCurrent();
    if (originalModelServiceMethod(runtime, "startTask", unavailable) !== start) throw unavailable();
    // Do not drop a trusted ACK after entry: the caller must retain it even
    // when its later business publication is denied. No legacy native proof.
    return Reflect.apply(start, runtime, [request]);
  };
  const startLegacyDownload: RuntimeTaskRegistryPort["startTask"] = request =>
    startLegacyModelTask(request, TaskType.MODEL_DOWNLOAD, "model.download");
  const startLegacyValidation: RuntimeTaskRegistryPort["startTask"] = request =>
    startLegacyModelTask(request, TaskType.MODEL_VALIDATION, "model.validation");
  const startLegacyTraining: RuntimeTaskRegistryPort["startTask"] = request =>
    startLegacyModelTask(request, TaskType.MODEL_TRAINING, "model.training");
  /** Bind trusted Desktop identity before exposure; renderer payload grants none. */
  const bindDownloadAuthority = (owner: ModelDownloadTasksUseCase,
    start?: (request: StartModelDownloadTaskRequest, authority: ModelDownloadAuthority) => Promise<StartModelDownloadTaskResult>,
    directStart?: (...args: Parameters<ModelDownloadTasksUseCase["downloadDirect"]>) => ReturnType<ModelDownloadTasksUseCase["downloadDirect"]>): ModelDownloadTasksUseCase => {
    current();
    const bind = (raw: ModelDownloadAuthority | undefined): ModelDownloadAuthority => {
      current();
      const value = readStrictPassiveRecord(captureOriginalModelData(raw === undefined ? {} : raw, unavailable),
        ["organizationId", "principalId", "modelWriteAuthorized"]);
      if (value.organizationId !== undefined && value.organizationId !== organizationId ||
          value.principalId !== undefined && value.principalId !== principalId ||
          value.modelWriteAuthorized !== undefined && typeof value.modelWriteAuthorized !== "boolean") throw unavailable();
      return Object.freeze({organizationId, principalId,
        modelWriteAuthorized: value.modelWriteAuthorized === undefined ? true : value.modelWriteAuthorized});
    };
    for (const name of ["start", "read", "list", "cancel", "complete"] as const) {
      const original = owner[name];
      Object.defineProperty(owner, name, {value: async (request: unknown, authority?: ModelDownloadAuthority) => {
        const bound = bind(authority);
        const result = await (name === "start" && start ? start(request as StartModelDownloadTaskRequest, bound) : Reflect.apply(original, owner, [request, bound]));
        current(); return result;
      }, configurable: false, writable: false});
    }
    const direct = owner.downloadDirect;
    Object.defineProperty(owner, "downloadDirect", {value: async (...args: Parameters<ModelDownloadTasksUseCase["downloadDirect"]>) => {
      const authority = bind(args[1]);
      if (directStart) return directStart(args[0], authority, args[2]);
      const result = await Reflect.apply(direct, owner, [args[0], authority, args[2]]);
      current(); return result;
    }, configurable: false, writable: false});
    return owner;
  };
  return {originalValidation, originalDownload, originalTraining, originalTrainingTasks, prepareTrainingAdmission, prepareValidationAdmission, prepareDownloadAdmission,
    startLegacyDownload, startLegacyValidation, startLegacyTraining, bindDownloadAuthority, validationPolicyContext: policyContext,
    validationPlatform: Object.freeze({documents: platform, organizationId})};
}
