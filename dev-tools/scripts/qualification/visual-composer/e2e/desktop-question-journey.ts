/** Actual packaged app + original TLS/MCP; all input data is synthetic. */
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {writeFileSync} from "node:fs";
import {expect, type Locator, type Page, type TestInfo} from "@playwright/test";
import {_electron as electron, type ElectronApplication} from "playwright";
import {isWorkspaceId} from "../../../../../modules/contracts/workspace";
import {HEADLESS_CONTRACT_VERSION, HEADLESS_EXTERNAL_USER_INPUT_OPERATION, readHeadlessAppUserInputResult,
  readHeadlessPreparedAssetDraftChange, readHeadlessPreparedAssetDraftTransition, readHeadlessPlanReviewAgentResult,
  readHeadlessAssetDraftInputs, type HeadlessAssetDraftChange, type HeadlessAssetDraftTransition,
  type HeadlessAppUserInputRequest,
  isHeadlessHostIncarnationId, type HeadlessExternalInputTemplateId, type HeadlessUserInputAnswer,
  type HeadlessUserInputTarget} from "../../../../../modules/contracts/headless";
import type {DesktopPreloadApi} from "../../../../../apps/desktop/src/preload/exposedApi";
import {normalizeAssetId} from "../../../../../modules/contracts/asset";
import {connectDesktopQuestionClient, desktopQuestionFailure, desktopQuestionReport, readDesktopQuestionHandoff,
  readDesktopQuestionResolution, readDesktopQuestionDenial, requireDesktopQuestionFocusConsent, DESKTOP_QUESTION_FACTS} from "../desktop-question-workflow-profile";
import {callAssetFeatureTool, assetValue, assetApprovalUi, saveApprovedAssetStep,
  type AssetScope, type AssetToolCall} from "../headless-asset-workflow-journey";
import {desktopAssetToolCaller} from "../desktop-asset-workflow-profile";
import {prepareHeadlessDesktopProfile, installPairingDialogDriver, exchangePairing, takePairingCode} from "./headless-desktop-fixture";
import {createFormWorkspace} from "./form-composer-authoring-journey";
import {switchFunctionalWorkspace} from "./functional-host-common";

type Facts = Partial<Record<typeof DESKTOP_QUESTION_FACTS[number], boolean>>;
const titles: Record<HeadlessExternalInputTemplateId, string> = {workspace: "Confirm the workspace", sources: "Choose saved imports",
  "data-licenses": "Choose source licenses", "training-settings": "Choose training preferences", "system-details": "Describe the system"};
const field = (answer: HeadlessUserInputAnswer, id: string) => answer.kind === "answer" ? answer.values.find(row => row.fieldId === id)?.value : undefined;

async function qualifyPublicationApprovals(page: Page, call: AssetToolCall, scope: AssetScope, focus: () => Promise<void>,
  checkpoint: (stage: string) => void, facts: Facts) {
  // Create/review a harmless declarative draft through the original approvals.
  // Publication itself is never dispatched: this case qualifies permission UI.
  let prefix = "asset-create";
  const popup = assetApprovalUi(page, phase => checkpoint(`${prefix}.${phase}`));
  const ui = {...popup,
    async approve(fingerprint: string) {await focus(); await popup.approve(fingerprint);},
    async withdraw() {await focus(); await popup.withdraw();},
    async close() {await focus(); await popup.close();},
  };
  const definitionRef = {kind: "asset-definition-version" as const, id: normalizeAssetId(`qualification.question.${randomUUID()}`), version: "1.0.0"};
  const change: HeadlessAssetDraftChange = {kind: "create-studio", definitionRef,
    semanticDefinition: {assetType: "ui-component", assetFamily: "structural", displayName: "Synthetic question notice",
      description: "A declarative notice used only for this permission test.",
      configurationSchema: {strict: true, fields: [{fieldId: "text", valueKind: "string", label: "Notice", required: true}]},
      defaultConfiguration: {text: "Review the requested permissions before approving."}}};
  const createInput = {...scope, idempotencyKey: randomUUID(), change};
  const prepared = readHeadlessPreparedAssetDraftChange(assetValue(await call("aisb_asset_metadata", {...scope,
    selection: {kind: "prepare-draft-change", idempotencyKey: createInput.idempotencyKey, change}})),
    {version: HEADLESS_CONTRACT_VERSION, operation: "assets.prepare-draft-change", input: createInput});
  const created = await saveApprovedAssetStep(call, scope, prepared.proposal, ui, phase => checkpoint(`${prefix}.${phase}`));
  assert("operation" in created && created.operation === "assets.change-draft" && created.reference.kind === "studio");
  prefix = "asset-review";
  const review: HeadlessAssetDraftTransition = {kind: "review-studio", draftId: created.reference.draftId, expectedRevision: created.reference.revision};
  const reviewInput = {...scope, idempotencyKey: randomUUID(), change: review};
  const reviewPlan = readHeadlessPreparedAssetDraftTransition(assetValue(await call("aisb_asset_metadata", {...scope,
    selection: {kind: "prepare-draft-transition", idempotencyKey: reviewInput.idempotencyKey, change: review}})),
    {version: HEADLESS_CONTRACT_VERSION, operation: "assets.prepare-draft-transition", input: reviewInput});
  const reviewed = await saveApprovedAssetStep(call, scope, reviewPlan.proposal, ui, phase => checkpoint(`${prefix}.${phase}`));
  assert("operation" in reviewed && reviewed.operation === "assets.transition-draft" && reviewed.reference.kind === "studio" && reviewed.reference.draftStatus === "reviewed");
  const reference = reviewed.reference;
  for (const item of [
    {surface: "popup", mode: "whole-plan", fact: "publication_popup_whole"},
    {surface: "popup", mode: "each-change", fact: "publication_popup_each"},
    {surface: "chat", mode: "whole-plan", fact: "publication_chat_whole"},
    {surface: "chat", mode: "each-change", fact: "publication_chat_each"},
  ] as const) {
    const label = `publication-${item.surface}-${item.mode}`; checkpoint(`${label}.prepare`);
    const publish: HeadlessAssetDraftTransition = {kind: "publish-studio", draftId: reference.draftId, expectedRevision: reference.revision};
    const input = {...scope, idempotencyKey: randomUUID(), change: publish};
    const prepared = readHeadlessPreparedAssetDraftTransition(assetValue(await call("aisb_asset_metadata", {...scope,
      selection: {kind: "prepare-draft-transition", idempotencyKey: input.idempotencyKey, change: publish}})),
      {version: HEADLESS_CONTRACT_VERSION, operation: "assets.prepare-draft-transition", input});
    const steps = [prepared.proposal], preview = assetValue(await call("aisb_preview_build_plan", {...scope, steps}));
    assert(typeof preview.fingerprint === "string" && /^[a-f0-9]{64}$/.test(preview.fingerprint));
    const fingerprint = preview.fingerprint;
    const pending = readHeadlessPlanReviewAgentResult(await call("aisb_request_build_plan_approval", {...scope, fingerprint, steps}), fingerprint, 1);
    assert(pending.ok && pending.value.status === "pending" && pending.value.approvedSteps === 0);
    await focus(); checkpoint(`${label}.open`);
    await page.locator('button.ui-shell__settings-button[aria-label="Settings"]').click();
    const surface = item.surface === "popup" ? page.getByRole("dialog", {name: "Review plan requests", exact: true}) :
      page.getByRole("region", {name: "Plan approval chat", exact: true});
    await page.getByRole("button", {name: item.surface === "popup" ? "Review plan requests" : "Open plan approval chat", exact: true}).click();
    await surface.getByRole("button", {name: new RegExp("^Review request " + fingerprint.slice(0, 8) + " from Client ")}).click();
    const changes = surface.getByRole("list", {name: "Requested changes", exact: true});
    await expect(changes).toContainText("Publish a reviewed asset definition"); await expect(changes).toContainText(reference.draftId);
    await expect(changes).toContainText(`Saved revision: ${reference.revision}`);
    await expect(surface.getByRole("list", {name: "Permissions and limits", exact: true})).toContainText(/Limit of 1 (?:saved )?change for this plan\./);
    checkpoint(`${label}.approve`);
    await surface.getByRole("radio", {name: item.mode === "whole-plan" ? "Approve all listed changes" : "Approve each change separately", exact: true}).check();
    await focus(); await surface.getByRole("button", {name: item.mode === "whole-plan" ? "Approve all changes" : "Approve change 1", exact: true}).click();
    await expect.poll(async () => {
      const current = readHeadlessPlanReviewAgentResult(await call("aisb_build_plan_approval_status", {...scope, fingerprint}), fingerprint, 1);
      return current.ok ? `${current.value.status}:${current.value.mode}:${current.value.approvedSteps}` : "unavailable";
    }).toBe(`approved:${item.mode}:1`);
    // A recorded permission is not publication. The original saved draft is
    // still reviewed and has the same revision; no approved-step call is made.
    const selection = {kind: "studio-draft" as const, draftId: reference.draftId};
    const draft = readHeadlessAssetDraftInputs(assetValue(await call("aisb_asset_metadata", {...scope,
      selection: {kind: "draft-inputs", query: selection}})),
      {version: HEADLESS_CONTRACT_VERSION, operation: "assets.draft-inputs", input: {...scope, selection}});
    assert(draft.kind === "studio-draft" && draft.draft.draftStatus === "reviewed" && draft.draft.revision === reference.revision);
    checkpoint(`${label}.withdraw`); await focus(); await surface.getByRole("button", {name: "Withdraw approval", exact: true}).click();
    await expect.poll(async () => {
      const current = readHeadlessPlanReviewAgentResult(await call("aisb_build_plan_approval_status", {...scope, fingerprint}), fingerprint, 1);
      return current.ok ? current.value.status : "unavailable";
    }).toBe("revoked");
    await surface.getByRole("button", {name: item.surface === "popup" ? "Close plan review" : "Close plan approval chat", exact: true}).click();
    await expect(surface).toBeHidden(); facts[item.fact] = true;
  }
}

export async function runDesktopQuestionJourney(info: TestInfo) {
  const source = process.env.VISUAL_COMPOSER_QUALIFICATION_SOURCE_REVISION ?? "";
  let stage = "focus-preflight", passed = false, cleanupFailed = false, rendererClockChanged = false;
  const facts: Facts = {};
  let failure: ReturnType<typeof desktopQuestionFailure> | undefined;
  let app: ElectronApplication | undefined, page: Page | undefined;
  let connection: Awaited<ReturnType<typeof connectDesktopQuestionClient>> | undefined;
  let startedMcpCount = 0, closedMcpCount = 0;
  let closeProfile: (() => Promise<{originalAppClosed: boolean; originalNativeExitConfirmed: boolean;
    nativeObserverClosed: boolean; freshProfileRemoved: boolean}>) | undefined;
  const checkpoint = (next: string) => {stage = next;
    writeFileSync(info.outputPath("desktop-question-checkpoint.json"), JSON.stringify(desktopQuestionReport(source, stage, false, facts)) + "\n");};
  try {
    requireDesktopQuestionFocusConsent(process.env);
    checkpoint("profile");
    // Reuse the metadata-only fixture and its exact original native process /
    // fresh-directory cleanup. This creates and runs no model.
    const profile = prepareHeadlessDesktopProfile("model-reveal"); assert(profile.modelProfile);
    checkpoint("launch");
    app = await electron.launch({executablePath: profile.executablePath, env: profile.env,
      args: [`--user-data-dir=${profile.dataRoot}`, "--disable-gpu"], timeout: 60_000});
    page = await app.firstWindow({timeout: 60_000}); page.setDefaultTimeout(10_000);
    await expect(page.getByRole("heading", {name: "Create a Workspace", exact: true})).toBeVisible({timeout: 60_000});
    closeProfile = await profile.modelProfile.bindOriginalApp(app);
    checkpoint("workspaces");
    const workspaceId = await createFormWorkspace(page, "Connected question workspace"); assert(isWorkspaceId(workspaceId));
    await page.getByRole("button", {name: "Home", exact: true}).click();
    const otherWorkspaceId = await createFormWorkspace(page, "Separate question workspace"); assert(isWorkspaceId(otherWorkspaceId));
    await switchFunctionalWorkspace(page, workspaceId);

    checkpoint("saved-import");
    await page.getByRole("button", {name: "Data", exact: true}).click();
    await page.getByRole("tab", {name: "Artifact Ingestion", exact: true}).click();
    const upload = page.getByRole("list", {name: "Add data workflow", exact: true});
    await upload.getByLabel("Choose one or more files", {exact: true}).setInputFiles([
      {name: "question-sources.csv", mimeType: "text/csv", buffer: Buffer.from("name,purpose\nInvoice,Review synthetic records\n")},
    ]);
    await upload.getByRole("button", {name: "Add data", exact: true}).click();
    const center = page.getByRole("dialog", {name: "Notifications", exact: true});
    await expect(center.locator(".ui-notification__item").filter({hasText: "All files are ready."})).toHaveCount(1, {timeout: 45_000});
    await center.getByRole("button", {name: "Close notifications", exact: true}).click();

    checkpoint("pair-original-client");
    const owner = await app.browserWindow(page);
    try {
      await owner.evaluate(window => {if (!window.isVisible()) throw Error("Original test window is not shown."); window.focus();});
      await expect.poll(() => owner.evaluate(window => window.isFocused()), {timeout: 5000}).toBe(true);
    } finally {await owner.dispose();}
    await page.locator('button.ui-shell__settings-button[aria-label="Settings"]').click();
    const clientsPanel = page.getByRole("button", {name: "Local chat clients", exact: true});
    if (await clientsPanel.getAttribute("aria-expanded") !== "true") await clientsPanel.click();
    const clients = page.getByRole("region", {name: "Local chat clients", exact: true});
    await installPairingDialogDriver(app, true, "author");
    await clients.getByRole("button", {name: "Pair a client that can edit", exact: true}).click();
    await expect(clients.getByText("The local connector is on.", {exact: true})).toBeVisible();
    const address = await clients.getByText("Local address:", {exact: false}).locator("code").innerText();
    const fingerprint = await clients.getByText("Certificate fingerprint:", {exact: false}).locator("code").innerText();
    const credential = await exchangePairing(address, fingerprint, await takePairingCode(app));
    startedMcpCount++;
    connection = await connectDesktopQuestionClient(address, fingerprint, credential);
    const client = connection.client;
    checkpoint("describe-original-host");
    const described = assetValue(await callAssetFeatureTool(client, "aisb_host_describe"));
    assert(isHeadlessHostIncarnationId(described.hostIncarnationId));
    const scope = {hostIncarnationId: described.hostIncarnationId, workspaceId};
    checkpoint("approval-baseline");
    assert.equal(await approvals(), 0);
    checkpoint("background-original-window");
    // Pairing keeps the original focus requirement. Ordinary questions below
    // run in an unfocused background window and no takeover/focus grant.
    const background = await app.browserWindow(page);
    try {
      // On Windows blur() can immediately return focus to the only app
      // window. Make this test window nonfocusable while retaining painting.
      // Original native guards still observe its real unfocused state.
      await background.evaluate(window => {window.setFocusable(false); window.hide(); window.showInactive();});
      await expect.poll(() => background.evaluate(window => window.isFocused()), {timeout: 5000}).toBe(false);
    } finally {await background.dispose();}
    assert.equal(await approvals(), undefined, "Privileged approval controls retain their focused-window guard.");
    const drawer = page.getByRole("complementary", {name: "AI assistant", exact: true});
    const unfocused = async () => {
      const original = await app!.browserWindow(page!);
      try {assert.equal(await original.evaluate(window => window.isFocused()), false, "Ordinary input cannot require a focus grant.");}
      finally {await original.dispose();}
    };
    const open = async () => {
      checkpoint("drawer-open");
      if (!await drawer.isVisible()) await page!.getByRole("button", {name: "Open AI assistant", exact: true}).click();
      await expect(drawer).toBeVisible();
    };
    const refresh = async () => {
      await open(); checkpoint("questions-refresh"); const button = drawer.getByRole("button", {name: "Check connected questions", exact: true});
      await expect(button).toBeEnabled(); await button.click(); await expect(button).toBeEnabled();
    };
    const ask = async (templateId: HeadlessExternalInputTemplateId) => {
      checkpoint(`question-${templateId}-request`);
      assert(connection);
      const raw = await connection.client.callTool({name: "aisb_request_user_input", arguments: {...scope, templateId}}, {timeout: 8000});
      checkpoint(`question-${templateId}-handoff`);
      const target = readDesktopQuestionHandoff(raw, scope);
      checkpoint(`question-${templateId}-drawer`); await refresh();
      checkpoint(`question-${templateId}-form`);
      const form = drawer.getByRole("form", {name: titles[templateId], exact: true});
      await expect(form).toBeVisible();
      await expect(drawer.getByRole("button", {name: "Set up API keys in Settings", exact: true})).toHaveCount(0);
      return {target, form};
    };
    const resolve = async (templateId: HeadlessExternalInputTemplateId, target: HeadlessUserInputTarget) => {
      for (const pause of [0, 250, 500, 1000]) {
        if (pause) await new Promise<void>(done => setTimeout(done, pause));
        const raw = await client.callTool({name: "aisb_request_user_input", arguments: {...scope, templateId, resumeTarget: target}}, {timeout: 8000});
        const answer = readDesktopQuestionResolution(raw, target); if (answer) return answer;
      }
      throw Error("The original question result did not settle within the fixed read budget.");
    };
    const submit = async (form: Locator, template: HeadlessExternalInputTemplateId, target: HeadlessUserInputTarget) => {
      await unfocused();
      await form.getByRole("button", {name: "Submit answers", exact: true}).click();
      await expect(form).toHaveCount(0); await unfocused(); return resolve(template, target);
    };
    async function approvals() {return page!.evaluate(async id => {
      const api = (window as typeof window & {desktopApi?: Pick<DesktopPreloadApi, "listHeadlessPlanApprovals">}).desktopApi;
      if (!api) throw Error("Original app approval metadata is unavailable.");
      const rows = await api.listHeadlessPlanApprovals(id); if (rows === undefined) return;
      if (!Array.isArray(rows)) throw Error("Original app approval list is unavailable.");
      return rows.length;
    }, workspaceId);}
    const originalQuestion = async (target: HeadlessUserInputTarget) => {
      const request: HeadlessAppUserInputRequest = {version: HEADLESS_CONTRACT_VERSION, operation: HEADLESS_EXTERNAL_USER_INPUT_OPERATION,
        input: {action: "read" as const, target}};
      for (const pause of [0, 25, 50, 100]) {
        if (pause) await new Promise<void>(done => setTimeout(done, pause));
        const raw = await page!.evaluate(async request => {
          const api = (window as typeof window & {desktopApi?: Pick<DesktopPreloadApi, "headlessUserInput">}).desktopApi;
          if (!api?.headlessUserInput) throw Error("Original app question read is unavailable.");
          return api.headlessUserInput(request);
        }, request);
        const result = readHeadlessAppUserInputResult(raw, request);
        if (result?.ok) return result.value;
        // Observe only the same original read after transient admission. Never
        // retry a write, changed owner/target, malformed or forbidden result.
        assert(result && (result.code === "headless.unavailable" || result.code === "headless.busy"));
      }
      throw Error("The original question read did not settle within its fixed observation budget.");
    };

    checkpoint("workspace-and-concurrency");
    const workspace = await ask("workspace");
    await drawer.getByLabel("Message", {exact: true}).fill("Keep this private manual draft.");
    await workspace.form.getByRole("radio").first().focus(); await workspace.form.getByRole("radio").first().press("Space");
    checkpoint("concurrent-question-refused");
    const competing = await client.callTool({name: "aisb_request_user_input", arguments: {...scope, templateId: "training-settings"}}, {timeout: 8000});
    assert.ok(["headless.busy", "headless.unavailable"].includes(readDesktopQuestionDenial(competing)));
    assert.equal((await originalQuestion(workspace.target)).kind, "pending"); facts.concurrency = true;
    checkpoint("workspace-retirement");
    await switchFunctionalWorkspace(page, otherWorkspaceId); await refresh();
    await expect(drawer.getByRole("form", {name: titles.workspace, exact: true})).toHaveCount(0);
    checkpoint("workspace-return");
    await switchFunctionalWorkspace(page, workspaceId); await refresh();
    await expect(workspace.form).toBeVisible(); await expect(drawer.getByLabel("Message", {exact: true})).toHaveValue("Keep this private manual draft.");
    facts.workspace_retirement = true;
    checkpoint("workspace-answer");
    await workspace.form.getByRole("radio").first().check();
    const workspaceAnswer = await submit(workspace.form, "workspace", workspace.target);
    assert.ok(field(workspaceAnswer, "workspace") === "current"); facts.workspace = true;

    checkpoint("saved-import-choice");
    const saved = await ask("sources"), choice = saved.form.getByRole("checkbox", {name: /^question-sources\.csv/});
    await saved.form.getByRole("button", {name: "Submit answers", exact: true}).click();
    await expect(choice).toHaveAttribute("aria-invalid", "true"); await expect(choice).toBeFocused();
    const selectedImport = await choice.inputValue(); await choice.press("Space");
    checkpoint("saved-import-answer");
    const savedAnswer = await submit(saved.form, "sources", saved.target), imports = field(savedAnswer, "sources");
    assert.ok(Array.isArray(imports) && imports.length === 1 && imports[0] === selectedImport);
    facts.saved_imports = true; facts.validation_and_keyboard = true;

    checkpoint("license-preferences");
    const license = await ask("data-licenses");
    await license.form.getByRole("radio", {name: "All sources, with non-open licenses labeled", exact: true}).check();
    const licenseAnswer = await submit(license.form, "data-licenses", license.target);
    assert.ok(field(licenseAnswer, "licenses") === "all"); facts.license_policy = true;

    checkpoint("training-preferences");
    const training = await ask("training-settings"), steps = training.form.getByLabel("Maximum training steps (Required)", {exact: true});
    await steps.fill("0"); await training.form.getByRole("button", {name: "Submit answers", exact: true}).click();
    await expect(steps).toHaveAttribute("aria-invalid", "true"); await expect(steps).toBeFocused(); await steps.fill("4");
    checkpoint("training-preference-answer");
    const trainingAnswer = await submit(training.form, "training-settings", training.target);
    assert.ok(field(trainingAnswer, "max_steps") === 4 && field(trainingAnswer, "batch_size") === 1); facts.training_preferences = true;

    checkpoint("system-description");
    const details = await ask("system-details");
    await details.form.getByLabel("System name (Required)", {exact: true}).fill("Invoice review assistant");
    await details.form.getByLabel("What should the system do? (Required)", {exact: true}).fill("Keep literal <b>reference text</b> as data. Request separate approval for changes.");
    const describedAnswer = await submit(details.form, "system-details", details.target);
    assert.ok(field(describedAnswer, "system_name") === "Invoice review assistant");
    assert.ok(typeof field(describedAnswer, "purpose") === "string"); await expect(drawer.locator("b")).toHaveCount(0); facts.system_details = true;

    checkpoint("native-fallback-and-cancel");
    await page.evaluate(() => {
      const root = window as typeof window & {__aisbQuestionUuidRestore?: () => void; __aisbQuestionUuidFailures?: number};
      const original = Object.getOwnPropertyDescriptor(crypto, "randomUUID"); root.__aisbQuestionUuidFailures = 0;
      root.__aisbQuestionUuidRestore = () => {if (original) Object.defineProperty(crypto, "randomUUID", original); else Reflect.deleteProperty(crypto, "randomUUID");
        delete root.__aisbQuestionUuidRestore;};
      Object.defineProperty(crypto, "randomUUID", {configurable: true, value: () => {root.__aisbQuestionUuidFailures!++; throw Error("Fixed optional renderer unavailable.");}});
    });
    const fallback = await ask("system-details");
    assert.ok(await page.evaluate(() => (window as typeof window & {__aisbQuestionUuidFailures?: number}).__aisbQuestionUuidFailures! > 0));
    await page.evaluate(() => (window as typeof window & {__aisbQuestionUuidRestore?: () => void}).__aisbQuestionUuidRestore?.());
    await fallback.form.getByLabel("System name (Required)", {exact: true}).fill("Discard this draft");
    await unfocused();
    await fallback.form.getByRole("button", {name: "Cancel question", exact: true}).click(); await expect(fallback.form).toHaveCount(0);
    await unfocused();
    const cancelled = await resolve("system-details", fallback.target); assert.ok(cancelled.kind === "cancel");
    facts.native_fallback = true; facts.cancel = true;

    checkpoint("pending-client-disconnect");
    const expiring = await ask("data-licenses");
    checkpoint("ui-expiry");
    // Qualify the UI deadline only; the host clock/deadline is unchanged.
    rendererClockChanged = true; await page.clock.setFixedTime(Date.now() + 15 * 60_000);
    await expect(expiring.form.getByRole("button", {name: "Submit answers", exact: true})).toBeDisabled();
    await expect(expiring.form.getByRole("button", {name: "Cancel question", exact: true})).toBeDisabled(); facts.ui_expiry = true;
    await page.clock.setSystemTime(Date.now()); rendererClockChanged = false;
    // A clock rollback cannot reactivate the expired presentation. Retire it
    // through normal workspace selection, then rediscover the original live
    // host question. This stays within the original eight-record capacity.
    checkpoint("ui-expiry-rediscover-original");
    await switchFunctionalWorkspace(page, otherWorkspaceId); await refresh();
    await switchFunctionalWorkspace(page, workspaceId); await refresh();
    assert.equal((await originalQuestion(expiring.target)).kind, "pending");
    await expect(expiring.form.getByRole("button", {name: "Cancel question", exact: true})).toBeEnabled();
    checkpoint("pending-client-disconnect");
    const retainedChoice = expiring.form.getByRole("radio", {name: "All sources, with non-open licenses labeled", exact: true});
    await retainedChoice.check();
    assert.equal((await originalQuestion(expiring.target)).kind, "pending");
    const departing = connection; assert(departing); connection = undefined;
    if (await departing.close()) closedMcpCount++;
    await refresh(); await expect(retainedChoice).toBeChecked();
    assert.equal((await originalQuestion(expiring.target)).kind, "pending", "Disconnect is not a recorded answer or cancellation.");
    checkpoint("disconnected-owner-not-adopted");
    startedMcpCount++; connection = await connectDesktopQuestionClient(address, fingerprint, credential);
    checkpoint("disconnected-owner-resume-refused");
    const recovery = await connection.client.callTool({name: "aisb_request_user_input",
      arguments: {...scope, templateId: "data-licenses", resumeTarget: expiring.target}}, {timeout: 8000});
    assert.equal(readDesktopQuestionDenial(recovery), "headless.unavailable");
    checkpoint("disconnected-original-still-pending");
    assert.equal((await originalQuestion(expiring.target)).kind, "pending");
    checkpoint("cancel-original-disconnected-question");
    await unfocused();
    await expiring.form.getByRole("button", {name: "Cancel question", exact: true}).click(); await expect(expiring.form).toHaveCount(0);
    await unfocused();
    assert.equal((await originalQuestion(expiring.target)).kind, "cancelled"); facts.pending_disconnect = true;
    checkpoint("approval-separation");
    const interactive = await app.browserWindow(page);
    try {
      await interactive.evaluate(window => {window.setFocusable(true); window.show(); window.focus();});
      await expect.poll(() => interactive.evaluate(window => window.isFocused()), {timeout: 5000}).toBe(true);
    } finally {await interactive.dispose();}
    assert.equal(await approvals(), 0); facts.permission_separation = true; facts.original_continuation = true;
    checkpoint("close-recovery-client");
    const recoveryConnection = connection; assert(recoveryConnection); connection = undefined;
    if (await recoveryConnection.close()) closedMcpCount++;
    checkpoint("pair-plan-review-client");
    await page.getByRole("button", {name: "Close assistant drawer", exact: true}).click();
    await page.locator('button.ui-shell__settings-button[aria-label="Settings"]').click();
    if (await clientsPanel.getAttribute("aria-expanded") !== "true") await clientsPanel.click();
    await installPairingDialogDriver(app, true, "plan-review");
    await clients.getByRole("button", {name: "Pair a client that requests plan approval", exact: true}).click();
    const planCredential = await exchangePairing(address, fingerprint, await takePairingCode(app));
    startedMcpCount++; connection = await connectDesktopQuestionClient(address, fingerprint, planCredential, "plan-review");
    const focus = async () => {
      const original = await app!.browserWindow(page!);
      try {
        await original.evaluate(window => {window.show(); window.focus();});
        await expect.poll(() => original.evaluate(window => window.isFocused()), {timeout: 5000}).toBe(true);
      } finally {await original.dispose();}
    };
    await qualifyPublicationApprovals(page, desktopAssetToolCaller(connection.client), scope, focus, checkpoint, facts);
    checkpoint("feature-assertions-complete");
    passed = true;
  } catch (error) {
    failure = desktopQuestionFailure(error);
    if (page) try {
      const ui = await page.evaluate(() => ({visible: document.visibilityState === "visible", focused: document.hasFocus(),
        openButtons: document.querySelectorAll('[aria-label="Open AI assistant"]').length,
        closeButtons: document.querySelectorAll('[aria-label="Close AI assistant"]').length,
        drawers: document.querySelectorAll('.ui-assistant-drawer').length,
        questionForms: document.querySelectorAll('.ui-assistant-question form').length,
        modals: document.querySelectorAll('[aria-modal="true"]').length}));
      writeFileSync(info.outputPath("desktop-question-ui-failure.json"), JSON.stringify({source, stage, ui}) + "\n");
    } catch { /* No DOM content or payload is collected. */ }
  }
  finally {
    if (rendererClockChanged && page) try {await page.clock.setSystemTime(Date.now());}
    catch (error) {cleanupFailed = true; failure ??= desktopQuestionFailure(error);}
    if (page) try {await page.evaluate(() => (window as typeof window & {__aisbQuestionUuidRestore?: () => void}).__aisbQuestionUuidRestore?.());} catch { /* Original cleanup still required. */ }
    if (connection) try {if (await connection.close()) closedMcpCount++;} catch (error) {cleanupFailed = true; if (!failure) stage = "cleanup-mcp"; failure ??= desktopQuestionFailure(error);}
    facts.mcp_native_exit = startedMcpCount > 0 && startedMcpCount === closedMcpCount;
    if (closeProfile) try {
      const closed = await closeProfile(); facts.original_app_closed = closed.originalAppClosed;
      facts.original_native_exit = closed.originalNativeExitConfirmed && closed.nativeObserverClosed; facts.fresh_profile_removed = closed.freshProfileRemoved;
    } catch (error) {cleanupFailed = true; if (!failure) stage = "cleanup-app"; failure ??= desktopQuestionFailure(error);}
    else if (app) {try {await app.close();} catch { /* No native exit or deletion proof. */ } cleanupFailed = true;}
    const qualified = passed && !cleanupFailed && DESKTOP_QUESTION_FACTS.every(key => facts[key] === true);
    const report = desktopQuestionReport(source, stage, qualified, facts, qualified ? undefined : failure);
    writeFileSync(info.outputPath("desktop-question-workflow.json"), JSON.stringify(report) + "\n");
    await info.attach("desktop-question-workflow", {body: JSON.stringify(report), contentType: "application/json"});
    assert.ok(qualified, `Desktop question journey failed at ${stage}; inspect the bounded report.`);
  }
}
