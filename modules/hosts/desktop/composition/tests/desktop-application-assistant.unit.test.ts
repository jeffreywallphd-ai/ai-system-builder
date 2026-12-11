import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {test} from "node:test";
import {composeDesktopApplicationHost} from "../composeDesktopApplicationHost";
import {trainingPublicFixture} from "../../../shared/composition/tests/headless-model-training-public-fixture";
import {FRONTIER_ASSISTANT_VERSION as version, createFrontierAssistantRequest,
  type FrontierAssistantCommand} from "../../../../contracts/frontier-assistant";
import {ASSISTANT_DEFAULT_MODEL_SETTING} from "../../../../contracts/settings";
import {createOrganizationId} from "../../../../contracts/organization";

test("normal Electron startup selects the shared application host without a runtime or renderer switch", () => {
  const main = readFileSync("apps/desktop/src/main/index.ts", "utf8");
  assert.match(main, /const desktopHost = composeDesktopApplicationHost\(\{/);
  assert.doesNotMatch(main, /const desktopHost = composeDesktopHost\(\{/);
  assert.doesNotMatch(main, /controlled-qualification/);
});

test("application bootstrap refuses absent identity, foreign stores and competing admission", () => {
  assert.throws(() => composeDesktopApplicationHost({}));
  assert.throws(() => composeDesktopApplicationHost({headlessHostAutomation: undefined} as never));
  assert.throws(() => composeDesktopApplicationHost(Object.create({ordinaryModelAutomationAdmission: undefined})));
  let touched = 0;
  const proxy = new Proxy({}, {get() {touched++; throw new Error("Unexpected configuration access.");}});
  assert.throws(() => composeDesktopApplicationHost(proxy)); assert.equal(touched, 0);
});

test("default application assembly binds the real Root Settings and protected keys without enabling provider effects",
  {timeout: 40_000}, async t => {
  const f = await trainingPublicFixture(cleanup => t.after(cleanup));
  const foreign = f.documents.forOrganization(createOrganizationId("foreign-application-owner"));
  assert.throws(() => composeDesktopApplicationHost({localIdentity: f.identity,
    persistence: {documents: f.documents, organizationDocuments: foreign}}));
  assert.throws(() => composeDesktopApplicationHost({localIdentity: f.identity,
    persistence: {documents: f.organizationDocuments, organizationDocuments: f.organizationDocuments}}));
  const host = composeDesktopApplicationHost({localIdentity: f.identity, persistence: f, runtimeDataRootDirectory: f.folder,
    settings: {localSettingsFilePath: join(f.folder, "application-settings.json")}, logSink() {},
    pythonRuntimeLaunch: {command: "__unavailable_application_fixture_runtime__", args: ["absent.py"], cwd: f.folder}});
  f.attachHost(host);
  assert.equal(host.getFrontierAssistant(), undefined);
  host.registerDesktopIpc({ipcMain: {handle() {}}, senderTrust: {isTrustedSender: () => true},
    storageRootDirectory: f.folder, runtimeRootDirectory: join(f.folder, "runtime")});
  const app = host.getFrontierAssistant(); assert.ok(app);
  const state = {current: true, focused: true};
  const document = Object.freeze({key: {}, isCurrent: () => state.current, canDecide: () => state.current && state.focused});
  const caller = await app.resolveCaller(document, f.workspaceId); assert.ok(caller);
  const execute = (command: Record<string, unknown>) => app.port.execute(createFrontierAssistantRequest(
    {version, workspaceId: f.workspaceId, ...command} as FrontierAssistantCommand, randomUUID()), caller);
  const missing = await execute({kind: "open"}); assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.error.details?.assistantCode, "assistant.key-required");
  await host.applicationSettings.updateValue({key: ASSISTANT_DEFAULT_MODEL_SETTING,
    value: {provider: "openai", modelId: "synthetic/assistant"}});
  const configuredWithoutKey = await execute({kind: "open"}); assert.equal(configuredWithoutKey.ok, false);
  if (!configuredWithoutKey.ok) assert.equal(configuredWithoutKey.error.details?.assistantCode, "assistant.key-required");
  if (process.platform !== "win32") return; // The protected key adapter is Windows-specific.
  await host.applicationSecrets.setSecret("assistant.openai.apiKey", "synthetic-application-key");
  try {
    const opened = await execute({kind: "open"}); assert.ok(opened.ok);
    const sessionId = opened.value.sessionId;
    assert.equal((await execute({kind: "submit", sessionId, turnId: randomUUID(), text: "Describe available features."})).ok, true);
    let latest = await execute({kind: "read", sessionId});
    for (let tries = 0; tries < 100 && latest.ok && latest.value.phase === "running"; tries++) {
      await new Promise(done => setTimeout(done, 20)); latest = await execute({kind: "read", sessionId});
    }
    assert.ok(latest.ok); assert.equal(latest.value.phase, "approval-required");
    assert.equal(latest.value.approval?.permissions.provider, "openai");
    assert.ok(!JSON.stringify(latest).includes("synthetic-application-key"));
    for (const key of ["runtime-task-registry", "comfyui-image-runtime", "artifact-local"])
      assert.equal(host.getFeatureLifecycleState().find(row => row.featureKey === key)?.loaded, false, key);
    state.focused = false;
    assert.equal((await execute({kind: "read", sessionId})).ok, true, "Blur preserves original background custody.");
    assert.equal((await execute({kind: "stop", sessionId})).ok, true);
    const deadline = performance.now() + 2_000;
    let settled = await app.port.observeOriginalSettlement();
    while (!settled && performance.now() < deadline) {
      await new Promise(done => setTimeout(done, 10)); settled = await app.port.observeOriginalSettlement();
    }
    assert.equal(settled, true, "Stop must obtain original cleanup proof, not infer it from the acknowledgment.");
    state.current = false;
    assert.equal((await execute({kind: "read", sessionId})).ok, false);
  } finally {await host.applicationSecrets.clearSecret("assistant.openai.apiKey");}
});
