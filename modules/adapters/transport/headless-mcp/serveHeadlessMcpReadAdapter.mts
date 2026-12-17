import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createHeadlessMcpReadForwarder, createManagedHeadlessMcpReadForwarder } from "./createHeadlessMcpReadForwarder.mjs";
import { boundHeadlessMcpStdio } from "./boundHeadlessMcpStdio.mjs";
import { registerHeadlessToolCatalog } from "./registerHeadlessToolCatalog.js";
import type {z} from "zod/v4";
import {createHeadlessQuestionMcpSession, hasHeadlessQuestionContinuation} from "./registerHeadlessQuestionTool.mjs";

const requestedMode = process.env.AISB_HEADLESS_MODE;
const managed = requestedMode === "managed";
const enablePlanReview = process.env.AISB_HEADLESS_ENABLE_PLAN_REVIEW === "1";
const enableImageActions=enablePlanReview&&process.env.AISB_HEADLESS_ENABLE_IMAGE_ACTIONS==="1";
const enableWorkspaceActions = !managed && enablePlanReview && process.env.AISB_HEADLESS_ENABLE_WORKSPACE_ACTIONS === "1";
const enableManagedWorkspaceActions = managed && enablePlanReview && process.env.AISB_HEADLESS_ENABLE_WORKSPACE_ACTIONS === "1";
const enableModelTaskControl = enablePlanReview && process.env.AISB_HEADLESS_ENABLE_MODEL_TASK_CONTROL === "1";
const enableAuthoring = !enablePlanReview && process.env.AISB_HEADLESS_ENABLE_AUTHORING === "1";
const enableConversation = !enablePlanReview && process.env.AISB_HEADLESS_ENABLE_CONVERSATION === "1";
const enableManagedConsent = managed && !enablePlanReview && process.env.AISB_HEADLESS_ENABLE_MANAGED_CONSENT === "1";
const enableManagedDelivery = enableManagedConsent && process.env.AISB_HEADLESS_ENABLE_MANAGED_PRESENTATION === "1";
const enablePresentation = managed ? enableManagedConsent : !enablePlanReview && process.env.AISB_HEADLESS_ENABLE_PRESENTATION === "1";
const forward = managed ? createManagedHeadlessMcpReadForwarder({
  httpsOrigin: process.env.AISB_HEADLESS_MANAGED_ORIGIN,
  credential: process.env.AISB_HEADLESS_MANAGED_CREDENTIAL,
  organizationId: process.env.AISB_HEADLESS_MANAGED_ORGANIZATION_ID,
  workspaceId: process.env.AISB_HEADLESS_MANAGED_WORKSPACE_ID,
}, enableAuthoring, enableManagedConsent, enableManagedDelivery, enablePlanReview, enableModelTaskControl, enableConversation,
  enableImageActions, enableManagedWorkspaceActions) : requestedMode === undefined || requestedMode === "desktop" ? createHeadlessMcpReadForwarder(
  process.env.AISB_HEADLESS_ENDPOINT, process.env.AISB_HEADLESS_FINGERPRINT, process.env.AISB_HEADLESS_CREDENTIAL,
  enableAuthoring, enableConversation, enablePresentation, enablePlanReview, enableModelTaskControl, enableImageActions, enableWorkspaceActions,
) : undefined;
delete process.env.AISB_HEADLESS_CREDENTIAL;
delete process.env.AISB_HEADLESS_MANAGED_CREDENTIAL;
const questions = createHeadlessQuestionMcpSession({forward: !enablePlanReview ? forward?.questions : undefined});
process.stdin.once("close", () => questions.close());
process.stdout.once("close", () => questions.close());

serveStdio(() => {
  const host = managed ? "managed" : "desktop";
  const mode = enablePlanReview ? "plan-review" : enableAuthoring ? "authoring" : "read";
  const server = new McpServer({ name: `ai-system-builder-${host}-${mode}`, version: "1.0.0" }, { capabilities: { tools: {} }, ...questions.serverOptions });
  registerHeadlessToolCatalog({registerTool: (name, definition, callback) => {
    const inputSchema: z.ZodType = definition.inputSchema;
    server.registerTool(name, {...definition, inputSchema}, (input, context) => hasHeadlessQuestionContinuation(context)
      ? {content: [{type: "text", text: JSON.stringify({ok: false, code: "headless.invalid-request"})}], isError: true}
      : callback(definition.inputSchema.parse(input), {mcpReq: {signal: context.mcpReq.signal}}));
  }}, {managed, enablePlanReview, enableModelTaskControl, enableImageActions, enableWorkspaceActions, enableManagedWorkspaceActions, enableAuthoring, enableConversation,
    enableManagedConsent, enableManagedDelivery, enablePresentation, forward});
  // Agent modes stay below the original 34-tool discovery bound. The separate
  // 34-tool plan-review catalog receives no ordinary-question registration.
  if (!enablePlanReview) questions.register(server);
  return server;
}, {
  transport: boundHeadlessMcpStdio(process.stdin, process.stdout, () => {
    process.exitCode = 1;
    process.stdin.destroy();
    process.stdout.destroy();
  }),
  maxSubscriptions: 1,
  // Keep SDK diagnostics out of protocol/stdout and do not print untrusted errors.
  onerror: () => {},
});
