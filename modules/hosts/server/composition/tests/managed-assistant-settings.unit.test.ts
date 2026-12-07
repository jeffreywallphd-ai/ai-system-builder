import assert from "node:assert/strict";
import {afterEach, it} from "node:test";
import {mkdtemp, lstat, realpath, readFile, readdir, rm} from "node:fs/promises";
import {join, dirname} from "node:path";
import {tmpdir} from "node:os";
import {createOrganizationId, type OrganizationRequestContext} from "../../../../contracts/organization";
import {ASSISTANT_DEFAULT_MODEL_SETTING as key, ASSISTANT_PROVIDER_KEY_SETTINGS as keys} from "../../../../contracts/settings";
import {createInMemoryStructuredDocumentStore, createOrganizationContextStructuredDocumentStore} from "../../../../adapters/persistence/shared";
import {createLocalApplicationSettingsAdapter, createInMemorySecretsAdapter} from "../../../../adapters/persistence/settings";
import {UpdateSettingUseCase} from "../../../../application/use-cases/settings/update-setting.use-case";
import {ReadSettingsUseCase} from "../../../../application/use-cases/settings/read-settings.use-case";
import {ClearSettingUseCase} from "../../../../application/use-cases/settings/clear-setting.use-case";
import {composeManagedAssistantSettings} from "../composeManagedAssistantSettings";
import {composeServerHost} from "../composeServerHost";

const a = createOrganizationId("org-managed-assistant-a"), b = createOrganizationId("org-managed-assistant-b");
const native = {skip: process.platform !== "win32", timeout: 90_000};
const owned: {path: string; parent: string; dev: bigint; ino: bigint}[] = [];
const hosts = new Set<ReturnType<typeof composeServerHost>>();
async function directory() {
  const parent = await realpath(tmpdir()), path = await realpath(await mkdtemp(join(parent, "managed-assistant-settings-")));
  const info = await lstat(path, {bigint: true}); owned.push({path, parent, dev: info.dev, ino: info.ino}); return path;
}

it("captures original Managed credentials with per-organization mutation retirement and use authorization", native, async () => {
  const root = await directory(), documents = createInMemoryStructuredDocumentStore();
  let context: OrganizationRequestContext = {organizationId: a, principalId: "principal-owner", requestId: "capture-request"};
  const operations: string[] = [];
  const selected = composeManagedAssistantSettings({legacySettings: createLocalApplicationSettingsAdapter({filePath: join(root, "settings.json"), documents}),
    legacySecrets: createInMemorySecretsAdapter(), organizationContext: {getCurrentOrganizationContext: () => context},
    authorizer: {execute: async request => {operations.push(request.operation);}}, documents, rootDirectory: root});
  const control = {signal: new AbortController().signal, isCurrent: () => true};
  await selected.secrets.setSecret(keys.openai, "synthetic-organization-a");
  const first = await selected.secrets.captureAssistantCredential("openai", control); assert.ok(first);
  assert.equal(await first.resolveCredentialForUse(), "synthetic-organization-a");
  context = {...context, organizationId: b}; await selected.secrets.setSecret(keys.openai, "synthetic-organization-b");
  const second = await selected.secrets.captureAssistantCredential("openai", control); assert.ok(second);
  await selected.secrets.clearSecret(keys.openai); assert.equal(second.isCurrent(), false);
  context = {...context, organizationId: a}; assert.equal(first.isCurrent(), true);
  assert.equal(await first.resolveCredentialForUse(), "synthetic-organization-a");
  await selected.secrets.clearSecret(keys.openai); assert.equal(first.isCurrent(), false);
  assert.ok(operations.filter(operation => operation === "provider-credential.openai.use").length >= 4);
});

it("rejects captured Managed context getter replacement before borrowing another organization key", native, async () => {
  const root = await directory(), documents = createInMemoryStructuredDocumentStore();
  let current: OrganizationRequestContext = {organizationId: a, principalId: "principal-owner", requestId: "context-getter-test"};
  const organizationContext = {getCurrentOrganizationContext: () => current};
  const selected = composeManagedAssistantSettings({legacySettings: createLocalApplicationSettingsAdapter({filePath: join(root, "settings.json"), documents}),
    legacySecrets: createInMemorySecretsAdapter(), organizationContext, authorizer: {execute: async () => undefined}, documents, rootDirectory: root});
  await selected.secrets.setSecret(keys.openai, "synthetic-original-a"); current = {...current, organizationId: b};
  await selected.secrets.setSecret(keys.openai, "synthetic-original-b"); current = {...current, organizationId: a};
  const control = {signal: new AbortController().signal, isCurrent: () => true}, before = await selected.secrets.captureAssistantCredential("openai", control); assert.ok(before);
  organizationContext.getCurrentOrganizationContext = () => ({...current, organizationId: b});
  assert.equal(before.isCurrent(), false); assert.equal(await selected.secrets.captureAssistantCredential("openai", control), undefined);
  assert.equal(await before.resolveCredentialForUse(), undefined); before.close();
});
afterEach(async () => {
  for (const host of hosts) {await host.closeRuntimeDatabases(); hosts.delete(host);}
  for (const owner of owned) {
    const info = await lstat(owner.path, {bigint: true}); assert.ok(info.isDirectory() && !info.isSymbolicLink());
    assert.equal(info.dev, owner.dev); assert.equal(info.ino, owner.ino);
    assert.equal(await realpath(owner.path), owner.path); assert.equal(dirname(owner.path), owner.parent);
    await rm(owner.path, {recursive: true});
  }
  owned.length = 0;
});

it("uses original Settings owners for private per-organization keys/defaults, restart and clear", native, async () => {
  const root = await directory(), documents = createInMemoryStructuredDocumentStore();
  let context: OrganizationRequestContext = {organizationId: a, principalId: "principal-owner", requestId: "request-a"};
  const organizationContext = {getCurrentOrganizationContext: () => context};
  const legacySettings = createLocalApplicationSettingsAdapter({filePath: join(root, "unused.json"), documents});
  const legacySecrets = createInMemorySecretsAdapter(); await legacySecrets.setSecret("huggingface.token", "synthetic-legacy-hf");
  const options = {legacySettings, legacySecrets, organizationContext, authorizer: {execute: async () => undefined}, documents, rootDirectory: root};
  function useCases() {
    const selected = composeManagedAssistantSettings(options);
    return {selected, update: new UpdateSettingUseCase(selected), read: new ReadSettingsUseCase(selected), clear: new ClearSettingUseCase(selected)};
  }
  const first = useCases();
  await first.update.execute({key: keys.openai, value: "synthetic-private-a"});
  await first.update.execute({key, value: {provider: "openai", modelId: "synthetic-a"}});
  const rows = await first.read.execute({category: "assistant"});
  assert.equal(rows.find(row => row.key === keys.openai)?.maskedValue, "********");
  assert.equal(JSON.stringify(rows).includes("synthetic-private-a"), false);
  context = {...context, organizationId: b};
  assert.equal((await first.read.execute({keys: [keys.openai]}))[0].configured, false);
  assert.equal((await first.read.execute({keys: [key]}))[0].configured, false);
  await first.update.execute({key: keys.openai, value: "synthetic-private-b"});
  const restarted = useCases();
  assert.equal(await restarted.selected.secrets.getSecret(keys.openai), "synthetic-private-b");
  context = {...context, organizationId: a};
  assert.deepEqual((await restarted.read.execute({keys: [key]}))[0].value, {provider: "openai", modelId: "synthetic-a"});
  await restarted.clear.execute({key: keys.openai}); await restarted.clear.execute({key});
  assert.equal((await first.read.execute({keys: [keys.openai]}))[0].configured, false);
  assert.equal((await first.read.execute({keys: [key]}))[0].configured, false);
  assert.equal(await restarted.selected.secrets.getSecret("huggingface.token"), "synthetic-legacy-hf");
  const files = await readdir(join(root, "secrets", "assistant-credentials")); assert.equal(files.length, 2);
  for (const file of files) assert.equal((await readFile(join(root, "secrets", "assistant-credentials", file), "utf8")).includes("synthetic-private-"), false);
  assert.deepEqual(await documents.listDocuments("assistant-preferences"), []);
  assert.equal(JSON.stringify(await documents.forOrganization(a).listDocuments("assistant-preferences")).includes("synthetic-private-"), false);
});

it("does not fall back to legacy secrets for unknown assistant namespace or absent owned persistence", async () => {
  const root = await directory(), documents = createInMemoryStructuredDocumentStore(), calls: string[] = [];
  const legacySecrets = {async setSecret(name: string) {calls.push(name);}, async getSecret(name: string) {calls.push(name); return "synthetic-legacy";},
    async clearSecret(name: string) {calls.push(name);}, async hasSecret(name: string) {calls.push(name); return true;}};
  const options = {legacySettings: createLocalApplicationSettingsAdapter({filePath: join(root, "unused.json"), documents}), legacySecrets,
    organizationContext: {getCurrentOrganizationContext: () => ({organizationId: a, principalId: "principal-owner"})},
    authorizer: {execute: async () => undefined}, documents, rootDirectory: root};
  const selected = composeManagedAssistantSettings(options);
  await assert.rejects(selected.secrets.setSecret(" assistant.other.apiKey ", "synthetic-only"), /Unsupported managed/);
  await assert.rejects(selected.secrets.getSecret("assistant.other.apiKey"), /Unsupported managed/);
  assert.deepEqual(calls, []);
  assert.equal(await selected.secrets.getSecret("huggingface.token"), "synthetic-legacy");
  assert.throws(() => composeManagedAssistantSettings({...options, documents: {...documents, runInOwnedTransaction: undefined}}), /preferences are unavailable/);
});

it("registers the original server Settings API against qualified organization storage", native, async () => {
  const root = await directory(), documents = createInMemoryStructuredDocumentStore();
  let context: OrganizationRequestContext = {organizationId: a, principalId: "principal-owner", requestId: "request-a"};
  const contexts = {getCurrentOrganizationContext: () => context};
  type Route = (request: {body?: unknown}, response: {status(code: number): unknown; json(body: unknown): void}) => Promise<void>;
  const routes = new Map<string, Route>();
  const app = {post(path: string, handler: Route) {routes.set(path, handler);}, get() {}, patch() {}, delete() {}};
  const host = composeServerHost({persistence: {documents, organizationDocuments: createOrganizationContextStructuredDocumentStore(documents, contexts)},
    organizationContextProvider: contexts, organizationAuthorizer: {execute: async () => undefined}, logSink: () => undefined,
    env: {NODE_ENV: "test", COMFYUI_SKIP_PYTHON_SETUP: "true", COMFYUI_SKIP_PYTHON_VALIDATION: "true"},
    artifactRepo: {huggingFaceTokenConfigFilePath: join(root, "legacy-hf.json"), huggingFaceAccessToken: "synthetic-legacy-hf"}});
  hosts.add(host);
  await host.registerApi({app: app as never, storageRootDirectory: join(root, "storage"), runtimeRootDirectory: join(root, "runtime")});
  await host.waitForAssetFoundation();
  async function request(path: string, body: unknown): Promise<{ok: boolean; value?: {definitions?: {category: string}[]; values?: {configured: boolean; value?: unknown; maskedValue?: string}[]}}> {
    let result: unknown, code = 0;
    const response = {status(value: number) {code = value; return this;}, json(value: unknown) {result = value;}};
    const handler = routes.get(`/api/application-settings/${path}`); assert.ok(handler);
    await handler({body}, response);
    assert.equal(code, 200, JSON.stringify(result));
    return result as never;
  }
  const definitions = await request("list-definitions", {category: "assistant"});
  assert.equal(definitions.value?.definitions?.length, 4);
  await request("update", {key: keys.openai, value: "synthetic-root-private-key"});
  const privateStatus = await request("read", {keys: [keys.openai]});
  assert.equal(privateStatus.value?.values?.[0].maskedValue, "********");
  assert.equal(JSON.stringify(privateStatus).includes("synthetic-root-private-key"), false);
  await request("update", {key, value: {provider: "anthropic", modelId: "synthetic-root-model"}});
  assert.equal((await request("read", {keys: [key]})).value?.values?.[0].configured, true);
  context = {...context, organizationId: b};
  assert.equal((await request("read", {keys: [key]})).value?.values?.[0].configured, false);
  assert.equal((await request("read", {keys: [keys.openai]})).value?.values?.[0].configured, false);
  context = {...context, organizationId: a};
  await request("clear", {key: keys.openai});
  assert.equal((await request("read", {keys: [keys.openai]})).value?.values?.[0].configured, false);
});
