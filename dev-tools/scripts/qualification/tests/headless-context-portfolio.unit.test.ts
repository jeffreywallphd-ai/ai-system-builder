import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createOpenAIFrontierAssistantAdapter } from "../../../../modules/adapters/model/frontier/createOpenAIFrontierAssistantAdapter";
import { createHeadlessToolBroker } from "../../../../modules/adapters/transport/headless-mcp/createHeadlessToolBroker";
import { createWorkspaceId } from "../../../../modules/contracts/workspace";
import { readPortfolioPolicy } from "../check-headless-portfolio-policy.mjs";
import { ASSISTANT_WORKFLOW_SYNTHETIC_KEY, installAssistantWorkflowProtocol,
  type AssistantWorkflowGlobal } from "../visual-composer/assistant-workflow-protocol";
import { contextHostMetricsWithinPolicy, createPortfolioObservationClock, decodePortfolioContextReply,
  parseOwnedPortfolioMemory } from "../visual-composer/headless-portfolio-observations";
import { readPresentedContext } from "../visual-composer/e2e/headless-context-workflow";

test("Playwright can load the fixed Desktop Context case without starting a host", () => {
  const listing = execFileSync(process.execPath, ["node_modules/@playwright/test/cli.js", "test", "--list", "--reporter=line",
    "--config=dev-tools/config/playwright.visual-composer.config.ts", "--project=packaged-desktop",
    "--grep", "approves saves queries rebuilds and reveals real Context through MCP", "packaged-desktop-headless.e2e.spec.ts"], {
    cwd: process.cwd(), encoding: "utf8", windowsHide: true, timeout: 25_000, maxBuffer: 32 * 1024,
    env: {...process.env, VISUAL_COMPOSER_CONTEXT_MODEL_ACQUISITION:
      ".local-codex/model-qualification/minilm-00000000-0000-4000-8000-000000000000/acquisition.json"},
  });
  assert.match(listing, /packaged Desktop approves saves queries rebuilds and reveals real Context through MCP/);
  assert.match(listing, /Total: 1 test in 1 file/);
});

test("the portfolio clock counts actions and repeated status polls distinctly", () => {
  let now = 100;
  const clock = createPortfolioObservationClock(() => now);
  assert.throws(() => clock.poll(), /require a current portfolio action/);
  clock.action(); clock.poll(); clock.poll(); clock.action(); now += 14.1;
  assert.deepEqual(clock.finish(), {elapsedMs: 15, actionCalls: 2, statusPolls: 2});
  assert.throws(() => clock.action(), /finished portfolio observation/);
  assert.deepEqual(createPortfolioObservationClock().finish(), {elapsedMs: null, actionCalls: 0, statusPolls: 0});
});

test("the separate Managed context challenge allows two additional reads only on closed unavailability", async () => {
  const unavailable = {ok: false, code: "headless.unavailable"};
  const fresh = {ok: true, value: {context: {selection: {action: "show-context-task", taskId: randomUUID()}}}};
  let reads = 0;
  assert.equal(await readPresentedContext(async () => unavailable, async () => ++reads === 2 ? fresh : unavailable), fresh);
  assert.equal(reads, 2);
  reads = 0;
  assert.equal(await readPresentedContext(async () => unavailable, async () => {reads++; return unavailable;}), unavailable);
  assert.equal(reads, 2);
  assert.equal(await readPresentedContext(async () => unavailable), unavailable);
  for (const reply of [fresh, {ok: false, code: "headless.forbidden"}, {...unavailable, value: {}}, {code: unavailable.code}]) {
    assert.equal(await readPresentedContext(async () => reply, async () => assert.fail("Unexpected repeated read")), reply);
  }
});

test("only the original newly opened process can supply a bounded memory observation", () => {
  assert.equal(parseOwnedPortfolioMemory("23 500 4194305\r\n", 23, 400, 700), 5);
  for (const text of ["42 500 4194305", "23 399 4194305", "23 701 4194305", "23 500 0", "23 500 9999999999999999999",
    "23 500 4194305\n24 500 4194305", "23 500 4194305 unexpected"]) {
    assert.equal(parseOwnedPortfolioMemory(text, 23, 400, 700), null);
  }
});

test("portable RAG host measurements preserve missing or over-budget results", () => {
  const observed = {elapsedMs: 50_028, actionCalls: 101, statusPolls: 35};
  assert(contextHostMetricsWithinPolicy("desktop", observed, 439));
  assert(!contextHostMetricsWithinPolicy("desktop", observed, null));
  assert(!contextHostMetricsWithinPolicy("managed", {...observed, actionCalls: 129}, 439));
  assert(!contextHostMetricsWithinPolicy("desktop", {...observed, elapsedMs: 240_001}, 439));
  assert(contextHostMetricsWithinPolicy("managed", {...observed, elapsedMs: 240_001}, 439));
});

test("Context wire diagnostics identify failure stages without returning raw provider or tool output", () => {
  const privateValue = "Synthetic private response body";
  const block = (text: string) => [{type: "text", text}];
  for (const [result, expected] of [
    [{content: [{type: "resource", data: privateValue}]}, "content"],
    [{content: block("é".repeat(33 * 1024))}, "content-size"],
    [{content: block(privateValue)}, "json"],
    [{content: block(JSON.stringify({ok: false, code: "headless.forbidden", privateValue})), isError: true}, "denial-shape"],
    [{content: block(JSON.stringify({ok: false, code: "headless.forbidden"}))}, "success-shape"],
  ] as const) {
    assert.throws(() => decodePortfolioContextReply(result), {stage: expected,
      message: "The Context portfolio tool reply did not match its expected contract."});
  }
  const denial = {ok: false, code: "headless.source-not-ready"};
  assert.deepEqual(decodePortfolioContextReply({content: block(JSON.stringify(denial)), isError: true}), denial);
});

for (const managed of [false, true]) {
  test(`the ${managed ? "Managed" : "Desktop"} protocol declines an unavailable embedding source without inventing a save`, async () => {
    const root = globalThis as AssistantWorkflowGlobal;
    const previousFetch = root.fetch;
    assert.deepEqual(installAssistantWorkflowProtocol(), {installed: true});
    const protocol = root.__aisbAssistantQualification!;
    const offered = "aisb_preview_context_generation";
    const workspaceId = createWorkspaceId("headless-portfolio-fixture"), hostIncarnationId = randomUUID();
    let dispatches = 0;
    const broker = createHeadlessToolBroker({managed, enablePlanReview: true, forward: async request => {
      dispatches++;
      assert.equal(request.operation, "context.preview-generation");
      return {ok: false, code: "headless.source-not-ready"};
    }});
    const tools = broker.describe({toolNames: [offered], guideIds: []})?.tools;
    assert(tools);
    const adapter = createOpenAIFrontierAssistantAdapter({resolveCredentialForUse: async () => ASSISTANT_WORKFLOW_SYNTHETIC_KEY,
      fetch: root.fetch});
    const session = adapter.createConversation({modelId: "synthetic-portfolio-protocol", instructions: "Use only the offered app tool.",
      tools, maxOutputTokens: 128, timeoutMs: 4000}, () => true);
    assert(session);
    const control = {signal: new AbortController().signal, isCurrent: () => true};
    async function waitForRequest() {
      for (let attempt = 0; attempt < 100 && !protocol.snapshot().pending; attempt++) await new Promise<void>(resolve => setImmediate(resolve));
      assert(protocol.snapshot().pending);
    }
    try {
      const goal = readPortfolioPolicy().journeys.find((row: {id: string}) => row.id === "source-to-rag")!.goal;
      const pending = session.reply({kind: "user", text: goal}, control);
      await waitForRequest();
      const args = {hostIncarnationId, workspaceId, name: "Synthetic support RAG", sources: [
        {kind: "ingestion-file", taskId: randomUUID(), fileId: randomUUID(), taskRevision: 1}],
      settings: {kind: "rag-database", modelRecordId: "model_qualification_missing", modelUpdatedAt: new Date(0).toISOString(),
        device: "cpu", batchSize: 8, textFields: ["team"], chunkCharacters: 500, overlapCharacters: 50,
        maximumChunks: 100, sourceChecks: {preset: "recommended", allowedLanguages: ["en"], requireLicenseMetadata: false,
          requireConsentMetadata: false, includeSourceAttribution: true}}};
      protocol.tool(offered, JSON.stringify(args));
      const response = await pending;
      assert.equal(response.kind, "tool-call");
      const denied = await broker.call(response.call, control);
      assert.equal(denied.kind, "reply");
      assert.equal(denied.isError, true);
      assert.deepEqual(JSON.parse(denied.resultJson), {ok: false, code: "headless.source-not-ready"});
      const reply = session.reply({kind: "tool-result", callId: response.call.id, resultJson: denied.resultJson, isError: denied.isError}, control);
      await waitForRequest();
      assert.deepEqual(protocol.snapshot().result, {ok: false, code: "headless.source-not-ready"});
      protocol.text();
      assert.equal((await reply).kind, "message");
      assert.equal(dispatches, 1);
      assert.equal(await session.isSettled(), true);
    } finally {
      session.close(); protocol.close(); root.fetch = previousFetch;
      delete root.__aisbAssistantQualification;
    }
  });
}
