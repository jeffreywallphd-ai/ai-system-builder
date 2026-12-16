import assert from "node:assert/strict";
import test, {mock, type TestContext} from "node:test";
import {syncBuiltinESMExports} from "node:module";
import {createHash} from "node:crypto";
import {readdirSync, statSync} from "node:fs";
import fileOperations, {mkdtemp, mkdir, writeFile, readFile, readdir, lstat, rm, link, symlink, rename} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {createWorkspaceId} from "../../../../contracts/workspace";
import type {ModelInventoryRecord} from "../../../../contracts/model";
import type {ApprovedImageGenerationFence, ImageCheckpointInspectionAuthority} from "../../../../application/ports/image/approved-image-generation.port";
import {createApprovedImageCheckpointResolverAdapter, createImageCheckpointInspectionAdapter, createOriginalApprovedImageCheckpointSource} from "../createApprovedImageCheckpointResolverAdapter";

async function fixture(t: TestContext) {
  const parent = path.resolve(tmpdir()), root = await mkdtemp(path.join(parent, "image-checkpoint-"));
  const identity = await lstat(root, {bigint: true});
  t.after(async () => {
    const current = await lstat(root, {bigint: true});
    assert.equal(path.dirname(root), parent); assert.equal(current.isSymbolicLink(), false);
    assert.equal(current.dev, identity.dev); assert.equal(current.ino, identity.ino);
    await rm(root, {recursive: true});
  });
  const source = path.join(root, "source"), target = path.join(root, "target"); await mkdir(source); await mkdir(target);
  const bytes = Buffer.alloc(65537, 9), sha256 = createHash("sha256").update(bytes).digest("hex");
  const reference = {workspaceId: "workspace.checkpoint", modelRecordId: "model.checkpoint", updatedAt: "2026-11-27T00:00:00.000Z",
    fileName: "image.safetensors", byteLength: bytes.length, sha256};
  const sourceFile = path.join(source, reference.fileName); await writeFile(sourceFile, bytes);
  const model: ModelInventoryRecord = {workspaceId: createWorkspaceId(reference.workspaceId), modelRecordId: reference.modelRecordId,
    createdAt: reference.updatedAt, updatedAt: reference.updatedAt, displayName: "Synthetic image checkpoint", localPath: source,
    source: "local", lifecycleStatus: "downloaded", artifactForm: "checkpoint", provider: "huggingface", serializationFormat: "safetensors", taskTags: ["text-to-image"]};
  const state = {reads: 0, current: true, onRead: (_count: number) => {}, onAssert: () => {}, readGate: undefined as Promise<void> | undefined};
  const models = {async readRecordedModel(workspace: unknown, id: unknown) {
    assert.equal(workspace, reference.workspaceId); assert.equal(id, reference.modelRecordId);
    state.onRead(++state.reads); await state.readGate; return model;
  }, async listModels() {throw Error("Discovery is forbidden.");}};
  const fence: ApprovedImageGenerationFence = {async authorize() {if (!state.current) throw Error("private policy");},
    assertCurrent() {state.onAssert(); if (!state.current) throw Error("private current");}};
  const dependencies = {models, reference, checkpointDirectory: target, maximumCheckpointBytes: bytes.length, minimumFreeDiskBytes: 0};
  const resolve = createApprovedImageCheckpointResolverAdapter(dependencies);
  const request = {workspaceId: reference.workspaceId, selectedModel: reference.modelRecordId, taskTag: "text-to-image"};
  return {root, source, target, bytes, reference, sourceFile, model, state, models, fence, dependencies, resolve, request,
    targetFile: path.join(target, "aisb-" + sha256 + ".safetensors")};
}

async function inspectionFixture(t: TestContext, payloadBytes = 4) {
  const f = await fixture(t), header = Buffer.from(JSON.stringify({weight: {dtype: "F32", shape: [payloadBytes / 4], data_offsets: [0, payloadBytes]}}));
  const prefix = Buffer.alloc(8); prefix.writeBigUInt64LE(BigInt(header.length));
  const bytes = Buffer.concat([prefix, header, Buffer.alloc(payloadBytes, 7)]); await writeFile(f.sourceFile, bytes);
  const target = {workspaceId: f.reference.workspaceId, modelRecordId: f.reference.modelRecordId,
    updatedAt: f.reference.updatedAt, fileName: f.reference.fileName};
  const authority: ImageCheckpointInspectionAuthority = {target, authorizeRead: f.fence.authorize, assertCurrent: f.fence.assertCurrent};
  const dependencies = {models: f.models, maximumCheckpointBytes: Math.max(1024 ** 2, bytes.length)};
  const inspector = createImageCheckpointInspectionAdapter(dependencies);
  return {...f, bytes, inspectionTarget: target, authority, inspectionDependencies: dependencies, inspector};
}

test("inspection returns only immutable exact local metadata without copying, loading or approving", async t => {
  const f = await inspectionFixture(t);
  Object.defineProperty(f.model, "metadata", {get() {throw Error("Private metadata must not be read.");}});
  const result = await f.inspector.inspectCheckpoint(f.inspectionTarget, f.authority);
  assert.deepEqual(result, {...f.inspectionTarget, byteLength: f.bytes.length,
    sha256: createHash("sha256").update(f.bytes).digest("hex"), verification: {
      localBytes: "sha256-current-local", header: "safetensors-header-inspected", supplier: "not-checked", runtimeReadiness: "not-checked", nativeCustody: "not-checked"}});
  assert.ok(Object.isFrozen(result)); assert.ok(Object.isFrozen(result.verification));
  assert.equal(f.state.reads, 2); assert.deepEqual(await readdir(f.target), []);
  assert.deepEqual(await readFile(f.sourceFile), f.bytes);
  assert.equal(JSON.stringify(result).includes(f.source), false);
});

test("inspection retains five original policy waits and two separately opened structural and full byte reads", async t => {
  const f = await inspectionFixture(t, 2 * 1024 ** 2 + 4), originalOpen = fileOperations.open;
  let authorized = 0, opened = 0; const headerLengths: number[] = [], payloadBytes: number[] = [], payloadCalls: number[] = [], handles: Awaited<ReturnType<typeof originalOpen>>[] = [];
  const authorizeRead = f.authority.authorizeRead;
  Object.assign(f.authority, {async authorizeRead() {authorized++; await authorizeRead.call(f.authority);}});
  const restores: (() => void)[] = [];
  const hook = mock.method(fileOperations, "open", async (...args: Parameters<typeof originalOpen>) => {
    const handle = await originalOpen(...args);
    if (args[0] === f.sourceFile && args[1] === "r") {
      const index = opened++; handles.push(handle); payloadBytes[index] = 0; headerLengths[index] = 0; payloadCalls[index] = 0;
      const read = handle.read.bind(handle);
      const readHook = mock.method(handle, "read", async (...parameters: Parameters<typeof handle.read>) => {
        const result = await Reflect.apply(read, undefined, parameters);
        const position = (parameters as unknown as [Buffer, number, number, number | null])[3];
        if (position === 0) headerLengths[index]++;
        if (position === null) {
          assert.ok((parameters as unknown as [Buffer, number, number])[2] <= 1024 ** 2);
          payloadCalls[index]++; payloadBytes[index] += result.bytesRead;
        }
        return result;
      }); restores.push(() => readHook.mock.restore());
    }
    return handle;
  }); syncBuiltinESMExports();
  try {
    const result = await f.inspector.inspectCheckpoint(f.inspectionTarget, f.authority);
    assert.equal(result.sha256, createHash("sha256").update(f.bytes).digest("hex"));
    assert.equal(authorized, 5); assert.equal(opened, 2); assert.deepEqual(headerLengths, [1, 1]);
    assert.deepEqual(payloadBytes, [f.bytes.length, f.bytes.length]); assert.equal(f.state.reads, 2);
    assert.ok(payloadCalls.every(count => count <= Math.ceil(f.bytes.length / 1024 ** 2) + 1));
    assert.equal(f.inspector.isInspectionSettled(), true); assert.deepEqual(await readdir(f.target), []);
  } finally {hook.mock.restore(); syncBuiltinESMExports(); for (const restore of restores) restore();}
  for (const handle of handles) assert.equal(handle.fd, -1);
});

test("inspection denies passive-target mismatches, active values and extra fields before registry IO", async t => {
  const f = await inspectionFixture(t); let traps = 0;
  const accessor = {...f.inspectionTarget}; Object.defineProperty(accessor, "fileName", {enumerable: true, get() {traps++; throw Error("private");}});
  const proxy = new Proxy(f.inspectionTarget, {ownKeys() {traps++; throw Error("private");}, get() {traps++; throw Error("private");}});
  const cases = [{...f.inspectionTarget, workspaceId: "foreign"}, {...f.inspectionTarget, modelRecordId: "foreign"},
    {...f.inspectionTarget, updatedAt: "2026-11-26T00:00:00.000Z"}, {...f.inspectionTarget, fileName: "other.safetensors"},
    {...f.inspectionTarget, fileName: "../private.safetensors"}, {...f.inspectionTarget, fileName: "pickle.ckpt"},
    {...f.inspectionTarget, localPath: f.source}, accessor, proxy];
  for (const target of cases) await assert.rejects(f.inspector.inspectCheckpoint(target, f.authority), /^Error: The image checkpoint inspection is unavailable\.$/);
  const badAuthority = {...f.authority}; Object.defineProperty(badAuthority, "authorizeRead", {enumerable: true, get() {traps++; throw Error("private");}});
  await assert.rejects(f.inspector.inspectCheckpoint(f.inspectionTarget, badAuthority), /inspection is unavailable/);
  assert.equal(traps, 0); assert.equal(f.state.reads, 0); assert.deepEqual(await readdir(f.target), []);
});

test("inspection requires current read permission and an unchanged exact Model revision and format", async t => {
  for (const change of ["policy", "workspace", "id", "timestamp", "format", "tag", "state"]) {
    const f = await inspectionFixture(t);
    if (change === "policy") f.state.current = false;
    if (change === "workspace") f.model.workspaceId = createWorkspaceId("workspace.foreign");
    if (change === "id") f.model.modelRecordId = "model.foreign";
    if (change === "timestamp") f.model.updatedAt = "2026-11-26T00:00:00.000Z";
    if (change === "format") f.model.serializationFormat = "pytorch-bin";
    if (change === "tag") f.model.taskTags = ["chat"];
    if (change === "state") f.model.lifecycleStatus = "invalid";
    await assert.rejects(f.inspector.inspectCheckpoint(f.inspectionTarget, f.authority), /^Error: The image checkpoint inspection is unavailable\.$/);
    if (change === "policy") assert.equal(f.state.reads, 0);
    assert.deepEqual(await readFile(f.sourceFile), f.bytes); assert.deepEqual(await readdir(f.target), []);
  }
});

test("inspection catches changed Model metadata, policy and callbacks across original waits", async t => {
  for (const change of ["timestamp", "path", "format", "policy", "method", "authority", "target"]) {
    const f = await inspectionFixture(t);
    f.state.onRead = count => {
      if (count !== 2) return;
      if (change === "timestamp") f.model.updatedAt = "2026-11-26T00:00:00.000Z";
      if (change === "path") f.model.localPath = f.target;
      if (change === "format") f.model.serializationFormat = "pytorch-bin";
      if (change === "policy") f.state.current = false;
      if (change === "method") f.models.readRecordedModel = async () => f.model;
      if (change === "authority") Object.assign(f.authority, {authorizeRead: async () => {}});
      if (change === "target") f.inspectionTarget.fileName = "other.safetensors";
    };
    await assert.rejects(f.inspector.inspectCheckpoint(f.inspectionTarget, f.authority), /inspection is unavailable/);
    assert.deepEqual(await readFile(f.sourceFile), f.bytes); assert.deepEqual(await readdir(f.target), []);
  }
});

test("inspection rejects source changes during the final original Model or permission wait", async t => {
  for (const wait of ["model", "permission"]) for (const change of ["bytes", "file", "directory"]) {
    const f = await inspectionFixture(t); let changed = false;
    const mutate = async () => {
      assert.equal(changed, false); changed = true;
      if (change === "bytes") {
        const bytes = Buffer.from(f.bytes); bytes[bytes.length - 1] ^= 1; await writeFile(f.sourceFile, bytes);
      } else if (change === "file") {
        await rename(f.sourceFile, path.join(f.source, "retained.safetensors")); await writeFile(f.sourceFile, f.bytes);
      } else {
        await rename(f.source, path.join(f.root, "retained-source")); await mkdir(f.source); await writeFile(f.sourceFile, f.bytes);
      }
    };
    const read = f.models.readRecordedModel.bind(f.models);
    f.models.readRecordedModel = async (workspace, id) => {
      const model = await read(workspace, id);
      if (wait === "model" && f.state.reads === 2) await mutate();
      return model;
    };
    Object.assign(f.authority, {authorizeRead: async () => {
      await f.fence.authorize();
      if (wait === "permission" && f.state.reads === 2) await mutate();
    }});
    f.inspector = createImageCheckpointInspectionAdapter(f.inspectionDependencies);
    await assert.rejects(f.inspector.inspectCheckpoint(f.inspectionTarget, f.authority), /^Error: The image checkpoint inspection is unavailable\.$/, wait + "/" + change);
    assert.equal(changed, true); assert.deepEqual(await readdir(f.target), []);
  }
});

test("inspection compares late bytes even when Windows timestamps remain equal", async t => {
  const f = await inspectionFixture(t), originalStat = fileOperations.lstat, originalOpen = fileOperations.open;
  const stamp = await originalStat(f.sourceFile, {bigint: true});
  const stableTimes = (info: typeof stamp) => Object.defineProperties(info, {
    mtimeNs: {value: stamp.mtimeNs}, ctimeNs: {value: stamp.ctimeNs}});
  const read = f.models.readRecordedModel.bind(f.models);
  f.models.readRecordedModel = async (workspace, id) => {
    const model = await read(workspace, id);
    if (f.state.reads === 2) {
      const changed = Buffer.from(f.bytes); changed[changed.length - 1] ^= 1; await writeFile(f.sourceFile, changed);
    }
    return model;
  };
  f.inspector = createImageCheckpointInspectionAdapter(f.inspectionDependencies);
  const stats: {mock: {restore(): void}}[] = [];
  const fileHook = mock.method(fileOperations, "lstat", async (...args: Parameters<typeof originalStat>) => {
    const info = await Reflect.apply(originalStat, fileOperations, args);
    return args[0] === f.sourceFile ? stableTimes(info as typeof stamp) : info;
  });
  const openHook = mock.method(fileOperations, "open", async (...args: Parameters<typeof originalOpen>) => {
    const handle = await originalOpen(...args);
    if (args[0] === f.sourceFile) {
      const stat = handle.stat.bind(handle);
      stats.push(mock.method(handle, "stat", async (...args: Parameters<typeof stat>) => stableTimes(await Reflect.apply(stat, undefined, args) as typeof stamp)));
    }
    return handle;
  }); syncBuiltinESMExports();
  try {
    await assert.rejects(f.inspector.inspectCheckpoint(f.inspectionTarget, f.authority), /^Error: The image checkpoint inspection is unavailable\.$/);
    assert.equal(f.state.reads, 2); assert.deepEqual(await readdir(f.target), []);
  } finally {fileHook.mock.restore(); openHook.mock.restore(); for (const hook of stats) hook.mock.restore(); syncBuiltinESMExports();}
});

test("inspection rejects aliased paths, malformed headers and over-bound source files", async t => {
  for (const change of ["hardlink", "directory-link", "header", "bound"]) {
    const f = await inspectionFixture(t);
    if (change === "hardlink") await link(f.sourceFile, path.join(f.source, "alias.safetensors"));
    if (change === "directory-link") {
      const alias = path.join(f.root, "alias"); await symlink(f.source, alias, process.platform === "win32" ? "junction" : "dir"); f.model.localPath = alias;
    }
    if (change === "header") await writeFile(f.sourceFile, Buffer.alloc(f.bytes.length, 7));
    if (change === "bound") {
      f.inspectionDependencies.maximumCheckpointBytes = f.bytes.length - 1;
      f.inspector = createImageCheckpointInspectionAdapter(f.inspectionDependencies);
    }
    await assert.rejects(f.inspector.inspectCheckpoint(f.inspectionTarget, f.authority), /inspection is unavailable/);
    assert.deepEqual(await readdir(f.target), []);
  }
});

test("a pending original inspection retains the sole slot until the original read settles", async t => {
  const f = await inspectionFixture(t); let release!: () => void, entered!: () => void;
  const observed = new Promise<void>(resolve => {entered = resolve;});
  f.state.readGate = new Promise<void>(resolve => {release = resolve;}); f.state.onRead = () => entered();
  const first = f.inspector.inspectCheckpoint(f.inspectionTarget, f.authority);
  try {
    await observed; await assert.rejects(f.inspector.inspectCheckpoint(f.inspectionTarget, f.authority), /inspection is unavailable/);
    assert.equal(f.state.reads, 1);
  } finally {release(); await first;}
  assert.deepEqual(await readdir(f.target), []);
});

test("inspection refuses Model accessors and proxies without evaluating their selected traps", async t => {
  const f = await inspectionFixture(t); let invoked = 0;
  Object.defineProperty(f.model, "taskTags", {enumerable: true, get() {invoked++; throw Error("private");}});
  await assert.rejects(f.inspector.inspectCheckpoint(f.inspectionTarget, f.authority), /inspection is unavailable/);
  assert.equal(invoked, 0); assert.deepEqual(await readdir(f.target), []);
  const other = await inspectionFixture(t);
  other.models.readRecordedModel = async () => new Proxy(other.model, {
    get(_target, key) {if (key === "then") return undefined; invoked++; throw Error("private");},
    ownKeys() {invoked++; throw Error("private");}});
  other.inspector = createImageCheckpointInspectionAdapter(other.inspectionDependencies);
  await assert.rejects(other.inspector.inspectCheckpoint(other.inspectionTarget, other.authority), /inspection is unavailable/);
  assert.equal(invoked, 0);
});

test("inspection refuses malformed permission callback replies before registry reads", async t => {
  for (const reply of ["authorize", "assert", "async-assert"]) {
    const f = await inspectionFixture(t);
    if (reply === "authorize") Object.assign(f.authority, {authorizeRead: async () => true});
    if (reply === "assert") Object.assign(f.authority, {assertCurrent: () => true});
    if (reply === "async-assert") Object.assign(f.authority, {assertCurrent: async () => {throw Error("private");}});
    await assert.rejects(f.inspector.inspectCheckpoint(f.inspectionTarget, f.authority), /inspection is unavailable/);
    assert.equal(f.state.reads, 0);
  }
});

test("file mutation during the original header read cannot yield inspected metadata", async t => {
  const f = await inspectionFixture(t), originalOpen = fileOperations.open;
  let restoreRead: (() => void) | undefined;
  const hook = mock.method(fileOperations, "open", async (...args: Parameters<typeof originalOpen>) => {
    const handle = await originalOpen(...args);
    if (args[0] === f.sourceFile && args[1] === "r") {
      const read = handle.read.bind(handle); let changed = false;
      const mutation = mock.method(handle, "read", async (...parameters: Parameters<typeof handle.read>) => {
        if (!changed) {changed = true; await writeFile(f.sourceFile, Buffer.alloc(f.bytes.length + 1, 7));}
        return Reflect.apply(read, undefined, parameters);
      }); restoreRead = () => mutation.mock.restore();
    }
    return handle;
  }); syncBuiltinESMExports();
  try {
    await assert.rejects(f.inspector.inspectCheckpoint(f.inspectionTarget, f.authority), /^Error: The image checkpoint inspection is unavailable\.$/);
    assert.deepEqual(await readdir(f.target), []);
  } finally {hook.mock.restore(); syncBuiltinESMExports(); restoreRead?.();}
});

test("inspection retains an unconfirmed original close and never starts a new read", async t => {
  for (const readAt of [1, 2]) for (const closure of ["throw", "nonvoid", "unclosed"]) {
    const f = await inspectionFixture(t), originalOpen = fileOperations.open;
    let opened = 0;
    let closeOriginal: (() => Promise<void>) | undefined, restoreClose: (() => void) | undefined;
    const hook = mock.method(fileOperations, "open", async (...args: Parameters<typeof originalOpen>) => {
      const handle = await originalOpen(...args);
      if (args[0] === f.sourceFile && args[1] === "r" && ++opened === readAt) {
        closeOriginal = handle.close.bind(handle);
        const failure = mock.method(handle, "close", async () => {
          if (closure === "throw") throw Error("private close failure");
          if (closure === "nonvoid") return "not closed" as never;
        }); restoreClose = () => failure.mock.restore();
      }
      return handle;
    }); syncBuiltinESMExports();
    try {
      await assert.rejects(f.inspector.inspectCheckpoint(f.inspectionTarget, f.authority), /^Error: The image checkpoint inspection is unavailable\.$/);
      const reads = f.state.reads;
      await assert.rejects(f.inspector.inspectCheckpoint(f.inspectionTarget, f.authority), /inspection is unavailable/);
      assert.equal(f.state.reads, reads); assert.deepEqual(await readdir(f.target), []); assert.ok(closeOriginal);
    } finally {hook.mock.restore(); syncBuiltinESMExports(); restoreClose?.(); if (closeOriginal) await closeOriginal();}
  }
});

test("exact registered checkpoint copies verified bytes and reuses only the same content-addressed entry", async t => {
  const f = await fixture(t), result = await f.resolve(f.request, f.fence);
  assert.equal(result.checkpoint, path.basename(f.targetFile));
  assert.deepEqual(await readFile(f.targetFile), f.bytes); assert.deepEqual(await readFile(f.sourceFile), f.bytes);
  const first = await lstat(f.targetFile, {bigint: true});
  assert.deepEqual(await f.resolve(f.request, f.fence), result);
  assert.equal((await lstat(f.targetFile, {bigint: true})).ino, first.ino);
  assert.deepEqual(await readdir(f.target), [result.checkpoint]); assert.ok(f.state.reads >= 3);
});

test("legacy recorded creation timestamp matches the original metadata owner's updatedAt fallback", async t => {
  const f = await fixture(t); delete f.model.updatedAt;
  const value = await f.resolve(f.request, f.fence); assert.equal(value.checkpoint, path.basename(f.targetFile));
});

test("exact selectors refuse foreign models, workspace, task and extra runtime fields before reading models", async t => {
  const f = await fixture(t);
  for (const request of [{...f.request, selectedModel: "foreign"}, {...f.request, workspaceId: "workspace.foreign"},
    {...f.request, taskTag: "chat"}, {...f.request, runtimeDeviceMode: "auto"}, {...f.request, checkpoint: "foreign"}])
    await assert.rejects(f.resolve(request, f.fence), /^Error: The approved image checkpoint is unavailable\.$/);
  assert.equal(f.state.reads, 0); assert.deepEqual(await readdir(f.target), []);
});

test("immutable predeclared reference cannot be replaced through later caller mutation", async t => {
  const f = await fixture(t); f.reference.sha256 = "a".repeat(64); f.reference.fileName = "foreign.safetensors";
  assert.equal((await f.resolve(f.request, f.fence)).checkpoint, path.basename(f.targetFile));
});

test("wrong digest, source size and corrupt existing target cannot publish or overwrite bytes", async t => {
  for (const change of ["hash", "size", "target"]) {
    const f = await fixture(t);
    if (change === "hash") await writeFile(f.sourceFile, Buffer.alloc(f.bytes.length, 8));
    if (change === "size") await writeFile(f.sourceFile, Buffer.alloc(f.bytes.length + 1, 9));
    if (change === "target") await writeFile(f.targetFile, Buffer.alloc(f.bytes.length, 8));
    await assert.rejects(f.resolve(f.request, f.fence), /approved image checkpoint is unavailable/);
    if (change === "target") assert.deepEqual(await readFile(f.targetFile), Buffer.alloc(f.bytes.length, 8));
    assert.deepEqual(await readdir(f.target), change === "target" ? [path.basename(f.targetFile)] : []);
  }
});

test("record timestamp, path or format substitution before publication retires only owned staging", async t => {
  for (const changed of ["timestamp", "path", "format"]) {
    const f = await fixture(t); f.state.onRead = count => {
      if (count !== 2) return;
      if (changed === "timestamp") f.model.updatedAt = "2026-11-26T00:00:00.000Z";
      if (changed === "path") f.model.localPath = f.target;
      if (changed === "format") f.model.serializationFormat = "pytorch-bin";
    };
    await assert.rejects(f.resolve(f.request, f.fence), /approved image checkpoint is unavailable/);
    assert.deepEqual(await readdir(f.target), []); assert.deepEqual(await readFile(f.sourceFile), f.bytes);
  }
});

test("hardlinked source files and redirected source directories are refused", async t => {
  const f = await fixture(t); await link(f.sourceFile, path.join(f.source, "alias.safetensors"));
  await assert.rejects(f.resolve(f.request, f.fence), /approved image checkpoint is unavailable/);
  const other = await fixture(t), alias = path.join(other.root, "redirected");
  await symlink(other.source, alias, process.platform === "win32" ? "junction" : "dir"); other.model.localPath = alias;
  await assert.rejects(other.resolve(other.request, other.fence), /approved image checkpoint is unavailable/);
  assert.deepEqual(await readdir(other.target), []);
});

test("finite byte and available-disk limits deny without staging or model loading", async t => {
  const f = await fixture(t);
  assert.throws(() => createApprovedImageCheckpointResolverAdapter({...f.dependencies, maximumCheckpointBytes: f.bytes.length - 1}), /approved image checkpoint is unavailable/);
  const noSpace = createApprovedImageCheckpointResolverAdapter({...f.dependencies, minimumFreeDiskBytes: Number.MAX_SAFE_INTEGER});
  await assert.rejects(noSpace(f.request, f.fence), /approved image checkpoint is unavailable/);
  assert.deepEqual(await readdir(f.target), []);
});

test("withdrawal before dispatch and during actual staged copy keeps private errors closed and cleans new bytes", async t => {
  const denied = await fixture(t); denied.state.current = false;
  await assert.rejects(denied.resolve(denied.request, denied.fence), /^Error: The approved image checkpoint is unavailable\.$/);
  assert.equal(denied.state.reads, 0);
  const f = await fixture(t); let observedCopy = false;
  f.state.onAssert = () => {
    const staging = readdirSync(f.target).find(name => name.startsWith(".aisb-stage-"));
    if (staging && statSync(path.join(f.target, staging)).size > 0) {observedCopy = true; f.state.current = false;}
  };
  await assert.rejects(f.resolve(f.request, f.fence), /^Error: The approved image checkpoint is unavailable\.$/);
  assert.equal(observedCopy, true); assert.deepEqual(await readdir(f.target), []);
  assert.deepEqual(await readFile(f.sourceFile), f.bytes);
});

test("unselected private Model fields are never evaluated and missing point reader cannot fall back", async t => {
  const f = await fixture(t); let invoked = 0;
  Object.defineProperty(f.model, "metadata", {get() {invoked++; throw Error("private metadata");}});
  await f.resolve(f.request, f.fence); assert.equal(invoked, 0);
  const unavailable = createApprovedImageCheckpointResolverAdapter({...f.dependencies, models: {}});
  await assert.rejects(unavailable(f.request, f.fence), /approved image checkpoint is unavailable/);
});

test("unconfirmed original read or write closure retains staging and fences this resolver against another attempt", async t => {
  for (const role of ["verification", "reader", "writer"]) {
  const f = await fixture(t), originalOpen = fileOperations.open;
  let sourceReads = 0;
  let closeOriginal: (() => Promise<void>) | undefined, restoreClose: (() => void) | undefined;
  const hook = mock.method(fileOperations, "open", async (...args: Parameters<typeof originalOpen>) => {
    const handle = await originalOpen(...args);
    if (args[0] === f.sourceFile && args[1] === "r") sourceReads++;
    if (typeof args[0] === "string" && (role === "reader" ? args[0] === f.sourceFile && args[1] === "r" && sourceReads === 2 :
        path.basename(args[0]).startsWith(".aisb-stage-") && args[1] === (role === "writer" ? "wx" : "r"))) {
      assert.equal(closeOriginal, undefined); closeOriginal = handle.close.bind(handle);
      const failure = mock.method(handle, "close", async () => {throw Error("synthetic private close failure");});
      restoreClose = () => failure.mock.restore();
    }
    return handle;
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(f.resolve(f.request, f.fence), /^Error: The approved image checkpoint is unavailable\.$/);
    const retained = await readdir(f.target); assert.equal(retained.length, 1); assert.ok(retained[0].startsWith(".aisb-stage-"));
    assert.deepEqual(await readFile(path.join(f.target, retained[0])), f.bytes);
    const reads = f.state.reads;
    await assert.rejects(f.resolve(f.request, f.fence), /approved image checkpoint is unavailable/);
    assert.equal(f.state.reads, reads); assert.deepEqual(await readdir(f.target), retained);
    assert.ok(closeOriginal, "The original verification handle must be retained by this controlled test.");
  } finally {
    hook.mock.restore(); syncBuiltinESMExports(); restoreClose?.();
    // Only this test's original handle is closed. Product code never assumes it.
    if (closeOriginal) await closeOriginal();
  }
  }
});

test("active Model records and selected accessors are refused without executing traps", async t => {
  const f = await fixture(t); let invoked = 0;
  // Promise resolution in the trusted async provider probes `then` before the
  // adapter receives the value. Keep that probe inert; all data traps must stay unused.
  const traps = {get(_target: object, key: string | symbol) {if (key === "then") return undefined; invoked++; throw Error("private Model");},
    ownKeys() {invoked++; throw Error("private Model");}};
  const proxy = new Proxy<ModelInventoryRecord>(f.model, traps);
  const hostile = createApprovedImageCheckpointResolverAdapter({...f.dependencies, models: {async readRecordedModel() {return proxy;}}});
  await assert.rejects(hostile(f.request, f.fence), /approved image checkpoint is unavailable/);
  f.model.taskTags = new Proxy<NonNullable<ModelInventoryRecord["taskTags"]>>(["text-to-image"], traps);
  await assert.rejects(f.resolve(f.request, f.fence), /approved image checkpoint is unavailable/);
  Object.defineProperty(f.model, "taskTags", {enumerable: true, get() {invoked++; throw Error("private Model");}});
  await assert.rejects(f.resolve(f.request, f.fence), /approved image checkpoint is unavailable/);
  assert.equal(invoked, 0); assert.deepEqual(await readdir(f.target), []);
});

test("a pending original point read retains the only resolver slot until it settles", async t => {
  const f = await fixture(t); let release!: () => void, entered!: () => void;
  const observed = new Promise<void>(resolve => {entered = resolve;});
  f.state.readGate = new Promise<void>(resolve => {release = resolve;}); f.state.onRead = () => entered();
  const first = f.resolve(f.request, f.fence);
  try {
    await observed;
    await assert.rejects(f.resolve(f.request, f.fence), /approved image checkpoint is unavailable/);
    assert.equal(f.state.reads, 1);
  } finally {release(); await first;}
  assert.deepEqual(await readFile(f.targetFile), f.bytes);
});

test("original source witness covers actual source/cache/staging closure and performs no IO or policy", async t => {
  const f = await fixture(t), source = createOriginalApprovedImageCheckpointSource(f.dependencies);
  assert.ok(Object.isFrozen(source)); assert.equal(source.isResolutionSettled(), false);
  assert.deepEqual(await source.resolveCheckpoint(f.request, f.fence), {checkpoint: path.basename(f.targetFile)});
  assert.equal(source.isResolutionSettled(), true);
  assert.deepEqual(await readdir(f.target), [path.basename(f.targetFile)]);
  const reads = f.state.reads; f.state.current = false;
  const hooks = ["open", "lstat", "unlink", "realpath"].map(name => mock.method(fileOperations, name as "open", () => {throw Error("Witness performed IO");}));
  syncBuiltinESMExports();
  try {assert.equal(source.isResolutionSettled(), true); assert.equal(f.state.reads, reads);}
  finally {for (const hook of hooks) hook.mock.restore(); syncBuiltinESMExports();}
  // Another original source may verify the retained cache, but not reuse this
  // one-use resolver to perform a second generation's preparation.
  const cached = createOriginalApprovedImageCheckpointSource(f.dependencies); f.state.current = true;
  assert.deepEqual(await cached.resolveCheckpoint(f.request, f.fence), {checkpoint: path.basename(f.targetFile)});
  assert.equal(cached.isResolutionSettled(), true);
  await assert.rejects(source.resolveCheckpoint(f.request, f.fence)); assert.equal(source.isResolutionSettled(), false);
});

test("pending original source and attempted resolver reentry stay unconfirmed", async t => {
  const f = await fixture(t); let release!: () => void, entered!: () => void;
  const observed = new Promise<void>(resolve => {entered = resolve;});
  f.state.readGate = new Promise<void>(resolve => {release = resolve;}); f.state.onRead = () => entered();
  const source = createOriginalApprovedImageCheckpointSource(f.dependencies), run = source.resolveCheckpoint(f.request, f.fence);
  try {
    await observed; assert.equal(source.isResolutionSettled(), false);
    await assert.rejects(source.resolveCheckpoint(f.request, f.fence));
  } finally {release(); await assert.rejects(run);}
  assert.equal(source.isResolutionSettled(), false);
});

test("original source confirms safely closed permission refusal but not a changed Model callback", async t => {
  for (const mode of ["permission", "method"] as const) {
    const f = await fixture(t), source = createOriginalApprovedImageCheckpointSource(f.dependencies);
    f.state.onRead = () => {
      if (mode === "permission") f.state.current = false;
      else f.models.readRecordedModel = async () => f.model;
    };
    await assert.rejects(source.resolveCheckpoint(f.request, f.fence));
    assert.equal(source.isResolutionSettled(), mode === "permission", mode);
    assert.deepEqual(await readdir(f.target), []);
  }
});

test("a synchronous Model handoff failure cannot borrow closure from a pending original read", async t => {
  const f = await fixture(t); let release!: () => void;
  const pending = new Promise<void>(resolve => {release = resolve;}); let launched = false, closed = false;
  const source = createOriginalApprovedImageCheckpointSource({...f.dependencies, models: {
    readRecordedModel() {
      launched = true; void pending.then(() => {closed = true;});
      throw Error("Synthetic failure after entering original IO");
    }}});
  try {
    await assert.rejects(source.resolveCheckpoint(f.request, f.fence));
    assert.equal(launched, true); assert.equal(closed, false);
    assert.equal(source.isResolutionSettled(), false);
  } finally {release(); await pending;}
  assert.equal(closed, true); assert.equal(source.isResolutionSettled(), false);
});

test("original reader/writer close needs a genuine void completion and an actually closed descriptor", async t => {
  for (const role of ["digest", "reader", "writer"] as const) for (const outcome of ["nonvoid", "open", "throw", "hooked"] as const) {
    const f = await fixture(t), source = createOriginalApprovedImageCheckpointSource(f.dependencies);
    const originalOpen = fileOperations.open; let sourceReads = 0, hooks = 0;
    let retained: Awaited<ReturnType<typeof originalOpen>> | undefined, close: (() => Promise<void>) | undefined;
    let restoreClose: (() => void) | undefined;
    const hook = mock.method(fileOperations, "open", async (...args: Parameters<typeof originalOpen>) => {
      const handle = await originalOpen(...args);
      if (args[0] === f.sourceFile && args[1] === "r") sourceReads++;
      if (!retained && (role === "writer" ? args[1] === "wx" : args[0] === f.sourceFile && sourceReads === (role === "digest" ? 1 : 2))) {
        retained = handle; close = handle.close.bind(handle);
        const closeHook = mock.method(handle, "close", (() => {
          if (outcome === "throw") return Promise.reject(Error("Synthetic close failure"));
          if (outcome === "open") return Promise.resolve();
          const pending = close!().then(() => outcome === "nonvoid" ? 1 : undefined);
          if (outcome === "hooked") Object.defineProperty(pending, "then", {get() {hooks++; return Promise.prototype.then;}});
          return pending;
        }) as never);
        restoreClose = () => closeHook.mock.restore();
      }
      return handle;
    }); syncBuiltinESMExports();
    try {
      await assert.rejects(source.resolveCheckpoint(f.request, f.fence), /approved image checkpoint is unavailable/);
      assert.equal(source.isResolutionSettled(), false, role + "/" + outcome); assert.equal(hooks, 0);
      await assert.rejects(source.resolveCheckpoint(f.request, f.fence));
    } finally {
      hook.mock.restore(); restoreClose?.(); syncBuiltinESMExports();
      await new Promise<void>(resolve => setImmediate(resolve));
      if (retained && retained.fd !== -1) await close!();
    }
  }
});

test("original source cannot retire held, failed or nonvoid owned staging removal", async t => {
  for (const outcome of ["held", "throw", "nonvoid"] as const) {
    const f = await fixture(t), source = createOriginalApprovedImageCheckpointSource(f.dependencies);
    const originalUnlink = fileOperations.unlink;
    let entered!: () => void, release!: () => void;
    const observed = new Promise<void>(resolve => {entered = resolve;}), gate = new Promise<void>(resolve => {release = resolve;});
    const hook = mock.method(fileOperations, "unlink", (async (file: Parameters<typeof originalUnlink>[0]) => {
      entered(); if (outcome === "held") await gate;
      if (outcome === "throw") throw Error("Synthetic removal failure");
      await originalUnlink(file); return outcome === "nonvoid" ? 1 : undefined;
    }) as never); syncBuiltinESMExports();
    const run = source.resolveCheckpoint(f.request, f.fence);
    try {
      if (outcome === "held") {await observed; assert.equal(source.isResolutionSettled(), false); release(); await run;}
      else await assert.rejects(run);
      assert.equal(source.isResolutionSettled(), outcome === "held", outcome);
    } finally {release(); hook.mock.restore(); syncBuiltinESMExports();}
  }
});
