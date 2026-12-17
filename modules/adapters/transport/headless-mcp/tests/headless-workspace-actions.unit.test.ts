import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import https from "node:https";
import {syncBuiltinESMExports} from "node:module";
import {test} from "node:test";

import {createHeadlessToolBroker} from "../createHeadlessToolBroker";
import {HEADLESS_TOOL_DISCOVERY_BYTES, HEADLESS_TOOL_MAX_PER_MODE} from "../headlessToolCatalogLimits";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {readHeadlessWorkspaceFoundationReference} from "../../../../contracts/headless/headless-workspace-action";
import {HEADLESS_CONTRACT_VERSION, isHeadlessHostIncarnationId} from "../../../../contracts/headless";

const scope = {hostIncarnationId: randomUUID(), workspaceId: createWorkspaceId("workspace.source")};
const fixtureFoundation = readHeadlessWorkspaceFoundationReference({packId: "system.foundation", packVersion: "3.0.0"});
assert.ok(fixtureFoundation);
const foundation = fixtureFoundation;
const create = {operation: "workspaces.apply-action", idempotencyKey: randomUUID(), kind: "create", displayName: "Research",
  includeSystemFoundationAssets: true, foundation};
const tool = (args: Record<string, unknown>) => ({name: "aisb_preview_build_plan", argumentsJson: JSON.stringify({...scope, ...args})});
const control = () => ({signal: new AbortController().signal, isCurrent: () => true});

test("Only active app profiles add Settings readiness to the existing read tool", async () => {
  const describe = (args: object) => ({name: "aisb_host_describe", argumentsJson: JSON.stringify(args)});
  for (const managed of [false, true]) {
    const baseOptions = {managed, enablePlanReview: true, enableModelTaskControl: true, enableImageActions: true,
      enableWorkspaceActions: !managed, enableManagedWorkspaceActions: managed};
    const ordinary = createHeadlessToolBroker(baseOptions);
    const noPlan = createHeadlessToolBroker({managed, enableAppSettingsReadiness: true});
    for (const broker of [ordinary, noPlan]) {
      assert.equal((await broker.call(describe({settingsReadiness: true}), control())).kind, "not-dispatched");
    }
    let calls = 0, addPrivateField = false;
    const value = {pythonDevice: "cpu", pythonDtype: "auto", imageGpuType: "auto", pythonRuntimeStatus: "ready"};
    const app = createHeadlessToolBroker({...baseOptions, enableAppSettingsReadiness: true, async forward(request) {
      calls++;
      assert.deepEqual(request, {version: HEADLESS_CONTRACT_VERSION, operation: "app.settings-readiness", input: {}});
      return {ok: true, operation: "settings.readiness", value: {...scope, ...value, ...(addPrivateField ? {privateDetail: "fixture-details"} : {})}};
    }});
    const baseTools = ordinary.listTools()!, appTools = app.listTools()!;
    assert.deepEqual(appTools.map(tool => tool.name), baseTools.map(tool => tool.name));
    assert.deepEqual(appTools.filter((tool, i) => JSON.stringify(tool) !== JSON.stringify(baseTools[i])).map(tool => tool.name), ["aisb_host_describe"]);
    assert.ok(Buffer.byteLength(JSON.stringify(appTools)) <= HEADLESS_TOOL_DISCOVERY_BYTES);
    for (const args of [{settingsReadiness: false}, {settingsReadiness: {workspaceId: scope.workspaceId}}]) {
      assert.equal((await app.call(describe(args), control())).kind, "not-dispatched");
    }
    const mixed = await app.call(describe({settingsReadiness: true, workspaceStatus: scope}), control());
    assert.deepEqual(mixed, {kind: "not-dispatched", code: "headless.invalid-request"});
    assert.equal(calls, 0);
    const result = await app.call(describe({settingsReadiness: true}), control());
    assert.ok(result.kind === "reply");
    assert.deepEqual(JSON.parse(result.resultJson), {ok: true, operation: "settings.readiness", value});
    addPrivateField = true;
    const rejected = await app.call(describe({settingsReadiness: true}), control());
    assert.ok(rejected.kind === "reply");
    assert.deepEqual(JSON.parse(rejected.resultJson), {ok: false, code: "headless.unavailable"});
  }
});

test("Both external connectors refuse private Settings reads before transport", async () => {
  const originalRequest = https.request;
  let dispatched = 0;
  https.request = () => { dispatched++; throw new Error("A private Settings read reached transport."); };
  syncBuiltinESMExports();
  try {
    const {createHeadlessMcpReadForwarder, createManagedHeadlessMcpReadForwarder} =
      await import("../createHeadlessMcpReadForwarder.mjs");
    const origin = "https://127.0.0.1:12345";
    const credential = "a".repeat(43);
    const {hostIncarnationId, workspaceId} = scope;
    assert.ok(isHeadlessHostIncarnationId(hostIncarnationId));
    for (const planReview of [false, true]) {
      const desktop = createHeadlessMcpReadForwarder(origin, "a".repeat(64), credential, false, false, false, planReview);
      const managed = createManagedHeadlessMcpReadForwarder({httpsOrigin: origin, credential,
        organizationId: "organization.synthetic", workspaceId}, false, false, false, planReview);
      assert.ok(desktop && managed);
      for (const forward of [desktop, managed]) {
        const denied = {ok: false, code: "headless.forbidden"};
        assert.deepEqual(await forward({version: HEADLESS_CONTRACT_VERSION, operation: "app.settings-readiness", input: {}}), denied);
        assert.deepEqual(await forward({version: HEADLESS_CONTRACT_VERSION, operation: "settings.readiness",
          input: {hostIncarnationId, workspaceId}}), denied);
      }
    }
    assert.equal(dispatched, 0);
  } finally {
    https.request = originalRequest;
    syncBuiltinESMExports();
  }
});

test("Workspace action profiles preserve the original tool budget and protect default and Managed catalogs", async () => {
  const base = createHeadlessToolBroker({enablePlanReview: true, enableModelTaskControl: true}).listTools()!;
  const supported = createHeadlessToolBroker({enablePlanReview: true, enableModelTaskControl: true, enableWorkspaceActions: true}).listTools()!;
  const combined = createHeadlessToolBroker({enablePlanReview: true, enableModelTaskControl: true,
    enableWorkspaceActions: true, enableImageActions: true}).listTools()!;
  for (const catalog of [supported, combined]) {
    assert.deepEqual(catalog.map(item => item.name), base.map(item => item.name));
    assert.ok(catalog.length <= HEADLESS_TOOL_MAX_PER_MODE);
    assert.ok(Buffer.byteLength(JSON.stringify(catalog)) <= HEADLESS_TOOL_DISCOVERY_BYTES);
  }
  const changed = supported.filter((item, index) => JSON.stringify(item) !== JSON.stringify(base[index]));
  assert.deepEqual(changed.map(item => item.name).sort(), ["aisb_plan_capabilities", "aisb_preview_build_plan", "aisb_request_build_plan_approval", "aisb_run_approved_build_step"]);
  for (const options of [{enablePlanReview: true}, {enableWorkspaceActions: true},
    {managed: true, enablePlanReview: true, enableWorkspaceActions: true}]) {
    const broker = createHeadlessToolBroker({...options, async forward() {assert.fail("An unavailable Workspace option entered the host.");}});
    assert.equal((await broker.call(tool({steps: [create]}), control())).kind, "not-dispatched");
    const marked = {name: "aisb_run_approved_build_step", argumentsJson: JSON.stringify({...scope, fingerprint: "a".repeat(64),
      approvalRevision: 2, step: 1, workspaceAction: true})};
    assert.equal((await broker.call(marked, control())).kind, "not-dispatched");
  }
});

test("Workspace previews reject mixed actions and require the current scoped Foundation reference", async () => {
  let calls = 0;
  let observedWorkspace = scope.workspaceId;
  const broker = createHeadlessToolBroker({enablePlanReview: true, enableWorkspaceActions: true, async forward(input) {
    calls++;
    assert.equal(input.operation, "plan.capabilities");
    assert.deepEqual(input.input, {...scope, includeWorkspaceActions: true});
    return {ok: true, operation: "plan.capabilities", value: {workspaceId: observedWorkspace, actions: [], approval: "required",
      workspaceActions: {foundation}}};
  }});
  const system = {operation: "systems.create", idempotencyKey: randomUUID(), name: "Research system",
    templateId: "reference.secured-data-review@1.0.0"};
  for (const steps of [[create, system], [system, create], [create, create], [{...create, targetWorkspaceId: "workspace.other"}]]) {
    const result = await broker.call(tool({steps}), control());
    assert.ok(result.kind === "not-dispatched" || result.kind === "reply" && JSON.parse(result.resultJson).ok === false);
  }
  assert.equal(calls, 0);
  const stale = await broker.call(tool({steps: [{...create, foundation: {...foundation, packVersion: "1.0.0"}}]}), control());
  assert.ok(stale.kind === "reply");
  assert.deepEqual(JSON.parse(stale.resultJson), {ok: false, code: "headless.stale"});
  observedWorkspace = createWorkspaceId("workspace.different");
  const foreign = await broker.call(tool({steps: [create]}), control());
  assert.ok(foreign.kind === "reply");
  assert.deepEqual(JSON.parse(foreign.resultJson), {ok: false, code: "headless.unavailable"});
  observedWorkspace = scope.workspaceId;
  const exact = await broker.call(tool({steps: [create]}), control());
  assert.ok(exact.kind === "reply");
  assert.equal(JSON.parse(exact.resultJson).value.version, "aisb-build-plan-preview-v26");
});
