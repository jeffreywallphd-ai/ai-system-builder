import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {lstatSync, realpathSync} from "node:fs";
import {mkdir, writeFile} from "node:fs/promises";
import path from "node:path";
import {spawnSync} from "node:child_process";
import {isDeepStrictEqual} from "node:util";
import {Client} from "@modelcontextprotocol/client";
import {StdioClientTransport} from "@modelcontextprotocol/client/stdio";
import {chromium, expect, type Browser, type Page} from "@playwright/test";
import {startManagedReferenceHost} from "./managed-reference-host";
import {switchFunctionalWorkspace} from "./e2e/functional-host-common";
import type {SystemBuilderRevision} from "../../../../modules/contracts/system-builder";
import {MANAGED_BROWSER_DELIVERY_PATH, MANAGED_BROWSER_ASSET_CONTENTS_PATH, MANAGED_BROWSER_SYSTEM_CONTENTS_PATH,
  readUiPresentationPullResult} from "../../../../modules/contracts/headless";
import {AssetWorkflowDiagnosticError, assetApprovalUi, assetValue, assertAssetDenied, assertUnsupportedAssetExecutionRejected, callAssetFeatureTool, observeAssetState,
  runAssetAuthoringJourney} from "./headless-asset-workflow-journey";
import {SYSTEM_MUTATION_BUTTON_NAME} from "./headless-system-workflow-journey";

let stage = "not-started";
let diagnosticRunId: string | undefined;
function buildCurrentThinClient() {
  const candidates = [process.env.npm_execpath,
    path.join(path.dirname(process.execPath), "node_modules/npm/bin/npm-cli.js"),
    process.env.ProgramFiles ? path.join(process.env.ProgramFiles, "nodejs/node_modules/npm/bin/npm-cli.js") : undefined];
  const npm = candidates.find(value => {
    if (!value || !path.isAbsolute(value) || path.basename(value) !== "npm-cli.js") return false;
    try {return lstatSync(value).isFile() && realpathSync(value) === path.resolve(value);} catch {return false;}
  });
  assert.ok(npm);
  const built = spawnSync(process.execPath, [npm, "run", "build:thin-client"], {
    cwd: process.cwd(), env: process.env, windowsHide: true, stdio: "ignore", timeout: 180_000,
  });
  assert.ok(!built.error && built.status === 0, "The current thin-client build did not pass.");
}

/** Synthetic real host, PostgreSQL, official MCP and background browser. This
 * does not qualify Desktop, providers, executable trust, models or a parent. */
async function main() {
  assert.equal(process.argv.length, 2); assert.equal(process.platform, "win32");
  stage = "diagnostic-allocation";
  const diagnosticParent = path.resolve(".local-codex");
  assert.ok(lstatSync(diagnosticParent).isDirectory() && realpathSync(diagnosticParent) === diagnosticParent);
  diagnosticRunId = randomUUID();
  const diagnosticRoot = path.join(diagnosticParent, `managed-asset-workflow-${diagnosticRunId}`);
  await mkdir(diagnosticRoot, {recursive: false});
  for (const key of ["DOCKER_CONTEXT", "DOCKER_TLS_VERIFY", "DOCKER_CERT_PATH"]) delete process.env[key];
  process.env.DOCKER_HOST = "npipe:////./pipe/dockerDesktopLinuxEngine";
  const evidence: Record<string, boolean> = {};
  let passed = false, cleanupFailed = false;
  let failureKind: "assertion" | "execution-error" | undefined;
  let failureCode: string | undefined;
  let failureMetadata: {received_ok: boolean | null; denial_shape_valid: boolean | null; tool_code?: number | string | null} | undefined;
  let databaseOperator: typeof import("./managed-reference-database.mjs") | undefined;
  let database: {database_reference: string} | undefined;
  let fixture: Awaited<ReturnType<typeof startManagedReferenceHost>> | undefined;
  let browser: Browser | undefined;
  let currentPage: Page | undefined;
  const approvalHttp: {operation: "list" | "open" | "decide" | "other"; status: number}[] = [];
  const privateHttp: {lane: "pull" | "asset-contents" | "system-contents"; status: number;
    result_kind?: "command" | "terminal" | "empty" | "unavailable"}[] = [];
  const pendingObservations = new Set<Promise<void>>();
  const leaseObservations: {view: number; lease_present: boolean}[] = [];
  const clients: Client[] = [];
  try {
    stage = "database-operator"; databaseOperator = await import("./managed-reference-database.mjs");
    stage = "build"; buildCurrentThinClient();
    stage = "database"; database = await databaseOperator.acquireDatabase(process.cwd());
    stage = "host";
    fixture = await startManagedReferenceHost(database.database_reference,
      {headlessAgent: true, headlessBrowser: true, headlessBrowserPresentation: true,
        headlessPlanReview: true, headlessMembershipLoss: true, headlessAssetWorkflow: true});
    const {agent, organizationId, serverOrigin} = fixture;
    assert.ok(agent?.planReview && "browserPin" in fixture && fixture.frontendOrigin === serverOrigin);
    assert.match(fixture.browserPin, /^[A-Za-z0-9+/]{43}=$/);
    const origin = new URL(serverOrigin).origin, auth = {token: agent.browser, organizationId};
    stage = "workspace";
    const workspace = await fixture.request("/api/workspaces", {...auth, method: "POST",
      body: {command: {displayName: "Synthetic Asset workflow"}, selectAfterCreate: true}});
    assert.equal(workspace.status, 201);
    const workspaceId = workspace.body.value.workspace.workspaceId;
    const other = await fixture.request("/api/workspaces", {...auth, method: "POST",
      body: {command: {displayName: "Separate Asset workspace"}, selectAfterCreate: false}});
    assert.equal(other.status, 201);
    const otherWorkspaceId = other.body.value.workspace.workspaceId;
    const connect = async (credential: string, purpose: "plan-review" | "presentation" | "author", selectedOrganization: string = organizationId) => {
      const client = new Client({name: "managed-asset-workflow-qualification", version: "1.0.0"}); clients.push(client);
      await client.connect(new StdioClientTransport({command: process.execPath,
        args: ["--import", "tsx", path.resolve("modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts")],
        env: {AISB_HEADLESS_MODE: "managed", AISB_HEADLESS_MANAGED_ORIGIN: origin,
          AISB_HEADLESS_MANAGED_CREDENTIAL: credential, AISB_HEADLESS_MANAGED_ORGANIZATION_ID: selectedOrganization,
          AISB_HEADLESS_MANAGED_WORKSPACE_ID: workspaceId, NODE_EXTRA_CA_CERTS: agent.caFile,
          NODE_OPTIONS: "--preserve-symlinks --preserve-symlinks-main", TSX_DISABLE_CACHE: "1",
          ...(purpose === "plan-review" ? {AISB_HEADLESS_ENABLE_PLAN_REVIEW: "1"}
            : purpose === "author" ? {AISB_HEADLESS_ENABLE_AUTHORING: "1"}
            : {AISB_HEADLESS_ENABLE_MANAGED_CONSENT: "1", AISB_HEADLESS_ENABLE_MANAGED_PRESENTATION: "1"})},
        stderr: "ignore", maxBufferSize: 256 * 1024}));
      return {call: (name: string, input: Record<string, unknown> = {}) => callAssetFeatureTool(client, name, input),
        denyUnsupportedExecution: (scope: Parameters<typeof assertUnsupportedAssetExecutionRejected>[1], definitionRef: Parameters<typeof assertUnsupportedAssetExecutionRejected>[2]) =>
          assertUnsupportedAssetExecutionRejected(client, scope, definitionRef)};
    };
    stage = "browser";
    browser = await chromium.launch({channel: "chrome", headless: true,
      args: [`--ignore-certificate-errors-spki-list=${fixture.browserPin}`]});
    const context = await browser.newContext({viewport: {width: 1280, height: 900}, acceptDownloads: false, serviceWorkers: "block"});
    await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await context.addInitScript(({origin, token}) => {
      if (location.origin === origin) localStorage.setItem("ai-system-builder.paired-device-token", token);
    }, {origin, token: agent.browser});
    const page = await context.newPage(); currentPage = page; page.setDefaultTimeout(10_000);
    page.on("response", response => {
      const pathname = new URL(response.url()).pathname;
      const lane = pathname === MANAGED_BROWSER_DELIVERY_PATH ? "pull"
        : pathname === MANAGED_BROWSER_ASSET_CONTENTS_PATH ? "asset-contents"
        : pathname === MANAGED_BROWSER_SYSTEM_CONTENTS_PATH ? "system-contents" : undefined;
      if (lane) {
        const observation: typeof privateHttp[number] = {lane, status: response.status()};
        privateHttp.push(observation); if (privateHttp.length > 24) privateHttp.shift();
        // Observe only a small original pull envelope. Private contents bodies
        // are never read, and no URL, identifier or returned text is retained.
        const length = response.headers()["content-length"];
        if (lane === "pull" && length && /^\d{1,5}$/.test(length) && Number(length) <= 65_536 && pendingObservations.size < 4) {
          const pending = (async () => {
            try {
              const bytes = await response.body();
              if (bytes.length === Number(length)) observation.result_kind = readUiPresentationPullResult(JSON.parse(bytes.toString("utf8"))).status;
            } catch { /* A diagnostic failure cannot replace the original result. */ }
          })();
          pendingObservations.add(pending);
          void pending.finally(() => pendingObservations.delete(pending));
        }
      }
      if (!response.url().endsWith("/api/headless/browser/plan-approvals")) return;
      let operation: "list" | "open" | "decide" | "other" = "other";
      try {
        const value = response.request().postDataJSON()?.operation;
        if (value === "list" || value === "open" || value === "decide") operation = value;
      } catch { /* Keep only the fixed operation label and HTTP number. */ }
      approvalHttp.push({operation, status: response.status()});
      if (approvalHttp.length > 16) approvalHttp.shift();
    });
    await page.goto(`${origin}/systems`, {waitUntil: "domcontentloaded", timeout: 20_000});
    await page.getByRole("heading", {name: "Systems", exact: true}).waitFor({timeout: 20_000});
    stage = "selected-browser-workspace";
    await switchFunctionalWorkspace(page, workspaceId);
    evidence.expected_browser_workspace_committed = true;
    stage = "asset-client";
    const {call, denyUnsupportedExecution} = await connect(agent.planReview, "plan-review");
    const {call: authorCall} = await connect(agent.access, "author");
    const readRevision = async (reference: {systemId: string; revisionId: string}): Promise<SystemBuilderRevision> => {
      const query = new URLSearchParams({workspaceId, systemId: reference.systemId, revisionId: reference.revisionId});
      const result = await fixture!.request(`/api/systems/revision?${query}`, auth);
      assert.equal(result.status, 200); assert.equal(result.body.ok, true);
      const revision: SystemBuilderRevision = result.body.value;
      assert.equal(revision.systemId, reference.systemId); assert.equal(revision.revisionId, reference.revisionId);
      assert.equal(revision.targetWorkspaceId, workspaceId);
      assert.ok(Array.isArray(revision.instances) && revision.instances.length > 2 && revision.instances.length <= 512);
      assert.ok(Array.isArray(revision.bindings) && revision.bindings.length <= 1024);
      return revision;
    };
    const authoring = await runAssetAuthoringJourney({call, authorCall, readRevision, workspaceId,
      ui: assetApprovalUi(page, phase => {stage = `approval-ui.${phase}`;}),
      stage: value => {stage = value;}, evidence});
    const {scope, draftIntent, planIntent, draftReference} = authoring;
    stage = "workspace-isolation";
    assertAssetDenied(await call("aisb_asset_metadata", {...scope, workspaceId: otherWorkspaceId,
      selection: {kind: "draft-inputs", query: {kind: "studio-draft", draftId: draftReference.draftId}}}),
      ["headless.not-found", "headless.forbidden"]);
    evidence.other_workspace_draft_not_exposed = true;
    const {call: foreign} = await connect(agent.planReview, "plan-review", "qualification.foreign");
    assertAssetDenied(await foreign("aisb_asset_metadata", {...scope, selection: {kind: "list", limit: 1}}),
      ["headless.forbidden", "headless.unavailable"]);
    evidence.forged_organization_refused = true;
    stage = "unsupported-change";
    await denyUnsupportedExecution(scope, authoring.customRef);
    evidence.unsupported_executable_change_refused = true;
    stage = "window-consent";
    const {call: present} = await connect(agent.access, "presentation");
    assert.equal(assetValue(await present("aisb_host_describe")).hostIncarnationId, scope.hostIncarnationId);
    const windows = await observeAssetState(async () => {
      const value = assetValue(await present("aisb_list_windows", scope));
      return Array.isArray(value.windows) && value.windows.length === 1 ? value.windows : undefined;
    });
    const request = assetValue(await present("aisb_request_window", {target: windows[0], requestKey: randomUUID(), taskId: randomUUID()}));
    const target = assetValue({ok: true, value: request.request}).target;
    await page.getByRole("dialog", {name: "Automation takeover request", exact: true})
      .getByRole("button", {name: "Accept automation takeover", exact: true}).click();
    const lease = await observeAssetState(async () => {
      const result = assetValue(await present("aisb_window_status", {target})); return result.lease;
    });
    evidence.separate_window_consent = true;
    stage = "stale-draft";
    assertAssetDenied(await present("aisb_present_in_window", {target: lease, commandId: randomUUID(), intent: {
      ...draftIntent, assetTarget: {...draftIntent.assetTarget, expectedRevision: draftReference.revision + 100}}}), ["headless.forbidden"]);
    evidence.stale_draft_refused = true;
    for (const [index, intent] of [draftIntent, planIntent].entries()) {
      const prefix = index === 0 ? "exact-draft" : "exact-validation";
      stage = `${prefix}-lease`;
      const currentLease = assetValue(await present("aisb_window_status", {target}));
      leaseObservations.push({view: index + 1, lease_present: !!currentLease.lease});
      assert.ok(currentLease.lease);
      assert.equal((await present("aisb_renew_window", {target: lease})).ok, true);
      stage = `${prefix}-queue`;
      const command = {target: lease, commandId: randomUUID(), intent};
      const queued = assetValue(await present("aisb_present_in_window", command));
      assert.equal(assetValue({ok: true, value: queued.receipt}).commandId, command.commandId);
      const view = page.locator('[aria-label="Saved view shown by automation"]:not([hidden])');
      stage = `${prefix}-wrapper`;
      await view.waitFor();
      if (index === 0) {
        stage = `${prefix}-values`;
        const displayName = view.getByLabel("Display name", {exact: true});
        assert.equal(await displayName.inputValue(), "Synthetic review notice");
        assert.equal(await displayName.isDisabled(), true);
      } else {
        stage = `${prefix}-source-read`;
        const original = await readRevision(authoring.systemReference);
        stage = `${prefix}-heading`;
        const validation = view.getByRole("region", {name: "Saved System validation", exact: true});
        await expect(validation.getByRole("heading", {name: "Saved System validation: Synthetic source and review notice", exact: true})).toBeVisible();
        const details = validation.locator("dl").first();
        stage = `${prefix}-identity`;
        for (const [label, value] of [["System", original.systemId], ["Saved revision", original.revisionId],
          ["Components", original.instances.length], ["Connections", original.bindings.length]] as const) {
          const term = details.locator("dt").filter({hasText: new RegExp(`^${label}$`)});
          await expect(term).toHaveCount(1);
          await expect(term.locator("xpath=following-sibling::dd[1]")).toHaveText(String(value));
        }
        await expect(validation).toContainText("Execution readiness has not been checked.");
        stage = `${prefix}-rows`;
        const results = validation.getByRole("region", {name: "Saved validation results", exact: true});
        await expect(results.getByRole("listitem")).toHaveText(original.validationIssues.slice(0, 100)
          .map(issue => `${issue.severity} · ${issue.category} · ${issue.message}`));
        if (original.validationIssues.length === 0) await expect(results).toContainText(
          "No validation issues were recorded in this revision. Execution readiness remains unchecked.");
        if (original.validationIssues.length > 100) await expect(results).toContainText(
          `Showing the first 100 of ${original.validationIssues.length} saved results.`);
      }
      stage = `${prefix}-readonly`;
      assert.equal(await view.getByRole("button", {name: index === 0 ? /^(Save|Publish|Install|Run)( |$)/ : SYSTEM_MUTATION_BUTTON_NAME}).count(), 0);
      stage = `${prefix}-context`;
      await observeAssetState(async () => {
        const observed = await present("aisb_window_context", {target: lease});
        return isDeepStrictEqual(observed, {ok: true, value: {kind: "context", context: {view: index === 0 ? "asset" : "validation", ready: true,
          dirtyNavigationBlocked: false, selection: intent}}}) ? true : undefined;
      });
      stage = `${prefix}-replay`;
      assert.equal(assetValue(await present("aisb_present_in_window", command)).duplicate, true);
      evidence[index === 0 ? "exact_saved_draft_displayed" : "exact_saved_validation_displayed"] = true;
    }
    stage = "revoke";
    const revoke = page.getByRole("button", {name: "Revoke automation takeover", exact: true});
    await revoke.click(); await revoke.waitFor({state: "detached"});
    await observeAssetState(async () => assetValue(await present("aisb_window_status", {target})).kind === "ended" ? true : undefined);
    assertAssetDenied(await present("aisb_present_in_window", {target: lease, commandId: randomUUID(), intent: planIntent}), ["headless.forbidden"]);
    assertAssetDenied(await present("aisb_window_context", {target: lease}), ["headless.unavailable"]);
    evidence.revoked_window_refused = true;
    stage = "membership-loss";
    assert.ok(agent.setSyntheticMembershipSuspended);
    await agent.setSyntheticMembershipSuspended(true);
    try {
      assertAssetDenied(await call("aisb_asset_metadata", {...scope, selection: {kind: "list", limit: 1}}),
        ["headless.forbidden", "headless.unavailable"]);
      evidence.current_membership_withdrawal_refused = true;
    } finally {await agent.setSyntheticMembershipSuspended(false);}
    stage = "registered-client-revocation";
    assert.ok(agent.revokeSyntheticAssetPlanClient);
    await agent.revokeSyntheticAssetPlanClient();
    const {call: withdrawnClient} = await connect(agent.planReview, "plan-review");
    assertAssetDenied(await withdrawnClient("aisb_host_describe"), ["headless.forbidden", "headless.unavailable"]);
    const {call: stillAuthorized} = await connect(agent.access, "author");
    const successor = assetValue(await stillAuthorized("aisb_host_describe"));
    assert.notEqual(successor.hostIncarnationId, scope.hostIncarnationId);
    const saved = assetValue(await stillAuthorized("aisb_read_system", {...scope,
      hostIncarnationId: successor.hostIncarnationId, systemId: authoring.systemReference.systemId}));
    assert.equal(saved.currentRevisionId, authoring.systemReference.revisionId);
    evidence.original_registered_client_withdrawal_refused = true;
    evidence.other_registered_client_and_saved_system_preserved = true;
    passed = true;
  } catch (error) {
    failureKind = error instanceof assert.AssertionError ? "assertion" : "execution-error";
    failureCode = error instanceof AssetWorkflowDiagnosticError ? error.code : undefined;
    if (error instanceof AssetWorkflowDiagnosticError) failureMetadata = {received_ok: error.receivedOk, denial_shape_valid: error.denialShapeValid,
      tool_code: error.toolCode};
    if (currentPage && !currentPage.isClosed()) {
      try {
        const dialog = currentPage.getByRole("dialog", {name: "Review plan requests", exact: true});
        evidence.approval_dialog_visible = await dialog.isVisible();
        evidence.approval_empty_list_visible = await dialog.getByText("No requests to review.", {exact: true}).isVisible();
        evidence.approval_unavailable_visible = await dialog.getByText("The request is unavailable. It may have expired or the client may have lost access.", {exact: true}).isVisible();
      } catch { /* Diagnostic failure never substitutes for the original error. */ }
    }
    throw error;
  } finally {
    try {await browser?.close(); evidence.browser_closed = !!browser;} catch {cleanupFailed = true;}
    await Promise.allSettled([...pendingObservations]);
    for (const client of clients.reverse()) {try {await client.close();} catch {cleanupFailed = true;}}
    evidence.sdk_clients_closed = clients.length > 0 && !cleanupFailed;
    try {await fixture?.stop(); evidence.original_host_closed = !!fixture;} catch {cleanupFailed = true;}
    try {if (database) {assert.ok(databaseOperator); databaseOperator.stopDatabase(process.cwd(), database.database_reference); evidence.fresh_database_stopped = true;}}
    catch {cleanupFailed = true;}
    if (fixture) await writeFile(path.join(fixture.runRoot, "managed-asset-workflow-evidence.json"), JSON.stringify({
      schema_version: "managed-asset-workflow-v1", source_revision: fixture.sourceRevision,
      status: passed && !cleanupFailed ? "passed" : "failed", stage, evidence, private_http: privateHttp, leases: leaseObservations,
    }, null, 2) + "\n", {flag: "wx"});
    assert.ok(lstatSync(diagnosticRoot).isDirectory() && realpathSync(diagnosticRoot) === diagnosticRoot);
    await writeFile(path.join(diagnosticRoot, "summary.json"), JSON.stringify({
      schema_version: "managed-asset-workflow-diagnostic-v1", run_id: diagnosticRunId,
      host_run_id: fixture ? path.basename(fixture.runRoot) : null,
      source_revision: fixture?.sourceRevision ?? null, status: passed && !cleanupFailed ? "passed" : "failed",
      stage, failure_kind: failureKind ?? null, failure_code: failureCode ?? null, failure_metadata: failureMetadata ?? null,
      cleanup_failed: cleanupFailed, approval_http: approvalHttp, private_http: privateHttp, leases: leaseObservations, evidence,
    }, null, 2) + "\n", {flag: "wx"});
  }
  assert.ok(passed && !cleanupFailed);
  process.stdout.write('{"status":"passed","feature":"managed-asset-workflow"}\n');
}
if (require.main === module) void main().catch(() => {
  process.stderr.write(JSON.stringify({status: "failed", code: "managed-asset-workflow.unqualified", stage, diagnosticRunId}) + "\n");
  process.exitCode = 1;
});
