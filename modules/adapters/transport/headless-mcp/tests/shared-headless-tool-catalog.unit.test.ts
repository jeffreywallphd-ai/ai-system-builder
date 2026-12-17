import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {test} from "node:test";
import {Client} from "@modelcontextprotocol/client";
import {StdioClientTransport} from "@modelcontextprotocol/client/stdio";
import {createHeadlessToolBroker} from "../createHeadlessToolBroker";
import type {HeadlessToolCatalogOptions} from "../registerHeadlessToolCatalog";

const entry = "modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts";
const modes: readonly {name: string; options: HeadlessToolCatalogOptions}[] = [
  {name: "read", options: {}},
  {name: "authoring", options: {enableAuthoring: true}},
  {name: "conversation", options: {enableConversation: true}},
  {name: "authoring-and-conversation", options: {enableAuthoring: true, enableConversation: true}},
  {name: "presentation", options: {enablePresentation: true}},
  {name: "all", options: {enableAuthoring: true, enableConversation: true, enablePresentation: true}},
  {name: "plan-review", options: {enablePlanReview: true}},
  {name: "managed-plan-review", options: {managed: true, enablePlanReview: true}},
  {name: "model-task-control", options: {enablePlanReview: true, enableModelTaskControl: true}},
  {name: "managed-model-task-control", options: {managed: true, enablePlanReview: true, enableModelTaskControl: true}},
];

test("all ten original modes retain the published schemas and actual SDK metadata", {timeout: 90_000}, async () => {
  const reference = JSON.parse(await readFile("skills/control-ai-system-builder/references/mcp-tools.json", "utf8")) as {
    modes: {mode: string; tools: string[]}[]; tools: {name: string; inputSchema: unknown}[];
  };
  for (const {name, options} of modes) {
    const env: Record<string, string> = {TSX_DISABLE_CACHE: "1"};
    if (options.managed) env.AISB_HEADLESS_MODE = "managed";
    for (const [flag, key] of [["enableAuthoring", "AUTHORING"], ["enableConversation", "CONVERSATION"],
      ["enablePresentation", "PRESENTATION"], ["enablePlanReview", "PLAN_REVIEW"],
      ["enableModelTaskControl", "MODEL_TASK_CONTROL"]] as const) {
      if (options[flag]) env[`AISB_HEADLESS_ENABLE_${key}`] = "1";
    }
    const client = new Client({name: "shared-tool-catalog-fixture", version: "1.0.0"}, {listMaxPages: 1});
    const transport = new StdioClientTransport({command: process.execPath, args: ["--import", "tsx", entry],
      cwd: process.cwd(), env, stderr: "ignore", maxBufferSize: 256 * 1024});
    try {
      await client.connect(transport, {timeout: 10_000});
      const actual = await client.listTools(undefined, {timeout: 10_000});
      const direct = createHeadlessToolBroker(options).listTools()!;
      assert.equal(actual.nextCursor, undefined);
      assert.deepEqual(actual.tools.map(t => t.name).sort(), reference.modes.find(m => m.mode === name)!.tools, name);
      // The stdio question session registers its own tool outside the shared catalog.
      const question = actual.tools.find(tool => tool.name === "aisb_request_user_input");
      assert.equal(Boolean(question), options.enablePlanReview !== true, name);
      const shared = actual.tools.filter(tool => tool !== question);
      assert.deepEqual(direct.map(t => ({name: t.name, description: t.description,
        inputSchema: JSON.parse(t.inputSchemaJson), annotations: t.annotations})), shared, name);
      for (const tool of actual.tools) assert.deepEqual(tool.inputSchema,
        reference.tools.find(t => t.name === tool.name)!.inputSchema, tool.name);
    } finally {await client.close();}
  }
});

test("importing definitions leaves credentials, stdio and connection startup untouched", {timeout: 15_000}, async () => {
  const script = `
    import assert from 'node:assert/strict';
    const before=process.stdin.listenerCount('data');
    process.env.AISB_HEADLESS_CREDENTIAL='synthetic-only-desktop';
    process.env.AISB_HEADLESS_MANAGED_CREDENTIAL='synthetic-only-managed';
    await import('./modules/adapters/transport/headless-mcp/registerHeadlessToolCatalog.ts');
    assert.equal(process.env.AISB_HEADLESS_CREDENTIAL,'synthetic-only-desktop');
    assert.equal(process.env.AISB_HEADLESS_MANAGED_CREDENTIAL,'synthetic-only-managed');
    assert.equal(process.stdin.listenerCount('data'),before);
    process.stdout.write('definitions-only');`;
  const result = await promisify(execFile)(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script],
    {windowsHide: true, timeout: 10_000, maxBuffer: 1024});
  assert.equal(result.stdout, "definitions-only");
  assert.equal(result.stderr, "");
});

test("trusted mode capture preserves plan-review exclusions and managed window consent", () => {
  const base = {enablePlanReview: true, enableAuthoring: true, enableConversation: true, enablePresentation: true};
  const names = createHeadlessToolBroker(base).listTools()!.map(t => t.name);
  assert(!names.includes("aisb_create_system")); assert(!names.includes("aisb_send_approved_turn"));
  assert(!names.includes("aisb_request_window"));
  const noConsent = createHeadlessToolBroker({managed: true, enablePresentation: true}).listTools()!;
  assert(!noConsent.some(t => t.name === "aisb_list_windows"));
  const consent = createHeadlessToolBroker({managed: true, enableManagedConsent: true}).listTools()!;
  assert(consent.some(t => t.name === "aisb_request_window"));
  assert(!consent.some(t => t.name === "aisb_present_in_window"));
  assert(createHeadlessToolBroker({managed: true, enableManagedConsent: true, enableManagedDelivery: true})
    .listTools()!.some(t => t.name === "aisb_present_in_window"));
});
