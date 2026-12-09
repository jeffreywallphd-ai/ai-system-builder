import {types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import type {ConversationTurnInvocationPort, ConversationTurnInvocationRequest, ConversationTurnInvocationOutcome,
  OriginalConversationInvocation} from "../../../application/ports/conversational-execution";
import {captureOriginalConversationRequest} from "../../../adapters/runtime/conversational-text-generation/original-conversation-input";
import {originalModelMethod} from "../../../application/use-cases/model/original-model-task-support";
import {observeOriginalHeadlessPromise} from "./originalHeadlessPromise";
import {captureOriginalConversationOutcome} from "./ordinaryTrainingAutomation";

const unavailable = () => new Error("Original lazy conversation source is unavailable.");
type Observed = {ok: true; value: unknown} | {ok: false};
function observe(value: unknown): Promise<Observed> | undefined {
  const result = observeOriginalHeadlessPromise(value, value => ({ok: true, value}), () => ({ok: false}));
  if (!result || Object.getOwnPropertyDescriptor(value, "then")) return;
  return result as Promise<Observed>;
}

/** Resolve only the original adapter on invoke. The private source exists before
 * that await; neither a failed resolver nor an unknown factory supplies proof. */
export function composeLazyOriginalConversationPort(input: {readonly resolve: () => Promise<ConversationTurnInvocationPort>}): ConversationTurnInvocationPort {
  const resolver = originalModelMethod(input, "resolve", unavailable);
  if (!resolver) throw unavailable();
  const current = () => originalModelMethod(input, "resolve", unavailable) === resolver;
  const port: ConversationTurnInvocationPort = {async invokeConversationTurn(request) {
    return (await Reflect.apply(resolver, input, [])).invokeConversationTurn(request);
  }};
  Object.defineProperty(port, "prepareOriginalConversationInvocation", {value(raw: ConversationTurnInvocationRequest): OriginalConversationInvocation | undefined {
    try {
      if (!current()) return;
      let captured: ConversationTurnInvocationRequest | undefined = captureOriginalConversationRequest(raw);
      let invoked = false, closed = false, fault = false, unused = false, confirmed = false, observing = false;
      let child: {receiver: OriginalConversationInvocation; invoke: Function; cache: Function} | undefined;
      return Object.freeze({async invoke(): Promise<ConversationTurnInvocationOutcome> {
        if (invoked) return {status: "unavailable"}; invoked = true;
        const request = captured!; captured = undefined;
        try {
          if (!current()) {unused = true; return {status: "unavailable"};}
          const resolving = observe(Reflect.apply(resolver, input, []));
          if (!resolving) {fault = true; return {status: "unavailable"};}
          const resolved = await resolving;
          if (!resolved.ok || !current() || !resolved.value || typeof resolved.value !== "object" || types.isProxy(resolved.value)) {
            fault = true; return {status: "unavailable"};
          }
          const source = resolved.value as ConversationTurnInvocationPort;
          const factory = originalModelMethod(source, "prepareOriginalConversationInvocation", unavailable);
          if (!factory) {fault = true; return {status: "unavailable"};}
          let rawChild: unknown;
          try {rawChild = Reflect.apply(factory, source, [request]);} catch {fault = true; return {status: "unavailable"};}
          if (rawChild === undefined) {unused = true; return {status: "unavailable"};}
          try {
            if (!rawChild || typeof rawChild !== "object" || types.isProxy(rawChild)) throw unavailable();
            const methods = readStrictPassiveRecord(rawChild, ["invoke", "isSettled"]);
            if (Object.keys(methods).length !== 2 || typeof methods.invoke !== "function" || typeof methods.isSettled !== "function" ||
                types.isProxy(methods.invoke) || types.isProxy(methods.isSettled) || types.isAsyncFunction(methods.isSettled)) throw unavailable();
            child = {receiver: rawChild as OriginalConversationInvocation, invoke: methods.invoke, cache: methods.isSettled};
          } catch {fault = true; observe(rawChild); return {status: "unavailable"};}
          if (!current() || originalModelMethod(source, "prepareOriginalConversationInvocation", unavailable) !== factory) {
            // The original factory returned an inert source; do not enter it
            // after replacement. No model invocation has been called.
            unused = true; return {status: "unavailable"};
          }
          const response = observe(Reflect.apply(child.invoke, child.receiver, []));
          if (!response) {fault = true; return {status: "unavailable"};}
          const outcome = await response;
          if (!outcome.ok || !current() || originalModelMethod(source, "prepareOriginalConversationInvocation", unavailable) !== factory)
            return {status: "unavailable"};
          // Return only reconstructed fixed data. Returning an untrusted object
          // from an async function could otherwise assimilate its then getter.
          try {return captureOriginalConversationOutcome(outcome.value);} catch {return {status: "unavailable"};}
        } catch {fault = true; return {status: "unavailable"};}
        finally {closed = true;}
      }, isSettled() {
        if (confirmed) return true;
        if (!invoked || !closed || fault) return false;
        if (unused) {confirmed = true; return true;}
        if (!child || observing) {fault = true; return false;}
        observing = true;
        try {
          if (originalModelMethod(child.receiver, "isSettled", unavailable) !== child.cache) {fault = true; return false;}
          const result: unknown = Reflect.apply(child.cache, child.receiver, []);
          if (typeof result !== "boolean") {fault = true; observe(result); return false;}
          if (result && !fault && originalModelMethod(child.receiver, "isSettled", unavailable) === child.cache) confirmed = true;
          return confirmed;
        } catch {fault = true; return false;}
        finally {observing = false;}
      }});
    } catch {return;}
  }});
  return port;
}
