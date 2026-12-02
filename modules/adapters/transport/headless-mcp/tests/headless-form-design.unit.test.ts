import assert from "node:assert/strict";
import test from "node:test";
import {resolve} from "node:path";
import {readFile} from "node:fs/promises";
import {Client} from "@modelcontextprotocol/client";
import {StdioClientTransport} from "@modelcontextprotocol/client/stdio";

for (const host of ["desktop", "managed"] as const) test(`${host} official SDK advertises closed Form design shapes only through approved design tools`, {timeout: 20_000}, async () => {
  const client = new Client({name: "form-design-schema", version: "1"});
  try {
    await client.connect(new StdioClientTransport({command: process.execPath, cwd: process.cwd(), stderr: "ignore",
      args: ["--import", "tsx", resolve("modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts")],
      env: {AISB_HEADLESS_MODE: host, AISB_HEADLESS_ENABLE_PLAN_REVIEW: "1", TSX_DISABLE_CACHE: "1"}}));
    const tools = (await client.listTools()).tools;
    const reference = JSON.parse(await readFile("skills/control-ai-system-builder/references/mcp-tools.json", "utf8")) as {tools: {name: string; inputSchema: unknown}[]};
    for (const name of ["aisb_read_system", "aisb_request_build_plan_approval", "aisb_preview_build_plan"]) {
      const tool = tools.find(row => row.name === name); assert.ok(tool);
      assert.deepEqual(tool.inputSchema, reference.tools.find(row => row.name === name)?.inputSchema);
      const schema = JSON.stringify(tool.inputSchema);
      for (const kind of ["add-supporting-asset", "connect-form-route", "connect-form-action"]) assert.ok(schema.includes(kind), name + kind);
      for (const property of ["fromPageId", "destinationId", "recordField", "operationInstanceId"]) assert.ok(schema.includes(property));
      assert.equal(tool.inputSchema.additionalProperties, false);
    }
    assert.equal(tools.some(row => /approve_plan|grant_permission/.test(row.name)), false);
    assert.ok(tools.length <= 34);
  } finally {await client.close();}
});
test("legacy direct authoring schemas retain their original five edit kinds", {timeout: 20_000}, async () => {
  const client = new Client({name: "legacy-form-isolation", version: "1"});
  try {
    await client.connect(new StdioClientTransport({command: process.execPath, cwd: process.cwd(), stderr: "ignore",
      args: ["--import", "tsx", resolve("modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts")],
      env: {AISB_HEADLESS_ENABLE_AUTHORING: "1", TSX_DISABLE_CACHE: "1"}}));
    const tools = (await client.listTools()).tools;
    for (const name of ["aisb_preview_edits", "aisb_apply_edits"]) {
      const schema = JSON.stringify(tools.find(row => row.name === name)?.inputSchema); assert.ok(schema);
      for (const kind of ["add", "configure", "connect", "move", "remove"]) assert.ok(schema.includes(`"${kind}"`));
      for (const kind of ["select-model", "connect-conversation", "add-supporting-asset", "connect-form-route", "connect-form-action"]) assert.equal(schema.includes(kind), false);
    }
  } finally {await client.close();}
});
