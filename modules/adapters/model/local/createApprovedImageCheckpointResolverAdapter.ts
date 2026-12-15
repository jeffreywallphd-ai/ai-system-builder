import {createHash, randomUUID} from "node:crypto";
import type {BigIntStats} from "node:fs";
import {lstat, open, realpath, link, unlink, statfs} from "node:fs/promises";
import path from "node:path";
import {isDeepStrictEqual, types} from "node:util";
import {readStrictPassiveRecord} from "../../../contracts/shared";
import type {ModelRegistryPort} from "../../../application/ports/model";
import type {ApprovedImageGenerationAdmission, ApprovedImageGenerationFence, OriginalApprovedImageCheckpointSource, ImageCheckpointInspectionAuthority, OriginalImageCheckpointInspectionPort, ImageCheckpointInspectionTarget} from "../../../application/ports/image/approved-image-generation.port";
import {checkpointFileDigest, CheckpointReadCloseUnconfirmedError, observeOriginalCheckpointIO} from "./createLocalModelCheckpointResolverAdapter";

/** Private predeclared reference; bind it to the exact approved plan before use.
 * The adapter never derives an approved hash from whatever bytes it finds. */
export interface RegisteredImageCheckpointReference {
  readonly workspaceId: string;
  readonly modelRecordId: string;
  readonly updatedAt: string;
  readonly fileName: string;
  readonly byteLength: number;
  readonly sha256: string;
}
const unavailable = () => Error("The approved image checkpoint is unavailable.");
function record(value: unknown, keys: readonly string[]) {
  if (types.isProxy(value)) throw unavailable();
  return readStrictPassiveRecord(value, keys);
}
function same(a: {dev: bigint; ino: bigint}, b: {dev: bigint; ino: bigint}) {return a.dev === b.dev && a.ino === b.ino;}
function fileName(value: unknown): value is string {
  return typeof value === "string" && value.length <= 240 && /^[A-Za-z0-9][A-Za-z0-9._-]*\.safetensors$/.test(value) && !value.includes("..");
}
const ordinaryIO = <T>(value: Promise<T>) => value;
async function plainDirectory(value: string, assertCurrent: () => void = () => {}, io = ordinaryIO) {
  if (!path.isAbsolute(value) || /^[\\/]{2}/.test(value) || path.normalize(value) !== value) throw unavailable();
  let current = path.parse(value).root;
  for (const part of value.slice(current.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part); assertCurrent(); const info = await io(lstat(current, {bigint: true}));
    if (!info.isDirectory() || info.isSymbolicLink()) throw unavailable();
  }
  assertCurrent(); const resolved = await io(realpath(value));
  if (process.platform === "win32" ? resolved.toLowerCase() !== value.toLowerCase() : resolved !== value) throw unavailable();
  assertCurrent(); return io(lstat(value, {bigint: true}));
}
async function plainFile(value: string, bytes: number, assertCurrent: () => void = () => {}, io = ordinaryIO) {
  assertCurrent(); const info = await io(lstat(value, {bigint: true}));
  if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1n || info.size !== BigInt(bytes)) throw unavailable();
  return info;
}
function modelSnapshot(value: unknown) {
  if (!value || typeof value !== "object" || types.isProxy(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw unavailable();
  const selected: Record<string, unknown> = {};
  for (const key of ["workspaceId", "modelRecordId", "localPath", "lifecycleStatus", "artifactForm", "serializationFormat", "taskTags"]) {
    const field = Object.getOwnPropertyDescriptor(value, key);
    if (!field?.enumerable || !("value" in field)) throw unavailable();
    if (key === "taskTags") {
      const tags = field.value;
      if (types.isProxy(tags) || !Array.isArray(tags) || Object.getPrototypeOf(tags) !== Array.prototype || tags.length > 64 ||
          Reflect.ownKeys(tags).length !== tags.length + 1) throw unavailable();
      const copied: string[] = [];
      for (let index = 0; index < tags.length; index++) {
        const item = Object.getOwnPropertyDescriptor(tags, String(index));
        if (!item?.enumerable || !("value" in item) || typeof item.value !== "string" || item.value.length > 80) throw unavailable();
        copied.push(item.value);
      }
      selected[key] = Object.freeze(copied);
    } else {
      if (typeof field.value !== "string" || field.value.length > 4096) throw unavailable();
      selected[key] = field.value;
    }
  }
  const timestamp = (name: string) => {
    const field = Object.getOwnPropertyDescriptor(value, name);
    if (field && (!field.enumerable || !("value" in field))) throw unavailable();
    return field?.value;
  };
  selected.updatedAt = timestamp("updatedAt") ?? timestamp("createdAt");
  if (typeof selected.updatedAt !== "string" || selected.updatedAt.length > 64) throw unavailable();
  return Object.freeze(selected);
}

/** Shared private inspector for exact saved Model points. No discovery, cache
 * copy, runtime or approval. Local observations do not freeze source bytes. */
export function createImageCheckpointInspectionAdapter(dependencies: {
  readonly models: Pick<ModelRegistryPort, "readRecordedModel">;
  readonly maximumCheckpointBytes: number;
}): OriginalImageCheckpointInspectionPort {
  const denied = () => Error("The image checkpoint inspection is unavailable.");
  const models = dependencies.models, maximum = dependencies.maximumCheckpointBytes;
  const method = () => {
    for (let at: object | null = models, depth = 0; at && at !== Object.prototype && depth < 8; at = Object.getPrototypeOf(at), depth++) {
      if (types.isProxy(at)) throw denied();
      const descriptor = Object.getOwnPropertyDescriptor(at, "readRecordedModel");
      if (!descriptor) continue;
      if (!("value" in descriptor) || typeof descriptor.value !== "function" || types.isProxy(descriptor.value)) throw denied();
      return descriptor.value as NonNullable<ModelRegistryPort["readRecordedModel"]>;
    }
    throw denied();
  };
  if (!models || typeof models !== "object" || !Number.isSafeInteger(maximum) || maximum < 10) throw denied();
  const readModel = method(); let active = false, closureUnconfirmed = false;
  const keys = ["workspaceId", "modelRecordId", "updatedAt", "fileName"];
  const target = (value: unknown): Readonly<ImageCheckpointInspectionTarget> => {
    const row = record(value, keys);
    if (Object.keys(row).length !== 4 || typeof row.workspaceId !== "string" || !row.workspaceId || row.workspaceId.length > 200 ||
        typeof row.modelRecordId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:@-]{0,199}$/.test(row.modelRecordId) || row.modelRecordId.includes("..") ||
        typeof row.updatedAt !== "string" || !Number.isFinite(Date.parse(row.updatedAt)) || new Date(row.updatedAt).toISOString() !== row.updatedAt || !fileName(row.fileName)) throw denied();
    return Object.freeze({...row}) as unknown as Readonly<ImageCheckpointInspectionTarget>;
  };
  return Object.freeze({isInspectionSettled() {return !active && !closureUnconfirmed;}, async inspectCheckpoint(raw: Readonly<ImageCheckpointInspectionTarget>, authority: ImageCheckpointInspectionAuthority) {
    if (active || closureUnconfirmed) throw denied();
    active = true;
    try {
      const selected = target(raw), policy = record(authority, ["target", "authorizeRead", "assertCurrent"]);
      if (Object.keys(policy).length !== 3 || !isDeepStrictEqual(selected, target(policy.target)) ||
          typeof policy.authorizeRead !== "function" || types.isProxy(policy.authorizeRead) ||
          typeof policy.assertCurrent !== "function" || types.isProxy(policy.assertCurrent)) throw denied();
      const current = () => {
        const same = () => {
          const now = record(authority, ["target", "authorizeRead", "assertCurrent"]);
          return dependencies.models === models && dependencies.maximumCheckpointBytes === maximum && method() === readModel &&
            now.target === policy.target && now.authorizeRead === policy.authorizeRead && now.assertCurrent === policy.assertCurrent &&
            isDeepStrictEqual(selected, target(now.target));
        };
        if (!same()) throw denied();
        const result: unknown = Reflect.apply(policy.assertCurrent as Function, authority, []);
        if (types.isPromise(result)) void Promise.prototype.then.call(result, undefined, () => {});
        if (result !== undefined || !same()) throw denied();
      };
      const allowed = async () => {
        current(); const result: unknown = await Reflect.apply(policy.authorizeRead as Function, authority, []);
        if (result !== undefined) throw denied(); current();
      };
      await allowed(); current();
      const first = modelSnapshot(await Reflect.apply(readModel, models, [selected.workspaceId as never, selected.modelRecordId]));
      await allowed(); current();
      if (first.workspaceId !== selected.workspaceId || first.modelRecordId !== selected.modelRecordId || first.updatedAt !== selected.updatedAt ||
          !["downloaded", "generated", "validated"].includes(first.lifecycleStatus as string) ||
          !["full-model", "merged-model", "checkpoint"].includes(first.artifactForm as string) || first.serializationFormat !== "safetensors" ||
          !Array.isArray(first.taskTags) || !first.taskTags.includes("text-to-image") || typeof first.localPath !== "string" ||
          first.localPath.length > 4096 || /[\x00-\x1f\x7f]/.test(first.localPath)) throw denied();
      const root = first.localPath, source = path.join(root, selected.fileName);
      const directory = await plainDirectory(root, current); current();
      const before = await lstat(source, {bigint: true}); current();
      if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1n || before.size < 10n || before.size > BigInt(maximum)) throw denied();
      await allowed(); current();
      const observed = await checkpointFileDigest(source, Number(before.size), current, true); current();
      const after = await plainFile(source, Number(before.size), current); current();
      if (!same(before, after) || before.mtimeNs !== after.mtimeNs || !same(directory, await plainDirectory(root, current))) throw denied();
      await allowed(); current();
      const last = modelSnapshot(await Reflect.apply(readModel, models, [selected.workspaceId as never, selected.modelRecordId]));
      await allowed(); current();
      if (!isDeepStrictEqual(first, last)) throw denied();
      // The original owner/policy waits above can outlive our earlier byte read.
      // Revalidate their source snapshot before publishing the observed hash.
      const finalDirectory = await plainDirectory(root, current); current();
      // Rapid same-length writes can share Windows file timestamps. Compare
      // bytes as well; metadata equality alone cannot establish this snapshot.
      const finalBytes = await checkpointFileDigest(source, Number(before.size), current, true); current();
      const finalFile = await plainFile(source, Number(before.size), current); current();
      if (!same(directory, finalDirectory) || !same(before, finalFile) ||
          before.mtimeNs !== finalFile.mtimeNs || before.ctimeNs !== finalFile.ctimeNs ||
          observed.byteLength !== finalBytes.byteLength || observed.sha256 !== finalBytes.sha256) throw denied();
      return Object.freeze({...selected, byteLength: observed.byteLength, sha256: observed.sha256,
        verification: Object.freeze({localBytes: "sha256-current-local" as const, header: "safetensors-header-inspected" as const,
          supplier: "not-checked" as const, runtimeReadiness: "not-checked" as const, nativeCustody: "not-checked" as const})});
    } catch (error) {
      if (error instanceof CheckpointReadCloseUnconfirmedError) closureUnconfirmed = true;
      throw denied();
    } finally {active = false;}
  }});
}

/** Bounded-local, same-account-trusted adapter (ADR49). No discovery/runtime,
 * model load, provider call, overwrite, physical quota or hostile-process fence.
 * Own staging is retired after confirmed handle closure. Published verified
 * cache entries remain retained; another task may already reference them. */
interface ApprovedCheckpointDependencies {
  readonly models: Pick<ModelRegistryPort, "readRecordedModel">;
  readonly reference: RegisteredImageCheckpointReference;
  readonly checkpointDirectory: string;
  readonly maximumCheckpointBytes: number;
  readonly minimumFreeDiskBytes: number;
}
export function createApprovedImageCheckpointResolverAdapter(dependencies: ApprovedCheckpointDependencies): ApprovedImageGenerationAdmission["resolveCheckpoint"] {
  return createCheckpointSource(dependencies, false).resolveCheckpoint;
}

/** Original source proof for one private invocation. Generic callers keep their
 * existing resolver; only this pair attests strict native IO and owned staging. */
export function createOriginalApprovedImageCheckpointSource(dependencies: ApprovedCheckpointDependencies): OriginalApprovedImageCheckpointSource {
  return createCheckpointSource(dependencies, true);
}

function createCheckpointSource(dependencies: ApprovedCheckpointDependencies, strict: boolean): OriginalApprovedImageCheckpointSource {
  const raw = record(dependencies.reference, ["workspaceId", "modelRecordId", "updatedAt", "fileName", "byteLength", "sha256"]);
  const reference = Object.freeze({...raw}) as unknown as RegisteredImageCheckpointReference;
  const root = dependencies.checkpointDirectory, maximum = dependencies.maximumCheckpointBytes, reserve = dependencies.minimumFreeDiskBytes;
  if (typeof reference.workspaceId !== "string" || !reference.workspaceId || reference.workspaceId.length > 200 ||
      typeof reference.modelRecordId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:@-]{0,199}$/.test(reference.modelRecordId) || reference.modelRecordId.includes("..") ||
      typeof reference.updatedAt !== "string" || !Number.isFinite(Date.parse(reference.updatedAt)) || new Date(reference.updatedAt).toISOString() !== reference.updatedAt ||
      !fileName(reference.fileName) || !Number.isSafeInteger(maximum) || maximum < 1 || !Number.isSafeInteger(reserve) || reserve < 0 ||
      !Number.isSafeInteger(reference.byteLength) || reference.byteLength < 1 || reference.byteLength > maximum ||
      typeof reference.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(reference.sha256) || typeof root !== "string" || !path.isAbsolute(root)) throw unavailable();
  const models = dependencies.models;
  const method = () => {
    for (let at: object | null = models, depth = 0; at && depth < 3; at = Object.getPrototypeOf(at), depth++) {
      if (types.isProxy(at)) throw unavailable();
      const field = Object.getOwnPropertyDescriptor(at, "readRecordedModel");
      if (!field) continue;
      if (!("value" in field) || typeof field.value !== "function" || types.isProxy(field.value)) throw unavailable();
      return field.value as NonNullable<ModelRegistryPort["readRecordedModel"]>;
    }
    throw unavailable();
  };
  const readMethod = strict ? method() : models.readRecordedModel;
  const readModel = readMethod?.bind(models);
  const targetName = "aisb-" + reference.sha256 + ".safetensors", target = path.join(root, targetName);
  let retirementUnconfirmed = false, active = false, entered = false;
  const io = <T>(value: Promise<T>): Promise<T> => {
    try {return strict ? observeOriginalCheckpointIO(value, () => {retirementUnconfirmed = true;}) : value;}
    catch (error) {retirementUnconfirmed = true; throw error;}
  };
  const readRecorded = async () => {
    const assertMethod = () => {
      try {if (!readModel || strict && method() !== readMethod) throw unavailable();}
      catch {if (strict) retirementUnconfirmed = true; throw unavailable();}
    };
    assertMethod();
    if (!readModel) throw unavailable();
    let pending: ReturnType<typeof readModel>;
    try {pending = readModel(reference.workspaceId as never, reference.modelRecordId);}
    catch {if (strict) retirementUnconfirmed = true; throw unavailable();}
    const result = await io(pending);
    assertMethod();
    return result;
  };
  const verify = async (file: string, fence: ApprovedImageGenerationFence) => {
    const before = await plainFile(file, reference.byteLength, fence.assertCurrent, io); fence.assertCurrent();
    let digest: Awaited<ReturnType<typeof checkpointFileDigest>>;
    try {digest = await checkpointFileDigest(file, reference.byteLength, fence.assertCurrent, false, strict);}
    catch (error) {
      if (error instanceof CheckpointReadCloseUnconfirmedError) retirementUnconfirmed = true;
      throw error;
    }
    const after = await plainFile(file, reference.byteLength, fence.assertCurrent, io); fence.assertCurrent();
    if (!same(before, after) || before.mtimeNs !== after.mtimeNs || digest.sha256 !== reference.sha256 || digest.byteLength !== reference.byteLength) throw unavailable();
  };
  const resolveCheckpoint: ApprovedImageGenerationAdmission["resolveCheckpoint"] = async (request, fence) => {
    if (active || retirementUnconfirmed || strict && entered) {
      if (strict) retirementUnconfirmed = true;
      throw unavailable();
    }
    active = entered = true;
    let staging: string | undefined, stagingIdentity: BigIntStats | undefined;
    let originalRoot: BigIntStats | undefined, handlesClosed = true, writerClosed = true, stagingOpened = false;
    try {
      const input = record(request, ["selectedModel", "workspaceId", "taskTag"]);
      if (input.selectedModel !== reference.modelRecordId || input.workspaceId !== reference.workspaceId || input.taskTag !== "text-to-image" || !readModel) throw unavailable();
      await fence.authorize(); fence.assertCurrent();
      const selected = modelSnapshot(await readRecorded());
      await fence.authorize(); fence.assertCurrent();
      if (selected.workspaceId !== reference.workspaceId || selected.modelRecordId !== reference.modelRecordId || selected.updatedAt !== reference.updatedAt ||
          !["downloaded", "generated", "validated"].includes(selected.lifecycleStatus as string) ||
          !["full-model", "merged-model", "checkpoint"].includes(selected.artifactForm as string) || selected.serializationFormat !== "safetensors" ||
          !Array.isArray(selected.taskTags) || !selected.taskTags.includes("text-to-image") || typeof selected.localPath !== "string" ||
          selected.localPath.length > 4096 || /[\x00-\x1f\x7f]/.test(selected.localPath)) throw unavailable();
      const sourceRoot = selected.localPath, source = path.join(sourceRoot, reference.fileName);
      await plainDirectory(sourceRoot, fence.assertCurrent, io); originalRoot = await plainDirectory(root, fence.assertCurrent, io); fence.assertCurrent();
      await verify(source, fence);
      const currentModel = async () => {
        await fence.authorize(); fence.assertCurrent();
        const current = modelSnapshot(await readRecorded());
        await fence.authorize(); fence.assertCurrent();
        if (!isDeepStrictEqual(current, selected) || !same(originalRoot!, await plainDirectory(root, fence.assertCurrent, io))) throw unavailable();
        fence.assertCurrent();
      };
      try {
        fence.assertCurrent(); await io(lstat(target)); await verify(target, fence); await currentModel();
        if (strict && retirementUnconfirmed) throw unavailable();
        return {checkpoint: targetName};
      } catch (error) {if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;}
      fence.assertCurrent(); const space = await io(statfs(root, {bigint: true})); fence.assertCurrent();
      if (space.bavail * space.bsize < BigInt(reference.byteLength) + BigInt(reserve)) throw unavailable();
      staging = path.join(root, ".aisb-stage-" + randomUUID());
      await fence.authorize(); fence.assertCurrent();
      if (!same(originalRoot, await plainDirectory(root, fence.assertCurrent, io))) throw unavailable();
      fence.assertCurrent();
      const reader = await io(open(source, "r")); handlesClosed = false;
      try {
        if (!same(originalRoot, await plainDirectory(root, fence.assertCurrent, io))) throw unavailable();
        fence.assertCurrent(); const writer = await io(open(staging, "wx")); writerClosed = false; stagingOpened = true;
        try {
          stagingIdentity = await io(writer.stat({bigint: true})); fence.assertCurrent(); const originalSource = await io(reader.stat({bigint: true}));
          if (!originalSource.isFile() || originalSource.nlink !== 1n || originalSource.size !== BigInt(reference.byteLength)) throw unavailable();
          const hash = createHash("sha256"), buffer = Buffer.alloc(64 * 1024); let copied = 0;
          for (;;) {
            fence.assertCurrent(); const read = await io(reader.read(buffer, 0, buffer.length, null));
            if (!read.bytesRead) break;
            copied += read.bytesRead; if (copied > reference.byteLength) throw unavailable();
            hash.update(buffer.subarray(0, read.bytesRead)); let offset = 0;
            while (offset < read.bytesRead) {
              fence.assertCurrent(); const written = await io(writer.write(buffer, offset, read.bytesRead - offset, null));
              if (!written.bytesWritten) throw unavailable(); offset += written.bytesWritten;
            }
          }
          fence.assertCurrent(); const finalSource = await io(reader.stat({bigint: true}));
          if (!same(originalSource, finalSource) || originalSource.size !== finalSource.size || originalSource.mtimeNs !== finalSource.mtimeNs ||
              copied !== reference.byteLength || hash.digest("hex") !== reference.sha256) throw unavailable();
          fence.assertCurrent(); await io(writer.sync());
        } finally {
          try {
            const result: unknown = await io(writer.close());
            if (strict && (result !== undefined || writer.fd !== -1)) throw unavailable();
            writerClosed = true;
          } catch {retirementUnconfirmed = true; throw unavailable();}
        }
      } finally {
        try {
          const result: unknown = await io(reader.close());
          if (strict && (result !== undefined || reader.fd !== -1)) throw unavailable();
          handlesClosed = writerClosed;
        } catch {retirementUnconfirmed = true; throw unavailable();}
      }
      await verify(staging, fence); await currentModel();
      await fence.authorize(); fence.assertCurrent();
      if (!same(originalRoot, await plainDirectory(root, fence.assertCurrent, io))) throw unavailable();
      fence.assertCurrent();
      try {await io(link(staging, target));} catch (error) {if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;}
      // Remove only our closed original staging name, preserving the cache entry.
      const own = await io(lstat(staging, {bigint: true}));
      if (!stagingIdentity || own.dev !== stagingIdentity.dev || own.ino !== stagingIdentity.ino || own.nlink > 2n || !same(originalRoot, await plainDirectory(root, undefined, io))) throw unavailable();
      const removed: unknown = await io(unlink(staging));
      if (strict && removed !== undefined) {retirementUnconfirmed = true; throw unavailable();}
      staging = undefined;
      await verify(target, fence); await currentModel();
      if (strict && retirementUnconfirmed) throw unavailable();
      return {checkpoint: targetName};
    } catch {throw unavailable();}
    finally {
      try {
      if (staging && stagingOpened && (!stagingIdentity || !originalRoot || !handlesClosed)) retirementUnconfirmed = true;
      if (staging && stagingIdentity && originalRoot && handlesClosed && !retirementUnconfirmed) {
        try {
          const own = await io(lstat(staging, {bigint: true}));
          if (!own.isFile() || own.isSymbolicLink() || own.dev !== stagingIdentity.dev || own.ino !== stagingIdentity.ino || own.nlink > 2n ||
              !same(originalRoot, await plainDirectory(root, undefined, io))) throw unavailable();
          const removed: unknown = await io(unlink(staging));
          if (strict && removed !== undefined) throw unavailable();
        } catch {retirementUnconfirmed = true; throw unavailable();}
      }
      } finally {active = false;}
    }
  };
  return Object.freeze({resolveCheckpoint, isResolutionSettled() {return entered && !active && !retirementUnconfirmed;}});
}
