import assert from "node:assert/strict";
import test, {type TestContext} from "node:test";
import {Client} from "@modelcontextprotocol/client";
import {InMemoryTransport, McpServer} from "@modelcontextprotocol/server";
import {z} from "zod/v4";
import {createWorkspaceId} from "../../../../modules/contracts/workspace";
import {isHeadlessHostIncarnationId} from "../../../../modules/contracts/headless";
import {AssetWorkflowDiagnosticError, assetObject, assetValue, assertAssetDenied, callAssetFeatureTool, observeAssetState,
  saveApprovedAssetStep, type AssetToolCall} from "../visual-composer/headless-asset-workflow-journey";

async function pair(t: TestContext, handler: () => Promise<{content: {type: "text"; text: string}[]; isError?: boolean}>) {
  const server = new McpServer({name: "in-memory-asset-oracle", version: "1"});
  server.registerTool("fixture", {inputSchema: z.strictObject({})}, handler);
  const client = new Client({name: "in-memory-asset-oracle", version: "1"});
  t.after(async () => {try {await client.close();} finally {await server.close();}});
  const [left, right] = InMemoryTransport.createLinkedPair(); await server.connect(right); await client.connect(left);
  return client;
}
test("the Asset helper uses the official SDK and preserves a bounded response", async t => {
  const client = await pair(t, async () => ({content: [{type: "text", text: '{"ok":true,"value":{"effects":"none"}}'}]}));
  assert.deepEqual(assetValue(await callAssetFeatureTool(client, "fixture")), {effects: "none"});
});
test("an official MCP domain denial keeps its error flag and finite result", async t => {
  const client = await pair(t, async () => ({isError: true,
    content: [{type: "text", text: '{"ok":false,"code":"headless.forbidden"}'}]}));
  assert.deepEqual(await callAssetFeatureTool(client, "fixture"), {ok: false, code: "headless.forbidden"});
});
for (const [name, reply] of [
  ["multiple contents", {content: [{type: "text", text: "{}"}, {type: "text", text: "{}"}]}],
  ["oversized contents", {content: [{type: "text", text: " ".repeat(64 * 1024 + 1)}]}],
  ["malformed JSON", {content: [{type: "text", text: "{"}]}],
  ["array result", {content: [{type: "text", text: "[]"}]}],
  ["tool failure", {content: [{type: "text", text: "{}"}], isError: true}],
  ["contradictory error flag", {content: [{type: "text", text: '{"ok":true,"value":{}}'}], isError: true}],
  ["extra private error fields", {content: [{type: "text", text: '{"ok":false,"code":"headless.forbidden","private":"private-body"}'}], isError: true}],
] as const) test(`Asset evidence rejects ${name}`, async t => {
  const client = await pair(t, async () => ({content: reply.content.map(part => ({...part})),
    ...("isError" in reply ? {isError: reply.isError} : {})}));
  await assert.rejects(callAssetFeatureTool(client, "fixture"));
});
test("denial evidence must contain only the expected finite failure", () => {
  assertAssetDenied({ok: false, code: "headless.forbidden"}, ["headless.forbidden"]);
  for (const result of [{ok: true, code: "headless.forbidden"}, {ok: false, code: "headless.not-found"},
    {ok: false, code: "headless.forbidden", private: "not-evidence"}])
    assert.throws(() => assertAssetDenied(result, ["headless.forbidden"]));
  for (const raw of [undefined, null, [], "text"]) assert.throws(() => assetObject(raw));
  assert.throws(() => assetValue({ok: false, code: "headless.forbidden"}));
});
test("a false observation is a result, rather than an unbounded retry", async () => {
  let calls = 0; assert.equal(await observeAssetState(async () => {calls++; return false;}), false); assert.equal(calls, 1);
});
test("failure diagnostics retain only finite public codes and exclude private reply fields", () => {
  assert.throws(() => assetValue({ok: false, code: "headless.forbidden", private: "private-body"}), error =>
    error instanceof AssetWorkflowDiagnosticError && error.code === "headless.forbidden" && !error.message.includes("private-body"));
  assert.throws(() => assetValue({ok: false, code: "headless.private-body"}), error =>
    error instanceof AssetWorkflowDiagnosticError && error.code === "unexpected-reply" && !JSON.stringify(error).includes("private-body"));
});

function oracle(failure?: "preapproval" | "unconfirmed" | "replay" | "revoked" | "system" | "strict-denial") {
  const hostIncarnationId = "00000000-0000-4000-8000-000000000001";
  assert.ok(isHeadlessHostIncarnationId(hostIncarnationId));
  const scope = {hostIncarnationId, workspaceId: createWorkspaceId("workspace.synthetic")};
  const fingerprint = "a".repeat(64), calls: string[] = [];
  let approved = false, revoked = false, effects = 0;
  const state = () => ({ok: true, value: {fingerprint, revision: revoked ? 3 : approved ? 2 : 1,
    stepCount: 1, expiresAt: Date.now() + 60_000, status: revoked ? "revoked" : approved ? "approved" : "pending",
    approvedSteps: approved ? 1 : 0, ...(approved ? {mode: "whole-plan"} : {})}});
  const reference = failure === "system" ? {systemId: "system.synthetic", recordRevision: 1, revisionId: "system.synthetic.r1"}
    : {workspaceId: scope.workspaceId, planId: "plan.synthetic", updatedAt: "2026-12-02T00:00:00.000Z",
    planStatus: "draft", executionReadiness: "not-checked"};
  const call: AssetToolCall = async (name, input) => {
    calls.push(name);
    if (name === "aisb_preview_build_plan") return {ok: true, value: {fingerprint}};
    if (name === "aisb_request_build_plan_approval" || name === "aisb_build_plan_approval_status") return state();
    assert.equal(name, "aisb_run_approved_build_step");
    assert.equal(input?.fingerprint, fingerprint); assert.equal(input?.step, 1);
    if (!approved && failure === "preapproval") return {ok: true, value: {}};
    if (!approved || (revoked && failure !== "revoked") || failure === "unconfirmed")
      return {ok: false, code: failure === "strict-denial" ? "headless.forbidden" : "headless.operation-unconfirmed"};
    const kind = effects++ === 0 || failure === "replay" ? "committed" : "replayed";
    return {ok: true, value: {kind, ...(failure === "system" ? {} : {operation: "assets.change-plan"}), reference,
      fingerprint, approvalRevision: 2, step: 1, expiresAt: Date.now() + 60_000}};
  };
  const ui = {async approve(value: string) {assert.equal(value, fingerprint); approved = true; calls.push("popup-approve");},
    async withdraw() {revoked = true; calls.push("popup-withdraw");}, async close() {calls.push("popup-close");}};
  return {call, scope, ui, calls};
}
test("one Asset effect has independent approval, exact replay and withdrawal denial", async () => {
  const f = oracle(); const result = await saveApprovedAssetStep(f.call, f.scope, {operation: "assets.change-plan"}, f.ui);
  assert.equal(result.kind, "committed");
  assert.ok(f.calls.indexOf("popup-approve") > f.calls.indexOf("aisb_run_approved_build_step"));
  assert.ok(f.calls.indexOf("popup-withdraw") > f.calls.indexOf("popup-approve"));
  assert.equal(f.calls.at(-1), "popup-close");
});
test("the same approval helper preserves original saved-System result contracts", async () => {
  const f = oracle("system");
  const result = await saveApprovedAssetStep(f.call, f.scope, {operation: "systems.create"}, f.ui);
  assert.ok(!("operation" in result)); assert.equal(result.reference.systemId, "system.synthetic");
  assert.equal(f.calls.at(-1), "popup-close");
});
test("original strict prepare denial stays distinct from an unconfirmed mutation", async () => {
  const f = oracle("strict-denial"), phases: string[] = [];
  const result = await saveApprovedAssetStep(f.call, f.scope, {operation: "assets.change-plan"}, f.ui, phase => phases.push(phase));
  assert.equal(result.kind, "committed");
  assert.deepEqual(phases, ["preview", "submit", "preapproval-denial", "popup", "status", "save", "replay", "withdraw", "withdrawn-denial"]);
});
test("approval and withdrawal wait for original UI decisions without repeating writes", async () => {
  const f = oracle("strict-denial"); let reads = 0;
  let approved: Record<string, unknown> | undefined;
  const delayed: AssetToolCall = async (name, input) => {
    const result = await f.call(name, input);
    if (name !== "aisb_build_plan_approval_status") return result;
    reads++;
    if (reads === 1) return {ok: true, value: {fingerprint: "a".repeat(64), revision: 1, stepCount: 1,
      expiresAt: Date.now() + 60_000, status: "pending", approvedSteps: 0}};
    if (reads === 2) approved = result;
    if (reads === 3) {assert.ok(approved); return approved;}
    return result;
  };
  const result = await saveApprovedAssetStep(delayed, f.scope, {operation: "assets.change-plan"}, f.ui);
  assert.equal(result.kind, "committed"); assert.equal(reads, 4);
  assert.equal(f.calls.filter(name => name === "aisb_run_approved_build_step").length, 4);
});
for (const failure of ["preapproval", "unconfirmed", "replay", "revoked"] as const)
  test(`Asset workflow does not accept ${failure} evidence`, async () => {
    const f = oracle(failure);
    await assert.rejects(saveApprovedAssetStep(f.call, f.scope, {operation: "assets.change-plan"}, f.ui));
    assert.notEqual(f.calls.at(-1), "popup-close");
    if (failure === "unconfirmed") assert.equal(f.calls.filter(value => value === "aisb_run_approved_build_step").length, 2,
      "An uncertain effect cannot be run again or converted to a fresh write.");
  });
