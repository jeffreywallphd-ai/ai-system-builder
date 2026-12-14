import {constants, type BigIntStats} from "node:fs";
import {lstat, open, realpath, type FileHandle} from "node:fs/promises";
import path from "node:path";
import {isDeepStrictEqual, types} from "node:util";
import type {GeneratedImageBytePublicationAuthority, GeneratedImageBytePublicationPort, GeneratedImageBytePublicationTarget}
  from "../../../../application/ports/image/generated-image-byte-publication.port";
import {isOrganizationId} from "../../../../contracts/organization";
import {readStrictPassiveRecord} from "../../../../contracts/shared";
import {normalizeStorageArtifactKey} from "../../../../contracts/storage";
import {isWorkspaceId} from "../../../../contracts/workspace";
import {createContainedFileStreamLifetime, inspectContainedFileStreamLifetime, writeContainedFileStream,
  type ContainedFileStreamLifetime} from "../../../filesystem-security";
import {verifiedPublicationStream} from "./verifiedPublicationStream";

const denied = () => Error("The reviewed image copy could not be confirmed.");
const OriginalPromise = Promise, originalThen = Promise.prototype.then;
const originalSpecies = Object.getOwnPropertyDescriptor(OriginalPromise, Symbol.species);
function originalReturn(value: unknown): Promise<{ok: boolean; value?: unknown}> | undefined {
  try {
    if (!value || types.isProxy(value) || !types.isPromise(value) || Object.getPrototypeOf(value) !== OriginalPromise.prototype) return;
    const own = Object.getOwnPropertyDescriptor(value, "constructor"), inherited = Object.getOwnPropertyDescriptor(OriginalPromise.prototype, "constructor"),
      species = Object.getOwnPropertyDescriptor(OriginalPromise, Symbol.species);
    if (own && (!("value" in own) || own.value !== undefined && own.value !== OriginalPromise) ||
        !inherited || !("value" in inherited) || inherited.value !== OriginalPromise || !species ||
        species.get !== originalSpecies?.get || species.set !== originalSpecies?.set || species.value !== originalSpecies?.value) return;
    const observation = new OriginalPromise<{ok: boolean; value?: unknown}>(resolve => {
      Reflect.apply(originalThen, value, [(value: unknown) => resolve({ok: true, value}), () => resolve({ok: false})]);
    });
    if (Object.getOwnPropertyDescriptor(value, "then")) return;
    return observation;
  } catch {return;}
}
function record(value: unknown, keys: readonly string[]) {
  if (types.isProxy(value)) throw denied();
  return readStrictPassiveRecord(value, keys);
}
function component(value: unknown): value is string {
  return typeof value === "string" && value.length <= 240 && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value) &&
    !value.includes("..") && !value.endsWith(".") && !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(value);
}
function selectedTarget(raw: unknown): Readonly<GeneratedImageBytePublicationTarget> {
  const row = record(raw, ["source", "organizationId", "workspaceId", "publicationId", "byteLength", "sha256"]);
  const source = record(row.source, ["fileName", "subfolder", "width", "height"]);
  if (Object.keys(row).length !== 6 || Object.keys(source).length !== 4 || !isOrganizationId(row.organizationId) ||
      !isWorkspaceId(row.workspaceId) || typeof row.publicationId !== "string" || !/^[a-f0-9]{32}$/.test(row.publicationId) ||
      typeof row.byteLength !== "number" || !Number.isSafeInteger(row.byteLength) || row.byteLength < 57 ||
      typeof row.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(row.sha256) || !component(source.fileName) || !/\.png$/i.test(source.fileName) ||
      typeof source.subfolder !== "string" || source.subfolder.length > 1024 ||
      source.subfolder !== "" && source.subfolder.split("/").some(part => !component(part)) ||
      ![source.width, source.height].every(n => typeof n === "number" && Number.isSafeInteger(n) && n >= 64 && n <= 4096)) throw denied();
  return Object.freeze({...row, source: Object.freeze({...source})}) as unknown as Readonly<GeneratedImageBytePublicationTarget>;
}
function method(object: object, name: string): (...args: any[]) => unknown {
  let at: object | null = object;
  for (let depth = 0; at && depth < 8; depth++, at = Object.getPrototypeOf(at)) {
    if (types.isProxy(at)) throw denied();
    const property = Object.getOwnPropertyDescriptor(at, name);
    if (property) {
      if (!("value" in property) || typeof property.value !== "function" || types.isProxy(property.value)) throw denied();
      const original = property.value; return (...args: any[]) => Reflect.apply(original, object, args);
    }
  }
  throw denied();
}
function sameFile(a: BigIntStats, b: BigIntStats) {
  return b.isFile() && !b.isSymbolicLink() && b.nlink === 1n && a.dev === b.dev && a.ino === b.ino &&
    a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;
}
function samePath(a: string, b: string) {return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;}

/** One accepted copy per configured private producer. Uses the hosts' existing
 * workspace/organization layouts, not a new storage or approval policy. */
export function createOriginalGeneratedImageBytePublisher(options: {
  readonly comfyUiOutputRoot: string;
  readonly artifactStorageRoot: string;
  readonly organizationId: string;
  readonly workspaceId: string;
  readonly organizationScopedStorage: boolean;
  readonly maximumGeneratedImageBytes?: number;
}): GeneratedImageBytePublicationPort {
  const fields = ["comfyUiOutputRoot", "artifactStorageRoot", "organizationId", "workspaceId", "organizationScopedStorage", "maximumGeneratedImageBytes"];
  const config = record(options, fields), maximum = config.maximumGeneratedImageBytes ?? 64 * 1024 * 1024;
  const root = config.comfyUiOutputRoot, destinationRoot = config.artifactStorageRoot;
  for (const value of [root, destinationRoot]) {
    if (typeof value !== "string" || value.length > 4096 || !path.isAbsolute(value) || /^[\\/]{2}/.test(value) ||
        path.normalize(value) !== value || path.parse(value).root === value || /[\x00-\x1f\x7f]/.test(value)) throw denied();
  }
  if (!isOrganizationId(config.organizationId) || !isWorkspaceId(config.workspaceId) || typeof config.organizationScopedStorage !== "boolean" ||
      typeof maximum !== "number" || !Number.isSafeInteger(maximum) || maximum < 1 || maximum > 512 * 1024 * 1024) throw denied();
  let claimed = false;
  return Object.freeze({preparePublication(raw: Readonly<GeneratedImageBytePublicationTarget>, authority: GeneratedImageBytePublicationAuthority) {
    try {
      const selected = selectedTarget(raw), policy = record(authority, ["target", "authorizeRead", "authorizeWrite", "assertCurrent"]);
      if (selected.byteLength > maximum || selected.workspaceId !== config.workspaceId || selected.organizationId !== config.organizationId ||
          Object.keys(policy).length !== 4 || !isDeepStrictEqual(selected, selectedTarget(policy.target)) ||
          [policy.authorizeRead, policy.authorizeWrite, policy.assertCurrent].some(fn => typeof fn !== "function" || types.isProxy(fn))) throw denied();
      const logicalKey = normalizeStorageArtifactKey(`workspaces/${selected.workspaceId}/artifacts/images/generated/${selected.publicationId}`);
      const storageKey = config.organizationScopedStorage ? normalizeStorageArtifactKey(`organizations/${selected.organizationId}/${logicalKey}`) : logicalKey;
      const source = path.join(root as string, ...selected.source.subfolder.split("/").filter(Boolean), selected.source.fileName);
      let used = false, finished = false, unknown = false, handle: FileHandle | undefined, closeAttempted = false;
      let sourceRead: ((...args: any[]) => unknown) | undefined, sourceStat: (() => unknown) | undefined, sourceClose: (() => unknown) | undefined;
      let writer: ContainedFileStreamLifetime | undefined;
      const pending = new Set<object>();
      const unchanged = () => {
        const now = record(authority, ["target", "authorizeRead", "authorizeWrite", "assertCurrent"]);
        return isDeepStrictEqual(config, record(options, fields)) && isDeepStrictEqual(selected, selectedTarget(raw)) &&
          now.target === policy.target && now.authorizeRead === policy.authorizeRead && now.authorizeWrite === policy.authorizeWrite &&
          now.assertCurrent === policy.assertCurrent && isDeepStrictEqual(selected, selectedTarget(now.target));
      };
      const current = () => {
        if (!unchanged()) throw denied();
        const result: unknown = Reflect.apply(policy.assertCurrent as Function, authority, []);
        if (result !== undefined) {originalReturn(result); unknown = true; throw denied();}
        if (!unchanged()) throw denied();
      };
      const effect = async (action: () => unknown): Promise<{value: unknown}> => {
        const token = {}; pending.add(token);
        let observation: ReturnType<typeof originalReturn>;
        try {observation = originalReturn(action());} catch {unknown = true; throw denied();}
        if (!observation) {unknown = true; throw denied();}
        const result = await observation; pending.delete(token);
        if (!result.ok) throw denied();
        return {value: result.value}; // Keep fulfilled values boxed.
      };
      const allowed = async () => {
        for (const fn of [policy.authorizeRead, policy.authorizeWrite]) {
          current(); const result = await effect(() => Reflect.apply(fn as Function, authority, []));
          if (result.value !== undefined) throw denied(); current();
        }
      };
      const closeOriginal = async () => {
        if (!handle) return;
        if (closeAttempted || !sourceClose) {unknown = true; throw denied();} closeAttempted = true;
        try {
          const result = await effect(sourceClose);
          if (result.value !== undefined || handle.fd !== -1) throw denied(); handle = undefined;
        } catch {unknown = true; throw denied();}
      };
      const directories = async (directory = path.dirname(source)) => {
        const facts: BigIntStats[] = []; let at = path.parse(directory).root;
        for (const part of directory.slice(at.length).split(path.sep).filter(Boolean)) {
          at = path.join(at, part); current(); const info = (await effect(() => lstat(at, {bigint: true}))).value as BigIntStats; current();
          if (!info.isDirectory() || info.isSymbolicLink()) throw denied(); facts.push(info);
        }
        current(); const resolved = (await effect(() => realpath(directory))).value; current();
        if (typeof resolved !== "string" || !samePath(resolved, directory)) throw denied(); return facts;
      };
      const sameDirectories = (a: BigIntStats[], b: BigIntStats[]) => a.length === b.length &&
        a.every((entry, index) => entry.dev === b[index].dev && entry.ino === b[index].ino);
      return Object.freeze({
        async isSettled() {return finished && !unknown && pending.size === 0 && !handle &&
          (!writer || inspectContainedFileStreamLifetime(writer).phase === "closed");},
        async invoke() {
          if (used) throw denied(); used = true;
          if (claimed) {finished = true; throw denied();} claimed = true;
          try {
            await allowed(); const parents = await directories(), destinationParents = await directories(destinationRoot as string); current();
            const checkDestination = async () => {
              if (!sameDirectories(destinationParents, await directories(destinationRoot as string))) throw denied(); current();
            };
            const before = (await effect(() => lstat(source, {bigint: true}))).value as BigIntStats; current();
            if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1n || before.size !== BigInt(selected.byteLength)) throw denied();
            const checkPath = async () => {
              current(); const info = (await effect(() => lstat(source, {bigint: true}))).value as BigIntStats; current();
              if (!sameFile(before, info) || !sameDirectories(parents, await directories())) throw denied();
              current(); const resolved = (await effect(() => realpath(source))).value; current();
              if (typeof resolved !== "string" || !samePath(resolved, source)) throw denied();
            };
            await allowed(); await checkPath(); current();
            handle = (await effect(() => open(source, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)))).value as FileHandle;
            try {
              sourceClose = method(handle, "close"); sourceRead = method(handle, "read");
              const originalStat = method(handle, "stat"); sourceStat = () => originalStat({bigint: true});
            }
            catch {unknown = true; throw denied();}
            current(); const opened = (await effect(sourceStat)).value as BigIntStats; current(); if (!sameFile(before, opened)) throw denied();
            const content = async function* () {
              const buffer = Buffer.alloc(64 * 1024); let offset = 0;
              try {
                while (offset < selected.byteLength) {
                  const length = Math.min(buffer.length, selected.byteLength - offset); current();
                  const read = record((await effect(() => sourceRead!(buffer, 0, length, offset))).value, ["bytesRead", "buffer"]); current();
                  if (read.buffer !== buffer || typeof read.bytesRead !== "number" || !Number.isSafeInteger(read.bytesRead) || read.bytesRead < 1 || read.bytesRead > length) throw denied();
                  offset += read.bytesRead; yield buffer.subarray(0, read.bytesRead);
                }
                current(); if (!sameFile(before, (await effect(sourceStat!)).value as BigIntStats)) throw denied();
                await checkPath(); await allowed(); await checkPath(); await checkDestination();
                await closeOriginal(); current();
              } finally {if (handle && !closeAttempted) await closeOriginal();}
            };
            const verified = verifiedPublicationStream({content: content(), maximumBytes: selected.byteLength,
              expectedSizeBytes: selected.byteLength, expectedSha256: `sha256:${selected.sha256}`}, maximum);
            await checkDestination(); current(); writer = createContainedFileStreamLifetime(); // Retain before the writer's first effect.
            const written = (await effect(() => writeContainedFileStream({rootDirectory: destinationRoot as string, key: storageKey,
              content: verified.content, maximumBytes: selected.byteLength, overwrite: false}, writer))).value;
            const result = record(written, ["key", "absolutePath", "sizeBytes"]), bytes = verified.result(); await checkDestination(); current();
            if (handle || result.key !== storageKey || result.sizeBytes !== selected.byteLength || bytes.sizeBytes !== selected.byteLength ||
                bytes.digest !== `sha256:${selected.sha256}` || inspectContainedFileStreamLifetime(writer).phase !== "closed" ||
                inspectContainedFileStreamLifetime(writer).publication !== "published") throw denied();
            return Object.freeze({organizationId: selected.organizationId, workspaceId: selected.workspaceId,
              publicationId: selected.publicationId, storageKey: logicalKey, mediaType: "image/png" as const,
              byteLength: selected.byteLength, sha256: selected.sha256});
          } catch {throw denied();}
          finally {if (handle && !closeAttempted) {try {await closeOriginal();} catch { /* Original uncertainty remains held. */ }} finished = true;}
        },
      });
    } catch {return;}
  }});
}
