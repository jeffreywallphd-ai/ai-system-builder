/** Explicit actual-runtime qualification; outside automatic test discovery.
 * Source/unit checks must never execute this file. See README for admission. */
import assert from "node:assert/strict";
import { mkdir, realpath, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { composeDesktopHost } from "../../../../modules/hosts/desktop/composition/composeDesktopHost";
import { trainingPublicFixture } from "../../../../modules/hosts/shared/composition/tests/headless-model-training-public-fixture";
import { createLocalModelRegistryAdapter } from "../../../../modules/adapters/persistence/model";
import { HEADLESS_TRAINING_RESOURCE_SETTINGS as keys } from "../../../../modules/contracts/settings";
import { HEADLESS_PLAN_STEP_CLIENT_TIMEOUT_MS } from "../../../../modules/contracts/headless";
import { createPublicTrainingRuntimeDiagnostics, exercisePublicTrainingWorkflow } from "./public-training-workflow";
import { PUBLIC_MODEL_HOST_CPU_LIMITS as limits, PUBLIC_MODEL_HOST_WORKER_ARGS, closePublicModelHostFixture, publicModelHostEnvironment, publicModelHostTemporaryParent, preparePublicModelHostObservation,
  readPinnedPublicModelHostInputs, requirePublicModelHostExecution, preparePublicTrainingRuntimeDiagnostic, type PublicModelHostStage } from "./public-model-host-inputs";

let stage: PublicModelHostStage = "admission";
let publicCode: string | undefined;
let diagnostics: ReturnType<typeof createPublicTrainingRuntimeDiagnostics> | undefined;
const facts = { originalShutdownConfirmed: false, freshFixtureRemoved: false, observations: 0, progressObservations: 0 };

async function unusedPort() {
  const listener = createServer();
  await new Promise<void>((done, reject) => { listener.once("error", reject); listener.listen(0, "127.0.0.1", done); });
  const address = listener.address(); assert.ok(address && typeof address !== "string");
  await new Promise<void>((done, reject) => listener.close(error => error ? reject(error) : done()));
  return address.port;
}

async function main() {
  requirePublicModelHostExecution(process.env, process.argv);
  stage = "input-check";
  const selected = await readPinnedPublicModelHostInputs(process.env);
  const previousFetch = globalThis.fetch, environment = new Map<string, string | undefined>();
  const restore = () => { for (const [key, value] of environment) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } };
  const set = (key: string, value?: string) => { if (!environment.has(key)) environment.set(key, process.env[key]); if (value === undefined) delete process.env[key]; else process.env[key] = value; };
  const cleanup: (() => Promise<void>)[] = [];
  let client: Client | undefined;
  try {
    stage = "fixture";
    const temporaryParent = await publicModelHostTemporaryParent(process.env.LOCALAPPDATA);
    set("TEMP", temporaryParent); set("TMP", temporaryParent);
    const f = await trainingPublicFixture(close => cleanup.push(close), true);
    // That shared fixture substitutes supplier fetches. Restore native transport
    // before the real original Python client is composed; provider IO is denied
    // separately below. No successful runtime reply is simulated.
    globalThis.fetch = previousFetch;
    const cache = path.join(f.folder, "actual-model-cache"); await mkdir(cache);
    const modelPath = path.join(cache, "tiny"); await mkdir(modelPath);
    for (const [name, bytes] of selected.model.files) await writeFile(path.join(modelPath, name), bytes, { flag: "wx" });
    const port = await unusedPort();
    const runtimeEnvironment = publicModelHostEnvironment(process.env, f.folder, port);
    for (const key of Object.keys(process.env)) if (!(key in runtimeEnvironment)) set(key);
    for (const [key, value] of Object.entries(runtimeEnvironment)) set(key, value);
    diagnostics = createPublicTrainingRuntimeDiagnostics(`http://127.0.0.1:${port}`, previousFetch);
    globalThis.fetch = diagnostics.fetch;
    const registry = createLocalModelRegistryAdapter({ rootDirectory: f.folder, documents: f.organizationDocuments,
      filePath: path.join(f.folder, "unused-models.json"), discovery: { enabled: false } });
    await registry.registerDownloadedModel({ workspaceId: f.workspaceId, modelRecordId: "model.actual-public-tiny",
      provider: "unknown", modelId: "aisb-testing/tiny-qwen2-v1", displayName: "Generated Tiny qualification input", source: "local",
      artifactForm: "full-model", inferenceMode: "causal", taskTags: ["text-generation"], serializationFormat: "safetensors", localPath: modelPath });
    stage = "root";
    const host = composeDesktopHost({ persistence: f, localIdentity: f.identity, runtimeDataRootDirectory: f.folder,
      pythonRuntimeLaunch: { command: selected.python, args: PUBLIC_MODEL_HOST_WORKER_ARGS, cwd: await realpath(path.resolve("modules/adapters/runtime/python/worker")) },
      settings: { localSettingsFilePath: path.join(f.folder, "settings.json") },
      artifactRepo: { huggingFaceTokenConfigFilePath: path.join(f.folder, "unused-token.json"),
        huggingFaceFetchImplementation: async () => { throw new Error("This fixed local qualification does not contact a supplier."); } }, logSink() {} });
    f.attachHost({ async shutdownBackgroundTasks() { await host.shutdownBackgroundTasks(); facts.originalShutdownConfirmed = true; } });
    for (const [key, value] of [[keys.memoryMiB, limits.processMemoryBytes / 1024 ** 2], [keys.modelCopyMiB, limits.modelCopyMiB],
      [keys.resultMiB, limits.resultMiB], [keys.durationMinutes, limits.maximumDurationSeconds / 60]] as const)
      await host.applicationSettings.updateValue({ key, value });
    host.registerDesktopIpc({ ipcMain: { handle() {} }, senderTrust: { isTrustedSender: () => true },
      storageRootDirectory: f.folder, runtimeRootDirectory: path.join(f.folder, "runtime") });
    stage = "pair";
    const connector = host.getHeadlessConnection(); assert.ok(connector);
    const pairing = await connector.beginPairing(f.workspaceId, () => true, "plan-review"); assert.equal(pairing.status, "ready");
    if (pairing.status !== "ready") throw new Error("The original pairing owner is unavailable.");
    const paired = await f.post(pairing, "/aisb-headless/v1/pair", { pairingCode: pairing.pairingCode }); assert.equal(paired.ok, true);
    client = new Client({ name: "bounded-public-model-qualification", version: "1" });
    await client.connect(new StdioClientTransport({ command: process.execPath, cwd: process.cwd(), stderr: "ignore",
      args: ["--import", "tsx", path.resolve("modules/adapters/transport/headless-mcp/serveHeadlessMcpReadAdapter.mts")],
      env: { AISB_HEADLESS_ENABLE_PLAN_REVIEW: "1", AISB_HEADLESS_ENDPOINT: pairing.endpoint, AISB_HEADLESS_FINGERPRINT: pairing.fingerprint,
        AISB_HEADLESS_CREDENTIAL: paired.value.credential, NODE_OPTIONS: process.env.NODE_OPTIONS ?? "", TSX_DISABLE_CACHE: "1" },
    }), { timeout: 10_000 });
    const call = async (name: string, args: Record<string, unknown>) => {
      const response = await client!.callTool({ name, arguments: args },
        { timeout: name === "aisb_run_approved_build_step" ? HEADLESS_PLAN_STEP_CLIENT_TIMEOUT_MS : 10_000 });
      const block = response.content?.[0]; assert.ok(block?.type === "text" && typeof block.text === "string" && block.text.length <= 128 * 1024);
      const result = JSON.parse(block.text);
      if (result.ok !== true && typeof result.code === "string" && /^headless\.[a-z-]{1,64}$/.test(result.code)) publicCode = result.code;
      assert.equal(result.ok, true, "An original public Model operation did not succeed."); return result.value;
    };
    await exercisePublicTrainingWorkflow({call, workspaceId: f.workspaceId, modelRecordId: "model.actual-public-tiny", facts,
      dataset: {datasetId: f.dataset.datasetId, versionId: f.dataset.versionId, versionDigest: f.dataset.versionDigest},
      phase(value) {stage = value;}, async approve(fingerprint) {
      const approvals = host.getHeadlessPlanApprovals(); assert.ok(approvals);
      const selection = { workspaceId: f.workspaceId, registeredClientId: paired.value.registeredClientId, fingerprint };
      const opened = await approvals.open(selection, { channel: "app-popup", isCurrent: () => true }); assert.equal(opened.ok, true);
      const approved = await approvals.decide(selection, { fingerprint, expectedRevision: 1,
        decision: { kind: "approve", mode: "whole-plan" } }, { channel: "app-popup", isCurrent: () => true }); assert.equal(approved.ok, true);
    }});
    // Recheck the untouched pinned source after all actual model effects.
    await readPinnedPublicModelHostInputs(process.env);
    assert.equal(f.reads(), 0); stage = "shutdown";
  } finally {
    // Preserve the operation that failed. Cleanup cannot erase its diagnostic.
    try { await client?.close(); }
    finally {
      try { facts.freshFixtureRemoved = await closePublicModelHostFixture(cleanup); }
      finally { globalThis.fetch = previousFetch; restore(); }
    }
  }
  assert.ok(facts.originalShutdownConfirmed && facts.freshFixtureRemoved); stage = "complete";
}

function errorKind(error: unknown): "Error" | "AssertionError" | "TypeError" | "RangeError" {
  return error instanceof Error && ["AssertionError", "TypeError", "RangeError"].includes(error.name)
    ? error.name as "AssertionError" | "TypeError" | "RangeError" : "Error";
}
async function run() {
  requirePublicModelHostExecution(process.env, process.argv);
  const record = await preparePublicModelHostObservation(path.resolve("."));
  let diagnosticRecord: Awaited<ReturnType<typeof preparePublicTrainingRuntimeDiagnostic>> | undefined;
  try {diagnosticRecord = await preparePublicTrainingRuntimeDiagnostic(path.resolve("."), record.recordId);} catch { /* Optional diagnostics never grant qualification. */ }
  let failure: ReturnType<typeof errorKind> | null = null;
  try { await main(); } catch (error) { failure = errorKind(error); }
  const observation = { schema_version: "public-model-host-observation-v1", status: failure ? "failed" : "passed", stage,
    ...facts, errorKind: failure, publicCode: publicCode ?? null, modelQualityTested: false };
  await record(observation);
  try {if (diagnostics) await diagnosticRecord?.(diagnostics.snapshot());} catch { /* Retain the original outcome if telemetry is unavailable. */ }
  process.stdout.write(JSON.stringify(observation) + "\n");
  if (failure) process.exitCode = 1;
}
if (require.main === module) void run().catch((error: unknown) => {
  // Absent/partial durable evidence is unknown, never proof of shutdown or a pass.
  process.stderr.write(JSON.stringify({ status: "unconfirmed", code: "public-model-host.unqualified", stage, errorKind: errorKind(error), modelQualityTested: false }) + "\n");
  process.exitCode = 1;
});
