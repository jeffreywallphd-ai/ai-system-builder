import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {test} from "node:test";
import {DESKTOP_SYSTEM_PORTFOLIO_ARGUMENTS, DESKTOP_SYSTEM_PORTFOLIO_TITLE,
  requireDesktopSystemFocusConsent} from "../visual-composer/desktop-system-workflow-profile";
import {assertPortfolioReleaseDestinationDenied, bindDesktopPortfolioMemory, createSystemPortfolioObservation, isClosedPortfolioReadUnavailable,
  systemPortfolioMetricsWithinPolicy} from "../visual-composer/headless-system-portfolio";
import type {AssetScope} from "../visual-composer/headless-asset-workflow-journey";
import {managedReferenceRequestTimeout} from "../visual-composer/managed-reference-host";

test("Desktop memory sampling uses the bound Electron main and refuses a replacement app", async () => {
  let identity = {pid: 12, parentPid: 11, dataRoot: "owned-profile"};
  const samples: [unknown, number][] = [];
  const app = {process: () => ({pid: 11}), async evaluate<T>(): Promise<T> {return {...identity} as unknown as T;}};
  const sample = async (pid: unknown, startedAfter: number) => {samples.push([pid, startedAfter]); return 168;};
  const measure = await bindDesktopPortfolioMemory(app, "owned-profile", 20, sample);
  assert.equal(await measure(), 168);
  assert.deepEqual(samples, [[12, 20]]);
  identity = {...identity, pid: 21};
  assert.equal(await measure(), null);
  assert.deepEqual(samples, [[12, 20]]);
  await assert.rejects(bindDesktopPortfolioMemory(app, "other-profile", 20, sample));
});

test("the selected Desktop case loads as one test and requires native focus consent to execute", () => {
  const listing = execFileSync(process.execPath, [...DESKTOP_SYSTEM_PORTFOLIO_ARGUMENTS, "--list", "--reporter=line"], {
    cwd: process.cwd(), env: {...process.env, VISUAL_COMPOSER_SYSTEM_PORTFOLIO: "1"}, encoding: "utf8",
    windowsHide: true, timeout: 25_000, maxBuffer: 32 * 1024,
  });
  assert.ok(listing.includes(DESKTOP_SYSTEM_PORTFOLIO_TITLE));
  assert.match(listing, /Total: 1 test in 1 file/);
  assert.throws(() => requireDesktopSystemFocusConsent({VISUAL_COMPOSER_SYSTEM_PORTFOLIO: "1"}));
});

test("portfolio counts ordinary calls and observations separately and applies the fixed host limits", async () => {
  let time = 10;
  const observer = createSystemPortfolioObservation(() => time);
  const reply = {ok: true};
  const transport = async () => reply;
  assert.equal(await observer.wrap(transport, "action")("system", {}), reply);
  observer.action();
  time += 2;
  assert.equal(await observer.wrap(transport, "poll")("status", {}), reply);
  const measured = observer.finish();
  assert.deepEqual(measured, {elapsedMs: 2, actionCalls: 2, statusPolls: 1, clarificationCount: 0});
  assert.ok(systemPortfolioMetricsWithinPolicy("desktop", measured, 200));
  assert.ok(systemPortfolioMetricsWithinPolicy("managed", {...measured, elapsedMs: 420_000}, 200));
  assert.equal(systemPortfolioMetricsWithinPolicy("desktop", {...measured, elapsedMs: 420_000}, 200), false);
  assert.equal(systemPortfolioMetricsWithinPolicy("managed", {...measured, actionCalls: 257}, 200), false);
  assert.equal(systemPortfolioMetricsWithinPolicy("managed", {...measured, statusPolls: 241}, 200), false);
  assert.equal(systemPortfolioMetricsWithinPolicy("managed", measured, null), false);
});

test("the complete-input host case cannot count an unobserved or unexpected clarification as zero", async () => {
  const beforeToolConnection = createSystemPortfolioObservation();
  beforeToolConnection.action();
  assert.equal(beforeToolConnection.finish().clarificationCount, null);
  const observer = createSystemPortfolioObservation();
  await observer.wrap(async () => ({ok: true}), "action")("aisb_request_user_input", {});
  const measured = observer.finish();
  assert.equal(measured.clarificationCount, null);
  assert.equal(systemPortfolioMetricsWithinPolicy("desktop", measured, 200), false);
});

test("only the opted-in authenticated cold catalog read gets the existing setup allowance", () => {
  const catalog = "/api/asset-implementations/releases?workspaceId=workspace.fixture";
  assert.equal(managedReferenceRequestTimeout(true, catalog, "GET", true), 30_000);
  assert.equal(managedReferenceRequestTimeout(false, catalog, "GET", true), 10_000);
  assert.equal(managedReferenceRequestTimeout(true, catalog, "GET", false), 10_000);
  assert.equal(managedReferenceRequestTimeout(true, catalog, "POST", true), 10_000);
  assert.equal(managedReferenceRequestTimeout(true, "/api/asset-implementations/releases/another", "GET", true), 10_000);
  assert.equal(managedReferenceRequestTimeout(true, "/api/systems/builds/preparation?workspaceId=workspace.fixture", "GET", true), 10_000);
});

test("the original unavailable envelope alone can defer the passive build check to exact preparation", () => {
  assert.equal(isClosedPortfolioReadUnavailable({ok: false, code: "headless.unavailable"}), true);
  for (const reply of [
    {ok: false, code: "headless.forbidden"}, {ok: false, code: "headless.host-changed"},
    {ok: false, code: "headless.unavailable", value: {}}, {ok: true, code: "headless.unavailable"},
  ]) assert.equal(isClosedPortfolioReadUnavailable(reply), false);
  let accessed = false;
  assert.equal(isClosedPortfolioReadUnavailable({get ok() {accessed = true; return false;}, code: "headless.unavailable"}), false);
  assert.equal(accessed, false);
});

test("a wrong workspace requires a closed denial before any publication approval", async () => {
  const scope = {workspaceId: "workspace.own", hostIncarnationId: "00000000-0000-4000-8000-000000000001"} as AssetScope;
  const source = {systemId: "system.example", revisionId: "revision.example", buildId: "build.example", buildRevision: 1,
    lockDigest: "a".repeat(64), testTaskId: "00000000-0000-4000-8000-000000000002"};
  const other = "workspace.other";
  let calls = 0;
  await assertPortfolioReleaseDestinationDenied(async (name, args) => {
    calls++;
    assert.equal(name, "aisb_read_system");
    assert.equal(args?.workspaceId, other);
    const request = args?.releaseRequest as Record<string, unknown>;
    const {idempotencyKey, ...exact} = request;
    assert.equal(typeof idempotencyKey, "string");
    assert.deepEqual(exact, source);
    return {ok: false, code: "headless.forbidden"};
  }, scope, other, source);
  assert.equal(calls, 1);
  await assert.rejects(assertPortfolioReleaseDestinationDenied(async () => assert.fail("No call for the authorized workspace"),
    scope, scope.workspaceId, source));
  await assert.rejects(assertPortfolioReleaseDestinationDenied(async () => ({ok: true}), scope, other, source));
  await assert.rejects(assertPortfolioReleaseDestinationDenied(async () => ({ok: false, code: "headless.unavailable"}), scope, other, source));
  await assert.rejects(assertPortfolioReleaseDestinationDenied(async () => ({ok: false, code: "headless.forbidden", value: {}}), scope, other, source));
});
