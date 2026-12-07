import assert from "node:assert/strict";
import {afterEach, it} from "node:test";
import {mkdtemp, lstat, readFile, readdir, realpath, rm} from "node:fs/promises";
import {dirname, join} from "node:path";
import {tmpdir} from "node:os";
import {composeDesktopAssistantSecrets} from "../composeDesktopAssistantSettings";
import {composeDesktopHost, type DesktopHostComposition} from "../composeDesktopHost";
import {ASSISTANT_PROVIDER_KEY_SETTINGS as keys, ASSISTANT_DEFAULT_MODEL_SETTING} from "../../../../contracts/settings";
import {UpdateSettingUseCase} from "../../../../application/use-cases/settings/update-setting.use-case";
import {ReadSettingsUseCase} from "../../../../application/use-cases/settings/read-settings.use-case";
import {ClearSettingUseCase} from "../../../../application/use-cases/settings/clear-setting.use-case";
import {ListSettingsDefinitionsUseCase} from "../../../../application/use-cases/settings/list-settings-definitions.use-case";
import type {ApplicationSecretsPort} from "../../../../application/ports/settings";

const hosts = new Set<DesktopHostComposition>();
const owned: {path: string; parent: string; dev: bigint; ino: bigint}[] = [];

it("captures the original protected Desktop key and retires it on Settings replacement/clear", {skip: process.platform !== "win32", timeout: 90_000}, async () => {
  const parent = await realpath(tmpdir()), path = await realpath(await mkdtemp(join(parent, "desktop-assistant-capture-")));
  const info = await lstat(path, {bigint: true}); owned.push({path, parent, dev: info.dev, ino: info.ino});
  const legacy: ApplicationSecretsPort = {async setSecret() {}, async getSecret() {return undefined;}, async hasSecret() {return false;}, async clearSecret() {}};
  const port = composeDesktopAssistantSecrets(legacy, undefined, path), control = {signal: new AbortController().signal, isCurrent: () => true};
  await port.setSecret(keys.openai, "synthetic-desktop-original");
  const first = await port.captureAssistantCredential("openai", control); assert.ok(first);
  assert.equal(await first.resolveCredentialForUse(), "synthetic-desktop-original"); assert.ok(!JSON.stringify(first).includes("synthetic-desktop-original"));
  await port.setSecret(keys.openai, "synthetic-desktop-replacement"); assert.equal(first.isCurrent(), false);
  assert.equal(await first.resolveCredentialForUse(), undefined);
  const next = await port.captureAssistantCredential("openai", control); assert.ok(next); assert.notEqual(next.credentialRevision, first.credentialRevision);
  await port.clearSecret(keys.openai); assert.equal(next.isCurrent(), false); assert.equal(await port.captureAssistantCredential("openai", control), undefined);
});
afterEach(async () => {
  for (const host of hosts) {await host.shutdownBackgroundTasks(); hosts.delete(host);}
  for (const owner of owned) {
    const info = await lstat(owner.path, {bigint: true});
    assert.ok(info.isDirectory() && !info.isSymbolicLink());
    assert.equal(info.dev, owner.dev); assert.equal(info.ino, owner.ino);
    assert.equal(await realpath(owner.path), owner.path); assert.equal(dirname(owner.path), owner.parent);
    await rm(owner.path, {recursive: true});
  }
  owned.length = 0;
});

it("never sends a recognized or unknown assistant key to legacy volatile storage", async () => {
  const called: string[] = [];
  const legacy: ApplicationSecretsPort = {
    async setSecret(key) {called.push(key);}, async getSecret(key) {called.push(key); return "synthetic-legacy";},
    async hasSecret(key) {called.push(key); return true;}, async clearSecret(key) {called.push(key);},
  };
  const port = composeDesktopAssistantSecrets(legacy, undefined);
  for (const key of [keys.openai, ` ${keys.anthropic} `, "assistant.other.apiKey"]) {
    await assert.rejects(port.setSecret(key, "synthetic-only"), /storage is unavailable/);
    await assert.rejects(port.getSecret(key), /storage is unavailable/);
    await assert.rejects(port.hasSecret(key), /storage is unavailable/);
    await assert.rejects(port.clearSecret(key), /storage is unavailable/);
  }
  assert.deepEqual(called, []);
  assert.equal(await port.getSecret("huggingface.token"), "synthetic-legacy");
  await port.setSecret("huggingface.token", "synthetic-replacement");
  assert.deepEqual(called, ["huggingface.token", "huggingface.token"]);
});

it("uses the production app-data placement without requiring a settings-file path", {skip: process.platform !== "win32", timeout: 90_000}, async () => {
  const parent = await realpath(tmpdir()), path = await realpath(await mkdtemp(join(parent, "desktop-assistant-production-")));
  const identity = await lstat(path, {bigint: true}); owned.push({path, parent, dev: identity.dev, ino: identity.ino});
  const options = {runtimeDataRootDirectory: join(path, "app-data"), runtimeRootDirectory: join(path, "runtime"),
    artifactRepo: {huggingFaceTokenConfigFilePath: join(path, "legacy-hf.json")}};
  const first = composeDesktopHost(options); hosts.add(first);
  await first.applicationSecrets.setSecret(keys.anthropic, "synthetic-production-key");
  const directory = join(options.runtimeDataRootDirectory, "assistant-credentials");
  const files = await readdir(directory); assert.equal(files.filter(name => name.endsWith(".key")).length, 1);
  assert.equal((await readFile(join(directory, files[0]), "utf8")).includes("synthetic-production-key"), false);
  await first.shutdownBackgroundTasks(); hosts.delete(first);
  const restarted = composeDesktopHost(options); hosts.add(restarted);
  assert.equal(await restarted.applicationSecrets.getSecret(keys.anthropic), "synthetic-production-key");
  await restarted.applicationSecrets.clearSecret(keys.anthropic);
  assert.equal(await restarted.applicationSecrets.hasSecret(keys.anthropic), false);
});

it("uses actual Desktop ports and original Settings use cases for protected Save, restart, masking and Clear", {skip: process.platform !== "win32", timeout: 90_000}, async () => {
  const parent = await realpath(tmpdir()), path = await realpath(await mkdtemp(join(parent, "desktop-assistant-settings-")));
  const identity = await lstat(path, {bigint: true}); owned.push({path, parent, dev: identity.dev, ino: identity.ino});
  const settingsFile = join(path, "settings.json");
  const options = {settings: {localSettingsFilePath: settingsFile}, artifactRepo: {
    huggingFaceTokenConfigFilePath: join(path, "legacy-hf.json"), huggingFaceAccessToken: "synthetic-legacy-hf"},
    runtimeDataRootDirectory: join(path, "runtime-data"), runtimeRootDirectory: join(path, "runtime")};
  const first = composeDesktopHost(options); hosts.add(first);
  const definitions = await new ListSettingsDefinitionsUseCase({settings: first.applicationSettings}).execute({category: "assistant"});
  assert.equal(definitions.length, 4);
  const useCases = (host: DesktopHostComposition) => ({
    update: new UpdateSettingUseCase({settings: host.applicationSettings, secrets: host.applicationSecrets}),
    read: new ReadSettingsUseCase({settings: host.applicationSettings, secrets: host.applicationSecrets}),
    clear: new ClearSettingUseCase({settings: host.applicationSettings, secrets: host.applicationSecrets}),
  });
  const before = useCases(first);
  const saved = await before.update.execute({key: keys.openai, value: "synthetic-private-assistant-key"});
  assert.equal(saved.maskedValue, "********"); assert.equal(saved.value, undefined);
  await before.update.execute({key: ASSISTANT_DEFAULT_MODEL_SETTING, value: {provider: "openai", modelId: "synthetic/model"}});
  const ordinary = await readFile(settingsFile, "utf8");
  assert.equal(ordinary.includes("synthetic-private-assistant-key"), false);
  assert.equal(ordinary.includes(keys.openai), false);
  await assert.rejects(before.update.execute({key: ASSISTANT_DEFAULT_MODEL_SETTING,
    value: {provider: "anthropic", modelId: "synthetic/model", apiKey: "synthetic-extra"}}));
  assert.equal(await readFile(settingsFile, "utf8"), ordinary);
  assert.equal(await first.applicationSecrets.getSecret("huggingface.token"), "synthetic-legacy-hf");
  await first.shutdownBackgroundTasks(); hosts.delete(first);
  const restarted = composeDesktopHost(options); hosts.add(restarted);
  const current = useCases(restarted), values = await current.read.execute({category: "assistant"});
  assert.equal(JSON.stringify(values).includes("synthetic-private-assistant-key"), false);
  assert.equal(values.find(row => row.key === keys.openai)?.maskedValue, "********");
  assert.deepEqual(values.find(row => row.key === ASSISTANT_DEFAULT_MODEL_SETTING)?.value, {provider: "openai", modelId: "synthetic/model"});
  await current.clear.execute({key: keys.openai});
  assert.equal((await current.read.execute({keys: [keys.openai]}))[0].configured, false);
  await current.clear.execute({key: ASSISTANT_DEFAULT_MODEL_SETTING});
  assert.equal((await current.read.execute({keys: [ASSISTANT_DEFAULT_MODEL_SETTING]}))[0].configured, false);
  assert.equal(await restarted.applicationSecrets.getSecret("huggingface.token"), "synthetic-legacy-hf");
});
