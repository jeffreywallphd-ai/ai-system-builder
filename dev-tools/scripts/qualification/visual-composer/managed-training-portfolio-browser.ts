import assert from "node:assert/strict";
import path from "node:path";
import {Client} from "@modelcontextprotocol/client";
import {StdioClientTransport} from "@modelcontextprotocol/client/stdio";
import {chromium, type Browser} from "@playwright/test";
import {trainingPortfolioMetricsWithinPolicy} from "../headless-model-hosts/headless-training-portfolio-observation";
import type {PublicModelHostStage} from "../headless-model-hosts/public-model-host-inputs";
import {callAssetFeatureTool} from "./headless-asset-workflow-journey";
import {readOwnedPortfolioMemory} from "./headless-portfolio-observations";
import {exerciseManagedTrainingPortfolio} from "./managed-training-portfolio-journey";
import type {startManagedReferenceHost} from "./managed-reference-host";
import {observeOwnedNativeProcessExit} from "./owned-native-process-exit.mjs";

/** The admitted parent owns the real server and database. This child operation
 * owns one hidden Chromium browser and one official stdio client. */
export async function observeManagedTrainingPortfolioBrowser(host: Awaited<ReturnType<typeof startManagedReferenceHost>>,
  startedAfter: number, phase: (stage: PublicModelHostStage) => void) {
  const {agent, trainingFixture, organizationId, readTrainingController} = host;
  assert.ok(agent?.planReview && trainingFixture && readTrainingController && "browserPin" in host && typeof host.browserPin === "string");
  const origin = new URL(host.serverOrigin).origin;
  assert.match(origin, /^https:\/\/127\.0\.0\.1:\d{1,5}$/);
  assert.equal(host.frontendOrigin, origin);
  assert.match(host.browserPin, /^[A-Za-z0-9+/]{43}=$/);
  const client = new Client({name: "managed-training-portfolio-qualification", version: "1.0.0"});
  const transport = new StdioClientTransport({command: process.execPath, args: ["--import", "tsx",
    path.resolve("modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts")], stderr: "ignore", maxBufferSize: 256 * 1024,
  env: {AISB_HEADLESS_MODE: "managed", AISB_HEADLESS_MANAGED_ORIGIN: origin, AISB_HEADLESS_MANAGED_CREDENTIAL: agent.planReview,
    AISB_HEADLESS_MANAGED_ORGANIZATION_ID: organizationId, AISB_HEADLESS_MANAGED_WORKSPACE_ID: trainingFixture.workspaceId,
    AISB_HEADLESS_ENABLE_PLAN_REVIEW: "1", NODE_EXTRA_CA_CERTS: agent.caFile, TSX_DISABLE_CACHE: "1"}});
  let browser: Browser | undefined;
  let clientPid: number | undefined;
  let result: Awaited<ReturnType<typeof exerciseManagedTrainingPortfolio>> | undefined;
  let peakHostMiB: number | null = null;
  let failed = false, browserClosed = false, mcpClosed = false;
  const facts = {observations: 0, progressObservations: 0};
  try {
    phase("pair");
    await client.connect(transport, {timeout: 10_000});
    const pid = transport.pid;
    assert.ok(pid && Number.isSafeInteger(pid));
    clientPid = pid;
    browser = await chromium.launch({channel: "chrome", headless: true,
      args: [`--ignore-certificate-errors-spki-list=${host.browserPin}`]});
    const context = await browser.newContext({viewport: {width: 1280, height: 900}, acceptDownloads: false, serviceWorkers: "block"});
    await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await context.addInitScript(({origin, token}) => {
      if (location.origin === origin) localStorage.setItem("ai-system-builder.paired-device-token", token);
    }, {origin, token: agent.browser});
    const page = await context.newPage();
    const response = await page.goto(`${origin}/`, {waitUntil: "domcontentloaded", timeout: 20_000});
    assert.equal(response?.status(), 200);
    assert.equal(response?.url(), `${origin}/`);
    assert.match(response!.headers()["content-type"] ?? "", /^text\/html(?:;|$)/i);
    result = await exerciseManagedTrainingPortfolio({page, host, input: trainingFixture, facts, phase,
      wire: (name, input) => callAssetFeatureTool(client, name, input)});
    assert.equal(readTrainingController(), "closed");
    peakHostMiB = await readOwnedPortfolioMemory(host.ownedHostPid, startedAfter);
    assert.ok(trainingPortfolioMetricsWithinPolicy("managed", result.observation, peakHostMiB));
  } catch {
    failed = true;
  } finally {
    try {if (!failed) phase("shutdown");} catch {failed = true;}
    try {if (browser) {await browser.close(); browserClosed = true;}} catch {failed = true;}
    let observer: Awaited<ReturnType<typeof observeOwnedNativeProcessExit>> | undefined;
    try {
      assert.ok(clientPid && transport.pid === clientPid);
      observer = await observeOwnedNativeProcessExit(clientPid, {rootPid: process.pid});
      assert.equal(observer.admission.pid, clientPid);
      assert.equal(observer.admission.parentPid, process.pid);
      assert.equal(transport.pid, clientPid);
    } catch {failed = true;}
    try {
      await client.close();
      assert.ok(observer);
      const outcome = await observer.outcome;
      assert.equal(outcome.pid, observer.admission.pid);
      assert.equal(outcome.exitCode, 0);
      mcpClosed = true;
    } catch {failed = true;} finally {try {await observer?.close();} catch {failed = true;}}
  }
  assert.ok(!failed && result && browserClosed && mcpClosed, "Original Managed browser and MCP training journey needs review.");
  return {result, peakHostMiB, browserClosed, mcpClosed, facts};
}
