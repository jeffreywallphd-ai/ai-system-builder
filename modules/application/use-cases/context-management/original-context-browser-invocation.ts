import {types} from "node:util";
import {normalizeContextManagementTransportCommand, normalizeContextRetrievalRequest,
  type ContextBrowserDetail, type ContextConversionReadiness, type ContextRetrievalRequest,
  type ContextRetrievalResult} from "../../../contracts/context-management";
import {readStrictPassiveRecord, type ContractResult} from "../../../contracts/shared";
import type {ApplicationRequestContext} from "../../ports";
import type {HeadlessAutomationInvocation} from "../../ports/headless-automation";
import type {ContextArtifactRuntimePort} from "../../ports/context-management";
import {ContextBrowserUseCases, type ContextBrowserUseCasesDependencies,
  type InspectContextSourceCommand} from "./context-browser.use-cases";
import {captureOriginalContextRequest} from "./original-context-generation-input";
import {captureOriginalModelData, originalModelMethod, originalModelServiceMethod} from "../model/original-model-task-support";

const unavailable = () => new Error("Original Context browser invocation is unavailable.");
const NativePromise = Promise, nativeThen = Promise.prototype.then;
const nativeSpecies = Object.getOwnPropertyDescriptor(NativePromise, Symbol.species);
type Observed = {readonly ok: true; readonly value: unknown} | {readonly ok: false};

/** Only our fixed native-Promise callbacks. Never read caller then/constructor
 * properties, and never assimilate a malformed cache result to a Boolean. */
function observe(value: unknown): Promise<Observed> | undefined {
  try {
    if (!value || types.isProxy(value) || !types.isPromise(value) || Object.getPrototypeOf(value) !== NativePromise.prototype) return;
    const own = Object.getOwnPropertyDescriptor(value, "constructor"), inherited = Object.getOwnPropertyDescriptor(NativePromise.prototype, "constructor"),
      species = Object.getOwnPropertyDescriptor(NativePromise, Symbol.species);
    if (own && (!("value" in own) || own.value !== undefined && own.value !== NativePromise) ||
        !inherited || !("value" in inherited) || inherited.value !== NativePromise || !species ||
        species.get !== nativeSpecies?.get || species.set !== nativeSpecies?.set || species.value !== nativeSpecies?.value) return;
    const observed = new NativePromise<Observed>(resolve => {
      Reflect.apply(nativeThen, value, [(result: unknown) => resolve({ok: true, value: result}), () => resolve({ok: false})]);
    });
    // Drain a genuine rejection through the captured native implementation even
    // when an own then property makes it an unsupported operation response.
    if (Object.getOwnPropertyDescriptor(value, "then")) return;
    return observed;
  } catch {return;}
}
function data(owner: object, key: string): unknown {
  if (!owner || types.isProxy(owner)) throw unavailable();
  const property = Object.getOwnPropertyDescriptor(owner, key);
  if (property && !("value" in property) || !property && key in owner) throw unavailable();
  return property?.value;
}
const selections = {
  source: {method: "inspectSource", prepare: "prepareOriginalSourceInspection"},
  artifact: {method: "detail", prepare: "prepareOriginalArtifactInspection"},
  query: {method: "query", prepare: "prepareOriginalQuery"},
} as const;
type Selection = keyof typeof selections;
function freeze<T>(value: T): T {
  if (value && typeof value === "object") {Object.values(value).forEach(freeze); Object.freeze(value);} return value;
}

function prepare<T>(owner: OriginalContextBrowserInvocations, selection: Selection, command: unknown,
  rawContext?: ApplicationRequestContext): HeadlessAutomationInvocation<ContractResult<T>> | undefined {
  try {
    const dependencies = data(owner, "dependencies") as ContextBrowserUseCasesDependencies;
    const field = <K extends keyof ContextBrowserUseCasesDependencies>(key: K) => data(dependencies, key) as ContextBrowserUseCasesDependencies[K];
    const captured: ContextBrowserUseCasesDependencies = {catalog: field("catalog"), storageBindings: field("storageBindings"),
      storage: field("storage"), runtime: field("runtime"), embeddingModels: field("embeddingModels"), isAcceptingQueries: field("isAcceptingQueries"),
      generation: field("generation"), deleteArtifact: field("deleteArtifact"), workspaceRepository: field("workspaceRepository"),
      workspaceAuthorization: field("workspaceAuthorization")};
    const bindings = Object.entries(captured).map(([key, value]) => ({key, value}));
    const runtime = captured.runtime, selected = selections[selection];
    const original = originalModelMethod(runtime, selected.prepare, unavailable);
    if (!original) return;
    const context = captureOriginalContextRequest(rawContext);
    const current = () => data(owner, "dependencies") === dependencies &&
      bindings.every(binding => data(dependencies, binding.key) === binding.value) &&
      originalModelMethod(runtime, selected.prepare, unavailable) === original;
    let invoked = false, closed = false, fault = false, confirmed = false, observing = false, factoryEntered = false, unused = false;
    let child: {receiver: {invoke: Function; isSettled: Function}; invoke: Function; cache: Function; invoked: boolean} | undefined;
    const invokeNative = async <TValue>(key: typeof selected.prepare, input: unknown): Promise<TValue> => {
      if (closed || factoryEntered || key !== selected.prepare) {fault = true; throw unavailable();}
      if (!current()) throw unavailable();
      factoryEntered = true;
      let raw: unknown;
      try {raw = Reflect.apply(original, runtime, [input]);}
      catch {fault = true; throw unavailable();}
      if (raw === undefined) {unused = true; throw unavailable();}
      try {
        if (!raw || typeof raw !== "object" || types.isProxy(raw)) throw unavailable();
        const fields = readStrictPassiveRecord(raw, ["invoke", "isSettled"]);
        if (Object.keys(fields).length !== 2 || typeof fields.invoke !== "function" || types.isProxy(fields.invoke) ||
            typeof fields.isSettled !== "function" || types.isProxy(fields.isSettled) || types.isAsyncFunction(fields.isSettled)) throw unavailable();
        child = {receiver: raw as {invoke: Function; isSettled: Function}, invoke: fields.invoke, cache: fields.isSettled, invoked: false};
      } catch {fault = true; observe(raw); throw unavailable();}
      if (!current()) {unused = true; throw unavailable();}
      child.invoked = true;
      const result = observe(Reflect.apply(child.invoke, child.receiver, []));
      if (!result) {fault = true; throw unavailable();}
      const observed = await result;
      if (!observed.ok) throw unavailable();
      if (!current()) throw unavailable();
      return observed.value as TValue;
    };
    const ownedRuntime: ContextArtifactRuntimePort = {
      inspectSource: input => invokeNative("prepareOriginalSourceInspection", input),
      inspectArtifact: input => invokeNative("prepareOriginalArtifactInspection", input),
      query: input => invokeNative("prepareOriginalQuery", input),
    };
    // Normal browser methods are stateless. Reuse their actual policy over the
    // same captured ports, with only this fixed runtime facade replaced. The
    // existing browser's approved-query task owner is not copied or replaced.
    const caller = new ContextBrowserUseCases({...captured, runtime: ownedRuntime});
    const runner = originalModelServiceMethod(caller, selected.method, unavailable);
    const callCurrent = () => current() && originalModelServiceMethod(caller, selected.method, unavailable) === runner;
    return Object.freeze({async invoke() {
      if (invoked) throw unavailable(); invoked = true;
      try {
        if (!callCurrent()) throw unavailable();
        const response = observe(Reflect.apply(runner, caller, [command, context]));
        if (!response) {fault = true; throw unavailable();}
        const result = await response;
        if (!result.ok || !callCurrent()) throw unavailable();
        return result.value as ContractResult<T>;
      } catch {throw unavailable();}
      finally {closed = true;}
    }, async isSettled() {
      if (confirmed) return true;
      if (!invoked || !closed || fault) return false;
      if (!factoryEntered || unused) {confirmed = true; return true;}
      if (!child?.invoked) return false;
      if (observing) {fault = true; return false;}
      observing = true;
      try {
        if (originalModelMethod(child.receiver, "isSettled", unavailable) !== child.cache) {fault = true; return false;}
        const cached: unknown = Reflect.apply(child.cache, child.receiver, []);
        if (typeof cached !== "boolean") {fault = true; observe(cached); return false;}
        if (cached && !fault && closed && originalModelMethod(child.receiver, "isSettled", unavailable) === child.cache) confirmed = true;
        return confirmed;
      } catch {fault = true; return false;}
      finally {observing = false;}
    }});
  } catch {return;}
}

/** Private original normal browser calls; never a transport or permission grant. */
export class OriginalContextBrowserInvocations {
  constructor(private readonly dependencies: ContextBrowserUseCasesDependencies) {}

  prepareSourceInspection(raw: InspectContextSourceCommand, context?: ApplicationRequestContext): HeadlessAutomationInvocation<ContractResult<ContextConversionReadiness>> | undefined {
    try {
      const captured = captureOriginalModelData(raw, unavailable);
      readStrictPassiveRecord(captured, ["artifactId", "chunking", "sourceChecks"]);
      const command = normalizeContextManagementTransportCommand({action: "source-inspect", ...captured});
      if (command.action !== "source-inspect") return;
      return prepare(this, "source", freeze({artifactId: command.artifactId, chunking: command.chunking,
        ...(command.sourceChecks ? {sourceChecks: command.sourceChecks} : {})}), context);
    } catch {return;}
  }
  prepareArtifactDetail(raw: string, context?: ApplicationRequestContext): HeadlessAutomationInvocation<ContractResult<ContextBrowserDetail>> | undefined {
    try {
      const command = normalizeContextManagementTransportCommand({action: "browser-detail", artifactId: raw});
      if (command.action !== "browser-detail") return;
      return prepare(this, "artifact", command.artifactId, context);
    } catch {return;}
  }
  prepareQuery(raw: ContextRetrievalRequest, context?: ApplicationRequestContext): HeadlessAutomationInvocation<ContractResult<ContextRetrievalResult>> | undefined {
    try {
      if (types.isProxy(raw)) return;
      const row = readStrictPassiveRecord(raw, ["artifactId", "query", "maximumResults", "embeddingDevice"]);
      if (typeof row.artifactId !== "string" || typeof row.query !== "string") return;
      const query = normalizeContextRetrievalRequest(row as unknown as ContextRetrievalRequest);
      return prepare(this, "query", freeze(query), context);
    } catch {return;}
  }
}
