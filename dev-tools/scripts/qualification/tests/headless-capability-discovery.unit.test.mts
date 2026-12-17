import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {test} from "node:test";
import {Client} from "@modelcontextprotocol/client";
import {StdioClientTransport} from "@modelcontextprotocol/client/stdio";
import {createHeadlessToolBroker} from "../../../../modules/adapters/transport/headless-mcp/createHeadlessToolBroker.js";
import {collectHeadlessMcpToolReference} from "../../../../modules/adapters/transport/headless-mcp/generateHeadlessMcpToolReference.mts";
import {catalogOptions} from "../check-headless-capability-map.mjs";

const repository = new URL("../../../../", import.meta.url);
const reference = JSON.parse(await readFile(new URL("skills/control-ai-system-builder/references/mcp-tools.json", repository), "utf8"));
const question = reference.tools.find((row: {name: string}) => row.name === "aisb_request_user_input");

test("the published tool names, input selectors and six configured profiles match official SDK discovery", {timeout: 100_000}, async () => {
  assert.deepEqual(await collectHeadlessMcpToolReference(), reference);
});

test("the additional Managed modes map the actual configured stdio tools and schemas", {timeout: 60_000}, async () => {
  const flags = {
    "managed-read": {},
    "managed-authoring": {AISB_HEADLESS_ENABLE_AUTHORING: "1"},
    "managed-conversation": {AISB_HEADLESS_ENABLE_CONVERSATION: "1"},
    "managed-consent": {AISB_HEADLESS_ENABLE_MANAGED_CONSENT: "1"},
    "managed-presentation": {AISB_HEADLESS_ENABLE_MANAGED_CONSENT: "1", AISB_HEADLESS_ENABLE_MANAGED_PRESENTATION: "1"},
  };
  for (const [mode, switches] of Object.entries(flags)) {
    const options = catalogOptions("managed", "mcp", mode, null);
    assert(options, mode);
    const brokerRows = createHeadlessToolBroker(options).listTools()!;
    const expected = new Map(brokerRows.map(row => [row.name, JSON.parse(row.inputSchemaJson)]));
    expected.set(question.name, question.inputSchema);
    const client = new Client({name: "capability-map-discovery", version: "1.0.0"}, {listMaxPages: 1});
    const stdio = new StdioClientTransport({command: process.execPath,
      args: ["--import", "tsx", "modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts"],
      env: {TSX_DISABLE_CACHE: "1", AISB_HEADLESS_MODE: "managed", ...switches}, stderr: "ignore", maxBufferSize: 256 * 1024});
    try {
      await client.connect(stdio, {timeout: 10_000});
      const actual = await client.listTools(undefined, {timeout: 10_000});
      assert.equal(actual.nextCursor, undefined, mode);
      assert.equal(actual.tools.length, expected.size, mode);
      for (const {name, inputSchema} of actual.tools) assert.deepEqual(inputSchema, expected.get(name), `${mode}/${name}`);
    } finally {
      await client.close();
    }
  }
});

test("built-in app discovery keeps Settings private and excludes direct authoring, window control and approved turns", () => {
  for (const host of ["desktop", "managed"]) {
    const options = catalogOptions(host, "assistant", "built-in", null);
    assert(options);
    const rows = createHeadlessToolBroker(options).listTools()!;
    const schemas = new Map(rows.map(row => [row.name, JSON.parse(row.inputSchemaJson)]));
    assert(schemas.get("aisb_host_describe").properties.settingsReadiness);
    assert(schemas.get("aisb_run_approved_build_step").properties.workspaceAction);
    assert(schemas.get("aisb_run_approved_build_step").properties.imagePrompt);
    for (const name of ["aisb_apply_edits", "aisb_request_window", "aisb_send_approved_turn"]) assert(!schemas.has(name), `${host}/${name}`);
  }
  assert(!Object.hasOwn(reference.tools.find((row: {name: string}) => row.name === "aisb_host_describe").inputSchema.properties, "settingsReadiness"));
});
