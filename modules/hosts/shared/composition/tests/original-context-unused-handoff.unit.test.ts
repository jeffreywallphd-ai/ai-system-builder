import assert from "node:assert/strict";
import test, {type TestContext} from "node:test";
import {EventEmitter} from "node:events";
import {PassThrough} from "node:stream";
import {access, rm} from "node:fs/promises";
import {basename, dirname, resolve} from "node:path";
import {tmpdir} from "node:os";
import {randomUUID, createHash} from "node:crypto";
import {createPythonRuntimeAdapterFoundation} from "../../../../adapters/runtime/python/createPythonRuntimePort";
import {OWNED_RUNTIME_READY_PREFIX} from "../../../../adapters/runtime/python/supervisor/ownedPythonRuntimeProof";
import {ORIGINAL_CONTEXT_CAPABILITY} from "../../../../adapters/runtime/python/client/originalContextTaskSession";
import {createPythonRuntimeTaskRegistryAdapter} from "../../../../adapters/runtime/python/createPythonRuntimeTaskRegistryAdapter";
import {createRuntimeTaskRegistryRouter} from "../../../../adapters/runtime/createRuntimeTaskRegistryRouter";
import type {PreparedPythonContextTask, RuntimeTaskRegistryPort} from "../../../../application/ports/runtime";
import type {ApprovedContextGenerationAdmission} from "../../../../application/ports/context-management";
import type {StartPythonRuntimeTaskRequest, StartRuntimeTaskRequest, ContextGenerationTaskRequest} from "../../../../contracts/runtime";
import type {StartContextGenerationCommand} from "../../../../contracts/context-management";
import {ContextGenerationUseCase} from "../../../../application/use-cases/context-management/context-generation.use-case";
import {contextCommandDigest} from "../../../../application/use-cases/context-management/approved-context-generation-admission";
import {OwnedTaskReconcilerService} from "../../../../application/services/runtime/owned-task-reconciler.service";
import {createWorkspaceId} from "../../../../contracts/workspace";
import {createOrganizationId} from "../../../../contracts/organization";

const deferred = () => {let release!: () => void; const promise = new Promise<void>(r => {release = r;}); return {promise, release};};
const command = () => ({requestId: "context.original", taskType: "generate-context-artifact", timeoutMs: 1000,
  payload: {workspaceId: "workspace.original", kind: "markdown-context-pack", name: "Synthetic Context", sources: [],
    manualEntries: [{id: "entry.1", title: "Synthetic", content: "Synthetic source", digest: "sha256:" + "a".repeat(64)}],
    chunking: {strategy: "fixed-length", chunkCharacters: 128, overlapCharacters: 0},
    contextPack: {inputMode: "manual", method: "none"}, runtime: {runtimeWorkingDirectory: "synthetic-owned"}},
  metadata: {workspaceId: "workspace.original"}});

async function foundationFixture(t: TestContext, options: {legacy?: boolean; bound?: boolean} = {}) {
  let alive = false, allowed = true, host = true, physical = false;
  const calls: {path: string; body?: any}[] = [], tasks = new Map<string, any>();
  let hook: ((path: string, body: any) => Promise<Response | undefined> | Response | undefined) | undefined;
  let permissionHook: (() => Promise<void>) | undefined;
  let currentHook: (() => void) | undefined;
  let ordinary = 0, installed = 0, launches = 0;
  const runtime = {runtimeId: "python-sidecar", workerStartedAt: "2026-12-07T00:00:00.000Z"};
  const foundation = createPythonRuntimeAdapterFoundation({client: {baseUrl: "http://127.0.0.1:43111",
    fetchImplementation: (async (url: unknown, init?: RequestInit) => {
      const path = new URL(String(url)).pathname, body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({path, body});
      if (path === "/health") return Response.json(alive ? {healthy: true, status: {status: "ready", ...runtime}} : {}, {status: alive ? 200 : 401});
      if (path === "/capabilities") {
        const answer = await hook?.(path, body); if (answer) return answer;
        return Response.json({runtimeId: runtime.runtimeId,
          capabilities: ["generate-context-artifact", ...(options.legacy ? [] : [ORIGINAL_CONTEXT_CAPABILITY])]});
      }
      if (path === "/tasks/start") tasks.set(body.requestId, body);
      const answer = await hook?.(path, body); if (answer) return answer;
      if (path === "/tasks/start") return Response.json({requestId: body.requestId, taskType: body.taskType,
        accepted: true, status: "running", metadata: {...body.metadata, runtimeId: runtime.runtimeId}});
      if (path.endsWith("/context/completion")) {
        const issue = tasks.get(body.requestId); assert.equal(body.token, issue.originalCompletion.token);
        const {release, ...binding} = body; return Response.json({...binding, settled: physical, released: release && physical});
      }
      if (path.endsWith("/context/read")) return Response.json({requestId: body.requestId, taskType: tasks.get(body.requestId).taskType,
        status: "succeeded", data: {artifactPath: "synthetic-context.zip"}, metadata: {workspaceId: body.workspaceId, runtimeId: runtime.runtimeId}});
      if (path.endsWith("/context/cancel")) return Response.json({requestId: body.requestId, status: "running", cancelled: false,
        metadata: {runtimeId: runtime.runtimeId}});
      if (path.endsWith("/cancel")) return Response.json({requestId: path.split("/").at(-2), status: "running", cancelled: false});
      const requestId = path.split("/").at(-1)!;
      return Response.json({requestId, taskType: tasks.get(requestId)?.taskType ?? "train-model", status: "running"});
    }) as never},
    supervisor: {command: "synthetic-python", startupTimeoutMs: 100, healthCheckIntervalMs: 1,
      async verifyRuntimeEnvironment() {installed++; return true;}, async prepareRuntimeEnvironment() {ordinary++;},
      spawnImplementation: ((_command: string, _args: readonly string[], options: {env?: NodeJS.ProcessEnv}) => {
        launches++; alive = true;
        const child = new EventEmitter() as EventEmitter & {stdout: PassThrough; stderr: PassThrough; kill(): boolean};
        child.stdout = new PassThrough(); child.stderr = new PassThrough();
        child.kill = () => {alive = false; queueMicrotask(() => {child.emit("exit", 0); child.stdout.end(); child.stderr.end(); child.emit("close", 0);}); return true;};
        queueMicrotask(() => child.stdout.write(OWNED_RUNTIME_READY_PREFIX + options.env?.PYTHON_RUNTIME_STARTUP_PROOF + " 127.0.0.1:43111\n"));
        return child;
      }) as never}});
  if (options.bound !== false) foundation.bindHostAdmission(() => {if (!host) throw new Error("Host closed.");});
  await foundation.supervisor.startWithoutInstalling!();
  t.after(async () => {await foundation.supervisor.stop();});
  const admission = Object.freeze({assertCurrent() {currentHook?.(); if (!allowed) throw new Error("Original actor retired.");},
    async assertAllowed() {await permissionHook?.(); if (!allowed) throw new Error("Original policy denied.");}});
  const prepare = async (input: StartPythonRuntimeTaskRequest = command()): Promise<PreparedPythonContextTask> => {
    const task = await foundation.runtimePort.prepareContextTask!(input, admission); assert.ok(task);
    // This convenience helper requires an open preparation. Production callers
    // receive closed unused handles too; validate their permanent refusal and
    // original proof before reporting the refused setup to these older tests.
    if (task.isSettled() === true && task.releaseUnused() === true) {
      await assert.rejects(task.start()); await assert.rejects(task.read());
      assert.equal(task.releaseUnused(), true);
      throw new Error("Context preparation is unavailable; its original request is unused.");
    }
    return task;
  };
  return {foundation, calls, tasks, admission, prepare,
    finish() {physical = true;}, deny() {allowed = false;}, closeHost() {host = false;},
    hook(value: typeof hook) {hook = value;}, permissionHook(value: typeof permissionHook) {permissionHook = value;},
    currentHook(value: typeof currentHook) {currentHook = value;},
    facts: () => ({ordinary, installed, launches})};
}

type FailureMode = "ready" | "permission" | "metadata" | "metadata-denial" | "lost-ack" | "unknown-registry" | "unknown-router" | "null-registry";
async function composedFixture(t: TestContext, mode: FailureMode, installedOnly = false) {
  const native = await foundationFixture(t), reconciler = new OwnedTaskReconcilerService(); reconciler.stopObservation();
  const workspaceId = createWorkspaceId("workspace.context"), organizationId = createOrganizationId("org.context");
  const requestId = installedOnly ? randomUUID() : "context:unused:" + randomUUID();
  const context = {requestId, workspaceId, organizationId, principalId: "principal.context"};
  const bytes = new TextEncoder().encode("# Synthetic source\n\nVerify every release.");
  const digest = "sha256:" + createHash("sha256").update(bytes).digest("hex");
  let allowed = true, issueCount = 0, ordinary = 0, installed = 0, generic = 0;
  const directories: string[] = [];
  const capture = (request: StartRuntimeTaskRequest) => {
    const path = (request.payload as ContextGenerationTaskRequest).runtime.runtimeWorkingDirectory;
    if (!directories.includes(path)) directories.push(path);
  };
  const ready = async (request: StartRuntimeTaskRequest, existing: boolean) => {
    capture(request); if (existing) installed++; else ordinary++;
    if (mode === "ready") throw new Error("Synthetic readiness refusal.");
    if (mode === "permission") allowed = false;
  };
  const port = {...native.foundation.runtimePort};
  if (mode === "unknown-registry") port.prepareContextTask = async () => {throw new Error("Synthetic unknown lower preparation.");};
  if (mode === "null-registry") port.prepareContextTask = async () => null as never;
  const registry = createPythonRuntimeTaskRegistryAdapter(port, {
    ensureRuntimeReady: request => ready(request, false), ensureRuntimeReadyWithoutInstalling: request => ready(request, true),
  });
  if (mode === "unknown-router") {
    registry.prepareContextTask = async request => {capture(request); throw new Error("Synthetic unknown router preparation.");};
    registry.prepareContextTaskWithoutInstalling = registry.prepareContextTask;
  }
  const deny = async (): Promise<never> => {generic++; throw new Error("No generic model/task operation.");};
  const image: RuntimeTaskRegistryPort = {startTask: deny, getTaskStatus: deny, cancelTask: deny, listTasks: deny};
  const router = createRuntimeTaskRegistryRouter({python: registry, image});
  const command: StartContextGenerationCommand = {kind: "markdown-context-pack", name: "Synthetic Context",
    sources: [{artifactId: "artifact.source"}], chunking: {strategy: "topic-aware", chunkCharacters: 256, overlapCharacters: 0, maximumChunks: 100},
    contextPack: {inputMode: "source-materials", method: "none", cleaningPreset: "standard"}};
  const bindings: any = {async readArtifactStorageBindings() {return {ok: false, error: {code: "not-found", message: "Synthetic no binding"}};}};
  const storage: any = {async retrieveArtifact() {return {ok: true, value: {descriptor: {key: "artifact.source", mediaType: "text/markdown",
    sizeBytes: bytes.length, metadata: {originalFileName: "source.md"}}, content: bytes}};}};
  const catalog: any = {async readArtifactCatalogRecord() {return {ok: false, error: {code: "not-found", message: "Synthetic no catalog record"}};}};
  const useCase = new ContextGenerationUseCase({runtimeTaskRegistry: router, taskReconciler: reconciler, storage, storageBindings: bindings,
    artifactCatalog: catalog, taskPowerLifecycle: {async startTask() {}, async completeTask() {}},
    workspaceRepository: {async readWorkspace() {return {workspaceId, status: "active"} as never;}},
    workspaceAuthorization: {async authorizeWorkspaceOperation(request) {assert.equal(request.workspace.workspaceId, workspaceId); if (!allowed) throw new Error("Synthetic current permission denied.");}},
  });
  const admission: ApprovedContextGenerationAdmission = {taskId: requestId, organizationId, workspaceId, principalId: context.principalId,
    commandDigest: contextCommandDigest(command), sources: [{artifactId: "artifact.source", storageKey: "artifact.source", digest,
      sizeBytes: bytes.length, mediaType: "text/markdown", format: "markdown"}], isCurrent: () => allowed,
    stillAllowed: async () => allowed, issue: async () => {issueCount++; return "issued";}};
  native.hook((path) => {
    if (path === "/capabilities" && mode === "metadata") return new Response("invalid synthetic metadata", {status: 200});
    if (path === "/capabilities" && mode === "metadata-denial") allowed = false;
    if (path === "/tasks/start" && mode === "lost-ack") throw new Error("Synthetic lost model ACK.");
    return undefined;
  });
  const start = () => installedOnly ? useCase.startAdmittedContext(command, context, admission) : useCase.start(command, context);
  t.after(async () => {
    native.finish(); await reconciler.reconcileNow(); reconciler.stopObservation();
    for (const directory of directories) {
      const path = resolve(directory); assert.equal(dirname(path), resolve(tmpdir())); assert.ok(basename(path).startsWith("ai-system-builder-context-"));
      // Only fresh synthetic fixture storage. This fallback is not application
      // cleanup proof for deliberately unknown producers, whose assertions stay pending.
      await rm(path, {recursive: true, force: true});
    }
  });
  return {native, reconciler, useCase, router, registry, context, command, admission, directories, start,
    facts: () => ({ordinary, installed, generic, issueCount}), allow() {allowed = true;}};
}

for (const mode of ["ready", "permission", "metadata", "metadata-denial"] as const)
for (const installedOnly of [false, true])
test(`actual Context app/registry/router/Foundation ${mode} refusal preserves original unused proof (${installedOnly ? "installed" : "ordinary"})`, async t => {
  const f = await composedFixture(t, mode, installedOnly), result = await f.start();
  assert.equal(result.ok, false); assert.equal(f.directories.length, 1); await assert.rejects(access(f.directories[0]));
  assert.equal(f.reconciler.status.pending, 0); assert.equal(f.native.tasks.size, 0); assert.equal(f.facts().generic, 0);
  assert.equal(f.facts().ordinary, installedOnly ? 0 : 1); assert.equal(f.facts().installed, installedOnly ? 1 : 0);
  // Worker ownership remains separate: no cleanup of the worker is inferred
  // from the unissued model-request handle. The fixture's one worker stays live.
  assert.equal(f.native.foundation.supervisor.getStatus(), "ready");
  if (installedOnly) {assert.equal(f.facts().issueCount, 1); f.allow(); assert.equal((await f.start()).ok, false); assert.equal(f.facts().issueCount, 1);}
});

for (const mode of ["unknown-registry", "unknown-router", "null-registry"] as const)
test(`actual Context app retains unknown original preparation without converting ${mode} into nonstart`, async t => {
  const f = await composedFixture(t, mode), result = await f.start(); assert.equal(result.ok, false);
  assert.equal(f.directories.length, 1); await access(f.directories[0]); assert.equal(f.reconciler.status.pending, 1);
  await f.reconciler.settleAfterRuntimeStop(["python"]); await access(f.directories[0]);
  assert.equal(f.reconciler.status.pending, 1); assert.equal(f.native.tasks.size, 0); assert.equal(f.facts().generic, 0);
});

test("actual Context lost model POST/ACK retains staging until original native completion, never by unused proof", async t => {
  const f = await composedFixture(t, "lost-ack"), result = await f.start(); assert.equal(result.ok, false);
  assert.equal(f.native.tasks.size, 1); assert.equal(f.directories.length, 1); await access(f.directories[0]);
  assert.equal(f.reconciler.status.pending, 1); await f.reconciler.reconcileNow(); await access(f.directories[0]);
  f.native.finish(); await f.reconciler.reconcileNow(); await assert.rejects(access(f.directories[0]));
  assert.equal(f.reconciler.status.pending, 0); assert.equal(f.facts().generic, 0); assert.equal(f.native.tasks.size, 1);
});

test("pending original metadata preparation cannot release input or publish unused proof before its frame finishes", {timeout: 5000}, async t => {
  const f = await composedFixture(t, "metadata"), held = deferred(), entered = deferred();
  t.after(() => held.release());
  f.native.hook(async path => {if (path === "/capabilities") {entered.release(); await held.promise; return new Response("invalid metadata", {status: 200});}});
  const starting = f.start(); await entered.promise;
  try {await access(f.directories[0]); assert.equal(f.reconciler.status.pending, 1); await f.reconciler.reconcileNow(); await access(f.directories[0]);}
  finally {held.release();}
  assert.equal((await starting).ok, false); await assert.rejects(access(f.directories[0]));
  assert.equal(f.reconciler.status.pending, 0); assert.equal(f.native.tasks.size, 0);
});
