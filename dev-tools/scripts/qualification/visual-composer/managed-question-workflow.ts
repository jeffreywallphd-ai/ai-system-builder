/** Real original Managed host, database, MCP and browser; synthetic data only. */
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {lstatSync, realpathSync, writeFileSync} from "node:fs";
import {mkdir, readFile} from "node:fs/promises";
import path from "node:path";
import {spawnSync} from "node:child_process";
import {chromium, expect, type Browser, type Page, type Locator, type Route, type Response as BrowserResponse} from "@playwright/test";
import {isWorkspaceId} from "../../../../modules/contracts/workspace";
import {HEADLESS_CONTRACT_VERSION as version, HEADLESS_EXTERNAL_USER_INPUT_OPERATION as operation,
  HEADLESS_APP_USER_INPUT_RESULT_BYTES, MANAGED_BROWSER_USER_INPUT_PATH, MANAGED_BROWSER_OBSERVE_PATH, readHeadlessAppUserInputResult,
  isHeadlessHostIncarnationId, type HeadlessAppUserInputRequest, type HeadlessExternalInputTemplateId,
  type HeadlessUserInputTarget, type HeadlessUserInputAnswer} from "../../../../modules/contracts/headless";
import {startManagedReferenceHost} from "./managed-reference-host";
import {switchFunctionalWorkspace} from "./e2e/functional-host-common";
import {assetValue, assertAssetDenied, callAssetFeatureTool} from "./headless-asset-workflow-journey";
import {qualifyQuestionPublicationApprovals} from "./headless-question-approval-journey";
import {readQuestionHandoff, readQuestionDenial, readQuestionResolution, questionWorkflowFailure} from "./headless-question-workflow-codec";
import {connectManagedQuestionClient, managedQuestionReport, MANAGED_QUESTION_FACTS, type ManagedQuestionFacts} from "./managed-question-workflow-profile";

const titles: Record<HeadlessExternalInputTemplateId, string> = {workspace: "Confirm the workspace", sources: "Choose saved imports",
  "data-licenses": "Choose source licenses", "training-settings": "Choose training preferences", "system-details": "Describe the system"};
const field = (answer: HeadlessUserInputAnswer, id: string) => answer.kind === "answer" ? answer.values.find(row => row.fieldId === id)?.value : undefined;
const key = (target: HeadlessUserInputTarget) => JSON.stringify(target);
function buildCurrentThinClient() {
  const candidates = [process.env.npm_execpath, path.join(path.dirname(process.execPath), "node_modules/npm/bin/npm-cli.js"),
    process.env.ProgramFiles ? path.join(process.env.ProgramFiles, "nodejs/node_modules/npm/bin/npm-cli.js") : undefined];
  const npm = candidates.find(value => {if (!value || !path.isAbsolute(value) || path.basename(value) !== "npm-cli.js") return false;
    try {return lstatSync(value).isFile() && realpathSync(value) === path.resolve(value);} catch {return false;}});
  assert(npm); const result = spawnSync(process.execPath, [npm, "run", "build:thin-client"],
    {cwd: process.cwd(), env: process.env, windowsHide: true, stdio: "ignore", timeout: 180_000});
  assert(!result.error && result.status === 0, "The current thin-client build did not pass.");
}

export async function runManagedQuestionWorkflow() {
  assert.equal(process.argv.length, 2); assert.equal(process.platform, "win32");
  const parent = path.resolve(".local-codex"); assert(lstatSync(parent).isDirectory() && realpathSync(parent) === parent);
  const runId = randomUUID(), diagnosticRoot = path.join(parent, `managed-question-workflow-${runId}`);
  await mkdir(diagnosticRoot, {recursive: false});
  for (const name of ["DOCKER_CONTEXT", "DOCKER_TLS_VERIFY", "DOCKER_CERT_PATH"]) delete process.env[name];
  process.env.DOCKER_HOST = "npipe:////./pipe/dockerDesktopLinuxEngine";
  let stage = "build", passed = false, cleanupFailed = false, membershipSuspended = false, source: string | undefined;
  let failure: ReturnType<typeof questionWorkflowFailure> | undefined;
  const facts: ManagedQuestionFacts = {};
  let databaseOperator: typeof import("./managed-reference-database.mjs") | undefined;
  let database: {database_reference: string} | undefined;
  let fixture: Awaited<ReturnType<typeof startManagedReferenceHost>> | undefined, browser: Browser | undefined, page: Page | undefined;
  type Connection = Awaited<ReturnType<typeof connectManagedQuestionClient>>;
  const connections = new Set<Connection>(); let startedClients = 0, closedClients = 0;
  const observations = new Set<Promise<void>>();
  const checkpoint = (next: string) => {stage = next;
    writeFileSync(path.join(diagnosticRoot, "checkpoint.json"), JSON.stringify(managedQuestionReport(source, stage, false, facts)) + "\n");};
  const closeClient = async (connection: Connection) => {assert(connections.delete(connection)); if (await connection.close()) closedClients++;};
  try {
    checkpoint("build"); buildCurrentThinClient();
    checkpoint("database"); databaseOperator = await import("./managed-reference-database.mjs"); database = await databaseOperator.acquireDatabase(process.cwd());
    checkpoint("host"); fixture = await startManagedReferenceHost(database.database_reference,
      {headlessAgent: true, headlessBrowser: true, headlessPlanReview: true, headlessBrowserPresentation: true,
        headlessMembershipLoss: true, headlessAssetWorkflow: true});
    source = fixture.sourceRevision;
    const {agent, organizationId, serverOrigin} = fixture; assert(agent?.planReview && agent.setSyntheticMembershipSuspended && "browserPin" in fixture);
    assert.match(fixture.browserPin, /^[A-Za-z0-9+/]{43}=$/);
    const origin = new URL(serverOrigin).origin, auth = {token: agent.browser, organizationId};
    checkpoint("workspaces");
    const created = await fixture.request("/api/workspaces", {...auth, method: "POST", body: {command: {displayName: "Connected question workspace"}, selectAfterCreate: true}});
    const other = await fixture.request("/api/workspaces", {...auth, method: "POST", body: {command: {displayName: "Separate question workspace"}, selectAfterCreate: false}});
    assert.equal(created.status, 201); assert.equal(other.status, 201);
    const workspaceId = created.body.value.workspace.workspaceId, otherWorkspaceId = other.body.value.workspace.workspaceId;
    assert(isWorkspaceId(workspaceId) && isWorkspaceId(otherWorkspaceId));
    const connect = async (mode: "author" | "plan-review" = "author", selectedOrganization: string = organizationId) => {
      startedClients++;
      const connection = await connectManagedQuestionClient({origin, credential: mode === "author" ? agent.access : agent.planReview!,
        organizationId: selectedOrganization, workspaceId, runRoot: fixture!.runRoot, caFile: agent.caFile, mode});
      connections.add(connection); return connection;
    };
    checkpoint("browser"); browser = await chromium.launch({channel: "chrome", headless: true,
      args: [`--ignore-certificate-errors-spki-list=${fixture.browserPin}`]});
    const context = await browser.newContext({viewport: {width: 1280, height: 900}, acceptDownloads: false, serviceWorkers: "block"});
    await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await context.addInitScript(({origin, token}) => {if (location.origin === origin) localStorage.setItem("ai-system-builder.paired-device-token", token);}, {origin, token: agent.browser});
    page = await context.newPage(); page.setDefaultTimeout(10_000);
    await page.goto(`${origin}/systems`, {waitUntil: "domcontentloaded", timeout: 20_000});
    await expect(page.getByRole("heading", {name: "Systems", exact: true})).toBeVisible({timeout: 20_000});
    await switchFunctionalWorkspace(page, workspaceId);
    checkpoint("original-client"); const original = await connect();
    const described = assetValue(await callAssetFeatureTool(original.client, "aisb_host_describe"));
    assert(isHeadlessHostIncarnationId(described.hostIncarnationId)); const scope = {hostIncarnationId: described.hostIncarnationId, workspaceId};

    // Observe bounded original response DATA only. Never read request bodies,
    // document-proof headers, bearer values or returned answers into evidence.
    let listSequence = 0, forbidden = 0, latestQuestions = new Set<string>();
    const deadlines = new Map<string, number>(), targets = new Map<string, HeadlessUserInputTarget>();
    const reads = new Map<string, {sequence: number; state: string}>();
    const listRequest: HeadlessAppUserInputRequest = {version, operation, input: {action: "list", ...scope}};
    page.on("response", response => {
      if (new URL(response.url()).pathname !== MANAGED_BROWSER_USER_INPUT_PATH) return;
      if (response.status() === 401 || response.status() === 403) {forbidden++; return;}
      const length = response.headers()["content-length"];
      if (response.status() !== 200 || !length || !/^\d{1,8}$/.test(length) || Number(length) > HEADLESS_APP_USER_INPUT_RESULT_BYTES || observations.size >= 4) return;
      const pending = (async () => {
        try {
          const bytes = await response.body(); if (bytes.length !== Number(length)) return;
          const raw: unknown = JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(bytes));
          const list = readHeadlessAppUserInputResult(raw, listRequest);
          if (list?.ok && list.value.kind === "questions") {
            listSequence++; latestQuestions = new Set(list.value.questions.map(question => key(question.target)));
            for (const question of list.value.questions) {deadlines.set(key(question.target), question.expiresAt); targets.set(key(question.target), question.target);}
            return;
          }
          for (const [id, target] of targets) {
            const read = readHeadlessAppUserInputResult(raw, {version, operation, input: {action: "read", target}});
            if (read?.ok && "question" in read.value) {reads.set(id, {sequence: (reads.get(id)?.sequence ?? 0) + 1, state: read.value.kind}); break;}
          }
        } catch { /* Malformed or unavailable data supplies no observation. */ }
      })(); observations.add(pending); void pending.finally(() => observations.delete(pending));
    });

    checkpoint("saved-import-open"); await page.getByRole("button", {name: "Artifacts", exact: true}).click();
    await page.getByRole("tab", {name: "Artifact Ingestion", exact: true}).click();
    const upload = page.getByRole("list", {name: "Add data workflow", exact: true});
    checkpoint("saved-import-file"); await upload.getByLabel("Choose one or more files", {exact: true}).setInputFiles([
      {name: "question-sources.csv", mimeType: "text/csv", buffer: Buffer.from("name,purpose\nInvoice,Review synthetic records\n")},
    ]);
    checkpoint("saved-import-submit"); await upload.getByRole("button", {name: "Add data", exact: true}).click();
    const center = page.getByRole("dialog", {name: "Notifications", exact: true});
    checkpoint("saved-import-ready"); await expect(center.locator(".ui-notification__item").filter({hasText: "All files are ready."})).toHaveCount(1, {timeout: 45_000});
    await center.getByRole("button", {name: "Close notifications", exact: true}).click();
    const drawer = page.getByRole("complementary", {name: "AI assistant", exact: true});
    const noPlanApprovals = async () => {
      await page!.locator('button.ui-shell__settings-button[aria-label="Settings"]').click();
      await page!.getByRole("button", {name: "Review plan requests", exact: true}).click();
      const dialog = page!.getByRole("dialog", {name: "Review plan requests", exact: true});
      await expect(dialog.getByText("No requests to review.", {exact: true})).toBeVisible();
      await expect(dialog.getByRole("button", {name: /^Review request /})).toHaveCount(0);
      await dialog.getByRole("button", {name: "Close plan review", exact: true}).click();
    };
    checkpoint("approval-baseline"); await noPlanApprovals();
    const open = async () => {if (!await drawer.isVisible()) await page!.getByRole("button", {name: "Open AI assistant", exact: true}).click(); await expect(drawer).toBeVisible();};
    const refresh = async () => {await open(); const button = drawer.getByRole("button", {name: "Check connected questions", exact: true});
      await expect(button).toBeEnabled(); await button.click(); await expect(button).toBeEnabled();};
    const ask = async (connection: Connection, templateId: HeadlessExternalInputTemplateId) => {
      checkpoint(`question-${templateId}-request`);
      const raw = await connection.client.callTool({name: "aisb_request_user_input", arguments: {...scope, templateId}}, {timeout: 8000});
      checkpoint(`question-${templateId}-handoff`); const target = readQuestionHandoff(raw, scope); targets.set(key(target), target);
      await refresh(); checkpoint(`question-${templateId}-form`);
      const form = drawer.getByRole("form", {name: titles[templateId], exact: true}); await expect(form).toBeVisible();
      await expect(drawer.getByRole("button", {name: "Set up API keys in Settings", exact: true})).toHaveCount(0);
      await expect(page!.getByRole("dialog", {name: "Automation takeover request", exact: true})).toHaveCount(0);
      return {target, form};
    };
    const resolve = async (templateId: HeadlessExternalInputTemplateId, target: HeadlessUserInputTarget) => {
      for (const pause of [0, 250, 500, 1000]) {
        if (pause) await new Promise<void>(done => setTimeout(done, pause));
        const raw = await original.client.callTool({name: "aisb_request_user_input", arguments: {...scope, templateId, resumeTarget: target}}, {timeout: 8000});
        const answer = readQuestionResolution(raw, target); if (answer) return answer;
      }
      throw Error("The original question result did not settle within the fixed observation budget.");
    };
    const submit = async (form: Locator, templateId: HeadlessExternalInputTemplateId, target: HeadlessUserInputTarget) => {
      await form.getByRole("button", {name: "Submit answers", exact: true}).click(); await expect(form).toHaveCount(0); return resolve(templateId, target);
    };
    checkpoint("workspace-and-concurrency"); const workspace = await ask(original, "workspace");
    await expect(workspace.form.locator("xpath=ancestor::*[@data-question-renderer][1]")).toHaveAttribute("data-question-renderer", "a2ui");
    await expect.poll(() => reads.get(key(workspace.target))?.state).toBe("pending"); facts.authenticated_document = true;
    await drawer.getByLabel("Message", {exact: true}).fill("Keep this private manual draft.");
    await workspace.form.getByRole("radio").first().focus(); await workspace.form.getByRole("radio").first().press("Space");
    const competing = await original.client.callTool({name: "aisb_request_user_input", arguments: {...scope, templateId: "training-settings"}}, {timeout: 8000});
    assert(["headless.busy", "headless.unavailable"].includes(readQuestionDenial(competing))); facts.concurrency = true;
    const foreignTarget = {...workspace.target, workspaceId: otherWorkspaceId};
    const replaced = await original.client.callTool({name: "aisb_request_user_input", arguments: {...scope, templateId: "workspace", resumeTarget: foreignTarget}}, {timeout: 8000});
    assert.equal(readQuestionDenial(replaced), "headless.unavailable");
    checkpoint("workspace-retirement"); await switchFunctionalWorkspace(page, otherWorkspaceId); await refresh();
    await expect(workspace.form).toHaveCount(0); await switchFunctionalWorkspace(page, workspaceId); await refresh();
    await expect(workspace.form).toBeVisible(); await expect(drawer.getByLabel("Message", {exact: true})).toHaveValue("Keep this private manual draft.");
    facts.workspace_retirement = true; await workspace.form.getByRole("radio").first().check();
    assert.equal(field(await submit(workspace.form, "workspace", workspace.target), "workspace"), "current"); facts.workspace = true;

    checkpoint("saved-import-choice"); const saved = await ask(original, "sources"), choice = saved.form.getByRole("checkbox", {name: /^question-sources\.csv/});
    await saved.form.getByRole("button", {name: "Submit answers", exact: true}).click();
    await expect(choice).toHaveAttribute("aria-invalid", "true"); await expect(choice).toBeFocused();
    const selectedImport = await choice.inputValue(); await choice.press("Space");
    const imports = field(await submit(saved.form, "sources", saved.target), "sources");
    assert(Array.isArray(imports) && imports.length === 1 && imports[0] === selectedImport); facts.saved_imports = true; facts.validation_and_keyboard = true;
    const license = await ask(original, "data-licenses");
    await license.form.getByRole("radio", {name: "All sources, with non-open licenses labeled", exact: true}).check();
    assert.equal(field(await submit(license.form, "data-licenses", license.target), "licenses"), "all"); facts.license_policy = true;
    const training = await ask(original, "training-settings"), steps = training.form.getByLabel("Maximum training steps (Required)", {exact: true});
    await steps.fill("0"); await training.form.getByRole("button", {name: "Submit answers", exact: true}).click();
    await expect(steps).toHaveAttribute("aria-invalid", "true"); await expect(steps).toBeFocused(); await steps.fill("4");
    const trained = await submit(training.form, "training-settings", training.target);
    assert(field(trained, "max_steps") === 4 && field(trained, "batch_size") === 1); facts.training_preferences = true;
    const details = await ask(original, "system-details");
    await details.form.getByLabel("System name (Required)", {exact: true}).fill("Invoice review assistant");
    await details.form.getByLabel("What should the system do? (Required)", {exact: true}).fill("Keep literal <b>reference text</b> as data. Request separate approval for changes.");
    assert.equal(field(await submit(details.form, "system-details", details.target), "system_name"), "Invoice review assistant");
    await expect(drawer.locator("b")).toHaveCount(0); facts.system_details = true;
    checkpoint("native-fallback"); await page.evaluate(() => {
      const root = window as typeof window & {__aisbQuestionUuidRestore?: () => void; __aisbQuestionUuidFailures?: number};
      const previous = Object.getOwnPropertyDescriptor(crypto, "randomUUID"); root.__aisbQuestionUuidFailures = 0;
      // Method syntax keeps this serialized callback independent of tsx's
      // Node-side name helpers; no helper is installed in the app document.
      root.__aisbQuestionUuidRestore = {restore() {
        if (previous) Object.defineProperty(crypto, "randomUUID", previous); else Reflect.deleteProperty(crypto, "randomUUID");
        delete root.__aisbQuestionUuidRestore;
      }}.restore;
      Object.defineProperty(crypto, "randomUUID", {configurable: true, value() {root.__aisbQuestionUuidFailures!++; throw Error("Synthetic renderer refusal.");}});
    });
    const fallback = await ask(original, "system-details");
    await expect(fallback.form.locator("xpath=ancestor::*[@data-question-renderer][1]")).toHaveAttribute("data-question-renderer", "native");
    assert(await page.evaluate(() => (window as typeof window & {__aisbQuestionUuidFailures?: number}).__aisbQuestionUuidFailures! > 0));
    await page.evaluate(() => (window as typeof window & {__aisbQuestionUuidRestore?: () => void}).__aisbQuestionUuidRestore?.());
    await fallback.form.getByLabel("System name (Required)", {exact: true}).fill("Discard this draft");
    await fallback.form.getByRole("button", {name: "Cancel question", exact: true}).click(); await expect(fallback.form).toHaveCount(0);
    assert.equal((await resolve("system-details", fallback.target)).kind, "cancel"); facts.native_fallback = true; facts.cancel = true;

    checkpoint("permission-separation");
    const plan = await connect("plan-review");
    await page.getByRole("button", {name: "Close assistant drawer", exact: true}).click();
    await noPlanApprovals(); facts.permission_separation = true;
    await qualifyQuestionPublicationApprovals(page, (name, input) => callAssetFeatureTool(plan.client, name, input), scope,
      async () => {await page!.bringToFront();}, checkpoint, facts);
    await closeClient(plan);
    checkpoint("expiry-original-request"); const expiring = await ask(original, "data-licenses");
    await expect.poll(() => deadlines.has(key(expiring.target))).toBe(true);
    const deadline = deadlines.get(key(expiring.target))!; assert(deadline > Date.now() && deadline <= Date.now() + 65_000);
    checkpoint("tenant-isolation"); const foreign = await connect("author", "qualification.foreign");
    assertAssetDenied(await callAssetFeatureTool(foreign.client, "aisb_host_describe"), ["headless.forbidden", "headless.unavailable"]);
    // A fresh question must reach the original authenticated route. A foreign
    // resumeTarget alone can be refused by the SDK's empty local flow map.
    checkpoint("tenant-question-request");
    const foreignQuestion = await foreign.client.callTool({name: "aisb_request_user_input", arguments: {...scope, templateId: "data-licenses"}}, {timeout: 8000});
    checkpoint("tenant-question-response");
    assert(["headless.forbidden", "headless.unavailable"].includes(readQuestionDenial(foreignQuestion) ?? ""));
    checkpoint("tenant-original-read");
    const tenantSequence = reads.get(key(expiring.target))?.sequence ?? 0;
    await refresh();
    await expect.poll(() => {const read = reads.get(key(expiring.target)); return !!read && read.sequence > tenantSequence && read.state === "pending";}).toBe(true);
    checkpoint("tenant-original-deadline"); assert.equal(deadlines.get(key(expiring.target)), deadline);
    checkpoint("tenant-original-form");
    await expect(expiring.form).toBeVisible(); await expect(drawer.locator("[data-question-renderer] form")).toHaveCount(1);
    await closeClient(foreign); facts.tenant_isolation = true;

    checkpoint("expiry-wait"); await page.waitForTimeout(Math.max(1, deadline - Date.now() + 50));
    const expiredSequence = listSequence; await refresh();
    await expect.poll(() => listSequence > expiredSequence && !latestQuestions.has(key(expiring.target)), {timeout: 10_000}).toBe(true);
    const expired = await original.client.callTool({name: "aisb_request_user_input", arguments: {...scope, templateId: "data-licenses", resumeTarget: expiring.target}}, {timeout: 8000});
    assert.equal(readQuestionDenial(expired), "headless.unavailable"); facts.expiry = true;
    checkpoint("fresh-question-after-expiry");
    const pending = await ask(original, "data-licenses"); assert.notDeepEqual(pending.target, expiring.target);
    const retained = pending.form.getByRole("radio", {name: "All sources, with non-open licenses labeled", exact: true}); await retained.check();
    checkpoint("pending-client-disconnect"); await closeClient(original);
    const beforeRead = reads.get(key(pending.target))?.sequence ?? 0; await refresh();
    await expect.poll(() => {const read = reads.get(key(pending.target)); return !!read && read.sequence > beforeRead && read.state === "pending";}).toBe(true);
    await expect(retained).toBeChecked();
    const recovery = await connect();
    const refused = await recovery.client.callTool({name: "aisb_request_user_input", arguments: {...scope, templateId: "data-licenses", resumeTarget: pending.target}}, {timeout: 8000});
    assert.equal(readQuestionDenial(refused), "headless.unavailable"); facts.pending_disconnect = true; facts.original_continuation = true;
    checkpoint("membership-read-gates");
    // Retirement can remove the refresh button before a healthy-refresh
    // postcondition finishes. Order only these two original passive polls;
    // never copy document proof, inspect a body or synthesize a refusal.
    const heldReads: Promise<void>[] = [];
    let revoked = false;
    const holds = [MANAGED_BROWSER_USER_INPUT_PATH, MANAGED_BROWSER_OBSERVE_PATH].map(pathname => {
      let entered = false, release!: () => void;
      const observation = {kind: pathname === MANAGED_BROWSER_USER_INPUT_PATH ? "question" : "document",
        entered: false, forwarded: false, status: 0, transport_confirmed: false,
        transport_terminal: "unconfirmed", continuation_settled: false, observer_finished: false, elapsed_ms: 0};
      const gate = new Promise<void>(resolve => {release = resolve;});
      const predicate = (url: URL) => url.origin === origin && url.pathname === pathname;
      const handler = (route: Route) => {
        const original = (async () => {
          const started = performance.now();
          let timer: ReturnType<typeof setTimeout> | undefined, detach = () => {};
          try {
            assert(!entered); entered = true; observation.entered = true;
            const request = route.request(), url = new URL(request.url()), originalPage = page!;
            assert.equal(request.method(), "POST"); assert(predicate(url));
            let finish!: (kind: "finished" | "failed" | "unconfirmed") => void;
            const terminal = new Promise<"finished" | "failed" | "unconfirmed">(resolve => {finish = resolve;});
            const response = (value: BrowserResponse) => {if (value.request() === request) observation.status = value.status();};
            const finished = (value: typeof request) => {if (value === request) finish("finished");};
            const failed = (value: typeof request) => {if (value === request) finish("failed");};
            detach = () => {originalPage.off("response", response); originalPage.off("requestfinished", finished); originalPage.off("requestfailed", failed);};
            originalPage.on("response", response); originalPage.on("requestfinished", finished); originalPage.on("requestfailed", failed);
            timer = setTimeout(() => finish("unconfirmed"), 10_000);
            await gate;
            const continuation = route.continue().then(() => {observation.forwarded = true; return true;}, () => false);
            const [forwarded, ending] = await Promise.all([continuation, terminal]);
            observation.continuation_settled = true; observation.transport_terminal = ending;
            observation.transport_confirmed = ending !== "unconfirmed";
            // An original requestfailed event proves browser transport ended,
            // never authorization refusal or backend/native settlement.
            assert(ending !== "unconfirmed" && (forwarded || ending === "failed"), "An original passive read did not end.");
            if (revoked && pathname === MANAGED_BROWSER_USER_INPUT_PATH)
              assert([401, 403].includes(observation.status), "The original revoked question read must be refused by the host.");
          } finally {
            clearTimeout(timer); detach(); observation.observer_finished = true;
            observation.elapsed_ms = Math.round(performance.now() - started);
          }
        })();
        heldReads.push(original);
        // The final join owns all errors; no private browser exception enters
        // the protocol, and an aborted read can never count as denial.
        return original.catch(() => {});
      };
      return {predicate, handler, release, entered: () => entered, observation};
    });
    const installed: typeof holds = [];
    try {
      // Capture the slower question poll first. Capturing the 300ms document
      // poll while waiting for the 3s question poll can exhaust its original
      // four-second request timeout. No app timeout is changed here.
      for (const hold of holds) {
        await page.route(hold.predicate, hold.handler, {times: 1}); installed.push(hold);
        await expect.poll(hold.entered, {timeout: 10_000}).toBe(true);
      }
      const beforeForbidden = forbidden; checkpoint("membership-suspend");
      await agent.setSyntheticMembershipSuspended(true); membershipSuspended = true; revoked = true;
      checkpoint("membership-denial"); holds[0].release();
      await expect.poll(() => forbidden > beforeForbidden, {timeout: 10_000}).toBe(true);
      checkpoint("membership-ui-retired"); await expect(pending.form).toHaveCount(0);
    } finally {
      for (const hold of holds) hold.release();
      const removed = await Promise.allSettled(installed.map(hold => page!.unroute(hold.predicate, hold.handler)));
      const completed = await Promise.allSettled(heldReads);
      writeFileSync(path.join(diagnosticRoot, "revocation-reads.json"), JSON.stringify({schema_version: "managed-question-revocation-reads-v2",
        source, reads: holds.map(hold => hold.observation)}) + "\n", {flag: "wx"});
      if (removed.some(value => value.status !== "fulfilled") || completed.some(value => value.status !== "fulfilled"))
        checkpoint("membership-read-cleanup-unconfirmed");
      assert(removed.every(value => value.status === "fulfilled") && completed.every(value => value.status === "fulfilled"), "Original passive read cleanup is unconfirmed.");
    }
    facts.revocation = true;
    checkpoint("feature-assertions-complete"); passed = true;
  } catch (error) {failure = questionWorkflowFailure(error);}
  finally {
    if (page) try {await page.evaluate(() => (window as typeof window & {__aisbQuestionUuidRestore?: () => void}).__aisbQuestionUuidRestore?.());} catch { /* No cleanup pass follows. */ }
    if (membershipSuspended) try {assert(fixture?.agent?.setSyntheticMembershipSuspended); await fixture.agent.setSyntheticMembershipSuspended(false);}
    catch (error) {cleanupFailed = true; failure ??= questionWorkflowFailure(error);}
    try {await browser?.close(); facts.browser_closed = !!browser;} catch (error) {cleanupFailed = true; failure ??= questionWorkflowFailure(error);}
    await Promise.allSettled([...observations]);
    for (const connection of [...connections].reverse()) try {await closeClient(connection);} catch (error) {cleanupFailed = true; failure ??= questionWorkflowFailure(error);}
    facts.mcp_native_exit = startedClients > 0 && startedClients === closedClients;
    if (fixture) try {
      await fixture.stop(); facts.original_host_closed = true;
      const file = path.join(fixture.runRoot, "managed-host-evidence.json"), stat = lstatSync(file);
      assert(stat.isFile() && !stat.isSymbolicLink() && stat.size < 64 * 1024 && realpathSync(file) === file);
      const host = JSON.parse(await readFile(file, "utf8"));
      assert(host.source_revision === source && host.status === "completed" && host.checks.cleanup_error_count === 0);
      facts.original_host_exit = host.checks.graceful_exit === true;
      facts.owned_workers_retired = host.checks.physical_workers_alive_after_shutdown === 0;
      facts.source_identity = true;
    } catch (error) {cleanupFailed = true; failure ??= questionWorkflowFailure(error);}
    if (database) try {assert(databaseOperator); facts.fresh_database_stopped = databaseOperator.stopDatabase(process.cwd(), database.database_reference).status === "stopped";}
    catch (error) {cleanupFailed = true; failure ??= questionWorkflowFailure(error);}
    const qualified = passed && !cleanupFailed && MANAGED_QUESTION_FACTS.every(name => facts[name] === true);
    const report = managedQuestionReport(source, stage, qualified, facts, qualified ? undefined : failure);
    writeFileSync(path.join(diagnosticRoot, "summary.json"), JSON.stringify(report) + "\n", {flag: "wx"});
    process.stdout.write(JSON.stringify({status: qualified ? "passed" : "failed", feature: "managed-question-workflow", diagnosticRunId: runId}) + "\n");
    assert(qualified, "Managed question workflow is not qualified; inspect its bounded summary.");
  }
}
if (require.main === module) void runManagedQuestionWorkflow().catch(() => {
  process.stderr.write('{"status":"failed","code":"managed-question-workflow.unqualified"}\n'); process.exitCode = 1;
});
