import {AsyncLocalStorage} from "node:async_hooks";
import type {HeadlessToolBrokerPort, HeadlessToolCallContext, HeadlessToolCallOutcome,
  HeadlessToolDescription, HeadlessSkillGuideId} from "../../../application/ports/headless-tools";
import {registerHeadlessToolCatalog, type HeadlessToolCatalogOptions, type HeadlessToolRegistrar,
  type HeadlessCatalogToolResult, HEADLESS_APPROVED_TURN_TOOL, registerHeadlessApprovedTurnTool} from "./registerHeadlessToolCatalog";
import type {HeadlessCatalogForward} from "./headlessCatalogForwarding";
import {HEADLESS_TOOL_DISCOVERY_BYTES, HEADLESS_TOOL_INPUT_BYTES, HEADLESS_TOOL_MAX_PER_MODE,
  HEADLESS_TOOL_RESULT_BYTES} from "./headlessToolCatalogLimits";

const guideIds: readonly HeadlessSkillGuideId[] = ["overview", "build-plans", "assets", "models", "context-inputs"];
const unavailable = {ok: false, code: "headless.unavailable"} as const;
const notDispatched: HeadlessToolCallOutcome = Object.freeze({kind: "not-dispatched", code: "headless.unavailable"});
const invalid: HeadlessToolCallOutcome = Object.freeze({kind: "not-dispatched", code: "headless.invalid-request"});
const unconfirmed: HeadlessToolCallOutcome = Object.freeze({kind: "unconfirmed", code: "headless.unavailable"});
interface Invocation {readonly context: HeadlessToolCallContext; dispatched: boolean; uncertain: boolean}
interface Tool {
  readonly description: HeadlessToolDescription;
  readonly run: (input: unknown, context: HeadlessToolCallContext) => Promise<HeadlessCatalogToolResult | undefined>;
}
function current(context: HeadlessToolCallContext): boolean {
  try {return !context.signal.aborted && context.isCurrent() === true;} catch {return false;}
}
function fits(value: unknown, bytes: number): boolean {
  try {return Buffer.byteLength(JSON.stringify(value), "utf8") <= bytes;} catch {return false;}
}

/** Adapter-only factory. It opens no connections and owns no permissions or effect retries. */
export function createHeadlessToolBroker(options: HeadlessToolCatalogOptions & {
  /** Public, fixed, host-selected skill text only. No file loader or model-chosen resource. */
  readonly guides?: Readonly<Partial<Record<HeadlessSkillGuideId, string>>>;
  /** Private Root invocation context only, never a public catalog flag. */
  readonly privateApprovedTurnState?: () => "absent" | "current" | "closed";
}): HeadlessToolBrokerPort {
  const tools = new Map<string, Tool>(), privateApprovedTurn = new Map<string, Tool>();
  const privateTurnState = options.privateApprovedTurnState;
  const readPrivateTurnState = () => {
    if (!privateTurnState) return "absent";
    try {
      if (options.privateApprovedTurnState !== privateTurnState) return "closed";
      const state = privateTurnState();
      return state === "absent" || state === "current" ? state : "closed";
    } catch {return "closed";}
  };
  const guides = new Map<HeadlessSkillGuideId, string>();
  const invocation = new AsyncLocalStorage<Invocation>();
  const forward = options.forward;
  if (options.guides !== undefined) {
    for (const id of Object.keys(options.guides)) {
      if (!guideIds.includes(id as HeadlessSkillGuideId)) throw new Error("Invalid public headless guide configuration.");
      const text = options.guides[id as HeadlessSkillGuideId];
      if (typeof text !== "string" || !text.trim()) throw new Error("Invalid public headless guide configuration.");
      guides.set(id as HeadlessSkillGuideId, text);
    }
    if (!fits([...guides], HEADLESS_TOOL_DISCOVERY_BYTES)) throw new Error("Public headless guide limit reached.");
  }
  const registrar = (tools: Map<string, Tool>): HeadlessToolRegistrar => ({
    registerTool(name, definition, callback) {
      if (tools.size >= HEADLESS_TOOL_MAX_PER_MODE || tools.has(name) || !/^aisb_[a-z_]{1,64}$/.test(name))
        throw new Error("Invalid finite headless tool catalog.");
      // This is the same public Standard JSON Schema conversion used by the pinned SDK.
      const inputSchema = definition.inputSchema["~standard"].jsonSchema.input({target: "draft-2020-12"});
      if (inputSchema.type !== "object" || inputSchema.additionalProperties !== false)
        throw new Error("Invalid headless tool input schema.");
      const description = Object.freeze({name, description: definition.description,
        inputSchemaJson: JSON.stringify(inputSchema), annotations: Object.freeze({...definition.annotations})});
      tools.set(name, {description, async run(input, context) {
        const parsed = await definition.inputSchema.safeParseAsync(input);
        if (!parsed.success || !current(context)) return undefined;
        return callback(parsed.data, {mcpReq: {signal: context.signal}});
      }});
    },
  });
  const forwardWithin = (ownApprovedTurn: boolean): HeadlessCatalogForward => async (request, signal) => {
    const active = invocation.getStore();
    if (!forward || !active || active.uncertain || !current(active.context) ||
        ownApprovedTurn && readPrivateTurnState() !== "current") return unavailable;
    active.dispatched = true;
    try {
      const result = await forward(request, signal);
      if (!current(active.context) || (!result.ok && result.code === "headless.unavailable")) {
        active.uncertain = true;
        return unavailable;
      }
      return result;
    } catch {
      active.uncertain = true;
      return unavailable;
    }
  };
  registerHeadlessToolCatalog(registrar(tools), {...options, forward: forward ? forwardWithin(false) : undefined});
  if (privateTurnState && forward)
    registerHeadlessApprovedTurnTool(registrar(privateApprovedTurn), forwardWithin(true));
  const descriptions = Object.freeze([...tools.values()].map(tool => tool.description));
  if (!fits(descriptions, HEADLESS_TOOL_DISCOVERY_BYTES)) throw new Error("Headless discovery limit reached.");
  return Object.freeze({
    listTools: () => descriptions,
    describe(selection) {
      if (!Array.isArray(selection.toolNames) || !Array.isArray(selection.guideIds) ||
          selection.toolNames.length > HEADLESS_TOOL_MAX_PER_MODE || selection.guideIds.length > guideIds.length ||
          new Set(selection.toolNames).size !== selection.toolNames.length ||
          new Set(selection.guideIds).size !== selection.guideIds.length) return undefined;
      const selected = selection.toolNames.map(name => tools.get(name)?.description);
      const selectedGuides = selection.guideIds.map(id => ({id, text: guides.get(id)}));
      if (selected.some(tool => !tool) || selectedGuides.some(guide => guide.text === undefined)) return undefined;
      const context = {tools: selected as HeadlessToolDescription[],
        guides: selectedGuides as {id: HeadlessSkillGuideId; text: string}[]};
      if (!fits(context, HEADLESS_TOOL_DISCOVERY_BYTES)) return undefined;
      return context;
    },
    async call(request, context) {
      if (!current(context)) return notDispatched;
      const privateState = request.name === HEADLESS_APPROVED_TURN_TOOL ? readPrivateTurnState() : "absent";
      if (privateState === "closed") return notDispatched;
      const tool = privateState === "current" ? privateApprovedTurn.get(request.name) : tools.get(request.name);
      if (!tool || typeof request.argumentsJson !== "string" ||
          Buffer.byteLength(request.argumentsJson, "utf8") > HEADLESS_TOOL_INPUT_BYTES) return invalid;
      let input: unknown;
      try {input = JSON.parse(request.argumentsJson);} catch {return invalid;}
      const active: Invocation = {context, dispatched: false, uncertain: false};
      return invocation.run(active, async () => {
        try {
          const result = await tool.run(input, context);
          if (!current(context) || active.uncertain) return active.dispatched ? unconfirmed : notDispatched;
          if (!result) return invalid;
          if (result.content.length !== 1 || result.content[0]?.type !== "text" ||
              Buffer.byteLength(result.content[0].text, "utf8") > HEADLESS_TOOL_RESULT_BYTES)
            return active.dispatched ? unconfirmed : notDispatched;
          const decoded: unknown = JSON.parse(result.content[0].text);
          if (!decoded || typeof decoded !== "object" || !("ok" in decoded) ||
              typeof decoded.ok !== "boolean" || result.isError !== !decoded.ok)
            return active.dispatched ? unconfirmed : notDispatched;
          if (!active.dispatched) return !decoded.ok && "code" in decoded && decoded.code === "headless.invalid-request"
            ? invalid : notDispatched;
          return {kind: "reply", resultJson: result.content[0].text, isError: result.isError};
        } catch {return active.dispatched ? unconfirmed : invalid;}
      });
    },
  } satisfies HeadlessToolBrokerPort);
}
