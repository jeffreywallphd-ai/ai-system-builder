import type {StructuredDocumentStore} from "../../../adapters/persistence/shared";
import {isDeepStrictEqual, types} from "node:util";
import type {HeadlessAutomationInvocation} from "../../../application/ports/headless-automation";
import {originalModelMethod} from "../../../application/use-cases/model/original-model-task-support";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {observeOriginalHeadlessPromise} from "./originalHeadlessPromise";
import type {prepareStructuredHeadlessPlanStep} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanStepOperationStore";
import {readStructuredOwnedContextPlanTask, readStructuredOwnedContextPlanTaskByPlan, readStructuredContextPlanTaskLineage}
  from "../../../adapters/persistence/system-builder/createStructuredHeadlessContextPlanTaskStore";
import type {ApplicationRequestContext} from "../../../application/ports";
import type {ContextGenerationUseCase} from "../../../application/use-cases/context-management";
import {ReadHeadlessContextTaskUseCase} from "../../../application/use-cases/context-management";
import {contextCommandDigest} from "../../../application/use-cases/context-management/approved-context-generation-admission";
import {readHeadlessContextTaskValue, readHeadlessPlanStepResult, type HeadlessBuildPlanRequest, type HeadlessContextGenerationPlanRequest, type HeadlessPlanStepRequest}
  from "../../../contracts/headless";
import type {ContextPlanModelBinding} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import {composeHeadlessContextPreview} from "./headlessContextPreview";
import {readStructuredRecordedContextQuery, readStructuredRecordedContextGeneration} from "../../../adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import {compileHeadlessContextQueryInputs, type HeadlessContextQueryOwner} from "./headlessContextQueryExecution";
import {compileRecordedHeadlessContextInputs} from "./headlessContextRebuild";

type PreparedContextStep = Extract<NonNullable<Awaited<ReturnType<typeof prepareStructuredHeadlessPlanStep>>>, {kind: "context-pack"}>;
export type StartHeadlessContext = ContextGenerationUseCase["startAdmittedContext"];
export type PrepareOriginalHeadlessContext = ContextGenerationUseCase["prepareOriginalAdmittedContextInvocation"];
export interface OriginalHeadlessContextRegistration {
  readonly resolveStart: () => Promise<PrepareOriginalHeadlessContext | undefined>;
  readonly retain: (invocation: HeadlessAutomationInvocation<unknown>) => boolean;
}

/** Saved metadata only. The transaction performs no runtime, source-byte or provider operation. */
export async function compileHeadlessContextPlanInputs(rootDirectory: string, documents: StructuredDocumentStore,
  request: HeadlessContextGenerationPlanRequest, context: ApplicationRequestContext, stillAllowed: () => Promise<boolean>) {
  const {idempotencyKey: _key, rebuildOf, ...input} = request.input;
  const original = rebuildOf ? await compileRecordedHeadlessContextInputs(documents, rootDirectory, {version: request.version,
    operation: "context.preview-rebuild", input: {hostIncarnationId: input.hostIncarnationId,
      workspaceId: input.workspaceId, reference: rebuildOf}}, context, stillAllowed) : undefined;
  if (rebuildOf && (!original || !await stillAllowed() ||
      !isDeepStrictEqual(input.sources, original.prepared.preview.sources.map(source => source.reference)) ||
      !isDeepStrictEqual(input.settings, original.prepared.preview.settings)))
    return {ok: false, code: "headless.source-not-ready"} as const;
  const compiled = await composeHeadlessContextPreview(documents, rootDirectory).execute({version: request.version,
    operation: "context.preview-generation", input}, {hostIncarnationId: input.hostIncarnationId, context, stillAllowed});
  if (compiled.ok && compiled.operation === "context.preview-generation") {
    const expected = request.operation === "context.generate-rag" ? "rag-database" : "markdown-context-pack";
    if (compiled.prepared.command.kind !== expected || (expected === "rag-database" && !compiled.prepared.embeddingModel))
      return {ok: false, code: "headless.source-not-ready"} as const;
    if (original && (!isDeepStrictEqual(compiled.prepared.admissionSources, original.prepared.admissionSources) ||
        !isDeepStrictEqual(compiled.prepared.embeddingModel, original.prepared.embeddingModel)))
      return {ok: false, code: "headless.source-not-ready"} as const;
  }
  return compiled;
}

/** Private proposal snapshot. Reads saved metadata only, inside the owning transaction. */
export async function compileHeadlessContextModelBindings(rootDirectory: string, documents: StructuredDocumentStore,
  requests: readonly HeadlessBuildPlanRequest[], context: ApplicationRequestContext, stillAllowed: () => Promise<boolean>) {
  const bindings: ContextPlanModelBinding[] = [];
  for (let index = 0; index < requests.length; index++) {
    const request = requests[index];
    if (request.operation !== "context.generate-rag") continue;
    const compiled = await compileHeadlessContextPlanInputs(rootDirectory, documents, request, context, stillAllowed);
    if (!compiled.ok || compiled.operation !== "context.preview-generation" || !compiled.prepared.embeddingModel || !await stillAllowed()) return;
    bindings.push({step: index + 1, model: compiled.prepared.embeddingModel});
  }
  return bindings;
}

export function composeHeadlessContextTask(documents: StructuredDocumentStore,
  getProcessor: () => Promise<Pick<ContextGenerationUseCase, "readAdmittedContextTask">>,
  query?: {readonly rootDirectory: string; readonly peekOwner: () => HeadlessContextQueryOwner | undefined}) {
  if (documents.organizationId !== undefined || !documents.runInOwnedTransaction)
    throw new Error("Context task status requires the platform owner.");
  const transaction = documents.runInOwnedTransaction.bind(documents);
  return new ReadHeadlessContextTaskUseCase(async (request, context, registeredClientId) => {
    if (!context.organizationId || !context.principalId || context.workspaceId !== request.input.workspaceId) return;
    const scope = {organizationId: context.organizationId, principalId: context.principalId, registeredClientId,
      workspaceId: request.input.workspaceId};
    const {hostIncarnationId, selection} = request.input;
    const receipt = await transaction(async owner => {
      const partition = owner.forOrganization(scope.organizationId);
      const receipt = selection.kind === "task"
        ? await readStructuredOwnedContextPlanTask(partition, scope, hostIncarnationId, selection.taskId)
        : await readStructuredOwnedContextPlanTaskByPlan(partition, scope, hostIncarnationId, selection.fingerprint, selection.step);
      if (!receipt) return;
      const lineage = await readStructuredContextPlanTaskLineage(partition, scope, hostIncarnationId, receipt.taskId);
      if (!lineage) return;
      const request = await readStructuredRecordedContextQuery(partition, lineage.target, lineage.step, lineage.inputDigest);
      if (request) return {family: "query" as const, taskId: receipt.taskId};
      const generation = await readStructuredRecordedContextGeneration(partition, lineage.target, lineage.step, lineage.inputDigest);
      return generation ? receipt.taskId : undefined;
    }, () => {});
    return receipt;
  }, async (taskId, context, stillAllowed, family, isCurrent, acceptedRequest, registeredClientId) => {
    if (family === "query") {
      if (!query || !context.organizationId || !context.principalId || !context.workspaceId || !isCurrent() || !await stillAllowed() || !isCurrent()) return;
      // The use case has already required fresh query/model permission. A status read never initializes runtime dependencies.
      const owned = query.peekOwner();
      if (!owned || !isCurrent()) return;
      const metadata = await transaction(async owner => {
        const partition = owner.forOrganization(context.organizationId!);
        const lineage = await readStructuredContextPlanTaskLineage(partition,
          {organizationId: context.organizationId!, principalId: context.principalId!, workspaceId: acceptedRequest.input.workspaceId, registeredClientId}, acceptedRequest.input.hostIncarnationId, taskId);
        if (!lineage || !isCurrent()) return;
        const request = await readStructuredRecordedContextQuery(partition, lineage.target, lineage.step, lineage.inputDigest);
        if (!request || !isCurrent()) return;
        const compiled = await compileHeadlessContextQueryInputs(partition, query.rootDirectory, request, context, async () => isCurrent());
        return compiled && isCurrent() ? {request, compiled} : undefined;
      }, () => {if (!isCurrent()) throw new Error("Context query status ended.");});
      if (!metadata || !await stillAllowed() || !isCurrent()) return;
      const snapshot = await owned.readAdmittedContextQueryTask(taskId, context);
      if (!snapshot || !await stillAllowed() || !isCurrent()) return;
      return readHeadlessContextTaskValue({taskId: snapshot.taskId, state: snapshot.state, review: null, query: {
        queryDigest: metadata.request.input.queryDigest, maximumResults: metadata.request.input.maximumResults,
        embeddingDevice: metadata.request.input.embeddingDevice, sources: metadata.compiled.publicSources,
        matches: snapshot.matches, cleanupPending: snapshot.cleanupPending}}, {kind: "task", taskId});
    }
    const processor = await getProcessor();
    if (!await stillAllowed()) return;
    return processor.readAdmittedContextTask(taskId, context);
  });
}

/** One new reservation may enter the existing installed-only owner; uncertain attempts never authorize a retry. */
export async function runPreparedHeadlessContextPack(options: {
  readonly prepared: PreparedContextStep;
  readonly request: HeadlessPlanStepRequest;
  readonly context: ApplicationRequestContext;
  readonly canUse: () => Promise<boolean>;
  readonly resolveStart: () => Promise<StartHeadlessContext | undefined>;
  /** Selected host-private original pair, never a client or model field. */
  readonly originalInvocation?: OriginalHeadlessContextRegistration;
}) {
  if (types.isProxy(options)) return {result: {ok: false, code: "headless.operation-unconfirmed"}} as const;
  const {prepared, request, canUse, resolveStart} = options, context = {...options.context};
  const forbidden = {result: {ok: false, code: "headless.forbidden"}} as const;
  const unconfirmed = {result: {ok: false, code: "headless.operation-unconfirmed"}} as const;
  const unavailable = () => new Error("Original Context registration is unavailable.");
  let original: OriginalHeadlessContextRegistration | undefined;
  let resolveOriginal: OriginalHeadlessContextRegistration["resolveStart"] | undefined;
  let retainOriginal: OriginalHeadlessContextRegistration["retain"] | undefined;
  try {
    const selected = Object.getOwnPropertyDescriptor(options, "originalInvocation");
    if (!selected && "originalInvocation" in options || selected && !("value" in selected)) return unconfirmed;
    original = selected?.value;
    if (original !== undefined && (!original || typeof original !== "object" || types.isProxy(original))) return unconfirmed;
    if (original) {
      const fields = readStrictPassiveRecord(original, ["resolveStart", "retain"]);
      resolveOriginal = originalModelMethod(original, "resolveStart", unavailable);
      retainOriginal = originalModelMethod(original, "retain", unavailable);
      if (Object.keys(fields).length !== 2 || !resolveOriginal || !retainOriginal) return unconfirmed;
    }
  } catch {return unconfirmed;}
  const originalCurrent = () => {
    const selected = Object.getOwnPropertyDescriptor(options, "originalInvocation");
    return !!selected && "value" in selected && selected.value === original &&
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
  if (!prepared.isCurrent() || !await canUse()) return forbidden;
  const observed = await prepared.inspect();
  if (!observed) return unconfirmed;
  let noTaskStarted = observed.kind === "not-started";
  let kind: "started" | "replayed" = "replayed";
  let reference = observed.kind === "accepted" ? observed.reference : undefined;
  if (observed.kind === "absent") {
    if (!await prepared.validateInputs()) return forbidden;
    let start: StartHeadlessContext | undefined;
    if (original) {
      try {
        if (!originalCurrent()) return unconfirmed;
        const prepare = await native<PrepareOriginalHeadlessContext | undefined>(Reflect.apply(resolveOriginal!, original, []));
        if (!originalCurrent() || !prepare || typeof prepare !== "function" || types.isProxy(prepare)) return unconfirmed;
        start = async (...args: Parameters<StartHeadlessContext>) => {
          if (!originalCurrent()) throw unavailable();
          const invocation = Reflect.apply(prepare, undefined, args) as ReturnType<PrepareOriginalHeadlessContext>;
          if (!invocation || types.isProxy(invocation) || types.isPromise(invocation)) {
            observeOriginalHeadlessPromise(invocation, () => undefined, () => undefined); throw unavailable();
          }
          const fields = readStrictPassiveRecord(invocation, ["invoke", "isSettled"]);
          const invoke = originalModelMethod(invocation, "invoke", unavailable), cache = originalModelMethod(invocation, "isSettled", unavailable);
          if (Object.keys(fields).length !== 2 || !invoke || !cache) throw unavailable();
          const retained: unknown = Reflect.apply(retainOriginal!, original, [invocation]);
          if (retained !== true) {observeOriginalHeadlessPromise(retained, () => undefined, () => undefined); throw unavailable();}
          if (!originalCurrent() || originalModelMethod(invocation, "invoke", unavailable) !== invoke ||
              originalModelMethod(invocation, "isSettled", unavailable) !== cache) throw unavailable();
          return native<Awaited<ReturnType<StartHeadlessContext>>>(Reflect.apply(invoke, invocation, []));
        };
      } catch {return unconfirmed;}
    } else start = await resolveStart();
    if (!start || !prepared.isCurrent() || !await canUse() || !await prepared.stillAllowed()) return forbidden;
    const reserved = await prepared.reserve();
    if (!reserved) return unconfirmed;
    if (reserved.kind === "capacity") return {result: {ok: false, code: "headless.operation-capacity"}} as const;
    if (reserved.kind === "not-started") noTaskStarted = true;
    else if (reserved.kind === "accepted") reference = reserved.reference;
    else if (reserved.kind === "new") {
      const {taskId, sourceDigest, compiled} = reserved;
      if (!context.organizationId || !context.principalId || context.workspaceId !== prepared.request.input.workspaceId) return forbidden;
      let result: Awaited<ReturnType<StartHeadlessContext>>;
      try {result = await start(compiled.command, context, {taskId, organizationId: context.organizationId,
        principalId: context.principalId, workspaceId: context.workspaceId, commandDigest: contextCommandDigest(compiled.command),
        sources: compiled.admissionSources, ...(compiled.embeddingModel ? {embeddingModel: compiled.embeddingModel} : {}),
        isCurrent: prepared.isCurrent,
        stillAllowed: async () => prepared.isCurrent() && await canUse() && await prepared.stillAllowed(),
        issue: () => prepared.issue(taskId, sourceDigest)});}
      catch (error) {if (original) return unconfirmed; throw error;}
      if (!result.ok && result.admittedStartOutcome === "not-started") {
        if (!await prepared.recordNotStarted(taskId, sourceDigest)) return unconfirmed;
        noTaskStarted = true;
      } else {
        if (!result.ok || result.value.requestId !== taskId || result.value.taskType !== "generate-context-artifact" ||
            result.value.accepted !== true || (result.value.status !== "queued" && result.value.status !== "running")) return unconfirmed;
        // Record the admitted outcome even after caller revocation; outward disclosure is a separate boundary.
        if (!await prepared.accept(taskId)) return unconfirmed;
        kind = "started";
        reference = await prepared.readReceipt();
      }
    }
  }
  if (!prepared.isCurrent() || !await canUse() || !await prepared.stillAllowed()) return forbidden;
  if (noTaskStarted) return {result: {ok: false, code: "headless.not-started"}} as const;
  if (!reference) return unconfirmed;
  const {fingerprint, approvalRevision, step} = request.input;
  return {result: readHeadlessPlanStepResult({ok: true, value: {kind, operation: prepared.request.operation,
    reference, fingerprint, approvalRevision, step, expiresAt: prepared.expiresAt}}, request.input,
    {allowLocalFileSave: false, allowSystemOperations: false, allowContextPackGeneration: true, allowContextRagGeneration: true}), publishIfCurrent: prepared.publishIfCurrent};
}
