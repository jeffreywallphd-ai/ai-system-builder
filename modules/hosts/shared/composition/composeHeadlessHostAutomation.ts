import {types} from "node:util";
import {createRootHeadlessToolEntry, type RootHeadlessToolEntryOptions, type RootHeadlessToolContext} from "./rootHeadlessToolEntry";
import {randomUUID} from "node:crypto";
import {hasFrozenOwnDataValues} from "./frozenSourceRecord";
import {AsyncLocalStorage} from "node:async_hooks";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import {HEADLESS_APPROVED_TURN_OPERATION, readHeadlessSystemReleasePreparationRequest} from "../../../contracts/headless";
import type {HeadlessToolBrokerPort, HeadlessToolCallContext} from "../../../application/ports/headless-tools";
import type {DurableAutomationAdmissionPort, HeadlessAutomationOwner} from "../../../application/ports/headless-automation";
import {originalModelMethod, originalModelPositive} from "../../../application/use-cases/model/original-model-task-support";
import {createHeadlessToolBroker} from "../../../adapters/transport/headless-mcp/createHeadlessToolBroker";
import {HEADLESS_TOOL_DISCOVERY_BYTES} from "../../../adapters/transport/headless-mcp/headlessToolCatalogLimits";
import {composeHostAutomationAdmission, type HostAutomationAdmissionOptions} from "./composeHostAutomationAdmission";
import {composeOriginalModelInvocationScope, registerOriginalHeadlessHostAssembly,
  type OriginalHeadlessRootRetirementObserver} from "./originalModelInvocationScope";
import {observeOriginalHeadlessPromise} from "./originalHeadlessPromise";
import {composeFrontierAssistantController} from "./composeFrontierAssistantController";
import {composeHeadlessAutomationClient} from "./composeHeadlessAutomationClient";
import {composeRetainedHeadlessAutomation} from "./composeRetainedHeadlessAutomation";
import {composeInAppFrontierAssistant, type InAppFrontierAssistantOptions, type RootInAppFrontierAssistantOptions, type InAppFrontierInvocation} from "./composeInAppFrontierAssistant";
import type {InAppAssistantSourceFactory} from "../../../application/ports/frontier-assistant";
import {createHeadlessUserInputService} from "../../../application/services/headless-user-input/headless-user-input.service";
import {ASSISTANT_LOOP_CEILINGS} from "../../../application/services/frontier-assistant/bounded-frontier-assistant.service";
import {HEADLESS_QUESTION_TOOL_NAME} from "../../../application/services/headless-user-input/headless-question-tool-broker";
import {composeInAppQuestionToolView, composeInAppQuestionTurn, type InAppQuestionTurnFactory} from "./composeInAppQuestionTurn";
import {composeExternalHeadlessQuestionChannel, type ExternalHeadlessQuestionInvocation,
  type RootExternalHeadlessQuestionOptions} from "./composeExternalHeadlessQuestionChannel";
import {composeHeadlessImageExternalEntry, type RootExternalHeadlessImageOptions} from "./composeHeadlessImageExternalEntry";

import {composeHeadlessConversationExternalEntry} from "./composeHeadlessConversationExternalEntry";
import type {HeadlessApprovedTurnResult} from "../../../contracts/headless";

type Catalog = Omit<Parameters<typeof createHeadlessToolBroker>[0], "privateApprovedTurnState">;
type RootExternalConversation = ReturnType<typeof composeHeadlessConversationExternalEntry> & {waitForOperations(): Promise<void>};
type Assistant = Omit<Parameters<typeof composeFrontierAssistantController>[0], "documents" | "broker" | "tools" | "admission">;
export interface HeadlessHostAutomationOptions {
  readonly host: HostAutomationAdmissionOptions;
  readonly catalog: Catalog;
  readonly assistant: Assistant;
}
const hostKeys = ["documents", "hostIncarnationId", "isHostCurrent", "isAdmissionReady"] as const;
const catalogFlags = ["managed", "enablePlanReview", "enableModelTaskControl", "enableAuthoring", "enableConversation",
  "enableManagedConsent", "enableManagedDelivery", "enablePresentation", "enableImageActions", "enableWorkspaceActions",
  "enableManagedWorkspaceActions", "enableAppSettingsReadiness"] as const;
const catalogKeys = [...catalogFlags, "forward", "guides"] as const;
const assistantKeys = ["credentials", "containsProtectedContent", "policy", "requestReview", "now", "fetch"] as const;
const ownerKeys = ["hostIncarnationId", "organizationId", "workspaceId", "principalId", "registeredClientId", "automationId"] as const;
const unavailable = () => new Error("Shared host automation is unavailable.");

/** Private host composition, never a request DTO. One original host coordinator
 * serves normal entry and both chat paths. Construction reads no credentials,
 * policy, readiness, storage, model or provider. It grants no permission and
 * supplies no historical recovery, public activation or new source executor. */
export function composeHeadlessHostAutomation(options: HeadlessHostAutomationOptions) {
  if (types.isProxy(options)) throw unavailable();
  const fields = readStrictPassiveRecord(options, ["host", "catalog", "assistant"]);
  if (Object.keys(fields).length !== 3) throw unavailable();
  const host = fields.host as HostAutomationAdmissionOptions, catalog = fields.catalog as Catalog, assistant = fields.assistant as Assistant;
  const hostFields = readStrictPassiveRecord(host, hostKeys), catalogFields = readStrictPassiveRecord(catalog, catalogKeys),
    assistantFields = readStrictPassiveRecord(assistant, assistantKeys);
  if (Object.keys(hostFields).length !== hostKeys.length) throw unavailable();
  const physical = originalModelMethod(host, "isHostCurrent", unavailable), ready = originalModelMethod(host, "isAdmissionReady", unavailable),
    forward = originalModelMethod(catalog, "forward", unavailable), protect = originalModelMethod(assistant, "containsProtectedContent", unavailable),
    policy = originalModelMethod(assistant, "policy", unavailable), review = originalModelMethod(assistant, "requestReview", unavailable),
    now = originalModelMethod(assistant, "now", unavailable), fetch = originalModelMethod(assistant, "fetch", unavailable);
  if (!physical || !ready || !protect || !policy || !review || !assistantFields.credentials ||
      catalogFlags.some(key => catalogFields[key] !== undefined && typeof catalogFields[key] !== "boolean")) throw unavailable();
  const identityGuard = (owner: unknown, keys: readonly string[], captured: Record<string, unknown>) => {
    const immutable = hasFrozenOwnDataValues(owner, Object.fromEntries(keys.map(key => [key, captured[key]])));
    return () => {
      if (immutable) return true;
      const current = readStrictPassiveRecord(owner, keys);
      return Object.keys(current).length === Object.keys(captured).length && keys.every(key => current[key] === captured[key]);
    };
  };
  const sameInput = identityGuard(options, ["host", "catalog", "assistant"], fields),
    sameHostFields = identityGuard(host, hostKeys, hostFields), sameCatalog = identityGuard(catalog, Object.keys(catalogFields), catalogFields),
    sameAssistant = identityGuard(assistant, assistantKeys, assistantFields);
  const sameHost = () => {
    try {return sameHostFields();} catch {return false;}
  };
  const fixed = () => {
    try {return sameInput() && sameHost() && sameCatalog() && sameAssistant();} catch {return false;}
  };
  const physicalCurrent = () => sameHost() && originalModelPositive(() => Reflect.apply(physical, host, [])) && sameHost();
  let accepting = true;
  let externalImages: {readonly options:RootExternalHeadlessImageOptions; readonly source:ReturnType<typeof composeHeadlessImageExternalEntry>} | undefined;
  let externalConversation: RootExternalConversation | undefined;
  let rootConnected = false;
  let rootCurrent: (() => boolean) | undefined;
  let rootRetirement: {readonly receiver: OriginalHeadlessRootRetirementObserver; readonly method: Function; readonly current: Function;
    readonly same: () => boolean} | undefined;
  const originalRoot = () => {
    if (!rootConnected) return true;
    if (!rootRetirement || !rootCurrent) return false;
    try {
      return rootRetirement.same() && originalModelPositive(rootCurrent) &&
        originalModelPositive(() => Reflect.apply(rootRetirement!.current, rootRetirement!.receiver, [])) && rootRetirement.same() && originalModelPositive(rootCurrent);
    } catch {return false;}
  };
  const retained = composeRetainedHeadlessAutomation();
  const admissionReady = () => accepting && retained.isCurrent() && fixed() && physicalCurrent() &&
    originalRoot() && originalModelPositive(() => Reflect.apply(ready, host, [])) && accepting && fixed() && physicalCurrent() && originalRoot();
  const hostOwner = composeHostAutomationAdmission({documents: host.documents, hostIncarnationId: host.hostIncarnationId,
    isHostCurrent: physicalCurrent, isAdmissionReady: admissionReady});
  const admission = Object.freeze<DurableAutomationAdmissionPort>({async acquire(owner) {
    let owned: HeadlessAutomationOwner;
    try {
      const fields = readStrictPassiveRecord(owner, [...ownerKeys, "isCurrent"]);
      const current = originalModelMethod(owner, "isCurrent", unavailable);
      if (Object.keys(fields).length !== ownerKeys.length + 1 || !current || fields.hostIncarnationId !== host.hostIncarnationId) return {kind: "unavailable"};
      const identity = Object.freeze(Object.fromEntries(ownerKeys.map(key => [key, fields[key]]))) as unknown as Omit<HeadlessAutomationOwner, "isCurrent">;
      const same = () => {
        const latest = readStrictPassiveRecord(owner, [...ownerKeys, "isCurrent"]);
        return Object.keys(latest).length === ownerKeys.length + 1 && latest.isCurrent === current &&
          ownerKeys.every(key => latest[key] === identity[key]);
      };
      owned = Object.freeze({...identity, isCurrent() {
        try {return same() && originalModelPositive(() => Reflect.apply(current, owner, [])) && same();} catch {return false;}
      }});
    } catch {return {kind: "unavailable"};}
    if (!owned.isCurrent() || !admissionReady()) return {kind: "unavailable"};
    const observer = rootRetirement;
    if (observer) {
      try {
        const pending: unknown = Reflect.apply(observer.method, observer.receiver, []);
        const observed = observeOriginalHeadlessPromise(pending, value => {
          if (typeof value !== "boolean") throw unavailable(); return value;
        }, () => {throw unavailable();});
        if (!observed || Object.getOwnPropertyDescriptor(pending, "then")) {
          if (observed) void Promise.prototype.then.call(observed, undefined, () => {});
          return {kind: "unavailable"};
        }
        await observed;
        // False can include the normal Start currently acquiring this lane.
        // Only the original coordinator decides whether held work permits
        // admission; a Boolean or public task status never grants retirement.
        if (rootRetirement !== observer || !originalRoot()) return {kind: "unavailable"};
      } catch {return {kind: "unavailable"};}
    }
    if (!owned.isCurrent() || !admissionReady()) return {kind: "unavailable"};
    if (!await retained.observeOriginalSettlement()) return {kind: retained.isCurrent() ? "busy" : "unavailable"};
    if (!owned.isCurrent() || !admissionReady()) return {kind: "unavailable"};
    return hostOwner.admission.acquire(owned);
  }});

  let guides: Catalog["guides"];
  if (catalogFields.guides !== undefined) {
    const rows = readStrictPassiveRecord(catalogFields.guides, ["overview", "build-plans", "assets", "models", "context-inputs"]);
    let bytes = 0;
    for (const value of Object.values(rows)) {
      if (typeof value !== "string" || value.length > HEADLESS_TOOL_DISCOVERY_BYTES ||
          (bytes += Buffer.byteLength(value, "utf8")) > HEADLESS_TOOL_DISCOVERY_BYTES) throw unavailable();
    }
    guides = Object.freeze({...rows}) as Catalog["guides"];
  }
  const dispatches = new AsyncLocalStorage<{forwarded: boolean; questionEntered: boolean}>();
  const appInvocations = new AsyncLocalStorage<InAppFrontierInvocation>();
  const externalQuestions = new AsyncLocalStorage<ExternalHeadlessQuestionInvocation>();
  let externalRoot: {readonly options: RootExternalHeadlessQuestionOptions;
    readonly channel: ReturnType<typeof composeExternalHeadlessQuestionChannel>; readonly closeStore: () => void} | undefined;
  let finite: HeadlessToolBrokerPort;
  const captureCaller = (control: HeadlessToolCallContext) => {
    try {
      const fields = readStrictPassiveRecord(control, ["signal", "isCurrent"]);
      const signal = fields.signal as AbortSignal, current = originalModelMethod(control, "isCurrent", unavailable);
      const aborted = Object.getOwnPropertyDescriptor(AbortSignal.prototype, "aborted")?.get;
      if (Object.keys(fields).length !== 2 || !current || !aborted) return;
      const same = () => {
        const latest = readStrictPassiveRecord(control, ["signal", "isCurrent"]);
        return Object.keys(latest).length === 2 && latest.signal === signal && latest.isCurrent === current;
      };
      return Object.freeze({signal, isCurrent() {
        try {return fixed() && physicalCurrent() && same() && Reflect.apply(aborted, signal, []) === false &&
          originalModelPositive(() => Reflect.apply(current, control, [])) && same() && fixed() && physicalCurrent();}
        catch {return false;}
      }});
    } catch {return;}
  };
  const broker = Object.freeze<HeadlessToolBrokerPort>({
    listTools: () => finite.listTools(), describe: selection => finite.describe(selection),
    async call(request, control) {
      const parent = dispatches.getStore(), dispatch = parent ?? {forwarded: false, questionEntered: false};
      // Install before any liveness callback: it can reenter this same broker.
      // All nested entry must belong to the same original nonentry observation.
      return dispatches.run(dispatch, async () => {
        const active = captureCaller(control);
        try {
          if (!active?.isCurrent()) return {kind: "not-dispatched" as const, code: "headless.unavailable" as const};
          let selected: Record<string, unknown>;
          try {
            if (types.isProxy(request)) throw unavailable();
            selected = readStrictPassiveRecord(request, ["name", "argumentsJson"]);
            if (Object.keys(selected).length !== 2 || typeof selected.name !== "string" || typeof selected.argumentsJson !== "string") throw unavailable();
          } catch {return {kind: "not-dispatched" as const, code: "headless.invalid-request" as const};}
          const app = appInvocations.getStore(), questions = app?.questions ?? externalQuestions.getStore();
          if (selected.name === HEADLESS_QUESTION_TOOL_NAME && questions) {
            const invocation = questions.prepare(request, active);
            if (!invocation || !originals.retainOriginalInvocation(invocation))
              return {kind: "not-dispatched" as const, code: "headless.unavailable" as const};
            // This actual owned local frame replaces no native participant.
            // A model name or pending reply cannot set this marker.
            dispatch.questionEntered = true;
            return await invocation.invoke();
          }
          return await finite.call(request, active);
        } finally {
          // Actual forward entry, never a tool hint, reply or task status.
          // Nested calls share this marker even before finite validation.
          if (!parent && !dispatch.forwarded && !dispatch.questionEntered) originals.fenceBackgroundWork();
        }
      });
    },
  });
  const originals = composeOriginalModelInvocationScope(broker);
  const rootToolEntries = new AsyncLocalStorage<RootHeadlessToolContext>();
  const conversationToolEntries = new AsyncLocalStorage<RootHeadlessToolContext>();
  finite = createHeadlessToolBroker({...catalogFields, guides, privateApprovedTurnState() {
    const conversation = conversationToolEntries.getStore();
    if (!conversation) return "absent";
    return !appInvocations.getStore() && rootToolEntries.getStore() === conversation ? "current" : "closed";
  },
    ...(forward ? {forward: originals.bindOriginalForward((...args) => {
      if (!fixed() || !physicalCurrent()) return Promise.resolve({ok: false as const, code: "headless.unavailable" as const});
      const dispatch = dispatches.getStore();
      const app = appInvocations.getStore();
      const rootTool = rootToolEntries.getStore();
      const conversation = conversationToolEntries.getStore();
      if (conversation && (rootTool !== conversation || args[0].operation !== HEADLESS_APPROVED_TURN_OPERATION))
        return Promise.resolve({ok: false as const, code: "headless.forbidden" as const});
      if (args[0].operation === "app.settings-readiness" && (!app || rootTool))
        return Promise.resolve({ok: false as const, code: "headless.forbidden" as const});
      if (rootTool) {
        if (app) return Promise.resolve({ok: false as const, code: "headless.forbidden" as const});
        try {return rootTool.forward(...args);}
        finally {if (dispatch && rootTool.didEnterForward()) dispatch.forwarded = true;}
      }
      if (app && dispatch && !dispatch.forwarded && !dispatch.questionEntered && args[0].operation === "systems.prepare-release") {
        const parsed = readHeadlessSystemReleasePreparationRequest(args[0], app.caller.hostIncarnationId);
        // The connected app cannot read another workspace. Refuse this exact
        // case before entering its original owner so the empty frame can settle.
        if (parsed.ok && parsed.request.input.workspaceId !== app.caller.workspaceId)
          return Promise.resolve({ok: false as const, code: "headless.forbidden" as const});
      }
      if (dispatch) dispatch.forwarded = true;
      if (app) return app.forward(...args);
      return Reflect.apply(forward, catalog, args);
    })} : {})} as Catalog);
  const controller = composeFrontierAssistantController(Object.freeze({documents: host.documents, credentials: assistant.credentials,
    broker, tools: originals.tools, admission,
    retainOriginal: original => retained.retainOriginal(original),
    containsProtectedContent: text => {
      if (!fixed()) return true;
      try {
        const result: unknown = Reflect.apply(protect, assistant, [text]);
        if (types.isPromise(result)) void Promise.prototype.then.call(result, undefined, () => {});
        return result !== false || !fixed();
      } catch {return true;}
    },
    policy: (...args) => Reflect.apply(policy, assistant, args), requestReview: (...args) => {
      const app = appInvocations.getStore();
      return app ? app.requestReview(args[0]) : Reflect.apply(review, assistant, args);
    },
    ...(now ? {now: () => Reflect.apply(now, assistant, [])} : {}),
    ...(fetch ? {fetch: ((...args) => Reflect.apply(fetch, assistant, args)) as typeof globalThis.fetch} : {}),
  }));
  const assembly = Object.freeze({hostIncarnationId: host.hostIncarnationId, admission,
    broker, originals, tools: originals.tools,
    createExternalClient(owner: HeadlessAutomationOwner) {
      try {
        const fields = readStrictPassiveRecord(owner, [...ownerKeys, "isCurrent"]);
        if (!admissionReady() || fields.hostIncarnationId !== host.hostIncarnationId) return;
        return composeHeadlessAutomationClient({owner, broker, tools: originals.tools, admission, isCurrent: admissionReady,
          retainClosedOriginal: original => retained.retainOriginal(original)});
      } catch {return;}
    },
    controller: Object.freeze({prepare(...args: Parameters<typeof controller.prepare>) {
      try {
        const configuration = readStrictPassiveRecord(args[0], ["owner", "selection", "definition", "limits"]);
        const owner = readStrictPassiveRecord(configuration.owner, ["hostIncarnationId", "organizationId", "workspaceId", "principalId",
          "registeredClientId", "automationId", "isCurrent"]);
        if (!admissionReady() || owner.hostIncarnationId !== host.hostIncarnationId) return Promise.resolve(undefined);
        const control = captureCaller(args[1]);
        if (!control?.isCurrent()) return Promise.resolve(undefined);
        return controller.prepare(args[0], {signal: control.signal, isCurrent: () => admissionReady() && control.isCurrent()});
      } catch {return Promise.resolve(undefined);}
    }}),
    inspect: hostOwner.inspect,
    stopAdmission() {accepting = false; hostOwner.stopAdmission(); externalRoot?.channel.close(); externalRoot?.closeStore(); externalImages?.source.closeAdmission(); externalConversation?.closeAdmission();},
  });
  const createInAppSource = (options: InAppFrontierAssistantOptions, mode: "production" | "controlled-qualification" = "production") => {
    // The public Roots always use production. Controlled injection is an
    // explicit private composition choice and is never read from app data.
    if (!forward || !admissionReady() || mode !== "production" && mode !== "controlled-qualification" ||
        mode === "production" && fetch !== undefined) return;
    const tools = broker.listTools(); if (!tools) return;
    return composeInAppFrontierAssistant({hostIncarnationId: host.hostIncarnationId, controller: assembly.controller,
      tools, options, taskReads: originals, isCurrent: admissionReady, run: (invocation, action) => appInvocations.run(invocation, action),
      ...(now ? {now: () => Reflect.apply(now, assistant, [])} : {})});
  };
  let appRoot: {readonly options: RootInAppFrontierAssistantOptions; readonly mode: string;
    readonly current: () => boolean; readonly factory: InAppAssistantSourceFactory} | undefined;
  const createRootInAppSource = (options: RootInAppFrontierAssistantOptions,
    mode: "production" | "controlled-qualification" = "production"): InAppAssistantSourceFactory | undefined => {
    try {
      if (appRoot) return appRoot.options === options && appRoot.mode === mode && appRoot.current() ? appRoot.factory : undefined;
      if (!forward || !admissionReady() || mode !== "production" && mode !== "controlled-qualification" ||
          mode === "production" && fetch !== undefined || types.isProxy(options)) return;
      const keys = ["credentials", "containsProtectedContent", "policy", "getDefaultSelection", "forward", "questionTemplates", "questionTemplateResolver"] as const;
      const captured = readStrictPassiveRecord(options, keys);
      const rootProtect = originalModelMethod(options, "containsProtectedContent", unavailable),
        rootPolicy = originalModelMethod(options, "policy", unavailable), templates = originalModelMethod(options, "questionTemplates", unavailable),
        resolver = originalModelMethod(options, "questionTemplateResolver", unavailable);
      if (Object.keys(captured).length !== 5 + (Object.prototype.hasOwnProperty.call(captured, "questionTemplates") ? 1 : 0) + (Object.prototype.hasOwnProperty.call(captured, "questionTemplateResolver") ? 1 : 0) ||
          Object.prototype.hasOwnProperty.call(captured, "questionTemplates") && (!templates || Object.prototype.hasOwnProperty.call(captured, "questionTemplateResolver")) ||
          Object.prototype.hasOwnProperty.call(captured, "questionTemplateResolver") && !resolver || !captured.credentials || !rootProtect || !rootPolicy ||
          !originalModelMethod(options, "getDefaultSelection", unavailable) || !originalModelMethod(options, "forward", unavailable)) return;
      const sameRootOptions = identityGuard(options, keys, captured);
      const current = () => {
        try {return admissionReady() && sameRootOptions();} catch {return false;}
      };
      const hasQuestions = !!(templates || resolver);
      const appBroker = hasQuestions ? composeInAppQuestionToolView(broker, current) : broker;
      if (!appBroker) return;
      const tools = appBroker.listTools(); if (!tools || !current()) return;
      const questionClock = now ? () => Reflect.apply(now, assistant, []) as number : Date.now;
      const questionStore = hasQuestions ? createHeadlessUserInputService({now: questionClock, issueId: randomUUID}) : undefined;
      const createQuestions: InAppQuestionTurnFactory | undefined = hasQuestions && questionStore ? async (caller, control) => {
        try {
          if (types.isProxy(caller)) return;
          const actorKeys = ["key", "hostIncarnationId", "organizationId", "workspaceId", "principalId", "registeredClientId", "isCurrent", "authorize"];
          const actor = readStrictPassiveRecord(caller, actorKeys), callerCurrent = originalModelMethod(caller, "isCurrent", unavailable);
          const sameActor = () => {
            const latest = readStrictPassiveRecord(caller, actorKeys);
            return Object.keys(latest).length === Object.keys(actor).length && Object.entries(actor).every(([key, value]) => latest[key] === value);
          };
          const live = () => current() && sameActor() && originalModelPositive(control.isCurrent) && !!callerCurrent &&
            originalModelPositive(() => Reflect.apply(callerCurrent, caller, [])) && sameActor() && current();
          if (!live() || !Number.isSafeInteger(control.maximumTurnDurationMs) || control.maximumTurnDurationMs < 1000 ||
              control.maximumTurnDurationMs > ASSISTANT_LOOP_CEILINGS.turnMs) return;
          // Legacy composition remains supported. Actual Roots use the lazy
          // resolver below, so ordinary turn preparation performs no Data scan.
          const selected = templates ? await Reflect.apply(templates, options, [caller, Object.freeze({signal: control.signal, isCurrent: live})]) : [];
          if (!selected || !live()) return;
          const started = questionClock(), deadline = started + control.maximumTurnDurationMs;
          if (!Number.isSafeInteger(started) || started < 0 || !Number.isSafeInteger(deadline)) return;
          // Created immediately before original session.submit. This bound is
          // no later than that controller's existing native turn timer.
          return composeInAppQuestionTurn({store: questionStore, broker, templates: selected, now: questionClock,
            ...(resolver ? {resolveTemplate(id, active) {
              if (!live()) return Promise.resolve(undefined);
              // Return the original Promise directly. The application facade
              // observes it without assimilating foreign then hooks and keeps
              // it inside the original registered question invocation.
              return Reflect.apply(resolver, options, [caller, id, Object.freeze({signal: active.signal,
                isCurrent: () => live() && originalModelPositive(active.isCurrent)})]);
            }} : {}),
            owner: Object.freeze({key: {}, hostIncarnationId: host.hostIncarnationId, organizationId: caller.organizationId,
              principalId: caller.principalId, workspaceId: caller.workspaceId, registeredClientId: caller.registeredClientId,
              sessionId: control.sessionId, turnId: control.turnId, deadline, isCurrent: live})});
        } catch {return;}
      } : undefined;
      // This is the same controller implementation and original broker, lane
      // and custody registry. Its key/policy owner is the actual connected Root,
      // not another Settings wrapper or an external client registration.
      const rootController = composeFrontierAssistantController(Object.freeze({documents: host.documents,
        credentials: captured.credentials as RootInAppFrontierAssistantOptions["credentials"], broker: appBroker, tools: originals.tools, admission,
        retainOriginal: original => retained.retainOriginal(original),
        containsProtectedContent(text) {
          if (!current()) return true;
          try {
            for (const [method, receiver] of [[protect, assistant], [rootProtect, options]] as const) {
              const value: unknown = Reflect.apply(method, receiver, [text]);
              if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
              if (value !== false || !current()) return true;
            }
            return !current();
          } catch {return true;}
        },
        policy: async (...args) => current() && await Reflect.apply(rootPolicy, options, args) === true && current(),
        requestReview: async (view) => {
          const app = appInvocations.getStore(); if (!current() || !app) throw unavailable();
          await app.requestReview(view); if (!current()) throw unavailable();
        },
        ...(now ? {now: () => Reflect.apply(now, assistant, [])} : {}),
        ...(fetch ? {fetch: ((...args) => Reflect.apply(fetch, assistant, args)) as typeof globalThis.fetch} : {}),
      }));
      const factory = composeInAppFrontierAssistant({hostIncarnationId: host.hostIncarnationId, controller: rootController,
        tools, options, taskReads: originals, isCurrent: current, run: (invocation, action) => appInvocations.run(invocation, action),
        ...(createQuestions ? {createQuestions} : {}),
        ...(now ? {now: () => Reflect.apply(now, assistant, [])} : {})});
      if (!current()) return;
      appRoot = Object.freeze({options, mode, current, factory}); return factory;
    } catch {return;}
  };
  const createRootExternalQuestions = (options: RootExternalHeadlessQuestionOptions) => {
    try {
      if (externalRoot) return externalRoot.options === options ? externalRoot.channel : undefined;
      if (!fixed() || !physicalCurrent() || !accepting || types.isProxy(options)) return;
      const fields = readStrictPassiveRecord(options, ["getTemplate"]);
      if (Object.keys(fields).length !== 1 || !originalModelMethod(options, "getTemplate", unavailable)) return;
      const clock = now ? () => Reflect.apply(now, assistant, []) as number : Date.now;
      const store = createHeadlessUserInputService({now: clock, issueId: randomUUID});
      const channel = composeExternalHeadlessQuestionChannel({broker, store, templates: options, now: clock,
        isCurrent: () => fixed() && physicalCurrent() && accepting && originalRoot(),
        createClient: owner => assembly.createExternalClient(owner), run: (invocation, action) => externalQuestions.run(invocation, action)});
      externalRoot = Object.freeze({options, channel, closeStore: () => store.close()}); return channel;
    } catch {return;}
  };
  const createRootToolEntry = (options:RootHeadlessToolEntryOptions) =>
    createRootHeadlessToolEntry({isHostCurrent: admissionReady,
        enter: (context, action) => {
          if (rootToolEntries.getStore() || appInvocations.getStore()) throw unavailable();
          return rootToolEntries.run(context, action);
        }}, options);
  const createRootExternalConversation = () => {
    try {
      if (!fixed() || !physicalCurrent() || !accepting || !originalRoot()) return;
      if (externalConversation) return externalConversation;
      const original = composeHeadlessConversationExternalEntry(Object.freeze({
        hostIncarnationId: host.hostIncarnationId, tools: originals.tools, admission,
        isCurrent: () => fixed() && physicalCurrent() && accepting && originalRoot(),
        fenceBackgroundWork: () => originals.fenceBackgroundWork(),
        createEntry: (options: RootHeadlessToolEntryOptions) => createRootHeadlessToolEntry({isHostCurrent: admissionReady,
          enter: (context, action) => {
            if (rootToolEntries.getStore() || appInvocations.getStore() || conversationToolEntries.getStore()) throw unavailable();
            return conversationToolEntries.run(context, () => rootToolEntries.run(context, action));
          }}, options),
      }));
      const refused = Object.freeze({ok: false, code: "headless.unavailable"} as const);
      const unknown = Object.freeze({ok: false, code: "headless.operation-unconfirmed"} as const);
      let pending: Promise<HeadlessApprovedTurnResult> | undefined;
      let closed = false;
      const source: RootExternalConversation = Object.freeze({
        run(...args) {
          if (closed || pending) return Promise.resolve(refused);
          const run = Promise.resolve().then(async () => {
            // Keep the previous exact lease until its own observer retires it.
            // Reply delivery from the new request cannot settle the old source.
            if (!await retained.observeOriginalSettlement() || closed) return refused;
            let result: HeadlessApprovedTurnResult = unknown;
            try {result = await original.run(...args);}
            finally {
              if (!await original.observeOriginalSettlement() && !retained.retainOriginal(source)) result = unknown;
            }
            return result;
          });
          pending = run;
          void run.then(() => {pending = undefined;}, () => {pending = undefined;});
          return run;
        },
        closeAdmission() {closed = true; original.closeAdmission();},
        async waitForOperations() {await pending;},
        observeOriginalSettlement: original.observeOriginalSettlement,
      });
      externalConversation = source;
      return source;
    } catch {return;}
  };
  const createRootExternalImages = (options:RootExternalHeadlessImageOptions) => {
    try {
      if (externalImages) return externalImages.options === options ? externalImages.source : undefined;
      if (!fixed() || !physicalCurrent() || !accepting || !originalRoot() ||
          catalogFields.enablePlanReview !== true || catalogFields.enableImageActions !== true) return;
      const original = composeHeadlessImageExternalEntry({hostIncarnationId:host.hostIncarnationId,tools:originals.tools,admission,
        createEntry:createRootToolEntry,isCurrent:()=>fixed() && physicalCurrent() && accepting && originalRoot()},options);
      let closed = false;
      const operations = new Set<ReturnType<typeof original.run>>();
      const source:ReturnType<typeof composeHeadlessImageExternalEntry> = Object.freeze({
        run(...args) {
          if (closed) return Promise.resolve({ok:false,code:"headless.unavailable"} as const);
          const pending = (async () => {
            // Sweep only an already retained original, before this source's
            // active frame. A still-running owner permits its exact controls;
            // the original admission continues to deny another model start.
            await retained.observeOriginalSettlement();
            if (closed) return {ok:false,code:"headless.unavailable"} as const;
            let value:Awaited<ReturnType<typeof original.run>> = {ok:false,code:"headless.unavailable"};
            try {value = await original.run(...args);}
            finally {
              // The complete foreground/delivery frame has ended. Keep this
              // same original in Root custody if its native lease is not done.
              if (!await original.observeOriginalSettlement() && !retained.retainOriginal(original))
                value = {ok:false,code:"headless.unavailable"};
            }
            return value;
          })();
          operations.add(pending);
          void pending.then(()=>operations.delete(pending),()=>operations.delete(pending));return pending;
        },
        closeAdmission() {closed = true;original.closeAdmission();},
        async waitForOperations() {await Promise.allSettled([...operations]);await original.waitForOperations();},
        async observeOriginalSettlement() {return operations.size === 0 && await original.observeOriginalSettlement();},
      });
      externalImages = Object.freeze({options,source});return source;
    } catch {return;}
  };
  registerOriginalHeadlessHostAssembly(assembly, {documents: host.documents, hostIncarnationId: host.hostIncarnationId,
    admission, originals, createInAppSource, createRootInAppSource, createRootExternalQuestions,createRootExternalImages,createRootExternalConversation,createRootToolEntry,
    isCurrent: () => fixed() && physicalCurrent(), stopAdmission: assembly.stopAdmission,
    connectRoot(current) {
      if (rootConnected || typeof current !== "function" || types.isProxy(current)) throw unavailable();
      rootCurrent = current; rootConnected = true;
    },
    bindOriginalOwners(receiver) {
      if (!rootConnected || rootRetirement) throw unavailable();
      const fields = readStrictPassiveRecord(receiver, ["observeOriginalSettlement", "isCurrent"]);
      const method = originalModelMethod(receiver, "observeOriginalSettlement", unavailable), current = originalModelMethod(receiver, "isCurrent", unavailable);
      if (Object.keys(fields).length !== 2 || !method || !current) throw unavailable();
      rootRetirement = Object.freeze({receiver, method, current, same: identityGuard(receiver, ["observeOriginalSettlement", "isCurrent"], fields)});
    }});
  return assembly;
}
