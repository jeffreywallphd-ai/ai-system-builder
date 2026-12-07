import {createHash, randomUUID} from "node:crypto";
import {isDeepStrictEqual, types} from "node:util";
import {hasKnownPassiveCredential, readStrictPassiveRecord} from "../../../contracts/shared";
import {isDesktopHeadlessClientId, isHeadlessHostIncarnationId} from "../../../contracts/headless";
import {isOrganizationId} from "../../../contracts/organization";
import {isWorkspaceId} from "../../../contracts/workspace";
import {normalizeAssistantModelSelection} from "../../../contracts/settings";
import {ASSISTANT_LOOP_CEILINGS as C} from "../../../application/services/frontier-assistant/bounded-frontier-assistant.service";
import type {FrontierAssistantOutboundContext, FrontierAssistantOutboundProjectionPort, FrontierAssistantInput} from "../../../application/ports/frontier-assistant";
import type {FrontierAssistantToolResultOrigin} from "../../../application/ports/frontier-assistant/frontier-assistant-session.port";
import type {HeadlessToolCallContext} from "../../../application/ports/headless-tools";
import type {HeadlessPlanReviewPort, HeadlessPlanReviewState, HeadlessPlanReviewTarget} from "../../../application/ports/system-builder/headless-build-plan-review.port";
import type {StructuredDocumentStore} from "../shared";
import {HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE} from "../system-builder/createStructuredHeadlessOperationStore";

const NS = "headless/assistant/outbound-reviews", COUNTS = "headless/assistant/outbound-review-counts", REVIEW_MS = 15 * 60_000;
const denied = Object.freeze({ok: false, code: "forbidden"} as const), unknown = Object.freeze({ok: false, code: "unconfirmed"} as const);
const fail = () => new Error("Assistant data-sharing permission is unavailable.");
const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
const bytes = (v: string) => Buffer.byteLength(v, "utf8");
function need(v: unknown): asserts v {if (v !== true) throw fail();}
function integer(v: unknown, min: number, max = Number.MAX_SAFE_INTEGER): v is number {
  return typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
}
function text(v: unknown, max: number, empty = false): v is string {
  return typeof v === "string" && (empty || v.length > 0) && v.length <= max && bytes(v) <= max;
}
function record(v: unknown, keys: readonly string[]) {need(!types.isProxy(v)); return readStrictPassiveRecord(v, keys);}
function trueNow(fn: () => unknown) {
  try {const value = fn(); if (types.isPromise(value)) {void Promise.prototype.then.call(value, undefined, () => {}); return false;}
    return value === true;} catch {return false;}
}
/** Copy the full fixed provider context without accepting executable/getter data. */
function contextCopy(value: unknown, grant?: string): FrontierAssistantOutboundContext {
  const r = record(value, ["owner", "provider", "modelId", "credentialRevision", "grantRevision", "definition", "limits"]);
  const o = record(r.owner, ["hostIncarnationId", "organizationId", "workspaceId", "principalId", "registeredClientId", "automationId"]);
  need(isHeadlessHostIncarnationId(o.hostIncarnationId) && isHeadlessHostIncarnationId(o.automationId) && isOrganizationId(o.organizationId) &&
    isWorkspaceId(o.workspaceId) && isDesktopHeadlessClientId(o.registeredClientId) && text(o.principalId, 160));
  const model = normalizeAssistantModelSelection({provider: r.provider, modelId: r.modelId}); need(!!model);
  need(text(r.credentialRevision, 512) && !hasKnownPassiveCredential(r.credentialRevision));
  need(grant !== undefined ? r.grantRevision === undefined : text(r.grantRevision, 512));
  const d = record(r.definition, ["modelId", "instructions", "tools", "maxOutputTokens", "timeoutMs"]);
  need(d.modelId === model.modelId && text(d.instructions, C.userBytes) && integer(d.maxOutputTokens, 1, C.outputTokensPerCall) &&
    integer(d.timeoutMs, 1000, C.turnMs));
  need(!types.isProxy(d.tools) && Array.isArray(d.tools) && Object.getPrototypeOf(d.tools) === Array.prototype &&
    d.tools.length <= C.tools && Reflect.ownKeys(d.tools).length === d.tools.length + 1);
  const tools = [], names = new Set<string>();
  for (let i = 0; i < d.tools.length; i++) {
    const descriptor = Object.getOwnPropertyDescriptor(d.tools, String(i)); need(!!descriptor && "value" in descriptor);
    const t = record(descriptor.value, ["name", "description", "inputSchemaJson", "annotations"]);
    const a = record(t.annotations, ["readOnlyHint", "destructiveHint", "openWorldHint", "idempotentHint"]);
    need(text(t.name, 70) && /^aisb_[a-z_]{1,64}$/.test(t.name) && !names.has(t.name) && text(t.description, C.userBytes) &&
      text(t.inputSchemaJson, C.contextBytes) && Object.values(a).every(v => typeof v === "boolean"));
    names.add(t.name); tools.push(Object.freeze({name: t.name, description: t.description, inputSchemaJson: t.inputSchemaJson, annotations: Object.freeze(a)}));
  }
  const l = record(r.limits, ["maximumProviderCalls", "maximumToolSteps", "maximumAllocatedOutputTokens", "maximumTurnDurationMs"]);
  need(integer(l.maximumProviderCalls, 1, C.providerCalls) && integer(l.maximumToolSteps, 0, C.toolSteps) &&
    integer(l.maximumAllocatedOutputTokens, d.maxOutputTokens, C.allocatedOutputTokens) && integer(l.maximumTurnDurationMs, 1000, C.turnMs) && d.timeoutMs <= l.maximumTurnDurationMs);
  const copied = {owner: Object.freeze(o), provider: model.provider, modelId: model.modelId, credentialRevision: r.credentialRevision,
    grantRevision: grant ?? r.grantRevision, definition: Object.freeze({...d, tools: Object.freeze(tools)}), limits: Object.freeze(l)};
  need(bytes(JSON.stringify(copied)) <= C.contextBytes); return Object.freeze(copied) as unknown as FrontierAssistantOutboundContext;
}
interface Pending {readonly digest: string; readonly step: number; readonly kind: "user" | "tool-result"; readonly inputBytes: number; readonly tool?: string;}
interface Stored {readonly version: 1; readonly contextHash: string; readonly state: HeadlessPlanReviewState;
  readonly usedCalls: number; readonly allocatedOutputTokens: number; readonly pending?: Pending;}
export interface FrontierOutboundReviewView {
  readonly target: HeadlessPlanReviewTarget; readonly state: HeadlessPlanReviewState; readonly pending: Pending;
  readonly permissions: Readonly<{provider: string; modelId: string; workspaceId: string; messages: true;
    toolNames: readonly string[]; maximumProviderCalls: number; maximumAllocatedOutputTokens: number;
    maximumInputBytes: number; maximumTurnDurationMs: number; expiresAt: number}>;
}

/** Private original host composition. No API DTO can construct these capabilities.
 * The same owner must handle decisions/revocation; a new instance never adopts history. */
export function createStructuredFrontierOutboundApproval(options: {
  readonly documents: StructuredDocumentStore;
  readonly context: Omit<FrontierAssistantOutboundContext, "grantRevision">;
  readonly isCurrent: () => boolean;
  /** Original key/protected-instruction owner. Synchronous, fail-closed; no key returned. */
  readonly containsProtectedContent: (text: string) => boolean;
  /** Original current human/resource policy, inside the actual platform transaction. */
  readonly policy: (owner: StructuredDocumentStore, target: HeadlessPlanReviewTarget, action: "request" | "decide") => Promise<boolean>;
  /** Trusted popup/authenticated-chat wait, outside transactions. Never an approval result. */
  readonly requestReview: (view: FrontierOutboundReviewView, control: HeadlessToolCallContext) => Promise<void>;
  readonly now?: () => number;
}): {readonly context: FrontierAssistantOutboundContext; readonly projection: FrontierAssistantOutboundProjectionPort;
  readonly target: HeadlessPlanReviewTarget; readonly reviews: HeadlessPlanReviewPort} | undefined {
  try {
    const {documents} = options, transactMethod = documents.runInOwnedTransaction;
    if (types.isProxy(documents) || documents.organizationId !== undefined || !transactMethod) return;
    const currentMethod = options.isCurrent, protectMethod = options.containsProtectedContent, policyMethod = options.policy,
      reviewMethod = options.requestReview, nowMethod = options.now;
    const current = currentMethod.bind(options), protect = protectMethod.bind(options), policy = policyMethod.bind(options),
      review = reviewMethod.bind(options), clock = (nowMethod ?? Date.now).bind(options), transact = transactMethod.bind(documents);
    const aborted = Object.getOwnPropertyDescriptor(AbortSignal.prototype, "aborted")?.get; if (!aborted) return;
    const context = contextCopy(options.context, randomUUID()), contextHash = hash(context), grant = hash(["assistant-outbound-v1", contextHash]);
    const binding = Object.freeze({owner: context.owner, provider: context.provider, modelId: context.modelId,
      credentialRevision: context.credentialRevision, grantRevision: context.grantRevision});
    const target: HeadlessPlanReviewTarget = Object.freeze({hostIncarnationId: context.owner.hostIncarnationId,
      scope: Object.freeze({organizationId: context.owner.organizationId, workspaceId: context.owner.workspaceId,
        principalId: context.owner.principalId, registeredClientId: context.owner.registeredClientId}), fingerprint: grant});
    const created = clock(); need(integer(created, 1, Number.MAX_SAFE_INTEGER - REVIEW_MS)); const expiresAt = created + REVIEW_MS;
    let retired = false, projecting = false;
    const same = () => !retired && documents.organizationId === undefined && documents.runInOwnedTransaction === transactMethod &&
      options.isCurrent === currentMethod && options.containsProtectedContent === protectMethod && options.policy === policyMethod &&
      options.requestReview === reviewMethod && options.now === nowMethod;
    const live = () => same() && trueNow(current) && same() && integer(clock(), 1) && clock() < expiresAt && same();
    function safe(value: string) {
      need(live() && !hasKnownPassiveCredential(value));
      let result: unknown; try {result = protect(value);} catch {throw fail();}
      if (types.isPromise(result)) {void Promise.prototype.then.call(result, undefined, () => {}); throw fail();}
      need(result === false && live());
    }
    // Screen actual text, not only its JSON-escaped representation. Parsed JSON
    // is passive here; inspect descriptors so even a later internal misuse cannot
    // turn this bounded scan into getter execution or recursive stack exhaustion.
    function screenTree(value: unknown) {
      const stack = [value], seen = new Set<object>(); let nodes = 0, scannedBytes = 0;
      while (stack.length) {
        need(++nodes <= C.contextBytes * 2); const next = stack.pop();
        if (typeof next === "string") {scannedBytes += bytes(next); need(scannedBytes <= C.contextBytes * 4); safe(next); continue;}
        if (next === undefined || next === null || typeof next === "boolean" || typeof next === "number") continue;
        need(typeof next === "object" && !types.isProxy(next) && !seen.has(next)); seen.add(next);
        const array = Array.isArray(next), prototype = Object.getPrototypeOf(next);
        need(array ? prototype === Array.prototype : prototype === Object.prototype || prototype === null);
        for (const key of Reflect.ownKeys(next)) {
          if (array && key === "length") continue;
          need(typeof key === "string"); const descriptor = Object.getOwnPropertyDescriptor(next, key);
          need(!!descriptor && "value" in descriptor && descriptor.enumerable);
          scannedBytes += bytes(key); need(scannedBytes <= C.contextBytes * 4); safe(key); stack.push(descriptor.value);
        }
      }
    }
    function screenContext() {screenTree(context); for (const tool of context.definition.tools) screenTree(JSON.parse(tool.inputSchemaJson));}
    function screenInput(input: FrontierAssistantInput, origin?: FrontierAssistantToolResultOrigin) {
      screenTree(input); if (input.kind === "tool-result") screenTree(JSON.parse(input.resultJson));
      if (origin) {screenTree(origin); screenTree(JSON.parse(origin.argumentsJson));}
    }
    // At most the original 32 bounded input/origin pairs. These are private
    // immutable references only; no payload enters the document store or view.
    const history: {readonly input: FrontierAssistantInput; readonly origin?: FrontierAssistantToolResultOrigin}[] = [];
    function screenHistory() {screenContext(); for (const previous of history) screenInput(previous.input, previous.origin);}
    screenContext();
    const countKey = hash([target.hostIncarnationId, target.scope]);
    function readStored(value: unknown): Stored {
      const r = record(value, ["version", "contextHash", "state", "usedCalls", "allocatedOutputTokens", "pending"]);
      need(r.version === 1 && r.contextHash === contextHash && integer(r.usedCalls, 0, context.limits.maximumProviderCalls) &&
        integer(r.allocatedOutputTokens, 0, context.limits.maximumAllocatedOutputTokens) && r.allocatedOutputTokens === r.usedCalls * context.definition.maxOutputTokens);
      const s = record(r.state, ["revision", "stepCount", "expiresAt", "status", "mode", "approvedSteps", "lastChannel"]);
      need(integer(s.revision, 1) && s.stepCount === context.limits.maximumProviderCalls && s.expiresAt === expiresAt &&
        ["pending", "approved", "denied", "cancelled", "revoked"].includes(s.status as string) && integer(s.approvedSteps, 0, s.stepCount as number) &&
        (s.mode === undefined || s.mode === "whole-plan" || s.mode === "each-change") &&
        (s.lastChannel === undefined || s.lastChannel === "app-popup" || s.lastChannel === "authenticated-chat") &&
        ((s.status !== "pending" && s.status !== "approved") || (s.status === "approved") === (s.approvedSteps === s.stepCount)) &&
        r.usedCalls <= s.approvedSteps && (s.mode !== undefined || s.approvedSteps === 0) &&
        (s.mode !== "whole-plan" || s.approvedSteps === s.stepCount));
      if (r.pending !== undefined) {
        const p = record(r.pending, ["digest", "step", "kind", "inputBytes", "tool"]);
        need(typeof p.digest === "string" && /^[a-f0-9]{64}$/.test(p.digest) && p.step === r.usedCalls + 1 &&
          (p.kind === "user" || p.kind === "tool-result") && integer(p.inputBytes, 1, p.kind === "user" ? C.userBytes : C.resultBytes) &&
          (p.kind === "user" ? p.tool === undefined : context.definition.tools.some(t => t.name === p.tool)));
      }
      return r as unknown as Stored;
    }
    async function transaction<T>(action: "request" | "decide", extra: () => boolean,
      work: (partition: StructuredDocumentStore) => Promise<T>): Promise<T> {
      const guard = () => need(live() && trueNow(extra) && live()); guard();
      const value = await transact(async owner => {
        guard(); need(owner.organizationId === undefined && owner.runInOwnedTransaction === undefined);
        need(await policy(owner, target, action) === true); guard();
        const value = await work(owner.forOrganization(target.scope.organizationId)); guard(); return value;
      }, guard); guard(); return value;
    }
    const reviews: HeadlessPlanReviewPort = Object.freeze({async decide(input: Parameters<HeadlessPlanReviewPort["decide"]>[0]) {
      try {
        need(isDeepStrictEqual(record(input.target, ["hostIncarnationId", "scope", "fingerprint"]), target));
        const result = await transaction("decide", input.isCurrent, async store => {
          const previous = await store.readDocument(NS, grant); if (!previous) return denied;
          const found = readStored(previous.value), outcome = input.update({...found.state});
          if (!outcome.ok) return outcome;
          need(outcome.state.revision === found.state.revision + 1 && outcome.state.stepCount === found.state.stepCount && outcome.state.expiresAt === expiresAt);
          if (outcome.state.mode === "each-change" && outcome.state.approvedSteps > found.state.approvedSteps)
            need(!!found.pending && found.pending.step === outcome.state.approvedSteps && found.pending.step === found.usedCalls + 1);
          const next = readStored({...found, state: outcome.state});
          const saved = await store.writeDocument(NS, grant, next, {expectedRevision: previous.revision});
          need(saved.revision === previous.revision + 1 && isDeepStrictEqual(readStored(saved.value), next)); return outcome;
        });
        need(live() && trueNow(input.isCurrent) && live());
        if (result.ok && ["denied", "cancelled", "revoked"].includes(result.state.status)) retired = true;
        return result;
      } catch {retired = true; return unknown;}
    }});
    const projection: FrontierAssistantOutboundProjectionPort = Object.freeze({binding, isCurrent: live,
      async projectInput(actual: FrontierAssistantOutboundContext, raw: FrontierAssistantInput, control: HeadlessToolCallContext, origin?: FrontierAssistantToolResultOrigin) {
        if (projecting || retired) return; projecting = true;
        try {
          need(isDeepStrictEqual(contextCopy(actual), context));
          const r = record(raw, ["kind", "text", "callId", "resultJson", "isError"]);
          let input: FrontierAssistantInput, original: FrontierAssistantToolResultOrigin | undefined;
          if (r.kind === "user") {need(Object.keys(r).length === 2 && text(r.text, C.userBytes) && origin === undefined); input = {kind: "user", text: r.text};}
          else {
            need(r.kind === "tool-result" && Object.keys(r).length === 4 && text(r.callId, 2048) && text(r.resultJson, C.resultBytes) && typeof r.isError === "boolean");
            JSON.parse(r.resultJson); const o = record(origin, ["name", "argumentsJson"]);
            need(Object.keys(o).length === 2 && context.definition.tools.some(t => t.name === o.name) && text(o.argumentsJson, C.argumentBytes));
            const args = JSON.parse(o.argumentsJson); need(!!args && typeof args === "object" && !Array.isArray(args));
            original = Object.freeze(o) as unknown as FrontierAssistantToolResultOrigin;
            input = {kind: "tool-result", callId: r.callId, resultJson: r.resultJson, isError: r.isError};
          }
          Object.freeze(input); screenHistory(); screenInput(input, original); need(history.length < C.providerCalls);
          const signal = control.signal, controlMethod = control.isCurrent, caller = controlMethod.bind(control);
          const sameControl = () => control.isCurrent === controlMethod && control.signal === signal;
          const allowed = () => sameControl() && trueNow(caller) && live() && sameControl() && !aborted.call(signal);
          need(allowed());
          const digest = hash([contextHash, input, original ?? null]);
          const pending = await transaction("request", allowed, async store => {
            const previous = await store.readDocument(NS, grant);
            let found: Stored;
            if (!previous) {
              const count = await store.readDocument<{value: number}>(COUNTS, countKey), used = count ? record(count.value, ["value"]).value : 0;
              need(integer(used, 0, HEADLESS_RECEIPTS_PER_CLIENT_WORKSPACE - 1));
              await store.writeDocument(COUNTS, countKey, {value: used + 1}, {expectedRevision: count?.revision ?? 0});
              found = {version: 1, contextHash, state: {revision: 1, stepCount: context.limits.maximumProviderCalls,
                expiresAt, status: "pending", approvedSteps: 0}, usedCalls: 0, allocatedOutputTokens: 0};
            } else found = readStored(previous.value);
            need(found.state.status === "pending" || found.state.status === "approved");
            need(found.usedCalls < context.limits.maximumProviderCalls && found.allocatedOutputTokens + context.definition.maxOutputTokens <= context.limits.maximumAllocatedOutputTokens);
            const nextPending: Pending = {digest, step: found.usedCalls + 1, kind: input.kind,
              inputBytes: bytes(input.kind === "user" ? input.text : input.resultJson), ...(original ? {tool: original.name} : {})};
            need(found.pending === undefined || isDeepStrictEqual(found.pending, nextPending));
            const next = readStored({...found, pending: nextPending});
            const saved = await store.writeDocument(NS, grant, next, {expectedRevision: previous?.revision ?? 0});
            need(saved.revision === (previous?.revision ?? 0) + 1 && isDeepStrictEqual(readStored(saved.value), next)); return next;
          });
          if (pending.state.approvedSteps < pending.pending!.step) {
            const view: FrontierOutboundReviewView = Object.freeze({target, state: Object.freeze({...pending.state}), pending: Object.freeze({...pending.pending!}),
              permissions: Object.freeze({provider: context.provider, modelId: context.modelId, workspaceId: context.owner.workspaceId,
                messages: true, toolNames: Object.freeze(context.definition.tools.map(t => t.name)), maximumProviderCalls: context.limits.maximumProviderCalls,
                maximumAllocatedOutputTokens: context.limits.maximumAllocatedOutputTokens, maximumInputBytes: C.resultBytes,
                maximumTurnDurationMs: context.limits.maximumTurnDurationMs, expiresAt})});
            await review(view, control); need(allowed() && live());
          }
          screenHistory(); screenInput(input, original);
          await transaction("request", allowed, async store => {
            const previous = await store.readDocument(NS, grant); need(!!previous); const found = readStored(previous.value);
            need((found.state.status === "pending" || found.state.status === "approved") && found.pending?.digest === digest &&
              found.pending.step === pending.pending!.step && found.state.approvedSteps >= found.pending.step &&
              found.usedCalls < context.limits.maximumProviderCalls && found.allocatedOutputTokens + context.definition.maxOutputTokens <= context.limits.maximumAllocatedOutputTokens);
            const {pending: _pending, ...rest} = found;
            const next = readStored({...rest, usedCalls: found.usedCalls + 1, allocatedOutputTokens: found.allocatedOutputTokens + context.definition.maxOutputTokens});
            const saved = await store.writeDocument(NS, grant, next, {expectedRevision: previous.revision});
            need(saved.revision === previous.revision + 1 && isDeepStrictEqual(readStored(saved.value), next));
          });
          screenHistory(); screenInput(input, original);
          need(live() && allowed()); history.push(Object.freeze({input, ...(original ? {origin: original} : {})})); return input;
        } catch {retired = true; return;}
        finally {projecting = false;}
      }});
    return Object.freeze({context, projection, target, reviews});
  } catch {return;}
}
