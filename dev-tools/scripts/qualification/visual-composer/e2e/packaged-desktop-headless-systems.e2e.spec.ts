import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {spawnSync} from "node:child_process";
import {lstatSync, mkdirSync, realpathSync, writeFileSync} from "node:fs";
import path from "node:path";
import {expect, test, type Page} from "@playwright/test";
import {_electron as electron, type ElectronApplication} from "playwright";
import type {SystemBuilderRevision} from "../../../../../modules/contracts/system-builder";
import {readPythonRuntimeStartupDiagnosticsProperty} from "../../../../../modules/contracts/runtime";
import {AssetWorkflowDiagnosticError, assetApprovalUi, assetObject, assetValue, assertAssetDenied,
  type AssetScope, type AssetToolCall, type AssetApprovalUi} from "../headless-asset-workflow-journey";
import {observeSystemState, runFormSystemBuildingJourney, runSystemBuildingJourney, runModelSystemBuildingJourney, SYSTEM_WORKFLOW_REQUESTS, SYSTEM_MUTATION_BUTTON_NAME,
  SystemWorkflowObservationError, preparedSystemPlanStep, readSystemLifecycle, runApprovedSystemStep} from "../headless-system-workflow-journey";
import {DESKTOP_SYSTEM_WORKFLOW_TITLE, PRETRAINED_DESKTOP_SYSTEM_WORKFLOW_TITLE, DESKTOP_SYSTEM_PORTFOLIO_TITLE,
  desktopSystemToolCaller, requireDesktopSystemFocusConsent} from "../desktop-system-workflow-profile";
import {bindDesktopPortfolioMemory, createSystemPortfolioObservation, PORTFOLIO_FORM_NAME,
  systemPortfolioMetricsWithinPolicy} from "../headless-system-portfolio";
import {inspectPretrainedSystemInput, installPretrainedSystemCache, PRETRAINED_SYSTEM_MODEL_RECORD, pretrainedSystemRuntimeEnvironment, pretrainedSystemSeedEnvironment, readPretrainedRuntimeDiagnostics} from "../headless-pretrained-system-fixture";
import {connectMcp, exchangePairing, installPairingDialogDriver, prepareHeadlessDesktopProfile, takePairingCode} from "./headless-desktop-fixture";
import {createFormWorkspace} from "./form-composer-authoring-journey";
import {switchFunctionalWorkspace} from "./functional-host-common";
import {closeDesktopAndQualifyOwnedWorkers} from "./desktop-task-cleanup";

test.use({trace: "off", screenshot: "off", video: "off"});
type Client = Awaited<ReturnType<typeof connectMcp>>;
type RuntimeDiagnostic = ReturnType<typeof readPretrainedRuntimeDiagnostics> & {
  ui_failure: "turn-failed" | "system-changed" | "session-unavailable" | "transport-unavailable" | "invalid-request" | "submit-exception" | "unknown";
  persisted_message_count: number | null;
};
async function focusOriginalWindow(app: ElectronApplication, page: Page) {
  const owner = await app.browserWindow(page);
  try {
    await owner.evaluate(window => {if (!window.isVisible()) throw Error("Original window is not shown."); window.focus();});
    await expect.poll(() => owner.evaluate(window => window.isFocused()), {timeout: 5000}).toBe(true);
  } finally {await owner.dispose();}
}
async function connectorSettings(app: ElectronApplication, page: Page) {
  await focusOriginalWindow(app, page);
  await page.locator('button.ui-shell__settings-button[aria-label="Settings"]').click();
  const button = page.getByRole("button", {name: "Local chat clients", exact: true});
  if (await button.getAttribute("aria-expanded") !== "true") await button.click();
  const region = page.getByRole("region", {name: "Local chat clients", exact: true});
  await expect(region).toBeVisible(); return region;
}

async function exercisePretrainedSystem(input: {app: ElectronApplication; page: Page; call: AssetToolCall; scope: AssetScope;
  ui: AssetApprovalUi; result: Awaited<ReturnType<typeof runModelSystemBuildingJourney>>;
  report(stage: string): void; evidence: Record<string, boolean>;
  runtimeDiagnostic(value: RuntimeDiagnostic): void}) {
  const {app, page, call, scope, ui, result, report, evidence} = input;
  const build = result.modelBuild;
  report("pretrained-publication");
  const prepared = assetValue(await call("aisb_read_system", {...scope, releaseRequest: {systemId: build.systemId,
    revisionId: build.revisionId, buildId: build.buildId, buildRevision: build.buildRevision,
    lockDigest: build.lockDigest!, idempotencyKey: randomUUID()}}));
  const published = await runApprovedSystemStep({call, scope, ui, stage: report, prefix: "pretrained-release",
    step: preparedSystemPlanStep(prepared, scope)});
  assert.ok("reference" in published.value);
  const releaseId = assetObject(published.value.reference).releaseId;
  assert.equal(typeof releaseId, "string");
  const release = await readSystemLifecycle(call, scope, {kind: "release", releaseId: releaseId as never});
  assert.ok(release.kind === "release"); assert.equal(release.sourceBuildId, build.buildId);
  assert.equal(release.revisionId, result.conversation.revisionId);

  const operate = async (action: "install" | "start" | "stop" | "uninstall") => {
    const state = assetValue(await call("aisb_read_system", {...scope, publishedStatus: {releaseId}}));
    assert.ok(Array.isArray(state.eligibleActions) && state.eligibleActions.includes(action));
    const change = assetValue(await call("aisb_read_system", {...scope, operationRequest: {
      releaseId, action, expectedRevision: state.revision, idempotencyKey: randomUUID()}}));
    const performed = await runApprovedSystemStep({call, scope, ui, stage: report, prefix: `pretrained-${action}`,
      step: preparedSystemPlanStep(change, scope)});
    assert.ok("reference" in performed.value); const actual = assetObject(performed.value.reference);
    assert.equal(actual.action, action); assert.equal(actual.releaseId, releaseId);
    assert.equal(actual.observation, "at-operation-completion");
  };
  const selectPublished = async () => {
    await focusOriginalWindow(app, page);
    await page.getByRole("button", {name: "Systems", exact: true}).click();
    await page.getByRole("tab", {name: "Publish", exact: true}).click();
    const panel = page.getByRole("tabpanel", {name: "Publish", exact: true});
    await panel.getByRole("combobox", {name: "System", exact: true}).selectOption(build.systemId);
    await panel.getByRole("combobox", {name: "Build version", exact: true}).selectOption(build.buildId);
    const card = panel.getByRole("region", {name: "Published builds", exact: true})
      .getByRole("article").filter({has: page.getByText(releaseId as string, {exact: true})});
    await expect(card).toHaveCount(1);
    await expect(card.locator("dt").filter({hasText: /^Saved version$/}).locator("..").locator("dd")).toHaveText(build.revisionId);
    return card;
  };
  const open = async () => {
    report("pretrained-headed-start-select");
    const card = await selectPublished();
    await expect(card.getByRole("button", {name: "Start", exact: true})).toBeEnabled();
    // ADR0047 keeps MCP Start separate from the headed wrapper. Use the
    // original Publish control to open this exact release's native window.
    const opened = app.waitForEvent("window", {timeout: 60_000}).catch(() => undefined);
    report("pretrained-headed-start-click");
    await card.getByRole("button", {name: "Start", exact: true}).click();
    report("pretrained-headed-await-window"); const runtime = await opened;
    assert.ok(runtime && runtime !== page); runtime.setDefaultTimeout(10_000);
    report("pretrained-headed-runtime-ready");
    await expect(runtime.getByRole("heading", {name: SYSTEM_WORKFLOW_REQUESTS.conversation.name, exact: true})).toBeVisible({timeout: 60_000});
    await focusOriginalWindow(app, runtime); return runtime;
  };
  const stop = async (runtime: Page) => {
    report("pretrained-headed-stop-select"); const card = await selectPublished();
    await expect(card.getByRole("button", {name: "Stop", exact: true})).toBeEnabled();
    report("pretrained-headed-stop-click"); await card.getByRole("button", {name: "Stop", exact: true}).click();
    await expect.poll(() => runtime.isClosed()).toBe(true);
    await expect(card.getByRole("button", {name: "Start", exact: true})).toBeVisible();
  };
  const messages = async (runtime: Page) => {
    const response = await runtime.evaluate(async () => {
      const api = (window as unknown as {systemRuntime?: {read(): Promise<unknown>}}).systemRuntime;
      return api?.read();
    });
    const value = assetObject(response); assert.equal(value.ok, true);
    const view = assetObject(value.value); assert.equal(view.title, SYSTEM_WORKFLOW_REQUESTS.conversation.name);
    assert.ok(Array.isArray(view.messages) && view.messages.length <= 200);
    return view.messages.map(raw => {
      const message = assetObject(raw); assert.ok(message.role === "user" || message.role === "assistant");
      assert.equal(typeof message.id, "string"); assert.equal(typeof message.text, "string");
      return {id: message.id, role: message.role, text: message.text};
    });
  };

  await operate("install");
  const windowCount = app.windows().length;
  await operate("start"); assert.equal(app.windows().length, windowCount);
  await operate("stop"); evidence.real_pretrained_system_headless_lifecycle_confirmed = true;
  let runtime = await open();
  report("pretrained-send-message");
  assert.equal((await messages(runtime)).length, 0);
  await runtime.getByRole("textbox", {name: "Message", exact: true}).fill("Say hello in one short sentence.");
  await runtime.getByRole("button", {name: "Send", exact: true}).click();
  report("pretrained-wait-response");
  const history = runtime.getByRole("log", {name: "Conversation history", exact: true});
  // Observe the actual UI result without repeatedly invoking private readers.
  try {
    await expect.poll(async () => {
      if (await runtime.getByRole("alert").isVisible()) throw new AssetWorkflowDiagnosticError("qualification.pretrained-turn-failed");
      return history.locator(".system-runtime-message--assistant").count();
    }, {timeout: 120_000}).toBe(1);
  } catch (error) {
    const status = await page.evaluate(async () => {
      const api = (window as unknown as {desktopApi?: {readPythonRuntimeStatus(): Promise<unknown>}}).desktopApi;
      return api?.readPythonRuntimeStatus();
    }).catch(() => undefined);
    const uiFailure = await runtime.evaluate(() => {
      const message = document.querySelector('[role="alert"]')?.textContent;
      switch (message) {
        case "The assistant could not complete this message. Try again.": return "turn-failed" as const;
        case "The published system changed and must be restarted.": return "system-changed" as const;
        case "The published system is no longer available.": return "session-unavailable" as const;
        case "The published system connection is unavailable.": return "transport-unavailable" as const;
        case "Enter a valid message before sending.": return "invalid-request" as const;
        case "Unable to send the message. Select Retry connection to check the conversation before sending again.": return "submit-exception" as const;
        default: return "unknown" as const;
      }
    }).catch(() => "unknown" as const);
    let persisted: number | null = null;
    try {persisted = (await messages(runtime)).length;} catch {/* Keep unknown, never raw history/errors. */}
    input.runtimeDiagnostic({...readPretrainedRuntimeDiagnostics(status), ui_failure: uiFailure, persisted_message_count: persisted});
    throw error;
  }
  const saved = await messages(runtime);
  assert.equal(saved.length, 2); assert.equal(saved[0]!.role, "user");
  assert.equal(saved[1]!.role, "assistant"); assert.ok(String(saved[1]!.text).trim().length > 0);
  // Validate the software's saved result, never its answer quality or wording.
  await expect(runtime.getByRole("log", {name: "Conversation history", exact: true})
    .locator(".system-runtime-message--assistant")).toHaveCount(1);
  evidence.real_pretrained_system_executed_without_answer_scoring = true;
  report("pretrained-stop-and-reopen");
  await stop(runtime);
  runtime = await open(); assert.deepEqual(await messages(runtime), saved);
  evidence.real_pretrained_system_history_survives_restart = true;
  await stop(runtime);
  await operate("uninstall");
  evidence.real_pretrained_system_stopped_and_uninstalled = true;
}

async function qualifyDesktopSystemWorkflow(realModel: boolean, assetPortfolio = false) {
  test.setTimeout(600_000);
  assert.ok(!realModel || !assetPortfolio);
  const observation = assetPortfolio ? createSystemPortfolioObservation() : undefined;
  const formName = assetPortfolio ? PORTFOLIO_FORM_NAME : SYSTEM_WORKFLOW_REQUESTS.form.name;
  const startedAfter = Date.now();
  let stage = "focus-preflight", passed = false, cleanupFailed = false, runtimeStarted = false;
  let approvalPhase = "not-started";
  let runtimeDiagnostic: RuntimeDiagnostic | undefined;
  let failureCode: string | undefined, toolCode: number | string | null | undefined;
  const evidence: Record<string, boolean> = {}, clients: Client[] = [];
  const report = (value: string) => {
    assert.match(value, /^[a-z0-9.-]{1,80}$/); stage = value;
    writeFileSync(test.info().outputPath("desktop-system-checkpoint.json"), JSON.stringify({schema_version: "desktop-system-checkpoint-v1", stage}) + "\n");
  };
  let app: ElectronApplication | undefined;
  let inspectNative: (() => Promise<unknown>) | undefined, nativeDiagnostic: unknown;
  let measurePortfolioMemory: (() => Promise<number | null>) | undefined;
  let verifyPortfolioEgress: (() => Promise<boolean>) | undefined;
  let closeProfile: (() => Promise<{originalAppClosed: boolean; originalNativeExitConfirmed: boolean;
    nativeObserverClosed: boolean; freshProfileRemoved: boolean}>) | undefined;
  try {
    requireDesktopSystemFocusConsent(process.env);
    report("profile"); const profile = prepareHeadlessDesktopProfile(realModel ? "pretrained-system" : "model-reveal"); assert.ok(profile.modelProfile);
    mkdirSync(profile.env.HF_HUB_CACHE); // Exclusive child of this fresh, owned profile.
    report("pretrained-cache");
    const cache = realModel ? await installPretrainedSystemCache(process.cwd(), profile.dataRoot, process.env) : undefined;
    const environment = realModel ? {...profile.env, ...pretrainedSystemRuntimeEnvironment(process.cwd(), process.env)} :
      {...profile.env, PYTHON_RUNTIME_QUALIFICATION_SCENARIO: "headless-conversation"};
    report("launch");
    app = await electron.launch({executablePath: profile.executablePath,
      env: environment,
      args: [`--user-data-dir=${profile.dataRoot}`, "--disable-gpu"], timeout: 60_000});
    const originalApp = app;
    const retireCache = cache ? await cache.bindOriginalApp(originalApp) : undefined;
    // Keep both existing proofs: exact native app/profile ownership and original
    // worker shutdown. The ordinary software case contains no model weights.
    closeProfile = await profile.modelProfile.bindOriginalApp({
      process: () => originalApp.process(), evaluate: originalApp.evaluate.bind(originalApp),
      close: async () => {
        if (!runtimeStarted) return originalApp.close();
        const cleanup = await closeDesktopAndQualifyOwnedWorkers(originalApp, profile.env.HF_HUB_CACHE, test.info());
        assert.ok(cleanup.physicalWorkersObserved > 0);
        evidence[realModel ? "owned_original_worker_shutdown_confirmed" : "owned_controlled_worker_shutdown_confirmed"] = true;
        if (retireCache) {await retireCache(cleanup); evidence.owned_verified_pretrained_cache_removed = true;}
      },
    });
    if (observation) {
      measurePortfolioMemory = await bindDesktopPortfolioMemory(originalApp, profile.dataRoot, startedAfter);
      const witness = await originalApp.evaluateHandle(() => {
        let attempted = false;
        const guard = {
          async fetch(): Promise<Response> {
            attempted = true;
            throw new Error("Asset qualification allows no provider requests.");
          },
          verify() {return globalThis.fetch === guard.fetch && !attempted;},
        };
        globalThis.fetch = guard.fetch;
        return guard;
      });
      verifyPortfolioEgress = async () => {
        try {return await witness.evaluate(guard => guard.verify());}
        finally {await witness.dispose();}
      };
    }
    const page = await app.firstWindow({timeout: 60_000}); page.setDefaultTimeout(10_000);
    await expect(page.getByRole("heading", {name: "Create a Workspace", exact: true})).toBeVisible({timeout: 60_000});
    report("workspaces");
    const workspaceId = await createFormWorkspace(page, "Synthetic Desktop System workflow");
    await page.getByRole("button", {name: "Home", exact: true}).click();
    const otherWorkspaceId = await createFormWorkspace(page, "Separate Desktop System workspace");
    await switchFunctionalWorkspace(page, workspaceId);
    if (realModel) {
      report("pretrained-model-input"); inspectPretrainedSystemInput(process.env);
      const seeded = spawnSync(process.execPath, ["--preserve-symlinks", "--preserve-symlinks-main", "--import", "tsx",
        "dev-tools/scripts/qualification/visual-composer/headless-pretrained-system-model-seed.ts"],
      {cwd: process.cwd(), env: pretrainedSystemSeedEnvironment(environment, process.env.VISUAL_COMPOSER_QUALIFICATION_RUN_ID, workspaceId),
        windowsHide: true, timeout: 60_000, maxBuffer: 8192});
      assert.ok(!seeded.error && seeded.status === 0, "Original pretrained input registration did not succeed.");
      evidence.pretrained_input_registered_without_training_or_download = true;
    }
    if (!assetPortfolio) {
      report(realModel ? "original-runtime-start" : "controlled-runtime-start"); runtimeStarted = true;
      const startup = await page.evaluate(async () => {
        const api = (window as unknown as {desktopApi?: {
          controlPythonRuntime(input: object): Promise<{ok: boolean}>;
          readPythonRuntimeStatus(): Promise<{ok: boolean; value?: {supervisorStatus?: string; healthy?: boolean; startupDiagnostics?: unknown}}>;
        }}).desktopApi;
        const control = await api?.controlPythonRuntime({action: "start"}), status = await api?.readPythonRuntimeStatus();
        return {controlOk: control?.ok === true, readOk: status?.ok === true,
          healthy: status?.value?.healthy === true, status: status?.value?.supervisorStatus,
          startupDiagnostics: status?.value?.startupDiagnostics};
      });
      writeFileSync(test.info().outputPath("desktop-system-startup.json"), JSON.stringify({schema_version: "desktop-system-startup-v1",
        control_ok: startup.controlOk, read_ok: startup.readOk, healthy: startup.healthy,
        status: ["stopped", "starting", "ready", "failed"].includes(startup.status ?? "") ? startup.status : "unknown",
        diagnostics: readPythonRuntimeStartupDiagnosticsProperty(startup) ?? null}) + "\n");
      assert.equal(startup.controlOk, true); evidence[realModel ? "original_python_runtime_started" : "original_controlled_runtime_started"] = true;
    }
    let modelRecordId: string | undefined = realModel ? PRETRAINED_SYSTEM_MODEL_RECORD : undefined;
    if (!realModel && !assetPortfolio) {
      report("controlled-model-save");
      modelRecordId = await page.evaluate(async workspaceId => {
        const api = (window as unknown as {desktopApi?: {
          saveModelReference(input: object): Promise<{ok: boolean; value?: {model?: {modelRecordId?: string}}}>;
        }}).desktopApi;
        if (!api) return;
        const target = {workspaceId, provider: "huggingface", modelId: "qualification/controlled-chat", displayName: "Synthetic transport Model; no weights",
          inferenceMode: "chat", taskTags: ["text-generation"], artifactForm: "full-model"};
        const saved = await api.saveModelReference(target), id = saved.value?.model?.modelRecordId;
        return saved.ok ? id : undefined;
      }, workspaceId);
      assert.equal(typeof modelRecordId, "string");
      report("controlled-model-readiness");
      const available = await page.evaluate(async input => {
        const api = (window as unknown as {desktopApi?: {downloadModel(input: object): Promise<{ok: boolean}>}}).desktopApi;
        return (await api?.downloadModel({...input, provider: "huggingface", modelId: "qualification/controlled-chat",
          displayName: "Synthetic transport Model; no weights", inferenceMode: "chat", taskTags: ["text-generation"], artifactForm: "full-model"}))?.ok === true;
      }, {workspaceId, modelRecordId});
      assert.equal(available, true);
      evidence.controlled_model_metadata_only_no_weights_or_inference = true;
    }
    const pair = async (mode: "plan-review" | "presentation", label: string) => {
      const region = await connectorSettings(app!, page); await installPairingDialogDriver(app!, true, mode);
      await region.getByRole("button", {name: label, exact: true}).click();
      await expect(region.getByText("The local connector is on.", {exact: true})).toBeVisible();
      const address = await region.getByText("Local address:", {exact: false}).locator("code").innerText();
      const pin = await region.getByText("Certificate fingerprint:", {exact: false}).locator("code").innerText();
      const credential = await exchangePairing(address, pin, await takePairingCode(app!));
      const client = await connectMcp(address, pin, credential, undefined, mode); clients.push(client); return client;
    };
    report("pairing");
    const planClient = await pair("plan-review", "Pair a client that requests plan approval");
    const presentationClient = await pair("presentation", "Pair a client that can request window control");
    const originalCall = desktopSystemToolCaller(planClient), originalPresent = desktopSystemToolCaller(presentationClient);
    const call = observation?.wrap(originalCall, "action") ?? originalCall;
    const present = observation?.wrap(originalPresent, "action") ?? originalPresent;
    const pollPresentation = observation?.wrap(originalPresent, "poll") ?? originalPresent;
    const described = assetValue(await call("aisb_host_describe"));
    const scope = {hostIncarnationId: described.hostIncarnationId, workspaceId} as AssetScope;
    const approval = assetApprovalUi(page, value => {approvalPhase = value;});
    const ui = {...approval, async approve(fingerprint: string) {await connectorSettings(app!, page); await approval.approve(fingerprint);},
      async withdraw() {await focusOriginalWindow(app!, page); await approval.withdraw();},
      async close() {await focusOriginalWindow(app!, page); await approval.close();}};
    const readRevision = async (reference: {systemId: string; revisionId: string}): Promise<SystemBuilderRevision> => {
      const result = await page.evaluate(async input => {
        const api = (window as unknown as {desktopApi?: {readSystemBuilderRevision(input: object): Promise<{ok: boolean; value?: SystemBuilderRevision}>}}).desktopApi;
        return api?.readSystemBuilderRevision(input);
      }, {workspaceId, ...reference});
      assert.ok(result?.ok && result.value); const revision = result.value;
      assert.equal(revision.systemId, reference.systemId); assert.equal(revision.revisionId, reference.revisionId);
      assert.equal(revision.targetWorkspaceId, workspaceId); return revision;
    };
    const recordId = `retention-${randomUUID()}`;
    const recordValues = {title: "Synthetic retained service request", amount: 125, status: "submitted", dueDate: "2026-12-04"};
    const exerciseRetainedData = async (phase: "create" | "verify", releaseId: string) => {
      report(`retained-record-${phase}`);
      const observed = await page.evaluate(async ({phase, releaseId, workspaceId, recordId, recordValues}) => {
        const api = (window as unknown as {desktopApi?: {
          createSystemDataRecord(input: object): Promise<{ok?: boolean; value?: unknown}>;
          readSystemDataRecord(input: object): Promise<{ok?: boolean; value?: unknown}>;
        }}).desktopApi;
        if (!api) return;
        const target = {workspaceId, releaseId, entityType: "service-request", recordId};
        return phase === "create" ? api.createSystemDataRecord({...target, values: recordValues}) : api.readSystemDataRecord(target);
      }, {phase, releaseId, workspaceId, recordId, recordValues});
      assert.ok(observed?.ok); const saved = assetObject(observed.value);
      assert.equal(saved.recordId, recordId); assert.equal(saved.releaseId, releaseId);
      assert.equal(saved.targetWorkspaceId, workspaceId); assert.deepEqual(saved.values, recordValues);
    };
    let preservedSystem: {systemId: string; revisionId: string};
    if (realModel) {
      const result = await runModelSystemBuildingJourney({call, scope, ui, modelRecordId: modelRecordId!, readRevision, stage: report, evidence});
      await exercisePretrainedSystem({app, page, call, scope, ui, result, report, evidence,
        runtimeDiagnostic: value => {runtimeDiagnostic = value;}});
      delete evidence.model_system_software_build_only;
      await cache!.verify();
      inspectPretrainedSystemInput(process.env); evidence.borrowed_model_input_remains_verified = true;
      preservedSystem = result.conversation;
    } else {
    const workflow = {call, scope, ui, readRevision, exerciseRetainedData, stage: report, evidence};
    const result = observation ? await runFormSystemBuildingJourney({...workflow, portfolio: {
      foreignWorkspaceId: otherWorkspaceId, poll: observation.wrap(originalCall, "poll"),
      async readReleaseInventory(workspaceId) {
        observation.action();
        const result = await page.evaluate(input => {
          const api = (window as unknown as {desktopApi?: {
            listSystemReleases(input: {workspaceId: string}): Promise<{ok: boolean; value?: unknown}>;
          }}).desktopApi;
          return api?.listSystemReleases(input);
        }, {workspaceId});
        assert.ok(result?.ok);
        return result.value;
      },
    }}) : await runSystemBuildingJourney({...workflow, modelRecordId: modelRecordId!});
    report("workspace-isolation");
    assertAssetDenied(await call("aisb_read_system", {...scope, workspaceId: otherWorkspaceId, systemId: result.form.systemId}),
      ["headless.not-found", "headless.forbidden"]); evidence.other_workspace_system_not_exposed = true;

    report("unsupported-rollback");
    observation?.action();
    const rollback = await planClient.callTool({name: "aisb_read_system", arguments: {...scope, operationRequest: {
      releaseId: result.firstRelease.releaseId, action: "rollback", expectedRevision: "not-installed", idempotencyKey: randomUUID(),
    }}}, {timeout: 8000});
    assert.equal(rollback.isError, true);
    assert.ok(rollback.content?.length === 1 && rollback.content[0].type === "text");
    assert.ok(Buffer.byteLength(rollback.content[0].text) <= 64 * 1024);
    assert.match(rollback.content[0].text, /^(?:MCP error -32602: )?Input validation error: Invalid arguments for tool aisb_read_system: /);
    evidence.unsupported_rollback_denied_before_original_operation = true;

    report("manual-reopen");
    await page.getByRole("button", {name: "Systems", exact: true}).click();
    await page.getByRole("tab", {name: "Manage", exact: true}).click();
    const row = page.getByRole("row").filter({has: page.getByText(formName, {exact: true})});
    await expect(row).toHaveCount(1); await row.getByRole("button", {name: "Open in Compose", exact: true}).click();
    const draft = page.getByRole("group", {name: "System draft editor", exact: true});
    await expect(draft).toHaveAttribute("aria-busy", "false");
    await expect(page.getByRole("group", {name: "1. Edit an existing system", exact: true})
      .getByRole("combobox", {name: "System", exact: true})).toHaveValue(result.form.systemId);
    evidence.manual_saved_system_reopened = true;

    report("window-consent");
    assert.equal(assetValue(await present("aisb_host_describe")).hostIncarnationId, scope.hostIncarnationId);
    const windows = await observeSystemState(async () => {
      const value = assetValue(await pollPresentation("aisb_list_windows", scope));
      return Array.isArray(value.windows) && value.windows.length === 1 ? value.windows : undefined;
    });
    const request = assetValue(await present("aisb_request_window", {target: windows[0], requestKey: randomUUID(), taskId: randomUUID()}));
    const target = assetObject(request.request).target;
    await focusOriginalWindow(app, page);
    await page.getByRole("dialog", {name: "Automation takeover request", exact: true})
      .getByRole("button", {name: "Accept automation takeover", exact: true}).click();
    const lease = await observeSystemState(async () => assetValue(await pollPresentation("aisb_window_status", {target})).lease);
    const source = {systemId: result.form.systemId, revisionId: result.form.revisionId};
    const historical = {systemId: result.firstBuild.systemId, revisionId: result.firstBuild.revisionId};
    const intents = [
      {intent: {...source, action: "open-system"}, title: "Saved System composition", view: "system"},
      {intent: {...source, action: "select-component", instanceId: result.fieldId}, title: "Saved System component", view: "component"},
      {intent: {...source, action: "show-validation"}, title: "Saved System validation", view: "validation"},
      {intent: {action: "show-system-evidence", evidenceTarget: {...historical, kind: "build", buildId: result.firstBuild.buildId,
        expectedBuildRevision: result.firstBuild.buildRevision}}, title: "Saved System build", view: "system-evidence"},
      {intent: {action: "show-system-evidence", evidenceTarget: {...historical, kind: "test", buildId: result.firstBuild.buildId,
        expectedBuildRevision: result.firstBuild.buildRevision, testTaskId: result.report.taskId, evidence: result.report.evidence}},
        title: "Saved System test results", view: "system-evidence"},
      {intent: {action: "show-system-evidence", evidenceTarget: {...historical, kind: "release", releaseId: result.firstRelease.releaseId,
        releaseDigest: result.firstRelease.releaseDigest}}, title: "Saved System publication", view: "system-evidence"},
    ];
    report("stale-window-target");
    assertAssetDenied(await present("aisb_present_in_window", {target: lease, commandId: randomUUID(), intent: {...source,
      action: "select-component", instanceId: "instance.does-not-exist"}}), ["headless.forbidden"]);
    for (const [index, item] of intents.entries()) {
      const prefix = `native-saved-view-${index + 1}`;
      report(`${prefix}-renew`);
      assert.equal((await present("aisb_renew_window", {target: lease})).ok, true);
      const command = {target: lease, commandId: randomUUID(), intent: item.intent};
      inspectNative = async () => {
        const context = await present("aisb_window_context", {target: lease});
        const receipt = await present("aisb_present_in_window", command);
        const value = context.ok === true ? assetObject(assetValue(context).context) : undefined;
        const state = receipt.ok === true ? assetObject(assetValue(receipt).receipt).status : undefined;
        return {context_ok: context.ok === true, ready: value?.ready === true,
          view: ["system", "component", "validation", "system-evidence", "shell"].includes(String(value?.view)) ? value?.view : "other",
          receipt_status: ["queued", "applied", "failed", "rejected", "expired"].includes(String(state)) ? state : "other",
          dom: await page.evaluate(expected => {
            const views = [...document.querySelectorAll<HTMLElement>('[aria-label="Saved view shown by automation"]')];
            const titles = ["Saved System composition", "Saved System component", "Saved System validation", "Saved System build", "Saved System test results", "Saved System publication"];
            const headings = views.flatMap(view => [...view.querySelectorAll<HTMLElement>("h2")]);
            const heading = headings.find(node => node.textContent?.startsWith(expected.title + ": "));
            const ancestors = []; let current: HTMLElement | null = heading ?? null;
            while (current && ancestors.length < 12) {
              const style = getComputedStyle(current), rect = current.getBoundingClientRect();
              ancestors.push({hidden: current.hidden, inert: current.hasAttribute("inert"), aria_hidden: current.getAttribute("aria-hidden") === "true",
                display_none: style.display === "none", visibility_hidden: style.visibility !== "visible", nonempty_box: rect.width > 0 && rect.height > 0});
              current = current.parentElement;
            }
            return {saved_views: views.length, active_views: views.filter(node => !node.hidden).length,
              native_titles: titles.map(title => [...document.querySelectorAll("h2")].some(node => node.textContent?.startsWith(title + ": "))),
              exact_heading_count: headings.filter(node => node.textContent === expected.title + ": " + expected.name).length,
              heading_visible: heading?.checkVisibility() === true, ancestors,
              manual_hidden: document.querySelector('[aria-label="Manual workspace"]')?.getAttribute("aria-hidden") === "true",
              takeover_controls: document.querySelector(".ui-window-takeover-controls") !== null};
          }, {title: item.title, name: formName})};
      };
      report(`${prefix}-queue`);
      assert.equal(assetObject(assetValue(await present("aisb_present_in_window", command)).receipt).commandId, command.commandId);
      const surface = page.locator('[aria-label="Saved view shown by automation"]:not([hidden])');
      report(`${prefix}-reveal`);
      await expect(surface.getByRole("heading", {name: `${item.title}: ${formName}`, exact: true})).toBeVisible();
      report(`${prefix}-readiness`);
      await expect(surface).toContainText("Execution readiness has not been checked.");
      report(`${prefix}-source`);
      await expect(surface).toContainText(index < 3 ? source.revisionId : historical.revisionId);
      report(`${prefix}-evidence`);
      if (index >= 3) await expect(surface).toContainText("This evidence refers to an earlier saved revision.");
      if (index === 4) {
        await expect(surface.getByRole("list", {name: "Saved test cases", exact: true}).getByRole("listitem")).toHaveCount(8);
        await expect(surface).toContainText("The saved report was verified.");
      }
      report(`${prefix}-no-mutation-controls`);
      await expect(surface.getByRole("button", {name: SYSTEM_MUTATION_BUTTON_NAME})).toHaveCount(0);
      report(`${prefix}-context`);
      await expect.poll(() => pollPresentation("aisb_window_context", {target: lease})).toEqual({ok: true, value: {kind: "context", context: {
        view: item.view, ready: true, dirtyNavigationBlocked: false, selection: item.intent}}});
      report(`${prefix}-replay`);
      assert.equal(assetValue(await present("aisb_present_in_window", command)).duplicate, true);
      evidence[`exact_native_saved_view_${index + 1}`] = true;
    }
    report("revoke-window");
    await page.getByRole("button", {name: "Revoke automation takeover", exact: true}).click();
    await observeSystemState(async () => assetValue(await pollPresentation("aisb_window_status", {target})).kind === "ended" ? true : undefined);
    assertAssetDenied(await present("aisb_window_context", {target: lease}), ["headless.forbidden"]);
    assertAssetDenied(await present("aisb_present_in_window", {target: lease, commandId: randomUUID(), intent: intents[0]!.intent}), ["headless.forbidden"]);
    await expect(draft).toBeVisible(); evidence.revocation_restores_manual_system_editor = true;
    preservedSystem = result.form;
    }
    report("revoke-client");
    const settings = await connectorSettings(app, page);
    const clientRow = settings.getByRole("listitem").filter({hasText: "Read and request plan approval"});
    await expect(clientRow).toHaveCount(1);
    await clientRow.getByRole("button", {name: /^Remove access for client /}).click();
    await expect(clientRow).toHaveCount(0);
    assertAssetDenied(await call("aisb_host_describe"), ["headless.forbidden", "headless.unavailable"]);
    const successor = assetValue(await present("aisb_host_describe"));
    const saved = assetValue(await present("aisb_read_system", {...scope, hostIncarnationId: successor.hostIncarnationId, systemId: preservedSystem.systemId}));
    assert.equal(saved.currentRevisionId, preservedSystem.revisionId);
    evidence.withdrawn_client_denied_and_other_client_saved_data_preserved = true; passed = true;
  } catch (error) {
    passed = false;
    failureCode = error instanceof AssetWorkflowDiagnosticError || error instanceof SystemWorkflowObservationError ? error.code :
      error instanceof assert.AssertionError ? "qualification.assertion" : "qualification.execution-error";
    if (error instanceof AssetWorkflowDiagnosticError) toolCode = error.toolCode;
    if (stage.startsWith("native-saved-view-") && inspectNative) {
      try {nativeDiagnostic = await inspectNative();} catch {nativeDiagnostic = {available: false};}
    }
  } finally {
    const measured = observation?.finish();
    const peakHostMiB = await measurePortfolioMemory?.() ?? null;
    if (measured) evidence.portfolio_memory_measured_original_app = peakHostMiB !== null;
    if (passed && measured && !systemPortfolioMetricsWithinPolicy("desktop", measured, peakHostMiB)) {
      report("portfolio-measurements");
      failureCode = "qualification.portfolio-measurements"; passed = false;
    }
    let closed = true;
    for (const client of clients.reverse()) try {await client.close();} catch {closed = false; cleanupFailed = true;}
    evidence.sdk_clients_closed = closed;
    if (observation) {
      evidence.portfolio_no_provider_requests = await verifyPortfolioEgress?.().catch(() => false) === true;
      if (passed && !evidence.portfolio_no_provider_requests) {
        report("portfolio-provider-transport");
        failureCode = "qualification.portfolio-provider-transport";
        passed = false;
      }
    }
    if (closeProfile && closed) {
      try {
        const result = await closeProfile();
        evidence.original_app_closed = result.originalAppClosed; evidence.original_native_exit_confirmed = result.originalNativeExitConfirmed;
        evidence.native_observer_closed = result.nativeObserverClosed; evidence.fresh_profile_removed = result.freshProfileRemoved;
      } catch {cleanupFailed = true;}
    } else if (app) {try {await app.close();} catch {/* Unknown cleanup stays unqualified. */} cleanupFailed = true;}
    const source = process.env.VISUAL_COMPOSER_QUALIFICATION_SOURCE_REVISION;
    assert.match(source ?? "", /^source\.[a-f0-9]{64}$/);
    const requiredCleanup = ["original_app_closed", "original_native_exit_confirmed", "native_observer_closed", "fresh_profile_removed"];
    if (!assetPortfolio) requiredCleanup.push(realModel ? "owned_original_worker_shutdown_confirmed" : "owned_controlled_worker_shutdown_confirmed");
    passed = passed && requiredCleanup.every(key => evidence[key] === true) && Object.values(evidence).every(value => value === true);
    const outcome = JSON.stringify({schema_version: realModel ? "desktop-system-workflow-v2" : "desktop-system-workflow-v1",
      ...(realModel ? {model_fixture: "pinned-pretrained-qwen05", model_quality_tested: false, approval_phase: approvalPhase,
        runtime_diagnostic: runtimeDiagnostic ?? null} : {}),
      ...(measured ? {portfolio: {...measured, peakHostMiB}, model_started: false} : {}),
      source_revision: source, status: passed && !cleanupFailed ? "passed" : "failed", stage, failure_code: failureCode ?? null,
      tool_code: toolCode ?? null, cleanup_failed: cleanupFailed, native_diagnostic: nativeDiagnostic ?? null, evidence}) + "\n";
    assert.ok(Buffer.byteLength(outcome) <= 8192);
    writeFileSync(test.info().outputPath("desktop-system-workflow-evidence.json"), outcome);
    const run = process.env.VISUAL_COMPOSER_QUALIFICATION_RUN_ID;
    assert.match(run ?? "", /^[a-z0-9-]{20,80}$/);
    let directory = realpathSync(process.cwd());
    for (const segment of ["artifacts", "qualification", "visual-composer", "runs", run!]) {
      directory = path.join(directory, segment); mkdirSync(directory, {recursive: true});
      const entry = lstatSync(directory);
      assert.ok(entry.isDirectory() && !entry.isSymbolicLink() && realpathSync(directory) === directory);
    }
    // Playwright clears its per-test output on the next run. Keep one exclusive
    // bounded outcome beside each original source-bound qualification report.
    const resultFile = assetPortfolio ? "desktop-system-portfolio-evidence.json" :
      realModel ? "desktop-pretrained-system-workflow-evidence.json" : "desktop-system-workflow-evidence.json";
    writeFileSync(path.join(directory, resultFile), outcome, {flag: "wx"});
  }
  assert.ok(passed && !cleanupFailed, "The original Desktop System workflow did not qualify.");
}

test(DESKTOP_SYSTEM_WORKFLOW_TITLE, () => qualifyDesktopSystemWorkflow(false));
if (process.env.VISUAL_COMPOSER_SYSTEM_PORTFOLIO === "1")
  test(DESKTOP_SYSTEM_PORTFOLIO_TITLE, () => qualifyDesktopSystemWorkflow(false, true));
if (process.env.VISUAL_COMPOSER_PRETRAINED_SYSTEM_MODEL_ACQUISITION)
  test(PRETRAINED_DESKTOP_SYSTEM_WORKFLOW_TITLE, () => qualifyDesktopSystemWorkflow(true));
