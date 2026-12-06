import {createHash, randomUUID} from "node:crypto";
import {constants} from "node:fs";
import {lstat, mkdir, open, rename, unlink} from "node:fs/promises";
import {join, resolve} from "node:path";
import type {ApplicationSecretsPort} from "../../../application/ports/settings";
import type {ProviderCredentialStorePort} from "../../../application/ports/security";
import {createOrganizationId, type OrganizationId} from "../../../contracts/organization";
import {ASSISTANT_PROVIDERS, assistantProviderForSetting, type AssistantProvider} from "../../../contracts/settings";
import {windowsCurrentUserSecretProtection} from "./windowsCurrentUserSecretProtection";

const PURPOSE = "ai-system-builder/assistant-api-key/v1";
const ORGANIZATION_PURPOSE = "ai-system-builder/organization-assistant-api-key/v1";
const MAX_RECORD = 8192;
const unavailable = () => new Error("Secure assistant key storage is unavailable.");
const missing = (error: unknown) => (error as NodeJS.ErrnoException)?.code === "ENOENT";
const validKey = (key: unknown): key is string => typeof key === "string" && key.length > 0 && key.length <= 2048
  && !/[^!-~]/.test(key) && key !== "********";
const validTimestamp = (value: unknown): value is string => typeof value === "string" && value.length === 24
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
interface StoredKey {key: string; updatedAt?: string;}

/** Current-user protection. The host account and root ancestors remain trusted. */
function createProtectedKeyStore(options: {rootDirectory: string; scope: string}, organization: boolean) {
  const root = resolve(options.rootDirectory), scope = options.scope;
  const purpose = organization ? ORGANIZATION_PURPOSE : PURPOSE;
  if (typeof scope !== "string" || scope.length < 1 || scope.length > 128 || /[^A-Za-z0-9._:/-]/.test(scope)) throw unavailable();
  const entropy = (provider: AssistantProvider) => Buffer.from(JSON.stringify([purpose, scope, provider]));
  const pathFor = (provider: AssistantProvider) => join(root, createHash("sha256").update(entropy(provider)).digest("hex") + ".key");
  let tail: Promise<void> = Promise.resolve();

  async function guarded<T>(provider: AssistantProvider, operation: (provider: AssistantProvider) => Promise<T>): Promise<T> {
    if (!ASSISTANT_PROVIDERS.includes(provider) || process.platform !== "win32") throw unavailable();
    const previous = tail;
    let release!: () => void;
    tail = new Promise<void>(resolve => {release = resolve;});
    await previous;
    try {
      await mkdir(root, {recursive: true, mode: 0o700});
      const directory = await lstat(root);
      if (!directory.isDirectory() || directory.isSymbolicLink()) throw unavailable();
      return await operation(provider);
    } catch {throw unavailable();}
    finally {release();}
  }

  async function read(provider: AssistantProvider): Promise<StoredKey | undefined> {
    let handle: Awaited<ReturnType<typeof open>> | undefined;
    try {
      const path = pathFor(provider), before = await lstat(path, {bigint: true});
      if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1n) throw unavailable();
      handle = await open(path, constants.O_RDONLY);
      const info = await handle.stat({bigint: true});
      if (!info.isFile() || info.nlink !== 1n || info.size <= 0n || info.size > BigInt(MAX_RECORD)
        || info.dev !== before.dev || info.ino !== before.ino) throw unavailable();
      const buffer = Buffer.alloc(MAX_RECORD + 1);
      let bytesRead = 0;
      while (bytesRead < Number(info.size) + 1) {
        const next = await handle.read(buffer, bytesRead, Number(info.size) + 1 - bytesRead, bytesRead);
        if (next.bytesRead === 0) break;
        bytesRead += next.bytesRead;
      }
      if (BigInt(bytesRead) !== info.size || bytesRead > MAX_RECORD) throw unavailable();
      const text = new TextDecoder("utf-8", {fatal: true}).decode(buffer.subarray(0, bytesRead));
      const envelope = JSON.parse(text);
      if (!envelope || Object.keys(envelope).sort().join() !== "protection,sealed,version" || envelope.version !== 1
        || envelope.protection !== "windows-current-user" || typeof envelope.sealed !== "string"
        || !/^[A-Za-z0-9+/]+={0,2}$/.test(envelope.sealed) || JSON.stringify(envelope) + "\n" !== text) throw unavailable();
      const sealed = Buffer.from(envelope.sealed, "base64");
      if (sealed.length > 4096 || sealed.toString("base64") !== envelope.sealed) throw unavailable();
      const plain = await windowsCurrentUserSecretProtection("unprotect", sealed, entropy(provider));
      try {
        const content = new TextDecoder("utf-8", {fatal: true}).decode(plain), value = JSON.parse(content);
        if (!value || value.version !== 1 || value.purpose !== purpose || value.scope !== scope || value.provider !== provider
          || typeof value.generation !== "string" || value.generation.length !== 36
          || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value.generation)
          || JSON.stringify(value) !== content) throw unavailable();
        if (value.state === "disabled" && Object.keys(value).sort().join() === "generation,provider,purpose,scope,state,version") return;
        const fields = organization ? "generation,key,provider,purpose,scope,state,updatedAt,version" : "generation,key,provider,purpose,scope,state,version";
        if (value.state !== "enabled" || Object.keys(value).sort().join() !== fields
          || !validKey(value.key) || (organization && !validTimestamp(value.updatedAt))) throw unavailable();
        return {key: value.key, ...(organization ? {updatedAt: value.updatedAt} : {})};
      } finally {plain.fill(0);}
    } catch (error) {
      if (missing(error)) return;
      throw unavailable();
    } finally {await handle?.close();}
  }

  async function publish(provider: AssistantProvider, value: StoredKey | undefined) {
    if (value && (!validKey(value.key) || (organization && !validTimestamp(value.updatedAt)))) throw unavailable();
    const plain = Buffer.from(JSON.stringify({version: 1, purpose, scope, provider, generation: randomUUID(),
      state: value === undefined ? "disabled" : "enabled", ...(value === undefined ? {} : {key: value.key,
        ...(organization ? {updatedAt: value.updatedAt} : {})})}));
    let record: string;
    try {
      if (plain.length > 4096) throw unavailable();
      const sealed = await windowsCurrentUserSecretProtection("protect", plain, entropy(provider));
      record = JSON.stringify({version: 1, protection: "windows-current-user", sealed: sealed.toString("base64")}) + "\n";
      if (Buffer.byteLength(record, "utf8") > MAX_RECORD) throw unavailable();
    } finally {plain.fill(0);}
    const path = pathFor(provider), temporary = join(root, `.assistant-key-${randomUUID()}.tmp`);
    try {
      const existing = await lstat(path, {bigint: true});
      if (!existing.isFile() || existing.isSymbolicLink() || existing.nlink !== 1n || existing.size > BigInt(MAX_RECORD)) throw unavailable();
    } catch (error) {if (!missing(error)) throw unavailable();}
    let owned = false;
    try {
      const handle = await open(temporary, "wx", 0o600); owned = true;
      try {await handle.writeFile(record, "utf8"); await handle.sync();}
      finally {await handle.close();}
      await rename(temporary, path); owned = false;
    } finally {if (owned) await unlink(temporary);}
  }

  return {
    write: (provider: AssistantProvider, value: StoredKey) => guarded(provider, provider => publish(provider, value)),
    read: (provider: AssistantProvider) => guarded(provider, read),
    clear: (provider: AssistantProvider) => guarded(provider, provider => publish(provider, undefined)),
  };
}

/** Desktop format, purpose and key paths remain unchanged. */
export function createProtectedAssistantSecretsAdapter(options: {rootDirectory: string; scope: string}): ApplicationSecretsPort {
  const store = createProtectedKeyStore(options, false);
  const provider = (key: string) => {const value = assistantProviderForSetting(key); if (!value) throw unavailable(); return value;};
  return {
    async setSecret(key, value) {await store.write(provider(key), {key: value});},
    async getSecret(key) {return (await store.read(provider(key)))?.key;},
    async hasSecret(key) {return (await store.read(provider(key))) !== undefined;},
    async clearSecret(key) {await store.clear(provider(key));},
  };
}

/** Private Managed store; the original application service supplies authorization. */
export function createProtectedOrganizationAssistantCredentialStore(rootDirectory: string): ProviderCredentialStorePort {
  function select(organizationId: OrganizationId, provider: unknown) {
    if (createOrganizationId(organizationId) !== organizationId
      || !(ASSISTANT_PROVIDERS as readonly unknown[]).includes(provider)) throw unavailable();
    return {provider: provider as AssistantProvider, store: createProtectedKeyStore({rootDirectory, scope: organizationId}, true)};
  }
  return {
    async readProviderCredential(request) {
      const {provider, store} = select(request.organizationId, request.provider);
      const value = await store.read(provider);
      if (!value) return;
      if (!validTimestamp(value.updatedAt)) throw unavailable();
      return {organizationId: request.organizationId, provider, secret: value.key, updatedAt: value.updatedAt};
    },
    async writeProviderCredential(record) {
      const {provider, store} = select(record.organizationId, record.provider);
      await store.write(provider, {key: record.secret, updatedAt: record.updatedAt});
    },
    async deleteProviderCredential(request) {
      const {provider, store} = select(request.organizationId, request.provider);
      await store.clear(provider);
    },
  };
}
