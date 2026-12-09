import type {prepareStructuredHeadlessPlanStepWithModels} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore";
import type {ModelDownloadTasksUseCase} from "../../../application/use-cases/model/model-download-tasks.use-case";
import type {ApplicationRequestContext} from "../../../application/ports";
import {readHeadlessPlanStepRequest, readHeadlessPlanStepResult, type HeadlessPlanStepRequest} from "../../../contracts/headless";
import {isHeadlessReadCurrent} from "./headlessReadCurrent";
import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {createStructuredOrganizationRepositories} from "../../../adapters/persistence/organization";
import {createLocalWorkspaceRepository} from "../../../adapters/persistence/workspace";
import {AuthorizeWorkspaceOperationService, createOrganizationAuthorizationPolicy} from "../../../application/services/security";
import type {TenantPlacementConfig} from "../../../contracts/config";
import {isOrganizationId} from "../../../contracts/organization";
import {isWorkspaceId} from "../../../contracts/workspace";
import {hasKnownPassiveCredential, readStrictPassiveRecord} from "../../../contracts/shared";
import {types} from "node:util";
import type {HeadlessAutomationInvocation} from "../../../application/ports/headless-automation";
import {originalModelMethod} from "../../../application/use-cases/model/original-model-task-support";
import {observeOriginalHeadlessPromise} from "./originalHeadlessPromise";

type PreparedModelStep = Extract<NonNullable<Awaited<ReturnType<typeof prepareStructuredHeadlessPlanStepWithModels>>>, {kind: "model-download"}>;
export type StartHeadlessModelDownload = ModelDownloadTasksUseCase["startApprovedSource"];
export type PrepareOriginalHeadlessModelDownload = ModelDownloadTasksUseCase["prepareOriginalApprovedSourceInvocation"];
export interface OriginalHeadlessModelDownloadRegistration {
  readonly resolveStart: () => Promise<PrepareOriginalHeadlessModelDownload | undefined>;
  readonly retain: (invocation: HeadlessAutomationInvocation<unknown>) => boolean;
}

/** Accepted downloads use their original actor, never an ended request's ambient
 * context, token, approval deadline or window. Each check rereads current policy. */
export function composeOwnedHeadlessModelDownloadPolicy(options: {readonly documents: StructuredDocumentStore;
  readonly rootDirectory: string; readonly placement: TenantPlacementConfig; readonly context: ApplicationRequestContext;
  readonly isHostCurrent: () => boolean}) {
  const {documents, rootDirectory, placement, isHostCurrent} = options;
  const context = Object.freeze({organizationId: options.context.organizationId, principalId: options.context.principalId,
    workspaceId: options.context.workspaceId});
  const hostCurrent = () => isHeadlessReadCurrent(isHostCurrent);
  const transaction = documents.runInOwnedTransaction?.bind(documents);
  return async () => {
    if (!transaction || documents.organizationId !== undefined || !isOrganizationId(context.organizationId) ||
        !isWorkspaceId(context.workspaceId) || typeof context.principalId !== "string" || !context.principalId ||
        context.principalId.length > 160 || hasKnownPassiveCredential(context.principalId) || !hostCurrent()) return false;
    const workspaceId = context.workspaceId;
    try {
      const allowed = await transaction(async owner => {
        if (!hostCurrent()) return false;
        const policy = createOrganizationAuthorizationPolicy({...createStructuredOrganizationRepositories(owner), tenantPlacement: placement});
        const authorization = new AuthorizeWorkspaceOperationService({organizationContext: {getCurrentOrganizationContext: () => ({
          organizationId: context.organizationId!, principalId: context.principalId!})}, authorizer: {async execute(input) {
          if (!(await policy.authorize(input)).allowed) throw new Error("The original Model download is unavailable.");
        }}});
        const workspace = await createLocalWorkspaceRepository({rootDirectory, documents: owner.forOrganization(context.organizationId!)})
          .readWorkspace(workspaceId);
        if (!workspace || workspace.status !== "active" || workspace.organizationId !== context.organizationId ||
            workspace.workspaceId !== context.workspaceId || !hostCurrent()) return false;
        await authorization.authorizeWorkspaceOperation({workspace, operation: "headless.models.download",
          requiredScopes: ["workspace:read", "model:read", "model:write"]});
        return hostCurrent();
      }, () => {if (!hostCurrent()) throw new Error("The Model host is no longer current.");});
      return allowed === true && hostCurrent();
    } catch {return false;}
  };
}

/** Compose one approved stored step with the existing Model application owner.
 * Real hosts must supply fresh request policy and separately retained original
 * actor/host business ModelWrite policy. This helper does not advertise a route. */
export async function runPreparedHeadlessModelDownload(options: {
  readonly prepared: PreparedModelStep;
  readonly request: HeadlessPlanStepRequest;
  readonly context: ApplicationRequestContext;
  readonly canUse: () => Promise<boolean>;
  readonly isHostCurrent: () => boolean;
  readonly stillBusinessAllowed: () => Promise<boolean>;
  readonly resolveStart: () => Promise<StartHeadlessModelDownload | undefined>;
  /** Host-private selected pair; never model, API or settings input. */
  readonly originalInvocation?: OriginalHeadlessModelDownloadRegistration;
}) {
  if (types.isProxy(options)) return {result: {ok: false, code: "headless.operation-unconfirmed"}} as const;
  const {prepared, canUse, isHostCurrent, stillBusinessAllowed, resolveStart} = options;
  const context = {...options.context}, scope = prepared.scope;
  const forbidden = {result: {ok: false, code: "headless.forbidden"}} as const;
  const unconfirmed = {result: {ok: false, code: "headless.operation-unconfirmed"}} as const;
  try {
    const unavailable = () => new Error("Original approved Model registration is unavailable.");
    const selection = Object.getOwnPropertyDescriptor(options, "originalInvocation");
    if (!selection && "originalInvocation" in options || selection && !("value" in selection)) return unconfirmed;
    const original = selection?.value as OriginalHeadlessModelDownloadRegistration | undefined;
    if (original !== undefined && (!original || typeof original !== "object" || types.isProxy(original))) return unconfirmed;
    const originalFields = original && readStrictPassiveRecord(original, ["resolveStart", "retain"]);
    const resolveOriginal = original && originalModelMethod(original, "resolveStart", unavailable),
      retainOriginal = original && originalModelMethod(original, "retain", unavailable);
    if (original && (!resolveOriginal || !retainOriginal || Object.keys(originalFields!).length !== 2)) return unconfirmed;
    const originalCurrent = () => {
      const current = Object.getOwnPropertyDescriptor(options, "originalInvocation");
      return !!current && "value" in current && current.value === original &&
        originalModelMethod(original!, "resolveStart", unavailable) === resolveOriginal &&
        originalModelMethod(original!, "retain", unavailable) === retainOriginal;
    };
    const native = async <T>(pending: unknown): Promise<T> => {
      const observed = observeOriginalHeadlessPromise(pending, value => value, () => {throw unavailable();});
      if (!observed || Object.getOwnPropertyDescriptor(pending, "then")) {
        if (observed) void Promise.prototype.then.call(observed, undefined, () => {});
        throw unavailable();
      }
      return await observed as T;
    };
    const parsed = readHeadlessPlanStepRequest(options.request, prepared.selection.hostIncarnationId);
    if (!parsed.ok || parsed.request.transient !== undefined ||
        JSON.stringify(parsed.request.input) !== JSON.stringify(prepared.selection) ||
        context.organizationId !== scope.organizationId || context.principalId !== scope.principalId || context.workspaceId !== scope.workspaceId) return forbidden;
    const request = parsed.request;
    const hostCurrent = () => isHeadlessReadCurrent(isHostCurrent);
    const admit = async () => hostCurrent() && prepared.isCurrent() && await canUse() === true &&
      prepared.isCurrent() && await prepared.stillAllowed() && prepared.isCurrent() && hostCurrent();
    if (!await admit()) return forbidden;
    const observed = await prepared.inspect(); if (!observed) return unconfirmed;
    let notStarted = observed.kind === "not-started", kind: "started" | "replayed" = "replayed";
    let reference = observed.kind === "accepted" ? observed.reference : undefined;
    if (observed.kind === "absent") {
      let start: StartHeadlessModelDownload | undefined;
      if (original) {
        if (!originalCurrent()) return unconfirmed;
        const prepare = await native<PrepareOriginalHeadlessModelDownload | undefined>(Reflect.apply(resolveOriginal!, original, []));
        if (!originalCurrent() || !prepare || typeof prepare !== "function" || types.isProxy(prepare)) return unconfirmed;
        start = async (...args: Parameters<StartHeadlessModelDownload>) => {
          if (!originalCurrent()) return {kind: "unconfirmed"};
          const invocation = Reflect.apply(prepare, undefined, args) as ReturnType<PrepareOriginalHeadlessModelDownload>;
          if (!invocation || types.isProxy(invocation) || types.isPromise(invocation)) {
            observeOriginalHeadlessPromise(invocation, () => undefined, () => undefined); return {kind: "unconfirmed"};
          }
          const fields = readStrictPassiveRecord(invocation, ["invoke", "isSettled"]);
          const invoke = originalModelMethod(invocation, "invoke", unavailable), cache = originalModelMethod(invocation, "isSettled", unavailable);
          if (Object.keys(fields).length !== 2 || !invoke || !cache) return {kind: "unconfirmed"};
          const retained: unknown = Reflect.apply(retainOriginal!, original, [invocation]);
          if (retained !== true) {observeOriginalHeadlessPromise(retained, () => undefined, () => undefined); return {kind: "unconfirmed"};}
          if (!originalCurrent() || originalModelMethod(invocation, "invoke", unavailable) !== invoke ||
              originalModelMethod(invocation, "isSettled", unavailable) !== cache) return {kind: "unconfirmed"};
          return native<Awaited<ReturnType<StartHeadlessModelDownload>>>(Reflect.apply(invoke, invocation, []));
        };
      } else start = await resolveStart();
      if (!start || !await admit() || await stillBusinessAllowed() !== true || !hostCurrent()) return forbidden;
      const reserved = await prepared.reserve(); if (!reserved) return unconfirmed;
      if (reserved.kind === "capacity") return {result: {ok: false, code: "headless.operation-capacity"}} as const;
      if (reserved.kind === "not-started") notStarted = true;
      else if (reserved.kind === "accepted") reference = reserved.reference;
      else if (reserved.kind === "new") {
        const {taskId, sourceDigest} = reserved, input = prepared.request.input;
        let owningStartReturned = false;
        let result: Awaited<ReturnType<StartHeadlessModelDownload>>;
        try {
          result = await start({workspaceId: scope.workspaceId, provider: "huggingface", modelId: input.sourceManifest.source.modelId,
            revision: input.sourceManifest.source.revision, displayName: input.name,
            ...(input.inferenceMode ? {inferenceMode: input.inferenceMode} : {})}, {
            source: {requestId: taskId, workspaceId: scope.workspaceId, sourceManifest: input.sourceManifest,
              maximumDurationSeconds: input.maximumDurationSeconds, allowedOrigins: input.allowedOrigins},
            control: {isCurrent: hostCurrent, stillAllowed: async () => hostCurrent() && await stillBusinessAllowed() === true &&
              hostCurrent() && (owningStartReturned || await admit())},
            isAdmissionCurrent: () => hostCurrent() && prepared.isCurrent(),
            acknowledgeIssued: async () => {
              if (!await admit()) return false;
              const outcome = await prepared.issue(taskId, sourceDigest);
              if (outcome === "unconfirmed") throw new Error("The original Model issuance is unconfirmed.");
              return outcome === "issued";
            },
          }, {organizationId: scope.organizationId, principalId: scope.principalId, modelWriteAuthorized: true});
        } finally {owningStartReturned = true;}
        if (result.kind === "unavailable") {
          if (!await prepared.recordNotStarted(taskId, sourceDigest)) return unconfirmed;
          notStarted = true;
        } else {
          if (result.kind !== "accepted" || result.value.activity.requestId !== taskId ||
              result.value.activity.workspaceId !== scope.workspaceId || result.value.activity.modelId !== input.sourceManifest.source.modelId ||
              !["queued", "running"].includes(result.value.activity.status)) return unconfirmed;
          // Persist the original admitted business outcome even after outward
          // request/approval revocation. Publication remains separately guarded.
          if (!await prepared.accept(taskId)) return unconfirmed;
          kind = "started"; reference = await prepared.readReceipt();
        }
      }
    }
    if (!await admit()) return forbidden;
    if (notStarted) return {result: {ok: false, code: "headless.not-started"}} as const;
    if (!reference) return unconfirmed;
    return {result: readHeadlessPlanStepResult({ok: true, value: {kind, operation: "models.download", reference,
      fingerprint: request.input.fingerprint, step: request.input.step, approvalRevision: request.input.approvalRevision,
      expiresAt: prepared.expiresAt}}, request.input, {allowLocalFileSave: false, allowModelDownload: true}),
      publishIfCurrent: prepared.publishIfCurrent};
  } catch {return unconfirmed;}
}
