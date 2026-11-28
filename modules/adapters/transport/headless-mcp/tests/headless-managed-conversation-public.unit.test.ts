import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { HEADLESS_CONTRACT_VERSION as version } from "../../../../contracts/headless";

const configured = { httpsOrigin: "https://127.0.0.1:18443", credential: "synthetic-managed-credential",
  organizationId: "synthetic-managed-org", workspaceId: "synthetic-managed-workspace" };
const input = { version, operation: "conversation.send-approved-turn", input: {
  hostIncarnationId: "c2f2dbdc-fd4d-49cc-ab7d-820a220c6f92", workspaceId: configured.workspaceId,
  planId: "plan.synthetic", planRevision: "revision.synthetic", snapshotRevision: "snapshot.synthetic",
  sessionId: "session.synthetic", key: "f6a1fb93-5c90-44ac-a04e-6f152d47a703", text: "Synthetic message." } };

test("Managed forwarding never sends a turn without the independent capability or with plan-review purpose", async () => {
  const module = await import(pathToFileURL(resolve("modules/adapters/transport/headless-mcp/createHeadlessMcpReadForwarder.mts")).href);
  for (const [planReview, conversation] of [[false, false], [true, false], [true, true]]) {
    const forward = module.createManagedHeadlessMcpReadForwarder(configured, true, true, true, planReview, true, conversation);
    assert.ok(forward);
    assert.deepEqual(await forward(input), { ok: false, code: "headless.forbidden" });
  }
  const forward = module.createManagedHeadlessMcpReadForwarder(configured, false, false, false, false, false, true);
  assert.ok(forward);
  assert.deepEqual(await forward({ ...input, input: { ...input.input, workspaceId: "foreign-workspace" } }),
    { ok: false, code: "headless.forbidden" });
});

for (const mode of ["default", "conversation", "plan-review"] as const) {
  test(`official Managed stdio tool discovery preserves ${mode} capability isolation`, { timeout: 15_000 }, async t => {
    const client = new Client({ name: "synthetic-managed-capabilities", version: "1" });
    t.after(() => client.close());
    await client.connect(new StdioClientTransport({ command: process.execPath, cwd: process.cwd(), stderr: "ignore",
      args: ["--import", "tsx", resolve("modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts")],
      env: { AISB_HEADLESS_MODE: "managed", AISB_HEADLESS_MANAGED_ORIGIN: configured.httpsOrigin,
        AISB_HEADLESS_MANAGED_CREDENTIAL: configured.credential, AISB_HEADLESS_MANAGED_ORGANIZATION_ID: configured.organizationId,
        AISB_HEADLESS_MANAGED_WORKSPACE_ID: configured.workspaceId,
        AISB_HEADLESS_ENABLE_CONVERSATION: mode === "default" ? "0" : "1",
        AISB_HEADLESS_ENABLE_PLAN_REVIEW: mode === "plan-review" ? "1" : "0",
        NODE_OPTIONS: process.env.NODE_OPTIONS ?? "", TSX_DISABLE_CACHE: "1" },
    }), { timeout: 10_000 });
    const tools = (await client.listTools()).tools;
    assert.equal(tools.some(tool => tool.name === "aisb_send_approved_turn"), mode === "conversation");
    assert.equal(tools.some(tool => tool.name === "aisb_read_conversation_task"), mode !== "plan-review");
    assert.equal(tools.some(tool => tool.name === "aisb_request_build_plan_approval"), mode === "plan-review");
    if (mode === "conversation") assert.equal(tools.find(tool => tool.name === "aisb_send_approved_turn")?.annotations?.readOnlyHint, false);
  });
}
