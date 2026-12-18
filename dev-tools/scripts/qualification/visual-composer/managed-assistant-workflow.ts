/** Actual authenticated server/Chrome/PostgreSQL assistant journey. Synthetic provider protocol only. */
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {mkdirSync, lstatSync, realpathSync, writeFileSync} from "node:fs";
import path from "node:path";
import {spawnSync} from "node:child_process";
import {chromium, expect, type Browser, type Page} from "@playwright/test";
import type {SystemBuilderRevision} from "../../../../modules/contracts/system-builder";
import {isWorkspaceId} from "../../../../modules/contracts/workspace";
import {readHeadlessPlanReviewAgentResult, readHeadlessPlanStepResult, isHeadlessHostIncarnationId,
  HEADLESS_CONTRACT_VERSION, HEADLESS_SYSTEM_TEST_PROFILE, readHeadlessSystemTestTaskRequest,
  readHeadlessSystemTestTaskResult, type HeadlessPlanStepTarget} from "../../../../modules/contracts/headless";
import {FRONTIER_ASSISTANT_MESSAGES, FRONTIER_ASSISTANT_VERSION, createFrontierAssistantRequest} from "../../../../modules/contracts/frontier-assistant";
import {ASSISTANT_WORKFLOW_SYNTHETIC_KEY, ASSISTANT_WORKFLOW_COMPLETION} from "./assistant-workflow-protocol";
import {startAssistantWorkflowServer} from "./desktop-assistant-workflow-profile";
import {managedAssistantObservationDeadline} from "./managed-assistant-workflow-profile";
import {switchFunctionalWorkspace} from "./e2e/functional-host-common";
import {assetObject, assetValue, assertAssetDenied, AssetWorkflowDiagnosticError, type AssetToolCall} from "./headless-asset-workflow-journey";
import {assistantAssetPortfolioGoal, checkAssistantAssetReleaseInventory, checkAssistantInventoryField, configureAssistantInventoryField,
  createAssistantAssetObservation, preparedSystemPlanStep,
  publishAssistantAssetRelease, readSystemLifecycle, savedSystemReference, SYSTEM_WORKFLOW_CAPABILITIES,
  verifyAssistantAssetRuntime} from "./headless-system-workflow-journey";
import {readAssetSystemSourceIdentity, assertAssetSystemSourceIdentity} from "../asset-system-source-identity.mjs";
import {startManagedReferenceHost} from "./managed-reference-host";
import {createManagedSystemProgress, MANAGED_ASSET_ASSISTANT_SOFT_STOP_MS, ManagedSystemProgressBudgetError} from "./managed-system-progress";
import {resolveManagedContinuityNpm} from "./managed-system-continuity-journey";
import {readManagedReferenceHttpFailure} from "./managed-reference-http-error";
import {PORTFOLIO_FORM_NAME, readSelectedPortfolioAssets} from "./headless-system-portfolio";

export async function qualifyManagedAssistantWorkflow() {
  assert.equal(process.platform, "win32");
  const [mode, ...extra] = process.argv.slice(2);
  assert.ok(!extra.length && (mode === undefined || mode === "--asset-portfolio"));
  const assetTimingProfile = mode === "--asset-portfolio";
  const root = realpathSync(process.cwd()), started = performance.now(), source = await readAssetSystemSourceIdentity(root);
  const base = path.join(root, "artifacts/qualification/visual-composer/d");
  assert.ok(lstatSync(base).isDirectory() && realpathSync(base) === base);
  const output = path.join(base, "managed-" + randomUUID().replaceAll("-", "")); mkdirSync(output);
  let stage = "build", passed = false, cleanupFailed = false, failureKind: "assertion" | "execution-error" | undefined;
  let browser: Browser | undefined, page: Page | undefined;
  let fixture: Awaited<ReturnType<typeof startManagedReferenceHost>> | undefined;
  let databaseOperator: typeof import("./managed-reference-database.mjs") | undefined;
  let database: Awaited<ReturnType<NonNullable<typeof databaseOperator>["acquireDatabase"]>> | undefined;
  let providerFixture: Awaited<ReturnType<typeof startAssistantWorkflowServer>> | undefined;
  let finishOriginalProviderRequest: (() => Promise<void>) | undefined, captureUiFailure: (() => Promise<void>) | undefined;
  let stoppedProvider = false;
  let assetDurationWithinTarget = true;
  const assetDurationExceeded = new Error("The original Asset portfolio exceeded its duration target.");
  let failureCode: string | undefined;
  const providerBoundaryTimeout = new Error("The original provider loop did not reach its controlled boundary.");
  const assetProviderPortfolio = assetTimingProfile || process.env.VISUAL_COMPOSER_ASSISTANT_ASSET_PORTFOLIO === "1";
  const evidence: Record<string, boolean> = {}, observations: Record<string, number> = {};
  const progress = createManagedSystemProgress(root, output, source, started, undefined, assetTimingProfile ? "asset-assistant" : "standard");
  const dispatchTimeout = (timeout = 10_000) => ({timeout: Math.min(timeout, progress.beforeDispatch())});
  const report = (value: string) => {stage = value; progress.record(stage, [], evidence); progress.beforeDispatch();};
  try {
    report("build");
    const browserBuild = spawnSync(process.execPath, [resolveManagedContinuityNpm(), "run", "build:thin-client"],
      {cwd: root, env: process.env, windowsHide: true, stdio: "ignore", timeout: 180_000});
    assert.ok(!browserBuild.error && browserBuild.status === 0, "The current thin-client build must pass.");
    for (const key of ["DOCKER_CONTEXT", "DOCKER_TLS_VERIFY", "DOCKER_CERT_PATH"]) delete process.env[key];
    process.env.DOCKER_HOST = "npipe:////./pipe/dockerDesktopLinuxEngine";
    report("database"); databaseOperator = await import("./managed-reference-database.mjs");
    database = await databaseOperator.acquireDatabase(root);
    report("provider-fixture"); providerFixture = await startAssistantWorkflowServer({measureProviderRounds: true});
    const fixtureProtocol = providerFixture.protocol, state = async () => fixtureProtocol.snapshot();
    report("host"); fixture = await startManagedReferenceHost(database.database_reference, {
      headlessAgent: true, headlessBrowser: true, headlessPlanReview: true, headlessBrowserPresentation: true,
      headlessMembershipLoss: true, headlessAssetWorkflow: true, headlessSystemWorkflow: true,
      headlessAssistantWorkflow: providerFixture.selection});
    const {agent, organizationId, serverOrigin} = fixture;
    assert.ok(agent?.planReview && "browserPin" in fixture && fixture.frontendOrigin === serverOrigin);
    const origin = new URL(serverOrigin).origin, auth = {token: agent.browser, organizationId};
    report("workspaces");
    const createWorkspace = async (name: string) => {
      const result = await fixture!.request("/api/workspaces", {...auth, method: "POST", body: {
        command: {displayName: name}, selectAfterCreate: true}});
      assert.equal(result.status, 201); const id: unknown = result.body.value.workspace.workspaceId;
      assert.ok(isWorkspaceId(id)); return id;
    };
    const workspaceId = await createWorkspace("Synthetic assistant workflow"), otherWorkspaceId = await createWorkspace("Separate assistant workspace");
    // Reuse the existing Managed System journey's authenticated app setup.
    // Pure headless preparation must not initialize executable implementations.
    report("trusted-built-in-feature-setup");
    const library = await fixture.request(`/api/asset-implementations/releases?${new URLSearchParams({workspaceId})}`, auth);
    assert.equal(library.status, 200); assert.equal(library.body.ok, true);
    assert.ok(Array.isArray(library.body.value) && library.body.value.some((release: {
      status: string; trustLevel: string; revoked: boolean; definitionRef: {id: string};
    }) => release.status === "published" && release.trustLevel === "system-trusted" && release.revoked === false &&
      typeof release.definitionRef?.id === "string" && release.definitionRef.id.startsWith("builtin.")));
    evidence.trusted_builtins_initialized_through_original_authenticated_feature = true;
    report("browser"); browser = await chromium.launch({channel: "chrome", headless: true,
      args: [`--ignore-certificate-errors-spki-list=${fixture.browserPin}`]});
    const context = await browser.newContext({viewport: {width: 1280, height: 900}, acceptDownloads: false, serviceWorkers: "block"});
    await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await context.addInitScript(({origin, token}) => {if (location.origin === origin)
      localStorage.setItem("ai-system-builder.paired-device-token", token);}, {origin, token: agent.browser});
    const originalPage = await context.newPage(); page = originalPage; originalPage.setDefaultTimeout(10_000);
    await page.goto(`${origin}/systems`, {waitUntil: "domcontentloaded", timeout: 20_000});
    await expect(page.getByRole("heading", {name: "Systems", exact: true})).toBeVisible({timeout: 20_000});
    await switchFunctionalWorkspace(page, workspaceId);
    let selectedWorkspaceId: string = workspaceId;
    const selectWorkspace = async (value: string) => {await switchFunctionalWorkspace(page!, value); selectedWorkspaceId = value;};
    const focus = async () => {await page!.bringToFront();};
    const drawer = originalPage.getByRole("complementary", {name: "AI assistant", exact: true});
    captureUiFailure = async () => {
      const status = await drawer.locator('.ui-assistant-drawer__connection > p[role="status"]').textContent();
      observations.failure_connection_ready = status?.includes("Ready for your message.") ? 1 : 0;
      observations.failure_connection_working = status?.includes("The assistant is working") ? 1 : 0;
      observations.failure_connection_unconfirmed = status?.includes("not confirmed") ? 1 : 0;
      observations.failure_connection_stopped = status?.includes("Chat stopped.") ? 1 : 0;
      observations.failure_limit_visible = await originalPage.getByText(FRONTIER_ASSISTANT_MESSAGES["assistant.limit"], {exact: true}).first().isVisible() ? 1 : 0;
      const tasks = drawer.getByRole("region", {name: "Tasks from this chat", exact: true});
      observations.failure_build_cards = await tasks.getByRole("article", {name: "System build 1", exact: true}).count();
      observations.failure_original_tasks_settled = await tasks.getByText("The app confirmed that the original background work has finished.", {exact: true}).count();
    };
    const openDrawer = async () => {
      if (!await drawer.isVisible()) await originalPage.getByRole("button", {name: "Open AI assistant", exact: true}).click();
      await expect(drawer).toBeVisible();
    };
    report("missing-key-draft");
    await openDrawer();
    const draft = "Build a secured service-request form with typed fields, record views, role rules and an audit trail.";
    await drawer.getByLabel("Message", {exact: true}).fill(draft);
    await drawer.getByRole("button", {name: "Set up API keys in Settings", exact: true}).click();
    await expect(originalPage.getByRole("heading", {name: "Settings", exact: true})).toBeVisible();
    await expect(originalPage.locator("#assistant-settings").getByRole("heading", {name: "AI assistant", exact: true})).toBeVisible();
    assert.equal((await state()).calls, 0);
    report("synthetic-key-settings");
    const assistantSettings = originalPage.locator("#assistant-settings");
    const keyField = assistantSettings.getByRole("region", {name: "OpenAI API key", exact: true});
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
    const share = async (deadline?: number) => {
      const remaining = () => {
        if (deadline === undefined) return {};
        const timeout = Math.floor(deadline - performance.now());
        if (timeout <= 0) throw providerBoundaryTimeout;
        return {timeout};
      };
      remaining();
      const dialog = originalPage.getByRole("dialog", {name: "Review what the assistant can send", exact: true});
      const review = drawer.getByRole("button", {name: "Review sharing permission", exact: true});
      if (!await dialog.isVisible()) {
        if (!await review.isVisible() || !await review.isEnabled()) return;
        await review.click(remaining());
      }
      await expect(dialog.getByRole("heading", {name: "Review what the assistant can send", exact: true})).toBeVisible(remaining());
      await expect(dialog.getByRole("region", {name: "Available app tools", exact: true})).toBeVisible(remaining());
      remaining();
      await focus();
      await dialog.getByRole("button", {name: sharingMode === "whole-plan" ? "Approve within these limits" : "Approve this message only", exact: true})
        .click(assetTimingProfile ? dispatchTimeout(remaining().timeout) : remaining());
      await expect(dialog).toBeHidden(remaining());
    };
    const boundary = async (after = 0, deadline?: number) => {
      const waiting = performance.now(), until = deadline ?? managedAssistantObservationDeadline(waiting);
      let sharingMs = 0;
      try {
        while (performance.now() < until) {
          const current = await state();
          if (deadline !== undefined && performance.now() >= until) break;
          if (current.revision > after && current.pending) return current;
          const sharingStarted = performance.now();
          try {await share(deadline);}
          finally {sharingMs += performance.now() - sharingStarted;}
          const wait = deadline === undefined ? 200 : Math.min(200, Math.floor(until - performance.now()));
          if (wait > 0) await originalPage.waitForTimeout(wait);
        }
        throw providerBoundaryTimeout;
      } finally {
        if (assetProviderPortfolio) {
          const elapsed = Math.round(performance.now() - waiting);
          observations.provider_boundary_samples = (observations.provider_boundary_samples ?? 0) + 1;
          observations.provider_boundary_elapsed_ms = (observations.provider_boundary_elapsed_ms ?? 0) + elapsed;
          observations.provider_boundary_ui_ms = (observations.provider_boundary_ui_ms ?? 0) + Math.round(sharingMs);
          observations.last_provider_boundary_ms = elapsed;
        }
      }
    };
    let turnStarted = performance.now();
    const startTurn = async (text: string, mode: typeof sharingMode) => {
      sharingMode = mode; await openDrawer();
      await drawer.getByLabel("Message", {exact: true}).fill(text);
      await expect(drawer.getByRole("button", {name: "Send message", exact: true})).toBeEnabled();
      const before = await state();
      turnStarted = performance.now();
      await drawer.getByRole("button", {name: "Send message", exact: true}).click(assetTimingProfile ? dispatchTimeout() : undefined);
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
    const callOriginalTool = async (name: string, input: Record<string, unknown> = {}, approvedAssetStep?: "edit" | "release-runtime") => {
      report("tool-" + name.replace(/^aisb_/, "").replaceAll("_", "-"));
      observations.tool_requests = (observations.tool_requests ?? 0) + 1;
      observations.last_tool_turn_elapsed_ms = Math.round(performance.now() - turnStarted);
      observations.last_tool_reply_received = 0;
      delete observations.last_tool_ok;
      const approvedTurnStarted = approvedAssetStep === undefined ? undefined : turnStarted;
      const before = await state(); assert.equal(before.pending, true);
      const now = performance.now();
      const deadline = approvedTurnStarted === undefined ? undefined : managedAssistantObservationDeadline(now, approvedTurnStarted);
      if (deadline !== undefined) {
        const measurement = approvedAssetStep === "edit" ? "last_edit_boundary_limit_ms" : "last_runtime_boundary_limit_ms";
        observations[measurement] = Math.max(0, Math.floor(deadline - now));
        if (now >= deadline) throw providerBoundaryTimeout;
      }
      if (assetTimingProfile) progress.beforeDispatch();
      fixtureProtocol.tool(name, JSON.stringify(input));
      const next = await boundary(before.revision, deadline);
      const round = providerFixture?.readRoundTiming(next.revision);
      if (round) {
        const category = approvedAssetStep === "edit" ? "approved_edit" : approvedAssetStep === "release-runtime" ? "runtime" :
          name === "aisb_preview_build_plan" || name === "aisb_request_build_plan_approval" ||
          name === "aisb_build_plan_approval_status" ? "plan" : name === "aisb_read_system" ? "system_read" : "other";
        const prefix = "provider_round_" + category;
        observations[prefix + "_samples"] = (observations[prefix + "_samples"] ?? 0) + 1;
        for (const [phase, duration] of Object.entries(round))
          observations[prefix + "_" + phase] = (observations[prefix + "_" + phase] ?? 0) + duration;
      }
      return actualToolReply(next.result);
    };
    const originalCall: AssetToolCall = (name, input) => callOriginalTool(name, input);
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
        await originalPage.waitForTimeout(200);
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
      if (assetTimingProfile) progress.beforeDispatch();
      fixtureProtocol.tool("aisb_run_approved_build_step", JSON.stringify(target));
      // Managed original policy/publication can outlast the Desktop ACK wait.
      // Observe the same single dispatch inside the unchanged 60-second chat.
      const waiting = performance.now(), deadline = waiting + 35_000;
      observations.native_step_wait_limit_ms = 35_000;
      while (performance.now() < deadline) {
        observations.last_native_step_wait_ms = Math.round(performance.now() - waiting);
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
        await share(); await originalPage.waitForTimeout(200);
      }
      throw new AssetWorkflowDiagnosticError("qualification.managed-native-handoff-unconfirmed");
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
      const surface = channel === "popup" ? originalPage.getByRole("dialog", {name: "Review plan requests", exact: true})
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
        .click(assetTimingProfile ? dispatchTimeout() : undefined);
      await expect(surface.getByRole("button", {name: "Withdraw approval", exact: true})).toBeEnabled();
      await surface.getByRole("button", {name: channel === "popup" ? "Close plan review" : "Close plan approval chat", exact: true}).click();
    };
    report("assistant-route-isolation");
    const request = createFrontierAssistantRequest({version: FRONTIER_ASSISTANT_VERSION, kind: "open", workspaceId}, randomUUID());
    for (const selected of [{token: agent.access, organizationId}, {token: agent.browser, organizationId: "qualification.foreign"}]) {
      const denied = await originalPage.evaluate(async ({request, selected}) => {
        const response = await fetch("/api/assistant", {method: "POST", headers: {"content-type": "application/json",
          authorization: "Bearer " + selected.token, "x-organization-id": selected.organizationId}, body: JSON.stringify(request)});
        return response.status;
      }, {request, selected});
      assert.equal(denied, 403);
    }
    assert.equal((await state()).calls, 0);
    evidence.foreign_organization_and_wrong_client_refused_before_provider_io = true;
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
    const busyMessage = originalPage.getByText(FRONTIER_ASSISTANT_MESSAGES["assistant.busy"], {exact: true}).first();
    const competeDeadline = performance.now() + 20_000;
    while (!await competingSend.isEnabled() && !await busyMessage.isVisible() && performance.now() < competeDeadline)
      await originalPage.waitForTimeout(200);
    if (await competingSend.isEnabled()) await competingSend.click(assetTimingProfile ? dispatchTimeout() : undefined);
    // Opening/submitting is asynchronous. Wait for and decide the original
    // sharing request before expecting admission denial; do not resubmit.
    while (!await busyMessage.isVisible() && performance.now() < competeDeadline) {
      await share(); await originalPage.waitForTimeout(200);
    }
    await expect(busyMessage).toBeVisible({timeout: 20_000});
    assert.equal((await state()).calls, heldOriginal.calls); assert.equal((await state()).pending, true);
    assert.equal((await state()).calls, 1, "A competing app owner must refuse before provider IO.");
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
      assetObservation = createAssistantAssetObservation("managed", undefined, assetTimingProfile ? "managed" : undefined);
      observations.asset_portfolio_elapsed_limit_ms = assetObservation.maximumElapsedMs;
      if (assetTimingProfile) observations.asset_portfolio_dispatch_stop_ms = MANAGED_ASSET_ASSISTANT_SOFT_STOP_MS;
      call = assetObservation.countCall(originalCall);
    }
    await startTurn(assetProviderPortfolio ? assistantAssetPortfolioGoal : draft, "whole-plan");
    const originalTargets: {fingerprint: string; approvalRevision: number; step: number}[] = [];
    let assetRelease: Awaited<ReturnType<typeof publishAssistantAssetRelease>> | undefined;
    let assetReleaseApprovalTarget: (typeof originalTargets)[number] | undefined;
    const readAssetReleaseInventory = async (targetWorkspaceId: string) => {
      assetObservation?.action();
      const releases = await fixture!.request(`/api/systems/releases?${new URLSearchParams({workspaceId: targetWorkspaceId})}`, auth);
      assert.equal(releases.status, 200);
      assert.equal(releases.body.ok, true);
      return releases.body.value;
    };
    const executePlan = async (step: Record<string, unknown>, channel: "popup" | "chat", mode: typeof sharingMode, checkDenied: boolean) => {
      const assetReleaseStep = assetProviderPortfolio && step.operation === "systems.approve-release";
      const assetConfigurationStep = assetProviderPortfolio && step.operation === "systems.apply-edits";
      const assetRuntimeStep = assetProviderPortfolio && step.operation === "systems.invoke-lifecycle";
      const family = step.operation === "systems.request-build" ? "System build" : step.operation === "systems.test-build" ? "System test" : undefined;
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
      if (family) {
        // Keep planning and execution inside their unchanged 60-second chats.
        // The new source must re-read the exact original stored approval below.
        await endTurn(); await freshChat();
        await startTurn("Run the already approved " + family.toLowerCase() + ". Recheck its exact saved approval; do not create another plan or change its scope.", mode);
      }
      if (assetRuntimeStep) {
        report("asset-runtime-execution-chat");
        await endTurn();
        await freshChat();
        await startTurn("Run the exact approved release action. Check the saved approval and keep its scope.", mode);
      }
      const approved = readHeadlessPlanReviewAgentResult(await call("aisb_build_plan_approval_status", {...scope, fingerprint}), fingerprint, 1);
      assert.ok(approved.ok && approved.value.status === "approved");
      const observeApprovedStep = assetConfigurationStep || assetRuntimeStep;
      if (observeApprovedStep) {
        assert.equal(approved.value.mode, mode);
        assert.equal(approved.value.approvedSteps, 1);
        assert.ok(approved.value.revision > submitted.value.revision);
        if (assetConfigurationStep) evidence.original_asset_configuration_rechecked_in_fresh_chat = true;
        if (assetRuntimeStep) evidence.original_asset_runtime_approval_rechecked_in_fresh_chat = true;
      }
      if (family) evidence.original_plan_rechecked_in_fresh_execution_chat = true;
      const target = {...scope, fingerprint, approvalRevision: approved.value.revision, step: 1};
      originalTargets.push(target);
      const execute = observeApprovedStep && assetObservation
        ? assetObservation.countCall((name, input) => callOriginalTool(name, input, assetConfigurationStep ? "edit" : "release-runtime")) : call;
      const actual = family ? await callOriginalNativeStep(target, family, mode) : await execute("aisb_run_approved_build_step", target);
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
      const response = await fixture!.request(`/api/systems/revision?${new URLSearchParams({workspaceId,
        systemId: target.systemId, revisionId: target.revisionId})}`, auth);
      assert.equal(response.status, 200);
      const revision: {ok: boolean; value?: SystemBuilderRevision} = response.body;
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
    const review = originalPage.getByRole("dialog", {name: "Review plan requests", exact: true});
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
    failureKind = error instanceof Error && error.name === "AssertionError" ? "assertion" : "execution-error";
    failureCode = error === assetDurationExceeded ? "qualification.asset-portfolio-latency" :
      error instanceof ManagedSystemProgressBudgetError ? "qualification.managed-dispatch-budget" :
      error === providerBoundaryTimeout ? "qualification.assistant-provider-boundary" :
      error instanceof AssetWorkflowDiagnosticError ? error.code : readManagedReferenceHttpFailure(error);
    try {await captureUiFailure?.();} catch { /* Bounded advisory facts never replace the original failure. */ }
  } finally {
    try {await finishOriginalProviderRequest?.();} catch {cleanupFailed = true;}
    try {await browser?.close(); evidence.browser_closed = !!browser;} catch {cleanupFailed = true;}
    try {await fixture?.stop(); evidence.original_host_closed = !!fixture;} catch {cleanupFailed = true;}
    try {if (providerFixture) {await providerFixture.close(); evidence.protocol_server_closed = true;}} catch {cleanupFailed = true;}
    try {if (database && databaseOperator) {await databaseOperator.stopDatabase(root, database.database_reference);
      evidence.fresh_database_stopped = true;}} catch {cleanupFailed = true;}
    try {await assertAssetSystemSourceIdentity(root, source); evidence.source_unchanged = true;} catch {cleanupFailed = true;}
    try {progress.record(passed ? "cleanup" : "failed-cleanup", [], evidence); progress.close();} catch {cleanupFailed = true;}
    const payload = JSON.stringify({schema_version: "managed-assistant-workflow-evidence-v1", source_revision: source,
      status: passed && !cleanupFailed ? "qualified" : "failed", final_stage: stage,
      elapsed_ms: Math.round(performance.now() - started), failure_kind: failureKind ?? null,
      failure_code: failureCode ?? null, cleanup_failed: cleanupFailed, evidence, observations,
      scope: "Original authenticated Managed app after original trusted-built-in feature setup, with controlled local provider protocol only; no zero-setup, real-provider, model-quality or parent qualification."}, null, 2) + "\n";
    assert.ok(Buffer.byteLength(payload) <= 32 * 1024);
    writeFileSync(path.join(output, "managed-assistant-workflow-evidence.json"), payload, {flag: "wx"});
  }
  assert.ok(passed && !cleanupFailed, "The original Managed assistant journey did not qualify. See its bounded owned evidence.");
}
if (require.main === module) void qualifyManagedAssistantWorkflow().then(() => {
  process.stdout.write("Managed assistant workflow qualified.\n");
}).catch(() => {process.stderr.write("Managed assistant workflow did not qualify.\n"); process.exitCode = 1;});
