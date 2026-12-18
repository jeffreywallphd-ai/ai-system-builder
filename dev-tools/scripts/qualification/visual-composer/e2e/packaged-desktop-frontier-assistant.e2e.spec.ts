import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {writeFileSync, mkdirSync, lstatSync, realpathSync} from "node:fs";
import path from "node:path";
import {expect, test} from "@playwright/test";
import {_electron as electron, type ElectronApplication} from "playwright";
import type {SystemBuilderRevision} from "../../../../../modules/contracts/system-builder";
import {isWorkspaceId} from "../../../../../modules/contracts/workspace";
import {readHeadlessPlanReviewAgentResult, readHeadlessPlanStepResult, isHeadlessHostIncarnationId,
  HEADLESS_CONTRACT_VERSION, HEADLESS_SYSTEM_TEST_PROFILE, readHeadlessSystemTestTaskRequest,
  readHeadlessSystemTestTaskResult} from "../../../../../modules/contracts/headless";
import {ASSISTANT_WORKFLOW_SYNTHETIC_KEY, ASSISTANT_WORKFLOW_COMPLETION,
  createAssistantShutdownDiagnosticReader, type AssistantWorkflowLoopbackGlobal} from "../assistant-workflow-protocol";
import {DESKTOP_ASSISTANT_WORKFLOW_TITLE, DESKTOP_ASSET_ASSISTANT_WORKFLOW_TITLE,
  requireDesktopAssistantFocusConsent, readAssistantWorkflowLoopbackInstaller,
  createDesktopAssistantQualificationTiming, DesktopAssistantDispatchBudgetError,
  startAssistantWorkflowServer} from "../desktop-assistant-workflow-profile";
import {prepareHeadlessDesktopProfile} from "./headless-desktop-fixture";
import {createFormWorkspace} from "./form-composer-authoring-journey";
import {switchFunctionalWorkspace} from "./functional-host-common";
import {FRONTIER_ASSISTANT_MESSAGES} from "../../../../../modules/contracts/frontier-assistant";
import type {HeadlessPlanStepTarget} from "../../../../../modules/contracts/headless";
import {assetObject, assetValue, assertAssetDenied, AssetWorkflowDiagnosticError, type AssetToolCall} from "../headless-asset-workflow-journey";
import {assistantAssetPortfolioGoal, checkAssistantAssetReleaseInventory, checkAssistantInventoryField, configureAssistantInventoryField,
  createAssistantAssetObservation, preparedSystemPlanStep,
  publishAssistantAssetRelease, readSystemLifecycle, savedSystemReference, SYSTEM_WORKFLOW_CAPABILITIES,
  verifyAssistantAssetRuntime} from "../headless-system-workflow-journey";
import {PORTFOLIO_FORM_NAME, readSelectedPortfolioAssets} from "../headless-system-portfolio";

test.use({trace: "off", screenshot: "off", video: "off"});

async function exerciseDesktopAssistantWorkflow(assetProviderPortfolio: boolean, extended: boolean) {
  const timing = createDesktopAssistantQualificationTiming(assetProviderPortfolio, extended ? "1" : undefined);
  test.setTimeout(timing.testTimeoutMs);
  let app: ElectronApplication | undefined;
  let launcher: ReturnType<ElectronApplication["process"]> | undefined, cleanupStarted = false;
  let providerFixture: Awaited<ReturnType<typeof startAssistantWorkflowServer>> | undefined;
  let finishOriginalProviderRequest: (() => Promise<void>) | undefined, stoppedProvider = false;
  let captureUiFailure: (() => Promise<void>) | undefined;
  let closeProfile: (() => Promise<{originalAppClosed: boolean; originalNativeExitConfirmed: boolean;
    nativeObserverClosed: boolean; freshProfileRemoved: boolean}>) | undefined;
  let stage = "focus-preflight", passed = false, cleanupFailed = false;
  let assetDurationWithinTarget = true;
  const assetDurationExceeded = new Error("The original Asset portfolio exceeded its duration target.");
  let failureCode: string | undefined, failureLocation: string | undefined;
  const observations: Record<string, number> = {};
  if (timing.dispatchBudgetMs !== undefined) observations.asset_assistant_dispatch_budget_ms = timing.dispatchBudgetMs;
  const processSignals = new Set<string>();
  const evidence: Record<string, boolean> = {};
  const report = (value: string) => {
    assert.match(value, /^[a-z0-9.-]{1,80}$/); stage = value;
    writeFileSync(test.info().outputPath("desktop-assistant-checkpoint.json"), JSON.stringify({stage,
      process_signals: [...processSignals].sort()}) + "\n");
  };
  try {
    requireDesktopAssistantFocusConsent(process.env);
    report("profile");
    const profile = prepareHeadlessDesktopProfile("model-reveal"); assert.ok(profile.modelProfile);
    report("launch");
    app = await electron.launch({executablePath: profile.executablePath, env: profile.env,
      args: [`--user-data-dir=${profile.dataRoot}`, "--disable-gpu"], timeout: 60_000});
    const originalProcess = app.process();
    launcher = originalProcess;
    if (originalProcess.pid) observations.original_launcher_pid = originalProcess.pid;
    originalProcess.once("exit", (code, signal) => {
      observations.original_launcher_exit = code ?? -1;
      observations.launcher_exit_phase = cleanupStarted ? 2 : 1;
      if (signal) processSignals.add("launcher-signal");
    });
    const stdoutShutdown = createAssistantShutdownDiagnosticReader(), stderrShutdown = createAssistantShutdownDiagnosticReader();
    const classifyOutput = (chunk: Buffer, shutdown: ReturnType<typeof createAssistantShutdownDiagnosticReader>) => {
      // Classify bounded output in memory; persist no raw lines or child text.
      const sample = chunk.subarray(0, 16 * 1024).toString("utf8");
      shutdown.accept(chunk.byteLength <= 16 * 1024 ? sample : undefined);
      for (const signal of shutdown.snapshot()) processSignals.add(signal);
      for (const [pattern, code] of [[/FATAL ERROR|heap out of memory|Allocation failed/i, "heap-failure"],
        [/ReferenceError/, "reference-error"], [/TypeError/, "type-error"], [/__name/, "unbound-name-helper"],
        [/Waiting for the debugger to disconnect\.\.\./, "debugger-disconnect-wait"],
        [/Background shutdown remains pending/, "original-shutdown-pending"], [/unhandledRejection|UnhandledPromiseRejection/, "unhandled-rejection"]] as const)
        if (pattern.test(sample)) processSignals.add(code);
      for (const event of ["http-entered", "aborted", "terminal"] as const) {
        const count = sample.split("AISB_ASSISTANT_PROTOCOL." + event).length - 1;
        observations["protocol_" + event] = Math.min(128, (observations["protocol_" + event] ?? 0) + count);
      }
      // Preserve fixed signal classifications if the original shutdown never
      // returns. No raw process text or settlement credit enters this record.
      if (cleanupStarted) try {report(stage);} catch { /* Advisory only. */ }
    };
    originalProcess.stdout?.on("data", (chunk: Buffer) => classifyOutput(chunk, stdoutShutdown));
    originalProcess.stderr?.on("data", (chunk: Buffer) => classifyOutput(chunk, stderrShutdown));
    const originalApp = app;
    app.on("close", () => {observations.app_close_phase = cleanupStarted ? 2 : 1;});
    app.context().on("close", () => {observations.browser_context_close_phase = cleanupStarted ? 2 : 1;});
    const page = await app.firstWindow({timeout: 60_000}); page.setDefaultTimeout(10_000);
    page.on("close", () => {observations.window_close_phase = cleanupStarted ? 2 : 1;});
    page.on("crash", () => {processSignals.add("renderer-crash");});
    await expect(page.getByRole("heading", {name: "Create a Workspace", exact: true})).toBeVisible({timeout: 60_000});
    // Wait for the original app to finish startup before its first inspector
    // identity read. Keep the same original process and native cleanup proof.
    closeProfile = await profile.modelProfile.bindOriginalApp(app);
    report("workspace");
    const workspaceId = await createFormWorkspace(page, "Synthetic assistant workflow");
    assert.ok(isWorkspaceId(workspaceId));
    await page.getByRole("button", {name: "Home", exact: true}).click();
    const otherWorkspaceId = await createFormWorkspace(page, "Separate assistant workspace");
    assert.ok(isWorkspaceId(otherWorkspaceId));
    await switchFunctionalWorkspace(page, workspaceId);
    let selectedWorkspaceId: string = workspaceId;
    const selectWorkspace = async (value: string) => {await switchFunctionalWorkspace(page, value); selectedWorkspaceId = value;};
    const focus = async () => {
      // Use normal UI automation while native HTTP is in flight. The original
      // decision IPC still checks the actual focused, visible trusted window.
      // Never replace that authorization with a test-side focus assertion.
      await page.bringToFront();
    };
    providerFixture = await startAssistantWorkflowServer(); const fixtureProtocol = providerFixture.protocol;
    await originalApp.evaluate(readAssistantWorkflowLoopbackInstaller(), providerFixture.selection);
    const globals = await originalApp.evaluate(() => ({headers: typeof Headers === "function", response: typeof Response === "function",
      textEncoder: typeof TextEncoder === "function", abortSignal: typeof AbortSignal === "function"}));
    for (const [key, available] of Object.entries(globals)) observations["main_" + key] = available ? 1 : 0;
    const state = async () => fixtureProtocol.snapshot();
    const drawer = page.getByRole("complementary", {name: "AI assistant", exact: true});
    captureUiFailure = async () => {
      const status = await drawer.locator('.ui-assistant-drawer__connection > p[role="status"]').textContent();
      observations.failure_connection_ready = status?.includes("Ready for your message.") ? 1 : 0;
      observations.failure_connection_working = status?.includes("The assistant is working") ? 1 : 0;
      observations.failure_connection_unconfirmed = status?.includes("not confirmed") ? 1 : 0;
      observations.failure_connection_stopped = status?.includes("Chat stopped.") ? 1 : 0;
      observations.failure_limit_visible = await page.getByText(FRONTIER_ASSISTANT_MESSAGES["assistant.limit"], {exact: true}).first().isVisible() ? 1 : 0;
      const tasks = drawer.getByRole("region", {name: "Tasks from this chat", exact: true});
      observations.failure_build_cards = await tasks.getByRole("article", {name: "System build 1", exact: true}).count();
      observations.failure_original_tasks_settled = await tasks.getByText("The app confirmed that the original background work has finished.", {exact: true}).count();
    };
    const openDrawer = async () => {
      if (!await drawer.isVisible()) await page.getByRole("button", {name: "Open AI assistant", exact: true}).click();
      await expect(drawer).toBeVisible();
    };
    report("missing-key-draft");
    await openDrawer();
    const draft = "Build a secured service-request form with typed fields, record views, role rules and an audit trail.";
    await drawer.getByLabel("Message", {exact: true}).fill(draft);
    await drawer.getByRole("button", {name: "Set up API keys in Settings", exact: true}).click();
    await expect(page.getByRole("heading", {name: "Settings", exact: true})).toBeVisible();
    await expect(page.locator("#assistant-settings").getByRole("heading", {name: "AI assistant", exact: true})).toBeVisible();
    assert.equal((await state()).calls, 0);
    report("synthetic-key-settings");
    const assistantSettings = page.locator("#assistant-settings");
    const keyField = assistantSettings.locator(".settings-panel__field").filter({has: page.getByRole("heading", {name: "OpenAI API key", exact: true})});
    observations.key_fields = await keyField.count();
    observations.key_inputs = await keyField.getByLabel("OpenAI API key", {exact: true}).count();
    report("synthetic-key-input");
    await keyField.getByLabel("OpenAI API key", {exact: true}).fill(ASSISTANT_WORKFLOW_SYNTHETIC_KEY);
    report("synthetic-key-save");
    await keyField.getByRole("button", {name: "Save secret", exact: true}).click();
    await expect(keyField.getByLabel("OpenAI API key", {exact: true})).toHaveValue("");
    report("assistant-provider-selection");
    await assistantSettings.getByLabel("API provider", {exact: true}).selectOption("openai");
    report("assistant-model-selection");
    await assistantSettings.getByLabel("Model ID", {exact: true}).fill("synthetic/assistant-workflow");
    report("assistant-default-save");
    await assistantSettings.getByRole("button", {name: "Save assistant default", exact: true}).click();
    report("configured-draft-return");
    await openDrawer(); await expect(drawer.getByLabel("Message", {exact: true})).toHaveValue(draft);
    const connect = drawer.getByRole("button", {name: "Connect assistant", exact: true});
    if (await connect.isVisible()) await connect.click();
    await expect(drawer.getByRole("button", {name: "Send message", exact: true})).toBeEnabled({timeout: 20_000});
    evidence.missing_key_settings_kept_draft_without_provider_io = true;
    evidence.synthetic_key_saved_by_original_protected_settings = true;

    let sharingMode: "whole-plan" | "each-change" = "whole-plan";
    const share = async () => {
      const dialog = page.getByRole("dialog", {name: "Review what the assistant can send", exact: true});
      const review = drawer.getByRole("button", {name: "Review sharing permission", exact: true});
      if (!await dialog.isVisible()) {
        if (!await review.isVisible() || !await review.isEnabled()) return;
        await review.click();
      }
      await expect(dialog.getByRole("heading", {name: "Review what the assistant can send", exact: true})).toBeVisible();
      await expect(dialog.getByRole("region", {name: "Available app tools", exact: true})).toBeVisible();
      await focus();
      await dialog.getByRole("button", {name: sharingMode === "whole-plan" ? "Approve within these limits" : "Approve this message only", exact: true})
        .click(timing.beforeDispatch());
      await expect(dialog).toBeHidden();
    };
    const boundary = async (after = 0) => {
      const until = performance.now() + 20_000;
      while (performance.now() < until) {
        const current = await state();
        if (current.revision > after && current.pending) return current;
        await share(); await page.waitForTimeout(200);
      }
      throw new Error("The original provider loop did not reach its controlled boundary.");
    };
    let turnStarted = performance.now();
    const startTurn = async (text: string, mode: typeof sharingMode) => {
      sharingMode = mode; await openDrawer();
      await drawer.getByLabel("Message", {exact: true}).fill(text);
      await expect(drawer.getByRole("button", {name: "Send message", exact: true})).toBeEnabled();
      const before = await state();
      turnStarted = performance.now();
      await drawer.getByRole("button", {name: "Send message", exact: true}).click(timing.beforeDispatch());
      await boundary(before.revision);
    };
    const actualToolReply = (raw: unknown): Awaited<ReturnType<AssetToolCall>> => {
      const result = assetObject(raw);
      assert.equal(typeof result.ok, "boolean", "The actual broker returned no bounded result.");
      observations.last_tool_reply_received = 1;
      observations.last_tool_ok = result.ok === true ? 1 : 0;
      return result as unknown as Awaited<ReturnType<AssetToolCall>>;
    };
    let assetObservation: ReturnType<typeof createAssistantAssetObservation> | undefined;
    const originalCall: AssetToolCall = async (name, input = {}) => {
      report("tool-" + name.replace(/^aisb_/, "").replaceAll("_", "-"));
      observations.tool_requests = (observations.tool_requests ?? 0) + 1;
      observations.last_tool_turn_elapsed_ms = Math.round(performance.now() - turnStarted);
      observations.last_tool_reply_received = 0;
      delete observations.last_tool_ok;
      const before = await state(); assert.equal(before.pending, true);
      timing.beforeDispatch();
      fixtureProtocol.tool(name, JSON.stringify(input));
      const next = await boundary(before.revision);
      return actualToolReply(next.result);
    };
    let call = originalCall;
    const completedMessages = new Map<string, number>();
    const freshChat = async () => {
      // Product call/output/tool budgets belong to one prepared chat source.
      // Retire it through the actual controls; a new model source does not
      // replace the document's original native plan or task authority.
      assert.equal((await state()).pending, false);
      const stop = drawer.getByRole("button", {name: "Stop this chat", exact: true});
      if (await stop.isVisible()) await stop.click();
      const next = drawer.getByRole("button", {name: "Start a new chat", exact: true});
      await expect(next).toBeEnabled({timeout: 20_000});
      await next.click();
      await expect(drawer.locator('.ui-assistant-drawer__connection > p[role="status"]'))
        .toContainText("Ready for your message.", {timeout: 20_000});
      await expect(drawer.getByRole("log", {name: "Chat messages", exact: true})
        .getByText(ASSISTANT_WORKFLOW_COMPLETION, {exact: true})).toHaveCount(0);
      completedMessages.set(selectedWorkspaceId, 0);
      observations.fresh_chats = (observations.fresh_chats ?? 0) + 1;
    };
    const settledOriginalFamilies = new Set<"System build" | "System test">();
    const settleOriginalTask = async (family: "System build" | "System test") => {
      const owned = drawer.getByRole("region", {name: "Tasks from this chat", exact: true});
      const task = owned.getByRole("article", {name: family + " 1", exact: true});
      await expect(task).toBeVisible();
      const confirmed = task.getByText("The app confirmed that the original background work has finished.", {exact: true});
      const deadline = performance.now() + 20_000;
      while (!await confirmed.isVisible() && performance.now() < deadline) {
        const read = task.getByRole("button", {name: "Check " + family + " 1 status", exact: true});
        await expect(read).toBeEnabled(); assetObservation?.poll(); await read.click();
        await page.waitForTimeout(200);
      }
      await expect(confirmed).toBeVisible();
      settledOriginalFamilies.add(family);
    };
    const callOriginalNativeStep = async (target: HeadlessPlanStepTarget, family: "System build" | "System test", mode: typeof sharingMode) => {
      const task = drawer.getByRole("region", {name: "Tasks from this chat", exact: true})
        .getByRole("article", {name: family + " 1", exact: true});
      await expect(task).toHaveCount(0);
      report("tool-run-approved-build-step");
      assetObservation?.action();
      observations.tool_requests = (observations.tool_requests ?? 0) + 1;
      observations.last_tool_turn_elapsed_ms = Math.round(performance.now() - turnStarted);
      observations.last_tool_reply_received = 0;
      delete observations.last_tool_ok;
      const before = await state(); assert.equal(before.pending, true);
      timing.beforeDispatch();
      fixtureProtocol.tool("aisb_run_approved_build_step", JSON.stringify(target));
      const deadline = performance.now() + 20_000;
      while (performance.now() < deadline) {
        const next = await state();
        if (next.revision > before.revision && next.pending) return actualToolReply(next.result);
        const status = await drawer.locator('.ui-assistant-drawer__connection > p[role="status"]').textContent();
        if (status?.includes("not confirmed") && await task.count() === 1) {
          // Only the original typed started ACK can create this new task card.
          // A closed provider request is not physical completion. Read the
          // original task control before retiring this exact chat source.
          await settleOriginalTask(family);
          assert.equal((await state()).pending, false);
          fixtureProtocol.retireClosedToolTurn();
          await freshChat();
          await startTurn("Read the same accepted " + family.toLowerCase() + " result. Keep its exact existing approval and step; do not start another task.", mode);
          const approved = readHeadlessPlanReviewAgentResult(await call("aisb_build_plan_approval_status", {
            hostIncarnationId: target.hostIncarnationId, workspaceId: target.workspaceId, fingerprint: target.fingerprint}), target.fingerprint, 1);
          assert.ok(approved.ok && approved.value.status === "approved" && approved.value.revision === target.approvalRevision);
          const reply = await call("aisb_run_approved_build_step", {...target});
          const replayed = readHeadlessPlanStepResult(reply, target, SYSTEM_WORKFLOW_CAPABILITIES);
          assert.ok(replayed.ok && replayed.value.kind === "replayed", "The original accepted step must replay; no new start is allowed.");
          evidence[family === "System build" ? "original_build_settled_before_exact_stored_replay" : "original_test_settled_before_exact_stored_replay"] = true;
          return reply;
        }
        await share(); await page.waitForTimeout(200);
      }
      throw new Error("The original task had neither a provider result nor a confirmed owned ACK handoff.");
    };
    const endTurn = async () => {
      fixtureProtocol.text();
      await expect(drawer.locator('.ui-assistant-drawer__connection > p[role="status"]'))
        .toContainText("Ready for your message.", {timeout: 20_000});
      const expected = (completedMessages.get(selectedWorkspaceId) ?? 0) + 1;
      await expect(drawer.getByRole("log", {name: "Chat messages", exact: true})
        .getByText(ASSISTANT_WORKFLOW_COMPLETION, {exact: true})).toHaveCount(expected);
      completedMessages.set(selectedWorkspaceId, expected);
    };
    finishOriginalProviderRequest = async () => {
      if (stoppedProvider || !fixtureProtocol.snapshot().pending) return;
      // Answer only the existing held synthetic request, with no app action.
      // Original UI/native owners still must establish their own completion.
      fixtureProtocol.text();
      await expect(drawer.locator('.ui-assistant-drawer__connection > p[role="status"]'))
        .toContainText("Ready for your message.", {timeout: 20_000});
    };
    const approve = async (fingerprint: string, channel: "popup" | "chat", mode: typeof sharingMode) => {
      report("plan-" + channel + "-open");
      const controls = drawer.getByRole("region", {name: "App permissions", exact: true});
      await controls.getByRole("button", {name: channel === "popup" ? "Review plan requests" : "Open plan approval chat", exact: true}).click();
      const surface = channel === "popup" ? page.getByRole("dialog", {name: "Review plan requests", exact: true})
        : drawer.getByRole("region", {name: "Plan approval chat", exact: true});
      report("plan-" + channel + "-select");
      await surface.getByRole("button", {name: new RegExp("^Review request " + fingerprint.slice(0, 8) + " from Client ")}).click();
      await expect(surface.getByRole("list", {name: "Permissions and limits", exact: true})).toBeVisible();
      await expect(surface.getByRole("list", {name: "Requested changes", exact: true})).toBeVisible();
      await surface.getByRole("radio", {name: mode === "whole-plan" ? "Approve all listed changes" : "Approve each change separately", exact: true}).check();
      report("plan-" + channel + "-focus");
      await focus();
      report("plan-" + channel + "-approve");
      await surface.getByRole("button", {name: mode === "whole-plan" ? "Approve all changes" : "Approve change 1", exact: true})
        .click(timing.beforeDispatch());
      await expect(surface.getByRole("button", {name: "Withdraw approval", exact: true})).toBeEnabled();
      await surface.getByRole("button", {name: channel === "popup" ? "Close plan review" : "Close plan approval chat", exact: true}).click();
    };
    report("written-form-request");
    await startTurn(draft, "whole-plan");
    report("competing-workspace-request");
    const heldOriginal = await state(); assert.equal(heldOriginal.calls, 1); assert.equal(heldOriginal.pending, true);
    await drawer.getByRole("button", {name: "Close assistant drawer", exact: true}).click();
    await selectWorkspace(otherWorkspaceId); await openDrawer();
    const competingText = "Describe this separate workspace without changing anything.";
    await drawer.getByLabel("Message", {exact: true}).fill(competingText);
    const otherConnect = drawer.getByRole("button", {name: "Connect assistant", exact: true});
    if (await otherConnect.isVisible()) await otherConnect.click();
    const competingSend = drawer.getByRole("button", {name: "Send message", exact: true});
    const busyMessage = page.getByText(FRONTIER_ASSISTANT_MESSAGES["assistant.busy"], {exact: true}).first();
    const competeDeadline = performance.now() + 20_000;
    while (!await competingSend.isEnabled() && !await busyMessage.isVisible() && performance.now() < competeDeadline)
      await page.waitForTimeout(200);
    if (await competingSend.isEnabled()) await competingSend.click(timing.beforeDispatch());
    // Opening/submitting is asynchronous. Wait for and decide the original
    // sharing request before expecting admission denial; do not resubmit.
    while (!await busyMessage.isVisible() && performance.now() < competeDeadline) {
      await share(); await page.waitForTimeout(200);
    }
    await expect(busyMessage).toBeVisible({timeout: 20_000});
    assert.equal((await state()).calls, heldOriginal.calls); assert.equal((await state()).pending, true);
    assert.equal(observations["protocol_http-entered"], 1, "A competing app owner must refuse before provider IO.");
    await drawer.getByRole("button", {name: "Close assistant drawer", exact: true}).click();
    await selectWorkspace(workspaceId); await openDrawer();
    await expect(drawer).toContainText("Synthetic assistant workflow");
    assert.equal((await state()).calls, heldOriginal.calls); assert.equal((await state()).pending, true);
    evidence.competing_app_owner_refused_before_provider_io = true;
    evidence.original_request_survived_drawer_and_workspace_changes = true;
    const described = assetValue(await call("aisb_host_describe"));
    const hostIncarnationId = described.hostIncarnationId; assert.ok(isHeadlessHostIncarnationId(hostIncarnationId));
    const scope = {hostIncarnationId, workspaceId};
    await endTurn();
    await freshChat();
    report("written-system-creation");
    if (assetProviderPortfolio) {
      assetObservation = createAssistantAssetObservation("desktop", undefined, timing.portfolioTiming);
      observations.asset_portfolio_target_ms = assetObservation.maximumElapsedMs;
      call = assetObservation.countCall(originalCall);
    }
    await startTurn(assetProviderPortfolio ? assistantAssetPortfolioGoal : draft, "whole-plan");
    const originalTargets: {fingerprint: string; approvalRevision: number; step: number}[] = [];
    let assetRelease: Awaited<ReturnType<typeof publishAssistantAssetRelease>> | undefined;
    let assetReleaseApprovalTarget: (typeof originalTargets)[number] | undefined;
    const readAssetReleaseInventory = async (targetWorkspaceId: string) => {
      assetObservation?.action();
      const result = await page.evaluate(workspaceId => {
        const api = (window as unknown as {desktopApi?: {
          listSystemReleases(input: {workspaceId: string}): Promise<{ok: boolean; value?: unknown}>;
        }}).desktopApi;
        return api?.listSystemReleases({workspaceId});
      }, targetWorkspaceId);
      assert.ok(result?.ok);
      return result.value;
    };
    const executePlan = async (step: Record<string, unknown>, channel: "popup" | "chat", mode: typeof sharingMode, checkDenied: boolean) => {
      const assetReleaseStep = assetProviderPortfolio && step.operation === "systems.approve-release";
      const assetConfigurationStep = assetProviderPortfolio && step.operation === "systems.apply-edits";
      const assetRuntimeStep = assetProviderPortfolio && step.operation === "systems.invoke-lifecycle";
      const steps = [step];
      const preview = assetValue(await call("aisb_preview_build_plan", {...scope, steps}));
      assert.match(String(preview.fingerprint), /^[a-f0-9]{64}$/); const fingerprint = String(preview.fingerprint);
      const submitted = readHeadlessPlanReviewAgentResult(await call("aisb_request_build_plan_approval", {...scope, steps, fingerprint}), fingerprint, 1);
      assert.ok(submitted.ok && submitted.value.status === "pending");
      if (checkDenied) assertAssetDenied(await call("aisb_run_approved_build_step", {...scope, fingerprint,
        approvalRevision: submitted.value.revision, step: 1}), ["headless.forbidden", "headless.operation-unconfirmed"]);
      if (assetReleaseStep) {
        const pending = readHeadlessPlanReviewAgentResult(await call("aisb_build_plan_approval_status", {...scope, fingerprint}), fingerprint, 1);
        assert.ok(pending.ok && pending.value.status === "pending" && pending.value.revision === submitted.value.revision);
        checkAssistantAssetReleaseInventory(await readAssetReleaseInventory(workspaceId));
        evidence.original_asset_release_pending_inventory_empty = true;
      }
      await approve(fingerprint, channel, mode);
      if (assetConfigurationStep) {
        // Reuse the saved approval in a fresh bounded conversation. The edit
        // is dispatched once, after the previous conversation has retired.
        report("asset-configuration-execution-chat");
        await endTurn();
        await freshChat();
        await startTurn("Apply the exact approved inventory label edit. Check its saved approval and keep the other settings.", mode);
      }
      if (assetReleaseStep) {
        await endTurn();
        await freshChat();
        await startTurn("Run the exact approved form release. Check its saved approval before publishing.", mode);
      }
      if (assetRuntimeStep) {
        report("asset-runtime-execution-chat");
        await endTurn();
        await freshChat();
        await startTurn("Run the exact approved release action. Check the saved approval and keep its scope.", mode);
      }
      const approved = readHeadlessPlanReviewAgentResult(await call("aisb_build_plan_approval_status", {...scope, fingerprint}), fingerprint, 1);
      assert.ok(approved.ok && approved.value.status === "approved");
      if (assetConfigurationStep || assetRuntimeStep) {
        assert.equal(approved.value.mode, mode);
        assert.equal(approved.value.approvedSteps, 1);
        assert.ok(approved.value.revision > submitted.value.revision);
        if (assetConfigurationStep) evidence.original_asset_configuration_rechecked_in_fresh_chat = true;
        if (assetRuntimeStep) evidence.original_asset_runtime_approval_rechecked_in_fresh_chat = true;
      }
      const target = {...scope, fingerprint, approvalRevision: approved.value.revision, step: 1};
      originalTargets.push(target);
      const family = step.operation === "systems.request-build" ? "System build" : step.operation === "systems.test-build" ? "System test" : undefined;
      const actual = family ? await callOriginalNativeStep(target, family, mode) : await call("aisb_run_approved_build_step", target);
      const saved = readHeadlessPlanStepResult(actual, target, SYSTEM_WORKFLOW_CAPABILITIES);
      if (!saved.ok) throw new AssetWorkflowDiagnosticError(saved.code);
      return saved.value;
    };
    report("original-form-plan-popup");
    const created = await executePlan({operation: "systems.create", templateId: "reference.secured-data-entry@1.0.0",
      name: assetProviderPortfolio ? PORTFOLIO_FORM_NAME : "Synthetic assistant service requests", idempotencyKey: randomUUID()}, "popup", "whole-plan", true);
    assert.ok("reference" in created);
    let saved = savedSystemReference(created.reference);
    // Finish within the unchanged tool-step and provider-call ceilings.
    await endTurn();
    const readSavedRevision = async (target: typeof saved) => {
      assetObservation?.action();
      const revision = await page.evaluate(async input => {
        const api = (window as unknown as {desktopApi?: {readSystemBuilderRevision(input: object): Promise<{ok: boolean; value?: SystemBuilderRevision}>}}).desktopApi;
        if (!api) throw new Error("Original saved revision API is unavailable.");
        return api.readSystemBuilderRevision(input);
      }, {workspaceId, systemId: target.systemId, revisionId: target.revisionId});
      assert.ok(revision.ok && revision.value);
      assert.equal(revision.value.revisionId, target.revisionId);
      return revision.value;
    };
    const revision = await readSavedRevision(saved);
    assert.equal(revision.targetWorkspaceId, workspaceId); assert.equal(revision.systemId, saved.systemId);
    assert.ok(revision.instances.length >= 6 && revision.bindings.length >= 3);
    assert.ok(new Set(revision.instances.map(value => value.definitionRef.id)).size >= 5);
    for (const prefix of ["builtin.form.", "builtin.data.", "builtin.security.", "builtin.workflow."])
      assert.ok(revision.instances.some(value => value.definitionRef.id.startsWith(prefix)));
    evidence.original_multi_component_form_saved_after_exact_popup_approval = true;
    evidence.preapproval_write_refused = true;

    if (assetProviderPortfolio) {
      report("written-asset-selection");
      await freshChat();
      await startTurn("Use the saved form's text field and data entity. Check their exact catalog versions before building.", "whole-plan");
      const selectedAssets = ["builtin.form.text-field", "builtin.data.entity"].map(id => revision.instances.find(instance => instance.definitionRef.id === id));
      assert.ok(selectedAssets[0] && selectedAssets[1]);
      const selected = await readSelectedPortfolioAssets(call, scope, [selectedAssets[0], selectedAssets[1]]);
      const unchanged = assetValue(await call("aisb_read_system", {...scope, systemId: saved.systemId}));
      assert.equal(unchanged.currentRevisionId, saved.revisionId);
      assert.equal(unchanged.name, PORTFOLIO_FORM_NAME);
      assert.equal(unchanged.revision, saved.recordRevision);
      assert.deepEqual(await readSavedRevision(saved), revision);
      evidence.original_unavailable_asset_has_no_saved_effect = true;
      await endTurn();
      await freshChat();
      await startTurn("Set the saved form's label to Inventory item and quantity. Reuse its selected Assets.", "each-change");
      saved = await configureAssistantInventoryField({call, scope, form: saved, fieldId: String(selectedAssets[0].instanceId),
        approveAndRun: step => executePlan(step, "popup", "each-change", false),
      });
      await endTurn();
      report("verify-saved-asset-configuration");
      checkAssistantInventoryField(revision, await readSavedRevision(saved), selected);
      evidence.original_exact_saved_asset_versions_read = true;
    }

    report("written-build-request");
    await freshChat();
    await startTurn("Build the saved service-request System. Keep its fields, record behavior, security rules and audit trail.", "each-change");
    const prepared = assetValue(await call("aisb_read_system", {...scope, buildRequest: {systemId: saved.systemId,
      baseRecordRevision: saved.recordRevision, baseRevisionId: saved.revisionId, idempotencyKey: randomUUID()}}));
    const built = await executePlan(preparedSystemPlanStep(prepared, scope), "chat", "each-change", false);
    assert.ok("reference" in built); const buildId = String(assetObject(built.reference).buildId);
    const build = await readSystemLifecycle(call, scope, {kind: "build", buildId: buildId as never});
    assert.ok(build.kind === "build" && build.buildStatus === "succeeded");
    assert.equal(build.systemId, saved.systemId); assert.equal(build.revisionId, saved.revisionId);
    assert.ok(build.manifestDigest && build.lockDigest && build.outputCount > 0);
    await endTurn();
    if (!settledOriginalFamilies.has("System build")) await settleOriginalTask("System build");
    evidence.original_build_completed_with_chat_and_per_change_approvals = true;

    report("written-reference-test-request");
    await freshChat();
    await startTurn("Test the saved service-request build with the app's fixed reference-data checks. Keep the report and remove temporary test records.", "whole-plan");
    const tested = await executePlan({operation: "systems.test-build", systemId: saved.systemId, revisionId: saved.revisionId,
      buildId, lockDigest: build.lockDigest, manifestDigest: build.manifestDigest, entityType: "service-request",
      idempotencyKey: randomUUID(), profileId: HEADLESS_SYSTEM_TEST_PROFILE.id}, "popup", "whole-plan", false);
    assert.ok("reference" in tested);
    const testReference = assetObject(tested.reference); assert.ok(isHeadlessHostIncarnationId(testReference.taskId));
    const selection = {kind: "task" as const, taskId: testReference.taskId};
    const expected = readHeadlessSystemTestTaskRequest({version: HEADLESS_CONTRACT_VERSION, operation: "systems.test-task",
      input: {...scope, selection}}, hostIncarnationId); assert.ok(expected.ok);
    const observed = readHeadlessSystemTestTaskResult(await call("aisb_read_system", {...scope, systemTest: selection}), expected.request);
    assert.ok(observed.ok); assert.equal(observed.value.state, "succeeded"); assert.equal(observed.value.cleanup, "confirmed");
    assert.equal(observed.value.report?.counts.passed, 8); assert.equal(observed.value.report?.counts.failed, 0);
    assert.ok(observed.value.evidence); await endTurn();
    if (!settledOriginalFamilies.has("System test")) await settleOriginalTask("System test");
    evidence.original_reference_test_report_and_temporary_data_cleanup = true;

    if (assetProviderPortfolio) {
      report("written-asset-publication-request");
      await freshChat();
      await startTurn("Check whether this form can be prepared for a different test workspace. Do not publish anything.", "whole-plan");
      assetRelease = await publishAssistantAssetRelease({call, scope, foreignWorkspaceId: otherWorkspaceId,
        build: {systemId: saved.systemId, revisionId: saved.revisionId, buildId, buildRevision: build.buildRevision,
          lockDigest: build.lockDigest, manifestDigest: build.manifestDigest},
        test: {taskId: testReference.taskId, evidenceDigest: observed.value.evidence.digest},
        async startPublicationTurn() {
          checkAssistantAssetReleaseInventory(await readAssetReleaseInventory(otherWorkspaceId));
          evidence.original_asset_release_foreign_inventory_empty = true;
          await endTurn();
          await freshChat();
          await startTurn("Publish this tested form in the current test workspace using the selected Assets. Ask for my approval before publishing.", "whole-plan");
        },
        approveAndRun: step => executePlan(step, "popup", "whole-plan", true),
      });
      await endTurn();
      assetReleaseApprovalTarget = originalTargets.at(-1);
      assert.ok(assetReleaseApprovalTarget);
      evidence.original_tested_asset_release_saved_after_separate_approval = true;
      report("written-asset-runtime-request");
      await verifyAssistantAssetRuntime({call, scope, releaseId: assetRelease.releaseId, endTurn,
        async startTurn(action) {
          await freshChat();
          await startTurn(`Use the app's original controls to ${action} the exact approved form release. Ask for approval first.`, "each-change");
        },
        approveAndRun: step => executePlan(step, "popup", "each-change", false),
      });
      evidence.original_asset_release_lifecycle_completed = true;
    }

    report("withdraw-original-plan");
    const withdrawnTarget = assetReleaseApprovalTarget ?? originalTargets[0]; assert.ok(withdrawnTarget);
    await drawer.getByRole("region", {name: "App permissions", exact: true}).getByRole("button", {name: "Review plan requests", exact: true}).click();
    const review = page.getByRole("dialog", {name: "Review plan requests", exact: true});
    await review.getByRole("button", {name: new RegExp("^Review request " + withdrawnTarget.fingerprint.slice(0, 8) + " from Client ")}).click();
    await focus(); await review.getByRole("button", {name: "Withdraw approval", exact: true}).click();
    await review.getByRole("button", {name: "Close plan review", exact: true}).click();
    await freshChat();
    await startTurn(assetRelease ? "Verify that the form release's withdrawn approval prevents another publication." :
      "Check the earlier create request after its approval was withdrawn. Do not request replacement permission.", "whole-plan");
    assertAssetDenied(await call("aisb_run_approved_build_step", {...scope, ...withdrawnTarget}),
      ["headless.forbidden", "headless.operation-unconfirmed"]);
    if (assetRelease) {
      const approval = readHeadlessPlanReviewAgentResult(await call("aisb_build_plan_approval_status", {
        ...scope, fingerprint: withdrawnTarget.fingerprint,
      }), withdrawnTarget.fingerprint, 1);
      assert.ok(approval.ok && approval.value.status === "revoked" && approval.value.revision > withdrawnTarget.approvalRevision);
    }
    await endTurn();
    if (assetRelease) {
      assert.ok(assetRelease.lockDigest && assetRelease.releaseDigest);
      checkAssistantAssetReleaseInventory(await readAssetReleaseInventory(workspaceId), {
        workspaceId, releaseId: assetRelease.releaseId, systemId: assetRelease.systemId,
        revisionId: assetRelease.revisionId, sourceBuildId: assetRelease.sourceBuildId,
        lockDigest: assetRelease.lockDigest, releaseDigest: assetRelease.releaseDigest,
      });
      evidence.original_asset_release_withdrawn_inventory_unchanged = true;
    }
    evidence.withdrawn_original_plan_cannot_repeat_its_write = true;

    if (assetObservation) {
      assetDurationWithinTarget = assetObservation.finish(measured => {
        if (measured.elapsedMs !== null) observations.asset_portfolio_elapsed_ms = measured.elapsedMs;
        observations.asset_portfolio_action_calls = measured.actionCalls;
        observations.asset_portfolio_status_polls = measured.statusPolls;
        observations.asset_portfolio_clarifications = measured.clarificationCount;
      });
      call = originalCall;
      assetObservation = undefined;
    }

    report("other-workspace-after-original-completion");
    await drawer.getByRole("button", {name: "Close assistant drawer", exact: true}).click();
    await selectWorkspace(otherWorkspaceId); await openDrawer();
    // A known refused turn remains closed. Request a fresh chat explicitly;
    // the original backend must prove that its prior source can retire.
    await freshChat();
    const beforeFree = await state();
    await startTurn(competingText, "whole-plan");
    assert.equal((await state()).calls, beforeFree.calls + 1); await endTurn();
    evidence.other_original_app_owner_admitted_after_real_completion = true;
    await drawer.getByRole("button", {name: "Close assistant drawer", exact: true}).click();
    await selectWorkspace(workspaceId); await openDrawer();

    report("terminal-stop-and-key-withdrawal");
    const terminal = await state(); assert.equal(terminal.pending, false);
    stoppedProvider = true;
    await drawer.getByRole("button", {name: "Stop this chat", exact: true}).click();
    await drawer.getByRole("button", {name: "Set up API keys in Settings", exact: true}).click();
    await keyField.getByRole("button", {name: "Clear", exact: true}).click();
    await expect(keyField).toContainText("Not configured");
    await openDrawer();
    await expect(drawer.getByRole("button", {name: "Start a new chat", exact: true})).toBeEnabled();
    await drawer.getByRole("button", {name: "Start a new chat", exact: true}).click();
    await expect(drawer.getByRole("button", {name: "Set up API keys in Settings", exact: true})).toBeVisible();
    assert.equal((await state()).calls, terminal.calls);
    evidence.completed_original_turn_stopped_and_cleared_key_prevented_new_call = true;
    evidence.fixed_provider_only_no_models_downloads_or_real_transfers = true;
    if (!assetDurationWithinTarget) {
      report("asset-portfolio-timing");
      throw assetDurationExceeded;
    }
    passed = true;
  } catch (error) {
    try {await captureUiFailure?.();} catch {observations.failure_ui_observation_unavailable = 1;}
    observations.launcher_exit_at_failure = launcher?.exitCode ?? -1;
    failureCode = error === assetDurationExceeded ? "qualification.asset-portfolio-latency"
      : error instanceof DesktopAssistantDispatchBudgetError ? "qualification.asset-assistant-dispatch-budget"
      : error instanceof AssetWorkflowDiagnosticError ? error.code
      : error instanceof assert.AssertionError ? "qualification.assertion" : "qualification.execution-error";
    // Emit only this fixed test's numeric source location, never raw exception
    // text, locator values, prompts, keys or provider request bodies.
    if (error instanceof Error) {
      const location = error.stack?.match(/packaged-desktop-frontier-assistant\.e2e\.spec\.ts:(\d+):(\d+)/);
      if (location) failureLocation = location[1] + ":" + location[2];
      if (/strict mode violation/.test(error.message)) failureCode = "qualification.ambiguous-control";
      else if (error.name === "TimeoutError") failureCode = "qualification.control-timeout";
      else if (/__name/.test(error.message)) failureCode = "qualification.unbound-name-helper";
      else if (/Electron context is not available/.test(error.message)) failureCode = "qualification.electron-context-unavailable";
      else if (/Execution context was destroyed/.test(error.message)) failureCode = "qualification.execution-context-destroyed";
      else if (/Cannot find context with specified id/.test(error.message)) failureCode = "qualification.inspector-context-missing";
      else if (/Target page, context or browser has been closed/.test(error.message)) failureCode = "qualification.app-target-closed";
      else if (/Target.*closed|context.*destroyed|context.*available|Connection closed/i.test(error.message)) failureCode = "qualification.main-context-closed";
      else if (/not a function|Cannot read properties/.test(error.message)) failureCode = "qualification.missing-test-member";
    }
  } finally {
    cleanupStarted = true;
    // Persist a nonqualifying observation BEFORE cleanup waits. A hung original
    // shutdown cannot erase the actual failing operation or become a test pass.
    const pendingRunId = process.env.VISUAL_COMPOSER_QUALIFICATION_RUN_ID;
    assert.match(pendingRunId ?? "", /^[a-z0-9-]{20,80}$/);
    const pendingRunRoot = path.join(realpathSync(process.cwd()), "artifacts", "qualification", "visual-composer", "runs", pendingRunId!);
    mkdirSync(pendingRunRoot, {recursive: true});
    const pendingDirectory = lstatSync(pendingRunRoot);
    assert.ok(pendingDirectory.isDirectory() && !pendingDirectory.isSymbolicLink() && realpathSync(pendingRunRoot) === pendingRunRoot);
    const transport = providerFixture?.protocol.snapshot();
    const result = transport?.result && typeof transport.result === "object" ? transport.result as {ok?: unknown; code?: unknown} : undefined;
    const toolCode = typeof result?.code === "string" && /^headless\.[a-z0-9-]{1,80}$/.test(result.code) ? result.code : null;
    writeFileSync(path.join(pendingRunRoot, "desktop-assistant-before-cleanup.json"), JSON.stringify({
      schema_version: "desktop-assistant-cleanup-pending-v1", status: "not-qualified", stage,
      source_revision: process.env.VISUAL_COMPOSER_QUALIFICATION_SOURCE_REVISION,
      failure_code: failureCode ?? null, failure_location: failureLocation ?? null,
      transport_calls: transport?.calls ?? null, transport_pending: transport?.pending ?? null,
      last_tool_ok: typeof result?.ok === "boolean" ? result.ok : null, last_tool_code: toolCode,
      observations, process_signals: [...processSignals].sort(), evidence}) + "\n", {flag: "wx"});
    report("cleanup-finish-original-provider");
    try {await finishOriginalProviderRequest?.();} catch { /* No retry or original settlement credit. */ }
    report("cleanup-close-test-transport");
    if (app) try {await app.evaluate(() => (globalThis as AssistantWorkflowLoopbackGlobal).__aisbAssistantLoopbackQualification?.close());}
    catch { /* The original native exit proof remains mandatory. */ }
    report("cleanup-original-app-and-native");
    if (closeProfile) try {
      // The original native observer already has its own 35-second bound.
      // Its failure cannot interrupt a stuck app.close in the shared fixture.
      // Bound only this diagnostic wait so the real failure record survives;
      // timing out supplies no shutdown, handle-close or deletion permission.
      const closeOriginalProfile = closeProfile;
      const originalCleanup = closeOriginalProfile();
      // A step deadline does not cancel this original operation. Observe any
      // later rejection; never start a second close or adopt its unknown tree.
      void originalCleanup.catch(() => {});
      const result = await test.step("original app and native cleanup", () => originalCleanup, {timeout: 45_000});
      evidence.original_app_closed = result.originalAppClosed;
      evidence.original_native_exit_confirmed = result.originalNativeExitConfirmed;
      evidence.native_observer_closed = result.nativeObserverClosed; evidence.fresh_profile_removed = result.freshProfileRemoved;
    } catch {cleanupFailed = true; observations.original_cleanup_unconfirmed = 1;
      failureCode ??= "qualification.original-cleanup-unconfirmed";}
    else if (app) {try {await app.close();} catch { /* Preserve unknown cleanup. */ } cleanupFailed = true;}
    report("cleanup-close-local-provider");
    if (providerFixture) try {await providerFixture.close(); evidence.protocol_server_closed = true;}
    catch {cleanupFailed = true; evidence.protocol_server_closed = false;}
    const source = process.env.VISUAL_COMPOSER_QUALIFICATION_SOURCE_REVISION;
    assert.match(source ?? "", /^source\.[a-f0-9]{64}$/);
    passed = passed && !cleanupFailed && ["original_app_closed", "original_native_exit_confirmed", "native_observer_closed", "fresh_profile_removed"]
      .every(key => evidence[key] === true) && Object.values(evidence).every(value => value === true);
    const payload = JSON.stringify({
      schema_version: "desktop-assistant-workflow-v1", source_revision: source, status: passed ? "passed" : "failed", stage,
      failure_code: failureCode ?? null, failure_location: failureLocation ?? null, observations,
      process_signals: [...processSignals].sort(), cleanup_failed: cleanupFailed, evidence}) + "\n";
    assert.ok(Buffer.byteLength(payload) <= 16 * 1024);
    writeFileSync(test.info().outputPath("desktop-assistant-workflow-evidence.json"), payload);
    // Playwright replaces its output directory on the next run. Preserve this
    // fixed small report separately under the original unique run identity.
    const runId = process.env.VISUAL_COMPOSER_QUALIFICATION_RUN_ID; assert.match(runId ?? "", /^[a-z0-9-]{20,80}$/);
    const runRoot = path.join(realpathSync(process.cwd()), "artifacts", "qualification", "visual-composer", "runs", runId!);
    mkdirSync(runRoot, {recursive: true});
    const directory = lstatSync(runRoot); assert.ok(directory.isDirectory() && !directory.isSymbolicLink() && realpathSync(runRoot) === runRoot);
    writeFileSync(path.join(runRoot, "desktop-assistant-workflow-evidence.json"), payload, {flag: "wx"});
  }
  assert.ok(passed, "The actual Desktop assistant workflow did not qualify. See its bounded stage evidence.");
}

test(DESKTOP_ASSISTANT_WORKFLOW_TITLE, () =>
  exerciseDesktopAssistantWorkflow(process.env.VISUAL_COMPOSER_ASSISTANT_ASSET_PORTFOLIO === "1", false));

if (process.env.VISUAL_COMPOSER_DESKTOP_ASSET_ASSISTANT_TIMING === "1") {
  test(DESKTOP_ASSET_ASSISTANT_WORKFLOW_TITLE, () => exerciseDesktopAssistantWorkflow(true, true));
}
