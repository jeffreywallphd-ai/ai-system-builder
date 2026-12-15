// @vitest-environment node
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {join} from "node:path";
import {afterEach, it, vi} from "vitest";
import {AuthorizeWorkspaceOperationService} from "../../../../application/services/security/authorize-workspace-operation.service";
import {ASSISTANT_DEFAULT_MODEL_SETTING} from "../../../../contracts/settings";
import {FRONTIER_ASSISTANT_VERSION, createFrontierAssistantRequest} from "../../../../contracts/frontier-assistant";
import {trainingPublicFixture} from "../../../shared/composition/tests/headless-model-training-public-fixture";
import {composeDesktopApplicationHost} from "../composeDesktopApplicationHost";

function latch() {let release!: () => void; const promise = new Promise<void>(resolve => {release = resolve;}); return {promise, release};}

afterEach(() => vi.restoreAllMocks());

it.skipIf(process.platform !== "win32")("first original Desktop shutdown waits for its admitted read and denies late delivery", async () => {
  const entered = latch(), finish = latch();
  const original = AuthorizeWorkspaceOperationService.prototype.authorizeWorkspaceOperation;
  let hold = false, delegated = 0, completed = false;
  vi.spyOn(AuthorizeWorkspaceOperationService.prototype, "authorizeWorkspaceOperation").mockImplementation(async function(this: AuthorizeWorkspaceOperationService, request) {
    if (hold && request.operation === "assistant.read") {
      hold = false; entered.release(); await finish.promise; delegated++;
    }
    return Reflect.apply(original, this, [request]);
  });
  const f = await trainingPublicFixture(cleanup => afterEach(cleanup));
  const stages: unknown[] = [];
  const host = composeDesktopApplicationHost({persistence: f, localIdentity: f.identity, runtimeDataRootDirectory: f.folder,
    settings: {localSettingsFilePath: join(f.folder, "application-settings.json")},
    logSink(_text, event) {if (event.event === "desktop.shutdown.unconfirmed") stages.push(event.data?.stage);}});
  f.attachHost(host);
  host.registerDesktopIpc({ipcMain: {handle() {}}, senderTrust: {isTrustedSender: () => true}, storageRootDirectory: f.folder});
  await host.applicationSettings.updateValue({key: ASSISTANT_DEFAULT_MODEL_SETTING, value: {provider: "openai", modelId: "synthetic/read-drain"}});
  await host.applicationSecrets.setSecret("assistant.openai.apiKey", "synthetic-read-drain-key");
  const app = host.getFrontierAssistant(); assert.ok(app);
  const caller = await app.resolveCaller({key: {}, isCurrent: () => true, canDecide: () => true}, f.workspaceId); assert.ok(caller);
  const opened = await app.port.execute(createFrontierAssistantRequest({version: FRONTIER_ASSISTANT_VERSION,
    workspaceId: f.workspaceId, kind: "open"}, randomUUID()), caller); assert.ok(opened.ok, JSON.stringify(opened));
  const request = createFrontierAssistantRequest({version: FRONTIER_ASSISTANT_VERSION, workspaceId: f.workspaceId,
    kind: "read", sessionId: opened.value.sessionId}, randomUUID());
  hold = true;
  const read = app.port.execute(request, caller); await entered.promise;
  const shutdown = host.shutdownBackgroundTasks(); void shutdown.then(() => {completed = true;}, () => {});
  try {
    await new Promise(resolve => setTimeout(resolve, 25));
    assert.equal(completed, false); assert.equal(delegated, 0);
    assert.equal((await app.port.execute(request, caller)).ok, false, "Close must deny another request without entering policy.");
    finish.release();
    assert.equal((await read).ok, false, "The original authorizer runs, but closed ownership cannot publish its result.");
    await shutdown;
    assert.equal(completed, true); assert.equal(delegated, 1); assert.deepEqual(stages, []);
    assert.equal(await app.port.observeOriginalSettlement(), true);
  } finally {
    finish.release(); await read; await shutdown;
  }
}, 60_000);
