import {createHash} from "node:crypto";
import {constants, type BigIntStats} from "node:fs";
import {lstat, open, realpath} from "node:fs/promises";
import path from "node:path";
import {isDeepStrictEqual, types} from "node:util";
import {readStrictPassiveRecord} from "../../../../contracts/shared";
import type {GeneratedImageOutputInspectionPort, GeneratedImageOutputInspectionTarget,
  GeneratedImageOutputReadAuthority} from "../../../../application/ports/image/approved-generated-image-output-read.port";
import {inspectGeneratedPng} from "./generatedPngInspection";

const denied = () => Error("The generated image file is unavailable.");
const OriginalPromise = Promise, originalThen = Promise.prototype.then;
const originalSpecies = Object.getOwnPropertyDescriptor(OriginalPromise, Symbol.species);
/** Same strict original-return protocol as the image/runtime owners. Keep
 * fulfillment boxed: a fulfilled value must not become a new thenable effect. */
function observeOriginalReadReturn(value: unknown): Promise<{ok: boolean; value?: unknown}> | undefined {
  try {
    if (!value || types.isProxy(value) || !types.isPromise(value) || Object.getPrototypeOf(value) !== OriginalPromise.prototype) return;
    const own = Object.getOwnPropertyDescriptor(value, "constructor"), inherited = Object.getOwnPropertyDescriptor(OriginalPromise.prototype, "constructor"),
      species = Object.getOwnPropertyDescriptor(OriginalPromise, Symbol.species);
    if (own && (!("value" in own) || own.value !== undefined && own.value !== OriginalPromise) ||
        !inherited || !("value" in inherited) || inherited.value !== OriginalPromise || !species ||
        species.get !== originalSpecies?.get || species.set !== originalSpecies?.set || species.value !== originalSpecies?.value) return;
    const observed = new OriginalPromise<{ok: boolean; value?: unknown}>(resolve => {
      Reflect.apply(originalThen, value, [(value: unknown) => resolve({ok: true, value}), () => resolve({ok: false})]);
    });
    // Known rejections above are consumed without calling a supplied own then.
    if (Object.getOwnPropertyDescriptor(value, "then")) return;
    return observed;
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
function target(value: unknown): Readonly<GeneratedImageOutputInspectionTarget> {
  const row = record(value, ["fileName", "subfolder", "width", "height"]);
  if (Object.keys(row).length !== 4 || !component(row.fileName) || !/\.png$/i.test(row.fileName) ||
      typeof row.subfolder !== "string" || row.subfolder.length > 1024 ||
      (row.subfolder !== "" && row.subfolder.split("/").some(part => !component(part))) ||
      ![row.width, row.height].every(n => typeof n === "number" && Number.isSafeInteger(n) && n >= 64 && n <= 4096)) throw denied();
  return Object.freeze({...row}) as unknown as Readonly<GeneratedImageOutputInspectionTarget>;
}
function sameFile(a: BigIntStats, b: BigIntStats) {
  return b.isFile() && !b.isSymbolicLink() && b.nlink === 1n && a.dev === b.dev && a.ino === b.ino &&
    a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;
}
function samePath(a: string, b: string) {
  return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/** Bounded-local configured-root reader. No discovery, write, cleanup, runtime
 * or restart adoption. These observations do not freeze bytes against another
 * process; the exact import owner must reverify them at its own copy handoff. */
export function createOriginalGeneratedImageOutputReader(options: {
  readonly comfyUiOutputRoot: string;
  readonly maximumGeneratedImageBytes?: number;
}): GeneratedImageOutputInspectionPort {
  const config = record(options, ["comfyUiOutputRoot", "maximumGeneratedImageBytes"]);
  const root = config.comfyUiOutputRoot, maximum = config.maximumGeneratedImageBytes ?? 64 * 1024 * 1024;
  if (typeof root !== "string" || root.length > 4096 || !path.isAbsolute(root) ||
      /^[\\/]{2}/.test(root) || path.normalize(root) !== root || /[\x00-\x1f\x7f]/.test(root) ||
      typeof maximum !== "number" || !Number.isSafeInteger(maximum) || maximum < 1 || maximum > 512 * 1024 * 1024) throw denied();
  let active = false, closeUnconfirmed = false, authorityUnconfirmed = false;
  return Object.freeze({prepareInspection(raw: Readonly<GeneratedImageOutputInspectionTarget>, authority: GeneratedImageOutputReadAuthority) {
    try {
      const selected = target(raw), policy = record(authority, ["target", "authorizeRead", "assertCurrent"]);
      if (Object.keys(policy).length !== 3 || !isDeepStrictEqual(selected, target(policy.target)) ||
          typeof policy.authorizeRead !== "function" || types.isProxy(policy.authorizeRead) ||
          typeof policy.assertCurrent !== "function" || types.isProxy(policy.assertCurrent)) throw denied();
      const unchanged = () => {
        const now = record(authority, ["target", "authorizeRead", "assertCurrent"]);
        return isDeepStrictEqual(config, record(options, ["comfyUiOutputRoot", "maximumGeneratedImageBytes"])) &&
          now.target === policy.target && now.authorizeRead === policy.authorizeRead && now.assertCurrent === policy.assertCurrent &&
          isDeepStrictEqual(selected, target(now.target));
      };
      const current = () => {
        if (!unchanged()) throw denied();
        const result: unknown = Reflect.apply(policy.assertCurrent as Function, authority, []);
        if (result !== undefined) {
          observeOriginalReadReturn(result); authorityUnconfirmed = true; throw denied();
        }
        if (!unchanged()) throw denied();
      };
      const allowed = async () => {
        current();
        const promise: unknown = Reflect.apply(policy.authorizeRead as Function, authority, []);
        const observed = observeOriginalReadReturn(promise);
        if (!observed) {authorityUnconfirmed = true; throw denied();}
        const result = await observed;
        if (!result.ok || result.value !== undefined) throw denied(); current();
      };
      const source = path.join(root, ...selected.subfolder.split("/").filter(Boolean), selected.fileName);
      const directories = async () => {
        const snapshots: BigIntStats[] = [];
        let at = path.parse(source).root;
        for (const part of path.dirname(source).slice(at.length).split(path.sep).filter(Boolean)) {
          at = path.join(at, part); current(); const info = await lstat(at, {bigint: true}); current();
          if (!info.isDirectory() || info.isSymbolicLink()) throw denied();
          snapshots.push(info);
        }
        current(); const resolved = await realpath(path.dirname(source)); current();
        if (!samePath(resolved, path.dirname(source))) throw denied();
        return snapshots;
      };
      const sameDirectories = (a: BigIntStats[], b: BigIntStats[]) => a.length === b.length &&
        a.every((entry, index) => entry.dev === b[index].dev && entry.ino === b[index].ino);
      let used = false, settled = false;
      return Object.freeze({
        async isSettled() {return settled;},
        async invoke() {
          if (used) throw denied(); used = true;
          if (active || closeUnconfirmed || authorityUnconfirmed) {settled = true; throw denied();}
          active = true;
          let handle: Awaited<ReturnType<typeof open>> | undefined;
          const closeOriginal = async () => {
            if (!handle) return;
            try {
              const observed = observeOriginalReadReturn(handle.close());
              if (!observed) throw denied();
              const result = await observed;
              if (!result.ok || result.value !== undefined || handle.fd !== -1) throw denied();
              handle = undefined;
            } catch {closeUnconfirmed = true; throw denied();}
          };
          try {
            await allowed(); current();
            const originalDirectories = await directories(); current();
            const before = await lstat(source, {bigint: true}); current();
            if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1n || before.size < 57n || before.size > BigInt(maximum)) throw denied();
            const checkPath = async () => {
              current(); const info = await lstat(source, {bigint: true}); current();
              if (!sameFile(before, info) || !sameDirectories(originalDirectories, await directories())) throw denied();
              current(); const resolved = await realpath(source); current();
              if (!samePath(resolved, source)) throw denied();
            };
            await allowed(); await checkPath(); current();
            handle = await open(source, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)); current();
            const first = await handle.stat({bigint: true}); current(); if (!sameFile(before, first)) throw denied();
            const size = Number(before.size), hash = createHash("sha256"), cache = Buffer.alloc(64 * 1024);
            let offset = 0, loaded = 0, cacheOffset = 0, cacheLength = 0;
            const read = async (length: number) => {
              if (!Number.isSafeInteger(length) || length < 1 || length > 64 * 1024 || length > size - offset) throw denied();
              current(); const buffer = Buffer.alloc(length); let copied = 0;
              while (copied < length) {
                if (cacheOffset === cacheLength) {
                  current(); const result = await handle!.read(cache, 0, Math.min(cache.length, size - loaded), loaded); current();
                  if (!result.bytesRead) throw denied(); loaded += result.bytesRead; cacheOffset = 0; cacheLength = result.bytesRead;
                }
                const count = Math.min(length - copied, cacheLength - cacheOffset);
                cache.copy(buffer, copied, cacheOffset, cacheOffset + count);
                copied += count; offset += count; cacheOffset += count;
              }
              hash.update(buffer); return buffer;
            };
            await inspectGeneratedPng(read, selected, current); current();
            if (offset !== size) throw denied();
            const sha256 = hash.digest("hex");
            if (!sameFile(before, await handle.stat({bigint: true}))) throw denied();
            await checkPath(); await allowed(); current();
            // An authorization wait can modify same-size bytes on filesystems
            // with coarse timestamps. Rehash the original handle afterward.
            const finalHash = createHash("sha256"), buffer = Buffer.alloc(64 * 1024);
            for (let at = 0; at < size;) {
              current(); const read = await handle.read(buffer, 0, Math.min(buffer.length, size - at), at); current();
              if (!read.bytesRead) throw denied(); at += read.bytesRead; finalHash.update(buffer.subarray(0, read.bytesRead));
            }
            if (finalHash.digest("hex") !== sha256 || !sameFile(before, await handle.stat({bigint: true}))) throw denied();
            await checkPath(); current();
            await closeOriginal();
            current();
            return Object.freeze({mediaType: "image/png" as const, width: selected.width, height: selected.height,
              byteLength: size, sha256, verification: Object.freeze({format: "png-structure-and-scanlines" as const,
                localBytes: "sha256-current-local" as const, taskLineage: "owner-required" as const, nativeCustody: "not-checked" as const})});
          } catch {throw denied();}
          finally {
            if (handle && !closeUnconfirmed) {
              try {await closeOriginal();} catch { /* Sticky original close uncertainty. */ }
            }
            settled = !handle && !closeUnconfirmed && !authorityUnconfirmed; active = false;
          }
        },
      });
    } catch {return;}
  }});
}
