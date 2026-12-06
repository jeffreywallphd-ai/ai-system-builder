import assert from "node:assert/strict";
import {it} from "node:test";
import type {ApplicationSettingsPort, ApplicationSecretsPort, ApplicationSettingAuthorizationPort} from "../../ports/settings";
import {ASSISTANT_DEFAULT_MODEL_SETTING as key, ASSISTANT_PROVIDER_KEY_SETTINGS} from "../../../contracts/settings";
import {UpdateSettingUseCase} from "./update-setting.use-case";
import {ClearSettingUseCase} from "./clear-setting.use-case";
import {ReadSettingsUseCase} from "./read-settings.use-case";

function fixture(secret = false, guarded = true) {
  let current = true;
  const selected = secret ? ASSISTANT_PROVIDER_KEY_SETTINGS.openai : key;
  const value = {provider: "openai", modelId: "synthetic-model"};
  const calls: string[] = [];
  let duringAuthorization = () => {}, duringDefinitions = () => {}, duringRead = () => {}, duringWrite = () => {}, duringSecret = () => {};
  const context = Object.freeze({assertCurrent() {if (!current) throw new Error("synthetic request changed");}});
  const settings: ApplicationSettingsPort = {
    ...(guarded ? {captureContext: () => context} : {}),
    async listDefinitions() {calls.push("definitions"); duringDefinitions(); return [{key: selected, category: "assistant", label: "Synthetic", valueKind: secret ? "secret" : "object"}];},
    async readValues() {calls.push("read"); duringRead(); return [{key: selected, configured: true, value: secret ? undefined : value}];},
    async updateValue() {calls.push("write"); duringWrite(); return {key: selected, configured: true, value};},
    async clearValue() {calls.push("clear"); duringWrite(); return {key: selected, configured: false};},
  };
  const secrets: ApplicationSecretsPort = {
    async setSecret() {calls.push("secret-write"); duringSecret();}, async clearSecret() {calls.push("secret-clear"); duringSecret();},
    async getSecret() {throw new Error("Raw secret read is not expected.");}, async hasSecret() {calls.push("secret-status"); duringSecret(); return true;},
  };
  const authorization: ApplicationSettingAuthorizationPort = {async authorizeSettingMutation() {calls.push("authorize"); duringAuthorization();}};
  const dependencies = {settings, secrets, authorization};
  return {calls, retire() {current = false;},
    authorization(callback: () => void) {duringAuthorization = callback;}, definitions(callback: () => void) {duringDefinitions = callback;},
    read(callback: () => void) {duringRead = callback;}, write(callback: () => void) {duringWrite = callback;}, secret(callback: () => void) {duringSecret = callback;},
    update: () => new UpdateSettingUseCase(dependencies).execute({key: selected, value: secret ? "synthetic-key" : value}),
    clear: () => new ClearSettingUseCase(dependencies).execute({key: selected}),
    list: () => new ReadSettingsUseCase(dependencies).execute(),
  };
}

it("captures original request context before authorization and checks its public await continuation", async () => {
  for (const secret of [false, true]) for (const action of ["update", "clear"] as const) {
    const f = fixture(secret);
    f.authorization(() => queueMicrotask(f.retire));
    await assert.rejects(f[action](), /request changed/);
    assert.deepEqual(f.calls, ["authorize"]);
  }
});

it("rejects changed definition reads before preference or credential mutation", async () => {
  for (const secret of [false, true]) for (const action of ["update", "clear"] as const) {
    const f = fixture(secret); f.definitions(f.retire);
    await assert.rejects(f[action](), /request changed/);
    assert.deepEqual(f.calls, ["authorize", "definitions"]);
  }
});

it("suppresses stale write acknowledgements without retrying an already issued effect", async () => {
  for (const secret of [false, true]) for (const action of ["update", "clear"] as const) {
    const f = fixture(secret); f.write(f.retire); f.secret(f.retire);
    await assert.rejects(f[action](), /request changed/);
    assert.equal(f.calls.length, 3);
    assert.equal(f.calls.filter(call => call === "write" || call === "clear" || call.startsWith("secret-")).length, 1);
  }
});

it("does not publish mixed request values or mask status after a read changes context", async () => {
  const first = fixture(true); first.read(first.retire);
  await assert.rejects(first.list(), /request changed/);
  assert.equal(first.calls.includes("secret-status"), false);
  const second = fixture(true); second.secret(second.retire);
  await assert.rejects(second.list(), /request changed/);
  assert.equal(second.calls.filter(call => call === "secret-status").length, 1);
});

it("preserves standalone local behavior when no request capture is composed", async () => {
  const f = fixture(false, false); f.authorization(f.retire);
  assert.equal((await f.update()).configured, true);
  assert.equal((await f.clear()).configured, false);
  assert.equal((await f.list()).length, 1);
});
