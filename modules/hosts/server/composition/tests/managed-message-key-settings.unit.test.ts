import assert from "node:assert/strict";
import { it } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { composeManagedMessageKeySettings } from "../composeManagedMessageKeySettings";
import { createFilesystemHeadlessMessageKeyStore } from "../../../../adapters/security/credentials/createFilesystemHeadlessMessageKeyStore";
import { createLocalApplicationSettingsAdapter } from "../../../../adapters/persistence/settings";
import { createInMemorySecretsAdapter } from "../../../../adapters/persistence/settings/createInMemorySecretsAdapter";
import { ReadSettingsUseCase } from "../../../../application/use-cases/settings/read-settings.use-case";
import { UpdateSettingUseCase } from "../../../../application/use-cases/settings/update-setting.use-case";
import { ClearSettingUseCase } from "../../../../application/use-cases/settings/clear-setting.use-case";
import { createOrganizationId, type OrganizationRequestContext } from "../../../../contracts/organization";
import { HEADLESS_MESSAGE_KEY_DEFINITION, HEADLESS_MESSAGE_KEY_SETTING as key, INITIAL_APPLICATION_SETTING_DEFINITIONS } from "../../../../contracts/settings";
import type { ApplicationSecretsPort } from "../../../../application/ports/settings";
import type { HeadlessMessageKeyStorePort } from "../../../../application/ports/security";

const organizationId = createOrganizationId("org-settings-message-key");
const original = { organizationId, principalId: "principal-owner", requestId: "request-original" };
const custom = "synthetic-custom-message-key-0123456789";

it("reuses actual Settings owners for masked defaults, custom replacement and persisted clear", async () => {
  const root = await mkdtemp(join(tmpdir(), "managed-message-key-settings-"));
  try {
    const keys = createFilesystemHeadlessMessageKeyStore(join(root, "keys"));
    const providerSecrets = createInMemorySecretsAdapter();
    await providerSecrets.setSecret("huggingface.token", "synthetic-provider-token");
    const authorized: unknown[] = [];
    const secrets = composeManagedMessageKeySettings({ keys, providerSecrets,
      organizationContext: { getCurrentOrganizationContext: () => original },
      authorizer: { async execute(request) { authorized.push(request); return { allowed: true } as never; } },
    });
    const settings = createLocalApplicationSettingsAdapter({ filePath: join(root, "settings.json"),
      definitions: [...INITIAL_APPLICATION_SETTING_DEFINITIONS, HEADLESS_MESSAGE_KEY_DEFINITION] });
    const read = new ReadSettingsUseCase({ settings, secrets });
    const update = new UpdateSettingUseCase({ settings, secrets });
    const clear = new ClearSettingUseCase({ settings, secrets });
    const first = await read.execute({ keys: [key] });
    assert.deepEqual(first, [{ key, configured: true, masked: true, maskedValue: "********" }]);
    assert.equal(await secrets.getSecret("huggingface.token"), "synthetic-provider-token");
    await assert.rejects(() => secrets.getSecret(key), /cannot be read/);
    assert.deepEqual(await update.execute({ key, value: custom }), { key, configured: true, masked: true, maskedValue: "********" });
    assert.equal(JSON.stringify(await read.execute()).includes(custom), false);
    assert.deepEqual(await settings.readValues({ keys: [key] }), [{ key, configured: false, value: undefined }]);
    assert.equal((await keys.getOrCreate(organizationId))?.fingerprint("synthetic"), (await keys.getOrCreate(organizationId))?.fingerprint("synthetic"));
    await clear.execute({ key });
    assert.deepEqual(await read.execute({ keys: [key] }), [{ key, configured: false, masked: false, maskedValue: undefined }]);
    assert.equal(await keys.getOrCreate(organizationId), undefined);
    assert.equal(authorized.length, 2);
    for (const request of authorized as { requiredScopes: string[]; requiredOrganizationRoles: string[]; organizationId: string }[]) {
      assert.equal(request.organizationId, organizationId);
      assert.deepEqual(request.requiredScopes, ["settings:write"]);
      assert.deepEqual(request.requiredOrganizationRoles, ["owner", "admin"]);
    }
    assert.equal(INITIAL_APPLICATION_SETTING_DEFINITIONS.some(definition => definition.key === key), false);
  } finally { await rm(root, { recursive: true, force: true }); }
});

it("refuses absent or changed original context and denied policy before mutation", async () => {
  let context: OrganizationRequestContext | undefined = original;
  const calls: string[] = [];
  const keys: HeadlessMessageKeyStorePort = {
    async getOrCreate(id) { calls.push(`read:${id}`); return { fingerprint: () => "", isCurrent: async () => true }; },
    async replace(id) { calls.push(`replace:${id}`); }, async disable(id) { calls.push(`clear:${id}`); },
  };
  const providerSecrets: ApplicationSecretsPort = { async setSecret() {}, async clearSecret() {}, async getSecret() { return undefined; }, async hasSecret() { return false; } };
  let denied = false;
  let switchContext = false;
  const secrets = composeManagedMessageKeySettings({ keys, providerSecrets,
    organizationContext: { getCurrentOrganizationContext: () => context },
    authorizer: { async execute() {
      if (denied) throw new Error("policy denied");
      if (switchContext) context = { ...original, organizationId: createOrganizationId("org-other") };
      return {} as never;
    } },
  });
  context = undefined;
  await assert.rejects(() => secrets.hasSecret(key));
  await assert.rejects(() => secrets.setSecret(key, custom));
  context = original; denied = true;
  await assert.rejects(() => secrets.setSecret(key, custom));
  await assert.rejects(() => secrets.clearSecret(key));
  denied = false; switchContext = true;
  await assert.rejects(() => secrets.setSecret(key, custom));
  context = original;
  await assert.rejects(() => secrets.clearSecret(key));
  assert.deepEqual(calls, []);
});

it("captures original key methods and suppresses status when context changes during a held read", async () => {
  let context: OrganizationRequestContext = original;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const keys = { async getOrCreate() { await gate; return { fingerprint: () => "", isCurrent: async () => true }; },
    async replace() {}, async disable() {} };
  const secrets = composeManagedMessageKeySettings({ keys, providerSecrets: createInMemorySecretsAdapter(),
    organizationContext: { getCurrentOrganizationContext: () => context }, authorizer: { execute: async () => ({} as never) } });
  const pending = secrets.hasSecret(key);
  keys.getOrCreate = async () => { throw new Error("replacement must not run"); };
  context = { ...original, requestId: "another-request" };
  release();
  await assert.rejects(() => pending, /unavailable/);
});
