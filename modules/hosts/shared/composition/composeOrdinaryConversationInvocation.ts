import {AsyncResource} from "node:async_hooks";
import {randomUUID} from "node:crypto";
import {isOrganizationId} from "../../../contracts/organization";
import {isWorkspaceId} from "../../../contracts/workspace";
import {isHeadlessHostIncarnationId} from "../../../contracts/headless";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import type {ApplicationRequestContext} from "../../../application/ports";
import type {DurableAutomationAdmissionPort, HeadlessAutomationOwner} from "../../../application/ports/headless-automation";
import type {ConversationTurnInvocationPort, ConversationTurnInvocationRequest} from "../../../application/ports/conversational-execution";
import {captureOriginalConversationRequest} from "../../../adapters/runtime/conversational-text-generation/original-conversation-input";
import {captureOriginalModelData, originalModelMethod} from "../../../application/use-cases/model/original-model-task-support";
import {OrdinaryConversationAutomation} from "./ordinaryTrainingAutomation";
import {composeLazyOriginalConversationPort} from "./composeLazyOriginalConversationPort";
import {observeOriginalHeadlessPromise} from "./originalHeadlessPromise";

export type OrdinaryConversationScope = Readonly<Pick<ConversationTurnInvocationRequest, "source" | "runtime">>;

export interface OrdinaryConversationAdmission {
  readonly admission: DurableAutomationAdmissionPort;
  readonly hostIncarnationId: HeadlessAutomationOwner["hostIncarnationId"];
  readonly registeredClientId: string;
  getAuthoritativeContext(): ApplicationRequestContext | undefined;
  isHostCurrent(): boolean;
  /** Reuse current workspace/Model/session authority. Contains no protected text. */
  checkAllowed(scope: OrdinaryConversationScope): Promise<boolean>;
}
const unavailable = () => new Error("Original conversation admission is unavailable.");
const positive = (call: () => unknown) => {
  try {
    const value = call();
    if (typeof value !== "boolean") {observeOriginalHeadlessPromise(value, () => undefined, () => undefined); return false;}
    return value;
  } catch {return false;}
};

/** Private construction-time binding, never a request or settings option. */
export function composeOrdinaryConversationInvocation(input: {readonly source: ConversationTurnInvocationPort;
  readonly readSource: () => ConversationTurnInvocationPort;
  readonly readAdmission?: () => OrdinaryConversationAdmission | undefined}) {
  const source = input.source, readSource = input.readSource, readAdmission = input.readAdmission, configuration = readAdmission?.();
  if (!configuration) return {port: source, selected: false, observeOriginalSettlement: undefined};
  const admission = configuration.admission, host = configuration.hostIncarnationId, client = configuration.registeredClientId;
  const contextMethod = originalModelMethod(configuration, "getAuthoritativeContext", unavailable),
    hostCurrent = originalModelMethod(configuration, "isHostCurrent", unavailable),
    checkAllowed = originalModelMethod(configuration, "checkAllowed", unavailable),
    prepare = originalModelMethod(source, "prepareOriginalConversationInvocation", unavailable);
  if (!contextMethod || !hostCurrent || !checkAllowed || !isHeadlessHostIncarnationId(host) || typeof client !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(client)) throw unavailable();
  const current = () => {
    if (input.source !== source || input.readSource !== readSource || readSource() !== source || input.readAdmission !== readAdmission ||
        readAdmission!() !== configuration || configuration.admission !== admission || configuration.hostIncarnationId !== host ||
        configuration.registeredClientId !== client || originalModelMethod(configuration, "getAuthoritativeContext", unavailable) !== contextMethod ||
        originalModelMethod(configuration, "isHostCurrent", unavailable) !== hostCurrent ||
        originalModelMethod(configuration, "checkAllowed", unavailable) !== checkAllowed ||
        !positive(() => Reflect.apply(hostCurrent, configuration, [])) ||
        originalModelMethod(source, "prepareOriginalConversationInvocation", unavailable) !== prepare) throw unavailable();
  };
  const actor = () => {
    current();
    const row = readStrictPassiveRecord(captureOriginalModelData(Reflect.apply(contextMethod, configuration, []), unavailable),
      ["organizationId", "principalId", "workspaceId", "requestId", "correlationId"]);
    if (!isOrganizationId(row.organizationId) || typeof row.principalId !== "string" || !row.principalId.trim()) throw unavailable();
    return row as Readonly<ApplicationRequestContext>;
  };
  const sameActor = (expected: ApplicationRequestContext, publication = false) => {
    const actual = actor();
    for (const key of ["organizationId", "principalId", "workspaceId", ...(publication ? ["requestId", "correlationId"] as const : [])] as const)
      if (actual[key] !== expected[key]) throw unavailable();
  };
  const automation = new OrdinaryConversationAutomation(admission);
  const fixedSource: ConversationTurnInvocationPort = {async invokeConversationTurn() {return {status: "unavailable"};}};
  Object.defineProperty(fixedSource, "prepareOriginalConversationInvocation", {value(request: ConversationTurnInvocationRequest) {
    // A local lineage refusal precedes the original factory. Its actual throw
    // or malformed return must remain unknown under the already acquired lane.
    try {current();} catch {return;}
    if (!prepare) return;
    return Reflect.apply(prepare, source, [request]);
  }});
  const originalSource = composeLazyOriginalConversationPort({resolve: async () => fixedSource});
  const port: ConversationTurnInvocationPort = {async invokeConversationTurn(raw) {
    try {
      const request = captureOriginalConversationRequest(raw), authoritative = actor(), permission = request.dispatchFence;
      if (!prepare || !isWorkspaceId(request.source.workspaceId) ||
          authoritative.workspaceId !== undefined && authoritative.workspaceId !== request.source.workspaceId) throw unavailable();
      const scope = Object.freeze({source: request.source, runtime: request.runtime});
      const allowed = async () => {
        sameActor(authoritative);
        const returned: unknown = Reflect.apply(checkAllowed, configuration, [scope]);
        const checked = observeOriginalHeadlessPromise(returned,
          value => value === true, () => false);
        if (!checked || Object.getOwnPropertyDescriptor(returned, "then") || await checked !== true) throw unavailable();
        sameActor(authoritative);
        if (permission && (permission.isCurrent() !== true || await permission.check() !== true || permission.isCurrent() !== true)) throw unavailable();
        sameActor(authoritative);
      };
      const fenced = Object.freeze({...request, dispatchFence: Object.freeze({async check() {
        try {await allowed(); return true;} catch {return false;}
      }, isCurrent() {try {sameActor(authoritative); return !permission || permission.isCurrent() === true;} catch {return false;}}})});
      // This known inert source exists before acquisition. The original port's
      // factory is entered only inside its admitted invocation, so uncertain
      // factory behavior cannot escape the shared ownership boundary.
      const original = originalSource.prepareOriginalConversationInvocation!(fenced);
      if (!original) throw unavailable();
      const invoke = original.invoke, cache = original.isSettled;
      const invocation = Object.freeze({invoke: AsyncResource.bind(() => {
        if (originalModelMethod(original, "invoke", unavailable) !== invoke) throw unavailable();
        return Reflect.apply(invoke, original, []);
      }), async isSettled() {
        return Reflect.apply(cache, original, []) === true;
      }});
      await allowed(); sameActor(authoritative, true);
      const owner: HeadlessAutomationOwner = Object.freeze({hostIncarnationId: host, registeredClientId: client,
        organizationId: authoritative.organizationId!, principalId: authoritative.principalId!, workspaceId: request.source.workspaceId,
        automationId: randomUUID(), isCurrent: () => {try {sameActor(authoritative); return true;} catch {return false;}}});
      return await automation.start(owner, invocation, async outcome => {
        await allowed(); sameActor(authoritative, true);
        if (outcome.kind === "failed") throw unavailable();
        return outcome.acknowledgement;
      });
    } catch {return {status: "unavailable"};}
  }};
  // Delegated Submit has already reserved its original chat lane. Preserve its
  // inert source factory without recursively entering normal admission. The
  // same original current actor, Model and dispatch permissions still apply.
  Object.defineProperty(port, "prepareOriginalConversationInvocation", {value(raw: ConversationTurnInvocationRequest) {
    try {
      const request = captureOriginalConversationRequest(raw), authoritative = actor(), permission = request.dispatchFence;
      if (!prepare || !isWorkspaceId(request.source.workspaceId) ||
          authoritative.workspaceId !== undefined && authoritative.workspaceId !== request.source.workspaceId) return;
      const scope = Object.freeze({source: request.source, runtime: request.runtime});
      const fence = Object.freeze({isCurrent: AsyncResource.bind(() => {
        try {sameActor(authoritative); return !permission || permission.isCurrent() === true;} catch {return false;}
      }), check: AsyncResource.bind(async () => {
        try {
          sameActor(authoritative);
          const returned: unknown = Reflect.apply(checkAllowed, configuration, [scope]);
          const checked = observeOriginalHeadlessPromise(returned, value => value === true, () => false);
          if (!checked || Object.getOwnPropertyDescriptor(returned, "then") || await checked !== true) return false;
          sameActor(authoritative);
          if (permission && (permission.isCurrent() !== true || await permission.check() !== true || permission.isCurrent() !== true)) return false;
          sameActor(authoritative); return true;
        } catch {return false;}
      })});
      return originalSource.prepareOriginalConversationInvocation!(Object.freeze({...request, dispatchFence: fence}));
    } catch {return;}
  }});
  return {port, selected: true, observeOriginalSettlement: automation.observeOriginalSettlement.bind(automation)};
}
