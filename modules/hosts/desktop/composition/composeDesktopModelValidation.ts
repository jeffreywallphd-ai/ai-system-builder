import type {LocalIdentityProfile} from "../../../contracts/organization";
import {isOrganizationId} from "../../../contracts/organization";
import type {ModelValidationPolicyContext, ModelMutationPolicyContext} from "../../../application/ports/model";
import type {WorkspaceRepository} from "../../../application/ports/workspace";
import type {WorkspaceOperationAuthorizationPort} from "../../../application/ports/security";
import type {RuntimeTaskRegistryPort} from "../../../application/ports/runtime";
import type {OwnedTaskReconcilerService} from "../../../application/services/runtime/owned-task-reconciler.service";
import type {OriginalModelValidationOptions} from "../../../application/use-cases/model/original-model-validation";
import type {OriginalModelDownloadOptions} from "../../../application/use-cases/model/original-model-download";
import type {ModelDownloadTasksUseCase, ModelDownloadAuthority} from "../../../application/use-cases/model/model-download-tasks.use-case";
import {captureOriginalModelData, originalModelServiceMethod} from "../../../application/use-cases/model/original-model-task-support";
import {TaskType} from "../../../contracts/runtime";
import {isWorkspaceId} from "../../../contracts/workspace";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {createLocalWorkspaceRepository} from "../../../adapters/persistence/workspace";
import type {DocumentMutationPolicyReader, StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {composeDesktopWorkspaceAuthorization} from "./composeDesktopWorkspaceAuthorization";

export interface DesktopModelValidationConfiguration {
  readonly identity: LocalIdentityProfile;
  readonly platform: StructuredDocumentStore;
  readonly workspaces: Pick<WorkspaceRepository, "readWorkspace">;
  readonly authorization: WorkspaceOperationAuthorizationPort;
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
}) {
  const {configuration, documents, rootDirectory, taskReconciler, resolveTasks} = input;
  const identity = configuration.identity, organizationId = identity.organizationId, principalId = identity.principalId;
  const platform = configuration.platform;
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
  const admission = (workspaceId: unknown, operation: "model.validation" | "model.download") => {
    current(); if (!isWorkspaceId(workspaceId)) throw unavailable();
    return Object.freeze({assertCurrent: current, async assertAllowed(context?: ModelMutationPolicyContext) {
        current();
        const workspace = await (context ? context.workspaces.readWorkspace(workspaceId) : readWorkspace(workspaceId));
        current();
        if (!workspace || workspace.workspaceId !== workspaceId || workspace.organizationId !== organizationId || workspace.status !== "active") throw unavailable();
        const command = {workspace, operation, requiredScopes: ["model:read", "model:write"] as const};
        if (context) await context.authorization.authorizeWorkspaceOperation(command); else await authorize(command);
        current();
    }});
  };
  const originalValidation: OriginalModelValidationOptions = {
    taskReconciler, resolveTasks,
    async prepareAdmission(request) {return admission(request.workspaceId, "model.validation");},
  };
  const originalDownload: OriginalModelDownloadOptions = {
    taskReconciler, resolveTasks,
    async prepareAdmission(request, authority) {
      current();
      if (authority.organizationId !== organizationId || authority.principalId !== principalId || authority.modelWriteAuthorized !== true) throw unavailable();
      return admission(request.workspaceId, "model.download");
    },
  };
  /** Fixed callers select the family; request data cannot select permission. */
  const startLegacyModelTask = async (raw: Parameters<RuntimeTaskRegistryPort["startTask"]>[0],
    taskType: typeof TaskType.MODEL_DOWNLOAD | typeof TaskType.MODEL_VALIDATION,
    operation: "model.download" | "model.validation") => {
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
  /** Bind trusted Desktop identity before exposure; renderer payload grants none. */
  const bindDownloadAuthority = (owner: ModelDownloadTasksUseCase): ModelDownloadTasksUseCase => {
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
        const result = await Reflect.apply(original, owner, [request, bind(authority)]);
        current(); return result;
      }, configurable: false, writable: false});
    }
    const direct = owner.downloadDirect;
    Object.defineProperty(owner, "downloadDirect", {value: async (...args: Parameters<ModelDownloadTasksUseCase["downloadDirect"]>) => {
      const result = await Reflect.apply(direct, owner, [args[0], bind(args[1]), args[2]]);
      current(); return result;
    }, configurable: false, writable: false});
    return owner;
  };
  return {originalValidation, originalDownload, startLegacyDownload, startLegacyValidation, bindDownloadAuthority, validationPolicyContext: policyContext,
    validationPlatform: Object.freeze({documents: platform, organizationId})};
}
