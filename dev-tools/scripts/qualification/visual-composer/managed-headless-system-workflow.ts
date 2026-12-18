import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {lstatSync, realpathSync} from "node:fs";
import {writeFile} from "node:fs/promises";
import path from "node:path";
import {spawnSync} from "node:child_process";
import {isDeepStrictEqual} from "node:util";
import {Client} from "@modelcontextprotocol/client";
import {StdioClientTransport} from "@modelcontextprotocol/client/stdio";
import {chromium, expect, type Browser} from "@playwright/test";
import {readHeadlessWindowResult, readUiControlLeaseTarget, sameUiControlLease,
  type HeadlessWindowResult, type UiControlLeaseTarget} from "../../../../modules/contracts/headless";
import type {SystemBuilderRevision} from "../../../../modules/contracts/system-builder";
import {readStrictPassiveRecord} from "../../../../modules/contracts/shared";
import {copyHeadlessAssetPlanningData} from "../../../../modules/application/use-cases/asset/headless-asset-planning-data";
import {startManagedReferenceHost} from "./managed-reference-host";
import {createManagedSystemProgress, ManagedSystemProgressBudgetError} from "./managed-system-progress";
import {readManagedReferenceHttpFailure} from "./managed-reference-http-error";
import {createManagedSystemContextDiagnostics, ManagedSystemContextShapeError} from "./managed-system-context-observation";
import {switchFunctionalWorkspace} from "./e2e/functional-host-common";
import {AssetWorkflowDiagnosticError, assetApprovalUi, assetObject, assetValue, assertAssetDenied,
  callAssetFeatureTool, type AssetScope, type AssetToolCall} from "./headless-asset-workflow-journey";
import {runFormSystemBuildingJourney, runModelSystemBuildingJourney, runModelSystemLifecycleJourney, readSystemLifecycle, observeSystemState, SystemWorkflowObservationError, SYSTEM_MUTATION_BUTTON_NAME,
  SYSTEM_WORKFLOW_REQUESTS, type SystemPreparationObservation} from "./headless-system-workflow-journey";

import {PRETRAINED_SYSTEM_MODEL_RECORD} from "./headless-pretrained-system-fixture";
import {createSystemPortfolioObservation, isClosedPortfolioReadUnavailable, PORTFOLIO_FORM_NAME,
  systemPortfolioMetricsWithinPolicy} from "./headless-system-portfolio";
import {readOwnedPortfolioMemory} from "./headless-portfolio-observations";

let currentStage = "not-started";

export function readManagedSystemWorkflowCase(value: unknown = "form"): "form" | "pretrained-model" {
  assert.ok(value === "form" || value === "pretrained-model", "A fixed Managed System case is required.");
  return value;
}


const readinessIds = ["saved", "active", "current", "valid", "implementations"] as const;
/** Original user readiness, reduced to fixed public facts. Labels/messages and
 * source identifiers never enter the diagnostic projection. */
export function normalSystemReadiness(raw: unknown, expected: {systemId: string; revisionId: string}) {
  const value = readStrictPassiveRecord(copyHeadlessAssetPlanningData(raw),
    ["systemId", "systemRevisionId", "systemName", "revisionNumber", "targetLabel", "status", "checks"]);
  assert.equal(value.systemId, expected.systemId); assert.equal(value.systemRevisionId, expected.revisionId);
  assert.ok(value.status === "ready" || value.status === "blocked");
  assert.ok(Array.isArray(value.checks) && value.checks.length === 5);
  const checks = value.checks.map(rawCheck => {
    const check = readStrictPassiveRecord(rawCheck, ["id", "label", "status", "message"]);
    assert.ok(readinessIds.includes(check.id as typeof readinessIds[number]));
    assert.ok(check.status === "passed" || check.status === "blocked");
    return {id: check.id as typeof readinessIds[number], status: check.status as "passed" | "blocked"};
  });
  assert.equal(new Set(checks.map(check => check.id)).size, 5);
  assert.equal(value.status === "ready", checks.every(check => check.status === "passed"));
  return {ready: value.status === "ready", checks};
}

/** Finite response facts only; no body, source, values, identifiers or message. */
export function normalSystemDataStatus(status: unknown, ok: unknown) {
  assert.ok(Number.isSafeInteger(status) && Number(status) >= 100 && Number(status) <= 599);
  assert.equal(typeof ok, "boolean"); return {status: status as number, ok: ok as boolean};
}

/** Numeric diagnostics only. Never inspect a request, reply or thrown value. */
export async function measureManagedSystemStep<T>(run: () => Promise<T>, times: number[],
  now: () => number = () => performance.now()): Promise<T> {
  const clock = () => {
    const value = now(); assert.ok(Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER);
    return value;
  };
  const start = clock();
  try {return await run();}
  finally {
    const elapsed = clock() - start; assert.ok(elapsed >= 0 && elapsed <= 900_000);
    // A diagnostic limit cannot prevent the original operation from running.
    // Retain the final response even after approval/replay probes fill the tail.
    if (times.length >= 64) times.splice(0, times.length - 63);
    times.push(Math.round(elapsed));
  }
}

type WindowRenewalFailure = "qualification.window-renewal-shape" | "qualification.window-renewal-ended" |
  "qualification.window-renewal-missing-lease" | "qualification.window-renewal-target-mismatch";
export class ManagedSystemWindowRenewalError extends Error {
  constructor(readonly code: WindowRenewalFailure) {
    super("The original Managed saved-view renewal did not confirm the same active lease.");
    this.name = "ManagedSystemWindowRenewalError";
  }
}

export function assertManagedSystemWindowRenewal(raw: unknown, expectedLease: UiControlLeaseTarget): void {
  let parsed: HeadlessWindowResult | undefined;
  try {
    const captured = copyHeadlessAssetPlanningData(raw);
    parsed = readHeadlessWindowResult(captured);
    if (!isDeepStrictEqual(captured, parsed)) parsed = undefined;
  } catch { /* Active or oversized values are malformed. */ }
  if (!parsed) throw new ManagedSystemWindowRenewalError("qualification.window-renewal-shape");
  if (!parsed.ok) throw new AssetWorkflowDiagnosticError(parsed.code, {receivedOk: false, denialShapeValid: true});
  if (parsed.value.kind === "ended") throw new ManagedSystemWindowRenewalError("qualification.window-renewal-ended");
  if (parsed.value.kind !== "request") throw new ManagedSystemWindowRenewalError("qualification.window-renewal-shape");
  if (!parsed.value.lease) throw new ManagedSystemWindowRenewalError("qualification.window-renewal-missing-lease");
  if (!sameUiControlLease(parsed.value.lease, expectedLease))
    throw new ManagedSystemWindowRenewalError("qualification.window-renewal-target-mismatch");
}

/** Original server/PostgreSQL/MCP/browser qualification. Form is the default;
 * the separate Model case uses verified installed files. Runtime capability
 * still comes from the controlled no-weight worker: no inference or quality claim. */
export async function qualifyManagedSystemWorkflow(selectedCase: "form" | "pretrained-model" = "form", assetPortfolio = false) {
  const workflowCase = readManagedSystemWorkflowCase(selectedCase);
  assert.equal(process.platform, "win32");
  if (assetPortfolio) {
    assert.equal(workflowCase, "form");
    assert.deepEqual(process.argv.slice(2), ["managed", "--repeat"]);
  } else assert.equal(process.argv.length, 2);
  const observation = assetPortfolio ? createSystemPortfolioObservation() : undefined;
  const formName = assetPortfolio ? PORTFOLIO_FORM_NAME : SYSTEM_WORKFLOW_REQUESTS.form.name;
  const startedAfter = Date.now();
  const started = performance.now();
  let stage = "build", passed = false, cleanupFailed = false;
  currentStage = stage;
  let failureKind: "assertion" | "execution-error" | undefined;
  let failureCode: string | undefined;
  let failureMetadata: {received_ok: boolean | null; denial_shape_valid: boolean | null; tool_code: number | string | null} | undefined;
  let browser: Browser | undefined;
  let fixture: Awaited<ReturnType<typeof startManagedReferenceHost>> | undefined;
  let database: {database_reference: string} | undefined;
  let databaseOperator: typeof import("./managed-reference-database.mjs") | undefined;
  let progress: ReturnType<typeof createManagedSystemProgress> | undefined;
  const clients: Client[] = [], evidence: Record<string, boolean> = {};
  const stepResponseTimes: number[] = [];
  const windowRenewalTimes: number[] = [];
  const contextDiagnostics = createManagedSystemContextDiagnostics();
  const preparations: SystemPreparationObservation[] = [];
  const dataReads: ({operation: "create" | "verify"} & ReturnType<typeof normalSystemDataStatus>)[] = [];
  const readiness: {lane: "system-metadata" | "build-metadata" | "normal-api"; ok: boolean; code?: string;
    ready?: boolean; checks?: ReturnType<typeof normalSystemReadiness>["checks"]}[] = [];
  const observeReadiness = (value: typeof readiness[number]) => {readiness.push(value); if (readiness.length > 16) readiness.shift();};
  const observePreparation = (value: SystemPreparationObservation) => {
    preparations.push(value); if (preparations.length > 32) preparations.shift();
  };
  const report = (value: string) => {
    stage = value; currentStage = value;
    progress?.record(value, stepResponseTimes, evidence); progress?.beforeDispatch();
  };
  try {
    const npm = [process.env.npm_execpath, path.join(path.dirname(process.execPath), "node_modules/npm/bin/npm-cli.js"),
      process.env.ProgramFiles && path.join(process.env.ProgramFiles, "nodejs/node_modules/npm/bin/npm-cli.js")]
      .find(value => {try {return !!value && path.isAbsolute(value) && path.basename(value) === "npm-cli.js" &&
        lstatSync(value).isFile() && realpathSync(value) === path.resolve(value);} catch {return false;}});
    assert.ok(npm);
    const built = spawnSync(process.execPath, [npm, "run", "build:thin-client"], {
      cwd: process.cwd(), env: process.env, windowsHide: true, stdio: "ignore", timeout: 180_000});
    assert.ok(!built.error && built.status === 0, "The current thin-client build must pass.");
    for (const key of ["DOCKER_CONTEXT", "DOCKER_TLS_VERIFY", "DOCKER_CERT_PATH"]) delete process.env[key];
    process.env.DOCKER_HOST = "npipe:////./pipe/dockerDesktopLinuxEngine";
    report("database"); databaseOperator = await import("./managed-reference-database.mjs");
    database = await databaseOperator.acquireDatabase(process.cwd());
    report("host"); fixture = await startManagedReferenceHost(database.database_reference, {
      headlessAgent: true, headlessBrowser: true, headlessPlanReview: true, headlessBrowserPresentation: true,
      headlessMembershipLoss: true, headlessAssetWorkflow: true, headlessSystemWorkflow: true,
      headlessSystemPortfolio: assetPortfolio,
      headlessPretrainedSystem: workflowCase === "pretrained-model"});
    progress = createManagedSystemProgress(process.cwd(), fixture.runRoot, fixture.sourceRevision, started);
    progress.record(stage, stepResponseTimes, evidence); progress.beforeDispatch();
    const {agent, organizationId, serverOrigin} = fixture;
    assert.ok(agent?.planReview && "browserPin" in fixture && fixture.frontendOrigin === serverOrigin);
    const origin = new URL(serverOrigin).origin, auth = {token: agent.browser, organizationId};
    report("workspace");
    const workspace = await fixture.request("/api/workspaces", {...auth, method: "POST", body: {
      command: {displayName: "Synthetic Managed System workflow"}, selectAfterCreate: true}});
    assert.equal(workspace.status, 201); const workspaceId = workspace.body.value.workspace.workspaceId;
    const other = await fixture.request("/api/workspaces", {...auth, method: "POST", body: {
      command: {displayName: "Separate System workspace"}, selectAfterCreate: false}});
    assert.equal(other.status, 201); const otherWorkspaceId = other.body.value.workspace.workspaceId;
    report("browser");
    browser = await chromium.launch({channel: "chrome", headless: true,
      args: [`--ignore-certificate-errors-spki-list=${fixture.browserPin}`]});
    const context = await browser.newContext({viewport: {width: 1280, height: 900}, acceptDownloads: false, serviceWorkers: "block"});
    await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await context.addInitScript(({origin, token}) => {
      if (location.origin === origin) localStorage.setItem("ai-system-builder.paired-device-token", token);
    }, {origin, token: agent.browser});
    const page = await context.newPage(); page.setDefaultTimeout(10_000);
    await page.goto(`${origin}/systems`, {waitUntil: "domcontentloaded", timeout: 20_000});
    await page.getByRole("heading", {name: "Systems", exact: true}).waitFor({timeout: 20_000});
    await switchFunctionalWorkspace(page, workspaceId);
    const connect = async (credential: string, purpose: "plan-review" | "presentation", selectedOrganization: string = organizationId) => {
      const client = new Client({name: "managed-system-workflow-qualification", version: "1.0.0"}); clients.push(client);
      await client.connect(new StdioClientTransport({command: process.execPath,
        args: ["--import", "tsx", path.resolve("modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts")],
        env: {AISB_HEADLESS_MODE: "managed", AISB_HEADLESS_MANAGED_ORIGIN: origin,
          AISB_HEADLESS_MANAGED_CREDENTIAL: credential, AISB_HEADLESS_MANAGED_ORGANIZATION_ID: selectedOrganization,
          AISB_HEADLESS_MANAGED_WORKSPACE_ID: workspaceId, NODE_EXTRA_CA_CERTS: agent.caFile,
          NODE_OPTIONS: "--preserve-symlinks --preserve-symlinks-main", TSX_DISABLE_CACHE: "1",
          ...(purpose === "plan-review" ? {AISB_HEADLESS_ENABLE_PLAN_REVIEW: "1"} : {
            AISB_HEADLESS_ENABLE_MANAGED_CONSENT: "1", AISB_HEADLESS_ENABLE_MANAGED_PRESENTATION: "1"})},
        stderr: "ignore", maxBufferSize: 256 * 1024}));
      const invoke: AssetToolCall = (name, input = {}) => {
        const run = () => {
          progress!.beforeDispatch();
          return callAssetFeatureTool(client, name, input,
            name === "aisb_read_system" && (Object.hasOwn(input, "designChange") || Object.hasOwn(input, "buildRequest")) ? 14_000 : 8_000);
        };
        return name === "aisb_run_approved_build_step" ? measureManagedSystemStep(run, stepResponseTimes) : run();
      };
      return {client, call: observation?.wrap(invoke, "action") ?? invoke, poll: observation?.wrap(invoke, "poll") ?? invoke};
    };
    const {client: planClient, call, poll} = await connect(agent.planReview, "plan-review");
    const {call: present, poll: pollPresentation} = await connect(agent.access, "presentation");
    const ui = assetApprovalUi(page, value => report(`approval.${value}`));
    // Match normal app setup, using the original authenticated feature owner.
    // Pure MCP preparation must never initialize implementations as a read effect.
    report("trusted-built-in-feature-setup");
    const library = await fixture.request(`/api/asset-implementations/releases?${new URLSearchParams({workspaceId})}`, auth);
    assert.equal(library.status, 200); assert.equal(library.body.ok, true);
    assert.ok(Array.isArray(library.body.value) && library.body.value.some((release: {
      status: string; trustLevel: string; revoked: boolean; definitionRef: {id: string};
    }) => release.status === "published" && release.trustLevel === "system-trusted" && release.revoked === false &&
      typeof release.definitionRef?.id === "string" && release.definitionRef.id.startsWith("builtin.")));
    evidence.trusted_builtins_initialized_through_original_authenticated_feature = true;
    const scope = {hostIncarnationId: assetValue(await call("aisb_host_describe")).hostIncarnationId, workspaceId} as AssetScope;
    const readRevision = async (reference: {systemId: string; revisionId: string}): Promise<SystemBuilderRevision> => {
      const result = await fixture!.request(`/api/systems/revision?${new URLSearchParams({workspaceId, ...reference})}`, auth);
      assert.equal(result.status, 200); assert.equal(result.body.ok, true);
      const value: SystemBuilderRevision = result.body.value;
      assert.equal(value.systemId, reference.systemId); assert.equal(value.revisionId, reference.revisionId);
      assert.equal(value.targetWorkspaceId, workspaceId); return value;
    };
    const recordId = `retention-${randomUUID()}`, values = {title: "Synthetic retained service request", amount: 125,
      status: "submitted", dueDate: "2026-12-05"};
    const exerciseRetainedData = async (phase: "create" | "verify", releaseId: string) => {
      report(`retained-record-${phase}`); const input = {workspaceId, releaseId, entityType: "service-request", recordId};
      const result = phase === "create" ? await fixture!.request("/api/systems/data/records/create", {
        ...auth, method: "POST", body: {...input, values}}) : await fixture!.request(`/api/systems/data/record?${new URLSearchParams(input)}`, auth);
      assert.ok(dataReads.length < 4); dataReads.push({operation: phase, ...normalSystemDataStatus(result.status, result.body.ok)});
      assert.equal(result.status, 200); assert.equal(result.body.ok, true);
      assert.equal(result.body.value.recordId, recordId); assert.equal(result.body.value.releaseId, releaseId);
      assert.equal(result.body.value.targetWorkspaceId, workspaceId); assert.deepEqual(result.body.value.values, values);
    };
    const inspectBuildReadiness = async (reference: {systemId: string; revisionId: string; recordRevision: number}) => {
      let ready = true;
      for (const kind of ["system", "build-preparation"] as const) {
        const lane = kind === "system" ? "system-metadata" : "build-metadata";
        let passiveReadUnavailable = false;
        const observePassiveRead: AssetToolCall = async (name, args) => {
          const reply = await call(name, args);
          passiveReadUnavailable = isClosedPortfolioReadUnavailable(reply);
          return reply;
        };
        try {
          const read = assetPortfolio && kind === "build-preparation" ? observePassiveRead : call;
          const value = await readSystemLifecycle(read, scope, {kind, systemId: reference.systemId as never, revisionId: reference.revisionId as never});
          if (value.kind === "system") {
            assert.equal(value.recordRevision, reference.recordRevision); assert.equal(value.isCurrentRevision, true);
            observeReadiness({lane, ok: true});
          } else {
            assert.ok(value.kind === "build-preparation");
            observeReadiness({lane, ok: true, ready: value.ready, checks: [...value.checks]}); ready &&= value.ready;
          }
        } catch (error) {
          const code = error instanceof AssetWorkflowDiagnosticError ? error.code : "qualification.decode-failed";
          observeReadiness({lane, ok: false, code});
          if (code === "headless.forbidden" || code === "headless.host-changed") throw error;
          // The exact build draft is independently validated and still needs approval.
          // Unavailable optional metadata grants no authority or readiness.
          if (passiveReadUnavailable && code === "headless.unavailable") evidence.portfolio_passive_build_read_unavailable = true;
          else ready = false;
        }
      }
      try {
        const result = await fixture!.request(`/api/systems/builds/preparation?${new URLSearchParams({workspaceId,
          systemId: reference.systemId, systemRevisionId: reference.revisionId})}`, auth);
        assert.equal(result.status, 200); assert.equal(result.body.ok, true);
        const facts = normalSystemReadiness(result.body.value, reference);
        observeReadiness({lane: "normal-api", ok: true, ...facts}); ready &&= facts.ready;
      } catch {observeReadiness({lane: "normal-api", ok: false, code: "qualification.normal-api-unavailable"}); ready = false;}
      assert.ok(ready, "Original exact-source readiness must pass before a build is requested.");
    };
    const workflow = {call, scope, ui, readRevision, exerciseRetainedData, formDataRole: "operator" as const,
      stage: report, evidence, observePreparation, inspectBuildReadiness};
    if (workflowCase === "pretrained-model") {
      report("pretrained-model-input");
      assert.ok(fixture.seedPretrainedSystemModel);
      await fixture.seedPretrainedSystemModel(workspaceId);
      await assert.rejects(fixture.seedPretrainedSystemModel(workspaceId));
      assert.equal(fixture.report.checks.pinned_pretrained_system_input_verified, true);
      assert.equal(fixture.report.checks.pretrained_installed_model_seeded_once, true);
      evidence.pinned_local_model_files_and_one_use_installed_input_verified = true;
      const model = await runModelSystemBuildingJourney({...workflow, modelRecordId: PRETRAINED_SYSTEM_MODEL_RECORD});
      await runModelSystemLifecycleJourney({...workflow, modelRecordId: PRETRAINED_SYSTEM_MODEL_RECORD}, model);
      report("model-workspace-isolation");
      assertAssetDenied(await call("aisb_read_system", {...scope, workspaceId: otherWorkspaceId, systemId: model.conversation.systemId}),
        ["headless.not-found", "headless.forbidden"]);
      const {call: foreign} = await connect(agent.planReview, "plan-review", "qualification.foreign");
      assertAssetDenied(await foreign("aisb_host_describe"), ["headless.forbidden", "headless.unavailable"]);
      evidence.other_workspace_and_organization_refused = true;
      passed = true;
    } else {
      const result = await runFormSystemBuildingJourney(observation ? {...workflow, portfolio: {
        foreignWorkspaceId: otherWorkspaceId, poll,
        async readReleaseInventory(workspaceId) {
          observation.action();
          const response = await fixture!.request(`/api/systems/releases?${new URLSearchParams({workspaceId})}`, auth);
          assert.equal(response.status, 200);
          assert.equal(response.body.ok, true);
          return response.body.value;
        },
      }} : workflow);
      report("workspace-isolation");
      assertAssetDenied(await call("aisb_read_system", {...scope, workspaceId: otherWorkspaceId, systemId: result.form.systemId}),
        ["headless.not-found", "headless.forbidden"]);
      const {call: foreign} = await connect(agent.planReview, "plan-review", "qualification.foreign");
      assertAssetDenied(await foreign("aisb_host_describe"), ["headless.forbidden", "headless.unavailable"]);
      evidence.other_workspace_and_organization_refused = true;
      progress.beforeDispatch();
      observation?.action();
      const rollback = await planClient.callTool({name: "aisb_read_system", arguments: {...scope, operationRequest: {
        releaseId: result.firstRelease.releaseId, action: "rollback", expectedRevision: "not-installed", idempotencyKey: randomUUID()}}}, {timeout: 8000});
      assert.equal(rollback.isError, true); evidence.unsupported_rollback_refused = true;
      report("window-consent");
      const windows = await observeSystemState(async () => {
        const value = assetValue(await pollPresentation("aisb_list_windows", scope));
        return Array.isArray(value.windows) && value.windows.length === 1 ? value.windows : undefined;
      });
      const requested = assetValue(await present("aisb_request_window", {target: windows[0], requestKey: randomUUID(), taskId: randomUUID()}));
      const windowTarget = assetObject(requested.request).target;
      await page.getByRole("dialog", {name: "Automation takeover request", exact: true})
        .getByRole("button", {name: "Accept automation takeover", exact: true}).click();
      const lease = await observeSystemState(async () => readUiControlLeaseTarget(
        assetValue(await pollPresentation("aisb_window_status", {target: windowTarget})).lease));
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
      for (const [index, item] of intents.entries()) {
        const prefix = `saved-browser-view-${index + 1}`;
        report(`${prefix}-renew`);
        const renewal = await measureManagedSystemStep(() => present("aisb_renew_window", {target: lease}), windowRenewalTimes);
        assertManagedSystemWindowRenewal(renewal, lease);
        const command = {target: lease, commandId: randomUUID(), intent: item.intent};
        report(`${prefix}-present`);
        assert.equal(assetObject(assetValue(await present("aisb_present_in_window", command)).receipt).commandId, command.commandId);
        const surface = page.locator('[aria-label="Saved view shown by automation"]:not([hidden])');
        report(`${prefix}-visible`);
        await expect(surface.getByRole("heading", {name: `${item.title}: ${formName}`, exact: true})).toBeVisible();
        report(`${prefix}-source`);
        await expect(surface).toContainText(index < 3 ? source.revisionId : historical.revisionId);
        report(`${prefix}-readonly`);
        await expect(surface.getByRole("button", {name: SYSTEM_MUTATION_BUTTON_NAME})).toHaveCount(0);
        if (index === 4) await expect(surface.getByRole("list", {name: "Saved test cases", exact: true}).getByRole("listitem")).toHaveCount(8);
        report(`${prefix}-context`);
        await observeSystemState(async () => contextDiagnostics.read(await pollPresentation("aisb_window_context", {target: lease}), item.intent, index + 1));
        report(`${prefix}-replay`);
        assert.equal(assetValue(await present("aisb_present_in_window", command)).duplicate, true);
        evidence[`exact_saved_browser_view_${index + 1}`] = true;
      }
      report("window-revocation");
      await page.getByRole("button", {name: "Revoke automation takeover", exact: true}).click();
      await observeSystemState(async () => assetValue(await pollPresentation("aisb_window_status", {target: windowTarget})).kind === "ended" ? true : undefined);
      assertAssetDenied(await present("aisb_present_in_window", {target: lease, commandId: randomUUID(), intent: intents[0]!.intent}), ["headless.forbidden"]);
      assert.equal((await readSystemLifecycle(call, scope, {kind: "build", buildId: result.firstBuild.buildId})).kind, "build");
      assert.equal((await readRevision(result.form)).revisionId, result.form.revisionId);
      evidence.window_revocation_preserved_independent_backend_work = true;
      report("membership-loss"); assert.ok(agent.setSyntheticMembershipSuspended);
      await agent.setSyntheticMembershipSuspended(true);
      try {assertAssetDenied(await call("aisb_read_system", {...scope, systemId: result.form.systemId}), ["headless.forbidden", "headless.unavailable"]);}
      finally {await agent.setSyntheticMembershipSuspended(false);}
      evidence.current_membership_withdrawal_refused = true;
      report("membership-restoration");
      assert.equal((await readRevision(result.form)).revisionId, result.form.revisionId);
      const restored = assetValue(await call("aisb_read_system", {...scope, systemId: result.form.systemId}));
      assert.equal(restored.currentRevisionId, result.form.revisionId);
      const {call: independent} = await connect(agent.access, "presentation");
      const successor = assetValue(await independent("aisb_host_describe"));
      assert.equal(successor.hostIncarnationId, scope.hostIncarnationId);
      const original = assetValue(await independent("aisb_read_system", {...scope, systemId: result.form.systemId}));
      assert.equal(original.currentRevisionId, result.form.revisionId);
      evidence.membership_restored_and_independent_saved_system_read = true;
      passed = true;
    }
  } catch (error) {
    failureKind = error instanceof assert.AssertionError ? "assertion" : "execution-error";
    failureCode = error instanceof AssetWorkflowDiagnosticError || error instanceof ManagedSystemProgressBudgetError ||
      error instanceof ManagedSystemContextShapeError || error instanceof ManagedSystemWindowRenewalError ||
      error instanceof SystemWorkflowObservationError ? error.code : readManagedReferenceHttpFailure(error);
    if (error instanceof AssetWorkflowDiagnosticError) failureMetadata = {
      received_ok: error.receivedOk, denial_shape_valid: error.denialShapeValid, tool_code: error.toolCode};
    throw error;
  } finally {
    const measured = observation?.finish();
    const peakHostMiB = observation ? await readOwnedPortfolioMemory(fixture?.ownedHostPid, startedAfter) : null;
    if (passed && measured && !systemPortfolioMetricsWithinPolicy("managed", measured, peakHostMiB)) {
      stage = "portfolio-measurements"; currentStage = stage;
      failureCode = "qualification.portfolio-measurements"; passed = false;
    }
    try {await browser?.close(); evidence.browser_closed = !!browser;} catch {cleanupFailed = true;}
    for (const client of clients.reverse()) {try {await client.close();} catch {cleanupFailed = true;}}
    evidence.sdk_clients_closed = clients.length > 0 && !cleanupFailed;
    try {await fixture?.stop(); evidence.original_host_closed = !!fixture;} catch {cleanupFailed = true;}
    if (observation) {
      evidence.portfolio_no_provider_requests = fixture?.report.checks.system_portfolio_no_provider_requests === true;
      if (passed && !evidence.portfolio_no_provider_requests) {
        stage = "portfolio-provider-transport"; currentStage = stage;
        failureCode = "qualification.portfolio-provider-transport"; passed = false;
      }
    }
    try {if (database) {assert.ok(databaseOperator); databaseOperator.stopDatabase(process.cwd(), database.database_reference);
      evidence.fresh_database_stopped = true;}} catch {cleanupFailed = true;}
    try {progress?.record(passed ? "cleanup" : "failed-cleanup", stepResponseTimes, evidence);} catch {cleanupFailed = true;}
    try {progress?.close();} catch {cleanupFailed = true;}
    const resultFile = assetPortfolio ? "managed-system-portfolio-evidence.json" : "managed-system-workflow-evidence.json";
    if (fixture) await writeFile(path.join(fixture.runRoot, resultFile), JSON.stringify({
      schema_version: "managed-system-workflow-v1", source_revision: fixture.sourceRevision, workflow_case: assetPortfolio ? "asset-portfolio" : workflowCase,
      status: passed && !cleanupFailed ? "passed" : "failed", stage, failure_kind: failureKind ?? null,
      failure_code: failureCode ?? null, failure_metadata: failureMetadata ?? null, cleanup_failed: cleanupFailed, evidence,
      preparations, readiness, data_reads: dataReads, step_response_times_ms: stepResponseTimes,
      context_observations: contextDiagnostics.snapshot(), window_renewal_response_times_ms: windowRenewalTimes,
      ...(measured ? {portfolio: {...measured, peakHostMiB}, model_started: false} : {}),
      model_execution: "not-qualified", parent_qualification: "not-asserted",
      registered_client_withdrawal: "separate-original-managed-asset-journey",
    }, null, 2) + "\n", {flag: "wx"});
  }
  assert.ok(passed && !cleanupFailed);
}
if (require.main === module) void qualifyManagedSystemWorkflow().then(() => {
  process.stdout.write('{"status":"passed","feature":"managed-system-workflow"}\n');
}).catch(() => {
  process.stderr.write(JSON.stringify({status: "failed", code: "managed-system-workflow.unqualified", stage: currentStage}) + "\n"); process.exitCode = 1;
});
