import assert from "node:assert/strict";
import {expect, type Page} from "@playwright/test";
import type {ElectronApplication} from "playwright";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, readHeadlessPlanStepRequest} from "../../../../../modules/contracts/headless";
import {assetValue, callAssetFeatureTool} from "../headless-asset-workflow-journey";
import {openDesktopImagePlanReview} from "../headless-image-host-profile";
import {refuseDesktopImagePlanStep} from "../headless-image-workflow-journey";
import {connectDesktopQuestionClient} from "../desktop-question-workflow-profile";
import {exerciseTrainingPortfolioWorkflow} from "../../headless-model-hosts/headless-training-portfolio-observation";
import type {PublicModelHostStage} from "../../headless-model-hosts/public-model-host-inputs";
import {exchangePairing, installPairingDialogDriver, takePairingCode} from "./headless-desktop-fixture";

interface TrainingCase {
  readonly app: ElectronApplication;
  readonly page: Page;
  readonly fixture: {workspaceId: string; modelRecordId: string;
    dataset: {datasetId: string; versionId: string; versionDigest: string}};
  readonly phase: (stage: PublicModelHostStage) => void;
  readonly facts: {observations: number; progressObservations: number};
  readonly ownedControllerCount: () => Promise<number>;
}

/** Call only inside the independently admitted packaged Desktop Tiny run.
 * Mutations use the original maintained client and the real two-part approval UI. */
export async function exercisePackagedTrainingPortfolio({app, page, fixture, phase, facts, ownedControllerCount}: TrainingCase) {
  const settings = async () => {
    const originalWindow = await app.browserWindow(page);
    try {
      await originalWindow.evaluate(window => {
        if (!window.isVisible()) throw Error("The original training test window is unavailable.");
        window.focus();
      });
      await expect.poll(() => originalWindow.evaluate(window => window.isFocused()), {timeout: 5_000}).toBe(true);
    } finally {
      await originalWindow.dispose();
    }
    await page.locator('button.ui-shell__settings-button[aria-label="Settings"]').click();
    await page.getByRole("heading", {name: "Settings", exact: true}).waitFor();
  };
  const connectorSettings = async () => {
    await settings();
    const section = page.getByRole("button", {name: "Local chat clients", exact: true});
    if (await section.getAttribute("aria-expanded") !== "true") await section.click();
    return page.getByRole("region", {name: "Local chat clients", exact: true});
  };
  phase("pair");
  const connector = await connectorSettings();
  await installPairingDialogDriver(app, true, "plan-review");
  await connector.getByRole("button", {name: "Pair a client that requests plan approval", exact: true}).click();
  await expect(connector.getByText("The local connector is on.", {exact: true})).toBeVisible();
  const address = await connector.getByText("Local address:").locator("code").innerText();
  const pin = await connector.getByText("Certificate fingerprint:").locator("code").innerText();
  const credential = await exchangePairing(address, pin, await takePairingCode(app));
  const connection = await connectDesktopQuestionClient(address, pin, credential, "plan-review");
  const wire = (name: string, args: Record<string, unknown>) => callAssetFeatureTool(connection.client, name, args);
  let outcome: Awaited<ReturnType<typeof exerciseTrainingPortfolioWorkflow>>;
  try {
    outcome = await exerciseTrainingPortfolioWorkflow({
      ...fixture, facts, phase,
      async call(name, args) {return assetValue(await wire(name, args));},
      async approve(fingerprint, kind) {
        await openDesktopImagePlanReview(page, fingerprint, settings);
        const dialog = page.getByRole("dialog", {name: "Review plan requests", exact: true});
        const whole = kind === "training";
        await dialog.getByRole("radio", {name: whole ? "Approve all listed changes" : "Approve each change separately", exact: true}).check();
        await dialog.getByRole("button", {name: whole ? "Approve all changes" : "Approve change 1", exact: true}).click();
      },
    }, {
      approvalMode: kind => kind === "training" ? "whole-plan" : "each-change",
      async callBeforeApproval(name, args) {
        assert.equal(name, "aisb_run_approved_build_step");
        assert.ok(isHeadlessHostIncarnationId(args.hostIncarnationId));
        const request = readHeadlessPlanStepRequest({version: HEADLESS_CONTRACT_VERSION, operation: "plan.run-step", input: args}, args.hostIncarnationId);
        assert.ok(request.ok);
        const before = await ownedControllerCount();
        assert.equal(before, facts.observations === 0 ? 0 : 1, "Original training controller observation is unavailable.");
        await refuseDesktopImagePlanStep(address, pin, credential, request.request);
        assert.equal(await ownedControllerCount(), before, "An approval refusal changed original controller ownership.");
        return {ok: false, code: "headless.forbidden"};
      },
      callAfterWithdrawal: wire,
      async withdraw() {
        const dialog = page.getByRole("dialog", {name: "Review plan requests", exact: true});
        if (await dialog.isVisible()) await dialog.getByRole("button", {name: "Close plan review", exact: true}).click();
        await dialog.waitFor({state: "hidden"});
        const connector = await connectorSettings();
        const row = connector.getByRole("listitem").filter({hasText: "Read and request plan approval"});
        await expect(row).toHaveCount(1);
        await row.getByRole("button", {name: /^Remove access for client /}).click();
        await expect(row).toHaveCount(0);
      },
    });
  } finally {
    assert.equal(await connection.close(), true, "Original Desktop MCP retirement was not observed.");
  }
  return {...outcome, originalMcpClosed: true as const};
}
