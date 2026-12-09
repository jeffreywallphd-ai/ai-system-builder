import assert from "node:assert/strict";
import test, {type TestContext} from "node:test";
import {randomUUID} from "node:crypto";
import {rm} from "node:fs/promises";
import fsPromises from "node:fs/promises";
import {syncBuiltinESMExports} from "node:module";
import {setImmediate as nextTurn} from "node:timers/promises";
import {basename, dirname, resolve} from "node:path";
import {tmpdir} from "node:os";
import type {PreparedRuntimeContextTask, RuntimeContextTaskAdmission} from "../../../ports/runtime";
import type {ApprovedContextGenerationAdmission} from "../../../ports/context-management";
import {createOrganizationId} from "../../../../contracts/organization";
import {CONTEXT_MARKDOWN_PACK_MEDIA_TYPE} from "../../../../contracts/context-management";
import {contextCommandDigest} from "../approved-context-generation-admission";
import { OwnedTaskReconcilerService } from "../../../services/runtime/owned-task-reconciler.service";
import { access, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";

import {
  CONTEXT_RAG_DATABASE_MEDIA_TYPE,
  type StartContextGenerationCommand,
} from "../../../../contracts/context-management";
import { TaskType, type ContextGenerationTaskRequest } from "../../../../contracts/runtime";
import { createWorkspaceId } from "../../../../contracts/workspace";
import {
  describe,
  expect,
  it,
  testDouble,
} from "../../../../testing/node-test";
import { ContextGenerationUseCase, type ContextGenerationUseCaseDependencies } from "../context-generation.use-case";
import {OriginalModelSettlementGroupService} from "../../../services/headless-automation/original-model-settlement-group.service";
import type {OriginalModelSettlementWitness} from "../../../ports/headless-automation";
import {captureOriginalContextCommand} from "../original-context-generation-input";

function digest(bytes: Uint8Array): string {
  return "sha256:" + createHash("sha256").update(bytes).digest("hex");
}

function command(): StartContextGenerationCommand {
  return {
    kind: "rag-database",
    name: "Release knowledge",
    sources: [{ artifactId: "artifact.source" }],
    chunking: {
      strategy: "fixed-length",
      chunkCharacters: 256,
      overlapCharacters: 32,
    },
    embedding: {
      provider: "transformers",
      modelId: "local/test-embedding",
      dimensions: 3,
      batchSize: 2,
    },
  };
}

function createHarness(options?: {
  readonly retainOriginalSettlement?: ContextGenerationUseCaseDependencies["retainOriginalSettlement"];
  readonly reconciler?: OwnedTaskReconcilerService;
  readonly appendFails?: boolean;
  readonly bindingFails?: boolean;
  readonly outputDigestMismatch?: boolean;
  readonly authorize?: (operation: string) => Promise<void>;
}) {
  const workspaceId = createWorkspaceId("workspace.context");
  const sourceBytes = new TextEncoder().encode(
    "# Releases\n\nEvery release requires verification.",
  );
  const outputBytes = new TextEncoder().encode("bounded lancedb artifact");
  let runtimeRequest: ContextGenerationTaskRequest | undefined;
  let runtimeDirectory: string | undefined;
  const stored: Array<any> = [];
  const deleted: string[] = [];
  const catalogRecords: Array<any> = [];
  const deletedCatalogRecords: string[] = [];
  const upsertedBindings: Array<any> = [];
  const powerStarts: Array<any> = [];
  const powerCompletions: Array<any> = [];
  const runtimeTaskRegistry: any = {
    startTask: testDouble.fn(async (request: any) => {
      runtimeRequest = request.payload;
      runtimeDirectory = runtimeRequest!.runtime.runtimeWorkingDirectory;
      await writeFile(
        join(runtimeDirectory, "Release-knowledge.lancedb.zip"),
        outputBytes,
      );
      return {
        requestId: request.requestId ?? "context-request",
        status: "queued",
      };
    }),
    getTaskStatus: testDouble.fn(async () => {
      const source = runtimeRequest!.sources[0]!;
      const outputDigest = options?.outputDigestMismatch
        ? "sha256:" + "0".repeat(64)
        : digest(outputBytes);
      return {
        requestId: "context-request",
        workspaceId,
        taskType: TaskType.CONTEXT_GENERATION,
        status: "succeeded",
        concurrencyClass: "cpu-heavy",
        data: {
          output: {
            name: "Release-knowledge.lancedb.zip",
            outputHandle: "Release-knowledge.lancedb.zip",
            mediaType: CONTEXT_RAG_DATABASE_MEDIA_TYPE,
            sizeBytes: outputBytes.byteLength,
            digest: outputDigest,
          },
          sourceInspections: [{
            artifactId: source.artifactId,
            digest: source.sourceDigest,
            mediaType: source.mediaType,
            originalName: source.originalName,
            sizeBytes: source.sizeBytes,
            ready: true,
            sourceKind: "document",
            format: "md",
            alreadyChunked: false,
            chunkCount: 1,
          }],
          preview: {
            kind: "rag-database",
            name: "Release knowledge",
            sourceCount: 1,
            manualEntryCount: 0,
            chunkCount: 1,
            items: [{
              id: "artifact.source:document:0",
              kind: "chunk",
              text: "Every release requires verification.",
              citations: [{
                sourceArtifactId: "artifact.source",
                chunkIndex: 0,
              }],
            }],
          },
          manifest: {
            schemaVersion: "1",
            kind: "rag-database",
            name: "Release knowledge",
            mediaType: CONTEXT_RAG_DATABASE_MEDIA_TYPE,
            createdAt: "2026-08-01T00:00:00.000Z",
            sources: [{
              artifactId: source.artifactId,
              digest: source.sourceDigest,
              mediaType: source.mediaType,
              originalName: source.originalName,
              sizeBytes: source.sizeBytes,
              chunkCount: 1,
              chunkingMode: "extracted",
            }],
            manualEntries: [],
            chunking: runtimeRequest!.chunking,
            embedding: {
              provider: "transformers",
              modelId: "local/test-embedding",
              dimensions: 3,
            },
          },
        },
      };
    }),
    cancelTask: testDouble.fn(async () => ({
      requestId: "context-request",
      status: "cancelled",
      cancelled: true,
    })),
    listTasks: testDouble.fn(),
  };
  const storage: any = {
    retrieveArtifact: testDouble.fn(async (request: any) => {
      if (request.key !== "artifact.source") {
        return { ok: false, error: { code: "not-found", message: "missing" } };
      }
      return {
        ok: true,
        value: {
          descriptor: {
            key: "artifact.source",
            mediaType: "text/markdown",
            sizeBytes: sourceBytes.byteLength,
            metadata: { originalFileName: "release.md" },
          },
          content: sourceBytes,
        },
      };
    }),
    storeArtifact: testDouble.fn(async (request: any) => {
      stored.push(request);
      return {
        ok: true,
        value: {
          ...request.descriptor,
          key: request.descriptor.key,
          sizeBytes: request.content.byteLength,
        },
      };
    }),
    deleteArtifact: testDouble.fn(async (request: any) => {
      deleted.push(request.key);
      return { ok: true, value: { deleted: true } };
    }),
    hasArtifact: testDouble.fn(),
  };
  const storageBindings: any = {
    readArtifactStorageBindings: testDouble.fn(async () => ({
      ok: false,
      error: { code: "not-found", message: "no explicit binding" },
    })),
    upsertArtifactStorageBinding: testDouble.fn(async (request: any) => {
      if (options?.bindingFails) {
        return {
          ok: false,
          error: { code: "internal", message: "binding unavailable" },
        };
      }
      upsertedBindings.push(request.binding);
      return { ok: true, value: { binding: request.binding } };
    }),
    deleteArtifactStorageBindings: testDouble.fn(),
  };
  const artifactCatalog: any = {
    readArtifactCatalogRecord: testDouble.fn(async () => ({
      ok: false,
      error: { code: "not-found", message: "not catalogued" },
    })),
    browseArtifactCatalogRecords: testDouble.fn(),
    appendArtifactCatalogRecord: testDouble.fn(async (request: any) => {
      if (options?.appendFails) {
        return {
          ok: false,
          error: { code: "internal", message: "catalog unavailable" },
        };
      }
      catalogRecords.push(request.record);
      return { ok: true, value: { storageKey: request.record.storageKey } };
    }),
    deleteArtifactCatalogRecord: testDouble.fn(async (request: any) => {
      deletedCatalogRecords.push(request.storageKey);
      return { ok: true, value: { deleted: true } };
    }),
  };
  const taskPowerLifecycle: any = {
    startTask: testDouble.fn(async (...args: any[]) => {
      powerStarts.push(args);
    }),
    completeTask: testDouble.fn(async (...args: any[]) => {
      powerCompletions.push(args);
    }),
  };
  const dependencies: ContextGenerationUseCaseDependencies = {
    ...(options?.retainOriginalSettlement ? {retainOriginalSettlement: options.retainOriginalSettlement} : {}),
    workspaceRepository: {async readWorkspace() {return {workspaceId, status: "active"} as never;}},
    workspaceAuthorization: {async authorizeWorkspaceOperation(request) {await options?.authorize?.(request.operation);}},
    runtimeTaskRegistry,
    taskReconciler: options?.reconciler,
    storageBindings,
    storage,
    artifactCatalog,
    taskPowerLifecycle,
    now: () => "2026-08-01T00:00:00.000Z",
    createId: () => "context-artifact-1",
  };
  const useCase = new ContextGenerationUseCase(dependencies);
  const context = {
    requestId: "context-request",
    workspaceId,
    principalId: "principal-1",
  };
  return {
    useCase,
    dependencies,
    context,
    runtimeTaskRegistry,
    stored,
    deleted,
    catalogRecords,
    deletedCatalogRecords,
    upsertedBindings,
    powerStarts,
    powerCompletions,
    taskPowerLifecycle, sourceBytes,
    getRuntimeDirectory: () => runtimeDirectory,
  };
}

function deferred() {let release!: () => void; const promise = new Promise<void>(resolve => {release = resolve;}); return {promise, release};}

function originalHarness(t: TestContext, admitted = false, retainOriginalSettlement?: ContextGenerationUseCaseDependencies["retainOriginalSettlement"]) {
  let readAllowed = true, planCurrent = true, physical = false, entered = false, unused = false, attempted = false;
  let starts = 0, reads = 0, cancels = 0, generic = 0, lostAck = false;
  let request: any, control: RuntimeContextTaskAdmission | undefined;
  let prepareHook: (() => void) | undefined, readHook: (() => Promise<void>) | undefined;
  const reconciler = new OwnedTaskReconcilerService(); reconciler.stopObservation();
  const h = createHarness({reconciler, retainOriginalSettlement,
    authorize: async () => {if (!readAllowed) throw new Error("Current permission denied.");}});
  const context = {...h.context, ...(admitted ? {organizationId: createOrganizationId("org.original")} : {})};
  const registry = h.runtimeTaskRegistry;
  const rawStart = registry.startTask.bind(registry), rawRead = registry.getTaskStatus.bind(registry), rawCancel = registry.cancelTask.bind(registry);
  const cap: PreparedRuntimeContextTask = {
    async start() {
      assert.equal(this, cap); if (attempted) throw new Error("One original start only."); attempted = true;
      try {await control!.assertAllowed(); control!.assertCurrent();}
      catch (error) {unused = true; throw error;}
      entered = true; starts++; const result = await rawStart(request);
      if (lostAck) throw new Error("Synthetic lost ACK."); return result;
    },
    async read() {
      assert.equal(this, cap); await control!.assertAllowed(); control!.assertCurrent(); reads++;
      await readHook?.(); const result = await rawRead(request.requestId); result.requestId = request.requestId;
      if (request.payload.kind === "markdown-context-pack") {
        result.data.output.mediaType = CONTEXT_MARKDOWN_PACK_MEDIA_TYPE;
        result.data.preview.kind = "markdown-context-pack";
        result.data.manifest.kind = "markdown-context-pack"; result.data.manifest.mediaType = CONTEXT_MARKDOWN_PACK_MEDIA_TYPE;
        result.data.manifest.contextPack = request.payload.contextPack; delete result.data.manifest.embedding;
      }
      await control!.assertAllowed(); control!.assertCurrent(); return result;
    },
    async cancel() {assert.equal(this, cap); cancels++; return {...await rawCancel(request.requestId), requestId: request.requestId};},
    isSettled() {assert.equal(this, cap); return physical || unused;},
    async refreshSettlement() {assert.equal(this, cap); return physical || unused;},
    releaseUnused() {assert.equal(this, cap); if (entered) return false; unused = true; return true;},
  };
  const deny = async () => {generic++; assert.fail("No generic ID operation or alternate preparation.");};
  registry.startTask = deny; registry.getTaskStatus = deny; registry.cancelTask = deny;
  registry.startTaskWithoutInstalling = deny;
  registry[admitted ? "prepareContextTaskWithoutInstalling" : "prepareContextTask"] = async function(value: any, admission: RuntimeContextTaskAdmission) {
    assert.equal(this, registry); request = value; control = admission; prepareHook?.(); return cap;
  };
  const selected: StartContextGenerationCommand = admitted ? {kind: "markdown-context-pack", name: command().name,
    sources: command().sources, chunking: {strategy: "topic-aware", chunkCharacters: 256, overlapCharacters: 32, maximumChunks: 100},
    contextPack: {inputMode: "source-materials", method: "none", cleaningPreset: "standard"}} : command();
  const taskId = admitted ? randomUUID() : context.requestId;
  const admission: ApprovedContextGenerationAdmission = {taskId, organizationId: (context as any).organizationId, workspaceId: context.workspaceId,
    principalId: context.principalId, commandDigest: contextCommandDigest(selected), sources: [{artifactId: "artifact.source", storageKey: "artifact.source",
      digest: digest(h.sourceBytes), sizeBytes: h.sourceBytes.length, mediaType: "text/markdown", format: "markdown"}],
    isCurrent: () => planCurrent, stillAllowed: async () => planCurrent, issue: async () => "issued"};
  const start = () => admitted ? h.useCase.startAdmittedContext(selected, context, admission) : h.useCase.start(selected, context);
  t.after(async () => {
    readAllowed = true; physical = true;
    await reconciler.reconcileNow(); reconciler.stopObservation();
    const directory = h.getRuntimeDirectory();
    if (directory) {
      const target = resolve(directory);
      assert.equal(dirname(target), resolve(tmpdir())); assert.ok(basename(target).startsWith("ai-system-builder-context-"));
      // Only this fresh synthetic fixture; unknown-producer teardown is not app retirement proof.
      await rm(target, {recursive: true, force: true});
    }
  });
  return {h, registry, cap, context, selected, admission, taskId, start, reconciler,
    finish() {physical = true;}, revokeRead() {readAllowed = false;}, allowRead() {readAllowed = true;},
    revokePlan() {planCurrent = false;}, loseAck() {lostAck = true;}, request: () => request,
    prepareHook(value: typeof prepareHook) {prepareHook = value;}, readHook(value: typeof readHook) {readHook = value;},
    facts: () => ({starts, reads, cancels, generic})};
}

for (const admitted of [false, true]) test(`original ${admitted ? "admitted" : "normal"} Context lifetime is retained before preparation`, async t => {
  const group = new OriginalModelSettlementGroupService(); let registrations = 0, witness!: OriginalModelSettlementWitness;
  const f = originalHarness(t, admitted, original => {registrations++; witness = original; assert.equal(original.isSettled(), false);
    const ok = group.registerOriginal(original); group.seal(); return ok;});
  f.prepareHook(() => {assert.equal(registrations, 1); assert.equal(group.isSettled(), false);});
  assert.equal((await f.start()).ok, true); assert.equal(group.isSettled(), false);
  await f.h.useCase.read(f.taskId, f.context); assert.equal(group.isSettled(), false);
  const before = f.facts(), powers = f.h.powerCompletions.length;
  assert.equal(witness.isSettled(), false); assert.equal(group.isSettled(), false); assert.deepEqual(f.facts(), before);
  assert.equal(f.h.powerCompletions.length, powers);
  f.finish(); await f.reconciler.reconcileNow(); assert.equal(group.isSettled(), true);
  await access(f.h.getRuntimeDirectory()!); // Existing reviewed-result custody remains.
  assert.equal((await f.h.useCase.save(f.taskId, f.context)).ok, true);
  await assert.rejects(access(f.h.getRuntimeDirectory()!)); assert.equal(group.isSettled(), true);
});

test("Context retained source stays pending through original read and startup frames", async t => {
  const group = new OriginalModelSettlementGroupService();
  const f = originalHarness(t, false, witness => {const ok = group.registerOriginal(witness); group.seal(); return ok;});
  const powerEntered = deferred(), powerHeld = deferred();
  f.h.taskPowerLifecycle.startTask = async () => {powerEntered.release(); await powerHeld.promise;};
  const starting = f.start(); await powerEntered.promise;
  try {f.finish(); await f.reconciler.reconcileNow(); assert.equal(group.isSettled(), false);}
  finally {powerHeld.release(); await starting;}
  const entered = deferred(), held = deferred(); f.readHook(async () => {entered.release(); await held.promise;});
  const reading = f.h.useCase.read(f.taskId, f.context); await entered.promise;
  try {await f.reconciler.reconcileNow(); assert.equal(group.isSettled(), false);}
  finally {held.release(); await reading;}
  await f.reconciler.reconcileNow(); assert.equal(group.isSettled(), true);
});

test("Context callback refusal and malformed registration cannot issue native or legacy work", async t => {
  for (const produce of [() => false, () => undefined, () => "true", () => Promise.resolve(true),
    () => Promise.reject(new Error("Synthetic invalid registration"))]) {
    let witness!: OriginalModelSettlementWitness, value: unknown;
    const f = originalHarness(t, false, original => {witness = original; value = produce(); return value as never;});
    assert.equal((await f.start()).ok, false); assert.equal(f.facts().starts + f.facts().generic, 0);
    assert.equal(f.h.getRuntimeDirectory(), undefined); assert.equal(witness.isSettled(), value === false);
  }
});

test("throwing Context registration and active thenable remain uncertain without invoking hooks", async t => {
  let hooks = 0;
  const group = new OriginalModelSettlementGroupService();
  const failed = originalHarness(t, false, witness => {group.registerOriginal(witness); group.seal(); throw new Error("Synthetic unknown registration");});
  assert.equal((await failed.start()).ok, false); assert.equal(group.isSettled(), false);
  let original!: OriginalModelSettlementWitness;
  const f = originalHarness(t, false, witness => {original = witness;
    return {get then() {hooks++; throw new Error("Must not evaluate");}} as never;});
  assert.equal((await f.start()).ok, false); assert.equal(original.isSettled(), false); assert.equal(hooks, 0);
  assert.equal(f.facts().starts + failed.facts().starts + f.facts().generic + failed.facts().generic, 0);
});

test("configured Context source refuses missing preparation before staging or generic fallback", async t => {
  const group = new OriginalModelSettlementGroupService();
  const f = originalHarness(t, false, witness => {const ok = group.registerOriginal(witness); group.seal(); return ok;});
  delete f.registry.prepareContextTask;
  assert.equal((await f.start()).ok, false); assert.equal(f.facts().starts + f.facts().generic, 0);
  assert.equal(group.isSettled(), true); assert.equal(f.h.getRuntimeDirectory(), undefined);
});

test("configured healthy native absence cleans owned staging instead of selecting legacy Context", async t => {
  const group = new OriginalModelSettlementGroupService(); let directory!: string;
  const f = originalHarness(t, false, witness => {const ok = group.registerOriginal(witness); group.seal(); return ok;});
  f.registry.prepareContextTask = async (request: any) => {directory = request.payload.runtime.runtimeWorkingDirectory; return undefined;};
  assert.equal((await f.start()).ok, false); assert.equal(f.facts().starts + f.facts().generic, 0);
  assert.ok(directory); await assert.rejects(access(directory)); assert.equal(group.isSettled(), true);
});

test("known-unused Context still requires its original failed staging cleanup to finish", async t => {
  const group = new OriginalModelSettlementGroupService(); let directory: string | undefined, deny = true;
  const f = originalHarness(t, false, witness => {const ok = group.registerOriginal(witness); group.seal(); return ok;});
  f.prepareHook(() => {directory = f.request().payload.runtime.runtimeWorkingDirectory; f.revokeRead();});
  const originalRm = fsPromises.rm;
  fsPromises.rm = (async (path, options) => {if (deny && directory && String(path) === directory) throw new Error("Synthetic owned cleanup failure");
    return originalRm(path, options);}) as typeof fsPromises.rm;
  syncBuiltinESMExports();
  try {
    assert.equal((await f.start()).ok, false); assert.ok(directory); await access(directory);
    assert.equal(group.isSettled(), false); await f.reconciler.reconcileNow(); assert.equal(group.isSettled(), false);
    deny = false; await f.reconciler.reconcileNow(); await assert.rejects(access(directory));
    assert.equal(group.isSettled(), true); assert.equal(f.facts().starts + f.facts().generic, 0);
  } finally {deny = false; fsPromises.rm = originalRm; syncBuiltinESMExports(); await f.reconciler.reconcileNow();}
});

test("changed original Context registration is not invoked or adopted", async t => {
  let replacements = 0; const f = originalHarness(t, false, () => true);
  Object.defineProperty(f.h.dependencies, "retainOriginalSettlement", {value: () => {replacements++; return true;}});
  assert.equal((await f.start()).ok, false); assert.equal(replacements + f.facts().starts + f.facts().generic, 0);
});

test("unknown Context preparation cannot borrow a different or missing original native source", async t => {
  const group = new OriginalModelSettlementGroupService(); let directory!: string;
  const f = originalHarness(t, false, witness => {const ok = group.registerOriginal(witness); group.seal(); return ok;});
  f.prepareHook(() => {directory = f.request().payload.runtime.runtimeWorkingDirectory; throw new Error("Synthetic lost preparation reply");});
  assert.equal((await f.start()).ok, false); assert.ok(directory); await access(directory);
  f.finish(); await f.reconciler.reconcileNow(); assert.equal(group.isSettled(), false);
  assert.equal(f.facts().starts + f.facts().generic, 0);
  t.after(async () => {
    const target = resolve(directory); assert.equal(dirname(target), resolve(tmpdir()));
    assert.ok(basename(target).startsWith("ai-system-builder-context-"));
    // This test's inert preparer issued no worker; cleanup of its synthetic
    // bytes is not application proof and never changes the pending witness.
    await rm(target, {recursive: true, force: true}); assert.equal(group.isSettled(), false);
  });
});

test("original Context physical retirement does not grant revoked result access", async t => {
  const group = new OriginalModelSettlementGroupService();
  const f = originalHarness(t, false, witness => {const ok = group.registerOriginal(witness); group.seal(); return ok;});
  assert.equal((await f.start()).ok, true); f.revokeRead(); f.finish();
  await f.reconciler.reconcileNow(); assert.equal(group.isSettled(), true);
  const before = f.facts(), powers = f.h.powerCompletions.length;
  assert.equal(group.isSettled(), true); assert.deepEqual(f.facts(), before); assert.equal(f.h.powerCompletions.length, powers);
  assert.equal((await f.h.useCase.read(f.taskId, f.context)).ok, false);
  assert.equal((await f.h.useCase.save(f.taskId, f.context)).ok, false);
});

test("consumed Context plan metadata cannot hide a locally fenced unused native entry", async t => {
  const group = new OriginalModelSettlementGroupService(); let replacements = 0, issues = 0;
  const f = originalHarness(t, true, witness => {const ok = group.registerOriginal(witness); group.seal(); return ok;});
  Object.defineProperty(f.admission, "issue", {value: async () => {issues++; return "issued";}});
  const authorization = f.h.dependencies.workspaceAuthorization!;
  const original = authorization.authorizeWorkspaceOperation.bind(authorization); let changed = false;
  authorization.authorizeWorkspaceOperation = async request => {
    await original(request);
    if (!changed) {changed = true; f.registry.prepareContextTaskWithoutInstalling = async () => {replacements++; return f.cap;};}
  };
  const result = await f.start(); assert.equal(result.ok, false); assert.equal(issues, 1);
  assert.equal(f.facts().starts + f.facts().generic + replacements, 0);
  assert.equal(group.isSettled(), true, "Exact local nonentry plus completed owned cleanup remains physical proof; plan issue grants no retry");
  assert.equal((await f.start()).ok, false); assert.equal(issues, 1);
});

test("original generation results can be reviewed before physical completion without ending power or deleting inputs", async t => {
  const f = originalHarness(t); assert.equal((await f.start()).ok, true);
  const result = await f.h.useCase.read(f.taskId, f.context); assert.ok(result.ok); assert.equal(result.value.state, "review-required");
  await access(f.h.getRuntimeDirectory()!); assert.equal(f.h.powerCompletions.length, 0); assert.equal(f.reconciler.status.pending, 1);
  f.finish(); await f.reconciler.reconcileNow(); assert.equal(f.h.powerCompletions.length, 1); assert.equal(f.reconciler.status.pending, 0);
  await access(f.h.getRuntimeDirectory()!); // Review custody is separate from the finished model.
  assert.equal((await f.h.useCase.save(f.taskId, f.context)).ok, true); await assert.rejects(access(f.h.getRuntimeDirectory()!));
  assert.equal(f.facts().generic, 0);
});

test("saving a valid review defers only staged retirement while original physical work remains", async t => {
  const f = originalHarness(t); await f.start(); await f.h.useCase.read(f.taskId, f.context);
  const saved = await f.h.useCase.save(f.taskId, f.context); assert.ok(saved.ok); assert.equal(saved.value.state, "saved");
  assert.equal(f.h.stored.length, 1); await access(f.h.getRuntimeDirectory()!); assert.equal(f.h.powerCompletions.length, 0);
  f.finish(); await f.reconciler.reconcileNow(); await assert.rejects(access(f.h.getRuntimeDirectory()!));
  assert.equal(f.reconciler.status.pending, 0); assert.equal(f.h.powerCompletions.length, 1);
});

test("original cancellation status does not supply physical cleanup proof", async t => {
  const f = originalHarness(t); await f.start(); const cancelled = await f.h.useCase.cancel(f.taskId, f.context);
  assert.ok(cancelled.ok); assert.equal(cancelled.value.state, "cancelled"); await access(f.h.getRuntimeDirectory()!);
  assert.equal(f.h.powerCompletions.length, 0); f.finish(); await f.reconciler.reconcileNow();
  await assert.rejects(access(f.h.getRuntimeDirectory()!)); assert.equal(f.facts().generic, 0);
});

test("lost original ACK retains exact staging and never discovers a generic task", async t => {
  const f = originalHarness(t); f.loseAck(); assert.equal((await f.start()).ok, false);
  await access(f.h.getRuntimeDirectory()!); assert.equal(f.reconciler.status.pending, 1); assert.equal(f.facts().reads, 0);
  await f.reconciler.reconcileNow(); await access(f.h.getRuntimeDirectory()!); assert.equal(f.facts().generic, 0);
  f.finish(); await f.reconciler.reconcileNow(); await assert.rejects(access(f.h.getRuntimeDirectory()!));
  assert.equal(f.reconciler.status.pending, 0);
});

test("a host-stop assertion leaves unconfirmed original work and input retained", async t => {
  const f = originalHarness(t); await f.start(); await f.reconciler.settleAfterRuntimeStop(["python"]);
  await access(f.h.getRuntimeDirectory()!); assert.equal(f.reconciler.status.pending, 1); assert.equal(f.h.powerCompletions.length, 0);
  f.finish(); await f.reconciler.reconcileNow(); assert.equal(f.reconciler.status.pending, 0);
  await assert.rejects(access(f.h.getRuntimeDirectory()!));
});

test("admitted generation keeps accepted-result read permission separate from the consumed start plan", async t => {
  const f = originalHarness(t, true); assert.equal((await f.start()).ok, true); f.revokePlan();
  const readContext = {...f.context, requestId: "fresh-result-read"};
  const result = await f.h.useCase.read(f.taskId, readContext); assert.ok(result.ok); assert.equal(result.value.state, "review-required");
  await assert.rejects(f.cap.start()); assert.equal(f.facts().starts, 1); assert.equal(f.facts().generic, 0);
  f.revokeRead(); assert.equal((await f.h.useCase.read(f.taskId, readContext)).ok, false);
  f.allowRead(); f.finish(); await f.reconciler.reconcileNow();
});

test("admitted original dispatch cannot use read permission after its plan is withdrawn before ACK", async t => {
  const f = originalHarness(t, true); f.prepareHook(() => f.revokePlan());
  const result = await f.start(); assert.equal(result.ok, false); assert.equal(f.facts().starts, 0);
  await assert.rejects(access(f.request().payload.runtime.runtimeWorkingDirectory)); assert.equal(f.reconciler.status.pending, 0);
});

test("an original business read pending after model completion prevents first consumer retirement", async t => {
  const f = originalHarness(t), entered = deferred(), held = deferred(); await f.start();
  f.readHook(async () => {entered.release(); await held.promise;});
  const reading = f.h.useCase.read(f.taskId, f.context); await entered.promise; f.finish();
  try {await f.reconciler.reconcileNow(); assert.equal(f.reconciler.status.pending, 1); assert.equal(f.h.powerCompletions.length, 0);}
  finally {held.release();}
  assert.equal((await reading).ok, true); await f.reconciler.reconcileNow(); assert.equal(f.reconciler.status.pending, 0);
});

test("original generation refuses a modern preparation getter without executing or dispatching", async t => {
  const f = originalHarness(t); let getters = 0;
  Object.defineProperty(f.registry, "prepareContextTask", {get() {getters++; throw new Error("Never evaluate.");}});
  assert.equal((await f.start()).ok, false); assert.equal(getters, 0); assert.equal(f.facts().starts + f.facts().generic, 0);
});

test("fast model completion cannot overtake pending power registration or its original start frame", async t => {
  const f = originalHarness(t), entered = deferred(), held = deferred();
  f.h.taskPowerLifecycle.startTask = async () => {entered.release(); await held.promise;};
  const starting = f.start(); await entered.promise; f.finish();
  try {await f.reconciler.reconcileNow(); assert.equal(f.reconciler.status.pending, 1); assert.equal(f.h.powerCompletions.length, 0);}
  finally {held.release();}
  assert.equal((await starting).ok, true); await f.reconciler.reconcileNow();
  assert.equal(f.h.powerCompletions.length, 1); assert.equal(f.reconciler.status.pending, 0);
});

test("known healthy legacy absence repeats admitted permission before any fallback effect", async t => {
  const f = originalHarness(t, true), selectedPrepare = f.registry.prepareContextTaskWithoutInstalling;
  f.registry.prepareContextTaskWithoutInstalling = async function(request: any, admission: RuntimeContextTaskAdmission) {
    await selectedPrepare.call(this, request, admission); f.revokePlan(); return undefined;
  };
  const result = await f.start(); assert.equal(result.ok, false); assert.equal(f.facts().generic + f.facts().starts, 0);
  await assert.rejects(access(f.request().payload.runtime.runtimeWorkingDirectory)); assert.equal(f.reconciler.status.pending, 0);
});

test("modern unknown preparation cannot downgrade, discover a task or claim stop-based cleanup", async t => {
  const f = originalHarness(t), selectedPrepare = f.registry.prepareContextTask;
  f.registry.prepareContextTask = async function(request: any, admission: RuntimeContextTaskAdmission) {
    await selectedPrepare.call(this, request, admission); throw new Error("Synthetic unknown preparation.");
  };
  assert.equal((await f.start()).ok, false); assert.equal(f.facts().generic + f.facts().starts, 0);
  const directory = f.request().payload.runtime.runtimeWorkingDirectory; await access(directory);
  await f.reconciler.settleAfterRuntimeStop(["python"]); await access(directory); assert.equal(f.reconciler.status.pending, 1);
});

for (const synchronous of [false, true]) {
  test(`original power retirement ${synchronous ? "throw" : "rejection"} preserves verified review and retries only retirement`, async t => {
    const f = originalHarness(t); assert.equal((await f.start()).ok, true); f.finish();
    let denied = true, calls = 0;
    const fail = () => {calls++; if (denied) throw new Error("Synthetic power retirement failure.");};
    f.h.taskPowerLifecycle.completeTask = synchronous ? () => {fail(); return Promise.resolve();} : async () => {fail();};
    const reviewed = await f.h.useCase.read(f.taskId, f.context);
    assert.ok(reviewed.ok); assert.equal(reviewed.value.state, "review-required");
    await f.reconciler.reconcileNow(); assert.deepEqual(f.reconciler.status, {pending: 1, retrying: 1});
    await access(f.h.getRuntimeDirectory()!); denied = false;
    await f.reconciler.reconcileNow(); assert.equal(f.reconciler.status.pending, 0);
    assert.equal((await f.h.useCase.read(f.taskId, f.context)).ok, true); assert.ok(calls >= 3);
    assert.equal(f.facts().starts, 1); assert.equal(f.h.deleted.length, 0);
  });
}

test("original power retirement failure preserves acknowledged ordinary Save and retries cleanup without compensating bytes", async t => {
  const f = originalHarness(t); await f.start(); await f.h.useCase.read(f.taskId, f.context); f.finish();
  let denied = true;
  f.h.taskPowerLifecycle.completeTask = async () => {if (denied) throw new Error("Synthetic power retirement failure.");};
  const saved = await f.h.useCase.save(f.taskId, f.context);
  assert.ok(saved.ok); assert.equal(saved.value.state, "saved");
  assert.equal(f.h.stored.length, 1); assert.equal(f.h.deleted.length, 0); await access(f.h.getRuntimeDirectory()!);
  await f.reconciler.reconcileNow(); assert.deepEqual(f.reconciler.status, {pending: 1, retrying: 1});
  denied = false; await f.reconciler.reconcileNow(); assert.equal(f.reconciler.status.pending, 0);
  await assert.rejects(access(f.h.getRuntimeDirectory()!));
  const retained = await f.h.useCase.read(f.taskId, f.context);
  assert.ok(retained.ok); assert.equal(retained.value.state, "saved"); assert.equal(f.h.deleted.length, 0);
  assert.equal(f.h.stored.length, 1); assert.equal(f.facts().starts, 1);
});

test("original staging removal failure preserves Save while retaining the exact cleanup owner", async t => {
  const f = originalHarness(t); await f.start(); await f.h.useCase.read(f.taskId, f.context); f.finish();
  const directory = f.h.getRuntimeDirectory()!, originalRm = fsPromises.rm;
  let denied = true, attempts = 0;
  fsPromises.rm = async (path, options) => {
    if (path === directory) {attempts++; if (denied) throw new Error("Synthetic staging removal failure.");}
    return originalRm(path, options);
  };
  syncBuiltinESMExports();
  try {
    const saved = await f.h.useCase.save(f.taskId, f.context); assert.ok(saved.ok); assert.equal(saved.value.state, "saved");
    assert.equal(f.h.deleted.length, 0); await access(directory);
    await f.reconciler.reconcileNow(); assert.deepEqual(f.reconciler.status, {pending: 1, retrying: 1});
    denied = false; await f.reconciler.reconcileNow(); assert.equal(f.reconciler.status.pending, 0);
    await assert.rejects(access(directory)); assert.ok(attempts >= 3); assert.equal(f.h.deleted.length, 0);
  } finally {fsPromises.rm = originalRm; syncBuiltinESMExports();}
});

test("original generation preserves a valid colon identity without changing its native contract", async t => {
  const f = originalHarness(t), requestId = "context:original";
  const result = await f.h.useCase.start(f.selected, {...f.context, requestId});
  assert.ok(result.ok); assert.equal(result.value.requestId, requestId); assert.equal(f.facts().starts, 1);
  const reviewed = await f.h.useCase.read(requestId, f.context); assert.ok(reviewed.ok);
  assert.equal(reviewed.value.state, "review-required"); f.finish(); await f.reconciler.reconcileNow();
  assert.equal(f.reconciler.status.pending, 0);
});

test("public cancellation joins a failed original power retirement without leaking its exception", {timeout: 5000}, async t => {
  const f = originalHarness(t); await f.start(); await f.h.useCase.read(f.taskId, f.context); f.finish();
  const entered = deferred(); let rejectPower!: (error: Error) => void;
  const held = new Promise<void>((_, reject) => {rejectPower = reject;});
  f.h.taskPowerLifecycle.completeTask = () => {entered.release(); return held;};
  const observing = f.reconciler.reconcileNow(); await entered.promise;
  let cancellationFinished = false;
  const cancelling = f.h.useCase.cancel(f.taskId, f.context);
  void cancelling.then(() => {cancellationFinished = true;}, () => {cancellationFinished = true;});
  try {
    await nextTurn(); assert.equal(f.facts().cancels, 1); assert.equal(cancellationFinished, false);
    rejectPower(new Error("Synthetic shared retirement rejection."));
    const cancelled = await cancelling; assert.ok(cancelled.ok); assert.equal(cancelled.value.state, "cancelled");
    await observing; assert.equal(f.reconciler.status.pending, 1); await access(f.h.getRuntimeDirectory()!);
  } finally {
    rejectPower(new Error("Synthetic test teardown.")); await observing; await cancelling.catch(() => {});
    f.h.taskPowerLifecycle.completeTask = async () => {};
  }
  await f.reconciler.reconcileNow(); assert.equal(f.reconciler.status.pending, 0);
  await assert.rejects(access(f.h.getRuntimeDirectory()!)); assert.equal(f.facts().starts, 1);
});

test("private normal Context invocation is inert, detached, one-use and physically owned", async t => {
  const f = originalHarness(t), selected = structuredClone(f.selected), context = {...f.context};
  const invocation = f.h.useCase.prepareOriginalStartInvocation(selected, context);
  assert.ok(invocation); assert.equal(f.h.getRuntimeDirectory(), undefined);
  assert.equal(f.facts().starts, 0); assert.equal(await invocation.isSettled(), false);
  (selected as any).name = "Changed name"; (selected.sources as any)[0].artifactId = "changed-source";
  (selected.chunking as any).chunkCharacters = 999; (selected.embedding as any).device = "cuda";
  context.requestId = "changed-request";
  const started = await invocation.invoke(); assert.ok(started.ok);
  assert.equal(started.value.requestId, f.taskId); assert.equal(f.request().payload.name, f.selected.name);
  assert.equal(f.request().payload.chunking.chunkCharacters, 256); assert.equal(f.request().payload.embedding.device, undefined);
  assert.equal(f.request().payload.sources[0].artifactId, "artifact.source");
  await assert.rejects(invocation.invoke()); assert.equal(f.facts().starts, 1);
  const reviewed = await f.h.useCase.read(f.taskId, f.context); assert.ok(reviewed.ok);
  assert.equal(reviewed.value.state, "review-required"); assert.equal(await invocation.isSettled(), false);
  f.finish(); await f.reconciler.reconcileNow(); assert.equal(await invocation.isSettled(), true);
  await access(f.h.getRuntimeDirectory()!);
  const saved = await f.h.useCase.save(f.taskId, f.context); assert.ok(saved.ok);
  assert.equal(saved.value.state, "saved"); await assert.rejects(access(f.h.getRuntimeDirectory()!));
});

test("private Context invocation retains early preparation and outer Start frames", async t => {
  const f = originalHarness(t), entered = deferred(), held = deferred();
  const original = f.registry.prepareContextTask;
  f.registry.prepareContextTask = async function (...args: any[]) {
    const result = await Reflect.apply(original, this, args); entered.release(); await held.promise; return result;
  };
  const invocation = f.h.useCase.prepareOriginalStartInvocation(f.selected, f.context)!;
  const starting = invocation.invoke(); await entered.promise;
  try {f.finish(); await f.reconciler.reconcileNow(); assert.equal(await invocation.isSettled(), false);}
  finally {held.release(); assert.ok((await starting).ok);}
  await f.reconciler.reconcileNow(); assert.equal(await invocation.isSettled(), true);
});

test("private Context invocation refuses changed original preparation without entering runtime", async t => {
  const f = originalHarness(t), invocation = f.h.useCase.prepareOriginalStartInvocation(f.selected, f.context)!;
  f.registry.prepareContextTask = async () => {assert.fail("Changed original method must not run.");};
  await assert.rejects(invocation.invoke()); assert.equal(await invocation.isSettled(), true);
  assert.equal(f.facts().starts + f.facts().generic, 0); assert.equal(f.h.getRuntimeDirectory(), undefined);
});

test("private Context invocation refuses missing original preparation and healthy absence without legacy dispatch", async t => {
  const f = originalHarness(t); delete f.registry.prepareContextTask;
  assert.equal(f.h.useCase.prepareOriginalStartInvocation(f.selected, f.context), undefined);
  const g = originalHarness(t);
  g.registry.prepareContextTask = async () => undefined;
  const invocation = g.h.useCase.prepareOriginalStartInvocation(g.selected, g.context)!;
  assert.equal((await invocation.invoke()).ok, false); assert.equal(await invocation.isSettled(), true);
  assert.equal(g.facts().starts + g.facts().generic, 0);
});

test("private Context invocation holds unknown native acknowledgements and original cancellation", async t => {
  const f = originalHarness(t); f.loseAck();
  const invocation = f.h.useCase.prepareOriginalStartInvocation(f.selected, f.context)!;
  assert.equal((await invocation.invoke()).ok, false); assert.equal(f.facts().starts, 1);
  assert.equal(await invocation.isSettled(), false); await f.reconciler.cancelAndReconcile();
  assert.equal(await invocation.isSettled(), false); assert.equal(f.facts().starts, 1);
  f.finish(); await f.reconciler.reconcileNow(); assert.equal(await invocation.isSettled(), true);
});

test("private Context invocation retains original failed cleanup without compensating saved data", async t => {
  const f = originalHarness(t), invocation = f.h.useCase.prepareOriginalStartInvocation(f.selected, f.context)!;
  assert.ok((await invocation.invoke()).ok); await f.h.useCase.read(f.taskId, f.context); f.finish();
  let denied = true;
  f.h.taskPowerLifecycle.completeTask = async () => {if (denied) throw new Error("Synthetic cleanup remains pending.");};
  const saved = await f.h.useCase.save(f.taskId, f.context); assert.ok(saved.ok);
  assert.equal(saved.value.state, "saved"); await f.reconciler.reconcileNow();
  assert.equal(await invocation.isSettled(), false); assert.equal(f.h.deleted.length, 0);
  denied = false; await f.reconciler.reconcileNow(); assert.equal(await invocation.isSettled(), true);
  await assert.rejects(access(f.h.getRuntimeDirectory()!)); assert.equal(f.h.deleted.length, 0);
});

test("ordinary Context input capture preserves the canonical large manual-content profile", () => {
  const raw = {kind: "rag-database" as const, name: "Manual knowledge", sources: [],
    manualEntries: Array.from({length: 5}, (_, index) => ({id: "entry." + index, title: "Entry", content: "A".repeat(200_000)})),
    chunking: {strategy: "fixed-length" as const, chunkCharacters: 256, overlapCharacters: 32},
    embedding: {provider: "transformers" as const, modelId: "local/test-embedding"}};
  const copied = captureOriginalContextCommand(raw);
  raw.manualEntries[0].content = "Changed";
  assert.equal(copied.manualEntries![0].content.length, 200_000);
  assert.ok(Object.isFrozen(copied.manualEntries![0])); assert.ok(Object.isFrozen(copied.chunking));
  assert.equal(captureOriginalContextCommand({...raw, kind: "markdown-context-pack", embedding: undefined,
    manualEntries: [copied.manualEntries![0]], contextPack: {inputMode: "manual", method: "none"}}).manualEntries![0].content.length, 200_000);
  assert.throws(() => captureOriginalContextCommand({...raw, manualEntries: [{id: "entry", title: "Entry", content: "A".repeat(200_001)}]}));
});

test("ordinary Context capture refuses active, cyclic, unknown and internal-only input without evaluating it", t => {
  const f = originalHarness(t); let hooks = 0;
  const active = {...f.selected}; Object.defineProperty(active, "name", {enumerable: true, get() {hooks++; return "Hidden";}});
  const proxy = new Proxy(f.selected, {ownKeys() {hooks++; return [];}});
  const cyclic: any = {...f.selected}; cyclic.chunking = cyclic;
  for (const command of [active, proxy, cyclic, {...f.selected, unexpected: true},
    {...f.selected, embedding: {...f.selected.embedding, localModelReference: "/synthetic/private"}}])
    assert.equal(f.h.useCase.prepareOriginalStartInvocation(command, f.context), undefined);
  const context = {...f.context}; Object.defineProperty(context, "principalId", {enumerable: true, get() {hooks++; return "Hidden";}});
  assert.equal(f.h.useCase.prepareOriginalStartInvocation(f.selected, context), undefined);
  assert.equal(hooks, 0); assert.equal(f.facts().starts + f.facts().generic, 0);
});

test("private approved Context invocation is inert, detached, one-use and cache-only after withdrawal", async t => {
  const f = originalHarness(t, true);
  const invocation = f.h.useCase.prepareOriginalAdmittedContextInvocation(f.selected, f.context, f.admission);
  assert.ok(invocation); assert.equal(f.facts().starts, 0); assert.equal(f.h.getRuntimeDirectory(), undefined);
  assert.equal(await invocation.isSettled(), false);
  Object.defineProperty(f.selected, "name", {value: "Changed after preparation"});
  Object.defineProperty(f.selected.sources[0], "artifactId", {value: "artifact.changed"});
  Object.defineProperty(f.admission.sources[0], "storageKey", {value: "artifact.changed"});
  assert.ok((await invocation.invoke()).ok); assert.equal(f.facts().starts, 1);
  await assert.rejects(invocation.invoke());
  assert.equal(await invocation.isSettled(), false);
  await f.h.useCase.read(f.taskId, f.context);
  assert.equal(await invocation.isSettled(), false, "Terminal business data is not physical completion.");
  f.revokePlan(); f.revokeRead(); f.finish(); await f.reconciler.reconcileNow();
  const before = f.facts(), powers = f.h.powerCompletions.length;
  assert.equal(await invocation.isSettled(), true);
  assert.equal(await invocation.isSettled(), true);
  assert.deepEqual(f.facts(), before); assert.equal(f.h.powerCompletions.length, powers);
});

test("private approved Context invocation keeps original admission receivers", async t => {
  const f = originalHarness(t, true); let checks = 0, issues = 0;
  Object.defineProperty(f.admission, "isCurrent", {value: function (this: typeof f.admission) {assert.equal(this, f.admission); checks++; return true;}});
  Object.defineProperty(f.admission, "stillAllowed", {value: async function (this: typeof f.admission) {assert.equal(this, f.admission); checks++; return true;}});
  Object.defineProperty(f.admission, "issue", {value: async function (this: typeof f.admission) {assert.equal(this, f.admission); issues++; return "issued" as const;}});
  const invocation = f.h.useCase.prepareOriginalAdmittedContextInvocation(f.selected, f.context, f.admission)!;
  assert.ok((await invocation.invoke()).ok); assert.ok(checks > 0); assert.equal(issues, 1);
  assert.equal(await invocation.isSettled(), false);
  f.finish(); await f.reconciler.reconcileNow(); assert.equal(await invocation.isSettled(), true);
});

test("private approved Context invocation keeps its foreground frame through held issuance", async t => {
  const f = originalHarness(t, true), entered = deferred(), held = deferred();
  Object.defineProperty(f.admission, "issue", {value: async () => {entered.release(); await held.promise; return "issued" as const;}});
  const invocation = f.h.useCase.prepareOriginalAdmittedContextInvocation(f.selected, f.context, f.admission)!;
  const starting = invocation.invoke();
  await Promise.race([entered.promise, starting.then(() => {throw new Error("Original issue was not reached.");})]);
  try {assert.equal(await invocation.isSettled(), false); assert.equal(f.facts().starts, 0);}
  finally {held.release(); assert.ok((await starting).ok);}
  assert.equal(await invocation.isSettled(), false);
  f.finish(); await f.reconciler.reconcileNow(); assert.equal(await invocation.isSettled(), true);
});

test("private approved Context invocation proves local denial but keeps unknown issue reserved", async t => {
  const denied = originalHarness(t, true);
  Object.defineProperty(denied.admission, "isCurrent", {value: () => false});
  const unused = denied.h.useCase.prepareOriginalAdmittedContextInvocation(denied.selected, denied.context, denied.admission)!;
  assert.equal((await unused.invoke()).ok, false); assert.equal(await unused.isSettled(), true);
  assert.equal(denied.facts().starts + denied.facts().generic, 0);
  const unknown = originalHarness(t, true);
  Object.defineProperty(unknown.admission, "issue", {value: async () => "unconfirmed" as const});
  const held = unknown.h.useCase.prepareOriginalAdmittedContextInvocation(unknown.selected, unknown.context, unknown.admission)!;
  assert.equal((await held.invoke()).ok, false); assert.equal(await held.isSettled(), false);
  assert.equal(unknown.facts().starts + unknown.facts().generic, 0);
});

for (const kind of ["sync-promise", "thenable", "own-then", "nonboolean"] as const)
test(`private approved Context invocation with ${kind} admission stays uncertain without invoking then hooks`, async t => {
  const f = originalHarness(t, true); let hooks = 0;
  const promise = Promise.resolve(true);
  if (kind === "own-then") Object.defineProperty(promise, "then", {get() {hooks++; throw new Error("No caller hook.");}});
  if (kind === "sync-promise") Object.defineProperty(f.admission, "isCurrent", {value: () => promise});
  else Object.defineProperty(f.admission, "stillAllowed", {value: () => kind === "thenable" ? {then() {hooks++;}} : kind === "nonboolean" ? Promise.resolve("yes") : promise});
  const invocation = f.h.useCase.prepareOriginalAdmittedContextInvocation(f.selected, f.context, f.admission)!;
  assert.equal((await invocation.invoke()).ok, false); assert.equal(await invocation.isSettled(), false);
  assert.equal(f.facts().starts + f.facts().generic, 0); assert.equal(hooks, 0);
});

test("private approved Context invocation refuses changed original preparation before entry", async t => {
  const f = originalHarness(t, true);
  const invocation = f.h.useCase.prepareOriginalAdmittedContextInvocation(f.selected, f.context, f.admission)!;
  f.registry.prepareContextTaskWithoutInstalling = async () => {assert.fail("Changed original method cannot run.");};
  await assert.rejects(invocation.invoke()); assert.equal(await invocation.isSettled(), true);
  assert.equal(f.facts().starts + f.facts().generic, 0); assert.equal(f.h.getRuntimeDirectory(), undefined);
});

test("private approved Context invocation refuses changed admission during a wait without native entry", async t => {
  const f = originalHarness(t, true), entered = deferred(), held = deferred();
  Object.defineProperty(f.admission, "stillAllowed", {value: async () => {entered.release(); await held.promise; return true;}});
  const invocation = f.h.useCase.prepareOriginalAdmittedContextInvocation(f.selected, f.context, f.admission)!;
  const starting = invocation.invoke();
  await Promise.race([entered.promise, starting.then(() => {throw new Error("Original policy wait was not reached.");})]);
  try {Object.defineProperty(f.admission, "isCurrent", {value: () => true});}
  finally {held.release(); await assert.rejects(starting, /Original Context invocation/);}
  assert.equal(f.facts().starts + f.facts().generic, 0); assert.equal(await invocation.isSettled(), false);
});

test("private approved Context invocation cannot fall back when original installed-only preparation is absent", t => {
  const f = originalHarness(t, true); f.registry.prepareContextTaskWithoutInstalling = undefined;
  assert.equal(f.h.useCase.prepareOriginalAdmittedContextInvocation(f.selected, f.context, f.admission), undefined);
  assert.equal(f.facts().starts + f.facts().generic, 0);
});

test("private approved Context invocation does not adopt an existing task from duplicate admission", async t => {
  const f = originalHarness(t, true); assert.ok((await f.start()).ok);
  const invocation = f.h.useCase.prepareOriginalAdmittedContextInvocation(f.selected, f.context, f.admission)!;
  assert.equal((await invocation.invoke()).ok, false); assert.equal(await invocation.isSettled(), false);
  f.finish(); await f.reconciler.reconcileNow();
  assert.equal(await invocation.isSettled(), false); assert.equal(f.facts().starts, 1);
});

test("private approved Context invocation proves original readiness refusal without entering preparation", async t => {
  const f = originalHarness(t, true); f.registry.startTaskWithoutInstalling = undefined;
  const invocation = f.h.useCase.prepareOriginalAdmittedContextInvocation(f.selected, f.context, f.admission)!;
  assert.ok(invocation); const result = await invocation.invoke();
  assert.equal(result.ok, false); assert.equal(result.admittedStartOutcome, "not-started");
  assert.equal(await invocation.isSettled(), true); assert.equal(f.h.getRuntimeDirectory(), undefined);
  assert.equal(f.facts().starts + f.facts().generic, 0);
});

test("private approved Context invocation reuses qualified unused handoff after denied issuance", async t => {
  const f = originalHarness(t, true);
  Object.defineProperty(f.admission, "issue", {value: async () => "denied" as const});
  const invocation = f.h.useCase.prepareOriginalAdmittedContextInvocation(f.selected, f.context, f.admission)!;
  assert.equal((await invocation.invoke()).ok, false); await f.reconciler.reconcileNow();
  assert.equal(await invocation.isSettled(), true); assert.equal(f.facts().starts + f.facts().generic, 0);
});
