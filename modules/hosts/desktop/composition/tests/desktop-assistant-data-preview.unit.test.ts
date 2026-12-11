// @vitest-environment node
import assert from "node:assert/strict";
import {AsyncLocalStorage} from "node:async_hooks";
import {randomUUID} from "node:crypto";
import {join} from "node:path";
import {it, onTestFinished, vi} from "vitest";
import {composeDesktopHost} from "../composeDesktopHost";
import type {composeInAppHeadlessForward} from "../../../shared/composition/composeInAppHeadlessForward";
import {composeHeadlessHostAutomation} from "../../../shared/composition/composeHeadlessHostAutomation";
import {hostAutomationFixture} from "../../../shared/composition/tests/headless-host-automation.fixture";
import {trainingPublicFixture} from "../../../shared/composition/tests/headless-model-training-public-fixture";
import type {StructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {HEADLESS_CONTRACT_VERSION as version} from "../../../../contracts/headless";
import {normalizeIngestionTaskId, normalizeIngestionTaskFileId} from "../../../../contracts/ingestion";
import type {DesktopHeadlessAuthoringWireGrant} from "../../../../adapters/transport/headless-loopback";

const captured = vi.hoisted(() => ({ports: undefined as Parameters<typeof composeInAppHeadlessForward>[0] | undefined}));
function capturedPorts(): Parameters<typeof composeInAppHeadlessForward>[0] | undefined {return captured.ports;}
vi.mock("../../../shared/composition/composeInAppHeadlessForward", async original => {
  const actual = await original<typeof import("../../../shared/composition/composeInAppHeadlessForward")>();
  return {...actual, composeInAppHeadlessForward(...args: Parameters<typeof actual.composeInAppHeadlessForward>) {
    captured.ports = args[0]; return actual.composeInAppHeadlessForward(...args);
  }};
});

async function reached(pending: Promise<unknown>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {await Promise.race([pending, new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Original Root preview did not reach its held store.")), 20_000);
  })]);} finally {if (timer) clearTimeout(timer);}
}

for (const family of ["local", "provider"] as const)
it(`actual Desktop Root registers ${family} preview before its original owned-store I/O`, async () => {
  captured.ports = undefined;
  const f = await trainingPublicFixture(cleanup => onTestFinished(cleanup));
  const tagged = new AsyncLocalStorage<boolean>(), entered = Promise.withResolvers<void>(), finish = Promise.withResolvers<void>();
  const originalTransaction = f.documents.runInOwnedTransaction!;
  let hold = false, transactions = 0;
  const documents: StructuredDocumentStore = {...f.documents, async runInOwnedTransaction(work, beforeCommit) {
    if (tagged.getStore()) {transactions++; if (hold) {entered.resolve(); await finish.promise;}}
    return Reflect.apply(originalTransaction, f.documents, [work, beforeCommit]);
  }};
  const base = hostAutomationFixture(documents);
  const grant: DesktopHeadlessAuthoringWireGrant = {organizationId: f.identity.organizationId, principalId: f.identity.principalId,
    registeredClientId: randomUUID(), workspaceIds: [f.workspaceId], operations: [], planReview: true, isCurrent: () => true};
  const assembly = composeHeadlessHostAutomation({...base.options, catalog: {...base.options.catalog, managed: false, enablePlanReview: true,
    async forward(request) {
      const preview = captured.ports?.dataPreview; assert.ok(preview);
      const result = await tagged.run(true, () => request.operation === "data.prepare-local-file"
        ? preview.execute(request, grant) : request.operation === "data.prepare-provider-file" && preview.executeProvider
          ? preview.executeProvider(request, grant) : Promise.reject(new Error("Unexpected preview operation.")));
      return result.result;
    }}});
  const host = composeDesktopHost({localIdentity: f.identity, persistence: {...f, documents}, runtimeDataRootDirectory: f.folder,
    headlessHostAutomation: {assembly, registeredClientId: "synthetic-root-preview"},
    settings: {localSettingsFilePath: join(f.folder, "application-settings.json")},
    pythonRuntimeLaunch: {command: "__unavailable_preview_fixture_runtime__", args: ["absent.py"], cwd: f.folder}, logSink() {}});
  let held: Awaited<ReturnType<typeof assembly.admission.acquire>> | undefined, retired = false;
  f.attachHost({async shutdownBackgroundTasks() {
    if (held?.kind === "admitted" && !retired) {assert.equal(await held.lease.retire(), "retired"); retired = true;}
    await host.shutdownBackgroundTasks();
  }});
  host.registerDesktopIpc({ipcMain: {handle() {}}, senderTrust: {isTrustedSender: () => true},
    storageRootDirectory: f.folder, runtimeRootDirectory: join(f.folder, "runtime")});
  assert.ok(host.getHeadlessLocalFileSelection());
  const preview = capturedPorts()?.dataPreview; assert.ok(preview);
  const input = {hostIncarnationId: assembly.hostIncarnationId, workspaceId: f.workspaceId,
    taskId: normalizeIngestionTaskId("task.root-preview"), fileId: normalizeIngestionTaskFileId("file.root-preview"), taskRevision: 1};
  const outside = await tagged.run(true, () => family === "local" ? preview.execute({version, operation: "data.prepare-local-file", input}, grant)
    : preview.executeProvider!({version, operation: "data.prepare-provider-file", input}, grant));
  assert.equal(outside.result.ok, false); assert.equal(transactions, 0, "No selected frame means no original store callback.");
  held = await assembly.admission.acquire({...base.owner, organizationId: f.identity.organizationId, principalId: f.identity.principalId,
    workspaceId: f.workspaceId}); assert.equal(held.kind, "admitted");
  const toolName = family === "local" ? "aisb_preview_selected_local_file" : "aisb_preview_selected_provider_file";
  assert.ok(assembly.broker.listTools()?.some(tool => tool.name === toolName));
  const invocation = assembly.tools.prepare({name: toolName, argumentsJson: JSON.stringify(input)},
    {signal: new AbortController().signal, isCurrent: () => true}); assert.ok(invocation);
  hold = true; const pending = invocation.invoke();
  try {
    await reached(entered.promise); assert.ok(transactions > 0);
    assert.equal(await invocation.isSettled(), false);
    finish.resolve(); await pending;
    assert.equal(await invocation.isSettled(), true);
    for (const key of ["runtime-task-registry", "comfyui-image-runtime", "artifact-local"])
      assert.equal(host.getFeatureLifecycleState().find(row => row.featureKey === key)?.loaded, false, key);
  } finally {finish.resolve(); await pending;}
}, 45_000);
