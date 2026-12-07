import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import {EventEmitter} from "node:events";
import {PassThrough} from "node:stream";
import fs from "node:fs/promises";
import {syncBuiltinESMExports} from "node:module";
import {link, lstat, mkdir, mkdtemp, readFile, realpath, readdir, rm, rmdir, unlink, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import test, {type TestContext} from "node:test";
import {readModelDownloadSource} from "../../../../contracts/model";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {TaskType, type RuntimeTaskRecord} from "../../../../contracts/runtime";
import type {PythonRuntimePort} from "../../../../application/ports/runtime";
import type {ApprovedModelSourceDownloadRequest, ApprovedModelSourceDownloadTask, StoreGeneratedModelRequest, StoreGeneratedModelResult} from "../../../../application/ports/model";
import {ModelDownloadTasksUseCase} from "../../../../application/use-cases/model/model-download-tasks.use-case";
import {createLocalGeneratedModelStorageAdapter} from "../../../model/local";
import {createPythonRuntimeTaskRegistryAdapter} from "../createPythonRuntimeTaskRegistryAdapter";
import {createPythonRuntimeAdapterFoundation} from "../createPythonRuntimePort";
import {createPythonRuntimeHttpClient} from "../client/createPythonRuntimeHttpClient";
import {prepareModelSourceRecipient, type ModelSourceRecipient} from "../client/modelSourceRecipient";
import {MODEL_SOURCE_IDENTITY_VERSION, modelSourceIdentityMac, type ModelSourceIdentityProof, type RuntimeFilesystemIdentity} from "../client/modelSourceIdentity";
import {OWNED_RUNTIME_READY_PREFIX} from "../supervisor/ownedPythonRuntimeProof";
import type {CapturedModelSourceTask} from "../client/modelSourceTaskSession";

const taskId = "11111111-1111-4111-8111-111111111111", revision = "a".repeat(40), modelId = "fixture/model";
const workspaceId = createWorkspaceId("workspace.source-acquisition");
const runtime = {runtimeId: "synthetic-source-acquisition", workerStartedAt: "2026-11-19T00:00:00+00:00"};
const hash = (value: unknown) => "sha256:" + createHash("sha256").update(JSON.stringify(value)).digest("hex");
const data = {"config.json": Buffer.from('{"model_type":"synthetic"}'), "model.safetensors": Buffer.from("synthetic-closed-weight-fixture"), "tokenizer.json": Buffer.from("{}")};

async function fixture(t: TestContext, queued = false, completionProtocol = false) {
  const boundary = await realpath(tmpdir()), base = await mkdtemp(path.join(boundary, "source-acquisition-"));
  const original = await lstat(base, {bigint: true}), cacheRoot = path.join(base, "cache"); await mkdir(cacheRoot);
  t.after(async () => {
    const after = await lstat(base, {bigint: true}); assert.equal(path.dirname(base), boundary); assert.equal(await realpath(base), base);
    assert.ok(after.isDirectory() && !after.isSymbolicLink()); assert.equal(after.dev, original.dev); assert.equal(after.ino, original.ino);
    await rm(base, {recursive: true}); // Only this positively identified fresh disposable fixture.
  });
  const source = readModelDownloadSource({provider: "huggingface", modelId, revision, format: "transformers-safetensors", license: {kind: "unknown"},
    files: Object.entries(data).map(([name, bytes]) => ({path: name, sizeBytes: bytes.length,
      integrity: name.endsWith("safetensors") ? {algorithm: "sha256", digest: createHash("sha256").update(bytes).digest("hex")} :
        {algorithm: "git-blob-sha1", digest: createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex")}})),
    totalBytes: Object.values(data).reduce((sum, bytes) => sum + bytes.length, 0), excludedFileCount: 0,
    sourceVerification: "provider-metadata", bytesVerification: "not-checked", runtimeReadiness: "not-checked"}, {provider: "huggingface", modelId, revision});
  const request: ApprovedModelSourceDownloadRequest = {requestId: taskId, workspaceId, sourceManifest: {source, manifestDigest: hash(source)},
    maximumDurationSeconds: 10, allowedOrigins: ["https://huggingface.co"]};
  let current = true, allowed = true, workerLive = true, phase = "prepared", issued: any, receipt: any;
  let sourceFiles = "", snapshot = "", stores = 0, sourcePosts = 0, cleanupEffects = 0, settlementEffects = 0, genericReads = 0;
  let dropObserved = false, dropSettled = false, dropStart = false, readonlyFailure = false;
  let ordinaryStatus = "running";
  let genericStart: ((body: any) => Promise<Response>) | undefined;
  let finalAck: (() => Promise<void>) | undefined;
  let nativeDone = true, nativeReleased = false;
  let nativeCompletionHook: ((release: boolean) => Promise<void>) | undefined;
  let sourceReadHook: (() => Promise<void>) | undefined;
  let currentHook: (() => void) | undefined;
  let captureTask: ((task: CapturedModelSourceTask) => CapturedModelSourceTask) | undefined;
  let policyHook: (() => void) | undefined;
  let storageHook: ((request: StoreGeneratedModelRequest) => Promise<StoreGeneratedModelResult>) | undefined;
  const calls: string[] = [], transportErrors: string[] = [];
  const storage = createLocalGeneratedModelStorageAdapter({env: {HF_HUB_CACHE: cacheRoot}, maximumSourceBytes: 4096, maximumSourceFiles: 16});
  const binding = () => ({version: "model-source-task-binding-v1", taskId: issued.requestId,
    acquisitionId: issued.payload.sourceTransfer.acquisitionId, handoffId: issued.payload.sourceTransfer.handoffId,
    modelId, revision, manifestDigest: request.sourceManifest.manifestDigest});
  const status = () => ({requestId: issued.requestId, phase, binding: binding(), receivedBytes: ["prepared", "cancelled", "failed"].includes(phase) ? 0 : source.totalBytes,
    totalBytes: source.totalBytes, cleanupPending: ["running", "awaiting-receiver", "acknowledging", "uncertain"].includes(phase),
    receiverSettlementPending: phase === "acknowledged", startAcknowledgementUnconfirmed: false, ...(receipt ? {receipt} : {})});
  const facts = async (filename: string) => {
    const value = await lstat(filename, {bigint: true});
    return [value.dev.toString(), value.ino.toString(), value.mode.toString(), "0", "0"] as RuntimeFilesystemIdentity;
  };
  async function produce() {
    const transfer = issued.payload.sourceTransfer, root = path.join(cacheRoot, ".aisb-model-source-transfers", transfer.acquisitionId);
    const receiver = path.join(root, "receiver"); sourceFiles = path.join(root, "source", "synthetic-stage");
    snapshot = path.join(receiver, transfer.handoffId, "models--fixture--model", "snapshots", revision);
    await mkdir(sourceFiles); await mkdir(snapshot, {recursive: true}); const files = [];
    for (const [name, bytes] of Object.entries(data)) {
      await writeFile(path.join(sourceFiles, name), bytes); await link(path.join(sourceFiles, name), path.join(snapshot, name));
      const stat = await lstat(path.join(snapshot, name), {bigint: true});
      files.push({path: name, device: stat.dev.toString(), inode: stat.ino.toString(), size: bytes.length});
    }
    const witness = hash({task: issued.requestId, handoff: transfer.handoffId, root: await facts(receiver)});
    receipt = {task_id: issued.requestId, handoff_id: transfer.handoffId, model_id: modelId, revision,
      manifest_digest: request.sourceManifest.manifestDigest, recipient_witness: witness, file_count: 3, size_bytes: source.totalBytes,
      receipt_digest: hash({task: issued.requestId, handoff: transfer.handoffId, manifest: request.sourceManifest.manifestDigest, recipient: witness, files})};
    phase = "awaiting-receiver";
  }
  const fetcher = async (url: unknown, init?: RequestInit): Promise<Response> => {
    const endpoint = new URL(String(url)).pathname; calls.push(endpoint);
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (endpoint === "/health") return Response.json({healthy: workerLive, status: {status: workerLive ? "ready" : "error", ...runtime}});
    if (endpoint === "/capabilities") return Response.json({runtimeId: runtime.runtimeId, capabilities: ["ensure-model-download.source-identity-v1",
      "ensure-model-download.exact-revision-v1", "ensure-model-download.source-manifest-v1", "ensure-model-download.source-transfer-v1", "ensure-model-download.source-session-v1",
      ...(completionProtocol ? ["ensure-model-download.source-completion-v1"] : [])]});
    if (endpoint === "/models/source-identity") {
      const namespace = path.join(cacheRoot, ".aisb-model-source-transfers"), root = path.join(namespace, body.acquisitionId);
      const receiver = path.join(root, "receiver"), files = [];
      if (body.phase === "snapshot") for (const selected of source.files) {
        const filename = path.join(receiver, body.handoffId, "models--fixture--model", "snapshots", revision, selected.path);
        const stat = await lstat(filename, {bigint: true});
        files.push({path: selected.path, identity: await facts(filename), nlink: Number(stat.nlink), sizeBytes: Number(stat.size), mtimeNs: stat.mtimeNs.toString(), ctimeNs: stat.ctimeNs.toString()});
      }
      const proof: ModelSourceIdentityProof = {...body, version: MODEL_SOURCE_IDENTITY_VERSION,
        roots: {acquisition: await facts(root), source: await facts(path.join(root, "source")), receiver: await facts(receiver)},
        manifestDigest: body.phase === "roots" ? null : request.sourceManifest.manifestDigest, files};
      return Response.json({proof, mac: modelSourceIdentityMac(await readFile(path.join(namespace, body.acquisitionId + ".proof")), proof).toString("hex")});
    }
    if (endpoint === "/tasks/start") {
      if (!body.payload.sourceTransfer) return genericStart ? genericStart(body) : Response.json({requestId: body.requestId, taskType: body.taskType, accepted: true, status: "queued"});
      sourcePosts++; issued = body; if (!queued) await produce();
      if (dropStart) throw new Error("synthetic lost start reply");
      return Response.json({requestId: body.requestId, taskType: body.taskType, accepted: true, status: "queued", metadata: {runtimeId: runtime.runtimeId, workspaceId: body.metadata.workspaceId}});
    }
    if (endpoint.endsWith("/model-source")) {
      if (readonlyFailure) {readonlyFailure = false; throw new Error("synthetic lost read");}
      await sourceReadHook?.();
      return Response.json(status());
    }
    if (endpoint.endsWith("/model-source/cancel")) {
      assert.deepEqual(body, binding()); const cancelled = phase === "prepared" || phase === "cancelled";
      if (cancelled) phase = "cancelled"; return Response.json({cancelled, source: status()});
    }
    if (endpoint.endsWith("/model-source/completion")) {
      assert.equal(completionProtocol, true); assert.deepEqual(body.binding, binding());
      assert.equal(body.completionToken, issued.payload.sourceTransfer.completionToken);
      assert.equal(body.runtimeId, runtime.runtimeId); assert.equal(body.workerStartedAt, runtime.workerStartedAt);
      await nativeCompletionHook?.(body.release);
      const settled = nativeDone && ["acknowledged", "released", "failed", "cancelled"].includes(phase);
      if (body.release && settled) nativeReleased = true;
      return Response.json({version: "model-source-completion-v1", binding: binding(), completionToken: issued.payload.sourceTransfer.completionToken,
        ...runtime, settled, released: nativeReleased});
    }
    if (endpoint.endsWith("/acknowledgement")) {
      assert.equal(body.receiptDigest, receipt.receipt_digest);
      if (body.phase === "receiver-observed") {
        if (phase === "awaiting-receiver") {
          cleanupEffects++; for (const name of Object.keys(data)) await unlink(path.join(sourceFiles, name)); await rmdir(sourceFiles); phase = "acknowledged";
        }
        if (dropObserved) {dropObserved = false; throw new Error("synthetic lost observation reply");}
      } else {
        if (phase !== "released") {settlementEffects++; phase = "released";}
        if (dropSettled) {dropSettled = false; throw new Error("synthetic lost settlement reply");}
        await finalAck?.();
      }
      return Response.json(status());
    }
    if (endpoint.endsWith("/cancel")) return Response.json({requestId: endpoint.split("/").slice(-2)[0], taskType: "train-model", status: "running", cancelled: false});
    genericReads++; return Response.json({requestId: endpoint.split("/").slice(-1)[0], taskType: "train-model", status: ordinaryStatus});
  };
  const client = createPythonRuntimeHttpClient({baseUrl: "http://127.0.0.1:43111", authorizationToken: "synthetic-source-acquisition-token-0000000",
    environment: {HF_HUB_CACHE: cacheRoot}, captureProcessOwnership: () => () => {if (!workerLive) throw new Error("Synthetic worker retired.");},
    fetchImplementation: (async (...args: Parameters<typeof fetcher>) => {try {return await fetcher(...args);} catch (error) {transportErrors.push(String(error)); throw error;}}) as never});
  let installations = 0, preparations = 0;
  const registry = createPythonRuntimeTaskRegistryAdapter(client as PythonRuntimePort, {
    async ensureRuntimeReady() {installations++;}, async ensureRuntimeReadyWithoutInstalling() {preparations++;},
    modelSource: {cacheRoot, async captureSession() {
      const session = await client.captureModelSourceTaskSession(completionProtocol ? "original-completion-v1" : undefined);
      const transform = captureTask;
      return transform ? Object.freeze({...session, async start(...args: Parameters<typeof session.start>) {
        const result = await session.start(...args);
        return result.kind === "accepted" ? {...result, task: transform(result.task)} : result;
      }}) : session;
    }, storage: {async storeGeneratedModel(request) {
      stores++; return storageHook ? storageHook(request) : storage.storeGeneratedModel(request);
    }}},
  });
  const control = {isCurrent: () => {currentHook?.(); return current;}, stillAllowed: async () => {policyHook?.(); return allowed;}};
  let sourceTask: ApprovedModelSourceDownloadTask | undefined;
  const startSource = registry.startApprovedModelSource.bind(registry);
  registry.startApprovedModelSource = async (...args) => {const result = await startSource(...args);
    if (result.kind === "accepted") sourceTask = result.task; return result;};
  return {base, cacheRoot, request, registry, client, control, calls, fetcher, status, storage, produce, transportErrors,
    readSourceCompletion: async () => sourceTask?.readCompleted(),
    readSourceTask: async () => {assert.ok(sourceTask, "An accepted original handle is required."); return sourceTask.read();},
    cancelSourceTask: async () => {assert.ok(sourceTask, "An accepted original handle is required."); return sourceTask.cancel();},
    counts: () => ({stores, sourcePosts, cleanupEffects, settlementEffects, genericReads, installations, preparations}),
    deny() {allowed = false;}, retire() {current = false;}, worker(value: boolean) {workerLive = value;},
    dropObserved() {dropObserved = true;}, dropSettled() {dropSettled = true;}, dropStart() {dropStart = true;}, dropRead() {readonlyFailure = true;},
    storageHook(value: typeof storageHook) {storageHook = value;}, failEmpty() {phase = "failed";},
    livePolicy: () => allowed, policyHook(value: typeof policyHook) {policyHook = value;},
    finalAck(value: typeof finalAck) {finalAck = value;}, genericStart(value: typeof genericStart) {genericStart = value;},
    ordinaryStatus(value: string) {ordinaryStatus = value;},
    nativeDone(value: boolean) {nativeDone = value;}, nativeCompletionHook(value: typeof nativeCompletionHook) {nativeCompletionHook = value;},
    currentHook(value: typeof currentHook) {currentHook = value;}, captureTask(value: typeof captureTask) {captureTask = value;},
    sourceReadHook(value: typeof sourceReadHook) {sourceReadHook = value;},
  };
}

test("source Task starts without import, then persists exact bytes and settles before completion", async t => {
  const f = await fixture(t);
  assert.equal((await f.registry.startApprovedModelSource(f.request, f.control)).kind, "accepted", JSON.stringify({counts: f.counts(), calls: f.calls, errors: f.transportErrors}));
  assert.equal(f.counts().stores, 0, "Submission cannot block on persistent import.");
  const before = f.calls.length;
  await assert.rejects(f.registry.getTaskStatus(taskId), /captured original/);
  await assert.rejects(f.registry.cancelTask(taskId), /captured original/);
  assert.deepEqual((await f.registry.listTasks({workspaceId, taskTypes: [TaskType.MODEL_DOWNLOAD], includeCompleted: true})).tasks, []);
  assert.equal(f.calls.length, before); assert.equal(f.counts().stores, 0);
  const completed = await f.readSourceTask(); assert.equal(completed.status, "succeeded");
  assert.equal(await f.registry.readCompletedModelDownload(taskId), undefined);
  const privateCompletion = await f.readSourceCompletion();
  assert.equal(privateCompletion?.verifiedManifestDigest, f.request.sourceManifest.manifestDigest);
  for (const [name, bytes] of Object.entries(data)) assert.deepEqual(await readFile(path.join(privateCompletion!.localPath, name)), bytes);
  assert.doesNotMatch(JSON.stringify(completed), /localPath|sourceTransfer|acquisitionId|receipt_digest/);
  assert.deepEqual(f.counts(), {stores: 1, sourcePosts: 1, cleanupEffects: 1, settlementEffects: 1, genericReads: 0, installations: 0, preparations: 1});
  await f.readSourceTask(); assert.equal(f.counts().stores, 1);
  assert.deepEqual(await readdir(path.join(f.cacheRoot, ".aisb-model-source-transfers")), []);
});

test("original download settlement observation is inert until its sender and receiver actually retire", async t => {
  const f = await fixture(t, false, true), started = await f.registry.startApprovedModelSource(f.request, f.control);
  assert.equal(started.kind, "accepted"); if (started.kind !== "accepted") assert.fail();
  const observe = (started.task as typeof started.task & {isSettled?(): Promise<boolean>}).isSettled;
  assert.equal(typeof observe, "function");
  const before = f.counts(), calls = f.calls.length;
  for (let i = 0; i < 3; i++) assert.equal(await observe!(), false);
  assert.deepEqual(f.counts(), before); assert.equal(f.calls.length, calls);
  assert.equal((await f.readSourceTask()).status, "succeeded");
  assert.equal(await observe!(), false, "Local ACK/cleanup alone is not the original native job proof.");
  assert.equal(await started.task.refreshSettlement!(), true);
  assert.equal(await observe!(), true); const after = f.counts(), afterCalls = f.calls.length;
  f.deny(); f.retire(); f.worker(false);
  for (let i = 0; i < 3; i++) assert.equal(await observe!(), true);
  assert.deepEqual(f.counts(), after); assert.equal(f.calls.length, afterCalls);
});

test("original download settlement waits for the original final acknowledgement and local continuation", async t => {
  const f = await fixture(t, false, true); let entered!: () => void, release!: () => void;
  const enteredAck = new Promise<void>(resolve => entered = resolve), held = new Promise<void>(resolve => release = resolve);
  f.finalAck(async () => {entered(); await held;});
  const started = await f.registry.startApprovedModelSource(f.request, f.control);
  assert.equal(started.kind, "accepted"); if (started.kind !== "accepted") assert.fail();
  const observe = (started.task as typeof started.task & {isSettled?(): Promise<boolean>}).isSettled;
  assert.equal(typeof observe, "function");
  const pending = f.readSourceTask();
  try {
    await enteredAck; assert.equal(await observe!(), false);
    f.deny(); assert.equal(await observe!(), false);
  } finally {release(); await pending;}
  assert.equal(await observe!(), false);
  assert.equal(await started.task.refreshSettlement!(), true);
  assert.equal(await observe!(), true, "Confirmed old physical proof survives denied completion disclosure.");
  assert.equal(await f.readSourceCompletion(), undefined);
  const before = f.calls.length; assert.equal(await observe!(), true); assert.equal(f.calls.length, before);
});

for (const variant of ["business", "host", "worker"] as const) {
  test(`withdrawn ${variant} cannot manufacture original download settlement`, async t => {
    const f = await fixture(t), started = await f.registry.startApprovedModelSource(f.request, f.control);
    assert.equal(started.kind, "accepted"); if (started.kind !== "accepted") assert.fail();
    const observe = (started.task as typeof started.task & {isSettled?(): Promise<boolean>}).isSettled;
    assert.equal(typeof observe, "function");
    if (variant === "business") f.deny(); else if (variant === "host") f.retire(); else f.worker(false);
    assert.equal((await f.readSourceTask()).status, "unknown");
    const before = f.calls.length; assert.equal(await observe!(), false); assert.equal(f.calls.length, before);
  });
}

for (const variant of ["cancelled", "failed"] as const) {
  test(`original empty ${variant} receiver retirement cannot invent sender transport settlement`, async t => {
    const f = await fixture(t, true), started = await f.registry.startApprovedModelSource(f.request, f.control);
    assert.equal(started.kind, "accepted"); if (started.kind !== "accepted") assert.fail();
    const observe = (started.task as typeof started.task & {isSettled?(): Promise<boolean>}).isSettled;
    assert.equal(typeof observe, "function"); assert.equal(await observe!(), false);
    if (variant === "cancelled") await f.cancelSourceTask(); else {f.failEmpty(); await f.readSourceTask();}
    assert.equal(await observe!(), false, "An empty terminal receiver supplies no original DNS/connection closure proof.");
    const calls = f.calls.length; f.deny(); f.retire(); f.worker(false);
    assert.equal(await observe!(), false); assert.equal(f.calls.length, calls); assert.equal(f.counts().stores, 0);
    assert.deepEqual(await readdir(path.join(f.cacheRoot, ".aisb-model-source-transfers")), []);
  });
}

test("a lost original settlement acknowledgement supplies no proof until its saved acknowledgement is observed", async t => {
  const f = await fixture(t, false, true), started = await f.registry.startApprovedModelSource(f.request, f.control);
  assert.equal(started.kind, "accepted"); if (started.kind !== "accepted") assert.fail();
  const observe = (started.task as typeof started.task & {isSettled?(): Promise<boolean>}).isSettled;
  assert.equal(typeof observe, "function"); f.dropSettled();
  assert.equal((await f.readSourceTask()).status, "running"); assert.equal(await observe!(), false);
  const before = f.counts(), calls = f.calls.length;
  assert.equal(await observe!(), false); assert.deepEqual(f.counts(), before); assert.equal(f.calls.length, calls);
  assert.equal((await f.readSourceTask()).status, "succeeded"); assert.equal(await observe!(), false);
  assert.equal(await started.task.refreshSettlement!(), true); assert.equal(await observe!(), true);
  assert.equal(f.counts().stores, 1); assert.equal(f.counts().cleanupEffects, 1); assert.equal(f.counts().settlementEffects, 1);
});

test("legacy downloads remain usable without inventing original native completion", async t => {
  const f = await fixture(t), result = await f.registry.startApprovedModelSource(f.request, f.control);
  if (result.kind !== "accepted") assert.fail();
  assert.equal((await f.readSourceTask()).status, "succeeded");
  assert.equal((await f.readSourceCompletion())?.downloaded, true);
  assert.equal(result.task.refreshSettlement, undefined); assert.equal(await result.task.isSettled!(), false);
  assert.ok(f.calls.every(call => !call.endsWith("/completion")));
});

test("source read reserves its original continuation before a currentness callback can reenter", async t => {
  const f = await fixture(t, false, true), result = await f.registry.startApprovedModelSource(f.request, f.control);
  if (result.kind !== "accepted") assert.fail();
  let entered = false, nested: Promise<RuntimeTaskRecord> | undefined;
  f.currentHook(() => {if (!entered) {entered = true; nested = f.readSourceTask();}});
  const completed = await f.readSourceTask(); assert.equal(completed.status, "succeeded");
  assert.ok(nested); assert.equal((await nested).status, "succeeded");
  assert.equal(f.counts().stores, 1); assert.equal(f.counts().sourcePosts, 1);
  assert.equal(f.counts().cleanupEffects, 1); assert.equal(f.counts().settlementEffects, 1);
  assert.equal(await result.task.refreshSettlement!(), true);
});

for (const variant of ["accessor", "non-function", "proxy", "orphan"] as const) {
  test(`original acquisition rejects malformed native observer ${variant} without invoking hooks or reissue`, async t => {
    const f = await fixture(t, false, true); let hooks = 0;
    f.captureTask(original => {
      const task = {...original};
      if (variant === "accessor") Object.defineProperty(task, "observeCompletion", {enumerable: true, get() {hooks++; throw Error("No getter.");}});
      else if (variant === "orphan") delete task.isCompletionSettled;
      else Object.defineProperty(task, "observeCompletion", {enumerable: true, value: variant === "non-function" ? true :
        new Proxy(async () => true, {apply() {hooks++; throw Error("No proxy.");}})});
      return task;
    });
    assert.equal((await f.registry.startApprovedModelSource(f.request, f.control)).kind, "unconfirmed");
    assert.equal(hooks, 0); assert.equal(f.counts().stores, 0); assert.equal(f.counts().sourcePosts, 1);
    assert.equal((await f.registry.startApprovedModelSource(f.request, f.control)).kind, "unavailable");
    assert.equal(f.counts().sourcePosts, 1);
  });
}

test("original native completion is independent of local success and revoked business permission", async t => {
  const f = await fixture(t, false, true); f.nativeDone(false);
  const result = await f.registry.startApprovedModelSource(f.request, f.control); if (result.kind !== "accepted") assert.fail();
  assert.equal((await f.readSourceTask()).status, "succeeded");
  assert.equal(await result.task.isSettled!(), false);
  assert.equal(await result.task.refreshSettlement!(), false);
  const before = f.counts(); f.nativeDone(true); f.deny(); f.retire();
  assert.equal(await result.task.refreshSettlement!(), true); assert.equal(await result.task.isSettled!(), true);
  assert.deepEqual(f.counts(), before);
  const calls = f.calls.length; f.worker(false);
  assert.equal(await result.task.refreshSettlement!(), true); assert.equal(await result.task.isSettled!(), true);
  assert.equal(f.calls.length, calls);
});

for (const outcome of ["cancelled", "failed"] as const) {
  test(`empty ${outcome} receiver waits for its original native IO proof`, async t => {
    const f = await fixture(t, true, true); f.nativeDone(false);
    const result = await f.registry.startApprovedModelSource(f.request, f.control); if (result.kind !== "accepted") assert.fail();
    if (outcome === "cancelled") await f.cancelSourceTask(); else {f.failEmpty(); await f.readSourceTask();}
    assert.equal(await result.task.isSettled!(), false); assert.equal(await result.task.refreshSettlement!(), false);
    f.nativeDone(true); f.deny(); f.retire();
    assert.equal(await result.task.refreshSettlement!(), true); assert.equal(await result.task.isSettled!(), true);
    assert.equal(f.counts().sourcePosts, 1); assert.equal(f.counts().stores, 0);
  });
}

test("physical refresh is coalesced and cannot publish while its original metadata call is pending", async t => {
  const f = await fixture(t, false, true), result = await f.registry.startApprovedModelSource(f.request, f.control);
  if (result.kind !== "accepted") assert.fail();
  await f.readSourceTask();
  let entered!: () => void, release!: () => void;
  const atRelease = new Promise<void>(resolve => {entered = resolve;}), held = new Promise<void>(resolve => {release = resolve;});
  f.nativeCompletionHook(async releasing => {if (releasing) {entered(); await held;}});
  const one = result.task.refreshSettlement!(), two = result.task.refreshSettlement!();
  try {
    await atRelease; assert.equal(one, two); assert.equal(await result.task.isSettled!(), false);
    assert.equal((await f.readSourceTask()).status, "succeeded"); assert.equal(await result.task.isSettled!(), false);
    assert.equal(f.calls.filter(call => call.endsWith("/completion")).length, 2);
  } finally {release();}
  assert.equal(await one, true); assert.equal(await two, true); assert.equal(await result.task.isSettled!(), true);
});

test("lost reads and both ACK replies resume only captured observation without repeated download, store or cleanup", async t => {
  for (const variant of ["read", "observed", "settled"]) {
    const f = await fixture(t); await f.registry.startApprovedModelSource(f.request, f.control);
    if (variant === "read") f.dropRead(); if (variant === "observed") f.dropObserved(); if (variant === "settled") f.dropSettled();
    assert.equal((await f.readSourceTask()).status, "running");
    assert.equal((await f.readSourceTask()).status, "succeeded");
    assert.equal(f.counts().sourcePosts, 1); assert.equal(f.counts().stores, 1); assert.equal(f.counts().cleanupEffects, 1); assert.equal(f.counts().settlementEffects, 1);
  }
});

test("captured source result survives history eviction and task-ID reuse without reading or changing the replacement", async t => {
  const f = await fixture(t), started = await f.registry.startApprovedModelSource(f.request, f.control);
  if (started.kind !== "accepted") assert.fail("Source start must be accepted.");
  assert.ok(Object.isFrozen(started.task)); assert.equal((await started.task.read()).status, "succeeded");
  const original = await started.task.readCompleted(); assert.ok(original);
  for (let i = 0; i < 270; i++) await f.registry.startTask({requestId: "source-history-" + i,
    workspaceId, taskType: TaskType.MODEL_TRAINING, payload: {}});
  await f.registry.startTask({requestId: taskId, workspaceId, taskType: TaskType.MODEL_TRAINING, payload: {}});
  const before = f.counts().genericReads;
  assert.equal((await started.task.read()).status, "succeeded");
  assert.deepEqual(await started.task.readCompleted(), original);
  assert.equal((await started.task.cancel()).cancelled, false);
  assert.equal(f.counts().genericReads, before);
  const replacement = await f.registry.getTaskStatus(taskId); if ("recordType" in replacement) assert.fail("Replacement must remain visible.");
  assert.equal(replacement.taskType, TaskType.MODEL_TRAINING);
  assert.equal(f.counts().genericReads, before + 1); assert.equal(f.counts().stores, 1);
});

test("an older ordinary application descriptor cannot register a later source completion through the shared ID", async t => {
  const f = await fixture(t); let registrations = 0;
  const app = new ModelDownloadTasksUseCase({runtimeTaskRegistry: {...f.registry,
    startTask: request => f.registry.startTask({...request, requestId: taskId})}, modelDownloadCompletion: f.registry,
    modelRegistry: {async registerDownloadedModel() {registrations++; assert.fail("No source completion adoption.");}} as never});
  await app.start({workspaceId, provider: "huggingface", modelId, revision}, {modelWriteAuthorized: true});
  for (let i = 0; i < 270; i++) await f.registry.startTask({requestId: "ordinary-app-history-" + i,
    workspaceId, taskType: TaskType.MODEL_TRAINING, payload: {}});
  f.ordinaryStatus("succeeded"); await f.registry.getTaskStatus("ordinary-app-history-269");
  const later = await f.registry.startApprovedModelSource(f.request, f.control);
  if (later.kind !== "accepted") assert.fail("Later source admission must be exercised.");
  assert.equal((await later.task.read()).status, "succeeded"); assert.ok(await later.task.readCompleted());
  assert.equal(await f.registry.readCompletedModelDownload(taskId), undefined);
  await assert.rejects(app.complete({workspaceId, requestId: taskId}, {modelWriteAuthorized: true}), /captured original/);
  assert.equal(registrations, 0); assert.ok(await later.task.readCompleted());
});

test("lost start remains unconfirmed without generic discovery, adoption, storage or reissue", async t => {
  const f = await fixture(t); f.dropStart();
  assert.deepEqual(await f.registry.startApprovedModelSource(f.request, f.control), {kind: "unconfirmed"});
  await assert.rejects(f.registry.getTaskStatus(taskId), /captured original/);
  await assert.rejects(f.registry.cancelTask(taskId), /captured original/);
  assert.deepEqual((await f.registry.listTasks({workspaceId, taskTypes: [TaskType.MODEL_DOWNLOAD], includeCompleted: true})).tasks, []);
  assert.deepEqual(await f.registry.startApprovedModelSource(f.request, f.control), {kind: "unavailable"});
  assert.equal(f.counts().sourcePosts, 1); assert.equal(f.counts().stores, 0); assert.equal(f.counts().genericReads, 0);
  assert.equal(f.calls.filter(value => value.endsWith("/model-source")).length, 0);
});

test("an old ordinary descriptor cannot read, list, cancel or register a later queued source", async t => {
  const f = await fixture(t, true); let registrations = 0;
  const app = new ModelDownloadTasksUseCase({runtimeTaskRegistry: {...f.registry,
    startTask: request => f.registry.startTask({...request, requestId: taskId})}, modelDownloadCompletion: f.registry,
    modelRegistry: {async registerDownloadedModel() {registrations++; assert.fail("No foreign source registration.");}} as never});
  const authority = {modelWriteAuthorized: true};
  await app.start({workspaceId, provider: "huggingface", modelId, revision}, authority);
  for (let i = 0; i < 270; i++) await f.registry.startTask({requestId: "old-queued-source-history-" + i,
    workspaceId, taskType: TaskType.MODEL_TRAINING, payload: {}});
  f.ordinaryStatus("succeeded"); await f.registry.getTaskStatus("old-queued-source-history-269");
  const source = await f.registry.startApprovedModelSource(f.request, f.control);
  if (source.kind !== "accepted") assert.fail("Queued source must actually be admitted.");
  const before = f.calls.length;
  await assert.rejects(app.read({workspaceId, requestId: taskId}, authority), /captured original/);
  assert.deepEqual((await app.list({workspaceId, includeCompleted: true}, authority)).activities, []);
  await assert.rejects(app.cancel({workspaceId, requestId: taskId}, authority), /captured original/);
  await assert.rejects(app.complete({workspaceId, requestId: taskId}, authority), /captured original/);
  assert.equal(f.calls.length, before); assert.equal(f.status().phase, "prepared"); assert.equal(registrations, 0); assert.equal(f.counts().stores, 0);
  assert.equal((await source.task.read()).status, "running");
  assert.equal((await source.task.cancel()).cancelled, true); assert.equal((await source.task.read()).status, "cancelled");
  assert.deepEqual(await readdir(path.join(f.cacheRoot, ".aisb-model-source-transfers")), []);
});

test("confirmed queued cancellation and empty failure retire only their own empty receiver", async t => {
  for (const variant of ["cancelled", "failed"]) {
    const f = await fixture(t, true); await f.registry.startApprovedModelSource(f.request, f.control);
    if (variant === "cancelled") {
      const [a, b] = await Promise.all([f.cancelSourceTask(), f.cancelSourceTask()]);
      assert.equal(a.cancelled, true); assert.equal(b.cancelled, true);
    } else f.failEmpty();
    assert.equal((await f.readSourceTask()).status, variant);
    assert.equal(await f.readSourceCompletion(), undefined);
    assert.equal(f.counts().stores, 0); assert.deepEqual(await readdir(path.join(f.cacheRoot, ".aisb-model-source-transfers")), []);
  }
});

test("held import coalesces reads and original business or host withdrawal cannot register completion or retry storage", {timeout: 10000}, async t => {
  for (const variant of ["business", "host"]) {
    const f = await fixture(t); let entered!: () => void, release!: () => void;
    const started = new Promise<void>(resolve => {entered = resolve;}), held = new Promise<void>(resolve => {release = resolve;});
    f.storageHook(async request => {const result = await f.storage.storeGeneratedModel(request); entered(); await held; return result;});
    await f.registry.startApprovedModelSource(f.request, f.control);
    const first = f.readSourceTask(); await started;
    const second = f.readSourceTask(); if (variant === "business") f.deny(); else f.retire(); release();
    assert.equal((await first).status, "unknown"); assert.equal((await second).status, "unknown");
    assert.equal(await f.readSourceCompletion(), undefined); assert.equal(f.counts().stores, 1);
    assert.ok((await readdir(path.join(f.cacheRoot, ".aisb-model-source-transfers"))).length > 0);
  }
});

test("changed persisted bytes, foreign destinations and existing targets cannot become completed or be adopted", async t => {
  for (const variant of ["bytes", "destination", "existing", "unknown-store", "third-link", "executable-result"]) {
    const f = await fixture(t); let hooks = 0;
    if (variant === "existing") {
      const target = path.join(f.cacheRoot, "models--fixture--model", "snapshots", revision); await mkdir(target, {recursive: true});
      await writeFile(path.join(target, "retained-marker"), "keep");
    } else f.storageHook(async request => {
      const stored = await f.storage.storeGeneratedModel(request);
      if (variant === "unknown-store") throw new Error("synthetic-private-storage-marker");
      if (variant === "bytes") await writeFile(path.join(stored.localPath, "config.json"), Buffer.alloc(data["config.json"].length, 65));
      if (variant === "third-link") await link(path.join(stored.localPath, "config.json"), path.join(f.base, "foreign-link"));
      if (variant === "executable-result") return {...stored, toJSON() {hooks++; return stored;}};
      return variant === "destination" ? {...stored, localPath: f.base} : stored;
    });
    await f.registry.startApprovedModelSource(f.request, f.control);
    const failed = await f.readSourceTask(); assert.equal(failed.status, "unknown");
    assert.doesNotMatch(JSON.stringify(failed), /synthetic-private-storage-marker|localPath|receipt_digest/);
    assert.equal(await f.readSourceCompletion(), undefined); assert.equal(f.counts().stores, 1);
    assert.equal(hooks, 0);
    if (variant === "existing") assert.equal(await readFile(path.join(f.cacheRoot, "models--fixture--model", "snapshots", revision, "retained-marker"), "utf8"), "keep");
  }
});

test("history rotation cannot evict an unsettled source owner", async t => {
  const f = await fixture(t); await f.registry.startApprovedModelSource(f.request, f.control);
  for (let i = 0; i < 270; i++) await f.registry.startTask({requestId: "ordinary-training-" + i,
    workspaceId, taskType: TaskType.MODEL_TRAINING, payload: {}});
  assert.equal((await f.readSourceTask()).status, "succeeded");
  assert.equal((await f.readSourceCompletion())?.modelId, modelId);
  assert.equal(f.counts().sourcePosts, 1); assert.equal(f.counts().stores, 1);
});

test("ambiguous verification close and receiver unlink retain custody without repeated effects", async t => {
  for (const variant of ["close", "unlink"]) {
    const f = await fixture(t); let effects = 0, restore: (() => void) | undefined;
    f.storageHook(async request => {
      const result = await f.storage.storeGeneratedModel(request);
      if (variant === "close") {
        const original = fs.open;
        const patched = t.mock.method(fs, "open", async (...args: Parameters<typeof fs.open>) => {
          const handle = await original(...args);
          if (String(args[0]) === path.join(result.localPath, "config.json")) {
            const close = handle.close.bind(handle);
            handle.close = async () => {effects++; await close(); throw new Error("synthetic-unknown-close");};
          }
          return handle;
        });
        restore = () => patched.mock.restore();
      } else {
        const original = fs.unlink;
        const patched = t.mock.method(fs, "unlink", async (filename: Parameters<typeof fs.unlink>[0]) => {
          await original(filename);
          if (String(filename).includes(path.sep + "receiver" + path.sep)) {effects++; throw new Error("synthetic-unknown-unlink");}
        });
        restore = () => patched.mock.restore();
      }
      syncBuiltinESMExports(); return result;
    });
    try {
      await f.registry.startApprovedModelSource(f.request, f.control);
      assert.equal((await f.readSourceTask()).status, "unknown");
      assert.equal((await f.readSourceTask()).status, "unknown");
      assert.equal(await f.readSourceCompletion(), undefined);
      assert.equal(effects, 1); assert.equal(f.counts().stores, 1); assert.equal(f.counts().settlementEffects, 0);
      assert.ok((await readdir(path.join(f.cacheRoot, ".aisb-model-source-transfers"))).length > 0);
    } finally {restore?.(); syncBuiltinESMExports();}
  }
});

test("business permission remains live at storage invocation across the final helper-return handoff", async t => {
  const f = await fixture(t); let checks = 0; const observed: boolean[] = [];
  f.policyHook(() => {
    if (f.counts().sourcePosts && f.status().phase === "acknowledged" && ++checks === 3)
      queueMicrotask(() => queueMicrotask(() => f.deny()));
  });
  f.storageHook(async request => {observed.push(f.livePolicy()); return f.storage.storeGeneratedModel(request);});
  await f.registry.startApprovedModelSource(f.request, f.control);
  assert.equal((await f.readSourceTask()).status, "unknown");
  assert.deepEqual(observed, [true], "An extra allowed() return would invoke storage after permission withdrawal.");
  assert.equal(await f.readSourceCompletion(), undefined); assert.equal(f.counts().stores, 1);
});

test("permission withdrawn during final settlement withholds completion without reopening confirmed cleanup", async t => {
  const f = await fixture(t); let entered!: () => void, release!: () => void;
  const started = new Promise<void>(resolve => {entered = resolve;}), held = new Promise<void>(resolve => {release = resolve;});
  f.finalAck(async () => {entered(); await held;});
  await f.registry.startApprovedModelSource(f.request, f.control);
  const pending = f.readSourceTask(); await started; f.deny(); release();
  const denied = await pending; assert.equal(denied.status, "failed");
  if ("recordType" in denied) assert.fail();
  assert.equal(denied.error?.code, "model_source_completion_denied"); assert.equal(denied.error?.retryable, false);
  assert.equal(await f.readSourceCompletion(), undefined);
  assert.deepEqual(await readdir(path.join(f.cacheRoot, ".aisb-model-source-transfers")), []);
  assert.equal(f.counts().stores, 1); assert.equal(f.counts().settlementEffects, 1);
});

test("protected pending source capacity denies new work before readiness or dispatch", {timeout: 10000}, async t => {
  const f = await fixture(t); let release!: () => void, entered = 0, captured = 0, installs = 0;
  const gate = new Promise<void>(resolve => {release = resolve;});
  const registry = createPythonRuntimeTaskRegistryAdapter(f.client as PythonRuntimePort, {
    async ensureRuntimeReady() {installs++;}, async ensureRuntimeReadyWithoutInstalling() {entered++; await gate;},
    modelSource: {cacheRoot: f.cacheRoot, storage: f.storage, async captureSession() {captured++; return f.client.captureModelSourceTaskSession();}},
  });
  const inputs = Array.from({length: 256}, () => ({...f.request, requestId: randomUUID()}));
  const starts = inputs.map(input => registry.startApprovedModelSource(input, f.control));
  try {
    assert.equal((await registry.startApprovedModelSource({...f.request, requestId: randomUUID()}, f.control)).kind, "unavailable");
    await assert.rejects(registry.startTask({requestId: "ordinary-at-capacity", workspaceId, taskType: TaskType.MODEL_TRAINING, payload: {}}));
    await assert.rejects(registry.getTaskStatus(inputs[0]!.requestId), /captured original/);
    await assert.rejects(registry.cancelTask(inputs[0]!.requestId), /captured original/);
    assert.equal(captured, 0); assert.equal(installs, 0); assert.equal(f.counts().sourcePosts, 0);
    f.deny();
  } finally {release();}
  assert.ok((await Promise.all(starts)).every(value => value.kind === "unavailable"));
  assert.ok(entered <= 256); assert.equal(captured, 0); assert.equal(installs, 0);
});

test("absent support, active input and denied original permission produce no source effect or installer fallback", async t => {
  const f = await fixture(t); let getters = 0;
  const bad = {...f.request}; Object.defineProperty(bad, "sourceManifest", {get() {getters++; return f.request.sourceManifest;}, enumerable: true});
  assert.equal((await f.registry.startApprovedModelSource(bad, f.control)).kind, "unavailable");
  assert.equal((await f.registry.startApprovedModelSource({...f.request, install: true} as never, f.control)).kind, "unavailable");
  f.deny(); assert.equal((await f.registry.startApprovedModelSource(f.request, f.control)).kind, "unavailable");
  const unsupported = createPythonRuntimeTaskRegistryAdapter(f.client as PythonRuntimePort);
  assert.equal((await unsupported.startApprovedModelSource(f.request, f.control)).kind, "unavailable");
  assert.equal(getters, 0); assert.equal(f.counts().sourcePosts, 0); assert.equal(f.counts().installations, 0);
  await assert.rejects(lstat(path.join(f.cacheRoot, ".aisb-model-source-transfers")), {code: "ENOENT"});
});

async function foundationFixture(t: TestContext, completionProtocol = false) {
  const f = await fixture(t, false, completionProtocol); f.worker(false);
  const children: (EventEmitter & {stdout: PassThrough; stderr: PassThrough; kill: (signal?: string) => boolean})[] = [];
  let installedProbes = 0, installers = 0;
  const foundation = createPythonRuntimeAdapterFoundation({client: {baseUrl: "http://127.0.0.1:43111", fetchImplementation: f.fetcher as never},
    supervisor: {command: "synthetic-installed-python", args: ["main.py"], startupTimeoutMs: 100, healthCheckIntervalMs: 1,
      async verifyRuntimeEnvironment() {installedProbes++; return true;}, async prepareRuntimeEnvironment() {installers++;},
      spawnImplementation: ((_command: unknown, _args: unknown, options: {env?: Record<string, string>}) => {
        const child = new EventEmitter() as typeof children[number]; child.stdout = new PassThrough(); child.stderr = new PassThrough();
        child.once("exit", () => f.worker(false)); f.worker(true);
        child.kill = signal => {queueMicrotask(() => child.emit("exit", 0, signal ?? "SIGTERM")); return true;};
        queueMicrotask(() => child.stdout.write(OWNED_RUNTIME_READY_PREFIX + options.env?.PYTHON_RUNTIME_STARTUP_PROOF + " 127.0.0.1:" + options.env?.PYTHON_RUNTIME_PORT + "\n"));
        children.push(child); return child;
      }) as never}});
  foundation.bindHostAdmission(() => {});
  t.after(async () => {await foundation.supervisor.stop();});
  const prepare = async (id = taskId) => {
    const session = await foundation.captureModelSourceTaskSession(completionProtocol ? "prefer-original-completion-v1" : undefined);
    let captured: ModelSourceRecipient | undefined;
    const owner = await prepareModelSourceRecipient({cacheRoot: f.cacheRoot, taskId: id, manifest: f.request.sourceManifest,
      maximumDurationSeconds: 10, allowedOrigins: ["https://huggingface.co"], identityProbe: session.identityProbe,
      isCurrent: f.control.isCurrent, isBusinessAllowed: f.control.stillAllowed, captureCustodian(value) {captured = value;}});
    assert.equal(captured, owner); return {session, owner};
  };
  return {...f, foundation, children, prepare, countsFoundation: () => ({installedProbes, installers})};
}

test("modern foundation retains the original source until native proof and receiver closure both finish", async t => {
  const f = await foundationFixture(t, true); await f.foundation.supervisor.startWithoutInstalling!(); f.nativeDone(false);
  const {session, owner} = await f.prepare(), started = await session.start(owner, workspaceId);
  if (started.kind !== "accepted") assert.fail();
  const status = await started.task.read(); await owner.observeReceipt(status.receipt);
  await started.task.acknowledge("receiver-observed"); await owner.confirmSenderCleanup();
  await owner.consume(async snapshot => {assert.ok((await readFile(path.join(snapshot, "config.json"))).length);});
  await owner.retire(); await started.task.acknowledge("receiver-settled");
  assert.equal(await started.task.observeCompletion!(), false);
  const next = await f.prepare("22222222-2222-4222-8222-222222222222");
  await assert.rejects(next.session.start(next.owner, workspaceId)); assert.equal(f.counts().sourcePosts, 1);
  f.nativeDone(true); assert.equal(await started.task.observeCompletion!(), true);
  const second = await next.session.start(next.owner, workspaceId); if (second.kind !== "accepted") assert.fail();
  assert.equal(f.counts().sourcePosts, 2);
  assert.equal(await started.task.observeCompletion!(), true); // Old cached proof cannot release the new tracker.
  const blocked = await f.prepare("33333333-3333-4333-8333-333333333333");
  await assert.rejects(blocked.session.start(blocked.owner, workspaceId)); await blocked.owner.retireUnissued();
  const secondStatus = await second.task.read(); await next.owner.observeReceipt(secondStatus.receipt);
  await second.task.acknowledge("receiver-observed"); await next.owner.confirmSenderCleanup();
  await next.owner.consume(async () => {}); await next.owner.retire(); await second.task.acknowledge("receiver-settled");
  assert.equal(await second.task.observeCompletion!(), true);
});

for (const heldOperation of ["acknowledgement", "read"] as const) {
  test(`modern foundation retains its tracker during an original pending ${heldOperation}`, async t => {
    const f = await foundationFixture(t, true); await f.foundation.supervisor.startWithoutInstalling!();
    const {session, owner} = await f.prepare(), started = await session.start(owner, workspaceId);
    if (started.kind !== "accepted") assert.fail();
    const status = await started.task.read(); await owner.observeReceipt(status.receipt);
    await started.task.acknowledge("receiver-observed"); await owner.confirmSenderCleanup();
    await owner.consume(async () => {}); await owner.retire();
    let entered!: () => void, release!: () => void;
    const pending = new Promise<void>(resolve => {entered = resolve;}), held = new Promise<void>(resolve => {release = resolve;});
    if (heldOperation === "read") await started.task.acknowledge("receiver-settled");
    if (heldOperation === "read") f.sourceReadHook(async () => {entered(); await held;});
    else f.finalAck(async () => {entered(); await held;});
    const operation = heldOperation === "read" ? started.task.read() : started.task.acknowledge("receiver-settled");
    let next: Awaited<ReturnType<typeof f.prepare>> | undefined;
    try {
      await pending; assert.equal(await started.task.observeCompletion!(), true);
      next = await f.prepare("22222222-2222-4222-8222-222222222222");
      await assert.rejects(next.session.start(next.owner, workspaceId));
      assert.equal(f.counts().sourcePosts, 1);
    } finally {release(); await operation.catch(() => {});}
    if (next?.owner.phase === "prepared") await next.owner.retireUnissued();
  });
}

test("foundation retains source custody through sibling timeout/cancel and releases only after receiver settlement", async t => {
  const f = await foundationFixture(t); await f.foundation.supervisor.startWithoutInstalling!();
  const {session, owner} = await f.prepare(), started = await session.start(owner, workspaceId);
  if (started.kind !== "accepted") assert.fail();
  await f.foundation.runtimePort.startTask({requestId: "sibling", taskType: "train-model", payload: {}, timeoutMs: 1000});
  const originalClock = Date.now;
  const clock = t.mock.method(Date, "now", () => originalClock() + 5000);
  try {
    assert.equal((await f.foundation.runtimePort.readTaskStatus("sibling")).status, "running");
    assert.equal((await f.foundation.runtimePort.cancelTask("sibling")).cancelled, false);
    assert.equal(f.children.length, 1);
    assert.equal(f.countsFoundation().installers, 0);
    await assert.rejects(f.foundation.runtimePort.readTaskStatus(taskId)); await assert.rejects(f.foundation.runtimePort.cancelTask(taskId));
    const second = await f.prepare("22222222-2222-4222-8222-222222222222");
    await assert.rejects(second.session.start(second.owner, workspaceId)); await second.owner.retireUnissued();
    assert.equal(f.counts().sourcePosts, 1);
    const source = await started.task.read(); await owner.observeReceipt(source.receipt);
    await started.task.acknowledge("receiver-observed"); await owner.confirmSenderCleanup();
    await owner.consume(async snapshot => {assert.ok((await readFile(path.join(snapshot, "config.json"))).length);});
    await owner.retire(); await started.task.acknowledge("receiver-settled");
    await started.task.acknowledge("receiver-settled"); // Saved settlement replay cannot release a new owner.
    assert.equal((await f.foundation.runtimePort.readTaskStatus("sibling")).status, "failed");
    assert.equal(f.children.length, 2);
    assert.equal(f.countsFoundation().installers, 1, "After source settlement, ordinary sibling recovery keeps its existing preparation policy.");
  } finally {clock.mock.restore();}
});

test("actual owned-worker exit preserves uncertain Node source custody and denies another source issue", async t => {
  const f = await foundationFixture(t);
  await assert.rejects(f.foundation.captureModelSourceTaskSession()); assert.equal(f.children.length, 0);
  await f.foundation.supervisor.startWithoutInstalling!(); const first = await f.prepare();
  assert.equal((await first.session.start(first.owner, workspaceId)).kind, "accepted");
  f.children[0]!.emit("exit", 1, null);
  assert.equal(first.owner.phase, "uncertain"); assert.equal(first.owner.cleanupPending, true);
  await assert.rejects(f.foundation.captureModelSourceTaskSession()); assert.equal(f.children.length, 1);
  await f.foundation.supervisor.startWithoutInstalling!();
  const second = await f.prepare("22222222-2222-4222-8222-222222222222");
  await assert.rejects(second.session.start(second.owner, workspaceId)); await second.owner.retireUnissued();
  assert.equal(f.counts().sourcePosts, 1); assert.equal(f.countsFoundation().installers, 0);
});

test("an ordinary held start reserves its ID and its late ACK cannot overwrite a later source owner", {timeout: 10000}, async t => {
  const f = await foundationFixture(t); await f.foundation.supervisor.startWithoutInstalling!();
  const source = await f.prepare(); let entered!: () => void, release!: () => void;
  const started = new Promise<void>(resolve => {entered = resolve;}), held = new Promise<void>(resolve => {release = resolve;});
  f.genericStart(async body => {
    if (body.requestId === taskId) {entered(); await held;}
    return Response.json({requestId: body.requestId, taskType: body.taskType, accepted: true, status: "queued"});
  });
  const ordinary = f.foundation.runtimePort.startTask({requestId: taskId, taskType: "train-model", payload: {}});
  await started;
  await assert.rejects(source.session.start(source.owner, workspaceId)); assert.equal(f.counts().sourcePosts, 0);
  // Positive ordinary terminal reads can retire that tracker. Fill the existing
  // bounded terminal cache so the old ID is legitimately no longer reserved.
  f.ordinaryStatus("succeeded"); assert.equal((await f.foundation.runtimePort.readTaskStatus(taskId)).status, "succeeded");
  for (let i = 0; i < 257; i++) {
    const requestId = "completed-filler-" + i;
    await f.foundation.runtimePort.startTask({requestId, taskType: "train-model", payload: {}});
    await f.foundation.runtimePort.readTaskStatus(requestId);
  }
  const accepted = await source.session.start(source.owner, workspaceId); assert.equal(accepted.kind, "accepted");
  release(); await ordinary;
  await assert.rejects(f.foundation.runtimePort.readTaskStatus(taskId), /captured model source/);
  const second = await f.prepare("22222222-2222-4222-8222-222222222222");
  await assert.rejects(second.session.start(second.owner, workspaceId)); await second.owner.retireUnissued();
  assert.equal(f.counts().sourcePosts, 1); assert.equal(source.owner.phase, "issued");
});
