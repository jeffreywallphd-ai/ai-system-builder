import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import path from "node:path";
import test from "node:test";
import {Client} from "@modelcontextprotocol/client";
import {StdioClientTransport} from "@modelcontextprotocol/client/stdio";
import {composeDesktopHost} from "../../../../hosts/desktop/composition/composeDesktopHost";
import {trainingPublicFixture} from "../../../../hosts/shared/composition/tests/headless-model-training-public-fixture";
import {closeFixtureOwners} from "../../../../hosts/shared/composition/tests/headless-model-download-root-fixture";
import {HEADLESS_CONTRACT_VERSION, HEADLESS_PLAN_STEP_PATH} from "../../../../contracts/headless";
import {readStrictPassiveRecord} from "../../../../contracts/shared";
import {HEADLESS_TRAINING_RESOURCE_SETTINGS as keys} from "../../../../contracts/settings";
import {readStructuredTrainingPlanAttemptByPlan} from "../../../../adapters/persistence/system-builder/createStructuredHeadlessTrainingPlanTaskStore";

function result(response: Awaited<ReturnType<Client["callTool"]>>): any {
  assert.ok(Array.isArray(response.content));
  const block = response.content.find((item: any) => item.type === "text"); assert.ok(block && "text" in block);
  return JSON.parse(block.text as string);
}

test("official MCP uses real Desktop input/limit review, exact plan consent and separate training controls", {timeout: 30000}, async t => {
  const cleanup: (() => Promise<void>)[] = [];
  let client: Client | undefined;
  t.after(() => closeFixtureOwners(() => client?.close() ?? Promise.resolve(), async () => {
    for (const close of cleanup.reverse()) await close();
  }));
  const f = await trainingPublicFixture(close => cleanup.push(close));
  const host = composeDesktopHost({persistence: f, localIdentity: f.identity, runtimeDataRootDirectory: f.folder,
    pythonRuntimeLaunch: {command: path.join(f.folder, "no-training-worker.exe"), args: [], cwd: f.folder},
    artifactRepo: {huggingFaceTokenConfigFilePath: path.join(f.folder, "unused-token.json")},
    settings: {localSettingsFilePath: path.join(f.folder, "settings.json")}, logSink() {}});
  f.attachHost(host);
  for (const [key, value] of [[keys.memoryMiB, 1024], [keys.modelCopyMiB, 8], [keys.resultMiB, 8], [keys.durationMinutes, 1]] as const)
    await host.applicationSettings.updateValue({key, value});
  host.registerDesktopIpc({ipcMain: {handle() {}}, senderTrust: {isTrustedSender: () => true}, storageRootDirectory: f.folder});
  const connector = host.getHeadlessConnection(); assert.ok(connector);
  const pairing = await connector.beginPairing(f.workspaceId, () => true, "plan-review"); assert.equal(pairing.status, "ready");
  if (pairing.status !== "ready") return;
  const paired = await f.post(pairing, "/aisb-headless/v1/pair", {pairingCode: pairing.pairingCode}); assert.ok(paired.ok);
  const transport = new StdioClientTransport({command: process.execPath,
    args: ["--import", "tsx", path.resolve("modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts")],
    cwd: process.cwd(), stderr: "ignore", env: {TSX_DISABLE_CACHE: "1", NODE_OPTIONS: process.env.NODE_OPTIONS ?? "",
      AISB_HEADLESS_ENABLE_PLAN_REVIEW: "1", AISB_HEADLESS_ENABLE_MODEL_TASK_CONTROL: "1",
      AISB_HEADLESS_ENDPOINT: pairing.endpoint, AISB_HEADLESS_FINGERPRINT: pairing.fingerprint,
      AISB_HEADLESS_CREDENTIAL: paired.value.credential}});
  client = new Client({name: "synthetic-public-training", version: "1"});
  await client.connect(transport, {timeout: 10000});
  const tools = (await client.listTools()).tools;
  assert.equal(tools.find(tool => tool.name === "aisb_cancel_model_training")?.annotations?.readOnlyHint, false);
  const described = result(await client.callTool({name: "aisb_host_describe", arguments: {}})); assert.ok(described.ok);
  assert.ok(described.value.operations.includes("models.preview-training-inputs"));
  const target = {hostIncarnationId: described.value.hostIncarnationId, workspaceId: f.workspaceId};
  const recorded = result(await client.callTool({name: "aisb_model_metadata", arguments: {...target,
    selection: {kind: "record", modelRecordId: f.model.modelRecordId}}})); assert.ok(recorded.ok);
  const model = {modelRecordId: recorded.value.model.modelRecordId, updatedAt: recorded.value.model.updatedAt};
  const dataset = {datasetId: f.dataset.datasetId, versionId: f.dataset.versionId, versionDigest: f.dataset.versionDigest};
  const reviewed = result(await client.callTool({name: "aisb_model_workflow", arguments: {...target,
    selection: {kind: "training-inputs", model, dataset}}})); assert.ok(reviewed.ok, JSON.stringify(reviewed));
  assert.equal(reviewed.value.verification.inputBytes, "not-checked");
  assert.equal(reviewed.value.verification.resourceAdmission, "not-checked");
  assert.equal(reviewed.value.resourcePolicy.memoryBytes, 1024 ** 3);
  const step = {operation: "models.train", idempotencyKey: randomUUID(), name: "Synthetic training", model, dataset,
    training: {trainingTask: "llm-instruction", method: "lora", commonParameters: {maxSteps: 1, seed: 0}, validation: {enabled: false}},
    resourcePolicy: reviewed.value.resourcePolicy};
  const prepared = result(await client.callTool({name: "aisb_preview_build_plan", arguments: {...target, steps: [step]}}));
  assert.ok(prepared.ok, JSON.stringify(prepared)); assert.equal(prepared.value.version, "aisb-build-plan-preview-v15");
  const submitted = result(await client.callTool({name: "aisb_request_build_plan_approval", arguments: {...target,
    steps: [step], fingerprint: prepared.value.fingerprint}})); assert.ok(submitted.ok, JSON.stringify(submitted));
  assert.equal(submitted.value.status, "pending");
  assert.equal(submitted.value.revision, 1);
  const ownedScope = {organizationId: f.identity.organizationId, principalId: f.identity.principalId,
    registeredClientId: paired.value.registeredClientId, workspaceId: f.workspaceId};
  async function assertNoOwnedAttempt() {
    let reads = 0;
    const owner = {...f.organizationDocuments, async readDocument<T>(collection: string, key: string) {
      const record = await f.organizationDocuments.readDocument<T>(collection, key);
      reads++;
      assert.ok(record === undefined, "The original training attempt index must have no row.");
      return record;
    }};
    assert.equal(await readStructuredTrainingPlanAttemptByPlan(owner, ownedScope, target.hostIncarnationId,
      prepared.value.fingerprint, 1), undefined);
    assert.equal(reads, 1, "The original owner must read the exact attempt index.");
  }
  await assertNoOwnedAttempt();
  const pendingStep = {...target, fingerprint: prepared.value.fingerprint, approvalRevision: submitted.value.revision, step: 1};
  const unapproved = await client.callTool({name: "aisb_run_approved_build_step", arguments: pendingStep});
  assert.equal(unapproved.isError, true);
  assert.deepEqual(result(unapproved), {ok: false, code: "headless.operation-unconfirmed"});
  await assertNoOwnedAttempt();
  const originalDenial = readStrictPassiveRecord(await f.post(pairing, HEADLESS_PLAN_STEP_PATH, {
    version: HEADLESS_CONTRACT_VERSION, operation: "plan.run-step", input: pendingStep,
  }, paired.value.credential), ["ok", "code"]);
  assert.ok(originalDenial.ok === false && originalDenial.code === "headless.forbidden",
    "The original Desktop service must refuse the exact pending step.");
  const current = result(await client.callTool({name: "aisb_build_plan_approval_status", arguments: {...target,
    fingerprint: prepared.value.fingerprint}}));
  assert.ok(current.ok);
  assert.equal(current.value.status, "pending");
  assert.equal(current.value.revision, submitted.value.revision);
  await assertNoOwnedAttempt();
  const pendingTask = await client.callTool({name: "aisb_model_workflow", arguments: {...target,
    selection: {kind: "training-task", task: {kind: "plan-step", fingerprint: prepared.value.fingerprint, step: 1}}}});
  assert.equal(pendingTask.isError, true);
  assert.deepEqual(result(pendingTask), {ok: false, code: "headless.forbidden"});
  const changed = result(await client.callTool({name: "aisb_preview_build_plan", arguments: {...target,
    steps: [{...step, resourcePolicy: {...step.resourcePolicy, memoryBytes: 2 * 1024 ** 3}}]}}));
  assert.deepEqual(changed, {ok: false, code: "headless.stale"});
  const unsafe = await client.callTool({name: "aisb_model_workflow", arguments: {...target,
    selection: {kind: "training-inputs", model: {...model, localPath: "PRIVATE"}, dataset}}});
  assert.equal(unsafe.isError, true);
  const unknown = result(await client.callTool({name: "aisb_cancel_model_training", arguments: {...target,
    selection: {kind: "task", taskId: randomUUID()}}}));
  assert.equal(unknown.ok, false, "A task ID cannot supply accepted lineage or ownership.");
  assert.equal((await host.readPythonRuntimeStatus()).supervisorStatus, "stopped");
  assert.equal(host.getFeatureLifecycleState().find(entry => entry.featureKey === "model-registry")?.loaded, false);
  assert.equal(f.reads(), 0, "No model provider or external transfer is involved.");
});
