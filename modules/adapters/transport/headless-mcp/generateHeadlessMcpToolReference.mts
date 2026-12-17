import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const modes = [
  { name: "read", authoring: false, conversation: false },
  { name: "authoring", authoring: true, conversation: false },
  { name: "conversation", authoring: false, conversation: true },
  { name: "authoring-and-conversation", authoring: true, conversation: true },
  { name: "presentation", authoring: false, conversation: false, presentation: true },
  { name: "all", authoring: true, conversation: true, presentation: true },
  { name: "plan-review", authoring: false, conversation: false, planReview: true },
  { name: "managed-plan-review", authoring: false, conversation: false, planReview: true, managed: true },
  { name: "model-task-control", authoring: false, conversation: false, planReview: true, modelTaskControl: true },
  { name: "managed-model-task-control", authoring: false, conversation: false, planReview: true, modelTaskControl: true, managed: true },
  { name: "desktop-image-plan-review", authoring:false,conversation:false,planReview:true,images:true },
  { name: "managed-image-plan-review", authoring:false,conversation:false,planReview:true,images:true,managed:true },
  { name: "desktop-workspace-plan-review", authoring: false, conversation: false, planReview: true, workspaceActions: true },
  { name: "desktop-image-and-workspace-plan-review", authoring: false, conversation: false, planReview: true, images: true, workspaceActions: true },
  { name: "managed-workspace-plan-review", authoring: false, conversation: false, planReview: true, managed: true, workspaceActions: true },
  { name: "managed-image-and-workspace-plan-review", authoring: false, conversation: false, planReview: true, managed: true, images: true, workspaceActions: true },
] as const;
const entrypoint = fileURLToPath(new URL("./serveHeadlessMcpReadAdapter.mts", import.meta.url));
const repository = fileURLToPath(new URL("../../../../", import.meta.url));
type Tool = Awaited<ReturnType<Client["listTools"]>>["tools"][number];
type ReferenceTool = Pick<Tool, "name" | "inputSchema">;

export async function collectHeadlessMcpToolReference() {
  const tools = new Map<string, ReferenceTool>();
  const listings:{mode:string;tools:string[]}[] = [];
  const overrides:{mode:string;profile:string;tools:ReferenceTool[]}[]=[];
  const imageVariants = ["aisb_model_workflow", "aisb_preview_build_plan", "aisb_request_build_plan_approval", "aisb_run_approved_build_step"];
  const workspaceVariants = ["aisb_plan_capabilities", "aisb_preview_build_plan", "aisb_request_build_plan_approval", "aisb_run_approved_build_step"];
  for (const mode of modes) {
    // The SDK inherits a fixed OS environment allowlist. Pass only discovery
    // switches here, so the child has no connector endpoint, pin or credential.
    const env: Record<string, string> = { TSX_DISABLE_CACHE: "1" };
    if (mode.authoring) env.AISB_HEADLESS_ENABLE_AUTHORING = "1";
    if (mode.conversation) env.AISB_HEADLESS_ENABLE_CONVERSATION = "1";
    if ("presentation" in mode && mode.presentation) env.AISB_HEADLESS_ENABLE_PRESENTATION = "1";
    if ("planReview" in mode && mode.planReview) env.AISB_HEADLESS_ENABLE_PLAN_REVIEW = "1";
    if ("modelTaskControl" in mode && mode.modelTaskControl) env.AISB_HEADLESS_ENABLE_MODEL_TASK_CONTROL = "1";
    if ("managed" in mode && mode.managed) env.AISB_HEADLESS_MODE = "managed";
    const images = "images" in mode && mode.images;
    const workspaces = "workspaceActions" in mode && mode.workspaceActions;
    if (images) env.AISB_HEADLESS_ENABLE_IMAGE_ACTIONS = "1";
    if (workspaces) env.AISB_HEADLESS_ENABLE_WORKSPACE_ACTIONS = "1";
    const possibleOverrides = new Set([...(images ? imageVariants : []), ...(workspaces ? workspaceVariants : [])]);
    const transport = new StdioClientTransport({
      command: process.execPath, args: ["--import", "tsx", entrypoint], cwd: repository,
      env, stderr: "ignore", maxBufferSize: 256 * 1024,
    });
    const client = new Client({ name: "ai-system-builder-tool-reference", version: "1.0.0" }, { listMaxPages: 1 });
    try {
      await client.connect(transport, { timeout: 10_000 });
      const listed = await client.listTools(undefined, { timeout: 10_000 });
      // Agent modes include the ordinary-question tool. The separate plan-review
      // mode stays at 34 entries and excludes it. Keep all discovery bounds.
      if (listed.nextCursor !== undefined || listed.tools.length > 34) {
        throw new Error("The finite MCP catalog exceeded its discovery bound.");
      }
      const names = new Set<string>();
      const variants:ReferenceTool[]=[];
      for (const { name, inputSchema } of listed.tools) {
        if (!/^aisb_[a-z_]{1,64}$/.test(name) || names.has(name) || inputSchema.type !== "object" ||
            inputSchema.additionalProperties !== false) {
          throw new Error("The MCP catalog contains an unexpected tool definition.");
        }
        names.add(name);
        const previous = tools.get(name);
        if (previous && JSON.stringify(previous.inputSchema) !== JSON.stringify(inputSchema)) {
          if (!possibleOverrides.has(name)) throw new Error("A shared MCP tool has unexpected schemas across modes.");
          variants.push({name,inputSchema});continue;
        }
        tools.set(name, { name, inputSchema });
      }
      if (possibleOverrides.size) {
        if (variants.length !== possibleOverrides.size) throw Error("Incomplete plan-review schema overrides.");
        const baseMode = "managed" in mode && mode.managed ? "managed-plan-review" : "plan-review";
        const base = listings.find(row => row.mode === baseMode);
        if (!base || JSON.stringify(base.tools) !== JSON.stringify([...names].sort())) throw Error("The profile changed the base plan-review tool list.");
        const host = baseMode === "managed-plan-review" ? "managed" : "desktop";
        const profile = workspaces ? `${host}${images ? "-image-and" : ""}-workspace-actions` : `${host}-image-actions`;
        overrides.push({mode: baseMode, profile, tools: variants.sort((a, b) => a.name.localeCompare(b.name))});
      } else listings.push({mode: mode.name, tools: [...names].sort()});
    } finally {
      await client.close();
    }
  }
  return {
    schema_version: "headless-mcp-tool-reference-v2",
    modes: listings,
    tools: [...tools.keys()].sort().map(name => tools.get(name)!),
    schema_overrides:overrides,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 2) throw new Error("The MCP reference command accepts no arguments.");
    process.stdout.write(JSON.stringify(await collectHeadlessMcpToolReference(), null, 2) + "\n");
  } catch {
    process.stderr.write("The finite MCP tool reference could not be generated.\n");
    process.exitCode = 1;
  }
}
