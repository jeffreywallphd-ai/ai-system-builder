import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { createInMemoryStructuredDocumentStore } from "../../../../modules/adapters/persistence/shared";
import { createStructuredHeadlessPlanReviewRepository } from "../../../../modules/adapters/persistence/system-builder/createStructuredHeadlessPlanReviewRepository";
import type { HeadlessCatalogForwardRequest } from "../../../../modules/adapters/transport/headless-mcp/headlessCatalogForwarding";
import { HeadlessBuildPlanReviewUseCase } from "../../../../modules/application/use-cases/system-builder/headless-build-plan-review.use-case";
import { readHeadlessContextQueryPreviewValue, readHeadlessContextTaskValue, readHeadlessPlanReviewAgentResult, readHeadlessPlanStepResult,
  type HeadlessContextTaskValue, type HeadlessPlanReviewDecisionChoice, type HeadlessHostIncarnationId, type HeadlessPlanStepResult, type HeadlessPlanStepTarget } from "../../../../modules/contracts/headless";
import { normalizeIngestionTaskFileId, normalizeIngestionTaskId } from "../../../../modules/contracts/ingestion";
import { createOrganizationId } from "../../../../modules/contracts/organization";
import { readConfirmedFailedContextBuild } from "../visual-composer/e2e/headless-context-failure-oracles";

import type { FrontierAssistantConversation } from "../../../../modules/application/ports/frontier-assistant/frontier-assistant-provider.port";
import { createOpenAIFrontierAssistantAdapter } from "../../../../modules/adapters/model/frontier/createOpenAIFrontierAssistantAdapter";
import { createHeadlessToolBroker } from "../../../../modules/adapters/transport/headless-mcp/createHeadlessToolBroker";
import { createWorkspaceId } from "../../../../modules/contracts/workspace";
import { readPortfolioPolicy } from "../check-headless-portfolio-policy.mjs";
import { ASSISTANT_WORKFLOW_SYNTHETIC_KEY, installAssistantWorkflowProtocol,
  type AssistantWorkflowGlobal, type AssistantWorkflowProtocol } from "../visual-composer/assistant-workflow-protocol";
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

const ragProtocolTools = ["aisb_preview_selected_local_file", "aisb_preview_context_generation", "aisb_preview_build_plan",
  "aisb_request_build_plan_approval", "aisb_build_plan_approval_status", "aisb_run_approved_build_step",
  "aisb_context_task", "aisb_read_context", "aisb_preview_context_rebuild", "aisb_preview_context_query"] as const;
type RagProtocolTool = typeof ragProtocolTools[number];
type RagProtocolPlanTarget = Pick<HeadlessPlanStepTarget, "fingerprint" | "approvalRevision" | "step">;
const ragProtocolDenied = {ok: false, code: "headless.forbidden"} as const;
const ragProtocolDigest = (value: string) => "sha256:" + createHash("sha256").update(value, "utf8").digest("hex");

function createRagProtocolOwner(managed: boolean) {
  const hostIncarnationId = randomUUID() as HeadlessHostIncarnationId;
  const workspaceId = createWorkspaceId("headless-rag-protocol");
  const workspace = {hostIncarnationId, workspaceId};
  const scope = {workspaceId, organizationId: createOrganizationId("headless-rag-protocol"),
    principalId: "synthetic-context-reviewer", registeredClientId: randomUUID()};
  const source = {taskId: normalizeIngestionTaskId("synthetic.ingestion"), fileId: normalizeIngestionTaskFileId("synthetic.file"), taskRevision: 1};
  const sourceReference = {kind: "ingestion-file" as const, ...source, taskRevision: 2};
  const csv = "topic\nBilling checks the invoice period.\nAccount support checks the recovery record.\n";
  const sourceCheckpointExpiresAt = Date.now() + 30_000;
  const sourceSummary = {reference: sourceReference, digest: ragProtocolDigest(csv), sizeBytes: Buffer.byteLength(csv),
    format: "csv", licenseStatus: "recorded" as const};
  const model = {modelRecordId: "model.synthetic", modelUpdatedAt: "2026-11-18T00:00:00.000Z",
    modelId: "synthetic/embedding-record", recordDigest: ragProtocolDigest("synthetic embedding record")};
  const settings = {kind: "rag-database" as const, modelRecordId: model.modelRecordId, modelUpdatedAt: model.modelUpdatedAt,
    chunkCharacters: 500, overlapCharacters: 50, maximumChunks: 100, textFields: ["topic"], batchSize: 4, device: "cpu" as const,
    sourceChecks: {preset: "recommended" as const, allowedLanguages: ["en"], requireLicenseMetadata: true,
      requireConsentMetadata: false, includeSourceAttribution: true}};
  const databaseName = "Synthetic support knowledge";
  const failedName = "Synthetic failed build";
  const preview = (name: string, selected: typeof settings) => ({workspaceId, name, sources: [sourceSummary],
    settings: selected, totalBytes: sourceSummary.sizeBytes, runtimeReadiness: "not-checked" as const,
    approvalRequired: true, reviewRequired: true, modelCalls: 0, externalProviderCalls: 0});
  const generationTaskId = randomUUID(), failedTaskId = randomUUID();
  const generationReport = {kind: "rag-database" as const, reportFingerprint: createHash("sha256").update("synthetic review").digest("hex"),
    sourceCount: 1, chunkCount: 2, sizeBytes: 512, requiresExplicitSave: true as const};
  const reference = {workspaceId, contextId: randomUUID(), taskId: generationTaskId, kind: "rag-database" as const,
    artifactDigest: ragProtocolDigest("synthetic database result")};
  const savedValue = {reference, name: databaseName, sizeBytes: 512, sourceCount: 1, chunkCount: 2, byteAvailability: "not-checked"};
  const expectedQuestions = ["How does billing check an invoice?", "What does account support check?"];
  const denyWrongQuestion = "What additional data is available?";
  const approvedQuestionDigests = expectedQuestions.map(ragProtocolDigest);
  const documents = createInMemoryStructuredDocumentStore();
  const plans = createStructuredHeadlessPlanReviewRepository(documents, async (_owner, target) =>
    target.hostIncarnationId === hostIncarnationId && isDeepStrictEqual(target.scope, scope),
    Date.now, async () => true, true, false, false, false, false, true, async (_owner, requests) =>
      requests.flatMap((request, index) => request.operation === "context.generate-rag" ? [{step: index + 1, model}] : []), true, true);
  const reviewer = new HeadlessBuildPlanReviewUseCase(plans, Date.now);
  const effects = {sourceSaves: 0, builds: 0, ragSaves: 0, queries: 0};
  const receipts = new Map<string, Extract<HeadlessPlanStepResult, {ok: true}>>();
  const tasks = new Map<string, {reply: HeadlessContextTaskValue; polls: number}>();
  let contextAllowed = true;
  let forwarded = 0;
  async function runStep(request: Extract<HeadlessCatalogForwardRequest, {operation: "plan.run-step"}>, isCurrent: () => boolean): Promise<HeadlessPlanStepResult> {
    const {fingerprint, approvalRevision, step} = request.input;
    const selected = await plans.read({target: {hostIncarnationId, fingerprint, scope}, isCurrent});
    if (!selected.ok || selected.snapshot.state.status !== "approved" || selected.snapshot.state.revision !== approvalRevision || step !== 1)
      return ragProtocolDenied;
    const command = selected.snapshot.preview.steps[0];
    if (!contextAllowed && command.operation.startsWith("context.")) return ragProtocolDenied;
    if (command.operation === "context.query" && request.transient?.contextQuery !== undefined &&
        ragProtocolDigest(request.transient.contextQuery) !== command.input.queryDigest) return ragProtocolDenied;
    const existing = receipts.get(fingerprint);
    if (existing) return {ok: true, value: {...existing.value, kind: "replayed"}};
    const exact = {fingerprint, approvalRevision, step, expiresAt: selected.snapshot.state.expiresAt};
    const commit = (value: Extract<HeadlessPlanStepResult, {ok: true}>["value"]) => {
      const result = {ok: true, value} as const;
      receipts.set(fingerprint, result);
      return result;
    };
    switch (command.operation) {
      case "data.save-local-source":
        assert.deepEqual({taskId: command.input.taskId, fileId: command.input.fileId, taskRevision: command.input.taskRevision}, source);
        assert.equal(effects.sourceSaves, 0);
        effects.sourceSaves++;
        return commit({...exact, kind: "committed", operation: command.operation,
          reference: {workspaceId, taskId: source.taskId, fileId: source.fileId, taskRevision: 2}});
      case "context.generate-rag": {
        assert.equal(effects.sourceSaves, 1);
        assert.deepEqual(command.input.sources, [sourceReference]);
        const failed = command.input.name === failedName;
        const taskId = failed ? failedTaskId : generationTaskId;
        assert.deepEqual(command.input.settings.textFields, failed ? ["missingColumn"] : settings.textFields);
        assert.equal(tasks.has(taskId), false);
        effects.builds++;
        tasks.set(taskId, {polls: 0, reply: failed ? {state: "failed", taskId, review: null}
          : {state: "review-required", taskId, review: generationReport}});
        return commit({...exact, kind: "started", operation: command.operation, reference: {workspaceId, taskId}});
      }
      case "context.save-result":
        assert.equal(command.input.name, databaseName);
        assert.equal(command.input.taskId, generationTaskId);
        assert.equal(command.input.reportFingerprint, generationReport.reportFingerprint);
        assert.equal(tasks.get(generationTaskId)?.reply.state, "review-required");
        assert.equal(effects.ragSaves, 0);
        effects.ragSaves++;
        return commit({...exact, kind: "committed", operation: command.operation, reference});
      case "context.query": {
        assert.equal(effects.ragSaves, 1);
        assert.deepEqual(command.input.reference, reference);
        assert.equal(command.input.maximumResults, 5);
        const rowIndex = approvedQuestionDigests.indexOf(command.input.queryDigest);
        assert.equal(rowIndex, effects.queries);
        assert.equal(request.transient?.contextQuery, expectedQuestions[rowIndex]);
        const taskId = randomUUID();
        effects.queries++;
        tasks.set(taskId, {polls: 0, reply: {state: "succeeded", taskId, review: null, query: {queryDigest: command.input.queryDigest,
          maximumResults: 5, embeddingDevice: "cpu", sources: [{reference: sourceReference, digest: sourceSummary.digest}],
          matches: [rowIndex, 1 - rowIndex].map((index, rank) => ({rank: rank + 1, score: 0.8 - rank / 10, sourceOrdinal: 1,
            chunkIndex: 0, rowIndex: index})), cleanupPending: false}}});
        return commit({...exact, kind: "started", operation: command.operation, reference: {workspaceId, taskId}});
      }
      default: return assert.fail("Unexpected synthetic plan operation.");
    }
  }
  const broker = createHeadlessToolBroker({managed, enablePlanReview: true, forward: async (request, signal) => {
    forwarded++;
    const isCurrent = () => signal?.aborted !== true;
    if ("target" in request && (request.operation === "plan.submit" || request.operation === "plan.status")) {
      assert.equal(request.target.hostIncarnationId, hostIncarnationId);
      assert.equal(request.target.workspaceId, workspaceId);
      const target = {hostIncarnationId, scope, fingerprint: request.target.fingerprint};
      const result = request.operation === "plan.submit" ? await plans.propose({target, isCurrent, proposal: {
        ...request.proposal.scope, steps: request.proposal.preview.steps.map(({operation, input}) => ({operation, ...input})),
      }}) : await plans.read({target, isCurrent});
      if (!result.ok) return ragProtocolDenied;
      const {revision, stepCount, expiresAt, status, approvedSteps, mode} = result.snapshot.state;
      return {ok: true, value: {fingerprint: target.fingerprint, revision, stepCount, expiresAt, status, approvedSteps,
        ...(mode === undefined ? {} : {mode})}};
    }
    assert("input" in request && "hostIncarnationId" in request.input && "workspaceId" in request.input);
    const {input, operation} = request;
    assert.equal(input.hostIncarnationId, hostIncarnationId);
    assert.equal(input.workspaceId, workspaceId);
    if (!contextAllowed && operation.startsWith("context.")) return ragProtocolDenied;
    switch (request.operation) {
      case "data.prepare-local-file":
        assert.deepEqual(request.input, {...workspace, ...source});
        return {ok: true, value: {workspaceId, ...source, mediaType: "text/csv", fileBytes: sourceSummary.sizeBytes,
          checkpointExpiresAt: sourceCheckpointExpiresAt, effect: "save-local-source", externalProviderCalls: 0}};
      case "context.preview-generation":
        if (request.input.settings.kind !== "rag-database" || request.input.settings.modelRecordId !== model.modelRecordId)
          return {ok: false, code: "headless.source-not-ready"};
        assert.equal(effects.sourceSaves, 1);
        assert.deepEqual(request.input.sources, [sourceReference]);
        return {ok: true, operation, value: preview(request.input.name, request.input.settings as typeof settings)};
      case "context.preview-rebuild":
        if (!effects.ragSaves || !isDeepStrictEqual(request.input.reference, reference)) return ragProtocolDenied;
        return {ok: true, operation, value: {reference, preview: preview(databaseName, settings), byteAvailability: "not-checked"}};
      case "context.preview-query": {
        if (!effects.ragSaves || !isDeepStrictEqual(request.input.reference, reference)) return ragProtocolDenied;
        const {query, maximumResults, embeddingDevice} = request.input;
        return {ok: true, operation, value: {reference, queryDigest: ragProtocolDigest(query), maximumResults, embeddingDevice,
          modelRecordId: model.modelRecordId, modelUpdatedAt: model.modelUpdatedAt, sourceCount: 1, maximumQueryCharacters: 2000,
          byteAvailability: "not-checked", runtimeReadiness: "not-checked", approvalRequired: true, output: "citation-summary"}};
      }
      case "context.saved":
        return effects.ragSaves && request.input.contextId === reference.contextId
          ? {ok: true, operation, value: savedValue} : ragProtocolDenied;
      case "context.task": {
        const {selection} = request.input;
        const accepted = selection.kind === "plan-step" ? receipts.get(selection.fingerprint)?.value.reference : undefined;
        const taskId = selection.kind === "task" ? selection.taskId : accepted && "taskId" in accepted ? accepted.taskId : undefined;
        const task = typeof taskId === "string" ? tasks.get(taskId) : undefined;
        if (!task || selection.kind === "plan-step" && selection.step !== 1) return ragProtocolDenied;
        task.polls++;
        return {ok: true, operation, value: task.polls > 1 ? task.reply : "query" in task.reply
          ? {...task.reply, state: "running", query: {...task.reply.query, matches: [], cleanupPending: true}}
          : {taskId, state: "running", review: null}};
      }
      case "plan.run-step": return runStep(request, isCurrent);
      default: return assert.fail("Unexpected synthetic Context dispatch.");
    }
  }});
  return {workspace, source, sourceReference, csv, sourceCheckpointExpiresAt, sourceSummary, model, settings, databaseName, failedName,
    generationTaskId, failedTaskId, generationReport, reference, savedValue, expectedQuestions, denyWrongQuestion,
    approvedQuestionDigests, preview, effects, receipts, tasks, broker,
    forwardedCount: () => forwarded,
    withdrawContextScope: () => {contextAllowed = false;},
    decide(fingerprint: string, expectedRevision: number, decision: HeadlessPlanReviewDecisionChoice, isCurrent: () => boolean) {
      return reviewer.decide({fingerprint, expectedRevision, decision}, hostIncarnationId, scope, {...scope,
        channel: managed ? "authenticated-chat" : "app-popup", isCurrent, canDecide: async target => target.fingerprint === fingerprint});
    },
  };
}

type RagProtocolOwner = ReturnType<typeof createRagProtocolOwner>;

function createRagProtocolDialogue(owner: RagProtocolOwner, protocol: AssistantWorkflowProtocol, controlledFetch: typeof fetch) {
  const {workspace, broker} = owner;
  const tools = broker.describe({toolNames: [...ragProtocolTools], guideIds: []})?.tools;
  assert(tools);
  assert.deepEqual(tools.map(tool => tool.name), [...ragProtocolTools]);
  const clock = createPortfolioObservationClock();
  let terminalMetrics: ReturnType<typeof clock.finish> | undefined;
  const shutdown = new AbortController();
  const control = {signal: shutdown.signal, isCurrent: () => !shutdown.signal.aborted};
  let session: FrontierAssistantConversation | undefined;
  let turn: ReturnType<FrontierAssistantConversation["reply"]> | undefined;
  let clarificationCount = 0;
  const adapter = createOpenAIFrontierAssistantAdapter({resolveCredentialForUse: async () => ASSISTANT_WORKFLOW_SYNTHETIC_KEY,
    fetch: controlledFetch});
  let prior: unknown;
  let offeredCalls = 0, completedConversations = 0;
  let conversationStart = 0;
  function beginConversation(text: string) {
    assert.equal(session, undefined);
    conversationStart = protocol.snapshot().calls;
    session = adapter.createConversation({modelId: "synthetic-portfolio-protocol", instructions: "Use the selected app tools.",
      tools, maxOutputTokens: 128, timeoutMs: 4000}, control.isCurrent);
    assert(session);
    prior = undefined;
    turn = session.reply({kind: "user", text}, control);
  }
  async function finishConversation() {
    assert(session);
    await waitForRequest();
    protocol.text();
    assert(turn);
    assert.equal((await turn).kind, "message");
    assert.equal(await session.isSettled(), true);
    const providerCalls = protocol.snapshot().calls - conversationStart;
    assert(providerCalls > 1 && providerCalls <= 32);
    session.close();
    session = undefined;
    completedConversations++;
  }
  async function waitForRequest() {
    for (let attempt = 0; attempt < 100 && !protocol.snapshot().pending; attempt++)
      await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(protocol.snapshot().pending, true);
    assert.deepEqual(protocol.snapshot().result, prior);
  }
  async function call(name: RagProtocolTool, input: Record<string, unknown>,
    mode: "action" | "poll" | "final-denial" = "action") {
    await waitForRequest();
    protocol.tool(name, JSON.stringify({...workspace, ...input}));
    assert(turn);
    const response = await turn;
    if (response.kind === "message") clarificationCount++;
    assert.equal(response.kind, "tool-call");
    assert.equal(response.call.name, name);
    assert.deepEqual(JSON.parse(response.call.argumentsJson), {...workspace, ...input});
    offeredCalls++;
    if (mode === "poll") clock.poll();
    else clock.action();
    const outcome = await broker.call(response.call, control);
    assert.equal(outcome.kind, "reply", name);
    const decoded = decodePortfolioContextReply({content: [{type: "text", text: outcome.resultJson}], isError: outcome.isError});
    if (mode === "final-denial") {
      assert.deepEqual(decoded, ragProtocolDenied);
      // Measure through the last tool outcome, before adapter settlement and cleanup.
      terminalMetrics = clock.finish();
    }
    prior = decoded;
    assert(session);
    turn = session.reply({kind: "tool-result", callId: response.call.id, resultJson: outcome.resultJson, isError: outcome.isError}, control);
    return decoded;
  }
  return {
    beginConversation, finishConversation, call, isCurrent: control.isCurrent,
    terminalMeasurement: () => terminalMetrics,
    counters: () => ({offeredCalls, completedConversations, clarificationCount}),
    async close() {
      shutdown.abort();
      session?.close();
      protocol.close();
      await turn?.catch(() => undefined);
    },
  };
}

type RagProtocolDialogue = ReturnType<typeof createRagProtocolDialogue>;

function createRagPlanDriver(owner: RagProtocolOwner, dialogue: RagProtocolDialogue) {
  const {workspace} = owner;
  const {call} = dialogue;
  let syntheticApprovals = 0;
  const fingerprints = new Set<string>();
  async function approve(step: {operation: string; idempotencyKey: string}, beforeApproval?: (fingerprint: string) => Promise<void>) {
    const steps = [step];
    const proposed = await call("aisb_preview_build_plan", {steps});
    assert(proposed.ok);
    const {fingerprint} = proposed.value as {fingerprint: string};
    assert.match(fingerprint, /^[a-f0-9]{64}$/);
    assert.equal(fingerprints.has(fingerprint), false);
    fingerprints.add(fingerprint);
    const requested = await call("aisb_request_build_plan_approval", {fingerprint, steps});
    assert(requested.ok);
    const pendingDecision = readHeadlessPlanReviewAgentResult(requested, fingerprint, 1);
    assert(pendingDecision.ok);
    assert.equal(pendingDecision.value.status, "pending");
    assert.equal(pendingDecision.value.approvedSteps, 0);
    assert.equal(pendingDecision.value.revision, 1);
    if (beforeApproval) await beforeApproval(fingerprint);
    const decision = await owner.decide(fingerprint, 1, {kind: "approve", mode: "each-change", step: 1}, dialogue.isCurrent);
    assert(decision.ok);
    syntheticApprovals++;
    const status = await call("aisb_build_plan_approval_status", {fingerprint});
    assert(status.ok);
    const approved = readHeadlessPlanReviewAgentResult(status, fingerprint, 1);
    assert(approved.ok);
    assert.deepEqual(approved.value, {fingerprint, revision: 2, stepCount: 1, status: "approved",
      expiresAt: pendingDecision.value.expiresAt, approvedSteps: 1, mode: "each-change"});
    return {fingerprint, approvalRevision: approved.value.revision, step: 1};
  }
  async function run(target: RagProtocolPlanTarget, query?: string) {
    const result = await call("aisb_run_approved_build_step", {...target, ...(query === undefined ? {} : {contextQuery: query})});
    const parsed = readHeadlessPlanStepResult(result, {...workspace, ...target}, {allowLocalFileSave: true,
      allowContextRagGeneration: true, allowContextResultSave: true, allowContextQuery: true});
    assert(parsed.ok);
    return {result, value: parsed.value};
  }
  async function task(target: RagProtocolPlanTarget, taskId: string, state: HeadlessContextTaskValue["state"]) {
    const selection = {kind: "plan-step" as const, fingerprint: target.fingerprint, step: target.step};
    const running = await call("aisb_context_task", {selection});
    const pendingTask = readHeadlessContextTaskValue(running.value, selection);
    assert.equal(pendingTask?.taskId, taskId);
    assert.equal(pendingTask.state, "running");
    const final = await call("aisb_context_task", {selection}, "poll");
    const result = readHeadlessContextTaskValue(final.value, selection);
    assert.equal(result?.taskId, taskId);
    assert.equal(result.state, state);
    return {final, result};
  }

  return {approve, run, task, approvedCount: () => syntheticApprovals};
}

type RagPlanDriver = ReturnType<typeof createRagPlanDriver>;

async function verifyRagSourceAndSave(owner: RagProtocolOwner, dialogue: RagProtocolDialogue, driver: RagPlanDriver,
  checks: Set<string>) {
  const {workspace: {workspaceId}, source, sourceCheckpointExpiresAt, sourceSummary, effects, databaseName, sourceReference,
    settings, preview, generationTaskId, generationReport, reference, savedValue} = owner;
  const {call} = dialogue;
  const {approve, run, task} = driver;
  const sourcePreview = await call("aisb_preview_selected_local_file", source);
  assert(sourcePreview.ok);
  assert.deepEqual(sourcePreview.value, {workspaceId, ...source, mediaType: "text/csv", fileBytes: sourceSummary.sizeBytes,
    checkpointExpiresAt: sourceCheckpointExpiresAt,
    effect: "save-local-source", externalProviderCalls: 0});
  const importPlan = await approve({operation: "data.save-local-source", idempotencyKey: randomUUID(), ...source},
    async fingerprint => {
      assert.deepEqual(await call("aisb_run_approved_build_step", {fingerprint, approvalRevision: 1, step: 1}), ragProtocolDenied);
      assert.equal(effects.sourceSaves, 0);
    });
  const acceptedSource = await run(importPlan);
  assert.equal(acceptedSource.value.kind, "committed");
  assert.deepEqual(acceptedSource.value.reference, {workspaceId, taskId: source.taskId, fileId: source.fileId, taskRevision: 2});
  const planInput = {name: databaseName, sources: [sourceReference], settings};
  const viewed = await call("aisb_preview_context_generation", planInput);
  assert.deepEqual(viewed.value, preview(databaseName, settings));
  assert.deepEqual(await call("aisb_preview_context_generation", {...planInput, settings: {...settings,
    modelRecordId: "model.missing"}}), {ok: false, code: "headless.source-not-ready"});
  assert.equal(effects.builds, 0);
  checks.add("resource-or-host-unavailable");
  const generation = await approve({operation: "context.generate-rag", idempotencyKey: randomUUID(), ...planInput},
    async fingerprint => {
      assert.deepEqual(await call("aisb_run_approved_build_step", {fingerprint, approvalRevision: 1, step: 1}), ragProtocolDenied);
      assert.equal(effects.builds, 0);
    });
  checks.add("initial-approval-required");
  const start = await run(generation);
  assert.equal(start.value.kind, "started");
  assert.deepEqual(start.value.reference, {workspaceId, taskId: generationTaskId});
  const reviewed = await task(generation, generationTaskId, "review-required");
  assert.deepEqual(reviewed.result.review, generationReport);
  const saveStep = {operation: "context.save-result", idempotencyKey: randomUUID(), taskId: generationTaskId,
    reportFingerprint: generationReport.reportFingerprint, name: databaseName};
  const save = await approve(saveStep, async fingerprint => {
    assert.deepEqual(await call("aisb_run_approved_build_step", {fingerprint, approvalRevision: 1, step: 1}), ragProtocolDenied);
    assert.deepEqual(await call("aisb_read_context", {contextId: reference.contextId}), ragProtocolDenied);
    assert.equal(effects.ragSaves, 0);
  });
  const saved = await run(save);
  assert.equal(saved.value.kind, "committed");
  assert.deepEqual(saved.value.reference, reference);
  assert.deepEqual((await run(save)).value, {...saved.value, kind: "replayed"});
  const beforeFailure = await call("aisb_read_context", {contextId: reference.contextId});
  assert.deepEqual(beforeFailure.value, savedValue);
  checks.add("rag-saved");
  const lineage = await call("aisb_preview_context_rebuild", {reference});
  assert.deepEqual(lineage.value, {reference, preview: viewed.value, byteAvailability: "not-checked"});
  checks.add("source-license-preserved");
  return {planInput, saveStep, save, beforeFailure};
}

type RagSavedJourney = Awaited<ReturnType<typeof verifyRagSourceAndSave>>;

async function verifyRagQueriesAndFailure(owner: RagProtocolOwner, dialogue: RagProtocolDialogue, driver: RagPlanDriver,
  saved: RagSavedJourney, checks: Set<string>) {
  const {workspace, reference, approvedQuestionDigests, effects, denyWrongQuestion, sourceReference, sourceSummary, csv,
    expectedQuestions, failedName, settings, failedTaskId} = owner;
  const {call} = dialogue;
  const {approve, run, task} = driver;
  const {planInput, saveStep, save, beforeFailure} = saved;
  let queryCleanup = 0;

  async function query(question: string, expectedRow: number) {
    const input = {reference, query: question, maximumResults: 5, embeddingDevice: "cpu"};
    const planned = await call("aisb_preview_context_query", input);
    const info = readHeadlessContextQueryPreviewValue(planned.value, {...workspace, reference, maximumResults: 5, embeddingDevice: "cpu"},
      approvedQuestionDigests[expectedRow]);
    assert(info);
    assert.equal(info.queryDigest, approvedQuestionDigests[expectedRow]);
    assert(!JSON.stringify(planned).includes(question));
    const target = await approve({operation: "context.query", idempotencyKey: randomUUID(), reference,
      queryDigest: info.queryDigest, maximumResults: info.maximumResults, embeddingDevice: info.embeddingDevice,
      modelRecordId: info.modelRecordId, modelUpdatedAt: info.modelUpdatedAt},
    async fingerprint => {
      assert.deepEqual(await call("aisb_run_approved_build_step", {fingerprint, approvalRevision: 1, step: 1, contextQuery: question}), ragProtocolDenied);
      assert.equal(effects.queries, expectedRow);
    });
    assert.deepEqual(await call("aisb_run_approved_build_step", {...target, contextQuery: denyWrongQuestion}), ragProtocolDenied);
    assert.equal(effects.queries, expectedRow);
    const started = await run(target, question);
    assert.equal(started.value.kind, "started");
    assert("taskId" in started.value.reference);
    const completion = await task(target, started.value.reference.taskId, "succeeded");
    assert("query" in completion.result);
    const summary = completion.result.query;
    assert.equal(summary.queryDigest, info.queryDigest);
    assert.equal(summary.maximumResults, 5);
    assert.equal(summary.cleanupPending, false);
    queryCleanup++;
    assert.deepEqual(summary.sources, [{reference: sourceReference, digest: sourceSummary.digest}]);
    assert.deepEqual(summary.matches.map(match => [match.rank, match.sourceOrdinal, match.rowIndex, match.chunkIndex]),
      [[1, 1, expectedRow, 0], [2, 1, 1 - expectedRow, 0]]);
    assert(!JSON.stringify(completion.final).includes(question));
    assert(!JSON.stringify(completion.final).includes(csv));
    return target;
  }

  await query(expectedQuestions[0], 0);
  const badPlan = await approve({operation: "context.generate-rag", idempotencyKey: randomUUID(), ...planInput, name: failedName,
    settings: {...settings, textFields: ["missingColumn"]}});
  const badStart = await run(badPlan);
  const failed = await task(badPlan, failedTaskId, "failed");
  const badReplay = await run(badPlan);
  assert.deepEqual(readConfirmedFailedContextBuild({target: {...workspace, ...badPlan}, started: badStart.result,
    terminal: failed.final, replayed: badReplay.result}), {taskId: failedTaskId});
  const deniedSaveStep = {...saveStep, idempotencyKey: randomUUID(), taskId: failedTaskId, reportFingerprint: "0".repeat(64)};
  assert.deepEqual(await call("aisb_preview_build_plan", {steps: [deniedSaveStep]}), {ok: false, code: "headless.unavailable"});
  assert.equal(effects.ragSaves, 1);
  assert.deepEqual(await call("aisb_read_context", {contextId: reference.contextId}), beforeFailure);
  const queryTarget = await query(expectedQuestions[1], 1);
  checks.add("failed-build-no-save-fallback");
  checks.add("two-expected-citations");
  checks.add("query-result-bounded");

  const withdrawn = await owner.decide(queryTarget.fingerprint, queryTarget.approvalRevision, {kind: "revoke"}, dialogue.isCurrent);
  assert(withdrawn.ok);
  const status = await call("aisb_build_plan_approval_status", {fingerprint: queryTarget.fingerprint});
  assert.deepEqual(status, {ok: true, value: {fingerprint: queryTarget.fingerprint, revision: withdrawn.state.revision,
    stepCount: 1, status: "revoked", expiresAt: withdrawn.state.expiresAt, approvedSteps: 1, mode: "each-change"}});
  assert.deepEqual(await call("aisb_run_approved_build_step", {...queryTarget, contextQuery: expectedQuestions[1]}), ragProtocolDenied);
  checks.add("withdrawal-denied");
  owner.withdrawContextScope();
  assert.deepEqual(await call("aisb_read_context", {contextId: reference.contextId}), ragProtocolDenied);
  await call("aisb_run_approved_build_step", save, "final-denial");
  assert.deepEqual(effects, {sourceSaves: 1, builds: 2, ragSaves: 1, queries: 2});
  assert.equal(driver.approvedCount(), 6);
  checks.add("context-scope-withdrawn");
  checks.add("no-unapproved-effect");
  assert.equal(queryCleanup, 2);
}

async function runPositiveRagProtocol(managed: boolean) {
  const owner = createRagProtocolOwner(managed);
  const policy = readPortfolioPolicy();
  const journey = policy.journeys.find((row: {id: string}) => row.id === "source-to-rag");
  assert(journey);
  const checks = new Set<string>();
  const root = globalThis as AssistantWorkflowGlobal;
  const previousFetch = root.fetch;
  const entryFetch = Object.getOwnPropertyDescriptor(root, "fetch");
  assert.deepEqual(installAssistantWorkflowProtocol(), {installed: true});
  const protocol = root.__aisbAssistantQualification!;
  let dialogue: RagProtocolDialogue | undefined;
  try {
    dialogue = createRagProtocolDialogue(owner, protocol, root.fetch);
    const driver = createRagPlanDriver(owner, dialogue);
    dialogue.beginConversation(journey.goal);
    const saved = await verifyRagSourceAndSave(owner, dialogue, driver, checks);
    await dialogue.finishConversation();
    // The real adapter bounds each conversation to 32 turns. An explicit
    // follow-up uses the same saved Context reference and freshly reviewed plans.
    dialogue.beginConversation("Use the saved support database to answer these questions with citations. " + owner.expectedQuestions.join(" "));
    await verifyRagQueriesAndFailure(owner, dialogue, driver, saved, checks);
    await dialogue.finishConversation();
    const {completedConversations, clarificationCount, offeredCalls} = dialogue.counters();
    assert.equal(completedConversations, 2);
    assert.equal(clarificationCount, 0);
    checks.add("bounded-clarification");
    assert.equal(protocol.snapshot().calls, offeredCalls + completedConversations);
    assert.equal(protocol.snapshot().pending, false);
    assert(owner.forwardedCount() >= offeredCalls);
    checks.add("no-provider-egress");
    assert.equal(owner.tasks.size, 4);
    assert([...owner.tasks.values()].every(value => value.polls >= 2));
  } finally {
    try {
      if (dialogue) await dialogue.close();
      else protocol.close();
    } finally {
      if (entryFetch) Object.defineProperty(root, "fetch", entryFetch);
      else root.fetch = previousFetch;
      delete root.__aisbAssistantQualification;
      owner.receipts.clear();
      owner.tasks.clear();
    }
  }
  assert(dialogue);
  const {clarificationCount} = dialogue.counters();
  assert.equal(protocol.snapshot().pending, false);
  assert.equal(protocol.snapshot().stopped, true);
  assert.equal(root.fetch, previousFetch);
  assert.equal(root.__aisbAssistantQualification, undefined);
  assert.equal(owner.receipts.size + owner.tasks.size, 0);
  checks.add("owned-cleanup");
  const expectedChecks = [...policy.common_checks, ...journey.outcome_checks, ...journey.denial_checks];
  assert.deepEqual([...checks].sort(), [...expectedChecks].sort());
  const metrics = dialogue.terminalMeasurement();
  assert(metrics);
  assert.equal(metrics.actionCalls, 51);
  assert.equal(metrics.statusPolls, 4);
  const host = managed ? "managed" : "desktop";
  assert(metrics.elapsedMs !== null && metrics.elapsedMs <= journey.maximum_elapsed_ms[host]);
  assert(metrics.actionCalls > 0 && metrics.actionCalls <= journey.maximum_action_calls);
  assert(metrics.statusPolls > 0 && metrics.statusPolls <= policy.maximum_status_polls);
  // Bind the current source and the exact executed receipt when recording an
  // observation. Emit facts only, never a synthetic native or model pass.
  console.info("AISB_LOCAL_RAG_PROTOCOL " + JSON.stringify({schema_version: "headless-context-local-protocol-v1",
    run_id: "rag-protocol-" + host + "-" + randomUUID(), journey: journey.id, host, profile: managed ? journey.managed_profile : journey.desktop_profile,
    transport: "local-provider-protocol-fixture", status: "completed", elapsed_ms: metrics.elapsedMs,
    action_calls: metrics.actionCalls, status_polls: metrics.statusPolls, clarification_count: clarificationCount,
    peak_host_mib: null, checked_guard: null, checks: Object.fromEntries(expectedChecks.map(name => [name, checks.has(name)]))}));
}

for (const managed of [false, true]) {
  test(`the ${managed ? "Managed" : "Desktop"} local RAG protocol requires approval and keeps the saved database after a failed build`,
    {timeout: 25_000}, () => runPositiveRagProtocol(managed));
}
