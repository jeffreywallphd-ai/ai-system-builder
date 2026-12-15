import {AsyncLocalStorage} from "node:async_hooks";
import {randomUUID} from "node:crypto";
import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {isHeadlessHostIncarnationId, isDesktopHeadlessClientId, readHeadlessImageActionRequest, readHeadlessImageReadRequest,
  readHeadlessImageActionResult, readHeadlessPlanStepRequest, readHeadlessPlanStepResult,
  type HeadlessHostIncarnationId, type HeadlessImageReadRequest, type HeadlessImageCancellationRequest,
  type HeadlessPlanStepRequest, type HeadlessImageActionResult, type HeadlessPlanStepResult} from "../../../contracts/headless";
import type {HeadlessOperationScope} from "../../../application/ports/system-builder";
import type {DurableAutomationAdmissionPort, HeadlessAutomationOwner} from "../../../application/ports/headless-automation";
import type {FrontierAssistantToolInvocationPort} from "../../../application/ports/frontier-assistant";
import type {HeadlessToolCallOutcome} from "../../../application/ports/headless-tools";
import {captureOriginalModelData, originalModelMethod, originalModelPositive} from "../../../application/use-cases/model/original-model-task-support";
import type {HeadlessCatalogForwardResult} from "../../../adapters/transport/headless-mcp/headlessCatalogForwarding";
import {HEADLESS_TOOL_RESULT_BYTES} from "../../../adapters/transport/headless-mcp/headlessToolCatalogLimits";
import {isOrganizationId} from "../../../contracts/organization";
import type {RootHeadlessToolEntry, RootHeadlessToolEntryOptions} from "./rootHeadlessToolEntry";
import {observeOriginalHeadlessPromise} from "./originalHeadlessPromise";
import {OrdinaryImageToolAutomation} from "./ordinaryTrainingAutomation";

type Request = HeadlessImageReadRequest | HeadlessImageCancellationRequest | HeadlessPlanStepRequest;
type Reply = HeadlessImageActionResult | HeadlessPlanStepResult;
export interface RootExternalHeadlessImageOptions {
  readonly run: (request: Request, scope: HeadlessOperationScope, isCurrent: () => boolean) => Promise<HeadlessCatalogForwardResult | undefined>;
  readonly isCurrent: () => boolean;
}
/** The original registration lifetime, never a response/socket lifetime. */
export type ExternalHeadlessImageActor = HeadlessOperationScope & {readonly isCurrent: () => boolean};
const unavailable = Object.freeze({ok:false, code:"headless.unavailable"} as const);
const forbidden = Object.freeze({ok:false, code:"headless.forbidden"} as const);
const failure = () => Error("The original image connection is unavailable.");
const scopeKeys = ["organizationId", "principalId", "registeredClientId", "workspaceId"] as const;
const imageCapabilities = Object.freeze({allowLocalFileSave:false, allowModelImageGeneration:true, allowModelImageImport:true});

/** Node-only passive ingress. Capture metadata recursively and private text as
 * bounded primitives before any portable codec can reflect nested values. */
export function captureHeadlessImageExternalRequest(raw:unknown):unknown {
  if (!raw || typeof raw !== "object" || types.isProxy(raw)) throw failure();
  const fields = readStrictPassiveRecord(raw,["version","operation","input","transient"]);
  const {transient,...metadata} = fields;
  const copied = captureOriginalModelData(metadata,failure);
  let captured:unknown = copied;
  if ("transient" in fields) {
    if (!transient || typeof transient !== "object" || types.isProxy(transient)) throw failure();
    const text = readStrictPassiveRecord(transient,["contextQuery","prompt","negativePrompt"]);
    if (Object.values(text).some(value => typeof value !== "string" || value.length > 10000)) throw failure();
    // Private primitive text keeps its original image bound; metadata remains
    // recursively Node-passive before any browser-neutral codec reflects it.
    captured = Object.freeze({...copied,transient:Object.freeze(text)});
  }
  return captured;
}
function parseRequest(raw: unknown, host: HeadlessHostIncarnationId): Request | undefined {
  const captured = captureHeadlessImageExternalRequest(raw);
  const fields = readStrictPassiveRecord(captured,["version","operation","input","transient"]);
  const result = fields.operation === "plan.run-step" ? readHeadlessPlanStepRequest(captured,host,{allowModelImageGeneration:true}) :
    fields.operation === "models.cancel-image" ? readHeadlessImageActionRequest(captured,host) : readHeadlessImageReadRequest(captured,host);
  if (!result.ok || result.request.operation === "plan.run-step" && result.request.transient && "contextQuery" in result.request.transient) return;
  return result.request;
}
function result(raw: unknown, request: Request): Reply {
  const copied = captureOriginalModelData(raw,failure);
  if (request.operation !== "plan.run-step") return readHeadlessImageActionResult(copied,request);
  const parsed = readHeadlessPlanStepResult(copied,request.input,imageCapabilities);
  return !parsed.ok || "operation" in parsed.value &&
    (parsed.value.operation === "models.generate-image" || parsed.value.operation === "models.import-images") ? parsed : forbidden;
}
function tool(request: Request) {
  const {hostIncarnationId,workspaceId,...selected} = request.input;
  const target = {hostIncarnationId,workspaceId};
  if (request.operation === "plan.run-step") return {name:"aisb_run_approved_build_step", argumentsJson:JSON.stringify({...request.input,
    ...(request.transient && "prompt" in request.transient ? {imagePrompt:request.transient} : {})})};
  if (request.operation === "models.cancel-image") {
    const {taskId,...step} = request.input;
    return {name:"aisb_run_approved_build_step",argumentsJson:JSON.stringify({...step,cancelImageTaskId:taskId})};
  }
  const kind = request.operation === "models.preview-image-inputs" ? "image-inputs" : request.operation === "models.image-plan" ? "image-plan" :
    request.operation === "models.image-task" ? "image-task" : "image-outputs";
  return {name:"aisb_model_workflow",argumentsJson:JSON.stringify({...target,selection:{kind,...selected}})};
}

/** Private Root factory only. Reuse the actual broker's original prepare/entry
 * and the existing admitted image delivery owner. This adds no broker, native
 * owner, permission, retry or completion witness. The host classifies a saved
 * image step before entry; an ordinary step cannot execute through this source. */
export function composeHeadlessImageExternalEntry(dependencies: {
  readonly hostIncarnationId: HeadlessHostIncarnationId;
  readonly tools: FrontierAssistantToolInvocationPort;
  readonly admission: DurableAutomationAdmissionPort;
  readonly createEntry: (options: RootHeadlessToolEntryOptions) => RootHeadlessToolEntry | undefined;
  readonly isCurrent: () => boolean;
}, options: RootExternalHeadlessImageOptions) {
  if (types.isProxy(dependencies) || types.isProxy(options)) throw failure();
  const dependencyKeys = ["hostIncarnationId","tools","admission","createEntry","isCurrent"], optionKeys = ["run","isCurrent"];
  const originalDependencies = readStrictPassiveRecord(dependencies,dependencyKeys), originalOptions = readStrictPassiveRecord(options,optionKeys);
  if (Object.keys(originalDependencies).length !== dependencyKeys.length || Object.keys(originalOptions).length !== optionKeys.length) throw failure();
  const run = originalModelMethod(options,"run",failure), hostCurrent = originalModelMethod(dependencies,"isCurrent",failure),
    sourceCurrent = originalModelMethod(options,"isCurrent",failure), createEntry = originalModelMethod(dependencies,"createEntry",failure),
    prepare = originalModelMethod(dependencies.tools,"prepare",failure);
  if (!run || !hostCurrent || !sourceCurrent || !createEntry || !prepare || !isHeadlessHostIncarnationId(dependencies.hostIncarnationId)) throw failure();
  const fixed = () => {
    try {
      if (types.isProxy(dependencies) || types.isProxy(options)) return false;
      const d = readStrictPassiveRecord(dependencies,dependencyKeys), o = readStrictPassiveRecord(options,optionKeys);
      return Object.keys(d).length === dependencyKeys.length && Object.keys(o).length === optionKeys.length &&
        dependencyKeys.every(key => d[key] === originalDependencies[key]) && optionKeys.every(key => o[key] === originalOptions[key]) &&
        originalModelMethod(dependencies.tools,"prepare",failure) === prepare;
    } catch {return false;}
  };
  let open = true, active = false;
  const operations = new Set<Promise<Reply>>();
  const automation = new OrdinaryImageToolAutomation(dependencies.admission);
  type Frame = {readonly request:Request; readonly scope:HeadlessOperationScope; readonly current:()=>boolean};
  const frames = new AsyncLocalStorage<Frame>();
  const entry = Reflect.apply(createEntry,dependencies,[Object.freeze<RootHeadlessToolEntryOptions>({
    isCurrent:() => !!frames.getStore()?.current(),
    forward(request) {
      const frame = frames.getStore();
      if (!frame || !frame.current()) return Promise.resolve(forbidden);
      // Parse within the intrinsic callback, before another Promise can
      // assimilate an active fulfillment. Never call a caller's then hook.
      const pending:unknown = Reflect.apply(run,options,[request,frame.scope,frame.current]);
      const observed = observeOriginalHeadlessPromise(pending,value => {
        if (!frame.current()) return forbidden;
        return result(value,frame.request);
      },() => {throw failure();});
      if (!observed || Object.getOwnPropertyDescriptor(pending,"then")) {
        if (observed) void Promise.prototype.then.call(observed,undefined,() => {});
        throw failure();
      }
      return observed as Promise<HeadlessCatalogForwardResult>;
    },
  })]) as RootHeadlessToolEntry | undefined;
  if (!entry) throw failure();
  let retained: {readonly scope:HeadlessOperationScope; readonly original:NonNullable<ReturnType<FrontierAssistantToolInvocationPort["prepare"]>>;
    readonly ownerCurrent:()=>boolean} | undefined;
  const observe = async () => {
    if (active || !fixed()) return false;
    if (!await automation.observeOriginalSettlement()) return false;
    retained = undefined; return true;
  };
  const execute = async (raw:unknown, actor:ExternalHeadlessImageActor, deliveryCurrent:()=>boolean):Promise<Reply> => {
    if (active || !open || !fixed()) return unavailable;
    active = true;
    try {
      const request = parseRequest(raw,dependencies.hostIncarnationId);
      if (!request || types.isProxy(actor) || types.isProxy(deliveryCurrent) || typeof deliveryCurrent !== "function") return forbidden;
      const fields = readStrictPassiveRecord(actor,[...scopeKeys,"isCurrent"]);
      const ownerCurrent = originalModelMethod(actor,"isCurrent",failure);
      if (Object.keys(fields).length !== scopeKeys.length + 1 || !ownerCurrent) return forbidden;
      const {organizationId,principalId,registeredClientId,workspaceId} = fields;
      if (workspaceId !== request.input.workspaceId || !isOrganizationId(organizationId) || !isDesktopHeadlessClientId(registeredClientId) ||
          typeof principalId !== "string" || !principalId.trim() || principalId.length > 512) return forbidden;
      const scope:HeadlessOperationScope = Object.freeze({organizationId,principalId,registeredClientId,workspaceId:request.input.workspaceId});
      const sameActor = () => {
        const latest = readStrictPassiveRecord(actor,[...scopeKeys,"isCurrent"]);
        return Object.keys(latest).length === scopeKeys.length + 1 && scopeKeys.every(key => latest[key] === fields[key]) && latest.isCurrent === ownerCurrent;
      };
      const current = () => {
        try {
          if (!open || !fixed()) return false;
          return sameActor() && originalModelPositive(() => Reflect.apply(hostCurrent,dependencies,[])) &&
            originalModelPositive(() => Reflect.apply(sourceCurrent,options,[])) && originalModelPositive(() => Reflect.apply(ownerCurrent,actor,[])) &&
            originalModelPositive(deliveryCurrent) && open && fixed() && sameActor();
        } catch {return false;}
      };
      if (!current()) return forbidden;
      if (retained && await automation.observeOriginalSettlement()) retained = undefined;
      if (!current()) return forbidden;
      const frame:Frame = Object.freeze({request,scope,current}), selected = tool(request);
      const enter = <T>(action:()=>T):T => {
        const entered = frames.run(frame,() => entry.run(action));
        if (!entered.entered) throw failure(); return entered.value;
      };
      if (retained) {
        if (!scopeKeys.every(key => retained!.scope[key] === scope[key]) || !retained.ownerCurrent() ||
            !["models.image-task","models.review-images","models.cancel-image"].includes(request.operation) || !retained.original.controlTask) return unavailable;
        const reply = await enter(() => retained!.original.controlTask!(selected,{signal:new AbortController().signal,isCurrent:current}));
        return resultFromTool(publish(reply,request,current),request,current);
      }
      const original = Reflect.apply(prepare,dependencies.tools,[selected,{signal:new AbortController().signal,isCurrent:current}]) as
        ReturnType<FrontierAssistantToolInvocationPort["prepare"]>;
      if (!original || !current()) return forbidden;
      const owner:HeadlessAutomationOwner = Object.freeze({...scope,hostIncarnationId:dependencies.hostIncarnationId,automationId:randomUUID(),
        isCurrent:() => {try {return fixed() && sameActor() && originalModelPositive(() => Reflect.apply(ownerCurrent,actor,[])) && fixed() && sameActor();}
          catch {return false;}}});
      retained = Object.freeze({scope,original,ownerCurrent:owner.isCurrent});
      return await automation.start(owner,{invoke:() => enter(() => original.invoke()),isSettled:() => original.isSettled()},async delivered => {
        if (delivered.kind !== "started") throw failure();
        return publish(delivered.acknowledgement,request,current);
      }).then(value => resultFromTool(value,request,current));
    } catch {return unavailable;}
    finally {active = false;}
  };
  // The admitted delivery class uses tool envelopes. Keep publication inside
  // that frame; this function never supplies native retirement evidence.
  function publish(reply:unknown,request:Request,current:()=>boolean):HeadlessToolCallOutcome {
    if (!current() || !reply || typeof reply !== "object" || types.isProxy(reply)) return {kind:"unconfirmed",code:"headless.unavailable"};
    const fields = readStrictPassiveRecord(reply,["kind","resultJson","isError","code"]);
    if (Object.keys(fields).length !== 3 || fields.kind !== "reply" || typeof fields.resultJson !== "string" ||
        Buffer.byteLength(fields.resultJson,"utf8") > HEADLESS_TOOL_RESULT_BYTES || typeof fields.isError !== "boolean")
      return {kind:"unconfirmed",code:"headless.unavailable"};
    const safe = result(JSON.parse(fields.resultJson),request);
    return Object.freeze({kind:"reply",resultJson:JSON.stringify(safe),isError:!safe.ok});
  }
  function resultFromTool(reply:HeadlessToolCallOutcome,request:Request,current:()=>boolean):Reply {
    if (!current() || reply.kind !== "reply") return unavailable;
    return result(JSON.parse(reply.resultJson),request);
  }
  return Object.freeze({
    run(raw:unknown,actor:ExternalHeadlessImageActor,deliveryCurrent:()=>boolean) {
      const pending = execute(raw,actor,deliveryCurrent); operations.add(pending);
      void pending.then(() => operations.delete(pending),() => operations.delete(pending)); return pending;
    },
    closeAdmission() {open = false;},
    async waitForOperations() {await Promise.allSettled([...operations]);},
    observeOriginalSettlement:observe,
  });
}
