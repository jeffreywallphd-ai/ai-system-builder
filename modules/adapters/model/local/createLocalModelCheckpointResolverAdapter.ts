import { constants } from "node:fs";
import { copyFile, mkdir, open, readdir, stat } from "node:fs/promises";
import {createHash} from "node:crypto";
import { extname, join } from "node:path";
import {types} from "node:util";

import type { ModelRegistryPort, ModelCheckpointResolverPort } from "../../../application/ports/model";

const CHECKPOINT_EXTENSIONS = [".safetensors", ".ckpt"] as const;

export class CheckpointReadCloseUnconfirmedError extends Error {
  constructor() {super("Checkpoint read closure is unconfirmed.");}
}

const CheckpointPromise = Promise, checkpointThen = Promise.prototype.then;
const checkpointSpecies = Object.getOwnPropertyDescriptor(CheckpointPromise, Symbol.species);
/** Observe the original native operation without caller then/constructor hooks.
 * Invalid observations cannot prove that an IO operation has finished. */
export function observeOriginalCheckpointIO<T>(value: Promise<T>, onUnconfirmed: () => void = () => {}): Promise<T> {
  if (!value || types.isProxy(value) || !types.isPromise(value) ||
      Object.getPrototypeOf(value) !== CheckpointPromise.prototype) throw new CheckpointReadCloseUnconfirmedError();
  const own = Object.getOwnPropertyDescriptor(value, "constructor"),
    inherited = Object.getOwnPropertyDescriptor(CheckpointPromise.prototype, "constructor"),
    species = Object.getOwnPropertyDescriptor(CheckpointPromise, Symbol.species);
  if (own && (!("value" in own) || own.value !== undefined && own.value !== CheckpointPromise) ||
      !inherited || !("value" in inherited) || inherited.value !== CheckpointPromise || !species ||
      species.get !== checkpointSpecies?.get || species.set !== checkpointSpecies?.set || species.value !== checkpointSpecies?.value)
    throw new CheckpointReadCloseUnconfirmedError();
  // Drain genuine rejection without invoking an own then property.
  const boxed = Reflect.apply(checkpointThen, value, [(result: T) => ({value: result})]);
  const observed = Reflect.apply(checkpointThen, boxed, [(box: {value: T}) => {
    try {
      const raw = box.value;
      // Keep raw fulfillment boxed until it is safe to return into Promise
      // resolution. Reflection must not touch a Proxy or invoke a then getter.
      if (raw && (typeof raw === "object" || typeof raw === "function")) {
        let at: object | null = raw;
        for (let depth = 0; at; depth++, at = Object.getPrototypeOf(at)) {
          if (depth >= 32 || types.isProxy(at) || types.isPromise(at) || Object.getOwnPropertyDescriptor(at, "then"))
            throw new CheckpointReadCloseUnconfirmedError();
        }
      }
      return raw;
    } catch {onUnconfirmed(); throw new CheckpointReadCloseUnconfirmedError();}
  }]);
  if (Object.getOwnPropertyDescriptor(value, "then")) {
    void Reflect.apply(checkpointThen, observed, [undefined, () => {}]);
    throw new CheckpointReadCloseUnconfirmedError();
  }
  return observed;
}

/** Stream a regular file with constant memory and detect mutation during reading.
 * Exact-profile callers separately reject aliased paths and supply pinned bounds.
 * Optional structural inspection never allocates tensor payloads or loads a model. */
export async function checkpointFileDigest(file: string, maximumBytes: number, assertCurrent: () => void = () => {}, inspectSafetensorsHeader = false, originalClosure = false) {
  if (!Number.isSafeInteger(maximumBytes) || maximumBytes < 0 || typeof inspectSafetensorsHeader !== "boolean") throw Error("Checkpoint bytes are unavailable.");
  const io = <T>(value: Promise<T>) => originalClosure ? observeOriginalCheckpointIO(value) : value;
  assertCurrent(); const handle = await io(open(file, "r"));
  try {
    const before = await io(handle.stat({bigint: true}));
    if (!before.isFile() || !Number.isSafeInteger(maximumBytes) || maximumBytes < 0 || before.size > BigInt(maximumBytes)) throw Error("Checkpoint bytes are unavailable.");
    if (inspectSafetensorsHeader) {
      const invalid = () => Error("Checkpoint header is unavailable.");
      const readExactly = async (size: number, position: number) => {
        const bytes = Buffer.alloc(size); let offset = 0;
        while (offset < size) {
          assertCurrent(); const result = await io(handle.read(bytes, offset, size - offset, position + offset)); assertCurrent();
          if (!result.bytesRead) throw invalid(); offset += result.bytesRead;
        }
        return bytes;
      };
      if (before.size < 10n) throw invalid();
      const length = (await readExactly(8, 0)).readBigUInt64LE();
      if (length < 2n || length > 16n * 1024n ** 2n || length > before.size - 8n) throw invalid();
      let header: unknown;
      try {header = JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(await readExactly(Number(length), 8)));}
      catch {throw invalid();}
      if (!header || typeof header !== "object" || Array.isArray(header)) throw invalid();
      const entries = Object.entries(header), tensors = entries.filter(([key]) => key !== "__metadata__");
      const payloadBytes = Number(before.size - 8n - length);
      if (!tensors.length || tensors.length > 100000) throw invalid();
      for (const [key, tensor] of tensors) {
        if (!key.length || key.length > 4096 || !tensor || typeof tensor !== "object" || Array.isArray(tensor) ||
            Object.keys(tensor).length !== 3 || !["dtype", "shape", "data_offsets"].every(name => Object.prototype.hasOwnProperty.call(tensor, name))) throw invalid();
        const row = tensor as Record<string, unknown>, offsets = row.data_offsets;
        if (typeof row.dtype !== "string" || !/^[A-Z][A-Z0-9_]{0,15}$/.test(row.dtype) ||
            !Array.isArray(row.shape) || row.shape.length > 16 || !row.shape.every(n => Number.isSafeInteger(n) && n >= 0) ||
            !Array.isArray(offsets) || offsets.length !== 2 || !offsets.every(n => Number.isSafeInteger(n) && n >= 0 && n <= payloadBytes) || offsets[0] > offsets[1]) throw invalid();
      }
      const metadata = (header as Record<string, unknown>).__metadata__;
      if (Object.prototype.hasOwnProperty.call(header, "__metadata__") && (!metadata || typeof metadata !== "object" || Array.isArray(metadata) ||
          Object.keys(metadata).length > 1024 || !Object.entries(metadata).every(([key, value]) => key.length <= 4096 && typeof value === "string" && Buffer.byteLength(value) <= 1024 ** 2))) throw invalid();
    }
    const expectedBytes = Number(before.size), hash = createHash("sha256");
    const buffer = Buffer.alloc(Math.max(1, Math.min(1024 * 1024, expectedBytes))); let size = 0;
    for (;;) {
      // Serialize bounded reads; one extra byte proves EOF without hashing
      // appended data. Use the observed file length, never maximumBytes + 1.
      const remaining = expectedBytes - size, length = Math.min(buffer.length, remaining) || 1;
      assertCurrent(); const read = await io(handle.read(buffer, 0, length, null)); assertCurrent();
      if (read.bytesRead > remaining) throw Error("Checkpoint bytes exceed their bound.");
      if (!read.bytesRead) break;
      size += read.bytesRead;
      hash.update(buffer.subarray(0, read.bytesRead));
    }
    const after = await io(handle.stat({bigint: true})); assertCurrent();
    if (before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size || before.mtimeNs !== after.mtimeNs || BigInt(size) !== before.size) throw Error("Checkpoint bytes changed.");
    return {sha256: hash.digest("hex"), byteLength: size};
  } finally {
    try {
      const result: unknown = await io(handle.close());
      if (result !== undefined || (inspectSafetensorsHeader || originalClosure) && handle.fd !== -1) throw new CheckpointReadCloseUnconfirmedError();
    } catch {throw new CheckpointReadCloseUnconfirmedError();}
  }
}

function normalize(value: string | undefined): string | undefined {
  const v = value?.trim();
  return v ? v : undefined;
}

function isCheckpointFile(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return CHECKPOINT_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function score(fileName: string): number {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".safetensors")) return 0;
  if (lower.endsWith(".ckpt")) return 1;
  return 99;
}

function withSuffix(fileName: string, suffix: string): string {
  const ext = extname(fileName);
  const base = ext.length > 0 ? fileName.slice(0, -ext.length) : fileName;
  return `${base}${suffix}${ext}`;
}

async function ensureComfyUiVisibleCheckpoint(input: {
  sourceFilePath: string;
  checkpointName: string;
  checkpointDirectory: string;
  log?: (entry: Record<string, unknown>) => void;
}): Promise<string> {
  await mkdir(input.checkpointDirectory, { recursive: true });
  const preferredTargetPath = join(input.checkpointDirectory, input.checkpointName);
  try {
    const existing = await stat(preferredTargetPath);
    const source = await stat(input.sourceFilePath);
    if (existing.isFile() && source.isFile() && existing.size === source.size &&
        (await checkpointFileDigest(input.sourceFilePath, source.size)).sha256 ===
        (await checkpointFileDigest(preferredTargetPath, source.size)).sha256) {
      input.log?.({ event: "image-generation.model-checkpoint-resolution.sync.skipped", reason: "already-exists", targetPath: preferredTargetPath });
      return input.checkpointName;
    }
  } catch (error) {if (error instanceof CheckpointReadCloseUnconfirmedError) throw error;}

  let targetName = input.checkpointName;
  let targetPath = preferredTargetPath;
  let attempt = 0;
  while (attempt < 20) {
    try {
      await copyFile(input.sourceFilePath, targetPath, constants.COPYFILE_EXCL);
      input.log?.({ event: "image-generation.model-checkpoint-resolution.sync.completed", sourcePath: input.sourceFilePath, targetPath, targetName });
      return targetName;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "EEXIST") throw error;
      attempt += 1;
      targetName = withSuffix(input.checkpointName, `-${attempt.toString().padStart(2, "0")}`);
      targetPath = join(input.checkpointDirectory, targetName);
    }
  }
  throw new Error(`Unable to synchronize checkpoint '${input.checkpointName}' into ComfyUI checkpoint directory after deterministic collision retries.`);
}

export function createLocalModelCheckpointResolverAdapter(deps: {
  modelRegistry: ModelRegistryPort;
  comfyUiCheckpointDirectory?: string;
  log?: (entry: Record<string, unknown>) => void;
}): ModelCheckpointResolverPort {
  return {
    async resolveCheckpoint(request) {
      const selected = normalize(request.selectedModel);
      if (!selected) return {};
      if (isCheckpointFile(selected) && !selected.includes("/") && !selected.includes("\\")) return { checkpoint: selected };

      const models = await deps.modelRegistry.listModels({ workspaceId: request.workspaceId as never, search: selected, limit: 200 });
      const record = models.models.find((m) => [m.modelRecordId, m.modelId, m.displayName, m.localPath].some((x) => normalize(x) === selected));
      if (!record) {
        throw new Error(`No matching downloaded model record found for selected model '${selected}'. Choose a downloaded checkpoint-compatible model or provide a checkpoint filename (${CHECKPOINT_EXTENSIONS.join(", ")}).`);
      }

      const localPath = normalize(record.localPath);
      deps.log?.({ event: "image-generation.model-checkpoint-resolution.started", selectedModel: selected, matchedModelRecordId: record.modelRecordId, modelId: record.modelId, localPath, provider: record.provider, source: record.source });
      if (!localPath) {
        throw new Error(`Unable to resolve ComfyUI checkpoint for selected model '${selected}'. Matched model record: ${record.modelRecordId}. No local model folder is recorded. Download a checkpoint-format model (${CHECKPOINT_EXTENSIONS.join(", ")}) and try again.`);
      }

      let files: string[];
      try {
        files = await readdir(localPath);
      } catch {
        throw new Error(`Unable to resolve ComfyUI checkpoint for selected model '${selected}'. Matched model record: ${record.modelRecordId}. Local folder checked: ${localPath}. Supported extensions: ${CHECKPOINT_EXTENSIONS.join(", ")}. Synchronization attempted: no.`);
      }

      const metadataCheckpointFile = typeof record.metadata?.checkpointFile === "string" ? record.metadata.checkpointFile.trim() : undefined;
      const candidates = files.filter(isCheckpointFile).sort((a, b) => {
        if (metadataCheckpointFile && a === metadataCheckpointFile) return -1;
        if (metadataCheckpointFile && b === metadataCheckpointFile) return 1;
        return score(a) - score(b) || a.localeCompare(b);
      });
      if (candidates.length === 0) {
        throw new Error(`Downloaded model '${selected}' is not currently usable as a ComfyUI checkpoint. Matched model record: ${record.modelRecordId}. Local folder checked: ${localPath}. Supported extensions: ${CHECKPOINT_EXTENSIONS.join(", ")}. Synchronization attempted: no. Next action: download a checkpoint-format model artifact.`);
      }

      const chosen = candidates[0];
      const sourceFilePath = join(localPath, chosen);
      let checkpoint = chosen;
      let synchronizationAttempted = false;
      if (deps.comfyUiCheckpointDirectory) {
        synchronizationAttempted = true;
        checkpoint = await ensureComfyUiVisibleCheckpoint({
          sourceFilePath,
          checkpointName: chosen,
          checkpointDirectory: deps.comfyUiCheckpointDirectory,
          log: deps.log,
        });
      }

      deps.log?.({ event: "image-generation.model-checkpoint-resolution.selected", selectedModel: selected, matchedModelRecordId: record.modelRecordId, sourceCheckpointPath: sourceFilePath, comfyUiCheckpointName: checkpoint, synchronizationAttempted, comfyUiCheckpointDirectory: deps.comfyUiCheckpointDirectory });
      return { checkpoint };
    },
  };
}
