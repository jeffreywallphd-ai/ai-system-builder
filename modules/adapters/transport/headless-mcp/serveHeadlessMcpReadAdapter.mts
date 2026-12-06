import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createHeadlessMcpReadForwarder, createManagedHeadlessMcpReadForwarder } from "./createHeadlessMcpReadForwarder.mjs";
import { boundHeadlessMcpStdio } from "./boundHeadlessMcpStdio.mjs";
import { registerHeadlessToolCatalog } from "./registerHeadlessToolCatalog.js";
import type {z} from "zod/v4";

const requestedMode = process.env.AISB_HEADLESS_MODE;
const managed = requestedMode === "managed";
const enablePlanReview = process.env.AISB_HEADLESS_ENABLE_PLAN_REVIEW === "1";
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
}, enableAuthoring, enableManagedConsent, enableManagedDelivery, enablePlanReview, enableModelTaskControl, enableConversation) : requestedMode === undefined || requestedMode === "desktop" ? createHeadlessMcpReadForwarder(
  process.env.AISB_HEADLESS_ENDPOINT, process.env.AISB_HEADLESS_FINGERPRINT, process.env.AISB_HEADLESS_CREDENTIAL,
  enableAuthoring, enableConversation, enablePresentation, enablePlanReview, enableModelTaskControl,
) : undefined;
delete process.env.AISB_HEADLESS_CREDENTIAL;
delete process.env.AISB_HEADLESS_MANAGED_CREDENTIAL;

serveStdio(() => {
  const host = managed ? "managed" : "desktop";
  const mode = enablePlanReview ? "plan-review" : enableAuthoring ? "authoring" : "read";
  const server = new McpServer({ name: `ai-system-builder-${host}-${mode}`, version: "1.0.0" }, { capabilities: { tools: {} } });
  registerHeadlessToolCatalog({registerTool: (name, definition, callback) => {
    const inputSchema: z.ZodType = definition.inputSchema;
    server.registerTool(name, {...definition, inputSchema}, (input, context) => callback(definition.inputSchema.parse(input),
      {mcpReq: {signal: context.mcpReq.signal}}));
  }}, {managed, enablePlanReview, enableModelTaskControl, enableAuthoring, enableConversation,
    enableManagedConsent, enableManagedDelivery, enablePresentation, forward});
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
