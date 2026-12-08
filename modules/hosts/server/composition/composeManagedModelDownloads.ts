import {createTenantPlacementConfig, type TenantPlacementConfig} from "../../../contracts/config";
import {isOrganizationId, type OrganizationRequestContext} from "../../../contracts/organization";
import {TaskType} from "../../../contracts/runtime";
import type {WorkspaceId} from "../../../contracts/workspace";
import {hasKnownPassiveCredential, readStrictPassiveRecord} from "../../../contracts/shared";
import type {OrganizationRequestContextProviderPort} from "../../../application/ports/organization";
import type {ModelRegistryPort, ModelDownloadCompletionPort, ModelMutationPolicyContext, ApprovedModelSourceDownloadPort} from "../../../application/ports/model";
import type {RuntimeTaskRegistryPort} from "../../../application/ports/runtime";
import type {OwnedTaskReconcilerService} from "../../../application/services/runtime/owned-task-reconciler.service";
import {AuthorizeWorkspaceOperationService, createOrganizationAuthorizationPolicy} from "../../../application/services/security";
import {ModelDownloadTasksUseCase, type ModelDownloadAuthority} from "../../../application/use-cases/model/model-download-tasks.use-case";
import type {DownloadModelUseCase} from "../../../application/use-cases/model/download-model.use-case";
import {captureOriginalModelData, originalModelServiceMethod, originalModelPositive} from "../../../application/use-cases/model/original-model-task-support";
import {createLocalModelRegistryAdapter} from "../../../adapters/persistence/model";
import {createLocalWorkspaceRepository} from "../../../adapters/persistence/workspace";
import {createStructuredOrganizationRepositories} from "../../../adapters/persistence/organization";
import type {DocumentMutationPolicyReader, StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {PYTHON_RUNTIME_TASK_TIMEOUTS} from "../../../adapters/runtime/python/pythonRuntimeTaskTimeoutPolicy";
import {randomUUID} from "node:crypto";
import {isHeadlessHostIncarnationId} from "../../../contracts/headless";
import type {DurableAutomationAdmissionPort, HeadlessAutomationOwner} from "../../../application/ports/headless-automation";
import {captureOriginalModelDownloadRequest} from "../../../application/use-cases/model/original-model-download";
import {captureModelDownloadWaitPolicy} from "../../../application/use-cases/model/original-model-download-wait";
import {OrdinaryDownloadAutomation, OrdinaryDirectDownloadAutomation} from "../../shared/composition/ordinaryTrainingAutomation";

const unavailable = () => new Error("Managed model download access is unavailable.");
const capture = <T>(value: T): T => captureOriginalModelData(value, unavailable);
function readonlyStore(reader: DocumentMutationPolicyReader): StructuredDocumentStore {
  const deny = async (): Promise<never> => {throw unavailable();};
  return Object.freeze({organizationId: reader.organizationId, readDocument: reader.readDocument.bind(reader),
    forOrganization(id) {return readonlyStore(reader.forOrganization(id));},
    listDocuments: deny, listNamespaces: deny, writeDocument: deny, deleteDocument: deny, runInTransaction: deny} satisfies StructuredDocumentStore);
}

/** Fixed actor metadata and original task owner; request context is only the entry/publication boundary. */
export function composeManagedModelDownloads(input: {
  readonly platform?: StructuredDocumentStore;
  readonly contexts?: OrganizationRequestContextProviderPort;
  readonly placement: TenantPlacementConfig;
  readonly rootDirectory: string;
  readonly taskReconciler: OwnedTaskReconcilerService;
  readonly runtimeTasks: RuntimeTaskRegistryPort;
  readonly completion: ModelDownloadCompletionPort;
  readonly approvedSource?: ApprovedModelSourceDownloadPort;
  readonly modelRegistry: ModelRegistryPort;
  readonly now?: () => string;
  readonly isHostCurrent: () => boolean;
  /** Private opt-in binding. Root selects it only after all producers qualify. */
  readonly ordinaryQueuedDownloadAdmission?: {readonly admission: DurableAutomationAdmissionPort;
    readonly hostIncarnationId: HeadlessAutomationOwner["hostIncarnationId"]; readonly registeredClientId: string};
  readonly ordinaryDirectDownloadAdmission?: {readonly admission: DurableAutomationAdmissionPort;
    readonly hostIncarnationId: HeadlessAutomationOwner["hostIncarnationId"]; readonly registeredClientId: string};
}) {
  const {platform, contexts, runtimeTasks, taskReconciler, rootDirectory, now} = input;
  const ordinary = input.ordinaryQueuedDownloadAdmission;
  if (ordinary && (!isHeadlessHostIncarnationId(ordinary.hostIncarnationId) ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(ordinary.registeredClientId))) throw unavailable();
  const ordinaryPort = ordinary?.admission, ordinaryHost = ordinary?.hostIncarnationId,
    ordinaryClient = ordinary?.registeredClientId;
  const queuedAutomation = ordinary ? new OrdinaryDownloadAutomation(ordinary.admission) : undefined;
  const directAdmission = input.ordinaryDirectDownloadAdmission;
  if (directAdmission && (!isHeadlessHostIncarnationId(directAdmission.hostIncarnationId) ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(directAdmission.registeredClientId))) throw unavailable();
  const directPort = directAdmission?.admission, directHost = directAdmission?.hostIncarnationId,
    directClient = directAdmission?.registeredClientId;
  const directAutomation = directAdmission ? new OrdinaryDirectDownloadAutomation(directAdmission.admission) : undefined;
  const placement = Object.freeze(createTenantPlacementConfig(capture(input.placement)));
  const contextMethod = contexts ? originalModelServiceMethod(contexts, "getCurrentOrganizationContext", unavailable) : undefined;
  const startTask = originalModelServiceMethod(runtimeTasks, "startTask", unavailable);
  const isHostCurrent = originalModelServiceMethod(input, "isHostCurrent", unavailable);
  const current = () => {
    if (!platform || platform.organizationId !== undefined || !platform.runInOwnedTransaction || !contexts ||
        input.platform !== platform || input.contexts !== contexts || input.runtimeTasks !== runtimeTasks ||
        input.ordinaryQueuedDownloadAdmission !== ordinary || ordinary?.admission !== ordinaryPort ||
        ordinary?.hostIncarnationId !== ordinaryHost || ordinary?.registeredClientId !== ordinaryClient ||
        input.ordinaryDirectDownloadAdmission !== directAdmission || directAdmission?.admission !== directPort ||
        directAdmission?.hostIncarnationId !== directHost || directAdmission?.registeredClientId !== directClient ||
        originalModelServiceMethod(input, "isHostCurrent", unavailable) !== isHostCurrent ||
        !originalModelPositive(() => Reflect.apply(isHostCurrent, input, [])) ||
        originalModelServiceMethod(contexts, "getCurrentOrganizationContext", unavailable) !== contextMethod ||
        originalModelServiceMethod(runtimeTasks, "startTask", unavailable) !== startTask) throw unavailable();
    taskReconciler.assertAccepting();
  };
  const requestContext = (): Readonly<OrganizationRequestContext> => {
    current();
    const value = readStrictPassiveRecord(capture(Reflect.apply(contextMethod!, contexts, [])),
      ["organizationId", "principalId", "requestId", "correlationId"]);
    if (!isOrganizationId(value.organizationId) || typeof value.principalId !== "string" || !value.principalId.trim() ||
        value.principalId.length > 160 || hasKnownPassiveCredential(value.principalId) ||
        [value.requestId, value.correlationId].some(id => id !== undefined && (typeof id !== "string" || !id || id.length > 160))) throw unavailable();
    return value as unknown as Readonly<OrganizationRequestContext>;
  };
  const publication = (expected: Readonly<OrganizationRequestContext>) => {
    const actual = requestContext();
    if (actual.organizationId !== expected.organizationId || actual.principalId !== expected.principalId ||
        actual.requestId !== expected.requestId || actual.correlationId !== expected.correlationId) throw unavailable();
  };
  const actor = (identity: ModelDownloadAuthority) => {
    const value = readStrictPassiveRecord(capture(identity), ["organizationId", "principalId", "modelWriteAuthorized"]);
    if (!isOrganizationId(value.organizationId) || typeof value.principalId !== "string" || !value.principalId.trim() ||
        value.principalId.length > 160 || hasKnownPassiveCredential(value.principalId) || value.modelWriteAuthorized !== true) throw unavailable();
    return Object.freeze({organizationId: value.organizationId, principalId: value.principalId});
  };
  const policyContext = (reader: DocumentMutationPolicyReader, identity: ReturnType<typeof actor>): ModelMutationPolicyContext => {
    current(); if (reader.organizationId !== undefined) throw unavailable();
    const root = readonlyStore(reader), documents = root.forOrganization(identity.organizationId);
    const policy = createOrganizationAuthorizationPolicy({...createStructuredOrganizationRepositories(root), tenantPlacement: placement});
    return {workspaces: createLocalWorkspaceRepository({rootDirectory, documents}),
      authorization: new AuthorizeWorkspaceOperationService({organizationContext: {getCurrentOrganizationContext: () => identity},
        authorizer: {async execute(request) {if (!(await policy.authorize(request)).allowed) throw unavailable();}}})};
  };
  const allowed = async (identity: ReturnType<typeof actor>, workspaceId: WorkspaceId, context?: ModelMutationPolicyContext) => {
    current(); const services = context ?? policyContext(platform!, identity);
    const workspace = await services.workspaces.readWorkspace(workspaceId); current();
    if (!workspace || workspace.workspaceId !== workspaceId || workspace.organizationId !== identity.organizationId || workspace.status !== "active") throw unavailable();
    await services.authorization.authorizeWorkspaceOperation({workspace, operation: "model.download", requiredScopes: ["model:read", "model:write"]});
    current();
  };
  const tasks = new ModelDownloadTasksUseCase({runtimeTaskRegistry: runtimeTasks, modelDownloadCompletion: input.completion,
    approvedModelSourceDownload: input.approvedSource, modelRegistry: input.modelRegistry, taskReconciler, now,
    originalDownload: {taskReconciler, now, async resolveTasks() {current(); return runtimeTasks;},
      modelRegistryForOwner(identity) {
        current(); const fixed = actor(identity);
        return createLocalModelRegistryAdapter({rootDirectory, documents: platform!.forOrganization(fixed.organizationId),
          filePath: `${rootDirectory}/model-registry/models.json`, discovery: {enabled: false}, now,
          validationPlatform: {documents: platform!, organizationId: fixed.organizationId},
          validationPolicyContext: reader => policyContext(reader, fixed)});
      },
      async prepareAdmission(request, identity) {
        current(); const fixed = actor(identity);
        const expected = capture({workspaceId: request.workspaceId, taskType: TaskType.MODEL_DOWNLOAD, concurrencyClass: "io",
          payload: {provider: "transformers", modelId: request.modelId, revision: request.revision,
            inferenceMode: request.inferenceMode, taskTags: request.taskTags, artifactForm: request.artifactForm}});
        return Object.freeze({assertCurrent: current,
          assertAllowed: (context?: ModelMutationPolicyContext) => allowed(fixed, request.workspaceId!, context),
          async startLegacyDownload(raw: Parameters<RuntimeTaskRegistryPort["startTask"]>[0]) {
            current(); const value = capture(raw);
            readStrictPassiveRecord(value, ["requestId", "workspaceId", "taskType", "concurrencyClass", "payload"]);
            if (JSON.stringify(value) !== JSON.stringify(expected)) throw unavailable();
            await allowed(fixed, request.workspaceId!); current();
            // Preserve the trusted reply before any outward publication check.
            return Reflect.apply(startTask, runtimeTasks, [value]);
          }});
      }}});
  const bind = (raw: ModelDownloadAuthority | undefined, context: Readonly<OrganizationRequestContext>, write: boolean): ModelDownloadAuthority => {
    const value = readStrictPassiveRecord(capture(raw ?? {}), ["organizationId", "principalId", "modelWriteAuthorized"]);
    if (value.organizationId !== undefined && value.organizationId !== context.organizationId ||
        value.principalId !== undefined && value.principalId !== context.principalId ||
        value.modelWriteAuthorized !== undefined && typeof value.modelWriteAuthorized !== "boolean") throw unavailable();
    return Object.freeze({organizationId: context.organizationId, principalId: context.principalId,
      modelWriteAuthorized: value.modelWriteAuthorized === undefined ? write : value.modelWriteAuthorized});
  };
  for (const name of ["start", "read", "list", "cancel", "complete"] as const) {
    const original = tasks[name];
    Object.defineProperty(tasks, name, {value: async (request: unknown, identity?: ModelDownloadAuthority) => {
      const context = requestContext();
      if (name === "start" && queuedAutomation) {
        const selected = captureOriginalModelDownloadRequest(request as Parameters<ModelDownloadTasksUseCase["start"]>[0]);
        const authority = bind(identity, context, true), fixed = actor(authority);
        await allowed(fixed, selected.workspaceId!); publication(context);
        const invocation = tasks.prepareOriginalStartInvocation(selected, authority);
        if (!invocation) throw unavailable();
        const owner: HeadlessAutomationOwner = Object.freeze({hostIncarnationId: ordinaryHost!, registeredClientId: ordinaryClient!,
          organizationId: fixed.organizationId, principalId: fixed.principalId, workspaceId: selected.workspaceId!,
          automationId: randomUUID(), isCurrent: () => {try {current(); return true;} catch {return false;}}});
        // Keep all asynchronous publication work inside the shared delivery
        // frame. Original background ownership never reads ambient context.
        return queuedAutomation.start(owner, invocation, async outcome => {
          await allowed(fixed, selected.workspaceId!); publication(context);
          if (outcome.kind === "failed") throw outcome.error;
          if (outcome.acknowledgement.activity.workspaceId !== selected.workspaceId ||
              outcome.acknowledgement.activity.modelId !== selected.modelId) throw unavailable();
          return outcome.acknowledgement;
        });
      }
      const result = await Reflect.apply(original, tasks, [request, bind(identity, context, !["read", "list"].includes(name))]);
      publication(context); return result;
    }, writable: false, configurable: false});
  }
  const direct = tasks.downloadDirect;
  Object.defineProperty(tasks, "downloadDirect", {value: async (...args: Parameters<ModelDownloadTasksUseCase["downloadDirect"]>) => {
    const context = requestContext();
    const authority = bind(args[1], context, true);
    if (directAutomation) {
      const request = captureOriginalModelDownloadRequest(args[0]), policy = captureModelDownloadWaitPolicy(args[2]), fixed = actor(authority);
      await allowed(fixed, request.workspaceId!); publication(context);
      const invocation = tasks.prepareOriginalDirectInvocation(request, authority, policy);
      if (!invocation) throw unavailable();
      const owner: HeadlessAutomationOwner = Object.freeze({hostIncarnationId: directHost!, registeredClientId: directClient!,
        organizationId: fixed.organizationId, principalId: fixed.principalId, workspaceId: request.workspaceId!,
        automationId: randomUUID(), isCurrent: () => {try {current(); return true;} catch {return false;}}});
      return directAutomation.start(owner, invocation, async outcome => {
        await allowed(fixed, request.workspaceId!); publication(context);
        if (outcome.kind === "failed") throw outcome.error;
        if (outcome.acknowledgement.model.workspaceId !== request.workspaceId ||
            outcome.acknowledgement.download.modelId !== request.modelId ||
            request.modelRecordId !== undefined && outcome.acknowledgement.model.modelRecordId !== request.modelRecordId) throw unavailable();
        return outcome.acknowledgement;
      });
    }
    const result = await Reflect.apply(direct, tasks, [args[0], authority, args[2]]);
    publication(context); return result;
  }, writable: false, configurable: false});
  const download: Pick<DownloadModelUseCase, "execute"> = {async execute(request) {
    const context = requestContext();
    const result = await tasks.downloadDirect(request, bind(undefined, context, true),
      {timeoutMs: PYTHON_RUNTIME_TASK_TIMEOUTS.modelDownload, pollIntervalMs: 2000});
    publication(context); return result;
  }};
  return Object.freeze({tasks, download,
    // Pure original retirement only; no ambient actor, status discovery or IO
    // cleanup is added. Durable metadata keeps its original acknowledgement.
    observeOriginalOrdinaryQueuedDownloadSettlement: () => queuedAutomation?.observeOriginalSettlement() ?? Promise.resolve(false),
    observeOriginalOrdinaryDirectDownloadSettlement: () => directAutomation?.observeOriginalSettlement() ?? Promise.resolve(false)});
}
