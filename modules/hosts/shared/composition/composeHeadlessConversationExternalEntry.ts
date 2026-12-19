import {AsyncLocalStorage} from "node:async_hooks";
import {randomUUID} from "node:crypto";
import {types} from "node:util";
import {HEADLESS_APPROVED_TURN_TOOL} from "../../../adapters/transport/headless-mcp/registerHeadlessToolCatalog";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {isHeadlessHostIncarnationId, parseHeadlessApprovedTurnRequest, readHeadlessApprovedTurnResult,
  type HeadlessApprovedTurnRequest, type HeadlessApprovedTurnResult, type HeadlessHostIncarnationId} from "../../../contracts/headless";
import {isOrganizationId} from "../../../contracts/organization";
import type {HeadlessOperationScope} from "../../../application/ports/system-builder";
import type {DurableAutomationAdmissionPort, HeadlessAutomationOwner} from "../../../application/ports/headless-automation";
import type {FrontierAssistantToolInvocationPort} from "../../../application/ports/frontier-assistant";
import {originalModelMethod, originalModelPositive} from "../../../application/use-cases/model/original-model-task-support";
import type {RootHeadlessToolEntry, RootHeadlessToolEntryOptions} from "./rootHeadlessToolEntry";
import {observeOriginalHeadlessPromise} from "./originalHeadlessPromise";
import {OrdinaryFiniteToolAutomation} from "./ordinaryTrainingAutomation";

export type ExternalHeadlessConversationActor = HeadlessOperationScope & {readonly isCurrent: () => boolean};
type DispatchNewConversation = (proveNoOriginalWork: () => void) => Promise<HeadlessApprovedTurnResult>;
const forbidden = Object.freeze({ok: false, code: "headless.forbidden"} as const);
const unavailable = Object.freeze({ok: false, code: "headless.unavailable"} as const);
const unconfirmed = Object.freeze({ok: false, code: "headless.operation-unconfirmed"} as const);
const knownNoIssueCodes = new Set<string>(["headless.forbidden", "headless.invalid-request", "headless.operation-capacity",
  "headless.idempotency-conflict", "headless.idempotency-expired"]);
const failure = () => new Error("The original paired conversation entry is unavailable.");
const actorKeys = ["organizationId", "principalId", "registeredClientId", "workspaceId"] as const;

function readRequest(raw: unknown, host: HeadlessHostIncarnationId) {
  if (types.isProxy(raw)) throw failure();
  const fields = readStrictPassiveRecord(raw, ["version", "operation", "input"]);
  if (types.isProxy(fields.input)) throw failure();
  return parseHeadlessApprovedTurnRequest(fields, host);
}

function readReply(value: unknown): HeadlessApprovedTurnResult {
  if (types.isProxy(value)) return unconfirmed;
  const fields = readStrictPassiveRecord(value, ["ok", "value", "code"]);
  if (types.isProxy(fields.value)) return unconfirmed;
  return readHeadlessApprovedTurnResult(fields);
}

/** Constructor-only new-dispatch path. The authenticated host observes its
 * original keyed reservation before calling this source. It supplies its own
 * exact dispatch closure and remains the authority for the new reservation. */
export function composeHeadlessConversationExternalEntry(dependencies: Readonly<{
  hostIncarnationId: HeadlessHostIncarnationId;
  tools: FrontierAssistantToolInvocationPort;
  admission: DurableAutomationAdmissionPort;
  createEntry: (options: RootHeadlessToolEntryOptions) => RootHeadlessToolEntry | undefined;
  isCurrent: () => boolean;
  fenceBackgroundWork: () => boolean;
}>) {
  if (types.isProxy(dependencies) || !Object.isFrozen(dependencies)) throw failure();
  const {hostIncarnationId, tools, admission, createEntry, isCurrent, fenceBackgroundWork} = dependencies;
  if (!isHeadlessHostIncarnationId(hostIncarnationId)) throw failure();
  const prepare = originalModelMethod(tools, "prepare", failure);
  if (!prepare) throw failure();
  const automation = new OrdinaryFiniteToolAutomation(admission);
  let open = true;
  type Frame = {readonly argumentsJson: string; readonly canDeliver: () => boolean;
    forwarded: boolean; dispatch?: DispatchNewConversation};
  const frames = new AsyncLocalStorage<Frame>();
  const entry = createEntry(Object.freeze<RootHeadlessToolEntryOptions>({
    isCurrent: () => frames.getStore()?.canDeliver() === true,
    forward(raw) {
      const frame = frames.getStore();
      if (!frame?.dispatch || !frame.canDeliver()) return Promise.resolve(forbidden);
      const parsed = readRequest(raw, hostIncarnationId);
      if (!parsed.ok || JSON.stringify(parsed.request.input) !== frame.argumentsJson || !frame.canDeliver())
        return Promise.resolve(forbidden);
      const dispatch = frame.dispatch;
      frame.dispatch = undefined;
      frame.forwarded = true;
      let acceptingProof = true;
      let provedNoWork = false;
      let validReturn = false;
      const pending = dispatch(() => {if (acceptingProof) provedNoWork = true;});
      const observed = observeOriginalHeadlessPromise(pending, value => {
        acceptingProof = false;
        if (!validReturn) return unconfirmed;
        const result = readReply(value);
        // Only the source owns a nonentry observation. Require both its
        // explicit witness and a closed outcome with no new issue evidence.
        if (provedNoWork && (result.ok || knownNoIssueCodes.has(result.code))) fenceBackgroundWork();
        return frame.canDeliver() ? result : unconfirmed;
      }, () => {acceptingProof = false; return unconfirmed;});
      if (!observed || Object.getOwnPropertyDescriptor(pending, "then")) {
        acceptingProof = false;
        if (observed) void Promise.prototype.then.call(observed, undefined, () => {});
        throw failure();
      }
      validReturn = true;
      return observed as Promise<HeadlessApprovedTurnResult>;
    },
  }));
  if (!entry) throw failure();

  const run = async (raw: HeadlessApprovedTurnRequest, actor: ExternalHeadlessConversationActor,
    deliveryCurrent: () => boolean, dispatch: DispatchNewConversation): Promise<HeadlessApprovedTurnResult> => {
    try {
      if (!open || types.isProxy(actor) || types.isProxy(deliveryCurrent) || typeof deliveryCurrent !== "function" ||
          types.isProxy(dispatch) || typeof dispatch !== "function") return forbidden;
      const parsed = readRequest(raw, hostIncarnationId);
      if (!parsed.ok) return parsed;
      const fields = readStrictPassiveRecord(actor, [...actorKeys, "isCurrent"]);
      const actorCurrent = originalModelMethod(actor, "isCurrent", failure);
      const {organizationId, principalId, registeredClientId, workspaceId} = fields;
      if (Object.keys(fields).length !== actorKeys.length + 1 || !actorCurrent || !isOrganizationId(organizationId) ||
          !isHeadlessHostIncarnationId(registeredClientId) || typeof principalId !== "string" || !principalId ||
          principalId.length > 512 || workspaceId !== parsed.request.input.workspaceId) return forbidden;
      const sameActor = () => {
        const current = readStrictPassiveRecord(actor, [...actorKeys, "isCurrent"]);
        return Object.keys(current).length === actorKeys.length + 1 && current.isCurrent === actorCurrent &&
          actorKeys.every(key => current[key] === fields[key]);
      };
      const owns = () => {
        try {return open && sameActor() && originalModelMethod(tools, "prepare", failure) === prepare &&
          originalModelPositive(isCurrent) && originalModelPositive(() => Reflect.apply(actorCurrent, actor, [])) && open && sameActor();}
        catch {return false;}
      };
      const canDeliver = () => {
        try {return owns() && originalModelPositive(deliveryCurrent) && owns();} catch {return false;}
      };
      if (!canDeliver()) return forbidden;
      const argumentsJson = JSON.stringify(parsed.request.input);
      const frame: Frame = {argumentsJson, canDeliver, dispatch, forwarded: false};
      const toolInput = Object.freeze({name: HEADLESS_APPROVED_TURN_TOOL, argumentsJson});
      const original = Reflect.apply(prepare, tools, [toolInput, Object.freeze({signal: new AbortController().signal, isCurrent: canDeliver})]) as
        ReturnType<FrontierAssistantToolInvocationPort["prepare"]>;
      if (!original || !canDeliver()) return forbidden;
      const owner: HeadlessAutomationOwner = Object.freeze({hostIncarnationId, organizationId, principalId,
        registeredClientId, workspaceId: parsed.request.input.workspaceId, automationId: randomUUID(), isCurrent: owns});
      try {
        let reply: HeadlessApprovedTurnResult = unconfirmed;
        await automation.start(owner, Object.freeze({
          invoke() {
            const started = frames.run(frame, () => entry.run(() => original.invoke()));
            if (!started.entered) throw failure();
            return started.value;
          },
          isSettled: () => original.isSettled(),
        }), async delivery => {
          if (delivery.kind !== "started") throw failure();
          const envelope = delivery.acknowledgement;
          if (canDeliver() && envelope.kind === "reply") {
            const decoded = readReply(JSON.parse(envelope.resultJson));
            if (envelope.isError === !decoded.ok) reply = decoded;
          }
          return envelope;
        });
        return canDeliver() ? reply : unconfirmed;
      } catch {return frame.forwarded ? unconfirmed : unavailable;}
      finally {frame.dispatch = undefined;}
    } catch {return unavailable;}
  };

  return Object.freeze({run,
    closeAdmission() {open = false;},
    observeOriginalSettlement: () => automation.observeOriginalSettlement(),
  });
}
