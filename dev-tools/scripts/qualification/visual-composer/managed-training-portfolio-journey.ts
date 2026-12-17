import assert from "node:assert/strict";
import {expect, type Page} from "@playwright/test";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId, MANAGED_HEADLESS_PLAN_STEP_PATH,
  readHeadlessPlanStepRequest} from "../../../../modules/contracts/headless";
import {exerciseTrainingPortfolioWorkflow} from "../headless-model-hosts/headless-training-portfolio-observation";
import type {PublicModelHostStage} from "../headless-model-hosts/public-model-host-inputs";
import {assetValue, type AssetToolCall} from "./headless-asset-workflow-journey";
import {assertImageHostRefusal} from "./headless-image-workflow-journey";
import type {startManagedReferenceHost} from "./managed-reference-host";
import {switchFunctionalWorkspace} from "./e2e/functional-host-common";

interface ManagedTrainingCase {
  readonly page: Page;
  readonly host: Awaited<ReturnType<typeof startManagedReferenceHost>>;
  readonly wire: AssetToolCall;
  readonly input: {workspaceId: string; modelRecordId: string;
    dataset: {datasetId: string; versionId: string; versionDigest: string}};
  readonly facts: {observations: number; progressObservations: number};
  readonly phase: (stage: PublicModelHostStage) => void;
}

/** Use the real Managed Settings dialog and the paired client's original plan.
 * The admitted outer fixture owns the browser, server, runtime and database. */
export async function exerciseManagedTrainingPortfolio({page, host, wire, input, facts, phase}: ManagedTrainingCase) {
  const {agent, organizationId, readTrainingController} = host;
  assert.ok(agent?.planReview && agent.setSyntheticMembershipSuspended && readTrainingController);
  assert.equal(new URL(page.url()).origin, host.serverOrigin);
  await switchFunctionalWorkspace(page, input.workspaceId);
  const dialog = page.getByRole("dialog", {name: "Review plan requests", exact: true});
  const closeReview = async () => {
    if (await dialog.isVisible()) await dialog.getByRole("button", {name: "Close plan review", exact: true}).click();
    await dialog.waitFor({state: "hidden"});
  };
  return exerciseTrainingPortfolioWorkflow({
    ...input, facts, phase,
    async call(name, args) {return assetValue(await wire(name, args));},
    async approve(fingerprint, kind) {
      assert.match(fingerprint, /^[a-f0-9]{64}$/);
      await closeReview();
      const heading = page.getByRole("heading", {name: "Settings", exact: true});
      if (!(await heading.isVisible())) await page.locator('button.ui-shell__settings-button[aria-label="Settings"]').click();
      await heading.waitFor();
      await page.getByRole("button", {name: "Review plan requests", exact: true}).click();
      await dialog.getByRole("button", {name: new RegExp("^Review request " + fingerprint.slice(0, 8) + " from Client ")}).click();
      await expect(dialog.getByRole("list", {name: "Requested changes", exact: true})).toBeVisible();
      await expect(dialog.getByRole("list", {name: "Permissions and limits", exact: true})).toBeVisible();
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
      const expected = facts.observations === 0 ? "not-started" : "closed";
      await expect.poll(readTrainingController, {timeout: 5_000}).toBe(expected);
      const reply = await host.request(MANAGED_HEADLESS_PLAN_STEP_PATH, {token: agent.planReview!, organizationId,
        method: "POST", body: request.request});
      assertImageHostRefusal({status: reply.status, body: reply.body});
      assert.equal(readTrainingController(), expected);
      return {ok: false, code: "headless.forbidden"};
    },
    callAfterWithdrawal: wire,
    async withdraw() {
      await closeReview();
      await agent.setSyntheticMembershipSuspended!(true);
    },
  });
}
