import fileOperations, { lstat, mkdtemp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { after, describe, expect, it } from "../../../../testing/node-test";
import { checkpointFileDigest, createLocalModelCheckpointResolverAdapter, observeOriginalCheckpointIO } from "../createLocalModelCheckpointResolverAdapter";

type PayloadRead = {buffer: Buffer; length: number; original: (length?: number) => Promise<{bytesRead: number; buffer: Buffer}>};
async function withPayloadReads(file: string, intercept: (read: PayloadRead) => Promise<{bytesRead: number; buffer: Buffer}>, run: () => Promise<void>) {
  const originalOpen = fileOperations.open, handles: Awaited<ReturnType<typeof originalOpen>>[] = [], restores: (() => void)[] = [];
  const hook = mock.method(fileOperations, "open", async (...args: Parameters<typeof originalOpen>) => {
    const handle = await originalOpen(...args);
    if (args[0] === file && args[1] === "r") {
      handles.push(handle); const read = handle.read.bind(handle);
      const readHook = mock.method(handle, "read", (...parameters: Parameters<typeof handle.read>) => {
        const [buffer, offset, length, position] = parameters as unknown as [Buffer, number, number, number | null];
        if (Buffer.isBuffer(buffer) && position === null) return intercept({buffer, length, original: (count = length) => read(buffer, offset, count, position)});
        return Reflect.apply(read, undefined, parameters);
      }); restores.push(() => readHook.mock.restore());
    }
    return handle;
  }); syncBuiltinESMExports();
  try {await run();}
  finally {hook.mock.restore(); syncBuiltinESMExports(); for (const restore of restores) restore(); for (const handle of handles) assert.equal(handle.fd, -1);}
}

test("payload streaming hashes boundary sizes with few bounded reads and a separate EOF probe", async () => {
  const root = await tempDir("checkpoint-stream-boundary-"), file = join(root, "weights.ckpt"), chunk = 1024 * 1024;
  for (const size of [0, 1, chunk - 1, chunk, chunk + 1, chunk * 2 + 7]) {
    const bytes = Buffer.alloc(size, 29); await writeFile(file, bytes);
    for (const maximum of [size, Number.MAX_SAFE_INTEGER]) {
      let consumed = 0, calls = 0, eofReads = 0;
      await withPayloadReads(file, async read => {
        calls++; assert.ok(read.length > 0 && read.length <= chunk);
        assert.ok(read.length <= maximum - consumed || maximum === consumed && read.length === 1);
        const result = await read.original(); consumed += result.bytesRead;
        if (!result.bytesRead) {eofReads++; assert.equal(read.length, 1);}
        return result;
      }, async () => {
        assert.deepEqual(await checkpointFileDigest(file, maximum, () => {}, false, true), {
          sha256: createHash("sha256").update(bytes).digest("hex"), byteLength: size});
      });
      assert.ok(calls <= Math.ceil(size / chunk) + 1); assert.equal(consumed, size); assert.equal(eofReads, 1);
    }
  }
});

test("short original payload reads preserve exact hashes without treating a short read as EOF", async () => {
  const root = await tempDir("checkpoint-stream-short-"), file = join(root, "weights.ckpt"), bytes = Buffer.alloc(193, 31);
  await writeFile(file, bytes); let calls = 0;
  await withPayloadReads(file, async read => {calls++; return read.original(Math.min(read.length, 17));}, async () => {
    assert.deepEqual(await checkpointFileDigest(file, bytes.length, () => {}, false, true), {
      sha256: createHash("sha256").update(bytes).digest("hex"), byteLength: bytes.length});
  }); assert.ok(calls > 2);
});

test("an extra byte is observed only by the EOF probe and refuses a growing checkpoint", async () => {
  const root = await tempDir("checkpoint-stream-growth-"), file = join(root, "weights.ckpt"), bytes = Buffer.alloc(1024 * 1024 + 7, 37);
  await writeFile(file, bytes); let consumed = 0, calls = 0, probeBytes = 0;
  await withPayloadReads(file, async read => {
    if (++calls === 1) await writeFile(file, Buffer.concat([bytes, Buffer.from([41])]));
    const remaining = bytes.length - consumed;
    assert.ok(read.length <= remaining || remaining === 0 && read.length === 1);
    const result = await read.original(); if (remaining === 0) probeBytes += result.bytesRead; consumed += result.bytesRead; return result;
  }, async () => {await assert.rejects(checkpointFileDigest(file, bytes.length, () => {}, false, true), /exceed their bound/);});
  assert.equal(probeBytes, 1); assert.equal(calls, 3); assert.deepEqual(await readFile(file), Buffer.concat([bytes, Buffer.from([41])]));
});

test("premature EOF or an original read failure cannot publish a digest and still closes the descriptor", async () => {
  const root = await tempDir("checkpoint-stream-failure-"), file = join(root, "weights.ckpt"), bytes = Buffer.alloc(127, 43);
  await writeFile(file, bytes);
  for (const mode of ["eof", "failure"] as const) {
    let calls = 0;
    await withPayloadReads(file, async read => {
      if (++calls === 1) return read.original(17);
      if (mode === "failure") throw Error("original read failed");
      return {bytesRead: 0, buffer: read.buffer};
    }, async () => {await assert.rejects(checkpointFileDigest(file, bytes.length, () => {}, false, true), mode === "eof" ? /bytes changed/ : /original read failed/);});
    assert.equal(calls, 2); assert.deepEqual(await readFile(file), bytes);
  }
});

test("withdrawal during a held payload read is checked before hashing its returned bytes", async () => {
  const root = await tempDir("checkpoint-stream-withdrawal-"), file = join(root, "weights.ckpt"), bytes = Buffer.alloc(257, 47);
  await writeFile(file, bytes); let current = true, payloadReads = 0, hashesAfterWithdrawal = 0, restoreSlice: (() => void) | undefined;
  let release!: () => void, reached!: () => void;
  const held = new Promise<void>(resolve => {release = resolve;}), started = new Promise<void>(resolve => {reached = resolve;});
  try {
    await withPayloadReads(file, async read => {
      payloadReads++; const result = await read.original();
      const subarray = read.buffer.subarray.bind(read.buffer);
      const hook = mock.method(read.buffer, "subarray", (...args: Parameters<typeof subarray>) => {
        if (!current) hashesAfterWithdrawal++; return subarray(...args);
      }); restoreSlice = () => hook.mock.restore(); reached(); await held; return result;
    }, async () => {
      const pending = checkpointFileDigest(file, bytes.length, () => {if (!current) throw Error("withdrawn");}, false, true);
      const rejection = assert.rejects(pending, /withdrawn/); await started; current = false; release(); await rejection;
    });
  } finally {release(); restoreSlice?.();}
  assert.equal(payloadReads, 1); assert.equal(hashesAfterWithdrawal, 0); assert.deepEqual(await readFile(file), bytes);
});

const ownedDirectories: {path: string; boundary: string; ino: bigint; dev: bigint}[] = [];
async function tempDir(prefix: string) {
  const boundary = await realpath(tmpdir());
  const path = await mkdtemp(join(boundary, prefix));
  const original = await lstat(path, {bigint: true});
  ownedDirectories.push({path, boundary, ino: original.ino, dev: original.dev});
  return path;
}
after(async () => {
  for (const owned of ownedDirectories.reverse()) {
    const current = await lstat(owned.path, {bigint: true});
    if (dirname(owned.path) !== owned.boundary || await realpath(owned.path) !== owned.path ||
        !current.isDirectory() || current.isSymbolicLink() || owned.ino === 0n ||
        current.ino !== owned.ino || current.dev !== owned.dev)
      throw new Error("The checkpoint resolver test no longer owns its fixture root.");
    await rm(owned.path, {recursive: true});
  }
});

function registryWith(record: Record<string, unknown>) {
  return { listModels: async () => ({ models: [record] }) } as never;
}

test("qualified original digest checks actual descriptor closure while generic digest compatibility stays intact", async () => {
  const directory = await tempDir("original-checkpoint-close-"), file = join(directory, "small.safetensors");
  await writeFile(file, Buffer.alloc(32, 7));
  for (const originalClosure of [false, true]) {
    const originalOpen = fileOperations.open;
    let close!: () => Promise<void>, restoreClose!: () => void;
    const hook = mock.method(fileOperations, "open", async (...args: Parameters<typeof originalOpen>) => {
      const handle = await originalOpen(...args); close = handle.close.bind(handle);
      const closeHook = mock.method(handle, "close", async () => {}); restoreClose = () => closeHook.mock.restore();
      return handle;
    }); syncBuiltinESMExports();
    try {
      if (originalClosure) await assert.rejects(checkpointFileDigest(file, 32, () => {}, false, true), /closure is unconfirmed/);
      else assert.equal((await checkpointFileDigest(file, 32)).byteLength, 32);
    } finally {hook.mock.restore(); restoreClose(); syncBuiltinESMExports(); await close();}
  }
});

test("original IO boxes an already fulfilled active value before validation and never invokes its hooks", async () => {
  for (const mode of ["getter", "thenable", "proxy", "inherited"] as const) {
    let hooks = 0, unconfirmed = 0;
    const raw = {}, pending = Promise.resolve(raw);
    if (mode === "getter" || mode === "thenable") Object.defineProperty(raw, "then", {get() {
      hooks++; return mode === "getter" ? undefined : () => {hooks++;};
    }});
    if (mode === "proxy") Object.setPrototypeOf(raw, new Proxy({}, {get() {hooks++;}, getOwnPropertyDescriptor() {hooks++; return undefined;}}));
    if (mode === "inherited") Object.setPrototypeOf(raw, Object.defineProperty({}, "then", {get() {hooks++;}}));
    await assert.rejects(observeOriginalCheckpointIO(pending, () => {unconfirmed++;}), /closure is unconfirmed/);
    assert.equal(hooks, 0, mode); assert.equal(unconfirmed, 1, mode);
  }
});

describe("read-only safetensors inspection", () => {
  const packed = (header: unknown, payload = Buffer.alloc(4, 7)) => {
    const json = Buffer.from(JSON.stringify(header)), prefix = Buffer.alloc(8);
    prefix.writeBigUInt64LE(BigInt(json.length)); return Buffer.concat([prefix, json, payload]);
  };
  const tensor = {dtype: "F32", shape: [1], data_offsets: [0, 4]};

  it("hashes the complete original file after bounded header inspection", async () => {
    const root = await tempDir("checkpoint-header-valid-"), file = join(root, "image.safetensors");
    const bytes = packed({weight: tensor, __metadata__: {format: "pt"}});
    await writeFile(file, bytes);
    expect(await checkpointFileDigest(file, bytes.length, () => {}, true)).toEqual({
      sha256: createHash("sha256").update(bytes).digest("hex"), byteLength: bytes.length});
    expect(await readFile(file)).toEqual(bytes);
  });

  it("refuses malformed or over-bound header structures without changing their bytes", async () => {
    const root = await tempDir("checkpoint-header-denial-"), file = join(root, "image.safetensors");
    const over = Buffer.alloc(12); over.writeBigUInt64LE(16n * 1024n ** 2n + 1n);
    const utf8 = Buffer.concat([Buffer.from([2, 0, 0, 0, 0, 0, 0, 0]), Buffer.from([255, 255])]);
    const cases = [Buffer.alloc(8), over, utf8, packed(null), packed([]), packed({}), packed({__metadata__: {format: "pt"}}),
      packed({weight: {...tensor, dtype: "bad"}}), packed({weight: {...tensor, shape: [-1]}}),
      packed({weight: {...tensor, shape: Array(17).fill(1)}}), packed({weight: {...tensor, data_offsets: [0, 5]}}),
      packed({weight: {...tensor, data_offsets: [4, 0]}}), packed({weight: {...tensor, extra: true}}),
      packed({weight: tensor, __metadata__: {format: 1}})];
    for (const bytes of cases) {
      await writeFile(file, bytes);
      await expect(checkpointFileDigest(file, bytes.length, () => {}, true)).rejects.toThrow("Checkpoint header is unavailable");
      expect(await readFile(file)).toEqual(bytes);
    }
  });

  it("rechecks cancellation while reading and honors the declared byte bound", async () => {
    const root = await tempDir("checkpoint-header-current-"), file = join(root, "image.safetensors"), bytes = packed({weight: tensor});
    await writeFile(file, bytes); let checks = 0;
    await expect(checkpointFileDigest(file, bytes.length, () => {if (++checks === 3) throw Error("withdrawn");}, true)).rejects.toThrow("withdrawn");
    await expect(checkpointFileDigest(file, bytes.length - 1, () => {}, true)).rejects.toThrow("Checkpoint bytes are unavailable");
    expect(await readFile(file)).toEqual(bytes);
  });

  it("rejects a renamed non-safetensors payload without changing ordinary hashing", async () => {
    const root = await tempDir("checkpoint-header-");
    const file = join(root, "image.safetensors"), bytes = Buffer.from("not a safetensors checkpoint");
    await writeFile(file, bytes);
    expect((await checkpointFileDigest(file, bytes.length)).byteLength).toBe(bytes.length);
    await expect(checkpointFileDigest(file, bytes.length, () => {}, true)).rejects.toThrow("Checkpoint header is unavailable");
    expect(await readFile(file)).toEqual(bytes);
  });
});

describe("createLocalModelCheckpointResolverAdapter", () => {
  it("resolves by modelId and syncs safetensors into ComfyUI checkpoint directory", async () => {
    const modelDir = await tempDir("model-safe-");
    const comfyDir = await tempDir("comfy-safe-");
    await writeFile(join(modelDir, "model.safetensors"), "x");
    const adapter = createLocalModelCheckpointResolverAdapter({ modelRegistry: registryWith({ modelRecordId: "m1", displayName: "sdxl", modelId: "org/sdxl", localPath: modelDir, provider: "huggingface", source: "huggingface" }), comfyUiCheckpointDirectory: comfyDir });
    expect(await adapter.resolveCheckpoint({ selectedModel: "org/sdxl" })).toEqual({ checkpoint: "model.safetensors" });
    expect(await readFile(join(comfyDir, "model.safetensors"), "utf8")).toBe("x");
  });

  it("resolves single ckpt", async () => {
    const modelDir = await tempDir("model-ckpt-");
    await writeFile(join(modelDir, "model.ckpt"), "x");
    const adapter = createLocalModelCheckpointResolverAdapter({ modelRegistry: registryWith({ modelRecordId: "m1", displayName: "sdxl", modelId: "org/sdxl", localPath: modelDir, provider: "huggingface", source: "huggingface" }) });
    expect(await adapter.resolveCheckpoint({ selectedModel: "org/sdxl" })).toEqual({ checkpoint: "model.ckpt" });
  });

  it("prefers safetensors over ckpt and uses lexical tie-breaker", async () => {
    const modelDir = await tempDir("model-both-");
    await writeFile(join(modelDir, "z.ckpt"), "x");
    await writeFile(join(modelDir, "b.safetensors"), "x");
    await writeFile(join(modelDir, "a.safetensors"), "x");
    const adapter = createLocalModelCheckpointResolverAdapter({ modelRegistry: registryWith({ modelRecordId: "m1", displayName: "sdxl", modelId: "org/sdxl", localPath: modelDir, provider: "huggingface", source: "huggingface" }) });
    expect(await adapter.resolveCheckpoint({ selectedModel: "org/sdxl" })).toEqual({ checkpoint: "a.safetensors" });
  });

  it("matches inventory record by modelRecordId", async () => {
    const modelDir = await tempDir("model-id-");
    await writeFile(join(modelDir, "model.safetensors"), "x");
    const adapter = createLocalModelCheckpointResolverAdapter({ modelRegistry: registryWith({ modelRecordId: "rec-123", displayName: "sdxl", modelId: "org/sdxl", localPath: modelDir, provider: "huggingface", source: "huggingface" }) });
    expect(await adapter.resolveCheckpoint({ selectedModel: "rec-123" })).toEqual({ checkpoint: "model.safetensors" });
  });

  it("returns checkpoint filename directly when already valid", async () => {
    const adapter = createLocalModelCheckpointResolverAdapter({ modelRegistry: registryWith({}) });
    expect(await adapter.resolveCheckpoint({ selectedModel: "foo.safetensors" })).toEqual({ checkpoint: "foo.safetensors" });
  });

  it("fails for no matching record", async () => {
    const adapter = createLocalModelCheckpointResolverAdapter({ modelRegistry: { listModels: async () => ({ models: [] }) } as never });
    await expect(adapter.resolveCheckpoint({ selectedModel: "missing/model" })).rejects.toThrow("No matching downloaded model record");
  });

  it("fails when record has no localPath", async () => {
    const adapter = createLocalModelCheckpointResolverAdapter({ modelRegistry: registryWith({ modelRecordId: "m1", displayName: "sdxl", modelId: "org/sdxl", provider: "huggingface", source: "huggingface" }) });
    await expect(adapter.resolveCheckpoint({ selectedModel: "org/sdxl" })).rejects.toThrow("No local model folder is recorded");
  });

  it("fails when local folder missing", async () => {
    const adapter = createLocalModelCheckpointResolverAdapter({ modelRegistry: registryWith({ modelRecordId: "m1", displayName: "sdxl", modelId: "org/sdxl", localPath: "/no/such/path", provider: "huggingface", source: "huggingface" }) });
    await expect(adapter.resolveCheckpoint({ selectedModel: "org/sdxl" })).rejects.toThrow("Local folder checked");
  });

  it("scans only direct model folder files (storage convention)", async () => {
    const modelDir = await tempDir("model-nested-");
    await mkdir(join(modelDir, "nested"));
    await writeFile(join(modelDir, "nested", "hidden.safetensors"), "x");
    const adapter = createLocalModelCheckpointResolverAdapter({ modelRegistry: registryWith({ modelRecordId: "m1", displayName: "sdxl", modelId: "org/sdxl", localPath: modelDir, provider: "huggingface", source: "huggingface" }) });
    await expect(adapter.resolveCheckpoint({ selectedModel: "org/sdxl" })).rejects.toThrow("not currently usable as a ComfyUI checkpoint");
  });
  it("preserves checkpoints created during copy races and selects the next free suffix", async () => {
    const modelDir = await tempDir("model-race-");
    const comfyDir = await tempDir("comfy-race-");
    await writeFile(join(modelDir, "model.safetensors"), "selected synthetic checkpoint");
    const adapter = createLocalModelCheckpointResolverAdapter({
      modelRegistry: registryWith({modelRecordId: "race-model", localPath: modelDir}),
      comfyUiCheckpointDirectory: comfyDir,
    });
    const copy = fileOperations.copyFile;
    const targets: string[] = [];
    const copyHook = mock.method(fileOperations, "copyFile", async (...args: Parameters<typeof copy>) => {
      const target = args[1];
      if (typeof target !== "string") throw new Error("Expected a synthetic local checkpoint target.");
      targets.push(target);
      if (targets.length <= 2) await writeFile(target, "existing synthetic checkpoint " + targets.length, {flag: "wx"});
      return copy(...args);
    });
    syncBuiltinESMExports();
    try {
      expect(await adapter.resolveCheckpoint({selectedModel: "race-model"})).toEqual({checkpoint: "model-02.safetensors"});
      expect(targets.length).toBe(3);
      expect(await readFile(join(comfyDir, "model.safetensors"), "utf8")).toBe("existing synthetic checkpoint 1");
      expect(await readFile(join(comfyDir, "model-01.safetensors"), "utf8")).toBe("existing synthetic checkpoint 2");
      expect(await readFile(join(comfyDir, "model-02.safetensors"), "utf8")).toBe("selected synthetic checkpoint");
      expect(await readFile(join(modelDir, "model.safetensors"), "utf8")).toBe("selected synthetic checkpoint");
    } finally {copyHook.mock.restore(); syncBuiltinESMExports();}
  });

  it("preserves every racing checkpoint when the existing twenty-copy bound is exhausted", async () => {
    const modelDir = await tempDir("model-bound-");
    const comfyDir = await tempDir("comfy-bound-");
    await writeFile(join(modelDir, "model.safetensors"), "selected synthetic checkpoint");
    const adapter = createLocalModelCheckpointResolverAdapter({
      modelRegistry: registryWith({modelRecordId: "bounded-model", localPath: modelDir}),
      comfyUiCheckpointDirectory: comfyDir,
    });
    const copy = fileOperations.copyFile;
    const targets: string[] = [];
    const copyHook = mock.method(fileOperations, "copyFile", async (...args: Parameters<typeof copy>) => {
      const target = args[1];
      if (typeof target !== "string") throw new Error("Expected a synthetic local checkpoint target.");
      targets.push(target);
      await writeFile(target, "retained synthetic collision " + targets.length, {flag: "wx"});
      return copy(...args);
    });
    syncBuiltinESMExports();
    try {
      await expect(adapter.resolveCheckpoint({selectedModel: "bounded-model"})).rejects.toThrow("after deterministic collision retries");
      expect(targets.length).toBe(20);
      for (let index = 0; index < targets.length; index++)
        expect(await readFile(targets[index], "utf8")).toBe("retained synthetic collision " + (index + 1));
    } finally {copyHook.mock.restore(); syncBuiltinESMExports();}
  });

  it("does not retry ordinary copy failures", async () => {
    const modelDir = await tempDir("model-copy-denied-");
    const comfyDir = await tempDir("comfy-copy-denied-");
    await writeFile(join(modelDir, "model.safetensors"), "selected synthetic checkpoint");
    const adapter = createLocalModelCheckpointResolverAdapter({
      modelRegistry: registryWith({modelRecordId: "denied-model", localPath: modelDir}),
      comfyUiCheckpointDirectory: comfyDir,
    });
    let calls = 0;
    const copyHook = mock.method(fileOperations, "copyFile", async () => {
      calls++;
      throw Object.assign(new Error("synthetic copy permission failure"), {code: "EACCES"});
    });
    syncBuiltinESMExports();
    try {
      await expect(adapter.resolveCheckpoint({selectedModel: "denied-model"})).rejects.toThrow("synthetic copy permission failure");
      expect(calls).toBe(1);
    } finally {copyHook.mock.restore(); syncBuiltinESMExports();}
  });

  it("keeps the existing already-present checkpoint cache behavior", async () => {
    const modelDir = await tempDir("model-present-");
    const comfyDir = await tempDir("comfy-present-");
    await writeFile(join(modelDir, "model.safetensors"), "same synthetic checkpoint");
    await writeFile(join(comfyDir, "model.safetensors"), "same synthetic checkpoint");
    const adapter = createLocalModelCheckpointResolverAdapter({
      modelRegistry: registryWith({modelRecordId: "present-model", localPath: modelDir}),
      comfyUiCheckpointDirectory: comfyDir,
    });
    expect(await adapter.resolveCheckpoint({selectedModel: "present-model"})).toEqual({checkpoint: "model.safetensors"});
    expect(await readFile(join(comfyDir, "model.safetensors"), "utf8")).toBe("same synthetic checkpoint");
  });

  it("does not reuse a different model merely because its checkpoint filename matches", async () => {
    const modelDir = await tempDir("model-cache-mismatch-");
    const comfyDir = await tempDir("comfy-cache-mismatch-");
    await writeFile(join(modelDir, "model.safetensors"), "selected bytes");
    await writeFile(join(comfyDir, "model.safetensors"), "different data");
    const adapter = createLocalModelCheckpointResolverAdapter({
      modelRegistry: registryWith({modelRecordId: "selected-model", localPath: modelDir}), comfyUiCheckpointDirectory: comfyDir,
    });
    expect(await adapter.resolveCheckpoint({selectedModel: "selected-model"})).toEqual({checkpoint: "model-01.safetensors"});
    expect(await readFile(join(comfyDir, "model.safetensors"), "utf8")).toBe("different data");
    expect(await readFile(join(comfyDir, "model-01.safetensors"), "utf8")).toBe("selected bytes");
  });
});
