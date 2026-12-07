import {dirname, join} from "node:path";
import type {ApplicationSecretsPort} from "../../../application/ports/settings";
import {ASSISTANT_SETTING_DEFINITIONS, INITIAL_APPLICATION_SETTING_DEFINITIONS} from "../../../contracts/settings";
import {createProtectedAssistantSecretsAdapter} from "../../../adapters/security/credentials/createProtectedAssistantSecretsAdapter";
import {composeAssistantCredentialOwner, type AssistantCredentialOwner} from "../../shared/composition/composeAssistantCredentialOwner";

export const desktopAssistantSettingDefinitions = [...INITIAL_APPLICATION_SETTING_DEFINITIONS, ...ASSISTANT_SETTING_DEFINITIONS];

export function composeDesktopAssistantSecrets(legacy: ApplicationSecretsPort, settingsFilePath: string | undefined,
  dataRootDirectory?: string): AssistantCredentialOwner {
  const directory = dataRootDirectory || (settingsFilePath ? dirname(settingsFilePath) : undefined);
  const protectedSecrets = directory ? createProtectedAssistantSecretsAdapter({
    rootDirectory: join(directory, "assistant-credentials"), scope: "desktop",
  }) : undefined;
  const select = (key: string) => {
    if (key.trim().startsWith("assistant.")) {
      if (!protectedSecrets) throw new Error("Secure assistant key storage is unavailable.");
      return {port: protectedSecrets, key: key.trim()};
    }
    return {port: legacy, key};
  };
  return composeAssistantCredentialOwner({
    async setSecret(key, value) {const selected = select(key); await selected.port.setSecret(selected.key, value);},
    async getSecret(key) {const selected = select(key); return selected.port.getSecret(selected.key);},
    async hasSecret(key) {const selected = select(key); return selected.port.hasSecret(selected.key);},
    async clearSecret(key) {const selected = select(key); await selected.port.clearSecret(selected.key);},
  }, {currentScope: () => "desktop"});
}
