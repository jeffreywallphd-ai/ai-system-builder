import {createHash} from "node:crypto";
import {isDeepStrictEqual, types} from "node:util";
import {readHeadlessModelImagePlanRequest, readHeadlessImageCheckpointReference, readHeadlessModelImageApprovalRequest,
  readHeadlessModelRecord, isDesktopHeadlessClientId, type HeadlessHostIncarnationId} from "../../../contracts/headless";
import {projectHeadlessModelImageBuildPlanStep} from "../../../contracts/headless/headless-model-image-build-plan";
import {hasKnownPassiveCredential, readStrictPassiveRecord} from "../../../contracts/shared";
import {isOrganizationId} from "../../../contracts/organization";
import {snapshotBoundedImageGenerationRequest} from "../../../contracts/image-generation";
import {copyHeadlessModelWorkflowData} from "../model/headless-model-download-preview.use-case";
import type {ReadHeadlessModelMetadataUseCase} from "../model/headless-model-metadata.use-case";
import type {ImageCheckpointInspectionPort} from "../../ports/image/approved-image-generation.port";
import {captureOriginalModelData, observeOriginalModelPromise, originalModelServiceMethod} from "../model/original-model-task-support";
export type {HeadlessImageCheckpointReference} from "../../../contracts/headless";

function wellFormed(text: string) {
  for (let index = 0; index < text.length; index++) {
    const unit = text.charCodeAt(index);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = text.charCodeAt(++index);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) return false;
  }
  return true;
}

/** Private transient preparation only. The returned request contains user text:
 * never persist it in a plan, diagnostic, receipt or public metadata response.
 * Matching a digest grants no approval, current Model selection, runtime access
 * or output-import authority. Original owners must enforce those separately. */
export function prepareHeadlessImageRequest(raw: unknown, currentHost: HeadlessHostIncarnationId) {
  const invalid = {ok: false, code: "headless.invalid-request"} as const;
  const stale = {ok: false, code: "headless.stale"} as const;
  try {
    if (types.isProxy(raw)) return invalid;
    const row = readStrictPassiveRecord(raw, ["plan", "prompt", "negativePrompt"]);
    if (typeof row.prompt !== "string" || row.prompt.length > 10000 || !wellFormed(row.prompt) ||
        (Object.prototype.hasOwnProperty.call(row, "negativePrompt") &&
          (typeof row.negativePrompt !== "string" || row.negativePrompt.length > 10000 || !wellFormed(row.negativePrompt)))) return invalid;
    const parsed = readHeadlessModelImagePlanRequest(copyHeadlessModelWorkflowData(row.plan), currentHost);
    if (!parsed.ok) return parsed;
    const request = parsed.request, input = request.input;
    const hasNegative = Object.prototype.hasOwnProperty.call(row, "negativePrompt");
    const generationRequest = snapshotBoundedImageGenerationRequest({prompt: row.prompt, ...input.settings,
      ...(hasNegative ? {negativePrompt: row.negativePrompt as string} : {})});
    const digest = (text: string) => "sha256:" + createHash("sha256").update(text, "utf8").digest("hex");
    if (digest(generationRequest.prompt) !== input.promptDigest || hasNegative !== (input.negativePromptDigest !== undefined) ||
        (hasNegative && digest(generationRequest.negativePrompt!) !== input.negativePromptDigest)) return stale;
    return {ok: true, prepared: Object.freeze({plan: request, generationRequest: Object.freeze(generationRequest),
      generationApprovalRequired: true as const, outputImportApprovalRequired: true as const,
      modelSelection: "not-checked" as const, runtimeReadiness: "not-checked" as const})} as const;
  } catch {return invalid;}
}

/** Private input binding, not an inspection result or approval. A caller can
 * supply matching reference data without owning its bytes. Original proposal,
 * ModelRead, inspection and execution owners must independently revalidate it.
 * The prepared generation request contains private text and stays transient. */
export function prepareHeadlessImageCheckpointRequest(raw: unknown, currentHost: HeadlessHostIncarnationId, reference: unknown) {
  const invalid = {ok: false, code: "headless.invalid-request"} as const;
  try {
    const bound = prepareHeadlessImageRequest(raw, currentHost);
    if (!bound.ok) return bound;
    if (types.isProxy(reference)) return invalid;
    const checkpointReference = readHeadlessImageCheckpointReference(copyHeadlessModelWorkflowData(reference));
    if (!checkpointReference) return invalid;
    const input = bound.prepared.plan.input;
    if (checkpointReference.workspaceId !== input.workspaceId || checkpointReference.modelRecordId !== input.model.modelRecordId || checkpointReference.updatedAt !== input.model.updatedAt)
      return {ok: false, code: "headless.stale"} as const;
    return {ok: true, prepared: Object.freeze({...bound.prepared, checkpointReference,
      checkpointSelection: "reference-only" as const, checkpointBytes: "not-checked" as const})} as const;
  } catch {return invalid;}
}

type ModelAuthority = Parameters<ReadHeadlessModelMetadataUseCase["execute"]>[1];
const forbidden = {ok: false, code: "headless.forbidden"} as const;
const unavailable = {ok: false, code: "headless.unavailable"} as const;
const authorityKeys = ["hostIncarnationId", "context", "isCurrent", "stillAllowed"];
const contextKeys = ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"];
function passiveRecord(value: unknown, keys: readonly string[]) {
  if (types.isProxy(value)) throw Error("Image model selection is unavailable.");
  return readStrictPassiveRecord(value, keys);
}
function frozen<T>(value: T): T {
  if (value && typeof value === "object") {for (const child of Object.values(value)) frozen(child); Object.freeze(value);}
  return value;
}
function imageModel(model: NonNullable<ReturnType<typeof readHeadlessModelRecord>>["model"]) {
  return ["downloaded", "generated", "validated"].includes(model.lifecycleStatus) &&
    ["full-model", "merged-model", "checkpoint"].includes(model.artifactForm) && model.serializationFormat === "safetensors" &&
    model.taskTags.includes("text-to-image") && (model.inferenceMode === undefined || model.inferenceMode === "text-to-image");
}

/** Private metadata preparation, never a dispatch grant. The original approval
 * and runtime owners must revalidate selection before any execution. No paths,
 * files, provider, task, readiness or supply-verification port is available here.
 * The prepared request contains private text; do not persist or return it publicly. */
export class PrepareHeadlessImageModelUseCase {
  constructor(private readonly dependencies: {readonly metadata: Pick<ReadHeadlessModelMetadataUseCase, "execute">}) {}

  async execute(raw: unknown, authority: ModelAuthority) {
    try {
      const captured = passiveRecord(authority, authorityKeys), originalContext = captured.context;
      const actor = passiveRecord(originalContext, contextKeys);
      const {hostIncarnationId, isCurrent, stillAllowed} = captured;
      if (typeof isCurrent !== "function" || types.isProxy(isCurrent) || typeof stillAllowed !== "function" || types.isProxy(stillAllowed)) return forbidden;
      const binding = prepareHeadlessImageRequest(raw, hostIncarnationId as HeadlessHostIncarnationId);
      if (!binding.ok) return binding;
      const input = binding.prepared.plan.input;
      if (actor.workspaceId !== input.workspaceId) return forbidden;
      const same = () => {
        const live = passiveRecord(authority, authorityKeys), context = passiveRecord(originalContext, contextKeys);
        return live.context === originalContext && live.hostIncarnationId === hostIncarnationId && live.isCurrent === isCurrent &&
          live.stillAllowed === stillAllowed && context.organizationId === actor.organizationId &&
          context.principalId === actor.principalId && context.workspaceId === actor.workspaceId;
      };
      const current = () => {
        try {
          if (!same()) return false;
          const value: unknown = isCurrent.call(authority);
          if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
          return value === true && same();
        } catch {return false;}
      };
      const allowed = async () => {
        try {return current() && await stillAllowed.call(authority) === true && current();} catch {return false;}
      };
      const context = Object.freeze({organizationId: actor.organizationId, principalId: actor.principalId,
        workspaceId: actor.workspaceId}) as ModelAuthority["context"];
      const target = Object.freeze({hostIncarnationId: input.hostIncarnationId, workspaceId: input.workspaceId,
        modelRecordId: input.model.modelRecordId});
      const request = frozen({version: binding.prepared.plan.version, operation: "models.record", input: target});
      const read = this.dependencies.metadata.execute.bind(this.dependencies.metadata);
      const lookup = async () => {
        const reply = passiveRecord(copyHeadlessModelWorkflowData(await read(request,
          {hostIncarnationId: input.hostIncarnationId, context, isCurrent: current, stillAllowed: allowed})), ["ok", "code", "operation", "value"]);
        if (reply.ok !== true || reply.operation !== "models.record" || Object.keys(reply).length !== 3) return;
        const selected = readHeadlessModelRecord(reply.value, target);
        return selected ? frozen(selected) : undefined;
      };
      if (!await allowed()) return forbidden;
      const first = await lookup();
      if (!await allowed()) return forbidden;
      if (!first) return unavailable;
      if (first.model.updatedAt !== input.model.updatedAt) return {ok: false, code: "headless.stale"} as const;
      const model = first.model;
      if (!imageModel(model)) return unavailable;
      const final = await lookup();
      if (!await allowed()) return forbidden;
      if (!final || !isDeepStrictEqual(first, final)) return {ok: false, code: "headless.stale"} as const;
      return {ok: true, prepared: Object.freeze({...binding.prepared,
        generationRequest: Object.freeze({...binding.prepared.generationRequest, model: model.modelRecordId}),
        recordedModel: first, modelSelection: "recorded-only" as const})} as const;
    } catch {return unavailable;}
  }
}

export interface HeadlessImageProposalAuthority {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly clientId: string;
  readonly context: ModelAuthority["context"];
  readonly isCurrent: () => boolean;
  readonly stillAllowed: () => Promise<boolean>;
}

/** Private read-only composition. Retain the original inspector across calls;
 * its uncertain IO/close fence must not be replaced or reset here. Only plan
 * and preview are descriptive data. generationRequest contains private text
 * and must never enter public replies, persistence, logs or approval records.
 * Observation is not supplier trust, immutable custody or execution authority. */
export class PrepareHeadlessImageProposalUseCase {
  constructor(private readonly dependencies: {
    readonly model: Pick<PrepareHeadlessImageModelUseCase, "execute">;
    readonly checkpoints: ImageCheckpointInspectionPort;
  }) {}

  async execute(raw: unknown, reference: unknown, authority: HeadlessImageProposalAuthority) {
    let open = true, current = () => false;
    const denied = () => Error("The image proposal is unavailable.");
    try {
      const caller = passiveRecord(authority, [...authorityKeys, "clientId"]), originalContext = caller.context;
      const actor = passiveRecord(originalContext, contextKeys);
      if (!isOrganizationId(actor.organizationId) || !isDesktopHeadlessClientId(caller.clientId) ||
          typeof actor.principalId !== "string" || !actor.principalId || actor.principalId !== actor.principalId.trim() ||
          actor.principalId.length > 160 || /[\u0000-\u001f\u007f]/.test(actor.principalId) || hasKnownPassiveCredential(actor.principalId) ||
          typeof caller.isCurrent !== "function" || types.isProxy(caller.isCurrent) ||
          typeof caller.stillAllowed !== "function" || types.isProxy(caller.stillAllowed)) return forbidden;
      const bound = prepareHeadlessImageCheckpointRequest(raw, caller.hostIncarnationId as HeadlessHostIncarnationId, reference);
      if (!bound.ok) return bound;
      const input = bound.prepared.plan.input;
      if (actor.workspaceId !== input.workspaceId) return forbidden;
      const context = Object.freeze({organizationId: actor.organizationId, principalId: actor.principalId, workspaceId: input.workspaceId});
      const dependencies = this.dependencies, originals = passiveRecord(dependencies, ["model", "checkpoints"]);
      const model = originals.model as Pick<PrepareHeadlessImageModelUseCase, "execute">;
      const checkpoints = originals.checkpoints as ImageCheckpointInspectionPort;
      const read = originalModelServiceMethod(model, "execute", denied);
      const inspect = originalModelServiceMethod(checkpoints, "inspectCheckpoint", denied);
      const same = () => {
        const live = passiveRecord(authority, [...authorityKeys, "clientId"]), actorNow = passiveRecord(originalContext, contextKeys);
        const owners = passiveRecord(dependencies, ["model", "checkpoints"]);
        return open && this.dependencies === dependencies && owners.model === model && owners.checkpoints === checkpoints &&
          originalModelServiceMethod(model, "execute", denied) === read && originalModelServiceMethod(checkpoints, "inspectCheckpoint", denied) === inspect &&
          live.context === originalContext && live.hostIncarnationId === caller.hostIncarnationId && live.clientId === caller.clientId &&
          live.isCurrent === caller.isCurrent && live.stillAllowed === caller.stillAllowed &&
          actorNow.organizationId === actor.organizationId && actorNow.principalId === actor.principalId && actorNow.workspaceId === actor.workspaceId;
      };
      current = () => {
        try {
          if (!same()) return false;
          const result: unknown = Reflect.apply(caller.isCurrent as Function, authority, []);
          if (result !== true) {observeOriginalModelPromise(result, () => undefined, () => undefined); return false;}
          return same();
        } catch {return false;}
      };
      const allowed = async () => {
        try {
          if (!current()) return false;
          const observed = observeOriginalModelPromise(Reflect.apply(caller.stillAllowed as Function, authority, []),
            value => value === true, () => false);
          return observed !== undefined && await observed === true && current();
        } catch {return false;}
      };
      const original = async (method: Function, receiver: object, args: unknown[],
        capture: (value: unknown) => unknown = value => captureOriginalModelData(value, denied)) => {
        const observed = observeOriginalModelPromise(Reflect.apply(method, receiver, args),
          capture, () => {throw denied();});
        if (!observed) throw denied();
        return await observed;
      };
      const privateInput = frozen({plan: bound.prepared.plan, prompt: bound.prepared.generationRequest.prompt,
        ...(bound.prepared.generationRequest.negativePrompt !== undefined ? {negativePrompt: bound.prepared.generationRequest.negativePrompt} : {})});
      const generationRequest = Object.freeze({...bound.prepared.generationRequest, model: input.model.modelRecordId});
      const preparedKeys = ["plan", "generationRequest", "recordedModel", "generationApprovalRequired",
        "outputImportApprovalRequired", "modelSelection", "runtimeReadiness"];
      const captureModelReply = (value: unknown) => {
        const envelope = passiveRecord(value, ["ok", "code", "prepared"]);
        if (envelope.ok !== true) return captureOriginalModelData(envelope, denied);
        const prepared = passiveRecord(envelope.prepared, preparedKeys);
        const keys = Object.keys(generationRequest) as (keyof typeof generationRequest)[];
        const candidate = passiveRecord(prepared.generationRequest, keys);
        if (Object.keys(candidate).length !== keys.length || keys.some(key => candidate[key] !== generationRequest[key])) throw denied();
        // Private text keeps its original 10000-character image limit. Match
        // only primitive values against the captured original input, then keep
        // it out of the generic 2048-character metadata copier. Other metadata
        // still receives all existing passive-data bounds and active-data checks.
        const snapshot = captureOriginalModelData({...envelope, prepared: {...prepared, generationRequest: null}}, denied);
        return frozen({...snapshot, prepared: {...snapshot.prepared, generationRequest}});
      };
      const childAuthority = Object.freeze({hostIncarnationId: input.hostIncarnationId, context, isCurrent: current, stillAllowed: allowed});
      if (!await allowed() || !current()) return forbidden;
      const reply = passiveRecord(await original(read, model, [privateInput, childAuthority], captureModelReply), ["ok", "code", "prepared"]);
      if (!current()) return forbidden;
      if (reply.ok === false && Object.keys(reply).length === 2 && reply.code === "headless.forbidden") return forbidden;
      if (reply.ok !== true || Object.keys(reply).length !== 2) return unavailable;
      const prepared = passiveRecord(reply.prepared, preparedKeys);
      const recordedModel = readHeadlessModelRecord(prepared.recordedModel, {hostIncarnationId: input.hostIncarnationId,
        workspaceId: input.workspaceId, modelRecordId: input.model.modelRecordId});
      if (Object.keys(prepared).length !== 7 || !recordedModel || !imageModel(recordedModel.model) ||
          recordedModel.model.updatedAt !== input.model.updatedAt || !isDeepStrictEqual(prepared.plan, bound.prepared.plan) ||
          !isDeepStrictEqual(prepared.generationRequest, generationRequest) || prepared.generationApprovalRequired !== true ||
          prepared.outputImportApprovalRequired !== true || prepared.modelSelection !== "recorded-only" || prepared.runtimeReadiness !== "not-checked") return unavailable;
      const {workspaceId, modelRecordId, updatedAt, fileName} = bound.prepared.checkpointReference;
      const target = Object.freeze({workspaceId, modelRecordId, updatedAt, fileName});
      const assertCurrent = () => {if (!current()) throw denied();};
      const inspectAuthority = Object.freeze({target, assertCurrent, async authorizeRead() {
        if (!await allowed()) throw denied(); assertCurrent();
      }});
      if (!await allowed() || !current()) return forbidden;
      const observed = passiveRecord(await original(inspect, checkpoints, [target, inspectAuthority]),
        ["workspaceId", "modelRecordId", "updatedAt", "fileName", "byteLength", "sha256", "verification"]);
      if (!current()) return forbidden;
      const {verification: verificationData, ...observedReference} = observed;
      const checkpointReference = readHeadlessImageCheckpointReference(observedReference);
      const verification = passiveRecord(verificationData, ["localBytes", "header", "supplier", "runtimeReadiness", "nativeCustody"]);
      if (!checkpointReference || Object.keys(observed).length !== 7 || !isDeepStrictEqual(verification,
        {localBytes: "sha256-current-local", header: "safetensors-header-inspected", supplier: "not-checked",
          runtimeReadiness: "not-checked", nativeCustody: "not-checked"})) return unavailable;
      if (!isDeepStrictEqual(checkpointReference, bound.prepared.checkpointReference)) return {ok: false, code: "headless.stale"} as const;
      const exact = readHeadlessModelImageApprovalRequest({...bound.prepared.plan,
        input: {...input, checkpointReference}}, input.hostIncarnationId);
      if (!exact.ok) return exact;
      const result = frozen({...bound.prepared, plan: exact.request, preview: projectHeadlessModelImageBuildPlanStep(exact.request),
        generationRequest, recordedModel, modelSelection: "recorded-only" as const,
        checkpointSelection: "observed-local" as const, checkpointBytes: "observed-local" as const,
        checkpointObservation: {...checkpointReference, verification}});
      // The inspector owns final file/Model checks and read retirement. Do not
      // introduce a new asynchronous policy wait after that local observation.
      if (!current()) return forbidden;
      return {ok: true, prepared: result} as const;
    } catch {return !current() ? forbidden : unavailable;} finally {open = false;}
  }
}
