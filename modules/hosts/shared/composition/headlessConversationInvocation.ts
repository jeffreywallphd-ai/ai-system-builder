import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import type {HeadlessAutomationInvocation} from "../../../application/ports/headless-automation";
import type {SubmitConversationTurnUseCase, SubmitConversationTurnCommand, SubmitConversationTurnResult,
  DelegatedConversationTurnFence} from "../../../application/use-cases/conversations/submit-conversation-turn.use-case";
import {captureOriginalModelData, originalModelMethod, originalModelServiceMethod} from "../../../application/use-cases/model/original-model-task-support";
import {observeOriginalHeadlessPromise} from "./originalHeadlessPromise";

export type OriginalHeadlessConversationSubmit = Pick<SubmitConversationTurnUseCase, "execute"> &
  Partial<Pick<SubmitConversationTurnUseCase, "prepareOriginalDelegatedConversationInvocation">>;
export interface OriginalHeadlessConversationRegistration {
  readonly retainOriginalInvocation?: (invocation: HeadlessAutomationInvocation<unknown>) => boolean;
}
const unavailable = () => new Error("Original headless conversation registration is unavailable.");
const native = async <T>(pending: unknown): Promise<T> => {
  const observed = observeOriginalHeadlessPromise(pending, value => captureOriginalModelData(value), () => {throw unavailable();});
  if (!observed || Object.getOwnPropertyDescriptor(pending, "then")) {
    if (observed) observeOriginalHeadlessPromise(observed, () => undefined, () => undefined);
    throw unavailable();
  }
  return await observed as T;
};

/** Capture selection at host composition. Binding an original submit source is
 * inert; selected registration always precedes its application/model effects. */
export function composeHeadlessConversationRegistration(options: OriginalHeadlessConversationRegistration) {
  const retain = originalModelMethod(options, "retainOriginalInvocation", unavailable);
  const current = () => originalModelMethod(options, "retainOriginalInvocation", unavailable) === retain;
  return (source: OriginalHeadlessConversationSubmit): ((command: SubmitConversationTurnCommand,
    delegation: DelegatedConversationTurnFence) => Promise<SubmitConversationTurnResult>) => {
    if (!retain) return (command, delegation) => source.execute(command, delegation);
    let factory: Function | undefined;
    try {factory = originalModelServiceMethod(source, "prepareOriginalDelegatedConversationInvocation", unavailable);} catch { /* Selected absence refuses below. */ }
    return async (command, delegation) => {
      if (!factory || !current() || originalModelServiceMethod(source, "prepareOriginalDelegatedConversationInvocation", unavailable) !== factory)
        throw unavailable();
      const invocation: unknown = Reflect.apply(factory, source, [command, delegation]);
      if (!invocation || typeof invocation !== "object" || types.isProxy(invocation) || types.isPromise(invocation)) {
        observeOriginalHeadlessPromise(invocation, () => undefined, () => undefined); throw unavailable();
      }
      const fields = readStrictPassiveRecord(invocation, ["invoke", "isSettled"]);
      const receiver = invocation as HeadlessAutomationInvocation<SubmitConversationTurnResult>;
      const invoke = originalModelMethod(receiver, "invoke", unavailable), cache = originalModelMethod(receiver, "isSettled", unavailable);
      if (Object.keys(fields).length !== 2 || !invoke || !cache) throw unavailable();
      const accepted: unknown = Reflect.apply(retain, options, [invocation]);
      if (accepted !== true) {observeOriginalHeadlessPromise(accepted, () => undefined, () => undefined); throw unavailable();}
      if (!current() || originalModelServiceMethod(source, "prepareOriginalDelegatedConversationInvocation", unavailable) !== factory ||
          originalModelMethod(receiver, "invoke", unavailable) !== invoke || originalModelMethod(receiver, "isSettled", unavailable) !== cache)
        throw unavailable();
      const result = captureOriginalModelData(await native<SubmitConversationTurnResult>(Reflect.apply(invoke, invocation, [])));
      if (result?.kind !== "success" && result?.kind !== "failure") throw unavailable();
      return result;
    };
  };
}
