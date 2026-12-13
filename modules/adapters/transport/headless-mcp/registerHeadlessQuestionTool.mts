import {createHash, randomBytes, randomUUID} from "node:crypto";
import {setTimeout as pause} from "node:timers/promises";
import {isDeepStrictEqual} from "node:util";
import {ElicitRequestFormParamsSchema} from "@modelcontextprotocol/core";
import {createRequestStateCodec, inputRequired, type McpServer, type ServerContext} from "@modelcontextprotocol/server";
import {z} from "zod/v4";
import headless from "../../../contracts/headless/index.js";
import workspace from "../../../contracts/workspace/index.js";
import type {HeadlessExternalUserInputRequest, HeadlessExternalUserInputResult, HeadlessUserInputQuestion,
  HeadlessUserInputTarget, HeadlessUserInputAnswer} from "../../../contracts/headless/index.js";
import formCodec from "./codexQuestionForm.js";
import passive from "../shared/headless-user-input-boundary.js";
import questionTools from "../../../application/services/headless-user-input/headless-question-tool-broker.js";
import type {HeadlessQuestionForward} from "./createHeadlessMcpReadForwarder.mjs";

const version = headless.HEADLESS_CONTRACT_VERSION, operation = headless.HEADLESS_EXTERNAL_USER_INPUT_OPERATION;
const protocolKey = "io.modelcontextprotocol/protocolVersion";
const maximumCalls = 16, maximumRounds = 8; // One cumulative original record; never refreshed on retry.
const unavailable = Object.freeze({ok: false, code: "headless.unavailable"} as const);
const uuid = z.string().uuid();
const targetSchema = z.strictObject({hostIncarnationId: uuid, workspaceId: z.string().refine(workspace.isWorkspaceId),
  clientId: uuid, sessionId: uuid, turnId: uuid, requestId: uuid, revision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  plan: z.strictObject({fingerprint: z.string().regex(/^[a-f0-9]{64}$/), revision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    step: z.number().int().positive().max(headless.HEADLESS_MAX_BUILD_PLAN_STEPS)}).optional()});
export const headlessQuestionToolSchema = z.strictObject({hostIncarnationId: uuid,
  workspaceId: z.string().refine(workspace.isWorkspaceId), templateId: z.enum(headless.HEADLESS_EXTERNAL_INPUT_TEMPLATE_IDS),
  resumeTarget: targetSchema.optional()});
type Input = z.infer<typeof headlessQuestionToolSchema>;
type Form = Extract<HeadlessUserInputQuestion, {kind: "form"}>;
type Flow = {
  readonly id: string; readonly rpc: string; readonly input: Readonly<Input>; readonly args: string; readonly idempotencyKey: string;
  readonly firstSeen: number; expiresAt: number; requestKey?: string; clientId?: string; question?: Form;
  state?: string; answer?: HeadlessUserInputAnswer; calls: number; rounds: number; busy: boolean;
};
const reply = (value: unknown, ok = false) => ({content: [{type: "text" as const, text: JSON.stringify(value)}], isError: !ok});
function data(raw: unknown, bytes = headless.HEADLESS_USER_INPUT_LIMITS.requestBytes): unknown {
  if (!passive.isPassiveHeadlessQuestionData(raw) || Buffer.byteLength(JSON.stringify(raw), "utf8") > bytes) throw Error("Question data is unavailable.");
  // JSON input is already passive. Detach before any native callback/await.
  return JSON.parse(JSON.stringify(raw));
}
function object(raw: unknown, keys: readonly string[]) {
  const value = data(raw);
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) throw Error("Question state is unavailable.");
  return value as Record<string, unknown>;
}
function negotiation(ctx: ServerContext) {
  try {const envelope = data(ctx.mcpReq.envelope ?? {});
    const meta = envelope as Record<string, unknown>;
    return Object.freeze({protocolVersion: meta[protocolKey], requestMeta: envelope});
  } catch {return Object.freeze({protocolVersion: "unsupported", requestMeta: {}});}
}
/** Other tools have no input-state continuation. In particular, a signed
 * ordinary-question locator cannot authorize an unrelated effect callback. */
export function hasHeadlessQuestionContinuation(ctx: ServerContext): boolean {
  try {return ctx.mcpReq.requestState() !== undefined || ctx.mcpReq.inputResponses !== undefined ||
    !!ctx.mcpReq.droppedInputResponseKeys?.length;} catch {return true;}
}

/** SDK-only adapter. The signed payload is a nonsecret locator, not authority.
 * The original authenticated host owns every question, wait and native lease.
 * This volatile map cannot reconstruct an expired/missing owner or prove cleanup. */
export function createHeadlessQuestionMcpSession(options: {readonly forward?: HeadlessQuestionForward; readonly now?: () => number}) {
  const forward = options.forward, now = options.now ?? Date.now, connection = randomUUID();
  const stateCodec = createRequestStateCodec<{kind: "aisb-question-flow-v1"; id: string}>({key: randomBytes(32), ttlSeconds: 60,
    bind: ctx => `${connection}\0${ctx.mcpReq.method}`});
  const flows = new Map<string, Flow>();
  let open = true, lastClock = -1;
  function clock() {const value = now(); if (!Number.isSafeInteger(value) || value < 0 || value < lastClock) throw Error("Question clock is unavailable.");
    lastClock = value; return value;}
  const current = (flow: Flow, ctx: ServerContext) => {
    const at = clock();
    return open && flows.get(flow.id) === flow && !ctx.mcpReq.signal.aborted && at < flow.expiresAt;
  };
  function prune() {const at = clock(); for (const flow of flows.values()) if (!flow.busy && at >= flow.expiresAt) flows.delete(flow.id);}
  function context(flow: Flow) {return {target: flow.question!.target, now: clock(), deadline: flow.expiresAt};}
  async function call(flow: Flow, input: HeadlessExternalUserInputRequest["input"], ctx: ServerContext): Promise<HeadlessExternalUserInputResult> {
    if (!forward || !current(flow, ctx) || flow.calls >= maximumCalls) return unavailable;
    flow.calls++;
    const request = {version, operation, input} as HeadlessExternalUserInputRequest;
    try {const raw = await forward(request, ctx.mcpReq.signal);
      if (!current(flow, ctx)) return unavailable;
      const result = headless.readHeadlessExternalUserInputResult(data(raw, 12 * 1024), request, flow.clientId);
      return result ?? unavailable;
    } catch {return unavailable;}
  }
  async function token(flow: Flow, ctx: ServerContext) {
    if (!flow.state) flow.state = await stateCodec.mint({kind: "aisb-question-flow-v1", id: flow.id}, ctx);
    return flow.state;
  }
  async function waiting(flow: Flow, ctx: ServerContext) {
    // State-only modern retry uses the SAME record and remaining native budget.
    // A legacy/unsupported client receives no server-initiated request or shim.
    const mode = negotiation(ctx);
    if (mode.protocolVersion !== formCodec.CODEX_QUESTION_FORM_PROTOCOL || !current(flow, ctx) || flow.calls >= maximumCalls) return reply(unavailable);
    const requestState = await token(flow, ctx);
    return current(flow, ctx) ? inputRequired({requestState}) : reply(unavailable);
  }
  async function observeQuestion(flow: Flow, ctx: ServerContext): Promise<boolean> {
    if (!flow.requestKey) return false;
    for (let read = 0; read < 4 && current(flow, ctx); read++) {
      const state = await call(flow, {action: "status", hostIncarnationId: flow.input.hostIncarnationId as HeadlessUserInputTarget["hostIncarnationId"],
        workspaceId: flow.input.workspaceId as HeadlessUserInputTarget["workspaceId"], requestKey: flow.requestKey}, ctx);
      if (state.ok && (state.value.kind === "pending" || state.value.kind === "answered" || state.value.kind === "cancelled")) {
        const question = headless.readHeadlessUserInputQuestion(state.value.question,
          {target: state.value.question.target, now: clock(), deadline: flow.expiresAt});
        if (!question || question.kind !== "form" || question.target.clientId !== flow.clientId ||
            flow.question && JSON.stringify(flow.question) !== JSON.stringify(question)) return false;
        flow.question ??= question; return true;
      }
      if (state.ok || state.code !== "headless.busy") return false;
      if (read < 3) await pause(25, undefined, {signal: ctx.mcpReq.signal});
    }
    return false;
  }
  async function handle(raw: Input, ctx: ServerContext) {
    let flow: Flow | undefined, ownsBusy = false;
    try {
      if (!open || !forward || ctx.mcpReq.signal.aborted) return reply(unavailable);
      const parsed = headlessQuestionToolSchema.safeParse(data(raw)); if (!parsed.success) return reply(unavailable);
      const input = parsed.data, {resumeTarget, ...base} = input, args = JSON.stringify(base);
      prune();
      const originalState: unknown = ctx.mcpReq.requestState();
      if (originalState !== undefined) {
        const state = object(originalState, ["kind", "id"]);
        if (Object.keys(state).length !== 2 || state.kind !== "aisb-question-flow-v1" || typeof state.id !== "string" || resumeTarget) return reply(unavailable);
        flow = flows.get(state.id);
        if (!flow || flow.args !== args) return reply(unavailable);
      } else if (resumeTarget) {
        // Explicit app handoff recovery locates only an existing private record.
        // A complete target is data and cannot create or adopt an owner.
        flow = [...flows.values()].find(row => row.args === args && row.question &&
          JSON.stringify(row.question.target) === JSON.stringify(resumeTarget));
        if (!flow || ctx.mcpReq.inputResponses !== undefined || ctx.mcpReq.droppedInputResponseKeys?.length) return reply(unavailable);
      } else {
        if (ctx.mcpReq.inputResponses !== undefined || ctx.mcpReq.droppedInputResponseKeys?.length) return reply(unavailable);
        const rpc = createHash("sha256").update(JSON.stringify([ctx.mcpReq.method, ctx.mcpReq.id])).digest("hex");
        flow = [...flows.values()].find(row => row.rpc === rpc);
        if (flow && flow.args !== args) return reply(unavailable);
        if (!flow) {
          if (flows.size >= headless.HEADLESS_EXTERNAL_QUESTION_RECORDS) return reply(unavailable);
          const id = randomUUID(), firstSeen = clock(); if (flows.has(id)) return reply(unavailable);
          flow = {id, rpc, input: Object.freeze(base), args, idempotencyKey: randomUUID(), firstSeen,
            expiresAt: firstSeen + 60_000, calls: 0, rounds: 0, busy: false};
          flows.set(id, flow);
        }
      }
      if (!current(flow, ctx) || flow.rounds >= maximumRounds || flow.busy) return reply(unavailable);
      flow.busy = true; ownsBusy = true; flow.rounds++;
      if (!flow.requestKey) {
        const prepared = await call(flow, {action: "prepare", hostIncarnationId: input.hostIncarnationId as HeadlessUserInputTarget["hostIncarnationId"],
          workspaceId: input.workspaceId as HeadlessUserInputTarget["workspaceId"], templateId: input.templateId, idempotencyKey: flow.idempotencyKey}, ctx);
        if (!prepared.ok || prepared.value.kind !== "prepared") return waiting(flow, ctx);
        if (prepared.value.expiresAt <= clock() || prepared.value.expiresAt > flow.firstSeen + 65_000) return reply(unavailable);
        flow.requestKey = prepared.value.requestKey; flow.clientId = prepared.value.clientId; flow.expiresAt = prepared.value.expiresAt;
      }
      if (!flow.question) await call(flow, {action: "begin", hostIncarnationId: input.hostIncarnationId as HeadlessUserInputTarget["hostIncarnationId"],
        workspaceId: input.workspaceId as HeadlessUserInputTarget["workspaceId"], requestKey: flow.requestKey, templateId: input.templateId}, ctx);
      if (!await observeQuestion(flow, ctx)) return waiting(flow, ctx);
      const mode = negotiation(ctx), projection = formCodec.projectCodexQuestionForm(flow.question, mode, context(flow));
      if (!current(flow, ctx)) return reply(unavailable);
      if (projection.kind === "unavailable") return reply(unavailable);
      if (resumeTarget || projection.kind === "app-handoff") {
        if (ctx.mcpReq.inputResponses !== undefined || ctx.mcpReq.droppedInputResponseKeys?.length) return reply(unavailable);
        const result = await call(flow, {action: "result", target: flow.question!.target}, ctx);
        if (result.ok && (result.value.kind === "resolved" || resumeTarget && result.value.kind === "waiting")) return reply(result, true);
        return projection.kind === "app-handoff" ? reply({ok: true, operation, value: projection}, true) : reply(result, result.ok);
      }
      const responses = ctx.mcpReq.inputResponses;
      if (ctx.mcpReq.droppedInputResponseKeys?.length) return reply(unavailable);
      if (responses !== undefined) {
        const values = object(responses, [flow.question!.target.requestId]);
        if (Object.keys(values).length !== 1) return reply(unavailable);
        const candidate = formCodec.readCodexQuestionFormResponse(values[flow.question!.target.requestId], flow.question, mode, context(flow));
        if (candidate.kind !== "candidate" || flow.answer && JSON.stringify(flow.answer) !== JSON.stringify(candidate.answer)) return reply(unavailable);
        flow.answer ??= candidate.answer;
      }
      if (flow.answer) {
        const ack = await call(flow, {action: "answer", answer: flow.answer}, ctx);
        if (!ack.ok || ack.value.kind !== "acknowledged") return waiting(flow, ctx);
      }
      const result = await call(flow, {action: "result", target: flow.question!.target}, ctx);
      if (result.ok && result.value.kind === "resolved") return reply(result, true);
      if (!current(flow, ctx)) return reply(unavailable);
      if (flow.answer) {await pause(25, undefined, {signal: ctx.mcpReq.signal}); return waiting(flow, ctx);}
      // Exactly one fixed form request. Its original target/schema are kept in
      // the private record; echoed field maps and state never replace them.
      const params = ElicitRequestFormParamsSchema.parse(data(projection.request.params));
      if (!isDeepStrictEqual(params, projection.request.params)) return reply(unavailable);
      const requestState = await token(flow, ctx);
      if (!current(flow, ctx)) return reply(unavailable);
      return inputRequired({requestState, inputRequests: {
        [flow.question!.target.requestId]: {method: "elicitation/create", params}}});
    } catch {return reply(unavailable);} finally {if (flow && ownsBusy) flow.busy = false;}
  }
  return Object.freeze({
    serverOptions: Object.freeze({requestState: Object.freeze({verify: stateCodec.verify}),
      inputRequired: Object.freeze({legacyShim: false, maxRounds: maximumRounds})}),
    register(server: McpServer) {
      server.registerTool(questionTools.HEADLESS_QUESTION_TOOL_NAME, {description: questionTools.HEADLESS_QUESTION_TOOL_DESCRIPTION.description +
        " Give the current host/workspace. After an app handoff, use resumeTarget with that exact target; never start a replacement question.",
        inputSchema: headlessQuestionToolSchema, annotations: questionTools.HEADLESS_QUESTION_TOOL_DESCRIPTION.annotations}, handle);
    },
    close() {open = false; /* No native owner or cleanup witness is replaced. */},
  });
}
