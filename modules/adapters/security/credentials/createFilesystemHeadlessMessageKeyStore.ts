import { createHash, createHmac, createSecretKey, randomBytes, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { link, lstat, mkdir, open, rename, unlink } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { HeadlessMessageKeyStorePort } from "../../../application/ports/security";
import { createOrganizationId, type OrganizationId } from "../../../contracts/organization";
import { windowsCurrentUserSecretProtection } from "./windowsCurrentUserSecretProtection";

const PURPOSE = "ai-system-builder/managed-message-replay/v1";
const MAX_RECORD = 8192;
const unavailable = () => new Error("Private message key storage is unavailable.");
const missing = (error: unknown) => (error as NodeJS.ErrnoException)?.code === "ENOENT";
const customKey = (key: unknown): key is string => typeof key === "string" && /^[!-~]{32,256}$/.test(key);

/** Trusted deployment root/account boundary. No same-account service isolation is claimed. */
export function createFilesystemHeadlessMessageKeyStore(rootDirectory: string): HeadlessMessageKeyStorePort {
  const root = resolve(rootDirectory);
  const windows = process.platform === "win32";
  const protection = windows ? "windows-current-user" : "posix-owner";
  const pathFor = (organizationId: OrganizationId) => {
    createOrganizationId(organizationId);
    return join(root, createHash("sha256").update(JSON.stringify([PURPOSE, organizationId])).digest("hex") + ".key");
  };
  const entropyFor = (organizationId: OrganizationId) => Buffer.from(JSON.stringify([PURPOSE, organizationId]));
  async function directory() {
    await mkdir(root, { recursive: true, mode: 0o700 });
    const stat = await lstat(root);
    if (!stat.isDirectory() || stat.isSymbolicLink() || (!windows && ((stat.mode & 0o077) !== 0 || stat.uid !== process.getuid?.())))
      throw unavailable();
  }
  async function read(path: string): Promise<string | undefined> {
    let handle: Awaited<ReturnType<typeof open>> | undefined;
    try {
      const before = await lstat(path);
      if (!before.isFile() || before.isSymbolicLink()) throw unavailable();
      handle = await open(path, constants.O_RDONLY | (windows ? 0 : constants.O_NOFOLLOW));
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_RECORD || stat.dev !== before.dev || stat.ino !== before.ino ||
          (!windows && ((stat.mode & 0o077) !== 0 || stat.uid !== process.getuid?.()))) throw unavailable();
      // A fixed buffer bounds reads even if a trusted-account writer grows the file.
      const buffer = Buffer.alloc(MAX_RECORD + 1);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      if (bytesRead !== stat.size || bytesRead > MAX_RECORD) throw unavailable();
      return buffer.subarray(0, bytesRead).toString("utf8");
    } catch (error) {
      if (missing(error)) return undefined;
      throw unavailable();
    } finally { await handle?.close(); }
  }
  async function encode(organizationId: OrganizationId, key: string | undefined) {
    const bytes = Buffer.from(JSON.stringify({ version: 1, purpose: PURPOSE, organizationId, generation: randomUUID(),
      state: key === undefined ? "disabled" : "enabled", ...(key === undefined ? {} : { key }) }));
    try {
      const sealed = windows ? await windowsCurrentUserSecretProtection("protect", bytes, entropyFor(organizationId)) : bytes;
      return JSON.stringify({ version: 1, protection, sealed: sealed.toString("base64") });
    } finally { bytes.fill(0); }
  }
  async function decode(organizationId: OrganizationId, record: string): Promise<string | undefined> {
    let bytes: Buffer | undefined;
    try {
      const envelope = JSON.parse(record);
      if (!envelope || Object.keys(envelope).sort().join() !== "protection,sealed,version" || envelope.version !== 1 ||
          envelope.protection !== protection || typeof envelope.sealed !== "string" || envelope.sealed.length > 6000) throw unavailable();
      const sealed = Buffer.from(envelope.sealed, "base64");
      if (sealed.toString("base64") !== envelope.sealed) throw unavailable();
      bytes = windows ? await windowsCurrentUserSecretProtection("unprotect", sealed, entropyFor(organizationId)) : sealed;
      const payload = JSON.parse(bytes.toString("utf8"));
      if (!payload || payload.version !== 1 || payload.purpose !== PURPOSE || payload.organizationId !== organizationId ||
          typeof payload.generation !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(payload.generation)) throw unavailable();
      if (payload.state === "disabled" && Object.keys(payload).sort().join() === "generation,organizationId,purpose,state,version") return undefined;
      if (payload.state !== "enabled" || Object.keys(payload).sort().join() !== "generation,key,organizationId,purpose,state,version" || !customKey(payload.key)) throw unavailable();
      return payload.key;
    } catch { throw unavailable(); }
    finally { bytes?.fill(0); }
  }
  async function publish(path: string, record: string, exclusive: boolean) {
    const temporary = join(root, `.message-key-${randomUUID()}.tmp`);
    let owned = false;
    try {
      const handle = await open(temporary, "wx", 0o600);
      owned = true;
      try { await handle.writeFile(record, "utf8"); await handle.sync(); }
      finally { await handle.close(); }
      if (exclusive) {
        try { await link(temporary, path); }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
      } else { await rename(temporary, path); owned = false; }
      if (!windows) {
        const handle = await open(root, "r");
        try { await handle.sync(); } finally { await handle.close(); }
      }
    } finally { if (owned) await unlink(temporary); }
  }
  async function guarded<T>(operation: () => Promise<T>): Promise<T> {
    try { await directory(); return await operation(); } catch { throw unavailable(); }
  }
  return {
    getOrCreate: organizationId => guarded(async () => {
      const path = pathFor(organizationId);
      let record = await read(path);
      if (record === undefined) {
        await publish(path, await encode(organizationId, randomBytes(32).toString("hex")), true);
        record = await read(path);
      }
      if (record === undefined) throw unavailable();
      const key = await decode(organizationId, record);
      if (key === undefined) return undefined;
      const secret = createSecretKey(Buffer.from(key, "utf8"));
      const expected = record;
      let retired = false;
      return Object.freeze({
        fingerprint(value: string) {
          if (typeof value !== "string" || Buffer.byteLength(value, "utf8") > 16_384) throw unavailable();
          return createHmac("sha256", secret).update(PURPOSE).update("\0").update(value).digest("hex");
        },
        async isCurrent() {
          if (retired) return false;
          try {
            await directory();
            if (await read(path) !== expected) retired = true;
          } catch { retired = true; }
          return !retired;
        },
      });
    }),
    replace: (organizationId, key) => guarded(async () => {
      if (!customKey(key)) throw new Error("Use 32 to 256 printable characters for the chat message replay key.");
      await publish(pathFor(organizationId), await encode(organizationId, key), false);
    }),
    disable: organizationId => guarded(async () => {
      await publish(pathFor(organizationId), await encode(organizationId, undefined), false);
    }),
  };
}
